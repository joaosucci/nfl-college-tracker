// Abre as páginas principais num Chrome de verdade, nos tamanhos de celular, tablet e computador, só com os dados salvos
// em site/data (a ESPN fica bloqueada). Falha com erro de JavaScript, página vazia ou cortada, ou visual quebrado.
// Rodar: npm i --no-save playwright-core@1.56.1 && node tests/site.test.js   (CHROME=caminho usa outro navegador; SIZE=celular testa só um tamanho; SO_DADOS=1 pula os testes de toque)
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright-core");
const SITE = process.env.SITE ? path.resolve(process.env.SITE) : path.join(__dirname, "../site");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
const read = (f) => JSON.parse(fs.readFileSync(path.join(SITE, "data", f)));

const nfl = read("nfl.json"), players = read("players-nfl.json");
const list = Array.isArray(players) ? players : players.players;
const nba = read("nba.json"), nbaPlayer = read("players-nba.json")[0];
const bra = read("bra.json"), braPlayer = read("players-bra.json").find((p) => p.g > 5);
const lib = read("lib.json"), libPlayer = read("players-lib.json").find((p) => p.g > 3), libGames = read("schedule-lib.json").weeks.flatMap((w) => w.games);
const eng = read("eng.json"), engPlayer = read("players-eng.json").find((p) => p.g > 5);
const ucl = read("ucl.json"), uclPlayer = read("players-ucl.json").find((p) => p.g > 3), uclGames = read("schedule-ucl.json").weeks.flatMap((w) => w.games);
const ufcId = read("rankings-ufc.json").ranks.hw.find((x) => x.id).id, ufcPlan = read("schedule-ufc.json").weeks.flatMap((w) => w.games), ufcGames = [ufcPlan[0], ufcPlan.at(-1)].map((g) => g.i); // o mais antigo e um que ainda pode não ter lutas
const PAGES = ["#/jogos", "#/favoritos", "#/report", "#/preferencias", "#/regras", "#/draft", "#/transferencias", "#/transferencias/cfb", "#/tecnicos/nfl", "#/recordes/nfl",
  ...["nfl", "cfb"].flatMap((lg) => [`#/${lg}`, `#/${lg}/resumo`, `#/${lg}/jogos`, `#/${lg}/playoffs`, `#/${lg}/mais`, `#/estatisticas/${lg}`, `#/estatisticas/${lg}/times`, `#/estatisticas/${lg}/power`, `#/mapa/${lg}`]),
  "#/nfl/simulador", "#/nfl/palpites", "#/nfl/fantasy", "#/nfl/torcer/26", "#/estatisticas/nfl/eficiencia", "#/cfb/rankings", "#/cfb/bowls", "#/time/nfl/2", "#/time/cfb/333", "#/time/cfb/2641/retrospectiva", `#/jogador/nfl/${list[0].id}`, `#/jogo/nfl/${nfl.games[0].id}`,
  "#/nba", "#/nba/resumo", "#/nba/jogos", "#/nba/playoffs", "#/draft/nba", "#/draft/nba/ultimo/25", "#/transferencias/nba", "#/nba/mais", "#/estatisticas/nba", "#/estatisticas/nba/times", "#/estatisticas/nba/power", "#/temporadas/nba/2020", "#/comparar/nba/j", "#/comparar/nba/t/13/2", "#/tecnicos/nba", "#/time/nba/13", `#/jogador/nba/${nbaPlayer.id}`, `#/jogo/nba/${nba.games[0].id}`,
  "#/bra", "#/bra/resumo", "#/bra/jogos", "#/bra/mais", "#/estatisticas/bra", "#/estatisticas/bra/times", "#/temporadas/bra/2020", "#/comparar/bra/j", "#/comparar/bra/t/819/2029", "#/tecnicos/bra", "#/transferencias/bra", "#/transferencias/bra/819", "#/time/bra/819", `#/jogador/bra/${braPlayer.id}`, `#/jogo/bra/${bra.games[0].id}`,
  "#/lib", "#/lib/resumo", "#/lib/jogos", "#/lib/playoffs", "#/lib/mais", "#/estatisticas/lib", "#/estatisticas/lib/times", "#/temporadas/lib/2019", "#/comparar/lib/j", "#/comparar/lib/t/819/2029", "#/tecnicos/lib", "#/transferencias/lib", "#/time/lib/819",
  ...lib.others.slice(0, 1).map((t) => `#/time/lib/${t.id}`), `#/jogador/lib/${libPlayer.id}`, `#/jogo/lib/${libGames[0].i}`,
  "#/eng", "#/eng/resumo", "#/eng/jogos", "#/eng/mais", "#/estatisticas/eng", "#/estatisticas/eng/times", "#/temporadas/eng/2020", "#/comparar/eng/j", "#/comparar/eng/t/359/382", "#/tecnicos/eng", "#/transferencias/eng", "#/transferencias/eng/359", "#/time/eng/359", `#/jogador/eng/${engPlayer.id}`, `#/jogo/eng/${eng.games[0].id}`,
  "#/ucl", "#/ucl/resumo", "#/ucl/jogos", "#/ucl/playoffs", "#/ucl/mais", "#/estatisticas/ucl", "#/estatisticas/ucl/times", "#/temporadas/ucl/2019", "#/temporadas/ucl/2025", "#/comparar/ucl/j", "#/comparar/ucl/t/83/86", "#/tecnicos/ucl", "#/transferencias/ucl",
  `#/time/ucl/${ucl.conferences[0].teams[0].id}`, `#/jogador/ucl/${uclPlayer.id}`, `#/jogo/ucl/${uclGames[0].i}`];
PAGES.push("#/ufc", "#/ufc/resumo", "#/ufc/jogos", "#/ufc/campeoes", "#/ufc/numeros", "#/ufc/lutadores", "#/temporadas/ufc/1994", "#/temporadas/ufc/2019", `#/jogador/ufc/${ufcId}`, `#/time/ufc/${ufcId}`, ...ufcGames.map((id) => `#/jogo/ufc/${id}`));
const f1 = read("f1.json"), f1Plan = read("schedule-f1.json").weeks.filter((w) => !w.off), f1Old = read("f1/2014.json").events[0], [f1Id, f1Team] = f1.conferences.map((c) => c.teams[0].id);
PAGES.push("#/f1", "#/f1/construtores", "#/f1/evolucao", "#/f1/resumo", "#/f1/jogos", "#/f1/stats", "#/f1/grid", "#/f1/campeoes", "#/temporadas/f1/2010", "#/temporadas/f1/2021", `#/time/f1/${f1Id}`, `#/time/f1/${f1Team}`, "#/time/f1/4629",
  `#/jogo/f1/${f1Plan[0].k}`, `#/jogo/f1/${f1Plan[0].k}/quali`, `#/jogo/f1/${f1Plan.at(-1).k}`, `#/jogo/f1/2014-${f1Old.id}/race`);
// etapa com pneus e paradas
const f1Tyres = Object.keys(read("f1/tyres-2025.json").sessions).at(-1), f1Raced = read("f1/2025.json").events.find((e) => e.sessions.some((s) => s.i === f1Tyres)), f1TyrePage = `#/jogo/f1/${f1.season > 2025 ? "2025-" : ""}${f1Raced.id}/race`;
PAGES.push(f1TyrePage);
const ten = read("ten.json"), tenPlan = read("schedule-ten.json").weeks.flatMap((w) => w.games), tenDone = tenPlan.filter((g) => g.w), [tenM, tenW] = ten.conferences.map((c) => c.teams[0].id);
PAGES.push("#/ten", "#/ten/resumo", "#/ten/jogos", "#/ten/campeoes", "#/ten/numeros", "#/ten/tenistas", "#/temporadas/ten/2007", "#/temporadas/ten/2025", `#/jogador/ten/${tenM}`, `#/time/ten/${tenW}`, "#/jogador/ten/425",
  ...(tenDone.length ? [`#/jogo/ten/${tenDone[0].i}`, `#/jogo/ten/${tenDone.at(-1).i}~${Object.keys(tenDone.at(-1).y).at(-1)}`] : []), `#/jogo/ten/${tenPlan.at(-1).i}`);
// as outras ligas do Brasil e a Sul-Americana dividem as telas do futebol: as abas, uma temporada antiga, um time, um jogador e um jogo de cada
const BRASIL = ["brb", "cdb", "sul", "pau", "car", "gau", "min"];
for (const lg of BRASIL) {
  const d = read(`${lg}.json`), team = [...d.conferences.flatMap((c) => c.teams), ...(d.others || [])][0], plan = read(`schedule-${lg}.json`).weeks.flatMap((w) => w.games);
  const old = lg === "brb" ? ["2011"] : Object.keys(read(`cup-${lg}.json`).seasons), who = read(`players-${lg}.json`).find((p) => p.g > 3);
  PAGES.push(...["", "/resumo", "/jogos", "/mais", ...(lg === "brb" ? [] : ["/playoffs"])].map((x) => `#/${lg}${x}`), `#/temporadas/${lg}/${old[0]}`, `#/tecnicos/${lg}`, `#/estatisticas/${lg}`,
    `#/time/${lg}/${team.id}`, `#/jogo/${lg}/${plan[0].i}`, `#/jogo/${lg}/${plan.at(-1).i}`, ...(who ? [`#/jogador/${lg}/${who.id}`] : []));
}
for (const lg of ["esp", "ita"]) { // ligas que começam desligadas no filtro
  const team = read(`${lg}.json`).conferences[0].teams[0], plan = read(`schedule-${lg}.json`).weeks.flatMap((w) => w.games), who = read(`players-${lg}.json`).find((p) => p.g > 3);
  PAGES.push(...["", "/resumo", "/jogos", "/mais"].map((x) => `#/${lg}${x}`), `#/temporadas/${lg}/2004`, `#/tecnicos/${lg}`, `#/estatisticas/${lg}`, `#/estatisticas/${lg}/times`, `#/transferencias/${lg}`, `#/transferencias/${lg}/${team.id}`,
    `#/time/${lg}/${team.id}`, `#/jogo/${lg}/${plan[0].i}`, `#/jogo/${lg}/${plan.at(-1).i}`, `#/jogador/${lg}/${who.id}`);
}
const SIZES = { celular: [393, 852], tablet: [800, 1000], computador: [1280, 800] };

const problems = [];
function checkFiles() {
  const css = fs.readFileSync(path.join(SITE, "style.css"), "utf8").replace(/\/\*[^]*?\*\/|"[^"\n]*"/g, "");
  let depth = 0;
  css.split("\n").forEach((line, i) => {
    for (const c of line) depth += c === "{" ? 1 : c === "}" ? -1 : 0;
    if (depth < 0) { problems.push(`style.css:${i + 1}: "}" sobrando`); depth = 0; }
    if (/^@media/.test(line) && depth > (line.includes("}") ? 0 : 1)) { problems.push(`style.css: falta "}" antes da linha ${i + 1}`); depth = 1; }
  });
  if (depth) problems.push('style.css: falta "}" no fim');
  for (const f of fs.readdirSync(path.join(SITE, "data")).filter((x) => x.endsWith(".json"))) {
    try { read(f); } catch (e) { problems.push(`data/${f}: ${e.message}`); }
  }
}

// barra de baixo e ordem dos esportes: trocar, arrastar, guardar ao recarregar e voltar ao padrão
async function checkOrder(ctx, base, name) {
  const page = await ctx.newPage(), fail = (t) => problems.push(`${name} personalizar: ${t}`);
  page.setDefaultTimeout(8000);
  const bar = () => page.$$eval(".bar-pill a", (xs) => xs.map((x) => x.getAttribute("href")).join(" "));
  const balls = () => page.$$eval(".balls [data-sport]", (xs) => xs.map((x) => x.dataset.sport).join(" "));
  const drag = async (from, to) => {
    await page.waitForTimeout(600); // a janela ainda subindo
    const [a, b] = await Promise.all([from, to].map((k) => page.locator(`.ord [data-k="${k}"] .grip`).boundingBox()));
    await page.mouse.move(a.x + 20, a.y + 20);
    await page.mouse.down();
    await page.mouse.move(b.x + 20, b.y + 20, { steps: 6 });
    await page.mouse.up();
  };
  try {
    await page.goto(`${base}/#/preferencias`);
    await page.waitForSelector(".prefs"); // a página só é montada depois dos dados
    if (await page.locator("[data-bar-edit]").isVisible() !== (name === "celular")) fail("a barra de baixo só se edita no celular");
    if (name === "celular") {
      await page.click("[data-bar-edit]");
      await page.click('[data-bar-del="#/favoritos"]');
      await page.click('details[data-of="nfl"] summary');
      await page.click('[data-bar-add="#/nfl/playoffs"]');
      await page.click('[data-bar-add="#/nfl/resumo"]');
      if (await page.locator("[data-bar-add]:not([disabled])").count()) fail("deixou passar de 4 itens");
      await drag("#/nfl/playoffs", "#/jogos");
      const want = "#/nfl/playoffs #/jogos #/report #/nfl/resumo";
      if (await bar() !== want) fail(`barra ficou ${await bar()}`);
      await page.reload();
      await page.waitForSelector(".prefs");
      if (await bar() !== want) fail("a barra não foi guardada");
      const on = () => page.$$eval(".bar-pill [aria-current]", (xs) => xs.map((x) => x.getAttribute("href")).join(" "));
      for (const [to, item] of [["#/nfl/playoffs", "#/nfl/playoffs"], ["#/nfl", "#/nfl/resumo"], ["#/jogos", "#/jogos"], ["#/bra/resumo", ""]]) {
        await page.goto(`${base}/${to}`);
        await page.waitForTimeout(500);
        if (await on() !== item) fail(`em ${to}, a barra marcou "${await on()}"`);
      }
      await page.goto(`${base}/#/preferencias`);
      await page.click("[data-bar-edit]");
      await page.click("[data-bar-search]");
      if (await page.locator(".bottom-bar > [data-search]").isVisible()) fail("a busca não saiu da barra");
      await page.click("[data-bar-reset]");
      if (await bar() !== "#/jogos #/favoritos #/report" || await page.evaluate(() => localStorage.getItem("bar"))) fail("não voltou ao padrão");
    }
    await page.goto(`${base}/#/jogos`);
    await page.click("[data-games-filter]");
    await page.click("[data-sports-edit]");
    await drag("fut", "fa");
    if (await balls() !== "all fut fa basq mma auto ten") fail(`esportes ficaram ${await balls()}`);
    await page.focus('.ord [data-k="ten"] .grip');
    await page.keyboard.press("ArrowUp");
    await page.reload();
    await page.waitForSelector(".balls");
    if (await balls() !== "all fut fa basq mma ten auto") fail(`depois de recarregar, os esportes ficaram ${await balls()}`);
    // resumo: desligar, ligar e arrastar quadros, e guardar ao recarregar
    const titles = () => page.$$eval(".home > .card > .gl-head b", (xs) => xs.map((x) => x.textContent));
    for (const [lg, off, offName, on, onName, a, b] of [["nfl", "news", "Destaques", "results", "Últimos resultados", "leaders", "next"], ["f1", "news", "Destaques", "", "", "table", "next"], ["ufc", "champs", "Campeões", "", "", "event", "next"], ["ten", "bra", "Brasileiros", "", "", "table", "next"], ["lib", "headlines", "", "headlines", "Mais notícias", "leaders", "news"]]) {
      await page.goto(`${base}/#/${lg}/resumo`);
      await page.waitForSelector(".home .nx");
      await page.click("[data-home-edit]");
      await page.click(`[data-home-on="${off}"]`);
      if (on && on !== off) await page.click(`[data-home-on="${on}"]`);
      await drag(a, b);
      const order = await page.$$eval(".ord li", (xs) => xs.map((x) => x.dataset.k));
      if (order.indexOf(a) > order.indexOf(b)) fail(`resumo ${lg}: arrastar não mudou a ordem`);
      await page.reload();
      await page.waitForSelector(".home-edit");
      const now = await titles();
      if (offName && now.includes(offName)) fail(`resumo ${lg}: ${offName} continuou`);
      if (onName && !now.includes(onName)) fail(`resumo ${lg}: ${onName} não apareceu`);
      if (lg === "nfl" && now[0] !== "Líderes") fail(`resumo nfl começa com ${now[0]}`);
      await page.click("[data-home-edit]");
      await page.click("[data-home-reset]");
      if (await page.evaluate(() => localStorage.getItem("resumos"))) fail(`resumo ${lg}: não voltou ao padrão`);
    }
  } catch (e) { fail(e.message.split("\n")[0]); }
  await page.evaluate(() => { localStorage.removeItem("bar"); localStorage.removeItem("sports"); localStorage.removeItem("resumos"); }).catch(() => {});
  await page.close();
}

// O que acontece ao tocar e quando o placar chega: depende só do código, então não roda quando mudam só os dados
async function checkActions(ctx, base, name) {
  // o placar que chega depois aparece no resumo da liga, e a aba escolhida em Líderes continua aberta
  const home = await ctx.newPage();
  for (const lg of ["nfl", "cfb", "nba", "bra", "eng", "cdb", "min"]) {
    await home.goto("about:blank");
    await home.goto(`${base}/#/${lg}/resumo`);
    await home.waitForSelector(".gl.card", { timeout: 15000 }).catch(() => problems.push(`${name} resumo ${lg}: não carregou`));
    const r = await home.evaluate(async (lg) => {
      const g = leagueGames(lg).find((x) => x.state === "pre" && !(state[lg].postGames || []).some((y) => y.id === x.id) && x.teams.every((t) => t.id));
      if (!g) return "";
      const tabs = document.querySelectorAll("[data-lead]");
      tabs[1]?.click();
      // o resumo mostra só 3 jogos ao vivo, os mais antigos primeiro: com a data de 2000 ele aparece mesmo numa noite cheia
      const now = { ...g, state: "in", date: "2000-01-01T00:00Z", teams: g.teams.map((t, i) => ({ ...t, score: String(871 + i) })) };
      state[lg].games = [now, ...(state[lg].games || []).filter((x) => x.id !== g.id)];
      route(true);
      await new Promise((ok) => setTimeout(ok, 300));
      if (!document.getElementById("app").innerText.includes("871")) return "o placar novo não apareceu";
      return tabs[1] && !tabs[1].classList.contains("on") ? "a aba de Líderes voltou para a primeira" : "";
    }, lg);
    if (r) problems.push(`${name} resumo ${lg}: ${r}`);
  }
  // toda liga abre com os próximos jogos; o botão mostra todos ali mesmo, sem passar da tela, e fecha de novo
  for (const lg of ["nfl", "cfb", "nba", "bra", "lib", "eng", "esp", "ita", "ucl", "ufc", "f1", "ten", ...BRASIL]) {
    await home.goto("about:blank");
    await home.goto(`${base}/#/${lg}/resumo`);
    await home.waitForSelector(".nx", { timeout: 15000 }).catch(() => problems.push(`${name} próximos ${lg}: não apareceu`));
    const r = await home.evaluate(async () => {
      const rows = () => document.querySelectorAll(".nx .gr, .nx .tn-tour, .nx .f1-gp").length, tap = async () => { document.querySelector("[data-next-more]").click(); await new Promise((ok) => setTimeout(ok, 400)); };
      const few = rows();
      if (few > 5) return `lista curta com ${few}`;
      if (!document.querySelector("[data-next-more]")) return "";
      const total = +document.querySelector("[data-next-more]").textContent.match(/\d+/)[0];
      await tap();
      if (rows() !== total) return `abriu ${rows()} de ${total}`;
      const card = document.querySelector(".nx").getBoundingClientRect().right;
      if ([...document.querySelectorAll(".nx-day, .nx-day .gr")].some((x) => x.getBoundingClientRect().right > card + 1)) return "a lista aberta passa do quadro";
      await tap();
      return rows() === few ? "" : "não fechou";
    });
    if (r) problems.push(`${name} próximos ${lg}: ${r}`);
  }
  // playoffs da NFL: com o placar que chega, o time fica verde ou vermelho, sobe na tabela e a página não recarrega
  await home.goto("about:blank");
  await home.goto(`${base}/#/nfl/playoffs`);
  await home.waitForSelector("#po-rest", { timeout: 15000 }).catch(() => problems.push(`${name} playoffs ao vivo: não carregou`));
  const race = await home.evaluate(async () => {
    await loadSchedule(["nfl"]);
    const g = leagueGames("nfl").find((x) => x.state === "pre" && /^2-/.test(x.k || "") && x.teams.some((t) => teamMap("nfl")[t.id]?.clincher !== "e"));
    if (!g || nflStarted()) return "";
    const up = g.teams.find((t) => teamMap("nfl")[t.id].clincher !== "e").id;
    const score = (a, b) => {
      state.liveAt = new Date();
      state.nfl.games = [{ ...g, state: "in", teams: g.teams.map((t) => ({ ...t, score: String(t.id === up ? a : b) })) }, ...state.nfl.games.filter((x) => x.id !== g.id)];
      route(true);
      const row = document.querySelector(`.picture a[href="#/time/nfl/${up}"]`).closest("tr");
      return [row.querySelector(".lv-n").className, row.querySelector(".lv-sc").textContent, liveStandings(nflRace())[allTeams("nfl").find((t) => t.id === up).conference].find((x) => x.team.id === up).seed];
    };
    const box = document.getElementById("po-rest"), lose = score(0, 71), win = score(71, 0);
    if (!/win/.test(win[0]) || !/lose/.test(lose[0]) || win[1] !== "71–0") return `cor ou placar: ${lose} / ${win}`;
    if (win[2] > lose[2]) return `ganhando ficou em ${win[2]}º, perdendo em ${lose[2]}º`;
    return box === document.getElementById("po-rest") ? "" : "a página foi refeita";
  });
  if (race) problems.push(`${name} playoffs ao vivo: ${race}`);
  await checkOrder(ctx, base, name);
  // tocar de novo na bolinha escolhida abre as ligas do esporte, dentro da tela, e cada uma leva à página dela
  const balls = await ctx.newPage();
  await balls.goto(`${base}/#/jogos`);
  await balls.waitForSelector(".balls", { timeout: 15000 });
  for (const sport of await balls.$$eval("[data-sport]", (xs) => xs.map((x) => x.dataset.sport))) {
    const tap = () => balls.click(`[data-sport="${sport}"]`), fail = (t) => problems.push(`${name} bolinha ${sport}: ${t}`);
    if (sport !== "all") { await tap(); if (await balls.$("#lg-pop")) fail("abriu as ligas no primeiro toque"); }
    await tap();
    const r = await balls.evaluate((id) => {
      const p = document.getElementById("lg-pop"), b = p?.getBoundingClientRect();
      return p && { missing: sportLeagues(id).filter((lg) => !p.querySelector(`a[href="#/${lg}/resumo"]`)), out: b.left < 0 || b.right > innerWidth || b.bottom > innerHeight };
    }, sport);
    if (!r) { fail("as ligas não abriram"); continue; }
    if (r.missing.length) fail(`falta ${r.missing}`);
    if (r.out) fail("a janelinha sai da tela");
    await tap();
    if (await balls.$("#lg-pop")) fail("não fechou no toque seguinte");
  }
  await balls.click('[data-sport][aria-pressed="true"]');
  await balls.click("#lg-pop a");
  await balls.waitForFunction(() => /^#\/\w+\/resumo$/.test(location.hash) && !document.getElementById("lg-pop"), null, { timeout: 5000 }).catch(() => problems.push(`${name} bolinhas: a liga não abriu`));
}

// odds: a conta de um formato para o outro, a escolha por esporte e a luta achada pelo nome, com os lados trocados
async function checkOdds(ctx, base, name) {
  const page = await ctx.newPage();
  await page.goto(`${base}/#/preferencias`);
  await page.waitForSelector(".pref-odds", { timeout: 15000 });
  await page.click(".pref-odds summary");
  await page.click('[data-pref="odd-fa"][data-v="us"]');
  const r = await page.evaluate(() => {
    const file = { duels: { ufc: [{ d: "2027-01-16T22:00:00Z", n: ["Yair Rodríguez", "Steve Garcia Jr."], o: { betano_uk: [110, -130] }, m: { bet365: { h: [1.5, -120, 105] } } }] } };
    return [fmtOdd(-118, "nfl"), fmtOdd(-118, "nba"), fmtOdd(150, "cfb"), fmtOdd(150, "eng"), duelOdds(file, "ufc", "Steve Garcia", "Yair Rodriguez", "2027-01-17T01:00Z").o.betano_uk?.join(), Object.keys(duelOdds(file, "ufc", "Steve Garcia", "Yair Rodriguez", "2027-03-17T01:00Z").o).length, duelOdds(file, "ufc", "Steve Garcia", "Yair Rodriguez", "2027-01-17T01:00Z").m.bet365?.h.join()].join(" ");
  });
  if (r !== "−118 1,85 +150 2,50 -130,110 0 -1.5,105,-120") problems.push(`${name} odds: ${r}`);
  // o quadro: troca o tipo de aposta e esconde uma casa
  await page.click(".pref [data-casas]");
  await page.click('[data-casa="kto"]');
  await page.click("#sheet [data-sheet-close]");
  await page.evaluate(() => { app.innerHTML = oddsTable("eng", { u: 1, v: 1, o: { bet365: [100, 200, 250], kto: [110, 190, 250] }, m: { bet365: { t: [2.5, -110, -110] }, kto: { t: [2.5, 100, -130] } } }, [["AAA", 0], ["Empate", 2], ["BBB", 1]]); });
  await page.click('[data-odd-kind="t"]');
  const box = await page.evaluate(() => `${document.querySelector(".bets-box .on").textContent}|${[...document.querySelectorAll(".bets tbody tr")].map((x) => x.textContent).join("/")}`);
  if (box !== "Total de gols|Bet3652,51,912,51,91") problems.push(`${name} quadro de odds: ${box}`);
  await page.close();
}

// destaques: a posição entre parênteses é a da aba Estatísticas, e o quadro do jogo troca entre o jogo e a temporada
async function checkStars(ctx, base, name) {
  const page = await ctx.newPage(), fail = (t) => problems.push(`${name} destaques: ${t}`);
  await page.goto(`${base}/#/estatisticas/nfl`);
  await page.waitForSelector("#boards .board", { timeout: 15000 });
  const r = await page.evaluate(() => {
    const p = [...state.players.nfl].sort((a, b) => (b.pyd || 0) - (a.pyd || 0)), t = (id) => ({ ...teamMap("nfl")[id], shortDisplayName: teamMap("nfl")[id].short });
    const stat = (id, v) => ({ team: { id }, statistics: [{ name: "passing", keys: ["completions/passingAttempts", "passingYards"], athletes: [{ athlete: { id: v.id, displayName: v.n }, stats: ["20/30", "250"] }] }] });
    app.innerHTML = starsHTML({ boxscore: { players: [stat(p[0].t, p[0]), stat(p[1].t, p[1])] } }, "nfl", [t(p[0].t), t(p[1].t)], false);
    return `${leagueRank("nfl", p[0], "pyd")} ${leagueRank("nfl", p[4], "pyd")} ${app.querySelectorAll('[data-stars-view="jogo"] .top-row').length} ${app.querySelector(".star-game")?.textContent}`;
  });
  if (r !== "1 5 2 20/30, 250 jds") fail(r);
  await page.click('[data-stars="temporada"]');
  if (!(await page.locator('[data-stars-view="temporada"] .rk').first().isVisible()) || await page.locator(".star-game").first().isVisible()) fail("não trocou para a temporada");
  await page.close();
}

// números avançados da NFL: a ordem da tabela, o treino só antes do jogo e a média dos últimos três jogos
async function checkAdvanced(ctx, base, name) {
  const page = await ctx.newPage(), fail = (t) => problems.push(`${name} números avançados: ${t}`);
  await page.goto(`${base}/#/estatisticas/nfl/eficiencia`);
  await page.waitForSelector(".eff tbody tr", { timeout: 15000 });
  if (await page.locator(".eff-chart [data-eff]").count() !== 32) fail("faltam times no gráfico");
  await page.click('.eff th[data-k="def"]');
  await page.click('#eff-kind [data-k="run"]');
  if (await page.locator(".eff tbody tr").first().locator(".sorted .rk").textContent() !== "1º") fail("a tabela não ficou na ordem da defesa");
  const r = await page.evaluate(() => {
    const u = { week: 17, players: { 1: { p: ["L", "Knee", ""], w: { 1: [10], 13: [60, 20, 5], 15: [70, 10, 5], 16: [80] } } } }, game = { k: "2-17", state: "pre", teams: [{ id: "9" }] };
    leagueGames = () => [game];
    const before = practiceText(u, "1", 9), other = practiceText(u, "1", 8);
    game.state = "post";
    return [before, other, practiceText(u, "1", 9), usageShort(u, "1", "WR"), practiceKeys(19).join(), signed(-0.001, 2)].join("|");
  });
  if (r !== "treino limitado (joelho)|||Últ. 3: snaps 70% · alvos 10%|3-1|0,00") fail(r);
  await page.close();
}

// ficha do lutador do UFC: abre, deixa tirar uma informação e guarda a escolha
async function checkFicha(ctx, base) {
  const page = await ctx.newPage(), fail = (t) => problems.push(`ficha do UFC: ${t}`);
  await page.goto(`${base}/#/jogador/ufc/${ufcId}`);
  await page.click("[data-ficha-open]", { timeout: 15000 });
  const rows = () => page.$$eval(".mma-ficha dt", (xs) => xs.length), all = await rows();
  if (!all) fail("vazia");
  if (!(await page.getAttribute(".sheet-foot a", "href"))?.startsWith("https://www.tapology.com/")) fail("sem o link do Tapology");
  await page.click("[data-ficha-pick]");
  await page.click("[data-ficha]");
  await page.click("[data-ficha-open].primary");
  if ((await rows()) !== all - 1) fail("a informação tirada continua no quadro");
  if (!(await page.evaluate(() => JSON.parse(localStorage.getItem("ufcFicha")).length))) fail("a escolha não ficou guardada");
  await page.close();
}

// na página do evento do UFC, nome e foto abrem o lutador e o resto da linha abre os números da luta
async function checkFighterLinks(ctx, base) {
  const page = await ctx.newPage(), fail = (t) => problems.push(`links do UFC: ${t}`);
  for (const sel of [".mf-who .mma-who", ".mma-face"]) {
    await page.goto(`${base}/#/jogo/ufc/${ufcGames[0]}`);
    const link = page.locator(`.mf:not([open]) ${sel}`).first(), href = await link.getAttribute("href", { timeout: 15000 });
    await link.click();
    await page.waitForFunction((h) => location.hash === h && document.querySelector(".mma-head h1"), href, { timeout: 15000 }).catch(() => fail(`${sel} não abriu o lutador`));
  }
  await page.goto(`${base}/#/jogo/ufc/${ufcGames[0]}`);
  const row = await page.waitForSelector(".mf:not([open]):not(.empty)", { timeout: 15000 });
  await (await row.$(".mf-mid")).click();
  if (!(await row.evaluate((el) => el.open))) fail("a linha não abriu os números da luta");
  await page.close();
}

// topo do celular: a busca abre, a foto da conta aparece e puxar a página para baixo atualiza
async function checkTop(ctx, base) {
  const page = await ctx.newPage(), fail = (t) => problems.push(`celular topo: ${t}`), pic = "https://lh3.googleusercontent.com/a/teste";
  await page.route(pic, (r) => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' }));
  await page.addInitScript((pic) => {
    Object.defineProperty(navigator, "standalone", { value: true }); // como no app instalado
    localStorage.setItem("conta", JSON.stringify({ token: "x", user: { id: "1", name: "Ana", email: "a@x.com", pic } }));
  }, pic);
  await page.goto(`${base}/#/jogos`);
  await page.waitForSelector(".balls", { timeout: 15000 });
  await page.waitForSelector(".avatar img", { timeout: 5000 }).catch(() => fail("a foto não apareceu"));
  await page.click(".top-search");
  if (!(await page.evaluate(() => document.activeElement.id === "search"))) fail("a busca não abriu");
  await page.click("[data-search-close]");
  await page.waitForFunction(() => !document.getElementById("refresh").disabled);
  const cdp = await ctx.newCDPSession(page);
  const drag = async (dx, dy) => {
    const at = (i) => [{ x: 200 + (dx * i) / 8, y: 300 + (dy * i) / 8 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(i) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(400);
  };
  await page.evaluate(() => { window.taps = 0; document.getElementById("refresh").addEventListener("click", (e) => { window.taps++; e.stopImmediatePropagation(); }, true); });
  const state = () => page.evaluate(() => [window.taps, document.getElementById("pull").offsetHeight]);
  await drag(0, 200);
  if (String(await state()) !== "0,0") fail(`puxar pouco: ${await state()}`);
  await drag(150, 60);
  if (String(await state()) !== "0,0") fail(`arrastar de lado: ${await state()}`);
  await drag(0, 260);
  if (String(await state()) !== "1,52") fail(`puxar bastante: ${await state()}`);
  await page.close();
}

// a linha da chance de vitória nunca volta no tempo, mesmo com jogada fora de ordem, e mostra o valor onde está o mouse ou o dedo
async function checkWinProb(ctx, base, name) {
  const page = await ctx.newPage(), fail = (t) => problems.push(`${name} chance de vitória: ${t}`);
  page.on("pageerror", (e) => fail(e.message));
  await page.goto(`${base}/#/regras`);
  await page.waitForFunction(() => typeof winProbSVG === "function" && document.getElementById("app").innerText.length > 50);
  const r = await page.evaluate(() => {
    // timeout do 2º quarto marcado como 1º, e uma jogada do fim no meio da lista
    const rows = [[1, "15:00", 0.5], [1, "5:00", 0.6], [1, "0:00", 0.6], [1, "10:32", 0.9], [2, "10:00", 0.7], [2, "0:16", 0.2], [2, "2:00", 0.7], [2, "0:58", 0.8]];
    const plays = rows.map(([q, c], i) => ({ id: String(i), period: { number: q }, clock: { displayValue: c } }));
    const d = { drives: { previous: [{ plays }] }, winprobability: [...rows.map((x, i) => ({ playId: String(i), homeWinPercentage: x[2] })), { playId: "x", homeWinPercentage: 0.4 }] };
    const app = document.getElementById("app");
    app.innerHTML = `<div class="game-page">${winProbSVG(d, { team: { abbreviation: "CASA" } }, { team: { abbreviation: "FORA" } }, "nfl")}</div>`;
    const b = app.querySelector("svg.wp").getBoundingClientRect(), tip = app.querySelector(".wp-scrub");
    const at = (type, t) => { app.querySelector("svg.wp").dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "touch", clientX: b.left + (t / 3600) * b.width, clientY: b.top + 20 })); return tip.hidden ? "" : tip.innerText.trim(); };
    return [winProbPoints(d).map((x) => x.id).join(""), at("pointerdown", 300), at("pointermove", 3000), at("pointerup", 3000)].join("|");
  });
  if (r !== "012467x|CASA 55% 1º Q 10:00|FORA 60% 2º Q 0:58|") fail(r);
  await page.close();
}

async function checkTyres(ctx, base, name) {
  const page = await ctx.newPage(), fail = (t) => problems.push(`${name} pneus: ${t}`);
  page.setDefaultTimeout(8000);
  try {
    await page.goto(`${base}/${f1TyrePage}`);
    await page.click(".f1-tyres summary");
    const r = await page.evaluate(() => {
      const row = document.querySelector(".f1-tyres details"), bar = row.querySelector(".f1-run");
      return { open: row.open, steps: row.querySelectorAll(".f1-steps div:not(.stop)").length, runs: bar.children.length, wide: bar.scrollWidth - bar.clientWidth, credit: !!document.querySelector('.f1-src a[href*="openf1.org"]') };
    });
    if (!r.open || r.steps !== r.runs) fail("a linha não abriu com um trecho por pneu");
    if (r.wide > 1) fail("a faixa passa da largura");
    if (!r.credit) fail("falta o crédito do OpenF1, que a licença pede");
  } catch (e) { fail(e.message.split("\n")[0]); }
  await page.close();
}

async function checkSize(browser, base, name, [width, height]) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: name === "celular", hasTouch: name === "celular", serviceWorkers: "block", colorScheme: name === "tablet" ? "dark" : "light" });
  await ctx.route((u) => u.origin !== base, (r) => r.abort());
  const queue = [...PAGES];
  await Promise.all([1, 2, 3].map(async () => {
    const page = await ctx.newPage();
    let at = "";
    page.on("pageerror", (e) => problems.push(`${name} ${at}: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && /Error:/.test(m.text()) && !/Failed to fetch|ESPN/.test(m.text())) problems.push(`${name} ${at}: ${m.text().slice(0, 200)}`); });
    while ((at = queue.shift())) {
      await page.goto("about:blank");
      await page.goto(`${base}/${at}`);
      await page.waitForFunction(() => { const t = document.getElementById("app").innerText.trim(); return t && !/(Carregando|Calculando)…$/.test(t); }, null, { timeout: 15000 }).catch(() => problems.push(`${name} ${at}: a página não carregou`));
      await page.waitForTimeout(250);
      const r = await page.evaluate(() => {
        const shown = (q) => { const e = document.querySelector(q); return !!e && getComputedStyle(e).display !== "none"; };
        const text = document.getElementById("app").innerText;
        return { title: document.title, text: text.slice(0, 60), size: text.length, wide: document.documentElement.scrollWidth - screen.width, /* o celular alarga a janela junto com a página */ bad: text.match(/.{0,20}(undefined|NaN|\[object).{0,20}/)?.[0], broken: /Algo deu errado/.test(text), bar: shown(".bottom-bar"), tabs: shown(".masthead .tabs"), league: document.body.classList.contains("in-league") };
      });
      const fail = (t) => problems.push(`${name} ${at}: ${t}`);
      if (r.broken || r.size < 20) fail(`página vazia ou com erro ("${r.text}")`);
      if (r.bad) fail(`texto estranho: ${r.bad}`);
      if (r.title === "Sport Stats" && !/^#\/(jogo|jogador)\//.test(at) && !/não encontrado/.test(r.text)) fail("sem título próprio na aba do navegador"); // jogo e jogador dependem da ESPN
      if (r.wide > 1) fail(`passa ${r.wide}px da largura da tela`);
      if (r.bar !== (name === "celular")) fail("barra de baixo no tamanho errado");
      if (name !== "celular" && !r.tabs) fail("menu do topo sumiu");
    }
  }));
  // site aberto direto em Favoritos, com um time de liga que não vem na abertura
  const page = await ctx.newPage();
  await page.addInitScript((id) => localStorage.setItem("favs", JSON.stringify(["nba:13", "nfl:2", "bra:819", "lib:8", "eng:359", "ucl:86", ...id])), [`ufc:${ufcId}`, `f1:${f1Id}`, `f1:${f1Team}`, `ten:${tenM}`]);
  await page.goto(`${base}/#/favoritos`);
  await page.waitForFunction(() => document.querySelectorAll(".fav-card").length === 10, null, { timeout: 15000 }).catch(() => problems.push(`${name} favoritos: falta time`));
  const empty = await page.evaluate(() => [...document.querySelectorAll(".fav-card")].filter((c) => c.querySelector("dt + dd ~ dd")?.innerText.trim() === "—").length);
  if (empty) problems.push(`${name} favoritos: time sem o último jogo`);
  if (!process.env.SO_DADOS) { await checkActions(ctx, base, name); await checkWinProb(ctx, base, name); await checkTyres(ctx, base, name); }
  if (!process.env.SO_DADOS && name === "celular") { await checkTop(ctx, base); await checkOdds(ctx, base, name); await checkStars(ctx, base, name); await checkAdvanced(ctx, base, name); await checkFicha(ctx, base); await checkFighterLinks(ctx, base); }
  await ctx.close();
}

(async () => {
  checkFiles();
  const server = http.createServer((req, res) => {
    const file = path.join(SITE, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/\/$/, "/index.html"));
    if (!file.startsWith(SITE) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "text/plain" }).end(fs.readFileSync(file));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  // um navegador por tamanho: com todas as páginas no mesmo, ele cai
  for (const [name, size] of Object.entries(SIZES).filter(([k]) => !process.env.SIZE || k === process.env.SIZE)) {
    const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" });
    await checkSize(browser, base, name, size);
    await browser.close();
  }
  server.close();
  if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
  console.log(`${PAGES.length} páginas em ${process.env.SIZE || `${Object.keys(SIZES).length} tamanhos`}, sem problema.`);
})();
