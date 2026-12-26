// Que gol foi esse. "goals" são os gols do placar da ESPN, em ordem: { team, who, min, pen, own }.
export const readGoals = (c) => (c.details || []).filter((d) => d.scoringPlay && !d.shootout)
  .map((d) => ({ team: String(d.team?.id ?? ""), who: d.athletesInvolved?.[0]?.displayName || "", min: d.clock?.displayValue || "", pen: !!d.penaltyKick, own: !!d.ownGoal }));

// O placar às vezes sobe antes de a ESPN dizer quem marcou: aí o aviso sai sem o nome.
export function soccerScore({ team, delta, both, goals = [], total }) {
  if (both) return { kind: "goal", title: "Gols dos dois times" };
  const mine = goals.filter((g) => g.team === team.id);
  const last = mine.length === total ? mine.slice(-delta) : [];
  const say = (g) => `${g.who}${g.own ? " (contra)" : g.pen ? " (pênalti)" : ""}`;
  return { kind: "goal", title: `${delta > 1 ? `${delta} gols` : "Gol"}: ${team.name}`, detail: last.map(say).join(", ") };
}

// Copa: o que decide a vaga neste jogo; null na fase de grupos, na ida e no jogo único sem pênaltis. { final, two, agg: { id: gols }, pens: { id: gols } }
// two = decisão em ida e volta. A final da taça dos que caem cedo, nos estaduais, conta como uma fase qualquer.
export function readTie(e, c) {
  const slug = e.season?.slug || "", leg = c.leg?.value, two = leg === 2, all = (k) => c.competitors.every((t) => t[k] != null);
  const final = /(^|-)finals?$/.test(slug) && !/(semi|quarter)-?finals?$|taca-rio|farroupilha|inconfidencia/.test(slug);
  const by = (k) => Object.fromEntries(c.competitors.map((t) => [String(t.team?.id ?? t.id), +t[k]])), pens = all("shootoutScore") ? by("shootoutScore") : null;
  if (leg === 1 || (!final && !two && !pens)) return null;
  return { final, two, agg: two && all("aggregateScore") ? by("aggregateScore") : null, pens };
}
// Quem está passando: { team, agg: "3 a 2", pens: "5 a 4" }; null com tudo igual ou sem o placar da ida.
export function tieWinner({ teams, tie }) {
  const best = (v) => (v && v[0] !== v[1] ? { team: teams[v[0] > v[1] ? 0 : 1], text: `${Math.max(...v)} a ${Math.min(...v)}` } : null);
  const of = (m) => m && teams.map((t) => m[t.id]);
  const agg = tie.two ? best(of(tie.agg)) : best(teams.map((t) => t.score)), pens = agg ? null : best(of(tie.pens));
  return agg || pens ? { team: (agg || pens).team, agg: agg && tie.two ? agg.text : "", pens: pens ? pens.text : "" } : null;
}
