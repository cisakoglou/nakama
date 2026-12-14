import "server-only";
import { tool } from "ai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database";
import { MEMORY_CONTENT_MAX, MEMORY_KINDS, MEMORY_LIMIT, memorySchema, type Memory } from "@/lib/memory";

type Db = SupabaseClient<Database>;

export class MemoryError extends Error {}

const columns = "id, kind, content, source_conversation_id, created_at, updated_at";

export async function loadMemories(client: Db, userId: string): Promise<Memory[]> {
  const { data, error } = await client.from("user_memories").select(columns)
    .eq("user_id", userId).order("created_at", { ascending: false }).limit(MEMORY_LIMIT);
  if (error) throw new MemoryError("Your saved memories could not be loaded.");
  return z.array(memorySchema).parse(data);
}

const rememberInput = z.object({
  kind: z.enum(MEMORY_KINDS),
  content: z.string().trim().min(1).max(MEMORY_CONTENT_MAX),
}).strict();

const forgetInput = z.object({ id: z.string().uuid() }).strict();

export type RememberOutput = { saved: boolean; kind?: Memory["kind"]; content?: string; message?: string };
export type ForgetOutput = { removed: boolean; content?: string; message?: string };

export function createMemoryTools(client: Db, userId: string, conversationId: string, enabled: () => boolean) {
  const off = "Memory is turned off. The user can turn it on in Settings.";
  return {
    remember: tool<unknown, unknown>({
      description: "Save one lasting fact the user shared about themselves (a goal, ache or injury they mentioned, "
        + "preference, schedule or other personal context) so future chats can use it. Save only what the user "
        + "stated; never infer diagnoses. One short sentence in third person, for example \"Training for a 10k in March\".",
      inputSchema: rememberInput,
      execute: async (input): Promise<RememberOutput> => {
        if (!enabled()) return { saved: false, message: off };
        const parsed = rememberInput.safeParse(input);
        if (!parsed.success) return { saved: false, message: "That memory was not valid." };
        const { error } = await client.from("user_memories").insert({
          user_id: userId, kind: parsed.data.kind, content: parsed.data.content,
          source_conversation_id: conversationId,
        });
        if (error?.code === "P0001") {
          return { saved: false, message: "Memory is full. Ask the user to remove older memories in Settings." };
        }
        if (error?.code === "42501") return { saved: false, message: off };
        if (error) return { saved: false, message: "The memory could not be saved." };
        return { saved: true, kind: parsed.data.kind, content: parsed.data.content };
      },
    }),
    forget: tool<unknown, unknown>({
      description: "Remove a saved memory that is outdated, wrong, or that the user asks you to forget. Use the id shown "
        + "next to the memory in your context.",
      inputSchema: forgetInput,
      execute: async (input): Promise<ForgetOutput> => {
        if (!enabled()) return { removed: false, message: off };
        const parsed = forgetInput.safeParse(input);
        if (!parsed.success) return { removed: false, message: "That memory id was not valid." };
        const { data, error } = await client.from("user_memories").delete()
          .eq("user_id", userId).eq("id", parsed.data.id).select("content").maybeSingle();
        if (error) return { removed: false, message: "The memory could not be removed." };
        if (!data) return { removed: false, message: "That memory no longer exists." };
        return { removed: true, content: data.content };
      },
    }),
  };
}
