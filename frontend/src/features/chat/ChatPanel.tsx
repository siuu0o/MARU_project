import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ContractError, errorMessage } from '../../lib/api/client';
import type { ChatMessage } from '../../lib/api/generated/contract';
import { useUi } from '../../components/ui';
import { useExhibitionCollaboration } from '../collaboration/ExhibitionCollaboration';
import { mergeMessages } from './messages';
import { latestSummary, requestSummary, summaryInProgress, summaryLabel, type ChatSummary } from './summary';
import { CHAT_NOTICE } from '../finalRequest/requests';
import { proposeLayout } from '../finalRequest/proposal';

// Local calendar day of a message, used to print the date once where the day changes.
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const dayLabel = (date: Date) => `${date.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' })} (${date.toLocaleDateString('ko-KR', { weekday: 'short' })})`;
const timeLabel = (date: Date) => date.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });

/** `canPropose`: the viewer may ask for this layout to become final (ADR-0010: edit members, private exhibition, not already final). */
export function ChatPanel({ exhibitionId, layoutId, visibility, canPropose = false }: { exhibitionId: string; layoutId: string; visibility: 'public' | 'private'; canPropose?: boolean }) {
  const cache = useQueryClient(), { user } = useUi();
  const collaboration = useExhibitionCollaboration();
  const [messages, setMessages] = useState<ChatMessage[]>([]), [body, setBody] = useState('');
  const [connected, setConnected] = useState(false), [pending, setPending] = useState(0), [more, setMore] = useState(false), [error, setError] = useState('');
  const [open, setOpen] = useState(false), [seenSeq, setSeenSeq] = useState<number | null>(null);
  const cursor = useRef(0), synchronize = useRef<() => Promise<void>>(async () => {});
  const panelId = useId(), list = useRef<HTMLOListElement>(null), input = useRef<HTMLTextAreaElement>(null), toggle = useRef<HTMLButtonElement>(null);
  const append = (items: ChatMessage[]) => setMessages(previous => mergeMessages(previous, items, exhibitionId));
  // Chat summary (ADR-0015): anyone in the exhibition may ask for one, and everyone sees the newest.
  const [summary, setSummary] = useState<ChatSummary | null>(null), [confirming, setConfirming] = useState(false);
  const [summarizing, setSummarizing] = useState(false), [summaryNote, setSummaryNote] = useState('');
  const loadSummary = useRef(async () => {});
  loadSummary.current = async () => {
    try { setSummary(await latestSummary(exhibitionId)); }
    catch { /* The chat itself keeps working; the next sync tries again. */ }
  };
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
    void loadSummary.current();
    // History loaded before the first open is not counted as unread.
    void sync().then(() => { if (live) setSeenSeq(seen => seen ?? cursor.current); }, () => {});
    // The existing server rejects public editor WS; REST chat still permits all members.
    const interval = setInterval(() => { void sync().catch(() => {}); void loadSummary.current(); }, visibility === 'public' ? 5000 : 15000);
    return () => { live = false; unsubscribe?.(); clearInterval(interval); setConnected(false); };
    // A layout change reconnects subscriptions without discarding the REST cursor or messages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exhibitionId, layoutId, visibility, cache, collaboration]);
  const latestSeq = messages.reduce((latest, message) => Math.max(latest, message.seq), 0);
  // A summary being made is not announced over WS (ADR-0015 §6), so it is read again every few seconds until it is done.
  const pendingSummary = summaryInProgress(summary);
  useEffect(() => {
    if (!pendingSummary) return;
    const timer = setInterval(() => { void loadSummary.current(); }, 3000);
    return () => clearInterval(timer);
  }, [pendingSummary]);
  // The card sits right under the last message it summarized (or at the end when that one is not loaded).
  const summaryAfter = summary ? (messages.some(message => message.seq === summary.upToSeq) ? summary.upToSeq : latestSeq) : -1;
  const summarize = async () => {
    setConfirming(false); setSummarizing(true); setSummaryNote('');
    try { setSummary(await requestSummary(exhibitionId)); }
    // e.g. 429 SUMMARY_LIMIT or 409 SUMMARY_IN_PROGRESS: say why, and show whatever summary is current.
    catch (cause) { setSummaryNote(errorMessage(cause)); void loadSummary.current(); }
    finally { setSummarizing(false); }
  };
  const summaryCard = (item: ChatSummary) => <li key={`summary-${item.id}`} className="v3-chat-summary-item">
    <article className="v3-chat-summary" aria-label="채팅 요약">
      <header><b>채팅 요약</b><span className="v3-chat-summary-chip">{summaryLabel(item)}</span></header>
      {item.status === 'ready' && <>
        <p>{item.summary}</p>
        {item.highlights.length > 0 && <><h3>좋은 점</h3><ul>{item.highlights.map((line, index) => <li key={index}>{line}</li>)}</ul></>}
        {item.concerns.length > 0 && <><h3>우려</h3><ul>{item.concerns.map((line, index) => <li key={index}>{line}</li>)}</ul></>}
      </>}
      {summaryInProgress(item) && <p className="v3-chat-summary-wait">대화를 요약하고 있습니다…</p>}
      {item.status === 'failed' && <p>요약을 만들지 못했습니다. 다시 요약해 주세요.</p>}
      <footer>{item.requestedBy.name} 요청 · 메시지 {item.messageCount}개 · 참여자 {item.participantCount}명</footer>
    </article>
    {item.status === 'ready' && canPropose && <button type="button" className="v3-chat-propose" onClick={() => proposeLayout({ layoutId, chatSummaryId: item.id })}>시안 제안하기</button>}
  </li>;
  const unread = open || seenSeq === null ? 0 : messages.filter(message => message.seq > seenSeq).length;
  useEffect(() => { if (open) setSeenSeq(latestSeq); }, [open, latestSeq]);
  // Keep the newest message in view while the panel is open.
  useEffect(() => { if (open && list.current) list.current.scrollTop = list.current.scrollHeight; }, [open, messages.length, summary?.id, summary?.status]);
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
        return [<li key={message.seq} data-message-seq={message.seq} className={mine ? 'mine' : 'theirs'}>
          {newDay && <div className="v3-chat-day"><time dateTime={day}>{dayLabel(at)}</time></div>}
          <div className="v3-chat-meta"><b>{mine ? '나' : message.userName}</b><time dateTime={message.createdAt} title={at.toLocaleString('ko-KR')}>{timeLabel(at)}</time></div><p>{message.body}</p>
        </li>, summary && message.seq === summaryAfter ? summaryCard(summary) : null];
      })}</ol>
      {!messages.length && <p className="v3-chat-empty">아직 메시지가 없습니다.</p>}
      {confirming && <div className="v3-chat-confirm" role="group" aria-label="채팅 내용 요약 확인">
        <p><b>지금까지의 채팅을 요약할까요?</b>{CHAT_NOTICE}</p>
        <div><button type="button" className="button secondary" onClick={() => { setConfirming(false); input.current?.focus(); }}>취소</button><button type="button" className="button" onClick={() => void summarize()}>요약하기</button></div>
      </div>}
      {summaryNote && <p className="v3-chat-note" role="status">{summaryNote}</p>}
      {(more || error) && <button type="button" className="v3-chat-reload" onClick={() => void synchronize.current().catch(() => {})}>{more ? '메시지 더 불러오기' : '채팅 다시 불러오기'}</button>}
      {error && <p role="alert">{error}</p>}
      <form onSubmit={event => { event.preventDefault(); send(); }}><button type="button" className="v3-chat-summarize" aria-label="채팅 내용 요약" title="채팅 내용 요약" aria-expanded={confirming} aria-busy={summarizing} disabled={!messages.length || summarizing || pendingSummary} onClick={() => { setSummaryNote(''); setConfirming(value => !value); }}><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h10M4 11h7M4 16h9" /><path d="M18 9.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" /></svg></button><textarea ref={input} aria-label="채팅 메시지" rows={1} value={body} maxLength={1000} placeholder="Enter 전송 · Shift+Enter 줄바꿈" onChange={event => setBody(event.target.value)} onKeyDown={sendOnEnter} /><button className="v3-chat-send" aria-label="메시지 보내기" aria-busy={pending > 0} disabled={!body.trim()}><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg></button></form>
    </section>
    <button ref={toggle} type="button" className="v3-chat-fab" aria-label={unread > 0 ? `전시 채팅, 읽지 않은 메시지 ${unread}개` : '전시 채팅'} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z" /></svg>
      {unread > 0 && <span className="v3-chat-badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
    </button>
  </div>;
}
