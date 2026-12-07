const MEMORY_CACHE = new Map();
const MAX_CACHE_SIZE = 500;

function setCache(key, value) {
  if (MEMORY_CACHE.size >= MAX_CACHE_SIZE) {
    const firstKey = MEMORY_CACHE.keys().next().value;
    if (firstKey !== undefined) MEMORY_CACHE.delete(firstKey);
  }
  MEMORY_CACHE.set(key, value);
}

function stripHtml(html) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanWordTranslation(text) {
  if (!text) return '';
  return text
    .trim()
    .replace(/^[‘’'"„“«»]+|[‘’'"„“«»]+$/g, '')
    .replace(/\s*[»«]+\s*$/g, '')
    .replace(/\.$/, '')
    .trim();
}

function extractLemmaFromDefinition(defHtml) {
  // Look for patterns like "accusative singular of kniha" or "inflection of být"
  const text = stripHtml(defHtml);
  const match = text.match(/\bof\s+([^\s,:;.()]+)/i);
  if (match && match[1]) {
    // Also check if there is a Czech wikilink right after "of"
    const linkMatch = defHtml.match(/\bof\s+<a[^>]+href="\/wiki\/([^"#]+)(?:#Czech)?"[^>]*>([^<]+)<\/a>/i);
    if (linkMatch && linkMatch[2]) {
      return linkMatch[2].trim();
    }
    return match[1].trim();
  }
  return null;
}

async function fetchWiktionary(word) {
  const candidates = [word];
  const lower = word.toLowerCase();
  if (lower !== word) candidates.push(lower);

  for (const candidate of candidates) {
    try {
      const res = await fetch(
        `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(candidate)}`,
        {
          headers: { 'User-Agent': 'CeskaCtecka/1.0 (Czech Reading Assistant)' },
          signal: AbortSignal.timeout(4000),
        }
      );
      if (!res.ok) continue;
      const data = await res.json();
      if (!Array.isArray(data?.cs) || data.cs.length === 0) continue;

      const entries = [];
      let detectedLemma = null;
      let grammarNote = null;

      for (const section of data.cs) {
        const partOfSpeech = section.partOfSpeech || '';
        const defs = [];
        for (const item of section.definitions || []) {
          const rawHtml = item.definition || '';
          const clean = stripHtml(rawHtml);
          if (!clean) continue;
          defs.push(clean);

          if (!detectedLemma && /\b(singular|plural|case|tense|participle|inflection|form)\s+of\b/i.test(clean)) {
            grammarNote = clean;
            detectedLemma = extractLemmaFromDefinition(rawHtml);
          }
          if (defs.length >= 4) break;
        }
        if (defs.length > 0) {
          entries.push({ partOfSpeech, definitions: defs });
        }
      }

      if (entries.length > 0) {
        return { entries, detectedLemma, grammarNote };
      }
    } catch {
      // Ignore transient Wiktionary errors
    }
  }
  return null;
}

async function fetchMyMemory(text) {
  if (!text) return null;
  try {
    const res = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=cs|en`,
      {
        headers: { 'User-Agent': 'CeskaCtecka/1.0' },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.responseStatus !== 200) return null;
    const primary = data?.responseData?.translatedText || '';
    const alternatives = Array.isArray(data?.matches)
      ? data.matches
          .map((m) => cleanWordTranslation(m.translation || ''))
          .filter((t) => t && t.toLowerCase() !== text.toLowerCase())
      : [];
    return {
      primary: primary.trim(),
      alternatives: Array.from(new Set(alternatives)).slice(0, 4),
    };
  } catch {
    return null;
  }
}

async function fetchWithLLM({ word, sentence, apiKey, provider }) {
  const prompt = [
    'You are a concise Czech-to-English reading assistant.',
    `Target Czech word: "${word}"`,
    sentence ? `Context sentence: "${sentence}"` : '',
    'Respond ONLY with valid JSON containing these keys:',
    '{',
    '  "wordTranslation": "concise English meaning of the word IN THIS CONTEXT",',
    '  "lemma": "dictionary base form in Czech",',
    '  "partOfSpeech": "part of speech and brief form/case if inflected",',
    '  "alternatives": ["up to 3 other common English meanings"],',
    '  "sentenceTranslation": "natural English translation of the full context sentence",',
    '  "contextNote": "1 brief helpful learner note about grammar or nuance in this sentence"',
    '}',
  ]
    .filter(Boolean)
    .join('\n');

  const isGemini = provider === 'gemini' || (!provider && apiKey.startsWith('AIza'));

  if (isGemini) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(9000),
      }
    );
    if (!res.ok) throw new Error(`Gemini error: ${res.status}`);
    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) throw new Error('Empty Gemini response');
    return JSON.parse(rawText);
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`OpenAI error: ${res.status}`);
  const data = await res.json();
  const rawText = data?.choices?.[0]?.message?.content;
  if (!rawText) throw new Error('Empty OpenAI response');
  return JSON.parse(rawText);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const input = req.method === 'POST' ? req.body || {} : req.query || {};
  const word = typeof input.word === 'string' ? input.word.trim().slice(0, 100) : '';
  const sentence = typeof input.sentence === 'string' ? input.sentence.trim().slice(0, 1200) : '';
  const userApiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const provider = typeof input.provider === 'string' ? input.provider.trim() : '';

  if (!word && !sentence) {
    return res.status(400).json({ error: 'Provide a Czech word or sentence to translate.' });
  }

  const envApiKey = process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY || '';
  const effectiveKey = userApiKey || envApiKey;
  const effectiveProvider = userApiKey
    ? provider
    : process.env.GEMINI_API_KEY
      ? 'gemini'
      : process.env.OPENAI_API_KEY
        ? 'openai'
        : '';

  const cacheKey = `${effectiveKey ? 'ai' : 'std'}::${word.toLowerCase()}::${sentence}`;
  if (MEMORY_CACHE.has(cacheKey)) {
    return res.status(200).json(MEMORY_CACHE.get(cacheKey));
  }

  // Try optional AI context translation if configured
  if (effectiveKey && word) {
    try {
      const llm = await fetchWithLLM({
        word,
        sentence,
        apiKey: effectiveKey,
        provider: effectiveProvider,
      });
      const result = {
        word,
        wordTranslation: llm.wordTranslation || '',
        lemma: llm.lemma || word.toLowerCase(),
        partOfSpeech: llm.partOfSpeech || '',
        definitions: Array.isArray(llm.alternatives) ? llm.alternatives : [],
        grammarNote: llm.contextNote || '',
        sentence,
        sentenceTranslation: llm.sentenceTranslation || '',
        source: 'ai-context',
      };
      setCache(cacheKey, result);
      return res.status(200).json(result);
    } catch {
      // Fall through cleanly to free dictionary + MT pipeline
    }
  }

  // Parallel free lookup: Wiktionary (word) + MyMemory (word) + MyMemory (context sentence)
  const shouldTranslateSentence = Boolean(sentence && sentence.toLowerCase() !== word.toLowerCase());
  const [wikt, wordMT, sentenceMT] = await Promise.all([
    word ? fetchWiktionary(word) : Promise.resolve(null),
    word ? fetchMyMemory(word) : Promise.resolve(null),
    shouldTranslateSentence ? fetchMyMemory(sentence) : Promise.resolve(null),
  ]);

  let lemmaData = null;
  if (wikt?.detectedLemma && wikt.detectedLemma.toLowerCase() !== word.toLowerCase()) {
    lemmaData = await fetchWiktionary(wikt.detectedLemma);
  }

  const primaryEntry = lemmaData?.entries?.[0] || wikt?.entries?.[0] || null;
  const wiktDefinitions = (lemmaData?.entries || wikt?.entries || [])
    .flatMap((e) => e.definitions)
    .filter((d) => !/\b(singular|plural|case|tense|participle|inflection|form)\s+of\b/i.test(d))
    .slice(0, 4);

  const cleanedWordMT = cleanWordTranslation(wordMT?.primary || '');
  const wordTranslation =
    cleanedWordMT && cleanedWordMT.toLowerCase() !== word.toLowerCase()
      ? cleanedWordMT
      : wiktDefinitions[0] || cleanedWordMT || '';

  const alternatives = Array.from(
    new Set([
      ...wiktDefinitions,
      ...(wordMT?.alternatives || []),
    ])
  )
    .filter((item) => item && item.toLowerCase() !== wordTranslation.toLowerCase())
    .slice(0, 4);

  const sentenceTranslation = shouldTranslateSentence
    ? sentenceMT?.primary || ''
    : wordTranslation;

  const result = {
    word,
    wordTranslation: wordTranslation || wiktDefinitions[0] || 'Translation unavailable',
    lemma: wikt?.detectedLemma || word.toLowerCase(),
    partOfSpeech: primaryEntry?.partOfSpeech || wikt?.entries?.[0]?.partOfSpeech || '',
    definitions: alternatives,
    grammarNote: wikt?.grammarNote || '',
    sentence,
    sentenceTranslation,
    source: wikt ? 'wiktionary+mymemory' : 'mymemory',
  };

  setCache(cacheKey, result);
  return res.status(200).json(result);
}
