import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trophy, AlertCircle, Target, ArrowLeft } from 'lucide-react';
import type { LeaderboardEntryDTO } from '@krikbuzz/shared';
import { apiRequest } from '@/api/client';
import { connectRawMatchWs } from '@/socket/live-ws';
import { useMatchStore } from '@/store/match.store';
import { StadiumBackdrop } from '@/components/broadcast/StadiumBackdrop';
import { TopNav } from '@/components/layout/TopNav';
import { LeaderboardPanel } from '@/components/leaderboard/LeaderboardPanel';
import { Button } from '@/components/ui/button';

export function LeaderboardPage() {
  const matchId = 'demo';
  const qc = useQueryClient();
  const liveLeaderboard = useMatchStore((s) => s.leaderboard);
  const setLeaderboard = useMatchStore((s) => s.setLeaderboard);
  const connectionState = useMatchStore((s) => s.connectionState);

  const query = useQuery({
    queryKey: ['leaderboard-full', matchId],
    queryFn: () => apiRequest<LeaderboardEntryDTO[]>(`/api/matches/${matchId}/leaderboard?limit=50`),
    refetchOnWindowFocus: false,
    refetchInterval: connectionState === 'live' ? false : 4000,
  });

  useEffect(() => {
    if (query.data) {
      setLeaderboard(query.data);
    }
  }, [query.data, setLeaderboard]);

  // Live updates via raw WebSocket whenever an over settles or leaderboard updates
  useEffect(() => {
    const handle = connectRawMatchWs(matchId, {
      onEvent: (evt) => {
        if (evt.type === 'leaderboard_update') {
          setLeaderboard(evt.top);
        } else if (evt.type === 'prediction_settled') {
          void qc.invalidateQueries({ queryKey: ['leaderboard-full', matchId] });
        }
      },
    });
    return () => handle.close();
  }, [matchId, qc, setLeaderboard]);

  const entries = liveLeaderboard.length > 0 ? liveLeaderboard : (query.data ?? []);

  return (
    <StadiumBackdrop>
      <TopNav />
      <main className="mx-auto max-w-4xl px-3 sm:px-5 py-6 pb-20 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/matches/demo"
            className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-300 hover:text-sky-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Live Scoreboard
          </Link>
          <Button asChild variant="gold" size="sm">
            <Link to="/predictions">
              <Target className="h-3.5 w-3.5" />
              Make a Prediction
            </Link>
          </Button>
        </div>

        <section className="broadcast-panel rounded-2xl p-5 sm:p-7">
          <header className="flex flex-wrap items-center justify-between gap-3 mb-5 border-b border-slate-600/35 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-400/20 border border-amber-400/40">
                <Trophy className="h-6 w-6 text-amber-400" />
              </span>
              <div>
                <h1 className="font-display text-3xl sm:text-4xl font-extrabold uppercase tracking-wider text-white">
                  Live Leaderboard
                </h1>
                <p className="text-xs sm:text-sm text-slate-300">
                  Match rankings for INDIA vs AUSTRALIA — updated live as each over settles.
                </p>
              </div>
            </div>
            <span className="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              Exact 10 pts • Adjacent 3 pts
            </span>
          </header>

          {query.isError ? (
            <div className="rounded-lg border border-red-400/35 bg-red-950/35 p-8 text-center">
              <AlertCircle className="mx-auto h-7 w-7 text-red-400 mb-2" />
              <p className="text-sm text-red-200">Unable to load leaderboard right now.</p>
              <Button variant="outline" size="sm" className="mt-4" onClick={() => void query.refetch()}>
                Retry
              </Button>
            </div>
          ) : query.isLoading && entries.length === 0 ? (
            <div className="py-12 text-center">
              <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-amber-400/30 border-t-amber-400" />
              <p className="mt-3 text-xs uppercase tracking-wider text-slate-300">Loading rankings...</p>
            </div>
          ) : (
            <LeaderboardPanel entries={entries} />
          )}
        </section>
      </main>
    </StadiumBackdrop>
  );
}
