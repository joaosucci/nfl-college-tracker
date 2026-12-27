/* Futebol: classificação com as zonas, página do jogo (lances, escalações no campo e estatísticas), temporadas passadas e o que as páginas comuns usam deste
   esporte. As copas (grupos e mata-mata) acrescentam as páginas de cup.js. */
"use strict";

const dec2 = (v) => (v == null ? "" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 }));
// zonas da tabela: o código vem de data/<liga>.json (scripts/futebol.py)
const ZONES = { ace: "Acesso", pac: "Playoffs de acesso", oit: "Oitavas", kp: "Playoffs", qua: "Quartas", sem: "Semifinais", lib: "Libertadores", lib2: "Pré-Libertadores", sula: "Sul-Americana", ucl: "Champions League", uel: "Europa League", uecl: "Conference League", req: "Quadrangular do rebaixamento", reb: "Rebaixamento" };
const SC_POS = { GOL: "Goleiro", DEF: "Defensor", MEI: "Meio-campista", ATA: "Atacante" };
const SC_POS_EN = { G: "GOL", D: "DEF", M: "MEI", F: "ATA" };
const NAT_PT = { Brazil: "Brasil", Uruguay: "Uruguai", Colombia: "Colômbia", Ecuador: "Equador", Paraguay: "Paraguai", Italy: "Itália", Spain: "Espanha", Ghana: "Gana", Mexico: "México", Monaco: "Mônaco", Morocco: "Marrocos", "Ivory Coast": "Costa do Marfim", Ukraine: "Ucrânia",
  Bolivia: "Bolívia", Guinea: "Guiné", England: "Inglaterra", Netherlands: "Holanda", USA: "Estados Unidos", "United States": "Estados Unidos", Croatia: "Croácia", Denmark: "Dinamarca", "Cape Verde Islands": "Cabo Verde", Panama: "Panamá", Sweden: "Suécia", Cameroon: "Camarões",
  "Congo DR": "RD Congo", France: "França", Germany: "Alemanha", Belgium: "Bélgica", Japan: "Japão", "South Korea": "Coreia do Sul", Switzerland: "Suíça", Norway: "Noruega", Scotland: "Escócia", Wales: "País de Gales", Ireland: "Irlanda", Poland: "Polônia", Turkey: "Turquia",
  "Costa Rica": "Costa Rica", "Dominican Republic": "República Dominicana", Haiti: "Haiti", Canada: "Canadá", Algeria: "Argélia", Tunisia: "Tunísia", Egypt: "Egito", Nigeria: "Nigéria", Serbia: "Sérvia", Austria: "Áustria", Russia: "Rússia", Greece: "Grécia", "Northern Ireland": "Irlanda do Norte", "Republic of Ireland": "Irlanda",
  Czechia: "Tchéquia", Hungary: "Hungria", Türkiye: "Turquia", Slovenia: "Eslovênia", Slovakia: "Eslováquia", "Bosnia and Herzegovina": "Bósnia", Uzbekistan: "Uzbequistão", Gambia: "Gâmbia", Bulgaria: "Bulgária", Iceland: "Islândia", "Burkina Faso": "Burkina Fasso", "New Zealand": "Nova Zelândia", Mozambique: "Moçambique", Albania: "Albânia",
  Australia: "Austrália", Georgia: "Geórgia", Mali: "Mali", Finland: "Finlândia", Romania: "Romênia", "South Africa": "África do Sul", Zimbabwe: "Zimbábue", Kosovo: "Kosovo", "North Macedonia": "Macedônia do Norte", Iran: "Irã", "Saudi Arabia": "Arábia Saudita", Luxembourg: "Luxemburgo", Gabon: "Gabão", "Guinea-Bissau": "Guiné-Bissau",
  Armenia: "Armênia", Libya: "Líbia", Indonesia: "Indonésia", Rwanda: "Ruanda", Mauritania: "Mauritânia", Kazakhstan: "Cazaquistão", Azerbaijan: "Azerbaijão", Guadeloupe: "Guadalupe", "Equatorial Guinea": "Guiné Equatorial", Kenya: "Quênia", Latvia: "Letônia", Lithuania: "Lituânia", Malaysia: "Malásia", Zambia: "Zâmbia" };
const natPT = (s) => { const [, c, u] = /^(.*?)(?: U-?(\d+))?$/.exec(s || ""); return (NAT_PT[c] || c) + (u ? ` sub-${u}` : ""); }; // "Brazil U20" vira "Brasil sub-20"
// nomes que a ESPN corta em 12 letras
const SC_NAMES = { "Portuguesa-R": "Portuguesa-RJ", "Guarating.": "Guaratinguetá", "Gremio Bar.": "Grêmio Barueri", "Duque de Cax": "Duque de Caxias", "Ituiutaba Es": "Ituiutaba" };
const scWDL = (r) => String(r || "").split("-").map(Number); // vitórias, empates e derrotas
const scRecord = (r) => (r ? scWDL(r).map((n, i) => `${n}${"VED"[i]}`).join(" ") : "");
const scStatus = (s) => ({ FT: "Encerrado", F: "Encerrado", AET: "Encerrado (prorrogação)", "FT-Pens": "Encerrado (pênaltis)", "Final - Pen": "Encerrado (pênaltis)", "Final - AET": "Encerrado (prorrogação)", HT: "Intervalo", Halftime: "Intervalo", Postponed: "Adiado", Canceled: "Cancelado", Abandoned: "Suspenso", Suspended: "Suspenso", Delayed: "Atrasado" }[s] || s || "");

SPORT_KIT.fut = {
  homeFirst: true,
  soccer: true,
  leaders: [["g", "Gols"], ["a", "Assistências"], ["ga", "Gols + assist."]],
  boards: [
    { g: "Gols", items: [
      { k: "g", label: "Gols" },
      { k: "ga", label: "Gols + assistências" },
    ] },
    { g: "Criação", items: [{ k: "a", label: "Assistências" }] },
    { g: "Finalizações", items: [
      { k: "sh", label: "Finalizações" },
      { k: "sot", label: "Finalizações no gol" },
    ] },
    { g: "Goleiros", items: [
      { k: "sv", label: "Defesas" },
      { k: "svp", label: "Chutes no gol defendidos", pct: 1, min: (p, lg, games) => (p.gp || 0) >= games / 2 },
    ] },
    { g: "Cartões e faltas", items: [
      { k: "yc", label: "Cartões amarelos" },
      { k: "rc", label: "Cartões vermelhos" },
      { k: "fc", label: "Faltas cometidas" },
      { k: "fs", label: "Faltas sofridas" },
      { k: "off", label: "Impedimentos", m: 1 },
    ] },
    { g: "Presença", items: [{ k: "gp", label: "Jogos" }] },
  ],
  side: { Ataque: ["Gols", "Criação", "Finalizações"], Defesa: ["Goleiros"], Outros: ["Cartões e faltas", "Presença"] },
  cols: {
    off: [["gpg", "Gols/jogo", 1], ["xg", "xG/jogo", 1], ["sh", "Finalizações/jogo", 1], ["sot", "No gol/jogo", 1], ["bc", "Chances claras/jogo", 1], ["poss", "Posse", 1], ["pass", "Passes certos", 1], ["cor", "Escanteios/jogo", 1]],
    def: [["gpg", "Gols sofridos/jogo", -1], ["xg", "xG cedido/jogo", -1], ["cs", "Jogos sem sofrer gol", 1], ["sv", "Defesas/jogo", 1], ["tkl", "Desarmes/jogo", 1], ["int", "Interceptações/jogo", 1], ["fc", "Faltas/jogo", -1], ["yc", "Amarelos", -1], ["rc", "Vermelhos", -1]],
  },
  colNames: ["Melhores ataques", "Melhores defesas"],
  lower: new Set(["yc", "rc", "fc", "off"]),
  val: (b, v) => (b.pct ? `${dec(v)}%` : num(v)),
  line(p) {
    if (!p) return "";
    const s = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : "");
    const gk = p.p === "GOL";
    return [s(p.gp, "jogo", "jogos"), s(p.g, "gol", "gols"), s(p.a, "assistência", "assistências"), gk && s(p.sv, "defesa", "defesas"), gk && s(p.gc, "gol sofrido", "gols sofridos")].filter(Boolean).join(", ");
  },
  score: (p) => (p.gp || 0) * 0.35 + (p.g || 0) * 4 + (p.a || 0) * 3 + (p.sot || 0) * 0.2 + (p.sv || 0) * 0.12,
  highlights(players, id) {
    const best = players.filter((p) => p.t === id && p.gp && p.p !== "GOL").sort((a, b) => this.score(b) - this.score(a)).slice(0, 5);
    const gk = players.filter((p) => p.t === id && p.gp && p.p === "GOL").sort((a, b) => (b.gp || 0) - (a.gp || 0))[0];
    return [["Destaque", [...best, gk].filter(Boolean).map((p) => [p, SC_POS[p.p] || ""])]];
  },
  marks(p) {
    const one = (k, name, many) => [k, `${num(p[k])} ${p[k] === 1 ? name : many}`], games = one("gp", "jogo", "jogos");
    if (p.p === "GOL") return { main: "sv", list: [games, one("sv", "defesa", "defesas"), ["svp", `${dec(p.svp)}% dos chutes defendidos`]] };
    return { main: p.g ? "g" : p.a ? "a" : "gp", list: [...(p.g && p.a ? [] : [games]), one("g", "gol", "gols"), one("a", "assistência", "assistências"), one("sot", "chute no gol", "chutes no gol"), one("sh", "finalização", "finalizações"), one("fs", "falta sofrida", "faltas sofridas")] };
  },
  performers(d, id) {
    const team = (d.rosters || []).find((t) => String(t.team?.id) === id);
    const KEYS = [["g", "totalGoals", "gol", "gols"], ["a", "goalAssists", "assistência", "assistências"], ["sv", "saves", "defesa", "defesas"], ["sh", "totalShots", "finalização", "finalizações"], ["sot", "shotsOnTarget"]];
    return (team ? scRoster(team) : []).filter((x) => (x.starter || x.subbedIn) && x.stats?.length).map((x) => {
      const v = Object.fromEntries(KEYS.map(([k, name]) => { const s = x.stats.find((y) => y.name === name); return [k, +(s?.value ?? s?.displayValue ?? 0)]; }));
      return { id: String(x.athlete.id), n: x.athlete.displayName, w: v.g * 4 + v.a * 3 + v.sot * 0.6 + v.sh * 0.3 + v.sv * 0.6, line: KEYS.filter(([k, , one]) => one && v[k]).map(([k, , one, many]) => `${v[k]} ${v[k] === 1 ? one : many}`).join(", ") };
    }).filter((x) => x.w).sort((a, b) => b.w - a.w).slice(0, 3);
  },
  worth: (g) => {
    if (!g.completed || g.teams.length !== 2) return false;
    const [a, b] = g.teams.map((t) => +t.score);
    return a + b >= 4 && Math.abs(a - b) <= (a + b >= 5 ? 2 : 1);
  },
  arena: "Estádio",
  pos: SC_POS,
  // colunas de números do elenco
  rosterCols: (g) => [["gp", "J", "Jogos"], ...(g === "gk" ? [["sv", "Def", "Defesas"], ["gc", "GS", "Gols sofridos"]] : [["g", "G", "Gols"], ["a", "A", "Assistências"]])],
  posShort: (s) => SC_POS_EN[s] || s || "",
  record: scRecord,
  place: (t, lg) => (isCup(lg) ? cupPlace(lg, t) : +t.gp ? `${t.seed}º · ${t.pts} pts` : ""),
  facts: (t, lg) => {
    if (isCup(lg)) return cupFacts(lg, t);
    const gs = leagueGames(lg).filter((g) => g.completed && g.k !== "ac" && g.teams.some((x) => x.id === t.id));
    const at = (side) => scTally(gs.filter((g) => g.teams.find((x) => x.id === t.id).homeAway === side), t.id);
    const pct = +t.gp ? `${Math.round((100 * t.pts) / (3 * t.gp))}%` : "";
    return [["Aproveitamento", pct], ["Gols feitos", t.pf], ["Gols sofridos", t.pa], ["Saldo", t.diff], ["Em casa", at("home")], ["Fora", at("away")]];
  },
  status: scStatus,
  // jogo do calendário ou do placar, com o texto em português; o adiado volta a ser um jogo por fazer
  game: (g, lg) => {
    const x = /^(Postponed|Adiado)$/.test(g.status) ? { ...g, state: "pre", tbd: true, completed: false, status: "Adiado" } : { ...g, status: scStatus(g.status) };
    return isCup(lg) || x.k === "ac" ? cupGame(lg, x) : x;
  },
  rosterGroups(list) {
    const names = { GOL: "gk", DEF: "def", MEI: "mid", ATA: "fwd" };
    const of = (a) => names[SC_POS_EN[a.position?.abbreviation]] || "mid";
    return Object.values(names).map((k) => ({ position: k, items: list.filter((a) => of(a) === k) }));
  },
  preview: (d, lg, home, away) => scPreviewHTML(d, lg, home, away),
  h2h: (d, lg, home, away, id) => scH2HHTML(d, lg, home, away, id),
  lineups: (d, lg, home, away) => scLineupsHTML(d, lg, home, away),
  flow: (d, lg, home, away) => (LEAGUES[lg].has.plays ? `<div class="mp-host${LEAGUES[lg].has.plays === "all" ? " wait" : ""}"></div>` : "") + scEventsHTML(d, lg, home, away),
  mount: (d, lg, id, home, away, live) => mountShots(d, lg, id, home, away, live),
  box: (d, lg) => scBoxHTML(d, lg),
  homeCard: (lg) => scMiniTable(lg),
  past: (lg, year) => (isCup(lg) ? renderCupSeason(lg, pastYear(lg, year)) : renderSoccerSeason(lg, year)),
};

// ------------------------------------------------------------------ classificação
// "V", "E" ou "D" do time no jogo
const scResult = (g, id) => { const me = g.teams.find((t) => t.id === id), op = g.teams.find((t) => t.id !== id); return +me.score > +op.score ? "V" : +me.score < +op.score ? "D" : "E"; };
function scTally(games, id) {
  const n = { V: 0, E: 0, D: 0 };
  games.forEach((g) => n[scResult(g, id)]++);
  return games.length ? `${n.V}V ${n.E}E ${n.D}D` : "";
}
const scForm = (lg, id, n = 5) => leagueGames(lg).filter((g) => g.completed && g.k !== "ac" && g.teams.some((t) => t.id === id)).slice(-n);
const scFormHTML = (lg, id) => `<span class="sc-form">${scForm(lg, id).map((g) => { const r = scResult(g, id); return `<i class="${r}" title="${g.teams.map((t) => `${esc(t.abbr)} ${esc(t.score)}`).join(" x ")}">${r}</i>`; }).join("")}</span>`;
const scGroups = (lg) => state[lg].conferences;
// antes da primeira rodada a ordem é a alfabética: ninguém está em zona nenhuma
const scZones = (lg) => (scGroups(lg).some((c) => c.teams.some((t) => +t.gp)) ? state[lg].zones || {} : {});
function scTableHTML(lg, teams, { zones = {}, form = null } = {}) {
  return `<div class="scroll"><table class="sc-st"><thead><tr><th class="l">Time</th><th>P</th><th>J</th><th>V</th><th>E</th><th>D</th><th class="hide-sm">GP</th><th class="hide-sm">GC</th><th>SG</th>${form ? `<th class="sc-l5" title="Últimos 5 jogos">Últ. 5</th>` : ""}</tr></thead><tbody>
    ${teams.map((t, i) => `<tr><td class="l"><span class="sc-pos ${zones[t.seed || i + 1] || ""}">${esc(t.seed || i + 1)}</span>${teamLink(lg, t, favs.has(lg, t.id) ? ' <span title="Favorito">★</span>' : "")}</td><td><b>${esc(t.pts)}</b></td><td>${esc(t.gp)}</td><td>${esc(t.w)}</td><td>${esc(t.d)}</td><td>${esc(t.l)}</td><td class="hide-sm">${esc(t.pf)}</td><td class="hide-sm">${esc(t.pa)}</td><td class="${diffCls(t.diff)}">${esc(t.diff)}</td>${form ? `<td>${form(t)}</td>` : ""}</tr>`).join("")}</tbody></table></div>`;
}
function scZonesHTML(zones) {
  const used = Object.keys(ZONES).filter((z) => Object.values(zones).includes(z));
  return used.length ? `<p class="legend sc-zones">${used.map((z) => `<span><i class="${z}"></i>${ZONES[z]}</span>`).join("")}</p>` : "";
}
async function renderSoccer(lg) {
  const here = location.hash;
  if (!schedule.base[lg]) { app.innerHTML = '<p class="muted">Carregando…</p>'; await loadSchedule([lg]); if (location.hash !== here) return; }
  const groups = scGroups(lg), zones = scZones(lg);
  if (!groups.length) { // copa antes do sorteio dos grupos
    const ties = cupTies(leagueGames(lg), lg);
    app.innerHTML = `<p class="lede">Os grupos ainda não foram sorteados.</p>${cupListHTML(lg, ties)}`;
    return;
  }
  app.innerHTML = `<div class="${groups.length > 1 ? "sc-groups" : ""}">${groups.map((c) => `<div class="card sc-card">${groups.length > 1 ? `<h3>${esc(c.name)}</h3>` : ""}${scTableHTML(lg, c.teams, { zones, form: (t) => scFormHTML(lg, t.id) })}</div>`).join("")}</div>${scZonesHTML(zones)}${isCup(lg) ? "" : cupListHTML(lg, cupTies(leagueGames(lg), lg))}`;
}
// resumo da liga: só o topo da tabela
function scMiniTable(lg) {
  const [c] = scGroups(lg);
  const groups = isCup(lg) && (!oneTable(lg) || leagueGames(lg).some((g) => CUP_NAMES[g.k])); // copa: só durante a fase de liga
  return groups || !c?.teams.some((t) => +t.gp) ? "" : scMiniRows(lg, c.teams.slice(0, 5));
}
function scMiniRows(lg, teams) {
  const zones = scZones(lg);
  return `<table class="sc-st sc-mini"><thead><tr><th class="l">Time</th><th>P</th><th>J</th><th>SG</th></tr></thead><tbody>${teams.map((t) => `<tr><td class="l"><span class="sc-pos ${zones[t.seed] || ""}">${esc(t.seed)}</span>${teamLink(lg, t)}</td><td><b>${esc(t.pts)}</b></td><td>${esc(t.gp)}</td><td>${esc(t.diff)}</td></tr>`).join("")}</tbody></table>`;
}

// ------------------------------------------------------------------ dados ao vivo
// o placar da ESPN traz um dia só, na data dos Estados Unidos: pede ontem e hoje. A classificação é pedida pela temporada que está no site,
// porque a ESPN vira o ano semanas antes da primeira rodada.
async function liveSoccer(lg) {
  const day = (n) => new Date(Date.now() - 5 * 36e5 - n * 864e5).toISOString().slice(0, 10).replace(/-/g, "");
  const d = state[lg];
  const [before, today, table] = await settle([espn(`${espnSite(lg)}/scoreboard?dates=${day(1)}`), espn(`${espnSite(lg)}/scoreboard?dates=${day(0)}`), espn(`${espnStand(lg)}/standings?season=${d.season}`)]);
  part(table, (x) => {
    if (!x.children) return; // copa antes do sorteio
    const rows = x.children.map((c, i) => ({ abbr: "", ...d.conferences[i], ...(x.children.length > 1 ? { name: scGroupName(c.name) } : {}), teams: c.standings.entries.map(scStandRow) }));
    if (rows.every((c) => c.teams.length)) d.conferences = rows;
  });
  const got = [before, today].map((x) => part(x, (y) => {
    const byId = Object.fromEntries((d.games || []).map((g) => [g.id, g]));
    (y.events || []).map(jsGame).forEach((g) => (byId[g.id] = g));
    d.games = Object.values(byId);
  }));
  return got.some(Boolean);
}
// a mesma linha que scripts/futebol.py grava
function scStandRow(e) {
  const s = jsStatMap(e);
  const t = jsTeamBrief(e.team);
  return { ...t, short: SC_NAMES[t.short] || t.short, logo: t.logo || "icons/club.svg", seed: s.rank, record: [s.wins, s.ties, s.losses].map((v) => v || "0").join("-"), pts: s.points, gp: s.gamesplayed, w: s.wins, d: s.ties, l: s.losses, pf: s.pointsfor, pa: s.pointsagainst, diff: s.pointdifferential };
}

// ------------------------------------------------------------------ página do jogo: lances
const SC_IC = {
  goal: '<svg class="sc-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="#fff" stroke="#222" stroke-width="1.5"/><path d="M12 7.500l4.3 3.1-1.6 5H9.300l-1.6-5z" fill="#222"/><path d="M12 2.500v5M21 9.500l-4.7 1.100M17.8 19.500l-3.1-3.900M6.2 19.500l3.1-3.900M3 9.500l4.7 1.1" stroke="#222" stroke-width="1.5"/></svg>',
  yellow: '<i class="sc-card-ic y"></i>', red: '<i class="sc-card-ic r"></i>', second: '<i class="sc-card-ic y"></i><i class="sc-card-ic r two"></i>',
  sub: '<svg class="sc-ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 20V5M3.5 9.500L8 5l4.5 4.5" stroke="var(--win)"/><path d="M16 4v15M11.5 14.500L16 19l4.5-4.5" stroke="var(--accent)"/></svg>',
  miss: '<svg class="sc-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M7 7l10 10M17 7L7 17" stroke="var(--accent)" stroke-width="2.5"/></svg>',
};
// lances que contam: gols, cartões, trocas e pênaltis perdidos. O time do gol contra é o que ganhou o gol.
function scEvents(d) {
  return (d.keyEvents || []).filter((e) => !e.shootout).map((e) => {
    const t = e.type?.type || "", who = (e.participants || []).map((p) => ({ id: p.athlete?.id, n: p.athlete?.displayName || "" }));
    const kind = e.scoringPlay ? "goal" : t === "yellow-card" ? "yellow" : t === "red-card" ? (/segundo cart|second yellow/i.test(e.text || "") ? "second" : "red") : t === "substitution" ? "sub" : /^penalty/.test(t) ? "miss" : "";
    return { kind, own: t === "own-goal", pen: /^penalty/.test(t), who, team: e.team?.id, min: e.clock?.displayValue || "", q: e.period?.number || 1, half: t === "halftime" };
  }).filter((e) => (e.kind && e.team) || e.half);
}
function scEventsHTML(d, lg, home, away) {
  const evs = scEvents(d);
  if (!evs.some((e) => e.kind)) {
    // a ESPN acompanhou o jogo e não há lance de gol: o placar foi dado pelos organizadores
    const best = +home.score > +away.score ? home : away, other = best === home ? away : home;
    const given = d.keyEvents?.length && d.header.competitions[0].status.type.completed && +best.score > 0;
    return given ? `<p class="card so-card">${esc(best.team.displayName)} ${esc(best.score)} a ${esc(other.score)}, placar decidido fora de campo.</p>` : cupShootoutHTML(d, home, away);
  }
  let h = 0, a = 0;
  const link = (p) => (p?.id ? `<a href="${playerHref(lg, p.id)}">${esc(p.n)}</a>` : "");
  const rows = evs.map((e) => {
    if (e.half) return `<li class="sc-half">Intervalo · ${h} x ${a}</li>`;
    const isHome = e.team === home.team.id;
    if (e.kind === "goal") { if (isHome) h++; else a++; }
    const [p, q] = e.who;
    const text = e.kind === "goal" ? `<b>${link(p)}</b>${e.own ? " <small>contra</small>" : e.pen ? " <small>pênalti</small>" : q && !e.own ? ` <small>${link(q)}</small>` : ""}`
      : e.kind === "sub" ? `${link(p)}${q ? ` <small>${link(q)}</small>` : ""}` : `${link(p)}${e.kind === "miss" ? " <small>perdeu o pênalti</small>" : ""}`;
    return `<li class="${isHome ? "h" : "a"} ${e.kind}"><span class="sc-min">${esc(e.min)}</span><span class="sc-ics">${SC_IC[e.kind]}</span><span class="sc-what">${text}</span>${e.kind === "goal" ? `<span class="sc-now">${h} x ${a}</span>` : ""}</li>`;
  });
  return `<ol class="card sc-evs">${rows.join("")}</ol>${cupShootoutHTML(d, home, away)}`;
}

// ------------------------------------------------------------------ página do jogo: escalações no campo
// linha do campo pela posição (a ESPN manda o nome em inglês) e o lado, da esquerda (-2) para a direita (2) do time
function scSpot(x) {
  const n = x.position?.name || "", place = +x.formationPlace || 0;
  const line = /Goalkeeper/.test(n) ? 0 : /Defender|Back/.test(n) ? 1 : /Defensive Mid/.test(n) ? 2 : /Attacking Mid/.test(n) ? 4 : n === "Midfielder" ? (place >= 9 ? 5 : 3) : /Midfielder/.test(n) ? 3 : n === "Forward" ? 6 : /Forward|Striker/.test(n) ? 5 : 3;
  const far = /Center/.test(n) ? 1 : 2;
  return { line, side: /Left/.test(n) ? -far : /Right/.test(n) ? far : 0, place };
}
// a ESPN às vezes repete um titular com outro id, sem lugar na formação
function scRoster(team) {
  const all = team.roster || [];
  return all.filter((x) => x.starter).length > 11 ? all.filter((x) => !x.starter || +x.formationPlace) : all;
}
// cor de cada time no jogo; com cores parecidas, o visitante fica cinza
function scColors(lg, home, away) {
  const h = teamColor(lg, home), a = teamColor(lg, away);
  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  if (h[0] !== "#" || a[0] !== "#") return [h, a];
  const [x, y] = [rgb(h), rgb(a)];
  return [h, Math.hypot(...x.map((v, i) => v - y[i])) < 90 ? "#9aa1ab" : a];
}
// titulares em linhas, do goleiro para o ataque; null se não há os 11
function scRows(team) {
  const xi = scRoster(team).filter((x) => x.starter).map((x) => ({ ...x, at: scSpot(x) }));
  if (xi.length !== 11) return null;
  xi.sort((a, b) => a.at.line - b.at.line || a.at.place - b.at.place);
  const sizes = String(team.formation || "").split("-").map(Number);
  let rows = [];
  if (sizes.reduce((a, n) => a + n, 0) === 10) { let i = 1; rows = [[xi[0]], ...sizes.map((n) => xi.slice(i, (i += n)))]; }
  else xi.forEach((x) => { const last = rows.at(-1); if (last?.[0].at.line === x.at.line) last.push(x); else rows.push([x]); });
  rows.forEach((r) => r.sort((a, b) => a.at.side - b.at.side));
  return rows;
}
// o que cada um fez no jogo: { id: { goals, own, assists, yellow, red, out, in } }
function scDeeds(d) {
  const out = {}, of = (p) => (p?.id ? (out[p.id] ||= { goals: 0, own: 0, assists: 0 }) : {});
  scEvents(d).forEach((e) => {
    const [p, q] = e.who;
    if (e.kind === "goal") { if (e.own) of(p).own++; else { of(p).goals++; if (q) of(q).assists++; } }
    else if (e.kind === "yellow") of(p).yellow = true;
    else if (e.kind === "red" || e.kind === "second") of(p).red = e.kind;
    else if (e.kind === "sub") { of(p).in = e.min; of(q).out = e.min; }
  });
  return out;
}
const scMarks = (x = {}) => `${x.goals ? SC_IC.goal.repeat(Math.min(x.goals, 4)) : ""}${x.own ? `<span class="own">${SC_IC.goal}</span>` : ""}${x.red ? SC_IC[x.red] : x.yellow ? SC_IC.yellow : ""}`;
function scLineupsHTML(d, lg, home, away) {
  const T = [home, away].map((c) => (d.rosters || []).find((r) => r.team?.id === c.team.id || r.homeAway === c.homeAway) || {});
  if (!T.some((t) => t.roster?.some((x) => x.starter))) return "";
  const deeds = scDeeds(d), rows = T.map(scRows), colors = scColors(lg, home.team, away.team);
  const short = (a) => (a.displayName.length > 13 ? a.shortName && a.shortName.length < a.displayName.length ? a.shortName : a.displayName.split(" ").slice(-1)[0] : a.displayName);
  const dot = (x) => { const w = deeds[x.athlete.id]; return `<a class="sc-dot" href="${playerHref(lg, x.athlete.id)}"><i>${esc(x.jersey || "")}</i><span class="sc-mk">${scMarks(w)}</span>${w?.out ? `<span class="sc-out">${esc(w.out)}</span>` : ""}<b>${esc(short(x.athlete))}</b></a>`; };
  // o mandante fica em cima, atacando para baixo: a esquerda dele é a direita de quem olha
  const half = (rs, c, top) => {
    const lines = (top ? rs.map((r) => [...r].reverse()) : [...rs].reverse()).map((r) => `<div class="sc-line">${r.map(dot).join("")}</div>`).join("");
    return `<div class="sc-side" style="--tc:${colors[top ? 0 : 1]};--tx:${scInk(colors[top ? 0 : 1])}">${lines}</div>`;
  };
  const head = (t, c) => `<div class="sc-fhead">${img(c.team.logos?.[0]?.href || c.team.logo)}<b>${esc(c.team.shortDisplayName || c.team.displayName)}</b><span>${esc(t.formation || "")}</span></div>`;
  const pitch = rows.every(Boolean) ? `<div class="sc-pitch">${head(T[0], home)}<div class="sc-grass"><svg viewBox="0 0 100 150" preserveAspectRatio="none" aria-hidden="true"><path d="M0 75H100M25 0V20H75V0M38 0V8H62V0M25 150V130H75V150M38 150V142H62V150"/><ellipse cx="50" cy="75" rx="13" ry="13"/></svg>${half(rows[0], home, true)}${half(rows[1], away, false)}</div>${head(T[1], away)}</div>` : "";
  const line = (x) => { const w = deeds[x.athlete.id]; return `<li><span class="n">${esc(x.jersey || "")}</span><a href="${playerHref(lg, x.athlete.id)}">${esc(x.athlete.displayName)}</a><span class="sc-mk">${scMarks(w)}</span>${w?.in ? `<span class="sc-in">${esc(w.in)}</span>` : ""}${w?.out ? `<span class="sc-out">${esc(w.out)}</span>` : ""}</li>`; };
  const minute = (x) => parseFloat(deeds[x.athlete.id]?.in) || 999;
  const bench = T.map((t, i) => {
    const all = scRoster(t), c = [home, away][i];
    const xi = rows[0] && rows[1] ? [] : all.filter((x) => x.starter), sub = all.filter((x) => !x.starter).sort((a, b) => minute(a) - minute(b));
    return `<div class="card sc-bench"><h3>${img(c.team.logos?.[0]?.href || c.team.logo)} ${esc(c.team.shortDisplayName || c.team.displayName)}</h3>${xi.length ? `<h4>Titulares</h4><ul>${xi.map(line).join("")}</ul>` : ""}${sub.length ? `<h4>Reservas</h4><ul>${sub.map(line).join("")}</ul>` : ""}</div>`;
  });
  return `<div class="sc-lineups">${pitch}<div class="sc-benches">${bench.join("")}</div></div>`;
}
// número branco ou preto, o que se lê melhor na cor do time
function scInk(c) {
  const m = /^#(..)(..)(..)$/.exec(c);
  return m && [0.299, 0.587, 0.114].reduce((a, w, i) => a + w * parseInt(m[i + 1], 16), 0) > 150 ? "#111" : "#fff";
}

// ------------------------------------------------------------------ página do jogo: estatísticas
const SC_TEAM = [["possessionPct", "Posse de bola", 1], ["totalShots", "Finalizações"], ["shotsOnTarget", "No gol"], ["blockedShots", "Bloqueadas"], ["wonCorners", "Escanteios"], ["offsides", "Impedimentos"], ["passPct", "Passes certos", 1], ["totalPasses", "Passes"],
  ["accurateCrosses", "Cruzamentos certos"], ["totalTackles", "Desarmes"], ["interceptions", "Interceptações"], ["effectiveClearance", "Cortes"], ["saves", "Defesas"], ["foulsCommitted", "Faltas"], ["yellowCards", "Cartões amarelos"], ["redCards", "Cartões vermelhos"]];
function scBoxHTML(d, lg) {
  const T = [...(d.boxscore?.teams || [])].sort((a, b) => (a.homeAway === "home" ? -1 : 1));
  const stat = (t, k) => {
    const v = (n) => { const x = t.statistics?.find((s) => s.name === n)?.displayValue; return x == null || x === "" ? null : +x; };
    return k === "passPct" ? (v("totalPasses") ? (100 * v("accuratePasses")) / v("totalPasses") : null) : v(k);
  };
  const rows = T.length === 2 ? SC_TEAM.map(([k, label, pct]) => [label, pct, ...T.map((t) => stat(t, k))]).filter(([, , a, b]) => a != null && b != null) : [];
  const colors = T.length === 2 ? scColors(lg, T[0].team, T[1].team) : [];
  const fmt = (v, pct) => (pct ? `${Math.round(v)}%` : num(v));
  const bars = rows.some(([, , a, b]) => a || b) ? `<div class="card sc-stats" style="--hc:${colors[0]};--ac:${colors[1]}"><div class="sc-shead">${T.map((t) => `<span>${img(t.team.logo)}<b>${esc(t.team.abbreviation)}</b></span>`).join("")}</div>
    ${rows.map(([label, pct, a, b]) => `<div class="sc-stat"><b${a > b ? ' class="up"' : ""}>${fmt(a, pct)}</b><span>${label}</span><b${b > a ? ' class="up"' : ""}>${fmt(b, pct)}</b><div class="sc-bar"><i style="width:${a + b ? (100 * a) / (a + b) : 50}%"></i><i style="width:${a + b ? (100 * b) / (a + b) : 50}%"></i></div></div>`).join("")}</div>` : "";
  // jogadores: quem entrou em campo
  const COLS = [["totalGoals", "G", "Gols"], ["goalAssists", "A", "Assistências"], ["totalShots", "Fin", "Finalizações"], ["shotsOnTarget", "Gol", "Finalizações no gol"], ["foulsCommitted", "FC", "Faltas cometidas"], ["foulsSuffered", "FS", "Faltas sofridas"], ["saves", "Def", "Defesas"]];
  const R = [...(d.rosters || [])].sort((a) => (a.homeAway === "home" ? -1 : 1));
  const table = (t) => {
    const on = scRoster(t).filter((x) => (x.starter || x.subbedIn) && x.stats?.length);
    if (!on.length) return "";
    const v = (x, k) => +(x.stats.find((s) => s.name === k)?.value ?? x.stats.find((s) => s.name === k)?.displayValue ?? 0);
    return `<h3 class="bb-team">${img(t.team.logos?.[0]?.href || t.team.logo)} ${esc(t.team.shortDisplayName || t.team.displayName)}</h3><div class="card scroll"><table class="box sc-box"><thead><tr><th class="l">Jogador</th>${COLS.map(([, l, title]) => `<th title="${title}">${l}</th>`).join("")}</tr></thead><tbody>
      ${on.map((x) => `<tr><td class="l"><a href="${playerHref(lg, x.athlete.id)}">${esc(x.athlete.displayName)}</a></td>${COLS.map(([k]) => `<td>${v(x, k) || '<span class="muted">0</span>'}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  };
  const tables = R.map(table).join("");
  const map = LEAGUES[lg].has.plays && (bars || tables) ? '<div class="sm-host"></div>' : ""; // shots.js
  return map + bars + (tables ? `<details class="sec" open><summary><h2>Jogadores</h2></summary>${tables}<p class="legend">Fin: finalizações · Gol: no gol · FC e FS: faltas cometidas e sofridas · Def: defesas</p></details>` : "");
}

// ------------------------------------------------------------------ prévia e confrontos
function scPreviewHTML(d, lg, home, away) {
  const tm = teamMap(lg), ts = state[lg].teamStats || {}, ids = [home.team.id, away.team.id], T = ids.map((id) => tm[id]);
  if (!T.every(Boolean)) return "";
  const top = (id) => (state.players[lg] || []).filter((p) => p.t === id && p.g).sort((a, b) => b.g - a.g)[0];
  const cell = (label, f, best) => {
    const v = ids.map(f);
    if (v.every((x) => x == null || x === "")) return "";
    const win = best && v.every((x) => x != null) && v[0] !== v[1] ? ((best > 0) === (v[0] > v[1]) ? 0 : 1) : -1;
    return `<tr>${[0, 1].map((i) => { const td = `<td class="${win === i ? "win" : ""}">${typeof v[i] === "number" ? dec2(v[i]) : v[i] || "—"}</td>`; return i ? td : `${td}<td class="mid"><div class="cmp-lab">${label}</div></td>`; }).join("")}</tr>`;
  };
  const played = isCup(lg) ? ids.some((id) => scForm(lg, id).length) : T.some((t) => +t.gp);
  const table = !isCup(lg) || (T.every((t) => +t.gp) && T[0].conference === T[1].conference); // posição e pontos só se comparam na mesma tabela
  if (!played) return scH2HHTML(d, lg, home, away, d.header?.id).trim() || '<p class="muted">Sem confrontos recentes entre os dois.</p>'; // primeira rodada: só há o passado para mostrar
  return `<div class="card sc-prev"><div class="sc-shead">${[home, away].map((c) => `<span>${img(c.team.logos?.[0]?.href || c.team.logo)}<b>${esc(c.team.abbreviation)}</b></span>`).join("")}</div><table class="cmp2"><tbody>
    ${played ? (table ? cell("Posição", (id) => `${tm[id].seed}º`) + cell("Pontos", (id) => +tm[id].pts, 1) : isCup(lg) ? cell("Nos grupos", (id) => (+tm[id].gp ? `${tm[id].seed}º do ${tm[id].conference.replace("Grupo ", "")}` : "")) : "") + cell("Últimos 5", (id) => scFormHTML(lg, id)) : ""}
    ${cell("Gols por jogo", (id) => ts[id]?.off?.gpg, 1)}${cell("Gols sofridos por jogo", (id) => ts[id]?.def?.gpg, -1)}${cell("Gols esperados (xG)", (id) => ts[id]?.off?.xg, 1)}${cell("Finalizações por jogo", (id) => ts[id]?.off?.sh, 1)}${cell("Posse de bola (%)", (id) => ts[id]?.off?.poss, 1)}
    ${cell("Artilheiro", (id) => { const p = top(id); return p ? `<a href="${playerHref(lg, p.id)}">${esc(p.n)}</a> <span class="rk">${p.g}</span>` : ""; })}</tbody></table></div>`;
}
function scH2HHTML(d, lg, home, away, id) {
  const H = home.team, A = away.team;
  const evs = (d.seasonseries || []).flatMap((s) => (s.type === "head-to-head" || !s.type ? s.events || [] : [])).filter((e, i, xs) => String(e.id) !== String(id) && e.statusType?.completed && xs.findIndex((x) => x.id === e.id) === i).sort((a, b) => (a.date < b.date ? 1 : -1));
  const n = { h: 0, d: 0, a: 0 };
  const rows = evs.map((e) => {
    const [h, a] = ["home", "away"].map((s) => e.competitors.find((c) => c.homeAway === s));
    const w = +h.score === +a.score ? null : +h.score > +a.score ? h : a;
    n[!w ? "d" : w.team.id === H.id ? "h" : "a"]++;
    const side = (c) => `<span class="gr-team${w && w !== c ? " lose" : ""}">${img(c.team.logo)}<span>${esc(c.team.displayName)}</span></span>`;
    return `<a class="gr sc-h2h" href="${gameHref(lg, e.id)}"><span class="gr-when"><span>${new Date(e.date).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "2-digit" })}</span></span><div class="gr-teams">${side(h)}${side(a)}</div><div class="gr-score"><span class="${w === a ? "lose" : ""}">${esc(h.score)}</span><span class="${w === h ? "lose" : ""}">${esc(a.score)}</span></div></a>`;
  });
  const last = (t) => `<div class="card gl"><div class="gl-head">${img(t.logos?.[0]?.href || t.logo)}<b>${esc(t.shortDisplayName || t.displayName)}</b>${scFormHTML(lg, t.id)}</div><div class="gl-list">${scForm(lg, t.id).reverse().map((g) => gameRow(lg, g, true)).join("")}</div></div>`;
  return `${evs.length ? `<h2>Entre eles</h2><div class="card gl"><div class="sc-sum"><span><b>${n.h}</b>${esc(H.abbreviation)}</span><span><b>${n.d}</b>empate${n.d === 1 ? "" : "s"}</span><span><b>${n.a}</b>${esc(A.abbreviation)}</span></div><div class="gl-list">${rows.join("")}</div></div>` : ""}
    ${scForm(lg, H.id).length || scForm(lg, A.id).length ? `<h2>Últimos 5 jogos</h2><div class="grid two">${last(H)}${last(A)}</div>` : ""}`;
}

// ------------------------------------------------------------------ temporadas passadas
// classificação somada pelos jogos: pontos, vitórias, saldo e gols feitos
function scTableFrom(games, teams) {
  const rows = teams.map((t) => {
    const own = games.filter((g) => g.teams.some((x) => x.id === t.id)), n = { V: 0, E: 0, D: 0 };
    let pf = 0, pa = 0;
    own.forEach((g) => { n[scResult(g, t.id)]++; g.teams.forEach((x) => { if (x.id === t.id) pf += +x.score; else pa += +x.score; }); });
    return { ...t, pts: 3 * n.V + n.E, gp: own.length, w: n.V, d: n.E, l: n.D, pf, pa, diff: pf > pa ? `+${pf - pa}` : pf - pa, record: `${n.V}-${n.E}-${n.D}` };
  });
  return rows.sort((a, b) => b.pts - a.pts || b.w - a.w || b.diff - a.diff || b.pf - a.pf).map((t, i) => ({ ...t, seed: i + 1 }));
}
async function renderSoccerSeason(lg, year) {
  year = pastYear(lg, year);
  const here = location.hash;
  app.innerHTML = `<p class="muted">Carregando a temporada ${seasonName(lg, year)}…</p>`;
  const [table, stats] = await settle([espn(`${espnStand(lg)}/standings?season=${year}`), espn(`${espnSite(lg)}/statistics?season=${year}`)]);
  if (location.hash !== here) return;
  let groups = (table?.children || []).map((c) => ({ name: c.name, teams: c.standings.entries.map(scStandRow).sort((a, b) => a.seed - b.seed) }));
  if (groups.length === 1 && +groups[0].teams[0].gp < groups[0].teams.length) { // a ESPN parou no começo (Série B de 2011): a tabela sai dos jogos
    const all = await espn(`${espnSite(lg)}/scoreboard?dates=${year}&limit=1000`).catch(() => null);
    if (location.hash !== here) return;
    if (all?.events) groups = [{ ...groups[0], teams: scTableFrom(all.events.map(jsGame).filter((g) => g.completed), groups[0].teams) }];
  }
  if (!groups.length) { app.innerHTML = '<p class="muted">Não consegui carregar esta temporada agora.</p>'; return; }
  const champ = groups.length === 1 && !LEAGUES[lg].noChamp?.includes(year) && groups[0].teams[0];
  // a página do time e a do jogador são da temporada atual: só leva até elas quem ainda está no site
  const now = teamMap(lg);
  const LABEL = { goalsLeaders: "Gols", assistsLeaders: "Assistências" };
  const leaders = (LEAGUES[lg].noLeaders?.includes(year) ? [] : stats?.stats || []).filter((s) => LABEL[s.name] && s.leaders?.[0]?.value).map((s) => `<div class="card"><h3>${LABEL[s.name]}</h3><ol class="lead-list">${s.leaders.slice(0, 5).map((r) => `<li><a href="${playerHref(lg, r.athlete.id)}">${esc(r.athlete.displayName)}</a> <span class="muted small">${esc(r.athlete.team?.shortDisplayName || r.athlete.team?.displayName || "")}</span> <b>${num(r.value)}</b></li>`).join("")}</ol></div>`).join("");
  app.innerHTML = `${champ ? `<div class="champ card">${img(champ.logo, "", "champ-logo")}<div><div class="rep-tag">Campeão</div><h2>${esc(champ.name)}</h2><div class="muted">${esc(champ.pts)} pontos · ${scRecord(champ.record)}</div></div></div>` : ""}
    ${leaders ? `<div class="grid two">${leaders}</div>` : ""}
    <h2>Classificação final</h2>${groups.map((c) => `<div class="card sc-card">${groups.length > 1 ? `<h3>${esc(c.name)}</h3>` : ""}${scTableHTML(lg, c.teams).replace(/<a class="team" href="#\/time\/[^/]+\/(\d+)">(.*?)<\/a>/g, (m, id, body) => (now[id] ? m : `<span class="team">${body}</span>`))}</div>`).join("")}`;
}

// ------------------------------------------------------------------ página do jogador
const SC_LOG = { G: ["G", "Gols"], A: ["A", "Assistências"], SHOT: ["Fin", "Finalizações"], SOG: ["Gol", "Finalizações no gol"], FC: ["FC", "Faltas cometidas"], FA: ["FS", "Faltas sofridas"], OFF: ["Imp", "Impedimentos"], YC: ["CA", "Cartões amarelos"], RC: ["CV", "Cartões vermelhos"], SV: ["Def", "Defesas"], GA: ["GS", "Gols sofridos"], CS: ["SG", "Jogos sem sofrer gol"], W: ["V", "Vitórias"], D: ["E", "Empates"], L: ["D", "Derrotas"] };
// A ESPN escreve o placar com o vencedor primeiro e trata o clube atual como o de sempre: aqui os gols do time dele vêm antes e, no jogo contra o ex-clube, vale onde ele estava.
function scLogSide(lg, p, ev) {
  if (ev.homeTeamScore == null || ev.homeTeamScore === "") return null;
  const day = String(ev.gameDate).slice(0, 10), sides = [String(ev.homeTeamId), String(ev.awayTeamId)];
  const then = (p?.c || []).filter((c) => sides.includes(c[0]) && day >= c[1] && day <= c[2])[0];
  const me = then?.[0] || String(ev.team?.id), home = me === sides[0], other = home ? sides[1] : sides[0];
  const f = +(home ? ev.homeTeamScore : ev.awayTeamScore), a = +(home ? ev.awayTeamScore : ev.homeTeamScore);
  const t = teamMap(lg)[other];
  return { atVs: home ? "vs" : "@", score: `${f}-${a}`, gameResult: f > a ? "W" : f < a ? "L" : "D", ...(t ? { opp: { logo: t.logo, abbreviation: t.abbr } } : {}) };
}
function scSeasonHTML(lg, p) {
  if (!p) return "";
  const gk = p.p === "GOL";
  const list = [["Jogos", p.gp], ["Titular", (p.gp || 0) - (p.sub || 0)], ["Gols", p.g], ["Assistências", p.a], ...(gk ? [["Defesas", p.sv], ["Gols sofridos", p.gc], ["Chutes defendidos", p.svp && `${dec(p.svp)}%`]] : [["Finalizações", p.sh], ["No gol", p.sot]]), ["Faltas sofridas", p.fs], ["Faltas cometidas", p.fc], ["Amarelos", p.yc], ["Vermelhos", p.rc]];
  return p.gp ? `<h2>Temporada ${seasonName(lg, state[lg].season)}</h2><div class="card team-facts"><div class="facts">${list.filter(([, v]) => v).map(([k, v]) => `<div class="fact"><b>${esc(v)}</b><span>${k}</span></div>`).join("")}</div>${(p.c || []).length ? `<ul class="sc-clubs sc-split">${p.c.map(([t, , , gp, g, a]) => `<li>${teamLink(lg, teamMap(lg)[t] || { id: t, short: "" })}<span class="muted small">${[[gp, "jogo", "jogos"], [g, "gol", "gols"], [a, "assistência", "assistências"]].filter(([n]) => n).map(([n, one, more]) => `${n} ${n === 1 ? one : more}`).join(", ")}</span></li>`).join("")}</ul>` : ""}</div>` : "";
}
// clubes e seleções por onde passou, do mais novo para o mais velho; "2019-2022, 2025-CURRENT" vira "2019 a 2022, desde 2025"
async function fillClubs(lg, id, here) {
  const d = await espn(`${espnWeb(lg)}/athletes/${encodeURIComponent(id)}/bio`).catch(() => null);
  const el = document.getElementById("clubs");
  if (!el || location.hash !== here || !d?.teamHistory?.length) return;
  const span = (s) => { const [a, b] = s.trim().split("-"); return b === "CURRENT" ? `desde ${a}` : !b || a === b ? a : `${a} a ${b}`; };
  const country = (t) => /\/countries\//.test(t.logo || "");
  const end = (t) => (/CURRENT/.test(t.seasons) ? 9999 : Math.max(...(String(t.seasons).match(/\d{4}/g) || [0]).map(Number)));
  const block = (title, xs) => (xs.length ? `<div class="card"><h3>${title}</h3><ul class="sc-clubs">${xs.sort((a, b) => end(b) - end(a)).map((t) => { const body = `${img(t.logo)}<b>${esc(country(t) ? natPT(t.displayName) : t.displayName)}</b><span class="muted small">${esc([...new Set(String(t.seasons || "").split(",").map(span))].join(", "))}</span>`; return `<li>${teamMap(lg)[t.id] ? `<a href="#/time/${lg}/${esc(t.id)}">${body}</a>` : `<span>${body}</span>`}</li>`; }).join("")}</ul></div>` : "");
  el.innerHTML = `<h2>Carreira</h2><div class="grid two">${block("Clubes", d.teamHistory.filter((t) => !country(t)))}${block("Seleção", d.teamHistory.filter(country))}</div>`;
}

// ------------------------------------------------------------------ transferências
// Linhas de data/transfers-<liga>.json, escritas por scripts/update_transfers.py (os campos estão explicados lá).
const TF_KINDS = { compra: "Contratações", emprestimo: "Empréstimos", livre: "Sem custo", fim: "Fim de contrato", volta: "Voltas de empréstimo" };
const TF_LABEL = { emprestimo: "Empréstimo", livre: "Sem custo", fim: "Fim de contrato", volta: "Retorno" };
const marketSearch = (name) => `https://www.transfermarkt.com.br/schnellsuche/ergebnis/schnellsuche?query=${encodeURIComponent(name)}`;
// "€ 10,2 mi" em dólares, para ordenar valores de moedas diferentes
function feeUsd(v, rates) {
  const m = /^(US\$|R\$|€|£) ([\d,]+) (mi|mil)$/.exec(v || "");
  if (!m) return 0;
  const cur = { US$: "USD", R$: "BRL", "€": "EUR", "£": "GBP" }[m[1]];
  return (+m[2].replace(",", ".") * (m[3] === "mi" ? 1e6 : 1e3)) / (rates?.[cur] || { USD: 1, BRL: 5.5, EUR: 0.9, GBP: 0.78 }[cur]);
}
function transferRow(lg, r) {
  const tm = teamMap(lg);
  const logo = (id, name, c) => {
    if (tm[id]) return txLogo(tm[id], lg);
    const flag = c ? `https://a.espncdn.com/i/teamlogos/countries/500/${encodeURIComponent(c)}.png` : "";
    return `<span class="tx-logo${flag ? " tf-flag" : " tx-nologo"}" title="${esc(name || "Sem clube")}">${flag ? img(flag, name) : ""}</span>`;
  };
  const label = r.v || TF_LABEL[r.k] || "";
  const sub = [r.p, r.f ? `ex-${r.f}` : ""].filter(Boolean).join(" · ");
  return `<div class="tx-row">${logo(r.fi, r.f, r.fc)}${shot(lg, r.id, r.n)}
    <span class="tx-who"><b>${r.id ? `<a href="${playerHref(lg, r.id)}">${esc(r.n)}</a>` : esc(r.n)}</b><span class="muted small">${esc(sub)}</span></span>
    <span class="tx-to"><span>${esc(r.t || "Sem clube")}${label ? `<small class="${r.v ? "fee" : "muted"}">${esc(label)}${r.v && r.k === "emprestimo" ? " (empréstimo)" : ""}</small>` : ""}</span>${logo(r.ti, r.t, r.tc)}</span></div>`;
}
async function renderTransfers(lg, team) {
  const st = (state.transfers = state.transfers || {})[lg] = state.transfers[lg] || { rows: null, kind: "all", sort: "new" };
  const here = location.hash, STEP = 60;
  const teams = [...allTeams(lg)].sort((a, b) => a.short.localeCompare(b.short)), tm = teamMap(lg);
  const mine = favs.of(lg).filter((id) => tm[id]);
  let cur = team === "meus" && mine.length ? "meus" : tm[team] ? team : "all", want = STEP;
  if (cur === "all" && /^(in|out)$/.test(st.kind)) st.kind = "all";
  const opt = (v, label, on) => `<option value="${esc(v)}" ${v === on ? "selected" : ""}>${esc(label)}</option>`;
  const kinds = () => `${opt("all", "Todos os tipos", st.kind)}${cur === "all" ? "" : opt("in", "Chegadas", st.kind) + opt("out", "Saídas", st.kind)}${Object.entries(TF_KINDS).map(([k, l]) => opt(k, l, st.kind)).join("")}`;
  app.innerHTML = `<div class="seg" id="tf-sort"><button data-s="new">Mais recentes</button><button data-s="fee">Mais caras</button></div>
    <div class="tx-filters">
      <select id="tx-type" aria-label="Tipo">${kinds()}</select>
      <select id="tx-team" aria-label="Time">${opt("all", "Todos os times", cur)}${mine.length ? opt("meus", "Meus times", cur) : ""}${teams.map((t) => opt(t.id, t.short, cur)).join("")}</select>
    </div>
    <div id="tx-list"><p class="muted">Carregando…</p></div>
    <button class="btn tx-more" id="tx-more" hidden>Mostrar mais</button>
    <a class="btn tf-market" id="tf-market" target="_blank" rel="noopener"></a>`;
  const $ = (id) => document.getElementById(id);
  function draw() {
    const ids = cur === "all" ? null : cur === "meus" ? mine : [cur];
    let rows = st.rows.filter((r) => !ids || (st.kind !== "out" && ids.includes(r.ti)) || (st.kind !== "in" && ids.includes(r.fi)));
    if (TF_KINDS[st.kind]) rows = rows.filter((r) => r.k === st.kind);
    if (st.sort === "fee") rows = rows.filter((r) => r.v).sort((a, b) => feeUsd(b.v, state.rates) - feeUsd(a.v, state.rates));
    const shown = rows.slice(0, want);
    if (st.sort === "fee") $("tx-list").innerHTML = shown.length ? `<div class="card tx-day">${shown.map((r) => transferRow(lg, r)).join("")}</div>` : "";
    else {
      const days = new Map();
      for (const r of shown) (days.get(r.d) || days.set(r.d, []).get(r.d)).push(r);
      $("tx-list").innerHTML = [...days].map(([day, xs]) => `<h3 class="day">${day ? esc(txDay(day)) : "Sem data"}</h3><div class="card tx-day">${xs.map((r) => transferRow(lg, r)).join("")}</div>`).join("");
    }
    if (!shown.length) $("tx-list").innerHTML = '<p class="muted">Nenhuma transferência com esse filtro.</p>';
    $("tx-more").hidden = rows.length <= want;
    $("tf-sort").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.s === st.sort));
    $("tf-market").href = tm[cur] ? marketSearch(tm[cur].name) : LEAGUES[lg].market;
    $("tf-market").textContent = `${tm[cur] ? tm[cur].short : LG_NAME[lg]} no Transfermarkt`;
  }
  try {
    const [d] = await Promise.all([st.rows ? null : load(`transfers-${lg}`), state.rates ? null : load("rates").then((r) => { state.rates = r; }).catch(() => null)]);
    if (d) st.rows = d.rows;
  } catch (e) {
    if (location.hash === here) $("tx-list").innerHTML = '<p class="muted">Não consegui carregar as transferências agora.</p>';
    return;
  }
  if (location.hash !== here) return;
  $("tf-sort").addEventListener("click", (e) => { const s = e.target.dataset?.s; if (s) { st.sort = s; want = STEP; draw(); } });
  $("tx-type").addEventListener("change", (e) => { st.kind = e.target.value; want = STEP; draw(); });
  $("tx-team").addEventListener("change", (e) => {
    cur = e.target.value;
    if (cur === "all" && /^(in|out)$/.test(st.kind)) st.kind = "all";
    want = STEP;
    $("tx-type").innerHTML = kinds();
    history.replaceState(history.state, "", `${txHref("transferencias", lg)}${cur === "all" ? "" : `/${cur}`}`);
    draw();
  });
  $("tx-more").addEventListener("click", () => { want += STEP; draw(); });
  draw();
}
