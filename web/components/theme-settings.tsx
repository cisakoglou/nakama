"use client";

import { useEffect, useState } from "react";
import { readPreference, setThemePreference, THEME_CHANGE_EVENT, type ThemePreference } from "@/lib/theme";

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function ThemeSettings() {
  const [preference, setPreference] = useState<ThemePreference>(() => readPreference());

  useEffect(() => {
    const sync = () => setPreference(readPreference());
    window.addEventListener(THEME_CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  function choose(value: ThemePreference) {
    setPreference(value);
    setThemePreference(value);
  }

  return (
    <section aria-labelledby="theme-heading" className="mt-6 rounded-2xl border border-line p-5">
      <h2 id="theme-heading" className="text-lg font-semibold">Appearance</h2>
      <p className="mt-3 text-sm leading-6 text-ink-muted">
        System follows this device&apos;s light or dark setting. Your choice is saved on this device only.
      </p>
      <div role="group" aria-labelledby="theme-heading" className="mt-4 flex gap-1 rounded-xl border border-line p-1">
        {OPTIONS.map(({ value, label }) => (
          <button key={value} type="button" aria-pressed={preference === value} onClick={() => choose(value)}
            className="min-h-11 flex-1 rounded-lg px-3 text-sm font-semibold text-ink-muted hover:bg-raised hover:text-ink aria-pressed:bg-brand aria-pressed:text-on-brand"
          >{label}</button>
        ))}
      </div>
    </section>
  );
}
