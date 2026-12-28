import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Bookmark, Check, Download, FileAudio, Magnet, Music, Pause, Play, RefreshCw, Search } from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { apiRequest, downloadWithAuth } from '../lib/api';
import { recordSearchHistoryFirestore, saveItemToFirestore } from '../lib/firebase';
import { copyToClipboard, formatBytes, formatExpiry, timeAgo } from '../lib/format';
import {
  buildSearchUrl,
  clearCachedSearchState,
  getCachedSearchState,
  setCachedSearchState,
} from '../lib/searchStateCache';
import { getArchiveMagnetDirect, searchArchiveDirect } from '../lib/webFallback';
import type {
  AudioTrackItem,
  ItemsResponse,
  SearchItem,
  SiteConfig,
  TorrentSummary,
  User,
  WebSearchItem,
  WebSearchResponse,
} from '../types';

interface HomePageProps {
  config: SiteConfig | null;
  user: User | null;
  locationKey: string;
  isVisible: boolean;
  onNavigate: (path: string) => void;
}

function parseUrlParams(searchStr: string) {
  const params = new URLSearchParams(searchStr.startsWith('?') ? searchStr : searchStr.includes('?') ? searchStr.slice(searchStr.indexOf('?')) : '');
  const q = params.get('q') || '';
  const cat = params.get('cat') || '';
  const src = params.get('src');
  const t = params.get('type');
  const s = params.get('sort');
  const p = Number.parseInt(params.get('page') || '1', 10);

  return {
    q,
    cat,
    src: src === 'web' || src === 'local' ? (src as 'web' | 'local') : ('all' as const),
    type: t === 'files' || t === 'torrents' ? (t as 'files' | 'torrents') : ('all' as const),
    sort: s === 'seeds' ? ('seeds' as const) : ('new' as const),
    page: Number.isFinite(p) && p >= 1 ? p : 1,
  };
}

function makeFetchKey(
  q: string,
  cat: string,
  src: 'all' | 'web' | 'local',
  type: 'all' | 'files' | 'torrents',
  sort: 'new' | 'seeds',
  page: number,
  refreshNonce: number
) {
  return `${q}|${cat}|${src}|${type}|${sort}|${page}|${refreshNonce}`;
}

function readInitialState() {
  const parsed = parseUrlParams(typeof window !== 'undefined' ? window.location.search : '');

  const cached = getCachedSearchState();
  const hasMatchingCache =
    Boolean(cached) &&
    cached!.submittedQuery === parsed.q &&
    cached!.category === parsed.cat &&
    cached!.source === parsed.src &&
    cached!.shareType === parsed.type &&
    cached!.sort === parsed.sort &&
    cached!.page === parsed.page &&
    Boolean(cached!.webData || cached!.localData);

  return {
    ...parsed,
    queryInput: hasMatchingCache ? cached!.queryInput : parsed.q,
    localData: hasMatchingCache ? cached!.localData : null,
    webData: hasMatchingCache ? cached!.webData : null,
    scrollY: hasMatchingCache ? cached!.scrollY : 0,
    hasMatchingCache,
  };
}

export function HomePage({ config, user, locationKey, isVisible, onNavigate }: HomePageProps) {
  const [initial] = useState(readInitialState);
  const [queryInput, setQueryInput] = useState(initial.queryInput);
  const [submittedQuery, setSubmittedQuery] = useState(initial.q);
  const [category, setCategory] = useState(initial.cat);
  const [source, setSource] = useState<'all' | 'web' | 'local'>(initial.src);
  const [shareType, setShareType] = useState<'all' | 'files' | 'torrents'>(initial.type);
  const [sort, setSort] = useState<'new' | 'seeds'>(initial.sort);
  const [page, setPage] = useState(initial.page);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const [localData, setLocalData] = useState<ItemsResponse | null>(initial.localData);
  const [webData, setWebData] = useState<WebSearchResponse | null>(initial.webData);
  const [loading, setLoading] = useState(!initial.hasMatchingCache);
  const [error, setError] = useState('');
  const [magnetStatus, setMagnetStatus] = useState<Record<string, 'loading' | 'copied' | 'error'>>({});
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);

  const lastFetchedKeyRef = useRef<string>(
    initial.hasMatchingCache
      ? makeFetchKey(initial.q, initial.cat, initial.src, initial.type, initial.sort, initial.page, 0)
      : ''
  );
  const lastInternalUrlRef = useRef<string>(
    buildSearchUrl({
      submittedQuery: initial.q,
      category: initial.cat,
      source: initial.src,
      shareType: initial.type,
      sort: initial.sort,
      page: initial.page,
    })
  );
  const lastSavedSearchRef = useRef('');

  useEffect(() => {
    if (initial.hasMatchingCache && initial.scrollY > 0) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: initial.scrollY, behavior: 'auto' });
      });
    }
  }, [initial]);

  useEffect(() => {
    if (!isVisible) return;
    if (locationKey !== lastInternalUrlRef.current && locationKey.startsWith('/?')) {
      const parsed = parseUrlParams(locationKey);
      lastInternalUrlRef.current = locationKey;
      setQueryInput(parsed.q);
      setSubmittedQuery(parsed.q);
      setCategory(parsed.cat);
      setSource(parsed.src);
      setShareType(parsed.type);
      setSort(parsed.sort);
      setPage(parsed.page);
    }
  }, [isVisible, locationKey]);

  useEffect(() => {
    if (!isVisible) return;
    const targetUrl = buildSearchUrl({
      submittedQuery,
      category,
      source,
      shareType,
      sort,
      page,
    });
    lastInternalUrlRef.current = targetUrl;
    if (window.location.pathname === '/' && window.location.pathname + window.location.search !== targetUrl) {
      window.history.replaceState(window.history.state, '', targetUrl);
    }
  }, [isVisible, submittedQuery, category, source, shareType, sort, page]);

  useEffect(() => {
    const existingScrollY = getCachedSearchState()?.scrollY ?? 0;
    setCachedSearchState({
      queryInput,
      submittedQuery,
      category,
      source,
      shareType,
      sort,
      page,
      localData,
      webData,
      scrollY: isVisible && typeof window !== 'undefined' && window.scrollY > 0 ? window.scrollY : existingScrollY,
      timestamp: Date.now(),
    });
  }, [isVisible, queryInput, submittedQuery, category, source, shareType, sort, page, localData, webData]);

  useEffect(() => {
    if (submittedQuery && user?.provider === 'firebase' && user.uid) {
      const searchKey = `${user.uid}|${submittedQuery}|${source}|${category}`;
      if (lastSavedSearchRef.current !== searchKey) {
        lastSavedSearchRef.current = searchKey;
        void recordSearchHistoryFirestore(user.uid, submittedQuery, source, category).catch(() => {});
      }
    }
  }, [submittedQuery, source, category, user?.uid, user?.provider]);

  useEffect(() => {
    const fetchKey = makeFetchKey(submittedQuery, category, source, shareType, sort, page, refreshNonce);
    if (lastFetchedKeyRef.current === fetchKey) {
      return;
    }
    lastFetchedKeyRef.current = fetchKey;

    let active = true;
    setLoading(true);
    setError('');

    const localParams = new URLSearchParams();
    if (submittedQuery) localParams.set('q', submittedQuery);
    if (category) localParams.set('cat', category);
    if (shareType !== 'all') localParams.set('type', shareType);
    if (sort !== 'new') localParams.set('sort', sort);
    if (page > 1) localParams.set('page', String(page));

    const webParams = new URLSearchParams();
    if (submittedQuery) webParams.set('q', submittedQuery);
    if (category) webParams.set('cat', category);
    webParams.set('sort', 'downloads');
    if (page > 1) webParams.set('page', String(page));

    const promises: Promise<void>[] = [];

    if (source === 'all' || source === 'local') {
      promises.push(
        apiRequest<ItemsResponse>(`/api/items?${localParams.toString()}`)
          .then((res) => {
            if (active) setLocalData(res);
          })
          .catch(() => {
            if (active) setLocalData(null);
          })
      );
    } else {
      setLocalData(null);
    }

    if (source === 'all' || source === 'web') {
      promises.push(
        apiRequest<WebSearchResponse>(`/api/web-search?${webParams.toString()}`)
          .catch(() => searchArchiveDirect({ q: submittedQuery, cat: category, page }))
          .then((res) => {
            if (active) setWebData(res);
          })
          .catch((err) => {
            if (active && source === 'web') {
              throw err;
            }
            if (active) setWebData({ items: [], total: 0, page, pageSize: 20, hasMore: false });
          })
      );
    } else {
      setWebData(null);
    }

    Promise.all(promises)
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load search results');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [submittedQuery, category, source, shareType, sort, page, refreshNonce]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSubmittedQuery(queryInput.trim());
  };

  const applyQuickSearch = (term: string) => {
    setQueryInput(term);
    setSubmittedQuery(term);
    setPage(1);
  };

  const handleWebMagnet = async (identifier: string) => {
    setMagnetStatus((prev) => ({ ...prev, [identifier]: 'loading' }));
    try {
      const res = await apiRequest<{ magnet: string; infohash: string }>(
        `/api/web-search/${encodeURIComponent(identifier)}/magnet`
      ).catch(() => getArchiveMagnetDirect(identifier));
      await copyToClipboard(res.magnet);
      setMagnetStatus((prev) => ({ ...prev, [identifier]: 'copied' }));
      const link = document.createElement('a');
      link.href = res.magnet;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => {
        setMagnetStatus((prev) => {
          const copy = { ...prev };
          delete copy[identifier];
          return copy;
        });
      }, 2500);
    } catch {
      setMagnetStatus((prev) => ({ ...prev, [identifier]: 'error' }));
      setTimeout(() => {
        setMagnetStatus((prev) => {
          const copy = { ...prev };
          delete copy[identifier];
          return copy;
        });
      }, 2500);
    }
  };

  const isDefaultHeroView =
    !submittedQuery && !category && shareType === 'all' && sort === 'new' && page === 1;

  const categories = config?.categories || [];

  const renderLocalRow = (item: SearchItem) => {
    if (item.kind === 'torrent') {
      const t = item as TorrentSummary;
      return (
        <li
          key={`t-${t.id}`}
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl hover:border-teal-600/50 dark:hover:border-teal-500/50 transition-colors"
        >
          <div className="min-w-0 flex-1 space-y-1">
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
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              <span className="font-medium text-neutral-700 dark:text-neutral-300">Local Torrent</span>
              <span aria-hidden="true">&middot;</span>
              <span>{t.category}</span>
              <span aria-hidden="true">&middot;</span>
              <span className="tabular-nums">{formatBytes(t.size)}</span>
              <span aria-hidden="true">&middot;</span>
              <span>{timeAgo(t.created)}</span>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
            <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
              <span
                className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-400 font-semibold"
                title="Seeders"
              >
                <ArrowUp className="w-3.5 h-3.5" />
                {t.seeders ?? '?'}
              </span>
              <span
                className="inline-flex items-center gap-0.5 text-rose-700 dark:text-rose-400 font-semibold"
                title="Leechers"
              >
                <ArrowDown className="w-3.5 h-3.5" />
                {t.leechers ?? '?'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void downloadWithAuth(`/api/torrents/${t.id}/download`, `${t.name}.torrent`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>.torrent</span>
              </button>
              <a
                href={t.magnet}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 dark:text-teal-300 border border-teal-700/30 dark:border-teal-500/40 hover:bg-teal-50 dark:hover:bg-teal-950/50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Magnet className="w-3.5 h-3.5" />
                <span>Magnet</span>
              </a>
            </div>
          </div>
        </li>
      );
    }

    const f = item;
    return (
      <li
        key={`f-${f.id}`}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl hover:border-teal-600/50 dark:hover:border-teal-500/50 transition-colors"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <a
            href={`/f/${f.id}-${f.slug}`}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(`/f/${f.id}-${f.slug}`);
            }}
            className="block font-semibold text-neutral-950 dark:text-white hover:text-teal-700 dark:hover:text-teal-400 truncate"
          >
            {f.name}
          </a>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            <span className="font-medium text-teal-700 dark:text-teal-400">Direct file</span>
            <span aria-hidden="true">&middot;</span>
            <span>{f.category}</span>
            <span aria-hidden="true">&middot;</span>
            <span className="tabular-nums">{formatBytes(f.size)}</span>
            <span aria-hidden="true">&middot;</span>
            <span className="tabular-nums">{f.downloads} downloads</span>
            <span aria-hidden="true">&middot;</span>
            <span>{timeAgo(f.created)}</span>
            {f.expires && (
              <>
                <span aria-hidden="true">&middot;</span>
                <span>{formatExpiry(f.expires)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void downloadWithAuth(`/api/files/${f.id}/download`, f.name)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </button>
        </div>
      </li>
    );
  };

  const renderWebRow = (w: WebSearchItem) => {
    const status = magnetStatus[w.identifier];
    return (
      <li
        key={`w-${w.identifier}`}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl hover:border-teal-600/50 dark:hover:border-teal-500/50 transition-colors"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <a
            href={`/web/${encodeURIComponent(w.identifier)}`}
            onClick={(e) => {
              e.preventDefault();
              onNavigate(`/web/${encodeURIComponent(w.identifier)}`);
            }}
            className="block font-semibold text-neutral-950 dark:text-white hover:text-teal-700 dark:hover:text-teal-400 truncate"
          >
            {w.title}
          </a>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            <span className="font-medium text-teal-700 dark:text-teal-400">Web Index</span>
            <span aria-hidden="true">&middot;</span>
            <span>{w.category}</span>
            <span aria-hidden="true">&middot;</span>
            <span className="tabular-nums">{w.size > 0 ? formatBytes(w.size) : 'Archive'}</span>
            <span aria-hidden="true">&middot;</span>
            <span className="tabular-nums">{w.downloads.toLocaleString()} downloads</span>
            {w.publicdate && (
              <>
                <span aria-hidden="true">&middot;</span>
                <span>{w.publicdate.slice(0, 10)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 shrink-0 flex-wrap">
          {w.hasTorrent !== false && (
            <>
              <button
                type="button"
                onClick={() =>
                  void downloadWithAuth(
                    `/api/web-search/${encodeURIComponent(w.identifier)}/torrent`,
                    `${w.identifier}.torrent`,
                    `https://archive.org/download/${encodeURIComponent(w.identifier)}/${encodeURIComponent(w.identifier)}_archive.torrent`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>.torrent</span>
              </button>
              <button
                type="button"
                onClick={() => void handleWebMagnet(w.identifier)}
                disabled={status === 'loading'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 dark:text-teal-300 border border-teal-700/30 dark:border-teal-500/40 hover:bg-teal-50 dark:hover:bg-teal-950/50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {status === 'copied' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Magnet className="w-3.5 h-3.5" />
                )}
                <span>
                  {status === 'loading'
                    ? 'Loading...'
                    : status === 'copied'
                      ? 'Copied'
                      : status === 'error'
                        ? 'Unavailable'
                        : 'Magnet'}
                </span>
              </button>
            </>
          )}
          {(w.hasTorrent === false || w.category === 'Audio (CC)') && (
            <button
              type="button"
              onClick={() => onNavigate(`/web/${encodeURIComponent(w.identifier)}`)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-800 dark:text-neutral-100 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileAudio className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span>{w.category === 'Audio (CC)' ? 'Listen / MP3' : 'Files'}</span>
            </button>
          )}
          {user?.provider === 'firebase' && user.uid && (
            <button
              type="button"
              onClick={() => {
                void saveItemToFirestore(user.uid!, {
                  kind: 'web',
                  refId: w.identifier,
                  title: w.title,
                  category: w.category,
                  size: w.size,
                  torrentUrl: `https://archive.org/download/${encodeURIComponent(w.identifier)}/${encodeURIComponent(w.identifier)}_archive.torrent`,
                }).then(() => setSavedIds((prev) => ({ ...prev, [w.identifier]: true })));
              }}
              title={savedIds[w.identifier] ? 'Saved to your shelf' : 'Save to your shelf'}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
            >
              {savedIds[w.identifier] ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Bookmark className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{savedIds[w.identifier] ? 'Saved' : 'Save'}</span>
            </button>
          )}
        </div>
      </li>
    );
  };

  const formatDuration = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = Math.floor(sec % 60);
    return `${mins}:${rem.toString().padStart(2, '0')}`;
  };

  const renderAudioTrackRow = (track: AudioTrackItem) => {
    const isPlaying = playingTrackId === track.id;
    return (
      <li
        key={`aud-${track.id}`}
        className="px-4 py-3.5 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-2.5 hover:border-teal-600/50 dark:hover:border-teal-500/50 transition-colors"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-neutral-950 dark:text-white truncate">
              <Music className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span className="truncate">{track.title}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500 dark:text-neutral-400">
              <span className="font-medium text-neutral-700 dark:text-neutral-300">{track.artist}</span>
              <span aria-hidden="true">&middot;</span>
              <span>{track.genre}</span>
              {track.duration > 0 && (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <span className="tabular-nums">{formatDuration(track.duration)}</span>
                </>
              )}
              <span aria-hidden="true">&middot;</span>
              <span className="tabular-nums">{track.playCount.toLocaleString()} plays</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPlayingTrackId(isPlaying ? null : track.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 dark:text-teal-300 border border-teal-700/30 dark:border-teal-500/40 hover:bg-teal-50 dark:hover:bg-teal-950/50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Hide player' : 'Listen'}</span>
            </button>
            <a
              href={track.downloadUrl}
              download={`${track.artist} - ${track.title}.mp3`}
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{track.downloadable ? 'Download MP3' : 'Save Audio'}</span>
            </a>
          </div>
        </div>

        {isPlaying && (
          <audio
            controls
            autoPlay
            src={track.streamUrl}
            className="w-full h-9"
          />
        )}
      </li>
    );
  };

  const localItems = localData?.items || [];
  const webItems = webData?.items || [];
  const audioTracks = webData?.audioTracks || [];
  const hasAnyResults = localItems.length > 0 || webItems.length > 0 || audioTracks.length > 0;
  const hasMore = Boolean(localData?.hasMore || webData?.hasMore);

  return (
    <div className="space-y-8">
      {/* Hero / Search Header */}
      <section className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950 dark:text-white text-balance">
              Search open torrents and direct files
            </h1>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Search live open-access web archives and local SeedShelf uploads with <code className="text-xs">.torrent</code>, magnet, and direct downloads.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <PWAInstallButton compact />
            {localData && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400 tabular-nums shrink-0">
              <span>
                <strong className="text-neutral-950 dark:text-white font-semibold">{localData.stats.torrentsCount}</strong> local torrents
              </span>
              <span aria-hidden="true">&middot;</span>
              <span>
                <strong className="text-neutral-950 dark:text-white font-semibold">{localData.stats.filesCount}</strong> local files
              </span>
              {webData && (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <span>
                    <strong className="text-neutral-950 dark:text-white font-semibold">{webData.total.toLocaleString()}</strong> web archive matches
                  </span>
                </>
              )}
            </div>
            )}
          </div>
        </div>

        {/* Search + Controls */}
        <form onSubmit={handleSearch} className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search Ubuntu, Blender, books, audio, datasets, or local shares..."
              aria-label="Search files and torrents"
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Source Filter */}
            <div
              className="inline-flex items-center p-1 bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg"
              role="group"
              aria-label="Search source"
            >
              {(
                [
                  ['all', 'All sources'],
                  ['web', 'Web Index'],
                  ['local', 'Local Shelf'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setSource(val);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    source === val
                      ? 'bg-white dark:bg-[#1c2b26] text-neutral-950 dark:text-white shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {source === 'local' && (
              <>
                <select
                  value={shareType}
                  onChange={(e) => {
                    const v = e.target.value;
                    setShareType(v === 'files' || v === 'torrents' ? v : 'all');
                    setPage(1);
                  }}
                  aria-label="Local share type"
                  className="px-3 py-2 text-xs sm:text-sm bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="all">All local</option>
                  <option value="files">Direct files</option>
                  <option value="torrents">Torrents</option>
                </select>
                <select
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value === 'seeds' ? 'seeds' : 'new');
                    setPage(1);
                  }}
                  aria-label="Sort order"
                  className="px-3 py-2 text-xs sm:text-sm bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="new">Newest</option>
                  <option value="seeds">Most seeders</option>
                </select>
              </>
            )}

            <button
              type="submit"
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Search
            </button>
            <button
              type="button"
              onClick={() => setRefreshNonce((n) => n + 1)}
              disabled={loading}
              aria-label="Refresh search results"
              title="Refresh results without reloading app"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-neutral-700 dark:text-neutral-200 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </form>

        {/* Category filter bar */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setCategory('');
              setPage(1);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              category === ''
                ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-600 dark:border-teal-600'
                : 'bg-white dark:bg-[#141f1b] text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700'
            }`}
          >
            All categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === cat
                  ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-600 dark:border-teal-600'
                  : 'bg-white dark:bg-[#141f1b] text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Recent Searches */}
        {localData && localData.recentSearches.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <span className="text-neutral-500 dark:text-neutral-400">Recent searches:</span>
            {localData.recentSearches.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => applyQuickSearch(term)}
                className="text-teal-700 dark:text-teal-400 hover:underline underline-offset-4 cursor-pointer"
              >
                {term}
              </button>
            ))}
            <span className="text-neutral-300 dark:text-neutral-700" aria-hidden="true">|</span>
            <button
              type="button"
              onClick={() => onNavigate('/history')}
              className="text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            >
              All history
            </button>
          </div>
        )}
      </section>

      {error && (
        <div className="p-4 text-sm text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl">
          {error}
        </div>
      )}

      {/* Most Seeded Local Spotlight */}
      {isDefaultHeroView && source !== 'web' && localData && localData.topSeeded.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-neutral-950 dark:text-white">Most seeded on Local Shelf</h2>
          <ul className="space-y-2.5">{localData.topSeeded.map(renderLocalRow)}</ul>
        </section>
      )}

      {/* Results Area */}
      {loading && !hasAnyResults ? (
        <div className="space-y-2.5" aria-busy="true" aria-label="Loading search results">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-[68px] bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl animate-pulse"
            />
          ))}
        </div>
      ) : hasAnyResults ? (
        <div className={`space-y-8 transition-opacity ${loading ? 'opacity-65' : 'opacity-100'}`}>
          {/* Local Shelf Results */}
          {localItems.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-base font-semibold text-neutral-950 dark:text-white">
                  Local Shelf ({localData?.total ?? localItems.length})
                </h2>
              </div>
              <ul className="space-y-2.5">{localItems.map(renderLocalRow)}</ul>
            </section>
          )}

          {/* Open Audio & Music Tracks */}
          {audioTracks.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-base font-semibold text-neutral-950 dark:text-white">
                  Open Music & Audio Tracks ({audioTracks.length})
                </h2>
              </div>
              <ul className="space-y-2.5">{audioTracks.map(renderAudioTrackRow)}</ul>
            </section>
          )}

          {/* Live Web Index Results */}
          {webItems.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-base font-semibold text-neutral-950 dark:text-white">
                  {submittedQuery
                    ? `Public Web Index (${webData?.total.toLocaleString() ?? webItems.length} matches)`
                    : 'Popular Open-Access Downloads (Web Index)'}
                </h2>
                {(submittedQuery || category || source !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      clearCachedSearchState();
                      setQueryInput('');
                      setSubmittedQuery('');
                      setCategory('');
                      setSource('all');
                      setShareType('all');
                      setSort('new');
                      setPage(1);
                    }}
                    className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    Reset filters
                  </button>
                )}
              </div>
              <ul className="space-y-2.5">{webItems.map(renderWebRow)}</ul>
            </section>
          )}

          {(page > 1 || hasMore) && (
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3.5 py-2 text-xs font-semibold border border-neutral-200 dark:border-neutral-800 rounded-lg disabled:opacity-40 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer disabled:cursor-not-allowed"
              >
                Previous
              </button>
              <span className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                Page {page}
              </span>
              <button
                type="button"
                disabled={!hasMore}
                onClick={() => setPage((p) => p + 1)}
                className="px-3.5 py-2 text-xs font-semibold border border-neutral-200 dark:border-neutral-800 rounded-lg disabled:opacity-40 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="p-10 text-center bg-white dark:bg-[#141f1b] border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl space-y-3">
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Nothing matched your filters. SeedShelf searches open-access web archives, independent music tracks, and local shares—try searching fewer keywords (e.g. artist or title only) or switching categories.
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                clearCachedSearchState();
                setQueryInput('');
                setSubmittedQuery('');
                setCategory('');
                setSource('all');
                setPage(1);
              }}
              className="px-4 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 rounded-lg cursor-pointer"
            >
              Clear search
            </button>
            <button
              type="button"
              onClick={() => {
                if (config?.accountsAvailable === false) {
                  setSource('web');
                  setPage(1);
                } else {
                  onNavigate(user ? '/upload' : '/login');
                }
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
            >
              {config?.accountsAvailable === false
                ? 'Browse Web Index'
                : user
                  ? 'Share a file'
                  : 'Sign in to share'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
