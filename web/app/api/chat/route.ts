import { createAnthropic } from "@ai-sdk/anthropic";
import { convertToModelMessages, stepCountIs, streamText, validateUIMessages } from "ai";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { requireBetaUser } from "@/lib/auth";
import { HevyConnectionError } from "@/lib/hevy-connection";
import { loadHevyCredentials } from "@/lib/hevy-oauth";
import { createHevyClient } from "@/lib/hevy-client";
import { createHevyTools } from "@/lib/hevy-tools";
import { createMemoryTools, loadMemories, MemoryError } from "@/lib/memory-tools";
import { MEMORY_TOOLS, type Memory } from "@/lib/memory";
import { connectionSchema } from "@/lib/hevy-types";
import { profileSchema } from "@/lib/profile";
import { coachingPrompt } from "@/lib/coaching";
import { registerChat } from "@/lib/chat-lifecycle";
import { getAppOrigin } from "@/lib/app-origin";
import { ConversationError, conversationStore } from "@/lib/conversations";
import { savedMessages } from "@/lib/conversation-types";
import { conversationWriter } from "@/lib/conversation-stream";
import { backgroundStream } from "@/lib/background-stream";
import { notifyAnswerReady } from "@/lib/push";

export const maxDuration = 120;
export const runtime = "nodejs";

const inputSchema = z.object({
  conversationId: z.string().uuid(),
  revision: z.number().int().nonnegative(),
  draftVersion: z.number().int().nonnegative(),
  messages: z.array(z.object({
    id: z.string().min(1).max(128),
    role: z.enum(["user", "assistant"]),
    parts: z.array(z.unknown()).min(1).max(100),
  }).passthrough()).min(1).max(40),
}).strict();

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== getAppOrigin(request)) {
    return NextResponse.json({ error: "This request must come from Nakama." }, { status: 403 });
  }
  const access = await requireBetaUser(request);
  if (!access.ok) return access.response;
  if (!process.env.ANTHROPIC_API_KEY) {
    return access.session.json({ error: "Nakama is not configured. Please contact the beta owner." }, 503);
  }
  const text = await request.text();
  if (Buffer.byteLength(text) > 128 * 1024) {
    return access.session.json({ error: "This conversation is too long. Start a new chat." }, 413);
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return access.session.json({ error: "Send a valid conversation." }, 400);
  }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return access.session.json({ error: "Send a valid conversation of at most 40 messages." }, 400);
  if (parsed.data.messages.length === 40 && parsed.data.messages.at(-1)?.role === "user") {
    return access.session.json({ error: "This conversation is full. Start a new chat." }, 413);
  }
  const { data: profile, error } = await access.session.client.from("profiles")
    .select("*").eq("user_id", access.user.id).maybeSingle();
  if (error) {
    console.error("Unable to load coaching preferences", { code: error.code });
    return access.session.json({ error: "Your training preferences could not be loaded." }, 503);
  }
  const preferences = profileSchema.safeParse(profile);
  if (!preferences.success) return access.session.json({ error: "Complete your training preferences first." }, 409);

  let release = () => {};
  let history: ReturnType<typeof conversationWriter> | undefined;
  try {
    const connection = await loadHevyCredentials(access.user.id);
    const store = conversationStore(access.session.client, access.user.id);
    const conversation = await store.load(parsed.data.conversationId);
    const active = registerChat(access.user.id, conversation.id);
    release = active.release;
    // The client's request signal is deliberately excluded: closing or backgrounding the app must not stop the
    // answer. Stopping goes through /api/chat/stop, which aborts this controller.
    const signal = AbortSignal.any([active.controller.signal, AbortSignal.timeout(120_000)]);
    const hevy = await createHevyClient(access.user.id, signal);
    const close = async () => { active.release(); };
    const memoryOn = preferences.data.memory_enabled;
    let memories: Memory[] = [];
    if (memoryOn) {
      try { memories = await loadMemories(access.session.client, access.user.id); }
      catch (error) {
        if (!(error instanceof MemoryError) && !(error instanceof z.ZodError)) throw error;
        console.error("Unable to load memories; continuing without them");
      }
    }
    const hevyTools = createHevyTools(hevy, async () => {
      signal.throwIfAborted();
      const status = await access.session.client.rpc("hevy_connection_status");
      const current = connectionSchema.safeParse(status.data);
      if (status.error || !current.success || !current.data.connected || current.data.revision !== connection.revision) {
        throw new HevyConnectionError(409, "Your Hevy connection changed. Reconnect or start a new chat.");
      }
      if (current.data.state === "reconnect_required") {
        throw new HevyConnectionError(409, "Reconnect Hevy in settings before continuing.");
      }
    });
    // Memory tools are always registered so earlier tool calls still validate; activeTools hides them when memory is off.
    const tools = {
      ...hevyTools,
      ...createMemoryTools(access.session.client, access.user.id, conversation.id, () => memoryOn),
    };
    const activeTools = (Object.keys(tools) as (keyof typeof tools)[])
      .filter(name => memoryOn || !(MEMORY_TOOLS as readonly string[]).includes(name));
    let messages;
    try {
      messages = await validateUIMessages({ messages: parsed.data.messages, tools });
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      await close();
      return access.session.json({ error: "This conversation is invalid. Start a new chat." }, 400);
    }
    const runId = randomUUID();
    const transcript = savedMessages(messages);
    const claimed = await store.claim(
      conversation, transcript, parsed.data.revision, parsed.data.draftVersion, runId,
      messages.at(-1)?.role === "user",
    );
    const lastMessage = messages.at(-1);
    const assistantId = lastMessage?.role === "assistant" ? lastMessage.id : randomUUID();
    const writer = conversationWriter(store, conversation.id, runId, transcript, assistantId);
    history = writer;
    let failed = false;
    const result = streamText({
      model: createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY })("claude-haiku-4-5-20251001"),
      system: coachingPrompt(preferences.data, memories),
      messages: await convertToModelMessages(messages),
      tools, activeTools, stopWhen: stepCountIs(8), maxOutputTokens: 1500, abortSignal: signal,
      onChunk: async ({ chunk }) => {
        if (chunk.type === "text-delta") await writer.append(chunk.text);
      },
      onFinish: close, onAbort: close,
      onError: async () => { failed = true; console.error("Coaching stream failed"); await close(); },
    });
    const response = result.toUIMessageStreamResponse({
      originalMessages: messages,
      generateMessageId: () => assistantId,
      onFinish: async ({ messages: finishedMessages, isAborted }) => {
        await writer.finish(finishedMessages, failed || isAborted || signal.aborted);
      },
      onError: error => error instanceof HevyConnectionError ? error.message
        : "Your Nakama or chat saving stopped. Reopen this chat and check Hevy before continuing; do not repeat an uncertain write.",
    });
    if (!response.body) { await close(); throw new Error("Coaching stream body is missing"); }
    const stream = backgroundStream(response.body, async ({ failed: broken, detached }) => {
      try { await writer.finish(undefined, failed || broken || signal.aborted); }
      finally { await close(); }
      if (detached && writer.outcome() === "ready" && !active.watched()) {
        await notifyAnswerReady(access.user.id, { conversationId: conversation.id, title: claimed.title });
      }
    });
    const headers = new Headers(response.headers);
    headers.set("X-Chat-Revision", String(claimed.revision));
    headers.set("X-Chat-Draft-Version", String(claimed.draft_version));
    return access.session.respond(new Response(stream, { headers }));
  } catch (error) {
    try { await history?.finish(undefined, true); }
    finally { release(); }
    if (!(error instanceof HevyConnectionError) && !(error instanceof ConversationError)) throw error;
    return access.session.json({ error: error.message }, error.status);
  }
}
