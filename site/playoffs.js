/* Chaves, bowls, playoff picture e chances de playoff. */
"use strict";

// ------------------------------------------------------------------ chaveamento
function advance(a, b, games) {
  if (!a?.team || !b?.team) return null;
  const w = winnerId(findGame(games, a.team.id, b.team.id));
  if (!w) return null;
  return a.team.id === w ? a : b;
}

// Chave da NFL. confs: [{ abbr, seeds: [{ team, seed }] }]; winner(a, b, rodada) dá o id de quem passou (ou nada);
// match(a, b, rodada) monta o quadro do jogo; rodada 0 = Wild Card, 3 = Super Bowl. points: pontos de cada rodada, nos palpites.
// Usada nos playoffs de verdade, no simulador e nos palpites.
function nflBracketHTML({ key, confs, winner, match, points }) {
  const passed = (a, b, round) => {
    const w = a?.team && b?.team ? winner(a, b, round) : null;
    return w ? (a.team.id === w ? a : b) : null;
  };
  const sides = confs.map((c) => {
    const s = Object.fromEntries(c.seeds.map((t) => [t.seed, t]));
    const wc = [[2, 7], [3, 6], [4, 5]].map(([x, y]) => [s[x], s[y]]);
    const wcWinners = wc.map(([x, y]) => passed(x, y, 0));
    let div = [[s[1], { fallback: "Pior seed restante" }], [{ fallback: "Vencedor WC" }, { fallback: "Vencedor WC" }]];
    if (wcWinners.every(Boolean)) {
      const r = [...wcWinners].sort((p, q) => p.seed - q.seed);
      div = [[s[1], r[2]], [r[0], r[1]]];
    }
    const divWinners = div.map(([x, y]) => passed(x, y, 1));
    const confGame = [divWinners[0] || { fallback: "Vencedor" }, divWinners[1] || { fallback: "Vencedor" }];
    const champ = passed(confGame[0], confGame[1], 2);
    return { c, s, wc, div, confGame, champ };
  });
  // árvore de cada conferência: Wild Card → Divisional → final de conferência
  const tree = (x) => {
    const wcNodes = x.wc.map(([a, b]) => ({ match: match(a, b, 0) }));
    const nodeOf = (t) => (t?.team ? (t.seed === 1 ? { bye: t } : wcNodes.find((_, i) => x.wc[i].some((w) => w?.team?.id === t.team.id))) : null);
    const decided = x.div.every(([a, b]) => a?.team && b?.team);
    const loose = [wcNodes[2], wcNodes[1], wcNodes[0]].map((n) => ({ ...n, loose: true }));
    const divNodes = x.div.map(([a, b], i) => ({
      match: match(a, b, 1),
      kids: decided ? [nodeOf(a), nodeOf(b)] : i === 0 ? [{ bye: x.s[1] }, loose[0]] : [loose[1], loose[2]],
    }));
    return { match: match(x.confGame[0], x.confGame[1], 2), kids: divNodes };
  };
  const head = (name, i) => (points ? `${name} · ${points[i]} ${points[i] > 1 ? "pts" : "pt"}` : name);
  return bracketHTML({
    key,
    left: tree(sides[0]),
    right: tree(sides[1]),
    final: { match: match(...sides.map((x) => x.champ || { fallback: `Campeão ${x.c.abbr}` }), 3) },
    heads: ["Wild Card", "Divisional", "Final"].map(head),
    leftTitle: confs[0].abbr,
    rightTitle: confs[1].abbr,
    finalTitle: head("Super Bowl", 3),
  });
}

function renderNFLPlayoffs() {
  drawNFLPlayoffs();
  if (nflStarted()) return;
  const here = location.hash, draw = () => { if (location.hash === here) drawNFLPlayoffs(); };
  loadSchedule(["nfl"]).then(() => { draw(); return loadNeeds(draw); }).then(draw).catch((e) => console.error(e));
}
const nflStarted = () => (state.nfl.playoffGames || []).some((g) => g.completed);
// a página se atualiza com o placar: a chave só é refeita quando muda; o resto troca no lugar
function drawNFLPlayoffs() {
  const d = state.nfl;
  const games = d.playoffGames || [];
  const started = nflStarted();
  const table = !started && schedule.base.nfl ? liveStandings(nflRace()) : null; // sem o calendário, vale o seed da ESPN
  const bracket = nflBracketHTML({
    key: `nfl-${d.season}`,
    confs: d.conferences.map((c) => ({ abbr: c.abbr, seeds: table ? table[c.abbr].slice(0, 7) : c.seeds.map((t) => ({ team: t, seed: +t.seed })) })),
    winner: (a, b) => winnerId(findGame(games, a.team.id, b.team.id)),
    match: (a, b) => brMatch("nfl", a, b, games),
  });
  const spec = JSON.stringify(brSpecs[`nfl-${d.season}`]);
  const live = table && Object.values(table).flat().some((x) => x.g);
  const lede = started ? "" : live ? "Se os jogos acabassem agora." : "Se a temporada acabasse hoje.";
  const rest = `${started ? "" : nflPictureHTML(table)}${oddsHTML("nfl", NFL_ODDS)}`;
  const box = app.dataset.view === location.hash && document.getElementById("po-bracket");
  if (box) {
    document.getElementById("po-lede").textContent = lede;
    morphHTML(document.getElementById("po-rest"), rest);
    if (drawNFLPlayoffs.spec === spec) return;
    box.innerHTML = bracket;
  } else {
    app.innerHTML = `${nflPostTabs("playoffs")}<p class="lede" id="po-lede">${lede}</p><div id="po-bracket">${bracket}</div><div id="po-rest">${rest}</div>`;
    app.dataset.view = location.hash;
  }
  drawNFLPlayoffs.spec = spec;
  bindBrackets(app.querySelector("#po-bracket"));
}

function renderCFBPlayoffs() {
  const d = state.cfb;
  const games = d.cfpGames || [];
  const seeds = {};
  (d.rankings.tournament?.teams || []).forEach((t) => (seeds[t.rank] = { team: t, seed: t.rank }));
  if (!Object.keys(seeds).length) {
    app.innerHTML = `${cfbPostTabs("playoffs")}<p class="lede">Os seeds do playoff ainda não foram definidos.</p>`;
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
  app.innerHTML = `${cfbPostTabs("playoffs")}
    ${bracket}
    ${cfbOddsHTML(seeds, games)}`;
  bindBrackets(app);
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
// table: a classificação com os jogos em andamento (liveStandings); nula enquanto o calendário não chega
function nflPictureHTML(table) {
  const d = state.nfl;
  const odds = d.odds?.teams || {};
  const pct = (id, k) => odds[id]?.[k];
  const inDiv = (t) => ["*", "z"].includes(t.clincher);
  const chance = (v, k) => { const x = picPct(v); return x === "—" ? '<span class="muted">—</span>' : `${x} <span class="pic-k">${k}</span>`; };
  const live = table ? Object.fromEntries(Object.values(table).flat().map((x) => [x.team.id, x])) : {};
  // jogo em andamento: posição verde ou vermelha conforme o placar, setas de quem subiu ou desceu e o que o time precisa
  const place = (seed, x) => `<span class="lv-n ${x?.res || ""}">${seed}</span>${x?.move ? `<small class="lv-mv ${x.move > 0 ? "pos" : "neg"}" aria-label="${x.move > 0 ? "Subiu" : "Desceu"} ${Math.abs(x.move)}">${x.move > 0 ? "▲" : "▼"}${Math.abs(x.move)}</small>` : ""}`;
  const now = (t, x) => {
    const g = x?.g, need = needs.map[t.id], txt = need && (g ? g.id === need.game : true) ? needHTML(need, x?.res) : "";
    if (!g && !txt) return "";
    const me = g?.teams.find((y) => y.id === t.id), opp = g?.teams.find((y) => y.id !== t.id);
    return `<div class="lv-line">${g ? `<a href="${gameHref("nfl", g.id)}"><b class="lv-sc ${x.res}">${esc(me.score)}–${esc(opp.score)}</b> x ${esc(opp.abbr)} · ${esc(g.status)}</a>` : ""}${txt}</div>`;
  };
  const row = (t, seed, note) => `<tr><td>${place(seed, live[t.id])}</td><td class="l">${teamLink("nfl", t, t.clincher === "*" ? PIC_SYM.bye : "")}${note ? `<span class="pic-div">${esc(note)}</span>` : ""}${now(t, live[t.id])}</td><td>${esc(live[t.id]?.record || t.record)}</td><td>${hasSpot(t) ? PIC_SYM.po : chance(pct(t.id, "playoffs"), "P")}</td><td>${inDiv(t) ? PIC_SYM.div : chance(pct(t.id, "div"), "D")}</td></tr>`;
  const conf = (c) => {
    const all = c.divisions.flatMap((dv) => dv.teams.map((t) => ({ ...t, dname: dv.name })));
    const byId = Object.fromEntries(all.map((t) => [t.id, t]));
    const seeds = table ? table[c.abbr].slice(0, 7).map((x) => byId[x.team.id]) : (c.seeds || []).map((s) => byId[s.id] || s).filter(Boolean);
    const seedIds = new Set(seeds.map((t) => t.id));
    const rest = all.filter((t) => !seedIds.has(t.id));
    const hunt = rest.filter((t) => t.clincher !== "e" && (pct(t.id, "playoffs") ?? 1) > 0).sort((a, b) => (table ? live[a.id].seed - live[b.id].seed : (pct(b.id, "playoffs") || 0) - (pct(a.id, "playoffs") || 0)));
    const out = rest.filter((t) => !hunt.includes(t));
    const head = `<thead><tr><th>Seed</th><th class="l">Time</th><th>Camp.</th><th>Playoff</th><th>Divisão</th></tr></thead>`;
    return `<h3>${esc(c.name)}</h3><div class="scroll"><table class="odds-tbl picture">${head}<tbody>
      <tr class="grp"><td colspan="5">Líderes de divisão (seeds 1 a 4)</td></tr>
      ${seeds.slice(0, 4).map((t, i) => row(t, i + 1, String(t.dname || "").replace(/^[AN]FC /, ""))).join("")}
      <tr class="grp"><td colspan="5">Wild cards (seeds 5 a 7)</td></tr>
      ${seeds.slice(4, 7).map((t, i) => row(t, i + 5, "")).join("")}
      ${hunt.length ? `<tr class="grp"><td colspan="5">Na briga</td></tr>${hunt.map((t) => row(t, live[t.id]?.seed || "", "")).join("")}` : ""}
      </tbody></table></div>
      ${out.length ? `<p class="muted small">Fora: ${out.map((t) => esc(t.short || t.abbr)).join(", ")}.</p>` : ""}`;
  };
  // jogos da semana que mais mexem na briga: quanto mais incerta a vaga dos dois times, mais importante
  const tm = teamMap("nfl"), needOf = (g, t) => (needs.map[t.id]?.game === g.id ? needs.map[t.id] : null);
  const games = (d.games || []).filter((g) => !g.completed).map((g) => {
    const stake = g.teams.reduce((a, t) => { const p = (pct(t.id, "playoffs") ?? 0) / 100; return a + p * (1 - p); }, 0);
    return { g, stake, live: isLiveNow(g), decides: g.teams.some((t) => needText(needOf(g, t))) };
  }).filter((x) => x.stake > 0.05 || x.decides).sort((a, b) => b.live - a.live || b.decides - a.decides || b.stake - a.stake);
  const shown = games.slice(0, Math.max(6, games.filter((x) => x.live || x.decides).length));
  const side = (g, t, on) => {
    const x = tm[t.id] || t, res = on ? scoreRes(g, t.id) : "";
    return `<div class="pg-t">${img(x.logo || t.logo)}<div><b>${esc(x.short || t.abbr)}</b> <span class="muted small">${x.clincher === "e" ? "" : hasSpot(x) ? "100%" : picPct(pct(t.id, "playoffs"))}</span>${needOrOdds(x, needOf(g, t), res)}</div>${on ? `<strong class="lv-sc ${res}">${esc(t.score)}</strong>` : ""}</div>`;
  };
  const gamesHTML = shown.length ? `<h3>Jogos que mais mexem na briga</h3><div class="card pic-games">${shown.map(({ g, live: on }) => {
    const [away, home] = g.teams.slice().sort((a) => (a.homeAway === "away" ? -1 : 1));
    return `<a href="${gameHref("nfl", g.id)}"><small class="pg-when">${on ? `<span class="live">Ao vivo</span> ${esc(g.status)}` : esc(fmtDate(g.date).replace(".", ""))}</small>${side(g, away, on)}${side(g, home, on)}</a>`;
  }).join("")}</div>` : "";
  const bye = allTeams("nfl").some((t) => t.clincher === "*");
  const legend = `<span class="pic-legend">${bye ? `<span>${PIC_SYM.bye} seed 1 e folga</span>` : ""}<span>${PIC_SYM.div} garantiu a divisão</span><span>${PIC_SYM.po} garantiu os playoffs</span><span><b class="pic-k">% P</b> chance de playoff</span><span><b class="pic-k">% D</b> chance de divisão</span></span>`;
  return `<details class="sec" open><summary class="pic-top"><h2>Playoff picture</h2>${legend}</summary>
    ${d.conferences.map(conf).join("")}${gamesHTML}</details>`;
}

// ------------------------------------------------------------------ Chances de playoff (ESPN FPI, ou BPI no basquete)
const pctTxt = (v) => (v == null ? "—" : v >= 99.95 ? "✓" : v <= 0 ? "—" : v < 0.1 ? "<0,1%" : `${v >= 10 ? Math.min(99, Math.round(v)) : v.toFixed(1).replace(".", ",")}%`);
const pctCell = (v, txt = pctTxt(v)) => `<td class="odds" style="--p:${Math.max(0, Math.min(100, v || 0))}">${txt}</td>`;
// a ESPN arredonda para 100% antes da hora: vaga garantida é só a do clincher
const hasSpot = (t) => ["*", "z", "y", "x", "xp"].includes(t?.clincher);
const spotTxt = (t, v) => (hasSpot(t) ? "✓" : picPct(v));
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
// cols: [chave, nome da coluna]
const NFL_ODDS = [["playoffs", "Playoffs"], ["div", "Divisão"], ["divRound", "Divisional"], ["confGame", "Final conf."], ["final", "Super Bowl"], ["title", "Título"]];
function oddsHTML(lg, cols, confName = (c) => c.name) {
  const o = state[lg].odds?.teams;
  if (!o) return "";
  const tbl = (c) => {
    const rows = c.divisions.flatMap((d) => d.teams).map((t) => ({ t, o: o[t.id] || {} }))
      .sort((a, b) => (b.o.playoffs || 0) - (a.o.playoffs || 0) || (b.o.title || 0) - (a.o.title || 0));
    return `<h3>${esc(confName(c))}</h3><div class="scroll"><table class="odds-tbl"><thead><tr><th class="l">Time</th><th>Proj.</th>${cols.map(([, name]) => `<th>${name}</th>`).join("")}</tr></thead><tbody>
      ${rows.map(({ t, o: x }) => `<tr><td class="l">${teamLink(lg, t)}</td><td class="muted">${x.projW != null ? `${Math.round(x.projW)}-${Math.round(x.projW + x.projL) - Math.round(x.projW)}` : ""}</td>${cols.map(([k]) => (k === "playoffs" ? pctCell(x[k], spotTxt(t, x[k])) : pctCell(x[k]))).join("")}</tr>`).join("")}
      </tbody></table></div>`;
  };
  return `<details class="sec" open><summary><h2>Chances de playoff</h2></summary>
    <p class="muted small">ESPN ${kit(lg).odds} · atualizado em ${esc(oddsUpdated(lg))}</p>
    ${state[lg].conferences.map(tbl).join("")}</details>`;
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
  if (x.playoffs != null && (lg === "nfl" || x.playoffs > 0)) f.push(`Playoffs <b>${lg === "cfb" ? (x.playoffs >= 99.95 ? "garantido" : pctTxt(x.playoffs)) : hasSpot(allTeams(lg).find((t) => t.id === String(id))) ? "garantido" : picPct(x.playoffs)}</b>`);
  if (lg === "nfl" && x.div > 0 && x.div < 99.95) f.push(`Divisão <b>${pctTxt(x.div)}</b>`);
  if (x.final > 0) f.push(`${lg === "nfl" ? "Super Bowl" : "Final"} <b>${pctTxt(x.final)}</b>`);
  if (x.title > 0) f.push(`Título <b>${pctTxt(x.title)}</b>`);
  if (!f.length) return "";
  return `<div class="odds-line"><a href="${oddsHref(lg)}">Chances (ESPN ${kit(lg).odds})</a>: ${f.join(" · ")}</div>`;
}
