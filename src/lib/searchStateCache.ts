import type { ItemsResponse, WebSearchResponse } from '../types';

export interface CachedSearchState {
  queryInput: string;
  submittedQuery: string;
  category: string;
  source: 'all' | 'web' | 'local';
  shareType: 'all' | 'files' | 'torrents';
  sort: 'new' | 'seeds';
  page: number;
  localData: ItemsResponse | null;
  webData: WebSearchResponse | null;
  scrollY: number;
  timestamp: number;
}

const STORAGE_KEY = 'seedshelf_last_search_v1';
let memoryCache: CachedSearchState | null = null;

export function getCachedSearchState(): CachedSearchState | null {
  if (memoryCache) return memoryCache;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedSearchState;
    if (parsed && typeof parsed.submittedQuery === 'string') {
      memoryCache = parsed;
      return parsed;
    }
  } catch {
    // ignore storage failures
  }
  return null;
}

export function setCachedSearchState(next: CachedSearchState): void {
  memoryCache = next;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
}

export function updateCachedScrollY(scrollY: number): void {
  if (memoryCache) {
    memoryCache = { ...memoryCache, scrollY };
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memoryCache));
    } catch {
      // ignore
    }
  }
}

export function clearCachedSearchState(): void {
  memoryCache = null;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function buildSearchUrl(state: Pick<CachedSearchState, 'submittedQuery' | 'category' | 'source' | 'shareType' | 'sort' | 'page'>): string {
  const params = new URLSearchParams();
  if (state.submittedQuery) params.set('q', state.submittedQuery);
  if (state.category) params.set('cat', state.category);
  if (state.source !== 'all') params.set('src', state.source);
  if (state.shareType !== 'all') params.set('type', state.shareType);
  if (state.sort !== 'new') params.set('sort', state.sort);
  if (state.page > 1) params.set('page', String(state.page));
  const qs = params.toString();
  return qs ? `/?${qs}` : '/';
}
