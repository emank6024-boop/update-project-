import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { callGeminiWithTimeout, deduplicateRequest, getGemini, ServerLRUCache } from '../geminiService.js';
import { generateEducationalSvg, hasDedicatedDiagramMatch } from '../diagramGenerator.js';

export const imageRouter = Router();

const imageCache = new ServerLRUCache<DiagramGenerationResult>(500, 4 * 60 * 60 * 1000); // 4 hours
const DIAGRAMS_DIR = path.join(process.cwd(), 'data', 'diagrams');

try {
  fs.mkdirSync(DIAGRAMS_DIR, { recursive: true });
} catch (err) {
  console.warn('Could not initialize diagrams directory:', err);
}

interface DiagramGenerationResult {
  success: true;
  imageUrl: string;
  sourceUrl: null;
  sourceName: string;
  title: string;
  prompt: string;
  category: string;
  subject: string;
  aspectRatio: string;
  language: string;
  provider: 'gemini-image' | 'gemini-diagram' | 'curriculum-diagram' | 'curriculum-fallback';
  isRealImage: boolean;
  isFallback: boolean;
}

const VALID_RATIOS = new Set(['1:1', '3:4', '4:3', '16:9', '9:16']);

function ensureDiagramsDir(): void {
  if (!fs.existsSync(DIAGRAMS_DIR)) {
    fs.mkdirSync(DIAGRAMS_DIR, { recursive: true });
  }
}

function saveDiagramFile(bufferOrSvg: Buffer | string, ext: 'svg' | 'png' | 'jpg' | 'webp', cacheSeed: string, uniqueSalt?: string): string {
  ensureDiagramsDir();
  const hash = crypto
    .createHash('sha256')
    .update(`${cacheSeed}:${uniqueSalt || 'v1'}`)
    .digest('hex')
    .slice(0, 16);
  const filename = `diag_${hash}.${ext}`;
  const fullPath = path.join(DIAGRAMS_DIR, filename);
  if (typeof bufferOrSvg === 'string') {
    fs.writeFileSync(fullPath, bufferOrSvg, 'utf8');
  } else {
    fs.writeFileSync(fullPath, bufferOrSvg);
  }
  return `/api/image/assets/${filename}`;
}

/**
 * Validates and sanitizes an AI-generated SVG string so it cannot execute scripts
 * and always renders cleanly on a crisp white canvas.
 */
function validateAndSanitizeSvg(rawText: string): string | null {
  if (!rawText) return null;
  let cleaned = rawText
    .replace(/```xml\s*/gi, '')
    .replace(/```svg\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  const startIdx = cleaned.search(/<svg\b/i);
  const endIdx = cleaned.lastIndexOf('</svg>');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return null;
  }

  let svg = cleaned.slice(startIdx, endIdx + '</svg>'.length);

  // Strip dangerous tags / attributes
  svg = svg
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
    .replace(/javascript\s*:/gi, '');

  // Ensure xmlns and viewBox exist on root <svg>
  if (!/xmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/i.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/viewBox\s*=/i.test(svg)) {
    svg = svg.replace(/<svg\b/i, '<svg viewBox="0 0 840 580"');
  }

  // Require enough actual drawing primitives + text so empty shells are rejected
  const primitiveCount = (svg.match(/<(rect|circle|ellipse|line|polygon|polyline|path|text)\b/gi) || []).length;
  const textCount = (svg.match(/<text\b/gi) || []).length;
  if (primitiveCount < 8 || textCount < 3 || svg.length < 400) {
    return null;
  }

  // Fix bare ampersands that break strict SVG/XML image rendering
  svg = svg.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;');

  return svg;
}

async function generateGeminiRasterImage(
  prompt: string,
  title: string,
  subject: string,
  aspectRatio: string,
  language: string
): Promise<{ buffer: Buffer; ext: 'png' | 'jpg' | 'webp' } | null> {
  const imageModel = (process.env.GEMINI_IMAGE_MODEL || '').trim();
  if (!imageModel) return null;

  const ai = getGemini();
  if (!ai) return null;

  const langLabel = language === 'ur' ? 'Urdu and English bilingual' : 'clear English';
  const fullPrompt = [
    `Create a clean, textbook-quality educational scientific/mathematical diagram on a crisp white background.`,
    `Topic: ${title || prompt}`,
    `Subject: ${subject}`,
    `Details: ${prompt}`,
    `Labels: Accurate, legible ${langLabel} academic labels, symbols, arrows, and formulas with high visual contrast.`,
    `No decorative clutter, watermarks, or random stock photo collage.`,
  ].join('\n');

  try {
    const response = await callGeminiWithTimeout(
      () =>
        ai.models.generateContent({
          model: imageModel,
          contents: [fullPrompt],
          config: {
            imageConfig: {
              aspectRatio: VALID_RATIOS.has(aspectRatio) ? aspectRatio : '4:3',
            },
          },
        }),
      25000
    );

    const parts = response?.candidates?.[0]?.content?.parts || [];
    for (const part of parts as any[]) {
      if (part?.thought) continue;
      if (part?.inlineData?.data) {
        const mime = String(part.inlineData.mimeType || 'image/png').toLowerCase();
        const ext: 'png' | 'jpg' | 'webp' = mime.includes('jpeg') || mime.includes('jpg')
          ? 'jpg'
          : mime.includes('webp')
            ? 'webp'
            : 'png';
        return {
          buffer: Buffer.from(part.inlineData.data, 'base64'),
          ext,
        };
      }
    }
  } catch (err) {
    console.warn('[Diagram] Gemini raster image generation skipped:', err instanceof Error ? err.message : err);
  }
  return null;
}

async function generateGeminiEducationalSvg(
  prompt: string,
  title: string,
  subject: string,
  language: string
): Promise<string | null> {
  const ai = getGemini();
  if (!ai) return null;

  const isUr = language === 'ur';
  const svgPrompt = `Generate a high-precision, textbook-grade educational SVG diagram for Pakistani & international academic curricula.
Topic: ${title || prompt}
Subject: ${subject}
Details: ${prompt}
Primary label language: ${isUr ? 'Urdu (with standard English scientific/math terms in parentheses)' : 'English'}

STRICT SVG REQUIREMENTS:
1. Return ONLY raw valid XML starting with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 580" width="100%" height="100%"> and ending with </svg>. No markdown fences.
2. Crisp white background (#ffffff) with subtle #e2e8f0 outer border and clean multi-panel educational layout.
3. Draw accurate topic-specific visual illustrations (axes, geometric figures, labeled structures, matrices, circuits, arrows, reaction steps, formulas, worked examples) using <rect>, <circle>, <path>, <line>, <polygon>, and <text>.
4. Every <text> MUST fit cleanly inside its box without overlapping other text or overflowing margins (0..840 x 0..580).
5. Escape all XML entities (&amp;, &lt;, &gt;). Never use <script>, <foreignObject>, or event handlers.
6. Never include markdown syntax like **bold** inside <text> elements.`;

  const models = [
    process.env.GEMINI_DIAGRAM_MODEL || 'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
  ];

  for (const model of models) {
    try {
      const response = await callGeminiWithTimeout(
        () =>
          ai.models.generateContent({
            model,
            contents: svgPrompt,
            config: {
              temperature: 0.25,
            },
          }),
        20000
      );

      const rawText = response?.text || '';
      const sanitized = validateAndSanitizeSvg(rawText);
      if (sanitized) {
        return sanitized;
      }
    } catch (err) {
      console.warn(`[Diagram] Gemini SVG synthesis (${model}) failed:`, err instanceof Error ? err.message : err);
    }
  }

  return null;
}

/**
 * GET /api/image/assets/:file
 * Serves persisted generated educational diagrams securely with same-origin caching headers.
 */
imageRouter.get('/api/image/assets/:file', (req: Request, res: Response) => {
  const file = String(req.params.file || '').trim();
  if (!/^[a-zA-Z0-9_-]+\.(svg|png|jpg|webp)$/.test(file)) {
    return res.status(400).json({ error: 'Invalid diagram asset filename.' });
  }

  const fullPath = path.join(DIAGRAMS_DIR, file);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Diagram asset not found.' });
  }

  const ext = path.extname(file).toLowerCase();
  const contentType =
    ext === '.svg'
      ? 'image/svg+xml; charset=utf-8'
      : ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : 'image/jpeg';

  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(fullPath);
});

async function handleGenerateDiagram(req: Request, res: Response) {
  const { prompt, title, category, subject, aspectRatio, language, forceRegenerate } = req.body || {};

  const rawQuery = String(prompt || title || subject || '').trim();
  if (!rawQuery) {
    return res.status(400).json({ error: 'Topic or prompt is required to generate a diagram.' });
  }

  const searchSubject = String(subject || category || 'Science').trim();
  const cleanTitle = String(title || rawQuery).trim().slice(0, 120);
  const validAspectRatio = VALID_RATIOS.has(String(aspectRatio)) ? String(aspectRatio) : '4:3';
  const targetLang = language === 'ur' ? 'ur' : 'en';
  const shouldRegenerate = Boolean(forceRegenerate);

  const cacheKey = `diag_${searchSubject.toLowerCase()}_${targetLang}_${validAspectRatio}_${rawQuery.toLowerCase().slice(0, 140)}`;
  if (!shouldRegenerate) {
    const cached = imageCache.get(cacheKey);
    if (cached) {
      const localFile = cached.imageUrl.startsWith('/api/image/assets/')
        ? path.join(DIAGRAMS_DIR, path.basename(cached.imageUrl))
        : null;
      if (!localFile || fs.existsSync(localFile)) {
        res.setHeader('X-Cache-Status', 'HIT');
        return res.json({ ...cached, cached: true });
      }
    }
  }

  const uniqueSalt = shouldRegenerate ? `${Date.now()}_${Math.random().toString(36).slice(2, 6)}` : undefined;

  const result = await deduplicateRequest(
    shouldRegenerate ? `${cacheKey}_${uniqueSalt}` : cacheKey,
    async (): Promise<DiagramGenerationResult> => {
      // 1. Prefer Gemini raster image generation when GEMINI_IMAGE_MODEL is configured
      const raster = await generateGeminiRasterImage(
        rawQuery,
        cleanTitle,
        searchSubject,
        validAspectRatio,
        targetLang
      );
      if (raster) {
        const assetUrl = saveDiagramFile(raster.buffer, raster.ext, cacheKey, uniqueSalt);
        return {
          success: true,
          imageUrl: assetUrl,
          sourceUrl: null,
          sourceName: 'PakLingo AI Visual Studio',
          title: cleanTitle,
          prompt: rawQuery,
          category: String(category || 'student'),
          subject: searchSubject,
          aspectRatio: validAspectRatio,
          language: targetLang,
          provider: 'gemini-image',
          isRealImage: true,
          isFallback: false,
        };
      }

      const diagramOpts = {
        title: cleanTitle,
        prompt: rawQuery,
        category: searchSubject,
        aspectRatio: validAspectRatio,
        language: targetLang,
      };
      const hasDedicated = hasDedicatedDiagramMatch(diagramOpts);

      // 2. For open-ended topics (or explicit Regenerate on non-dedicated topics), synthesize a topic-specific SVG with Gemini
      if (!hasDedicated || (shouldRegenerate && !hasDedicated)) {
        const aiSvg = await generateGeminiEducationalSvg(rawQuery, cleanTitle, searchSubject, targetLang);
        if (aiSvg) {
          const assetUrl = saveDiagramFile(aiSvg, 'svg', cacheKey, uniqueSalt);
          return {
            success: true,
            imageUrl: assetUrl,
            sourceUrl: null,
            sourceName: 'PakLingo AI Diagram Engine',
            title: cleanTitle,
            prompt: rawQuery,
            category: String(category || 'student'),
            subject: searchSubject,
            aspectRatio: validAspectRatio,
            language: targetLang,
            provider: 'gemini-diagram',
            isRealImage: true,
            isFallback: false,
          };
        }
      }

      // 3. Dedicated high-precision Pakistani curriculum schematic (or clean localized fallback)
      const svg = generateEducationalSvg(diagramOpts);
      const assetUrl = saveDiagramFile(svg, 'svg', cacheKey, uniqueSalt);
      return {
        success: true,
        imageUrl: assetUrl,
        sourceUrl: null,
        sourceName: hasDedicated ? 'PakLingo Curriculum Diagram' : 'PakLingo Study Schematic',
        title: cleanTitle,
        prompt: rawQuery,
        category: String(category || 'student'),
        subject: searchSubject,
        aspectRatio: validAspectRatio,
        language: targetLang,
        provider: hasDedicated ? 'curriculum-diagram' : 'curriculum-fallback',
        isRealImage: true,
        isFallback: !hasDedicated,
      };
    }
  );

  imageCache.set(cacheKey, result);
  res.setHeader('X-Cache-Status', shouldRegenerate ? 'REGENERATED' : 'MISS');
  return res.json(result);
}

/**
 * POST /api/image/generate
 * Generates, caches, and persists topic-accurate educational diagrams on same-origin storage.
 */
imageRouter.post('/api/image/generate', handleGenerateDiagram);

// Alias for diagram requests
imageRouter.post('/api/image/diagram', handleGenerateDiagram);
