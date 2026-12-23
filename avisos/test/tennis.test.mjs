// Tênis: o placar do dia da ESPN, com uma partida por evento.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readEvent, diff } from "../src/games.js";
import { morningText } from "../src/manha.js";
import { FEEDS } from "../src/feeds.js";
import { eventsOf } from "../src/leagues.js";
import { TOURS, BIG, tennisUrls } from "../src/tennis.js";

const at = (ms) => new Date(Date.now() + ms).toISOString();
const DATE = at(-3600e3), DAY = new Date(Date.parse(DATE) - 3 * 3600e3).toISOString().slice(0, 10);
// sets: "6-4 3-6 2-1*" (com * = em andamento), do ponto de vista do primeiro
const match = (o = {}) => {
  const sets = (o.sets || "").split(" ").filter(Boolean).map((s) => ({ on: s.endsWith("*"), v: s.replace("*", "").split("-").map(Number) }));
  const line = (me) => sets.map(({ on, v }) => (on ? { value: v[me] } : { value: v[me], winner: v[me] > v[1 - me] }));
  const who = o.who || [["11745", "Joao Fonseca", "J. Fonseca"], ["2375", "Alexander Zverev", "A. Zverev"]];
  return {
    id: `${o.tid || "188"}-2026`, uid: `s:850~l:${o.wta ? 900 : 851}~e:1`, competitionId: "77", date: o.date || DATE, name: "Copa X presented by Y", timeValid: o.timeValid, competitionType: { id: o.kind || "1" }, round: o.round || 4, status: o.state || "pre",
    fullStatus: { type: { state: o.state || "pre", name: o.name || "STATUS_X" } },
    competitors: [1, 0].map((i) => ({ id: who[i][0], order: i + 1, displayName: who[i][1], shortName: who[i][2], winner: o.won === i, linescores: line(i) })),
  };
};
const news = (prev, now) => diff(readEvent("ten", match(prev))[0], readEvent("ten", match(now))[0]).map((n) => [n.type, n.title, n.body, n.minor]);
const on = { state: "in" }, end = { state: "post", name: "STATUS_FINAL" };

test("mesmos torneios do site", () => {
  const py = readFileSync(new URL("../../scripts/tennis.py", import.meta.url), "utf8").split("\nTOURS = {")[1].split("\n}")[0];
  const rows = [...py.matchAll(/"(\d+)": \("([^"]+)", "([^"]*)", "([^"]*)"/g)].map((m) => m.slice(1)), top = (c) => ["GS", "1000", "Finals", "OLI"].includes(c);
  assert.ok(rows.length > 80);
  assert.deepEqual(TOURS, Object.fromEntries(rows.map(([id, n]) => [id, n])));
  assert.deepEqual(BIG, Object.fromEntries(rows.map(([id, , m, w]) => [id, (top(m) ? "m" : "") + (top(w) ? "w" : "")]).filter(([, s]) => s)));
});

test("leitura: quem joga, página do dia e o que fica de fora", () => {
  const [g] = readEvent("ten", match(on));
  assert.deepEqual([g.id, g.page, g.part, g.teams], ["77", `188-2026~${DAY}`, true, [{ id: "11745", name: "J. Fonseca" }, { id: "2375", name: "A. Zverev" }]]);
  const [d] = readEvent("ten", match({ kind: "3", who: [["1-2", "R. Matos / O. Luz"], ["3-4", "M. Arevalo / M. Pavic"]] }));
  assert.deepEqual([d.sides, d.teams.map((t) => t.id)], [["Matos / Luz", "Arevalo / Pavic"], ["1", "2", "3", "4"]]);
  assert.equal(readEvent("ten", match({ round: 12 })).length, 0); // qualifying
  assert.equal(readEvent("ten", match({ tid: "504", wta: true })).length, 0); // WTA 125
  assert.equal(readEvent("ten", match({ who: [["11745", "Joao Fonseca", "J. Fonseca"], ["-1", "TBD", "TBD"]] })).length, 0);
  assert.equal(readEvent("ten", match({ tid: "99999" }))[0].tour, "Copa X");
});

test("partida: começo, sets e resultado, só para quem segue o tenista", () => {
  assert.deepEqual(news({}, on), [["start", "Começou a partida", "J. Fonseca x A. Zverev · Wimbledon, oitavas", true]]);
  assert.deepEqual(news({ ...on, sets: "5-4*" }, { ...on, sets: "5-5*" }), []);
  assert.deepEqual(news({ ...on, sets: "5-6*" }, { ...on, sets: "5-7 0-0*" }), [["quarter", "Fim do 1º set", "A. Zverev 1 x 0 J. Fonseca · 7-5", true]]);
  assert.deepEqual(news({ ...on, sets: "5-7 6-3 5-4*" }, { ...end, sets: "5-7 6-3 6-4", won: 0 }), [["final", "Vitória de J. Fonseca", "Sobre A. Zverev · 5-7 6-3 6-4 · Wimbledon, oitavas", true]]);
  assert.deepEqual(news({ ...on, sets: "5-7 1-3*" }, { ...end, name: "STATUS_RETIRED", sets: "5-7 1-3", won: 1 }), [["final", "Vitória de A. Zverev", "Sobre J. Fonseca · 7-5 3-1 · desistência · Wimbledon, oitavas", true]]);
  assert.deepEqual(news({}, { ...end, name: "STATUS_WALKOVER", won: 0 }), [["final", "Vitória de J. Fonseca", "Sobre A. Zverev · W.O. · Wimbledon, oitavas", true]]);
  assert.deepEqual(news({}, { state: "post", name: "STATUS_CANCELED" }), [["final", "Partida cancelada", "J. Fonseca x A. Zverev · Wimbledon, oitavas", true]]);
});

test("chuva: interrompida uma vez e segue sendo vigiada", () => {
  const sus = { state: "post", name: "STATUS_SUSPENDED", sets: "6-4 2-2*" };
  assert.deepEqual(news({ ...on, sets: "6-4 2-2*" }, sus), [["start", "Partida interrompida", "J. Fonseca x A. Zverev · 6-4", true]]);
  assert.deepEqual(news(sus, sus), []);
  assert.deepEqual(news(sus, { ...on, sets: "6-4 2-3*" }), []);
  assert.equal(readEvent("ten", match(sus))[0].state, "in");
});

test("final de torneio grande vai para quem segue o tênis todo", () => {
  const f = { round: 7 };
  assert.deepEqual(news({ ...f, ...on }, { ...f, ...end, sets: "6-4 6-4 6-4", won: 0 }), [["final", "Título de J. Fonseca", "Sobre A. Zverev · 6-4 6-4 6-4 · Wimbledon, final", false]]);
  assert.equal(news({ ...f, tid: "299", ...on }, { ...f, tid: "299", ...end, sets: "6-4 6-4", won: 0 })[0][3], true); // ATP 250
  assert.equal(news({ ...f, tid: "42", kind: "3" }, { ...f, tid: "42", kind: "3", ...on })[0][3], true); // duplas
  assert.equal(readEvent("ten", match(f))[0].part, false); // o fim pede a atualização do site
});

test("lembrete antes da partida e partida sem horário", () => {
  const [far] = readEvent("ten", match({ date: at(40 * 60e3) })), [near] = readEvent("ten", match({ date: at(25 * 60e3) }));
  assert.deepEqual(diff(far, near).map((n) => n.title), ["Começa em cerca de 25 min"]);
  assert.equal(readEvent("ten", match({ date: at(25 * 60e3), timeValid: false }))[0].soon, null);
});

test("acaba antes de a ESPN dizer quem venceu", () => {
  const read = (o) => readEvent("ten", match(o))[0];
  const prev = read({ ...on, sets: "6-4 5-4*" }), late = read({ ...end, sets: "6-4 6-4" });
  assert.deepEqual(diff(prev, late), []);
  assert.deepEqual(diff(late, read({ ...end, sets: "6-4 6-4", won: 0 })).map((n) => n.title), ["Vitória de J. Fonseca"]);
});

test("endereços do dia e resposta de dia vazio", () => {
  const dates = (iso) => tennisUrls(Date.parse(iso)).map((u) => u.slice(-8));
  assert.deepEqual(dates("2027-01-20T07:45:00Z"), ["20270119", "20270120"]); // Australian Open: sessão do dia ainda em quadra
  assert.deepEqual(dates("2027-01-20T18:00:00Z"), ["20270120"]);
  assert.deepEqual(eventsOf("ten", { sports: [{ id: "850" }] }), []);
  assert.throws(() => eventsOf("ten", {}));
});

test("resumo da manhã e notícias do tenista", () => {
  const read = (o) => readEvent("ten", match(o))[0];
  assert.equal(morningText([read({ ...end, sets: "6-4 6-4", won: 1 }), read(on), read({ state: "post", name: "STATUS_POSTPONED" })], []), "A. Zverev venceu J. Fonseca (4-6 4-6)\nJ. Fonseca x A. Zverev (em andamento)\nJ. Fonseca x A. Zverev: adiada");
  const site = { conferences: [{ teams: [{ id: "11745", name: "João Fonseca", short: "J. Fonseca", rk: 46 }, { id: "9", name: "Thiago Seyboth Wild", short: "T. Seyboth Wild", rk: 87 }] }] };
  const art = (id, headline, path) => ({ id, type: "dStory", headline, published: at(-3600e3), links: { web: { href: `https://www.espn.com.br/${path}/artigo/_/id/${id}` } } });
  const got = FEEDS.find((f) => f.name === "news:ten").read({ articles: [art(1, "Fonseca desiste de Brisbane", "tenis"), art(2, "Fonseca marca pelo Flamengo", "futebol")] }, site);
  assert.deepEqual(got.map((i) => [i.id, i.teams]), [["1", ["11745"]]]);
});
