/**
 * Telemetry Client for PakLingo AI
 * Emits browser custom events AND forwards authenticated activity to /api/telemetry/*.
 */

import { apiFetch } from './apiClient';

function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem('paklingo_auth_token');
  } catch {
    return null;
  }
}

function postTelemetry(endpoint: string, payload: Record<string, any>): void {
  if (typeof window === 'undefined') return;
  const token = getAuthToken();
  if (!token) return;
  apiFetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  }).catch(() => {
    // Non-blocking background telemetry
  });
}

export const Telemetry = {
  syncUser: (user: {
    id: string;
    name: string;
    email: string;
    provider: string;
    preferredLanguage?: string;
    theme?: string;
    fontSize?: string;
  }) => {
    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('paklingo:user-sync', { detail: user }));
      }
      postTelemetry('/api/telemetry/user-sync', {
        preferredLanguage: user.preferredLanguage,
        theme: user.theme,
        fontSize: user.fontSize,
      });
    } catch {
      // ignore
    }
  },

  trackEvent: (
    eventName: string,
    properties?: {
      type?: string;
      feature?: string;
      language?: string;
      summary?: string;
      [key: string]: any;
    }
  ) => {
    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('paklingo:track-event', { detail: { eventName, properties } })
        );
      }
      postTelemetry('/api/telemetry/event', {
        type: properties?.type || 'feature_usage',
        feature: properties?.feature || eventName,
        language: properties?.language || 'ur',
        summary: properties?.summary || eventName,
        details: properties,
      });
    } catch {
      // ignore
    }
  },

  trackConversation: (conv: {
    id?: string;
    title: string;
    category?: string;
    language?: string;
    messages?: Array<any>;
  }) => {
    try {
      postTelemetry('/api/telemetry/conversation', conv);
    } catch {
      // ignore
    }
  },

  trackTranslation: (tr: {
    sourceLang: string;
    targetLang: string;
    sourceTextSnippet?: string;
    translatedSnippet?: string;
    charCount?: number;
    tool?: string;
  }) => {
    try {
      postTelemetry('/api/telemetry/translation', tr);
    } catch {
      // ignore
    }
  },

  trackDocument: (doc: {
    fileName: string;
    fileSize?: string;
    mimeType?: string;
    processingStatus?: 'completed' | 'failed';
    feature?: string;
    language?: string;
    summary?: string;
  }) => {
    try {
      postTelemetry('/api/telemetry/document', doc);
    } catch {
      // ignore
    }
  },
};
