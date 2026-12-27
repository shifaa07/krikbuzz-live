import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Radio,
  ClipboardList,
  AlertCircle,
  Target,
  Trophy,
  MessageSquare,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import type {
  BallEventDTO,
  FullScorecardDTO,
  MatchDTO,
  MatchSnapshotDTO,
} from '@krikbuzz/shared';
import { apiRequest } from '@/api/client';
import { connectRawMatchWs } from '@/socket/live-ws';
import { useMatchStore } from '@/store/match.store';
import { StadiumBackdrop } from '@/components/broadcast/StadiumBackdrop';
import { BroadcastTopBanner } from '@/components/broadcast/BroadcastTopBanner';
import { TeamVsRibbon } from '@/components/broadcast/TeamVsRibbon';
import { ScoreboardHero } from '@/components/broadcast/ScoreboardHero';
import { StatsTablesRow } from '@/components/broadcast/StatsTablesRow';
import { BottomTickerStrip } from '@/components/broadcast/BottomTickerStrip';
import { StickyMiniScorebar } from '@/components/broadcast/StickyMiniScorebar';
import { CommentaryFeed } from '@/components/commentary/CommentaryFeed';
import { FullScorecardPanel } from '@/components/scorecard/FullScorecardPanel';
import { TopNav } from '@/components/layout/TopNav';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type LiveTab = 'balls' | 'scorecard';

interface BallsApiResponse {
  matchId: string;
  cycleNumber: number;
  currentSeq: number;
  balls: BallEventDTO[];
  hasMore: boolean;
}

export function LiveMatchPage() {
  const { matchId = 'demo' } = useParams();
  const qc = useQueryClient();

  const snapshot = useMatchStore((s) => s.snapshot);
  const commentary = useMatchStore((s) => s.commentary);
  const lastFlashEvent = useMatchStore((s) => s.lastFlashEvent);
  const connectionState = useMatchStore((s) => s.connectionState);
  const lastSeq = useMatchStore((s) => s.lastSeq);

  const setSnapshot = useMatchStore((s) => s.setSnapshot);
  const applyReplayBatch = useMatchStore((s) => s.applyReplayBatch);

  const [activeTab, setActiveTab] = useState<LiveTab>('balls');
  const [showMiniBar, setShowMiniBar] = useState(false);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 1) Fetch live matches list (confirms `demo` exists in MongoDB)
  const matchesListQuery = useQuery({
    queryKey: ['matches-list'],
    queryFn: () => apiRequest<MatchDTO[]>('/api/matches'),
    refetchOnWindowFocus: false,
  });

  // 2) Fetch authoritative match snapshot (teams, innings, live batters/bowlers, partnership)
  // Falls back to 3.5s polling automatically whenever persistent WebSockets aren't connected
  const matchQuery = useQuery({
    queryKey: ['match-snapshot', matchId],
    queryFn: () => apiRequest<MatchSnapshotDTO>(`/api/matches/${matchId}`),
    refetchOnWindowFocus: false,
    refetchInterval: connectionState === 'live' ? false : 3500,
  });

  // 3) Fetch ball-by-ball history using the exact requested endpoint: ?since=0
  const ballsQuery = useQuery({
    queryKey: ['match-balls-since', matchId],
    queryFn: () => apiRequest<BallsApiResponse>(`/api/matches/${matchId}/balls?since=0&limit=50`),
    refetchOnWindowFocus: false,
  });

  // 4) Fetch full batting & bowling scorecards
  const scorecardQuery = useQuery({
    queryKey: ['match-scorecard', matchId],
    queryFn: () => apiRequest<FullScorecardDTO>(`/api/matches/${matchId}/scorecard`),
    refetchOnWindowFocus: false,
    refetchInterval: connectionState === 'live' || activeTab !== 'scorecard' ? false : 5000,
  });

  useEffect(() => {
    if (matchQuery.data) {
      setSnapshot(matchQuery.data);
    }
  }, [matchQuery.data, setSnapshot]);

  useEffect(() => {
    if (ballsQuery.data && ballsQuery.data.balls.length > 0) {
      applyReplayBatch(ballsQuery.data.cycleNumber, ballsQuery.data.balls);
    }
  }, [ballsQuery.data, applyReplayBatch]);

  const initialSinceRef = useRef(0);
  initialSinceRef.current = Math.max(
    matchQuery.data?.match.lastSeq ?? 0,
    ballsQuery.data?.currentSeq ?? 0
  );

  // Connect directly to raw WebSocket `/ws?matchId=<matchId>&since=<seq>`
  // once initial snapshot / ball history settles (so `since` starts from latest fetched seq!)
  const hydrated = Boolean(matchQuery.data && (ballsQuery.isSuccess || ballsQuery.isError));
  useEffect(() => {
    if (!hydrated) return;

    const handle = connectRawMatchWs(matchId, {
      initialSince: initialSinceRef.current,
      onBallApplied: () => {
        // Debounced authoritative refresh keeps batters/bowlers/partnership/scorecards exact
        if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = setTimeout(() => {
          void qc.invalidateQueries({ queryKey: ['match-snapshot', matchId] });
          void qc.invalidateQueries({ queryKey: ['match-scorecard', matchId] });
        }, 350);
      },
    });

    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      handle.close();
    };
  }, [hydrated, matchId, qc]);

  // Sticky mini scorebar when scrolled past hero
  useEffect(() => {
    const onScroll = () => setShowMiniBar(window.scrollY > 420);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const currentInn = snapshot?.innings.find(
    (i) => i.inningsNumber === snapshot.match.currentInningsNumber
  );

  const isLoadingInitial = (matchQuery.isLoading || matchesListQuery.isLoading) && !snapshot;
  const hasError = matchQuery.isError && !snapshot;

  return (
    <StadiumBackdrop>
      <TopNav />
      {snapshot && <StickyMiniScorebar snapshot={snapshot} visible={showMiniBar} />}

      <main className="mx-auto max-w-6xl px-2.5 sm:px-5 pb-16">
        {hasError ? (
          <div className="broadcast-panel mx-auto mt-12 max-w-lg rounded-2xl p-8 text-center">
            <AlertCircle className="mx-auto h-10 w-10 text-amber-400 mb-3" />
            <h1 className="font-display text-2xl font-extrabold uppercase tracking-wider text-white">
              Unable to load live match data
            </h1>
            <p className="mt-2 text-sm text-slate-300">
              Unable to reach the Krikbuzz Live API right now. Please try again in a moment.
            </p>
            {matchQuery.error instanceof Error && (
              <p className="mt-2 text-xs text-slate-400">
                Details: {matchQuery.error.message}
              </p>
            )}
            <Button
              className="mt-5"
              onClick={() => {
                void matchesListQuery.refetch();
                void matchQuery.refetch();
                void ballsQuery.refetch();
                void scorecardQuery.refetch();
              }}
            >
              <RefreshCw className="h-4 w-4" />
              Retry Connection
            </Button>
          </div>
        ) : isLoadingInitial ? (
          <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
            <div className="h-11 w-11 animate-spin rounded-full border-4 border-sky-500/30 border-t-sky-400" />
            <p className="mt-4 font-display text-xl font-bold uppercase tracking-[0.2em] text-sky-200">
              Connecting to Stadium Feed...
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Fetching live match state from MongoDB Atlas
            </p>
          </div>
        ) : !snapshot ? (
          <div className="broadcast-panel mx-auto mt-12 max-w-lg rounded-2xl p-8 text-center">
            <Radio className="mx-auto h-9 w-9 text-slate-400 mb-3" />
            <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-white">
              No live match found
            </h1>
            <p className="mt-2 text-sm text-slate-300">
              Run the database seed script to initialize the always-live demo match.
            </p>
          </div>
        ) : (
          <>
            {/* MAIN BROADCAST SCOREBOARD (Faithful to uploaded reference) */}
            <BroadcastTopBanner
              seriesName={snapshot.match.seriesName}
              status={snapshot.match.status}
              freeHit={currentInn?.freeHit}
            />
            <TeamVsRibbon
              teamA={snapshot.match.teamA}
              teamB={snapshot.match.teamB}
              venue={snapshot.match.venue}
            />
            <ScoreboardHero snapshot={snapshot} flashEvent={lastFlashEvent} />
            <StatsTablesRow snapshot={snapshot} />
            <BottomTickerStrip snapshot={snapshot} />

            {/* BALL-BY-BALL & FULL BATTING / BOWLING SCORECARDS */}
            <section
              aria-label="Ball-by-ball updates and full scorecards"
              className="mx-auto mt-6 w-full max-w-5xl space-y-4"
            >
              <div className="broadcast-panel overflow-hidden rounded-xl p-3 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-600/30 pb-3">
                  <div role="tablist" aria-label="Match details view" className="flex items-center gap-1.5">
                    <button
                      id="tab-balls"
                      role="tab"
                      aria-selected={activeTab === 'balls'}
                      aria-controls="panel-balls"
                      type="button"
                      onClick={() => setActiveTab('balls')}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-display text-sm font-bold uppercase tracking-wider transition cursor-pointer',
                        activeTab === 'balls'
                          ? 'bg-gradient-to-r from-sky-600 to-blue-700 text-white border border-sky-400/50 shadow-md shadow-sky-900/50'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                      )}
                    >
                      <Radio className="h-3.5 w-3.5" />
                      Ball-by-Ball ({commentary.length})
                    </button>
                    <button
                      id="tab-scorecard"
                      role="tab"
                      aria-selected={activeTab === 'scorecard'}
                      aria-controls="panel-scorecard"
                      type="button"
                      onClick={() => setActiveTab('scorecard')}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-display text-sm font-bold uppercase tracking-wider transition cursor-pointer',
                        activeTab === 'scorecard'
                          ? 'bg-gradient-to-r from-emerald-600 to-green-800 text-white border border-lime-400/45 shadow-md'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                      )}
                    >
                      <ClipboardList className="h-3.5 w-3.5" />
                      Full Scorecard
                    </button>
                  </div>

                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 tabular-nums-strict">
                    Stream: <strong className={connectionState === 'live' ? 'text-emerald-300' : 'text-amber-300'}>{connectionState}</strong> • Seq #{lastSeq}
                  </span>
                </div>

                {activeTab === 'balls' ? (
                  <div id="panel-balls" role="tabpanel" aria-labelledby="tab-balls">
                    <CommentaryFeed items={commentary} />
                  </div>
                ) : (
                  <div id="panel-scorecard" role="tabpanel" aria-labelledby="tab-scorecard">
                    <FullScorecardPanel scorecard={scorecardQuery.data} />
                  </div>
                )}
              </div>

              {/* Quick Navigation Cards to Companion Broadcast Pages */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  { to: '/predictions', icon: Target, title: 'Predictions', desc: 'Over picks & locking', accent: 'hover:border-amber-400/50' },
                  { to: '/leaderboard', icon: Trophy, title: 'Leaderboard', desc: 'Top match predictors', accent: 'hover:border-amber-400/50' },
                  { to: '/chat', icon: MessageSquare, title: 'Fan Chat', desc: 'Live moderated lounge', accent: 'hover:border-sky-400/50' },
                  { to: '/ask', icon: Sparkles, title: 'Ask the Match', desc: 'Grounded AI analyst', accent: 'hover:border-lime-400/50' },
                ].map((card) => {
                  const Icon = card.icon;
                  return (
                    <Link
                      key={card.to}
                      to={card.to}
                      className={cn(
                        'broadcast-panel group flex items-center gap-3 rounded-xl p-3.5 transition hover:-translate-y-0.5',
                        card.accent
                      )}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 border border-slate-600/40 group-hover:border-sky-400/50">
                        <Icon className="h-4 w-4 text-amber-300" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-display text-base font-bold uppercase tracking-wide text-white truncate">
                          {card.title}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">{card.desc}</div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </main>
    </StadiumBackdrop>
  );
}
