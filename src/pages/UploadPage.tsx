import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Upload } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { publishTorrentToFirestore } from '../lib/firebase';
import { formatBytes } from '../lib/format';
import type { SiteConfig, User } from '../types';

interface UploadPageProps {
  config: SiteConfig | null;
  user: User | null;
  onNavigate: (path: string) => void;
}

interface UploadResult {
  type: 'torrent' | 'file';
  id: number;
  token?: string;
  slug?: string;
  visibility?: 'public' | 'private';
  approved: boolean;
}

export function UploadPage({ config, user, onNavigate }: UploadPageProps) {
  const [mode, setMode] = useState<'direct' | 'torrent'>('direct');
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState<string>(config?.categories?.[0] || 'Software');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [expiryDays, setExpiryDays] = useState<number>(config?.defaultExpiryDays ?? 30);
  const [recipient, setRecipient] = useState('');
  const [description, setDescription] = useState('');
  const [rights, setRights] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Serverless Firestore magnet/metadata publishing fields
  const [torrentName, setTorrentName] = useState('');
  const [magnetOrHash, setMagnetOrHash] = useState('');
  const [publishedId, setPublishedId] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);

  if (!user) {
    return (
      <div className="max-w-lg mx-auto p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-4">
        <h1 className="text-xl font-bold text-neutral-950 dark:text-white">Sign in required</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Please sign in with Google or a local account before sharing files or torrent metadata.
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

  const categories = config?.categories || ['Software', 'Other'];
  const isServerlessFirebase = user.provider === 'firebase' && config?.accountsAvailable === false;

  if (isServerlessFirebase) {
    const handlePublishMagnet = async (e: FormEvent) => {
      e.preventDefault();
      setError('');
      setPublishedId('');
      if (!rights) {
        setError('You must confirm you have the right to share this content.');
        return;
      }

      const raw = magnetOrHash.trim();
      let infohash = '';
      let magnet = raw;
      const hashMatch = raw.match(/btih:([a-fA-F0-9]{40,64})/i);
      if (hashMatch) {
        infohash = hashMatch[1].toLowerCase();
      } else if (/^[a-fA-F0-9]{40,64}$/.test(raw)) {
        infohash = raw.toLowerCase();
        magnet = `magnet:?xt=urn:btih:${infohash}&dn=${encodeURIComponent(torrentName.trim() || infohash)}`;
      } else {
        setError('Enter a valid magnet:?xt=urn:btih:... URI or 40-character SHA-1 info hash.');
        return;
      }

      setSubmitting(true);
      try {
        const docId = await publishTorrentToFirestore({
          name: torrentName.trim() || 'Shared torrent',
          infohash,
          magnet,
          size: 0,
          category,
          description,
          trackers: [],
        });
        setPublishedId(docId);
        setTorrentName('');
        setMagnetOrHash('');
        setDescription('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to publish torrent metadata.');
      } finally {
        setSubmitting(false);
      }
    };

    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">
            Publish torrent metadata
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Save torrent magnet metadata to Firestore. Binary file hosting requires running the Node server.
          </p>
        </div>

        {publishedId && (
          <div className="p-4 text-sm text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center justify-between gap-3">
            <span>Torrent metadata saved to your SeedShelf database.</span>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer shrink-0"
            >
              Browse Index
            </button>
          </div>
        )}

        {error && (
          <div className="p-3.5 text-sm text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl">
            {error}
          </div>
        )}

        <form
          onSubmit={handlePublishMagnet}
          className="p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-5"
        >
          <div className="space-y-1.5">
            <label htmlFor="t-name" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Title
            </label>
            <input
              id="t-name"
              type="text"
              required
              maxLength={200}
              value={torrentName}
              onChange={(e) => setTorrentName(e.target.value)}
              placeholder="e.g. Ubuntu 24.04.2 LTS Desktop ISO"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="t-magnet" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Magnet link or 40-char SHA-1 info hash
            </label>
            <input
              id="t-magnet"
              type="text"
              required
              value={magnetOrHash}
              onChange={(e) => setMagnetOrHash(e.target.value)}
              placeholder="magnet:?xt=urn:btih:..."
              className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="t-cat" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Category
            </label>
            <select
              id="t-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="t-desc" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Description
            </label>
            <textarea
              id="t-desc"
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Release notes, checksum details, license..."
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <label className="flex items-start gap-2.5 text-sm text-neutral-700 dark:text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              checked={rights}
              onChange={(e) => setRights(e.target.checked)}
              className="mt-1 rounded border-neutral-300 text-teal-700 focus:ring-teal-600"
            />
            <span>I confirm I have the right to share this content.</span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-4 py-2 text-sm font-medium text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Saving...' : 'Publish metadata'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const maxMb = mode === 'torrent' ? config?.maxTorrentUploadMb ?? 5 : config?.maxDirectFileMb ?? 100;

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      setFile(dropped);
      if (dropped.name.toLowerCase().endsWith('.torrent')) {
        setMode('torrent');
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!file) {
      setError('Please choose a file to upload.');
      return;
    }
    if (!rights) {
      setError('You must confirm you have the right to share this content.');
      return;
    }

    const fd = new FormData();
    fd.append('mode', mode);
    fd.append('file', file);
    fd.append('category', category);
    fd.append('description', description);
    fd.append('rights', 'true');
    if (mode === 'direct') {
      fd.append('visibility', visibility);
      fd.append('expiryDays', String(expiryDays));
      fd.append('recipient', recipient);
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<UploadResult>('/api/upload', {
        method: 'POST',
        body: fd,
      });
      if (res.type === 'torrent') {
        onNavigate(`/t/${res.id}`);
      } else if (res.visibility === 'private' && res.token) {
        onNavigate(`/p/${res.token}`);
      } else {
        onNavigate(`/f/${res.id}-${res.slug || 'file'}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const expiryChoices = config?.expiryChoices || [
    { value: 0, label: 'Never' },
    { value: 1, label: '1 day' },
    { value: 7, label: '7 days' },
    { value: 30, label: '30 days' },
    { value: 90, label: '90 days' },
  ];

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">
          Share a torrent or direct file
        </h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Public shares can be searched and indexed. Private links are unlisted, excluded from search, and served with <code className="text-xs">noindex</code>.
        </p>
      </div>

      {error && (
        <div className="p-3.5 text-sm text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-5"
      >
        {/* Mode selector */}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            Share type
          </label>
          <div className="inline-flex p-1 bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg">
            <button
              type="button"
              onClick={() => setMode('direct')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                mode === 'direct'
                  ? 'bg-white dark:bg-[#1c2b26] text-neutral-950 dark:text-white shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white'
              }`}
            >
              Direct file (any file)
            </button>
            <button
              type="button"
              onClick={() => setMode('torrent')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                mode === 'torrent'
                  ? 'bg-white dark:bg-[#1c2b26] text-neutral-950 dark:text-white shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white'
              }`}
            >
              Torrent (.torrent metadata)
            </button>
          </div>
        </div>

        {/* File Dropzone */}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            File (up to {maxMb} MB)
          </label>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => inputRef.current?.click()}
            className={`p-6 border-2 border-dashed rounded-xl text-center cursor-pointer transition-colors ${
              dragging
                ? 'border-teal-600 bg-teal-50/50 dark:bg-teal-950/30'
                : 'border-neutral-300 dark:border-neutral-700 hover:border-teal-600/70'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept={mode === 'torrent' ? '.torrent,application/x-bittorrent' : undefined}
              onChange={(e) => {
                const picked = e.target.files?.[0] || null;
                setFile(picked);
                if (picked && picked.name.toLowerCase().endsWith('.torrent')) {
                  setMode('torrent');
                }
              }}
              className="hidden"
            />
            <Upload className="w-6 h-6 mx-auto text-teal-700 dark:text-teal-400 mb-2" />
            {file ? (
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-neutral-950 dark:text-white break-all">{file.name}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">{formatBytes(file.size)}</p>
              </div>
            ) : (
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
                  Click to select or drag a {mode === 'torrent' ? '.torrent file' : 'file'} here
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  {mode === 'torrent'
                    ? 'Metadata, file tree, info hash, and trackers are extracted on upload.'
                    : 'SHA-256 checksum is computed automatically for integrity verification.'}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Category + Visibility + Expiry */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="upload-category" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Category
            </label>
            <select
              id="upload-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {mode === 'direct' && (
            <>
              <div className="space-y-1.5">
                <label htmlFor="upload-visibility" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Visibility
                </label>
                <select
                  id="upload-visibility"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value === 'private' ? 'private' : 'public')}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="public">Public (searchable)</option>
                  <option value="private">Private link (unlisted)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="upload-expiry" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Expiry
                </label>
                <select
                  id="upload-expiry"
                  value={expiryDays}
                  onChange={(e) => setExpiryDays(Number.parseInt(e.target.value, 10))}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  {expiryChoices.map((ch) => (
                    <option key={ch.value} value={ch.value}>
                      {ch.label}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>

        {mode === 'direct' && (
          <div className="space-y-1.5">
            <label htmlFor="upload-recipient" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Intended recipient (optional note)
            </label>
            <input
              id="upload-recipient"
              type="text"
              maxLength={160}
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="e.g. Research group, build #42, or recipient name"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="upload-desc" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            Description
          </label>
          <textarea
            id="upload-desc"
            rows={4}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Release notes, checksum details, license, or instructions..."
            className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>

        <label className="flex items-start gap-2.5 text-sm text-neutral-700 dark:text-neutral-300 cursor-pointer">
          <input
            type="checkbox"
            checked={rights}
            onChange={(e) => setRights(e.target.checked)}
            className="mt-1 rounded border-neutral-300 text-teal-700 focus:ring-teal-600"
          />
          <span>
            I confirm I have the right to share this content and accept the{' '}
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/terms');
              }}
              className="text-teal-700 dark:text-teal-400 underline underline-offset-4"
            >
              Terms of use
            </a>
            .
          </span>
        </label>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-4 py-2 text-sm font-medium text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Uploading...' : 'Upload & share'}
          </button>
        </div>
      </form>
    </div>
  );
}
