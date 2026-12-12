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
  safeParseJsonResponse,
  getFastModelConfig,
  extractStreamChunk,
  extractGeminiTextOrThrow,
  buildEmptyResponseError,
  logGeminiDiagnostic,
  ServerLRUCache,
  deduplicateRequest,
} from '../geminiService.js';
import { getGlobalLanguageDirective, getLanguageName } from '../languageDirectives.js';
import { requireAuth, requireRole, AuthenticatedRequest } from '../firebaseAuth.js';
import { ALLOWED_DOCUMENT_MIMES, validateBase64Payload } from '../utils/fileValidation.js';
import { extractPdfFromBase64 } from '../utils/pdfExtractor.js';

export const teacherRouter = Router();

const teacherTextCache = new ServerLRUCache<string>(300, 30 * 60 * 1000);
const teacherJsonCache = new ServerLRUCache<any>(200, 30 * 60 * 1000);

interface TeacherAttachment {
  name?: string;
  type?: string;
  mimeType?: string;
  dataBase64?: string;
  textContent?: string;
}

async function buildTeacherPromptContents(
  promptText: string,
  rawAttachments: unknown
): Promise<{ ok: true; contents: any; hasAttachments: boolean } | { ok: false; error: string }> {
  const list: TeacherAttachment[] = Array.isArray(rawAttachments) ? rawAttachments.slice(0, 4) : [];
  if (list.length === 0) {
    return { ok: true, contents: promptText, hasAttachments: false };
  }

  const parts: any[] = [];
  for (const att of list) {
    if (!att) continue;
    if (att.textContent && typeof att.textContent === 'string' && att.textContent.trim()) {
      parts.push({
        text: `[Attached Worksheet / Study Material: ${att.name || 'Document'}]\n"""\n${att.textContent.slice(0, 25000)}\n"""`,
      });
    } else if (att.dataBase64 && typeof att.dataBase64 === 'string') {
      const checked = validateBase64Payload(
        att.dataBase64,
        att.mimeType || (att.type === 'image' ? 'image/jpeg' : 'application/pdf'),
        ALLOWED_DOCUMENT_MIMES
      );
      if (!checked.ok) {
        return { ok: false, error: checked.error };
      }
      parts.push({
        inlineData: {
          mimeType: checked.mimeType,
          data: checked.cleanBase64,
        },
      });
      if (checked.mimeType === 'application/pdf') {
        const pdfExtracted = await extractPdfFromBase64(checked.cleanBase64);
        if (pdfExtracted.text) {
          parts.push({
            text: `[Extracted PDF Text (${pdfExtracted.pageCount} pages) from ${att.name || 'worksheet.pdf'}]\n"""\n${pdfExtracted.text.slice(0, 25000)}\n"""`,
          });
        }
      }
    }
  }

  if (parts.length === 0) {
    return { ok: true, contents: promptText, hasAttachments: false };
  }

  parts.push({ text: promptText });
  return { ok: true, contents: [{ role: 'user', parts }], hasAttachments: true };
}

// Helper for Educational Language Prompting
export function getEducationLanguageInstruction(lang?: string): string {
  const baseDirective = getGlobalLanguageDirective(lang || 'ur');
  const langName = getLanguageName(lang || 'ur');
  return `${baseDirective}
ADDITIONAL EDUCATIONAL INSTRUCTION:
Deliver the entire educational response, headings, definitions, examples, and exam tips strictly in ${langName}. Do NOT mix English and Urdu together or add parenthetical English terms inside non-English text (keep only standard KaTeX formulas, SI unit symbols, chemical symbols, or programming code where appropriate).

MATHEMATICAL AND SCIENTIFIC FORMULA DIRECTIVE:
All mathematical formulas, equations, fractions, square roots, powers, and chemical equations MUST be properly formatted with LaTeX math delimiters so they render via KaTeX:
- Inline math: $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$ or $a^2 + b^2 = c^2$
- Display math: $$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$
- Chemical equations: $6\\mathrm{CO}_2 + 6\\mathrm{H}_2\\mathrm{O} \\longrightarrow \\mathrm{C}_6\\mathrm{H}_{12}\\mathrm{O}_6 + 6\\mathrm{O}_2$
- Never leave raw un-delimited LaTeX or raw backslash formulas without $ delimiters.`;
}

// Subject Visual Meta and Domain Boundaries for Teacher
export function getSubjectVisual(subject: string): { icon: string; name: string; domainHint: string; isCS: boolean } {
  const s = (subject || '').toLowerCase();
  if (s.includes('computer') || s.includes('cs') || s.includes('programming') || s.includes('software') || s.includes('it')) {
    return {
      icon: '💻',
      name: 'Computer Science',
      domainHint: 'computing, programming, algorithms, OOP, data structures, computer hardware, operating systems, networking',
      isCS: true,
    };
  }
  if (s.includes('math')) {
    return {
      icon: '🔢',
      name: 'Mathematics',
      domainHint: 'mathematics, algebra, geometry, trigonometry, arithmetic, calculus, equations, matrices, statistics',
      isCS: false,
    };
  }
  if (s.includes('physic')) {
    return {
      icon: '⚛️',
      name: 'Physics',
      domainHint: 'physics, mechanics, motion, forces, energy, thermodynamics, optics, electricity, electromagnetism',
      isCS: false,
    };
  }
  if (s.includes('chem')) {
    return {
      icon: '🧪',
      name: 'Chemistry',
      domainHint: 'chemistry, periodic table, chemical bonds, reactions, organic, inorganic, states of matter, stoichiometry',
      isCS: false,
    };
  }
  if (s.includes('bio')) {
    return {
      icon: '🧬',
      name: 'Biology',
      domainHint: 'biology, cells, genetics, ecology, botany, zoology, physiology, human organ systems, enzymes',
      isCS: false,
    };
  }
  if (s.includes('english')) {
    return {
      icon: '📖',
      name: 'English Grammar',
      domainHint: 'English grammar, vocabulary, tenses, active/passive voice, direct/indirect speech, essay writing, comprehension',
      isCS: false,
    };
  }
  if (s.includes('urdu')) {
    return {
      icon: '🖋️',
      name: 'Urdu Adab',
      domainHint: 'Urdu grammar, qawaid, adab, nazm, ghazal, khulasa, mazmoon, tashbih, istehara',
      isCS: false,
    };
  }
  if (s.includes('pak') || s.includes('pakistan')) {
    return {
      icon: '🏛️',
      name: 'Pakistan Studies',
      domainHint: 'history of Pakistan, 1940 resolution, 1973 constitution, geography, natural resources, agriculture',
      isCS: false,
    };
  }
  if (s.includes('islami') || s.includes('islamic')) {
    return {
      icon: '🌙',
      name: 'Islamic Studies',
      domainHint: 'Pillars of Islam, Quran, Sunnah, Hadith, Islamic history, ethics, rights in Islam',
      isCS: false,
    };
  }
  return {
    icon: '🔬',
    name: subject || 'General Science',
    domainHint: 'foundational scientific concepts, syllabus definitions, everyday science',
    isCS: false,
  };
}

const MATH_AND_SCIENCE_FORMATTING_RULE = `
4. MATHEMATICAL & SCIENTIFIC FORMULA FORMATTING:
   - Format ALL mathematical formulas, fractions, powers, roots, and chemical equations using standard KaTeX markdown syntax.
   - Use inline math $formula$ within sentences, e.g. $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$, $a^2 + b^2 = c^2$, $\\mathrm{H_2O}$.
   - Use block math $$ formula $$ on separate lines for main formulas, steps, derivations, and chemical equations.
   - NEVER output raw un-bracketed LaTeX commands like \\frac or \\sqrt without enclosing in $ or $$.
   - Never display raw dollar signs for currency; write 'Rs.' or 'PKR'.`;

// Helper to stream or return JSON for text-based teacher endpoints
async function handleTeacherTextGeneration(
  req: Request,
  res: Response,
  options: {
    actionName: string;
    cacheKey: string | null;
    systemInstruction: string;
    prompt: any;
    responseField: string;
    stream?: boolean;
  }
) {
  const { actionName, cacheKey, systemInstruction, prompt, responseField, stream = false } = options;

  const cached = cacheKey ? teacherTextCache.get(cacheKey) : null;
  if (cached) {
    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.write(
        `data: ${JSON.stringify({
          chunk: cached,
          done: true,
          [responseField]: cached,
          answer: cached,
          explanation: cached,
        })}\n\n`
      );
      return res.end();
    }
    return res.json({
      [responseField]: cached,
      answer: cached,
      explanation: cached,
      solution: cached,
      cached: true,
    });
  }

  const topic = req.body?.topic || req.body?.question || req.body?.query || req.body?.problem || req.body?.text;
  void topic;

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured on the server. Please set GEMINI_API_KEY in Settings > Secrets.',
    });
  }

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
          logGeminiDiagnostic('teacher_stream_started', { action: actionName, model: modelName });
          const streamResp = await callGeminiWithTimeout(
            (signal) =>
              ai.models.generateContentStream({
                model: modelName,
                contents: prompt,
                config: getFastModelConfig(modelName, {
                  systemInstruction,
                  temperature: 0.35,
                  abortSignal: signal,
                }),
              }),
            35000,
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
            35000,
            streamAbortController.signal
          );

          if (clientDisconnected) return;

          if (streamedSuccessfully && accumulatedText.trim()) {
            logGeminiDiagnostic('teacher_stream_completed', {
              action: actionName,
              model: modelName,
              candidateCount: lastCandidateCount || 1,
              finishReason: lastFinishReason || 'STOP',
              extractedLength: accumulatedText.length,
              status: 'ok',
            });
            markWorkingModel(modelName);
            if (cacheKey) {
              teacherTextCache.set(cacheKey, accumulatedText);
            }
            res.write(
              `data: ${JSON.stringify({
                done: true,
                [responseField]: accumulatedText,
                answer: accumulatedText,
                explanation: accumulatedText,
              })}\n\n`
            );
            return res.end();
          }

          lastError = buildEmptyResponseError(
            {
              candidateCount: lastCandidateCount,
              finishReason: lastFinishReason,
              promptBlockReason: lastPromptBlockReason,
            },
            actionName,
            modelName
          );
          logGeminiDiagnostic('teacher_stream_empty', {
            action: actionName,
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
            const classified = classifyGeminiError(err, actionName);
            res.write(
              `data: ${JSON.stringify({
                partial: true,
                done: true,
                [responseField]: accumulatedText,
                answer: accumulatedText,
                explanation: accumulatedText,
                error: classified.message,
                errorCode: classified.code,
                message: classified.message,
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
          logGeminiDiagnostic('teacher_nonstream_fallback_started', {
            action: actionName,
            previousError: lastError?.code || 'stream_failed',
          });
          let fallbackModel = lastModelTried;
          const fallbackResp = await callWithCandidateModels(
            `${actionName} Fallback`,
            (modelName, signal) => {
              fallbackModel = modelName;
              return ai.models.generateContent({
                model: modelName,
                contents: prompt,
                config: getFastModelConfig(modelName, {
                  systemInstruction,
                  temperature: 0.35,
                  abortSignal: signal,
                }),
              });
            },
            35000,
            streamAbortController.signal
          );
          const fallbackText = extractGeminiTextOrThrow(
            fallbackResp,
            `${actionName} Fallback`,
            fallbackModel
          );
          if (cacheKey) {
            teacherTextCache.set(cacheKey, fallbackText);
          }
          res.write(
            `data: ${JSON.stringify({
              chunk: fallbackText,
              done: true,
              [responseField]: fallbackText,
              answer: fallbackText,
              explanation: fallbackText,
              fallbackMode: 'non-streaming',
            })}\n\n`
          );
          return res.end();
        } catch (fallbackErr: any) {
          if (clientDisconnected) return;
          lastError = fallbackErr;
        }
      }

      const classified = classifyGeminiError(
        lastError || buildEmptyResponseError({ candidateCount: 0 }, actionName, lastModelTried),
        actionName
      );
      logGeminiDiagnostic('teacher_stream_error', {
        action: actionName,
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

  try {
    const dedupeKey = cacheKey
      ? `inflight_${cacheKey}`
      : `inflight_teacher_${Date.now()}_${Math.random()}`;
    const generatedText = await deduplicateRequest(dedupeKey, async () => {
      let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
      const response = await callWithCandidateModels(
        actionName,
        (modelName, signal) => {
          usedModel = modelName;
          return ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: getFastModelConfig(modelName, {
              systemInstruction,
              temperature: 0.35,
              abortSignal: signal,
            }),
          });
        },
        25000
      );
      return extractGeminiTextOrThrow(response, actionName, usedModel);
    });

    if (cacheKey) {
      teacherTextCache.set(cacheKey, generatedText);
    }
    return res.json({
      [responseField]: generatedText,
      answer: generatedText,
      explanation: generatedText,
      solution: generatedText,
    });
  } catch (err: any) {
    console.error(`${actionName} error:`, err?.message || err);
    return sendGeminiError(res, err, actionName);
  }
}

// 1. AI Teacher: Ask Teacher / Interactive Lesson (any educational question, topic, or worksheet upload)
teacherRouter.post('/api/teacher/ask', async (req: Request, res: Response) => {
  const rawQuestion = req.body.question || req.body.query || req.body.topic || '';
  const question = typeof rawQuestion === 'string' ? rawQuestion.trim() : '';
  const subject = req.body.subject || 'General Science';
  const grade = req.body.grade || req.body.gradeLevel || req.body.targetClass || 'Matric (Class 9-10)';
  const difficulty = req.body.difficulty || 'Intermediate';
  const language = req.body.language || 'ur';
  const stream = Boolean(req.body.stream);
  const rawAttachments = req.body.attachments;
  const hasRawAttachments = Array.isArray(rawAttachments) && rawAttachments.length > 0;

  if (!question && !hasRawAttachments) {
    return res.status(400).json({ error: 'Question, topic, or worksheet attachment is required.' });
  }

  const visualInfo = getSubjectVisual(subject);
  const langName = getLanguageName(language);

  const systemInstruction = `You are the PakLingo AI Teacher, an elite academic educator for Pakistani students following FBISE and Provincial Board syllabi (Punjab, Sindh, KPK, Balochistan).

CRITICAL CONSTRAINTS:
1. STRICT SUBJECT & LEVEL FOCUS:
   - You are teaching: "${subject}" at Academic Level: "${grade}", Difficulty: "${difficulty}".
   - Keep examples, definitions, depth, and explanations focused on "${subject}" and calibrated for ${difficulty} learners.
   - If the student uploaded a worksheet image or PDF notes, carefully read every question, diagram, equation, or passage inside the uploaded file and teach/solve it clearly.

2. STRUCTURED VISUAL LESSON LAYOUT:
   Format the lesson to be clear, visual, well-organized, and easy to read and listen to using structured Markdown section headings written ENTIRELY in ${langName}.
   Include these 5 logical sections (translate every heading into ${langName}):
   - Concept Overview
   - Simple Explanation
   - Step-by-Step Breakdown
   - Real-Life Pakistani Example (${visualInfo.icon})
   - Key Takeaways & Exam Tips (3 to 4 concise bullet points)
   ${visualInfo.isCS ? '- For programming topics, include a clean fenced code block with brief line explanations.' : ''}

3. CLEAN FORMATTING:
   - Use standard Markdown headings (\`###\`), bold key terms (\`**term**\`), and clean bullet/numbered lists.
${MATH_AND_SCIENCE_FORMATTING_RULE}
${getEducationLanguageInstruction(language)}`;

  const promptText = `SUBJECT: ${subject}
ACADEMIC LEVEL: ${grade}
DIFFICULTY: ${difficulty}
TOPIC / QUESTION: "${question || 'Analyze and solve the attached worksheet or study document step-by-step.'}"

Teach this lesson clearly strictly in ${langName}.`;

  const built = await buildTeacherPromptContents(promptText, rawAttachments);
  if ('error' in built) {
    return res.status(400).json({ error: built.error });
  }

  const cacheKey = built.hasAttachments
    ? null
    : `teacher_ask_${language}_${subject}_${grade}_${difficulty}_${question.toLowerCase()}`;

  return handleTeacherTextGeneration(req, res, {
    actionName: 'Teacher Ask Question',
    cacheKey,
    systemInstruction,
    prompt: built.contents,
    responseField: 'answer',
    stream,
  });
});

// 2. AI Teacher: Topic explanation endpoint
teacherRouter.post('/api/teacher/explain', async (req: Request, res: Response) => {
  const rawTopic = req.body.topic || req.body.question || req.body.query || '';
  const topic = typeof rawTopic === 'string' ? rawTopic.trim() : '';
  const subject = req.body.subject || 'General Science';
  const grade = req.body.grade || req.body.gradeLevel || 'Matric (Class 9-10)';
  const difficulty = req.body.difficulty || 'Intermediate';
  const language = req.body.language || 'ur';
  const stream = Boolean(req.body.stream);
  const rawAttachments = req.body.attachments;
  const hasRawAttachments = Array.isArray(rawAttachments) && rawAttachments.length > 0;

  if (!topic && !hasRawAttachments) {
    return res.status(400).json({ error: 'Topic or attachment is required.' });
  }

  const langName = getLanguageName(language);
  const systemInstruction = `You are the PakLingo AI Teacher for Pakistani students.
Explain the requested topic (or attached worksheet/notes) in an encouraging, clear, and pedagogically structured manner tailored to Pakistani curriculum standards.
Write ALL section headings strictly in ${langName}: Fundamental Concept, Real-Life Example, Key Rules/Formulas & Steps, Common Exam Mistakes to Avoid, and Quick Revision Checklist.

${MATH_AND_SCIENCE_FORMATTING_RULE}
${getEducationLanguageInstruction(language)}`;

  const promptText = `Subject: ${subject}\nGrade Level: ${grade}\nDifficulty: ${difficulty}\nTopic: ${topic || 'Explain all concepts in the attached study material.'}`;
  const built = await buildTeacherPromptContents(promptText, rawAttachments);
  if ('error' in built) {
    return res.status(400).json({ error: built.error });
  }

  const cacheKey = built.hasAttachments
    ? null
    : `teacher_explain_${language}_${subject}_${grade}_${difficulty}_${topic.toLowerCase()}`;

  return handleTeacherTextGeneration(req, res, {
    actionName: 'Teacher Explanation',
    cacheKey,
    systemInstruction,
    prompt: built.contents,
    responseField: 'explanation',
    stream,
  });
});

// 3. AI Teacher: Summarize text / Chapter Notes
teacherRouter.post('/api/teacher/summarize', async (req: Request, res: Response) => {
  const rawText = req.body.text || req.body.topic || req.body.query || '';
  const text = typeof rawText === 'string' ? rawText.trim() : '';
  const subject = req.body.subject || 'General Science';
  const grade = req.body.grade || req.body.gradeLevel || 'Matric';
  const language = req.body.targetLanguage || req.body.language || 'ur';
  const stream = Boolean(req.body.stream);
  const rawAttachments = req.body.attachments;
  const hasRawAttachments = Array.isArray(rawAttachments) && rawAttachments.length > 0;

  if (!text && !hasRawAttachments) {
    return res.status(400).json({ error: 'Text, topic, or document attachment to summarize is required.' });
  }

  const systemInstruction = `You are the PakLingo Study Notes Summarizer.
Summarize the provided educational topic, text, or uploaded document into clear, high-yield study notes and bullet points.
Highlight core definitions, key facts, essential formulas, and exam takeaways.
${getEducationLanguageInstruction(language)}`;

  const promptText = `Subject: ${subject}\nGrade Level: ${grade}\n\nTopic / Text to Summarize:\n"""\n${text || 'Summarize the attached study notes / document.'}\n"""\n\nProvide structured study notes and summary points.`;
  const built = await buildTeacherPromptContents(promptText, rawAttachments);
  if ('error' in built) {
    return res.status(400).json({ error: built.error });
  }

  const cacheKey = built.hasAttachments
    ? null
    : `teacher_sum_${language}_${subject}_${grade}_${text.slice(0, 200).toLowerCase()}`;

  return handleTeacherTextGeneration(req, res, {
    actionName: 'Teacher Summarize',
    cacheKey,
    systemInstruction,
    prompt: built.contents,
    responseField: 'summary',
    stream,
  });
});

// 4. AI Teacher: Generate Quiz
teacherRouter.post('/api/teacher/quiz', async (req: Request, res: Response) => {
  const {
    subject = 'General Science',
    grade = 'Matric (Class 9-10)',
    gradeLevel,
    difficulty = 'Intermediate',
    topic,
    query,
    numQuestions = 4,
    language = 'ur',
  } = req.body;
  const effectiveGrade = gradeLevel || grade;
  const rawTopic = topic || query || subject;
  const effectiveTopic = typeof rawTopic === 'string' && rawTopic.trim() ? rawTopic.trim() : subject;

  const ai = getGemini();
  const count = Math.min(Math.max(parseInt(String(numQuestions), 10) || 4, 1), 8);
  const cacheKey = `teacher_quiz_${language}_${subject}_${effectiveGrade}_${difficulty}_${count}_${effectiveTopic.toLowerCase()}`;

  const cached = teacherJsonCache.get(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  if (!ai) {
    return res.status(503).json({ error: 'AI_UNAVAILABLE', message: 'Gemini API not configured.' });
  }

  const systemInstruction = `You are an expert examiner for Pakistani education boards (FBISE, Punjab, Sindh, KPK, Balochistan) specializing in ${subject}.
Generate an interactive multiple-choice practice quiz of ${count} question(s) on "${effectiveTopic}" for ${effectiveGrade}.
Each question MUST have 4 distinct options and a correctIndex (0, 1, 2, or 3), plus a brief explanation.
Output strictly valid JSON with this schema:
{
  "quizzes": [
    {
      "id": "q1",
      "question": "Question text...",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "Brief explanation..."
    }
  ]
}
${getEducationLanguageInstruction(language)}`;

  const prompt = `SUBJECT: ${subject}
ACADEMIC LEVEL: ${effectiveGrade}
DIFFICULTY: ${difficulty}
TOPIC: "${effectiveTopic}"
NUMBER OF QUESTIONS: ${count}
LANGUAGE: ${getLanguageName(language)}

Generate ${count} multiple-choice question(s) at ${difficulty} level in ${getLanguageName(language)}.`;

  try {
    const payload = await deduplicateRequest(`inflight_${cacheKey}`, async () => {
      let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
      const response = await callWithCandidateModels(
        'Teacher Generate Quiz',
        (modelName, signal) => {
          usedModel = modelName;
          return ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: getFastModelConfig(modelName, {
              systemInstruction,
              responseMimeType: 'application/json',
              temperature: 0.3,
              abortSignal: signal,
            }),
          });
        },
        20000
      );

      const parsed = safeParseJsonResponse<any>(response, 'Teacher Quiz Generation', usedModel);

      if (parsed && Array.isArray(parsed.quizzes) && parsed.quizzes.length > 0) {
        const first = parsed.quizzes[0];
        return {
          quizzes: parsed.quizzes,
          questions: parsed.quizzes,
          question: first.question,
          options: first.options,
          correctIndex: first.correctIndex ?? 0,
          explanation: first.explanation || '',
        };
      }
      throw new Error('Invalid quiz JSON structure');
    });

    teacherJsonCache.set(cacheKey, payload);
    return res.json(payload);
  } catch (err: any) {
    console.error('Teacher Quiz AI failed:', err?.message || err);
    return sendGeminiError(res, err, 'Teacher Quiz Generation');
  }
});

// 5. AI Teacher: Flashcards Generator
teacherRouter.post('/api/teacher/flashcards', async (req: Request, res: Response) => {
  const {
    topic,
    query,
    sourceText,
    subject = 'General Science',
    grade = 'Matric (Class 9-10)',
    gradeLevel,
    difficulty = 'Intermediate',
    numCards = 5,
    count: rawCount,
    language = 'ur',
  } = req.body;
  const effectiveGrade = gradeLevel || grade;
  const rawTopic = topic || query || subject;
  const effectiveTopic = typeof rawTopic === 'string' && rawTopic.trim() ? rawTopic.trim() : subject;

  const requestedCount = rawCount || numCards;
  const count = Math.min(Math.max(parseInt(String(requestedCount), 10) || 5, 3), 8);
  const cacheKey = `teacher_cards_${language}_${subject}_${effectiveGrade}_${difficulty}_${count}_${effectiveTopic.toLowerCase()}`;

  const cached = teacherJsonCache.get(cacheKey);
  if (cached) {
    return res.json(cached);
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({ error: 'AI_UNAVAILABLE', message: 'Gemini API not configured.' });
  }

  const systemInstruction = `You are the PakLingo Flashcard Maker for Pakistani students specializing in ${subject}.
Generate ${count} high-yield revision flashcards on "${effectiveTopic}" for ${effectiveGrade}.
Each flashcard has:
- front: Key term, formula, or question in ${getLanguageName(language)}
- back: Concise, clear definition, formula, or answer in ${getLanguageName(language)}
- notes: Short exam tip or practical example in ${getLanguageName(language)}
- category: "${subject}"
Output strictly valid JSON:
{
  "flashcards": [
    {
      "front": "Front question/term",
      "back": "Back answer/definition",
      "notes": "Short note or tip",
      "category": "${subject}"
    }
  ]
}
${getEducationLanguageInstruction(language)}`;

  const prompt = `SUBJECT: ${subject}
ACADEMIC LEVEL: ${effectiveGrade}
DIFFICULTY: ${difficulty}
TOPIC: "${effectiveTopic}"
${sourceText ? `Provided Text:\n"""\n${sourceText}\n"""\n` : ''}Number of Flashcards: ${count}`;

  try {
    const payload = await deduplicateRequest(`inflight_${cacheKey}`, async () => {
      let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
      const response = await callWithCandidateModels(
        'Teacher Generate Flashcards',
        (modelName, signal) => {
          usedModel = modelName;
          return ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: getFastModelConfig(modelName, {
              systemInstruction,
              responseMimeType: 'application/json',
              temperature: 0.3,
              abortSignal: signal,
            }),
          });
        },
        20000
      );

      const parsed = safeParseJsonResponse<any>(response, 'Teacher Flashcards Generation', usedModel);

      if (parsed && Array.isArray(parsed.flashcards) && parsed.flashcards.length > 0) {
        return { flashcards: parsed.flashcards };
      }
      throw new Error('Invalid flashcards JSON');
    });

    teacherJsonCache.set(cacheKey, payload);
    return res.json(payload);
  } catch (err: any) {
    console.error('Teacher Flashcards AI failed:', err?.message || err);
    return sendGeminiError(res, err, 'Teacher Flashcards Generation');
  }
});

// 6. AI Teacher: Homework step-by-step solver endpoint (supports worksheet images & PDFs)
teacherRouter.post('/api/teacher/solve', async (req: Request, res: Response) => {
  const rawProblem = req.body.problem || req.body.question || req.body.query || '';
  const problem = typeof rawProblem === 'string' ? rawProblem.trim() : '';
  const subject = req.body.subject || 'Mathematics';
  const grade = req.body.grade || req.body.gradeLevel || 'Matric';
  const difficulty = req.body.difficulty || 'Intermediate';
  const language = req.body.language || 'ur';
  const stream = Boolean(req.body.stream);
  const rawAttachments = req.body.attachments;
  const hasRawAttachments = Array.isArray(rawAttachments) && rawAttachments.length > 0;

  if (!problem && !hasRawAttachments) {
    return res.status(400).json({ error: 'Problem statement or worksheet attachment is required.' });
  }

  const langName = getLanguageName(language);
  const systemInstruction = `You are the PakLingo AI Homework Tutor for Pakistani students.
Help the student understand how to solve the problem (or attached worksheet image/PDF) step-by-step.
Write ALL section headings strictly in ${langName}: Given Data & Objective, Formula / Principle Used, Step-by-Step Solution, Final Answer, and Verification & Exam Tip.

${MATH_AND_SCIENCE_FORMATTING_RULE}
${getEducationLanguageInstruction(language)}`;

  const promptText = `Subject: ${subject}\nGrade Level: ${grade}\nDifficulty: ${difficulty}\nProblem to solve:\n"${problem || 'Solve all questions visible in the attached worksheet image/PDF step-by-step.'}"`;
  const built = await buildTeacherPromptContents(promptText, rawAttachments);
  if ('error' in built) {
    return res.status(400).json({ error: built.error });
  }

  const cacheKey = built.hasAttachments
    ? null
    : `teacher_solve_${language}_${subject}_${grade}_${difficulty}_${problem.toLowerCase()}`;

  return handleTeacherTextGeneration(req, res, {
    actionName: 'Teacher Solve',
    cacheKey,
    systemInstruction,
    prompt: built.contents,
    responseField: 'solution',
    stream,
  });
});

// 7. AI Teacher: Study Plan Generator
teacherRouter.post('/api/teacher/study-plan', async (req: Request, res: Response) => {
  const { subject = 'All Core Subjects', grade = 'Matric', difficulty = 'Intermediate', availableTime = '2 hours daily', target = 'Board Exam Preparation', language = 'ur', stream = false } = req.body;

  const systemInstruction = `You are the PakLingo Academic Study Mentor.
Generate a realistic, motivating study plan for Pakistani students:
- \`### 🎯 Target & Strategy Blueprint\`
- \`### 📅 Daily / Weekly Study Schedule\`
- \`### 🧠 Active Recall & Past Paper Practice\`
- \`### ✅ High-Score Exam Tips\`

${getEducationLanguageInstruction(language)}`;

  const prompt = `Subject: ${subject}\nGrade Level: ${grade}\nDifficulty: ${difficulty}\nAvailable Study Time: "${availableTime}"\nTarget / Exam Goal: "${target}"`;
  const cacheKey = `teacher_plan_${language}_${subject}_${grade}_${difficulty}_${availableTime}_${target}`;

  return handleTeacherTextGeneration(req, res, {
    actionName: 'Teacher Study Plan',
    cacheKey,
    systemInstruction,
    prompt,
    responseField: 'plan',
    stream: Boolean(stream),
  });
});

// 8. Faculty-Only Content Generator (RBAC Protected: faculty & admin)
teacherRouter.post(
  '/api/teacher/faculty-generate',
  requireAuth,
  requireRole('faculty', 'admin'),
  async (req: AuthenticatedRequest, res: Response) => {
    const {
      toolType = 'lesson-plan',
      subject = 'Computer Science',
      grade = 'Matric (Class 9-10)',
      topic,
      difficulty = 'Intermediate',
      instructions = '',
      count = 5,
      language = 'en',
    } = req.body;

    const cleanTopic = typeof topic === 'string' ? topic.trim() : '';
    if (!cleanTopic) {
      return res.status(400).json({ error: 'Topic or syllabus unit is required.' });
    }

    const ai = getGemini();
    if (!ai) {
      return res.status(503).json({ error: 'AI_UNAVAILABLE', message: 'Gemini API not configured.' });
    }

    const toolInstructionsMap: Record<string, string> = {
      'lesson-plan': 'Create a classroom-ready Lesson Plan with Learning Outcomes (SLOs), Prior Knowledge Check, 40-minute Instructional Timeline, Board/Visual Activities, Differentiation, and Formative Exit Ticket.',
      'question-bank': `Create a Pakistani Board-style Question Bank (${count} MCQs with answer key, ${Math.max(2, Math.floor(Number(count) / 2))} Short Questions with marking schemes, and 2 Long Questions) aligned with FBISE/BISE SLO exams.`,
      'rubric': 'Create an analytical Grading Rubric table (Criteria, Marks Distribution, Exemplary, Proficient, Developing, Needs Improvement) with clear grading descriptors.',
      'lecture-outline': 'Create a structured Faculty Lecture Outline & Slide-by-Slide Teaching Script with key definitions, board diagrams/examples, and student discussion prompts.',
      'assignment': 'Create a structured Student Homework / Lab Assignment Sheet with clear instructions, submission guidelines, evaluation criteria, and model solution notes for the instructor.',
    };

    const chosenGuidance = toolInstructionsMap[String(toolType)] || toolInstructionsMap['lesson-plan'];

    const systemInstruction = `You are the PakLingo Faculty Academic Authoring Engine for Pakistani school, college, and university educators.
${chosenGuidance}
FORMAT RULES:
- Output crisp, professional Markdown ready for classroom printing or LMS export.
- Include realistic Pakistani curriculum (FBISE / BISE / HEC) pedagogical alignment where relevant.
${MATH_AND_SCIENCE_FORMATTING_RULE}
${getEducationLanguageInstruction(language)}`;

    const prompt = `Faculty Tool Type: ${toolType}
Subject: ${subject}
Grade / Level: ${grade}
Difficulty: ${difficulty}
Topic / Unit: "${cleanTopic}"
Instructor Notes: "${instructions || 'Standard board-aligned classroom delivery'}"`;

    try {
      let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
      const response = await callWithCandidateModels(
        'Faculty Generate',
        (modelName, signal) => {
          usedModel = modelName;
          return ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: getFastModelConfig(modelName, {
              systemInstruction,
              temperature: 0.35,
              abortSignal: signal,
            }),
          });
        },
        25000
      );

      const content = extractGeminiTextOrThrow(response, 'Faculty Resource Generation', usedModel);

      return res.json({
        success: true,
        toolType,
        subject,
        grade,
        title: `${subject}: ${cleanTopic}`,
        content,
        createdBy: req.user?.email || 'faculty',
      });
    } catch (err: any) {
      console.error('Faculty Generate Error:', err?.message || err);
      return sendGeminiError(res, err, 'Faculty Resource Generation');
    }
  }
);
