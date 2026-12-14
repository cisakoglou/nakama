// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Conversation } from "@/lib/conversation-types";
import { ConversationChat } from "./conversation-chat";

const mocks = vi.hoisted(() => ({ sendMessage: vi.fn(), setInput: vi.fn(), input: "" }));

vi.mock("@ai-sdk/react", async () => {
  const { useState } = await import("react");
  return {
    useChat: ({ messages: initial }: { messages: unknown[] }) => {
      const [messages, setMessages] = useState(initial);
      return { messages, setMessages, sendMessage: mocks.sendMessage, status: "ready", error: undefined, stop: vi.fn(), addToolApprovalResponse: vi.fn() };
    },
  };
});
vi.mock("@/components/use-chat-draft", () => ({
  useChatDraft: () => ({
    input: mocks.input, setInput: mocks.setInput, ready: true, error: null, storageError: null, saving: false,
    version: { current: 1 }, flush: async () => true, accepted: vi.fn(), useSaved: vi.fn(), recoveryBlocked: false,
  }),
}));

const time = "2026-11-12T10:00:00.000Z";
function chat(firstMessageId: string): Conversation {
  return {
    id: "00000000-0000-4000-8000-0000000000c1", user_id: "00000000-0000-4000-8000-000000000001", title: "Workout report: Legs",
    messages: [{ id: firstMessageId, role: "assistant", content: "## Legs\n\n### From your Nakama\n\nSolid, steady session 👊" }],
    draft: "", draft_version: 1, revision: 1, status: "ready", run_id: null, run_expires_at: null, created_at: time, updated_at: time,
    summary: "", summary_through: null,
  };
}
function show(initial: Conversation) {
  return render(<ConversationChat initial={initial} userId={initial.user_id} units="kg" onSaved={() => {}} onBusy={() => {}}
    flushRef={{ current: async () => true }} navigating={false} onReopen={() => {}} onSettled={() => {}} onResume={() => {}} />);
}

beforeEach(() => {
  mocks.input = "";
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

describe("workout report quick replies", () => {
  it("offers replies under an unanswered report and sends the chosen one", async () => {
    show(chat("workout-report-w1"));
    const replies = screen.getByRole("group", { name: "Quick replies" });
    expect(replies.textContent).toContain("Tough day");
    await userEvent.click(screen.getByRole("button", { name: "Tough day 😮‍💨" }));
    await waitFor(() => expect(mocks.sendMessage).toHaveBeenCalledWith({ text: "Honestly, that was a tough day." }));
  });

  it("stays out of the way of ordinary chats and of a reply the user is already typing", () => {
    show(chat("message-1"));
    expect(screen.queryByRole("group", { name: "Quick replies" })).toBeNull();
    cleanup();
    mocks.input = "It felt heavy";
    show(chat("workout-report-w1"));
    expect(screen.queryByRole("group", { name: "Quick replies" })).toBeNull();
  });
});
