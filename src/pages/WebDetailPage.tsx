import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Download, ExternalLink, Magnet } from 'lucide-react';
import { apiRequest, downloadWithAuth } from '../lib/api';
import { copyToClipboard, formatBytes } from '../lib/format';
import { getArchiveDetailDirect } from '../lib/webFallback';
import type { WebItemDetail } from '../types';

interface WebDetailPageProps {
  identifier: string;
  onNavigate: (path: string) => void;
}

export function WebDetailPage({ identifier, onNavigate }: WebDetailPageProps) {
  const [item, setItem] = useState<WebItemDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    apiRequest<WebItemDetail>(`/api/web-search/${encodeURIComponent(identifier)}`)
      .catch(() => getArchiveDetailDirect(identifier))
      .then((res) => {
        if (active) setItem(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Item not found');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [identifier]);

  const handleCopy = async (key: string, val: string) => {
    if (await copyToClipboard(val)) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-28 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl animate-pulse" />
        <div className="h-52 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="p-8 text-center bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{error || 'Item not found.'}</p>
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
        >
          Back to search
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
      <div className="p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-5">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white break-words">
            {item.title}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span className="font-medium text-teal-700 dark:text-teal-400">Web Index</span>
            <span aria-hidden="true">&middot;</span>
            <span>{item.category}</span>
            <span aria-hidden="true">&middot;</span>
            <span className="tabular-nums">{formatBytes(item.size)}</span>
            <span aria-hidden="true">&middot;</span>
            <span className="tabular-nums">{item.downloads.toLocaleString()} downloads</span>
            {item.publicdate && (
              <>
                <span aria-hidden="true">&middot;</span>
                <span>{item.publicdate.slice(0, 10)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {item.infohash && (
            <button
              type="button"
              onClick={() =>
                void downloadWithAuth(
                  item.torrentDownloadUrl,
                  `${item.identifier}.torrent`,
                  `https://archive.org/download/${encodeURIComponent(item.identifier)}/${encodeURIComponent(item.identifier)}_archive.torrent`
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download .torrent</span>
            </button>
          )}

          {item.magnet && (
            <>
              <a
                href={item.magnet}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-teal-800 dark:text-teal-300 border border-teal-700/30 dark:border-teal-500/40 hover:bg-teal-50 dark:hover:bg-teal-950/40 rounded-lg transition-colors"
              >
                <Magnet className="w-4 h-4" />
                <span>Magnet link</span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopy('magnet', item.magnet!)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
              >
                {copiedKey === 'magnet' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copiedKey === 'magnet' ? 'Copied magnet' : 'Copy magnet'}</span>
              </button>
            </>
          )}

          <a
            href={item.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
            <span>Source record</span>
          </a>
        </div>

        {item.infohash && (
          <div className="pt-4 border-t border-neutral-100 dark:border-neutral-800 space-y-1">
            <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Info hash (SHA-1)</span>
            <div className="flex items-center gap-2">
              <code className="text-xs font-mono text-neutral-800 dark:text-neutral-200 break-all">
                {item.infohash}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy('hash', item.infohash!)}
                aria-label="Copy info hash"
                className="p-1 text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer shrink-0"
              >
                {copiedKey === 'hash' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        )}

        {item.description && (
          <div className="pt-4 border-t border-neutral-100 dark:border-neutral-800">
            <p className="text-sm text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap leading-relaxed">
              {item.description}
            </p>
          </div>
        )}
      </div>

      {/* Direct Files in Archive */}
      {item.directFiles.length > 0 && (
        <section className="bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-neutral-950 dark:text-white">
              Available files ({item.directFiles.length})
            </h2>
            <span className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
              Total {formatBytes(item.size)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-neutral-100 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
                  <th className="text-left font-medium px-4 py-2.5">File</th>
                  <th className="text-left font-medium px-4 py-2.5">Format</th>
                  <th className="text-right font-medium px-4 py-2.5 whitespace-nowrap">Size</th>
                  <th className="text-right font-medium px-4 py-2.5 whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                {item.directFiles.map((f) => {
                  const isAudio = /\.(mp3|ogg|flac|m4a|wav|opus|aac)$/i.test(f.name);
                  return (
                    <tr key={f.name} className="hover:bg-neutral-50/70 dark:hover:bg-neutral-900/30">
                      <td className="px-4 py-2 font-mono text-xs text-neutral-800 dark:text-neutral-200 break-all space-y-1.5">
                        <div>{f.name}</div>
                        {isAudio && (
                          <audio controls preload="none" src={f.downloadUrl} className="w-full max-w-sm h-8" />
                        )}
                      </td>
                      <td className="px-4 py-2 text-xs text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                        {f.format}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-xs tabular-nums text-neutral-600 dark:text-neutral-400 whitespace-nowrap">
                        {f.size > 0 ? formatBytes(f.size) : '—'}
                      </td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">
                        <a
                          href={f.downloadUrl}
                          download
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                        >
                          Download
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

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
    </div>
  );
}
