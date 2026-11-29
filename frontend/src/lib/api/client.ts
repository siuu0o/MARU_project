import { endpoints, type Operations, type UploadInit, type UploadTicket } from './generated/contract';

export class ContractError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown, public requestId?: string) {
    super(message);
  }
}
export const errorMessage = (error: unknown): string => error instanceof ContractError
  ? `${error.message}${error.code === 'ARTWORK_NOT_APPROVED' ? ' 작품 카탈로그에서 최종 시안의 대기·반려 작품을 확인하고 전시 소유자에게 승인을 요청해 주세요.' : error.code === 'ARTWORK_REJECTED' ? ' 반려 사유를 확인하고 전시 소유자에게 재심사를 요청해 주세요.' : ''} (${error.code}${error.requestId ? ` · ${error.requestId}` : ''})`
  : error instanceof Error ? error.message : '요청을 처리하지 못했습니다.';

type Options<K extends keyof Operations> = {
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: Operations[K]['body'];
  lockToken?: string;
  signal?: AbortSignal;
  visitToken?: string;
  keepalive?: boolean;
};

export class MaruApi {
  private csrf?: string;
  constructor(private transport: typeof fetch = (...args) => fetch(...args)) {}
  clearSession(): void { this.csrf = undefined; }
  async call<K extends keyof Operations>(key: K, options: Options<K> = {}): Promise<Operations[K]['response']> {
    const endpoint = endpoints[key];
    let path: string = endpoint.path;
    for (const [name, value] of Object.entries(options.params ?? {})) path = path.replace(`{${name}}`, encodeURIComponent(value));
    if (path.includes('{')) throw new Error('필수 API 경로 인자가 없습니다.');
    if (options.query) path += `?${new URLSearchParams(options.query)}`;
    const headers = new Headers();
    const visitor = key.startsWith('post_api_visits_') || key.startsWith('get_api_visits_');
    if (options.visitToken && !visitor) throw new Error('방문 토큰은 관람 API에서만 사용할 수 있습니다.');
    if (visitor && key !== 'post_api_visits_start' && !options.visitToken) throw new Error('동의한 방문 세션이 필요합니다.');
    if (options.visitToken) headers.set('Authorization', `Bearer ${options.visitToken}`);
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    if (options.lockToken) headers.set('X-Edit-Lock', options.lockToken);
    // Only authenticated operations declaring this header in OpenAPI need CSRF.
    // Registration/login must work before any session exists.
    if (endpoint.requiresCsrf) {
      if (!this.csrf) this.csrf = (await this.call('get_api_auth_csrf')).csrfToken;
      headers.set('X-CSRF-Token', this.csrf);
    }
    const response = await this.transport(path, {
      method: endpoint.method, credentials: visitor ? 'omit' : 'include', headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal ?? AbortSignal.timeout(15000),
      keepalive: options.keepalive,
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null) as { error?: { code?: string; message?: string; details?: unknown }; requestId?: string } | null;
      if (response.status === 401 || response.status === 403) this.clearSession();
      throw new ContractError(response.status, data?.error?.code ?? `HTTP_${response.status}`,
        data?.error?.message ?? (response.status === 404 ? 'v3 API 또는 대상이 없습니다. 팀원 B의 서버 구현을 확인하세요.' : '서버 요청에 실패했습니다.'),
        data?.error?.details, data?.requestId ?? response.headers.get('X-Request-Id') ?? undefined);
    }
    if (key === 'post_api_auth_register' || key === 'post_api_auth_login' || key === 'post_api_auth_logout') this.clearSession();
    if (response.status === 204) return undefined as Operations[K]['response'];
    if (key === 'get_api_layouts_id_export_csv' || key === 'get_api_layouts_id_report_pdf') return await response.blob() as Operations[K]['response'];
    return await response.json() as Operations[K]['response'];
  }

  async upload(file: File, exhibitionId: string, purpose: UploadInit['purpose'] = 'artwork'): Promise<string> {
    validateUpload(file, purpose);
    const ticket: UploadTicket = await this.call('post_api_assets_uploads', {
      body: { exhibitionId, purpose, filename: file.name, mimeType: file.type as UploadInit['mimeType'], sizeBytes: file.size },
    });
    // A presigned S3 PUT must never receive session cookies, CSRF or edit tokens.
    const put = await this.transport(ticket.uploadUrl, {
      method: 'PUT', credentials: 'omit', headers: ticket.requiredHeaders,
      body: file, signal: AbortSignal.timeout(120000),
    });
    if (!put.ok) throw new Error(`파일 전송 실패 (${put.status}). S3 CORS/서명 설정을 확인하세요.`);
    const complete = await this.call('post_api_assets_assetid_complete', { params: { assetId: ticket.assetId }, body: { sizeBytes: file.size } });
    if (complete.status !== 'ready') throw new Error('서버 파일 검증에 실패했습니다.');
    return complete.assetId;
  }
}

export function validateUpload(file: Pick<File, 'type' | 'size' | 'name'>, purpose: UploadInit['purpose']): void {
  const model = file.type === 'model/gltf-binary', video = file.type === 'video/mp4';
  const allowed = purpose === 'floorplan' ? ['image/png', 'image/jpeg', 'image/webp']
    : purpose === 'artwork' ? ['image/png', 'image/jpeg', 'model/gltf-binary', 'video/mp4'] : ['image/png', 'image/jpeg'];
  if (!allowed.includes(file.type) || (model && !/\.glb$/i.test(file.name)) || (video && !/\.mp4$/i.test(file.name))) throw new Error('지원하지 않는 파일 형식입니다.');
  if (file.size <= 0 || file.size > (video ? 30 : model ? 15 : 8) * 1024 * 1024) throw new Error(video ? 'MP4는 30MiB 이하만 가능합니다.' : model ? 'GLB는 15MB 이하만 가능합니다.' : '이미지는 8MB 이하만 가능합니다.');
}

export const api = new MaruApi();
