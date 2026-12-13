"use client";

import React, { useEffect, useMemo, useState } from "react";
import type { PreviewExercise, RoutinePreview } from "@/lib/routine-preview";

function useMissingNames(exercises: PreviewExercise[], removed: RoutinePreview["removed"]) {
  const missing = useMemo(() => [...new Set([...exercises, ...removed]
    .filter((entry) => !entry.name).map((entry) => entry.templateId))].slice(0, 30), [exercises, removed]);
  const key = missing.join(",");
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(missing.length > 0);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    setLoading(true);
    fetch(`/api/hevy/exercise-templates?ids=${encodeURIComponent(key)}`, { signal: controller.signal })
      .then(async (response) => response.ok ? (await response.json() as { titles?: Record<string, string> }).titles ?? {} : {})
      .then(setNames, () => undefined)
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [key]);
  return (entry: { templateId: string; name: string | null }) =>
    entry.name ?? names[entry.templateId] ?? (loading ? "Loading exercise…" : "Exercise");
}

const CHANGE_LABEL = { added: "New", changed: "Changed" } as const;

function SetTable({ exercise, units }: { exercise: PreviewExercise; units: RoutinePreview["units"] }) {
  const has = (key: "weight" | "reps" | "duration" | "distance") => exercise.sets.some((set) => set[key] !== null);
  const columns = ([
    ["weight", units.toUpperCase()], ["reps", "REPS"], ["duration", "TIME"], ["distance", "DISTANCE"],
  ] as const).filter(([key]) => has(key));
  const shown = columns.length ? columns : [["reps", "REPS"] as const];
  return <table className="rp-sets">
    <thead><tr><th scope="col">SET</th>{shown.map(([key, label]) => <th key={key} scope="col">{label}</th>)}</tr></thead>
    <tbody>{exercise.sets.map((set, index) => <tr key={index}>
      <td><span className={`rp-set-label rp-set-${set.kind}`}>{set.label}</span></td>
      {shown.map(([key]) => <td key={key}>{set[key] ?? "–"}</td>)}
    </tr>)}</tbody>
  </table>;
}

export function RoutinePreviewCard({ preview }: { preview: RoutinePreview }) {
  const name = useMissingNames(preview.exercises, preview.removed);
  const supersets = [...new Set(preview.exercises.map((entry) => entry.supersetId).filter((id) => id !== null))];
  const setCount = preview.exercises.reduce((sum, entry) => sum + entry.sets.length, 0);
  return <section className="routine-preview" aria-label={`Routine preview: ${preview.title}`}>
    <header className="rp-header">
      <p className="rp-kind">{preview.kind === "create" ? "New routine" : "Updated routine"}</p>
      <h4>{preview.title}</h4>
      {preview.previousTitle && <p className="rp-meta">Renamed from “{preview.previousTitle}”</p>}
      <p className="rp-meta">{preview.exercises.length} {preview.exercises.length === 1 ? "exercise" : "exercises"} · {setCount} {setCount === 1 ? "set" : "sets"}</p>
      {preview.notes && <p className="rp-notes">{preview.notes}</p>}
    </header>
    <ol className="rp-exercises">{preview.exercises.map((exercise, index) => {
      const superset = exercise.supersetId === null ? -1 : supersets.indexOf(exercise.supersetId);
      const title = name(exercise);
      return <li key={`${exercise.templateId}-${index}`}
        className={`rp-exercise${superset >= 0 ? ` rp-superset rp-superset-${superset % 4}` : ""}${exercise.change && exercise.change !== "unchanged" ? ` rp-${exercise.change}` : ""}`}>
        <div className="rp-exercise-head">
          <span className="rp-avatar" aria-hidden="true">{title.charAt(0).toUpperCase()}</span>
          <div>
            <p className="rp-exercise-name">{title}
              {exercise.change && exercise.change !== "unchanged" && <span className={`rp-badge rp-badge-${exercise.change}`}>{CHANGE_LABEL[exercise.change]}</span>}
            </p>
            {superset >= 0 && <p className="rp-superset-label">Superset {String.fromCharCode(65 + superset)}</p>}
          </div>
        </div>
        {exercise.notes && <p className="rp-notes">{exercise.notes}</p>}
        {exercise.rest && <p className="rp-rest"><span aria-hidden="true">⏱</span> Rest timer: {exercise.rest}</p>}
        <SetTable exercise={exercise} units={preview.units} />
      </li>;
    })}</ol>
    {preview.removed.length > 0 && <div className="rp-removed">
      <p>Removed from this routine</p>
      <ul>{preview.removed.map((entry, index) => <li key={`${entry.templateId}-${index}`}>{name(entry)}</li>)}</ul>
    </div>}
    {!preview.compared && <p className="rp-meta rp-warning">Nakama didn’t load your current routine in this chat, so changes aren’t highlighted. Approving replaces the whole routine with what’s shown here.</p>}
  </section>;
}
