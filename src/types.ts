export type InputTab = 'paste' | 'url' | 'pdf';

export interface PdfPageItem {
  pageNumber: number;
  text: string;
}

export interface ReaderDocument {
  title: string;
  sourceType: 'sample' | 'paste' | 'url' | 'pdf';
  sourceMeta?: string;
  sourceUrl?: string;
  text: string;
  pdfPages?: PdfPageItem[];
  activePdfPage?: number; // 0 means all pages, >=1 means specific page
}

export interface TranslationResult {
  word: string;
  wordTranslation: string;
  lemma: string;
  partOfSpeech: string;
  definitions: string[];
  grammarNote: string;
  sentence: string;
  sentenceTranslation: string;
  source: string;
}

export interface SavedVocabItem {
  id: string;
  word: string;
  translation: string;
  lemma: string;
  sentence: string;
  sentenceTranslation: string;
  savedAt: number;
}
