import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ContractError, errorMessage } from '../../lib/api/client';
import type { ChatMessage } from '../../lib/api/generated/contract';
import { useExhibitionCollaboration } from '../collaboration/ExhibitionCollaboration';
import { mergeMessages } from './messages';

export function ChatPanel({ exhibitionId, layoutId, visibility }: { exhibitionId: string; layoutId: string; visibility: 'public' | 'private' }) {
  const cache = useQueryClient();
  const collaboration = useExhibitionCollaboration();
  const [messages, setMessages] = useState<ChatMessage[]>([]), [body, setBody] = useState('');
  const [connected, setConnected] = useState(false), [busy, setBusy] = useState(false), [more, setMore] = useState(false), [error, setError] = useState('');
  const cursor = useRef(0), synchronize = useRef<() => Promise<void>>(async () => {});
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
    void sync().catch(() => {});
    // The existing server rejects public editor WS; REST chat still permits all members.
    const interval = setInterval(() => { void sync().catch(() => {}); }, visibility === 'public' ? 5000 : 15000);
    return () => { live = false; unsubscribe?.(); clearInterval(interval); setConnected(false); };
    // A layout change reconnects subscriptions without discarding the REST cursor or messages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exhibitionId, layoutId, visibility, cache, collaboration]);
  const send = async () => {
    const text = body.trim(); if (!text || busy) return;
    setBusy(true); setError('');
    try {
      const message = await api.call('post_api_exhibitions_id_chat_messages', { params: { id: exhibitionId }, body: { body: text } });
      append([message]); setBody('');
      void synchronize.current().catch(() => setError('메시지는 저장됐지만 이력 갱신에 실패했습니다. 다시 불러와 주세요.'));
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  };
  return <details className="panel v3-section v3-chat"><summary>전시 채팅</summary><p role="status">{visibility === 'public' ? '공개 전시 · 채팅 자동 새로고침' : connected ? '채팅 연결됨' : '채팅 연결 확인 중 · 이력 자동 동기화'}</p>
    <p className="hint">전시 참여자만 볼 수 있는 채팅입니다. 최근 1,000개까지 표시합니다.</p>
    <ol aria-label="전시 채팅 메시지">{messages.map(message => <li key={message.seq} data-message-seq={message.seq}><b>{message.userName}</b><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString()}</time><p>{message.body}</p></li>)}</ol>
    {!messages.length && <p>아직 메시지가 없습니다.</p>}
    <button className="button secondary" onClick={() => void synchronize.current().catch(() => {})}>{more ? '메시지 더 불러오기' : '채팅 다시 불러오기'}</button>
    <form onSubmit={event => { event.preventDefault(); void send(); }}><label>채팅 메시지<textarea value={body} maxLength={1000} disabled={busy} onChange={event => setBody(event.target.value)} /></label><button className="button" disabled={busy || !body.trim()}>{busy ? '전송 중…' : '메시지 보내기'}</button></form>
    {error && <p role="alert">{error}</p>}
  </details>;
}
