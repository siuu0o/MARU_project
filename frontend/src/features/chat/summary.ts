// Chat summary (ADR-0014, Proposed). The contract has no summary API yet, so this file is the only place that
// talks to it: once B adds the operations, replace `serverSource` with the generated `api.call(...)` operations.

/** ADR-0014 §1. Mirrors the proposed `ChatSummary`; replace with the generated type once the contract has it. */
export type ChatSummary = {
  id: string;
  exhibitionId: string;
  status: 'queued' | 'running' | 'ready' | 'failed';
  source: 'ai' | 'rule' | null;
  summary: string;
  highlights: string[];
  concerns: string[];
  messageCount: number;
  participantCount: number;
  upToSeq: number;
  requestedBy: { userId: string; name: string };
  createdAt: string;
  generatedAt: string | null;
};

export type ChatSummarySource = {
  /** The newest summary of the exhibition's chat, or null when none was made. */
  latest: (exhibitionId: string) => Promise<ChatSummary | null>;
  /** Starts a summary (202 queued). */
  request: (exhibitionId: string) => Promise<ChatSummary>;
};

export class ChatSummaryUnavailable extends Error {
  constructor() { super('채팅 요약은 서버 연결 후 사용할 수 있습니다.'); }
}

/** Until the server offers ADR-0014, nothing is sent: there is no summary, and asking for one says it waits for the server. */
const serverSource: ChatSummarySource = {
  latest: async () => null,
  request: async () => { throw new ChatSummaryUnavailable(); },
};

declare global { interface Window { __MARU_CHAT_SUMMARY_SOURCE__?: ChatSummarySource } }

/** Browser tests stand in for the server in dev builds only; production builds always use the server. */
export const chatSummarySource = (): ChatSummarySource =>
  (import.meta.env.DEV && typeof window !== 'undefined' && window.__MARU_CHAT_SUMMARY_SOURCE__) || serverSource;

export const summaryInProgress = (summary: ChatSummary | null) => summary?.status === 'queued' || summary?.status === 'running';

export const summaryLabel = (summary: ChatSummary) => summaryInProgress(summary) ? '요약 만드는 중'
  : summary.status === 'failed' ? '요약을 만들지 못했습니다'
  : summary.source === 'ai' ? 'AI 요약' : '기본 요약';
