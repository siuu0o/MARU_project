// Chat summary (ADR-0015): the newest summary of an exhibition's chat, and asking for a new one.
import { api } from '../../lib/api/client';
import type { ChatSummary } from '../../lib/api/generated/contract';

export type { ChatSummary };

/** The newest summary of the exhibition's chat, or null when none was made. Every participant sees the same one. */
export const latestSummary = async (exhibitionId: string) =>
  (await api.call('get_api_exhibitions_id_chat_summaries_latest', { params: { id: exhibitionId } })).summary;

/** Starts a summary (202, queued). The server allows 20 per exhibition in 24 hours (429 SUMMARY_LIMIT). */
export const requestSummary = async (exhibitionId: string) =>
  (await api.call('post_api_exhibitions_id_chat_summaries', { params: { id: exhibitionId }, body: {} })).summary;

export const summaryInProgress = (summary: ChatSummary | null) => summary?.status === 'queued' || summary?.status === 'running';

export const summaryLabel = (summary: ChatSummary) => summaryInProgress(summary) ? '요약 만드는 중'
  : summary.status === 'failed' ? '요약을 만들지 못했습니다'
  : summary.source === 'ai' ? 'AI 요약' : '기본 요약';
