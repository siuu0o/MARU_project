import { api, ContractError, errorMessage } from '../../lib/api/client';
import type { Operations, PointXZ, VisitEvent } from '../../lib/api/generated/contract';

// The frozen consent text and B's current policy both use v1. A mismatch is a server error, never bypassed.
export const CONSENT_VERSION = 'v1';
export type VisitSession = Operations['post_api_visits_start']['response'] & { exhibitionId: string; startedAt: number; finished: boolean };
const key = (id: string) => `maru:visit:${id}`;
export function saveVisit(session: VisitSession) { try { sessionStorage.setItem(key(session.exhibitionId), JSON.stringify(session)); } catch { /* Memory-only sessions remain usable. */ } }
export function forgetVisit(id: string) { try { sessionStorage.removeItem(key(id)); } catch { /* No persistent storage required. */ } }
export function loadVisitHistory(id: string): VisitSession[] {
  try {
    const history = JSON.parse(sessionStorage.getItem(`${key(id)}:history`) ?? '[]');
    return Array.isArray(history) ? history.filter(value => value?.exhibitionId === id && value.finished === true && typeof value.sessionId === 'string'
      && typeof value.visitToken === 'string' && Date.parse(value.expiresAt) > Date.now()) : [];
  } catch { return []; }
}
export function saveVisitHistory(id: string, history: VisitSession[]) { try { sessionStorage.setItem(`${key(id)}:history`, JSON.stringify(history)); } catch { /* Keep receipts in memory if storage is unavailable. */ } }
export function loadVisit(id: string): VisitSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key(id)) ?? 'null');
    if (value && value.exhibitionId === id && typeof value.sessionId === 'string' && typeof value.visitToken === 'string'
      && typeof value.layoutId === 'string' && Number.isFinite(value.startedAt) && typeof value.finished === 'boolean'
      && Date.parse(value.expiresAt) > Date.now()) return value;
  } catch { /* Malformed/expired preferences cannot grant access. */ }
  forgetVisit(id); return null;
}

export class VisitRecorder {
  private timer?: ReturnType<typeof setInterval>;
  private queue: VisitEvent[] = [];
  private pending: Promise<void> | null = null;
  private viewing?: string;
  private running = false;
  private fatal = false;
  private lost = 0;
  constructor(readonly session: VisitSession, private position: () => PointXZ,
    private status: (message: string, fatal: boolean) => void) {}
  private event(type: VisitEvent['type'], artworkId?: string) {
    const point = this.position();
    if (this.fatal || !Number.isFinite(point.xM) || !Number.isFinite(point.zM)) return;
    this.queue.push({ tSec: Math.max(0, (Date.now() - this.session.startedAt) / 1000),
      xM: Math.round(point.xM * 100) / 100, zM: Math.round(point.zM * 100) / 100, type, ...(artworkId ? { artworkId } : {}) });
  }
  start() {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      if (document.visibilityState === 'visible' && !this.fatal) this.event('position');
      void this.flush().catch(() => {});
    };
    tick(); this.timer = setInterval(tick, 1000);
  }
  view(artworkId?: string) {
    if (this.viewing === artworkId) return;
    if (this.viewing) this.event('view_end', this.viewing);
    this.viewing = artworkId;
    if (artworkId) this.event('view_start', artworkId);
    void this.flush().catch(() => {});
  }
  stop() { this.view(); this.running = false; clearInterval(this.timer); }
  discard() { clearInterval(this.timer); this.running = false; this.viewing = undefined; this.queue = []; this.fatal = true; }
  async flush(keepalive = false): Promise<void> {
    if (this.pending) { await this.pending; if (this.queue.length) return this.flush(keepalive); return; }
    if (!this.queue.length || this.fatal) return;
    const events = this.queue.splice(0, 60);
    this.pending = api.call('post_api_visits_sessionid_events', {
      params: { sessionId: this.session.sessionId }, visitToken: this.session.visitToken, body: { events }, keepalive,
    }).then(response => {
      if (response.accepted !== events.length) throw new Error('일부 관람 기록을 저장하지 못했습니다.');
      this.status(this.lost ? `${this.lost}건의 전송 결과를 확인하지 못했습니다. 이후 기록은 정상 전송 중입니다.` : '동의한 관람 기록 전송 중 · 1초 간격', false);
    }).catch(error => {
      // No event idempotency key exists in the contract. Do not replay an ambiguous POST and duplicate dwell time.
      this.lost += events.length;
      this.fatal = error instanceof ContractError && [401, 403, 404].includes(error.status);
      if (this.fatal) { clearInterval(this.timer); this.queue = []; }
      this.status(`${errorMessage(error)} · 일부 관람 기록이 누락될 수 있습니다.`, this.fatal);
      throw error;
    }).finally(() => { this.pending = null; });
    return this.pending;
  }
  async settle() { this.stop(); await this.flush(); while (this.queue.length && !this.fatal) await this.flush(); }
}
