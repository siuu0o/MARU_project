import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import { useExhibitionCollaboration } from './ExhibitionCollaboration';
import { nextPeers, publishPresence, usePresence, type Peer } from './presence';

const ROLE_LABEL = { owner: '최고 관리자', edit: '편집·실행', view: '조회 전용' } as const;
/** Warm tones of the service theme, so participants are told apart without leaving it. */
const TONES = ['#a0715a', '#7f8a6c', '#b98a5e', '#8c7a8f', '#6f8792'];
const MINE = '#9a6448';
const toneOf = (userId: string) => TONES[[...userId].reduce((sum, char) => sum + char.charCodeAt(0), 0) % TONES.length];
const initial = (name: string) => [...name.trim()][0]?.toUpperCase() ?? '?';

/**
 * Publishes the exhibition's live session to the header while an exhibition page is open (every tab), so the header can
 * show who is here even outside the editor. The editor publishes its own, stricter state on top of this one.
 */
export function SessionPresence({ exhibitionId, locked }: { exhibitionId: string; locked: boolean }) {
  const session = useExhibitionCollaboration();
  useEffect(() => {
    if (!session) {
      publishPresence('page', { exhibitionId, status: locked ? '공개 · 편집 잠김' : '조회 전용 · 편집 잠김', ready: false, editable: false, peers: [] });
      return () => publishPresence('page', null);
    }
    let state = { status: '실시간 연결 대기', ready: false, peers: [] as Peer[] };
    const reconnect = () => { session.client.stop(); session.client.start(); };
    const publish = () => publishPresence('page', { exhibitionId, ...state, editable: true, reconnect });
    publish();
    const unsubscribe = session.subscribe({
      sync: async () => {},
      status: (status, ready) => { state = { ...state, status, ready }; publish(); },
      event: event => { const peers = nextPeers(state.peers, event.type, event.payload); if (peers !== state.peers) { state = { ...state, peers }; publish(); } },
      interrupted: () => { state = { ...state, peers: [] }; publish(); },
    });
    return () => { unsubscribe(); publishPresence('page', null); };
  }, [session, exhibitionId, locked]);
  return null;
}

/** Header badge in place of the API status: participants' avatars, and a popover with the live connection and roles. */
export function PresenceIndicator({ me }: { me?: string }) {
  const presence = usePresence();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), popoverId = useId();
  const members = useQuery({
    queryKey: ['members', presence?.exhibitionId], enabled: !!presence?.exhibitionId,
    queryFn: () => api.call('get_api_exhibitions_id_members', { params: { id: presence!.exhibitionId } }),
  });
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  if (!presence) return null;
  const { status, ready, editable, peers, reconnect } = presence;
  const ordered = [...peers].sort((a, b) => Number(b.userId === me) - Number(a.userId === me));
  const tone = ready ? 'live' : /끊김|종료|변경|지원하지/.test(status) ? 'off' : editable ? 'wait' : 'locked';
  const label = ready ? '실시간 연결됨' : tone === 'off' ? '연결 끊김' : tone === 'wait' ? '연결 중' : '편집 잠김';
  const role = (userId: string) => {
    const found = members.data?.items.find(member => member.userId === userId)?.role;
    return found ? ROLE_LABEL[found] : '참여자';
  };
  const first = ordered[0], more = Math.max(0, ordered.length - 1);
  return <div className="v3-presence" ref={box} onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); } }}>
    {/* The full status stays available to screen readers, as the old status line was. */}
    <span className="v3-sr-only" role="status">{status}{editable && ` · 참여자 ${peers.length}명 ${peers.map(peer => peer.name).join(', ')}`}</span>
    {/* A circle around my avatar while I am alone; a capsule with +N once others are here. */}
    <button type="button" className={`v3-presence-trigger${more ? '' : ' is-solo'}`} aria-expanded={open} aria-controls={popoverId}
      aria-label={`참여자 ${peers.length}명 보기 · ${label}`} onClick={() => setOpen(value => !value)}>
      {/* The connection dot sits on the avatar's corner, inside the capsule. */}
      <span className="v3-presence-me" aria-hidden="true">
        {first ? <span className="v3-presence-avatar" style={{ background: first.userId === me ? MINE : toneOf(first.userId) }}>{initial(first.name)}</span>
          : <span className="v3-presence-avatar is-empty">–</span>}
        <span className={`v3-presence-dot is-${tone}`} />
      </span>
      {more > 0 && <span className="v3-presence-more" aria-hidden="true">+{more}</span>}
    </button>
    {open && <div id={popoverId} className="v3-presence-popover" role="group" aria-label="참여자와 실시간 연결">
      <div className="v3-presence-title"><b>참여자</b><span className="v3-presence-count">{peers.length}명</span><span className={`v3-presence-live is-${tone}`}><span aria-hidden="true">●</span> {label}</span></div>
      {!ready && <p className="v3-presence-note">{status}</p>}
      {editable && !ready && reconnect && <button type="button" className="button secondary v3-presence-reconnect" onClick={reconnect}>실시간 다시 연결</button>}
      {ordered.length ? <ul className="v3-presence-list">{ordered.map(peer => <li key={peer.userId}>
        <span className="v3-presence-avatar" style={{ background: peer.userId === me ? MINE : toneOf(peer.userId) }} aria-hidden="true">{initial(peer.name)}</span>
        <span><b>{peer.name}{peer.userId === me && <em> · 나</em>}</b><small>{role(peer.userId)}</small></span>
        {ready && <span className="v3-presence-online" aria-label="접속 중" />}
      </li>)}</ul> : <p className="v3-presence-empty">{editable ? '지금 접속한 참여자가 없습니다.' : '편집 권한이 있는 참여자만 실시간으로 함께 작업합니다.'}</p>}
    </div>}
  </div>;
}
