// Finalizações e pressão do futebol (site/shots.js): as duas medidas de posição da ESPN, o que conta como finalização e a barra de cada minuto.
// Rodar: node --test tests/shots.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const code = fs.readFileSync(new URL("../site/shots.js", import.meta.url), "utf8");
const pages = {}, asked = [];
const { spPlay, spScale, shotsOf, pressure, scPlays, xgSum } = vm.runInNewContext(`${code}; ({ spPlay, spScale, shotsOf, pressure, scPlays, xgSum })`, {
  document: { addEventListener() {} }, espnCore: () => "https://x", espn: async (u) => { const n = +/page=(\d+)/.exec(u)[1]; asked.push(n); return { pageCount: Object.keys(pages).length, items: pages[n] || [] }; },
});
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} e ${b}`);
const ref = (kind, id) => ({ $ref: `http://sports.core.api.espn.com/v2/sports/soccer/leagues/x/seasons/2026/${kind}/${id}?lang=en` });
const raw = (type, team, x, y, more = {}) => ({ id: `${type}${x}${more.sec ?? ""}`, type: { type, text: "Shot" }, shortText: "Ana Chuta Shot", team: ref("teams", team), participants: [{ athlete: ref("athletes", 7) }],
  period: { number: more.q || 1 }, clock: { value: more.sec || 0, displayValue: "1'" }, addedClock: { value: more.add || 0 }, fieldPositionX: x, fieldPositionY: y, valid: true, ...more });

test("lance da ESPN", () => {
  const p = spPlay(raw("goal", 10, 90, 40, { expectedGoals: 0.4, sec: 2700, add: 90 }));
  assert.deepEqual([p.team, p.who, p.n, p.t, p.xg], ["10", "7", "Ana Chuta", 2790, 0.4]);
  assert.equal(spPlay(raw("goal", 10, 0, 0)).x, null, "0 e 0 é sem posição");
});
test("a medida antiga vira a nova", () => {
  const [a] = spScale([raw("goal", 10, 0.2, 0.3, { fieldPosition2X: 0, fieldPosition2Y: 0.53 })].map(spPlay));
  [[a.x, 90], [a.y, 70], [a.x2, 100], [a.y2, 47]].forEach(([v, want]) => near(v, want));
  const now = [spPlay(raw("goal", 10, 90, 40))];
  assert.equal(spScale(now), now);
});
test("o que é finalização", () => {
  const kinds = ["goal", "goal---header", "penalty---scored", "penalty---saved", "shot-on-target", "shot-off-target", "shot-blocked", "shot-hit-woodwork", "goal-kick", "save", "pass", "assists-shot"];
  assert.equal(shotsOf(kinds.map((k) => spPlay(raw(k, 10, 90, 50)))).map((s) => s.kind).join(" "), "goal goal goal on on off block post");
  const out = [raw("goal", 10, 90, 50, { ownGoal: true }), raw("penalty---scored", 10, 88, 50, { shootout: true }), raw("goal", 10, 90, 50, { valid: false })];
  assert.equal(shotsOf(out.map(spPlay)).length, 0, "gol contra, disputa de pênaltis e lance anulado ficam fora");
  near(xgSum([{ xg: 0.5 }, { xg: null }, { xg: 0.25 }]), 0.75);
});
test("pressão de cada minuto", () => {
  const plays = Array.from({ length: 45 }, (_, m) => Array.from({ length: 10 }, (_, i) => raw("pass", m < 20 ? 1 : 2, 85, 50, { sec: m * 60 + i }))).flat().map(spPlay);
  const [first, second] = pressure(plays, "1", true);
  assert.equal(first.v.length, 45);
  assert.ok(first.v[5] > 0.9 && first.v[40] < -0.9);
  assert.equal(second.v.length, 0, "ao vivo, o segundo tempo já tem o lugar dele");
  assert.equal(pressure(plays.slice(0, 60).map((p, i) => ({ ...p, t: i * 45 })), "1", false), null, "só com os lances principais não dá para medir");
});
test("ao vivo, só a última página é pedida de novo", async () => {
  pages[1] = [raw("pass", 1, 60, 50)];
  await scPlays("x", "9", false);
  pages[2] = [raw("goal", 1, 90, 50)];
  asked.length = 0;
  assert.equal((await scPlays("x", "9", false)).length, 2);
  assert.equal((await scPlays("x", "9", false)).length, 2);
  assert.deepEqual(asked, [1, 2, 2]);
  await scPlays("x", "9", true);
  await scPlays("x", "9", true);
  assert.deepEqual(asked, [1, 2, 2, 1, 2], "no fim baixa tudo uma vez");
});
