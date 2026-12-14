import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as clearAll } from "./route";
import { DELETE as forgetOne } from "./[id]/route";

const mocks = vi.hoisted(() => ({ requireBetaUser: vi.fn(), del: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireBetaUser: mocks.requireBetaUser }));

const userId = "00000000-0000-4000-8000-000000000001";
const memoryId = "00000000-0000-4000-8000-000000000003";
const request = (path: string, origin = "https://nakama.test") =>
  new NextRequest(`https://nakama.test/api/${path}`, { method: "DELETE", headers: { origin } });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("APP_ORIGIN", "https://nakama.test");
  const chain: Record<string, unknown> = { eq: mocks.eq, select: () => chain, maybeSingle: mocks.maybeSingle };
  mocks.eq.mockImplementation(() => Object.assign(Promise.resolve({ error: null }), chain));
  mocks.del.mockReturnValue(chain);
  mocks.requireBetaUser.mockResolvedValue({
    ok: true, user: { id: userId },
    session: { client: { from: () => ({ delete: mocks.del }) }, json: (body: unknown, status = 200) => NextResponse.json(body, { status }) },
  });
});

describe("memory API", () => {
  it("rejects deletes from another origin before authenticating", async () => {
    expect((await clearAll(request("memories", "https://evil.test"))).status).toBe(403);
    expect((await forgetOne(request(`memories/${memoryId}`, "https://evil.test"), params(memoryId))).status).toBe(403);
    expect(mocks.requireBetaUser).not.toHaveBeenCalled();
  });

  it("clears only the signed-in user's memories", async () => {
    expect((await clearAll(request("memories"))).status).toBe(200);
    expect(mocks.eq).toHaveBeenCalledWith("user_id", userId);
  });

  it("returns 404 for an invalid or missing memory", async () => {
    expect((await forgetOne(request("memories/not-a-uuid"), params("not-a-uuid"))).status).toBe(404);
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    expect((await forgetOne(request(`memories/${memoryId}`), params(memoryId))).status).toBe(404);
    mocks.maybeSingle.mockResolvedValue({ data: { id: memoryId }, error: null });
    expect((await forgetOne(request(`memories/${memoryId}`), params(memoryId))).status).toBe(200);
  });
});
