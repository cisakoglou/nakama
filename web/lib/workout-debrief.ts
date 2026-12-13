import type { Consistency, ExerciseReport, WorkoutReport } from "@/lib/workout-report";

export type WorkoutDebrief = {
  assessment: "starting_point" | "limited_data" | "progressing" | "mixed" | "steady" | "lower_today" | "repeated_dip";
  takeaway: string;
  /** Wins first, then anything lower, each as recorded evidence. */
  observations: string[];
  /** Up to two achievable targets for the next session. */
  next: string[];
  /** Short notification title that leads with the best moment of the session. */
  headline: string;
  narration: "facts" | "ai" | "unavailable";
};

const TAKEAWAYS: Record<WorkoutDebrief["assessment"], string[]> = {
  starting_point: ["First one on the books 🙌 This session is your baseline, so from here on every rep has something to build on."],
  limited_data: ["Workout logged, nice work getting it done 👊 There was not much I could compare this time, but everything you did is in the details below."],
  progressing: ["That was a strong session 💪 You moved forward today, and the work you have been putting in is showing."],
  mixed: ["Some real wins in there today 💪 Not everything has to go up every session, and you put the work in where it counts."],
  steady: [
    "Solid, steady session 👊 Matching your recent level is exactly how strength gets built, one session at a time.",
    "Another solid one 👊 Holding your level session after session is what progress is built on.",
  ],
  lower_today: [
    "You showed up and got the work done 👊 A few numbers sat a little lower today, and that is a normal part of training.",
    "Session done 👊 Not every day is a high-numbers day, and today still moves you forward.",
    "Good on you for getting it in 👊 A couple of numbers were a little lower, which is just how training goes sometimes.",
  ],
  repeated_dip: [
    "You keep showing up, and that matters most 👊 A few numbers have been lower lately. Whenever you like, I am happy to help adjust the plan with you.",
    "Getting it done on the harder days is what builds the long game 👊 Some numbers have dipped lately, and we can look at the plan together whenever you want.",
    "Another session in, and that consistency counts 👊 Things have been a bit lower recently, so just say the word if you want to change anything up.",
  ],
};

const FALLBACK_HEADLINES: Partial<Record<WorkoutDebrief["assessment"], string[]>> = {
  steady: ["Steady session, nicely done 👊", "Another solid one in the books 👊", "Holding strong today 👊"],
  starting_point: ["Your baseline is set 🙌"],
  limited_data: ["Workout logged, nice work 👊", "Another one in the books 🙌"],
};
const TOUGH_HEADLINES = ["You showed up today 👊", "Session done, and that counts 👊", "Another one in the books 🙌", "Work done for today 👊"];

// Stable per workout, so a report never changes wording between renders.
function pick<T>(options: T[], seed: string) {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return options[hash % options.length];
}

function ordinal(value: number) {
  const tens = value % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : ["th", "st", "nd", "rd"][value % 10] ?? "th";
  return `${value}${suffix}`;
}

function rhythm({ sessionsThisWeek, weekStreak, daysSinceLast }: Consistency) {
  if (daysSinceLast !== null && daysSinceLast >= 10) {
    return { headline: `Back at it after ${daysSinceLast} days 🙌`, line: `Back at it after ${daysSinceLast} days. Welcome back 🙌` };
  }
  if (sessionsThisWeek >= 2) {
    return { headline: `${ordinal(sessionsThisWeek)} session this week 👊`, line: `That's your ${ordinal(sessionsThisWeek)} session this week 👊` };
  }
  if (weekStreak >= 3) {
    return { headline: `${weekStreak} weeks in a row 🔥`, line: `That's ${weekStreak} weeks in a row of training 🔥` };
  }
  return null;
}

function short(exercise: ExerciseReport) {
  return exercise.name.length > 48 ? `${exercise.name.slice(0, 47).trimEnd()}…` : exercise.name;
}

function headline(report: WorkoutReport, assessment: WorkoutDebrief["assessment"], record?: ExerciseReport, improving: ExerciseReport[] = []) {
  if (record) return `New best on ${short(record)} 🎉`;
  if (improving.length > 1) return `${improving.length} exercises moved up today 💪`;
  if (improving[0]) return `${short(improving[0])} moved up today 💪`;
  return rhythm(report.consistency)?.headline ?? pick(FALLBACK_HEADLINES[assessment] ?? TOUGH_HEADLINES, report.workoutId);
}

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
  if (!highlight && report.workingSets > 0 && compared.length) {
    const exercises = report.exercises.length;
    observations.push(`You put in ${report.workingSets} working ${report.workingSets === 1 ? "set" : "sets"} across ${exercises} ${exercises === 1 ? "exercise" : "exercises"} 👊`);
  }
  if (highlight) observations.push(`${highlight.name}: ${highlight.records[0] ?? highlight.comparison!.fact}`);
  const routine = rhythm(report.consistency);
  if (routine) observations.push(routine.line);
  if (concern) {
    const lowerWord = /\bpace\b/i.test(concern.comparison!.fact) ? "slower" : "lower";
    observations.push(concern.comparison!.trend === "down"
      ? `${concern.name} has been a bit ${lowerWord} over your last few sessions. That is a normal part of training.`
      : `${concern.name} came in a little ${lowerWord} today. One session is not a trend, so no stress.`);
  }
  if (!highlight && !concern && compared[0]) observations.push(`${compared[0].name}: ${compared[0].comparison!.fact}`);

  const targets = [...new Set([highlight, concern, ...compared])]
    .filter((exercise): exercise is ExerciseReport => Boolean(exercise?.next));
  const next = targets.slice(0, 2).map((exercise) => `${exercise.name}: ${exercise.next}.`);

  return {
    assessment, takeaway: pick(TAKEAWAYS[assessment], report.workoutId), observations, next,
    headline: headline(report, assessment, records[0], improving), narration: "facts",
  };
}
