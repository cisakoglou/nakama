import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolExecutionOptions } from "ai";
import { createMemoryTools } from "./memory-tools";

vi.mock("server-only", () => ({}));

const userId = "00000000-0000-4000-8000-000000000001";
const conversationId = "00000000-0000-4000-8000-000000000002";
const memoryId = "00000000-0000-4000-8000-000000000003";
const options = { toolCallId: "call", messages: [] } as unknown as ToolExecutionOptions;

const mocks = vi.hoisted(() => ({ insert: vi.fn(), del: vi.fn(), maybeSingle: vi.fn(), eq: vi.fn() }));

function client() {
  const chain = { eq: mocks.eq, select: () => chain, maybeSingle: mocks.maybeSingle };
  mocks.eq.mockReturnValue(chain);
  mocks.del.mockReturnValue(chain);
  return { from: () => ({ insert: mocks.insert, delete: mocks.del }) } as never;
}

beforeEach(() => vi.resetAllMocks());

describe("memory tools", () => {
  it("saves a trimmed memory linked to the current chat", async () => {
    mocks.insert.mockResolvedValue({ error: null });
    const { remember } = createMemoryTools(client(), userId, conversationId, () => true);
    const result = await remember.execute!({ kind: "goal", content: "  Running a 10k in March  " }, options);
    expect(mocks.insert).toHaveBeenCalledWith({
      user_id: userId, kind: "goal", content: "Running a 10k in March", source_conversation_id: conversationId,
    });
    expect(result).toEqual({ saved: true, kind: "goal", content: "Running a 10k in March" });
  });

  it("refuses to save or forget when memory is off", async () => {
    const { remember, forget } = createMemoryTools(client(), userId, conversationId, () => false);
    expect(await remember.execute!({ kind: "goal", content: "Run a 10k" }, options)).toMatchObject({ saved: false });
    expect(await forget.execute!({ id: memoryId }, options)).toMatchObject({ removed: false });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.del).not.toHaveBeenCalled();
  });

  it("explains a full memory instead of failing the chat", async () => {
    mocks.insert.mockResolvedValue({ error: { code: "P0001" } });
    const { remember } = createMemoryTools(client(), userId, conversationId, () => true);
    expect(await remember.execute!({ kind: "other", content: "Likes mornings" }, options))
      .toEqual({ saved: false, message: "Memory is full. Ask the user to remove older memories in Settings." });
  });

  it("reports memory as off when the database rejects a save after it was turned off", async () => {
    mocks.insert.mockResolvedValue({ error: { code: "42501" } });
    const { remember } = createMemoryTools(client(), userId, conversationId, () => true);
    expect(await remember.execute!({ kind: "goal", content: "Run a 10k" }, options))
      .toEqual({ saved: false, message: "Memory is turned off. The user can turn it on in Settings." });
  });

  it("forgets only the user's own memory and reports what was removed", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { content: "Sore left knee" }, error: null });
    const { forget } = createMemoryTools(client(), userId, conversationId, () => true);
    expect(await forget.execute!({ id: memoryId }, options)).toEqual({ removed: true, content: "Sore left knee" });
    expect(mocks.eq).toHaveBeenCalledWith("user_id", userId);
    expect(mocks.eq).toHaveBeenCalledWith("id", memoryId);
  });
});
