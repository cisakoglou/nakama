import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { knownExerciseNames, knownRoutines, routinePreview } from "./routine-preview";

const output = (toolName: string, value: unknown): UIMessage["parts"][number] => ({
  type: "dynamic-tool", toolName, toolCallId: toolName, state: "output-available", input: {}, output: JSON.stringify(value, null, 2),
});
const message = (parts: UIMessage["parts"]): UIMessage => ({ id: "m", role: "assistant", parts });

const proposal = {
  title: "Upper A", notes: "Keep 1–2 reps in reserve.",
  exercises: [{
    exercise_template_id: "BENCH", rest_seconds: 150, superset_id: null,
    sets: [
      { type: "warmup", weight_kg: 40, reps: 10 },
      { type: "normal", weight_kg: 60, rep_range: { start: 6, end: 8 } },
      { type: "normal", weight_kg: 60, rep_range: { start: 6, end: 8 } },
      { type: "failure", weight_kg: 50, reps: null },
    ],
  }, {
    exercise_template_id: "PLANK", superset_id: 0, sets: [{ type: "normal", duration_seconds: 75 }],
  }],
};

describe("routine preview", () => {
  it("labels sets like Hevy and shows weights in the user's units", () => {
    const preview = routinePreview("create-routine", { routine: proposal }, "lb", new Map([["BENCH", "Bench Press (Barbell)"]]));
    expect(preview?.exercises[0]).toMatchObject({ name: "Bench Press (Barbell)", rest: "2min 30s", supersetId: null });
    expect(preview?.exercises[0].sets.map((set) => [set.label, set.weight, set.reps])).toEqual([
      ["W", "88.2", "10"], ["1", "132.3", "6–8"], ["2", "132.3", "6–8"], ["F", "110.2", null],
    ]);
    expect(preview?.exercises[1]).toMatchObject({ name: null, supersetId: 0, sets: [{ label: "1", duration: "1:15", weight: null }] });
    expect(preview?.compared).toBe(true);
  });

  it("reads exercises sent as a JSON string and rejects other tools or unreadable input", () => {
    expect(routinePreview("create-routine", { routine: { ...proposal, exercises: JSON.stringify(proposal.exercises) } }, "kg")?.exercises).toHaveLength(2);
    expect(routinePreview("create-workout", { routine: proposal }, "kg")).toBeNull();
    expect(routinePreview("create-routine", { routine: { title: "Empty", exercises: [] } }, "kg")).toBeNull();
  });

  it("highlights added, changed and removed exercises against the routine Nakama loaded", () => {
    const messages = [message([
      output("search-exercise-templates", [{ id: "BENCH", title: "Bench Press (Barbell)" }, { id: "PLANK", title: "Plank" }]),
      output("get-routine", { id: "r1", title: "Upper", exercises: [
        { title: "Bench Press (Barbell)", exercise_template_id: "BENCH", rest_seconds: 150, sets: proposal.exercises[0].sets },
        { title: "Lat Pulldown (Cable)", exercise_template_id: "PULLDOWN", sets: [{ type: "normal", weight_kg: 50, reps: 10 }] },
      ] }),
    ])];
    const names = knownExerciseNames(messages);
    expect(names.get("PULLDOWN")).toBe("Lat Pulldown (Cable)");
    const changed = { ...proposal, exercises: [proposal.exercises[0], proposal.exercises[1]] };
    const preview = routinePreview("update-routine", { routine_id: "r1", routine: changed }, "kg", names, knownRoutines(messages));
    expect(preview).toMatchObject({ kind: "update", previousTitle: "Upper", compared: true,
      removed: [{ templateId: "PULLDOWN", name: "Lat Pulldown (Cable)" }] });
    expect(preview?.exercises.map((entry) => entry.change)).toEqual(["unchanged", "added"]);
    const heavier = { ...proposal, exercises: [{ ...proposal.exercises[0], rest_seconds: 180 }] };
    expect(routinePreview("update-routine", { routine_id: "r1", routine: heavier }, "kg", names, knownRoutines(messages))
      ?.exercises[0].change).toBe("changed");
  });

  it("says when an update can't be compared because the current routine wasn't loaded", () => {
    const preview = routinePreview("update-routine", { routine_id: "unknown", routine: proposal }, "kg");
    expect(preview).toMatchObject({ compared: false, removed: [], previousTitle: null });
    expect(preview?.exercises[0].change).toBeUndefined();
  });
});
