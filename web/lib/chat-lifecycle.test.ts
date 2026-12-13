import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { registerChat, stopChat, watchChat } from "./chat-lifecycle";

const user = "00000000-0000-4000-8000-000000000001";
const chat = "00000000-0000-4000-8000-0000000000a1";
let release = () => {};
afterEach(() => { release(); vi.useRealTimers(); });

it("stops only the requested chat's answer", () => {
  const run = registerChat(user, chat);
  release = run.release;
  expect(stopChat(user, "00000000-0000-4000-8000-0000000000a2")).toBe(false);
  expect(run.controller.signal.aborted).toBe(false);
  expect(stopChat("00000000-0000-4000-8000-000000000002", chat)).toBe(false);
  expect(stopChat(user, chat)).toBe(true);
  expect(run.controller.signal.aborted).toBe(true);
});

it("treats a recently polled answer as watched, so no notification is needed", () => {
  vi.useFakeTimers();
  const run = registerChat(user, chat);
  release = run.release;
  expect(run.watched()).toBe(false);
  watchChat(user, chat);
  expect(run.watched()).toBe(true);
  vi.advanceTimersByTime(11_000);
  expect(run.watched()).toBe(false);
});
