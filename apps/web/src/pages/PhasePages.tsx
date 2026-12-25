import { Link } from 'react-router-dom';
import {
  Target,
  MessageSquare,
  Sparkles,
  ArrowLeft,
  Lock,
  ShieldCheck,
  Database,
  Radio,
} from 'lucide-react';
import { StadiumBackdrop } from '@/components/broadcast/StadiumBackdrop';
import { TopNav } from '@/components/layout/TopNav';
import { Button } from '@/components/ui/button';

function PhaseShell({
  icon: Icon,
  badge,
  title,
  subtitle,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  badge: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <StadiumBackdrop>
      <TopNav />
      <main className="mx-auto max-w-4xl px-3 sm:px-5 py-8 pb-20">
        <div className="mb-4">
          <Link
            to="/matches/demo"
            className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-300 hover:text-sky-200 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Live Match Centre
          </Link>
        </div>

        <section className="broadcast-panel rounded-2xl p-6 sm:p-8 space-y-6">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-600/35 pb-5">
            <div className="flex items-start gap-3.5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-sky-400/40 bg-gradient-to-br from-sky-600/40 to-blue-950 shadow-lg">
                <Icon className="h-6 w-6 text-amber-300" />
              </span>
              <div>
                <h1 className="font-display text-3xl sm:text-4xl font-extrabold uppercase tracking-wider text-white">
                  {title}
                </h1>
                <p className="mt-1 max-w-xl text-sm text-slate-300">{subtitle}</p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/15 px-3 py-1 font-display text-xs font-bold uppercase tracking-[0.18em] text-amber-300">
              <Radio className="h-3 w-3" />
              {badge}
            </span>
          </header>

          {children}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-600/30 bg-slate-950/65 px-4 py-3 text-xs text-slate-300">
            <span>
              Interactive actions on this screen are prepared for <strong className="text-white">Phase 4</strong> and connected cleanly to existing backend routes.
            </span>
            <Button asChild size="sm">
              <Link to="/matches/demo">Watch Live Scoreboard</Link>
            </Button>
          </div>
        </section>
      </main>
    </StadiumBackdrop>
  );
}

export function PredictionsPage() {
  return (
    <PhaseShell
      icon={Target}
      badge="Phase 4 Integration"
      title="Over Predictions"
      subtitle="Lock in your pick before each over begins, earn streak bonuses, and compete on the live match leaderboard."
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            label: 'Runs in Next Over',
            detail: 'Pick 0–5, 6–10, 11–15, or 16+ runs before the over opens.',
            accent: 'border-sky-400/35 bg-sky-950/30',
          },
          {
            label: 'Wicket in Over',
            detail: 'Predict whether the fielding side strikes inside the next 6 legal balls.',
            accent: 'border-red-400/35 bg-red-950/25',
          },
          {
            label: 'Boundary Call',
            detail: 'Call no boundary, fours only, sixes only, or both 4 & 6.',
            accent: 'border-emerald-400/35 bg-emerald-950/25',
          },
        ].map((card) => (
          <div key={card.label} className={`rounded-xl border p-4 ${card.accent}`}>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold uppercase tracking-wide text-white">
                {card.label}
              </h2>
              <Lock className="h-4 w-4 text-amber-300/80" />
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">{card.detail}</p>
          </div>
        ))}
      </div>
    </PhaseShell>
  );
}

export function FanChatPage() {
  return (
    <PhaseShell
      icon={MessageSquare}
      badge="Phase 4 Integration"
      title="Live Fan Chat"
      subtitle="Join cricket fans watching India vs Australia in real time with rate limiting and AI-powered moderation."
    >
      <div className="rounded-xl border border-slate-600/35 bg-slate-950/70 p-6 text-center space-y-2">
        <ShieldCheck className="mx-auto h-8 w-8 text-emerald-400" />
        <h2 className="font-display text-2xl font-bold uppercase tracking-wide text-white">
          Broadcast Fan Lounge Ready
        </h2>
        <p className="mx-auto max-w-md text-xs sm:text-sm text-slate-300">
          Real-time chat messages will stream here once Phase 4 connects authentication, rate limiting, and AI moderation controls.
        </p>
      </div>
    </PhaseShell>
  );
}

export function AskMatchPage() {
  return (
    <PhaseShell
      icon={Sparkles}
      badge="Phase 4 Integration"
      title="Ask the Match AI"
      subtitle="Ask questions grounded strictly in persisted live ball-by-ball MongoDB match data with exact sequence citations."
    >
      <div className="rounded-xl border border-sky-400/30 bg-sky-950/25 p-6 text-center space-y-2">
        <Database className="mx-auto h-8 w-8 text-sky-400" />
        <h2 className="font-display text-2xl font-bold uppercase tracking-wide text-white">
          Grounded Match Analyst Shell
        </h2>
        <p className="mx-auto max-w-md text-xs sm:text-sm text-slate-300">
          Query interface and live citations panel will be activated in Phase 4 using the server-side Gemini endpoint (`POST /api/matches/demo/ask`).
        </p>
      </div>
    </PhaseShell>
  );
}

