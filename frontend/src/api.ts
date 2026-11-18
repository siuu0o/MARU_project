/** Server persistence for the existing exhibition controller. Identities remain demo identities. */
const CACHE_KEY = 'maru-demo-v2';
const WORKSPACE_KEY = 'maru-workspace-id';
const PENDING_KEY = 'maru-pending-save';
const BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

type State = Record<string, unknown>;
interface WorkspaceResponse { state: State | null; revision: number }
export interface ConnectionStatus { message: string; error: boolean; conflict?: boolean }
let status: ConnectionStatus = { message: '백엔드 연결 중…', error: false };
const listeners = new Set<() => void>();
export const getConnectionStatus = () => status;
export function subscribeConnection(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function report(message: string, error = false, conflict = false): void {
  status = { message, error, conflict };
  listeners.forEach(listener => listener());
}

let workspaceId: string;
let initialState: State | null = null;
let revision = 0;
let pending: string | null = null;
let saving = false;
let blocked = false;
let timer: ReturnType<typeof setTimeout> | undefined;

class ApiError extends Error {
  constructor(public status: number) { super(`API request failed (${status})`); }
}
async function request<T>(method: 'GET' | 'PUT', body?: unknown): Promise<T> {
  const response = await fetch(`${BASE_URL}/api/workspaces/${workspaceId}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new ApiError(response.status);
  return response.json() as Promise<T>;
}

export async function initializeApi(): Promise<void> {
  try {
    workspaceId = localStorage.getItem(WORKSPACE_KEY) || crypto.randomUUID();
    localStorage.setItem(WORKSPACE_KEY, workspaceId);
    const remote = await request<WorkspaceResponse>('GET');
    const localPending = localStorage.getItem(PENDING_KEY);
    if (localPending) {
      const saved = JSON.parse(localPending) as { state: State; revision: number };
      if (saved.revision !== remote.revision) {
        // A timed-out PUT may already have committed this exact snapshot.
        if (JSON.stringify(saved.state) !== JSON.stringify(remote.state)) {
          report('서버와 미전송 데이터가 충돌했습니다. 로컬 데이터를 보관 중입니다.', true, true);
          throw new Error('Workspace conflict');
        }
        localStorage.removeItem(PENDING_KEY);
        initialState = remote.state;
      } else {
        initialState = saved.state;
      }
    } else {
      initialState = remote.state;
    }
    revision = remote.revision;
    if (initialState) localStorage.setItem(CACHE_KEY, JSON.stringify(initialState));
    report('백엔드 연결됨', false);
  } catch (error) {
    if (!status.conflict) report('백엔드 연결 실패 · 서버 실행 후 다시 연결해 주세요.', true);
    throw error;
  }
}

export function readInitialState(): State | null {
  if (initialState) return initialState;
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null') as State | null; }
  catch { return null; }
}

export function persistState(state: State): void {
  const snapshot = JSON.stringify(state);
  localStorage.setItem(CACHE_KEY, snapshot);
  localStorage.setItem(PENDING_KEY, JSON.stringify({ state, revision }));
  pending = snapshot;
  if (blocked) return;
  report('서버에 저장 중…');
  clearTimeout(timer);
  timer = setTimeout(() => { void flush(); }, 350);
}

async function flush(): Promise<void> {
  if (saving || blocked || !pending) return;
  const snapshot = pending;
  saving = true;
  try {
    const result = await request<{ revision: number }>('PUT', { state: JSON.parse(snapshot), revision });
    revision = result.revision;
    if (pending === snapshot) {
      pending = null;
      localStorage.removeItem(PENDING_KEY);
      report('서버 저장 완료');
    } else {
      localStorage.setItem(PENDING_KEY, JSON.stringify({ state: JSON.parse(pending!), revision }));
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      blocked = true;
      report('다른 화면에서 변경되었습니다. 로컬 데이터를 보관 중입니다.', true, true);
    } else {
      report('서버 저장 실패 · 로컬 보관 중, 5초 후 재시도합니다.', true);
      clearTimeout(timer);
      timer = setTimeout(() => { void flush(); }, 5000);
      return;
    }
  } finally {
    saving = false;
  }
  if (pending && !blocked) void flush();
}

export function reloadServerState(): void {
  if (!window.confirm('미전송 데이터를 JSON 파일로 내려받고 서버 데이터를 불러올까요?')) return;
  const localPending = localStorage.getItem(PENDING_KEY);
  if (localPending) {
    const url = URL.createObjectURL(new Blob([localPending], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'maru-unsynced-backup.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  localStorage.removeItem(PENDING_KEY);
  window.location.reload();
}
