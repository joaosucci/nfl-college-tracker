"use strict";
// Busca do site: páginas, times, jogadores, estatísticas, estádios, bowls e regras.
// Entende os termos em português e em inglês e aceita erro de digitação.
// Página nova no site: acrescentar em searchPages(). Termo novo: acrescentar em SEARCH_TERMS.

const search = document.getElementById("search");
const results = document.getElementById("search-results");

// ------------------------------------------------------------------ texto
// ignora acento, apóstrofo, ponto e hífen (Ja'Marr = jamarr)
const fold = (x) => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const foldK = (x) => fold(x).replace(/['’`.\-]/g, "");
const searchToks = (x) => foldK(x).split(/[^a-z0-9&]+/).filter(Boolean);
// palavras de um nome: com hífen valem juntas e separadas (Smith-Njigba, play-action)
const nameToks = (x) => [...new Set([...searchToks(x), ...(/-/.test(x) ? searchToks(String(x).replace(/-/g, " ")) : [])])];

// ------------------------------------------------------------------ vocabulário
// Cada linha é o mesmo termo nos dois idiomas, com as variações que as pessoas digitam.
// Um resultado que tem qualquer um deles no nome é achado por todos os outros.
const SEARCH_TERMS = [
  // estatísticas
  "jardas|jarda|yards|yard|yds",
  "passadas|passe|passes|passing|pass|aereas|aereo",
  "corridas|corrida|corridos|correr|rushing|rush|run|running|carries|carry|carregadas|terrestre|terrestres",
  "recebidas|recebidos|recepcao|recepcoes|receiving|receptions|reception|catches|catch",
  "touchdowns|touchdown|tds|td",
  "interceptacoes|interceptacao|intercepcoes|intercepcao|interceptions|interception|ints|int|picks|pick",
  "lancadas|lancada|thrown",
  "completos|completo|completados|completions|completion|completed",
  "passer rating|rating|nota do qb|eficiencia",
  "totais|total",
  "pontos|ponto|pontuacao|points|point|scoring|pts",
  "marcados|scored",
  "fumbles|fumble|bola solta|soltar a bola",
  "forced fumbles|fumbles forcados|fumble forcado|ff",
  "fumbles lost|lost|perdidos|perdido",
  "sacks|sack",
  "tackles|tackle|desarmes|desarme|derrubar",
  "tackles for loss|tfl|perda de jardas",
  "passes defended|passes defendidos|passes desviados|deflections|breakups|pbu|pd",
  "pick-six|pick six|interceptacao retornada para touchdown|interception return",
  "field goals|field goal|fg|fgs|chutes|chute|kicks|kicking",
  "convertidos|feitos|made",
  "mais longo|longest|long|maior",
  "media|average|avg",
  "return|returns|retornos|retorno",
  "kick return|kickoff return|retorno de kickoff|retorno de chute",
  "inside the 20|dentro das 20|dentro da jarda 20",
  "defesa|defesas|defense|defenses|defensive|defensiva|defensivo",
  "ataque|ataques|offense|offenses|offensive|ofensivo|ofensiva",
  "special teams|st|times especiais|time de especialistas",
  // basquete
  "rebotes|rebote|rebounds|rebound|reb|rpg",
  "assistencias|assistencia|assists|assist|ast|apg",
  "roubos|roubo|roubos de bola|steals|steal|stl",
  "tocos|toco|blocks|blk|bloqueios",
  "bolas de 3|cestas de 3|tres pontos|three pointers|threes|3pt|3pm",
  "lances livres|lance livre|free throws|free throw|ft",
  "arremessos|arremesso|aproveitamento|shooting|field goal percentage",
  "triple-doubles|triple double|triplo duplo|td3",
  "double-doubles|double double|duplo duplo|dd",
  "minutos|minutes|min|mpg",
  // futebol
  "gols|gol|goals|goal",
  "finalizacoes|finalizacao|chutes ao gol|chutes a gol|shots|shot",
  "cartoes|cartao|cards|card",
  "amarelos|amarelo|yellow",
  "vermelhos|vermelho|red|expulsoes|expulso",
  "goleiros|goleiro|goalkeeper|goalkeepers|keeper",
  // faltas
  "falta|faltas|penalty|penalties|foul|fouls|flag|bandeira|infracao|punicao",
  "holding|segurar|agarrar",
  "false start|fst|falsa partida|saida falsa|largada falsa",
  "interferencia|interference",
  "interferencia de passe|pass interference|pi",
  "unsportsmanlike conduct|usc|uns",
  "kick catch interference|kci",
  "ineligible man downfield|imd|idp",
  "simulated pressure|sim pressure",
  "field goal|fg|fga|fgm",
  "outside linebacker|olb",
  "middle linebacker|mlb|ilb",
  "guard|og|lg|rg",
  "safety|saf|fs|ss",
  "impedimento|offside|offsides",
  "zona neutra|neutral zone",
  "atraso de jogo|delay of game|dog",
  "face mask|fm|facemask|mascara|grade do capacete",
  "capacete|helmet",
  "unnecessary roughness|ur|violencia|roughness",
  "roughing the passer|rtp|pancada no qb",
  "roughing the kicker|rtk|falta no kicker|falta no punter",
  "intentional grounding|ig|jogar a bola fora",
  "taunting|provocacao|provocar",
  "encroachment|invasao",
  "chop block|bloqueio duplo",
  "horse collar|horsecollar|puxar pela gola|gola",
  "targeting|golpe na cabeca|expulsao",
  "ilegal|illegal",
  "contato|contact",
  "movimento|motion|movement",
  "bloqueio|block|blocking|bloquear",
  "passe para frente|forward pass",
  "substituicao|substitution",
  "recusar a punicao|decline",
  // jogo
  "objetivo|objective|goal of the game|como se joga|how to play",
  "downs|down|descida|descidas|tentativa|tentativas",
  "first down|fd|1d|primeira descida|1st down",
  "placar|score|scoreboard",
  "kickoff|kick off|ko|chute inicial|pontape inicial",
  "punt|punts|chutar para longe",
  "extra point|ponto extra|pat|xp|ep",
  "two-point conversion|2pt|2pc|2xp|two point conversion|conversao de 2 pontos|conversao de dois pontos|2 point conversion",
  "turnovers|turnover|to|tos|tod|perda de posse|perda da bola|roubo de bola",
  "overtime|prorrogacao|ot|2ot|tempo extra",
  "tempo de jogo|q1|q2|q3|q4|1q|2q|3q|4q|game clock|duracao|relogio|quartos|quarters|timeout|timeouts|pedido de tempo|intervalo|halftime",
  "clock management|gestao do relogio|relogio|controle do relogio",
  "relogio de jogada|play clock",
  "challenge|desafio|replay|revisao|review|video",
  "linha de scrimmage|line of scrimmage|los",
  "red zone|redzone|rz|zona vermelha",
  "field position|posicao de campo",
  "onside kick|chute curto",
  "end zone|endzone|ez|zona final",
  "goal line|gl|linha do gol|linha de gol",
  "playoffs|playoff|mata-mata|matamata|pos-temporada|postseason",
  // jogadas
  "formacao|formacoes|formation|formations",
  "front|fronts|linha de frente",
  "coverage|coverages|cobertura|coberturas|marcacao",
  "man coverage|press man|off man|man deep|man blitz|homem a homem|mano a mano|man to man|marcacao individual",
  "zone|zones|zona|zonas|marcacao por zona",
  "blitz|pressao|pressure",
  "rota|rotas|route|routes",
  "conceito|conceitos|concept|concepts",
  "play-action|play action|pa|corrida falsa",
  "rpo|run pass option|opcao de corrida ou passe",
  "spy|espiao",
  "disguise|disfarce|disfarcar",
  "rotation|rotacao",
  "screen|tela",
  // posições
  "posicao|posicoes|position|positions",
  "quarterback|quarterbacks|qb|qbs|lancador|passador",
  "running back|running backs|runningback|rb|rbs|corredor|corredores|halfback|hb",
  "fullback|fb",
  "wide receiver|wide receivers|receiver|receivers|wr|wrs|recebedor|recebedores",
  "tight end|tight ends|te|tes",
  "offensive line|offensive lineman|offensive linemen|ol|linha ofensiva|bloqueador",
  "defensive line|defensive lineman|defensive linemen|dl|linha defensiva",
  "defensive end|defensive ends|edge|edge rusher|pass rusher",
  "defensive tackle|defensive tackles|nose tackle|dt|nt",
  "linebacker|linebackers|lb|lbs",
  "cornerback|cornerbacks|cb|cbs|corner",
  "defensive back|defensive backs|db|dbs|secundaria|secondary",
  "kicker|kickers|pk|k|chutador|chutadores",
  "punter|punters|p",
  "returner|retornador|retornadores",
  "holder|segurador",
];
// posição do jogador na ESPN → nome por extenso e siglas (o resto vem de SEARCH_TERMS)
const SEARCH_POS = {
  QB: "quarterback", RB: "running back tb", FB: "fullback", WR: "wide receiver", TE: "tight end", OL: "offensive line",
  OT: "offensive tackle offensive line t lt rt", G: "guard offensive line og lg rg", C: "center offensive line oc", DL: "defensive line",
  DE: "defensive end defensive line", EDGE: "defensive end defensive line", DT: "defensive tackle defensive line", NT: "nose tackle defensive line",
  LB: "linebacker ilb olb mlb", CB: "cornerback defensive back", S: "safety defensive back fs ss saf", DB: "defensive back",
  PK: "kicker k st special teams", P: "punter st special teams", LS: "long snapper st special teams",
};
const SEARCH_POS_BB = { G: "guard armador ala-armador pg sg", F: "forward ala ala-pivo sf pf", C: "center pivo" };
const SEARCH_POS_SC = { GOL: "goleiro goalkeeper keeper", DEF: "defensor zagueiro lateral defender", MEI: "meia meio-campista volante midfielder", ATA: "atacante centroavante ponta forward striker" };
const SEARCH_STATS_SC = { g: "gol artilheiros artilheiro artilharia goleador goleadores", a: "ast", ga: "g+a ga", sh: "chutes", sot: "chutes", sv: "goleiro", svp: "goleiro", yc: "ca", rc: "cv", gp: "presenca" };
// siglas de cada estatística (as chaves são as dos quadros de cada esporte)
const SEARCH_STATS_BB = {
  pts: "pts pt ppg cestinha cestinhas", tpm: "3pm 3pt 3p tres", fgp: "fg fgp", tpp: "3p 3pt", ftp: "ft ftp", reb: "reb rpg", ast: "ast apg", dd: "dd dd2", td3: "td3 td",
  stl: "stl spg", blk: "blk bpg", min: "min mpg", tov: "to tov tpg",
};
const SEARCH_STATS = {
  pyd: "pyd pyds pyards py yds ypg", rtg: "rtg rat rate qbr qbrat prtg", ptd: "ptd ptds tdp", int: "int ints", cmp: "cmp comp cp pct",
  ryd: "ryd ryds ry yds ypc", rtd: "rtd rtds tdr", car: "att car ra", recyd: "recyd recyds reyds yds ypr yac", rec: "rec recs tgt ppr", rectd: "rectd retd",
  td: "td tds", pts: "pts pt ppg", ff: "ff", fum: "fum fmb", fl: "fl fuml", sacks: "sck scks sk sks qbh", tkl: "tkl tkls tck tot solo ast comb",
  dint: "dint int ints", tfl: "tfl tfls tkfl", pd: "pd pds pbu pbus", dinttd: "p6 pick6 inttd", fgm: "fg fgs fgm fga xp pat", pavg: "pavg avg punt",
  fglong: "fg fgl lng", fg50: "fg fg50", pin20: "in20 i20", kryd: "kr kryd kryds kor", pryd: "pr pryd pryds",
};
// siglas de times além da oficial da ESPN (que já vale)
const SEARCH_ABBR = {
  bra: { FLA: "mengao mengo rubro-negro urubu", PAL: "verdao porco", COR: "timao coringao", SAO: "spfc tricolor paulista", SAN: "peixe santastico", FLU: "tricolor carioca nense", VAS: "vascao gigante da colina", BOT: "fogao glorioso", CAM: "galo atletico mineiro", CRU: "raposa cabuloso", GRE: "imortal tricolor gaucho", INT: "colorado inter", CAP: "furacao atletico paranaense cap", CFC: "coxa", BAH: "esquadrao tricolor de aco bahea", VIT: "leao da barra", BRA: "red bull massa bruta rb", MIR: "leao caipira", REMO: "leao azul", CHA: "chape", FOR: "leao do pici", CEA: "vozao" },
  lib: { CABJ: "xeneize la bombonera boca", EST: "pincha", PEN: "carbonero manya", NAC: "bolso", LDU: "liga de quito ldu", IDV: "independiente del valle", CPT: "ciclon", LIB: "gumarelo", ROS: "canalla", SFE: "cardenal" },
  eng: { ARS: "gunners", MNC: "city citizens", MAN: "united red devils mufc", LIV: "reds lfc", CHE: "blues cfc", TOT: "spurs thfc", NEW: "magpies nufc", AVL: "villans villa", BHA: "seagulls", EVE: "toffees", CRY: "eagles palace", NFO: "nottingham", LEE: "lufc", SUN: "black cats", BRE: "bees", FUL: "cottagers", BOU: "cherries", HUL: "tigers", COV: "sky blues", IPS: "tractor boys", WHU: "hammers", WOL: "wolves" },
  esp: { RMA: "merengues madridistas", BAR: "barca blaugrana cules fcb", ATM: "atletico de madrid colchoneros", ATH: "bilbao leones", BET: "beticos", SEV: "sevilla fc nervionenses", VIL: "submarino amarillo submarino amarelo", RSO: "la real txuri-urdin", VAL: "che", ESP: "periquitos", DEP: "la coruna corunha depor", CEL: "celta de vigo", MCF: "boquerones", RAC: "santander" },
  ita: { INT: "inter de milao milan nerazzurri internazionale", MIL: "milan ac milan rossoneri", JUV: "juve velha senhora bianconeri", ROMA: "giallorossi rom", LAZ: "biancocelesti", NAP: "napoles partenopei", FIO: "viola", TOR: "toro granata", ATA: "bergamo dea", GEN: "genova", BOL: "bolonha", COMO: "como 1907", VEN: "veneza", SAS: "neroverdi", UDI: "friulani" },
  ucl: { RMA: "merengues madridistas", BAR: "barca blaugrana", PSG: "paris", LIV: "reds", ARS: "gunners", AVL: "villa", MNC: "city", MAN: "united red devils", INT: "inter de milao milan nerazzurri", MUN: "bayern de munique", DOR: "bvb", ATM: "atletico de madrid colchoneros", FCP: "porto dragoes", SCP: "sporting de lisboa", NAP: "napoles", SLP: "slavia praga", COMO: "como 1907" },
  nba: { BKN: "brk njn", CHA: "cho", GS: "gsw", NO: "nop noh", NY: "nyk", PHX: "pho", SA: "sas", UTAH: "uta", WSH: "was", OKC: "thunder", LAL: "la lakers", LAC: "clippers", PHI: "sixers 76ers", MIN: "wolves", DAL: "mavs", CLE: "cavs", POR: "blazers" },
  nfl: { ARI: "az arz", BAL: "blt", CLE: "clv", GB: "gnb", HOU: "hst htx", JAX: "jac", KC: "kan kcc", LAC: "la sdg sd", LAR: "la ram stl", LV: "lvr rai oak", NE: "nwe nep", NO: "nor nos", NYG: "ny", NYJ: "ny", SF: "sfo", TB: "tam tbb", TEN: "oti", WSH: "was wft", IND: "clt" },
  cfb: { ALA: "bama ua ut", ARIZ: "uofa ua", ARK: "ua", AUB: "au", BAY: "bu", BOIS: "bsu", BUFF: "ub", CAL: "ucb", CIN: "uc", CLEM: "cu", COLO: "cu", CONN: "uconn", FLA: "uf", GT: "gatech gtu", HOU: "uh", ILL: "uiuc ui", IOWA: "ui", JXST: "jsu", KENN: "ksu", LOU: "ul uofl", LIB: "lu", MASS: "umass", MD: "umd", MEM: "uofm", MIA: "um", MICH: "um", MINN: "umn", MISS: "olemiss um", MIZ: "mizzou mu", MSST: "msu", "M-OH": "moh", NCSU: "ncst", NEB: "unl", NEV: "unr", ND: "ndu", OKST: "osu okstate", ORE: "uo", ORST: "osu", PITT: "upitt", RUTG: "ru", SC: "usc scar", STAN: "stanford su", SYR: "cuse su", "TA&M": "tamu atm am", TENN: "ut utk", TEX: "ut uta", TLSA: "tu", TXST: "tsu", UL: "ull", UGA: "ga", UK: "uky", USF: "sfla", UTAH: "uu", VAN: "vandy vu", VT: "vtech vatech", WAKE: "wfu wf", WASH: "uw udub", WIS: "uw wisc", WSU: "wazzu", WYO: "uw", AFA: "af usafa", ARMY: "usma", NAVY: "usna", CLT: "uncc", GAST: "gsu", GASO: "gsu", MRSH: "mu", FRES: "fsu", ARST: "asu", APP: "asu appst", SAC: "csus sacst", HAW: "uh", TOL: "ut", TULN: "tu", DEL: "ud", USA: "sala", SDSU: "sdst", MSU: "mich st", PSU: "pennst", OU: "okla", KU: "kan", KSU: "kst", ISU: "iast", IU: "ind", NU: "nw nwu", OSU: "ohst tosu", FSU: "flst", ASU: "azst", TTU: "tt", UVA: "va", WVU: "wva", UNC: "nc" },
  brb: { FOR: "leao do pici", CEA: "vozao", SPO: "leao da ilha", GOI: "esmeraldino verdao", AGO: "dragao", CRI: "tigre", AVA: "leao da ilha", PON: "macaca", CUI: "dourado", NAU: "timbu", AMG: "coelho", CRB: "galo", VIL: "tigre", JUV: "papo", OPE: "fantasma", LON: "tubarao" },
};
for (const lg of ["cdb", "sul", "pau", "car", "gau", "min"]) SEARCH_ABBR[lg] = { ...SEARCH_ABBR.brb, ...SEARCH_ABBR.lib, ...SEARCH_ABBR.bra };
// nomes de times, divisões e estádios
const SEARCH_PLACES = [
  "north|northern|norte", "south|southern|sul", "east|eastern|leste", "west|western|oeste", "state|estado|estadual",
  "new|nova|novo", "york|iorque", "england|inglaterra", "san|sao", "philadelphia|filadelfia", "louisiana|luisiana", "hawaii|havai",
  "navy|marinha", "army|exercito", "air force|forca aerea", "pittsburgh|pitt",
  "eagles|aguias", "cowboys|vaqueiros", "giants|gigantes", "jets|jatos", "bears|ursos", "lions|leoes", "falcons|falcoes", "panthers|panteras",
  "saints|santos", "buccaneers|bucs|piratas|bucaneiros", "rams|carneiros", "cardinals|cardeais", "ravens|corvos", "bengals|tigres de bengala",
  "tigers|tigres", "bulldogs|buldogues", "colts|potros", "jaguars|jaguares|jags", "texans|texanos", "titans|titas", "chiefs|chefes",
  "dolphins|golfinhos", "patriots|patriotas|pats", "commanders|comandantes", "49ers|niners", "vikings|vikingues|vikes", "seahawks|hawks",
];
// palavras de ligação não contam ("chances de playoff", "map of teams"), a não ser que só tenha elas
const STOP = new Set("de da do das dos e o a os as em na nas nos para pra por com um uma of the in on for and to at".split(" "));
const compileTerms = (list) => list.map((l) => { const p = l.split("|").map((x) => searchToks(x).join(" ")); return { words: p.map((x) => (x.includes(" ") ? x.split(" ").filter((w) => !STOP.has(w)).join(" ") : x)).join(" "), has: p.map((x) => ` ${x} `) }; });
const TERMS = compileTerms(SEARCH_TERMS), PLACES = compileTerms(SEARCH_PLACES);
function translate(groups, txt) {
  const t = ` ${searchToks(txt).join(" ")} `;
  return groups.filter((g) => g.has.some((p) => t.includes(p))).map((g) => g.words).join(" ");
}

// ------------------------------------------------------------------ comparação
// aceita 1 letra errada/faltando/sobrando em palavras de 4+ letras (2 em palavras de 7+)
function editDist(a, b) {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 9;
  let prev2 = null, prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1); // letras trocadas
      cur.push(v);
    }
    prev2 = prev; prev = cur;
  }
  return prev[n];
}
// distância entre a palavra digitada e o começo de uma palavra do site, guardada para não refazer a conta
let typoMemo = new Map();
function typoCost(w, t) {
  const key = `${w} ${t}`;
  let best = typoMemo.get(key);
  if (best === undefined) {
    best = 9;
    for (const L of [w.length - 1, w.length, w.length + 1, w.length + 2]) if (L > 0 && t.length >= L - 1) best = Math.min(best, editDist(w, t.slice(0, L)));
    if (typoMemo.size > 200000) typoMemo = new Map();
    typoMemo.set(key, best);
  }
  return best;
}
// name: o que aparece na tela; alt: outros nomes, que contam um pouco menos (altCost)
const entry = (x, name, alt = "", altCost = 0.6, base = 0, tags = "") => ({ x, title: searchToks(x.t || x.label || x.n || x.name || name).join(" "), full: foldK(name), toks: nameToks(name), alt: nameToks(alt), altCost, base, tags: searchToks(tags) });
// tags: siglas do próprio item, da mais oficial para a menos; digitar só a sigla põe o item no topo.
// Quanto menor c, melhor. typo: algum pedaço só é parecido; altTypo: parecido só com um dos outros nomes.
function matchCost(words, e) {
  if (words.length === 1) {
    const i = e.tags.indexOf(words[0]);
    if (i >= 0) return { x: e.x, c: i ? -0.2 : -0.3, typo: false, altTypo: false };
  }
  let c = e.base, typo = false, altTypo = false;
  for (const w of words) {
    if (e.toks.some((t) => t === w || (w.length > 2 && t === `${w}s`))) continue;
    if (words.length === 1 && w.length <= 4 && e.altCost <= 0.1 && e.toks.includes(w)) return { x: e.x, c: -0.15, typo, altTypo };
    if (w.length <= 4 && e.alt.includes(w)) { if (words.length === 1 && e.altCost <= 0.1) return { x: e.x, c: -0.1, typo, altTypo }; c += Math.min(e.altCost, 0.08); continue; } // sigla certinha (QB, AFC, TD)
    if (w.length === 1 && words.length === 1) return null;
    if (e.toks.some((t) => t.startsWith(w))) { c += 0.15; continue; }
    if (e.alt.some((t) => (w.length <= 2 ? t === w : t.startsWith(w)))) { c += e.altCost; continue; }
    if (e.full.includes(w)) { c += 0.7; typo = true; continue; } // no meio de uma palavra
    const max = /\d/.test(w) ? 0 : w.length >= 7 ? 2 : w.length >= 4 ? 1 : 0; // número errado não é erro de digitação: 2019 não é 2018
    if (!max) return null;
    let name = 9, alt = 9;
    for (const t of e.toks) name = Math.min(name, typoCost(w, t));
    for (const t of e.alt) alt = Math.min(alt, typoCost(w, t));
    if (Math.min(name, alt) > max) return null;
    if (alt < name) altTypo = true;
    c += alt < name ? alt + e.altCost : name;
    typo = true;
  }
  if (e.title === words.join(" ")) c -= 0.5;
  else if (words.length > 1 && e.full.includes(words.join(" "))) c -= 0.05; // empate: primeiro quem tem as palavras juntas
  return { x: e.x, c, typo, altTypo };
}
const NO_HITS = [];
function pick(entries, words, n) {
  if (!words.length) return NO_HITS;
  return entries.map((e) => matchCost(words, e)).filter(Boolean).sort((a, b) => a.c - b.c).slice(0, n); // empate mantém a ordem original
}

// ------------------------------------------------------------------ páginas do site
// [título, endereço, outros nomes, ação antes de abrir, texto para achar na página]
function searchPages() {
  const out = [];
  const add = (t, h, alt, o = {}) => out.push(entry({ t, h, s: o.s || "", go: o.go, find: o.find }, t, alt, 0.3, o.base || 0, o.tags));
  const LEAGUE_WORDS = { nfl: "nfl profissional pro", cfb: "college cfb ncaa ncaaf ncaafb cf fbs universitario universitaria faculdade", nba: "nba basquete basketball basquetebol", bra: "brasileirao brasileiro serie a futebol soccer campeonato brasileiro", lib: "copa libertadores da america conmebol futebol soccer", eng: "premier league epl premiership ingles inglesa inglaterra campeonato ingles english england futebol soccer", esp: "laliga la liga espanhol espanhola espanha campeonato espanhol spain spanish primera division futebol soccer", ita: "serie a calcio italiano italiana italia campeonato italiano italy italian futebol soccer", ucl: "champions league liga dos campeoes uefa europa futebol soccer ucl",
    brb: "serie b segunda divisao segundona brasileirao b acesso futebol soccer campeonato brasileiro", cdb: "copa do brasil futebol soccer", sul: "copa sul-americana sulamericana sudamericana sula conmebol futebol soccer", pau: "paulistao campeonato paulista estadual estaduais sao paulo futebol soccer", car: "cariocao campeonato carioca estadual estaduais rio de janeiro taca guanabara taca rio futebol soccer", gau: "gauchao campeonato gaucho estadual estaduais rio grande do sul farroupilha futebol soccer", min: "campeonato mineiro estadual estaduais minas gerais inconfidencia futebol soccer" };
  Object.keys(LEAGUES).filter(solo).forEach((lg) => { LEAGUE_WORDS[lg] = LEAGUES[lg].words || ""; });
  const both = (t, h, alt, o = {}) => (o.lgs || leaguesOf("fa")).forEach((lg) => add(t, h(lg), `${alt} ${LEAGUE_WORDS[lg]}`, { ...o, s: LG_NAME[lg], go: o.go && (() => o.go(lg)) }));
  const PO = "playoffs playoff picture chave chaveamento bracket mata-mata matamata pos-temporada postseason chances chance odds probabilidade probability seeds seed cabeca de chave classificados vaga garantidos clinched eliminados eliminated final semifinal quartas titulo title";
  const pastLgs = Object.keys(LEAGUES).filter((lg) => LEAGUES[lg].first);
  const now = (lg) => (state[lg]?.season ? `${state[lg].season} ${seasonName(lg, state[lg].season)}` : "");
  const all = Object.keys(LEAGUES).filter((lg) => !solo(lg)), ranked = { lgs: all };

  add("Jogos", "#/jogos", "games game mnf snf tnf monday thursday sunday night football partidas partida placar placares scores score scoreboard ao vivo live hoje today amanha tomorrow semana week rodada calendario schedule agenda horarios resultados results inicio home", { tags: "mnf snf tnf" });
  add("Notícias", "#/report", "report da rodada relatorio resumo summary recap noticias news destaques highlights semana week lesoes injuries");
  add("Favoritos", "#/favoritos", "meus times favorito favorites favourite my teams time do coracao seguir follow");
  Object.keys(LEAGUES).filter(solo).forEach((lg) => {
    add(LG_NAME[lg], `#/${lg}/resumo`, `liga league ${LEAGUE_WORDS[lg]} ${now(lg)}`, { base: -0.2 });
    solo(lg).search?.((t, h, alt, o) => add(`${LG_NAME[lg]} · ${t}`, h, `${alt} ${LEAGUE_WORDS[lg]} ${now(lg)}`, o));
  });
  add("NFL", "#/nfl/resumo", `liga league futebol americano american football ${LEAGUE_WORDS.nfl} ${now("nfl")}`, { base: -0.2 });
  add("College", "#/cfb/resumo", `liga league futebol americano american football ${LEAGUE_WORDS.cfb} ${now("cfb")}`, { base: -0.2, tags: "cfb ncaa ncaaf ncaafb fbs" });
  add("NBA", "#/nba/resumo", `liga league ${LEAGUE_WORDS.nba} ${now("nba")}`, { base: -0.2 });
  add("NBA · Classificação", "#/nba", `${LEAGUE_WORDS.nba} classificacao tabela standings table conferencias conferencia conferences leste oeste east west play-in playoffs seeds chances ${now("nba")}`);
  add("Brasileirão", "#/bra/resumo", `liga league ${LEAGUE_WORDS.bra} ${now("bra")}`, { base: -0.2 });
  add("Brasileirão · Classificação", "#/bra", `${LEAGUE_WORDS.bra} classificacao tabela standings table pontos libertadores sul-americana sula rebaixamento rebaixados z4 g4 g6 ${now("bra")}`, { tags: "z4 g4 g6" });
  both("Jogos por semana", (lg) => `#/${lg}/jogos`, "calendario schedule agenda semana week rodada jogos games partidas resultados results placares scores", ranked);
  both("Técnicos", (lg) => `#/tecnicos/${lg}`, "tecnico treinador treinadores coach coaches head coach comissao tecnica coaching staff hc oc dc stc coordenador coordenadores coordinator coordinators", { ...ranked, tags: "hc oc dc stc" });
  add("Premier League", "#/eng/resumo", `liga league ${LEAGUE_WORDS.eng} ${now("eng")}`, { base: -0.2 });
  add("Premier League · Classificação", "#/eng", `${LEAGUE_WORDS.eng} classificacao tabela standings table pontos champions league europa league conference rebaixamento relegation z3 g4 top 4 ${now("eng")}`, { tags: "z3 g4" });
  for (const lg of ["esp", "ita"]) {
    add(LG_NAME[lg], `#/${lg}/resumo`, `liga league ${LEAGUE_WORDS[lg]} ${now(lg)}`, { base: -0.2 });
    add(`${LG_NAME[lg]} · Classificação`, `#/${lg}`, `${LEAGUE_WORDS[lg]} classificacao tabela standings table pontos champions league europa league conference rebaixamento z3 g4 top 4 ${now(lg)}`, { tags: "z3 g4" });
    add(`Transferências ${LG_NAME[lg]}`, `#/transferencias/${lg}`, `transferencia transfers transfer mercado da bola contratacoes contratacao reforcos reforco saidas emprestimos emprestimo loan vendas venda compras compra janela transfermarkt valor mais caras ${LEAGUE_WORDS[lg]}`);
  }
  add("Libertadores", "#/lib/resumo", `liga league ${LEAGUE_WORDS.lib} ${now("lib")}`, { base: -0.2 });
  add("Libertadores · Grupos", "#/lib", `${LEAGUE_WORDS.lib} grupo grupos group groups fase de grupos stage classificacao tabela standings table pontos ${now("lib")}`);
  add("Libertadores · Mata-mata", "#/lib/playoffs", `${LEAGUE_WORDS.lib} mata-mata matamata chave chaveamento bracket knockout playoffs oitavas quartas quarterfinals semifinal semifinais final campeao champion confrontos ida volta penaltis ${now("lib")}`);
  add("Champions", "#/ucl/resumo", `liga league ${LEAGUE_WORDS.ucl} ${now("ucl")}`, { base: -0.2, tags: "ucl" });
  add("Champions · Classificação", "#/ucl", `${LEAGUE_WORDS.ucl} classificacao tabela standings table pontos fase de liga league phase ${now("ucl")}`);
  add("Champions · Mata-mata", "#/ucl/playoffs", `${LEAGUE_WORDS.ucl} mata-mata matamata chave chaveamento bracket knockout playoffs oitavas quartas quarterfinals semifinal semifinais final campeao champion confrontos ida volta penaltis ${now("ucl")}`);
  ["brb", "cdb", "sul", "pau", "car", "gau", "min"].forEach((lg) => {
    const has = (k) => LEAGUES[lg].tabs.find(([x]) => x === k), words = `${LEAGUE_WORDS[lg]} ${now(lg)}`;
    add(LG_NAME[lg], `#/${lg}/resumo`, `liga league ${words}`, { base: -0.2 });
    if (has("tabela")) add(`${LG_NAME[lg]} · ${has("tabela")[1]}`, `#/${lg}`, `${words} grupo grupos group groups classificacao tabela standings table pontos rebaixamento acesso`);
    if (has("playoffs")) add(`${LG_NAME[lg]} · Mata-mata`, `#/${lg}/playoffs`, `${words} mata-mata matamata chave chaveamento bracket knockout playoffs fase fases oitavas quartas semifinal semifinais final campeao champion confrontos ida volta penaltis`);
  });
  add("NFL · Classificação", "#/nfl", `nfl classificacao tabela standings table divisoes divisao divisions division conferencias conferences afc nfc campanha record w l wl pct pf pa vitorias derrotas wins losses profissional ${now("nfl")}`);
  add("Playoffs NFL", "#/nfl/playoffs", `${PO} super bowl superbowl sb wild card wildcard wc wcg div divisional champ afccg nfccg repescagem afc nfc ${now("nfl")}`, { tags: "sb wc" });
  add("Playoffs NBA", "#/nba/playoffs", `${PO} ${LEAGUE_WORDS.nba} play-in playin finals finais serie series final de conferencia ${now("nba")}`);
  add("Simulador de playoffs", "#/nfl/simulador", `${PO} simular simulacao simulator simulation machine cenarios scenarios e se what if escolher vencedores pick winners ${LEAGUE_WORDS.nfl}`);
  add("Palpites dos playoffs", "#/nfl/palpites", `${PO} palpite palpitar bolao aposta apostas picks pick em pickem predictions previsao prediction challenge acertos ${LEAGUE_WORDS.nfl}`);
  add("Fantasy da NFL", "#/nfl/fantasy", `fantasy football fantasi cartola escalar escalacao time dos sonhos lineup salary cap moedas cartoletas mercado liga league ranking pontos ${LEAGUE_WORDS.nfl}`);
  add("Para quem torcer", "#/nfl/torcer", `torcida torcendo rooting guide root for secar resultados que ajudam vaga ${PO} ${LEAGUE_WORDS.nfl}`);
  add("College · Rankings", "#/cfb/rankings", `${LEAGUE_WORDS.cfb} football ranking rankings top 25 ap coaches poll cfp ${now("cfb")}`, { tags: "ap" });
  add("College · Classificação", "#/cfb", `${LEAGUE_WORDS.cfb} football classificacao tabela standings table conferencias conferencia conferences conference ${now("cfb")}`);
  add("Playoffs College", "#/cfb/playoffs", `${PO} ${LEAGUE_WORDS.cfb} cfp cfbp ncg cfpnc qf sf national championship campeonato nacional ${now("cfb")}`, { tags: "cfp ncg" });
  add("Bowls", "#/cfb/bowls", `bowl games jogos ${LEAGUE_WORDS.cfb}`);
  add("Como funciona o college", "#/cfb/como-funciona", `how it works explicacao entender guia guide ${LEAGUE_WORDS.cfb} fbs fcs division conferencias conferences`);
  both("Estatísticas dos jogadores", (lg) => `#/estatisticas/${lg}`, "stats statistics player players lideres leaders ranking rankings melhores best numeros", ranked);
  both("Ranking de ataques e defesas", (lg) => `#/estatisticas/${lg}/times`, "estatisticas stats statistics dos times time team teams offense offenses offensive defense defenses defensive melhores best jardas yards pontos points ppg ypg ypp pf pa off def ofs to tos", ranked);
  add("Eficiência dos times (EPA)", "#/estatisticas/nfl/eficiencia", `eficiencia efficiency epa expected points added pontos esperados sucesso success rate ataque defesa offense defense passe corrida avancadas advanced analytics ${LEAGUE_WORDS.nfl}`, { tags: "epa" });
  both("Power ranking", (lg) => `#/estatisticas/${lg}/power`, "powerranking rankings forca dos times strength melhores times best teams fpi pwr pr sos nota", { tags: "fpi sos" });
  both("Comparar jogadores", (lg) => `#/comparar/${lg}/j`, "comparador comparacao compare comparison versus vs player players lado a lado side by side", ranked);
  both("Comparar times", (lg) => `#/comparar/${lg}/t`, "comparador comparacao compare comparison versus vs team teams lado a lado side by side", ranked);
  const PAST = "outras outra temporada antigas antiga antigos anteriores anterior ultima passado anos ano historico historia past previous last other old season seasons year years history archive campeoes campeao champions champion vencedores winners super bowl superbowl sb bcs cfp playoffs playoff chave bracket classificacao standings";
  both("Temporadas passadas", (lg) => `#/temporadas/${lg}`, PAST, { lgs: pastLgs });
  both("Recordes", (lg) => `#/recordes/${lg}`, "record records recorde historico historicos historia history all-time alltime de todos os tempos maiores marcas");
  both("Mapa dos times", (lg) => `#/mapa/${lg}`, "map maps estadios estadio stadiums stadium arenas localizacao location cidades cidade cities city onde fica where estados states team teams");
  // estas páginas só entram na busca quando existem no site
  if (typeof conta === "object" && (conta.on || conta.user)) add("Conta", "#/preferencias", "login entrar sair logout google account perfil profile sincronizar sync");
  if (typeof renderPrefs === "function") add("Preferências", "#/preferencias", "configuracoes configuracao ajustes opcoes settings preferences options tema theme claro escuro light dark mode pagina inicial home medidas unidades units altura peso height weight metros quilos pes libras");
  if (typeof renderTransactions === "function") add("Transferências NFL", "#/transferencias", "transferencia transacoes transacao transactions transaction transfers trocas troca trades trade contratacoes contratacao contratados signings signing signed dispensas dispensa dispensados cortes cortados cuts released waivers waiver practice squad ps free agency agent agents fa mercado movimentacoes roster moves ir pup elenco profissional");
  if (typeof renderDraft === "function") add("Draft da NFL", "#/draft", "draft drafts pick picks escolha escolhas rodada round primeira prospects prospect calouros rookies rookie mock recrutamento");
  add("Transferências NBA", "#/transferencias/nba", `transferencia transacoes transactions transfers trocas troca trades trade contratacoes contratacao signings signed dispensas dispensa waived waivers free agency agent mercado movimentacoes two-way ten day g league ${LEAGUE_WORDS.nba}`);
  add("Draft da NBA", "#/draft/nba", `draft drafts pick picks escolha escolhas rodada round primeira calouros rookies rookie recrutamento ${LEAGUE_WORDS.nba}`);
  add("Transferências Brasileirão", "#/transferencias/bra", `transferencia transfers transfer mercado da bola contratacoes contratacao reforcos reforco saidas emprestimos emprestimo loan vendas venda compras compra janela transfermarkt valor mais caras ${LEAGUE_WORDS.bra}`);
  add("Transferências Libertadores", "#/transferencias/lib", `transferencia transfers transfer mercado da bola contratacoes contratacao reforcos reforco saidas emprestimos emprestimo loan vendas venda compras compra janela transfermarkt ${LEAGUE_WORDS.lib}`);
  add("Transferências Premier League", "#/transferencias/eng", `transferencia transfers transfer mercado da bola contratacoes contratacao reforcos reforco saidas emprestimos emprestimo loan vendas venda compras compra janela transfermarkt valor mais caras ${LEAGUE_WORDS.eng}`);
  add("Transferências Champions", "#/transferencias/ucl", `transferencia transfers transfer mercado da bola contratacoes contratacao reforcos reforco saidas emprestimos emprestimo loan vendas venda compras compra janela transfermarkt ${LEAGUE_WORDS.ucl}`);
  if (typeof renderPortal === "function") add("Transfer portal do college", "#/transferencias/cfb", "portal transferencias transferencia transfers transfer entrou no portal cfb ncaa universitario faculdade mercado");
  if (typeof notices === "object" && notices.url) add("Código do dono", "#/preferencias/dono", "dono owner administrador admin sem limite de avisos");
  if (typeof notices === "object" && notices.url) add("Avisos", "#/preferencias", "notificacoes notificacao notifications alertas alerta alerts push avisar celular iphone");
  add("Odds e casas de apostas", "#/preferencias", "odd odds aposta apostas casa casas bet betting cotacao cotacoes americano brasileiro decimal american moneyline");
  add("Moeda dos salários", "#/preferencias", "moeda currency dolar real euro libra salario salarios salary contrato contratos contract contracts");
  const R = "regra regras rules rule football futebol americano entender aprender learn guia guide";
  add("Regras: como funciona o jogo", "#/regras/jogo", `${R} how it works how to play basico basics iniciante beginner explicacao`);
  add("Penalties (faltas)", "#/regras/faltas", `${R} falta penalty foul fouls flag flags bandeira punicao infracoes`);
  add("Formações de ataque", "#/regras/ataque", `${R} formacao formation formations offense offensive personnel posicoes posicao positions position`);
  add("Defesa e coverages", "#/regras/defesa", `${R} defense defensive cobertura coberturas marcacao formacoes formacao formation formations fronts front blitz man zone zona posicoes posicao positions position`);
  add("Rotas", "#/regras/rotas", `${R} rota route routes route tree arvore de rotas recebedores receivers conceitos concepts`);

  // divisões da NFL e conferências do college
  for (const c of state.nfl.conferences) {
    add(c.abbr, "#/nfl", `${c.name} conferencia conference classificacao standings`, { s: "Conferência", base: 0.1, find: c.abbr, go: () => { state.nflView = "conf"; } });
    for (const d of c.divisions) add(d.name, "#/nfl", `${translate(PLACES, d.name)} divisao division classificacao standings`, { s: "Divisão", base: 0.1, find: d.name, go: () => { state.nflView = "div"; } });
  }
  const CONF = { big10: "b1g b10 bigten", big12: "b12 xii", american: "aac", mwest: "mwc mw", usa: "cusa", midam: "mac", belte: "sbc", beltw: "sbc", pac12: "pac p12" };
  for (const c of state.cfb.conferences) {
    add(confLabel(c), "#/cfb", `${c.name} ${c.abbr || ""} ${CONF[String(c.abbr || "").toLowerCase()] || ""} ${translate(PLACES, c.name)} conferencia conference classificacao standings college`, { s: "Conferência", base: 0.1, tags: `${confAbbr(c)} ${CONF[String(c.abbr || "").toLowerCase()] || ""}`, go: () => { state.cfbConf = c.name; } });
  }
  // cada temporada passada, pelo ano
  for (const lg of pastLgs.filter((x) => state[x])) {
    for (let y = (+state[lg].season || new Date().getFullYear()) - 1; y >= LEAGUES[lg].first; y--) {
      out.push({ ...entry({ t: `Temporada ${seasonName(lg, y)}`, h: `#/temporadas/${lg}/${y}`, s: LG_NAME[lg] }, `Temporada ${seasonName(lg, y)}`, `${PAST} ${LEAGUE_WORDS[lg]}`, 0.3), year: String(y) });
    }
  }
  return out;
}

// ------------------------------------------------------------------ regras e jogadas
let rulesEntries = null;
function searchRules() {
  if (rulesEntries || typeof PENALTIES === "undefined") return rulesEntries || [];
  const list = [];
  // find: como o item está escrito na página, para rolar até ele
  const add = (t, s, h, find = t, more = "", tags = "") => list.push(entry({ t, s, h: `#/regras/${h}`, find }, `${t} ${s}`, `${more} ${translate(TERMS, `${t} ${s} ${more}`)}`, 0.1, 0.2, tags));
  const POS_TAGS = { T: "ot lt rt", G: "og lg rg", LB: "ilb", S: "fs ss saf", K: "pk", "RB / HB": "tb" };
  [[POS_OFF, "ataque"], [POS_ST, "ataque"], [POS_DEF, "defesa"]].forEach(([ps, h]) => ps.forEach(([ab, n]) => add(n, ab === n ? "Posição" : `Posição · ${ab}`, h, n, "", `${ab} ${POS_TAGS[ab] || ""}`)));
  PENALTIES.forEach((g) => g.items.forEach(([pt, en]) => add(pt, en === pt ? "Falta" : en, "faltas", en, "falta")));
  CFB_DIFF.filter(([t]) => t === "Targeting").forEach(([t]) => add(t, "Falta no college", "faltas"));
  OFF_FORMS.forEach((f) => add(f.n, "Formação de ataque", "ataque"));
  DEF_FORMS.forEach((f) => add(f.n, "Front da defesa", "defesa"));
  COVERAGES.forEach((f) => add(f.n, "Coverage", "defesa", f.n, f.tag));
  DEF_GUIDE.forEach((g) => { add(g.t, "Defesa", "defesa"); g.sub.forEach(([n]) => add(n, g.t, "defesa")); });
  ROUTE_TREE.forEach((r) => add(r[1], "Rota", "rotas"));
  ROUTES_MORE.forEach((r) => add(r[0], "Rota", "rotas"));
  CONCEPTS.forEach((r) => add(r[0], "Conceito de rotas", "rotas"));
  BASICS.forEach((g) => g.items.forEach(([t, d]) => add(t, "Como funciona", "jogo", t, (d.match(/<b>.*?<\/b>/g) || []).join(" ").replace(/<\/?b>/g, ""))));
  return (rulesEntries = list);
}

// ------------------------------------------------------------------ times, jogadores, estatísticas, estádios
const searchTeams = () => loadedLeagues().flatMap((lg) => allTeams(lg).map((t) => entry({ ...t, lg }, `${t.name} ${t.abbr} ${t.short}`, `${SEARCH_ABBR[lg]?.[t.abbr] || ""} ${translate(PLACES, t.name)} ${t.nick || ""}`, 0.6, 0, `${t.abbr} ${SEARCH_ABBR[lg]?.[t.abbr] || ""}`)));
// atletas e eventos de anos passados, nos esportes sem times que guardam essa lista (solo.archive)
let oldAthletes = [], oldEvents = [];
const loadArchive = async (lg) => {
  const d = await solo(lg).archive?.(lg);
  if (!d) return;
  oldAthletes = [...oldAthletes.filter(({ x }) => x.lg !== lg), ...d.athletes.map((x) => entry(x, x.name, "", 0.6, 0.05))];
  oldEvents = [...oldEvents.filter(({ x }) => x.lg !== lg), ...d.events.map((x) => entry(x, x.name))];
};
const playerEntries = new WeakMap(); // a lista só muda quando chegam dados novos
function searchPlayers(lg) {
  const ps = state.players[lg];
  if (!ps) return [];
  if (!playerEntries.has(ps)) {
    const tm = teamMap(lg), score = new Map(ps.map((p) => [p, kit(lg).score(p)]));
    const pos = Object.fromEntries(Object.entries({ basq: SEARCH_POS_BB, fut: SEARCH_POS_SC }[LEAGUES[lg].sport] || SEARCH_POS).map(([k, v]) => [k, `${v} ${translate(TERMS, v)}`]));
    playerEntries.set(ps, [...ps].sort((a, b) => score.get(b) - score.get(a)).map((p) => {
      const t = tm[p.t];
      return entry({ ...p, lg }, p.n, `${p.p || ""} ${pos[p.p] || ""} ${t ? `${t.name} ${t.abbr} ${SEARCH_ABBR[lg]?.[t.abbr] || ""}` : ""}`);
    }));
  }
  return playerEntries.get(ps);
}
const statEntries = (lg) => { const abbr = { basq: SEARCH_STATS_BB, fut: SEARCH_STATS_SC }[LEAGUES[lg].sport] || SEARCH_STATS; return (kit(lg).boards || []).flatMap((g) => g.items.map((b) => entry({ ...b, g: g.g, lg }, `${b.label} ${g.g}`, `${abbr[b.k] || ""} ${translate(TERMS, `${b.label} ${g.g}`)}`, 0.1, 0, abbr[b.k]))); };
const searchStadiums = () => loadedLeagues().flatMap((lg) => {
  const tm = teamMap(lg);
  return Object.entries(state.stadiums?.[lg] || {}).filter(([, v]) => v.name).map(([id, v]) => entry({ v, lg, t: tm[id], id }, `${v.name} ${v.city}`, `estadio estadios stadium stadiums arena casa ${tm[id]?.name || ""} ${translate(PLACES, `${v.city} ${tm[id]?.name || ""}`)}`));
});
const searchBowls = () => (state.cfb.postGames || []).filter((g) => g.note).map((g) => entry(g, g.note.replace(/ Presented by .*/, ""), "bowl bowls college quartas quarterfinal semifinal final"));

let searchPlayersLoading = null;
// a busca acha times e jogadores de todas as ligas, mesmo as desligadas no filtro
const loadAllPlayers = () => (searchPlayersLoading = searchPlayersLoading || Promise.all(Object.keys(LEAGUES).map((lg) => loadLeague(lg).then(() => (solo(lg) ? loadArchive(lg) : loadPlayers(lg))).catch(() => null))));

// ------------------------------------------------------------------ busca
const LEAGUE_OF = { tenis: "ten", tennis: "ten", atp: "ten", wta: "ten", ufc: "ufc", f1: "f1", formula: "f1", nfl: "nfl", college: "cfb", cfb: "cfb", ncaa: "cfb", ncaaf: "cfb", ncaafb: "cfb", fbs: "cfb", universitario: "cfb", universitaria: "cfb", nba: "nba", basquete: "nba", basketball: "nba", brasileirao: "bra", brasileiro: "bra", libertadores: "lib", conmebol: "lib", epl: "eng", premier: "eng", ingles: "eng", laliga: "esp", espanhol: "esp", espanhola: "esp", italiano: "ita", italiana: "ita", calcio: "ita", champions: "ucl", uefa: "ucl", ucl: "ucl", segundona: "brb", sulamericana: "sul", sudamericana: "sul", sula: "sul", paulistao: "pau", cariocao: "car", gauchao: "gau" };
// palavras que só dizem o tipo do resultado: "jogador mahomes", "time bills", "chiefs schedule"
const KIND = {
  teams: new Set("time times team teams equipe equipes jogos jogo games game calendario schedule elenco roster retrospectiva".split(" ")),
  players: new Set("jogador jogadores player players estatistica estatisticas stats".split(" ")),
  events: new Set("evento eventos event events luta lutas fight fights card".split(" ")),
  stats: new Set("estatistica estatisticas stats stat lider lideres leader leaders ranking mais most melhores best".split(" ")),
};
let hits = []; // resultados na tela, na ordem em que aparecem
function runSearch() {
  const typed = searchToks(search.value);
  // uma letra só vale quando é posição: K, P, C, G, T, S, H
  if (typed.join("").length < 2 && !/^[kpcgtsh]$/.test(typed[0] || "")) { results.hidden = true; return; }
  // "DE" e "TO" em maiúscula são siglas (defensive end, turnovers), não palavras de ligação
  const caps = search.value !== search.value.toUpperCase() || typed.length <= 2 ? new Set((search.value.match(/\b(DE|TO)\b/g) || []).map(fold)) : new Set();
  let words = typed.filter((w) => !STOP.has(w) || caps.has(w));
  if (!words.length) words = typed;
  const lgw = words.map((w) => LEAGUE_OF[w]).find(Boolean);
  // tira o que só diz a liga ou o tipo; se não sobrar nada, procura pelo nome mesmo ("Boston College")
  const only = (kind) => words.filter((w) => !LEAGUE_OF[w] && !KIND[kind]?.has(w));
  // sem o nome da liga na busca, o clube que joga liga e copa aparece uma vez só, pela liga
  const twice = (lg, id) => LEAGUES[lg].cup && leaguesOf(LEAGUES[lg].sport).some((x) => !LEAGUES[x].cup && state[x] && teamMap(x)[id]);
  const athletes = (yes) => searchTeams().filter(({ x }) => !!solo(x.lg) === yes);
  const inLg = (list) => list.filter(({ x }) => (lgw ? x.lg === lgw : !twice(x.lg, x.v || !x.n ? x.id : x.t)));
  const year = words.find((w) => /^(19|20)\d\d$/.test(w));
  const pages = searchPages().filter((e) => !e.year || e.year === year);

  const secs = [
    { title: "Páginas", hits: pick(pages, words, 5), row: (p) => ({ h: p.h, html: `<span>${esc(p.t)}</span>`, r: p.s, go: p.go, find: p.find }) },
    { title: "Times", hits: pick(inLg(athletes(false)), only("teams"), 6), row: (t) => (words.includes("retrospectiva") && retroReady(t.lg, t.id) ? { h: retroHref(t.lg, t.id), html: `${img(t.logo)}<span>Retrospectiva: ${esc(t.name)}</span>`, r: LG_NAME[t.lg] } : { h: `#/time/${t.lg}/${esc(t.id)}`, html: `${img(t.logo)}<span>${esc(t.name)}</span>`, r: LG_NAME[t.lg] }) },
    { title: "Atletas", hits: pick(inLg(athletes(true).concat(oldAthletes)), only("players"), 6), row: (t) => ({ h: `#/time/${t.lg}/${esc(t.id)}`, html: `${img(t.logo)}<span>${esc(t.name)}</span>`, r: LG_NAME[t.lg] }) },
    { title: "Eventos", hits: pick(inLg(oldEvents), only("events"), 5), row: (g) => ({ h: `#/jogo/${g.lg}/${esc(g.id)}`, html: `<span>${esc(g.name)}</span>`, r: g.date.slice(0, 4) }) },
    { title: "Estádios", hits: pick(inLg(searchStadiums()), only("stadiums"), 5), row: ({ id, v, lg, t }) => ({ h: `#/time/${lg}/${esc(id)}`, html: `${t ? img(t.logo) : ""}<span>${esc(v.name)}</span>`, r: t?.short || "" }) },
    { title: "Jogadores", hits: pick(inLg(loadedLeagues().flatMap(searchPlayers)), only("players"), 8), row: (p) => { const t = allTeams(p.lg).find((x) => x.id === p.t); return { h: playerHref(p.lg, p.id), html: `${t ? img(t.logo) : ""}<span>${esc(p.n)} <span class="muted small">${esc(p.p || "")}</span></span>`, r: `${t?.short || ""} · ${LG_NAME[p.lg]}` }; } },
    { title: "Estatísticas", hits: pick(lgw ? statEntries(lgw) : leaguesOf("fa").slice(0, 1).concat("nba", "bra").flatMap(statEntries), only("stats"), 5), row: (b) => ({ h: `#/estatisticas/${b.lg}/${b.k}`, html: `<span>${esc(b.label)}</span>`, r: b.lg !== "nfl" ? `${b.g} · ${LG_NAME[b.lg]}` : b.g }) },
    { title: "Bowls", hits: lgw && lgw !== "cfb" ? NO_HITS : pick(searchBowls(), only("bowls"), 5), row: (g) => ({ h: `#/bowl/${esc(g.id)}`, html: `<span>${esc(g.note.replace(/ Presented by .*/, ""))}</span>`, r: "" }) },
    { title: "Regras e jogadas", hits: pick(searchRules(), only("rules"), 5), row: (r) => ({ h: r.h, html: `<span>${esc(r.t)}</span>`, r: r.s, find: r.find }) },
  ];
  // acerto exato em outra seção: os só "parecidos" são ruído. Na mesma seção, os nomes parecidos continuam, embaixo.
  const sure = secs.filter((s) => s.hits.some((h) => !h.typo));
  secs.forEach((s) => { if (sure.length) s.hits = s.hits.filter((h) => !h.typo || (!h.altTypo && sure.every((o) => o === s))); });
  // a seção com o melhor acerto vem primeiro
  const shown = secs.filter((s) => s.hits.length).sort((a, b) => a.hits[0].c - b.hits[0].c);
  hits = [];
  results.innerHTML = shown.map((s) => `<div class="sr-sec">${s.title}</div>${s.hits.map(({ x }) => {
    const r = s.row(x);
    hits.push(r);
    return `<a href="${r.h}" data-i="${hits.length - 1}">${r.html}<span class="muted small sr-r">${esc(r.r)}</span></a>`;
  }).join("")}`).join("") || `<p class="muted" style="padding:10px;margin:0">${searchPlayersLoading && !state.players.nfl ? "Carregando jogadores…" : "Nada encontrado."}</p>`;
  results.scrollTop = 0;
  results.hidden = false;
}

// rola até o item dentro da página e pisca a borda dele
function showOnPage(find) {
  const want = searchToks(find).join(" ");
  const el = [...document.querySelectorAll("#app h3, #app b")].find((x) => ` ${searchToks(x.textContent).join(" ")} `.replace(/^ \d /, " ").startsWith(` ${want} `));
  if (!el) return;
  for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
  const box = el.closest("li, tr, details, .card") || el;
  const bar = document.querySelector(".masthead");
  const head = getComputedStyle(bar).position === "sticky" ? bar.offsetHeight : 0;
  window.scrollTo({ top: box.getBoundingClientRect().top + window.scrollY - head - 14 });
  box.classList.add("search-hit");
  setTimeout(() => box.classList.remove("search-hit"), 1600);
}
// a busca abre por cima da página: lupa do menu de cima ou da barra de baixo
const searchBox = document.getElementById("search-box");
function openSearch() {
  searchBox.hidden = false;
  search.focus(); // dentro do toque: sem isso o iPhone não abre o teclado
}
function closeSearch() {
  searchBox.hidden = true;
  results.hidden = true;
  search.value = "";
  search.blur();
}
function openHit(r) {
  closeSearch();
  r.go?.();
  const after = () => { if (r.find) showOnPage(r.find); };
  if (location.hash === r.h) { route(); after(); return; }
  window.addEventListener("hashchange", after, { once: true }); // roda depois do route(), que já está ouvindo
  location.hash = r.h;
}

search.addEventListener("focus", () => { Promise.all([loadAllPlayers(), loadStadiums()]).then(() => { if (document.activeElement === search) runSearch(); }); });
search.addEventListener("input", runSearch);
search.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !results.hidden && hits.length) openHit(hits[0]);
  if (e.key === "Escape") closeSearch();
});
results.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-i]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return; // com Command/Ctrl o link abre em outra aba
  e.preventDefault();
  openHit(hits[+a.dataset.i]);
});
document.addEventListener("click", (e) => {
  if (e.target.closest?.("[data-search]")) openSearch();
  else if (!searchBox.hidden && (e.target.closest?.("[data-search-close]") || !searchBox.contains(e.target))) closeSearch();
});
