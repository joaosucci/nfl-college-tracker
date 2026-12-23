/* Palpites dos playoffs da NFL (#/nfl/palpites): cada conta escolhe quem passa em toda a chave antes do primeiro jogo, e o
   ranking conta os acertos. O serviço (avisos/src/bolao.js) guarda os palpites e só mostra os dos outros depois de fechar.
   picks: quem passa de cada rodada, [[6 do Wild Card], [4 do Divisional], [2 campeões de conferência], [campeão]]. */
"use strict";

const BOLAO_PTS = [1, 2, 4, 8]; // Wild Card, Divisional, final de conferência, Super Bowl
const BOLAO_ALL = 13;
const bolao = { data: null, picks: null, view: null, busy: false, dirty: false, naming: false, msg: "" };
const onBolao = () => location.hash.startsWith("#/nfl/palpites");
const bolaoMe = () => bolao.data?.players.find((p) => p.me);

async function bolaoPost(body = {}) {
  const { me } = conta;
  try { return await conta.post("/bolao", { token: me.token, ...body }); } catch (e) {
    if (e.status === 401) { conta.write("conta", null); conta.msg = "Sua sessão acabou. Entre de novo."; }
    throw e;
  }
}

// ------------------------------------------------------------------ chave
// seeds de cada conferência; null se a classificação do site ainda não bate com os jogos da ESPN
function bolaoConfs() {
  const confs = state.nfl.conferences.map((c) => ({ abbr: c.abbr, seeds: c.seeds.map((t) => ({ team: t, seed: +t.seed })) }));
  const id = (c, n) => c.seeds.find((t) => t.seed === n)?.team.id;
  const ok = confs.every((c) => id(c, 1) && [[2, 7], [3, 6], [4, 5]].every(([a, b]) => bolao.data.games.some((g) => g.includes(id(c, a)) && g.includes(id(c, b)))));
  return ok ? confs : null;
}
// Tira o que deixou de fazer sentido: no Divisional os confrontos mudam conforme quem passou do Wild Card.
function bolaoPrune(picks, confs) {
  const [wc, div, champs, sb] = picks.map((r) => new Set(r));
  const keep = [[...wc], [], [], []];
  confs.forEach(({ seeds }) => {
    const left = seeds.filter((t) => t.seed === 1 || wc.has(t.team.id)).sort((a, b) => a.seed - b.seed).map((t) => t.team.id);
    if (left.length !== 4) return;
    const won = [[left[0], left[3]], [left[1], left[2]]].map((g) => g.filter((id) => div.has(id))).filter((w) => w.length === 1).flat();
    keep[1].push(...won);
    if (won.length === 2) keep[2].push(...won.filter((id) => champs.has(id)).slice(0, 1));
  });
  if (keep[2].length === 2) keep[3] = keep[2].filter((id) => sb.has(id)).slice(0, 1);
  return keep;
}
// quantas rodadas cada time já passou (a folga do seed 1 conta como o Wild Card) e quem já perdeu
function bolaoResults() {
  const passed = {}, out = new Set();
  state.nfl.conferences.forEach((c) => c.seeds.forEach((t) => { passed[t.id] = +t.seed === 1 ? 1 : 0; }));
  (state.nfl.playoffGames || []).forEach((g) => {
    const w = winnerId(g);
    if (!w) return;
    g.teams.forEach((t) => { if (t.id === w) passed[w]++; else out.add(t.id); });
  });
  return { passed, out };
}
function bolaoScore(picks, { passed }) {
  const hits = picks.map((r, i) => r.filter((id) => passed[id] > i).length);
  return { hits: hits.reduce((a, b) => a + b, 0), pts: hits.reduce((s, n, i) => s + n * BOLAO_PTS[i], 0) };
}
function bolaoBracket(confs, picks, key, canPick) {
  const { passed, out } = bolaoResults();
  return nflBracketHTML({
    key, confs, points: BOLAO_PTS,
    winner: (a, b, round) => [a, b].map((s) => s.team.id).find((id) => picks[round].includes(id)),
    match: (a, b, round) => {
      const w = a?.team && b?.team ? picks[round].find((id) => id === a.team.id || id === b.team.id) : null;
      const side = (s) => {
        if (!s?.team) return s;
        const { id } = s.team, on = w === id;
        const mark = !on || canPick ? "" : passed[id] > round ? "hit" : out.has(id) ? "miss" : "";
        return { ...s, res: w ? (on ? "win" : "lose") : "", mark, score: { hit: "✓", miss: "✗" }[mark] || "", pick: canPick && a.team && b.team ? `${round}:${id}:${(id === a.team.id ? b : a).team.id}` : "" };
      };
      return { a: side(a), b: side(b), cap: "" };
    },
  });
}

// ------------------------------------------------------------------ gravação
// Cada toque já grava. Um pedido por vez: se a pessoa tocar durante a espera, vai mais um no fim.
async function bolaoSave() {
  bolao.dirty = true;
  if (bolao.busy) return;
  bolao.busy = true;
  try {
    while (bolao.dirty) {
      bolao.dirty = false;
      bolao.msg = "Salvando…";
      bolaoStatus();
      const r = await bolaoPost({ picks: bolao.picks });
      bolao.data = r;
      if (r.refused) { bolao.dirty = false; bolao.picks = bolaoMe()?.picks || null; }
      bolao.msg = r.refused ? "Os palpites já fecharam." : "Salvo";
    }
  } catch { bolao.dirty = true; bolao.msg = "Não salvou. Tentando de novo…"; if (conta.me) setTimeout(() => { if (bolao.dirty) bolaoSave(); }, 5000); }
  bolao.busy = false;
  if (!onBolao()) return;
  if (!conta.me || bolao.data.closed) drawBolao(); else { bolaoStatus(); drawBolaoRank(); }
}
function bolaoStatus() {
  const box = document.getElementById("bolao-status");
  if (box) box.textContent = [`${bolao.picks.flat().length} de ${BOLAO_ALL}`, bolao.msg].filter(Boolean).join(" · ");
}

// ------------------------------------------------------------------ desenho
function bolaoRankHTML() {
  const { players, closed } = bolao.data, tm = teamMap("nfl"), results = bolaoResults();
  if (!players.length) return "";
  const rows = players.map((p) => ({ p, ...(closed ? bolaoScore(p.picks, results) : { pts: 0, hits: 0 }) }));
  if (closed) rows.sort((a, b) => b.pts - a.pts || b.hits - a.hits || a.p.name.localeCompare(b.p.name));
  const name = (p) => (p.me && bolao.naming
    ? `<form data-bolao-name><input class="btn" name="name" maxlength="20" value="${esc(p.name)}" aria-label="Seu nome no ranking" autocomplete="off" required><button class="btn primary">Salvar</button></form>`
    : `${closed ? `<button type="button" class="bolao-who" data-bolao-view="${p.id}" aria-pressed="${p.id === bolao.view}">${esc(p.name)}</button>` : esc(p.name)}${p.me ? '<button type="button" class="bolao-edit" data-bolao-edit aria-label="Mudar seu nome no ranking" title="Mudar nome">✎</button>' : ""}`);
  if (!closed) {
    return `<h2>Quem já palpitou</h2><table class="odds-tbl bolao"><tbody>${rows.map(({ p }) => `<tr class="${p.me ? "me" : ""}"><td class="l">${name(p)}</td><td>${p.n} de ${BOLAO_ALL}</td></tr>`).join("")}</tbody></table>`;
  }
  const champ = (p) => { const id = p.picks[3][0]; return tm[id] ? `<span class="${results.out.has(id) ? "gone" : ""}">${img(tm[id].logo, tm[id].abbr)}</span>` : "—"; };
  return `<h2>Ranking</h2><table class="odds-tbl bolao"><thead><tr><th>#</th><th class="l">Nome</th><th>Campeão</th><th>Acertos</th><th>Pontos</th></tr></thead><tbody>${rows
    .map((r) => `<tr class="${r.p.me ? "me" : ""}${r.p.id === bolao.view ? " on" : ""}"><td>${rows.findIndex((x) => x.pts === r.pts && x.hits === r.hits) + 1}</td><td class="l">${name(r.p)}</td><td>${champ(r.p)}</td><td>${r.hits}</td><td><b>${r.pts}</b></td></tr>`).join("")}</tbody></table>`;
}
function drawBolaoRank() {
  const box = document.getElementById("bolao-rank");
  if (box && !(bolao.naming && box.querySelector("form"))) box.innerHTML = bolaoRankHTML();
}
function drawBolaoBracket() {
  const box = document.getElementById("bolao-bracket"), { data } = bolao, confs = bolaoConfs();
  if (!box) return;
  const y = window.scrollY;
  box.style.minHeight = `${box.offsetHeight}px`; // sem isto a página encolhe e a rolagem pula
  if (!confs) box.innerHTML = '<p class="muted">Esperando a classificação final.</p>';
  else if (data.closed) {
    const p = data.players.find((x) => x.id === bolao.view);
    box.innerHTML = p ? `<h2>${p.me ? "Sua chave" : `Chave de ${esc(p.name)}`}</h2>${bolaoBracket(confs, bolaoPrune(p.picks, confs), `bolao-${data.season}`, false)}` : "";
  } else {
    bolao.picks = bolaoPrune(bolao.picks || [[], [], [], []], confs);
    box.innerHTML = bolaoBracket(confs, bolao.picks, `bolao-${data.season}`, true);
    bolaoStatus();
  }
  bindBrackets(box);
  box.style.minHeight = "";
  window.scrollTo(0, y);
}
const BOLAO_LOGIN = '<div id="conta"></div>';
function drawBolao() {
  const { data } = bolao, tabs = nflPostTabs("palpites");
  if (!conta.me) {
    app.innerHTML = `${tabs}<h2>Palpites dos playoffs</h2>${conta.on ? `<p>Entre para palpitar quem vence cada jogo e disputar o ranking.</p>${BOLAO_LOGIN}` : '<p class="muted">Sem conexão com o serviço de palpites. Tente de novo daqui a pouco.</p>'}`;
    paintConta();
    return;
  }
  // a temporada do site pode virar antes da do serviço
  if ((!data.open && !data.closed) || String(data.season) !== String(state.nfl.season)) {
    const last = leagueGames("nfl").filter((g) => /^2-/.test(g.k || "")).map((g) => g.date).sort().pop();
    app.innerHTML = `${tabs}<h2>Palpites dos playoffs</h2><p>Abrem quando os 14 times estiverem definidos${last && new Date(last) > new Date() ? `, depois dos jogos de ${esc(shortDay(dayOf(last)))}` : ""}, e fecham no primeiro jogo do Wild Card.</p><a class="btn" href="#/nfl/simulador">Abrir o simulador</a>`;
    return;
  }
  if (data.closed) {
    if (!data.players.some((p) => p.id === bolao.view)) bolao.view = (bolaoMe() || data.players[0])?.id ?? null;
    app.innerHTML = `${tabs}${data.players.length ? "" : '<p class="muted">Ninguém palpitou nesta temporada.</p>'}<div id="bolao-rank"></div><div id="bolao-bracket"></div>`;
  } else {
    const when = data.tbd ? shortDay(dayOf(data.lock)) : fmtDate(data.lock).replace(".", "");
    app.innerHTML = `${tabs}<div class="bolao-top"><b>Fecha ${esc(when)}</b><span id="bolao-status" role="status"></span></div><div id="bolao-bracket"></div><div id="bolao-rank"></div>`;
  }
  drawBolaoBracket();
  drawBolaoRank();
}
async function renderBolao() {
  const here = location.hash;
  app.innerHTML = `${nflPostTabs("palpites")}<p class="muted">Carregando…</p>`;
  bolao.naming = false;
  await Promise.all([contaReady, loadSchedule()]);
  if (conta.me) {
    try {
      if (!conta.url) throw new Error("sem serviço");
      // com um toque ainda por gravar, vale o que está neste aparelho
      if (!bolao.busy && !bolao.dirty) {
        const r = await bolaoPost();
        if (!bolao.busy && !bolao.dirty) { bolao.data = r; bolao.picks = bolaoMe()?.picks || null; bolao.msg = ""; }
      }
    } catch {
      if (conta.me) {
        if (location.hash === here) app.innerHTML = `${nflPostTabs("palpites")}<p class="muted">Sem conexão com o serviço de palpites. Tente de novo daqui a pouco.</p>`;
        return;
      }
    }
  }
  if (location.hash === here) drawBolao();
}
// placar novo com a página aberta: refaz os pontos, sem fechar o que a pessoa está digitando
function updateBolao() {
  if (!conta.me || !bolao.data?.closed || bolao.naming || !document.getElementById("bolao-rank")) return;
  drawBolaoRank();
  drawBolaoBracket();
}

app.addEventListener("click", (e) => {
  if (!onBolao()) return;
  const pick = e.target.closest("[data-pick]");
  if (pick) {
    if (Date.now() >= bolao.data.lock) { renderBolao(); return; }
    const [round, id, other] = pick.dataset.pick.split(":"), had = bolao.picks[round].includes(id);
    bolao.picks = bolao.picks.map((r, i) => (i < round ? r : r.filter((x) => x !== other && (x !== id || (i > round && !had)))));
    if (!had) bolao.picks[round].push(id);
    drawBolaoBracket();
    bolaoSave();
    return;
  }
  const view = e.target.closest("[data-bolao-view]");
  if (view) { bolao.view = +view.dataset.bolaoView; drawBolaoRank(); drawBolaoBracket(); return; }
  if (e.target.closest("[data-bolao-edit]")) {
    bolao.naming = true;
    drawBolaoRank();
    app.querySelector("[data-bolao-name] input").select();
  }
});
app.addEventListener("submit", async (e) => {
  if (!e.target.matches("[data-bolao-name]")) return;
  e.preventDefault();
  const button = e.target.querySelector("button");
  button.disabled = true;
  try {
    const r = await bolaoPost({ name: e.target.elements.name.value });
    bolao.data = r;
    bolao.naming = false;
    app.querySelector("[data-bolao-name]")?.remove();
    drawBolaoRank();
  } catch { if (conta.me) { button.disabled = false; button.textContent = "Tentar de novo"; } else drawBolao(); }
});
// entrou ou trocou de conta com a página aberta
document.addEventListener("conta", () => { Object.assign(bolao, { data: null, picks: null, view: null, dirty: false, msg: "" }); if (onBolao()) renderBolao(); });
