/* Favoritos, preferências e tema. */
"use strict";

// ------------------------------------------------------------------ favoritos e tema
// No futebol o mesmo clube joga mais de uma liga, com o mesmo id na ESPN: favorito e avisos valem em todas.
const clubLeagues = (lg) => (kit(lg)?.soccer ? leaguesOf(LEAGUES[lg].sport).sort((a, b) => !!LEAGUES[a].cup - !!LEAGUES[b].cup) : [lg]); // a liga do clube antes da copa
const sameTeam = (key) => { const [lg, id] = key.split(":"); return LEAGUES[lg] && /^\d+$/.test(id || "") ? clubLeagues(lg).map((x) => `${x}:${id}`) : [key]; };
const favs = {
  list() {
    try { return JSON.parse(localStorage.getItem("favs") || "[]"); } catch { return []; }
  },
  has(lg, id) { const l = this.list(); return sameTeam(`${lg}:${id}`).some((k) => l.includes(k)); },
  // ids dos favoritos que contam nesta liga
  of(lg) { return [...new Set(this.list().map((k) => k.split(":")).filter(([x]) => x === lg || (LEAGUES[x] && clubLeagues(lg).includes(x))).map(([, id]) => id))]; },
  toggle(lg, id) {
    const key = `${lg}:${id}`, on = this.has(lg, id), same = sameTeam(key);
    const l = this.list().filter((k) => !same.includes(k));
    if (!on) l.push(key);
    localStorage.setItem("favs", JSON.stringify(l));
    if (on) notices.clear(key);
    if (notices.hours.manha || notices.hours.silencio) notices.syncSoon(); // o resumo da manhã segue os favoritos
  },
};

// ------------------------------------------------------------------ preferências (salvas no aparelho, como os favoritos)
// Página em que o site abre: as do menu e as abas de cada liga
const HOME_PAGES = [["#/jogos", "Jogos"], ["#/favoritos", "Favoritos"], ["#/report", "Notícias"],
  ...Object.entries(LEAGUES).flatMap(([lg, l]) => l.tabs.map(([k, name, href]) => [href, k === "resumo" ? LG_NAME[lg] : `${LG_NAME[lg]} · ${name}`])),
].map(([href, name]) => ({ href, name }));
const OLD_HOME = { "#/estatisticas": "#/estatisticas/nfl", "#/mapa": "#/nfl/mais", "#/regras": "#/nfl/mais" }; // abas do menu antigo
const prefs = {
  get home() { const v = localStorage.getItem("home"), h = OLD_HOME[v] || v; return HOME_PAGES.some((p) => p.href === h) ? h : "#/jogos"; },
  get theme() { return localStorage.getItem("theme") || "auto"; }, // auto = segue o aparelho
  get units() { return localStorage.getItem("units") || "us"; },
};
// Moeda por liga ("cur-nfl"): vale para toda liga do LEAGUES com "money" (a moeda em que ela paga), que é também o padrão.
for (const [lg, l] of Object.entries(LEAGUES)) {
  if (l.money) Object.defineProperty(prefs, `cur-${lg}`, { get() { const c = localStorage.getItem(`cur-${lg}`); return CURRENCIES[c] ? c : l.money; } });
}
// Odds: o formato geral e o de cada esporte ("odd-<esporte>"), que começa seguindo o geral. As casas escondidas ficam em "odd-casas" (odds.js)
Object.defineProperty(prefs, "odd", { get: () => (localStorage.getItem("odd") === "us" ? "us" : "br") });
SPORTS.forEach((s) => Object.defineProperty(prefs, `odd-${s.id}`, { get: () => { const v = localStorage.getItem(`odd-${s.id}`); return v === "us" || v === "br" ? v : "geral"; } }));
// Altura e peso chegam da ESPN em pés e libras (6' 4", 225 lbs). As jardas do jogo não mudam.
function fmtHeight(h) {
  const m = prefs.units === "metric" && /^(\d+)'\s*(?:([\d.]+)")?/.exec(h || "");
  return m ? `${((+m[1] * 12 + +(m[2] || 0)) * 0.0254).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m` : h || "";
}
function fmtWeight(w) {
  const m = prefs.units === "metric" && /^([\d.]+)\s*lbs?/.exec(w || "");
  return m ? `${Math.round(m[1] * 0.45359237)} kg` : w || "";
}
// Só na abertura. O app instalado sempre abre em #/jogos (start_url do manifest), por isso ali essa página também conta como
// abertura, mas uma vez por sessão: recarregar com Jogos na tela continua em Jogos.
function openHome() {
  const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const first = !sessionStorage.getItem("opened");
  sessionStorage.setItem("opened", "1");
  if (!location.hash || (installed && first && location.hash === "#/jogos")) history.replaceState(null, "", prefs.home);
}
const systemDark = matchMedia("(prefers-color-scheme: dark)");
function setTheme(t) {
  if (t === "auto") localStorage.removeItem("theme"); else localStorage.setItem("theme", t);
  applyTheme();
}
function applyTheme() {
  document.documentElement.dataset.theme = prefs.theme === "auto" ? (systemDark.matches ? "dark" : "light") : prefs.theme;
  swapLogos();
  paintThemeBtn();
}
systemDark.addEventListener("change", applyTheme);

function renderPrefs() {
  const seg = (key, label, opts) => `<div class="pref"><span id="pref-${key}">${label}</span><div class="seg" role="group" aria-labelledby="pref-${key}">${opts
    .map(([v, t]) => `<button type="button" data-pref="${key}" data-v="${v}" class="${prefs[key] === v ? "on" : ""}" aria-pressed="${prefs[key] === v}">${t}</button>`).join("")}</div></div>`;
  app.innerHTML = `<h1>Preferências</h1><div class="card prefs">
    <div id="conta"></div>
    <div class="pref"><label for="pref-home">Abrir o site em</label><select id="pref-home" class="btn">${HOME_PAGES
      .map((p) => `<option value="${esc(p.href)}" ${p.href === prefs.home ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div>
    ${orderPrefs()}
    ${seg("theme", "Tema", [["auto", "Automático"], ["light", "Claro"], ["dark", "Escuro"]])}
    ${seg("units", "Altura e peso", [["us", "Pés e libras"], ["metric", "Metros e quilos"]])}
    ${Object.entries(LEAGUES).filter(([, l]) => l.money).map(([lg, l]) => seg(`cur-${lg}`, `Moeda · ${l.name}`, Object.entries(CURRENCIES).map(([k, [, name]]) => [k, name]))).join("")}
    ${seg("odd", "Odds", [["br", "Brasileiro (1,85)"], ["us", "Americano (−118)"]])}
    <details class="nt pref-odds"><summary>Odds por esporte</summary>${ODD_SPORTS.map((s) => seg(`odd-${s.id}`, s.name, [["geral", "Geral"], ["br", "Brasileiro"], ["us", "Americano"]])).join("")}</details>
    <div class="pref"><span>Casas de apostas</span><button type="button" class="btn" data-casas>Escolher</button></div>
    <div id="notices"></div>
  </div>`;
  paintConta();
  paintNotices();
  document.getElementById("pref-home").addEventListener("change", (e) => localStorage.setItem("home", e.target.value));
  app.querySelectorAll("[data-pref]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.pref === "theme") setTheme(b.dataset.v); else localStorage.setItem(b.dataset.pref, b.dataset.v);
    paintPrefs();
  }));
}
function paintPrefs() {
  app.querySelectorAll("[data-pref]").forEach((b) => {
    const on = prefs[b.dataset.pref] === b.dataset.v;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on);
  });
}

const themeBtn = document.getElementById("theme");
function paintThemeBtn() {
  const dark = document.documentElement.dataset.theme === "dark";
  themeBtn.textContent = dark ? "☀" : "☾";
  themeBtn.title = dark ? "Mudar para modo claro" : "Mudar para modo escuro";
}
themeBtn.addEventListener("click", () => {
  setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  paintPrefs(); // se a tela de preferências estiver aberta
});
paintThemeBtn();
