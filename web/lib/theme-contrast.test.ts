import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { THEME_COLORS } from "./theme";

// Parses the theme tokens from app/globals.css and checks WCAG 2.x contrast of the key pairs in both themes.
const css = readFileSync(fileURLToPath(new URL("../app/globals.css", import.meta.url)), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`missing ${selector}`);
  const body = css.slice(start + selector.length + 2, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

const themes = {
  dark: block(":root"),
  light: block(":root[data-theme=light]"),
};

type Rgb = [number, number, number];

function color(theme: Record<string, string>, name: string): Rgb {
  const value = theme[name];
  if (!value) throw new Error(`missing --${name}`);
  const channels = value.match(/^(\d+) (\d+) (\d+)$/);
  if (channels) return [Number(channels[1]), Number(channels[2]), Number(channels[3])];
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as Rgb;
  throw new Error(`--${name} is not an opaque colour: ${value}`);
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const UI = 3;
// [foreground, background, minimum ratio]
const PAIRS: [string, string, number][] = [
  ["ink", "canvas", TEXT], ["ink", "surface", TEXT], ["ink", "raised", TEXT], ["ink", "brand-soft", TEXT],
  ["ink-muted", "canvas", TEXT], ["ink-muted", "surface", TEXT], ["ink-muted", "raised", TEXT],
  ["brand-text", "canvas", TEXT], ["brand-text", "surface", TEXT], ["brand-text", "approval-bg", TEXT],
  ["brand-text-hover", "surface", TEXT],
  ["on-brand", "brand", TEXT], ["on-brand", "brand-hover", TEXT], ["on-primary", "brand", TEXT],
  ["on-brand-soft", "brand-soft", TEXT],
  ["error", "canvas", TEXT], ["error", "surface", TEXT], ["on-error-soft", "error-soft", TEXT],
  ["on-destructive", "destructive", TEXT],
  ["sage-text", "canvas", TEXT], ["sage-soft-text", "canvas", TEXT],
  ["text-soft", "canvas", TEXT], ["text-body", "canvas", TEXT], ["text-heading", "canvas", TEXT],
  ["text-quote", "canvas", TEXT], ["text-label", "surface", TEXT], ["text-faint", "canvas", TEXT],
  ["text-time", "surface", TEXT], ["text-hint", "canvas", TEXT], ["text-header-sub", "canvas", TEXT],
  ["ink", "bubble", TEXT], ["tool-error", "canvas", TEXT],
  // Large text, icons, focus outlines, status dots, chart lines.
  ["brand-text", "raised", UI], ["icon-warm", "surface", UI], ["icon-muted", "surface", UI],
  ["success", "surface", UI], ["warning", "surface", UI], ["chart-1", "canvas", UI], ["chart-1", "surface", UI],
  ["chart-2", "canvas", UI], ["chart-2", "surface", UI],
];

describe.each(Object.entries(themes))("%s theme contrast", (_name, theme) => {
  it.each(PAIRS)("%s on %s ≥ %s:1", (fg, bg, min) => {
    expect(contrast(color(theme, fg), color(theme, bg))).toBeGreaterThanOrEqual(min);
  });
});

// Light focus rings are opaque brand-text; dark keeps the original translucent apricot (--focus-alpha .4).
describe("light focus indicator", () => {
  it.each(["canvas", "surface", "raised", "brand-soft"])("focus ring on %s ≥ 3:1", (bg) => {
    expect(themes.light["focus-alpha"]).toBe("1");
    expect(contrast(color(themes.light, "focus"), color(themes.light, bg))).toBeGreaterThanOrEqual(UI);
  });

  it("composer focus border (brand-deep) on surface ≥ 3:1", () => {
    expect(contrast(color(themes.light, "brand-deep"), color(themes.light, "surface"))).toBeGreaterThanOrEqual(UI);
  });
});

// Report charts (option A): the latest totals bar is drawn at full strength in --chart-2, the line in --chart-1.
describe.each(Object.entries(themes))("%s theme chart bars", (_name, theme) => {
  it.each(["canvas", "surface"])("emphasised bar (chart-2) on %s ≥ 3:1", (bg) => {
    expect(contrast(color(theme, "chart-2"), color(theme, bg))).toBeGreaterThanOrEqual(UI);
  });
});

describe("theme tokens", () => {
  it("repeats the light block for the device preference", () => {
    expect(block("  :root:not([data-theme=dark])")).toEqual(themes.light);
  });

  it("keeps browser chrome colours equal to the canvas of each theme", () => {
    for (const name of ["dark", "light"] as const) {
      const [r, g, b] = color(themes[name], "canvas");
      expect(THEME_COLORS[name]).toBe(`#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`);
    }
  });

  it("defines every light token for dark too", () => {
    expect(Object.keys(themes.light).filter((name) => !(name in themes.dark))).toEqual([]);
  });
});
