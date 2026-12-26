import { Trophy, Flame } from 'lucide-react';
import type { LeaderboardEntryDTO } from '@krikbuzz/shared';
import { cn } from '@/lib/utils';

export function LeaderboardPanel({ entries }: { entries: LeaderboardEntryDTO[] }) {
  return (
    <div
      role="table"
      aria-label="Match prediction leaderboard"
      className="overflow-hidden rounded-xl border border-slate-500/25 bg-slate-950/70"
    >
      <div role="rowgroup">
        <div
          role="row"
          className="grid grid-cols-[0.45fr_1.5fr_0.65fr_0.75fr_0.65fr_0.6fr] items-center border-b border-slate-600/35 bg-slate-900/90 px-3 sm:px-4 py-2.5 font-display text-xs sm:text-sm font-bold uppercase tracking-wider text-amber-300"
        >
          <span role="columnheader">Rank</span>
          <span role="columnheader">Fan</span>
          <span role="columnheader" className="text-right">Pts</span>
          <span role="columnheader" className="text-right">Exact</span>
          <span role="columnheader" className="text-right">Acc</span>
          <span role="columnheader" className="text-right">Streak</span>
        </div>
      </div>

      {entries.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center text-slate-400 px-4">
          <Trophy className="h-8 w-8 mb-2.5 opacity-60 text-amber-300" />
          <p className="font-display text-lg font-bold uppercase tracking-wide text-slate-200">
            No Settled Predictions Yet
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Submit an over prediction before it locks — rankings appear live once an over completes.
          </p>
        </div>
      ) : (
        <div role="rowgroup" className="divide-y divide-slate-700/30">
          {entries.map((entry) => (
            <div
              key={entry.userId}
              role="row"
              className={cn(
                'grid grid-cols-[0.45fr_1.5fr_0.65fr_0.75fr_0.65fr_0.6fr] items-center px-3 sm:px-4 py-2.5 text-xs sm:text-sm transition-colors hover:bg-white/[0.03]',
                entry.rank === 1 && 'bg-amber-400/10'
              )}
            >
              <span
                role="cell"
                className={cn(
                  'font-display text-base sm:text-lg font-extrabold tabular-nums-strict',
                  entry.rank === 1
                    ? 'text-amber-400'
                    : entry.rank === 2
                      ? 'text-slate-200'
                      : entry.rank === 3
                        ? 'text-orange-300'
                        : 'text-slate-400'
                )}
              >
                #{entry.rank}
              </span>
              <span role="cell" className="font-semibold text-white truncate pr-2">{entry.username}</span>
              <span role="cell" className="text-right font-display text-base sm:text-lg font-extrabold text-amber-300 tabular-nums-strict">
                {entry.totalPoints}
              </span>
              <span role="cell" className="text-right text-slate-200 tabular-nums-strict">
                {entry.correctCount}/{entry.totalPredictions}
              </span>
              <span role="cell" className="text-right text-sky-200 tabular-nums-strict">
                {entry.accuracy}%
              </span>
              <span role="cell" className="flex items-center justify-end gap-0.5 text-emerald-300 tabular-nums-strict">
                {entry.currentStreak > 0 && <Flame className="h-3.5 w-3.5 text-amber-400" />}
                {entry.currentStreak}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
