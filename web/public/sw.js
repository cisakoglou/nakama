// Nakama service worker: notifications, plus caching of the app shell and its static files so reopening is fast.
// API and auth responses always go to the network. The one exception: a chat or report announced by a notification
// is saved when the notification arrives, so it can still be read if the device is offline when it is tapped.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATIC_CACHE = "nakama-static-v1";
const SHELL_CACHE = "nakama-shell-v1";
// Also cleared by the page on sign-out (lib/app-snapshot.ts).
const SAVED_CACHE = "nakama-saved-chats-v1";
const SAVED_LIMIT = 10;
const CACHES = [STATIC_CACHE, SHELL_CACHE, SAVED_CACHE];
const CONVERSATION_PATH = /^\/api\/conversations\/([0-9a-f-]{36})$/i;
// Development builds are not content-hashed; caching them would serve stale code.
const DEV_HOSTS = ["localhost", "127.0.0.1"];

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith("nakama-") && !CACHES.includes(name)).map((name) => caches.delete(name)));
  await self.clients.claim();
})()));

function isStaticAsset(url) {
  // Build files are content-hashed, so a cached copy never goes stale.
  return url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/brand/")
    || url.pathname === "/icon.png" || url.pathname === "/apple-icon.png";
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") await cache.put(request, response.clone());
  return response;
}

// The home page is a client-rendered shell without account data; the cached copy is only an offline fallback.
async function shell(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic" && !response.redirected) await cache.put("/", response.clone());
    return response;
  } catch (error) {
    const hit = await cache.match("/");
    if (hit) return hit;
    throw error;
  }
}

function savedKey(id) {
  return new URL(`/api/conversations/${id.toLowerCase()}`, self.location.origin).href;
}

async function saveConversation(id) {
  try {
    const response = await fetch(savedKey(id), { cache: "no-store", credentials: "same-origin" });
    if (!response.ok || response.type !== "basic" || response.redirected) return;
    const cache = await caches.open(SAVED_CACHE);
    await cache.put(savedKey(id), response);
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - SAVED_LIMIT)).map((key) => cache.delete(key)));
  } catch {
    // Saving is best effort; the notification is still shown.
  }
}

// Network first. Only a saved copy is ever served, and only when the network is unreachable.
async function conversation(request, id) {
  const cache = await caches.open(SAVED_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic" && await cache.match(savedKey(id))) await cache.put(savedKey(id), response.clone());
    if (response.status === 401 || response.status === 403 || response.status === 404) await cache.delete(savedKey(id));
    return response;
  } catch (error) {
    const hit = await cache.match(savedKey(id));
    if (!hit) throw error;
    const headers = new Headers(hit.headers);
    headers.set("X-Nakama-Saved-Copy", "1");
    return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || DEV_HOSTS.includes(url.hostname)) return;
  if (isStaticAsset(url)) event.respondWith(cacheFirst(request));
  else if (request.mode === "navigate" && url.pathname === "/") event.respondWith(shell(request));
  else {
    const match = CONVERSATION_PATH.exec(url.pathname);
    if (match && UUID.test(match[1])) event.respondWith(conversation(request, match[1]));
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const conversationId = typeof data.conversationId === "string" && UUID.test(data.conversationId) ? data.conversationId : null;
  const title = typeof data.title === "string" ? data.title.slice(0, 80) : "";
  const answer = data.kind === "answer";
  const headline = !answer && typeof data.headline === "string" ? data.headline.slice(0, 80) : "";
  event.waitUntil(Promise.all([
    self.registration.showNotification(answer ? "Nakama answered" : headline || "Your workout report is ready", {
      body: headline ? `${title || "Your workout"} · your debrief is ready` : title || "Open Nakama to read it.",
      icon: "/icon.png",
      badge: "/icon.png",
      tag: conversationId ? `${answer ? "chat-answer" : "workout-report"}-${conversationId}` : answer ? "chat-answer" : "workout-report",
      data: { conversationId },
    }),
    conversationId ? saveConversation(conversationId) : null,
  ]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const conversationId = event.notification.data && event.notification.data.conversationId;
  const target = conversationId ? `/?chat=${conversationId}` : "/";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const app = windows.find((client) => new URL(client.url).pathname === "/");
    if (app) {
      await app.focus();
      if (conversationId) app.postMessage({ type: "nakama:open-chat", conversationId });
      return;
    }
    await self.clients.openWindow(target);
  })());
});
