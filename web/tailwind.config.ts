import type { Config } from "tailwindcss";

// Colours are CSS variables holding "R G B" channels (defined for both themes in app/globals.css), so opacity
// modifiers such as ring-brand/40 keep working.
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: token("brand"),
          hover: token("brand-hover"),
          soft: token("brand-soft"),
          // Brand used as text, links and outlines (apricot is too light for text on cream).
          text: token("brand-text"),
          "text-hover": token("brand-text-hover"),
        },
        "on-brand": token("on-brand"),
        "on-brand-soft": token("on-brand-soft"),
        ink: {
          DEFAULT: token("ink"),
          muted: token("ink-muted"),
        },
        canvas: token("canvas"),
        surface: token("surface"),
        raised: token("raised"),
        line: token("line"),
        error: {
          DEFAULT: token("error"),
          soft: token("error-soft"),
          line: token("error-line"),
        },
        "on-error-soft": token("on-error-soft"),
        // Focus rings: translucent apricot in dark (unchanged), solid brand-text in light (>= 3:1 on cream).
        focus: "rgb(var(--focus) / var(--focus-alpha))",
        success: token("success"),
        warning: token("warning"),
      },
    },
  },
  plugins: [],
} satisfies Config;
