/* Avisos dos jogos no celular. O serviço fica em avisos/ (Cloudflare) e o endereço dele em push.json,
   que a rotina de publicação do serviço cria. Sem esse arquivo, a opção não aparece nas Preferências. */
"use strict";

const NOTICE_TYPES = [["start", "Início"], ["score", "Pontuação"], ["final", "Final"]];
const notices = {
  url: null, code: "", busy: false, msg: "",
  supported: "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
  // null = desligados; lista de tipos = ligados
  get types() { try { return JSON.parse(localStorage.getItem("avisos")); } catch { return null; } },
  set types(v) { if (v) localStorage.setItem("avisos", JSON.stringify(v)); else localStorage.removeItem("avisos"); },
  get on() { return !!this.types && this.supported && Notification.permission === "granted"; },

  async post(path, body) {
    const r = await fetch(this.url + path, { method: "POST", body: JSON.stringify(body), keepalive: true });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  },
  async sub(create) {
    const reg = await navigator.serviceWorker.ready;
    const have = await reg.pushManager.getSubscription();
    if (have || !create) return have;
    const { key } = await (await fetch(`${this.url}/chave`)).json();
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)) });
  },
  // manda times e tipos ao serviço; se o iPhone descartou a inscrição, cria outra
  async sync() {
    if (!this.url || !this.on) return;
    const { code } = await this.post("/sync", { sub: await this.sub(true), favs: favs.list(), types: this.types });
    this.code = code;
  },
  syncSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync().then(paintNotices).catch(() => {}), 800);
  },
  async enable() {
    // a permissão tem de ser pedida direto no toque, antes de qualquer espera
    if (await Notification.requestPermission() !== "granted") throw new Error("Permissão negada. Libere os avisos do Sport Stats nos Ajustes do aparelho.");
    this.types = NOTICE_TYPES.map(([k]) => k);
    try { await this.sync(); } catch (e) { this.types = null; throw new Error("Não deu para ligar os avisos agora. Tente de novo."); }
  },
  async disable() {
    this.types = null;
    const s = await this.sub(false);
    if (!s) return;
    await this.post("/sair", { sub: s }).catch(() => {});
    await s.unsubscribe();
  },
};

function noticesHTML() {
  if (!notices.url) return "";
  if (!notices.supported) {
    const ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    return ios ? `<div class="pref"><span>Avisos dos jogos</span><span class="muted">Abra o site pelo ícone na tela de início</span></div>` : "";
  }
  const { on, busy, msg } = notices, types = notices.types || [], n = favs.list().length;
  const btn = (attrs, text, sel) => `<button type="button" ${attrs} class="${sel ? "on" : ""}" aria-pressed="${!!sel}" ${busy ? "disabled" : ""}>${text}</button>`;
  return `<div class="pref"><span id="pref-avisos">Avisos dos jogos</span><div class="seg" role="group" aria-labelledby="pref-avisos">${btn('data-notice="off"', "Desligados", !on)}${btn('data-notice="on"', "Ligados", on)}</div></div>
    ${msg ? `<p class="pref-msg" role="status">${esc(msg)}</p>` : ""}
    ${on ? `<div class="pref"><span id="pref-tipos">Avisar</span><div class="seg" role="group" aria-labelledby="pref-tipos">${NOTICE_TYPES.map(([k, t]) => btn(`data-ntype="${k}"`, t, types.includes(k))).join("")}</div></div>
    <div class="pref"><span>Times dos avisos</span><a class="btn" href="#/favoritos">${n ? `Meus times (${n})` : "Escolher times"}</a></div>
    <div class="pref"><span>Aviso de teste</span><button type="button" class="btn" data-notice="test" ${busy ? "disabled" : ""}>Enviar</button></div>
    ${notices.code ? `<div class="pref"><span>Código do simulador</span><code class="pref-code">${esc(notices.code)}</code></div>` : ""}` : ""}`;
}

function paintNotices() {
  const box = document.getElementById("notices");
  if (!box) return;
  box.innerHTML = noticesHTML();
  const run = async (f) => {
    if (notices.busy) return;
    notices.busy = true; notices.msg = "";
    const p = f(); // começa dentro do toque: o iPhone exige para pedir permissão
    paintNotices();
    try { await p; } catch (e) { notices.msg = e.message; }
    notices.busy = false;
    paintNotices();
  };
  box.querySelectorAll("[data-notice]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.notice;
    if (k === "test") run(async () => {
      const r = await notices.sync().then(async () => notices.post("/teste", { sub: await notices.sub(false) })).catch(() => ({}));
      if (!(r.status >= 200 && r.status < 300)) throw new Error("O aviso de teste não saiu. Tente de novo em instantes.");
    });
    else if ((k === "on") !== notices.on) run(() => (k === "on" ? notices.enable() : notices.disable()));
  }));
  box.querySelectorAll("[data-ntype]").forEach((b) => b.addEventListener("click", () => {
    const l = notices.types || [], k = b.dataset.ntype;
    notices.types = l.includes(k) ? l.filter((x) => x !== k) : [...l, k];
    notices.syncSoon();
    paintNotices();
  }));
}

(async function startNotices() {
  // toque no aviso com o site já aberto: o sw.js manda a página do jogo
  navigator.serviceWorker?.addEventListener("message", (e) => { if (/^#\//.test(e.data?.go || "")) location.hash = e.data.go; });
  try {
    const r = await fetch("push.json", { cache: "no-cache" });
    if (!r.ok) return;
    const { url } = await r.json();
    if (!/^https:\/\//.test(url) && !/^http:\/\/localhost/.test(url)) return;
    notices.url = url.replace(/\/$/, "");
    paintNotices();
    await notices.sync();
    paintNotices();
  } catch (e) { /* sem rede: tenta na próxima abertura */ }
})();
