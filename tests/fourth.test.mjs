// 4ª descida: situações em que a resposta é conhecida, e os números perto dos do nfl4th.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const { fourthDown, toGoal4, set } = createRequire(import.meta.url)("../site/fourth.js");
set(JSON.parse(readFileSync(new URL("../site/data/fourth-nfl.json", import.meta.url))));
const run = (o) => fourthDown({ sd: 0, gs: 2700, yl: 50, togo: 10, to: 3, dto: 3, recv: 0, spread: 0, ...o });
const best = (o) => ["go", "fg", "punt"].filter((k) => o[k] != null).sort((a, b) => o[b] - o[a])[0];

test("escolhas óbvias", () => {
  assert.equal(best(run({ togo: 1 })), "go");
  assert.equal(best(run({ togo: 15, yl: 85 })), "punt");
  assert.equal(best(run({ sd: -2, gs: 5, yl: 15 })), "fg");
  assert.equal(best(run({ sd: -4, gs: 20, yl: 15 })), "go");
  assert.equal(run({ sd: -4, gs: 4, yl: 15 }).fg, 0);
});
test("chute longe demais e punt perto demais não aparecem", () => {
  assert.equal(run({ yl: 70 }).fg, null);
  assert.equal(run({ yl: 20 }).punt, null);
});
test("todas as chances ficam entre 0 e 1", () => {
  for (const sd of [-21, -3, 0, 7, 28]) for (const gs of [1, 119, 1799, 1801, 1830, 3500]) for (const yl of [1, 33, 50, 99]) for (const togo of [1, 9, 25]) {
    const o = run({ sd, gs, yl, togo });
    for (const k of ["go", "fg", "punt"]) assert.ok(o[k] == null || (o[k] >= 0 && o[k] <= 1), `${k} ${JSON.stringify({ sd, gs, yl, togo })} ${o[k]}`);
  }
});
test("campo certo no punt do mandante, em que a ESPN troca o yardsToEndzone", () => {
  assert.equal(toGoal4({ possessionText: "BAL 36", yardsToEndzone: 36 }, { abbreviation: "BAL" }), 64);
  assert.equal(toGoal4({ possessionText: "TEN 23", yardsToEndzone: 23 }, { abbreviation: "LV" }), 23);
  assert.equal(toGoal4({ possessionText: "50", yardsToEndzone: 50 }, { abbreviation: "LV" }), 50);
});
