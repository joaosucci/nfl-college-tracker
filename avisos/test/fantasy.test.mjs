// Fantasy: travas, saldo e o que cada um vê do time dos outros. O serviço inteiro (contas e gravação) está em contas.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { replay, refusal, hide, readLocks, cost, checkup } from "../src/fantasy.js";

const slots = ["QB", "RB", "FLEX", "DEF"];
const players = { q1: ["Q1", "1", "QB"], q2: ["Q2", "2", "QB"], r1: ["R1", "1", "RB"], r2: ["R2", "2", "RB"], w2: ["W2", "2", "WR"], D1: ["D1", "1", "DEF"] };
const rules = { budget: 100, minBudget: 100, slots, price: { min: { QB: 10, RB: 2, WR: 2, DEF: 3 } } };
const a = { k: "2-17", ed: "teste", price: { q1: 40, q2: 60, r1: 20, r2: 30, w2: 20, D1: 10 }, done: 1 };
const b = { k: "2-18", ed: "teste", price: { q1: 45, q2: 50, r1: 21, r2: 30, w2: 20, D1: 10 } };
const data = { rules, players, rounds: [{ k: "2-16", price: {} }, a, b] };
const now = 1000, locks = { 1: 500, 2: 2000 }; // o time 1 já começou
const full = { team: ["q1", "r1", "w2", "D1"], cap: "q1" };
const no = (old, next, wallet = 100, cur = a) => refusal(data, cur, locks, now, old, next, wallet);

test("time: vagas, repetidos e capitão", () => {
  const free = (team, cap = null) => refusal(data, a, {}, now, null, { team, cap }, 100);
  assert.equal(free(["q1", "r1", "w2", "D1"], "r1"), "");
  assert.equal(free([null, null, null, null]), "");
  assert.equal(free([null, "r1", "r2", null]), "");
  for (const bad of ["x", ["q1"], ["r1", null, null, null], [null, "w2", null, null], [null, "r1", "r1", null], ["toString", null, null, null], [1, null, null, null], [null, null, "D1", null]]) assert.equal(free(bad), "time", JSON.stringify(bad));
  assert.equal(free(["q1", null, null, null], "r1"), "time");
  assert.equal(refusal({ ...data }, { ...a, max: 2 }, {}, now, null, { team: ["q1", "r1", null, "D1"], cap: null }, 100), "max");
});

test("trava: quem começou não entra, não sai e não troca a braçadeira", () => {
  assert.equal(no(null, { team: ["q1", null, null, null], cap: null }), "trava");
  assert.equal(no(full, { team: ["q2", "r1", null, "D1"], cap: null }), "trava");
  assert.equal(no(full, { team: ["q1", "r1", "r2", "D1"], cap: "q1" }), "");
  assert.equal(no(full, { ...full, cap: "w2" }), "trava");
  assert.equal(no({ ...full, cap: "w2" }, { ...full, cap: "q1" }), "trava");
  assert.equal(no({ ...full, cap: null }, { ...full, cap: "w2" }), "");
  assert.equal(no({ team: [null, "r2", "r1", null], cap: null }, { team: [null, "r1", "r2", null], cap: null }), ""); // só mudou de vaga
});

test("saldo: valoriza com o time, volta ao mínimo e vale o time da rodada anterior", () => {
  assert.equal(no(null, { team: ["q2", "r2", "w2", null], cap: null }), "saldo");
  assert.equal(cost(full.team, a, data), 90);
  assert.equal(cost(["q1", "novo", null, null], { price: {} }, { rules, players: { ...players, novo: ["N", "2", "RB"] } }), 12);
  const up = replay(data, "teste", { "2-17": full });
  assert.deepEqual([up.wallet, up.rounds["2-18"]], [106, { ...full, wallet: 106 }]);
  assert.equal(replay(data, "teste", { "2-17": { team: ["q2", null, null, null], cap: null } }).wallet, 100);
  assert.deepEqual(replay(data, "teste", {}), { rounds: {}, wallet: 100 });
  // os preços subiram mais que o saldo: dá para baratear o time, não para encarecer
  assert.equal(no({ team: [null, "r2", null, null], cap: null }, { team: [null, null, "w2", null], cap: null }, 10), "");
});

test("os outros só veem quem já começou a jogar", () => {
  assert.deepEqual(hide({ ...full, cap: "w2", wallet: 100 }, data, locks, now), { team: ["q1", "r1", "?", "D1"], cap: "?", wallet: 100 });
  assert.deepEqual(hide({ team: [null, null, null, null], cap: null }, data, locks, now), { team: [null, null, null, null], cap: null });
});

test("travas pelo placar da ESPN", () => {
  const ev = (state, date, ...ids) => ({ date: new Date(date).toISOString(), status: { type: { state } }, competitions: [{ competitors: ids.map((id) => ({ team: { id } })) }] });
  assert.deepEqual(readLocks({ events: [ev("pre", 9e3, "1", "2"), ev("in", 9e3, "3", "4"), ev("post", 100, "5", "6")] }, now), { 1: 9e3, 2: 9e3, 3: now, 4: now, 5: 100, 6: 100 });
});

test("aviso de fechamento: o que falta no time", () => {
  const p = { players: { ...players, q1: ["Q1", "1", "QB", "Out"], r2: ["R2", "9", "RB", ""] } };
  assert.equal(checkup(p, undefined, locks), "Você ainda não montou o time.");
  assert.equal(checkup(p, { team: [null, null], cap: null }, locks), "Você ainda não montou o time.");
  assert.equal(checkup(p, { team: ["q1", "r2", null, "D1"], cap: null }, locks), "Falta 1 vaga. Q1 está fora. R2 não joga nesta rodada. Falta o capitão.");
  assert.equal(checkup(p, { team: ["q2", "r1", "w2", "D1"], cap: "q2" }, locks), "Seu time está completo.");
});
