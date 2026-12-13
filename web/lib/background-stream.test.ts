import { expect, it, vi } from "vitest";
import { backgroundStream } from "./background-stream";

const bytes = (text: string) => new TextEncoder().encode(text);

function source() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({ start(value) { controller = value; }, cancel });
  return { stream, controller, cancel };
}

it("forwards the answer and finishes once when the client reads to the end", async () => {
  const { stream, controller } = source();
  const finish = vi.fn(async () => {});
  const forwarded = backgroundStream(stream, finish);
  controller.enqueue(bytes("a"));
  controller.enqueue(bytes("b"));
  controller.close();
  expect(await new Response(forwarded).text()).toBe("ab");
  expect(finish).toHaveBeenCalledExactlyOnceWith({ failed: false, detached: false });
});

it("keeps the run going to the end after the client disconnects", async () => {
  const { stream, controller, cancel } = source();
  let finished!: (value: unknown) => void;
  const done = new Promise((resolve) => { finished = resolve; });
  const finish = vi.fn(async (outcome: unknown) => { finished(outcome); });
  const reader = backgroundStream(stream, finish).getReader();
  controller.enqueue(bytes("a"));
  await reader.read();
  await reader.cancel();
  controller.enqueue(bytes("still written"));
  expect(finish).not.toHaveBeenCalled();
  controller.close();
  expect(await done).toEqual({ failed: false, detached: true });
  expect(cancel).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledOnce();
});

it("reports a failure that happens after the client left", async () => {
  const { stream, controller } = source();
  let finished!: (value: unknown) => void;
  const done = new Promise((resolve) => { finished = resolve; });
  const reader = backgroundStream(stream, async (outcome) => { finished(outcome); }).getReader();
  await reader.cancel();
  controller.error(new Error("provider failed"));
  expect(await done).toEqual({ failed: true, detached: true });
});
