/* Página de favoritos e escolha dos times. */
"use strict";

// ------------------------------------------------------------------ Meus times
const pickTile = (lg, t) => `<button type="button" class="fav-pick" data-lg="${lg}" data-id="${esc(t.id)}" aria-pressed="${favs.has(lg, t.id)}">${img(t.logo)}<span>${esc(t.short || t.name)}</span></button>`;
// escolha dos times: uma liga por vez; por divisão ou, onde não há, por conferência (fechadas, porque no college são muitas)
function pickerHTML() {
  const lg = (state.pickLg ||= "nfl");
  if (!state[lg]) loadLeague(lg).then(() => { const box = app.querySelector(".picker"); if (box && state.pickLg === lg) box.querySelector("#pick-lg .on").click(); }, () => {});
  const grid = (teams) => `<div class="fav-grid">${teams.map((t) => pickTile(lg, t)).join("")}</div>`;
  const conf = (c) => ({ name: confLabel(c), teams: [...c.teams].sort((a, b) => (a.short || a.name).localeCompare(b.short || b.name)) });
  const others = state[lg]?.others || []; // copa: quem não está em grupo nenhum
  const confs = [...(state[lg]?.conferences || []), ...(others.length ? [{ name: "Fases preliminares", teams: others }] : [])];
  const groups = confs[0]?.divisions
    ? `<div class="pick-divs">${confs.flatMap((c) => c.divisions).map((dv) => `<section><h4>${esc(dv.name)}</h4>${grid(dv.teams)}</section>`).join("")}</div>`
    : confs.map(conf).map((c) => `<details class="pick-conf" ${confs.length === 1 || state.pickOpen?.has(c.name) ? "open" : ""} data-conf="${esc(c.name)}"><summary><b>${esc(c.name)}</b><span class="muted small" data-n></span></summary>${grid(c.teams)}</details>`).join("");
  return `<div class="card picker">
    <input id="pick-filter" class="btn" type="search" placeholder="Procurar time ou atleta" aria-label="Procurar time ou atleta" autocomplete="off">
    <div id="pick-hits" hidden></div>
    <div id="pick-all"><div class="seg fill" id="pick-lg">${Object.keys(LEAGUES).map((k) => `<button type="button" data-v="${k}" class="${k === lg ? "on" : ""}">${LG_NAME[k]}</button>`).join("")}</div>${groups}</div></div>`;
}
function bindPicker(changed) {
  const box = app.querySelector(".picker"), hits = box.querySelector("#pick-hits"), all = box.querySelector("#pick-all"), f = box.querySelector("#pick-filter");
  const paintCounts = () => box.querySelectorAll(".pick-conf").forEach((c) => {
    const n = c.querySelectorAll('[aria-pressed="true"]').length;
    c.querySelector("[data-n]").textContent = n || "";
  });
  paintCounts();
  box.addEventListener("click", (e) => {
    const b = e.target.closest(".fav-pick"), l = e.target.closest("#pick-lg [data-v]");
    if (l) { state.pickLg = l.dataset.v; box.outerHTML = pickerHTML(); bindPicker(changed); return; }
    if (!b) return;
    favs.toggle(b.dataset.lg, b.dataset.id);
    box.querySelectorAll(`.fav-pick[data-lg="${b.dataset.lg}"][data-id="${b.dataset.id}"]`).forEach((x) => x.setAttribute("aria-pressed", favs.has(b.dataset.lg, b.dataset.id)));
    paintCounts();
    changed();
  });
  box.addEventListener("toggle", (e) => {
    const c = e.target.dataset?.conf;
    if (!c) return;
    state.pickOpen ||= new Set();
    if (e.target.open) state.pickOpen.add(c); else state.pickOpen.delete(c);
  }, true);
  f.addEventListener("input", () => {
    const q = fold(f.value.trim());
    hits.hidden = !q;
    all.hidden = !!q;
    if (!q) { hits.innerHTML = ""; return; }
    const found = Object.keys(LEAGUES).flatMap((lg) => allTeams(lg).filter((t) => fold(`${t.name} ${t.short || ""} ${t.abbr || ""}`).includes(q)).map((t) => [lg, t]));
    hits.innerHTML = found.length ? `<div class="fav-grid">${found.map(([lg, t]) => pickTile(lg, t)).join("")}</div>` : '<p class="muted">Nada encontrado.</p>';
  });
}

// lgs: no futebol, o clube pode jogar mais de uma liga
function nextAndLast(lg, id, lgs = [lg]) {
  const mine = lgs.flatMap((x) => leagueGames(x).filter((g) => g.teams.some((t) => t.id === id)).map((g) => (lgs.length > 1 ? { ...g, lg: x } : g))); // a temporada inteira, em ordem de data
  if (lgs.length > 1) mine.sort((a, b) => (a.date < b.date ? -1 : 1));
  return { live: mine.find((g) => g.state === "in"), next: mine.find((g) => g.state === "pre"), last: [...mine].reverse().find((g) => g.completed) };
}
function gameText(g, id, lg) {
  if (!g) return "—";
  const me = g.teams.find((t) => t.id === id);
  const op = g.teams.find((t) => t.id !== id);
  const cup = g.lg ? ` <span class="muted">· ${LG_NAME[g.lg]}</span>` : "";
  const where = me?.homeAway === "home" ? "x" : kit(lg).soccer ? "x (fora)" : "@";
  if (g.state === "pre") return `${where} ${esc(op?.name || "A definir")} · ${esc(g.status === "Adiado" ? "adiado" : g.tbd && kit(lg).soccer ? shortDay(dayOf(g.date)) : fmtDate(g.date))}${cup}`;
  const res = g.completed ? (me?.winner ? "V" : op?.winner ? "D" : "E") + " " : "";
  return `${res}${esc(me?.score)}–${esc(op?.score)} ${where} ${esc(op?.name || "")}${cup}`;
}

async function renderFavorites() {
  const leagues = favLeagues.list().map((k) => [k, followInfo(k)]).filter(([, i]) => i).map(([k, i]) => `<div class="fav-lg"><a href="${i.href}">${img(i.logo)}<b>${esc(i.name)}</b></a>${followHTML(k)}</div>${panelHTML(k)}`).join("");
  const list = favs.list().map((k) => k.split(":"));
  if (!list.length || state.editFavs) {
    app.innerHTML = `<h1>Favoritos</h1>${leagues}
      <div class="pick-top"><p class="lede">Escolha os times e atletas que você quer acompanhar.</p><button class="btn primary" id="done" ${list.length ? "" : "hidden"}>Pronto</button></div>
      ${pickerHTML()}
      ${conta.user ? "" : '<p class="legend">Os favoritos ficam salvos neste navegador.</p>'}`;
    paintNotices();
    const done = document.getElementById("done");
    done.addEventListener("click", () => { state.editFavs = false; window.scrollTo(0, 0); renderFavorites(); });
    bindPicker(() => { done.hidden = !favs.list().length; });
    state.editFavs = true;
    return;
  }
  // quem abre o site direto aqui: a liga do time pode ainda não ter sido baixada
  const lgs = [...new Set(list.filter(([lg]) => LEAGUES[lg]).flatMap(([lg]) => clubLeagues(lg)))];
  if (lgs.some((lg) => !state[lg])) app.innerHTML = '<h1>Favoritos</h1><p class="muted">Carregando…</p>';
  await Promise.all(lgs.map((lg) => loadLeague(lg).catch(() => {})));
  await loadSchedule(lgs.filter((lg) => state[lg]));
  const cards = [];
  for (const [key, id] of list) {
    const plays = LEAGUES[key] ? clubLeagues(key).filter((x) => state[x] && allTeams(x).some((t) => t.id === id)) : [], lg = plays[0];
    if (!lg) continue;
    const t = allTeams(lg).find((x) => x.id === id);
    if (solo(lg)) { cards.push(solo(lg).card(lg, t)); continue; }
    const g = nextAndLast(lg, id, plays);
    let players = [];
    try { players = await loadPlayers(lg); } catch (e) { /* ok */ }
    const best = kit(lg).highlights(players, id).filter(([name]) => name !== "Special teams");
    const star = (p) => (p ? `${esc(p.n)} <span class="muted">(${esc(p.p || "")})</span><span class="star-marks">${marksHTML(lg, p, 2)}</span>` : "—");
    const pos = kit(lg).place ? kit(lg).place(t, lg) : t.division ? `${t.divRank}º na ${esc(t.division)}${t.seed && +t.seed <= 7 ? ` · seed ${esc(t.seed)}` : ""}` : `${t.divRank}º na ${esc(t.conference)}`;
    cards.push(`<div class="card fav-card">
      <a class="top" href="#/time/${lg}/${esc(id)}">${img(t.logo)}<span><b>${esc(t.name)}</b><span class="muted small">${LG_NAME[lg]} · ${esc(recText(lg, teamRecord(lg, t)))}</span></span></a>
      <div class="fav-alerts">${followHTML(`${lg}:${id}`)}</div>${panelHTML(`${lg}:${id}`)}
      <dl>
        ${plays.length > 1 ? plays.map((x) => { const u = allTeams(x).find((y) => y.id === id); return `<dt>${LG_NAME[x]}</dt><dd>${esc(kit(x).place(u, x)) || "—"}</dd>`; }).join("") : `<dt>Posição</dt><dd>${pos || "—"}</dd>`}
        ${g.live ? `<dt><span class="live">Ao vivo</span></dt><dd>${gameText(g.live, id, lg)}</dd>` : ""}
        <dt>Último jogo</dt><dd>${gameText(g.last, id, lg)}</dd>
        <dt>Próximo</dt><dd>${gameText(g.next, id, lg)}</dd>
        ${lg === "nfl" && !nflPlayoffsStarted() ? `<dt>Torcer para</dt><dd data-root="${esc(id)}">…</dd>` : ""}
        ${best.map(([name, ps]) => `<dt>${name}</dt><dd>${star(ps[0]?.[0])}</dd>`).join("\n        ")}
      </dl></div>`);
  }
  if (location.hash !== "#/favoritos") return;
  app.innerHTML = `<h1>Favoritos</h1>${leagues}
    <p class="lede">Seus favoritos. <a href="#/favoritos" id="edit" style="color:var(--accent);font-weight:600">Editar lista</a></p>
    <div class="grid three">${cards.join("")}</div>`;
  paintNotices();
  fillRooting();
  document.getElementById("edit").addEventListener("click", (e) => { e.preventDefault(); state.editFavs = true; renderFavorites(); });
}
