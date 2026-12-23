/* Futebol americano: o que as páginas comuns (time, jogador, estatísticas, comparador, busca) usam deste esporte. Ver SPORT_KIT em leagues.js. */
"use strict";

SPORT_KIT.fa = {
  leaders: [["pyd", "Passe"], ["ryd", "Corrida"], ["recyd", "Recepção"], ["sacks", "Sacks"]],
  get boards() { return BOARD_GROUPS; },
  get side() { return SIDE; },
  get cols() { return TEAM_COLS; },
  colNames: ["Melhores ataques", "Melhores defesas"],
  lower: new Set(["int", "fum", "fl"]),
  val: (b, v) => num(v),
  line: (p) => statLine(p),
  score: (p) => offScore(p) + defScore(p),
  highlights(players, id) {
    const h = teamHighlights(players, id);
    return [["Ataque", h.offense.map((p) => [p, p.p || "Ataque"])], ["Defesa", h.defense.map((p) => [p, p.p || "Defesa"])], ...(h.special ? [["Special teams", [[h.special, h.special.why]]]] : [])];
  },
  worth: (g) => worthWatching(g),
  seeds: 7,
  schedTypes: [2, 3],
  arena: "Estádio",
  odds: "FPI",
  duel: [["Pontos/jogo", "ppg", 1, -1], ["Passing yds/jogo", "pypg", 1, -1], ["Rushing yds/jogo", "rypg", 1, -1], ["Yards/play", "ypp", 1, -1], ["3rd down %", "third", 1, -1]],
  gameLeaders: [["passingYards", "Passe"], ["rushingYards", "Corrida"], ["receivingYards", "Recepção"], ["sacks", "Sacks"], ["totalTackles", "Tackles"]],
};
