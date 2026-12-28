import { Moon, Sun } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface FooterProps {
  dark: boolean;
  onToggleTheme: () => void;
  onNavigate: (path: string) => void;
}

export function Footer({ dark, onToggleTheme, onNavigate }: FooterProps) {
  const linkClass =
    'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white underline-offset-4 hover:underline transition-colors';

  return (
    <footer className="border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111b18] mt-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a
              href="/terms"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/terms');
              }}
              className={linkClass}
            >
              Terms
            </a>
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/privacy');
              }}
              className={linkClass}
            >
              Privacy
            </a>
            <a
              href="/takedown"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/takedown');
              }}
              className={linkClass}
            >
              Copyright takedown
            </a>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            SeedShelf indexes torrent metadata and hosts direct shared files. Share only content you have the right to distribute.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
          >
            {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{dark ? 'Light mode' : 'Dark mode'}</span>
          </button>
        </div>
      </div>
    </footer>
  );
}
