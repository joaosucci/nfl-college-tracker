/* Basquete: classificação por conferência, página do jogo (diferença no placar, destaques e box score) e o que as páginas comuns usam deste esporte. */
"use strict";

const dec = (v) => (v == null ? "" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const BB_POS = { G: "Armador", PG: "Armador", SG: "Ala-armador", F: "Ala", SF: "Ala", PF: "Ala-pivô", C: "Pivô" };
const CONF_PT = { East: "Leste", West: "Oeste" };
// jogos em que o jogador entrou, contra os do time: os mínimos são os oficiais da NBA, por jogo do time
const bbRegular = (p, lg, games) => (p.gp || 0) >= 0.7 * games;
const bbMade = (att, pct, min) => (p, lg, games) => ((p[att] || 0) * (p[pct] || 0) * (p.gp || 0)) / 100 >= min * games;

// "East 1st Round - Game 6" -> "Leste · 1ª rodada · Jogo 6"
const BB_NOTE = [[/^NBA (Play-In|Cup)/, "$1"], [/Play-In/, "Play-in"], [/\bEast\b/, "Leste"], [/\bWest\b/, "Oeste"], [/^(Leste|Oeste) (?=\S)(?!- )/, "$1 · "], [/1st Round/, "1ª rodada"], [/Quarterfinals/, "Quartas"], [/Semifinals/, "Semifinal"],
  [/^NBA Finals/, "Finais da NBA"], [/\bFinals\b/, "Final"], [/Cup Championship/, "Cup · Final"], [/Group Play/, "Fase de grupos"], [/(\d+)th Place vs (\d+)th Place/, "$1º x $2º"], [/8th Seed Game/, "vaga de 8º"], [/Game (\d)$/, "Jogo $1"], [/ - /g, " · "]];

SPORT_KIT.basq = {
  note: (s) => BB_NOTE.reduce((t, [re, pt]) => t.replace(re, pt), s),
  leaders: [["pts", "Pontos"], ["reb", "Rebotes"], ["ast", "Assistências"], ["tpm", "Bolas de 3"]],
  boards: [
    { g: "Pontuação", items: [
      { k: "pts", label: "Pontos por jogo", min: bbRegular },
      { k: "tpm", label: "Bolas de 3 por jogo", min: bbRegular },
    ] },
    { g: "Aproveitamento", items: [
      { k: "fgp", label: "Arremessos (FG%)", pct: 1, min: bbMade("fga", "fgp", 3.65) },
      { k: "tpp", label: "Bolas de 3 (3P%)", pct: 1, min: bbMade("tpa", "tpp", 1) },
      { k: "ftp", label: "Lances livres (FT%)", pct: 1, min: bbMade("fta", "ftp", 1.52) },
    ] },
    { g: "Rebotes e assistências", items: [
      { k: "reb", label: "Rebotes por jogo", min: bbRegular },
      { k: "ast", label: "Assistências por jogo", min: bbRegular },
      { k: "dd", label: "Double-doubles", m: 1 },
      { k: "td3", label: "Triple-doubles", m: 1 },
    ] },
    { g: "Defesa", items: [
      { k: "stl", label: "Roubos de bola por jogo", min: bbRegular },
      { k: "blk", label: "Tocos por jogo", min: bbRegular },
    ] },
    { g: "Outros", items: [
      { k: "min", label: "Minutos por jogo", min: bbRegular },
      { k: "tov", label: "Turnovers por jogo", min: bbRegular },
    ] },
  ],
  side: { Ataque: ["Pontuação", "Aproveitamento", "Rebotes e assistências", "Outros"], Defesa: ["Defesa"] },
  cols: {
    off: [["ppg", "Pontos/jogo", 1], ["fgp", "FG%", 1], ["tpm", "Bolas de 3/jogo", 1], ["tpp", "3P%", 1], ["ftp", "FT%", 1], ["reb", "Rebotes", 1], ["ast", "Assistências", 1], ["tov", "Turnovers", -1]],
    def: [["ppg", "Pontos sofridos/jogo", -1], ["fgp", "FG% do adversário", -1], ["tpp", "3P% do adversário", -1], ["reb", "Rebotes cedidos", -1], ["ast", "Assist. cedidas", -1], ["tov", "Turnovers forçados", 1], ["stl", "Roubos", 1], ["blk", "Tocos", 1]],
  },
  colNames: ["Melhores ataques", "Melhores defesas"],
  lower: new Set(["tov"]),
  val: (b, v) => (b.m ? num(v) : dec(v)) + (b.pct ? "%" : ""), // médias com uma casa; double-doubles e triple-doubles são totais
  line(p) {
    if (!p) return "";
    const more = [[p.stl >= 1.5, p.stl, "roubos"], [p.blk >= 1.2, p.blk, "tocos"]].filter(([on]) => on).map(([, v, name]) => `${dec(v)} ${name}`);
    return [`${dec(p.pts || 0)} pts`, `${dec(p.reb || 0)} reb`, `${dec(p.ast || 0)} ast`, ...more].join(", ");
  },
  // peso do jogador no time; quem jogou poucas vezes conta menos
  score: (p) => ((p.pts || 0) + 1.2 * (p.reb || 0) + 1.5 * (p.ast || 0) + 3 * (p.stl || 0) + 3 * (p.blk || 0) - (p.tov || 0)) * Math.min(1, (p.gp || 0) / 10),
  highlights(players, id) {
    const best = players.filter((p) => p.t === id).sort((a, b) => this.score(b) - this.score(a)).slice(0, 6);
    return [["Destaque", best.map((p) => [p, BB_POS[p.p] || p.p || ""])]];
  },
  worth: (g) => {
    if (!g.completed || g.teams.length !== 2 || g.teams.some((t) => !t.ls?.length)) return false;
    const [w, l] = +g.teams[0].score > +g.teams[1].score ? g.teams : [...g.teams].reverse();
    if (w.ls.length > 4 || w.score - l.score <= 3) return true;
    let diff = 0;
    return w.ls.slice(0, 3).some((v, i) => (diff += v - (l.ls[i] || 0)) <= -15); // virada
  },
  seeds: 15,
  schedTypes: [2, 5, 3],
  arena: "Ginásio",
  odds: "BPI",
  duel: [["Pontos/jogo", "ppg", 1, -1], ["FG%", "fgp", 1, -1], ["3P%", "tpp", 1, -1], ["Rebotes", "reb", 1, -1], ["Assistências", "ast", 1, -1], ["Turnovers", "tov", -1, 1]],
  gameLeaders: [["pointsPerGame", "Pontos"], ["reboundsPerGame", "Rebotes"], ["assistsPerGame", "Assistências"]],
  pos: BB_POS,
  place: (t) => (t.seed ? `${t.seed}º no ${CONF_PT[t.conference] || t.conference}` : ""),
  facts: (t) => [["Pontos por jogo", t.pf], ["Sofridos por jogo", t.pa], ["Saldo por jogo", t.diff], ["Últimos 10", t.l10], ["Sequência", t.streak], ["Em casa", t.home], ["Fora", t.away], ["Na conferência", t.conf]],
  // página do jogo: no lugar da chance de vitória, dos drives e do box score do futebol americano
  flow: (d, lg, home, away) => bbFlowHTML(d, lg, home, away),
  box: (d, lg) => bbBoxHTML(d, lg),
};

// ------------------------------------------------------------------ classificação
function renderNBA() {
  const lg = "nba";
  const table = (c) => {
    const teams = c.divisions.flatMap((d) => d.teams).sort((a, b) => (+a.seed || 99) - (+b.seed || 99));
    // o "games behind" da ESPN é na divisão; aqui, na conferência
    const lead = Math.max(...teams.map((t) => t.wins - t.losses));
    const behind = (t) => { const n = (lead - (t.wins - t.losses)) / 2; return n ? num(n) : "–"; };
    return `<div class="card"><h3>Conferência ${CONF_PT[c.abbr] || esc(c.name)}</h3><div class="scroll"><table class="bb-st"><thead><tr><th>Time</th><th>V-D</th><th class="hide-sm">%</th><th>JA</th><th class="hide-sm">Casa</th><th class="hide-sm">Fora</th><th class="hide-sm">Conf.</th><th>Saldo</th><th>Últ. 10</th><th class="hide-xs">Seq.</th></tr></thead><tbody>
      ${teams.map((t) => `<tr class="${t.seed === "6" ? "cut" : t.seed === "10" ? "cut in" : ""}"><td><span class="seed">${esc(t.seed || "")}</span>${teamLink(lg, t, `${t.clincher ? `<span class="badge ${esc(t.clincher)}">${esc(t.clincher)}</span>` : ""}${favs.has(lg, t.id) ? ' <span title="Favorito">★</span>' : ""}`)}</td>
        <td>${esc(t.record)}</td><td class="hide-sm">${esc(t.pct)}</td><td>${behind(t)}</td><td class="hide-sm">${esc(t.home)}</td><td class="hide-sm">${esc(t.away)}</td><td class="hide-sm">${esc(t.conf)}</td><td class="${diffCls(t.diff)}">${esc(brNum(t.diff))}</td><td>${esc(t.l10)}</td><td class="hide-xs">${esc(t.streak)}</td></tr>`).join("")}</tbody></table></div></div>`;
  };
  app.innerHTML = `<div class="bb-confs">${state.nba.conferences.map(table).join("")}</div>
    <p class="legend">1º ao 6º: playoffs · 7º ao 10º: play-in · JA: jogos atrás do líder</p>`;
}

// ------------------------------------------------------------------ playoffs
// Cada par de times da chave é uma série de até 7. O placar da série sai dos jogos da temporada, e "East 1st Round - Game 6",
// da nota da ESPN, diz a rodada.
const BB_WINS = 4;
const bbGameNo = (g) => +(/Game (\d)/.exec(g.note || "") || [])[1] || 0;
function nbaSeries(games, a, b) {
  const gs = games.filter((g) => g.k?.startsWith("3-") && g.teams.some((t) => t.id === a) && g.teams.some((t) => t.id === b));
  const wins = (id) => gs.filter((g) => winnerId(g) === id).length;
  return { gs, a: wins(a), b: wins(b) };
}
// quadro da chave: vitórias de cada time, e o jogo ao vivo, o próximo ou o último da série
function nbaMatch(games, a, b) {
  if (!a?.team || !b?.team) return { a, b, cap: "" };
  const s = nbaSeries(games, a.team.id, b.team.id);
  if (!s.gs.length) return { a, b, cap: "" };
  const over = Math.max(s.a, s.b) >= BB_WINS;
  const live = s.gs.find(isLiveNow);
  const g = live || (over ? null : s.gs.find((x) => !x.completed)) || s.gs.filter((x) => x.completed).at(-1);
  const side = (t, w, l) => ({ ...t, score: w, res: over ? (w > l ? "win" : "lose") : "" });
  const no = bbGameNo(g) ? `Jogo ${bbGameNo(g)} · ` : "";
  return { a: side(a, s.a, s.b), b: side(b, s.b, s.a), href: gameHref("nba", g.id), live: !!live, cap: live ? `AO VIVO · ${no}${live.status}` : over ? brDate(g.date) : `${no}${brDate(g.date)}${g.tbd ? "" : ` ${new Date(g.date).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}`}` };
}
// 1º x 8º, 4º x 5º, 3º x 6º e 2º x 7º; o 7º e o 8º saem do play-in
function nbaBracketHTML(confs, games) {
  const passed = (a, b) => {
    if (!a?.team || !b?.team) return null;
    const s = nbaSeries(games, a.team.id, b.team.id);
    return s.a >= BB_WINS ? a : s.b >= BB_WINS ? b : null;
  };
  const first = games.filter((g) => g.k === "3-1");
  const sides = confs.map((c) => {
    const bySeed = Object.fromEntries(c.teams.map((t) => [+t.seed, { team: t, seed: +t.seed }]));
    const byId = Object.fromEntries(c.teams.map((t) => [t.id, t]));
    // quem veio do play-in só se sabe pelo jogo marcado contra o 1º ou o 2º
    const fromPlayIn = (top, seed) => {
      const g = first.find((x) => x.teams.some((t) => t.id === bySeed[top]?.team.id));
      const t = g && byId[g.teams.find((x) => x.id !== bySeed[top].team.id)?.id];
      return t ? { team: t, seed } : { fallback: "Play-in" };
    };
    const r1 = [[bySeed[1], fromPlayIn(1, 8)], [bySeed[4], bySeed[5]], [bySeed[3], bySeed[6]], [bySeed[2], fromPlayIn(2, 7)]];
    const w1 = r1.map(([a, b]) => passed(a, b));
    const r2 = [[w1[0], w1[1]], [w1[2], w1[3]]];
    const w2 = r2.map(([a, b]) => passed(a, b));
    const box = (a, b) => nbaMatch(games, a || { fallback: "Vencedor" }, b || { fallback: "Vencedor" });
    const kids = r1.map(([a, b]) => ({ match: box(a, b) }));
    const semis = r2.map(([a, b], i) => ({ match: box(a, b), kids: kids.slice(i * 2, i * 2 + 2) }));
    return { root: { match: box(...w2), kids: semis }, champ: passed(...w2) || { fallback: `Campeão do ${c.name}` } };
  });
  return bracketHTML({
    key: `nba-${state.nba.season}`, left: sides[0].root, right: sides[1].root, final: { match: nbaMatch(games, sides[0].champ, sides[1].champ) },
    heads: ["1ª rodada", "Semifinal", "Final"], leftTitle: confs[0].name, rightTitle: confs[1].name, finalTitle: "Finais da NBA",
  });
}
// 7º x 8º: quem vence é o 7º. O perdedor enfrenta o vencedor de 9º x 10º pela última vaga.
function nbaPlayInHTML(confs, games) {
  const real = games.filter((g) => g.k === "5-1");
  if (real.length) return `<h2>Play-in</h2><section class="card gl"><div class="gl-list">${real.map((g) => gameRow("nba", g)).join("")}</div></section>`;
  const pair = (c, x, y, what) => {
    const team = (n) => { const t = c.teams.find((q) => +q.seed === n); return t ? `<span class="seed">${n}</span>${teamLink("nba", t)}` : ""; };
    return `<div class="bb-pi"><div>${team(x)}</div><div>${team(y)}</div><small class="muted">${what}</small></div>`;
  };
  return `<h2>Play-in</h2><div class="bb-confs">${confs.map((c) => `<div class="card"><h3>${esc(c.name)}</h3><div class="bb-pis">${pair(c, 7, 8, "Quem vence é o 7º; quem perde tem outra chance")}${pair(c, 9, 10, "Quem perde está fora")}</div></div>`).join("")}</div>`;
}
const NBA_ODDS = [["playoffs", "Playoffs"], ["playin", "Play-in"], ["confGame", "Final conf."], ["final", "Finais"], ["title", "Título"]];
async function renderNBAPlayoffs() {
  const here = location.hash;
  app.innerHTML = '<p class="muted">Carregando…</p>';
  await loadSchedule(["nba"]);
  if (location.hash !== here) return;
  const games = leagueGames("nba").filter((g) => /^[35]-/.test(g.k || ""));
  const confs = state.nba.conferences.map((c) => ({ name: CONF_PT[c.abbr] || c.name, teams: c.divisions.flatMap((d) => d.teams) }));
  const playIn = nbaPlayInHTML(confs, games), started = games.some((g) => g.k !== "5-1");
  app.innerHTML = `${games.length ? "" : '<p class="lede">Se a temporada acabasse hoje.</p>'}
    ${nbaBracketHTML(confs, games)}
    ${playIn}
    ${started ? "" : oddsHTML("nba", NBA_ODDS, (c) => `Conferência ${CONF_PT[c.abbr] || c.name}`)}`;
  bindBrackets(app);
}

// ------------------------------------------------------------------ página do jogo
const bbClock = (s) => { const [m, x] = String(s || "0").split(":"); return x == null ? +m : m * 60 + +x; }; // "11:42" ou "45.2"
const bbLen = (q) => (q > 4 ? 300 : 720);
const bbStart = (q) => (q > 4 ? 2880 + (q - 5) * 300 : (q - 1) * 720);
// placar depois de cada cesta: [{ t: segundos de jogo, q, a, h }]
const bbScores = (d) => (d.plays || []).filter((p) => p.scoringPlay && p.period?.number).map((p) => ({ t: bbStart(p.period.number) + bbLen(p.period.number) - bbClock(p.clock?.displayValue), q: p.period.number, a: p.awayScore, h: p.homeScore }));

function bbFlowHTML(d, lg, home, away) {
  const xs = bbScores(d), H = home.team, A = away.team;
  const top = bbPerformers(d, lg);
  if (xs.length < 2) return top;
  const live = d.header?.competitions?.[0]?.status?.type?.state === "in";
  const last = xs[xs.length - 1], nQ = Math.max(4, last.q), total = bbStart(nQ) + bbLen(nQ);
  let max = 0, min = 0, changes = 0, leader = 0;
  const runs = []; // pontos seguidos de um time só
  let run = null, a0 = 0, h0 = 0;
  xs.forEach((x) => {
    const diff = x.h - x.a, side = Math.sign(diff);
    max = Math.max(max, diff);
    min = Math.min(min, diff);
    if (side && leader && side !== leader) changes++;
    if (side) leader = side;
    const who = x.h > h0 ? 1 : x.a > a0 ? -1 : 0, pts = x.h - h0 + x.a - a0;
    if (who && run?.who === who) run.pts += pts;
    else if (who) runs.push(run = { who, pts, q: x.q });
    a0 = x.a; h0 = x.h;
  });
  const lim = Math.max(10, max, -min) * 1.4, W = 1000, HT = 220; // a folga deixa livre o rótulo de cada quarto
  const X = (t) => (Math.max(0, Math.min(t, total)) / total) * W, Y = (v) => HT / 2 - (v / lim) * (HT / 2);
  let path = `M0,${HT / 2}`;
  xs.forEach((x) => { path += `H${X(x.t).toFixed(1)}V${Y(x.h - x.a).toFixed(1)}`; });
  const area = `${path}V${HT / 2}Z`, now = last.h - last.a;
  const qs = Array.from({ length: nQ }, (_, i) => i + 1);
  const best = runs.filter((r) => r.pts >= 8).sort((a, b) => b.pts - a.pts).slice(0, 3);
  const row = (label, v) => `<li><span class="muted">${label}</span><b>${v}</b></li>`;
  return `<details class="sec" open><summary><h2>Diferença no placar</h2></summary>
    <div class="wp-wrap"><div class="wp-lab top">${esc(H.abbreviation)} na frente</div><div class="wp-lab bot">${esc(A.abbreviation)} na frente</div>
    <svg class="wp" viewBox="0 0 ${W} ${HT}" preserveAspectRatio="none" role="img" aria-label="Diferença no placar ao longo do jogo">
      <defs><clipPath id="wp-top"><rect x="0" y="0" width="${W}" height="${HT / 2}"/></clipPath><clipPath id="wp-bot"><rect x="0" y="${HT / 2}" width="${W}" height="${HT / 2}"/></clipPath></defs>
      <path d="${area}" fill="${teamColor(lg, H)}" opacity=".45" clip-path="url(#wp-top)"/><path d="${area}" fill="${teamColor(lg, A)}" opacity=".45" clip-path="url(#wp-bot)"/>
      <line x1="0" x2="${W}" y1="${HT / 2}" y2="${HT / 2}" class="mid"/>
      ${qs.slice(1).map((q) => `<line x1="${X(bbStart(q))}" x2="${X(bbStart(q))}" y1="0" y2="${HT}" class="q"/>`).join("")}
      <path d="${path}" fill="none" class="ln" vector-effect="non-scaling-stroke"/>
    </svg><div class="wp-over">${qs.map((q) => `<span style="left:${(bbStart(q) / total) * 100}%">${qLabel(q)}</span>`).join("")}${live ? `<i style="left:${X(last.t) / 10}%;top:${(Y(now) / HT) * 100}%"></i>` : ""}</div></div>
    <ul class="bb-flow">${row("Maior vantagem", `${esc(A.abbreviation)} ${-min} · ${esc(H.abbreviation)} ${max}`)}${row("Trocas de liderança", changes)}${best.length ? row("Sequências", best.map((r) => `${esc((r.who > 0 ? H : A).abbreviation)} ${r.pts}-0 <span class="muted small">${qLabel(r.q)}</span>`).join(" · ")) : ""}</ul></details>${top}`;
}

// linhas do box score de um time: [{ id, name, short, starter, v: { MIN, PTS, ... } }]
function bbLines(team) {
  const s = team.statistics?.[0];
  return (s?.athletes || []).map((a) => ({ id: a.athlete.id, name: a.athlete.displayName, short: a.athlete.shortName || a.athlete.displayName, starter: a.starter, v: a.stats?.length ? Object.fromEntries((s.names || s.labels).map((n, i) => [n, a.stats[i]])) : null }));
}
function bbPerformers(d, lg) {
  const P = d.boxscore?.players || [];
  const worth = ({ v }) => +v.PTS + 1.2 * v.REB + 1.5 * v.AST + 2 * v.STL + 2 * v.BLK - v.TO;
  const col = (t) => {
    const best = bbLines(t).filter((x) => x.v).sort((a, b) => worth(b) - worth(a)).slice(0, 3).sort((a, b) => b.v.PTS - a.v.PTS);
    return `<div class="card gl"><div class="gl-head">${img(t.team.logo)}<b>${esc(t.team.shortDisplayName || t.team.abbreviation)}</b></div>${best.map((x) => `<a class="top-row" href="${playerHref(lg, x.id)}"><img class="shot" src="${headshot(lg, esc(x.id))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"><span class="top-name"><b>${esc(x.name)}</b><span class="muted small">${esc([`${x.v.REB} reb`, `${x.v.AST} ast`, x.v.STL > 1 ? `${x.v.STL} roubos` : "", x.v.BLK > 1 ? `${x.v.BLK} tocos` : ""].filter(Boolean).join(", "))}</span></span><strong>${esc(x.v.PTS)} <small>pts</small></strong></a>`).join("")}</div>`;
  };
  if (P.length !== 2 || !P.every((t) => bbLines(t).some((x) => x.v))) return "";
  return `<details class="sec" open><summary><h2>Destaques</h2></summary><div class="grid two bb-top">${P.map(col).join("")}</div></details>`;
}

const BB_TEAM = [["fieldGoalsMade-fieldGoalsAttempted", "Arremessos"], ["fieldGoalPct", "FG%", 1], ["threePointFieldGoalsMade-threePointFieldGoalsAttempted", "Bolas de 3"], ["threePointFieldGoalPct", "3P%", 1], ["freeThrowsMade-freeThrowsAttempted", "Lances livres"],
  ["totalRebounds", "Rebotes"], ["offensiveRebounds", "Rebotes ofensivos"], ["assists", "Assistências"], ["steals", "Roubos de bola"], ["blocks", "Tocos"], ["totalTurnovers", "Turnovers"], ["pointsInPaint", "Pontos no garrafão"], ["fastBreakPoints", "Pontos em contra-ataque"], ["fouls", "Faltas"]];
const BB_COLS = ["MIN", "PTS", "REB", "AST", "FG", "3PT", "FT", "STL", "BLK", "TO", "PF", "+/-"];
function bbBoxHTML(d, lg) {
  const T = d.boxscore?.teams || [], P = d.boxscore?.players || [];
  const stat = (t, k) => t.statistics?.find((s) => s.name === k)?.displayValue;
  const rows = T.length === 2 ? BB_TEAM.filter(([k]) => T.some((t) => stat(t, k) != null)) : [];
  const teams = rows.length ? `<details class="sec" open><summary><h2>Estatísticas dos times</h2></summary><div class="card scroll"><table class="cmp"><thead><tr><th class="l"></th>${T.map((t) => `<th>${esc(t.team.abbreviation)}</th>`).join("")}</tr></thead><tbody>
    ${rows.map(([k, label, pct]) => `<tr><td class="l">${label}</td>${T.map((t) => `<td>${esc(brNum(stat(t, k) ?? "—"))}${pct ? "%" : ""}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>` : "";
  const table = (t) => {
    const all = bbLines(t), on = all.filter((x) => x.v), out = all.filter((x) => !x.v), s = t.statistics[0];
    const total = Object.fromEntries((s.names || s.labels).map((n, i) => [n, s.totals?.[i]]));
    const line = (x) => `<tr><td class="l"><a href="${playerHref(lg, x.id)}">${esc(x.short)}</a></td>${BB_COLS.map((c) => `<td${c === "PTS" ? ' class="pts"' : ""}>${esc(x.v[c] ?? "")}</td>`).join("")}</tr>`;
    const group = (name, xs) => (xs.length ? `<tr class="grp"><td class="l" colspan="${BB_COLS.length + 1}">${name}</td></tr>${xs.map(line).join("")}` : "");
    return `<h3 class="bb-team">${img(t.team.logo)} ${esc(t.team.shortDisplayName || t.team.abbreviation)}</h3><div class="card scroll"><table class="box bb-box"><thead><tr><th class="l">Jogador</th>${BB_COLS.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>
      ${group("Titulares", on.filter((x) => x.starter))}${group("Banco", on.filter((x) => !x.starter))}
      ${s.totals?.length ? `<tr class="tot"><td class="l">Total</td>${BB_COLS.map((c) => `<td>${esc(total[c] ?? "")}</td>`).join("")}</tr>` : ""}</tbody></table>${out.length ? `<p class="muted small">Não jogaram: ${out.map((x) => `<a href="${playerHref(lg, x.id)}">${esc(x.short)}</a>`).join(", ")}</p>` : ""}</div>`;
  };
  const box = P.filter((t) => t.statistics?.[0]?.athletes?.length);
  return teams + (box.length ? `<details class="sec" open><summary><h2>Box score</h2></summary>${box.map(table).join("")}</details>` : "");
}
