// Que pontuação foi essa, pela diferença no placar.

const short = (s) => s.replace(/^#\d+\s+/, "").replace(/([A-Z])\.(?=[A-Z])/, "$1. ").trim();
const NAME = "((?:#\\d+ )?[A-Z][\\w.'’-]+(?: (?:[A-Z][\\w'’-]+|Jr\\.|Sr\\.|I{2,3}|IV))*)";
const yards = (n) => `${n} ${+n === 1 ? "jarda" : "jardas"}`;

// Quem fez o touchdown ou o field goal, lido do texto em inglês da ESPN. Sem certeza, devolve "".
export function detail(text, kind) {
  const t = String(text || "").replace(/\([^)]*\)/g, " ").replace(/No Huddle-Shotgun|No Huddle|Shotgun/g, " ").replace(/\s+/g, " ").trim();
  let m;
  if (kind === "fg") {
    m = t.match(new RegExp(`^${NAME} (\\d+) yard field goal is GOOD`)) || t.match(new RegExp(`^${NAME} field goal attempt from (\\d+) yards GOOD`));
    return m ? `${short(m[1])}, ${yards(m[2])}` : "";
  }
  const end = t.search(/TOUCHDOWN/);
  // devolução, fumble e lance revisado mudam quem marcou: melhor não arriscar o nome
  if (end < 0 || /INTERCEPT|FUMBLE|REVERSED|punt|kicks? off|kickoff|return|BLOCKED|Lateral/i.test(t.slice(0, end))) return "";
  const play = t.slice(0, end);
  m = play.match(new RegExp(`^${NAME} pass (?:complete )?.*?\\bto ${NAME}(?: .*?)? for (\\d+) yards?`));
  if (m) return `passe de ${short(m[1])} para ${short(m[2])}, ${yards(m[3])}`;
  m = play.match(new RegExp(`^${NAME} (?:rush|scrambles|left|right|up the middle).*? for (\\d+) yards?`));
  return m ? `corrida de ${short(m[1])}, ${yards(m[2])}` : "";
}

// Devolve { kind, title, detail } ou null quando não vale aviso (ponto extra).
export function footballScore({ team, delta, both, afterTd, last }) {
  if (both) return { kind: "score", title: "Mudança no placar" };
  const type = last?.type || "";
  if (delta === 1 && afterTd) return null;
  if (delta === 2 && afterTd && !/safety/i.test(type)) return { kind: "2pt", title: `Conversão de 2 pontos: ${team.name}` };
  if (delta === 6 || delta === 7 || delta === 8) return { kind: "td", title: `Touchdown: ${team.name}`, detail: detail(last?.text, "td") };
  if (delta === 3) return { kind: "fg", title: `Field goal: ${team.name}`, detail: detail(last?.text, "fg") };
  if (delta === 2) return { kind: /safety/i.test(type) || !type ? "safety" : "2pts", title: /safety/i.test(type) || !type ? `Safety: ${team.name}` : `${team.name}: 2 pontos` };
  return { kind: "score", title: `${team.name} pontuou` };
}
