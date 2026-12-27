/* Fórmula 1: o evento é a sessão (treino, quali, sprint, corrida) e a página do jogo é a etapa inteira.
   Dados de scripts/f1.py: data/f1.json (pilotos e equipes, como se fossem times), data/schedule-f1.json (etapas) e data/f1/ (resultados por ano, pistas, campeões, histórico). */
"use strict";

const F1_SESSION = { fp1: ["Treino 1", "TL1"], fp2: ["Treino 2", "TL2"], fp3: ["Treino 3", "TL3"], sq: ["Sprint quali", "S. quali"], sprint: ["Sprint", "Sprint"], quali: ["Quali", "Quali"], race: ["Corrida", "Corrida"] };
const F1_COLORS = { Mercedes: "00A19B", Ferrari: "E8002D", "Red Bull": "3671C6", McLaren: "FF8000", "Racing Bulls": "6692FF", Alpine: "0093CC", Haas: "8C9094", Audi: "A3122A", Williams: "1868DB", "Aston Martin": "229971", Cadillac: "5B6167",
  Sauber: "3FAE6B", "Alfa Romeo": "900000", AlphaTauri: "2B4562", "Toro Rosso": "469BFF", Renault: "D9A900", "Racing Point": "E36FA5", "Force India": "E36FA5", Lotus: "A98B4F", Caterham: "005030", Marussia: "6E0000", Manor: "C93A3A", HRT: "8A7A55", Virgin: "C82E37", Brawn: "80A000" };
const F1_OUT = { dnf: "Abandonou", dns: "Não largou", dsq: "Desclassificado" };

// ------------------------------------------------------------------ dados
let f1Weeks = []; // etapas da temporada e da seguinte, como vêm do calendário
const f1Live = {}; // sessão ao vivo: { id: { rows, lap } }, do placar da ESPN
const f1Files = {};
const f1File = (name) => (f1Files[name] = f1Files[name] || load(`f1/${name}`).catch((e) => { delete f1Files[name]; throw e; }));
const f1Drivers = () => state.f1?.conferences[0].teams || [];
const f1Teams = () => state.f1?.conferences[1].teams || [];
const f1Driver = (id) => f1Drivers().find((d) => d.id === String(id));
const f1TeamBy = (name) => f1Teams().find((t) => t.name === name);
const f1Color = (team) => `#${F1_COLORS[team] || f1TeamBy(team)?.color || "8a8a8a"}`;
const f1Flag = (cc) => (cc ? img(`https://a.espncdn.com/i/teamlogos/countries/500/${cc}.png`, "", "f1-flag") : "");
const f1Of = (d) => `<i class="f1-bar" style="--c:${f1Color(d)}"></i>`;
// nome do piloto; quem não está na temporada atual vem do arquivo do ano
const f1Name = (id, people) => people?.[id]?.[0] || f1Driver(id)?.name || "";
const f1Short = (id, people) => f1Name(id, people).replace(/ Jr\.$/, "").split(" ").slice(1).join(" ") || f1Name(id, people);
const f1Link = (id, people, text) => `<a href="#/time/f1/${esc(id)}">${esc(text || f1Name(id, people))}</a>`;
const f1Began = () => f1Drivers().some((d) => d.pts); // antes da primeira corrida ninguém tem posição
const f1Pts = (v) => num(v || 0);
const f1Time = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const f1Sec = (t) => (t ? t.split(":").reduce((s, x) => s * 60 + +x, 0) : null);
// tempo da ESPN com vírgula: "1:27.798" vira "1:27,798"
const f1T = (t) => String(t || "").replace(/^\+?0:/, (m) => (m[0] === "+" ? "+" : "")).replace(".", ",");
const f1Times = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
// "6 a 8 mar"; quando o fim de semana vira o mês, "30 out a 1 nov"
function f1Dates(w) {
  const xs = w.games || w.sessions || [];
  const [a, b] = [xs[0], xs[xs.length - 1]].map((g) => dayOf(g?.d || w.date));
  const m = (d) => dayText(d, { month: "short" });
  return a === b ? `${+a.slice(8)} ${m(a)}` : m(a) === m(b) ? `${+a.slice(8)} a ${+b.slice(8)} ${m(b)}` : `${+a.slice(8)} ${m(a)} a ${+b.slice(8)} ${m(b)}`;
}
const f1Href = (w, k) => `#/jogo/f1/${w.y && w.y < state.f1.season ? `${w.y}-` : ""}${w.k || w.id}${k ? `/${k}` : ""}`;
const f1Season = (y = state.f1.season) => f1Weeks.filter((w) => w.y === y);
// sessão com o que o placar trouxe de mais novo
const f1Game = (g) => state.f1.games.find((x) => x.id === g.i) || { id: g.i, k: g.k, date: g.d, end: g.e, state: g.st, completed: !!g.c, top: g.top };
const f1Over = (w) => f1Game(w.games[w.games.length - 1]).state === "post";
const f1Next = () => f1Weeks.find((w) => !w.off && !f1Over(w));
const f1Last = () => [...f1Weeks].reverse().find((w) => !w.off && f1Over(w));

const f1Sum = (e, k) => (e.sessions.find((s) => s.k === k)?.rows || []);
// pole oficial; punição pode fazer outro largar em primeiro
const f1Pole = (e) => e.pole || f1Sum(e, "race").find((r) => r.g === 1)?.a;
// posição e pontos de quem está na linha, para as tabelas de etapa a etapa
const f1Pos = (r) => (!r ? "" : r.o === "dnf" ? "Ab" : r.o === "dns" ? "NL" : r.o === "dsq" ? "DSQ" : r.p);
const f1Gain = (r) => { const n = r.g && !r.o ? r.g - r.p : 0; return n ? `<span class="f1-gain ${n > 0 ? "pos" : "neg"}">${n > 0 ? "▲" : "▼"}${Math.abs(n)}</span>` : ""; };

// ------------------------------------------------------------------ calendário e placar
const f1FromFile = (s) => { f1Weeks = s.weeks; return s.weeks.filter((w) => !w.off).flatMap((w) => w.games.map((g) => ({ id: g.i, week: w.k, k: g.k, name: w.n, cc: w.cc, date: g.d, end: g.e, state: g.st, completed: !!g.c, top: g.top, status: "", teams: [] }))); };
function f1FromBoard(x) {
  return (x.events || []).flatMap((ev) => (ev.competitions || []).filter((c) => c.status?.type?.name !== "STATUS_CANCELED").map((c) => {
    const kind = c.status?.type || {}, who = (c.competitors || []).filter((p) => p.order).sort((a, b) => a.order - b.order);
    if (kind.state !== "pre" && who.length) f1Live[c.id] = { lap: c.status.period || 0, rows: who.map((p) => ({ a: String(p.id), p: p.order, name: p.athlete?.displayName })) };
    return { id: c.id, week: ev.id, date: c.date, state: kind.state, completed: !!kind.completed, teams: [], ...(kind.state !== "pre" ? { top: who.slice(0, 3).map((p) => String(p.id)) } : {}) };
  }));
}
// chamado por LIVE.f1 (live.js): só as sessões que o site já conhece; as outras vêm do calendário
function f1Merge(x) {
  const fresh = Object.fromEntries(f1FromBoard(x).map((g) => [g.id, g]));
  state.f1.games = state.f1.games.map((g) => (fresh[g.id] ? { ...g, ...fresh[g.id] } : g));
}
const f1Status = (g) => (g.state === "in" ? (["race", "sprint"].includes(g.k) && f1Live[g.id]?.lap ? `Volta ${f1Live[g.id].lap}` : "") : "");

function f1Row(lg, g, withDay = false) {
  const live = isLiveNow(g), href = `#/jogo/f1/${g.week}/${g.k}`;
  const when = g.state === "pre" ? `<b>${f1Time(g.date)}</b>` : live ? `<b class="live">Ao vivo</b><span>${f1Status(g)}</span>` : isStaleLive(g) ? "atualizando…" : "Fim";
  const first = g.top?.[0], d = first && f1Driver(first);
  return `<div class="gr f1-gr clickable${live ? " is-live" : ""}${g.k === "race" ? " main" : ""}" data-href="${href}">
    <a class="gr-when" href="${href}">${withDay ? `<span>${shortDay(dayOf(g.date))}</span>` : ""}${when}</a>
    <div class="gr-teams"><span class="gr-team">${f1Flag(g.cc)}<span>${esc(g.name || "")}</span></span><span class="muted small">${F1_SESSION[g.k]?.[0] || ""}</span></div>
    ${d && g.state !== "pre" ? `<a class="f1-first" href="#/time/f1/${d.id}"><small>${live ? "líder" : "1º"}</small>${f1Of(d.team)}${esc(f1Short(d.id))}</a>` : ""}</div>`;
}

// ------------------------------------------------------------------ resumo
const f1Top = (n, id, people, sub, value, team) => `<a class="top-row" href="#/time/f1/${esc(id)}"><span class="top-n">${n}</span>${f1Of(team)}<span class="top-name"><b>${esc(f1Name(id, people))}</b>${sub ? `<span class="muted small">${esc(sub)}</span>` : ""}</span><strong>${value}</strong></a>`;
const f1TopTeam = (t, n) => `<a class="top-row" href="#/time/f1/${esc(t.id)}"><span class="top-n">${n}</span>${img(t.logo)}<span class="top-name"><b>${esc(t.name)}</b></span><strong>${f1Pts(t.pts)}</strong></a>`;
const f1Card = (title, href, more, body, side = "") => (body ? `<section class="card gl"><div class="gl-head"><b>${title}</b>${side ? `<span>${side}</span>` : ""}</div>${body}${href ? `<a class="gl-more" href="${href}">${more}</a>` : ""}</section>` : "");
const f1Map = (c, cls = "") => (c?.map ? `<img class="f1-map ${cls}" src="https://a.espncdn.com/i/venues/f1/circuit${isDark() ? "-dark" : ""}/${c.map}.svg" alt="Traçado: ${esc(c.name)}" onerror="this.remove()">` : "");
const f1Sessions = (w) => `<div class="f1-ses">${w.games.map((g) => {
  const x = f1Game(g), live = isLiveNow(x);
  return `<a href="${f1Href(w, g.k)}" class="${g.k === "race" ? "main" : ""}"><b>${F1_SESSION[g.k][0]}</b><span>${dayText(dayOf(g.d), { weekday: "short", day: "numeric", month: "short" })}</span><strong>${live ? '<span class="live">Ao vivo</span>' : x.state === "post" ? "Fim" : f1Time(g.d)}</strong></a>`;
}).join("")}</div>`;
function f1Away(w) {
  const days = Math.round((Date.parse(`${dayOf(w.games[0].d)}T12:00Z`) - Date.parse(`${dayOf(Date.now())}T12:00Z`)) / 864e5);
  return days > 1 ? `em ${days} dias` : days === 1 ? "amanhã" : "neste fim de semana";
}

async function f1Home() {
  const here = location.hash;
  if (app.dataset.view !== here) app.innerHTML = '<p class="muted">Carregando…</p>';
  const [rep, tracks] = await Promise.all([loadReport(), f1File("circuits").catch(() => ({})), loadSchedule(["f1"])]);
  if (location.hash !== here) return;
  const next = f1Next(), last = f1Last(), c = next && tracks[next.c];
  const coming = f1Weeks.filter((w) => !w.off && !f1Over(w) && w !== next); // a próxima já tem o quadro dela
  const race = last?.games.find((g) => g.k === "race"), podium = race && f1Game(race).top;
  const items = (rep.f1?.items || []).slice(0, 3), news = (rep.f1?.news || []).slice(0, 4);
  const table = leadersHTML([["fd", "Pilotos"], ["ft", "Equipes"]], (k) => (k === "ft" ? f1Teams().slice(0, 5).map((t, i) => f1TopTeam(t, i + 1)) : f1Drivers().slice(0, 5).map((d) => f1Top(d.seed, d.id, null, d.team, f1Pts(d.pts), d.team))).join(""));
  homePage("f1", {
    stage: next ? f1Card(`${next.n.replace(/^GP d\S+ /, "GP ")}`.length > 24 ? next.n : next.n, f1Href(next), "Ver a etapa", `<div class="f1-next"><div>${f1Flag(next.cc)}<div><b>${esc(c?.name || "")}</b><span class="muted small">${esc(c?.city || "")} · ${f1Dates(next)}</span></div></div>${f1Map(c)}</div>${f1Sessions(next)}`, f1Away(next)) : "",
    next: nextCard("f1", "Próximas corridas", coming, { row: (w) => f1Gp(w), all: `Ver todas as ${coming.length} corridas`, tab: "Todas as corridas" }),
    last: podium?.length ? f1Card(last.n, f1Href(last, "race"), "Resultado completo", podium.map((id, i) => f1Top(i + 1, id, null, f1Driver(id)?.team || "", [25, 18, 15][i], f1Driver(id)?.team)).join(""), "última etapa") : "",
    table: f1Card(`Campeonato ${state.f1.season}`, "#/f1", "Tabela completa", table),
    news: f1Card("Destaques", "#/report/f1", "Todas as notícias", items.length || news.length ? `<div class="rep-top gl-pad">${items.map((it) => reportItemHTML("f1", it)).join("")}</div>${news.length ? `<ul class="news gl-pad">${news.map(newsLink).join("")}</ul>` : ""}` : ""),
  }, "f1-home");
}

// ------------------------------------------------------------------ aba Corridas
let f1Year = null; // temporada aberta em Corridas e Grid; null = a atual
const f1YearSeg = (years, on) => (years.length > 1 ? `<div class="seg fill" data-f1-years>${years.map((y) => `<button type="button" data-f1-year="${y}" class="${y === on ? "on" : ""}">${y}</button>`).join("")}</div>` : "");
function f1Gp(w, people = null) {
  const race = w.games.find((g) => g.k === "race"), g = race && f1Game(race), won = g?.state === "post" && g.top?.[0], team = won && (w.team || f1Driver(won)?.team);
  const live = w.games.some((x) => isLiveNow(f1Game(x)));
  return `<a class="f1-gp${w.off ? " off" : ""}" href="${w.off ? "#/f1/jogos" : f1Href(w)}"><span class="f1-r">${w.r || ""}</span>${f1Flag(w.cc)}<span class="f1-gpn"><b>${esc(w.n)}</b><span class="muted small">${f1Dates(w)}${w.games.some((x) => x.k === "sprint") ? " · sprint" : ""}</span></span>
      ${w.off ? '<span class="muted small">Cancelada</span>' : live ? '<span class="live">Ao vivo</span>' : won ? `<span class="f1-won">${f1Of(team)}${esc(f1Short(won, people))}</span>` : `<span class="muted small">${race ? `${dayText(dayOf(race.d), { weekday: "short" })} ${f1Time(race.d)}` : ""}</span>`}</a>`;
}
const f1Races = (lg, y = state.f1.season, weeks = null, people = null) => `<section class="card gl"><div class="gl-list">${weeks.map((w) => f1Gp(w, people)).join("")}</div></section>`;
async function f1Calendar() {
  const here = location.hash;
  if (!f1Weeks.length) { app.innerHTML = '<p class="muted">Carregando…</p>'; await loadSchedule(["f1"]); if (location.hash !== here) return; }
  const years = [...new Set(f1Weeks.map((w) => w.y))];
  if (!years.length) { app.innerHTML = '<p class="muted">Não consegui carregar as corridas agora.</p>'; return; }
  const on = years.includes(f1Year) ? f1Year : f1Next()?.y || years[0], weeks = f1Season(on);
  const fresh = paint(`<h2 class="sr-only">Corridas</h2>${f1YearSeg(years, on)}${f1Races("f1", on, weeks)}`);
  const at = weeks.findIndex((w) => w === f1Next());
  if (fresh && f1Year == null && at > 3) app.querySelectorAll(".f1-gp")[at - 1].scrollIntoView({ block: "center" });
}
app.addEventListener("click", (e) => {
  const b = e.target.closest("[data-f1-year]");
  if (!b) return;
  f1Year = +b.dataset.f1Year;
  delete app.dataset.view;
  if (/grid$/.test(location.hash)) f1Garage(); else f1Calendar();
});

// ------------------------------------------------------------------ campeonato
const f1Tabs = (on) => subTabs(on, [["pilotos", "Pilotos", "#/f1"], ["construtores", "Equipes", "#/f1/construtores"], ["evolucao", "Evolução", "#/f1/evolucao"]]);
const f1Star = (id) => (favs.has("f1", id) ? ` <span title="Favorito">★</span>` : "");
// linhas: [posição, id, nome, equipe, pontos, vitórias, pódios, poles]
function f1Table(rows, team = false) {
  const top = rows[0]?.[4] || 0;
  return `<div class="card"><table class="f1-tbl"><thead><tr><th class="n">#</th><th class="l">${team ? "Equipe" : "Piloto"}</th>${team ? "" : '<th class="l hide-sm">Equipe</th>'}<th title="Vitórias">V</th><th title="Pódios">Pód.</th><th class="hide-sm">Poles</th><th class="hide-sm" title="Distância para o líder">Dif.</th><th>Pts</th></tr></thead>
    <tbody>${rows.map(([n, id, name, t, pts, w, pod, pole]) => `<tr><td class="n">${n}</td><td class="l"><a class="f1-who" href="${id ? `#/time/f1/${esc(id)}` : "#/f1/construtores"}">${f1Of(t)}<span><b>${esc(name)}${id ? f1Star(id) : ""}</b>${team ? "" : `<small class="only-sm">${esc(t || "")}</small>`}</span></a></td>
      ${team ? "" : `<td class="l hide-sm">${esc(t || "")}</td>`}<td>${w || ""}</td><td>${pod || ""}</td><td class="hide-sm">${pole || ""}</td><td class="hide-sm muted">${pts < top ? `−${num(top - pts)}` : ""}</td><td><b>${f1Pts(pts)}</b></td></tr>`).join("")}</tbody></table></div>`;
}
const f1DriverRows = () => f1Drivers().map((d) => [d.seed, d.id, d.name, d.team, d.pts, d.w, d.pod, d.pole]);
const f1TeamRows = () => f1Teams().map((t) => [t.seed, t.id, t.name, t.name, t.pts, t.w, t.pod, t.pole]);

// pontos somados etapa a etapa: { labels, series: [{ id, name, pts: [] }] }
function f1Evolution(d, byTeam) {
  const done = d.events.filter((e) => f1Sum(e, "race").length), sum = {};
  done.forEach((e, i) => ["sprint", "race"].forEach((k) => f1Sum(e, k).forEach((r) => {
    const who = byTeam ? r.t : r.a;
    (sum[who] = sum[who] || Array(done.length).fill(0))[i] += (r.pt || 0) + (r.sp || 0);
  })));
  return { events: done, series: Object.entries(sum).map(([id, xs]) => { let t = 0; return { id, pts: xs.map((x) => (t += x)) }; }).sort((a, b) => b.pts.at(-1) - a.pts.at(-1)) };
}
// gráfico de linhas dos cinco primeiros, com os valores da etapa tocada
function f1Chart(ev, nameOf) {
  const W = 640, H = 300, L = 38, R = 66, T = 12, B = 26, top = ev.series.slice(0, 5), n = ev.events.length;
  const max = Math.max(1, ...top.map((s) => s.pts.at(-1))), step = [10, 20, 25, 50, 100, 200].find((x) => max / x <= 5) || 200;
  const x = (i) => L + (n > 1 ? (i * (W - L - R)) / (n - 1) : 0), y = (v) => T + (H - T - B) * (1 - v / max);
  // nomes no fim das linhas sem encostar um no outro
  const ends = top.map((s, i) => ({ i, y: y(s.pts.at(-1)) })).sort((a, b) => a.y - b.y);
  ends.forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1].y + 20); });
  for (let i = ends.length - 1, lim = H - B; i >= 0; i--) { ends[i].y = Math.min(ends[i].y, lim); lim = ends[i].y - 20; }
  const grid = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  const every = Math.ceil(n / 8);
  return `<div class="f1-chart" data-f1-chart>
    <div class="f1-legend">${top.map((s, i) => `<span><i style="--c:var(--viz-${i + 1})"></i>${esc(nameOf(s.id))}<b data-v="${i}">${num(s.pts.at(-1))}</b></span>`).join("")}<em data-at>${esc(ev.events[n - 1].n)}</em></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Pontos somados etapa a etapa">
      ${grid.map((v) => `<path class="g" d="M${L} ${y(v)}H${W - R}"/><text class="ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
      ${ev.events.map((e, i) => (i % every ? "" : `<text class="ax" x="${x(i)}" y="${H - 7}" text-anchor="middle">${i + 1}</text>`)).join("")}
      <path class="cross" data-cross d="M${x(n - 1)} ${T}V${H - B}"/>
      ${top.map((s, i) => `<path class="ln" style="stroke:var(--viz-${i + 1})" d="${s.pts.map((v, j) => `${j ? "L" : "M"}${x(j).toFixed(1)} ${y(v).toFixed(1)}`).join("")}"/>`).join("")}
      ${top.map((s, i) => `<circle data-dot="${i}" r="4.5" style="fill:var(--viz-${i + 1})" cx="${x(n - 1)}" cy="${y(s.pts.at(-1))}"/>`).join("")}
      ${ends.map((e) => `<text class="end" x="${W - R + 9}" y="${e.y + 4}">${esc(nameOf(top[e.i].id, true))}</text>`).join("")}
    </svg></div>`;
}
function f1BindChart(ev) {
  const box = app.querySelector("[data-f1-chart]"), svg = box?.querySelector("svg");
  if (!svg) return;
  const W = 640, L = 38, R = 66, T = 12, H = 300, B = 26, n = ev.events.length, top = ev.series.slice(0, 5), max = Math.max(1, ...top.map((s) => s.pts.at(-1)));
  const show = (i) => {
    const x = L + (n > 1 ? (i * (W - L - R)) / (n - 1) : 0);
    box.querySelector("[data-cross]").setAttribute("d", `M${x} ${T}V${H - B}`);
    box.querySelector("[data-at]").textContent = ev.events[i].n;
    top.forEach((s, j) => {
      box.querySelector(`[data-v="${j}"]`).textContent = num(s.pts[i]);
      const c = box.querySelector(`[data-dot="${j}"]`);
      c.setAttribute("cx", x);
      c.setAttribute("cy", T + (H - T - B) * (1 - s.pts[i] / max));
    });
  };
  const at = (e) => { const b = svg.getBoundingClientRect(), px = ((e.clientX - b.left) / b.width) * W; return Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1)))); };
  svg.addEventListener("pointermove", (e) => show(at(e)));
  svg.addEventListener("pointerdown", (e) => show(at(e)));
  svg.addEventListener("pointerleave", () => show(n - 1));
}
// todas as etapas lado a lado: posição de cada piloto
function f1Grid(d, order) {
  const evs = d.events.filter((e) => f1Sum(e, "race").length), at = Object.fromEntries(evs.map((e) => [e.id, Object.fromEntries(f1Sum(e, "race").map((r) => [r.a, r]))]));
  const cls = (r) => (!r ? "" : r.o ? "out" : r.p === 1 ? "p1" : r.p === 2 ? "p2" : r.p === 3 ? "p3" : r.pt ? "pts" : "");
  return `<div class="card"><div class="scroll"><table class="f1-grid"><thead><tr><th class="l">Piloto</th>${evs.map((e) => `<th title="${esc(e.n)}"><a href="${f1Href({ y: d.season, id: e.id }, "race")}">${f1Flag(e.cc) || e.r}</a></th>`).join("")}</tr></thead>
    <tbody>${order.map((id) => `<tr><td class="l">${f1Link(id, d.drivers, f1Short(id, d.drivers))}</td>${evs.map((e) => { const r = at[e.id][id]; return `<td><span class="${cls(r)}">${f1Pos(r)}</span></td>`; }).join("")}</tr>`).join("")}</tbody></table></div></div>`;
}
let f1EvoBy = "d";
async function f1Standings(item, page) {
  if (page === "construtores") { paint(`${f1Tabs("construtores")}${f1Table(f1TeamRows(), true)}`); return; }
  if (page !== "evolucao") { paint(`${f1Tabs("pilotos")}${f1Table(f1DriverRows())}`); return; }
  const here = location.hash;
  if (app.dataset.view !== here) app.innerHTML = `${f1Tabs("evolucao")}<p class="muted">Carregando…</p>`;
  const d = await f1File(state.f1.season).catch(() => null);
  if (location.hash !== here) return;
  f1DrawEvolution(d, f1Tabs("evolucao"), f1Drivers().map((x) => x.id));
}
function f1DrawEvolution(d, head, order) {
  const byTeam = f1EvoBy === "t", ev = d && f1Evolution(d, byTeam);
  if (!ev?.events.length) { app.innerHTML = `${head}<p class="muted">Aparece depois da primeira corrida.</p>`; return; }
  app.innerHTML = `${head}<div class="card">
      <div class="seg fill" data-f1-evo><button type="button" data-by="d" class="${byTeam ? "" : "on"}">Pilotos</button><button type="button" data-by="t" class="${byTeam ? "on" : ""}">Equipes</button></div>
      ${f1Chart(ev, (id, short) => (byTeam ? (short ? f1TeamBy(id)?.abbr || id.slice(0, 3).toUpperCase() : id) : short ? f1Driver(id)?.abbr || f1Short(id, d.drivers).slice(0, 3).toUpperCase() : f1Short(id, d.drivers)))}</div>
    <h2>Etapa a etapa</h2>${f1Grid(d, order)}`;
  f1BindChart(ev);
  app.querySelector("[data-f1-evo]").addEventListener("click", (e) => { const b = e.target.closest("[data-by]"); if (b) { f1EvoBy = b.dataset.by; f1DrawEvolution(d, head, order); } });
}

// ------------------------------------------------------------------ estatísticas
function f1Stats(d) {
  const s = {}, duel = {};
  const of = (r) => (s[r.a] = s[r.a] || { id: r.a, w: 0, pod: 0, pole: 0, fl: 0, sw: 0, gain: 0, gp: 0, dnf: 0, sumP: 0, fin: 0, q3: 0, top10: 0, team: r.t });
  d.events.forEach((e) => {
    const race = f1Sum(e, "race"), quali = f1Sum(e, "quali");
    race.forEach((r) => {
      const x = of(r);
      x.team = r.t;
      if (r.o !== "dns") x.gp += 1;
      if (r.p === 1) x.w += 1;
      if (r.p <= 3 && !r.o) x.pod += 1;
      if (r.p <= 10 && !r.o) x.top10 += 1;
      if (r.a === f1Pole(e)) x.pole += 1;
      if (r.b != null) x.fl += 1;
      if (r.o === "dnf") x.dnf += 1;
      if (r.g && !r.o) { x.gain += r.g - r.p; x.sumP += r.p; x.fin += 1; }
    });
    f1Sum(e, "sprint").forEach((r) => { if (r.p === 1) of(r).sw += 1; });
    quali.forEach((r) => { if (r.q?.[2]) of(r).q3 += 1; });
    // duelo entre companheiros: quem ficou na frente na mesma etapa
    [["q", quali], ["r", race]].forEach(([k, rows]) => {
      const teams = {};
      rows.forEach((r) => (teams[r.t] = teams[r.t] || []).push(r));
      Object.entries(teams).forEach(([t, xs]) => {
        if (xs.length !== 2) return;
        const [a, b] = xs, key = [a.a, b.a].sort().join("-");
        const x = (duel[key] = duel[key] || { t, ids: [a.a, b.a].sort(), q: [0, 0], r: [0, 0], pts: [0, 0] });
        // os dois fora da corrida não contam
        if (!(k === "r" && a.o && b.o)) x[k][x.ids.indexOf(a.a)] += 1;
      });
    });
    ["sprint", "race"].forEach((k) => f1Sum(e, k).forEach((r) => { const x = Object.values(duel).find((z) => z.t === r.t && z.ids.includes(r.a) && f1Sum(e, k).some((o) => o.a === z.ids.find((i) => i !== r.a) && o.t === r.t)); if (x) x.pts[x.ids.indexOf(r.a)] += (r.pt || 0) + (r.sp || 0); }));
  });
  return { list: Object.values(s), duels: Object.values(duel) };
}
const F1_BOARDS = [
  ["w", "Vitórias"], ["pod", "Pódios"], ["pole", "Poles"], ["fl", "Voltas mais rápidas"], ["top10", "Corridas nos pontos"], ["q3", "Vezes no Q3"], ["avg", "Média de chegada", 1], ["gain", "Posições ganhas na corrida"], ["dnf", "Abandonos"],
];
function f1StatsHTML(d) {
  const { list, duels } = f1Stats(d), least = Math.max(...list.map((x) => x.gp)) / 2;
  list.forEach((x) => { x.avg = x.fin && x.gp >= least ? Math.round((x.sumP / x.fin) * 10) / 10 : null; });
  const board = ([k, title, low]) => {
    const xs = list.filter((x) => (low ? x[k] != null : x[k] > 0)).sort((a, b) => (low ? a[k] - b[k] : b[k] - a[k]) || a.sumP / (a.fin || 1) - b.sumP / (b.fin || 1)).slice(0, 5);
    let n = 0;
    return xs.length ? `<section class="card gl"><div class="gl-head"><b>${title}</b></div>${xs.map((x, i) => { if (!i || xs[i - 1][k] !== x[k]) n = i + 1; return f1Top(n, x.id, d.drivers, x.team, num(x[k]), x.team); }).join("")}</section>` : "";
  };
  const side = (x, k, i) => `<b class="${x[k][i] > x[k][1 - i] ? "" : "muted"}">${num(x[k][i])}</b>`;
  const rows = duels.filter((x) => x.r[0] + x.r[1] >= 3).sort((a, b) => Math.max(...b.pts) - Math.max(...a.pts)).map((x) => {
    if (x.pts[1] > x.pts[0] || (x.pts[1] === x.pts[0] && x.q[1] > x.q[0])) { x.ids.reverse(); ["q", "r", "pts"].forEach((k) => x[k].reverse()); }
    return `<div class="f1-duel"><div class="who">${f1Of(x.t)}${f1Link(x.ids[0], d.drivers, f1Short(x.ids[0], d.drivers))}</div><small>${esc(x.t)}</small><div class="who r">${f1Link(x.ids[1], d.drivers, f1Short(x.ids[1], d.drivers))}</div>
      ${[["q", "Quali"], ["r", "Corrida"], ["pts", "Pontos"]].map(([k, name]) => `<span>${side(x, k, 0)}</span><small>${name}</small><span class="r">${side(x, k, 1)}</span>`).join("")}</div>`;
  });
  return `<div class="gl-all f1-boards">${F1_BOARDS.map(board).join("")}</div>${rows.length ? `<h2>Duelos entre companheiros</h2><div class="f1-duels">${rows.join("")}</div>` : ""}`;
}
async function f1StatsPage() {
  const here = location.hash;
  if (app.dataset.view !== here) app.innerHTML = '<p class="muted">Carregando…</p>';
  const d = await f1File(state.f1.season).catch(() => null);
  if (location.hash !== here) return;
  app.innerHTML = d?.events.some((e) => f1Sum(e, "race").length) ? `<h2 class="sr-only">Estatísticas</h2>${f1StatsHTML(d)}` : '<p class="muted">Aparece depois da primeira corrida.</p>';
}

// ------------------------------------------------------------------ equipes: quem corre em cada uma, nesta temporada e na próxima
function f1Garage() {
  const next = state.f1.grid, years = [state.f1.season, ...(next ? [next.season] : [])], on = years.includes(f1Year) ? f1Year : years[0];
  const pic = (id, name) => { const d = f1Driver(id); return `<a class="f1-seat" href="${id ? `#/time/f1/${esc(id)}` : "#/f1/grid"}">${f1Photo(d || { name })}<span><b>${esc(name)}</b><small class="muted">${d ? f1Flag(d.logo?.match(/500\/(\w+)\.png/)?.[1]) : ""}`; };
  const now = f1Teams().map((t) => [t.name, f1Drivers().filter((d) => d.team === t.name).sort((a, b) => (b.gp || 0) - (a.gp || 0)).map((d) => [d.id, d.name, d.num])]);
  const rows = on === state.f1.season ? now : next.teams;
  const had = Object.fromEntries(now.map(([t, xs]) => [t, xs.filter(([id]) => (f1Driver(id).gp || 0) > 5).map(([id]) => id)]));
  paint(`<h2 class="sr-only">Grid</h2>${f1YearSeg(years, on)}<div class="f1-garage">${rows.map(([team, xs]) => {
    const t = f1TeamBy(team);
    return `<section class="card gl"><a class="gl-head" href="${t ? `#/time/f1/${t.id}` : "#/f1/grid"}">${t ? img(t.logo) : ""}<b>${esc(team)}</b>${icon("right")}</a>${xs.map(([id, name, n]) => `${pic(id, name)}${n ? ` nº ${esc(n)}` : ""}${on !== state.f1.season && !had[team]?.includes(id) ? ' <span class="tag">Novo na equipe</span>' : ""}</small></span></a>`).join("")}</section>`;
  }).join("")}</div>`);
}
const f1Photo = (d, cls = "shot") => (d.photo ? `<img class="${cls}" src="${safeUrl(d.photo)}" alt="" data-n="${esc(d.name)}" loading="lazy" onerror="photoFail(this)">` : `<span class="${cls} no-photo" aria-hidden="true">${esc(initials(d.name))}</span>`);

// ------------------------------------------------------------------ campeões e temporadas passadas
async function f1Champions() {
  const here = location.hash;
  if (app.dataset.view !== here) app.innerHTML = '<p class="muted">Carregando…</p>';
  const xs = await f1File("champions").catch(() => []);
  if (location.hash !== here) return;
  const rank = (k, name) => {
    const n = new Map();
    xs.forEach((c) => { if (c[k]) n.set(c[k], [...(n.get(c[k]) || []), c.y]); });
    const list = [...n].sort((a, b) => b[1].length - a[1].length || b[1][0] - a[1][0]).slice(0, 10);
    return `<section class="card gl"><div class="gl-head"><b>${name}</b></div>${list.map(([who, ys]) => { const c = xs.find((x) => x[k] === who); return `<div class="top-row">${k === "name" ? f1Flag(c.cc) : f1Of(who)}<span class="top-name"><b>${esc(who)}</b><span class="muted small">${f1Years(ys)}</span></span><strong>${ys.length}</strong></div>`; }).join("")}</section>`;
  };
  paint(`<h2>Campeões</h2><div class="gl-all home">${rank("name", "Pilotos com mais títulos")}${rank("t", "Equipes com mais títulos")}</div>
    <h2>Ano a ano</h2><div class="card"><table class="f1-tbl"><thead><tr><th>Ano</th><th class="l">Piloto</th><th class="l hide-sm">Carro</th><th class="hide-sm">V</th><th class="hide-sm">Pts</th><th class="l">Equipes</th></tr></thead><tbody>${xs.map((c) => `<tr><td>${c.y >= LEAGUES.f1.first ? `<a href="${c.y === state.f1.season ? "#/f1" : `#/temporadas/f1/${c.y}`}">${c.y}</a>` : c.y}</td>
      <td class="l"><span class="f1-who">${f1Flag(c.cc)}<span><b>${esc(c.name)}</b><small class="only-sm">${esc(c.car)}</small></span></span></td><td class="l hide-sm">${esc(c.car)}</td><td class="hide-sm">${c.w}</td><td class="hide-sm">${num(c.pts)}</td><td class="l">${esc(c.t || "")}</td></tr>`).join("")}</tbody></table></div>`);
}
// [2026, 2021, 2020, 2019] vira "2019 a 2021, 2026"
function f1Years(ys) {
  const out = [];
  [...ys].sort().forEach((y) => { const l = out.at(-1); if (l && l[1] === y - 1) l[1] = y; else out.push([y, y]); });
  return out.map(([a, b]) => (a === b ? a : b === a + 1 ? `${a}, ${b}` : `${a} a ${b}`)).join(", ");
}
let f1PastTab = "pilotos";
async function f1Past(lg, year) {
  const y = Math.max(pastYear("f1", year), LEAGUES.f1.first), here = location.hash;
  app.innerHTML = '<p class="muted">Carregando…</p>';
  const d = await f1File(y).catch(() => null);
  if (location.hash !== here) return;
  if (!d) { app.innerHTML = '<p class="muted">Não consegui carregar esta temporada agora.</p>'; return; }
  const { list } = f1Stats(d), by = Object.fromEntries(list.map((x) => [x.id, x]));
  const draw = () => {
    const head = `<div class="seg fill" data-f1-past>${[["pilotos", "Pilotos"], ["equipes", "Equipes"], ["corridas", "Corridas"], ["evolucao", "Evolução"], ["stats", "Números"]].map(([k, n]) => `<button type="button" data-p="${k}" class="${k === f1PastTab ? "on" : ""}">${n}</button>`).join("")}</div>`;
    if (f1PastTab === "evolucao") f1DrawEvolution(d, head, d.stand.d.map(([id]) => id));
    else if (f1PastTab === "stats") app.innerHTML = `${head}${f1StatsHTML(d)}`;
    else if (f1PastTab === "corridas") {
      app.innerHTML = `${head}${f1Races("f1", y, d.events.map((e) => { const r = f1Sum(e, "race"); return { ...e, k: e.id, y, team: r[0]?.t, games: e.sessions.map((s) => ({ i: s.i, k: s.k, d: s.d, e: s.d, st: "post", c: 1, top: s.rows?.slice(0, 3).map((x) => x.a) })) }; }).map((w) => (w.games.length ? w : { ...w, games: [{ i: w.k, k: "race", d: w.date, e: w.date, st: "post" }] })), d.drivers)}`;
    } else if (f1PastTab === "equipes") {
      const t = {};
      d.events.forEach((e) => f1Sum(e, "race").forEach((r) => { const x = (t[r.t] = t[r.t] || { w: 0, pod: 0, pole: 0 }); x.w += r.p === 1; x.pod += r.p <= 3 && !r.o; x.pole += r.a === f1Pole(e); }));
      app.innerHTML = `${head}${f1Table(d.stand.t.map(([name, pts], i) => [i + 1, f1TeamBy(name)?.id, name, name, pts, t[name]?.w, t[name]?.pod, t[name]?.pole]), true)}`;
    } else app.innerHTML = `${head}${f1Table(d.stand.d.map(([id, pts], i) => [i + 1, id, f1Name(id, d.drivers), by[id]?.team, pts, by[id]?.w, by[id]?.pod, by[id]?.pole]))}`;
    app.querySelector("[data-f1-past]").addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (b) { f1PastTab = b.dataset.p; draw(); } });
  };
  draw();
}

// ------------------------------------------------------------------ página da etapa
const F1_TYRES = { S: "Macio", M: "Médio", H: "Duro", I: "Intermediário", W: "Chuva", "": "Sem informação" };
const f1Tyre = (k) => `<i class="f1-ty ty-${k || "x"}">${k || "?"}</i>`;
const f1Dec = (v) => (v >= 120 ? `${Math.floor(v / 60)} min` : `${v.toFixed(1).replace(".", ",")} s`);
// trechos de cada piloto com os pneus e, ao tocar na linha, as paradas; ty = { s: [[pneu, da volta, até a volta, uso]], p: [[volta, no box, parado]] }
function f1TyresHTML(s, ty, people) {
  const rows = s.rows.filter((r) => ty?.[r.a]?.s.length);
  if (!rows.length) return "";
  const laps = Math.max(...rows.map((r) => r.l || 0)), used = Object.keys(F1_TYRES).filter((k) => rows.some((r) => ty[r.a].s.some((x) => x[0] === k)));
  const all = rows.flatMap((r) => ty[r.a].p.map((p) => ({ a: r.a, lap: p[0], t: p[2] }))), timed = all.filter((x) => x.t);
  // com muitas paradas sem tempo, a mais rápida pode ser outra
  const best = timed.length >= all.length * 0.9 && timed.length ? timed.reduce((m, x) => (x.t < m.t ? x : m)) : null;
  const line = (r) => {
    const { s: runs, p: stops } = ty[r.a], n = stops.length;
    const steps = [...runs.map((x) => [x[1], 0, `${f1Tyre(x[0])}<span>${F1_TYRES[x[0]]}</span><span>${x[1] === x[2] ? `volta ${x[1]}` : `voltas ${x[1]} a ${x[2]}`}</span><span>${!x[0] ? "" : x[3] ? `usado, ${f1Times(x[3], "volta", "voltas")}` : "novo"}</span>`]),
      ...stops.map((x) => [x[0] + 1, -1, `<i></i><span>Parada na volta ${x[0]}</span><span>${[x[2] && `${f1Dec(x[2])} parado`, x[1] && `${f1Dec(x[1])} no box`].filter(Boolean).join(", ")}</span>`])].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return `<details><summary><span class="n">${f1Pos(r)}</span><b>${esc(f1Short(r.a, people))}</b><span class="f1-run">${runs.map((x) => `<i class="ty-${x[0] || "x"}" style="width:${(((x[2] - x[1] + 1) / laps) * 100).toFixed(2)}%">${(x[2] - x[1] + 1) / laps > 0.07 ? x[0] || "?" : ""}</i>`).join("")}</span><span class="f1-stops" aria-label="${f1Times(n, "parada", "paradas")}">${n}</span></summary>
      <div class="f1-steps">${steps.map(([, k, h]) => `<div class="${k ? "stop" : ""}">${h}</div>`).join("")}</div></details>`;
  };
  return `<section class="card gl f1-tyres"><div class="gl-head"><b>Pneus e paradas</b><span>paradas</span></div>
    <div class="f1-tykey">${used.map((k) => `<span>${f1Tyre(k)}${F1_TYRES[k]}</span>`).join("")}</div>${rows.map(line).join("")}
    ${best ? `<p class="f1-note"><span>Parada mais rápida</span> <b>${esc(f1Short(best.a, people))}</b> ${f1Dec(best.t)}, volta ${best.lap}</p>` : ""}
    <p class="f1-src">Dados: <a href="https://openf1.org" target="_blank" rel="noopener">OpenF1</a>, <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.pt-br" target="_blank" rel="noopener">CC BY-NC-SA 4.0</a></p></section>`;
}
function f1Result(s, people, ty) {
  const rows = s.rows, race = s.k === "race" || s.k === "sprint", first = rows[0]?.x;
  const who = (r) => `<td class="l"><a class="f1-who" href="#/time/f1/${esc(r.a)}">${f1Of(r.t)}<span><b>${esc(f1Name(r.a, people))}${f1Star(r.a)}</b><small>${esc(r.t || "")}</small></span></a></td>`;
  const pos = (r) => `<td class="n">${f1Pos(r)}</td>`;
  if (race) {
    const best = rows.find((r) => r.b != null), stops = (r) => ty?.[r.a]?.p.length ?? r.s, pits = rows.some(stops);
    const gap = (r) => (r.o ? `<span class="muted">${F1_OUT[r.o]}${r.o === "dnf" && r.l ? `<small>volta ${r.l + 1}</small>` : ""}</span>` : r.x ? f1T(r.x) : r.v ? `+${f1Times(r.v, "volta", "voltas")}` : f1T(r.d));
    return `<div class="card"><table class="f1-tbl res"><thead><tr><th class="n">#</th><th class="l">Piloto</th><th>Largada</th>${pits ? '<th class="hide-sm">Paradas</th>' : ""}<th>Tempo</th><th>Pts</th></tr></thead><tbody>${rows.map((r) => `<tr class="${r.o ? "out" : ""}">${pos(r)}${who(r)}<td>${r.g || ""} ${f1Gain(r)}</td>${pits ? `<td class="hide-sm">${stops(r) || ""}</td>` : ""}<td>${gap(r)}</td><td><b>${r.pt ? f1Pts(r.pt) : ""}</b></td></tr>`).join("")}</tbody></table>
      ${best ? `<p class="f1-note"><span>Volta mais rápida</span> <b>${esc(f1Short(best.a, people))}</b> ${f1T(best.b)}</p>` : ""}</div>${f1TyresHTML(s, ty, people)}`;
  }
  if (rows.some((r) => r.q)) {
    const cut = (r) => (r.q?.[2] ? 3 : r.q?.[1] ? 2 : r.q?.[0] ? 1 : 0);
    return `<div class="card"><table class="f1-tbl res"><thead><tr><th class="n">#</th><th class="l">Piloto</th>${[1, 2, 3].map((q) => `<th class="hide-sm">Q${q}</th>`).join("")}<th class="only-sm">Tempo</th></tr></thead><tbody>${rows.map((r, i) => {
      const c = cut(r), t = r.q?.[c - 1] || r.x;
      return `<tr class="${i && c < cut(rows[i - 1]) ? "cut" : ""}">${pos(r)}${who(r)}${[0, 1, 2].map((q) => `<td class="hide-sm">${f1T(r.q?.[q])}</td>`).join("")}<td class="only-sm">${t ? f1T(t) : '<span class="muted">Sem tempo</span>'}${c ? `<small>Q${c}</small>` : ""}</td></tr>`;
    }).join("")}</tbody></table></div>`;
  }
  const base = f1Sec(first);
  return `<div class="card"><table class="f1-tbl res"><thead><tr><th class="n">#</th><th class="l">Piloto</th><th class="hide-sm">Voltas</th><th>Tempo</th><th>Dif.</th></tr></thead><tbody>${rows.map((r, i) => `<tr>${pos(r)}${who(r)}<td class="hide-sm">${r.l || ""}</td><td>${r.x ? f1T(r.x) : '<span class="muted">Sem tempo</span>'}</td><td class="muted">${i && r.x && base ? `+${(f1Sec(r.x) - base).toFixed(3).replace(".", ",")}` : ""}</td></tr>`).join("")}</tbody></table></div>`;
}
// ao vivo (ou recém-acabada, antes de os tempos chegarem) o placar da ESPN só traz a ordem
function f1Order(g) {
  const x = f1Live[g.id], live = isLiveNow(g);
  if (!x) return '<div class="card muted">Esperando os tempos da ESPN.</div>';
  return `<div class="card">${live ? `<p class="f1-note"><span class="live">Ao vivo</span> ${f1Status(g)}</p>` : ""}<table class="f1-tbl res"><thead><tr><th class="n">#</th><th class="l">Piloto</th></tr></thead><tbody>${x.rows.map((r) => { const d = f1Driver(r.a); return `<tr><td class="n">${r.p}</td><td class="l"><a class="f1-who" href="#/time/f1/${esc(r.a)}">${f1Of(d?.team)}<span><b>${esc(d?.name || r.name)}${f1Star(r.a)}</b><small>${esc(d?.team || "")}</small></span></a></td></tr>`; }).join("")}</tbody></table></div>`;
}
const f1Tab = { id: null, k: null };
let f1Timer = null;
async function f1Page(lg, id) {
  const here = location.hash, [, old, eid] = /^(?:(\d{4})-)?(\d+)$/.exec(decodeURIComponent(id || "")) || [], want = location.hash.split("/")[4];
  clearInterval(f1Timer);
  if (app.dataset.view !== here) app.innerHTML = '<p class="muted">Carregando…</p>';
  await loadSchedule(["f1"]);
  // endereço com o número da sessão (avisos antigos) também abre a etapa
  let w = f1Weeks.find((x) => x.k === eid) || f1Weeks.find((x) => x.games.some((g) => g.i === eid));
  const year = +old || w?.y || state.f1.season;
  const [d, tracks, hist, tyres] = await Promise.all([year > state.f1.season ? null : f1File(year).catch(() => null), f1File("circuits").catch(() => ({})), f1File("history").catch(() => null), year < 2023 || year > state.f1.season ? null : f1File(`tyres-${year}`).catch(() => null)]);
  if (location.hash !== here) return;
  const e = d?.events.find((x) => x.id === (w?.k || eid));
  if (!w && e) w = { k: e.id, n: e.n, y: year, c: e.c, cc: e.cc, r: e.r, off: e.off, games: e.sessions.map((s) => ({ i: s.i, k: s.k, d: s.d, e: s.d, st: "post", c: 1, top: s.rows?.slice(0, 3).map((r) => r.a) })) };
  if (!w) { app.innerHTML = '<p class="muted">Etapa não encontrada.</p>'; return; }
  const key = `${year}:${w.k}`;
  const games = w.games.map((g) => ({ ...f1Game(g), k: g.k }));
  if (f1Tab.id !== key || (want && app.dataset.view !== here)) {
    const live = games.find(isLiveNow), done = [...games].reverse().find((g) => g.state === "post"), all = games.every((g) => g.state === "post");
    f1Tab.id = key;
    f1Tab.k = F1_SESSION[want] && games.some((g) => g.k === want) ? want : live?.k || (all ? "race" : done && Date.now() - new Date(done.date) < 4 * 864e5 ? done.k : "etapa");
  }
  const draw = () => {
    const c = tracks[w.c], wins = (hist?.tracks[w.c] || []).filter((x) => x[1] !== w.k && x[0] <= year);
    const facts = [["Voltas", c?.laps], ["Extensão", c?.km ? `${num(c.km)} km` : ""], ["Curvas", c?.turns], ["Distância", c?.dist ? `${Math.round(c.dist)} km` : ""]].filter(([, v]) => v);
    const people = { ...(d?.drivers || {}), ...Object.fromEntries(Object.entries(hist?.drivers || {}).filter(([i]) => !d?.drivers[i]).map(([i, x]) => [i, [x.n]])) };
    const now = w.games.map((g) => ({ ...f1Game(g), k: g.k }));
    const info = `${w.off ? '<div class="card">Etapa cancelada.</div>' : ""}<div class="f1-two"><section class="card gl"><div class="gl-head"><b>Horários</b></div>${f1Sessions(w)}</section>
      ${c ? `<section class="card gl"><div class="gl-head"><b>${esc(c.name)}</b><span>${esc(c.city || "")}</span></div><div class="gl-pad">${f1Map(c, "big")}${facts.length ? `<div class="facts f1-facts">${facts.map(([k, v]) => `<div class="fact"><b>${esc(v)}</b><span>${k}</span></div>`).join("")}</div>` : ""}</div></section>` : ""}
      ${wins.length ? `<section class="card gl"><div class="gl-head"><b>Últimos vencedores aqui</b></div>${wins.slice(0, 5).map(([y, ev, a, t]) => `<a class="top-row" href="${f1Href({ y, id: ev }, "race")}"><span class="top-y">${y}</span>${f1Of(t)}<span class="top-name"><b>${esc(f1Name(a, people))}</b></span><span class="muted small">${esc(t || "")}</span></a>`).join("")}</section>` : ""}</div>`;
    const panel = (g) => {
      const s = e?.sessions.find((x) => x.i === g.id && x.rows?.length);
      if (s && !isLiveNow(g)) return f1Result(s, people, tyres?.sessions[s.i]);
      if (g.state !== "pre") return f1Order(g);
      return `<div class="card f1-wait"><b>${longDay(dayOf(g.date))}, ${f1Time(g.date)}</b></div>`;
    };
    const tabs = [["etapa", "Etapa", info], ...(w.off ? [] : now.map((g) => [g.k, `${isLiveNow(g) ? '<i class="f1-on"></i>' : ""}${F1_SESSION[g.k][1]}`, panel(g)]))];
    paint(`<div class="f1-page"><div class="f1-top">${f1Flag(w.cc)}<div><h1>${esc(w.n)}</h1><div class="muted">${[w.r ? `Etapa ${w.r}` : "", `${f1Dates(w)} ${w.y || year}`, c?.name].filter(Boolean).map(esc).join(" · ")}</div></div></div>${tabsHTML(tabs, tabs.some(([k]) => k === f1Tab.k) ? f1Tab.k : "etapa")}</div>`);
    bindTabs(f1Tab);
  };
  draw();
  // etapa acontecendo: ordem de chegada a cada 20 segundos
  const near = () => w.games.some((g) => { const x = f1Game(g); return x.state === "in" || (x.state === "pre" && new Date(g.d) - Date.now() < 10 * 60e3 && Date.now() - new Date(g.e) < 3 * 36e5); });
  if (year < state.f1.season || !near()) return;
  const tick = async () => {
    if (location.hash !== here) { clearInterval(f1Timer); return; }
    if (document.hidden) return;
    try { f1Merge(await espn(boardUrl("f1"))); if (location.hash === here) draw(); } catch (err) { /* tenta de novo */ }
  };
  tick();
  f1Timer = setInterval(tick, 20e3);
}

// ------------------------------------------------------------------ página do piloto e da equipe
const f1Facts = (xs) => `<div class="facts">${xs.filter(([, v]) => v != null && v !== "").map(([k, v]) => `<div class="fact"><b>${esc(v)}</b><span>${k}</span></div>`).join("")}</div>`;
const f1Bio = (xs) => `<div class="card"><dl class="bio">${xs.filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></div>`;
const f1Place = (s) => String(s || "").split(",").map((x) => x.trim()).filter((x, i, xs) => i === 0 || i === xs.length - 1).map((x, i, xs) => (i === xs.length - 1 ? natPT(x) : x)).join(", ");
const f1WhoTab = { id: null, k: "resumo" };
async function f1Who(lg, id) {
  const here = location.hash, team = f1Teams().find((t) => t.id === id), cur = f1Driver(id);
  app.innerHTML = '<p class="muted">Carregando…</p>';
  const [d, hist, champs] = await Promise.all([f1File(state.f1.season).catch(() => null), f1File("history").catch(() => null), f1File("champions").catch(() => []), loadSchedule(["f1"])]);
  if (location.hash !== here) return;
  const past = hist?.drivers[id];
  if (!team && !cur && !past) { app.innerHTML = '<p class="muted">Piloto não encontrado.</p>'; return; }
  if (f1WhoTab.id !== id) { f1WhoTab.id = id; f1WhoTab.k = "resumo"; }
  const x = team || cur || { id, name: past.n, logo: past.cc && `https://a.espncdn.com/i/teamlogos/countries/500/${past.cc}.png`, photo: headshot("f1", id), titles: champs.filter((c) => c.a === id).map((c) => c.y) };
  const evs = (d?.events || []).filter((e) => !e.off && f1Sum(e, "race").length);
  const mates = team ? f1Drivers().filter((p) => p.team === team.name) : [];
  const rows = [...evs].reverse().map((e) => {
    const has = (r) => (team ? r.t === team.name : r.a === id), race = f1Sum(e, "race").filter(has), quali = f1Sum(e, "quali").filter(has), sp = f1Sum(e, "sprint").filter(has);
    if (!race.length && !quali.length) return "";
    const pts = [...race, ...sp].reduce((s, r) => s + (r.pt || 0), 0);
    const cells = team ? `<td class="l">${race.map((r) => `<span class="f1-in">${esc(f1Driver(r.a)?.abbr || f1Short(r.a, d.drivers))} <b>${f1Pos(r)}</b></span>`).join("")}</td>` : `<td>${race[0]?.g || ""}</td><td><b class="${race[0]?.o ? "muted" : ""}">${f1Pos(race[0])}</b> ${race[0] ? f1Gain(race[0]) : ""}</td>`;
    return `<tr class="clickable" data-href="${f1Href({ id: e.id }, "race")}"><td class="l"><a class="f1-who" href="${f1Href({ id: e.id }, "race")}">${f1Flag(e.cc)}<span><b>${esc(e.n)}</b></span></a></td>${cells}<td>${pts ? `<b>${f1Pts(pts)}</b>` : ""}</td></tr>`;
  }).join("");
  const season = rows ? `<div class="card"><table class="f1-tbl"><thead><tr><th class="l">Etapa</th>${team ? '<th class="l">Chegada</th>' : "<th>Largada</th><th>Chegada</th>"}<th>Pts</th></tr></thead><tbody>${rows}</tbody></table></div>` : "";
  const years = team ? hist?.teams[team.name] : past?.s;
  const table = years?.length ? `<div class="card"><table class="f1-tbl"><thead><tr><th>Ano</th>${team ? "" : '<th class="l">Equipe</th>'}<th>Pos.</th>${team ? "" : '<th class="hide-sm">GPs</th>'}<th>V</th><th>Pód.</th><th>Poles</th><th>Pts</th></tr></thead><tbody>${years.map((r) => {
    const [y, t, n, pts, gp, w, pod, pole] = team ? [r[0], team.name, r[1], r[2], 0, r[3], r[4], r[5]] : r;
    return `<tr><td><a href="${y === state.f1.season ? "#/f1" : `#/temporadas/f1/${y}`}">${y}</a></td>${team ? "" : `<td class="l"><span class="f1-who">${f1Of(t)}<span>${esc(t || "")}</span></span></td>`}<td>${n === 1 ? `<b class="f1-gold">1º</b>` : `${n}º`}</td>${team ? "" : `<td class="hide-sm">${gp}</td>`}<td>${w || ""}</td><td>${pod || ""}</td><td>${pole || ""}</td><td>${f1Pts(pts)}</td></tr>`;
  }).join("")}</tbody></table></div>` : "";
  const c = x.career, age = x.born && Math.floor((Date.now() - Date.parse(x.born)) / 31557600000);
  const list = (ys) => (ys?.length ? `${ys.length} (${f1Years(ys)})` : "");
  const future = state.f1.grid?.teams.find(([, xs]) => xs.some(([i]) => i === id)), was = cur && state.f1.grid && (!future || future[0] !== cur.team);
  const now = team || cur ? `<div class="card team-facts">${f1Facts([["Posição", f1Began() ? `${x.seed}º` : ""], ["Pontos", f1Pts(x.pts)], ["Vitórias", x.w || 0], ["Pódios", x.pod || 0], ["Poles", x.pole || 0], ["Abandonos", x.dnf || 0]])}</div>` : "";
  const resumo = `${now}
    ${team ? `<h2>Pilotos</h2><section class="card gl">${mates.map((p) => f1Top(p.num || "", p.id, null, f1Began() ? `${p.seed}º no campeonato` : "", `${f1Pts(p.pts)}`, p.team)).join("")}</section>` : ""}
    ${c ? `<h2>Carreira</h2><div class="card team-facts">${f1Facts([["Títulos", x.titles?.length || 0], ["GPs", num(c.starts)], ["Vitórias", num(c.wins)], ["Pódios", num(c.podiums)], ["Poles", num(c.poles)], ["Voltas rápidas", num(c.fastestlaps)]])}</div>` : ""}
    <h2>Perfil</h2>${team ? f1Bio([["Nome", esc(x.full)], ["Base", esc(x.base)], ["Carro", esc(x.car)], ["Motor", esc(x.engine)], ["Estreia", esc(x.debut)], ["Títulos de equipes", list(x.titles)], ["Títulos de pilotos", list(x.dtitles)]])
    : f1Bio([["Títulos", list(x.titles)], ["Idade", age ? `${age} anos` : ""], ["Nascimento", [x.born?.split("-").reverse().join("/"), esc(f1Place(x.from))].filter(Boolean).join(" · ")], ["Estreia", esc(x.debut)], ["Primeira vitória", esc(x.win1)], [`Em ${state.f1.grid?.season}`, was ? (future ? esc(future[0]) : "Fora do grid") : ""], ["Equipes", !cur && past ? [...new Set(past.s.map((r) => r[1]))].map(esc).join(", ") : ""]])}`;
  const t = cur && f1TeamBy(cur.team);
  app.innerHTML = `<div class="team-page"><div class="team-top" style="--team:${f1Color(team ? team.name : cur?.team || past?.s[0]?.[1])}">
      ${team ? img(x.logo) : f1Photo(x, "f1-face")}
      <div><h1>${esc(x.name)}</h1><div class="muted f1-sub">${team ? (f1Began() ? `${x.seed}º no campeonato` : esc(x.base || "")) : `${img(x.logo, "", "f1-flag")}${cur ? `<span>${t ? `<a href="#/time/f1/${t.id}">${esc(cur.team)}</a>` : esc(cur.team || "")}${cur.num ? ` · nº ${esc(cur.num)}` : ""}</span>` : `${past.s.at(-1)[0]} a ${past.s[0][0]}`}`}</div></div>
      ${team || cur ? followHTML(`f1:${id}`) : ""}</div>${team || cur ? panelHTML(`f1:${id}`) : ""}
    ${tabsHTML([["resumo", "Resumo", resumo], ["corridas", season ? `Corridas ${state.f1.season}` : "", season], ["anos", table ? "Temporadas" : "", table]], season || f1WhoTab.k !== "corridas" ? f1WhoTab.k : "resumo")}</div>`;
  bindTabs(f1WhoTab);
  paintNotices();
}

// ------------------------------------------------------------------ favoritos
function f1FavCard(lg, t) {
  const team = f1Teams().includes(t) || f1Teams().some((x) => x.id === t.id), last = f1Last(), next = f1Next();
  const top = last && f1Game(last.games.at(-1)).top || [], at = team ? top.findIndex((id) => f1Driver(id)?.team === t.name) : top.indexOf(t.id);
  const res = t.last ? `${t.last}` : at >= 0 ? `${at + 1}º` : "";
  return `<div class="card fav-card">
    <a class="top" href="#/time/f1/${esc(t.id)}">${team ? img(t.logo) : f1Photo(t, "f1-face sm")}<span><b>${esc(t.name)}</b><span class="muted small">Fórmula 1${team ? "" : ` · ${esc(t.team || "")}`}</span></span></a>
    <div class="fav-alerts">${followHTML(`f1:${t.id}`)}</div>${panelHTML(`f1:${t.id}`)}
    <dl><dt>Campeonato</dt><dd>${f1Began() ? `${t.seed}º, ${f1Pts(t.pts)} pontos` : "—"}</dd>
      ${last ? `<dt>Última etapa</dt><dd><a href="${f1Href(last, "race")}">${res ? `${res} · ` : ""}${esc(last.n)}</a></dd>` : ""}
      ${next ? `<dt>Próxima</dt><dd><a href="${f1Href(next)}">${esc(next.n)}, ${f1Dates(next)}</a></dd>` : ""}
      ${team ? `<dt>Pilotos</dt><dd>${f1Drivers().filter((d) => d.team === t.name).slice(0, 2).map((d) => esc(f1Short(d.id))).join(" e ")}</dd>` : `<dt>Vitórias no ano</dt><dd>${t.w || 0}</dd>`}</dl></div>`;
}

SPORT_KIT.auto = {
  past: f1Past,
  solo: {
    unit: "Etapa",
    row: f1Row,
    count: (n) => f1Times(n, "sessão", "sessões"),
    mine: (lg) => favs.of(lg).length > 0,
    fromFile: f1FromFile,
    fromBoard: f1FromBoard,
    home: f1Home, parts: [["stage", "Próxima etapa"], ["next", "Próximas corridas"], ["last", "Última etapa"], ["table", "Campeonato"], ["news", "Destaques"]],
    games: f1Calendar,
    page: f1Page,
    who: f1Who,
    card: f1FavCard,
    tags: { win: "Vitória", pole: "Pole", gain: "Recuperação", lap: "Volta mais rápida", champion: "Campeão" },
    notices: { soon: "Antes da largada", start: "Início da sessão", final: "Resultado", news: "Notícias" },
    search(add) {
      add("Corridas", "#/f1/jogos", "calendario etapas etapa gp grande premio grand prix races race datas horarios resultados proxima corrida treino treinos quali classificacao sprint");
      add("Campeonato de pilotos", "#/f1", "classificacao tabela standings pontos mundial pilotos drivers");
      add("Campeonato de equipes", "#/f1/construtores", "classificacao tabela standings pontos mundial construtores constructors equipes");
      add("Evolução dos pontos", "#/f1/evolucao", "grafico chart etapa a etapa corrida a corrida pontos");
      add("Estatísticas", "#/f1/stats", "stats numeros vitorias podios poles pole position voltas mais rapidas abandonos posicoes ganhas companheiros duelos teammate");
      add("Grid", "#/f1/grid", "grid lineup equipes escuderias times pilotos 2026 2027 contratados transferencias");
      add("Campeões", "#/f1/campeoes", "campeao campeoes titulos historia recordes champions senna piquet fittipaldi schumacher hamilton fangio");
      add("Temporadas passadas", "#/temporadas/f1/ultima", "historico arquivo anos anteriores past seasons");
      f1Weeks.filter((w) => !w.off).forEach((w) => add(`${w.n} ${w.y}`, f1Href(w), `gp grande premio grand prix etapa corrida ${w.v || ""}`, { base: 0.1 }));
    },
  },
};
