# Česká Čtečka — Lightweight Czech Interactive Reader

A lightweight, Vercel-ready web app for reading Czech texts with instant **word-by-word English translation**, **Czech TTS pronunciation**, and **context-based sentence translation**.

## Features

- **3 Ways to Open Czech Text**:
  - **Open PDF**: Client-side PDF parsing via `pdfjs-dist` (supports multi-page navigation or all-pages view; files never leave your browser).
  - **Web Article / Link**: Server-side extraction via `/api/fetch-article` using `@mozilla/readability` + `linkedom`.
  - **Paste Text** (plus 3 built-in Czech starter texts).
- **Click-to-Translate & Pronounce**:
  - Click any Czech word to highlight it and its containing sentence.
  - Plays Czech pronunciation immediately (`Auto-TTS`), using a Czech browser voice when available or seamlessly falling back to `/api/tts` Czech MP3 audio.
  - Shows English word translation, part of speech, base dictionary form (`lemma`), and grammar note via Wiktionary + MyMemory.
  - Translates the full surrounding Czech sentence in context (with one-click sentence audio playback).
  - Optional AI Context Mode in Settings (supports user-supplied or environment `GEMINI_API_KEY` / `OPENAI_API_KEY`).
- **Saved Vocabulary**: Bookmark words with their context sentences and export to CSV for Anki/flashcards.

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
