// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installMemoryStorage } from "@/lib/test-storage";
import { INSTALL_DISMISSED_KEY } from "@/lib/install-hint";
import { InstallAppSettings, InstallBanner, InstallPromptCapture } from "./install-app";

function setDevice({ ios, standalone }: { ios: boolean; standalone: boolean }) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ios
    ? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"
    : "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36");
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: standalone && query.includes("standalone"),
    addEventListener() {}, removeEventListener() {} })));
}

beforeEach(() => { installMemoryStorage(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("install hint UI", () => {
  it("tells iPhone users how to add to the Home Screen, and remembers dismissal", async () => {
    setDevice({ ios: true, standalone: false });
    const user = userEvent.setup();
    const { unmount } = render(<InstallBanner />);
    expect(screen.getByRole("status").textContent).toContain("Add to Home Screen");
    await user.click(screen.getByRole("button", { name: "Dismiss install hint" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(localStorage.getItem(INSTALL_DISMISSED_KEY)).toBe("1");
    unmount();
    render(<><InstallBanner /><InstallAppSettings /></>);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("heading", { name: "Install Nakama" })).toBeTruthy();
    expect(document.body.textContent).toContain("notifications only work from the Home Screen app");
  });

  it("shows nothing when already installed", () => {
    setDevice({ ios: true, standalone: true });
    const { container } = render(<><InstallBanner /><InstallAppSettings /></>);
    expect(container.innerHTML).toBe("");
  });

  it("offers Chromium's install prompt once it fires", async () => {
    setDevice({ ios: false, standalone: false });
    const user = userEvent.setup();
    render(<><InstallPromptCapture /><InstallAppSettings /></>);
    expect(screen.queryByRole("button", { name: "Install Nakama" })).toBeNull();
    const prompt = vi.fn(async () => {});
    act(() => { window.dispatchEvent(Object.assign(new Event("beforeinstallprompt", { cancelable: true }),
      { prompt, userChoice: Promise.resolve({ outcome: "dismissed" }) })); });
    await user.click(screen.getByRole("button", { name: "Install Nakama" }));
    expect(prompt).toHaveBeenCalledOnce();
  });
});
