// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemorySettings } from "./memory-settings";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const memory = (id: string, content: string) => ({
  id, kind: "goal", content, source_conversation_id: null,
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z",
});
const first = "00000000-0000-4000-8000-000000000001";
const second = "00000000-0000-4000-8000-000000000002";

function fakeServer(patchOk = false) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push(`${method} ${url}`);
    if (method === "GET") return json({ memories: [memory(first, "Run a 10k in March"), memory(second, "Train mornings")] });
    if (url === "/api/memories") return json({ memories: [] });
    if (url.startsWith("/api/memories/")) return json({ deleted: url.split("/").at(-1) });
    if (patchOk) return json({ profile: {
      goal: "strength", experience: "beginner", training_days: 3, equipment: "gym", units: "kg",
      coach_tone: "warm", about_me: "", memory_enabled: true, user_id: first,
      created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-14T00:00:00Z",
    } });
    return json({ error: "Your memory setting could not be saved." }, 503);
  }));
  return calls;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("memory settings (interactive)", () => {
  it("forgets one memory, and asks before forgetting everything", async () => {
    const calls = fakeServer();
    render(<MemorySettings enabled onSaved={() => {}} onRefresh={() => {}} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Forget: Train mornings" }));
    await waitFor(() => expect(screen.queryByText("Train mornings")).toBeNull());
    expect(calls).toContain(`DELETE /api/memories/${second}`);

    await user.click(screen.getByRole("button", { name: "Forget everything" }));
    expect(calls).not.toContain("DELETE /api/memories");
    expect(screen.getByText(/cannot be undone/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Forget everything" }));
    await waitFor(() => expect(screen.getByText(/Nothing saved yet/)).toBeTruthy());
    expect(calls).toContain("DELETE /api/memories");
  });

  it("uses the saved profile directly when the toggle succeeds", async () => {
    fakeServer(true);
    const onSaved = vi.fn();
    const onRefresh = vi.fn();
    render(<MemorySettings enabled={false} onSaved={onSaved} onRefresh={onRefresh} />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Turn on memory" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ memory_enabled: true })));
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("keeps the error visible and re-reads the account when saving the toggle fails", async () => {
    fakeServer();
    const onSaved = vi.fn();
    const onRefresh = vi.fn();
    render(<MemorySettings enabled={false} onSaved={onSaved} onRefresh={onRefresh} />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Turn on memory" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
  });
});
