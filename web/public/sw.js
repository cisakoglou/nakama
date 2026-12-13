// Nakama service worker: notifications, plus caching of the app shell and its static files so reopening is fast.
// Never caches API or auth responses; those always go to the network.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATIC_CACHE = "nakama-static-v1";
const SHELL_CACHE = "nakama-shell-v1";
const CACHES = [STATIC_CACHE, SHELL_CACHE];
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

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || DEV_HOSTS.includes(url.hostname)) return;
  if (isStaticAsset(url)) event.respondWith(cacheFirst(request));
  else if (request.mode === "navigate" && url.pathname === "/") event.respondWith(shell(request));
});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const conversationId = typeof data.conversationId === "string" && UUID.test(data.conversationId) ? data.conversationId : null;
  const title = typeof data.title === "string" ? data.title.slice(0, 80) : "";
  const answer = data.kind === "answer";
  const headline = !answer && typeof data.headline === "string" ? data.headline.slice(0, 80) : "";
  event.waitUntil(self.registration.showNotification(answer ? "Nakama answered" : headline || "Your workout report is ready", {
    body: headline ? `${title || "Your workout"} · your debrief is ready` : title || "Open Nakama to read it.",
    icon: "/icon.png",
    badge: "/icon.png",
    tag: conversationId ? `${answer ? "chat-answer" : "workout-report"}-${conversationId}` : answer ? "chat-answer" : "workout-report",
    data: { conversationId },
  }));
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
