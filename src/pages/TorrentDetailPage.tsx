import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Download, Flag, Magnet, RefreshCw, Trash2 } from 'lucide-react';
import { apiRequest, downloadWithAuth } from '../lib/api';
import { copyToClipboard, formatBytes, formatUtcTimestamp, timeAgo } from '../lib/format';
import type { TorrentDetail } from '../types';

interface TorrentDetailPageProps {
  id: number;
  onNavigate: (path: string) => void;
}

export function TorrentDetailPage({ id, onNavigate }: TorrentDetailPageProps) {
  const [item, setItem] = useState<TorrentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [scraping, setScraping] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiRequest<TorrentDetail>(`/api/torrents/${id}`)
      .then((res) => {
        if (active) setItem(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Torrent not found');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  const handleCopy = async (key: string, val: string) => {
    if (await copyToClipboard(val)) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const handleScrape = async () => {
    if (!item || scraping) return;
    setScraping(true);
    setNotice('');
    try {
      const updated = await apiRequest<{ seeders: number | null; leechers: number | null; scraped: number | null }>(
        `/api/torrents/${item.id}/scrape`,
        { method: 'POST' }
      );
      setItem({ ...item, ...updated });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Tracker scrape failed.');
    } finally {
      setScraping(false);
    }
  };

  const handleReport = async () => {
    if (!item) return;
    try {
      await apiRequest(`/api/report/t/${item.id}`, { method: 'POST' });
      setNotice('Thank you. This item has been flagged for moderator review.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not submit report.');
    }
  };

  const handleDelete = async () => {
    if (!item) return;
    try {
      await apiRequest(`/api/torrents/${item.id}`, { method: 'DELETE' });
      onNavigate('/');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl animate-pulse" />
        <div className="h-48 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="p-8 text-center bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{error || 'Torrent not found.'}</p>
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
        >
          Back to index
        </button>
      </div>
    );
  }

  const handleBack = () => {
    if (window.history.state && (window.history.state as { inApp?: boolean }).inApp) {
      window.history.back();
    } else {
      onNavigate('/');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to search results</span>
        </button>
      </div>
      {!item.approved && (
        <div className="p-3.5 text-sm text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl">
          Pending review. Only you and moderators can view this torrent until approved.
        </div>
      )}
      {item.approved && !item.visible && (
        <div className="p-3.5 text-sm text-rose-900 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 rounded-xl">
          Hidden from public listings following community reports.
        </div>
      )}
      {notice && (
        <div className="p-3.5 text-sm text-neutral-800 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 rounded-xl">
          {notice}
        </div>
      )}

      {/* Header & Primary Actions */}
      <div className="p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-5">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white break-words">
            {item.name}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span className="font-medium text-neutral-700 dark:text-neutral-300">Torrent</span>
            <span aria-hidden="true">&middot;</span>
            <span>{item.category}</span>
            <span aria-hidden="true">&middot;</span>
            <span className="tabular-nums">{formatBytes(item.size)}</span>
            <span aria-hidden="true">&middot;</span>
            <span className="tabular-nums">{item.downloads} downloads</span>
            <span aria-hidden="true">&middot;</span>
            <span>uploaded {timeAgo(item.created)} by {item.username}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void downloadWithAuth(`/api/torrents/${item.id}/download`, `${item.name}.torrent`)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download .torrent</span>
          </button>

          <a
            href={item.magnet}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-teal-800 dark:text-teal-300 border border-teal-700/30 dark:border-teal-500/40 hover:bg-teal-50 dark:hover:bg-teal-950/40 rounded-lg transition-colors"
          >
            <Magnet className="w-4 h-4" />
            <span>Magnet link</span>
          </a>

          <button
            type="button"
            onClick={() => void handleCopy('magnet', item.magnet)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            {copiedKey === 'magnet' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            <span>{copiedKey === 'magnet' ? 'Copied magnet' : 'Copy magnet'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleScrape()}
            disabled={scraping}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${scraping ? 'animate-spin' : ''}`} />
            <span>{scraping ? 'Checking peers...' : 'Refresh peers'}</span>
          </button>
        </div>

        {/* Technical Metadata Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-neutral-100 dark:border-neutral-800 text-sm">
          <div className="space-y-1">
            <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Swarm status</span>
            <div className="flex items-center gap-4 font-mono tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                Seeders: {item.seeders ?? '?'}
              </span>
              <span className="text-rose-700 dark:text-rose-400 font-semibold">
                Leechers: {item.leechers ?? '?'}
              </span>
              <span className="text-xs font-sans text-neutral-500 dark:text-neutral-400">
                ({formatUtcTimestamp(item.scraped)})
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Info hash (SHA-1)</span>
            <div className="flex items-center gap-2">
              <code className="text-xs font-mono text-neutral-800 dark:text-neutral-200 break-all">
                {item.infohash}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy('hash', item.infohash)}
                aria-label="Copy info hash"
                className="p-1 text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer shrink-0"
              >
                {copiedKey === 'hash' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>

        {item.description && (
          <div className="pt-4 border-t border-neutral-100 dark:border-neutral-800">
            <p className="text-sm text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap leading-relaxed">
              {item.description}
            </p>
          </div>
        )}
      </div>

      {/* File Manifest */}
      <section className="bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-neutral-950 dark:text-white">
            Files ({item.files.length})
          </h2>
          <span className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            Total {formatBytes(item.size)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-100 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
                <th className="text-left font-medium px-4 py-2.5">File path</th>
                <th className="text-right font-medium px-4 py-2.5 whitespace-nowrap">Size</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
              {item.files.map(([name, size], idx) => (
                <tr key={idx} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-900/30">
                  <td className="px-4 py-2 font-mono text-xs text-neutral-800 dark:text-neutral-200 break-all">
                    {name}
                  </td>
                  <td className="px-4 py-2 text-right font-mono text-xs tabular-nums text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                    {formatBytes(size)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Trackers */}
      {item.trackers.length > 0 && (
        <section className="p-4 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-2">
          <h2 className="text-sm font-semibold text-neutral-950 dark:text-white">
            Trackers ({item.trackers.length})
          </h2>
          <ul className="space-y-1">
            {item.trackers.map((tr) => (
              <li key={tr} className="font-mono text-xs text-neutral-600 dark:text-neutral-400 break-all">
                {tr}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Moderation & Ownership Actions */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handleReport()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-neutral-200 dark:border-neutral-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
        >
          <Flag className="w-3.5 h-3.5" />
          <span>Report torrent</span>
        </button>

        {item.canManage && !confirmDelete && (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-neutral-200 dark:border-neutral-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete torrent</span>
          </button>
        )}

        {item.canManage && confirmDelete && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-neutral-600 dark:text-neutral-400">Delete permanently?</span>
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
            >
              Confirm delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-3 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
