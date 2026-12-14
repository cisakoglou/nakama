import { beforeEach, expect, it, vi } from "vitest";
import { refreshChatSummary } from "@/lib/chat-summary";
import type { SavedMessage } from "@/lib/conversation-types";

const mocks = vi.hoisted(() => ({ generateText: vi.fn(), saveSummary: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("ai", async (original) => ({ ...await original<typeof import("ai")>(), generateText: mocks.generateText }));

const id = "00000000-0000-4000-8000-000000000001";
const messages: SavedMessage[] = Array.from({ length: 30 }, (_, index) => ({
  id: `m${index}`, role: index % 2 === 0 ? "user" : "assistant", content: `message ${index}`,
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.generateText.mockResolvedValue({ text: "  The user wants a 100 kg squat by May.  ", usage: { outputTokens: 12 } });
  mocks.saveSummary.mockResolvedValue(undefined);
});

it("folds messages that left the window into the summary and saves it conditionally", async () => {
  const onUsage = vi.fn();
  const saved = await refreshChatSummary({ saveSummary: mocks.saveSummary }, { id, summary: "", summary_through: null }, messages, onUsage);
  expect(saved).toBe(true);
  expect(onUsage).toHaveBeenCalledWith({ outputTokens: 12 });
  const prompt = JSON.parse(mocks.generateText.mock.calls[0][0].prompt);
  expect(prompt).toEqual({
    previousSummary: "",
    newMessages: messages.slice(0, 10).map(({ role, content }) => ({ role, content })),
  });
  expect(mocks.saveSummary).toHaveBeenCalledWith(id, "The user wants a 100 kg squat by May.", "m9", null);
});

it("does nothing while the chat still fits", async () => {
  expect(await refreshChatSummary({ saveSummary: mocks.saveSummary }, { id, summary: "", summary_through: null }, messages.slice(0, 28)))
    .toBe(false);
  expect(mocks.generateText).not.toHaveBeenCalled();
});

it("does not save an empty summary", async () => {
  mocks.generateText.mockResolvedValue({ text: "   " });
  await expect(refreshChatSummary({ saveSummary: mocks.saveSummary }, { id, summary: "", summary_through: null }, messages))
    .rejects.toThrow("empty");
  expect(mocks.saveSummary).not.toHaveBeenCalled();
});
