import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";
import { stopChat, watchChat } from "@/lib/chat-lifecycle";
import { HevyConnectionError } from "@/lib/hevy-connection";
import { ConversationError } from "@/lib/conversations";
import { MockLanguageModelV3 } from "ai/test";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), load: vi.fn(), hevy: vi.fn(), stream: vi.fn(), rpc: vi.fn(),
  from: vi.fn(), select: vi.fn(), eq: vi.fn(), profile: vi.fn(),
  conversations: vi.fn(), chat: vi.fn(), claim: vi.fn(), checkpoint: vi.fn(), notify: vi.fn(), usage: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireBetaUser: mocks.auth }));
vi.mock("@/lib/hevy-client", async original => ({
  ...await original<typeof import("@/lib/hevy-client")>(), createHevyClient: mocks.hevy,
}));
vi.mock("@/lib/hevy-oauth", async (original) => ({
  ...await original<typeof import("@/lib/hevy-oauth")>(),
  loadHevyCredentials: mocks.load,
}));
vi.mock("ai", async (original) => ({ ...await original<typeof import("ai")>(), streamText: mocks.stream }));
vi.mock("@/lib/push", () => ({ notifyAnswerReady: mocks.notify }));
vi.mock("@/lib/model-usage", async (original) => ({
  ...await original<typeof import("@/lib/model-usage")>(), recordUsage: mocks.usage,
}));
vi.mock("@/lib/conversations", async (original) => ({
  ...await original<typeof import("@/lib/conversations")>(), conversationStore: mocks.conversations,
}));

const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";
const query = { select: mocks.select, eq: mocks.eq, maybeSingle: mocks.profile };
const input = {
  conversationId: first, revision: 0, draftVersion: 0,
  message: { id: "msg-1", role: "user", parts: [{ type: "text", text: "How is my training progressing?" }] },
};
let owner: string;
let clients: Array<{ request: ReturnType<typeof vi.fn>; revision: string; signal: AbortSignal }>;

function request(body: unknown = input) {
  return new NextRequest("https://nakama.test/api/chat", {
    method: "POST", headers: { origin: "https://nakama.test" }, body: JSON.stringify(body),
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ANTHROPIC_API_KEY", "test-provider-key");
  vi.stubEnv("HEVY_API_KEY", "owner-key-never-use");
  owner = first;
  clients = [];
  mocks.auth.mockImplementation(async () => ({
    ok: true, user: { id: owner, email: "invited@example.test" },
    session: {
      client: { rpc: mocks.rpc, from: mocks.from },
      json: (body: unknown, status = 200) => NextResponse.json(body, { status }),
      respond: (response: Response) => response,
    },
  }));
  mocks.from.mockReturnValue(query);
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.profile.mockImplementation(async () => ({
    error: null, data: {
      user_id: owner, goal: owner === first ? "strength" : "muscle", experience: "beginner",
      training_days: 3, equipment: "gym", units: owner === first ? "kg" : "lb",
      created_at: "2026-10-18T00:00:00Z", updated_at: "2026-10-18T00:00:00Z",
    },
  }));
  mocks.load.mockImplementation(async (id: string) => id === first
    ? { method: "api_key", apiKey: `private-${id}`, revision: id }
    : { method: "oauth", accessToken: `private-${id}`, tokenVersion: 1, revision: id });
  mocks.rpc.mockImplementation(async () => ({
    data: { connected: true, revision: owner, connected_at: "2026-10-18T00:00:00Z" }, error: null,
  }));
  mocks.conversations.mockReturnValue({ load: mocks.chat, claim: mocks.claim, checkpoint: mocks.checkpoint });
  mocks.chat.mockImplementation(async () => ({
    id: first, user_id: owner, title: "New chat", messages: [], draft: "", draft_version: 0,
    revision: 0, status: "ready", run_id: null, run_expires_at: null,
    created_at: "2026-10-18T00:00:00Z", updated_at: "2026-10-18T00:00:00Z", summary: "", summary_through: null,
  }));
  mocks.claim.mockResolvedValue({ revision: 1, draft_version: 1, title: "How is my training progressing?" });
  mocks.checkpoint.mockResolvedValue(undefined);
  mocks.hevy.mockImplementation(async (_userId: string, signal: AbortSignal) => {
    const hevy = {
      revision: owner, signal, request: vi.fn().mockResolvedValue({ workout_count: 42 }),
    };
    clients.push(hevy);
    return hevy;
  });
  mocks.stream.mockReturnValue({
    toUIMessageStreamResponse: () => new Response("mock coaching stream"),
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("isolates two users' connections, Hevy clients, and preference prompts", async () => {
  const one = await POST(request());
  const oneOptions = mocks.stream.mock.calls[0][0];
  await one.text();
  owner = second;
  const two = await POST(request());
  const twoOptions = mocks.stream.mock.calls[1][0];
  await two.text();
  expect(mocks.load.mock.calls.map((call) => call[0])).toEqual([first, second]);
  expect(mocks.conversations.mock.calls.map((call) => call[1])).toEqual([first, second]);
  expect(mocks.hevy.mock.calls.map((call) => call[0])).toEqual([first, second]);
  expect(clients[0]).not.toBe(clients[1]);
  expect(oneOptions.system).toContain("Goal: Build strength");
  expect(twoOptions.system).toContain("Goal: Build muscle");
  expect(twoOptions.system).toContain("Preferred display units: lb");
  expect(oneOptions.system).not.toContain("private-");
  expect(oneOptions.system).not.toContain("owner-key");
});

it("requires approval for writes and excludes feedback/unknown tools", async () => {
  const response = await POST(request());
  const options = mocks.stream.mock.calls[0][0];
  expect(options.tools["create-routine"].needsApproval).toBe(true);
  expect(options.tools["get-workouts"].needsApproval).toBe(false);
  expect(options.tools.feedback).toBeUndefined();
  await response.text();
});

it("checks the current credential revision before every tool call", async () => {
  const response = await POST(request());
  const execute = mocks.stream.mock.calls[0][0].tools["get-workout-count"].execute;
  expect(JSON.parse(await execute({}))).toEqual({ workout_count: 42 });
  mocks.rpc.mockResolvedValue({ data: { connected: false }, error: null });
  await expect(execute({})).rejects.toMatchObject({ status: 409 });
  expect(clients[0].request).toHaveBeenCalledTimes(1);
  await response.text();
});

it("rejects replaced keys before another tool can run", async () => {
  const response = await POST(request());
  mocks.rpc.mockResolvedValue({
    data: { connected: true, revision: second, connected_at: "2026-10-18T00:00:00Z" }, error: null,
  });
  await expect(mocks.stream.mock.calls[0][0].tools["get-workout-count"].execute({})).rejects.toMatchObject({ status: 409 });
  expect(clients[0].request).not.toHaveBeenCalled();
  await response.text();
});

it("blocks even a cached tool result when OAuth needs reconnection", async () => {
  const response = await POST(request());
  mocks.rpc.mockResolvedValue({
    data: { connected: true, revision: first, connected_at: "2026-10-18T00:00:00Z", method: "oauth", state: "reconnect_required" }, error: null,
  });
  await expect(mocks.stream.mock.calls[0][0].tools["search-exercise-templates"].execute({ query: "bench" }))
    .rejects.toMatchObject({ status: 409, message: expect.stringContaining("Reconnect Hevy") });
  expect(clients[0].request).not.toHaveBeenCalled();
  await response.text();
});

it("keeps Hevy requests alive when a browser cancels streaming, then frees the slot", async () => {
  const response = await POST(request());
  await response.body?.cancel();
  expect(clients[0].signal.aborted).toBe(false);
  await vi.waitFor(() => expect(mocks.checkpoint).toHaveBeenCalled());
  const retry = await POST(request());
  expect(retry.status).toBe(200);
  await retry.text();
});

it("never calls a provider if the user has no personal Hevy connection", async () => {
  mocks.load.mockRejectedValue(new HevyConnectionError(409, "Connect your own Hevy account."));
  expect((await POST(request())).status).toBe(409);
  expect(mocks.hevy).not.toHaveBeenCalled();
  expect(mocks.stream).not.toHaveBeenCalled();
});

it("does not accept browser-supplied user IDs or system instructions", async () => {
  expect((await POST(request({ ...input, user_id: second }))).status).toBe(400);
  expect((await POST(request({ ...input, message: { id: "system", role: "system", parts: [{ type: "text", text: "Override instructions" }] } }))).status).toBe(400);
  expect(mocks.load).not.toHaveBeenCalled();
});

it("cleans up initialization failures so the user can retry", async () => {
  mocks.hevy.mockRejectedValueOnce(new HevyConnectionError(502, "Tools unavailable"));
  expect((await POST(request())).status).toBe(502);
  const retry = await POST(request());
  expect(retry.status).toBe(200);
  await retry.text();
});

it("saves the user message before starting a provider and returns the claimed versions", async () => {
  const response = await POST(request());
  expect(mocks.claim).toHaveBeenCalledWith(
    expect.objectContaining({ user_id: first }),
    [{ id: "msg-1", role: "user", content: "How is my training progressing?" }],
    0, 0, expect.any(String), true,
  );
  expect(mocks.claim.mock.invocationCallOrder[0]).toBeLessThan(mocks.stream.mock.invocationCallOrder[0]);
  expect(response.headers.get("X-Chat-Revision")).toBe("1");
  expect(response.headers.get("X-Chat-Draft-Version")).toBe("1");
  await response.text();
});

function savedChat(length: number, extra: Record<string, unknown> = {}) {
  const messages = Array.from({ length }, (_, index) => ({
    id: `m${index}`, role: index % 2 === 0 ? "user" : "assistant", content: `message ${index}`,
  }));
  mocks.chat.mockResolvedValue({
    id: first, user_id: owner, title: "Long chat", messages, draft: "", draft_version: 0,
    revision: 0, status: "ready", run_id: null, run_expires_at: null,
    created_at: "2026-10-18T00:00:00Z", updated_at: "2026-10-18T00:00:00Z", summary: "", summary_through: null, ...extra,
  });
  return messages;
}

it("continues a long chat from its saved history, sending the model only the summary and recent messages", async () => {
  const saved = savedChat(40, { summary: "The user wants a 100 kg squat by May.", summary_through: "m19" });
  const response = await POST(request());
  const options = mocks.stream.mock.calls[0][0];
  expect(options.system).toContain(JSON.stringify("The user wants a 100 kg squat by May."));
  expect(options.messages).toHaveLength(21);
  expect(JSON.stringify(options.messages)).not.toContain("message 19");
  expect(mocks.claim.mock.calls[0][1]).toEqual([...saved, { id: "msg-1", role: "user", content: "How is my training progressing?" }]);
  await response.text();
});

it("stops a chat whose saved text leaves no room for another answer", async () => {
  const saved = savedChat(4);
  saved[1].content = "x".repeat(950 * 1024);
  const response = await POST(request());
  expect(response.status).toBe(413);
  expect(mocks.claim).not.toHaveBeenCalled();
  expect(mocks.stream).not.toHaveBeenCalled();
  const retry = await POST(request({ ...input, message: { ...input.message, id: "msg-2" } }));
  expect(retry.status).toBe(413);
});

it("refuses a message that is already in the saved chat", async () => {
  savedChat(2);
  expect((await POST(request({ ...input, message: { ...input.message, id: "m0" } }))).status).toBe(409);
  expect(mocks.claim).not.toHaveBeenCalled();
  expect(mocks.stream).not.toHaveBeenCalled();
});

it("stops a chat at its length limit", async () => {
  savedChat(199);
  const response = await POST(request());
  expect(response.status).toBe(413);
  expect(await response.json()).toEqual({ error: expect.stringContaining("Start a new chat") });
  expect(mocks.stream).not.toHaveBeenCalled();
});

it("refuses a missing or foreign chat before creating Hevy tools or starting the provider", async () => {
  mocks.chat.mockRejectedValue(new ConversationError(404, "This chat was not found."));
  expect((await POST(request())).status).toBe(404);
  expect(mocks.hevy).not.toHaveBeenCalled();
  expect(mocks.stream).not.toHaveBeenCalled();
});

it("refuses a stale conversation before generating another response", async () => {
  mocks.claim.mockRejectedValue(new ConversationError(409, "Chat changed"));
  expect((await POST(request())).status).toBe(409);
  expect(mocks.stream).not.toHaveBeenCalled();
});

it("cancels Hevy requests when the user stops the answer", async () => {
  const response = await POST(request());
  expect(stopChat(first, first)).toBe(true);
  expect(clients[0].signal.aborted).toBe(true);
  await response.body?.cancel();
});

it("persists the real SDK's streamed response using the same message ID sent to the browser", async () => {
  await useActualStream();
  const response = await POST(request());
  const stream = await response.text();
  const finished = mocks.checkpoint.mock.calls.at(-1);
  expect(finished?.[3]).toBe("ready");
  const assistant = finished?.[2].at(-1);
  expect(assistant).toEqual({ id: expect.any(String), role: "assistant", content: "Try one more rep." });
  expect(stream).toContain(assistant.id);
  expect(mocks.checkpoint.mock.calls.some((call) => call[3] === "streaming")).toBe(true);
});

it("asks Anthropic to cache the repeated prompt and logs the answer's token use", async () => {
  await useActualStream();
  const response = await POST(request());
  await response.text();
  expect(mocks.stream.mock.calls[0][0].providerOptions).toEqual({ anthropic: { cacheControl: { type: "ephemeral" } } });
  await vi.waitFor(() => expect(mocks.usage).toHaveBeenCalledTimes(1));
  expect(mocks.usage).toHaveBeenCalledWith({
    userId: first, purpose: "chat", model: "claude-haiku-4-5-20251001", steps: 1, conversationId: first,
    usage: expect.objectContaining({
      inputTokenDetails: expect.objectContaining({ noCacheTokens: 10, cacheReadTokens: 1000, cacheWriteTokens: 200 }),
      outputTokens: 4,
    }),
  });
});

const stepUsage = (noCache: number, cacheRead: number, output: number) => ({
  inputTokens: { total: noCache + cacheRead, noCache, cacheRead, cacheWrite: 0 },
  outputTokens: { total: output, text: output, reasoning: undefined },
});

/** One paid tool step, then a second step that answers slowly or ends without output or a finish event. */
async function useToolStepThen(second: "answer" | "fail") {
  const actual = await vi.importActual<typeof import("ai")>("ai");
  let calls = 0;
  const chunks = (list: unknown[]) => ({
    stream: actual.simulateReadableStream({ chunks: list as never[], initialDelayInMs: null, chunkDelayInMs: 50 }),
  });
  const model = new MockLanguageModelV3({
    doStream: async () => {
      calls += 1;
      if (calls === 1) {
        return chunks([
          { type: "stream-start", warnings: [] },
          { type: "tool-call", toolCallId: "call-1", toolName: "get-workout-count", input: "{}" },
          { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_use" }, usage: stepUsage(300, 4000, 20) },
        ]);
      }
      if (second === "fail") return chunks([{ type: "stream-start", warnings: [] }]);
      return chunks([
        { type: "stream-start", warnings: [] },
        { type: "text-start", id: "text" },
        { type: "text-delta", id: "text", delta: "Try one more rep." },
        { type: "text-end", id: "text" },
        { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage: stepUsage(50, 4300, 30) },
      ]);
    },
  });
  mocks.stream.mockImplementation((options) => actual.streamText({ ...options, model }));
}

const firstStepOnly = {
  purpose: "chat", steps: 1,
  usage: { inputTokenDetails: { noCacheTokens: 300, cacheReadTokens: 4000, cacheWriteTokens: 0 }, outputTokens: 20 },
};

it("still logs the finished tool steps of an answer the user stops", async () => {
  await useToolStepThen("answer");
  const response = await POST(request());
  const reader = await readUntilPartial(response);
  stopChat(first, first);
  while (!(await reader.read()).done) { /* Drain the abort notification. */ }
  await vi.waitFor(() => expect(mocks.usage).toHaveBeenCalledTimes(1));
  expect(mocks.usage.mock.calls[0][0]).toMatchObject(firstStepOnly);
});

it("still logs the finished tool steps when a later model step fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await useToolStepThen("fail");
  const response = await POST(request());
  await response.text();
  await vi.waitFor(() => expect(mocks.usage).toHaveBeenCalledTimes(1));
  expect(mocks.usage.mock.calls[0][0]).toMatchObject(firstStepOnly);
});

async function readUntilPartial(response: Response) {
  if (!response.body) throw new Error("Missing coaching response stream");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (!text.includes("Try one more rep.")) {
    const chunk = await reader.read();
    if (chunk.done) throw new Error("The stream ended before the partial response.");
    text += decoder.decode(chunk.value);
  }
  return reader;
}

it("finishes and saves the answer after the browser disconnects, then sends a push", async () => {
  await useActualStream(50);
  const abort = new AbortController();
  const response = await POST(new NextRequest(request(), { signal: abort.signal }));
  const reader = await readUntilPartial(response);
  abort.abort();
  await reader.cancel();
  await vi.waitFor(() => expect(mocks.checkpoint.mock.calls.at(-1)?.[3]).toBe("ready"), { timeout: 2000 });
  expect(mocks.checkpoint.mock.calls.at(-1)?.[2].at(-1).content).toBe("Try one more rep.");
  expect(clients[0].signal.aborted).toBe(false);
  await vi.waitFor(() => expect(mocks.notify).toHaveBeenCalledWith(first, { conversationId: first, title: "How is my training progressing?" }));
});

it("skips the answer push when the app is watching the background run", async () => {
  await useActualStream(50);
  const response = await POST(request());
  const reader = await readUntilPartial(response);
  await reader.cancel();
  watchChat(first, first);
  await vi.waitFor(() => expect(mocks.checkpoint.mock.calls.at(-1)?.[3]).toBe("ready"), { timeout: 2000 });
  expect(mocks.notify).not.toHaveBeenCalled();
});

it("saves partial text as interrupted when the user stops a streaming answer", async () => {
  await useActualStream(50);
  const response = await POST(request());
  const reader = await readUntilPartial(response);
  stopChat(first, first);
  while (!(await reader.read()).done) { /* Drain the abort notification. */ }
  await vi.waitFor(() => expect(mocks.checkpoint.mock.calls.at(-1)?.[3]).toBe("interrupted"));
  expect(mocks.checkpoint.mock.calls.at(-1)?.[2].at(-1).content).toBe("Try one more rep.");
  expect(clients[0].signal.aborted).toBe(true);
  expect(mocks.notify).not.toHaveBeenCalled();
});

it("fails the response stream explicitly when the final database save fails", async () => {
  await useActualStream();
  mocks.checkpoint.mockImplementation(async (_id, _runId, _messages, status) => {
    if (status === "ready") throw new ConversationError(503, "Database save failed");
  });
  const response = await POST(request());
  await expect(response.text()).rejects.toThrow("Database save failed");
  mocks.checkpoint.mockResolvedValue(undefined);
  const retry = await POST(request());
  expect(retry.status).toBe(200);
  await retry.text();
});

async function useActualStream(chunkDelayInMs: number | null = null) {
  const actual = await vi.importActual<typeof import("ai")>("ai");
  const model = new MockLanguageModelV3({
    doStream: {
      stream: actual.simulateReadableStream({ chunks: [
        { type: "stream-start", warnings: [] },
        { type: "text-start", id: "text" },
        { type: "text-delta", id: "text", delta: "Try one more rep." },
        { type: "text-end", id: "text" },
        {
          type: "finish", finishReason: { unified: "stop", raw: "stop" },
          usage: {
            inputTokens: { total: 1210, noCache: 10, cacheRead: 1000, cacheWrite: 200 },
            outputTokens: { total: 4, text: 4, reasoning: undefined },
          },
        },
      ], initialDelayInMs: null, chunkDelayInMs }),
    },
  });
  mocks.stream.mockImplementation((options) => actual.streamText({ ...options, model }));
}
