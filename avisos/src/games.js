// Lê o placar da ESPN e descobre o que mudou entre duas consultas. Nada aqui usa rede: dá para testar com dados salvos.
import { LEAGUES } from "./leagues.js";
import { readGoals, readTie, tieWinner } from "./soccer.js";

export const SOON = 30 * 60e3; // lembrete antes do jogo
const STATES = { pre: 0, in: 1, post: 2 };
const OFF = { STATUS_POSTPONED: "Jogo adiado", STATUS_CANCELED: "Jogo cancelado" };

// Grupos do jogo, além dos times: "c8" = conferência, "g123" = só este jogo (um bowl), "cfp" = playoff do college,
// "ccg" = final de conferência. Copa ou fase de outro esporte entra aqui do mesmo jeito.
function tagsOf(e, c) {
  const note = (c.notes || []).map((n) => n.headline || "").join(" ");
  const tags = [...new Set(c.competitors.map((t) => t.team?.conferenceId).filter(Boolean).map((i) => `c${i}`)), `g${e.id}`];
  if (/College Football Playoff/i.test(note)) tags.push("cfp");
  else if (/Championship/i.test(note)) tags.push("ccg");
  return tags;
}

// evento da ESPN -> só o que os avisos usam
export function readGame(lg, e) {
  const c = e.competitions[0];
  const st = c.status || e.status;
  const start = Date.parse(e.date), left = start - Date.now();
  const lp = c.situation?.lastPlay, { soccer } = LEAGUES[lg];
  return {
    lg, id: String(e.id), date: e.date, state: st.type.state, off: OFF[st.type.name] || "",
    soon: st.type.state === "pre" && c.timeValid !== false && left > 0 && left <= SOON,
    // último quarto já encerrado
    ended: st.type.state !== "in" ? 0 : /END_PERIOD|HALFTIME/.test(st.type.name) ? st.period : Math.max(0, (st.period || 1) - 1),
    period: st.period || 0, clock: st.displayClock || "",
    tags: tagsOf(e, c),
    teams: c.competitors.map((t) => ({
      id: String(t.team?.id ?? t.id), abbr: t.team?.abbreviation || "", home: t.homeAway === "home",
      name: t.team?.shortDisplayName || t.team?.displayName || t.team?.abbreviation || "", score: +t.score || 0,
    })).sort((a, b) => (soccer ? b.home - a.home : a.home - b.home)), // na ordem do site: visitante primeiro, menos no futebol
    last: lp ? { text: lp.text || "", type: lp.type?.text || "" } : null,
    ...(soccer ? { goals: readGoals(c) } : {}),
    ...(LEAGUES[lg].cup ? { tie: readTie(e, c) } : {}),
  };
}

// os jogos de um evento da ESPN: um, com dois times, ou o que o leitor da liga devolver
export function readEvent(lg, e) {
  if (LEAGUES[lg].read) return LEAGUES[lg].read(e).map((g) => ({ lg, ...g }));
  const g = readGame(lg, e);
  return g.teams.length === 2 ? [g] : [];
}

// último quarto ou prorrogação, 5 minutos ou menos, 5 pontos ou menos ("4:32" ou "45.2")
const TIGHT = { left: 300, margin: 5 };
const secs = (clock) => { const [m, s] = String(clock).split(":"); return s == null ? parseFloat(m) : m * 60 + +s; };
const isTight = (g) => g.state === "in" && g.period >= 4 && g.ended < g.period && secs(g.clock) <= TIGHT.left && Math.abs(g.teams[0].score - g.teams[1].score) <= TIGHT.margin;

const line = (g) => { const [a, b] = g.teams; return `${a.abbr} ${a.score} x ${b.score} ${b.abbr}`; };
const when = (g) => (LEAGUES[g.lg].soccer ? g.clock : g.period > 4 ? "prorrogação" : g.period ? `${g.period}º quarto` : "");

// o placar "voltou no tempo"? Os servidores da ESPN às vezes devolvem uma cópia mais velha que a anterior.
// Também acontece de verdade, quando a revisão tira os pontos: quem chama espera a queda se repetir.
export const isBackwards = (prev, g) =>
  STATES[g.state] < STATES[prev.state] || g.teams.some((t, i) => t.score < prev.teams[i]?.score);

// O que avisar entre "prev" e "g". Tudo sai daqui: jogo real e simulação.
export function diff(prev, g) {
  if (LEAGUES[g.lg].diff) return LEAGUES[g.lg].diff(prev, g);
  const out = [];
  const add = (type, key, title, body) => out.push({ type, key, title, body });
  const [a, b] = g.teams;
  if (g.off) {
    if (!prev.off) add("final", "off", g.off, `${a.name} x ${b.name}`);
    return out;
  }
  if (g.soon && prev.soon === false && prev.state === "pre") {
    const at = new Date(g.date).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    add("soon", "soon", `Começa em ${Math.max(1, Math.round((Date.parse(g.date) - Date.now()) / 60e3))} min`, `${a.name} x ${b.name} · ${at}`);
  }
  if (prev.state === "pre" && g.state === "in") add("start", "start", "Começou o jogo", `${a.name} x ${b.name}`);
  const { score, soccer, cup, extra, noExtra } = LEAGUES[g.lg];
  const d = g.teams.map((t, i) => (score ? t.score - prev.teams[i].score : 0));
  g.afterTd = prev.afterTd ?? null;
  if (!score) {
    // uma vez por jogo; "close" vai junto com o jogo guardado
    g.close = !!prev.close || isTight(g);
    if (g.close && !prev.close) add("close", "close", "Final apertado", `${line(g)} · ${g.clock} ${g.period > 4 ? "na prorrogação" : "no 4º quarto"}`);
  }
  if (d.some((x) => x < 0)) {
    g.afterTd = null;
    add("score", `fix-${a.score}-${b.score}`, soccer ? "Gol anulado" : "Placar corrigido", [line(g), when(g)].filter(Boolean).join(" · "));
  } else if (d.some((x) => x > 0)) {
    const i = d[0] > 0 ? 0 : 1;
    const team = g.teams[i];
    const s = score({ team, delta: d[i], both: d[0] > 0 && d[1] > 0, afterTd: prev.afterTd === team.id, last: g.last, goals: g.goals, total: team.score });
    // depois de um touchdown de 6 pontos, o próximo +1 ou +2 do mesmo time é a conversão
    g.afterTd = s?.kind === "td" && d[i] === 6 ? team.id : null;
    if (s) add("score", `${a.score}-${b.score}`, s.title, [line(g), when(g), s.detail].filter(Boolean).join(" · "));
  }
  if (g.state === "in" && prev.state === "in") {
    const p = g.ended;
    if (prev.ended != null && p > prev.ended) {
      if (soccer) { // 1 = intervalo; 2 com empate, e o jogo ainda aberto = prorrogação
        if (p === 1) add("quarter", "q1", "Intervalo", line(g));
        else if (p === 2 && !g.tie && a.score === b.score) add("quarter", "q2", cup ? "Disputa de pênaltis" : "Prorrogação", line(g));
        else if (p === 2 && g.tie && !tieWinner(g)) add("quarter", "q2", (g.tie.final && !noExtra) || extra ? "Prorrogação" : "Disputa de pênaltis", line(g));
        else if (p === 4 && g.tie && !tieWinner(g)) add("quarter", "q4", "Disputa de pênaltis", line(g));
      } else if (p < 4) add("quarter", `q${p}`, p === 2 ? "Intervalo" : `Fim do ${p}º quarto`, line(g));
      // empate no 4º: vem prorrogação; sem empate, o aviso é o de fim de jogo
      else if (p === 4 && a.score === b.score) add("quarter", "q4", "Prorrogação", line(g));
    }
    g.ended = Math.max(p, prev.ended || 0);
  }
  if (prev.state !== "post" && g.state === "post") {
    const w = a.score === b.score ? null : a.score > b.score ? a : b;
    const t = g.tie && tieWinner(g), how = t?.pens ? `${t.pens} nos pênaltis` : t?.agg ? `${t.agg} no agregado` : "";
    if (t) add("final", "final", g.tie.final ? `${t.team.name} é campeão` : `${t.team.name} se classifica`, [line(g), how].filter(Boolean).join(" · "));
    else add("final", "final", w ? `Final: vitória de ${w.name}` : "Final: empate", line(g));
  }
  return out;
}
