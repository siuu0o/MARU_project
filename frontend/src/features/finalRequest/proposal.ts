// "시안 제안하기" in the chat opens the final-layout request dialog that FinalLayoutRequests owns (ADR-0014 §7).

export type Proposal = { layoutId: string; chatSummaryId: string };

const listeners = new Set<(proposal: Proposal) => void>();

/** Asks the request bar to open its dialog with the chat included in the report. */
export const proposeLayout = (proposal: Proposal) => { listeners.forEach(listener => listener(proposal)); };

export const onProposal = (listener: (proposal: Proposal) => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
