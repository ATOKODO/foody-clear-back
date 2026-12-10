import { z } from 'zod';

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  query?: Record<string, string | undefined>;
  body?: object;
};

export type FoodyApi = (
  path: string,
  options?: RequestOptions,
) => Promise<unknown>;

const FETCH_TIMEOUT_MS = 15_000;
const errorBody = z.object({
  message: z.union([z.string(), z.array(z.string())]),
});

export function parseApiUrl(value = 'http://localhost:3000'): URL {
  const url = new URL(value);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'FOODY_CLEAR_API_URL must be an HTTP(S) base URL without credentials, a query, or a fragment.',
    );
  }
  url.pathname = url.pathname.replace(/\/*$/, '/');
  return url;
}

export function apiForCall(baseUrl: URL, signal: AbortSignal): FoodyApi {
  return async (path, { method = 'GET', query = {}, body } = {}) => {
    const url = new URL(path, baseUrl);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, value);
    }

    const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    const uncertainWrite =
      method === 'GET'
        ? ''
        : '\nCheck Foody Clear for the resulting state before retrying this write.';
    let response: Response;
    let text: string;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Accept: 'application/json',
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.any([signal, timeout]),
      });
      text = await response.text();
    } catch {
      const message = timeout.aborted
        ? 'Foody Clear did not respond within 15 seconds.'
        : 'Foody Clear request failed. Check that the backend is running and FOODY_CLEAR_API_URL points to the API.';
      throw new Error(message + uncertainWrite);
    }

    const isJson = response.headers
      .get('content-type')
      ?.includes('application/json');
    let data: unknown;
    if (text && isJson) {
      try {
        data = JSON.parse(text) as unknown;
      } catch {
        throw new Error('Foody Clear returned invalid JSON.' + uncertainWrite);
      }
    }

    if (!response.ok) {
      const details = errorBody.safeParse(data);
      const message = details.success
        ? [details.data.message].flat().join('; ')
        : '';
      throw new Error(
        `Foody Clear returned HTTP ${response.status}.${message ? ` ${message}` : ''}${
          response.status >= 500 ? uncertainWrite : ''
        }`,
      );
    }
    if (text && !isJson) {
      throw new Error(
        'Foody Clear returned a non-JSON response. Check FOODY_CLEAR_API_URL. Use /api when connecting through the frontend proxy.' +
          uncertainWrite,
      );
    }
    return data ?? null;
  };
}
