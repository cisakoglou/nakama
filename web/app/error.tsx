"use client";

import { AppCrash } from "@/components/app-crash";

export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  return <AppCrash error={error} />;
}
