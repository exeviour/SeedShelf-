import type { IncomingMessage, ServerResponse } from 'node:http';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }
  res.statusCode = 503;
  res.end(
    JSON.stringify({
      error:
        'Account sign-up requires a persistent database or the full Node server. You can browse Web Index, copy magnet links, and download .torrent files without signing in.',
    })
  );
}
