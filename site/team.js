/* Página do time: resumo, jogos, elenco, lesões e comissão técnica. */
"use strict";

// ------------------------------------------------------------------ Página do time
async function fetchRoster(lg, id) {
  const cache = state.rosters; // o Atualizar troca este objeto; quem já estava buscando termina no antigo
  const key = `${lg}:${id}`;
  if (!cache[key]) {
    const get = async (q) => {
      const r = await fetch(`${espnSite(lg)}/teams/${encodeURIComponent(id)}/roster${q}`, { cache: "no-cache" });
      if (!r.ok) throw new Error("roster");
      return r.json();
    };
    const { season } = state[lg];
    let d = await get(kit(lg).soccer ? `?season=${season}` : "");
    // futebol: antes do primeiro jogo a ESPN ainda não montou o elenco do ano, e vale o do ano passado
    if (kit(lg).soccer && !d.athletes?.length) d = await get(`?season=${season - 1}`);
    // sem os grupos do futebol americano, a ESPN manda uma lista só de jogadores
    if (d.athletes?.length && !d.athletes[0].items) d.athletes = kit(lg).rosterGroups ? kit(lg).rosterGroups(d.athletes) : [{ position: "all", items: d.athletes }];
    cache[key] = d;
  }
  return cache[key];
}

const GROUP_NAMES = { all: "Elenco", gk: "Goleiros", def: "Defensores", mid: "Meio-campistas", fwd: "Atacantes", offense: "Ataque", defense: "Defesa", specialTeam: "Special teams", injuredReserveOrOut: "Lesionados / fora", suspended: "Suspensos", practiceSquad: "Practice squad", extra: "Outros jogadores com estatística na temporada" };

function rosterHTML(lg, roster, statsById, highlightIds) {
  const listed = new Set((roster.athletes || []).flatMap((g) => g.items.map((a) => String(a.id))));
  const extra = Object.values(statsById).filter((p) => !listed.has(String(p.id))).map((p) => ({ id: p.id, displayName: p.n, jersey: p.j, position: { abbreviation: p.p } }));
  const groups = [...(roster.athletes || [])];
  const weight = (a) => (statsById[a.id] ? kit(lg).score(statsById[a.id]) : 0);
  const sc = kit(lg).rosterCols; // o futebol tem colunas próprias
  if (extra.length) groups.push({ position: "extra", items: extra });
  return groups
    .filter((g) => g.items && g.items.length)
    .map((g) => {
      const rows = [...g.items]
        .sort((a, b) => (sc || g.position === "all" ? weight(b) - weight(a) : 0) || (a.position?.abbreviation || "").localeCompare(b.position?.abbreviation || "") || (+a.jersey || 0) - (+b.jersey || 0))
        .map((a) => {
          const st = statsById[a.id];
          const exp = LEAGUES[lg].pro ? (a.experience?.years != null ? (a.experience.years === 0 ? "Novato" : `${a.experience.years} anos`) : "") : a.experience?.displayValue || "";
          const inj = (a.injuries || []).length ? `<span class="tag">${esc(a.injuries[0].status || "lesão")}</span>` : "";
          const hl = highlightIds.has(String(a.id)) ? ' <span title="Destaque">★</span>' : "";
          return `<tr>
            <td>${esc(a.jersey || "")}</td>
            <td class="l"><a class="who" href="${playerHref(lg, a.id)}">${img(a.headshot?.href)}<span>${esc(a.displayName)}${hl}${inj}</span></a></td>
            ${sc ? "" : `<td class="l">${esc(a.position?.abbreviation || "")}</td>`}
            <td class="${sc ? "" : "hide-sm"}">${esc(a.age || "")}</td>
            <td class="hide-sm">${esc(fmtHeight(a.displayHeight))}</td>
            <td class="hide-sm">${esc(fmtWeight(a.displayWeight).replace(/ (lbs|kg)$/, ""))}</td>
            ${sc ? `<td class="l hide-sm">${esc(natPT(a.citizenship || st?.nat))}</td>` : `<td class="l hide-sm">${esc(exp)}</td>
            <td class="l hide-sm">${esc(a.college?.shortName || "")}</td>`}
            ${sc ? sc(g.position).map(([k]) => `<td>${num(st?.[k]) || (st?.gp ? 0 : "")}</td>`).join("") : `<td class="stat">${esc(kit(lg).line(st))}</td>`}
          </tr>`;
        })
        .join("");
      return `<h3 style="margin-top:18px">${esc(GROUP_NAMES[g.position] || g.position)} · ${g.items.length}</h3>
        <div class="card roster scroll"><table><thead><tr><th>#</th><th class="l">Jogador</th>${sc ? "" : '<th class="l">Pos</th>'}<th class="${sc ? "" : "hide-sm"}">Idade</th><th class="hide-sm">Alt.</th><th class="hide-sm">Peso (${prefs.units === "metric" ? "kg" : "lb"})</th>${sc ? '<th class="l hide-sm">País</th>' : `<th class="l hide-sm">${LEAGUES[lg].pro ? "Experiência" : "Ano"}</th><th class="l hide-sm">${LEAGUES[lg].pro ? "College" : ""}</th>`}${sc ? sc(g.position).map(([, l, name]) => `<th title="${name}">${l}</th>`).join("") : '<th class="l">Temporada</th>'}</tr></thead><tbody>${rows}</tbody></table></div>`;
    })
    .join("");
}

// ------------------------------------------------------------------ Calendário do time
// Todos os jogos da temporada (regular + pós-temporada). O placar ao vivo vem do placar que o site já atualiza sozinho.
async function loadTeamSchedule(lg, id, here) {
  if (kit(lg).soccer) { // o calendário do site já tem a temporada inteira, com a rodada
    await loadSchedule([lg]);
    if (location.hash !== here) return;
    const events = leagueGames(lg).filter((g) => g.teams.some((t) => t.id === id)).map((g) => ({ id: g.id, date: g.date, tag: isCup(lg) && g.leg ? `${g.week} · ${g.leg === 1 ? "ida" : "volta"}` : g.week, timeValid: !g.tbd,
      competitions: [{ status: { type: { state: g.state, shortDetail: g.status } }, competitors: g.teams.map((t) => ({ homeAway: t.homeAway, score: t.score, winner: t.winner, team: { id: t.id, shortDisplayName: shortName(lg, t), logo: t.logo } })) }] }));
    state.teamSched = { lg, id, events };
    drawTeamSchedule();
    return;
  }
  const season = state[lg].season;
  const base = `${espnSite(lg)}/teams/${encodeURIComponent(id)}/schedule?season=${encodeURIComponent(season)}`;
  const parts = await Promise.all(kit(lg).schedTypes.map((n) => espn(`${base}&seasontype=${n}`).catch(() => null)));
  if (location.hash !== here) return;
  const el = document.getElementById("schedule");
  if (!el) return;
  const seen = new Set();
  const events = parts.flatMap((x) => x?.events || []).filter((e) => !seen.has(e.id) && seen.add(e.id)).sort((a, b) => new Date(a.date) - new Date(b.date));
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
  (kit(lg).game ? leagueGames(lg) : LEAGUES[lg].games()).forEach((g) => (live[g.id] = g));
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
  const next = rows.findIndex((r) => r.st === "pre");
  let rec = { w: 0, l: 0, t: 0 };
  const line = (r, i) => {
    const { e, c, op, st } = r;
    const d = new Date(e.date);
    const when = d.toLocaleDateString("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "");
    const tag = e.tag ? e.tag : e.seasonType?.type === 3 || e.seasonType?.type === 5 ? (c.notes?.[0]?.headline || "Pós-temporada").replace(/ Presented by .*/, "") : e.week?.number ? `Semana ${e.week.number}` : "";
    const where = kit(lg).soccer ? (op.homeAway === "home" ? "fora" : "casa") : op.homeAway === "home" ? "@" : c.neutralSite ? "x" : "vs";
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
      res = `<span class="muted">${r.status === "Adiado" ? "adiado" : tbd ? "horário a definir" : esc(d.toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }))}</span>${c.broadcasts?.[0]?.media?.shortName ? ` <span class="muted small">· ${esc(c.broadcasts[0].media.shortName)}</span>` : ""}`;
    }
    return `<a class="sched-row ${st === "in" ? "is-live" : ""} ${i === next ? "is-next" : ""}" href="${gameHref(lg, e.id)}">
      <span class="sd"><span class="small muted">${esc(tag)}</span><span>${esc(when)}</span></span>
      <span class="so"><span class="muted small">${where}</span> ${logo ? `<img src="${esc(logoUrl(logo))}" alt="" loading="lazy" onerror="imgFail(this)">` : ""}${rank}${esc(opT.shortDisplayName || opT.displayName || opT.abbreviation || "")}</span>
      <span class="sr">${res}</span></a>`;
  };
  rows.forEach((r) => { if (r.st === "post") { if (r.win) rec.w++; else if (r.myScore === r.opScore) rec.t++; else rec.l++; } });
  // NBA (82 jogos) e futebol (38): os antigos ficam recolhidos, e a lista já abre nos últimos 5
  const past = rows.filter((r) => r.st === "post").length, old = rows.length > 30 ? Math.max(0, past - 5) : 0;
  const open = el.querySelector(".sched-old")?.open;
  el.innerHTML = `<div class="card sched">
    ${old ? `<details class="sched-old" ${open ? "open" : ""}><summary>Jogos anteriores (${old})</summary>${rows.slice(0, old).map(line).join("")}</details>`
    : `<p class="muted small sched-sum">${rows.length} jogos · campanha nestes jogos ${rec.w}-${rec.l}${rec.t ? "-" + rec.t : ""}</p>`}
    ${rows.map((r, i) => (i < old ? "" : line(r, i))).join("")}
  </div>`;
}
// aba Resumo: último jogo, jogo ao vivo e próximo
function drawTeamNext() {
  const el = document.getElementById("team-next");
  if (!el) return;
  const [, lg, id] = location.hash.replace(/^#\//, "").split("/");
  const { last, live, next } = nextAndLast(lg, id);
  const games = [last, live, next].filter(Boolean);
  el.innerHTML = games.length ? `<section class="card gl"><div class="gl-list">${games.map((g) => gameRow(lg, g, true)).join("")}</div><button type="button" class="gl-more" data-tab-to="jogos">Todos os jogos</button></section>` : "";
}

// o clube que joga mais de uma liga daqui: troca entre as páginas dele
async function fillTeamLeagues(lg, id) {
  const here = location.hash, all = clubLeagues(lg);
  if (all.length < 2) return;
  await Promise.all(all.map((x) => loadLeague(x).catch(() => {})));
  const plays = all.filter((x) => state[x] && teamMap(x)[id]), el = document.getElementById("team-lgs");
  if (location.hash === here && el && plays.length > 1) el.innerHTML = `<nav class="seg fill" aria-label="Competição">${plays.map((x) => `<a href="#/time/${x}/${esc(id)}" class="${x === lg ? "on" : ""}">${LG_NAME[x]}</a>`).join("")}</nav>`;
}

async function renderTeam(lg, id) {
  if (state.teamSched?.id !== id) state.teamSched = null;
  const d = state[lg];
  const t = allTeams(lg).find((x) => x.id === id);
  const K = kit(lg), fa = LEAGUES[lg].sport === "fa";
  if (!t) {
    app.innerHTML = `<p class="muted">Time não encontrado.</p>`;
    return;
  }
  if (K.soccer && !schedule.base[lg]) { // casa, fora e sequência saem dos jogos
    const here = location.hash;
    app.innerHTML = '<p class="muted">Carregando…</p>';
    await loadSchedule([lg]);
    if (location.hash !== here) return;
  }
  let rank = "";
  if (lg === "cfb") {
    const r = (d.rankings.cfp?.teams || []).find((x) => x.id === id) || (d.rankings.ap?.teams || []).find((x) => x.id === id);
    if (r) rank = `#${r.rank}`;
  } else if (t.seed && +t.seed <= 7 && fa) rank = `Seed ${t.seed}`;
  const group = t.division ? t.division : t.conference.replace(/^.*\((.+)\)$/, "$1"); // "Southeastern Conference (SEC)" vira "SEC"
  const facts = K.facts ? K.facts(t, lg).map(([k, v]) => [k, brNum(v)]) : [["Pontos feitos", t.pf], ["Pontos sofridos", t.pa], ["Saldo", t.diff], [t.division ? "Na divisão" : "Na conferência", t.division ? t.div : t.conf], ["Sequência", t.streak]];
  const tabs = [
    ["resumo", "Resumo", `<div class="card team-facts"><div class="facts">${facts.filter(([, v]) => v).map(([k, v]) => `<div class="fact"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join("")}
        ${K.soccer ? "" : `<div class="ir-wrap"><button class="ir-btn" id="ir-btn" title="Injury report: jogadores lesionados">${fa ? "IR" : "Lesões"} <span id="ir-count"></span></button><div class="ir-pop modal" id="ir-pop" hidden><div class="modal-head"><h3>${fa ? "Injury report" : "Lesões"}</h3><button class="x" aria-label="Fechar">×</button></div><div class="modal-body" id="injuries"><p class="muted">Carregando lesões…</p></div></div></div>`}</div>
        ${teamOddsLine(lg, id)}
        ${fa ? "" : '<div class="stadium" id="coach"></div>'}<div class="stadium" id="stadium"></div></div>
      <div id="team-next"></div>${LEAGUES[lg].has.advanced ? '<div id="team-epa"></div>' : ""}
      <h2>Destaques do elenco</h2><div id="highlights"><p class="muted">Carregando jogadores…</p></div>`],
    ["jogos", "Jogos", '<div id="schedule"><p class="muted">Carregando jogos…</p></div>'],
    ["elenco", "Elenco", `<div class="team-bar">${fa ? `<div class="seg" id="roster-view"><button data-v="campo" class="${state.rosterView === "campo" ? "on" : ""}">Campo</button><button data-v="lista" class="${state.rosterView === "lista" ? "on" : ""}">Lista completa</button></div>` : ""}
        ${LEAGUES[lg].transfers ? `<a class="btn" href="${LEAGUES[lg].transfers[1]}${esc(id)}">${LEAGUES[lg].transfers[0]}</a>` : ""}${LEAGUES[lg].has.draft ? `<a class="btn" href="${txHref("draft", lg)}/ultimo/${esc(id)}">Draft</a>` : ""}</div>
      <div id="roster"><p class="muted">Carregando elenco…</p></div>`],
    ["comissao", fa ? "Comissão" : "", '<div id="coaches"><p class="muted">Carregando…</p></div>'],
    ...(LEAGUES[lg].has.salary ? [["cap", "Salary cap", '<div id="cap"><p class="muted">Carregando…</p></div>']] : []),
    ["retro", "", ""], // o nome e o conteúdo entram em addRetroTab(), se a temporada do time acabou
  ];
  if (state.teamTab?.id !== `${lg}:${id}`) state.teamTab = { id: `${lg}:${id}`, k: "resumo" };
  app.innerHTML = `<div class="team-page">
    <div class="team-top" style="--team:${teamColor(lg, t)}">
      ${img(t.logo)}
      <div><h1>${esc(t.name)}</h1><a class="muted" href="#/${lg}">${[rank, esc(recText(lg, teamRecord(lg, t))), K.place ? esc(K.place(t, lg)) : `${t.divRank}º na ${esc(group)}`].filter(Boolean).join(" · ")} ›</a></div>
      ${followHTML(`${lg}:${id}`)}
    </div>
    ${panelHTML(`${lg}:${id}`)}
    <div id="team-lgs"></div>
    ${tabsHTML(tabs, state.teamTab.k)}</div>`;
  bindTabs(state.teamTab);
  fillTeamLeagues(lg, id);
  loadSchedule().then(() => { drawTeamNext(); addRetroTab(lg, id); });
  const irBtn = document.getElementById("ir-btn");
  const irPop = document.getElementById("ir-pop");
  let undim = null;
  const closeIR = () => { irPop.hidden = true; undim?.(); undim = null; };
  if (irBtn) {
  irBtn.addEventListener("click", (e) => { e.stopPropagation(); if (irPop.hidden) { irPop.hidden = false; undim = dimBackground(closeIR); } else closeIR(); });
  irPop.querySelector(".x").addEventListener("click", closeIR);
  irPop.addEventListener("click", (e) => e.stopPropagation());
  window.addEventListener("hashchange", closeIR, { once: true });
  }
  if (LEAGUES[lg].has.salary) fillCap(id, location.hash);
  if (LEAGUES[lg].has.advanced) fillTeamEpa(id, location.hash);
  loadTeamSchedule(lg, id, location.hash);
  loadStadiums().then((st) => {
    const v = st[lg]?.[id];
    const el = document.getElementById("stadium");
    if (!v || !el || !v.name) return;
    const bits = [v.city, v.capacity ? `${num(v.capacity)} lugares` : "", v.grass === true ? "grama natural" : v.grass === false ? "grama sintética" : "", v.indoor === true ? "coberto" : v.indoor === false ? "a céu aberto" : ""].filter(Boolean);
    el.innerHTML = `<span class="muted">${K.arena}:</span> <b>${esc(v.name)}</b> <span class="muted">· ${esc(bits.join(" · "))}</span>`;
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
    const head = co[lg]?.[id]?.head, line = document.getElementById("coach");
    if (line && head) line.innerHTML = `<span class="muted">Técnico:</span> <b>${esc(head.name)}</b>${head.exp ? ` <span class="muted">· ${esc(head.exp)}º ano no time</span>` : ""}`;
  });
  let players = [];
  try { players = await loadPlayers(lg); } catch (e) { /* sem estatísticas */ }
  if (location.hash !== `#/time/${lg}/${id}`) return;
  const parts = K.highlights(players, id);
  const hlIds = new Set(parts.flatMap(([, xs]) => xs.map(([p]) => String(p.id))));
  const hl = document.getElementById("highlights");
  if (!hl) return;
  if (K.soccer && !hlIds.size) { hl.previousElementSibling.hidden = hl.hidden = true; } // temporada que ainda não começou
  else hl.innerHTML = players.length
    ? parts.map(([name, xs]) => `${parts.length > 1 ? `<div class="side-label">${name}</div>` : ""}<div class="grid three">${xs.map(([p, label]) => playerCard(lg, p, label)).join("") || '<p class="muted">Sem dados.</p>'}</div>`).join("\n       ")
    : '<p class="muted">Estatísticas indisponíveis.</p>';

  const statsById = Object.fromEntries(players.filter((p) => p.t === id).map((p) => [String(p.id), p]));
  let roster, depth;
  try {
    [roster, depth] = await Promise.all([fetchRoster(lg, id), LEAGUES[lg].has.depth ? fetchDepth(lg, id) : Promise.resolve(null)]);
  } catch (e) {
    document.getElementById("roster").innerHTML = '<p class="muted">Não consegui carregar o elenco agora. Tente o botão Atualizar.</p>';
    if (irBtn) document.getElementById("injuries").innerHTML = '<p class="muted">Não consegui carregar as lesões agora.</p>';
    return;
  }
  if (location.hash !== `#/time/${lg}/${id}`) return;
  if (irBtn) Promise.all([fetchLeagueInjuries(lg), LEAGUES[lg].has.advanced ? loadAdv("usage-nfl") : null, loadSchedule()]).then(([league, usage]) => {
    const el = document.getElementById("injuries");
    if (el && location.hash === `#/time/${lg}/${id}`) {
      el.innerHTML = injuryHTML(lg, id, roster, depth, statsById, league, usage);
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
    const exp = LEAGUES[lg].pro ? (a.experience?.years != null ? (a.experience.years === 0 ? "novato" : `${a.experience.years}º ano na liga`) : "") : a.experience?.displayValue || "";
    return { name: a.displayName || st?.n || "", jersey: a.jersey, pos: a.position?.abbreviation || st?.p, age: a.age, height: a.displayHeight, weight: a.displayWeight, exp, stats: st };
  };
  function drawRoster() {
    const box = document.getElementById("roster");
    if (!box || !roster) return;
    if (!fa || state.rosterView === "lista") {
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
  const cache = state.rosters;
  const key = `inj:${lg}`;
  if (!(key in cache)) {
    try {
      const d = await espn(`${espnSite(lg)}/injuries`);
      const map = {};
      (d.injuries || []).forEach((t) => (t.injuries || []).forEach((i) => {
        const aid = (i.athlete?.links?.[0]?.href || "").match(/\/id\/(\d+)/)?.[1];
        if (aid && i.status !== "Active") map[aid] = { ...i, teamId: String(t.id) };
      }));
      cache[key] = map;
    } catch (e) { cache[key] = {}; }
  }
  return cache[key];
}
function injuryHTML(lg, id, roster, depth, statsById, league, usage) {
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
  const fa = LEAGUES[lg].sport === "fa";
  const prod = (p) => (p ? kit(lg).score(p) + (p.fgm || 0) * 3 + (p.punts || 0) * 0.5 : 0);
  const byGroup = {};
  if (fa) Object.values(statsById).forEach((p) => (byGroup[posGroup(p.p)] = byGroup[posGroup(p.p)] || []).push(p));
  Object.entries(byGroup).forEach(([g, ps]) => ps.sort((a, b) => prod(b) - prod(a)).slice(0, STARTER_SLOTS[g] || 0).forEach((p) => prod(p) > 0 && starters.add(String(p.id))));
  list.forEach((r) => {
    r.starter = starters.has(r.id);
    r.w = !fa ? 0 : POS_W[r.pos] ?? POS_W[posGroup(r.pos)] ?? 30;
    r.prod = prod(statsById[r.id]);
  });
  list.sort((a, b) => b.starter - a.starter || (a.starter ? b.w - a.w : 0) || b.prod - a.prod || b.w - a.w);
  const fmt = (d) => (d ? new Date(d).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" }) : "");
  return `<div class="card scroll"><table class="inj"><thead><tr><th class="l">Jogador</th><th class="l">Pos.</th><th class="l">Situação</th><th class="l hide-sm">Atualizado</th><th class="l">Nota da ESPN</th></tr></thead><tbody>${list
    .map((r) => {
      const [label, cls] = INJ_STATUS[r.status] || [r.status, "q"], prac = practiceText(usage, r.id, id).replace(/ \(.*/, "");
      return `<tr><td class="l"><a href="${playerHref(lg, r.id)}"><b>${esc(r.name)}</b></a>${r.starter ? ' <span class="starter">starter</span>' : ""}</td>
        <td class="l">${esc(r.pos)}</td><td class="l"><span class="inj-st ${cls}">${esc(label)}</span>${prac ? `<div class="small muted">${esc(prac)}</div>` : ""}</td><td class="l hide-sm muted">${esc(fmt(r.date))}</td>
        <td class="l small muted note-cell">${esc(r.note || "")}</td></tr>`;
    })
    .join("")}</tbody></table></div>`;
}

// ------------------------------------------------------------------ Comissão técnica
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
  const head = c.head ? `${esc(c.head.name)}${c.head.exp ? ` <span class="muted small">(${esc(c.head.exp)}º ano${LEAGUES[lg].pro ? " no time" : ""})</span>` : ""}` : "—";
  const staff = c.staff || [];
  const oc = findRole(staff, /^offensive coordinator/i);
  const dc = findRole(staff, /^defensive coordinator/i);
  const st = findRole(staff, /special teams coordinator/i);
  const cell = (label, v) => `<div class="fact"><b style="font-size:19px">${v || "—"}</b><span>${label}</span></div>`;
  let html = `<div class="card"><div class="facts coach-facts">${cell("Técnico principal", head)}${LEAGUES[lg].has.coordinators ? cell("Coordenador ofensivo", oc && esc(oc.name)) + cell("Coordenador defensivo", dc && esc(dc.name)) + cell("Special teams", st && esc(st.name)) : ""}</div>`;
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

async function renderCoaches(only) {
  if (LEAGUES[only]) state.coachLg = only;
  const lg = state.coachLg, K = kit(lg);
  app.innerHTML = `<h1>Técnicos</h1>
    <div id="coach-table"><p class="muted">Carregando…</p></div>`;
  const coaches = await loadCoaches();
  if (!location.hash.startsWith("#/tecnicos") || state.coachLg !== lg) return;
  const teams = allTeams(lg).sort((a, b) => a.name.localeCompare(b.name));
  const rows = teams.map((t) => {
    const c = coaches[lg]?.[t.id] || {};
    const s = c.staff || [];
    const nm = (x) => (x ? esc(x.name) : '<span class="muted">—</span>');
    return `<tr><td>${teamLink(lg, t)}</td><td class="l">${c.head ? esc(c.head.name) : '<span class="muted">—</span>'}</td>${LEAGUES[lg].has.coordinators
      ? `<td class="l">${nm(findRole(s, /^offensive coordinator/i))}</td><td class="l">${nm(findRole(s, /^defensive coordinator/i))}</td><td class="l hide-sm">${nm(findRole(s, /special teams coordinator/i))}</td>`
      : K.soccer ? "" : `<td class="l">${esc(CONF_PT[t.conference] || t.conference)}</td>`}</tr>`;
  }).join("");
  document.getElementById("coach-table").innerHTML = `<div class="card scroll"><table><thead><tr><th>Time</th><th class="l">${K.soccer ? "Técnico" : "Técnico principal"}</th>${LEAGUES[lg].has.coordinators ? '<th class="l">Coord. ofensivo</th><th class="l">Coord. defensivo</th><th class="l hide-sm">Special teams</th>' : K.soccer ? "" : '<th class="l">Conferência</th>'}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
