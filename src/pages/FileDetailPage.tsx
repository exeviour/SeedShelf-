import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Download, Flag, Lock, Trash2 } from 'lucide-react';
import { apiRequest, downloadWithAuth } from '../lib/api';
import { copyToClipboard, formatBytes, formatExpiry, timeAgo } from '../lib/format';
import type { FileDetail } from '../types';

interface FileDetailPageProps {
  id?: number;
  privateToken?: string;
  onNavigate: (path: string) => void;
}

export function FileDetailPage({ id, privateToken, onNavigate }: FileDetailPageProps) {
  const [item, setItem] = useState<FileDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState('');

  const isPrivate = Boolean(privateToken);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const endpoint = isPrivate ? `/api/private/${encodeURIComponent(privateToken!)}` : `/api/files/${id}`;
    apiRequest<FileDetail>(endpoint)
      .then((res) => {
        if (active) setItem(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'File not found');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, privateToken, isPrivate]);

  const handleCopy = async (key: string, val: string) => {
    if (await copyToClipboard(val)) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    }
  };

  const handleReport = async () => {
    if (!item) return;
    try {
      await apiRequest(`/api/report/f/${item.id}`, { method: 'POST' });
      setNotice('Thank you. This file has been flagged for moderator review.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not submit report.');
    }
  };

  const handleDelete = async () => {
    if (!item) return;
    try {
      await apiRequest(`/api/files/${item.id}`, { method: 'DELETE' });
      onNavigate('/mine');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  if (loading) {
    return (
      <div className="h-48 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl animate-pulse" />
    );
  }

  if (error || !item) {
    return (
      <div className="p-8 text-center bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{error || 'File not found.'}</p>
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

  const downloadUrl = isPrivate
    ? `/api/private/${encodeURIComponent(privateToken!)}/download`
    : `/api/files/${item.id}/download`;

  const shareUrl =
    typeof window !== 'undefined'
      ? isPrivate
        ? `${window.location.origin}/p/${privateToken}`
        : `${window.location.origin}/f/${item.id}-${item.slug}`
      : '';

  const canDownload = !item.expired && (item.approved || item.canManage);

  const handleBack = () => {
    if (window.history.state && (window.history.state as { inApp?: boolean }).inApp) {
      window.history.back();
    } else {
      onNavigate('/');
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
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
      {item.expired && (
        <div className="p-3.5 text-sm text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl">
          This file link has expired and is no longer available for download.
        </div>
      )}
      {!item.expired && !item.approved && (
        <div className="p-3.5 text-sm text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl">
          Pending review. Only you and moderators can access this file until approved.
        </div>
      )}
      {isPrivate && (
        <div className="p-4 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
              <Lock className="w-3.5 h-3.5" />
              <span>Private unlisted link (not indexed)</span>
            </div>
            <p className="font-mono text-xs text-neutral-600 dark:text-neutral-400 truncate">{shareUrl}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy('link', shareUrl)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg shrink-0 cursor-pointer"
          >
            {copiedKey === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedKey === 'link' ? 'Copied URL' : 'Copy private link'}</span>
          </button>
        </div>
      )}
      {notice && (
        <div className="p-3.5 text-sm text-neutral-800 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 rounded-xl">
          {notice}
        </div>
      )}

      <div className="p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-5">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white break-words">
            {item.name}
          </h1>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
            <span className="font-medium text-teal-700 dark:text-teal-400">Direct file</span>
            <span aria-hidden="true">&middot;</span>
            <span>{item.category}</span>
            <span aria-hidden="true">&middot;</span>
            <span className="tabular-nums">{formatBytes(item.size)}</span>
            <span aria-hidden="true">&middot;</span>
            <span className="tabular-nums">{item.downloads} downloads</span>
            <span aria-hidden="true">&middot;</span>
            <span>{formatExpiry(item.expires)}</span>
            <span aria-hidden="true">&middot;</span>
            <span>shared {timeAgo(item.created)} by {item.username}</span>
          </div>
          {item.recipient && (
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Intended for: <span className="font-medium text-neutral-900 dark:text-neutral-200">{item.recipient}</span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canDownload && (
            <button
              type="button"
              onClick={() => void downloadWithAuth(downloadUrl, item.name)}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download file</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy('share', shareUrl)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            {copiedKey === 'share' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            <span>{copiedKey === 'share' ? 'Copied link' : 'Copy share link'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-neutral-100 dark:border-neutral-800 text-sm">
          <div className="space-y-1">
            <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">MIME type</span>
            <p className="font-mono text-xs text-neutral-800 dark:text-neutral-200">{item.mimeType}</p>
          </div>
          <div className="space-y-1">
            <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">SHA-256 checksum</span>
            <div className="flex items-center gap-2">
              <code className="text-xs font-mono text-neutral-800 dark:text-neutral-200 break-all">
                {item.sha256}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy('sha', item.sha256)}
                aria-label="Copy SHA-256 checksum"
                className="p-1 text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer shrink-0"
              >
                {copiedKey === 'sha' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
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

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handleReport()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-neutral-200 dark:border-neutral-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
        >
          <Flag className="w-3.5 h-3.5" />
          <span>Report file</span>
        </button>

        {item.canManage && !confirmDelete && (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-neutral-200 dark:border-neutral-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete file</span>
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
