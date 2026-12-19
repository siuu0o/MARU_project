import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ContractError, errorMessage, validateUpload } from '../lib/api/client';
import type { Exhibition, Layout, Operations } from '../lib/api/generated/contract';
import { Dialog, QueryError, useUi } from '../components/ui';
import { EditorWorkspace } from '../features/editor2d/EditorWorkspace';
import { SimulationPanel } from './SimulationPanel';
import { ExportPanel } from './ExportPanel';
import { LayoutRename } from './LayoutRename';
import { ChatPanel } from '../features/chat/ChatPanel';
import { SessionPresence } from '../features/collaboration/PresenceIndicator';
import { FinalLayoutRequests, FinalRequestsCard, useFinalRequests } from '../features/finalRequest/FinalLayoutRequests';
import { ExhibitionCollaboration } from '../features/collaboration/ExhibitionCollaboration';
import { ExhibitionPreview } from '../features/editor3d/ExhibitionPreview';
import { DeleteExhibition } from './DeleteExhibition';

type Members = Operations['get_api_exhibitions_id_members']['response']['items'];
type Role = Members[number]['role'];
type Run = (task: () => Promise<unknown>) => Promise<void>;
const ROLE_NAME: Record<Role, string> = { owner: '관리자', edit: '편집·실행', view: '조회 전용' };

export function ExhibitionManagementSheet({ id, close, layoutId }: { id: string; close: () => void; layoutId?: string }) {
  const { user } = useUi(), cache = useQueryClient();
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [preview, setPreview] = useState(false);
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
  // The layout open in the editor, else the final one, else the first.
  const items = layouts.data?.items ?? [];
  const previewLayout = items.find(item => item.id === layoutId)?.id ?? items.find(item => item.id === show?.finalLayoutId)?.id ?? items[0]?.id;
  const queries = [exhibition, layouts, members], failed = queries.find(query => query.isError);
  return <Dialog title="전시 상세 관리" subtitle="전시 정보 및 참여자 권한을 한곳에서 관리하세요." variant="bottom-sheet" close={() => !busy && close()}>
    {failed ? <QueryError error={failed.error} retry={() => { void Promise.all(queries.map(query => query.refetch())); }} />
      : queries.some(query => query.isPending) || !show ? <p role="status">전시와 권한 불러오는 중…</p>
      : <>
        {error && <p role="alert">{error}</p>}
        <Management show={show} layouts={layouts.data?.items ?? []} members={members.data?.items ?? []} owner={owner} role={role} editable={editable} busy={busy} run={run} inlineInfo leave={close} />
        <div className="v3-actions"><Link className="button" onClick={close} to={`/exhibitions/${encodeURIComponent(id)}/editor`}>전시 편집</Link><button type="button" className="button secondary" disabled={!previewLayout} onClick={() => setPreview(true)}>3D 전시 보기</button></div>
        {preview && previewLayout && <ExhibitionPreview exhibition={show} layouts={layouts.data?.items ?? []} layoutId={previewLayout} close={() => setPreview(false)} />}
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
  const finalRequests = useFinalRequests(id, role === 'owner');
  const waiting = role === 'owner' ? (finalRequests.data?.items ?? []).filter(item => item.status === 'pending').length : 0;
  const refresh = async () => {
    await Promise.all([cache.invalidateQueries({ queryKey: ['exhibition', id] }), cache.invalidateQueries({ queryKey: ['layouts', id] }), cache.invalidateQueries({ queryKey: ['members', id] }), cache.invalidateQueries({ queryKey: ['exhibitions'] })]);
  };
  const run = async (task: () => Promise<unknown>) => { setBusy(true); try { await task(); await refresh(); } catch (error) { notify(errorMessage(error)); } finally { setBusy(false); } };
  // ADR-0016: a deleted exhibition (or one this account can no longer open) answers 404; go back to the list.
  const gone = exhibition.error instanceof ContractError && exhibition.error.status === 404;
  useEffect(() => {
    if (!gone) return;
    notify('삭제되었거나 접근할 수 없는 전시입니다.');
    void cache.invalidateQueries({ queryKey: ['exhibitions'] });
    navigate('/mine', { replace: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);
  if (gone) return <p role="status">삭제되었거나 접근할 수 없는 전시입니다. 내 전시 목록으로 이동합니다…</p>;
  if (exhibition.isError) return <QueryError error={exhibition.error} retry={() => void exhibition.refetch()} />;
  if (!exhibition.data || layouts.isPending || members.isPending) return <p>전시와 권한 불러오는 중…</p>;
  const show = exhibition.data;
  return <ExhibitionCollaboration key={id} exhibitionId={id} layoutId={activeLayout?.id ?? ''} enabled={!!activeLayout && !!role && show.visibility === 'private'}><SessionPresence exhibitionId={id} locked={show.visibility === 'public'} /><section>
    <div className="section-head"><div><h3>{show.title}</h3></div><div className="v3-exhibition-nav"><button type="button" className="button light" aria-label={waiting ? `관리, 최종 시안 승인 요청 ${waiting}건 대기` : undefined} onClick={() => setManagedId(id)}>관리{waiting > 0 && <span className="v3-nav-badge" aria-hidden="true">{waiting}</span>}</button><div className="v3-segment" role="group" aria-label="전시 작업 전환"><Link to={`/exhibitions/${id}/editor?${search}`} aria-current={tab === 'editor' ? 'page' : undefined}>2D 편집</Link><Link to={`/exhibitions/${id}/3d?${search}`} aria-current={tab === '3d' ? 'page' : undefined}>3D 편집</Link></div><button type="button" className="button light" disabled={!editable} onClick={() => { const next = new URLSearchParams(search); next.set('geometry', '1'); navigate(`/exhibitions/${id}/${tab === '3d' ? '3d' : 'editor'}?${next}`); }}>벽·문 편집</button></div></div>
    {managedId === id && <ExhibitionManagementSheet id={id} layoutId={activeLayout?.id} close={() => setManagedId('')} />}
    {layouts.isError && <QueryError error={layouts.error} retry={() => void layouts.refetch()} />}
    {members.isError && <QueryError error={members.error} retry={() => void members.refetch()} />}
    <div className="panel v3-layoutbar"><div className="v3-actions" role="group" aria-label="배치 시안">{layouts.data?.items.map(l => <button className={`button ${l.id === activeLayout?.id ? '' : 'secondary'}`} key={l.id} onClick={() => setLayoutId(l.id)}>{l.name}{show.finalLayoutId === l.id ? ' · 확정' : ''}</button>)}</div><div className="v3-actions"><button className="button light" disabled={!editable || busy} onClick={() => { setDuplicate(false); setNewLayout(true); }}>＋ 빈 시안</button><button className="button light" disabled={!editable || !activeLayout || busy} onClick={() => { setDuplicate(true); setNewLayout(true); }}>시안 복제</button>{activeLayout && <LayoutRename layout={activeLayout} editable={editable && !busy} updated={refresh} />}<button className="button danger" disabled={!editable || !activeLayout || (layouts.data?.items.length ?? 0) <= 1 || busy} onClick={() => { if (activeLayout && window.confirm(`${activeLayout.name} 시안을 삭제할까요? 작품 원본은 유지됩니다.`)) void run(() => api.call('delete_api_layouts_id', { params: { id: activeLayout.id } })); }}>시안 삭제</button></div></div>
    {role && <FinalLayoutRequests exhibition={show} layouts={layouts.data?.items ?? []} activeLayoutId={activeLayout?.id ?? ''} role={role} />}
    {tab === 'manage' && <Management show={show} layouts={layouts.data?.items ?? []} members={members.data?.items ?? []} owner={owner} role={role} editable={editable} busy={busy} run={run} />}
    {(tab === 'editor' || tab === '3d') && activeLayout && <EditorWorkspace key={`${id}:${activeLayout.id}`} exhibitionId={id} layoutId={activeLayout.id} editable={editable} view3d={tab === '3d'} refresh={refresh} />}
    {(tab === 'simulation' || tab === 'analysis') && <SimulationPanel exhibitionId={id} layouts={layouts.data?.items ?? []} editable={editable} runId={runId} setRunId={setRunId} mode={tab} />}
    {tab === 'export' && <ExportPanel layouts={layouts.data?.items ?? []} layoutId={activeLayout?.id ?? ''} selectLayout={setLayoutId} finalLayoutId={show.finalLayoutId} runId={runId} />}
    {newLayout && <Dialog title={duplicate ? '시안 복제' : '빈 시안 만들기'} close={() => !busy && setNewLayout(false)}><form className="v3-form" onSubmit={event => {
      event.preventDefault(); const name = String(new FormData(event.currentTarget).get('name')).trim();
      void run(async () => { const result = duplicate && activeLayout ? await api.call('post_api_layouts_id_duplicate', { params: { id: activeLayout.id }, body: { name } }) : await api.call('post_api_exhibitions_id_layouts', { params: { id }, body: { name, empty: true } }); setLayoutId(result.id); setNewLayout(false); });
    }}><label>시안 이름<input name="name" maxLength={40} required /></label><p className="hint">벽과 문은 모든 시안이 공유합니다. {duplicate ? '작품 배치만 독립된 사본으로 복제합니다.' : '작품 배치가 없는 빈 시안을 만듭니다.'}</p><button className="button" disabled={busy}>만들기</button></form></Dialog>}
    {activeLayout && role && <ChatPanel key={id} exhibitionId={id} layoutId={activeLayout.id} visibility={show.visibility} canPropose={role === 'edit' && show.visibility !== 'public' && (layouts.data?.items ?? []).some(layout => layout.id !== show.finalLayoutId)} />}
    <details className="v3-unavailable"><summary>추가 기능 제공 범위</summary><p>작품 소유권 이양, 회원 탈퇴·비밀번호 재설정, 전체 군중 재생과 조각 공중 배치는 현재 미제공입니다.</p></details>
  </section></ExhibitionCollaboration>;
}

function Management({ show, layouts, members, owner, role, editable, busy, run, inlineInfo = false, leave }: { show: Exhibition; layouts: Layout[]; members: Members; owner: boolean; role?: Role; editable: boolean; busy: boolean; run: Run; inlineInfo?: boolean; leave?: () => void }) {
  const [infoOpen, setInfoOpen] = useState(false);
  // The separate information sheet (manage tab) closes once a save went through, as before.
  useEffect(() => setInfoOpen(false), [show.version]);
  const overview = <Overview show={show} layouts={layouts} members={members} owner={owner} role={role} editable={editable} busy={busy} run={run} />;
  return <div className={`v3-manage-content${inlineInfo ? ' v3-manage-columns' : ''}`}>
    {inlineInfo && overview}
    {!inlineInfo && <div className="v3-manage-toolbar"><button type="button" className="button secondary" disabled={busy} onClick={() => setInfoOpen(true)}>전시 정보 보기</button></div>}
    <MembersPanel show={show} layouts={layouts} members={members} owner={owner} role={role} busy={busy} run={run} leave={leave} />
    {owner && <DeleteExhibition show={show} busy={busy} leave={leave} />}
    {infoOpen && <Dialog title="전시 정보" variant="bottom-sheet" close={() => !busy && setInfoOpen(false)}>{overview}</Dialog>}
  </div>;
}

/** Poster, name, description and a block summary of the exhibition, as in the original "전시 상세 관리" design. */
function Overview({ show, layouts, members, owner, role, editable, busy, run }: { show: Exhibition; layouts: Layout[]; members: Members; owner: boolean; role?: Role; editable: boolean; busy: boolean; run: Run }) {
  const artworks = useQuery({ queryKey: ['exhibition-artworks', show.id], queryFn: () => api.call('get_api_exhibitions_id_artworks', { params: { id: show.id } }) });
  const [description, setDescription] = useState(show.description ?? '');
  useEffect(() => setDescription(show.description ?? ''), [show.description]);
  const metadata = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    void run(() => api.call('patch_api_exhibitions_id', { params: { id: show.id }, body: { expectedVersion: show.version, title: String(data.get('title')).trim(), description: String(data.get('description')) } }));
  };
  const finalLayout = layouts.find(layout => layout.id === show.finalLayoutId);
  const blocks: [string, string][] = [
    ['내 역할', role ? ROLE_NAME[role] : '-'],
    ['전시 공간', `${show.widthM} × ${show.depthM} m`],
    ['최종 시안', finalLayout?.name ?? '아직 정하지 않음'],
    ['배치 시안', `${layouts.length}개`],
    ['등록 작품', artworks.data ? `${artworks.data.items.length}점` : artworks.isError ? '확인 못 함' : '…'],
    ['참여 인원', `${members.length}명`],
  ];
  const headingId = useId();
  return <section className="v3-form v3-manage-overview" aria-labelledby={headingId}>
    <div className="manage-section-header"><div><span className="manage-kicker">EXHIBITION OVERVIEW</span><h3 id={headingId}>전시 기본 정보</h3></div><span className={`tag status-${show.visibility}`}>{show.visibility === 'public' ? '공개 · 편집 잠김' : '비공개'}</span></div>
    <Poster key={show.posterUrl ?? 'default'} show={show} editable={editable} busy={busy} run={run} />
    <form key={show.version} className="v3-form" onSubmit={metadata}>
      <label><span>전시 이름{editable && <span className="v3-manage-optional" aria-hidden="true"> (수정 가능)</span>}</span><input name="title" aria-label="전시 이름" defaultValue={show.title} disabled={!editable || busy} maxLength={120} required /></label>
      <label>전시 소개<textarea name="description" value={description} onChange={event => setDescription(event.target.value)} disabled={!editable || busy} maxLength={400} rows={4} placeholder="관람객에게 보여줄 간단한 전시 소개를 입력하세요." /></label>
      <div className="manage-desc-foot"><small>저장하면 모든 참여자에게 같은 내용이 보입니다.</small><span aria-label="전시 소개 글자 수">{description.length} / 400</span></div>
      <button className="button" disabled={!editable || busy}>기본 정보 저장</button>
    </form>
    <dl className="manage-info-grid" aria-label="전시 요약">{blocks.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <div className="v3-manage-publish">
      <label>최종 시안<select value={show.finalLayoutId ?? ''} disabled={!owner || !editable || busy} onChange={event => void run(() => api.call('put_api_exhibitions_id_final_layout', { params: { id: show.id }, body: { expectedVersion: show.version, layoutId: event.target.value || null } }))}>{/* ADR-0017: the owner can go back to "nothing decided", except while public. */}<option value="" disabled={show.visibility === 'public'}>선택 안 함</option>{layouts.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      <button className="button secondary" type="button" disabled={!owner || busy || (show.visibility === 'private' && !show.finalLayoutId)} onClick={() => void run(() => api.call('patch_api_exhibitions_id_visibility', { params: { id: show.id }, body: { expectedVersion: show.version, visibility: show.visibility === 'public' ? 'private' : 'public' } }))}>{show.visibility === 'public' ? '비공개로 전환하고 편집' : '확정 시안 공개'}</button>
    </div>
  </section>;
}

/** ADR-0013: upload a poster asset, then point the exhibition at it; null brings back the default image. */
function Poster({ show, editable, busy, run }: { show: Exhibition; editable: boolean; busy: boolean; run: Run }) {
  const input = useRef<HTMLInputElement>(null), [broken, setBroken] = useState(false), [error, setError] = useState('');
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    try { validateUpload(file, 'poster'); } catch (cause) { setError(errorMessage(cause)); return; }
    setError('');
    void run(async () => {
      const posterAssetId = await api.upload(file, show.id, 'poster');
      await api.call('patch_api_exhibitions_id', { params: { id: show.id }, body: { expectedVersion: show.version, posterAssetId } });
    });
  };
  const url = show.posterUrl && !broken ? show.posterUrl : '';
  return <div className="v3-poster">
    {url ? <img className="manage-cover" src={url} alt={`${show.title} 전시 포스터`} onError={() => setBroken(true)} />
      : <div className="manage-cover v3-poster-default" role="img" aria-label="기본 전시 이미지"><span aria-hidden="true">MARU EXHIBITION</span><b aria-hidden="true">{show.title}</b></div>}
    <div className="poster-upload-controls">
      <button type="button" className="button secondary" disabled={!editable || busy} onClick={() => input.current?.click()}>▣ 전시 포스터 변경</button>
      <input ref={input} type="file" accept="image/png,image/jpeg" hidden aria-label="전시 포스터 파일" onChange={pick} />
      <button type="button" className="button secondary" disabled={!editable || busy || !show.posterUrl} onClick={() => void run(() => api.call('patch_api_exhibitions_id', { params: { id: show.id }, body: { expectedVersion: show.version, posterAssetId: null } }))}>기본 이미지로 되돌리기</button>
      <small>권장 비율 2:3 (예: 600 × 900px) · JPG, PNG · 최대 8MB</small>
      {error && <p role="alert">{error}</p>}
    </div>
  </div>;
}

function MembersPanel({ show, layouts, members, owner, role, busy, run, leave }: { show: Exhibition; layouts: Layout[]; members: Members; owner: boolean; role?: Role; busy: boolean; run: Run; leave?: () => void }) {
  const { user, notify } = useUi();
  const [invite, setInvite] = useState(''), [inviteRole, setInviteRole] = useState<'edit' | 'view'>('edit'), uid = useId();
  const create = () => void run(async () => {
    const result = await api.call('post_api_exhibitions_id_invitations', { params: { id: show.id }, body: { role: inviteRole, expiresInDays: 7 } });
    setInvite(new URL(result.invitePath, window.location.origin).href);
  });
  return <section className="v3-form v3-manage-members" aria-labelledby={`${uid}-members`}>
    <div className="invite-head"><div><span className="manage-kicker">MEMBERS & PERMISSIONS</span><h3 id={`${uid}-members`}>참여자 및 권한 관리</h3><p className="hint">전시별로 참여자를 초대하고 권한을 지정합니다.</p></div><button type="button" className="button" disabled={!owner || busy} onClick={create}>＋ 참여자 초대</button></div>
    <fieldset className="v3-invite-roles" disabled={!owner || busy}><legend>초대 권한</legend><div className="manage-permission-guide">
      {([['edit', '편집·실행', '전시·시안 편집, 시뮬레이션 실행'], ['view', '조회 전용', '전시 내용과 시뮬레이션 결과 열람']] as const).map(([value, name, detail]) => <label key={value} className={inviteRole === value ? 'selected' : undefined}>
        <input type="radio" name={`${uid}-invite-role`} value={value} checked={inviteRole === value} onChange={() => setInviteRole(value)} /><b>{name}</b><small>{detail}</small>
      </label>)}
    </div></fieldset>
    {invite && <div className="v3-manage-invite"><label>1회용 초대 링크<input readOnly value={invite} onFocus={event => event.currentTarget.select()} /></label><button type="button" className="button secondary" onClick={() => void navigator.clipboard.writeText(invite).then(() => notify('초대 링크를 복사했습니다.')).catch(() => notify('링크를 선택해 직접 복사하세요.'))}>링크 복사</button></div>}
    <div className="manage-member-heading">참여자 목록 <span>({members.length}명)</span></div>
    <ul className="v3-member-list">{members.map(member => <li className="v3-member" key={member.userId}>
      <span className={`person-avatar ${member.role === 'owner' ? 'me' : member.role === 'edit' ? 'p2' : 'p3'}`} aria-hidden="true">{member.name.trim().slice(0, 1) || '?'}</span>
      <span className="v3-member-name"><b>{member.name}</b><small>{member.userId === user?.id ? '나 · ' : ''}{member.role === 'owner' ? '전시 생성자 · 모든 권한' : member.role === 'edit' ? '전시·시안 편집, 시뮬레이션 실행' : '열람만 가능'}</small></span>
      {member.role === 'owner' ? <span className="v3-role-badge" aria-label={`${member.name} 권한`}>최고 관리자</span>
        : <><select aria-label={`${member.name} 권한`} value={member.role} disabled={!owner || busy} onChange={event => void run(() => api.call('patch_api_exhibitions_id_members_memberid', { params: { id: show.id, memberId: member.userId }, body: { role: event.target.value as 'edit' | 'view' } }))}><option value="edit">편집</option><option value="view">조회</option></select>
          {owner && <button type="button" className="button danger" disabled={busy} onClick={() => { if (window.confirm(`${member.name} 님의 참여 권한을 제거할까요?`)) void run(() => api.call('delete_api_exhibitions_id_members_memberid', { params: { id: show.id, memberId: member.userId } })); }}>제거</button>}</>}
    </li>)}</ul>
    <FinalRequestsCard exhibition={show} layouts={layouts} role={role} leave={leave} />
    <p className="manage-local-note">※ 초대는 1회용 링크로 전달되며 초대 이메일은 발송되지 않습니다. 링크는 7일 안에 한 번만 수락할 수 있고, 링크를 연 로그인 회원에게 선택한 권한을 부여합니다.</p>
  </section>;
}
