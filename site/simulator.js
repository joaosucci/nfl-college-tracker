/* Playoffs da NFL: simulador (#/nfl/simulador) e "Para quem torcer" (#/nfl/torcer).
   As contas de classificação e desempate estão em seeding.js; a chave, em bracket.js. */
"use strict";

const nflPlayoffsStarted = () => (state.nfl.playoffGames || []).some((g) => g.teams.every(isKnown));
const nflPostTabs = (on) => subTabs(on, [["playoffs", "Playoffs", "#/nfl/playoffs"], ["simulador", "Simulador", "#/nfl/simulador"], ["palpites", "Palpites", "#/nfl/palpites"],
  ...(nflPlayoffsStarted() ? [] : [["torcer", "Para quem torcer", "#/nfl/torcer"]])]);

// ------------------------------------------------------------------ dados
// Times, jogos da temporada regular que faltam e a calculadora de seeds, a partir do placar mais novo
function nflRace() {
  const teams = state.nfl.conferences.flatMap((c) => c.divisions.flatMap((d) => d.teams.map((t) => ({ id: t.id, conf: c.abbr, div: d.name, team: t }))));
  const regular = leagueGames("nfl").filter((g) => /^2-/.test(g.k || ""));
  const side = (g, where) => g.teams.find((t) => t.homeAway === where);
  const result = (g) => {
    const h = side(g, "home"), a = side(g, "away");
    return { home: h.id, away: a.id, hs: +h.score, as: +a.score };
  };
  const done = regular.filter((g) => g.completed).map(result);
  const seeder = makeSeeder(teams, done);
  const left = regular.filter((g) => !g.completed).map((g) => ({ g, home: side(g, "home").id, away: side(g, "away").id }));
  return { teams, regular, left, seeder, done, result, week: left[0]?.g.week };
}
// chance de o mandante vencer: FPI dos dois, 2 pontos por jogar em casa e 13 de desvio (com isso as chances batem com as da ESPN)
function homeWinProb(home, away) {
  const o = state.nfl.odds?.teams || {};
  return winProb((o[home]?.fpi || 0) + 2, o[away]?.fpi || 0, 13) / 100;
}

// ------------------------------------------------------------------ simulador
// games: { id do jogo: id do vencedor }   playoff: { "id-id" (em ordem): id do vencedor }
const sim = { games: {}, playoff: {}, week: null, race: null };
function loadSim() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem("simNfl")); } catch (e) { /* começa do zero */ }
  const ok = s?.season === state.nfl.season;
  sim.games = (ok && s.games) || {};
  sim.playoff = (ok && s.playoff) || {};
}
const saveSim = () => localStorage.setItem("simNfl", JSON.stringify({ season: state.nfl.season, games: sim.games, playoff: sim.playoff }));
const pairKey = (a, b) => [a, b].sort().join("-");

// seeds com as escolhas feitas: { AFC: [{ team, seed, record }], NFC: [...] }
function simSeeds() {
  const { teams, left, seeder } = sim.race;
  const extra = left.filter((x) => sim.games[x.g.id]).flatMap((x) => {
    const w = sim.games[x.g.id];
    return [seeder.index[w], seeder.index[w === x.home ? x.away : x.home]];
  });
  if (!extra.length) return Object.fromEntries(state.nfl.conferences.map((c) => [c.abbr, c.seeds.map((t) => ({ team: t, seed: +t.seed, record: t.record }))]));
  return Object.fromEntries(Object.entries(seeder.run(extra, 7)).map(([c, list]) =>
    [c, list.slice(0, 7).map((i, n) => ({ team: teams[i].team, seed: n + 1, record: seeder.recordText(i) }))]));
}
function simStripHTML(seeds) {
  return state.nfl.conferences.map((c) => {
    const now = new Set(c.seeds.map((t) => t.id));
    return `<div class="sim-conf"><b>${esc(c.abbr)}</b>${seeds[c.abbr].map(({ team, seed, record }) =>
      `<span class="${now.has(team.id) ? "" : "new"}" title="${esc(`${team.name} ${record}`)}"><small>${seed}</small>${img(team.logo, team.abbr)}<i>${esc(team.abbr)}</i></span>`).join("")}</div>`;
  }).join("");
}
function simGamesHTML() {
  const { regular, left } = sim.race;
  if (!left.length) return "";
  const weeks = [...new Set(left.map((x) => x.g.week))];
  if (!weeks.includes(sim.week)) sim.week = weeks[0];
  const tm = teamMap("nfl");
  const cell = (g) => {
    const won = g.completed ? winnerId(g) : sim.games[g.id];
    const btn = (where) => {
      const { id, abbr, logo } = g.teams.find((t) => t.homeAway === where), t = tm[id] || { abbr, logo, name: abbr };
      return `<button type="button" data-game="${esc(g.id)}" data-team="${esc(id)}" aria-pressed="${won === id}" aria-label="${esc(t.name)}" class="${won && won !== id ? "lose" : ""}" ${g.completed ? "disabled" : ""}>${img(t.logo)}<b>${esc(t.abbr)}</b></button>`;
    };
    const when = g.completed ? "Final" : isLiveNow(g) ? '<span class="live">Ao vivo</span>' : g.tbd ? shortDay(dayOf(g.date)) : esc(fmtDate(g.date).replace(".", ""));
    return `<div class="sim-game"><small>${when}</small><div>${btn("away")}${btn("home")}</div></div>`;
  };
  return `<div class="seg fill">${weeks.map((w) => `<button type="button" data-week="${esc(w)}" class="${w === sim.week ? "on" : ""}">${esc(w)}</button>`).join("")}</div>
    <div class="sim-games">${regular.filter((g) => g.week === sim.week).map(cell).join("")}</div>`;
}
function simBracketHTML(seeds) {
  const games = state.nfl.playoffGames || [];
  const winner = (a, b) => {
    const real = winnerId(findGame(games, a.team.id, b.team.id));
    return real || sim.playoff[pairKey(a.team.id, b.team.id)];
  };
  return nflBracketHTML({
    key: `sim-${state.nfl.season}`,
    confs: state.nfl.conferences.map((c) => ({ abbr: c.abbr, seeds: seeds[c.abbr] })),
    winner,
    match: (a, b) => {
      const m = brMatch("nfl", a, b, games);
      const known = a?.team && b?.team, g = known && findGame(games, a.team.id, b.team.id);
      [m.a, m.b].forEach((s) => { if (s.team && !g?.completed) s.score = s.record; });
      if (!known || g?.completed) return m;
      const w = winner(a, b);
      [m.a, m.b].forEach((s) => { s.pick = `${pairKey(a.team.id, b.team.id)}:${s.team.id}`; s.res = w ? (w === s.team.id ? "win" : "lose") : ""; });
      return { ...m, href: "" }; // aqui o toque escolhe o vencedor, não abre o jogo
    },
  });
}
// redesenha só o que depende das escolhas, sem mexer na rolagem
function drawSim() {
  const y = window.scrollY, seeds = simSeeds();
  const picked = sim.race.left.filter((x) => sim.games[x.g.id]).length;
  const box = document.getElementById("sim-bracket");
  box.style.minHeight = `${box.offsetHeight}px`;
  if (sim.race.left.length) {
    document.getElementById("sim-strip").innerHTML = simStripHTML(seeds);
    document.getElementById("sim-games").innerHTML = simGamesHTML();
    document.getElementById("sim-fill").disabled = picked === sim.race.left.length;
  }
  document.getElementById("sim-clear").disabled = !picked && !Object.keys(sim.playoff).length;
  box.innerHTML = simBracketHTML(seeds);
  bindBrackets(box);
  box.style.minHeight = "";
  window.scrollTo(0, y);
}
async function renderSimulator() {
  const here = location.hash;
  app.innerHTML = `${nflPostTabs("simulador")}<p class="muted">Carregando…</p>`;
  await loadSchedule();
  if (location.hash !== here) return;
  sim.race = nflRace();
  loadSim();
  const head = document.querySelector(".masthead"), pinned = getComputedStyle(head).position === "sticky";
  const open = sim.race.left.length > 0;
  app.innerHTML = `${nflPostTabs("simulador")}
    ${open ? `<div class="sim-strip" id="sim-strip" aria-live="polite" style="--sim-top:${pinned ? head.offsetHeight : 0}px"></div>` : ""}
    <div class="sim-tools">${open ? '<button type="button" class="btn small" id="sim-fill">Completar pelo FPI</button>' : ""}<button type="button" class="btn small" id="sim-clear">Limpar</button></div>
    <div id="sim-games"></div>
    <h2>Chaveamento</h2><div id="sim-bracket"></div>`;
  drawSim();
}
app.addEventListener("click", (e) => {
  if (!location.hash.startsWith("#/nfl/simulador") || !sim.race) return;
  const b = e.target.closest("[data-game], [data-week], [data-pick], #sim-fill, #sim-clear");
  if (!b) return;
  const toggle = (box, key, id) => { if (box[key] === id) delete box[key]; else box[key] = id; };
  if (b.dataset.game) toggle(sim.games, b.dataset.game, b.dataset.team);
  else if (b.dataset.week) sim.week = b.dataset.week;
  else if (b.dataset.pick) toggle(sim.playoff, ...b.dataset.pick.split(":"));
  else if (b.id === "sim-fill") sim.race.left.forEach((x) => { sim.games[x.g.id] ||= homeWinProb(x.home, x.away) >= 0.5 ? x.home : x.away; });
  else { sim.games = {}; sim.playoff = {}; }
  saveSim();
  drawSim();
});

// ------------------------------------------------------------------ para quem torcer
// Joga o resto da temporada muitas vezes e compara, em cada jogo da rodada, as temporadas em que um lado ou o outro venceu.
const ROOT_RUNS = 20000;
const ROOT_GOALS = [["po", "Vaga nos playoffs", 7], ["div", "Título da divisão", 4], ["bye", "Seed 1", 1]]; // vale do seed 1 até este
const rooting = { key: null, job: null };
function rootingData() {
  const race = nflRace(), odds = state.nfl.odds;
  if (!race.left.length || !odds?.teams) return Promise.resolve(null);
  const key = `${race.regular.length}/${race.left.map((x) => x.g.id).join()}/${odds.updated}`;
  if (rooting.key === key) return rooting.job;
  rooting.key = key;
  return (rooting.job = runRooting(race));
}
async function runRooting(race) {
  const { teams, left, seeder } = race, N = teams.length, K = ROOT_GOALS.length;
  const pairs = left.map((x) => ({ h: seeder.index[x.home], a: seeder.index[x.away], p: homeWinProb(x.home, x.away) }));
  const round = left.map((x, i) => i).filter((i) => left[i].g.week === race.week);
  const total = new Uint32Array(N * K);
  const homeWins = new Uint32Array(round.length); // vezes em que o mandante venceu
  const withHome = round.map(() => new Uint32Array(N * K)); // e o que cada time conseguiu nessas vezes
  // cada temporada jogada, um bit por jogo da rodada (mandante venceu) e um por time em cada objetivo: quem usa é race.js
  const runs = { home: new Uint32Array(ROOT_RUNS), hit: ROOT_GOALS.map(() => new Uint32Array(ROOT_RUNS)) };
  let seed = 1; // sorteio sempre igual, para o número não mudar a cada visita
  const random = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const extra = new Array(pairs.length * 2), home = new Array(pairs.length);
  for (let n = 0; n < ROOT_RUNS; n++) {
    if (n && n % 1000 === 0) await new Promise((r) => setTimeout(r)); // deixa a tela respirar
    pairs.forEach(({ h, a, p }, i) => {
      home[i] = random() < p;
      extra[2 * i] = home[i] ? h : a;
      extra[2 * i + 1] = home[i] ? a : h;
    });
    const hits = [];
    for (const list of Object.values(seeder.run(extra, 7))) list.slice(0, 7).forEach((t, pos) => ROOT_GOALS.forEach(([, , last], k) => { if (pos < last) hits.push(t * K + k); }));
    hits.forEach((x) => { total[x]++; runs.hit[x % K][n] |= 1 << Math.floor(x / K); });
    round.forEach((gi, r) => { if (home[gi]) { runs.home[n] |= 1 << r; homeWins[r]++; const c = withHome[r]; hits.forEach((x) => c[x]++); } });
  }
  return { race, pairs, round, total, homeWins, withHome, runs };
}
// { goal, p, rows: [{ g, root, against, win, lose, own }] } de um time, do jogo que mais pesa ao que menos pesa
function rootingFor(data, id) {
  const { race, round, total, homeWins, withHome } = data, K = ROOT_GOALS.length;
  const t = race.seeder.index[id], chance = (k) => total[t * K + k] / ROOT_RUNS;
  // o objetivo é o primeiro ainda em aberto: com a vaga quase certa, vale a divisão e depois o seed 1
  let k = 0;
  while (k < K - 1 && chance(k) > 0.98 && chance(k + 1) > 0.005) k++;
  const x = t * K + k;
  const rows = round.map((gi, r) => {
    const { g, home, away } = race.left[gi], nh = homeWins[r], na = ROOT_RUNS - nh;
    if (!nh || !na) return null;
    const ph = withHome[r][x] / nh, pa = (total[x] - withHome[r][x]) / na, gap = ph - pa;
    const noise = Math.sqrt((ph * (1 - ph)) / nh + (pa * (1 - pa)) / na);
    if (Math.abs(gap) < Math.max(0.01, 3 * noise)) return null; // diferença que pode ser só do sorteio
    return { g, root: gap > 0 ? home : away, against: gap > 0 ? away : home, win: Math.max(ph, pa), lose: Math.min(ph, pa), own: home === id || away === id };
  }).filter(Boolean).sort((a, b) => b.own - a.own || (b.win - b.lose) - (a.win - a.lose));
  return { goal: ROOT_GOALS[k][1], p: chance(k), rows };
}
const rootPct = (p) => (p > 0.99 ? "&gt;99%" : p < 0.01 ? "&lt;1%" : `${Math.round(p * 100)}%`);
function rootingCard(data, id) {
  const tm = teamMap("nfl"), t = tm[id], out = t.clincher === "e", r = out ? null : rootingFor(data, id);
  const row = ({ g, root, against, win, lose }) => `<tr class="clickable" data-href="${gameHref("nfl", g.id)}"><td class="l"><span class="root-game">${img(tm[root].logo)}<span><b>${esc(tm[root].short)}</b> <span class="muted">x ${esc(tm[against].short)}</span><small>${isLiveNow(g) ? '<span class="live">Ao vivo</span>' : esc(fmtDate(g.date).replace(".", ""))}</small></span></span></td><td class="pos">${rootPct(win)}</td><td class="neg">${rootPct(lose)}</td></tr>`;
  return `<section class="card gl root"><a class="gl-head" href="#/time/nfl/${esc(id)}">${img(t.logo)}<b>${esc(t.short)}</b><span>${out ? "Eliminado" : `${r.goal}: <strong>${rootPct(r.p)}</strong>`}</span></a>
    ${out ? "" : r.rows.length ? `<table class="odds-tbl"><thead><tr><th class="l">Torcer para</th><th>Se vencer</th><th>Se perder</th></tr></thead><tbody>${r.rows.map(row).join("")}</tbody></table>`
    : '<p class="muted gl-pad">Nenhum jogo desta rodada muda muito essa chance.</p>'}</section>`;
}
async function renderRooting(id) {
  const here = location.hash, tm = teamMap("nfl");
  app.innerHTML = `${nflPostTabs("torcer")}<p class="muted">Calculando…</p>`;
  await loadSchedule();
  const data = await rootingData();
  if (location.hash !== here) return;
  if (!data) { app.innerHTML = `${nflPostTabs("torcer")}<p class="muted">Sem jogos da temporada regular pela frente.</p>`; return; }
  const mine = favs.list().map((k) => k.split(":")).filter(([lg, x]) => lg === "nfl" && tm[x]).map(([, x]) => x);
  const show = tm[id] ? [id] : mine;
  app.innerHTML = `${nflPostTabs("torcer")}
    <div class="root-top"><h2>${esc(data.race.week)}</h2><select id="root-team" aria-label="Time"><option value="">${mine.length ? "Meus times" : "Escolha um time"}</option>${Object.values(tm).sort((a, b) => a.name.localeCompare(b.name)).map((t) => `<option value="${esc(t.id)}" ${t.id === id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></div>
    ${show.length ? `<div class="root-all">${show.map((x) => rootingCard(data, x)).join("")}</div><p class="muted small">Chances estimadas com o ESPN FPI.</p>` : ""}`;
  document.getElementById("root-team").addEventListener("change", (e) => { location.hash = `#/nfl/torcer${e.target.value ? `/${e.target.value}` : ""}`; });
}
app.addEventListener("click", (e) => {
  const tr = e.target.closest(".root tr.clickable");
  if (tr) location.hash = tr.dataset.href;
});
// linha "Torcer para" nos cartões da página Favoritos; aparece quando a conta fica pronta
async function fillRooting() {
  const boxes = [...app.querySelectorAll("[data-root]")];
  if (!boxes.length) return;
  const data = await rootingData(), tm = teamMap("nfl");
  boxes.forEach((dd) => {
    const id = dd.dataset.root;
    const names = data && tm[id].clincher !== "e" ? rootingFor(data, id).rows.filter((r) => !r.own).slice(0, 3).map((r) => tm[r.root].short) : [];
    if (names.length) dd.innerHTML = `<a href="#/nfl/torcer/${esc(id)}">${esc(names.join(", ").replace(/, ([^,]*)$/, " e $1"))} ›</a>`;
    else { dd.previousElementSibling.remove(); dd.remove(); }
  });
}
