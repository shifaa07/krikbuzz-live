import { MapPin } from 'lucide-react';
import type { TeamDTO } from '@krikbuzz/shared';
import { FlagIcon, TeamCrest } from './StadiumBackdrop';

export function TeamVsRibbon({
  teamA,
  teamB,
  venue,
}: {
  teamA: TeamDTO;
  teamB: TeamDTO;
  venue: string;
}) {
  return (
    <div className="relative mx-auto w-full max-w-5xl">
      <div className="relative grid grid-cols-[1fr_auto_1fr] items-stretch">
        {/* Left Blue Wing (Team A) */}
        <div className="team-wing-blue flex items-center justify-between gap-2 rounded-l-xl px-3 py-2 sm:px-5 sm:py-2.5">
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <FlagIcon code={teamA.flagCode} className="h-5 w-7 sm:h-7 sm:w-11" />
            <TeamCrest code={teamA.code} className="hidden sm:block h-9 w-9 md:h-11 md:w-11" />
          </div>
          <span className="font-display text-xl sm:text-3xl md:text-4xl font-extrabold uppercase tracking-wider text-white truncate pr-2 sm:pr-5">
            {teamA.name}
          </span>
        </div>

        {/* Center Metallic VS Shield */}
        <div className="relative z-20 -mx-2 sm:-mx-4 flex items-center justify-center">
          <div
            className="flex h-full min-w-[54px] sm:min-w-[82px] items-center justify-center border-x border-slate-300/40 px-3 sm:px-5 shadow-2xl"
            style={{
              background: 'linear-gradient(180deg, #1f2937 0%, #090d16 100%)',
              clipPath: 'polygon(12% 0, 88% 0, 100% 100%, 0 100%)',
            }}
          >
            <span className="font-display text-2xl sm:text-4xl font-extrabold italic tracking-wider text-white drop-shadow-[0_2px_10px_rgba(255,255,255,0.28)]">
              VS
            </span>
          </div>
        </div>

        {/* Right Green Wing (Team B) */}
        <div className="team-wing-green flex items-center justify-between gap-2 rounded-r-xl px-3 py-2 sm:px-5 sm:py-2.5">
          <span className="font-display text-xl sm:text-3xl md:text-4xl font-extrabold uppercase tracking-wider text-white truncate pl-2 sm:pl-5">
            {teamB.name}
          </span>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <TeamCrest code={teamB.code} className="hidden sm:block h-9 w-9 md:h-11 md:w-11" />
            <FlagIcon code={teamB.flagCode} className="h-5 w-7 sm:h-7 sm:w-11" />
          </div>
        </div>
      </div>

      {/* Centered Venue Pill */}
      <div className="relative z-20 -mt-2 flex justify-center">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-300/30 bg-[#0b1222]/95 px-3.5 py-0.5 text-[10px] sm:text-xs font-semibold uppercase tracking-[0.14em] text-slate-100 shadow-lg">
          <MapPin className="h-3 w-3 text-sky-400 shrink-0" />
          <span className="truncate max-w-[260px] sm:max-w-none">{venue}</span>
        </div>
      </div>
    </div>
  );
}

