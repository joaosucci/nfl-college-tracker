// A conta de pontos do fantasy existe duas vezes: em Python (o que vale) e em JavaScript (ao vivo). Aqui as duas têm de dar igual.
// Rodar: node --test tests/fantasy.test.mjs   (JOGOS=pasta compara também os jogos guardados nela, um resumo da ESPN por arquivo)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const { points } = JSON.parse(fs.readFileSync(at("scripts/fantasy_rules.json"), "utf8"));
const js = vm.runInNewContext(`${fs.readFileSync(at("site/fantasy-points.js"), "utf8")}; fantasyPoints`);
const py = (games) => JSON.parse(execFileSync("python3", ["-c", `import json,sys; sys.path.insert(0, ${JSON.stringify(at("scripts"))}); import fantasy
print(json.dumps([fantasy.score_game(g["box"], g["plays"], dict(g["scores"])) for g in json.load(sys.stdin)]))`], { input: JSON.stringify(games), maxBuffer: 1e9 }).toString());

const group = (name, keys, ...rows) => ({ name, keys, athletes: rows.map(([id, displayName, ...stats]) => ({ athlete: { id, displayName }, stats })) });
const play = (team, text) => ({ team: { id: team }, text });
const GAME = {
  scores: [["1", 38], ["2", 9]],
  box: [
    { team: { id: "1" }, statistics: [
      group("passing", ["completions/passingAttempts", "passingYards", "passingTouchdowns", "interceptions", "sacks-sackYardsLost"], ["10", "Ana Passe", "20/30", "250", "2", "1", "0-0"]),
      group("rushing", ["rushingYards", "rushingTouchdowns"], ["10", "Ana Passe", "-5", "0"], ["11", "Bia Corre", "101", "1"]),
      group("receiving", ["receptions", "receivingYards", "receivingTouchdowns"], ["12", "Caio Pega", "7", "83", "2"]),
      group("fumbles", ["fumbles", "fumblesLost", "fumblesRecovered"], ["11", "Bia Corre", "1", "1", "0"]),
      group("defensive", ["sacks"], ["13", "Davi Sack", "1.5"], ["14", "Edu Sack", "0.5"]),
      group("interceptions", ["interceptions"], ["14", "Edu Sack", "1"]),
      group("kicking", ["fieldGoalsMade/fieldGoalAttempts", "extraPointsMade/extraPointAttempts"], ["15", "Fabi Chuta", "2/3", "2/3"]),
    ] },
    { team: { id: "2" }, statistics: [group("kicking", ["fieldGoalsMade/fieldGoalAttempts", "extraPointsMade/extraPointAttempts"], ["25", "Gil Chuta", "3/3", "0/0"]), group("passing", ["passingYards", "passingTouchdowns", "interceptions", "sacks-sackYardsLost"], ["27", "Hugo Passe", "50", "0", "1", "3-20"]), group("rushing", ["rushingYards"], ["26", "Sem Números"])] },
  ],
  plays: [
    play("1", "Caio Pega 20 Yd pass from Ana Passe (Ana Passe Pass to Caio Pega for Two-Point Conversion)"), play("1", "Bia Corre 3 Yd Run (Bia Corre Run for Two-Point Conversion)"),
    play("1", "Fabi Chuta 39 Yd Field Goal"), play("1", "Fabi Chuta 55 Yd Field Goal"), play("2", "Gil Chuta 40 Yd Field Goal"), play("2", "Gil Chuta 49 Yd Field Goal"), play("2", "Gil Chuta 20 Yd Field Goal"),
    play("1", "Edu Sack 30 Yd Interception Return (Two-Point Pass Conversion Failed)"), play("1", "Team Safety"), play("1", "Caio Pega 9 Yd pass from Ana Passe (Two-Point Pass Conversion Failed. Edu Sack Interception Return)"),
  ],
};
// valores do plano, para o teste não mudar junto com o balanceamento
const PLAN = { passYard: 0.04, passTD: 4, interception: -2, rushYard: 0.1, rushTD: 6, reception: 0.5, recYard: 0.1, recTD: 6, fumbleLost: -2, twoPoint: 2, fg: [[39, 3], [49, 4], [99, 5]], fgMissed: -1, xp: 1, xpMissed: -1,
  sack: 1, takeaway: 2, safety: 2, defTD: 6, allowed: [[0, 10], [6, 7], [13, 4], [20, 1], [27, 0], [34, -1], [999, -4]] };

test("pontos de cada tipo de lance", () => {
  assert.deepEqual({ ...js(GAME.box, GAME.plays, GAME.scores, PLAN) }, {
    10: 17.5, // 10 + 8 - 2 - 0,5 e a conversão que passou (2)
    11: 16.1, // 10,1 + 6 - 2 e a conversão que correu (2)
    12: 25.8, // 3,5 + 8,3 + 12 + 2
    15: 8, // 3 + 5 - 1 e 2 - 1
    25: 11, // 4 + 4 + 3
    27: 0,
    D1: 17, // sofreu 9 (4), 3 sacks, 1 interceptação, TD e safety
    D2: -2, // sofreu 38 (-4), 1 fumble recuperado
  });
});
test("Python e JavaScript dão o mesmo", () => {
  const games = [GAME, ...(process.env.JOGOS ? fs.readdirSync(process.env.JOGOS).map((f) => JSON.parse(fs.readFileSync(`${process.env.JOGOS}/${f}`))) : [])];
  py(games).forEach((want, i) => assert.deepEqual({ ...js(games[i].box, games[i].plays, games[i].scores, points) }, want, `jogo ${i}`));
});
test("quem sai da lista e volta mantém o preço; quem chega entra no mínimo", () => {
  const out = execFileSync("python3", ["-c", `import json,sys; sys.path.insert(0, ${JSON.stringify(at("scripts"))}); import fantasy
a, b = ["A", "1", "QB", ""], ["B", "1", "QB", ""]
away = fantasy.moved({"1": 20.0}, {}, {"2": b})
print(json.dumps([away, fantasy.moved(away, {"1": 30.0}, {"1": a, "2": b}), fantasy.PRICE["min"]["QB"]]))`]).toString();
  const [away, back, low] = JSON.parse(out);
  assert.deepEqual(away, { 1: 20, 2: low });
  assert.deepEqual(back, { 1: 21, 2: low });
});
test("a rodada do Super Bowl abre na semana em que a ESPN o põe, e espera se ele ainda não aparece", () => {
  const run = (bowl) => JSON.parse(execFileSync("python3", ["-c", `import json,sys; sys.path.insert(0, ${JSON.stringify(at("scripts"))}); import fantasy
game = lambda note: [{"id": "1", "at": 0, "state": "post", "off": False, "note": note}]
fantasy.board = lambda season, k: game("") if k == "3-3" else {"3-4": game("Pro Bowl"), "3-5": [], **json.loads(sys.argv[1])}.get(k)
fantasy.fetch_points = lambda games: {g["id"]: {"9": 10} for g in games}
d = {"season": 2026, "stats": {}, "players": {}, "rounds": [{"k": "3-3", "ed": "playoffs", "price": {}, "games": {}}]}
fantasy.refresh(d, 1000000)
print(json.dumps([[r["k"], bool(r.get("done")), r["ed"]] for r in d["rounds"]]))`, JSON.stringify(bowl)]).toString());
  const sb = [{ id: "2", at: 0, state: "pre", off: true, note: "Super Bowl LXI" }];
  assert.deepEqual(run({ "3-4": sb }), [["3-3", true, "playoffs"], ["3-4", false, "playoffs"]]);
  assert.deepEqual(run({ "3-5": sb }), [["3-3", true, "playoffs"], ["3-5", false, "playoffs"]]);
  assert.deepEqual(run({}), [["3-3", false, "playoffs"]]);
});
