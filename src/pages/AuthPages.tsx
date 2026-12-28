import { useState, type FormEvent } from 'react';
import { ApiError, apiRequest, setAuthToken } from '../lib/api';
import type { SiteConfig, User } from '../types';

interface AuthPageProps {
  mode: 'login' | 'register';
  config?: SiteConfig | null;
  onAuthSuccess: (user: User) => void;
  onNavigate: (path: string) => void;
}

export function AuthPage({ mode, config, onAuthSuccess, onNavigate }: AuthPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const isRegister = mode === 'register';
  const accountsDisabled = config?.accountsAvailable === false;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (accountsDisabled) {
      setError(
        'User accounts and file uploads are not enabled on this deployment because no database is connected. You can still browse Web Index without signing in.'
      );
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ user: User; token: string }>(
        isRegister ? '/api/auth/register' : '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ username, password }),
        }
      );
      setAuthToken(res.token);
      onAuthSuccess(res.user);
      onNavigate('/');
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 503)) {
        setError(
          err.status === 503
            ? err.message
            : 'Account sign-up and sign-in require a connected database or the full Node server. You can browse Web Index, copy magnet links, and download .torrent files without an account.'
        );
      } else {
        setError(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-xl font-bold text-neutral-950 dark:text-white">
          {isRegister ? 'Create account' : 'Sign in to SeedShelf'}
        </h1>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          {isRegister
            ? 'Username: 3-32 letters, digits, _ or -. Password: 8+ characters.'
            : 'Access your shared files, search history, and uploads.'}
        </p>
      </div>

      {accountsDisabled && (
        <div className="p-3.5 text-xs leading-relaxed text-teal-900 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 rounded-lg space-y-2.5">
          <p>
            Accounts and local file uploads require a database or the full Node server. Public Web Index search, magnet links, and <code>.torrent</code> downloads work right away without signing in.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-md transition-colors cursor-pointer"
          >
            Browse Web Index
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 text-xs font-medium text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-lg">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="auth-username" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            Username
          </label>
          <input
            id="auth-username"
            type="text"
            required
            maxLength={32}
            autoComplete="username"
            disabled={accountsDisabled}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:opacity-60"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="auth-password" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            Password
          </label>
          <input
            id="auth-password"
            type="password"
            required
            minLength={isRegister ? 8 : 1}
            maxLength={200}
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            disabled={accountsDisabled}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 disabled:opacity-60"
          />
        </div>

        <button
          type="submit"
          disabled={loading || accountsDisabled}
          className="w-full py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
        >
          {loading ? 'Please wait...' : isRegister ? 'Register' : 'Sign in'}
        </button>
      </form>

      <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs text-neutral-600 dark:text-neutral-400 text-center">
        {isRegister ? (
          <>
            Already have an account?{' '}
            <a
              href="/login"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/login');
              }}
              className="text-teal-700 dark:text-teal-400 font-semibold hover:underline"
            >
              Sign in
            </a>
          </>
        ) : (
          <>
            New to SeedShelf?{' '}
            <a
              href="/register"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/register');
              }}
              className="text-teal-700 dark:text-teal-400 font-semibold hover:underline"
            >
              Create account
            </a>
          </>
        )}
      </div>
    </div>
  );
}
