import { beforeEach, expect, it, vi } from "vitest";
import { addUsage, recordUsage, usageRow } from "@/lib/model-usage";

const mocks = vi.hoisted(() => ({ insert: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/hevy-connection", () => ({ storage: () => ({ from: () => ({ insert: mocks.insert }) }) }));

const user = "00000000-0000-4000-8000-000000000001";
const step = (noCache: number, read: number, write: number, output: number) => ({
  inputTokens: noCache + read + write,
  inputTokenDetails: { noCacheTokens: noCache, cacheReadTokens: read, cacheWriteTokens: write },
  outputTokens: output,
});

beforeEach(() => { vi.resetAllMocks(); });

it("adds up the steps of one answer", () => {
  expect(addUsage([step(300, 0, 4000, 20), step(50, 4000, 300, 30)])).toEqual(step(350, 4000, 4300, 50));
});

it("derives uncached input when the provider reports only totals", () => {
  const usage = { inputTokens: 900, inputTokenDetails: { noCacheTokens: undefined, cacheReadTokens: 600, cacheWriteTokens: undefined }, outputTokens: undefined };
  expect(usageRow({ userId: user, purpose: "summary", model: "m", usage })).toEqual({
    user_id: user, conversation_id: null, purpose: "summary", model: "m", steps: 1,
    uncached_input_tokens: 300, cache_read_tokens: 600, cache_write_tokens: 0, output_tokens: 0,
  });
});

it("keeps the usage without its chat link when the chat was deleted meanwhile", async () => {
  mocks.insert.mockResolvedValueOnce({ error: { code: "23503" } }).mockResolvedValueOnce({ error: null });
  const conversationId = "00000000-0000-4000-8000-000000000002";
  await recordUsage({ userId: user, purpose: "summary", model: "m", usage: step(1, 0, 0, 1), conversationId });
  expect(mocks.insert.mock.calls.map(call => call[0].conversation_id)).toEqual([conversationId, null]);
});

it("never fails the caller when the log cannot be written", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.insert.mockResolvedValue({ error: { code: "42501" } });
  await expect(recordUsage({ userId: user, purpose: "chat", model: "m", usage: step(1, 0, 0, 1) })).resolves.toBeUndefined();
  mocks.insert.mockRejectedValue(new TypeError("fetch failed"));
  await expect(recordUsage({ userId: user, purpose: "chat", model: "m", usage: step(1, 0, 0, 1) })).resolves.toBeUndefined();
  expect(console.error).toHaveBeenCalledTimes(2);
});
