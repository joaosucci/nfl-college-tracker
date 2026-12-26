/* Pontos do fantasy num jogo, para o ao vivo. É a mesma conta de score_game(), em scripts/fantasy.py, que vale quando o jogo acaba:
   mudou aqui, muda lá (tests/fantasy.test.mjs compara as duas). Os valores vêm de rules.points (scripts/fantasy_rules.json). */
"use strict";

const FAN_DEF_TD = /Interception Return|Fumble Return|Fumble Recovery|Punt Return|Kickoff Return|Return of Blocked|Blocked (Kick|Punt)|Recovered Kickoff/i;
const FAN_TWO = /\((?:(.+?) Pass to )?([^()]+?)(?: Run)? for Two-Point Conversion\)/i;

// box = boxscore.players, plays = scoringPlays, scores = [[id do time, placar], [id, placar]]; a defesa é "D" + id do time
function fantasyPoints(box, plays, scores, P) {
  const num = (x) => parseFloat(x) || 0, tier = (table, n) => table.find(([top]) => n <= top)[1];
  const pts = {}, names = {}, def = {}, rival = {};
  scores.forEach(([t, n], i) => { const [o, m] = scores[1 - i]; def[t] = tier(P.allowed, m); rival[t] = o; });
  for (const side of box) {
    const t = String(side.team.id);
    for (const group of side.statistics || []) {
      for (const a of group.athletes || []) {
        if (!a.stats?.length) continue;
        const v = Object.fromEntries(group.keys.map((k, i) => [k, a.stats[i]])), id = String(a.athlete.id), pair = (k) => v[k].split("/").map(num);
        let x = null;
        if (group.name === "passing") {
          def[rival[t]] += P.sack * num((v["sacks-sackYardsLost"] || "").split("-")[0]); // pelo passe do adversário: às vezes a ESPN dá o sack ao time, e a nenhum jogador
          x = P.passYard * num(v.passingYards) + P.passTD * num(v.passingTouchdowns) + P.interception * num(v.interceptions);
        } else if (group.name === "rushing") x = P.rushYard * num(v.rushingYards) + P.rushTD * num(v.rushingTouchdowns);
        else if (group.name === "receiving") x = P.reception * num(v.receptions) + P.recYard * num(v.receivingYards) + P.recTD * num(v.receivingTouchdowns);
        else if (group.name === "fumbles") { x = P.fumbleLost * num(v.fumblesLost); def[rival[t]] += P.takeaway * num(v.fumblesLost); }
        else if (group.name === "kicking") {
          const [made, tried] = pair("fieldGoalsMade/fieldGoalAttempts"), [xp, xpa] = pair("extraPointsMade/extraPointAttempts");
          x = P.fg[0][1] * made + P.fgMissed * (tried - made) + P.xp * xp + P.xpMissed * (xpa - xp);
        } else if (group.name === "interceptions") def[t] += P.takeaway * num(v.interceptions);
        if (x !== null) { pts[id] = (pts[id] || 0) + x; names[a.athlete.displayName] = id; }
      }
    }
  }
  for (const p of plays) {
    const text = p.text || "", fg = /^(.+?) (\d+) Yd Field Goal/i.exec(text);
    if (fg) { if (names[fg[1]]) pts[names[fg[1]]] += tier(P.fg, +fg[2]) - P.fg[0][1]; continue; }
    (FAN_TWO.exec(text) || []).slice(1).forEach((n) => { if (names[n]) pts[names[n]] += P.twoPoint; });
    const main = text.replace(/\([^()]*\)/g, ""), t = String(p.team?.id);
    if (t in def && !/Yd (pass|rush|run)\b/i.test(main)) def[t] += FAN_DEF_TD.test(main) ? P.defTD : /Safety/i.test(main) ? P.safety : 0;
  }
  Object.entries(def).forEach(([t, x]) => { pts[`D${t}`] = x; });
  return Object.fromEntries(Object.entries(pts).map(([k, x]) => [k, Math.round((x + 1e-9) * 10) / 10]));
}
