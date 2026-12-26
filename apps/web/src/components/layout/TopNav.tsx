import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Radio,
  Trophy,
  Target,
  MessageSquare,
  Sparkles,
  LogOut,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import { useMatchStore } from '@/store/match.store';
import { apiRequest } from '@/api/client';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { to: '/matches/demo', label: 'Live Centre', icon: Radio, matchPrefix: '/matches/' },
  { to: '/predictions', label: 'Predictions', icon: Target },
  { to: '/leaderboard', label: 'Leaderboard', icon: Trophy },
  { to: '/chat', label: 'Fan Chat', icon: MessageSquare },
  { to: '/ask', label: 'Ask Match', icon: Sparkles },
];

export function TopNav() {
  const user = useAuthStore((s) => s.user);
  const clearSession = useAuthStore((s) => s.clearSession);
  const connectionState = useMatchStore((s) => s.connectionState);
  const lastSeq = useMatchStore((s) => s.lastSeq);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' }, false);
    } catch {
      // ignore
    }
    clearSession();
    navigate('/');
  };

  return (
    <nav
      aria-label="Primary navigation"
      className="sticky top-0 z-30 border-b border-slate-500/20 bg-[#040916]/82 backdrop-blur-md"
    >
      <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-2 px-3 sm:px-5">
        {/* Brand */}
        <Link to="/matches/demo" className="flex items-center gap-2 shrink-0 group">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-sky-500 to-blue-800 shadow shadow-sky-900/60">
            <Radio className="h-4 w-4 text-white" />
          </span>
          <span className="font-display text-xl font-extrabold uppercase tracking-[0.08em] text-white">
            KRIKBUZZ <span className="text-amber-400">LIVE</span>
          </span>
        </Link>

        {/* Desktop Nav Links */}
        <div className="hidden lg:flex items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.to ||
              (item.matchPrefix && (pathname === '/' || pathname.startsWith(item.matchPrefix)));
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider transition',
                  active
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
        </div>

        {/* Right Stream Status + Auth */}
        <div className="flex items-center gap-2">
          <span
            role="status"
            aria-live="polite"
            title={`Live WebSocket stream seq #${lastSeq}`}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider tabular-nums-strict',
              connectionState === 'live'
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-400/40 bg-amber-500/15 text-amber-300'
            )}
          >
            {connectionState === 'live' ? (
              <Wifi className="h-3 w-3" />
            ) : (
              <WifiOff className="h-3 w-3" />
            )}
            <span className="hidden sm:inline">
              {connectionState === 'live' ? `WS LIVE • #${lastSeq}` : connectionState}
            </span>
            <span className="sm:hidden">
              {connectionState === 'live' ? `#${lastSeq}` : connectionState}
            </span>
          </span>

          {user ? (
            <div className="flex items-center gap-1.5">
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-slate-800/80 border border-slate-600/40 px-2.5 py-0.5 text-xs font-semibold text-sky-200">
                <User className="h-3 w-3" />
                {user.username}
              </span>
              <Button variant="ghost" size="icon" onClick={handleLogout} title="Sign out" aria-label="Sign out">
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <Button asChild variant="outline" size="sm" className="px-2.5 sm:px-3">
              <Link to="/login">Login</Link>
            </Button>
          )}
        </div>
      </div>

      {/* Tablet / Mobile Secondary Strip */}
      <div className="flex lg:hidden items-center gap-1 overflow-x-auto border-t border-slate-700/35 px-2 py-1.5 broadcast-scroll">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.to ||
            (item.matchPrefix && (pathname === '/' || pathname.startsWith(item.matchPrefix)));
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider transition',
                active
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35'
                  : 'text-slate-300 border border-transparent hover:bg-white/5'
              )}
            >
              <Icon className="h-3 w-3" />
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
