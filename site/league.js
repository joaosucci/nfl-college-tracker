/* Página da liga: faixa com nome, temporada, favorito e abas, acima de tudo que é da liga (classificação, estatísticas,
   playoffs...). leagueAt() diz de qual liga e aba é o endereço aberto; paintLeagueBar() desenha a faixa. */
"use strict";

let lastLeague = "nfl"; // as páginas que servem para todas (regras) abrem na última liga vista
// { lg, tab, year } do endereço aberto, ou null fora das páginas de liga
function leagueAt() {
  const [a, b, c] = location.hash.replace(/^#\/?/, "").split("/");
  const of = (x) => (LEAGUES[x] ? x : null);
  if (LEAGUES[a]) return { lg: a, tab: { playoffs: "playoffs", simulador: "playoffs", palpites: "playoffs", torcer: "playoffs", bowls: "playoffs", resumo: "resumo", jogos: "jogos", rankings: "ranking", mais: "mais", "como-funciona": "mais" }[b] || (LEAGUES[a].tabs.some(([k]) => k === b) ? b : "tabela") };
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
const pastYear = (lg, y) => Math.min(+y || Infinity, state[lg].season - 1);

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

async function renderLeagueHome(lg) {
  const here = location.hash;
  if (app.dataset.view !== here) app.innerHTML = '<p class="muted">Carregando…</p>';
  const [rep, players] = await Promise.all([loadReport(), loadPlayers(lg).catch(() => []), loadSchedule()]);
  if (location.hash !== here) return;
  const tm = teamMap(lg);
  const card = (title, href, more, body) => (body ? `<section class="card gl"><div class="gl-head"><b>${title}</b></div>${body}<a class="gl-more" href="${href}">${more}</a></section>` : "");
  const row = (n, pic, name, sub, value, href) => `<a class="top-row" href="${href}"><span class="top-n">${n}</span>${pic}<span class="top-name"><b>${esc(name)}</b>${sub ? `<span class="muted small">${esc(sub)}</span>` : ""}</span><strong>${value}</strong></a>`;
  const next = leagueGames(lg).filter((g) => g.state !== "post").map((g) => ({ g })).sort(liveFirst).slice(0, 3);
  const items = (rep[lg]?.items || []).filter((it, i, xs) => xs.findIndex((x) => x.event === it.event) === i).slice(0, 3);
  const boards = Object.fromEntries(kit(lg).boards.flatMap((g) => g.items).map((b) => [b.k, b]));
  const top3 = (k) => players.filter(boardOk(boards[k], lg)).sort((a, b) => b[k] - a[k]).slice(0, 3)
    .map((p, i) => row(i + 1, img(tm[p.t]?.logo), p.n, `${p.p ? `${p.p} · ` : ""}${tm[p.t]?.short || ""}`, kit(lg).val(boards[k], p[k]), playerHref(lg, p.id))).join("");
  const title = Object.entries(state[lg].odds?.teams || {}).filter(([id, o]) => o.title && tm[id]).sort((a, b) => b[1].title - a[1].title).slice(0, 3)
    .map(([id, o], i) => row(i + 1, img(tm[id].logo), tm[id].short, tm[id].record, `${num(o.title)}%`, `#/time/${lg}/${id}`)).join("");
  const rk = state[lg].rankings?.cfp || state[lg].rankings?.ap;
  const ranking = (rk?.teams || []).slice(0, 3).map((t) => row(t.rank, img(t.logo), t.short || t.name, "", esc(t.record || ""), `#/time/${lg}/${t.id}`)).join("");
  paint(`<div class="gl-all home">
    ${card("Próximos jogos", `#/${lg}/jogos`, "Todos os jogos", next.length ? `<div class="gl-list">${next.map((x) => gameRow(lg, x.g, true)).join("")}</div>` : "")}
    ${LEAGUES[lg].cup ? cupHomeCard(lg, card) : ""}
    ${kit(lg).homeCard ? card("Classificação", `#/${lg}`, "Tabela completa", kit(lg).homeCard(lg)) : ""}
    ${card("Destaques", `#/report/${lg}`, "Todas as notícias", items.length ? `<div class="rep-top gl-pad">${items.map((it) => reportItemHTML(lg, it)).join("")}</div>` : "")}
    ${card("Líderes", `#/estatisticas/${lg}`, "Todas as estatísticas", players.some((p) => kit(lg).boards[0].items.some((b) => p[b.k])) ? leadersHTML(kit(lg).leaders, top3) : "")}
    ${rk ? card(rk === state[lg].rankings.cfp ? "Ranking CFP" : "Ranking AP", `#/${lg}/rankings`, "Rankings completos", ranking) : ""}
    ${card("Chance de título", oddsHref(lg), LEAGUES[lg].pages.playoffs ? "Playoffs" : "Classificação", title)}
  </div>`);
}
