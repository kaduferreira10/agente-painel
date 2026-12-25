// Guarda só os arquivos do app (para abrir rápido e funcionar como app instalado).
// Nunca guarda dados do GitHub: as chamadas para api.github.com passam direto.
const VERSAO = "agente-v11";
const ARQUIVOS = ["./", "index.html", "style.css", "app.js", "md.js", "graficos.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || e.request.method !== "GET") return;
  // rede primeiro (pega versões novas do app); cache só se estiver sem internet
  e.respondWith(
    fetch(e.request).then((r) => {
      const copia = r.clone();
      if (r.ok) caches.open(VERSAO).then((c) => c.put(e.request, copia));
      return r;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match("index.html")))
  );
});
