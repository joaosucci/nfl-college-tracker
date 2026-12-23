// Ligas vigiadas. Liga nova: a chave é a mesma do LEAGUES do site e "events" traduz a mudança de placar
// (esporte novo escreve a sua função no lugar de footballScore). Sem "score", a liga não tem aviso de pontuação, e sim o de
// final apertado: no basquete sai uma cesta a cada 20 segundos.
import { footballScore } from "./football.js";
import { soccerScore } from "./soccer.js";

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
  // cup: jogos de ida e volta; empate no agregado vai direto para os pênaltis, menos na final e nas de "extra"
  lib: { url: `${ESPN}/soccer/conmebol.libertadores/scoreboard`, score: soccerScore, soccer: true, cup: true },
  // extra: o empate no agregado tem prorrogação antes dos pênaltis
  ucl: { url: `${ESPN}/soccer/uefa.champions/scoreboard`, score: soccerScore, soccer: true, cup: true, extra: true },
};
