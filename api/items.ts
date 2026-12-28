import type { IncomingMessage, ServerResponse } from 'node:http';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', 'http://localhost');
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') || '1', 10) || 1);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      items: [],
      total: 0,
      page,
      pageSize: 25,
      hasMore: false,
      topSeeded: [],
      recentSearches: [],
      stats: {
        torrentsCount: 0,
        filesCount: 0,
        totalDownloads: 0,
      },
    })
  );
}
