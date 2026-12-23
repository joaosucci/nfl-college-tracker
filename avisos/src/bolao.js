// Palpites dos playoffs da NFL (#/nfl/palpites no site). Guarda os palpites de cada conta e fecha tudo quando o primeiro
// jogo começa; até lá, ninguém recebe os palpites dos outros. Quem acertou o quê é conta do site, que já tem os resultados.
//
// picks: quem passa de cada rodada, [[6 do Wild Card], [4 do Divisional], [2 campeões de conferência], [campeão]].
// Pode estar incompleto: vale o que estiver guardado na hora de fechar.
const URL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?seasontype=3&week=1&dates=";
const AFC = new Set(["2", "15", "17", "20", "33", "4", "5", "23", "34", "11", "30", "10", "7", "12", "13", "24"]);
const conf = (id) => (AFC.has(id) ? 0 : 1);
const SIZES = [6, 4, 2, 1];

// a temporada muda em agosto
export const seasonOf = (now) => new Date(now - 212 * 86400e3).getUTCFullYear();

// placar da ESPN -> { games: [[id, id] x 6], lock, tbd, started }; null enquanto os 12 times não estão definidos
export function readWildCard(d) {
  const all = d?.events || [];
  const games = all.map((e) => e.competitions[0].competitors.map((c) => String(c.team.id)));
  if (games.length !== 6 || new Set(games.flat()).size !== 12 || games.flat().some((id) => !(+id > 0))) return null;
  const first = all.reduce((a, b) => (new Date(b.date) < new Date(a.date) ? b : a));
  // sem horário marcado, a ESPN põe a meia-noite do dia: fecha antes do jogo, nunca depois
  return { games, lock: +new Date(first.date), tbd: first.competitions[0].timeValid === false, started: all.some((e) => e.status.type.state !== "pre") };
}

// de quanto em quanto tempo vale perguntar de novo à ESPN
export const maxAge = (info, now) => (info?.started ? Infinity : info && now > info.lock - 3600e3 ? 30e3 : 5 * 60e3);

export async function fetchWildCard(season) {
  const r = await fetch(URL + season, { signal: AbortSignal.timeout(8e3) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return readWildCard(await r.json());
}

export function validPicks(p, games) {
  if (!Array.isArray(p) || p.length !== 4) return false;
  if (!p.every((r, i) => Array.isArray(r) && r.length <= SIZES[i] && r.every((id) => typeof id === "string" && /^\d{1,2}$/.test(id)) && new Set(r).size === r.length)) return false;
  const [wc, div, champs, sb] = p, playing = games.flat();
  return wc.every((id) => playing.includes(id)) && games.every((g) => g.filter((id) => wc.includes(id)).length < 2)
    && div.every((id) => wc.includes(id) || !playing.includes(id)) // quem não joga o Wild Card é o seed 1
    && [0, 1].every((c) => div.filter((id) => conf(id) === c).length <= 2 && div.filter((id) => conf(id) === c && !playing.includes(id)).length <= 1 && champs.filter((id) => conf(id) === c).length <= 1)
    && champs.every((id) => div.includes(id)) && sb.every((id) => champs.includes(id));
}

export const cleanName = (s) => String(s ?? "").replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 20).trim();
