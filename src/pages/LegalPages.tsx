import { useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import type { SiteConfig } from '../types';

interface LegalProps {
  config: SiteConfig | null;
  onNavigate: (path: string) => void;
}

function ContactLine({ config, onNavigate }: LegalProps) {
  if (config?.contactEmail) {
    return (
      <a href={`mailto:${config.contactEmail}`} className="text-teal-700 dark:text-teal-400 underline underline-offset-4">
        {config.contactEmail}
      </a>
    );
  }
  return (
    <span>
      the site administrator via the{' '}
      <a
        href="/takedown"
        onClick={(e) => {
          e.preventDefault();
          onNavigate('/takedown');
        }}
        className="text-teal-700 dark:text-teal-400 underline underline-offset-4"
      >
        takedown form
      </a>
    </span>
  );
}

export function TermsPage({ config, onNavigate }: LegalProps) {
  return (
    <article className="max-w-3xl mx-auto p-6 sm:p-8 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-5 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-neutral-950 dark:text-white">Terms of use</h1>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">Last updated 2026-12-21</p>
      </div>

      <section className="space-y-1.5">
        <h2 className="text-base font-semibold text-neutral-950 dark:text-white">1. What SeedShelf is</h2>
        <p>
          SeedShelf provides a torrent metadata index and direct file sharing (public listings and private unlisted links). Direct shared files may expire automatically and are subject to size limits and moderation.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-base font-semibold text-neutral-950 dark:text-white">2. Your account</h2>
        <p>
          Keep your password secret. You are responsible for uploads and shares created from your account.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-base font-semibold text-neutral-950 dark:text-white">3. Acceptable content</h2>
        <p>
          Only share content you own, have permission to distribute, is public domain, or is open-licensed. Malware, CSAM, doxxing, copyright infringement, and illegal material are strictly prohibited.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-base font-semibold text-neutral-950 dark:text-white">4. Moderation</h2>
        <p>
          Uploads may require moderator approval before appearing publicly. Reported or infringing items may be hidden or removed without notice.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-base font-semibold text-neutral-950 dark:text-white">5. Copyright complaints</h2>
        <p>
          Rightsholders may submit notices through the{' '}
          <a
            href="/takedown"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/takedown');
            }}
            className="text-teal-700 dark:text-teal-400 underline underline-offset-4"
          >
            copyright takedown page
          </a>
          .
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-base font-semibold text-neutral-950 dark:text-white">6. Warranty disclaimer</h2>
        <p>
          Scan downloaded files before opening them. This service is provided &ldquo;as is&rdquo; without warranties of any kind.
        </p>
      </section>

      <section className="space-y-1.5">
        <h2 className="text-base font-semibold text-neutral-950 dark:text-white">7. Contact</h2>
        <p>
          Questions: <ContactLine config={config} onNavigate={onNavigate} />.
        </p>
      </section>

      {config?.legalJurisdiction && (
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-neutral-950 dark:text-white">8. Governing law</h2>
          <p>These terms are governed by the laws of {config.legalJurisdiction}.</p>
        </section>
      )}
    </article>
  );
}

export function PrivacyPage({ config, onNavigate }: LegalProps) {
  return (
    <article className="max-w-3xl mx-auto p-6 sm:p-8 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-4 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-neutral-950 dark:text-white">Privacy policy</h1>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">Last updated 2026-12-21</p>
      </div>
      <p>
        SeedShelf stores account credentials (salted <code className="text-xs">scrypt</code> hashes), session tokens, optional per-account search and download history, torrent metadata, and direct shared files (including expiry timestamps and optional recipient notes).
      </p>
      <p>
        Private file links are excluded from search results and sitemaps and served with <code className="text-xs">X-Robots-Tag: noindex, nofollow</code>. You may clear your search or download history or delete your account at any time from your account settings.
      </p>
      <p>
        Contact: <ContactLine config={config} onNavigate={onNavigate} />.
      </p>
    </article>
  );
}

export function TakedownPage() {
  const [reference, setReference] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [statement, setStatement] = useState('');
  const [goodFaith, setGoodFaith] = useState(false);
  const [accurate, setAccurate] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await apiRequest('/api/takedown', {
        method: 'POST',
        body: JSON.stringify({ reference, name, email, statement, goodFaith, accurate }),
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit notice.');
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="max-w-xl mx-auto p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
        <h1 className="text-xl font-bold text-neutral-950 dark:text-white">Notice received</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Thank you. Any matching torrent or direct file reference has been hidden immediately pending moderator review.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-neutral-950 dark:text-white">
          Copyright takedown request
        </h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Provide the link, 40-character info hash, or 64-character SHA-256 checksum. Matching items are hidden immediately for review.
        </p>
      </div>

      {error && (
        <div className="p-3 text-xs text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-lg">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="p-6 bg-white dark:bg-[#141f1b] border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-4"
      >
        <div className="space-y-1">
          <label htmlFor="td-ref" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            Link, info hash, or SHA-256
          </label>
          <input
            id="td-ref"
            type="text"
            required
            maxLength={300}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="/t/12, /f/5, or SHA-1 / SHA-256 hash"
            className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="td-name" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Your name
            </label>
            <input
              id="td-name"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="td-email" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Your email
            </label>
            <input
              id="td-email"
              type="email"
              required
              maxLength={200}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="td-stmt" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            Statement of claim
          </label>
          <textarea
            id="td-stmt"
            rows={5}
            required
            maxLength={3000}
            value={statement}
            onChange={(e) => setStatement(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-[#111b18] border border-neutral-200 dark:border-neutral-700 rounded-lg"
          />
        </div>

        <label className="flex items-start gap-2.5 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
          <input
            type="checkbox"
            checked={goodFaith}
            onChange={(e) => setGoodFaith(e.target.checked)}
            className="mt-0.5 rounded border-neutral-300 text-teal-700"
          />
          <span>I have a good-faith belief that the disputed use is not authorized by the copyright owner, its agent, or the law.</span>
        </label>

        <label className="flex items-start gap-2.5 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
          <input
            type="checkbox"
            checked={accurate}
            onChange={(e) => setAccurate(e.target.checked)}
            className="mt-0.5 rounded border-neutral-300 text-teal-700"
          />
          <span>The information in this notice is accurate and I am authorized to act on behalf of the owner.</span>
        </label>

        <button
          type="submit"
          disabled={loading}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer disabled:opacity-50"
        >
          {loading ? 'Submitting...' : 'Submit takedown notice'}
        </button>
      </form>
    </div>
  );
}
