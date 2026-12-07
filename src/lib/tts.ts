export type TtsEngineMode = 'auto' | 'browser' | 'cloud';

let activeAudio: HTMLAudioElement | null = null;
let playbackToken = 0;

export function getCzechBrowserVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return [];
  }
  const voices = window.speechSynthesis.getVoices();
  return voices.filter((v) => v.lang.toLowerCase().startsWith('cs'));
}

export function stopCzechSpeech(): void {
  playbackToken++;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.src = '';
    activeAudio = null;
  }
}

function splitForCloudTts(text: string, maxLen = 175): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const chunks: string[] = [];
  let remaining = clean;
  while (remaining.length > maxLen) {
    const slice = remaining.slice(0, maxLen);
    let splitIdx = Math.max(slice.lastIndexOf(','), slice.lastIndexOf(';'), slice.lastIndexOf(' '));
    if (splitIdx < 40) splitIdx = maxLen;
    chunks.push(remaining.slice(0, splitIdx).trim());
    remaining = remaining.slice(splitIdx).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

async function speakWithCloudTts(text: string, rate: number, token: number): Promise<void> {
  const chunks = splitForCloudTts(text);
  for (const chunk of chunks) {
    if (token !== playbackToken) return;
    await new Promise<void>((resolve, reject) => {
      const audio = new Audio(`/api/tts?text=${encodeURIComponent(chunk)}`);
      audio.playbackRate = rate;
      activeAudio = audio;

      audio.onended = () => {
        if (activeAudio === audio) activeAudio = null;
        resolve();
      };
      audio.onerror = () => {
        if (activeAudio === audio) activeAudio = null;
        reject(new Error('Cloud TTS audio failed to load.'));
      };
      audio.play().catch((err) => {
        if (activeAudio === audio) activeAudio = null;
        reject(err);
      });
    });
  }
}

function speakWithBrowserTts(
  text: string,
  rate: number,
  voice: SpeechSynthesisVoice,
  token: number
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
    utterance.onend = () => resolve();
    utterance.onerror = () => reject(new Error('Browser speech synthesis error.'));
    window.speechSynthesis.speak(utterance);
  });
}

export async function speakCzech(
  text: string,
  options: { rate?: number; mode?: TtsEngineMode } = {}
): Promise<'browser' | 'cloud'> {
  const clean = text.trim();
  if (!clean) return 'cloud';

  stopCzechSpeech();
  const token = playbackToken;
  const rate = options.rate ?? 0.92;
  const mode = options.mode ?? 'auto';

  const czechVoices = getCzechBrowserVoices();
  const preferredVoice =
    czechVoices.find((v) => !v.localService) || czechVoices[0] || null;

  if (mode === 'browser' && preferredVoice) {
    await speakWithBrowserTts(clean, rate, preferredVoice, token);
    return 'browser';
  }

  if (mode === 'auto' && preferredVoice) {
    try {
      await speakWithBrowserTts(clean, rate, preferredVoice, token);
      return 'browser';
    } catch {
      // Fallback seamlessly to Cloud MP3 TTS
    }
  }

  await speakWithCloudTts(clean, rate, token);
  return 'cloud';
}
