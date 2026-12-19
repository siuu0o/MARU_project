import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { api, errorMessage } from '../lib/api/client';
import type { Artwork, PointXZ } from '../lib/api/generated/contract';
import { Dialog, QueryError } from '../components/ui';
import { CONSENT_VERSION, forgetVisit, loadVisit, loadVisitHistory, saveVisit, saveVisitHistory, VisitRecorder, type VisitSession } from '../features/visitor/session';
import { spawn } from '../features/visitor/movement';
import { ImmersiveStage } from '../features/visitor/ImmersiveStage';

const VisitorViewer = lazy(() => import('../features/visitor/VisitorViewer'));

function ActiveVisit({ session, done }: { session: VisitSession; done: (next: VisitSession | null) => void }) {
  const cache = useQueryClient();
  const scene = useQuery({ queryKey: ['visit-scene', session.sessionId], queryFn: () => api.call('get_api_visits_sessionid_scene', {
    params: { sessionId: session.sessionId }, visitToken: session.visitToken,
  }), staleTime: 0, gcTime: 0, refetchOnMount: 'always', refetchInterval: 8 * 60 * 1000, refetchOnWindowFocus: true, retry: false });
  const position = useRef<PointXZ>({ xM: 0, zM: 0 });
  const [status, setStatus] = useState('관람 기록 준비 중');
  const [fatal, setFatal] = useState(false), [busy, setBusy] = useState(false), [paused, setPaused] = useState(false);
  const [error, setError] = useState(''), [artwork, setArtwork] = useState<Artwork | null>(null);
  const [viewerReady, setViewerReady] = useState(false), [moved, setMoved] = useState(false);
  const markReady = useCallback(() => setViewerReady(true), []), markMoved = useCallback(() => setMoved(true), []);
  const recorder = useRef<VisitRecorder | null>(null);
  const refreshAt = useRef(0);
  const refreshScene = useCallback(() => { if (Date.now() - refreshAt.current < 30000) return; refreshAt.current = Date.now(); void scene.refetch(); }, [scene.refetch]);
  const viewedArtwork = artwork ? scene.data?.artworks.find(item => item.id === artwork.id) ?? artwork : null;
  const ready = !!scene.data && scene.isFetchedAfterMount && !scene.isError;
  useEffect(() => {
    if (!ready || !scene.data) return;
    try { position.current = spawn(scene.data); } catch (cause) { setError(errorMessage(cause)); setFatal(true); return; }
    const current = new VisitRecorder(session, () => position.current, (message, isFatal) => { setStatus(message); if (isFatal) setFatal(true); });
    recorder.current = current; current.start();
    const hide = () => { if (document.hidden) { current.view(); setArtwork(null); } };
    const leave = () => { current.stop(); void current.flush(true).catch(() => {}); };
    document.addEventListener('visibilitychange', hide); window.addEventListener('pagehide', leave);
    const resume = () => { if (!session.finished) current.start(); };
    window.addEventListener('pageshow', resume);
    return () => { current.stop(); void current.flush(true).catch(() => {}); recorder.current = null;
      document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', leave); window.removeEventListener('pageshow', resume); };
    // Signed URL refreshes must not reset the clock or create a second interval.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.sessionId, ready]);
  const onPosition = useCallback((point: PointXZ) => { position.current = point; }, []);
  const openArtwork = useCallback((art: Artwork) => { if (recorder.current) { recorder.current.view(art.id); setArtwork(art); } }, []);
  const closeArtwork = () => { recorder.current?.view(); setArtwork(null); };
  const end = async (revoke: boolean) => {
    setBusy(true); setPaused(true); setError(''); document.exitPointerLock?.(); closeArtwork();
    try {
      if (revoke) await recorder.current?.settle().catch(() => {});
      else await recorder.current?.settle();
      const options = { params: { sessionId: session.sessionId }, visitToken: session.visitToken, body: {} };
      if (revoke) { await api.call('post_api_visits_sessionid_revoke', options); recorder.current?.discard(); forgetVisit(session.exhibitionId); done(null); }
      else { await api.call('post_api_visits_sessionid_finish', options); recorder.current?.discard(); const next = { ...session, finished: true }; saveVisit(next); done(next); }
      cache.removeQueries({ queryKey: ['visit-scene', session.sessionId] });
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const show = ready ? scene.data?.exhibition : undefined;
  // Full screen from the moment of entry, with a loading screen and a short controls guide (shared with the editors' preview).
  return <ImmersiveStage className="v3-visit-screen" label="동의 기반 공개 전시 관람" kicker="MARU · 3D EXHIBITION" title={show?.title ?? '공개 전시 관람'}
    subtitle="선택된 배치: 최종 확정안 · 조명과 배치는 관람 중 변경할 수 없습니다" poster={show?.posterUrl}
    ready={viewerReady || scene.isError || fatal} active={moved} exitLabel="전시 나가기" exitDisabled={busy} onExit={() => void end(false)}
    hud={<span className="v3-immersive-status" role="status">{status}</span>}
    actions={<button type="button" className="button danger v3-immersive-revoke" disabled={busy} onClick={() => void end(true)}>동의 철회·기록 삭제</button>}
    notices={(scene.isError || error || fatal) && <>
      {scene.isError && <QueryError error={scene.error} retry={() => void scene.refetch()} />}
      {error && <div className="notice" role="alert"><p>{error}</p>{paused && !fatal && <button className="button secondary" onClick={() => { setPaused(false); recorder.current?.start(); setError(''); }}>관람 계속</button>} <Link className="button secondary" to="/">기록을 중지하고 목록으로</Link></div>}
      {fatal && <p className="notice" role="alert">관람 세션을 사용할 수 없어 이동과 기록을 중지했습니다. 동의 철회 또는 퇴장을 진행해 주세요.</p>}
    </>}>
    {ready && scene.data && <Suspense fallback={null}>
      <VisitorViewer scene={scene.data} paused={busy || paused || fatal || !!artwork} onPosition={onPosition} onArtwork={openArtwork} onRefreshScene={refreshScene} onReady={markReady} onActivity={markMoved} />
    </Suspense>}
    {viewedArtwork && <Dialog title="작품 정보" close={closeArtwork}><h3>{viewedArtwork.title}</h3><p>{viewedArtwork.kind === 'video' ? '영상 작품' : viewedArtwork.kind === 'sculpture' ? '입체 작품' : viewedArtwork.kind === 'photo' ? '사진' : '회화'}</p>{viewedArtwork.kind === 'video' && viewedArtwork.assetUrl && <video className="v3-artwork-video" src={viewedArtwork.assetUrl} crossOrigin="anonymous" controls playsInline preload="metadata" onError={refreshScene} />}<p className="hint">이 상세 창을 연 시간만 작품 관람 시간으로 기록합니다.</p><button className="button" onClick={closeArtwork}>작품 정보 닫기</button></Dialog>}
  </ImmersiveStage>;
}

export function PublicExhibitionPage() {
  const { id = '' } = useParams();
  const [session, setSession] = useState<VisitSession | null>(() => loadVisit(id));
  const [history, setHistory] = useState<VisitSession[]>(() => loadVisitHistory(id));
  const [consentOpen, setConsentOpen] = useState(false), [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const intro = useQuery({ queryKey: ['public-intro', id], queryFn: () => api.call('get_api_public_exhibitions_id', { params: { id } }), staleTime: 0, refetchOnMount: 'always' });
  if (session && !session.finished) return <ActiveVisit key={session.sessionId} session={session} done={setSession} />;
  const enter = async () => {
    if (!accepted || busy) return;
    setBusy(true); setError('');
    try {
      const next: VisitSession = { ...await api.call('post_api_visits_start', { body: { exhibitionId: id, consent: { accepted: true, version: CONSENT_VERSION } } }), exhibitionId: id, startedAt: Date.now(), finished: false };
      if (session?.finished) { const receipts = [...history.filter(receipt => receipt.sessionId !== session.sessionId), session]; saveVisitHistory(id, receipts); setHistory(receipts); }
      saveVisit(next); setSession(next); setConsentOpen(false); setAccepted(false);
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const revokeFinished = async () => {
    if (!session) return; setBusy(true); setError('');
    try { await api.call('post_api_visits_sessionid_revoke', { params: { sessionId: session.sessionId }, visitToken: session.visitToken, body: {} }); forgetVisit(id); setSession(null); }
    catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const revokePast = async (receipt: VisitSession) => {
    setBusy(true); setError('');
    try {
      await api.call('post_api_visits_sessionid_revoke', { params: { sessionId: receipt.sessionId }, visitToken: receipt.visitToken, body: {} });
      const next = history.filter(value => value.sessionId !== receipt.sessionId); saveVisitHistory(id, next); setHistory(next);
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  return <section className="panel v3-section v3-public-intro">
    <Link className="button secondary" to="/">전시 목록으로</Link>
    {intro.isPending && <p role="status">전시 소개 불러오는 중…</p>}{intro.isError && <QueryError error={intro.error} retry={() => void intro.refetch()} />}
    {intro.data && !intro.isError && <>{intro.data.posterUrl && <img className="v3-public-poster" src={intro.data.posterUrl} alt={`${intro.data.title} 전시 포스터`} />}<span className="manage-kicker">PUBLIC EXHIBITION</span><h1>{intro.data.title}</h1><p className="v3-public-description">{intro.data.description || '공개 확정 전시입니다.'}</p>
      <button className="button" disabled={busy} onClick={() => { setAccepted(false); setConsentOpen(true); }}>관람 동의 안내</button></>}
    {session?.finished && <div className="notice"><p>관람이 종료되었습니다. 기록은 최대 7일 보관되며, 이 탭에서 동의를 철회하면 해당 방문 기록을 삭제합니다.</p><button className="button danger" disabled={busy} onClick={() => void revokeFinished()}>동의 철회·기록 삭제</button></div>}
    {history.length > 0 && <section className="v3-form"><h3>이 탭의 이전 방문</h3>{history.map((receipt, index) => <div className="v3-actions" key={receipt.sessionId}><span>{new Date(receipt.startedAt).toLocaleString('ko-KR')}</span><button className="button danger" disabled={busy} onClick={() => void revokePast(receipt)}>이전 방문 {index + 1} 기록 삭제</button></div>)}</section>}
    {error && <p role="alert">{error}</p>}
    {consentOpen && <Dialog title="관람 전 동의 안내" close={() => !busy && setConsentOpen(false)}><div className="v3-form">
      <p>로그인 없이 공개된 확정 전시를 관람할 수 있습니다.</p><ul><li>관람 중 전시장 내 위치와 경과 시간을 1초 간격으로 기록합니다.</li><li>작품 정보 창을 열고 닫은 시간을 기록합니다. 시선만으로 관람 여부를 판단하지 않습니다.</li><li>이메일·이름 등 개인식별정보를 관람 분석에 추가하지 않으며, 기록은 최대 7일 보관합니다.</li><li>관람 중 또는 종료 후 이 탭의 동의 철회 버튼으로 해당 방문 기록을 삭제할 수 있습니다. 동의하지 않으면 입장하거나 기록하지 않습니다.</li></ul>
      <label className="v3-consent-check"><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />위 관람 기록 수집·이용에 동의합니다.</label>
      <button className="button" disabled={!accepted || busy} onClick={() => void enter()}>{busy ? '입장 준비 중…' : '동의하고 3D 관람 시작'}</button>
      <button className="button secondary" disabled={busy} onClick={() => setConsentOpen(false)}>동의하지 않고 돌아가기</button>
      {error && <p role="alert">{error}</p>}
    </div></Dialog>}
  </section>;
}
