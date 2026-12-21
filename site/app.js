/* NFL & College Tracker: site estático que lê data/nfl.json e data/cfb.json. */
"use strict";

const state = { nfl: null, cfb: null, nflView: "div", cfbConf: null, cfbRank: "cfp" };
const app = document.getElementById("app");

// ------------------------------------------------------------------ utilidades
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (typeof u === "string" && u.startsWith("https://") ? esc(u) : "");
const img = (src, alt = "", cls = "") => (safeUrl(src) ? `<img src="${safeUrl(src)}" alt="${esc(alt)}" class="${cls}" loading="lazy">` : "");
const teamLink = (lg, t, extra = "") =>
  `<a class="team" href="#/time/${lg}/${esc(t.id)}">${img(t.logo)}<span>${esc(t.short || t.name)}</span>${extra}</a>`;
const diffCls = (d) => (String(d).startsWith("+") ? "pos" : String(d).startsWith("-") ? "neg" : "");
const fmtDate = (iso) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

async function load(name) {
  const r = await fetch(`data/${name}.json`, { cache: "no-cache" });
  if (!r.ok) throw new Error(`Não consegui carregar ${name}.json`);
  return r.json();
}

function allTeams(lg) {
  const d = state[lg];
  if (!d) return [];
  if (lg === "nfl") return d.conferences.flatMap((c) => c.divisions.flatMap((dv) => dv.teams.map((t) => ({ ...t, conference: c.abbr, division: dv.name }))));
  return d.conferences.flatMap((c) => c.teams.map((t) => ({ ...t, conference: c.name })));
}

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

// ------------------------------------------------------------------ NFL: classificação
function standingsTable(lg, teams, { showSeed = false, conf = false } = {}) {
  const rows = teams
    .map((t) => {
      const clinch = t.clincher ? `<span class="badge ${esc(t.clincher)}">${esc(t.clincher)}</span>` : "";
      return `<tr>
        <td>${showSeed && t.seed && +t.seed <= 7 ? `<span class="seed">${esc(t.seed)}</span>` : showSeed ? '<span class="seed"></span>' : ""}${teamLink(lg, t, clinch)}</td>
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
  app.innerHTML = `<h1>NFL ${esc(d.season)}</h1><p class="muted">Classificação da temporada regular.</p>${seg}${body}
    <p class="legend">z: garantiu o 1º lugar da conferência e a folga · y: garantiu a divisão · x: garantiu vaga nos playoffs · e: eliminado · Div.: campanha contra a divisão · PF/PC: pontos feitos e contra.</p>`;
  app.querySelectorAll(".seg button").forEach((b) =>
    b.addEventListener("click", () => {
      state.nflView = b.dataset.v;
      renderNFL();
    })
  );
}

// ------------------------------------------------------------------ chaveamento genérico
function slotHTML(lg, team, seed, game, fallback) {
  if (!team) return `<div class="slot tbd"><span class="seed">${seed ?? ""}</span>${esc(fallback || "A definir")}</div>`;
  let cls = "";
  let score = "";
  if (game) {
    const gt = game.teams.find((t) => t.id === team.id);
    if (gt && (game.completed || (gt.score && gt.score !== "0"))) score = gt.score;
    if (game.completed) cls = gt && gt.winner ? "win" : "lose";
  }
  return `<div class="slot ${cls}"><span class="seed">${seed ?? ""}</span>${img(team.logo)}<a href="#/time/${lg}/${esc(team.id)}">${esc(team.short || team.abbr || team.name)}</a><span class="score">${esc(score)}</span></div>`;
}

function matchHTML(lg, a, b, games, note) {
  const g = a?.team && b?.team ? findGame(games, a.team.id, b.team.id) : null;
  const status = g ? (g.completed ? "Final" : fmtDate(g.date)) : "";
  const label = note || (g && g.note) || "";
  return `<div class="match">${label ? `<div class="note">${esc(label)}</div>` : ""}
    ${slotHTML(lg, a?.team, a?.seed, g, a?.fallback)}
    ${slotHTML(lg, b?.team, b?.seed, g, b?.fallback)}
    ${status ? `<div class="status">${esc(status)}</div>` : ""}</div>`;
}

// Retorna o lado vencedor de um confronto (ou null se não decidido)
function advance(a, b, games) {
  if (!a?.team || !b?.team) return null;
  const w = winnerId(findGame(games, a.team.id, b.team.id));
  if (!w) return null;
  return a.team.id === w ? a : b;
}

// ------------------------------------------------------------------ NFL playoffs
function renderNFLPlayoffs() {
  const d = state.nfl;
  const games = d.playoffGames || [];
  const started = games.some((g) => g.completed);
  const confs = d.conferences.map((c) => {
    const s = {};
    c.seeds.forEach((t) => (s[+t.seed] = { team: t, seed: +t.seed }));
    // Wild Card
    const wc = [[2, 7], [3, 6], [4, 5]].map(([x, y]) => [s[x], s[y]]);
    const wcWinners = wc.map(([x, y]) => advance(x, y, games));
    // Divisional: 1 x pior seed restante; os outros dois se enfrentam
    let div = [[s[1], { fallback: "Pior seed restante" }], [{ fallback: "Vencedor WC" }, { fallback: "Vencedor WC" }]];
    if (wcWinners.every(Boolean)) {
      const r = [...wcWinners].sort((p, q) => p.seed - q.seed);
      div = [[s[1], r[2]], [r[0], r[1]]];
    }
    const divWinners = div.map(([x, y]) => advance(x, y, games));
    const confGame = [divWinners[0] || { fallback: "Vencedor" }, divWinners[1] || { fallback: "Vencedor" }];
    if (confGame[0].seed && confGame[1].seed && confGame[0].seed > confGame[1].seed) confGame.reverse();
    const champ = advance(confGame[0], confGame[1], games);
    return { c, s, wc, div, confGame, champ };
  });

  const col = (title, matches) => `<div class="round"><h3>${title}</h3>${matches.join("")}</div>`;
  const confBracket = (x) => `
    <h2>${esc(x.c.name)}</h2>
    <div class="bracket">
      ${col("Wild Card", [
        `<div class="match"><div class="note">Folga na 1ª rodada</div>${slotHTML("nfl", x.s[1]?.team, 1, null)}</div>`,
        ...x.wc.map(([a, b]) => matchHTML("nfl", a, b, games)),
      ])}
      ${col("Divisional", x.div.map(([a, b]) => matchHTML("nfl", a, b, games)))}
      ${col("Final de conferência", [matchHTML("nfl", x.confGame[0], x.confGame[1], games)])}
    </div>`;

  const sb = matchHTML("nfl", confs[0].champ || { fallback: `Campeão ${confs[0].c.abbr}` }, confs[1].champ || { fallback: `Campeão ${confs[1].c.abbr}` }, games, "Super Bowl");
  app.innerHTML = `<h1>Playoffs da NFL ${esc(d.season)}</h1>
    <p class="muted">${started ? "Chaveamento com os resultados dos jogos." : "Projeção: se a temporada acabasse hoje, este seria o chaveamento pelos seeds atuais."}</p>
    ${confs.map(confBracket).join("")}
    <h2>Super Bowl</h2><div style="max-width:320px">${sb}</div>
    <p class="legend">Na NFL o chaveamento é refeito a cada rodada: o seed 1 enfrenta sempre o pior seed que sobrar.</p>`;
}

// ------------------------------------------------------------------ College: rankings + conferências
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

function renderCFB() {
  const d = state.cfb;
  if (!state.cfbConf) {
    const preferred = d.conferences.find((c) => /SEC|Southeastern/.test(c.name));
    state.cfbConf = (preferred || d.conferences[0]).name;
  }
  const conf = d.conferences.find((c) => c.name === state.cfbConf) || d.conferences[0];
  const rk = d.rankings[state.cfbRank] || d.rankings.cfp || d.rankings.ap;
  const ranks = {};
  (d.rankings.cfp || d.rankings.ap || { teams: [] }).teams.forEach((t) => (ranks[t.id] = t.rank));
  const confTeams = conf.teams.map((t) => ({ ...t, short: ranks[t.id] ? `${ranks[t.id]} ${t.short}` : t.short }));

  app.innerHTML = `<h1>College Football ${esc(d.season)}</h1>
    <div class="grid two" style="grid-template-columns: minmax(280px, 1fr) minmax(320px, 2fr)">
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
        <label class="muted small">Conferência </label>
        <select id="conf-sel">${d.conferences.map((c) => `<option ${c.name === conf.name ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
        <div style="margin-top:10px">${standingsTable("cfb", confTeams, { conf: true })}</div>
        <p class="legend">Conf.: campanha dentro da conferência. O número antes do nome é a posição no ranking do CFP.</p>
      </div>
    </div>`;
  app.querySelectorAll(".seg button").forEach((b) =>
    b.addEventListener("click", () => {
      state.cfbRank = b.dataset.r;
      renderCFB();
    })
  );
  document.getElementById("conf-sel").addEventListener("change", (e) => {
    state.cfbConf = e.target.value;
    renderCFB();
  });
}

// ------------------------------------------------------------------ College Football Playoff (12 times)
function renderCFBPlayoffs() {
  const d = state.cfb;
  const games = d.cfpGames || [];
  const seeds = {};
  (d.rankings.tournament?.teams || []).forEach((t) => (seeds[t.rank] = { team: t, seed: t.rank }));
  if (!Object.keys(seeds).length) {
    app.innerHTML = `<h1>College Football Playoff</h1><p class="muted">Os seeds do playoff ainda não foram definidos.</p>`;
    return;
  }
  const first = [[5, 12], [6, 11], [7, 10], [8, 9]].map(([x, y]) => [seeds[x], seeds[y]]);
  const w = first.map(([a, b]) => advance(a, b, games) || { fallback: `Venc. ${a.seed}x${b.seed}` });
  // QF: 1 x (8/9), 2 x (7/10), 3 x (6/11), 4 x (5/12)
  const qf = [[seeds[1], w[3]], [seeds[4], w[0]], [seeds[2], w[2]], [seeds[3], w[1]]];
  const qfw = qf.map(([a, b], i) => advance(a, b, games) || { fallback: `Venc. QF ${i + 1}` });
  const sf = [[qfw[0], qfw[1]], [qfw[2], qfw[3]]];
  const sfw = sf.map(([a, b]) => advance(a, b, games) || { fallback: "Vencedor semifinal" });
  const sfNotes = games.filter((g) => /Semifinal/.test(g.note || "")).map((g) => g.note);
  const finalNote = (games.find((g) => /Championship/.test(g.note || "")) || {}).note || "Final nacional";
  const short = (n) => (n || "").replace("College Football Playoff ", "").replace("First Round Game", "Primeira rodada").replace("Quarterfinal at the ", "Quartas · ").replace("Semifinal at the ", "Semi · ").replace(/ Presented by .*/, "");

  const col = (title, html) => `<div class="round"><h3>${title}</h3>${html}</div>`;
  app.innerHTML = `<h1>College Football Playoff ${esc(d.season)}</h1>
    <p class="muted">12 times. Os seeds 1 a 4 folgam na primeira rodada e entram nas quartas.</p>
    <div class="bracket" style="grid-auto-columns: minmax(220px, 1fr)">
      ${col("Primeira rodada", first.map(([a, b]) => matchHTML("cfb", a, b, games, short(findGame(games, a.team.id, b.team.id)?.note) || "Primeira rodada")).join(""))}
      ${col("Quartas de final", qf.map(([a, b]) => {
        const g = a?.team && b?.team ? findGame(games, a.team.id, b.team.id) : null;
        return matchHTML("cfb", a, b, games, short(g?.note) || "Quartas");
      }).join(""))}
      ${col("Semifinais", sf.map(([a, b], i) => matchHTML("cfb", a, b, games, short(sfNotes[i]) || "Semifinal")).join(""))}
      ${col("Final", matchHTML("cfb", sfw[0], sfw[1], games, short(finalNote).replace("National Championship", "Final nacional")))}
    </div>`;
}

// ------------------------------------------------------------------ Página do time
const catLabel = { Sacks: "sacks", Tackles: "tackles", "Interceptações": "interceptações" };

function playerCard(p, star = false) {
  if (!p) return "";
  const head = safeUrl(p.headshot) ? `<img src="${safeUrl(p.headshot)}" alt="" loading="lazy">` : `<img alt="">`;
  return `<div class="card ${star ? "star" : ""}"><div class="player">${head}<div>
    <div class="cat">${star ? "★ Destaque da defesa · " : ""}${esc(p.category)}</div>
    <div class="name">${esc(p.name)} <span class="muted small">${esc(p.pos || "")}${p.jersey ? " #" + esc(p.jersey) : ""}</span></div>
    <div class="line">${esc(p.line)}${catLabel[p.category] && /^[\d.]+$/.test(p.line) ? " " + catLabel[p.category] : ""}</div></div></div></div>`;
}


function renderTeam(lg, id) {
  const d = state[lg];
  const t = allTeams(lg).find((x) => x.id === id);
  if (!t) {
    app.innerHTML = `<p class="muted">Time não encontrado.</p>`;
    return;
  }
  const L = (d.leaders || {})[id] || {};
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

  const others = (L.defense || []).filter((p) => !L.standout || p.id !== L.standout.id || p.category !== L.standout.category);
  app.innerHTML = `
    <div class="team-head" style="--team:${t.color ? "#" + esc(t.color) : "#1c2230"}">
      ${img(t.logo)}
      <div><h1>${esc(t.name)}</h1>
        <div class="muted">${esc(lg === "nfl" ? t.division : t.conference)}</div>
        <div class="facts">${facts.filter(([, v]) => v).map(([k, v]) => `<div class="fact"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join("")}</div>
      </div>
    </div>
    <h2>Principais jogadores do ataque</h2>
    <div class="grid three">${(L.offense || []).map((p) => playerCard(p)).join("") || '<p class="muted">Sem dados de jogadores.</p>'}</div>
    <h2>Defesa</h2>
    <div class="grid three">${playerCard(L.standout, true)}${others.map((p) => playerCard(p)).join("")}</div>
    <p class="legend">Os jogadores são os líderes do time em cada estatística na temporada regular. O destaque da defesa é quem está mais acima da média da liga em ${Object.values(catLabel).join(", ")}.</p>`;
}

// ------------------------------------------------------------------ Jogos (placar)
function gameCard(lg, g) {
  const away = g.teams.find((t) => t.homeAway === "away") || g.teams[1];
  const home = g.teams.find((t) => t.homeAway === "home") || g.teams[0];
  const showScore = g.state !== "pre";
  const row = (t) => {
    const cls = g.completed ? (t.winner ? "win" : "lose") : "";
    const link = t.id && t.id !== "undefined" ? `<a href="#/time/${lg}/${esc(t.id)}">${esc(t.name || t.abbr)}</a>` : esc(t.name || "A definir");
    return `<div class="slot ${cls}">${img(t.logo)}${link}<span class="score">${showScore ? esc(t.score) : ""}</span></div>`;
  };
  const live = g.state === "in" ? '<span class="live">AO VIVO</span> ' : "";
  const when = g.state === "pre" ? fmtDate(g.date) : g.status;
  return `<div class="match">${g.note ? `<div class="note">${esc(g.note)}</div>` : ""}${row(away)}${row(home)}
    <div class="status">${live}${esc(when)}${g.broadcast ? " · " + esc(g.broadcast) : ""}</div></div>`;
}

function gamesByDay(lg, games) {
  const order = { in: 0, pre: 1, post: 2 };
  const days = {};
  [...games].sort((a, b) => new Date(a.date) - new Date(b.date)).forEach((g) => {
    const k = new Date(g.date).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit" });
    (days[k] = days[k] || []).push(g);
  });
  return Object.entries(days)
    .map(([d, gs]) => `<h3 style="margin-top:16px">${esc(d)}</h3><div class="grid three">${gs.sort((a, b) => order[a.state] - order[b.state]).map((g) => gameCard(lg, g)).join("")}</div>`)
    .join("");
}

function renderGames() {
  const now = Date.now();
  const nflGames = state.nfl.games || [];
  const cfbGames = (state.cfb.games || []).filter((g) => {
    const t = new Date(g.date).getTime();
    return g.state === "in" || (t > now - 3 * 864e5 && t < now + 10 * 864e5);
  });
  const liveCount = [...nflGames, ...cfbGames].filter((g) => g.state === "in").length;
  app.innerHTML = `<h1>Jogos</h1>
    <p class="muted">${liveCount ? `${liveCount} jogo(s) ao vivo agora. ` : ""}Durante os jogos o placar é atualizado a cada 30 minutos mais ou menos. Horários de Brasília.</p>
    <h2>NFL${state.nfl.week ? ` · semana ${esc(state.nfl.week)}` : ""}</h2>
    ${nflGames.length ? gamesByDay("nfl", nflGames) : '<p class="muted">Sem jogos nesta semana.</p>'}
    <h2>College</h2>
    ${cfbGames.length ? gamesByDay("cfb", cfbGames) : '<p class="muted">Sem jogos nos próximos dias.</p>'}`;
}

// ------------------------------------------------------------------ busca
const search = document.getElementById("search");
const results = document.getElementById("search-results");
search.addEventListener("input", () => {
  const q = search.value.trim().toLowerCase();
  if (q.length < 2) {
    results.hidden = true;
    return;
  }
  const hits = [
    ...allTeams("nfl").map((t) => ({ ...t, lg: "nfl" })),
    ...allTeams("cfb").map((t) => ({ ...t, lg: "cfb" })),
  ].filter((t) => `${t.name} ${t.abbr}`.toLowerCase().includes(q)).slice(0, 12);
  results.innerHTML = hits.map((t) => `<a href="#/time/${t.lg}/${esc(t.id)}">${img(t.logo, "", "")}<span>${esc(t.name)}</span><span class="muted small" style="margin-left:auto">${t.lg === "nfl" ? "NFL" : "College"}</span></a>`).join("") || '<p class="muted" style="padding:10px">Nada encontrado.</p>';
  results.querySelectorAll("img").forEach((i) => (i.style.width = i.style.height = "20px"));
  results.hidden = false;
});
results.addEventListener("click", () => {
  results.hidden = true;
  search.value = "";
});
document.addEventListener("click", (e) => {
  if (!results.contains(e.target) && e.target !== search) results.hidden = true;
});

// ------------------------------------------------------------------ rotas
function route(keepScroll = false) {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [a = "jogos", b, c] = parts;
  let tab = a;
  if (a === "nfl" && b === "playoffs") tab = "nfl-playoffs";
  if (a === "cfb" && b === "playoffs") tab = "cfb-playoffs";
  if (a === "time") tab = b === "cfb" ? "cfb" : "nfl";
  if (a === "jogos") tab = "jogos";
  document.querySelectorAll(".tabs a").forEach((x) => x.classList.toggle("active", x.dataset.tab === tab));
  if (!keepScroll) window.scrollTo(0, 0);
  try {
    if (a === "time") renderTeam(b, c);
    else if (a === "jogos") renderGames();
    else if (tab === "nfl-playoffs") renderNFLPlayoffs();
    else if (tab === "cfb-playoffs") renderCFBPlayoffs();
    else if (a === "cfb") renderCFB();
    else renderNFL();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<p class="muted">Algo deu errado ao montar esta página.</p>`;
  }
}

(async function init() {
  try {
    [state.nfl, state.cfb] = await Promise.all([load("nfl"), load("cfb")]);
  } catch (e) {
    app.innerHTML = `<p class="muted">${esc(e.message)}</p>`;
    return;
  }
  const up = state.nfl.updated || state.cfb.updated;
  if (up) document.getElementById("updated").textContent = `Atualizado em ${new Date(up).toLocaleString("pt-BR")}`;
  window.addEventListener("hashchange", () => route());
  route();
  // Recarrega os dados a cada 5 minutos enquanto a página estiver aberta
  setInterval(async () => {
    if (document.hidden) return;
    try {
      [state.nfl, state.cfb] = await Promise.all([load("nfl"), load("cfb")]);
      const u = state.nfl.updated || state.cfb.updated;
      if (u) document.getElementById("updated").textContent = `Atualizado em ${new Date(u).toLocaleString("pt-BR")}`;
      route(true);
    } catch (e) {
      /* mantém os dados atuais */
    }
  }, 5 * 60 * 1000);
})();
