/* Tênis (ATP e WTA): o "jogo" da aba Jogos é um dia de torneio ("188-2026~2026-07-06") e as partidas daquele dia aparecem dentro dele (scripts/tennis.py).
   Partida: [id, tipo, rodada, data, quadra, lado A, lado B, placar, estado 0/1/2, vencedor 0/1/-1, ocorrência, seed A, seed B]. Lado = id do tenista ou "id-id" na dupla.
   Os mesmos dados chegam de quatro lugares e se juntam em tn.tours: ten.json (dias perto de hoje), matches-ten-<ano>.json (a temporada), o placar do dia e o torneio inteiro na ESPN. */
"use strict";

const TN_KIND = { 1: ["Masculino", "simples masculino"], 2: ["Feminino", "simples feminino"], 3: ["Duplas M", "duplas masculinas"], 4: ["Duplas F", "duplas femininas"], 6: ["Mistas", "duplas mistas"] };
const TN_SIDE = { 1: "m", 2: "w", 3: "m", 4: "w", 6: "x" };
const TN_CAT = { GS: "Grand Slam", 1000: "1000", 500: "500", 250: "250", OLI: "Olimpíada" };
const TN_OFF = { ret: "desistência", wo: "W.O.", can: "cancelado", adi: "adiado", sus: "suspenso" };
const TN_WEIGHT = { GS: 5, Finals: 4, OLI: 4, 1000: 3, 500: 2, 250: 1 };
const tn = { people: {}, tours: {}, briefs: {}, near: null, files: {}, full: {} };

// ------------------------------------------------------------------ dados
const tnFile = (name) => (tn.files[name] = tn.files[name] || load(name).catch((e) => { console.error(e); delete tn.files[name]; return {}; }));
function tnPut(tours, people) {
  Object.entries(people || {}).forEach(([id, p]) => { if (!tn.people[id]?.[1]) tn.people[id] = p; });
  Object.entries(tours || {}).forEach(([tid, ms]) => { const t = (tn.tours[tid] ||= {}); ms.forEach((m) => { if (!t[m[0]] || m[8] >= t[m[0]][8]) t[m[0]] = m; }); }); // dado salvo nunca apaga um placar mais novo
}
const tnReady = () => { const x = state.ten?.near; if (x && tn.near !== x) { tn.near = x; tnPut(x.tours, x.people); } };
const tnSeason = async () => { const y = state.ten.season, d = await tnFile(`matches-ten-${y}`); if (!tn.full[y]) { tn.full[y] = true; tnPut(d.tours, d.people); } };
const tnAll = (tid) => { tnReady(); return Object.values(tn.tours[tid] || {}).filter((m) => m[10] !== "can"); };
const tnDayOf = (m) => (m[3].length === 10 ? m[3] : dayOf(m[3]));
const tnTour = (tid) => tn.briefs[tid];
const tnCat = (g, side) => { const v = side ? g.t[side] : g.t.m || g.t.w; return TN_CAT[v] || v || ""; };
const tnTop = (g) => Math.max(0, ...Object.values(g.t).map((c) => TN_WEIGHT[c] || 0));

// partida da ESPN no formato daqui; serve para o placar do dia e para o torneio inteiro. Igual a compact() em scripts/tennis.py
function tnFrom(c, kind, round, st, court) {
  const flag = (u) => /500\/([a-z]+)\.png/.exec(u || "")?.[1]?.replace("blank", "") || "";
  const [a, b] = [...c.competitors].sort((x, y) => x.order - y.order);
  const side = (x) => {
    if (x.type === "team" || x.roster) {
      const ids = String(x.id).split("-"), names = x.roster?.athletes?.map((p) => [p.displayName, flag(p.flag?.href)]) || String(x.displayName || "").split(" / ").map((n) => [n, ""]);
      if (ids.length !== 2 || ids.some((i) => !/^\d+$/.test(i)) || names.length !== 2) return "";
      const order = x.roster?.athletes?.map((p) => /\/id\/(\d+)/.exec(JSON.stringify(p.links || ""))?.[1]);
      (order?.every(Boolean) ? order : ids).forEach((i, n) => { if (!tn.people[i]) tn.people[i] = names[n]; });
      return ids.join("-");
    }
    const name = x.athlete?.displayName || x.displayName;
    if (!/^\d+$/.test(x.id) || !name || name === "TBD") return "";
    if (!tn.people[x.id]?.[1]) tn.people[x.id] = [name, flag(x.athlete?.flag?.href || x.logo)];
    return String(x.id);
  };
  const tb = (x) => x.tiebreak ?? null, seed = (x) => { const n = x.tournamentSeed || x.curatedRank?.current || 0; return n < 33 ? n : 0; };
  const score = (a.linescores || []).slice(0, (b.linescores || []).length).map((x, i) => { const y = b.linescores[i]; return `${Math.trunc(x.value || 0)}-${Math.trunc(y.value || 0)}${tb(x) != null && tb(y) != null ? `(${tb(x)}-${tb(y)})` : ""}`; }).join(" ");
  const off = { STATUS_RETIRED: "ret", STATUS_WALKOVER: "wo", STATUS_CANCELED: "can", STATUS_POSTPONED: "adi", STATUS_SUSPENDED: "sus" }[st.name] || "";
  const date = c.timeValid === false ? c.date.slice(0, 10) : c.date.replace(/:\d\dZ$/, (s) => (c.date.length > 17 ? "Z" : s));
  return [String(c.competitionId || c.id), String(kind), +round, date, court || "", side(a), side(b), score, { pre: 0, in: 1, post: 2 }[st.state] || 0, a.winner ? 0 : b.winner ? 1 : -1, off, seed(a), seed(b)];
}
const TN_ROUNDS = new Set([1, 2, 3, 4, 5, 6, 7, 15]);
const tnPhase = (r) => (+r === 9 ? 7 : +r || 0); // na Olimpíada, 9 é a disputa do ouro (e 8 a do bronze, que fica de fora)
// a ESPN deu a tenistas novos o id de quem já tinha parado: id -> último ano do antigo, nome e país. Igual a OLD_OWNER em scripts/tennis.py
const TN_OLD_OWNER = { 440: [2015, "Victor Hanescu", "rom"], 3548: [2018, "Mirjana Lucic-Baroni", "cro"], 5029: [2019], 543: [2007], 766: [2007], 3308: [2007], 1119: [2008], 1955: [2013], 2673: [2016], 2904: [2014], 3659: [2018] };
// conserta a chave de um torneio: igual a repair() em scripts/tennis.py. "won" traz os campeões já conferidos
function tnRepair(ms, year, won = {}) {
  ms.forEach((m) => [5, 6].forEach((i) => { m[i] = tnIds(m[i]).map((id) => { const o = TN_OLD_OWNER[id]; if (!o || year > o[0]) return id; tn.people[9e6 + +id] = [o[1] || "Não identificado", o[2] || ""]; return String(9e6 + +id); }).join("-"); }));
  const done = (m) => m[8] === 2 && m[9] >= 0, drop = new Set();
  Object.keys(TN_KIND).forEach((k) => {
    const finals = ms.filter((m) => m[1] === k && m[2] === 7).sort((a, b) => done(a) - done(b) || (a[3] < b[3] ? -1 : 1)), last = finals.pop();
    finals.forEach((m) => { if (m[8] !== 2 && done(last)) drop.add(m); m[2] = 6; });
    const n = last && won[k] ? [last[5], last[6]].indexOf(won[k][0]) : -1;
    if (n < 0) return;
    last[9] = n;
    if (/^[\d() -]+$/.test(won[k][4])) last[7] = n ? tnTurn(won[k][4]) : won[k][4];
  });
  // seguiu na chave sem a ESPN ter o resultado
  ms.forEach((m) => { const on = m[8] === 0 && m[5] && m[6] ? [0, 1].filter((n) => ms.some((x) => x[1] === m[1] && x[2] > m[2] && x[2] < 15 && x[8] === 2 && [x[5], x[6]].includes(m[5 + n]))) : []; if (on.length === 1) { m[8] = 2; m[9] = on[0]; } });
  return ms.filter((m) => !drop.has(m));
}
// placar do dia: junta as partidas e devolve os dias de torneio mexidos, como eventos da aba Jogos
function tnBoard(json) {
  tnReady();
  const touched = new Set();
  (json.sports || []).flatMap((s) => s.leagues || []).flatMap((l) => l.events || []).forEach((e) => {
    const kind = String(e.competitionType?.id), g = tnTour(e.id), st = e.fullStatus?.type;
    if (!TN_SIDE[kind] || !TN_ROUNDS.has(tnPhase(e.round)) || e.competitors?.length !== 2 || !st || !g || (TN_SIDE[kind] !== "x" && !(TN_SIDE[kind] in g.t))) return;
    const m = tnFrom(e, kind, tnPhase(e.round), st, /^[^-]+ - (.+)$/.exec(e.notes?.[0]?.type || "")?.[1]), old = tn.tours[e.id]?.[m[0]];
    // o placar do dia não traz o país de quem joga dupla nem o seed de todos
    if (old) [11, 12].forEach((i) => { m[i] ||= old[i]; });
    (tn.tours[e.id] ||= {})[m[0]] = m;
    if (m[5] && m[6]) touched.add(`${e.id}~${tnDayOf(m)}`);
  });
  return [...touched].map((id) => { const [tid, day] = id.split("~"); return tnDayGame(tnTour(tid), day, tnOn(tid, day)); });
}
const tnOn = (tid, day) => tnAll(tid).filter((m) => m[5] && m[6] && tnDayOf(m) === day);
const tnMonth = (g) => { const [y, m] = addDays(dayOf(g.d), 1).split("-"); return `${MMA_MONTHS[m - 1]} de ${y}`; };
const tnNoon = (d) => (d.length === 10 ? `${d}T12:00Z` : d);
function tnDayGame(g, day, ms) {
  const xs = ms.map((m) => tnNoon(m[3])).sort(), left = ms.filter((m) => m[8] < 2).length, going = ms.some((m) => m[8] === 1) || (left < ms.length && left > 0 && day >= dayOf(Date.now() - 3 * 36e5));
  return { id: `${g.i}~${day}`, date: xs[0], end: new Date(+new Date(xs.at(-1)) + 3 * 36e5).toISOString(), week: tnMonth(g), state: going ? "in" : left ? "pre" : "post", status: "", completed: !left, teams: [] };
}
// calendário: um evento por dia de torneio; torneio ainda sem partidas aparece só no dia em que começa
function tnFromFile(s) {
  return s.weeks.flatMap((w) => w.games.flatMap((g) => {
    tn.briefs[g.i] = g;
    const days = Object.entries(g.y || {});
    // (os dos próximos dois meses: a linha de datas ficaria com dois anos)
    if (!days.length) return new Date(g.e) < Date.now() || new Date(g.d) > Date.now() + 60 * 864e5 ? [] : [{ id: `${g.i}~${dayOf(g.d)}`, date: tnNoon(dayOf(g.d)), end: g.e, week: w.n, state: "pre", status: "", completed: false, tbd: true, teams: [] }];
    return days.map(([d, [, a, b, left]]) => ({ id: `${g.i}~${d}`, date: tnNoon(a), end: new Date(+new Date(tnNoon(b)) + 3 * 36e5).toISOString(), week: w.n, state: left ? "pre" : "post", status: "", completed: !left, teams: [] }));
  }));
}
// o dia da ESPN vira às 8h de Londres; perto da virada valem os dois
const tnHeader = (ago = 0) => `https://site.web.api.espn.com/apis/v2/scoreboard/header?sport=tennis&dates=${new Date(Date.now() - (8 + ago) * 36e5).toISOString().slice(0, 10).replace(/-/g, "")}`;
async function tnLive() {
  await loadSchedule(["ten"]);
  const urls = [...new Set([tnHeader(6), tnHeader()])], got = await settle(urls.map(espn));
  const byId = Object.fromEntries(state.ten.games.map((g) => [g.id, g]));
  const ok = got.map((x) => part(x, (y) => tnBoard(y).forEach((g) => (byId[g.id] = g))));
  state.ten.games = Object.values(byId);
  return ok.some(Boolean);
}

// ------------------------------------------------------------------ nomes, rodadas e fotos
const tnHref = (id) => `#/jogador/ten/${encodeURIComponent(id)}`;
const tnPageHref = (tid, day) => gameHref("ten", day ? `${tid}~${day}` : tid).replace("%7E", "~");
const tnPic = (id, name, cls = "mma-pic") => `<img class="${cls}" src="${headshot("ten", esc(id))}" alt="" data-n="${esc(name)}" loading="lazy" onerror="photoFail(this)">`;
// quem está no ranking ou jogou nesta temporada; guardado porque cada partida pergunta várias vezes
const tnAth = (id) => { const c = state.ten?.conferences; if (tn.from !== c) { tn.from = c; tn.map = Object.fromEntries((c || []).flatMap((x) => x.teams).map((t) => [t.id, t])); } return tn.map?.[id]; };
const tnName = (id) => tn.people[id]?.[0] || tnAth(id)?.name || "";
const tnCC = (id) => tn.people[id]?.[1] || tnAth(id)?.cc || "";
const tnShort = (id) => { const n = tnName(id), t = tnAth(id); if (t) return t.short; const p = n.split(" "); return p.length > 1 && !/\.$/.test(p[0]) ? `${p[0][0]}. ${p.slice(1).join(" ")}` : n; };
const tnLast = (id) => tnShort(id).replace(/^\S+\. /, "");
const tnIds = (side) => (side ? side.split("-") : []);
const tnSideName = (side) => { const ids = tnIds(side); return !ids.length ? "A definir" : ids.length > 1 ? ids.map(tnLast).join(" / ") : tnShort(side); };
const tnRank = (id) => tnAth(id)?.rk || 0;
const tnFav = (side) => tnIds(side).some((id) => favs.has("ten", id));
const tnBra = (side) => tnIds(side).some((id) => tnCC(id) === "bra");
const tnRound = (g, kind, r) => ({ 5: "Quartas", 6: "Semifinal", 7: "Final", 15: "Fase de grupos" }[r] || (g?.o?.[kind] === r ? "Oitavas" : `${r}ª rodada`));
const tnTimes = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const tnSpan = (g) => {
  const ds = Object.keys(g.y || {}), [a, b] = tnDone(g) && ds.length ? [ds[0], ds.at(-1)] : [dayOf(g.d), dayOf(new Date(+new Date(g.e) - 6 * 36e5))], m = (d) => dayText(d, { month: "short" });
  return a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)} a ${+b.slice(8)} ${m(b)}` : `${+a.slice(8)} ${m(a)} a ${+b.slice(8)} ${m(b)}`;
};
const tnCats = (g) => { const { m, w } = g.t; return m === w || !w ? tnCat(g, "m") : !m ? tnCat(g, "w") : `${TN_CAT[m] || m}/${TN_CAT[w] || w}`; };
const tnWho = (g) => (g.t.m != null && g.t.w != null ? "ATP e WTA" : g.t.w != null ? "WTA" : "ATP");
// direitos no Brasil em 2027: circuito masculino e Grand Slams na ESPN e no Disney+, WTA na CazéTV e Rio Open também no sportv
function tnTV(g) {
  const y = +g.i.split("-")[1], tv = [];
  if (g.t.m != null || g.t.w === "GS" || y < 2027) tv.push(g.n === "Rio Open" ? "sportv" : "", "ESPN");
  if (g.t.w != null && g.t.w !== "GS" && y >= 2027) tv.push("CazéTV");
  return tv.filter(Boolean).join(" · ");
}
const tnTime = (m) => (m[10] === "adi" ? "adiado" : m[3].length === 10 ? "a definir" : mmaTime(m[3]));

// ------------------------------------------------------------------ partida
const tnSets = (s) => (s || "").split(" ").filter(Boolean).map((x) => /^(\d+)-(\d+)(?:\((\d+)-(\d+)\))?$/.exec(x)).filter(Boolean).map((x) => ({ g: [+x[1], +x[2]], tb: x[3] ? [+x[3], +x[4]] : null }));
function tnMatch(tid, m, withDay = false) {
  const over = m[8] === 2, live = m[8] === 1, sets = tnSets(m[7]);
  // super tie-break da dupla: 1-0 (10-8) vira 10-8
  const cell = (s, i) => { const dec = s.tb && s.g[0] + s.g[1] === 1; const v = dec ? s.tb[i] : s.g[i], won = dec || !live || s !== sets.at(-1) ? s.g[i] > s.g[1 - i] : false; return `<i class="${won ? "w" : ""}">${v}${!dec && s.tb && s.tb[i] < s.tb[1 - i] ? `<sup>${s.tb[i]}</sup>` : ""}</i>`; };
  const side = (i) => {
    const p = m[5 + i], ids = tnIds(p), seed = m[11 + i];
    return `<span class="tn-p${over && m[9] >= 0 && m[9] !== i ? " lose" : over && m[9] === i ? " win" : ""}">${ids.length ? ids.slice(0, 2).map((id) => mmaFlag(tnCC(id))).join("") : ""}<span>${tnFav(p) ? icon("star") : ""}${esc(tnSideName(p))}${seed ? `<small>${seed}</small>` : ""}</span></span><span class="tn-s">${sets.map((s) => cell(s, i)).join("")}</span>`;
  };
  const when = live ? '<b class="live">Ao vivo</b>' : over ? (m[10] ? `<span>${{ ret: "des.", wo: "W.O." }[m[10]] || TN_OFF[m[10]]}</span>` : "Fim") : `<b>${tnTime(m)}</b>`;
  return `<details class="tn-m${live ? " is-live" : ""}" data-tn="${esc(tid)}|${esc(m[0])}"><summary><span class="tn-when">${withDay ? `<span>${shortDay(tnDayOf(m))}</span>` : ""}${when}</span><span class="tn-g">${side(0)}${side(1)}</span></summary><div class="tn-b"></div></details>`;
}
// o detalhe só é montado quando a partida é aberta
app.addEventListener("toggle", async (e) => {
  const el = e.target;
  if (!el.dataset?.tn || !el.open) return;
  const [tid, id] = el.dataset.tn.split("|"), m = tn.tours[tid]?.[id], box = el.querySelector(".tn-b");
  if (!m) return;
  const g = tnTour(tid), [a, b] = [m[5], m[6]], single = a && b && !/-/.test(a + b) && !!tnAth(a) && !!tnAth(b); // de quem já parou não há ranking nem confrontos
  const links = (p) => tnIds(p).map((x) => `<a href="${tnHref(x)}">${esc(tnName(x))}</a>`).join("<br>");
  const line = [tnRound(g, m[1], m[2]), TN_KIND[m[1]]?.[1], m[4] === "TBD" ? "" : m[4], m[3].length > 10 && m[8] !== 0 ? `${shortDay(tnDayOf(m))} às ${mmaTime(m[3])}` : "", TN_OFF[m[10]]].filter(Boolean).join(" · ");
  let bets = "";
  const draw = (h2h) => {
    box.innerHTML = `<div class="mf-names"><span>${links(a)}</span><span>${links(b)}</span></div>${single ? tnCompare(a, b, h2h, +tid.split("-")[1] >= state.ten.season) : ""}${bets}<p class="muted small">${esc(line)}</p>`;
    el.dataset.loaded = "1";
  };
  draw(null);
  if (single) {
    const [d, odds] = await Promise.all([tnFile("h2h-ten"), m[8] === 0 ? loadOdds() : {}, tnSeason()]);
    bets = oddsTable("ten", duelOdds(odds, "ten", tnName(a), tnName(b), m[3]), [[esc(tnLast(a)), 0], [esc(tnLast(b)), 1]]);
    if (el.isConnected && el.open) draw(tnH2H(d, a, b));
  }
}, true);
// confrontos: os anos fechados do arquivo e os da temporada, somados aqui
function tnH2H(d, a, b) {
  const [lo, hi] = [a, b].sort((x, y) => x - y), old = d.pairs?.[`${lo}-${hi}`] || [0, 0, []], n = { [lo]: old[0], [hi]: old[1] };
  const list = old[2].map(([y, t, r, s, w]) => ({ y, t, r: tnRound(null, 1, r), s, w: String(w) }));
  Object.entries(tn.tours).filter(([tid]) => +tid.split("-")[1] > (d.until || 0) && tnTour(tid)).flatMap(([tid, ms]) => Object.values(ms).map((m) => ({ tid, m })))
    .filter(({ m }) => m[8] === 2 && m[9] >= 0 && m[10] !== "wo" && ((m[5] === a && m[6] === b) || (m[5] === b && m[6] === a))).sort((x, y) => (x.m[3] < y.m[3] ? -1 : 1))
    .forEach(({ tid, m }) => { const w = m[5 + m[9]]; n[w]++; list.push({ y: +tid.split("-")[1], t: tnTour(tid).n, r: tnRound(tnTour(tid), m[1], m[2]), s: tnFlip(m), w }); });
  return { a: n[a], b: n[b], list: list.slice(-4).reverse() };
}
// placar do ponto de vista de quem venceu
const tnTurn = (score) => score.replace(/(\d+)-(\d+)(?:\((\d+)-(\d+)\))?/g, (_, p, q, r, s) => `${q}-${p}${r ? `(${s}-${r})` : ""}`);
const tnFlip = (m) => (m[9] ? tnTurn(m[7]) : m[7]) + (m[10] === "ret" ? " des." : "");
const tnScore = (s) => esc(s.replace(/\b1-0\((\d+-\d+)\)/, "$1").replace(/\((\d+)-(\d+)\)/g, (_, p, q) => `(${Math.min(p, q)})`));
function tnCompare(a, b, h, now) {
  const [x, y] = [a, b].map((id) => tnAth(id) || {}), rows = [["Ranking", x.rk ? `${x.rk}º` : "", y.rk ? `${y.rk}º` : ""], ["Temporada", x.record, y.record]].filter(([, p, q]) => now && (p || q));
  return `<div class="mf-stats">${rows.map(([n, p, q]) => mmaLine(n, p || "—", q || "—", 0, 0)).join("")}${h && h.a + h.b ? mmaLine("Confrontos", h.a, h.b, h.a, h.b) : h ? mmaLine("Confrontos", 0, 0, 0, 0) : ""}</div>
    ${h?.list.length ? `<ul class="tn-h2h">${h.list.map((r) => `<li><span>${r.y} · ${esc(r.t)}, ${r.r.toLowerCase()}</span><b>${esc(tnLast(r.w))} ${tnScore(r.s)}</b></li>`).join("")}</ul>` : ""}`;
}

// ------------------------------------------------------------------ aba Jogos: um dia de torneio
// o que mais interessa primeiro: favoritos, brasileiros, ao vivo, fase avançada, simples e quem está melhor no ranking
function tnWorth(m) {
  const best = Math.min(...[m[5], m[6]].map((p) => tnRank(p) || 200)), late = { 7: 30, 6: 20, 5: 12, 15: 12 }[m[2]] || 0;
  return (tnFav(m[5]) || tnFav(m[6]) ? 1000 : 0) + (tnBra(m[5]) || tnBra(m[6]) ? 60 : 0) + (m[8] === 1 ? 45 : 0) + late + (m[1] <= 2 ? 15 : 0) + (best <= 5 ? 12 : best <= 10 ? 8 : best <= 20 ? 4 : 0);
}
function tnRow(lg, g, withDay = false) {
  const [tid, day] = g.id.split("~"), t = tnTour(tid), ms = tnOn(tid, day);
  if (!t) return "";
  const n = t.y?.[day]?.[0] || 0;
  if (!ms.length && n) tnSeason().then(() => { if (/^#?\/?(jogos)?$/.test(location.hash) && tnOn(tid, day).length) redrawGames(true); }); // dia longe de hoje: as partidas estão no arquivo da temporada
  const show = [...ms].sort((a, b) => tnWorth(b) - tnWorth(a)).slice(0, 4).sort((a, b) => ({ 1: 0, 0: 1, 2: 2 }[a[8]] - { 1: 0, 0: 1, 2: 2 }[b[8]] || (a[3] < b[3] ? -1 : 1)));
  const rounds = [...new Set(ms.filter((m) => m[1] <= 2).map((m) => tnRound(t, m[1], m[2])))], more = Math.max(ms.length, n) - show.length;
  const live = ms.some((m) => m[8] === 1);
  return `<div class="tn-day"><a class="tn-head" href="${tnPageHref(tid, ms.length || n ? day : "")}"><b>${esc(t.n)}</b><span>${withDay ? `${shortDay(day)} · ` : ""}${esc([tnCats(t), t.s, rounds.length === 1 ? rounds[0].toLowerCase() : ""].filter(Boolean).join(" · "))}</span>${live ? '<em class="live">Ao vivo</em>' : g.state !== "post" ? `<em>${tnTV(t)}</em>` : ""}</a>
    ${show.map((m) => tnMatch(tid, m)).join("")}${!ms.length && !n ? `<p class="tn-soon">Começa hoje · ${tnWho(t)}${esc(t.c[0] ? ` · ${t.c[0]}` : "")}</p>`.replace("Começa hoje", day === dayOf(Date.now()) ? "Começa hoje" : "Primeiro dia") : ""}${more > 0 ? `<a class="tn-more" href="${tnPageHref(tid, day)}">mais ${tnTimes(more, "jogo", "jogos")}</a>` : ""}</div>`;
}

// ------------------------------------------------------------------ torneios
const tnView = { month: null, tour: "all", kind: "1", tab: "chave", day: null, tid: null, rank: "m", slam: "m", stat: "m", list: "m" };
const tnSeg = (id, xs, cur) => `<div class="seg fill" id="${id}">${xs.map(([k, name]) => `<button type="button" data-v="${k}" class="${String(k) === String(cur) ? "on" : ""}">${name}</button>`).join("")}</div>`;
const tnPick = (id, key, again) => app.querySelectorAll(`#${id} button`).forEach((b) => (b.onclick = () => { tnView[key] = b.dataset.v; delete app.dataset.view; again(); }));
const tnBadge = (g) => { const c = TN_WEIGHT[g.t.m] >= (TN_WEIGHT[g.t.w] || 0) ? g.t.m : g.t.w || g.t.m || ""; return `<span class="tn-cat c${esc(c).replace(" ", "")}">${{ GS: "Slam", Finals: "Finals", "Next Gen": "Next Gen", OLI: "Olimp." }[c] || esc(c) || "–"}</span>`; };
const tnSurf = (s) => (s ? `<span class="tn-surf ${s.split(" ")[0]}">${esc(s)}</span>` : "");
const tnNow = (g) => { const t = Date.now(); return new Date(g.d) <= t && t < new Date(g.e) && !tnDone(g); };
const tnDone = (g) => g.old || ["m", "w"].every((k, i) => g.t[k] == null || g.w?.[i + 1]);
function tnTourRow(g) {
  const won = [["1", g.w?.[1]], ["2", g.w?.[2]]].filter(([, x]) => x).map(([, x]) => `<span>${mmaFlag(x[2])}${esc(tnBrief(x[1]))}</span>`).join("");
  const right = won || (tnNow(g) ? '<span class="live">Em andamento</span>' : `<span class="muted">${tnTV(g)}</span>`);
  return `<a class="tn-tour" href="${tnPageHref(g.i)}">${tnBadge(g)}<span class="tn-tn"><b>${esc(g.n)}</b><small>${tnSpan(g)} · ${tnWho(g)}</small></span>${tnSurf(g.s)}<span class="tn-won">${right}</span></a>`;
}
const tnBrief = (name) => { const p = name.split(" "); return name.includes("/") || p.length < 2 ? name : `${p[0][0]}. ${p.slice(1).join(" ")}`; };
async function renderTnCalendar(lg) {
  const here = location.hash;
  if (!schedule.base[lg]) { app.innerHTML = '<p class="muted">Carregando…</p>'; await loadSchedule([lg]); if (location.hash !== here) return; delete app.dataset.view; }
  const months = new Map();
  Object.values(tn.briefs).sort((a, b) => (a.d < b.d ? -1 : 1)).forEach((g) => { const k = tnMonth(g); if (!months.has(k)) months.set(k, []); months.get(k).push(g); });
  const names = [...months.keys()];
  if (!names.length) { app.innerHTML = '<p class="muted">Não consegui carregar os torneios agora.</p>'; return; }
  const now = names.find((n) => months.get(n).some((g) => new Date(g.e) > Date.now())) || names.at(-1), cur = months.has(tnView.month) ? tnView.month : now, at = names.indexOf(cur);
  const xs = months.get(cur).filter((g) => tnView.tour === "all" || g.t[tnView.tour] != null);
  const arrow = (i, ic, label) => `<button type="button" data-tn-month="${esc(names[i] || "")}" aria-label="${label}" ${names[i] ? "" : "disabled"}>${icon(ic)}</button>`;
  paint(`<div class="daybar">${arrow(at - 1, "left", "Mês anterior")}<select id="tn-month" aria-label="Mês">${names.map((n) => `<option ${n === cur ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>${arrow(at + 1, "right", "Próximo mês")}</div>
    ${tnSeg("tn-tour", [["all", "Todos"], ["m", "ATP"], ["w", "WTA"]], tnView.tour)}
    <div class="card gl">${xs.map(tnTourRow).join("") || '<p class="gl-empty">Nenhum torneio neste mês.</p>'}</div>`);
  const go = (n) => { tnView.month = n; delete app.dataset.view; renderTnCalendar(lg); };
  app.querySelectorAll("[data-tn-month]").forEach((b) => (b.onclick = () => go(b.dataset.tnMonth)));
  document.getElementById("tn-month").onchange = (e) => go(e.target.value);
  tnPick("tn-tour", "tour", () => renderTnCalendar(lg));
}

// chave: das quartas em diante, montada de trás para a frente (a ESPN não manda a posição na chave)
function tnBracket(tid, g, kind, ms) {
  const by = (r) => ms.filter((m) => m[2] === r), fin = by(7)[0], semi = by(6), qf = by(5);
  if (!semi.length || (!fin && !semi.some((m) => m[5] || m[6]))) return "";
  const sets = (m, i) => { const s = tnSets(m[7]); return m[8] ? s.filter((x) => x.g[i] > x.g[1 - i] && (x.g[i] >= 6 || x.g[i] + x.g[1 - i] === 1)).length : ""; };
  const side = (m, i) => { const p = m[5 + i], ids = tnIds(p); return ids.length ? { team: { id: p, name: tnSideName(p), abbr: ids.length > 1 ? ids.map((x) => tnLast(x).slice(0, 7)).join("/") : tnLast(p), logo: `https://a.espncdn.com/i/teamlogos/countries/500/${tnCC(ids[0]) || "blank"}.png` }, seed: m[11 + i] || "", score: m[10] === "wo" ? "" : sets(m, i), res: m[8] === 2 && m[9] >= 0 ? (m[9] === i ? "win" : "lose") : "" } : { fallback: "A definir" }; };
  const box = (m) => ({ a: side(m, 0), b: side(m, 1), href: m[5] && m[6] ? tnPageHref(tid, tnDayOf(m)) : "", live: m[8] === 1, cap: m[8] === 1 ? "AO VIVO" : m[8] === 2 ? brDate(tnNoon(m[3])) : m[3].length > 10 && m[5] && m[6] ? fmtDate(m[3]) : "" });
  const blank = () => ({ a: { fallback: "A definir" }, b: { fallback: "A definir" }, href: "", cap: "" }), won = (m) => (m[8] === 2 && m[9] >= 0 ? m[5 + m[9]] : ""), used = new Set();
  // de que jogo veio cada lado: pelo vencedor; o que sobra fica nos lugares vagos, sem linha quando ainda não há como saber
  const from = (xs, p) => { const m = p && xs.find((x) => won(x) === p && !used.has(x[0])); if (m) used.add(m[0]); return m || null; };
  const f = fin || null, top = [0, 1].map((i) => from(semi, f?.[5 + i])), rest = semi.filter((m) => !used.has(m[0]));
  const sf = top.map((m) => m || rest.shift() || null);
  const kids = sf.map((m) => [0, 1].map((i) => (m ? from(qf, m[5 + i]) : null))), left = qf.filter((m) => !used.has(m[0]));
  const half = (m, ks) => ({ match: m ? box(m) : blank(), kids: ks.map((k) => { const q = k || left.shift(); return q ? { match: box(q), loose: !k } : null; }) });
  if (!qf.length) return "";
  return bracketHTML({ key: `ten-${tid}-${kind}`, left: half(sf[0], kids[0]), right: half(sf[1], kids[1]), final: { match: f ? box(f) : blank() }, heads: ["Quartas", "Semifinal"], finalTitle: "Final" });
}
// fase de grupos (Finals): quem jogou com quem forma o grupo
function tnGroups(ms) {
  const xs = ms.filter((m) => m[2] === 15 && m[5] && m[6]), grp = {}, root = (p) => (grp[p] === p ? p : root(grp[p]));
  xs.forEach((m) => { [m[5], m[6]].forEach((p) => { grp[p] ||= p; }); grp[root(m[5])] = root(m[6]); });
  const tables = {};
  Object.keys(grp).forEach((p) => {
    const s = { p, w: 0, l: 0, sw: 0, sl: 0, gw: 0, gl: 0 };
    xs.filter((m) => m[8] === 2 && m[9] >= 0 && (m[5] === p || m[6] === p)).forEach((m) => {
      const i = m[5] === p ? 0 : 1;
      m[9] === i ? s.w++ : s.l++;
      tnSets(m[7]).forEach((x) => { x.g[i] > x.g[1 - i] ? s.sw++ : s.sl++; s.gw += x.g[i]; s.gl += x.g[1 - i]; });
    });
    (tables[root(p)] ||= []).push(s);
  });
  return Object.values(tables).filter((t) => t.length > 1).map((t, n) => `<section class="card gl"><div class="gl-head"><b>Grupo ${n + 1}</b></div><table class="tn-grp"><thead><tr><th class="l">Tenista</th><th>V</th><th>D</th><th>Sets</th><th>Games</th></tr></thead><tbody>${t.sort((a, b) => b.w - a.w || b.sw - b.sl - (a.sw - a.sl) || b.gw - b.gl - (a.gw - a.gl)).map((s) => `<tr><td class="l">${tnIds(s.p).map((id) => mmaFlag(tnCC(id))).join("")}${esc(tnSideName(s.p))}</td><td><b>${s.w}</b></td><td>${s.l}</td><td>${s.sw}-${s.sl}</td><td>${s.gw}-${s.gl}</td></tr>`).join("")}</tbody></table></section>`).join("");
}
let tnTimer = null;
async function renderTnTour(lg, arg) {
  const here = location.hash, [tid, day] = decodeURIComponent(arg).split("~"), year = +tid.split("-")[1];
  if (app.dataset.view !== here) app.innerHTML = '<p class="muted">Carregando torneio…</p>';
  await loadSchedule([lg]);
  if (location.hash !== here) return;
  let g = tnTour(tid);
  // qualquer torneio desde 2007 abre pelo endereço da ESPN
  const fetchAll = async () => {
    const d = await espn(`${espnSite(lg)}/scoreboard/${encodeURIComponent(tid)}`), past = g ? null : ((await tnFile("past-ten"))[year] || []).find((r) => r[0] === tid);
    g ||= { i: tid, n: past?.[1] || d.name, d: d.date, e: d.endDate, t: past?.[3] || { m: "", w: "" }, s: "", c: tid === "366-2012" ? ["Londres", "Great Britain"] : (d.venue?.displayName || "").split(", ").slice(-2), old: true };
    const seen = new Set(), found = [], fresh = {};
    (d.groupings || []).filter((x) => /^(mens|womens)-(singles|doubles)$|^mixed-doubles$/.test(x.grouping.slug)).forEach((x) => x.competitions.forEach((c) => {
      const kind = String(c.type?.id), r = tnPhase(c.round?.id) || (/^(339|382|276|865|395)-/.test(tid) ? 15 : 0);
      if (!TN_SIDE[kind] || !TN_ROUNDS.has(r) || c.competitors?.length !== 2 || (TN_SIDE[kind] !== "x" && !(TN_SIDE[kind] in g.t))) return;
      if (tid === "366-2012" && !(c.date > "2012-07" && c.date < "2012-09")) return; // a ESPN juntou a Olimpíada com o torneio de Shenzhen
      const m = tnFrom(c, kind, r, c.status.type, c.venue?.court), key = m[5] && m[6] && r !== 15 ? `${kind}|${r}|${[m[5], m[6]].sort().join("|")}` : m[0];
      if (seen.has(key)) return;
      seen.add(key);
      const old = tn.tours[tid]?.[m[0]];
      if (old) [11, 12].forEach((i) => { m[i] ||= old[i]; });
      found.push(m);
    }));
    tnRepair(found, year, past?.[4]).forEach((m) => { fresh[m[0]] = m; });
    if (Object.keys(fresh).length) tn.tours[tid] = fresh;
    if (g.old) Object.values(fresh).filter((m) => m[5] && m[6]).map(tnDayOf).sort().forEach((d) => { (g.y ||= {})[d] = [1]; });
    if (g.old && !g.o) { g.o = {}; const all = Object.values(fresh); Object.keys(TN_SIDE).forEach((k) => { const n = [1, 2, 3, 4].map((r) => all.filter((m) => m[1] === k && m[2] === r).length), r = n.findLastIndex(Boolean) + 1; if (r && n[r - 1] <= 8 && all.some((m) => m[1] === k && m[2] === 5)) g.o[k] = r; }); }
  };
  if (tnView.tid !== tid || day) { if (tnView.tid !== tid) tnView.kind = null; tnView.tid = tid; tnView.tab = day ? "dia" : "chave"; tnView.day = day || null; }
  const draw = (loading) => {
    const all = tnAll(tid), kinds = Object.keys(TN_KIND).filter((k) => all.some((m) => m[1] === k)), known = all.filter((m) => m[5] && m[6]);
    if (!kinds.includes(tnView.kind)) tnView.kind = kinds[0] || "1";
    const days = [...new Set(known.map(tnDayOf))].sort(), today = dayOf(Date.now());
    if (!days.includes(tnView.day)) tnView.day = days.find((d) => d >= today) || days.at(-1) || null;
    let body = "";
    if (tnView.tab === "dia") {
      const xs = known.filter((m) => tnDayOf(m) === tnView.day);
      body = days.length ? `<div class="daybar tn-days"><div class="days">${days.map((d) => `<button type="button" data-tn-day="${d}" aria-pressed="${d === tnView.day}" aria-label="${longDay(d)}"><span>${d === today ? "hoje" : dayText(d, { weekday: "short" })}</span><b>${shortDay(d)}</b></button>`).join("")}</div></div>
        <div class="gl-all">${Object.keys(TN_KIND).map((k) => { const ys = xs.filter((m) => m[1] === k).sort((a, b) => b[2] - a[2] || ({ 1: 0, 0: 1, 2: 2 }[a[8]] - { 1: 0, 0: 1, 2: 2 }[b[8]]) || (a[3] < b[3] ? -1 : 1)), rs = [...new Set(ys.map((m) => tnRound(g, k, m[2])))]; return ys.length ? `<section class="card gl"><div class="gl-head"><b>${TN_KIND[k][0]}</b><span>${rs.join(", ")}</span></div>${ys.map((m) => tnMatch(tid, m)).join("")}</section>` : ""; }).join("")}</div>` : "";
    } else if (tnView.tab === "hist") body = `<div class="card gl" id="tn-hist"></div>`;
    else {
      const ms = all.filter((m) => m[1] === tnView.kind), rounds = [...new Set(ms.map((m) => m[2]))].sort((a, b) => (b === 15 ? 0 : b) - (a === 15 ? 0 : a)), brk = tnBracket(tid, g, tnView.kind, ms);
      const cur = rounds.filter((r) => ms.some((m) => m[2] === r && m[5] && m[6]));
      // primeiro a fase que está sendo jogada; as outras ficam fechadas
      const now = cur.find((r) => ms.some((m) => m[2] === r && m[8] < 2)) ?? cur[0];
      body = `${kinds.length > 1 ? tnSeg("tn-kind", kinds.map((k) => [k, TN_KIND[k][0]]), tnView.kind) : ""}${brk ? `<div class="card tn-brk">${brk}</div>` : ""}${tnGroups(ms)}
        ${cur.map((r) => { const ys = ms.filter((m) => m[2] === r && m[5] && m[6]).sort((a, b) => ({ 1: 0, 0: 1, 2: 2 }[a[8]] - { 1: 0, 0: 1, 2: 2 }[b[8]]) || (a[3] < b[3] ? -1 : 1)); return `<details class="card gl mma-reigns tn-round" ${r === now ? "open" : ""}><summary class="gl-head"><b>${tnRound(g, tnView.kind, r)}</b><span>${tnTimes(ys.length, "jogo", "jogos")}</span></summary>${ys.map((m) => tnMatch(tid, m, true)).join("")}</details>`; }).join("")}`;
    }
    const tnChamp = [["1", "Campeão"], ["2", "Campeã"]].map(([k, t]) => { const f = all.find((m) => m[1] === k && m[2] === 7 && m[8] === 2 && m[9] >= 0); return f ? `<a class="tn-champ" href="${tnHref(f[5 + f[9]])}">${tnPic(f[5 + f[9]], tnName(f[5 + f[9]]))}<span><small>${t}</small><b>${esc(tnShort(f[5 + f[9]]))}</b><small>${f[10] === "wo" ? "W.O." : tnScore(tnFlip(f)).split(" ").map((x) => `<i>${x}</i>`).join(" ")}</small></span></a>` : ""; }).join("");
    const live = all.some((m) => m[8] === 1);
    paint(`<h1 class="tn-title">${esc(g.n)}${g.old ? ` ${year}` : ""}</h1><p class="lede">${live ? '<span class="live">AO VIVO</span> · ' : ""}${esc([g.t.m || g.t.w ? tnCats(g) : "", g.s, tnPlace(g.c[1] || ""), tnSpan(g), new Date(g.e) > Date.now() ? `🇧🇷 ${tnTV(g)}` : ""].filter(Boolean).join(" · "))}</p>
      ${tnChamp ? `<div class="card tn-champs">${tnChamp}</div>` : ""}
      ${tnSeg("tn-tab", [["chave", "Chave"], ["dia", "Por dia"], ["hist", "Campeões"]], tnView.tab)}
      ${(tnView.tab === "hist" || known.length) && body ? body : `<p class="card muted">${loading ? "Carregando os jogos…" : "A chave ainda não saiu."}</p>`}`);
    if (app.querySelector(".bk") && !app.querySelector(".bk svg")) bindBrackets(app);
    const again = () => { draw(loading); };
    tnPick("tn-tab", "tab", again);
    tnPick("tn-kind", "kind", again);
    app.querySelectorAll("[data-tn-day]").forEach((b) => (b.onclick = () => { tnView.day = b.dataset.tnDay; delete app.dataset.view; again(); }));
    const on = app.querySelector('.tn-days [aria-pressed="true"]');
    if (on) on.parentElement.scrollLeft = on.offsetLeft - (on.parentElement.clientWidth - on.offsetWidth) / 2;
    if (tnView.tab === "hist") tnHistory(g);
  };
  const season = g && year === state.ten.season, over = g && tnDone(g) && new Date(g.e) < Date.now();
  if (season) { await tnSeason(); if (location.hash !== here) return; }
  if (g) draw(!over);
  if (!over || !tnAll(tid).length) {
    try { await fetchAll(); if (location.hash === here) draw(false); } catch (e) {
      if (location.hash !== here) return;
      if (g) draw(false); else app.innerHTML = '<p class="muted">Não consegui carregar este torneio agora.</p>';
    }
  }
  clearInterval(tnTimer);
  if (!g || !tnNow(g)) return;
  tnTimer = setInterval(async () => {
    if (location.hash !== here) { clearInterval(tnTimer); return; }
    if (document.hidden) return;
    try { const n = JSON.stringify(tn.tours[tid]); tnBoard(await espn(tnHeader())); if (location.hash === here && n !== JSON.stringify(tn.tours[tid])) draw(false); } catch (e) { /* tenta de novo */ }
  }, 20e3);
}
// campeões do torneio ano a ano, pelo nome: alguns trocaram de id na ESPN
const tnYear = (r) => r[0].split("-")[1] || r[2].slice(0, 4);
const tnTo = (id) => (id ? ` href="${tnPageHref(id)}"` : ""); // final que a ESPN não tem: sem página
async function tnHistory(g) {
  const d = await tnFile("past-ten"), box = document.getElementById("tn-hist");
  if (!box) return;
  const rows = [...Object.values(tn.briefs).filter((x) => x.w).map((x) => [x.i, x.n, "", x.t, x.w]), ...Object.values(d).flat()].filter((r) => r[1] === g.n), years = [...new Set(rows.map(tnYear))].sort().reverse();
  const cell = (y, k) => { const r = rows.find((x) => tnYear(x) === y && x[4][k]); return r ? `<a${tnTo(r[0])}>${mmaFlag(r[4][k][2])}${esc(tnBrief(r[4][k][1]))}</a>` : ""; };
  const ks = ["1", "2"].filter((k) => rows.some((r) => r[4][k]));
  box.innerHTML = years.length ? `<table class="tn-grp tn-hist"><thead><tr><th class="l">Ano</th>${ks.map((k) => `<th class="l">${TN_KIND[k][0]}</th>`).join("")}</tr></thead><tbody>${years.map((y) => `<tr><td class="l">${y}</td>${ks.map((k) => `<td class="l">${cell(y, k)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : '<p class="gl-empty">Primeira edição desde 2007.</p>';
}

// ------------------------------------------------------------------ resumo
const tnPerson = (n, t, sub, value = "") => `<a class="top-row mma-row" href="${tnHref(t.id)}"><span class="top-n">${n}</span>${tnPic(t.id, t.name)}<span class="top-name"><b>${esc(t.name)}</b><span class="muted small">${mmaFlag(t.cc)}${sub}</span></span><strong>${value}</strong></a>`;
const tnMove = (t) => { const d = (t.prev || 0) - (t.rk || 0); return !t.rk || !d ? "" : `<span class="${d > 0 ? "pos" : "neg"}">${d > 0 ? "▲" : "▼"}${Math.abs(d)}</span>`; };
const tnByRank = (xs) => [...xs].sort((a, b) => (a.rk || 999) - (b.rk || 999) || a.name.localeCompare(b.name));
const tnConf = (k) => tnByRank(state.ten.conferences.find((c) => c.k === k)?.teams || []);
// partidas de um tenista na temporada, da mais nova para a mais antiga
const tnOf = (id, all = false) => Object.keys(tn.tours).filter((tid) => tnTour(tid) && !tnTour(tid).old).flatMap((tid) => tnAll(tid).filter((m) => m[5] && m[6] && (all ? tnIds(m[5]).concat(tnIds(m[6])).includes(id) : m[1] <= 2 && (m[5] === id || m[6] === id))).map((m) => ({ tid, m, g: tnTour(tid) }))).sort((a, b) => (tnNoon(a.m[3]) < tnNoon(b.m[3]) ? 1 : -1));
const tnVersus = (id, m) => { const mine = tnIds(m[5]).includes(id) ? 0 : 1; return { won: m[9] === mine, rival: m[6 - mine] }; };
function tnLastLine(x, id) {
  if (!x) return "—";
  const { won, rival } = tnVersus(id, x.m);
  return `<a href="${tnPageHref(x.tid, tnDayOf(x.m))}">${x.m[8] === 2 ? (won ? "Venceu " : "Perdeu de ") : "x "}${esc(tnSideName(rival))} · ${x.m[8] === 0 ? esc(x.m[3].length > 10 ? fmtDate(x.m[3]) : shortDay(tnDayOf(x.m))) : esc(x.g.n)}</a>`;
}
async function renderTnHome(lg) {
  const here = location.hash;
  if (app.dataset.view !== here) app.innerHTML = '<p class="muted">Carregando…</p>';
  const [rep] = await Promise.all([loadReport(), tnSeason(), loadSchedule([lg])]);
  if (location.hash !== here) return;
  tnReady();
  const days = gamesByDay([lg]), today = dayOf(Date.now()), day = currentDay(days, today), busy = (days.get(day) || []).filter(({ g }) => g.state === "in" || tnOn(...g.id.split("~")).length).sort((a, b) => tnTop(tnTour(b.g.id.split("~")[0])) - tnTop(tnTour(a.g.id.split("~")[0])));
  const tours = Object.values(tn.briefs).sort((a, b) => (a.d < b.d ? -1 : 1)), next = tours.filter((g) => new Date(g.e) > Date.now() && !tnDone(g)), done = tours.filter((g) => g.w?.[1] || g.w?.[2]).sort((a, b) => (a.e < b.e ? 1 : -1));
  const bra = ["m", "w"].flatMap((k) => tnConf(k).filter((t) => t.cc === "bra").map((t) => ({ t, xs: tnOf(t.id, true) }))).filter((x) => x.t.rk || x.xs.length).sort((a, b) => (a.t.rk || 999) - (b.t.rk || 999) || b.xs.length - a.xs.length);
  const braRow = ({ t, xs }) => { const up = [...xs].reverse().find((x) => x.m[8] < 2); return `<div class="top-row mma-row tn-bra"><span class="top-n">${t.rk || "–"}</span><a href="${tnHref(t.id)}">${tnPic(t.id, t.name)}</a><span class="top-name"><a href="${tnHref(t.id)}"><b>${esc(t.name)}</b></a><span class="muted small">${up ? tnLastLine(up, t.id) : tnLastLine(xs.find((x) => x.m[8] === 2), t.id)}</span></span></div>`; };
  const items = (rep[lg]?.items || []).slice(0, 3), news = (rep[lg]?.news || []).slice(0, 4);
  homePage(lg, {
    today: busy.length ? `<section class="card gl"><div class="gl-head"><b>${day === today ? "Hoje" : longDay(day)}</b></div>${busy.map(({ g }) => tnRow(lg, g)).join("")}</section>` : "",
    next: nextCard(lg, "Próximos torneios", next, { row: tnTourRow, all: `Ver todos os ${next.length} torneios`, tab: "Todos os torneios" }),
    bra: mmaBox("Brasileiros", `#/${lg}/tenistas/br`, "Todos os brasileiros", bra.slice(0, 6).map(braRow).join("")),
    table: mmaBox("Ranking", `#/${lg}`, "Ranking completo", leadersHTML([["tn-m", "ATP"], ["tn-w", "WTA"]], (k) => tnConf(k.slice(3)).filter((t) => t.rk).slice(0, 5).map((t) => tnPerson(t.rk, t, `${num(t.pts)} pts`, tnMove(t))).join(""))),
    last: mmaBox("Últimos campeões", "", "", done.slice(0, 6).map(tnTourRow).join("")),
    news: mmaBox("Destaques", `#/report/${lg}`, "Todas as notícias", items.length || news.length ? `<div class="rep-top gl-pad">${items.map((it) => reportItemHTML(lg, it)).join("")}</div>${news.length ? `<ul class="news gl-pad">${news.map(newsLink).join("")}</ul>` : ""}` : ""),
  }, "mma-home");
}

// ------------------------------------------------------------------ rankings
function renderTnRank() {
  const k = tnView.rank, xs = k === "br" ? null : tnConf(k).filter((t) => t.rk), row = (t) => tnPerson(t.rk || "–", t, esc([`${num(t.pts || 0)} pts`, t.record !== "0-0" ? `${t.record} na temporada` : ""].filter(Boolean).join(" · ")), tnMove(t));
  const list = (ys, n) => `<div class="card gl">${ys.slice(0, n).map(row).join("")}${ys.length > n ? `<details class="mma-more"><summary>Do ${n + 1}º ao ${ys.at(-1).rk}º</summary>${ys.slice(n).map(row).join("")}</details>` : ""}</div>`;
  const br = (c) => tnConf(c).filter((t) => t.cc === "bra" && t.rk);
  paint(`<h2 class="sr-only">Rankings</h2>${tnSeg("tn-rank", [["m", "ATP"], ["w", "WTA"], ["br", "Brasileiros"]], k)}
    ${xs ? list(xs, 50) : `<div class="mma-cols tn-two">${["m", "w"].map((c) => `<section class="card gl"><div class="gl-head"><b>${c === "m" ? "ATP" : "WTA"}</b><span>top 150</span></div>${br(c).map(row).join("") || '<p class="gl-empty">Nenhuma brasileira entre as 150 primeiras.</p>'.replace(/Nenhuma brasileira entre as 150 primeiras/, c === "m" ? "Nenhum brasileiro entre os 150 primeiros" : "$&")}</section>`).join("")}</div>`}`);
  tnPick("tn-rank", "rank", renderTnRank);
}

// ------------------------------------------------------------------ Grand Slams
async function renderTnSlams() {
  const here = location.hash, d = await tnFile("champions-ten");
  if (location.hash !== here) return;
  const draw = () => {
    const k = tnView.slam, total = d.total?.[k] || [], rows = [...(d[k] || [])].reverse();
    const top = ([n, cc, id, w], i) => { const at = total.findIndex((x) => x[3] === w) + 1, body = `<span class="top-n">${at}</span>${id ? tnPic(id, n) : `<span class="mma-pic no-photo">${esc(initials(n))}</span>`}<span class="top-name"><b>${esc(n)}</b><span class="muted small">${mmaFlag(cc)}</span></span><strong>${w}</strong>`; return id ? `<a class="top-row mma-row" href="${tnHref(id)}">${body}</a>` : `<div class="top-row mma-row">${body}</div>`; };
    const cell = (x) => { if (!x) return "–"; const body = `${mmaFlag(x[1])}<span>${esc(x[0].replace(/^(Juan|Billie) (Martin|Carlos|Jean) /, "$1 ").replace(/^\S+ /, ""))}</span>`; return x[2] ? `<a href="${tnHref(x[2])}">${body}</a>` : body; };
    paint(`<h2 class="sr-only">Grand Slams</h2>${tnSeg("tn-slam", [["m", "Masculino"], ["w", "Feminino"]], k)}
      <div class="tn-slams"><section class="card gl"><div class="gl-head"><b>Mais títulos</b></div>${total.slice(0, 10).map(top).join("")}<details class="mma-more"><summary>Mais campeões</summary>${total.slice(10, 40).map((x, i) => top(x, i + 10)).join("")}</details></section>
      <section class="card gl"><table class="tn-grp tn-sl"><thead><tr><th class="l">Ano</th><th class="l">Austrália</th><th class="l">R. Garros</th><th class="l">Wimbledon</th><th class="l">US Open</th></tr></thead><tbody>${rows.map(([y, s]) => `<tr><td class="l">${y}</td>${["ao", "rg", "wi", "us"].map((c) => `<td class="l">${cell(s[c])}${c === "ao" && s.ao2 ? `<br>${cell(s.ao2)}` : ""}</td>`).join("")}</tr>`).join("")}</tbody></table></section></div>`);
    tnPick("tn-slam", "slam", draw);
  };
  draw();
}

// ------------------------------------------------------------------ estatísticas da temporada, somadas das partidas de simples
function tnBoards(side) {
  const by = {}, kind = side === "m" ? "1" : "2", surf = (g) => (g.s || "").split(" ")[0];
  Object.keys(tn.tours).filter((tid) => +tid.split("-")[1] === state.ten.season && tnTour(tid) && !tnTour(tid).old).forEach((tid) => tnAll(tid).forEach((m) => {
    if (m[1] !== kind || m[8] !== 2 || m[9] < 0 || m[10] === "wo" || !m[5] || !m[6]) return;
    const sets = tnSets(m[7]), g = tnTour(tid), done = !m[10];
    [0, 1].forEach((i) => {
      const id = m[5 + i], s = (by[id] ||= { id, n: tnName(id), w: 0, l: 0, t: 0, f: 0, dura: [0, 0], saibro: [0, 0], grama: [0, 0], tb: [0, 0], dec: [0, 0], bagel: 0, turn: 0, big: [0, 0] }), j = m[9] === i ? 0 : 1, add = (k) => { if (s[k]) s[k][j]++; };
      j ? s.l++ : s.w++;
      add(surf(g));
      if (m[2] === 7) { s.f++; if (!j) s.t++; }
      sets.forEach((x) => { if (x.tb) s.tb[x.tb[i] > x.tb[1 - i] ? 0 : 1]++; if (x.g[i] === 6 && x.g[1 - i] === 0) s.bagel++; });
      const won = sets.filter((x) => x.g[i] > x.g[1 - i]).length, need = Math.max(won, sets.length - won);
      if (done && sets.length === 2 * need - 1 && sets.length > 2) add("dec");
      if (!j && done && sets[0]?.g[i] < sets[0]?.g[1 - i]) s.turn++;
      const r = tnRank(m[6 - i]);
      if (r && r <= 10) add("big");
    });
  }));
  // final decidida por W.O. também dá título
  Object.values(tn.briefs).filter((g) => +g.i.split("-")[1] === state.ten.season && /^W\.O/.test(g.w?.[kind]?.[4] || "")).forEach((g) => { const s = by[g.w[kind][0]]; if (s) { s.t++; s.f++; } });
  const all = Object.values(by), rec = (x) => `${x[0]}-${x[1]}`, pct = (x) => (x[0] + x[1] ? x[0] / (x[0] + x[1]) : 0), top = (name, val, say, ok = () => true) => ({ name, rows: all.filter((s) => val(s) > 0 && ok(s)).sort((a, b) => val(b) - val(a) || b.w - a.w).slice(0, 15).map((s) => ({ id: s.id, n: s.n, v: say(s) })) });
  const rate = (name, k, min) => top(name, (s) => pct(s[k]), (s) => `${Math.round(pct(s[k]) * 100)}%<small> ${rec(s[k])}</small>`, (s) => s[k][0] + s[k][1] >= min);
  return [top("Títulos", (s) => s.t, (s) => s.t), top("Vitórias", (s) => s.w, (s) => s.w), top("Aproveitamento", (s) => pct([s.w, s.l]), (s) => `${Math.round(pct([s.w, s.l]) * 100)}%<small> ${s.w}-${s.l}</small>`, (s) => s.w + s.l >= 20),
    rate("Quadra dura", "dura", 15), rate("Saibro", "saibro", 8), rate("Grama", "grama", 5), top("Finais", (s) => s.f, (s) => s.f), rate("Tie-breaks", "tb", 10), rate("Set decisivo", "dec", 8), top("Viradas", (s) => s.turn, (s) => s.turn),
    top("Pneus aplicados (6-0)", (s) => s.bagel, (s) => s.bagel), top("Contra o top 10 atual", (s) => s.big[0], (s) => rec(s.big))].filter((b) => b.rows.length);
}
async function renderTnStats(lg) {
  const here = location.hash;
  if (app.dataset.view !== here) app.innerHTML = '<p class="muted">Carregando…</p>';
  await Promise.all([tnSeason(), loadSchedule([lg])]);
  if (location.hash !== here) return;
  const draw = () => {
    const row = (r, i) => tnPerson(i + 1, { id: r.id, name: r.n, cc: tnCC(r.id) }, "", r.v);
    paint(`<h2 class="sr-only">Estatísticas</h2>${tnSeg("tn-stat", [["m", "ATP"], ["w", "WTA"]], tnView.stat)}<div class="mma-cols tn-stats">${tnBoards(tnView.stat).map((b) => `<section class="card gl"><div class="gl-head"><b>${b.name}</b></div>${b.rows.slice(0, 5).map(row).join("")}${b.rows.length > 5 ? `<details class="mma-more"><summary>Mais tenistas</summary>${b.rows.slice(5).map((r, i) => row(r, i + 5)).join("")}</details>` : ""}</section>`).join("") || '<p class="muted">Nenhum jogo nesta temporada ainda.</p>'}</div>`);
    tnPick("tn-stat", "stat", draw);
  };
  draw();
}

// ------------------------------------------------------------------ tenistas
function renderTnPlayers(lg, pre) {
  if (pre && app.dataset.view !== location.hash) tnView.list = pre;
  const all = allTeams(lg), tile = (t) => tnPerson("", t, esc(t.record || ""), t.rk ? `<small>${t.rk}º</small>` : ""), k = tnView.list;
  const cur = k === "br" ? tnByRank(all.filter((t) => t.cc === "bra")) : tnConf(k);
  paint(`<h2 class="sr-only">Tenistas</h2>${tnSeg("tn-list", [["m", "Masculino"], ["w", "Feminino"], ["br", "Brasileiros"]], k)}<div class="cmp-pick"><input id="tn-find" type="search" placeholder="Procurar tenista ou país" aria-label="Procurar tenista ou país" autocomplete="off"></div>
    <div class="card gl mma-list" id="tn-box">${cur.map(tile).join("")}</div>`);
  const box = document.getElementById("tn-box"), find = document.getElementById("tn-find");
  find.oninput = () => { const q = fold(find.value.trim()), xs = q ? all.filter((t) => fold(`${t.name} ${t.cc} ${tnCountry(t.cc)}`).includes(q)).slice(0, 60) : cur; box.innerHTML = xs.map(tile).join("") || '<p class="gl-empty">Nada encontrado.</p>'; };
  tnPick("tn-list", "list", () => renderTnPlayers(lg));
}
const TN_LAND = { arg: "Argentina", aus: "Austrália", aut: "Áustria", bel: "Bélgica", bih: "Bósnia", blr: "Belarus", bol: "Bolívia", bra: "Brasil", bul: "Bulgária", can: "Canadá", chi: "Chile", chn: "China", col: "Colômbia", cro: "Croácia", cze: "Tchéquia", den: "Dinamarca", ecu: "Equador", egy: "Egito", esp: "Espanha", est: "Estônia", fin: "Finlândia", fra: "França", gbr: "Grã-Bretanha", geo: "Geórgia", ger: "Alemanha", gre: "Grécia", hkg: "Hong Kong", hun: "Hungria", ina: "Indonésia", ind: "Índia", ita: "Itália", jpn: "Japão", kaz: "Cazaquistão", kor: "Coreia do Sul", lat: "Letônia", mon: "Mônaco", ned: "Holanda", nor: "Noruega", nzl: "Nova Zelândia", par: "Paraguai", per: "Peru", phi: "Filipinas", pol: "Polônia", por: "Portugal", rom: "Romênia", rsa: "África do Sul", rus: "Rússia", ser: "Sérvia", srb: "Sérvia", slo: "Eslovênia", svk: "Eslováquia", sui: "Suíça", swe: "Suécia", tha: "Tailândia", tpe: "Taiwan", tun: "Tunísia", tur: "Turquia", ukr: "Ucrânia", uru: "Uruguai", usa: "Estados Unidos", uzb: "Uzbequistão", ven: "Venezuela" };
const tnPlace = (c) => ({ "Great Britain": "Grã-Bretanha", USA: "Estados Unidos", "United Arab Emirates": "Emirados Árabes", UAE: "Emirados Árabes", Monaco: "Mônaco", "China PR": "China", Qatar: "Catar", India: "Índia", Singapore: "Singapura" }[c] || natPT(c));
const tnCountry = (cc) => TN_LAND[cc] || "";
async function renderTnPlayer(lg, id) {
  const here = location.hash, core = `${espnCore(lg)}/athletes/${encodeURIComponent(id)}`;
  app.innerHTML = '<p class="muted">Carregando tenista…</p>';
  const [a, st, past, h2h, champs] = await Promise.all([espn(core).catch(() => ({})), espn(`${core}/statistics`).catch(() => null), tnFile("past-ten"), tnFile("h2h-ten"), tnFile("champions-ten"), tnSeason(), loadSchedule([lg])]);
  if (location.hash !== here) return;
  const t = teamMap(lg)[id], name = t?.name || a.displayName || tnName(id) || Object.values(past).flat().flatMap((r) => Object.values(r[4])).find((w) => w[0] === id)?.[1];
  if (!name) { app.innerHTML = '<p class="muted">Não consegui carregar este tenista agora.</p>'; return; }
  const wonNow = Object.values(tn.briefs).filter((g) => +g.i.split("-")[1] >= state.ten.season).flatMap((g) => ["1", "2"].filter((k) => g.w?.[k]?.[0] === id).map(() => [g.i, g.n, g.e.slice(0, 10), g.t])), side = state.ten.conferences.find((c) => c.teams.some((x) => x.id === id))?.k;
  const titles = [...wonNow, ...Object.values(past).flat().filter((r) => Object.values(r[4]).some((w) => w[0] === id)).reverse()].filter((r) => !/^865-/.test(r[0])), women = side === "w" || (!side && Object.values(past).flat().some((r) => r[4][2]?.[0] === id));
  const slams = [...(champs.total?.m || []), ...(champs.total?.w || [])].find((x) => x[2] === id)?.[3] || titles.filter((r) => Object.values(r[3]).includes("GS")).length;
  const s = Object.fromEntries((st?.splits?.categories || []).flatMap((c) => c.stats || []).map((x) => [x.name, x])), v = (k) => s[k]?.displayValue, cc = t?.cc || /500\/([a-z]+)\.png/.exec(a.flag?.href || "")?.[1] || tnCC(id);
  const year = tnOf(id), dbl = tnOf(id, true).filter((x) => x.m[1] > 2), next = [...tnOf(id, true)].reverse().find((x) => x.m[8] < 2 && tnNoon(x.m[3]) > new Date(Date.now() - 36 * 36e5).toISOString());
  const facts = [["Ranking", t?.rk ? `${t.rk}º` : ""], ["Pontos", t?.pts ? num(t.pts) : ""], ["Temporada", t?.record && t.record !== "0-0" ? t.record : ""], ["Carreira", +v("singlesWon") ? `${v("singlesWon")}-${v("singlesLost")}` : ""], ["Títulos", v("singlesTitles") || (titles.length ? String(titles.length) : "")], ["Grand Slams", slams ? String(slams) : ""]].filter(([, x]) => x);
  const dob = a.dateOfBirth ? new Date(a.dateOfBirth).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "", place = (a.birthPlace?.summary || [a.birthPlace?.city, a.birthPlace?.country].filter(Boolean).join(", ")).trim().replace("Rio de janeiro", "Rio de Janeiro").replace("Sao Paulo", "São Paulo");
  const bio = [["Idade", a.age ? `${a.age} anos${dob ? ` (${dob})` : ""}` : ""], ["Altura", fmtHeight(a.displayHeight)], ["Peso", fmtWeight(a.displayWeight)], ["Mão", { Right: women ? "Destra" : "Destro", Left: women ? "Canhota" : "Canhoto" }[(a.hand?.displayValue || "").split("-")[0].trim()] || ""],
    ["Nasceu em", place.replace(/, ([^,]+)$/, (_, c) => `, ${natPT(c)}`)], ["Profissional desde", a.debutYear || ""], ["Títulos em duplas", +v("doublesTitles") ? v("doublesTitles") : ""], ["Prêmios", s.prize?.value ? `US$ ${num(Math.round(s.prize.value))}` : ""]].filter(([, x]) => x);
  // resultados por torneio, do mais novo para o mais antigo
  const byTour = (xs) => { const map = new Map(); xs.filter((x) => x.m[8] === 2).forEach((x) => { if (!map.has(x.tid)) map.set(x.tid, []); map.get(x.tid).push(x); }); return [...map.values()]; };
  const result = (xs) => { const { m, g } = xs[0], win = tnVersus(id, m).won; return m[2] === 7 && win ? `${icon("cup")}${women ? "Campeã" : "Campeão"}` : m[2] === 7 ? "Vice" : tnRound(g, m[1], m[2]); };
  const block = (xs) => `<details class="tn-res"><summary>${tnBadge(xs[0].g)}<span class="tn-tn"><b>${esc(xs[0].g.n)}</b><small>${esc([tnSpan(xs[0].g), xs[0].g.s].filter(Boolean).join(" · "))}</small></span><strong>${result(xs)}</strong></summary>${xs.map((x) => tnMatch(x.tid, x.m, true)).join("")}</details>`;
  const list = (xs, title) => { const ts = byTour(xs); return ts.length ? `<h2>${title}</h2><div class="card gl">${ts.slice(0, 6).map(block).join("")}${ts.length > 6 ? `<details class="mma-more"><summary>Todos os torneios</summary>${ts.slice(6).map(block).join("")}</details>` : ""}</div>` : ""; };
  // adversários mais frequentes: os anos fechados mais a temporada
  const met = {};
  Object.entries(h2h.pairs || {}).forEach(([k, x]) => { const [p, q] = k.split("-"); if (p === id) met[q] = [x[0], x[1]]; else if (q === id) met[p] = [x[1], x[0]]; });
  year.filter(({ tid, m }) => +tid.split("-")[1] > (h2h.until || 0) && m[8] === 2 && m[9] >= 0 && m[10] !== "wo").forEach(({ m }) => { const { won, rival } = tnVersus(id, m); (met[rival] ||= [0, 0])[won ? 0 : 1]++; });
  const rivals = Object.entries(met).filter(([q, x]) => x[0] + x[1] > 2 && tnName(q)).sort((x, y) => y[1][0] + y[1][1] - x[1][0] - x[1][1]).slice(0, 12), rival = ([q, x]) => tnPerson("", { id: q, name: tnName(q), cc: tnCC(q) }, tnRank(q) ? `${tnRank(q)}º` : "", `<span class="${x[0] > x[1] ? "pos" : x[0] < x[1] ? "neg" : ""}">${x[0]}-${x[1]}</span>`);
  const byYear = {};
  titles.forEach((r) => (byYear[tnYear(r)] ||= []).push(r));
  app.innerHTML = `<div class="team-head mma-head tn-pro">${tnPic(id, name, "player-photo")}<div><h1>${esc(name)}</h1><div class="muted">${mmaFlag(cc)}${esc(tnCountry(cc) || natPT(a.citizenship || ""))}</div></div>${t ? followHTML(`${lg}:${id}`) : ""}</div>${t ? panelHTML(`${lg}:${id}`) : ""}
    ${facts.length ? `<div class="f1-facts facts tn-facts">${facts.map(([k, x]) => `<div class="fact"><b>${esc(x)}</b><span>${k}</span></div>`).join("")}</div>` : ""}
    ${next ? `<h2>${next.m[8] === 1 ? "Jogando agora" : "Próximo jogo"}</h2><div class="card gl"><a class="gl-head" href="${tnPageHref(next.tid, tnDayOf(next.m))}"><b>${esc(next.g.n)}</b><span>${tnRound(next.g, next.m[1], next.m[2])}</span></a>${tnMatch(next.tid, next.m, true)}</div>` : ""}
    ${list(year, `Temporada ${state.ten.season}`)}${list(dbl, "Duplas")}
    <div class="mma-two">${rivals.length ? `<section><h2>Adversários mais frequentes</h2><div class="card gl">${rivals.slice(0, 5).map(rival).join("")}${rivals.length > 5 ? `<details class="mma-more"><summary>Mais adversários</summary>${rivals.slice(5).map(rival).join("")}</details>` : ""}</div></section>` : ""}
    ${bio.length ? `<section><h2>Perfil</h2><div class="card"><dl class="bio">${bio.map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join("")}</dl></div></section>` : ""}</div>
    ${titles.length ? `<h2>Títulos${Object.keys(byYear).at(0) <= 2008 ? " desde 2007" : ""}</h2><div class="card tn-titles">${Object.entries(byYear).reverse().map(([y, xs]) => `<div><b>${y}</b><span>${xs.map((r) => `<a${tnTo(r[0])}${Object.values(r[3]).includes("GS") ? ' class="gs"' : ""}>${esc(r[1])}</a>`).join("")}</span></div>`).join("")}</div>` : ""}`;
  paintNotices();
}

// ------------------------------------------------------------------ anos anteriores e favoritos
async function renderTnPast(lg, year) {
  const here = location.hash;
  app.innerHTML = '<p class="muted">Carregando…</p>';
  const d = await tnFile("past-ten"), y = pastYear(lg, year), months = {};
  if (location.hash !== here) return;
  (d[y] || []).forEach((r) => (months[MMA_MONTHS[r[2].slice(5, 7) - 1]] ||= []).push(r));
  const row = ([i, n, day, t, w]) => `<a class="tn-tour past"${tnTo(i)}>${Object.values(t).some(Boolean) ? tnBadge({ t }) : `<span class="tn-cat">${t.m != null ? "ATP" : "WTA"}</span>`}<span class="tn-tn"><b>${esc(n)}</b><small>${shortDay(day)}</small></span><span class="tn-won">${["1", "2"].filter((k) => w[k]).map((k) => `<span>${mmaFlag(w[k][2])}${esc(tnBrief(w[k][1]))}</span>`).join("")}</span></a>`;
  app.innerHTML = `<h2 class="sr-only">Torneios de ${y}</h2><div class="gl-all">${Object.entries(months).map(([m, xs]) => `<section class="card gl"><div class="gl-head"><b>${m}</b><span>${tnTimes(xs.length, "torneio", "torneios")}</span></div>${xs.map(row).join("")}</section>`).join("") || '<p class="muted">Sem torneios neste ano.</p>'}</div>`;
}
function tnFavCard(lg, t) {
  const fill = async () => {
    await Promise.all([tnSeason(), loadSchedule([lg])]);
    const el = app.querySelector(`[data-tnf="${t.id}"]`), xs = tnOf(t.id, true), next = [...xs].reverse().find((x) => x.m[8] < 2);
    if (el) el.innerHTML = `<dt>Ranking</dt><dd>${t.rk ? `${t.rk}º · ${num(t.pts)} pts` : "fora do top 150"}</dd><dt>Último jogo</dt><dd>${tnLastLine(xs.find((x) => x.m[8] === 2), t.id)}</dd><dt>${next?.m[8] === 1 ? '<span class="live">Ao vivo</span>' : "Próximo"}</dt><dd>${tnLastLine(next, t.id)}</dd>`;
  };
  setTimeout(fill, 0);
  return `<div class="card fav-card"><a class="top" href="${tnHref(t.id)}">${tnPic(t.id, t.name)}<span><b>${esc(t.name)}</b><span class="muted small">${LG_NAME[lg]} · ${esc(t.record || "")}</span></span></a>
    <div class="fav-alerts">${followHTML(`${lg}:${t.id}`)}</div>${panelHTML(`${lg}:${t.id}`)}<dl data-tnf="${esc(t.id)}"><dt>Ranking</dt><dd>…</dd></dl></div>`;
}

SPORT_KIT.ten = {
  past: renderTnPast,
  solo: {
    row: tnRow, count: (n) => tnTimes(n, "torneio", "torneios"), unit: "Mês", fromFile: tnFromFile, fromBoard: tnBoard,
    mine: (lg, g) => tnOn(...g.id.split("~")).some((m) => tnFav(m[5]) || tnFav(m[6])),
    parts: [["today", "Jogos do dia"], ["next", "Próximos torneios"], ["bra", "Brasileiros"], ["table", "Ranking"], ["last", "Últimos campeões"], ["news", "Destaques"]],
    home: renderTnHome, games: renderTnCalendar, page: renderTnTour, who: renderTnPlayer, card: tnFavCard,
    tags: { title: "Título", upset: "Zebra", br: "Brasil" }, notices: { soon: "Pouco antes", start: "Início da partida", quarter: "Fim de cada set", final: "Resultado" },
    // para a busca: quem ganhou Grand Slam e já parou
    async archive(lg) {
      const [champs] = await Promise.all([tnFile("champions-ten"), loadSchedule([lg])]), now = teamMap(lg), old = {};
      [...champs.m, ...champs.w].flatMap(([, s]) => Object.values(s)).forEach(([name, , id]) => { if (id && !now[id]) old[id] ||= { id, name, lg, logo: headshot(lg, id) }; });
      return { athletes: Object.values(old), events: [] };
    },
    search(add) {
      add("Torneios", "#/ten/jogos", "torneios torneio calendario agenda tournaments schedule atp wta 1000 500 250 masters");
      add("Rankings", "#/ten", "ranking rankings atp wta numero 1 number one pontos points brasileiros");
      add("Grand Slams", "#/ten/campeoes", "grand slam slams majors campeoes champions titulos historia recordes federer nadal djokovic guga serena");
      add("Estatísticas", "#/ten/numeros", "estatisticas stats lideres leaders vitorias aproveitamento titulos saibro grama dura clay grass hard tie-break");
      add("Tenistas", "#/ten/tenistas", "tenistas jogadores jogadoras players atletas brasileiros");
      add("Temporadas passadas", "#/temporadas/ten/ultima", "historico arquivo anos anteriores past seasons campeoes");
      Object.values(tn.briefs).filter((g) => new Date(g.e) > Date.now() - 200 * 864e5).forEach((g) => add(`${g.n} ${g.i.split("-")[1]}`, tnPageHref(g.i), `${g.f} ${g.c.join(" ")} torneio tournament chave draw ${tnTop(g) === 5 ? "grand slam major" : ""}`, { base: 0.1 }));
    },
  },
};
