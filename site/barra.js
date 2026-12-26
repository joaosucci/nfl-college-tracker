/* Personalizar: o que fica na barra de baixo do celular, a ordem dos esportes na aba Jogos e os quadros do resumo de cada liga.
   Salvo no aparelho ("bar", "sports" e "resumos") e, com login, na conta. Sem escolha, não há nada salvo e vale o padrão. */
"use strict";

const BAR_MAX = 4, BAR_DEFAULT = ["#/jogos", "#/favoritos", "#/report", "search"]; // "search" = o botão de busca ao lado
const BAR_MAIN = { "#/jogos": "jogos", "#/favoritos": "favoritos", "#/report": "report" };
const BAR_SHORT = { "Premier League": "Premier", "Transferências": "Transf." }; // nomes que não cabem embaixo do ícone
// desenhos dos itens gerais: os que já estão no index.html
const BAR_ICON = Object.fromEntries(Object.entries(BAR_MAIN).map(([href, tab]) => [href, document.querySelector(`.bar-pill [data-tab="${tab}"] .tab-ic`).innerHTML]));
const BAR_PAGES = new Map(HOME_PAGES.map(({ href, name }) => [href, { name, label: name, tab: BAR_MAIN[href] }]));
for (const [lg, l] of Object.entries(LEAGUES)) l.tabs.forEach(([k, name, href]) => Object.assign(BAR_PAGES.get(href), { lg, tab: `${lg}:${k}`, label: k === "resumo" ? l.name : name, page: k === "resumo" ? "Página da liga" : name }));

const readList = (k) => { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) ? [...new Set(v)] : null; } catch { return null; } };
function saveList(k, list, standard) {
  if (list.join() === standard.join()) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(list));
}
const barChoice = {
  get all() { return readList("bar") || BAR_DEFAULT; },
  get items() { const xs = this.all.filter((h) => BAR_PAGES.has(h)).slice(0, BAR_MAX); return xs.length ? xs : BAR_DEFAULT.slice(0, 3); },
  get search() { return this.all.includes("search"); },
  save(items, search = this.search) { saveList("bar", [...items, ...(search ? ["search"] : [])], BAR_DEFAULT); paintBar(); markTabs(); },
};
// esporte que entrou no site depois da escolha fica no fim
function sportsInOrder() {
  const ids = readList("sports") || [];
  return [...ids.map((id) => SPORTS.find((x) => x.id === id)).filter(Boolean), ...SPORTS.filter((x) => !ids.includes(x.id))];
}

// Resumo de cada liga: "resumos" = { liga: ["next", "-news", ...] }, na ordem escolhida, com "-" no que está desligado.
// Quadro que entrou no site depois da escolha fica no fim, como manda o padrão dele.
const homeChoice = {
  get all() { try { const v = JSON.parse(localStorage.getItem("resumos")); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } },
  of(lg) {
    const mine = Array.isArray(this.all[lg]) ? [...new Set(this.all[lg].map(String))] : [], parts = new Map(homeParts(lg).map(([k, name, off]) => [k, { k, name, on: !off }]));
    const chosen = mine.map((x) => [x.replace(/^-/, ""), x[0] !== "-"]).filter(([k]) => parts.has(k)).map(([k, on]) => ({ ...parts.get(k), on }));
    return [...chosen, ...[...parts.values()].filter((p) => !chosen.some((x) => x.k === p.k))];
  },
  save(lg, list) { // list = null volta ao padrão
    const { all } = this;
    if (list) all[lg] = list.map((x) => (x.on ? x.k : `-${x.k}`)); else delete all[lg];
    if (Object.keys(all).length) localStorage.setItem("resumos", JSON.stringify(all)); else localStorage.removeItem("resumos");
    if (location.hash === `#/${lg}/resumo`) redrawHome();
  },
};
function redrawHome() { const { lg } = leagueAt(); if (state[lg]) (solo(lg)?.home || renderLeagueHome)(lg); }

const barIcon = (href) => { const { lg } = BAR_PAGES.get(href); return lg ? `<img src="${esc(LEAGUES[lg].logo)}" alt="">` : BAR_ICON[href]; };
function paintBar() {
  const { items, search } = barChoice, pill = document.querySelector(".bar-pill");
  pill.style.setProperty("--n", items.length);
  pill.innerHTML = items.map((href) => {
    const { lg, name, label, tab } = BAR_PAGES.get(href);
    return `<a href="${href}" data-tab="${tab}" ${lg ? `aria-label="${esc(name)}"` : ""}><span class="tab-ic">${barIcon(href)}</span><span>${esc(BAR_SHORT[label] || label)}</span></a>`;
  }).join("");
  document.querySelector(".bottom-bar > [data-search]").hidden = !search;
  delete document.documentElement.dataset.bar;
}
// item da barra que corresponde à página de liga aberta: a própria aba ou, sem ela na barra, a página da liga
function barTab() {
  const at = leagueAt(), tabs = barChoice.items.map((h) => BAR_PAGES.get(h).tab);
  return at ? [`${at.lg}:${at.tab}`, `${at.lg}:resumo`].find((t) => tabs.includes(t)) || "" : "";
}
paintBar();

// ------------------------------------------------------------------ em Preferências
function orderPrefs() {
  const row = (cls, title, text, edit) => `<div class="pref pref-edit ${cls}"><span>${title}<small>${esc(text)}</small></span><button type="button" class="btn" ${edit} aria-label="Editar: ${title}">Editar</button></div>`;
  return row("only-phone", "Barra de baixo", [...barChoice.items.map((h) => BAR_PAGES.get(h).name), ...(barChoice.search ? ["Buscar"] : [])].join(", "), "data-bar-edit")
    + row("", "Ordem dos esportes", sportsInOrder().map((x) => x.name).join(", "), "data-sports-edit")
    + row("", "Resumo das ligas", "Quadros e ordem de cada liga", "data-home-edit=\"\"");
}
function repaintOrderPrefs() {
  const rows = app.querySelectorAll(".pref-edit");
  if (!rows.length) return;
  rows[0].insertAdjacentHTML("beforebegin", orderPrefs());
  rows.forEach((x) => x.remove());
}

// ------------------------------------------------------------------ janelas de edição
const DONE = '<button type="button" class="btn primary" data-sheet-close>Pronto</button>';
const orderRow = (k, pic, name, before = "") => `<li data-k="${esc(k)}">${before}${pic && `<span class="ord-pic">${pic}</span>`}<b>${esc(name)}</b><button type="button" class="grip" aria-label="Mover ${esc(name)}: arraste ou use as setas do teclado"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14"/></svg></button></li>`;

function openSportsOrder() {
  openSheet("Ordem dos esportes", `<ul class="ord" data-order="sports">${sportsInOrder().map((x) => orderRow(x.id, icon(x.icon), x.name)).join("")}</ul>`, DONE);
}
function openBarEditor() {
  const old = document.querySelector("#sheet[open] .bar-edit"), scroll = old?.parentElement.scrollTop || 0;
  const open = new Set(old ? [...old.querySelectorAll("details[open]")].map((d) => d.dataset.of) : []);
  const { items, search } = barChoice, full = items.length >= BAR_MAX;
  const add = (href, name) => (items.includes(href) ? "" : `<button type="button" class="ord-add" data-bar-add="${href}" ${full ? "disabled" : ""}><i>+</i>${BAR_PAGES.get(href).lg ? "" : `<span class="ord-pic">${barIcon(href)}</span>`}<b>${esc(name)}</b></button>`);
  openSheet("Barra de baixo", `<div class="bar-edit"><h3>Na barra <small>${items.length} de ${BAR_MAX}</small></h3>
    <ul class="ord" data-order="bar">${items.map((h) => orderRow(h, barIcon(h), BAR_PAGES.get(h).name, `<button type="button" class="ord-del" data-bar-del="${h}" aria-label="Tirar ${esc(BAR_PAGES.get(h).name)}" ${items.length < 2 ? "disabled" : ""}><i>−</i></button>`)).join("")}</ul>
    <label class="sw-row"><b>Buscar</b><button type="button" class="sw" role="switch" data-bar-search aria-label="Buscar" aria-checked="${search}"></button></label>
    <h3>Adicionar</h3>${Object.keys(BAR_MAIN).map((h) => add(h, BAR_PAGES.get(h).name)).join("")}
    ${sportsInOrder().flatMap((x) => leaguesOf(x.id)).map((lg) => `<details data-of="${lg}" ${open.has(lg) ? "open" : ""}><summary><span class="ord-pic"><img src="${esc(LEAGUES[lg].logo)}" alt=""></span><b>${esc(LG_NAME[lg])}</b>${icon("down")}</summary>${LEAGUES[lg].tabs.map(([, , href]) => add(href, BAR_PAGES.get(href).page)).join("")}</details>`).join("")}
    ${localStorage.getItem("bar") ? '<button type="button" class="btn ord-reset" data-bar-reset>Voltar ao padrão</button>' : ""}</div>`, DONE);
  document.querySelector("#sheet .sheet-body").scrollTop = scroll;
}
function openHomeEditor(lg) {
  openSheet("Personalizar resumo", `<select class="btn home-lg" aria-label="Liga">${sportsInOrder().flatMap((x) => leaguesOf(x.id)).map((x) => `<option value="${x}" ${x === lg ? "selected" : ""}>${esc(LG_NAME[x])}</option>`).join("")}</select>
    <ul class="ord" data-order="home" data-lg="${lg}">${homeChoice.of(lg).map((x) => orderRow(x.k, "", x.name, `<button type="button" class="sw" role="switch" data-home-on="${x.k}" aria-label="${esc(x.name)}" aria-checked="${x.on}"></button>`)).join("")}</ul>
    ${homeChoice.all[lg] ? `<button type="button" class="btn ord-reset" data-home-reset="${lg}">Voltar ao padrão</button>` : ""}`, DONE);
  document.querySelector("#sheet .home-lg").addEventListener("change", (e) => openHomeEditor(e.target.value));
}
function saveHome(ul) {
  homeChoice.save(ul.dataset.lg, [...ul.children].map((li) => ({ k: li.dataset.k, on: li.querySelector(".sw").getAttribute("aria-checked") === "true" })));
}
function saveOrder(ul) {
  const ks = [...ul.children].map((x) => x.dataset.k);
  if (ul.dataset.order === "bar") barChoice.save(ks);
  else if (ul.dataset.order === "home") { saveHome(ul); return; }
  else {
    saveList("sports", ks, SPORTS.map((x) => x.id));
    if (app.querySelector(".balls")) redrawGames(true);
  }
  repaintOrderPrefs();
}
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-sports-edit], [data-bar-edit], [data-bar-add], [data-bar-del], [data-bar-search], [data-bar-reset], [data-home-edit], [data-home-on], [data-home-reset]");
  if (!b || b.disabled) return;
  const { barAdd, barDel } = b.dataset, { items, search } = barChoice;
  if ("homeEdit" in b.dataset) { openHomeEditor(b.dataset.homeEdit || leaguesOf(sportsInOrder()[0].id)[0]); return; }
  if (b.dataset.homeOn) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); saveHome(b.closest(".ord")); return; }
  if (b.dataset.homeReset) { homeChoice.save(b.dataset.homeReset, null); openHomeEditor(b.dataset.homeReset); return; }
  if ("sportsEdit" in b.dataset) { openSportsOrder(); return; }
  if (barAdd) barChoice.save([...items, barAdd]);
  else if (barDel) barChoice.save(items.filter((h) => h !== barDel));
  else if ("barSearch" in b.dataset) barChoice.save(items, !search);
  else if ("barReset" in b.dataset) barChoice.save(BAR_DEFAULT.slice(0, 3), true);
  openBarEditor();
  repaintOrderPrefs();
});

// ------------------------------------------------------------------ arrastar pela alça; no teclado, setas para cima e para baixo
let lift = null;
document.addEventListener("pointerdown", (e) => {
  const grip = e.target.closest?.(".ord .grip");
  if (!grip || lift || e.button) return;
  const li = grip.closest("li"), rows = [...li.parentElement.children];
  lift = { li, rows, id: e.pointerId, y: e.clientY, from: rows.indexOf(li), to: rows.indexOf(li), h: li.offsetHeight };
  grip.setPointerCapture(e.pointerId);
  li.classList.add("lift");
});
document.addEventListener("pointermove", (e) => {
  if (lift?.id !== e.pointerId) return;
  const { li, rows, from, h } = lift, dy = Math.max(-from * h, Math.min((rows.length - 1 - from) * h, e.clientY - lift.y));
  lift.to = from + Math.round(dy / h);
  li.style.transform = `translateY(${dy}px)`;
  rows.forEach((x, i) => { if (x !== li) x.style.transform = i > from && i <= lift.to ? `translateY(${-h}px)` : i < from && i >= lift.to ? `translateY(${h}px)` : ""; });
});
function putDown(e) {
  if (lift?.id !== e.pointerId) return;
  const { li, rows, from, to } = lift, ul = li.parentElement;
  lift = null;
  li.classList.remove("lift");
  rows.forEach((x) => { x.style.transform = ""; });
  if (e.type !== "pointerup" || to === from || !ul) return;
  rows[to][to > from ? "after" : "before"](li);
  saveOrder(ul);
}
document.addEventListener("pointerup", putDown);
document.addEventListener("pointercancel", putDown);
document.addEventListener("keydown", (e) => {
  const li = /^Arrow(Up|Down)$/.test(e.key) && e.target.closest?.(".ord .grip")?.closest("li");
  if (!li) return;
  e.preventDefault();
  const to = e.key === "ArrowUp" ? li.previousElementSibling : li.nextElementSibling;
  if (!to) return;
  to[e.key === "ArrowUp" ? "before" : "after"](li);
  li.querySelector(".grip").focus();
  saveOrder(li.parentElement);
});
