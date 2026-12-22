// Ligas vigiadas. Liga nova: a chave é a mesma do LEAGUES do site e "events" traduz a mudança de placar
// (esporte novo escreve a sua função no lugar de footballScore).
import { footballScore } from "./football.js";

const ESPN = "https://site.api.espn.com/apis/site/v2/sports";
export const LEAGUES = {
  nfl: { url: `${ESPN}/football/nfl/scoreboard`, score: footballScore },
  cfb: { url: `${ESPN}/football/college-football/scoreboard?groups=80&limit=300`, score: footballScore },
};
