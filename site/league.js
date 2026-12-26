/* Página da liga: faixa com nome, temporada, favorito e abas, acima de tudo que é da liga (classificação, estatísticas,
   playoffs...). leagueAt() diz de qual liga e aba é o endereço aberto; paintLeagueBar() desenha a faixa. */
"use strict";

let lastLeague = "nfl"; // as páginas que servem para todas (regras) abrem na última liga vista
// { lg, tab, year } do endereço aberto, ou null fora das páginas de liga
function leagueAt() {
  const [a, b, c] = location.hash.replace(/^#\/?/, "").split("/");
  const of = (x) => (LEAGUES[x] ? x : null);
  if (LEAGUES[a]) return { lg: a, tab: { playoffs: "playoffs", simulador: "playoffs", palpites: "playoffs", torcer: "playoffs", bowls: "playoffs", resumo: "resumo", jogos: "jogos", rankings: "ranking", mais: "mais", "como-funciona": "mais" }[b] || [b, "tabela", "playoffs"].find((k) => LEAGUES[a].tabs.some(([x]) => x === k)) };
  if (a === "estatisticas") return { lg: of(b) || state.statsLg, tab: c === "power" ? "mais" : "stats" };
  if (a === "transferencias") return { lg: of(b) || "nfl", tab: "transf" };
  if (a === "draft") return { lg: of(b) || "nfl", tab: "transf" };
  if (a === "temporadas") return { lg: of(b) || "nfl", tab: null, year: pastYear(of(b) || "nfl", c) };
  if (a === "comparar" || a === "recordes" || a === "mapa") return { lg: of(b) || "nfl", tab: "mais" };
  if (a === "tecnicos") return { lg: of(b) || state.coachLg, tab: "mais" };
  if (a === "regras") return { lg: lastLeague, tab: "mais" };
  return null;
}
const oddsHref = (lg) => `#/${lg}${LEAGUES[lg].pages.playoffs ? "/playoffs" : ""}`;
const pastYear = (lg, y) => Math.min(+y || Infinity, state[lg]?.season - 1); // liga ainda chegando: sem ano

let beforeLeague = "#/jogos"; // para onde a seta de voltar leva: a última página fora da liga
function paintLeagueBar() {
  const bar = document.getElementById("league"), at = leagueAt();
  document.body.classList.toggle("in-league", !!at);
  bar.hidden = !at;
  if (!at) { beforeLeague = location.hash || "#/jogos"; bar.innerHTML = ""; return; }
  const { lg, tab, year } = at, now = +state[lg].season;
  lastLeague = lg;
  const years = Array.from({ length: now - (LEAGUES[lg].first || now) + 1 }, (_, i) => now - i);
  bar.innerHTML = `<div class="lgbar-in">
      <a class="lgbar-btn" href="${esc(beforeLeague)}" aria-label="Voltar">${icon("left")}</a>
      <a class="lgbar-logo" href="#/${lg}/resumo" aria-label="${esc(LG_NAME[lg])}"><img src="${esc(LEAGUES[lg].logo)}" alt=""></a>
      <div class="lgbar-name"><h1>${esc(LG_NAME[lg])}</h1><select id="league-season" aria-label="Temporada">${years.map((y) => `<option value="${y}" ${y === (year || now) ? "selected" : ""}>${seasonName(lg, y)}</option>`).join("")}</select></div>
      <button type="button" class="lgbar-btn lgbar-reload" data-reload aria-label="Atualizar">${icon("reload")}</button>${followHTML(lg)}
    </div>
    ${year ? "" : `<nav class="lgbar-tabs" aria-label="${esc(LG_NAME[lg])}">${LEAGUES[lg].tabs.map(([k, name, href]) => `<a href="${href}" ${k === tab ? 'aria-current="page"' : ""}>${name}</a>`).join("")}</nav>`}`;
  document.getElementById("league-panel").innerHTML = panelHTML(lg);
  document.getElementById("league-season").addEventListener("change", (e) => {
    location.hash = +e.target.value === now ? `#/${lg}/resumo` : `#/temporadas/${lg}/${e.target.value}`;
  });
  const tabs = bar.querySelector(".lgbar-tabs"), on = tabs?.querySelector("[aria-current]");
  if (on) tabs.scrollLeft = on.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - on.offsetWidth) / 2;
  paintNotices();
}
document.addEventListener("click", (e) => { if (e.target.closest?.("[data-reload]")) document.getElementById("refresh").click(); });

// duas ou três páginas dentro da mesma aba
const subTabs = (on, list) => `<div class="seg fill">${list.map(([k, name, href]) => `<a class="${k === on ? "on" : ""}" href="${href}">${name}</a>`).join("")}</div>`;
// a NFL ficou com o endereço curto, de quando era a única: "#/draft" e "#/draft/nba"
const txHref = (page, lg) => `#/${page}${lg === "nfl" ? "" : `/${lg}`}`;
const txTabs = (on, lg = "nfl") => subTabs(on, [["transferencias", "Transferências", txHref("transferencias", lg)], ["draft", "Draft", txHref("draft", lg)]]);
const cfbPostTabs = (on) => subTabs(on, [["playoffs", "Playoff", "#/cfb/playoffs"], ["bowls", "Bowls", "#/cfb/bowls"]]);

function renderLeagueMore(lg) {
  app.innerHTML = `<h2 class="sr-only">Mais</h2><div class="tiles">${LEAGUES[lg].more.map(([ic, name, href]) => `<a href="${href}">${icon(ic)}<span>${name}</span></a>`).join("")}</div>`;
}

// líderes da temporada: um quadro só, com a troca entre as quatro estatísticas
let leaderTab = "";
const leadersHTML = (list, top3) => { if (!list.some(([k]) => k === leaderTab)) leaderTab = list[0][0]; return `<div class="seg fill lead-tabs">${list.map(([k, name]) => `<button type="button" data-lead="${k}" class="${k === leaderTab ? "on" : ""}">${name}</button>`).join("")}</div>${list.map(([k]) => `<div data-lead-of="${k}" ${k === leaderTab ? "" : "hidden"}>${top3(k)}</div>`).join("")}`; };
app.addEventListener("click", (e) => {
  const b = e.target.closest("[data-lead]");
  if (!b) return;
  leaderTab = b.dataset.lead;
  app.querySelectorAll("[data-lead]").forEach((x) => x.classList.toggle("on", x === b));
  app.querySelectorAll("[data-lead-of]").forEach((x) => { x.hidden = x.dataset.leadOf !== leaderTab; });
});

// ------------------------------------------------------------------ próximos jogos: a lista curta no alto da página da liga, que abre inteira ali mesmo
let nextOpen = ""; // liga com a lista aberta; route() fecha ao entrar de novo na liga, e o voltar mantém
// xs = o que ainda vem; row(x) = a linha; full(xs) = a lista inteira, se for diferente; all = texto do botão; tab = aba com o calendário completo; first = o que aparece com a lista fechada
function nextCard(lg, title, xs, { row, full, all, tab, side = "", first = xs.slice(0, 5) }) {
  const open = nextOpen === lg && xs.length > first.length;
  const foot = xs.length > first.length ? `<button type="button" class="gl-more" data-next-more="${lg}" aria-expanded="${open}">${open ? "Mostrar menos" : all}</button>` : `<a class="gl-more" href="#/${lg}/jogos">${tab}</a>`;
  return `<section class="card gl nx${open ? " open" : ""}"><div class="gl-head"><b>${title}</b>${side ? `<span>${side}</span>` : ""}</div>${!xs.length ? '<p class="gl-empty">Nenhum jogo marcado</p>' : open && full ? full(xs) : `<div class="gl-list">${(open ? xs : first).map(row).join("")}</div>`}${foot}</section>`;
}
function nextGames(lg) {
  const now = leagueGames(lg).filter((g) => g.state !== "post"), xs = (now.length ? now : (schedule.next[lg] || []).filter((g) => new Date(g.date) > Date.now())).map((g) => ({ g })).sort(liveFirst);
  // fechada: no máximo 3 ao vivo, para os próximos sempre aparecerem
  const live = xs.filter((x) => x.g.state === "in"), pre = xs.filter((x) => x.g.state === "pre"), few = live.slice(0, Math.max(3, 5 - pre.length));
  const byDay = (ys) => {
    const days = new Map(), today = dayOf(Date.now());
    ys.forEach((x) => { if (!days.has(x.g.day)) days.set(x.g.day, []); days.get(x.g.day).push(x); });
    return [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, zs]) => `<div class="nx-day" style="--n:${zs.length}"><h3>${d === today ? "Hoje" : longDay(d)}</h3><div class="gl-list">${zs.map((x) => gameRow(lg, x.g)).join("")}</div></div>`).join("");
  };
  return nextCard(lg, "Próximos jogos", xs, { row: (x) => gameRow(lg, x.g, true), full: byDay, all: `Ver todos os ${xs.length} jogos`, tab: "Todos os jogos", first: [...few, ...pre.slice(0, 5 - few.length)], side: now.length || !xs.length ? "" : `temporada ${seasonName(lg, xs[0].g.season)}` });
}
app.addEventListener("click", (e) => {
  const b = e.target.closest("[data-next-more]");
  if (!b) return;
  const lg = b.dataset.nextMore, close = nextOpen === lg;
  nextOpen = close ? "" : lg;
  const top = b.closest(".nx").getBoundingClientRect().top;
  Promise.resolve((solo(lg)?.home || renderLeagueHome)(lg)).then(() => {
    if (close && top < 0) window.scrollBy(0, app.querySelector(".nx").getBoundingClientRect().top - document.querySelector(".masthead").offsetHeight - 12);
  });
});

// quadros do resumo: [chave, nome, fora do padrão]; cada pessoa escolhe quais e em que ordem (barra.js)
function homeParts(lg) {
  if (solo(lg)) return solo(lg).parts;
  const { cup, tabs } = LEAGUES[lg], { soccer } = kit(lg), has = (k) => tabs.some(([x]) => x === k);
  return [["next", "Próximos jogos"], cup && ["cup", "Fase atual"], !cup?.groups && !has("ranking") && ["table", "Classificação", !soccer], ["news", "Destaques"], ["leaders", "Líderes"],
    has("ranking") && ["rank", "Ranking"], !soccer && ["title", "Chance de título"], ["mine", "Meus times", true], ["results", "Últimos resultados", true], ["headlines", "Mais notícias", true]].filter(Boolean);
}
function homePage(lg, html, cls = "") {
  paint(`<div class="gl-all home ${cls}">${homeChoice.of(lg).filter((x) => x.on).map((x) => html[x.k] || "").join("")}</div>
    <button type="button" class="btn home-edit" data-home-edit="${lg}">${icon("filter")}Personalizar resumo</button>`);
}

async function renderLeagueHome(lg) {
  const here = location.hash;
  if (app.dataset.view !== here) app.innerHTML = '<p class="muted">Carregando…</p>';
  const [rep, players] = await Promise.all([loadReport(), loadPlayers(lg).catch(() => []), loadSchedule()]);
  if (location.hash !== here) return;
  const tm = teamMap(lg);
  const card = (title, href, more, body) => (body ? `<section class="card gl"><div class="gl-head"><b>${title}</b></div>${body}<a class="gl-more" href="${href}">${more}</a></section>` : "");
  const row = (n, pic, name, sub, value, href) => `<a class="top-row" href="${href}"><span class="top-n">${n}</span>${pic}<span class="top-name"><b>${esc(name)}</b>${sub ? `<span class="muted small">${esc(sub)}</span>` : ""}</span><strong>${value}</strong></a>`;
  const items = (rep[lg]?.items || []).filter((it, i, xs) => xs.findIndex((x) => x.event === it.event) === i).slice(0, 3);
  const boards = Object.fromEntries(kit(lg).boards.flatMap((g) => g.items).map((b) => [b.k, b]));
  const top3 = (k) => players.filter(boardOk(boards[k], lg)).sort((a, b) => b[k] - a[k]).slice(0, 3)
    .map((p, i) => row(i + 1, img(tm[p.t]?.logo), p.n, `${p.p ? `${p.p} · ` : ""}${tm[p.t]?.short || ""}`, kit(lg).val(boards[k], p[k]), playerHref(lg, p.id))).join("");
  const title = Object.entries(state[lg].odds?.teams || {}).filter(([id, o]) => o.title && tm[id]).sort((a, b) => b[1].title - a[1].title).slice(0, 3)
    .map(([id, o], i) => row(i + 1, img(tm[id].logo), tm[id].short, tm[id].record, `${num(o.title)}%`, `#/time/${lg}/${id}`)).join("");
  const rk = state[lg].rankings?.cfp || state[lg].rankings?.ap;
  const ranking = (rk?.teams || []).slice(0, 3).map((t) => row(t.rank, img(t.logo), t.short || t.name, "", esc(t.record || ""), `#/time/${lg}/${t.id}`)).join("");
  // divisões: o líder de cada uma; só conferências: os cinco primeiros
  const tableTop = (row) => (state[lg].conferences || []).map((c) => {
    const line = (t, n, sub) => row(n, img(t.logo), t.short || t.name, sub, esc(t.record || ""), `#/time/${lg}/${t.id}`);
    return c.divisions ? c.divisions.map((d) => line(d.teams[0], 1, d.name)).join("") : `<h3 class="ct-group">${esc(c.name)}</h3>${c.teams.slice(0, 5).map((t, i) => line(t, i + 1, "")).join("")}`;
  }).join("");
  const list = (xs) => (xs.length ? `<div class="gl-list">${xs.map((g) => gameRow(lg, g, true)).join("")}</div>` : "");
  const games = leagueGames(lg), results = list(games.filter((g) => g.completed).slice(-5).reverse());
  // de cada time favorito, o jogo de agora, o próximo ou o último
  const mine = list([...new Set(favs.of(lg).map((id) => { const own = games.filter((g) => g.teams.some((t) => t.id === id)); return own.find((g) => g.state !== "post") || own.at(-1); }).filter(Boolean))]);
  const headlines = (rep[lg]?.news || []).slice(0, 5).map(newsLink).join("") && `<ul class="news gl-pad">${rep[lg].news.slice(0, 5).map(newsLink).join("")}</ul>`;
  homePage(lg, {
    next: nextGames(lg),
    cup: LEAGUES[lg].cup ? cupHomeCard(lg, card) : "",
    table: card("Classificação", `#/${lg}`, "Tabela completa", kit(lg).homeCard ? kit(lg).homeCard(lg) : tableTop(row)),
    news: card("Destaques", `#/report/${lg}`, "Todas as notícias", items.length ? `<div class="rep-top gl-pad">${items.map((it) => reportItemHTML(lg, it)).join("")}</div>` : ""),
    leaders: card("Líderes", `#/estatisticas/${lg}`, "Todas as estatísticas", players.some((p) => kit(lg).boards[0].items.some((b) => p[b.k])) ? leadersHTML(kit(lg).leaders, top3) : ""),
    rank: rk ? card(rk === state[lg].rankings.cfp ? "Ranking CFP" : "Ranking AP", `#/${lg}/rankings`, "Rankings completos", ranking) : "",
    title: card("Chance de título", oddsHref(lg), LEAGUES[lg].pages.playoffs ? "Playoffs" : "Classificação", title),
    mine: card("Meus times", "#/favoritos", "Favoritos", mine),
    results: card("Últimos resultados", `#/${lg}/jogos`, "Todos os jogos", results),
    headlines: card("Mais notícias", `#/report/${lg}`, "Todas as notícias", headlines),
  });
}
