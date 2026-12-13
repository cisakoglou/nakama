// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { ChatPanel } from "./chat-panel";

vi.mock("@/components/conversation-chat", () => ({
  ConversationChat: ({ initial }: { initial: { title: string } }) => <p data-testid="open-chat">{initial.title}</p>,
}));

const userId = "00000000-0000-4000-8000-000000000001";
const reportId = "00000000-0000-4000-8000-0000000000a2";
const now = "2026-12-13T10:00:00.000Z";
const report = {
  id: reportId, user_id: userId, title: "Workout report: Push", messages: [{ id: "workout-report-1", role: "assistant", content: "Great session." }],
  draft: "", draft_version: 0, revision: 1, status: "ready", run_id: null, run_expires_at: null, created_at: now, updated_at: now,
};
const json = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status: 200, headers });
const offline = (): never => { throw new TypeError("Failed to fetch"); };
let online = false;

function panel() {
  return <ChatPanel onSettings={() => {}} onSignOut={() => {}} signingOut={false} accountError={null} userId={userId} units="kg" />;
}

beforeEach(() => {
  online = false;
  vi.spyOn(window.navigator, "onLine", "get").mockImplementation(() => online);
  window.history.replaceState(null, "", `/?chat=${reportId}`);
  window.localStorage.clear();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("opening a report from a notification without a connection", () => {
  it("keeps the link, explains it, and opens the report once the connection is back", async () => {
    const fetchMock = vi.fn(async (_url: string): Promise<Response> => offline());
    vi.stubGlobal("fetch", fetchMock);
    render(panel());
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "You're offline. This chat will open when you're back online.");
    expect(window.location.search).toBe(`?chat=${reportId}`);

    fetchMock.mockImplementation(async (url: string) => String(url).startsWith("/api/conversations?")
      ? json({ conversations: [], hasMore: false })
      : json({ conversation: report }));
    online = true;
    act(() => { window.dispatchEvent(new Event("online")); });
    expect(await screen.findByTestId("open-chat")).toHaveProperty("textContent", "Workout report: Push");
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the copy saved when the notification arrived", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (String(url).startsWith("/api/conversations?")) offline();
      return json({ conversation: report }, { "X-Nakama-Saved-Copy": "1" });
    }));
    render(panel());
    expect(await screen.findByTestId("open-chat")).toHaveProperty("textContent", "Workout report: Push");
    expect(screen.getByRole("status").textContent).toContain("This is the copy saved when it arrived");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(window.location.search).toBe("");
  });
});
