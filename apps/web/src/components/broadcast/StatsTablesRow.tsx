import type { BattingStatDTO, BowlingStatDTO, MatchSnapshotDTO } from '@krikbuzz/shared';
import { cn } from '@/lib/utils';

export function StatsTablesRow({ snapshot }: { snapshot: MatchSnapshotDTO }) {
  const { match, innings, activeBatters, activeBowlers } = snapshot;
  const currentInn =
    innings.find((i) => i.inningsNumber === match.currentInningsNumber) ?? innings[innings.length - 1];

  const battingTeamName =
    currentInn?.battingTeamId === match.teamA.id ? match.teamA.name : match.teamB.name;
  const bowlingTeamName =
    currentInn?.bowlingTeamId === match.teamA.id ? match.teamA.name : match.teamB.name;

  return (
    <section
      aria-label="Current Batting and Bowling Statistics"
      className="mx-auto mt-3 grid w-full max-w-5xl grid-cols-1 gap-3 md:grid-cols-2"
    >
      {/* Left: Batting Table (Blue Broadcast Header) */}
      <div className="broadcast-panel overflow-hidden rounded-lg">
        <div
          className="grid grid-cols-[1.9fr_repeat(5,0.58fr)] items-center px-3 py-1.5 font-display text-xs sm:text-sm font-bold uppercase tracking-wider text-sky-100"
          style={{
            background: 'linear-gradient(90deg, rgba(14,74,168,0.88) 0%, rgba(12,34,74,0.85) 100%)',
            borderBottom: '1px solid rgba(56,189,248,0.45)',
          }}
        >
          <span>{battingTeamName} BATTING</span>
          <span className="text-right">R</span>
          <span className="text-right">B</span>
          <span className="text-right">4s</span>
          <span className="text-right">6s</span>
          <span className="text-right">SR</span>
        </div>

        <div className="divide-y divide-slate-600/25">
          {activeBatters.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-slate-400">
              Waiting for first delivery...
            </div>
          ) : (
            activeBatters.map((b: BattingStatDTO) => (
              <div
                key={b.playerId}
                className={cn(
                  'grid grid-cols-[1.9fr_repeat(5,0.58fr)] items-center px-3 py-2 text-xs sm:text-sm transition-colors',
                  b.isStriker && 'bg-sky-500/15'
                )}
              >
                <span className="font-display text-sm sm:text-base font-semibold uppercase tracking-wide text-white truncate pr-2">
                  {b.fullName}
                  {b.isStriker && <span className="ml-1 text-amber-400">*</span>}
                  {b.isOut && <span className="ml-1.5 text-[10px] font-sans font-normal lowercase text-slate-400">out</span>}
                </span>
                <span className="text-right font-display text-sm sm:text-base font-bold text-white tabular-nums-strict">
                  {b.runs}{b.isStriker || b.isNonStriker ? '*' : ''}
                </span>
                <span className="text-right text-slate-200 tabular-nums-strict">{b.balls}</span>
                <span className="text-right text-slate-200 tabular-nums-strict">{b.fours}</span>
                <span className="text-right text-slate-200 tabular-nums-strict">{b.sixes}</span>
                <span className="text-right font-medium text-sky-200 tabular-nums-strict">
                  {b.strikeRate.toFixed(2)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right: Bowling Table (Green Broadcast Header) */}
      <div className="broadcast-panel overflow-hidden rounded-lg">
        <div
          className="grid grid-cols-[1.9fr_repeat(5,0.58fr)] items-center px-3 py-1.5 font-display text-xs sm:text-sm font-bold uppercase tracking-wider text-lime-100"
          style={{
            background: 'linear-gradient(90deg, rgba(35,107,20,0.88) 0%, rgba(16,44,10,0.85) 100%)',
            borderBottom: '1px solid rgba(132,204,22,0.45)',
          }}
        >
          <span>{bowlingTeamName} BOWLING</span>
          <span className="text-right">O</span>
          <span className="text-right">M</span>
          <span className="text-right">R</span>
          <span className="text-right">W</span>
          <span className="text-right">ECON</span>
        </div>

        <div className="divide-y divide-slate-600/25">
          {activeBowlers.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-slate-400">
              Waiting for bowling figures...
            </div>
          ) : (
            activeBowlers.map((bw: BowlingStatDTO) => (
              <div
                key={bw.playerId}
                className={cn(
                  'grid grid-cols-[1.9fr_repeat(5,0.58fr)] items-center px-3 py-2 text-xs sm:text-sm transition-colors',
                  bw.isCurrentBowler && 'bg-lime-500/12'
                )}
              >
                <span className="font-display text-sm sm:text-base font-semibold uppercase tracking-wide text-white truncate pr-2">
                  {bw.fullName}
                  {bw.isCurrentBowler && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-lime-400 align-middle" />}
                </span>
                <span className="text-right text-slate-200 tabular-nums-strict">{bw.oversFormatted}</span>
                <span className="text-right text-slate-200 tabular-nums-strict">{bw.maidens}</span>
                <span className="text-right text-slate-200 tabular-nums-strict">{bw.runsConceded}</span>
                <span className="text-right font-display text-sm sm:text-base font-bold text-amber-300 tabular-nums-strict">
                  {bw.wickets}
                </span>
                <span className="text-right font-medium text-lime-200 tabular-nums-strict">
                  {bw.economy.toFixed(2)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}

