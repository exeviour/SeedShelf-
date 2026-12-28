import type { IncomingMessage, ServerResponse } from 'node:http';

const ARCHIVE_HOST = 'https://archive.org';
const IDENTIFIER_RE = /^[A-Za-z0-9._-]{1,120}$/;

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

function extractCoreWords(words: string[]): string[] {
  const filtered = words.filter((w) => w.length >= 2 && !STOP_WORDS.has(w.toLowerCase()));
  return filtered.length > 0 ? filtered : words;
}

async function runArchiveQuery(
  queryStr: string,
  sort: 'downloads' | 'date',
  page: number,
  rows: number
) {
  const upstream = new URL(`${ARCHIVE_HOST}/advancedsearch.php`);
  upstream.searchParams.set('q', queryStr);
  for (const field of ['identifier', 'title', 'mediatype', 'item_size', 'downloads', 'publicdate', 'description', 'format']) {
    upstream.searchParams.append('fl[]', field);
  }
  upstream.searchParams.set('sort[]', sort === 'date' ? 'publicdate desc' : 'downloads desc');
  upstream.searchParams.set('rows', String(rows));
  upstream.searchParams.set('page', String(page));
  upstream.searchParams.set('output', 'json');

  const response = await fetch(upstream.toString(), {
    headers: { 'User-Agent': 'SeedShelf/2.0' },
  });
  if (!response.ok) {
    throw new Error(`Upstream archive returned ${response.status}`);
  }

  const json = (await response.json()) as {
    response?: { numFound?: number; docs?: Array<Record<string, unknown>> };
  };
  const docs = json.response?.docs || [];
  const total = Number(json.response?.numFound || 0);
  const items = [];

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

async function fetchAudiusQuery(queryText: string) {
  const clean = queryText.trim();
  if (!clean) return [];
  const url = new URL('https://api.audius.co/v1/tracks/search');
  url.searchParams.set('query', clean);
  url.searchParams.set('app_name', 'SeedShelf');
  const res = await fetch(url.toString(), {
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
        kind: 'audio',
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

async function searchAudiusTracks(q: string, cat: string, page: number) {
  if (!q || page !== 1) return [];
  if (cat && cat !== 'Audio (CC)') return [];
  try {
    const words = q.split(/\s+/).filter(Boolean);
    const core = extractCoreWords(words).filter((w) => !/^(19|20)\d{2}$/.test(w));
    const coreQuery = core.join(' ').trim();
    let results = await fetchAudiusQuery(coreQuery || q);
    if (results.length === 0 && core.length > 1) {
      const sortedByLen = [...core].sort((a, b) => b.length - a.length);
      results = await fetchAudiusQuery(sortedByLen[0]);
    }
    return results;
  } catch {
    return [];
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const q = (reqUrl.searchParams.get('q') || '').replace(/[^\w\s.\-+/]/g, ' ').trim().slice(0, 100);
    const cat = (reqUrl.searchParams.get('cat') || '').trim();
    const sort = reqUrl.searchParams.get('sort') === 'date' ? 'date' : 'downloads';
    const page = Math.max(1, Number.parseInt(reqUrl.searchParams.get('page') || '1', 10) || 1);
    const rows = 20;

    const mediaFilter = mapCategoryToMediatype(cat);
    const baseMedia = mediaFilter
      ? `mediatype:${mediaFilter}`
      : 'mediatype:(software OR texts OR audio OR movies OR data OR image)';
    const words = q ? q.split(/\s+/).filter(Boolean).slice(0, 6) : [];
    const coreWords = extractCoreWords(words);
    const nonYearCore = coreWords.filter((w) => !/^(19|20)\d{2}$/.test(w));

    const archivePromise = (async () => {
      const strictClauses = ['format:"Archive BitTorrent"', baseMedia];
      if (words.length > 0) strictClauses.push(`(${words.join(' AND ')})`);
      let result = await runArchiveQuery(strictClauses.join(' AND '), sort, page, rows);

      if (result.items.length === 0 && words.length > 0) {
        const relaxedWords = coreWords.length > 0 ? coreWords : words;
        result = await runArchiveQuery(`${baseMedia} AND (${relaxedWords.join(' AND ')})`, sort, page, rows);
      }

      if (result.items.length === 0 && nonYearCore.length > 1) {
        result = await runArchiveQuery(`${baseMedia} AND (${nonYearCore.join(' OR ')})`, sort, page, rows);
      }
      return result;
    })();

    const audioPromise = searchAudiusTracks(q, cat, page);
    const [archiveRes, audioTracks] = await Promise.all([archivePromise, audioPromise]);

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
    res.end(
      JSON.stringify({
        items: archiveRes.items,
        audioTracks,
        total: archiveRes.total,
        page,
        pageSize: rows,
        hasMore: page * rows < archiveRes.total,
      })
    );
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Live web search unavailable' }));
  }
}
