import type { MatchSnapshotDTO } from '@krikbuzz/shared';

export function StickyMiniScorebar({
  snapshot,
  visible,
}: {
  snapshot: MatchSnapshotDTO;
  visible: boolean;
}) {
  if (!visible) return null;
  const { match, innings } = snapshot;
  const currentInn =
    innings.find((i) => i.inningsNumber === match.currentInningsNumber) ?? innings[innings.length - 1];
  const battingCode = currentInn?.battingTeamCode ?? match.teamA.code;

  return (
    <div className="fixed top-0 left-0 right-0 z-40 border-b border-sky-400/35 bg-[#040a18]/95 backdrop-blur-md shadow-xl transition-transform">
      <div className="mx-auto flex h-11 max-w-6xl items-center justify-between px-3 sm:px-6">
        <div className="flex items-center gap-2.5 font-display text-base sm:text-lg font-bold tracking-wider">
          <span className="inline-flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-white" />
            {match.status === 'LIVE' ? 'LIVE' : match.status}
          </span>
          <span className="text-sky-300">{battingCode}</span>
          <span className="text-white tabular-nums-strict">
            {currentInn ? `${currentInn.runs}/${currentInn.wickets}` : '0/0'}
          </span>
          <span className="text-xs sm:text-sm font-medium text-slate-300 tabular-nums-strict">
            ({currentInn?.oversFormatted ?? '0.0'})
          </span>
        </div>

        <div className="flex items-center gap-3 font-display text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-300">
          <span>
            CRR{' '}
            <strong className="text-amber-400 tabular-nums-strict">
              {(currentInn?.runRate ?? 0).toFixed(2)}
            </strong>
          </span>
          {currentInn?.requiredRunRate !== null && currentInn?.requiredRunRate !== undefined && (
            <span className="hidden sm:inline">
              RRR{' '}
              <strong className="text-sky-300 tabular-nums-strict">
                {currentInn.requiredRunRate.toFixed(2)}
              </strong>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

