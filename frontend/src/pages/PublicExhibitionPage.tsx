import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api/client';
import { Dialog, QueryError } from '../components/ui';

/** Day 10 introduction only. Never request a scene or mint an unused visit token. */
export function PublicExhibitionPage() {
  const { id = '' } = useParams();
  const [consentOpen, setConsentOpen] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const intro = useQuery({ queryKey: ['public-intro', id], queryFn: () => api.call('get_api_public_exhibitions_id', { params: { id } }) });
  if (intro.isPending) return <p role="status">전시 소개 불러오는 중…</p>;
  if (intro.isError) return <QueryError error={intro.error} retry={() => void intro.refetch()} />;
  const show = intro.data;
  return <section className="panel v3-section v3-public-intro">
    <Link className="button secondary" to="/">전시 목록으로</Link>
    {show.posterUrl && <img className="v3-public-poster" src={show.posterUrl} alt={`${show.title} 전시 포스터`} />}
    <span className="manage-kicker">PUBLIC EXHIBITION · MARU</span>
    <h1>{show.title}</h1><p className="v3-public-description">{show.description || '전시 소개가 아직 없습니다.'}</p>
    <p className="hint">로그인 없이 전시 소개를 확인할 수 있습니다. 작품과 전시 공간은 관람 동의 후에만 열립니다.</p>
    <button className="button" onClick={() => { setAccepted(false); setConsentOpen(true); }}>관람 동의 안내</button>
    <p className="hint">3D 관람은 준비 중입니다. 지금은 전시 소개와 동의 안내만 제공합니다.</p>
    {consentOpen && <Dialog title="관람 전 동의 안내" close={() => setConsentOpen(false)}>
      <div className="v3-form">
        <p>3D 관람 기능에서는 익명 방문 식별자와 전시장 내 이동 위치·시간, 작품 열람 기록을 수집하여 전시 동선과 관람 결과를 분석합니다.</p>
        <p>동의하지 않아도 전시 소개를 볼 수 있습니다. 관람 중에는 종료하거나 동의를 철회하고 방문 기록 삭제를 요청할 수 있습니다.</p>
        <label className="v3-consent-check"><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />이동·작품 열람 기록 수집 안내를 확인했습니다.</label>
        <button className="button" disabled>3D 관람 준비 중</button>
        <p className="hint" role="status">현재는 동의를 제출하거나 방문 세션·이동 기록을 생성하지 않습니다. 관람 기능 제공 시 다시 동의를 받습니다.</p>
        <button className="button secondary" onClick={() => setConsentOpen(false)}>소개로 돌아가기</button>
      </div>
    </Dialog>}
  </section>;
}
