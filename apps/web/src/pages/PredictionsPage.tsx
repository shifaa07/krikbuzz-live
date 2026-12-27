import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Target,
  Lock,
  Clock,
  CheckCircle2,
  XCircle,
  Trophy,
  AlertCircle,
  ArrowLeft,
} from 'lucide-react';
import type {
  MatchSnapshotDTO,
  OpenPredictionWindowDTO,
  PredictionRecordDTO,
} from '@krikbuzz/shared';
import { apiRequest, ApiClientError } from '@/api/client';
import { connectRawMatchWs } from '@/socket/live-ws';
import { useAuthStore } from '@/store/auth.store';
import { useMatchStore } from '@/store/match.store';
import { StadiumBackdrop } from '@/components/broadcast/StadiumBackdrop';
import { TopNav } from '@/components/layout/TopNav';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const BUCKETS = [
  { choice: '0-5', label: '0–5', desc: 'Tight over (dot balls & singles)' },
  { choice: '6-10', label: '6–10', desc: 'Steady run rate (a boundary + singles)' },
  { choice: '11+', label: '11+', desc: 'Big over (multiple boundaries or six)' },
] as const;

export function PredictionsPage() {
  const matchId = 'demo';
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const connectionState = useMatchStore((s) => s.connectionState);

  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ text: string; tone: 'ok' | 'err' | 'info' } | null>(null);

  const snapQuery = useQuery({
    queryKey: ['match-snapshot', matchId],
    queryFn: () => apiRequest<MatchSnapshotDTO>(`/api/matches/${matchId}`),
    refetchInterval: connectionState === 'live' ? false : 3500,
  });

  const lastSeqRef = useRef(0);
  lastSeqRef.current = snapQuery.data?.match.lastSeq ?? 0;

  const activeQuery = useQuery({
    queryKey: ['predictions-active', matchId, user?.id],
    queryFn: () =>
      apiRequest<{ window: OpenPredictionWindowDTO | null; myPredictions: PredictionRecordDTO[] }>(
        `/api/matches/${matchId}/predictions/active`
      ),
    refetchInterval: connectionState === 'live' ? false : 3500,
  });

  // Live updates from raw WebSocket: over lock, settlement, points awarded, new ball
  useEffect(() => {
    const handle = connectRawMatchWs(matchId, {
      initialSince: lastSeqRef.current,
      onEvent: (evt) => {
        if (evt.type === 'ball') {
          void qc.invalidateQueries({ queryKey: ['match-snapshot', matchId] });
          void qc.invalidateQueries({ queryKey: ['predictions-active', matchId] });
        } else if (evt.type === 'prediction_locked') {
          setBanner({
            text: `Over ${evt.overNumber + 1} has started — predictions are now LOCKED.`,
            tone: 'info',
          });
          void qc.invalidateQueries({ queryKey: ['predictions-active', matchId] });
        } else if (evt.type === 'prediction_settled') {
          setBanner({
            text: `Over ${evt.overNumber + 1} settled: ${evt.runsInOver} runs (${evt.actualBucket}).`,
            tone: 'ok',
          });
          void qc.invalidateQueries({ queryKey: ['predictions-active', matchId] });
        } else if (evt.type === 'points_awarded' && user) {
          const mine = evt.awards.find((a) => a.userId === user.id);
          if (mine) {
            setBanner({
              text: `Over ${evt.overNumber + 1} scored! ${mine.outcome} — +${mine.pointsAwarded} pts (Total: ${mine.newTotalPoints}).`,
              tone: mine.pointsAwarded > 0 ? 'ok' : 'info',
            });
          }
          void qc.invalidateQueries({ queryKey: ['predictions-active', matchId] });
        }
      },
    });
    return () => handle.close();
  }, [matchId, qc, user]);

  const snap = snapQuery.data;
  const currentInn = snap?.innings.find(
    (i) => i.inningsNumber === snap.match.currentInningsNumber
  );
  const windowData = activeQuery.data?.window ?? snap?.openPredictionWindow ?? null;
  const myPredictions = activeQuery.data?.myPredictions ?? [];

  const existingForTargetOver = windowData
    ? myPredictions.find(
        (p) =>
          p.cycleNumber === snap?.match.cycleNumber &&
          p.inningsNumber === windowData.inningsNumber &&
          p.targetOverNumber === windowData.targetOverNumber
      )
    : undefined;

  const handleSubmit = async () => {
    if (!user || !windowData || !windowData.isOpen || !selectedChoice) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const created = await apiRequest<PredictionRecordDTO>(
        `/api/matches/${matchId}/predictions`,
        {
          method: 'POST',
          body: JSON.stringify({
            inningsNumber: windowData.inningsNumber,
            targetOverNumber: windowData.targetOverNumber,
            kind: 'OVER_RUNS_BUCKET',
            choice: selectedChoice,
          }),
        }
      );
      setBanner({
        text: `Prediction locked in! Over ${created.overDisplay}: ${created.choice} runs.`,
        tone: 'ok',
      });
      setSelectedChoice(null);
      void qc.invalidateQueries({ queryKey: ['predictions-active', matchId] });
    } catch (err) {
      setBanner({
        text: err instanceof ApiClientError ? err.message : 'Could not submit prediction',
        tone: 'err',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <StadiumBackdrop>
      <TopNav />
      <main className="mx-auto max-w-4xl px-3 sm:px-5 py-6 pb-20 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/matches/demo"
            className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-300 hover:text-sky-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Live Scoreboard
          </Link>
          <Button asChild variant="outline" size="sm">
            <Link to="/leaderboard">
              <Trophy className="h-3.5 w-3.5 text-amber-400" />
              View Leaderboard
            </Link>
          </Button>
        </div>

        <section className="broadcast-panel rounded-2xl p-5 sm:p-7 space-y-5">
          {/* Header with live match & innings */}
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-600/35 pb-4">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/45 bg-amber-400/15">
                <Target className="h-6 w-6 text-amber-300" />
              </span>
              <div>
                <h1 className="font-display text-3xl sm:text-4xl font-extrabold uppercase tracking-wider text-white">
                  Over Predictions
                </h1>
                <p className="text-xs sm:text-sm text-slate-300">
                  {snap
                    ? `${snap.match.teamA.name} vs ${snap.match.teamB.name} • Innings ${snap.match.currentInningsNumber} • ${currentInn ? `${currentInn.runs}/${currentInn.wickets} (${currentInn.oversFormatted} ov)` : 'Starting'}`
                    : 'Loading live match context...'}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-500/30 bg-slate-950/75 px-3 py-2 text-[11px] font-semibold text-slate-200">
              <span className="text-emerald-300">Exact: 10 pts</span>
              <span className="mx-2 text-slate-500">•</span>
              <span className="text-amber-300">Adjacent: 3 pts</span>
              <span className="mx-2 text-slate-500">•</span>
              <span className="text-slate-400">Wrong: 0 pts</span>
            </div>
          </header>

          {banner && (
            <div
              role="status"
              className={cn(
                'flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm font-semibold',
                banner.tone === 'ok'
                  ? 'border-emerald-400/45 bg-emerald-950/60 text-emerald-100'
                  : banner.tone === 'err'
                    ? 'border-red-400/45 bg-red-950/60 text-red-100'
                    : 'border-sky-400/45 bg-sky-950/60 text-sky-100'
              )}
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{banner.text}</span>
            </div>
          )}

          {snapQuery.isError ? (
            <div className="rounded-lg border border-red-400/35 bg-red-950/30 p-6 text-center text-sm text-red-200">
              Unable to load live match data. Verify the backend is running.
            </div>
          ) : !windowData || !windowData.isOpen ? (
            <div className="rounded-xl border border-slate-600/35 bg-slate-950/65 p-8 text-center">
              <Lock className="mx-auto h-7 w-7 text-amber-400 mb-2" />
              <h2 className="font-display text-2xl font-bold uppercase text-white">
                Prediction Window Locked
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {windowData?.lockReason ?? 'Waiting for the next live over window to open.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-400/10 px-4 py-3">
                <div>
                  <span className="font-display text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
                    Target Over • Innings {windowData.inningsNumber}
                  </span>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-wider text-white">
                    Predict Over {windowData.overDisplay} Total Runs
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-slate-950/85 px-3 py-1 font-display text-sm font-bold uppercase text-amber-300 tabular-nums-strict">
                  <Clock className="h-4 w-4" />
                  Locks in {windowData.ballsUntilLock} {windowData.ballsUntilLock === 1 ? 'ball' : 'balls'}
                </span>
              </div>

              {!user && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-400/35 bg-sky-500/10 px-4 py-3 text-xs sm:text-sm text-sky-100">
                  <span>Sign in with your fan account to submit predictions and earn points.</span>
                  <Button asChild size="sm">
                    <Link to="/login">Sign In</Link>
                  </Button>
                </div>
              )}

              {existingForTargetOver ? (
                <div className="rounded-xl border border-emerald-400/40 bg-emerald-950/40 p-5 text-center">
                  <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-400 mb-2" />
                  <p className="font-display text-xl font-bold uppercase tracking-wider text-white">
                    Pick Submitted for Over {existingForTargetOver.overDisplay}:{' '}
                    <span className="text-amber-300">{existingForTargetOver.choice} Runs</span>
                  </p>
                  <p className="mt-1 text-xs text-emerald-200/85">
                    Status: <strong>{existingForTargetOver.status === 'PENDING' ? 'OPEN (waiting for over start)' : existingForTargetOver.status}</strong> • One prediction allowed per over.
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {BUCKETS.map((b) => {
                      const active = selectedChoice === b.choice;
                      return (
                        <button
                          key={b.choice}
                          type="button"
                          disabled={!user || submitting}
                          onClick={() => setSelectedChoice(b.choice)}
                          className={cn(
                            'flex flex-col items-center rounded-xl border p-5 text-center transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
                            active
                              ? 'border-amber-400 bg-amber-400/20 shadow-[0_0_24px_rgba(250,204,21,0.25)]'
                              : 'border-slate-500/35 bg-slate-950/70 hover:border-sky-400/60 hover:bg-sky-500/10'
                          )}
                        >
                          <span className="font-display text-4xl font-extrabold tracking-wide text-white tabular-nums-strict">
                            {b.label}
                          </span>
                          <span className="font-display text-xs font-bold uppercase tracking-[0.2em] text-amber-300 mt-1">
                            Runs
                          </span>
                          <span className="mt-2 text-[11px] text-slate-300">{b.desc}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex justify-end">
                    <Button
                      variant="gold"
                      size="lg"
                      disabled={!user || !selectedChoice || submitting}
                      onClick={() => void handleSubmit()}
                    >
                      {submitting
                        ? 'Submitting...'
                        : selectedChoice
                          ? `Submit ${selectedChoice} Runs Pick`
                          : 'Select a Bucket'}
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* User Prediction History */}
          {user && (
            <div className="border-t border-slate-600/35 pt-5">
              <h3 className="font-display text-lg font-bold uppercase tracking-wider text-sky-200 mb-3">
                My Predictions
              </h3>
              {myPredictions.length === 0 ? (
                <p className="rounded-lg border border-slate-600/25 bg-slate-950/50 py-6 text-center text-xs text-slate-400">
                  No predictions submitted yet. Pick a bucket above to get on the board!
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto broadcast-scroll pr-1">
                  {myPredictions.map((p) => {
                    const statusLabel =
                      p.status === 'PENDING'
                        ? 'OPEN'
                        : p.status === 'LOCKED'
                          ? 'LOCKED'
                          : p.status === 'VOID'
                            ? 'VOID'
                            : 'SETTLED';
                    return (
                      <div
                        key={p.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-600/25 bg-slate-950/65 px-3.5 py-2.5 text-xs sm:text-sm"
                      >
                        <div className="flex items-center gap-2.5">
                          {p.status === 'WON' ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                          ) : p.status === 'LOST' ? (
                            <XCircle className="h-4 w-4 text-red-400 shrink-0" />
                          ) : p.status === 'LOCKED' ? (
                            <Lock className="h-4 w-4 text-amber-300 shrink-0" />
                          ) : (
                            <Clock className="h-4 w-4 text-sky-300 shrink-0" />
                          )}
                          <div>
                            <span className="font-semibold text-white">
                              Inn {p.inningsNumber} • Over {p.overDisplay}
                            </span>
                            <span className="mx-2 text-slate-500">•</span>
                            <span className="text-sky-300 font-semibold">Pick: {p.choice}</span>
                            {p.actualRuns !== null && p.actualRuns !== undefined && (
                              <span className="ml-2 text-slate-400">
                                (Actual: {p.actualRuns} runs / {p.actualBucket})
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              'rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider',
                              statusLabel === 'OPEN'
                                ? 'bg-sky-500/20 text-sky-200'
                                : statusLabel === 'LOCKED'
                                  ? 'bg-amber-500/20 text-amber-200'
                                  : p.outcome === 'EXACT'
                                    ? 'bg-emerald-500/20 text-emerald-200'
                                    : p.outcome === 'ADJACENT'
                                      ? 'bg-amber-500/20 text-amber-200'
                                      : 'bg-slate-700/60 text-slate-300'
                            )}
                          >
                            {statusLabel}
                            {p.outcome && statusLabel === 'SETTLED' ? ` • ${p.outcome}` : ''}
                          </span>
                          <span
                            className={cn(
                              'font-display text-base font-extrabold tabular-nums-strict min-w-[54px] text-right',
                              p.pointsAwarded > 0 ? 'text-amber-300' : 'text-slate-400'
                            )}
                          >
                            {statusLabel === 'SETTLED' ? `+${p.pointsAwarded} pts` : '—'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </StadiumBackdrop>
  );
}

