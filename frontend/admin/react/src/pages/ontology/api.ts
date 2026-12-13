import { createAgentConsentServiceClient } from '../../../generated/agent/service/v1';
import { createDirectoryServiceClient } from '../../../generated/directory/service/v1';
import { expireSession } from '@/stores/session';
import { createModelingServiceClient } from '../../../generated/modeling/service/v1';
import { encryptPasswordEnvelope } from '@/utils/crypto';

export type RecordData = {
  id: string;
  code?: string;
  name?: string;
  realname?: string;
  username?: string;
  status?: string;
  roles?: string[];
  tenantId?: string;
  tenant_id?: string;
  meta?: { title?: string };
  path?: string;
};
export type Model = {
  version: number;
  title?: string;
  status: string;
  types: Record<string, { name: string; fields: Record<string, string> }>;
  links: Record<string, { name?: string; fields?: Record<string, string>; allowedRoles?: string[]; from: string; to: string }>;
  paths: Record<string, { start: string; steps: { link: string; reverse?: boolean }[] }>;
};
export type Credentials = {
  username: string;
  password: string;
  tenant_code?: string;
  captcha?: string;
};

export class ApiError extends Error {
  readonly status: number;
  readonly reason: string;
  constructor(status: number, reason: string, detail?: string) {
    super(detail || (status === 403 ? '当前账号没有访问权限' : '请求失败，请稍后再试'));
    this.status = status;
    this.reason = reason;
  }
}

export async function request<T>(path: string, token = '', init: RequestInit = {}): Promise<T> {
  const response = await fetch('/admin/v1/' + path, {
    ...init,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...init.headers,
    },
  });
  if (response.status === 401 && token) expireSession(token);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ApiError(response.status, error?.reason ?? '',
      ['DEVICE_INVALID', 'DIRECTORY_DENIED', 'DIRECTORY_MISSING', 'DIRECTORY_INVALID', 'DIRECTORY_CONFLICT', 'INVALID_MODEL', 'STALE_MODEL', 'STALE_VERSION', 'INSTANCE_CONFLICT', 'VERSION_NOT_FOUND', 'INSTANCE_NOT_FOUND'].includes(error?.reason) ? error.message : undefined);
  }
  return response.json();
}

export async function signIn(values: Credentials, captchaId: string) {
  const password = await encryptPasswordEnvelope(values.password);
  const result = await request<{ access_token?: string; accessToken?: string }>('login', '', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(captchaId ? { 'X-Captcha-Id': captchaId, 'X-Captcha-Value': values.captcha ?? '' } : {}),
    },
    body: JSON.stringify({
      grant_type: 'password', username: values.username.trim(),
      tenant_code: values.tenant_code?.trim(), password, client_type: 'admin',
    }),
  });
  const token = result.access_token ?? result.accessToken;
  if (!token) throw new Error('此账号需要额外身份验证');
  const user = await request<RecordData>('me', token);
  const platform = user.roles?.includes('platform:admin') && Number(user.tenantId ?? user.tenant_id ?? 0) === 0;
  const { codes } = platform ? await request<{ codes?: string[] }>('perm-codes', token) : { codes: [] };
  const access = user.roles?.length ? await request<{ actions?: string[] }>('directory?resource=access', token) : {};
  return { token, user, codes: [...(codes ?? []), ...(access.actions ?? []).map(k => 'directory:' + k)] };
}

export const modelingClient = (token: string) => createModelingServiceClient(transport(token));
export const consentClient = (token: string) => createAgentConsentServiceClient(transport(token));
export const directoryClient = (token: string) => createDirectoryServiceClient(transport(token));

function transport(token: string): Parameters<typeof createModelingServiceClient>[0] {
  function unsupported(): never {
    throw new Error('仅支持普通 HTTP 请求');
  }
  return {
    unary(path, method, body) {
      return request(path.slice('/admin/v1/'.length), token, {
        method, body, headers: body ? { 'Content-Type': 'application/json' } : {},
      });
    },
    serverStream: unsupported,
    byteStream: unsupported,
    duplexStream: unsupported,
  };
}
