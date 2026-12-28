import crypto from 'node:crypto';

export type BencodeValue =
  | number
  | Buffer
  | BencodeValue[]
  | { [key: string]: BencodeValue };

interface DecodeResult {
  value: BencodeValue;
  next: number;
}

export function bdecode(
  buf: Buffer,
  offset = 0,
  depth = 0,
  keyEncoding: BufferEncoding = 'utf8'
): DecodeResult {
  if (depth > 50) {
    throw new Error('Bencode nesting too deep');
  }
  if (offset >= buf.length) {
    throw new Error('Unexpected end of bencode stream');
  }
  const ch = buf[offset];

  // Integer: i<num>e
  if (ch === 0x69 /* 'i' */) {
    const end = buf.indexOf(0x65 /* 'e' */, offset + 1);
    if (end === -1) throw new Error('Unterminated bencode integer');
    const numStr = buf.subarray(offset + 1, end).toString('ascii');
    if (!/^-?\d+$/.test(numStr)) throw new Error('Invalid bencode integer');
    return { value: Number.parseInt(numStr, 10), next: end + 1 };
  }

  // List: l...e
  if (ch === 0x6c /* 'l' */) {
    let cur = offset + 1;
    const out: BencodeValue[] = [];
    while (cur < buf.length && buf[cur] !== 0x65 /* 'e' */) {
      const item = bdecode(buf, cur, depth + 1, keyEncoding);
      out.push(item.value);
      cur = item.next;
    }
    if (cur >= buf.length) throw new Error('Unterminated bencode list');
    return { value: out, next: cur + 1 };
  }

  // Dict: d...e
  if (ch === 0x64 /* 'd' */) {
    let cur = offset + 1;
    const out: { [key: string]: BencodeValue } = {};
    while (cur < buf.length && buf[cur] !== 0x65 /* 'e' */) {
      const kRes = bdecode(buf, cur, depth + 1, keyEncoding);
      if (!Buffer.isBuffer(kRes.value)) throw new Error('Bencode dict key must be bytes');
      const vRes = bdecode(buf, kRes.next, depth + 1, keyEncoding);
      out[kRes.value.toString(keyEncoding)] = vRes.value;
      cur = vRes.next;
    }
    if (cur >= buf.length) throw new Error('Unterminated bencode dict');
    return { value: out, next: cur + 1 };
  }

  // Byte string: <len>:<bytes>
  if (ch >= 0x30 && ch <= 0x39) {
    const colon = buf.indexOf(0x3a /* ':' */, offset);
    if (colon === -1) throw new Error('Invalid bencode string length');
    const len = Number.parseInt(buf.subarray(offset, colon).toString('ascii'), 10);
    if (!Number.isFinite(len) || len < 0) throw new Error('Invalid bencode string length');
    const start = colon + 1;
    const end = start + len;
    if (end > buf.length) throw new Error('Truncated bencode string');
    return { value: buf.subarray(start, end), next: end };
  }

  throw new Error('Invalid bencode token');
}

export interface ParsedTorrent {
  name: string;
  infohash: string;
  size: number;
  files: Array<[string, number]>;
  trackers: string[];
}

export function parseTorrent(data: Buffer): ParsedTorrent {
  try {
    if (data.length < 2 || data[0] !== 0x64 /* 'd' */) {
      throw new Error('Not a torrent dictionary');
    }

    let cur = 1;
    const meta: { [key: string]: BencodeValue } = {};
    let infoRaw: Buffer | null = null;

    while (cur < data.length && data[cur] !== 0x65 /* 'e' */) {
      const kRes = bdecode(data, cur, 1);
      if (!Buffer.isBuffer(kRes.value)) throw new Error('Invalid dict key');
      const key = kRes.value.toString('utf8');
      const valStart = kRes.next;
      const vRes = bdecode(data, valStart, 1);
      if (key === 'info') {
        infoRaw = data.subarray(valStart, vRes.next);
      }
      meta[key] = vRes.value;
      cur = vRes.next;
    }

    if (!infoRaw || typeof meta.info !== 'object' || meta.info === null || Buffer.isBuffer(meta.info) || Array.isArray(meta.info)) {
      throw new Error('Missing info dictionary');
    }

    const info = meta.info as { [key: string]: BencodeValue };
    const nameBuf = info.name;
    if (!Buffer.isBuffer(nameBuf)) throw new Error('Missing torrent name');
    const name = nameBuf.toString('utf8');

    const files: Array<[string, number]> = [];
    if (Array.isArray(info.files)) {
      for (const entry of info.files) {
        if (typeof entry !== 'object' || entry === null || Buffer.isBuffer(entry) || Array.isArray(entry)) {
          throw new Error('Invalid file entry');
        }
        const fObj = entry as { [key: string]: BencodeValue };
        const lengthVal = fObj.length;
        const pathParts = fObj.path;
        if (typeof lengthVal !== 'number' || !Array.isArray(pathParts)) {
          throw new Error('Invalid file length or path');
        }
        const joined = pathParts
          .map((p) => (Buffer.isBuffer(p) ? p.toString('utf8') : String(p)))
          .join('/');
        files.push([joined, lengthVal]);
      }
    } else if (typeof info.length === 'number') {
      files.push([name, info.length]);
    } else {
      throw new Error('Missing file length');
    }

    const trackers: string[] = [];
    if (Buffer.isBuffer(meta.announce)) {
      const a = meta.announce.toString('utf8').trim();
      if (a) trackers.push(a);
    }
    if (Array.isArray(meta['announce-list'])) {
      for (const tier of meta['announce-list']) {
        if (Array.isArray(tier)) {
          for (const t of tier) {
            if (Buffer.isBuffer(t)) {
              const s = t.toString('utf8').trim();
              if (s && !trackers.includes(s)) trackers.push(s);
            }
          }
        }
      }
    }

    const infohash = crypto.createHash('sha1').update(infoRaw).digest('hex');
    const totalSize = files.reduce((acc, [, s]) => acc + s, 0);

    return {
      name,
      infohash,
      size: totalSize,
      files: files.slice(0, 500),
      trackers: trackers.slice(0, 10),
    };
  } catch {
    throw new Error('Invalid .torrent file');
  }
}

export function buildMagnet(name: string, infohash: string, trackersJson: string | null | undefined): string {
  let m = `magnet:?xt=urn:btih:${infohash}&dn=${encodeURIComponent(name)}`;
  try {
    const list = JSON.parse(trackersJson || '[]');
    if (Array.isArray(list)) {
      for (const t of list) {
        if (typeof t === 'string' && t) {
          m += `&tr=${encodeURIComponent(t)}`;
        }
      }
    }
  } catch {
    // Ignore malformed trackers JSON
  }
  return m;
}
