/* Página do jogo: ao vivo, encerrado e prévia, e onde assistir no Brasil. */
"use strict";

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
const worthTag = (g, lg) => (kit(lg).worth(g) ? '<span class="worth">Vale ver</span>' : "");
const shortName = (lg, t) => teamMap(lg)[t.id]?.short || t.name || t.abbr || "A definir";
// os dados salvos podem ter parado no meio de um jogo que já acabou; vale até a ESPN responder
const isStaleLive = (g) => g.state === "in" && !state.liveAt && Date.now() > (g.end ? +new Date(g.end) + 2 * 36e5 : +new Date(g.date) + 6 * 36e5);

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
// chance de vitória com o tempo de jogo de cada ponto (segundos desde o kickoff), sempre em ordem.
// No college a ESPN às vezes manda uma jogada no lugar errado da lista ou com o relógio de outro quarto (quase sempre timeout):
// fica a maior sequência em que o relógio só avança, e o que sobra fora dela não entra
function winProbPoints(d) {
  const when = {};
  (d.drives?.previous || []).concat(d.drives?.current ? [d.drives.current] : []).forEach((dr) => (dr.plays || []).forEach((p) => {
    const q = p.period?.number || 1;
    let left = p.clock?.value;
    if (left == null && p.clock?.displayValue) { const [m, s2] = p.clock.displayValue.split(":").map(Number); left = m * 60 + (s2 || 0); }
    when[p.id] = (q - 1) * 900 + (900 - Math.min(900, left ?? 900));
  }));
  const all = (d.winprobability || []).map((w) => ({ id: w.playId, t: when[w.playId], p: w.homeWinPercentage }));
  const timed = all.filter((x) => x.t != null), size = [], prev = [];
  let end = -1;
  timed.forEach((x, i) => {
    size[i] = 1; prev[i] = -1;
    for (let j = 0; j < i; j++) if (timed[j].t <= x.t && size[j] >= size[i]) { size[i] = size[j] + 1; prev[i] = j; }
    if (end < 0 || size[i] >= size[end]) end = i;
  });
  const keep = new Set();
  for (let i = end; i >= 0; i = prev[i]) keep.add(timed[i]);
  let last = 0;
  // ponto sem jogada (o mais recente, ou o do fim do jogo) fica no tempo do anterior
  return all.filter((x) => x.t == null || keep.has(x)).map((x) => ({ ...x, t: (last = x.t ?? last) }));
}
const wpLead = (home, away, p) => (p >= 0.5 ? [home, Math.round(p * 100)] : [away, Math.round((1 - p) * 100)]);
function winProbSVG(d, home, away, lg) {
  const pts0 = winProbPoints(d);
  if (pts0.length < 2) return "";
  // o eixo já tem o tamanho dos 4 quartos e a linha avança conforme o jogo passa
  const lastT = pts0[pts0.length - 1].t;
  const nQ = Math.max(4, Math.ceil(lastT / 900));
  const total = nQ * 900;
  const W = 1000, H = 220;
  const X = (t) => (t / total) * W, Y = (p) => H - p * H;
  const pts = pts0.map((x) => `${X(x.t).toFixed(1)},${Y(x.p).toFixed(1)}`);
  const line = `M${pts.join("L")}`;
  const endX = X(lastT).toFixed(1);
  const area = `${line}L${endX},${H / 2}L0,${H / 2}Z`;
  const hc = teamColor(lg, home.team), ac = teamColor(lg, away.team);
  const lastWp = pts0[pts0.length - 1].p;
  const [H1, A1] = [home.team.abbreviation, away.team.abbreviation], lead = wpLead(H1, A1, lastWp);
  const qs = Array.from({ length: nQ }, (_, i) => i);
  return `<details class="sec" open><summary><h2>Chance de vitória</h2></summary>
    ${d.header?.competitions?.[0]?.status?.type?.state === "in" ? `<p class="muted small">Agora: <b>${esc(lead[0])} ${lead[1]}%</b></p>` : ""}
    <div class="wp-wrap" data-wp="${esc(JSON.stringify({ home: H1, away: A1, total, pts: pts0.map((x) => [Math.round(x.t), +x.p.toFixed(3)]) }))}"><div class="wp-lab top">${esc(home.team.abbreviation)} 100%</div><div class="wp-lab bot">${esc(away.team.abbreviation)} 100%</div>
    <svg class="wp" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs><clipPath id="wp-top"><rect x="0" y="0" width="${W}" height="${H / 2}"/></clipPath><clipPath id="wp-bot"><rect x="0" y="${H / 2}" width="${W}" height="${H / 2}"/></clipPath></defs>
      <path d="${area}" fill="${hc}" opacity=".35" clip-path="url(#wp-top)"/><path d="${area}" fill="${ac}" opacity=".35" clip-path="url(#wp-bot)"/>
      <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" class="mid"/>
      ${qs.map((i) => `${i ? `<line x1="${X(i * 900)}" x2="${X(i * 900)}" y1="0" y2="${H}" class="q"/>` : ""}`).join("")}
      <path d="${line}" fill="none" class="ln" vector-effect="non-scaling-stroke"/>
    </svg><div class="wp-over">${qs.map((i) => `<span style="left:${(i / nQ) * 100}%">${qLabel(i + 1)}</span>`).join("")}${d.header?.competitions?.[0]?.status?.type?.state === "in" ? `<i style="left:${(endX / W) * 100}%;top:${(Y(lastWp) / H) * 100}%"></i>` : ""}</div><div class="wp-scrub" data-loaded="1" hidden><i></i><span></span></div></div></details>`;
}
// mouse em cima ou dedo no gráfico: linha no tempo com a chance daquele momento
function wpScrub(e) {
  const box = e.target.closest?.("[data-wp]"), on = box && !/^pointer(up|cancel)$/.test(e.type);
  document.querySelectorAll(".wp-scrub:not([hidden])").forEach((x) => { if (!on || x.parentElement !== box) x.hidden = true; });
  if (!on || (e.pointerType === "mouse" && e.type === "pointerdown")) return;
  const { home, away, total, pts } = JSON.parse(box.dataset.wp), mark = box.querySelector(".wp-scrub"), r = box.querySelector("svg.wp").getBoundingClientRect();
  const t = Math.max(pts[0][0], Math.min(pts[pts.length - 1][0], ((e.clientX - r.left) / r.width) * total));
  // mesmo ponto da linha desenhada; com várias jogadas no mesmo tempo, vale a última
  const i = pts.findIndex((x) => x[0] > t), b = pts[i], a = pts[(i < 0 ? pts.length : i) - 1];
  const p = b ? a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]) : a[1];
  const q = Math.min(total / 900, Math.floor(t / 900) + 1), left = Math.round(q * 900 - t), [who, pc] = wpLead(home, away, p);
  mark.hidden = false;
  mark.style.left = `${box.querySelector(".wp-over").offsetLeft + (t / total) * r.width}px`;
  mark.firstChild.style.top = `${(1 - p) * 100}%`;
  const tip = mark.lastChild;
  tip.innerHTML = `<b>${esc(who)} ${pc}%</b> ${qLabel(q)} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  const w = tip.offsetWidth / 2, x = mark.offsetLeft; // o texto não passa da borda
  tip.style.left = `${Math.max(w + 4, Math.min(box.clientWidth - w - 4, x)) - x}px`;
}
["pointermove", "pointerdown", "pointerup", "pointercancel"].forEach((k) => document.addEventListener(k, wpScrub));
document.documentElement.addEventListener("pointerleave", wpScrub);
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
  const ctx = pfContext(d, lg);
  const open = (state.openDrives = state.openDrives || new Set());
  const rows = all.slice().reverse().map((dr) => {
    const isAway = dr.team?.id === away.team.id;
    const t = isAway ? away.team : home.team;
    const res = dr.result || (dr === cur ? "" : dr.displayResult || "");
    const live = dr === cur && !d.header?.competitions?.[0]?.status?.type?.completed;
    const plays = (dr.plays || []).map((p) => `<li><span class="muted small">${esc(qLabel(p.period?.number || 0))} ${esc(p.clock?.displayValue || "")}${p.start?.downDistanceText ? ` · ${esc(p.start.downDistanceText)}` : ""}</span><div class="${p.scoringPlay ? "score-play" : ""}">${foulHTML(p, ctx)}</div></li>`).join("");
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
      .map((st, i) => `<tr><td class="l">${esc(st.label)}</td><td>${esc(brNum(st.displayValue))}</td><td>${esc(brNum(B.statistics[i]?.displayValue))}</td></tr>`).join("")}</tbody></table></div></details>`;
  }
  const P = box.players || [];
  if (P.length) {
    const cats = [...new Set(P.flatMap((p) => p.statistics.map((s) => s.name)))];
    const table = (team, cat) => {
      const s = team.statistics.find((x) => x.name === cat);
      if (!s || !s.athletes?.length) return `<div><h4>${esc(team.team.abbreviation)}</h4><p class="muted small">—</p></div>`;
      return `<div class="scroll"><h4>${img(team.team.logo)} ${esc(team.team.shortDisplayName || team.team.abbreviation)}</h4><table class="box"><thead><tr><th class="l">Jogador</th>${(s.labels || []).map((l) => `<th>${esc(l)}</th>`).join("")}</tr></thead><tbody>
        ${s.athletes.map((a) => `<tr><td class="l"><a href="${playerHref(lg, a.athlete.id)}">${esc(a.athlete.shortName || a.athlete.displayName)}</a></td>${a.stats.map((v) => `<td>${esc(brNum(v))}</td>`).join("")}</tr>`).join("")}
        ${s.totals?.length ? `<tr class="tot"><td class="l">Total</td>${s.totals.map((v) => `<td>${esc(brNum(v))}</td>`).join("")}</tr>` : ""}</tbody></table></div>`;
    };
    html += `<details class="sec" open><summary><h2>Box score</h2></summary>${cats.map((c) => `<details class="bgroup" ${["passing", "rushing", "receiving", "defensive"].includes(c) ? "open" : ""}><summary><h3>${esc(BOX_CAT[c] || c)}</h3></summary><div class="grid two">${P.map((t) => table(t, c)).join("")}</div></details>`).join("")}</details>`;
  }
  return html;
}
async function renderGame(lg, id, sim = null) {
  const here = location.hash;
  const first = !app.querySelector(".game-page");
  if (first) app.innerHTML = waitGame(lg, id);
  let d;
  const players = sim ? null : loadPlayers(lg).catch(() => []); // para os destaques
  try {
    d = sim ? sim.d : await espn(`${espnSite(lg)}/summary?event=${encodeURIComponent(id)}${LEAGUES[lg].lang || ""}`);
  } catch (e) {
    if (first || app.querySelector(".wait")) app.innerHTML = failHTML("este jogo");
    return;
  }
  // o futebol usa a rodada, os últimos jogos e o artilheiro, que vêm dos dados do site
  if (kit(lg).soccer) await loadSchedule([lg]);
  await players;
  if (lg === "nfl") await loadFourth();
  if (location.hash !== here) return;
  const comp = d.header?.competitions?.[0] || {};
  const status = comp.status?.type || {};
  const away = (comp.competitors || []).find((c) => c.homeAway === "away") || comp.competitors?.[0];
  const home = (comp.competitors || []).find((c) => c.homeAway === "home") || comp.competitors?.[1];
  if (!away || !home) { app.innerHTML = '<p class="muted">Jogo não encontrado.</p>'; return; }
  const gi = d.gameInfo || {};
  const venue = gi.venue ? `${gi.venue.fullName}${gi.venue.address?.city ? ` · ${gi.venue.address.city}${gi.venue.address.state ? ", " + gi.venue.address.state : ""}` : ""}` : "";
  const tv = (comp.broadcasts || d.broadcasts || []).map((b) => b.media?.shortName || b.names?.[0]).filter(Boolean).join(", ");
  const K = kit(lg), fa = LEAGUES[lg].sport === "fa"; // campo, drives e formações só existem no futebol americano
  const cupTie = K.soccer && leagueGames(lg).find((g) => g.id === id && (isCup(lg) || g.k === "ac"));
  if (cupTie && status.completed) [home, away].forEach((c) => (c.winner = !!cupTie.teams.find((t) => t.id === c.team.id)?.winner)); // a ESPN marca quem passou de fase
  const note = cupTie ? [cupWeek(lg, cupTie), cupTie.note].filter(Boolean).join(" · ") : d.header?.gameNote || comp.notes?.[0]?.headline || (K.soccer && leagueGames(lg).find((g) => g.id === id)?.week) || "";
  const showScore = status.state && status.state !== "pre";
  const live = status.state === "in";
  if (fa && live && !d.situation && !comp.situation) { // ao vivo a ESPN não manda a situação: vale o fim da última jogada
    const p = pfPlays(d).pop();
    if (p?.end) d.situation = { possession: p.end.team?.id, downDistanceText: p.end.down >= 1 && status.name !== "STATUS_HALFTIME" ? p.end.downDistanceText : "", lastPlay: { id: p.id, text: p.text } };
  }
  const teamBlock = (c) => {
    const t = c.team || {};
    const rec = (c.record || []).map((r) => r.summary || r.displayValue).filter(Boolean).slice(0, fa ? 9 : 2).map((r, i) => (K.record ? (i ? `${r} pts` : K.record(r)) : r));
    const rank = c.rank && c.rank < 99 ? `<span class="muted">#${esc(c.rank)}</span> ` : "";
    const poss = d.situation?.possession === t.id || comp.situation?.possession === t.id;
    return `<a style="--tc:${teamColor(lg, t)}" class="bowl-team ${status.completed ? (c.winner ? "win" : "lose") : ""}" href="#/time/${lg}/${esc(t.id)}">
      ${img(t.logos?.[0]?.href || t.logo)}
      <span><b>${rank}${esc(t.displayName || t.location)}${poss ? ' <span class="poss" title="Com a bola">●</span>' : ""}</b><span class="muted small">${esc(rec.join(" · "))}</span></span>
      <span class="big">${showScore ? esc(c.score) : ""}</span></a>`;
  };
  const nq = Math.max(4, ...[away, home].map((c) => (c.linescores || []).length));
  const lineScore = showScore && !K.soccer ? `<div class="scroll"><table class="linescore"><thead><tr><th class="l"></th>${Array.from({ length: nq }, (_, i) => `<th>${i < 4 ? i + 1 : qLabel(i + 1)}</th>`).join("")}<th>T</th></tr></thead><tbody>
    ${[away, home].map((c) => `<tr><td class="l">${esc(c.team.abbreviation)}</td>${Array.from({ length: nq }, (_, i) => `<td>${esc(c.linescores?.[i]?.displayValue ?? "")}</td>`).join("")}<td><b>${esc(c.score)}</b></td></tr>`).join("")}</tbody></table></div>` : "";
  const sit = d.situation || comp.situation;
  const ctx = fa && pfContext(d, lg);
  const lastPlay = sit?.lastPlay && (pfPlays(d).find((p) => p.id === sit.lastPlay.id || p.text === sit.lastPlay.text) || sit.lastPlay);
  const sitHTML = live && sit && fa ? `<div class="situation">${sit.downDistanceText ? `<b>${esc(sit.downDistanceText)}</b>` : ""}${sit.lastPlay?.text ? `<div class="muted small">Última jogada: ${foulHTML(lastPlay, ctx)}</div>` : ""}${lg === "nfl" ? fourthNow(d, comp, home, away) : ""}</div>` : "";
  const scoring = (fa && d.scoringPlays || []).slice().reverse().map((p) => `<li class="sc-row"><span class="rep-score">${esc(p.awayScore)}-${esc(p.homeScore)}</span>${img(p.team?.logo, "", "dlogo")}<span><span class="muted small">${esc(qLabel(p.period?.number || 0))} ${esc(p.clock?.displayValue || "")}</span> ${foulHTML(p, ctx)}</span></li>`).join("");
  const when = comp.date ? new Date(comp.date).toLocaleString("pt-BR", { timeZone: TZ, weekday: "long", day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit" }) : "";
  const pre = status.state === "pre";
  const pv = pre && !K.preview ? previewHTML(d, lg, home, away) : null;
  const odds = pre && !sim ? gameOddsHTML(lg, await gameOdds(lg, id), home, away) : "";
  if (location.hash !== here) return;
  const box = pre || sim ? "" : (K.box || boxScoreHTML)(d, lg);
  const drives = fa ? drivesHTML(d, lg, home, away) : "";
  const teams = K.lineups ? K.lineups(d, lg, home, away) : sim || !fa ? "" : lineupsHTML(lg, away, home);
  // texto da situação do jogo
  const stText = K.soccer ? scStatus(live && status.name !== "STATUS_HALFTIME" ? comp.status?.displayClock || status.shortDetail : { STATUS_HALFTIME: "HT", STATUS_POSTPONED: "Postponed", STATUS_ABANDONED: "Abandoned" }[status.name] || status.shortDetail) : status.shortDetail || status.detail || "";
  const replay = status.state === "post" && d.drives?.previous?.length ? `<p class="sim-link"><a class="btn small" href="#/simular/${lg}/${esc(id)}">▶ Rever as jogadas no campo animado</a></p>` : "";
  const reel = fa && status.state === "post" && pickHighlights(d, pfPlays(d).filter(pfAnimatable), lg).length > 0;
  const stars = sim ? "" : starsHTML(d, lg, sides(lg, away, home).map((c) => c.team), pre);
  // só entram as abas que têm conteúdo
  const tabs = [
    ["resumo", pre ? "Prévia" : "Resumo", `${sim ? sim.panel : ""}${reel ? '<details class="sec" open><summary><h2>Melhores momentos</h2></summary><div id="hl-host"></div></details>' : fa ? '<div id="pf-host"></div>' : ""}
      ${status.state !== "post" && !sim ? brTVHTML(lg, { date: comp.date, note, teams: [away, home].map((c) => ({ id: c.team.id })) }, true) : ""}
      ${pv ? pv.main : pre ? K.preview(d, lg, home, away) : ""}${K.soccer ? "" : stars}${fa ? winProbSVG(d, home, away, lg) : pre ? "" : K.flow(d, lg, home, away)}${K.soccer ? stars : ""}
      ${scoring ? `<details class="sec" open><summary><h2>Pontuações</h2></summary><ul class="news">${scoring}</ul></details>` : ""}`],
    ["confrontos", "Confrontos", pv ? pv.h2h : K.h2h ? K.h2h(d, lg, home, away, id) : ""],
    ["odds", "Odds", odds],
    ["jogadas", "Jogadas", drives ? replay + (lg === "nfl" ? fourthList(d, home, away) : "") + drives : ""],
    ["estatisticas", "Estatísticas", box],
    ["times", K.lineups ? "Escalações" : "Times", (pv ? pv.injuries : "") + teams],
  ].filter(([k, , html]) => k === "resumo" || html);
  if (state.gameTab?.id !== here) state.gameTab = { id: here, k: "resumo" };
  if (!tabs.some(([k]) => k === state.gameTab.k)) state.gameTab.k = "resumo";
  const cur = state.gameTab.k;
  const mini = (c) => `<span class="gs-team${status.completed && !c.winner ? " lose" : ""}">${img(c.team.logos?.[0]?.href || c.team.logo)}<b>${esc(c.team.abbreviation)}</b></span>`;
  const [one, two] = sides(lg, away, home);
  const pair = K.soccer ? scColors(lg, one.team, two.team) : [teamColor(lg, one.team), teamColor(lg, two.team)];
  const colors = `--ac:${pair[0]};--hc:${pair[1]}`;
  const xg = { date: comp.date };
  await window.moved; // a passagem da lista para cá ainda está na tela
  if (location.hash !== here) return;
  paint(`<div class="game-page" style="${colors}">
    <div class="gs-bar" aria-hidden="true"><div class="gs-in">${mini(one)}<span class="gs-mid"><b>${showScore ? `${esc(one.score)} – ${esc(two.score)}` : "x"}</b><span>${live ? '<span class="live"></span>' : ""}${pre && comp.date ? esc(fmtDate(comp.date)) : esc(stText)}</span></span>${mini(two)}</div></div>
    <h1>${esc(one.team.name || one.team.abbreviation)} x ${esc(two.team.name || two.team.abbreviation)}</h1>
    <p class="lede">${note ? esc(note.replace(/ Presented by .*/, "")) + " · " : ""}${esc(when)}${venue ? " · " + esc(venue) : ""}${tv && !K.soccer ? " · TV nos EUA: " + esc(tv) : ""}${gi.attendance ? ` · público ${num(gi.attendance)}` : ""}</p>
    <div class="card bowl-head${comp.date && isXmas(xg) ? " xmas" : ""}">${comp.date ? xmasDeco(xg) : ""}${teamBlock(one)}${teamBlock(two)}
      <div class="status">${live ? '<span class="live">AO VIVO</span> ' : ""}${pre && comp.date ? `Começa ${esc(new Date(comp.date).toLocaleString("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))} (Brasília)` : esc(stText)}${live && sim ? ' <span class="muted small">· simulação</span>' : ""}</div>${sitHTML}${lineScore}</div>
    ${tabsHTML((K.lineups ? ["resumo", "odds", "times", "estatisticas", "confrontos"] : ["resumo", "odds", "confrontos", "jogadas", "estatisticas", "times"]).map((k) => tabs.find((t) => t[0] === k) || [k]), cur)}</div>`);
  bindTabs(state.gameTab);
  if (live && fa) mountPlayField(d, lg, sim?.jump);
  else if (reel) mountHighlights(d, lg);
  if (K.mount && !pre) K.mount(d, lg, id, home, away, live);
  state.openLineups = state.openLineups || new Set();
  app.querySelectorAll("details.lineup").forEach((x) => {
    if (x.dataset.bound) return;
    x.dataset.bound = "1";
    const load = () => { if (!x.dataset.loaded) { x.dataset.loaded = "1"; fillLineup(lg, x.dataset.tid, x.querySelector(".lineup-body"), here); } };
    if (state.openLineups.has(x.dataset.tid)) { x.open = true; load(); }
    x.addEventListener("toggle", () => { if (x.open) { state.openLineups.add(x.dataset.tid); load(); } else state.openLineups.delete(x.dataset.tid); });
  });
  app.querySelectorAll("details.drive").forEach((x) => !x.dataset.bound && (x.dataset.bound = "1") && x.addEventListener("toggle", () => { if (x.open) state.openDrives.add(x.dataset.id); else state.openDrives.delete(x.dataset.id); }));
  if (pv) loadH2H(lg, home, away, +(d.header?.season?.year || new Date().getFullYear()), here);
  clearTimeout(state.gameTimer);
  if (live && !sim) state.gameTimer = setTimeout(() => { if (location.hash === here && !document.hidden) renderGame(lg, id); else if (location.hash === here) state.gameTimer = setTimeout(() => renderGame(lg, id), 30e3); }, 30e3);
}

// cabeçalho fixo do jogo: o placar fica no alto quando sai da tela
function gameBar() {
  if (!app.querySelector(".gtabs")) return;
  const m = document.querySelector(".masthead");
  const top = getComputedStyle(m).position === "sticky" ? m.offsetHeight : 0;
  app.style.setProperty("--gtop", `${top}px`);
  const head = app.querySelector(".game-page .bowl-head"), bar = app.querySelector(".gs-bar");
  if (!head || !bar) return;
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
    return `<div class="card"><h3>Ataque do ${esc(off.shortDisplayName || off.abbreviation)} x defesa do ${esc(def.shortDisplayName || def.abbreviation)}</h3><table class="cmp duel"><thead><tr><th>${esc(off.abbreviation)} ataque</th><th></th><th>${esc(def.abbreviation)} defesa</th></tr></thead><tbody>${kit(lg).duel.map(([label, k, d1, d2]) => {
      const ro = rank("off", k, d1)[off.id], rd = rank("def", k, d2)[def.id];
      return `<tr><td>${teamFmt(k, o[k])} <span class="rk">${ro}º</span></td><td class="l muted small">${label}</td><td>${teamFmt(k, df[k])} <span class="rk">${rd}º</span></td></tr>`;
    }).join("")}</tbody></table></div>`;
  };
  // últimos 5 jogos
  const l5 = Object.fromEntries((d.lastFiveGames || []).map((x) => [x.team?.id, x.events || []]));
  const form = (t) => `<div><h4>${img(t.logo, "", "dlogo")} ${esc(t.shortDisplayName || t.abbreviation)}</h4><div class="form">${(l5[t.id] || []).slice().reverse().map((e) => `<span class="fg ${e.gameResult === "W" ? "w" : e.gameResult === "L" ? "l" : ""}" title="${esc(e.atVs)} ${esc(e.opponent?.displayName || "")}"><b>${{ W: "V", L: "D", T: "E" }[e.gameResult] || ""}</b> ${esc(e.atVs)} ${esc(e.opponent?.abbreviation || "")} <span class="muted">${esc(e.score || "")}</span></span>`).join("") || '<span class="muted small">—</span>'}</div></div>`;
  // lesões
  const inj = Object.fromEntries((d.injuries || []).map((x) => [x.team?.id, x.injuries || []]));
  const injList = (t) => {
    const xs = (inj[t.id] || []).filter((i) => /Out|Doubtful|Questionable|Injured Reserve|Day-To-Day/i.test(i.status || "")).slice(0, 8);
    return `<div><h4>${img(t.logo, "", "dlogo")} ${esc(t.shortDisplayName || t.abbreviation)}</h4>${xs.length ? `<ul class="inj-mini">${xs.map((i) => `<li><a href="${playerHref(lg, i.athlete?.id)}">${esc(i.athlete?.displayName || "")}</a> <span class="muted small">${esc(i.athlete?.position?.abbreviation || "")}</span> <span class="inj-st">${esc(INJ_STATUS[i.status]?.[0] || i.status)}</span></li>`).join("")}</ul>` : '<p class="muted small">Ninguém de fora.</p>'}</div>`;
  };
  return {
    main: `<div class="pv">${probBar}<div class="grid two">${duel(A, H)}${duel(H, A)}</div></div>`,
    h2h: `<div class="pv"><h3>Últimos 5 jogos</h3><div class="grid two">${form(A)}${form(H)}</div>
      <h3>Retrospecto entre eles</h3><div id="h2h"><p class="muted small">Buscando os últimos encontros…</p></div></div>`,
    injuries: `<div class="pv"><h3>Lesões</h3><div class="grid two">${injList(A)}${injList(H)}</div></div>`,
  };
}
async function loadH2H(lg, home, away, season, here) {
  const years = Array.from({ length: LEAGUES[lg].split ? 3 : 6 }, (_, i) => season - i);
  const all = await Promise.all(years.map((y) => espn(`${espnSite(lg)}/teams/${encodeURIComponent(home.team.id)}/schedule?season=${y}`).catch(() => null)));
  if (location.hash !== here) return;
  const games = all.flatMap((d) => d?.events || []).filter((e) => {
    const c = e.competitions?.[0];
    return c?.status?.type?.completed && c.competitors.some((x) => x.team?.id === away.team.id);
  }).sort((a, b) => new Date(b.date) - new Date(a.date));
  const el = document.getElementById("h2h");
  if (!el) return;
  if (!games.length) { el.innerHTML = `<p class="muted small">Não se enfrentaram nas últimas ${years.length} temporadas regulares.</p>`; return; }
  let wh = 0, wa = 0, ties = 0;
  const rows = games.map((e) => {
    const c = e.competitions[0];
    const s = (id) => c.competitors.find((x) => x.team?.id === id);
    const h = s(home.team.id), a = s(away.team.id);
    const sc = (x) => (typeof x.score === "object" ? x.score.displayValue : x.score);
    if (h.winner) wh++; else if (a.winner) wa++; else ties++;
    const w = h.winner ? home.team.abbreviation : a.winner ? away.team.abbreviation : "";
    return `<li><span class="muted small">${new Date(e.date).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" })}</span> ${w ? `<b>${esc(w)}</b> venceu` : "<b>Empate</b>"} · ${esc(away.team.abbreviation)} ${esc(sc(a))} x ${esc(sc(h))} ${esc(home.team.abbreviation)}</li>`;
  });
  el.innerHTML = `<p><b>${esc(home.team.abbreviation)} ${wh} x ${wa} ${esc(away.team.abbreviation)}</b>${ties ? ` · ${ties} empate${ties > 1 ? "s" : ""}` : ""} <span class="muted small">nos últimos ${games.length} encontros (temporada regular, desde ${seasonName(lg, years[years.length - 1])})</span></p><ul class="news">${rows.join("")}</ul>`;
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
  if (!g?.date || LEAGUES[lg].sport !== "fa") return null;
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
function brTVHTML(lg, g) {
  const b = brTV(lg, g);
  if (!b) return "";
  const li = (k, sureFlag) => `<li><b>${esc(BR[k].n)}</b> <span class="muted small">${k === "gamepass" ? "narração em inglês; cerca de 10 jogos por semana também em português" : k === "netflix" ? "idioma a confirmar" : "em português"}${sureFlag ? "" : " · possível"}</span></li>`;
  return `<div class="br-box"><h3>🇧🇷 Onde assistir no Brasil</h3><ul>${b.sure.map((k) => li(k, true)).join("")}${b.maybe.map((k) => li(k, false)).join("")}</ul>
    ${b.why ? `<p class="muted small">${esc(b.why)}</p>` : ""}<p class="muted small">Estimativa pelos acordos de transmissão.</p></div>`;
}
