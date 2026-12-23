// UFC: um evento da ESPN traz umas 13 lutas. Vira o evento (sem lutadores; é de quem segue a liga) e uma "parte" por luta, com os dois lutadores.
const SOON = 30 * 60e3;
const OFF = { STATUS_POSTPONED: "Luta adiada", STATUS_CANCELED: "Luta cancelada" };
const HOW = [[/kotko|\bko\b/i, "nocaute"], [/submission/i, "finalização"], [/decision/i, "decisão dos juízes"]];
const RESULT = 3 * 60e3; // o vencedor pode chegar um pouco depois do fim: até quando esperar

const fighters = (c) => [...c.competitors].sort((a, b) => a.order - b.order).map((x) => ({ id: String(x.id), name: x.athlete?.displayName || "", short: x.athlete?.shortName || x.athlete?.displayName || "" }));
const isSoon = (date, state, now) => { const left = Date.parse(date) - now; return state === "pre" && left > 0 && left <= SOON; };

export function readUfc(e, now = Date.now()) {
  const st = e.status.type, main = e.competitions.at(-1);
  const out = [{ id: String(e.id), name: e.name, date: e.date, state: st.state, off: { STATUS_POSTPONED: "Evento adiado", STATUS_CANCELED: "Evento cancelado" }[st.name] || "", soon: isSoon(e.date, st.state, now), teams: [], star: main?.competitors?.length === 2 ? fighters(main).map((f) => f.name).join(" x ") : "" }];
  let before = null;
  for (const c of e.competitions) {
    if (c.competitors?.length !== 2) continue;
    const s = c.status, state = s.type.state, off = OFF[s.type.name] || "", won = c.competitors.find((x) => x.winner);
    const said = (c.details || []).map((d) => d.type?.text || "").join(" ");
    const g = {
      id: `${e.id}-${c.id}`, page: String(e.id), part: true, date: c.date || e.date, state, off, teams: fighters(c),
      first: !before, big: c.date === main.date, // as lutas do card principal começam juntas, no horário da última
      soon: before ? null : isSoon(c.date || e.date, state, now), next: state === "pre" && before?.state === "in",
      won: won ? String(won.id) : "", ...(state === "post" ? { how: [HOW.find(([re]) => re.test(said))?.[1], s.period ? `${s.period}º round` : ""].filter(Boolean).join(", ") } : {}),
    };
    out.push(g);
    if (!off) before = g;
  }
  return out;
}

const pair = (g) => g.teams.map((t) => t.name).join(" x ");
// "minor": só para quem segue um dos lutadores, não para quem segue o UFC todo
export function diffUfc(prev, g, now = Date.now()) {
  const out = [], add = (type, key, title, body, minor = false) => out.push({ type, key, title, body, minor });
  const label = g.part ? pair(g) : g.name;
  if (g.off) {
    if (!prev.off) add("final", "off", g.off, label, g.part && !g.big);
    return out;
  }
  if (g.soon && prev.soon === false && prev.state === "pre") add("soon", "soon", `Começa em ${Math.max(1, Math.round((Date.parse(g.date) - now) / 60e3))} min`, label, !!g.part);
  if (!g.part) {
    if (prev.state === "pre" && g.state === "in") add("start", "start", "Começou o evento", [g.name, g.star].filter(Boolean).join(" · "));
    return out;
  }
  if (g.next && !prev.next && prev.state === "pre") add("soon", "next", "É a próxima luta", label, true);
  if (prev.state === "pre" && g.state === "in") add("start", "start", "Começou a luta", label, true);
  if (prev.state !== "post" && g.state === "post") {
    const w = g.teams.find((t) => t.id === g.won), l = g.teams.find((t) => t !== w);
    if (!w && now - (prev.since || now) < RESULT) { g.state = "in"; g.since = prev.since || now; return out; }
    add("final", "final", w ? `Vitória de ${w.name}` : "Luta sem vencedor", [w ? `Sobre ${l.name}` : label, g.how].filter(Boolean).join(" · "), !g.big);
  }
  return out;
}

export const ufcLine = (g) => {
  const w = g.teams.find((t) => t.id === g.won);
  if (g.off) return `${pair(g)}: ${g.off.toLowerCase()}`;
  return w ? `${w.name} venceu ${g.teams.find((t) => t !== w).name}${g.how ? ` (${g.how})` : ""}` : `${pair(g)}${g.state === "in" ? " (em andamento)" : ": sem vencedor"}`;
};
