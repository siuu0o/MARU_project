import type { ChatMessage } from '../../lib/api/generated/contract';
export function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[], exhibitionId: string): ChatMessage[] {
  const messages = new Map(existing.filter(item => item.exhibitionId === exhibitionId).map(item => [item.seq, item]));
  for (const item of incoming) if (item && item.exhibitionId === exhibitionId && Number.isSafeInteger(item.seq) && item.seq > 0
    && typeof item.body === 'string' && typeof item.userName === 'string' && typeof item.id === 'string' && typeof item.createdAt === 'string') messages.set(item.seq, item);
  return [...messages.values()].sort((a, b) => a.seq - b.seq).slice(-1000);
}
