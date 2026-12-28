/* Base do site: estado, utilidades, ligas e times, desenho da página (paint) e abas. Carrega antes das páginas. */
"use strict";

const state = {
  nfl: null, cfb: null, depth: {}, players: {}, basePlayers: {}, rosters: {},
  nflView: "div", cfbConf: null, cfbRank: "cfp", statsLg: "nfl", statsTop: 3, editFavs: false, rosterView: "campo", coachLg: "nfl", coaches: null, closedBoards: [], gamesFilter: JSON.parse(localStorage.getItem("gamesFilter") || "{}"), reportFilter: JSON.parse(localStorage.getItem("reportFilter") || "{}"),
  liveAt: null,
};
const app = document.getElementById("app");

// ------------------------------------------------------------------ utilidades
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? esc(u) : "");
// No modo escuro, os escudos de fundo escuro da ESPN: Giants, Jets e outros somem com o escudo normal.
const isDark = () => document.documentElement.dataset.theme === "dark";
const logoUrl = (u) => String(u || "").replace(/(\/teamlogos\/(?:nfl|ncaa|nba|soccer)\/)500(?:-dark)?\//, isDark() ? "$1500-dark/" : "$1500/");
// imagem que falhou: tenta o escudo normal e, se já era ele, some
function imgFail(el) {
  const src = el.getAttribute("src");
  if (src.includes("/500-dark/")) el.src = src.replace("/500-dark/", "/500/"); else el.style.visibility = "hidden";
}
// foto de jogador que não existe: as iniciais no lugar
const initials = (name) => { const w = String(name || "").replace(/\s(Jr\.?|Sr\.?|I{2,3}|IV|V)$/, "").split(/\s+/).filter(Boolean); return w.length ? (w[0][0] + (w.length > 1 ? w.at(-1)[0] : "")).toUpperCase() : ""; };
function photoFail(el) {
  const s = Object.assign(document.createElement("span"), { className: `${el.className} no-photo`, textContent: initials(el.dataset.n) });
  s.setAttribute("aria-hidden", "true");
  el.replaceWith(s);
}
// Tela de "não deu para carregar": sem internet, diz isso; "Tentar de novo" abre a mesma página outra vez.
// Desenho cinza da página enquanto os dados não chegam: lista de jogos ou, com "head", a ficha de uma pessoa. O texto é para o leitor de tela.
const WAIT_ROW = '<div class="wait-row"><i></i><b></b><s></s></div>';
function waitHTML(kind) {
  const list = `<div class="card">${WAIT_ROW.repeat(kind ? 5 : 7)}</div>`;
  return `<div class="wait">${kind ? '<div class="wait-head"><i></i><span><b></b><s></s></span></div>' : ""}${list}<p class="sr-only" role="status">Carregando…</p></div>`;
}
// Página do jogo: o topo já sai com o que a lista de jogos sabe
function waitGame(lg, id) {
  const g = leagueGames(lg).find((x) => String(x.id) === String(id)), at = (k, i) => g?.teams.find((t) => t.homeAway === k) || g?.teams[i];
  const pair = g?.teams.every(isKnown) ? sides(lg, at("away", 1), at("home", 0)) : [null, null], shown = g && g.state !== "pre";
  const side = (t) => `<div class="bowl-team"${t ? ` style="--tc:${teamColor(lg, t)}"` : ""}>${t ? img(t.logo) : "<i></i>"}<span><b>${t ? esc(t.name || t.abbr) : ""}</b><span class="small">&nbsp;</span></span><span class="big">${t && shown ? esc(t.score) : ""}</span></div>`;
  return `<div class="game-page wait"><h1>${pair[0] ? pair.map((t) => esc(shortName(lg, t))).join(" x ") : "&nbsp;"}</h1><p class="lede">&nbsp;<br>&nbsp;</p>
    <div class="card bowl-head">${pair.map(side).join("")}<div class="status">&nbsp;</div></div><div class="card">${WAIT_ROW.repeat(5)}</div><p class="sr-only" role="status">Carregando…</p></div>`;
}
const failHTML = (what, retry = true) => `<div class="fail muted"><p>${navigator.onLine ? `Não consegui carregar ${what} agora.` : "Você está sem internet."}</p>${retry ? '<button type="button" class="btn small" data-retry>Tentar de novo</button>' : ""}</div>`;
document.addEventListener("click", (e) => { if (e.target.closest?.("[data-retry]")) { if (loadedLeagues().length) route(); else location.reload(); } });
// Resposta que não chega em 15 s conta como falha, para a página não ficar em "Carregando" para sempre.
const grab = (url, cache) => fetch(url, { cache, signal: AbortSignal.timeout?.(15000) });
// ao trocar o tema com a página aberta
function swapLogos() {
  document.querySelectorAll('img[src*="/teamlogos/"], image[href*="/teamlogos/"]').forEach((el) => {
    const k = el.tagName === "IMG" ? "src" : "href", u = logoUrl(el.getAttribute(k));
    if (u !== el.getAttribute(k)) el.setAttribute(k, u);
  });
}
// escudo desenhado aqui (equipes da F1, que a ESPN não tem) vem no próprio endereço
const picUrl = (u, w) => (typeof u === "string" && /^(data:image\/svg\+xml,|icons\/)/.test(u) ? esc(u) : safeUrl(smallPic(logoUrl(u), w)));
// w = largura em pixels do arquivo pedido: cerca de 3 vezes a da tela, por causa do iPhone
const img = (src, alt = "", cls = "", w = 96) => (picUrl(src) ? `<img src="${picUrl(src, w)}" alt="${esc(alt)}" class="${cls}" loading="lazy" onerror="imgFail(this)">` : "");
const teamLink = (lg, t, extra = "") =>
  `<a class="team" href="#/time/${lg}/${esc(t.id)}">${img(t.logo)}<span>${esc(t.short || t.name)}</span>${extra}</a>`;
const diffCls = (d) => (String(d).startsWith("+") ? "pos" : String(d).startsWith("-") ? "neg" : "");
const TZ = "America/Sao_Paulo";
const fmtDate = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const num = (v) => (v == null ? "" : Number(v).toLocaleString("pt-BR"));
// número que a ESPN manda como texto: "1,595" vira "1.595" e "3.9" vira "3,9"
const brNum = (s) => String(s ?? "").replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d+/g, (m) => m.replace(/[.,]/g, (c) => (c === "," ? "." : ",")));
const playerHref = (lg, id) => `#/jogador/${lg}/${encodeURIComponent(id)}`;
const headshot = (lg, id, w = 200) => smallPic(`https://a.espncdn.com/i/headshots/${LEAGUES[lg].photos}/players/full/${id}.png`, w);

// Filtro de ligas: bolinha com o logo, colorida = ligada, cinza = desligada. Liga que nunca foi mexida começa ligada.
const lgOn = (filter, lg) => filter[lg] ?? !LEAGUES[lg].off;
const lgFilterHTML = (filter) => `<div class="lg-filter" role="group" aria-label="Ligas">${Object.entries(LEAGUES)
  .map(([lg, l]) => `<button type="button" data-lg="${lg}" aria-pressed="${lgOn(filter, lg)}"><span class="lg-ball"><img src="${esc(l.logo)}" alt=""></span><span>${esc(l.name)}</span></button>`)
  .join("")}</div>`;
// key = nome do filtro em state e no localStorage
function bindLgFilter(key, onChange) {
  app.querySelectorAll(".lg-filter button").forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = "1";
    b.addEventListener("click", () => {
      const on = !lgOn(state[key], b.dataset.lg);
      state[key][b.dataset.lg] = on;
      localStorage.setItem(key, JSON.stringify(state[key]));
      b.setAttribute("aria-pressed", on);
      onChange();
    });
  });
}

async function load(name) {
  const r = await grab(`data/${name}.json`, "no-cache");
  if (!r.ok) throw new Error(`Não consegui carregar ${name}.json`);
  return r.json();
}
// dados de uma liga (data/<liga>.json), baixados uma vez só; quem não é "start" chega por aqui quando faz falta
const leagueLoads = {};
const loadLeague = (lg) => (leagueLoads[lg] = leagueLoads[lg] || load(lg).then((d) => { state[lg] = d; normalize(); }).catch((e) => { delete leagueLoads[lg]; throw e; }));
async function loadPlayers(lg, again = false) {
  if (!state.basePlayers[lg] || again) {
    const ps = await load(`players-${lg}`);
    // a ESPN não manda touchdowns totais nem pontos por jogador: calcula aqui
    ps.forEach((p) => {
      if (p.td == null) {
        const td = (p.rtd || 0) + (p.rectd || 0) + (p.dinttd || 0) + (p.krtd || 0) + (p.prtd || 0);
        if (td) p.td = td;
      }
      if (p.pts == null) {
        const pts = (p.td || 0) * 6 + (p.fgm || 0) * 3 + (p.xpm || 0);
        if (pts) p.pts = pts;
      }
    });
    state.basePlayers[lg] = ps;
    baseAt[lg] = Date.now();
    state.players[lg] = withLiveStats(lg, ps);
  }
  return state.players[lg];
}

const CONF_ABBR = { acc: "ACC", big12: "Big 12", big10: "Big Ten", usa: "C-USA", ind: "IND", midam: "MAC", mwest: "MW", pac12: "Pac-12", sec: "SEC", belte: "Sun Belt", beltw: "Sun Belt", american: "AAC" };
const confAbbr = (c) => CONF_ABBR[String(c.abbr || "").toLowerCase()] || c.abbr || "";
const confLabel = (c) => {
  const a = confAbbr(c);
  return a && !c.name.includes(`(${a})`) ? `${c.name} (${a})` : c.name;
};

// A ESPN entrega os times de cada divisão numa ordem fixa, não pela classificação.
// O seed da ESPN já aplica os critérios de desempate, então ordena por ele; sem seed, pelo aproveitamento.
const pctOf = (t) => {
  const v = parseFloat(t.pct);
  if (!isNaN(v)) return v;
  const [w = 0, l = 0, tie = 0] = String(t.record || "").split("-").map(Number);
  return w + l + tie ? (w + tie / 2) / (w + l + tie) : 0;
};
function sortTeams(teams) {
  return [...teams].sort((a, b) => {
    const sa = parseInt(a.seed, 10) || 0;
    const sb = parseInt(b.seed, 10) || 0;
    if (sa && sb && sa !== sb) return sa - sb;
    return pctOf(b) - pctOf(a);
  });
}
// Conferências do college sempre na ordem de importância: Power 4, independentes, depois o Group of 5
const CONF_ORDER = ["sec", "big10", "big12", "acc", "ind", "american", "mwest", "pac12", "belte", "beltw", "midam", "usa"];
const confRank = (c) => { const i = CONF_ORDER.indexOf(String(c.abbr || "").toLowerCase()); return i < 0 ? 99 : i; };
const sortConfs = (list) => [...list].sort((a, b) => confRank(a) - confRank(b));
function normalize() {
  if (state.cfb) state.cfb.conferences = sortConfs(state.cfb.conferences);
  loadedLeagues().forEach((lg) => state[lg].conferences?.forEach((c) => (c.divisions || [c]).forEach((d) => (d.teams = sortTeams(d.teams)))));
}

function allTeams(lg) {
  const d = state[lg];
  if (!d) return [];
  // com divisões (NFL) ou só com conferências (college)
  const teams = (d.conferences || []).flatMap((c) => (c.divisions ? c.divisions.flatMap((dv) => dv.teams.map((t, i) => ({ ...t, conference: c.abbr, division: dv.name, divRank: i + 1 }))) : c.teams.map((t, i) => ({ ...t, conference: confLabel(c), divRank: i + 1 }))));
  if (!d.others?.length) return teams;
  const ids = new Set(teams.map((t) => t.id)); // copa: quem só jogou as fases preliminares não está em grupo nenhum
  return [...teams, ...d.others.filter((t) => !ids.has(t.id)).map((t) => ({ ...t, conference: "" }))];
}
const teamMap = (lg) => Object.fromEntries(allTeams(lg).map((t) => [t.id, t]));

function findGame(games, a, b) {
  return games.find((g) => {
    const ids = g.teams.map((t) => t.id);
    return ids.includes(a) && ids.includes(b);
  });
}
function winnerId(g) {
  if (!g || !g.completed) return null;
  const w = g.teams.find((t) => t.winner);
  return w ? w.id : null;
}

// Atualiza a página sem recriar tudo: só troca o que mudou (placar, relógio, jogadas).
// Assim nada pisca, as imagens não recarregam e o que você abriu ou fechou continua igual.
const KEEP_ATTR = new Set(["open", "data-loaded", "data-bound"]);
function morphNode(from, to) {
  if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName) { from.replaceWith(to.cloneNode(true)); return; }
  if (from.nodeType === 3 || from.nodeType === 8) { if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue; return; }
  if (from.nodeType !== 1) return;
  if (from.tagName === "IMG" && from.getAttribute("src") === to.getAttribute("src")) return; // foto que falhou continua escondida
  if (from.hasAttribute("data-loaded")) return; // conteúdo carregado depois (ex.: formação): não mexe
  for (const a of [...from.attributes]) if (!KEEP_ATTR.has(a.name) && !to.hasAttribute(a.name)) from.removeAttribute(a.name);
  for (const a of [...to.attributes]) if (!KEEP_ATTR.has(a.name) && from.getAttribute(a.name) !== a.value) from.setAttribute(a.name, a.value);
  if (from.tagName === "INPUT" || from.tagName === "SELECT" || from.tagName === "TEXTAREA") return;
  morphChildren(from, to);
}
function morphChildren(from, to) {
  const a = [...from.childNodes], b = [...to.childNodes];
  b.forEach((n, i) => { if (a[i]) morphNode(a[i], n); else from.appendChild(n.cloneNode(true)); });
  for (let i = b.length; i < a.length; i++) a[i].remove();
}
// desenha a página; se for a mesma página que já está na tela, só atualiza o que mudou
function paint(html) {
  if (app.dataset.view === location.hash && app.firstElementChild) {
    const t = document.createElement("template");
    t.innerHTML = html;
    morphChildren(app, t.content);
    return false;
  }
  app.innerHTML = html;
  app.dataset.view = location.hash;
  return true;
}

// abas das páginas do jogo e do time: [chave, nome, conteúdo]. Sem nome, a aba não aparece (o painel fica, para paint() não trocar um pelo outro)
const tabsHTML = (tabs, cur) => `<div class="gtabs" role="tablist">${tabs.filter((t) => t[1]).map(([k, label]) => `<button type="button" role="tab" data-gt="${k}" aria-selected="${k === cur}">${label}</button>`).join("")}</div>
    ${tabs.map(([k, , html]) => `<section class="gpanel${k === cur ? " on" : ""}" data-gp="${k}">${html || ""}</section>`).join("")}`;
function bindTabs(store) { // store.k guarda a aba aberta
  const bar = app.querySelector(".gtabs");
  if (bar && !bar.dataset.bound) {
    bar.dataset.bound = "1";
    bar.addEventListener("click", (e) => {
      const k = e.target.closest("[data-gt]")?.dataset.gt;
      if (!k) return;
      store.k = k;
      bar.querySelectorAll("[data-gt]").forEach((b) => b.setAttribute("aria-selected", b.dataset.gt === k));
      app.querySelectorAll(".gpanel").forEach((p) => p.classList.toggle("on", p.dataset.gp === k));
      // quem já tinha descido volta para o começo da aba nova
      const stick = parseFloat(getComputedStyle(bar).top) || 0;
      const y = app.querySelector(".gpanel.on").getBoundingClientRect().top - bar.offsetHeight - stick;
      if (y < 0) window.scrollBy(0, y);
      gameBar();
    });
  }
  gameBar();
}
app.addEventListener("click", (e) => {
  const to = e.target.closest("[data-tab-to]");
  if (to) app.querySelector(`[data-gt="${to.dataset.tabTo}"]`)?.click();
});
