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

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const q = (reqUrl.searchParams.get('q') || '').replace(/[^\w\s.\-+/]/g, ' ').trim().slice(0, 100);
    const cat = (reqUrl.searchParams.get('cat') || '').trim();
    const sort = reqUrl.searchParams.get('sort') === 'date' ? 'date' : 'downloads';
    const page = Math.max(1, Number.parseInt(reqUrl.searchParams.get('page') || '1', 10) || 1);
    const rows = 20;

    const mediaFilter = mapCategoryToMediatype(cat);
    const clauses = ['format:"Archive BitTorrent"'];
    if (mediaFilter) {
      clauses.push(`mediatype:${mediaFilter}`);
    } else {
      clauses.push('mediatype:(software OR texts OR audio OR movies OR data OR image)');
    }
    if (q) {
      const words = q.split(/\s+/).filter(Boolean).slice(0, 6);
      if (words.length > 0) clauses.push(`(${words.join(' AND ')})`);
    }

    const upstream = new URL(`${ARCHIVE_HOST}/advancedsearch.php`);
    upstream.searchParams.set('q', clauses.join(' AND '));
    for (const field of ['identifier', 'title', 'mediatype', 'item_size', 'downloads', 'publicdate', 'description']) {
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
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: `Upstream archive returned ${response.status}` }));
      return;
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

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
    res.end(
      JSON.stringify({
        items,
        total,
        page,
        pageSize: rows,
        hasMore: page * rows < total,
      })
    );
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Live web search unavailable' }));
  }
}
