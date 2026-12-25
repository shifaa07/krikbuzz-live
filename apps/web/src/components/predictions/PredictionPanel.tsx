import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Target, CheckCircle2, XCircle, Clock } from 'lucide-react';
import type {
  OpenPredictionWindowDTO,
  PredictionKind,
  PredictionRecordDTO,
} from '@krikbuzz/shared';
import { apiRequest, ApiClientError } from '@/api/client';
import { useAuthStore } from '@/store/auth.store';
import { useMatchStore } from '@/store/match.store';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function PredictionPanel({
  matchId,
  windowData,
  myPredictions,
}: {
  matchId: string;
  windowData: OpenPredictionWindowDTO | null;
  myPredictions: PredictionRecordDTO[];
}) {
  const user = useAuthStore((s) => s.user);
  const upsertMyPrediction = useMatchStore((s) => s.upsertMyPrediction);
  const showToast = useMatchStore((s) => s.showToast);
  const [submitting, setSubmitting] = useState<string | null>(null);

  const handlePick = async (kind: PredictionKind, choice: string) => {
    if (!windowData || !windowData.isOpen) return;
    setSubmitting(`${kind}:${choice}`);
    try {
      const record = await apiRequest<PredictionRecordDTO>(
        `/api/matches/${matchId}/predictions`,
        {
          method: 'POST',
          body: JSON.stringify({
            inningsNumber: windowData.inningsNumber,
            targetOverNumber: windowData.targetOverNumber,
            kind,
            choice,
          }),
        }
      );
      upsertMyPrediction(record);
      showToast(`Pick saved for Over ${record.overDisplay}: ${choice}`, 'success');
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Could not save prediction';
      showToast(msg, 'error');
    } finally {
      setSubmitting(null);
    }
  };

  const currentWindowPicks = windowData
    ? myPredictions.filter(
        (p) =>
          p.inningsNumber === windowData.inningsNumber &&
          p.targetOverNumber === windowData.targetOverNumber
      )
    : [];

  return (
    <div className="space-y-4">
      {!windowData || !windowData.isOpen ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-slate-500/25 bg-slate-950/60 py-8 text-center">
          <Lock className="h-6 w-6 text-amber-400 mb-2" />
          <p className="font-display text-lg font-bold uppercase tracking-wider text-white">
            Prediction Window Closed
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {windowData?.lockReason ?? 'Waiting for next over window to open while match is live.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3.5 py-2">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-amber-400" />
              <span className="font-display text-base font-bold uppercase tracking-wider text-white">
                Predict Over {windowData.overDisplay}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-2.5 py-0.5 text-xs font-semibold text-amber-300 tabular-nums-strict">
              <Clock className="h-3 w-3" />
              Locks in {windowData.ballsUntilLock} {windowData.ballsUntilLock === 1 ? 'ball' : 'balls'}
            </span>
          </div>

          {!user && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-sky-400/30 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-100">
              <span>Sign in to lock predictions and climb the live leaderboard.</span>
              <Button asChild size="sm">
                <Link to="/login">Sign In</Link>
              </Button>
            </div>
          )}

          {windowData.categories.map((cat) => {
            const activePick = currentWindowPicks.find((p) => p.kind === cat.kind);
            return (
              <div
                key={cat.kind}
                className="rounded-lg border border-slate-500/20 bg-slate-950/65 p-3"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-display text-sm font-bold uppercase tracking-wider text-sky-200">
                    {cat.title}
                  </span>
                  {activePick && (
                    <span className="text-[11px] font-semibold text-emerald-300">
                      Locked pick: {activePick.choice}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {cat.options.map((opt) => {
                    const selected = activePick?.choice === opt.choice;
                    const busy = submitting === `${cat.kind}:${opt.choice}`;
                    return (
                      <button
                        key={opt.choice}
                        type="button"
                        disabled={!user || Boolean(submitting)}
                        onClick={() => void handlePick(cat.kind, opt.choice)}
                        className={cn(
                          'flex flex-col items-center justify-center rounded-md border px-2.5 py-2 text-center transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed',
                          selected
                            ? 'border-amber-400 bg-amber-400/20 text-amber-200 shadow-[0_0_12px_rgba(250,204,21,0.22)]'
                            : 'border-slate-600/40 bg-slate-900/70 text-slate-200 hover:border-sky-400/60 hover:bg-sky-500/10'
                        )}
                      >
                        <span className="font-display text-sm font-bold uppercase tracking-wide">
                          {busy ? '...' : opt.label}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-400">
                          +{opt.points} pts
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Prediction History */}
      {user && myPredictions.length > 0 && (
        <div className="rounded-lg border border-slate-500/20 bg-slate-950/55 p-3">
          <h4 className="font-display text-xs font-bold uppercase tracking-[0.18em] text-slate-300 mb-2">
            My Recent Picks
          </h4>
          <div className="space-y-1.5 max-h-48 overflow-y-auto broadcast-scroll pr-1">
            {myPredictions.slice(0, 12).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded bg-slate-900/65 px-2.5 py-1.5 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {p.status === 'WON' ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  ) : p.status === 'LOST' ? (
                    <XCircle className="h-3.5 w-3.5 text-red-400 shrink-0" />
                  ) : (
                    <Clock className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                  )}
                  <span className="font-semibold text-slate-200 truncate">
                    Ov {p.overDisplay} • {p.kind.replace(/_/g, ' ')} •{' '}
                    <span className="text-sky-300">{p.choice}</span>
                  </span>
                </div>
                <span
                  className={cn(
                    'font-display text-xs font-bold uppercase shrink-0 tabular-nums-strict',
                    p.status === 'WON'
                      ? 'text-emerald-400'
                      : p.status === 'LOST'
                        ? 'text-red-400'
                        : 'text-amber-300'
                  )}
                >
                  {p.status === 'WON' ? `+${p.pointsAwarded} pts` : p.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

