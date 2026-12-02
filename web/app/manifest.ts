import type { MetadataRoute } from "next";
import { THEME_COLORS } from "@/lib/theme";

// Installable app shell; required for Web Push on iPhone (Add to Home Screen).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Nakama",
    short_name: "Nakama",
    description: "Your training companion, grounded in your workouts.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    // A manifest is static, so it uses the default (dark) theme; the page updates theme-color at runtime.
    background_color: THEME_COLORS.dark,
    theme_color: THEME_COLORS.dark,
    icons: [
      { src: "/icon.png", sizes: "192x192", type: "image/png" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
