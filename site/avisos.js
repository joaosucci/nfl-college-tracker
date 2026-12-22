/* Favoritar liga ou time, e os avisos de cada um no celular. O serviço fica em avisos/ (Cloudflare) e o endereço dele
   em push.json, que a rotina de publicação do serviço cria. Sem esse arquivo, sobra só a estrela.
   Uma chave vale para liga ("nfl") ou time ("nfl:26"): followHTML(chave) desenha a estrela e o sino em qualquer página,
   panelHTML(chave) os interruptores. Os cliques são tratados aqui, uma vez só, para a página toda. */
"use strict";

// tipo novo: uma linha aqui, o nome em TYPES (avisos/src/worker.js) e quem o detecta: diff (avisos/src/games.js) ou FEEDS (avisos/src/feeds.js)

const NOTICE_TYPES = [["soon", "30 minutos antes"], ["start", "Início do jogo"], ["score", "Pontuação"], ["quarter", "Fim de cada quarto"], ["final", "Fim de jogo"], ["moves", "Transferências"], ["news", "Notícias"]];
const favLeagues = {
  list() { try { return JSON.parse(localStorage.getItem("favLigas")) || []; } catch { return []; } },
  has(lg) { return this.list().includes(lg); },
  toggle(lg) { const l = this.list(); localStorage.setItem("favLigas", JSON.stringify(l.includes(lg) ? l.filter((x) => x !== lg) : [...l, lg])); },
};
const isFollowed = (key) => { const [lg, id] = key.split(":"); return id ? favs.has(lg, id) : favLeagues.has(lg); };

const notices = {
  url: null, code: "", busy: false, msg: "", open: "",
  supported: "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
  // { "nfl": ["final"], "nfl:26": ["start", "score"] }; null = nunca ligou neste aparelho
  get rules() {
    let v = null;
    try { v = JSON.parse(localStorage.getItem("avisos")); } catch { /* vazio */ }
    // primeira versão: uma lista de tipos que valia para todos os favoritos
    if (Array.isArray(v)) { v = Object.fromEntries(favs.list().map((k) => [k, v])); localStorage.setItem("avisos", JSON.stringify(v)); }
    return v;
  },
  set rules(v) { localStorage.setItem("avisos", JSON.stringify(v)); },
  get on() { return !!this.rules && this.supported && Notification.permission === "granted"; },
  has(key, type) { return this.on && !!this.rules[key]?.includes(type); },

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
  // manda as escolhas ao serviço; se o iPhone descartou a inscrição, cria outra
  async sync() {
    if (!this.url || !this.on) return;
    const { code } = await this.post("/sync", { sub: await this.sub(true), rules: this.rules });
    this.code = code;
  },
  syncSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync().then(() => { this.msg = ""; }, () => { this.msg = "Sem conexão com os avisos. A escolha vale quando o site abrir de novo."; }).then(paintNotices), 600);
  },
  // a permissão tem de ser pedida direto no toque, antes de qualquer espera
  async allow() {
    if (this.on) return;
    if (Notification.permission !== "granted" && await Notification.requestPermission() !== "granted") throw new Error("Permissão negada. Libere os avisos do Sport Stats nos Ajustes do aparelho.");
    this.rules = this.rules || {};
  },
  async toggle(key, type) {
    await this.allow();
    const r = this.rules, l = r[key] || [];
    r[key] = l.includes(type) ? l.filter((t) => t !== type) : [...l, type];
    if (!r[key].length) delete r[key];
    this.rules = r;
    this.syncSoon();
  },
  // deixou de seguir: os avisos dele também param
  clear(key) {
    const r = this.rules;
    if (!r?.[key]) return;
    delete r[key];
    this.rules = r;
    this.syncSoon();
  },
  async test() {
    await this.allow();
    const r = await this.sync().then(async () => this.post("/teste", { sub: await this.sub(false) })).catch(() => ({}));
    if (!(r.status >= 200 && r.status < 300)) throw new Error("O aviso de teste não saiu. Tente de novo em instantes.");
  },
};
const IOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const noticesShown = () => !!notices.url && (notices.supported || IOS);

// ------------------------------------------------------------------ desenho
const BELL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z"/><path d="M10 21.5h4"/></svg>';
const followHTML = (key) => `<span class="follow"><button type="button" class="btn" data-star="${esc(key)}"></button><button type="button" class="btn icon" data-bell="${esc(key)}" aria-label="Avisos" title="Avisos" hidden>${BELL}</button></span>`;
const panelHTML = (key) => `<div class="card notice-panel" data-panel="${esc(key)}" hidden>${switchesHTML(key)}<p class="pref-msg" data-nmsg role="status" hidden></p></div>`;
function switchesHTML(key) {
  if (!notices.supported) return '<p class="muted">Para receber avisos, abra o site pelo ícone na tela de início.</p>';
  return NOTICE_TYPES.map(([t, name]) => `<label class="sw-row"><span>${name}<small class="muted" hidden></small></span><button type="button" class="sw" role="switch" data-sw="${esc(key)}" data-type="${t}" aria-label="${name}"></button></label>`).join("");
}

function noticesHTML() {
  if (!noticesShown()) return "";
  if (!notices.supported) return `<div class="pref"><span>Avisos</span><span class="muted">Abra o site pelo ícone na tela de início</span></div>`;
  return `<div class="pref-h">Avisos</div><p class="pref-msg" data-nmsg role="status" hidden></p>
    ${Object.entries(LEAGUES).map(([lg, l]) => `<details class="nt" data-nt="${lg}"><summary>${img(l.logo)}<b>${esc(l.name)}</b><span class="muted small" data-count="${lg}"></span></summary><div class="nt-body"></div></details>`).join("")}
    <div class="pref"><span>Aviso de teste</span><button type="button" class="btn" data-ntest>Enviar</button></div>
    <div class="pref" data-ncode hidden><span>Código do simulador</span><code class="pref-code"></code></div>`;
}
// os times só entram na página quando a liga é aberta: são mais de 130 no college
function openLeague(box) {
  const lg = box.dataset.nt, body = box.querySelector(".nt-body");
  if (body.innerHTML) return;
  const teams = allTeams(lg).sort((a, b) => a.name.localeCompare(b.name));
  // quem tem aviso ligado ou é favorito vem primeiro
  const rank = (t) => (notices.rules?.[`${lg}:${t.id}`] ? 0 : favs.has(lg, t.id) ? 1 : 2);
  teams.sort((a, b) => rank(a) - rank(b));
  body.innerHTML = `<div class="nt-all"><b>Toda a liga</b>${switchesHTML(lg)}</div>
    <input type="search" class="btn nt-find" placeholder="Procurar time" aria-label="Procurar time">
    ${teams.map((t) => `<details class="nt-team" data-name="${esc(t.name)}"><summary>${img(t.logo)}<span>${esc(t.name)}</span><i data-lit="${lg}:${esc(t.id)}">${BELL}</i></summary></details>`).join("")}`;
  // e os interruptores de cada time, só quando ele é aberto: com todos na página, o iPhone travava
  body.addEventListener("toggle", (e) => {
    const d = e.target;
    if (!d.open || !d.matches(".nt-team") || d.querySelector("[data-sw]")) return;
    d.insertAdjacentHTML("beforeend", switchesHTML(d.querySelector("[data-lit]").dataset.lit));
    paintNotices();
  }, true);
  const find = body.querySelector(".nt-find");
  find.addEventListener("input", () => {
    const q = fold(find.value.trim());
    body.querySelectorAll(".nt-team").forEach((d) => { d.hidden = !fold(d.dataset.name).includes(q); });
  });
  paintNotices();
}

// acerta estrelas, sinos e interruptores da página sem redesenhar nada (o que está aberto continua aberto)
function paintNotices() {
  const each = (sel, f) => document.querySelectorAll(sel).forEach(f);
  const box = document.getElementById("notices");
  if (box && !box.innerHTML && noticesShown()) {
    box.innerHTML = noticesHTML();
    box.querySelectorAll("[data-nt]").forEach((d) => d.addEventListener("toggle", () => { if (d.open) openLeague(d); }));
  }
  // lidos uma vez só: a permissão e o localStorage são lentos no iPhone, e aqui passam centenas de botões
  const rules = (notices.on && notices.rules) || {};
  const has = (key, type) => !!rules[key]?.includes(type);
  const lit = (key) => !!rules[key];
  // só mexe no que mudou
  const text = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  const attr = (el, k, v) => { if (el.getAttribute(k) !== String(v)) el.setAttribute(k, v); };
  each("[data-star]", (b) => {
    const on = isFollowed(b.dataset.star);
    text(b, on ? "★ Favorito" : "☆ Favoritar");
    b.classList.toggle("on", on);
    attr(b, "aria-pressed", on);
  });
  each("[data-bell]", (b) => {
    b.hidden = !noticesShown();
    b.classList.toggle("on", lit(b.dataset.bell));
    attr(b, "aria-expanded", notices.open === b.dataset.bell);
  });
  each("[data-panel]", (p) => { p.hidden = !noticesShown() || notices.open !== p.dataset.panel; });
  each("[data-lit]", (i) => i.classList.toggle("on", lit(i.dataset.lit)));
  each("[data-sw]", (b) => {
    const { sw: key, type } = b.dataset, lg = key.split(":")[0];
    // a liga inteira já avisa este tipo: o do time não muda nada
    // (menos no portal do college: a liga só avisa quem tem 4 estrelas ou mais; o time, todos)
    const byLeague = key !== lg && has(lg, type) && !(lg === "cfb" && type === "moves");
    attr(b, "aria-checked", byLeague || has(key, type));
    b.disabled = byLeague;
    const note = b.closest(".sw-row").querySelector("small");
    note.hidden = !byLeague;
    text(note, byLeague ? ` já vem de ${LG_NAME[lg]}` : "");
  });
  each("[data-count]", (s) => {
    const lg = s.dataset.count, n = Object.keys(rules).filter((k) => k.startsWith(`${lg}:`)).length;
    text(s, [lit(lg) ? "Toda a liga" : "", n ? `${n} ${n === 1 ? "time" : "times"}` : ""].filter(Boolean).join(" · "));
  });
  each("[data-nmsg]", (p) => { p.hidden = !notices.msg; text(p, notices.msg); });
  each("[data-ncode]", (d) => { d.hidden = !notices.code; d.querySelector("code").textContent = notices.code; });
  each("[data-ntest]", (b) => { b.disabled = notices.busy; });
}

document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-star], [data-bell], [data-sw], [data-ntest]");
  if (!b || b.disabled) return;
  const { star, bell, sw, type } = b.dataset;
  notices.msg = "";
  if (star) {
    const [lg, id] = star.split(":");
    if (id) favs.toggle(lg, id); else { favLeagues.toggle(lg); if (!favLeagues.has(lg)) notices.clear(lg); }
    notices.open = isFollowed(star) ? star : ""; // favoritou: já abre os interruptores
  } else if (bell) notices.open = notices.open === bell ? "" : bell;
  else {
    notices.busy = true;
    // começa dentro do toque: o iPhone exige para pedir a permissão
    (sw ? notices.toggle(sw, type) : notices.test()).catch((err) => { notices.msg = err.message; }).then(() => { notices.busy = false; paintNotices(); });
  }
  paintNotices();
});
window.addEventListener("hashchange", () => { notices.open = ""; notices.msg = ""; });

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
