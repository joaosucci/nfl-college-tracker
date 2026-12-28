/* Rotas, abertura do site e cabeçalho fixo das tabelas. É o último script: usa todos os outros. */
"use strict";

// clique no card do jogo (fora do escudo/nome do time e de outros links) abre a página do jogo
app.addEventListener("click", (e) => {
  const card = e.target.closest(".gr.clickable, .top-row.clickable");
  if (!card || e.target.closest("a, button, input, select")) return;
  location.hash = card.dataset.href;
});


// ------------------------------------------------------------------ voltar para o mesmo lugar da página
// Cada entrada do histórico ganha um número (history.state.k), e a altura em que a pessoa estava fica guardada com ele.
const nav = { k: history.state?.k || String(Date.now()), back: false, y: 0, seen: new Map(), stop: null };
history.replaceState({ k: nav.k }, "");
window.addEventListener("scroll", () => { if (!nav.stop) nav.seen.set(nav.k, window.scrollY); }, { passive: true });
window.addEventListener("popstate", (e) => { // vem antes do hashchange, tanto em link novo quanto ao voltar
  nav.stop?.();
  const k = e.state?.k;
  nav.back = !!k && nav.seen.has(k);
  nav.y = nav.back ? nav.seen.get(k) : 0;
  nav.k = k || `${Date.now()}-${Math.random()}`;
  if (!k) history.replaceState({ k: nav.k }, "");
});
// A página é montada aos poucos: espera ter altura e segura o lugar por um instante. Qualquer toque cancela.
function restoreScroll() {
  if (!nav.back) return;
  const y = nav.y, end = Date.now() + 5000, touch = ["touchstart", "wheel", "keydown", "mousedown"];
  let hold = 0, on = true;
  nav.stop = () => { on = false; nav.stop = null; touch.forEach((t) => window.removeEventListener(t, nav.stopNow)); };
  nav.stopNow = nav.stop;
  touch.forEach((t) => window.addEventListener(t, nav.stopNow, { passive: true }));
  const step = () => {
    if (!on) return;
    if (document.documentElement.scrollHeight - window.innerHeight >= y - 2) {
      if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
      hold = hold || Date.now() + 400;
    }
    if (Date.now() > (hold || end)) { nav.stop(); nav.seen.set(nav.k, window.scrollY); } else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// no menu de cima e na barra de baixo: a página aberta e quantos jogos estão acontecendo
function markTabs() {
  const [a = "jogos"] = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const tab = ["jogos", "favoritos", "report"].includes(a) ? a : barTab();
  document.querySelectorAll(".tabs a, .bottom-bar a").forEach((x) => { if (x.dataset.tab === tab) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current"); });
  const pill = document.querySelector(".bar-pill"), at = [...pill.children].findIndex((x) => x.hasAttribute("aria-current"));
  if (at >= 0) pill.style.setProperty("--i", at);
  const nLive = Object.values(LEAGUES).flatMap((l) => l.games()).filter((g, i, xs) => isLiveNow(g) && xs.findIndex((x) => x.id === g.id) === i).length;
  document.querySelectorAll(".tab-live").forEach((x) => { x.hidden = !nLive; x.textContent = nLive; });
}

function route(keepScroll = false, force = false) {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [a = "jogos", b, c] = parts;
  markTabs();
  // endereço de uma liga que ainda não foi baixada: baixa e abre de novo
  const need = [a, b].find((x) => LEAGUES[x] && !state[x]);
  if (need) {
    const here = location.hash;
    app.innerHTML = '<p class="muted">Carregando…</p>';
    loadLeague(need).then(() => { if (location.hash === here) route(); }, () => { if (location.hash === here) app.innerHTML = failHTML("esta liga"); });
    return;
  }
  // página que só existe no futebol americano, aberta com outra liga: vai para o resumo dela
  if (LEAGUES[b] && LEAGUES[b].sport !== "fa" && (["recordes", "mapa", "simular"].includes(a) || (a === "temporadas" && !kit(b).past) || (a === "estatisticas" && c === "power"))) { location.replace(`#/${b}/resumo`); return; }
  if (LEAGUES[b] && solo(b) && !["jogo", "time", "jogador", "temporadas", "report"].includes(a)) { location.replace(`#/${b}/resumo`); return; }
  if (!keepScroll) paintLeagueBar();
  if (!keepScroll && !nav.back && b === "resumo") nextOpen = "";
  if (!keepScroll) { window.scrollTo(0, 0); delete app.dataset.view; }
  // não redesenha a página do time nem o seletor de favoritos no meio de uma atualização automática
  // atualização automática: só a lista de jogos, o resumo da liga, o mata-mata das copas e os playoffs da NFL são redesenhados (e só o que mudou). A página do jogo tem o próprio relógio;
  // as outras páginas ficam paradas para não fechar o que você abriu nem piscar.
  if (keepScroll && a === "time" && !(LEAGUES[b] && solo(b))) { drawTeamSchedule(); drawTeamNext(); } // placar ao vivo na página do time
  if (keepScroll && a === "nfl" && b === "palpites") { updateBolao(); return; }
  if (keepScroll && a === "nfl" && b === "fantasy") { updateFantasy(); return; }
  if (keepScroll && !force && !(a === "jogos" || !parts.length || b === "jogos" || ((LEAGUES[a]?.cup || a === "nfl") && b === "playoffs") || (LEAGUES[a] && b === "resumo"))) return;
  if (keepScroll && (["time", "jogador", "bowl", "jogo", "simular", "mapa"].includes(a) || (a === "favoritos" && state.editFavs))) return;
  try {
    if ((a === "time" || a === "jogador") && LEAGUES[b] && solo(b)) solo(b).who(b, c);
    else if (a === "jogo" && LEAGUES[b] && solo(b)) solo(b).page(b, c);
    else if (a === "time") {
      if (parts[3] === "retrospectiva") { // endereço direto: abre a página do time já nessa aba
        state.teamTab = { id: `${b}:${c}`, k: "retro" };
        history.replaceState(history.state, "", `#/time/${b}/${c}`);
      }
      renderTeam(b, c);
    }
    else if (a === "jogador") renderPlayer(b, c);
    else if (a === "bowl") renderGame("cfb", b);
    else if (a === "jogo") renderGame(LEAGUES[b] ? b : "nfl", c);
    else if (a === "simular") renderSim(b, c);
    else if (a === "tecnicos") renderCoaches(b);
    else if (a === "transferencias") { if (b === "cfb") renderPortal(c); else if (LEAGUES[b] && kit(b).soccer) renderTransfers(b, c); else if (LEAGUES[b]) renderTransactions(b, c); else renderTransactions("nfl", b); }
    else if (a === "draft") { if (LEAGUES[b]) renderDraft(b, c, parts[3]); else renderDraft("nfl", b, c); }
    else if (a === "regras") renderRules(b);
    else if (a === "report") renderReport(b);
    else if (a === "comparar") renderCompare(b, c, parts[3], parts[4]);
    else if (a === "temporadas") { if (LEAGUES[b] && kit(b).past) kit(b).past(b, c); else renderSeasons(b, c); }
    else if (a === "recordes") renderRecords(b);
    else if (a === "mapa") renderMap(b);
    else if (a === "favoritos") renderFavorites();
    else if (a === "preferencias") renderPrefs();
    else if (a === "entrar") renderLogin(b);
    else if (a === "estatisticas") {
      if (LEAGUES[b]) state.statsLg = b;
      if (c === "times") renderTeamRank(state.statsLg);
      else if (c === "power") renderPower(state.statsLg);
      else if (c === "eficiencia" && LEAGUES[state.statsLg].has.advanced) renderEfficiency(state.statsLg);
      else {
        state.statsJump = nav.back ? null : c || null; // ao voltar, vale o lugar em que a pessoa estava
        renderStats();
      }
    }
    else if (LEAGUES[a] && b === "resumo") (solo(a)?.home || renderLeagueHome)(a);
    else if (LEAGUES[a] && b === "jogos") (solo(a)?.games || renderLeagueGames)(a);
    else if (LEAGUES[a] && b === "mais") renderLeagueMore(a);
    else if (LEAGUES[a]) (LEAGUES[a].pages[b] || LEAGUES[a].pages[""])(c, b);
    else renderGames();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<p class="muted">Algo deu errado ao montar esta página.</p>`;
  }
}

// tocar em Jogos já estando em Jogos volta para o dia de hoje
document.addEventListener("click", (e) => {
  if (e.target.closest?.('a[data-tab="jogos"], .brand') && /^(#\/?jogos)?$/.test(location.hash)) { gamesView.day = null; gamesView.sport = "all"; route(); }
});

// Título da aba do navegador e do histórico: o nome da página, a liga e a temporada passada aberta
function pageTitle() {
  const text = (x) => x?.textContent.trim() || "", bar = document.getElementById("league"), at = bar.hidden ? null : leagueAt();
  const parts = [text(app.querySelector("h1")) || text(bar.querySelector(".lgbar-tabs [aria-current]")) || (at?.year ? "Temporada" : ""), at && LG_NAME[at.lg], at?.year && seasonName(at.lg, at.year)];
  const title = [...new Set([...parts.filter(Boolean), "Sport Stats"])].join(" · ");
  if (document.title !== title) document.title = title;
}
new MutationObserver(pageTitle).observe(app, { childList: true });

// aviso no alto enquanto o aparelho estiver sem internet
const offlineBar = () => { document.getElementById("offline").hidden = navigator.onLine; };
["online", "offline"].forEach((t) => window.addEventListener(t, offlineBar));
offlineBar();

// app instalável no celular (PWA)
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

// Ligas ligadas na aba Jogos ou com favorito que não vêm na abertura: chegam depois da primeira tela, com o calendário e o placar delas.
async function bringLeagues() {
  const lgs = Object.keys(LEAGUES).filter((lg) => !state[lg] && (lgOn(state.gamesFilter, lg) || favLeagues.has(lg) || favs.of(lg).length));
  await Promise.all(lgs.map((lg) => Promise.all([loadLeague(lg), loadSchedule([lg])]).then(() => LIVE[lg]?.()).then(() => { normalize(); route(true); }).catch((e) => console.error(e))));
}
(async function init() {
  try {
    await Promise.all(Object.keys(LEAGUES).filter((lg) => LEAGUES[lg].start).map(loadLeague));
  } catch (e) {
    console.error(e);
    app.innerHTML = failHTML("o site");
    return;
  }
  checkVersion();
  setInterval(checkVersion, 10 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });
  showUpdated();
  document.getElementById("refresh").addEventListener("click", onRefreshClick);
  window.addEventListener("hashchange", () => { state.editFavs = false; route(); restoreScroll(); });
  openHome();
  route();
  bringLeagues();
  finishRefresh(refreshLive().then(() => { showUpdated(); route(true); updateLiveStats(); return true; }).catch(() => false));
  // com jogo ao vivo: placar a cada 1 minuto; sem jogo: a cada 10 minutos
  let last = Date.now();
  setInterval(async () => {
    if (document.hidden) return;
    const wait = hasLiveGames() ? 60e3 : 600e3;
    if (Date.now() - last < wait) return;
    last = Date.now();
    try {
      if (!hasLiveGames() || !state.fullAt || Date.now() - state.fullAt >= 600e3 || (await refreshScores())) await refreshLive();
      showUpdated(); route(true); updateLiveStats();
    } catch (e) { /* mantém os dados atuais */ }
  }, 15e3);
})();

// ------------------------------------------------------------------ Cabeçalho de tabela fixo ao descer a tela
// position: sticky não funciona dentro de .scroll (ela rola para o lado), então uma cópia do cabeçalho
// fica fixa no topo enquanto a tabela estiver passando por baixo dele.
(function fixedTableHead() {
  const bar = document.createElement("div");
  bar.className = "fix-head";
  bar.hidden = true;
  bar.setAttribute("aria-hidden", "true"); // o cabeçalho de verdade continua na página
  document.body.appendChild(bar);
  const masthead = document.querySelector(".masthead");
  const safe = document.createElement("div"); // altura da barra do relógio no iPhone
  safe.className = "fix-head-safe";
  document.body.appendChild(safe);
  let cur = null, copy = null, stale = true, queued = false;

  const build = (table) => {
    copy = table.cloneNode(false);
    copy.removeAttribute("id");
    copy.appendChild(table.tHead.cloneNode(true));
    copy.style.width = `${table.getBoundingClientRect().width}px`;
    const to = copy.querySelectorAll("th, td");
    table.tHead.querySelectorAll("th, td").forEach((c, i) => {
      const w = `${c.getBoundingClientRect().width}px`;
      Object.assign(to[i].style, { width: w, minWidth: w, maxWidth: w });
    });
    bar.replaceChildren(copy);
  };
  const update = () => {
    queued = false;
    const gtabs = app.querySelector(".gtabs"); // página do jogo: abaixo do placar e das abas fixas
    const pinned = !!gtabs || getComputedStyle(masthead).position === "sticky";
    const top = gtabs ? gtabs.getBoundingClientRect().bottom : pinned ? masthead.getBoundingClientRect().bottom : safe.offsetHeight;
    const table = [...app.querySelectorAll("table")].find((t) => {
      if (!t.tHead || !t.offsetWidth) return false;
      const h = t.tHead.getBoundingClientRect();
      return h.top < top && t.getBoundingClientRect().bottom > top + h.height;
    });
    if (!table) { bar.hidden = true; cur = null; return; }
    if (table !== cur || stale) {
      if (cur !== table) { sizes.disconnect(); sizes.observe(table); }
      build(table);
      cur = table;
      stale = false;
    }
    const box = (table.closest(".scroll") || table).getBoundingClientRect();
    bar.hidden = false;
    bar.style.paddingTop = pinned ? "0" : `${top}px`;
    bar.style.top = pinned ? `${top}px` : "0";
    bar.style.left = `${box.left}px`;
    bar.style.width = `${box.width}px`;
    copy.style.transform = `translateX(${table.getBoundingClientRect().left - box.left}px)`;
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  const redo = () => { stale = true; queue(); };
  const sizes = new ResizeObserver(redo);
  // capture: pega também a rolagem para o lado, dentro de .scroll
  window.addEventListener("scroll", queue, { passive: true, capture: true });
  window.addEventListener("resize", redo);
  new MutationObserver(redo).observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "class"] });
  // ordenar tocando na cópia
  bar.addEventListener("click", (e) => {
    const th = e.target.closest("th");
    if (th && cur) cur.tHead.querySelectorAll("th")[[...bar.querySelectorAll("th")].indexOf(th)]?.click();
  });
})();
