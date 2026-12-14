import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, storage } from './firebase';
import {
  FirestoreSavedAsset,
  getSavedAssetsFromFirestore,
  getUserDiagramFromFirestore,
  saveAssetToFirestore,
  saveUserDiagramToFirestore,
} from './firestoreService';

export interface PersistedDiagramRecord {
  diagramKey: string;
  topic: string;
  title: string;
  subject?: string;
  category?: string;
  aspectRatio?: string;
  language?: string;
  imageUrl: string;
  storagePath?: string;
  provider?: string;
  sourceName?: string;
  updatedAt: string;
}

const DIAGRAM_CACHE_PREFIX = 'paklingo_diagram_cache_v1_';
const MAX_LOCAL_DIAGRAMS = 40;
const memoryDiagramCache = new Map<string, PersistedDiagramRecord>();

export function isLegacyBrokenExternalUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('commons.wikimedia.org') ||
    lower.includes('upload.wikimedia.org') ||
    lower.includes('duckduckgo.com')
  );
}

export function resolveDiagramDisplayUrl(url: string): string {
  if (!url) return url;
  if (typeof window !== 'undefined' && url.startsWith('/')) {
    return url;
  }
  return url;
}

export function toAbsoluteAssetUrl(url: string): string {
  if (!url) return url;
  if (typeof window !== 'undefined' && url.startsWith('/')) {
    return `${window.location.origin}${url}`;
  }
  return url;
}

function stableHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

export function buildDiagramKey(params: {
  topic: string;
  subject?: string;
  category?: string;
  aspectRatio?: string;
  language?: string;
}): string {
  const normalized = [
    (params.category || 'student').trim().toLowerCase(),
    (params.subject || 'general').trim().toLowerCase(),
    (params.language || 'en').trim().toLowerCase(),
    (params.aspectRatio || '4:3').trim().toLowerCase(),
    params.topic.trim().toLowerCase(),
  ].join('|');

  const slug = params.topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);

  return `d_${slug || 'diagram'}_${stableHash(normalized)}`.slice(0, 120);
}

function getLocalStorageKey(userId?: string): string {
  return `${DIAGRAM_CACHE_PREFIX}${userId || 'guest'}`;
}

function readLocalDiagramMap(userId?: string): Record<string, PersistedDiagramRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(getLocalStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalDiagramRecord(userId: string | undefined, record: PersistedDiagramRecord): void {
  const memKey = `${userId || 'guest'}::${record.diagramKey}`;
  memoryDiagramCache.set(memKey, record);

  if (typeof window === 'undefined') return;
  try {
    const existing = readLocalDiagramMap(userId);
    existing[record.diagramKey] = record;
    const entries = Object.entries(existing)
      .sort((a, b) => new Date(b[1].updatedAt || 0).getTime() - new Date(a[1].updatedAt || 0).getTime())
      .slice(0, MAX_LOCAL_DIAGRAMS);
    localStorage.setItem(getLocalStorageKey(userId), JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLocalDiagramRecord(userId: string | undefined, diagramKey: string): void {
  memoryDiagramCache.delete(`${userId || 'guest'}::${diagramKey}`);
  if (typeof window === 'undefined') return;
  try {
    const existing = readLocalDiagramMap(userId);
    if (existing[diagramKey]) {
      delete existing[diagramKey];
      localStorage.setItem(getLocalStorageKey(userId), JSON.stringify(existing));
    }
  } catch {
    // ignore
  }
}

export function extractImageUrlFromSavedAsset(asset: Partial<FirestoreSavedAsset> & { dataUrl?: string }): string | undefined {
  if (asset.imageUrl && !isLegacyBrokenExternalUrl(asset.imageUrl)) {
    return asset.imageUrl;
  }
  if (asset.dataUrl && !isLegacyBrokenExternalUrl(asset.dataUrl)) {
    return asset.dataUrl;
  }
  if (asset.content) {
    try {
      const parsed = JSON.parse(asset.content);
      if (parsed && typeof parsed.imageUrl === 'string' && !isLegacyBrokenExternalUrl(parsed.imageUrl)) {
        return parsed.imageUrl;
      }
    } catch {
      const urlMatch = asset.content.match(/\[Diagram URL\]:\s*(https?:\/\/\S+|\/api\/image\/assets\/\S+)/i);
      if (urlMatch && !isLegacyBrokenExternalUrl(urlMatch[1])) {
        return urlMatch[1];
      }
    }
  }
  return undefined;
}

export async function loadPersistedDiagram(params: {
  userId?: string;
  diagramKey: string;
}): Promise<PersistedDiagramRecord | null> {
  const { userId, diagramKey } = params;
  const memKey = `${userId || 'guest'}::${diagramKey}`;
  const inMem = memoryDiagramCache.get(memKey);
  if (inMem?.imageUrl && !isLegacyBrokenExternalUrl(inMem.imageUrl)) {
    return inMem;
  }

  const localMap = readLocalDiagramMap(userId);
  const localRec = localMap[diagramKey];
  if (localRec?.imageUrl && !isLegacyBrokenExternalUrl(localRec.imageUrl)) {
    memoryDiagramCache.set(memKey, localRec);
    return localRec;
  }

  if (userId && auth.currentUser?.uid === userId) {
    try {
      const remote = await getUserDiagramFromFirestore(userId, diagramKey);
      if (remote?.imageUrl && !isLegacyBrokenExternalUrl(remote.imageUrl)) {
        const rec: PersistedDiagramRecord = {
          diagramKey,
          topic: remote.topic,
          title: remote.title,
          subject: remote.subject,
          category: remote.category,
          aspectRatio: remote.aspectRatio,
          language: remote.language,
          imageUrl: remote.imageUrl,
          storagePath: remote.storagePath,
          provider: remote.provider,
          sourceName: remote.sourceName,
          updatedAt: remote.updatedAt || remote.createdAt || new Date().toISOString(),
        };
        writeLocalDiagramRecord(userId, rec);
        return rec;
      }
    } catch {
      // Fallback to savedAssets metadata lookup when diagrams collection rules are pending deploy
    }

    try {
      const assets = await getSavedAssetsFromFirestore(userId);
      const match = assets.find((a) => a.id === `diag_${diagramKey}`);
      if (match) {
        const extractedUrl = extractImageUrlFromSavedAsset(match);
        if (extractedUrl) {
          let meta: Record<string, any> = {};
          try {
            meta = match.content ? JSON.parse(match.content) : {};
          } catch {
            meta = {};
          }
          const rec: PersistedDiagramRecord = {
            diagramKey,
            topic: meta.topic || match.title,
            title: match.title,
            subject: match.subject,
            category: meta.category,
            aspectRatio: meta.aspectRatio,
            language: match.language,
            imageUrl: extractedUrl,
            storagePath: match.storagePath || meta.storagePath,
            provider: meta.provider,
            sourceName: match.sourceName || meta.sourceName,
            updatedAt: match.updatedAt || match.createdAt || new Date().toISOString(),
          };
          writeLocalDiagramRecord(userId, rec);
          return rec;
        }
      }
    } catch {
      // ignore fallback read errors
    }
  }

  return null;
}

export async function rasterizeImageToPngBlob(imageUrl: string): Promise<Blob> {
  const fetchUrl = toAbsoluteAssetUrl(imageUrl);
  const res = await fetch(fetchUrl, { credentials: 'same-origin' });
  if (!res.ok) {
    throw new Error(`Failed to fetch diagram bytes (HTTP ${res.status})`);
  }
  const rawBlob = await res.blob();
  if (rawBlob.type === 'image/png') {
    return rawBlob;
  }

  const objUrl = URL.createObjectURL(rawBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode diagram image for export'));
      el.src = objUrl;
    });

    const targetW = Math.max(img.naturalWidth || 840, 840) * 2;
    const targetH = Math.max(img.naturalHeight || 580, 580) * 2;
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return rawBlob;
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png', 1.0)
    );
    return pngBlob || rawBlob;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export async function copyImageToClipboard(imageUrl: string): Promise<'image' | 'url'> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof ClipboardItem !== 'undefined') {
    try {
      const pngBlob = await rasterizeImageToPngBlob(imageUrl);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      return 'image';
    } catch {
      // Fall through to URL text copy when browser denies image clipboard write
    }
  }
  await navigator.clipboard.writeText(toAbsoluteAssetUrl(imageUrl));
  return 'url';
}

export async function downloadImageFile(imageUrl: string, filenameBase: string): Promise<void> {
  const safeBase = filenameBase.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'diagram';
  try {
    const pngBlob = await rasterizeImageToPngBlob(imageUrl);
    const blobUrl = URL.createObjectURL(pngBlob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `PakLingo_${safeBase}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
  } catch {
    const a = document.createElement('a');
    a.href = imageUrl;
    a.download = `PakLingo_${safeBase}.svg`;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
}

export async function persistDiagramToCloud(params: {
  userId?: string;
  diagramKey: string;
  topic: string;
  title: string;
  subject?: string;
  category?: string;
  aspectRatio?: string;
  language?: string;
  imageUrl: string;
  provider?: string;
  sourceName?: string;
  uploadToFirebaseStorage?: boolean;
}): Promise<PersistedDiagramRecord> {
  const {
    userId,
    diagramKey,
    topic,
    title,
    subject,
    category,
    aspectRatio,
    language,
    imageUrl,
    provider,
    sourceName,
    uploadToFirebaseStorage = true,
  } = params;

  let persistedUrl = imageUrl;
  let storagePath: string | undefined;

  // Attempt Firebase Storage upload when user is signed in via Firebase Auth
  if (
    uploadToFirebaseStorage &&
    userId &&
    auth.currentUser?.uid === userId &&
    !imageUrl.includes('firebasestorage.googleapis.com')
  ) {
    try {
      const pngBlob = await rasterizeImageToPngBlob(imageUrl);
      const targetPath = `diagrams/${userId}/${diagramKey}.png`;
      const storageRef = ref(storage, targetPath);
      await uploadBytes(storageRef, pngBlob, {
        contentType: 'image/png',
        cacheControl: 'public, max-age=31536000',
      });
      const downloadUrl = await getDownloadURL(storageRef);
      if (downloadUrl) {
        persistedUrl = downloadUrl;
        storagePath = targetPath;
      }
    } catch {
      // Storage bucket not enabled or offline: seamlessly retain same-origin persisted URL
    }
  }

  const nowIso = new Date().toISOString();
  const record: PersistedDiagramRecord = {
    diagramKey,
    topic,
    title,
    subject,
    category,
    aspectRatio,
    language,
    imageUrl: persistedUrl,
    storagePath,
    provider,
    sourceName,
    updatedAt: nowIso,
  };

  writeLocalDiagramRecord(userId, record);

  if (userId && auth.currentUser?.uid === userId) {
    let savedToDiagrams = false;
    try {
      await saveUserDiagramToFirestore(userId, {
        diagramKey,
        topic,
        title,
        subject,
        category,
        aspectRatio,
        language,
        imageUrl: persistedUrl,
        storagePath,
        provider,
        sourceName,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      savedToDiagrams = true;
    } catch {
      savedToDiagrams = false;
    }

    if (!savedToDiagrams) {
      // Fallback to base whitelisted fields in savedAssets so legacy live Firestore rules still persist metadata
      try {
        await saveAssetToFirestore(userId, {
          id: `diag_${diagramKey}`.slice(0, 128),
          title: title.slice(0, 180),
          itemType: 'image',
          subject: (subject || category || 'Visual').slice(0, 100),
          language: (language || 'en').slice(0, 20),
          mimeType: persistedUrl.endsWith('.svg') ? 'image/svg+xml' : 'image/png',
          content: JSON.stringify({
            __paklingoDiagram: true,
            diagramKey,
            topic,
            imageUrl: persistedUrl,
            storagePath,
            provider,
            sourceName,
            aspectRatio,
            updatedAt: nowIso,
          }),
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      } catch {
        // Local persistence still guarantees reload reliability
      }
    }
  }

  return record;
}
