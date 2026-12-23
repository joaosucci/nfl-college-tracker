/* Temporadas passadas e recordes. */
"use strict";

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
  year = +year || cur - 1;
  if (year >= cur) year = cur - 1;
  const here = location.hash;
  app.innerHTML = `<p class="muted">Carregando a temporada ${year}…</p>`;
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
  app.innerHTML = `${champ}${postHTML}${leadHTML}${standHTML}`;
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
  const seg = "<h1>Recordes</h1>";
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
