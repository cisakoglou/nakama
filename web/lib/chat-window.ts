import type { UIMessage } from "ai";
import { restoredMessages, type SavedMessage } from "@/lib/conversation-types";

/** Recent messages the model always sees in full. */
export const CHAT_WINDOW = 20;
/** Older messages that must pile up outside the window before the summary is updated. */
export const SUMMARY_BATCH = 10;

type Entry = { id: string; role: string };

/** Where the recent window starts: the first user message among the last `CHAT_WINDOW`. */
export function windowStart(messages: readonly Entry[]) {
  const earliest = Math.max(0, messages.length - CHAT_WINDOW);
  if (earliest === 0) return 0;
  for (let index = earliest; index < messages.length; index += 1) {
    if (messages[index].role === "user") return index;
  }
  for (let index = earliest - 1; index > 0; index -= 1) {
    if (messages[index].role === "user") return index;
  }
  return 0;
}

/** How many leading messages the summary covers; 0 when there is none or it no longer matches the chat. */
function covered(messages: readonly Entry[], summary: string, through: string | null) {
  if (!summary || !through) return 0;
  return messages.findIndex((message) => message.id === through) + 1;
}

/**
 * What the model sees: the summary of older messages, then the messages it does not cover. A lagging summary
 * leaves a gap before the window, which is included up to one extra window so a failing summary stays bounded.
 */
export function modelView<T extends Entry>(messages: readonly T[], summary: string, through: string | null) {
  const done = covered(messages, summary, through);
  const start = windowStart(messages);
  let from = Math.max(Math.min(done, start), start - CHAT_WINDOW);
  while (from < start && messages[from].role !== "user") from += 1;
  return { summary: done > 0 ? summary : "", messages: messages.slice(from) };
}

/** The messages to fold into the summary, once enough of them have left the window. */
export function summaryDue(messages: readonly SavedMessage[], summary: string, through: string | null) {
  const done = covered(messages, summary, through);
  const start = windowStart(messages);
  if (start - done < SUMMARY_BATCH) return null;
  // Oldest backlog first, bounded per update; later updates catch up on the rest.
  const end = Math.min(start, done + 3 * CHAT_WINDOW);
  return { previous: done > 0 ? summary : "", messages: messages.slice(done, end), through: messages[end - 1].id };
}

/**
 * Adds the browser's latest message to the saved chat. A user message must be new; an assistant message
 * (a tool approval) replaces its saved text-only copy or follows the last user message. Returns null when the
 * message does not fit the saved chat.
 */
export function withIncoming(saved: readonly SavedMessage[], incoming: UIMessage): UIMessage[] | null {
  const history = restoredMessages([...saved]);
  const last = saved.at(-1);
  if (incoming.role === "user") {
    return saved.some((message) => message.id === incoming.id) ? null : [...history, incoming];
  }
  if (incoming.role !== "assistant") return null;
  if (last?.id === incoming.id && last.role === "assistant") return [...history.slice(0, -1), incoming];
  if (last?.role === "user" && !saved.some((message) => message.id === incoming.id)) return [...history, incoming];
  return null;
}
