import type { MatchStatus } from '@krikbuzz/shared';
import { cn } from '@/lib/utils';

export function BroadcastTopBanner({
  seriesName,
  status,
  freeHit,
}: {
  seriesName: string;
  status: MatchStatus;
  freeHit?: boolean;
}) {
  const badgeText =
    status === 'LIVE'
      ? 'LIVE'
      : status === 'INNINGS_BREAK'
        ? 'BREAK'
        : status === 'COMPLETED'
          ? 'FINAL'
          : status === 'PAUSED'
            ? 'PAUSED'
            : 'PRE-MATCH';

  return (
    <header className="flex flex-col items-center pt-3 pb-2 sm:pt-4 sm:pb-3 text-center">
      <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3.5">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 font-display text-base sm:text-xl font-extrabold uppercase tracking-wider text-white',
            status === 'LIVE'
              ? 'bg-red-600 animate-live-pulse'
              : status === 'COMPLETED'
                ? 'bg-emerald-700'
                : 'bg-amber-600'
          )}
        >
          <span className="h-2 w-2 rounded-full bg-white" />
          {badgeText}
        </span>

        <h1 className="font-display text-3xl sm:text-5xl font-extrabold uppercase leading-none tracking-[0.06em] text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.85)]">
          CRICKET SCOREBOARD
        </h1>

        {freeHit && status === 'LIVE' && (
          <span className="rounded bg-amber-400 px-2 py-0.5 font-display text-sm font-extrabold uppercase tracking-wider text-slate-950 shadow">
            FREE HIT
          </span>
        )}
      </div>

      <p className="mt-1 font-display text-xs sm:text-sm font-semibold uppercase tracking-[0.34em] text-slate-200/90 drop-shadow">
        {seriesName}
      </p>
    </header>
  );
}

