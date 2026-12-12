export interface ApiErrorDetails {
  status: number;
  code?: string;
  failureCategory?: string;
  contentType?: string;
  isHtmlResponse?: boolean;
  rawSnippet?: string;
  payload?: any;
}

export class ApiClientError extends Error {
  status: number;
  code?: string;
  failureCategory?: string;
  contentType?: string;
  isHtmlResponse?: boolean;
  rawSnippet?: string;
  payload?: any;

  constructor(message: string, details: ApiErrorDetails) {
    super(message);
    this.name = 'ApiClientError';
    this.status = details.status;
    this.code = details.code;
    this.failureCategory = details.failureCategory;
    this.contentType = details.contentType;
    this.isHtmlResponse = details.isHtmlResponse;
    this.rawSnippet = details.rawSnippet;
    this.payload = details.payload;
  }
}

export function getApiBaseUrl(): string {
  const raw = (import.meta.env?.VITE_API_BASE_URL || '').trim();
  const unquoted = raw.replace(/^['"]|['"]$/g, '').trim();
  if (!unquoted || unquoted === '/' || unquoted === '/api' || unquoted === '/api/') {
    return '';
  }
  if (unquoted.startsWith('/')) {
    return unquoted.replace(/\/+$/, '').replace(/\/api$/i, '');
  }
  try {
    const parsed = new URL(unquoted);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '').replace(/\/api$/i, '');
    }
  } catch {
    // Ignore invalid non-URL VITE_API_BASE_URL values and fall back to same-origin /api routing
  }
  if (typeof console !== 'undefined') {
    console.warn('[PakLingo API] Ignoring invalid VITE_API_BASE_URL; falling back to same-origin /api routing.');
  }
  return '';
}

export function buildApiUrl(endpoint: string): string {
  if (/^https?:\/\//i.test(endpoint)) {
    return endpoint;
  }
  const normalizedPath = (endpoint.startsWith('/') ? endpoint : `/${endpoint}`).replace(
    /^\/api\/api(?=\/|$)/i,
    '/api'
  );
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    return normalizedPath;
  }
  if (/\/api$/i.test(baseUrl) && /^\/api(?:\/|$)/i.test(normalizedPath)) {
    return `${baseUrl.replace(/\/api$/i, '')}${normalizedPath}`;
  }
  return `${baseUrl}${normalizedPath}`;
}

export function apiFetch(endpoint: string, init?: RequestInit): Promise<Response> {
  return fetch(buildApiUrl(endpoint), init);
}

export function isHtmlPayload(rawText: string, contentType: string): boolean {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('text/html')) {
    return true;
  }
  return /^\s*(?:<!doctype\b|<html\b|<head\b|<body\b)/i.test(rawText);
}

/**
 * Reads a Fetch Response safely as text first, blocks accidental HTML/SPA fallbacks,
 * detects empty or malformed JSON bodies, and parses JSON cleanly.
 */
export async function parseJsonSafely<T = any>(
  res: Response,
  endpointLabel?: string
): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const targetLabel = endpointLabel || res.url || 'API endpoint';
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (isHtmlPayload(trimmed, contentType)) {
    throw new ApiClientError(
      `API routing error: server returned HTML instead of JSON (HTTP ${res.status}, route: ${targetLabel}). Please ensure the backend API server is running and /api requests are routed properly.`,
      {
        status: res.status || 502,
        code: 'HTML_RESPONSE_INSTEAD_OF_JSON',
        contentType,
        isHtmlResponse: true,
        rawSnippet: trimmed.slice(0, 160),
      }
    );
  }

  if (!trimmed) {
    throw new ApiClientError(
      `Server returned an empty response (HTTP ${res.status}, route: ${targetLabel}).`,
      {
        status: res.status || 502,
        code: 'EMPTY_RESPONSE_BODY',
        contentType,
      }
    );
  }

  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err: any) {
    throw new ApiClientError(
      `Server returned invalid JSON (HTTP ${res.status}, Content-Type: ${contentType || 'unknown'}): ${err?.message || 'Parse error'}.`,
      {
        status: res.status || 502,
        code: 'INVALID_JSON_RESPONSE',
        contentType,
        rawSnippet: trimmed.slice(0, 160),
      }
    );
  }

  if (parsed === null || typeof parsed !== 'object') {
    throw new ApiClientError(
      `Unexpected non-object JSON payload from ${targetLabel} (HTTP ${res.status}).`,
      {
        status: res.status || 502,
        code: 'INVALID_JSON_RESPONSE',
        contentType,
      }
    );
  }

  return parsed as T;
}

/**
 * Parses JSON safely and throws an ApiClientError with server message/code when !res.ok.
 */
export async function parseApiJsonOrThrow<T = any>(
  res: Response,
  endpointLabel?: string,
  fallbackMessage?: string
): Promise<T> {
  const data = await parseJsonSafely<any>(res, endpointLabel);
  if (!res.ok) {
    const message =
      (typeof data?.message === 'string' && data.message.trim()) ||
      (typeof data?.error === 'string' && data.error.trim()) ||
      fallbackMessage ||
      `Request failed with status ${res.status}.`;
    throw new ApiClientError(message, {
      status: res.status,
      code: typeof data?.code === 'string' ? data.code : typeof data?.error === 'string' ? data.error : undefined,
      failureCategory: typeof data?.failureCategory === 'string' ? data.failureCategory : undefined,
      contentType: res.headers.get('content-type') || undefined,
      payload: data,
    });
  }
  return data as T;
}

/**
 * Builds a structured ApiClientError from any non-OK or non-SSE Response without crashing on HTML.
 */
export async function readSafeErrorFromResponse(
  res: Response,
  fallbackMessage: string,
  endpointLabel?: string
): Promise<ApiClientError> {
  try {
    const data = await parseJsonSafely<any>(res, endpointLabel);
    const message =
      (typeof data?.message === 'string' && data.message.trim()) ||
      (typeof data?.error === 'string' && data.error.trim()) ||
      fallbackMessage;
    return new ApiClientError(message, {
      status: res.status,
      code: typeof data?.code === 'string' ? data.code : typeof data?.error === 'string' ? data.error : undefined,
      failureCategory: typeof data?.failureCategory === 'string' ? data.failureCategory : undefined,
      contentType: res.headers.get('content-type') || undefined,
      payload: data,
    });
  } catch (err: any) {
    if (err instanceof ApiClientError) {
      return err;
    }
    return new ApiClientError(err?.message || fallbackMessage, {
      status: res.status || 500,
    });
  }
}
