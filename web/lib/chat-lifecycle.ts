import { HevyConnectionError } from "@/lib/hevy-connection";

type Run = { controller: AbortController; conversationId: string; watchedAt: number };

const active = new Map<string, Set<Run>>();
const WATCH_WINDOW_MS = 10_000;

export function registerChat(userId: string, conversationId: string) {
  if (active.has(userId) || active.size >= 20) {
    throw new HevyConnectionError(429, "Your Nakama is already responding. Let it finish or try again shortly.");
  }
  const run: Run = { controller: new AbortController(), conversationId, watchedAt: 0 };
  const sessions = new Set([run]);
  active.set(userId, sessions);
  return {
    controller: run.controller,
    /** True when the app polled this run recently, so a "ready" notification would be redundant. */
    watched: () => Date.now() - run.watchedAt < WATCH_WINDOW_MS,
    release() {
      sessions.delete(run);
      if (sessions.size === 0 && active.get(userId) === sessions) active.delete(userId);
    },
  };
}

export function stopChat(userId: string, conversationId: string) {
  let stopped = false;
  for (const run of active.get(userId) ?? []) {
    if (run.conversationId !== conversationId) continue;
    run.controller.abort();
    stopped = true;
  }
  return stopped;
}

export function watchChat(userId: string, conversationId: string) {
  for (const run of active.get(userId) ?? []) {
    if (run.conversationId === conversationId) run.watchedAt = Date.now();
  }
}

export function disconnectChats(userId: string) {
  const sessions = active.get(userId);
  if (!sessions) return;
  for (const run of sessions) run.controller.abort();
}
