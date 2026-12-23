/* Retrospectiva do time (#/time/<liga>/<id>/retrospectiva): melhor jogo, maior virada, destaques e a campanha semana a semana.
   Só existe quando a temporada do time acabou; retroReady() diz isso. Os jogos vêm do calendário (games.js), sem pedir nada à ESPN;
   só a maior virada precisa das pontuações, e baixa o mínimo de jogos possível (ver biggestComeback). */
"use strict";

const retroHref = (lg, id) => `#/time/${lg}/${encodeURIComponent(id)}/retrospectiva`;
const isPostGame = (lg, g) => g.season === 3 || /^(Wild Card|Divisional|Super Bowl|Bowls e playoff)$/.test(g.week || "") || (lg === "nfl" && g.week === "Finais de conferência");
const isTitleGame = (lg, g) => (lg === "nfl" ? g.week === "Super Bowl" || /Super Bowl/.test(g.note || "") : /National Championship/i.test(g.note || ""));

// Jogos do time na temporada, do ponto de vista dele: [{ g, me, op, margin, res: "V" | "D" | "E", post }]
function retroGames(lg, id) {
  return leagueGames(lg).filter((g) => g.week !== "Pré-temporada" && g.season !== 1 && g.teams.some((t) => t.id === id)).map((g) => {
    const me = g.teams.find((t) => t.id === id), op = g.teams.find((t) => t.id !== id), margin = me.score - op.score;
    return { g, me, op, margin, res: margin > 0 ? "V" : margin < 0 ? "D" : "E", post: isPostGame(lg, g) };
  });
}

// A temporada do time acabou? Quem ganhou no mata-mata e espera o próximo adversário ainda não acabou.
function retroReady(lg, id) {
  if (!schedule.base[lg]) return false;
  const all = retroGames(lg, id), last = all[all.length - 1];
  if (!last || all.some((x) => x.g.state !== "post")) return false;
  if (last.post) return last.res === "D" || isTitleGame(lg, last.g) || (lg === "cfb" && !/Playoff/i.test(last.g.note || ""));
  const t = teamMap(lg)[id];
  if (lg === "nfl") return t?.clincher === "e" || (!!t?.seed && +t.seed > 7 && leagueGames(lg).every((g) => !/^Semana/.test(g.week || "") || g.state === "post"));
  return leagueGames(lg).some((g) => isPostGame(lg, g) && g.teams.every(isKnown)); // bowls já definidos, e o time ficou fora
}

const recordOf = (xs) => {
  const n = (r) => xs.filter((x) => x.res === r).length;
  return `${n("V")}-${n("D")}${n("E") ? `-${n("E")}` : ""}`;
};

// Como a temporada terminou, em uma linha
function retroEnding(lg, games) {
  const last = games[games.length - 1], note = gameNote(last.g), won = last.res === "V";
  if (!last.post) return lg === "nfl" ? "Fora dos playoffs" : "Sem bowl";
  if (lg === "nfl") {
    if (isTitleGame(lg, last.g)) return won ? `Campeão do ${note || "Super Bowl"}` : `Vice-campeão do ${note || "Super Bowl"}`;
    return { "Wild Card": "Eliminado no Wild Card", Divisional: "Eliminado no Divisional" }[last.g.week] || `Eliminado na final da ${/AFC/.test(note) ? "AFC" : "NFC"}`;
  }
  if (isTitleGame(lg, last.g)) return won ? "Campeão nacional" : "Vice-campeão nacional";
  if (/Playoff/i.test(note)) return `Eliminado ${/First Round/i.test(note) ? "na 1ª rodada" : /Quarterfinal/i.test(note) ? "nas quartas" : "na semifinal"} do playoff`;
  return `${won ? "Venceu" : "Perdeu"} o ${note || "bowl"}`;
}

// Melhor jogo: a vitória que mais pesa, pela força do adversário, pela diferença no placar e pelo mata-mata
function bestGame(lg, games) {
  const tm = teamMap(lg);
  const strength = (x) => {
    const [w, l, t] = String(tm[x.op.id]?.record || "0-1").split("-").map(Number); // fora da tabela = adversário de divisão inferior
    return (w + (t || 0) / 2) / Math.max(1, w + l + (t || 0));
  };
  const weight = (x) => strength(x) * 40 + Math.min(x.margin, 24) + (x.post ? 10 : 0) + (isTitleGame(lg, x.g) ? 100 : 0);
  return games.filter((x) => x.res === "V").sort((a, b) => weight(b) - weight(a))[0];
}

// ------------------------------------------------------------------ maior virada
// O placar por quarto dá o máximo que o time pode ter ficado atrás: os pontos do adversário até o fim do quarto
// menos os do time até o começo dele. Baixa os jogos do maior máximo para o menor e para quando nenhum pode superar o já achado.
function maxDeficit(x) {
  let top = 0, me = 0, op = 0;
  for (let q = 0; q < Math.max(x.me.ls.length, x.op.ls.length); q++) {
    op += +x.op.ls[q] || 0;
    top = Math.max(top, op - me);
    me += +x.me.ls[q] || 0;
  }
  return top;
}
// jogo encerrado não muda: o que já foi visto fica no aparelho
const deficitCache = JSON.parse(localStorage.getItem("retroDeficits") || "{}");
async function gameDeficit(lg, x) {
  const key = `${x.g.id}:${x.me.id}`;
  if (deficitCache[key]) return deficitCache[key];
  const d = await espn(`${ESPN_SITE}/${lg === "cfb" ? "college-football" : "nfl"}/summary?event=${encodeURIComponent(x.g.id)}`);
  const home = x.me.homeAway === "home", worst = { by: 0 };
  for (const p of d.scoringPlays || []) {
    const [me, op] = home ? [p.homeScore, p.awayScore] : [p.awayScore, p.homeScore];
    if (op - me > worst.by) Object.assign(worst, { by: op - me, me, op, q: p.period?.number || 1, clock: p.clock?.displayValue || "" });
  }
  // a menor chance de vitória; na prorrogação do college a da ESPN é errada
  const plays = new Map((d.drives?.previous || []).flatMap((dr) => dr.plays || []).map((p) => [p.id, p.period?.number || 1]));
  const wp = (d.winprobability || []).filter((w) => lg === "nfl" || (plays.get(w.playId) || 1) <= 4).map((w) => (home ? w.homeWinPercentage : 1 - w.homeWinPercentage - (w.tiePercentage || 0)));
  if (wp.length) worst.wp = Math.min(...wp);
  deficitCache[key] = worst;
  try { localStorage.setItem("retroDeficits", JSON.stringify(deficitCache)); } catch { /* sem espaço: baixa de novo na próxima vez */ }
  return worst;
}
async function biggestComeback(lg, games) {
  const wins = games.filter((x) => x.res === "V").map((x) => ({ x, max: maxDeficit(x) })).filter((w) => w.max > 0).sort((a, b) => b.max - a.max);
  let best = null;
  for (const { x, max } of wins) {
    if (best && best.by >= max) break;
    const d = await gameDeficit(lg, x);
    if (d.by > (best?.by || 0)) best = { ...d, x };
  }
  return best;
}
function comebackHTML(lg, c) {
  if (!c) return '<p class="retro-note muted">O time não virou nenhum jogo.</p>';
  const when = c.q > 4 ? "na prorrogação" : `no ${c.q}º quarto${c.clock ? ` (${esc(c.clock)})` : ""}`;
  const pc = Math.round(c.wp * 100);
  return `<div class="gl-list">${gameRow(lg, c.x.g, true)}</div>
    <p class="retro-note">Perdia por <b>${c.me}-${c.op}</b> ${when}.${c.wp != null && pc <= 30 ? ` Chegou a ter <b>${pc < 1 ? "menos de 1" : pc}%</b> de chance de vitória.` : ""}</p>`;
}

// ------------------------------------------------------------------ campanha semana a semana
function seasonRows(lg, games) {
  const top = Math.max(...games.map((x) => Math.abs(x.margin)), 1);
  const weekNo = (x) => +(/^Semana (\d+)$/.exec(x.g.week || "") || [])[1] || 0;
  let sofar = [], prev = 0, post = false;
  return games.map((x) => {
    const n = weekNo(x);
    let bye = "";
    if (n) { for (let w = prev + 1; prev && w < n; w++) bye += `<div class="rw rw-bye"><span class="rw-w">S${w}</span><span>Folga</span></div>`; prev = n; }
    if (lg === "nfl" && x.post && !post) { sofar = []; post = true; } // na NFL, os playoffs têm campanha própria
    sofar.push(x);
    const label = n ? `S${n}` : lg === "nfl" ? { "Wild Card": "WC", Divisional: "DIV", "Super Bowl": "SB" }[x.g.week] || "CONF" : x.post ? (/Playoff/i.test(x.g.note || "") ? "CFP" : "Bowl") : "Final";
    const neutral = isTitleGame(lg, x.g) || (lg === "cfb" && (x.g.week === "Finais de conferência" || (x.post && !/First Round/i.test(x.g.note || ""))));
    const where = neutral ? "x" : x.me.homeAway === "home" ? "vs" : "@";
    const width = (Math.abs(x.margin) / top) * 50;
    return `${bye}<a class="rw" href="${gameHref(lg, x.g.id)}">
      <span class="rw-w">${label}</span>
      <span class="rw-op"><span class="muted">${where}</span>${img(x.op.logo)}<span>${esc(shortName(lg, x.op))}</span></span>
      <span class="rw-bar" aria-hidden="true"><i class="${x.res}" style="width:${width.toFixed(1)}%"></i></span>
      <span class="rw-sc"><b class="${x.res}">${x.res}</b><span>${esc(x.me.score)}-${esc(x.op.score)}</span></span>
      <span class="rw-rec">${recordOf(sofar)}</span></a>`;
  }).join("");
}

// ------------------------------------------------------------------ página
function longestStreak(games) {
  let best = 0, run = 0;
  games.forEach((x) => { run = x.res === "V" ? run + 1 : 0; best = Math.max(best, run); });
  return best;
}
// Tudo menos o topo; quem chama põe na página e depois chama fillRetro()
function retroHTML(lg, id) {
  const games = retroGames(lg, id).filter((x) => x.g.completed), best = bestGame(lg, games);
  const card = (title, body, key = "") => `<section class="card gl"${key ? ` id="${key}"` : ""}><div class="gl-head"><b>${title}</b></div>${body}</section>`;
  const sum = (k) => games.reduce((a, x) => a + +x[k].score, 0);
  const reg = games.filter((x) => !x.post), post = games.filter((x) => x.post), pf = sum("me"), pa = sum("op");
  const conf = games.find((x) => lg === "cfb" && !x.post && x.res === "V" && /Championship/i.test(x.g.note || ""));
  const t = teamMap(lg)[id];
  const facts = [["Campanha", recordOf(lg === "nfl" ? reg : games)], lg === "nfl" && post.length ? ["Playoffs", recordOf(post)] : null,
    ["Pontos", `${num(pf)}-${num(pa)}`], ["Vitórias seguidas", longestStreak(games)],
    ["Em casa", t.home], ["Fora", t.away]].filter((x) => x?.[1] != null);
  const opRec = best && teamMap(lg)[best.op.id]?.record;
  return `<div class="retro">
    <section class="card retro-sum"><p>${conf ? `Campeão da ${esc(t.conference)} · ` : ""}${esc(retroEnding(lg, games))}</p>
      <div class="retro-facts">${facts.map(([k, v]) => `<div class="fact"><b>${esc(v)}</b><span>${k}</span></div>`).join("")}</div></section>
    <div class="retro-cols"><div>
      ${best ? card("Melhor jogo", `<div class="gl-list">${gameRow(lg, best.g, true)}</div>${opRec ? `<p class="retro-note">O ${esc(shortName(lg, best.op))} fez campanha de <b>${esc(opRec)}</b>.</p>` : ""}<a class="gl-more" href="${gameHref(lg, best.g.id)}">Ver os melhores momentos</a>`) : ""}
      ${best ? card("Maior virada", '<p class="retro-note muted">Carregando…</p>', "retro-back") : ""}
      ${card("Destaques", '<p class="retro-note muted">Carregando…</p>', "retro-stars")}
    </div><div>${card("Campanha", `<div class="rws">${seasonRows(lg, games)}</div>`)}</div></div></div>`;
}
function fillRetro(lg, id) {
  const put = (key, html) => { const el = document.querySelector(`#${key} .retro-note`); if (el) el.outerHTML = html; };
  biggestComeback(lg, retroGames(lg, id).filter((x) => x.g.completed)).then((c) => put("retro-back", comebackHTML(lg, c)))
    .catch(() => put("retro-back", '<p class="retro-note muted">Não consegui carregar a maior virada agora.</p>'));
  loadPlayers(lg).then((ps) => {
    const h = teamHighlights(ps, id);
    const rows = [...h.offense, ...h.defense, h.special].filter(Boolean).map((p) => `<a class="retro-pl" href="${playerHref(lg, p.id)}"><img src="${headshot(lg, esc(p.id))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
      <span><b>${esc(p.n)}</b> <span class="muted small">${esc(p.p || "")}</span><span class="retro-line">${esc(statLine(p))}</span></span></a>`).join("");
    put("retro-stars", rows || '<p class="retro-note muted">Estatísticas indisponíveis.</p>');
  }).catch(() => put("retro-stars", '<p class="retro-note muted">Estatísticas indisponíveis.</p>'));
}
async function renderRetro(lg, id) {
  const here = location.hash, t = teamMap(lg)[id];
  if (!t) { app.innerHTML = '<p class="muted">Time não encontrado.</p>'; return; }
  app.innerHTML = '<p class="muted">Carregando…</p>';
  await loadSchedule();
  if (location.hash !== here) return;
  const back = `#/time/${lg}/${encodeURIComponent(id)}`;
  app.innerHTML = `<div class="retro-head" style="--team:${teamColor(lg, t)}"><a href="${back}" aria-label="Voltar para o time">${icon("left")}</a>${img(t.logo)}<div><h1>${esc(t.name)}</h1><span>Retrospectiva ${esc(state[lg].season)}</span></div></div>
    ${retroReady(lg, id) ? retroHTML(lg, id) : '<p class="muted">A retrospectiva sai quando a temporada do time acabar.</p>'}`;
  if (retroReady(lg, id)) fillRetro(lg, id);
}
// link na página do time, só quando a retrospectiva existe
function fillRetroLink(lg, id) {
  const here = location.hash;
  loadSchedule().then(() => {
    const el = document.getElementById("retro-link");
    if (el && location.hash === here && retroReady(lg, id)) el.innerHTML = `<a class="retro-link" href="${retroHref(lg, id)}">${icon("cup")}<b>Retrospectiva ${esc(state[lg].season)}</b>${icon("right")}</a>`;
  });
}
