// Service worker do Sport Stats: deixa o site ser instalado como app.
// Sempre confere na rede primeiro (dados e placares frescos). Sem internet, mostra a última versão guardada.
const CACHE = "sport-stats-v2";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("sport-stats") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())
));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  // pedidos que exigem a rede (botão Atualizar, version.txt) não podem receber a cópia guardada
  if (req.destination === "" && (req.cache === "reload" || req.cache === "no-store")) return;
  // O GitHub Pages deixa o navegador reusar arquivos por 10 min sem perguntar; "no-cache" obriga a perguntar sempre.
  const fresh = req.mode === "navigate" ? fetch(req.url, { cache: "no-cache" })
    : req.cache === "default" ? fetch(req, { cache: "no-cache" }) : fetch(req);
  // guarda sem o "?v=" ou "?r=", para ter só uma cópia (a mais nova) de cada arquivo
  const key = url.origin + url.pathname;
  e.respondWith(
    fresh
      .then((res) => {
        if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy))); }
        return res;
      })
      .catch(() => caches.match(key).then((r) => r || (req.mode === "navigate" && caches.match(new URL("./", self.location).href)) || Response.error()))
  );
});

// Avisos dos jogos (enviados por avisos/). O iPhone cancela a inscrição se chegar um aviso e nada for mostrado:
// por isso sempre mostra algo, mesmo com a mensagem ilegível.
self.addEventListener("push", (e) => {
  let n = {};
  try { n = e.data.json().notification || {}; } catch { /* mostra o texto padrão */ }
  const show = self.registration.showNotification(n.title || "Sport Stats", {
    body: n.body || "", lang: "pt-BR", tag: n.tag, icon: "icons/icon-192.png", data: { url: n.navigate },
  });
  // avisos que chegaram desde a última visita, contados pelo serviço; o site zera ao abrir
  const count = Number(n.app_badge) && Promise.resolve(self.navigator.setAppBadge?.(Number(n.app_badge))).catch(() => {});
  e.waitUntil(Promise.all([show, count]));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "./", self.registration.scope);
  if (url.origin !== self.location.origin) return e.waitUntil(self.clients.openWindow(url.href)); // notícia na ESPN
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((all) => {
    const c = all.find((x) => x.url.startsWith(self.registration.scope));
    if (!c) return self.clients.openWindow(url.href);
    c.postMessage({ go: url.hash });
    return c.focus();
  }));
});
