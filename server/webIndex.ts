import { buildMagnet, parseTorrent } from './bencode.ts';
import { scrapeAll } from './scraper.ts';

const ARCHIVE_HOST = 'https://archive.org';
const IDENTIFIER_RE = /^[A-Za-z0-9._-]{1,120}$/;

export interface WebSearchResult {
  kind: 'web';
  identifier: string;
  title: string;
  category: string;
  mediatype: string;
  size: number;
  downloads: number;
  publicdate: string;
  description: string;
}

export interface WebFileEntry {
  name: string;
  size: number;
  format: string;
  downloadUrl: string;
}

export interface WebItemDetail extends WebSearchResult {
  infohash: string | null;
  magnet: string | null;
  trackers: string[];
  torrentFiles: Array<[string, number]>;
  directFiles: WebFileEntry[];
  seeders: number | null;
  leechers: number | null;
  sourceUrl: string;
  torrentDownloadUrl: string;
}

const searchCache = new Map<string, { expires: number; data: { items: WebSearchResult[]; total: number } }>();
const detailCache = new Map<string, { expires: number; data: WebItemDetail }>();
const torrentCache = new Map<string, { expires: number; data: Buffer }>();

function mapCategoryToMediatype(cat: string): string | null {
  switch (cat) {
    case 'Software':
    case 'Linux/OS':
    case 'Games (open source)':
      return 'software';
    case 'Documents/Books (public domain)':
      return 'texts';
    case 'Audio (CC)':
      return 'audio';
    case 'Video (CC)':
      return 'movies';
    case 'Images':
      return 'image';
    case 'Archives/Datasets':
      return 'data';
    default:
      return null;
  }
}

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

function sanitizeQueryTerms(raw: string): string {
  const cleaned = raw
    .replace(/[^\w\s.\-+/]/g, ' ')
    .trim()
    .slice(0, 100);
  return cleaned;
}

export function isValidIdentifier(id: string): boolean {
  return IDENTIFIER_RE.test(id);
}

export async function searchWebArchive(opts: {
  q: string;
  cat: string;
  sort: 'downloads' | 'date';
  page: number;
  rows?: number;
}): Promise<{ items: WebSearchResult[]; total: number }> {
  const rows = Math.min(25, Math.max(5, opts.rows || 20));
  const page = Math.max(1, opts.page || 1);
  const terms = sanitizeQueryTerms(opts.q);
  const mediaFilter = mapCategoryToMediatype(opts.cat);

  const cacheKey = `${terms}|${mediaFilter || ''}|${opts.sort}|${page}|${rows}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    return cached.data;
  }

  const clauses: string[] = ['format:"Archive BitTorrent"'];
  if (mediaFilter) {
    clauses.push(`mediatype:${mediaFilter}`);
  } else {
    clauses.push('mediatype:(software OR texts OR audio OR movies OR data OR image)');
  }

  if (terms) {
    const words = terms.split(/\s+/).filter(Boolean).slice(0, 6);
    if (words.length > 0) {
      clauses.push(`(${words.join(' AND ')})`);
    }
  }

  const url = new URL(`${ARCHIVE_HOST}/advancedsearch.php`);
  url.searchParams.set('q', clauses.join(' AND '));
  for (const field of ['identifier', 'title', 'mediatype', 'item_size', 'downloads', 'publicdate', 'description']) {
    url.searchParams.append('fl[]', field);
  }
  url.searchParams.set('sort[]', opts.sort === 'date' ? 'publicdate desc' : 'downloads desc');
  url.searchParams.set('rows', String(rows));
  url.searchParams.set('page', String(page));
  url.searchParams.set('output', 'json');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { 'User-Agent': 'SeedShelf/2.0' },
    });
    if (!res.ok) {
      throw new Error(`Public archive search returned ${res.status}`);
    }
    const json = (await res.json()) as {
      response?: {
        numFound?: number;
        docs?: Array<Record<string, unknown>>;
      };
    };

    const docs = json.response?.docs || [];
    const total = Number(json.response?.numFound || 0);
    const items: WebSearchResult[] = [];

    for (const doc of docs) {
      const identifier = typeof doc.identifier === 'string' ? doc.identifier : '';
      if (!isValidIdentifier(identifier)) continue;
      const rawTitle = Array.isArray(doc.title) ? doc.title[0] : doc.title;
      const title = typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle.trim() : identifier;
      const mediatype = typeof doc.mediatype === 'string' ? doc.mediatype : 'other';
      const rawDesc = Array.isArray(doc.description) ? doc.description[0] : doc.description;
      const description = typeof rawDesc === 'string' ? rawDesc.replace(/<[^>]+>/g, ' ').trim().slice(0, 400) : '';

      items.push({
        kind: 'web',
        identifier,
        title,
        category: mapMediatypeToCategory(mediatype),
        mediatype,
        size: Number(doc.item_size || 0),
        downloads: Number(doc.downloads || 0),
        publicdate: typeof doc.publicdate === 'string' ? doc.publicdate : '',
        description,
      });
    }

    const data = { items, total };
    searchCache.set(cacheKey, { expires: Date.now() + 5 * 60 * 1000, data });
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchWebTorrentBuffer(identifier: string): Promise<Buffer> {
  if (!isValidIdentifier(identifier)) {
    throw new Error('Invalid identifier');
  }
  const cached = torrentCache.get(identifier);
  if (cached && cached.expires > Date.now()) {
    return cached.data;
  }

  const torrentUrl = `${ARCHIVE_HOST}/download/${encodeURIComponent(identifier)}/${encodeURIComponent(identifier)}_archive.torrent`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(torrentUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'SeedShelf/2.0' },
    });
    if (!res.ok) {
      throw new Error(`Torrent file unavailable (${res.status})`);
    }
    const lenHeader = Number.parseInt(res.headers.get('content-length') || '0', 10);
    if (lenHeader > 5 * 1024 * 1024) {
      throw new Error('Torrent file exceeds maximum size');
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) {
      throw new Error('Torrent file exceeds maximum size');
    }
    torrentCache.set(identifier, { expires: Date.now() + 15 * 60 * 1000, data: buf });
    return buf;
  } finally {
    clearTimeout(timeout);
  }
}

export async function getWebItemDetail(identifier: string): Promise<WebItemDetail> {
  if (!isValidIdentifier(identifier)) {
    throw new Error('Invalid identifier');
  }
  const cached = detailCache.get(identifier);
  if (cached && cached.expires > Date.now()) {
    return cached.data;
  }

  const metaUrl = `${ARCHIVE_HOST}/metadata/${encodeURIComponent(identifier)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  let metaJson: {
    metadata?: Record<string, unknown>;
    files?: Array<Record<string, unknown>>;
    item_size?: number;
  };
  try {
    const res = await fetch(metaUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'SeedShelf/2.0' },
    });
    if (!res.ok) {
      throw new Error(`Archive item not found (${res.status})`);
    }
    metaJson = (await res.json()) as typeof metaJson;
  } finally {
    clearTimeout(timeout);
  }

  const meta = metaJson.metadata || {};
  const rawTitle = Array.isArray(meta.title) ? meta.title[0] : meta.title;
  const title = typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle.trim() : identifier;
  const mediatype = typeof meta.mediatype === 'string' ? meta.mediatype : 'other';
  const rawDesc = Array.isArray(meta.description) ? meta.description[0] : meta.description;
  const description = typeof rawDesc === 'string' ? rawDesc.replace(/<[^>]+>/g, ' ').trim().slice(0, 3000) : '';
  const publicdate = typeof meta.publicdate === 'string' ? meta.publicdate : '';

  const rawFiles = Array.isArray(metaJson.files) ? metaJson.files : [];
  const directFiles: WebFileEntry[] = [];
  let totalSize = Number(metaJson.item_size || 0);

  for (const f of rawFiles) {
    const name = typeof f.name === 'string' ? f.name : '';
    if (!name || name.endsWith('_meta.xml') || name.endsWith('_files.xml') || name.endsWith('_meta.sqlite')) continue;
    const size = Number(f.size || 0);
    if (!metaJson.item_size && size > 0) totalSize += size;
    const format = typeof f.format === 'string' ? f.format : 'File';
    directFiles.push({
      name,
      size,
      format,
      downloadUrl: `${ARCHIVE_HOST}/download/${encodeURIComponent(identifier)}/${name.split('/').map(encodeURIComponent).join('/')}`,
    });
  }

  let infohash: string | null = null;
  let magnet: string | null = null;
  let trackers: string[] = [];
  let torrentFiles: Array<[string, number]> = [];
  let seeders: number | null = null;
  let leechers: number | null = null;

  try {
    const buf = await fetchWebTorrentBuffer(identifier);
    const parsed = parseTorrent(buf);
    infohash = parsed.infohash;
    trackers = parsed.trackers;
    torrentFiles = parsed.files;
    magnet = buildMagnet(parsed.name || title, parsed.infohash, JSON.stringify(parsed.trackers));
    if (!totalSize) totalSize = parsed.size;
    // Quick optional scrape if tracker is public
    void scrapeAll(new Set([parsed.infohash])).catch(() => {});
  } catch {
    // Torrent file might be missing or oversized for huge archives; direct files still work
  }

  const detail: WebItemDetail = {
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
    trackers,
    torrentFiles,
    directFiles: directFiles.slice(0, 200),
    seeders,
    leechers,
    sourceUrl: `${ARCHIVE_HOST}/details/${encodeURIComponent(identifier)}`,
    torrentDownloadUrl: `/api/web-search/${encodeURIComponent(identifier)}/torrent`,
  };

  detailCache.set(identifier, { expires: Date.now() + 10 * 60 * 1000, data: detail });
  return detail;
}
