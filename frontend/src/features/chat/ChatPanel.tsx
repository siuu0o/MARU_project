import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ContractError, errorMessage } from '../../lib/api/client';
import type { ChatMessage } from '../../lib/api/generated/contract';
import { useUi } from '../../components/ui';
import { useExhibitionCollaboration } from '../collaboration/ExhibitionCollaboration';
import { mergeMessages } from './messages';

// Local calendar day of a message, used to print the date once where the day changes.
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const dayLabel = (date: Date) => `${date.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })} (${date.toLocaleDateString('ko-KR', { weekday: 'short' })})`;
const timeLabel = (date: Date) => date.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });

export function ChatPanel({ exhibitionId, layoutId, visibility }: { exhibitionId: string; layoutId: string; visibility: 'public' | 'private' }) {
  const cache = useQueryClient(), { user } = useUi();
  const collaboration = useExhibitionCollaboration();
  const [messages, setMessages] = useState<ChatMessage[]>([]), [body, setBody] = useState('');
  const [connected, setConnected] = useState(false), [pending, setPending] = useState(0), [more, setMore] = useState(false), [error, setError] = useState('');
  const [open, setOpen] = useState(false), [seenSeq, setSeenSeq] = useState<number | null>(null);
  const cursor = useRef(0), synchronize = useRef<() => Promise<void>>(async () => {});
  const panelId = useId(), list = useRef<HTMLOListElement>(null), input = useRef<HTMLTextAreaElement>(null), toggle = useRef<HTMLButtonElement>(null);
  const append = (items: ChatMessage[]) => setMessages(previous => mergeMessages(previous, items, exhibitionId));
  useEffect(() => {
    let live = true, job: Promise<void> | undefined, requested = false;
    const accessChanged = () => { void cache.invalidateQueries({ queryKey: ['auth'] }); void cache.invalidateQueries({ queryKey: ['exhibition', exhibitionId] }); void cache.invalidateQueries({ queryKey: ['members', exhibitionId] }); };
    const sync = (): Promise<void> => {
      requested = true;
      if (job) return job;
      job = (async () => {
        do {
          requested = false;
          let hasMore = true, pages = 0;
          while (live && hasMore && pages++ < 10) {
            const data = await api.call('get_api_exhibitions_id_chat_messages', { params: { id: exhibitionId }, query: { afterSeq: String(cursor.current), limit: '100' } });
            if (!live) return;
            const items = mergeMessages([], data.items, exhibitionId), next = Math.max(cursor.current, ...items.map(item => item.seq));
            if (data.hasMore && next === cursor.current) throw new Error('채팅 이력을 동기화하지 못했습니다. 다시 불러와 주세요.');
            append(items); cursor.current = next; hasMore = data.hasMore; setMore(hasMore);
          }
        } while (live && requested);
        if (live) setError('');
      })().catch(cause => {
        if (live) { setError(errorMessage(cause)); if (cause instanceof ContractError && [401, 403, 404].includes(cause.status)) accessChanged(); }
        throw cause;
      }).finally(() => { job = undefined; });
      return job;
    };
    synchronize.current = sync;
    const refreshScene = async () => { await Promise.all([sync(), cache.invalidateQueries({ queryKey: ['scene', layoutId] }), cache.invalidateQueries({ queryKey: ['lighting', layoutId] })]); };
    const unsubscribe = collaboration?.subscribe({
      sync: refreshScene, interrupted: () => {}, status: (_, ready) => { if (live) setConnected(ready); }, accessChanged,
      event: event => {
        if (!live) return;
        if (event.type === 'chat.message') { append([event.payload.message as ChatMessage]); void sync().catch(() => {}); }
        if (event.type === 'artwork.reviewed') { void cache.invalidateQueries({ queryKey: ['scene'] }); void cache.invalidateQueries({ queryKey: ['observation-artworks', exhibitionId] }); }
        if (event.type === 'lighting.committed') { void cache.invalidateQueries({ queryKey: ['lighting', layoutId] }); void cache.invalidateQueries({ queryKey: ['scene', layoutId] }); }
      },
    });
    // History loaded before the first open is not counted as unread.
    void sync().then(() => { if (live) setSeenSeq(seen => seen ?? cursor.current); }, () => {});
    // The existing server rejects public editor WS; REST chat still permits all members.
    const interval = setInterval(() => { void sync().catch(() => {}); }, visibility === 'public' ? 5000 : 15000);
    return () => { live = false; unsubscribe?.(); clearInterval(interval); setConnected(false); };
    // A layout change reconnects subscriptions without discarding the REST cursor or messages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exhibitionId, layoutId, visibility, cache, collaboration]);
  const latestSeq = messages.reduce((latest, message) => Math.max(latest, message.seq), 0);
  const unread = open || seenSeq === null ? 0 : messages.filter(message => message.seq > seenSeq).length;
  useEffect(() => { if (open) setSeenSeq(latestSeq); }, [open, latestSeq]);
  // Keep the newest message in view while the panel is open.
  useEffect(() => { if (open && list.current) list.current.scrollTop = list.current.scrollHeight; }, [open, messages.length]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  const close = () => { setOpen(false); toggle.current?.focus(); };
  // Sends go out one after another in the order they were entered, so Enter works again while an earlier message is still on its way.
  const outbox = useRef<Promise<void>>(Promise.resolve());
  const send = (value = body) => {
    const text = value.trim(); if (!text) return;
    // Clear at once and keep the caret in the box so the next message can be typed straight away.
    setError(''); setBody(''); setPending(count => count + 1); input.current?.focus();
    outbox.current = outbox.current.then(async () => {
      try {
        const message = await api.call('post_api_exhibitions_id_chat_messages', { params: { id: exhibitionId }, body: { body: text } });
        append([message]);
        void synchronize.current().catch(() => setError('메시지는 저장됐지만 이력 갱신에 실패했습니다. 다시 불러와 주세요.'));
      } catch (cause) { setError(errorMessage(cause)); setBody(current => current || value); }
      finally { setPending(count => count - 1); }
    });
  };
  // Enter sends, Shift+Enter adds a line; Enter that only finishes an IME (Hangul) composition is ignored.
  const sendOnEnter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault(); send(event.currentTarget.value);
  };
  return <div className="v3-chat-float">
    <section id={panelId} className="v3-chat" aria-label="전시 채팅" hidden={!open} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}>
      <header className="v3-chat-head"><h2>전시 채팅</h2><button type="button" className="v3-chat-close" aria-label="채팅 닫기" onClick={close}>×</button></header>
      <div className="v3-chat-sr"><p role="status">{visibility === 'public' ? '공개 전시 · 채팅 자동 새로고침' : connected ? '채팅 연결됨' : '채팅 연결 확인 중 · 이력 자동 동기화'}</p><p>전시 참여자만 볼 수 있는 채팅입니다. 최근 1,000개까지 표시합니다.</p></div>
      <ol ref={list} aria-label="전시 채팅 메시지">{messages.map((message, index) => {
        const mine = !!user && message.userId === user.id, at = new Date(message.createdAt), day = dayKey(at);
        const newDay = index === 0 || dayKey(new Date(messages[index - 1].createdAt)) !== day;
        return <li key={message.seq} data-message-seq={message.seq} className={mine ? 'mine' : 'theirs'}>
          {newDay && <div className="v3-chat-day"><time dateTime={day}>{dayLabel(at)}</time></div>}
          <div className="v3-chat-meta"><b>{mine ? '나' : message.userName}</b><time dateTime={message.createdAt} title={at.toLocaleString('ko-KR')}>{timeLabel(at)}</time></div><p>{message.body}</p>
        </li>;
      })}</ol>
      {!messages.length && <p className="v3-chat-empty">아직 메시지가 없습니다.</p>}
      {(more || error) && <button type="button" className="v3-chat-reload" onClick={() => void synchronize.current().catch(() => {})}>{more ? '메시지 더 불러오기' : '채팅 다시 불러오기'}</button>}
      {error && <p role="alert">{error}</p>}
      <form onSubmit={event => { event.preventDefault(); send(); }}><textarea ref={input} aria-label="채팅 메시지" rows={1} value={body} maxLength={1000} placeholder="Enter 전송 · Shift+Enter 줄바꿈" onChange={event => setBody(event.target.value)} onKeyDown={sendOnEnter} /><button className="v3-chat-send" aria-label="메시지 보내기" aria-busy={pending > 0} disabled={!body.trim()}><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg></button></form>
    </section>
    <button ref={toggle} type="button" className="v3-chat-fab" aria-label={unread > 0 ? `전시 채팅, 읽지 않은 메시지 ${unread}개` : '전시 채팅'} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z" /></svg>
      {unread > 0 && <span className="v3-chat-badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
    </button>
  </div>;
}
