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
  "special teams|times especiais|time de especialistas",
  // faltas
  "falta|faltas|penalty|penalties|foul|fouls|flag|bandeira|infracao|punicao",
  "holding|segurar|agarrar",
  "false start|falsa partida|saida falsa|largada falsa",
  "interferencia|interference",
  "impedimento|offside|offsides",
  "zona neutra|neutral zone",
  "atraso de jogo|delay of game",
  "face mask|facemask|mascara|grade do capacete",
  "capacete|helmet",
  "unnecessary roughness|violencia|roughness",
  "roughing the passer|pancada no qb",
  "roughing the kicker|falta no kicker|falta no punter",
  "intentional grounding|jogar a bola fora",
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
  "first down|primeira descida|1st down",
  "placar|score|scoreboard",
  "kickoff|kick off|chute inicial|pontape inicial",
  "punt|punts|chutar para longe",
  "extra point|ponto extra|pat",
  "two-point conversion|two point conversion|conversao de 2 pontos|conversao de dois pontos|2 point conversion",
  "turnovers|turnover|perda de posse|perda da bola|roubo de bola",
  "overtime|prorrogacao|ot|tempo extra",
  "tempo de jogo|game clock|duracao|relogio|quartos|quarters|timeout|timeouts|pedido de tempo|intervalo|halftime",
  "clock management|gestao do relogio|relogio|controle do relogio",
  "relogio de jogada|play clock",
  "challenge|desafio|replay|revisao|review|video",
  "linha de scrimmage|line of scrimmage",
  "red zone|redzone|zona vermelha",
  "field position|posicao de campo",
  "onside kick|chute curto",
  "end zone|endzone|zona final",
  "goal line|linha do gol|linha de gol",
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
  "play-action|play action|corrida falsa",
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
  "kicker|kickers|pk|chutador|chutadores",
  "punter|punters",
  "returner|retornador|retornadores",
  "holder|segurador",
];
// posição do jogador na ESPN → nome por extenso (o resto vem de SEARCH_TERMS)
const SEARCH_POS = {
  QB: "quarterback", RB: "running back", FB: "fullback", WR: "wide receiver", TE: "tight end", OL: "offensive line",
  OT: "offensive tackle offensive line", G: "guard offensive line", C: "center offensive line", DL: "defensive line",
  DE: "defensive end defensive line", EDGE: "defensive end", DT: "defensive tackle defensive line", NT: "nose tackle defensive line",
  LB: "linebacker", CB: "cornerback defensive back", S: "safety defensive back", DB: "defensive back", PK: "kicker", P: "punter", LS: "long snapper",
};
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
const compileTerms = (list) => list.map((l) => { const p = l.split("|").map((x) => searchToks(x).join(" ")); return { words: p.join(" "), has: p.map((x) => ` ${x} `) }; });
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
const entry = (x, name, alt = "", altCost = 0.6, base = 0) => ({ x, title: searchToks(x.t || x.label || x.n || x.name || name).join(" "), full: foldK(name), toks: nameToks(name), alt: nameToks(alt), altCost, base });
// Quanto menor c, melhor. typo: algum pedaço só é parecido; altTypo: parecido só com um dos outros nomes.
function matchCost(words, e) {
  let c = e.base, typo = false, altTypo = false;
  for (const w of words) {
    if (e.toks.some((t) => t === w || t === `${w}s`)) continue;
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
  const add = (t, h, alt, o = {}) => out.push(entry({ t, h, s: o.s || "", go: o.go, find: o.find }, t, alt, 0.3, o.base || 0));
  const LEAGUE_WORDS = { nfl: "nfl profissional pro", cfb: "college cfb ncaa universitario universitaria faculdade" };
  const both = (t, h, alt, o = {}) => ["nfl", "cfb"].forEach((lg) => add(t, h(lg), `${alt} ${LEAGUE_WORDS[lg]}`, { ...o, s: LG_NAME[lg], go: o.go && (() => o.go(lg)) }));
  const PO = "playoffs playoff picture chave chaveamento bracket mata-mata matamata pos-temporada postseason chances chance odds probabilidade probability seeds seed cabeca de chave classificados vaga garantidos clinched eliminados eliminated final semifinal quartas titulo title";
  const now = (lg) => String(state[lg].season || "");

  add("Jogos", "#/jogos", "games game partidas partida placar placares scores score scoreboard ao vivo live hoje today amanha tomorrow semana week rodada calendario schedule agenda horarios resultados results inicio home");
  add("Report da rodada", "#/report", "relatorio resumo summary recap noticias news destaques highlights semana week lesoes injuries");
  add("Meus times", "#/favoritos", "favoritos favorito favorites favourite my teams time do coracao seguir follow");
  both("Técnicos", () => "#/tecnicos", "tecnico treinador treinadores coach coaches head coach comissao tecnica coaching staff coordenador coordenadores coordinator coordinators", { go: (lg) => { state.coachLg = lg; } });
  add("NFL", "#/nfl", `classificacao tabela standings table divisoes divisao divisions division conferencias conferences afc nfc campanha record vitorias derrotas wins losses profissional ${now("nfl")}`);
  add("Playoffs NFL", "#/nfl/playoffs", `${PO} super bowl superbowl wild card wildcard divisional repescagem afc nfc ${now("nfl")}`);
  add("College", "#/cfb", `${LEAGUE_WORDS.cfb} football ranking rankings top 25 ap coaches poll cfp classificacao tabela standings table conferencias conferencia conferences conference ${now("cfb")}`);
  add("Playoffs College", "#/cfb/playoffs", `${PO} ${LEAGUE_WORDS.cfb} cfp national championship campeonato nacional ${now("cfb")}`);
  add("Bowls", "#/cfb/bowls", `bowl games jogos ${LEAGUE_WORDS.cfb}`);
  add("Como funciona o college", "#/cfb/como-funciona", `how it works explicacao entender guia guide ${LEAGUE_WORDS.cfb} fbs fcs division conferencias conferences`);
  both("Estatísticas dos jogadores", (lg) => `#/estatisticas/${lg}`, "stats statistics player players lideres leaders ranking rankings melhores best numeros");
  both("Ranking de ataques e defesas", (lg) => `#/estatisticas/${lg}/times`, "estatisticas stats statistics dos times time team teams offense offenses offensive defense defenses defensive melhores best jardas yards pontos points");
  both("Power ranking", (lg) => `#/estatisticas/${lg}/power`, "powerranking rankings forca dos times strength melhores times best teams fpi nota");
  both("Comparar jogadores", (lg) => `#/comparar/${lg}/j`, "comparador comparacao compare comparison versus vs player players lado a lado side by side");
  both("Comparar times", (lg) => `#/comparar/${lg}/t`, "comparador comparacao compare comparison versus vs team teams lado a lado side by side");
  const PAST = "outras outra temporada antigas antiga antigos anteriores anterior ultima passado anos ano historico historia past previous last other old season seasons year years history archive campeoes campeao champions champion vencedores winners super bowl superbowl playoffs playoff chave bracket classificacao standings";
  both("Temporadas passadas", (lg) => `#/temporadas/${lg}`, PAST);
  both("Recordes", (lg) => `#/recordes/${lg}`, "record records recorde historico historicos historia history all-time alltime de todos os tempos maiores marcas");
  both("Mapa dos times", (lg) => `#/mapa/${lg}`, "map maps estadios estadio stadiums stadium arenas localizacao location cidades cidade cities city onde fica where estados states team teams");
  // a página de preferências pode ainda não estar publicada
  if (typeof renderPrefs === "function") add("Preferências", "#/preferencias", "configuracoes configuracao ajustes opcoes settings preferences options tema theme claro escuro light dark mode pagina inicial home medidas unidades units altura peso height weight metros quilos pes libras");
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
  for (const c of state.cfb.conferences) {
    add(confLabel(c), "#/cfb", `${c.name} ${c.abbr || ""} ${translate(PLACES, c.name)} conferencia conference classificacao standings college`, { s: "Conferência", base: 0.1, go: () => { state.cfbConf = c.name; } });
  }
  // cada temporada passada, pelo ano
  for (const lg of ["nfl", "cfb"]) {
    for (let y = (+state[lg].season || new Date().getFullYear()) - 1; y >= (lg === "nfl" ? 2002 : 2004); y--) {
      out.push({ ...entry({ t: `Temporada ${y}`, h: `#/temporadas/${lg}/${y}`, s: LG_NAME[lg] }, `Temporada ${y}`, `${PAST} ${LEAGUE_WORDS[lg]}`, 0.3), year: String(y) });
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
  const add = (t, s, h, find = t, more = "") => list.push(entry({ t, s, h: `#/regras/${h}`, find }, `${t} ${s}`, `${more} ${translate(TERMS, `${t} ${s} ${more}`)}`, 0.1, 0.2));
  [[POS_OFF, "ataque"], [POS_ST, "ataque"], [POS_DEF, "defesa"]].forEach(([ps, h]) => ps.forEach(([ab, n]) => add(n, ab === n ? "Posição" : `Posição · ${ab}`, h)));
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
const searchTeams = () => ["nfl", "cfb"].flatMap((lg) => allTeams(lg).map((t) => entry({ ...t, lg }, `${t.name} ${t.abbr} ${t.short}`, translate(PLACES, t.name))));
const playerEntries = new WeakMap(); // a lista só muda quando chegam dados novos
function searchPlayers(lg) {
  const ps = state.players[lg];
  if (!ps) return [];
  if (!playerEntries.has(ps)) {
    const tm = teamMap(lg), score = new Map(ps.map((p) => [p, offScore(p) + defScore(p)]));
    const pos = Object.fromEntries(Object.entries(SEARCH_POS).map(([k, v]) => [k, `${v} ${translate(TERMS, v)}`]));
    playerEntries.set(ps, [...ps].sort((a, b) => score.get(b) - score.get(a)).map((p) => {
      const t = tm[p.t];
      return entry({ ...p, lg }, p.n, `${p.p || ""} ${pos[p.p] || ""} ${t ? `${t.name} ${t.abbr}` : ""}`);
    }));
  }
  return playerEntries.get(ps);
}
const statEntries = (lg) => BOARD_GROUPS.flatMap((g) => g.items.map((b) => entry({ ...b, g: g.g, lg }, `${b.label} ${g.g}`, translate(TERMS, `${b.label} ${g.g}`), 0.1)));
const searchStadiums = () => ["nfl", "cfb"].flatMap((lg) => {
  const tm = teamMap(lg);
  return Object.entries(state.stadiums?.[lg] || {}).filter(([, v]) => v.name).map(([id, v]) => entry({ v, lg, t: tm[id], id }, `${v.name} ${v.city}`, `estadio estadios stadium stadiums arena casa ${tm[id]?.name || ""} ${translate(PLACES, `${v.city} ${tm[id]?.name || ""}`)}`));
});
const searchBowls = () => (state.cfb.postGames || []).filter((g) => g.note).map((g) => entry(g, g.note.replace(/ Presented by .*/, ""), "bowl bowls college quartas quarterfinal semifinal final"));

let searchPlayersLoading = null;
const loadAllPlayers = () => (searchPlayersLoading = searchPlayersLoading || Promise.all([loadPlayers("nfl"), loadPlayers("cfb")]).catch(() => null));

// ------------------------------------------------------------------ busca
// palavras de ligação não contam ("chances de playoff", "map of teams"), a não ser que só tenha elas
const STOP = new Set("de da do das dos e o a os as em na nas nos para pra por com um uma of the in on for and to at".split(" "));
const LEAGUE_OF = { nfl: "nfl", college: "cfb", cfb: "cfb", ncaa: "cfb", universitario: "cfb", universitaria: "cfb" };
// palavras que só dizem o tipo do resultado: "jogador mahomes", "time bills", "chiefs schedule"
const KIND = {
  teams: new Set("time times team teams equipe equipes jogos jogo games game calendario schedule elenco roster".split(" ")),
  players: new Set("jogador jogadores player players estatistica estatisticas stats".split(" ")),
  stats: new Set("estatistica estatisticas stats stat lider lideres leader leaders ranking mais most melhores best".split(" ")),
};
let hits = []; // resultados na tela, na ordem em que aparecem
function runSearch() {
  const typed = searchToks(search.value);
  if (typed.join("").length < 2) { results.hidden = true; return; }
  let words = typed.filter((w) => !STOP.has(w));
  if (!words.length) words = typed;
  const lgw = words.map((w) => LEAGUE_OF[w]).find(Boolean);
  // tira o que só diz a liga ou o tipo; se não sobrar nada, procura pelo nome mesmo ("Boston College")
  const only = (kind) => words.filter((w) => !LEAGUE_OF[w] && !KIND[kind]?.has(w));
  const inLg = (list) => (lgw ? list.filter((e) => e.x.lg === lgw) : list);
  const year = words.find((w) => /^(19|20)\d\d$/.test(w));
  const pages = searchPages().filter((e) => !e.year || e.year === year);

  const secs = [
    { title: "Páginas", hits: pick(pages, words, 5), row: (p) => ({ h: p.h, html: `<span>${esc(p.t)}</span>`, r: p.s, go: p.go, find: p.find }) },
    { title: "Times", hits: pick(inLg(searchTeams()), only("teams"), 6), row: (t) => ({ h: `#/time/${t.lg}/${esc(t.id)}`, html: `${img(t.logo)}<span>${esc(t.name)}</span>`, r: LG_NAME[t.lg] }) },
    { title: "Estádios", hits: pick(inLg(searchStadiums()), only("stadiums"), 5), row: ({ id, v, lg, t }) => ({ h: `#/time/${lg}/${esc(id)}`, html: `${t ? img(t.logo) : ""}<span>${esc(v.name)}</span>`, r: t?.short || "" }) },
    { title: "Jogadores", hits: pick(inLg([...searchPlayers("nfl"), ...searchPlayers("cfb")]), only("players"), 8), row: (p) => { const t = allTeams(p.lg).find((x) => x.id === p.t); return { h: playerHref(p.lg, p.id), html: `${t ? img(t.logo) : ""}<span>${esc(p.n)} <span class="muted small">${esc(p.p || "")}</span></span>`, r: `${t?.short || ""} · ${LG_NAME[p.lg]}` }; } },
    { title: "Estatísticas", hits: pick(statEntries(lgw || "nfl"), only("stats"), 5), row: (b) => ({ h: `#/estatisticas/${b.lg}/${b.k}`, html: `<span>${esc(b.label)}</span>`, r: lgw === "cfb" ? `${b.g} · ${LG_NAME.cfb}` : b.g }) },
    { title: "Bowls", hits: lgw === "nfl" ? NO_HITS : pick(searchBowls(), only("bowls"), 5), row: (g) => ({ h: `#/bowl/${esc(g.id)}`, html: `<span>${esc(g.note.replace(/ Presented by .*/, ""))}</span>`, r: "" }) },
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
  const head = document.querySelector(".masthead").getBoundingClientRect().height;
  window.scrollTo({ top: box.getBoundingClientRect().top + window.scrollY - head - 14 });
  box.classList.add("search-hit");
  setTimeout(() => box.classList.remove("search-hit"), 1600);
}
function openHit(r) {
  results.hidden = true;
  search.value = "";
  search.blur();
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
  if (e.key === "Escape") results.hidden = true;
});
results.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-i]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return; // com Command/Ctrl o link abre em outra aba
  e.preventDefault();
  openHit(hits[+a.dataset.i]);
});
document.addEventListener("click", (e) => { if (!results.contains(e.target) && e.target !== search) results.hidden = true; });
