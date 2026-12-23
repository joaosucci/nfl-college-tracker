// UFC: um evento com várias lutas, no formato do placar da ESPN.
import test from "node:test";
import assert from "node:assert/strict";
import { readEvent, diff } from "../src/games.js";
import { morningText } from "../src/manha.js";
import { FEEDS } from "../src/feeds.js";

const H = 3600e3, at = (ms) => new Date(Date.now() + ms).toISOString();
const type = (state, name = "STATUS_X") => ({ type: { state, name } });
const fight = (id, a, b, o = {}) => ({
  id: String(id), date: o.date || at(-H), status: { ...type(o.state || "pre", o.name), period: o.period || 0, displayClock: "2:10" },
  details: (o.said || []).map((text) => ({ type: { text } })),
  competitors: [[b, 2], [a, 1]].map(([n, order]) => ({ id: String(id * 10 + order), order, winner: o.won === order, athlete: { displayName: n, shortName: n } })),
});
const card = (o1 = {}, o2 = {}, o3 = {}, state = "in") => ({
  id: "9", name: "UFC 999", date: at(-H), status: type(state),
  competitions: [fight(1, "Ana", "Bia", { date: at(-H), ...o1 }), fight(2, "Caio", "Davi", { date: at(2 * H), ...o2 }), fight(3, "Edu", "Fábio", { date: at(2 * H), ...o3 })].map((c, i) => (i ? { ...c, date: "2027-01-17T01:00Z" } : c)),
});
const news = (prev, now) => { const old = new Map(readEvent("ufc", prev).map((g) => [g.id, g])); return readEvent("ufc", now).flatMap((g) => diff(old.get(g.id), g).map((n) => [g.id, n.title, n.body, n.minor])); };

test("evento e lutas: o começo é de quem segue a liga; a luta, de quem segue o lutador", () => {
  const games = readEvent("ufc", card());
  assert.deepEqual(games.map((g) => [g.id, g.page, g.part, g.teams.map((t) => t.name).join(" x ")]), [["9", undefined, undefined, ""], ["9-1", "9", true, "Ana x Bia"], ["9-2", "9", true, "Caio x Davi"], ["9-3", "9", true, "Edu x Fábio"]]);
  assert.deepEqual(news(card({}, {}, {}, "pre"), card({ state: "in" })), [["9", "Começou o evento", "UFC 999 · Edu x Fábio", false], ["9-1", "Começou a luta", "Ana x Bia", true], ["9-2", "É a próxima luta", "Caio x Davi", true]]);
});

test("resultado: preliminar só para quem segue o lutador; card principal para todos", () => {
  const on = { state: "in" };
  assert.deepEqual(news(card(on), card({ state: "post", won: 2, period: 2, said: ["Results", "Unofficial Winner Kotko"] })), [["9-1", "Vitória de Bia", "Sobre Ana · nocaute, 2º round", true]]);
  assert.deepEqual(news(card({}, {}, on), card({}, {}, { state: "post", won: 1, period: 5, said: ["Unofficial Winner Decision"] }, "post")), [["9-3", "Vitória de Edu", "Sobre Fábio · decisão dos juízes, 5º round", false]]);
  assert.deepEqual(news(card({}, on), card({}, { name: "STATUS_CANCELED", state: "post" })), [["9-2", "Luta cancelada", "Caio x Davi", false]]);
});

test("luta que acaba antes de a ESPN dizer quem venceu", () => {
  const read = (o) => readEvent("ufc", card(o))[1];
  const prev = read({ state: "in" }), end = read({ state: "post", period: 3 });
  assert.deepEqual(diff(prev, end), []);
  assert.equal(end.state, "in"); // continua sendo vigiada
  assert.deepEqual(diff(end, read({ state: "post", period: 3, won: 1 })).map((n) => n.title), ["Vitória de Ana"]);
  end.since -= 5 * 60e3;
  assert.deepEqual(diff(end, read({ state: "post", period: 3 })).map((n) => n.title), ["Luta sem vencedor"]);
});

test("resumo da manhã e notícias do lutador", () => {
  const [, one, two] = readEvent("ufc", card({ state: "post", won: 1, period: 1, said: ["Unofficial Winner Submission"] }, { state: "post", period: 3 }, {}, "post"));
  assert.equal(morningText([one, two], []), "Ana venceu Bia (finalização, 1º round)\nCaio x Davi: sem vencedor");
  const feed = FEEDS.find((f) => f.name === "news:ufc");
  const [item] = feed.read({ articles: [{ id: 5, type: "dStory", headline: "Volta marcada", published: at(-H), categories: [{ type: "athlete", athleteId: 77, description: "Ana Souza" }] }] });
  assert.deepEqual([item.teams, item.title, item.body], [["77"], "Notícia · Ana Souza", "Volta marcada"]);
});
