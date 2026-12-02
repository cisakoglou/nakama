import type { WorkoutReport } from "@/lib/workout-report";

export type WorkoutDebrief = {
  assessment: "starting_point" | "limited_data" | "progressing" | "mixed" | "steady" | "lower_today" | "repeated_dip";
  takeaway: string;
  observations: string[];
  coverage: string;
  question: string | null;
  narration: "facts" | "ai" | "unavailable";
};

const TAKEAWAYS: Record<WorkoutDebrief["assessment"], string> = {
  starting_point: "This session gives us a starting point. There is not enough comparable recent history to describe a change yet.",
  limited_data: "There is not enough supported working-set data to interpret this session. The exercise details show what could and could not be compared.",
  progressing: "There is progress to acknowledge in the recorded results. It does not have to happen in every exercise to be worth noticing.",
  mixed: "There is progress here alongside something worth understanding. The recorded results do not tell just one story.",
  steady: "The comparable results stayed close to your recent sessions. A new best is not the only reason to reflect on a workout.",
  lower_today: "Some comparable results were lower today. The numbers alone cannot tell us whether that was planned or how the session felt.",
  repeated_dip: "Some comparable results have been moving down across several sessions. That is worth talking through, not turning into a judgment about your workout.",
};

export function createWorkoutDebrief(report: WorkoutReport): WorkoutDebrief {
  const compared = report.exercises.filter((exercise) => exercise.comparison);
  const lower = compared.filter((exercise) => exercise.comparison!.direction === "down");
  const improving = compared.filter((exercise) => exercise.comparison!.direction === "up");
  const records = report.exercises.filter((exercise) => exercise.records.length > 0);
  const repeatedDip = lower.find((exercise) => exercise.comparison!.trend === "down");
  const hasProgress = improving.length > 0 || records.length > 0;
  const assessment: WorkoutDebrief["assessment"] = lower.length && hasProgress ? "mixed"
    : repeatedDip ? "repeated_dip"
      : lower.length ? "lower_today"
        : hasProgress ? "progressing"
          : compared.length ? "steady"
            : report.exercises.some((exercise) => exercise.supported) ? "starting_point" : "limited_data";

  const concern = repeatedDip ?? lower.find((exercise) => exercise.comparison!.noteworthy) ?? lower[0];
  const highlight = records[0] ?? improving.find((exercise) => exercise.comparison!.trend === "up") ?? improving[0];
  const observations: string[] = [];
  if (concern) observations.push(`${concern.name}: ${concern.comparison!.fact}`);
  if (highlight) observations.push(`${highlight.name}: ${highlight.records[0] ?? highlight.comparison!.fact}`);
  if (!observations.length && compared[0]) observations.push(`${compared[0].name}: ${compared[0].comparison!.fact}`);

  let question: string | null = null;
  if (concern?.comparison?.noteworthy) {
    question = concern.comparison.trend === "down"
      ? `Has anything changed in how you approach ${concern.name} over these recent sessions?`
      : `Was the lower result on ${concern.name} planned, or did it feel harder than usual?`;
  } else if (records[0]) {
    question = `How did that new recorded best on ${records[0].name} feel?`;
  }

  return {
    assessment, takeaway: TAKEAWAYS[assessment], observations, question, narration: "facts",
    coverage: `${compared.length} of ${report.exercises.length} exercise entries have comparable working-set results from earlier sessions. These are exercise-level comparisons, not a score for the whole workout.`,
  };
}
