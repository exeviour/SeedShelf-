import fs from 'node:fs';
import path from 'node:path';

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.resolve(ROOT_DIR, 'data');
export const DB_PATH = path.resolve(DATA_DIR, 'seedshelf.db');
export const TORRENT_DIR = path.resolve(DATA_DIR, 'torrents');
export const SHARE_DIR = path.resolve(DATA_DIR, 'shares');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(TORRENT_DIR, { recursive: true });
fs.mkdirSync(SHARE_DIR, { recursive: true });

export const MAX_TORRENT_UPLOAD = 5 * 1024 * 1024;
export const MAX_DIRECT_FILE_MB = Math.max(1, Number.parseInt(process.env.MAX_DIRECT_FILE_MB || '100', 10) || 100);
export const MAX_DIRECT_FILE = MAX_DIRECT_FILE_MB * 1024 * 1024;
export const DEFAULT_EXPIRY_DAYS = Math.max(0, Number.parseInt(process.env.DEFAULT_EXPIRY_DAYS || '30', 10) || 0);
export const PAGE_SIZE = 25;
export const SESSION_TTL = 30 * 24 * 3600;
export const SCRAPE_INTERVAL_SEC = Math.max(60, Number.parseInt(process.env.SCRAPE_INTERVAL || '1800', 10) || 1800);
export const HIDE_AFTER_REPORTS = Math.max(1, Number.parseInt(process.env.HIDE_AFTER_REPORTS || '3', 10) || 3);
export const REQUIRE_APPROVAL = (process.env.REQUIRE_APPROVAL ?? '1') === '1';
export const ALLOW_PRIVATE_TRACKERS = process.env.ALLOW_PRIVATE_TRACKERS === '1';
export const TRUST_PROXY = (process.env.TRUST_PROXY ?? '1') === '1';
export const SECURE_COOKIES = process.env.SECURE_COOKIES === '1';
export const CONTACT_EMAIL = (process.env.CONTACT_EMAIL || '').trim();
export const LEGAL_JURISDICTION = (process.env.LEGAL_JURISDICTION || '').trim();

export const ADMIN_USERS = new Set(
  (process.env.ADMIN_USERS || '')
    .split(',')
    .map((u) => u.trim().toLowerCase())
    .filter(Boolean)
);

export const CATEGORIES = [
  'Software',
  'Linux/OS',
  'Documents/Books (public domain)',
  'Audio (CC)',
  'Video (CC)',
  'Images',
  'Games (open source)',
  'Archives/Datasets',
  'Other',
] as const;

export const EXPIRY_CHOICES = [
  { value: 0, label: 'Never' },
  { value: 1, label: '1 day' },
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
] as const;

export const USERNAME_RE = /^[A-Za-z0-9_-]{3,32}$/;

export function slugify(name: string): string {
  const s = (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s.slice(0, 60) || 'file';
}

export function isExpired(expires: number | null | undefined): boolean {
  if (!expires) return false;
  return Math.floor(Date.now() / 1000) >= Number(expires);
}

const attempts = new Map<string, number[]>();

export function rateOk(key: string, limit: number, windowSec: number): boolean {
  const now = Date.now() / 1000;
  const recent = (attempts.get(key) || []).filter((t) => now - t < windowSec);
  if (recent.length >= limit) {
    attempts.set(key, recent);
    return false;
  }
  recent.push(now);
  attempts.set(key, recent);
  return true;
}

export function safeConfinedPath(baseDir: string, filename: string): string {
  const cleanName = path.basename(filename);
  const resolved = path.resolve(baseDir, cleanName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}
