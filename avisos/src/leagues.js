// Ligas vigiadas. Liga nova: a chave é a mesma do LEAGUES do site e "events" traduz a mudança de placar
// (esporte novo escreve a sua função no lugar de footballScore). Sem "score", a liga não tem aviso de pontuação, e sim o de
// final apertado: no basquete sai uma cesta a cada 20 segundos.
// Esporte sem jogo entre dois times escreve o seu leitor, no lugar do readGame e do diff de games.js:
//   read(evento) = lista de { id, date, state, off, soon, teams: [{ id, name }] }, sem nada que mude a cada consulta (o relógio, por exemplo).
//     page = id do evento no site, se for diferente do id; part = parte de um evento (uma luta): o fim dela não pede a atualização do site
//   diff(antes, depois) = lista de { type, key, title, body, minor }; minor = só para quem segue o atleta, não para quem segue a liga toda
//   line(jogo) = o resultado em uma linha, no Resumo da manhã
// Placar em outro formato ou endereço: urls(agora) = os endereços a consultar; events(json) = a lista de eventos, ou null se a resposta não servir
import { footballScore } from "./football.js";
import { soccerScore } from "./soccer.js";
import { readUfc, diffUfc, ufcLine } from "./ufc.js";
import { readF1, diffF1, f1Line } from "./f1.js";
import { readTennis, diffTennis, tennisLine, tennisUrls, tennisEvents } from "./tennis.js";

const ESPN = "https://site.api.espn.com/apis/site/v2/sports";
// Conferências do college: sigla no cfb.json do site -> id na ESPN. O avisos.js do site tem a mesma tabela.
export const CONF = { sec: 8, acc: 1, big12: 4, big10: 5, pac12: 9, usa: 12, midam: 15, mwest: 17, ind: 18, belte: 37, beltw: 37, american: 151 };
export const LEAGUES = {
  nfl: { url: `${ESPN}/football/nfl/scoreboard`, score: footballScore },
  cfb: { url: `${ESPN}/football/college-football/scoreboard?groups=80&limit=300`, score: footballScore },
  nba: { url: `${ESPN}/basketball/nba/scoreboard` },
  // soccer: mandante primeiro, dois tempos e o relógio que sobe
  bra: { url: `${ESPN}/soccer/bra.1/scoreboard`, score: soccerScore, soccer: true },
  eng: { url: `${ESPN}/soccer/eng.1/scoreboard`, score: soccerScore, soccer: true },
  esp: { url: `${ESPN}/soccer/esp.1/scoreboard`, score: soccerScore, soccer: true },
  ita: { url: `${ESPN}/soccer/ita.1/scoreboard`, score: soccerScore, soccer: true },
  // cup: mata-mata, em jogo único ou em ida e volta; empate vai direto para os pênaltis, menos na final e nas de "extra"
  lib: { url: `${ESPN}/soccer/conmebol.libertadores/scoreboard`, score: soccerScore, soccer: true, cup: true },
  // extra: o empate no agregado tem prorrogação antes dos pênaltis
  ucl: { url: `${ESPN}/soccer/uefa.champions/scoreboard`, score: soccerScore, soccer: true, cup: true, extra: true },
  sul: { url: `${ESPN}/soccer/conmebol.sudamericana/scoreboard`, score: soccerScore, soccer: true, cup: true },
  // noExtra: nem a final tem prorrogação (brb = playoffs de acesso da Série B)
  ...Object.fromEntries([["brb", "bra.2"], ["cdb", "bra.copa_do_brazil"], ["pau", "bra.camp.paulista"], ["car", "bra.camp.carioca"], ["gau", "bra.camp.gaucho"], ["min", "bra.camp.mineiro"]]
    .map(([lg, path]) => [lg, { url: `${ESPN}/soccer/${path}/scoreboard`, score: soccerScore, soccer: true, cup: true, noExtra: true }])),
  ufc: { url: `${ESPN}/mma/ufc/scoreboard`, read: readUfc, diff: diffUfc, line: ufcLine },
  f1: { url: `${ESPN}/racing/f1/scoreboard`, read: readF1, diff: diffF1, line: f1Line },
  ten: { url: "https://site.api.espn.com/apis/v2/scoreboard/header?sport=tennis", urls: tennisUrls, events: tennisEvents, read: readTennis, diff: diffTennis, line: tennisLine },
};

// lista de eventos da resposta da ESPN
export function eventsOf(lg, json) {
  const events = LEAGUES[lg].events ? LEAGUES[lg].events(json) : json.events;
  if (!Array.isArray(events)) throw new Error("sem jogos na resposta");
  return events;
}
