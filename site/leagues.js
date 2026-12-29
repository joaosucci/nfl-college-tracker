/* Fichas: o que muda de um esporte e de uma liga para outra. É o primeiro script; as páginas leem daqui em vez de perguntar "é a NFL?".
   Esporte novo: uma linha em SPORTS e um arquivo com o SPORT_KIT dele. Liga nova: uma entrada em LEAGUES, os dados em data/<liga>.json e data/schedule-<liga>.json
   (scripts/) e quem busca o placar em LIVE (live.js). Aba que a liga não tem fica fora de "tabs". */
"use strict";
const app = document.getElementById("app"); // aqui, no primeiro arquivo, porque vários já o usam ao carregar

// A ESPN guarda escudos e fotos em 500 pixels ou mais; este endereço dela devolve o arquivo já no tamanho pedido.
const smallPic = (u, w = 96) => String(u || "").replace(/^https:\/\/a\.espncdn\.com(\/(?:i|redesign)\/.+\.png)$/, `https://a.espncdn.com/combiner/i?img=$1&w=${w}&transparent=true`);

// Bolinhas da aba Jogos. As ligas de cada esporte são as do LEAGUES com o mesmo "sport", na ordem de lá.
const SPORTS = [
  { id: "fa", name: "Futebol americano", icon: "football" },
  { id: "basq", name: "Basquete", icon: "basketball" },
  { id: "fut", name: "Futebol", icon: "soccer" },
  { id: "mma", name: "UFC", icon: "octagon" },
  { id: "auto", name: "Fórmula 1", icon: "flag" },
  { id: "ten", name: "Tênis", icon: "tennis" },
];

/* path = endereço da liga na ESPN; board = o que vai junto no pedido do placar; scores = endereço do placar, quando não é o comum; photos = pasta das fotos dos jogadores
   start = os dados são baixados ao abrir o site (as outras só quando fazem falta)
   games = placar mais novo da liga (o calendário inteiro vem de data/schedule-<liga>.json, em games.js)
   first = primeira temporada passada que o site mostra (sem ela, só a atual); split = a temporada pega dois anos: true se a ESPN usa o ano do fim (NBA: 2027 é 2026-27), "start" se usa o do começo (futebol europeu: 2026 é 2026-27); money = moeda dos salários, se a liga tem contratos no site
   pro = liga profissional: experiência em anos e college de origem (no college, o ano do aluno)
   lang = o que pede à ESPN o jogo em português, onde ela tem
   has = partes que só algumas ligas têm: depth (depth chart), draft, salary (salários e salary cap), coordinators (coordenadores), advanced (EPA, participação e Next Gen Stats)
     plays = lances com posição na ESPN (shots.js): "all" se vêm todos, "shots" se só os principais (sem a pressão)
   transfers = [nome, começo do endereço] da página de transferências, se a liga tem
   cup = copa com grupos ou fase de liga e mata-mata (cup.js); shift = até este ano a ESPN chama a temporada pelo ano anterior; groups = sem tabela única; tables = o ano que a ESPN dá à
     classificação de uma temporada passada, quando é outro (0 = não tem); campaign = empate no mata-mata dá a vaga a quem fez a melhor campanha (sem isso, eram os
     gols fora de casa); side = nome da taça dos que caem cedo, nos estaduais
   off = começa desligada no filtro das abas Jogos e Notícias; noChamp = temporadas passadas que terminaram sem campeão
   noLeaders = temporadas passadas em que os números dos líderes na ESPN estão errados: ficam sem o quadro
   notices = avisos que a liga manda (chaves de NOTICE_TYPES, em avisos.js); sem isso, os do futebol americano
   tabs = abas da liga: [chave, nome, endereço]; more = o que fica dentro de "Mais": [ícone, nome, endereço]
   pages = quem desenha cada endereço "#/<liga>/<página>/<item>"; "" é a classificação */
// Campeonato de futebol: as abas e o resto são iguais em todos; "table" é o nome da aba da classificação (sem ele, só há mata-mata) e "market",
// o endereço da liga no Transfermarkt (sem ele, não há página de transferências nem aviso de notícia). O que mais vier entra na ficha como está.
function soccerLeague(lg, name, espn, logo, first, { table, cup, plays, market, ...rest }) {
  const page = (k) => `#/${lg}${k && `/${k}`}`;
  return {
    name, sport: "fut", path: `soccer/${espn}`, board: "", photos: "soccer", first, pro: true, lang: "&lang=pt&region=br", ...(cup ? { cup } : {}), ...rest,
    ...(market ? { market: `https://www.transfermarkt.com.br/${market}`, transfers: ["Transferências", `#/transferencias/${lg}/`] } : {}),
    logo: `https://a.espncdn.com/i/leaguelogos/soccer/500/${logo}.png`,
    has: plays ? { plays } : {},
    notices: ["soon", "start", "score", "quarter", "final", ...(market ? ["moves", "news"] : [])],
    games: () => state[lg]?.games || [],
    tabs: [["resumo", "Resumo", page("resumo")], ["jogos", "Jogos", page("jogos")], table && ["tabela", table, page("")], cup && ["playoffs", "Mata-mata", page("playoffs")],
      ["stats", "Estatísticas", `#/estatisticas/${lg}`], market && ["transf", "Transferências", `#/transferencias/${lg}`], ["mais", "Mais", page("mais")]].filter(Boolean),
    more: [["versus", "Comparar", `#/comparar/${lg}/j`], ["person", "Técnicos", `#/tecnicos/${lg}`], ["cup", "Temporadas passadas", `#/temporadas/${lg}/ultima`]],
    pages: { "": () => (table ? renderSoccer(lg) : renderCup(lg)), ...(cup ? { playoffs: () => renderCup(lg) } : {}) },
  };
}
const LEAGUES = {
  nfl: {
    name: "NFL", sport: "fa", path: "football/nfl", board: "", photos: "nfl", start: true, first: 2002, money: "USD", pro: true,
    logo: "https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png",
    has: { depth: true, draft: true, salary: true, coordinators: true, advanced: true },
    transfers: ["Transferências", "#/transferencias/"],
    games: () => [...(state.nfl?.playoffGames || []), ...(state.nfl?.games || [])],
    tabs: [["resumo", "Resumo", "#/nfl/resumo"], ["jogos", "Jogos", "#/nfl/jogos"], ["tabela", "Classificação", "#/nfl"], ["playoffs", "Playoffs", "#/nfl/playoffs"], ["fantasy", "Fantasy", "#/nfl/fantasy"],
      ["stats", "Estatísticas", "#/estatisticas/nfl"], ["transf", "Transferências", "#/transferencias"], ["mais", "Mais", "#/nfl/mais"]],
    more: [["bars", "Power ranking", "#/estatisticas/nfl/power"], ["versus", "Comparar", "#/comparar/nfl/j"], ["person", "Técnicos", "#/tecnicos/nfl"], ["cup", "Recordes", "#/recordes/nfl"], ["map", "Mapa", "#/mapa/nfl"], ["book", "Regras", "#/regras"]],
    pages: { "": () => renderNFL(), playoffs: () => renderNFLPlayoffs(), simulador: () => renderSimulator(), palpites: () => renderBolao(), fantasy: (code) => renderFantasy(code), torcer: (id) => renderRooting(id) },
  },
  cfb: {
    name: "College", sport: "fa", path: "football/college-football", board: "?groups=80&limit=300", photos: "college-football", start: true, first: 2004,
    logo: "https://a.espncdn.com/redesign/assets/img/icons/NCAASports_Football.png",
    has: {},
    transfers: ["Transfer portal", "#/transferencias/cfb/"],
    games: () => [...(state.cfb?.postGames || []), ...(state.cfb?.cfpGames || []), ...(state.cfb?.games || [])],
    tabs: [["resumo", "Resumo", "#/cfb/resumo"], ["jogos", "Jogos", "#/cfb/jogos"], ["ranking", "Rankings", "#/cfb/rankings"], ["tabela", "Classificação", "#/cfb"], ["playoffs", "Playoffs", "#/cfb/playoffs"],
      ["stats", "Estatísticas", "#/estatisticas/cfb"], ["transf", "Transferências", "#/transferencias/cfb"], ["mais", "Mais", "#/cfb/mais"]],
    more: [["bars", "Power ranking", "#/estatisticas/cfb/power"], ["versus", "Comparar", "#/comparar/cfb/j"], ["person", "Técnicos", "#/tecnicos/cfb"], ["map", "Mapa", "#/mapa/cfb"], ["book", "Como funciona o college", "#/cfb/como-funciona"], ["book", "Regras", "#/regras"]],
    pages: { "": (item, page) => renderCFB(page), playoffs: () => renderCFBPlayoffs() },
  },
  nba: {
    name: "NBA", sport: "basq", path: "basketball/nba", board: "", photos: "nba", split: true, pro: true,
    logo: "https://a.espncdn.com/i/teamlogos/leagues/500/nba.png",
    has: { draft: true },
    transfers: ["Transferências", "#/transferencias/nba/"],
    notices: ["soon", "start", "quarter", "close", "final", "moves", "news"],
    games: () => state.nba?.games || [],
    tabs: [["resumo", "Resumo", "#/nba/resumo"], ["jogos", "Jogos", "#/nba/jogos"], ["tabela", "Classificação", "#/nba"], ["playoffs", "Playoffs", "#/nba/playoffs"],
      ["stats", "Estatísticas", "#/estatisticas/nba"], ["transf", "Transferências", "#/transferencias/nba"], ["mais", "Mais", "#/nba/mais"]],
    more: [["versus", "Comparar", "#/comparar/nba/j"], ["person", "Técnicos", "#/tecnicos/nba"]],
    pages: { "": () => renderNBA(), playoffs: () => renderNBAPlayoffs() },
  },
  bra: {
    name: "Brasileirão", sport: "fut", path: "soccer/bra.1", board: "", photos: "soccer", first: 2006, pro: true, lang: "&lang=pt&region=br",
    logo: "https://a.espncdn.com/i/leaguelogos/soccer/500/85.png",
    has: { plays: "all" },
    transfers: ["Transferências", "#/transferencias/bra/"],
    // página da liga no Transfermarkt; os valores de mercado ficam só lá
    market: "https://www.transfermarkt.com.br/campeonato-brasileiro-serie-a/transfers/wettbewerb/BRA1",
    notices: ["soon", "start", "score", "quarter", "final", "moves", "news"],
    games: () => state.bra?.games || [],
    tabs: [["resumo", "Resumo", "#/bra/resumo"], ["jogos", "Jogos", "#/bra/jogos"], ["tabela", "Classificação", "#/bra"], ["stats", "Estatísticas", "#/estatisticas/bra"],
      ["transf", "Transferências", "#/transferencias/bra"], ["mais", "Mais", "#/bra/mais"]],
    more: [["versus", "Comparar", "#/comparar/bra/j"], ["person", "Técnicos", "#/tecnicos/bra"], ["cup", "Temporadas passadas", "#/temporadas/bra/ultima"]],
    pages: { "": () => renderSoccer("bra") },
  },
  brb: soccerLeague("brb", "Série B", "bra.2", 2299, 2008, { table: "Classificação", plays: "all" }),
  cdb: soccerLeague("cdb", "Copa do Brasil", "bra.copa_do_brazil", 528, 2013, { cup: { shift: 0, groups: true } }),
  lib: {
    name: "Libertadores", sport: "fut", path: "soccer/conmebol.libertadores", board: "", photos: "soccer", first: 2005, pro: true, lang: "&lang=pt&region=br", cup: { shift: 2015, groups: true },
    logo: "https://a.espncdn.com/i/leaguelogos/soccer/500/58.png",
    has: { plays: "all" },
    transfers: ["Transferências", "#/transferencias/lib/"],
    market: "https://www.transfermarkt.com.br/copa-libertadores/startseite/pokalwettbewerb/CLI",
    notices: ["soon", "start", "score", "quarter", "final", "moves", "news"],
    games: () => state.lib?.games || [],
    tabs: [["resumo", "Resumo", "#/lib/resumo"], ["jogos", "Jogos", "#/lib/jogos"], ["tabela", "Grupos", "#/lib"], ["playoffs", "Mata-mata", "#/lib/playoffs"], ["stats", "Estatísticas", "#/estatisticas/lib"],
      ["transf", "Transferências", "#/transferencias/lib"], ["mais", "Mais", "#/lib/mais"]],
    more: [["versus", "Comparar", "#/comparar/lib/j"], ["person", "Técnicos", "#/tecnicos/lib"], ["cup", "Temporadas passadas", "#/temporadas/lib/ultima"]],
    pages: { "": () => renderSoccer("lib"), playoffs: () => renderCup("lib") },
  },
  sul: soccerLeague("sul", "Sul-Americana", "conmebol.sudamericana", 1208, 2005, { table: "Grupos", plays: "all", cup: { shift: 0, groups: true } }),
  eng: {
    name: "Premier League", sport: "fut", path: "soccer/eng.1", board: "", photos: "soccer", first: 2002, split: "start", pro: true, lang: "&lang=pt&region=br",
    noLeaders: [2006, 2011], // gols e assistências triplicados em 2006-07 e pela metade em 2011-12
    logo: "https://a.espncdn.com/i/leaguelogos/soccer/500/23.png",
    has: { plays: "all" },
    transfers: ["Transferências", "#/transferencias/eng/"],
    market: "https://www.transfermarkt.com.br/premier-league/transfers/wettbewerb/GB1",
    notices: ["soon", "start", "score", "quarter", "final", "moves", "news"],
    games: () => state.eng?.games || [],
    tabs: [["resumo", "Resumo", "#/eng/resumo"], ["jogos", "Jogos", "#/eng/jogos"], ["tabela", "Classificação", "#/eng"], ["stats", "Estatísticas", "#/estatisticas/eng"],
      ["transf", "Transferências", "#/transferencias/eng"], ["mais", "Mais", "#/eng/mais"]],
    more: [["versus", "Comparar", "#/comparar/eng/j"], ["person", "Técnicos", "#/tecnicos/eng"], ["cup", "Temporadas passadas", "#/temporadas/eng/ultima"]],
    pages: { "": () => renderSoccer("eng") },
  },
  ucl: {
    name: "Champions", sport: "fut", path: "soccer/uefa.champions", board: "", photos: "soccer", split: "start", first: 2003, pro: true, lang: "&lang=pt&region=br", cup: { shift: 0 },
    logo: "https://a.espncdn.com/i/leaguelogos/soccer/500/2.png",
    has: { plays: "all" },
    transfers: ["Transferências", "#/transferencias/ucl/"],
    market: "https://www.transfermarkt.com.br/uefa-champions-league/startseite/pokalwettbewerb/CL",
    notices: ["soon", "start", "score", "quarter", "final", "moves", "news"],
    games: () => state.ucl?.games || [],
    tabs: [["resumo", "Resumo", "#/ucl/resumo"], ["jogos", "Jogos", "#/ucl/jogos"], ["tabela", "Classificação", "#/ucl"], ["playoffs", "Mata-mata", "#/ucl/playoffs"], ["stats", "Estatísticas", "#/estatisticas/ucl"],
      ["transf", "Transferências", "#/transferencias/ucl"], ["mais", "Mais", "#/ucl/mais"]],
    more: [["versus", "Comparar", "#/comparar/ucl/j"], ["person", "Técnicos", "#/tecnicos/ucl"], ["cup", "Temporadas passadas", "#/temporadas/ucl/ultima"]],
    pages: { "": () => renderSoccer("ucl"), playoffs: () => renderCup("ucl") },
  },
  // na Espanha, os números da ESPN de 2004-05 estão pela metade
  esp: soccerLeague("esp", "LALIGA", "esp.1", 15, 2002, { table: "Classificação", plays: "all", split: "start", off: true, noLeaders: [2004], market: "laliga/transfers/wettbewerb/ES1" }),
  // noChamp: o título de 2004-05 foi tirado da Juventus e ficou sem dono
  ita: soccerLeague("ita", "Serie A", "ita.1", 12, 2002, { table: "Classificação", plays: "all", split: "start", off: true, noChamp: [2004], market: "serie-a/transfers/wettbewerb/IT1" }),
  pau: soccerLeague("pau", "Paulista", "bra.camp.paulista", 2322, 2008, { table: "Classificação", plays: "shots", cup: { shift: 0, campaign: true } }),
  car: soccerLeague("car", "Carioca", "bra.camp.carioca", 2265, 2021, { table: "Grupos", cup: { shift: 0, groups: true, campaign: true, side: "Taça Rio" } }),
  gau: soccerLeague("gau", "Gaúcho", "bra.camp.gaucho", 2272, 2015, { table: "Grupos", cup: { shift: 0, groups: true, side: "Taça Farroupilha", tables: { 2026: 2025, 2025: 0 } } }),
  min: soccerLeague("min", "Mineiro", "bra.camp.mineiro", 2360, 2017, { table: "Grupos", cup: { shift: 0, groups: true, campaign: true, side: "Troféu Inconfidência" } }),
  ufc: {
    name: "UFC", sport: "mma", path: "mma/ufc", board: "", photos: "mma", first: 1993, pro: true,
    logo: "https://a.espncdn.com/i/teamlogos/leagues/500/ufc.png",
    has: {},
    words: "ufc mma luta lutas artes marciais octogono fight fighting",
    notices: ["soon", "start", "final", "news"],
    games: () => state.ufc?.games || [],
    tabs: [["resumo", "Resumo", "#/ufc/resumo"], ["jogos", "Eventos", "#/ufc/jogos"], ["tabela", "Rankings", "#/ufc"], ["campeoes", "Campeões", "#/ufc/campeoes"], ["numeros", "Estatísticas", "#/ufc/numeros"], ["lutadores", "Lutadores", "#/ufc/lutadores"]],
    pages: { "": () => renderMmaRank("ufc"), campeoes: () => renderMmaChampions("ufc"), numeros: () => renderMmaStats(), lutadores: () => renderMmaFighters("ufc") },
  },
  f1: {
    name: "Fórmula 1", sport: "auto", path: "racing/f1", board: "", photos: "f1", first: 2010, pro: true,
    logo: "https://a.espncdn.com/i/teamlogos/leagues/500/f1.png",
    has: {},
    words: "f1 formula 1 formula um automobilismo racing corrida piloto pilotos driver drivers",
    notices: ["soon", "start", "final", "news"],
    games: () => state.f1?.games || [],
    tabs: [["resumo", "Resumo", "#/f1/resumo"], ["jogos", "Corridas", "#/f1/jogos"], ["tabela", "Classificação", "#/f1"], ["stats", "Estatísticas", "#/f1/stats"], ["grid", "Grid", "#/f1/grid"], ["campeoes", "Campeões", "#/f1/campeoes"]],
    pages: { "": (item, page) => f1Standings(item, page), stats: () => f1StatsPage(), grid: () => f1Garage(), campeoes: () => f1Champions() },
  },
  ten: {
    name: "Tênis", sport: "ten", path: "tennis/atp", board: "", photos: "tennis", first: 2007, pro: true,
    scores: () => tnHeader(), // o placar comum traz a chave inteira do torneio (2 MB num Grand Slam)
    logo: "icons/tennis.svg",
    has: {},
    words: "tenis tennis atp wta raquete tenista tenistas grand slam",
    notices: ["soon", "start", "quarter", "final", "news"],
    games: () => state.ten?.games || [],
    tabs: [["resumo", "Resumo", "#/ten/resumo"], ["jogos", "Torneios", "#/ten/jogos"], ["tabela", "Rankings", "#/ten"], ["campeoes", "Grand Slams", "#/ten/campeoes"], ["numeros", "Estatísticas", "#/ten/numeros"], ["tenistas", "Tenistas", "#/ten/tenistas"]],
    pages: { "": () => renderTnRank(), campeoes: () => renderTnSlams(), numeros: () => renderTnStats("ten"), tenistas: (k) => renderTnPlayers("ten", k) },
  },
};
/* O que muda de um esporte para outro nas páginas que servem a todos. Um arquivo por esporte: football.js, basketball.js, soccer.js.
   boards, side, leaders, cols = quadros da aba Estatísticas, o menu dela, os líderes do resumo e as colunas do ranking dos times
   line(p), score(p), highlights(jogadores, time) = resumo, peso e destaques; worth(jogo) = "Vale ver"; lower = quanto menor, melhor; val(quadro, número) = como mostrar
   seeds = até que posição a classificação mostra o seed; schedTypes = tipos de temporada no calendário do time (2 regular, 3 playoffs, 5 play-in)
   note(texto) = a fase do jogo em português, se a ESPN manda em inglês
   homeFirst = mandante antes do visitante; record(campanha) = campanha por extenso; status, game(jogo) = situação do jogo em português; posShort = sigla da posição
   game recebe (jogo, liga); place recebe (time, liga)
   preview, h2h, lineups = prévia, confrontos e escalações, quando o esporte tem os seus; homeCard(liga) = quadro no resumo da liga; past(liga, ano) = temporada passada
   solo = esporte em que o evento não é um jogo entre dois times (F1, UFC, tênis): as páginas comuns chamam estas funções no lugar das delas:
     row(liga, evento, comDia), count(n), unit = linha na aba Jogos, "2 sessões" e o nome do período nas setas ("Etapa"); mine(liga, evento) = se é de algum favorito
     fromFile(calendário), fromBoard(placar da ESPN) = lista de eventos { id, date, end, week, state, status, completed, teams: [] }; end = fim previsto
     parts = quadros do resumo, na ordem do padrão: [chave, nome]; home() entrega o conteúdo de cada chave a homePage() (league.js)
     home(liga), games(liga) = resumo e aba Jogos da liga (games é opcional); page(liga, id) = "#/jogo/..."; who(liga, id) = "#/time/..." e "#/jogador/..."
     card(liga, atleta) = cartão em Favoritos; search(add) = páginas na busca; tags, notices = nomes dos destaques e dos avisos do esporte
     Atletas (e equipes) ficam em state[liga].conferences, como os times: { name, teams: [{ id, name, short, abbr, logo }] }. Assim a estrela, a escolha de favoritos, os avisos e a busca servem para eles.
   duel = prévia do jogo; marks(p) = números do jogador nos destaques: { main: o principal, list: [chave, texto] }; performers(jogo, time) = os melhores do time naquele jogo; flow, box = página do jogo; place(time), facts(time) = topo e quadro da página do time */
const SPORT_KIT = {};
const kit = (lg) => SPORT_KIT[LEAGUES[lg].sport];
const solo = (lg) => kit(lg)?.solo;
// campanha como o esporte mostra: "24-10-4" ou "24V 10E 4D"
const recText = (lg, r) => (kit(lg).record ? kit(lg).record(r) : r || "");
const seasonName = (lg, y) => { const { split } = LEAGUES[lg], a = split === "start" ? +y : y - 1; return split ? `${a}-${String(a + 1).slice(2)}` : String(y); };
for (const l of Object.values(LEAGUES)) l.logo = smallPic(l.logo);
const LG_NAME = Object.fromEntries(Object.entries(LEAGUES).map(([lg, l]) => [lg, l.name]));
const leaguesOf = (sport) => Object.keys(LEAGUES).filter((lg) => LEAGUES[lg].sport === sport);
const loadedLeagues = () => Object.keys(LEAGUES).filter((lg) => state[lg]);

// ------------------------------------------------------------------ endereços da ESPN
const espnSite = (lg) => `https://site.api.espn.com/apis/site/v2/sports/${LEAGUES[lg].path}`;
const espnStand = (lg) => `https://site.api.espn.com/apis/v2/sports/${LEAGUES[lg].path}`;
const espnWeb = (lg) => `https://site.web.api.espn.com/apis/common/v3/sports/${LEAGUES[lg].path}`;
const espnCore = (lg) => `https://sports.core.api.espn.com/v2/sports/${LEAGUES[lg].path.replace("/", "/leagues/")}`;
const boardUrl = (lg) => LEAGUES[lg].scores?.() || `${espnSite(lg)}/scoreboard${LEAGUES[lg].board}`;
