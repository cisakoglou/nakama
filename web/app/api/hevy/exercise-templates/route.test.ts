import { NextRequest, NextResponse } from "next/server";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), load: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireBetaUser: mocks.auth }));
vi.mock("@/lib/hevy-oauth", async (original) => ({
  ...await original<typeof import("@/lib/hevy-oauth")>(),
  loadHevyCredentials: mocks.load,
}));
vi.mock("@/lib/hevy-rate-limit", () => ({ waitForHevyRequest: vi.fn().mockResolvedValue(undefined) }));

const fetchMock = vi.fn(async (input: URL | string) => {
  const id = new URL(input).pathname.split("/").at(-1);
  return id === "BENCH_1" ? Response.json({ id, title: "Bench Press (Barbell)" }) : new Response("", { status: 404 });
});
const request = (ids: string) => new NextRequest(`https://nakama.test/api/hevy/exercise-templates?ids=${ids}`);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({
    ok: true, user: { id: "00000000-0000-4000-8000-000000000001" },
    session: { json: (body: unknown, status = 200) => NextResponse.json(body, { status }) },
  });
  mocks.load.mockResolvedValue({ method: "api_key", apiKey: "personal-key", revision: "r1" });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); });

it("returns known names and skips exercises Hevy can't find", async () => {
  const response = await GET(request("BENCH_1,MISSING_2"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ titles: { BENCH_1: "Bench Press (Barbell)" } });
});

it.each(["", "bad%20id", Array.from({ length: 31 }, (_, i) => `ID_${i}`).join(",")])("rejects an invalid list %#", async (ids) => {
  expect((await GET(request(ids))).status).toBe(400);
  expect(fetchMock).not.toHaveBeenCalled();
});
