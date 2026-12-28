import { useEffect, useState, type FormEvent } from 'react';
import { Archive, Check, Shield, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatBytes, timeAgo } from '../lib/format';
import type { AdminOverview, SiteConfig, User } from '../types';

interface AdminPageProps {
  config: SiteConfig | null;
  user: User | null;
  onUserUpdate: (user: User) => void;
  onConfigRefresh: () => void;
  onNavigate: (path: string) => void;
}

export function AdminPage({ config, user, onUserUpdate, onConfigRefresh, onNavigate }: AdminPageProps) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [passcode, setPasscode] = useState('');
  const [claimLoading, setClaimLoading] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');

  const loadOverview = () => {
    setLoading(true);
    setError('');
    apiRequest<AdminOverview>('/api/admin/overview')
      .then(setOverview)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load moderation queue'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (user?.isAdmin && user.provider !== 'firebase') {
      loadOverview();
    }
  }, [user?.id, user?.uid, user?.provider, user?.isAdmin]);

  if (!user) {
    return (
      <div className="max-w-lg mx-auto p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-4">
        <h1 className="text-xl font-bold text-neutral-950 dark:text-white">Moderation</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Sign in to access moderation tools or check your account role.
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-4 py-2 text-sm font-semibold text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 rounded-lg cursor-pointer"
          >
            Browse Web Index
          </button>
        </div>
      </div>
    );
  }

  if (user.provider === 'firebase' && config?.accountsAvailable === false) {
    return (
      <div className="max-w-lg mx-auto p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
        <div className="flex items-center gap-2 text-teal-700 dark:text-teal-400">
          <Shield className="w-5 h-5" />
          <h1 className="text-xl font-bold text-neutral-950 dark:text-white">
            {user.isAdmin ? 'Moderator account active' : 'Standard member account'}
          </h1>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          {user.isAdmin
            ? 'Your Google account has moderator privileges in Firestore rules for published torrents and takedown notices. Local SQLite uploads are only active when running the Node server.'
            : 'Moderator access on Google Sign-In accounts is restricted to authorized administrators. You can browse Web Index, save items, and publish torrent metadata.'}
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
        >
          Browse Web Index
        </button>
      </div>
    );
  }

  if (!user.isAdmin) {
    const isFirstRun = config ? !config.hasAdmin : false;
    const handleClaim = async (e: FormEvent) => {
      e.preventDefault();
      setError('');
      setClaimLoading(true);
      try {
        const res = await apiRequest<{ user: User }>('/api/admin/claim', {
          method: 'POST',
          body: JSON.stringify({ passcode }),
        });
        onUserUpdate(res.user);
        onConfigRefresh();
        setPasscode('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Verification failed.');
      } finally {
        setClaimLoading(false);
      }
    };

    return (
      <div className="max-w-lg mx-auto p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-4">
        <div className="flex items-center gap-2 text-teal-700 dark:text-teal-400">
          <Shield className="w-5 h-5" />
          <h1 className="text-xl font-bold text-neutral-950 dark:text-white">
            {isFirstRun ? 'First-run moderator setup' : 'Unlock moderator access'}
          </h1>
        </div>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          {isFirstRun
            ? 'No moderator is configured yet. Choose an admin passcode (8+ characters) to claim moderator rights on your account and lock future setup.'
            : 'Enter the server moderator passcode (or ask an administrator to add your username to ADMIN_USERS).'}
        </p>

        {error && (
          <div className="p-3 text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-lg">
            {error}
          </div>
        )}

        <form onSubmit={handleClaim} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="admin-passcode" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              {isFirstRun ? 'Set moderator passcode' : 'Moderator passcode'}
            </label>
            <input
              id="admin-passcode"
              type="password"
              required
              minLength={isFirstRun ? 8 : 1}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg"
            />
          </div>
          <button
            type="submit"
            disabled={claimLoading}
            className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
          >
            {claimLoading ? 'Verifying...' : isFirstRun ? 'Claim moderator access' : 'Unlock moderation'}
          </button>
        </form>
      </div>
    );
  }

  const runAction = async (action: string, id: number) => {
    await apiRequest('/api/admin/action', {
      method: 'POST',
      body: JSON.stringify({ action, id }),
    });
    loadOverview();
  };

  const deleteItem = async (kind: 'torrents' | 'files', id: number) => {
    await apiRequest(`/api/${kind}/${id}`, { method: 'DELETE' });
    loadOverview();
  };

  const triggerBackup = async () => {
    setBackupNotice('');
    try {
      const res = await apiRequest<{ filename: string; bytes: number }>('/api/admin/backup', {
        method: 'POST',
      });
      setBackupNotice(`Snapshot created: ${res.filename} (${formatBytes(res.bytes)})`);
    } catch (err) {
      setBackupNotice(err instanceof Error ? err.message : 'Backup failed.');
    }
  };

  const pendingCount = (overview?.pendingTorrents.length || 0) + (overview?.pendingFiles.length || 0);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">Moderation</h1>
          {overview && (
            <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
              {overview.storage.torrentFiles} .torrent files &middot; {overview.storage.sharedFiles} direct files &middot; database {formatBytes(overview.storage.dbBytes)}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => void triggerBackup()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-neutral-800 dark:text-neutral-100 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg cursor-pointer self-start sm:self-auto"
        >
          <Archive className="w-4 h-4 text-teal-700 dark:text-teal-400" />
          <span>Create database backup</span>
        </button>
      </div>

      {backupNotice && (
        <div className="p-3.5 text-sm text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl">
          {backupNotice}
        </div>
      )}
      {error && (
        <div className="p-3.5 text-sm text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl">
          {error}
        </div>
      )}

      {loading || !overview ? (
        <div className="h-40 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl animate-pulse" />
      ) : (
        <div className="space-y-8">
          {/* Approval Queue */}
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-neutral-950 dark:text-white">
              Awaiting approval ({pendingCount})
            </h2>
            {pendingCount === 0 ? (
              <div className="p-6 text-center text-sm text-neutral-500 dark:text-neutral-400 bg-white dark:bg-[#141f1b] border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl">
                No uploads waiting for review.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {overview.pendingTorrents.map((t) => (
                  <li
                    key={`pt-${t.id}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl"
                  >
                    <div className="min-w-0">
                      <a
                        href={`/t/${t.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate(`/t/${t.id}`);
                        }}
                        className="font-semibold text-neutral-950 dark:text-white hover:text-teal-700 dark:hover:text-teal-400"
                      >
                        {t.name}
                      </a>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        Torrent &middot; {formatBytes(t.size)} &middot; by {t.username}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void runAction('approve_t', t.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteItem('torrents', t.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-neutral-200 dark:border-neutral-700 rounded-lg cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </li>
                ))}
                {overview.pendingFiles.map((f) => {
                  const href = f.visibility === 'private' && f.token ? `/p/${f.token}` : `/f/${f.id}-${f.slug}`;
                  return (
                    <li
                      key={`pf-${f.id}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl"
                    >
                      <div className="min-w-0">
                        <a
                          href={href}
                          onClick={(e) => {
                            e.preventDefault();
                            onNavigate(href);
                          }}
                          className="font-semibold text-neutral-950 dark:text-white hover:text-teal-700 dark:hover:text-teal-400"
                        >
                          {f.name}
                        </a>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          {f.visibility} file &middot; {formatBytes(f.size)} &middot; by {f.username}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void runAction('approve_f', f.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteItem('files', f.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400 border border-neutral-200 dark:border-neutral-700 rounded-lg cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Reported Items */}
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-neutral-950 dark:text-white">
              Reported items ({overview.reportedTorrents.length + overview.reportedFiles.length})
            </h2>
            {overview.reportedTorrents.length + overview.reportedFiles.length === 0 ? (
              <div className="p-6 text-center text-sm text-neutral-500 dark:text-neutral-400 bg-white dark:bg-[#141f1b] border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl">
                No reported items.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {overview.reportedTorrents.map((t) => (
                  <li
                    key={`rt-${t.id}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl"
                  >
                    <div className="min-w-0">
                      <a
                        href={`/t/${t.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate(`/t/${t.id}`);
                        }}
                        className="font-semibold text-neutral-950 dark:text-white hover:text-teal-700 dark:hover:text-teal-400"
                      >
                        {t.name}
                      </a>
                      <p className="text-xs text-rose-700 dark:text-rose-400 tabular-nums">
                        Torrent &middot; {t.reports} report(s)
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void runAction('dismiss_t', t.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 rounded-lg cursor-pointer"
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteItem('torrents', t.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </li>
                ))}
                {overview.reportedFiles.map((f) => {
                  const href = f.visibility === 'private' && f.token ? `/p/${f.token}` : `/f/${f.id}-${f.slug}`;
                  return (
                    <li
                      key={`rf-${f.id}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl"
                    >
                      <div className="min-w-0">
                        <a
                          href={href}
                          onClick={(e) => {
                            e.preventDefault();
                            onNavigate(href);
                          }}
                          className="font-semibold text-neutral-950 dark:text-white hover:text-teal-700 dark:hover:text-teal-400"
                        >
                          {f.name}
                        </a>
                        <p className="text-xs text-rose-700 dark:text-rose-400 tabular-nums">
                          {f.visibility} file &middot; {f.reports} report(s)
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void runAction('dismiss_f', f.id)}
                          className="px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 rounded-lg cursor-pointer"
                        >
                          Dismiss
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteItem('files', f.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Copyright Notices */}
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-neutral-950 dark:text-white">
              Copyright notices ({overview.takedowns.length})
            </h2>
            {overview.takedowns.length === 0 ? (
              <div className="p-6 text-center text-sm text-neutral-500 dark:text-neutral-400 bg-white dark:bg-[#141f1b] border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl">
                No takedown notices.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {overview.takedowns.map((n) => (
                  <li
                    key={n.id}
                    className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 px-4 py-3.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-semibold text-neutral-950 dark:text-white">
                        {n.name} &lt;{n.email}&gt;
                      </p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        {timeAgo(n.created)} &middot; Status:{' '}
                        <span className={n.status === 'open' ? 'text-amber-700 dark:text-amber-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400'}>
                          {n.status}
                        </span>{' '}
                        &middot; Ref: <code className="font-mono">{n.reference}</code>
                      </p>
                      <p className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap">
                        {n.statement}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {n.torrent_id && (
                        <button
                          type="button"
                          onClick={() => onNavigate(`/t/${n.torrent_id}`)}
                          className="px-3 py-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 border border-neutral-200 dark:border-neutral-700 rounded-lg cursor-pointer"
                        >
                          View torrent
                        </button>
                      )}
                      {n.file_id && (
                        <button
                          type="button"
                          onClick={() => onNavigate(`/f/${n.file_id}`)}
                          className="px-3 py-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 border border-neutral-200 dark:border-neutral-700 rounded-lg cursor-pointer"
                        >
                          View file
                        </button>
                      )}
                      {n.status === 'open' && (
                        <button
                          type="button"
                          onClick={() => void runAction('takedown', n.id)}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                        >
                          Mark handled
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
