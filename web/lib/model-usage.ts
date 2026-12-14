import "server-only";
import type { LanguageModelUsage } from "ai";
import { storage } from "@/lib/hevy-connection";
import type { ModelUsageInsert } from "@/lib/supabase/database";

export const HAIKU = "claude-haiku-4-5-20251001";

export type Usage = Pick<LanguageModelUsage, "inputTokens" | "inputTokenDetails" | "outputTokens">;

export type UsageEntry = {
  userId: string;
  purpose: ModelUsageInsert["purpose"];
  model: string;
  usage: Usage;
  steps?: number;
  conversationId?: string | null;
};

export function addUsage(usages: readonly Usage[]): Usage {
  const sum = (pick: (usage: Usage) => number | undefined) => usages.reduce((total, usage) => total + (pick(usage) ?? 0), 0);
  return {
    inputTokens: sum(usage => usage.inputTokens),
    inputTokenDetails: {
      noCacheTokens: sum(usage => usage.inputTokenDetails.noCacheTokens),
      cacheReadTokens: sum(usage => usage.inputTokenDetails.cacheReadTokens),
      cacheWriteTokens: sum(usage => usage.inputTokenDetails.cacheWriteTokens),
    },
    outputTokens: sum(usage => usage.outputTokens),
  };
}

export function usageRow({ userId, purpose, model, usage, steps = 1, conversationId = null }: UsageEntry): ModelUsageInsert {
  const read = usage.inputTokenDetails.cacheReadTokens ?? 0;
  const write = usage.inputTokenDetails.cacheWriteTokens ?? 0;
  return {
    user_id: userId, conversation_id: conversationId, purpose, model, steps,
    uncached_input_tokens: usage.inputTokenDetails.noCacheTokens ?? Math.max(0, (usage.inputTokens ?? 0) - read - write),
    cache_read_tokens: read, cache_write_tokens: write, output_tokens: usage.outputTokens ?? 0,
  };
}

/** Logs one Claude call. Never throws: a missing log must not break the answer it describes. */
export async function recordUsage(entry: UsageEntry) {
  try {
    const row = usageRow(entry);
    let { error } = await storage().from("model_usage").insert(row);
    // The chat can be deleted while its summary runs; keep the usage without the link.
    if (error?.code === "23503" && row.conversation_id) {
      ({ error } = await storage().from("model_usage").insert({ ...row, conversation_id: null }));
    }
    if (error) console.error("Unable to record model usage", { code: error.code });
  } catch (error) {
    console.error("Unable to record model usage", { reason: error instanceof Error ? error.name : "unknown" });
  }
}
