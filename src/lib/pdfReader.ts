import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export interface PdfPageContent {
  pageNumber: number;
  text: string;
}

export interface PdfDocumentResult {
  title: string;
  pageCount: number;
  pages: PdfPageContent[];
}

interface TextItemLike {
  str: string;
  transform: number[];
  hasEOL?: boolean;
}

function reconstructPageText(items: TextItemLike[]): string {
  if (!items.length) return '';

  const lines: { y: number; text: string }[] = [];
  let currentLine = '';
  let currentY: number | null = null;

  for (const item of items) {
    if (!item.str) continue;
    const y = item.transform?.[5] ?? 0;

    if (currentY !== null && Math.abs(y - currentY) > 4) {
      if (currentLine.trim()) {
        lines.push({ y: currentY, text: currentLine.trim() });
      }
      currentLine = item.str;
      currentY = y;
    } else {
      if (currentY === null) currentY = y;
      // Add space if needed between adjacent fragments
      if (
        currentLine &&
        !currentLine.endsWith(' ') &&
        !item.str.startsWith(' ') &&
        !/^[.,;:!?)\]]/.test(item.str)
      ) {
        currentLine += ' ';
      }
      currentLine += item.str;
    }

    if (item.hasEOL) {
      if (currentLine.trim()) {
        lines.push({ y: currentY ?? y, text: currentLine.trim() });
      }
      currentLine = '';
      currentY = null;
    }
  }

  if (currentLine.trim()) {
    lines.push({ y: currentY ?? 0, text: currentLine.trim() });
  }

  if (lines.length === 0) return '';

  // Estimate normal line spacing to detect paragraph breaks
  const gaps: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const gap = Math.abs(lines[i - 1].y - lines[i].y);
    if (gap > 2 && gap < 60) gaps.push(gap);
  }
  gaps.sort((a, b) => a - b);
  const medianGap = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : 14;

  const paragraphs: string[] = [];
  let buffer = '';

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i].text;
    const gap = i > 0 ? Math.abs(lines[i - 1].y - lines[i].y) : 0;
    const isParagraphBreak = i > 0 && gap > medianGap * 1.45;

    if (isParagraphBreak && buffer) {
      paragraphs.push(buffer.trim());
      buffer = lineText;
    } else if (!buffer) {
      buffer = lineText;
    } else if (buffer.endsWith('-') && /^\p{Ll}/u.test(lineText)) {
      // Join hyphenated Czech word split across line break
      buffer = buffer.slice(0, -1) + lineText;
    } else {
      buffer += ' ' + lineText;
    }
  }

  if (buffer.trim()) {
    paragraphs.push(buffer.trim());
  }

  return paragraphs.join('\n\n');
}

export async function extractPdfText(file: File): Promise<PdfDocumentResult> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  let metaTitle = '';
  try {
    const meta = await pdf.getMetadata();
    const info = meta?.info as Record<string, unknown> | undefined;
    if (info && typeof info.Title === 'string' && info.Title.trim()) {
      metaTitle = info.Title.trim();
    }
  } catch {
    // Metadata is optional
  }

  const pages: PdfPageContent[] = [];
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const items: TextItemLike[] = [];
    for (const item of content.items) {
      if ('str' in item && 'transform' in item) {
        items.push({
          str: item.str,
          transform: item.transform,
          hasEOL: 'hasEOL' in item ? item.hasEOL : undefined,
        });
      }
    }
    const text = reconstructPageText(items);
    if (text.trim()) {
      pages.push({ pageNumber: pageNum, text });
    }
  }

  const fallbackTitle = file.name.replace(/\.pdf$/i, '');
  return {
    title: metaTitle || fallbackTitle,
    pageCount: pdf.numPages,
    pages,
  };
}
