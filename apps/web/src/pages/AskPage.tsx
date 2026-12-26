import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Sparkles,
  Send,
  Database,
  ArrowLeft,
  AlertCircle,
  Radio,
} from 'lucide-react';
import type { AskAiResponseDTO, MatchSnapshotDTO } from '@krikbuzz/shared';
import { apiRequest, ApiClientError } from '@/api/client';
import { useAuthStore } from '@/store/auth.store';
import { StadiumBackdrop } from '@/components/broadcast/StadiumBackdrop';
import { TopNav } from '@/components/layout/TopNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const SUGGESTED = [
  'What is a no-ball?',
  'Explain LBW.',
  'Who is Virat Kohli?',
  'What is a free hit?',
  'Explain the current match situation.',
];

function formatCategoryBadge(category?: string | null): string | null {
  switch (category) {
    case 'LIVE_MATCH':
      return 'LIVE MATCH';
    case 'GENERAL_CRICKET':
      return 'GENERAL CRICKET';
    case 'MATCH_AND_CRICKET':
      return 'MATCH + CRICKET';
    case 'OUT_OF_SCOPE':
      return 'OUT OF SCOPE';
    default:
      return null;
  }
}

export function AskPage() {
  const matchId = 'demo';
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const snapQuery = useQuery({
    queryKey: ['match-snapshot', matchId],
    queryFn: () => apiRequest<MatchSnapshotDTO>(`/api/matches/${matchId}`),
    refetchInterval: 8000,
  });

  const historyQuery = useQuery({
    queryKey: ['ask-history', matchId, user?.id],
    queryFn: () => apiRequest<AskAiResponseDTO[]>(`/api/matches/${matchId}/ask/history`),
    enabled: Boolean(user),
  });

  const handleAsk = async (preset?: string) => {
    const q = (preset ?? question).trim();
    if (!user) return;
    if (q.length < 3 || q.length > 300) {
      setError('Please enter a question between 3 and 300 characters.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await apiRequest<AskAiResponseDTO>(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setQuestion('');
      void qc.invalidateQueries({ queryKey: ['ask-history', matchId, user.id] });
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to answer right now. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const snap = snapQuery.data;
  const currentInn = snap?.innings.find(
    (i) => i.inningsNumber === snap.match.currentInningsNumber
  );
  const history = historyQuery.data ?? [];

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
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300">
            <Radio className="h-3.5 w-3.5 text-emerald-400" />
            {snap && currentInn
              ? `${snap.match.teamA.code} vs ${snap.match.teamB.code} • ${currentInn.runs}/${currentInn.wickets} (${currentInn.oversFormatted}) • Seq #${snap.match.lastSeq}`
              : 'Live Match Grounding'}
          </span>
        </div>

        <section className="broadcast-panel rounded-2xl p-5 sm:p-7 space-y-5">
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-600/35 pb-4">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-400/15">
                <Sparkles className="h-6 w-6 text-amber-300" />
              </span>
              <div>
                <h1 className="font-display text-3xl sm:text-4xl font-extrabold uppercase tracking-wider text-white">
                  Ask the Match
                </h1>
                <p className="mt-1 text-xs sm:text-sm text-slate-300">
                  Ask about the live India vs Australia match, cricket rules, players, formats, or tournaments.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-sky-200">
              <Database className="h-3.5 w-3.5" />
              Cricket AI Assistant
            </span>
          </header>

          {!user ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/35 bg-sky-500/10 px-4 py-4 text-sm text-sky-100">
              <span>Sign in to ask grounded questions about the live match.</span>
              <Button asChild size="sm">
                <Link to="/login">Sign In</Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={loading}
                    onClick={() => void handleAsk(q)}
                    className="rounded-full border border-slate-500/35 bg-slate-950/75 px-3 py-1 text-xs font-medium text-sky-200 transition hover:border-sky-400 hover:bg-sky-500/15 cursor-pointer disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div className="space-y-1">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAsk();
                  }}
                  aria-busy={loading}
                  className="flex items-center gap-2"
                >
                  <Input
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    maxLength={300}
                    placeholder="Ask about score, batters, bowlers, overs, or latest ball..."
                    aria-label="Match question"
                    disabled={loading}
                  />
                  <Button type="submit" variant="gold" disabled={loading || question.trim().length < 3}>
                    {loading ? 'Analyzing...' : <><Send className="h-4 w-4" /><span className="hidden sm:inline">Ask</span></>}
                  </Button>
                </form>
                <p className="text-right text-[10px] text-slate-400 tabular-nums-strict">
                  {question.length}/300
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-md border border-red-400/40 bg-red-950/60 px-3 py-2 text-xs text-red-200"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </div>
          )}

          {/* Q&A History */}
          <div className="border-t border-slate-600/35 pt-4 space-y-3">
            <h2 className="font-display text-lg font-bold uppercase tracking-wider text-sky-200">
              Your Match Q&amp;A
            </h2>

            {historyQuery.isLoading && user ? (
              <div className="py-8 text-center">
                <div className="mx-auto h-7 w-7 animate-spin rounded-full border-4 border-sky-500/30 border-t-sky-400" />
              </div>
            ) : history.length === 0 ? (
              <div className="rounded-xl border border-slate-600/25 bg-slate-950/55 py-10 text-center text-xs text-slate-400">
                No questions asked yet. Pick a suggested prompt or ask your own question above.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto broadcast-scroll pr-1">
                {history.map((item) => (
                  <article
                    key={item.id}
                    className="rounded-xl border border-slate-600/30 bg-slate-950/70 p-4 space-y-2"
                  >
                    <p className="text-xs font-semibold text-sky-300">Q: {item.question}</p>
                    <p className="text-sm text-slate-100 leading-relaxed">{item.answer}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {formatCategoryBadge(item.category) && (
                        <span className="rounded bg-sky-500/20 border border-sky-400/35 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-200">
                          {formatCategoryBadge(item.category)}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300 tabular-nums-strict">
                        <Database className="h-3 w-3 text-sky-400" />
                        Seq #{item.groundedBallSeq}
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                        {item.source}
                      </span>
                      {item.citations.map((c, idx) => (
                        <span
                          key={idx}
                          className="rounded border border-slate-600/40 bg-slate-900/70 px-2 py-0.5 text-[10px] text-slate-300"
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>
    </StadiumBackdrop>
  );
}

