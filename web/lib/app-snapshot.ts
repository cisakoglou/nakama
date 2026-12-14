import { z } from "zod";
import { accountSchema, type Account } from "@/lib/profile";
import { conversationSchema, conversationSummarySchema } from "@/lib/conversation-types";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

const PREFIX = "nakama:snapshot:v1:";
const ACCOUNT_KEY = `${PREFIX}account`;

const spaceSchema = z.object({
  chats: z.array(conversationSummarySchema).max(100),
  reports: z.array(conversationSummarySchema).max(100),
  active: conversationSchema.nullable(),
}).strict();
export type SpaceSnapshot = z.infer<typeof spaceSchema>;

function read<T>(storage: Storage, key: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): T | null {
  const value = storage.getItem(key);
  if (value === null) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(value));
    if (parsed.success) return parsed.data;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  storage.removeItem(key);
  return null;
}

/** Last known account, shown instantly on reopen while the real one loads. */
export function accountSnapshot(storage: Storage) {
  return {
    get: () => read(storage, ACCOUNT_KEY, accountSchema),
    set: (account: Account) => storage.setItem(ACCOUNT_KEY, JSON.stringify(account)),
  };
}

/** Last known chat lists and open chat for one user. */
export function spaceSnapshot(storage: Storage, userId: string) {
  const key = `${PREFIX}space:${userId}`;
  return {
    get: () => read(storage, key, spaceSchema),
    set: (space: SpaceSnapshot) => storage.setItem(key, JSON.stringify(space)),
  };
}

/** Removes every snapshot on this device, e.g. on sign-out. */
export function clearSnapshots(storage: Storage) {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key?.startsWith(PREFIX)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}

// Chats and reports the service worker saved for offline reading (public/sw.js SAVED_CACHE).
export const SAVED_CHATS_CACHE = "nakama-saved-chats-v1";

export async function clearSavedChats(cacheStorage: Pick<CacheStorage, "delete"> | undefined = globalThis.caches) {
  if (!cacheStorage) return;
  try { await cacheStorage.delete(SAVED_CHATS_CACHE); }
  catch (error) { if (!(error instanceof Error)) throw error; }
}
