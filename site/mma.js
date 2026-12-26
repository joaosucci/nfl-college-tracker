/* UFC: o evento é o "jogo" e tem umas 13 lutas; em vez de times há lutadores, separados por categoria (scripts/ufc.py e scripts/update_ufc.py).
   Dados: schedule-ufc.json (eventos), cards-ufc.json (as lutas da temporada), rankings-ufc.json, champions-ufc.json e past-ufc.json (anos anteriores).
   A página do evento desenha o card salvo e depois o da ESPN, no mesmo formato: mmaCard() faz aqui o que card() faz em scripts/ufc.py. */
"use strict";

// ------------------------------------------------------------------ nomes em português
const MMA_DIV = {
  hw: ["Peso-pesado", "982"], lhw: ["Meio-pesado", "990"], mw: ["Peso-médio", "972"], ww: ["Meio-médio", "969"], lw: ["Peso-leve", "986"], fw: ["Peso-pena", "999"], bw: ["Peso-galo", "970"], flw: ["Peso-mosca", "956"],
  wbw: ["Peso-galo feminino", "1003"], wflw: ["Peso-mosca feminino", "1007"], wsw: ["Peso-palha feminino", "1006"], cw: ["Peso combinado", ""], wfw: ["Peso-pena feminino", ""], p4p: ["Peso por peso masculino", ""], wp4p: ["Peso por peso feminino", ""],
};
const mmaDiv = (k) => MMA_DIV[k]?.[0] || MMA_DIV.cw[0];
const MMA_SEG = { main: "Card principal", prelims1: "Preliminares", prelims2: "Preliminares iniciais" };
const MMA_BASE = { Orthodox: "Destro", Southpaw: "Canhoto", Switch: "Troca de base", "Open Stance": "Base aberta" };
const MMA_HOW = {
  Punch: "soco", Punches: "socos", Kick: "chute", Kicks: "chutes", Knee: "joelhada", Knees: "joelhadas", Elbow: "cotovelada", Elbows: "cotoveladas", Slam: "queda", "Flying Knee": "joelhada voadora", "Spinning Back Kick": "chute giratório", "Spinning Back Fist": "soco giratório",
  "Rear Naked Choke": "mata-leão", "Guillotine Choke": "guilhotina", "Arm Triangle": "katagatame", "Arm Triangle Choke": "katagatame", Armbar: "chave de braço", "Neck Crank": "cervical", "D'Arce Choke": "estrangulamento d'arce", "Triangle Choke": "triângulo", "Triangle Choke With Armbar": "triângulo com chave de braço",
  "Anaconda Choke": "anaconda", Kimura: "kimura", "Calf Slicer": "chave de panturrilha", "Heel Hook": "chave de calcanhar", Kneebar: "chave de joelho", "Ankle Lock": "chave de tornozelo", "Von Flue Choke": "estrangulamento von flue", "Suloev Stretch": "suloev", Twister: "twister", Injury: "lesão", Retirement: "desistência",
};
const MMA_RES = { kotko: "Nocaute", tko: "Nocaute técnico", submission: "Finalização", decision: "Decisão", draw: "Empate", "no-contest": "Sem resultado", dq: "Desclassificação" };
const MMA_KIND = { unanimous: "unânime", split: "dividida", majority: "majoritária", "doctors-stoppage": "parada médica" };
const mmaRes = (r) => MMA_RES[String(r || "").split("---")[0]] || "";
// "Finalização (mata-leão)", "Decisão unânime"
function mmaHow(res, how) {
  const [a, b] = String(res || "").split("---"), kind = MMA_KIND[b];
  const detail = a === "decision" ? "" : kind || (MMA_HOW[how] ?? "");
  return `${MMA_RES[a] || ""}${a === "decision" && kind ? ` ${kind}` : detail ? ` (${detail})` : ""}`;
}
const mmaRound = (f) => (f.p ? `${f.p}º round${f.t ? `, ${f.t}` : ""}` : "");

// ------------------------------------------------------------------ dados
const mmaFiles = {};
const mmaFile = (name) => (mmaFiles[name] = mmaFiles[name] || load(`${name}-ufc`).catch((e) => { console.error(e); delete mmaFiles[name]; return {}; }));
const mmaPic = (id, name, cls = "mma-pic") => (id ? `<img class="${cls}" src="${headshot("ufc", esc(id))}" alt="" data-n="${esc(name)}" loading="lazy" onerror="photoFail(this)">` : `<span class="${cls} no-photo">?</span>`);
const mmaFlag = (cc) => (/^[a-z]{2,3}$/.test(cc || "") ? `<img class="mma-flag" src="https://a.espncdn.com/i/teamlogos/countries/500/${cc}.png" alt="" loading="lazy" onerror="this.remove()">` : "");
const mmaHref = (id) => `#/jogador/ufc/${encodeURIComponent(id)}`;
// nome (ou foto) que abre a página do lutador; sem id na ESPN, fica só o texto
const mmaLink = (id, inner, cls = "") => (id ? `<a class="mma-who ${cls}" href="${mmaHref(id)}">${inner}</a>` : inner);
const mmaPicLink = (id, name) => (id ? `<a class="mma-face" href="${mmaHref(id)}" tabindex="-1" aria-hidden="true">${mmaPic(id, name)}</a>` : mmaPic(id, name));
// posição no ranking da categoria: { k, r: "C" ou "1" a "15" }
let mmaRanks = null;
const mmaPos = (r) => (r === "C" ? 0 : r ? +r : 99);
async function mmaLoadRanks() {
  const d = await mmaFile("rankings");
  mmaRanks = {};
  Object.entries(d.ranks || {}).forEach(([k, xs]) => { if (!/p4p/.test(k)) xs.forEach((x) => {
    if (!x.id) return;
    const all = { ...mmaRanks[x.id]?.all, [k]: x.r }, best = Object.keys(all).sort((a, b) => mmaPos(all[a]) - mmaPos(all[b]))[0];
    mmaRanks[x.id] = { k: best, r: all[best], all }; // há quem esteja no ranking de duas categorias: vale a melhor posição
  }); });
  return d;
}
const mmaRank = (id, k) => { const x = mmaRanks?.[id], r = k ? x?.all[k] : x?.r; return !r ? "" : r === "C" ? (/^w/.test(k || x.k) ? "Campeã" : "Campeão") : `#${r}`; };
const mmaRankLong = (id) => { const x = mmaRanks?.[id]; return !x ? "" : x.r === "C" ? `${/^w/.test(x.k) ? "Campeã" : "Campeão"} do ${mmaDiv(x.k).toLowerCase()}` : `${x.r}º no ${mmaDiv(x.k).toLowerCase()}`; };

// "UFC 335", "UFC Fight Night"; o resto do nome é a luta principal, que já aparece
const mmaShort = (name) => { const [a, b] = String(name || "").split(":"); return (a.trim() === "UFC" && b ? b : a).trim(); }; // "UFC: Ultimate Ultimate 96"
const MMA_MONTHS = "Janeiro Fevereiro Março Abril Maio Junho Julho Agosto Setembro Outubro Novembro Dezembro".split(" ");
const mmaMonth = (date) => { const [y, m] = dayOf(date).split("-"); return `${MMA_MONTHS[m - 1]} de ${y}`; };
// evento de schedule-ufc.json ou past-ufc.json
const mmaEvent = (e) => ({
  id: e.i, date: e.d, main: e.m || e.d, end: new Date(+new Date(e.m || e.d) + 3 * 36e5).toISOString(), week: mmaMonth(e.d), state: e.st || "post", status: e.x || "", completed: (e.st || "post") === "post" && !e.x, teams: [],
  name: e.n, place: [e.v, e.c].filter(Boolean).join(" · "), city: e.c || "", fights: e.q || 0, star: e.f || [], won: e.o ?? null, ids: e.p || [],
});
// o mesmo, do placar da ESPN; igual a brief() em scripts/ufc.py
function mmaBoard(json) {
  return (json.events || []).filter((ev) => ev.competitions?.length && !/Contender Series|Ultimate Fighter .*Semifinal/.test(ev.name)).map((ev) => {
    const last = ev.competitions.at(-1), st = ev.status.type, who = [...(last.competitors || [])].sort((a, b) => a.order - b.order), v = last.venue || ev.venues?.[0] || {};
    const cc = (a) => /500\/([a-z]+)\.png/.exec(a.flag?.href || "")?.[1] || "";
    const known = (c) => c.athlete && !/TBA$/i.test(c.athlete.displayName || "TBA"), win = who.findIndex((c) => c.winner);
    return mmaEvent({
      i: ev.id, d: ev.date, m: last.date, n: ev.name, v: v.fullName, c: [v.address?.city, v.address?.state || v.address?.country].filter(Boolean).join(", "), st: st.state, q: ev.competitions.length,
      f: who.filter(known).map((c) => [String(c.id), c.athlete.displayName, cc(c.athlete)]), p: ev.competitions.flatMap((c) => (c.competitors || []).filter(known).map((x) => String(x.id))),
      x: { STATUS_POSTPONED: "Adiado", STATUS_CANCELED: "Cancelado" }[st.name], ...(win >= 0 ? { o: win } : {}),
    });
  });
}
const MMA_STATS = { knockDowns: "kd", totalStrikes: "tot", sigStrikes: "sig", headStrikes: "head", bodyStrikes: "body", legStrikes: "leg", timeInControl: "ctl", takedowns: "td", submissions: "sub" };
// resposta do fightcenter da ESPN -> lutas no formato de cards-ufc.json; igual a card() em scripts/ufc.py
function mmaCard(d) {
  const rec = (s) => String(s || "").replace(/^(\d+-\d+)-0$/, "$1"), kindOf = Object.fromEntries(Object.entries(MMA_DIV).filter(([, x]) => x[1]).map(([k, x]) => [x[1], k]));
  const val = (s) => (String(s.displayValue || "0").includes("/") ? s.displayValue.split("/").map((x) => parseInt(x, 10) || 0) : Math.trunc(s.value || 0));
  const fighter = (c) => {
    const a = c.athlete;
    if (!a || /TBA$/i.test(a.displayName || "TBA")) return {};
    const ml = (c.bets?.odds || []).find((o) => o.type === "moneyline")?.values?.find((v) => v.odds)?.odds, cc = /500\/([a-z]+)\.png/.exec(a.flag?.href || "")?.[1];
    const x = Object.fromEntries((c.stats || []).filter((s) => MMA_STATS[s.name]).map((s) => [MMA_STATS[s.name], val(s)]));
    return { id: String(c.id), n: a.displayName, s: a.shortName || a.displayName, c: cc === "blank" ? "" : cc, r: rec(c.displayRecord), age: a.age, h: a.displayHeight, w: a.displayWeight, reach: a.displayReach, st: a.stance?.text, win: c.winner ? 1 : 0, ml, ...(Object.keys(x).length ? { x } : {}) };
  };
  return Object.entries(d.cards || {}).flatMap(([seg, part]) => (part.competitions || []).map((m) => {
    const st = m.status, note = m.note || "", res = st.result || {}, pre = st.type.state === "pre";
    return {
      id: String(m.id), seg, d: m.date, k: kindOf[m.type?.id] || "cw", state: st.type.state, name: st.type.name, f: [...(m.competitors || [])].sort((a, b) => a.order - b.order).map(fighter),
      title: /Title Fight/.test(note), main: /Main Event/.test(note), ...(pre ? {} : { p: st.period || 0, t: st.displayClock || "" }), ...(res.name ? { res: res.name, how: res.displayDescription } : {}),
    };
  }));
}

// ------------------------------------------------------------------ linha do evento, na aba Jogos e nas listas
const mmaTime = (d) => new Date(d).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).replace(/:00$/, "h").replace(":", "h");
function mmaRow(lg, g, withDay = false) {
  const live = isLiveNow(g), over = g.state === "post", [a, b] = g.star;
  const cls = (i) => (over && g.won != null && g.won !== i ? "lose" : "");
  const who = (f, i) => `<a class="gr-team ${cls(i)}" href="${mmaHref(f[0])}">${mmaPic(f[0], f[1], "mma-pic mini")}${favs.has(lg, f[0]) ? icon("star") : ""}<span>${esc(f[1])}</span></a>`;
  const when = live ? '<b class="live">Ao vivo</b>' : g.status ? `<b>${esc(g.status.toLowerCase())}</b>` : g.state === "pre" ? `<b>${mmaTime(g.date)}</b>` : over ? "Fim" : "atualizando…";
  const note = [mmaShort(g.name), g.state === "pre" && !g.status && g.main !== g.date ? `principal às ${mmaTime(g.main)}` : "", g.city].filter(Boolean).join(" · ");
  return `<div class="gr clickable${live ? " is-live" : ""}" data-href="${gameHref(lg, g.id)}"><div class="gr-top"><span class="gr-note">${esc(note)}</span></div>
    <a class="gr-when" href="${gameHref(lg, g.id)}">${withDay ? `<span>${shortDay(dayOf(g.date))}</span>` : ""}${when}</a>
    <div class="gr-teams">${a && b ? who(a, 0) + who(b, 1) : '<span class="gr-team lose"><span>Lutas a definir</span></span>'}</div>
    ${over ? "" : '<span class="br-tv">🇧🇷 Paramount+</span>'}</div>`;
}

// ------------------------------------------------------------------ luta
// chance pelas odds, sem a margem da casa
function mmaChance(f) {
  const p = f.f.map((x) => { const o = +x.ml; return o ? (o < 0 ? -o / (100 - o) : 100 / (o + 100)) : 0; });
  return p.length === 2 && p[0] && p[1] ? p.map((x) => Math.round((x / (p[0] + p[1])) * 100)) : null;
}
const mmaClock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
// uma linha da comparação: valor, nome, valor; com números, a barra embaixo
const mmaLine = (name, a, b, na, nb) => {
  const t = na + nb;
  return `<div class="mf-st"><b class="${na > nb ? "best" : ""}">${a}</b><span>${name}</span><b class="${nb > na ? "best" : ""}">${b}</b>${t ? `<i class="mf-bar"><i style="width:${(na / t) * 100}%"></i></i>` : ""}</div>`;
};
function mmaFightBody(f) {
  const [a, b] = f.f;
  if (!a?.id || !b?.id) return "";
  const link = (x) => `<a href="${mmaHref(x.id)}">${esc(x.n)}</a>`;
  let stats = "";
  if (a.x && b.x && f.state !== "pre") {
    const hits = (name, k) => { const [p, q] = [a.x[k], b.x[k]]; return Array.isArray(p) && Array.isArray(q) ? mmaLine(name, `${p[0]}<small>/${p[1]}</small>`, `${q[0]}<small>/${q[1]}</small>`, p[0], q[0]) : ""; };
    const n = (name, k, say = String) => mmaLine(name, say(a.x[k] || 0), say(b.x[k] || 0), a.x[k] || 0, b.x[k] || 0);
    stats = `<div class="mf-stats">${n("Knockdowns", "kd")}${hits("Golpes significativos", "sig")}${hits("Total de golpes", "tot")}${hits("Na cabeça", "head")}${hits("No corpo", "body")}${hits("Nas pernas", "leg")}${hits("Quedas", "td")}${n("Tentativas de finalização", "sub")}${n("Tempo de controle", "ctl", mmaClock)}</div>`;
  }
  const c = f.state === "pre" && mmaChance(f);
  const tale = [["Cartel", a.r, b.r], ["Idade", a.age, b.age], ["Altura", fmtHeight(a.h), fmtHeight(b.h)], ["Peso", fmtWeight(a.w), fmtWeight(b.w)], ["Envergadura", mmaReach(a.reach), mmaReach(b.reach)], ["Base", MMA_BASE[a.st], MMA_BASE[b.st]]]
    .filter(([, x, y]) => x || y).map(([name, x, y]) => mmaLine(name, esc(x || "—"), esc(y || "—"), 0, 0)).join("");
  let bets = "";
  if (f.state === "pre") {
    const x = duelOdds(oddsNow, "ufc", a.n, b.n, f.d);
    if (+a.ml && +b.ml) x.o = { ...x.o, draftkings: [+a.ml, +b.ml] };
    bets = oddsTable("ufc", x, [[esc(a.n.split(" ").at(-1)), 0], [esc(b.n.split(" ").at(-1)), 1]]);
  }
  return `<div class="mf-body"><div class="mf-names">${link(a)}${link(b)}</div>${c ? `<div class="mf-stats">${mmaLine("Chance de vitória", `${c[0]}%`, `${c[1]}%`, c[0], c[1])}</div>` : ""}${stats}${tale ? `<div class="mf-tale">${tale}</div>` : ""}${bets}</div>`;
}
const mmaReach = (r) => { const n = parseFloat(r); return !n ? "" : prefs.units === "metric" ? `${(n * 0.0254).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m` : r; };
// past: evento de outro ano, em que o ranking de hoje não vale
function mmaFight(f, open = false, past = false) {
  const over = f.state === "post", live = f.state === "in", won = f.f.some((x) => x.win), off = { STATUS_CANCELED: "Cancelada", STATUS_POSTPONED: "Adiada" }[f.name];
  const side = (x) => (x?.id
    ? `<span class="mf-side${over && won && !x.win ? " lose" : ""}">${mmaPicLink(x.id, x.n)}<span class="mf-who"><b>${favs.has("ufc", x.id) ? icon("star") : ""}${mmaLink(x.id, esc(x.n))}</b><small>${mmaFlag(x.c)}${[past ? "" : mmaRank(x.id, f.k), x.r].filter(Boolean).map((s) => `<span>${esc(s)}</span>`).join(" · ")}</small></span></span>`
    : `<span class="mf-side lose">${mmaPic("", "")}<span class="mf-who"><b>A definir</b></span></span>`);
  const result = off ? `<b>${off}</b>` : over ? `<b>${esc(mmaHow(f.res, f.how) || "Fim")}</b>${/decision|draw/.test(f.res || "") ? "" : ` ${esc(mmaRound(f))}`}` : "";
  const mid = live ? `<b class="live">${esc(f.t || "Ao vivo")}</b><small>${f.p ? `${f.p}º round` : ""}</small>` : "x";
  const body = mmaFightBody(f);
  return `<details class="mf${f.main ? " big" : ""}${live ? " is-live" : ""}${body ? "" : " empty"}" ${open && body ? "open" : ""}><summary><span class="mf-top">${mmaDiv(f.k)}${f.title ? ` <em>${icon("cup")}Cinturão</em>` : ""}${result ? `<span>${result}</span>` : ""}</span>${side(f.f[0])}<span class="mf-mid">${mid}${body ? '<i class="mf-more"></i>' : ""}</span>${side(f.f[1])}</summary>${body}</details>`;
}

// ------------------------------------------------------------------ página do evento
async function renderMmaEvent(lg, id) {
  const here = location.hash;
  if (app.dataset.view !== here) app.innerHTML = '<p class="muted">Carregando evento…</p>';
  const [cards, years] = await Promise.all([mmaFile("cards"), mmaFile("past"), mmaLoadRanks(), loadSchedule([lg]), loadOdds()]);
  if (location.hash !== here) return;
  const known = () => leagueGames(lg).find((g) => g.id === id);
  const past = known() ? null : Object.values(years).flat().find((e) => e.i === id);
  const draw = (fights, g, fresh) => {
    const segs = Object.keys(MMA_SEG).map((k) => [k, fights.filter((f) => f.seg === k)]).filter(([, xs]) => xs.length);
    const live = fights.some((f) => f.state === "in"), date = new Date(g.date).toLocaleDateString("pt-BR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });
    paint(`<div class="mma-event"><h1>${esc(mmaShort(g.name))}</h1>
      <p class="lede">${live ? '<span class="live">AO VIVO</span> · ' : g.status ? `${esc(g.status)} · ` : ""}${date}${g.place ? ` · ${esc(g.place)}` : ""}${g.state !== "post" ? " · 🇧🇷 Paramount+" : ""}</p>
      ${segs.map(([k, xs]) => `<section class="card gl"><div class="gl-head"><b>${MMA_SEG[k]}</b>${past ? "" : `<span>${mmaTime(xs[0].d)}</span>`}</div>${xs.map((f) => mmaFight(f, !!f.main && k === "main", !!past)).join("")}</section>`).join("") || `<p class="card muted">${fresh ? "As lutas ainda não foram anunciadas." : "Carregando as lutas…"}</p>`}</div>`);
  };
  const g = known(), saved = cards.events?.[id];
  if (g && saved) draw(saved, g, true);
  const old = g && saved && Date.now() - new Date(g.date) > 36 * 36e5;
  if (old) return;
  const step = async () => {
    let fights;
    try {
      const d = await espn(`${espnWeb(lg)}/fightcenter/${encodeURIComponent(id)}`);
      if (location.hash !== here) return;
      fights = mmaCard(d);
      if (past && d.event) d.event.date = past.d; // o dia no lugar do evento
      const top = past && fights.findIndex((f) => past.f?.length === 2 && past.f.every(([x]) => f.f.some((y) => y.id === x)) && f.seg === "main");
      if (top > 0) { fights.forEach((f, i) => (f.main = i === top)); fights.unshift(...fights.splice(top, 1)); } // a ESPN às vezes erra a principal (MAIN em scripts/ufc.py)
      if (fights.length && fights.every((f) => f.state !== "pre" || f.name !== "STATUS_SCHEDULED") && cards.events) cards.events[id] = fights;
      const on = fights.some((f) => f.state === "in"), all = fights.length > 0 && fights.every((f) => f.state === "post");
      draw(fights, { ...(known() || { name: d.event?.name, place: [d.venue?.fullName, d.venue?.address?.city].filter(Boolean).join(" · "), date: d.event?.date }), ...(all || on ? { state: all ? "post" : "in" } : {}) }, true);
    } catch (e) {
      if (location.hash !== here) return;
      if (!g && !fights) app.innerHTML = '<p class="muted">Não consegui carregar este evento agora.</p>';
      else if (!saved) draw([], g, true);
    }
    // entre uma luta e outra nenhuma está "ao vivo": vale o evento ter começado e ainda ter luta por fazer
    clearTimeout(state.gameTimer);
    const going = fights?.length && fights.some((f) => f.state !== "post") && Date.now() > new Date((known() || g || {}).date || 0) - 6e5;
    const again = () => { if (location.hash !== here) return; if (document.hidden) state.gameTimer = setTimeout(again, 15e3); else step(); };
    if (going || (!fights && g && isOn(g))) state.gameTimer = setTimeout(again, 15e3);
  };
  if (!saved && g) draw([], g, false);
  await step();
}

// ------------------------------------------------------------------ resumo do UFC
const mmaBox = (title, href, more, body, cls = "") => (body ? `<section class="card gl ${cls}"><div class="gl-head"><b>${title}</b></div>${body}${href ? `<a class="gl-more" href="${href}">${more}</a>` : ""}</section>` : "");
const mmaPerson = (n, id, name, sub, value = "") => { const x = `<span class="top-n">${n}</span>${mmaPic(id, name)}<span class="top-name"><b>${esc(name)}</b>${sub ? `<span class="muted small">${sub}</span>` : ""}</span><strong>${value}</strong>`; return id ? `<a class="top-row mma-row" href="${mmaHref(id)}">${x}</a>` : `<div class="top-row mma-row">${x}</div>`; };
async function renderMmaHome(lg) {
  const here = location.hash;
  if (app.dataset.view !== here) app.innerHTML = '<p class="muted">Carregando…</p>';
  const [rep, cards, ranks] = await Promise.all([loadReport(), mmaFile("cards"), mmaLoadRanks(), loadSchedule([lg]), loadOdds()]);
  if (location.hash !== here) return;
  const games = leagueGames(lg).filter((g) => !g.status), next = games.filter((g) => g.state !== "post"), last = games.filter((g) => g.completed).at(-1), show = next.find((g) => cards.events?.[g.id]?.length);
  if (show && isOn(show)) { // evento em andamento: os resultados saem luta a luta
    try { const f = mmaCard(await espn(`${espnWeb(lg)}/fightcenter/${show.id}`)); if (f.length) cards.events[show.id] = f; } catch (e) { /* fica com o card salvo */ }
    if (location.hash !== here) return;
  }
  const block = (title, g, n) => {
    const fights = (cards.events?.[g?.id] || []).filter((f) => f.seg === "main").slice(0, n);
    return fights.length ? `<section class="card gl"><a class="gl-head" href="${gameHref(lg, g.id)}"><b>${title}</b><span>${isLiveNow(g) ? '<span class="live">Ao vivo</span>' : `${longDay(dayOf(g.date))}${g.state === "pre" ? `, ${mmaTime(g.main)}` : ""}`}</span></a>${fights.map((f) => mmaFight(f)).join("")}<a class="gl-more" href="${gameHref(lg, g.id)}">Todas as lutas</a></section>` : "";
  };
  const champs = Object.entries(ranks.ranks || {}).filter(([k]) => !/p4p/.test(k)).map(([k, xs]) => [k, xs.find((x) => x.r === "C")]).filter(([, x]) => x);
  const boards = mmaBoards(cards.events || {});
  const items = (rep[lg]?.items || []).slice(0, 3), news = (rep[lg]?.news || []).slice(0, 4);
  paint(`<div class="gl-all home mma-home">
    ${nextCard(lg, "Próximos eventos", next, { row: (g) => mmaRow(lg, g, true), first: next.slice(0, 3), all: `Ver todos os ${next.length} eventos`, tab: "Todos os eventos" })}
    ${block(esc(mmaShort(show?.name)), show, 5)}
    ${mmaBox("Campeões", `#/${lg}`, "Rankings completos", champs.length ? `<div class="mma-champs">${champs.map(([k, x]) => `<a ${x.id ? `href="${mmaHref(x.id)}"` : ""}>${mmaPic(x.id, x.n)}<b>${esc(x.n)}</b><small>${mmaDiv(k).replace(" feminino", " fem.")}</small></a>`).join("")}</div>` : "")}
    ${block(`${esc(mmaShort(last?.name))}: resultados`, last, 5)}
    ${mmaBox("Destaques", `#/report/${lg}`, "Todas as notícias", items.length || news.length ? `<div class="rep-top gl-pad">${items.map((it) => reportItemHTML(lg, it)).join("")}</div>${news.length ? `<ul class="news gl-pad">${news.map(newsLink).join("")}</ul>` : ""}` : "")}
    ${mmaBox("Líderes", `#/${lg}/numeros`, "Todas as estatísticas", boards.length ? leadersHTML(boards.slice(0, 4).map((b) => [b.k, b.name]), (k) => boards.find((b) => b.k === k).rows.slice(0, 3).map((r, i) => mmaPerson(i + 1, r.id, r.n, "", r.v)).join("")) : "")}
  </div>`);
}

// ------------------------------------------------------------------ rankings e campeões
const mmaView = { rank: "m", div: null };
const MMA_GROUPS = { m: ["Masculino", ["hw", "lhw", "mw", "ww", "lw", "fw", "bw", "flw"]], f: ["Feminino", ["wbw", "wflw", "wsw"]], p: ["Peso por peso", ["p4p", "wp4p"]] };
async function renderMmaRank(lg) {
  const here = location.hash, d = await mmaLoadRanks();
  if (location.hash !== here) return;
  const who = teamMap(lg);
  const draw = () => {
    const move = (m) => (m ? `<span class="${m > 0 ? "pos" : "neg"}">${m > 0 ? "▲" : "▼"}${Math.abs(m)}</span>` : "");
    const table = (k) => {
      const xs = d.ranks?.[k] || [];
      const row = (x) => mmaPerson(x.r === "C" ? icon("cup") : x.r, x.id, x.n, `${mmaFlag(who[x.id]?.cc)}${esc(who[x.id]?.record || x.rec || "")}`, move(+x.mv || 0));
      return xs.length ? `<section class="card gl"><div class="gl-head"><b>${mmaDiv(k)}</b></div>${xs.slice(0, 6).map(row).join("")}${xs.length > 6 ? `<details class="mma-more"><summary>Ranking completo</summary>${xs.slice(6).map(row).join("")}</details>` : ""}</section>` : "";
    };
    paint(`<h2 class="sr-only">Rankings</h2><div class="seg fill" id="mma-seg">${Object.entries(MMA_GROUPS).map(([k, [name]]) => `<button type="button" data-v="${k}" class="${k === mmaView.rank ? "on" : ""}">${name}</button>`).join("")}</div>
      <div class="mma-cols" data-k="${mmaView.rank}">${MMA_GROUPS[mmaView.rank][1].map(table).join("") || '<p class="muted">Ranking indisponível agora.</p>'}</div>`);
    app.querySelectorAll("#mma-seg button").forEach((b) => (b.onclick = () => { mmaView.rank = b.dataset.v; delete app.dataset.view; draw(); }));
  };
  draw();
}
async function renderMmaChampions(lg) {
  const here = location.hash, d = await mmaFile("champions");
  if (location.hash !== here) return;
  const cc = Object.fromEntries(allTeams(lg).map((t) => [t.id, t.cc])), day = (x) => (x ? new Date(`${x}T12:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" }) : "");
  const divs = Object.keys(MMA_DIV).filter((k) => d[k]?.length);
  const block = (k) => {
    const all = d[k].filter((x, i, xs) => !x.gap || xs[i + 1]?.d !== x.d).reverse(), now = all.find((x) => !x.i), done = now?.gap ? null : now;
    const row = (x, i) => (x.gap ? `<div class="mma-gap">${x.gap === "retirado" ? "Cinturão retirado" : "Cinturão vago"}${x.d ? ` · ${day(x.d)}` : ""}</div>`
      : mmaPerson("", x.id, x.n, `${mmaFlag(cc[x.id])}${esc([day(x.d), x.e].filter(Boolean).join(" · "))}${x.i ? " · interino" : ""}`, x.def ? `${x.def}<small> defesa${x.def > 1 ? "s" : ""}</small>` : ""));
    return `<details class="card gl mma-reigns" ${k === divs[0] ? "open" : ""}><summary class="gl-head">${done ? mmaPicLink(done.id, done.n) : ""}<b>${mmaDiv(k)}</b><span>${done ? mmaLink(done.id, esc(done.n)) : "sem campeão"}</span></summary>${all.map(row).join("")}</details>`;
  };
  paint(`<h2 class="sr-only">Campeões</h2><div class="gl-all">${divs.map(block).join("") || '<p class="muted">Lista indisponível agora.</p>'}</div>`);
}

// ------------------------------------------------------------------ estatísticas da temporada, somadas das lutas
function mmaBoards(events) {
  const by = {}, fast = [];
  Object.values(events).flat().filter((f) => f.state === "post" && f.f.length === 2).forEach((f) => f.f.forEach((x, i) => {
    if (!x.id) return;
    const s = (by[x.id] = by[x.id] || { id: x.id, n: x.n, w: 0, ko: 0, sub: 0, kd: 0, sig: 0, att: 0, tdn: 0, ctl: 0 }), kind = String(f.res || "").split("---")[0];
    if (x.win) {
      s.w++;
      if (kind === "kotko" || kind === "tko") s.ko++;
      if (kind === "submission") s.sub++;
      const [m, sec] = String(f.t || "").split(":").map(Number);
      if (["kotko", "tko", "submission"].includes(kind) && f.p && sec >= 0) fast.push({ id: x.id, n: x.n, sec: (f.p - 1) * 300 + m * 60 + sec, how: `${mmaRes(f.res)} sobre ${f.f[1 - i].n || ""}` });
    }
    if (!x.x) return;
    s.kd += x.x.kd || 0; s.sig += x.x.sig?.[0] || 0; s.att += x.x.sig?.[1] || 0; s.tdn += x.x.td?.[0] || 0; s.ctl += x.x.ctl || 0;
  }));
  const all = Object.values(by), top = (k, name, val = (s) => s[k], say = num, ok = () => true) => ({ k, name, rows: all.filter((s) => val(s) > 0 && ok(s)).sort((a, b) => val(b) - val(a) || a.n.localeCompare(b.n)).slice(0, 15).map((s) => ({ id: s.id, n: s.n, v: say(val(s)) })) });
  return [top("w", "Vitórias"), top("ko", "Nocautes"), top("sub", "Finalizações"), top("kd", "Knockdowns"), top("sig", "Golpes significativos"), top("tdn", "Quedas"),
    top("acc", "Precisão dos golpes", (s) => (s.att ? (s.sig / s.att) * 100 : 0), (v) => `${Math.round(v)}%`, (s) => s.att >= 100), top("ctl", "Tempo de controle", (s) => s.ctl, mmaClock),
    { k: "fast", name: "Vitórias mais rápidas", rows: fast.sort((a, b) => a.sec - b.sec).slice(0, 15).map((x) => ({ id: x.id, n: x.n, sub: x.how, v: mmaClock(x.sec) })) }].filter((b) => b.rows.length);
}
async function renderMmaStats() {
  const here = location.hash, d = await mmaFile("cards");
  if (location.hash !== here) return;
  const boards = mmaBoards(d.events || {}), row = (r, i) => mmaPerson(i + 1, r.id, r.n, esc(r.sub || ""), r.v);
  paint(`<h2 class="sr-only">Estatísticas</h2><div class="mma-cols">${boards.map((b) => `<section class="card gl"><div class="gl-head"><b>${b.name}</b></div>${b.rows.slice(0, 5).map(row).join("")}${b.rows.length > 5 ? `<details class="mma-more"><summary>Mais lutadores</summary>${b.rows.slice(5).map((r, i) => row(r, i + 5)).join("")}</details>` : ""}</section>`).join("") || '<p class="muted">Nenhuma luta nesta temporada ainda.</p>'}</div>`);
}

// ------------------------------------------------------------------ lutadores
async function renderMmaFighters(lg) {
  const here = location.hash;
  await mmaLoadRanks();
  if (location.hash !== here) return;
  const divs = state[lg].conferences.filter((c) => c.teams.length), tile = (t, k) => { const r = mmaRank(t.id, k); return mmaPerson("", t.id, t.name, `${mmaFlag(t.cc)}${esc(t.record || "")}`, r ? `<small>${r}</small>` : ""); };
  const list = (c) => {
    const pos = (t) => mmaPos(mmaRanks[t.id]?.all[c.k]);
    return allTeams(lg).filter((t) => c.teams.includes(t) || pos(t) < 99).sort((a, b) => pos(a) - pos(b) || a.name.localeCompare(b.name)).map((t) => tile(t, c.k));
  };
  mmaView.div ||= divs[0].k;
  const cur = () => divs.find((c) => c.k === mmaView.div) || divs[0];
  paint(`<h2 class="sr-only">Lutadores</h2><div class="cmp-pick"><select id="mma-div" aria-label="Categoria">${divs.map((c) => `<option value="${c.k}" ${c === cur() ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select><input id="mma-find" type="search" placeholder="Procurar lutador" aria-label="Procurar lutador" autocomplete="off"></div>
    <div class="card gl mma-list" id="mma-list">${list(cur()).join("")}</div>`);
  const box = document.getElementById("mma-list"), find = document.getElementById("mma-find"), sel = document.getElementById("mma-div");
  const draw = () => {
    const q = fold(find.value.trim()), xs = q ? allTeams(lg).filter((t) => fold(t.name).includes(q)).slice(0, 40).map((t) => tile(t)) : list(cur());
    box.innerHTML = xs.join("") || '<p class="gl-empty">Nada encontrado.</p>';
  };
  find.oninput = draw;
  sel.onchange = () => { mmaView.div = sel.value; find.value = ""; draw(); };
}

// lutas de um lutador na temporada, da mais nova para a mais antiga: { g, f, me, op }
function mmaFightsOf(lg, cards, id) {
  return leagueGames(lg).filter((g) => cards.events?.[g.id]).flatMap((g) => cards.events[g.id].filter((f) => f.f.some((x) => x.id === id)).map((f) => ({ g, f, me: f.f.find((x) => x.id === id), op: f.f.find((x) => x.id !== id) || {} }))).reverse();
}
// ficha do lutador: um quadro com os números que saem do histórico de lutas; cada um escolhe o que aparece ("ufcFicha" guarda o que foi tirado)
let mmaCardNow = null; // { name, link, rows: [[chave, título, valor em HTML]] } do lutador na tela
const mmaHidden = () => { try { const v = JSON.parse(localStorage.getItem("ufcFicha")); return Array.isArray(v) ? v : []; } catch { return []; } };
const mmaWLD = (xs) => { const n = (r) => xs.filter((e) => e.r === r).length, d = xs.filter((e) => /draw/.test(e.res || "")).length; return `${n("W")}-${n("L")}${d ? `-${d}` : ""}`; };
// hist: as lutas terminadas, da mais nova para a mais antiga; day(e) = "aaaa-mm-dd"
function mmaNumbers(hist, day) {
  const wins = hist.filter((e) => e.r === "W"), ufc = hist.filter((e) => e.ufc), out = {};
  const early = (e) => e.res && !/decision|draw|no-contest|dq/.test(e.res);
  const [r0] = hist.map((e) => e.r), n = hist.findIndex((e) => e.r !== r0), run = n < 0 ? hist.length : n;
  if (r0 === "W" || r0 === "L") out.streak = `${run} ${r0 === "W" ? "vitória" : "derrota"}${run > 1 ? "s" : ""}`;
  out.last5 = hist.slice(0, 5).map((e) => (e.r === "W" ? '<b class="pos">V</b>' : e.r === "L" ? '<b class="neg">D</b>' : `<b>${/draw/.test(e.res || "") ? "E" : "–"}</b>`)).join(" ");
  if (ufc.length) out.ufc = mmaWLD(ufc);
  const known = wins.filter((e) => e.res);
  if (known.length) {
    out.finish = `${Math.round((known.filter(early).length / known.length) * 100)}%`;
    out.first = String(known.filter((e) => early(e) && e.p === 1).length);
  }
  // tempo de luta só no UFC de 2001 para cá, quando os rounds passaram a ter sempre 5 minutos
  const secs = ufc.filter((e) => day(e) >= "2001" && e.p && /^\d+:\d+$/.test(e.t || "")).map((e) => { const [m, s] = e.t.split(":").map(Number); return (e.p - 1) * 300 + m * 60 + s; });
  if (secs.length) out.time = mmaClock(Math.round(secs.reduce((a, b) => a + b, 0) / secs.length));
  const title = ufc.filter((e) => e.title);
  if (title.length) out.title = mmaWLD(title);
  return out;
}
// números da carreira e arte marcial, que a ESPN guarda em outro endereço; { rates: [[chave, título, valor]], style }
const MMA_ARTS = { "Brazilian Jiu-Jitsu": "Jiu-jitsu brasileiro", "Jiu-Jitsu": "Jiu-jitsu", Wrestling: "Wrestling", "Muay Thai": "Muay thai", Boxing: "Boxe", Kickboxing: "Kickboxing", Grappling: "Grappling", Sambo: "Sambo", Judo: "Judô", Karate: "Caratê", Taekwondo: "Taekwondo", Sanda: "Sanda", "Kung Fu": "Kung fu" };
async function mmaCareer(id) {
  const url = `https://sports.core.api.espn.com/v2/sports/mma/athletes/${encodeURIComponent(id)}`;
  const [who, st] = await Promise.all([url, `${url}/statistics`].map((u) => espn(u).catch(() => null)));
  const v = Object.fromEntries((st?.splits?.categories || []).flatMap((c) => c.stats || []).map((x) => [x.name, x.value]));
  const num = (x) => (Number.isFinite(x) ? x.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : ""), pct = (x) => (Number.isFinite(x) ? `${Math.round(x)}%` : "");
  return { style: (who?.styles || []).map((x) => MMA_ARTS[x.text]).filter(Boolean).join(", "),
    rates: [["slpm", "Golpes significativos por minuto", num(v.strikeLPM)], ["sacc", "Precisão dos golpes", pct(v.strikeAccuracy)], ["td", "Quedas a cada 15 min", num(v.takedownAvg)], ["tdacc", "Precisão das quedas", pct(v.takedownAccuracy)], ["subs", "Tentativas de finalização a cada 15 min", num(v.submissionAvg)]] };
}
function openMmaCard(choose = false) {
  const { name, link, rows } = mmaCardNow, off = mmaHidden(), shown = rows.filter(([k]) => !off.includes(k));
  const body = choose
    ? rows.map(([k, label]) => `<label class="sw-row"><span>${label}</span><button type="button" class="sw" role="switch" data-ficha="${k}" aria-label="${label}" aria-checked="${!off.includes(k)}"></button></label>`).join("")
    : shown.length ? `<dl class="mma-ficha">${shown.map(([, label, v]) => `<div><dt>${label}</dt><dd>${v}</dd></div>`).join("")}</dl>` : '<p class="muted">Nenhuma informação escolhida.</p>';
  openSheet(esc(name), body, choose ? '<button type="button" class="btn primary" data-ficha-open>Pronto</button>' : `<button type="button" class="btn" data-ficha-pick>Escolher</button><a class="btn primary" href="${link}" target="_blank" rel="noopener">Tapology</a>`);
}
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-ficha], [data-ficha-open], [data-ficha-pick]");
  if (!b || !mmaCardNow) return;
  const k = b.dataset.ficha;
  if (!k) return openMmaCard("fichaPick" in b.dataset);
  const off = mmaHidden(), hide = !off.includes(k);
  localStorage.setItem("ufcFicha", JSON.stringify(hide ? [...off, k] : off.filter((x) => x !== k)));
  b.setAttribute("aria-checked", !hide);
});

// a página do lutador ou, sem ela confirmada, a busca pelo nome
const mmaTapology = (d, id, name) => `https://www.tapology.com/${d.links?.[id] ? `fightcenter/fighters/${esc(d.links[id])}` : `search?term=${encodeURIComponent(name)}`}`;
async function renderMmaFighter(lg, id) {
  const here = location.hash;
  app.innerHTML = '<p class="muted">Carregando lutador…</p>';
  const [info, cards, , champs, years, tapology, career] = await Promise.all([espn(`${espnWeb(lg)}/athletes/${encodeURIComponent(id)}`).catch(() => null), mmaFile("cards"), mmaLoadRanks(), mmaFile("champions"), mmaFile("past"), mmaFile("tapology"), mmaCareer(id), loadSchedule([lg])]);
  if (location.hash !== here) return;
  const t = teamMap(lg)[id], a = info?.athlete || {}, mine = mmaFightsOf(lg, cards, id), saved = mine[0]?.me || {}, name = a.displayName || t?.name || saved.n;
  if (!name) { app.innerHTML = '<p class="muted">Não consegui carregar este lutador agora.</p>'; return; }
  const stat = Object.fromEntries((a.statsSummary?.statistics || []).map((s) => [s.abbreviation, String(s.displayValue || "").split("-").map(Number)]));
  const [w, l, d = 0] = stat["W-L-D"] || String(t?.record || saved.r || "").split("-").map(Number), [ko = 0, koL = 0] = stat["(T)KO"] || [], [sub = 0, subL = 0] = stat.SUB || [];
  // os dois números da ESPN podem não fechar em lutador antigo: aí não há como separar as decisões
  const split = stat["W-L-D"] && w >= ko + sub && l >= koL + subL;
  const wins = split ? [["Nocaute", ko, koL], ["Finalização", sub, subL], ["Decisão e outros", w - ko - sub, l - koL - subL]] : [];
  const div = MMA_DIV[Object.keys(MMA_DIV).find((k) => MMA_DIV[k][1] === String(a.weightClass?.id))]?.[0] || state[lg].conferences.find((c) => c.teams.some((x) => x.id === id))?.name || "";
  const spots = t ? Object.keys(mmaRanks?.[id]?.all || {}).sort((x, y) => mmaPos(mmaRanks[id].all[x]) - mmaPos(mmaRanks[id].all[y])) : [];
  const where = spots.length > 1 ? spots.map((k) => `${mmaDiv(k)}\u00a0${mmaRank(id, k)}`).join(" · ") : [spots[0] ? mmaDiv(spots[0]) : div, spots[0] && mmaRank(id)].filter(Boolean).join(" · ");
  const cc = /500\/([a-z]+)\.png/.exec(a.flag?.href || "")?.[1] || t?.cc || saved.c, country = natPT(a.citizenship || (a.flag?.alt === "default" ? "" : a.flag?.alt) || "");
  const dob = /^(\d+)\/(\d+)\/(\d{4})$/.exec(a.displayDOB || ""), two = (x) => String(x).padStart(2, "0"); // dia/mês/ano
  const bio = [["Idade", a.age || saved.age ? `${a.age || saved.age} anos${dob ? ` (${two(dob[1])}/${two(dob[2])}/${dob[3]})` : ""}` : ""], ["Altura", fmtHeight(a.displayHeight || saved.h)], ["Peso", fmtWeight(a.displayWeight || saved.w)], ["Envergadura", mmaReach(a.displayReach || saved.reach)],
    ["Base", MMA_BASE[a.stance?.text || saved.st]], ["Equipe", a.association?.name], ["País", country]].filter(([, v]) => v);
  const next = [...mine].reverse().find((x) => x.f.state !== "post" && !x.g.status);
  const reigns = Object.entries(champs).filter(([k]) => MMA_DIV[k]).flatMap(([k, xs]) => xs.map((x, i) => ({ ...x, k, end: xs.slice(i + 1).find((y) => !y.i)?.d })).filter((x) => x.id === id)).sort((x, y) => (x.d < y.d ? 1 : -1));
  // histórico: tudo o que a ESPN tem ou, sem ela, as lutas salvas
  const old = (info?.events || []).map((k) => info.eventsMap[k]).filter((e) => e?.gameResult || e?.status?.result).map((e) => ({ id: e.id, d: e.gameDate, n: e.name, ufc: /~l:3321~/.test(e.uid), op: e.opponent, r: e.gameResult, res: e.status?.result?.name, how: e.status?.result?.displayDescription, p: e.status?.period, t: e.status?.displayClock, title: e.titleFight }));
  const hist = old.length ? old : mine.filter((x) => x.f.state === "post").map(({ g, f, me, op }) => ({ id: g.id, d: g.date, n: g.name, ufc: true, op: { id: op.id, displayName: op.n }, r: me.win ? "W" : op.win ? "L" : "", res: f.res, how: f.how, p: f.p, t: f.t, title: f.title }));
  const days = Object.fromEntries(Object.values(years).flat().map((e) => [e.i, e.d])); // o dia no lugar do evento
  const when = (e) => new Date(days[e.id] || e.d).toLocaleDateString("pt-BR", { timeZone: days[e.id] ? TZ : "America/New_York", day: "2-digit", month: "2-digit", year: "2-digit" });
  const row = (e) => {
    const [r, cls] = e.r === "W" ? ["V", "pos"] : e.r === "L" ? ["D", "neg"] : /draw/.test(e.res || "") ? ["E", ""] : ["–", ""];
    const body = `<b class="mh-r ${cls}">${r}</b>${mmaPicLink(e.op?.id, e.op?.displayName || "")}<span class="top-name"><b>${mmaLink(e.op?.id, esc(e.op?.displayName || ""))}${e.title ? icon("cup") : ""}</b><span class="muted small">${esc([mmaHow(e.res, e.how), /decision|draw/.test(e.res || "") ? "" : e.p ? mmaRound(e) : ""].filter(Boolean).join(" · "))}</span></span>${e.ufc ? `<a class="mh-ev muted small" href="${gameHref(lg, e.id)}">` : '<span class="mh-ev muted small">'}${esc(mmaShort(e.n).slice(0, 22))}<br>${when(e)}${e.ufc ? "</a>" : "</span>"}`;
    return e.ufc ? `<div class="top-row clickable" data-href="${gameHref(lg, e.id)}">${body}</div>` : `<div class="top-row">${body}</div>`;
  };
  const num = mmaNumbers(hist, (e) => String(days[e.id] || e.d)), last = hist[0], link = mmaTapology(tapology, id, name), inBio = Object.fromEntries(bio);
  const versus = (href, op, name, ev, d) => `${mmaLink(op, esc(name || "a definir"))}<small class="muted"><a href="${href}">${esc([ev, d].filter(Boolean).join(" · "))}</a></small>`;
  mmaCardNow = { name, link, rows: [
    ["rank", "Ranking", t ? esc(mmaRankLong(id) || "") : ""], ["rec", "Cartel", Number.isFinite(w) ? `${w}-${l}${d ? `-${d}` : ""}` : ""], ["ufc", "Cartel no UFC", num.ufc], ["title", "Disputas de cinturão", num.title],
    ["streak", "Sequência", num.streak], ["last5", "Últimas 5 lutas", num.last5], ["finish", "Vitórias sem decisão", num.finish], ["first", "Vitórias no 1º round", num.first], ["time", "Tempo médio de luta no UFC", num.time],
<<<<<<< Updated upstream
    ...career.rates,
    ["last", "Última luta", last && (last.ufc ? versus(gameHref(lg, last.id), last.op?.displayName, mmaShort(last.n), when(last)) : esc(`${last.op?.displayName || ""} · ${when(last)}`))],
    ["next", "Próxima luta", next && versus(gameHref(lg, next.g.id), next.op.n, mmaShort(next.g.name), shortDay(dayOf(next.g.date)))],
    ...["Idade", "Altura", "Peso", "Envergadura", "Base", "Equipe", "País"].map((x) => [x.toLowerCase(), x, esc(inBio[x] || "")]), ["arte", "Arte marcial", esc(career.style)],
=======
    ["last", "Última luta", last && (last.ufc ? versus(gameHref(lg, last.id), last.op?.id, last.op?.displayName, mmaShort(last.n), when(last)) : esc(`${last.op?.displayName || ""} · ${when(last)}`))],
    ["next", "Próxima luta", next && versus(gameHref(lg, next.g.id), next.op.id, next.op.n, mmaShort(next.g.name), shortDay(dayOf(next.g.date)))],
    ...["Idade", "Altura", "Peso", "Envergadura", "Base", "Equipe", "País"].map((x) => [x.toLowerCase(), x, esc(inBio[x] || "")]),
>>>>>>> Stashed changes
  ].filter(([, , v]) => v) };
  app.innerHTML = `<div class="team-head mma-head">${mmaPic(id, name, "player-photo")}<div><h1>${esc(name)}</h1>
      <div class="muted">${[a.nickname ? `“${esc(a.nickname)}”` : "", mmaFlag(cc) + esc(where)].filter(Boolean).join(" · ")}</div>
      <div class="line">${[`${w} V`, `${l} D`, d ? `${d} E` : ""].filter((x) => x && !/NaN|undefined/.test(x)).join(" · ")}</div></div>${t ? followHTML(`${lg}:${id}`) : ""}
      <div class="mma-links"><button type="button" class="btn small" data-ficha-open>Ficha</button><a class="btn small" href="${link}" target="_blank" rel="noopener">${tapology.links?.[id] ? "Tapology" : "Buscar no Tapology"}</a></div></div>${t ? panelHTML(`${lg}:${id}`) : ""}
    ${next ? `<h2>${next.f.state === "in" ? "Lutando agora" : "Próxima luta"}</h2><div class="card gl"><a class="gl-head" href="${gameHref(lg, next.g.id)}"><b>${esc(mmaShort(next.g.name))}</b><span>${longDay(dayOf(next.g.date))}</span></a>${mmaFight(next.f)}</div>` : ""}
    <div class="mma-two">${wins.length ? `<section><h2>Como venceu e perdeu</h2><div class="card"><div class="mf-names"><span>${w} vitória${w === 1 ? "" : "s"}</span><span>${l} derrota${l === 1 ? "" : "s"}</span></div>${wins.map(([n, x, y]) => mmaLine(n, x, y, x, y)).join("")}</div></section>` : ""}
    ${bio.length ? `<section><h2>Perfil</h2><div class="card"><dl class="bio">${bio.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div></section>` : ""}</div>
    ${reigns.length ? `<h2>Cinturões</h2><div class="card gl">${reigns.map((x) => `<div class="top-row"><span class="mma-belt">${icon("cup")}</span><span class="top-name"><b>${mmaDiv(x.k)}${x.i ? " (interino)" : ""}</b><span class="muted small">${esc([x.d.slice(0, 4) + (x.i ? "" : ` a ${x.end ? x.end.slice(0, 4) : "hoje"}`), mmaShort(x.e)].filter(Boolean).join(" · "))}</span></span><strong>${x.def ? `${x.def}<small> defesa${x.def > 1 ? "s" : ""}</small>` : ""}</strong></div>`).join("")}</div>` : ""}
    ${hist.length ? `<h2>Lutas</h2><div class="card gl">${hist.map(row).join("")}</div>` : ""}`;
  paintNotices();
}

// ------------------------------------------------------------------ anos anteriores e favoritos
async function renderMmaPast(lg, year) {
  const here = location.hash;
  app.innerHTML = '<p class="muted">Carregando…</p>';
  const d = await mmaFile("past"), y = pastYear(lg, year);
  if (location.hash !== here) return;
  const months = {};
  (d[y] || []).map(mmaEvent).reverse().forEach((g) => (months[g.week] ||= []).push(g));
  app.innerHTML = `<h2 class="sr-only">Eventos de ${y}</h2><div class="gl-all">${Object.entries(months).map(([m, xs]) => `<section class="card gl"><div class="gl-head"><b>${m.replace(/ de \d+$/, "")}</b><span>${SPORT_KIT.mma.solo.count(xs.length)}</span></div><div class="gl-list">${xs.map((g) => mmaRow(lg, g, true)).join("")}</div></section>`).join("") || '<p class="muted">Sem eventos neste ano.</p>'}</div>`;
}
function mmaFavCard(lg, t) {
  // as lutas vêm de outro arquivo: o cartão entra na página e se completa em seguida
  const fill = async () => {
    const [cards] = await Promise.all([mmaFile("cards"), mmaLoadRanks()]), el = app.querySelector(`[data-mma="${t.id}"]`);
    if (!el) return;
    const mine = mmaFightsOf(lg, cards, t.id).filter((x) => !x.g.status), last = mine.find((x) => x.f.state === "post"), next = [...mine].reverse().find((x) => x.f.state !== "post");
    const link = (x, text) => (x ? `<a href="${gameHref(lg, x.g.id)}">${text}</a>` : "—");
    el.innerHTML = `<dt>Ranking</dt><dd>${mmaRankLong(t.id) || esc(state[lg].conferences.find((c) => c.teams.some((x) => x.id === t.id))?.name || "")}</dd>
      ${last ? `<dt>Última luta</dt><dd>${last.me.win ? "Venceu" : last.op.win ? "Perdeu de" : "Lutou com"} ${mmaLink(last.op.id, esc(last.op.n || ""))} · ${link(last, shortDay(dayOf(last.g.date)))}</dd>` : ""}
      <dt>${next?.f.state === "in" ? '<span class="live">Ao vivo</span>' : "Próxima"}</dt><dd>${next ? `x ${mmaLink(next.op.id, esc(next.op.n || "a definir"))} · ` : ""}${link(next, next && esc(fmtDate(next.f.d)))}</dd>`;
  };
  setTimeout(fill, 0);
  return `<div class="card fav-card"><a class="top" href="${mmaHref(t.id)}">${mmaPic(t.id, t.name)}<span><b>${esc(t.name)}</b><span class="muted small">${LG_NAME[lg]} · ${esc(t.record || "")}</span></span></a>
    <div class="fav-alerts">${followHTML(`${lg}:${t.id}`)}</div>${panelHTML(`${lg}:${t.id}`)}<dl data-mma="${esc(t.id)}"><dt>Ranking</dt><dd>…</dd></dl></div>`;
}

SPORT_KIT.mma = {
  past: renderMmaPast,
  solo: {
    row: mmaRow, count: (n) => `${n} evento${n === 1 ? "" : "s"}`, unit: "Mês", mine: (lg, g) => (g.ids || []).some((id) => favs.has(lg, id)),
    fromFile: (s) => s.weeks.flatMap((w) => w.games.map(mmaEvent)), fromBoard: mmaBoard, page: renderMmaEvent, who: renderMmaFighter, home: renderMmaHome, card: mmaFavCard,
    tags: { ko: "Nocaute", sub: "Finalização", dec: "Decisão" }, notices: { soon: "Pouco antes", start: "Início do evento ou da luta", final: "Resultado" },
    // para a busca: eventos de todos os anos e quem já lutou a principal ou foi campeão e não está mais no elenco
    async archive(lg) {
      const [past, champs] = await Promise.all([mmaFile("past"), mmaFile("champions"), loadSchedule([lg])]), now = teamMap(lg), old = {};
      const events = [...Object.values(past).flat().map(mmaEvent), ...leagueGames(lg)].reverse();
      events.flatMap((g) => g.star).concat(Object.values(champs).flat().map((x) => [x.id, x.n])).forEach(([id, name]) => { if (id && name && !now[id]) old[id] ||= { id, name, lg, logo: headshot(lg, id) }; });
      return { athletes: Object.values(old), events: events.map((g) => ({ lg, id: g.id, name: g.name, date: g.date })) };
    },
    search(add) {
      add("Eventos", "#/ufc/jogos", "eventos lutas calendario agenda card proximas schedule events fights resultados results");
      add("Rankings", "#/ufc", "ranking rankings peso por peso pound for pound p4p categorias divisions melhores");
      add("Campeões", "#/ufc/campeoes", "campeoes champions cinturao cinturoes belt titulo title historico history defesas");
      add("Estatísticas", "#/ufc/numeros", "estatisticas stats lideres leaders nocautes knockouts ko finalizacoes submissions quedas takedowns golpes strikes");
      add("Lutadores", "#/ufc/lutadores", "lutadores lutadoras fighters atletas roster elenco");
      Object.entries(MMA_GROUPS).slice(0, 2).forEach(([g, [, ks]]) => ks.forEach((k) => add(mmaDiv(k), "#/ufc", `categoria division weight ranking campeao ${{ hw: "heavyweight pesados", lhw: "light heavyweight", mw: "middleweight medios", ww: "welterweight", lw: "lightweight leves", fw: "featherweight penas", bw: "bantamweight galos", flw: "flyweight moscas", wbw: "womens bantamweight", wflw: "womens flyweight", wsw: "strawweight palha" }[k]}`, { go: () => { mmaView.rank = g; } })));
    },
  },
};
