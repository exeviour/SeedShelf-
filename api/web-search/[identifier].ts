import type { IncomingMessage, ServerResponse } from 'node:http';

const ARCHIVE_HOST = 'https://archive.org';
const IDENTIFIER_RE = /^[A-Za-z0-9._-]{1,120}$/;
const TRACKERS = [
  'https://bt1.archive.org:6969/announce',
  'https://bt2.archive.org:6969/announce',
  'udp://tracker.opentrackr.org:1337/announce',
];

function mapMediatypeToCategory(mt: string): string {
  switch (mt) {
    case 'software':
      return 'Software';
    case 'texts':
      return 'Documents/Books (public domain)';
    case 'audio':
      return 'Audio (CC)';
    case 'movies':
      return 'Video (CC)';
    case 'image':
      return 'Images';
    case 'data':
      return 'Archives/Datasets';
    default:
      return 'Other';
  }
}

function buildMagnet(infohash: string, title: string): string {
  const params = new URLSearchParams();
  params.set('xt', `urn:btih:${infohash}`);
  if (title) params.set('dn', title);
  for (const tr of TRACKERS) params.append('tr', tr);
  return `magnet:?${params.toString().replace(/xt=urn%3Abtih%3A/i, 'xt=urn:btih:')}`;
}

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
      res.statusCode = response.status === 404 ? 404 : 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Archive item not found' }));
      return;
    }

    const metaJson = (await response.json()) as {
      metadata?: Record<string, unknown>;
      files?: Array<Record<string, unknown>>;
      item_size?: number;
    };
    const meta = metaJson.metadata || {};
    const rawTitle = Array.isArray(meta.title) ? meta.title[0] : meta.title;
    const title = typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle.trim() : identifier;
    const mediatype = typeof meta.mediatype === 'string' ? meta.mediatype : 'other';
    const rawDesc = Array.isArray(meta.description) ? meta.description[0] : meta.description;
    const description = typeof rawDesc === 'string' ? rawDesc.replace(/<[^>]+>/g, ' ').trim().slice(0, 3000) : '';
    const publicdate = typeof meta.publicdate === 'string' ? meta.publicdate : '';

    const rawFiles = Array.isArray(metaJson.files) ? metaJson.files : [];
    const torrentEntry = rawFiles.find((f) => typeof f.btih === 'string' && f.btih.length >= 32);
    const infohash = torrentEntry && typeof torrentEntry.btih === 'string' ? torrentEntry.btih.toLowerCase() : null;
    const magnet = infohash ? buildMagnet(infohash, title) : null;

    let totalSize = Number(metaJson.item_size || 0);
    const directFiles = rawFiles
      .filter((f) => {
        const name = typeof f.name === 'string' ? f.name : '';
        return name && !name.endsWith('_meta.xml') && !name.endsWith('_files.xml') && !name.endsWith('_meta.sqlite');
      })
      .slice(0, 200)
      .map((f) => {
        const name = String(f.name);
        const size = Number(f.size || 0);
        if (!metaJson.item_size && size > 0) totalSize += size;
        return {
          name,
          size,
          format: typeof f.format === 'string' ? f.format : 'File',
          downloadUrl: `${ARCHIVE_HOST}/download/${encodeURIComponent(identifier)}/${name.split('/').map(encodeURIComponent).join('/')}`,
        };
      });

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.end(
      JSON.stringify({
        kind: 'web',
        identifier,
        title,
        category: mapMediatypeToCategory(mediatype),
        mediatype,
        size: totalSize,
        downloads: Number(meta.downloads || 0),
        publicdate,
        description,
        infohash,
        magnet,
        trackers: infohash ? TRACKERS : [],
        torrentFiles: [],
        directFiles,
        seeders: null,
        leechers: null,
        sourceUrl: `${ARCHIVE_HOST}/details/${encodeURIComponent(identifier)}`,
        torrentDownloadUrl: `/api/web-search/${encodeURIComponent(identifier)}/torrent`,
      })
    );
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Unable to load archive details' }));
  }
}
