import { Router, Request, Response } from 'express';
import {
  getGemini,
  callWithCandidateModels,
  getOrderedCandidateModels,
  getFastModelConfig,
  safeParseJsonResponse,
  sendGeminiError,
} from '../geminiService.js';
import {
  getGlobalLanguageDirective,
  getLanguageName,
  MATH_FORMATTING_DIRECTIVE,
} from '../languageDirectives.js';
import { ALLOWED_DOCUMENT_MIMES, validateBase64Payload } from '../utils/fileValidation.js';
import { extractPdfFromBase64 } from '../utils/pdfExtractor.js';

export const documentRouter = Router();

// Document Intelligence & Bilingual OCR
documentRouter.post('/api/documents/process', async (req: Request, res: Response) => {
  const { imageBase64, documentText, mimeType, task = 'all' } = req.body || {};
  const targetLang = req.body?.targetLanguage || req.body?.targetLang || 'ur';

  if (!imageBase64 && (!documentText || !String(documentText).trim())) {
    return res.status(400).json({ error: 'Please upload a document image/PDF or provide document text.' });
  }

  let validatedFile: { cleanBase64: string; mimeType: string } | null = null;
  if (imageBase64) {
    const check = validateBase64Payload(imageBase64, mimeType || 'image/jpeg', ALLOWED_DOCUMENT_MIMES);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    validatedFile = { cleanBase64: check.cleanBase64, mimeType: check.mimeType };
  }

  let pdfExtraction: { text: string; pageCount: number; charCount: number } = {
    text: '',
    pageCount: 0,
    charCount: 0,
  };
  if (validatedFile?.mimeType === 'application/pdf') {
    pdfExtraction = await extractPdfFromBase64(validatedFile.cleanBase64);
  }

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      message: 'Document analysis requires GEMINI_API_KEY to be configured.',
      ...(pdfExtraction.pageCount > 0 ? { pageCount: pdfExtraction.pageCount, extractedCharCount: pdfExtraction.charCount } : {}),
    });
  }

  const targetLangName = getLanguageName(targetLang);
  const langDirective = getGlobalLanguageDirective(targetLang);

  const systemInstruction = `You are the PakLingo Document Intelligence & Civic OCR Engine for Pakistan.
Your mission is to read, transcribe, analyze, and interpret Pakistani institutional documents (NADRA CNIC/NICOP, BISP cards, WAPDA/LESCO/K-Electric utility bills, SNGPL gas bills, land revenue Fard-e-Malkiyat, domicile certificates, court affidavits, stamp papers, academic certificates, and hospital slips).

CRITICAL ACCURACY RULES:
1. Extract text with high optical fidelity in its original script(s) into "extractedText".
2. If parts of a scan or PDF are blurry or unreadable, explicitly report that in extractedText/summary instead of guessing.
3. Structure the document type, reference numbers, parties involved, dates, and amounts clearly ONLY when visible.
4. Write "documentType", "summary", keyField labels, "translatedSummary", and "translatedText" STRICTLY in ${targetLangName} without mixing English and Urdu unnecessarily.
${MATH_FORMATTING_DIRECTIVE}
${langDirective}

OUTPUT FORMAT:
Respond with valid JSON only:
{
  "documentType": "Identified document category in ${targetLangName}",
  "extractedText": "Complete, faithfully extracted text preserving line breaks.",
  "summary": "Structured markdown summary of key obligations, dates, and amounts strictly in ${targetLangName}.",
  "keyFields": [
    { "label": "Field Label in ${targetLangName}", "value": "Observed Value" }
  ],
  "translatedSummary": "Executive summary strictly in ${targetLangName}.",
  "translatedText": "Full translation of the extracted text strictly into ${targetLangName}."
}`;

  try {
    let contents: any;
    if (validatedFile) {
      const promptParts: any[] = [
        {
          inlineData: {
            mimeType: validatedFile.mimeType,
            data: validatedFile.cleanBase64,
          },
        },
      ];

      if (pdfExtraction.text) {
        promptParts.push({
          text: `Pre-extracted PDF text (${pdfExtraction.pageCount} pages):\n"""\n${pdfExtraction.text.slice(0, 30000)}\n"""\nUse both the attached PDF visual file and the pre-extracted text above to produce complete structured OCR and summary strictly in ${targetLangName}.`,
        });
      } else {
        promptParts.push({
          text: `Perform full OCR transcription, structural analysis, and civic summary for this uploaded document (${validatedFile.mimeType}). Write summary and translations strictly in ${targetLangName}.`,
        });
      }
      contents = promptParts;
    } else {
      contents = `Analyze and extract key information from this document text:\n"""\n${String(documentText).slice(0, 30000)}\n"""\nTask requested: ${task}. Write summary and translations strictly in ${targetLangName}.`;
    }

    let usedModel = getOrderedCandidateModels()[0] || 'gemini-4-hydrogen';
    const response = await callWithCandidateModels(
      'Document Intelligence',
      (modelName, signal) => {
        usedModel = modelName;
        return ai.models.generateContent({
          model: modelName,
          contents,
          config: getFastModelConfig(modelName, {
            systemInstruction,
            responseMimeType: 'application/json',
            abortSignal: signal,
          }),
        });
      },
      26000
    );

    const parsed = safeParseJsonResponse<any>(response, 'Document Intelligence', usedModel);
    const extractedText = parsed.extractedText || pdfExtraction.text || documentText || '';
    const summary = parsed.summary || '';
    const translatedText = parsed.translatedText || parsed.translatedSummary || parsed.summary || '';

    return res.json({
      ...parsed,
      extractedText,
      summary,
      translatedText,
      pageCount: pdfExtraction.pageCount || undefined,
      extractedCharCount: pdfExtraction.charCount || extractedText.length,
      result: task === 'translate' ? translatedText : task === 'summarize' ? summary : extractedText,
    });
  } catch (err: any) {
    console.error('Document Process Error:', err?.message || err);
    return sendGeminiError(res, err, 'Document Intelligence');
  }
});
