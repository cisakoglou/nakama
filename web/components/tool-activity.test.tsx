import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { UIMessage } from "ai";
import { ToolActivity } from "./tool-activity";

function render(parts: UIMessage["parts"], busy = false) {
  return renderToStaticMarkup(<ToolActivity parts={parts} busy={busy} disabled={busy} onApprove={() => {}} units="kg" />);
}
const completed = (id: string): UIMessage["parts"][number] => ({
  type: "dynamic-tool", toolName: "get-workouts", toolCallId: id,
  state: "output-available", input: {}, output: { private: "raw workout payload" },
});
describe("compact tool activity", () => {
  it("collapses repeated reads into one closed disclosure without raw results", () => {
    const html = render([completed("1"), completed("2"), completed("3")]);
    expect(html.match(/<summary/g)).toHaveLength(1);
    expect(html).not.toContain(" open=");
    expect(html).not.toContain("raw workout payload");
    expect(html).not.toContain("get-workouts");
    expect(html).toContain("Hevy activity");
  });
  it("keeps approvals visible outside the activity disclosure", () => {
    const html = render([completed("1"), { type: "dynamic-tool", toolName: "create-routine", toolCallId: "2", state: "approval-requested", input: { title: "Upper body" }, approval: { id: "approval-1" } }]);
    expect(html).toContain("Your approval needed");
    expect(html).toContain("Approve change");
    expect(html).toContain("Upper body");
    expect(html.indexOf("</details>")).toBeLessThan(html.indexOf("approval-card"));
  });
  it("surfaces failures in the closed summary", () => {
    const html = render([{ type: "dynamic-tool", toolName: "update-routine", toolCallId: "1", state: "output-error", input: {}, errorText: "internal error" }]);
    expect(html).toContain("A Hevy request failed — view details");
    expect(html).not.toContain("internal error");
  });
  it("does not leave a stopped request marked in progress", () => {
    const html = render([{ type: "dynamic-tool", toolName: "get-workouts", toolCallId: "1", state: "input-available", input: {} }]);
    expect(html).toContain("Hevy activity interrupted");
    expect(html).not.toContain("In progress");
  });
  it("shows memory saves as a note, not as Hevy activity", () => {
    const html = render([
      { type: "dynamic-tool", toolName: "remember", toolCallId: "1", state: "output-available", input: {}, output: { saved: true, kind: "goal", content: "Running a 10k in March" } },
      { type: "dynamic-tool", toolName: "forget", toolCallId: "2", state: "output-available", input: {}, output: { removed: false, message: "That memory no longer exists." } },
    ]);
    expect(html).toContain("Saved to memory: Running a 10k in March");
    expect(html).not.toContain("Hevy");
    expect(html).not.toContain("no longer exists");
  });
  it("adds nothing to a text-only message", () => { expect(render([{ type: "text", text: "Hello" }])).toBe(""); });
  it("previews a proposed routine like Hevy instead of raw JSON", () => {
    const html = render([{
      type: "dynamic-tool", toolName: "create-routine", toolCallId: "1", state: "approval-requested", approval: { id: "a" },
      input: { routine: { title: "Upper A", exercises: [{ exercise_template_id: "BENCH", rest_seconds: 90, sets: [{ type: "normal", weight_kg: 60, reps: 8 }] }] } },
    }]);
    expect(html).toContain("Routine preview: Upper A");
    expect(html).toContain("Rest timer: 1min 30s");
    expect(html).toContain("Technical details");
    expect(html).toContain("Save to Hevy");
    expect(html).not.toContain("Review change details");
  });
});
