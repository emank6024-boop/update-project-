import { useEffect, useRef, useState, useCallback } from 'react';

interface CacheEntry<T = unknown> {
  value: T;
  expiresAt: number;
  userScope: string;
}

const MAX_CACHE_ENTRIES = 250;
const clientSearchCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();

function normalizeUserScope(userId?: string | null): string {
  return (userId || 'guest').trim() || 'guest';
}

export function buildSearchCacheKey(parts: Record<string, unknown> | string): string {
  if (typeof parts === 'string') {
    return parts.trim().toLowerCase().replace(/\s+/g, ' ');
  }
  const sortedKeys = Object.keys(parts).sort();
  return sortedKeys
    .map((key) => {
      const val = parts[key];
      const normalized =
        typeof val === 'string'
          ? val.trim().toLowerCase().replace(/\s+/g, ' ')
          : JSON.stringify(val ?? '');
      return `${key}=${normalized}`;
    })
    .join('|');
}

export function getCachedSearchResult<T>(
  namespace: string,
  queryKey: string,
  userId?: string | null
): T | null {
  const userScope = normalizeUserScope(userId);
  const fullKey = `${userScope}::${namespace}::${queryKey}`;
  const entry = clientSearchCache.get(fullKey);
  if (!entry) return null;

  if (Date.now() > entry.expiresAt) {
    clientSearchCache.delete(fullKey);
    return null;
  }

  // Refresh LRU order
  clientSearchCache.delete(fullKey);
  clientSearchCache.set(fullKey, entry);
  return entry.value as T;
}

export function setCachedSearchResult<T>(
  namespace: string,
  queryKey: string,
  value: T,
  ttlMs = 120_000,
  userId?: string | null
): void {
  const userScope = normalizeUserScope(userId);
  const fullKey = `${userScope}::${namespace}::${queryKey}`;

  if (clientSearchCache.has(fullKey)) {
    clientSearchCache.delete(fullKey);
  } else if (clientSearchCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = clientSearchCache.keys().next().value;
    if (oldestKey !== undefined) {
      clientSearchCache.delete(oldestKey);
    }
  }

  clientSearchCache.set(fullKey, {
    value,
    expiresAt: Date.now() + ttlMs,
    userScope,
  });
}

export function clearClientSearchCache(userId?: string | null): void {
  if (!userId) {
    clientSearchCache.clear();
    inFlightRequests.clear();
    return;
  }
  const userScope = normalizeUserScope(userId);
  for (const [key, entry] of clientSearchCache.entries()) {
    if (entry.userScope === userScope || key.startsWith(`${userScope}::`)) {
      clientSearchCache.delete(key);
    }
  }
  for (const key of inFlightRequests.keys()) {
    if (key.startsWith(`${userScope}::`)) {
      inFlightRequests.delete(key);
    }
  }
}

export function dedupeClientPromise<T>(
  namespace: string,
  queryKey: string,
  factory: () => Promise<T>,
  userId?: string | null
): Promise<T> {
  const userScope = normalizeUserScope(userId);
  const fullKey = `${userScope}::${namespace}::${queryKey}`;
  const existing = inFlightRequests.get(fullKey) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = factory().finally(() => {
    inFlightRequests.delete(fullKey);
  });
  inFlightRequests.set(fullKey, promise);
  return promise;
}

export function useDebouncedValue<T>(value: T, delayMs = 280): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    if (delayMs <= 0) {
      setDebouncedValue(value);
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debouncedValue;
}

export function isAbortError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  if (typeof error === 'object' && error !== null && 'name' in error) {
    return (error as { name?: string }).name === 'AbortError';
  }
  if (error instanceof Error) {
    return error.message.toLowerCase().includes('aborted');
  }
  return false;
}

export function useAbortableRequest() {
  const controllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  const abortCurrent = useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.abort();
      controllerRef.current = null;
    }
  }, []);

  const nextSignal = useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.abort();
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    requestIdRef.current += 1;
    const myRequestId = requestIdRef.current;
    return {
      signal: controller.signal,
      requestId: myRequestId,
      isCurrent: () => requestIdRef.current === myRequestId && !controller.signal.aborted,
    };
  }, []);

  useEffect(() => {
    return () => {
      if (controllerRef.current) {
        controllerRef.current.abort();
      }
    };
  }, []);

  return { nextSignal, abortCurrent };
}
