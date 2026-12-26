/* Odds das casas de apostas, antes do jogo: o quadro da página do jogo, da luta e da partida de tênis, com o tipo de aposta, as casas e o formato que a pessoa escolhe.
   Vêm de data/odds.json (scripts/update_odds.py, que junta duas fontes) e da ESPN, que traz a Bet365 no futebol. Dentro do site toda odd é americana; quem muda é fmtOdd. */
"use strict";

// na ordem da tabela: primeiro as mais conhecidas no Brasil. Casa que só existe nos EUA fica de fora
const BET_BOOKS = { bet365: "Bet365", betano_uk: "Betano", sportingbet: "Sportingbet", betfair_sb_uk: "Betfair", kto: "KTO", estrelabet: "EstrelaBet", betmgm: "BetMGM", betsson: "Betsson", onexbet: "1xBet", pinnacle: "Pinnacle", sport888: "888", williamhill: "William Hill" };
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
    if (i.provider?.name !== "Bet 365") return;
    const p = [i.homeTeamOdds, i.awayTeamOdds, i.drawOdds].map((x) => (x?.odds?.value ?? x?.value)).map((d) => (d > 1 ? oddAm(d) : undefined));
    if (p[2] == null) p.length = 2;
    if (oddOk(p)) out.bet365 = p;
  });
  return out;
}
const oddsAge = (...xs) => { const t = xs.filter(Boolean); return t.length ? Math.min(...t) : 0; }; // a hora mostrada é a da fonte mais antiga
// jogo entre dois times. Com região Brasil, que é como o futebol é pedido, a ESPN tira as odds do resumo: elas vêm de outro endereço
async function gameOdds(lg, id) {
  const extra = kit(lg).soccer && espn(`https://sports.core.api.espn.com/v2/sports/${LEAGUES[lg].path.replace("/", "/leagues/")}/events/${encodeURIComponent(id)}/competitions/${encodeURIComponent(id)}/odds`).catch(() => null);
  const [file, more] = await Promise.all([loadOdds(), extra]), g = file.games?.[`${lg}:${id}`];
  return { u: oddsAge(g?.u, g?.v), v: g?.v, m: g?.m, o: { ...g?.o, ...g?.p, ...espnBooks(more?.items) } };
}
// luta ou partida, pelos nomes dos dois; day = data dela, porque os mesmos dois podem se enfrentar de novo
const oddName = (s) => s.normalize("NFD").replace(/[^\p{L}\s-]/gu, "").toLowerCase().split(/[\s-]+/).filter((w) => w && !/^(jr|sr|ii|iii|iv)$/.test(w));
const oddSame = (a, b) => { const [x, y] = [oddName(a), oddName(b)]; return x.join() === y.join() || (x.length > 1 && y.length > 1 && x.at(-1) === y.at(-1) && x[0][0] === y[0][0]); };
function duelOdds(file, lg, a, b, day) {
  const out = { u: 0, o: {}, m: {} }, add = (x, o, m) => { out.u = oddsAge(out.u, x.u); Object.assign(out.o, o); if (m) { out.v = x.u; Object.assign(out.m, m); } };
  for (const x of file.duels?.[lg] || []) {
    if (Math.abs(new Date(x.d) - new Date(day)) > 2 * 864e5) continue;
    if (oddSame(x.n[0], a) && oddSame(x.n[1], b)) add(x, x.o, x.m);
    else if (oddSame(x.n[0], b) && oddSame(x.n[1], a)) add(x, Object.fromEntries(Object.entries(x.o).map(([k, p]) => [k, [p[1], p[0]]])),
      x.m && Object.fromEntries(Object.entries(x.m).map(([k, m]) => [k, m.h ? { ...m, h: [-m.h[0], m.h[2], m.h[1]] } : m])));
  }
  return out;
}
// tipos de aposta além do vencedor, na ordem em que aparecem (as letras são as de scripts/update_odds.py)
const ODD_KINDS = { v: () => "Vencedor", h: (lg) => (LEAGUES[lg].sport === "fa" ? "Spread" : "Handicap"),
  t: (lg) => `Total de ${{ soccer: "gols", ufc: "rounds", ten: "games" }[kit(lg).soccer ? "soccer" : lg] || "pontos"}`, b: () => "Ambos marcam", d: () => "Dupla chance", c: () => "Escanteios" };
let oddKind = "v"; // vale para os próximos jogos abertos
const oddsBoxes = {}; // o que cada quadro mostra, para redesenhar quando muda o tipo ou as casas
const casasOff = () => { try { const v = JSON.parse(localStorage.getItem("odd-casas")); return Array.isArray(v) ? v : []; } catch { return []; } }; // guarda as escondidas: casa nova aparece sozinha
const fmtLine = (n, sign) => `${sign && n ? (n > 0 ? "+" : "−") : ""}${(sign ? Math.abs(n) : n).toLocaleString("pt-BR")}`;

// cols = [[nome da coluna, posição na odd]] do vencedor. Vazio se nenhuma casa tem odds
function oddsTable(lg, odds, cols) {
  const id = `${lg}:${cols.map(([n]) => n).join()}`.replace(/[^\p{L}\d:,]/gu, "-"); // vai num atributo
  oddsBoxes[id] = { lg, odds, cols };
  const html = oddsBox(oddsBoxes[id]);
  return html && `<div class="bets-box" data-bets="${id}">${html}</div>`;
}
function oddsBox({ lg, odds, cols }) {
  const order = Object.keys(BET_BOOKS), extra = (k) => Object.fromEntries(Object.entries(odds.m || {}).map(([b, m]) => [b, m[k]]));
  const all = (k) => Object.entries(k === "v" ? odds.o : extra(k)).filter(([b, p]) => BET_BOOKS[b] && p && (k === "v" ? oddOk(p) : p.every(Number.isFinite))).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  const kinds = Object.keys(ODD_KINDS).filter((k) => all(k).length);
  if (!kinds.length) return "";
  const kind = kinds.includes(oddKind) ? oddKind : kinds[0], off = casasOff(), rows = all(kind).filter(([b]) => !off.includes(b));
  // colunas de cada tipo: [nome, posição, sinal da linha]; handicap e total mostram a linha junto da odd
  const [one, two] = cols.filter(([, i]) => i !== 2), side = ([n, i]) => [n, i + 1, i ? -1 : 1];
  const use = { v: cols.filter(([, i]) => rows.some(([, p]) => p[i] != null)), h: [side(one), side(two)], b: [["Sim", 0], ["Não", 1]], t: [["Mais de", 1], ["Menos de", 2]], c: [["Mais de", 1], ["Menos de", 2]],
    d: [[`${one[0]} ou empate`, 0], [`${one[0]} ou ${two[0]}`, 1], [`${two[0]} ou empate`, 2]] }[kind];
  const lined = "htc".includes(kind), same = !lined || new Set(rows.map(([, p]) => p[0])).size === 1; // linhas diferentes não se comparam
  const top = use.map(([, i]) => Math.max(...rows.map(([, p]) => (p[i] == null ? 0 : oddDec(p[i])))));
  const cell = (p, [, i, sign], n) => `<td class="${same && rows.length > 1 && p[i] != null && oddDec(p[i]) === top[n] ? "best" : ""}">${p[i] == null ? "—" : `${lined ? `<small>${fmtLine(p[0] * (sign || 1), sign)}</small>` : ""}${fmtOdd(p[i], lg)}`}</td>`;
  const u = kind === "v" ? odds.u : odds.v;
  return `${kinds.length > 1 ? `<div class="seg fill" role="group" aria-label="Tipo de aposta">${kinds.map((k) => `<button type="button" data-odd-kind="${k}" class="${k === kind ? "on" : ""}" aria-pressed="${k === kind}">${ODD_KINDS[k](lg)}</button>`).join("")}</div>` : ""}
    ${rows.length ? `<table class="odds-tbl bets"><thead><tr><th class="l">Casa</th>${use.map(([n]) => `<th>${n}</th>`).join("")}</tr></thead><tbody>${rows.map(([b, p]) => `<tr><td class="l">${BET_BOOKS[b]}</td>${use.map((c, n) => cell(p, c, n)).join("")}</tr>`).join("")}</tbody></table>`
    : '<p class="muted bets-none">Nenhuma das casas escolhidas tem esta odd.</p>'}
    <div class="bets-foot"><span class="muted small">${u ? `Atualizado em ${new Date(u * 1000).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}</span><button type="button" class="btn small" data-casas>Escolher casas</button></div>`;
}
const redrawOdds = () => document.querySelectorAll("[data-bets]").forEach((el) => { const x = oddsBoxes[el.dataset.bets]; if (x) el.innerHTML = oddsBox(x); });
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-odd-kind], [data-casas], [data-casa]");
  if (!b) return;
  const { oddKind: kind, casa } = b.dataset;
  if (kind) { oddKind = kind; const box = b.closest("[data-bets]"), x = box.querySelector(".seg").scrollLeft; redrawOdds(); box.querySelector(".seg").scrollLeft = x; box.querySelector(`[data-odd-kind="${kind}"]`)?.focus({ preventScroll: true }); return; }
  if (casa) {
    const off = casasOff(), hide = !off.includes(casa);
    localStorage.setItem("odd-casas", JSON.stringify(hide ? [...off, casa] : off.filter((x) => x !== casa)));
    b.setAttribute("aria-checked", !hide);
    return redrawOdds();
  }
  const off = casasOff();
  openSheet("Casas de apostas", Object.entries(BET_BOOKS).map(([k, name]) => `<label class="sw-row"><span>${name}</span><button type="button" class="sw" role="switch" data-casa="${k}" aria-label="${name}" aria-checked="${!off.includes(k)}"></button></label>`).join(""),
    '<button type="button" class="btn primary" data-sheet-close>Pronto</button>');
});
function gameOddsHTML(lg, odds, home, away) {
  const col = (c, i) => [esc(c.team.abbreviation), i];
  const pair = kit(lg).homeFirst ? [col(home, 0), ["Empate", 2], col(away, 1)] : [col(away, 1), ["Empate", 2], col(home, 0)];
  const t = oddsTable(lg, odds, pair);
  return t && `<div class="card bets-card">${t}</div>`;
}
