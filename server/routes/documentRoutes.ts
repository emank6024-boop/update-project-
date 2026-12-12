import { Router, Request, Response } from 'express';
import { getGemini, callWithCandidateModels } from '../geminiService.js';
import { getLanguageName } from '../languageDirectives.js';
import { ALLOWED_DOCUMENT_MIMES, validateBase64Payload } from '../utils/fileValidation.js';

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

  const ai = getGemini();
  if (!ai) {
    return res.status(503).json({
      error: 'AI_UNAVAILABLE',
      message: 'Document analysis requires GEMINI_API_KEY to be configured.',
    });
  }

  const targetLangName = getLanguageName(targetLang);

  const systemInstruction = `You are the PakLingo Bilingual Document Intelligence & Civic OCR Engine for Pakistan.
Your mission is to read, transcribe, analyze, and interpret Pakistani institutional documents (NADRA CNIC/NICOP, BISP cards, WAPDA/LESCO/K-Electric utility bills, SNGPL gas bills, land revenue Fard-e-Malkiyat, domicile certificates, court affidavits, stamp papers, academic certificates, and hospital slips).

CRITICAL ACCURACY RULES:
1. Extract text with high optical fidelity in both English and Urdu/Nastaliq/regional scripts.
2. If parts of a scan or PDF are blurry or unreadable, explicitly report that in extractedText/summary instead of guessing.
3. Structure the document type, reference numbers, parties involved, dates, and amounts clearly ONLY when visible.
4. Translate summary and key points cleanly into ${targetLangName}.

OUTPUT FORMAT:
Respond with valid JSON only:
{
  "documentType": "Identified official document category",
  "extractedText": "Complete, faithfully extracted text preserving line breaks.",
  "summary": "Structured markdown summary of key obligations, dates, and amounts in ${targetLangName}.",
  "keyFields": [
    { "label": "Field Label", "value": "Observed Value" }
  ],
  "translatedSummary": "Executive summary in ${targetLangName}.",
  "translatedText": "Full translation of the extracted text into ${targetLangName}."
}`;

  try {
    let contents: any;
    if (validatedFile) {
      contents = [
        {
          inlineData: {
            mimeType: validatedFile.mimeType,
            data: validatedFile.cleanBase64,
          },
        },
        {
          text: `Perform full OCR transcription, structural analysis, and civic summary for this uploaded document (${validatedFile.mimeType}). Target language: ${targetLangName}.`,
        },
      ];
    } else {
      contents = `Analyze and extract key information from this document text:\n"""\n${String(documentText).slice(0, 30000)}\n"""\nTask requested: ${task}. Target language: ${targetLangName}.`;
    }

    const response = await callWithCandidateModels(
      'Document Intelligence',
      (modelName) =>
        ai.models.generateContent({
          model: modelName,
          contents,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
          },
        }),
      25000
    );

    const parsed = JSON.parse(response.text || '{}');
    const extractedText = parsed.extractedText || documentText || '';
    const summary = parsed.summary || '';
    const translatedText = parsed.translatedText || parsed.translatedSummary || parsed.summary || '';

    return res.json({
      ...parsed,
      extractedText,
      summary,
      translatedText,
      result: task === 'translate' ? translatedText : task === 'summarize' ? summary : extractedText,
    });
  } catch (err: any) {
    console.error('Document Process Error:', err?.message || err);
    return res.status(503).json({
      error: 'DOCUMENT_ANALYSIS_FAILED',
      message: 'Could not extract or analyze this document right now. Ensure the file is readable and try again.',
    });
  }
});
