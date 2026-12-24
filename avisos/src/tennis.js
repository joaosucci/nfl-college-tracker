// Tênis: o placar do dia da ESPN (header) traz uma partida por evento. Os tenistas entram no lugar dos times; a dupla são dois.
// Quem segue o tênis todo recebe as finais dos torneios grandes; o resto é de quem segue o tenista.
const SOON = 30 * 60e3;
const RESULT = 3 * 60e3; // o vencedor pode chegar um pouco depois do fim: até quando esperar
// site.web.api tem o mesmo placar, mas recusa o Cloudflare (403)
const HEADER = "https://site.api.espn.com/apis/v2/scoreboard/header?sport=tennis";
// Os mesmos torneios e nomes do TOURS em scripts/tennis.py (o teste confere). Feminino fora da lista é WTA 125, que o site não mostra
export const TOURS = {
  "154": "Australian Open", "172": "Roland Garros", "188": "Wimbledon", "189": "US Open", "411": "Indian Wells", "713": "Miami", "42": "Monte Carlo", "413": "Madri", "414": "Roma", "421": "Canadá", "718": "Cincinnati",
  "315": "Xangai", "13": "Paris", "339": "ATP Finals", "865": "Next Gen Finals", "382": "WTA Finals", "970": "Brisbane", "925": "Auckland", "971": "Hong Kong", "611": "Adelaide", "29": "Montpellier", "4": "Roterdã",
  "299": "Buenos Aires", "836": "Dallas", "25": "Dubai", "119": "Doha", "296": "Delray Beach", "375": "Rio Open", "620": "Santiago", "711": "Acapulco", "28": "Marrakech", "145": "Houston", "974": "Bucareste", "12": "Munique",
  "338": "Barcelona", "396": "Genebra", "942": "Hamburgo", "49": "Stuttgart", "415": "'s-Hertogenbosch", "27": "Halle", "129": "Queen's", "444": "Eastbourne", "637": "Mallorca", "306": "Båstad", "941": "Båstad", "7": "Gstaad",
  "22": "Umag", "304": "Kitzbühel", "400": "Estoril", "424": "Los Cabos", "888": "Washington", "363": "Winston-Salem", "441": "Chengdu", "1001": "Hangzhou", "5": "Tóquio", "959": "Pequim", "440": "Bruxelas", "708": "Almaty",
  "110": "Lyon", "10": "Viena", "23": "Basileia", "148": "Estocolmo", "245": "Hobart", "793": "Cluj-Napoca", "930": "Abu Dhabi", "1053": "Ostrava", "256": "Doha", "908": "Austin", "911": "Mérida", "228": "Charleston",
  "524": "Bogotá", "199": "Linz", "254": "Stuttgart", "900": "Rouen", "231": "Rabat", "237": "Estrasburgo", "997": "Queen's", "635": "Berlim", "866": "Nottingham", "636": "Bad Homburg", "1069": "Atenas", "874": "Iași",
  "401": "Praga", "1002": "Hamburgo", "1067": "Memphis", "341": "Monterrey", "887": "Guadalajara", "1005": "SP Open", "811": "Seul", "1009": "Singapura", "381": "Wuhan", "345": "Osaka", "963": "Ningbo", "232": "Guangzhou",
  "264": "Tóquio", "380": "Hong Kong", "889": "Chennai", "425": "Olimpíada", "771": "Olimpíada",
};
// Grand Slam, 1000, Finals e Olimpíada: em qual circuito (m = ATP, w = WTA)
export const BIG = { "154": "mw", "172": "mw", "188": "mw", "189": "mw", "411": "mw", "713": "mw", "42": "m", "413": "mw", "414": "mw", "421": "mw", "718": "mw", "315": "m", "13": "m", "339": "m", "382": "w", "25": "w", "959": "w", "256": "w", "381": "w", "425": "mw", "771": "mw" };
const SIDE = { 1: "m", 2: "w", 3: "m", 4: "w", 6: "x" };
const ROUNDS = { 5: "quartas", 6: "semifinal", 7: "final", 15: "fase de grupos" }; // 11 a 14 são o qualifying
const SLAMS = ["154", "172", "188", "189"];

// O dia da ESPN vira às 8h de Londres, com partida em andamento na Austrália: perto da virada valem os dois.
export const tennisUrls = (now) => [...new Set([14, 7.5].map((h) => new Date(now - h * 3600e3).toISOString().slice(0, 10).replaceAll("-", "")))].map((d) => `${HEADER}&dates=${d}`);
// dia sem partida vem sem "leagues"
export const tennisEvents = (json) => (Array.isArray(json.sports) ? json.sports.flatMap((s) => s.leagues || []).flatMap((l) => l.events || []) : null);

const name = (s) => String(s || "").replace(/\bJoao\b/, "João");
function players(c) {
  const ids = String(c.id).split("-");
  if (ids.some((i) => !/^\d+$/.test(i)) || !c.displayName || c.displayName === "TBD") return null;
  const names = ids.length > 1 ? c.displayName.split(" / ") : [c.shortName || c.displayName];
  return { ids, label: name(ids.length > 1 ? names.map((n) => n.replace(/^\S+\. /, "")).join(" / ") : names[0]) };
}
const dayOf = (iso) => new Date(Date.parse(iso) - 3 * 3600e3).toISOString().slice(0, 10); // dia em Brasília

export function readTennis(e, now = Date.now()) {
  const [tid] = String(e.id).split("-"), kind = String(e.competitionType?.id), side = SIDE[kind], round = e.round === 9 ? 7 : e.round; // na Olimpíada, 9 é a disputa do ouro
  if (!side || !((round >= 1 && round <= 7) || round === 15) || e.competitors?.length !== 2 || (!TOURS[tid] && /~l:900~/.test(e.uid))) return [];
  const [a, b] = [...e.competitors].sort((x, y) => x.order - y.order), sides = [players(a), players(b)];
  if (!sides[0] || !sides[1]) return []; // ainda não se sabe quem joga
  const st = e.fullStatus.type, sus = st.name === "STATUS_SUSPENDED", state = sus ? "in" : st.state, left = Date.parse(e.date) - now;
  const over = state === "post", big = round === 7 && !!BIG[tid]?.includes(side) && +kind < 3;
  // só os sets que acabaram: o que está em andamento muda a toda hora
  const sets = (a.linescores || []).map((x, i) => [x, b.linescores?.[i]]).filter(([x, y]) => y && (over || x.winner || y.winner)).map(([x, y]) => [Math.trunc(x.value || 0), Math.trunc(y.value || 0)]);
  return [{
    id: String(e.competitionId), page: `${e.id}~${e.timeValid === false ? e.date.slice(0, 10) : dayOf(e.date)}`, part: !(round === 7 && +kind < 3), date: e.date, state, sus, big, round,
    off: { STATUS_POSTPONED: "Partida adiada", STATUS_CANCELED: "Partida cancelada" }[st.name] || "", soon: e.timeValid === false ? null : state === "pre" && left > 0 && left <= SOON,
    teams: sides.flatMap((s) => s.ids.map((id) => ({ id, name: s.label }))), sides: sides.map((s) => s.label),
    tour: TOURS[tid] || String(e.shortName || e.name).replace(/ (presented|powered|sponsored) by .*/i, ""), stage: ROUNDS[round] || (round === 4 && SLAMS.includes(tid) ? "oitavas" : `${round}ª rodada`),
    sets, won: a.winner ? 0 : b.winner ? 1 : -1, how: { STATUS_RETIRED: "desistência", STATUS_WALKOVER: "W.O." }[st.name] || "",
  }];
}

const pair = (g) => g.sides.join(" x ");
const score = (g, me = 0) => g.sets.map((s) => (me ? `${s[1]}-${s[0]}` : s.join("-"))).join(" "); // do ponto de vista de "me"
const join = (...x) => x.filter(Boolean).join(" · ");
export function diffTennis(prev, g, now = Date.now()) {
  const out = [], add = (type, key, title, body) => out.push({ type, key, title, body, minor: !g.big }), where = `${g.tour}, ${g.stage}`;
  if (g.off) {
    if (!prev.off) add("final", "off", g.off, join(pair(g), where));
    return out;
  }
  if (g.soon && prev.soon === false && prev.state === "pre") add("soon", "soon", `Começa em cerca de ${Math.max(1, Math.round((Date.parse(g.date) - now) / 60e3))} min`, join(pair(g), where));
  if (prev.state === "pre" && g.state === "in" && !g.sus) add("start", "start", g.round === 7 ? "Começou a final" : "Começou a partida", join(pair(g), where));
  if (g.state === "in" && g.sus && !prev.sus) add("start", "sus", "Partida interrompida", join(pair(g), score(g)));
  const n = g.sets.length;
  if (g.state === "in" && n > prev.sets.length && g.won < 0) {
    const w = g.sets.filter(([x, y]) => x > y).length, me = n - w > w ? 1 : 0, [x, y] = me ? [n - w, w] : [w, n - w];
    add("quarter", `s${n}`, `Fim do ${n}º set`, `${g.sides[me]} ${x} x ${y} ${g.sides[1 - me]} · ${score(g, me)}`);
  }
  if (prev.state !== "post" && g.state === "post") {
    if (g.won < 0 && now - (prev.since || now) < RESULT) { g.state = "in"; g.sets = prev.sets; g.since = prev.since || now; return out; }
    if (g.won < 0) add("final", "final", "Fim de partida", join(pair(g), score(g)));
    else add("final", "final", `${g.round === 7 ? "Título" : "Vitória"} de ${g.sides[g.won]}`, join(`Sobre ${g.sides[1 - g.won]}`, score(g, g.won), g.how, where));
  }
  return out;
}

export const tennisLine = (g) => {
  if (g.off) return `${pair(g)}: ${g.off.replace("Partida ", "")}`;
  if (g.won < 0) return `${pair(g)}${g.state === "in" ? " (em andamento)" : ": sem vencedor"}`;
  return `${g.sides[g.won]} venceu ${g.sides[1 - g.won]}${g.sets.length || g.how ? ` (${[score(g, g.won), g.how].filter(Boolean).join(", ")})` : ""}`;
};

// Notícias da ESPN do Brasil: só as de tênis. Quem é citado no título é avisado, mesmo sem a marca da ESPN: nome inteiro ou, até o 50º do ranking, o sobrenome
const plain = (s) => ` ${String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
export const tennisArticles = (d) => ({ articles: d.articles.filter((a) => /\/tenis\//.test(a.links?.web?.href)) });
export function tennisNews(items, site) {
  const words = site.conferences.flatMap((c) => c.teams).flatMap((t) => [[t.id, plain(t.name)], ...(t.rk && t.rk <= 50 ? [[t.id, plain(t.short.replace(/^\S+\. /, ""))]] : [])]);
  return items.map((i) => { const text = plain(i.body); return { ...i, teams: [...new Set([...i.teams, ...words.filter(([, w]) => text.includes(w)).map(([id]) => String(id))])] }; });
}
