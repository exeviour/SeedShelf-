import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import {
  ADMIN_USERS,
  CATEGORIES,
  CONTACT_EMAIL,
  DEFAULT_EXPIRY_DAYS,
  EXPIRY_CHOICES,
  HIDE_AFTER_REPORTS,
  LEGAL_JURISDICTION,
  MAX_DIRECT_FILE,
  MAX_DIRECT_FILE_MB,
  MAX_TORRENT_UPLOAD,
  PAGE_SIZE,
  REQUIRE_APPROVAL,
  SESSION_TTL,
  SHARE_DIR,
  TORRENT_DIR,
  TRUST_PROXY,
  USERNAME_RE,
  isExpired,
  rateOk,
  safeConfinedPath,
  slugify,
} from './server/config.ts';
import {
  createDatabaseBackup,
  getDb,
  getStatsSnapshot,
  getStorageSummary,
  hasAnyAdmin,
  initDb,
  isFileVisible,
  isTorrentVisible,
  isUserAdmin,
  purgeExpiredShares,
  type DbUser,
  type SharedFileRow,
  type TorrentRow,
} from './server/db.ts';
import { buildMagnet, parseTorrent } from './server/bencode.ts';
import { scrapeAll, startBackgroundTasks } from './server/scraper.ts';
import {
  DUMMY_HASH,
  checkPassword,
  csrfCheck,
  getClientIp,
  hashPassword,
  requireAdmin,
  requireAuth,
  resolveSessionUser,
  revokeSession,
  serializeUser,
  setSessionCookie,
  startSession,
  type AuthedRequest,
} from './server/auth.ts';
import {
  fetchWebTorrentBuffer,
  getWebItemDetail,
  isValidIdentifier,
  searchWebArchive,
} from './server/webIndex.ts';

dotenv.config();

initDb();
purgeExpiredShares();

// CLI backup support: `node server.ts backup <dir>`
if (process.argv[2] === 'backup' && process.argv[3]) {
  const out = createDatabaseBackup(process.argv[3]);
  console.log('Backup written to', out);
  process.exit(0);
}

const MIME_MAP: Record<string, string> = {
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json',
  '.csv': 'text/csv; charset=utf-8',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
  '.tar': 'application/x-tar',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.iso': 'application/x-iso9660-image',
  '.torrent': 'application/x-bittorrent',
};

function guessMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

function canManage(user: DbUser | null | undefined, ownerId: number | null): boolean {
  if (!user) return false;
  return isUserAdmin(user) || (ownerId !== null && user.id === ownerId);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="64" height="64" aria-hidden="true">
  <rect width="48" height="48" rx="12" fill="#0f766e"/>
  <path d="M24 31V19" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
  <path d="M24 21c0-5 3.5-8 9-8 0 5-3.5 8-9 8Z" fill="#fbbf24"/>
  <path d="M24 25c0-4-3-6.5-8-6.5 0 4.2 3 6.5 8 6.5Z" fill="#a7f3d0"/>
  <rect x="10" y="33" width="28" height="4" rx="2" fill="#fff"/>
</svg>`;

const ROBOTS_TXT = [
  'User-agent: *',
  'Allow: /',
  'Allow: /f/',
  'Allow: /t/',
  'Allow: /sitemap.xml',
  'Disallow: /p/',
  'Disallow: /api/',
  'Disallow: /upload',
  'Disallow: /history',
  'Disallow: /account',
  'Disallow: /admin',
  'Disallow: /mine',
  'Disallow: /login',
  'Disallow: /register',
  '',
].join('\n');

const app = express();
if (TRUST_PROXY) {
  app.set('trust proxy', 1);
}

// Security headers (never set X-Frame-Options: DENY so AI Studio preview iframe works)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(csrfCheck);

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: Math.max(MAX_TORRENT_UPLOAD, MAX_DIRECT_FILE),
  },
});

function formatTorrentSummary(r: TorrentRow) {
  return {
    kind: 'torrent' as const,
    id: r.id,
    name: r.name,
    infohash: r.infohash,
    size: r.size,
    category: r.category,
    description: r.description || '',
    created: r.created,
    downloads: r.downloads || 0,
    seeders: r.seeders,
    leechers: r.leechers,
    scraped: r.scraped,
    approved: Boolean(r.approved),
    reports: r.reports || 0,
    magnet: buildMagnet(r.name, r.infohash, r.trackers),
  };
}

function formatFileSummary(r: SharedFileRow) {
  return {
    kind: 'file' as const,
    id: r.id,
    token: r.visibility === 'private' ? r.token : undefined,
    slug: slugify(r.name),
    name: r.name,
    mimeType: r.mime_type,
    size: r.size,
    sha256: r.sha256,
    category: r.category,
    description: r.description || '',
    visibility: r.visibility as 'public' | 'private',
    recipient: r.recipient || '',
    expires: r.expires,
    created: r.created,
    downloads: r.downloads || 0,
    approved: Boolean(r.approved),
    reports: r.reports || 0,
  };
}

// --- Static metadata endpoints ---
app.get('/favicon.svg', (_req, res) => {
  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(FAVICON_SVG);
});

app.get('/robots.txt', (_req, res) => {
  res.type('text/plain; charset=utf-8').send(ROBOTS_TXT);
});

app.get('/sitemap.xml', (req, res) => {
  const now = Math.floor(Date.now() / 1000);
  const proto = req.headers['x-forwarded-proto'] === 'https' || req.secure ? 'https' : 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  const baseUrl = `${proto}://${host}`;
  const db = getDb();
  const torrents = db
    .prepare(
      `SELECT id, created FROM torrents WHERE approved = 1 AND COALESCE(reports, 0) < ? ORDER BY id DESC LIMIT 5000`
    )
    .all(HIDE_AFTER_REPORTS) as Array<{ id: number; created: number }>;
  const files = db
    .prepare(
      `SELECT id, name, created FROM shared_files
       WHERE visibility = 'public' AND approved = 1 AND COALESCE(reports, 0) < ? AND (expires IS NULL OR expires > ?)
       ORDER BY id DESC LIMIT 5000`
    )
    .all(HIDE_AFTER_REPORTS, now) as Array<{ id: number; name: string; created: number }>;

  const urls = [`<url><loc>${escapeXml(baseUrl)}/</loc></url>`];
  for (const r of torrents) {
    const day = new Date((r.created || now) * 1000).toISOString().slice(0, 10);
    urls.push(`<url><loc>${escapeXml(baseUrl)}/t/${r.id}</loc><lastmod>${day}</lastmod></url>`);
  }
  for (const r of files) {
    const day = new Date((r.created || now) * 1000).toISOString().slice(0, 10);
    urls.push(`<url><loc>${escapeXml(baseUrl)}/f/${r.id}-${slugify(r.name)}</loc><lastmod>${day}</lastmod></url>`);
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`;
  res.type('application/xml; charset=utf-8').send(xml);
});

// --- Public config & health ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/config', (_req, res) => {
  res.json({
    maxDirectFileMb: MAX_DIRECT_FILE_MB,
    maxTorrentUploadMb: MAX_TORRENT_UPLOAD / (1024 * 1024),
    defaultExpiryDays: DEFAULT_EXPIRY_DAYS,
    requireApproval: REQUIRE_APPROVAL,
    hideAfterReports: HIDE_AFTER_REPORTS,
    contactEmail: CONTACT_EMAIL,
    legalJurisdiction: LEGAL_JURISDICTION,
    categories: CATEGORIES,
    expiryChoices: EXPIRY_CHOICES,
    hasAdmin: hasAnyAdmin(),
    envAdminPasscodeSet: Boolean((process.env.ADMIN_PASSCODE || '').trim()),
    accountsAvailable: true,
  });
});

// --- Authentication ---
app.get('/api/auth/me', (req: AuthedRequest, res: Response) => {
  resolveSessionUser(req);
  if (!req.authUser) {
    res.json({ user: null });
    return;
  }
  res.json({
    user: serializeUser(req.authUser),
    token: req.authToken,
  });
});

app.post('/api/auth/register', (req: AuthedRequest, res: Response) => {
  const ip = getClientIp(req);
  if (!rateOk(`register:${ip}`, 5, 3600)) {
    res.status(429).json({ error: 'Too many registration attempts. Please try again later.' });
    return;
  }
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  if (!USERNAME_RE.test(username)) {
    res.status(400).json({ error: 'Username must be 3-32 characters (letters, digits, _ or -).' });
    return;
  }
  if (password.length < 8 || password.length > 200) {
    res.status(400).json({ error: 'Password must be 8-200 characters.' });
    return;
  }

  const db = getDb();
  const now = Math.floor(Date.now() / 1000);
  const pwHash = hashPassword(password);
  const isEnvAdmin = ADMIN_USERS.has(username.toLowerCase()) ? 1 : 0;

  try {
    const info = db
      .prepare('INSERT INTO users(username, pw_hash, is_admin, created) VALUES(?, ?, ?, ?)')
      .run(username, pwHash, isEnvAdmin, now);
    const uid = Number(info.lastInsertRowid);
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(uid) as unknown as DbUser;
    const tok = startSession(uid);
    setSessionCookie(req, res, tok, SESSION_TTL);
    res.status(201).json({ user: serializeUser(userRow), token: tok });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'That username is already taken.' });
      return;
    }
    res.status(500).json({ error: 'Could not register account.' });
  }
});

app.post('/api/auth/login', (req: AuthedRequest, res: Response) => {
  const ip = getClientIp(req);
  if (!rateOk(`login:${ip}`, 10, 600)) {
    res.status(429).json({ error: 'Too many login attempts. Please try again later.' });
    return;
  }
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '').slice(0, 200);
  const db = getDb();
  const userRow = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as DbUser | undefined;
  const ok = checkPassword(password, userRow ? userRow.pw_hash : DUMMY_HASH);
  if (!userRow || !ok) {
    res.status(401).json({ error: 'Wrong username or password.' });
    return;
  }
  const tok = startSession(userRow.id);
  setSessionCookie(req, res, tok, SESSION_TTL);
  res.json({ user: serializeUser(userRow), token: tok });
});

app.post('/api/auth/logout', (req: AuthedRequest, res: Response) => {
  resolveSessionUser(req);
  if (req.authToken) {
    revokeSession(req.authToken);
  }
  setSessionCookie(req, res, '', 0);
  res.json({ ok: true });
});

app.post('/api/account/password', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!rateOk(`pw:${user.id}`, 5, 600)) {
    res.status(429).json({ error: 'Too many attempts. Try again later.' });
    return;
  }
  const current = String(req.body?.current || '').slice(0, 200);
  const nextPw = String(req.body?.newPassword || '');
  const repeat = String(req.body?.repeatPassword || '');

  if (!checkPassword(current, user.pw_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  if (nextPw.length < 8 || nextPw.length > 200) {
    res.status(400).json({ error: 'New password must be 8-200 characters.' });
    return;
  }
  if (nextPw !== repeat) {
    res.status(400).json({ error: 'The new passwords do not match.' });
    return;
  }

  const db = getDb();
  db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(hashPassword(nextPw), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  const tok = startSession(user.id);
  setSessionCookie(req, res, tok, SESSION_TTL);
  res.json({ ok: true, token: tok });
});

app.post('/api/account/delete', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!rateOk(`pw:${user.id}`, 5, 600)) {
    res.status(429).json({ error: 'Too many attempts. Try again later.' });
    return;
  }
  const password = String(req.body?.password || '').slice(0, 200);
  if (!checkPassword(password, user.pw_hash)) {
    res.status(400).json({ error: 'Password is incorrect.' });
    return;
  }
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  db.prepare('DELETE FROM search_history WHERE user_id = ?').run(user.id);
  db.prepare('DELETE FROM download_history WHERE user_id = ?').run(user.id);
  db.prepare('UPDATE torrents SET user_id = NULL WHERE user_id = ?').run(user.id);
  db.prepare('UPDATE shared_files SET user_id = NULL WHERE user_id = ?').run(user.id);
  db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  setSessionCookie(req, res, '', 0);
  res.json({ ok: true });
});

// --- Search & Browse ---
app.get('/api/items', (req: AuthedRequest, res: Response) => {
  resolveSessionUser(req);
  purgeExpiredShares();
  const now = Math.floor(Date.now() / 1000);
  const term = String(req.query.q || '').trim().slice(0, 100);
  const cat = String(req.query.cat || '').trim();
  const kindRaw = String(req.query.type || 'all');
  const kind = kindRaw === 'torrents' || kindRaw === 'files' ? kindRaw : 'all';
  const sort = String(req.query.sort || 'new') === 'seeds' ? 'seeds' : 'new';
  const pageRaw = Number.parseInt(String(req.query.page || '1'), 10);
  const pageN = Number.isFinite(pageRaw) && pageRaw >= 1 ? pageRaw : 1;

  const words = term.split(/\s+/).filter(Boolean);
  const tWhere = [`approved = 1`, `COALESCE(reports, 0) < ?`];
  const tArgs: Array<string | number> = [HIDE_AFTER_REPORTS];
  const fWhere = [
    `visibility = 'public'`,
    `approved = 1`,
    `COALESCE(reports, 0) < ?`,
    `(expires IS NULL OR expires > ?)`,
  ];
  const fArgs: Array<string | number> = [HIDE_AFTER_REPORTS, now];

  for (const w of words) {
    const escaped = '%' + w.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_') + '%';
    tWhere.push(`(name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')`);
    tArgs.push(escaped, escaped);
    fWhere.push(`(name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')`);
    fArgs.push(escaped, escaped);
  }

  if ((CATEGORIES as readonly string[]).includes(cat)) {
    tWhere.push('category = ?');
    tArgs.push(cat);
    fWhere.push('category = ?');
    fArgs.push(cat);
  }

  const db = getDb();
  type CombinedEntry =
    | { created: number; seeders: number; item: ReturnType<typeof formatTorrentSummary> }
    | { created: number; seeders: number; item: ReturnType<typeof formatFileSummary> };

  const combined: CombinedEntry[] = [];

  if (kind === 'all' || kind === 'torrents') {
    const order = sort === 'seeds' ? 'COALESCE(seeders, -1) DESC, created DESC' : 'created DESC';
    const tRows = db
      .prepare(`SELECT * FROM torrents WHERE ${tWhere.join(' AND ')} ORDER BY ${order} LIMIT 200`)
      .all(...tArgs) as unknown as TorrentRow[];
    for (const r of tRows) {
      combined.push({
        created: r.created || 0,
        seeders: r.seeders ?? -1,
        item: formatTorrentSummary(r),
      });
    }
  }

  if (kind === 'all' || kind === 'files') {
    const fRows = db
      .prepare(`SELECT * FROM shared_files WHERE ${fWhere.join(' AND ')} ORDER BY created DESC LIMIT 200`)
      .all(...fArgs) as unknown as SharedFileRow[];
    for (const r of fRows) {
      combined.push({
        created: r.created || 0,
        seeders: -1,
        item: formatFileSummary(r),
      });
    }
  }

  if (sort === 'seeds') {
    combined.sort((a, b) => (b.seeders !== a.seeders ? b.seeders - a.seeders : b.created - a.created));
  } else {
    combined.sort((a, b) => b.created - a.created);
  }

  const offset = (pageN - 1) * PAGE_SIZE;
  const pageItems = combined.slice(offset, offset + PAGE_SIZE).map((entry) => entry.item);
  const hasMore = combined.length > offset + PAGE_SIZE;

  const user = req.authUser;
  if (user && term && pageN === 1) {
    db.prepare('DELETE FROM search_history WHERE user_id = ? AND term = ? COLLATE NOCASE').run(user.id, term);
    db.prepare('INSERT INTO search_history(user_id, term, created) VALUES(?, ?, ?)').run(user.id, term, now);
  }

  let recentSearches: string[] = [];
  if (user) {
    const sRows = db
      .prepare('SELECT term FROM search_history WHERE user_id = ? ORDER BY created DESC LIMIT 8')
      .all(user.id) as Array<{ term: string }>;
    recentSearches = sRows.map((s) => s.term);
  }

  const topRows = db
    .prepare(
      `SELECT * FROM torrents WHERE seeders > 0 AND approved = 1 AND COALESCE(reports, 0) < ? ORDER BY seeders DESC LIMIT 5`
    )
    .all(HIDE_AFTER_REPORTS) as unknown as TorrentRow[];

  res.json({
    items: pageItems,
    total: combined.length,
    page: pageN,
    pageSize: PAGE_SIZE,
    hasMore,
    stats: getStatsSnapshot(),
    topSeeded: topRows.map(formatTorrentSummary),
    recentSearches,
  });
});

// --- Live Public Web Index (Open-Access Archive Search) ---
app.get('/api/web-search', async (req: AuthedRequest, res: Response) => {
  resolveSessionUser(req);
  const q = String(req.query.q || '').trim().slice(0, 100);
  const cat = String(req.query.cat || '').trim();
  const sort = String(req.query.sort || 'downloads') === 'date' ? 'date' : 'downloads';
  const pageRaw = Number.parseInt(String(req.query.page || '1'), 10);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? pageRaw : 1;

  if (req.authUser && q && page === 1) {
    const db = getDb();
    const now = Math.floor(Date.now() / 1000);
    db.prepare('DELETE FROM search_history WHERE user_id = ? AND term = ? COLLATE NOCASE').run(req.authUser.id, q);
    db.prepare('INSERT INTO search_history(user_id, term, created) VALUES(?, ?, ?)').run(req.authUser.id, q, now);
  }

  try {
    const result = await searchWebArchive({ q, cat, sort, page, rows: 20 });
    res.json({
      items: result.items,
      audioTracks: result.audioTracks,
      total: result.total,
      page,
      pageSize: 20,
      hasMore: page * 20 < result.total,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Could not reach public archive search.' });
  }
});

app.get('/api/web-search/:identifier', async (req: Request, res: Response) => {
  const { identifier } = req.params;
  if (!isValidIdentifier(identifier)) {
    res.status(400).json({ error: 'Invalid archive identifier.' });
    return;
  }
  try {
    const detail = await getWebItemDetail(identifier);
    res.json(detail);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Archive item not found.' });
  }
});

app.get('/api/web-search/:identifier/torrent', async (req: Request, res: Response) => {
  const { identifier } = req.params;
  if (!isValidIdentifier(identifier)) {
    res.status(400).send('Invalid identifier');
    return;
  }
  try {
    const buf = await fetchWebTorrentBuffer(identifier);
    const safeName = identifier.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 80) || 'download';
    res.setHeader('Content-Type', 'application/x-bittorrent');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.torrent"`);
    res.send(buf);
  } catch {
    res.status(404).send('Torrent file not available for this item.');
  }
});

app.get('/api/web-search/:identifier/magnet', async (req: Request, res: Response) => {
  const { identifier } = req.params;
  if (!isValidIdentifier(identifier)) {
    res.status(400).json({ error: 'Invalid identifier' });
    return;
  }
  try {
    const buf = await fetchWebTorrentBuffer(identifier);
    const parsed = parseTorrent(buf);
    const magnet = buildMagnet(parsed.name || identifier, parsed.infohash, JSON.stringify(parsed.trackers));
    res.json({ magnet, infohash: parsed.infohash });
  } catch {
    res.status(404).json({ error: 'Magnet link unavailable for this item.' });
  }
});

// --- Upload (Torrents & Direct Files) ---
app.post('/api/upload', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!rateOk(`upload:${user.id}`, 30, 3600)) {
    res.status(429).json({ error: 'Upload limit reached (30 per hour).' });
    return;
  }

  uploadMiddleware.single('file')(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: `File exceeds the ${MAX_DIRECT_FILE_MB} MB upload limit.` });
        return;
      }
      res.status(400).json({ error: 'Could not read uploaded file.' });
      return;
    }

    const file = req.file;
    if (!file || !file.buffer || file.buffer.length === 0) {
      res.status(400).json({ error: 'Please choose a non-empty file.' });
      return;
    }

    const rights = String(req.body?.rights || '');
    if (rights !== 'true' && rights !== '1' && rights !== 'on') {
      res.status(400).json({ error: 'You must confirm you have the right to share this content.' });
      return;
    }

    const mode = String(req.body?.mode || 'direct');
    const rawCat = String(req.body?.category || 'Other');
    const category = (CATEGORIES as readonly string[]).includes(rawCat) ? rawCat : 'Other';
    const description = String(req.body?.description || '').slice(0, 2000);
    const needsReview = REQUIRE_APPROVAL && hasAnyAdmin() && !isUserAdmin(user);
    const approvedVal = needsReview ? 0 : 1;
    const now = Math.floor(Date.now() / 1000);
    const db = getDb();

    if (mode === 'torrent') {
      if (file.buffer.length > MAX_TORRENT_UPLOAD) {
        res.status(413).json({ error: '.torrent file exceeds 5 MB limit.' });
        return;
      }
      let parsed;
      try {
        parsed = parseTorrent(file.buffer);
      } catch (parseErr) {
        res.status(400).json({ error: parseErr instanceof Error ? parseErr.message : 'Invalid .torrent file.' });
        return;
      }

      try {
        const info = db
          .prepare(
            `INSERT INTO torrents(name, infohash, size, category, description, files, trackers, created, user_id, approved)
             VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            parsed.name.slice(0, 300),
            parsed.infohash,
            parsed.size,
            category,
            description,
            JSON.stringify(parsed.files),
            JSON.stringify(parsed.trackers),
            now,
            user.id,
            approvedVal
          );
        const tid = Number(info.lastInsertRowid);
        const destPath = safeConfinedPath(TORRENT_DIR, `${parsed.infohash}.torrent`);
        fs.writeFileSync(destPath, file.buffer);
        void scrapeAll(new Set([parsed.infohash])).catch(() => {});
        res.status(201).json({
          type: 'torrent',
          id: tid,
          approved: Boolean(approvedVal),
        });
      } catch (dbErr) {
        const msg = dbErr instanceof Error ? dbErr.message : '';
        if (msg.includes('UNIQUE')) {
          res.status(409).json({ error: 'That torrent is already listed in SeedShelf.' });
          return;
        }
        res.status(500).json({ error: 'Failed to save torrent.' });
      }
      return;
    }

    // Direct file share
    if (file.buffer.length > MAX_DIRECT_FILE) {
      res.status(413).json({ error: `File exceeds the ${MAX_DIRECT_FILE_MB} MB limit.` });
      return;
    }

    const visibility = req.body?.visibility === 'private' ? 'private' : 'public';
    const recipient = String(req.body?.recipient || '').trim().slice(0, 160);
    const expParsed = Number.parseInt(String(req.body?.expiryDays ?? DEFAULT_EXPIRY_DAYS), 10);
    const expDays = Number.isFinite(expParsed) && expParsed >= 0 ? expParsed : DEFAULT_EXPIRY_DAYS;
    const expires = expDays > 0 ? now + expDays * 86400 : null;
    const safeName =
      path
        .basename(file.originalname || 'file')
        .replace(/\0/g, '')
        .trim()
        .slice(0, 240) || 'file';
    const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
    const storedName = `${crypto.randomBytes(16).toString('hex')}.bin`;
    const token = crypto.randomBytes(24).toString('base64url');
    const mimeType = guessMimeType(safeName);

    const destPath = safeConfinedPath(SHARE_DIR, storedName);
    fs.writeFileSync(destPath, file.buffer);

    const info = db
      .prepare(
        `INSERT INTO shared_files(token, name, stored_name, mime_type, size, sha256, category, description,
         visibility, recipient, expires, created, user_id, approved)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        token,
        safeName,
        storedName,
        mimeType,
        file.buffer.length,
        sha256,
        category,
        description,
        visibility,
        recipient,
        expires,
        now,
        user.id,
        approvedVal
      );

    const fid = Number(info.lastInsertRowid);
    res.status(201).json({
      type: 'file',
      id: fid,
      token: visibility === 'private' ? token : undefined,
      slug: slugify(safeName),
      visibility,
      approved: Boolean(approvedVal),
    });
  });
});

// --- Torrent detail, scrape, download, delete ---
app.get('/api/torrents/:id', (req: AuthedRequest, res: Response) => {
  resolveSessionUser(req);
  const tid = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(tid)) {
    res.status(404).json({ error: 'Torrent not found' });
    return;
  }
  const db = getDb();
  const r = db
    .prepare('SELECT t.*, u.username FROM torrents t LEFT JOIN users u ON u.id = t.user_id WHERE t.id = ?')
    .get(tid) as TorrentRow | undefined;

  if (!r) {
    res.status(404).json({ error: 'Torrent not found' });
    return;
  }
  const user = req.authUser;
  const visible = isTorrentVisible(r);
  const manageable = canManage(user, r.user_id);
  if (!visible && !manageable) {
    res.status(404).json({ error: 'Torrent not found' });
    return;
  }

  let files: Array<[string, number]> = [];
  let trackers: string[] = [];
  try {
    files = JSON.parse(r.files || '[]');
  } catch {
    files = [];
  }
  try {
    trackers = JSON.parse(r.trackers || '[]');
  } catch {
    trackers = [];
  }

  res.json({
    ...formatTorrentSummary(r),
    username: r.username || 'anonymous',
    files,
    trackers,
    visible,
    canManage: manageable,
  });
});

app.post('/api/torrents/:id/scrape', async (req: AuthedRequest, res: Response) => {
  resolveSessionUser(req);
  const tid = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(tid)) {
    res.status(404).json({ error: 'Torrent not found' });
    return;
  }
  if (!rateOk(`scrape:${getClientIp(req)}:${tid}`, 3, 60)) {
    res.status(429).json({ error: 'Scrape requested recently. Please wait a minute.' });
    return;
  }
  const db = getDb();
  const r = db.prepare('SELECT id, infohash, approved, reports, user_id FROM torrents WHERE id = ?').get(tid) as
    | TorrentRow
    | undefined;
  if (!r || (!isTorrentVisible(r) && !canManage(req.authUser, r.user_id))) {
    res.status(404).json({ error: 'Torrent not found' });
    return;
  }
  await scrapeAll(new Set([r.infohash]));
  const updated = db.prepare('SELECT seeders, leechers, scraped FROM torrents WHERE id = ?').get(tid) as {
    seeders: number | null;
    leechers: number | null;
    scraped: number | null;
  };
  res.json(updated);
});

app.get('/api/torrents/:id/download', (req: AuthedRequest, res: Response) => {
  resolveSessionUser(req);
  const tid = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(tid)) {
    res.status(404).send('Not found');
    return;
  }
  const db = getDb();
  const r = db.prepare('SELECT * FROM torrents WHERE id = ?').get(tid) as TorrentRow | undefined;
  if (!r || (!isTorrentVisible(r) && !canManage(req.authUser, r.user_id))) {
    res.status(404).send('Not found');
    return;
  }

  let filePath: string;
  try {
    filePath = safeConfinedPath(TORRENT_DIR, `${r.infohash}.torrent`);
  } catch {
    res.status(404).send('Not found');
    return;
  }
  if (!fs.existsSync(filePath)) {
    res.status(404).send('Not found');
    return;
  }

  db.prepare('UPDATE torrents SET downloads = downloads + 1 WHERE id = ?').run(tid);
  if (req.authUser) {
    db.prepare('DELETE FROM download_history WHERE user_id = ? AND torrent_id = ?').run(req.authUser.id, tid);
    db.prepare('INSERT INTO download_history(user_id, torrent_id, created) VALUES(?, ?, ?)').run(
      req.authUser.id,
      tid,
      Math.floor(Date.now() / 1000)
    );
  }

  const safeName = r.name.replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 80) || 'download';
  res.setHeader('Content-Type', 'application/x-bittorrent');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}.torrent"`);
  res.send(fs.readFileSync(filePath));
});

app.delete('/api/torrents/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const tid = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(tid)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  const db = getDb();
  const r = db.prepare('SELECT infohash, user_id FROM torrents WHERE id = ?').get(tid) as
    | { infohash: string; user_id: number | null }
    | undefined;
  if (!r) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  if (!canManage(req.authUser, r.user_id)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  db.prepare('DELETE FROM torrents WHERE id = ?').run(tid);
  try {
    const fp = safeConfinedPath(TORRENT_DIR, `${r.infohash}.torrent`);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
  } catch {
    // ignore
  }
  res.json({ ok: true });
});

// --- Direct File Detail & Private Link ---
app.get('/api/files/:id', (req: AuthedRequest, res: Response) => {
  resolveSessionUser(req);
  const fid = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(fid)) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  const db = getDb();
  const r = db
    .prepare('SELECT f.*, u.username FROM shared_files f LEFT JOIN users u ON u.id = f.user_id WHERE f.id = ?')
    .get(fid) as SharedFileRow | undefined;

  if (!r || r.visibility !== 'public') {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  const visible = isFileVisible(r);
  const manageable = canManage(req.authUser, r.user_id);
  if (!visible && !manageable) {
    res.status(404).json({ error: 'File not found' });
    return;
  }
  res.json({
    ...formatFileSummary(r),
    username: r.username || 'anonymous',
    expired: isExpired(r.expires),
    visible,
    canManage: manageable,
  });
});

app.get('/api/private/:token', (req: AuthedRequest, res: Response) => {
  resolveSessionUser(req);
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const db = getDb();
  const r = db
    .prepare('SELECT f.*, u.username FROM shared_files f LEFT JOIN users u ON u.id = f.user_id WHERE f.token = ?')
    .get(req.params.token) as SharedFileRow | undefined;
  if (!r) {
    res.status(404).json({ error: 'Private link not found' });
    return;
  }
  const manageable = canManage(req.authUser, r.user_id);
  if ((r.reports || 0) >= HIDE_AFTER_REPORTS && !manageable) {
    res.status(404).json({ error: 'Private link unavailable' });
    return;
  }
  res.json({
    ...formatFileSummary(r),
    token: r.token,
    username: r.username || 'anonymous',
    expired: isExpired(r.expires),
    visible: !isExpired(r.expires) && Boolean(r.approved) && (r.reports || 0) < HIDE_AFTER_REPORTS,
    canManage: manageable,
  });
});

function sendSharedFileDownload(req: AuthedRequest, res: Response, r: SharedFileRow, isPrivate: boolean) {
  if (isExpired(r.expires)) {
    res.status(410).send('This shared file link has expired.');
    return;
  }
  let filePath: string;
  try {
    filePath = safeConfinedPath(SHARE_DIR, r.stored_name);
  } catch {
    res.status(404).send('Not found');
    return;
  }
  if (!fs.existsSync(filePath)) {
    res.status(404).send('Not found');
    return;
  }

  const db = getDb();
  db.prepare('UPDATE shared_files SET downloads = downloads + 1 WHERE id = ?').run(r.id);
  if (req.authUser && !isPrivate) {
    db.prepare('DELETE FROM download_history WHERE user_id = ? AND file_id = ?').run(req.authUser.id, r.id);
    db.prepare('INSERT INTO download_history(user_id, file_id, created) VALUES(?, ?, ?)').run(
      req.authUser.id,
      r.id,
      Math.floor(Date.now() / 1000)
    );
  }

  const safeName = r.name.replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 120) || 'download';
  res.setHeader('Content-Type', r.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  if (isPrivate) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  res.sendFile(filePath);
}

app.get('/api/files/:id/download', (req: AuthedRequest, res: Response) => {
  resolveSessionUser(req);
  const fid = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(fid)) {
    res.status(404).send('Not found');
    return;
  }
  const db = getDb();
  const r = db.prepare('SELECT * FROM shared_files WHERE id = ?').get(fid) as SharedFileRow | undefined;
  if (!r || r.visibility !== 'public') {
    res.status(404).send('Not found');
    return;
  }
  if (!isFileVisible(r) && !canManage(req.authUser, r.user_id)) {
    res.status(404).send('Not found');
    return;
  }
  sendSharedFileDownload(req, res, r, false);
});

app.get('/api/private/:token/download', (req: AuthedRequest, res: Response) => {
  resolveSessionUser(req);
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const db = getDb();
  const r = db.prepare('SELECT * FROM shared_files WHERE token = ?').get(req.params.token) as SharedFileRow | undefined;
  if (!r) {
    res.status(404).send('Not found');
    return;
  }
  const manageable = canManage(req.authUser, r.user_id);
  if ((r.reports || 0) >= HIDE_AFTER_REPORTS && !manageable) {
    res.status(404).send('Not found');
    return;
  }
  if (!r.approved && !manageable) {
    res.status(403).send('Pending moderation approval');
    return;
  }
  sendSharedFileDownload(req, res, r, true);
});

app.delete('/api/files/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const fid = Number.parseInt(req.params.id, 10);
  if (!Number.isFinite(fid)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  const db = getDb();
  const r = db.prepare('SELECT stored_name, user_id FROM shared_files WHERE id = ?').get(fid) as
    | { stored_name: string; user_id: number | null }
    | undefined;
  if (!r) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  if (!canManage(req.authUser, r.user_id)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  db.prepare('DELETE FROM shared_files WHERE id = ?').run(fid);
  try {
    const fp = safeConfinedPath(SHARE_DIR, r.stored_name);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
  } catch {
    // ignore
  }
  res.json({ ok: true });
});

// --- Reporting ---
app.post('/api/report/:kind/:id', (req: Request, res: Response) => {
  const { kind, id } = req.params;
  const numId = Number.parseInt(id, 10);
  if ((kind !== 't' && kind !== 'f') || !Number.isFinite(numId)) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  if (!rateOk(`report:${getClientIp(req)}:${kind}:${numId}`, 1, 3600)) {
    res.status(429).json({ error: 'You already reported this item recently.' });
    return;
  }
  const db = getDb();
  if (kind === 't') {
    db.prepare('UPDATE torrents SET reports = reports + 1 WHERE id = ?').run(numId);
  } else {
    db.prepare('UPDATE shared_files SET reports = reports + 1 WHERE id = ?').run(numId);
  }
  res.json({ ok: true });
});

// --- My Uploads & History ---
app.get('/api/mine', requireAuth, (req: AuthedRequest, res: Response) => {
  purgeExpiredShares();
  const user = req.authUser!;
  const db = getDb();
  const torrents = db
    .prepare('SELECT * FROM torrents WHERE user_id = ? ORDER BY created DESC LIMIT 100')
    .all(user.id) as unknown as TorrentRow[];
  const files = db
    .prepare('SELECT * FROM shared_files WHERE user_id = ? ORDER BY created DESC LIMIT 100')
    .all(user.id) as unknown as SharedFileRow[];

  res.json({
    torrents: torrents.map((r) => ({
      ...formatTorrentSummary(r),
      status: isTorrentVisible(r) ? 'Live' : !r.approved ? 'Pending' : 'Hidden',
    })),
    files: files.map((r) => ({
      ...formatFileSummary(r),
      token: r.token,
      status: !r.approved ? 'Pending' : isExpired(r.expires) ? 'Expired' : (r.reports || 0) >= HIDE_AFTER_REPORTS ? 'Hidden' : 'Active',
    })),
  });
});

app.get('/api/history', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const db = getDb();
  const searches = db
    .prepare('SELECT id, term, created FROM search_history WHERE user_id = ? ORDER BY created DESC LIMIT 50')
    .all(user.id);
  const downloads = db
    .prepare(
      `SELECT h.id, h.created, h.torrent_id, h.file_id,
              t.name AS torrent_name, t.category AS torrent_category, t.size AS torrent_size,
              f.name AS file_name, f.category AS file_category, f.size AS file_size
       FROM download_history h
       LEFT JOIN torrents t ON t.id = h.torrent_id
       LEFT JOIN shared_files f ON f.id = h.file_id
       WHERE h.user_id = ? AND (t.id IS NOT NULL OR f.id IS NOT NULL)
       ORDER BY h.created DESC LIMIT 50`
    )
    .all(user.id);
  res.json({ searches, downloads });
});

app.post('/api/history/clear', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  const what = String(req.body?.what || 'all');
  const db = getDb();
  if (what === 'searches' || what === 'all') {
    db.prepare('DELETE FROM search_history WHERE user_id = ?').run(user.id);
  }
  if (what === 'downloads' || what === 'all') {
    db.prepare('DELETE FROM download_history WHERE user_id = ?').run(user.id);
  }
  res.json({ ok: true });
});

// --- Copyright Takedown ---
app.post('/api/takedown', (req: Request, res: Response) => {
  if (!rateOk(`takedown:${getClientIp(req)}`, 5, 3600)) {
    res.status(429).json({ error: 'Too many takedown notices. Try again later.' });
    return;
  }
  const reference = String(req.body?.reference || '').trim().slice(0, 300);
  const name = String(req.body?.name || '').trim().slice(0, 100);
  const email = String(req.body?.email || '').trim().slice(0, 200);
  const statement = String(req.body?.statement || '').trim().slice(0, 3000);
  const goodFaith = Boolean(req.body?.goodFaith);
  const accurate = Boolean(req.body?.accurate);

  if (!reference || !name || !statement || !email.includes('@') || !goodFaith || !accurate) {
    res.status(400).json({ error: 'Please complete every field and confirm both legal statements.' });
    return;
  }

  const db = getDb();
  let tid: number | null = null;
  let fid: number | null = null;

  const mt = reference.match(/\/t\/(\d+)/);
  const mf = reference.match(/\/f\/(\d+)/);
  const mh = reference.match(/\b[0-9a-fA-F]{40}\b/);
  const ms = reference.match(/\b[0-9a-fA-F]{64}\b/);

  if (mt) {
    const row = db.prepare('SELECT id FROM torrents WHERE id = ?').get(Number.parseInt(mt[1], 10)) as { id: number } | undefined;
    tid = row?.id ?? null;
  } else if (mf) {
    const row = db.prepare('SELECT id FROM shared_files WHERE id = ?').get(Number.parseInt(mf[1], 10)) as { id: number } | undefined;
    fid = row?.id ?? null;
  } else if (ms) {
    const row = db.prepare('SELECT id FROM shared_files WHERE sha256 = ?').get(ms[0].toLowerCase()) as { id: number } | undefined;
    fid = row?.id ?? null;
  } else if (mh) {
    const row = db.prepare('SELECT id FROM torrents WHERE infohash = ?').get(mh[0].toLowerCase()) as { id: number } | undefined;
    tid = row?.id ?? null;
  }

  if (tid) db.prepare('UPDATE torrents SET approved = 0 WHERE id = ?').run(tid);
  if (fid) db.prepare('UPDATE shared_files SET approved = 0 WHERE id = ?').run(fid);

  db.prepare(
    `INSERT INTO takedowns(torrent_id, file_id, reference, name, email, statement, created, status)
     VALUES(?, ?, ?, ?, ?, ?, ?, 'open')`
  ).run(tid, fid, reference, name, email, statement, Math.floor(Date.now() / 1000));

  res.status(201).json({ ok: true, matched: Boolean(tid || fid) });
});

// --- Moderation & First-Run Admin Claim ---
app.post('/api/admin/claim', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.authUser!;
  if (!rateOk(`admin_claim:${getClientIp(req)}`, 5, 600)) {
    res.status(429).json({ error: 'Too many attempts. Try again later.' });
    return;
  }
  const db = getDb();
  const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  const passcodeInput = String(req.body?.passcode || '');

  if (envPasscode) {
    const inputBuf = Buffer.from(passcodeInput);
    const expectedBuf = Buffer.from(envPasscode);
    if (inputBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(inputBuf, expectedBuf)) {
      res.status(403).json({ error: 'Invalid admin passcode.' });
      return;
    }
    db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(user.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as unknown as DbUser;
    res.json({ user: serializeUser(updated) });
    return;
  }

  const storedHashRow = db.prepare("SELECT value FROM settings WHERE key = 'admin_passcode_hash'").get() as
    | { value: string }
    | undefined;

  if (storedHashRow?.value) {
    if (!checkPassword(passcodeInput.slice(0, 200), storedHashRow.value)) {
      res.status(403).json({ error: 'Invalid admin passcode.' });
      return;
    }
    db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(user.id);
    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as unknown as DbUser;
    res.json({ user: serializeUser(updated) });
    return;
  }

  if (hasAnyAdmin()) {
    res.status(403).json({ error: 'An administrator has already been configured.' });
    return;
  }

  // First-run atomic bootstrap: claim admin & set optional moderator passcode
  if (passcodeInput.length < 8 || passcodeInput.length > 200) {
    res.status(400).json({ error: 'Choose an admin passcode (8-200 characters) to lock future claims.' });
    return;
  }
  const hash = hashPassword(passcodeInput);
  db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES('admin_passcode_hash', ?)").run(hash);
  db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(user.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as unknown as DbUser;
  res.json({ user: serializeUser(updated) });
});

app.get('/api/admin/overview', requireAdmin, (_req: AuthedRequest, res: Response) => {
  const db = getDb();
  const pendingTorrents = db
    .prepare(
      `SELECT t.*, u.username FROM torrents t LEFT JOIN users u ON u.id = t.user_id WHERE t.approved = 0 ORDER BY t.created`
    )
    .all() as unknown as TorrentRow[];
  const pendingFiles = db
    .prepare(
      `SELECT f.*, u.username FROM shared_files f LEFT JOIN users u ON u.id = f.user_id WHERE f.approved = 0 ORDER BY f.created`
    )
    .all() as unknown as SharedFileRow[];
  const reportedTorrents = db
    .prepare(`SELECT * FROM torrents WHERE reports > 0 ORDER BY reports DESC LIMIT 100`)
    .all() as unknown as TorrentRow[];
  const reportedFiles = db
    .prepare(`SELECT * FROM shared_files WHERE reports > 0 ORDER BY reports DESC LIMIT 100`)
    .all() as unknown as SharedFileRow[];
  const takedowns = db
    .prepare(`SELECT * FROM takedowns ORDER BY (status = 'open') DESC, created DESC LIMIT 50`)
    .all();

  res.json({
    pendingTorrents: pendingTorrents.map((r) => ({ ...formatTorrentSummary(r), username: r.username || 'unknown' })),
    pendingFiles: pendingFiles.map((r) => ({
      ...formatFileSummary(r),
      token: r.token,
      username: r.username || 'unknown',
    })),
    reportedTorrents: reportedTorrents.map(formatTorrentSummary),
    reportedFiles: reportedFiles.map((r) => ({ ...formatFileSummary(r), token: r.token })),
    takedowns,
    storage: getStorageSummary(),
  });
});

app.post('/api/admin/action', requireAdmin, (req: AuthedRequest, res: Response) => {
  const action = String(req.body?.action || '');
  const id = Number.parseInt(String(req.body?.id || ''), 10);
  if (!Number.isFinite(id)) {
    res.status(400).json({ error: 'Invalid item ID' });
    return;
  }
  const sqlMap: Record<string, string> = {
    approve_t: 'UPDATE torrents SET approved = 1 WHERE id = ?',
    approve_f: 'UPDATE shared_files SET approved = 1 WHERE id = ?',
    dismiss_t: 'UPDATE torrents SET reports = 0 WHERE id = ?',
    dismiss_f: 'UPDATE shared_files SET reports = 0 WHERE id = ?',
    takedown: "UPDATE takedowns SET status = 'handled' WHERE id = ?",
  };
  const sql = sqlMap[action];
  if (!sql) {
    res.status(400).json({ error: 'Unknown moderation action' });
    return;
  }
  getDb().prepare(sql).run(id);
  res.json({ ok: true });
});

app.post('/api/admin/backup', requireAdmin, (_req: AuthedRequest, res: Response) => {
  try {
    const outPath = createDatabaseBackup(path.resolve(process.cwd(), 'data', 'backups'));
    const stat = fs.statSync(outPath);
    res.json({
      ok: true,
      filename: path.basename(outPath),
      bytes: stat.size,
      created: Math.floor(Date.now() / 1000),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Backup failed' });
  }
});

async function startServer() {
  startBackgroundTasks();
  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  const server = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    // Keep HMR disabled without triggering browser WebSocket errors from @vite/client
    server.on('upgrade', (req, socket) => {
      const proto = String(req.headers['sec-websocket-protocol'] || '');
      const key = req.headers['sec-websocket-key'];
      if (!key || !proto.includes('vite-hmr')) {
        socket.destroy();
        return;
      }
      const accept = crypto
        .createHash('sha1')
        .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64');
      socket.on('error', () => {});
      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${accept}`,
          'Sec-WebSocket-Protocol: vite-hmr',
          '',
          '',
        ].join('\r\n')
      );
      const payload = Buffer.from('{"type":"connected"}');
      socket.write(Buffer.concat([Buffer.from([0x81, payload.length]), payload]));
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`SeedShelf running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SeedShelf server:', err);
  process.exit(1);
});
