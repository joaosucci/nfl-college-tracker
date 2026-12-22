// Lê o placar da ESPN e descobre o que mudou entre duas consultas. Nada aqui usa rede: dá para testar com dados salvos.
import { LEAGUES } from "./leagues.js";

const STATES = { pre: 0, in: 1, post: 2 };
const OFF = { STATUS_POSTPONED: "Jogo adiado", STATUS_CANCELED: "Jogo cancelado" };

// evento da ESPN -> só o que os avisos usam
export function readGame(lg, e) {
  const c = e.competitions[0];
  const st = c.status || e.status;
  const lp = c.situation?.lastPlay;
  return {
    lg, id: String(e.id), date: e.date, state: st.type.state, off: OFF[st.type.name] || "",
    period: st.period || 0, clock: st.displayClock || "",
    teams: c.competitors.map((t) => ({
      id: String(t.team?.id ?? t.id), abbr: t.team?.abbreviation || "", home: t.homeAway === "home",
      name: t.team?.shortDisplayName || t.team?.displayName || t.team?.abbreviation || "", score: +t.score || 0,
    })).sort((a, b) => a.home - b.home), // visitante primeiro, como no site
    last: lp ? { text: lp.text || "", type: lp.type?.text || "" } : null,
  };
}

const line = (g) => { const [a, b] = g.teams; return `${a.abbr} ${a.score} x ${b.score} ${b.abbr}`; };
const when = (g) => (g.period > 4 ? "prorrogação" : g.period ? `${g.period}º quarto` : "");

// o placar "voltou no tempo"? Os servidores da ESPN às vezes devolvem uma cópia mais velha que a anterior.
// Também acontece de verdade, quando a revisão tira os pontos: quem chama espera a queda se repetir.
export const isBackwards = (prev, g) =>
  STATES[g.state] < STATES[prev.state] || g.teams.some((t, i) => t.score < prev.teams[i].score);

// O que avisar entre "prev" e "g". Tudo sai daqui: jogo real e simulação.
export function diff(prev, g) {
  const out = [];
  const add = (type, key, title, body) => out.push({ type, key, title, body });
  const [a, b] = g.teams;
  if (g.off) {
    if (!prev.off) add("final", "off", g.off, `${a.name} x ${b.name}`);
    return out;
  }
  if (prev.state === "pre" && g.state === "in") add("start", "start", "Começou o jogo", `${a.name} x ${b.name}`);
  const d = g.teams.map((t, i) => t.score - prev.teams[i].score);
  g.afterTd = prev.afterTd ?? null;
  if (d.some((x) => x < 0)) {
    g.afterTd = null;
    add("score", `fix-${a.score}-${b.score}`, "Placar corrigido", [line(g), when(g)].filter(Boolean).join(" · "));
  } else if (d.some((x) => x > 0)) {
    const i = d[0] > 0 ? 0 : 1;
    const team = g.teams[i];
    const s = LEAGUES[g.lg].score({ team, delta: d[i], both: d[0] > 0 && d[1] > 0, afterTd: prev.afterTd === team.id, last: g.last });
    // depois de um touchdown de 6 pontos, o próximo +1 ou +2 do mesmo time é a conversão
    g.afterTd = s?.kind === "td" && d[i] === 6 ? team.id : null;
    if (s) add("score", `${a.score}-${b.score}`, s.title, [line(g), when(g), s.detail].filter(Boolean).join(" · "));
  }
  if (prev.state !== "post" && g.state === "post") {
    const w = a.score === b.score ? null : a.score > b.score ? a : b;
    add("final", "final", w ? `Final: vitória de ${w.name}` : "Final: empate", line(g));
  }
  return out;
}
