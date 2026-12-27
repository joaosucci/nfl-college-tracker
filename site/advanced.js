/* Números avançados da NFL (nflverse, scripts/update_nflverse.py): eficiência dos times (EPA), uso do jogador, treinos e Next Gen Stats. */
"use strict";

const advLoads = {};
// arquivo da temporada aberta; null se ainda não existe ou se é da temporada passada
const loadAdv = (name) => (advLoads[name] = advLoads[name] || load(name).catch(() => { delete advLoads[name]; return null; })).then((d) => (d && +d.season === +state.nfl.season ? d : null));
const NFLVERSE = '<a href="https://github.com/nflverse/nflverse-data" target="_blank" rel="noopener">nflverse</a> (<a href="https://creativecommons.org/licenses/by/4.0/deed.pt-br" target="_blank" rel="noopener">CC BY 4.0</a>)';
const signed = (v, d) => { const x = +v.toFixed(d); return `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d })}`; };

// ------------------------------------------------------------------ eficiência dos times
const EPA_KINDS = [["all", "Geral"], ["pass", "Passe"], ["run", "Corrida"]];
// { time: posição } de um lado (off ou def) e um tipo de jogada
function epaRanks(teams, side, kind) {
  const dir = side === "off" ? -1 : 1, ids = Object.keys(teams).sort((a, b) => dir * (teams[a][side][kind][0] - teams[b][side][kind][0]));
  return Object.fromEntries(ids.map((id) => [id, 1 + ids.findIndex((x) => teams[x][side][kind][0] === teams[id][side][kind][0])]));
}
const epaRk = (r, n = 32) => `<span class="rk ${r <= Math.ceil(n * 0.1) ? "top" : r > n - Math.ceil(n * 0.1) ? "bot" : ""}">${r}º</span>`;

// ataque da esquerda para a direita, defesa de baixo para cima: no alto à direita, quem é bom nas duas
function epaChart(teams, kind) {
  const W = 360, H = 330, L = 22, B = 22, P = 16, tm = teamMap("nfl"), ids = Object.keys(teams).filter((id) => tm[id]);
  const x = (id) => teams[id].off[kind][0], y = (id) => -teams[id].def[kind][0], span = (f) => [Math.min(...ids.map(f)), Math.max(...ids.map(f))];
  const scale = ([a, b], from, to) => (v) => from + ((v - a) / (b - a || 1)) * (to - from);
  const sx = scale(span(x), L + P, W - P), sy = scale(span(y), H - B - P, P), mean = (f) => ids.reduce((s, id) => s + f(id), 0) / ids.length;
  const mx = sx(mean(x)), my = sy(mean(y));
  return `<div class="card eff-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ataque e defesa de cada time, em EPA por jogada">
      <path class="eff-axis" d="M${L} 0V${H - B}H${W}"/><path class="eff-mean" d="M${mx} 0V${H - B}M${L} ${my}H${W}"/>
      <text x="${W}" y="${H - 6}" text-anchor="end">Ataque melhor →</text><text transform="translate(14 0) rotate(-90)" text-anchor="end">Defesa melhor →</text>
      ${ids.map((id) => `<a href="#/time/nfl/${id}" data-eff="${id}" aria-label="${esc(tm[id].name)}"><circle cx="${sx(x(id))}" cy="${sy(y(id))}" r="14"/><image href="${esc(logoUrl(tm[id].logo))}" x="${sx(x(id)) - 11}" y="${sy(y(id)) - 11}" width="22" height="22"/></a>`).join("")}
    </svg><div class="eff-tip" hidden></div></div>`;
}
const EFF_COLS = [["off", "Ataque", -1], ["def", "Defesa", 1], ["net", "Saldo", -1], ["offS", "Sucesso ataque", -1], ["defS", "Sucesso defesa", 1]];
async function renderEfficiency(lg) {
  const here = location.hash;
  if (!document.querySelector(".eff")) app.innerHTML = `${statsHead(lg, "eficiencia")}<p class="muted">Carregando…</p>`;
  const d = await loadAdv("epa-nfl");
  if (location.hash !== here) return;
  if (!d) { app.innerHTML = `${statsHead(lg, "eficiencia")}<p class="muted">Ainda não há números desta temporada.</p>`; return; }
  const kind = state.effKind || "all", tm = teamMap(lg), sort = EFF_COLS.find(([k]) => k === state.effSort) || EFF_COLS[2];
  const off = epaRanks(d.teams, "off", kind), def = epaRanks(d.teams, "def", kind);
  const rows = Object.entries(d.teams).filter(([id]) => tm[id]).map(([id, t]) => ({ id, off: t.off[kind][0], def: t.def[kind][0], net: t.off[kind][0] - t.def[kind][0], offS: t.off[kind][1], defS: t.def[kind][1] }))
    .sort((a, b) => sort[2] * (a[sort[0]] - b[sort[0]]));
  const cell = (r, k) => (k === "off" || k === "def" ? `${signed(r[k], 2)} ${epaRk((k === "off" ? off : def)[r.id])}` : k === "net" ? signed(r.net, 2) : `${r[k].toFixed(1).replace(".", ",")}%`);
  app.innerHTML = `${statsHead(lg, "eficiencia", `<div class="seg" id="eff-kind">${EPA_KINDS.map(([k, name]) => `<button type="button" data-k="${k}" class="${k === kind ? "on" : ""}">${name}</button>`).join("")}</div>`)}
    <div class="eff">${epaChart(d.teams, kind)}
    <div><div class="scroll"><table class="odds-tbl team-rank"><thead><tr><th>#</th><th class="l">Time</th>${EFF_COLS.map(([k, name]) => `<th class="sortable ${k === sort[0] ? "on" : ""}" data-k="${k}">${name}${k === sort[0] ? " ▾" : ""}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td><td class="l">${teamLink(lg, tm[r.id])}</td>${EFF_COLS.map(([k]) => `<td class="${k === sort[0] ? "sorted" : ""}">${cell(r, k)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="legend">EPA por jogada: quantos pontos esperados cada jogada soma. Na defesa, quanto menor, melhor. Dados: ${NFLVERSE}.</p></div></div>`;
  app.querySelectorAll("#eff-kind button").forEach((b) => b.addEventListener("click", () => { state.effKind = b.dataset.k; renderEfficiency(lg); }));
  app.querySelectorAll("th.sortable").forEach((th) => th.addEventListener("click", () => { state.effSort = th.dataset.k; renderEfficiency(lg); }));
  // nome e números de quem está debaixo do mouse ou do foco
  const box = app.querySelector(".eff-chart"), tip = box.querySelector(".eff-tip");
  const show = (e) => {
    const a = e.target.closest("[data-eff]");
    tip.hidden = !a;
    if (!a) return;
    const id = a.dataset.eff, c = a.getBoundingClientRect(), b = box.getBoundingClientRect(), t = d.teams[id];
    tip.innerHTML = `<b>${esc(tm[id].short)}</b><span>Ataque ${signed(t.off[kind][0], 2)} (${off[id]}º)</span><span>Defesa ${signed(t.def[kind][0], 2)} (${def[id]}º)</span>`;
    tip.style.left = `${Math.max(0, Math.min(b.width - tip.offsetWidth, c.left - b.left + c.width / 2 - tip.offsetWidth / 2))}px`;
    tip.style.top = `${c.top - b.top > tip.offsetHeight + 6 ? c.top - b.top - tip.offsetHeight - 4 : c.bottom - b.top + 4}px`;
  };
  ["pointerover", "focusin"].forEach((k) => box.addEventListener(k, show));
  ["pointerleave", "focusout"].forEach((k) => box.addEventListener(k, () => { tip.hidden = true; }));
}
// quadro no resumo do time
async function fillTeamEpa(id, here) {
  const d = await loadAdv("epa-nfl"), el = document.getElementById("team-epa");
  if (!d?.teams[id] || !el || location.hash !== here) return;
  el.innerHTML = `<section class="card gl"><div class="gl-head"><b>Eficiência</b><span>EPA por jogada</span></div><table class="odds-tbl team-rank team-epa"><thead><tr><th></th>${EPA_KINDS.map(([, name]) => `<th>${name}</th>`).join("")}</tr></thead><tbody>${[["off", "Ataque"], ["def", "Defesa"]]
    .map(([side, name]) => `<tr><td class="l">${name}</td>${EPA_KINDS.map(([k]) => `<td><b>${signed(d.teams[id][side][k][0], 2)}</b> ${epaRk(epaRanks(d.teams, side, k)[id])}</td>`).join("")}</tr>`).join("")}</tbody></table><a class="gl-more" href="#/estatisticas/nfl/eficiencia">Todos os times</a></section>`;
}

// ------------------------------------------------------------------ treinos
const INJ_PT = { Knee: "joelho", Ankle: "tornozelo", Hamstring: "posterior da coxa", Shoulder: "ombro", Groin: "virilha", Concussion: "concussão", Back: "costas", Foot: "pé", Calf: "panturrilha", Illness: "doença", Neck: "pescoço", Quadricep: "quadríceps", Hip: "quadril", Elbow: "cotovelo", Thumb: "polegar", Toe: "dedo do pé", Hand: "mão", Wrist: "punho", Achilles: "tendão de Aquiles", Chest: "peito", Rib: "costela", Ribs: "costelas", Finger: "dedo", Abdomen: "abdômen", Oblique: "oblíquo", Forearm: "antebraço", Pectoral: "peitoral", Shin: "canela", Heel: "calcanhar", Thigh: "coxa", Fibula: "fíbula", Stinger: "nervo do pescoço", Biceps: "bíceps", Triceps: "tríceps", Glute: "glúteo", Eye: "olho", Head: "cabeça", Nose: "nariz", Jaw: "mandíbula", Collarbone: "clavícula" };
const PRACTICE = { F: "treinou completo", L: "treino limitado", D: "não treinou" };
// semana do relatório no jeito do calendário do site: 17 -> "2-17", 19 -> "3-1"; o Super Bowl é "3-4" ou "3-5", conforme o ano
const practiceKeys = (w) => (w <= 18 ? [`2-${w}`] : w === 22 ? ["3-4", "3-5"] : [`3-${w - 18}`]);
// "treino limitado (joelho)", só enquanto o jogo daquela semana não acabou
function practiceText(usage, id, teamId) {
  const p = usage?.players[id]?.p;
  if (!p?.[0]) return "";
  const keys = practiceKeys(usage.week), game = leagueGames("nfl").find((g) => keys.includes(g.k) && g.teams.some((t) => t.id === String(teamId)));
  if (!game || game.state === "post") return "";
  if (/resting/.test(p[1])) return p[0] === "D" ? "poupado do treino" : PRACTICE[p[0]];
  const why = /^Not injury related/.test(p[1]) ? "motivo pessoal" : INJ_PT[p[1]] || String(p[1]).toLowerCase();
  return `${PRACTICE[p[0]]}${why ? ` (${why})` : ""}`;
}

// ------------------------------------------------------------------ uso e Next Gen Stats na página do jogador
const USAGE_ROWS = [["Snaps", 0], ["Alvos", 10], ["Corridas", 10]]; // nome e o mínimo na temporada para a linha aparecer
function usageHTML(p) {
  const weeks = Object.keys(p?.w || {}).map(Number);
  if (!weeks.length) return "";
  const last = Math.max(...weeks), all = Array.from({ length: last }, (_, i) => i + 1);
  const rows = USAGE_ROWS.map(([name, min], i) => ({ name, i, sum: p.a[i], min })).filter((r) => r.sum >= r.min);
  return `<h2>Participação</h2><div class="card use" style="--n:${last}">${rows.map((r) => {
    const top = r.i ? Math.max(40, ...weeks.map((w) => p.w[w][r.i] || 0)) : 100;
    return `<div class="use-head"><b>${r.name}</b><span><strong>${r.sum}%</strong> ${r.i === 0 ? "dos snaps" : r.i === 1 ? "dos passes do time" : "das corridas do time"}</span></div>
      <div class="use-bars">${all.map((w) => { const v = p.w[w] ? p.w[w][r.i] || 0 : null; return `<span title="Semana ${w}: ${v === null ? "não jogou" : `${v}%`}">${v === null ? "" : `<small>${v}</small><i style="height:${Math.max(2, (v / top) * 38).toFixed(0)}px"></i>`}</span>`; }).join("")}</div>`;
  }).join("")}<div class="use-weeks">${all.map((w) => `<small>${w}</small>`).join("")}</div></div>`;
}
// na ordem de NGS, em scripts/update_nflverse.py: [nome, texto do número]
const ngsPct = (x) => `${num(x)}%`, ydsTxt = (x) => `${num(x)} jds`;
const NGS_ROWS = {
  passing: [["Tempo até o passe", (x) => `${num(x)} s`], ["Acerto acima do esperado", (x) => `${signed(x, 1)}%`], ["Distância média do passe", ydsTxt], ["Passes com marcação colada", ngsPct], ["Passe completo mais longo, no ar", ydsTxt]],
  rushing: [["Jardas acima do esperado por corrida", (x) => signed(x, 2)], ["Jardas acima do esperado no ano", (x) => signed(x, 0)], ["Corridas contra 8 ou mais no box", ngsPct], ["Tempo até a linha de scrimmage", (x) => `${num(x)} s`]],
  receiving: [["Separação na hora do passe", ydsTxt], ["Distância do marcador no snap", ydsTxt], ["Distância média do alvo", ydsTxt], ["Fatia das jardas aéreas do time", ngsPct], ["Jardas após a recepção, acima do esperado", (x) => signed(x, 1)]],
};
function ngsHTML(n) {
  if (!n) return "";
  const many = Object.keys(n).length > 1;
  return `<h2>Next Gen Stats</h2><div class="card ngs">${Object.keys(NGS_ROWS).filter((k) => n[k]).map((k) => `${many ? `<h3>${{ passing: "Passe", rushing: "Corrida", receiving: "Recepção" }[k]}</h3>` : ""}<dl class="ngs-list">${NGS_ROWS[k]
    .map(([name, fmt], i) => { const [v, r] = n[k][i] || []; return v == null ? "" : `<dt>${name}</dt><dd>${fmt(v)}${r ? ` <span class="rk${r <= 10 ? " best" : ""}">(${r}º)</span>` : ""}</dd>`; }).join("")}</dl>`).join("")}</div>`;
}
async function fillAdvanced(id, teamId, here) {
  const [d] = await Promise.all([loadAdv("usage-nfl"), loadSchedule(["nfl"])]), el = document.getElementById("advanced");
  if (!d || !el || location.hash !== here) return;
  const html = usageHTML(d.players[id]) + ngsHTML(d.players[id]?.n), now = practiceText(d, id, teamId);
  el.innerHTML = html && `${html}<p class="legend">Dados: ${NFLVERSE}</p>`;
  if (now) document.getElementById("practice").textContent = `Semana ${d.week}: ${now}`;
}
// "Últ. 3: snaps 84% · alvos 29%", para a lista do fantasy
function usageShort(usage, id, pos) {
  const p = usage?.players[id], ws = Object.keys(p?.w || {}).map(Number).sort((a, b) => b - a).slice(0, 3);
  if (!ws.length || !["RB", "WR", "TE"].includes(pos)) return "";
  const avg = (i) => Math.round(ws.reduce((s, w) => s + (p.w[w][i] || 0), 0) / ws.length);
  return `Últ. ${ws.length}: snaps ${avg(0)}%${pos === "RB" ? ` · corr. ${avg(2)}%` : ""} · alvos ${avg(1)}%`;
}
