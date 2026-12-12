export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_IMAGE_MIMES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

export const ALLOWED_PDF_AND_IMAGE_MIMES = [
  ...ALLOWED_IMAGE_MIMES,
  'application/pdf',
] as const;

export const ALLOWED_DOCUMENT_MIMES = [
  ...ALLOWED_PDF_AND_IMAGE_MIMES,
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
] as const;

export type UploadValidationMode = 'image' | 'image-or-pdf' | 'document';

export interface MediaValidationOk {
  ok: true;
  isImage: boolean;
  isPdf: boolean;
  isText: boolean;
  normalizedMime: string;
}

export interface MediaValidationErr {
  ok: false;
  error: string;
}

export type TranslationFn = (
  key: string,
  fallback: string,
  vars?: Record<string, string | number>
) => string;

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validateMediaFile(
  file: File,
  mode: UploadValidationMode,
  t: TranslationFn
): MediaValidationOk | MediaValidationErr {
  const nameLower = (file.name || '').toLowerCase();
  const mimeLower = (file.type || '').toLowerCase();

  const isImageByExt = /\.(jpe?g|png|webp|gif)$/i.test(nameLower);
  const isPdfByExt = nameLower.endsWith('.pdf');
  const isTextByExt = /\.(txt|md|csv|json|xml|log)$/i.test(nameLower);

  const isImage =
    ALLOWED_IMAGE_MIMES.includes(mimeLower as any) || (!mimeLower && isImageByExt);
  const isPdf = mimeLower === 'application/pdf' || (!mimeLower && isPdfByExt);
  const isText =
    mimeLower.startsWith('text/') ||
    mimeLower === 'application/json' ||
    isTextByExt;

  if (file.size <= 0) {
    return {
      ok: false,
      error: t('media.emptyFile', 'The selected file is empty (0 bytes).'),
    };
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: t(
        'media.tooLarge',
        'File exceeds the 10 MB size limit. Please choose a smaller file.'
      ),
    };
  }

  if (mode === 'image' && !isImage) {
    return {
      ok: false,
      error: t(
        'media.invalidImageFormat',
        'Unsupported image format. Please upload JPG, JPEG, PNG, WEBP, or GIF.'
      ),
    };
  }

  if (mode === 'image-or-pdf' && !isImage && !isPdf) {
    return {
      ok: false,
      error: t(
        'media.invalidImageOrPdf',
        'Unsupported file format. Please upload JPG, PNG, WEBP, or PDF.'
      ),
    };
  }

  if (mode === 'document' && !isImage && !isPdf && !isText) {
    return {
      ok: false,
      error: t(
        'media.invalidDocFormat',
        'Supported files: JPG, PNG, WEBP, PDF, TXT, CSV, or MD.'
      ),
    };
  }

  let normalizedMime = mimeLower;
  if (!normalizedMime || normalizedMime === 'image/jpg') {
    if (isImage) {
      normalizedMime = nameLower.endsWith('.png')
        ? 'image/png'
        : nameLower.endsWith('.webp')
        ? 'image/webp'
        : nameLower.endsWith('.gif')
        ? 'image/gif'
        : 'image/jpeg';
    } else if (isPdf) {
      normalizedMime = 'application/pdf';
    } else {
      normalizedMime = 'text/plain';
    }
  }

  return {
    ok: true,
    isImage,
    isPdf,
    isText,
    normalizedMime,
  };
}

export function readFileWithProgress(
  file: File,
  kind: 'dataUrl' | 'text',
  onProgress?: (percent: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    onProgress?.(10);

    reader.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(95, Math.max(15, Math.round((evt.loaded / evt.total) * 95)));
        onProgress?.(pct);
      }
    };

    reader.onload = () => {
      onProgress?.(100);
      resolve(String(reader.result || ''));
    };

    reader.onerror = () => {
      reject(new Error('Failed to read selected file.'));
    };

    if (kind === 'text') {
      reader.readAsText(file);
    } else {
      reader.readAsDataURL(file);
    }
  });
}

/**
 * Produces a lightweight compressed JPEG thumbnail (< ~45 KB) for image attachments
 * so image thumbnails survive chat persistence in localStorage/Firestore cleanly.
 */
export function createCompressedThumbnailDataUrl(
  imageDataUrl: string,
  maxDimension = 360
): Promise<string> {
  return new Promise((resolve) => {
    if (!imageDataUrl || !imageDataUrl.startsWith('data:image/') || typeof Image === 'undefined') {
      resolve(imageDataUrl);
      return;
    }

    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round((img.width || maxDimension) * scale));
        const height = Math.max(1, Math.round((img.height || maxDimension) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(imageDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.72);
        resolve(compressed.length < imageDataUrl.length ? compressed : imageDataUrl);
      } catch {
        resolve(imageDataUrl);
      }
    };
    img.onerror = () => resolve(imageDataUrl);
    img.src = imageDataUrl;
  });
}
