"use client";

import { useEffect } from "react";

/** Registers the service worker on every visit so its app-shell caching speeds up reopening, not only after notifications are enabled. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, []);
  return null;
}
