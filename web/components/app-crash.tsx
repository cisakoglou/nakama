"use client";

import { useEffect, useState } from "react";
import { BrandLockup } from "@/components/brand-lockup";

// Shown instead of Next's generic "Application error" page. A full reload also recovers from a file that failed
// to download on a weak connection.
export function AppCrash({ error }: { error: Error }) {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    console.error(error);
    setOffline(!navigator.onLine);
    const online = () => window.location.reload();
    const offlineNow = () => setOffline(true);
    window.addEventListener("online", online);
    window.addEventListener("offline", offlineNow);
    return () => { window.removeEventListener("online", online); window.removeEventListener("offline", offlineNow); };
  }, [error]);

  return (
    <main className="account-shell flex min-h-dvh items-center justify-center px-5 py-10">
      <div className="w-full max-w-lg">
        <BrandLockup className="account-brand mx-auto mb-9" />
        <section role="alert" className="account-card rounded-3xl border border-line bg-surface p-6 sm:p-8">
          <h1 className="text-2xl font-semibold">{offline ? "You're offline" : "Nakama couldn't open this screen"}</h1>
          <p className="mt-3 text-sm leading-6 text-ink-muted">{offline
            ? "Your chats and workout reports are safe. Nakama reloads by itself when you're back online."
            : "Your chats and workout reports are safe. Try again, and if it keeps happening, close and reopen Nakama."}</p>
          <button onClick={() => window.location.reload()} className="mt-5 min-h-11 rounded-xl bg-brand px-4 font-semibold">Try again</button>
        </section>
      </div>
    </main>
  );
}
