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
