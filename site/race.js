/* Briga pelos playoffs da NFL ao vivo: a classificação como se os jogos em andamento acabassem agora e o que cada time
   precisa no próximo jogo ("se classifica se vencer", "precisa vencer"). Os desempates estão em seeding.js; as temporadas jogadas, em simulator.js. */
"use strict";

// ------------------------------------------------------------------ classificação com o placar de agora
// { conferência: [{ team, seed, record, move, g, res }] }: move = posições ganhas (ou perdidas) com os jogos em andamento; res = "win" ou "lose" no placar de agora.
// Jogo empatado ainda não conta para ninguém.
function liveStandings(race) {
  const live = race.regular.filter(isLiveNow), games = {};
  live.forEach((g) => g.teams.forEach((t) => (games[t.id] = g)));
  const now = live.map(race.result).filter((r) => r.hs !== r.as);
  const seeder = makeSeeder(race.teams, [...race.done, ...now]);
  const before = race.seeder.run(), order = seeder.run();
  return Object.fromEntries(Object.entries(order).map(([c, list]) => [c, list.map((i, n) => {
    const team = race.teams[i].team, g = games[team.id];
    return { team, seed: n + 1, record: seeder.recordText(i), move: before[c].indexOf(i) - n, g, res: g ? scoreRes(g, team.id) : "" };
  })]));
}
function scoreRes(g, id) {
  const me = +g.teams.find((t) => t.id === id).score, other = +g.teams.find((t) => t.id !== id).score;
  return me > other ? "win" : me < other ? "lose" : "";
}

// ------------------------------------------------------------------ o que cada time precisa
const HOME = 0, AWAY = 1, TIE = 2;
const NEED_TRIES = 8, TIE_TRIES = 60, NEED_STEPS = 500;
// Procura um fim de temporada em que o time consegue (make) ou perde (!make) o objetivo, com alguns resultados fixos: fixed = { jogo: HOME|AWAY|TIE }.
// Parte do pior (ou melhor) caso para ele e vai trocando um resultado por vez. Devolve true se achou.
async function seasonExists({ race, pairs }, t, last, make, fixed) {
  const tries = Object.values(fixed).includes(TIE) ? TIE_TRIES : NEED_TRIES; // o sorteio das temporadas não tem empates: aqui a busca trabalha sozinha
  const { seeder, teams } = race, n = pairs.length, free = [], out = new Uint8Array(n);
  let seed = 7;
  const rnd = (k) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % k; };
  pairs.forEach(({ h, a }, i) => {
    if (fixed[i] != null) out[i] = fixed[i];
    else if (h === t || a === t) out[i] = (h === t) === make ? HOME : AWAY;
    else free.push(i);
  });
  const conf = teams[t].conf, mates = teams.map((x, i) => i).filter((i) => i !== t && teams[i].conf === conf);
  // nota: quantos ficam na frente e o quanto os outros estão perto (ou longe) de ficar
  const score = () => {
    const wins = [], ties = [];
    pairs.forEach(({ h, a }, i) => { if (out[i] === TIE) ties.push(h, a); else if (out[i] === HOME) wins.push(h, a); else wins.push(a, h); });
    const pos = seeder.run(wins, Infinity, ties)[conf].indexOf(t), mine = seeder.won[t];
    let near = 0;
    for (const i of mates) { const gap = mine - seeder.won[i]; near += make ? (gap < 0 ? -(2 ** gap) : -1.5) : gap > 0 ? 2 ** -gap : 1.5; }
    return { ok: make ? pos < last : pos >= last, v: (make ? -pos : pos) + near * 0.3 };
  };
  for (let k = 0; k < tries; k++) {
    await new Promise((ok) => setTimeout(ok)); // deixa a tela respirar
    // jogo contra a outra conferência: o rival do time ganha (ou perde); entre rivais, sorteio
    free.forEach((i) => {
      const { h, a } = pairs[i], hc = teams[h].conf === conf, ac = teams[a].conf === conf;
      out[i] = hc !== ac ? (hc === make ? AWAY : HOME) : rnd(2);
    });
    let cur = score();
    if (cur.ok) return true;
    for (let s = 0; s < NEED_STEPS && free.length; s++) {
      const i = free[rnd(free.length)], old = out[i];
      out[i] = (old + 1 + (rnd(5) ? (old === HOME ? 0 : old === AWAY ? 1 : rnd(2)) : rnd(2))) % 3;
      const next = score();
      if (next.ok) return true;
      if (next.v >= cur.v - (rnd(10) ? 0 : 0.4)) cur = next; else out[i] = old;
    }
  }
  return false;
}

// O que o próximo jogo vale para um time: { goal, win, tie, lose, help, pw, pl }
//   win, tie: vencer (ou empatar) garante; dead: perder tira da briga; deadTie: empatar também; help: [times] que, perdendo, completam a vitória; pw, pl: chance vencendo e perdendo
async function teamNeed(data, r, t, team) {
  const { race, round, runs } = data, gi = round[r], { h } = data.pairs[gi], home = h === t, bit = 1 << t;
  const won = (n) => !!(runs.home[n] & (1 << r)) === home;
  const [W, L] = home ? [HOME, AWAY] : [AWAY, HOME];
  const has = [hasSpot(team), ["*", "z"].includes(team.clincher), team.clincher === "*"];
  if (team.clincher === "e") return null;
  for (let k = 0; k < ROOT_GOALS.length; k++) {
    const last = ROOT_GOALS[k][2], hit = runs.hit[k];
    let nw = 0, nl = 0, inW = 0, inL = 0;
    for (let n = 0; n < ROOT_RUNS; n++) { const x = hit[n] & bit ? 1 : 0; if (won(n)) { nw++; inW += x; } else { nl++; inL += x; } }
    const sure = async (fixed) => !(await seasonExists(data, t, last, false, fixed)), dead = async (fixed) => !(await seasonExists(data, t, last, true, fixed));
    if (has[k] || !nw || !nl) continue;
    if (inW === nw && inL === nl && (await sure({}))) continue; // já garantiu, e a ESPN ainda não marcou
    if (!inW && !inL && (await dead({}))) return null; // sem chance neste objetivo, nem nos maiores
    const need = { goal: ROOT_GOALS[k][0], pw: inW / nw, pl: inL / nl, win: inW === nw && (await sure({ [gi]: W })), dead: !inL && (await dead({ [gi]: L })), help: [] };
    need.tie = need.win && (await sure({ [gi]: TIE }));
    need.deadTie = need.dead && (await dead({ [gi]: TIE }));
    if (!need.win && inW) {
      // vitória mais um resultado da rodada: descarta pelas temporadas jogadas e só confere o que sobrou
      for (const [o, oi] of round.entries()) {
        if (o === r) continue;
        const miss = [0, 0], seen = [0, 0];
        for (let n = 0; n < ROOT_RUNS; n++) if (won(n)) { const side = runs.home[n] & (1 << o) ? HOME : AWAY; seen[side]++; if (!(hit[n] & bit)) miss[side]++; }
        for (const side of [HOME, AWAY]) {
          if (seen[side] && !miss[side] && (await sure({ [gi]: W, [oi]: side }))) need.help.push(race.teams[side === HOME ? data.pairs[oi].a : data.pairs[oi].h].id);
        }
      }
    }
    if (need.win || need.dead || need.help.length || Math.abs(need.pw - need.pl) >= 0.02) return need;
  }
  return null;
}
// { id do time: o que precisa } na rodada atual; só refaz quando um jogo acaba ou o FPI muda.
// A conta leva alguns segundos no celular: step é chamada a cada jogo pronto, os que estão em andamento primeiro.
const needs = { key: null, job: null, map: {} };
async function loadNeeds(step = () => {}) {
  const data = await rootingData();
  if (!data || needs.key === rooting.key) return needs.job;
  needs.key = rooting.key;
  return (needs.job = (async () => {
    const map = (needs.map = {}), game = (r) => data.race.left[data.round[r]].g;
    for (const r of [...data.round.keys()].sort((a, b) => isLiveNow(game(b)) - isLiveNow(game(a)))) {
      const p = data.pairs[data.round[r]];
      for (const t of [p.h, p.a]) {
        const x = await teamNeed(data, r, t, data.race.teams[t].team);
        if (x) map[data.race.teams[t].id] = { ...x, game: game(r).id };
      }
      step();
    }
  })());
}

const NEED_TXT = {
  po: { get: "Se classifica", keep: "para seguir na briga", now: "se classifica" },
  div: { get: "Ganha a divisão", keep: "para seguir na briga pela divisão", now: "ganha a divisão" },
  bye: { get: "Garante o seed 1", keep: "para seguir na briga pelo seed 1", now: "garante o seed 1" },
};
// a frase do time, ou "" quando nem a vitória garante nem a derrota elimina
function needText(x) {
  if (!x) return "";
  const t = NEED_TXT[x.goal], tm = teamMap("nfl");
  const rivals = x.help.slice(0, 2).map((id) => `o ${tm[id].short}`).join(" ou ");
  if (x.win) return `${t.get} se vencer${x.tie ? " ou empatar" : ""}${x.dead && x.goal === "po" ? "; se perder, está fora" : ""}`;
  if (x.dead) return `${x.deadTie ? "Precisa vencer" : "Precisa pelo menos empatar"} ${rivals ? `e, se ${rivals} perder, ${t.now}` : t.keep}`;
  return rivals ? `${t.get} se vencer e ${rivals} perder` : "";
}
// res = como está o placar: verde quando ele já dá o que falta, vermelho quando elimina
const needHTML = (x, res) => { const s = needText(x); return s ? `<span class="need${res === "win" && x.win ? " pos" : res === "lose" && x.dead ? " neg" : ""}">${esc(s)}</span>` : ""; };
const GOAL_NAME = { po: "Vaga", div: "Divisão", bye: "Seed 1" };
// no quadro dos jogos todo time diz alguma coisa: a frase ou as chances
function needOrOdds(team, x, res) {
  if (needText(x)) return needHTML(x, res);
  if (team.clincher === "e") return '<span class="need">Eliminado</span>';
  if (x) return `<span class="need">${GOAL_NAME[x.goal]}: ${rootPct(x.pw)} se vencer, ${rootPct(x.pl)} se perder</span>`;
  return hasSpot(team) ? '<span class="need">Já classificado</span>' : "";
}
