export function formatBytes(bytes: number | null | undefined): string {
  let n = Number(bytes) || 0;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  for (const unit of units) {
    if (n < 1024 || unit === 'TB') {
      return unit === 'B' ? `${Math.round(n)} B` : `${n.toFixed(1)} ${unit}`;
    }
    n /= 1024;
  }
  return `${n.toFixed(1)} PB`;
}

export function timeAgo(ts: number | null | undefined): string {
  if (!ts) return 'unknown';
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  const steps: Array<[number, string]> = [
    [86400 * 365, 'y'],
    [86400 * 30, 'mo'],
    [86400, 'd'],
    [3600, 'h'],
    [60, 'm'],
  ];
  for (const [sec, unit] of steps) {
    if (diff >= sec) {
      return `${Math.floor(diff / sec)}${unit} ago`;
    }
  }
  return 'just now';
}

export function formatExpiry(expires: number | null | undefined): string {
  if (!expires) return 'Never expires';
  const rem = expires - Math.floor(Date.now() / 1000);
  if (rem <= 0) return 'Expired';
  if (rem < 3600) return `Expires in ${Math.max(1, Math.floor(rem / 60))}m`;
  if (rem < 86400) return `Expires in ${Math.max(1, Math.floor(rem / 3600))}h`;
  return `Expires in ${Math.max(1, Math.floor(rem / 86400))}d`;
}

export function formatUtcTimestamp(ts: number | null | undefined): string {
  if (!ts) return 'not checked yet';
  const d = new Date(ts * 1000);
  return `checked ${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
