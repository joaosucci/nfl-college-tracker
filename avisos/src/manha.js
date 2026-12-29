// Horário de silêncio e Resumo da manhã. Nada aqui usa rede nem o banco: quem guarda e envia é a Vigia (worker.js).
import { LEAGUES } from "./leagues.js";

const HOUR = 3600e3, DAY = 24 * HOUR;
const BR = -3 * HOUR; // Brasília, sem horário de verão desde 2019
const MORNING = 8;
export const LATE_MORNING = 4 * HOUR; // serviço parado na hora do resumo: até quando ainda vale mandar
const MAX_GAMES = 8, MAX_OTHER = 3;

const local = (t) => new Date(t + BR); // ler só com getUTC*
export const dayOf = (t) => local(t).toISOString().slice(0, 10);

// O que o aparelho escolheu: { manha, silencio: [início, fim] em horas ou null, times: ["nfl:26"], fantasy: aviso de fechamento da rodada }
export function toHours(v) {
  const isHour = (h) => Number.isInteger(h) && h >= 0 && h < 24;
  const q = Array.isArray(v?.silencio) ? v.silencio.slice(0, 2) : [];
  const quiet = q.length === 2 && q.every(isHour) && q[0] !== q[1] ? q : null;
  const teams = (Array.isArray(v?.times) ? v.times : []).filter((k) => /^[a-z0-9]{2,8}:\d{1,10}$/.test(k) && Object.hasOwn(LEAGUES, k.split(":")[0])).slice(0, 200);
  return { manha: v?.manha === true, silencio: quiet, times: teams, fantasy: v?.fantasy === true };
}

const within = ([from, to], h) => (from < to ? h >= from && h < to : h >= from || h < to);
export const inQuiet = (hours, t) => !!hours?.silencio && within(hours.silencio, local(t).getUTCHours());
// quem tem silêncio sempre recebe o resumo: é onde aparece o que ficou guardado
export const wantsMorning = (hours) => !!hours && (hours.manha || !!hours.silencio);
// às 8h; se o silêncio ainda estiver valendo, quando ele acabar
const sendHour = (hours) => (hours.silencio && within(hours.silencio, MORNING) ? hours.silencio[1] : MORNING);
// hora do resumo no dia de "t"
export const morningOf = (hours, t) => Date.parse(`${dayOf(t)}T00:00:00Z`) - BR + sendHour(hours) * HOUR;
// próxima vez que há resumo a mandar; "done" é o dia do último
export function nextMorning(hours, done, t) {
  const at = morningOf(hours, t);
  return done === dayOf(t) || t > at + LATE_MORNING ? morningOf(hours, t + DAY) : at;
}
// placar de ontem: um jogo da noite termina de madrugada aqui, mas para a ESPN é do dia em que começou
export function yesterdayUrl(lg, t) {
  const u = new URL(LEAGUES[lg].url);
  u.searchParams.set("dates", dayOf(t - DAY).replaceAll("-", ""));
  return u.href;
}

const result = (g) => {
  if (LEAGUES[g.lg].line) return LEAGUES[g.lg].line(g);
  const [a, b] = g.teams;
  if (g.off) return `${a.name} x ${b.name}: ${g.off.toLowerCase()}`;
  return `${a.name} ${a.score} x ${b.score} ${b.name}${g.state === "in" ? " (em andamento)" : ""}`;
};
// games: jogos de ontem dos times da pessoa e os que tiveram aviso guardado; other: notícias e transferências guardadas
export function morningText(games, other) {
  const shown = games.filter((g) => g.off || g.state !== "pre");
  if (!shown.length && !other.length) return "";
  const more = (n, one, many) => (n > 0 ? [`e mais ${n} ${n === 1 ? one : many}`] : []);
  return [
    ...shown.slice(0, MAX_GAMES).map(result), ...more(shown.length - MAX_GAMES, "jogo", "jogos"),
    ...other.slice(0, MAX_OTHER).map((x) => (x.length > 90 ? `${x.slice(0, 89).trim()}…` : x)), ...more(other.length - MAX_OTHER, "novidade", "novidades"),
  ].join("\n");
}
