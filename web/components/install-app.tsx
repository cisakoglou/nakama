"use client";

import { useEffect, useState } from "react";
import {
  captureInstallPrompt, installHint, installPromptAvailable, isIosDevice, isStandalone, promptInstall, readDismissed,
  subscribeInstall, wasInstalled, writeDismissed, type InstallHint,
} from "@/lib/install-hint";

/** Mounted once in the root layout so Chromium's one-time install event is not missed. */
export function InstallPromptCapture() {
  useEffect(() => captureInstallPrompt(), []);
  return null;
}

function useInstallHint(ignoreDismissal: boolean) {
  const [hint, setHint] = useState<InstallHint>("hidden");
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    const update = () => setHint(installHint({
      ios: isIosDevice(), standalone: isStandalone() || wasInstalled(), dismissed: readDismissed(),
      promptAvailable: installPromptAvailable(), ignoreDismissal,
    }));
    update();
    return subscribeInstall(update);
  }, [ignoreDismissal]);
  return { hint: dismissed ? "hidden" as const : hint, dismiss: () => { writeDismissed(); setDismissed(true); } };
}

function ShareIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" className="inline-block h-4 w-4 align-[-3px]">
    <path d="M12 3v12M8 7l4-4 4 4M7 11H5v10h14V11h-2" />
  </svg>;
}

function IosSteps() {
  return <>Add Nakama to your Home Screen: tap <ShareIcon /> Share, then <strong>Add to Home Screen</strong>.</>;
}

async function install() {
  try { await promptInstall(); } catch { /* the browser declined to show it; the hint hides until it fires again */ }
}

/** Settings section; shown whenever installing applies, even after the banner was dismissed. */
export function InstallAppSettings() {
  const { hint } = useInstallHint(true);
  if (hint === "hidden") return null;
  return (
    <section aria-labelledby="install-heading" className="mt-6 rounded-2xl border border-line p-5">
      <h2 id="install-heading" className="text-lg font-semibold">Install Nakama</h2>
      <p className="mt-3 text-sm leading-6 text-ink-muted">
        {hint === "ios" ? <IosSteps /> : "Open Nakama like an app, in its own window, from your home screen or app list."}
        {" "}On iPhone, report notifications only work from the Home Screen app.
      </p>
      {hint === "prompt" && (
        <button type="button" onClick={() => { void install(); }}
          className="mt-4 w-full rounded-xl bg-brand px-4 py-3 text-sm font-semibold hover:bg-brand-hover"
        >Install Nakama</button>
      )}
    </section>
  );
}

/** One-time, dismissible banner in the chat screen. */
export function InstallBanner() {
  const { hint, dismiss } = useInstallHint(false);
  if (hint === "hidden") return null;
  return (
    <div role="status" className="flex shrink-0 items-center gap-3 border-b border-line bg-surface px-4 py-2 text-sm">
      <span className="min-w-0 flex-1">
        {hint === "ios" ? <><IosSteps /> Needed for notifications on iPhone.</> : "Install Nakama to open it like an app."}
      </span>
      {hint === "prompt" && <button type="button" onClick={() => { void install(); }}
        className="min-h-11 shrink-0 font-semibold text-brand-text underline underline-offset-4">Install</button>}
      <button type="button" onClick={dismiss} aria-label="Dismiss install hint"
        className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-raised">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  );
}
