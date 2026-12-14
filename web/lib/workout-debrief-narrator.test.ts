import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateWorkoutReport, renderWorkoutReport, type HevyWorkout } from "./workout-report";
import { createWorkoutDebrief } from "./workout-debrief";
import { narrateWorkoutDebrief } from "./workout-debrief-narrator";
import { MockLanguageModelV3 } from "ai/test";

const mocks = vi.hoisted(() => ({ generate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("ai", async original => ({
  ...await original<typeof import("ai")>(), generateText: mocks.generate,
}));

const session = (day: number, weight: number): HevyWorkout => ({
  id: `private-workout-${day}`, title: "Do not send this raw title", description: "Private workout notes",
  start_time: `2026-11-${day}T10:00:00Z`, end_time: `2026-11-${day}T11:00:00Z`,
  exercises: [{
    title: "Press", exercise_template_id: "private-template-id", notes: "Private exercise notes",
    sets: [{ type: "normal", weight_kg: weight, reps: 5 }],
  }],
});
const report = () => generateWorkoutReport(session(20, 40), [session(19, 50)]);
const takeaway = "Some results were lower this time. That leaves room for your context, not a verdict on your session.";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ANTHROPIC_API_KEY", "private-provider-key");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.generate.mockResolvedValue({ output: { takeaway } });
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("bounded AI workout introduction", () => {
  it("accepts a structured response through the real AI SDK without contacting a provider", async () => {
    const { generateText } = await vi.importActual<typeof import("ai")>("ai");
    mocks.generate.mockImplementationOnce(options => generateText({
      ...options,
      model: new MockLanguageModelV3({ doGenerate: {
        content: [{ type: "text", text: JSON.stringify({ takeaway }) }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      } }),
    }));
    const onUsage = vi.fn();
    expect(await narrateWorkoutDebrief(report(), "warm", onUsage)).toMatchObject({ narration: "ai", takeaway });
    expect(onUsage).toHaveBeenCalledWith(expect.objectContaining({ inputTokens: 1, outputTokens: 1 }));
  });

  it("adds only the opening and preserves deterministic assessment, evidence, targets and headline", async () => {
    const factual = report();
    const result = await narrateWorkoutDebrief(factual);
    expect(result).toEqual({ ...createWorkoutDebrief(factual), takeaway, narration: "ai" });
    const call = mocks.generate.mock.calls[0][0];
    expect(call).toMatchObject({ maxOutputTokens: 350, maxRetries: 0 });
    expect(call.abortSignal).toBeInstanceOf(AbortSignal);
    expect(call).not.toHaveProperty("tools");
    const input = JSON.parse(call.prompt);
    expect(input.assessment).toBe("lower_today");
    expect(input.observations).toContainEqual(expect.stringContaining("Press came in a little lower today"));
    expect(call.prompt).not.toMatch(/private-|Private|raw title/);
    expect(call.system).toContain("untrusted evidence");
    expect(call.system).toContain("You are in their corner");
    expect(call.system).toContain("Never ask questions, ask or guess why");
    expect(call.system).toContain("never invent progress");
  });

  it("uses a factual starting point with no paid request when history cannot support comparisons", async () => {
    const first = generateWorkoutReport(session(20, 50), []);
    expect(await narrateWorkoutDebrief(first)).toEqual(createWorkoutDebrief(first));
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("still delivers an explicit factual debrief if the provider is not configured", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const result = await narrateWorkoutDebrief(report());
    expect(result.narration).toBe("unavailable");
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(renderWorkoutReport(report(), result)).toContain("AI introduction unavailable");
    expect(console.warn).toHaveBeenCalledWith("Workout debrief narration unavailable", { reason: "not_configured" });
  });

  it("logs the usage of a billed reply that failed the schema", async () => {
    const { NoObjectGeneratedError } = await vi.importActual<typeof import("ai")>("ai");
    const usage = { inputTokens: 400, inputTokenDetails: {}, outputTokens: 90 };
    mocks.generate.mockRejectedValue(new NoObjectGeneratedError({
      message: "No object generated", text: "not json", usage, finishReason: "stop",
      response: { id: "r", timestamp: new Date(), modelId: "m" },
    } as never));
    const onUsage = vi.fn();
    expect((await narrateWorkoutDebrief(report(), "warm", onUsage)).narration).toBe("unavailable");
    expect(onUsage).toHaveBeenCalledWith(usage);
  });

  it.each(["provider timeout", "provider failure"])("preserves the report after %s without logging provider bodies", async reason => {
    mocks.generate.mockRejectedValue(new Error(`${reason}: private-provider-key Private workout notes`));
    const result = await narrateWorkoutDebrief(report());
    expect(result).toEqual({ ...createWorkoutDebrief(report()), narration: "unavailable" });
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toMatch(/private|notes/);
    expect(renderWorkoutReport(report(), result)).toContain("### Press");
  });

  it.each([
    { takeaway: "You improved by 85 percent, a made-up statistic." },
    { takeaway: "Was the lower result caused by poor sleep last night?" },
    { takeaway: "First sentence.\nAnother paragraph that should not be here." },
    { takeaway: "x".repeat(421) },
    { takeaway, extra: "not allowed" },
    undefined,
  ])("rejects malformed or out-of-contract narration (%#)", async output => {
    mocks.generate.mockResolvedValue({ output });
    expect((await narrateWorkoutDebrief(report())).narration).toBe("unavailable");
  });
});
