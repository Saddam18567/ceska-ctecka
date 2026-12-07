import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  FileText,
  Globe,
  Link2,
  Loader2,
  Plus,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  findWordTokenAtChar,
  parseCzechDocument,
  type WordToken,
} from './lib/czechText';
import { CZECH_SAMPLES } from './lib/samples';
import {
  getCzechBrowserVoices,
  speakCzech,
  stopCzechSpeech,
  type TtsEngineMode,
} from './lib/tts';
import type {
  InputTab,
  ReaderDocument,
  SavedVocabItem,
  TranslationResult,
} from './types';

const VOCAB_STORAGE_KEY = 'ceska_ctecka_vocab_v1';
const SETTINGS_STORAGE_KEY = 'ceska_ctecka_settings_v1';

interface AppSettings {
  autoSpeak: boolean;
  speechRate: number;
  ttsMode: TtsEngineMode;
  fontSize: number;
  aiApiKey: string;
  aiProvider: '' | 'gemini' | 'openai';
}

const DEFAULT_SETTINGS: AppSettings = {
  autoSpeak: true,
  speechRate: 0.92,
  ttsMode: 'auto',
  fontSize: 19,
  aiApiKey: '',
  aiProvider: '',
};

function loadSavedVocab(): SavedVocabItem[] {
  try {
    const raw = localStorage.getItem(VOCAB_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedVocabItem[]) : [];
  } catch {
    return [];
  }
}

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function highlightWordInSentence(sentence: string, word: string): React.ReactNode {
  if (!word) return sentence;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = sentence.split(regex);
  return parts.map((part, idx) =>
    part.toLowerCase() === word.toLowerCase() ? (
      <strong key={idx} style={{ color: '#1d4ed8', background: '#dbeafe', padding: '0 3px', borderRadius: 4 }}>
        {part}
      </strong>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [savedVocab, setSavedVocab] = useState<SavedVocabItem[]>(loadSavedVocab);

  const [doc, setDoc] = useState<ReaderDocument>(() => ({
    title: CZECH_SAMPLES[0].title,
    sourceType: 'sample',
    sourceMeta: CZECH_SAMPLES[0].level,
    text: CZECH_SAMPLES[0].text,
  }));

  const [showImporter, setShowImporter] = useState(true);
  const [activeTab, setActiveTab] = useState<InputTab>('paste');
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [articleUrl, setArticleUrl] = useState('');
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState('');
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);

  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [selectedSentenceIdx, setSelectedSentenceIdx] = useState<number | null>(null);
  const [selectedWord, setSelectedWord] = useState('');
  const [selectedSentenceText, setSelectedSentenceText] = useState('');

  const [translation, setTranslation] = useState<TranslationResult | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState('');
  const [speakingTarget, setSpeakingTarget] = useState<'word' | 'sentence' | null>(null);
  const [speakingWordTokenId, setSpeakingWordTokenId] = useState<string | null>(null);

  const [showVocabModal, setShowVocabModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);
  const [czechVoiceCount, setCzechVoiceCount] = useState(0);

  const translationCacheRef = useRef<Map<string, TranslationResult>>(new Map());
  const lookupSeqRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(VOCAB_STORAGE_KEY, JSON.stringify(savedVocab));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedVocab]);

  useEffect(() => {
    const syncVoices = () => {
      setCzechVoiceCount(getCzechBrowserVoices().length);
    };
    syncVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener('voiceschanged', syncVoices);
      return () => window.speechSynthesis.removeEventListener('voiceschanged', syncVoices);
    }
  }, []);

  const displayedText = useMemo(() => {
    if (doc.sourceType === 'pdf' && doc.pdfPages && doc.pdfPages.length > 0) {
      if (doc.activePdfPage && doc.activePdfPage > 0) {
        const page = doc.pdfPages.find((p) => p.pageNumber === doc.activePdfPage);
        return page?.text || '';
      }
      return doc.pdfPages.map((p) => p.text).join('\n\n');
    }
    return doc.text;
  }, [doc]);

  const parsedDoc = useMemo(() => parseCzechDocument(displayedText), [displayedText]);

  const activeSentenceTokens = useMemo(() => {
    if (selectedSentenceIdx === null) return [] as WordToken[];
    for (const p of parsedDoc.paragraphs) {
      const found = p.sentences.find((s) => s.index === selectedSentenceIdx);
      if (found) return found.tokens;
    }
    return [] as WordToken[];
  }, [parsedDoc, selectedSentenceIdx]);

  function clearSelection() {
    stopCzechSpeech();
    setSelectedTokenId(null);
    setSelectedSentenceIdx(null);
    setSelectedWord('');
    setSelectedSentenceText('');
    setTranslation(null);
    setTranslateError('');
    setSpeakingTarget(null);
    setSpeakingWordTokenId(null);
    setMobileDetailsOpen(false);
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedWord) {
        clearSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedWord]);

  async function playSpeech(text: string, target: 'word' | 'sentence') {
    if (!text.trim()) return;

    if (target === 'sentence' && speakingTarget === 'sentence') {
      stopCzechSpeech();
      setSpeakingTarget(null);
      setSpeakingWordTokenId(null);
      return;
    }

    setSpeakingTarget(target);
    if (target !== 'sentence') {
      setSpeakingWordTokenId(null);
    }

    try {
      await speakCzech(text, {
        rate: settings.speechRate,
        mode: settings.ttsMode,
        onCharIndex:
          target === 'sentence' && activeSentenceTokens.length > 0
            ? (charIdx) => {
                const tok = findWordTokenAtChar(activeSentenceTokens, charIdx);
                if (tok) {
                  setSpeakingWordTokenId((prev) => (prev === tok.id ? prev : tok.id));
                }
              }
            : undefined,
      });
    } catch {
      // Speech fallback failed quietly
    } finally {
      setSpeakingTarget((curr) => (curr === target ? null : curr));
      if (target === 'sentence') {
        setSpeakingWordTokenId(null);
      }
    }
  }

  async function handleWordClick(token: WordToken, sentenceText: string) {
    if (!token.isWord || !token.cleanWord) return;

    const clean = token.cleanWord;
    setSpeakingWordTokenId(null);
    setSelectedTokenId(token.id);
    setSelectedSentenceIdx(token.sentenceIndex);
    setSelectedWord(clean);
    setSelectedSentenceText(sentenceText);
    setTranslateError('');

    if (settings.autoSpeak) {
      void playSpeech(clean, 'word');
    }

    const cacheKey = `${settings.aiApiKey ? 'ai' : 'std'}::${clean.toLowerCase()}::${sentenceText}`;
    const cached = translationCacheRef.current.get(cacheKey);
    if (cached) {
      setTranslation(cached);
      setTranslating(false);
      return;
    }

    const reqSeq = ++lookupSeqRef.current;
    setTranslating(true);
    setTranslation(null);

    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: clean,
          sentence: sentenceText,
          apiKey: settings.aiApiKey.trim() || undefined,
          provider: settings.aiProvider || undefined,
        }),
      });
      const data = await res.json();
      if (reqSeq !== lookupSeqRef.current) return;

      if (!res.ok) {
        throw new Error(data?.error || 'Translation request failed.');
      }

      translationCacheRef.current.set(cacheKey, data as TranslationResult);
      setTranslation(data as TranslationResult);
    } catch (err) {
      if (reqSeq !== lookupSeqRef.current) return;
      setTranslateError(err instanceof Error ? err.message : 'Could not translate word.');
    } finally {
      if (reqSeq === lookupSeqRef.current) {
        setTranslating(false);
      }
    }
  }

  function handleLoadSample(sampleId: string) {
    const sample = CZECH_SAMPLES.find((s) => s.id === sampleId);
    if (!sample) return;
    clearSelection();
    setImportError('');
    setDoc({
      title: sample.title,
      sourceType: 'sample',
      sourceMeta: sample.level,
      text: sample.text,
    });
  }

  function handleLoadPastedText(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = pasteText.trim();
    if (!trimmed) {
      setImportError('Please paste some Czech text first.');
      return;
    }
    clearSelection();
    setImportError('');
    setDoc({
      title: pasteTitle.trim() || 'Pasted Czech Text',
      sourceType: 'paste',
      sourceMeta: 'Custom Text',
      text: trimmed,
    });
    setShowImporter(false);
  }

  async function handleFetchArticle(e: React.FormEvent) {
    e.preventDefault();
    let target = articleUrl.trim();
    if (!target) {
      setImportError('Please enter a webpage or article URL.');
      return;
    }
    if (!/^https?:\/\//i.test(target)) {
      target = `https://${target}`;
      setArticleUrl(target);
    }

    setImportLoading(true);
    setImportError('');
    try {
      const res = await fetch('/api/fetch-article', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load article.');
      }
      clearSelection();
      setDoc({
        title: data.title || 'Web Article',
        sourceType: 'url',
        sourceMeta: data.siteName || 'Web Article',
        sourceUrl: data.url || target,
        text: data.text,
      });
      setShowImporter(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Could not open webpage.');
    } finally {
      setImportLoading(false);
    }
  }

  async function handlePdfFile(file: File | undefined) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setImportError('Please select a valid .pdf file.');
      return;
    }
    setImportLoading(true);
    setImportError('');
    try {
      const { extractPdfText } = await import('./lib/pdfReader');
      const result = await extractPdfText(file);
      if (result.pages.length === 0) {
        throw new Error(
          'No selectable text was found in this PDF (it may be a scanned image PDF).'
        );
      }
      clearSelection();
      setDoc({
        title: result.title,
        sourceType: 'pdf',
        sourceMeta: `${result.pageCount} ${result.pageCount === 1 ? 'page' : 'pages'}`,
        text: result.pages.map((p) => p.text).join('\n\n'),
        pdfPages: result.pages,
        activePdfPage: result.pages.length > 1 ? 1 : 0,
      });
      setShowImporter(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to parse PDF file.');
    } finally {
      setImportLoading(false);
    }
  }

  const isCurrentWordSaved = useMemo(() => {
    if (!selectedWord) return false;
    return savedVocab.some(
      (item) =>
        item.word.toLowerCase() === selectedWord.toLowerCase() &&
        item.sentence === selectedSentenceText
    );
  }, [savedVocab, selectedWord, selectedSentenceText]);

  function toggleSaveCurrentWord() {
    if (!selectedWord || !translation) return;
    if (isCurrentWordSaved) {
      setSavedVocab((prev) =>
        prev.filter(
          (item) =>
            !(
              item.word.toLowerCase() === selectedWord.toLowerCase() &&
              item.sentence === selectedSentenceText
            )
        )
      );
      return;
    }
    const newItem: SavedVocabItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      word: selectedWord,
      translation: translation.wordTranslation,
      lemma: translation.lemma,
      sentence: selectedSentenceText,
      sentenceTranslation: translation.sentenceTranslation,
      savedAt: Date.now(),
    };
    setSavedVocab((prev) => [newItem, ...prev]);
  }

  function exportVocabCsv() {
    const header = 'Czech Word,Base Form,English Translation,Context Sentence,Sentence Translation\n';
    const escapeCsv = (val: string) => `"${(val || '').replace(/"/g, '""')}"`;
    const rows = savedVocab
      .map((item) =>
        [
          escapeCsv(item.word),
          escapeCsv(item.lemma),
          escapeCsv(item.translation),
          escapeCsv(item.sentence),
          escapeCsv(item.sentenceTranslation),
        ].join(',')
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'czech-vocabulary.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className={`app-shell ${selectedWord ? 'has-mobile-sheet' : ''}`}>
      {/* Top Navigation */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-badge">Č</div>
            <div>
              <div className="brand-title">Česká Čtečka</div>
              <div className="brand-sub">Click any Czech word for translation &amp; pronunciation</div>
            </div>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className={`btn ${showImporter ? 'btn-active' : ''}`}
              onClick={() => setShowImporter((v) => !v)}
            >
              <Plus size={15} />
              <span className="hide-mobile">{showImporter ? 'Hide Input' : 'Load Text / PDF / Link'}</span>
              <span className="show-mobile">{showImporter ? 'Hide' : 'Open'}</span>
            </button>

            <button
              type="button"
              className={`btn ${settings.autoSpeak ? 'btn-active' : ''}`}
              onClick={() => setSettings((s) => ({ ...s, autoSpeak: !s.autoSpeak }))}
              title="Automatically pronounce Czech word when clicked"
            >
              {settings.autoSpeak ? <Volume2 size={15} /> : <VolumeX size={15} />}
              <span className="hide-mobile">Auto-TTS {settings.autoSpeak ? 'On' : 'Off'}</span>
              <span className="show-mobile">TTS</span>
            </button>

            <select
              aria-label="Speech speed"
              className="select-compact"
              value={settings.speechRate}
              onChange={(e) =>
                setSettings((s) => ({ ...s, speechRate: Number(e.target.value) }))
              }
              title="Pronunciation speed"
            >
              <option value={0.75}>0.75× Slow</option>
              <option value={0.92}>0.92× Clear</option>
              <option value={1.0}>1.0× Normal</option>
              <option value={1.15}>1.15× Fast</option>
            </select>

            <button
              type="button"
              className="btn"
              onClick={() => setShowVocabModal(true)}
            >
              <Bookmark size={15} />
              <span className="hide-mobile">Saved ({savedVocab.length})</span>
              <span className="show-mobile">{savedVocab.length}</span>
            </button>

            <button
              type="button"
              className="btn"
              onClick={() => setShowSettingsModal(true)}
              aria-label="Settings"
              title="Reader & AI context settings"
            >
              <Settings size={15} />
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        {/* Source Importer */}
        {showImporter && (
          <section className="importer-card" aria-label="Import Czech text">
            <div className="importer-header">
              <div className="tab-group" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'paste'}
                  className={`tab-btn ${activeTab === 'paste' ? 'active' : ''}`}
                  onClick={() => {
                    setActiveTab('paste');
                    setImportError('');
                  }}
                >
                  <FileText size={15} />
                  Paste Text
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'url'}
                  className={`tab-btn ${activeTab === 'url' ? 'active' : ''}`}
                  onClick={() => {
                    setActiveTab('url');
                    setImportError('');
                  }}
                >
                  <Link2 size={15} />
                  Article / Link
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'pdf'}
                  className={`tab-btn ${activeTab === 'pdf' ? 'active' : ''}`}
                  onClick={() => {
                    setActiveTab('pdf');
                    setImportError('');
                  }}
                >
                  <Upload size={15} />
                  Open PDF
                </button>
              </div>

              <div className="samples-strip">
                <span className="samples-label">Try sample:</span>
                {CZECH_SAMPLES.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    className="sample-pill"
                    onClick={() => handleLoadSample(sample.id)}
                  >
                    {sample.title}
                  </button>
                ))}
              </div>
            </div>

            {activeTab === 'paste' && (
              <form className="form-stack" onSubmit={handleLoadPastedText}>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Optional title (e.g. Czech news excerpt)"
                  value={pasteTitle}
                  onChange={(e) => setPasteTitle(e.target.value)}
                />
                <textarea
                  className="textarea-input"
                  placeholder="Vložte český text zde... (Paste any Czech article, story, or notes here)"
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                />
                <div>
                  <button type="submit" className="btn btn-primary">
                    <BookOpen size={15} />
                    Open in Reader
                  </button>
                </div>
              </form>
            )}

            {activeTab === 'url' && (
              <form className="form-stack" onSubmit={handleFetchArticle}>
                <div className="input-row">
                  <input
                    type="url"
                    className="text-input"
                    style={{ flex: 1 }}
                    placeholder="https://cs.wikipedia.org/wiki/Praha"
                    value={articleUrl}
                    onChange={(e) => setArticleUrl(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={importLoading}
                  >
                    {importLoading ? (
                      <>
                        <Loader2 size={15} />
                        Fetching…
                      </>
                    ) : (
                      <>
                        <Globe size={15} />
                        Fetch Article
                      </>
                    )}
                  </button>
                </div>
                <div className="hint-text">
                  Works on Czech Wikipedia, blogs, and most news articles. Tip: try{' '}
                  <button
                    type="button"
                    className="sample-pill"
                    onClick={() => setArticleUrl('https://cs.wikipedia.org/wiki/Praha')}
                  >
                    cs.wikipedia.org/wiki/Praha
                  </button>
                </div>
              </form>
            )}

            {activeTab === 'pdf' && (
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handlePdfFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <div
                  className={`dropzone ${isDraggingPdf ? 'dragging' : ''}`}
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingPdf(true);
                  }}
                  onDragLeave={() => setIsDraggingPdf(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingPdf(false);
                    void handlePdfFile(e.dataTransfer.files?.[0]);
                  }}
                >
                  {importLoading ? (
                    <p style={{ margin: 0, fontWeight: 500 }}>Extracting Czech text from PDF…</p>
                  ) : (
                    <>
                      <Upload size={22} style={{ color: '#1d4ed8', marginBottom: 6 }} />
                      <div style={{ fontWeight: 600, fontSize: '0.94rem' }}>
                        Drop a Czech PDF here or click to choose a file
                      </div>
                      <div className="hint-text" style={{ marginTop: 4 }}>
                        Parsed 100% locally in your browser — nothing is uploaded.
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {importError && <div className="error-banner">{importError}</div>}
          </section>
        )}

        {/* Reader + Inspector Workspace */}
        <section className="workspace-grid">
          {/* Interactive Czech Document */}
          <article className="reader-card">
            <div className="reader-meta">
              <div>
                <h1 className="doc-title">{doc.title}</h1>
                <div className="doc-subtitle">
                  <span>{doc.sourceMeta}</span>
                  <span>•</span>
                  <span>{parsedDoc.wordCount} words</span>
                  {doc.sourceUrl && (
                    <>
                      <span>•</span>
                      <a href={doc.sourceUrl} target="_blank" rel="noreferrer">
                        Original article ↗
                      </a>
                    </>
                  )}
                </div>
                {!selectedWord && (
                  <div className="mobile-tap-hint">
                    Tap any Czech word for translation &amp; pronunciation
                  </div>
                )}
              </div>

              {doc.sourceType === 'pdf' && doc.pdfPages && doc.pdfPages.length > 1 && (
                <div className="pdf-pager">
                  <button
                    type="button"
                    className="btn"
                    disabled={!doc.activePdfPage || doc.activePdfPage <= 1}
                    onClick={() => {
                      clearSelection();
                      setDoc((d) => ({
                        ...d,
                        activePdfPage: Math.max(1, (d.activePdfPage || 1) - 1),
                      }));
                    }}
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <span style={{ fontSize: '0.82rem', fontWeight: 500, minWidth: 74, textAlign: 'center' }}>
                    {doc.activePdfPage && doc.activePdfPage > 0
                      ? `Page ${doc.activePdfPage} / ${doc.pdfPages.length}`
                      : `All ${doc.pdfPages.length} pages`}
                  </span>
                  <button
                    type="button"
                    className="btn"
                    disabled={!doc.activePdfPage || doc.activePdfPage >= doc.pdfPages.length}
                    onClick={() => {
                      clearSelection();
                      setDoc((d) => ({
                        ...d,
                        activePdfPage: Math.min(
                          d.pdfPages?.length || 1,
                          (d.activePdfPage || 1) + 1
                        ),
                      }));
                    }}
                  >
                    <ChevronRight size={15} />
                  </button>
                  <button
                    type="button"
                    className={`btn ${doc.activePdfPage === 0 ? 'btn-active' : ''}`}
                    onClick={() => {
                      clearSelection();
                      setDoc((d) => ({
                        ...d,
                        activePdfPage: d.activePdfPage === 0 ? 1 : 0,
                      }));
                    }}
                  >
                    {doc.activePdfPage === 0 ? 'Single Page' : 'All Pages'}
                  </button>
                </div>
              )}
            </div>

            <div className="reader-body" style={{ fontSize: `${settings.fontSize}px` }}>
              {parsedDoc.paragraphs.map((paragraph) => (
                <p key={paragraph.index} className="reader-paragraph">
                  {paragraph.sentences.map((sentence, idx) => {
                    const isSentenceActive = selectedSentenceIdx === sentence.index;
                    return (
                      <React.Fragment key={sentence.index}>
                        <span
                          className={`reader-sentence ${
                            isSentenceActive ? 'active-sentence' : ''
                          }`}
                        >
                          {sentence.tokens.map((token) =>
                            token.isWord ? (
                              <span
                                key={token.id}
                                role="button"
                                tabIndex={0}
                                className={`word-token ${
                                  selectedTokenId === token.id ? 'selected-word' : ''
                                } ${
                                  speakingWordTokenId === token.id ? 'speaking-word' : ''
                                }`}
                                onClick={() => void handleWordClick(token, sentence.text)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    void handleWordClick(token, sentence.text);
                                  }
                                }}
                              >
                                {token.text}
                              </span>
                            ) : (
                              <React.Fragment key={token.id}>{token.text}</React.Fragment>
                            )
                          )}
                        </span>
                        {idx < paragraph.sentences.length - 1 ? ' ' : ''}
                      </React.Fragment>
                    );
                  })}
                </p>
              ))}
            </div>
          </article>

          {/* Sticky Translation & Pronunciation Inspector */}
          <aside
            className={`inspector-sticky ${!selectedWord ? 'inspector-empty-state' : ''}`}
            aria-label="Word translation and pronunciation"
          >
            <div className={`inspector-card ${mobileDetailsOpen ? 'is-expanded' : ''}`}>
              {!selectedWord ? (
                <div className="inspector-empty">
                  <BookOpen size={28} style={{ color: '#1d4ed8' }} />
                  <h3>Tap any Czech word</h3>
                  <p>
                    Click any word in the text to hear its Czech pronunciation, see its English
                    meaning, and read the full sentence translated in context.
                  </p>
                </div>
              ) : (
                <div>
                  <div className="word-header">
                    <div className="word-title-wrap">
                      <div className="word-czech-row">
                        <span className="word-czech">{selectedWord}</span>
                        {translation && (
                          <span className="word-inline-translation">
                            → {translation.wordTranslation}
                          </span>
                        )}
                      </div>
                      {translation && (
                        <div className="word-meta-row">
                          {translation.partOfSpeech && (
                            <span className="badge">{translation.partOfSpeech}</span>
                          )}
                          {translation.lemma &&
                            translation.lemma.toLowerCase() !== selectedWord.toLowerCase() && (
                              <span className="badge badge-accent">
                                base: {translation.lemma}
                              </span>
                            )}
                          {translation.source === 'ai-context' && (
                            <span className="badge badge-accent">
                              <Sparkles size={11} style={{ marginRight: 3 }} />
                              AI Context
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="word-actions">
                      <button
                        type="button"
                        className={`icon-btn ${speakingTarget === 'word' ? 'speaking' : ''}`}
                        onClick={() => void playSpeech(selectedWord, 'word')}
                        title="Pronounce Czech word"
                        aria-label="Pronounce Czech word"
                      >
                        <Volume2 size={16} />
                      </button>
                      <button
                        type="button"
                        className={`icon-btn ${isCurrentWordSaved ? 'saved' : ''}`}
                        onClick={toggleSaveCurrentWord}
                        disabled={!translation}
                        title={isCurrentWordSaved ? 'Saved to vocabulary' : 'Save word'}
                        aria-label="Save word to vocabulary"
                      >
                        {isCurrentWordSaved ? <Check size={16} /> : <Bookmark size={16} />}
                      </button>
                      {translation && (
                        <button
                          type="button"
                          className="icon-btn show-mobile-grid"
                          onClick={() => setMobileDetailsOpen((v) => !v)}
                          title={mobileDetailsOpen ? 'Show less' : 'More details'}
                          aria-label={mobileDetailsOpen ? 'Show less details' : 'Show more details'}
                        >
                          {mobileDetailsOpen ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon-btn close-inspector-btn"
                        onClick={clearSelection}
                        title="Close translation"
                        aria-label="Close translation"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>

                  {translating ? (
                    <p className="loading-pulse" style={{ marginTop: 8, marginBottom: 2 }}>
                      Translating word &amp; sentence context…
                    </p>
                  ) : translateError ? (
                    <div className="error-banner">{translateError}</div>
                  ) : translation ? (
                    <>
                      <div className="translation-primary hide-mobile">
                        {translation.wordTranslation}
                      </div>
                      <div className={`mobile-collapsible ${mobileDetailsOpen ? 'is-open' : ''}`}>
                        {translation.grammarNote && (
                          <p className="grammar-note">{translation.grammarNote}</p>
                        )}
                        {translation.definitions.length > 0 && (
                          <ul className="alt-defs">
                            {translation.definitions.map((def, i) => (
                              <li key={i}>{def}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="divider" />

                      <div className="context-box">
                        <div className="context-top">
                          <span className="context-label">Context Sentence</span>
                          <button
                            type="button"
                            className={`btn ${speakingTarget === 'sentence' ? 'btn-active' : ''}`}
                            style={{ padding: '0.24rem 0.52rem', fontSize: '0.76rem' }}
                            onClick={() => void playSpeech(selectedSentenceText, 'sentence')}
                          >
                            {speakingTarget === 'sentence' ? (
                              <>
                                <Square size={11} />
                                Stop
                              </>
                            ) : (
                              <>
                                <Volume2 size={13} />
                                Listen
                              </>
                            )}
                          </button>
                        </div>
                        <p className={`context-cs mobile-collapsible ${mobileDetailsOpen ? 'is-open' : ''}`}>
                          {activeSentenceTokens.length > 0
                            ? activeSentenceTokens.map((tok) =>
                                tok.isWord ? (
                                  <span
                                    key={tok.id}
                                    className={`context-word ${
                                      selectedTokenId === tok.id ? 'selected-word' : ''
                                    } ${
                                      speakingWordTokenId === tok.id ? 'speaking-word' : ''
                                    }`}
                                  >
                                    {tok.text}
                                  </span>
                                ) : (
                                  <React.Fragment key={tok.id}>{tok.text}</React.Fragment>
                                )
                              )
                            : highlightWordInSentence(selectedSentenceText, selectedWord)}
                        </p>
                        <p className="context-en">
                          {translation.sentenceTranslation || 'Sentence translation unavailable.'}
                        </p>
                      </div>
                    </>
                  ) : null}
                </div>
              )}
            </div>
          </aside>
        </section>
      </main>

      {/* Saved Vocabulary Modal */}
      {showVocabModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowVocabModal(false);
          }}
        >
          <div className="modal-card">
            <div className="modal-header">
              <h3>Saved Czech Vocabulary ({savedVocab.length})</h3>
              <div style={{ display: 'flex', gap: '0.45rem' }}>
                {savedVocab.length > 0 && (
                  <button type="button" className="btn" onClick={exportVocabCsv}>
                    <Download size={14} />
                    CSV
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setShowVocabModal(false)}
                  aria-label="Close"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {savedVocab.length === 0 ? (
              <p className="hint-text">
                No saved words yet. Click any word while reading and press the bookmark button to
                save it here.
              </p>
            ) : (
              <div className="vocab-list">
                {savedVocab.map((item) => (
                  <div key={item.id} className="vocab-item">
                    <div>
                      <div>
                        <span className="vocab-word">{item.word}</span>
                        {item.lemma && item.lemma.toLowerCase() !== item.word.toLowerCase() && (
                          <span className="hint-text"> ({item.lemma})</span>
                        )}{' '}
                        → <span className="vocab-trans">{item.translation}</span>
                      </div>
                      <div className="vocab-ctx">{item.sentence}</div>
                      {item.sentenceTranslation && (
                        <div className="vocab-ctx" style={{ fontStyle: 'italic' }}>
                          {item.sentenceTranslation}
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '0.3rem', flexShrink: 0 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => void playSpeech(item.word, 'word')}
                        title="Pronounce"
                      >
                        <Volume2 size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() =>
                          setSavedVocab((prev) => prev.filter((v) => v.id !== item.id))
                        }
                        title="Remove"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettingsModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSettingsModal(false);
          }}
        >
          <div className="modal-card">
            <div className="modal-header">
              <h3>Reader &amp; Pronunciation Settings</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowSettingsModal(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="form-stack" style={{ gap: '1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: 4 }}>
                  Reading Font Size ({settings.fontSize}px)
                </label>
                <input
                  type="range"
                  min={15}
                  max={25}
                  value={settings.fontSize}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, fontSize: Number(e.target.value) }))
                  }
                  style={{ width: '100%' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: 4 }}>
                  Czech Voice Engine
                </label>
                <select
                  className="text-input"
                  value={settings.ttsMode}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, ttsMode: e.target.value as TtsEngineMode }))
                  }
                >
                  <option value="auto">
                    Auto ({czechVoiceCount > 0 ? 'Browser Czech Voice detected' : 'Uses Cloud Czech MP3 fallback'})
                  </option>
                  <option value="cloud">Cloud Czech MP3 Audio (Consistent on all devices)</option>
                  <option value="browser" disabled={czechVoiceCount === 0}>
                    Browser Speech Synthesis ({czechVoiceCount} Czech voices found)
                  </option>
                </select>
              </div>

              <div className="divider" style={{ margin: '0.25rem 0' }} />

              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: 4 }}>
                  Optional AI Context Key (Gemini or OpenAI)
                </label>
                <p className="hint-text" style={{ marginTop: 0, marginBottom: 8 }}>
                  Leave blank to use the free built-in Wiktionary + MyMemory dictionary &amp; sentence
                  translator. Add a key here (saved only in your browser) for deep grammar-aware
                  word translations in context.
                </p>
                <div className="input-row">
                  <select
                    className="select-compact"
                    value={settings.aiProvider}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        aiProvider: e.target.value as AppSettings['aiProvider'],
                      }))
                    }
                  >
                    <option value="">Auto-detect</option>
                    <option value="gemini">Gemini</option>
                    <option value="openai">OpenAI</option>
                  </select>
                  <input
                    type="password"
                    className="text-input"
                    style={{ flex: 1 }}
                    placeholder="Optional API key (AIza... or sk-...)"
                    value={settings.aiApiKey}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, aiApiKey: e.target.value }))
                    }
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
