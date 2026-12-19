import { useSyncExternalStore } from 'react';
import type { Settings } from './lightingValues';

/**
 * Unsaved lighting from the 3D editor, per layout, so the eye-level preview can show it before it is saved.
 * Memory only for the open page: nothing is written to the browser or the server, and the entry goes away when the
 * editor saves, reloads or closes (the saved layout lighting stays the single source of truth).
 */
const drafts = new Map<string, Settings>(), listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function publishLightingDraft(layoutId: string, settings: Settings | null) {
  if (settings) drafts.set(layoutId, settings); else if (drafts.has(layoutId)) drafts.delete(layoutId); else return;
  listeners.forEach(listener => listener());
}

export function useLightingDraft(layoutId: string): Settings | undefined {
  return useSyncExternalStore(subscribe, () => drafts.get(layoutId));
}
