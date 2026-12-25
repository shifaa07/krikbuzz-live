import type { InningsSummaryDTO, MatchSnapshotDTO } from '@krikbuzz/shared';
import { cn } from '@/lib/utils';
import { TeamCrest } from './StadiumBackdrop';

function findTeamInnings(innings: InningsSummaryDTO[], teamId: string): InningsSummaryDTO | undefined {
  return innings.find((i) => i.battingTeamId === teamId);
}

export function ScoreboardHero({
  snapshot,
  flashEvent,
}: {
  snapshot: MatchSnapshotDTO;
  flashEvent: { kind: 'four' | 'six' | 'wicket'; seq: number } | null;
}) {
  const { match, innings } = snapshot;
  const innA = findTeamInnings(innings, match.teamA.id);
  const innB = findTeamInnings(innings, match.teamB.id);

  const activeInn =
    innings.find((i) => i.inningsNumber === match.currentInningsNumber) ?? innings[innings.length - 1];

  const isTeamABatting = activeInn?.battingTeamId === match.teamA.id;
  const isTeamBBatting = activeInn?.battingTeamId === match.teamB.id;

  const statusLine = match.resultText
    ? match.resultText
    : activeInn?.target !== null && activeInn?.target !== undefined
      ? `NEED ${activeInn.runsNeeded ?? 0} OFF ${activeInn.ballsRemaining ?? 0} BALLS`
      : match.tossSummary;

  const flashBanner =
    flashEvent && match.lastSeq - flashEvent.seq <= 1
      ? flashEvent.kind === 'wicket'
        ? { label: 'WICKET!', cls: 'bg-red-600 text-white shadow-red-600/50' }
        : flashEvent.kind === 'six'
          ? { label: 'SIX!', cls: 'bg-amber-400 text-slate-950 shadow-amber-400/50' }
          : { label: 'FOUR!', cls: 'bg-sky-500 text-white shadow-sky-500/50' }
      : null;

  return (
    <section
      aria-label="Live Match Scoreboard"
      className="relative mx-auto mt-2 w-full max-w-5xl"
    >
      {/* Flash callout overlay badge on 4 / 6 / W */}
      {flashBanner && (
        <div
          key={flashEvent!.seq}
          aria-live="polite"
          className="pointer-events-none absolute -top-3 left-1/2 z-30 -translate-x-1/2 animate-event-pop"
        >
          <span
            className={cn(
              'rounded-full px-4 py-0.5 font-display text-lg font-extrabold tracking-[0.18em] shadow-xl',
              flashBanner.cls
            )}
          >
            {flashBanner.label}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[1.25fr_0.95fr_1.25fr] md:gap-0 items-stretch">
        {/* Mobile 2-up team score cards, desktop left/right */}
        <div className="grid grid-cols-2 gap-2 md:contents">
          {/* LEFT — Team A Blue Score Panel */}
          <div className="score-panel-blue relative overflow-hidden rounded-xl md:rounded-r-none md:rounded-l-2xl px-4 py-4 sm:px-7 sm:py-6 flex flex-col items-center justify-center text-center order-1">
            <TeamCrest
              code={match.teamA.code}
              className="pointer-events-none absolute -left-8 top-1/2 h-32 w-32 sm:h-40 sm:w-40 -translate-y-1/2 opacity-[0.12]"
            />
            <span className="relative font-display text-sm sm:text-xl font-bold uppercase tracking-[0.18em] text-sky-200/95">
              {match.teamA.name}
            </span>

            {innA ? (
              <>
                <div
                  key={`${innA.runs}-${innA.wickets}`}
                  className="relative mt-1 font-display text-5xl sm:text-7xl md:text-[84px] font-extrabold leading-[0.9] tracking-tight text-white tabular-nums-strict drop-shadow-[0_6px_18px_rgba(0,0,0,0.65)]"
                >
                  {innA.runs}/{innA.wickets}
                </div>
                <div className="relative mt-2 sm:mt-3 flex items-baseline gap-2 font-display text-sm sm:text-xl font-bold uppercase tracking-widest">
                  <span className="text-sky-300">OVERS</span>
                  <span className="text-white tabular-nums-strict">{innA.oversFormatted}</span>
                  {isTeamABatting && (
                    <span className="ml-1 inline-block h-2 w-2 rounded-full bg-sky-300 shadow-[0_0_8px_#38bdf8]" />
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="relative mt-2 font-display text-3xl sm:text-5xl font-extrabold uppercase tracking-wide text-white/95 leading-none">
                  YET TO BAT
                </div>
                <div className="relative mt-2.5 flex items-baseline gap-2 font-display text-sm sm:text-lg font-bold uppercase tracking-widest">
                  <span className="text-sky-300">OVERS</span>
                  <span className="text-white tabular-nums-strict">{match.oversLimit}.0</span>
                </div>
              </>
            )}
          </div>

          {/* RIGHT — Team B Green Score Panel */}
          <div className="score-panel-green relative overflow-hidden rounded-xl md:rounded-l-none md:rounded-r-2xl px-4 py-4 sm:px-7 sm:py-6 flex flex-col items-center justify-center text-center order-2 md:order-3">
            <TeamCrest
              code={match.teamB.code}
              className="pointer-events-none absolute -right-8 top-1/2 h-32 w-32 sm:h-40 sm:w-40 -translate-y-1/2 opacity-[0.12]"
            />
            <span className="relative font-display text-sm sm:text-xl font-bold uppercase tracking-[0.18em] text-lime-200/95">
              {match.teamB.name}
            </span>

            {innB ? (
              <>
                <div
                  key={`${innB.runs}-${innB.wickets}`}
                  className="relative mt-1 font-display text-5xl sm:text-7xl md:text-[84px] font-extrabold leading-[0.9] tracking-tight text-white tabular-nums-strict drop-shadow-[0_6px_18px_rgba(0,0,0,0.65)]"
                >
                  {innB.runs}/{innB.wickets}
                </div>
                <div className="relative mt-2 sm:mt-3 flex items-baseline gap-2 font-display text-sm sm:text-xl font-bold uppercase tracking-widest">
                  <span className="text-lime-300">OVERS</span>
                  <span className="text-white tabular-nums-strict">{innB.oversFormatted}</span>
                  {isTeamBBatting && (
                    <span className="ml-1 inline-block h-2 w-2 rounded-full bg-lime-300 shadow-[0_0_8px_#84cc16]" />
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="relative mt-2 font-display text-3xl sm:text-5xl md:text-[52px] font-extrabold uppercase tracking-wide text-white leading-tight drop-shadow-[0_4px_14px_rgba(0,0,0,0.65)]">
                  YET TO BAT
                </div>
                <div className="relative mt-2.5 flex items-baseline gap-2 font-display text-sm sm:text-xl font-bold uppercase tracking-widest">
                  <span className="text-lime-300">OVERS</span>
                  <span className="text-white tabular-nums-strict">{match.oversLimit}.0</span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* CENTER — Metallic Live Status & Run Rate Hub */}
        <div className="center-hub-panel relative z-10 flex flex-col items-center justify-center rounded-xl md:rounded-none md:-my-1 px-4 py-3 sm:py-4 text-center order-3 md:order-2">
          <span
            className={cn(
              'rounded px-3.5 py-0.5 font-display text-base sm:text-lg font-extrabold uppercase tracking-[0.18em] text-white shadow-md',
              match.status === 'LIVE'
                ? 'bg-red-600'
                : match.status === 'COMPLETED'
                  ? 'bg-emerald-600'
                  : 'bg-amber-600'
            )}
          >
            {match.status === 'INNINGS_BREAK' ? 'INNINGS BREAK' : match.status}
          </span>

          <p className="mt-2 font-display text-xs sm:text-sm font-semibold uppercase tracking-[0.14em] text-slate-100">
            {statusLine}
          </p>

          <div className="my-2 h-px w-4/5 bg-gradient-to-r from-transparent via-slate-400/45 to-transparent" />

          <div className="flex items-center justify-center gap-5">
            <div className="flex flex-col items-center">
              <span className="font-display text-[11px] sm:text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">
                CURRENT RUN RATE
              </span>
              <span className="font-display text-4xl sm:text-5xl font-extrabold leading-none text-amber-400 tabular-nums-strict drop-shadow-[0_2px_12px_rgba(250,204,21,0.35)]">
                {(activeInn?.runRate ?? 0).toFixed(2)}
              </span>
            </div>

            {activeInn?.requiredRunRate !== null && activeInn?.requiredRunRate !== undefined && (
              <>
                <div className="h-10 w-px bg-slate-500/35" />
                <div className="flex flex-col items-center">
                  <span className="font-display text-[11px] sm:text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">
                    REQ RR
                  </span>
                  <span className="font-display text-4xl sm:text-5xl font-extrabold leading-none text-sky-300 tabular-nums-strict">
                    {activeInn.requiredRunRate.toFixed(2)}
                  </span>
                </div>
              </>
            )}
          </div>

          {activeInn?.target !== null && activeInn?.target !== undefined && (
            <span className="mt-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-amber-200 tabular-nums-strict">
              TARGET {activeInn.target}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

