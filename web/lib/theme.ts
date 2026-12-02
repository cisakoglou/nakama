// Light/dark theme: follows the device (prefers-color-scheme) unless this device stored an override.
// The resolved theme is written to <html data-theme> (CSS tokens in app/globals.css key off it).

export type ThemePreference = "system" | "light" | "dark";
export type Theme = "light" | "dark";

export const THEME_PREFERENCES: readonly ThemePreference[] = ["system", "light", "dark"];
export const THEME_STORAGE_KEY = "nakama-theme";
export const THEME_CHANGE_EVENT = "nakama-theme-change";
export const LIGHT_QUERY = "(prefers-color-scheme: light)";
// Browser chrome colours; equal to --canvas of each theme (checked by lib/theme-contrast.test.ts).
export const THEME_COLORS: Record<Theme, string> = { dark: "#18120f", light: "#faf5ee" };

type ReadableStorage = Pick<Storage, "getItem">;
type WritableStorage = Pick<Storage, "setItem">;

// Used when storage is unavailable (private mode, blocked cookies), so a choice still holds for this page's life.
let memoryPreference: ThemePreference | null = null;

export function parsePreference(value: unknown): ThemePreference | null {
  return value === "system" || value === "light" || value === "dark" ? value : null;
}

export function resolveTheme(preference: ThemePreference, systemPrefersLight: boolean): Theme {
  if (preference === "system") return systemPrefersLight ? "light" : "dark";
  return preference;
}

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readPreference(storage: ReadableStorage | null = browserStorage()): ThemePreference {
  try {
    const stored = parsePreference(storage?.getItem(THEME_STORAGE_KEY));
    if (stored) return stored;
  } catch {
    // Storage blocked: fall through to the in-memory choice.
  }
  return memoryPreference ?? "system";
}

/** Saves the choice for this device; returns false when storage is unavailable (the choice still applies). */
export function writePreference(preference: ThemePreference, storage: WritableStorage | null = browserStorage()): boolean {
  memoryPreference = preference;
  try {
    if (!storage) return false;
    storage.setItem(THEME_STORAGE_KEY, preference);
    return true;
  } catch {
    return false;
  }
}

export function systemPrefersLight(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(LIGHT_QUERY).matches;
  } catch {
    return false;
  }
}

export function applyTheme(preference: ThemePreference, prefersLight = systemPrefersLight(), doc: Document = document): Theme {
  const theme = resolveTheme(preference, prefersLight);
  const root = doc.documentElement;
  root.setAttribute("data-theme", theme);
  root.style.colorScheme = theme;
  // One theme-color meta per scheme (see app/layout.tsx). An override paints both with the chosen theme.
  doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    const media = meta.getAttribute("media") ?? "";
    const scheme: Theme = preference !== "system" ? theme : media.includes("light") ? "light" : media.includes("dark") ? "dark" : theme;
    meta.setAttribute("content", THEME_COLORS[scheme]);
  });
  return theme;
}

/** Stores, applies and announces a new preference (the theme controller and other tabs pick it up). */
export function setThemePreference(preference: ThemePreference): Theme {
  writePreference(preference);
  const theme = applyTheme(preference);
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: preference }));
  return theme;
}

// Runs in <head> before first paint so the page never flashes the wrong theme. Mirrors readPreference/resolveTheme.
export const THEME_INIT_SCRIPT = `(function(){var d=document.documentElement,p=null,l=false;` +
  `try{p=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})}catch(e){}` +
  `if(p!=="light"&&p!=="dark")p="system";` +
  `try{l=window.matchMedia(${JSON.stringify(LIGHT_QUERY)}).matches}catch(e){}` +
  `var t=p==="system"?(l?"light":"dark"):p;d.setAttribute("data-theme",t);d.style.colorScheme=t})()`;
