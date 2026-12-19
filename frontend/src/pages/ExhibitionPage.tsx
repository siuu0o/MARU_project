import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ContractError, errorMessage } from '../lib/api/client';
import type { Exhibition, Layout, Operations } from '../lib/api/generated/contract';
import { Dialog, QueryError, useUi } from '../components/ui';
import { EditorWorkspace } from '../features/editor2d/EditorWorkspace';
import { SimulationPanel } from './SimulationPanel';
import { ExportPanel } from './ExportPanel';
import { LayoutRename } from './LayoutRename';
import { ChatPanel } from '../features/chat/ChatPanel';
import { FinalLayoutRequests } from '../features/finalRequest/FinalLayoutRequests';
import { ExhibitionCollaboration } from '../features/collaboration/ExhibitionCollaboration';

type Members = Operations['get_api_exhibitions_id_members']['response']['items'];

export function ExhibitionManagementSheet({ id, close, title = '전시 관리' }: { id: string; close: () => void; title?: string }) {
  const { user } = useUi(), cache = useQueryClient();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const exhibition = useQuery({ queryKey: ['exhibition', id], queryFn: () => api.call('get_api_exhibitions_id', { params: { id } }) });
  const layouts = useQuery({ queryKey: ['layouts', id], queryFn: () => api.call('get_api_exhibitions_id_layouts', { params: { id } }) });
  const members = useQuery({ queryKey: ['members', id], queryFn: () => api.call('get_api_exhibitions_id_members', { params: { id } }) });
  const show = exhibition.data;
  const owner = !!show && show.ownerId === user?.id;
  const role = owner ? 'owner' : members.data?.items.find(member => member.userId === user?.id)?.role;
  const editable = (role === 'owner' || role === 'edit') && show?.visibility === 'private';
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try {
      await task();
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['exhibition', id] }),
        cache.invalidateQueries({ queryKey: ['layouts', id] }),
        cache.invalidateQueries({ queryKey: ['members', id] }),
        cache.invalidateQueries({ queryKey: ['exhibitions'] }),
      ]);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  const queries = [exhibition, layouts, members], failed = queries.find(query => query.isError);
  return <Dialog title={title} variant="bottom-sheet" close={() => !busy && close()}>
    {failed ? <QueryError error={failed.error} retry={() => { void Promise.all(queries.map(query => query.refetch())); }} />
      : queries.some(query => query.isPending) || !show ? <p role="status">전시와 권한 불러오는 중…</p>
      : <>
        {error && <p role="alert">{error}</p>}
        <Management key={`${id}:${show.version}`} show={show} layouts={layouts.data?.items ?? []} members={members.data?.items ?? []} owner={owner} editable={editable} busy={busy} run={run} inlineInfo summary={`${show.widthM} × ${show.depthM} m · ${show.visibility === 'public' ? '공개 · 편집 잠김' : '비공개'} · ${role === 'owner' ? '관리자' : role === 'edit' ? '편집자' : '조회 전용'}`} />
        <div className="v3-actions"><Link className="button" onClick={close} to={`/exhibitions/${encodeURIComponent(id)}/editor`}>전시 편집</Link></div>
      </>}
  </Dialog>;
}

export function ExhibitionPage() {
  const { id = '', tab = 'manage' } = useParams(), { user, notify } = useUi(), cache = useQueryClient();
  const [search, setSearch] = useSearchParams(), navigate = useNavigate();
  const [busy, setBusy] = useState(false), [newLayout, setNewLayout] = useState(false);
  const layoutId = search.get('layout') ?? '';
  const setLayoutId = (layoutId: string) => setSearch(old => { const next = new URLSearchParams(old); next.set('layout', layoutId); return next; });
  const runId = search.get('run') ?? '';
  const setRunId = (run: string) => setSearch(old => { const next = new URLSearchParams(old); next.set('run', run); return next; });
  // Remember this account's last run per exhibition so leaving and coming back keeps the result. Only the ID is stored;
  // the server is asked again before it is shown, and an ID it no longer knows (or this account cannot read) is forgotten.
  const runKey = user ? `maru:last-run:${user.id}:${id}` : '';
  const runTab = tab === 'simulation' || tab === 'analysis' || tab === 'export';
  const remembered = useMemo(() => { if (!runKey || runId || !runTab) return ''; try { return localStorage.getItem(runKey) ?? ''; } catch { return ''; } }, [runKey, runId, runTab]);
  const restore = useQuery({ queryKey: ['simulation-status', remembered], queryFn: () => api.call('get_api_simulations_runid', { params: { runId: remembered } }), enabled: !!remembered, retry: false });
  useEffect(() => {
    if (!runKey) return;
    if (runId) { try { localStorage.setItem(runKey, runId); } catch { /* Only a navigation convenience. */ } return; }
    if (!remembered) return;
    if (restore.data) setSearch(old => { const next = new URLSearchParams(old); next.set('run', remembered); return next; }, { replace: true });
    else if (restore.error instanceof ContractError && [403, 404].includes(restore.error.status)) { try { localStorage.removeItem(runKey); } catch { /* ignore */ } }
  }, [runKey, runId, remembered, restore.data, restore.error, setSearch]);
  const [duplicate, setDuplicate] = useState(false);
  const [managedId, setManagedId] = useState('');
  const exhibition = useQuery({ queryKey: ['exhibition', id], queryFn: () => api.call('get_api_exhibitions_id', { params: { id } }) });
  const layouts = useQuery({ queryKey: ['layouts', id], queryFn: () => api.call('get_api_exhibitions_id_layouts', { params: { id } }) });
  const members = useQuery({ queryKey: ['members', id], queryFn: () => api.call('get_api_exhibitions_id_members', { params: { id } }) });
  const activeLayout = layouts.data?.items.find(l => l.id === layoutId) ?? layouts.data?.items[0];
  const owner = exhibition.data?.ownerId === user?.id;
  const role = owner ? 'owner' : members.data?.items.find(m => m.userId === user?.id)?.role;
  const editable = (role === 'owner' || role === 'edit') && exhibition.data?.visibility === 'private';
  const refresh = async () => {
    await Promise.all([cache.invalidateQueries({ queryKey: ['exhibition', id] }), cache.invalidateQueries({ queryKey: ['layouts', id] }), cache.invalidateQueries({ queryKey: ['members', id] }), cache.invalidateQueries({ queryKey: ['exhibitions'] })]);
  };
  const run = async (task: () => Promise<unknown>) => { setBusy(true); try { await task(); await refresh(); } catch (error) { notify(errorMessage(error)); } finally { setBusy(false); } };
  if (exhibition.isError) return <QueryError error={exhibition.error} retry={() => void exhibition.refetch()} />;
  if (!exhibition.data || layouts.isPending || members.isPending) return <p>전시와 권한 불러오는 중…</p>;
  const show = exhibition.data;
  return <ExhibitionCollaboration key={id} exhibitionId={id} layoutId={activeLayout?.id ?? ''} enabled={!!activeLayout && !!role && show.visibility === 'private'}><section>
    <div className="section-head"><div><h3>{show.title}</h3><p className="hint">{show.widthM} × {show.depthM} m · {show.visibility === 'public' ? '공개 · 편집 잠김' : '비공개'} · {role === 'owner' ? '관리자' : role === 'edit' ? '편집자' : '조회 전용'}</p></div><div className="v3-exhibition-nav"><button type="button" className="button light" onClick={() => setManagedId(id)}>관리</button><div className="v3-segment" role="group" aria-label="전시 작업 전환"><Link to={`/exhibitions/${id}/editor?${search}`} aria-current={tab === 'editor' ? 'page' : undefined}>2D 편집</Link><Link to={`/exhibitions/${id}/3d?${search}`} aria-current={tab === '3d' ? 'page' : undefined}>3D 편집</Link></div><button type="button" className="button light" disabled={!editable} onClick={() => { const next = new URLSearchParams(search); next.set('geometry', '1'); navigate(`/exhibitions/${id}/${tab === '3d' ? '3d' : 'editor'}?${next}`); }}>벽·문 편집</button></div></div>
    {managedId === id && <ExhibitionManagementSheet id={id} title="전시 정보" close={() => setManagedId('')} />}
    {layouts.isError && <QueryError error={layouts.error} retry={() => void layouts.refetch()} />}
    {members.isError && <QueryError error={members.error} retry={() => void members.refetch()} />}
    <div className="panel v3-layoutbar"><div className="v3-actions" role="group" aria-label="배치 시안">{layouts.data?.items.map(l => <button className={`button ${l.id === activeLayout?.id ? '' : 'secondary'}`} key={l.id} onClick={() => setLayoutId(l.id)}>{l.name}{show.finalLayoutId === l.id ? ' · 확정' : ''}</button>)}</div><div className="v3-actions"><button className="button light" disabled={!editable || busy} onClick={() => { setDuplicate(false); setNewLayout(true); }}>＋ 빈 시안</button><button className="button light" disabled={!editable || !activeLayout || busy} onClick={() => { setDuplicate(true); setNewLayout(true); }}>시안 복제</button>{activeLayout && <LayoutRename layout={activeLayout} editable={editable && !busy} updated={refresh} />}<button className="button danger" disabled={!editable || !activeLayout || (layouts.data?.items.length ?? 0) <= 1 || busy} onClick={() => { if (activeLayout && window.confirm(`${activeLayout.name} 시안을 삭제할까요? 작품 원본은 유지됩니다.`)) void run(() => api.call('delete_api_layouts_id', { params: { id: activeLayout.id } })); }}>시안 삭제</button></div></div>
    {role && <FinalLayoutRequests exhibition={show} layouts={layouts.data?.items ?? []} activeLayoutId={activeLayout?.id ?? ''} role={role} />}
    {tab === 'manage' && <Management key={`${id}:${show.version}`} show={show} layouts={layouts.data?.items ?? []} members={members.data?.items ?? []} owner={owner} editable={editable} busy={busy} run={run} />}
    {(tab === 'editor' || tab === '3d') && activeLayout && <EditorWorkspace key={`${id}:${activeLayout.id}`} exhibitionId={id} layoutId={activeLayout.id} editable={editable} view3d={tab === '3d'} refresh={refresh} />}
    {(tab === 'simulation' || tab === 'analysis') && <SimulationPanel exhibitionId={id} layouts={layouts.data?.items ?? []} editable={editable} runId={runId} setRunId={setRunId} mode={tab} />}
    {tab === 'export' && <ExportPanel layouts={layouts.data?.items ?? []} layoutId={activeLayout?.id ?? ''} selectLayout={setLayoutId} finalLayoutId={show.finalLayoutId} runId={runId} />}
    {newLayout && <Dialog title={duplicate ? '시안 복제' : '빈 시안 만들기'} close={() => !busy && setNewLayout(false)}><form className="v3-form" onSubmit={event => {
      event.preventDefault(); const name = String(new FormData(event.currentTarget).get('name')).trim();
      void run(async () => { const result = duplicate && activeLayout ? await api.call('post_api_layouts_id_duplicate', { params: { id: activeLayout.id }, body: { name } }) : await api.call('post_api_exhibitions_id_layouts', { params: { id }, body: { name, empty: true } }); setLayoutId(result.id); setNewLayout(false); });
    }}><label>시안 이름<input name="name" maxLength={40} required /></label><p className="hint">벽과 문은 모든 시안이 공유합니다. {duplicate ? '작품 배치만 독립된 사본으로 복제합니다.' : '작품 배치가 없는 빈 시안을 만듭니다.'}</p><button className="button" disabled={busy}>만들기</button></form></Dialog>}
    {activeLayout && role && <ChatPanel key={id} exhibitionId={id} layoutId={activeLayout.id} visibility={show.visibility} />}
    <details className="v3-unavailable"><summary>추가 기능 제공 범위</summary><p>작품 소유권 이양, 회원 탈퇴·비밀번호 재설정, 전체 군중 재생과 조각 공중 배치는 현재 미제공입니다.</p></details>
  </section></ExhibitionCollaboration>;
}

function Management({ show, layouts, members, owner, editable, busy, run, inlineInfo = false, summary }: { show: Exhibition; layouts: Layout[]; members: Members; owner: boolean; editable: boolean; busy: boolean; inlineInfo?: boolean; summary?: string; run: (task: () => Promise<unknown>) => Promise<void> }) {
  const { notify } = useUi();
  const [invite, setInvite] = useState(''), [infoOpen, setInfoOpen] = useState(false);
  const metadata = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    void run(() => api.call('patch_api_exhibitions_id', { params: { id: show.id }, body: { expectedVersion: show.version, title: String(data.get('title')).trim(), description: String(data.get('description')) } }));
  };
  const information = <form className="v3-form" onSubmit={metadata}><span className="manage-kicker">EXHIBITION OVERVIEW</span><h3>전시 기본 정보</h3><label>전시 이름<input name="title" defaultValue={show.title} disabled={!editable || busy} maxLength={120} required /></label><label>전시 소개<textarea name="description" defaultValue={show.description} disabled={!editable || busy} maxLength={400} rows={4} /></label><button className="button" disabled={!editable || busy}>기본 정보 저장</button>
      <label>최종 시안<select value={show.finalLayoutId ?? ''} disabled={!owner || !editable || busy} onChange={event => void run(() => api.call('put_api_exhibitions_id_final_layout', { params: { id: show.id }, body: { expectedVersion: show.version, layoutId: event.target.value } }))}><option value="" disabled>확정할 시안 선택</option>{layouts.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      <button className="button secondary" type="button" disabled={!owner || busy || (show.visibility === 'private' && !show.finalLayoutId)} onClick={() => void run(() => api.call('patch_api_exhibitions_id_visibility', { params: { id: show.id }, body: { expectedVersion: show.version, visibility: show.visibility === 'public' ? 'private' : 'public' } }))}>{show.visibility === 'public' ? '비공개로 전환하고 편집' : '확정 시안 공개'}</button>{summary && <p className="hint">{summary}</p>}
    </form>;
  return <div className={`v3-manage-content${inlineInfo ? ' v3-manage-columns' : ''}`}>
    {inlineInfo && information}
    {!inlineInfo && <div className="v3-manage-toolbar"><button type="button" className="button secondary" disabled={busy} onClick={() => setInfoOpen(true)}>전시 정보 보기</button></div>}
    <div className="panel v3-section v3-form"><span className="manage-kicker">MEMBERS & PERMISSIONS</span><h3>참여자 및 권한 관리</h3>{members.map(member => <div className="v3-member" key={member.userId}><b>{member.name}</b><select aria-label={`${member.name} 권한`} value={member.role} disabled={!owner || member.role === 'owner' || busy} onChange={event => void run(() => api.call('patch_api_exhibitions_id_members_memberid', { params: { id: show.id, memberId: member.userId }, body: { role: event.target.value as 'edit' | 'view' } }))}>{member.role === 'owner' && <option value="owner">관리자</option>}<option value="edit">편집</option><option value="view">조회</option></select>{member.role !== 'owner' && <button className="button danger" disabled={!owner || busy} onClick={() => { if (window.confirm(`${member.name} 님의 참여 권한을 제거할까요?`)) void run(() => api.call('delete_api_exhibitions_id_members_memberid', { params: { id: show.id, memberId: member.userId } })); }}>제거</button>}</div>)}
      <form className="v3-form" onSubmit={event => { event.preventDefault(); const role = String(new FormData(event.currentTarget).get('role')) as 'edit' | 'view'; void run(async () => { const result = await api.call('post_api_exhibitions_id_invitations', { params: { id: show.id }, body: { role, expiresInDays: 7 } }); setInvite(new URL(result.invitePath, window.location.origin).href); }); }}><label>초대 권한<select name="role" disabled={!owner || busy}><option value="edit">편집</option><option value="view">조회</option></select></label><button className="button" disabled={!owner || busy}>초대 링크 생성</button></form>
      {invite && <><label>1회용 초대 링크<input readOnly value={invite} onFocus={event => event.currentTarget.select()} /></label><button className="button secondary" onClick={() => void navigator.clipboard.writeText(invite).then(() => notify('초대 링크를 복사했습니다.')).catch(() => notify('링크를 선택해 직접 복사하세요.'))}>링크 복사</button><p className="hint">7일 이내 한 번만 수락할 수 있습니다. 링크를 가진 로그인 회원에게 권한을 부여합니다.</p></>}
    </div>
    {infoOpen && <Dialog title="전시 정보" variant="bottom-sheet" close={() => !busy && setInfoOpen(false)}>{information}</Dialog>}
  </div>;
}
