"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { readApiResponse } from "@/lib/api-response";
import { MEMORY_KIND_LABELS, memorySchema, type Memory } from "@/lib/memory";
import { profileSchema, type Profile } from "@/lib/profile";

const listSchema = z.object({ memories: z.array(memorySchema) });
const date = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });

export function MemorySettings({ enabled, onSaved, onRefresh }: {
  enabled: boolean; onSaved: (profile: Profile) => void; onRefresh: () => void;
}) {
  const [memories, setMemories] = useState<Memory[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setMemories((await readApiResponse(await fetch("/api/memories", { cache: "no-store" }), listSchema)).memories);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      setError(error.message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await action(); }
    catch (error) {
      if (!(error instanceof Error)) throw error;
      setError(error.message);
    } finally { setBusy(false); }
  }

  const toggle = () => run(async () => {
    try {
      const { profile } = await readApiResponse(await fetch("/api/profile", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memory_enabled: !enabled }),
      }), z.object({ profile: profileSchema }));
      onSaved(profile);
    } catch (error) {
      // The save may have committed before the response was lost; re-read while the error stays visible.
      onRefresh();
      throw error;
    }
  });

  const remove = (id: string) => run(async () => {
    await readApiResponse(await fetch(`/api/memories/${id}`, { method: "DELETE" }), z.object({ deleted: z.string() }));
    setMemories(current => current?.filter(memory => memory.id !== id) ?? null);
  });

  const clear = () => run(async () => {
    await readApiResponse(await fetch("/api/memories", { method: "DELETE" }), listSchema);
    setMemories([]);
    setConfirming(false);
  });

  return (
    <section aria-labelledby="memory-heading" className="mt-6 rounded-2xl border border-line p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="memory-heading" className="text-lg font-semibold">What Nakama remembers</h2>
        <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-medium text-on-brand-soft">{enabled ? "On" : "Off"}</span>
      </div>
      <p className="mt-3 text-sm leading-6 text-ink-muted">
        {enabled
          ? "Nakama saves lasting things you mention in chat, like goals, upcoming events or a sore knee, and uses them in later chats. It tells you when it saves something."
          : "Optional. When on, Nakama can save lasting things you mention in chat, like goals or a sore knee, and bring them up in later chats."}
      </p>
      <button type="button" onClick={() => { void toggle(); }} disabled={busy}
        className={enabled
          ? "mt-3 min-h-11 text-sm underline underline-offset-4 disabled:opacity-50"
          : "mt-4 w-full rounded-xl bg-brand px-4 py-3 text-sm font-semibold hover:bg-brand-hover disabled:opacity-50"}
      >{busy ? "Please wait..." : enabled ? "Turn off memory" : "Turn on memory"}</button>
      {!enabled && memories && memories.length > 0 && (
        <p className="mt-3 text-xs text-ink-muted">Memory is off, so these are kept but not used in chats.</p>
      )}
      {memories && memories.length === 0 && enabled && (
        <p className="mt-3 rounded-xl border border-line bg-canvas p-4 text-sm leading-6">Nothing saved yet. Mention a goal or something Nakama should keep in mind, and it will appear here.</p>
      )}
      {memories && memories.length > 0 && (
        <>
          <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-canvas" aria-label="Saved memories">
            {memories.map(memory => (
              <li key={memory.id} className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-ink-muted">{MEMORY_KIND_LABELS[memory.kind]} · {date.format(new Date(memory.created_at))}</p>
                  <p className="mt-1 break-words text-sm leading-6">{memory.content}</p>
                </div>
                <button type="button" onClick={() => { void remove(memory.id); }} disabled={busy}
                  aria-label={`Forget: ${memory.content}`}
                  className="min-h-11 shrink-0 text-sm text-ink-muted underline underline-offset-4 disabled:opacity-50"
                >Forget</button>
              </li>
            ))}
          </ul>
          {confirming ? (
            <div className="mt-3 rounded-xl border border-line p-4 text-sm">
              <p>Forget all {memories.length} saved memories? This cannot be undone.</p>
              <div className="mt-3 flex gap-3">
                <button type="button" onClick={() => { void clear(); }} disabled={busy}
                  className="min-h-11 rounded-xl bg-brand px-4 font-semibold disabled:opacity-50">Forget everything</button>
                <button type="button" onClick={() => setConfirming(false)} disabled={busy}
                  className="min-h-11 rounded-xl border border-line px-4 disabled:opacity-50">Keep them</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} disabled={busy}
              className="mt-3 min-h-11 text-sm text-ink-muted underline underline-offset-4 disabled:opacity-50"
            >Forget everything</button>
          )}
        </>
      )}
      {error && <p role="alert" className="mt-4 text-sm text-error">{error}</p>}
    </section>
  );
}
