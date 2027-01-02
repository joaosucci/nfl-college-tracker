/* Fantasy da NFL (#/nfl/fantasy): cada conta monta um time com um orçamento, os jogadores pontuam e mudam de preço a cada rodada.
   Preços, pontos e regras vêm de data/fantasy-nfl.json (scripts/fantasy.py); os times e as travas, do serviço (avisos/src/fantasy.js),
   que só mostra o jogador dos outros depois que o jogo dele começa. Nos jogos ao vivo, os pontos são feitos aqui (fantasy-points.js). */
"use strict";

const fan = { data: null, srv: null, at: 0, dataAt: 0, team: null, cap: null, busy: false, dirty: false, naming: false, msg: "", pick: null, code: "" };
const onFan = () => location.hash.startsWith("#/nfl/fantasy");
const FAN_NAMES = { "3-1": "Wild Card", "3-2": "Divisional", "3-3": "Finais de conferência", "3-4": "Super Bowl", "3-5": "Super Bowl" };
const FAN_SHORT = { "3-1": "WC", "3-2": "Div.", "3-3": "Conf.", "3-4": "SB", "3-5": "SB" };
const FAN_EDS = { teste: "Edição de teste", playoffs: "Playoffs" };
const FAN_INJ = { Out: "fora", "Injured Reserve": "lesionado", Questionable: "dúvida", Doubtful: "improvável", Suspension: "suspenso", Cut: "sem time" };
const FAN_WHY = { saldo: "Saldo insuficiente.", trava: "O jogo desse jogador já começou.", fechado: "A rodada já fechou.", time: "Esse jogador saiu da lista." };
const FAN_LEAGUE = { codigo: "Nenhuma liga tem esse código.", nome: "Dê um nome à liga.", ligas: "Você já está em 10 ligas.", cheia: "Essa liga já tem 50 pessoas." };
const fanWeek = (k) => FAN_NAMES[k] || `Semana ${k.slice(2)}`;
const fan1 = (x) => Number(x).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fanCur = () => fan.data.rounds.find((r) => !r.done);
const fanPrice = (r, id) => r.price[id] ?? fan.data.rules.price.min[fan.data.players[id]?.[2]] ?? 0; // quem chegou com a rodada aberta entra no mínimo
const fanCost = (team, r) => Math.round(team.reduce((s, id) => s + (id ? fanPrice(r, id) : 0), 0) * 10) / 10;
// participação nos últimos jogos e o último treino, para ajudar na escolha
const fanUse = (id) => [usageShort(fan.usage, id, fan.data.players[id]?.[2]), practiceText(fan.usage, id, fan.data.players[id]?.[1])].filter(Boolean).map((x) => `<small class="fan-use">${esc(x)}</small>`).join("");
const fanEd = (ed) => fan.srv?.eds.find((e) => e.ed === ed);
const fanMe = () => fanEd(fan.srv?.ed)?.players.find((p) => p.me);
const fanWallet = () => fanMe()?.wallet ?? fan.data.rules.budget;
const fanFits = (slot, pos) => slot === pos || (slot === "FLEX" && ["RB", "WR", "TE"].includes(pos));
const fanStarted = (id) => Date.now() >= (fan.srv?.locks[fan.data.players[id]?.[1]] ?? Infinity);
const fanGames = (k) => leagueGames("nfl").filter((g) => g.k === k);

async function fanPost(body = {}) {
  const { me } = conta;
  try { const r = await conta.post("/fantasy", { token: me.token, ...body }); fan.at = Date.now(); return r; } catch (e) {
    if (e.status === 401) { conta.write("conta", null); conta.msg = "Sua sessão acabou. Entre de novo."; }
    throw e;
  }
}
const fanLoad = async () => { fan.data = await load("fantasy-nfl"); fan.dataAt = Date.now(); };
function fanTake(r) { // o que veio do serviço passa a valer neste aparelho
  fan.srv = r;
  const mine = fanMe()?.rounds[r.k];
  fan.team = mine ? [...mine.team] : fan.data.rules.slots.map(() => null);
  fan.cap = mine?.cap ?? null;
}

// ------------------------------------------------------------------ pontos
// jogos começados que ainda não estão no arquivo
const fanLive = (r) => fanGames(r.k).filter((g) => g.state !== "pre" && !r.games[g.id]);
// { id: pontos } da rodada: os do arquivo e, nos jogos de agora, os do box score
function fanRound(r) {
  const out = Object.assign({}, ...Object.values(r.games));
  fanLive(r).forEach((g) => {
    const d = boxCache[g.id]?.d;
    if (d?.scores) Object.assign(out, fantasyPoints(d.boxscore.players || [], d.scoringPlays || [], d.scores, fan.data.rules.points));
  });
  return out;
}
// escolhas deste aparelho: lista ou campo, e a liga do ranking (id; "" = todos)
const fanPref = (k, v) => { if (v !== undefined) localStorage.setItem(k, v); return localStorage.getItem(k) || ""; };
const fanField = () => fanPref("fanVer") !== "lista";
const fanLeague = () => fan.srv.leagues?.find((l) => String(l.id) === fanPref("fanLiga"));
const fanSum = (t, pts) => Math.round(t.team.reduce((s, id) => s + (pts[id] || 0) * (id && id === t.cap ? fan.data.rules.captain : 1), 0) * 10) / 10;
// baixa os box scores que faltam, só dos jogos em que alguém que aparece na página joga
async function fanFetch() {
  const r = fanCur(), ed = r && fanEd(r.ed);
  if (!ed) return;
  const teams = new Set([...fan.team, ...ed.players.flatMap((p) => p.rounds[r.k]?.team || [])].map((id) => fan.data.players[id]?.[1]));
  await loadBoxes("nfl", fanLive(r).filter((g) => g.teams.some((t) => teams.has(t.id))));
}

// ------------------------------------------------------------------ gravação
// Cada toque já grava. Um pedido por vez: se a pessoa tocar durante a espera, vai mais um no fim.
async function fanSave() {
  fan.dirty = true;
  if (fan.busy) return;
  fan.busy = true;
  try {
    while (fan.dirty) {
      fan.dirty = false;
      fan.msg = "Salvando…";
      fanStatus();
      const r = await fanPost({ team: fan.team, cap: fan.cap });
      if (r.refused) fan.dirty = false;
      if (!fan.dirty) fanTake(r);
      fan.msg = r.refused === "max" ? `No máximo ${fanCur()?.max} do mesmo time.` : r.refused ? FAN_WHY[r.refused] : "Salvo";
    }
  } catch { fan.dirty = true; fan.msg = "Não salvou. Tentando de novo…"; if (conta.me) setTimeout(() => { if (fan.dirty) fanSave(); }, 5000); }
  fan.busy = false;
  if (onFan()) { if (conta.me) fanPaint(); else drawFan(); }
}
function fanStatus() { const box = document.getElementById("fan-status"); if (box) box.textContent = fan.msg || (fan.team.some(Boolean) && !fan.cap ? "Escolha o capitão" : ""); }

// ------------------------------------------------------------------ desenho
const fanTeam = (id) => teamMap("nfl")[fan.data.players[id]?.[1]];
// foto já diminuída pela ESPN: a lista mostra 80 de uma vez, e a inteira pesa uns 200 KB
const fanPic = (id) => (id[0] === "D" ? img(fanTeam(id)?.logo, "", "fan-pic") : `<img src="https://a.espncdn.com/combiner/i?img=/i/headshots/nfl/players/full/${id}.png&amp;w=140&amp;h=102&amp;scale=crop" alt="" class="fan-pic" data-n="${esc(fan.data.players[id]?.[0])}" loading="lazy" onerror="photoFail(this)">`);
// "BUF x MIA · dom 15:00", com o placar no lugar da hora depois que começa
function fanGameText(id, k) {
  const t = fanTeam(id), g = fanGames(k).find((x) => x.teams.some((y) => y.id === t?.id));
  if (!g) return `${t?.abbr || ""} · folga`;
  const [me, other] = g.teams[0].id === t.id ? g.teams : [...g.teams].reverse();
  if (g.state !== "pre") return `${me.abbr} ${me.score} x ${other.score} ${other.abbr}${g.state === "in" ? ` · ${g.status}` : ""}`;
  return `${me.abbr} x ${other.abbr} · ${g.tbd ? shortDay(dayOf(g.date)) : new Date(g.date).toLocaleString("pt-BR", { timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit" }).replace(/\.?,/, "")}`;
}
const fanInj = (id) => { const x = fan.data.players[id]?.[3]; return x ? `<em class="fan-inj">${FAN_INJ[x] || esc(x)}</em>` : ""; };
// uma vaga; edit = é o time da pessoa e a rodada está aberta
function fanRow(slot, i, t, r, pts, edit) {
  const id = t.team[i], tag = `<span class="fan-slot">${slot}</span>`;
  if (!id || id === "?") return `<div class="fan-row">${edit ? `<button type="button" class="fan-main" data-fan-slot="${i}">${tag}<span class="fan-pic fan-plus">+</span><span class="fan-who">Escolher</span></button>` : `<div class="fan-main">${tag}<span class="fan-pic fan-plus"></span><span class="fan-who muted">${id ? "Ainda não jogou" : "Vaga vazia"}</span></div>`}</div>`;
  const cap = t.cap === id, on = fanStarted(id) || id in pts || !!r.done, x = (pts[id] || 0) * (cap ? fan.data.rules.captain : 1);
  const body = `${tag}${fanPic(id)}<span class="fan-who"><b>${esc(fan.data.players[id]?.[0] || "Jogador")}</b><small>${on ? "" : fanInj(id)} ${esc(fanGameText(id, r.k))}</small></span><span class="fan-val">${on ? `<b>${fan1(x)}</b>` : ""}<small>${fan1(fanPrice(r, id))}</small></span>`;
  const main = edit && !on ? `<button type="button" class="fan-main" data-fan-slot="${i}">${body}</button>` : `<a class="fan-main" href="${id[0] === "D" ? `#/time/nfl/${id.slice(1)}` : playerHref("nfl", id)}">${body}</a>`;
  const badge = edit ? fanCapHTML(id, t, on) : cap ? '<span class="fan-cap" aria-label="Capitão" data-on>C</span>' : '<span class="fan-cap" hidden></span>';
  return `<div class="fan-row">${main}${badge}</div>`;
}
const fanRows = (t, r, pts, edit) => (fanField() ? fanFieldHTML(t, r, pts, edit) : fan.data.rules.slots.map((s, i) => fanRow(s, i, t, r, pts, edit)).join(""));
// o ataque como fica na jogada: recebedores na linha, QB e corredores atrás; kicker e defesa no fundo
const FAN_LINES = [["WR", "TE", "FLEX", "WR"], ["RB", "QB", "RB"], ["K", "DEF"]];
function fanFieldHTML(t, r, pts, edit) {
  const left = fan.data.rules.slots.map((s, i) => [s, i]);
  const lines = FAN_LINES.map((line) => line.map((s) => left.splice(left.findIndex(([x]) => x === s), 1)[0]));
  return `<div class="fan-field">${lines.map((line) => `<div>${line.map(([s, i]) => fanSpot(s, i, t, r, pts, edit)).join("")}</div>`).join("")}</div>`;
}
function fanSpot(slot, i, t, r, pts, edit) {
  const id = t.team[i];
  if (!id || id === "?") return `<div class="fan-spot">${edit ? `<button type="button" class="fan-on" data-fan-slot="${i}" aria-label="Escolher ${slot}"><span class="fan-pic fan-plus">+</span><b>${slot}</b></button>` : `<span class="fan-on"><span class="fan-pic fan-plus"></span><b>${slot}</b><small>${id ? "Não jogou" : "Vazia"}</small></span>`}</div>`;
  const cap = t.cap === id, on = fanStarted(id) || id in pts || !!r.done, x = (pts[id] || 0) * (cap ? fan.data.rules.captain : 1), [name, , , inj] = fan.data.players[id] || ["Jogador"];
  // "Smith-Njigba", "St. Brown", "Harrison Jr."; a defesa, pelo apelido do time
  const short = id[0] === "D" ? fanTeam(id)?.short || name : name.split(" ").slice(1).join(" ") || name;
  const body = `${fanPic(id)}<b>${esc(short)}</b><small>${on ? `<strong>${fan1(x)}</strong>` : inj ? `<em class="fan-inj">${FAN_INJ[inj] || esc(inj)}</em>` : fan1(fanPrice(r, id))}</small>`;
  const label = `aria-label="${esc(`${slot}: ${name}, ${fanGameText(id, r.k)}`)}"`;
  const main = edit && !on ? `<button type="button" class="fan-on" data-fan-slot="${i}" ${label}>${body}</button>` : `<a class="fan-on" href="${id[0] === "D" ? `#/time/nfl/${id.slice(1)}` : playerHref("nfl", id)}" ${label}>${body}</a>`;
  return `<div class="fan-spot">${main}${edit ? fanCapHTML(id, t, on) : cap ? '<span class="fan-cap" aria-label="Capitão" data-on>C</span>' : ""}</div>`;
}
const fanCapHTML = (id, t, on) => `<button type="button" class="fan-cap" data-fan-cap="${id}" aria-pressed="${t.cap === id}" aria-label="Capitão" ${on || (t.cap && fanStarted(t.cap)) ? "disabled" : ""}>C</button>`;

function fanTeamHTML() {
  const r = fanCur(), pts = fanRound(r), t = { team: fan.team, cap: fan.cap }, on = fan.team.some((id) => id && (fanStarted(id) || id in pts));
  return `<section class="card gl fan"><div class="gl-head"><b>${fanWeek(r.k)}</b><span>${on ? `<strong>${fan1(fanSum(t, pts))} pts</strong> · ` : ""}Saldo <strong>${fan1(fanWallet() - fanCost(fan.team, r))}</strong></span></div>${fanRows(t, r, pts, true)}</section>`;
}
function fanRankHTML(ed) {
  const all0 = fanEd(ed)?.players || [], rounds = fan.data.rounds.filter((r) => r.ed === ed), lg = fanLeague();
  // na liga aparece também quem ainda não montou o time
  const players = lg ? lg.members.map((m) => all0.find((p) => p.id === m.id) || { ...m, wallet: fan.data.rules.budget, rounds: {} }) : all0;
  if (!all0.length && !(lg && ed === fan.srv.ed)) return "";
  const all = Object.fromEntries(rounds.map((r) => [r.k, fanRound(r)]));
  const begun = rounds.filter((r) => r.done || fanGames(r.k).some((g) => g.state !== "pre"));
  const rows = players.map((p) => { const by = begun.map((r) => (p.rounds[r.k] ? fanSum(p.rounds[r.k], all[r.k]) : null)); return { p, by, sum: by.reduce((a, b) => a + (b || 0), 0) }; })
    .sort((a, b) => b.sum - a.sum || b.p.wallet - a.p.wallet || a.p.id - b.p.id);
  const name = (p) => (p.me && fan.naming
    ? `<form data-fan-name><input class="btn" name="name" maxlength="20" value="${esc(p.name)}" aria-label="Seu nome no ranking" autocomplete="off" required><button class="btn primary">Salvar</button></form>`
    : `${Object.keys(p.rounds).length ? `<button type="button" class="bolao-who" data-fan-view="${ed}:${p.id}">${esc(p.name)}</button>` : esc(p.name)}${p.me ? '<button type="button" class="bolao-edit" data-fan-edit aria-label="Mudar seu nome no ranking" title="Mudar nome">✎</button>' : ""}`);
  const cols = begun.length > 1 ? begun : [];
  return `${ed === fan.srv.ed ? "" : `<h2>${FAN_EDS[ed]}</h2>`}<table class="odds-tbl bolao"><thead><tr><th>#</th><th class="l">Nome</th>${cols.map((r) => `<th>${FAN_SHORT[r.k] || `Sem. ${r.k.slice(2)}`}</th>`).join("")}<th>Moedas</th><th>Pontos</th></tr></thead><tbody>${rows
    .map((x) => `<tr class="${x.p.me ? "me" : ""}"><td>${rows.findIndex((y) => y.sum === x.sum && y.p.wallet === x.p.wallet) + 1}</td><td class="l">${name(x.p)}</td>${cols.length ? x.by.map((v) => `<td>${v === null ? "—" : fan1(v)}</td>`).join("") : ""}<td>${fan1(x.p.wallet)}</td><td><b>${fan1(x.sum)}</b></td></tr>`).join("")}</tbody></table>`;
}
// de quem é o ranking: todos ou uma liga; na liga, o código para chamar os amigos
function fanLeaguesHTML() {
  const list = fan.srv.leagues || [], lg = fanLeague();
  const tab = (id, name) => `<button type="button" data-fan-league="${id}" class="${id === (lg ? String(lg.id) : "") ? "on" : ""}">${esc(name)}</button>`;
  return `<div class="fan-lgs"><h2>Ranking</h2><button type="button" class="btn" data-fan-new>+ Liga</button></div>${list.length ? `<div class="seg fan-seg">${tab("", "Todos")}${list.map((l) => tab(String(l.id), l.name)).join("")}</div>` : ""}${
    lg ? `<div class="fan-lg"><span>Código <b>${lg.code}</b></span><button type="button" class="btn primary" data-fan-invite>Convidar</button><button type="button" class="btn" data-fan-leave>Sair</button></div>` : ""}`;
}
// aviso de fechamento, igual aos outros avisos (avisos.js cuida do toque)
const fanNoticeHTML = () => (!noticesShown() || !notices.supported ? "" : '<div class="pref fan-notice"><span>Avisar 2 h antes do primeiro jogo<small class="pref-msg" data-nmsg role="status" hidden></small></span><button type="button" class="sw" role="switch" data-hour="fantasy" aria-label="Avisar 2 horas antes do primeiro jogo da rodada"></button></div>');
// troca só o que mudou, sem fechar o que a pessoa está digitando
function fanPaint() {
  const box = document.getElementById("fan-team"), rank = document.getElementById("fan-rank");
  if (box) morphHTML(box, fan.srv.open ? fanTeamHTML() : "");
  if (rank && !(fan.naming && rank.querySelector("form"))) { morphHTML(rank, fanLeaguesHTML() + [...fan.srv.eds].reverse().map((e) => fanRankHTML(e.ed)).join("") + (fan.srv.open ? fanNoticeHTML() : "")); paintNotices(); }
  const see = document.querySelector("[data-fan-see]");
  if (see) see.textContent = fanField() ? "Ver lista" : "Ver campo";
  fanStatus();
}
function morphHTML(box, html) { const t = document.createElement("template"); t.innerHTML = html; morphChildren(box, t.content); }

function drawFan() {
  const r = fanCur(), next = r && !r.ed && fan.data.rounds.every((x) => !x.ed), last = next && fanGames(r.k).map((g) => g.date).sort().pop();
  const market = '<button type="button" class="btn" data-fan-market>Jogadores e preços</button>';
  const wait = next ? `<p>Abre depois do último jogo da ${fanWeek(r.k).toLowerCase()}${last ? `, em ${shortDay(dayOf(last))}` : ""}.</p>${market}` : r?.ed ? "" : "<p>Volta em setembro.</p>";
  if (!conta.me) {
    app.innerHTML = `<h2>Fantasy</h2>${wait}${conta.on ? `<p>Entre para montar seu time e disputar o ranking.</p><div id="conta"></div>${next ? "" : market}` : `<p class="muted">Sem conexão com o serviço do fantasy. Tente de novo daqui a pouco.</p>${next ? "" : market}`}`;
    paintConta();
    return;
  }
  app.innerHTML = `<div class="bolao-top"><b>Fantasy${r?.ed === "teste" || next ? " · edição de teste" : ""}</b><span id="fan-status" role="status"></span>${fan.srv.open ? '<button type="button" class="btn" data-fan-see></button>' : ""}</div>${wait}<div class="fan-cols"><div id="fan-team"></div><div id="fan-rank"></div></div>`;
  fanPaint();
}
// "#/nfl/fantasy/ABC234" é o convite de uma liga
async function renderFantasy(code) {
  if (code) { fan.code = cleanFanCode(code); history.replaceState(history.state, "", conta.me ? "#/nfl/fantasy" : `#/nfl/fantasy/${fan.code}`); }
  const here = location.hash;
  app.innerHTML = waitHTML();
  fan.naming = false;
  try {
    await Promise.all([contaReady, loadSchedule(["nfl"]), fanLoad(), loadAdv("usage-nfl").then((d) => { fan.usage = d; })]);
    // com um toque ainda por gravar, vale o que está neste aparelho
    if (conta.me && !fan.busy && !fan.dirty) {
      if (!conta.url) throw new Error("sem serviço");
      const r = await fanPost();
      if (!fan.busy && !fan.dirty) { fanTake(r); fan.msg = ""; }
    }
  } catch (e) {
    console.error(e);
    if (conta.me || !fan.data) { if (location.hash === here) app.innerHTML = '<h2>Fantasy</h2><p class="muted">Sem conexão com o serviço do fantasy. Tente de novo daqui a pouco.</p>'; return; }
  }
  if (location.hash !== here) return;
  drawFan();
  if (!conta.me) return;
  if (fan.code && fan.srv) { const c = fan.code; fan.code = ""; await fanEnter({ join: c }); }
  await fanFetch();
  if (location.hash === here) fanPaint();
}
// placar novo com a página aberta
async function updateFantasy() {
  if (!conta.me || !fan.srv || !document.getElementById("fan-rank")) return;
  const now = Date.now(), r = fanCur();
  try {
    if (r && now - fan.dataAt > 5 * 60e3 && fanLive(r).some((g) => g.state === "post")) await fanLoad(); // jogo encerrado: os pontos já podem estar no arquivo
    // começou um jogo desde a última consulta (o serviço mostra quem cada um escalou) ou a rodada virou
    if (!fan.busy && !fan.dirty && ((now - fan.at > 60e3 && Object.values(fan.srv.locks).some((t) => t <= now && t > fan.at - 60e3)) || fanCur()?.k !== fan.srv.k)) {
      const s = await fanPost();
      if (!fan.busy && !fan.dirty) { const turn = s.k !== fan.srv.k; fanTake(s); if (turn && onFan()) drawFan(); }
    }
    await fanFetch();
  } catch (e) { console.error(e); }
  if (onFan() && conta.me) fanPaint();
}

// ------------------------------------------------------------------ ligas
const cleanFanCode = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
// cria, entra ou sai; devolve o motivo se não deu
async function fanEnter(league) {
  let r;
  try { r = await fanPost({ league }); } catch { if (!conta.me) { drawFan(); return ""; } fan.msg = "Sem conexão. Tente de novo."; fanPaint(); return fan.msg; }
  fan.srv.leagues = r.leagues;
  if (!fan.busy && !fan.dirty) fanTake(r);
  if (r.joined) fanPref("fanLiga", r.joined);
  fan.msg = r.refused ? FAN_LEAGUE[r.refused] : r.joined && league.join ? `Você entrou na liga ${fanLeague().name}.` : "";
  fanPaint();
  return fan.msg && r.refused ? fan.msg : "";
}
const openFanNew = () => openSheet("Ligas", `<form class="fan-form" data-fan-form="create"><label>Criar uma liga<input class="btn" name="v" maxlength="20" placeholder="Nome da liga" autocomplete="off" required></label><button class="btn primary">Criar</button></form>
  <form class="fan-form" data-fan-form="join"><label>Entrar com um código<input class="btn" name="v" maxlength="9" placeholder="ABC234" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label><button class="btn primary">Entrar</button></form><p class="pref-msg" data-fan-err role="alert"></p>`, '<button type="button" class="btn" data-sheet-close>Fechar</button>');
async function fanInvite(button) {
  const lg = fanLeague(), url = `${location.origin}${location.pathname}#/nfl/fantasy/${lg.code}`, text = `Entre na minha liga do fantasy da NFL, ${lg.name}. Código: ${lg.code}`;
  try {
    if (navigator.share) await navigator.share({ title: lg.name, text, url });
    else { await navigator.clipboard.writeText(`${text}\n${url}`); button.textContent = "Copiado"; }
  } catch { /* fechou sem mandar; o código está na tela */ }
}

// ------------------------------------------------------------------ escolha do jogador
const fanAvg = (id) => { const s = fan.data.stats[id]; return s?.[1] ? s[0] / s[1] : null; };
// fan.pick = { i: vaga, ou null na lista de preços; pos, room: quanto dá para gastar; all: mostra também os que não cabem }
function fanListHTML() {
  const { i, pos, room, all, q } = fan.pick, r = fanCur() || fan.data.rounds.at(-1), words = fold(q || "").split(/\s+/).filter(Boolean);
  const playing = new Set(fanGames(r.k).flatMap((g) => g.teams.map((t) => t.id)));
  const list = Object.entries(fan.data.players).filter(([id, [name, t, p, inj]]) => fanFits(pos, p) && inj !== "Cut" && playing.has(t) && (words.length ? words.every((w) => fold(`${name} ${teamMap("nfl")[t]?.abbr} ${teamMap("nfl")[t]?.name}`).includes(w)) : inj !== "Injured Reserve")
    && (i === null || (!fan.team.includes(id) && !fanStarted(id) && (all || words.length || fanPrice(r, id) <= room + 1e-6))));
  list.sort(([a], [b]) => fanPrice(r, b) - fanPrice(r, a) || (fanAvg(b) || 0) - (fanAvg(a) || 0));
  return list.slice(0, 80).map(([id, [name]]) => {
    const p = fanPrice(r, id), avg = fanAvg(id), no = i !== null && p > room + 1e-6;
    const body = `${fanPic(id)}<span class="fan-who"><b>${esc(name)}</b><small>${fanInj(id)} ${esc(fanGameText(id, r.k))}</small>${fanUse(id)}</span><span class="fan-val"><b>${fan1(p)}</b><small>${avg === null ? "—" : `méd. ${fan1(avg)}`}</small></span>`;
    return i === null ? `<div class="fan-main">${body}</div>` : `<button type="button" class="fan-main" data-fan-take="${id}" ${no ? "disabled" : ""}>${body}</button>`;
  }).join("") || `<p class="gl-empty">${words.length ? "Ninguém com esse nome" : "Ninguém cabe no saldo"}</p>`;
}
const fanSeg = (list, on, attr) => `<div class="seg fill">${list.map(([k, name]) => `<button type="button" ${attr}="${k}" class="${k === on ? "on" : ""}">${name}</button>`).join("")}</div>`;
function openFanPick(i) {
  const { slots } = fan.data.rules, r = fanCur(), market = i === null, had = market ? null : fan.team[i];
  fan.pick = { i, q: "", all: false, pos: market ? "QB" : slots[i], room: market ? 0 : fanWallet() - fanCost(fan.team.map((id, x) => (x === i ? null : id)), r) };
  openSheet(market ? "Jogadores e preços" : `${slots[i]} · até ${fan1(fan.pick.room)}`,
    `<div class="fan-tools">${market ? fanSeg([...new Set(slots)].filter((s) => s !== "FLEX").map((s) => [s, s]), "QB", "data-fan-pos") : fanSeg([["", "Cabem no saldo"], ["1", "Todos"]], "", "data-fan-all")}<input class="btn" type="search" placeholder="Nome ou time" aria-label="Buscar jogador" data-fan-q autocomplete="off"></div><div class="fan-list">${fanListHTML()}</div>`,
    had ? `<button type="button" class="btn danger" data-fan-take="">Tirar ${esc(fan.data.players[had]?.[0] || "do time")}</button>` : '<button type="button" class="btn" data-sheet-close>Fechar</button>');
}
const fanList = () => { const box = document.querySelector("#sheet .fan-list"); if (box) { box.innerHTML = fanListHTML(); box.scrollTop = 0; } };
// o time de alguém, uma rodada por vez; a que tem pontos mais novos vem primeiro
function openFanTeam(ed, id, k) {
  const p = fanEd(ed)?.players.find((x) => x.id === id), rounds = fan.data.rounds.filter((r) => r.ed === ed && p?.rounds[r.k]), r = rounds.find((x) => x.k === k) || rounds.at(-1);
  if (!r) return;
  const pts = fanRound(r), t = p.rounds[r.k];
  openSheet(`${esc(p.name)} · ${fan1(fanSum(t, pts))}`, `${rounds.length > 1 ? fanSeg(rounds.map((x) => [`${ed}:${id}:${x.k}`, FAN_SHORT[x.k] || fanWeek(x.k)]), `${ed}:${id}:${r.k}`, "data-fan-view") : ""}<section class="fan">${fanRows(t, r, pts, false)}</section>`, '<button type="button" class="btn" data-sheet-close>Fechar</button>');
}

document.addEventListener("click", (e) => {
  if (!onFan() || !fan.data) return;
  const at = (k) => e.target.closest?.(`[data-fan-${k}]`), get = (el, k) => el.getAttribute(`data-fan-${k}`);
  const slot = at("slot"), cap = at("cap"), take = at("take"), pos = at("pos"), all = at("all"), view = at("view");
  if (slot) openFanPick(+get(slot, "slot"));
  else if (at("market")) openFanPick(null);
  else if (cap) { fan.cap = fan.cap === get(cap, "cap") ? null : get(cap, "cap"); fan.msg = ""; fanPaint(); fanSave(); }
  else if (take) {
    const { i } = fan.pick, id = get(take, "take") || null, old = fan.team[i];
    fan.team[i] = id;
    if (old && fan.cap === old) fan.cap = null;
    fan.msg = "";
    document.getElementById("sheet").close();
    fanPaint();
    fanSave();
  } else if (pos || all) {
    if (pos) fan.pick.pos = get(pos, "pos"); else fan.pick.all = !!get(all, "all");
    (pos || all).parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === (pos || all)));
    fanList();
  } else if (view) { const [ed, id, k] = get(view, "view").split(":"); openFanTeam(ed, +id, k); }
  else if (at("see")) { fanPref("fanVer", fanField() ? "lista" : "campo"); fanPaint(); }
  else if (at("league")) { fanPref("fanLiga", get(at("league"), "league")); fan.naming = false; fanPaint(); }
  else if (at("new")) openFanNew();
  else if (at("invite")) fanInvite(at("invite"));
  else if (at("leave")) openSheet(`Sair da liga ${esc(fanLeague().name)}?`, "<p>Seu time continua igual. Para voltar, use o código.</p>", '<button type="button" class="btn danger" data-fan-quit>Sair</button><button type="button" class="btn" data-sheet-close>Ficar</button>');
  else if (at("quit")) { document.getElementById("sheet").close(); fanEnter({ leave: fanLeague().id }); }
  else if (at("edit")) { fan.naming = true; fanPaint(); app.querySelector("[data-fan-name] input")?.select(); }
});
document.addEventListener("input", (e) => { if (e.target.matches?.("[data-fan-q]")) { fan.pick.q = e.target.value; fanList(); } });
document.addEventListener("submit", async (e) => {
  const kind = e.target.getAttribute?.("data-fan-form");
  if (!kind) return;
  e.preventDefault();
  const button = e.target.querySelector("button"), v = e.target.elements.v.value;
  button.disabled = true;
  const err = await fanEnter({ [kind]: kind === "join" ? cleanFanCode(v) : v });
  button.disabled = false;
  if (err) document.querySelector("#sheet [data-fan-err]").textContent = err; else document.getElementById("sheet").close();
});
app.addEventListener("submit", async (e) => {
  if (!e.target.matches("[data-fan-name]")) return;
  e.preventDefault();
  const button = e.target.querySelector("button");
  button.disabled = true;
  try {
    fan.srv = await fanPost({ name: e.target.elements.name.value });
    fan.naming = false;
    fanPaint();
  } catch { if (conta.me) { button.disabled = false; button.textContent = "Tentar de novo"; } else drawFan(); }
});
// entrou ou trocou de conta com a página aberta
document.addEventListener("conta", () => { Object.assign(fan, { srv: null, team: null, cap: null, dirty: false, msg: "" }); if (onFan()) renderFantasy(); });
