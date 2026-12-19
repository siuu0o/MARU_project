import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, ContractError, errorMessage } from './lib/api/client';
import { AccountDialog, HomePage, InvitePage } from './pages/HomePage';
import { ExhibitionPage } from './pages/ExhibitionPage';
import { PublicExhibitionPage } from './pages/PublicExhibitionPage';
import { PageErrorBoundary, UiContext } from './components/ui';
import { PresenceIndicator } from './features/collaboration/PresenceIndicator';
import { usePresence } from './features/collaboration/presence';
import { Icon } from './components/icons';
import './styles.css';
import './v3.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10000, refetchOnWindowFocus: true }, mutations: { retry: false } } });

function Shell() {
  const navigate = useNavigate(), location = useLocation();
  const [authOpen, setAuthOpen] = useState(false), [notice, setNotice] = useState('');
  const [sidebarHidden, setSidebarHidden] = useState(() => { try { return localStorage.getItem('maru:sidebar-hidden') === 'true'; } catch { return false; } });
  const user = useQuery({ queryKey: ['auth'], queryFn: async () => {
    try { return await api.call('get_api_auth_me'); }
    catch (error) { if (error instanceof ContractError && error.status === 401) return null; throw error; }
  } });
  const health = useQuery({ queryKey: ['health'], queryFn: () => api.call('get_api_healthz'), refetchInterval: 30000 });
  const presence = usePresence();
  const match = location.pathname.match(/^\/exhibitions\/([^/]+)/), base = match ? `/exhibitions/${match[1]}` : undefined;
  const myShows = useQuery({ queryKey: ['exhibitions', 'mine'], queryFn: () => api.call('get_api_exhibitions', { query: { scope: 'mine' } }), enabled: !!user.data });
  const [recent, setRecent] = useState<{ userId: string; id: string } | null>(null);
  // The sidebar shortcuts open the exhibition worked on last. On an exhibition's work page that is always this
  // exhibition — never one remembered from before (another tab may have stored a different one).
  const working = /^\/exhibitions\/([^/]+)\/(editor|3d|simulation|analysis|export)$/.exec(location.pathname);
  const workingId = working ? decodeURIComponent(working[1]) : undefined;
  const listFresh = !!myShows.data && !myShows.isFetching;
  useEffect(() => {
    if (!user.data) return;
    const userId = user.data.id, key = `maru:last-edited-exhibition:${userId}`;
    if (workingId) {
      setRecent(previous => previous?.userId === userId && previous.id === workingId ? previous : { userId, id: workingId });
      // Stored once the list confirms access, so an inaccessible address is never remembered.
      if (myShows.data?.items.some(show => show.id === workingId)) try { localStorage.setItem(key, workingId); } catch { /* Storage is only a navigation preference. */ }
      return;
    }
    if (!listFresh) return;
    // This tab's own last exhibition first; the stored one only when this tab has none yet.
    let id: string | null = recent?.userId === userId ? recent.id : null;
    if (!id) try { id = localStorage.getItem(key); } catch { /* Navigation still works without storage. */ }
    if (!myShows.data!.items.some(show => show.id === id)) id = null;
    setRecent(previous => previous?.userId === userId && previous.id === id ? previous : id ? { userId, id } : null);
    try { if (id) localStorage.setItem(key, id); else localStorage.removeItem(key); } catch { /* Storage is only a navigation preference. */ }
  }, [user.data, myShows.data, listFresh, workingId, recent?.id, recent?.userId]);
  const recentId = workingId ?? (recent && recent.userId === user.data?.id && myShows.data?.items.some(show => show.id === recent.id) ? recent.id : undefined);
  const currentId = match && myShows.data?.items.some(show => show.id === decodeURIComponent(match[1])) ? decodeURIComponent(match[1]) : undefined;
  const targetId = recentId ?? currentId;
  const recentBase = targetId ? `/exhibitions/${encodeURIComponent(targetId)}` : undefined;
  const [subnavOpen, setSubnavOpen] = useState(Boolean(base));
  useEffect(() => { if (base) setSubnavOpen(true); }, [base]);
  const logout = async () => {
    try { await api.call('post_api_auth_logout'); api.clearSession(); queryClient.clear(); navigate('/'); }
    catch (error) { setNotice(errorMessage(error)); }
  };
  return <UiContext.Provider value={{ user: user.data ?? null, notify: setNotice, login: () => setAuthOpen(true) }}>
    <div className={`app v3-app${sidebarHidden ? ' v3-sidebar-hidden' : ''}`}>
      <div className="v3-sidebar-rail" aria-hidden="true" />
      <button type="button" className="v3-sidebar-toggle" aria-label={sidebarHidden ? '사이드바 보이기' : '사이드바 숨기기'} aria-controls="maru-sidebar" aria-expanded={!sidebarHidden} onClick={() => setSidebarHidden(hidden => {
        const next = !hidden; try { localStorage.setItem('maru:sidebar-hidden', String(next)); } catch { /* This is only a display preference. */ } return next;
      })}><span aria-hidden="true">☰</span></button>
      <aside id="maru-sidebar" className="sidebar" aria-label="주 메뉴" inert={sidebarHidden}>
        <Link className="logo logo-button" to="/" aria-label="MARU 홈으로"><span className="maru-brand-lockup"><svg className="maru-roof" viewBox="0 0 112 58" aria-hidden="true"><path d="M6 46 C29 40 47 20 56 8 C67 25 83 39 106 45" fill="none" stroke="currentColor" strokeWidth="4.2" strokeLinecap="round" /></svg><span className="maru-brand-word">마루</span><span className="maru-brand-latin">M A R U</span></span></Link>
        <nav className="v3-sidebar-nav" aria-label="전시 메뉴">
          <Link className={`navbtn ${location.pathname === '/' ? 'active' : ''}`} to="/" aria-label="전시 목록" aria-current={location.pathname === '/' ? 'page' : undefined} onClick={() => setSubnavOpen(false)}><span className="ico"><Icon name="Images" /></span><span className="navtext">전시 목록</span></Link>
          <Link className={`navbtn ${location.pathname === '/mine' || base ? 'active' : ''}`} to="/mine" aria-label="내 전시" aria-current={location.pathname === '/mine' ? 'page' : undefined} aria-expanded={subnavOpen} aria-controls={subnavOpen ? 'my-exhibition-subnav' : undefined} onClick={() => setSubnavOpen(open => !open)}><span className="ico"><Icon name="GalleryHorizontalEnd" /></span><span className="navtext">내 전시</span></Link>
          {subnavOpen && <div id="my-exhibition-subnav" className="v3-sidebar-subnav" role="group" aria-label="선택한 전시 기능">
            {([['전시 관리', 'manage', 'Settings2'], ['전시 편집', 'editor', 'PencilRuler'], ['3D 전시 편집', '3d', 'Box'], ['시뮬레이션', 'simulation', 'Route'], ['결과 분석', 'analysis', 'ChartNoAxesCombined'], ['설치안 출력', 'export', 'FileDown']] as const).map(([label, tab, icon]) => {
              const to = tab === 'manage' ? '/mine' : recentBase ? `${recentBase}/${tab}${base === recentBase ? location.search : ''}` : '/mine';
              const active = tab === 'manage' ? location.pathname === '/mine' : location.pathname === `${recentBase}/${tab}`;
              return <Link key={tab} to={to} aria-label={label} className={`navbtn ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined}><span className="ico"><Icon name={icon} /></span><span className="navtext">{label}</span></Link>;
            })}
            {!recentId && <p className="v3-sidebar-empty">최근 편집한 전시가 없습니다. 내 전시에서 전시를 선택해 편집하세요.</p>}
          </div>}
        </nav>
        <div className="nav-bottom hint">MARU · v3.0</div>
      </aside>
      <main className="main">
        <header className="topbar"><div className="v3-page-title"><h2>전시 작업 공간</h2></div><div className="top-actions">{presence ? <PresenceIndicator me={user.data?.id} /> : <span className="muted tiny" role="status">{health.isSuccess ? '● API 연결됨' : health.isPending ? '연결 확인 중…' : 'API 연결 확인 필요'}</span>}{user.data ? <><span>{user.data.name}</span><button className="button secondary" onClick={() => void logout()}>로그아웃</button></> : <button className="button" onClick={() => setAuthOpen(true)}>로그인</button>}</div></header>
        {health.isError && <div className="notice" role="status">서버에 연결할 수 없습니다. 연결 상태를 확인하고 다시 시도하세요. <button className="button secondary" onClick={() => void health.refetch()}>다시 연결</button></div>}
        {user.isError && <div className="notice" role="alert">로그인 상태 확인 실패: {errorMessage(user.error)}</div>}
        {notice && <div className="notice v3-notice" role="alert">{notice}<button aria-label="알림 닫기" onClick={() => setNotice('')}>×</button></div>}
        <PageErrorBoundary resetKey={location.pathname}><Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/mine" element={<HomePage mine />} />
          <Route path="/invite/:token" element={<InvitePage key={location.pathname + location.search} />} />
          <Route path="/invitations/accept" element={<InvitePage key={location.pathname + location.search} />} />
          <Route path="/public/exhibitions/:id" element={<PublicExhibitionPage key={location.pathname} />} />
          <Route path="/exhibitions/:id/:tab?" element={user.isPending ? <p>계정 확인 중…</p> : user.data ? <ExhibitionPage /> : <div className="panel v3-section"><h3>로그인이 필요합니다.</h3><button className="button" onClick={() => setAuthOpen(true)}>로그인</button></div>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes></PageErrorBoundary>
      </main>
    </div>
    {authOpen && <AccountDialog close={() => setAuthOpen(false)} />}
  </UiContext.Provider>;
}

export default function App() {
  return <QueryClientProvider client={queryClient}><BrowserRouter><Shell /></BrowserRouter></QueryClientProvider>;
}
