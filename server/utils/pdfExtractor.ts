/**
 * Server-Side PDF Text & Metadata Extractor using pdf-parse v2
 */
import { PDFParse } from 'pdf-parse';

export interface PdfExtractionResult {
  text: string;
  pageCount: number;
  charCount: number;
}

const MAX_EXTRACTED_CHARS = 60000;

export async function extractPdfFromBase64(cleanBase64: string): Promise<PdfExtractionResult> {
  if (!cleanBase64) {
    return { text: '', pageCount: 0, charCount: 0 };
  }

  let parser: PDFParse | null = null;
  try {
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0) {
      return { text: '', pageCount: 0, charCount: 0 };
    }

    parser = new PDFParse({ data: new Uint8Array(buffer) });
    const textResult = await parser.getText();

    const rawText = typeof textResult?.text === 'string' ? textResult.text.trim() : '';
    const cleanedText = rawText
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .slice(0, MAX_EXTRACTED_CHARS);

    const pageCount =
      typeof textResult?.total === 'number' && textResult.total > 0
        ? textResult.total
        : Array.isArray(textResult?.pages)
          ? textResult.pages.length
          : 1;

    return {
      text: cleanedText,
      pageCount,
      charCount: cleanedText.length,
    };
  } catch (err: any) {
    console.warn('PDF text extraction warning (falling back to multimodal vision):', err?.message || err);
    return { text: '', pageCount: 0, charCount: 0 };
  } finally {
    if (parser) {
      try {
        await parser.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}
