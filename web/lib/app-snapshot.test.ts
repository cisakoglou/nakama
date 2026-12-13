import { expect, it } from "vitest";
import { accountSnapshot, clearSnapshots, spaceSnapshot } from "./app-snapshot";

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
}

const userId = "00000000-0000-4000-8000-000000000001";
const account = {
  user: { id: userId, email: "one@example.test" }, profile: null, connection: { connected: false as const },
};
const summary = {
  id: "00000000-0000-4000-8000-0000000000a1", title: "Plan", status: "ready" as const, run_expires_at: null,
  created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z", first_message_id: null,
};

it("restores a saved account and space per user", () => {
  const storage = memory();
  accountSnapshot(storage).set(account);
  spaceSnapshot(storage, userId).set({ chats: [summary], reports: [], active: null });
  expect(accountSnapshot(storage).get()).toEqual(account);
  expect(spaceSnapshot(storage, userId).get()?.chats).toEqual([summary]);
  expect(spaceSnapshot(storage, "00000000-0000-4000-8000-000000000002").get()).toBeNull();
});

it("discards unreadable or outdated snapshots instead of showing them", () => {
  const storage = memory();
  storage.setItem("nakama:snapshot:v1:account", "{not json");
  storage.setItem(`nakama:snapshot:v1:space:${userId}`, JSON.stringify({ chats: "old shape" }));
  expect(accountSnapshot(storage).get()).toBeNull();
  expect(spaceSnapshot(storage, userId).get()).toBeNull();
  expect(storage.data.size).toBe(0);
});

it("clears every snapshot on sign-out but keeps other saved browser data", () => {
  const storage = memory();
  accountSnapshot(storage).set(account);
  spaceSnapshot(storage, userId).set({ chats: [], reports: [], active: null });
  storage.setItem(`nakama:chat-draft:${userId}:x`, "{}");
  clearSnapshots(storage);
  expect([...storage.data.keys()]).toEqual([`nakama:chat-draft:${userId}:x`]);
});
