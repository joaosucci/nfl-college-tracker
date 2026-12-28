/* Estatísticas: líderes, ranking dos times e power ranking. */
"use strict";

// ------------------------------------------------------------------ Estatísticas (líderes da liga)
// m: estatística secundária. Com 3 ou mais secundárias o grupo ganha "Mostrar mais";
// com menos, elas aparecem menores logo abaixo das principais.
const BOARD_GROUPS = [
  { g: "Passe", items: [
    { k: "pyd", label: "Jardas passadas" },
    { k: "rtg", label: "Passer rating", min: (p, lg, games) => (p.att || 0) >= (lg === "nfl" ? 14 : 15) * Math.max(1, games) },
    { k: "ptd", label: "Touchdowns de passe", m: 1 },
    { k: "int", label: "Interceptações lançadas", m: 1 },
    { k: "cmp", label: "Passes completos", m: 1 },
  ] },
  { g: "Corrida", items: [
    { k: "ryd", label: "Jardas corridas" },
    { k: "rtd", label: "Touchdowns corridos" },
    { k: "car", label: "Corridas", m: 1 },
  ] },
  { g: "Recepção", items: [
    { k: "recyd", label: "Jardas recebidas" },
    { k: "rec", label: "Recepções" },
    { k: "rectd", label: "Touchdowns recebidos", m: 1 },
  ] },
  { g: "Pontuação", items: [
    { k: "td", label: "Touchdowns totais" },
    { k: "pts", label: "Pontos marcados (sem conversões de 2)" },
  ] },
  { g: "Fumbles", items: [
    { k: "ff", label: "Forced fumbles", only: (p) => isDefPos(p.p) || (p.tkl || 0) > 10 },
    { k: "fum", label: "Fumbles (ataque)" },
    { k: "fl", label: "Fumbles lost", m: 1 },
  ] },
  { g: "Defesa", items: [
    { k: "sacks", label: "Sacks" },
    { k: "tkl", label: "Tackles" },
    { k: "dint", label: "Interceptações" },
    { k: "tfl", label: "Tackles for loss", m: 1 },
    { k: "pd", label: "Passes defended", m: 1 },
    { k: "dinttd", label: "Pick-six", m: 1 },
  ] },
  { g: "Special teams", items: [
    { k: "fgm", label: "Field goals convertidos" },
    { k: "pavg", label: "Média de punt", min: (p) => (p.punts || 0) >= 20 },
    { k: "fglong", label: "Field goal mais longo", m: 1 },
    { k: "fg50", label: "Field goals de 50+ jardas", m: 1 },
    { k: "pin20", label: "Punts inside the 20", m: 1 },
    { k: "kryd", label: "Jardas em kick return", m: 1 },
    { k: "pryd", label: "Jardas em punt return", m: 1 },
  ] },
];
const SIDE = {
  Ataque: ["Passe", "Corrida", "Recepção", "Pontuação", "Fumbles"],
  Defesa: ["Defesa"],
  "Special teams": ["Special teams"],
};

// Topo da aba Estatísticas da liga: botão do menu lateral (telas estreitas) e Jogadores/Times. extra: o que vier depois.
function statsHead(lg, on, extra = "") {
  return `<div class="stats-top">
      <button type="button" class="stats-burger" data-lg="${lg}" aria-label="Lista de estatísticas" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
      ${subTabs(on, [["jogadores", "Jogadores", `#/estatisticas/${lg}`], ["times", "Times", `#/estatisticas/${lg}/times`], ...(LEAGUES[lg].has.advanced ? [["eficiencia", "Eficiência", `#/estatisticas/${lg}/eficiencia`]] : [])])}
      ${extra}
    </div>`;
}
// "min" recebe quantos jogos o time já fez: o mínimo oficial de passes é por jogo do time (14 na NFL, 15 no college)
const boardOk = (b, lg) => {
  const games = Object.fromEntries(allTeams(lg).map((t) => [t.id, LEAGUES[lg].cup ? 6 : String(t.record || "").split("-").reduce((a, x) => a + (+x || 0), 0)])); // copa: o mínimo é o da fase de grupos, porque cada time joga um número diferente
  return (p) => p[b.k] && (!b.min || b.min(p, lg, games[p.t] || 0)) && (!b.only || b.only(p));
};
// lista de estatísticas de um lado (Ataque, Defesa, Special teams), com os subtítulos das categorias
const sideLinksHTML = (lg, side, items = () => true) => kit(lg).side[side].map((gname) => {
  const list = kit(lg).boards.find((x) => x.g === gname).items.filter(items);
  return list.length ? `${gname === side ? "" : `<div class="side-sub">${esc(gname)}</div>`}${list.map((b) => `<a href="#/estatisticas/${lg}/${b.k}" data-k="${b.k}">${esc(b.label)}</a>`).join("")}` : "";
}).join("");
const statsMenuHTML = (lg) => Object.keys(kit(lg).side).map((side) => `<details class="side-group" open><summary>${esc(side)}</summary>${sideLinksHTML(lg, side)}</details>`).join("");
// leva até o quadro da estatística, abrindo o que estiver recolhido. Devolve false se a página não tem o quadro
function jumpToBoard(k) {
  const el = document.getElementById(`board-${k}`);
  if (!el) return false;
  el.open = true;
  const grp = el.closest("details.bgroup");
  if (grp) grp.open = true;
  const more = el.closest(".more-boards");
  if (more && more.hidden) more.parentElement.querySelector(".more-btn")?.click();
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 1200);
  return true;
}
// menu que abre pela esquerda, com as estatísticas por categoria
function openStatsDrawer(btn) {
  const lg = btn.dataset.lg;
  const players = state.players[lg];
  const box = document.createElement("div");
  box.className = "drawer";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-label", "Estatísticas");
  // o que a ESPN não informa para esta liga fica de fora
  box.innerHTML = `<div class="modal-head"><h3>Estatísticas · ${LG_NAME[lg]}</h3><button type="button" class="x" aria-label="Fechar">×</button></div>
    <div class="seg drawer-tabs">${Object.keys(kit(lg).side).map((side) => `<button type="button" data-side="${esc(side)}">${esc(side)}</button>`).join("")}</div>
    <nav class="drawer-body"></nav>`;
  const body = box.querySelector(".drawer-body");
  const showSide = (side) => {
    state.statsSide = side;
    box.querySelectorAll(".drawer-tabs button").forEach((b) => { b.classList.toggle("on", b.dataset.side === side); b.setAttribute("aria-pressed", b.dataset.side === side); });
    body.innerHTML = sideLinksHTML(lg, side, (b) => !players || players.some(boardOk(b, lg)));
    body.scrollTop = 0;
  };
  box.querySelectorAll(".drawer-tabs button").forEach((b) => b.addEventListener("click", () => showSide(b.dataset.side)));
  showSide(kit(lg).side[state.statsSide] ? state.statsSide : "Ataque");
  const onKey = (e) => { if (e.key === "Escape") close(); };
  const close = () => {
    undim();
    box.remove();
    document.removeEventListener("keydown", onKey);
    window.removeEventListener("hashchange", close);
  };
  const undim = dimBackground(close);
  document.body.appendChild(box);
  document.addEventListener("keydown", onKey);
  window.addEventListener("hashchange", close);
  box.querySelector(".x").addEventListener("click", () => { close(); btn.focus(); });
  body.addEventListener("click", (e) => {
    const a = e.target.closest("a");
    if (!a) return;
    close();
    if (jumpToBoard(a.dataset.k)) e.preventDefault(); // já está na página; senão o link leva até ela
  });
  box.querySelector(".x").focus({ preventScroll: true });
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest?.(".stats-burger");
  if (btn) openStatsDrawer(btn);
});

async function renderStats() {
  const lg = state.statsLg;
  // sempre abre no top 3; a escolha só continua ao trocar entre NFL e College
  if (!document.getElementById("boards") && !nav.back) state.statsTop = 3;
  app.innerHTML = `${statsHead(lg, "jogadores", `<div class="seg" id="stats-top-n">${[3, 5, 10, 25].map((n) => `<button type="button" data-n="${n}" class="${n === state.statsTop ? "on" : ""}">Top ${n}</button>`).join("")}</div>
      <div class="stats-fold"><button class="btn small" id="open-all">Abrir todas</button><button class="btn small" id="close-all">Recolher todas</button></div>`)}
    <div class="stats-layout"><nav class="side-menu">${statsMenuHTML(lg)}</nav><div id="boards"><p class="muted">Carregando…</p></div></div>`;
  const topBtns = app.querySelectorAll("#stats-top-n button");
  topBtns.forEach((b) => b.addEventListener("click", () => {
    state.statsTop = +b.dataset.n;
    topBtns.forEach((x) => x.classList.toggle("on", x === b));
    if (state.players[lg]) drawBoards(lg);
  }));
  const setAll = (open) => {
    app.querySelectorAll("details.board, details.bgroup").forEach((d) => (d.open = open));
    state.closedBoards = open ? [] : kit(lg).boards.flatMap((g) => g.items.map((b) => b.k));
    state.closedGroups = open ? [] : kit(lg).boards.map((g) => g.g);
  };
  document.getElementById("open-all").addEventListener("click", () => setAll(true));
  document.getElementById("close-all").addEventListener("click", () => setAll(false));
  app.querySelectorAll(".side-menu a").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); jumpToBoard(a.dataset.k); }));

  try { await loadPlayers(lg); } catch (e) {
    document.getElementById("boards").innerHTML = '<p class="muted">Estatísticas indisponíveis.</p>';
    return;
  }
  if (!location.hash.startsWith("#/estatisticas") || state.statsLg !== lg || !document.getElementById("boards")) return;
  drawBoards(lg);
  if (state.statsJump) {
    const k = state.statsJump;
    state.statsJump = null;
    setTimeout(() => jumpToBoard(k), 50);
  }
  if (state.liveAt) updateLiveStats(); // antes disso o placar ainda é o salvo; o init chama quando a ESPN responder
}

function drawBoards(lg) {
  const box = document.getElementById("boards");
  const players = state.players[lg];
  const teams = teamMap(lg);
  const n = state.statsTop;
  const closed = new Set(state.closedBoards || []);
  const board = (b, small) => {
    const list = players.filter(boardOk(b, lg)).sort((x, y) => y[b.k] - x[b.k]).slice(0, n);
    if (!list.length) return "";
    return `<details class="card board${small ? " small" : ""}" id="board-${b.k}" ${closed.has(b.k) ? "" : "open"}><summary><h3>${esc(b.label)}</h3></summary><ol>${list
      .map((p, i) => {
        const t = teams[p.t];
        return `<li><span class="n">${i + 1}</span><a href="${playerHref(lg, p.id)}" tabindex="-1" aria-hidden="true"><img class="shot" src="${headshot(lg, esc(p.id))}" alt="" data-n="${esc(p.n)}" loading="lazy" onerror="photoFail(this)"></a>
          <span class="who"><a href="${playerHref(lg, p.id)}"><b>${esc(p.n)}</b></a><span>${p.p ? `${esc(p.p)} · ` : ""}${t ? `<a href="#/time/${lg}/${esc(t.id)}">${esc(t.short)}</a>` : "—"}</span></span>
          <span class="val${p.live ? " now" : ""}"${p.live ? ' title="Em jogo agora"' : ""}>${esc(kit(lg).val(b, p[b.k]))}</span></li>`;
      })
      .join("")}</ol></details>`;
  };
  const closedGroups = new Set(state.closedGroups || []);
  const moreOpen = (state.moreOpen = state.moreOpen || new Set());
  const html = kit(lg).boards.map((g) => {
    const main = g.items.filter((b) => !b.m).map((b) => board(b)).join("");
    const minorItems = g.items.filter((b) => b.m);
    const useMore = minorItems.length >= 3;
    const minor = minorItems.map((b) => board(b, !useMore)).filter(Boolean);
    if (!main && !minor.length) return "";
    let extra = "";
    if (minor.length && useMore) {
      const on = moreOpen.has(g.g);
      extra = `<div class="more-wrap"><div class="grid boards-grid more-boards" ${on ? "" : "hidden"}>${minor.join("")}</div>
        <button class="btn small more-btn" data-g="${esc(g.g)}">${on ? "Mostrar menos" : `Mostrar mais (${minor.length})`}</button></div>`;
    } else if (minor.length) {
      extra = `<div class="grid boards-grid compact">${minor.join("")}</div>`;
    }
    return `<details class="bgroup" data-g="${esc(g.g)}" ${closedGroups.has(g.g) ? "" : "open"}><summary><h2 class="board-group">${esc(g.g)}</h2></summary>
      ${main ? `<div class="grid boards-grid">${main}</div>` : ""}${extra}</details>`;
  }).join("") || '<p class="muted">Sem jogos nesta temporada ainda.</p>';
  if (box.dataset.lg === lg) {
    const t = document.createElement("template");
    t.innerHTML = html;
    morphChildren(box, t.content);
  } else {
    box.innerHTML = html;
    box.dataset.lg = lg;
  }
  const once = (el) => (el.dataset.bound ? false : (el.dataset.bound = "1"));
  app.querySelectorAll(".more-btn").forEach((btn) => once(btn) && btn.addEventListener("click", () => {
    const more = btn.parentElement.querySelector(".more-boards");
    more.hidden = !more.hidden;
    const k = btn.dataset.g;
    if (more.hidden) moreOpen.delete(k); else moreOpen.add(k);
    btn.textContent = more.hidden ? `Mostrar mais (${more.children.length})` : "Mostrar menos";
  }));
  app.querySelectorAll("details.bgroup").forEach((d) => once(d) && d.addEventListener("toggle", () => {
    const s2 = new Set(state.closedGroups || []);
    if (d.open) s2.delete(d.dataset.g); else s2.add(d.dataset.g);
    state.closedGroups = [...s2];
  }));
  // itens do menu sem quadro (a ESPN não tem esse número para esta liga) ficam apagados
  app.querySelectorAll(".side-menu a").forEach((a) => {
    const has = !!document.getElementById(`board-${a.dataset.k}`);
    a.classList.toggle("off", !has);
    a.title = has ? "" : `A ESPN não informa esse número para ${{ cfb: "o college", bra: "o Brasileirão", pau: "o Paulista", car: "o Carioca", gau: "o Gaúcho", min: "o Mineiro" }[lg] || `a ${LG_NAME[lg]}`}`;
  });
  app.querySelectorAll("details.board").forEach((d) => once(d) && d.addEventListener("toggle", () => {
    const s = new Set(state.closedBoards || []);
    const k = d.id.replace("board-", "");
    if (d.open) s.delete(k); else s.add(k);
    state.closedBoards = [...s];
  }));
}

// ------------------------------------------------------------------ Ranking de ataques e defesas (time inteiro)
const TEAM_COLS = {
  off: [["ppg", "Pontos/jogo", 1], ["ypg", "Jardas/jogo", 1], ["pypg", "Passing yds/jogo", 1], ["rypg", "Rushing yds/jogo", 1], ["ypp", "Yards/play", 1], ["td", "TDs", 1], ["third", "3rd down %", 1], ["to", "Turnovers", -1]],
  def: [["ppg", "Pontos sofridos/jogo", -1], ["ypg", "Jardas/jogo", -1], ["pypg", "Passing yds/jogo", -1], ["rypg", "Rushing yds/jogo", -1], ["ypp", "Yards/play", -1], ["sacks", "Sacks", 1], ["to", "Takeaways", 1], ["third", "3rd down %", -1]],
};
// número de uma coluna: porcentagem, com duas casas, inteiro ou com uma casa
const teamFmt = (k, v) => (v == null ? "—" : ["third", "fgp", "tpp", "ftp", "poss", "pass"].includes(k) ? `${v.toFixed(1).replace(".", ",")}%` : ["ypp", "gpg", "xg"].includes(k) ? v.toFixed(2).replace(".", ",") : ["td", "to", "sacks", "cs", "yc", "rc"].includes(k) ? num(Math.round(v)) : v.toFixed(1).replace(".", ","));
// colunas em que a ESPN tem o número de algum time da liga
function colsOf(lg, side) {
  const all = kit(lg).cols[side], ts = Object.values(state[lg].teamStats || {}), has = all.filter(([k]) => ts.some((v) => v[side]?.[k] != null));
  return kit(lg).soccer && has.length ? has : all;
}
function renderTeamRank(lg) {
  const ts = state[lg].teamStats || {};
  const tm = teamMap(lg);
  const side = state.trSide || "off";
  const cols = colsOf(lg, side);
  const sortK = cols.some(([k]) => k === state.trSort?.[side]) ? state.trSort[side] : cols[0][0];
  const dir = (cols.find((c) => c[0] === sortK) || cols[0])[2];
  const rows = Object.entries(ts).filter(([id]) => tm[id]).map(([id, v]) => ({ t: tm[id], x: v[side] || {} }))
    .filter((r) => r.x[sortK] != null).sort((a, b) => dir * (b.x[sortK] - a.x[sortK]));
  // ranking de cada coluna, para mostrar a posição pequena ao lado do número
  const ranks = {};
  cols.forEach(([k, , d]) => { [...rows].sort((a, b) => d * (b.x[k] - a.x[k])).forEach((r, i) => ((ranks[k] = ranks[k] || {})[r.t.id] = i + 1)); });
  const all = state.trAll || rows.length <= 32;
  const shown = all ? rows : rows.slice(0, 25);
  const n = rows.length;
  const rkCls = (r) => (r <= Math.ceil(n * 0.1) ? "top" : r > n - Math.ceil(n * 0.1) ? "bot" : "");
  app.innerHTML = `${statsHead(lg, "times", `<div class="seg" id="tr-side"><button data-s="off" class="${side === "off" ? "on" : ""}">${kit(lg).colNames[0]}</button><button data-s="def" class="${side === "def" ? "on" : ""}">${kit(lg).colNames[1]}</button></div>`)}
    ${rows.length ? `<div class="scroll"><table class="odds-tbl team-rank"><thead><tr><th>#</th><th class="l">Time</th>${cols.map(([k, label]) => `<th class="sortable ${k === sortK ? "on" : ""}" data-k="${k}">${label}${k === sortK ? " ▾" : ""}</th>`).join("")}</tr></thead><tbody>
      ${shown.map((r, i) => `<tr><td>${i + 1}</td><td class="l">${teamLink(lg, r.t)}</td>${cols.map(([k]) => `<td class="${k === sortK ? "sorted" : ""}">${teamFmt(k, r.x[k])} <span class="rk ${rkCls(ranks[k][r.t.id])}">${ranks[k][r.t.id] ?? ""}º</span></td>`).join("")}</tr>`).join("")}
    </tbody></table></div>
    ${!all ? `<button class="btn small" id="tr-all">Mostrar os ${rows.length} times</button>` : ""}${lg === "cfb" ? '<p class="legend">Turnovers e takeaways: só interceptions.</p>' : ""}`
    : '<p class="muted">As estatísticas dos times ainda não foram baixadas. Elas chegam na próxima atualização da rotina.</p>'}`;
  app.querySelectorAll("#tr-side button").forEach((b) => b.addEventListener("click", () => { state.trSide = b.dataset.s; renderTeamRank(lg); }));
  app.querySelectorAll("th.sortable").forEach((th) => th.addEventListener("click", () => { state.trSort = { ...state.trSort, [side]: th.dataset.k }; renderTeamRank(lg); }));
  document.getElementById("tr-all")?.addEventListener("click", () => { state.trAll = true; renderTeamRank(lg); });
}

// ------------------------------------------------------------------ Power ranking calculado
// Nota própria do site, com pesos fixos e transparentes (z-score de cada item dentro da liga):
const POWER_W = [["diff", "Saldo de pontos por jogo", 0.35], ["ypp", "Saldo de yards/play", 0.2], ["win", "Aproveitamento", 0.15], ["to", "Saldo de turnovers por jogo", 0.1], ["sos", "Força dos adversários já enfrentados", 0.2]];
function powerRows(lg) {
  const ts = state[lg].teamStats || {};
  const odds = state[lg].odds?.teams || {};
  const rows = allTeams(lg).map((t) => {
    const s = ts[t.id];
    if (!s?.off?.g) return null;
    const g = s.off.g;
    const w = +t.wins || 0, l = +t.losses || 0, tie = +t.ties || 0;
    const nTeams = Object.keys(odds).length || 1;
    const sosRank = odds[t.id]?.sos;
    return {
      t, g, o: odds[t.id] || {},
      v: {
        diff: (s.off.ppg ?? 0) - (s.def.ppg ?? 0),
        ypp: (s.off.ypp ?? 0) - (s.def.ypp ?? 0),
        win: w + l + tie ? (w + tie / 2) / (w + l + tie) : 0,
        to: ((s.def.to ?? 0) - (s.off.to ?? 0)) / g,
        sos: sosRank != null ? 1 - sosRank / nTeams : null,
      },
    };
  }).filter(Boolean);
  const z = {};
  POWER_W.forEach(([k]) => {
    const xs = rows.map((r) => r.v[k]).filter((x) => x != null);
    const m = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length || 1)) || 1;
    z[k] = (x) => (x == null ? 0 : (x - m) / sd);
  });
  rows.forEach((r) => (r.score = POWER_W.reduce((a, [k, , w]) => a + w * z[k](r.v[k]), 0)));
  rows.sort((a, b) => b.score - a.score);
  POWER_W.forEach(([k]) => [...rows].sort((a, b) => (b.v[k] ?? -1e9) - (a.v[k] ?? -1e9)).forEach((r, i) => ((r.rk = r.rk || {})[k] = i + 1)));
  return rows;
}
function renderPower(lg) {
  const rows = powerRows(lg);
  const all = state.pwAll || lg === "nfl";
  const shown = all ? rows : rows.slice(0, 25);
  const max = Math.max(...rows.map((r) => Math.abs(r.score)), 1);
  const f1 = (x, d = 1) => (x >= 0 ? "+" : "") + x.toFixed(d).replace(".", ",");
  const nT = Object.keys(state[lg].odds?.teams || {}).length;
  app.innerHTML = `<h1>Power ranking</h1>
    ${rows.length ? `<div class="scroll"><table class="odds-tbl team-rank power"><thead><tr><th>#</th><th class="l">Time</th><th>Campanha</th><th class="l">Nota</th><th>Saldo pts/jogo</th><th>Saldo yds/play</th><th>Saldo TO/jogo</th><th class="two">Dificuldade dos adversários <span>já enfrentados</span></th><th class="two">Dificuldade dos adversários <span>que faltam</span></th><th class="fpi">Rank ESPN FPI</th></tr></thead><tbody>
      ${shown.map((r, i) => {
        const left = r.o.sosLeft, past = r.o.sos;
        const diffRank = r.o.fpiRank != null ? r.o.fpiRank - (i + 1) : null;
        const sosTxt = (x) => (x == null ? "—" : `${x}º <span class="muted small">${x <= nT / 4 ? "difícil" : x > (nT * 3) / 4 ? "fácil" : "média"}</span>`);
        return `<tr><td><b>${i + 1}</b></td><td class="l">${teamLink(lg, r.t)}</td><td>${esc(r.t.record || "")}</td>
          <td class="l"><div class="pw-bar"><span class="${r.score >= 0 ? "pos" : "neg"}" style="width:${(Math.abs(r.score) / max) * 50}%;${r.score >= 0 ? "left:50%" : `right:50%`}"></span></div><span class="small">${f1(r.score, 2)}</span></td>
          <td>${f1(r.v.diff)} <span class="rk">${r.rk.diff}º</span></td><td>${f1(r.v.ypp, 2)} <span class="rk">${r.rk.ypp}º</span></td><td>${f1(r.v.to, 2)} <span class="rk">${r.rk.to}º</span></td>
          <td>${sosTxt(past)}</td><td>${sosTxt(left)}</td><td>${r.o.fpiRank != null ? `${r.o.fpiRank}º${diffRank ? ` <span class="rk">${diffRank > 0 ? "▼" : "▲"}${Math.abs(diffRank)}</span>` : ""}` : "—"}</td></tr>`;
      }).join("")}</tbody></table></div>
      ${!all ? `<button class="btn small" id="pw-all">Mostrar os ${rows.length} times</button>` : ""}`
    : '<p class="muted">As estatísticas dos times ainda não foram baixadas.</p>'}`;
  document.getElementById("pw-all")?.addEventListener("click", () => { state.pwAll = true; renderPower(lg); });
}
