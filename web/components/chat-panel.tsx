"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { z } from "zod";
import { BrandMark } from "@/components/brand-lockup";
import { ChatActionDialog } from "@/components/chat-action-dialog";
import { ChatIcon } from "@/components/chat-icon";
import { ChatHistoryRow } from "@/components/chat-history-row";
import { useChatSearch } from "@/components/use-chat-search";
import { TrainingLoader } from "@/components/training-loader";
import { ConversationChat } from "@/components/conversation-chat";
import { ConversationPreview } from "@/components/conversation-preview";
import { InstallBanner } from "@/components/install-app";
import { errorMessage, readApiResponse } from "@/lib/api-response";
import { chatRecovery } from "@/lib/chat-recovery";
import { spaceSnapshot } from "@/lib/app-snapshot";
import type { Units } from "@/lib/routine-preview";
import {
  chatDeepLink, conversationHeading, isWorkoutReport, latestCreatedAt, LIST_REFRESH_INTERVAL_MS, mergeLatest, newReportIds, reportsSeenStore,
  withoutChatParam,
} from "@/lib/report-notices";
import {
  conversationListSchema, conversationResponseSchema, type Conversation, type ConversationSummary,
} from "@/lib/conversation-types";

type ListKind = "chats" | "reports";

const LINK_OFFLINE = "You're offline. This chat will open when you're back online.";

class ConversationMissing extends Error {}

// `saved` is true when the service worker answered with the copy it saved when the notification arrived.
async function fetchConversation(id: string) {
  const response = await fetch(`/api/conversations/${id}`, { cache: "no-store" });
  const saved = response.headers.get("X-Nakama-Saved-Copy") === "1";
  try {
    const { conversation } = await readApiResponse(response, conversationResponseSchema);
    return { conversation, saved };
  } catch (error) {
    if (response.status === 404 && error instanceof Error) throw new ConversationMissing(error.message);
    throw error;
  }
}

function forgetChatLink() {
  if (chatDeepLink(window.location.search)) window.history.replaceState(window.history.state, "", withoutChatParam(window.location.href));
}

export function ChatPanel({ onSettings, onSignOut, signingOut, accountError, userId, units }: {
  onSettings: () => void; onSignOut: () => void; signingOut: boolean; accountError: string | null; userId: string; units: Units;
}) {
  // Normal chats and workout reports are listed separately (see ListKind); `conversations` holds the reports for badges.
  const [chatList, setChatList] = useState<ConversationSummary[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [active, setActive] = useState<Conversation | null>(null);
  const [opened, setOpened] = useState(0);
  const [loading, setLoading] = useState(true);
  // True while a saved snapshot is on screen and the live lists and chat are still loading.
  const [refreshing, setRefreshing] = useState(false);
  const [snapshotActive, setSnapshotActive] = useState<Conversation | null>(null);
  const activeId = useRef<string | null>(null);
  activeId.current = active?.id ?? null;
  const [acting, setActing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openList, setOpenList] = useState<ListKind | null>(null);
  const showHistory = openList !== null;
  const setShowHistory = useCallback((value: boolean) => setOpenList(value ? "chats" : null), []);
  const [rowMenu, setRowMenu] = useState<string | null>(null);
  const dismissRowMenu = useCallback(() => setRowMenu(null), []);
  const [chatAction, setChatAction] = useState<{ kind: "rename" | "delete"; chat: Pick<Conversation, "id" | "title"> } | null>(null);
  const chatSearch = useChatSearch("chats");
  const reportSearch = useChatSearch("reports");
  const search = openList === "reports" ? reportSearch : chatSearch;
  const searchReload = useCallback(() => { chatSearch.reload(); reportSearch.reload(); }, [chatSearch.reload, reportSearch.reload]);
  const searchInput = useRef<HTMLInputElement>(null);
  const historyToggle = useRef<HTMLButtonElement>(null);
  const reportsToggle = useRef<HTMLButtonElement>(null);
  const historyPanel = useRef<HTMLElement>(null);
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const [hasMore, setHasMore] = useState<Record<ListKind, boolean>>({ chats: false, reports: false });
  const [page, setPage] = useState<Record<ListKind, number>>({ chats: 0, reports: 0 });
  const [error, setError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  // Id of the open chat when it is the offline copy rather than the live one.
  const [savedCopy, setSavedCopy] = useState<string | null>(null);
  const retryOnline = useRef<() => void>(() => {});
  const shell = useRef<HTMLElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      // Preserve pinch zoom; only follow the keyboard at the default scale.
      if (viewport.scale !== 1) return;
      shell.current?.style.setProperty("--chat-height", `${viewport.height}px`);
      shell.current?.style.setProperty("--chat-top", `${viewport.offsetTop}px`);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => { viewport.removeEventListener("resize", update); viewport.removeEventListener("scroll", update); };
  }, []);
  const action = useRef(false);
  const flush = useRef<() => Promise<boolean>>(async () => true);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const seenRef = useRef<string | null>(null);
  const lastRefresh = useRef(0);
  const openFromNotification = useRef<(id: string) => void>(() => {});

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!historyPanel.current?.contains(event.target) && !historyToggle.current?.contains(event.target)
        && !reportsToggle.current?.contains(event.target)) {
        setShowHistory(false);
        dismissRowMenu();
      }
      if (accountMenu.current && !accountMenu.current.contains(event.target)) accountMenu.current.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (accountMenu.current?.open) {
        accountMenu.current.open = false;
        accountMenu.current.querySelector("summary")?.focus();
      } else if (rowMenu) {
        dismissRowMenu();
        historyPanel.current?.querySelector<HTMLButtonElement>(`[aria-controls="chat-actions-${rowMenu}"]`)?.focus();
      } else if (showHistory) {
        setShowHistory(false);
        (openList === "reports" ? reportsToggle : historyToggle).current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [showHistory, openList, rowMenu, dismissRowMenu, setShowHistory]);

  function closeMenus() {
    setShowHistory(false);
    dismissRowMenu();
    if (accountMenu.current) accountMenu.current.open = false;
  }

  function editChat(kind: "rename" | "delete", chat: Pick<ConversationSummary, "id" | "title">) {
    setError(null);
    setChatAction({ kind, chat: { id: chat.id, title: chat.title } });
    closeMenus();
  }

  // Advances the per-account "seen" mark for report chats; never moves it backwards.
  const markSeen = useCallback((mark: string | null) => {
    if (!mark || (seenRef.current && Date.parse(seenRef.current) >= Date.parse(mark))) return;
    seenRef.current = mark;
    setSeenAt(mark);
    try { reportsSeenStore(window.localStorage, userId).set(mark); }
    catch (error) { if (!(error instanceof Error)) throw error; }
  }, [userId]);

  const list = useCallback(async (kind: ListKind, page = 0, append = false) => {
    const result = await readApiResponse(await fetch(`/api/conversations?page=${page}&kind=${kind}`, { cache: "no-store" }), conversationListSchema);
    (kind === "reports" ? setConversations : setChatList)((old) => append
      ? [...new Map([...old, ...result.conversations].map((chat) => [chat.id, chat])).values()]
      : result.conversations);
    setHasMore((old) => ({ ...old, [kind]: result.hasMore }));
    setPage((old) => ({ ...old, [kind]: page }));
    setActive((current) => current ? { ...current, title: result.conversations.find((chat) => chat.id === current.id)?.title ?? current.title } : null);
    return result.conversations;
  }, []);
  const listBoth = useCallback(async () => {
    const [chats, reports] = await Promise.all([list("chats"), list("reports")]);
    return { chats, reports };
  }, [list]);

  function remember(id: string | null) {
    try {
      chatRecovery(window.localStorage, userId).select(id);
      setStorageError(null);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      setStorageError("This browser could not remember your open chat. Your account history is still available in Chats.");
    }
  }

  useLayoutEffect(() => {
    if (chatDeepLink(window.location.search)) return;
    try {
      const snapshot = spaceSnapshot(window.localStorage, userId).get();
      if (!snapshot) return;
      const stored = reportsSeenStore(window.localStorage, userId).get();
      if (stored) { seenRef.current = stored; setSeenAt(stored); }
      setChatList(snapshot.chats);
      setConversations(snapshot.reports);
      setActive(snapshot.active);
      setLoading(false);
      setRefreshing(true);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
    }
  }, [userId]);

  useEffect(() => {
    let disposed = false;
    // Offline with a notification link: the space snapshot was skipped above, so show it now.
    function restoreSnapshot() {
      try {
        const snapshot = spaceSnapshot(window.localStorage, userId).get();
        const stored = reportsSeenStore(window.localStorage, userId).get();
        if (stored) { seenRef.current = stored; setSeenAt(stored); }
        if (!snapshot) return;
        setChatList(snapshot.chats);
        setConversations(snapshot.reports);
        setActive((current) => current ?? snapshot.active);
      } catch (error) {
        if (!(error instanceof Error)) throw error;
      }
    }
    async function load() {
      const link = chatDeepLink(window.location.search);
      let listsFailed = false;
      try {
        let lists: Awaited<ReturnType<typeof listBoth>> | null = null;
        try { lists = await listBoth(); }
        catch (error) {
          if (!(error instanceof Error) || !link) throw error;
          listsFailed = true;
        }
        if (disposed) return;
        const rows = lists ? mergeLatest(lists.chats, lists.reports) : [];
        if (lists) {
          let stored: string | null = null;
          try { stored = reportsSeenStore(window.localStorage, userId).get(); }
          catch (error) { if (!(error instanceof Error)) throw error; }
          // First visit on this device: existing reports count as seen.
          if (stored) { seenRef.current = stored; setSeenAt(stored); }
          else markSeen(latestCreatedAt(lists.reports, null) ?? new Date().toISOString());
          lastRefresh.current = Date.now();
        }
        let selected = rows[0]?.id;
        try { selected = chatRecovery(window.localStorage, userId).active() ?? selected; }
        catch (error) {
          if (!(error instanceof Error)) throw error;
          setStorageError("The last open chat could not be restored from this browser. Choose it from Chats.");
        }
        selected = link ?? selected;
        if (selected) {
          let result;
          try { result = await fetchConversation(selected); }
          catch (error) {
            if (!(error instanceof ConversationMissing) || !rows[0] || selected === rows[0].id) throw error;
            result = await fetchConversation(rows[0].id);
          }
          if (!disposed) {
            setActive(result.conversation);
            setSavedCopy(result.saved ? result.conversation.id : null);
            remember(result.conversation.id);
            if (link) forgetChatLink();
          }
          if (listsFailed && !disposed) restoreSnapshot();
        } else {
          setActive(null);
          setShowHistory(true);
        }
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        if (disposed) return;
        if (listsFailed) restoreSnapshot();
        setError(errorMessage(error, link ? LINK_OFFLINE : undefined));
      } finally { if (!disposed) { setLoading(false); setRefreshing(false); } }
    }
    void load();
    return () => { disposed = true; };
  }, [listBoth, markSeen, userId]);

  // Picks up reports delivered while the tab was in the background, without dropping older loaded pages.
  const refresh = useCallback(async (force = false) => {
    if (!force && (document.visibilityState !== "visible" || Date.now() - lastRefresh.current < LIST_REFRESH_INTERVAL_MS)) return;
    lastRefresh.current = Date.now();
    try {
      const [chats, reports] = await Promise.all((["chats", "reports"] as const).map(async (kind) =>
        readApiResponse(await fetch(`/api/conversations?page=0&kind=${kind}`, { cache: "no-store" }), conversationListSchema)));
      setChatList((old) => mergeLatest(chats.conversations, old));
      setConversations((old) => mergeLatest(reports.conversations, old));
    } catch (error) {
      if (!(error instanceof Error)) throw error; // Background refresh; the list stays as it was.
    }
  }, []);
  useEffect(() => {
    const onVisible = () => {
      void refresh();
      if (document.visibilityState === "visible" && navigator.onLine) retryOnline.current();
    };
    const onOnline = () => { void refresh(true); retryOnline.current(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onOnline);
    const onMessage = (event: MessageEvent) => {
      const data: unknown = event.data;
      if (typeof data !== "object" || data === null || (data as { type?: unknown }).type !== "nakama:open-chat") return;
      const id = chatDeepLink(`?chat=${String((data as { conversationId?: unknown }).conversationId ?? "")}`);
      if (!id) return;
      void refresh(true);
      openFromNotification.current(id);
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onOnline);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [refresh]);

  // Opening a report counts as seeing it (and any older report).
  useEffect(() => {
    if (active && isWorkoutReport(active)) markSeen(active.created_at);
  }, [active, markSeen]);

  // Closing the Reports list counts as having seen everything it showed.
  const wasShowingReports = useRef(false);
  const showingReports = openList === "reports" && !reportSearch.term;
  useEffect(() => {
    if (wasShowingReports.current && !showingReports) markSeen(latestCreatedAt(conversations, null));
    wasShowingReports.current = showingReports;
  }, [showingReports, conversations, markSeen]);

  async function run(operation: () => Promise<void>) {
    if (action.current || busy) return;
    action.current = true;
    setActing(true);
    setError(null);
    try {
      if (!await flush.current()) {
        setError("Your draft could not be saved. Resolve the draft warning and try again.");
        return;
      }
      await operation();
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      setError(errorMessage(error, chatDeepLink(window.location.search) ? LINK_OFFLINE : undefined));
    } finally { action.current = false; setActing(false); }
  }

  async function open(id: string) {
    const { conversation, saved } = await fetchConversation(id);
    setActive(conversation);
    setSavedCopy(saved ? conversation.id : null);
    setOpened((value) => value + 1);
    setShowHistory(false);
    remember(id);
    forgetChatLink();
  }

  async function create() {
    const { conversation } = await readApiResponse(await fetch("/api/conversations", { method: "POST" }), conversationResponseSchema);
    setActive(conversation);
    setSavedCopy(null);
    forgetChatLink();
    setOpened((value) => value + 1);
    setShowHistory(false);
    remember(conversation.id);
    await listBoth();
    searchReload();
  }

  async function rename(chat: Pick<Conversation, "id" | "title">, title: string) {
    const { conversation } = await readApiResponse(await fetch(`/api/conversations/${chat.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }),
    }), conversationResponseSchema);
    setActive((current) => current?.id === chat.id ? { ...current, title: conversation.title } : current);
    setChatAction(null);
    await listBoth();
    searchReload();
  }

  async function remove(chat: Pick<Conversation, "id" | "title">) {
    const latest = await readApiResponse(await fetch(`/api/conversations/${chat.id}`, { cache: "no-store" }), conversationResponseSchema);
    await readApiResponse(await fetch(`/api/conversations/${chat.id}`, {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: latest.conversation.revision }),
    }), z.object({ deleted: z.literal(true) }));
    setActive((current) => current?.id === chat.id ? null : current);
    if (active?.id === chat.id) remember(null);
    setChatAction(null);
    try { chatRecovery(window.localStorage, userId).clearDraft(chat.id); }
    catch (error) {
      if (!(error instanceof Error)) throw error;
      setStorageError("The chat was deleted from your account, but its local draft could not be removed from this browser.");
    }
    setOpenList(isWorkoutReport(latest.conversation) ? "reports" : "chats");
    await listBoth();
    searchReload();
  }

  useEffect(() => { setSnapshotActive(active); }, [active]);
  useEffect(() => {
    if (loading || refreshing) return;
    try { spaceSnapshot(window.localStorage, userId).set({ chats: chatList, reports: conversations, active: snapshotActive }); }
    catch (error) { if (!(error instanceof Error)) throw error; }
  }, [loading, refreshing, chatList, conversations, snapshotActive, userId]);

  const saved = useCallback(() => {
    searchReload();
    void listBoth().catch((error: unknown) => {
      if (!(error instanceof Error)) throw error;
      setError(errorMessage(error));
    });
    const id = activeId.current;
    if (!id) return;
    // Keeps the reopen snapshot current with the latest answer, without remounting the open chat.
    void fetch(`/api/conversations/${id}`, { cache: "no-store" })
      .then((response) => readApiResponse(response, conversationResponseSchema))
      .then(({ conversation }) => { if (activeId.current === conversation.id) setSnapshotActive(conversation); })
      .catch((error: unknown) => { if (!(error instanceof Error)) throw error; });
  }, [listBoth, searchReload]);

  // A background answer finished (or stopped) while this chat was showing its saved progress.
  const settled = useCallback((conversation: Conversation) => {
    if (activeId.current !== conversation.id) return;
    setActive(conversation);
    setOpened((value) => value + 1);
    saved();
  }, [saved]);

  // The live stream was lost (app backgrounded, network dropped) but the answer continues on the server.
  const resume = useCallback(async (id: string) => {
    try {
      const { conversation } = await readApiResponse(await fetch(`/api/conversations/${id}`, { cache: "no-store" }), conversationResponseSchema);
      if (activeId.current !== id) return;
      setActive(conversation);
      setOpened((value) => value + 1);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      setError(errorMessage(error));
    }
  }, []);
  const disabled = busy || acting || loading || refreshing;
  openFromNotification.current = (id) => {
    // Kept in the address until it opens, so an offline tap is retried once the connection is back.
    const url = new URL(window.location.href);
    url.searchParams.set("chat", id);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    void run(() => open(id));
  };
  retryOnline.current = () => {
    const link = chatDeepLink(window.location.search);
    if (link) { void run(() => open(link)); return; }
    if (active && savedCopy === active.id) {
      const { id, revision } = active;
      // Swap the offline copy for the live chat only if it changed and nothing is being sent.
      void fetchConversation(id).then(({ conversation, saved }) => {
        if (saved || activeId.current !== id) return;
        setSavedCopy(null);
        if (conversation.revision !== revision && !busy && !action.current) {
          setActive(conversation);
          setOpened((value) => value + 1);
        }
      }).catch((error: unknown) => { if (!(error instanceof Error)) throw error; });
      return;
    }
    if (error) void run(async () => { await listBoth(); });
  };
  const newReports = newReportIds(conversations, seenAt, active?.id ?? null);
  const latestReport = conversations.find((chat) => newReports.has(chat.id));
  const kind: ListKind = openList ?? "chats";
  const reportsList = kind === "reports";
  const noun = reportsList ? "reports" : "chats";
  const history = search.term ? search.conversations : reportsList ? conversations : chatList;
  const historyHasMore = search.term ? search.hasMore : hasMore[kind];
  const actionToggle = chatAction && conversations.some((chat) => chat.id === chatAction.chat.id) ? reportsToggle : historyToggle;

  return (
    <main ref={shell} className="chat-shell mx-auto flex h-dvh w-full max-w-5xl flex-col">
      <header className="chat-header flex shrink-0 flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3">
        <BrandMark className="brand-mark h-10 w-10" />
        <div className="mr-auto min-w-0"><h1 className="text-xl font-black tracking-tight">Nakama</h1><p className="max-w-56 truncate text-xs text-ink-muted">{active ? conversationHeading(active) : "Your training companion"}</p></div>
        <button ref={historyToggle} onClick={() => {
          if (accountMenu.current) accountMenu.current.open = false;
          dismissRowMenu();
          setOpenList((value) => value === "chats" ? null : "chats");
        }} aria-expanded={openList === "chats"} aria-controls="chat-history" className="chat-history-toggle min-h-11">
          Chats<ChatIcon name="chevron" />
        </button>
        <button ref={reportsToggle} onClick={() => {
          if (accountMenu.current) accountMenu.current.open = false;
          dismissRowMenu();
          setOpenList((value) => value === "reports" ? null : "reports");
        }} aria-expanded={openList === "reports"} aria-controls="report-history" className="chat-history-toggle min-h-11">
          Reports{newReports.size > 0 && <span className="ml-1 rounded-full bg-brand px-1.5 py-0.5 text-xs font-semibold text-on-brand no-underline">
            {newReports.size}<span className="sr-only"> new workout {newReports.size === 1 ? "report" : "reports"}</span></span>}
          <ChatIcon name="chevron" />
        </button>
        <button onClick={() => { closeMenus(); void run(create); }} disabled={disabled} className="chat-new-button min-h-11 disabled:opacity-50"><ChatIcon name="plus" />New chat</button>
        <details ref={accountMenu} className="account-menu" onToggle={(event) => {
          if (event.currentTarget.open) { setShowHistory(false); dismissRowMenu(); }
        }}><summary aria-label="Account menu"><ChatIcon name="dots" /></summary><div>
          <button onClick={() => { closeMenus(); void run(async () => onSettings()); }} disabled={disabled} className="disabled:opacity-50"><ChatIcon name="settings" />Settings</button>
          <a href="/features" target="_blank" rel="noopener noreferrer" onClick={closeMenus}>
            <ChatIcon name="features" />Features<span className="sr-only"> (opens in a new tab)</span>
          </a>
          <button onClick={() => { closeMenus(); void run(async () => onSignOut()); }} disabled={disabled || signingOut} className="disabled:opacity-50">
            <ChatIcon name="logout" />{signingOut ? "Signing out..." : "Sign out"}
          </button>
        </div></details>
        {showHistory && <nav ref={historyPanel} key={kind} id={reportsList ? "report-history" : "chat-history"}
          aria-label={reportsList ? "Workout reports" : "Saved conversations"} className="chat-history-popover">
          <div className="chat-history-heading"><h2>{reportsList ? "Workout reports" : "Your chats"}</h2><span>{(reportsList ? conversations : chatList).length} {hasMore[kind] ? "recent " : ""}{(reportsList ? conversations : chatList).length === 1 ? (reportsList ? "report" : "conversation") : (reportsList ? "reports" : "conversations")}</span></div>
          <div className="chat-history-search">
            <ChatIcon name="search" />
            <input ref={searchInput} type="search" aria-label={`Search ${noun === "chats" ? "chat" : "report"} names`} placeholder={`Search ${noun === "chats" ? "chat" : "report"} names`}
              maxLength={80} value={search.query} onChange={(event) => { dismissRowMenu(); search.setQuery(event.target.value); }} />
            {search.query && <button aria-label="Clear search" onClick={() => { search.setQuery(""); searchInput.current?.focus(); }}><ChatIcon name="close" /></button>}
          </div>
          {search.term && <p className="chat-search-status" role="status">{search.loading ? "Searching..." : search.error
            ? "Search could not be loaded." : `${history.length}${historyHasMore ? "+" : ""} ${history.length === 1 ? "result" : "results"}`}</p>}
          <div className="chat-history-list" aria-busy={Boolean(search.term) && search.loading}>
            {search.term && search.error && <div className="chat-history-empty" role="alert">{search.error}<button className="chat-history-more" onClick={search.retry} disabled={search.loading}>Retry search</button></div>}
            {history.length === 0 && !search.term && <p className="chat-history-empty">{reportsList
              ? "No workout reports yet. They appear here after you log a workout in Hevy with reports turned on."
              : "Start a new chat to save your first conversation."}</p>}
            {history.length === 0 && search.term && !search.loading && !search.error && <div className="chat-search-empty">
              <ChatIcon name="search" /><h3>No {noun} found.</h3><p>Try a different {noun === "chats" ? "chat" : "report"} name, or clear your search to see them all.</p>
              <button onClick={() => { search.setQuery(""); searchInput.current?.focus(); }}>Clear search</button>
            </div>}
            {history.map((chat) => <ChatHistoryRow key={chat.id} chat={chat} active={active?.id === chat.id}
              unread={newReports.has(chat.id)} disabled={disabled || (Boolean(search.term) && search.loading)} query={search.term}
              expanded={rowMenu === chat.id} onToggle={() => setRowMenu((current) => current === chat.id ? null : chat.id)}
              onDismiss={dismissRowMenu} onOpen={() => { dismissRowMenu(); void run(() => open(chat.id)); }} onAction={editChat} />)}
            {historyHasMore && !search.error && <button disabled={disabled || search.loading} onClick={() => {
              if (search.term) search.loadMore();
              else void run(async () => { await list(kind, page[kind] + 1, true); });
            }} className="chat-history-more">{search.term ? search.loading ? "Loading..." : "Load more matches" : `Load older ${noun}`}</button>}
          </div>
        </nav>}
      </header>
      {(error || accountError || storageError) && <p role="alert" className="shrink-0 bg-error-soft p-4 text-sm text-on-error-soft">{error ?? accountError ?? storageError}</p>}
      {savedCopy && savedCopy === active?.id && !error && <p role="status" className="shrink-0 border-b border-line bg-brand-soft px-4 py-2 text-sm">
        You&apos;re offline. This is the copy saved when it arrived; it updates when you&apos;re back online.</p>}
      {!showHistory && <InstallBanner />}
      {latestReport && !showHistory && <div role="status" className="flex shrink-0 items-center gap-3 border-b border-line bg-brand-soft px-4 py-2 text-sm">
        <span className="min-w-0 flex-1 truncate">New workout report: {latestReport.title.replace(/^Workout report:\s*/, "")}</span>
        <button disabled={disabled} onClick={() => { void run(() => open(latestReport.id)); }}
          className="min-h-11 shrink-0 font-semibold underline underline-offset-4 disabled:opacity-50">Open</button>
      </div>}
      {loading ? <div className="p-6"><TrainingLoader label="Opening your training space" /></div>
        : refreshing && active ? <ConversationPreview conversation={active} />
        : active ? <ConversationChat key={`${active.id}:${opened}`} initial={active} userId={userId} units={units} onSaved={saved} onBusy={setBusy}
          flushRef={flush} navigating={acting} onReopen={() => { void run(() => open(active.id)); }}
          onSettled={settled} onResume={() => { void resume(active.id); }} />
          : <div className="min-h-0 flex-1 overflow-y-auto p-6 sm:p-10"><div className="training-hero"><p className="eyebrow">Your training starts here</p><h2>Show up.<br /><span>Move forward.</span></h2><p className="hero-description">A little direction for your next big effort. Open a chat and let’s get to work.</p></div>
            <button disabled={disabled} onClick={() => { void run(create); }} className="mt-4 min-h-11 rounded-xl bg-brand px-4 font-semibold">Start a new chat</button>
            {error && <button onClick={() => { void run(async () => { await listBoth(); }); }} className="ml-4 min-h-11 underline">Retry loading chats</button>}
          </div>}
      {chatAction && (chatAction.kind === "rename"
        ? <ChatActionDialog key={`rename:${chatAction.chat.id}`} kind="rename" title={chatAction.chat.title} busy={acting}
          error={error} returnFocusRef={actionToggle} onClose={() => setChatAction(null)}
          onConfirm={(title) => { void run(() => rename(chatAction.chat, title)); }} />
        : <ChatActionDialog key={`delete:${chatAction.chat.id}`} kind="delete" title={chatAction.chat.title} busy={acting}
          error={error} returnFocusRef={actionToggle} onClose={() => setChatAction(null)}
          onConfirm={() => { void run(() => remove(chatAction.chat)); }} />)}
    </main>
  );
}
