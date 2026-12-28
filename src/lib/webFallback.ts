import type { WebItemDetail, WebSearchItem, WebSearchResponse } from '../types';

const ARCHIVE_HOST = 'https://archive.org';
const IDENTIFIER_RE = /^[A-Za-z0-9._-]{1,120}$/;

const DEFAULT_ARCHIVE_TRACKERS = [
  'https://bt1.archive.org:6969/announce',
  'https://bt2.archive.org:6969/announce',
  'udp://tracker.opentrackr.org:1337/announce',
];

function buildMagnetLink(infohash: string, title: string, trackers: string[] = DEFAULT_ARCHIVE_TRACKERS): string {
  const params = new URLSearchParams();
  params.set('xt', `urn:btih:${infohash}`);
  if (title) params.set('dn', title);
  for (const tr of trackers) {
    params.append('tr', tr);
  }
  return `magnet:?${params.toString().replace(/xt=urn%3Abtih%3A/i, 'xt=urn:btih:')}`;
}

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

async function fetchArchiveDirectQuery(queryStr: string, page: number, rows: number) {
  const url = new URL(`${ARCHIVE_HOST}/advancedsearch.php`);
  url.searchParams.set('q', queryStr);
  for (const field of ['identifier', 'title', 'mediatype', 'item_size', 'downloads', 'publicdate', 'description', 'format']) {
    url.searchParams.append('fl[]', field);
  }
  url.searchParams.set('sort[]', 'downloads desc');
  url.searchParams.set('rows', String(rows));
  url.searchParams.set('page', String(page));
  url.searchParams.set('output', 'json');

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Public archive search returned ${res.status}`);
  const json = (await res.json()) as {
    response?: { numFound?: number; docs?: Array<Record<string, unknown>> };
  };

  const docs = json.response?.docs || [];
  const total = Number(json.response?.numFound || 0);
  const items: WebSearchItem[] = [];

  for (const doc of docs) {
    const identifier = typeof doc.identifier === 'string' ? doc.identifier : '';
    if (!IDENTIFIER_RE.test(identifier)) continue;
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
      hasTorrent: formats.includes('Archive BitTorrent'),
    });
  }

  return { items, total };
}

export async function searchArchiveDirect(opts: {
  q: string;
  cat: string;
  page: number;
}): Promise<WebSearchResponse> {
  const rows = 20;
  const page = Math.max(1, opts.page || 1);
  const terms = opts.q.replace(/[^\w\s.\-+/]/g, ' ').trim().slice(0, 100);
  const mediaFilter = mapCategoryToMediatype(opts.cat);

  const baseMedia = mediaFilter
    ? `mediatype:${mediaFilter}`
    : 'mediatype:(software OR texts OR audio OR movies OR data OR image)';
  const words = terms ? terms.split(/\s+/).filter(Boolean).slice(0, 6) : [];
  const filteredWords = words.filter((w) => w.length >= 2 && !STOP_WORDS.has(w.toLowerCase()));
  const coreWords = filteredWords.length > 0 ? filteredWords : words;
  const nonYearCore = coreWords.filter((w) => !/^(19|20)\d{2}$/.test(w));

  const strictClauses = ['format:"Archive BitTorrent"', baseMedia];
  if (words.length > 0) strictClauses.push(`(${words.join(' AND ')})`);

  let result = await fetchArchiveDirectQuery(strictClauses.join(' AND '), page, rows);

  if (result.items.length === 0 && words.length > 0) {
    result = await fetchArchiveDirectQuery(`${baseMedia} AND (${coreWords.join(' AND ')})`, page, rows);
  }

  if (result.items.length === 0 && nonYearCore.length > 1) {
    result = await fetchArchiveDirectQuery(`${baseMedia} AND (${nonYearCore.join(' OR ')})`, page, rows);
  }

  return {
    items: result.items,
    audioTracks: [],
    total: result.total,
    page,
    pageSize: rows,
    hasMore: page * rows < result.total,
  };
}

export async function getArchiveDetailDirect(identifier: string): Promise<WebItemDetail> {
  if (!IDENTIFIER_RE.test(identifier)) {
    throw new Error('Invalid identifier');
  }
  const res = await fetch(`${ARCHIVE_HOST}/metadata/${encodeURIComponent(identifier)}`);
  if (!res.ok) throw new Error(`Item not found (${res.status})`);
  const metaJson = (await res.json()) as {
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
  const trackers = infohash ? DEFAULT_ARCHIVE_TRACKERS : [];
  const magnet = infohash ? buildMagnetLink(infohash, title, trackers) : null;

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

  return {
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
    torrentFiles: [],
    directFiles,
    seeders: null,
    leechers: null,
    sourceUrl: `${ARCHIVE_HOST}/details/${encodeURIComponent(identifier)}`,
    torrentDownloadUrl: `${ARCHIVE_HOST}/download/${encodeURIComponent(identifier)}/${encodeURIComponent(identifier)}_archive.torrent`,
  };
}

export async function getArchiveMagnetDirect(identifier: string): Promise<{ magnet: string; infohash: string }> {
  const detail = await getArchiveDetailDirect(identifier);
  if (!detail.magnet || !detail.infohash) {
    throw new Error('Magnet link unavailable for this archive');
  }
  return { magnet: detail.magnet, infohash: detail.infohash };
}
