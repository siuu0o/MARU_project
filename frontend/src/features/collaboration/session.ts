import { CollaborationClient, type CollaborationCallbacks } from './client';

/** One exhibition page owns the transport; panels only subscribe to callbacks. */
export class CollaborationSession {
  readonly client: CollaborationClient;
  private listeners = new Set<CollaborationCallbacks>();
  private status: [string, boolean] = ['실시간 연결 대기', false];
  private presence?: Parameters<CollaborationCallbacks['event']>[0];
  constructor(exhibitionId: string, layoutId: string) {
    this.client = new CollaborationClient(exhibitionId, layoutId, {
      sync: async () => { await Promise.all([...this.listeners].map(listener => listener.sync())); },
      status: (message, ready) => { this.status = [message, ready]; for (const listener of this.listeners) listener.status(message, ready); },
      event: event => {
        if (event.type === 'presence.snapshot') this.presence = event;
        if (this.presence && (event.type === 'presence.join' || event.type === 'presence.leave')) {
          const members = (this.presence.payload.members as Array<{ userId: string; name: string }>).filter(member => member.userId !== event.payload.userId);
          if (event.type === 'presence.join') members.push({ userId: String(event.payload.userId), name: String(event.payload.name ?? '참여자') });
          this.presence = { ...this.presence, payload: { members } };
        }
        for (const listener of this.listeners) listener.event(event);
      },
      interrupted: () => { this.presence = undefined; for (const listener of this.listeners) listener.interrupted(); },
      accessChanged: () => { for (const listener of this.listeners) listener.accessChanged?.(); },
    });
  }
  subscribe(callbacks: CollaborationCallbacks) {
    this.listeners.add(callbacks);
    if (this.presence) callbacks.event(this.presence);
    if (this.status[1]) {
      callbacks.status('서버 재동기화 중', false);
      void callbacks.sync().then(() => {
        if (this.listeners.has(callbacks)) callbacks.status(...this.status);
      }).catch(() => { if (this.listeners.has(callbacks)) this.client.stop(); });
    } else callbacks.status(...this.status);
    return () => { this.listeners.delete(callbacks); };
  }
}
