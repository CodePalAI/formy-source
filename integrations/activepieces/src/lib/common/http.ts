import { HttpError, HttpMethod, httpClient } from '@activepieces/pieces-common';
import { formatFormyError } from './errors.js';

export type FormyAuthValue = {
  type?: string;
  props?: {
    token?: string;
    baseUrl?: string;
  };
  token?: string;
  baseUrl?: string;
};

export type FormyRequestOptions = {
  auth: FormyAuthValue | undefined;
  method: HttpMethod;
  path: string;
  body?: unknown;
  queryParams?: Record<string, string | number | boolean | undefined>;
  tolerateStatuses?: number[];
};

export const defaultBaseUrl = 'https://formy.co.il/api';

export function normalizeBaseUrl(baseUrl?: string): string {
  return (baseUrl || defaultBaseUrl).replace(/\/+$/, '');
}

export function getAuthProps(auth: FormyAuthValue | undefined): { token: string; baseUrl: string } {
  const props = auth?.props ?? auth ?? {};
  return {
    token: props.token ?? '',
    baseUrl: normalizeBaseUrl(props.baseUrl),
  };
}

function extractHeaders(error: unknown): Record<string, string | string[] | undefined> {
  const maybe = error as { response?: { headers?: Record<string, string | string[] | undefined> } };
  return maybe.response?.headers ?? {};
}

export async function formyRequest<T = unknown>({ auth, method, path, body, queryParams, tolerateStatuses = [] }: FormyRequestOptions): Promise<T> {
  const { token, baseUrl } = getAuthProps(auth);
  const encodedQueryParams = queryParams
    ? Object.fromEntries(Object.entries(queryParams).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]))
    : undefined;
  try {
    const response = await httpClient.sendRequest<T>({
      method,
      url: `${baseUrl}${path}`,
      body: body as never,
      queryParams: encodedQueryParams,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
    });
    return response.body;
  } catch (error) {
    if (error instanceof HttpError) {
      const status = error.response.status;
      if (tolerateStatuses.includes(status)) {
        return error.response.body as T;
      }
      if (status === 500 && error.response.body === undefined) {
        throw formatFormyError(undefined);
      }
      throw formatFormyError(status, error.response.body, extractHeaders(error));
    }
    throw formatFormyError(undefined);
  }
}
