import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Module = typeof import("./install-hint");
let hint: Module;
beforeEach(async () => { vi.resetModules(); hint = await import("./install-hint"); });

describe("installHint", () => {
  const cases: [string, Parameters<Module["installHint"]>[0], string][] = [];
  for (const ios of [true, false]) for (const standalone of [true, false]) for (const dismissed of [true, false])
    for (const promptAvailable of [true, false]) {
      const expected = standalone || dismissed ? "hidden" : promptAvailable ? "prompt" : ios ? "ios" : "hidden";
      cases.push([`ios=${ios} standalone=${standalone} dismissed=${dismissed} prompt=${promptAvailable}`,
        { ios, standalone, dismissed, promptAvailable }, expected]);
    }
  it.each(cases)("%s", (_label, input, expected) => {
    expect(hint.installHint(input)).toBe(expected);
  });

  it("settings ignore dismissal but never show once installed", () => {
    expect(hint.installHint({ ios: true, standalone: false, dismissed: true, promptAvailable: false, ignoreDismissal: true })).toBe("ios");
    expect(hint.installHint({ ios: false, standalone: false, dismissed: true, promptAvailable: true, ignoreDismissal: true })).toBe("prompt");
    expect(hint.installHint({ ios: true, standalone: true, dismissed: false, promptAvailable: true, ignoreDismissal: true })).toBe("hidden");
  });
});

describe("dismissal storage", () => {
  it("round-trips and tolerates blocked storage", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
    expect(hint.readDismissed(storage)).toBe(false);
    hint.writeDismissed(storage);
    expect(hint.readDismissed(storage)).toBe(true);
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(hint.readDismissed(blocked)).toBe(false);
    expect(() => hint.writeDismissed(blocked)).not.toThrow();
    expect(hint.readDismissed(null)).toBe(false);
  });
});

describe("install prompt capture", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  function promptEvent(outcome: "accepted" | "dismissed") {
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: vi.fn(async () => {}), userChoice: Promise.resolve({ outcome }),
    });
    return event;
  }

  it("keeps the event, suppresses the browser infobar and prompts once", async () => {
    const target = new EventTarget() as unknown as Window;
    const stop = hint.captureInstallPrompt(target);
    const listener = vi.fn();
    hint.subscribeInstall(listener);
    expect(await hint.promptInstall()).toBe("unavailable");

    const event = promptEvent("accepted");
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(hint.installPromptAvailable()).toBe(true);
    expect(listener).toHaveBeenCalled();

    expect(await hint.promptInstall()).toBe("accepted");
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(hint.installPromptAvailable()).toBe(false);
    expect(hint.wasInstalled()).toBe(true);
    stop();
  });

  it("forgets the prompt after appinstalled", () => {
    const target = new EventTarget() as unknown as Window;
    hint.captureInstallPrompt(target);
    target.dispatchEvent(promptEvent("dismissed"));
    target.dispatchEvent(new Event("appinstalled"));
    expect(hint.installPromptAvailable()).toBe(false);
    expect(hint.wasInstalled()).toBe(true);
  });
});
