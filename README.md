# Česká Čtečka — Lightweight Czech Interactive Reader

**Live App:** https://ceska-ctecka-azure.vercel.app/

A lightweight, mobile-friendly, Vercel-hosted web app for reading Czech texts with instant **word-by-word English translation**, **Czech TTS pronunciation**, **karaoke-style live word highlighting during sentence playback**, and **context-based sentence translation**.

## Features

- **3 Ways to Open Czech Text**:
  - **Open PDF**: Client-side PDF parsing via `pdfjs-dist` (supports multi-page navigation or all-pages view; files are parsed locally in your browser and never uploaded).
  - **Web Article / Link**: Server-side extraction via `/api/fetch-article` using `@mozilla/readability` + `linkedom`.
  - **Paste Text**: Paste any Czech text directly, or try one of 3 built-in Czech starter texts.
- **Click-to-Translate & Pronounce**:
  - Click any Czech word to highlight it and its containing sentence.
  - Plays Czech pronunciation immediately (`Auto-TTS`), using a native Czech browser voice when available or seamlessly falling back to `/api/tts` Czech MP3 audio.
  - Shows English word translation, part of speech, base dictionary form (`lemma`), and grammar/inflection notes via **Wiktionary + MyMemory** (no API keys required).
  - Translates the full surrounding Czech sentence in context.
  - **Live Word Highlighting on Sentence Playback**: Click **Listen** on a context sentence and watch the word highlighter move across each Czech word as it is spoken (works with both Web Speech API and Cloud MP3 fallback).
  - **Optional AI Context Mode** in Settings: Add a personal Gemini or OpenAI API key (stored in your browser) or set `GEMINI_API_KEY` / `OPENAI_API_KEY` on Vercel for deep grammar-aware contextual explanations.
- **Mobile-Friendly Reader**:
  - Full-screen distraction-free reading on phones; tapping a word opens a compact, dismissible bottom bar showing the word meaning, pronunciation, and context sentence translation.
- **Saved Vocabulary**: Bookmark words with their context sentences and export them as CSV (`czech-vocabulary.csv`) for Anki or flashcards.

## Tech Stack

- **Frontend:** React 19 + TypeScript + Vite
- **PDF Parsing:** `pdfjs-dist` (lazy-loaded client-side)
- **Serverless API (`/api/*`):** Vercel Node.js functions (`@mozilla/readability` + `linkedom`, Wiktionary + MyMemory translation, and `/api/tts` Czech audio proxy)

## Local Development

```bash
npm install
npm run dev
```

## Deploy to Vercel

Push to GitHub and import into Vercel, or deploy directly with the Vercel CLI:

```bash
npx vercel
```

Optionally configure `GEMINI_API_KEY` or `OPENAI_API_KEY` in Vercel Environment Variables if you want AI-powered contextual grammar notes enabled by default.
