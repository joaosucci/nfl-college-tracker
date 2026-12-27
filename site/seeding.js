/* Seeds da NFL a partir dos resultados, com os critérios de desempate oficiais (operations.nfl.com). Sem nada de tela.
   Ficam de fora só os dois últimos critérios, saldo de touchdowns e sorteio: nesse caso vale a ordem em que os times entraram.
   Jogo simulado não tem placar, então os critérios de pontos usam os pontos dos jogos já disputados. */
"use strict";

// teams: [{ id, conf, div }]   games: [{ home, away, hs, as }] já encerrados
// Devolve run(extra), em que extra = [índice do vencedor, índice do perdedor, ...], um par por jogo simulado; ties = o mesmo, para os empatados.
// run dá { conferência: [índices do seed 1 ao último] }; com top = 7, para nos que vão aos playoffs.
function makeSeeder(teams, games) {
  const N = teams.length;
  const index = Object.fromEntries(teams.map((t, i) => [t.id, i]));
  // [a * N + b]: meias vitórias de a sobre b, jogos entre os dois e saldo de pontos de a
  const W0 = new Int8Array(N * N), G0 = new Int8Array(N * N), net = new Int16Array(N * N);
  const PF = new Array(N).fill(0), PA = new Array(N).fill(0);
  games.forEach((g) => {
    const h = index[g.home], a = index[g.away];
    if (h == null || a == null) return;
    W0[h * N + a] += g.hs > g.as ? 2 : g.hs === g.as ? 1 : 0;
    W0[a * N + h] += g.as > g.hs ? 2 : g.hs === g.as ? 1 : 0;
    G0[h * N + a]++; G0[a * N + h]++;
    net[h * N + a] += g.hs - g.as; net[a * N + h] += g.as - g.hs;
    PF[h] += g.hs; PA[h] += g.as; PF[a] += g.as; PA[a] += g.hs;
  });
  const all = teams.map((_, i) => i);
  const confNames = [...new Set(teams.map((t) => t.conf))];
  const confs = Object.fromEntries(confNames.map((c) => [c, all.filter((i) => teams[i].conf === c)]));
  const divs = {};
  all.forEach((i) => (divs[teams[i].div] ||= []).push(i));
  // posição em pontos feitos + posição em pontos sofridos; empatados dividem a melhor posição
  const pointRank = (group) => (i) => group.filter((j) => PF[j] > PF[i]).length + group.filter((j) => PA[j] < PA[i]).length;
  const rankConf = all.map((i) => -pointRank(confs[teams[i].conf])(i));
  const rankAll = all.map((i) => -pointRank(all)(i));

  const W = new Int8Array(N * N), G = new Int8Array(N * N);
  const won = new Int16Array(N), played = new Int16Array(N);
  const pct = (w, g) => (g ? w / g : 0);
  const against = (t, opps) => {
    let w = 0, g = 0;
    for (const o of opps) { w += W[t * N + o]; g += G[t * N + o]; }
    return pct(w, g);
  };
  const netIn = (t, opps) => opps.reduce((s, o) => s + net[t * N + o], 0);
  const common = (tied) => all.filter((o) => tied.every((t) => G[t * N + o]));
  const nGames = (t, opps) => opps.reduce((s, o) => s + G[t * N + o], 0);
  // campanha somada dos adversários: só dos vencidos (uma vez por vitória) ou de todos (uma vez por jogo)
  const strength = (t, beaten) => {
    let w = 0, g = 0;
    for (let o = 0; o < N; o++) {
      const k = beaten ? W[t * N + o] / 2 : G[t * N + o];
      if (k) { w += k * won[o]; g += k * played[o]; }
    }
    return pct(w, g);
  };
  // confronto direto entre 3 ou mais times de divisões diferentes: só vale para quem venceu todos ou perdeu de todos
  const sweep = (tied) => (t) => {
    const rest = tied.filter((o) => o !== t);
    if (!rest.every((o) => G[t * N + o])) return 0;
    return rest.every((o) => W[t * N + o] === 2 * G[t * N + o]) ? 1 : rest.every((o) => !W[t * N + o]) ? -1 : 0;
  };
  // Cada critério recebe os empatados e devolve a nota de um time. Nota nula = o critério não se aplica.
  const LAST = [() => (t) => strength(t, true), () => (t) => strength(t, false), () => (t) => rankConf[t], () => (t) => rankAll[t]];
  const DIVISION = [
    (tied) => (t) => against(t, tied),
    () => (t) => against(t, divs[teams[t].div]),
    (tied) => { const c = common(tied); return (t) => against(t, c); },
    () => (t) => against(t, confs[teams[t].conf]),
    ...LAST,
    (tied) => { const c = common(tied); return (t) => netIn(t, c); },
    () => (t) => PF[t] - PA[t],
  ];
  const WILD_CARD = [
    (tied) => (tied.length > 2 ? sweep(tied) : (t) => against(t, tied)),
    () => (t) => against(t, confs[teams[t].conf]),
    (tied) => { const c = common(tied); return tied.every((t) => nGames(t, c) >= 4) ? (t) => against(t, c) : null; },
    ...LAST,
    () => (t) => netIn(t, confs[teams[t].conf]),
    () => (t) => PF[t] - PA[t],
  ];
  const EPS = 1e-9;
  const best = (list, score) => {
    let max = -Infinity;
    const s = list.map((t) => { const x = score(t); if (x > max) max = x; return x; });
    return list.filter((_, i) => s[i] > max - EPS);
  };
  // quando um critério elimina alguém, os que sobram recomeçam do primeiro
  const breakTie = (tied, steps) => {
    for (let i = 0; tied.length > 1 && i < steps.length; i++) {
      const score = steps[i](tied);
      const left = score ? best(tied, score) : tied;
      if (left.length < tied.length) return breakTie(left, steps);
    }
    return tied[0];
  };
  const record = (t) => pct(won[t], played[t]);
  const rank = (list, pick, n = list.length) => {
    const left = [...list], out = [];
    while (left.length && out.length < n) {
      const t = pick(best(left, record));
      out.push(t);
      left.splice(left.indexOf(t), 1);
    }
    return out;
  };

  function run(extra = [], top = Infinity, ties = []) {
    W.set(W0); G.set(G0);
    for (let i = 0; i < extra.length; i += 2) {
      const w = extra[i], l = extra[i + 1];
      W[w * N + l] += 2; G[w * N + l]++; G[l * N + w]++;
    }
    for (let i = 0; i < ties.length; i += 2) {
      const a = ties[i], b = ties[i + 1];
      W[a * N + b]++; W[b * N + a]++; G[a * N + b]++; G[b * N + a]++;
    }
    for (let t = 0; t < N; t++) {
      let w = 0, g = 0;
      for (let o = t * N; o < t * N + N; o++) { w += W[o]; g += G[o]; }
      won[t] = w; played[t] = g;
    }
    const out = {};
    const place = new Array(N); // posição na divisão
    for (const d of Object.values(divs)) rank(d, (tied) => breakTie(tied, DIVISION)).forEach((t, i) => (place[t] = i));
    for (const c of confNames) {
      const champs = rank(confs[c].filter((t) => !place[t]), (tied) => breakTie(tied, WILD_CARD));
      // entre times da mesma divisão, só o mais bem colocado dela continua no desempate
      const others = rank(confs[c].filter((t) => place[t]), (tied) => breakTie(
        tied.filter((t) => !tied.some((o) => teams[o].div === teams[t].div && place[o] < place[t])), WILD_CARD), top - champs.length);
      out[c] = [...champs, ...others];
    }
    return out;
  }
  // campanha na última conta feita, como "12-5" ou "9-7-1"
  const recordText = (t) => {
    let ties = 0;
    for (let o = t * N; o < t * N + N; o++) ties += W[o] % 2; // dois empates com o mesmo rival somem aqui: nunca aconteceu
    const w = (won[t] - ties) / 2;
    return `${w}-${played[t] - w - ties}${ties ? `-${ties}` : ""}`;
  };
  return { index, run, recordText, won };
}
