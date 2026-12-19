import { useId, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../lib/api/client';
import type { Exhibition } from '../lib/api/generated/contract';
import { Dialog, useUi } from '../components/ui';

const GONE = ['모든 시안과 작품 배치, 벽·문', '등록한 작품과 업로드한 파일, 전시 포스터', '채팅과 채팅 요약, 최종 시안 승인 요청과 보고서', '시뮬레이션 결과와 관람 기록', '참여자 권한과 초대 링크'];

/** ADR-0016: only the owner deletes, only while private, and everything goes for good. `leave` closes the sheet it sits in. */
export function DeleteExhibition({ show, busy, leave }: { show: Exhibition; busy: boolean; leave?: () => void }) {
  const [confirming, setConfirming] = useState(false), headingId = useId();
  const locked = show.visibility === 'public';
  return <section className="v3-manage-danger" aria-labelledby={headingId}>
    <div><span className="manage-kicker">DELETE EXHIBITION</span><h3 id={headingId}>전시 삭제</h3>
      <p className="hint">{locked ? '공개 중인 전시는 먼저 비공개로 바꿔야 삭제할 수 있습니다.' : '전시와 모든 시안·작품·기록을 영구히 지웁니다. 되돌릴 수 없습니다.'}</p></div>
    <button type="button" className="button danger" disabled={locked || busy} onClick={() => setConfirming(true)}>전시 삭제</button>
    {confirming && <DeleteDialog show={show} close={() => setConfirming(false)} leave={leave} />}
  </section>;
}

function DeleteDialog({ show, close, leave }: { show: Exhibition; close: () => void; leave?: () => void }) {
  const { notify } = useUi(), cache = useQueryClient(), navigate = useNavigate();
  const [typed, setTyped] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const matches = typed.trim() === show.title.trim();
  const remove = async (event: FormEvent) => {
    event.preventDefault();
    if (!matches || busy) return;
    setBusy(true); setError('');
    try { await api.call('delete_api_exhibitions_id', { params: { id: show.id } }); }
    catch (cause) { setError(errorMessage(cause)); setBusy(false); return; }
    // The list drops it, and with it the sidebar's "last edited" shortcut (App prunes ids the fresh list no longer has).
    leave?.();
    navigate('/mine', { replace: true });
    notify('전시를 삭제했습니다.');
    void cache.invalidateQueries({ queryKey: ['exhibitions'] });
  };
  return <Dialog title="전시 삭제" close={() => !busy && close()}><form className="v3-form v3-delete-exhibition" onSubmit={event => void remove(event)}>
    <p><b>{show.title}</b> 전시를 영구히 삭제합니다. 삭제하면 되돌릴 수 없고, 아래 내용이 모두 함께 지워집니다.</p>
    <ul>{GONE.map(item => <li key={item}>{item}</li>)}</ul>
    <label>확인을 위해 전시 이름 <b>{show.title}</b>을(를) 그대로 입력하세요<input aria-label="삭제할 전시 이름" value={typed} onChange={event => setTyped(event.target.value)} autoComplete="off" disabled={busy} /></label>
    {error && <p role="alert">{error}</p>}
    <div className="v3-actions"><button type="button" className="button secondary" disabled={busy} onClick={close}>취소</button><button className="button danger-fill" disabled={!matches || busy}>{busy ? '삭제하는 중…' : '영구 삭제'}</button></div>
  </form></Dialog>;
}
