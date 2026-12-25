import { Calendar, Clock, MapPin } from 'lucide-react';
import type { BallEventDTO, MatchSnapshotDTO } from '@krikbuzz/shared';
import { cn, formatMatchDate, formatMatchTime } from '@/lib/utils';

function getBallChipStyle(kind: BallEventDTO['badgeKind']): string {
  switch (kind) {
    case 'wicket':
      return 'bg-red-600 text-white border-red-300/70 shadow-[0_0_12px_rgba(220,38,38,0.55)]';
    case 'four':
      return 'bg-sky-600 text-white border-sky-300/70 shadow-[0_0_10px_rgba(56,189,248,0.45)]';
    case 'six':
      return 'bg-emerald-600 text-amber-200 border-amber-300/80 shadow-[0_0_12px_rgba(250,204,21,0.45)]';
    case 'extra':
      return 'bg-amber-500/20 text-amber-300 border-amber-400/70';
    case 'dot':
      return 'bg-slate-900 text-slate-200 border-slate-400/50';
    default:
      return 'bg-slate-700/85 text-white border-slate-300/45';
  }
}

export function BottomTickerStrip({ snapshot }: { snapshot: MatchSnapshotDTO }) {
  const { recentBalls, partnership, match } = snapshot;
  const visibleBalls = recentBalls.slice(-8);

  return (
    <section
      aria-label="Recent Balls, Partnership, and Match Info"
      className="broadcast-panel mx-auto mt-3 grid w-full max-w-5xl grid-cols-1 divide-y divide-slate-500/25 overflow-hidden rounded-xl md:grid-cols-[1.25fr_1fr_1.05fr] md:divide-x md:divide-y-0"
    >
      {/* RECENT BALLS */}
      <div className="flex flex-col items-center justify-center px-4 py-3">
        <span className="font-display text-xs font-bold uppercase tracking-[0.22em] text-sky-200">
          RECENT BALLS
        </span>
        <div className="broadcast-scroll mt-2 flex w-full items-center justify-center gap-1.5 overflow-x-auto pb-0.5">
          {visibleBalls.length === 0 ? (
            <span className="text-xs text-slate-400">No deliveries yet</span>
          ) : (
            visibleBalls.map((ball) => (
              <span
                key={ball.id}
                title={`Over ${ball.overLabel}: ${ball.batterName} — ${ball.totalRuns} run(s)`}
                className={cn(
                  'animate-ball-in inline-flex h-7 min-w-7 sm:h-8 sm:min-w-8 shrink-0 items-center justify-center rounded-full border px-1.5 font-display text-xs sm:text-sm font-extrabold tabular-nums-strict',
                  getBallChipStyle(ball.badgeKind)
                )}
              >
                {ball.badgeLabel}
              </span>
            ))
          )}
        </div>
      </div>

      {/* PARTNERSHIP */}
      <div className="flex flex-col items-center justify-center px-4 py-3 text-center">
        <span className="font-display text-xs font-bold uppercase tracking-[0.22em] text-sky-200">
          PARTNERSHIP
        </span>
        {partnership ? (
          <>
            <p className="mt-1 font-display text-xs sm:text-sm font-semibold uppercase tracking-wide text-slate-100 truncate max-w-full">
              {partnership.batter1Name} &amp; {partnership.batter2Name}
            </p>
            <p className="font-display text-base sm:text-lg font-extrabold uppercase tracking-wide text-amber-400 tabular-nums-strict">
              {partnership.runs} RUNS{' '}
              <span className="font-semibold text-slate-200">
                ({partnership.balls} {partnership.balls === 1 ? 'BALL' : 'BALLS'})
              </span>
            </p>
          </>
        ) : (
          <p className="mt-1 text-xs text-slate-400">—</p>
        )}
      </div>

      {/* MATCH INFO */}
      <div className="flex flex-col items-center justify-center px-4 py-3">
        <span className="font-display text-xs font-bold uppercase tracking-[0.22em] text-sky-200">
          MATCH INFO
        </span>
        <div className="mt-1.5 flex flex-col gap-1 text-[11px] sm:text-xs font-medium text-slate-200">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3 w-3 text-sky-400" />
              {formatMatchDate(match.scheduledAt)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 text-sky-400" />
              {formatMatchTime(match.scheduledAt)}
            </span>
          </div>
          <span className="inline-flex items-center justify-center gap-1 text-center text-slate-300">
            <MapPin className="h-3 w-3 text-sky-400 shrink-0" />
            <span className="truncate max-w-[260px]">{match.venue}</span>
          </span>
        </div>
      </div>
    </section>
  );
}

