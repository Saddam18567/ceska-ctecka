export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const rawText = typeof req.query?.text === 'string' ? req.query.text.trim() : '';
  if (!rawText) {
    return res.status(400).json({ error: 'Missing text parameter.' });
  }

  // Google Translate TTS accepts up to ~200 chars reliably
  let text = rawText.replace(/\s+/g, ' ');
  if (text.length > 200) {
    const sliced = text.slice(0, 200);
    const lastSpace = sliced.lastIndexOf(' ');
    text = lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced;
  }

  try {
    const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text)}&tl=cs&client=tw-ob`;
    const response = await fetch(ttsUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Referer: 'https://translate.google.com/',
      },
      signal: AbortSignal.timeout(6000),
    });

    if (!response.ok) {
      return res.status(502).json({ error: `TTS upstream returned ${response.status}` });
    }

    const arrayBuffer = await response.arrayBuffer();
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(Buffer.from(arrayBuffer));
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'TTS synthesis failed.',
    });
  }
}
