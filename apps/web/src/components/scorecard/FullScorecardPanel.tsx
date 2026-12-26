import type { FullScorecardDTO } from '@krikbuzz/shared';

export function FullScorecardPanel({ scorecard }: { scorecard: FullScorecardDTO | undefined }) {
  if (!scorecard || scorecard.innings.length === 0) {
    return <p className="py-8 text-center text-xs text-slate-400">Loading full scorecard...</p>;
  }

  return (
    <div className="space-y-5">
      {scorecard.innings.map((inn) => (
        <div
          key={inn.summary.id}
          className="overflow-hidden rounded-lg border border-slate-500/25 bg-slate-950/70"
        >
          <div className="flex items-center justify-between bg-slate-900/90 px-3.5 py-2 border-b border-slate-600/35">
            <span className="font-display text-base font-bold uppercase tracking-wider text-white">
              Innings {inn.summary.inningsNumber} — {inn.summary.battingTeamCode}
            </span>
            <span className="font-display text-lg font-extrabold text-amber-400 tabular-nums-strict">
              {inn.summary.runs}/{inn.summary.wickets}{' '}
              <span className="text-xs font-semibold text-slate-300">
                ({inn.summary.oversFormatted} ov)
              </span>
            </span>
          </div>

          {/* Batting */}
          <div className="overflow-x-auto" aria-label={`Innings ${inn.summary.inningsNumber} batting scorecard`}>
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-700/40 bg-slate-900/50 text-left font-display text-xs uppercase tracking-wider text-sky-200">
                  <th scope="col" className="px-3 py-1.5">Batter</th>
                  <th scope="col" className="px-2 py-1.5 text-right">R</th>
                  <th scope="col" className="px-2 py-1.5 text-right">B</th>
                  <th scope="col" className="px-2 py-1.5 text-right">4s</th>
                  <th scope="col" className="px-2 py-1.5 text-right">6s</th>
                  <th scope="col" className="px-3 py-1.5 text-right">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {inn.batting.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-xs text-slate-400">
                      No batting entries recorded yet.
                    </td>
                  </tr>
                ) : (
                  inn.batting.map((b) => (
                    <tr key={b.playerId}>
                      <td className="px-3 py-1.5">
                        <div className="font-semibold text-white">
                          {b.fullName}
                          {b.isStriker && <span className="text-amber-400 ml-1">*</span>}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {b.isOut ? b.dismissalText : 'not out'}
                        </div>
                      </td>
                      <td className="px-2 py-1.5 text-right font-bold text-white tabular-nums-strict">
                        {b.runs}
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums-strict">
                        {b.balls}
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums-strict">
                        {b.fours}
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums-strict">
                        {b.sixes}
                      </td>
                      <td className="px-3 py-1.5 text-right text-sky-200 tabular-nums-strict">
                        {b.strikeRate.toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="border-t border-slate-700/40 bg-slate-900/40 px-3 py-1.5 text-[11px] text-slate-300">
            Extras: <strong className="text-white">{inn.summary.extrasTotal}</strong> (wd{' '}
            {inn.summary.wides}, nb {inn.summary.noBalls}, b {inn.summary.byes}, lb{' '}
            {inn.summary.legByes})
          </div>

          {/* Bowling */}
          <div className="overflow-x-auto border-t border-slate-600/35" aria-label={`Innings ${inn.summary.inningsNumber} bowling scorecard`}>
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-700/40 bg-slate-900/50 text-left font-display text-xs uppercase tracking-wider text-lime-200">
                  <th scope="col" className="px-3 py-1.5">Bowler</th>
                  <th scope="col" className="px-2 py-1.5 text-right">O</th>
                  <th scope="col" className="px-2 py-1.5 text-right">M</th>
                  <th scope="col" className="px-2 py-1.5 text-right">R</th>
                  <th scope="col" className="px-2 py-1.5 text-right">W</th>
                  <th scope="col" className="px-3 py-1.5 text-right">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {inn.bowling.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-xs text-slate-400">
                      No bowling figures recorded yet.
                    </td>
                  </tr>
                ) : (
                  inn.bowling.map((bw) => (
                    <tr key={bw.playerId}>
                      <td className="px-3 py-1.5 font-semibold text-white">{bw.fullName}</td>
                      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums-strict">
                        {bw.oversFormatted}
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums-strict">
                        {bw.maidens}
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-300 tabular-nums-strict">
                        {bw.runsConceded}
                      </td>
                      <td className="px-2 py-1.5 text-right font-bold text-amber-300 tabular-nums-strict">
                        {bw.wickets}
                      </td>
                      <td className="px-3 py-1.5 text-right text-lime-200 tabular-nums-strict">
                        {bw.economy.toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {inn.fallOfWickets.length > 0 && (
            <div className="border-t border-slate-700/40 bg-slate-950/60 px-3 py-2 text-[11px] text-slate-300">
              <span className="font-semibold uppercase tracking-wider text-slate-400 mr-2">
                Fall of Wickets:
              </span>
              {inn.fallOfWickets
                .map((f) => `${f.wicketNumber}-${f.scoreAtFall} (${f.dismissedPlayerName}, ${f.oversAtFall})`)
                .join(' • ')}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

