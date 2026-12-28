import { useState, type FormEvent } from 'react';
import { ApiError, apiRequest, setAuthToken } from '../lib/api';
import { signInWithGoogle } from '../lib/firebase';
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
  const [googleLoading, setGoogleLoading] = useState(false);

  const isRegister = mode === 'register';
  const showLocalPasswordForm = config?.accountsAvailable === true;

  const handleGoogleSignIn = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      const user = await signInWithGoogle();
      onAuthSuccess(user);
      onNavigate('/');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('auth/unauthorized-domain')) {
        setError(
          `Add "${window.location.hostname}" to Firebase Console → Authentication → Settings → Authorized domains to enable Google Sign-In on this domain.`
        );
      } else if (msg.includes('auth/popup-closed-by-user')) {
        setError('Sign-in was canceled before completing.');
      } else {
        setError(msg || 'Google sign-in failed.');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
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
      onAuthSuccess({ ...res.user, provider: 'local' });
      onNavigate('/');
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 503)) {
        setError('Use Continue with Google above to sign in across all devices.');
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
          {isRegister ? 'Create your SeedShelf account' : 'Sign in to SeedShelf'}
        </h1>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Save searches, bookmark open-access archives, and sync your shelf across devices.
        </p>
      </div>

      {error && (
        <div className="p-3 text-xs font-medium text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-lg">
          {error}
        </div>
      )}

      <button
        type="button"
        onClick={() => void handleGoogleSignIn()}
        disabled={googleLoading || loading}
        className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 text-sm font-semibold text-neutral-900 dark:text-white bg-white dark:bg-[#192822] border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-[#1f312a] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
      >
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
          />
          <path
            fill="#FBBC05"
            d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
          />
        </svg>
        <span>{googleLoading ? 'Connecting...' : 'Continue with Google'}</span>
      </button>

      {showLocalPasswordForm && (
        <>
          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-neutral-200 dark:border-neutral-800" />
            <span className="shrink mx-3 text-xs text-neutral-400">or local server account</span>
            <div className="flex-grow border-t border-neutral-200 dark:border-neutral-800" />
          </div>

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
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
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
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <button
              type="submit"
              disabled={loading || googleLoading}
              className="w-full py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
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
        </>
      )}
    </div>
  );
}
