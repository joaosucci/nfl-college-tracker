/* Página da liga: faixa com nome, temporada, favorito e abas, acima de tudo que é da liga (classificação, estatísticas,
   playoffs...). leagueAt() diz de qual liga e aba é o endereço aberto; paintLeagueBar() desenha a faixa. */
"use strict";

// Abas de cada liga: [chave, nome, endereço]. Liga nova: uma entrada aqui, com as abas que ela tiver.
const LEAGUE_TABS = {
  nfl: [["resumo", "Resumo", "#/nfl/resumo"], ["jogos", "Jogos", "#/nfl/jogos"], ["tabela", "Classificação", "#/nfl"], ["playoffs", "Playoffs", "#/nfl/playoffs"],
    ["stats", "Estatísticas", "#/estatisticas/nfl"], ["transf", "Transferências", "#/transferencias"], ["mais", "Mais", "#/nfl/mais"]],
  cfb: [["resumo", "Resumo", "#/cfb/resumo"], ["jogos", "Jogos", "#/cfb/jogos"], ["ranking", "Rankings", "#/cfb/rankings"], ["tabela", "Classificação", "#/cfb"], ["playoffs", "Playoffs", "#/cfb/playoffs"],
    ["stats", "Estatísticas", "#/estatisticas/cfb"], ["transf", "Transferências", "#/transferencias/cfb"], ["mais", "Mais", "#/cfb/mais"]],
};
// O que fica dentro de "Mais": [ícone, nome, endereço]
const LEAGUE_MORE = {
  nfl: [["bars", "Power ranking", "#/estatisticas/nfl/power"], ["versus", "Comparar", "#/comparar/nfl/j"], ["person", "Técnicos", "#/tecnicos/nfl"], ["cup", "Recordes", "#/recordes/nfl"], ["map", "Mapa", "#/mapa/nfl"], ["book", "Regras", "#/regras"]],
  cfb: [["bars", "Power ranking", "#/estatisticas/cfb/power"], ["versus", "Comparar", "#/comparar/cfb/j"], ["person", "Técnicos", "#/tecnicos/cfb"], ["map", "Mapa", "#/mapa/cfb"], ["book", "Como funciona o college", "#/cfb/como-funciona"], ["book", "Regras", "#/regras"]],
};
const FIRST_SEASON = { nfl: 2002, cfb: 2004 }; // a primeira que a ESPN tem completa

let lastLeague = "nfl"; // as páginas que servem para todas (regras) abrem na última liga vista
// { lg, tab, year } do endereço aberto, ou null fora das páginas de liga
function leagueAt() {
  const [a, b, c] = location.hash.replace(/^#\/?/, "").split("/");
  const of = (x) => (LEAGUES[x] ? x : null);
  if (LEAGUES[a]) return { lg: a, tab: { playoffs: "playoffs", simulador: "playoffs", palpites: "playoffs", torcer: "playoffs", bowls: "playoffs", resumo: "resumo", jogos: "jogos", rankings: "ranking", mais: "mais", "como-funciona": "mais" }[b] || "tabela" };
  if (a === "estatisticas") return { lg: of(b) || state.statsLg, tab: c === "power" ? "mais" : "stats" };
  if (a === "transferencias") return { lg: b === "cfb" ? "cfb" : "nfl", tab: "transf" };
  if (a === "draft") return { lg: "nfl", tab: "transf" };
  if (a === "temporadas") return { lg: of(b) || "nfl", tab: null, year: pastYear(of(b) || "nfl", c) };
  if (a === "comparar" || a === "recordes" || a === "mapa") return { lg: of(b) || "nfl", tab: "mais" };
  if (a === "tecnicos") return { lg: of(b) || state.coachLg, tab: "mais" };
  if (a === "regras") return { lg: lastLeague, tab: "mais" };
  return null;
}
const pastYear = (lg, y) => Math.min(+y || Infinity, state[lg].season - 1);

let beforeLeague = "#/jogos"; // para onde a seta de voltar leva: a última página fora da liga
function paintLeagueBar() {
  const bar = document.getElementById("league"), at = leagueAt();
  document.body.classList.toggle("in-league", !!at);
  bar.hidden = !at;
  if (!at) { beforeLeague = location.hash || "#/jogos"; bar.innerHTML = ""; return; }
  const { lg, tab, year } = at, now = +state[lg].season;
  lastLeague = lg;
  const years = Array.from({ length: now - FIRST_SEASON[lg] + 1 }, (_, i) => now - i);
  bar.innerHTML = `<div class="lgbar-in">
      <a class="lgbar-btn" href="${esc(beforeLeague)}" aria-label="Voltar">${icon("left")}</a>
      <a class="lgbar-logo" href="#/${lg}/resumo" aria-label="${esc(LG_NAME[lg])}"><img src="${esc(LEAGUES[lg].logo)}" alt=""></a>
      <div class="lgbar-name"><h1>${esc(LG_NAME[lg])}</h1><select id="league-season" aria-label="Temporada">${years.map((y) => `<option ${y === (year || now) ? "selected" : ""}>${y}</option>`).join("")}</select></div>
      <button type="button" class="lgbar-btn lgbar-reload" data-reload aria-label="Atualizar">${icon("reload")}</button>${followHTML(lg)}
    </div>
    ${year ? "" : `<nav class="lgbar-tabs" aria-label="${esc(LG_NAME[lg])}">${LEAGUE_TABS[lg].map(([k, name, href]) => `<a href="${href}" ${k === tab ? 'aria-current="page"' : ""}>${name}</a>`).join("")}</nav>`}`;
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
const txTabs = (on) => subTabs(on, [["transferencias", "Transferências", "#/transferencias"], ["draft", "Draft", "#/draft"]]);
const cfbPostTabs = (on) => subTabs(on, [["playoffs", "Playoff", "#/cfb/playoffs"], ["bowls", "Bowls", "#/cfb/bowls"]]);

function renderLeagueMore(lg) {
  app.innerHTML = `<h2 class="sr-only">Mais</h2><div class="tiles">${LEAGUE_MORE[lg].map(([ic, name, href]) => `<a href="${href}">${icon(ic)}<span>${name}</span></a>`).join("")}</div>`;
}

// líderes da temporada: um quadro só, com a troca entre as quatro estatísticas
const LEADERS = [["pyd", "Passe"], ["ryd", "Corrida"], ["recyd", "Recepção"], ["sacks", "Sacks"]];
let leaderTab = "pyd";
const leadersHTML = (top3) => `<div class="seg fill lead-tabs">${LEADERS.map(([k, name]) => `<button type="button" data-lead="${k}" class="${k === leaderTab ? "on" : ""}">${name}</button>`).join("")}</div>${LEADERS.map(([k]) => `<div data-lead-of="${k}" ${k === leaderTab ? "" : "hidden"}>${top3(k)}</div>`).join("")}`;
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
  const top3 = (k) => players.filter((p) => p[k]).sort((a, b) => b[k] - a[k]).slice(0, 3)
    .map((p, i) => row(i + 1, img(tm[p.t]?.logo), p.n, `${p.p || ""} · ${tm[p.t]?.short || ""}`, num(p[k]), playerHref(lg, p.id))).join("");
  const title = Object.entries(state[lg].odds?.teams || {}).filter(([id, o]) => o.title && tm[id]).sort((a, b) => b[1].title - a[1].title).slice(0, 3)
    .map(([id, o], i) => row(i + 1, img(tm[id].logo), tm[id].short, tm[id].record, `${num(o.title)}%`, `#/time/${lg}/${id}`)).join("");
  const rk = state[lg].rankings?.cfp || state[lg].rankings?.ap;
  const ranking = (rk?.teams || []).slice(0, 3).map((t) => row(t.rank, img(t.logo), t.short || t.name, "", esc(t.record || ""), `#/time/${lg}/${t.id}`)).join("");
  paint(`<div class="gl-all home">
    ${card("Próximos jogos", `#/${lg}/jogos`, "Todos os jogos", next.length ? `<div class="gl-list">${next.map((x) => gameRow(lg, x.g, true)).join("")}</div>` : "")}
    ${card("Destaques", `#/report/${lg}`, "Todas as notícias", items.length ? `<div class="rep-top gl-pad">${items.map((it) => reportItemHTML(lg, it)).join("")}</div>` : "")}
    ${card("Líderes", `#/estatisticas/${lg}`, "Todas as estatísticas", players.length ? leadersHTML(top3) : "")}
    ${rk ? card(rk === state[lg].rankings.cfp ? "Ranking CFP" : "Ranking AP", `#/${lg}/rankings`, "Rankings completos", ranking) : ""}
    ${card("Chance de título", `#/${lg}/playoffs`, "Playoffs", title)}
  </div>`);
}
