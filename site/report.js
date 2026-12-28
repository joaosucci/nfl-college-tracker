/* Notícias e destaques da rodada (Report). */
"use strict";

// ------------------------------------------------------------------ Report da rodada
// data/report.json é montado pela rotina (scripts/report.py): destaques escolhidos por pontuação,
// resumos dos jogos e notícias da ESPN separadas em destaques, lesões e outras.
async function loadReport() {
  if (!state.report) {
    try { state.report = await load("report"); } catch (e) { state.report = {}; }
  }
  return state.report;
}
const NEWS_KIND = [["highlight", "Destaques"], ["market", "Mercado da bola"], ["injury", "Lesões"], ["other", "Outras notícias"]];
function reportItemHTML(lg, it, mark = false) {
  const t = teamMap(lg)[it.team || it.id];
  const href = it.kind === "player" ? playerHref(lg, it.id) : `#/time/${lg}/${esc(it.id)}`;
  const pic = it.kind === "player" ? `<img class="rep-pic" src="${headshot(lg, it.id)}" alt="" data-n="${esc(it.name || "")}" loading="lazy" onerror="photoFail(this)">` : img(t?.logo, "", "rep-pic logo", 160);
  const tag = { pass: "Passe", rush: "Corrida", rec: "Recepção", def: "Defesa", team: "Time", streak: "Sequência", clinch: "Classificação", pts: "Pontos", tp: "Bolas de 3", reb: "Rebotes", ast: "Assistências", td3: "Triple-double", goal: "Gols", gk: "Goleiro", ...solo(lg)?.tags }[it.cat] || "";
  return `<a class="rep-card" href="${href}">${pic}<div><div class="rep-tag">${esc(tag)}${t && it.kind === "player" ? ` · ${esc(t.short || t.abbr)}` : ""}${mark ? lgMark(lg) : ""}</div>
    <b>${esc(it.title)}</b><div class="rep-line">${esc(it.line)}</div>${it.game && !it.line.includes(it.game) ? `<div class="muted small">${esc(it.game)}</div>` : ""}</div></a>`;
}
// Título e resumo em português, com um botão que troca pelo original; sem tradução, fica só o inglês.
// As regras que olham o texto (recapWeight, reportTopHTML) usam sempre o original em inglês.
const inBoth = (n, k) => n.pt?.[k] ? `<span class="tr-pt">${esc(n.pt[k])}</span><span class="tr-en" lang="en">${esc(n[k])}</span>` : n.url?.includes("espn.com.br") ? esc(n[k]) : `<span lang="en">${esc(n[k])}</span>`;
const trBtn = (n) => n.pt ? `<button type="button" class="tr-btn" aria-pressed="false" aria-label="Ver o original em inglês"><span class="tr-pt">EN</span><span class="tr-en">PT</span></button>` : "";
function bindTranslations(root) {
  root.addEventListener("click", (e) => {
    const b = e.target.closest(".tr-btn");
    if (b) b.setAttribute("aria-pressed", b.closest(".tr").classList.toggle("show-en"));
  });
}
const newsLink = (n) => `<li class="tr">${trBtn(n)}<a href="${safeUrl(n.url)}" target="_blank" rel="noopener">${inBoth(n, "headline")}</a>${n.desc ? `<div class="muted small">${inBoth(n, "desc")}</div>` : ""}</li>`;
const recapLink = (r) => `<li class="tr">${trBtn(r)}<span class="rep-score">${esc(r.game)}</span> <a href="${safeUrl(r.url)}" target="_blank" rel="noopener">${inBoth(r, "headline")}</a>${r.desc ? `<div class="muted small">${inBoth(r, "desc")}</div>` : ""}</li>`;
const lgMark = (lg) => `<img class="rep-lgmark" src="${esc(LEAGUES[lg].logo)}" alt="${esc(LG_NAME[lg])}">`;
// "CIN 20 x 45 CAR" (visitante primeiro) em dois lados, com o time de cada um
function recapSides(lg, r) {
  const m = /^(\S+) (\d+) x (\d+) (\S+)$/.exec(r.game || "");
  if (!m) return null;
  const team = (abbr) => allTeams(lg).find((t) => t.abbr === abbr);
  return [{ abbr: m[1], score: +m[2], t: team(m[1]) }, { abbr: m[4], score: +m[3], t: team(m[4]) }];
}
// Jogo que mais importa na rodada: vaga ou CFP em disputa, ranqueados, placar apertado e virada
function recapWeight(lg, r) {
  const s = recapSides(lg, r), h = r.headline || "";
  const margin = s ? Math.abs(s[0].score - s[1].score) : 99;
  return (margin <= 3 ? 3 : margin <= 8 ? 1 : 0) + (/\b(clinch\w*|eliminat\w*|title|CFP|Super Bowl|championship)\b/i.test(h) ? 3 : 0)
    + (/\bNo\. \d/.test(h) ? 1 : 0) + (/\b(rall\w+|comebacks?|stun\w*|seconds left|late|overtime|2?OT)\b/i.test(h) ? 2 : 0);
}
function reportGameHTML(lg, r) {
  const s = recapSides(lg, r);
  const row = (x, y) => `<span class="rep-side${x.score < y.score ? " lost" : ""}">${img(x.t?.logo)}<span>${esc(x.abbr)}</span><b>${x.score}</b></span>`;
  return `<div class="rep-game tr"><a class="rep-sides" href="${gameHref(lg, r.event)}">${s ? row(s[0], s[1]) + row(s[1], s[0]) : esc(r.game)}</a>
    <a class="rep-head" href="${safeUrl(r.url)}" target="_blank" rel="noopener">${lgMark(lg)}${inBoth(r, "headline")}</a>${trBtn(r)}</div>`;
}
// O principal das ligas ligadas, alternado entre elas (1º de cada, 2º de cada...). Tudo aparece também nos dropdowns.
function reportTopHTML(on, rep) {
  const lgs = on.filter((lg) => rep[lg]);
  const mix = (n, list) => Array.from({ length: n }, (_, i) => lgs.map((lg) => [lg, list(rep[lg], lg)[i]])).flat().filter(([, x]) => x);
  const nItems = lgs.length === 1 ? 4 : lgs.length === 2 ? 2 : 1;
  const items = mix(nItems, (r) => (r.items || []).filter((it, i, xs) => xs.findIndex((x) => x.event === it.event) === i)); // um por jogo
  const games = mix(lgs.length === 1 ? 2 : 1, (r, lg) => [...(r.recaps || [])].sort((a, b) => recapWeight(lg, b) - recapWeight(lg, a)));
  // a mais recente que não seja opinião, lista ("The 26 best...", "Top five...") nem o resumo de um jogo
  const news = mix(lgs.length === 1 ? 2 : 1, (r) => (r.news || []).filter((n) => (n.kind || "other") !== "other" && !/^(the \d+|\d+|top) /i.test(n.headline) && !(r.recaps || []).some((x) => x.headline === n.headline))
    .sort((a, b) => String(b.published).localeCompare(String(a.published))));
  const seen = new Set(), own = news.filter(([, n]) => !seen.has(n.url) && seen.add(n.url)); // a ESPN repete a mesma notícia nas ligas do clube
  if (!items.length && !games.length && !news.length) return "";
  return `<h2>Principais</h2>
    <div class="rep-top">${items.map(([lg, it]) => reportItemHTML(lg, it, true)).join("")}</div>
    <div class="rep-games">${games.map(([lg, r]) => reportGameHTML(lg, r)).join("")}</div>
    <div class="rep-top">${own.map(([lg, n]) => `<div class="rep-newsrow tr"><a href="${safeUrl(n.url)}" target="_blank" rel="noopener">${lgMark(lg)}<span>${inBoth(n, "headline")}</span></a>${trBtn(n)}</div>`).join("")}</div>`;
}
// Cada parte do report, com um dropdown por liga
const REPORT_PARTS = [
  ["Destaques", (r) => (r.items || []).length, (r, lg) => `<div class="rep-grid">${r.items.map((it) => reportItemHTML(lg, it)).join("")}</div>`],
  ["Resumos dos jogos", (r) => (r.recaps || []).length, (r) => `<ul class="news">${r.recaps.map(recapLink).join("")}</ul>`],
  ["Notícias", (r) => (r.news || []).length, (r) => NEWS_KIND.map(([k, label]) => {
    const xs = r.news.filter((n) => (n.kind || "other") === k);
    return xs.length ? `<h3>${label}</h3><ul class="news">${xs.map(newsLink).join("")}</ul>` : "";
  }).join("")],
];
function reportPartHTML([title, count, body], rep) {
  const drops = Object.keys(LEAGUES).filter((lg) => rep[lg] && count(rep[lg])).map((lg) => `<details class="rep-drop" data-lg="${lg}"><summary>${lgMark(lg)}<b>${esc(LG_NAME[lg])}</b>
    <span class="muted small">${title === "Notícias" ? "" : `${esc(rep[lg].label)} · `}${count(rep[lg])}</span></summary><div class="rep-body">${body(rep[lg], lg)}</div></details>`).join("");
  return drops ? `<section class="rep-part"><h2>${title}</h2>${drops}</section>` : "";
}
async function renderReport(lg) {
  const f = state.reportFilter;
  if (LEAGUES[lg]) f[lg] = true; // link direto para uma liga: garante que ela aparece
  app.innerHTML = `<h1>Notícias</h1><p class="muted">Carregando…</p>`;
  const rep = await loadReport();
  await Promise.all(Object.keys(LEAGUES).filter((x) => rep[x] && !state[x]).map((x) => loadLeague(x).catch(() => {}))); // escudos e nomes dos times
  if (location.hash.replace(/^#\/?/, "").split("/")[0] !== "report") return;
  app.innerHTML = `<div class="rep-all"><h1>Notícias</h1>${lgFilterHTML(f)}<div id="rep-top"></div>
    ${REPORT_PARTS.map((p) => reportPartHTML(p, rep)).join("")}
    <p class="muted" id="rep-none">Nenhuma liga ligada.</p></div>`;
  bindTranslations(app.querySelector(".rep-all"));
  // ligar e desligar refaz só o topo; os dropdowns apenas somem e voltam, para não fechar o que estava aberto
  const show = () => {
    const on = Object.keys(LEAGUES).filter((id) => lgOn(f, id));
    document.getElementById("rep-top").innerHTML = reportTopHTML(on, rep);
    app.querySelectorAll(".rep-drop").forEach((d) => { d.hidden = !on.includes(d.dataset.lg); });
    app.querySelectorAll(".rep-part").forEach((s) => { s.hidden = !s.querySelector(".rep-drop:not([hidden])"); });
    document.getElementById("rep-none").hidden = on.length > 0;
  };
  bindLgFilter("reportFilter", show);
  show();
}
