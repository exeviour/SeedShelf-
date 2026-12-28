import type { IncomingMessage, ServerResponse } from 'node:http';

const ARCHIVE_HOST = 'https://archive.org';
const IDENTIFIER_RE = /^[A-Za-z0-9._-]{1,120}$/;
const TRACKERS = [
  'https://bt1.archive.org:6969/announce',
  'https://bt2.archive.org:6969/announce',
  'udp://tracker.opentrackr.org:1337/announce',
];

function getIdentifier(req: IncomingMessage): string {
  const q = (req as { query?: Record<string, string | string[]> }).query?.identifier;
  if (typeof q === 'string') return q;
  if (Array.isArray(q) && q[0]) return q[0];
  const url = new URL(req.url || '/', 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);
  return decodeURIComponent(parts[2] || '');
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const identifier = getIdentifier(req);
  if (!IDENTIFIER_RE.test(identifier)) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Invalid identifier' }));
    return;
  }

  try {
    const response = await fetch(`${ARCHIVE_HOST}/metadata/${encodeURIComponent(identifier)}`, {
      headers: { 'User-Agent': 'SeedShelf/2.0' },
    });
    if (!response.ok) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Magnet link unavailable' }));
      return;
    }

    const metaJson = (await response.json()) as {
      metadata?: Record<string, unknown>;
      files?: Array<Record<string, unknown>>;
    };
    const meta = metaJson.metadata || {};
    const rawTitle = Array.isArray(meta.title) ? meta.title[0] : meta.title;
    const title = typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle.trim() : identifier;
    const files = Array.isArray(metaJson.files) ? metaJson.files : [];
    const entry = files.find((f) => typeof f.btih === 'string' && f.btih.length >= 32);

    if (!entry || typeof entry.btih !== 'string') {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Magnet link unavailable for this archive' }));
      return;
    }

    const infohash = entry.btih.toLowerCase();
    const params = new URLSearchParams();
    params.set('xt', `urn:btih:${infohash}`);
    params.set('dn', title);
    for (const tr of TRACKERS) params.append('tr', tr);
    const magnet = `magnet:?${params.toString().replace(/xt=urn%3Abtih%3A/i, 'xt=urn:btih:')}`;

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=1200');
    res.end(JSON.stringify({ magnet, infohash }));
  } catch {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Magnet link unavailable' }));
  }
}
