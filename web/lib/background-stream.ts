/**
 * Forwards `source` to the client, but keeps reading it to the end if the client goes away (app backgrounded,
 * network dropped), so the server-side run and its saving complete. `finish` runs exactly once.
 */
export function backgroundStream(
  source: ReadableStream<Uint8Array>,
  finish: (outcome: { failed: boolean; detached: boolean }) => Promise<void>,
) {
  const reader = source.getReader();
  let detached = false;
  let finishing: Promise<void> | undefined;
  const done = (failed: boolean) => finishing ??= finish({ failed, detached });

  async function drain() {
    try {
      while (!(await reader.read()).done) { /* nobody is listening; keep the run going */ }
      await done(false);
    } catch {
      await done(true);
    }
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await reader.read();
        if (detached) return;
        if (!next.done) return controller.enqueue(next.value);
        await done(false);
        controller.close();
      } catch (error) {
        if (detached) return;
        try { await done(true); } finally { controller.error(error); }
      }
    },
    cancel() {
      detached = true;
      void drain().catch((error: unknown) => {
        console.error("Background chat run could not be finished", { error: error instanceof Error ? error.message : "unknown" });
      });
    },
  });
}
