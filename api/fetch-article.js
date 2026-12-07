import { parseHTML } from 'linkedom';
import { Readability } from '@mozilla/readability';
import dns from 'node:dns/promises';
import net from 'node:net';

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80')
    );
  }
  return true;
}

async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Please enter a valid web URL (starting with https:// or http://).');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Local or internal addresses cannot be fetched.');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new Error('Private IP addresses cannot be fetched.');
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Could not resolve that hostname.');
  }
  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error('Private network addresses cannot be fetched.');
    }
  }
  return parsed;
}

function splitParagraphs(text) {
  return text
    .split(/\n{2,}|\r\n\r\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const input = req.method === 'POST' ? req.body || {} : req.query || {};
  const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';

  if (!rawUrl) {
    return res.status(400).json({ error: 'Missing url parameter.' });
  }

  try {
    const safeUrl = await assertSafePublicUrl(rawUrl);

    const response = await fetch(safeUrl.toString(), {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; CeskaCtecka/1.0; +https://vercel.com) AppleWebKit/537.36',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
        'Accept-Language': 'cs,en;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      return res.status(422).json({
        error: `Could not fetch article (HTTP ${response.status}). Some sites block automated readers — try copying the text and pasting it.`,
      });
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();

    if (contentType.includes('application/pdf')) {
      return res.status(415).json({
        error: 'This URL points directly to a PDF file. Download it and open it with the PDF tab.',
      });
    }

    const rawText = await response.text();
    if (!rawText || rawText.trim().length === 0) {
      return res.status(422).json({ error: 'The webpage returned empty content.' });
    }

    if (contentType.includes('text/plain')) {
      const paragraphs = splitParagraphs(rawText);
      return res.status(200).json({
        title: safeUrl.hostname,
        byline: '',
        siteName: safeUrl.hostname,
        url: response.url || safeUrl.toString(),
        paragraphs,
        text: paragraphs.join('\n\n'),
      });
    }

    const { document } = parseHTML(rawText);
    // Ensure Readability has a documentURI for relative URL resolution
    Object.defineProperty(document, 'documentURI', {
      value: response.url || safeUrl.toString(),
      configurable: true,
    });

    const reader = new Readability(document);
    const article = reader.parse();

    let title = article?.title || document.title || safeUrl.hostname;
    let paragraphs = [];

    if (article?.content) {
      const { document: contentDoc } = parseHTML(article.content);
      const blocks = Array.from(contentDoc.querySelectorAll('p, h1, h2, h3, h4, li, blockquote'));
      paragraphs = blocks
        .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
        .filter((line) => line.length > 1);
    }

    if (paragraphs.length === 0 && article?.textContent) {
      paragraphs = splitParagraphs(article.textContent);
    }

    if (paragraphs.length === 0) {
      const fallbackBlocks = Array.from(document.querySelectorAll('p, h1, h2, h3'));
      paragraphs = fallbackBlocks
        .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
        .filter((line) => line.length > 20);
    }

    if (paragraphs.length === 0) {
      return res.status(422).json({
        error: 'Could not extract readable article text from this page. Try pasting the text directly.',
      });
    }

    // Deduplicate adjacent identical paragraphs
    const deduped = paragraphs.filter((p, idx) => idx === 0 || p !== paragraphs[idx - 1]);

    return res.status(200).json({
      title: title.trim(),
      byline: article?.byline?.trim() || '',
      siteName: article?.siteName?.trim() || safeUrl.hostname,
      url: response.url || safeUrl.toString(),
      paragraphs: deduped,
      text: deduped.join('\n\n'),
    });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to extract article.',
    });
  }
}
