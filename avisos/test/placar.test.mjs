import test from "node:test";
import assert from "node:assert/strict";
import { diff, isBackwards, readGame } from "../src/games.js";
import { detail } from "../src/football.js";
import { FEEDS } from "../src/feeds.js";
import { pushHost } from "../src/push.js";
import { game, event } from "./fake.mjs";

const titles = (a, b) => diff(a, b).map((n) => n.title);

test("início, pontos e final", () => {
  assert.deepEqual(titles(game("pre", 0, 0), game("in", 0, 0)), ["Começou o jogo"]);
  assert.deepEqual(titles(game("in", 0, 0), game("in", 3, 0)), ["Field goal: Seahawks"]);
  assert.deepEqual(titles(game("in", 0, 0), game("in", 0, 7)), ["Touchdown: Eagles"]);
  assert.deepEqual(titles(game("in", 20, 17), game("post", 20, 17)), ["Final: vitória de Seahawks"]);
  assert.deepEqual(titles(game("in", 20, 20), game("post", 20, 20)), ["Final: empate"]);
  assert.deepEqual(titles(game("in", 3, 0), game("in", 3, 0)), []);
});

test("ponto extra não avisa; conversão de 2 avisa", () => {
  const td = game("in", 6, 0);
  diff(game("in", 0, 0), td);
  assert.deepEqual(titles(td, game("in", 7, 0)), []);
  assert.deepEqual(titles(td, game("in", 8, 0)), ["Conversão de 2 pontos: Seahawks"]);
  const later = game("in", 7, 0);
  diff(td, later);
  assert.deepEqual(titles(later, game("in", 9, 0)), ["Safety: Seahawks"]);
});

test("placar menor é suspeito e, confirmado, vira correção", () => {
  assert.ok(isBackwards(game("in", 6, 0), game("in", 0, 0)));
  assert.ok(isBackwards(game("post", 6, 0), game("in", 6, 0)));
  assert.ok(!isBackwards(game("in", 6, 0), game("in", 6, 3)));
  assert.deepEqual(titles(game("in", 6, 0), game("in", 0, 0)), ["Placar corrigido"]);
});

test("fim de quarto, intervalo e prorrogação", () => {
  const q = (period, end, a = 7, b = 7) => game("in", a, b, { period, name: end });
  const run = (...gs) => gs.slice(1).flatMap((g, i) => titles(gs[i], g));
  // avisa uma vez só, com ou sem a ESPN marcar o fim do quarto
  assert.deepEqual(run(q(1), q(1, "STATUS_END_PERIOD"), q(2), q(2, "STATUS_HALFTIME"), q(3), q(4)), ["Fim do 1º quarto", "Intervalo", "Fim do 3º quarto"]);
  assert.deepEqual(run(q(4), q(4, "STATUS_END_PERIOD"), q(5)), ["Prorrogação"]);
  assert.deepEqual(run(q(4, "", 10), q(4, "STATUS_END_PERIOD", 10)), []);
});

test("lembrete antes do jogo", () => {
  const at = (min) => game("pre", 0, 0, { date: new Date(Date.now() + min * 60e3).toISOString() });
  assert.deepEqual(titles(at(40), at(30)), ["Começa em 30 min"]);
  assert.deepEqual(titles(at(29), at(28)), []);
  assert.deepEqual(titles(at(60), at(40)), []);
});

test("grupos: conferência, bowl, playoff e final de conferência", () => {
  assert.deepEqual(game("pre", 0, 0).tags.sort(), ["c1", "c8", "g1"]);
  assert.ok(game("pre", 0, 0, { note: "College Football Playoff Semifinal at the Orange Bowl" }).tags.includes("cfp"));
  assert.ok(game("pre", 0, 0, { note: "SEC Championship" }).tags.includes("ccg"));
});

test("jogo adiado", () => assert.deepEqual(titles(game("pre", 0, 0), game("post", 0, 0, { name: "STATUS_POSTPONED" })), ["Jogo adiado"]));

test("quem pontuou, em frases reais da ESPN", () => {
  const cases = [
    ["td", "(Shotgun) J.Milton pass short middle to D.Smith for 73 yards, TOUCHDOWN. J.Elliott extra point is GOOD, Center-R.Underwood, Holder-B.Mann.", "passe de J. Milton para D. Smith, 73 jardas"],
    ["td", "(Shotgun) S.Darnold pass short right to J.Smith-Njigba for 15 yards, TOUCHDOWN. TWO-POINT CONVERSION ATTEMPT.", "passe de S. Darnold para J. Smith-Njigba, 15 jardas"],
    ["td", "(Shotgun) J.Milton scrambles left end for 16 yards, TOUCHDOWN.", "corrida de J. Milton, 16 jardas"],
    ["td", "(07:26) No Huddle-Shotgun #4 T.Burgess Jr. rush left for 19 yards gain to the WMU00 TOUCHDOWN, clock 07:21", "corrida de T. Burgess Jr., 19 jardas"],
    ["td", "(02:00) Shotgun #8 B.Jackson pass complete short right to #9 A.Battle Jr caught at WMU02, for 2 yards to the WMU00 TOUCHDOWN, clock 01:56", "passe de B. Jackson para A. Battle Jr, 2 jardas"],
    ["td", "(05:19) #25 R.Millmore punt 53 yards to the TXS23 #3 Z.Sample return 77 yards to the WMU00 TOUCHDOWN, clock 05:01", ""],
    ["td", "J.Cook left tackle for 1 yard, TOUCHDOWN.", "corrida de J. Cook, 1 jarda"],
    ["fg", "J.Elliott 29 yard field goal is GOOD, Center-R.Underwood, Holder-B.Mann.", "J. Elliott, 29 jardas"],
    ["fg", "(13:32) #32 D.Kelly field goal attempt from 39 yards GOOD (H: #25 R.Millmore, LS: #46 D.Doyle), clock 13:34", "D. Kelly, 39 jardas"],
  ];
  for (const [kind, text, want] of cases) assert.equal(detail(text, kind), want, text);
});

test("só fala com os serviços de aviso dos navegadores", () => {
  assert.equal(pushHost("https://web.push.apple.com/abc"), "https://web.push.apple.com");
  for (const bad of ["http://web.push.apple.com/a", "https://push.apple.com.evil.com/a", "https://evilpush.apple.com.br/", "https://localhost/", "x"]) assert.equal(pushHost(bad), null);
});

test("NBA: cesta não avisa; final apertado avisa uma vez", () => {
  const nba = (state, a, b, period, clock, name) => { const e = event(state, a, b, { period, name }); e.status.displayClock = clock; return readGame("nba", e); };
  const run = (...gs) => gs.slice(1).flatMap((g, i) => titles(gs[i], g));
  assert.deepEqual(run(nba("in", 50, 50, 3, "2:00"), nba("in", 52, 50, 3, "1:40"), nba("in", 50, 50, 3, "1:30")), []);
  assert.deepEqual(run(nba("in", 90, 88, 4, "5:20"), nba("in", 90, 88, 4, "4:58"), nba("in", 99, 88, 4, "3:00"), nba("in", 99, 97, 4, "45.2"), nba("post", 99, 97, 4, "0.0")),
    ["Final apertado", "Final: vitória de Seahawks"]);
  assert.deepEqual(run(nba("in", 99, 88, 4, "4:00"), nba("in", 99, 88, 4, "30.1"), nba("post", 99, 88, 4, "0.0")), ["Final: vitória de Seahawks"]);
  assert.deepEqual(run(nba("in", 90, 80, 4, "6:00"), nba("in", 99, 99, 4, "0.0", "STATUS_END_PERIOD"), nba("in", 99, 99, 5, "5:00")), ["Prorrogação", "Final apertado"]);
});

test("futebol: gols, intervalo, gol anulado e fim", () => {
  // o mandante (Eagles) vem primeiro
  const g = (state, away, home, { period = 1, name, clock = "10'", goals = [] } = {}) => {
    const e = event(state, away, home, { period, name });
    e.status.displayClock = clock;
    if (e.competitions[0].status) e.competitions[0].status.displayClock = clock;
    const id = Object.fromEntries(e.competitions[0].competitors.map((t) => [t.homeAway, String(t.team?.id ?? t.id)]));
    e.competitions[0].details = goals.map(([side, who, x = {}]) => ({ scoringPlay: true, team: { id: id[side] }, clock: { displayValue: clock }, athletesInvolved: [{ displayName: who }], ...x }));
    return readGame("bra", e);
  };
  const run = (...gs) => gs.slice(1).flatMap((x, i) => diff(gs[i], x).map((n) => [n.title, n.body]));
  const [abbrH, abbrA] = g("in", 0, 0).teams.map((t) => t.abbr);
  assert.deepEqual(g("in", 0, 0).teams.map((t) => t.home), [true, false]);
  assert.deepEqual(run(g("in", 0, 0), g("in", 0, 1, { clock: "23'", goals: [["home", "Pedro", { penaltyKick: true }]] })), [["Gol: Eagles", `${abbrH} 1 x 0 ${abbrA} · 23' · Pedro (pênalti)`]]);
  // a ESPN ainda não disse quem marcou o segundo
  assert.deepEqual(run(g("in", 0, 1, { goals: [["home", "Pedro"]] }), g("in", 0, 2, { clock: "30'", goals: [["home", "Pedro"]] })), [["Gol: Eagles", `${abbrH} 2 x 0 ${abbrA} · 30'`]]);
  assert.deepEqual(run(g("in", 0, 1), g("in", 0, 0, { clock: "31'" })), [["Gol anulado", `${abbrH} 0 x 0 ${abbrA} · 31'`]]);
  assert.deepEqual(run(g("in", 0, 0), g("in", 0, 0, { name: "STATUS_HALFTIME" }), g("in", 0, 0, { period: 2 }), g("post", 0, 0, { period: 2 })).map((x) => x[0]), ["Intervalo", "Final: empate"]);
});

test("copa: quem se classifica, pênaltis e campeão", () => {
  const g = (state, away, home, { leg, slug, agg, pens, name, period = 2, lg = "lib" } = {}) => {
    const e = event(state, away, home, { period, name }), c = e.competitions[0];
    e.season = { slug };
    if (leg) c.leg = { value: leg };
    c.competitors.forEach((t) => { const i = t.homeAway === "home" ? 1 : 0; if (agg) t.aggregateScore = agg[i]; if (pens) t.shootoutScore = pens[i]; });
    return readGame(lg, e);
  };
  const end = (away, home, x) => diff(g("in", away, home, x), g("post", away, home, x)).filter((n) => n.type === "final").map((n) => [n.title, n.body.replace(/^.*? · /, "")])[0];
  const { teams: [h, a] } = g("in", 0, 0);
  assert.equal(end(0, 1, {})[0], `Final: vitória de ${h.name}`); // fase de grupos
  assert.equal(end(0, 1, { leg: 1, agg: [0, 1] })[0], `Final: vitória de ${h.name}`);
  assert.deepEqual(end(0, 1, { leg: 2, agg: [3, 1] }), [`${a.name} se classifica`, "3 a 1 no agregado"]); // perdeu a volta e passou
  assert.deepEqual(end(0, 1, { leg: 2, agg: [2, 2], pens: [4, 5] }), [`${h.name} se classifica`, "5 a 4 nos pênaltis"]);
  assert.equal(end(0, 1, { leg: 2 })[0], `Final: vitória de ${h.name}`); // sem o placar da ida
  assert.deepEqual(end(1, 1, { slug: "final", pens: [3, 1] }), [`${a.name} é campeão`, "3 a 1 nos pênaltis"]);
  assert.equal(end(0, 1, { slug: "final" })[0], `${h.name} é campeão`);
  const over = (x) => titles(g("in", 0, 1, x), g("in", 0, 1, { ...x, name: "STATUS_END_PERIOD" }));
  assert.deepEqual(over({ leg: 2, agg: [1, 1] }), ["Disputa de pênaltis"]);
  assert.deepEqual(over({ leg: 2, agg: [0, 1] }), []);
  assert.deepEqual(titles(g("in", 1, 1, { slug: "final" }), g("in", 1, 1, { slug: "final", name: "STATUS_END_PERIOD" })), ["Prorrogação"]);
  // Champions: prorrogação no jogo de volta, e pênaltis se continuar tudo igual
  assert.deepEqual(over({ lg: "ucl", leg: 2, agg: [1, 1] }), ["Prorrogação"]);
  assert.deepEqual(over({ lg: "ucl", leg: 2, agg: [1, 1], period: 4 }), ["Disputa de pênaltis"]);
  assert.deepEqual(over({ lg: "ucl", leg: 2, agg: [1, 2], period: 4 }), []);
  assert.deepEqual(over({ lg: "ucl", leg: 1, agg: [0, 1] }), []);
  // Copa do Brasil e estaduais: jogo único vai direto aos pênaltis, a final pode ser em ida e volta e a taça de quem caiu cedo não dá título
  assert.deepEqual(over({ lg: "cdb", slug: "first-round" }), []);
  assert.deepEqual(titles(g("in", 1, 1, { lg: "cdb", slug: "first-round" }), g("in", 1, 1, { lg: "cdb", slug: "first-round", name: "STATUS_END_PERIOD" })), ["Disputa de pênaltis"]);
  assert.deepEqual(end(1, 1, { lg: "cdb", slug: "first-round", pens: [5, 3] }), [`${a.name} se classifica`, "5 a 3 nos pênaltis"]);
  assert.equal(end(0, 1, { lg: "min", slug: "mineiro-2026---final", leg: 1, agg: [0, 1] })[0], `Final: vitória de ${h.name}`);
  assert.equal(end(0, 1, { lg: "min", slug: "mineiro-2026---final", leg: 2, agg: [3, 1] })[0], `${a.name} é campeão`);
  assert.deepEqual(over({ lg: "min", slug: "final", leg: 2, agg: [1, 1] }), ["Disputa de pênaltis"]);
  assert.equal(end(0, 1, { lg: "car", slug: "taca-rio-final" })[0], `Final: vitória de ${h.name}`);
  assert.equal(end(0, 1, { lg: "sul", slug: "semifinals", leg: 2, agg: [0, 2] })[0], `${h.name} se classifica`);
});

test("transferências do futebol", () => {
  const d = new Date(Date.now() - 86400e3).toISOString().slice(0, 10), { read } = FEEDS.find((f) => f.name === "moves:bra");
  const [buy, back, old] = read({ rows: [
    { d, n: "Fulano", p: "ATA", k: "compra", v: "€ 5 mi", f: "Porto", t: "Santos", ti: "2674" },
    { d, n: "Beltrano", p: "MEI", k: "volta", v: "", f: "Santos", fi: "2674", t: "Vila Nova" },
    { d: "2026-01-01", n: "Antigo", p: "MEI", k: "compra", v: "", f: "Santos", fi: "2674", t: "Porto" },
    { d: null, n: "Sem data", p: "MEI", k: "compra", v: "", f: "Santos", fi: "2674", t: "Porto" }] });
  assert.deepEqual([buy.title, buy.body, buy.teams, buy.minor, buy.url], ["Transferência · Santos", "Fulano: Porto → Santos, € 5 mi", ["2674"], false, "#/transferencias/bra/2674"]);
  assert.deepEqual([back.title, back.body, back.minor], ["Transferência · Santos", "Beltrano: Santos → Vila Nova (fim do empréstimo)", true]);
  assert.equal(old, undefined);
});
