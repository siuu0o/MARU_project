import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api/client';
import type { Exhibition, FinalLayoutRequest, FinalRequestReport, Layout } from '../../lib/api/generated/contract';
import { Dialog, useUi } from '../../components/ui';
import { useExhibitionCollaboration } from '../collaboration/ExhibitionCollaboration';
import { CHAT_NOTICE, STATUS_LABEL, formatMeters, formatPercent, formatSeconds, latestOwnForLayout, needsPolling, pendingForLayout, reportInProgress, reportLabel, sortRequests } from './requests';
import { onProposal } from './proposal';

type Role = 'owner' | 'edit' | 'view';
const when = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** One cached list per exhibition; it is polled only while a report is still being written (completion is not broadcast). */
export function useFinalRequests(id: string, enabled = true) {
  return useQuery({
    queryKey: ['final-requests', id],
    queryFn: () => api.call('get_api_exhibitions_id_final_layout_requests', { params: { id } }),
    refetchInterval: query => needsPolling(query.state.data?.items ?? []) ? 3000 : false,
    enabled,
  });
}

function useRefresh(id: string) {
  const cache = useQueryClient();
  return async (approved = false) => {
    await Promise.all([
      cache.invalidateQueries({ queryKey: ['final-requests', id] }),
      ...(approved ? [cache.invalidateQueries({ queryKey: ['exhibition', id] }), cache.invalidateQueries({ queryKey: ['exhibitions'] }), cache.invalidateQueries({ queryKey: ['layouts', id] })] : []),
    ]);
  };
}

/**
 * ADR-0010/0011 final-layout approval requests: edit members ask for a layout to become final from the layout bar; the
 * owner reviews them in the exhibition management sheet (FinalRequestsCard). The server enforces roles, the public lock
 * and LAYOUT_CHANGED; the buttons here only mirror those rules. This bar also keeps the list fresh over the WebSocket.
 */
export function FinalLayoutRequests({ exhibition, layouts, activeLayoutId, role }: { exhibition: Exhibition; layouts: Layout[]; activeLayoutId: string; role: Role }) {
  const { user } = useUi(), collaboration = useExhibitionCollaboration();
  const id = exhibition.id;
  const list = useFinalRequests(id);
  // `chat` turns on "팀 채팅도 보고서 요약에 포함" when the dialog is opened from a chat summary (ADR-0015).
  const [requesting, setRequesting] = useState<false | { chatSummaryId: string | null }>(false), [sheet, setSheet] = useState<string | null>(null);
  const refresh = useRefresh(id);
  useEffect(() => collaboration?.subscribe({
    // A reconnect trusts the list GET (ws.protocol.md); an approval changes the exhibition's final layout and version.
    sync: () => refresh(),
    status: () => {}, interrupted: () => {},
    event: event => {
      if (event.type !== 'finalRequest.changed') return;
      const request = event.payload.request as Partial<FinalLayoutRequest> | undefined;
      void refresh(request?.status === 'approved');
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [collaboration, id]);

  const items = sortRequests(list.data?.items ?? []);
  const active = layouts.find(layout => layout.id === activeLayoutId), locked = exhibition.visibility === 'public';
  const activePending = active ? pendingForLayout(items, active.id) : undefined;
  const own = active && user ? latestOwnForLayout(items, active.id, user.id) : undefined;
  const canRequest = role === 'edit' && !!active && exhibition.finalLayoutId !== active.id;
  // "시안 제안하기" under a chat summary: open the request dialog, or the open request when this layout already has one.
  const proposal = useRef({ active, activePending, canRequest, locked });
  proposal.current = { active, activePending, canRequest, locked };
  useEffect(() => onProposal(({ layoutId, chatSummaryId }) => {
    const { active: layout, activePending: open, canRequest: allowed, locked: closed } = proposal.current;
    if (!layout || layout.id !== layoutId || !allowed || closed) return;
    if (open) setSheet(open.id); else setRequesting({ chatSummaryId });
  }), []);
  // The owner checks requests in the management sheet; the header's 관리 button carries the pending count.
  if (role === 'owner') return null;
  if (list.isError) return <div className="panel v3-final-bar" role="region" aria-label="최종 시안 승인"><p role="alert">최종 시안 승인 요청을 불러오지 못했습니다. {errorMessage(list.error)}</p><button className="button light" onClick={() => void list.refetch()}>다시 불러오기</button></div>;
  if (!list.data || (!items.length && !canRequest)) return null;
  return <div className="panel v3-final-bar" role="region" aria-label="최종 시안 승인">
    {canRequest && active && (activePending
      ? <p className="v3-final-line"><span><b>{active.name}</b> 최종 시안 {STATUS_LABEL.pending}{activePending.requestedBy.userId === user?.id ? '' : ` · ${activePending.requestedBy.name} 요청`}</span><button className="button light" onClick={() => setSheet(activePending.id)}>요청 보기</button></p>
      : <p className="v3-final-line"><span>{own?.status === 'rejected' ? <><b>{active.name}</b> 요청이 반려됐습니다{own.decisionNote ? `: ${own.decisionNote}` : '.'}</> : <>이 시안을 최종 시안으로 정하려면 관리자에게 승인을 요청하세요.</>}</span><button className="button" disabled={locked} title={locked ? '공개 중에는 요청할 수 없습니다.' : undefined} onClick={() => setRequesting({ chatSummaryId: null })}>최종 시안으로 요청</button></p>)}
    {items.length > 0 && <button type="button" className="v3-final-history" onClick={() => setSheet(items[0].id)}>요청 기록 {items.length}건</button>}
    {requesting && active && <RequestDialog exhibitionId={id} layout={active} chatSummaryId={requesting.chatSummaryId} close={() => setRequesting(false)} created={request => { setRequesting(false); setSheet(request.id); void refresh(); }} />}
    {sheet !== null && <RequestSheet exhibition={exhibition} layouts={layouts} items={items} role={role} userId={user?.id ?? ''} selectedId={sheet} select={setSheet} close={() => setSheet(null)} refresh={refresh} />}
  </div>;
}

const CARD_LIMIT = 4;

/** The management sheet's request card: every role sees the list, the owner reviews (approve/reject) from here. */
export function FinalRequestsCard({ exhibition, layouts, role, leave }: { exhibition: Exhibition; layouts: Layout[]; role?: Role; leave?: () => void }) {
  const { user } = useUi(), list = useFinalRequests(exhibition.id, !!role), refresh = useRefresh(exhibition.id);
  const [sheet, setSheet] = useState<string | null>(null), headingId = useId();
  const items = sortRequests(list.data?.items ?? []), pending = items.filter(item => item.status === 'pending').length;
  const shown = items.slice(0, CARD_LIMIT);
  return <section className="approval-panel v3-final-card" aria-labelledby={headingId}>
    <header><h4 id={headingId}>최종 시안 승인 요청</h4>{pending > 0 && <span className="v3-final-status pending">대기 {pending}건</span>}</header>
    {!role ? <p className="hint">참여자만 볼 수 있습니다.</p>
      : list.isError ? <p role="alert">승인 요청을 불러오지 못했습니다. {errorMessage(list.error)} <button type="button" className="button light" onClick={() => void list.refetch()}>다시 불러오기</button></p>
      : !list.data ? <p role="status" className="hint">승인 요청 불러오는 중…</p>
      : !items.length ? <p className="hint">접수된 승인 요청이 없습니다.</p>
      : <>
        <ul>{shown.map(item => <li key={item.id}>
          <div><b>{item.layoutName}</b><small>{item.requestedBy.name} · {when(item.createdAt)} · {reportLabel(item.report)}</small></div>
          <span className={`v3-final-status ${item.status}`}>{STATUS_LABEL[item.status]}</span>
          <button type="button" className={`button ${role === 'owner' && item.status === 'pending' ? '' : 'light'}`} aria-label={`${item.layoutName} 승인 요청 ${role === 'owner' && item.status === 'pending' ? '검토하기' : '보기'}`} onClick={() => setSheet(item.id)}>{role === 'owner' && item.status === 'pending' ? '검토하기' : '보기'}</button>
        </li>)}</ul>
        {items.length > CARD_LIMIT && <button type="button" className="v3-final-history" onClick={() => setSheet(items[CARD_LIMIT].id)}>요청 기록 {items.length}건 모두 보기</button>}
      </>}
    {sheet !== null && role && <RequestSheet exhibition={exhibition} layouts={layouts} items={items} role={role} userId={user?.id ?? ''} selectedId={sheet} select={setSheet} close={() => setSheet(null)} leave={() => { setSheet(null); leave?.(); }} refresh={refresh} />}
  </section>;
}

/** From a chat summary (ADR-0015) the report uses that summary instead of the chat itself; otherwise the chat is opt-in (ADR-0011). */
function RequestDialog({ exhibitionId, layout, chatSummaryId, close, created }: { exhibitionId: string; layout: Layout; chatSummaryId: string | null; close: () => void; created: (request: FinalLayoutRequest) => void }) {
  const [message, setMessage] = useState(''), [includeChat, setIncludeChat] = useState(!!chatSummaryId), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    const chat = chatSummaryId && includeChat ? { chatSummaryId } : { includeChat };
    try { created(await api.call('post_api_exhibitions_id_final_layout_requests', { params: { id: exhibitionId }, body: { layoutId: layout.id, message: message.trim(), ...chat } })); }
    catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  return <Dialog title="최종 시안 승인 요청 보내기" close={() => !busy && close()}><form className="v3-form" onSubmit={event => void submit(event)}>
    <p><b>{layout.name}</b> 시안을 최종 시안으로 정해 달라고 관리자에게 요청합니다. 요청과 함께 요약 보고서가 자동으로 만들어집니다.</p>
    <label>요청 메시지 (선택)<textarea value={message} maxLength={300} rows={3} onChange={event => setMessage(event.target.value)} placeholder="관리자에게 전할 말" /></label>
    {chatSummaryId ? <>
      <label className="v3-final-check"><input type="checkbox" checked={includeChat} onChange={event => setIncludeChat(event.target.checked)} />채팅 요약을 보고서에 함께 넣기</label>
      <p className="hint">채팅 요약에서 시작한 제안입니다. 채팅 원문은 다시 보내지 않고, 채팅창의 요약만 보고서 자료로 씁니다.</p>
    </> : <>
      <label className="v3-final-check"><input type="checkbox" checked={includeChat} onChange={event => setIncludeChat(event.target.checked)} />팀 채팅도 보고서 요약에 포함</label>
      <p className="hint">{CHAT_NOTICE}</p>
    </>}
    {error && <p role="alert">{error}</p>}
    <button className="button" disabled={busy}>{busy ? '요청 보내는 중…' : '요청 보내기'}</button>
  </form></Dialog>;
}

function RequestSheet({ exhibition, layouts, items, role, userId, selectedId, select, close, leave, refresh }: { exhibition: Exhibition; layouts: Layout[]; items: FinalLayoutRequest[]; role: Role; userId: string; selectedId: string; select: (id: string) => void; close: () => void; leave?: () => void; refresh: (approved?: boolean) => Promise<void> }) {
  const selected = items.find(item => item.id === selectedId) ?? items[0];
  return <Dialog title="최종 시안 승인 요청" variant="bottom-sheet" close={close}><div className="v3-final-sheet">
    <nav aria-label="승인 요청 목록"><ul>{items.map(item => <li key={item.id}><button type="button" aria-current={item.id === selected?.id ? 'true' : undefined} onClick={() => select(item.id)}>
      <span><b>{item.layoutName}</b><span className={`v3-final-status ${item.status}`}>{STATUS_LABEL[item.status]}</span></span><small>{item.requestedBy.name} · {when(item.createdAt)}</small>
    </button></li>)}</ul></nav>
    {selected ? <RequestDetail key={selected.id} request={selected} exhibition={exhibition} layouts={layouts} role={role} userId={userId} close={leave ?? close} refresh={refresh} /> : <p>요청이 없습니다.</p>}
  </div></Dialog>;
}

function RequestDetail({ request, exhibition, layouts, role, userId, close, refresh }: { request: FinalLayoutRequest; exhibition: Exhibition; layouts: Layout[]; role: Role; userId: string; close: () => void; refresh: (approved?: boolean) => Promise<void> }) {
  const cache = useQueryClient(), navigate = useNavigate(), { id: routeId, tab } = useParams(), [search] = useSearchParams();
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [rejecting, setRejecting] = useState(false), [note, setNote] = useState(''), [chat, setChat] = useState(false);
  const pending = request.status === 'pending', locked = exhibition.visibility === 'public';
  const owner = role === 'owner', requester = request.requestedBy.userId === userId;
  const layout = layouts.find(item => item.id === request.layoutId);
  const changed = pending && !!layout && layout.version !== request.layoutVersion;
  const params = { id: exhibition.id, requestId: request.id };
  const act = async (task: () => Promise<unknown>, approved = false) => {
    setBusy(true); setError('');
    try { await task(); await refresh(approved); }
    catch (cause) { setError(errorMessage(cause)); await refresh(); } finally { setBusy(false); }
  };
  const approve = () => act(async () => {
    const result = await api.call('post_api_exhibitions_id_final_layout_requests_requestid_decision', { params, body: { decision: 'approved', expectedVersion: exhibition.version } });
    cache.setQueryData(['exhibition', exhibition.id], result.exhibition);
  }, true);
  const reject = (event: FormEvent) => { event.preventDefault(); void act(async () => { await api.call('post_api_exhibitions_id_final_layout_requests_requestid_decision', { params, body: { decision: 'rejected', note: note.trim(), expectedVersion: exhibition.version } }); setRejecting(false); }); };
  const viewLayout = () => {
    // Keep the editor's own query (run, view) only when already inside this exhibition; from the list start clean.
    const next = new URLSearchParams(routeId === exhibition.id ? search : undefined); next.set('layout', request.layoutId);
    close(); navigate(`/exhibitions/${encodeURIComponent(exhibition.id)}/${tab === '3d' ? '3d' : 'editor'}?${next}`);
  };
  return <article className="v3-final-detail" aria-label={`${request.layoutName} 승인 요청`}>
    <header><h3>{request.layoutName}</h3><span className={`v3-final-status ${request.status}`}>{STATUS_LABEL[request.status]}</span></header>
    <p className="hint">요청 {request.requestedBy.name} · {when(request.createdAt)}{request.decidedBy && request.decidedAt ? ` · ${request.status === 'approved' ? '승인' : request.status === 'rejected' ? '반려' : '처리'} ${request.decidedBy.name} · ${when(request.decidedAt)}` : ''}</p>
    {request.message && <blockquote className="v3-final-message">{request.message}</blockquote>}
    {request.decisionNote && <p className="v3-final-note"><b>반려 사유</b> {request.decisionNote}</p>}
    <Report report={request.report} />
    {changed && <p className="notice" role="note">요청 뒤에 이 시안의 배치가 바뀌었습니다. 바뀐 배치는 승인할 수 없으니 요청자에게 새 요청을 받아 주세요.</p>}
    {pending && locked && <p className="hint">공개 중에는 요청을 처리할 수 없습니다.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="v3-actions">
      <button type="button" className="button secondary" disabled={!layout} onClick={viewLayout}>시안 보기</button>
      {owner && pending && <><button type="button" className="button" disabled={busy || locked || changed} onClick={() => void approve()}>승인</button><button type="button" className="button danger" disabled={busy || locked || rejecting} onClick={() => setRejecting(true)}>반려</button></>}
      {requester && pending && <button type="button" className="button light" disabled={busy || locked} onClick={() => void act(() => api.call('delete_api_exhibitions_id_final_layout_requests_requestid', { params }))}>요청 철회</button>}
    </div>
    {rejecting && <form className="v3-form v3-final-reject" onSubmit={reject}>
      <label>반려 사유<textarea value={note} maxLength={300} rows={3} required autoFocus onChange={event => setNote(event.target.value)} /></label>
      <div className="v3-actions"><button className="button danger" disabled={busy || !note.trim()}>반려하기</button><button type="button" className="button light" disabled={busy} onClick={() => setRejecting(false)}>취소</button></div>
    </form>}
    {(owner || requester) && pending && !reportInProgress(request.report) && <div className="v3-final-regenerate">
      <label className="v3-final-check"><input type="checkbox" checked={chat} onChange={event => setChat(event.target.checked)} />팀 채팅도 요약에 포함</label>
      <p className="hint">{CHAT_NOTICE}</p>
      <button type="button" className="button light" disabled={busy || locked} onClick={() => void act(() => api.call('post_api_exhibitions_id_final_layout_requests_requestid_report', { params, body: { includeChat: chat } }))}>보고서 다시 만들기</button>
    </div>}
  </article>;
}

function Report({ report }: { report: FinalRequestReport }) {
  const facts = report.facts, sim = facts?.simulation, seen = facts?.observation;
  return <section className="v3-final-report" aria-label="요약 보고서">
    <header><h4>요약 보고서</h4><span className={`v3-final-chip ${report.source ?? report.status}`}>{reportLabel(report)}</span></header>
    {reportInProgress(report) ? <p role="status">보고서를 만드는 중입니다. 완성되면 자동으로 표시됩니다. 보고서와 관계없이 승인·반려할 수 있습니다.</p>
      : report.status === 'failed' ? <p>보고서를 만들지 못했습니다. 다시 만들거나 보고서 없이 판단해 주세요.</p>
      : <>
        {report.summary && <p className="v3-final-summary">{report.summary}</p>}
        {report.highlights.length > 0 && <><h5>좋은 점</h5><ul>{report.highlights.map((line, index) => <li key={index}>{line}</li>)}</ul></>}
        {report.concerns.length > 0 && <><h5>살펴볼 점</h5><ul>{report.concerns.map((line, index) => <li key={index}>{line}</li>)}</ul></>}
        {facts && <>
          <dl className="v3-final-facts">
            <div><dt>배치 작품</dt><dd>{facts.placementCount}점</dd></div>
            {sim ? <>
              <div><dt>시뮬레이션</dt><dd>관람객 {sim.visitorCount ?? '-'}명 · {sim.repetitions ?? '-'}회 반복</dd></div>
              <div><dt>평균 이동 거리</dt><dd>{formatMeters(sim.meanTravelDistanceM)}</dd></div>
              <div><dt>평균 이동 시간</dt><dd>{formatSeconds(sim.meanTravelTimeSec)}</dd></div>
              <div><dt>평균 혼잡 대기</dt><dd>{formatSeconds(sim.meanCongestionWaitSec)}</dd></div>
            </> : <div><dt>시뮬레이션</dt><dd>요청한 배치로 끝난 시뮬레이션이 없습니다</dd></div>}
            <div><dt>실제 관람 기록</dt><dd>{seen ? `${seen.sessionCount}회 방문 · 작품 관람 ${seen.artworkViewCount}회${seen.meanViewDurationSec !== null ? ` · 평균 ${formatSeconds(seen.meanViewDurationSec)}` : ''}` : '기록 없음'}</dd></div>
            <div><dt>팀 채팅</dt><dd>{facts.chat ? `메시지 ${facts.chat.messageCount}개 · 참여자 ${facts.chat.participantCount}명` : '포함하지 않음'}</dd></div>
          </dl>
          {sim && sim.artworks.length > 0 && <table className="v3-final-artworks"><caption>작품별 방문율 (상위 {Math.min(5, sim.artworks.length)}점)</caption>
            <thead><tr><th scope="col">작품</th><th scope="col">방문율</th><th scope="col">평균 관람</th></tr></thead>
            <tbody>{sim.artworks.slice(0, 5).map(art => <tr key={art.artworkId}><td>{art.title || '제목 없음'}</td><td>{formatPercent(art.visitRate)}</td><td>{formatSeconds(art.meanStaySec)}</td></tr>)}</tbody>
          </table>}
        </>}
        {report.generatedAt && <p className="hint">{when(report.generatedAt)} 작성</p>}
      </>}
  </section>;
}
