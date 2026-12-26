/* Dados ao vivo da ESPN (uma função por liga, em LIVE): placar, classificação, estatística dos jogos em andamento e botão Atualizar. */
"use strict";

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
  if (LEAGUES[lg].sport !== "fa") return [];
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
  await loadBoxes(lg, missing);
  state.players[lg] = withLiveStats(lg, state.basePlayers[lg]);
}
// põe em boxCache o box score de cada jogo; o que já acabou é baixado uma vez só
async function loadBoxes(lg, games) {
  // num sábado de college são dezenas de jogos: quanto mais jogos, mais espaçado
  const wait = Math.max(50e3, games.length * 8e3);
  const due = games.filter((g) => {
    const c = boxCache[g.id];
    return !c || (c.state !== "post" && Date.now() - c.at > wait);
  });
  for (let i = 0; i < due.length; i += 6) {
    await Promise.all(due.slice(i, i + 6).map(async (g) => {
      try {
        const d = await espn(`${espnSite(lg)}/summary?event=${encodeURIComponent(g.id)}`);
        boxCache[g.id] = { at: Date.now(), state: d.header?.competitions?.[0]?.status?.type?.state, d: { boxscore: { players: d.boxscore?.players }, scoringPlays: d.scoringPlays, scores: d.header?.competitions?.[0]?.competitors?.map((c) => [String(c.id), +c.score || 0]) } };
      } catch (e) { /* tenta de novo na próxima */ }
    }));
  }
}
// atualiza os totais e, se a tela de estatísticas estiver aberta, só os números que mudaram
async function updateLiveStats() {
  const lg = state.statsLg;
  await refreshLiveStats(lg);
  if (state.statsLg === lg && document.getElementById("boards")?.dataset.lg === lg) drawBoards(lg);
}

// ------------------------------------------------------------------ atualização na hora (direto da ESPN)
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
  // copa: ida ou volta, agregado e pênaltis (quem usa é cup.js)
  const both = (k) => (comp.competitors.every((c) => c[k] != null) ? comp.competitors.map((c) => +c[k]) : null), pens = both("shootoutScore");
  const cup = comp.leg || pens?.some(Boolean) ? { leg: comp.leg?.value || null, agg: both("aggregateScore"), pens: pens?.some(Boolean) ? pens : null } : {};
  return {
    ...cup, id: ev.id, date: ev.date, name: ev.shortName, note: notes[0] || null, season: ev.season?.type,
    status: type.shortDetail, state: type.state, broadcast: b, completed: !!type.completed, tbd: comp.timeValid === false, venue: comp.venue?.fullName,
    teams: comp.competitors.map((c) => ({
      id: /^TBD/.test(c.team?.displayName || "") ? "-1" : String(c.team?.id), abbr: c.team?.abbreviation, name: c.team?.displayName, logo: c.team?.logo,
      score: c.score, ls: (c.linescores || []).map((x) => x.value), winner: !!c.winner, homeAway: c.homeAway, rank: c.curatedRank?.current,
      record: (c.records || []).find((x) => x.type === "total")?.summary,
    })),
  };
}
// a ESPN só devolve a semana atual da NFL; a seguinte é pedida à parte
async function nflNextWeek(sb) {
  const type = sb.season?.type, w = sb.week?.number;
  if (!w || (type !== 2 && type !== 3) || (type === 3 && w >= 4)) return [];
  const [t, n] = type === 2 ? (w < 18 ? [2, w + 1] : [3, 1]) : [3, w + 1];
  return (await espn(`${espnSite("nfl")}/scoreboard?seasontype=${t}&week=${n}`)).events || [];
}
// Cada parte vale sozinha: se a ESPN falhar numa (rankings, por exemplo), as outras atualizam e ela fica como estava.
const settle = async (list) => (await Promise.allSettled(list)).map((r) => (r.status === "fulfilled" ? r.value : null));
function part(data, apply) {
  if (!data) return false;
  try { apply(data); return true; } catch (e) { console.error(e); return false; }
}
// Quem busca placar, classificação e o que mais a liga tiver. Liga nova: uma função aqui, que devolve true se o placar chegou.
const LIVE = {
  async nfl() {
    const now = espn(boardUrl("nfl"));
    const [board, next, table] = await settle([now, now.then(nflNextWeek), espn(`${espnStand("nfl")}/standings?level=3`)]);
    const d = state.nfl;
    part(table, (x) => {
      d.conferences = x.children.map((conf) => {
        const divisions = conf.children.map((dv) => ({ name: dv.name, abbr: dv.abbreviation, teams: dv.standings.entries.map(jsStandingRow) }));
        const seeds = divisions.flatMap((v) => v.teams).filter((t) => /^\d+$/.test(t.seed || "") && +t.seed <= 7).sort((a, b) => +a.seed - +b.seed);
        return { name: conf.name, abbr: conf.abbreviation, divisions, seeds };
      });
    });
    return part(board, (x) => {
      const games = (x.events || []).map(jsGame), ids = new Set(games.map((g) => g.id));
      // se a semana seguinte falhar, fica com a que já estava na tela
      const later = next ? next.map(jsGame) : (d.games || []).filter((g) => g.state === "pre");
      d.games = [...games, ...later.filter((g) => !ids.has(g.id))];
      d.week = x.week?.number ?? d.week;
      if (x.season?.type === 3) {
        const byId = Object.fromEntries((d.playoffGames || []).map((g) => [g.id, g]));
        d.games.forEach((g) => (byId[g.id] = { ...byId[g.id], ...g }));
        d.playoffGames = Object.values(byId);
      }
    });
  },
  async cfb() {
    const now = espn(boardUrl("cfb"));
    const [board, post, table, polls] = await settle([
      now,
      // na época dos bowls, o placar da semana já é o da pós-temporada
      now.catch(() => null).then((x) => (x?.season?.type === 3 ? x : espn(`${boardUrl("cfb")}&seasontype=3`))),
      espn(`${espnStand("cfb")}/standings?group=80&level=3`),
      espn(`${espnSite("cfb")}/rankings`),
    ]);
    const d = state.cfb;
    part(post, (x) => {
      d.postGames = (x.events || []).map(jsGame);
      d.cfpGames = d.postGames.filter((g) => g.note && g.note.includes("Playoff"));
    });
    part(table, (x) => {
      const confs = [];
      const collect = (node) => {
        if (node.standings?.entries?.length) confs.push({ name: node.name, abbr: node.abbreviation, teams: node.standings.entries.map(jsStandingRow) });
        (node.children || []).forEach(collect);
      };
      (x.children || []).forEach(collect);
      if (confs.length) d.conferences = sortConfs(confs);
    });
    part(polls, (x) => {
      const rankings = {};
      for (const r of x.rankings || []) {
        rankings[r.type] = {
          name: r.name, headline: r.headline,
          teams: (r.ranks || []).map((y) => ({ rank: y.current, previous: y.previous, record: y.recordSummary, ...jsTeamBrief(y.team) })),
        };
      }
      if (Object.keys(rankings).length) d.rankings = rankings;
    });
    return part(board, (x) => { d.games = (x.events || []).map(jsGame); });
  },
  async nba() {
    // o placar da ESPN traz um dia só, na data dos Estados Unidos: pede ontem e hoje
    const day = (n) => new Date(Date.now() - 5 * 36e5 - n * 864e5).toISOString().slice(0, 10).replace(/-/g, "");
    const [before, today, table] = await settle([espn(`${espnSite("nba")}/scoreboard?dates=${day(1)}`), espn(`${espnSite("nba")}/scoreboard?dates=${day(0)}`), espn(`${espnStand("nba")}/standings?level=3`)]);
    const d = state.nba;
    part(table, (x) => {
      const row = (e) => {
        const s = jsStatMap(e);
        return { ...jsStandingRow(e), record: s.total || `${s.wins}-${s.losses}`, pf: s.avgpointsfor, pa: s.avgpointsagainst, diff: s.differential, l10: s.lasttengames };
      };
      d.conferences = x.children.map((c) => ({ name: c.name, abbr: c.abbreviation, divisions: c.children.map((v) => ({ name: v.name, abbr: v.abbreviation, teams: v.standings.entries.map(row) })) }));
    });
    // dia que falhou fica como estava
    const got = [before, today].map((x) => part(x, (y) => {
      const byId = Object.fromEntries((d.games || []).map((g) => [g.id, g]));
      (y.events || []).map(jsGame).forEach((g) => (byId[g.id] = g));
      d.games = Object.values(byId);
    }));
    return got.some(Boolean);
  },
  ...Object.fromEntries(leaguesOf("fut").map((lg) => [lg, () => liveSoccer(lg)])),
  // o placar da ESPN traz só o evento em andamento ou o próximo
  async ufc() { const [board] = await settle([espn(boardUrl("ufc"))]); return part(board, (x) => { state.ufc.games = mmaBoard(x); }); },
  async f1() { const [board] = await settle([espn(boardUrl("f1"))]); return part(board, f1Merge); },
  ten: () => tnLive(),
};
async function refreshLive() {
  const ok = await settle(loadedLeagues().filter((lg) => LIVE[lg]).map((lg) => LIVE[lg]()));
  normalize();
  // sem nenhum placar, a página continua dizendo de quando são os dados
  if (!ok.some(Boolean)) throw new Error("ESPN sem placar");
  state.rosters = {};
  state.liveAt = state.fullAt = new Date();
}
// Entre uma atualização completa e outra, só o placar das ligas com jogo acontecendo ou na hora de começar.
// Classificação e rankings pesam 5 vezes mais e só mudam quando um jogo acaba. Devolve true se algum acabou.
const isOn = (g) => g.state === "in" || (g.state === "pre" && !g.tbd && Math.abs(Date.now() - new Date(g.date) - 30 * 60e3) < 32 * 60e3);
async function refreshScores() {
  const on = loadedLeagues().filter((lg) => LEAGUES[lg].games().some(isOn));
  const got = await Promise.allSettled(on.map((lg) => espn(boardUrl(lg))));
  if (!got.some((r) => r.status === "fulfilled")) throw new Error("ESPN sem placar");
  let ended = false;
  got.forEach((r, i) => {
    if (r.status !== "fulfilled") return;
    const d = state[on[i]], fresh = Object.fromEntries((solo(on[i])?.fromBoard ? solo(on[i]).fromBoard(r.value) : (r.value.events || []).map(jsGame)).map((g) => [g.id, g]));
    for (const k of ["games", "playoffGames", "postGames", "cfpGames"]) {
      d[k] = d[k]?.map((g) => {
        const n = fresh[g.id];
        if (n?.completed && !g.completed) ended = true;
        return n ? { ...g, ...n } : g;
      });
    }
  });
  state.liveAt = new Date();
  return ended;
}

function showUpdated() {
  const el = document.getElementById("updated");
  if (state.liveAt) el.textContent = `Atualizado às ${state.liveAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}, direto da ESPN`;
  else {
    const up = loadedLeagues().map((lg) => state[lg].updated).find(Boolean);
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
  document.body.classList.remove("reloading");
  setTimeout(() => { btn.disabled = false; btn.textContent = "Atualizar"; }, 1500);
}
async function onRefreshClick() {
  const btn = document.getElementById("refresh");
  btn.disabled = true;
  btn.textContent = "Atualizando…";
  document.body.classList.add("reloading");
  const again = (url) => fetch(url, { cache: "reload", signal: AbortSignal.timeout(15000) });
  try {
    // sem internet, para aqui e continua com a versão aberta
    const page = await again(location.pathname);
    if (!page.ok) throw new Error(`O site respondeu ${page.status}`);
    const doc = new DOMParser().parseFromString(await page.text(), "text/html");
    const files = [...doc.querySelectorAll("script[src], link[rel=stylesheet]")]
      .map((el) => new URL(el.getAttribute("src") || el.getAttribute("href"), location.href))
      .filter((u) => u.origin === location.origin);
    await Promise.all([...files, ...loadedLeagues().map((lg) => `data/${lg}.json`)].map((u) => again(u).catch(() => {})));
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
const hasLiveGames = () => Object.values(LEAGUES).some((l) => l.games().some(isOn));
