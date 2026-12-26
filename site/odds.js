/* Odds das casas de apostas, antes do jogo: a tabela da página do jogo, da luta e da partida de tênis, e o formato escolhido nas Preferências.
   Vêm de data/odds.json (scripts/update_odds.py, que junta duas fontes) e da ESPN, que traz uma ou duas casas. Dentro do site toda odd é americana; quem muda é fmtOdd. */
"use strict";

// na ordem da tabela: primeiro as mais conhecidas no Brasil
const BET_BOOKS = { bet365: "Bet365", betano_uk: "Betano", sportingbet: "Sportingbet", betfair_sb_uk: "Betfair", kto: "KTO", estrelabet: "EstrelaBet", betmgm: "BetMGM", betsson: "Betsson", onexbet: "1xBet", pinnacle: "Pinnacle",
  draftkings: "DraftKings", fanduel: "FanDuel", sport888: "888", williamhill: "William Hill" };
const ODD_SPORTS = SPORTS.filter((s) => s.id !== "auto"); // não há odds da Fórmula 1

const oddDec = (a) => (a > 0 ? 1 + a / 100 : 1 - 100 / a);
const oddAm = (d) => (d >= 2 ? (d - 1) * 100 : -100 / (d - 1));
const oddStyle = (lg) => { const s = prefs[`odd-${LEAGUES[lg].sport}`]; return s === "geral" ? prefs.odd : s; };
const fmtOdd = (a, lg) => (oddStyle(lg) === "us" ? `${a > 0 ? "+" : "−"}${Math.abs(Math.round(a))}` : oddDec(a).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

let oddsFile = null, oddsAt = 0, oddsNow = {}; // oddsNow = o último arquivo baixado, para quem desenha sem esperar
function loadOdds() {
  if (!oddsFile || Date.now() - oddsAt > 3e5) { oddsAt = Date.now(); oddsFile = load("odds").catch(() => ({})).then((d) => (oddsNow = d)); }
  return oddsFile;
}
const oddOk = (p) => p.length >= 2 && p.every((x) => Number.isFinite(x) && x !== 0);
// casas da ESPN -> { casa: [mandante, visitante, empate] }
function espnBooks(items) {
  const out = {};
  (items || []).forEach((i) => {
    const h = i.homeTeamOdds || {}, a = i.awayTeamOdds || {}, name = i.provider?.name;
    const p = name === "DraftKings" ? [h.moneyLine, a.moneyLine, i.drawOdds?.moneyLine] : name === "Bet 365" ? [h.odds?.value, a.odds?.value, i.drawOdds?.value].map((d) => (d > 1 ? oddAm(d) : undefined)) : [];
    if (p[2] == null) p.length = Math.min(p.length, 2);
    if (oddOk(p)) out[name === "DraftKings" ? "draftkings" : "bet365"] = p;
  });
  return out;
}
const oddsAge = (...xs) => { const t = xs.filter(Boolean); return t.length ? Math.min(...t) : 0; }; // a hora mostrada é a da fonte mais antiga
// jogo entre dois times. Com região Brasil, que é como o futebol é pedido, a ESPN tira as odds do resumo: elas vêm de outro endereço
async function gameOdds(d, lg, id) {
  const extra = kit(lg).soccer && espn(`https://sports.core.api.espn.com/v2/sports/${LEAGUES[lg].path.replace("/", "/leagues/")}/events/${encodeURIComponent(id)}/competitions/${encodeURIComponent(id)}/odds`).catch(() => null);
  const [file, more] = await Promise.all([loadOdds(), extra]), g = file.games?.[`${lg}:${id}`];
  return { u: oddsAge(g?.u, g?.v), o: { ...g?.o, ...g?.p, ...espnBooks(more?.items || d.pickcenter) } };
}
// luta ou partida, pelos nomes dos dois; day = data dela, porque os mesmos dois podem se enfrentar de novo
const oddName = (s) => s.normalize("NFD").replace(/[^\p{L}\s-]/gu, "").toLowerCase().split(/[\s-]+/).filter((w) => w && !/^(jr|sr|ii|iii|iv)$/.test(w));
const oddSame = (a, b) => { const [x, y] = [oddName(a), oddName(b)]; return x.join() === y.join() || (x.length > 1 && y.length > 1 && x.at(-1) === y.at(-1) && x[0][0] === y[0][0]); };
function duelOdds(file, lg, a, b, day) {
  const out = { u: 0, o: {} }, add = (x, o) => { out.u = oddsAge(out.u, x.u); Object.assign(out.o, o); };
  for (const x of file.duels?.[lg] || []) {
    if (Math.abs(new Date(x.d) - new Date(day)) > 2 * 864e5) continue;
    if (oddSame(x.n[0], a) && oddSame(x.n[1], b)) add(x, x.o);
    else if (oddSame(x.n[0], b) && oddSame(x.n[1], a)) add(x, Object.fromEntries(Object.entries(x.o).map(([k, p]) => [k, [p[1], p[0]]])));
  }
  return out;
}
// cols = [[nome da coluna, posição na odd]]; a maior de cada coluna fica em destaque
function oddsTable(lg, { u, o }, cols) {
  const order = Object.keys(BET_BOOKS), rows = Object.entries(o).filter(([k, p]) => BET_BOOKS[k] && oddOk(p)).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  if (!rows.length) return "";
  const use = cols.filter(([, i]) => rows.some(([, p]) => p[i] != null)), top = use.map(([, i]) => Math.max(...rows.map(([, p]) => (p[i] == null ? 0 : oddDec(p[i])))));
  return `<table class="odds-tbl bets"><thead><tr><th class="l">Casa</th>${use.map(([n]) => `<th>${n}</th>`).join("")}</tr></thead><tbody>${rows.map(([k, p]) => `<tr><td class="l">${BET_BOOKS[k]}</td>${use
    .map(([, i], n) => `<td class="${rows.length > 1 && p[i] != null && oddDec(p[i]) === top[n] ? "best" : ""}">${p[i] == null ? "—" : fmtOdd(p[i], lg)}</td>`).join("")}</tr>`).join("")}</tbody></table>
    ${u ? `<p class="muted small">Atualizado em ${new Date(u * 1000).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p>` : ""}`;
}
function gameOddsHTML(lg, odds, home, away) {
  const col = (c, i) => [esc(c.team.abbreviation), i];
  const pair = kit(lg).homeFirst ? [col(home, 0), ["Empate", 2], col(away, 1)] : [col(away, 1), ["Empate", 2], col(home, 0)];
  const t = oddsTable(lg, odds, pair);
  return t && `<div class="card bets-card">${t}</div>`;
}
