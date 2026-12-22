/* Sport Stats: site estático de NFL e college football.
   Base: data/*.json (gerados pela rotina do GitHub). Placar, classificação e rankings
   também podem vir direto da ESPN pelo navegador (botão Atualizar). */
"use strict";

const state = {
  nfl: null, cfb: null, players: {}, basePlayers: {}, rosters: {},
  nflView: "div", cfbConf: null, cfbRank: "cfp", statsLg: "nfl", statsTop: 3, editFavs: false, rosterView: "campo", coachLg: "nfl", coaches: null, closedBoards: [], gamesFilter: JSON.parse(localStorage.getItem("gamesFilter") || "{}"), reportFilter: JSON.parse(localStorage.getItem("reportFilter") || "{}"),
  liveAt: null,
};
const app = document.getElementById("app");
// Ligas do site. Para uma liga nova aparecer nas bolinhas de Jogos e do Report, basta incluir aqui.
// games = jogos da liga que entram na aba Jogos; money = moeda dos salários, se a liga tem contratos no site
const LEAGUES = {
  nfl: { name: "NFL", logo: "https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png", money: "USD", games: () => state.nfl.games || [] },
  cfb: { name: "College", logo: "https://a.espncdn.com/redesign/assets/img/icons/NCAASports_Football.png", games: () => recentCfb() },
};
const LG_NAME = Object.fromEntries(Object.entries(LEAGUES).map(([lg, l]) => [lg, l.name]));
const HEADSHOT = { nfl: "nfl", cfb: "college-football" };

// ------------------------------------------------------------------ utilidades
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? esc(u) : "");
const img = (src, alt = "", cls = "") => (safeUrl(src) ? `<img src="${safeUrl(src)}" alt="${esc(alt)}" class="${cls}" loading="lazy" onerror="this.style.visibility='hidden'">` : "");
const teamLink = (lg, t, extra = "") =>
  `<a class="team" href="#/time/${lg}/${esc(t.id)}">${img(t.logo)}<span>${esc(t.short || t.name)}</span>${extra}</a>`;
const diffCls = (d) => (String(d).startsWith("+") ? "pos" : String(d).startsWith("-") ? "neg" : "");
const TZ = "America/Sao_Paulo";
const fmtDate = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const num = (v) => (v == null ? "" : Number(v).toLocaleString("pt-BR"));
const playerHref = (lg, id) => `#/jogador/${lg}/${encodeURIComponent(id)}`;
const headshot = (lg, id) => `https://a.espncdn.com/i/headshots/${HEADSHOT[lg]}/players/full/${id}.png`;

// Filtro de ligas: bolinha com o logo, colorida = ligada, cinza = desligada. Liga que nunca foi mexida começa ligada.
const lgOn = (filter, lg) => filter[lg] !== false;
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
  const r = await fetch(`data/${name}.json`, { cache: "no-cache" });
  if (!r.ok) throw new Error(`Não consegui carregar ${name}.json`);
  return r.json();
}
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

// ------------------------------------------------------------------ Estatística ao vivo
// O total da temporada da ESPN só muda depois que o jogo acaba, e o arquivo salvo depende da rotina.
// Por isso a página soma ao total salvo o box score de cada jogo que ainda não entrou nele.
const boxCache = {}; // id do jogo -> { at, state, d }
const seasonGame = {}; // `${jogo}-${time}` -> quantos jogos o time terá feito com este (visto ao vivo)
const BOX_KEYS = {
  passing: { "completions/passingAttempts": ["cmp", "att"], passingYards: "pyd", passingTouchdowns: "ptd", interceptions: "int" },
  rushing: { rushingAttempts: "car", rushingYards: "ryd", rushingTouchdowns: "rtd", longRushing: "rlong" },
  receiving: { receptions: "rec", receivingTargets: "tgt", receivingYards: "recyd", receivingTouchdowns: "rectd" },
  fumbles: { fumbles: "fum", fumblesLost: "fl", fumblesRecovered: "fr" },
  defensive: { totalTackles: "tkl", sacks: "sacks", tacklesForLoss: "tfl", passesDefended: "pd" },
  interceptions: { interceptions: "dint", interceptionTouchdowns: "dinttd" },
  kickReturns: { kickReturns: "kr", kickReturnYards: "kryd", kickReturnTouchdowns: "krtd" },
  puntReturns: { puntReturns: "pr", puntReturnYards: "pryd", puntReturnTouchdowns: "prtd" },
  kicking: { "fieldGoalsMade/fieldGoalAttempts": ["fgm", "fga"], longFieldGoalMade: "fglong", "extraPointsMade/extraPointAttempts": ["xpm", "xpa"] },
  punting: { punts: "punts", puntYards: "puntyd", puntsInside20: "pin20" },
};
const LONGEST = new Set(["rlong", "fglong"]); // estes não somam: vale o maior

// números de cada jogador em um jogo: { id: { n, t, v: { ryd, car, ... } } }
function boxLines(d) {
  const out = {};
  for (const team of d.boxscore?.players || []) {
    for (const c of team.statistics || []) {
      const map = BOX_KEYS[c.name];
      if (!map) continue;
      for (const a of c.athletes || []) {
        const id = String(a.athlete?.id || "");
        if (!/^\d+$/.test(id) || !a.stats?.length) continue;
        const line = (out[id] = out[id] || { n: a.athlete.displayName, j: a.athlete.jersey, t: String(team.team.id), v: {} });
        c.keys.forEach((k, i) => {
          if (!map[k]) return;
          const vals = String(a.stats[i]).split("/").map(Number);
          [].concat(map[k]).forEach((alias, x) => { if (vals[x]) line.v[alias] = vals[x]; });
        });
      }
    }
  }
  // o box score não separa os field goals de 50+ jardas: vêm das jogadas de pontuação
  for (const play of d.scoringPlays || []) {
    const m = /^(.+?) (\d+) Yd Field Goal/i.exec(play.text || "");
    const kicker = m && +m[2] >= 50 && Object.values(out).find((l) => l.n === m[1] && l.v.fgm);
    if (kicker) kicker.v.fg50 = (kicker.v.fg50 || 0) + 1;
  }
  return out;
}
// fórmula da NFL também no college: é a que a ESPN manda no total salvo
function passerRating(p) {
  const { att, cmp = 0, pyd = 0, ptd = 0, int = 0 } = p;
  const lim = (x) => Math.min(2.375, Math.max(0, x));
  return ((lim((cmp / att - 0.3) * 5) + lim((pyd / att - 3) * 0.25) + lim((ptd / att) * 20) + lim(2.375 - (int / att) * 25)) / 6) * 100;
}
const round1 = (x) => Math.round(x * 10) / 10;

// jogos dos últimos dias que podem não estar no total salvo (playoffs da NFL não contam: o ranking é da temporada regular)
function statGames(lg) {
  const byId = {};
  [...(lg === "cfb" ? state.cfb?.postGames || [] : []), ...(state[lg]?.games || [])].forEach((g) => (byId[g.id] = g));
  return Object.values(byId).filter((g) => (g.state === "in" || g.completed) && (lg === "cfb" || g.season === 2) && Date.now() - new Date(g.date) < 8 * 864e5);
}
// O total salvo já tem este jogo? Compara os jogos feitos pelos jogadores com a campanha do time.
// Pede 3 jogadores porque quem trocou de time pode ter mais jogos do que o time.
function inSeasonTotal(ps, g) {
  return g.teams.every((t) => {
    const played = String(t.record || "").split("-").reduce((a, x) => a + (+x || 0), 0);
    const key = `${g.id}-${t.id}`;
    if (g.state === "in") seasonGame[key] = played + 1; // a campanha só conta o jogo quando ele acaba
    const nth = seasonGame[key] || played;
    return !nth || ps.filter((p) => p.t === String(t.id) && (p.gp || 0) >= nth).length >= 3;
  });
}
function withLiveStats(lg, base) {
  const add = statGames(lg).filter((g) => boxCache[g.id] && !inSeasonTotal(base, g));
  if (!add.length) return base;
  const byId = new Map(base.map((p) => [String(p.id), p]));
  for (const g of add) {
    for (const [id, line] of Object.entries(boxLines(boxCache[g.id].d))) {
      const old = byId.get(id) || { id, n: line.n, t: line.t, p: "", j: line.j };
      const v = line.v, p = { ...old, gp: (old.gp || 0) + 1, live: g.state === "in" };
      for (const [k, x] of Object.entries(v)) {
        if (k !== "puntyd") p[k] = LONGEST.has(k) ? Math.max(old[k] || 0, x) : round1((old[k] || 0) + x);
      }
      const td = (v.rtd || 0) + (v.rectd || 0) + (v.dinttd || 0) + (v.krtd || 0) + (v.prtd || 0);
      if (td) p.td = (old.td || 0) + td;
      const pts = td * 6 + (v.fgm || 0) * 3 + (v.xpm || 0);
      if (pts) p.pts = (old.pts || 0) + pts;
      if (v.att) p.rtg = round1(passerRating(p));
      if (v.punts) p.pavg = round1(((old.pavg || 0) * (old.punts || 0) + (v.puntyd || 0)) / p.punts);
      byId.set(id, p);
    }
  }
  return [...byId.values()];
}
// baixa os box scores que faltam e refaz os totais; só trabalha depois que alguma página pediu os jogadores
const baseAt = {};
async function refreshLiveStats(lg) {
  if (!state.basePlayers[lg]) return;
  let missing = statGames(lg).filter((g) => !inSeasonTotal(state.basePlayers[lg], g));
  if (missing.some((g) => g.completed) && Date.now() - baseAt[lg] > 10 * 60e3) {
    await loadPlayers(lg, true).catch(() => {}); // a rotina pode já ter salvo o total novo
    missing = missing.filter((g) => !inSeasonTotal(state.basePlayers[lg], g));
  }
  // num sábado de college são dezenas de jogos: quanto mais jogos, mais espaçado
  const wait = Math.max(50e3, missing.length * 8e3);
  const due = missing.filter((g) => {
    const c = boxCache[g.id];
    return !c || (c.state !== "post" && Date.now() - c.at > wait);
  });
  const slug = lg === "cfb" ? "college-football" : "nfl";
  for (let i = 0; i < due.length; i += 6) {
    await Promise.all(due.slice(i, i + 6).map(async (g) => {
      try {
        const d = await espn(`${ESPN_SITE}/${slug}/summary?event=${encodeURIComponent(g.id)}`);
        boxCache[g.id] = { at: Date.now(), state: d.header?.competitions?.[0]?.status?.type?.state, d: { boxscore: { players: d.boxscore?.players }, scoringPlays: d.scoringPlays } };
      } catch (e) { /* tenta de novo na próxima */ }
    }));
  }
  state.players[lg] = withLiveStats(lg, state.basePlayers[lg]);
}
// atualiza os totais e, se a tela de estatísticas estiver aberta, só os números que mudaram
async function updateLiveStats() {
  const lg = state.statsLg;
  await refreshLiveStats(lg);
  if (state.statsLg === lg && document.getElementById("boards")?.dataset.lg === lg) drawBoards(lg);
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
  state.cfb.conferences = sortConfs(state.cfb.conferences);
  state.nfl.conferences.forEach((c) => c.divisions.forEach((d) => (d.teams = sortTeams(d.teams))));
  state.cfb.conferences.forEach((c) => (c.teams = sortTeams(c.teams)));
}

function allTeams(lg) {
  const d = state[lg];
  if (!d) return [];
  if (lg === "nfl") return d.conferences.flatMap((c) => c.divisions.flatMap((dv) => dv.teams.map((t, i) => ({ ...t, conference: c.abbr, division: dv.name, divRank: i + 1 }))));
  return d.conferences.flatMap((c) => c.teams.map((t, i) => ({ ...t, conference: confLabel(c), divRank: i + 1 })));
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

// ------------------------------------------------------------------ favoritos e tema
const favs = {
  list() {
    try { return JSON.parse(localStorage.getItem("favs") || "[]"); } catch { return []; }
  },
  has(lg, id) { return this.list().includes(`${lg}:${id}`); },
  toggle(lg, id) {
    const key = `${lg}:${id}`;
    const l = this.list();
    const i = l.indexOf(key);
    if (i >= 0) l.splice(i, 1); else l.push(key);
    localStorage.setItem("favs", JSON.stringify(l));
    if (i >= 0) notices.clear(key);
  },
};

// ------------------------------------------------------------------ preferências (salvas no aparelho, como os favoritos)
// Página em que o site abre: qualquer aba do menu de cima. Aba nova no menu já entra na lista.
const HOME_PAGES = [...document.querySelectorAll(".tabs a")].map((a) => ({ href: a.getAttribute("href"), name: a.textContent.trim() }));
const prefs = {
  get home() { const h = localStorage.getItem("home"); return HOME_PAGES.some((p) => p.href === h) ? h : "#/jogos"; },
  get theme() { return localStorage.getItem("theme") || "auto"; }, // auto = segue o aparelho
  get units() { return localStorage.getItem("units") || "us"; },
};
// Moeda por liga ("cur-nfl"): vale para toda liga do LEAGUES com "money" (a moeda em que ela paga), que é também o padrão.
for (const [lg, l] of Object.entries(LEAGUES)) {
  if (l.money) Object.defineProperty(prefs, `cur-${lg}`, { get() { const c = localStorage.getItem(`cur-${lg}`); return CURRENCIES[c] ? c : l.money; } });
}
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
    ${seg("theme", "Tema", [["auto", "Automático"], ["light", "Claro"], ["dark", "Escuro"]])}
    ${seg("units", "Altura e peso", [["us", "Pés e libras"], ["metric", "Metros e quilos"]])}
    ${Object.entries(LEAGUES).filter(([, l]) => l.money).map(([lg, l]) => seg(`cur-${lg}`, `Moeda · ${l.name}`, Object.entries(CURRENCIES).map(([k, [, name]]) => [k, name]))).join("")}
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

// ------------------------------------------------------------------ jogadores: linhas de estatística e destaques
function statLine(p) {
  if (!p) return "";
  const parts = [];
  if (p.att) parts.push(`${p.cmp || 0}/${p.att}, ${num(p.pyd)} jds, ${p.ptd || 0} TD, ${p.int || 0} INT`);
  if (p.car && (p.ryd || 0) >= 50) parts.push(`${p.car} corridas, ${num(p.ryd)} jds, ${p.rtd || 0} TD`);
  if (p.rec) parts.push(`${p.rec} rec, ${num(p.recyd)} jds, ${p.rectd || 0} TD`);
  const d = [];
  if (p.tkl) d.push(`${p.tkl} tackles`);
  if (p.sacks) d.push(`${p.sacks} ${p.sacks === 1 ? "sack" : "sacks"}`);
  if (p.tfl && !p.att) d.push(`${p.tfl} TFL`);
  if (p.dint) d.push(`${p.dint} INT`);
  if (p.pd) d.push(`${p.pd} PD`);
  if (p.ff) d.push(`${p.ff} FF`);
  if (d.length && !p.att && !p.rec) parts.push(d.join(", "));
  if (p.fga) parts.push(`FG ${p.fgm || 0}/${p.fga}${p.fglong ? `, mais longo ${p.fglong}` : ""}${p.xpa ? `, XP ${p.xpm || 0}/${p.xpa}` : ""}`);
  if (p.punts) parts.push(`${p.punts} punts, média ${p.pavg}${p.pin20 ? `, ${p.pin20} dentro da 20` : ""}`);
  if ((p.kr || p.pr) && !p.att) {
    const r = [];
    if (p.kr) r.push(`${p.kr} kick returns, ${num(p.kryd)} jds${p.krtd ? `, ${p.krtd} TD` : ""}`);
    if (p.pr) r.push(`${p.pr} punt returns, ${num(p.pryd)} jds${p.prtd ? `, ${p.prtd} TD` : ""}`);
    if (!parts.length || p.krtd || p.prtd) parts.push(r.join(" · "));
  }
  return parts.join(" · ");
}

const offScore = (p) => (p.pyd || 0) * 0.04 + (p.ptd || 0) * 4 - (p.int || 0) * 2 + (p.ryd || 0) * 0.1 + (p.rtd || 0) * 6 + (p.recyd || 0) * 0.1 + (p.rectd || 0) * 6 + (p.rec || 0) * 0.5 - (p.fl || 0) * 2;
const defScore = (p) => (p.tkl || 0) + (p.sacks || 0) * 4 + (p.tfl || 0) * 1.5 + (p.dint || 0) * 5 + (p.pd || 0) * 1.5 + (p.ff || 0) * 4 + (p.dinttd || 0) * 6;
const isDefPos = (pos) => /^(DE|DT|NT|DL|LB|ILB|OLB|MLB|CB|S|FS|SS|DB|EDGE)$/.test(pos || "");

function teamHighlights(players, teamId) {
  const roster = players.filter((p) => p.t === teamId);
  const offense = roster.filter((p) => !isDefPos(p.p) && offScore(p) > 0).sort((a, b) => offScore(b) - offScore(a)).slice(0, 3);
  const defense = roster.filter((p) => isDefPos(p.p) || defScore(p) > 20).filter((p) => !offense.includes(p)).sort((a, b) => defScore(b) - defScore(a)).slice(0, 3);
  // special teams: só aparece se alguém realmente se destaca
  let special = null;
  const returners = roster.filter((p) => (p.krtd || 0) + (p.prtd || 0) > 0).sort((a, b) => (b.krtd || 0) + (b.prtd || 0) - ((a.krtd || 0) + (a.prtd || 0)));
  const kickers = roster.filter((p) => (p.fga || 0) >= 10 && p.fgm / p.fga >= 0.85).sort((a, b) => b.fgm / b.fga - a.fgm / a.fga || b.fgm - a.fgm);
  const punters = roster.filter((p) => (p.punts || 0) >= 20 && (p.pavg || 0) >= 48);
  if (returners.length) special = { ...returners[0], why: "Retornador com touchdown" };
  else if (kickers.length) special = { ...kickers[0], why: `Kicker com ${Math.round((kickers[0].fgm / kickers[0].fga) * 100)}% nos field goals` };
  else if (punters.length) special = { ...punters[0], why: "Punter com média alta" };
  return { offense, defense, special };
}

function playerCard(lg, p, label) {
  if (!p) return "";
  return `<div class="card"><div class="player">
    <img class="shot" src="${headshot(lg, esc(p.id))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
    <div><div class="cat">${esc(label)}</div>
    <div class="name"><a href="${playerHref(lg, p.id)}">${esc(p.n)}</a> <span class="muted small">${esc(p.p || "")}</span></div>
    <div class="line">${esc(statLine(p))}</div></div></div></div>`;
}

// ------------------------------------------------------------------ classificação
function standingsTable(lg, teams, { showSeed = false, conf = false } = {}) {
  const rows = teams
    .map((t) => {
      const clinch = t.clincher ? `<span class="badge ${esc(t.clincher)}">${esc(t.clincher)}</span>` : "";
      const fav = favs.has(lg, t.id) ? ' <span title="Favorito">★</span>' : "";
      return `<tr>
        <td>${showSeed ? `<span class="seed">${t.seed && +t.seed <= 7 ? esc(t.seed) : ""}</span>` : ""}${teamLink(lg, t, clinch + fav)}</td>
        <td>${esc(t.record)}</td>
        ${lg === "nfl" ? `<td class="hide-sm">${esc(t.pct)}</td>` : ""}
        ${conf ? `<td>${esc(t.conf)}</td>` : `<td class="hide-sm">${esc(t.div)}</td>`}
        <td class="hide-sm">${esc(t.home)}</td>
        <td class="hide-sm">${esc(t.away)}</td>
        <td class="hide-sm">${esc(t.pf)}</td>
        <td class="hide-sm">${esc(t.pa)}</td>
        <td class="${diffCls(t.diff)}">${esc(t.diff)}</td>
        <td>${esc(t.streak)}</td>
      </tr>`;
    })
    .join("");
  return `<div class="scroll"><table>
    <thead><tr><th>Time</th><th>V-D</th>${lg === "nfl" ? '<th class="hide-sm">%</th>' : ""}<th${conf ? "" : ' class="hide-sm"'}>${conf ? "Conf." : "Div."}</th><th class="hide-sm">Casa</th><th class="hide-sm">Fora</th><th class="hide-sm">PF</th><th class="hide-sm">PC</th><th>Saldo</th><th>Seq.</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

// título da área da liga, com a estrela e os avisos dela
const leagueHead = (lg, title) => `<div class="lg-head"><h1>${esc(title)}</h1>${followHTML(lg)}</div>${panelHTML(lg)}`;
function renderNFL() {
  const d = state.nfl;
  const seg = `<div class="seg">
    <button data-v="div" class="${state.nflView === "div" ? "on" : ""}">Por divisão</button>
    <button data-v="conf" class="${state.nflView === "conf" ? "on" : ""}">Por conferência</button></div>`;
  let body = "";
  if (state.nflView === "div") {
    body = d.conferences
      .map((c) => `<h2>${esc(c.name)}</h2><div class="grid two">${c.divisions.map((dv) => `<div class="card"><h3>${esc(dv.name)}</h3>${standingsTable("nfl", dv.teams)}</div>`).join("")}</div>`)
      .join("");
  } else {
    body = `<div class="grid two">${d.conferences
      .map((c) => {
        const teams = c.divisions.flatMap((dv) => dv.teams);
        teams.sort((a, b) => (+a.seed || 99) - (+b.seed || 99));
        return `<div class="card"><h3>${esc(c.abbr)}</h3>${standingsTable("nfl", teams, { showSeed: true })}</div>`;
      })
      .join("")}</div>`;
  }
  app.innerHTML = `${leagueHead("nfl", `NFL ${d.season}`)}${nflTabs("tabela")}${seg}${body}
    <p class="legend">z: 1º da conferência · y: campeão da divisão · x: vaga nos playoffs · e: eliminado</p>`;
  app.querySelectorAll(".seg button[data-v]").forEach((b) => b.addEventListener("click", () => { state.nflView = b.dataset.v; renderNFL(); }));
  paintNotices();
}

// ------------------------------------------------------------------ chaveamento
function advance(a, b, games) {
  if (!a?.team || !b?.team) return null;
  const w = winnerId(findGame(games, a.team.id, b.team.id));
  if (!w) return null;
  return a.team.id === w ? a : b;
}

function renderNFLPlayoffs() {
  const d = state.nfl;
  const games = d.playoffGames || [];
  const started = games.some((g) => g.completed);
  const confs = d.conferences.map((c) => {
    const s = {};
    c.seeds.forEach((t) => (s[+t.seed] = { team: t, seed: +t.seed }));
    const wc = [[2, 7], [3, 6], [4, 5]].map(([x, y]) => [s[x], s[y]]);
    const wcWinners = wc.map(([x, y]) => advance(x, y, games));
    let div = [[s[1], { fallback: "Pior seed restante" }], [{ fallback: "Vencedor WC" }, { fallback: "Vencedor WC" }]];
    if (wcWinners.every(Boolean)) {
      const r = [...wcWinners].sort((p, q) => p.seed - q.seed);
      div = [[s[1], r[2]], [r[0], r[1]]];
    }
    const divWinners = div.map(([x, y]) => advance(x, y, games));
    const confGame = [divWinners[0] || { fallback: "Vencedor" }, divWinners[1] || { fallback: "Vencedor" }];
    const champ = advance(confGame[0], confGame[1], games);
    return { c, s, wc, div, confGame, champ };
  });
  // árvore de cada conferência: Wild Card → Divisional → final de conferência
  const tree = (x) => {
    const wcNodes = x.wc.map(([a, b]) => ({ match: brMatch("nfl", a, b, games) }));
    const nodeOf = (t) => (t?.team ? (t.seed === 1 ? { bye: t } : wcNodes.find((_, i) => x.wc[i].some((w) => w?.team?.id === t.team.id))) : null);
    const decided = x.div.every(([a, b]) => a?.team && b?.team);
    const loose = [wcNodes[2], wcNodes[1], wcNodes[0]].map((n) => ({ ...n, loose: true }));
    const divNodes = x.div.map(([a, b], i) => ({
      match: brMatch("nfl", a, b, games),
      kids: decided ? [nodeOf(a), nodeOf(b)] : i === 0 ? [{ bye: x.s[1] }, loose[0]] : [loose[1], loose[2]],
    }));
    return { match: brMatch("nfl", x.confGame[0], x.confGame[1], games), kids: divNodes };
  };
  const bracket = bracketHTML({
    key: `nfl-${d.season}`,
    left: tree(confs[0]),
    right: tree(confs[1]),
    final: { match: brMatch("nfl", confs[0].champ || { fallback: `Campeão ${confs[0].c.abbr}` }, confs[1].champ || { fallback: `Campeão ${confs[1].c.abbr}` }, games) },
    heads: ["Wild Card", "Divisional", "Final"],
    leftTitle: confs[0].c.abbr,
    rightTitle: confs[1].c.abbr,
    finalTitle: "Super Bowl",
  });
  app.innerHTML = `<h1>Playoffs da NFL ${esc(d.season)}</h1>
    ${nflTabs("playoffs")}
    ${started ? "" : '<p class="lede">Se a temporada acabasse hoje.</p>'}
    ${started ? "" : nflPictureHTML()}
    <h2>Chaveamento</h2>
    ${bracket}
    ${nflOddsHTML()}`;
  bindBrackets(app);
}

// ------------------------------------------------------------------ College
function rankList(r) {
  if (!r) return '<p class="muted">Ranking indisponível.</p>';
  return `<ol class="rank-list">${r.teams
    .map((t) => {
      let move = "";
      if (t.previous && t.previous !== t.rank && t.previous < 99) {
        const delta = t.previous - t.rank;
        move = `<span class="move ${delta > 0 ? "pos" : "neg"}">${delta > 0 ? "▲" : "▼"}${Math.abs(delta)}</span>`;
      }
      return `<li><span class="rank-num">${esc(t.rank)}</span>${teamLink("cfb", t)}<span class="muted small">${esc(t.record || "")}</span>${move}</li>`;
    })
    .join("")}</ol>`;
}

// ---------- Como funciona o college (aba College → Como funciona) ----------
// Regras conferidas em 21/12/2026 (CFP 2026-27, NCAA.com, collegefootballplayoff.com). Revisar todo ano: a partir de 2027-28 o CFP passa a ter 24 times.
function cfbGuideHTML() {
  const d = state.cfb;
  const nFBS = d.conferences.reduce((s, c) => s + c.teams.length, 0);
  const confRows = d.conferences.map((c) => {
    const tier = confRank(c) < 4 ? "Power 4" : String(c.abbr).toLowerCase() === "ind" ? "Independentes" : "Group of 6";
    return `<tr><td>${esc(confLabel(c))}</td><td>${tier}</td><td class="num">${c.teams.length}</td></tr>`;
  }).join("");
  const sec = (t, body, open = false) => `<details class="card guide" ${open ? "open" : ""}><summary><h3>${t}</h3></summary>${body}</details>`;
  return `
  <p class="lede">O college não tem uma liga única como a NFL. São centenas de universidades, separadas em níveis e agrupadas em conferências. Abaixo, do básico ao detalhe.</p>
  ${sec("1. Os níveis: FBS, FCS e o resto", `
    <p>A NCAA separa as universidades em divisões pelo tamanho do programa (bolsas, estádio, orçamento). Não existe promoção nem rebaixamento: a escola escolhe o nível e precisa cumprir as exigências dele.</p>
    <ul class="plain">
      <li><b>Division I FBS</b> (Football Bowl Subdivision): o nível mais alto, ${nFBS} times nesta temporada. É o que este site acompanha. Disputa o College Football Playoff (CFP) e os bowls.</li>
      <li><b>Division I FCS</b> (Football Championship Subdivision): cerca de 130 times, um degrau abaixo. Tem o próprio playoff de 24 times e a final em janeiro, em Nashville.</li>
      <li><b>Division II</b> e <b>Division III</b>: programas menores, cada um com o seu playoff. A D-III não dá bolsa esportiva.</li>
      <li>Fora da NCAA ainda existe a <b>NAIA</b>, com escolas pequenas.</li>
    </ul>
    <p>Times da FBS às vezes enfrentam times da FCS no começo da temporada (normalmente a FBS paga para o time menor ir jogar no estádio dela). Esses jogos contam no recorde, mas pesam pouco para o ranking.</p>`, true)}
  ${sec("2. E a Ivy League?", `
    <p>A <b>Ivy League</b> (Harvard, Yale, Princeton, Penn, Columbia, Cornell, Brown e Dartmouth) não é uma divisão, e sim uma <b>conferência da FCS</b>. É famosa pela história (o futebol americano universitário nasceu nesse meio no século 19) e pelo nível acadêmico, mas hoje o futebol dela é de segundo nível.</p>
    <p>As universidades da Ivy não dão bolsa esportiva. Durante décadas também se recusaram a jogar o playoff da FCS, e o campeão parava no fim da temporada regular. Desde 2025 o campeão da Ivy entra no playoff da FCS: em 2026 foi Harvard, que ganhou na 1ª rodada e caiu na 2ª.</p>`)}
  ${sec("3. Conferências: Power 4, Group of 6 e independentes", `
    <p>Dentro da FBS, os times se juntam em <b>conferências</b>, que funcionam como as divisões da NFL, só que bem maiores. Cada time joga uns 8 ou 9 jogos contra rivais da própria conferência e uns 3 ou 4 fora dela (os <i>non-conference games</i>).</p>
    <ul class="plain">
      <li><b>Power 4</b> (SEC, Big Ten, Big 12 e ACC): as conferências mais ricas e fortes. Quase todos os candidatos ao título saem daqui.</li>
      <li><b>Group of 6</b> (American, Mountain West, Pac-12, Sun Belt, MAC e Conference USA): as demais. Às vezes chamadas de "mid-majors". A Pac-12 era Power, mas perdeu quase todos os times em 2024 e foi remontada com escolas menores.</li>
      <li><b>Independentes</b>: times sem conferência no futebol. O mais importante é <b>Notre Dame</b>, que tem regra especial no playoff.</li>
    </ul>
    <div class="scroll"><table class="tbl guide-tbl"><thead><tr><th>Conferência</th><th>Grupo</th><th class="num">Times</th></tr></thead><tbody>${confRows}</tbody></table></div>`)}
  ${sec("4. Como funciona a classificação", `
    <p>A classificação de cada conferência é feita pelo <b>recorde dentro da conferência</b>, e não pelo recorde geral. Um time 10-2 que perdeu 2 jogos da conferência pode ficar atrás de um 9-3 que só perdeu fora dela.</p>
    <p>No começo de dezembro tem o <b>jogo do título da conferência</b> (<i>conference championship game</i>). Na maioria das conferências ele junta os 2 melhores da tabela. A Sun Belt ainda é dividida em Leste e Oeste, e a final é entre os campeões de cada lado. Cada conferência tem os próprios critérios de desempate (confronto direto, recorde contra adversários em comum, ranking, etc.).</p>
    <p>Como não dá para todo mundo jogar contra todo mundo, o college depende muito de <b>rankings</b> feitos por pessoas:</p>
    <ul class="plain">
      <li><b>AP Top 25</b>: votação de jornalistas, toda semana desde o começo da temporada.</li>
      <li><b>Coaches Poll</b>: votação de técnicos.</li>
      <li><b>Ranking do CFP</b>: feito por um comitê de seleção, sai às terças a partir do começo de novembro. <b>É o único que vale para o playoff.</b> O comitê olha recorde, força dos adversários (SOS), confrontos diretos, resultados contra adversários em comum e se o time é campeão da conferência.</li>
    </ul>`)}
  ${sec("5. O playoff (CFP) e o campeão nacional", `
    <p>O campeão nacional da FBS é quem vence o <b>College Football Playoff</b>. Em 2026-27 são <b>12 times</b>:</p>
    <ul class="plain">
      <li>Vagas automáticas: os <b>campeões da SEC, Big Ten, Big 12 e ACC</b>, mais o <b>melhor time do Group of 6</b> no ranking (não precisa ser campeão da própria conferência).</li>
      <li><b>Notre Dame</b> entra direto se terminar entre os 12 primeiros do ranking.</li>
      <li>As outras vagas (7, ou 6 se Notre Dame entrar) vão para os mais bem colocados no ranking final, de qualquer conferência. Um time que perdeu a final da conferência ainda pode entrar.</li>
      <li>Os seeds seguem o ranking final do comitê. Os <b>seeds 1 a 4 folgam</b> na 1ª rodada, sejam campeões de conferência ou não. Um classificado automático que estiver fora do top 12 entra como seed mais baixo. A chave não é rearrumada depois.</li>
    </ul>
    <div class="scroll"><table class="tbl guide-tbl"><thead><tr><th>Fase</th><th>Como é</th><th>Quando</th></tr></thead><tbody>
      <tr><td>Selection Day</td><td>Sai o ranking final e a chave</td><td>domingo depois das finais de conferência (6/12/2026)</td></tr>
      <tr><td>1ª rodada</td><td>5×12, 6×11, 7×10, 8×9 no estádio do seed mais alto</td><td>18 e 19/12/2026</td></tr>
      <tr><td>Quartas</td><td>Fiesta, Cotton, Peach e Rose Bowl; os seeds 1-4 entram aqui</td><td>30/12/2026 e 1/1/2027</td></tr>
      <tr><td>Semifinais</td><td>Orange Bowl e Sugar Bowl</td><td>14 e 15/1/2027</td></tr>
      <tr><td>Final</td><td>CFP National Championship, Allegiant Stadium (Las Vegas)</td><td>25/1/2027</td></tr>
    </tbody></table></div>
    <p>Os 6 bowls mais tradicionais (Rose, Sugar, Orange, Cotton, Fiesta e Peach) fazem rodízio entre quartas e semifinais a cada ano. A partir de 2027-28 o playoff passa a ter <b>24 times</b>, com os 8 primeiros folgando na 1ª rodada.</p>
    <p><a href="#/cfb/playoffs">Ver a chave e as chances de cada time no Playoff College ›</a></p>`)}
  ${sec("6. Os bowls", `
    <p>Os <b>bowls</b> são jogos avulsos de fim de temporada, entre meados de dezembro e o começo de janeiro. São mais de 40 por ano, com nome de patrocinador e cidade-sede fixa. Fora os que fazem parte do playoff, <b>eles não valem título</b>: são uma recompensa pela temporada, uma viagem para os jogadores e dinheiro extra para as escolas.</p>
    <ul class="plain">
      <li>Para jogar um bowl o time precisa, em regra, de <b>6 vitórias</b> (campanha 6-6 ou melhor). Se faltar time, entram alguns 5-7 com melhor desempenho acadêmico.</li>
      <li>Cada bowl tem acordo com conferências (<i>tie-ins</i>): por exemplo, um bowl pega o 3º colocado da SEC contra o 4º da Big Ten. Por isso os confrontos costumam misturar conferências.</li>
      <li>Muitos jogadores que vão para o draft da NFL não jogam o bowl (os <i>opt-outs</i>), e o transfer portal abre nessa época. Então o time que entra em campo às vezes é bem diferente do da temporada.</li>
    </ul>
    <p><a href="#/cfb/bowls">Ver todos os bowls desta temporada ›</a></p>`)}
  ${sec("7. Calendário da temporada", `
    <ul class="plain">
      <li><b>Fim de agosto a fim de novembro</b>: 12 jogos da temporada regular. A última semana é a "rivalry week", com os clássicos (Ohio State × Michigan, Alabama × Auburn, etc.).</li>
      <li><b>Primeiro fim de semana de dezembro</b>: finais de conferência. No dia seguinte, Selection Day.</li>
      <li><b>Meados de dezembro</b>: Army × Navy, sempre sozinho no calendário, e o começo dos bowls e do playoff.</li>
      <li><b>Janeiro</b>: semifinais e final do CFP.</li>
      <li><b>Abril</b>: draft da NFL, para onde vão os melhores jogadores.</li>
    </ul>`)}`;
}

function renderCFB(sub) {
  const d = state.cfb;
  const tabs = `<div class="seg"><a class="segl ${sub === "bowls" || sub === "como-funciona" ? "" : "on"}" href="#/cfb">Rankings e conferências</a><a class="segl ${sub === "bowls" ? "on" : ""}" href="#/cfb/bowls">Bowls</a><a class="segl" href="#/transferencias/cfb">Portal</a><a class="segl ${sub === "como-funciona" ? "on" : ""}" href="#/cfb/como-funciona">Como funciona</a></div>`;
  if (sub === "como-funciona") {
    app.innerHTML = `${leagueHead("cfb", `College Football ${d.season}`)}${tabs}${cfbGuideHTML()}`;
    paintNotices();
    return;
  }
  if (sub === "bowls") {
    app.innerHTML = `${leagueHead("cfb", `College Football ${d.season}`)}${tabs}<div class="card">${bowlList()}</div>`;
    paintNotices();
    return;
  }
  if (!state.cfbConf) {
    const preferred = d.conferences.find((c) => /Southeastern/.test(c.name));
    state.cfbConf = (preferred || d.conferences[0]).name;
  }
  const conf = d.conferences.find((c) => c.name === state.cfbConf) || d.conferences[0];
  const rk = d.rankings[state.cfbRank] || d.rankings.cfp || d.rankings.ap;
  const ranks = {};
  (d.rankings.cfp || d.rankings.ap || { teams: [] }).teams.forEach((t) => (ranks[t.id] = t.rank));
  const confTeams = conf.teams.map((t) => ({ ...t, short: ranks[t.id] ? `${ranks[t.id]} ${t.short}` : t.short }));
  app.innerHTML = `${leagueHead("cfb", `College Football ${d.season}`)}
    ${tabs}
    <div class="grid side">
      <div class="card">
        <div class="seg">
          <button data-r="cfp" class="${state.cfbRank === "cfp" ? "on" : ""}">CFP</button>
          <button data-r="ap" class="${state.cfbRank === "ap" ? "on" : ""}">AP</button>
          <button data-r="usa" class="${state.cfbRank === "usa" ? "on" : ""}">Coaches</button>
        </div>
        <p class="muted small">${esc(rk?.headline || "")}</p>
        ${rankList(rk)}
      </div>
      <div class="card">
        <select id="conf-sel" aria-label="Conferência">${d.conferences.map((c) => `<option value="${esc(c.name)}" ${c.name === conf.name ? "selected" : ""}>${esc(confLabel(c))}</option>`).join("")}</select> ${followHTML(confKey(conf))}
        ${panelHTML(confKey(conf))}
        <div style="margin-top:10px">${standingsTable("cfb", confTeams, { conf: true })}</div>
      </div>
    </div>`;
  app.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => { state.cfbRank = b.dataset.r; renderCFB(); }));
  document.getElementById("conf-sel").addEventListener("change", (e) => { state.cfbConf = e.target.value; renderCFB(); });
  paintNotices();
}

function renderCFBPlayoffs() {
  const d = state.cfb;
  const games = d.cfpGames || [];
  const seeds = {};
  (d.rankings.tournament?.teams || []).forEach((t) => (seeds[t.rank] = { team: t, seed: t.rank }));
  if (!Object.keys(seeds).length) {
    app.innerHTML = `<h1>College Football Playoff</h1><p class="lede">Os seeds do playoff ainda não foram definidos.</p>`;
    return;
  }
  const first = [[5, 12], [6, 11], [7, 10], [8, 9]].map(([x, y]) => [seeds[x], seeds[y]]);
  const w = first.map(([a, b]) => advance(a, b, games) || { fallback: `Venc. ${a.seed}x${b.seed}` });
  const qf = [[seeds[1], w[3]], [seeds[4], w[0]], [seeds[2], w[2]], [seeds[3], w[1]]];
  const qfw = qf.map(([a, b], i) => advance(a, b, games) || { fallback: `Venc. QF ${i + 1}` });
  const sf = [[qfw[0], qfw[1]], [qfw[2], qfw[3]]];
  const sfw = sf.map(([a, b]) => advance(a, b, games) || { fallback: "Vencedor semifinal" });
  // o bowl de cada jogo já é conhecido antes dos times: aparece mesmo com adversário a definir
  const qfCap = (a) => brBowl(games.find((g) => /Quarterfinal/.test(g.note || "") && g.teams.some((t) => t.id === a?.team?.id))?.note) || "Quartas";
  const firstNodes = first.map(([a, b]) => ({ match: brMatch("cfb", a, b, games, "Primeira rodada") }));
  // quartas: seed 1 x venc. 8/9, seed 4 x venc. 5/12, seed 2 x venc. 7/10, seed 3 x venc. 6/11
  const feeds = [3, 0, 2, 1];
  const qfNodes = qf.map(([a, b], i) => ({ match: brMatch("cfb", a, b, games, qfCap(a)), kids: [{ bye: a }, firstNodes[feeds[i]]] }));
  const sfNodes = sf.map(([a, b], i) => ({ match: brMatch("cfb", a, b, games, "Semifinal"), kids: [qfNodes[i * 2], qfNodes[i * 2 + 1]] }));
  const bracket = bracketHTML({
    key: `cfb-${d.season}`,
    left: sfNodes[0],
    right: sfNodes[1],
    final: { match: brMatch("cfb", sfw[0], sfw[1], games) },
    heads: ["1ª rodada", "Quartas", "Semifinal"],
    finalTitle: "Final nacional",
  });
  app.innerHTML = `<h1>College Football Playoff ${esc(d.season)}</h1>
    ${bracket}
    ${cfbOddsHTML(seeds, games)}`;
  bindBrackets(app);
}

// ------------------------------------------------------------------ Jogos
// Jogos da véspera e do dia de Natal (horário de Brasília): gorro no canto e pisca-pisca no alto do card
const isXmas = (g) => { const d = new Date(g.date).toLocaleDateString("en-CA", { timeZone: TZ }).slice(5); return d === "12-24" || d === "12-25"; };
const XMAS_BULBS = ["#e0483e", "#f2b632", "#3f9d57", "#3d7fd1"];
const xmasDeco = (g) => (isXmas(g) ? `<span class="xmas-lights" aria-hidden="true">${Array.from({ length: 9 }, (_, i) => `<i style="--c:${XMAS_BULBS[i % 4]};--i:${i % 4}"></i>`).join("")}</span>
    <svg class="xmas-hat" viewBox="0 0 48 40" aria-hidden="true"><path d="M7 30C9 14 20 4 32 6c7 1 10 6 11 13l-5 1c-1-3-3-5-5-5 4 5 6 10 6 15z" fill="#c8281f"/><path d="M13 30c2-9 8-16 16-19" fill="none" stroke="#e8655c" stroke-width="2" stroke-linecap="round"/><rect x="3" y="28" width="40" height="9" rx="4.5" fill="#fff" stroke="#d5cfc4"/><circle cx="41" cy="21" r="5" fill="#fff" stroke="#d5cfc4"/></svg>` : "");
// "Vale ver": jogo encerrado que foi equilibrado ou teve virada, pelos pontos de cada quarto
function worthWatching(g) {
  if (!g.completed || g.teams.length !== 2 || g.teams.some((t) => !t.ls?.length)) return false;
  const [a, b] = g.teams, sa = +a.score, sb = +b.score;
  if (sa + sb < 30) return false;
  const margin = Math.abs(sa - sb);
  if (a.ls.length > 4 || margin <= 3) return true;
  const [w, l] = sa > sb ? [a, b] : [b, a];
  let diff = 0, worst = 0, before4 = 0;
  w.ls.slice(0, 4).forEach((v, i) => { if (i === 3) before4 = diff; diff += v - (l.ls[i] || 0); worst = Math.min(worst, diff); });
  return worst <= -10 || (before4 < 0 && margin <= 8);
}
const worthTag = (g) => (worthWatching(g) ? '<span class="worth">Vale ver</span>' : "");
function gameCard(lg, g) {
  const away = g.teams.find((t) => t.homeAway === "away") || g.teams[1];
  const home = g.teams.find((t) => t.homeAway === "home") || g.teams[0];
  const showScore = g.state !== "pre";
  const isFav = g.teams.some((t) => favs.has(lg, t.id));
  const row = (t) => {
    const cls = g.completed ? (t.winner ? "win" : "lose") : "";
    const ok = t.id && t.id !== "undefined";
    const name = `${img(t.logo)}<span>${esc(t.name || t.abbr || "A definir")}${favs.has(lg, t.id) ? " ★" : ""}</span>`;
    // só o escudo e o nome levam ao time; o resto do card abre a página do jogo
    return `<div class="slot ${ok ? cls : "tbd"}">${ok ? `<a class="slot-team" href="#/time/${lg}/${esc(t.id)}">${name}</a>` : name}<span class="score">${showScore ? esc(t.score) : ""}</span></div>`;
  };
  const live = g.state === "in" ? '<span class="live">AO VIVO</span> ' : "";
  const when = g.state === "pre" ? new Date(g.date).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : g.status;
  const tag = `<span class="lg-tag ${lg}">${LG_NAME[lg]}</span>`;
  const note = g.note
    ? lg === "cfb" ? `<a href="#/bowl/${esc(g.id)}" title="Ver detalhes">${esc(g.note)} ›</a>` : esc(g.note)
    : "";
  const canOpen = g.teams.every((t) => t.id && t.id !== "undefined");
  return `<div class="match${isFav ? " fav" : ""}${isXmas(g) ? " xmas" : ""}${g.state === "in" ? " is-live" : ""}${canOpen ? " clickable" : ""}" ${canOpen ? `data-href="${gameHref(lg, g.id)}" title="${g.state === "in" ? "Acompanhar ao vivo" : g.state === "post" ? "Ver estatísticas do jogo" : "Ver a prévia"}"` : ""}>${xmasDeco(g)}<div class="note">${tag}${note}${worthTag(g)}${g.state === "in" ? '<span class="live-badge">AO VIVO</span>' : ""}</div>${row(away)}${row(home)}${g.state !== "post" ? brTVHTML(lg, g) : ""}
    <div class="status">${live}${esc(when)}${g.broadcast ? " · EUA: " + esc(g.broadcast) : ""}${g.teams.every((t) => t.id && t.id !== "undefined") ? ` · <a href="${gameHref(lg, g.id)}">${g.state === "in" ? "Acompanhar ao vivo" : g.state === "post" ? "Estatísticas do jogo" : "Prévia"} ›</a>` : ""}</div></div>`;
}
// nome curto do bowl ou da fase dos playoffs, para o rodapé do card pequeno.
// Devolve [essencial, complemento]: o complemento some inteiro quando não cabe na linha.
const BOWL_SHORT = /\b(68 Ventures|Alamo|Arizona|Armed Forces|Bahamas|Birmingham|Boca Raton|Cactus|Citrus|Cotton|Cure|Fenway|Fiesta|Frisco|GameAbove|Gasparilla|Gator|Hawai.?i|Holiday|Idaho Potato|Independence|LA|Las Vegas|Liberty|Mayo|Military|Music City|Myrtle Beach|New Mexico|New Orleans|Orange|Peach|Pinstripe|Poinsettia|Pop-Tarts|Puerto Rico|Rate|ReliaQuest|Rose|San Juan|Sugar|Sun|Texas|Xbox)(?: Sports)? Bowl\b/i;
function roundLabel(lg, g) {
  const n = (g.note || "").replace(/ Pres(ented|\.) by .*/i, "").trim();
  if (!n || /^FCS/.test(n)) return null;
  if (lg === "nfl") {
    if (/Super Bowl/i.test(n)) return ["Super Bowl", n.replace(/.*Super Bowl/i, "").trim()];
    const conf = /\b(AFC|NFC)\b/.exec(n)?.[1] || "";
    if (/Wild Card/i.test(n)) return ["Wild Card", conf];
    if (/Divisional/i.test(n)) return ["Divisional", conf];
    return /Championship/i.test(n) && conf ? [`Final ${conf}`, ""] : null;
  }
  const bowl = BOWL_SHORT.exec(n)?.[1];
  if (/College Football Playoff|^CFP/i.test(n)) {
    if (/First Round/i.test(n)) return ["1ª rodada", "CFP"];
    if (/Quarterfinal/i.test(n)) return ["Quartas", bowl ? `· ${bowl}` : "CFP"];
    if (/Semifinal/i.test(n)) return ["Semifinal", bowl ? `· ${bowl}` : "CFP"];
    return /Championship/i.test(n) ? ["Final", "nacional"] : null;
  }
  if (/First Responder/i.test(n)) return ["Responder", "Bowl"];
  if (bowl) return [bowl, "Bowl"];
  if (/Salute to Veterans/i.test(n)) return ["Salute", "to Veterans"];
  if (/Frisco Football Classic/i.test(n)) return ["Frisco", "Classic"];
  if (/ Bowl\b/i.test(n)) return [n.replace(/ Bowl\b.*/i, ""), "Bowl"];
  const conf = /(Big 12|Big Ten|Conference USA|Mountain West|Sun Belt|\S+) Championship/i.exec(n)?.[1];
  return conf ? [`Final ${conf.replace("Conference USA", "C-USA").replace("Mountain West", "MWC").replace("American", "AAC")}`, ""] : null;
}
// dias que já passaram: card pequeno, só com os times, o placar e a liga; o card todo abre a página do jogo
function miniCard(lg, g) {
  const away = g.teams.find((t) => t.homeAway === "away") || g.teams[1];
  const home = g.teams.find((t) => t.homeAway === "home") || g.teams[0];
  const isFav = g.teams.some((t) => favs.has(lg, t.id));
  const row = (t) => `<span class="mini-row ${t.winner ? "win" : g.teams.some((x) => x.winner) ? "lose" : ""}">${img(t.logo)}<span class="mini-name">${esc(shortName(lg, t))}</span><span class="score">${g.state === "pre" ? "" : esc(t.score)}</span></span>`;
  const status = isStaleLive(g) ? "atualizando…" : g.status;
  const rd = roundLabel(lg, g);
  const round = rd ? `<span class="mini-round"><span>${esc(rd[0])}</span>${rd[1] ? ` <span>${esc(rd[1])}</span>` : ""}</span>` : "";
  return `<a class="mini${isFav ? " fav" : ""}${isXmas(g) ? " xmas" : ""}" href="${gameHref(lg, g.id)}" title="${esc(g.note || "Ver estatísticas do jogo")}">${xmasDeco(g)}${row(away)}${row(home)}<span class="mini-foot"><span class="lg-tag ${lg}">${LG_NAME[lg]}</span>${round}${worthTag(g) || `<span class="mini-status">${esc(rd ? String(status || "").replace(/^Final\//, "F/") : status)}</span>`}</span></a>`;
}
const shortName = (lg, t) => teamMap(lg)[t.id]?.short || t.name || t.abbr || "A definir";
// os dados salvos podem ter parado no meio de um jogo que já acabou; vale até a ESPN responder
const isStaleLive = (g) => g.state === "in" && !state.liveAt && Date.now() - new Date(g.date) > 6 * 36e5;
function recentCfb() {
  const now = Date.now();
  const byId = {};
  [...(state.cfb.postGames || []), ...(state.cfb.games || [])].forEach((g) => (byId[g.id] = { ...byId[g.id], ...g }));
  return Object.values(byId).filter((g) => {
    const t = new Date(g.date).getTime();
    return g.state === "in" || (t > now - 3 * 864e5 && t < now + 10 * 864e5);
  });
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

function renderGames() {
  const f = state.gamesFilter;
  const all = Object.keys(LEAGUES).filter((lg) => lgOn(f, lg)).flatMap((lg) => LEAGUES[lg].games().map((g) => ({ lg, g })));
  const isLive = (x) => x.g.state === "in" && !isStaleLive(x.g);
  const liveCount = all.filter(isLive).length;
  const order = { in: 0, pre: 1, post: 2 };
  const days = {};
  const dayKey = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: TZ });
  const today = dayKey(Date.now());
  all.sort((a, b) => new Date(a.g.date) - new Date(b.g.date)).forEach((x) => {
    const k = dayKey(x.g.date);
    (days[k] = days[k] || { label: new Date(x.g.date).toLocaleDateString("pt-BR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "2-digit" }), xs: [] }).xs.push(x);
  });
  // todos os dias ficam abertos (a não ser que você tenha fechado); os que já passaram usam o card pequeno
  const closedDays = (state.closedDays = state.closedDays || new Set());
  const firstCurrent = Object.keys(days).find((k) => k >= today || days[k].xs.some(isLive));
  const body = Object.entries(days)
    .map(([k, { label, xs }]) => {
      const past = k < today && !xs.some(isLive);
      const open = !closedDays.has(k);
      const tag = k === today ? ' <span class="today">hoje</span>' : "";
      const summary = past ? `<span class="muted small"> · ${xs.length} jogo${xs.length > 1 ? "s" : ""} encerrado${xs.length > 1 ? "s" : ""}</span>` : `<span class="muted small"> · ${xs.length} jogo${xs.length > 1 ? "s" : ""}</span>`;
      return `<details class="day-block" data-day="${k}" ${open ? "open" : ""} ${k === firstCurrent ? 'id="day-now"' : ""}><summary><h3 class="day">${esc(label)}${tag}${summary}</h3></summary>${k === today ? picksHTML(xs) : ""}<div class="${past ? "mini-grid" : "grid three"}">${xs.sort((a, b) => order[a.g.state] - order[b.g.state]).map((x) => (past ? miniCard : gameCard)(x.lg, x.g)).join("")}</div></details>`;
    })
    .join("");
  paint(`<h1>Jogos</h1>
    <p class="lede">${liveCount ? `<span class="live">${liveCount} ao vivo</span> · ` : ""}Horários de Brasília</p>
    ${lgFilterHTML(f)}
    ${body || '<p class="muted">Nenhum jogo com esse filtro.</p>'}`);
  const once = (el) => (el.dataset.bound ? false : (el.dataset.bound = "1"));
  bindLgFilter("gamesFilter", renderGames);
  app.querySelectorAll("details.day-block").forEach((d) => once(d) && d.addEventListener("toggle", () => {
    if (d.open) closedDays.delete(d.dataset.day); else closedDays.add(d.dataset.day);
  }));
  // ao abrir a aba, vai direto para o dia de hoje (ou o próximo dia com jogo)
  if (!state.gamesScrolled) {
    state.gamesScrolled = true;
    const now = document.getElementById("day-now");
    if (now && now.previousElementSibling?.tagName === "DETAILS") {
      requestAnimationFrame(() => window.scrollTo({ top: now.getBoundingClientRect().top + window.scrollY - 110 }));
    }
  }
}

// ------------------------------------------------------------------ Bowls
function bowlList() {
  const games = [...(state.cfb.postGames || [])].sort((a, b) => new Date(a.date) - new Date(b.date));
  if (!games.length) return '<p class="muted">A temporada de bowls ainda não começou.</p>';
  return `<div class="scroll"><table class="bowls"><thead><tr><th class="l">Data</th><th class="l">Bowl</th><th class="l">Confronto</th><th class="l">Resultado</th><th class="l hide-sm">TV</th></tr></thead><tbody>${games
    .map((g) => {
      const away = g.teams.find((t) => t.homeAway === "away") || g.teams[1];
      const home = g.teams.find((t) => t.homeAway === "home") || g.teams[0];
      const side = (t) => (t.id && t.id !== "undefined" ? `<a class="team" href="#/time/cfb/${esc(t.id)}">${img(t.logo)}<span>${esc(t.abbr || t.name)}</span></a>` : '<span class="muted">A definir</span>');
      const res = g.completed ? `${esc(away.score)}–${esc(home.score)} <span class="muted small">${esc(g.status)}</span>` : g.state === "in" ? `<span class="live">${esc(away.score)}–${esc(home.score)}</span>` : '<span class="muted">—</span>';
      return `<tr><td class="l">${esc(new Date(g.date).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" }))}</td>
        <td class="l">${g.completed ? "" : bellHTML(`cfb:g${g.id}`)}<a href="#/bowl/${esc(g.id)}"><b>${esc(bowlName(g))}</b></a></td>
        <td class="l">${side(away)} <span class="muted">x</span> ${side(home)}</td><td class="l">${res}</td><td class="l hide-sm">${esc(g.broadcast || "")}</td></tr>${g.completed ? "" : `<tr class="np"><td colspan="5">${panelHTML(`cfb:g${g.id}`)}</td></tr>`}`;
    })
    .join("")}</tbody></table></div>`;
}

// ------------------------------------------------------------------ Página do jogo (ao vivo, drives, chance de vitória, box score)
const DRIVE_RESULT = { TD: "Touchdown", FG: "Field goal", "MISSED FG": "FG errado", PUNT: "Punt", DOWNS: "Turnover on downs", INT: "Interception", FUMBLE: "Fumble", "FUMBLE RETURN TD": "Fumble (TD da defesa)", "INT TD": "Pick-six", SAFETY: "Safety", "END OF HALF": "Fim do 1º tempo", "END OF GAME": "Fim de jogo", "BLOCKED FG": "FG bloqueado", "BLOCKED PUNT": "Punt bloqueado", "BLOCKED FG, DOWNS": "FG bloqueado" };
const DRIVE_GOOD = new Set(["TD", "FG"]);
const BOX_CAT = { passing: "Passing", rushing: "Rushing", receiving: "Receiving", fumbles: "Fumbles", defensive: "Defense", interceptions: "Interceptions", kickReturns: "Kick returns", puntReturns: "Punt returns", kicking: "Kicking", punting: "Punting" };
const gameHref = (lg, id) => `#/jogo/${lg}/${encodeURIComponent(id)}`;
const qLabel = (n) => (n > 4 ? (n === 5 ? "OT" : `${n - 4}OT`) : `${n}º Q`);
const ptDrive = (s) => String(s || "").replace(/(\d+) plays?/, (m, n) => `${n} jogada${n === "1" ? "" : "s"}`).replace(/(-?\d+) yards?/, (m, n) => `${n} jarda${Math.abs(n) === 1 ? "" : "s"}`);
function teamColor(lg, t) {
  const c = TEAM_COLORS[lg]?.[t?.id] || teamMap(lg)[t?.id]?.color || t?.color;
  return /^[0-9a-f]{6}$/i.test(c || "") ? `#${c}` : "var(--muted)";
}
function winProbSVG(d, home, away, lg) {
  const wp = d.winprobability || [];
  if (wp.length < 2) return "";
  // tempo de jogo de cada jogada: o eixo já tem o tamanho dos 4 quartos e a linha avança conforme o jogo passa
  const when = {};
  (d.drives?.previous || []).concat(d.drives?.current ? [d.drives.current] : []).forEach((dr) => (dr.plays || []).forEach((p) => {
    const q = p.period?.number || 1;
    let left = p.clock?.value;
    if (left == null && p.clock?.displayValue) { const [m, s2] = p.clock.displayValue.split(":").map(Number); left = m * 60 + (s2 || 0); }
    when[p.id] = (q - 1) * 900 + (900 - Math.min(900, left ?? 900));
  }));
  let lastT = 0;
  const pts0 = wp.map((w) => { const t = when[w.playId]; if (t != null) lastT = Math.max(lastT, t); return { t: t ?? lastT, p: w.homeWinPercentage }; });
  const nQ = Math.max(4, Math.ceil(lastT / 900));
  const total = nQ * 900;
  const W = 1000, H = 220;
  const X = (t) => (t / total) * W, Y = (p) => H - p * H;
  const pts = pts0.map((x) => `${X(x.t).toFixed(1)},${Y(x.p).toFixed(1)}`);
  const line = `M${pts.join("L")}`;
  const endX = X(pts0[pts0.length - 1].t).toFixed(1);
  const area = `${line}L${endX},${H / 2}L0,${H / 2}Z`;
  const hc = teamColor(lg, home.team), ac = teamColor(lg, away.team);
  const lastWp = wp[wp.length - 1].homeWinPercentage;
  const lead = lastWp >= 0.5 ? [home, lastWp] : [away, 1 - lastWp];
  const qs = Array.from({ length: nQ }, (_, i) => i);
  return `<details class="sec" open><summary><h2>Chance de vitória</h2></summary>
    ${d.header?.competitions?.[0]?.status?.type?.state === "in" ? `<p class="muted small">Agora: <b>${esc(lead[0].team.abbreviation)} ${Math.round(lead[1] * 100)}%</b></p>` : ""}
    <div class="wp-wrap"><div class="wp-lab top">${esc(home.team.abbreviation)} 100%</div><div class="wp-lab bot">${esc(away.team.abbreviation)} 100%</div>
    <svg class="wp" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs><clipPath id="wp-top"><rect x="0" y="0" width="${W}" height="${H / 2}"/></clipPath><clipPath id="wp-bot"><rect x="0" y="${H / 2}" width="${W}" height="${H / 2}"/></clipPath></defs>
      <path d="${area}" fill="${hc}" opacity=".35" clip-path="url(#wp-top)"/><path d="${area}" fill="${ac}" opacity=".35" clip-path="url(#wp-bot)"/>
      <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" class="mid"/>
      ${qs.map((i) => `${i ? `<line x1="${X(i * 900)}" x2="${X(i * 900)}" y1="0" y2="${H}" class="q"/>` : ""}`).join("")}
      <path d="${line}" fill="none" class="ln" vector-effect="non-scaling-stroke"/>
    </svg><div class="wp-over">${qs.map((i) => `<span style="left:${(i / nQ) * 100}%">${qLabel(i + 1)}</span>`).join("")}${d.header?.competitions?.[0]?.status?.type?.state === "in" ? `<i style="left:${(endX / W) * 100}%;top:${(Y(lastWp) / H) * 100}%"></i>` : ""}</div></div></details>`;
}
function driveField(dr, isAway, color, res = "", defColor = "") {
  const s = dr.start?.yardLine, e = dr.end?.yardLine;
  if (s == null) return "";
  // yardLine da ESPN é absoluto, medido a partir da end zone do mandante: mandante ataca para a direita, visitante para a esquerda
  const x1 = 10 + s, x2 = 10 + (e ?? s);
  const dir = Math.sign(x2 - x1) || (isAway ? -1 : 1); // a ponta aponta para onde a bola andou
  const lines = Array.from({ length: 9 }, (_, i) => `<line x1="${20 + i * 10}" x2="${20 + i * 10}" y1="0" y2="14" class="yd"/>`).join("");
  // touchdown: pinta a end zone onde a bola entrou (do ataque, ou a do outro lado se foi TD da defesa)
  const offTD = res === "TD", defTD = /INT TD|FUMBLE RETURN TD|PUNT RETURN TD|BLOCKED.*TD/i.test(res);
  const ezFill = (right) => (offTD && right !== isAway ? `fill="${color}"` : defTD && right === isAway ? `fill="${defColor || color}"` : 'class="ez"');
  return `<svg class="dfield" viewBox="0 0 120 14" preserveAspectRatio="none"><rect x="0" y="0" width="10" height="14" ${ezFill(false)}/><rect x="110" y="0" width="10" height="14" ${ezFill(true)}/>${lines}<line x1="60" x2="60" y1="0" y2="14" class="fifty"/>
    <rect x="${Math.min(x1, x2)}" y="4" width="${Math.max(0.8, Math.abs(x2 - x1))}" height="6" fill="${color}" rx="1"/>
    <polygon points="${x2},2 ${x2 + 2.5 * dir},7 ${x2},12" fill="${color}"/></svg>`;
}
function drivesHTML(d, lg, home, away) {
  const prev = d.drives?.previous || [];
  const cur = d.drives?.current;
  const all = [...prev];
  if (cur && !all.some((x) => x.id === cur.id)) all.push(cur);
  if (!all.length) return "";
  const open = (state.openDrives = state.openDrives || new Set());
  const rows = all.slice().reverse().map((dr) => {
    const isAway = dr.team?.id === away.team.id;
    const t = isAway ? away.team : home.team;
    const res = dr.result || (dr === cur ? "" : dr.displayResult || "");
    const live = dr === cur && !d.header?.competitions?.[0]?.status?.type?.completed;
    const plays = (dr.plays || []).map((p) => `<li><span class="muted small">${esc(qLabel(p.period?.number || 0))} ${esc(p.clock?.displayValue || "")}${p.start?.downDistanceText ? ` · ${esc(p.start.downDistanceText)}` : ""}</span><div class="${p.scoringPlay ? "score-play" : ""}">${esc(p.text || "")}</div></li>`).join("");
    return `<details class="drive ${DRIVE_GOOD.has(res) ? "good" : ""}" data-id="${esc(dr.id)}" ${open.has(String(dr.id)) || live ? "open" : ""}>
      <summary>${img(t.logo || t.logos?.[0]?.href, "", "dlogo")}<span class="dres">${live ? '<span class="live">EM ANDAMENTO</span>' : esc(DRIVE_RESULT[res] || res || "")}</span>
        <span class="dinfo muted small">${esc(qLabel(dr.start?.period?.number || 0))} ${esc(dr.start?.clock?.displayValue || "")} · ${esc(dr.start?.text || "")} → ${esc(dr.end?.text || "")} · ${esc(ptDrive(dr.description))}</span>
        ${driveField(dr, isAway, teamColor(lg, t), res, teamColor(lg, isAway ? home.team : away.team))}</summary>
      <ol class="plays">${plays || '<li class="muted">Sem jogadas.</li>'}</ol></details>`;
  });
  return `<details class="sec" open><summary><h2>Drives <span class="muted small">· ${all.length}</span></h2></summary>
    <div class="drives">${rows.join("")}</div></details>`;
}
function boxScoreHTML(d, lg) {
  const box = d.boxscore || {};
  const T = box.teams || [];
  let html = "";
  if (T.length === 2 && T[0].statistics?.length) {
    const [A, B] = T;
    html += `<details class="sec" open><summary><h2>Estatísticas dos times</h2></summary><div class="card scroll"><table class="cmp"><thead><tr><th class="l"></th><th>${esc(A.team.abbreviation)}</th><th>${esc(B.team.abbreviation)}</th></tr></thead><tbody>${A.statistics
      .map((st, i) => `<tr><td class="l">${esc(st.label)}</td><td>${esc(st.displayValue)}</td><td>${esc(B.statistics[i]?.displayValue)}</td></tr>`).join("")}</tbody></table></div></details>`;
  }
  const P = box.players || [];
  if (P.length) {
    const cats = [...new Set(P.flatMap((p) => p.statistics.map((s) => s.name)))];
    const table = (team, cat) => {
      const s = team.statistics.find((x) => x.name === cat);
      if (!s || !s.athletes?.length) return `<div><h4>${esc(team.team.abbreviation)}</h4><p class="muted small">—</p></div>`;
      return `<div class="scroll"><h4>${img(team.team.logo)} ${esc(team.team.shortDisplayName || team.team.abbreviation)}</h4><table class="box"><thead><tr><th class="l">Jogador</th>${(s.labels || []).map((l) => `<th>${esc(l)}</th>`).join("")}</tr></thead><tbody>
        ${s.athletes.map((a) => `<tr><td class="l"><a href="${playerHref(lg, a.athlete.id)}">${esc(a.athlete.shortName || a.athlete.displayName)}</a></td>${a.stats.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}
        ${s.totals?.length ? `<tr class="tot"><td class="l">Total</td>${s.totals.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>` : ""}</tbody></table></div>`;
    };
    html += `<details class="sec" open><summary><h2>Box score</h2></summary>${cats.map((c) => `<details class="bgroup" ${["passing", "rushing", "receiving", "defensive"].includes(c) ? "open" : ""}><summary><h3>${esc(BOX_CAT[c] || c)}</h3></summary><div class="grid two">${P.map((t) => table(t, c)).join("")}</div></details>`).join("")}</details>`;
  }
  return html;
}
async function renderGame(lg, id, sim = null) {
  const here = location.hash;
  const first = !app.querySelector(".game-page");
  if (first) app.innerHTML = '<p class="muted">Carregando jogo…</p>';
  let d;
  try {
    d = sim ? sim.d : await espn(`${ESPN_SITE}/${lg === "cfb" ? "college-football" : "nfl"}/summary?event=${encodeURIComponent(id)}`);
  } catch (e) {
    if (first) app.innerHTML = '<p class="muted">Não consegui carregar este jogo agora.</p>';
    return;
  }
  if (location.hash !== here) return;
  const comp = d.header?.competitions?.[0] || {};
  const status = comp.status?.type || {};
  const away = (comp.competitors || []).find((c) => c.homeAway === "away") || comp.competitors?.[0];
  const home = (comp.competitors || []).find((c) => c.homeAway === "home") || comp.competitors?.[1];
  if (!away || !home) { app.innerHTML = '<p class="muted">Jogo não encontrado.</p>'; return; }
  const gi = d.gameInfo || {};
  const venue = gi.venue ? `${gi.venue.fullName}${gi.venue.address?.city ? ` · ${gi.venue.address.city}${gi.venue.address.state ? ", " + gi.venue.address.state : ""}` : ""}` : "";
  const tv = (comp.broadcasts || d.broadcasts || []).map((b) => b.media?.shortName || b.names?.[0]).filter(Boolean).join(", ");
  const note = d.header?.gameNote || comp.notes?.[0]?.headline || "";
  const showScore = status.state && status.state !== "pre";
  const live = status.state === "in";
  const teamBlock = (c) => {
    const t = c.team || {};
    const rec = (c.record || []).map((r) => r.summary || r.displayValue).filter(Boolean);
    const rank = c.rank && c.rank < 99 ? `<span class="muted">#${esc(c.rank)}</span> ` : "";
    const poss = d.situation?.possession === t.id || comp.situation?.possession === t.id;
    return `<a style="--tc:${teamColor(lg, t)}" class="bowl-team ${status.completed ? (c.winner ? "win" : "lose") : ""}" href="#/time/${lg}/${esc(t.id)}">
      ${img(t.logos?.[0]?.href || t.logo)}
      <span><b>${rank}${esc(t.displayName || t.location)}${poss ? ' <span class="poss" title="Com a bola">●</span>' : ""}</b><span class="muted small">${esc(rec.join(" · "))}</span></span>
      <span class="big">${showScore ? esc(c.score) : ""}</span></a>`;
  };
  const nq = Math.max(4, ...[away, home].map((c) => (c.linescores || []).length));
  const lineScore = showScore ? `<div class="scroll"><table class="linescore"><thead><tr><th class="l"></th>${Array.from({ length: nq }, (_, i) => `<th>${i < 4 ? i + 1 : qLabel(i + 1)}</th>`).join("")}<th>T</th></tr></thead><tbody>
    ${[away, home].map((c) => `<tr><td class="l">${esc(c.team.abbreviation)}</td>${Array.from({ length: nq }, (_, i) => `<td>${esc(c.linescores?.[i]?.displayValue ?? "")}</td>`).join("")}<td><b>${esc(c.score)}</b></td></tr>`).join("")}</tbody></table></div>` : "";
  const sit = d.situation || comp.situation;
  const sitHTML = live && sit ? `<div class="situation">${sit.downDistanceText ? `<b>${esc(sit.downDistanceText)}</b>` : ""}${sit.lastPlay?.text ? `<div class="muted small">Última jogada: ${esc(sit.lastPlay.text)}</div>` : ""}</div>` : "";
  const scoring = (d.scoringPlays || []).slice().reverse().map((p) => `<li class="sc-row"><span class="rep-score">${esc(p.awayScore)}-${esc(p.homeScore)}</span>${img(p.team?.logo, "", "dlogo")}<span><span class="muted small">${esc(qLabel(p.period?.number || 0))} ${esc(p.clock?.displayValue || "")}</span> ${esc(p.text)}</span></li>`).join("");
  const when = comp.date ? new Date(comp.date).toLocaleString("pt-BR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit" }) : "";
  const pre = status.state === "pre";
  const pv = pre ? previewHTML(d, lg, home, away) : null;
  const box = pre || sim ? "" : boxScoreHTML(d, lg);
  const drives = drivesHTML(d, lg, home, away);
  const teams = sim ? "" : lineupsHTML(lg, away, home);
  const replay = status.state === "post" && d.drives?.previous?.length ? `<p class="sim-link"><a class="btn small" href="#/simular/${lg}/${esc(id)}">▶ Rever as jogadas no campo animado</a></p>` : "";
  // só entram as abas que têm conteúdo
  const tabs = [
    ["resumo", pre ? "Prévia" : "Resumo", `${sim ? sim.panel : ""}<div id="pf-host"></div>
      ${status.state !== "post" && !sim ? brTVHTML(lg, { date: comp.date, note, teams: [away, home].map((c) => ({ id: c.team.id })) }, true) : ""}
      ${pv ? pv.main : ""}${winProbSVG(d, home, away, lg)}
      ${scoring ? `<details class="sec" open><summary><h2>Pontuações</h2></summary><ul class="news">${scoring}</ul></details>` : ""}`],
    ["confrontos", "Confrontos", pv ? pv.h2h : ""],
    ["jogadas", "Jogadas", drives ? replay + drives : ""],
    ["estatisticas", "Estatísticas", box],
    ["times", "Times", (pv ? pv.injuries : "") + teams],
  ].filter(([k, , html]) => k === "resumo" || html);
  if (state.gameTab?.id !== here) state.gameTab = { id: here, k: "resumo" };
  if (!tabs.some(([k]) => k === state.gameTab.k)) state.gameTab.k = "resumo";
  const cur = state.gameTab.k;
  const mini = (c) => `<span class="gs-team${status.completed && !c.winner ? " lose" : ""}">${img(c.team.logos?.[0]?.href || c.team.logo)}<b>${esc(c.team.abbreviation)}</b></span>`;
  const colors = `--ac:${teamColor(lg, away.team)};--hc:${teamColor(lg, home.team)}`;
  const xg = { date: comp.date };
  paint(`<div class="game-page" style="${colors}">
    <div class="gs-bar" aria-hidden="true"><div class="gs-in">${mini(away)}<span class="gs-mid"><b>${showScore ? `${esc(away.score)} – ${esc(home.score)}` : "x"}</b><span>${live ? '<span class="live"></span>' : ""}${pre && comp.date ? esc(fmtDate(comp.date)) : esc(status.shortDetail || status.detail || "")}</span></span>${mini(home)}</div></div>
    <h1>${esc(away.team.name || away.team.abbreviation)} x ${esc(home.team.name || home.team.abbreviation)}</h1>
    <p class="lede">${note ? esc(note.replace(/ Presented by .*/, "")) + " · " : ""}${esc(when)}${venue ? " · " + esc(venue) : ""}${tv ? " · TV nos EUA: " + esc(tv) : ""}${gi.attendance ? ` · público ${num(gi.attendance)}` : ""}</p>
    <div class="card bowl-head${comp.date && isXmas(xg) ? " xmas" : ""}">${comp.date ? xmasDeco(xg) : ""}${teamBlock(away)}${teamBlock(home)}
      <div class="status">${live ? '<span class="live">AO VIVO</span> ' : ""}${pre && comp.date ? `Começa ${esc(new Date(comp.date).toLocaleString("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))} (Brasília)` : esc(status.shortDetail || status.detail || "")}${live && sim ? ' <span class="muted small">· simulação</span>' : ""}</div>${sitHTML}${lineScore}</div>
    <div class="gtabs" role="tablist">${tabs.map(([k, label]) => `<button type="button" role="tab" data-gt="${k}" aria-selected="${k === cur}">${label}</button>`).join("")}</div>
    ${["resumo", "confrontos", "jogadas", "estatisticas", "times"].map((k) => `<section class="gpanel${k === cur ? " on" : ""}" data-gp="${k}">${tabs.find((t) => t[0] === k)?.[2] || ""}</section>`).join("")}</div>`);
  bindGameTabs();
  if (live) mountPlayField(d, lg, sim?.jump);
  state.openLineups = state.openLineups || new Set();
  app.querySelectorAll("details.lineup").forEach((x) => {
    if (x.dataset.bound) return;
    x.dataset.bound = "1";
    const load = () => { if (!x.dataset.loaded) { x.dataset.loaded = "1"; fillLineup(lg, x.dataset.tid, x.querySelector(".lineup-body"), here); } };
    if (state.openLineups.has(x.dataset.tid)) { x.open = true; load(); }
    x.addEventListener("toggle", () => { if (x.open) { state.openLineups.add(x.dataset.tid); load(); } else state.openLineups.delete(x.dataset.tid); });
  });
  app.querySelectorAll("details.drive").forEach((x) => !x.dataset.bound && (x.dataset.bound = "1") && x.addEventListener("toggle", () => { if (x.open) state.openDrives.add(x.dataset.id); else state.openDrives.delete(x.dataset.id); }));
  if (status.state === "pre") loadH2H(lg, home, away, +(d.header?.season?.year || new Date().getFullYear()), here);
  clearTimeout(state.gameTimer);
  if (live && !sim) state.gameTimer = setTimeout(() => { if (location.hash === here && !document.hidden) renderGame(lg, id); else if (location.hash === here) state.gameTimer = setTimeout(() => renderGame(lg, id), 30e3); }, 30e3);
}

// abas da página do jogo e placar que fica no alto quando o cabeçalho sai da tela
function bindGameTabs() {
  const bar = app.querySelector(".gtabs");
  if (bar && !bar.dataset.bound) {
    bar.dataset.bound = "1";
    bar.addEventListener("click", (e) => {
      const k = e.target.closest("[data-gt]")?.dataset.gt;
      if (!k) return;
      state.gameTab.k = k;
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
function gameBar() {
  const head = app.querySelector(".game-page .bowl-head"), bar = app.querySelector(".gs-bar");
  if (!head || !bar) return;
  const m = document.querySelector(".masthead");
  const top = getComputedStyle(m).position === "sticky" ? m.offsetHeight : 0;
  app.style.setProperty("--gtop", `${top}px`);
  const names = head.querySelectorAll(".bowl-team");
  app.classList.toggle("gs-on", names[names.length - 1].getBoundingClientRect().bottom < top + bar.offsetHeight);
}
window.addEventListener("scroll", gameBar, { passive: true });
window.addEventListener("resize", gameBar);

// ------------------------------------------------------------------ Prévia do jogo (antes de começar)
function previewHTML(d, lg, home, away) {
  const H = home.team, A = away.team;
  const hc = teamColor(lg, H), ac = teamColor(lg, A);
  const pr = d.predictor;
  let ph = pr?.homeTeam?.gameProjection != null ? +pr.homeTeam.gameProjection : null;
  const ts = state[lg]?.teamStats || {};
  const fpi = state[lg]?.odds?.teams || {};
  let src = "Matchup Predictor da ESPN";
  if (ph == null && fpi[H.id]?.fpi != null && fpi[A.id]?.fpi != null) { ph = winProb(fpi[H.id].fpi + (d.header?.competitions?.[0]?.neutralSite ? 0 : 2), fpi[A.id].fpi); src = "diferença de FPI (+2 pontos de mando de campo)"; }
  const pa = ph != null ? (pr?.awayTeam?.gameProjection != null && src.startsWith("Matchup") ? +pr.awayTeam.gameProjection : 100 - ph) : null;
  const odds = (d.pickcenter || [])[0];
  const probBar = ph != null ? `<div class="pv-prob"><div class="pv-names"><span>${esc(A.abbreviation)} <b>${pctTxt(pa)}</b></span><span><b>${pctTxt(ph)}</b> ${esc(H.abbreviation)}</span></div>
      <div class="pv-bar"><span style="width:${pa}%;background:${ac}"></span><span style="width:${ph}%;background:${hc}"></span></div>
      <p class="muted small">Chance de vitória pelo ${esc(src)}.${odds?.details ? ` Linha do jogo: ${esc(odds.details)}${odds.overUnder ? `, total de ${esc(odds.overUnder)} pontos` : ""}.` : ""}</p></div>` : "";
  // duelos-chave: ataque de um contra a defesa do outro, com a posição de cada um na liga
  const rank = (side, k, dir) => {
    const rows = Object.entries(ts).map(([id, v]) => [id, v[side]?.[k]]).filter(([, v]) => v != null).sort((a, b) => dir * (b[1] - a[1]));
    return Object.fromEntries(rows.map(([id], i) => [id, i + 1]));
  };
  const nT = Object.keys(ts).length;
  const duel = (off, def) => {
    const o = ts[off.id]?.off, df = ts[def.id]?.def;
    if (!o || !df) return "";
    const items = [["Pontos/jogo", "ppg", 1, -1], ["Passing yds/jogo", "pypg", 1, -1], ["Rushing yds/jogo", "rypg", 1, -1], ["Yards/play", "ypp", 1, -1], ["3rd down %", "third", 1, -1]];
    return `<div class="card"><h3>Ataque do ${esc(off.shortDisplayName || off.abbreviation)} x defesa do ${esc(def.shortDisplayName || def.abbreviation)}</h3><table class="cmp duel"><thead><tr><th>${esc(off.abbreviation)} ataque</th><th></th><th>${esc(def.abbreviation)} defesa</th></tr></thead><tbody>${items.map(([label, k, d1, d2]) => {
      const ro = rank("off", k, d1)[off.id], rd = rank("def", k, d2)[def.id];
      const fmt = (v) => (k === "third" ? `${v.toFixed(1).replace(".", ",")}%` : k === "ypp" ? v.toFixed(2).replace(".", ",") : v.toFixed(1).replace(".", ","));
      return `<tr><td>${fmt(o[k])} <span class="rk">${ro}º</span></td><td class="l muted small">${label}</td><td>${fmt(df[k])} <span class="rk">${rd}º</span></td></tr>`;
    }).join("")}</tbody></table></div>`;
  };
  // líderes de cada lado
  const L = Object.fromEntries((d.leaders || []).map((l) => [l.team?.id, l.leaders || []]));
  const cats = [["passingYards", "Passe"], ["rushingYards", "Corrida"], ["receivingYards", "Recepção"], ["sacks", "Sacks"], ["totalTackles", "Tackles"]];
  const leaderCell = (tid, cat) => {
    const x = (L[tid] || []).find((y) => y.name === cat)?.leaders?.[0];
    if (!x) return "<td>—</td>";
    return `<td><a href="${playerHref(lg, x.athlete?.id)}"><b>${esc(x.athlete?.displayName || "")}</b></a><div class="muted small">${esc(x.displayValue || "")}</div></td>`;
  };
  const leaders = Object.keys(L).length ? `<div class="card scroll"><h3>Destaques de cada time na temporada</h3><table class="cmp lead"><thead><tr><th>${esc(A.abbreviation)}</th><th></th><th>${esc(H.abbreviation)}</th></tr></thead><tbody>
    ${cats.map(([k, label]) => `<tr>${leaderCell(A.id, k)}<td class="muted small">${label}</td>${leaderCell(H.id, k)}</tr>`).join("")}</tbody></table></div>` : "";
  // últimos 5 jogos
  const l5 = Object.fromEntries((d.lastFiveGames || []).map((x) => [x.team?.id, x.events || []]));
  const form = (t) => `<div><h4>${img(t.logo, "", "dlogo")} ${esc(t.shortDisplayName || t.abbreviation)}</h4><div class="form">${(l5[t.id] || []).slice().reverse().map((e) => `<span class="fg ${e.gameResult === "W" ? "w" : e.gameResult === "L" ? "l" : ""}" title="${esc(e.atVs)} ${esc(e.opponent?.displayName || "")}"><b>${esc(e.gameResult || "")}</b> ${esc(e.atVs)} ${esc(e.opponent?.abbreviation || "")} <span class="muted">${esc(e.score || "")}</span></span>`).join("") || '<span class="muted small">—</span>'}</div></div>`;
  // lesões
  const inj = Object.fromEntries((d.injuries || []).map((x) => [x.team?.id, x.injuries || []]));
  const injList = (t) => {
    const xs = (inj[t.id] || []).filter((i) => /Out|Doubtful|Questionable|Injured Reserve/i.test(i.status || "")).slice(0, 8);
    return `<div><h4>${img(t.logo, "", "dlogo")} ${esc(t.shortDisplayName || t.abbreviation)}</h4>${xs.length ? `<ul class="inj-mini">${xs.map((i) => `<li><a href="${playerHref(lg, i.athlete?.id)}">${esc(i.athlete?.displayName || "")}</a> <span class="muted small">${esc(i.athlete?.position?.abbreviation || "")}</span> <span class="inj-st">${esc(INJ_STATUS[i.status]?.[0] || i.status)}</span></li>`).join("")}</ul>` : '<p class="muted small">Ninguém de fora.</p>'}</div>`;
  };
  return {
    main: `<div class="pv">${probBar}<div class="grid two">${duel(A, H)}${duel(H, A)}</div>${leaders}</div>`,
    h2h: `<div class="pv"><h3>Últimos 5 jogos</h3><div class="grid two">${form(A)}${form(H)}</div>
      <h3>Retrospecto entre eles</h3><div id="h2h"><p class="muted small">Buscando os últimos encontros…</p></div></div>`,
    injuries: `<div class="pv"><h3>Lesões</h3><div class="grid two">${injList(A)}${injList(H)}</div></div>`,
  };
}
async function loadH2H(lg, home, away, season, here) {
  const slug = lg === "cfb" ? "college-football" : "nfl";
  const years = Array.from({ length: 6 }, (_, i) => season - i);
  const all = await Promise.all(years.map((y) => espn(`${ESPN_SITE}/${slug}/teams/${encodeURIComponent(home.team.id)}/schedule?season=${y}`).catch(() => null)));
  if (location.hash !== here) return;
  const games = all.flatMap((d) => d?.events || []).filter((e) => {
    const c = e.competitions?.[0];
    return c?.status?.type?.completed && c.competitors.some((x) => x.team?.id === away.team.id);
  }).sort((a, b) => new Date(b.date) - new Date(a.date));
  const el = document.getElementById("h2h");
  if (!el) return;
  if (!games.length) { el.innerHTML = `<p class="muted small">Não se enfrentaram nas últimas ${years.length} temporadas regulares.</p>`; return; }
  let wh = 0, wa = 0;
  const rows = games.map((e) => {
    const c = e.competitions[0];
    const s = (id) => c.competitors.find((x) => x.team?.id === id);
    const h = s(home.team.id), a = s(away.team.id);
    const sc = (x) => (typeof x.score === "object" ? x.score.displayValue : x.score);
    if (h.winner) wh++; else if (a.winner) wa++;
    const w = h.winner ? home.team.abbreviation : a.winner ? away.team.abbreviation : "Empate";
    return `<li><span class="muted small">${new Date(e.date).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" })}</span> <b>${esc(w)}</b> venceu · ${esc(away.team.abbreviation)} ${esc(sc(a))} x ${esc(sc(h))} ${esc(home.team.abbreviation)}</li>`;
  });
  el.innerHTML = `<p><b>${esc(home.team.abbreviation)} ${wh} x ${wa} ${esc(away.team.abbreviation)}</b> <span class="muted small">nos últimos ${games.length} encontros (temporada regular, desde ${years[years.length - 1]})</span></p><ul class="news">${rows.join("")}</ul>`;
}

// ------------------------------------------------------------------ Onde assistir no Brasil
// A ESPN não informa transmissão no Brasil. Isto segue os acordos divulgados para 2026/27:
// ESPN/Disney+: 2 jogos de domingo à tarde + Monday Night; sportv/Globoplay: Thursday Night, Sunday Night e 1 jogo de domingo à tarde;
// ge tv (YouTube, grátis): 1 jogo de domingo à tarde; Netflix: véspera do Thanksgiving, Natal e 1 jogo da semana 18;
// NFL Game Pass (DAZN): todos os jogos (inglês, cerca de 10 por semana em português). College: jogos selecionados na ESPN/Disney+.
const BR = {
  espn: { n: "ESPN", pt: true }, disney: { n: "Disney+", pt: true }, sportv: { n: "sportv", pt: true }, globoplay: { n: "Globoplay", pt: true },
  getv: { n: "ge tv (YouTube, grátis)", pt: true }, netflix: { n: "Netflix", pt: null }, gamepass: { n: "NFL Game Pass (DAZN)", pt: null },
};
const NETFLIX_GAMES = [["2026-12-25", ["9", "3"]], ["2026-12-25", ["2", "7"]]]; // Natal: Packers x Bears, Bills x Broncos
function brTV(lg, g) {
  if (!g?.date) return null;
  const et = new Date(new Date(g.date).toLocaleString("en-US", { timeZone: "America/New_York" }));
  const dow = et.getDay(), hr = et.getHours();
  const ymd = new Date(g.date).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const ids = (g.teams || []).map((t) => t.id);
  const note = g.note || "";
  if (lg === "cfb") {
    if (/Playoff|Championship/i.test(note)) return { sure: [], maybe: ["espn", "disney"], why: "A ESPN costuma passar o College Football Playoff no Brasil; confirme na grade da ESPN." };
    return { sure: [], maybe: ["espn", "disney"], why: "A ESPN/Disney+ passa só alguns jogos de college por rodada; confirme na grade da ESPN." };
  }
  const sure = [], maybe = [];
  let why = "";
  if (/Super Bowl/i.test(note)) sure.push("espn", "disney", "sportv", "globoplay", "getv");
  else if (/Wild Card|Divisional|Championship|AFC|NFC/i.test(note)) { maybe.push("espn", "disney", "sportv", "globoplay", "getv"); why = "Nos playoffs ESPN e sportv dividem os jogos e o ge tv passa 3; a divisão de cada rodada sai na semana."; }
  else if (NETFLIX_GAMES.some(([d, t]) => d === ymd && t.every((x) => ids.includes(x)))) sure.push("netflix");
  else if (ymd === "2026-11-25") sure.push("netflix");
  else if (ymd.endsWith("-12-25") || (et.getMonth() === 10 && dow === 4 && et.getDate() >= 22 && et.getDate() <= 28)) { why = "Jogo especial (Natal ou Thanksgiving): canal no Brasil a confirmar."; }
  else if (dow === 4) sure.push("sportv", "globoplay");
  else if (dow === 1) sure.push("espn", "disney");
  else if (dow === 0 && hr >= 19) sure.push("sportv", "globoplay");
  else if (dow === 0) { maybe.push("espn", "disney", "sportv", "globoplay", "getv"); why = "Domingo à tarde: ESPN escolhe 2 jogos, sportv 1 e ge tv 1, definidos durante a semana. Os outros jogos ficam só no Game Pass."; }
  else why = "Jogo fora dos horários fixos: canal no Brasil a confirmar.";
  sure.push("gamepass");
  return { sure, maybe, why };
}
function brTVHTML(lg, g, long = false) {
  const b = brTV(lg, g);
  if (!b) return "";
  const name = (k) => BR[k].n;
  const sure = b.sure.map(name), maybe = b.maybe.map(name);
  if (!long) {
    const txt = [...sure.filter((x) => !/Game Pass/.test(x)), ...(maybe.length ? [`${maybe.filter((x) => !/Globoplay|Disney/.test(x)).join(" / ")}?`] : [])].join(" · ") || "só Game Pass";
    return `<div class="br-tv" title="${esc((b.why ? b.why + " " : "") + "Também no NFL Game Pass (DAZN).")}">🇧🇷 ${esc(txt)}${maybe.length || b.why ? " <span class=\"est\">estimativa</span>" : ""}</div>`;
  }
  const li = (k, sureFlag) => `<li><b>${esc(BR[k].n)}</b> <span class="muted small">${k === "gamepass" ? "narração em inglês; cerca de 10 jogos por semana também em português" : k === "netflix" ? "idioma a confirmar" : "em português"}${sureFlag ? "" : " · possível"}</span></li>`;
  return `<div class="br-box"><h3>🇧🇷 Onde assistir no Brasil</h3><ul>${b.sure.map((k) => li(k, true)).join("")}${b.maybe.map((k) => li(k, false)).join("")}</ul>
    ${b.why ? `<p class="muted small">${esc(b.why)}</p>` : ""}<p class="muted small">Estimativa pelos acordos de transmissão.</p></div>`;
}

// ------------------------------------------------------------------ Página do time
async function fetchRoster(lg, id) {
  const key = `${lg}:${id}`;
  if (!state.rosters[key]) {
    const slug = lg === "nfl" ? "nfl" : "college-football";
    const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/${slug}/teams/${encodeURIComponent(id)}/roster`, { cache: "no-cache" });
    if (!r.ok) throw new Error("roster");
    state.rosters[key] = await r.json();
  }
  return state.rosters[key];
}

const GROUP_NAMES = { offense: "Ataque", defense: "Defesa", specialTeam: "Special teams", injuredReserveOrOut: "Lesionados / fora", suspended: "Suspensos", practiceSquad: "Practice squad", extra: "Outros jogadores com estatística na temporada" };

function rosterHTML(lg, roster, statsById, highlightIds) {
  const listed = new Set((roster.athletes || []).flatMap((g) => g.items.map((a) => String(a.id))));
  const extra = Object.values(statsById).filter((p) => !listed.has(String(p.id))).map((p) => ({ id: p.id, displayName: p.n, jersey: p.j, position: { abbreviation: p.p } }));
  const groups = [...(roster.athletes || [])];
  if (extra.length) groups.push({ position: "extra", items: extra });
  return groups
    .filter((g) => g.items && g.items.length)
    .map((g) => {
      const rows = [...g.items]
        .sort((a, b) => (a.position?.abbreviation || "").localeCompare(b.position?.abbreviation || "") || (+a.jersey || 0) - (+b.jersey || 0))
        .map((a) => {
          const st = statsById[a.id];
          const exp = lg === "nfl" ? (a.experience?.years != null ? (a.experience.years === 0 ? "Novato" : `${a.experience.years} anos`) : "") : a.experience?.displayValue || "";
          const inj = (a.injuries || []).length ? `<span class="tag">${esc(a.injuries[0].status || "lesão")}</span>` : "";
          const hl = highlightIds.has(String(a.id)) ? ' <span title="Destaque">★</span>' : "";
          return `<tr>
            <td>${esc(a.jersey || "")}</td>
            <td class="l"><a class="who" href="${playerHref(lg, a.id)}">${img(a.headshot?.href)}<span>${esc(a.displayName)}${hl}${inj}</span></a></td>
            <td class="l">${esc(a.position?.abbreviation || "")}</td>
            <td class="hide-sm">${esc(a.age || "")}</td>
            <td class="hide-sm">${esc(fmtHeight(a.displayHeight))}</td>
            <td class="hide-sm">${esc(fmtWeight(a.displayWeight).replace(/ (lbs|kg)$/, ""))}</td>
            <td class="l hide-sm">${esc(exp)}</td>
            <td class="l hide-sm">${esc(a.college?.shortName || "")}</td>
            <td class="stat">${esc(statLine(st))}</td>
          </tr>`;
        })
        .join("");
      return `<h3 style="margin-top:18px">${esc(GROUP_NAMES[g.position] || g.position)} · ${g.items.length}</h3>
        <div class="card roster scroll"><table><thead><tr><th>#</th><th class="l">Jogador</th><th class="l">Pos</th><th class="hide-sm">Idade</th><th class="hide-sm">Alt.</th><th class="hide-sm">Peso (${prefs.units === "metric" ? "kg" : "lb"})</th><th class="l hide-sm">${lg === "nfl" ? "Experiência" : "Ano"}</th><th class="l hide-sm">${lg === "nfl" ? "College" : ""}</th><th class="l">Temporada</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    })
    .join("");
}


// ------------------------------------------------------------------ Campo (formação)
// posições em % do campo. Ataque embaixo, defesa em cima, linha de scrimmage em 50%.
// Visto de trás do ataque: a esquerda da defesa fica no lado direito da tela.
const SPOTS = {
  lt: [36, 57], lg: [43, 57], c: [50, 57], rg: [57, 57], rt: [64, 57], te: [71, 58], te2: [29, 58],
  wr1: [7, 57], wr2: [93, 61], wr3: [82, 62], qb: [50, 73], rb: [40, 76], fb: [50, 66], rb2: [60, 76],
  // 4-3 / 4-2-5
  lde: [71, 43], ldt: [56, 43], rdt: [44, 43], rde: [29, 43], nt: [50, 43],
  slb: [69, 29], mlb: [50, 28], wlb: [31, 29], lb1: [59, 29], lb2: [41, 29],
  lilb: [58, 28], rilb: [42, 28],
  lcb: [92, 39], rcb: [8, 39], nb: [81, 34], ss: [64, 12], fs: [36, 12],
};
const SPOTS_34 = { lde: [64, 43], rde: [36, 43], slb: [77, 40], wlb: [23, 40] };
const POS_LABEL = { lt: "LT", lg: "LG", c: "C", rg: "RG", rt: "RT", te: "TE", te2: "TE", wr1: "WR", wr2: "WR", wr3: "WR", qb: "QB", rb: "RB", rb2: "RB", fb: "FB",
  lde: "DE", rde: "DE", ldt: "DT", rdt: "DT", nt: "NT", slb: "LB", mlb: "LB", wlb: "LB", lb1: "LB", lb2: "LB", lilb: "LB", rilb: "LB", lcb: "CB", rcb: "CB", nb: "NB", ss: "SS", fs: "FS",
  pk: "K", p: "P", ls: "LS", kr: "KR", pr: "PR", h: "H" };

async function fetchDepth(lg, id) {
  const key = `dc:${lg}:${id}`;
  // a ESPN nem sempre libera o depth chart para o navegador: usa a cópia da rotina e só tenta direto se faltar
  if (lg === "nfl" && !(key in state.rosters)) {
    try {
      state.depthNfl = state.depthNfl || (await load("depth-nfl"));
      const dc = state.depthNfl.teams?.[id];
      if (dc) state.rosters[key] = dc;
    } catch (e) { /* segue para a ESPN */ }
  }
  if (!(key in state.rosters)) {
    try {
      const slug = lg === "nfl" ? "nfl" : "college-football";
      const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/${slug}/teams/${encodeURIComponent(id)}/depthcharts`, { cache: "no-cache" });
      state.rosters[key] = r.ok ? await r.json() : null;
    } catch (e) { state.rosters[key] = null; }
  }
  return state.rosters[key];
}

// Monta {off, def, st} com {key: athleteId} e os nomes das formações
function formationFromDepth(dc) {
  const charts = dc?.depthchart || [];
  if (!charts.length) return null;
  const off = charts.find((c) => /WR|TE/.test(c.name));
  const def = charts.find((c) => /\d-\d|Nickel|Dime|D$/.test(c.name) && c !== off);
  const st = charts.find((c) => /Special/.test(c.name));
  if (!off || !def) return null;
  const first = (pos) => pos?.athletes?.[0]?.id && String(pos.athletes[0].id);
  const o = {};
  const wr = +(off.name.match(/(\d)\s*WR/)?.[1] || 3);
  const te = +(off.name.match(/(\d)\s*TE/)?.[1] || 1);
  const rbs = Math.max(0, 5 - wr - te);
  for (const [k, v] of Object.entries(off.positions)) {
    if (k === "fb" && rbs < 2) continue;
    if (/^wr\d$/.test(k) && +k.slice(2) > wr) continue;
    if (k === "wr") { v.athletes.slice(0, wr).forEach((a, i) => (o[`wr${i + 1}`] = String(a.id))); continue; }
    if (k === "te" && te >= 2) { o.te = first(v); o.te2 = v.athletes[1] && String(v.athletes[1].id); continue; }
    o[k] = first(v);
  }
  const m = def.name.match(/(\d)-(\d)/);
  const dl = m ? +m[1] : 4;
  const lb = m ? +m[2] : 3;
  const dbs = 11 - dl - lb;
  const d = {};
  for (const [k, v] of Object.entries(def.positions)) {
    if (k === "nb" && dbs < 5) continue;
    d[k] = first(v);
  }
  const s = {};
  if (st) for (const k of ["pk", "p", "ls", "kr", "pr"]) if (st.positions[k]) s[k] = first(st.positions[k]);
  return { off: o, def: d, st: s, offName: off.name, defName: def.name, wr, te, rbs, dl, lb, dbs, is34: dl === 3 };
}

// College: a ESPN não publica depth chart. Estima os titulares pela produção (11 personnel e nickel 4-2-5).
function formationFromRoster(roster, statsById) {
  const items = (roster.athletes || []).filter((g) => ["offense", "defense", "specialTeam"].includes(g.position)).flatMap((g) => g.items);
  // o roster de college da ESPN às vezes vem incompleto: junta quem tem estatística no time
  const known = new Set(items.map((a) => String(a.id)));
  Object.values(statsById).forEach((p) => {
    if (!known.has(String(p.id))) items.push({ id: p.id, displayName: p.n, jersey: p.j, position: { abbreviation: p.p } });
  });
  const byPos = (re) => items.filter((a) => re.test(a.position?.abbreviation || ""));
  const st = (a) => statsById[String(a.id)] || {};
  const top = (list, fn, n) => [...list].sort((a, b) => fn(st(b), b) - fn(st(a), a)).slice(0, n);
  const exp = (a) => a.experience?.years || 0;
  const used = new Set();
  const take = (list) => list.filter((a) => !used.has(a.id)).map((a) => (used.add(a.id), a));
  const o = {};
  const [qb] = take(top(byPos(/^QB$/), (x) => x.att || 0, 1));
  const [rb] = take(top(byPos(/^(RB|HB)$/), (x) => (x.car || 0) + (x.rec || 0), 1));
  const wrs = take(top(byPos(/^WR$/), (x) => (x.recyd || 0) + 1, 3));
  const [te] = take(top(byPos(/^TE$/), (x) => (x.recyd || 0) + 1, 1));
  const centers = byPos(/^C$/);
  const ol = take(top([...centers, ...byPos(/^(OL|OT|OG|T|G)$/)], (x, a) => (centers.includes(a) ? 100 : 0) + exp(a), 5));
  if (qb) o.qb = qb.id;
  if (rb) o.rb = rb.id;
  wrs.forEach((a, i) => (o[`wr${i + 1}`] = a.id));
  if (te) o.te = te.id;
  const olKeys = ["c", "lt", "rt", "lg", "rg"];
  ol.forEach((a, i) => (o[olKeys[i]] = a.id));
  const d = {};
  const dl = take(top(byPos(/^(DL|DE|DT|NT|EDGE)$/), defScore, 4));
  const ends = [...dl].sort((a, b) => (st(b).sacks || 0) - (st(a).sacks || 0));
  [["lde", ends[0]], ["rde", ends[1]], ["ldt", ends[2]], ["rdt", ends[3]]].forEach(([k, a]) => a && (d[k] = a.id));
  take(top(byPos(/^(LB|ILB|OLB|MLB)$/), defScore, 2)).forEach((a, i) => (d[`lb${i + 1}`] = a.id));
  const saf = take(top(byPos(/^(S|FS|SS)$/), defScore, 2));
  const cbs = take(top(byPos(/^(CB|DB)$/), defScore, 5 - saf.length));
  const safeties = [...saf, ...cbs.slice(3)];
  [["ss", safeties[0]], ["fs", safeties[1]]].forEach(([k, a]) => a && (d[k] = a.id));
  [["lcb", cbs[0]], ["rcb", cbs[1]], ["nb", cbs[2]]].forEach(([k, a]) => a && (d[k] = a.id));
  const s = {};
  const [k] = top(byPos(/^(PK|K)$/), (x) => x.fga || 0, 1);
  const [pt] = top(byPos(/^P$/), (x) => x.punts || 0, 1);
  if (k) s.pk = k.id;
  if (pt) s.p = pt.id;
  return { off: o, def: d, st: s, offName: "3WR 1TE", defName: "Nickel 4-2-5", wr: 3, te: 1, rbs: 1, dl: 4, lb: 2, dbs: 5, is34: false, estimated: true };
}


// ------------------------------------------------------------------ escolher formação
// Cada formação diz onde fica cada vaga e de qual grupo vem o jogador (o 1º, o 2º...).
// Os grupos são ordenados por "quem é mais titular": depth chart primeiro, depois produção na temporada.
const QB_UC = [50, 64], QB_GUN = [50, 72];
// a linha ofensiva fica sempre a mesma da formação base (cada um na sua posição)
const OL_SPOTS = [["lt", "base", 0, 36, 57, "LT"], ["lg", "base", 1, 43, 57, "LG"], ["c", "base", 2, 50, 57, "C"], ["rg", "base", 3, 57, 57, "RG"], ["rt", "base", 4, 64, 57, "RT"]];
const OFF_TPL = {
  "11-gun": { n: "Shotgun (11 personnel)", rbs: 1, te: 1, wr: 3, s: [["qb", "qb", 0, ...QB_GUN, "QB"], ["rb", "rb", 0, 41, 72, "RB"], ["te", "te", 0, 71, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr2", "wr", 1, 93, 61, "WR"], ["wr3", "wr", 2, 82, 62, "WR"]] },
  "11-ace": { n: "Singleback (11 personnel)", rbs: 1, te: 1, wr: 3, s: [["qb", "qb", 0, ...QB_UC, "QB"], ["rb", "rb", 0, 50, 77, "RB"], ["te", "te", 0, 71, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr2", "wr", 1, 93, 61, "WR"], ["wr3", "wr", 2, 82, 62, "WR"]] },
  "11-trips": { n: "Trips 3x1 (11 personnel)", rbs: 1, te: 1, wr: 3, s: [["qb", "qb", 0, ...QB_GUN, "QB"], ["rb", "rb", 0, 41, 72, "RB"], ["te", "te", 0, 71, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr2", "wr", 1, 93, 57, "WR"], ["wr3", "wr", 2, 83, 62, "WR"]] },
  "12-ace": { n: "Singleback 2 TE (12 personnel)", rbs: 1, te: 2, wr: 2, s: [["qb", "qb", 0, ...QB_UC, "QB"], ["rb", "rb", 0, 50, 77, "RB"], ["te", "te", 0, 71, 58, "TE"], ["te2", "te", 1, 29, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr2", "wr", 1, 93, 61, "WR"]] },
  "21-i": { n: "I-Formation (21 personnel)", rbs: 2, te: 1, wr: 2, s: [["qb", "qb", 0, ...QB_UC, "QB"], ["fb", "fb", 0, 50, 70, "FB"], ["rb", "rb", 0, 50, 79, "RB"], ["te", "te", 0, 71, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr2", "wr", 1, 93, 61, "WR"]] },
  "10-spread": { n: "Spread 2x2 (10 personnel)", rbs: 1, te: 0, wr: 4, s: [["qb", "qb", 0, ...QB_GUN, "QB"], ["rb", "rb", 0, 59, 72, "RB"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr4", "wr", 3, 19, 62, "WR"], ["wr3", "wr", 2, 81, 62, "WR"], ["wr2", "wr", 1, 93, 57, "WR"]] },
  "empty": { n: "Empty (11 personnel, 5 abertos)", rbs: 1, te: 1, wr: 3, s: [["qb", "qb", 0, ...QB_GUN, "QB"], ["wr1", "wr", 0, 7, 57, "WR"], ["rb", "rb", 0, 19, 62, "RB"], ["te", "te", 0, 71, 58, "TE"], ["wr3", "wr", 2, 82, 62, "WR"], ["wr2", "wr", 1, 93, 57, "WR"]] },
  "22-heavy": { n: "Heavy / goal line (22 personnel)", rbs: 2, te: 2, wr: 1, s: [["qb", "qb", 0, ...QB_UC, "QB"], ["fb", "fb", 0, 50, 70, "FB"], ["rb", "rb", 0, 50, 79, "RB"], ["te", "te", 0, 71, 58, "TE"], ["te2", "te", 1, 29, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"]] },
};
const DEF_TPL = {
  "43": { n: "4-3 base", dl: 4, lb: 3, dbs: 4, s: [["lde", "de", 0, 71, 43, "DE"], ["ldt", "dt", 0, 56, 43, "DT"], ["rdt", "dt", 1, 44, 43, "DT"], ["rde", "de", 1, 29, 43, "DE"], ["slb", "lb", 1, 69, 29, "LB"], ["mlb", "lb", 0, 50, 28, "MLB"], ["wlb", "lb", 2, 31, 29, "LB"], ["lcb", "cb", 0, 92, 39, "CB"], ["rcb", "cb", 1, 8, 39, "CB"], ["ss", "s", 0, 64, 14, "SS"], ["fs", "s", 1, 36, 12, "FS"]] },
  "34": { n: "3-4 base", dl: 3, lb: 4, dbs: 4, s: [["lde", "de", 0, 62, 43, "DE"], ["nt", "dt", 0, 50, 43, "NT"], ["rde", "de", 1, 38, 43, "DE"], ["lolb", "edge", 0, 76, 40, "OLB"], ["rolb", "edge", 1, 24, 40, "OLB"], ["lilb", "lb", 0, 57, 28, "ILB"], ["rilb", "lb", 1, 43, 28, "ILB"], ["lcb", "cb", 0, 92, 39, "CB"], ["rcb", "cb", 1, 8, 39, "CB"], ["ss", "s", 0, 64, 14, "SS"], ["fs", "s", 1, 36, 12, "FS"]] },
  "nickel": { n: "Nickel 4-2-5", dl: 4, lb: 2, dbs: 5, s: [["lde", "de", 0, 71, 43, "DE"], ["ldt", "dt", 0, 56, 43, "DT"], ["rdt", "dt", 1, 44, 43, "DT"], ["rde", "de", 1, 29, 43, "DE"], ["lb1", "lb", 0, 58, 29, "LB"], ["lb2", "lb", 1, 42, 29, "LB"], ["lcb", "cb", 0, 92, 39, "CB"], ["rcb", "cb", 1, 8, 39, "CB"], ["nb", "cb", 2, 81, 34, "NB"], ["ss", "s", 0, 64, 14, "SS"], ["fs", "s", 1, 36, 12, "FS"]] },
  "dime": { n: "Dime 4-1-6", dl: 4, lb: 1, dbs: 6, s: [["lde", "de", 0, 71, 43, "DE"], ["ldt", "dt", 0, 56, 43, "DT"], ["rdt", "dt", 1, 44, 43, "DT"], ["rde", "de", 1, 29, 43, "DE"], ["mlb", "lb", 0, 50, 29, "LB"], ["lcb", "cb", 0, 92, 39, "CB"], ["rcb", "cb", 1, 8, 39, "CB"], ["nb", "cb", 2, 81, 34, "NB"], ["db", "cb", 3, 19, 34, "DB"], ["ss", "s", 0, 64, 12, "S"], ["fs", "s", 1, 36, 12, "S"]] },
  "335": { n: "3-3-5 stack", dl: 3, lb: 3, dbs: 5, s: [["lde", "de", 0, 62, 43, "DE"], ["nt", "dt", 0, 50, 43, "NT"], ["rde", "de", 1, 38, 43, "DE"], ["lb1", "lb", 0, 62, 30, "LB"], ["lb2", "lb", 1, 50, 30, "LB"], ["lb3", "lb", 2, 38, 30, "LB"], ["lcb", "cb", 0, 92, 39, "CB"], ["rcb", "cb", 1, 8, 39, "CB"], ["nb", "cb", 2, 81, 34, "NB"], ["ss", "s", 0, 64, 14, "S"], ["fs", "s", 1, 36, 12, "S"]] },
};
const POOL_OF = { qb: "qb", rb: "rb", hb: "rb", fb: "fb", wr: "wr", wr1: "wr", wr2: "wr", wr3: "wr", te: "te", lt: "ol", lg: "ol", c: "ol", rg: "ol", rt: "ol",
  lde: "de", rde: "de", de: "de", ldt: "dt", rdt: "dt", dt: "dt", nt: "dt", slb: "lb", mlb: "lb", wlb: "lb", lilb: "lb", rilb: "lb", lb: "lb", lolb: "edge", rolb: "edge", olb: "edge",
  lcb: "cb", rcb: "cb", cb: "cb", nb: "cb", ss: "s", fs: "s", s: "s" };
const ROSTER_POOL = { QB: "qb", RB: "rb", HB: "rb", FB: "fb", WR: "wr", TE: "te", OT: "ol", T: "ol", OG: "ol", G: "ol", C: "ol", OL: "ol",
  DE: "de", EDGE: "de", DT: "dt", NT: "dt", DL: "dt", LB: "lb", ILB: "lb", MLB: "lb", OLB: "edge", CB: "cb", DB: "cb", S: "s", SS: "s", FS: "s" };
function buildPools(depth, roster, statsById, base) {
  const pools = {};
  const add = (pool, id) => { if (!id) return; const p = (pools[pool] = pools[pool] || []); if (!p.includes(String(id))) p.push(String(id)); };
  // 1) titulares da formação base (na ordem das vagas)
  const keyPool = (k) => POOL_OF[k] || POOL_OF[k.replace(/\d+$/, "")];
  [...Object.entries(base.off), ...Object.entries(base.def)].forEach(([k, id]) => keyPool(k) && add(keyPool(k), id));
  // 2) o resto do depth chart, por ordem de profundidade
  const ranked = [];
  (depth?.depthchart || []).forEach((c) => Object.entries(c.positions || {}).forEach(([k, v]) => (v.athletes || []).forEach((a, i) => keyPool(k) && ranked.push([i, keyPool(k), a.id]))));
  ranked.sort((a, b) => a[0] - b[0]).forEach(([, p, id]) => add(p, id));
  // 3) o elenco, pela produção na temporada
  const st = (a) => statsById[String(a.id)] || {};
  const items = (roster?.athletes || []).flatMap((g) => g.items || []);
  Object.values(statsById).forEach((p) => items.push({ id: p.id, position: { abbreviation: p.p } }));
  items.map((a) => [a, ROSTER_POOL[a.position?.abbreviation]]).filter(([, p]) => p)
    .sort(([a], [b]) => offScore(st(b)) + defScore(st(b)) - offScore(st(a)) - defScore(st(a)) || (b.experience?.years || 0) - (a.experience?.years || 0))
    .forEach(([a, p]) => add(p, a.id));
  // edge rusher pode vir do grupo de DE e vice-versa
  pools.edge = [...(pools.edge || []), ...(pools.de || [])].filter((v, i, arr) => arr.indexOf(v) === i);
  pools.de = [...(pools.de || []), ...(pools.dt || []).slice(2)].filter((v, i, arr) => arr.indexOf(v) === i);
  pools.fb = [...(pools.fb || []), ...(pools.rb || []).slice(1), ...(pools.te || []).slice(1)].filter((v, i, arr) => arr.indexOf(v) === i);
  return pools;
}
function applyTemplates(base, pools, offKey, defKey) {
  const f = { ...base, spots: {}, labels: {} };
  const fill = (tpl) => {
    const used = new Set();
    const out = {};
    // vagas do mesmo grupo são preenchidas na ordem (1º, 2º, ...), cada jogador uma vez só
    [...tpl].sort((a, b) => a[2] - b[2]).forEach(([key, pool, , x, y, label]) => {
      const id = pool === "base" ? base.off[key] && String(base.off[key]) : (pools[pool] || []).find((v) => !used.has(v));
      if (!id) return;
      used.add(id);
      out[key] = id;
      f.spots[key] = [x, y];
      f.labels[key] = label;
    });
    return out;
  };
  if (offKey && OFF_TPL[offKey]) {
    const t = OFF_TPL[offKey];
    f.off = fill([...OL_SPOTS, ...t.s]);
    Object.assign(f, { offName: t.n, rbs: t.rbs, te: t.te, wr: t.wr });
  }
  if (defKey && DEF_TPL[defKey]) {
    const t = DEF_TPL[defKey];
    f.def = fill(t.s);
    Object.assign(f, { defName: t.n, dl: t.dl, lb: t.lb, dbs: t.dbs, is34: false });
  }
  return f;
}

function formationText(f) {
  const personnel = `${f.rbs}${f.te}`;
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const offTxt = `<b>${personnel} personnel</b> <span class="muted">(${esc(f.offName)})</span><br><span class="small">${plural(f.rbs, "running back", "running backs")}, ${plural(f.te, "tight end", "tight ends")} e ${plural(f.wr, "wide receiver", "wide receivers")}.</span>`;
  let defName = `${f.dl}-${f.lb}`;
  if (f.dbs === 5) defName = `Nickel ${f.dl}-${f.lb}-5`;
  if (f.dbs === 6) defName = `Dime ${f.dl}-${f.lb}-6`;
  const defTxt = `<b>${esc(defName)}</b> <span class="muted">(${esc(f.defName)})</span><br><span class="small">${f.dl} na linha defensiva, ${f.lb} linebackers e ${f.dbs} defensive backs.</span>`;
  return { offTxt, defTxt };
}

// Celular: abre a linha ofensiva e desce quem ficaria por cima de outro jogador
const OL_PHONE = { lt: 26, lg: 38, c: 50, rg: 62, rt: 74 };
function phoneOffense(keys, spot) {
  const out = {}, placed = [];
  const free = ([x, y]) => placed.every(([a, b]) => Math.abs(a - x) >= 11.5 || Math.abs(b - y) >= 11);
  keys.filter((k) => OL_PHONE[k]).forEach((k) => placed.push((out[k] = [OL_PHONE[k], 57])));
  const X = { te: 87, te2: 13, wr1: 7, wr2: 93 };
  keys.filter((k) => !OL_PHONE[k]).map((k) => [k, spot(k) || [50, 85]]).sort((a, b) => a[1][1] - b[1][1]).forEach(([k, [x, y]]) => {
    const p = [X[k] ?? x, y];
    while (!free(p) && p[1] < 92) p[1] += 1;
    placed.push((out[k] = p));
  });
  return (k) => out[k];
}
function fieldHTML(lg, f, info) {
  const dot = (key, id, side, pos) => {
    if (!id) return "";
    const a = info(id);
    const last = (a.name || "").split(" ").slice(1).join(" ") || a.name || "";
    const style = pos ? `left:${pos[0]}%;top:${pos[1]}%` : "";
    return `<button class="dot ${side}" data-id="${esc(id)}" style="${style}" title="${esc(a.name)}">
      <span class="ring"><img src="${headshot(lg, esc(id))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"></span>
      <span class="plabel">${esc(f.labels?.[key] || POS_LABEL[key] || key.toUpperCase())}${a.jersey ? " #" + esc(a.jersey) : ""}</span>
      <span class="nm">${esc(last)}</span></button>`;
  };
  const spot = (k) => f.spots?.[k] || (f.is34 && SPOTS_34[k]) || SPOTS[k];
  const offSpot = isPhone() ? phoneOffense(Object.keys(f.off).filter((k) => f.off[k]), spot) : spot;
  const extra = Object.keys(f.def).filter((k) => !spot(k));
  const offDots = Object.entries(f.off).map(([k, id]) => dot(k, id, "off", offSpot(k) || [50, 85])).join("");
  const defDots = Object.entries(f.def).map(([k, id]) => dot(k, id, "def", spot(k) || [20 + extra.indexOf(k) * 15, 26])).join("");
  const stDots = Object.entries(f.st).map(([k, id]) => dot(k, id, "off", null)).join("");
  return `<div class="field" id="field">
      <span class="side-tag" style="top:8px">Defesa</span><span class="side-tag" style="bottom:8px">Ataque</span>
      ${defDots}${offDots}
    </div>
    ${stDots ? `<div class="side-label">Special teams</div><div class="st-row">${stDots}</div>` : ""}`;
}

// fundo escurecido atrás de um card flutuante; clicar nele fecha o card
function dimBackground(onClose) {
  const d = document.createElement("div");
  d.className = "dim";
  d.addEventListener("click", (e) => { e.stopPropagation(); onClose(); });
  document.body.appendChild(d);
  document.body.classList.add("no-scroll");
  return () => { d.remove(); if (!document.querySelector(".dim")) document.body.classList.remove("no-scroll"); };
}
const isPhone = () => matchMedia("(max-width: 720px)").matches;

function bindField(lg, container, info) {
  let pop = null, undim = null;
  const close = () => { if (pop) { pop.remove(); pop = null; } undim?.(); undim = null; container.querySelectorAll(".dot.sel").forEach((d) => d.classList.remove("sel")); };
  container.querySelectorAll(".dot").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const wasSel = b.classList.contains("sel");
      close();
      if (wasSel) return;
      b.classList.add("sel");
      const a = info(b.dataset.id);
      pop = document.createElement("div");
      pop.className = "pop";
      const bio = [a.pos, a.age ? `${a.age} anos` : "", fmtHeight(a.height), fmtWeight(a.weight), a.exp].filter(Boolean).join(" · ");
      pop.innerHTML = `<div class="pop-x"><button class="x" aria-label="Fechar">×</button></div>
        <div class="head"><img src="${headshot(lg, esc(b.dataset.id))}" alt="" onerror="this.style.visibility='hidden'"><div><b>${esc(a.name)}</b><span class="bio">${a.jersey ? "#" + esc(a.jersey) + " · " : ""}${esc(bio)}</span></div></div>
        <div class="st">${esc(statLine(a.stats)) || '<span class="muted">Sem estatísticas na temporada.</span>'}</div>
        <p style="margin:8px 0 0"><a class="btn small" href="${playerHref(lg, b.dataset.id)}">Ver página do jogador</a></p>`;
      pop.addEventListener("click", (ev) => ev.stopPropagation());
      pop.querySelector(".x").addEventListener("click", close);
      if (isPhone()) {
        // no celular vira um card no meio da tela, com o fundo escurecido
        pop.classList.add("modal");
        document.body.appendChild(pop);
        undim = dimBackground(close);
        return;
      }
      const host = b.closest(".field") || b.closest(".st-row").parentElement;
      host.style.position = "relative";
      host.appendChild(pop);
      const hr = host.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      let left = br.left - hr.left + br.width / 2 - 135;
      left = Math.max(6, Math.min(left, hr.width - 276));
      let top = br.bottom - hr.top + 6;
      if (top + 170 > hr.height && br.top - hr.top > 180) top = br.top - hr.top - pop.offsetHeight - 6;
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    })
  );
  document.addEventListener("click", (e) => { if (pop && !pop.contains(e.target)) close(); });
}


// ------------------------------------------------------------------ Calendário do time
// Todos os jogos da temporada (regular + pós-temporada). Mostra poucos antes e depois do jogo atual;
// os botões abrem o resto. O placar ao vivo vem do placar que o site já atualiza sozinho.
async function loadTeamSchedule(lg, id, here) {
  const slug = lg === "cfb" ? "college-football" : "nfl";
  const season = state[lg].season;
  const base = `${ESPN_SITE}/${slug}/teams/${encodeURIComponent(id)}/schedule?season=${encodeURIComponent(season)}`;
  const [reg, post] = await Promise.all([espn(`${base}&seasontype=2`).catch(() => null), espn(`${base}&seasontype=3`).catch(() => null)]);
  if (location.hash !== here) return;
  const el = document.getElementById("schedule");
  if (!el) return;
  const seen = new Set();
  const events = [...(reg?.events || []), ...(post?.events || [])].filter((e) => !seen.has(e.id) && seen.add(e.id)).sort((a, b) => new Date(a.date) - new Date(b.date));
  if (!events.length) { el.innerHTML = '<p class="muted">Não consegui carregar os jogos agora.</p>'; return; }
  state.teamSched = { lg, id, events };
  drawTeamSchedule();
}
function drawTeamSchedule() {
  const el = document.getElementById("schedule");
  const S = state.teamSched;
  if (!el || !S) return;
  const { lg, id, events } = S;
  // placar mais novo (ao vivo) do placar geral do site
  const live = {};
  [...(state.nfl?.games || []), ...(lg === "cfb" ? recentCfb() : [])].forEach((g) => (live[g.id] = g));
  const sc = (x) => (x == null ? "" : typeof x === "object" ? x.displayValue ?? "" : x);
  const rows = events.map((e) => {
    const c = e.competitions?.[0] || {};
    const me = c.competitors?.find((x) => x.team?.id === id) || {};
    const op = c.competitors?.find((x) => x.team?.id !== id) || {};
    const g = live[e.id];
    const st = g?.state || c.status?.type?.state || "pre";
    let myScore = sc(me.score), opScore = sc(op.score), win = me.winner;
    if (g) {
      const gm = g.teams.find((t) => t.id === id), go = g.teams.find((t) => t.id !== id);
      if (gm && go) { myScore = gm.score; opScore = go.score; win = gm.winner; }
    }
    return { e, c, me, op, st, myScore, opScore, win, status: g?.status || c.status?.type?.shortDetail || "" };
  });
  const liveIdx = rows.findIndex((r) => r.st === "in");
  const nextIdx = rows.findIndex((r) => r.st === "pre");
  const pivot = liveIdx >= 0 ? liveIdx : nextIdx >= 0 ? nextIdx : rows.length;
  S.before = S.before ?? 3;
  S.after = S.after ?? 3;
  const from = Math.max(0, pivot - S.before);
  const to = Math.min(rows.length, pivot + (liveIdx >= 0 ? 1 : 0) + S.after);
  let rec = { w: 0, l: 0, t: 0 };
  const line = (r, i) => {
    const { e, c, op, st } = r;
    const d = new Date(e.date);
    const when = d.toLocaleDateString("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "");
    const tag = e.seasonType?.type === 3 ? (c.notes?.[0]?.headline || "Pós-temporada").replace(/ Presented by .*/, "") : lg === "nfl" && e.week?.number ? `Semana ${e.week.number}` : e.week?.number ? `Semana ${e.week.number}` : "";
    const where = op.homeAway === "home" ? "@" : c.neutralSite ? "x" : "vs";
    const opT = op.team || {};
    const logo = opT.logos?.[0]?.href || opT.logo || "";
    const rank = op.curatedRank?.current && op.curatedRank.current < 99 ? `<span class="muted small">#${op.curatedRank.current}</span> ` : "";
    let res;
    if (st === "post") {
      const r2 = r.win ? "V" : r.win === false && r.myScore !== r.opScore ? "D" : "E";
      res = `<span class="res ${r2 === "V" ? "w" : r2 === "D" ? "l" : ""}">${r2}</span> <b>${esc(r.myScore)}-${esc(r.opScore)}</b>`;
    } else if (st === "in") {
      res = `<span class="live">AO VIVO</span> <b>${esc(r.myScore)}-${esc(r.opScore)}</b> <span class="muted small">${esc(r.status)}</span>`;
    } else {
      const tbd = c.status?.type?.detail?.includes("TBD") || e.timeValid === false;
      res = `<span class="muted">${tbd ? "horário a definir" : esc(d.toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }))}</span>${c.broadcasts?.[0]?.media?.shortName ? ` <span class="muted small">· ${esc(c.broadcasts[0].media.shortName)}</span>` : ""}`;
    }
    return `<a class="sched-row ${st === "in" ? "is-live" : ""} ${i === pivot && st === "pre" ? "is-next" : ""}" href="${gameHref(lg, e.id)}">
      <span class="sd"><span class="small muted">${esc(tag)}</span><span>${esc(when)}</span></span>
      <span class="so"><span class="muted small">${where}</span> ${logo ? `<img src="${esc(logo)}" alt="" loading="lazy">` : ""}${rank}${esc(opT.shortDisplayName || opT.displayName || opT.abbreviation || "")}</span>
      <span class="sr">${res}</span></a>`;
  };
  rows.forEach((r) => { if (r.st === "post") { if (r.win) rec.w++; else if (r.myScore === r.opScore) rec.t++; else rec.l++; } });
  const hidBefore = from, hidAfter = rows.length - to;
  el.innerHTML = `<div class="card sched">
    <p class="muted small sched-sum">${rows.length} jogos · campanha nestes jogos ${rec.w}-${rec.l}${rec.t ? "-" + rec.t : ""}</p>
    ${hidBefore ? `<button class="btn small sched-more" data-m="before">Mostrar jogos anteriores (${hidBefore})</button>` : S.before > 3 ? `<button class="btn small sched-more" data-m="before-less">Esconder jogos anteriores</button>` : ""}
    ${rows.slice(from, to).map((r, k) => line(r, from + k)).join("") || '<p class="muted">Nenhum jogo.</p>'}
    ${hidAfter ? `<button class="btn small sched-more" data-m="after">Mostrar próximos jogos (${hidAfter})</button>` : S.after > 3 ? `<button class="btn small sched-more" data-m="after-less">Esconder próximos jogos</button>` : ""}
  </div>`;
  el.querySelectorAll(".sched-more").forEach((b) => b.addEventListener("click", () => {
    const m = b.dataset.m;
    if (m === "before") S.before = 99; else if (m === "after") S.after = 99; else if (m === "before-less") S.before = 3; else S.after = 3;
    drawTeamSchedule();
  }));
}

async function renderTeam(lg, id) {
  if (state.teamSched?.id !== id) state.teamSched = null;
  const d = state[lg];
  const t = allTeams(lg).find((x) => x.id === id);
  if (!t) {
    app.innerHTML = `<p class="muted">Time não encontrado.</p>`;
    return;
  }
  let rankTxt = "";
  if (lg === "cfb") {
    const r = (d.rankings.cfp?.teams || []).find((x) => x.id === id) || (d.rankings.ap?.teams || []).find((x) => x.id === id);
    if (r) rankTxt = `#${r.rank}`;
  }
  const facts = [
    ["Campanha", t.record],
    [lg === "nfl" ? "Divisão" : "Conferência", lg === "nfl" ? t.div : t.conf],
    ["Pontos feitos", t.pf],
    ["Pontos sofridos", t.pa],
    ["Saldo", t.diff],
    ["Sequência", t.streak],
  ];
  if (lg === "nfl" && t.seed && +t.seed <= 7) facts.unshift(["Seed", t.seed]);
  if (rankTxt) facts.unshift(["Ranking", rankTxt]);
  app.innerHTML = `
    <div class="team-head" style="--team:${teamColor(lg, t)}">
      ${img(t.logo)}
      <div><h1>${esc(t.name)}</h1>
        <div class="muted">${esc(lg === "nfl" ? t.division : t.conference)}</div>
        <div class="facts">${facts.filter(([, v]) => v).map(([k, v]) => `<div class="fact"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join("")}
          <div class="ir-wrap"><button class="ir-btn" id="ir-btn" title="Injury report: jogadores lesionados">IR <span id="ir-count"></span></button><div class="ir-pop modal" id="ir-pop" hidden><div class="modal-head"><h3>Injury report</h3><button class="x" aria-label="Fechar">×</button></div><div class="modal-body" id="injuries"><p class="muted">Carregando lesões…</p></div></div></div>
        </div>
        ${teamOddsLine(lg, id)}
        <div class="stadium" id="stadium"></div>
        <a class="btn small tx-link" href="#/transferencias/${lg === "cfb" ? "cfb/" : ""}${esc(id)}">${lg === "cfb" ? "Transfer portal" : "Transferências"}</a>
        ${lg === "nfl" ? `<a class="btn small tx-link" href="#/draft/ultimo/${esc(id)}">Draft</a>` : ""}
      </div>
      ${followHTML(`${lg}:${id}`)}
    </div>
    ${panelHTML(`${lg}:${id}`)}
    ${secOpen("schedule", "Jogos da temporada")}<div id="schedule"><p class="muted">Carregando jogos…</p></div></details>
    ${secOpen("coaches", "Comissão técnica")}<div id="coaches"><p class="muted">Carregando…</p></div></details>
    ${lg === "nfl" ? `${secOpen("cap", "Salary cap")}<div id="cap"><p class="muted">Carregando…</p></div></details>` : ""}
    ${secOpen("highlights", "Destaques do elenco")}<div id="highlights"><p class="muted">Carregando jogadores…</p></div></details>
    ${secOpen("roster", "Elenco")}
    <div class="seg" id="roster-view"><button data-v="campo" class="${state.rosterView === "campo" ? "on" : ""}">Campo</button><button data-v="lista" class="${state.rosterView === "lista" ? "on" : ""}">Lista completa</button></div>
    <div id="roster"><p class="muted">Carregando elenco…</p></div></details>`;
  app.querySelectorAll("details.sec").forEach((d) => d.addEventListener("toggle", () => {
    const c = (state.closedSecs = state.closedSecs || new Set());
    if (d.open) c.delete(d.dataset.sec); else c.add(d.dataset.sec);
  }));
  const irBtn = document.getElementById("ir-btn");
  const irPop = document.getElementById("ir-pop");
  let undim = null;
  const closeIR = () => { irPop.hidden = true; undim?.(); undim = null; };
  irBtn.addEventListener("click", (e) => { e.stopPropagation(); if (irPop.hidden) { irPop.hidden = false; undim = dimBackground(closeIR); } else closeIR(); });
  irPop.querySelector(".x").addEventListener("click", closeIR);
  irPop.addEventListener("click", (e) => e.stopPropagation());
  window.addEventListener("hashchange", closeIR, { once: true });
  if (lg === "nfl") fillCap(id, location.hash);
  loadTeamSchedule(lg, id, location.hash);
  loadStadiums().then((st) => {
    const v = st[lg]?.[id];
    const el = document.getElementById("stadium");
    if (!v || !el || !v.name) return;
    const bits = [v.city, v.capacity ? `${num(v.capacity)} lugares` : "", v.grass === true ? "grama natural" : v.grass === false ? "grama sintética" : "", v.indoor === true ? "coberto" : v.indoor === false ? "a céu aberto" : ""].filter(Boolean);
    el.innerHTML = `<span class="muted">Estádio:</span> <b>${esc(v.name)}</b> <span class="muted">· ${esc(bits.join(" · "))}</span>`;
  });
  app.querySelectorAll("#roster-view button").forEach((b) => b.addEventListener("click", () => {
    state.rosterView = b.dataset.v;
    app.querySelectorAll("#roster-view button").forEach((x) => x.classList.toggle("on", x === b));
    drawRoster();
  }));
  paintNotices();

  loadCoaches().then((co) => {
    const el = document.getElementById("coaches");
    if (el && location.hash === `#/time/${lg}/${id}`) el.innerHTML = coachesHTML(lg, id, co);
  });
  let players = [];
  try { players = await loadPlayers(lg); } catch (e) { /* sem estatísticas */ }
  if (location.hash !== `#/time/${lg}/${id}`) return;
  const h = teamHighlights(players, id);
  const hlIds = new Set([...h.offense, ...h.defense, ...(h.special ? [h.special] : [])].map((p) => String(p.id)));
  document.getElementById("highlights").innerHTML = players.length
    ? `<div class="side-label">Ataque</div><div class="grid three">${h.offense.map((p) => playerCard(lg, p, p.p || "Ataque")).join("") || '<p class="muted">Sem dados.</p>'}</div>
       <div class="side-label">Defesa</div><div class="grid three">${h.defense.map((p) => playerCard(lg, p, p.p || "Defesa")).join("") || '<p class="muted">Sem dados.</p>'}</div>
       ${h.special ? `<div class="side-label">Special teams</div><div class="grid three">${playerCard(lg, h.special, h.special.why)}</div>` : ""}`
    : '<p class="muted">Estatísticas indisponíveis.</p>';

  const statsById = Object.fromEntries(players.filter((p) => p.t === id).map((p) => [String(p.id), p]));
  let roster, depth;
  try {
    [roster, depth] = await Promise.all([fetchRoster(lg, id), lg === "nfl" ? fetchDepth(lg, id) : Promise.resolve(null)]);
  } catch (e) {
    document.getElementById("roster").innerHTML = '<p class="muted">Não consegui carregar o elenco agora. Tente o botão Atualizar.</p>';
    document.getElementById("injuries").innerHTML = '<p class="muted">Não consegui carregar as lesões agora.</p>';
    return;
  }
  if (location.hash !== `#/time/${lg}/${id}`) return;
  fetchLeagueInjuries(lg).then((league) => {
    const el = document.getElementById("injuries");
    if (el && location.hash === `#/time/${lg}/${id}`) {
      el.innerHTML = injuryHTML(lg, id, roster, depth, statsById, league);
      const n = el.querySelectorAll("tbody tr").length;
      const cnt = document.getElementById("ir-count");
      if (cnt) cnt.textContent = n ? String(n) : "";
    }
  });
  const people = {};
  (roster.athletes || []).forEach((g) => g.items.forEach((a) => (people[String(a.id)] = a)));
  // depth chart pode citar jogadores fora do roster atual
  (depth?.depthchart || []).forEach((c) => Object.values(c.positions).forEach((p) => p.athletes.forEach((a) => {
    if (!people[String(a.id)]) people[String(a.id)] = { id: a.id, displayName: a.displayName, jersey: a.jersey, position: p.position };
  })));
  const info = (aid) => {
    const a = people[String(aid)] || {};
    const st = statsById[String(aid)];
    const exp = lg === "nfl" ? (a.experience?.years != null ? (a.experience.years === 0 ? "novato" : `${a.experience.years}º ano na liga`) : "") : a.experience?.displayValue || "";
    return { name: a.displayName || st?.n || "", jersey: a.jersey, pos: a.position?.abbreviation || st?.p, age: a.age, height: a.displayHeight, weight: a.displayWeight, exp, stats: st };
  };
  function drawRoster() {
    const box = document.getElementById("roster");
    if (!box || !roster) return;
    if (state.rosterView === "lista") {
      box.innerHTML = rosterHTML(lg, roster, statsById, hlIds);
      return;
    }
    const base = formationFromDepth(depth) || formationFromRoster(roster, statsById);
    const pools = buildPools(depth, roster, statsById, base);
    const f = applyTemplates(base, pools, state.offTpl, state.defTpl);
    const t2 = formationText(f);
    const opt = (obj, cur) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === cur ? "selected" : ""}>${esc(v.n)}</option>`).join("");
    box.innerHTML = `<div class="form-pick">
        <label>Ataque <select id="off-tpl"><option value="">Base do time (${esc(base.offName)})</option>${opt(OFF_TPL, state.offTpl)}</select></label>
        <label>Defesa <select id="def-tpl"><option value="">Base do time (${esc(base.defName)})</option>${opt(DEF_TPL, state.defTpl)}</select></label>
      </div>
      <div class="formation-head"><div class="card"><h3>Ataque</h3>${t2.offTxt}</div><div class="card"><h3>Defesa</h3>${t2.defTxt}</div></div>
      ${f.estimated ? '<p class="legend" style="margin-top:0">Titulares estimados pela produção na temporada.</p>' : ''}
      ${fieldHTML(lg, f, info)}`;
    bindField(lg, box, info);
    box.querySelector("#off-tpl").addEventListener("change", (e) => { state.offTpl = e.target.value; drawRoster(); });
    box.querySelector("#def-tpl").addEventListener("change", (e) => { state.defTpl = e.target.value; drawRoster(); });
  }
  drawRoster();
}

// ------------------------------------------------------------------ Formação dos dois times na página do jogo
async function fillLineup(lg, tid, el, here) {
  try {
    const players = await loadPlayers(lg).catch(() => []);
    const statsById = Object.fromEntries(players.filter((p) => p.t === tid).map((p) => [String(p.id), p]));
    const [roster, depth] = await Promise.all([fetchRoster(lg, tid), lg === "nfl" ? fetchDepth(lg, tid) : Promise.resolve(null)]);
    if (location.hash !== here || !el.isConnected) return;
    const people = {};
    (roster.athletes || []).forEach((g) => g.items.forEach((a) => (people[String(a.id)] = a)));
    (depth?.depthchart || []).forEach((c) => Object.values(c.positions).forEach((p) => p.athletes.forEach((a) => {
      if (!people[String(a.id)]) people[String(a.id)] = { id: a.id, displayName: a.displayName, jersey: a.jersey, position: p.position };
    })));
    const info = (aid) => {
      const a = people[String(aid)] || {};
      const st = statsById[String(aid)];
      const exp = lg === "nfl" ? (a.experience?.years != null ? (a.experience.years === 0 ? "novato" : `${a.experience.years}º ano na liga`) : "") : a.experience?.displayValue || "";
      return { name: a.displayName || st?.n || "", jersey: a.jersey, pos: a.position?.abbreviation || st?.p, age: a.age, height: a.displayHeight, weight: a.displayWeight, exp, stats: st };
    };
    const base = formationFromDepth(depth) || formationFromRoster(roster, statsById);
    const f = applyTemplates(base, buildPools(depth, roster, statsById, base), "", "");
    const t2 = formationText(f);
    el.innerHTML = `<div class="formation-head"><div class="card"><h3>Ataque · ${esc(base.offName || "")}</h3>${t2.offTxt}</div><div class="card"><h3>Defesa · ${esc(base.defName || "")}</h3>${t2.defTxt}</div></div>${fieldHTML(lg, f, info)}`;
    bindField(lg, el, info);
  } catch (e) {
    el.innerHTML = '<p class="muted">Não consegui carregar a formação deste time agora.</p>';
  }
}
function lineupsHTML(lg, away, home) {
  const blk = (c) => `<details class="bgroup lineup" data-tid="${esc(c.team.id)}"><summary><h3>${img(c.team.logo || c.team.logos?.[0]?.href, "", "dlogo")} ${esc(c.team.displayName || c.team.abbreviation)}</h3></summary><div class="lineup-body"><p class="muted small">Carregando…</p></div></details>`;
  return `<details class="sec" open><summary><h2>Formações</h2></summary>
    <p class="muted small">${lg === "nfl" ? "Titulares pelo depth chart, não é a escalação oficial do dia." : "Titulares estimados pela produção na temporada."}</p>
    ${blk(away)}${blk(home)}</details>`;
}

// ------------------------------------------------------------------ Injury report
// Lesões: status vem do roster da ESPN (campo injuries) e as notas vêm do relatório da liga.
// Ordem: titulares primeiro, e entre eles as posições que mais pesam (QB no topo).
const POS_W = { QB: 100, DE: 72, EDGE: 72, OLB: 70, OT: 66, T: 66, LT: 66, WR: 64, CB: 62, RB: 56, DT: 54, NT: 50, TE: 52, S: 52, FS: 52, SS: 52, LB: 50, ILB: 50, MLB: 50, G: 42, OG: 42, C: 44, OL: 42, DL: 50, DB: 50, K: 34, PK: 34, P: 24, LS: 6 };
const STARTER_SLOTS = { QB: 1, RB: 1, WR: 3, TE: 1, DE: 2, DT: 2, LB: 3, CB: 2, S: 2, K: 1, P: 1 };
const posGroup = (p) => ({ OLB: "LB", ILB: "LB", MLB: "LB", EDGE: "DE", NT: "DT", FS: "S", SS: "S", PK: "K" }[p] || p);
const INJ_STATUS = {
  "Injured Reserve": ["Injured Reserve (IR)", "out", 5], "Out": ["Out", "out", 4], "Doubtful": ["Doubtful", "doubt", 3],
  "Questionable": ["Questionable", "q", 2], "Physically Unable to Perform": ["PUP", "out", 4], "Suspension": ["Suspended", "out", 4],
  "Day-To-Day": ["Day-to-day", "q", 1], "Probable": ["Probable", "q", 1],
};
async function fetchLeagueInjuries(lg) {
  const key = `inj:${lg}`;
  if (!(key in state.rosters)) {
    try {
      const d = await espn(`${ESPN_SITE}/${lg === "nfl" ? "nfl" : "college-football"}/injuries`);
      const map = {};
      (d.injuries || []).forEach((t) => (t.injuries || []).forEach((i) => {
        const aid = (i.athlete?.links?.[0]?.href || "").match(/\/id\/(\d+)/)?.[1];
        if (aid && i.status !== "Active") map[aid] = { ...i, teamId: String(t.id) };
      }));
      state.rosters[key] = map;
    } catch (e) { state.rosters[key] = {}; }
  }
  return state.rosters[key];
}
function injuryHTML(lg, id, roster, depth, statsById, league) {
  const rows = {};
  (roster.athletes || []).forEach((g) => g.items.forEach((a) => {
    const inj = a.injuries?.[0];
    if (inj && inj.status && inj.status !== "Active") rows[String(a.id)] = { id: String(a.id), name: a.displayName, pos: a.position?.abbreviation || "", status: inj.status, date: inj.date };
  }));
  Object.entries(league).forEach(([aid, i]) => {
    if (i.teamId !== String(id)) return;
    const r = rows[aid] || (rows[aid] = { id: aid, name: i.athlete.displayName, pos: i.athlete.position?.abbreviation || "", status: i.status, date: i.date });
    r.note = i.shortComment;
    if (!r.status) r.status = i.status;
  });
  const list = Object.values(rows);
  if (!list.length) {
    return lg === "cfb"
      ? '<p class="muted">Sem lesões publicadas.</p>'
      : '<p class="muted">Nenhum jogador listado como lesionado.</p>';
  }
  // titulares: os do depth chart (NFL) ou os mais produtivos de cada posição na temporada
  const starters = new Set();
  (depth?.depthchart || []).forEach((c) => Object.values(c.positions || {}).forEach((p) => p.athletes?.[0] && starters.add(String(p.athletes[0].id))));
  const prod = (p) => (p ? offScore(p) + defScore(p) + (p.fgm || 0) * 3 + (p.punts || 0) * 0.5 : 0);
  const byGroup = {};
  Object.values(statsById).forEach((p) => (byGroup[posGroup(p.p)] = byGroup[posGroup(p.p)] || []).push(p));
  Object.entries(byGroup).forEach(([g, ps]) => ps.sort((a, b) => prod(b) - prod(a)).slice(0, STARTER_SLOTS[g] || 0).forEach((p) => prod(p) > 0 && starters.add(String(p.id))));
  list.forEach((r) => {
    r.starter = starters.has(r.id);
    r.w = POS_W[r.pos] ?? POS_W[posGroup(r.pos)] ?? 30;
    r.prod = prod(statsById[r.id]);
  });
  list.sort((a, b) => b.starter - a.starter || (a.starter ? b.w - a.w : 0) || b.prod - a.prod || b.w - a.w);
  const fmt = (d) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" }) : "");
  return `<div class="card scroll"><table class="inj"><thead><tr><th class="l">Jogador</th><th class="l">Pos.</th><th class="l">Situação</th><th class="l hide-sm">Atualizado</th><th class="l">Nota da ESPN</th></tr></thead><tbody>${list
    .map((r) => {
      const [label, cls] = INJ_STATUS[r.status] || [r.status, "q"];
      return `<tr><td class="l"><a href="${playerHref(lg, r.id)}"><b>${esc(r.name)}</b></a>${r.starter ? ' <span class="starter">starter</span>' : ""}</td>
        <td class="l">${esc(r.pos)}</td><td class="l"><span class="inj-st ${cls}">${esc(label)}</span></td><td class="l hide-sm muted">${esc(fmt(r.date))}</td>
        <td class="l small muted note-cell">${esc(r.note || "")}</td></tr>`;
    })
    .join("")}</tbody></table></div>`;
}

// ------------------------------------------------------------------ Estatísticas (líderes da liga)
// m: estatística secundária. Com 3 ou mais secundárias o grupo ganha "Mostrar mais";
// com menos, elas aparecem menores logo abaixo das principais.
const BOARD_GROUPS = [
  { g: "Passe", items: [
    { k: "pyd", label: "Jardas passadas" },
    { k: "rtg", label: "Passer rating", min: (p) => (p.att || 0) >= 14 * Math.max(1, (p.gp || 1) - 2) },
    { k: "ptd", label: "Touchdowns de passe", m: 1 },
    { k: "int", label: "Interceptações lançadas", m: 1 },
    { k: "cmp", label: "Passes completos", m: 1 },
  ] },
  { g: "Corrida", items: [
    { k: "ryd", label: "Jardas corridas" },
    { k: "rtd", label: "Touchdowns corridos" },
    { k: "car", label: "Corridas", m: 1 },
  ] },
  { g: "Recepção", items: [
    { k: "recyd", label: "Jardas recebidas" },
    { k: "rec", label: "Recepções" },
    { k: "rectd", label: "Touchdowns recebidos", m: 1 },
  ] },
  { g: "Pontuação", items: [
    { k: "td", label: "Touchdowns totais" },
    { k: "pts", label: "Pontos marcados (sem conversões de 2)" },
  ] },
  { g: "Fumbles", items: [
    { k: "ff", label: "Forced fumbles", only: (p) => isDefPos(p.p) || (p.tkl || 0) > 10 },
    { k: "fum", label: "Fumbles (ataque)" },
    { k: "fl", label: "Fumbles lost", m: 1 },
  ] },
  { g: "Defesa", items: [
    { k: "sacks", label: "Sacks" },
    { k: "tkl", label: "Tackles" },
    { k: "dint", label: "Interceptações" },
    { k: "tfl", label: "Tackles for loss", m: 1 },
    { k: "pd", label: "Passes defended", m: 1 },
    { k: "dinttd", label: "Pick-six", m: 1 },
  ] },
  { g: "Special teams", items: [
    { k: "fgm", label: "Field goals convertidos" },
    { k: "pavg", label: "Média de punt", min: (p) => (p.punts || 0) >= 20 },
    { k: "fglong", label: "Field goal mais longo", m: 1 },
    { k: "fg50", label: "Field goals de 50+ jardas", m: 1 },
    { k: "pin20", label: "Punts inside the 20", m: 1 },
    { k: "kryd", label: "Jardas em kick return", m: 1 },
    { k: "pryd", label: "Jardas em punt return", m: 1 },
  ] },
];
const SIDE = {
  Ataque: ["Passe", "Corrida", "Recepção", "Pontuação", "Fumbles"],
  Defesa: ["Defesa"],
  "Special teams": ["Special teams"],
};

// Topo comum das páginas de Estatísticas: botão do menu lateral (telas estreitas), abas e NFL/College.
// lgHref(l): endereço da mesma página na outra liga. extra: o que vier depois das abas.
const STATS_TABS = [
  ["jogadores", "Jogadores", (lg) => `#/estatisticas/${lg}`],
  ["times", "Times", (lg) => `#/estatisticas/${lg}/times`],
  ["power", "Power ranking", (lg) => `#/estatisticas/${lg}/power`],
  ["comparar", "Comparar", (lg, on) => `#/comparar/${lg}/${on === "times" || on === "power" ? "t" : "j"}`],
  ["temporadas", 'Temporadas<span class="wide-only"> passadas</span>', (lg) => `#/temporadas/${lg}`],
  ["recordes", "Recordes", (lg) => `#/recordes/${lg}`],
];
function statsHead(title, lg, on, lgHref, extra = "") {
  return `<div class="stats-title"><button type="button" class="stats-burger" data-lg="${lg}" aria-label="Lista de estatísticas" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button><h1>${title}</h1></div>
    <div class="stats-top">
      <div class="seg stats-tabs">${STATS_TABS.map(([k, label, href]) => `<a class="${k === on ? "on" : ""}" href="${href(lg, on)}">${label}</a>`).join("")}</div>
      <div class="seg">${["nfl", "cfb"].map((l) => `<a class="${l === lg ? "on" : ""}" href="${lgHref(l)}">${LG_NAME[l]}</a>`).join("")}</div>
      ${extra}
    </div>`;
}
const boardOk = (b) => (p) => p[b.k] && (!b.min || b.min(p)) && (!b.only || b.only(p));
// lista de estatísticas de um lado (Ataque, Defesa, Special teams), com os subtítulos das categorias
const sideLinksHTML = (lg, side, items = () => true) => SIDE[side].map((gname) => {
  const list = BOARD_GROUPS.find((x) => x.g === gname).items.filter(items);
  return list.length ? `${gname === side ? "" : `<div class="side-sub">${esc(gname)}</div>`}${list.map((b) => `<a href="#/estatisticas/${lg}/${b.k}" data-k="${b.k}">${esc(b.label)}</a>`).join("")}` : "";
}).join("");
const statsMenuHTML = (lg) => Object.keys(SIDE).map((side) => `<details class="side-group" open><summary>${esc(side)}</summary>${sideLinksHTML(lg, side)}</details>`).join("");
// leva até o quadro da estatística, abrindo o que estiver recolhido. Devolve false se a página não tem o quadro
function jumpToBoard(k) {
  const el = document.getElementById(`board-${k}`);
  if (!el) return false;
  el.open = true;
  const grp = el.closest("details.bgroup");
  if (grp) grp.open = true;
  const more = el.closest(".more-boards");
  if (more && more.hidden) more.parentElement.querySelector(".more-btn")?.click();
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 1200);
  return true;
}
// menu que abre pela esquerda, com as estatísticas por categoria
function openStatsDrawer(btn) {
  const lg = btn.dataset.lg;
  const players = state.players[lg];
  const box = document.createElement("div");
  box.className = "drawer";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", "Estatísticas");
  // o que a ESPN não informa para esta liga fica de fora
  box.innerHTML = `<div class="modal-head"><h3>Estatísticas · ${LG_NAME[lg]}</h3><button type="button" class="x" aria-label="Fechar">×</button></div>
    <div class="seg drawer-tabs">${Object.keys(SIDE).map((side) => `<button type="button" data-side="${esc(side)}">${esc(side)}</button>`).join("")}</div>
    <nav class="drawer-body"></nav>`;
  const body = box.querySelector(".drawer-body");
  const showSide = (side) => {
    state.statsSide = side;
    box.querySelectorAll(".drawer-tabs button").forEach((b) => { b.classList.toggle("on", b.dataset.side === side); b.setAttribute("aria-pressed", b.dataset.side === side); });
    body.innerHTML = sideLinksHTML(lg, side, (b) => !players || players.some(boardOk(b)));
    body.scrollTop = 0;
  };
  box.querySelectorAll(".drawer-tabs button").forEach((b) => b.addEventListener("click", () => showSide(b.dataset.side)));
  showSide(state.statsSide || "Ataque");
  const onKey = (e) => { if (e.key === "Escape") close(); };
  const close = () => {
    undim();
    box.remove();
    document.removeEventListener("keydown", onKey);
    window.removeEventListener("hashchange", close);
  };
  const undim = dimBackground(close);
  document.body.appendChild(box);
  document.addEventListener("keydown", onKey);
  window.addEventListener("hashchange", close);
  box.querySelector(".x").addEventListener("click", () => { close(); btn.focus(); });
  body.addEventListener("click", (e) => {
    const a = e.target.closest("a");
    if (!a) return;
    close();
    if (jumpToBoard(a.dataset.k)) e.preventDefault(); // já está na página; senão o link leva até ela
  });
  box.querySelector(".x").focus({ preventScroll: true });
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest?.(".stats-burger");
  if (btn) openStatsDrawer(btn);
});

async function renderStats() {
  const lg = state.statsLg;
  // sempre abre no top 3; a escolha só continua ao trocar entre NFL e College
  if (!document.getElementById("boards")) state.statsTop = 3;
  app.innerHTML = `${statsHead("Estatísticas", lg, "jogadores", (l) => `#/estatisticas/${l}`, `<div class="seg" id="stats-top-n">${[3, 5, 10, 25].map((n) => `<button type="button" data-n="${n}" class="${n === state.statsTop ? "on" : ""}">Top ${n}</button>`).join("")}</div>
      <div class="stats-fold"><button class="btn small" id="open-all">Abrir todas</button><button class="btn small" id="close-all">Recolher todas</button></div>`)}
    <div class="stats-layout"><nav class="side-menu">${statsMenuHTML(lg)}</nav><div id="boards"><p class="muted">Carregando…</p></div></div>`;
  const topBtns = app.querySelectorAll("#stats-top-n button");
  topBtns.forEach((b) => b.addEventListener("click", () => {
    state.statsTop = +b.dataset.n;
    topBtns.forEach((x) => x.classList.toggle("on", x === b));
    if (state.players[lg]) drawBoards(lg);
  }));
  const setAll = (open) => {
    app.querySelectorAll("details.board, details.bgroup").forEach((d) => (d.open = open));
    state.closedBoards = open ? [] : BOARD_GROUPS.flatMap((g) => g.items.map((b) => b.k));
    state.closedGroups = open ? [] : BOARD_GROUPS.map((g) => g.g);
  };
  document.getElementById("open-all").addEventListener("click", () => setAll(true));
  document.getElementById("close-all").addEventListener("click", () => setAll(false));
  app.querySelectorAll(".side-menu a").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); jumpToBoard(a.dataset.k); }));

  try { await loadPlayers(lg); } catch (e) {
    document.getElementById("boards").innerHTML = '<p class="muted">Estatísticas indisponíveis.</p>';
    return;
  }
  if (!location.hash.startsWith("#/estatisticas") || state.statsLg !== lg || !document.getElementById("boards")) return;
  drawBoards(lg);
  if (state.statsJump) {
    const k = state.statsJump;
    state.statsJump = null;
    setTimeout(() => jumpToBoard(k), 50);
  }
  if (state.liveAt) updateLiveStats(); // antes disso o placar ainda é o salvo; o init chama quando a ESPN responder
}

function drawBoards(lg) {
  const box = document.getElementById("boards");
  const players = state.players[lg];
  const teams = teamMap(lg);
  const n = state.statsTop;
  const closed = new Set(state.closedBoards || []);
  const board = (b, small) => {
    const list = players.filter(boardOk(b)).sort((x, y) => y[b.k] - x[b.k]).slice(0, n);
    if (!list.length) return "";
    return `<details class="card board${small ? " small" : ""}" id="board-${b.k}" ${closed.has(b.k) ? "" : "open"}><summary><h3>${esc(b.label)}</h3></summary><ol>${list
      .map((p, i) => {
        const t = teams[p.t];
        return `<li><span class="n">${i + 1}</span><a href="${playerHref(lg, p.id)}"><img class="shot" src="${headshot(lg, esc(p.id))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"></a>
          <span class="who"><a href="${playerHref(lg, p.id)}"><b>${esc(p.n)}</b></a><span>${esc(p.p || "")} · ${t ? `<a href="#/time/${lg}/${esc(t.id)}">${esc(t.short)}</a>` : "—"}</span></span>
          <span class="val${p.live ? " now" : ""}"${p.live ? ' title="Em jogo agora"' : ""}>${esc(num(p[b.k]))}</span></li>`;
      })
      .join("")}</ol></details>`;
  };
  const closedGroups = new Set(state.closedGroups || []);
  const moreOpen = (state.moreOpen = state.moreOpen || new Set());
  const html = BOARD_GROUPS.map((g) => {
    const main = g.items.filter((b) => !b.m).map((b) => board(b)).join("");
    const minorItems = g.items.filter((b) => b.m);
    const useMore = minorItems.length >= 3;
    const minor = minorItems.map((b) => board(b, !useMore)).filter(Boolean);
    if (!main && !minor.length) return "";
    let extra = "";
    if (minor.length && useMore) {
      const on = moreOpen.has(g.g);
      extra = `<div class="more-wrap"><div class="grid boards-grid more-boards" ${on ? "" : "hidden"}>${minor.join("")}</div>
        <button class="btn small more-btn" data-g="${esc(g.g)}">${on ? "Mostrar menos" : `Mostrar mais (${minor.length})`}</button></div>`;
    } else if (minor.length) {
      extra = `<div class="grid boards-grid compact">${minor.join("")}</div>`;
    }
    return `<details class="bgroup" data-g="${esc(g.g)}" ${closedGroups.has(g.g) ? "" : "open"}><summary><h2 class="board-group">${esc(g.g)}</h2></summary>
      ${main ? `<div class="grid boards-grid">${main}</div>` : ""}${extra}</details>`;
  }).join("");
  if (box.dataset.lg === lg) {
    const t = document.createElement("template");
    t.innerHTML = html;
    morphChildren(box, t.content);
  } else {
    box.innerHTML = html;
    box.dataset.lg = lg;
  }
  const once = (el) => (el.dataset.bound ? false : (el.dataset.bound = "1"));
  app.querySelectorAll(".more-btn").forEach((btn) => once(btn) && btn.addEventListener("click", () => {
    const more = btn.parentElement.querySelector(".more-boards");
    more.hidden = !more.hidden;
    const k = btn.dataset.g;
    if (more.hidden) moreOpen.delete(k); else moreOpen.add(k);
    btn.textContent = more.hidden ? `Mostrar mais (${more.children.length})` : "Mostrar menos";
  }));
  app.querySelectorAll("details.bgroup").forEach((d) => once(d) && d.addEventListener("toggle", () => {
    const s2 = new Set(state.closedGroups || []);
    if (d.open) s2.delete(d.dataset.g); else s2.add(d.dataset.g);
    state.closedGroups = [...s2];
  }));
  // itens do menu sem quadro (a ESPN não tem esse número para esta liga) ficam apagados
  app.querySelectorAll(".side-menu a").forEach((a) => {
    const has = !!document.getElementById(`board-${a.dataset.k}`);
    a.classList.toggle("off", !has);
    a.title = has ? "" : `A ESPN não informa esse número para ${lg === "nfl" ? "a NFL" : "o college"}`;
  });
  app.querySelectorAll("details.board").forEach((d) => once(d) && d.addEventListener("toggle", () => {
    const s = new Set(state.closedBoards || []);
    const k = d.id.replace("board-", "");
    if (d.open) s.delete(k); else s.add(k);
    state.closedBoards = [...s];
  }));
}

// ------------------------------------------------------------------ Comissão técnica
const secOpen = (k, title) => `<details class="sec" data-sec="${k}" ${state.closedSecs?.has(k) ? "" : "open"}><summary><h2>${title}</h2></summary>`;
async function loadStadiums() {
  if (!state.stadiums) {
    try { state.stadiums = await load("stadiums"); } catch (e) { state.stadiums = { nfl: {}, cfb: {} }; }
  }
  return state.stadiums;
}
async function loadCoaches() {
  if (!state.coaches) {
    try { state.coaches = await load("coaches"); } catch (e) { state.coaches = { nfl: {}, cfb: {} }; }
  }
  return state.coaches;
}
const findRole = (staff, re) => (staff || []).find((x) => re.test(x.role));
const G_NAMES = { head: "Comando", offense: "Ataque", defense: "Defesa", special: "Special teams", strength: "Preparação física" };
function roleBR(r) {
  return r
    .replace(/Assistant head coach/i, "Assistente principal").replace(/Associate head coach/i, "Técnico associado")
    .replace(/Head coach/i, "Técnico principal").replace(/Offensive coordinator/i, "Coordenador ofensivo")
    .replace(/Defensive coordinator/i, "Coordenador defensivo").replace(/Special teams coordinator/i, "Coordenador de special teams")
    .replace(/Passing game coordinator|Pass game coordinator/i, "Coordenador do jogo aéreo").replace(/Run game coordinator/i, "Coordenador do jogo corrido")
    .replace(/^Quarterbacks/i, "Quarterbacks").replace(/Offensive line/i, "Linha ofensiva").replace(/Defensive line/i, "Linha defensiva")
    .replace(/Running backs/i, "Running backs").replace(/Wide receivers/i, "Wide receivers").replace(/Tight ends/i, "Tight ends")
    .replace(/Linebackers/i, "Linebackers").replace(/Defensive backs/i, "Defensive backs").replace(/Secondary/i, "Secundária")
    .replace(/quality control/i, "controle de qualidade").replace(/^Assistant /i, "Assistente de ");
}
function coachesHTML(lg, id, coaches) {
  const c = coaches[lg]?.[id];
  if (!c) return '<p class="muted">Sem dados da comissão técnica.</p>';
  const head = c.head ? `${esc(c.head.name)}${c.head.exp ? ` <span class="muted small">(${esc(c.head.exp)}º ano${lg === "nfl" ? " no time" : ""})</span>` : ""}` : "—";
  const staff = c.staff || [];
  const oc = findRole(staff, /^offensive coordinator/i);
  const dc = findRole(staff, /^defensive coordinator/i);
  const st = findRole(staff, /special teams coordinator/i);
  const cell = (label, v) => `<div class="fact"><b style="font-size:19px">${v || "—"}</b><span>${label}</span></div>`;
  let html = `<div class="card"><div class="facts coach-facts">${cell("Técnico principal", head)}${lg === "nfl" ? cell("Coordenador ofensivo", oc && esc(oc.name)) + cell("Coordenador defensivo", dc && esc(dc.name)) + cell("Special teams", st && esc(st.name)) : ""}</div>`;
  if (staff.length) {
    const groups = {};
    staff.forEach((x) => (groups[x.g] = groups[x.g] || []).push(x));
    html += `<details class="staff"><summary>Ver comissão completa (${staff.length})</summary><div class="grid three" style="margin-top:10px">${Object.entries(groups)
      .map(([g, xs]) => `<div><h3>${esc(G_NAMES[g] || g)}</h3><ul class="plain">${xs.map((x) => `<li><b>${esc(x.name)}</b> <span class="muted small">${esc(roleBR(x.role))}</span></li>`).join("")}</ul></div>`)
      .join("")}</div></details>`;
  } else if (lg === "cfb") {
    html += '<p class="legend">Para o college a ESPN só informa o técnico principal.</p>';
  }
  return html + "</div>";
}

async function renderCoaches() {
  const lg = state.coachLg;
  app.innerHTML = `<h1>Técnicos</h1><p class="lede">Técnicos principais e coordenadores de cada time.</p>
    <div class="seg"><button data-l="nfl" class="${lg === "nfl" ? "on" : ""}">NFL</button><button data-l="cfb" class="${lg === "cfb" ? "on" : ""}">College</button></div>
    <div id="coach-table"><p class="muted">Carregando…</p></div>`;
  app.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => { state.coachLg = b.dataset.l; renderCoaches(); }));
  const coaches = await loadCoaches();
  if (location.hash !== "#/tecnicos" || state.coachLg !== lg) return;
  const teams = allTeams(lg).sort((a, b) => a.name.localeCompare(b.name));
  const rows = teams.map((t) => {
    const c = coaches[lg]?.[t.id] || {};
    const s = c.staff || [];
    const nm = (x) => (x ? esc(x.name) : '<span class="muted">—</span>');
    return `<tr><td>${teamLink(lg, t)}</td><td class="l">${c.head ? esc(c.head.name) : '<span class="muted">—</span>'}</td>${lg === "nfl"
      ? `<td class="l">${nm(findRole(s, /^offensive coordinator/i))}</td><td class="l">${nm(findRole(s, /^defensive coordinator/i))}</td><td class="l hide-sm">${nm(findRole(s, /special teams coordinator/i))}</td>`
      : `<td class="l">${esc(t.conference)}</td>`}</tr>`;
  }).join("");
  document.getElementById("coach-table").innerHTML = `<div class="card scroll"><table><thead><tr><th>Time</th><th class="l">Técnico principal</th>${lg === "nfl" ? '<th class="l">Coord. ofensivo</th><th class="l">Coord. defensivo</th><th class="l hide-sm">Special teams</th>' : '<th class="l">Conferência</th>'}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

// ------------------------------------------------------------------ Página do jogador
async function renderPlayer(lg, id) {
  app.innerHTML = '<p class="muted">Carregando jogador…</p>';
  const slug = lg === "nfl" ? "nfl" : "college-football";
  const base = `https://site.web.api.espn.com/apis/common/v3/sports/football/${slug}/athletes/${encodeURIComponent(id)}`;
  let info, stats, log;
  try {
    [info, stats, log] = await Promise.all([espn(base), espn(`${base}/stats`).catch(() => null), espn(`${base}/gamelog`).catch(() => null)]);
  } catch (e) {
    app.innerHTML = '<p class="muted">Não consegui carregar este jogador agora.</p>';
    return;
  }
  if (location.hash !== `#/jogador/${lg}/${id}`) return;
  const a = info.athlete || {};
  const team = a.team || {};
  const teams = teamMap(lg);
  const t = teams[String(team.id)];
  let mine = null;
  try { mine = (await loadPlayers(lg)).find((p) => String(p.id) === String(id)); } catch (e) { /* ok */ }
  const bio = [
    ["Posição", a.position?.displayName],
    ["Número", a.displayJersey],
    ["Idade", a.age ? `${a.age} anos` : ""],
    ["Altura", fmtHeight(a.displayHeight)],
    ["Peso", fmtWeight(a.displayWeight)],
    ["Nascimento", [a.displayDOB, a.displayBirthPlace].filter(Boolean).join(" · ")],
    [lg === "nfl" ? "Experiência" : "Ano", a.displayExperience],
    ["Draft", a.displayDraft],
    ["College", lg === "nfl" ? a.college?.name : ""],
  ].filter(([, v]) => v);
  const status = a.status?.name && a.status.name !== "Active" ? `<span class="tag">${esc(a.status.name)}</span>` : "";
  const inj = (a.injuries || [])[0];

  // estatísticas por temporada
  const teamAbbr = (tid) => teams[String(tid)]?.abbr || "";
  const career = (stats?.categories || [])
    .filter((c) => c.statistics?.length)
    .map((c) => {
      const rows = [...c.statistics].reverse().map((r) => `<tr><td>${esc(r.season?.displayName || "")}</td><td class="l">${esc(teamAbbr(r.teamId) || r.teamSlug || "")}</td>${r.stats.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("");
      const tot = c.totals?.length ? `<tr class="tot"><td>Carreira</td><td></td>${c.totals.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>` : "";
      return `<details class="card stat-block" open><summary><h3>${esc(CAT_BR[c.name] || c.displayName)}</h3></summary><div class="scroll"><table><thead><tr><th>Temp.</th><th class="l">Time</th>${(c.labels || []).map((l, i) => `<th title="${esc(c.displayNames?.[i] || "")}">${esc(l)}</th>`).join("")}</tr></thead><tbody>${rows}${tot}</tbody></table></div></details>`;
    })
    .join("");

  // jogo a jogo da temporada atual
  let gamelog = "";
  const st0 = (log?.seasonTypes || []).find((x) => /Regular/.test(x.displayName)) || log?.seasonTypes?.[0];
  if (st0) {
    const evRows = st0.categories.flatMap((c) => c.events || []);
    const rows = evRows
      .map((e) => {
        const ev = log.events?.[e.eventId] || {};
        const opp = ev.opponent || {};
        const res = ev.gameResult ? `<span class="${ev.gameResult === "W" ? "pos" : ev.gameResult === "L" ? "neg" : ""}">${ev.gameResult === "W" ? "V" : ev.gameResult === "L" ? "D" : "E"}</span> ${esc(ev.score || "")}` : "";
        const date = ev.gameDate ? new Date(ev.gameDate).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" }) : "";
        return `<tr><td>${esc(date)}</td><td class="l"><span class="team">${esc(ev.atVs || "")} ${img(opp.logo)}<span>${esc(opp.abbreviation || "")}</span></span></td><td class="l">${res}</td>${e.stats.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`;
      })
      .join("");
    if (rows) {
      gamelog = `<h2>Jogo a jogo · ${esc(st0.displayName)}</h2><div class="card scroll"><table><thead><tr><th>Data</th><th class="l">Adv.</th><th class="l">Resultado</th>${(log.labels || []).map((l, i) => `<th title="${esc(log.displayNames?.[i] || "")}">${esc(l)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
    }
  }

  app.innerHTML = `
    <div class="team-head" style="--team:${teamColor(lg, t)}">
      <img class="player-photo" src="${headshot(lg, esc(id))}" alt="" onerror="this.style.visibility='hidden'">
      <div><h1>${esc(a.displayName || mine?.n || "")} ${status}</h1>
        <div class="muted">${t ? `<a href="#/time/${lg}/${esc(t.id)}">${esc(t.name)}</a> · ` : team.displayName ? esc(team.displayName) + " · " : ""}${esc(a.position?.abbreviation || "")} ${esc(a.displayJersey || "")}</div>
        ${mine ? `<div class="line" style="margin-top:6px">${esc(statLine(mine))}</div>` : ""}
        ${mine ? `<a class="btn small cmp-btn" href="#/comparar/${lg}/j/${encodeURIComponent(id)}/-">Comparar</a>` : ""}
        ${inj ? `<div class="small neg inj-line">Lesão: ${esc(inj.status || "")} ${esc(inj.details?.type || "")}</div>` : ""}
      </div>
    </div>
    <h2>Perfil</h2>
    <div class="card"><dl class="bio">${bio.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div>
    <div id="contract"></div>
    ${gamelog}
    ${career ? `<h2>Estatísticas por temporada</h2>${career}` : ""}`;
  if (lg === "nfl") fillContract(String(id), location.hash);
}
const CAT_BR = { passing: "Passe", rushing: "Corrida", receiving: "Recepção", defensive: "Defesa", scoring: "Pontuação", kicking: "Chutes", punting: "Punts", returning: "Retornos", defensiveInterceptions: "Interceptações", general: "Geral" };

// ------------------------------------------------------------------ Meus times
function pickerHTML() {
  const block = (lg) => {
    const teams = allTeams(lg).sort((a, b) => a.name.localeCompare(b.name));
    return `<h3 style="margin-top:14px">${LG_NAME[lg]}</h3><div class="picker">${teams
      .map((t) => `<label>${"<input type=checkbox data-lg=" + lg + " data-id=" + esc(t.id) + (favs.has(lg, t.id) ? " checked" : "") + ">"}${img(t.logo)}<span>${esc(t.name)}</span></label>`)
      .join("")}</div>`;
  };
  return `<div class="card"><input id="pick-filter" class="btn" style="width:100%;text-align:left;font-weight:400" placeholder="Filtrar times…">${block("nfl")}${block("cfb")}</div>`;
}

function nextAndLast(lg, id) {
  const games = lg === "nfl" ? state.nfl.games || [] : state.cfb.games || [];
  const mine = games.filter((g) => g.teams.some((t) => t.id === id)).sort((a, b) => new Date(a.date) - new Date(b.date));
  return { live: mine.find((g) => g.state === "in"), next: mine.find((g) => g.state === "pre"), last: [...mine].reverse().find((g) => g.completed) };
}
function gameText(g, id) {
  if (!g) return "—";
  const me = g.teams.find((t) => t.id === id);
  const op = g.teams.find((t) => t.id !== id);
  const where = me?.homeAway === "home" ? "x" : "@";
  if (g.state === "pre") return `${where} ${esc(op?.name || "A definir")} · ${esc(fmtDate(g.date))}`;
  const res = g.completed ? (me?.winner ? "V" : op?.winner ? "D" : "E") + " " : "";
  return `${res}${esc(me?.score)}–${esc(op?.score)} ${where} ${esc(op?.name || "")}`;
}

async function renderFavorites() {
  const leagues = favLeagues.list().map((k) => [k, followInfo(k)]).filter(([, i]) => i).map(([k, i]) => `<div class="fav-lg"><a href="${i.href}">${img(i.logo)}<b>${esc(i.name)}</b></a>${followHTML(k)}</div>${panelHTML(k)}`).join("");
  const list = favs.list().map((k) => k.split(":"));
  if (!list.length || state.editFavs) {
    app.innerHTML = `<h1>Meus times</h1>${leagues}
      ${list.length ? "" : '<p class="lede">Escolha os times que você quer acompanhar.</p>'}
      ${list.length ? '<p><button class="btn primary" id="done">Pronto</button></p>' : ""}
      ${pickerHTML()}
      ${conta.user ? "" : '<p class="legend">Os favoritos ficam salvos neste navegador.</p>'}`;
    paintNotices();
    app.querySelectorAll(".picker input").forEach((c) => c.addEventListener("change", () => {
      favs.toggle(c.dataset.lg, c.dataset.id);
      if (!state.editFavs) { state.editFavs = true; renderFavorites(); }
    }));
    const f = document.getElementById("pick-filter");
    f.addEventListener("input", () => {
      const q = f.value.toLowerCase();
      app.querySelectorAll(".picker label").forEach((l) => (l.style.display = l.textContent.toLowerCase().includes(q) ? "" : "none"));
    });
    const done = document.getElementById("done");
    if (done) done.addEventListener("click", () => { state.editFavs = false; renderFavorites(); });
    if (!list.length) state.editFavs = true;
    return;
  }
  const cards = [];
  for (const [lg, id] of list) {
    const t = allTeams(lg).find((x) => x.id === id);
    if (!t) continue;
    const g = nextAndLast(lg, id);
    let players = [];
    try { players = await loadPlayers(lg); } catch (e) { /* ok */ }
    const h = teamHighlights(players, id);
    const star = (p) => (p ? `${esc(p.n)} <span class="muted">(${esc(p.p || "")})</span>` : "—");
    const pos = lg === "nfl" ? `${t.divRank}º na ${esc(t.division)}${t.seed && +t.seed <= 7 ? ` · seed ${esc(t.seed)}` : ""}` : `${t.divRank}º na ${esc(t.conference)}`;
    cards.push(`<div class="card fav-card">
      <a class="top" href="#/time/${lg}/${esc(id)}">${img(t.logo)}<span><b>${esc(t.name)}</b><span class="muted small">${LG_NAME[lg]} · ${esc(t.record)}</span></span></a>
      <div class="fav-alerts">${followHTML(`${lg}:${id}`)}</div>${panelHTML(`${lg}:${id}`)}
      <dl>
        <dt>Posição</dt><dd>${pos}</dd>
        ${g.live ? `<dt><span class="live">Ao vivo</span></dt><dd>${gameText(g.live, id)}</dd>` : ""}
        <dt>Último jogo</dt><dd>${gameText(g.last, id)}</dd>
        <dt>Próximo</dt><dd>${gameText(g.next, id)}</dd>
        <dt>Ataque</dt><dd>${star(h.offense[0])}</dd>
        <dt>Defesa</dt><dd>${star(h.defense[0])}</dd>
      </dl></div>`);
  }
  if (location.hash !== "#/favoritos") return;
  app.innerHTML = `<h1>Meus times</h1>${leagues}
    <p class="lede">Seus times favoritos. <a href="#/favoritos" id="edit" style="color:var(--accent);font-weight:600">Editar lista</a></p>
    <div class="grid three">${cards.join("")}</div>`;
  paintNotices();
  document.getElementById("edit").addEventListener("click", (e) => { e.preventDefault(); state.editFavs = true; renderFavorites(); });
}

// ------------------------------------------------------------------ atualização na hora (direto da ESPN)
const ESPN_SITE = "https://site.api.espn.com/apis/site/v2/sports/football";
const ESPN_STAND = "https://site.api.espn.com/apis/v2/sports/football";
async function espn(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`ESPN respondeu ${r.status}`);
  return r.json();
}
function jsStatMap(entry) {
  const out = {};
  for (const st of entry.stats || []) out[st.type || st.name] = st.summary || st.displayValue;
  return out;
}
function jsTeamBrief(t) {
  return {
    id: String(t.id), name: t.displayName || t.location,
    short: t.shortDisplayName || t.nickname || t.location || t.abbreviation,
    abbr: t.abbreviation, logo: (t.logos && t.logos[0] && t.logos[0].href) || t.logo, color: t.color,
  };
}
function jsStandingRow(e) {
  const s = jsStatMap(e);
  return {
    ...jsTeamBrief(e.team),
    record: s.total, wins: s.wins, losses: s.losses, ties: s.ties,
    pct: s.winpercent || s.leaguewinpercent, conf: s.vsconf, div: s.vsdiv || s.divisionrecord,
    home: s.home || s.homerecord, away: s.road || s.awayrecord, pf: s.pointsfor, pa: s.pointsagainst,
    diff: s.pointdifferential || s.differential, streak: s.streak, seed: s.playoffseed, clincher: s.clincher,
  };
}
function jsGame(ev) {
  const comp = ev.competitions[0];
  const type = comp.status.type;
  const notes = (comp.notes || []).map((n) => n.headline).filter(Boolean);
  const b = comp.broadcasts && comp.broadcasts[0] && comp.broadcasts[0].names ? comp.broadcasts[0].names[0] : null;
  return {
    id: ev.id, date: ev.date, name: ev.shortName, note: notes[0] || null, season: ev.season?.type,
    status: type.shortDetail, state: type.state, broadcast: b, completed: !!type.completed, venue: comp.venue?.fullName,
    teams: comp.competitors.map((c) => ({
      id: String(c.team?.id), abbr: c.team?.abbreviation, name: c.team?.displayName, logo: c.team?.logo,
      score: c.score, ls: (c.linescores || []).map((x) => x.value), winner: !!c.winner, homeAway: c.homeAway, rank: c.curatedRank?.current,
      record: (c.records || []).find((x) => x.type === "total")?.summary,
    })),
  };
}
// a ESPN só devolve a semana atual da NFL; a seguinte é pedida à parte (a 4 da pós-temporada é o Pro Bowl)
async function nflNextWeek(sb) {
  const type = sb.season?.type, w = sb.week?.number;
  if (!w || (type !== 2 && type !== 3) || (type === 3 && w >= 5)) return [];
  const [t, n] = type === 2 ? (w < 18 ? [2, w + 1] : [3, 1]) : [3, w === 3 ? 5 : w + 1];
  return (await espn(`${ESPN_SITE}/nfl/scoreboard?seasontype=${t}&week=${n}`)).events || [];
}
async function refreshLive() {
  const nflNow = espn(`${ESPN_SITE}/nfl/scoreboard`);
  const [nflNext, nflSb, cfbSb, nflSt, cfbSt, rk, cfbPost] = await Promise.all([
    nflNow.then(nflNextWeek).catch(() => null),
    nflNow,
    espn(`${ESPN_SITE}/college-football/scoreboard?groups=80&limit=300`),
    espn(`${ESPN_STAND}/nfl/standings?level=3`),
    espn(`${ESPN_STAND}/college-football/standings?group=80&level=3`),
    espn(`${ESPN_SITE}/college-football/rankings`),
    espn(`${ESPN_SITE}/college-football/scoreboard?seasontype=3&groups=80&limit=300`).catch(() => null),
  ]);
  const nowIds = new Set((nflSb.events || []).map((e) => e.id));
  // se a semana seguinte falhar, fica com a que já estava na tela
  const later = nflNext ? nflNext.map(jsGame) : (state.nfl.games || []).filter((g) => g.state === "pre");
  state.nfl.games = [...(nflSb.events || []).map(jsGame), ...later.filter((g) => !nowIds.has(g.id))];
  state.nfl.week = nflSb.week?.number ?? state.nfl.week;
  state.nfl.conferences = nflSt.children.map((conf) => {
    const divisions = conf.children.map((dv) => ({ name: dv.name, abbr: dv.abbreviation, teams: dv.standings.entries.map(jsStandingRow) }));
    const seeds = divisions.flatMap((d) => d.teams).filter((t) => /^\d+$/.test(t.seed || "") && +t.seed <= 7).sort((a, b) => +a.seed - +b.seed);
    return { name: conf.name, abbr: conf.abbreviation, divisions, seeds };
  });
  if (nflSb.season?.type === 3) {
    const byId = Object.fromEntries((state.nfl.playoffGames || []).map((g) => [g.id, g]));
    state.nfl.games.forEach((g) => (byId[g.id] = { ...byId[g.id], ...g }));
    state.nfl.playoffGames = Object.values(byId);
  }
  state.cfb.games = (cfbSb.events || []).map(jsGame);
  const confs = [];
  const collect = (node) => {
    if (node.standings?.entries?.length) confs.push({ name: node.name, abbr: node.abbreviation, teams: node.standings.entries.map(jsStandingRow) });
    (node.children || []).forEach(collect);
  };
  (cfbSt.children || []).forEach(collect);
  if (confs.length) state.cfb.conferences = sortConfs(confs);
  const rankings = {};
  for (const r of rk.rankings || []) {
    rankings[r.type] = {
      name: r.name, headline: r.headline,
      teams: (r.ranks || []).map((x) => ({ rank: x.current, previous: x.previous, record: x.recordSummary, ...jsTeamBrief(x.team) })),
    };
  }
  if (Object.keys(rankings).length) state.cfb.rankings = rankings;
  if (cfbPost) state.cfb.cfpGames = (cfbPost.events || []).map(jsGame).filter((g) => g.note && g.note.includes("Playoff"));
  if (cfbPost) state.cfb.postGames = (cfbPost.events || []).map(jsGame);
  normalize();
  state.rosters = {};
  state.liveAt = new Date();
}

function showUpdated() {
  const el = document.getElementById("updated");
  if (state.liveAt) el.textContent = `Atualizado às ${state.liveAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}, direto da ESPN`;
  else {
    const up = state.nfl.updated || state.cfb.updated;
    if (up) el.textContent = `Atualizado em ${new Date(up).toLocaleString("pt-BR")}`;
  }
}

// Versão do site: a rotina grava version.txt a cada publicação. Se a versão aberta for antiga,
// baixa a página de novo sem cache e recarrega (o GitHub Pages guarda arquivos por 10 min no navegador).
async function checkVersion() {
  if (!window.BUILD || window.BUILD.startsWith("__")) return false;
  try {
    const v = (await (await fetch(`version.txt?t=${Date.now()}`, { cache: "no-store" })).text()).trim();
    if (v && v !== window.BUILD) {
      await fetch(location.pathname, { cache: "reload" }).catch(() => {});
      location.reload();
      return true;
    }
  } catch (e) { /* sem rede: segue com a versão aberta */ }
  return false;
}

// Botão Atualizar: recarrega o site do zero, como Shift+Command+R (no iPhone instalado não existe esse atalho).
// Baixa página, código e dados de novo por cima do que o navegador guardou e reabre na mesma tela.
// Favoritos, tema e filtros ficam no localStorage e não são mexidos.
const REFRESH_KEY = "hardRefresh";
function resetRefreshButton(text) {
  const btn = document.getElementById("refresh");
  btn.textContent = text;
  setTimeout(() => { btn.disabled = false; btn.textContent = "Atualizar"; }, 1500);
}
async function onRefreshClick() {
  const btn = document.getElementById("refresh");
  btn.disabled = true;
  btn.textContent = "Atualizando…";
  const again = (url) => fetch(url, { cache: "reload", signal: AbortSignal.timeout(15000) });
  try {
    // sem internet, para aqui e continua com a versão aberta
    const page = await again(location.pathname);
    if (!page.ok) throw new Error(`O site respondeu ${page.status}`);
    const doc = new DOMParser().parseFromString(await page.text(), "text/html");
    const files = [...doc.querySelectorAll("script[src], link[rel=stylesheet]")]
      .map((el) => new URL(el.getAttribute("src") || el.getAttribute("href"), location.href))
      .filter((u) => u.origin === location.origin);
    await Promise.all([...files, "data/nfl.json", "data/cfb.json"].map((u) => again(u).catch(() => {})));
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) reg.update().catch(() => {});
  } catch (e) {
    console.error(e);
    resetRefreshButton("Falhou, tente de novo");
    return;
  }
  try { sessionStorage.setItem(REFRESH_KEY, "1"); } catch (e) { /* só perde o aviso de "Atualizado" */ }
  // endereço novo a cada vez: nem o navegador nem o iPhone têm como devolver uma página guardada
  location.replace(`${location.pathname}?r=${Date.now()}${location.hash}`);
}
// Depois de recarregar pelo botão: limpa o endereço e avisa quando os placares novos chegarem.
function finishRefresh(live) {
  if (new URLSearchParams(location.search).has("r")) history.replaceState(null, "", location.pathname + location.hash);
  let clicked = false;
  try { clicked = !!sessionStorage.getItem(REFRESH_KEY); sessionStorage.removeItem(REFRESH_KEY); } catch (e) { /* ok */ }
  if (!clicked) return;
  const btn = document.getElementById("refresh");
  btn.disabled = true;
  btn.textContent = "Atualizando…";
  live.then((ok) => resetRefreshButton(ok ? "Atualizado ✓" : "Placar ao vivo falhou"));
}
const hasLiveGames = () => [...(state.nfl?.games || []), ...(state.cfb?.games || [])].some((g) => g.state === "in");

// ------------------------------------------------------------------ Ranking de ataques e defesas (time inteiro)
const TEAM_COLS = {
  off: [["ppg", "Pontos/jogo", 1], ["ypg", "Jardas/jogo", 1], ["pypg", "Passing yds/jogo", 1], ["rypg", "Rushing yds/jogo", 1], ["ypp", "Yards/play", 1], ["td", "TDs", 1], ["third", "3rd down %", 1], ["to", "Turnovers", -1]],
  def: [["ppg", "Pontos sofridos/jogo", -1], ["ypg", "Jardas/jogo", -1], ["pypg", "Passing yds/jogo", -1], ["rypg", "Rushing yds/jogo", -1], ["ypp", "Yards/play", -1], ["sacks", "Sacks", 1], ["to", "Takeaways", 1], ["third", "3rd down %", -1]],
};
function renderTeamRank(lg) {
  const ts = state[lg].teamStats || {};
  const tm = teamMap(lg);
  const side = state.trSide || "off";
  const cols = TEAM_COLS[side];
  const sortK = state.trSort?.[side] || "ppg";
  const dir = (cols.find((c) => c[0] === sortK) || cols[0])[2];
  const rows = Object.entries(ts).filter(([id]) => tm[id]).map(([id, v]) => ({ t: tm[id], x: v[side] || {} }))
    .filter((r) => r.x[sortK] != null).sort((a, b) => dir * (b.x[sortK] - a.x[sortK]));
  // ranking de cada coluna, para mostrar a posição pequena ao lado do número
  const ranks = {};
  cols.forEach(([k, , d]) => { [...rows].sort((a, b) => d * (b.x[k] - a.x[k])).forEach((r, i) => ((ranks[k] = ranks[k] || {})[r.t.id] = i + 1)); });
  const all = state.trAll || lg === "nfl";
  const shown = all ? rows : rows.slice(0, 25);
  const fmt = (k, v) => (v == null ? "—" : k === "third" ? `${v.toFixed(1).replace(".", ",")}%` : k === "ypp" ? v.toFixed(2).replace(".", ",") : ["td", "to", "sacks"].includes(k) ? num(Math.round(v)) : v.toFixed(1).replace(".", ","));
  const n = rows.length;
  const rkCls = (r) => (r <= Math.ceil(n * 0.1) ? "top" : r > n - Math.ceil(n * 0.1) ? "bot" : "");
  app.innerHTML = `${statsHead("Estatísticas", lg, "times", (l) => `#/estatisticas/${l}/times`, `<div class="seg" id="tr-side"><button data-s="off" class="${side === "off" ? "on" : ""}">Melhores ataques</button><button data-s="def" class="${side === "def" ? "on" : ""}">Melhores defesas</button></div>`)}
    ${rows.length ? `<div class="scroll"><table class="odds-tbl team-rank"><thead><tr><th>#</th><th class="l">Time</th>${cols.map(([k, label]) => `<th class="sortable ${k === sortK ? "on" : ""}" data-k="${k}">${label}${k === sortK ? " ▾" : ""}</th>`).join("")}</tr></thead><tbody>
      ${shown.map((r, i) => `<tr><td>${i + 1}</td><td class="l">${teamLink(lg, r.t)}</td>${cols.map(([k]) => `<td class="${k === sortK ? "sorted" : ""}">${fmt(k, r.x[k])} <span class="rk ${rkCls(ranks[k][r.t.id])}">${ranks[k][r.t.id] ?? ""}º</span></td>`).join("")}</tr>`).join("")}
    </tbody></table></div>
    ${!all ? `<button class="btn small" id="tr-all">Mostrar os ${rows.length} times</button>` : ""}${lg === "cfb" ? '<p class="legend">Turnovers e takeaways: só interceptions.</p>' : ""}`
    : '<p class="muted">As estatísticas dos times ainda não foram baixadas. Elas chegam na próxima atualização da rotina.</p>'}`;
  app.querySelectorAll("#tr-side button").forEach((b) => b.addEventListener("click", () => { state.trSide = b.dataset.s; renderTeamRank(lg); }));
  app.querySelectorAll("th.sortable").forEach((th) => th.addEventListener("click", () => { state.trSort = { ...state.trSort, [side]: th.dataset.k }; renderTeamRank(lg); }));
  document.getElementById("tr-all")?.addEventListener("click", () => { state.trAll = true; renderTeamRank(lg); });
}

// ------------------------------------------------------------------ Power ranking calculado
// Nota própria do site, com pesos fixos e transparentes (z-score de cada item dentro da liga):
const POWER_W = [["diff", "Saldo de pontos por jogo", 0.35], ["ypp", "Saldo de yards/play", 0.2], ["win", "Aproveitamento", 0.15], ["to", "Saldo de turnovers por jogo", 0.1], ["sos", "Força dos adversários já enfrentados", 0.2]];
function powerRows(lg) {
  const ts = state[lg].teamStats || {};
  const odds = state[lg].odds?.teams || {};
  const rows = allTeams(lg).map((t) => {
    const s = ts[t.id];
    if (!s?.off?.g) return null;
    const g = s.off.g;
    const w = +t.wins || 0, l = +t.losses || 0, tie = +t.ties || 0;
    const nTeams = Object.keys(odds).length || 1;
    const sosRank = odds[t.id]?.sos;
    return {
      t, g, o: odds[t.id] || {},
      v: {
        diff: (s.off.ppg ?? 0) - (s.def.ppg ?? 0),
        ypp: (s.off.ypp ?? 0) - (s.def.ypp ?? 0),
        win: w + l + tie ? (w + tie / 2) / (w + l + tie) : 0,
        to: ((s.def.to ?? 0) - (s.off.to ?? 0)) / g,
        sos: sosRank != null ? 1 - sosRank / nTeams : null,
      },
    };
  }).filter(Boolean);
  const z = {};
  POWER_W.forEach(([k]) => {
    const xs = rows.map((r) => r.v[k]).filter((x) => x != null);
    const m = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length || 1)) || 1;
    z[k] = (x) => (x == null ? 0 : (x - m) / sd);
  });
  rows.forEach((r) => (r.score = POWER_W.reduce((a, [k, , w]) => a + w * z[k](r.v[k]), 0)));
  rows.sort((a, b) => b.score - a.score);
  POWER_W.forEach(([k]) => [...rows].sort((a, b) => (b.v[k] ?? -1e9) - (a.v[k] ?? -1e9)).forEach((r, i) => ((r.rk = r.rk || {})[k] = i + 1)));
  return rows;
}
function renderPower(lg) {
  const rows = powerRows(lg);
  const all = state.pwAll || lg === "nfl";
  const shown = all ? rows : rows.slice(0, 25);
  const max = Math.max(...rows.map((r) => Math.abs(r.score)), 1);
  const f1 = (x, d = 1) => (x >= 0 ? "+" : "") + x.toFixed(d).replace(".", ",");
  const nT = Object.keys(state[lg].odds?.teams || {}).length;
  app.innerHTML = `${statsHead("Estatísticas", lg, "power", (l) => `#/estatisticas/${l}/power`)}
    ${rows.length ? `<div class="scroll"><table class="odds-tbl team-rank power"><thead><tr><th>#</th><th class="l">Time</th><th>Campanha</th><th class="l">Nota</th><th>Saldo pts/jogo</th><th>Saldo yds/play</th><th>Saldo TO/jogo</th><th class="two">Dificuldade dos adversários <span>já enfrentados</span></th><th class="two">Dificuldade dos adversários <span>que faltam</span></th><th class="fpi">Rank ESPN FPI</th></tr></thead><tbody>
      ${shown.map((r, i) => {
        const left = r.o.sosLeft, past = r.o.sos;
        const diffRank = r.o.fpiRank != null ? r.o.fpiRank - (i + 1) : null;
        const sosTxt = (x) => (x == null ? "—" : `${x}º <span class="muted small">${x <= nT / 4 ? "difícil" : x > (nT * 3) / 4 ? "fácil" : "média"}</span>`);
        return `<tr><td><b>${i + 1}</b></td><td class="l">${teamLink(lg, r.t)}</td><td>${esc(r.t.record || "")}</td>
          <td class="l"><div class="pw-bar"><span class="${r.score >= 0 ? "pos" : "neg"}" style="width:${(Math.abs(r.score) / max) * 50}%;${r.score >= 0 ? "left:50%" : `right:50%`}"></span></div><span class="small">${f1(r.score, 2)}</span></td>
          <td>${f1(r.v.diff)} <span class="rk">${r.rk.diff}º</span></td><td>${f1(r.v.ypp, 2)} <span class="rk">${r.rk.ypp}º</span></td><td>${f1(r.v.to, 2)} <span class="rk">${r.rk.to}º</span></td>
          <td>${sosTxt(past)}</td><td>${sosTxt(left)}</td><td>${r.o.fpiRank != null ? `${r.o.fpiRank}º${diffRank ? ` <span class="rk">${diffRank > 0 ? "▼" : "▲"}${Math.abs(diffRank)}</span>` : ""}` : "—"}</td></tr>`;
      }).join("")}</tbody></table></div>
      ${!all ? `<button class="btn small" id="pw-all">Mostrar os ${rows.length} times</button>` : ""}`
    : '<p class="muted">As estatísticas dos times ainda não foram baixadas.</p>'}`;
  document.getElementById("pw-all")?.addEventListener("click", () => { state.pwAll = true; renderPower(lg); });
}

// ------------------------------------------------------------------ Playoff picture (NFL)
// Símbolos no lugar de textos: P = playoff, D = divisão; verde = já garantiu
const PIC_CUP = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1h8v1.5h3V5a3 3 0 0 1-3.2 3A4 4 0 0 1 9 9.9V12h2.5v2.5h-7V12H7V9.9A4 4 0 0 1 4.2 8 3 3 0 0 1 1 5V2.5h3zm0 3H2.5v1A1.5 1.5 0 0 0 4 6.5zm8 0v2.5A1.5 1.5 0 0 0 13.5 5V4z"/></svg>';
const PIC_SYM = {
  bye: '<span class="pic-sym ok" role="img" aria-label="Garantiu o seed 1 e a folga">★</span>',
  div: `<span class="pic-sym ok" role="img" aria-label="Garantiu a divisão">${PIC_CUP}D</span>`,
  po: '<span class="pic-sym ok" role="img" aria-label="Garantiu os playoffs">100% P</span>',
};
// só o clincher da ESPN vale como garantido; 100% na projeção ainda não é vaga matemática
const picPct = (v) => (v >= 99.5 ? "&gt;99%" : pctTxt(v));
function nflPictureHTML() {
  const d = state.nfl;
  const odds = d.odds?.teams || {};
  const pct = (id, k) => odds[id]?.[k];
  const inPo = (t) => ["*", "z", "y", "x"].includes(t.clincher);
  const inDiv = (t) => ["*", "z"].includes(t.clincher);
  const chance = (v, k) => { const x = picPct(v); return x === "—" ? '<span class="muted">—</span>' : `${x} <span class="pic-k">${k}</span>`; };
  const row = (t, seed, note) => `<tr><td>${seed}</td><td class="l">${teamLink("nfl", t, t.clincher === "*" ? PIC_SYM.bye : "")}${note ? `<span class="pic-div">${esc(note)}</span>` : ""}</td><td>${esc(t.record)}</td><td>${inPo(t) ? PIC_SYM.po : chance(pct(t.id, "playoffs"), "P")}</td><td>${inDiv(t) ? PIC_SYM.div : chance(pct(t.id, "div"), "D")}</td></tr>`;
  const conf = (c) => {
    const all = c.divisions.flatMap((dv) => dv.teams.map((t) => ({ ...t, dname: dv.name })));
    const byId = Object.fromEntries(all.map((t) => [t.id, t]));
    const seeds = (c.seeds || []).map((s) => byId[s.id] || s).filter(Boolean);
    const seedIds = new Set(seeds.map((t) => t.id));
    const rest = all.filter((t) => !seedIds.has(t.id));
    const hunt = rest.filter((t) => t.clincher !== "e" && (pct(t.id, "playoffs") ?? 1) > 0).sort((a, b) => (pct(b.id, "playoffs") || 0) - (pct(a.id, "playoffs") || 0));
    const out = rest.filter((t) => !hunt.includes(t));
    const head = `<thead><tr><th>Seed</th><th class="l">Time</th><th>Camp.</th><th>Playoff</th><th>Divisão</th></tr></thead>`;
    return `<h3>${esc(c.name)}</h3><div class="scroll"><table class="odds-tbl picture">${head}<tbody>
      <tr class="grp"><td colspan="5">Líderes de divisão (seeds 1 a 4)</td></tr>
      ${seeds.slice(0, 4).map((t, i) => row(t, i + 1, String(t.dname || "").replace(/^[AN]FC /, ""))).join("")}
      <tr class="grp"><td colspan="5">Wild cards (seeds 5 a 7)</td></tr>
      ${seeds.slice(4, 7).map((t, i) => row(t, i + 5, "")).join("")}
      ${hunt.length ? `<tr class="grp"><td colspan="5">Na briga</td></tr>${hunt.map((t) => row(t, "", "")).join("")}` : ""}
      </tbody></table></div>
      ${out.length ? `<p class="muted small">Fora: ${out.map((t) => esc(t.short || t.abbr)).join(", ")}.</p>` : ""}`;
  };
  // jogos da semana que mais mexem na briga: quanto mais incerta a vaga dos dois times, mais importante
  const games = (d.games || []).filter((g) => !g.completed).map((g) => {
    const stake = g.teams.reduce((a, t) => { const p = (pct(t.id, "playoffs") ?? 0) / 100; return a + p * (1 - p); }, 0);
    return { g, stake };
  }).filter((x) => x.stake > 0.05).sort((a, b) => b.stake - a.stake).slice(0, 6);
  const tm = teamMap("nfl");
  const gamesHTML = games.length ? `<h3>Jogos que mais mexem na briga</h3><div class="grid three">${games.map(({ g }) => `<a class="card pic-game" href="${gameHref("nfl", g.id)}">${g.teams.slice().sort((a) => (a.homeAway === "away" ? -1 : 1)).map((t) => `<div>${img(tm[t.id]?.logo || t.logo, "", "dlogo")} <b>${esc(tm[t.id]?.short || t.abbr)}</b> <span class="muted small">${esc(tm[t.id]?.record || "")} · ${inPo(tm[t.id] || t) ? "100%" : picPct(pct(t.id, "playoffs"))} P</span></div>`).join("")}<div class="muted small">${g.state === "in" ? '<span class="live">AO VIVO</span>' : esc(fmtDate(g.date))}</div></a>`).join("")}</div>` : "";
  const bye = allTeams("nfl").some((t) => t.clincher === "*");
  const legend = `<span class="pic-legend">${bye ? `<span>${PIC_SYM.bye} seed 1 e folga</span>` : ""}<span>${PIC_SYM.div} garantiu a divisão</span><span>${PIC_SYM.po} garantiu os playoffs</span><span><b class="pic-k">% P</b> chance de playoff</span><span><b class="pic-k">% D</b> chance de divisão</span></span>`;
  return `<details class="sec" open><summary class="pic-top"><h2>Playoff picture</h2>${legend}</summary>
    ${gamesHTML}${d.conferences.map(conf).join("")}</details>`;
}

// ------------------------------------------------------------------ Comparador de jogadores e de times
const LOWER_BETTER = new Set(["int", "fum", "fl"]);
async function renderCompare(lg, mode, a, b) {
  lg = lg === "cfb" ? "cfb" : "nfl";
  mode = mode === "t" ? "t" : "j";
  const seg = statsHead("Comparar", lg, "comparar", (l) => `#/comparar/${l}/${mode}`, `<div class="seg"><a href="#/comparar/${lg}/j" class="${mode === "j" ? "on" : ""}">Jogadores</a><a href="#/comparar/${lg}/t" class="${mode === "t" ? "on" : ""}">Times</a></div>`);
  const go = (x, y) => { location.hash = `#/comparar/${lg}/${mode}/${encodeURIComponent(x || "-")}/${encodeURIComponent(y || "-")}`; };
  a = a && a !== "-" ? decodeURIComponent(a) : "";
  b = b && b !== "-" ? decodeURIComponent(b) : "";
  const tm = teamMap(lg);
  if (mode === "j") {
    app.innerHTML = `${seg}<p class="muted">Carregando jogadores…</p>`;
    const ps = await loadPlayers(lg);
    if (!location.hash.startsWith(`#/comparar/${lg}/j`)) return;
    const byId = Object.fromEntries(ps.map((p) => [p.id, p]));
    const label = (p) => `${p.n} (${p.p || "?"}, ${tm[p.t]?.abbr || ""})`;
    const opts = ps.slice().sort((x, y) => x.n.localeCompare(y.n)).map((p) => `<option value="${esc(label(p))}">`).join("");
    const P = [byId[a], byId[b]];
    const keys = BOARD_GROUPS.map((g) => ({ g: g.g, items: g.items.filter((it) => P.some((p) => p && p[it.k])) })).filter((g) => g.items.length);
    const rankOf = (k, v) => (v ? ps.filter((p) => p[k] && (LOWER_BETTER.has(k) ? p[k] < v : p[k] > v)).length + 1 : null);
    const fmt = (v) => (v == null ? "—" : Number.isInteger(v) ? num(v) : String(v).replace(".", ","));
    const head = (p) => (p ? `<a class="cmp-head" href="${playerHref(lg, p.id)}"><img class="rep-pic" src="${headshot(lg, p.id)}" alt="" onerror="this.style.visibility='hidden'"><span><b>${esc(p.n)}</b><span class="muted small">${esc(p.p || "")} · ${esc(tm[p.t]?.short || "")} · ${p.gp || 0} jogos</span></span></a>` : '<span class="muted">Escolha um jogador</span>');
    const table = P[0] && P[1] ? keys.map((g) => `<h3>${esc(g.g)}</h3><table class="cmp2"><tbody>${g.items.map((it) => {
      const [x, y] = P.map((p) => p[it.k] ?? null);
      const better = x == null || y == null || x === y ? 0 : (LOWER_BETTER.has(it.k) ? x < y : x > y) ? 1 : 2;
      const tot = Math.abs(x || 0) + Math.abs(y || 0) || 1;
      const rk = (v) => { const r = rankOf(it.k, v); return r ? `<span class="rk">${r}º</span>` : ""; };
      return `<tr><td class="${better === 1 ? "win" : ""}">${fmt(x)} ${rk(x)}</td><td class="mid"><div class="cmp-lab">${esc(it.label)}</div><div class="cmp-bar"><span style="width:${(Math.abs(x || 0) / tot) * 100}%"></span><span style="width:${(Math.abs(y || 0) / tot) * 100}%"></span></div></td><td class="${better === 2 ? "win" : ""}">${fmt(y)} ${rk(y)}</td></tr>`;
    }).join("")}</tbody></table>`).join("") : '<p class="muted">Escolha os dois jogadores para ver a comparação.</p>';
    app.innerHTML = `${seg}
      <div class="cmp-pick"><input list="cmp-pl" id="cmp-a" placeholder="Jogador 1" value="${P[0] ? esc(label(P[0])) : ""}"><span>x</span><input list="cmp-pl" id="cmp-b" placeholder="Jogador 2" value="${P[1] ? esc(label(P[1])) : ""}"><datalist id="cmp-pl">${opts}</datalist></div>
      <div class="cmp-heads">${head(P[0])}${head(P[1])}</div>
      ${table}`;
    const find = (v) => ps.find((p) => label(p) === v) || ps.find((p) => fold(p.n) === fold(v));
    ["a", "b"].forEach((s, i) => document.getElementById(`cmp-${s}`).addEventListener("change", (e) => {
      const p = find(e.target.value);
      if (!p) return;
      go(i === 0 ? p.id : P[0]?.id, i === 1 ? p.id : P[1]?.id);
    }));
    return;
  }
  // times
  const teams = allTeams(lg).slice().sort((x, y) => x.name.localeCompare(y.name));
  const ts = state[lg].teamStats || {};
  const odds = state[lg].odds?.teams || {};
  const power = powerRows(lg);
  const pIdx = Object.fromEntries(power.map((r, i) => [r.t.id, i + 1]));
  const T = [tm[a], tm[b]];
  const sel = (id, cur) => `<select id="${id}"><option value="">Escolha um time</option>${teams.map((t) => `<option value="${esc(t.id)}" ${cur?.id === t.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>`;
  const rk = (side, k, dir, id) => {
    const rows = Object.entries(ts).filter(([, v]) => v[side]?.[k] != null).sort((x, y) => dir * (y[1][side][k] - x[1][side][k]));
    const i = rows.findIndex(([tid]) => tid === id);
    return i >= 0 ? `<span class="rk">${i + 1}º</span>` : "";
  };
  const f = (k, v) => (v == null ? "—" : k === "third" ? `${v.toFixed(1).replace(".", ",")}%` : k === "ypp" ? v.toFixed(2).replace(".", ",") : ["td", "to", "sacks"].includes(k) ? num(Math.round(v)) : v.toFixed(1).replace(".", ","));
  const line = (label, x, y, dir, fx = (v) => v, rx = ["", ""]) => {
    const better = x == null || y == null || x === y ? 0 : (dir > 0 ? x > y : x < y) ? 1 : 2;
    return `<tr><td class="${better === 1 ? "win" : ""}">${fx(x)} ${rx[0]}</td><td class="mid"><div class="cmp-lab">${esc(label)}</div></td><td class="${better === 2 ? "win" : ""}">${fx(y)} ${rx[1]}</td></tr>`;
  };
  let body = '<p class="muted">Escolha os dois times para ver a comparação.</p>';
  if (T[0] && T[1]) {
    const [A, B] = T;
    const sec = (side, title) => `<h3>${title}</h3><table class="cmp2"><tbody>${TEAM_COLS[side].map(([k, label, dir]) => line(label, ts[A.id]?.[side]?.[k], ts[B.id]?.[side]?.[k], dir, (v) => f(k, v), [rk(side, k, dir, A.id), rk(side, k, dir, B.id)])).join("")}</tbody></table>`;
    const pc = (k) => line(k === "playoffs" ? "Chance de playoff" : "Chance de título", odds[A.id]?.[k], odds[B.id]?.[k], 1, pctTxt);
    body = `<h3>Geral</h3><table class="cmp2"><tbody>
      <tr><td>${esc(A.record)}</td><td class="mid"><div class="cmp-lab">Campanha</div></td><td>${esc(B.record)}</td></tr>
      ${line("Power ranking do site", pIdx[A.id], pIdx[B.id], -1, (v) => (v ? `${v}º` : "—"))}
      ${line("ESPN FPI", odds[A.id]?.fpi, odds[B.id]?.fpi, 1, (v) => (v == null ? "—" : v.toFixed(1).replace(".", ",")))}
      ${pc("playoffs")}${pc("title")}</tbody></table>
      ${sec("off", "Ataque")}${sec("def", "Defesa")}`;
  }
  app.innerHTML = `${seg}
    <div class="cmp-pick">${sel("cmp-a", T[0])}<span>x</span>${sel("cmp-b", T[1])}</div>
    <div class="cmp-heads">${T.map((t) => (t ? `<a class="cmp-head" href="#/time/${lg}/${esc(t.id)}">${img(t.logo, "", "rep-pic logo")}<span><b>${esc(t.name)}</b><span class="muted small">${esc(lg === "nfl" ? t.division || "" : t.conference || "")}</span></span></a>` : '<span class="muted">Escolha um time</span>')).join("")}</div>
    ${body}`;
  ["a", "b"].forEach((s, i) => document.getElementById(`cmp-${s}`).addEventListener("change", (e) => go(i === 0 ? e.target.value : T[0]?.id, i === 1 ? e.target.value : T[1]?.id)));
}

// ------------------------------------------------------------------ Temporadas passadas
const SEASON_LEADERS = [
  ["offense", "passing.passingYards", "Jardas passadas", "passing", "passingYards"],
  ["offense", "passing.passingTouchdowns", "TDs de passe", "passing", "passingTouchdowns"],
  ["offense", "rushing.rushingYards", "Jardas corridas", "rushing", "rushingYards"],
  ["offense", "receiving.receivingYards", "Jardas recebidas", "receiving", "receivingYards"],
  ["defense", "defensive.sacks", "Sacks", "defensive", "sacks"],
  ["defense", "defensiveInterceptions.interceptions", "Interceptions", "defensiveInterceptions", "interceptions"],
  ["defense", "defensive.totalTackles", "Tackles", "defensive", "totalTackles"],
];
const ESPN_WEB = "https://site.web.api.espn.com/apis/common/v3/sports/football";
async function seasonLeaders(lg, year) {
  const slug = lg === "cfb" ? "college-football" : "nfl";
  return Promise.all(SEASON_LEADERS.map(async ([cat, sort, label, cname, key]) => {
    try {
      const d = await espn(`${ESPN_WEB}/${slug}/statistics/byathlete?region=us&lang=en&contentorigin=espn&season=${year}&seasontype=2&category=${cat}&sort=${sort}:desc&limit=5&isqualified=false`);
      const names = Object.fromEntries((d.categories || []).map((c) => [c.name.toLowerCase(), c.names || []]));
      const rows = (d.athletes || []).map((a) => {
        const c = (a.categories || []).find((x) => x.name.toLowerCase() === cname.toLowerCase());
        const i = (names[cname.toLowerCase()] || []).indexOf(key);
        const v = c && i >= 0 ? c.totals?.[i] : null;
        return { id: a.athlete?.id, n: a.athlete?.displayName, team: a.athlete?.teamShortName, v: v && v !== "-" ? v : null };
      });
      return { label, rows };
    } catch (e) { return { label, rows: [] }; }
  }));
}
// Seeds que a ESPN não informa (ou informa errado) nas temporadas antigas. Posição na lista = seed, valor = id do time na ESPN.
// NFL: [AFC, NFC], de 2002 a 2013 (Wikipedia, conferido com os mandos de campo). College: os 4 do CFP, de 2014 a 2023.
const NFL_OLD_SEEDS = {
2002: [[13, 10, 23, 20, 11, 5], [21, 27, 9, 25, 19, 1]],
2003: [[17, 12, 11, 33, 10, 7], [21, 14, 29, 9, 26, 6]],
2004: [[23, 17, 11, 24, 20, 7], [21, 1, 9, 26, 14, 16]],
2005: [[11, 7, 4, 17, 30, 23], [26, 3, 27, 19, 29, 28]],
2006: [[24, 33, 11, 17, 20, 12], [3, 18, 21, 26, 6, 19]],
2007: [[17, 11, 24, 23, 30, 10], [6, 9, 26, 27, 19, 28]],
2008: [[10, 23, 15, 24, 11, 33], [19, 29, 16, 22, 1, 21]],
2009: [[11, 24, 17, 4, 20, 33], [18, 16, 6, 22, 9, 21]],
2010: [[17, 23, 11, 12, 33, 20], [1, 3, 21, 26, 18, 9]],
2011: [[17, 33, 34, 7, 23, 4], [9, 25, 18, 19, 1, 8]],
2012: [[7, 17, 34, 33, 11, 4], [1, 25, 9, 28, 26, 16]],
2013: [[7, 17, 4, 11, 12, 24], [26, 29, 21, 9, 25, 18]],
};
const CFP4_SEEDS = {
  2014: [333, 2483, 52, 194], 2015: [228, 333, 127, 201], 2016: [333, 228, 194, 264], 2017: [228, 201, 61, 333], 2018: [333, 228, 87, 201],
  2019: [99, 194, 228, 201], 2020: [333, 228, 194, 87], 2021: [333, 130, 61, 2132], 2022: [61, 130, 2628, 194], 2023: [130, 264, 251, 333],
};
// Em 2004 e 2005 a final do BCS vem da ESPN só com o nome do bowl: acha pelo confronto
const BCS_FINALS = { 2004: ["30", "201"], 2005: ["251", "30"] };
function nflSeedMap(year, standings) {
  const out = {};
  if (NFL_OLD_SEEDS[year]) NFL_OLD_SEEDS[year].forEach((conf) => conf.forEach((id, i) => (out[id] = i + 1)));
  else (standings?.children || []).forEach((c) => (c.children || []).forEach((dv) => (dv.standings?.entries || []).forEach((e) => {
    const seed = +(e.stats || []).find((x) => x.name === "playoffSeed")?.value || 0;
    if (seed && seed <= (year >= 2020 ? 7 : 6)) out[e.team.id] = seed;
  })));
  return out;
}
// Jogos do mata-mata, da primeira rodada até a final
async function seasonPost(lg, year) {
  const toGames = (evs) => evs.filter((e) => e.competitions?.[0]?.competitors?.length === 2).map(jsGame);
  if (lg === "nfl") {
    const weeks = await Promise.all([1, 2, 3, 4, 5].map((w) => espn(`${ESPN_SITE}/nfl/scoreboard?seasontype=3&week=${w}&dates=${year}`).catch(() => null)));
    const [wc, div, conf, w4, w5] = weeks.map((d) => toGames(d?.events || []));
    // até 2008 o Super Bowl é a semana 4; depois a semana 4 é o Pro Bowl
    return [wc, div, conf, [...w4, ...w5].filter((g) => /Super Bowl/i.test(g.note || ""))].filter((r) => r.length);
  }
  const d = await espn(`${ESPN_SITE}/college-football/scoreboard?seasontype=3&week=1&dates=${year}&groups=80&limit=200`).catch(() => null);
  const games = toGames(d?.events || []).filter((g) => !/FCS/i.test(g.note || ""));
  if (BCS_FINALS[year]) return [[findGame(games, ...BCS_FINALS[year])].filter(Boolean)].filter((r) => r.length);
  return [/Playoff First Round/i, /Playoff Quarterfinal/i, /Semifinal/i, /National Championship/i].map((re) => games.filter((g) => re.test(g.note || ""))).filter((r) => r.length);
}
function pastBracket(lg, year, rounds, standings) {
  let seeds = {};
  let confOf = {};
  if (lg === "nfl") {
    seeds = nflSeedMap(year, standings);
    (standings?.children || []).forEach((c) => (c.children || []).forEach((dv) => (dv.standings?.entries || []).forEach((e) => (confOf[e.team.id] = c.abbreviation))));
  } else if (CFP4_SEEDS[year]) CFP4_SEEDS[year].forEach((id, i) => (seeds[id] = i + 1));
  else rounds.flat().forEach((g) => g.teams.forEach((t) => { if (t.rank && t.rank < 26) seeds[t.id] = t.rank; }));
  const root = brTree(lg, rounds, (id) => seeds[id]);
  if (!root) return "";
  let { match, kids } = root;
  // AFC sempre à esquerda, como na chave oficial
  if (lg === "nfl" && confOf[match.a.team.id] === "NFC") {
    match = { ...match, a: match.b, b: match.a };
    kids = [kids[1], kids[0]];
  }
  return bracketHTML({
    key: `${lg}-${year}`,
    left: kids[0],
    right: kids[1],
    final: { match },
    heads: (lg === "nfl" ? ["Wild Card", "Divisional", "Final"] : ["1ª rodada", "Quartas", "Semifinal"]).slice(4 - rounds.length),
    leftTitle: confOf[match.a.team.id],
    rightTitle: confOf[match.b.team.id],
    finalTitle: lg === "nfl" ? "Super Bowl" : "Final nacional",
  });
}
async function renderSeasons(lg, year) {
  lg = lg === "cfb" ? "cfb" : "nfl";
  const cur = +state[lg].season || new Date().getFullYear();
  const first = lg === "nfl" ? 2002 : 2004;
  year = +year || cur - 1;
  if (year >= cur) year = cur - 1;
  const years = Array.from({ length: cur - first }, (_, i) => cur - 1 - i);
  const here = location.hash;
  const head = statsHead("Temporadas passadas", lg, "temporadas", (l) => `#/temporadas/${l}/${year}`, `<select id="season-sel">${years.map((y) => `<option value="${y}" ${y === year ? "selected" : ""}>${y}${lg === "nfl" ? ` (Super Bowl ${romanSB(y - 1965)})` : ""}</option>`).join("")}</select>`);
  app.innerHTML = `${head}<p class="muted">Carregando a temporada ${year}…</p>`;
  const bindSel = () => document.getElementById("season-sel")?.addEventListener("change", (e) => { location.hash = `#/temporadas/${lg}/${e.target.value}`; });
  bindSel();
  const [post, leaders, standings] = await Promise.all([
    seasonPost(lg, year),
    seasonLeaders(lg, year),
    lg === "nfl" ? espn(`${ESPN_STAND}/nfl/standings?season=${year}&level=3`).catch(() => null) : Promise.resolve(null),
  ]);
  if (location.hash !== here) return;
  const fin = post[post.length - 1]?.[0];
  let champ = "";
  if (fin) {
    const w = fin.teams.find((x) => x.winner), l = fin.teams.find((x) => !x.winner);
    if (w && l) champ = `<div class="champ card">${img(w.logo, "", "champ-logo")}<div><div class="rep-tag">Campeão ${lg === "nfl" ? `· Super Bowl ${romanSB(year - 1965)}` : "nacional"}</div><h2>${esc(w.name || "")}</h2><div class="muted">${esc(w.score)} x ${esc(l.score)} sobre o ${esc(l.name || "")}${fin.venue ? ` · ${esc(fin.venue)}` : ""}</div><a href="${gameHref(lg, fin.id)}">Ver o jogo ›</a></div></div>`;
  }
  const bcs = lg === "cfb" && year < 2014;
  const postHTML = post.length
    ? `<h2>${lg === "nfl" ? "Playoffs" : bcs ? "Final nacional (BCS)" : "College Football Playoff"}</h2>${pastBracket(lg, year, post, standings)}`
    : `<p class="muted">Sem dados de playoff para ${year}.</p>`;
  let standHTML = "";
  if (standings?.children) {
    const seeds = nflSeedMap(year, standings);
    standHTML = `<details class="sec"><summary><h2>Classificação final</h2></summary><div class="grid two">${standings.children.map((conf) => `<div><h3>${esc(conf.abbreviation || conf.name)}</h3>${(conf.children || []).map((dv) => {
      const rows = (dv.standings?.entries || []).map((e) => {
        const st = Object.fromEntries((e.stats || []).map((s) => [s.name, s]));
        return { t: e.team, w: +(st.wins?.value || 0), rec: st.overall?.displayValue || `${st.wins?.displayValue}-${st.losses?.displayValue}`, seed: seeds[e.team.id], pct: +(st.winPercent?.value || 0) };
      }).sort((a, b) => b.pct - a.pct);
      return `<table class="box past-st"><thead><tr><th class="l">${esc(dv.name)}</th><th>Campanha</th><th>Seed</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="l">${img(r.t.logos?.[0]?.href, "", "dlogo")} ${esc(r.t.shortDisplayName || r.t.displayName)}</td><td>${esc(r.rec)}</td><td>${r.seed || ""}</td></tr>`).join("")}</tbody></table>`;
    }).join("")}</div>`).join("")}</div></details>`;
  }
  const leadHTML = `<h2>Líderes da temporada regular</h2><div class="grid three">${leaders.filter((l) => l.rows.length).map((l) => `<div class="card"><h3>${esc(l.label)}</h3><ol class="lead-list">${l.rows.map((r) => `<li><a href="${playerHref(lg, r.id)}">${esc(r.n)}</a> <span class="muted small">${esc(r.team || "")}</span>${r.v ? ` <b>${esc(r.v)}</b>` : ""}</li>`).join("")}</ol></div>`).join("")}</div>
    ${lg === "cfb" ? '<p class="muted small">Sem os números: a ESPN não informa os de temporadas antigas.</p>' : ""}`;
  app.innerHTML = `${head}${champ}${postHTML}${leadHTML}${standHTML}`;
  bindSel();
  bindBrackets(app);
}
function romanSB(n) {
  if (n <= 0) return "";
  const m = [[50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let r = "";
  for (const [v, s] of m) while (n >= v) { r += s; n -= v; }
  return r;
}

// ------------------------------------------------------------------ Recordes e marcas (NFL)
// Recordes conferidos na Wikipedia (List of NFL individual records / quarterback records) em 21/12/2026.
const NFL_SEASON_REC = [
  { k: "pyd", label: "Jardas passadas", v: 5477, who: "Peyton Manning", when: "2013" },
  { k: "ptd", label: "TDs de passe", v: 55, who: "Peyton Manning", when: "2013" },
  { k: "cmp", label: "Passes completos", v: 490, who: "Tom Brady", when: "2022" },
  { k: "ryd", label: "Jardas corridas", v: 2105, who: "Eric Dickerson", when: "1984" },
  { k: "rtd", label: "TDs corridos", v: 28, who: "LaDainian Tomlinson", when: "2006" },
  { k: "rec", label: "Recepções", v: 149, who: "Michael Thomas", when: "2019" },
  { k: "recyd", label: "Jardas recebidas", v: 1964, who: "Calvin Johnson", when: "2012" },
  { k: "rectd", label: "TDs recebidos", v: 23, who: "Randy Moss", when: "2007" },
  { k: "td", label: "Touchdowns totais", v: 31, who: "LaDainian Tomlinson", when: "2006" },
  { k: "pts", label: "Pontos", v: 186, who: "LaDainian Tomlinson", when: "2006" },
  { k: "sacks", label: "Sacks", v: 23, who: "Myles Garrett", when: "2025" },
  { k: "dint", label: "Interceptions", v: 14, who: "Night Train Lane", when: "1952 (12 jogos)" },
];
const NFL_CAREER_REC = [
  ["Jardas passadas", "89.214", "Tom Brady", "2000–2022"],
  ["TDs de passe", "649", "Tom Brady", "2000–2022"],
  ["Vitórias como QB titular", "251", "Tom Brady", "2001–2022"],
  ["Jardas corridas", "18.355", "Emmitt Smith", "1990–2004"],
  ["TDs corridos", "164", "Emmitt Smith", "1990–2004"],
  ["Recepções", "1.549", "Jerry Rice", "1985–2004"],
  ["Jardas recebidas", "22.895", "Jerry Rice", "1985–2004"],
  ["TDs recebidos", "197", "Jerry Rice", "1985–2004"],
  ["Sacks (oficial desde 1982)", "200", "Bruce Smith", "1985–2003"],
  ["Interceptions", "81", "Paul Krause", "1964–1979"],
  ["Pontos", "2.673", "Adam Vinatieri", "1996–2020"],
];
const NFL_OTHER_REC = [
  ["Passer rating numa temporada", "122,5", "Aaron Rodgers", "2011"],
  ["Field goal mais longo", "68 jardas", "Cam Little", "2025"],
];
async function renderRecords(lg) {
  lg = lg === "cfb" ? "cfb" : "nfl";
  const seg = statsHead("Recordes e marcas", lg, "recordes", (l) => `#/recordes/${l}`);
  if (lg === "cfb") {
    app.innerHTML = `${seg}<p class="muted">Por enquanto, só a NFL.</p>`;
    return;
  }
  app.innerHTML = `${seg}<p class="muted">Carregando…</p>`;
  const ps = await loadPlayers("nfl").catch(() => []);
  if (!location.hash.startsWith("#/recordes")) return;
  const tm = teamMap("nfl");
  const ts = state.nfl.teamStats || {};
  const pace = NFL_SEASON_REC.map((r) => {
    const best = ps.filter((p) => p[r.k]).sort((a, b) => b[r.k] - a[r.k])[0];
    if (!best) return { r };
    const g = ts[best.t]?.off?.g || best.gp || 1;
    const proj = (best[r.k] / g) * 17;
    return { r, p: best, g, proj, pct: proj / r.v };
  });
  const fmtN = (v, k) => (k === "sacks" ? String(+v.toFixed(1)).replace(".", ",") : num(Math.round(v)));
  const paceHTML = `<div class="scroll"><table class="odds-tbl rec-pace"><thead><tr><th class="l">Recorde de temporada</th><th>Marca</th><th class="l">Líder em ${esc(state.nfl.season)}</th><th>Agora</th><th>Ritmo para 17 jogos</th><th class="l">Comparado ao recorde</th></tr></thead><tbody>
    ${pace.map(({ r, p, g, proj, pct }) => `<tr class="${pct >= 1 ? "hot" : ""}"><td class="l"><b>${esc(r.label)}</b></td><td>${fmtN(r.v, r.k)}<div class="muted small">${esc(r.who)}, ${esc(r.when)}</div></td>
      <td class="l">${p ? `<a href="${playerHref("nfl", p.id)}">${esc(p.n)}</a> <span class="muted small">${esc(tm[p.t]?.abbr || "")}</span>` : "—"}</td>
      <td>${p ? fmtN(p[r.k], r.k) : "—"}<div class="muted small">${p ? `em ${g} jogos do time` : ""}</div></td><td>${p ? fmtN(proj, r.k) : "—"}</td>
      <td class="l">${p ? `<div class="rec-bar"><span style="width:${Math.min(100, pct * 100)}%"></span></div> <span class="small">${pct >= 1 ? "<b>no ritmo de bater o recorde</b>" : `${Math.min(99, Math.floor(pct * 100))}% do recorde`}</span>` : ""}</td></tr>`).join("")}
    </tbody></table></div>`;
  const simple = (rows) => `<div class="scroll"><table class="odds-tbl"><thead><tr><th class="l">Marca</th><th>Recorde</th><th class="l">Quem</th><th>Quando</th></tr></thead><tbody>${rows.map(([l, v, w, q]) => `<tr><td class="l"><b>${esc(l)}</b></td><td>${esc(v)}</td><td class="l">${esc(w)}</td><td>${esc(q)}</td></tr>`).join("")}</tbody></table></div>`;
  app.innerHTML = `${seg}
    <details class="sec" open><summary><h2>Em ritmo de recorde?</h2></summary>${paceHTML}</details>
    <details class="sec" open><summary><h2>Recordes de uma temporada</h2></summary>${simple([...NFL_SEASON_REC.map((r) => [r.label, fmtN(r.v, r.k), r.who, r.when]), ...NFL_OTHER_REC])}</details>
    <details class="sec" open><summary><h2>Recordes de carreira</h2></summary>${simple(NFL_CAREER_REC)}</details>
    <p class="legend">Recordes: Wikipedia, 21/12/2026.</p>`;
}

// ------------------------------------------------------------------ Report da rodada
// data/report.json é montado pela rotina (scripts/report.py): destaques escolhidos por pontuação,
// resumos dos jogos e notícias da ESPN separadas em destaques, lesões e outras.
async function loadReport() {
  if (!state.report) {
    try { state.report = await load("report"); } catch (e) { state.report = {}; }
  }
  return state.report;
}
const NEWS_KIND = [["highlight", "Destaques"], ["injury", "Lesões"], ["other", "Outras notícias"]];
function reportItemHTML(lg, it, mark = false) {
  const t = teamMap(lg)[it.team || it.id];
  const href = it.kind === "player" ? playerHref(lg, it.id) : `#/time/${lg}/${esc(it.id)}`;
  const pic = it.kind === "player" ? `<img class="rep-pic" src="${headshot(lg, it.id)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : img(t?.logo, "", "rep-pic logo");
  const tag = { pass: "Passe", rush: "Corrida", rec: "Recepção", def: "Defesa", team: "Time", streak: "Sequência", clinch: "Classificação" }[it.cat] || "";
  return `<a class="rep-card" href="${href}">${pic}<div><div class="rep-tag">${esc(tag)}${t && it.kind === "player" ? ` · ${esc(t.short || t.abbr)}` : ""}${mark ? lgMark(lg) : ""}</div>
    <b>${esc(it.title)}</b><div class="rep-line">${esc(it.line)}</div>${it.game && !it.line.includes(it.game) ? `<div class="muted small">${esc(it.game)}</div>` : ""}</div></a>`;
}
const newsLink = (n) => `<li><a href="${safeUrl(n.url)}" target="_blank" rel="noopener">${esc(n.headline)}</a>${n.desc ? `<div class="muted small">${esc(n.desc)}</div>` : ""}</li>`;
const recapLink = (r) => `<li><span class="rep-score">${esc(r.game)}</span> <a href="${safeUrl(r.url)}" target="_blank" rel="noopener">${esc(r.headline)}</a>${r.desc ? `<div class="muted small">${esc(r.desc)}</div>` : ""}</li>`;
const lgMark = (lg) => `<img class="rep-lgmark" src="${esc(LEAGUES[lg].logo)}" alt="${esc(LG_NAME[lg])}">`;
// "CIN 20 x 45 CAR" (visitante primeiro) em dois lados, com o time de cada um
function recapSides(lg, r) {
  const m = /^(\S+) (\d+) x (\d+) (\S+)$/.exec(r.game || "");
  if (!m) return null;
  const team = (abbr) => allTeams(lg).find((t) => t.abbr === abbr);
  return [{ abbr: m[1], score: +m[2], t: team(m[1]) }, { abbr: m[4], score: +m[3], t: team(m[4]) }];
}
// Jogo que mais importa na rodada: vaga ou CFP em disputa, ranqueados, placar apertado e virada
function recapWeight(lg, r) {
  const s = recapSides(lg, r), h = r.headline || "";
  const margin = s ? Math.abs(s[0].score - s[1].score) : 99;
  return (margin <= 3 ? 3 : margin <= 8 ? 1 : 0) + (/\b(clinch\w*|eliminat\w*|title|CFP|Super Bowl|championship)\b/i.test(h) ? 3 : 0)
    + (/\bNo\. \d/.test(h) ? 1 : 0) + (/\b(rall\w+|comebacks?|stun\w*|seconds left|late|overtime|2?OT)\b/i.test(h) ? 2 : 0);
}
function reportGameHTML(lg, r) {
  const s = recapSides(lg, r);
  const row = (x, y) => `<span class="rep-side${x.score < y.score ? " lost" : ""}">${img(x.t?.logo)}<span>${esc(x.abbr)}</span><b>${x.score}</b></span>`;
  return `<div class="rep-game"><a class="rep-sides" href="${gameHref(lg, r.event)}">${s ? row(s[0], s[1]) + row(s[1], s[0]) : esc(r.game)}</a>
    <a class="rep-head" href="${safeUrl(r.url)}" target="_blank" rel="noopener">${lgMark(lg)}${esc(r.headline)}</a></div>`;
}
// O principal das ligas ligadas, alternado entre elas (1º de cada, 2º de cada...). Tudo aparece também nos dropdowns.
function reportTopHTML(on, rep) {
  const lgs = on.filter((lg) => rep[lg]);
  const mix = (n, list) => Array.from({ length: n }, (_, i) => lgs.map((lg) => [lg, list(rep[lg], lg)[i]])).flat().filter(([, x]) => x);
  const nItems = lgs.length === 1 ? 4 : lgs.length === 2 ? 2 : 1;
  const items = mix(nItems, (r) => (r.items || []).filter((it, i, xs) => xs.findIndex((x) => x.event === it.event) === i)); // um por jogo
  const games = mix(lgs.length === 1 ? 2 : 1, (r, lg) => [...(r.recaps || [])].sort((a, b) => recapWeight(lg, b) - recapWeight(lg, a)));
  // a mais recente que não seja opinião, lista ("The 26 best...", "Top five...") nem o resumo de um jogo
  const news = mix(lgs.length === 1 ? 2 : 1, (r) => (r.news || []).filter((n) => (n.kind || "other") !== "other" && !/^(the \d+|\d+|top) /i.test(n.headline) && !(r.recaps || []).some((x) => x.headline === n.headline))
    .sort((a, b) => String(b.published).localeCompare(String(a.published))));
  if (!items.length && !games.length && !news.length) return "";
  return `<h2>Principais</h2>
    <div class="rep-top">${items.map(([lg, it]) => reportItemHTML(lg, it, true)).join("")}</div>
    <div class="rep-games">${games.map(([lg, r]) => reportGameHTML(lg, r)).join("")}</div>
    <div class="rep-top">${news.map(([lg, n]) => `<a class="rep-newsrow" href="${safeUrl(n.url)}" target="_blank" rel="noopener">${lgMark(lg)}<span>${esc(n.headline)}</span></a>`).join("")}</div>`;
}
// Cada parte do report, com um dropdown por liga
const REPORT_PARTS = [
  ["Destaques", (r) => (r.items || []).length, (r, lg) => `<div class="rep-grid">${r.items.map((it) => reportItemHTML(lg, it)).join("")}</div>`],
  ["Resumos dos jogos", (r) => (r.recaps || []).length, (r) => `<ul class="news">${r.recaps.map(recapLink).join("")}</ul>`],
  ["Notícias", (r) => (r.news || []).length, (r) => NEWS_KIND.map(([k, label]) => {
    const xs = r.news.filter((n) => (n.kind || "other") === k);
    return xs.length ? `<h3>${label}</h3><ul class="news">${xs.map(newsLink).join("")}</ul>` : "";
  }).join("")],
];
function reportPartHTML([title, count, body], rep) {
  const drops = Object.keys(LEAGUES).filter((lg) => rep[lg] && count(rep[lg])).map((lg) => `<details class="rep-drop" data-lg="${lg}"><summary>${lgMark(lg)}<b>${esc(LG_NAME[lg])}</b>
    <span class="muted small">${title === "Notícias" ? "" : `${esc(rep[lg].label)} · `}${count(rep[lg])}</span></summary><div class="rep-body">${body(rep[lg], lg)}</div></details>`).join("");
  return drops ? `<section class="rep-part"><h2>${title}</h2>${drops}</section>` : "";
}
async function renderReport(lg) {
  const f = state.reportFilter;
  if (LEAGUES[lg]) f[lg] = true; // link direto para uma liga: garante que ela aparece
  app.innerHTML = `<h1>Report da rodada</h1><p class="muted">Carregando…</p>`;
  const rep = await loadReport();
  if (location.hash.replace(/^#\/?/, "").split("/")[0] !== "report") return;
  app.innerHTML = `<h1>Report da rodada</h1>${lgFilterHTML(f)}<div id="rep-top"></div>
    ${REPORT_PARTS.map((p) => reportPartHTML(p, rep)).join("")}
    <p class="muted" id="rep-none">Nenhuma liga ligada.</p>`;
  // ligar e desligar refaz só o topo; os dropdowns apenas somem e voltam, para não fechar o que estava aberto
  const show = () => {
    const on = Object.keys(LEAGUES).filter((id) => lgOn(f, id));
    document.getElementById("rep-top").innerHTML = reportTopHTML(on, rep);
    app.querySelectorAll(".rep-drop").forEach((d) => { d.hidden = !on.includes(d.dataset.lg); });
    app.querySelectorAll(".rep-part").forEach((s) => { s.hidden = !s.querySelector(".rep-drop:not([hidden])"); });
    document.getElementById("rep-none").hidden = on.length > 0;
  };
  bindLgFilter("reportFilter", show);
  show();
}

// ------------------------------------------------------------------ Chances de playoff (ESPN FPI)
const pctTxt = (v) => (v == null ? "—" : v >= 99.95 ? "✓" : v <= 0 ? "—" : v < 0.1 ? "<0,1%" : `${v >= 10 ? Math.min(99, Math.round(v)) : v.toFixed(1).replace(".", ",")}%`);
const pctCell = (v) => `<td class="odds" style="--p:${Math.max(0, Math.min(100, v || 0))}">${pctTxt(v)}</td>`;
// probabilidade de vitória pela diferença de FPI (pontos acima de um time médio, campo neutro)
function winProb(fa, fb, sd = 15) {
  const x = (fa - fb) / (sd * Math.SQRT2);
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 50 * (1 + (x >= 0 ? erf : -erf));
}
function oddsUpdated(lg) {
  const u = state[lg]?.odds?.updated;
  return u ? new Date(u).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" }) : "";
}
function nflOddsHTML() {
  const o = state.nfl.odds?.teams;
  if (!o) return "";
  const tbl = (c) => {
    const rows = c.divisions.flatMap((d) => d.teams).map((t) => ({ t, o: o[t.id] || {} }))
      .sort((a, b) => (b.o.playoffs || 0) - (a.o.playoffs || 0) || (b.o.title || 0) - (a.o.title || 0));
    return `<h3>${esc(c.name)}</h3><div class="scroll"><table class="odds-tbl"><thead><tr><th class="l">Time</th><th>Proj.</th><th>Playoffs</th><th>Divisão</th><th>Divisional</th><th>Final conf.</th><th>Super Bowl</th><th>Título</th></tr></thead><tbody>
      ${rows.map(({ t, o: x }) => `<tr><td class="l">${teamLink("nfl", t)}</td><td class="muted">${x.projW != null ? `${Math.round(x.projW)}-${Math.round(x.projW + x.projL) - Math.round(x.projW)}` : ""}</td>${["playoffs", "div", "divRound", "confGame", "final", "title"].map((k) => pctCell(x[k])).join("")}</tr>`).join("")}
      </tbody></table></div>`;
  };
  return `<details class="sec" open><summary><h2>Chances de playoff</h2></summary>
    <p class="muted small">ESPN FPI · atualizado em ${esc(oddsUpdated("nfl"))}</p>
    ${state.nfl.conferences.map(tbl).join("")}</details>`;
}
function cfbOddsHTML(seeds, games) {
  const o = state.cfb.odds?.teams;
  if (!o) return "";
  const list = Object.values(seeds).sort((a, b) => a.seed - b.seed);
  const out = (id) => games.some((g) => g.completed && g.teams.some((t) => t.id === id) && winnerId(g) && winnerId(g) !== id);
  const next = (id) => games.find((g) => !g.completed && g.teams.some((t) => t.id === id) && g.teams.every((t) => t.id && t.id !== "undefined"));
  const rows = list.map(({ team: t, seed }) => {
    const x = o[t.id] || {};
    const g = next(t.id);
    const opp = g?.teams.find((y) => y.id !== t.id);
    const fo = opp && o[opp.id]?.fpi;
    const p = g && x.fpi != null && fo != null ? winProb(x.fpi, fo) : null;
    const nextTxt = out(t.id) ? '<span class="muted">Eliminado</span>' : g ? `${pctTxt(p)} <span class="muted small">vs ${esc(opp.abbr || opp.name || "")}</span>` : '<span class="muted">—</span>';
    return `<tr class="${out(t.id) ? "out" : ""}"><td>${seed}</td><td class="l">${teamLink("cfb", t)}</td><td>${x.fpi != null ? x.fpi.toFixed(1).replace(".", ",") : ""}</td><td class="nowrap">${nextTxt}</td>${pctCell(out(t.id) ? 0 : x.final)}${pctCell(out(t.id) ? 0 : x.title)}</tr>`;
  });
  return `<details class="sec" open><summary><h2>Chances no playoff</h2></summary>
    <p class="muted small">ESPN FPI · atualizado em ${esc(oddsUpdated("cfb"))}</p>
    <div class="scroll"><table class="odds-tbl"><thead><tr><th>Seed</th><th class="l">Time</th><th>FPI</th><th>Próximo jogo</th><th>Chegar à final</th><th>Título</th></tr></thead><tbody>${rows.join("")}</tbody></table></div></details>`;
}
function teamOddsLine(lg, id) {
  const x = state[lg]?.odds?.teams?.[id];
  if (!x) return "";
  const f = [];
  if (x.playoffs != null && (lg === "nfl" || x.playoffs > 0)) f.push(`Playoffs <b>${x.playoffs >= 99.95 ? "garantido" : pctTxt(x.playoffs)}</b>`);
  if (lg === "nfl" && x.div > 0 && x.div < 99.95) f.push(`Divisão <b>${pctTxt(x.div)}</b>`);
  if (x.final > 0) f.push(`${lg === "nfl" ? "Super Bowl" : "Final"} <b>${pctTxt(x.final)}</b>`);
  if (x.title > 0) f.push(`Título <b>${pctTxt(x.title)}</b>`);
  if (!f.length) return "";
  return `<div class="odds-line"><a href="#/${lg}/playoffs">Chances (ESPN FPI)</a>: ${f.join(" · ")}</div>`;
}

// clique no card do jogo (fora do escudo/nome do time e de outros links) abre a página do jogo
app.addEventListener("click", (e) => {
  const card = e.target.closest(".match.clickable");
  if (!card || e.target.closest("a, button, input, select")) return;
  location.hash = card.dataset.href;
});

// ------------------------------------------------------------------ rotas
// ---------- Mapa das divisões ----------
// Posições já projetadas (Albers EUA, viewBox 975x610), geradas uma vez a partir das cidades dos times.
const MAP_COLORS = {
  nfl: { "AFC East": "#dc2626", "AFC North": "#ea580c", "AFC South": "#ca8a04", "AFC West": "#db2777", "NFC East": "#1d4ed8", "NFC North": "#0d9488", "NFC South": "#7c3aed", "NFC West": "#16a34a" },
  cfb: { american: "#0891b2", acc: "#1d4ed8", big12: "#dc2626", big10: "#f59e0b", usa: "#65a30d", ind: "#6b7280", midam: "#db2777", mwest: "#92400e", pac12: "#0f766e", sec: "#7c3aed", belte: "#ea580c", beltw: "#b45309" },
};
const MAP_SPARE = ["#0891b2", "#1d4ed8", "#dc2626", "#f59e0b", "#65a30d", "#db2777", "#92400e", "#0f766e", "#7c3aed", "#ea580c"];
async function loadMap() {
  if (!state.map) state.map = await load("map");
  return state.map;
}
function mapGroups(lg) {
  if (lg === "nfl") {
    return state.nfl.conferences.flatMap((c) => c.divisions.map((d) => ({ key: d.name, label: d.name, color: MAP_COLORS.nfl[d.name] || "#888", teams: d.teams })));
  }
  return state.cfb.conferences.map((c, i) => ({ key: c.name, label: confLabel(c), color: MAP_COLORS.cfb[String(c.abbr || "").toLowerCase()] || MAP_SPARE[i % MAP_SPARE.length], teams: c.teams }));
}
// afasta escudos que caem na mesma cidade (ex.: Giants e Jets) sem tirar ninguém muito do lugar
function spreadPoints(pts, minD) {
  const p = pts.map((q) => ({ ...q, x: q.x0, y: q.y0 }));
  for (let it = 0; it < 80; it++) {
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
      let dx = p[j].x - p[i].x, dy = p[j].y - p[i].y, d = Math.hypot(dx, dy);
      if (d >= minD) continue;
      if (d < 0.01) { dx = Math.cos(i + j); dy = Math.sin(i + j); d = 1; }
      const push = (minD - d) / 2;
      p[i].x -= (dx / d) * push; p[i].y -= (dy / d) * push;
      p[j].x += (dx / d) * push; p[j].y += (dy / d) * push;
    }
    p.forEach((q) => { q.x += (q.x0 - q.x) * 0.04; q.y += (q.y0 - q.y) * 0.04; });
  }
  return p;
}
// contorno convexo dos escudos de cada divisão: vira uma "faixa" arredondada pintada no mapa
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// NFL começa com as áreas pintadas; no college são muitas e se cruzam, então só a que estiver em destaque
const mapAreasOn = (lg) => state.mapAreas?.[lg] ?? lg === "nfl";
function areasSVG(groups, placed, lg) {
  const w = lg === "nfl" ? 44 : 30;
  // Havaí fica num quadro à parte do mapa: entra na lista, mas não estica a área
  const inset = (p) => p.x0 < 330 && p.y0 > 480;
  return groups.map((g, gi) => {
    const h = hull(placed.filter((p) => p.gi === gi && !inset(p)).map((p) => [p.x, p.y]));
    if (!h.length) return "";
    const d = h.length === 1 ? `M${h[0][0]} ${h[0][1]}h0.1` : `M${h.map((q) => q.map((v) => v.toFixed(1)).join(" ")).join("L")}Z`;
    const id = `mk-${lg}-${gi}`;
    return `<g class="area" data-g="${gi}" style="--c:${g.color}">
      <mask id="${id}" maskUnits="userSpaceOnUse"><path d="${d}" stroke-width="${w + 6}" fill="#fff" stroke="#fff"/><path d="${d}" stroke-width="${w}" fill="#000" stroke="#000"/></mask>
      <path class="fill" d="${d}" stroke-width="${w}"/><path class="edge" d="${d}" stroke-width="${w + 6}" mask="url(#${id})"/></g>`;
  }).join("");
}
async function renderMap(lg) {
  lg = lg === "cfb" ? "cfb" : "nfl";
  app.innerHTML = `<p class="muted">Carregando o mapa…</p>`;
  let m;
  try { m = await loadMap(); } catch (e) { app.innerHTML = `<p class="muted">Não consegui carregar o mapa.</p>`; return; }
  if (!location.hash.startsWith("#/mapa")) return;
  const groups = mapGroups(lg);
  const size = lg === "nfl" ? 30 : 19;
  const pts = [];
  groups.forEach((g, gi) => g.teams.forEach((t) => {
    const xy = m[lg][t.id];
    if (xy) pts.push({ t, gi, x0: xy[0], y0: xy[1] });
  }));
  const placed = spreadPoints(pts, size * 0.82);
  const teamsSVG = placed.map((p) => {
    const moved = Math.hypot(p.x - p.x0, p.y - p.y0) > 3;
    return `<g class="mt" data-g="${p.gi}" data-id="${esc(p.t.id)}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})" style="--c:${groups[p.gi].color}">
      ${moved ? `<line class="mt-lead" x1="0" y1="0" x2="${(p.x0 - p.x).toFixed(1)}" y2="${(p.y0 - p.y).toFixed(1)}"/>` : ""}
      <g class="mt-in"><circle class="mt-ring" r="${size / 2 + 2}"/><image href="${esc(p.t.logo || "")}" x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}"/></g></g>`;
  }).join("");
  const hidden = (state.mapHidden ||= { nfl: [], cfb: [] })[lg];
  const list = groups.map((g, gi) => `<li class="${hidden.includes(g.key) ? "off" : ""}" data-g="${gi}"><input type="checkbox" class="map-vis" data-g="${gi}" aria-label="Mostrar ${esc(g.label)} no mapa" ${hidden.includes(g.key) ? "" : "checked"}><button class="map-grp" data-g="${gi}" style="--c:${g.color}"><span class="sw"></span><span class="nm">${esc(g.label)}</span><span class="ct">${g.teams.length}</span></button>
    <div class="map-teams" data-g="${gi}">${g.teams.map((t) => `<a href="#/time/${lg}/${esc(t.id)}" data-id="${esc(t.id)}"><img src="${esc(t.logo || "")}" alt="" loading="lazy">${esc(t.short || t.name)}<span class="muted">${esc(t.record || "")}</span></a>`).join("")}</div></li>`).join("");
  app.innerHTML = `
    <h2>Mapa das ${lg === "nfl" ? "divisões da NFL" : "conferências do college"}</h2>
    <div class="seg"><a class="${lg === "nfl" ? "on" : ""}" href="#/mapa/nfl">NFL</a><a class="${lg === "cfb" ? "on" : ""}" href="#/mapa/cfb">College</a></div>
    <label class="map-toggle"><input type="checkbox" id="map-areas-on" ${mapAreasOn(lg) ? "checked" : ""}> Pintar a área de todas as ${lg === "nfl" ? "divisões" : "conferências"}</label>
    <div class="map-wrap">
      <div class="map-box" id="map-box">
        <svg viewBox="0 0 ${m.w} ${m.h}" class="usmap ${lg} ${mapAreasOn(lg) ? "" : "no-areas"}" id="usmap" role="img" aria-label="Mapa dos Estados Unidos com os times">
          <path class="nation" d="${m.nation}"/><path class="states" d="${m.states}"/>
          <g id="map-areas">${areasSVG(groups, placed, lg)}</g>
          <g id="map-teams">${teamsSVG}</g>
        </svg>
        <div class="map-tip" id="map-tip" hidden></div>
      </div>
      <div><div class="map-all"><button class="linkbtn" id="map-all-on">Mostrar todas</button> · <button class="linkbtn" id="map-all-off">Esconder todas</button></div>
      <ul class="map-list" id="map-list">${list}</ul></div>
    </div>`;
  bindMap(lg, groups);
}
function bindMap(lg, groups) {
  const svg = document.getElementById("usmap"), box = document.getElementById("map-box"), tip = document.getElementById("map-tip");
  const layer = document.getElementById("map-teams"), listEl = document.getElementById("map-list");
  if (!svg) return;
  let pinned = null, current = null;
  const hidden = state.mapHidden[lg];
  const applyHidden = () => {
    groups.forEach((g, gi) => {
      const off = hidden.includes(g.key);
      svg.querySelectorAll(`.mt[data-g="${gi}"], .area[data-g="${gi}"]`).forEach((el) => el.classList.toggle("off", off));
      listEl.querySelector(`li[data-g="${gi}"]`)?.classList.toggle("off", off);
    });
  };
  applyHidden();
  const setAll = (on) => {
    hidden.length = 0;
    if (!on) groups.forEach((g) => hidden.push(g.key));
    listEl.querySelectorAll(".map-vis").forEach((cb) => (cb.checked = on));
    applyHidden();
  };
  document.getElementById("map-all-on")?.addEventListener("click", () => setAll(true));
  document.getElementById("map-all-off")?.addEventListener("click", () => setAll(false));
  listEl.querySelectorAll(".map-vis").forEach((cb) => cb.addEventListener("change", () => {
    const key = groups[+cb.dataset.g].key, i = hidden.indexOf(key);
    if (cb.checked && i >= 0) hidden.splice(i, 1);
    if (!cb.checked && i < 0) hidden.push(key);
    applyHidden();
  }));
  document.getElementById("map-areas-on")?.addEventListener("change", (e) => {
    state.mapAreas = { ...(state.mapAreas || {}), [lg]: e.target.checked };
    svg.classList.toggle("no-areas", !e.target.checked);
  });
  const setActive = (gi) => {
    const on = gi != null && gi !== "";
    if (String(gi) === String(current)) return;
    current = gi;
    svg.classList.toggle("has-active", on);
    svg.querySelectorAll(".area").forEach((a) => a.classList.toggle("on", on && a.dataset.g === String(gi)));
    svg.querySelectorAll(".mt").forEach((el) => {
      const hit = on && el.dataset.g === String(gi);
      el.classList.toggle("on", hit);
      if (hit) layer.appendChild(el); // os da divisão ficam por cima dos outros
    });
    listEl.querySelectorAll(".map-grp").forEach((b) => b.classList.toggle("on", on && b.dataset.g === String(gi)));
    listEl.querySelectorAll(".map-teams").forEach((d) => d.classList.toggle("open", pinned != null && d.dataset.g === String(pinned)));
  };
  const pin = (gi) => { pinned = gi; current = undefined; setActive(pinned); };
  listEl.querySelectorAll(".map-grp").forEach((b) => {
    b.addEventListener("mouseenter", () => setActive(b.dataset.g));
    b.addEventListener("mouseleave", () => setActive(pinned));
    b.addEventListener("click", () => pin(pinned === b.dataset.g ? null : b.dataset.g));
  });
  const teamById = {};
  groups.forEach((g) => g.teams.forEach((t) => (teamById[t.id] = t)));
  const showTip = (el) => {
    const t = teamById[el.dataset.id]; if (!t) return;
    const g = groups[+el.dataset.g];
    tip.innerHTML = `<b>${esc(t.name)}</b><span>${esc(g.label)}${t.record ? ` · ${esc(t.record)}` : ""}</span>`;
    tip.style.setProperty("--c", g.color);
    tip.hidden = false;
    const r = el.querySelector(".mt-in").getBoundingClientRect(), b = box.getBoundingClientRect();
    const right = r.right - b.left + 6, left = r.left - b.left - 6;
    const flip = right + tip.offsetWidth > b.width;
    tip.style.left = `${flip ? left - tip.offsetWidth : right}px`;
    tip.style.top = `${r.top - b.top + r.height / 2 - tip.offsetHeight / 2}px`;
  };
  svg.querySelectorAll(".mt").forEach((el) => {
    el.addEventListener("mouseenter", () => {
      setActive(el.dataset.g);
      if (layer.lastElementChild !== el) layer.appendChild(el);
      el.classList.add("hover");
      listEl.querySelectorAll(".map-grp").forEach((b) => b.classList.toggle("hint", b.dataset.g === el.dataset.g));
      requestAnimationFrame(() => showTip(el));
    });
    el.addEventListener("mouseleave", () => {
      el.classList.remove("hover");
      tip.hidden = true;
      setActive(pinned);
      listEl.querySelectorAll(".map-grp.hint").forEach((b) => b.classList.remove("hint"));
    });
    el.addEventListener("click", () => { location.hash = `#/time/${lg}/${el.dataset.id}`; });
  });
  // passar o mouse no nome do time na lista também acende o escudo no mapa
  listEl.querySelectorAll(".map-teams a").forEach((a) => {
    const el = () => svg.querySelector(`.mt[data-id="${CSS.escape(a.dataset.id)}"]`);
    a.addEventListener("mouseenter", () => el()?.dispatchEvent(new Event("mouseenter")));
    a.addEventListener("mouseleave", () => el()?.dispatchEvent(new Event("mouseleave")));
  });
}

function route(keepScroll = false, force = false) {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [a = "jogos", b, c] = parts;
  let tab = a;
  const portal = a === "transferencias" && b === "cfb";
  if (a === "nfl" && b === "playoffs") tab = "nfl-playoffs";
  if (a === "cfb" && b === "playoffs") tab = "cfb-playoffs";
  if (a === "time" || a === "jogador") tab = b === "cfb" ? "cfb" : "nfl";
  if (a === "bowl") tab = "cfb";
  if (a === "draft") tab = "nfl";
  if (a === "jogo" || a === "simular") tab = "jogos";
  if (a === "comparar" || a === "temporadas" || a === "recordes") tab = "estatisticas";
  document.querySelectorAll(".tabs a").forEach((x) => x.classList.toggle("active", x.dataset.tab === tab));
  // barra de baixo (celular)
  const btab = portal ? "cfb" : { nfl: "nfl", "nfl-playoffs": "nfl", transferencias: "nfl", cfb: "cfb", "cfb-playoffs": "cfb", jogos: "jogos", estatisticas: "estatisticas" }[tab] || "";
  document.querySelectorAll(".bottom-bar [data-b]").forEach((x) => x.classList.toggle("active", x.dataset.b === btab));
  // bolinha vermelha na aba Jogos quando tem jogo acontecendo
  const nLive = [...(state.nfl?.games || []), ...recentCfb()].filter((g) => g.state === "in").length;
  const jt = document.querySelector('.tabs a[data-tab="jogos"]');
  if (jt) jt.innerHTML = nLive ? `Jogos <span class="tab-live">${nLive} ao vivo</span>` : "Jogos";
  if (!keepScroll) { window.scrollTo(0, 0); delete app.dataset.view; }
  // não redesenha a página do time nem o seletor de favoritos no meio de uma atualização automática
  // atualização automática: só a lista de jogos é redesenhada (e só o que mudou). A página do jogo tem o próprio relógio;
  // as outras páginas ficam paradas para não fechar o que você abriu nem piscar.
  if (keepScroll && a === "time") drawTeamSchedule(); // placar ao vivo no calendário do time
  if (keepScroll && !force && !(a === "jogos" || !parts.length)) return;
  if (keepScroll && (["time", "jogador", "bowl", "jogo", "simular", "mapa"].includes(a) || (a === "favoritos" && state.editFavs))) return;
  try {
    if (a === "time") renderTeam(b, c);
    else if (a === "jogador") renderPlayer(b, c);
    else if (a === "bowl") renderGame("cfb", b);
    else if (a === "jogo") renderGame(b === "cfb" ? "cfb" : "nfl", c);
    else if (a === "simular") renderSim(b, c);
    else if (a === "tecnicos") renderCoaches();
    else if (a === "transferencias") { if (b === "cfb") renderPortal(c); else renderTransactions(b); }
    else if (a === "draft") renderDraft(b, c);
    else if (a === "regras") renderRules(b);
    else if (a === "report") renderReport(b);
    else if (a === "comparar") renderCompare(b, c, parts[3], parts[4]);
    else if (a === "temporadas") renderSeasons(b, c);
    else if (a === "recordes") renderRecords(b);
    else if (a === "mapa") renderMap(b);
    else if (a === "favoritos") renderFavorites();
    else if (a === "preferencias") renderPrefs();
    else if (a === "entrar") renderLogin(b);
    else if (a === "estatisticas") {
      if (b === "nfl" || b === "cfb") state.statsLg = b;
      if (c === "times") renderTeamRank(state.statsLg);
      else if (c === "power") renderPower(state.statsLg);
      else {
        state.statsJump = c || null;
        renderStats();
      }
    }
    else if (tab === "nfl-playoffs") renderNFLPlayoffs();
    else if (tab === "cfb-playoffs") renderCFBPlayoffs();
    else if (a === "cfb") renderCFB(b);
    else if (a === "nfl") renderNFL();
    else renderGames();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<p class="muted">Algo deu errado ao montar esta página.</p>`;
  }
}

// botão Buscar da barra de baixo: sobe para o topo e abre a busca
document.getElementById("search-btn")?.addEventListener("click", (e) => {
  e.stopPropagation();
  window.scrollTo({ top: 0 });
  const s = document.getElementById("search");
  s.focus();
  s.select();
});

// app instalável no celular (PWA)
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

(async function init() {
  try {
    [state.nfl, state.cfb] = await Promise.all([load("nfl"), load("cfb")]);
    normalize();
  } catch (e) {
    app.innerHTML = `<p class="muted">${esc(e.message)}</p>`;
    return;
  }
  checkVersion();
  setInterval(checkVersion, 10 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });
  showUpdated();
  document.getElementById("refresh").addEventListener("click", onRefreshClick);
  window.addEventListener("hashchange", () => { state.editFavs = false; state.gamesScrolled = false; route(); });
  openHome();
  route();
  finishRefresh(refreshLive().then(() => { showUpdated(); route(true); updateLiveStats(); return true; }).catch(() => false));
  // com jogo ao vivo: placar a cada 1 minuto; sem jogo: a cada 10 minutos
  let last = Date.now();
  setInterval(async () => {
    if (document.hidden) return;
    const wait = hasLiveGames() ? 60e3 : 600e3;
    if (Date.now() - last < wait) return;
    last = Date.now();
    try { await refreshLive(); showUpdated(); route(true); updateLiveStats(); } catch (e) { /* mantém os dados atuais */ }
  }, 15e3);
})();

// ------------------------------------------------------------------ Cabeçalho de tabela fixo ao descer a tela
// position: sticky não funciona dentro de .scroll (ela rola para o lado), então uma cópia do cabeçalho
// fica fixa no topo enquanto a tabela estiver passando por baixo dele.
(function fixedTableHead() {
  const bar = document.createElement("div");
  bar.className = "fix-head";
  bar.hidden = true;
  bar.setAttribute("aria-hidden", "true"); // o cabeçalho de verdade continua na página
  document.body.appendChild(bar);
  const masthead = document.querySelector(".masthead");
  const safe = document.createElement("div"); // altura da barra do relógio no iPhone
  safe.className = "fix-head-safe";
  document.body.appendChild(safe);
  let cur = null, copy = null, stale = true, queued = false;

  const build = (table) => {
    copy = table.cloneNode(false);
    copy.removeAttribute("id");
    copy.appendChild(table.tHead.cloneNode(true));
    copy.style.width = `${table.getBoundingClientRect().width}px`;
    const to = copy.querySelectorAll("th, td");
    table.tHead.querySelectorAll("th, td").forEach((c, i) => {
      const w = `${c.getBoundingClientRect().width}px`;
      Object.assign(to[i].style, { width: w, minWidth: w, maxWidth: w });
    });
    bar.replaceChildren(copy);
  };
  const update = () => {
    queued = false;
    const gtabs = app.querySelector(".gtabs"); // página do jogo: abaixo do placar e das abas fixas
    const pinned = !!gtabs || getComputedStyle(masthead).position === "sticky";
    const top = gtabs ? gtabs.getBoundingClientRect().bottom : pinned ? masthead.getBoundingClientRect().bottom : safe.offsetHeight;
    const table = [...app.querySelectorAll("table")].find((t) => {
      if (!t.tHead || !t.offsetWidth) return false;
      const h = t.tHead.getBoundingClientRect();
      return h.top < top && t.getBoundingClientRect().bottom > top + h.height;
    });
    if (!table) { bar.hidden = true; cur = null; return; }
    if (table !== cur || stale) {
      if (cur !== table) { sizes.disconnect(); sizes.observe(table); }
      build(table);
      cur = table;
      stale = false;
    }
    const box = (table.closest(".scroll") || table).getBoundingClientRect();
    bar.hidden = false;
    bar.style.paddingTop = pinned ? "0" : `${top}px`;
    bar.style.top = pinned ? `${top}px` : "0";
    bar.style.left = `${box.left}px`;
    bar.style.width = `${box.width}px`;
    copy.style.transform = `translateX(${table.getBoundingClientRect().left - box.left}px)`;
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  const redo = () => { stale = true; queue(); };
  const sizes = new ResizeObserver(redo);
  // capture: pega também a rolagem para o lado, dentro de .scroll
  window.addEventListener("scroll", queue, { passive: true, capture: true });
  window.addEventListener("resize", redo);
  new MutationObserver(redo).observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "class"] });
  // ordenar tocando na cópia
  bar.addEventListener("click", (e) => {
    const th = e.target.closest("th");
    if (th && cur) cur.tHead.querySelectorAll("th")[[...bar.querySelectorAll("th")].indexOf(th)]?.click();
  });
})();
