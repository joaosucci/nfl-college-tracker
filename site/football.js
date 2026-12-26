/* Futebol americano: o que as páginas comuns (time, jogador, estatísticas, comparador, busca) usam deste esporte. Ver SPORT_KIT em leagues.js. */
"use strict";

const isPasser = (p) => !!p.att && (p.p === "QB" || p.att >= 20);
// linha de um jogador em um jogo
function gameOffLine(v) {
  const td = (n) => (n ? `, ${n} TD` : ""), out = [];
  if (isPasser(v)) out.push(`${v.cmp || 0}/${v.att}, ${num(v.pyd || 0)} jds${td(v.ptd)}${v.int ? `, ${v.int} INT` : ""}`);
  if (v.car && (!isPasser(v) || v.ryd >= 20 || v.rtd)) out.push(`${v.car} ${v.car === 1 ? "corrida" : "corridas"}, ${num(v.ryd || 0)} jds${td(v.rtd)}`);
  if (v.rec) out.push(`${v.rec} rec, ${num(v.recyd || 0)} jds${td(v.rectd)}`);
  return out.join(" · ");
}
const gameDefLine = (v) => [["tkl", "tackle", "tackles"], ["sacks", "sack", "sacks"], ["tfl", "TFL", "TFL"], ["dint", "INT", "INT"], ["dinttd", "pick-six", "pick-six"], ["pd", "PD", "PD"], ["ff", "FF", "FF"]].filter(([k]) => v[k]).map(([k, one, many]) => `${num(v[k])} ${v[k] === 1 ? one : many}`).join(", ");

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
  // números que contam para cada tipo de jogador; main é o que sempre aparece
  marks(p) {
    const one = (k, name, many = name) => [k, `${num(p[k])} ${p[k] === 1 ? name : many}`];
    const ret = [one("kryd", "jds em kick return"), one("krtd", "TD em kick return"), one("pryd", "jds em punt return"), one("prtd", "TD em punt return")];
    if (p.returner) return { list: ret };
    const run = [one("ryd", "jds corridas"), one("rtd", "TD corrido", "TD corridos")], rec = [one("recyd", "jds recebidas"), one("rec", "recepção", "recepções"), one("rectd", "TD recebido", "TD recebidos")];
    if (isPasser(p)) return { main: "pyd", list: [one("pyd", "jds passadas"), one("ptd", "TD de passe"), ["rtg", `rating ${num(p.rtg)}`], ...run] };
    if (p.fga) return { main: "fgm", list: [["fgm", `${p.fgm}/${p.fga} FG`], one("fg50", "FG de 50+"), ["fglong", `mais longo ${p.fglong}`]] };
    if (p.punts) return { main: "pavg", list: [["pavg", `${num(p.pavg)} jds por punt`], one("pin20", "punt dentro da 20", "punts dentro da 20")] };
    if (isDefPos(p.p) || defScore(p) > offScore(p)) return { list: [one("tkl", "tackle", "tackles"), one("sacks", "sack", "sacks"), one("tfl", "TFL"), one("dint", "INT"), one("pd", "PD"), one("ff", "FF"), one("dinttd", "pick-six")] };
    return (p.ryd || 0) > (p.recyd || 0) ? { main: "ryd", list: [...run, ...rec] } : { main: "recyd", list: [...rec, ...run] };
  },
  // os melhores de um time em um jogo: dois do ataque e um da defesa
  performers(d, id, byId) {
    const all = Object.entries(boxLines(d)).filter(([, x]) => x.t === id).map(([pid, x]) => ({ id: pid, n: x.n, v: { ...x.v, p: byId.get(pid)?.p } }));
    const top = (xs, f, n) => xs.filter((x) => f(x.v) > 0).sort((a, b) => f(b.v) - f(a.v)).slice(0, n);
    const off = top(all.filter((x) => !isDefPos(x.v.p)), offScore, 2);
    return [...off, ...top(all.filter((x) => !off.includes(x)), defScore, 1)].map((x) => ({ ...x, line: off.includes(x) ? gameOffLine(x.v) : gameDefLine(x.v) }));
  },
  worth: (g) => worthWatching(g),
  seeds: 7,
  schedTypes: [2, 3],
  arena: "Estádio",
  odds: "FPI",
  duel: [["Pontos/jogo", "ppg", 1, -1], ["Passing yds/jogo", "pypg", 1, -1], ["Rushing yds/jogo", "rypg", 1, -1], ["Yards/play", "ypp", 1, -1], ["3rd down %", "third", 1, -1]],
};
