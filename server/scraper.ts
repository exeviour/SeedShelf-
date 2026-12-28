import crypto from 'node:crypto';
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { bdecode } from './bencode.ts';
import { ALLOW_PRIVATE_TRACKERS, SCRAPE_INTERVAL_SEC } from './config.ts';
import { getDb, purgeExpiredShares } from './db.ts';

function isPublicIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
  if (a >= 224) return false; // multicast / reserved
  return true;
}

function isPublicIp(ip: string): boolean {
  if (ALLOW_PRIVATE_TRACKERS) return true;
  if (net.isIPv4(ip)) return isPublicIpv4(ip);
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    if (low === '::1' || low === '::') return false;
    if (low.startsWith('fe80:') || low.startsWith('fc') || low.startsWith('fd')) return false;
    if (low.startsWith('::ffff:')) {
      return isPublicIpv4(low.slice(7));
    }
    return true;
  }
  return false;
}

async function resolvePublicHost(hostname: string): Promise<string | null> {
  if (net.isIP(hostname)) {
    return isPublicIp(hostname) ? hostname : null;
  }
  try {
    const records = await dns.lookup(hostname, { family: 4, all: true });
    for (const r of records) {
      if (isPublicIp(r.address)) return r.address;
    }
  } catch {
    return null;
  }
  return null;
}

function percentEncodeHex(hex: string): string {
  const bytes = Buffer.from(hex, 'hex');
  let out = '';
  for (const byte of bytes) {
    if (
      (byte >= 0x30 && byte <= 0x39) ||
      (byte >= 0x41 && byte <= 0x5a) ||
      (byte >= 0x61 && byte <= 0x7a) ||
      byte === 0x2d ||
      byte === 0x2e ||
      byte === 0x5f ||
      byte === 0x7e
    ) {
      out += String.fromCharCode(byte);
    } else {
      out += '%' + byte.toString(16).padStart(2, '0').toUpperCase();
    }
  }
  return out;
}

async function scrapeUdp(urlStr: string, hashes: string[]): Promise<Record<string, [number, number]>> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return {};
  }
  const port = Number.parseInt(parsed.port, 10);
  if (!parsed.hostname || !port || port < 1 || port > 65535) return {};
  const addr = await resolvePublicHost(parsed.hostname);
  if (!addr) return {};

  return await new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    let settled = false;
    const finish = (res: Record<string, [number, number]>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        sock.close();
      } catch {
        // ignore
      }
      resolve(res);
    };

    const timer = setTimeout(() => finish({}), 5000);
    const connectTid = crypto.randomBytes(4).readUInt32BE(0);
    let stage: 'connect' | 'scrape' = 'connect';
    let scrapeTid = 0;

    sock.on('error', () => finish({}));
    sock.on('message', (msg) => {
      try {
        if (stage === 'connect') {
          if (msg.length < 16) return finish({});
          const action = msg.readUInt32BE(0);
          const rtid = msg.readUInt32BE(4);
          if (action !== 0 || rtid !== connectTid) return finish({});
          const connId = msg.subarray(8, 16);
          stage = 'scrape';
          scrapeTid = crypto.randomBytes(4).readUInt32BE(0);
          const header = Buffer.alloc(16);
          connId.copy(header, 0);
          header.writeUInt32BE(2, 8); // scrape action
          header.writeUInt32BE(scrapeTid, 12);
          const hashBufs = hashes.map((h) => Buffer.from(h, 'hex'));
          const pkt = Buffer.concat([header, ...hashBufs]);
          sock.send(pkt, port, addr);
        } else {
          if (msg.length < 8) return finish({});
          const action = msg.readUInt32BE(0);
          const rtid = msg.readUInt32BE(4);
          if (action !== 2 || rtid !== scrapeTid) return finish({});
          const out: Record<string, [number, number]> = {};
          for (let i = 0; i < hashes.length; i++) {
            const off = 8 + 12 * i;
            if (msg.length < off + 12) break;
            const seeders = msg.readUInt32BE(off);
            const leechers = msg.readUInt32BE(off + 8);
            out[hashes[i]] = [seeders, leechers];
          }
          finish(out);
        }
      } catch {
        finish({});
      }
    });

    const connectReq = Buffer.alloc(16);
    connectReq.writeBigUInt64BE(0x41727101980n, 0);
    connectReq.writeUInt32BE(0, 8);
    connectReq.writeUInt32BE(connectTid, 12);
    sock.send(connectReq, port, addr);
  });
}

async function scrapeHttp(urlStr: string, hashes: string[]): Promise<Record<string, [number, number]>> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return {};
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return {};
  if (!parsed.hostname) return {};
  const resolvedIp = await resolvePublicHost(parsed.hostname);
  if (!resolvedIp) return {};

  const lastSlash = parsed.pathname.lastIndexOf('/');
  const head = lastSlash >= 0 ? parsed.pathname.slice(0, lastSlash) : '';
  const tail = lastSlash >= 0 ? parsed.pathname.slice(lastSlash + 1) : parsed.pathname;
  if (!tail.startsWith('announce')) return {};

  const scrapePath = `${head}/scrape${tail.slice('announce'.length)}`;
  const hashQuery = hashes.map((h) => `info_hash=${percentEncodeHex(h)}`).join('&');
  const existingQuery = parsed.search ? `${parsed.search.slice(1)}&` : '';
  const targetPath = `${scrapePath}?${existingQuery}${hashQuery}`;
  const port = parsed.port ? Number.parseInt(parsed.port, 10) : parsed.protocol === 'https:' ? 443 : 80;

  return await new Promise((resolve) => {
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      {
        host: resolvedIp,
        port,
        path: targetPath,
        method: 'GET',
        servername: parsed.hostname,
        headers: {
          Host: parsed.host,
          'User-Agent': 'SeedShelf/2.0',
        },
        timeout: 8000,
      },
      (res) => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return resolve({});
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total <= 1_000_000) chunks.push(chunk);
        });
        res.on('end', () => {
          try {
            const buf = Buffer.concat(chunks);
            const { value } = bdecode(buf, 0, 0, 'latin1');
            if (typeof value !== 'object' || value === null || Buffer.isBuffer(value) || Array.isArray(value)) {
              return resolve({});
            }
            const filesDict = value.files;
            if (typeof filesDict !== 'object' || filesDict === null || Buffer.isBuffer(filesDict) || Array.isArray(filesDict)) {
              return resolve({});
            }
            const out: Record<string, [number, number]> = {};
            for (const h of hashes) {
              const key = Buffer.from(h, 'hex').toString('latin1');
              const entry = (filesDict as Record<string, unknown>)[key];
              if (entry && typeof entry === 'object' && !Buffer.isBuffer(entry) && !Array.isArray(entry)) {
                const f = entry as Record<string, unknown>;
                out[h] = [Number(f.complete || 0), Number(f.incomplete || 0)];
              }
            }
            resolve(out);
          } catch {
            resolve({});
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolve({});
    });
    req.on('error', () => resolve({}));
    req.end();
  });
}

async function scrapeTracker(url: string, hashes: string[]): Promise<Record<string, [number, number]>> {
  try {
    if (url.startsWith('udp://')) return await scrapeUdp(url, hashes);
    return await scrapeHttp(url, hashes);
  } catch {
    return {};
  }
}

export async function scrapeAll(onlyHashes?: Set<string>): Promise<Record<string, [number, number]>> {
  const db = getDb();
  const rows = db.prepare('SELECT infohash, trackers FROM torrents').all() as Array<{
    infohash: string;
    trackers: string;
  }>;

  const byTracker = new Map<string, string[]>();
  for (const r of rows) {
    if (onlyHashes && !onlyHashes.has(r.infohash)) continue;
    let trackers: string[] = [];
    try {
      const parsed = JSON.parse(r.trackers || '[]');
      if (Array.isArray(parsed)) trackers = parsed.slice(0, 3);
    } catch {
      trackers = [];
    }
    for (const t of trackers) {
      if (typeof t === 'string' && t) {
        const list = byTracker.get(t) || [];
        list.push(r.infohash);
        byTracker.set(t, list);
      }
    }
  }

  const results: Record<string, [number, number]> = {};
  for (const [tracker, hs] of byTracker.entries()) {
    const todo = hs.filter((h) => !(h in results));
    for (let i = 0; i < todo.length; i += 70) {
      const batch = todo.slice(i, i + 70);
      const res = await scrapeTracker(tracker, batch);
      Object.assign(results, res);
    }
  }

  const now = Math.floor(Date.now() / 1000);
  const stmt = db.prepare('UPDATE torrents SET seeders = ?, leechers = ?, scraped = ? WHERE infohash = ?');
  for (const [h, [s, l]] of Object.entries(results)) {
    stmt.run(s, l, now, h);
  }
  return results;
}

export function startBackgroundTasks(): void {
  const runCycle = async () => {
    try {
      purgeExpiredShares();
      await scrapeAll();
    } catch (err) {
      console.error('Background maintenance cycle failed:', err);
    }
  };
  setInterval(runCycle, SCRAPE_INTERVAL_SEC * 1000).unref();
}
