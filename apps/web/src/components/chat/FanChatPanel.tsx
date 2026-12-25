import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Send, ShieldCheck, MessageSquare } from 'lucide-react';
import type { ChatMessageDTO } from '@krikbuzz/shared';
import { apiRequest, ApiClientError } from '@/api/client';
import { sendSocketChatMessage } from '@/socket/socket-manager';
import { useAuthStore } from '@/store/auth.store';
import { useMatchStore } from '@/store/match.store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatChatTime } from '@/lib/utils';

export function FanChatPanel({
  matchId,
  messages,
}: {
  matchId: string;
  messages: ChatMessageDTO[];
}) {
  const user = useAuthStore((s) => s.user);
  const appendChatMessage = useMatchStore((s) => s.appendChatMessage);
  const showToast = useMatchStore((s) => s.showToast);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = body.trim();
    if (!trimmed || !user) return;

    setBody('');
    // Prefer real-time Socket.IO send; fall back cleanly to REST if disconnected
    const sentViaSocket = sendSocketChatMessage(matchId, trimmed);
    if (sentViaSocket) return;

    setSending(true);
    try {
      const msg = await apiRequest<ChatMessageDTO>(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        body: JSON.stringify({ body: trimmed }),
      });
      appendChatMessage(msg);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Message rejected';
      showToast(msg, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-[480px] lg:h-[540px] flex-col overflow-hidden rounded-lg border border-slate-500/25 bg-slate-950/75">
      <div className="flex items-center justify-between border-b border-slate-600/30 bg-slate-900/80 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-sky-400" />
          <span className="font-display text-base font-bold uppercase tracking-wider text-white">
            Live Fan Chat
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
          <ShieldCheck className="h-3 w-3" />
          AI Moderated
        </span>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto broadcast-scroll p-3">
        {messages.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">
            Be the first fan to cheer in this match!
          </p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="rounded-md bg-slate-900/70 px-2.5 py-1.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sky-300">
                  {m.user.username}
                  {m.user.role === 'ADMIN' && (
                    <span className="ml-1.5 rounded bg-amber-400/20 px-1 py-0.2 text-[9px] font-bold uppercase text-amber-300">
                      MOD
                    </span>
                  )}
                </span>
                <span className="text-[10px] text-slate-500 tabular-nums-strict">
                  {formatChatTime(m.createdAt)}
                </span>
              </div>
              <p className="mt-0.5 text-slate-100 break-words">{m.body}</p>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-slate-600/30 bg-slate-900/80 p-2.5">
        {user ? (
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <Input
              value={body}
              onChange={(e) => setBody(e.target.value)}
              maxLength={280}
              placeholder="React to the delivery..."
              aria-label="Chat message"
              className="h-9 text-xs sm:text-sm"
            />
            <Button type="submit" size="icon" disabled={sending || !body.trim()} aria-label="Send message">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
            <span>Sign in to chat with live fans.</span>
            <Button asChild size="sm">
              <Link to="/login">Sign In</Link>
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

