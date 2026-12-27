import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MessageSquare,
  ShieldCheck,
  Send,
  ArrowLeft,
  AlertCircle,
  Radio,
} from 'lucide-react';
import type { ChatMessageDTO, MatchSnapshotDTO } from '@krikbuzz/shared';
import { apiRequest, ApiClientError } from '@/api/client';
import { connectRawMatchWs } from '@/socket/live-ws';
import { useAuthStore } from '@/store/auth.store';
import { useMatchStore } from '@/store/match.store';
import { StadiumBackdrop } from '@/components/broadcast/StadiumBackdrop';
import { TopNav } from '@/components/layout/TopNav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn, formatChatTime } from '@/lib/utils';

export function ChatPage() {
  const matchId = 'demo';
  const qc = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const messages = useMatchStore((s) => s.chatMessages);
  const setChatMessages = useMatchStore((s) => s.setChatMessages);
  const appendChatMessage = useMatchStore((s) => s.appendChatMessage);
  const connectionState = useMatchStore((s) => s.connectionState);

  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; tone: 'err' | 'ok' } | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const snapQuery = useQuery({
    queryKey: ['match-snapshot', matchId],
    queryFn: () => apiRequest<MatchSnapshotDTO>(`/api/matches/${matchId}`),
    refetchInterval: connectionState === 'live' ? false : 4000,
  });

  const lastSeqRef = useRef(0);
  lastSeqRef.current = snapQuery.data?.match.lastSeq ?? 0;

  const chatQuery = useQuery({
    queryKey: ['match-chat', matchId],
    queryFn: () => apiRequest<ChatMessageDTO[]>(`/api/matches/${matchId}/chat?limit=60`),
    refetchInterval: connectionState === 'live' ? false : 3500,
  });

  useEffect(() => {
    if (chatQuery.data) {
      setChatMessages(chatQuery.data);
    }
  }, [chatQuery.data, setChatMessages]);

  // Connect to raw WebSocket `/ws`; recover any missed messages on reconnect
  useEffect(() => {
    const handle = connectRawMatchWs(matchId, {
      initialSince: lastSeqRef.current,
      onOpen: () => {
        void qc.invalidateQueries({ queryKey: ['match-chat', matchId] });
      },
    });
    return () => handle.close();
  }, [matchId, qc]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = body.trim();
    if (!user) return;
    if (trimmed.length < 1 || trimmed.length > 280) {
      setFeedback({ text: 'Message must be between 1 and 280 characters.', tone: 'err' });
      return;
    }

    setSending(true);
    setFeedback(null);
    try {
      const msg = await apiRequest<ChatMessageDTO>(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        body: JSON.stringify({ body: trimmed }),
      });
      appendChatMessage(msg);
      setBody('');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 429) {
          setFeedback({
            text: err.message || 'Rate limit reached (max 5 messages per 10 seconds).',
            tone: 'err',
          });
        } else if (err.status === 422) {
          setFeedback({
            text: `Blocked by moderation: ${err.message}`,
            tone: 'err',
          });
        } else {
          setFeedback({ text: err.message, tone: 'err' });
        }
      } else {
        setFeedback({ text: 'Could not send message. Please try again.', tone: 'err' });
      }
    } finally {
      setSending(false);
    }
  };

  const snap = snapQuery.data;
  const currentInn = snap?.innings.find(
    (i) => i.inningsNumber === snap.match.currentInningsNumber
  );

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
              ? `${snap.match.teamA.code} vs ${snap.match.teamB.code} • ${currentInn.runs}/${currentInn.wickets} (${currentInn.oversFormatted})`
              : 'Live Match Lounge'}
          </span>
        </div>

        <section className="broadcast-panel flex h-[calc(100vh-12rem)] min-h-[500px] max-h-[700px] flex-col overflow-hidden rounded-2xl">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-600/35 bg-slate-900/85 px-4 sm:px-6 py-3.5">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 border border-sky-400/40">
                <MessageSquare className="h-5 w-5 text-sky-300" />
              </span>
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold uppercase tracking-wider text-white leading-none">
                  Live Fan Chat
                </h1>
                <p className="mt-1 text-[11px] text-slate-300">
                  Max 5 messages / 10s • AI moderated • Real-time via WebSocket ({connectionState})
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              AI Moderated
            </span>
          </header>

          <div className="flex-1 overflow-y-auto broadcast-scroll p-4 space-y-2.5">
            {chatQuery.isError ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <AlertCircle className="h-7 w-7 text-red-400 mb-2" />
                <p className="text-sm text-red-200">Unable to load fan chat right now.</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => void chatQuery.refetch()}>
                  Retry
                </Button>
              </div>
            ) : chatQuery.isLoading && messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-sky-500/30 border-t-sky-400" />
                <p className="mt-3 text-xs uppercase tracking-wider text-slate-400">
                  Loading messages...
                </p>
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-center text-slate-400">
                <MessageSquare className="h-8 w-8 mb-2 opacity-50" />
                <p className="font-display text-lg font-bold uppercase tracking-wide text-slate-200">
                  No Messages Yet
                </p>
                <p className="mt-1 text-xs">Start the conversation during the live match!</p>
              </div>
            ) : (
              messages.map((m) => (
                <article
                  key={m.id}
                  className={cn(
                    'rounded-lg border px-3.5 py-2.5 text-sm transition-colors',
                    user?.id === m.user.id
                      ? 'border-sky-400/35 bg-sky-950/35'
                      : 'border-slate-600/25 bg-slate-950/70'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sky-300 text-xs sm:text-sm">
                      {m.user.username}
                      {m.user.role === 'ADMIN' && (
                        <span className="ml-1.5 rounded bg-amber-400/20 border border-amber-400/40 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-300">
                          MOD
                        </span>
                      )}
                    </span>
                    <span className="text-[10px] text-slate-400 tabular-nums-strict">
                      {formatChatTime(m.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-100 break-words leading-relaxed">{m.body}</p>
                </article>
              ))
            )}
            <div ref={endRef} />
          </div>

          <footer className="border-t border-slate-600/35 bg-slate-900/90 p-3 sm:p-4 space-y-2">
            {feedback && (
              <div
                role="alert"
                className={cn(
                  'flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-semibold',
                  feedback.tone === 'err'
                    ? 'border-red-400/40 bg-red-950/60 text-red-200'
                    : 'border-emerald-400/40 bg-emerald-950/60 text-emerald-200'
                )}
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{feedback.text}</span>
              </div>
            )}

            {user ? (
              <div className="space-y-1">
                <form onSubmit={handleSend} aria-busy={sending} className="flex items-center gap-2">
                  <Input
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    maxLength={280}
                    placeholder="Share your reaction to the live match..."
                    aria-label="Chat message"
                    disabled={sending}
                  />
                  <Button type="submit" disabled={sending || !body.trim()} className="shrink-0">
                    <Send className="h-4 w-4" />
                    <span className="hidden sm:inline">{sending ? 'Sending...' : 'Send'}</span>
                  </Button>
                </form>
                <p className="text-right text-[10px] text-slate-400 tabular-nums-strict">
                  {body.length}/280
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-slate-200">
                <span>Sign in with a fan account to post messages in live chat.</span>
                <Button asChild size="sm">
                  <Link to="/login">Sign In</Link>
                </Button>
              </div>
            )}
          </footer>
        </section>
      </main>
    </StadiumBackdrop>
  );
}

