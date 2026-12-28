import { BrandMark } from './BrandMark';
import type { User } from '../types';

interface TopBarProps {
  currentPath: string;
  user: User | null;
  onNavigate: (path: string) => void;
}

export function TopBar({ currentPath, user, onNavigate }: TopBarProps) {
  const linkClass = (active: boolean) =>
    `text-sm font-medium transition-colors whitespace-nowrap shrink-0 underline-offset-4 ${
      active
        ? 'text-teal-700 dark:text-teal-400 underline'
        : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white hover:underline'
    }`;

  return (
    <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#111b18]/95 backdrop-blur-sm border-b border-neutral-200 dark:border-neutral-800">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element Brand wordmark */}
        <a
          href="/"
          onClick={(ev) => {
            ev.preventDefault();
            onNavigate('/');
          }}
          className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-neutral-950 dark:text-white whitespace-nowrap shrink-0"
        >
          <BrandMark size={28} />
          <span>SeedShelf</span>
        </a>

        {/* Zone 2: 4–5 concise single-line text links */}
        <nav className="hidden md:flex items-center gap-6" aria-label="Primary navigation">
          <a
            href="/"
            onClick={(ev) => {
              ev.preventDefault();
              onNavigate('/');
            }}
            className={linkClass(currentPath === '/')}
          >
            Browse
          </a>
          {user && (
            <>
              <a
                href="/mine"
                onClick={(ev) => {
                  ev.preventDefault();
                  onNavigate('/mine');
                }}
                className={linkClass(currentPath === '/mine')}
              >
                My Uploads
              </a>
              <a
                href="/history"
                onClick={(ev) => {
                  ev.preventDefault();
                  onNavigate('/history');
                }}
                className={linkClass(currentPath === '/history')}
              >
                History
              </a>
            </>
          )}
          <a
            href="/admin"
            onClick={(ev) => {
              ev.preventDefault();
              onNavigate('/admin');
            }}
            className={linkClass(currentPath === '/admin')}
          >
            Moderation
          </a>
          {user ? (
            <a
              href="/account"
              onClick={(ev) => {
                ev.preventDefault();
                onNavigate('/account');
              }}
              className={linkClass(currentPath === '/account')}
            >
              {user.username}
            </a>
          ) : (
            <a
              href="/login"
              onClick={(ev) => {
                ev.preventDefault();
                onNavigate('/login');
              }}
              className={linkClass(currentPath === '/login' || currentPath === '/register')}
            >
              Sign In
            </a>
          )}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => onNavigate(user ? '/upload' : '/login')}
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Share File
          </button>
        </div>
      </div>

      {/* Compact mobile secondary nav row only on <768px */}
      <nav
        className="md:hidden flex items-center gap-4 px-4 py-2 border-t border-neutral-100 dark:border-neutral-800/80 overflow-x-auto text-xs"
        aria-label="Mobile navigation"
      >
        <a
          href="/"
          onClick={(ev) => {
            ev.preventDefault();
            onNavigate('/');
          }}
          className={linkClass(currentPath === '/')}
        >
          Browse
        </a>
        {user ? (
          <>
            <a
              href="/mine"
              onClick={(ev) => {
                ev.preventDefault();
                onNavigate('/mine');
              }}
              className={linkClass(currentPath === '/mine')}
            >
              My Uploads
            </a>
            <a
              href="/history"
              onClick={(ev) => {
                ev.preventDefault();
                onNavigate('/history');
              }}
              className={linkClass(currentPath === '/history')}
            >
              History
            </a>
            <a
              href="/admin"
              onClick={(ev) => {
                ev.preventDefault();
                onNavigate('/admin');
              }}
              className={linkClass(currentPath === '/admin')}
            >
              Moderation
            </a>
            <a
              href="/account"
              onClick={(ev) => {
                ev.preventDefault();
                onNavigate('/account');
              }}
              className={linkClass(currentPath === '/account')}
            >
              {user.username}
            </a>
          </>
        ) : (
          <>
            <a
              href="/admin"
              onClick={(ev) => {
                ev.preventDefault();
                onNavigate('/admin');
              }}
              className={linkClass(currentPath === '/admin')}
            >
              Moderation
            </a>
            <a
              href="/login"
              onClick={(ev) => {
                ev.preventDefault();
                onNavigate('/login');
              }}
              className={linkClass(currentPath === '/login')}
            >
              Sign In
            </a>
          </>
        )}
      </nav>
    </header>
  );
}
