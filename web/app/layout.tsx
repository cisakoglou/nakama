import type { Metadata, Viewport } from "next";
import { InstallPromptCapture } from "@/components/install-app";
import { ServiceWorker } from "@/components/service-worker";
import { ThemeController } from "@/components/theme-controller";
import { LIGHT_QUERY, THEME_COLORS, THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "Nakama",
  description: "Your training companion, grounded in your workouts.",
  // Home Screen web app on iOS. "default" keeps the status bar outside the page, so its text stays readable in both
  // themes and nothing slides under it (black-translucent would force white text over the light theme).
  appleWebApp: { capable: true, title: "Nakama", statusBarStyle: "default" },
  // Next emits mobile-web-app-capable for `capable`; older iOS (before 16.4 read the manifest) needs the apple- name.
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: LIGHT_QUERY, color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
  colorScheme: "dark light",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme and color-scheme are set by the inline script before paint, so the server markup differs.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <ThemeController />
        <InstallPromptCapture />
        <ServiceWorker />
        {children}
      </body>
    </html>
  );
}
