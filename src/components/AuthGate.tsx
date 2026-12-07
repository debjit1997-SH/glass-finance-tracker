import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, LockKeyhole } from 'lucide-react';
import { AmbientBackdrop } from './layout/AmbientBackdrop';
import { useAmbientArtwork } from './layout/useAmbientArtwork';
import { ThemeToggle } from './layout/ThemeToggle';

export function AuthGate({ children }: { children: (signOut: () => Promise<void>) => ReactNode }) {
  const [ready, setReady] = useState(false),
    [checking, setChecking] = useState(true),
    [password, setPassword] = useState(''),
    [error, setError] = useState('');
  const ambientStyle = useAmbientArtwork('overview');

  useEffect(() => {
    fetch('/api/auth', { cache: 'no-store' })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        setReady(data.authenticated === true);
      })
      .catch((e) => setError(e.message || 'Could not check your session.'))
      .finally(() => setChecking(false));
  }, []);
  const signOut = async () => {
    setError('');
    try {
      const response = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
      });
      if (!response.ok) throw new Error('Sign-out failed');
      setReady(false);
      setPassword('');
    } catch {
      setError('Sign-out failed. Please try again.');
    }
  };

  if (ready)
    return (
      <>
        {children(signOut)}
        {error && (
          <p
            role="alert"
            className="fixed bottom-3 right-3 z-40 glass-panel p-3 rounded-xl"
          >
            {error}
          </p>
        )}
      </>
    );
  return (
    <main className="app-shell sign-in-shell grid min-h-svh place-items-center" style={ambientStyle}>
      <AmbientBackdrop activeArtwork="overview" />
      <div className="glass-panel relative z-10 w-full max-w-sm space-y-6 rounded-3xl p-6 sm:p-8">
        <div className="flex items-center justify-between">
          <div className="grid size-10 place-items-center rounded-xl bg-[#1ED760]/10 text-[color:var(--accent)]">
            <LockKeyhole className="size-5" aria-hidden="true" />
          </div>
          <ThemeToggle />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Sign in to AuraFinance</h1>
        <form
          className="space-y-4"
          aria-busy={checking}
          onSubmit={async (e) => {
            e.preventDefault();
            setChecking(true);
            setError('');
            try {
              const r = await fetch('/api/auth', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password }),
              });
              const data = await r.json();
              if (!r.ok) throw new Error(data.error);
              setReady(true);
              setPassword('');
            } catch (e: any) {
              setError(e.message);
            } finally {
              setChecking(false);
            }
          }}
        >
          <label className="block text-sm font-medium text-[color:var(--muted)]">
            Password
            <input
              autoComplete="current-password"
              aria-describedby={error ? 'sign-in-error' : undefined}
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="glass-input w-full mt-2"
            />
          </label>
          {error && (
            <p id="sign-in-error" role="alert" className="text-sm text-rose-300">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={checking}
            className="glass-btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm"
          >
            {checking ? 'Checking…' : 'Sign in'}
            <ArrowRight className="size-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </main>
  );
}
