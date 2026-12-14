"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { BrandLockup } from "@/components/brand-lockup";
import { TrainingLoader } from "@/components/training-loader";
import { SignInForm } from "@/components/sign-in-form";
import { ProfileForm } from "@/components/profile-form";
import { HevyConnectionForm, OAuthReturnNotice } from "@/components/hevy-connection-form";
import { WorkoutReportWebhook } from "@/components/workout-report-webhook";
import { HevyReports } from "@/components/hevy-reports";
import { MemorySettings } from "@/components/memory-settings";
import { ReportNotifications } from "@/components/report-notifications";
import { ChatPanel } from "@/components/chat-panel";
import { ThemeSettings } from "@/components/theme-settings";
import { InstallAppSettings } from "@/components/install-app";
import { errorMessage, readApiResponse } from "@/lib/api-response";
import { readOAuthReturn, withoutOAuthParams, type OAuthReturn } from "@/lib/hevy-connect-client";
import { browserPushSubscription, releasePushSubscription } from "@/lib/push-client";
import {
  accountSchema, EQUIPMENT_LABELS, EXPERIENCE_LABELS, COACH_TONE_LABELS, GOAL_LABELS, type Account, type Profile,
} from "@/lib/profile";
import { createClient } from "@/lib/supabase/client";
import { accountSnapshot, clearSavedChats, clearSnapshots } from "@/lib/app-snapshot";

type Screen =
  | { kind: "loading" }
  | { kind: "sign-in"; message?: string }
  | { kind: "denied"; message: string }
  | { kind: "error"; message: string }
  | { kind: "account"; account: Account; editing: boolean };

export default function Home() {
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });
  const [reload, setReload] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const quietReload = useRef(false);
  const profileSaves = useRef(0);
  const [oauthReturn, setOauthReturn] = useState<OAuthReturn | null>(null);
  const activeUserId = screen.kind === "account" ? screen.account.user.id : null;
  const fromSnapshot = useRef(false);

  // Reopening the app: show the last known account before the first paint, then confirm it below.
  useLayoutEffect(() => {
    try {
      const account = accountSnapshot(window.localStorage).get();
      if (!account) return;
      fromSnapshot.current = true;
      setScreen({ kind: "account", account, editing: false });
    } catch (error) {
      if (!(error instanceof Error)) throw error;
    }
  }, []);

  function forgetSnapshots() {
    try { clearSnapshots(window.localStorage); }
    catch (error) { if (!(error instanceof Error)) throw error; }
    void clearSavedChats();
  }

  // Coming back from Hevy: read the hint once, clean the URL, and show the settings screen with the real reloaded state.
  useEffect(() => {
    const result = readOAuthReturn(window.location.search);
    if (!result) return;
    window.history.replaceState(null, "", withoutOAuthParams(window.location.href));
    setOauthReturn(result);
    setShowSettings(true);
  }, []);

  // Re-reads the account without leaving Settings; a failed read keeps the current screen.
  function refreshAccount() {
    quietReload.current = true;
    setReload((value) => value + 1);
  }

  function saveProfile(profile: Profile) {
    setScreen((current) => {
      if (current.kind !== "account" || profile.user_id !== current.account.user.id) return current;
      profileSaves.current += 1;
      const account = { ...current.account, profile };
      try { accountSnapshot(window.localStorage).set(account); }
      catch (error) { if (!(error instanceof Error)) throw error; }
      return { ...current, account };
    });
  }

  function reloadAccount() {
    setScreen({ kind: "loading" });
    setActionError(null);
    setShowSettings(false);
    setOauthReturn(null);
    setReload((value) => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    const quiet = quietReload.current;
    quietReload.current = false;
    const saves = profileSaves.current;
    async function loadAccount() {
      try {
        const response = await fetch("/api/account", {
          cache: "no-store", signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) forgetSnapshots();
        if (response.status === 401) {
          const authError = new URLSearchParams(window.location.search).get("auth_error");
          const message = authError === "link_expired"
            ? "This sign-in link has expired or has already been used. Please request a new link."
            : authError === "sign_in_failed"
              ? "Sign-in failed. Try Google again, or request a new email link and open it in the same browser."
              : undefined;
          if (authError) window.history.replaceState(null, "", "/");
          setScreen({
            kind: "sign-in",
            message,
          });
          return;
        }
        if (response.status === 403) {
          setScreen({ kind: "denied", message: "Nakama is invite-only. Sign out and use your invited email address." });
          return;
        }
        const account = await readApiResponse(response, accountSchema);
        // A profile saved while this read was in flight is newer than what the read returned.
        if (controller.signal.aborted || profileSaves.current !== saves) return;
        try { accountSnapshot(window.localStorage).set(account); }
        catch (error) { if (!(error instanceof Error)) throw error; }
        setScreen((current) => current.kind === "account" && JSON.stringify(current.account) === JSON.stringify(account)
          ? current : { kind: "account", account, editing: false });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (!(error instanceof Error)) throw error;
        // Offline or a brief outage on reopen: keep showing the saved space rather than an error page.
        if ((reload === 0 && fromSnapshot.current) || quiet) return;
        setScreen({ kind: "error", message: errorMessage(error, "You're offline. Nakama will open when you're back online.") });
      }
    }
    void loadAccount();
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    if (screen.kind !== "error") return;
    const online = () => reloadAccount();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [screen.kind]);

  useEffect(() => {
    if (screen.kind === "loading" || screen.kind === "error") return;
    const { data } = createClient().auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") { forgetSnapshots(); setScreen({ kind: "sign-in" }); }
      if (event === "SIGNED_IN" && session?.user.id !== activeUserId) reloadAccount();
    });
    return () => data.subscription.unsubscribe();
  }, [screen.kind, activeUserId]);

  async function signOut() {
    setSigningOut(true);
    setActionError(null);
    try {
      // Needs the session (DELETE /api/push is authenticated), so it runs first; bounded and never throws.
      await releasePushSubscription({ subscription: browserPushSubscription, fetch: window.fetch.bind(window) });
      const { error } = await createClient().auth.signOut();
      if (error) throw error;
      forgetSnapshots();
      setScreen({ kind: "sign-in" });
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      setActionError(error.message);
    } finally {
      setSigningOut(false);
    }
  }

  if (screen.kind === "account" && screen.account.profile && screen.account.connection.connected && !screen.editing && !showSettings) {
    return <ChatPanel
      key={`${screen.account.user.id}:${screen.account.connection.revision}:${screen.account.profile.updated_at}`}
      onSettings={() => setShowSettings(true)} onSignOut={() => { void signOut(); }}
      signingOut={signingOut} accountError={actionError}
      userId={screen.account.user.id} units={screen.account.profile.units}
    />;
  }

  return (
    <main className="account-shell flex min-h-dvh items-center justify-center px-5 py-10">
      <div className="w-full max-w-lg">
        <BrandLockup className="account-brand mx-auto mb-9" />
        <section className="account-card rounded-3xl border border-line bg-surface p-6 shadow-[0_20px_60px_-25px_var(--account-shadow)] sm:p-8">
          {screen.kind === "loading" && <>
            <p className="eyebrow text-brand-text">Your Hevy training companion</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight">Your training, put in perspective.</h1>
            <p className="mt-3 text-sm leading-6 text-ink-muted">Automatic workout reports and AI coaching based on your Hevy history.</p>
            <Link href="/features" className="mt-5 inline-flex min-h-11 items-center text-sm font-semibold text-brand-text underline underline-offset-4">Explore Nakama</Link>
            <div className="mt-5 border-t border-line pt-4"><TrainingLoader label="Checking your sign-in" /></div>
          </>}
          {screen.kind === "sign-in" && <>
            {oauthReturn && <div className="mb-5"><OAuthReturnNotice result={oauthReturn} connection={{ connected: false }} /></div>}
            <SignInForm message={screen.message} onRefresh={reloadAccount} />
          </>}
          {screen.kind === "error" && (
            <>
              <h1 className="text-2xl font-semibold">Unable to open Nakama</h1>
              <p role="alert" className="mt-3 text-sm text-error">{screen.message}</p>
              <button onClick={reloadAccount} className="mt-5 rounded-xl bg-brand px-4 py-3 font-semibold">Try again</button>
            </>
          )}
          {screen.kind === "denied" && (
            <>
              <h1 className="text-2xl font-semibold">An invitation is required</h1>
              <p role="alert" className="mt-3 text-sm leading-6 text-ink-muted">{screen.message}</p>
            </>
          )}
          {screen.kind === "account" && (
            <>
              <p className="break-all text-sm text-ink-muted">{screen.account.user.email}</p>
              {screen.editing || !screen.account.profile ? (
                <ProfileForm
                  profile={screen.account.profile}
                  onSaved={reloadAccount}
                  onCancel={screen.account.profile ? () => setScreen({ ...screen, editing: false }) : undefined}
                />
              ) : (
                <>
                  <h1 className="mt-3 text-3xl font-semibold tracking-tight">Your training space</h1>
                  <p className="mt-3 text-sm leading-6 text-ink-muted">Your preferences are saved to your account.</p>
                  <dl className="mt-5 space-y-3 rounded-2xl border border-line bg-canvas p-5 text-sm">
                    <div><dt className="text-ink-muted">Goal</dt><dd>{GOAL_LABELS[screen.account.profile.goal]}</dd></div>
                    <div><dt className="text-ink-muted">Experience</dt><dd>{EXPERIENCE_LABELS[screen.account.profile.experience]}</dd></div>
                    <div><dt className="text-ink-muted">Schedule</dt><dd>{screen.account.profile.training_days} days per week</dd></div>
                    <div><dt className="text-ink-muted">Equipment</dt><dd>{EQUIPMENT_LABELS[screen.account.profile.equipment]}</dd></div>
                    <div><dt className="text-ink-muted">Weight units</dt><dd>{screen.account.profile.units}</dd></div>
                    <div><dt className="text-ink-muted">Tone</dt><dd>{COACH_TONE_LABELS[screen.account.profile.coach_tone].label}</dd></div>
                    {screen.account.profile.about_me && <div><dt className="text-ink-muted">About you</dt><dd className="whitespace-pre-line break-words">{screen.account.profile.about_me}</dd></div>}
                  </dl>
                  <button
                    onClick={() => setScreen({ ...screen, editing: true })}
                    className="mt-5 rounded-xl bg-brand px-4 py-3 text-sm font-semibold hover:bg-brand-hover"
                  >Edit preferences</button>
                  {screen.account.connection.connected && <button
                    onClick={() => { setShowSettings(false); setOauthReturn(null); }}
                    className="ml-4 mt-5 min-h-11 text-sm underline underline-offset-4"
                  >Back to your Nakama</button>}
                  <HevyConnectionForm connection={screen.account.connection} onChanged={reloadAccount} oauthReturn={oauthReturn} />
                  {screen.account.connection.connected && (
                    <>
                      {screen.account.connection.method === "oauth"
                        ? <HevyReports
                          key={screen.account.connection.revision}
                          reconnectRequired={screen.account.connection.state === "reconnect_required"}
                        />
                        : <WorkoutReportWebhook key={screen.account.connection.revision} />}
                      <ReportNotifications />
                    </>
                  )}
                  <MemorySettings enabled={screen.account.profile.memory_enabled} onSaved={saveProfile} onRefresh={refreshAccount} />
                  <ThemeSettings />
                  <InstallAppSettings />
                </>
              )}
            </>
          )}
          {actionError && <p role="alert" className="mt-4 text-sm text-error">{actionError}</p>}
          {(screen.kind === "account" || screen.kind === "denied") && (
            <button
              onClick={signOut} disabled={signingOut}
              className="mt-6 min-h-11 text-sm text-ink-muted underline underline-offset-4 disabled:opacity-50"
            >{signingOut ? "Signing out..." : "Sign out"}</button>
          )}
        </section>
        <p className="mt-6 text-center text-xs text-ink-muted">Invite-only beta. Your workouts. Your next step.</p>
      </div>
    </main>
  );
}
