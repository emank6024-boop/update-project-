/**
 * Shared File & Base64 Payload Validation Utilities
 * Enforces strict MIME type allowlists and max decoded size limits across all upload endpoints.
 */

export const ALLOWED_IMAGE_MIMES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

export const ALLOWED_DOCUMENT_MIMES = [
  ...ALLOWED_IMAGE_MIMES,
  'application/pdf',
] as const;

export const ALLOWED_AUDIO_MIMES = [
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/mp3',
  'audio/mpeg',
  'audio/mp4',
  'audio/m4a',
  'audio/aac',
] as const;

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB decoded limit

export interface ValidatedPayload {
  ok: true;
  cleanBase64: string;
  mimeType: string;
  byteLength: number;
  error?: string;
}

export interface InvalidPayload {
  ok: false;
  error: string;
}

export function validateBase64Payload(
  rawBase64: unknown,
  declaredMime: unknown,
  allowedMimes: readonly string[],
  maxBytes: number = MAX_UPLOAD_BYTES
): ValidatedPayload | InvalidPayload {
  if (!rawBase64 || typeof rawBase64 !== 'string' || !rawBase64.trim()) {
    return { ok: false, error: 'Uploaded file data is empty or invalid.' };
  }

  let detectedMime = typeof declaredMime === 'string' ? declaredMime.trim().toLowerCase() : '';
  let cleanBase64 = rawBase64.trim();

  const dataUriMatch = cleanBase64.match(/^data:([^;]+);base64,(.*)$/s);
  if (dataUriMatch) {
    detectedMime = dataUriMatch[1].trim().toLowerCase();
    cleanBase64 = dataUriMatch[2].trim();
  } else {
    cleanBase64 = cleanBase64.replace(/^data:[^;]+;base64,/, '').trim();
  }

  // Strip whitespace inside base64 payload
  cleanBase64 = cleanBase64.replace(/\s+/g, '');

  if (!cleanBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
    return { ok: false, error: 'Malformed base64 file encoding.' };
  }

  // Normalize image/jpg -> image/jpeg
  if (detectedMime === 'image/jpg') {
    detectedMime = 'image/jpeg';
  }
  // Handle codec suffix like audio/webm;codecs=opus
  const baseMime = detectedMime.split(';')[0].trim();

  if (!baseMime) {
    return { ok: false, error: 'File MIME type could not be determined.' };
  }

  if (!allowedMimes.includes(baseMime)) {
    return {
      ok: false,
      error: `Unsupported file type (${baseMime}). Allowed formats: ${allowedMimes.join(', ')}.`,
    };
  }

  const paddingMatch = cleanBase64.match(/=+$/);
  const paddingLength = paddingMatch ? paddingMatch[0].length : 0;
  const byteLength = Math.floor((cleanBase64.length * 3) / 4) - paddingLength;

  if (byteLength <= 0) {
    return { ok: false, error: 'Uploaded file contains 0 bytes.' };
  }

  if (byteLength > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(0);
    return {
      ok: false,
      error: `File size exceeds the ${maxMb} MB limit. Please upload a smaller file.`,
    };
  }

  return {
    ok: true,
    cleanBase64,
    mimeType: baseMime,
    byteLength,
  };
}
