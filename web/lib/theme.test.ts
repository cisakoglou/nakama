// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { cleanup, render } from "@testing-library/react";
import { ThemeController } from "@/components/theme-controller";
import { installMemoryStorage } from "./test-storage";

type ThemeModule = typeof import("./theme");
let theme: ThemeModule;

function stubSystem(prefersLight: boolean) {
  const listeners = new Set<() => void>();
  const media = {
    get matches() { return prefersLight; },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  vi.stubGlobal("matchMedia", vi.fn(() => media));
  return { flip(next: boolean) { prefersLight = next; listeners.forEach((fn) => fn()); } };
}

const throwingStorage = {
  getItem: () => { throw new DOMException("blocked", "SecurityError"); },
  setItem: () => { throw new DOMException("blocked", "SecurityError"); },
};

beforeEach(async () => {
  vi.resetModules();
  theme = await import("./theme");
  installMemoryStorage();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.style.colorScheme = "";
  document.head.innerHTML = "";
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("resolveTheme", () => {
  it.each([
    ["system", false, "dark"], ["system", true, "light"],
    ["light", false, "light"], ["light", true, "light"],
    ["dark", false, "dark"], ["dark", true, "dark"],
  ] as const)("%s with system light=%s → %s", (preference, prefersLight, expected) => {
    expect(theme.resolveTheme(preference, prefersLight)).toBe(expected);
  });
});

describe("stored preference", () => {
  it("defaults to system and ignores unknown values", () => {
    expect(theme.readPreference()).toBe("system");
    localStorage.setItem(theme.THEME_STORAGE_KEY, "sepia");
    expect(theme.readPreference()).toBe("system");
  });

  it("round-trips through localStorage", () => {
    expect(theme.writePreference("light")).toBe(true);
    expect(localStorage.getItem(theme.THEME_STORAGE_KEY)).toBe("light");
    expect(theme.readPreference()).toBe("light");
  });

  it("falls back to an in-memory choice when storage throws", () => {
    expect(theme.readPreference(throwingStorage)).toBe("system");
    expect(theme.writePreference("dark", throwingStorage)).toBe(false);
    expect(theme.readPreference(throwingStorage)).toBe("dark");
    expect(theme.writePreference("light", null)).toBe(false);
    expect(theme.readPreference(null)).toBe("light");
  });
});

describe("applyTheme", () => {
  function metas() {
    document.head.innerHTML = `<meta name="theme-color" media="(prefers-color-scheme: light)" content="#faf5ee">`
      + `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#18120f">`;
    return [...document.querySelectorAll("meta")].map((meta) => () => meta.getAttribute("content"));
  }

  it("sets data-theme and color-scheme from the system when following it", () => {
    const [light, dark] = metas();
    expect(theme.applyTheme("system", true)).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect([light(), dark()]).toEqual(["#faf5ee", "#18120f"]);
  });

  it("paints both theme-color metas with an override", () => {
    const [light, dark] = metas();
    theme.applyTheme("dark", true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect([light(), dark()]).toEqual(["#18120f", "#18120f"]);
    theme.applyTheme("light", false);
    expect([light(), dark()]).toEqual(["#faf5ee", "#faf5ee"]);
    theme.applyTheme("system", false);
    expect([light(), dark()]).toEqual(["#faf5ee", "#18120f"]);
  });
});

describe("inline head script", () => {
  const run = () => new Function(theme.THEME_INIT_SCRIPT)();

  it("follows the system with no stored choice", () => {
    stubSystem(true);
    run();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("applies a stored override", () => {
    stubSystem(true);
    localStorage.setItem(theme.THEME_STORAGE_KEY, "dark");
    run();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("still sets a theme when storage and matchMedia throw", () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.stubGlobal("matchMedia", () => { throw new Error("unsupported"); });
    expect(run).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("dark");
    vi.restoreAllMocks();
  });
});

describe("ThemeController", () => {
  it("re-applies when the OS switches while following the system", () => {
    const system = stubSystem(false);
    render(React.createElement(ThemeController));
    expect(document.documentElement.dataset.theme).toBe("dark");
    system.flip(true);
    expect(document.documentElement.dataset.theme).toBe("light");
    localStorage.setItem(theme.THEME_STORAGE_KEY, "dark");
    system.flip(false);
    system.flip(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
    cleanup();
  });
});
