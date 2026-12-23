// Draft da NFL e da NBA: picks de cada ano por rodada, e os prospects do próximo. Dados de scripts/update_draft.py.
// #/draft, #/draft/ANO, #/draft/ANO/TIME, e o mesmo na NBA depois de #/draft/nba ("ultimo" no lugar do ano = o draft mais recente)
async function renderDraft(lg, year, team) {
  state.draft = state.draft || {};
  const dir = lg === "nfl" ? "draft" : `draft/${lg}`;
  const st = (state.draft[lg] = state.draft[lg] || { info: null, years: {}, round: 1, pos: "all" });
  const here = location.hash;
  const lost = () => location.hash !== here;
  const fail = () => { if (!lost()) app.innerHTML = `${txTabs("draft", lg)}<p class="muted">Não consegui carregar o draft agora.</p>`; };
  if (!st.info) {
    app.innerHTML = `${txTabs("draft", lg)}<p class="muted">Carregando…</p>`;
    try { st.info = await load(`${dir}/next`); } catch (e) { return fail(); }
    if (lost()) return;
  }
  const { years, year: next, prospects } = st.info;
  const last = years.at(-1);
  const y = (years.includes(+year) || (+year === next && prospects.length)) ? +year : last;
  const isNext = y === next;
  if (!isNext && !st.years[y]) {
    try { st.years[y] = await load(`${dir}/${y}`); } catch (e) { return fail(); }
    if (lost()) return;
  }
  const tm = teamMap(lg), cm = teamMap("cfb");
  const cur = !isNext && tm[team] ? team : "all";
  const opt = (v, label, on) => `<option value="${esc(v)}" ${String(v) === String(on) ? "selected" : ""}>${esc(label)}</option>`;
  const teams = [...allTeams(lg)].sort((a, b) => a.name.localeCompare(b.name));
  const poss = isNext ? [...new Set(prospects.map((p) => p[3]))].filter(Boolean).sort() : [];
  if (!poss.includes(st.pos)) st.pos = "all";
  const rows = isNext ? prospects.filter((p) => st.pos === "all" || p[3] === st.pos) : st.years[y].filter((p) => (cur === "all" ? p[0] === st.round : p[2] === cur));

  const who = (at, id, name, pos, cid, college) => {
    const school = cm[cid]?.short || college || "";
    return `${shot(at, id, name)}<span class="tx-who"><b>${id ? `<a href="${playerHref(at, id)}">${esc(name)}</a>` : esc(name || "—")}</b>
      <span class="muted small dr-sub">${esc(pos || "")}${school ? `${pos ? " · " : ""}${cid ? img(`https://a.espncdn.com/i/teamlogos/ncaa/500/${encodeURIComponent(cid)}.png`) : ""}${cm[cid] && lg === "nfl" ? `<a href="#/time/cfb/${esc(cid)}">${esc(school)}</a>` : esc(school)}` : ""}</span></span>`;
  };
  const pick = ([, n, t, from, comp, ...p]) => `<div class="tx-row"><span class="dr-n">${n}</span>${who(lg, ...p)}
    ${comp ? '<span class="tx-label" title="Pick compensatória">Comp.</span>' : ""}<span class="dr-to">${tm[from] ? `${txLogo(tm[from], lg)}<i aria-label="trocada para">▸</i>` : ""}${tm[t] ? txLogo(tm[t], lg) : ""}</span></div>`;
  const card = (html) => `<div class="card tx-day dr-list">${html}</div>`;
  const byRound = () => [...new Set(rows.map((r) => r[0]))].map((r) => `<h3 class="day">${r}ª rodada</h3>${card(rows.filter((x) => x[0] === r).map(pick).join(""))}`).join("");

  app.innerHTML = `${txTabs("draft", lg)}
    <div class="tx-filters">
      <select id="dr-year" aria-label="Ano">${prospects.length ? opt(next, `${next}: prospects`, y) : ""}${[...years].reverse().map((v) => opt(v, v, y)).join("")}</select>
      ${isNext ? `<select id="dr-pos" aria-label="Posição">${opt("all", "Todas as posições", st.pos)}${poss.map((v) => opt(v, v, st.pos)).join("")}</select>`
    : `<select id="dr-team" aria-label="Time">${opt("all", "Todos os times", cur)}${teams.map((t) => opt(t.id, t.name, cur)).join("")}</select>`}
    </div>
    ${isNext || cur !== "all" ? "" : `<div class="seg dr-rounds">${[...new Set(st.years[y].map((p) => p[0]))].map((r, _, all) => `<button type="button" data-r="${r}" class="${r === st.round ? "on" : ""}" aria-label="${r}ª rodada">${all.length > 3 ? `R${r}` : `${r}ª rodada`}</button>`).join("")}</div>`}
    ${isNext ? card(rows.map(([n, ...p]) => `<div class="tx-row"><span class="dr-n">${n}</span>${who(lg === "nfl" ? "cfb" : lg, ...p)}</div>`).join(""))
    : cur === "all" ? card(rows.map(pick).join("")) : byRound() || '<p class="muted">Sem picks nesse ano.</p>'}`;

  const go = (yy, t) => { location.hash = `${txHref("draft", lg)}/${yy}${t && t !== "all" ? `/${t}` : ""}`; };
  document.getElementById("dr-year").addEventListener("change", (e) => go(e.target.value, cur));
  document.getElementById("dr-team")?.addEventListener("change", (e) => go(y, e.target.value));
  document.getElementById("dr-pos")?.addEventListener("change", (e) => { st.pos = e.target.value; renderDraft(lg, y); });
  app.querySelectorAll(".dr-rounds button").forEach((x) => x.addEventListener("click", () => { st.round = +x.dataset.r; renderDraft(lg, y); }));
}
