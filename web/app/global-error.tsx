"use client";

import { AppCrash } from "@/components/app-crash";
import "./globals.css";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en">
      <body>
        <AppCrash error={error} />
      </body>
    </html>
  );
}
