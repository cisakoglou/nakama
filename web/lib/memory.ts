import { z } from "zod";

export const MEMORY_KINDS = ["goal", "injury", "preference", "schedule", "other"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export const MEMORY_KIND_LABELS: Record<MemoryKind, string> = {
  goal: "Goal",
  injury: "Aches and injuries",
  preference: "Preference",
  schedule: "Schedule",
  other: "About you",
};

export const MEMORY_CONTENT_MAX = 280;
/** Also enforced by the database. */
export const MEMORY_LIMIT = 100;

export const MEMORY_TOOLS = ["remember", "forget"] as const;
export const isMemoryTool = (name: string) => (MEMORY_TOOLS as readonly string[]).includes(name);

export const memorySchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(MEMORY_KINDS),
  content: z.string(),
  source_conversation_id: z.string().uuid().nullable(),
  created_at: z.string().datetime({ offset: true }),
  updated_at: z.string().datetime({ offset: true }),
});

export type Memory = z.infer<typeof memorySchema>;

export const memorySettingsSchema = z.object({ memory_enabled: z.boolean() }).strict();
