import { Router, Request, Response } from 'express';
import {
  getGemini,
  callWithCandidateModels,
  callGeminiWithTimeout,
  getOrderedCandidateModels,
  markWorkingModel,
  markModelRateLimited,
  isQuotaExhaustedError,
  isAuthOrKeyError,
  classifyGeminiError,
  sendGeminiError,
  getFastModelConfig,
  extractStreamChunk,
  extractGeminiTextOrThrow,
  extractGeminiResponseMetadata,
  buildEmptyResponseError,
  logGeminiDiagnostic,
  ServerLRUCache,
  deduplicateRequest,
} from '../geminiService.js';
import {
  getGlobalLanguageDirective,
  getLanguageName,
  MATH_FORMATTING_DIRECTIVE,
  resolveEffectiveLanguage,
} from '../languageDirectives.js';
import {
  ALLOWED_AUDIO_MIMES,
  ALLOWED_DOCUMENT_MIMES,
  validateBase64Payload,
} from '../utils/fileValidation.js';
import { extractPdfFromBase64 } from '../utils/pdfExtractor.js';

export const chatRouter = Router();

const chatResponseCache = new ServerLRUCache<string>(300, 15 * 60 * 1000);

interface IncomingAttachment {
  id?: string;
  type?: 'image' | 'file';
  name?: string;
  mimeType?: string;
  dataBase64?: string;
  textContent?: string;
}

interface HistoryTurn {
  role?: 'user' | 'model' | 'assistant';
  text?: string;
  attachments?: IncomingAttachment[];
}

// Primary Multimodal AI Assistant Chat Endpoint (Supports both SSE Streaming and JSON)
chatRouter.post('/api/chat', async (req: Request, res: Response) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const {
    message = '',
    language = 'ur',
    attachments = [],
    referenceImages = [],
    history = [],
    isRegenerate = false,
    stream = false,
    conversationId = '',
  } = body;

  const hasText = typeof message === 'string' && message.trim().length > 0;
  const validAttachments: IncomingAttachment[] = Array.isArray(attachments) ? attachments : [];
  const validReferenceImages: IncomingAttachment[] = Array.isArray(referenceImages)
    ? referenceImages.slice(0, 4)
    : [];
  const hasAttachments = validAttachments.length > 0;
  const hasReferenceImages = validReferenceImages.length > 0;

  if (!hasText && !hasAttachments && !hasReferenceImages) {
    return res.status(400).json({
      error: 'INVALID_REQUEST',
      code: 'INVALID_REQUEST',
      message: 'A message, file attachment, or reference image is required.',
    });
  }

  const cleanBotGreeting = (text: string): string => {
    const trimmed = (text || '').trim();
    if (!trimmed) return '';
    const stripped = trimmed
      .replace(/^(?:Hello!?|Hi!?|Greetings!?|السلام\s*علیکم!?|سلام!?)\s*(?:I\s*am|I'm|this\s*is|میں)\s*(?:your)?\s*PakLingo.*?(?:\n+|$)/i, '')
      .replace(/^(?:I\s*am|I'm|میں)\s*(?:your)?\s*PakLingo.*?(?:\n+|$)/i, '')
      .replace(/^As\s*(?:your)?\s*PakLingo.*?(?:\n+|$)/i, '')
      .replace(/^میں\s*آپ\s*کا\s*پاک\s*لنگو.*?(?:\n+|$)/i, '')
      .replace(/^السلام\s*علیکم!?\s*میں\s*پاک\s*لنگو.*?(?:\n+|$)/i, '')
      .trim();
    // Never turn a valid single-line greeting response into an empty string
    return stripped || trimmed;
  };

  logGeminiDiagnostic('chat_request_received', {
    stream: Boolean(stream),
    language,
    historyTurns: Array.isArray(history) ? history.length : 0,
    attachmentCount: validAttachments.length,
    referenceImageCount: validReferenceImages.length,
    hasText,
  });

  // AI availability is verified immediately after payload/attachment validation below.

  const effectiveLang = resolveEffectiveLanguage(message, language);
  const langDirective = getGlobalLanguageDirective(effectiveLang);
  const langName = getLanguageName(effectiveLang);

  const systemInstruction = `You are a high-capability intelligence advisor for Pakistan, supporting citizens, students, teachers, farmers, and professionals across all Pakistani languages.

CRITICAL INSTRUCTION — NO REPEATED INTRODUCTIONS OR GREETINGS:
- NEVER start responses by introducing yourself.
- DO NOT say "I am your PakLingo assistant", "I am PakLingo AI", "Hello! I am...", "As your AI assistant...", "السلام علیکم! میں آپ کا پاک لینگو اسسٹنٹ ہوں", or any variation of introductory greetings.
- Answer the user's specific question DIRECTLY and immediately from the very first sentence.

CORE RESPONSIBILITIES:
1. Provide accurate, well-structured, practical, and empathetic guidance tailored to Pakistani citizens, students, teachers, farmers, and professionals.
2. Understand questions written in English, Urdu (اردو), Punjabi (پنجابی), Sindhi (سنڌي), Pashto (پښتو), Balochi (بلوچی), Saraiki (سرائیکی), or Roman Urdu. Maintain full conversation context across follow-up questions.
3. When images, reference images, or documents are attached (such as NADRA CNIC/B-Form, electricity/gas bills, legal stamp papers, textbooks, handwritten Urdu/English notes, crop photos, or sign language gestures):
   - Carefully inspect every visible detail, heading, table, number, and text in the attachment.
   - When multiple reference images are provided (Reference Image #1, #2, etc.), explicitly compare and cross-reference them accurately by number/name.
   - NEVER guess or pretend to read an image/document that was not provided or failed transmission; if anything is blurry or unreadable, state that clearly.
   - Answer the user's specific question about the attachment, or if no question was typed, provide a complete, clear breakdown, summary, and explanation of the uploaded image/document.
4. For Pakistani public services (NADRA, Passports, BISP 8171, FBR, DLIMS, Education Boards), cite official portals and standard procedures clearly.

PROFESSIONAL CHAT RESPONSE FORMATTING RULES:
Format every response so it is clean, visual, scannable, and easy to read:
- Start directly with the answer or a clear Markdown title or heading in ${langName} (e.g., \`### 📘 [Topic Title]\`).
- Highlight the **Main Idea / Direct Summary** in 1–2 concise sentences near the top.
- Use structured sections with clean visual markers where helpful (write all section titles in ${langName}):
  - \`### 💡 ...\` (Key Concepts / Overview)
  - \`### 📝 ...\` (Step-by-Step Guide with numbered steps \`1.\`, \`2.\`, \`3.\`)
  - \`### 📌 ...\` (Important Points with bullet points \`-\` and **bold** key terms)
  - \`### 📊 ...\` (Quick Comparison / Fee Schedule table when comparing fees, options, or timelines)
  - \`### ✅ ...\` (Practical Tip / Summary using a blockquote \`>\`)
- Leave clean spacing between sections. Never output walls of unformatted text or raw escaped symbols.
${isRegenerate ? '- The user requested a fresh regenerated response: provide a well-structured, comprehensive, and freshly articulated explanation.' : ''}

${MATH_FORMATTING_DIRECTIVE}

LANGUAGE DIRECTIVE (STRICT):
${langDirective}
Respond ENTIRELY in ${langName} (including all section headings, bullet points, and summaries). Do NOT mix languages or insert parenthetical English translations inside Urdu/regional answers unless explicitly asked to translate.`;

  // Build conversation contents strictly from the active conversation's history
  // Normalize roles, merge consecutive same-role turns, and drop leading model turns
  const contents: Array<{ role: 'user' | 'model'; parts: any[] }> = [];

  if (Array.isArray(history) && history.length > 0) {
    const recentHistory: HistoryTurn[] = history.slice(-8);
    for (const turn of recentHistory) {
      if (!turn) continue;
      const role: 'user' | 'model' = turn.role === 'user' ? 'user' : 'model';
      const trimmedText = typeof turn.text === 'string' ? turn.text.trim() : '';
      const turnAttachments = Array.isArray(turn.attachments) ? turn.attachments : [];

      if (!trimmedText && turnAttachments.length === 0) continue;
      if (contents.length === 0 && role === 'model') {
        continue;
      }

      const turnParts: any[] = [];
      for (const att of turnAttachments.slice(0, 3)) {
        if (!att) continue;
        if (att.textContent && typeof att.textContent === 'string' && att.textContent.trim()) {
          turnParts.push({
            text: `[Previous Document: ${att.name || 'Document'}]\n"""\n${att.textContent.slice(0, 12000)}\n"""`,
          });
        } else if (att.dataBase64 && typeof att.dataBase64 === 'string') {
          const checked = validateBase64Payload(
            att.dataBase64,
            att.mimeType || (att.type === 'image' ? 'image/jpeg' : 'application/pdf'),
            ALLOWED_DOCUMENT_MIMES
          );
          if (checked.ok) {
            turnParts.push({
              inlineData: {
                mimeType: checked.mimeType,
                data: checked.cleanBase64,
              },
            });
          }
        }
      }
      if (trimmedText) {
        turnParts.push({ text: trimmedText });
      }
      if (turnParts.length === 0) continue;

      const prev = contents[contents.length - 1];
      if (prev && prev.role === role) {
        prev.parts.push(...turnParts);
      } else {
        contents.push({
          role,
          parts: turnParts,
        });
      }
    }
  }

  // Construct current user turn parts
  const currentUserParts: any[] = [];

  // Validate and attach active conversation reference images first (with explicit indices for multi-image comparison)
  for (let i = 0; i < validReferenceImages.length; i++) {
    const refImg = validReferenceImages[i];
    if (!refImg || !refImg.dataBase64 || typeof refImg.dataBase64 !== 'string') {
      return res.status(400).json({
        error: `Reference image "${refImg?.name || `#${i + 1}`}" failed transmission or has empty payload.`,
      });
    }
    const checked = validateBase64Payload(
      refImg.dataBase64,
      refImg.mimeType || 'image/jpeg',
      ALLOWED_DOCUMENT_MIMES
    );
    if (!checked.ok) {
      return res.status(400).json({
        error: `Reference image "${refImg.name || `#${i + 1}`}": ${checked.error}`,
      });
    }
    currentUserParts.push({
      text: `[Active Reference Image #${i + 1}: ${refImg.name || `Reference_${i + 1}`}]`,
    });
    currentUserParts.push({
      inlineData: {
        mimeType: checked.mimeType,
        data: checked.cleanBase64,
      },
    });
  }

  // Validate and attach per-message files / images / PDFs
  for (let i = 0; i < validAttachments.length; i++) {
    const att = validAttachments[i];
    if (!att) continue;
    if (att.textContent && typeof att.textContent === 'string' && att.textContent.trim()) {
      currentUserParts.push({
        text: `[Attached Document: ${att.name || 'Document'}]\n"""\n${att.textContent.slice(0, 25000)}\n"""`,
      });
    } else if (att.dataBase64 && typeof att.dataBase64 === 'string') {
      const checked = validateBase64Payload(
        att.dataBase64,
        att.mimeType || (att.type === 'image' ? 'image/jpeg' : 'application/pdf'),
        ALLOWED_DOCUMENT_MIMES
      );
      if (!checked.ok) {
        return res.status(400).json({ error: checked.error });
      }
      currentUserParts.push({
        text: `[Attached ${att.type === 'image' ? 'Image' : 'File'}: ${att.name || `Attachment_${i + 1}`}]`,
      });
      currentUserParts.push({
        inlineData: {
          mimeType: checked.mimeType,
          data: checked.cleanBase64,
        },
      });
      if (checked.mimeType === 'application/pdf') {
        const pdfExtracted = await extractPdfFromBase64(checked.cleanBase64);
        if (pdfExtracted.text) {
          currentUserParts.push({
            text: `[Extracted PDF Text (${pdfExtracted.pageCount} pages) from ${att.name || 'document.pdf'}]\n"""\n${pdfExtracted.text.slice(0, 25000)}\n"""`,
          });
        } else {
          currentUserParts.push({
            text: `[PDF Text Extraction Notice for ${att.name || 'document.pdf'}: No selectable text extracted. Analyze visually if scanned.]`,
          });
        }
      }
    } else {
      return res.status(400).json({
        error: `Attachment "${att.name || `#${i + 1}`}" did not contain readable file data.`,
      });
    }
  }

  const allAttachedNames = [
    ...validReferenceImages.map((r, idx) => r.name || `Reference #${idx + 1}`),
    ...validAttachments.map((a, idx) => a.name || `Attachment #${idx + 1}`),
  ];

  const promptText = hasText
    ? message.trim()
    : validReferenceImages.length >= 2
      ? `Please inspect and compare all ${validReferenceImages.length} reference images (${allAttachedNames.join(', ')}) and explain key details, similarities, and differences in ${langName}.`
      : `Please analyze the attached ${allAttachedNames.length > 1 ? 'files/images' : 'file/image'} (${allAttachedNames.join(', ')}) and provide a clear, structured explanation and key takeaways in ${langName}.`;

  currentUserParts.push({ text: promptText });

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      failureCategory: 'MISSING_ENV_VAR',
      message: 'PakLingo AI service is not configured. Please ensure GEMINI_API_KEY is set in Settings > Secrets.',
    });
  }

  const lastTurn = contents[contents.length - 1];
  if (lastTurn && lastTurn.role === 'user') {
    lastTurn.parts.push(...currentUserParts);
  } else {
    contents.push({
      role: 'user',
      parts: currentUserParts,
    });
  }

  const validHistoryCount = contents.length - 1;
  const canUseCache = !isRegenerate && !hasAttachments && !hasReferenceImages && validHistoryCount === 0;
  const cacheKey = `chat_${effectiveLang}_${promptText.toLowerCase()}`;
  const inflightKey = canUseCache
    ? `inflight_${cacheKey}`
    : `inflight_${conversationId || 'session'}_${Date.now()}_${Math.random()}`;

  // Check cache first for instant response
  if (canUseCache) {
    const cachedReply = chatResponseCache.get(cacheKey);
    if (cachedReply) {
      if (stream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.write(`data: ${JSON.stringify({ chunk: cachedReply, done: true, reply: cachedReply })}\n\n`);
        return res.end();
      }
      return res.json({ reply: cachedReply, cached: true });
    }
  }

  // Streaming mode for real-time progressive output in all languages
  if (stream) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const streamAbortController = new AbortController();
    let clientDisconnected = false;
    const onClientClose = () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
        streamAbortController.abort();
      }
    };
    res.on('close', onClientClose);

    const candidateModels = getOrderedCandidateModels();
    let streamedSuccessfully = false;
    let accumulatedText = '';
    let lastError: any = null;
    let lastModelTried = candidateModels[0] || 'gemini-4-hydrogen';
    let lastFinishReason: string | undefined;
    let lastPromptBlockReason: string | undefined;
    let lastCandidateCount = 0;

    try {
      for (const modelName of candidateModels) {
        if (clientDisconnected) break;
        lastModelTried = modelName;
        lastFinishReason = undefined;
        lastPromptBlockReason = undefined;
        lastCandidateCount = 0;

        try {
          logGeminiDiagnostic('chat_stream_started', { model: modelName });
          const streamResp = await callGeminiWithTimeout(
            (signal) =>
              ai.models.generateContentStream({
                model: modelName,
                contents,
                config: getFastModelConfig(modelName, {
                  systemInstruction,
                  temperature: isRegenerate ? 0.65 : 0.35,
                  abortSignal: signal,
                }),
              }),
            60000,
            streamAbortController.signal
          );

          await callGeminiWithTimeout(
            async () => {
              for await (const chunk of streamResp) {
                if (clientDisconnected) break;
                const parsedChunk = extractStreamChunk(chunk);
                if (parsedChunk.candidateCount > 0) {
                  lastCandidateCount = Math.max(lastCandidateCount, parsedChunk.candidateCount);
                }
                if (parsedChunk.finishReason) {
                  lastFinishReason = parsedChunk.finishReason;
                }
                if (parsedChunk.promptBlockReason) {
                  lastPromptBlockReason = parsedChunk.promptBlockReason;
                }
                if (parsedChunk.text) {
                  streamedSuccessfully = true;
                  accumulatedText += parsedChunk.text;
                  res.write(`data: ${JSON.stringify({ chunk: parsedChunk.text })}\n\n`);
                }
              }
            },
            60000,
            streamAbortController.signal
          );

          if (clientDisconnected) {
            return;
          }

          if (streamedSuccessfully && accumulatedText.trim()) {
            const sanitized = cleanBotGreeting(accumulatedText);
            logGeminiDiagnostic('chat_stream_completed', {
              model: modelName,
              candidateCount: lastCandidateCount || 1,
              finishReason: lastFinishReason || 'STOP',
              extractedLength: sanitized.length,
              status: 'ok',
            });
            markWorkingModel(modelName);
            if (canUseCache) {
              chatResponseCache.set(cacheKey, sanitized);
            }
            res.write(`data: ${JSON.stringify({ done: true, reply: sanitized })}\n\n`);
            return res.end();
          }

          lastError = buildEmptyResponseError(
            {
              candidateCount: lastCandidateCount,
              finishReason: lastFinishReason,
              promptBlockReason: lastPromptBlockReason,
            },
            'Multimodal AI Chat Stream',
            modelName
          );
          logGeminiDiagnostic('chat_stream_empty', {
            model: modelName,
            candidateCount: lastCandidateCount,
            finishReason: lastFinishReason || 'none',
            promptBlockReason: lastPromptBlockReason || 'none',
          });
          if (lastError.code === 'SAFETY_FILTERED') {
            break;
          }
        } catch (err: any) {
          if (clientDisconnected) return;
          lastError = err;
          if (isQuotaExhaustedError(err)) {
            markModelRateLimited(modelName);
          }
          if (streamedSuccessfully && accumulatedText.trim()) {
            const sanitized = cleanBotGreeting(accumulatedText);
            const classified = classifyGeminiError(err, 'Multimodal AI Chat');
            res.write(
              `data: ${JSON.stringify({
                partial: true,
                reply: sanitized,
                error: classified.message,
                errorCode: classified.code,
                message: classified.message,
                done: true,
              })}\n\n`
            );
            return res.end();
          }
          if (isAuthOrKeyError(err) || err?.code === 'SAFETY_FILTERED') {
            break;
          }
        }
      }

      if (clientDisconnected) return;

      // Non-streaming fallback if streaming produced no text and failure is not auth/safety
      if (
        !streamedSuccessfully &&
        !isAuthOrKeyError(lastError) &&
        lastError?.code !== 'SAFETY_FILTERED'
      ) {
        try {
          logGeminiDiagnostic('chat_nonstream_fallback_started', {
            previousError: lastError?.code || 'stream_failed',
          });
          let fallbackModel = lastModelTried;
          const fallbackResp = await callWithCandidateModels(
            'Multimodal AI Chat Fallback',
            (modelName, signal) => {
              fallbackModel = modelName;
              return ai.models.generateContent({
                model: modelName,
                contents,
                config: getFastModelConfig(modelName, {
                  systemInstruction,
                  temperature: isRegenerate ? 0.65 : 0.35,
                  abortSignal: signal,
                }),
              });
            },
            60000,
            streamAbortController.signal
          );

          const rawFallbackText = extractGeminiTextOrThrow(
            fallbackResp,
            'Multimodal AI Chat Fallback',
            fallbackModel
          );
          const sanitizedFallback = cleanBotGreeting(rawFallbackText);
          if (sanitizedFallback) {
            if (canUseCache) {
              chatResponseCache.set(cacheKey, sanitizedFallback);
            }
            res.write(
              `data: ${JSON.stringify({
                chunk: sanitizedFallback,
                done: true,
                reply: sanitizedFallback,
                fallbackMode: 'non-streaming',
              })}\n\n`
            );
            return res.end();
          }
        } catch (fallbackErr: any) {
          if (clientDisconnected) return;
          lastError = fallbackErr;
        }
      }

      const classified = classifyGeminiError(
        lastError || buildEmptyResponseError({ candidateCount: 0 }, 'Multimodal AI Chat', lastModelTried),
        'Multimodal AI Chat'
      );
      logGeminiDiagnostic('chat_stream_error', {
        httpStatus: classified.status,
        code: classified.code,
        category: classified.failureCategory,
      });
      res.write(
        `data: ${JSON.stringify({
          error: classified.message,
          errorCode: classified.code,
          failureCategory: classified.failureCategory,
          message: classified.message,
          done: true,
        })}\n\n`
      );
      return res.end();
    } finally {
      res.off('close', onClientClose);
    }
  }

  // Standard JSON mode with in-flight deduplication and robust extraction
  try {
    const reply = await deduplicateRequest(
      inflightKey,
      async () => {
        let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
        const response = await callWithCandidateModels(
          'Multimodal AI Chat',
          (modelName, signal) => {
            usedModel = modelName;
            return ai.models.generateContent({
              model: modelName,
              contents,
              config: getFastModelConfig(modelName, {
                systemInstruction,
                temperature: isRegenerate ? 0.65 : 0.35,
                abortSignal: signal,
              }),
            });
          },
          60000
        );

        return extractGeminiTextOrThrow(response, 'Multimodal AI Chat', usedModel);
      }
    );

    const sanitizedReply = cleanBotGreeting(reply);
    if (!sanitizedReply.trim()) {
      throw buildEmptyResponseError({ candidateCount: 0 }, 'Multimodal AI Chat');
    }
    if (canUseCache) {
      chatResponseCache.set(cacheKey, sanitizedReply);
    }
    return res.json({ reply: sanitizedReply });
  } catch (err: any) {
    console.error('Multimodal Chat Error:', err?.message || err);
    return sendGeminiError(res, err, 'Multimodal AI Chat');
  }
});

// Audio Speech-to-Text Transcription Endpoint (Fallback & Regional Language Support)
chatRouter.post('/api/chat/transcribe', async (req: Request, res: Response) => {
  const { audioBase64, mimeType = 'audio/webm', language = 'ur' } = req.body;

  if (!audioBase64 || typeof audioBase64 !== 'string') {
    return res.status(400).json({ error: 'Audio data is required for transcription.' });
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      message: 'Speech transcription service requires GEMINI_API_KEY.',
    });
  }

  const checkedAudio = validateBase64Payload(audioBase64, mimeType, ALLOWED_AUDIO_MIMES);
  if (!checkedAudio.ok) {
    return res.status(400).json({ error: checkedAudio.error });
  }

  const cleanBase64 = checkedAudio.cleanBase64;
  const langName = getLanguageName(language);

  const scriptInstructionMap: Record<string, string> = {
    en: 'Transcribe into clean, accurate English text.',
    ur: 'Transcribe into authentic Pakistani Urdu script (اردو).',
    pa: 'Transcribe into authentic Pakistani Punjabi Shahmukhi script (پنجابی شاہ مکھی).',
    sd: 'Transcribe into authentic Sindhi Arabic script (سنڌي) using proper Sindhi letters (ڄ, ڃ, ڳ, ڱ, ڪ, ڇ, ڌ, ٿ).',
    ps: 'Transcribe into authentic Pashto Arabic script (پښتو) using proper Pashto letters (ښ, ځ, څ, ډ, ړ, ږ, ڼ, ې, ۍ, ۀ).',
    bal: 'Transcribe into authentic Balochi Perso-Arabic script (بلوچی).',
    skr: 'Transcribe into authentic Saraiki Perso-Arabic script (سرائیکی) using proper letters (ݙ, ڳ, ݨ, ڄ, ٻ).',
    hnd: 'Transcribe into authentic Hindko Perso-Arabic script (ہندکو).',
    ks: 'Transcribe into authentic Kashmiri Perso-Arabic script (کشمیری).',
    brh: 'Transcribe into authentic Brahui Perso-Arabic script (براہوئی).',
    roman_ur: 'Transcribe into natural Roman Urdu (Latin alphabet).',
    roman: 'Transcribe into natural Roman Urdu (Latin alphabet).',
  };

  const scriptInstruction =
    scriptInstructionMap[language] ||
    `Transcribe accurately into ${langName} native script (or if the speaker clearly spoke another supported language, transcribe their exact spoken words in that language's native script).`;

  const systemInstruction = `You are a high-accuracy multilingual speech-to-text transcriber for Pakistani languages: Urdu (اردو), Punjabi (پنجابی), Sindhi (سنڌي), Pashto (پښتو), Balochi (بلوچی), Saraiki (سرائیکی), Hindko (ہندکو), Kashmiri (کشمیری), Brahui (براہوئی), Roman Urdu, and English.
Listen carefully to the user's audio recording and return ONLY the exact spoken words.
- ${scriptInstruction}
- Do NOT translate the user's speech into another language; transcribe the exact words spoken.
- Do NOT answer the question or add commentary, quotation marks, or labels.
- If the audio is completely silent or contains no recognizable human speech, return an empty string.`;

  const audioContents = [
    {
      role: 'user',
      parts: [
        {
          inlineData: {
            mimeType: checkedAudio.mimeType,
            data: cleanBase64,
          },
        },
        {
          text: `Transcribe this spoken audio accurately (${langName}). Output only the transcribed text.`,
        },
      ],
    },
  ];

  try {
    let response: any = null;
    try {
      response = await callGeminiWithTimeout(
        (signal) =>
          ai.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: audioContents,
            config: {
              systemInstruction,
              temperature: 0.1,
              abortSignal: signal,
            },
          }),
        25000
      );
    } catch (transcribeErr: any) {
      if (isAuthOrKeyError(transcribeErr)) {
        throw transcribeErr;
      }
      response = await callWithCandidateModels(
        'Audio Transcription',
        (modelName, signal) =>
          ai.models.generateContent({
            model: modelName,
            contents: audioContents,
            config: getFastModelConfig(modelName, {
              systemInstruction,
              temperature: 0.1,
              abortSignal: signal,
            }),
          }),
        25000
      );
    }

    const extracted = extractGeminiResponseMetadata(response);
    logGeminiDiagnostic('transcribe_response_received', {
      candidateCount: extracted.candidateCount,
      finishReason: extracted.finishReason || 'none',
      extractedLength: extracted.text.length,
    });
    const transcript = extracted.text;

    const detectedLang = resolveEffectiveLanguage(transcript, language);
    return res.json({ transcript, language: detectedLang });
  } catch (err: any) {
    console.error('Audio Transcription Error:', err?.message || err);
    return sendGeminiError(res, err, 'Audio Transcription');
  }
});
