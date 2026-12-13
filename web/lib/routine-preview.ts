import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { z } from "zod";

export type Units = "kg" | "lb";
type SetKind = "warmup" | "normal" | "failure" | "dropset";

export type PreviewSet = {
  label: string; kind: SetKind;
  weight: string | null; reps: string | null; duration: string | null; distance: string | null;
};
export type PreviewExercise = {
  templateId: string; name: string | null; notes: string | null; rest: string | null;
  supersetId: number | null; sets: PreviewSet[];
  /** Only set for updates whose current routine is known. */
  change?: "added" | "changed" | "unchanged";
};
export type RoutinePreview = {
  kind: "create" | "update"; title: string; previousTitle: string | null; notes: string | null;
  units: Units; exercises: PreviewExercise[];
  removed: { templateId: string; name: string | null }[];
  /** False for an update whose current routine was not loaded in this chat, so no comparison is possible. */
  compared: boolean;
};

const KG_TO_LB = 2.2046226218;
const count = z.number().finite().nullish();
const set = z.object({
  type: z.enum(["warmup", "normal", "failure", "dropset"]).nullish(),
  weight_kg: count, reps: count, distance_meters: count, duration_seconds: count,
  rep_range: z.object({ start: count, end: count }).nullish(),
});
const exercise = z.object({
  exercise_template_id: z.string().min(1), title: z.string().nullish(), notes: z.string().nullish(),
  rest_seconds: count, superset_id: count, supersets_id: count, sets: z.array(set).default([]),
});
const jsonArray = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((value) => {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value) as unknown; } catch { return value; }
}, schema);
const routine = z.object({
  title: z.string().min(1), notes: z.string().nullish(), exercises: jsonArray(z.array(exercise).min(1)),
});
const toolInput = z.object({ routine_id: z.string().optional(), routine });
const savedRoutine = z.object({
  id: z.string(), title: z.string().nullish(), exercises: z.array(exercise).default([]),
});
const template = z.object({ id: z.string().min(1), title: z.string().min(1) });

type Exercise = z.infer<typeof exercise>;
type SavedRoutine = z.infer<typeof savedRoutine>;

function json(output: unknown): unknown {
  if (typeof output !== "string") return output;
  // Write tools may append a plain-text warning after the JSON body.
  for (const candidate of [output, output.split("\n").slice(0, -1).join("\n")]) {
    try { return JSON.parse(candidate) as unknown; } catch { /* not JSON */ }
  }
  return null;
}

function toolOutputs(messages: UIMessage[]) {
  return messages.flatMap((message) => message.parts.filter(isToolUIPart))
    .filter((part) => part.state === "output-available")
    .map((part) => ({ name: getToolName(part), output: json(part.output) }));
}

/** Exercise names Nakama already looked up in this chat, keyed by Hevy template ID. */
export function knownExerciseNames(messages: UIMessage[]) {
  const names = new Map<string, string>();
  for (const { name, output } of toolOutputs(messages)) {
    if (name === "search-exercise-templates" || name === "get-exercise-template") {
      for (const item of Array.isArray(output) ? output : [output]) {
        const parsed = template.safeParse(item);
        if (parsed.success) names.set(parsed.data.id, parsed.data.title);
      }
    }
    if (name === "get-routine") {
      const parsed = savedRoutine.safeParse(output);
      for (const entry of parsed.success ? parsed.data.exercises : []) {
        if (entry.title) names.set(entry.exercise_template_id, entry.title);
      }
    }
  }
  return names;
}

/** The latest saved version of each routine Nakama loaded in this chat. */
export function knownRoutines(messages: UIMessage[]) {
  const routines = new Map<string, SavedRoutine>();
  for (const { name, output } of toolOutputs(messages)) {
    if (name !== "get-routine") continue;
    const parsed = savedRoutine.safeParse(output);
    if (parsed.success) routines.set(parsed.data.id, parsed.data);
  }
  return routines;
}

function decimal(value: number) {
  return String(Math.round(value * 10) / 10);
}

function weight(kg: number | null | undefined, units: Units) {
  return kg == null ? null : decimal(units === "lb" ? kg * KG_TO_LB : kg);
}

function reps(entry: z.infer<typeof set>) {
  if (entry.reps != null) return String(entry.reps);
  const start = entry.rep_range?.start;
  const end = entry.rep_range?.end;
  if (start != null && end != null) return start === end ? String(start) : `${start}–${end}`;
  if (start != null) return `${start}+`;
  return end != null ? `≤${end}` : null;
}

function clock(seconds: number) {
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  return minutes ? `${minutes}:${String(whole % 60).padStart(2, "0")}` : `${whole}s`;
}

function rest(seconds: number | null | undefined) {
  if (seconds == null) return null;
  if (seconds === 0) return "Off";
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return [minutes ? `${minutes}min` : "", remainder ? `${remainder}s` : ""].filter(Boolean).join(" ");
}

function distance(meters: number | null | undefined) {
  if (meters == null) return null;
  return meters >= 1000 ? `${decimal(meters / 1000)} km` : `${decimal(meters)} m`;
}

/** Hevy numbers working sets and marks warm-up, failure and drop sets with a letter. */
function sets(entries: z.infer<typeof set>[], units: Units): PreviewSet[] {
  let number = 0;
  return entries.map((entry) => {
    const kind = entry.type ?? "normal";
    const label = kind === "warmup" ? "W" : kind === "failure" ? "F" : kind === "dropset" ? "D" : String(++number);
    return {
      label, kind, weight: weight(entry.weight_kg, units), reps: reps(entry),
      duration: entry.duration_seconds == null ? null : clock(entry.duration_seconds),
      distance: distance(entry.distance_meters),
    };
  });
}

function signature(entry: Exercise) {
  return JSON.stringify([
    entry.notes || null, entry.rest_seconds ?? null, entry.superset_id ?? entry.supersets_id ?? null,
    entry.sets.map((item) => [item.type ?? "normal", item.weight_kg ?? null, reps(item), item.duration_seconds ?? null, item.distance_meters ?? null]),
  ]);
}

export function isRoutineWrite(toolName: string) {
  return toolName === "create-routine" || toolName === "update-routine";
}

/** A Hevy-style view of a proposed routine write, or null when the proposal can't be read. */
export function routinePreview(
  toolName: string, input: unknown, units: Units,
  names: ReadonlyMap<string, string> = new Map(), routines: ReadonlyMap<string, SavedRoutine> = new Map(),
): RoutinePreview | null {
  if (!isRoutineWrite(toolName)) return null;
  const parsed = toolInput.safeParse(input);
  if (!parsed.success) return null;
  const proposal = parsed.data.routine;
  const current = toolName === "update-routine" && parsed.data.routine_id ? routines.get(parsed.data.routine_id) : undefined;
  const unmatched = current ? [...current.exercises] : [];
  const exercises = proposal.exercises.map((entry): PreviewExercise => {
    const preview: PreviewExercise = {
      templateId: entry.exercise_template_id, name: names.get(entry.exercise_template_id) ?? null,
      notes: entry.notes || null, rest: rest(entry.rest_seconds),
      supersetId: entry.superset_id ?? entry.supersets_id ?? null, sets: sets(entry.sets, units),
    };
    if (!current) return preview;
    const index = unmatched.findIndex((previous) => previous.exercise_template_id === entry.exercise_template_id);
    if (index < 0) return { ...preview, change: "added" };
    const [previous] = unmatched.splice(index, 1);
    return { ...preview, change: signature(previous) === signature(entry) ? "unchanged" : "changed" };
  });
  return {
    kind: toolName === "create-routine" ? "create" : "update",
    title: proposal.title,
    previousTitle: current?.title && current.title !== proposal.title ? current.title : null,
    notes: proposal.notes || null, units, exercises,
    removed: unmatched.map((entry) => ({
      templateId: entry.exercise_template_id, name: entry.title ?? names.get(entry.exercise_template_id) ?? null,
    })),
    compared: toolName === "create-routine" || Boolean(current),
  };
}
