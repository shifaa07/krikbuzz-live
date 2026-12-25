import { Sparkles, Radio } from 'lucide-react';
import type { BallEventDTO } from '@krikbuzz/shared';
import { cn } from '@/lib/utils';

function outcomeColor(kind: BallEventDTO['badgeKind']) {
  switch (kind) {
    case 'wicket':
      return 'bg-red-600 text-white border-red-300/60';
    case 'four':
      return 'bg-sky-600 text-white border-sky-300/60';
    case 'six':
      return 'bg-emerald-600 text-amber-200 border-amber-300/70';
    case 'extra':
      return 'bg-amber-500/20 text-amber-300 border-amber-400/60';
    default:
      return 'bg-slate-800 text-slate-200 border-slate-500/40';
  }
}

export function CommentaryFeed({ items }: { items: BallEventDTO[] }) {
  return (
    <div className="space-y-2.5 max-h-[520px] overflow-y-auto broadcast-scroll pr-1">
      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-slate-400">
          <Radio className="h-7 w-7 mb-2 opacity-60" />
          <p className="text-sm">Waiting for live ball-by-ball commentary...</p>
        </div>
      ) : (
        items.map((ball) => (
          <article
            key={ball.id}
            className="flex items-start gap-3 rounded-lg border border-slate-500/20 bg-slate-950/65 p-3 transition-colors hover:border-sky-400/35"
          >
            <div className="flex flex-col items-center gap-1 shrink-0 w-12">
              <span
                className={cn(
                  'inline-flex h-8 min-w-8 items-center justify-center rounded-full border px-1.5 font-display text-sm font-extrabold tabular-nums-strict',
                  outcomeColor(ball.badgeKind)
                )}
              >
                {ball.badgeLabel}
              </span>
              <span className="font-display text-[11px] font-semibold text-slate-400 tabular-nums-strict">
                {ball.overLabel}
              </span>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-display text-sm font-bold uppercase tracking-wide text-slate-100">
                  {ball.bowlerName} <span className="text-slate-400 font-normal">to</span>{' '}
                  {ball.batterName}
                </span>

                <div className="flex items-center gap-2">
                  <span className="font-display text-xs font-semibold text-amber-300 tabular-nums-strict">
                    {ball.scoreAfter}/{ball.wicketsAfter}
                  </span>
                  {ball.commentary?.source === 'GEMINI' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 border border-sky-400/40 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                      <Sparkles className="h-2.5 w-2.5" />
                      AI
                    </span>
                  )}
                </div>
              </div>

              <p className="mt-1 text-xs sm:text-sm leading-relaxed text-slate-200">
                {ball.commentary?.text ??
                  `Generating broadcast commentary for ball #${ball.seq}...`}
              </p>
            </div>
          </article>
        ))
      )}
    </div>
  );
}

