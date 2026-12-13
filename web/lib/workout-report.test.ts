import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createWorkoutDebrief } from "./workout-debrief";
import {
  generateWorkoutReport, hevyWorkoutSchema, historyFromExerciseHistory, parseHistoryWorkout, renderWorkoutReport, type HevyWorkout,
} from "./workout-report";

type Exercise = HevyWorkout["exercises"][number];
type WorkoutSet = Exercise["sets"][number];

function strength(reps: number[], weight = 50, id = "bench"): Exercise {
  return {
    title: "Bench press",
    exercise_template_id: id,
    sets: reps.map((count, index) => ({ index, type: "normal", weight_kg: weight, reps: count })),
  };
}

function cardio(seconds: number, distance = 5000): Exercise {
  return {
    title: "Recorded activity",
    exercise_template_id: "distance-time",
    sets: [{ index: 0, type: "normal", distance_meters: distance, duration_seconds: seconds }],
  };
}

function workout(day: number, exercises: Exercise[], id = `workout-${day}`): HevyWorkout {
  return {
    id,
    title: "Training",
    start_time: `2026-11-${String(day).padStart(2, "0")}T10:00:00Z`,
    end_time: `2026-11-${String(day).padStart(2, "0")}T11:00:00Z`,
    exercises,
  };
}

describe("overall workout debrief", () => {
  const named = (name: string, weight: number) => ({ ...strength([5, 5], weight, name), title: name });
  const debrief = (current: Exercise[], previous: Exercise[]) =>
    createWorkoutDebrief(generateWorkoutReport(workout(10, current), [workout(9, previous)]));

  it("leads with wins, keeps lower results in perspective and suggests next-time targets without questions", () => {
    const report = generateWorkoutReport(workout(10, [named("Rows", 55), named("Press", 40), named("Squat", 90)]),
      [workout(9, [named("Rows", 50), named("Press", 50), named("Squat", 90)])]);
    const overall = createWorkoutDebrief(report);
    expect(overall).toMatchObject({ assessment: "mixed", narration: "facts" });
    expect(overall.observations).toHaveLength(3);
    expect(overall.observations[0]).toContain("Rows:");
    expect(overall.observations[1]).toBe("That's your 2nd session this week 👊");
    expect(overall.observations[2]).toBe("Press came in a little lower today. One session is not a trend, so no stress.");
    expect(overall.next).toEqual(["Rows: try 55 kg × 6 on your top set.", "Press: aim for 50 kg × 5 again on your top set."]);
    expect(overall.headline).toBe("New best on Rows 🎉");
    const rendered = renderWorkoutReport(report);
    expect(rendered.indexOf("### From your Nakama")).toBeLessThan(rendered.indexOf("### Rows"));
    expect(rendered.indexOf("### Next time 🎯")).toBeLessThan(rendered.indexOf("### Exercise details"));
    expect(rendered).toContain("Just a suggestion. Go by how you feel on the day.");
    expect(rendered.split("### Exercise details")[0]).not.toContain("?");
    expect(rendered).not.toContain("exercise entries have comparable");
    expect(rendered).toContain("```nakama-chart");
  });

  it("makes room for steady results without forced PRs", () => {
    const overall = createWorkoutDebrief(generateWorkoutReport(workout(10, [named("Squat", 90)]), [workout(3, [named("Squat", 90)])]));
    expect(overall.assessment).toBe("steady");
    expect(["Steady session, nicely done 👊", "Another solid one in the books 👊", "Holding strong today 👊"]).toContain(overall.headline);
    expect(overall.next).toEqual(["Squat: try 90 kg × 6 on your top set."]);
    expect(overall.observations).toEqual(["You put in 2 working sets across 1 exercise 👊", expect.stringContaining("105 kg vs 105 kg")]);
    expect(overall.takeaway).not.toMatch(/regress|plateau|new best!/i);
  });

  it("distinguishes one lower result from a repeated dip without assigning causes", () => {
    const one = debrief([named("Press", 40)], [named("Press", 50)]);
    expect(one.assessment).toBe("lower_today");
    const repeated = createWorkoutDebrief(generateWorkoutReport(workout(10, [named("Press", 40)]),
      [workout(9, [named("Press", 45)]), workout(8, [named("Press", 50)]), workout(7, [named("Press", 55)])]));
    expect(repeated.assessment).toBe("repeated_dip");
    expect(repeated.next).toEqual(["Press: aim for 45 kg × 5 again on your top set."]);
    expect(repeated.observations[0]).toBe("You put in 2 working sets across 1 exercise 👊");
    expect(repeated.headline).toBe("2nd session this week 👊");
    expect(JSON.stringify(repeated)).not.toMatch(/overtrain|injur|poor sleep|fatigue|bad workout|\?/i);
  });

  it("does not mistake higher pace time for improvement", () => {
    const overall = createWorkoutDebrief(generateWorkoutReport(workout(10, [cardio(1800)]),
      [workout(9, [cardio(1700)]), workout(8, [cardio(1600)]), workout(7, [cardio(1500)])]));
    expect(overall.assessment).toBe("repeated_dip");
    expect(overall.observations).toContainEqual(expect.stringContaining("has been a bit slower over your last few sessions"));
  });

  it("varies tough-day headlines with the training rhythm instead of repeating one line", () => {
    const lower = (day: number, previous: HevyWorkout[], recent: { id: string; start_time: string }[] = []) =>
      createWorkoutDebrief(generateWorkoutReport(workout(day, [named("Press", 40)]), previous, "kg", recent));
    const before = workout(2, [named("Press", 50)]);
    // 2026-11-09 and 2026-11-16 are Mondays.
    expect(lower(16, [before]).headline).toBe("Back at it after 14 days 🙌");
    expect(lower(16, [before], [{ id: "run-9", start_time: "2026-11-09T07:00:00Z" }]).headline).toBe("3 weeks in a row 🔥");
    const runs = [{ id: "run-16", start_time: "2026-11-16T07:00:00Z" }, { id: "run-16", start_time: "2026-11-16T07:00:00Z" }];
    const second = lower(17, [before], runs);
    expect(second.headline).toBe("2nd session this week 👊");
    expect(second.observations).toContain("That's your 2nd session this week 👊");
    expect(lower(18, [before], [...runs, { id: "run-17", start_time: "2026-11-17T07:00:00Z" }]).headline).toBe("3rd session this week 👊");
  });

  it("recognizes a gradual repeated dip even when the most recent drop is below two percent", () => {
    const overall = createWorkoutDebrief(generateWorkoutReport(workout(10, [named("Press", 94.6)]),
      [workout(9, [named("Press", 96.4)]), workout(8, [named("Press", 98.2)]), workout(7, [named("Press", 100)])]));
    expect(overall.assessment).toBe("repeated_dip");
    expect(overall.observations).toContainEqual(expect.stringContaining("Press has been a bit lower over your last few sessions"));
    expect(overall.next[0]).toContain("aim for 96.4 kg × 5 again");
  });

  it("acknowledges recorded PRs and compares with the last session ever when nothing is recent", () => {
    const old = { ...workout(1, [named("Press", 40)]), start_time: "2025-01-01T10:00:00Z", end_time: "2025-01-01T11:00:00Z" };
    const overall = createWorkoutDebrief(generateWorkoutReport(workout(10, [named("Press", 50)]), [old]));
    expect(overall.assessment).toBe("progressing");
    expect(overall.observations[0]).toContain("New PR");
    expect(overall.headline).toBe("New best on Press 🎉");
  });

  it("handles partial, missing and unsupported data rather than rating the whole session", () => {
    const current = [named("Press", 50), named("New exercise", 60)];
    const first = createWorkoutDebrief(generateWorkoutReport(workout(10, current), []));
    expect(first).toMatchObject({ assessment: "starting_point", observations: [], next: [], headline: "Your baseline is set 🙌" });
    const sparse = workout(10, [{ title: "Unknown", exercise_template_id: "x", sets: [{ type: "normal" }] }]);
    expect(createWorkoutDebrief(generateWorkoutReport(sparse, [])).assessment).toBe("limited_data");
    const duplicate = debrief([named("Press", 50), named("Press", 50)], [named("Press", 40)]);
    expect(duplicate.assessment).toBe("limited_data");
  });

  it("uses the same fallback metric and display units as its underlying comparison", () => {
    const report = generateWorkoutReport(workout(10, [strength([15], 60)]),
      [workout(9, [strength([15], 50)]), workout(8, [strength([5], 55)])], "lb");
    const overall = createWorkoutDebrief(report);
    expect(overall.observations.join(" ")).toContain("heaviest weight 132.3 lb");
    expect(report.exercises[0].comparison!.fact).toContain("top set weight 132.3 lb vs 110.2 lb");
  });

  it("suggests the next weight up once the top set reaches ten reps, in display units", () => {
    const at = (reps: number) => ({ ...strength([reps, reps], 60), title: "Rows" });
    expect(debrief([at(10)], [at(8)]).next).toEqual(["Rows: step up from 60 kg and aim for 8 reps on your top set."]);
    const report = generateWorkoutReport(workout(10, [at(12)]), [workout(9, [at(10)])], "lb");
    expect(createWorkoutDebrief(report).next).toEqual(["Rows: step up from 132.3 lb and aim for 10 reps on your top set."]);
  });

  it("escapes untrusted exercise names in the overview and next-time targets, not just the detail", () => {
    const name = "[click](https://bad.example) <script>";
    const report = generateWorkoutReport(workout(10, [named(name, 40)]), [workout(9, [named(name, 50)])]);
    const overview = renderWorkoutReport(report).split("### Exercise details")[0];
    expect(overview).toContain("### Next time");
    expect(overview).not.toContain("[click]");
    expect(overview).not.toContain("<script>");
  });
});

describe("workout report comparisons", () => {
  it("accepts official nullable/optional fields and strips extra API properties", () => {
    const result = hevyWorkoutSchema.parse({
      ...workout(10, [strength([8])]),
      routine_id: null,
      description: null,
      extra: "unused",
      exercises: [{
        ...strength([8]), notes: null, superset_id: null, extra: "unused",
        sets: [{ type: "normal", weight_kg: null, reps: null, duration_seconds: null, extra: "unused" }],
      }],
    });
    expect(result).not.toHaveProperty("extra");
    expect(result.exercises[0].sets[0]).not.toHaveProperty("extra");
    expect(generateWorkoutReport(result, []).limitations.join(" ")).toContain("Incomplete");
    expect(hevyWorkoutSchema.safeParse({ ...result, start_time: "not a date" }).success).toBe(false);
    expect(hevyWorkoutSchema.safeParse({
      ...result, exercises: [{ ...strength([8]), sets: [{ type: "normal", reps: Infinity }] }],
    }).success).toBe(false);
  });

  it("reports logged work with no fabricated progress when history is empty or data is sparse", () => {
    const current = workout(10, [{
      title: "Unknown exercise", exercise_template_id: "unknown", sets: [{ type: "normal" }],
    }]);
    const report = generateWorkoutReport(current, []);
    expect(report.summary).toContain("1 normal working set.");
    expect(report.achievements).toEqual([]);
    expect(report.patterns).toEqual([]);
    expect(report.limitations[0]).toContain("Incomplete or unsupported");
    expect(generateWorkoutReport(workout(10, []), []).summary).toContain("0 exercises");
  });

  it("compares progressive overload with different weights and reps (the common case)", () => {
    const week1 = { ...strength([]), sets: [60, 60, 60].map((w, i): WorkoutSet => ({ index: i, type: "normal", weight_kg: w, reps: [8, 8, 7][i] })) };
    const week2 = { ...strength([]), sets: [62.5, 62.5, 62.5].map((w, i): WorkoutSet => ({ index: i, type: "normal", weight_kg: w, reps: [8, 7, 6][i] })) };
    const report = generateWorkoutReport(workout(10, [week2]), [workout(3, [week1])]);
    expect(report.achievements).toHaveLength(1);
    expect(report.achievements[0]).toContain("estimated 1RM 79.2 kg vs 76 kg (+4.2%)");
    expect(report.achievements[0]).toContain("top set 62.5 kg x 8 vs 60 kg x 8");
    expect(report.achievements[0]).toContain("total volume 1312.5 kg vs 1380 kg");
    expect(report.limitations).toEqual([]);
    expect(renderWorkoutReport(report)).toContain("Estimated 1RM");
  });

  it("finds gains while excluding warmup and non-normal sets", () => {
    const exercise = strength([9, 9]);
    exercise.sets.push(
      { type: "warmup", weight_kg: 200, reps: 10 },
      { type: "dropset", weight_kg: 200, reps: 10 },
      { type: "failure", weight_kg: 200, reps: 10 },
    );
    const report = generateWorkoutReport(workout(10, [exercise]), [workout(9, [strength([8, 8])])]);
    expect(report.achievements).toHaveLength(1);
    expect(report.achievements[0]).toContain("estimated 1RM 65 kg vs 63.3 kg");
    expect(report.achievements[0]).toContain("top set 50 kg x 9");
    expect(report.summary).toContain("2 normal working sets");
  });

  it("displays lb units", () => {
    const report = generateWorkoutReport(
      workout(10, [strength([8, 8], 55)]), [workout(9, [strength([8, 8], 50)])], "lb",
    );
    expect(report.achievements[0]).toContain("estimated 1RM 153.6 lb vs 139.6 lb");
    expect(report.achievements[0]).toContain("top set 121.3 lb x 8 vs 110.2 lb x 8");
  });

  it("compares different set counts", () => {
    const report = generateWorkoutReport(workout(10, [strength([10, 10, 10], 50)]), [workout(9, [strength([8], 50)])]);
    expect(report.achievements[0]).toContain("estimated 1RM 66.7 kg vs 63.3 kg");
    expect(report.achievements[0]).toContain("total volume 1500 kg vs 400 kg");
  });

  it("treats a change under 2% as about the same, with no achievement or warning", () => {
    const report = generateWorkoutReport(workout(10, [strength([8], 50.5)]), [workout(9, [strength([8], 50)])]);
    expect(report.achievements).toEqual([]);
    expect(report.patterns[0]).toContain("No notable change");
  });

  it("compares bodyweight exercises by best set and total reps", () => {
    const report = generateWorkoutReport(workout(10, [strength([12, 10], 0)]), [workout(9, [strength([10, 10, 8], 0)])]);
    expect(report.achievements[0]).toContain("22 total reps vs 28");
    expect(report.achievements[0]).toContain("best set 12 vs 10 reps");
    const same = generateWorkoutReport(workout(10, [strength([12], 0)]), [workout(9, [strength([10], 0)])]);
    expect(same.achievements[0]).toContain("12 total reps vs 10");
    const noReps = { ...strength([10]), sets: [{ type: "normal" as const, reps: null, weight_kg: 0 }] };
    const unsupported = generateWorkoutReport(workout(10, [strength([12], 0)]), [workout(9, [noReps])]);
    expect(unsupported.achievements).toEqual([]);
    expect(unsupported.limitations.join(" ")).toContain("no comparable normal-set metrics");
  });

  const reps = (counts: (number | null)[], weights: (number | null | undefined)[], id = "crunch", title = "Crunch"): Exercise => ({
    title, exercise_template_id: id,
    sets: counts.map((count, index) => ({ index, type: "normal" as const, reps: count, weight_kg: weights[index] ?? weights[0] })),
  });

  it("compares reps-only exercises with null or omitted weight and reports a PR", () => {
    const current = reps([25, 20], [null]);
    const omitted = { ...reps([20, 18], [undefined]), sets: [{ type: "normal" as const, index: 0, reps: 20 }, { type: "normal" as const, index: 1, reps: 18 }] };
    const report = generateWorkoutReport(workout(10, [current]), [workout(9, [omitted])]);
    expect(report.exercises[0].supported).toBe(true);
    expect(report.achievements[0]).toContain("best set 25 vs 20 reps");
    expect(report.achievements[0]).toContain("45 total reps vs 38");
    expect(report.prs[0]).toContain("New PR: 25 reps in a set (previous best 20");
    expect(report.exercises[0].chart?.series[0]).toMatchObject({ key: "total_reps" });
  });

  it("treats a missing weight as 0 kg within a weighted exercise", () => {
    const mixed = reps([8, 8, 6], [null, 10, 10], "pullup", "Pull up");
    const previous = reps([8, 8, 6], [null, 5, 5], "pullup", "Pull up");
    const report = generateWorkoutReport(workout(10, [mixed]), [workout(9, [previous])]);
    expect(report.exercises[0].supported).toBe(true);
    expect(report.achievements[0]).toContain("total volume 140 kg vs 70 kg");
  });

  describe("timed holds", () => {
    const hold = (seconds: number[], weight: number | null = null, id = "plank"): Exercise => ({
      title: "Plank", exercise_template_id: id,
      sets: seconds.map((duration, index) => ({ index, type: "normal" as const, duration_seconds: duration, weight_kg: weight })),
    });

    it("recognises a longer hold as an achievement with total hold time and a new all-time best", () => {
      const report = generateWorkoutReport(workout(10, [hold([60, 45])]), [workout(9, [hold([45, 40])])]);
      expect(report.exercises[0].supported).toBe(true);
      expect(report.achievements[0]).toContain("longest hold 1:00 vs 0:45 (+33.3%)");
      expect(report.achievements[0]).toContain("total hold time 1:45 vs 1:25");
      expect(report.prs[0]).toContain("New PR: longest hold 1:00 (previous best 0:45");
      expect(report.exercises[0].chart?.series.map((s) => [s.key, s.unit])).toEqual([["longest_hold", "s"], ["total_hold", "s"]]);
    });

    it("flags a shorter hold as lower, not a trend", () => {
      const report = generateWorkoutReport(workout(10, [hold([40])]), [workout(9, [hold([60])])]);
      expect(report.exercises[0].comparison?.direction).toBe("down");
      expect(report.patterns[0]).toContain("Lower this session, not an established trend");
    });

    it("compares with the 3-month average", () => {
      const history = [workout(9, [hold([50])]), workout(8, [hold([50])]), workout(7, [hold([50])])];
      const report = generateWorkoutReport(workout(10, [hold([60])]), history);
      expect(report.achievements[0]).toContain("+20% vs your 3-month average (0:50)");
    });

    it("describes a different added load as a load change, not a lower result", () => {
      const report = generateWorkoutReport(workout(10, [hold([45], 10)]), [workout(9, [hold([60])])]);
      expect(report.patterns[0]).toContain("held 0:45 with 10 kg vs 1:00 at bodyweight");
      expect(report.patterns[0]).toContain("change in load");
      expect(report.patterns[0]).not.toContain("Lower this session");
      expect(report.achievements).toEqual([]);
      expect(report.prs).toEqual([]);
      expect(report.exercises[0].comparison).toMatchObject({ direction: "steady", noteworthy: false });
    });

    it("does not call a bodyweight hold a PR against weighted holds only", () => {
      const report = generateWorkoutReport(workout(10, [hold([90])]), [workout(9, [hold([60], 10)])]);
      expect(report.prs).toEqual([]);
    });

    it("feeds the debrief", () => {
      const report = generateWorkoutReport(workout(10, [hold([60])]), [workout(9, [hold([45])])]);
      const overall = createWorkoutDebrief(report);
      expect(overall.assessment).toBe("progressing");
      expect(overall.observations[0]).toContain("Plank: 🏆 New PR: longest hold 1:00");
      expect(renderWorkoutReport(report)).toContain('"key":"longest_hold"');
    });

    it("does not mix holds with rep sets", () => {
      const report = generateWorkoutReport(workout(10, [hold([60])]), [workout(9, [reps([20], [0], "plank", "Plank")])]);
      expect(report.limitations.join(" ")).toContain("no comparable normal-set metrics");
    });
  });

  it("says first time logging only when the exercise has no session in 90 days", () => {
    const report = generateWorkoutReport(workout(10, [strength([10, 10])]), [workout(9, [strength([8, 8], 50, "different")])]);
    expect(report.achievements).toEqual([]);
    expect(report.patterns).toEqual([]);
    expect(report.limitations.join(" ")).toContain("First time logging this exercise.");
    expect(report.limitations.join(" ")).not.toContain("90 days");
  });

  it("does not infer gains from a different exercise", () => {
    const report = generateWorkoutReport(
      workout(10, [strength([5, 5], 70), strength([20], 10, "new-exercise")]),
      [workout(9, [strength([10, 10], 50, "other")])],
    );
    expect(report.achievements).toEqual([]);
    expect(report.patterns).toEqual([]);
  });

  it("uses the nearest previous session rather than a more favorable older metric", () => {
    const report = generateWorkoutReport(workout(10, [strength([8], 60)]), [
      workout(9, [strength([8], 65)]),
      workout(8, [strength([6], 60)]),
    ]);
    expect(report.achievements).toEqual([]);
    expect(report.patterns[0]).toContain("estimated 1RM 76 kg vs 82.3 kg");
  });

  it("distinguishes a one-session drop from a consistent 4-session trend", () => {
    const current = workout(10, [strength([6, 6])]);
    const one = generateWorkoutReport(current, [workout(9, [strength([8, 8])])]);
    expect(one.patterns[0]).toContain("not an established trend");
    const trend = generateWorkoutReport(current, [
      workout(7, [strength([9, 9])]), workout(9, [strength([7, 7])]), workout(8, [strength([8, 8])]),
    ]);
    expect(trend.patterns[0]).toContain("Decreasing estimated 1RM across 4 sessions");
    expect(trend.patterns[0]).not.toMatch(/injur|overtrain|danger/i);
  });

  it("identifies positive trends only with three prior consistent sessions", () => {
    const current = workout(10, [strength([10, 10])]);
    const history = [workout(9, [strength([9, 9])]), workout(8, [strength([8, 8])]), workout(7, [strength([7, 7])])];
    expect(generateWorkoutReport(current, history).patterns[0]).toContain("Improving estimated 1RM");
    expect(generateWorkoutReport(current, history.slice(0, 2)).patterns.join(" ")).not.toContain("across 4");
    history[1] = workout(8, [strength([10, 10])]);
    expect(generateWorkoutReport(current, history).patterns.join(" ")).not.toContain("across 4");
  });

  it("ignores duplicate IDs, current/future/overlapping sessions and old history", () => {
    const current = workout(10, [strength([10])]);
    const old = {
      ...workout(1, [strength([5])], "old"),
      start_time: "2026-01-01T10:00:00Z", end_time: "2026-01-01T11:00:00Z",
    };
    const previous = workout(9, [strength([9])]);
    const report = generateWorkoutReport(current, [
      current, previous, previous, previous, workout(11, [strength([8])]),
      { ...workout(10, [strength([8])], "overlap"), end_time: "2026-11-10T10:30:00Z" },
      old,
    ]);
    expect(report.achievements[0]).toContain("estimated 1RM 66.7 kg vs 65 kg");
    expect(report.patterns.join(" ")).not.toContain("across 4");
    const oldOnly = generateWorkoutReport(current, [old]);
    expect(oldOnly.achievements[0]).toContain("in your last session of this exercise, on 1 Jan (10 months ago)");
    expect(oldOnly.limitations.join(" ")).not.toContain("First time logging");
    expect(oldOnly.patterns.join(" ")).not.toContain("3-month average");
  });

  it("does not match repeated exercise entries", () => {
    const report = generateWorkoutReport(
      workout(10, [strength([10]), strength([10])]), [workout(9, [strength([8])])],
    );
    expect(report.achievements).toEqual([]);
    expect(report.limitations.join(" ")).toContain("Repeated exercise entries");
  });

  it("still counts a history workout containing an unknown set type", () => {
    const raw = {
      ...workout(9, [strength([8, 8])]),
      exercises: [{ ...strength([8, 8]), sets: [
        { index: 0, type: "normal", weight_kg: 50, reps: 8 },
        { index: 1, type: "some_new_type", weight_kg: 50, reps: 8 },
        { index: 2, type: "normal", weight_kg: 50, reps: Infinity },
      ] }],
    };
    expect(hevyWorkoutSchema.safeParse(raw).success).toBe(false);
    const parsed = parseHistoryWorkout(raw);
    expect(parsed?.exercises[0].sets).toHaveLength(1);
    const report = generateWorkoutReport(workout(10, [strength([10, 10])]), [parsed!]);
    expect(report.achievements[0]).toContain("estimated 1RM");
    expect(parseHistoryWorkout({ id: "x" })).toBeNull();
  });

  it("compares recorded pace only for matching exercise and distance/set layouts", () => {
    const report = generateWorkoutReport(workout(10, [cardio(1500)]), [workout(9, [cardio(1650)])]);
    expect(report.achievements[0]).toContain("5:00 /km recorded pace vs 5:30 /km");
    for (const previous of [
      cardio(3000, 10000),
      { ...cardio(1650), exercise_template_id: "different-activity" },
      { ...cardio(1650), sets: [{ type: "normal" as const, distance_meters: 5000 }] },
      { ...cardio(1650), sets: [{ type: "normal" as const, distance_meters: 0, duration_seconds: 10 }] },
    ]) {
      expect(generateWorkoutReport(workout(10, [cardio(1500)]), [workout(9, [previous])]).achievements).toEqual([]);
    }
  });

  it("treats slower recorded pace as a decrease, not a medical warning", () => {
    const report = generateWorkoutReport(workout(10, [cardio(1800)]), [
      workout(9, [cardio(1700)]), workout(8, [cardio(1600)]), workout(7, [cardio(1500)]),
    ]);
    expect(report.patterns[0]).toContain("Slower recorded pace across 4");
    expect(report.achievements).toEqual([]);
  });

  it("compares intervals and single efforts by total distance and time when set counts differ", () => {
    const intervals = (distances: number[]): Exercise => ({
      ...cardio(0),
      sets: distances.map((distance_meters, index) => ({
        index, type: "normal", distance_meters, duration_seconds: distance_meters * 0.3,
      })),
    });
    const report = generateWorkoutReport(workout(10, [cardio(1400)]), [workout(9, [intervals([2500, 2500])])]);
    expect(report.achievements[0]).toContain("1 set vs 2");
    const far = generateWorkoutReport(workout(10, [intervals([1000, 4000])]), [workout(9, [cardio(1500, 10000)])]);
    expect(far.achievements).toEqual([]);
  });

  it("avoids treating small variation or unchanged metrics as negative patterns or a plateau", () => {
    const report = generateWorkoutReport(workout(10, [cardio(1510)]), [workout(9, [cardio(1500)])]);
    expect(report.achievements).toEqual([]);
    expect(report.patterns[0]).toContain("No notable change");
    const unchanged = generateWorkoutReport(workout(10, [strength([8])]), [workout(9, [strength([8])])]);
    expect(unchanged.patterns[0]).toContain("No notable change");
  });

  it("renders bounded Markdown and escapes untrusted workout/exercise text", () => {
    const report = generateWorkoutReport(
      { ...workout(10, [strength([10])]), title: "[click](https://bad.example) <script>\n# injected" },
      [workout(9, [strength([8])])],
    );
    const rendered = renderWorkoutReport(report);
    expect(rendered).toContain("### Bench press");
    expect(rendered).not.toContain("[click]");
    expect(rendered).not.toContain("<script>");
    expect(rendered).not.toContain("\n# injected");
    report.exercises[0].lines.push("x".repeat(30000));
    expect(renderWorkoutReport(report).length).toBeLessThanOrEqual(20000);
  });
});

describe("3-month average and best", () => {
  const bench = (weight: number) => strength([5, 5, 5], weight);

  it("shows the average only with at least 3 previous sessions", () => {
    const two = generateWorkoutReport(workout(10, [bench(60)]), [workout(9, [bench(55)]), workout(8, [bench(50)])]);
    expect(two.achievements.join(" ")).not.toContain("3-month average");
    const three = generateWorkoutReport(workout(10, [bench(60)]), [workout(9, [bench(55)]), workout(8, [bench(50)]), workout(7, [bench(45)])]);
    expect(three.achievements[0]).toContain("+20% vs your 3-month average (58.3 kg)");
  });

  it("never mentions a 3-month best", () => {
    const rendered = renderWorkoutReport(generateWorkoutReport(workout(10, [bench(50)]), [workout(9, [bench(52)]), workout(5, [bench(60)])]));
    expect(rendered).not.toMatch(/3-month best/i);
    const slower = generateWorkoutReport(workout(10, [cardio(1700)]), [workout(9, [cardio(1550)])]);
    expect(slower.patterns.join(" ")).not.toMatch(/3-month best/i);
  });

  it("treats a value within 2% of the previous session as about the same", () => {
    const report = generateWorkoutReport(workout(10, [bench(60)]), [workout(9, [bench(59.5)])]);
    expect(report.patterns[0]).toContain("No notable change");
    expect(report.achievements).toEqual([]);
  });

  it("uses best-set reps for bodyweight exercises", () => {
    const report = generateWorkoutReport(workout(10, [strength([12], 0)]), [workout(9, [strength([10, 10], 0)]), workout(5, [strength([8], 0)]), workout(2, [strength([9], 0)])]);
    expect(report.achievements[0]).toContain("+33.3% vs your 3-month average (9 reps)");
  });

  it("uses recorded pace with faster being better", () => {
    const report = generateWorkoutReport(workout(10, [cardio(1500)]), [workout(9, [cardio(1550)]), workout(5, [cardio(1600)]), workout(2, [cardio(1650)])]);
    expect(report.achievements[0]).toContain("faster than your 3-month average (5:20 /km recorded pace)");
  });

  it("makes no history claims for a first-time exercise", () => {
    const report = generateWorkoutReport(workout(10, [bench(60)]), [workout(9, [strength([5], 50, "squat")])]);
    expect(report.achievements).toEqual([]);
    expect(report.limitations.join(" ")).toContain("First time logging this exercise");
  });

  it("displays averages and bests in lb", () => {
    const report = generateWorkoutReport(workout(10, [bench(60)]), [workout(9, [bench(50)]), workout(8, [bench(50)]), workout(7, [bench(50)])], "lb");
    expect(report.achievements[0]).toContain("vs your 3-month average (128.6 lb)");
  });

  it("stays within the render cap", () => {
    const many = Array.from({ length: 20 }, (_, i) => strength([5, 5, 5], 60 + i, `ex${i}`));
    const past = Array.from({ length: 6 }, (_, d) => workout(d + 1, many.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, weight_kg: 40 })) }))));
    const rendered = renderWorkoutReport(generateWorkoutReport(workout(10, many), past));
    expect(rendered.length).toBeLessThanOrEqual(20000);
  });

  it("adapts exercise_history sets into sessions, dropping bad sets and the current workout", () => {
    const entry = (id: string, day: number, extra: object = {}) => ({
      workout_id: id, workout_title: "T", workout_start_time: `2026-11-0${day}T10:00:00Z`,
      workout_end_time: `2026-11-0${day}T11:00:00Z`, exercise_template_id: "bench", weight_kg: 50, reps: 5, set_type: "normal", ...extra,
    });
    const sessions = historyFromExerciseHistory([{ templateId: "bench", title: "Bench", entries: [
      entry("a", 1), entry("a", 1), entry("a", 1, { reps: "x" }), entry("a", 1, { set_type: "bogus" }), entry("cur", 2), null, entry("b", 3),
    ] }], "cur");
    expect(sessions.map((w) => [w.id, w.exercises[0].sets.length])).toEqual([["a", 2], ["b", 1]]);
  });
});

const chartSchema = z.object({
  v: z.literal(2),
  exercise_template_id: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
  title: z.string().min(1).max(80),
  current_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  series: z.array(z.object({
    key: z.enum(["volume", "max_weight", "total_reps", "best_reps", "longest_hold", "total_hold"]),
    label: z.string().min(1).max(40),
    unit: z.enum(["kg", "lb", "reps"]),
    points: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), value: z.number().finite().min(0) }).strict()).min(2).max(60),
  }).strict()).min(1).max(2),
}).strict();

function chartsIn(markdown: string) {
  return [...markdown.matchAll(/```nakama-chart\n([^\n]*)\n```/g)].map((match) => chartSchema.parse(JSON.parse(match[1])));
}

describe("chart blocks", () => {
  const bench = (weight: number, reps = [5, 5, 5], id = "bench") => strength(reps, weight, id);

  it("charts volume and max weight per session, oldest first, ending with the current workout", () => {
    const report = generateWorkoutReport(workout(10, [bench(62.5, [8, 7, 6])]), [
      workout(9, [bench(60, [8, 8, 7])]), workout(3, [bench(55, [5])]),
    ]);
    const rendered = renderWorkoutReport(report);
    const [chart] = chartsIn(rendered);
    expect(chart.title).toBe("Bench press");
    expect(chart.exercise_template_id).toBe("bench");
    expect(chart.current_date).toBe("2026-11-10");
    expect(chart.series.map((s) => s.key)).toEqual(["volume", "max_weight"]);
    expect(chart.series[0].points).toEqual([
      { date: "2026-11-03", value: 275 }, { date: "2026-11-09", value: 1380 }, { date: "2026-11-10", value: 1312.5 },
    ]);
    expect(chart.series[1].points.map((p) => p.value)).toEqual([55, 60, 62.5]);
    expect(chart.series.every((s) => s.unit === "kg")).toBe(true);
    // Block sits directly under its exercise's bullets.
    expect(rendered).toMatch(/### Bench press\n\n(- [^\n]*\n)+\n```nakama-chart\n/);
  });

  it("uses lb values rounded to one decimal", () => {
    const report = generateWorkoutReport(workout(10, [bench(60, [5])]), [workout(9, [bench(50, [5])])], "lb");
    const [chart] = chartsIn(renderWorkoutReport(report));
    expect(chart.series[0].unit).toBe("lb");
    expect(chart.series[0].points.map((p) => p.value)).toEqual([551.2, 661.4]);
    expect(chart.series[1].points.map((p) => p.value)).toEqual([110.2, 132.3]);
  });

  it("charts total reps for bodyweight exercises", () => {
    const report = generateWorkoutReport(workout(10, [bench(0, [12, 10])]), [workout(9, [bench(0, [10, 10, 8])])]);
    const [chart] = chartsIn(renderWorkoutReport(report));
    expect(chart.series.map((s) => s.key)).toEqual(["total_reps", "best_reps"]);
    expect(chart.series[0]).toMatchObject({ key: "total_reps", unit: "reps" });
    expect(chart.series[0].points.map((p) => p.value)).toEqual([28, 22]);
    expect(chart.series[1]).toMatchObject({ key: "best_reps", label: "Max reps per set", unit: "reps" });
    expect(chart.series[1].points.map((p) => p.value)).toEqual([10, 12]);
  });

  it("does not chart cardio, a first-time exercise, or repeated entries", () => {
    expect(renderWorkoutReport(generateWorkoutReport(workout(10, [cardio(1500)]), [workout(9, [cardio(1650)])]))).not.toContain("nakama-chart");
    const first = renderWorkoutReport(generateWorkoutReport(workout(10, [bench(60)]), [workout(9, [bench(50, [5], "other")])]));
    expect(first).not.toContain("nakama-chart");
    expect(first).toContain("First time logging this exercise.");
    expect(renderWorkoutReport(generateWorkoutReport(workout(10, [bench(60), bench(60)]), [workout(9, [bench(50)])]))).not.toContain("nakama-chart");
  });

  it("caps charts at 8 exercises in workout order and 60 points", () => {
    const names = Array.from({ length: 10 }, (_, i) => ({ ...bench(60), title: `Ex ${i}`, exercise_template_id: `e${i}` }));
    const history = [workout(9, names.map((e) => ({ ...e })))];
    const charts = chartsIn(renderWorkoutReport(generateWorkoutReport(workout(10, names), history)));
    expect(charts.map((c) => c.title)).toEqual(names.slice(0, 8).map((e) => e.title));

    const day = (n: number) => new Date(Date.UTC(2026, 10, 10) - n * 86400000).toISOString().slice(0, 10);
    const long = Array.from({ length: 70 }, (_, n) => ({
      ...workout(1, [bench(50)], `h${n}`),
      start_time: `${day(n + 1)}T10:00:00Z`, end_time: `${day(n + 1)}T11:00:00Z`,
    }));
    const [one] = chartsIn(renderWorkoutReport(generateWorkoutReport(workout(10, [bench(60)]), long)));
    expect(one.series[0].points).toHaveLength(60);
    expect(one.series[0].points.at(-1)?.date).toBe("2026-11-10");
  });

  it("never emits Comparison limits or generic boilerplate", () => {
    const rendered = renderWorkoutReport(generateWorkoutReport(workout(10, [bench(60), cardio(1500)]), [workout(9, [bench(50), cardio(1650)])]));
    expect(rendered).not.toMatch(/Comparison limits|diagnos|not a health assessment|Epley/i);
  });

  it("drops whole trailing charts, never cutting inside a block, when over the size cap", () => {
    const report = generateWorkoutReport(workout(10, [bench(60), { ...bench(60), title: "Squat", exercise_template_id: "squat" }]), [
      workout(9, [bench(50), { ...bench(50), title: "Squat", exercise_template_id: "squat" }]),
    ]);
    const full = renderWorkoutReport(report);
    expect(chartsIn(full)).toHaveLength(2);
    const firstChart = chartsIn(full)[0];
    report.exercises[0].lines.push("y".repeat(20000 - full.length + 200 - 0));
    const trimmed = renderWorkoutReport(report);
    expect(trimmed.length).toBeLessThanOrEqual(20000);
    expect(chartsIn(trimmed).length).toBeLessThan(2);
    expect((trimmed.match(/```/g) ?? []).length % 2).toBe(0);
    expect(firstChart.title).toBe("Bench press");
  });
});

const plain = (line: string) => line.replace(/^[^:]+: /, "");

describe("all-time PRs", () => {
  const sets = (pairs: [number, number][]): Exercise => ({
    title: "Bench press", exercise_template_id: "bench",
    sets: pairs.map(([weight_kg, reps], index) => ({ index, type: "normal", weight_kg, reps })),
  });
  const old = (id: string, date: string, exercise: Exercise): HevyWorkout => ({
    ...workout(1, [exercise], id), start_time: `${date}T10:00:00Z`, end_time: `${date}T11:00:00Z`,
  });
  const prs = (current: Exercise, past: HevyWorkout[], units: "kg" | "lb" = "kg") =>
    generateWorkoutReport(workout(10, [current]), past, units).prs.map(plain);

  it("flags both a heaviest-weight and an estimated 1RM PR, e1RM first, with previous best and date", () => {
    const lines = prs(sets([[70, 3]]), [old("a", "2026-03-14", sets([[60, 8]])), old("b", "2026-04-02", sets([[65, 5]]))]);
    expect(lines).toEqual([
      "🏆 New PR: estimated 1RM 77 kg (previous best 76 kg, 14 Mar)",
      "🏆 New PR: heaviest weight 70 kg (previous best 65 kg, 2 Apr)",
    ]);
  });

  it("flags only the e1RM when the heaviest weight is not beaten", () => {
    const lines = prs(sets([[60, 12]]), [old("a", "2026-04-02", sets([[65, 3]]))]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toBe("🏆 New PR: estimated 1RM 84 kg (previous best 71.5 kg, 2 Apr)");
    expect(lines[0]).not.toContain("heaviest");
  });

  it("flags only heaviest weight when the e1RM is not beaten", () => {
    const lines = prs(sets([[70, 1]]), [old("a", "2026-04-02", sets([[60, 12]]))]);
    expect(lines).toEqual(["🏆 New PR: heaviest weight 70 kg (previous best 60 kg, 2 Apr)"]);
  });

  it("shows no PR when neither is beaten, and a tie is not a PR", () => {
    expect(prs(sets([[60, 5]]), [old("a", "2026-04-02", sets([[70, 5]]))])).toEqual([]);
    expect(prs(sets([[70, 5]]), [old("a", "2026-04-02", sets([[70, 5]]))])).toEqual([]);
    const rendered = renderWorkoutReport(generateWorkoutReport(workout(10, [sets([[70, 5]])]), [old("a", "2026-04-02", sets([[70, 5]]))]));
    expect(rendered).not.toContain("🏆");
  });

  it("never flags a PR on the first-ever session of an exercise", () => {
    expect(prs(sets([[100, 5]]), [])).toEqual([]);
    expect(prs(sets([[100, 5]]), [old("a", "2026-04-02", { ...sets([[50, 5]]), exercise_template_id: "other" })])).toEqual([]);
  });

  it("needs to beat every earlier session, including ones older than 90 days", () => {
    const past = [old("ancient", "2025-01-05", sets([[90, 5]])), workout(9, [sets([[60, 5]])])];
    expect(prs(sets([[80, 5]]), past)).toEqual([]);
    const lines = prs(sets([[95, 5]]), past);
    expect(lines[1]).toBe("🏆 New PR: heaviest weight 95 kg (previous best 90 kg, 5 Jan 2025)");
  });

  it("uses old history for PRs and a last-session comparison, but not for averages or charts", () => {
    const past = [old("ancient", "2025-01-05", sets([[60, 5]]))];
    const rendered = renderWorkoutReport(generateWorkoutReport(workout(10, [sets([[95, 5]])]), past));
    expect(rendered).toContain("🏆 New PR");
    expect(rendered).toContain("in your last session of this exercise, on 5 Jan 2025 (");
    expect(rendered).not.toContain("First time logging");
    expect(rendered).not.toContain("nakama-chart");
    expect(rendered).not.toContain("Not enough history");
  });

  it("flags a bodyweight most-reps-in-a-set PR", () => {
    const body = (reps: number[]): Exercise => ({
      title: "Pull-up", exercise_template_id: "pull",
      sets: reps.map((count, index) => ({ index, type: "normal", weight_kg: 0, reps: count })),
    });
    const pastSession = old("a", "2026-10-21", body([8, 6]));
    const report = generateWorkoutReport(workout(10, [body([9, 5])]), [pastSession]);
    expect(report.prs.map(plain)).toEqual(["🏆 New PR: 9 reps in a set (previous best 8, 21 Oct)"]);
    expect(generateWorkoutReport(workout(10, [body([8])]), [pastSession]).prs).toEqual([]);
  });

  it("converts PR values to lb and puts the PR lines first under the exercise heading", () => {
    const report = generateWorkoutReport(workout(10, [sets([[70, 5]])]), [old("a", "2026-04-02", sets([[60, 5]]))], "lb");
    expect(plain(report.prs[1])).toBe("🏆 New PR: heaviest weight 154.3 lb (previous best 132.3 lb, 2 Apr)");
    expect(renderWorkoutReport(report)).toMatch(/### Bench press\n\n- Top set 154\.3 lb × 5 · [^\n]*\n- 🏆 New PR: estimated 1RM/);
  });
});

describe("session stats and last-session-ever comparison", () => {
  const plank = (seconds: number[]): Exercise => ({
    title: "Plank", exercise_template_id: "plank",
    sets: seconds.map((duration, index) => ({ index, type: "normal" as const, duration_seconds: duration })),
  });
  const dated = (date: string, exercises: Exercise[], id: string): HevyWorkout => ({
    id, title: "Core", start_time: `${date}T10:00:00Z`, end_time: `${date}T10:30:00Z`, exercises,
  });
  const current = (exercises: Exercise[]) => dated("2026-11-13", exercises, "now");

  it("states the plank's own stats, the PR and the comparison with the last session 4 months ago", () => {
    const report = generateWorkoutReport(current([plank([120, 90])]), [dated("2026-07-13", [plank([96])], "old")]);
    const lines = report.exercises[0].lines;
    expect(lines[0]).toBe("Longest hold 2:00 · total hold time 3:30 over 2 sets");
    expect(report.exercises[0].stats).toBe(lines[0]);
    expect(lines.join("\n")).toContain("🏆 New PR: longest hold 2:00 (previous best 1:36, 13 Jul)");
    expect(lines.join("\n")).toContain("longest hold 2:00 vs 1:36 (+25%)");
    expect(lines.join("\n")).toContain("in your last session of this exercise, on 13 Jul (4 months ago)");
    expect(lines.join("\n")).not.toContain("First time");
    const rendered = renderWorkoutReport(report);
    expect(rendered).toContain("### Plank\n\n- Longest hold 2:00");
  });

  it("only says first time for an exercise never logged before", () => {
    const report = generateWorkoutReport(current([plank([60])]), []);
    expect(report.exercises[0].lines).toEqual(["Longest hold 1:00 · total hold time 1:00 over 1 set", "First time logging this exercise."]);
  });

  it("states stats for bodyweight, strength (kg and lb) and pace", () => {
    const body: Exercise = { title: "Sit-up", exercise_template_id: "situp", sets: [22, 20, 16].map((reps, index) => ({ index, type: "normal" as const, reps })) };
    const lift = (): Exercise => ({ title: "Bench", exercise_template_id: "bench",
      sets: [{ index: 0, type: "normal", weight_kg: 62.5, reps: 8 }, { index: 1, type: "normal", weight_kg: 62.5, reps: 8 }, { index: 2, type: "normal", weight_kg: 60, reps: 8 }] });
    const run: Exercise = { title: "Run", exercise_template_id: "run", sets: [{ index: 0, type: "normal", distance_meters: 5000, duration_seconds: 1500 }] };
    const stats = (exercise: Exercise, units?: "kg" | "lb") => generateWorkoutReport(current([exercise]), [], units).exercises[0].stats;
    expect(stats(body)).toBe("Best set 22 reps · 58 total reps over 3 sets");
    expect(stats(lift())).toBe("Top set 62.5 kg × 8 · estimated 1RM 79.2 kg · volume 1,480 kg over 3 sets");
    expect(stats(lift(), "lb")).toBe("Top set 137.8 lb × 8 · estimated 1RM 174.5 lb · volume 3,262.8 lb over 3 sets");
    expect(stats(run)).toBe("Distance 5 km · time 25:00 · 5:00 /km recorded pace over 1 set");
  });

  it("charts sit-ups with total reps and max reps per set", () => {
    const body = (reps: number[]): Exercise => ({ title: "Sit-up", exercise_template_id: "situp", sets: reps.map((count, index) => ({ index, type: "normal" as const, reps: count })) });
    const report = generateWorkoutReport(current([body([22, 20])]), [dated("2026-11-06", [body([18, 15])], "prev")]);
    expect(report.exercises[0].chart?.series.map((s) => [s.key, s.label, s.points.map((p) => p.value)])).toEqual([
      ["total_reps", "Total reps", [33, 42]], ["best_reps", "Max reps per set", [18, 22]],
    ]);
  });

  it("charts from the last 365 days when nothing is recent, and not at all beyond that", () => {
    const within = generateWorkoutReport(current([plank([120])]), [dated("2026-07-13", [plank([96])], "old")]);
    expect(within.exercises[0].chart?.series[0].points).toEqual([{ date: "2026-07-13", value: 96 }, { date: "2026-11-13", value: 120 }]);
    expect(within.exercises[0].comparison).toBeDefined();
    const beyond = generateWorkoutReport(current([plank([120])]), [dated("2025-07-01", [plank([96])], "ancient")]);
    expect(beyond.exercises[0].chart).toBeUndefined();
    expect(renderWorkoutReport(beyond)).not.toContain("nakama-chart");
    expect(beyond.exercises[0].lines[0]).toBe("Longest hold 2:00 · total hold time 2:00 over 1 set");
    expect(beyond.exercises[0].lines.join("\n")).toContain("in your last session of this exercise, on 1 Jul 2025 (");
  });
});
