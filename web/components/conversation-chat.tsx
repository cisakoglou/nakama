"use client";

import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport, lastAssistantMessageIsCompleteWithApprovalResponses,
} from "ai";
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { z } from "zod";
import {
  CHAT_MESSAGE_LIMIT, conversationBusy, conversationResponseSchema, restoredMessages, type Conversation,
} from "@/lib/conversation-types";
import { readApiResponse } from "@/lib/api-response";
import { BrandMark } from "@/components/brand-lockup";
import { CoachingText } from "@/components/coaching-text";
import { ToolActivity } from "@/components/tool-activity";
import { knownExerciseNames, knownRoutines, type Units } from "@/lib/routine-preview";
import { TrainingLoader } from "@/components/training-loader";
import { useChatDraft } from "@/components/use-chat-draft";
import { isWorkoutReport } from "@/lib/report-notices";

const REPORT_REPLIES = [
  ["Felt strong 💪", "That one felt strong 💪"],
  ["Tough day 😮‍💨", "Honestly, that was a tough day."],
  ["Plan my next session", "Can you help me plan my next session based on this workout?"],
] as const;

// Browsers report a dropped connection (app suspended, network lost) as a TypeError from fetch or the body reader.
function connectionLost(error: Error) {
  return error instanceof TypeError || error.name === "TypeError";
}

export function ConversationChat({ initial, userId, units, onSaved, onBusy, flushRef, navigating, onReopen, onSettled, onResume }: {
  initial: Conversation; userId: string; units: Units; onSaved: () => void;
  onBusy: (busy: boolean) => void; flushRef: MutableRefObject<() => Promise<boolean>>;
  navigating: boolean;
  onReopen: () => void;
  /** The server-side answer this chat was showing has finished or stopped. */
  onSettled: (conversation: Conversation) => void;
  /** The live stream was lost; reload the saved chat, whose answer keeps going on the server. */
  onResume: () => void;
}) {
  const revision = useRef(initial.revision);
  const accepted = useRef(false);
  const submitted = useRef("");
  const cancelled = useRef(false);
  const [sending, setSending] = useState(false);
  const [queued, setQueued] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [recovered] = useState(initial.messages.length > 0);
  const draftRef = useRef<ReturnType<typeof useChatDraft> | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(initial.messages.length !== 1 || !isWorkoutReport(initial));
  const [showLatest, setShowLatest] = useState(false);
  const { messages, setMessages, sendMessage, status, error, stop, addToolApprovalResponse } = useChat({
    id: initial.id,
    messages: restoredMessages(initial.messages),
    transport: new DefaultChatTransport({
      api: "/api/chat",
      prepareSendMessagesRequest: ({ messages }) => ({
        body: { conversationId: initial.id, revision: revision.current, draftVersion: draftRef.current?.version.current, message: messages.at(-1) },
      }),
      fetch: async (url, init) => {
        const response = await fetch(url, init);
        if (!response.ok) {
          const parsed = z.object({ error: z.string() }).safeParse(await response.json());
          throw new Error(parsed.success ? parsed.data.error : "Your Nakama could not start responding.");
        }
        const headers = z.object({
          revision: z.coerce.number().int().positive(),
          draftVersion: z.coerce.number().int().positive(),
        }).parse({ revision: response.headers.get("X-Chat-Revision"), draftVersion: response.headers.get("X-Chat-Draft-Version") });
        accepted.current = true;
        revision.current = headers.revision;
        draftRef.current?.accepted(headers.draftVersion, submitted.current !== "");
        return response;
      },
    }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onFinish: () => { onSaved(); },
    onError: (failure) => {
      if (accepted.current && connectionLost(failure)) { onResume(); return; }
      if (!accepted.current && submitted.current) {
        const text = submitted.current;
        draftRef.current?.setInput(text);
        // The message was not accepted, so its bubble would otherwise be sent twice on retry.
        setMessages((current) => current.at(-1)?.role === "user" ? current.slice(0, -1) : current);
        if (connectionLost(failure) && !navigator.onLine) setQueued(true);
      }
      onSaved();
    },
  });
  const busy = sending || status === "submitted" || status === "streaming";
  const draft = useChatDraft(initial, userId, busy || navigating);
  draftRef.current = draft;
  const locked = conversationBusy(initial);
  const full = messages.length >= CHAT_MESSAGE_LIMIT - 1;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const callbacks = useRef({ onSettled, onResume, stop });
  callbacks.current = { onSettled, onResume, stop };
  const latest = messages[messages.length - 1];
  const exerciseNames = useMemo(() => knownExerciseNames(messages), [messages]);
  const routines = useMemo(() => knownRoutines(messages), [messages]);
  const hasResponseText = latest?.role === "assistant" && latest.parts.some((part) => part.type === "text" && part.text.trim());
  const waitingForResponse = (busy || locked) && !hasResponseText;
  useEffect(() => { onBusy(busy); return () => onBusy(false); }, [busy, onBusy]);
  useEffect(() => {
    flushRef.current = draft.flush;
    return () => { flushRef.current = async () => true; };
  }, [draft.flush, flushRef]);
  useEffect(() => {
    if (following.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [messages, busy]);
  useEffect(() => {
    const element = bottom.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (following.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
    });
    if (scroller.current?.firstElementChild) observer.observe(scroller.current.firstElementChild);
    return () => observer.disconnect();
  }, []);
  useEffect(() => () => { void stop(); }, [stop]);

  // The answer is being written on the server (this device left mid-answer, or another device asked):
  // show its saved progress until it finishes.
  useEffect(() => {
    if (!locked) return;
    let disposed = false;
    let timer = 0;
    const poll = async () => {
      try {
        const response = await fetch(`/api/conversations/${initial.id}`, { cache: "no-store" });
        const { conversation } = await readApiResponse(response, conversationResponseSchema);
        if (disposed) return;
        if (!conversationBusy(conversation)) { callbacks.current.onSettled(conversation); return; }
        setMessages(restoredMessages(conversation.messages));
        timer = window.setTimeout(() => { void poll(); }, 1500);
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        if (!disposed) timer = window.setTimeout(() => { void poll(); }, 5000);
      }
    };
    timer = window.setTimeout(() => { void poll(); }, 1000);
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [locked, initial.id, setMessages]);

  // Back after a while with an answer still streaming: the connection may be stale, so follow the saved
  // progress instead. The server keeps writing the answer either way.
  useEffect(() => {
    let hiddenAt = 0;
    const change = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
      if (!hiddenAt || Date.now() - hiddenAt < 3000 || !busyRef.current || !accepted.current) return;
      void callbacks.current.stop();
      callbacks.current.onResume();
    };
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);

  const sendRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (!queued) return;
    const online = () => { setQueued(false); void sendRef.current(); };
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [queued]);

  async function stopResponse() {
    cancelled.current = true;
    setStopping(true);
    try {
      await fetch("/api/chat/stop", {
        method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
        body: JSON.stringify({ conversationId: initial.id }),
      });
    } catch (error) {
      if (!(error instanceof Error)) throw error; // The run still ends at its time limit.
    } finally {
      setStopping(false);
      void stop();
    }
  }

  async function send(reply?: string) {
    const input = reply ?? draft.input;
    if (busy || navigating || locked || !draft.ready || !input.trim() || full) return;
    if (!navigator.onLine) {
      if (reply) draft.setInput(reply);
      setQueued(true);
      return;
    }
    setQueued(false);
    cancelled.current = false;
    setSending(true);
    try {
      if (!await draft.flush() || cancelled.current) return;
      accepted.current = false;
      submitted.current = input;
      const text = input.trim();
      draft.setInput("");
      following.current = true;
      setShowLatest(false);
      await sendMessage({ text });
    } finally { setSending(false); }
  }

  sendRef.current = send;

  async function approve(id: string, approved: boolean) {
    if (busy || navigating) return;
    cancelled.current = false;
    setSending(true);
    try {
      if (!await draft.flush() || cancelled.current) return;
      accepted.current = false;
      submitted.current = "";
      await addToolApprovalResponse({ id, approved });
    } finally { setSending(false); }
  }

  return (
    <>
      <div ref={scroller} className="conversation-scroll min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6"
        onScroll={(event) => {
          const node = event.currentTarget;
          following.current = node.scrollHeight - node.scrollTop - node.clientHeight < 100;
          setShowLatest(!following.current);
        }}><div className="conversation-content space-y-6">
        {messages.length === 0 && <div className="welcome-space">
          <div className="training-hero">
            <p className="eyebrow">THE WORK IS YOURS. WE’RE IN YOUR CORNER.</p>
            <h2>A little direction.<br /><span>A stronger you.</span></h2>
            <p className="hero-description">Your workouts tell a story. Turn it into a stronger next session.</p>
            <div className="hero-orbit" aria-hidden="true"><i /><i /><i /><BrandMark className="hero-companion-mark" /></div>
            <div className="hero-bottom"><span>NAKAMA / YOUR COMPANION</span><span>IN YOUR CORNER</span></div>
          </div>
          <p className="eyebrow mb-3 mt-7">Find your starting point</p>
          <div className="starter-grid">
            {[
              ["01", "Find my momentum", "How has my training progressed over my last few sessions?"],
              ["02", "Plan my next session", "What should I aim for in my next workout?"],
              ["03", "Build something new", "Help me plan a routine around my goals and schedule."],
            ].map(([number, title, prompt]) => <button key={number} type="button"
              disabled={busy || navigating || locked || !draft.ready}
              onClick={() => { draft.setInput(prompt); document.getElementById("chat-input")?.focus(); }} className="starter-card">
              <span className="starter-number">{number} <span>↗</span></span><strong>{title}</strong><span>{prompt}</span>
            </button>)}
          </div>
        </div>}
        {messages.map((message) => <div key={message.id} className={`message-group space-y-3 ${message.role}`}>
          {message.role === "assistant" && <p className="message-author"><BrandMark className="message-author-mark" /> Nakama</p>}
          {message.parts.map((part, index) => {
            if (part.type === "text" && part.text) return (
              <div key={index} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[90%] whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-sm leading-6 ${
                  message.role === "user" ? "user-bubble" : "assistant-bubble"
                }`}>{message.role === "assistant" ? <CoachingText text={part.text} /> : part.text}</div>
              </div>
            );
            return null;
          })}
          <ToolActivity parts={message.parts} busy={busy && message.id === latest?.id} disabled={busy || navigating}
            onApprove={(id, approved) => { void approve(id, approved); }} units={units} names={exerciseNames} routines={routines} />
        </div>)}
        {isWorkoutReport(initial) && messages.length === 1 && !busy && !locked && !queued && !draft.input.trim() && draft.ready
          && <div className="report-replies" role="group" aria-label="Quick replies">
            {REPORT_REPLIES.map(([label, text]) => <button key={label} type="button" disabled={navigating}
              onClick={() => { void send(text); }}>{label}</button>)}
          </div>}
        {waitingForResponse && <TrainingLoader responding label="Getting into your question" />}
        {busy && hasResponseText && <p role="status" className="text-xs text-ink-muted">Response in progress<span className="stream-dot" aria-hidden="true"> ●</span></p>}
        {locked && <div role="status" className="text-sm text-ink-muted">
          <p>Nakama is still working on this answer<span className="stream-dot" aria-hidden="true"> ●</span></p>
          <p className="mt-1 text-xs">You can leave the app; the answer will be here when you come back.</p>
        </div>}
        {queued && <div role="status" className="rounded-xl border border-line bg-canvas p-4 text-sm text-ink-muted">
          <p>You’re offline. Your message will send as soon as you’re back online.</p>
          <button onClick={() => setQueued(false)} className="mt-2 min-h-11 underline">Don’t send</button>
        </div>}
        {!locked && initial.status !== "ready" && <p role="status" className="text-sm text-ink-muted">
          The previous response was interrupted. Check Hevy before repeating a change; actions are not automatically retried.
        </p>}
        {recovered && <p className="text-xs text-ink-muted">Restored conversation text. Previous tool results and approvals are not restored or replayed.</p>}
        {((error && !queued) || draft.error || draft.storageError) && <div role="alert" className="rounded-xl border border-error-line bg-error-soft p-4 text-sm text-on-error-soft">
          <p>{(queued ? null : error?.message) ?? draft.error ?? draft.storageError}</p>
          {error && <button disabled={busy || navigating} onClick={onReopen} className="mt-2 mr-4 min-h-11 underline">Reload saved chat</button>}
          {(draft.error || draft.recoveryBlocked) && <button disabled={busy || navigating || draft.saving}
            onClick={() => { void draft.useSaved(); }} className="mt-2 min-h-11 underline">Use saved draft</button>}
        </div>}
        <div ref={bottom} />
      </div></div>
      {showLatest && <div className="latest-bar"><button onClick={() => {
        following.current = true; setShowLatest(false);
        if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
      }}>↓ Back to latest</button></div>}
      <footer className="chat-composer shrink-0 border-t border-line bg-surface px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
        <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="flex items-end gap-3">
          <label htmlFor="chat-input" className="sr-only">Message your Nakama</label>
          <textarea id="chat-input" value={draft.input} onChange={(event) => draft.setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault(); event.currentTarget.form?.requestSubmit();
              }
            }}
            rows={2} maxLength={8000} disabled={busy || navigating || locked || !draft.ready || full}
            placeholder="What’s your next move?"
            className="min-w-0 flex-1 resize-none rounded-xl border border-line bg-canvas px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-focus disabled:opacity-50"
          />
          <button type="submit" disabled={busy || navigating || locked || !draft.ready || !draft.input.trim() || full}
            className="min-h-12 rounded-xl bg-brand px-4 text-sm font-semibold disabled:opacity-50" aria-label="Send message">↑</button>
        </form>
        <div className="mt-3 flex items-center justify-between gap-3 text-xs text-ink-muted">
          <p>{draft.saving ? "Saving draft..." : "Conversations are private to your account."}</p>
          {(busy || locked) && <button disabled={stopping} onClick={() => { void stopResponse(); }}
            className="min-h-11 shrink-0 underline disabled:opacity-50">{stopping ? "Stopping…" : "Stop response"}</button>}
        </div>
        {full && <p className="mt-2 text-sm text-ink-muted">This chat has reached its length limit. Start a new chat to keep going.</p>}
      </footer>
    </>
  );
}
