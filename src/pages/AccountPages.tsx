import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, LogOut, Trash2 } from 'lucide-react';
import { apiRequest, downloadWithAuth, setAuthToken } from '../lib/api';
import { copyToClipboard, formatBytes, formatExpiry, timeAgo } from '../lib/format';
import type { FileSummary, HistoryPayload, TorrentSummary, User } from '../types';

interface MinePageProps {
  user: User | null;
  onNavigate: (path: string) => void;
}

export function MinePage({ user, onNavigate }: MinePageProps) {
  const [torrents, setTorrents] = useState<TorrentSummary[]>([]);
  const [files, setFiles] = useState<FileSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadMine = () => {
    setLoading(true);
    apiRequest<{ torrents: TorrentSummary[]; files: FileSummary[] }>('/api/mine')
      .then((res) => {
        setTorrents(res.torrents);
        setFiles(res.files);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (user) loadMine();
    else setLoading(false);
  }, [user?.id]);

  if (!user) {
    return (
      <div className="max-w-lg mx-auto p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
        <p className="text-sm text-neutral-600 dark:text-neutral-400">Sign in to view your uploads.</p>
        <button
          type="button"
          onClick={() => onNavigate('/login')}
          className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
        >
          Sign in
        </button>
      </div>
    );
  }

  const handleCopyPrivate = async (token: string, key: string) => {
    const url = `${window.location.origin}/p/${token}`;
    if (await copyToClipboard(url)) {
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const handleDeleteTorrent = async (id: number) => {
    await apiRequest(`/api/torrents/${id}`, { method: 'DELETE' });
    loadMine();
  };

  const handleDeleteFile = async (id: number) => {
    await apiRequest(`/api/files/${id}`, { method: 'DELETE' });
    loadMine();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">My uploads</h1>
        <button
          type="button"
          onClick={() => onNavigate('/upload')}
          className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
        >
          Share new file
        </button>
      </div>

      {loading ? (
        <div className="h-36 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl animate-pulse" />
      ) : torrents.length === 0 && files.length === 0 ? (
        <div className="p-10 text-center bg-white dark:bg-[#141f1b] border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl space-y-3">
          <p className="text-sm text-neutral-600 dark:text-neutral-400">You have not shared any torrents or files yet.</p>
          <button
            type="button"
            onClick={() => onNavigate('/upload')}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
          >
            Share your first file
          </button>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {torrents.map((t) => (
            <li
              key={`t-${t.id}`}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl"
            >
              <div className="min-w-0 space-y-1">
                <a
                  href={`/t/${t.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(`/t/${t.id}`);
                  }}
                  className="block font-semibold text-neutral-950 dark:text-white hover:text-teal-700 dark:hover:text-teal-400 truncate"
                >
                  {t.name}
                </a>
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-neutral-500 dark:text-neutral-400">
                  <span className="font-medium text-neutral-700 dark:text-neutral-300">Torrent</span>
                  <span aria-hidden="true">&middot;</span>
                  <span className={t.status === 'Live' ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-amber-700 dark:text-amber-400 font-medium'}>
                    {t.status}
                  </span>
                  <span aria-hidden="true">&middot;</span>
                  <span className="tabular-nums">{formatBytes(t.size)}</span>
                  <span aria-hidden="true">&middot;</span>
                  <span>{timeAgo(t.created)}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleDeleteTorrent(t.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 border border-neutral-200 dark:border-neutral-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg self-start sm:self-center cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </li>
          ))}

          {files.map((f) => {
            const href = f.visibility === 'private' && f.token ? `/p/${f.token}` : `/f/${f.id}-${f.slug}`;
            return (
              <li
                key={`f-${f.id}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl"
              >
                <div className="min-w-0 space-y-1">
                  <a
                    href={href}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(href);
                    }}
                    className="block font-semibold text-neutral-950 dark:text-white hover:text-teal-700 dark:hover:text-teal-400 truncate"
                  >
                    {f.name}
                  </a>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-neutral-500 dark:text-neutral-400">
                    <span className="font-medium text-teal-700 dark:text-teal-400">
                      {f.visibility === 'private' ? 'Private link' : 'Public file'}
                    </span>
                    <span aria-hidden="true">&middot;</span>
                    <span className={f.status === 'Active' ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-amber-700 dark:text-amber-400 font-medium'}>
                      {f.status}
                    </span>
                    <span aria-hidden="true">&middot;</span>
                    <span className="tabular-nums">{formatBytes(f.size)}</span>
                    <span aria-hidden="true">&middot;</span>
                    <span>{formatExpiry(f.expires)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {f.visibility === 'private' && f.token && (
                    <button
                      type="button"
                      onClick={() => void handleCopyPrivate(f.token!, `f-${f.id}`)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
                    >
                      {copiedId === `f-${f.id}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === `f-${f.id}` ? 'Copied' : 'Copy link'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDeleteFile(f.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 border border-neutral-200 dark:border-neutral-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg cursor-pointer"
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
    </div>
  );
}

interface HistoryPageProps {
  user: User | null;
  onNavigate: (path: string) => void;
}

export function HistoryPage({ user, onNavigate }: HistoryPageProps) {
  const [data, setData] = useState<HistoryPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const loadHistory = () => {
    setLoading(true);
    apiRequest<HistoryPayload>('/api/history')
      .then(setData)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (user) loadHistory();
    else setLoading(false);
  }, [user?.id]);

  if (!user) {
    return (
      <div className="max-w-lg mx-auto p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
        <p className="text-sm text-neutral-600 dark:text-neutral-400">Sign in to view your private search and download history.</p>
        <button
          type="button"
          onClick={() => onNavigate('/login')}
          className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
        >
          Sign in
        </button>
      </div>
    );
  }

  const handleClear = async (what: 'searches' | 'downloads') => {
    await apiRequest('/api/history/clear', {
      method: 'POST',
      body: JSON.stringify({ what }),
    });
    loadHistory();
  };

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">Your history</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Private to your account. You can clear either list at any time.
        </p>
      </div>

      {loading ? (
        <div className="h-32 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Searches */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-neutral-950 dark:text-white">Recent searches</h2>
              {data && data.searches.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClear('searches')}
                  className="text-xs font-medium text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  Clear searches
                </button>
              )}
            </div>
            {data && data.searches.length > 0 ? (
              <ul className="space-y-2">
                {data.searches.map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between px-4 py-2.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl"
                  >
                    <a
                      href={`/?q=${encodeURIComponent(s.term)}`}
                      onClick={(e) => {
                        e.preventDefault();
                        onNavigate(`/?q=${encodeURIComponent(s.term)}`);
                      }}
                      className="text-sm font-medium text-teal-700 dark:text-teal-400 hover:underline truncate"
                    >
                      {s.term}
                    </a>
                    <span className="text-xs text-neutral-500 dark:text-neutral-400 shrink-0 ml-3">
                      {timeAgo(s.created)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="p-6 text-center text-sm text-neutral-500 dark:text-neutral-400 bg-white dark:bg-[#141f1b] border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl">
                No searches recorded yet.
              </div>
            )}
          </section>

          {/* Downloads */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-neutral-950 dark:text-white">Downloads</h2>
              {data && data.downloads.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClear('downloads')}
                  className="text-xs font-medium text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  Clear downloads
                </button>
              )}
            </div>
            {data && data.downloads.length > 0 ? (
              <ul className="space-y-2">
                {data.downloads.map((d) => {
                  const isTorrent = Boolean(d.torrent_id);
                  const name = isTorrent ? d.torrent_name || 'Torrent' : d.file_name || 'File';
                  const cat = isTorrent ? d.torrent_category : d.file_category;
                  const size = isTorrent ? d.torrent_size : d.file_size;
                  const href = isTorrent ? `/t/${d.torrent_id}` : `/f/${d.file_id}`;
                  const dlPath = isTorrent
                    ? `/api/torrents/${d.torrent_id}/download`
                    : `/api/files/${d.file_id}/download`;
                  return (
                    <li
                      key={d.id}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl"
                    >
                      <div className="min-w-0">
                        <a
                          href={href}
                          onClick={(e) => {
                            e.preventDefault();
                            onNavigate(href);
                          }}
                          className="block text-sm font-medium text-neutral-950 dark:text-white hover:text-teal-700 dark:hover:text-teal-400 truncate"
                        >
                          {name}
                        </a>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          {cat} &middot; {formatBytes(size)} &middot; {timeAgo(d.created)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void downloadWithAuth(dlPath, isTorrent ? `${name}.torrent` : name)}
                        className="px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg shrink-0 cursor-pointer"
                      >
                        Download
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="p-6 text-center text-sm text-neutral-500 dark:text-neutral-400 bg-white dark:bg-[#141f1b] border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl">
                No downloads recorded yet.
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

interface AccountPageProps {
  user: User | null;
  onLogout: () => void;
  onNavigate: (path: string) => void;
}

export function AccountPage({ user, onLogout, onNavigate }: AccountPageProps) {
  const [current, setCurrent] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [repeatPassword, setRepeatPassword] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [pwErr, setPwErr] = useState('');

  const [delPassword, setDelPassword] = useState('');
  const [delErr, setDelErr] = useState('');

  if (!user) {
    return (
      <div className="max-w-lg mx-auto p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
        <p className="text-sm text-neutral-600 dark:text-neutral-400">Please sign in to manage your account.</p>
        <button
          type="button"
          onClick={() => onNavigate('/login')}
          className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
        >
          Sign in
        </button>
      </div>
    );
  }

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setPwMsg('');
    setPwErr('');
    try {
      const res = await apiRequest<{ ok: boolean; token: string }>('/api/account/password', {
        method: 'POST',
        body: JSON.stringify({ current, newPassword, repeatPassword }),
      });
      setAuthToken(res.token);
      setCurrent('');
      setNewPassword('');
      setRepeatPassword('');
      setPwMsg('Password updated and other sessions signed out.');
    } catch (err) {
      setPwErr(err instanceof Error ? err.message : 'Failed to change password.');
    }
  };

  const handleDeleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    setDelErr('');
    try {
      await apiRequest('/api/account/delete', {
        method: 'POST',
        body: JSON.stringify({ password: delPassword }),
      });
      setAuthToken(null);
      onLogout();
      onNavigate('/');
    } catch (err) {
      setDelErr(err instanceof Error ? err.message : 'Could not delete account.');
    }
  };

  const handleSignOut = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    onLogout();
    onNavigate('/');
  };

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4 p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl">
        <div>
          <h1 className="text-xl font-bold text-neutral-950 dark:text-white">{user.username}</h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {user.isAdmin ? 'Moderator account' : 'Standard member'} &middot; joined {timeAgo(user.created)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Log out</span>
        </button>
      </div>

      {/* Change Password */}
      <form
        onSubmit={handlePasswordChange}
        className="p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-4"
      >
        <h2 className="text-base font-semibold text-neutral-950 dark:text-white">Change password</h2>
        {pwMsg && (
          <div className="p-3 text-xs text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg">
            {pwMsg}
          </div>
        )}
        {pwErr && (
          <div className="p-3 text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-lg">
            {pwErr}
          </div>
        )}
        <div className="space-y-1">
          <label htmlFor="pw-cur" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
            Current password
          </label>
          <input
            id="pw-cur"
            type="password"
            required
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="pw-new" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
            New password (8+ characters)
          </label>
          <input
            id="pw-new"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="pw-rep" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
            Repeat new password
          </label>
          <input
            id="pw-rep"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={repeatPassword}
            onChange={(e) => setRepeatPassword(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
        >
          Update password
        </button>
      </form>

      {/* Delete Account */}
      <form
        onSubmit={handleDeleteAccount}
        className="p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-4"
      >
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-rose-700 dark:text-rose-400">Delete account</h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Removes your account, active sessions, and history. Your existing uploads remain anonymized unless deleted first.
          </p>
        </div>
        {delErr && (
          <div className="p-3 text-xs text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-lg">
            {delErr}
          </div>
        )}
        <div className="space-y-1">
          <label htmlFor="del-pw" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
            Confirm with your password
          </label>
          <input
            id="del-pw"
            type="password"
            required
            autoComplete="current-password"
            value={delPassword}
            onChange={(e) => setDelPassword(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
        >
          Delete my account
        </button>
      </form>
    </div>
  );
}
