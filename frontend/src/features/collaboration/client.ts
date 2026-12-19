import type { PlacementDraft } from '../../lib/api/generated/contract';

type Envelope = { type: string; eventId: string; exhibitionId: string; layoutId?: string; payload: Record<string, unknown>; sentAt: string };
type Lease = { token: string; expires: number };
type Pending = { resolve: (token: string) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>; eventId: string };
export type CollaborationCallbacks = {
  sync: () => Promise<void>;
  event: (event: Envelope) => void;
  interrupted: () => void;
  status: (message: string, ready: boolean) => void;
  accessChanged?: () => void;
};

export class CollaborationClient {
  private socket?: WebSocket;
  private stopped = true;
  private ready = false;
  private attempt = 0;
  private retry?: ReturnType<typeof setTimeout>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private renew?: ReturnType<typeof setInterval>;
  private helloTimeout?: ReturnType<typeof setTimeout>;
  private expiryTimer?: ReturnType<typeof setTimeout>;
  private leases = new Map<string, Lease>();
  private pending = new Map<string, Pending>();
  private previewAt = new Map<string, number>();
  // Contract permits at most 10 Hz. Leave headroom for server validation and
  // transport jitter before its independent 100 ms receive-side throttle.
  private readonly previewIntervalMs = 125;
  private previewPending = new Map<string, { draft: PlacementDraft; timer: ReturnType<typeof setTimeout> }>();
  private seen = new Map<string, number>();
  constructor(private exhibitionId: string, private layoutId: string, private callbacks: CollaborationCallbacks,
    private factory = (url: string) => new WebSocket(url), private origin = window.location.origin) {}

  start(): void { this.stopped = false; this.connect(); }
  private connect(): void {
    if (this.stopped) return;
    this.callbacks.status('실시간 연결 중 · 편집 잠김', false);
    const url = new URL(`/ws/exhibitions/${encodeURIComponent(this.exhibitionId)}`, this.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = this.factory(url.href);
    this.socket = socket;
    this.helloTimeout = setTimeout(() => socket.close(), 10000);
    socket.onmessage = e => { void this.receive(socket, e.data); };
    socket.onerror = () => socket.close();
    socket.onclose = event => {
      if (this.socket !== socket) return;
      this.reset();
      if (this.stopped) return;
      // 4404: the exhibition was deleted (ADR-0016); listeners re-read it and the page sees the REST 404.
      if ([1008, 4401, 4403, 4404].includes(event.code)) {
        this.callbacks.status(event.code === 4404 ? '전시가 삭제되었습니다.' : '전시 공개 상태·접근 권한 또는 로그인 상태가 변경되었습니다.', false);
        this.stopped = true;
        this.callbacks.accessChanged?.();
        return;
      }
      this.callbacks.status('연결 끊김 · 초안을 취소하고 서버 재동기화 대기', false);
      this.retry = setTimeout(() => this.connect(), Math.min(1000 * 2 ** this.attempt++, 10000));
    };
  }

  private async receive(socket: WebSocket, raw: unknown): Promise<void> {
    let event: Envelope;
    try { event = JSON.parse(String(raw)) as Envelope; } catch { return; }
    if (this.socket !== socket || event.exhibitionId !== this.exhibitionId || !event.payload || typeof event.type !== 'string' || typeof event.eventId !== 'string') return;
    const now = Date.now();
    for (const [id, time] of this.seen) if (now - time > 60000) this.seen.delete(id);
    if (this.seen.has(event.eventId)) return;
    this.seen.set(event.eventId, now);
    if (event.type === 'system.hello') {
      clearTimeout(this.helloTimeout);
      if (event.payload.protocolVersion !== 'v3.0') {
        this.stop(); this.callbacks.status('지원하지 않는 WS 계약 버전입니다. 새로고침이 필요합니다.', false); return;
      }
      try {
        await this.callbacks.sync();
        if (this.socket !== socket || this.stopped || socket.readyState !== 1) return;
        this.send('layout.subscribe', { layoutId: this.layoutId });
        this.ready = true; this.attempt = 0;
        this.renew = setInterval(() => {
          for (const [artworkId, lease] of this.leases) {
            if (lease.expires <= Date.now()) { socket.close(); return; }
            this.send('lock.renew', { layoutId: this.layoutId, artworkId, lockToken: lease.token });
          }
        }, 8000);
        this.heartbeat = setInterval(() => this.send('ping', { nonce: crypto.randomUUID() }), 15000);
        this.callbacks.status('실시간 연결됨', true);
      } catch { socket.close(); }
      return;
    }
    if (event.type === 'ping') { this.send('pong', { nonce: event.payload.nonce }); return; }
    if (event.layoutId && event.layoutId !== this.layoutId && event.type !== 'layout.committed') return;
    const p = event.payload, art = String(p.artworkId ?? '');
    if (event.type === 'lock.granted') {
      const pending = this.pending.get(art);
      if (!pending) return;
      clearTimeout(pending.timer); this.pending.delete(art);
      if (typeof p.lockToken !== 'string' || !Number.isFinite(Date.parse(String(p.expiresAt)))) { pending.reject(new Error('잠금 응답이 올바르지 않습니다.')); return; }
      this.leases.set(art, { token: p.lockToken, expires: Date.parse(String(p.expiresAt)) }); this.scheduleExpiry(); pending.resolve(p.lockToken);
    } else if (event.type === 'lock.renewed') {
      const lease = this.leases.get(art);
      if (lease) { lease.expires = Date.parse(String(p.expiresAt)); this.scheduleExpiry(); }
    } else if (event.type === 'lock.denied' || event.type === 'server.error') {
      const error = new Error(String(p.message ?? p.code ?? '다른 참여자가 편집 중이거나 권한이 없습니다.'));
      const pending = this.pending.get(art) ?? [...this.pending.values()].find(v => v.eventId === p.refEventId);
      if (pending) {
        clearTimeout(pending.timer); pending.reject(error);
        for (const [id, value] of this.pending) if (value === pending) this.pending.delete(id);
      }
      if (this.leases.size) { socket.close(); return; }
    } else if (event.type === 'lock.changed' && p.locked === false && this.leases.has(art)) {
      this.clearPreview(art);
      this.leases.delete(art); this.scheduleExpiry(); this.callbacks.interrupted();
    }
    // Do not expose lockToken to UI state or logs.
    if (event.type !== 'lock.granted') this.callbacks.event(event);
  }

  private send(type: string, payload: Record<string, unknown>): string {
    if (!this.socket || this.socket.readyState !== 1) throw new Error('실시간 연결이 없습니다.');
    const eventId = crypto.randomUUID();
    this.socket.send(JSON.stringify({ type, eventId, exhibitionId: this.exhibitionId,
      ...(type === 'ping' || type === 'pong' ? {} : { layoutId: this.layoutId }), payload, sentAt: new Date().toISOString() }));
    return eventId;
  }
  acquire(artworkId: string): Promise<string> {
    if (!this.ready) return Promise.reject(new Error('실시간 동기화 후 편집할 수 있습니다.'));
    const lease = this.leases.get(artworkId);
    if (lease && lease.expires > Date.now()) return Promise.resolve(lease.token);
    if (this.pending.has(artworkId)) return Promise.reject(new Error('잠금 요청을 확인 중입니다.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(artworkId); reject(new Error('편집 잠금 응답 시간이 초과되었습니다.')); }, 7000);
      const eventId = this.send('lock.acquire', { layoutId: this.layoutId, artworkId });
      this.pending.set(artworkId, { resolve, reject, timer, eventId });
    });
  }
  token(artworkId: string): string {
    const lease = this.leases.get(artworkId);
    if (!this.ready || !lease || lease.expires <= Date.now()) throw new Error('편집 잠금이 만료되었습니다. 다시 선택하세요.');
    return lease.token;
  }
  preview(artworkId: string, placementDraft: PlacementDraft): void {
    this.token(artworkId);
    const now = performance.now();
    const remaining = this.previewIntervalMs - (now - (this.previewAt.get(artworkId) ?? -Infinity));
    this.clearPreview(artworkId);
    if (remaining > 0) {
      // Coalesce rapid changes, but always deliver their latest value. A leading
      // throttle alone leaves peers showing a stale final position/rotation.
      const pending = { draft: placementDraft, timer: setTimeout(() => {
        this.previewPending.delete(artworkId);
        const lease = this.leases.get(artworkId);
        if (!this.ready || this.socket?.readyState !== 1 || !lease || lease.expires <= Date.now()) return;
        this.previewAt.set(artworkId, performance.now());
        this.send('placement.preview', { layoutId: this.layoutId, artworkId, placementDraft: pending.draft });
      }, Math.ceil(remaining)) };
      this.previewPending.set(artworkId, pending);
      return;
    }
    this.previewAt.set(artworkId, now);
    this.send('placement.preview', { layoutId: this.layoutId, artworkId, placementDraft });
  }
  release(artworkId: string): void {
    this.clearPreview(artworkId); this.previewAt.delete(artworkId);
    const lease = this.leases.get(artworkId);
    if (lease && this.socket?.readyState === 1) this.send('lock.release', { layoutId: this.layoutId, artworkId, lockToken: lease.token });
    this.leases.delete(artworkId);
    this.scheduleExpiry();
  }
  private clearPreview(artworkId: string): void {
    clearTimeout(this.previewPending.get(artworkId)?.timer);
    this.previewPending.delete(artworkId);
  }
  private scheduleExpiry(): void {
    clearTimeout(this.expiryTimer);
    if (!this.leases.size) return;
    const expires = Math.min(...[...this.leases.values()].map(l => l.expires));
    this.expiryTimer = setTimeout(() => this.socket?.close(), Math.max(0, expires - Date.now()));
  }
  private reset(): void {
    this.ready = false;
    clearInterval(this.heartbeat); clearInterval(this.renew); clearTimeout(this.helloTimeout); clearTimeout(this.expiryTimer);
    for (const art of this.previewPending.keys()) this.clearPreview(art);
    this.leases.clear(); this.previewAt.clear();
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('연결이 종료되어 편집을 취소했습니다.')); }
    this.pending.clear(); this.callbacks.interrupted();
  }
  stop(): void {
    this.stopped = true; clearTimeout(this.retry);
    for (const art of this.leases.keys()) this.release(art);
    this.socket?.close(); this.reset(); this.callbacks.status('실시간 연결 종료 · 편집 잠김', false);
  }
}
