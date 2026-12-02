"use client";

import { useEffect } from "react";
import { applyTheme, LIGHT_QUERY, readPreference, THEME_STORAGE_KEY } from "@/lib/theme";

/** Keeps <html data-theme> in step with the OS setting (when following the system) and with other tabs. */
export function ThemeController() {
  useEffect(() => {
    const reapply = () => { applyTheme(readPreference()); };
    reapply();
    let media: MediaQueryList | null = null;
    try { media = window.matchMedia(LIGHT_QUERY); } catch { media = null; }
    media?.addEventListener?.("change", reapply);
    const onStorage = (event: StorageEvent) => { if (event.key === null || event.key === THEME_STORAGE_KEY) reapply(); };
    window.addEventListener("storage", onStorage);
    return () => {
      media?.removeEventListener?.("change", reapply);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return null;
}
