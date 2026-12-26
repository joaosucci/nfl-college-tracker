/* Copas de futebol: mata-mata (chave e lista de confrontos), o resumo da fase atual e as temporadas passadas. Serve para toda liga com "cup" em LEAGUES.
   Os jogos vêm de data/schedule-<liga>.json com a fase em "k" (scripts/futebol.py): f1 a f5 e po = fases preliminares, r-1... = grupos ou fase de liga, kp = playoffs antes das oitavas
   (Champions e Sul-Americana), as de CUP_KO, csf e cfin = taça dos que caem cedo no estadual, reb = rebaixamento, ac = playoffs de acesso (Série B).
   Um confronto junta os jogos dos mesmos dois times na mesma fase: cupTies() diz o agregado e quem passou. */
"use strict";

const CUP_KO = ["r16", "qf", "sf", "fin"];
const CUP_CHAINS = [["f1", "f2", "f3", "f4", "f5", "po", "kp", ...CUP_KO], ["csf", "cfin"]];
const CUP_NAMES = { ac: "Playoffs de acesso", csf: "Semifinais", cfin: "Final", f1: "1ª fase", f2: "2ª fase", f3: "3ª fase", f4: "4ª fase", f5: "5ª fase", po: "Fase preliminar", kp: "Playoffs", r16: "Oitavas", qf: "Quartas", sf: "Semifinais", fin: "Final" };
const CUP_OUT = { f1: "Caiu na 1ª fase", f2: "Caiu na 2ª fase", f3: "Caiu na 3ª fase", f4: "Caiu na 4ª fase", f5: "Caiu na 5ª fase", po: "Caiu na fase preliminar", kp: "Caiu nos playoffs", r16: "Caiu nas oitavas", qf: "Caiu nas quartas", sf: "Caiu na semifinal", fin: "Vice-campeão" };
const isCup = (lg) => !!LEAGUES[lg].cup;
const cupName = (lg, k) => `${/^c/.test(k) ? `${LEAGUES[lg].cup.side} · ` : ""}${CUP_NAMES[k]}`;
const isSide = (k) => /^(csf|cfin|reb|x)$/.test(k || ""); // fora do caminho do título
const oneTable = (lg) => scGroups(lg).length === 1; // fase de liga: uma tabela só, no lugar dos grupos
const scGroupName = (name) => { const m = /group (\w+)$/i.exec(name || ""); return m ? `Grupo ${m[1].toUpperCase()}` : name; }; // igual a group_name, em scripts/futebol.py

// ------------------------------------------------------------------ texto do jogo: ida, volta, agregado e pênaltis
const cupLine = (g, pair) => { // "FLU 3 a 2": quem fez mais vem primeiro
  const i = +pair[1] > +pair[0] ? 1 : 0;
  return +pair[0] === +pair[1] ? `${pair[0]} a ${pair[1]}` : `${g.teams[i].abbr} ${pair[i]} a ${pair[1 - i]}`;
};
// first = placar da ida, na ordem dos times deste jogo; agg = agregado da ESPN, para quando a ida não está no calendário
function cupNote(g) {
  if (!g.leg && !g.pens) return "";
  const out = [];
  if (g.leg === 1) out.push("Ida");
  if (g.leg === 2) {
    const total = g.first ? g.teams.map((t, i) => +g.first[i] + (g.state === "pre" ? 0 : +t.score)) : g.agg;
    out.push(`Volta${total ? ` · ${cupLine(g, total)} ${g.state === "pre" ? "na ida" : "no agregado"}` : ""}`);
  }
  if (g.pens) out.push(`${cupLine(g, g.pens)} nos pênaltis`);
  return out.join(" · ");
}
// jogo de copa com o texto em português e o vencedor pelo placar (a ESPN marca quem passou de fase)
function cupGame(lg, g) {
  const best = Math.max(...g.teams.map((t) => +t.score));
  return { ...g, note: cupNote(g), teams: g.teams.map((t) => ({ ...t, winner: g.completed && +t.score === best && g.teams.some((x) => +x.score < best) })) };
}
// "Grupo A · Rodada 3" ou "Quartas"
function cupWeek(lg, g) {
  const group = /^r-/.test(g.k || "") && !oneTable(lg) && teamMap(lg)[g.teams[0].id]?.conference;
  return [group, g.week].filter(Boolean).join(" · ");
}

// ------------------------------------------------------------------ confrontos
/* [{ k, teams: [mandante da ida, visitante], legs: [jogos], goals: [[gols de cada um] por jogo], agg, pens, w: id de quem passou, over }], na ordem das datas.
   Quem passou: primeiro, quem aparece na fase seguinte; depois agregado, pênaltis e o desempate da liga: melhor campanha ou gols fora (regra até 2021).
   O "winner" da ESPN vem errado às vezes. */
function cupTies(games, lg) {
  const { campaign } = LEAGUES[lg].cup || {}, seeds = (id) => { const t = teamMap(lg)[id]; return t && +t.gp ? +t.seed || 0 : 0; };
  const byKey = new Map(), fresh = (id, k) => games.some((g) => g.k === k && g.teams.some((t) => t.id === id));
  const played = new Set(games.map((g) => g.k)), after = (k) => { const c = CUP_CHAINS.find((x) => x.includes(k)) || []; return c.slice(c.indexOf(k) + 1).find((x) => played.has(x)); };
  games.filter((g) => CUP_NAMES[g.k] && g.teams.every(isKnown)).forEach((g) => {
    const key = `${g.k}|${g.teams.map((t) => t.id).sort()}`;
    if (!byKey.has(key)) byKey.set(key, { k: g.k, legs: [] });
    byKey.get(key).legs.push(g);
  });
  return [...byKey.values()].map((t) => {
    t.legs.sort((a, b) => (a.date < b.date ? -1 : 1));
    const home = t.legs[0].teams.find((x) => x.homeAway === "home"), ids = [home.id, t.legs[0].teams.find((x) => x !== home).id];
    t.teams = [home, t.legs[0].teams.find((x) => x !== home)];
    const of = (g, f) => ids.map((id) => f(g.teams.find((x) => x.id === id), g));
    t.goals = t.legs.map((g) => (g.state === "pre" ? null : of(g, (x) => +x.score)));
    const scores = t.goals.filter(Boolean), last = t.legs.at(-1);
    t.agg = scores.length ? [0, 1].map((i) => scores.reduce((a, x) => a + x[i], 0)) : null;
    t.pens = last.pens ? of(last, (x, g) => g.pens[g.teams.indexOf(x)]) : null;
    t.live = t.legs.some(isLiveNow);
    const next = after(t.k), went = next ? ids.filter((id) => fresh(id, next)) : [];
    t.won = last.won; // desistência
    t.why = t.legs.map((g) => g.why).filter(Boolean).join(" · ");
    t.over = !!t.won || went.length === 1 || (t.legs.every((g) => g.completed) && last.leg !== 1); // passou de fase, mesmo com o jogo suspenso
    const away = () => t.legs.reduce((a, g) => of(g, (x) => (x.homeAway === "away" ? +x.score : 0)).map((v, i) => v + a[i]), [0, 0]);
    const best = () => { const [a, b] = ids.map(seeds); return a && b ? [b, a] : [0, 0]; }; // menor posição na tabela = melhor campanha
    const more = ([a, b]) => (a > b ? ids[0] : b > a ? ids[1] : null);
    t.w = !t.over ? null : t.won ? t.won : went.length === 1 ? went[0] : more(t.agg) || (t.pens ? more(t.pens) : more(campaign ? best() : away()));
    if (t.w && !t.why && !t.pens && t.agg && t.agg[0] === t.agg[1]) t.why = campaign ? "Melhor campanha" : "Gols fora de casa";
    return t;
  });
}
const cupHas = (t, id) => t.teams.some((x) => x.id === id);

// ------------------------------------------------------------------ chave
// Começa na primeira fase de CUP_KO que a copa teve: oitavas, quartas ou semifinais.
// order = pares das oitavas na ordem da chave (data/<liga>.json); sem ela, a ordem sai de quem enfrentou quem depois, e a chave só aparece com as semifinais definidas
function cupBracketHTML(lg, ties, order, key) {
  const keys = CUP_KO.slice(Math.max(0, CUP_KO.findIndex((k) => ties.some((t) => t.k === k)))), at = keys.map((k) => ties.filter((t) => t.k === k)), last = keys.length - 1;
  if (last < 1 || !at[0].length || at.some((ts, i) => ts.length > 2 ** (last - i))) return "";
  let top = [];
  if (order?.length === 8 && last === 3) top = order.map(([a, b]) => at[0].find((t) => cupHas(t, a) && cupHas(t, b)) || null);
  if (top.filter(Boolean).length !== at[0].length) {
    if (at[last - 1].length < 2) return "";
    const seen = new Set(), walk = (t, level) => {
      if (seen.has(t)) return;
      seen.add(t);
      if (!level) { top.push(t); return; }
      t.teams.forEach((x) => { const from = at[level - 1].find((y) => cupHas(y, x.id)); if (from) walk(from, level - 1); });
    };
    top = [];
    for (let level = last; level >= 0; level--) at[level].forEach((t) => walk(t, level));
  }
  const side = (t, i) => {
    const x = t.teams[i], now = teamMap(lg)[x.id];
    return { team: { ...x, name: now?.name || x.name, abbr: now?.abbr || (/^[A-Z]{2,3}$/.test(x.abbr) ? x.abbr : fold(x.name).replace(/[^a-z]/g, "").slice(0, 3).toUpperCase()) }, score: t.agg ? t.agg[i] : "", pens: t.pens?.[i], res: t.w ? (t.w === x.id ? "win" : "lose") : "" };
  };
  const cap = (t) => {
    const live = t.legs.find(isLiveNow), next = t.legs.find((g) => g.state === "pre");
    if (live) return `AO VIVO · ${live.status}`;
    const leg = next && { 1: "Ida ", 2: "Volta " }[next.leg];
    return `${leg || ""}${brDate((next || t.legs.at(-1)).date)}`;
  };
  const href = (t) => gameHref(lg, (t.legs.find(isLiveNow) || t.legs.find((g) => g.state === "pre") || t.legs.at(-1)).id);
  // cada nó junta os dois de baixo; o time que veio do de cima fica em cima
  const build = (level, i) => {
    const kids = level ? [build(level - 1, 2 * i), build(level - 1, 2 * i + 1)] : [];
    const from = kids.map((k) => k.ids);
    const t = level ? at[level].find((x) => x.teams.some((y) => from.flat().includes(y.id))) : top[i];
    if (!t) return { ids: from.flat(), match: { a: slot(kids[0]), b: slot(kids[1]), cap: "" }, kids };
    const flip = level > 0 && (from[0].includes(t.teams[1].id) || from[1].includes(t.teams[0].id));
    const [a, b] = flip ? [1, 0] : [0, 1];
    return { ids: t.w ? [t.w] : t.teams.map((x) => x.id), w: t.w && side(t, t.teams.findIndex((x) => x.id === t.w)), match: { a: side(t, a), b: side(t, b), href: href(t), cap: cap(t), live: t.live }, kids };
  };
  const slot = (kid) => (kid?.w ? { team: kid.w.team, score: "" } : { fallback: "A definir" });
  const [left, right] = [build(last - 1, 0), build(last - 1, 1)];
  const f = at[last][0], flip = f && (left.ids.includes(f.teams[1].id) || right.ids.includes(f.teams[0].id));
  const match = f ? { a: side(f, flip ? 1 : 0), b: side(f, flip ? 0 : 1), href: href(f), cap: cap(f), live: f.live } : { a: slot(left), b: slot(right), cap: "" };
  return bracketHTML({ key, plain: true, left, right, final: { match }, heads: ["Oitavas", "Quartas", "Semifinal"].slice(3 - last), finalTitle: "Final" });
}

// ------------------------------------------------------------------ lista de confrontos
function cupTieHTML(lg, t, links = true) {
  const cols = t.legs.length > 1 || t.legs[0].leg ? [0, 1] : [0];
  const next = !t.live && !t.why && t.legs.find((g) => g.state === "pre");
  const row = (i) => {
    const x = t.teams[i], cls = t.w ? (t.w === x.id ? "win" : "lose") : "";
    const team = `${img(x.logo)}<span>${esc(shortName(lg, x))}</span>`;
    const leg = (n) => { const v = t.goals[n]?.[i] ?? "–"; return t.legs[n] && links ? `<a href="${gameHref(lg, t.legs[n].id)}">${v}</a>` : `<span>${v}</span>`; };
    return `<div class="ct-row ${cls}">${teamMap(lg)[x.id] ? `<a class="ct-team" href="#/time/${lg}/${esc(x.id)}">${team}</a>` : `<span class="ct-team">${team}</span>`}${cols.length > 1 ? cols.map(leg).join("") : ""}<b>${t.agg ? t.agg[i] : ""}${t.pens ? `<small>(${t.pens[i]})</small>` : ""}</b></div>`;
  };
  const when = t.why ? esc(t.why) : t.live ? '<span class="live">Ao vivo</span>' : next ? `${{ 1: "Ida · ", 2: "Volta · " }[next.leg] || ""}${esc(next.tbd ? shortDay(dayOf(next.date)) : fmtDate(next.date))}` : "";
  return `<div class="ct${cols.length > 1 ? "" : " one"}">${row(0)}${row(1)}${when ? `<div class="ct-when">${links && !t.why ? `<a href="${gameHref(lg, (next || t.legs.find(isLiveNow)).id)}">${when}</a>` : when}</div>` : ""}</div>`;
}
const cupPhaseHTML = (lg, ties) => `<div class="card ct-list">${ties.some((t) => t.legs.length > 1 || t.legs[0].leg) ? '<div class="ct-head" aria-hidden="true"><span></span><span>Ida</span><span>Volta</span><span>Total</span></div>' : ""}<div class="ct-grid">${ties.map((t) => cupTieHTML(lg, t)).join("")}</div></div>`;
// as fases que já têm confronto definido, da mais nova para a mais velha
function cupListHTML(lg, ties) {
  const phases = [...new Set(ties.map((t) => t.k))].reverse();
  return phases.map((k) => `<h2>${cupName(lg, k)}</h2>${cupPhaseHTML(lg, ties.filter((t) => t.k === k))}`).join("");
}
/* Fase de liga em andamento: como ficaria o mata-mata com a tabela de agora. Pelo regulamento da UEFA, 9º ou 10º pega 23º ou 24º, e assim por diante até
   15º e 16º contra 17º e 18º; o sorteio decide qual dos dois. Quem passa enfrenta a dupla já classificada do outro lado da chave: 7º e 8º, até 1º e 2º. */
function cupForecastHTML(lg) {
  const teams = oneTable(lg) ? scGroups(lg)[0].teams : [];
  if (teams.length !== 36 || !teams.some((t) => +t.gp)) return "";
  const pair = (n) => `<div class="cf-pair">${[n, n + 1].map((i) => `<div><span class="cf-n">${i}º</span>${teamLink(lg, teams[i - 1], `<b>${esc(teams[i - 1].abbr)}</b>`)}</div>`).join("")}</div>`;
  return `<h2>Se a fase de liga acabasse hoje</h2><div class="card cf"><div class="cf-row cf-head"><span>Playoffs</span><span></span><span>Oitavas</span></div>
    ${[9, 11, 13, 15].map((n, i) => `<div class="cf-row">${pair(n)}${pair(32 - n)}${pair(7 - 2 * i)}</div>`).join("")}</div>`;
}
async function renderCup(lg) {
  const here = location.hash;
  if (!schedule.base[lg]) { app.innerHTML = '<p class="muted">Carregando…</p>'; await loadSchedule([lg]); if (location.hash !== here) return; }
  const ties = cupTies(leagueGames(lg), lg);
  const html = ties.length ? `${cupBracketHTML(lg, ties, state[lg].bracket, lg)}${cupListHTML(lg, ties)}` : cupForecastHTML(lg) || '<p class="muted">Os confrontos ainda não foram definidos.</p>';
  if (app.dataset.view === here && renderCup.html === html) return; // atualização automática sem novidade
  app.innerHTML = renderCup.html = html;
  app.dataset.view = here;
  bindBrackets(app);
}

// ------------------------------------------------------------------ resumo da liga e do time
// o quadro da fase em que a copa está: os confrontos dela ou, nos grupos, o grupo dos seus times (ou o do próximo jogo)
function cupHomeCard(lg, card) {
  const games = leagueGames(lg).filter((g) => !isSide(g.k)), now = games.find((g) => g.state !== "post") || games.at(-1);
  if (!now) return "";
  if (/^r-/.test(now.k || "")) {
    if (oneTable(lg)) return ""; // o resumo já mostra a classificação
    const groups = scGroups(lg), mine = groups.filter((c) => c.teams.some((t) => favs.has(lg, t.id))), next = groups.filter((c) => c.teams.some((t) => now.teams.some((x) => x.id === t.id)));
    return card("Grupos", `#/${lg}`, "Todos os grupos", (mine.length ? mine : next).slice(0, 2).map((c) => `<h3 class="ct-group">${esc(c.name)}</h3>${scMiniRows(lg, c.teams)}`).join(""));
  }
  const ties = cupTies(games, lg).filter((t) => t.k === now.k);
  return card(CUP_NAMES[now.k] || "Mata-mata", `#/${lg}/playoffs`, "Mata-mata", ties.length ? `<div class="gl-pad">${ties.slice(0, 8).map((t) => cupTieHTML(lg, t)).join("")}</div>` : "");
}
// até onde o time foi: "Campeão", "Caiu nas quartas" ou ""
function cupRun(lg, id) {
  const ties = cupTies(leagueGames(lg), lg).filter((t) => cupHas(t, id) && !isSide(t.k)), last = ties.at(-1);
  if (!last?.w) return "";
  if (last.w === id) return last.k === "fin" ? "Campeão" : "";
  return CUP_OUT[last.k];
}
const cupPlaced = (lg, t) => (!+t.gp ? "" : oneTable(lg) ? `${t.seed}º · ${t.pts} pts` : `${t.seed}º do ${t.conference}`);
const cupPlace = (lg, t) => [schedule.base[lg] && cupRun(lg, t.id), cupPlaced(lg, t)].filter(Boolean).join(" · ");
const teamGames = (lg, id) => leagueGames(lg).filter((g) => g.completed && g.teams.some((x) => x.id === id));
// campanha inteira, com as fases preliminares e o mata-mata (a classificação só conta os grupos)
function teamRecord(lg, t) {
  if (!isCup(lg) || !schedule.base[lg]) return t.record;
  const n = { V: 0, E: 0, D: 0 }, gs = teamGames(lg, t.id);
  gs.forEach((g) => n[scResult(g, t.id)]++);
  return gs.length ? `${n.V}-${n.E}-${n.D}` : "";
}
function cupFacts(lg, t) {
  const gs = teamGames(lg, t.id), n = teamRecord(lg, t).split("-").map(Number);
  if (!gs.length) return [];
  const sum = (mine) => gs.reduce((a, g) => a + +g.teams.find((x) => (x.id === t.id) === mine).score, 0), gf = sum(true), ga = sum(false);
  const at = (side) => scTally(gs.filter((g) => g.teams.find((x) => x.id === t.id).homeAway === side), t.id);
  return [["Jogos", gs.length], ["Aproveitamento", `${Math.round((100 * (3 * n[0] + n[1])) / (3 * gs.length))}%`], ["Gols feitos", String(gf)], ["Gols sofridos", String(ga)], ["Em casa", at("home")], ["Fora", at("away")]];
}

// ------------------------------------------------------------------ página do jogo: disputa de pênaltis
function cupShootoutHTML(d, home, away) {
  const S = [home, away].map((c) => (d.shootout || []).find((s) => String(s.id) === String(c.team.id))?.shots || []);
  if (!S.some((x) => x.length)) return "";
  const made = S.map((x) => x.filter((k) => k.didScore).length);
  const kick = (k) => (k ? `<span class="so ${k.didScore ? "in" : "out"}">${esc(k.player || "")}</span>` : "<span></span>");
  return `<div class="card so-card"><div class="sc-shead">${[home, away].map((c, i) => `<span>${img(c.team.logos?.[0]?.href || c.team.logo)}<b>${made[i]}</b></span>`).join("<strong>Pênaltis</strong>")}</div>
    ${Array.from({ length: Math.max(...S.map((x) => x.length)) }, (_, i) => `<div class="so-row">${kick(S[0][i])}<i>${i + 1}</i>${kick(S[1][i])}</div>`).join("")}</div>`;
}

// ------------------------------------------------------------------ temporadas passadas
async function renderCupSeason(lg, year) {
  const here = location.hash;
  app.innerHTML = `<p class="muted">Carregando a temporada ${seasonName(lg, year)}…</p>`;
  const { shift, tables } = LEAGUES[lg].cup, espnYear = tables?.[year] ?? (year <= shift ? year - 1 : year); // até "shift", a ESPN chama a temporada pelo ano anterior
  const [past, table] = await settle([load(`cup-${lg}`), espnYear && espn(`${espnStand(lg)}/standings?season=${espnYear}`)]);
  if (location.hash !== here) return;
  const s = past?.seasons?.[year];
  let groups = (table?.children || []).map((c) => ({ name: scGroupName(c.name), teams: c.standings.entries.map(scStandRow).sort((a, b) => a.seed - b.seed) }));
  if (groups.some((c) => c.teams.some((t) => !+t.gp))) groups = []; // tabela que a ESPN não preencheu
  if (new Set(groups.map((c) => c.name)).size < groups.length) groups.forEach((c, i) => { c.name = `Grupo ${"ABCDEFGHIJKL"[i]}`; });
  if (!s && !groups.length) { app.innerHTML = '<p class="muted">Não consegui carregar esta temporada agora.</p>'; return; }
  const ties = s ? cupTies(scheduleGames({ teams: past.teams, weeks: s.weeks }), lg) : [], fin = ties.find((t) => t.k === "fin");
  const champ = fin?.teams.find((t) => t.id === fin.w), vice = fin?.teams.find((t) => t !== champ), now = teamMap(lg);
  const flip = champ === fin?.teams[1], score = fin?.agg && (flip ? [...fin.agg].reverse() : fin.agg), pens = fin?.pens && (flip ? [...fin.pens].reverse() : fin.pens);
  // a zona de cada um é a primeira fase do mata-mata que ele jogou
  const FIRST = { kp: "kp", r16: "oit", qf: "qua", sf: "sem" }, zonesOf = (teams) => Object.fromEntries(teams.map((t, i) => [t.seed || i + 1, FIRST[Object.keys(FIRST).find((k) => ties.some((x) => x.k === k && cupHas(x, t.id)))]]).filter(([, z]) => z));
  app.innerHTML = `${champ ? `<div class="champ card">${img(champ.logo, "", "champ-logo")}<div><div class="rep-tag">Campeão</div><h2>${esc(champ.name)}</h2><div class="muted">${score ? `${score[0]} a ${score[1]} ${pens ? `e ${pens[0]} a ${pens[1]} nos pênaltis ` : ""}contra ${esc(vice.name)}${fin.why ? ` · ${esc(fin.why)}` : ""}` : esc(fin.why)}</div>${s.top ? `<div class="muted">Artilheiro: <b>${esc(s.top[0])}</b>, ${s.top[1]} gols</div>` : ""}</div></div>` : ""}
    ${cupBracketHTML(lg, ties, null, `${lg}-${year}`)}
    ${groups.length ? `<h2>${groups.length > 1 ? "Fase de grupos" : LEAGUES[lg].split ? "Fase de liga" : "1ª fase"}</h2><div class="${groups.length > 1 ? "sc-groups" : ""}">${groups.map((c) => `<div class="card sc-card">${groups.length > 1 ? `<h3>${esc(c.name)}</h3>` : ""}${scTableHTML(lg, c.teams, { zones: zonesOf(c.teams) }).replace(/<a class="team" href="#\/time\/[^/]+\/(\d+)">(.*?)<\/a>/g, (m, id, body) => (now[id] ? m : `<span class="team">${body}</span>`))}</div>`).join("")}</div>` : ""}
    ${ties.length ? cupListHTML(lg, ties) : ""}`;
  bindBrackets(app);
}
