// Avisos que não dependem de jogo: notícias e transferências. Cada fonte devolve itens { id, teams, title, body, url, minor }.
// "teams" são os ids dos times envolvidos (e "c8", da conferência); "minor" só interessa a quem segue o time, não a quem segue a liga toda.
import { CONF, LEAGUES } from "./leagues.js";
import { f1News } from "./f1.js";
import { tennisArticles, tennisNews } from "./tennis.js";

const ESPN = "https://site.api.espn.com/apis/site/v2/sports";
const MIN = 60e3;

export const FEEDS = [
  { name: "news:nfl", lg: "nfl", type: "news", label: "Notícias da NFL", every: 5 * MIN, url: () => `${ESPN}/football/nfl/news?limit=50`, read: (d) => news(d, "nfl", "NFL"), all: "#/report/nfl" },
  { name: "news:cfb", lg: "cfb", type: "news", label: "Notícias do College", every: 5 * MIN, url: () => `${ESPN}/football/college-football/news?limit=50`, extra: (site) => `${site}data/cfb.json`, read: (d, cfb) => byConf(news(d, "cfb", "College"), cfb), all: "#/report/cfb" },
  { name: "news:nba", lg: "nba", type: "news", label: "Notícias da NBA", every: 5 * MIN, url: () => `${ESPN}/basketball/nba/news?limit=50`, read: (d) => news(d, "nba", "NBA"), all: "#/report/nba" },
  { name: "news:bra", lg: "bra", type: "news", label: "Notícias do Brasileirão", every: 5 * MIN, url: () => `${ESPN}/soccer/bra.1/news?limit=50&lang=pt&region=br`, read: (d) => news(d, "bra", "Brasileirão"), all: "#/report/bra" },
  { name: "news:lib", lg: "lib", type: "news", label: "Notícias da Libertadores", every: 5 * MIN, url: () => `${ESPN}/soccer/conmebol.libertadores/news?limit=50&lang=pt&region=br`, read: (d) => news(d, "lib", "Libertadores"), all: "#/report/lib" },
  { name: "news:eng", lg: "eng", type: "news", label: "Notícias da Premier League", every: 5 * MIN, url: () => `${ESPN}/soccer/eng.1/news?limit=50&lang=pt&region=br`, read: (d) => news(d, "eng", "Premier League"), all: "#/report/eng" },
  { name: "news:esp", lg: "esp", type: "news", label: "Notícias da LALIGA", every: 5 * MIN, url: () => `${ESPN}/soccer/esp.1/news?limit=50&lang=pt&region=br`, read: (d) => news(d, "esp", "LALIGA"), all: "#/report/esp" },
  { name: "news:ita", lg: "ita", type: "news", label: "Notícias da Serie A italiana", every: 5 * MIN, url: () => `${ESPN}/soccer/ita.1/news?limit=50&lang=pt&region=br`, read: (d) => news(d, "ita", "Serie A italiana"), all: "#/report/ita" },
  { name: "news:ucl", lg: "ucl", type: "news", label: "Notícias da Champions League", every: 5 * MIN, url: () => `${ESPN}/soccer/uefa.champions/news?limit=50&lang=pt&region=br`, read: (d) => news(d, "ucl", "Champions League"), all: "#/report/ucl" },
  { name: "news:ufc", lg: "ufc", type: "news", label: "Notícias do UFC", every: 5 * MIN, url: () => `${ESPN}/mma/ufc/news?limit=50&lang=pt&region=br`, read: (d) => news(d, "ufc", "UFC"), all: "#/report/ufc" },
  { name: "news:f1", lg: "f1", type: "news", label: "Notícias da Fórmula 1", every: 5 * MIN, url: () => `${ESPN}/racing/f1/news?limit=50&lang=pt&region=br`, extra: (site) => `${site}data/f1.json`, read: (d, f1) => f1News(news({ articles: d.articles.filter((a) => /\/f1\//.test(a.links?.web?.href)) }, "f1", "Fórmula 1"), f1), all: "#/report/f1" },
  { name: "news:ten", lg: "ten", type: "news", label: "Notícias do tênis", every: 5 * MIN, url: () => `${ESPN}/tennis/atp/news?limit=50&lang=pt&region=br`, extra: (site) => `${site}data/ten.json`, read: (d, ten) => tennisNews(news(tennisArticles(d), "ten", "Tênis"), ten), all: "#/report/ten" },
  { name: "moves:nfl", lg: "nfl", type: "moves", label: "Transferências da NFL", every: 10 * MIN, url: () => `${ESPN}/football/nfl/transactions?limit=100`, read: (d) => transactions(d, "#/transferencias"), all: "#/transferencias" },
  { name: "moves:nba", lg: "nba", type: "moves", label: "Transferências da NBA", every: 10 * MIN, url: () => `${ESPN}/basketball/nba/transactions?limit=50`, read: (d) => transactions(d, "#/transferencias/nba"), all: "#/transferencias/nba" },
  // as do futebol também não vêm da ESPN: são do arquivo que a rotina do site monta uma vez por dia
  { name: "moves:bra", lg: "bra", type: "moves", label: "Transferências do Brasileirão", every: 60 * MIN, url: (site) => `${site}data/transfers-bra.json`, read: (d) => soccerMoves(d, "bra"), all: "#/transferencias/bra" },
  { name: "moves:lib", lg: "lib", type: "moves", label: "Transferências da Libertadores", every: 60 * MIN, url: (site) => `${site}data/transfers-lib.json`, read: (d) => soccerMoves(d, "lib"), all: "#/transferencias/lib" },
  { name: "moves:eng", lg: "eng", type: "moves", label: "Transferências da Premier League", every: 60 * MIN, url: (site) => `${site}data/transfers-eng.json`, read: (d) => soccerMoves(d, "eng"), all: "#/transferencias/eng" },
  { name: "moves:esp", lg: "esp", type: "moves", label: "Transferências da LALIGA", every: 60 * MIN, url: (site) => `${site}data/transfers-esp.json`, read: (d) => soccerMoves(d, "esp"), all: "#/transferencias/esp" },
  { name: "moves:ita", lg: "ita", type: "moves", label: "Transferências da Serie A italiana", every: 60 * MIN, url: (site) => `${site}data/transfers-ita.json`, read: (d) => soccerMoves(d, "ita"), all: "#/transferencias/ita" },
  { name: "moves:ucl", lg: "ucl", type: "moves", label: "Transferências da Champions League", every: 60 * MIN, url: (site) => `${site}data/transfers-ucl.json`, read: (d) => soccerMoves(d, "ucl"), all: "#/transferencias/ucl" },
  // a ESPN não tem as do college: vem do arquivo que a rotina do site atualiza uma vez por dia
  { name: "moves:cfb", lg: "cfb", type: "moves", label: "Transfer portal", every: 60 * MIN, url: (site) => `${site}data/portal-cfb.json`, extra: (site) => `${site}data/cfb.json`, read: (d, cfb) => byConf(portal(d, cfb), cfb), all: "#/transferencias/cfb" },
];

// quem segue a conferência recebe o que é dos times dela
function byConf(items, cfb) {
  const conf = Object.fromEntries(cfb.conferences.flatMap((c) => c.teams.map((t) => [String(t.id), `c${CONF[String(c.abbr).toLowerCase()]}`])));
  return items.map((i) => ({ ...i, teams: [...new Set([...i.teams, ...i.teams.map((t) => conf[t]).filter(Boolean)])] }));
}

// só notícia de fato (HeadlineNews; dStory na ESPN do Brasil): colunas, rankings, fantasy e vídeos ficam de fora
function news(d, lg, league) {
  return d.articles.filter((a) => (a.type === "HeadlineNews" || a.type === "dStory") && a.headline && Date.now() - Date.parse(a.published) < 12 * 60 * MIN).map((a) => {
    const own = (c) => (c.type === "team" ? c.teamId : c.type === "athlete" && LEAGUES[lg].read ? c.athleteId : null); // no UFC, o favorito é o lutador
    const teams = new Map((a.categories || []).filter(own).map((c) => [String(own(c)), c.team?.shortDisplayName || c.description || ""]));
    const url = a.links?.web?.href || "";
    return {
      id: String(a.id), teams: teams.size <= 3 ? [...teams.keys()] : [], body: a.headline,
      title: `Notícia · ${teams.size === 1 ? [...teams.values()][0] || league : league}`, url: /^https:\/\/www\.espn\.com(\.br)?\//.test(url) ? url : `#/report/${lg}`,
    };
  });
}

const VERBS = "Signed|Re-signed|Placed|Activated|Reinstated|Designated|Waived|Released|Claimed|Elevated|Acquired|Traded|Hired|Fired|Named|Promoted|Agreed|Reverted|Announced|Terminated|Suspended|Assigned|Converted";
const SAY = [
  [/^Signed (.+?) to an? (.+?) contract extension$/, "Renovou: $1"], [/^Re-signed (.+?)(?: to (?:an? .*(?:contract|extension)|contracts))?$/, "Renovou: $1"],
  [/^Signed (.+?)(?: to (?:the active roster|a contract|an? .*contract|contracts))?$/, "Contratou: $1"],
  [/^Converted (?:the contract of )?(.+?)(?:['’]s contract)? to an? .*contract$/, "Novo contrato: $1"],
  [/^Claimed (.+?) off waivers(?: from (?:the )?(.+))?$/, (m, a, b) => `Contratou: ${a} (waivers${b ? `, ex-${b}` : ""})`],
  [/^(?:Waived|Released) (.+)$/, "Dispensou: $1"], [/^Acquired (.+)$/, "Troca, recebeu: $1"], [/^Traded (.+)$/, "Troca, enviou: $1"],
  [/^(?:Hired|Named) (.+)$/, "Comissão técnica, contratou: $1"], [/^Fired (.+)$/, "Comissão técnica, demitiu: $1"], [/^Promoted (.+)$/, "Promoveu: $1"],
];
// Uma frase da ESPN traz vários movimentos e cresce ao longo do dia; cada movimento é um item.
// Ficam fora practice squad e lista de lesionados: são o vaivém de toda semana.
function transactions(d, page) {
  const out = [];
  for (const t of d.transactions) {
    if (!t.team?.id || Date.now() - Date.parse(t.date) > 4 * 86400e3) continue;
    for (const s of String(t.description || "").trim().replace(/\.$/, "").split(new RegExp(`\\.\\s+(?=(?:${VERBS})\\b)`))) {
      if (/practice squad|injur|reserve|\bIR\b|\bPUP\b/i.test(s)) continue;
      const rule = SAY.find(([re]) => re.test(s));
      if (!rule) continue;
      out.push({ id: `${t.team.id}|${s}`, teams: [String(t.team.id)], title: `Transferência · ${t.team.shortDisplayName || t.team.name || t.team.displayName}`, body: s.replace(rule[0], rule[1]), url: `${page}/${t.team.id}` });
    }
  }
  return out;
}

const HOW = { emprestimo: "empréstimo", livre: "sem custo", fim: "fim de contrato", volta: "fim do empréstimo" };
// "minor": fim de contrato, volta de empréstimo e quem sai para fora da liga sem valor divulgado só interessam a quem segue o time
function soccerMoves(d, lg) {
  return d.rows.filter((r) => r.d && Date.now() - Date.parse(r.d) < 21 * 86400e3).map((r) => ({
    // o clube de destino e o jogador não mudam quando chega o valor ou a data certa
    id: `${r.n}|${r.ti || r.t}|${r.k === "volta" ? "volta" : ""}`, teams: [r.ti, r.fi].filter(Boolean), minor: r.k === "volta" || r.k === "fim" || (!r.ti && !r.v),
    title: `Transferência · ${r.ti ? r.t : r.f}`,
    body: `${r.n}: ${r.f || "sem clube"} → ${r.t || "sem clube"}${r.v ? `, ${r.v}` : ""}${HOW[r.k] ? ` (${HOW[r.k]})` : ""}`,
    url: `#/transferencias/${lg}/${r.ti || r.fi}`,
  }));
}

function portal(d, cfb) {
  const names = Object.fromEntries(cfb.conferences.flatMap((c) => c.teams).map((t) => [String(t.id), t.short || t.name]));
  const say = (x) => names[x] || x;
  return d.rows.filter(([date]) => Date.now() - Date.parse(date) < 60 * 86400e3).map(([, name, pos, from, to, stars]) => ({
    id: `${name}|${from}|${to || ""}`, teams: [from, to].filter((x) => names[x]).map(String), minor: !(stars >= 4),
    title: to ? `Transferência · ${say(to)}` : `Transfer portal · ${say(from)}`,
    body: `${pos || ""} ${name}${stars ? ` (${stars}★)` : ""}${to ? `: ${say(from)} → ${say(to)}` : ` saiu de ${say(from)} e está no portal`}`.trim(),
    url: `#/transferencias/cfb/${names[to] ? to : names[from] ? from : ""}`,
  }));
}
