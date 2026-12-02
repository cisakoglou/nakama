// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeSettings } from "./theme-settings";
import { THEME_STORAGE_KEY } from "@/lib/theme";
import { installMemoryStorage } from "@/lib/test-storage";

beforeEach(() => {
  installMemoryStorage();
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("ThemeSettings", () => {
  it("offers System, Light and Dark with System selected by default", () => {
    render(<ThemeSettings />);
    const group = screen.getByRole("group", { name: "Appearance" });
    expect([...group.querySelectorAll("button")].map((button) => button.textContent)).toEqual(["System", "Light", "Dark"]);
    expect(screen.getByRole("button", { name: "System" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("applies and stores the chosen theme, and returns to the system setting", async () => {
    const user = userEvent.setup();
    render(<ThemeSettings />);
    await user.click(screen.getByRole("button", { name: "Light" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(screen.getByRole("button", { name: "Light" }).getAttribute("aria-pressed")).toBe("true");

    await user.click(screen.getByRole("button", { name: "System" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("system");
  });

  it("shows the stored choice", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");
    render(<ThemeSettings />);
    expect(screen.getByRole("button", { name: "Dark" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("still switches when storage is blocked", async () => {
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const user = userEvent.setup();
    render(<ThemeSettings />);
    await user.click(screen.getByRole("button", { name: "Light" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(screen.getByRole("button", { name: "Light" }).getAttribute("aria-pressed")).toBe("true");
    vi.restoreAllMocks();
  });
});
