// Fórmula 1: a etapa com as sessões, no formato do placar da ESPN.
import test from "node:test";
import assert from "node:assert/strict";
import { readEvent, diff } from "../src/games.js";
import { morningText } from "../src/manha.js";
import { FEEDS } from "../src/feeds.js";

const H = 3600e3, at = (ms) => new Date(Date.now() + ms).toISOString();
const NAMES = { 868: "Lewis Hamilton", 4665: "Max Verstappen", 5579: "Lando Norris", 5829: "Kimi Antonelli" };
const run = (id, abbreviation, state = "pre", o = {}) => ({
  id: String(id), type: { abbreviation }, date: o.date || at(-H), status: { period: o.lap || 0, type: { state, name: o.name || "STATUS_X" } },
  competitors: (o.order || [868, 4665, 5579, 5829]).map((a, i) => ({ id: String(a), order: i + 1, athlete: { displayName: NAMES[a] } })),
});
const gp = (...runs) => ({ id: "7", name: "Lenovo Chinese Grand Prix", date: at(-H), status: { type: { state: "in" } }, competitions: runs });
const news = (prev, now) => { const old = new Map(readEvent("f1", prev).map((g) => [g.id, g])); return readEvent("f1", now).flatMap((g) => diff(old.get(g.id), g).map((n) => [g.page, n.type, n.title, n.body])); };

test("corrida: antes da largada, começo e vencedor", () => {
  assert.deepEqual(news(gp(run(1, "Race", "pre", { date: at(H) })), gp(run(1, "Race", "pre", { date: at(20 * 60e3) }))), [["7/race", "soon", "Corrida em 20 min", "GP da China"]]);
  assert.deepEqual(news(gp(run(1, "Race")), gp(run(1, "Race", "in"))), [["7/race", "start", "Começou a corrida", "GP da China"]]);
  assert.deepEqual(news(gp(run(1, "Race", "in")), gp(run(1, "Race", "post"))), [["7/race", "final", "Lewis Hamilton vence o GP da China", "1º Lewis Hamilton, 2º Max Verstappen, 3º Lando Norris"]]);
  assert.deepEqual(news(gp(run(1, "Race")), gp(run(1, "Race", "post", { name: "STATUS_CANCELED" }))), [["7/race", "final", "Corrida cancelada", "GP da China"]]);
});

test("quali e sprint; treino não avisa", () => {
  const all = (state) => gp(run(1, "FP1", state), run(2, "SS", state), run(3, "SR", state), run(4, "Qual", state));
  assert.deepEqual(news(all("in"), all("post")).map((n) => n[2]), ["Lewis Hamilton larga em 1º na sprint", "Lewis Hamilton vence a sprint", "Pole de Lewis Hamilton"]);
  assert.deepEqual(news(all("pre"), all("in")).map((n) => n[2]), ["Começou: quali da sprint", "Começou a sprint", "Começou: quali"]);
});

test("ultrapassagem e volta não mudam nada", () => {
  const read = (o) => JSON.stringify(readEvent("f1", gp(run(1, "Race", "in", { date: "2027-03-14T15:00Z", ...o }))));
  assert.equal(read({ lap: 3 }), read({ lap: 9, order: [5829, 868, 5579, 4665] }));
});

test("quem segue piloto ou equipe recebe; ninguém segue treino", () => {
  const [practice, race] = readEvent("f1", gp(run(1, "FP1"), run(2, "Race")));
  assert.equal(practice.teams.length, 0);
  assert.ok(["868", "106842"].every((id) => race.teams.some((t) => t.id === id)));
});

test("resumo da manhã e notícias", () => {
  assert.equal(morningText(readEvent("f1", gp(run(2, "Race", "post"))), []), "Corrida, GP da China: 1º Lewis Hamilton, 2º Max Verstappen, 3º Lando Norris");
  const feed = FEEDS.find((f) => f.name === "news:f1"), site = { conferences: [{ teams: [{ id: 868, name: "Lewis Hamilton" }, { id: 4472, name: "Sergio Pérez" }] }, { teams: [{ id: 106842, name: "Ferrari" }] }] };
  const article = (id, headline, href) => ({ id, type: "dStory", headline, published: at(-H), categories: [], links: { web: { href } } });
  const items = feed.read({ articles: [article(1, "Ferrari surpreende e renova com Hamilton", "https://www.espn.com.br/f1/artigo/_/id/1"), article(2, "Despedida de Tevez", "https://www.espn.com.br/futebol/artigo/_/id/2")] }, site);
  assert.deepEqual(items.map((i) => [i.id, i.teams, i.title]), [["1", ["868", "106842"], "Notícia · Fórmula 1"]]);
});
