import type { IncomingMessage, ServerResponse } from 'node:http';

const ARCHIVE_HOST = 'https://archive.org';
const IDENTIFIER_RE = /^[A-Za-z0-9._-]{1,120}$/;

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
    const torrentUrl = `${ARCHIVE_HOST}/download/${encodeURIComponent(identifier)}/${encodeURIComponent(identifier)}_archive.torrent`;
    const response = await fetch(torrentUrl, {
      headers: { 'User-Agent': 'SeedShelf/2.0' },
    });
    if (!response.ok) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Torrent file unavailable' }));
      return;
    }

    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) {
      res.statusCode = 413;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Torrent file exceeds maximum size' }));
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/x-bittorrent');
    res.setHeader('Content-Disposition', `attachment; filename="${identifier}.torrent"`);
    res.end(buf);
  } catch {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Torrent file unavailable' }));
  }
}
