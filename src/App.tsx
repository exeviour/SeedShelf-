import { useCallback, useEffect, useRef, useState } from 'react';
import { Footer } from './components/Footer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { TopBar } from './components/TopBar';
import { apiRequest, setAuthToken } from './lib/api';
import { subscribeFirebaseAuth } from './lib/firebase';
import { buildSearchUrl, getCachedSearchState, updateCachedScrollY } from './lib/searchStateCache';
import { AccountPage, HistoryPage, MinePage } from './pages/AccountPages';
import { AdminPage } from './pages/AdminPage';
import { AuthPage } from './pages/AuthPages';
import { FileDetailPage } from './pages/FileDetailPage';
import { HomePage } from './pages/HomePage';
import { PrivacyPage, TakedownPage, TermsPage } from './pages/LegalPages';
import { TorrentDetailPage } from './pages/TorrentDetailPage';
import { UploadPage } from './pages/UploadPage';
import { WebDetailPage } from './pages/WebDetailPage';
import type { SiteConfig, User } from './types';

function getInitialDark(): boolean {
  try {
    const saved = localStorage.getItem('seedshelf_theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // ignore
  }
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
}

const DEFAULT_CONFIG: SiteConfig = {
  maxDirectFileMb: 100,
  maxTorrentUploadMb: 5,
  defaultExpiryDays: 30,
  requireApproval: true,
  hideAfterReports: 3,
  contactEmail: '',
  legalJurisdiction: '',
  categories: [
    'Software',
    'Linux/OS',
    'Documents/Books (public domain)',
    'Audio (CC)',
    'Video (CC)',
    'Images',
    'Games (open source)',
    'Archives/Datasets',
    'Other',
  ],
  expiryChoices: [
    { value: 0, label: 'Never' },
    { value: 1, label: '1 day' },
    { value: 7, label: '7 days' },
    { value: 30, label: '30 days' },
    { value: 90, label: '90 days' },
  ],
  hasAdmin: false,
  envAdminPasscodeSet: false,
  accountsAvailable: false,
};

function getInitialConfig(): SiteConfig {
  try {
    const cached = localStorage.getItem('seedshelf_config');
    if (cached) {
      return { ...DEFAULT_CONFIG, ...(JSON.parse(cached) as Partial<SiteConfig>) };
    }
  } catch {
    // ignore
  }
  return DEFAULT_CONFIG;
}

export default function App() {
  const [locationKey, setLocationKey] = useState(() => window.location.pathname + window.location.search);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [config, setConfig] = useState<SiteConfig>(getInitialConfig);
  const [dark, setDark] = useState<boolean>(getInitialDark);

  const pathname = locationKey.split('?')[0] || '/';
  const homeScrollYRef = useRef(0);
  const prevPathnameRef = useRef(pathname);

  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('seedshelf_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [dark]);

  const loadConfig = useCallback(() => {
    apiRequest<SiteConfig>('/api/config')
      .then((next) => {
        setConfig(next);
        try {
          localStorage.setItem('seedshelf_config', JSON.stringify(next));
        } catch {
          // ignore
        }
      })
      .catch(() => {
        setConfig((prev) => prev || DEFAULT_CONFIG);
      });
  }, []);

  useEffect(() => {
    loadConfig();
    let localReady = false;
    let firebaseReady = false;
    const checkReady = () => {
      if (localReady && firebaseReady) setAuthReady(true);
    };

    apiRequest<{ user: User | null; token?: string }>('/api/auth/me')
      .then((res) => {
        if (res.user) {
          if (res.token) setAuthToken(res.token);
          setUser({ ...res.user, provider: 'local' });
        }
      })
      .catch(() => {})
      .finally(() => {
        localReady = true;
        checkReady();
      });

    const unsub = subscribeFirebaseAuth((fbUser) => {
      setUser((prev) => {
        if (fbUser) return fbUser;
        return prev?.provider === 'firebase' ? null : prev;
      });
      firebaseReady = true;
      checkReady();
    });

    return () => unsub();
  }, [loadConfig]);

  useEffect(() => {
    const onPop = () => {
      setLocationKey(window.location.pathname + window.location.search);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (pathname === '/' && prevPathnameRef.current !== '/') {
      const targetY = homeScrollYRef.current || getCachedSearchState()?.scrollY || 0;
      requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, behavior: 'auto' });
      });
    } else if (pathname !== '/' && prevPathnameRef.current !== pathname) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    prevPathnameRef.current = pathname;
  }, [pathname]);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname === '/' && !nextPath.startsWith('/?')) {
      homeScrollYRef.current = window.scrollY;
      updateCachedScrollY(window.scrollY);
    }
    let resolved = nextPath;
    if (nextPath === '/' && window.location.pathname !== '/') {
      const cached = getCachedSearchState();
      if (cached) {
        resolved = buildSearchUrl(cached);
      }
    }
    if (resolved !== window.location.pathname + window.location.search) {
      window.history.pushState({ inApp: true }, '', resolved);
      setLocationKey(resolved);
    }
  }, []);

  // Update page title cleanly
  useEffect(() => {
    const titles: Record<string, string> = {
      '/': 'SeedShelf — Torrent Index & Direct File Sharing',
      '/upload': 'Share — SeedShelf',
      '/share': 'Share — SeedShelf',
      '/login': 'Sign In — SeedShelf',
      '/register': 'Register — SeedShelf',
      '/mine': 'My Uploads — SeedShelf',
      '/history': 'History — SeedShelf',
      '/account': 'Account — SeedShelf',
      '/admin': 'Moderation — SeedShelf',
      '/terms': 'Terms of Use — SeedShelf',
      '/privacy': 'Privacy Policy — SeedShelf',
      '/takedown': 'Copyright Takedown — SeedShelf',
    };
    document.title = titles[pathname] || 'SeedShelf';
  }, [pathname]);

  const renderSecondaryView = () => {
    if (pathname === '/') return null;
    if (pathname === '/upload' || pathname === '/share') {
      return <UploadPage config={config} user={user} onNavigate={navigate} />;
    }
    if (pathname === '/login') {
      return <AuthPage mode="login" config={config} onAuthSuccess={setUser} onNavigate={navigate} />;
    }
    if (pathname === '/register') {
      return <AuthPage mode="register" config={config} onAuthSuccess={setUser} onNavigate={navigate} />;
    }
    if (pathname === '/mine') {
      return <MinePage user={user} onNavigate={navigate} />;
    }
    if (pathname === '/history') {
      return <HistoryPage user={user} onNavigate={navigate} />;
    }
    if (pathname === '/account') {
      return <AccountPage user={user} onLogout={() => setUser(null)} onNavigate={navigate} />;
    }
    if (pathname === '/admin') {
      return (
        <AdminPage
          config={config}
          user={user}
          onUserUpdate={setUser}
          onConfigRefresh={loadConfig}
          onNavigate={navigate}
        />
      );
    }
    if (pathname === '/terms') {
      return <TermsPage config={config} onNavigate={navigate} />;
    }
    if (pathname === '/privacy') {
      return <PrivacyPage config={config} onNavigate={navigate} />;
    }
    if (pathname === '/takedown') {
      return <TakedownPage />;
    }
    if (pathname.startsWith('/t/')) {
      const id = Number.parseInt(pathname.slice(3), 10);
      if (Number.isFinite(id)) {
        return <TorrentDetailPage id={id} onNavigate={navigate} />;
      }
    }
    if (pathname.startsWith('/f/')) {
      const rest = pathname.slice(3);
      const idStr = rest.split('-', 1)[0];
      const id = Number.parseInt(idStr, 10);
      if (Number.isFinite(id)) {
        return <FileDetailPage id={id} onNavigate={navigate} />;
      }
    }
    if (pathname.startsWith('/p/')) {
      const token = pathname.slice(3).split('/')[0];
      if (token) {
        return <FileDetailPage privateToken={token} onNavigate={navigate} />;
      }
    }
    if (pathname.startsWith('/web/')) {
      const identifier = decodeURIComponent(pathname.slice(5).split('/')[0] || '');
      if (identifier) {
        return <WebDetailPage identifier={identifier} onNavigate={navigate} />;
      }
    }

    return (
      <div className="p-10 text-center bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
        <h1 className="text-xl font-bold text-neutral-950 dark:text-white">Page not found</h1>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg cursor-pointer"
        >
          Return home
        </button>
      </div>
    );
  };

  const needsAuthGate =
    pathname === '/mine' ||
    pathname === '/history' ||
    pathname === '/account' ||
    pathname === '/upload' ||
    pathname === '/share' ||
    pathname === '/admin';

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f8f6] dark:bg-[#0b1210] text-neutral-900 dark:text-neutral-100">
      <TopBar currentPath={pathname} user={user} onNavigate={navigate} />
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div className={pathname === '/' ? 'block' : 'hidden'}>
          <HomePage
            config={config}
            user={user}
            locationKey={locationKey}
            isVisible={pathname === '/'}
            onNavigate={navigate}
          />
        </div>
        {pathname !== '/' &&
          (!needsAuthGate || authReady ? (
            renderSecondaryView()
          ) : (
            <div className="h-40 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl animate-pulse" />
          ))}
      </main>
      <Footer dark={dark} onToggleTheme={() => setDark((d) => !d)} onNavigate={navigate} />
      <OfflineIndicator />
    </div>
  );
}
