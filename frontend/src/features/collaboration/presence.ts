import { useSyncExternalStore } from 'react';

export type Peer = { userId: string; name: string };
/** What the header shows about the exhibition's live connection: who is here and whether editing is live. */
export type PresenceState = {
  exhibitionId: string;
  /** Full status message, also read out by screen readers (e.g. "실시간 연결됨"). */
  status: string;
  ready: boolean;
  /** The viewer may edit: participants are listed only then. */
  editable: boolean;
  peers: Peer[];
  reconnect?: () => void;
};

/**
 * The exhibition page publishes the session's state; an open editor publishes its own (it also waits for its server
 * resync), which wins while it is mounted. In memory only: nothing here is stored.
 */
const slots: { page: PresenceState | null; editor: PresenceState | null } = { page: null, editor: null };
let current: PresenceState | null = null;
const listeners = new Set<() => void>();

export function publishPresence(slot: keyof typeof slots, state: PresenceState | null) {
  slots[slot] = state;
  current = slots.editor ?? slots.page;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const usePresence = () => useSyncExternalStore(subscribe, () => current, () => null);

/** Applies a presence event to the list of connected participants (one entry per user). */
export function nextPeers(peers: Peer[], type: string, payload: Record<string, unknown>): Peer[] {
  if (type === 'presence.snapshot') return [...new Map((payload.members as Peer[]).map(member => [member.userId, member])).values()];
  if (type === 'presence.join') return [...peers.filter(peer => peer.userId !== payload.userId), { userId: String(payload.userId), name: String(payload.name ?? '참여자') }];
  if (type === 'presence.leave') return peers.filter(peer => peer.userId !== payload.userId);
  return peers;
}
