import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { CollaborationSession } from './session';

const Context = createContext<CollaborationSession | null>(null);
export const useExhibitionCollaboration = () => useContext(Context);

export function ExhibitionCollaboration({ exhibitionId, layoutId, enabled, children }: { exhibitionId: string; layoutId: string; enabled: boolean; children: ReactNode }) {
  const session = useMemo(() => enabled ? new CollaborationSession(exhibitionId, layoutId) : null, [exhibitionId, layoutId, enabled]);
  useEffect(() => {
    session?.client.start();
    return () => session?.client.stop();
  }, [session]);
  return <Context.Provider value={session}>{children}</Context.Provider>;
}
