import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Shield,
  Play,
  Pause,
  StepForward,
  FastForward,
  RotateCcw,
  Activity,
  CheckCircle2,
  Trash2,
  VolumeX,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/api/client';
import { useAuthStore } from '@/store/auth.store';
import { StadiumBackdrop } from '@/components/broadcast/StadiumBackdrop';
import { TopNav } from '@/components/layout/TopNav';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface AdminOverview {
  health: { database: boolean; redis: boolean; connectedSockets: number };
  ai: {
    configured: boolean;
    model: string;
    lastLatencyMs: number | null;
    callsSucceeded: number;
    callsFailed: number;
  };
  demoMatch: {
    id: string;
    status: string;
    cycleNumber: number;
    lastSeq: number;
    currentInningsNumber: number;
    simEnabled: boolean;
    simIntervalMs: number;
    resultText: string | null;
  } | null;
  counts: { users: number; predictions: number; flaggedMessages: number };
  recentLogs: Array<{
    id: string;
    matchId: string;
    action: string;
    actor: string;
    payload: unknown;
    createdAt: string;
  }>;
}

interface FlaggedChat {
  id: string;
  body: string;
  moderationStatus: string;
  moderationReason: string | null;
  flaggedByAi: boolean;
  createdAt: string;
  user: { id: string; username: string; isMuted: boolean };
}

export function AdminPage() {
  const user = useAuthStore((s) => s.user);
  const qc = useQueryClient();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [intervalDraft, setIntervalDraft] = useState('3000');

  const isAdmin = user?.role === 'ADMIN';

  const overviewQuery = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiRequest<AdminOverview>('/api/admin/overview'),
    enabled: isAdmin,
    refetchInterval: 4000,
  });

  const modQuery = useQuery({
    queryKey: ['admin-moderation'],
    queryFn: () => apiRequest<FlaggedChat[]>('/api/admin/matches/demo/moderation'),
    enabled: isAdmin,
    refetchInterval: 6000,
  });

  const triggerSim = async (payload: Record<string, unknown>, label: string) => {
    setBusyAction(label);
    setFeedback(null);
    try {
      await apiRequest('/api/admin/matches/demo/simulate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setFeedback({ text: `${label} succeeded.`, tone: 'ok' });
      void qc.invalidateQueries({ queryKey: ['admin-overview'] });
    } catch (err) {
      setFeedback({
        text: err instanceof ApiClientError ? err.message : `${label} failed`,
        tone: 'err',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const moderate = async (messageId: string, action: 'APPROVE' | 'DELETE' | 'MUTE_USER') => {
    try {
      await apiRequest(`/api/admin/chat/${messageId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action, muteMinutes: 15 }),
      });
      setFeedback({ text: `Moderation action ${action} applied.`, tone: 'ok' });
      void qc.invalidateQueries({ queryKey: ['admin-moderation'] });
      void qc.invalidateQueries({ queryKey: ['admin-overview'] });
    } catch (err) {
      setFeedback({
        text: err instanceof ApiClientError ? err.message : 'Moderation failed',
        tone: 'err',
      });
    }
  };

  if (!isAdmin) {
    return (
      <StadiumBackdrop>
        <TopNav />
        <main className="mx-auto max-w-md px-4 py-16 text-center">
          <div className="broadcast-panel rounded-2xl p-8">
            <Shield className="mx-auto h-10 w-10 text-red-400 mb-3" />
            <h1 className="font-display text-2xl font-extrabold uppercase tracking-wider text-white">
              Admin Access Required
            </h1>
            <p className="mt-2 text-xs text-slate-300">
              Sign in with an administrator account to access simulator controls and chat moderation.
            </p>
            <Button asChild className="mt-5">
              <Link to="/login">Go to Sign In</Link>
            </Button>
          </div>
        </main>
      </StadiumBackdrop>
    );
  }

  const ov = overviewQuery.data;

  return (
    <StadiumBackdrop>
      <TopNav />
      <main className="mx-auto max-w-6xl space-y-5 px-3 sm:px-5 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/20 border border-emerald-400/40">
              <Shield className="h-5 w-5 text-emerald-300" />
            </span>
            <div>
              <h1 className="font-display text-3xl font-extrabold uppercase tracking-wider text-white">
                Admin Broadcast Console
              </h1>
              <p className="text-xs text-slate-300">
                Protected simulation controls, system telemetry &amp; AI moderation queue.
              </p>
            </div>
          </div>

          {feedback && (
            <span
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-semibold',
                feedback.tone === 'ok'
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-red-400/40 bg-red-500/15 text-red-200'
              )}
            >
              {feedback.text}
            </span>
          )}
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="broadcast-panel rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Demo Match State
            </p>
            <p className="mt-1 font-display text-2xl font-extrabold text-white">
              {ov?.demoMatch?.status ?? '—'}
            </p>
            <p className="text-xs text-sky-300 tabular-nums-strict">
              Cycle #{ov?.demoMatch?.cycleNumber ?? '-'} • Seq #{ov?.demoMatch?.lastSeq ?? '-'}
            </p>
          </div>
          <div className="broadcast-panel rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Infrastructure
            </p>
            <div className="mt-1.5 flex items-center gap-3 text-xs font-bold">
              <span className={ov?.health.database ? 'text-emerald-400' : 'text-red-400'}>
                DB {ov?.health.database ? 'UP' : 'DOWN'}
              </span>
              <span className={ov?.health.redis ? 'text-emerald-400' : 'text-amber-400'}>
                Redis {ov?.health.redis ? 'UP' : 'DEGRADED'}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-300 tabular-nums-strict">
              Sockets: {ov?.health.connectedSockets ?? 0}
            </p>
          </div>
          <div className="broadcast-panel rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Gemini AI
            </p>
            <p className="mt-1 font-display text-2xl font-extrabold text-amber-300">
              {ov?.ai.configured ? 'CONNECTED' : 'FALLBACK'}
            </p>
            <p className="text-xs text-slate-300 tabular-nums-strict">
              OK: {ov?.ai.callsSucceeded ?? 0} • Err: {ov?.ai.callsFailed ?? 0}
            </p>
          </div>
          <div className="broadcast-panel rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Platform Counts
            </p>
            <p className="mt-1 font-display text-2xl font-extrabold text-white tabular-nums-strict">
              {ov?.counts.users ?? 0} Users
            </p>
            <p className="text-xs text-slate-300 tabular-nums-strict">
              {ov?.counts.predictions ?? 0} Picks • {ov?.counts.flaggedMessages ?? 0} Flagged
            </p>
          </div>
        </div>

        {/* Simulator Controls */}
        <section className="broadcast-panel rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-sky-400" />
            <h2 className="font-display text-xl font-bold uppercase tracking-wider text-white">
              Ball Simulator Controls (match: demo)
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              disabled={Boolean(busyAction)}
              onClick={() => void triggerSim({ action: 'STEP' }, 'Step 1 Ball')}
            >
              <StepForward className="h-4 w-4" /> Step 1 Ball
            </Button>
            <Button
              variant="gold"
              disabled={Boolean(busyAction)}
              onClick={() => void triggerSim({ action: 'BURST', count: 6 }, 'Burst 1 Over')}
            >
              <FastForward className="h-4 w-4" /> Burst 6 Balls
            </Button>
            <Button
              variant="green"
              disabled={Boolean(busyAction)}
              onClick={() => void triggerSim({ action: 'START' }, 'Resume Auto-Sim')}
            >
              <Play className="h-4 w-4" /> Start / Resume
            </Button>
            <Button
              variant="outline"
              disabled={Boolean(busyAction)}
              onClick={() => void triggerSim({ action: 'PAUSE' }, 'Pause Auto-Sim')}
            >
              <Pause className="h-4 w-4" /> Pause
            </Button>
            <Button
              variant="destructive"
              disabled={Boolean(busyAction)}
              onClick={() => void triggerSim({ action: 'RESET' }, 'Reset Match Cycle')}
            >
              <RotateCcw className="h-4 w-4" /> Reset Cycle
            </Button>

            <div className="flex items-center gap-2 ml-auto">
              <label htmlFor="sim-interval" className="text-xs text-slate-300">
                Interval (ms)
              </label>
              <input
                id="sim-interval"
                type="number"
                min={1000}
                max={30000}
                step={500}
                value={intervalDraft}
                onChange={(e) => setIntervalDraft(e.target.value)}
                className="h-9 w-24 rounded-md border border-slate-500/40 bg-slate-950 px-2.5 text-xs text-white tabular-nums-strict"
              />
              <Button
                variant="outline"
                size="sm"
                disabled={Boolean(busyAction)}
                onClick={() =>
                  void triggerSim(
                    { action: 'SET_INTERVAL', intervalMs: Number(intervalDraft) || 3000 },
                    'Update Interval'
                  )
                }
              >
                Apply
              </Button>
            </div>
          </div>
        </section>

        {/* Moderation Queue + Audit Log */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="broadcast-panel rounded-xl p-5">
            <h2 className="font-display text-xl font-bold uppercase tracking-wider text-white mb-3">
              Moderation Queue
            </h2>
            <div className="space-y-2 max-h-80 overflow-y-auto broadcast-scroll pr-1">
              {(modQuery.data ?? []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  No flagged or blocked chat messages.
                </p>
              ) : (
                modQuery.data!.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border border-slate-600/35 bg-slate-950/70 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-sky-300">{m.user.username}</span>
                      <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                        {m.moderationStatus} {m.flaggedByAi ? '• AI' : ''}
                      </span>
                    </div>
                    <p className="text-xs text-slate-200">{m.body}</p>
                    {m.moderationReason && (
                      <p className="text-[11px] text-amber-300/90">Reason: {m.moderationReason}</p>
                    )}
                    <div className="flex items-center gap-2 pt-1">
                      <Button size="sm" variant="green" onClick={() => void moderate(m.id, 'APPROVE')}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void moderate(m.id, 'DELETE')}>
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => void moderate(m.id, 'MUTE_USER')}>
                        <VolumeX className="h-3.5 w-3.5" /> Mute 15m
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="broadcast-panel rounded-xl p-5">
            <h2 className="font-display text-xl font-bold uppercase tracking-wider text-white mb-3">
              Simulation Audit Logs
            </h2>
            <div className="space-y-1.5 max-h-80 overflow-y-auto broadcast-scroll pr-1">
              {(ov?.recentLogs ?? []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">No admin actions recorded yet.</p>
              ) : (
                ov!.recentLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-2 rounded bg-slate-950/65 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-amber-300">{log.action}</span>
                      <span className="mx-1.5 text-slate-500">by</span>
                      <span className="text-slate-200">{log.actor}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 shrink-0 tabular-nums-strict">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </main>
    </StadiumBackdrop>
  );
}

