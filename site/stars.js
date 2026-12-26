/* Destaques: os melhores números de cada jogador com a posição dele na liga, e o quadro com os destaques dos dois times no resumo do jogo. */
"use strict";

// posição na liga: só entre quem tem o mínimo de jogos ou tentativas, como na aba Estatísticas
const starRanks = new WeakMap(); // lista de jogadores -> { estatística: valores do melhor para o pior }
function leagueRank(lg, p, k) {
  const ps = state.players[lg], K = kit(lg);
  if (!ps || !p[k]) return null;
  const b = K.boards.flatMap((g) => g.items).find((x) => x.k === k) || { k }, ok = boardOk(b, lg);
  if (!ok(p)) return null;
  if (!starRanks.has(ps)) starRanks.set(ps, {});
  const all = starRanks.get(ps), dir = K.lower.has(k) ? 1 : -1;
  all[k] = all[k] || ps.filter(ok).map((q) => q[k]).sort((x, y) => dir * (x - y));
  return all[k].indexOf(p[k]) + 1 || null;
}

const RANK_MAX = 100; // daí para baixo a posição não diz nada e não aparece
// O número principal do jogador e os outros em que ele está mais bem colocado, na ordem de kit.marks
function starMarks(lg, p, n = 3) {
  const { main, list } = kit(lg).marks(p);
  const all = list.filter(([k]) => p[k] > 0).map(([k, text], i) => { const r = k === "gp" ? null : leagueRank(lg, p, k); return { i, k, text, r: r <= RANK_MAX ? r : null }; });
  const best = [...all].sort((a, b) => (b.k === main) - (a.k === main) || (a.r || 1e6) - (b.r || 1e6) || a.i - b.i);
  return best.slice(0, n).sort((a, b) => a.i - b.i);
}
const marksHTML = (lg, p, n) => starMarks(lg, p, n).map((m) => `<span class="mark">${esc(m.text)}${m.r ? ` <span class="rk${m.r <= 10 ? " best" : ""}">(${m.r}º)</span>` : ""}</span>`).join(", ");

// ------------------------------------------------------------------ quadro do resumo do jogo
const starRow = (lg, p, game, marks) => `<a class="top-row" href="${playerHref(lg, p.id)}"><img class="shot" src="${headshot(lg, esc(p.id))}" alt="" data-n="${esc(p.n)}" loading="lazy" onerror="photoFail(this)">
    <span class="top-name"><span><b>${esc(p.n)}</b>${p.p ? ` <span class="muted small">${esc(p.p)}</span>` : ""}</span>${game ? `<span class="star-game">${esc(game)}</span>` : ""}${marks ? `<span class="star-marks">${marks}</span>` : ""}</span></a>`;
function starsHTML(d, lg, teams, pre) {
  const K = kit(lg), players = state.players[lg] || [], byId = new Map(players.map((p) => [String(p.id), p]));
  const cols = (rows) => {
    const html = teams.map((t, i) => (rows[i].length ? `<div class="card gl"><div class="gl-head">${img(t.logos?.[0]?.href || t.logo)}<b>${esc(shortName(lg, { id: String(t.id), name: t.shortDisplayName, abbr: t.abbreviation }))}</b></div>${rows[i].join("")}</div>` : "")).join("");
    return html && `<div class="grid two stars">${html}</div>`;
  };
  const season = cols(teams.map((t) => K.highlights(players, String(t.id)).slice(0, 2).flatMap(([, xs], i) => xs.slice(0, i ? 2 : 3)).map(([p]) => starRow(lg, p, "", marksHTML(lg, p)))));
  const game = pre ? "" : cols(teams.map((t) => K.performers(d, String(t.id), byId).map((x) => {
    const p = byId.get(x.id);
    return starRow(lg, { id: x.id, n: x.n, p: p?.p }, x.line, p ? marksHTML(lg, p, 2) : "");
  })));
  if (!season && !game) return "";
  const views = [["jogo", "No jogo", game], ["temporada", "Na temporada", season]].filter((v) => v[2]);
  const on = views.some(([k]) => k === state.starsView) ? state.starsView : views[0][0];
  return `<details class="sec" open><summary><h2>Destaques</h2></summary>
    ${views.length > 1 ? `<div class="seg fill">${views.map(([k, name]) => `<button type="button" data-stars="${k}" class="${k === on ? "on" : ""}" aria-pressed="${k === on}">${name}</button>`).join("")}</div>` : ""}
    ${views.map(([k, , html]) => `<div data-stars-view="${k}"${k === on ? "" : " hidden"}>${html}</div>`).join("")}</details>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-stars]");
  if (!b) return;
  const k = (state.starsView = b.dataset.stars), sec = b.closest("details");
  sec.querySelectorAll("[data-stars]").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
  sec.querySelectorAll("[data-stars-view]").forEach((x) => (x.hidden = x.dataset.starsView !== k));
});
