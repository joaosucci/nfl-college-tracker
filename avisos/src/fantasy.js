// Fantasy da NFL (#/nfl/fantasy no site). Preços, pontos e regras vêm de site/data/fantasy-nfl.json, que a rotina do GitHub
// calcula (scripts/fantasy.py). Aqui ficam só os times de cada conta e as travas: quem já começou a jogar não entra nem sai.
//
// Um time é { team: [id do jogador ou null, na ordem de rules.slots], cap: id do capitão ou null }. A rodada sem time gravado
// repete o da anterior.
const API = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
const FLEX = ["RB", "WR", "TE"];
const round1 = (x) => Math.round(x * 10) / 10;

export const fits = (slot, pos) => slot === pos || (slot === "FLEX" && FLEX.includes(pos));

// placar da ESPN -> { id do time: hora em que os jogadores dele travam }; jogo sem horário marcado trava à meia-noite do dia
export function readLocks(d, now) {
  const out = {};
  for (const e of d?.events || []) for (const c of e.competitions[0].competitors) out[c.team.id] = e.status.type.state === "pre" ? +new Date(e.date) : Math.min(+new Date(e.date), now);
  return out;
}

// As duas consultas ficam na memória; sem resposta nova, vale a última.
const cached = {};
async function fresh(key, url, ttl, read) {
  const old = cached[key];
  if (old && Date.now() - old.at < ttl) return old.v;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8e3) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    cached[key] = { at: Date.now(), v: read(await r.json()) };
  } catch (e) {
    console.log("fantasy", key, String(e));
    if (!old) throw e;
  }
  return cached[key].v;
}
export async function loadFantasy(site) {
  const data = await fresh("dados", `${site}data/fantasy-nfl.json?t=${Math.floor(Date.now() / 60e3)}`, 60e3, (d) => d);
  const cur = data.rounds.find((r) => !r.done), [type, week] = (cur?.k || "").split("-");
  const locks = cur?.ed ? await fresh(`${data.season}-${cur.k}`, `${API}?seasontype=${type}&week=${week}&dates=${data.season}`, 60e3, (d) => readLocks(d, Date.now())) : {};
  return { data, cur, locks };
}

// quem chegou à liga com a rodada aberta entra no preço mínimo da posição
export const cost = (team, r, { rules, players }) => round1(team.reduce((s, id) => s + (id ? r.price[id] ?? rules.price.min[players[id]?.[2]] ?? 0 : 0), 0));

// saved = { rodada: { team, cap } }. Devolve o time que valeu em cada rodada da edição e o saldo com que a pessoa chegou a ela.
export function replay(data, ed, saved) {
  const out = {}, { rules } = data;
  let wallet = rules.budget, last = null, before = null;
  for (const r of data.rounds.filter((x) => x.ed === ed)) {
    if (last) wallet = Math.max(rules.minBudget, round1(wallet + cost(last.team, r, data) - cost(last.team, before, data)));
    last = saved[r.k] || last;
    if (last) out[r.k] = { ...last, wallet };
    before = r;
  }
  return { rounds: out, wallet };
}

// Por que o time novo não vale; "" se vale. old = o que está valendo na rodada.
export function refusal(data, cur, locks, now, old, next, wallet) {
  const { rules, players } = data, { team, cap } = next || {};
  if (!Array.isArray(team) || team.length !== rules.slots.length || !team.every((id, i) => id === null || (typeof id === "string" && Object.hasOwn(players, id) && fits(rules.slots[i], players[id][2])))) return "time";
  const ids = team.filter(Boolean), was = (old?.team || []).filter(Boolean);
  if (new Set(ids).size !== ids.length || !(cap === null || ids.includes(cap))) return "time";
  const started = (id) => !!id && now >= (locks[players[id]?.[1]] ?? Infinity);
  const moved = [...ids.filter((id) => !was.includes(id)), ...was.filter((id) => !ids.includes(id))];
  if (moved.some(started)) return "trava";
  if (cap !== (old?.cap ?? null) && (started(cap) || started(old?.cap))) return "trava";
  const count = {};
  if (cur.max && ids.some((id) => (count[players[id][1]] = (count[players[id][1]] || 0) + 1) > cur.max)) return "max";
  // quem só tira ou troca por mais barato sempre pode
  const price = cost(team, cur, data);
  return price > wallet + 1e-6 && price >= cost(old?.team || [], cur, data) ? "saldo" : "";
}

// O que os outros veem do time da rodada aberta: só quem já começou a jogar. "?" = vaga preenchida.
export function hide(t, data, locks, now) {
  const seen = (id) => (id && now < (locks[data.players[id]?.[1]] ?? Infinity) ? "?" : id);
  return { ...t, team: t.team.map(seen), cap: seen(t.cap) };
}

// O que falta no time, em uma frase, para o aviso de fechamento.
const AWAY = { Out: "está fora", "Injured Reserve": "está lesionado", Suspension: "está suspenso", Cut: "está sem time" };
export function checkup({ players }, t, locks) {
  const ids = (t?.team || []).filter(Boolean);
  if (!ids.length) return "Você ainda não montou o time.";
  const empty = t.team.length - ids.length;
  const away = ids.filter((id) => players[id]).map((id) => [players[id][0], AWAY[players[id][3]] || (players[id][1] in locks ? "" : "não joga nesta rodada")]).filter(([, why]) => why);
  return [
    empty && (empty === 1 ? "Falta 1 vaga." : `Faltam ${empty} vagas.`),
    ...away.slice(0, 3).map(([name, why]) => `${name} ${why}.`), away.length > 3 && `E mais ${away.length - 3} que não ${away.length === 4 ? "joga" : "jogam"}.`,
    !t.cap && "Falta o capitão.",
  ].filter(Boolean).join(" ") || "Seu time está completo.";
}
