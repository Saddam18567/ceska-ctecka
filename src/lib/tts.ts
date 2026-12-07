export type TtsEngineMode = 'auto' | 'browser' | 'cloud';

let activeAudio: HTMLAudioElement | null = null;
let activeRafId: number | null = null;
let playbackToken = 0;

function cancelAnimationLoop() {
  if (activeRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(activeRafId);
    activeRafId = null;
  }
}

export function getCzechBrowserVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return [];
  }
  const voices = window.speechSynthesis.getVoices();
  return voices.filter((v) => v.lang.toLowerCase().startsWith('cs'));
}

export function stopCzechSpeech(): void {
  playbackToken++;
  cancelAnimationLoop();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.src = '';
    activeAudio = null;
  }
}

interface TextChunk {
  text: string;
  startOffset: number;
}

function splitForCloudTts(text: string, maxLen = 175): TextChunk[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [{ text: clean, startOffset: 0 }];

  const chunks: TextChunk[] = [];
  let cursor = 0;
  while (cursor < clean.length) {
    const remaining = clean.slice(cursor);
    if (remaining.length <= maxLen) {
      chunks.push({ text: remaining, startOffset: cursor });
      break;
    }
    const slice = remaining.slice(0, maxLen);
    let splitIdx = Math.max(slice.lastIndexOf(','), slice.lastIndexOf(';'), slice.lastIndexOf(' '));
    if (splitIdx < 40) splitIdx = maxLen;
    chunks.push({ text: remaining.slice(0, splitIdx).trimEnd(), startOffset: cursor });
    cursor += splitIdx;
    while (cursor < clean.length && clean[cursor] === ' ') cursor++;
  }
  return chunks;
}

interface WeightedPoint {
  charIndex: number;
  cumWeight: number;
}

function buildWeightedTimeline(text: string): { points: WeightedPoint[]; totalWeight: number } {
  const points: WeightedPoint[] = [];
  let cumWeight = 0;

  for (let i = 0; i < text.length; i++) {
    points.push({ charIndex: i, cumWeight });
    const ch = text[i];
    if (/[.,!?;:]/.test(ch)) {
      cumWeight += 3.2;
    } else if (/\s/.test(ch)) {
      cumWeight += 0.35;
    } else {
      cumWeight += 1.0;
    }
  }

  return { points, totalWeight: Math.max(cumWeight, 1) };
}

function mapProgressToCharIndex(
  timeline: { points: WeightedPoint[]; totalWeight: number },
  progress: number
): number {
  const clamped = Math.max(0, Math.min(0.999, progress));
  const target = clamped * timeline.totalWeight;
  let result = 0;
  for (const pt of timeline.points) {
    if (pt.cumWeight <= target) {
      result = pt.charIndex;
    } else {
      break;
    }
  }
  return result;
}

async function speakWithCloudTts(
  text: string,
  rate: number,
  token: number,
  onCharIndex?: (charIndex: number) => void
): Promise<void> {
  const chunks = splitForCloudTts(text);
  for (const chunk of chunks) {
    if (token !== playbackToken) return;
    const timeline = buildWeightedTimeline(chunk.text);

    await new Promise<void>((resolve, reject) => {
      const audio = new Audio(`/api/tts?text=${encodeURIComponent(chunk.text)}`);
      audio.playbackRate = rate;
      activeAudio = audio;

      const tick = () => {
        if (token !== playbackToken || activeAudio !== audio) return;
        if (onCharIndex && Number.isFinite(audio.duration) && audio.duration > 0) {
          const progress = audio.currentTime / audio.duration;
          const localIdx = mapProgressToCharIndex(timeline, progress);
          onCharIndex(chunk.startOffset + localIdx);
        }
        activeRafId = requestAnimationFrame(tick);
      };

      const cleanup = () => {
        cancelAnimationLoop();
        if (activeAudio === audio) activeAudio = null;
      };

      audio.onplay = () => {
        if (onCharIndex && token === playbackToken) {
          onCharIndex(chunk.startOffset);
          cancelAnimationLoop();
          activeRafId = requestAnimationFrame(tick);
        }
      };

      audio.onended = () => {
        cleanup();
        resolve();
      };
      audio.onerror = () => {
        cleanup();
        reject(new Error('Cloud TTS audio failed to load.'));
      };
      audio.play().catch((err) => {
        cleanup();
        reject(err);
      });
    });
  }
}

function speakWithBrowserTts(
  text: string,
  rate: number,
  voice: SpeechSynthesisVoice,
  token: number,
  onCharIndex?: (charIndex: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (token !== playbackToken) {
      resolve();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang || 'cs-CZ';
    utterance.rate = rate;

    let boundaryFired = false;
    const timeline = buildWeightedTimeline(text);
    // Estimated duration fallback in ms when browser voice doesn't emit word boundaries
    const estDurationMs = Math.max(450, (timeline.totalWeight / (13.5 * rate)) * 1000);
    let startedAt = 0;

    const tickFallback = () => {
      if (token !== playbackToken || boundaryFired || !onCharIndex) return;
      const elapsed = performance.now() - startedAt;
      const progress = Math.min(0.96, elapsed / estDurationMs);
      onCharIndex(mapProgressToCharIndex(timeline, progress));
      if (progress < 0.96) {
        activeRafId = requestAnimationFrame(tickFallback);
      }
    };

    utterance.onstart = () => {
      if (token !== playbackToken) return;
      startedAt = performance.now();
      if (onCharIndex) {
        onCharIndex(0);
        cancelAnimationLoop();
        activeRafId = requestAnimationFrame(tickFallback);
      }
    };

    utterance.onboundary = (event) => {
      if (token !== playbackToken || !onCharIndex) return;
      if (typeof event.charIndex === 'number' && (event.name === 'word' || event.charIndex >= 0)) {
        boundaryFired = true;
        cancelAnimationLoop();
        onCharIndex(event.charIndex);
      }
    };

    utterance.onend = () => {
      cancelAnimationLoop();
      resolve();
    };
    utterance.onerror = () => {
      cancelAnimationLoop();
      reject(new Error('Browser speech synthesis error.'));
    };
    window.speechSynthesis.speak(utterance);
  });
}

export async function speakCzech(
  text: string,
  options: {
    rate?: number;
    mode?: TtsEngineMode;
    onCharIndex?: (charIndex: number) => void;
  } = {}
): Promise<'browser' | 'cloud'> {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'cloud';

  stopCzechSpeech();
  const token = playbackToken;
  const rate = options.rate ?? 0.92;
  const mode = options.mode ?? 'auto';

  const czechVoices = getCzechBrowserVoices();
  const preferredVoice =
    czechVoices.find((v) => !v.localService) || czechVoices[0] || null;

  if (mode === 'browser' && preferredVoice) {
    await speakWithBrowserTts(clean, rate, preferredVoice, token, options.onCharIndex);
    return 'browser';
  }

  if (mode === 'auto' && preferredVoice) {
    try {
      await speakWithBrowserTts(clean, rate, preferredVoice, token, options.onCharIndex);
      return 'browser';
    } catch {
      // Fallback seamlessly to Cloud MP3 TTS
    }
  }

  await speakWithCloudTts(clean, rate, token, options.onCharIndex);
  return 'cloud';
}
