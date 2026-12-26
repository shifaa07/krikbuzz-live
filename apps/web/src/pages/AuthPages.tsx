import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Radio } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/api/client';
import { useAuthStore, type AuthUserDTO } from '@/store/auth.store';
import { StadiumBackdrop } from '@/components/broadcast/StadiumBackdrop';
import { TopNav } from '@/components/layout/TopNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function LoginPage() {
  const setSession = useAuthStore((s) => s.setSession);
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ accessToken: string; user: AuthUserDTO }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        },
        false
      );
      setSession(res.user, res.accessToken);
      navigate(res.user.role === 'ADMIN' ? '/admin' : '/matches/demo');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <StadiumBackdrop>
      <TopNav />
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-md items-center px-4 py-10">
        <div className="broadcast-panel w-full rounded-2xl p-6 sm:p-8">
          <div className="flex flex-col items-center text-center mb-6">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-800 shadow-lg shadow-sky-900/60 mb-3">
              <Radio className="h-6 w-6 text-white" />
            </span>
            <h1 className="font-display text-3xl font-extrabold uppercase tracking-wider text-white">
              Sign In
            </h1>
            <p className="mt-1 text-xs text-slate-300">
              Lock predictions, chat live, and ask grounded AI match questions.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Email
              </label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="fan@krikbuzz.live"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Password
              </label>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-md border border-red-400/40 bg-red-500/15 px-3 py-2 text-xs text-red-200"
              >
                {error}
              </div>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={loading}>
              {loading ? 'Signing in...' : 'Enter Match Centre'}
            </Button>
          </form>

          <p className="mt-5 text-center text-xs text-slate-400">
            New to Krikbuzz Live?{' '}
            <Link to="/register" className="font-semibold text-sky-400 hover:text-sky-300">
              Create fan account
            </Link>
          </p>
        </div>
      </div>
    </StadiumBackdrop>
  );
}

export function RegisterPage() {
  const setSession = useAuthStore((s) => s.setSession);
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ accessToken: string; user: AuthUserDTO }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({ email, username, password }),
        },
        false
      );
      setSession(res.user, res.accessToken);
      navigate('/matches/demo');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <StadiumBackdrop>
      <TopNav />
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-md items-center px-4 py-10">
        <div className="broadcast-panel w-full rounded-2xl p-6 sm:p-8">
          <div className="flex flex-col items-center text-center mb-6">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-green-800 shadow-lg mb-3">
              <Radio className="h-6 w-6 text-white" />
            </span>
            <h1 className="font-display text-3xl font-extrabold uppercase tracking-wider text-white">
              Join Krikbuzz Live
            </h1>
            <p className="mt-1 text-xs text-slate-300">
              Create a free fan account to predict overs and climb the leaderboard.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="reg-username" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Username
              </label>
              <Input
                id="reg-username"
                autoComplete="username"
                required
                minLength={3}
                maxLength={24}
                pattern="^[a-zA-Z0-9_]+$"
                aria-describedby="reg-username-hint"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="virat_fan_18"
              />
              <p id="reg-username-hint" className="mt-1 text-[11px] text-slate-400">
                3–24 characters: letters, numbers, and underscores only.
              </p>
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Email
              </label>
              <Input
                id="reg-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            <div>
              <label htmlFor="reg-password" className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                Password
              </label>
              <Input
                id="reg-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-md border border-red-400/40 bg-red-500/15 px-3 py-2 text-xs text-red-200"
              >
                {error}
              </div>
            )}

            <Button type="submit" size="lg" variant="gold" className="w-full" disabled={loading}>
              {loading ? 'Creating Account...' : 'Create Account'}
            </Button>
          </form>

          <p className="mt-5 text-center text-xs text-slate-400">
            Already registered?{' '}
            <Link to="/login" className="font-semibold text-sky-400 hover:text-sky-300">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </StadiumBackdrop>
  );
}

