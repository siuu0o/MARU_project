import type { FinalLayoutRequest, FinalRequestReport } from '../../lib/api/generated/contract';

// ADR-0011 §4: shown next to the opt-in checkbox whenever chat may be sent to the external summary service.
export const CHAT_NOTICE = '채팅 내용을 외부 AI 서비스(Google)에 보내 요약합니다. 무료 등급에서는 보낸 내용이 서비스 개선에 쓰이고 사람이 검토할 수 있습니다.';

export const STATUS_LABEL: Record<FinalLayoutRequest['status'], string> = {
  pending: '승인 대기 중', approved: '승인됨', rejected: '반려됨', withdrawn: '철회됨', superseded: '다른 확정으로 종료',
};

/** Newest first, so history reads from the latest decision down. */
export const sortRequests = (items: FinalLayoutRequest[]) => [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export const reportInProgress = (report: FinalRequestReport) => report.status === 'queued' || report.status === 'running';

/** Report completion is not broadcast (ADR-0011 §6), so the list is read again while any open request still waits for its report. */
export const needsPolling = (items: FinalLayoutRequest[]) => items.some(item => item.status === 'pending' && reportInProgress(item.report));

export const pendingForLayout = (items: FinalLayoutRequest[], layoutId: string) => items.find(item => item.status === 'pending' && item.layoutId === layoutId);

/** The requester's latest request for this layout, to show a rejection note until a new request replaces it. */
export const latestOwnForLayout = (items: FinalLayoutRequest[], layoutId: string, userId: string) =>
  sortRequests(items).find(item => item.layoutId === layoutId && item.requestedBy.userId === userId);

export const reportLabel = (report: FinalRequestReport) => reportInProgress(report) ? '보고서 만드는 중'
  : report.status === 'failed' ? '보고서를 만들지 못했습니다'
  : report.source === 'ai' ? 'AI 요약' : '기본 요약';

export const formatSeconds = (sec: number) => {
  const total = Math.max(0, Math.round(sec)), minutes = Math.floor(total / 60), rest = total % 60;
  return minutes ? `${minutes}분${rest ? ` ${rest}초` : ''}` : `${rest}초`;
};

export const formatPercent = (rate: number) => `${Math.round(Math.min(1, Math.max(0, rate)) * 100)}%`;

export const formatMeters = (meters: number) => `${(Math.round(meters * 10) / 10).toLocaleString('ko-KR')} m`;
