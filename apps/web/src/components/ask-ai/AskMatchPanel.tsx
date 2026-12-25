import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Send, Database } from 'lucide-react';
import type { AskAiResponseDTO } from '@krikbuzz/shared';
import { apiRequest, ApiClientError } from '@/api/client';
import { useAuthStore } from '@/store/auth.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const SUGGESTED_QUESTIONS = [
  'Who is leading the batting right now?',
  'What is the current match situation?',
  'Which bowler has the best figures?',
  'What happened on the latest ball?',
];

export function AskMatchPanel({ matchId }: { matchId: string }) {
  const user = useAuthStore((s) => s.user);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AskAiResponseDTO[]>([]);

  const handleAsk = async (qText?: string) => {
    const finalQ = (qText ?? question).trim();
    if (!finalQ || !user) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<AskAiResponseDTO>(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question: finalQ }),
      });
      setHistory((prev) => [res, ...prev]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to answer right now');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-sky-400/30 bg-sky-950/35 p-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <h4 className="font-display text-base font-bold uppercase tracking-wider text-white">
            Ask the Match — Grounded AI Analyst
          </h4>
        </div>
        <p className="mt-1 text-xs text-slate-300">
          Every answer is grounded strictly in persisted live match facts and cites the exact ball sequence.
        </p>

        {!user ? (
          <div className="mt-3 flex items-center justify-between gap-2 rounded bg-slate-950/70 px-3 py-2 text-xs text-slate-200">
            <span>Sign in to ask grounded match questions.</span>
            <Button asChild size="sm">
              <Link to="/login">Sign In</Link>
            </Button>
          </div>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={loading}
                  onClick={() => void handleAsk(q)}
                  className="rounded-full border border-slate-500/35 bg-slate-900/75 px-2.5 py-1 text-[11px] font-medium text-sky-200 transition hover:border-sky-400 hover:bg-sky-500/15 cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAsk();
              }}
              className="mt-3 flex items-center gap-2"
            >
              <Input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask anything about the live match..."
                maxLength={300}
              />
              <Button type="submit" disabled={loading || !question.trim()}>
                {loading ? 'Thinking...' : <Send className="h-4 w-4" />}
              </Button>
            </form>
            {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
          </>
        )}
      </div>

      <div className="space-y-2.5 max-h-[380px] overflow-y-auto broadcast-scroll pr-1">
        {history.map((item) => (
          <div
            key={item.id}
            className="rounded-lg border border-slate-500/20 bg-slate-950/65 p-3 space-y-2"
          >
            <p className="text-xs font-semibold text-sky-300">Q: {item.question}</p>
            <p className="text-sm text-slate-100 leading-relaxed">{item.answer}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                <Database className="h-2.5 w-2.5 text-sky-400" />
                Grounded at seq #{item.groundedBallSeq}
              </span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                {item.source}
              </span>
              {item.citations.map((c, idx) => (
                <span
                  key={idx}
                  className="rounded border border-slate-600/40 bg-slate-900/70 px-1.5 py-0.5 text-[10px] text-slate-300"
                >
                  {c}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

