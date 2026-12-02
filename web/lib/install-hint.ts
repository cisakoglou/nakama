// "Install Nakama" hint: Chromium offers a real install prompt (beforeinstallprompt); iOS needs Share → Add to Home
// Screen. Hidden once the app runs installed, and the banner stays dismissed per device.
import { isIos } from "@/lib/push-client";

export type InstallHint = "hidden" | "prompt" | "ios";

export type InstallHintInput = {
  ios: boolean; standalone: boolean; dismissed: boolean; promptAvailable: boolean;
  /** Settings always shows the hint when it applies; only the banner honours dismissal. */
  ignoreDismissal?: boolean;
};

export function installHint({ ios, standalone, dismissed, promptAvailable, ignoreDismissal = false }: InstallHintInput): InstallHint {
  if (standalone) return "hidden";
  if (dismissed && !ignoreDismissal) return "hidden";
  if (promptAvailable) return "prompt";
  return ios ? "ios" : "hidden";
}

export const INSTALL_DISMISSED_KEY = "nakama-install-hint-dismissed";

export function readDismissed(storage: Pick<Storage, "getItem"> | null = browserStorage()): boolean {
  try { return storage?.getItem(INSTALL_DISMISSED_KEY) === "1"; } catch { return false; }
}

export function writeDismissed(storage: Pick<Storage, "setItem"> | null = browserStorage()): void {
  try { storage?.setItem(INSTALL_DISMISSED_KEY, "1"); } catch { /* the banner just returns next visit */ }
}

function browserStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.matchMedia?.("(display-mode: standalone)").matches === true
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return isIos({ userAgent: navigator.userAgent, platform: navigator.platform ?? "", maxTouchPoints: navigator.maxTouchPoints ?? 0 });
}

// Chromium's install event (not in the DOM typings).
export type BeforeInstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

// The event fires once, early (often before sign-in finishes), so it is captured app-wide and kept here.
let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function captureInstallPrompt(target: Window = window): () => void {
  const onPrompt = (event: Event) => {
    event.preventDefault(); // keep the browser's own mini-infobar from competing with ours
    deferred = event as BeforeInstallPromptEvent;
    notify();
  };
  const onInstalled = () => { deferred = null; installed = true; notify(); };
  target.addEventListener("beforeinstallprompt", onPrompt);
  target.addEventListener("appinstalled", onInstalled);
  return () => {
    target.removeEventListener("beforeinstallprompt", onPrompt);
    target.removeEventListener("appinstalled", onInstalled);
  };
}

export function installPromptAvailable(): boolean { return deferred !== null; }
export function wasInstalled(): boolean { return installed; }

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Shows the browser's install dialog; the event can be used only once. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const event = deferred;
  if (!event) return "unavailable";
  deferred = null;
  notify();
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === "accepted") { installed = true; notify(); }
  return outcome;
}
