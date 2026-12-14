import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { CHAT_WINDOW, modelView, summaryDue, windowStart, withIncoming } from "@/lib/chat-window";
import type { SavedMessage } from "@/lib/conversation-types";

function chat(length: number): SavedMessage[] {
  return Array.from({ length }, (_, index) => ({
    id: `m${index}`, role: index % 2 === 0 ? "user" : "assistant", content: `message ${index}`,
  }));
}
const ids = (messages: readonly { id: string }[]) => messages.map((message) => message.id);

describe("windowStart", () => {
  it("keeps short chats whole and starts long ones on a user message", () => {
    expect(windowStart(chat(CHAT_WINDOW))).toBe(0);
    expect(windowStart(chat(31))).toBe(12);
    expect(windowStart(chat(32))).toBe(12);
  });

  it("looks further back when the recent messages have no user message", () => {
    const messages = [...chat(10), ...Array.from({ length: 25 }, (_, index) => ({ id: `a${index}`, role: "assistant" }))];
    expect(windowStart(messages)).toBe(8);
  });
});

describe("modelView", () => {
  it("sends the whole chat until a summary exists", () => {
    expect(modelView(chat(25), "", null)).toEqual({ summary: "", messages: chat(25) });
  });

  it("replaces summarised messages with the summary", () => {
    const view = modelView(chat(40), "Squat goal 100 kg", "m19");
    expect(view.summary).toBe("Squat goal 100 kg");
    expect(ids(view.messages)).toEqual(ids(chat(40).slice(20)));
  });

  it("includes messages a lagging summary misses, up to one extra window", () => {
    expect(ids(modelView(chat(40), "Older notes", "m9").messages)).toEqual(ids(chat(40).slice(10)));
    expect(ids(modelView(chat(100), "", null).messages)).toEqual(ids(chat(100).slice(60)));
  });

  it("ignores a summary whose last message is no longer in the chat", () => {
    expect(modelView(chat(10), "Stale", "gone").summary).toBe("");
  });
});

describe("summaryDue", () => {
  it("waits until enough messages have left the window", () => {
    expect(summaryDue(chat(28), "", null)).toBeNull();
    expect(summaryDue(chat(29), "", null)).toEqual({ previous: "", messages: chat(10), through: "m9" });
    expect(summaryDue(chat(38), "Notes", "m9")).toBeNull();
    expect(summaryDue(chat(50), "Notes", "m9")).toEqual({ previous: "Notes", messages: chat(30).slice(10), through: "m29" });
  });

  it("catches up a far-behind summary from its oldest messages, a bounded batch at a time", () => {
    expect(summaryDue(chat(150), "", null)).toEqual({ previous: "", messages: chat(60), through: "m59" });
    expect(summaryDue(chat(100), "Notes", "m9")?.messages).toEqual(chat(70).slice(10));
  });
});

describe("withIncoming", () => {
  const saved = chat(2);
  const user: UIMessage = { id: "new", role: "user", parts: [{ type: "text", text: "Next?" }] };
  const approval: UIMessage = { id: "m1", role: "assistant", parts: [{ type: "text", text: "message 1" }] };

  it("appends a new user message to the saved chat", () => {
    expect(ids(withIncoming(saved, user) ?? [])).toEqual(["m0", "m1", "new"]);
  });

  it("swaps the saved text of an answer for the browser's copy with its tool approvals", () => {
    const merged = withIncoming(saved, approval);
    expect(ids(merged ?? [])).toEqual(["m0", "m1"]);
    expect(merged?.at(-1)).toBe(approval);
    expect(ids(withIncoming(chat(1), { ...approval, id: "tools-only" }) ?? [])).toEqual(["m0", "tools-only"]);
  });

  it("refuses messages that do not follow the saved chat", () => {
    expect(withIncoming(saved, { ...user, id: "m0" })).toBeNull();
    expect(withIncoming(saved, { ...approval, id: "m0" })).toBeNull();
    expect(withIncoming(saved, { ...approval, id: "other" })).toBeNull();
    expect(withIncoming(chat(1), { ...approval, id: "m0" })).toBeNull();
  });
});
