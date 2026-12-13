"use client";

import { useLayoutEffect, useRef } from "react";
import { BrandMark } from "@/components/brand-lockup";
import { CoachingText } from "@/components/coaching-text";
import { TrainingLoader } from "@/components/training-loader";
import type { Conversation } from "@/lib/conversation-types";
import { isWorkoutReport } from "@/lib/report-notices";

/** The last saved copy of a chat, shown read-only while the live chat loads. */
export function ConversationPreview({ conversation }: { conversation: Conversation }) {
  const scroller = useRef<HTMLDivElement>(null);
  const following = conversation.messages.length !== 1 || !isWorkoutReport(conversation);
  useLayoutEffect(() => {
    if (following && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [following, conversation.messages]);

  return (
    <>
      <div ref={scroller} aria-busy="true" className="conversation-scroll min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6"><div className="conversation-content space-y-6">
        {conversation.messages.length === 0 && <TrainingLoader label="Opening your training space" />}
        {conversation.messages.map((message) => <div key={message.id} className={`message-group space-y-3 ${message.role}`}>
          {message.role === "assistant" && <p className="message-author"><BrandMark className="message-author-mark" /> Nakama</p>}
          <div className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[90%] whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-sm leading-6 ${
              message.role === "user" ? "user-bubble" : "assistant-bubble"
            }`}>{message.role === "assistant" ? <CoachingText text={message.content} /> : message.content}</div>
          </div>
        </div>)}
      </div></div>
      <footer className="chat-composer shrink-0 border-t border-line bg-surface px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
        <div className="flex items-end gap-3">
          <textarea aria-label="Message your Nakama" rows={2} disabled placeholder="Syncing your latest messages…"
            className="min-w-0 flex-1 resize-none rounded-xl border border-line bg-canvas px-4 py-3 text-base disabled:opacity-50" />
          <button type="button" disabled className="min-h-12 rounded-xl bg-brand px-4 text-sm font-semibold disabled:opacity-50" aria-label="Send message">↑</button>
        </div>
        <p className="mt-3 text-xs text-ink-muted">Conversations are private to your account.</p>
      </footer>
    </>
  );
}
