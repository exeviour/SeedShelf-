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
  hasTorrent?: boolean;
}

export interface AudioTrackResult {
  kind: 'audio';
  id: string;
  title: string;
  artist: string;
  genre: string;
  duration: number;
  playCount: number;
  downloadable: boolean;
  streamUrl: string;
  downloadUrl: string;
  sourceUrl: string;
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

const searchCache = new Map<string, { expires: number; data: { items: WebSearchResult[]; audioTracks: AudioTrackResult[]; total: number } }>();
const detailCache = new Map<string, { expires: number; data: WebItemDetail }>();
const torrentCache = new Map<string, { expires: number; data: Buffer }>();

const STOP_WORDS = new Set([
  'song',
  'songs',
  'music',
  'audio',
  'mp3',
  'track',
  'tracks',
  'download',
  'free',
  'full',
  'video',
  'official',
  'lyrics',
  'album',
]);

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
  return raw
    .replace(/[^\w\s.\-+/]/g, ' ')
    .trim()
    .slice(0, 100);
}

function extractCoreWords(words: string[]): string[] {
  const filtered = words.filter((w) => w.length >= 2 && !STOP_WORDS.has(w.toLowerCase()));
  return filtered.length > 0 ? filtered : words;
}

export function isValidIdentifier(id: string): boolean {
  return IDENTIFIER_RE.test(id);
}

async function runArchiveQuery(
  queryStr: string,
  sort: 'downloads' | 'date',
  page: number,
  rows: number,
  signal: AbortSignal
): Promise<{ items: WebSearchResult[]; total: number }> {
  const url = new URL(`${ARCHIVE_HOST}/advancedsearch.php`);
  url.searchParams.set('q', queryStr);
  for (const field of ['identifier', 'title', 'mediatype', 'item_size', 'downloads', 'publicdate', 'description', 'format']) {
    url.searchParams.append('fl[]', field);
  }
  url.searchParams.set('sort[]', sort === 'date' ? 'publicdate desc' : 'downloads desc');
  url.searchParams.set('rows', String(rows));
  url.searchParams.set('page', String(page));
  url.searchParams.set('output', 'json');

  const res = await fetch(url.toString(), {
    signal,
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
    const formats = Array.isArray(doc.format)
      ? doc.format.map(String)
      : typeof doc.format === 'string'
        ? [doc.format]
        : [];
    const hasTorrent = formats.includes('Archive BitTorrent');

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
      hasTorrent,
    });
  }

  return { items, total };
}

async function fetchAudiusQuery(queryText: string, signal: AbortSignal): Promise<AudioTrackResult[]> {
  const clean = queryText.trim();
  if (!clean) return [];
  const url = new URL('https://api.audius.co/v1/tracks/search');
  url.searchParams.set('query', clean);
  url.searchParams.set('app_name', 'SeedShelf');
  const res = await fetch(url.toString(), {
    signal,
    headers: { 'User-Agent': 'SeedShelf/2.0' },
  });
  if (!res.ok) return [];
  const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
  const tracks = Array.isArray(json.data) ? json.data : [];
  return tracks
    .filter((t) => typeof t.id === 'string' && /^[A-Za-z0-9_-]{2,40}$/.test(t.id))
    .slice(0, 12)
    .map((t) => {
      const id = String(t.id);
      const userObj = (t.user && typeof t.user === 'object' ? t.user : {}) as Record<string, unknown>;
      const artist = typeof userObj.name === 'string' && userObj.name.trim() ? userObj.name.trim() : 'Independent artist';
      const title = typeof t.title === 'string' && t.title.trim() ? t.title.trim() : 'Untitled track';
      const permalink = typeof t.permalink === 'string' ? t.permalink : '';
      const downloadable = Boolean(t.is_downloadable);
      return {
        kind: 'audio' as const,
        id,
        title,
        artist,
        genre: typeof t.genre === 'string' && t.genre.trim() ? t.genre.trim() : 'Music',
        duration: Math.max(0, Number(t.duration || 0)),
        playCount: Math.max(0, Number(t.play_count || 0)),
        downloadable,
        streamUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=SeedShelf`,
        downloadUrl: downloadable
          ? `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/download?app_name=SeedShelf`
          : `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream?app_name=SeedShelf`,
        sourceUrl: permalink ? `https://audius.co${permalink}` : `https://audius.co/tracks/${encodeURIComponent(id)}`,
      };
    });
}

async function searchAudiusTracks(q: string, cat: string, page: number, signal: AbortSignal): Promise<AudioTrackResult[]> {
  if (!q || page !== 1) return [];
  if (cat && cat !== 'Audio (CC)') return [];

  try {
    const words = q.split(/\s+/).filter(Boolean);
    const core = extractCoreWords(words).filter((w) => !/^(19|20)\d{2}$/.test(w));
    const coreQuery = core.join(' ').trim();

    let results = await fetchAudiusQuery(coreQuery || q, signal);
    if (results.length === 0 && core.length > 1) {
      const sortedByLen = [...core].sort((a, b) => b.length - a.length);
      results = await fetchAudiusQuery(sortedByLen[0], signal);
    }
    return results;
  } catch {
    return [];
  }
}

export async function searchWebArchive(opts: {
  q: string;
  cat: string;
  sort: 'downloads' | 'date';
  page: number;
  rows?: number;
}): Promise<{ items: WebSearchResult[]; audioTracks: AudioTrackResult[]; total: number }> {
  const rows = Math.min(25, Math.max(5, opts.rows || 20));
  const page = Math.max(1, opts.page || 1);
  const terms = sanitizeQueryTerms(opts.q);
  const mediaFilter = mapCategoryToMediatype(opts.cat);

  const cacheKey = `${terms}|${mediaFilter || ''}|${opts.sort}|${page}|${rows}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    return cached.data;
  }

  const baseMedia = mediaFilter
    ? `mediatype:${mediaFilter}`
    : 'mediatype:(software OR texts OR audio OR movies OR data OR image)';
  const words = terms ? terms.split(/\s+/).filter(Boolean).slice(0, 6) : [];
  const coreWords = extractCoreWords(words);
  const nonYearCore = coreWords.filter((w) => !/^(19|20)\d{2}$/.test(w));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 11000);
  try {
    const archivePromise = (async () => {
      const strictClauses = ['format:"Archive BitTorrent"', baseMedia];
      if (words.length > 0) strictClauses.push(`(${words.join(' AND ')})`);
      let result = await runArchiveQuery(strictClauses.join(' AND '), opts.sort, page, rows, controller.signal);

      if (result.items.length === 0 && words.length > 0) {
        const relaxedWords = coreWords.length > 0 ? coreWords : words;
        result = await runArchiveQuery(
          `${baseMedia} AND (${relaxedWords.join(' AND ')})`,
          opts.sort,
          page,
          rows,
          controller.signal
        );
      }

      if (result.items.length === 0 && nonYearCore.length > 1) {
        result = await runArchiveQuery(
          `${baseMedia} AND (${nonYearCore.join(' OR ')})`,
          opts.sort,
          page,
          rows,
          controller.signal
        );
      }
      return result;
    })();

    const audioPromise = searchAudiusTracks(terms, opts.cat, page, controller.signal);
    const [archiveRes, audioTracks] = await Promise.all([archivePromise, audioPromise]);

    const data = {
      items: archiveRes.items,
      audioTracks,
      total: archiveRes.total,
    };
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
