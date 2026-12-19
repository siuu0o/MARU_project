import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Dialog, NumberField, QueryError, useUi } from '../components/ui';
import { api, errorMessage } from '../lib/api/client';
import { ExhibitionManagementSheet } from './ExhibitionPage';

export function AccountDialog({ close }: { close: () => void }) {
  const [register, setRegister] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const query = useQueryClient();
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError('');
    const data = new FormData(event.currentTarget), email = String(data.get('email')).trim().toLowerCase(), password = String(data.get('password'));
    try {
      if (register) await api.call('post_api_auth_register', { body: { email, password, name: String(data.get('name')).trim() } });
      api.clearSession();
      const result = await api.call('post_api_auth_login', { body: { email, password } });
      api.clearSession(); query.clear(); query.setQueryData(['auth'], result.user); close();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return <Dialog title={register ? '회원가입' : '로그인'} close={close}><form className="v3-form" onSubmit={event => void submit(event)}>
    <p className="hint">이메일과 비밀번호로 로그인합니다. 이메일 소유 확인은 제공하지 않습니다.</p>
    <label>이메일<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
    {register && <label>표시 이름<input name="name" autoComplete="name" required maxLength={60} /></label>}
    <label>비밀번호<input name="password" type="password" minLength={register ? 10 : 1} maxLength={128} autoComplete={register ? 'new-password' : 'current-password'} required /></label>
    {error && <p role="alert">{error}</p>}
    <button className="button" disabled={busy}>{busy ? '처리 중…' : register ? '가입하고 로그인' : '로그인'}</button>
    <button className="button secondary" type="button" disabled={busy} onClick={() => { setRegister(!register); setError(''); }}>{register ? '로그인으로' : '새 계정 만들기'}</button>
  </form></Dialog>;
}

export function HomePage({ mine = false }: { mine?: boolean }) {
  const { user, login } = useUi(), navigate = useNavigate(), query = useQueryClient();
  const [create, setCreate] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [widthM, setWidth] = useState(12), [depthM, setDepth] = useState(8);
  const [managedId, setManagedId] = useState<string | null>(null);
  const [search, setSearch] = useSearchParams();
  const requestedManagement = search.get('manage');
  const publicShows = useQuery({ queryKey: ['exhibitions', 'public'], queryFn: () => api.call('get_api_exhibitions', { query: { scope: 'public' } }), enabled: !mine });
  const myShows = useQuery({ queryKey: ['exhibitions', 'mine'], queryFn: () => api.call('get_api_exhibitions', { query: { scope: 'mine' } }), enabled: !!user });
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true); setError('');
    try {
      const result = await api.call('post_api_exhibitions', { body: { title: String(data.get('title')).trim(), description: String(data.get('description')), widthM, depthM } });
      await query.invalidateQueries({ queryKey: ['exhibitions'] }); setCreate(false); navigate(`/exhibitions/${encodeURIComponent(result.id)}/editor`);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  const cards = (items: typeof myShows.data, publicView = false) => <div className="cards">{items?.items.map(show => <article className="panel v3-show-card" key={show.id}>
    <div className="v3-card-image" style={show.posterUrl ? { backgroundImage: `url(${JSON.stringify(show.posterUrl)})` } : undefined}><span>{show.visibility === 'public' ? '공개 전시' : '비공개'}</span></div>
    <div className="v3-section"><h3>{show.title}</h3><p className="hint">{show.description || `${show.widthM} × ${show.depthM} m`}</p>{publicView ? <Link className="button" to={`/public/exhibitions/${encodeURIComponent(show.id)}`}>전시 소개 보기</Link> : <button className="button" type="button" onClick={() => setManagedId(show.id)}>전시 관리</button>}</div>
  </article>)}{items?.items.length === 0 && <p className="empty">{publicView ? '공개된 전시가 없습니다.' : '참여 중인 전시가 없습니다.'}</p>}</div>;
  return <section>
    {(managedId || requestedManagement) && user && <ExhibitionManagementSheet key={managedId || requestedManagement} id={(managedId || requestedManagement)!} close={() => { setManagedId(null); setSearch(old => { const next = new URLSearchParams(old); next.delete('manage'); return next; }, { replace: true }); }} />}
    {!mine && <div className="hero home-welcome-hero"><div className="hero-image" /><div className="hero-content"><span className="home-eyebrow">A VIRTUAL ART GALLERY · MARU</span><h1>예술이 머무는, 모두의 공간</h1><h2 className="home-welcome-title">함께 만들고, 함께 감상하는 전시</h2><p>작품을 감상하거나 나만의 전시 공간을 설계할 수 있습니다.</p><div className="home-quick-actions"><a className="home-action primary" href="#public-shows">◉ 전시 둘러보기</a><button className="home-action" onClick={() => user ? setCreate(true) : login()}>＋ 새 전시 만들기</button></div></div></div>}
    {!mine && <><div className="section-head" id="public-shows"><h3>지금 관람할 수 있는 전시</h3></div>{publicShows.isError ? <QueryError error={publicShows.error} retry={() => void publicShows.refetch()} /> : publicShows.isPending ? <p>전시 불러오는 중…</p> : cards(publicShows.data, true)}</>}
    <div className="section-head"><h3>{mine ? '내 전시 관리' : '내가 참여 중인 전시'}</h3><button className="button" onClick={() => user ? setCreate(true) : login()}>＋ 새 전시 만들기</button></div>
    {!user ? <p className="empty">로그인하면 내 전시를 관리하고 초대받은 전시에 참여할 수 있습니다.</p> : myShows.isError ? <QueryError error={myShows.error} retry={() => void myShows.refetch()} /> : myShows.isPending ? <p>전시 불러오는 중…</p> : cards(myShows.data)}
    {create && <Dialog title="새 전시 초기 설정" close={() => !busy && setCreate(false)}><form className="v3-form" onSubmit={e => void submit(e)}><label>전시 이름<input name="title" maxLength={120} required /></label><label>전시 소개<textarea name="description" maxLength={400} /></label><NumberField label="가로 (m)" value={widthM} change={setWidth} min={4} max={50} /><NumberField label="깊이 (m)" value={depthM} change={setDepth} min={4} max={50} /><p className="hint">외곽 벽 4개·출입구·빈 A 시안으로 시작합니다. 수동 벽과 문은 편집 화면에서 추가합니다.</p>{error && <p role="alert">{error}</p>}<button className="button" disabled={busy}>{busy ? '생성 중…' : '전시 생성하고 편집하기'}</button></form></Dialog>}
  </section>;
}

export function InvitePage() {
  const params = useParams(), [search] = useSearchParams();
  const token = params.token ?? search.get('token');
  const { user, login } = useUi(), navigate = useNavigate(), query = useQueryClient();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const accept = async () => {
    if (!token) return;
    setBusy(true);
    try { const result = await api.call('post_api_invitations_accept', { body: { inviteToken: token } }); await query.invalidateQueries({ queryKey: ['exhibitions'] }); navigate(`/exhibitions/${encodeURIComponent(result.exhibitionId)}/manage`, { replace: true }); }
    catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return <div className="panel v3-section"><h3>전시 참여 초대</h3><p>초대 링크는 한 번만 사용할 수 있습니다. 수락하려면 로그인하세요.</p>{!token && <p role="alert">초대 링크가 올바르지 않습니다. 관리자에게 새 링크를 요청하세요.</p>}{error && <p role="alert">{error}</p>}<button className="button" disabled={busy || !token} onClick={() => user ? void accept() : login()}>{user ? '초대 수락' : '로그인'}</button></div>;
}
