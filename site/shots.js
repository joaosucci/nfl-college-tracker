/* Futebol, página do jogo: mapa de finalizações (de onde saiu, em que canto do gol e o xG) e pressão minuto a minuto.
   Os dois saem dos lances com posição da ESPN. Quem tem os lances está em "has.plays", na ficha da liga. */
"use strict";

// ------------------------------------------------------------------ lances com posição
// Página de 500 lances: um jogo tem umas três. Ao vivo só a última é pedida de novo; no fim, todas, porque a ESPN corrige os lances.
const SP_PAGE = 500;
const spCache = {}; // id do jogo -> { pages: [[lance]], done }
async function scPlays(lg, id, done) {
  const c = (spCache[id] ||= { pages: [], done: false });
  if (c.done) return c.pages.flat();
  const get = (n) => espn(`${espnCore(lg)}/events/${encodeURIComponent(id)}/competitions/${encodeURIComponent(id)}/plays?limit=${SP_PAGE}&page=${n}`);
  const from = done ? 1 : Math.max(1, c.pages.length), pages = done ? [] : c.pages.slice(0, from - 1);
  const first = await get(from);
  pages.push((first.items || []).map(spPlay));
  const rest = await Promise.all(Array.from({ length: Math.max(0, (first.pageCount || 1) - from) }, (_, i) => get(from + 1 + i)));
  rest.forEach((x) => pages.push((x.items || []).map(spPlay)));
  Object.assign(c, { pages, done });
  return pages.flat();
}
// Posições de 0 a 100 no sentido do ataque de quem fez o lance: x = 100 na linha do gol, y = 100 na esquerda. Traves em 45,2 e 54,8, travessão em 38.
// O Paulista e as temporadas antigas vêm em outra medida: 0 na linha do gol, 1 no meio-campo e a direita em 1.
function spPlay(p) {
  const ref = (o) => /\/(\d+)\?/.exec(o?.$ref || "")?.[1] || "", v = (k) => p[k] ?? null;
  const out = { id: p.id, k: p.type?.type || "", team: ref(p.team), who: ref(p.participants?.[0]?.athlete), n: String(p.shortText || "").replace(new RegExp(` ${String(p.type?.text || "").replace(/[^\w\s-]/g, "\\$&")}$`), ""),
    q: p.period?.number || 1, t: (p.clock?.value || 0) + (p.addedClock?.value || 0), min: p.clock?.displayValue || "", x: v("fieldPositionX"), y: v("fieldPositionY"), x2: v("fieldPosition2X"), y2: v("fieldPosition2Y"), gy: v("goalPositionY"), gz: v("goalPositionZ"),
    xg: v("expectedGoals"), foot: p.contactType?.text || "", from: p.shotInfo?.text || "", pen: !!p.penaltyKick, own: !!p.ownGoal, off: !!p.shootout || p.valid === false };
  if (!out.x && !out.y) out.x = out.y = null; // 0 e 0: a ESPN não tem a posição
  return out;
}
function spScale(plays) {
  const max = Math.max(0, ...plays.map((p) => p.x || 0));
  if (!max || max > 1.5) return plays;
  return plays.map((p) => (p.x == null ? p : { ...p, x: 100 - 50 * p.x, y: 100 - 100 * p.y, x2: p.y2 ? 100 - 50 * p.x2 : null, y2: p.y2 ? 100 - 100 * p.y2 : null, gy: null, gz: null }));
}

// ------------------------------------------------------------------ finalizações
const SHOT_KIND = (k) => (/^goal|^penalty---scored/.test(k) ? "goal" : /^shot-on-target|^penalty---saved/.test(k) ? "on" : k === "shot-blocked" ? "block" : k === "shot-hit-woodwork" ? "post" : /^shot-off-target|^penalty---/.test(k) ? "off" : "");
const SHOT_NAME = { goal: "Gol", on: "Defendida", block: "Bloqueada", post: "Na trave", off: "Para fora" };
const SHOT_FOOT = { "Right Foot": "pé direito", "Left Foot": "pé esquerdo", Header: "cabeça" };
const SHOT_FROM = { "From Corner": "escanteio", "Fast Break": "contra-ataque", "Set Piece": "bola parada", "Free Kick": "cobrança de falta", "Throw-in Set Piece": "lateral", Penalty: "pênalti" };
const shotsOf = (plays) => plays.filter((p) => !p.off && !p.own && p.team).map((p) => ({ ...p, kind: p.k === "goal-kick" ? "" : SHOT_KIND(p.k) })).filter((p) => p.kind);
const xgSum = (list) => list.reduce((a, s) => a + (s.xg || 0), 0);
const xgTxt = (v) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// campo em metros (68 de largura), com o gol no alto: a esquerda de quem ataca fica na esquerda
const SM_W = 68, SM_H = 41;
const smX = (y) => (100 - y) * 0.68, smY = (x) => Math.min((100 - x) * 1.05 + 1, SM_H - 1.6);
const smLines = () => {
  const box = (y1, x) => `M${smX(100 - y1)} 1V${smY(x)}H${smX(y1)}V1`, spot = smY(88.5), edge = smY(83), dx = Math.sqrt(9.6 ** 2 - (edge - spot) ** 2);
  return `<path d="M0 1H68${box(21.1, 83)}${box(36.8, 94.2)}M${34 - dx} ${edge}A9.6 9.6 0 0 0 ${34 + dx} ${edge}"/><path d="M${smX(54.8)} 1H${smX(45.2)}" class="gl"/><circle cx="34" cy="${spot}" r=".35" class="sp"/>`;
};
const smBall = (x, y, r) => `<g transform="translate(${(x - r).toFixed(2)} ${(y - r).toFixed(2)}) scale(${(r / 12).toFixed(3)})">${SC_IC.goal.replace(/<\/?svg[^>]*>/g, "")}</g>`;
const smDot = (s, x, y, r) => (s.kind === "goal" ? smBall(x, y, r * 1.25) : `<circle class="${s.kind}" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${r.toFixed(2)}"/>`);
const smR = (s) => (s.xg == null ? 1.1 : 0.8 + 1.5 * Math.sqrt(s.xg));

function smPitch(list, cur) {
  // os gols por cima, e a escolhida por último
  const order = [...list].sort((a, b) => (a === cur) - (b === cur) || (a.kind === "goal") - (b.kind === "goal"));
  const end = cur.kind === "block" ? (cur.x2 == null ? null : [smX(cur.y2), smY(cur.x2)]) : [smX(cur.gy ?? cur.y2 ?? 50), 1];
  const [cx, cy] = [smX(cur.y), smY(cur.x)];
  return `<svg class="sm-pitch" viewBox="0 0 ${SM_W} ${SM_H}" role="img" aria-label="Mapa de finalizações">${smLines()}
    ${end ? `<path class="way" d="M${cx.toFixed(2)} ${cy.toFixed(2)}L${end.map((v) => v.toFixed(2)).join(" ")}"/>` : ""}<circle class="pick" cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${(smR(cur) + 1).toFixed(2)}"/>
    ${order.map((s) => smDot(s, smX(s.y), smY(s.x), smR(s))).join("")}</svg>`;
}
// o gol visto por quem chuta, também em metros; a bloqueada não tem canto
const SG_W = 14, SG_H = 3.7;
const sgAt = (s) => [Math.max(0.3, Math.min(SG_W - 0.3, SG_W / 2 + (50 - s.gy) * 0.7625)), Math.max(0.3, SG_H - 0.35 - s.gz * 0.0642)];
function smGoal(list, cur) {
  const on = list.filter((s) => s.gy != null && s.kind !== "block").sort((a, b) => (a === cur) - (b === cur) || (a.kind === "goal") - (b.kind === "goal"));
  if (!on.length) return "";
  const l = SG_W / 2 - 3.66, r = SG_W / 2 + 3.66, top = SG_H - 0.35 - 2.44, base = SG_H - 0.35;
  const net = [...Array.from({ length: 11 }, (_, i) => `M${(l + (i + 1) * 0.61).toFixed(2)} ${top}V${base}`), ...Array.from({ length: 3 }, (_, i) => `M${l} ${(top + (i + 1) * 0.61).toFixed(2)}H${r}`)].join("");
  const at = on.includes(cur) && sgAt(cur);
  return `<svg class="sm-goal" viewBox="0 0 ${SG_W} ${SG_H}" role="img" aria-label="Onde a bola foi no gol"><path class="net" d="${net}"/><path class="gr" d="M0 ${base}H${SG_W}"/><path class="fr" d="M${l} ${base}V${top}H${r}V${base}"/>
    ${at ? `<circle class="pick" cx="${at[0].toFixed(2)}" cy="${at[1].toFixed(2)}" r=".34"/>` : ""}${on.map((s) => smDot(s, ...sgAt(s), 0.19)).join("")}</svg>`;
}
function smDraw(host) {
  const m = host.sm, list = m.shots.filter((s) => s.team === m.team && s.x != null);
  const cur = list.find((s) => s.id === m.pick) || list.filter((s) => s.kind === "goal").at(-1) || [...list].sort((a, b) => (b.xg || 0) - (a.xg || 0))[0];
  const seg = m.teams.map((c) => { const mine = m.shots.filter((s) => s.team === c.id); return `<button type="button" data-sm-team="${esc(c.id)}" class="${c.id === m.team ? "on" : ""}" aria-pressed="${c.id === m.team}">${img(c.logo)}<b>${Math.max(mine.length, c.total)}</b>${m.xg ? `<span>${xgTxt(xgSum(mine))} xG</span>` : ""}</button>`; }).join("");
  const i = list.indexOf(cur), what = cur && [cur.pen && cur.kind === "goal" ? "Gol de pênalti" : cur.pen ? `Pênalti ${{ on: "defendido", post: "na trave" }[cur.kind] || "para fora"}` : SHOT_NAME[cur.kind], SHOT_FOOT[cur.foot], !cur.pen && SHOT_FROM[cur.from]].filter(Boolean).join(" · ");
  host.innerHTML = `<div class="card sm-card"><h3>Finalizações</h3><div class="seg fill sm-seg" role="group" aria-label="Time">${seg}</div>
    ${cur ? `${smGoal(list, cur)}${smPitch(list, cur)}
    <div class="sm-now"><button type="button" class="btn icon" data-sm-go="-1" aria-label="Finalização anterior"${i ? "" : " disabled"}>‹</button>
      <div aria-live="polite"><b><span class="sc-min">${esc(cur.min)}</span> ${cur.who ? `<a href="${playerHref(m.lg, cur.who)}">${esc(m.names[cur.who] || cur.n)}</a>` : esc(cur.n)}</b><span>${esc(what)}</span></div>
      ${cur.xg != null ? `<span class="sm-xg"><b>${xgTxt(cur.xg)}</b>xG</span>` : ""}<button type="button" class="btn icon" data-sm-go="1" aria-label="Próxima finalização"${i < list.length - 1 ? "" : " disabled"}>›</button></div>` : '<p class="muted small">Nenhuma finalização.</p>'}</div>`;
  m.list = list;
  m.cur = cur;
}
// tocar no campo ou no gol escolhe a finalização mais perto do dedo
document.addEventListener("click", (e) => {
  const host = e.target.closest?.(".sm-host"), m = host?.sm;
  if (!m) return;
  const team = e.target.closest("[data-sm-team]"), go = e.target.closest("[data-sm-go]"), svg = e.target.closest(".sm-pitch, .sm-goal");
  if (team) { m.team = team.dataset.smTeam; m.pick = null; smDraw(host); }
  else if (go) {
    m.pick = m.list[m.list.indexOf(m.cur) + +go.dataset.smGo]?.id;
    smDraw(host);
    host.querySelector(`[data-sm-go="${go.dataset.smGo}"]`)?.focus({ preventScroll: true });
  } else if (svg) {
    const goal = svg.classList.contains("sm-goal"), r = svg.getBoundingClientRect(), k = r.width / (goal ? SG_W : SM_W);
    const near = m.list.filter((s) => !goal || (s.gy != null && s.kind !== "block")).map((s) => { const [x, y] = goal ? sgAt(s) : [smX(s.y), smY(s.x)]; return [Math.hypot(e.clientX - r.left - x * k, e.clientY - r.top - y * k), s]; }).sort((a, b) => a[0] - b[0])[0];
    if (near && near[0] < 32) { m.pick = near[1].id; smDraw(host); }
  }
});

// ------------------------------------------------------------------ pressão
// Cada lance no campo do adversário vale mais quanto mais perto do gol e do meio; finalização e escanteio somam por fora.
// A barra do minuto é a diferença entre os dois times, suavizada com os minutos vizinhos.
const HALF_AT = [0, 45, 90, 105], HALF_LEN = [45, 45, 15, 15];
function pressure(plays, home, live) {
  const last = [];
  plays.forEach((p) => { if (!p.off && p.q <= 4) last[p.q - 1] = Math.max(last[p.q - 1] || 0, p.t / 60 - HALF_AT[p.q - 1]); });
  if (!last.length || plays.filter((p) => p.x != null).length < 5 * last.reduce((a, v) => a + (v || 0), 0)) return null; // só os lances principais: não dá para medir
  const halves = last.map((v, i) => ({ at: HALF_AT[i], raw: Array(Math.max(1, Math.ceil(v || 0))).fill(0), len: Math.max(HALF_LEN[i], Math.ceil(v || 0)) }));
  if (live && halves.length === 1) halves.push({ at: 45, raw: [], len: 45 });
  plays.forEach((p) => {
    if (p.off || p.own || p.x == null || !halves[p.q - 1]) return;
    let v = p.x > 50 ? ((p.x - 50) / 50) ** 2 * (1.5 - Math.abs(p.y - 50) / 50) : 0;
    if (p.k !== "goal-kick" && SHOT_KIND(p.k)) v += 1.5 + 4 * (p.xg ?? 0.1);
    else if (p.k === "corner-awarded") v += 0.8;
    const h = halves[p.q - 1].raw, i = Math.min(h.length - 1, Math.max(0, Math.floor(p.t / 60 - HALF_AT[p.q - 1])));
    h[i] += p.team === home ? v : -v;
  });
  halves.forEach((h) => (h.v = h.raw.map((_, i) => { let s = 0, w = 0; h.raw.forEach((x, j) => { const k = Math.exp(-((i - j) ** 2) / 3); s += x * k; w += k; }); return s / w; })));
  const max = Math.max(3, ...halves.flatMap((h) => h.v.map(Math.abs)));
  halves.forEach((h) => (h.v = h.v.map((x) => x / max)));
  return halves;
}
function pressureHTML(halves, evs, home, away, colors) {
  const GAP = 1.6, total = halves.reduce((a, h) => a + h.len, 0) + GAP * (halves.length - 1);
  let x = 0;
  halves.forEach((h) => { h.x = x; x += h.len + GAP; });
  const pct = (v) => `${((100 * v) / total).toFixed(2)}%`;
  const bars = halves.map((h) => h.v.map((v, i) => { const s = Math.max(1, Math.abs(v) * 48); return `<rect class="${v >= 0 ? "h" : "a"}" x="${(h.x + i + 0.13).toFixed(2)}" y="${(v >= 0 ? 50 - s : 50).toFixed(1)}" width=".74" height="${s.toFixed(1)}"/>`; }).join("")).join("");
  const marks = evs.filter((e) => ["goal", "red", "second"].includes(e.kind)).map((e) => {
    const h = halves[e.q - 1], [, m, add] = /(\d+)'?(?:\+(\d+))?/.exec(e.min) || [];
    if (!h || !m) return "";
    const at = h.x + Math.min(h.len, Math.max(0.5, +m + (+add || 0) - h.at - 0.5));
    return `<span class="${e.team === home.id ? "h" : "a"}" style="left:${pct(at)}" title="${esc(`${e.min} ${e.who[0]?.n || ""}`)}">${SC_IC[e.kind]}</span>`;
  }).join("");
  const ticks = halves.map((h, i) => (i ? `<span style="left:${pct(h.x - GAP / 2)}">${["", "INT", "90'", "105'"][i]}</span>` : "") + (i < 2 ? [15, 30].map((m) => `<span style="left:${pct(h.x + m)}">${h.at + m}'</span>`).join("") : "")).join("");
  return `<div class="card mp-card" style="--mh:${colors[0]};--ma:${colors[1]}"><h3>Pressão</h3><div class="mp-row"><div class="mp-logos">${img(home.logo, home.name)}${img(away.logo, away.name)}</div>
    <div class="mp-plot"><svg viewBox="0 0 ${total.toFixed(1)} 100" preserveAspectRatio="none" role="img" aria-label="Pressão de cada time, minuto a minuto">${halves.slice(1).map((h) => `<path d="M${(h.x - GAP / 2).toFixed(1)} 0V100"/>`).join("")}${bars}</svg>${marks}</div><div class="mp-ticks">${ticks}</div></div></div>`;
}

// ------------------------------------------------------------------ na página do jogo
async function mountShots(d, lg, id, home, away, live) {
  const kind = LEAGUES[lg].has.plays, here = location.hash;
  if (!kind) return;
  const raw = await scPlays(lg, id, !live).catch(() => null);
  if (location.hash !== here) return;
  const mp = app.querySelector(".mp-host"), sm = app.querySelector(".sm-host");
  if (!raw) { if (mp && !mp.firstChild) mp.classList.remove("wait"); return; } // tenta de novo na próxima
  const plays = spScale(raw), shots = shotsOf(plays);
  const teams = [home, away].map((c) => ({ id: String(c.team.id), logo: c.team.logos?.[0]?.href || c.team.logo, name: c.team.displayName,
    total: +(d.boxscore?.teams?.find((t) => t.team?.id === c.team.id)?.statistics?.find((s) => s.name === "totalShots")?.displayValue || 0) })); // no Paulista faltam alguns lances
  if (mp) {
    const halves = pressure(plays, teams[0].id, live);
    mp.dataset.loaded = "1"; // paint() não mexe mais aqui
    mp.classList.remove("wait");
    mp.innerHTML = halves ? pressureHTML(halves, scEvents(d), ...teams, scColors(lg, home.team, away.team)) : "";
  }
  if (sm) {
    sm.dataset.loaded = "1";
    if (!shots.some((s) => s.x != null)) { sm.innerHTML = ""; return; }
    const names = Object.fromEntries((d.rosters || []).flatMap((t) => t.roster || []).map((x) => [String(x.athlete?.id), x.athlete?.displayName]));
    const old = sm.sm?.id === id ? sm.sm : null;
    sm.sm = { id, lg, shots, teams, names, xg: shots.some((s) => s.xg != null), team: old?.team || teams[0].id, pick: old?.pick };
    if (!old || shots.length !== old.shots.length || shots.some((s, i) => s.kind !== old.shots[i].kind || s.xg !== old.shots[i].xg)) smDraw(sm);
    else Object.assign(sm.sm, { list: old.list, cur: old.cur });
  }
}
