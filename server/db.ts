import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  ADMIN_USERS,
  DB_PATH,
  HIDE_AFTER_REPORTS,
  SHARE_DIR,
  TORRENT_DIR,
  safeConfinedPath,
} from './config.ts';

let _db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!_db) {
    _db = new DatabaseSync(DB_PATH);
    _db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  }
  return _db;
}

export function initDb(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS torrents(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      infohash TEXT UNIQUE NOT NULL,
      size INTEGER NOT NULL,
      category TEXT NOT NULL,
      description TEXT DEFAULT '',
      files TEXT NOT NULL,
      trackers TEXT NOT NULL,
      created INTEGER NOT NULL,
      downloads INTEGER DEFAULT 0,
      reports INTEGER DEFAULT 0,
      user_id INTEGER,
      seeders INTEGER,
      leechers INTEGER,
      scraped INTEGER,
      approved INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS shared_files(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT DEFAULT '',
      visibility TEXT DEFAULT 'public',
      recipient TEXT DEFAULT '',
      expires INTEGER,
      created INTEGER NOT NULL,
      user_id INTEGER,
      downloads INTEGER DEFAULT 0,
      reports INTEGER DEFAULT 0,
      approved INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE COLLATE NOCASE NOT NULL,
      pw_hash TEXT NOT NULL,
      is_admin INTEGER DEFAULT 0,
      created INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions(
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS search_history(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      term TEXT NOT NULL,
      created INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS download_history(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      torrent_id INTEGER,
      file_id INTEGER,
      created INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS takedowns(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      torrent_id INTEGER,
      file_id INTEGER,
      reference TEXT NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      statement TEXT NOT NULL,
      created INTEGER NOT NULL,
      status TEXT DEFAULT 'open'
    );

    CREATE TABLE IF NOT EXISTS settings(
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

export interface DbUser {
  id: number;
  username: string;
  pw_hash: string;
  is_admin: number;
  created: number;
}

export interface TorrentRow {
  id: number;
  name: string;
  infohash: string;
  size: number;
  category: string;
  description: string;
  files: string;
  trackers: string;
  created: number;
  downloads: number;
  reports: number;
  user_id: number | null;
  seeders: number | null;
  leechers: number | null;
  scraped: number | null;
  approved: number;
  username?: string | null;
}

export interface SharedFileRow {
  id: number;
  token: string;
  name: string;
  stored_name: string;
  mime_type: string;
  size: number;
  sha256: string;
  category: string;
  description: string;
  visibility: string;
  recipient: string;
  expires: number | null;
  created: number;
  user_id: number | null;
  downloads: number;
  reports: number;
  approved: number;
  username?: string | null;
}

export function isUserAdmin(user: Pick<DbUser, 'username' | 'is_admin'> | null | undefined): boolean {
  if (!user) return false;
  if (Number(user.is_admin) === 1) return true;
  return ADMIN_USERS.has(user.username.toLowerCase());
}

export function hasAnyAdmin(): boolean {
  if (ADMIN_USERS.size > 0) return true;
  const db = getDb();
  const row = db.prepare('SELECT 1 AS found FROM users WHERE is_admin = 1 LIMIT 1').get() as { found?: number } | undefined;
  if (row?.found) return true;
  const passcodeRow = db.prepare("SELECT value FROM settings WHERE key = 'admin_passcode_hash'").get() as { value?: string } | undefined;
  return Boolean(passcodeRow?.value || (process.env.ADMIN_PASSCODE || '').trim());
}

export function isTorrentVisible(r: Pick<TorrentRow, 'approved' | 'reports'>): boolean {
  return Boolean(r.approved) && (Number(r.reports) || 0) < HIDE_AFTER_REPORTS;
}

export function isFileVisible(r: Pick<SharedFileRow, 'visibility' | 'expires' | 'approved' | 'reports'>): boolean {
  const now = Math.floor(Date.now() / 1000);
  const expired = Boolean(r.expires) && now >= Number(r.expires);
  return (
    r.visibility === 'public' &&
    !expired &&
    Boolean(r.approved) &&
    (Number(r.reports) || 0) < HIDE_AFTER_REPORTS
  );
}

export function purgeExpiredShares(): number {
  const now = Math.floor(Date.now() / 1000);
  const db = getDb();
  const rows = db
    .prepare('SELECT id, stored_name FROM shared_files WHERE expires IS NOT NULL AND expires <= ?')
    .all(now) as Array<{ id: number; stored_name: string }>;
  if (rows.length === 0) return 0;

  const del = db.prepare('DELETE FROM shared_files WHERE id = ?');
  for (const r of rows) {
    del.run(r.id);
    try {
      const target = safeConfinedPath(SHARE_DIR, r.stored_name);
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    } catch {
      // Ignore cleanup errors for missing files
    }
  }
  return rows.length;
}

export function getStatsSnapshot(): {
  torrentsCount: number;
  filesCount: number;
  totalDownloads: number;
} {
  const db = getDb();
  const now = Math.floor(Date.now() / 1000);
  const tRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt, COALESCE(SUM(downloads), 0) AS dl FROM torrents WHERE approved = 1 AND COALESCE(reports, 0) < ?`
    )
    .get(HIDE_AFTER_REPORTS) as { cnt: number; dl: number };
  const fRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt, COALESCE(SUM(downloads), 0) AS dl FROM shared_files
       WHERE visibility = 'public' AND approved = 1 AND COALESCE(reports, 0) < ? AND (expires IS NULL OR expires > ?)`
    )
    .get(HIDE_AFTER_REPORTS, now) as { cnt: number; dl: number };

  return {
    torrentsCount: Number(tRow?.cnt || 0),
    filesCount: Number(fRow?.cnt || 0),
    totalDownloads: Number(tRow?.dl || 0) + Number(fRow?.dl || 0),
  };
}

export function createDatabaseBackup(destDir: string, keep = 14): string {
  purgeExpiredShares();
  const resolvedDest = path.resolve(destDir);
  fs.mkdirSync(resolvedDest, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapshotPath = path.join(resolvedDest, `seedshelf-db-${stamp}.db`);
  const db = getDb();
  db.exec(`VACUUM INTO '${snapshotPath.replace(/'/g, "''")}'`);
  const files = fs
    .readdirSync(resolvedDest)
    .filter((f) => f.startsWith('seedshelf-db-') && f.endsWith('.db'))
    .sort();
  if (files.length > keep) {
    for (const old of files.slice(0, files.length - keep)) {
      try {
        fs.unlinkSync(path.join(resolvedDest, old));
      } catch {
        // Ignore cleanup failure
      }
    }
  }
  return snapshotPath;
}

export function getStorageSummary(): { torrentFiles: number; sharedFiles: number; dbBytes: number } {
  const torrentFiles = fs.existsSync(TORRENT_DIR) ? fs.readdirSync(TORRENT_DIR).length : 0;
  const sharedFiles = fs.existsSync(SHARE_DIR) ? fs.readdirSync(SHARE_DIR).length : 0;
  const dbBytes = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
  return { torrentFiles, sharedFiles, dbBytes };
}
