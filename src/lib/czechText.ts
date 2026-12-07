export interface WordToken {
  id: string;
  text: string;
  isWord: boolean;
  cleanWord: string;
  sentenceIndex: number;
  startChar: number;
  endChar: number;
}

export interface SentenceBlock {
  index: number;
  text: string;
  tokens: WordToken[];
}

export interface ParagraphBlock {
  index: number;
  sentences: SentenceBlock[];
}

const CZECH_ABBREVIATIONS = new Set([
  'tj',
  'např',
  'atd',
  'apod',
  'tzv',
  'č',
  'str',
  'obr',
  'prof',
  'mudr',
  'judr',
  'ing',
  'mgr',
  'bc',
  'phdr',
  'rnDr'.toLowerCase(),
  'r',
  'stol',
  'sv',
  'ul',
  'nám',
  'čís',
  'cca',
  'resp',
  'event',
  'viz',
  'pozn',
  'srov',
]);

const WORD_REGEX = /[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu;

/**
 * Splits a Czech paragraph into sentences while respecting common Czech abbreviations
 * and ordinal numbers like "28. října".
 */
export function splitCzechSentences(paragraph: string): string[] {
  const normalized = paragraph.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;

    // Consume consecutive punctuation like "..." or "?!"
    let end = i;
    while (end + 1 < normalized.length && (normalized[end + 1] === '.' || normalized[end + 1] === '!' || normalized[end + 1] === '?')) {
      end++;
    }

    // Consume closing quotes/brackets immediately following punctuation
    while (
      end + 1 < normalized.length &&
      /["'”’»)\]]/.test(normalized[end + 1])
    ) {
      end++;
    }

    const nextNonSpaceIdx = normalized.slice(end + 1).search(/\S/);
    if (nextNonSpaceIdx === -1) {
      sentences.push(normalized.slice(start).trim());
      start = normalized.length;
      break;
    }

    const afterWhitespace = normalized.slice(end + 1 + nextNonSpaceIdx);
    const nextChar = afterWhitespace[0] || '';

    // For periods, check if it's an abbreviation or ordinal number
    if (ch === '.' && end === i) {
      const beforeDot = normalized.slice(start, i);
      const lastWordMatch = beforeDot.match(/([\p{L}\p{N}]+)$/u);
      const lastWord = lastWordMatch ? lastWordMatch[1] : '';

      // Ordinal number like "1." or "28." followed by lowercase word or month
      if (/^\d+$/.test(lastWord) && /^[\p{Ll}\d]/u.test(afterWhitespace)) {
        i = end;
        continue;
      }

      // Common Czech abbreviation followed by lowercase or number
      if (lastWord && CZECH_ABBREVIATIONS.has(lastWord.toLowerCase()) && !/^[\p{Lu}„"]/u.test(afterWhitespace)) {
        i = end;
        continue;
      }

      // Single uppercase initial like "K. Čapek"
      if (lastWord.length === 1 && /^\p{Lu}$/u.test(lastWord)) {
        i = end;
        continue;
      }
    }

    // Break sentence if followed by whitespace + uppercase/quote/digit/dash
    if (/\s/.test(normalized[end + 1] || '') && (/^[\p{Lu}\d„“"'(\[–—-]/u.test(nextChar) || ch === '!' || ch === '?')) {
      const piece = normalized.slice(start, end + 1).trim();
      if (piece) sentences.push(piece);
      start = end + 1 + nextNonSpaceIdx;
      i = start - 1;
    } else {
      i = end;
    }
  }

  if (start < normalized.length) {
    const tail = normalized.slice(start).trim();
    if (tail) sentences.push(tail);
  }

  return sentences;
}

export function tokenizeSentence(sentence: string, paragraphIndex: number, sentenceIndex: number): WordToken[] {
  const tokens: WordToken[] = [];
  WORD_REGEX.lastIndex = 0;
  let lastIndex = 0;
  let tokenIdx = 0;

  let match: RegExpExecArray | null;
  while ((match = WORD_REGEX.exec(sentence)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        id: `p${paragraphIndex}-s${sentenceIndex}-t${tokenIdx++}`,
        text: sentence.slice(lastIndex, match.index),
        isWord: false,
        cleanWord: '',
        sentenceIndex,
        startChar: lastIndex,
        endChar: match.index,
      });
    }

    const rawWord = match[0];
    // Treat tokens containing at least one letter as clickable Czech words
    const hasLetter = /\p{L}/u.test(rawWord);
    tokens.push({
      id: `p${paragraphIndex}-s${sentenceIndex}-t${tokenIdx++}`,
      text: rawWord,
      isWord: hasLetter,
      cleanWord: hasLetter ? rawWord : '',
      sentenceIndex,
      startChar: match.index,
      endChar: match.index + rawWord.length,
    });
    lastIndex = match.index + rawWord.length;
  }

  if (lastIndex < sentence.length) {
    tokens.push({
      id: `p${paragraphIndex}-s${sentenceIndex}-t${tokenIdx++}`,
      text: sentence.slice(lastIndex),
      isWord: false,
      cleanWord: '',
      sentenceIndex,
      startChar: lastIndex,
      endChar: sentence.length,
    });
  }

  return tokens;
}

export function findWordTokenAtChar(tokens: WordToken[], charIndex: number): WordToken | null {
  const wordTokens = tokens.filter((t) => t.isWord);
  if (wordTokens.length === 0) return null;

  for (const token of wordTokens) {
    if (charIndex >= token.startChar && charIndex < token.endChar) {
      return token;
    }
  }

  // Fallback: pick the closest word starting at or before charIndex
  let active = wordTokens[0];
  for (const token of wordTokens) {
    if (token.startChar <= charIndex) {
      active = token;
    } else {
      break;
    }
  }
  return active;
}

export function parseCzechDocument(rawText: string): {
  paragraphs: ParagraphBlock[];
  allSentences: string[];
  wordCount: number;
} {
  const rawParagraphs = rawText
    .split(/\n{2,}|\r\n\r\n|\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const paragraphs: ParagraphBlock[] = [];
  const allSentences: string[] = [];
  let wordCount = 0;

  rawParagraphs.forEach((rawParagraph, pIdx) => {
    const sentenceStrings = splitCzechSentences(rawParagraph);
    const sentences: SentenceBlock[] = sentenceStrings.map((sentenceText) => {
      const sIdx = allSentences.length;
      allSentences.push(sentenceText);
      const tokens = tokenizeSentence(sentenceText, pIdx, sIdx);
      for (const t of tokens) {
        if (t.isWord) wordCount++;
      }
      return {
        index: sIdx,
        text: sentenceText,
        tokens,
      };
    });

    if (sentences.length > 0) {
      paragraphs.push({
        index: pIdx,
        sentences,
      });
    }
  });

  return { paragraphs, allSentences, wordCount };
}
