/* Jogos: calendário da temporada, aba Jogos (dia a dia, por liga) e a aba Jogos de cada liga (semana a semana).
   data/schedule-<liga>.json (scripts/schedule.py) traz todos os jogos; o placar da rodada, que o live.js mantém em state, entra por cima. */
"use strict";

const ICON = {
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 2.5V7M16 2.5V7"/>',
  star: '<path d="M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.300L12 17.100l-5.6 3.1 1.2-6.300L3 9.600l6.3-.8z"/>',
  football: '<path d="M4 20C2 10 10 2 20 4c2 10-6 18-16 16zM9 15l6-6M10.5 11l2.5 2.5M12.5 9l2.5 2.5"/>',
  basketball: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18M5.6 5.6c3.7 3.7 3.7 9.1 0 12.8M18.4 5.6c-3.7 3.7-3.7 9.1 0 12.8"/>',
  soccer: '<circle cx="12" cy="12" r="9"/><path d="M12 8l3.8 2.800-1.450 4.4h-4.7L8.200 10.800zM12 8V3M15.800 10.800l4.7-1.6M14.350 15.200l3 4M9.650 15.200l-3 4M8.200 10.800L3.500 9.200"/>',
  octagon: '<path d="M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3z"/><path d="M10 7.5h4l2.5 2.5v4L14 16.5h-4L7.5 14v-4z"/>',
  tennis: '<circle cx="12" cy="12" r="9"/><path d="M6 5.300c3.200 3.700 3.200 9.700 0 13.400M18 5.300c-3.200 3.700-3.200 9.700 0 13.400"/>',
  flag: '<path d="M5 21V4M5 4h14v10H5M9.700 4v10M14.300 4v10M5 9h14"/>',
  left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>', down: '<path d="M5 9l7 7 7-7"/>',
  filter: '<path d="M4 7h16M7 12h10M10 17h4"/>',
  all: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  bars: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>', versus: '<path d="M8 4L4 8l4 4M4 8h16M16 12l4 4-4 4M20 16H4"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>',
  map: '<path d="M12 21s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  cup: '<path d="M7 4h10v6a5 5 0 0 1-10 0zM7 6H4c0 3 1 5 3.5 5M17 6h3c0 3-1 5-3.5 5M12 15v5M8 20h8"/>',
  book: '<path d="M5 4h14v16H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12"/>',
  reload: '<path d="M20 11a8 8 0 1 0-2.3 6.300M20 4v7h-7"/>',
};
const icon = (k) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

// ------------------------------------------------------------------ calendário da temporada
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const dayOf = (d) => dayFmt.format(new Date(d)); // "2026-12-25", em Brasília
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dayText = (day, opts) => new Date(`${day}T12:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC", ...opts }).replace(/\./g, "");
const longDay = (day) => dayText(day, { weekday: "short", day: "numeric", month: "long" });
const shortDay = (day) => `${day.slice(8)}/${day.slice(5, 7)}`;

const schedule = { base: {}, loading: {}, next: {} }; // next = jogos da temporada seguinte, enquanto o site ainda mostra a que acabou
// sem dizer quais, o calendário das ligas que já estão no site
const loadSchedule = (lgs = loadedLeagues()) => Promise.all(lgs.map((lg) => (schedule.loading[lg] = schedule.loading[lg] || load(`schedule-${lg}`).then((s) => {
  schedule.base[lg] = (solo(lg)?.fromFile || scheduleGames)(s);
  if (s.next) schedule.next[lg] = scheduleGames({ teams: s.next.teams, weeks: [{ games: s.next.games }] }).map((g) => ({ ...g, day: dayOf(g.date), season: s.next.season }));
}).catch((e) => { console.error(e); delete schedule.loading[lg]; }))));
// jogos do arquivo do calendário no formato do site; copa: e = 1 na ida e 2 na volta, f = placar da ida, pk = pênaltis, w = quem passou sem jogo e a = o que houve
const scheduleGames = (s) => s.weeks.flatMap((w) => w.games.map((g) => {
  const [as, hs] = (g.s || ["0", "0"]).map(Number);
  return {
    ...(g.e || g.pk ? { leg: g.e || null, first: g.f || null, pens: g.pk || null } : {}),
    ...(g.a ? { why: g.a, won: g.w } : {}),
    id: g.i, date: g.d, week: w.n, k: w.k, note: g.n || null, status: g.x || "", state: g.st, broadcast: g.b || null, completed: !!g.c, tbd: !!g.u,
    teams: g.t.map((id, i) => {
      const [abbr, name, logo] = s.teams[id] || [];
      return { id, abbr, name, logo, score: g.s?.[i] ?? "0", ls: g.l?.[i] || [], winner: !!g.c && (i ? hs > as : as > hs), homeAway: i ? "home" : "away" };
    }),
  };
}));
// todos os jogos da liga, em ordem de data, com o placar mais novo de cada um
function leagueGames(lg) {
  const byId = new Map((schedule.base[lg] || []).map((g) => [g.id, g]));
  LEAGUES[lg].games().forEach((g) => {
    const old = byId.get(g.id), turn = old?.teams?.[0] && old.teams[0].id === g.teams?.[1]?.id; // o placar da ESPN traz o mandante primeiro; o calendário, o visitante
    const pair = (k) => (turn && old[k] ? { [k]: [...old[k]].reverse() } : {});
    const names = (t) => { const x = old?.teams?.find((y) => y.id === t.id); return x ? { ...t, name: x.name, abbr: x.abbr, logo: t.logo || x.logo } : t; }; // o calendário já vem com o nome arrumado
    byId.set(g.id, { ...old, ...pair("first"), ...pair("pens"), ...g, teams: g.teams.map(names) });
  });
  const fix = kit(lg).game || ((g) => g);
  return [...byId.values()].map((g) => ({ ...fix(g, lg), day: dayOf(g.date) })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// ------------------------------------------------------------------ linha do jogo
// "Allstate Sugar Bowl Presented by X" sem o patrocinador do fim
const gameNote = (g) => (g.note || "").replace(/ Pres(ented|\.) by .*/i, "");
const rowNote = (lg, g) => (kit(lg).note || String)(gameNote(g));
const isLiveNow = (g) => g.state === "in" && !isStaleLive(g);
const sides = (lg, away, home) => (kit(lg).homeFirst ? [home, away] : [away, home]); // quem aparece primeiro
const teamIdsOf = {};
const teamIds = (lg) => (teamIdsOf[lg] && teamIdsOf[lg].of === state[lg] ? teamIdsOf[lg].ids : (teamIdsOf[lg] = { of: state[lg], ids: new Set(allTeams(lg).map((t) => String(t.id))) }).ids);
const isKnown = (t) => +t.id > 0; // time ainda a definir vem com número negativo
const rowTV = (lg, g) => { const tv = pickTV(lg, g); return `<span class="br-tv">${tv ? `🇧🇷 ${esc(tv)}` : ""}</span>`; };
const ROW_STATUS = { Encerrado: "Fim", "Encerrado (prorrogação)": "Fim (prorr.)", "Encerrado (pênaltis)": "Fim (pên.)" }; // a coluna do horário é estreita
function gameRow(lg, g, withDay = false) {
  if (solo(lg)) return solo(lg).row(lg, g, withDay);
  const away = g.teams.find((t) => t.homeAway === "away") || g.teams[1];
  const home = g.teams.find((t) => t.homeAway === "home") || g.teams[0];
  const open = g.teams.every(isKnown), pages = teamIds(lg);
  const cls = (t) => (g.completed && g.teams.some((x) => x.winner) && !t.winner ? "lose" : "");
  // só o escudo e o nome levam ao time; o resto da linha abre a página do jogo
  const team = (t) => {
    const name = `${img(t.logo)}${favs.has(lg, t.id) ? icon("star") : ""}<span>${esc(isKnown(t) ? shortName(lg, t) : "A definir")}</span>`;
    if (isKnown(t) && !pages.has(String(t.id))) return `<span class="gr-team ${cls(t)}">${name}</span>`; // time sem página: subiu de divisão ou é de fora da liga
    return isKnown(t) ? `<a class="gr-team ${cls(t)}" href="#/time/${lg}/${esc(t.id)}">${name}</a>` : `<span class="gr-team lose">${name}</span>`;
  };
  const time = g.status === "Adiado" ? "adiado" : g.tbd ? "a definir" : new Date(g.date).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const when = g.state === "pre" ? `<b${time === "a definir" ? ' class="tbd"' : ""}>${time}</b>` : isLiveNow(g) ? `<b class="live">Ao vivo</b><span>${esc(g.status)}</span>` : isStaleLive(g) ? "atualizando…" : esc(ROW_STATUS[g.status] || String(g.status || "").replace(/^Final\//, "F/")) + worthTag(g, lg);
  const extra = [gameNote(g) ? `<span class="gr-note">${esc(rowNote(lg, g))}</span>` : "", g.state === "in" ? rowTV(lg, g) : ""].join("");
  const day = withDay ? `<span>${shortDay(dayOf(g.date))}</span>` : "";
  return `<div class="gr${isXmas(g) ? " xmas" : ""}${isLiveNow(g) ? " is-live" : ""}${open ? " clickable" : ""}" ${open ? `data-href="${gameHref(lg, g.id)}"` : ""}>${xmasDeco(g)}${extra ? `<div class="gr-top">${extra}</div>` : ""}
    ${open ? `<a class="gr-when" href="${gameHref(lg, g.id)}">${day}${when}</a>` : `<span class="gr-when">${day}${when}</span>`}
    <div class="gr-teams">${sides(lg, away, home).map(team).join("")}</div>
    ${g.state === "pre" ? rowTV(lg, g) : `<div class="gr-score">${sides(lg, away, home).map((t) => `<span class="${cls(t)}">${esc(t.score)}</span>`).join("")}</div>`}</div>`;
}
const LIVE_FIRST = { in: 0, pre: 1, post: 2 };
const liveFirst = (a, b) => LIVE_FIRST[a.g.state] - LIVE_FIRST[b.g.state] || (a.g.date < b.g.date ? -1 : a.g.date > b.g.date ? 1 : 0);
// "3 jogos", ou como o esporte chama, quando os eventos são todos da mesma liga
const nGames = (xs) => { const n = xs.length, own = n && xs.every((x) => x.lg === xs[0].lg) && solo(xs[0].lg); return own ? own.count(n) : `${n} jogo${n === 1 ? "" : "s"}`; };

// ------------------------------------------------------------------ aba Jogos
// Bolinhas: "Todos" e um esporte por vez; dentro de cada um, só as ligas ligadas no filtro. Tocar de novo na escolhida abre as ligas dela.
const gamesView = { sport: "all", day: null, ballsX: 0 }; // day null = hoje ou o próximo dia com jogo; ballsX = até onde a linha de bolinhas foi arrastada
const sportLeagues = (sport) => sportsInOrder().filter((x) => sport === "all" || x.id === sport).flatMap((x) => leaguesOf(x.id));
const viewLeagues = () => sportLeagues(gamesView.sport).filter((lg) => lgOn(state.gamesFilter, lg));
function gamesByDay(lgs) {
  const days = new Map();
  lgs.forEach((lg) => leagueGames(lg).forEach((g) => { if (!days.has(g.day)) days.set(g.day, []); days.get(g.day).push({ lg, g }); }));
  return days;
}
// jogo que passou da meia-noite continua no dia dele até acabar
function currentDay(days, today) {
  const keys = [...days.keys()].sort();
  return keys.find((k) => days.get(k).some((x) => isLiveNow(x.g))) || keys.find((k) => k >= today) || keys[keys.length - 1] || today;
}

function renderGames() {
  loadSchedule().then(() => { if (!gamesView.loaded) { gamesView.loaded = true; if (/^#\/jogos$|^#?\/?$/.test(location.hash)) redrawGames(); } });
  const on = viewLeagues(), days = gamesByDay(on), today = dayOf(Date.now());
  const day = gamesView.day || currentDay(days, today);
  const keys = [...days.keys(), today, day].sort();
  const strip = [];
  for (let d = keys[0]; d <= keys[keys.length - 1]; d = addDays(d, 1)) strip.push(d);
  const list = [...(days.get(day) || [])].sort(liveFirst);
  const isMine = (x) => solo(x.lg) ? solo(x.lg).mine(x.lg, x.g) : x.g.teams.some((t) => favs.has(x.lg, t.id));
  const mine = list.filter(isMine), rest = list.filter((x) => !isMine(x));
  const block = (head, xs) => `<section class="card gl">${head}<div class="gl-list">${xs.map((x) => gameRow(x.lg, x.g)).join("")}</div></section>`;
  const blocks = on.map((lg) => [lg, rest.filter((x) => x.lg === lg)]).filter(([, xs]) => xs.length);
  const nextDay = [...days.keys()].sort().find((d) => d > day);
  const live = (xs) => { const n = xs.filter((x) => isLiveNow(x.g)).length; return n ? `<span class="live">${n} ao vivo</span>` : nGames(xs); };
  const ball = (id, name, ic) => {
    const cur = gamesView.sport === id;
    return `<button type="button" data-sport="${id}" aria-pressed="${cur}" ${cur ? `aria-haspopup="true" aria-expanded="${!!document.getElementById("lg-pop")}"` : ""}><span class="lg-ball">${icon(ic)}${cur ? `<i class="ball-more">${icon("down")}</i>` : ""}</span><span>${name}</span></button>`;
  };
  const empty = !on.length ? '<p>Nenhuma liga ligada.</p><button type="button" class="btn primary" data-games-filter>Escolher ligas</button>'
    : `<p>Nenhum jogo neste dia.</p>${nextDay ? `<button type="button" class="btn primary" data-day="${nextDay}">Ir para ${longDay(nextDay)}</button>` : ""}`;
  keepBalls();
  const fresh = paint(`<h1 class="sr-only">Jogos</h1>
    <div class="balls" role="group" aria-label="Esportes">${ball("all", "Todos", "all")}${sportsInOrder().map((x) => ball(x.id, x.name, x.icon)).join("")}</div>
    <div class="when"><button type="button" class="when-day" data-games-cal aria-label="Escolher o dia: ${longDay(day)}">${icon("cal")}<span>${longDay(day)}</span></button>
      <button type="button" class="btn" data-day="${today}" ${day === today ? "hidden" : ""}>Hoje</button><button type="button" class="btn" data-games-filter>${icon("filter")}Ligas</button></div>
    <div class="daybar"><button type="button" data-slide="-1" aria-label="Dias anteriores">${icon("left")}</button>
      <div class="days">${strip.map((d) => `<button type="button" data-day="${d}" aria-pressed="${d === day}" aria-label="${longDay(d)}" class="${days.has(d) ? "" : "off"}${d === today ? " now" : ""}"><span>${d === today ? "hoje" : dayText(d, { weekday: "short" })}</span><b>${shortDay(d)}</b></button>`).join("")}</div>
      <button type="button" data-slide="1" aria-label="Próximos dias">${icon("right")}</button></div>
    ${day === today ? picksHTML(rest) : ""}
    <div class="gl-all">${mine.length ? block(`<a class="gl-head mine" href="#/favoritos">${icon("star")}<b>${mine.some((x) => solo(x.lg)) ? "Meus favoritos" : "Meus times"}</b><span>${live(mine)}</span>${icon("right")}</a>`, mine) : ""}${blocks.map(([lg, xs]) =>
      block(`<a class="gl-head" href="#/${lg}/resumo"><img src="${esc(LEAGUES[lg].logo)}" alt=""><b>${esc(LG_NAME[lg])}</b><span>${live(xs)}</span>${icon("right")}</a>`, xs)).join("")}</div>
    ${list.length ? "" : `<div class="gl-empty">${empty}</div>`}`);
  if (fresh) app.querySelector(".balls").scrollLeft = gamesView.ballsX;
  // chegou o calendário de outra liga, com dias antes do primeiro: a data escolhida volta para o meio
  if (fresh || keys[0] !== gamesView.from) centerDay();
  gamesView.from = keys[0];
}
// redesenha por escolha de quem usa (dia, liga); a linha de datas só se mexe se o dia estiver fora da vista
function redrawGames(keepStrip = false) {
  const x = app.querySelector(".days")?.scrollLeft;
  delete app.dataset.view;
  renderGames();
  if (keepStrip && x != null) app.querySelector(".days").scrollLeft = x;
}
function keepBalls() { gamesView.ballsX = app.querySelector(".balls")?.scrollLeft ?? gamesView.ballsX; }
function centerDay() {
  const box = app.querySelector(".days"), b = box?.querySelector('[aria-pressed="true"]');
  if (b) box.scrollLeft = b.offsetLeft - (box.clientWidth - b.offsetWidth) / 2;
}

// ------------------------------------------------------------------ janelinha com as ligas do esporte, embaixo da bolinha
function closeLeaguePop() {
  const pop = document.getElementById("lg-pop");
  if (!pop) return;
  pop.remove();
  app.querySelector(".balls [aria-expanded]")?.setAttribute("aria-expanded", "false");
}
function openLeaguePop(ball) {
  const pop = Object.assign(document.createElement("nav"), { id: "lg-pop", className: "lg-pop" });
  pop.setAttribute("aria-label", "Ligas");
  pop.innerHTML = sportLeagues(gamesView.sport).map((lg) => `<a href="#/${lg}/resumo"><img src="${esc(LEAGUES[lg].logo)}" alt=""><span>${esc(LG_NAME[lg])}</span>${icon("right")}</a>`).join("");
  document.body.append(pop);
  // centrada na bolinha, sem sair da tela nem passar por baixo da barra do celular
  const at = ball.getBoundingClientRect(), x = at.left + at.width / 2, width = document.documentElement.clientWidth;
  const left = Math.max(12, Math.min(x - pop.offsetWidth / 2, width - pop.offsetWidth - 12));
  const bar = document.querySelector(".bottom-bar")?.offsetHeight || 0;
  pop.style.cssText = `left:${left + window.scrollX}px;top:${at.bottom + 6 + window.scrollY}px;max-height:${Math.max(160, window.innerHeight - at.bottom - bar - 18)}px;transform-origin:${x - left}px 0`;
  ball.setAttribute("aria-expanded", "true");
  pop.querySelector("a").focus({ preventScroll: true });
}
// pointerdown: no iPhone, o toque numa parte da página que não é botão não gera click
document.addEventListener("pointerdown", (e) => { if (!e.target.closest?.('#lg-pop, .balls [aria-pressed="true"]')) closeLeaguePop(); });
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !document.getElementById("lg-pop")) return;
  closeLeaguePop();
  app.querySelector('.balls [aria-pressed="true"]')?.focus();
});
window.addEventListener("hashchange", closeLeaguePop);
window.addEventListener("resize", closeLeaguePop);

// ------------------------------------------------------------------ janelas: calendário e filtro de ligas
function openSheet(title, body, foot) {
  const old = document.getElementById("sheet");
  const d = old || document.body.appendChild(Object.assign(document.createElement("dialog"), { id: "sheet", className: "sheet" }));
  d.setAttribute("aria-label", title);
  d.innerHTML = `<div class="modal-head"><h3>${title}</h3><button type="button" class="x" data-sheet-close aria-label="Fechar">×</button></div><div class="sheet-body">${body}</div><div class="sheet-foot">${foot}</div>`;
  if (!d.open) d.showModal();
  if (!old) {
    d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("[data-sheet-close]")) d.close(); });
    window.addEventListener("hashchange", () => d.close());
  }
}
function openCalendar(month) {
  const days = gamesByDay(viewLeagues()), today = dayOf(Date.now());
  const all = [...days.keys(), today].sort(), day = gamesView.day || currentDay(days, today);
  month = month || day.slice(0, 7);
  const first = new Date(`${month}-01T12:00Z`), count = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  const arrow = (n, ic, label) => {
    const to = new Date(first);
    to.setUTCMonth(to.getUTCMonth() + n);
    const m = to.toISOString().slice(0, 7);
    return `<button type="button" class="btn icon" data-month="${m}" aria-label="${label}" ${m < all[0].slice(0, 7) || m > all[all.length - 1].slice(0, 7) ? "disabled" : ""}>${icon(ic)}</button>`;
  };
  const cells = Array.from({ length: count }, (_, i) => {
    const d = `${month}-${String(i + 1).padStart(2, "0")}`;
    return `<button type="button" data-day="${d}" ${i ? "" : `style="grid-column:${first.getUTCDay() + 1}"`} aria-pressed="${d === day}" aria-label="${longDay(d)}" class="${days.has(d) ? "" : "off"}${d === today ? " now" : ""}">${i + 1}</button>`;
  });
  openSheet("Escolher o dia", `<div class="month-head">${arrow(-1, "left", "Mês anterior")}<b>${dayText(`${month}-01`, { month: "long", year: "numeric" })}</b>${arrow(1, "right", "Próximo mês")}</div>
    <div class="month">${["dom", "seg", "ter", "qua", "qui", "sex", "sáb"].map((x) => `<small>${x}</small>`).join("")}${cells.join("")}</div>`, `<button type="button" class="btn primary" data-day="${today}">Ir para hoje</button>`);
}
function openGamesFilter() {
  openSheet("Ligas na aba Jogos", sportsInOrder().map((x) => `<h3>${x.name}</h3>${leaguesOf(x.id).map((lg) => [lg, LEAGUES[lg]]).map(([lg, l]) => `<label class="sw-row"><span class="sheet-lg"><img src="${esc(l.logo)}" alt="">${esc(l.name)}</span><button type="button" class="sw" role="switch" data-lg-on="${lg}" aria-label="${esc(l.name)}" aria-checked="${lgOn(state.gamesFilter, lg)}"></button></label>`).join("")}`).join(""), '<button type="button" class="btn" data-sports-edit>Ordem dos esportes</button><button type="button" class="btn primary" data-sheet-close>Pronto</button>');
}

document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-sport], [data-day], [data-slide], [data-month], [data-games-cal], [data-games-filter], [data-lg-on], [data-week]");
  if (!b || b.disabled) return;
  const { sport, day, slide, month, lgOn: lg, week } = b.dataset;
  if (sport) {
    const open = !!document.getElementById("lg-pop");
    closeLeaguePop();
    if (sport !== gamesView.sport) { gamesView.sport = sport; redrawGames(); }
    else if (!open) { keepBalls(); openLeaguePop(b); }
  }
  else if (day) {
    const seen = !!b.closest(".days");
    gamesView.day = day;
    document.getElementById("sheet")?.close();
    redrawGames(seen);
  } else if (slide) {
    const box = app.querySelector(".days");
    box.scrollBy({ left: slide * box.clientWidth * 0.85, behavior: "smooth" });
  } else if (month) openCalendar(month);
  else if (lg) {
    const on = !lgOn(state.gamesFilter, lg);
    state.gamesFilter[lg] = on;
    localStorage.setItem("gamesFilter", JSON.stringify(state.gamesFilter));
    b.setAttribute("aria-checked", on);
    if (on) bringLeagues();
    redrawGames();
  } else if (week) pickWeek(week);
  else if ("gamesCal" in b.dataset) openCalendar();
  else openGamesFilter();
});

// ------------------------------------------------------------------ aba Jogos da liga: uma semana por vez
const weekView = {}; // semana escolhida em cada liga; sem escolha = a atual
function pickWeek(name) {
  weekView[leagueAt().lg] = name;
  delete app.dataset.view;
  renderLeagueGames(leagueAt().lg);
}
async function renderLeagueGames(lg) {
  if (!schedule.base[lg]) {
    app.innerHTML = '<p class="muted">Carregando…</p>';
    const here = location.hash;
    await loadSchedule([lg]);
    if (location.hash !== here) return;
    delete app.dataset.view;
  }
  const weeks = new Map();
  leagueGames(lg).forEach((g) => { if (!g.week) return; if (!weeks.has(g.week)) weeks.set(g.week, []); weeks.get(g.week).push(g); });
  if (!weeks.size) { app.innerHTML = '<p class="muted">Não consegui carregar os jogos agora.</p>'; return; }
  const names = [...weeks.keys()];
  const now = names.find((n) => weeks.get(n).some((g) => g.state !== "post")) || names[names.length - 1];
  const cur = weeks.has(weekView[lg]) ? weekView[lg] : now, at = names.indexOf(cur);
  const days = new Map(), today = dayOf(Date.now());
  weeks.get(cur).forEach((g) => { if (!days.has(g.day)) days.set(g.day, []); days.get(g.day).push({ g }); });
  const unit = solo(lg)?.unit ? solo(lg).unit : LEAGUES[lg].cup ? "Fase" : kit(lg).soccer ? "Rodada" : "Semana";
  const arrow = (i, ic, label) => `<button type="button" data-week="${esc(names[i] || "")}" aria-label="${label}" ${names[i] ? "" : "disabled"}>${icon(ic)}</button>`;
  const fresh = paint(`<div class="daybar">${arrow(at - 1, "left", `${unit} anterior`)}<select id="week-sel" aria-label="${unit}">${names.map((n) => `<option ${n === cur ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>${arrow(at + 1, "right", `Próxima ${unit.toLowerCase()}`)}</div>
    <div class="gl-all">${[...days].map(([d, xs]) => `<section class="card gl"><div class="gl-head"><b>${longDay(d)}</b><span>${d === today ? "hoje" : ""}</span></div><div class="gl-list">${xs.sort(liveFirst).map((x) => gameRow(lg, x.g)).join("")}</div></section>`).join("")}</div>`);
  if (!fresh) return;
  document.getElementById("week-sel").addEventListener("change", (e) => pickWeek(e.target.value));
  // semana comprida (bowls): abre no próximo dia com jogo, não no primeiro
  const at0 = [...days.keys()].findIndex((d) => days.get(d).some((x) => x.g.state !== "post"));
  if (!weekView[lg] && at0 > 0) {
    const bar = document.querySelector(".masthead"), top = getComputedStyle(bar).position === "sticky" ? bar.offsetHeight : 0;
    window.scrollTo({ top: app.querySelectorAll(".gl")[at0].getBoundingClientRect().top + window.scrollY - top - 12 });
  }
}
