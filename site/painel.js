/* Tela do painel de simulação. A simulação vive só nesta aba do navegador:
   o site aberto no quadro ao lado pergunta à ESPN como sempre, e o simHook responde pelo jogo simulado. */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const API = "https://site.api.espn.com/apis/site/v2/sports/football";
const SLUG = { nfl: "nfl", cfb: "college-football" };
const TZ = "America/Sao_Paulo";
const P = { games: [], sim: null, undo: [], kind: "pass", form: {}, auto: null, every: 10, push: null, msgs: [], size: "phone", page: "game" };
const getJSON = async (u) => { const r = await fetch(u, { cache: "no-store" }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };

// ------------------------------------------------------------------ O site no quadro
const cache = new Map();
function cached(url, ms, get) {
  const c = cache.get(url);
  if (c && Date.now() - c.at < ms) return c.p;
  const p = get().then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); });
  cache.set(url, { at: Date.now(), p });
  p.catch(() => cache.delete(url));
  return p;
}
window.simHook = (w) => {
  const real = w.fetch.bind(w);
  const json = (o) => new w.Response(typeof o === "string" ? o : JSON.stringify(o), { status: 200, headers: { "Content-Type": "application/json" } });
  w.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.url || String(input);
    if (!/^https:\/\/[a-z.]+\.espn\.com\//.test(url)) return real(input, init);
    const g = P.sim, lg = /\/college-football\//.test(url) ? "cfb" : "nfl";
    const mine = g && g.lg === lg;
    if (mine && url.includes(`/summary?event=${g.id}`)) return json(g.summary());
    if (g && url.includes("/sim/air/")) return json(g.air(url.split("/sim/air/")[1].split("?")[0]));
    const play = mine && url.match(/\/events\/(\d+)\/competitions\/\d+\/plays\/(\d+)/);
    if (play && play[1] === g.id) { const x = g.participants(play[2]); if (x) return json(x); }
    // o site pede tudo de novo a cada jogada; o que não muda na simulação sai da memória
    if (/\/(scoreboard|standings|rankings)/.test(url)) {
      const text = await cached(url, /scoreboard/.test(url) ? 30e3 : 300e3, () => real(input, init));
      if (!mine || !/\/scoreboard/.test(url)) return json(text);
      const d = JSON.parse(text), i = (d.events || []).findIndex((e) => String(e.id) === g.id);
      if (i >= 0) d.events[i] = g.scoreboard();
      else if (!/seasontype=/.test(url)) (d.events = d.events || []).push(g.scoreboard()); // jogo de outra semana: entra na lista de agora
      return json(d);
    }
    return real(input, init);
  };
};
let painting = false, again = false;
async function refreshSite() {
  if (painting) { again = true; return; }
  painting = true;
  try {
    const w = $("site").contentWindow;
    if (typeof w.refreshLive === "function") {
      const [, a, b, c] = w.location.hash.split("/");
      if (P.sim && ((a === "jogo" && c === P.sim.id) || (a === "bowl" && b === P.sim.id))) await w.renderGame(P.sim.lg, P.sim.id);
      await w.refreshLive();
      w.showUpdated();
      w.route(true);
      w.updateLiveStats();
      showField(w);
    }
  } catch (e) { console.error(e); }
  painting = false;
  if (again) { again = false; refreshSite(); }
}
// quando o campo aparece, desce o site até ele uma vez; depois a rolagem é de quem está usando
let fieldFor = null;
function showField(w) {
  const h = w.document.getElementById("pf-host");
  if (!h || !h.offsetHeight) { if (P.sim?.m.st === "pre") fieldFor = null; return; }
  if (fieldFor === P.sim?.id) return;
  fieldFor = P.sim?.id;
  const bar = w.document.getElementById("bottom-bar")?.offsetHeight || 0;
  const over = h.getBoundingClientRect().bottom - (w.innerHeight - bar - 12);
  if (over > 0) w.scrollBy({ top: over, behavior: "smooth" });
}
function openPage() {
  const hash = P.page === "games" || !P.sim ? "#/jogos" : `#/jogo/${P.sim.lg}/${P.sim.id}`;
  const f = $("site");
  if (!f.getAttribute("src")) { f.src = `./index.html${hash}`; return; }
  const w = f.contentWindow;
  if (w.location.hash === hash) { w.route?.(); refreshSite(); } else { w.location.hash = hash; refreshSite(); }
}
function fit() {
  const s = $("stage"), f = $("shell"), phone = P.size === "phone";
  const W = phone ? 390 + 18 : 1240, box = s.getBoundingClientRect();
  const k = phone ? Math.min(1, (box.height - 16) / (844 + 18), (box.width - 24) / W) : (box.width - 24) / W;
  f.className = `p-frame ${P.size}`;
  f.style.width = `${W}px`;
  f.style.height = `${phone ? 844 + 18 : (box.height - 14) / k}px`;
  f.style.transform = `scale(${k}) translateX(-50%)`;
}

// ------------------------------------------------------------------ Jogos para escolher
async function loadGames() {
  const nfl = getJSON(`${API}/nfl/scoreboard`).then(async (d) => {
    const ev = d.events || [];
    // semana já encerrada: traz também a seguinte
    if (ev.some((e) => e.status.type.state === "pre")) return ev;
    const wk = d.week?.number || 1, post = d.season?.type === 3;
    const q = !post && wk >= 18 ? "seasontype=3&week=1" : `seasontype=${d.season?.type || 2}&week=${wk + 1}`;
    const n = await getJSON(`${API}/nfl/scoreboard?${q}`).catch(() => ({}));
    return [...ev, ...(n.events || [])];
  });
  const cfb = Promise.all([getJSON(`${API}/college-football/scoreboard?groups=80&limit=300`), getJSON(`${API}/college-football/scoreboard?seasontype=3&groups=80&limit=300`).catch(() => ({}))])
    .then((l) => [...new Map(l.flatMap((d) => d.events || []).map((e) => [e.id, e])).values()]);
  const [a, b] = await Promise.allSettled([nfl, cfb]);
  const add = (lg, r) => (r.status === "fulfilled" ? r.value : []).filter((e) => e.competitions[0].competitors.every((c) => +c.team.id > 0 && c.team.abbreviation !== "TBD")).map((e) => ({ lg, e }));
  P.games = [...add("nfl", a), ...add("cfb", b)].sort((x, y) => new Date(x.e.date) - new Date(y.e.date));
  if (!P.games.length) throw new Error("sem jogos");
  const label = ({ e }) => {
    const [h, w] = ["home", "away"].map((s) => e.competitions[0].competitors.find((c) => c.homeAway === s));
    const nm = (c) => c.team.shortDisplayName || c.team.displayName;
    const d = new Date(e.date).toLocaleString("pt-BR", { timeZone: TZ, weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    return `${nm(w)} x ${nm(h)} · ${e.status.type.state === "post" ? `${w.score}–${h.score}` : d}`;
  };
  const group = (title, lg, post) => {
    const l = P.games.filter((g) => g.lg === lg && (g.e.status.type.state === "post") === post);
    if (post) l.reverse();
    return l.length ? `<optgroup label="${title}">${l.map((g) => `<option value="${g.lg}|${g.e.id}">${esc(label(g))}</option>`).join("")}</optgroup>` : "";
  };
  $("game").innerHTML = `<option value="">Escolha um jogo</option>${group("NFL", "nfl", false)}${group("College", "cfb", false)}${group("NFL, encerrados", "nfl", true)}${group("College, encerrados", "cfb", true)}`;
}
const seasonStats = {};
async function statsOf(lg) {
  if (!seasonStats[lg]) seasonStats[lg] = getJSON(`data/players-${lg}.json`).then((l) => Object.fromEntries(l.map((p) => [p.id, p]))).catch(() => ({}));
  return seasonStats[lg];
}
let picking = 0;
async function pick(key, saved) {
  const [lg, id] = key.split("|"), g = P.games.find((x) => x.lg === lg && x.e.id === id);
  if (!g) return;
  const n = ++picking;
  stopAuto();
  $("ctl").innerHTML = '<p class="muted">Carregando times…</p>';
  try {
    const team = (s) => g.e.competitions[0].competitors.find((c) => c.homeAway === s).team.id;
    const [base, st, h, a] = await Promise.all([getJSON(`${API}/${SLUG[lg]}/summary?event=${id}`), statsOf(lg), ...["home", "away"].map((s) => getJSON(`${API}/${SLUG[lg]}/teams/${team(s)}/roster`))]);
    if (n !== picking) return;
    P.sim = new SimGame({ lg, base, event: g.e, rosters: { home: simReadRoster(h, st), away: simReadRoster(a, st) } });
    P.undo = []; P.form = {}; P.msgs = [];
    if (saved?.st) P.sim.m = saved;
    else if (P.sim.real.length) P.sim.reset(true);
    localStorage.setItem("simGame", key);
    save();
    draw();
    openPage();
  } catch (e) {
    console.error(e);
    if (n === picking) $("ctl").innerHTML = '<p class="p-err">Não consegui carregar este jogo. Escolha de novo para tentar outra vez.</p>';
  }
}
const save = () => { try { sessionStorage.setItem("simState", JSON.stringify({ id: P.sim.id, m: P.sim.m })); } catch (e) { /* sem espaço: só não sobrevive a recarregar */ } };

// ------------------------------------------------------------------ Mudanças no jogo
function change(fn) {
  const g = P.sim;
  if (!g) return;
  const before = JSON.stringify(g.m), prev = g.scoreboard();
  fn(g);
  if (JSON.stringify(g.m) === before) return;
  P.undo.push(before);
  if (P.undo.length > 80) P.undo.shift();
  save();
  draw();
  refreshSite();
  notify(prev, g.scoreboard());
}
function undo() {
  if (!P.undo.length) return;
  stopAuto();
  P.sim.m = JSON.parse(P.undo.pop());
  save(); draw(); openPage();
}
function restart(real) {
  stopAuto();
  P.undo.push(JSON.stringify(P.sim.m));
  P.sim.reset(real);
  save(); draw(); openPage();
}
function stopAuto() { clearInterval(P.auto); P.auto = null; }
function toggleAuto() {
  if (P.auto) { stopAuto(); draw(); return; }
  const step = () => { if (P.sim.m.st === "post") { stopAuto(); draw(); return; } change((g) => g.auto()); };
  P.auto = setInterval(step, P.every * 1000);
  step();
  draw();
}

// ------------------------------------------------------------------ Avisos no celular
const pushCode = () => localStorage.getItem("simCode") || "";
const pushOn = () => localStorage.getItem("simPush") === "1";
async function notify(prev, event, force) {
  const st = (e) => e.status.type.state, sc = (e) => e.competitions[0].competitors.map((c) => c.score).join();
  if (!P.push || !pushCode() || (!force && !pushOn()) || (st(prev) === st(event) && sc(prev) === sc(event))) return;
  const log = (t, bad) => { P.msgs.unshift({ t, bad, at: new Date().toLocaleTimeString("pt-BR") }); P.msgs.length = Math.min(P.msgs.length, 6); drawMsgs(); };
  try {
    const r = await fetch(`${P.push.replace(/\/$/, "")}/simular`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: pushCode(), lg: P.sim.lg, prev, event }) });
    if (!r.ok) { log(r.status === 403 ? "Código não reconhecido" : r.status === 429 ? "Muitos avisos seguidos: espere 10 minutos" : `O serviço de avisos respondeu ${r.status}`, true); return; }
    const d = await r.json();
    if (!d.notices?.length) log("Nenhum aviso para esta mudança");
    (d.notices || []).forEach((n) => { const ok = n.status >= 200 && n.status < 300; log(`${ok ? "" : `Não entregue (${n.status}): `}${n.title}${n.body ? ` · ${n.body}` : ""}`, !ok); });
  } catch (e) { log("Sem resposta do serviço de avisos", true); }
}
function drawMsgs() { const l = $("msgs"); if (l) l.innerHTML = P.msgs.map((m) => `<li class="${m.bad ? "p-err" : ""}"><span class="muted">${esc(m.at)}</span> ${esc(m.t)}</li>`).join(""); }

// ------------------------------------------------------------------ Controles
const KINDS = [["pass", "Passe"], ["rush", "Corrida"], ["inc", "Passe incompleto"], ["sack", "Sack"], ["int", "Interceptação"], ["fumble", "Fumble"], ["fg", "Field goal"], ["punt", "Punt"], ["kickoff", "Kickoff"], ["pen", "Falta"]];
const LANES = [["left", "Esquerda"], ["middle", "Meio"], ["right", "Direita"]];
const DEPTH = [["short", "Curto"], ["deep", "Longo"]];
const CONV = [["xp", "Extra point bom"], ["xpmiss", "Extra point errado"], ["2pt", "2 pontos bons"], ["2ptfail", "2 pontos errados"]];
const opts = (l, v, blank) => `${blank ? `<option value="">${blank}</option>` : ""}${l.map(([k, n]) => `<option value="${esc(k)}" ${String(v) === String(k) ? "selected" : ""}>${esc(n)}</option>`).join("")}`;
function field(name, label, list, blank) { return `<label>${label}<select data-f="${name}">${opts(list, P.form[name], blank)}</select></label>`; }
function men(name, label, side, role) { return field(name, label, P.sim.list(side, role).slice(0, 30).map((a) => [a.id, `${a.jersey ? `#${a.jersey} ` : ""}${a.name} · ${a.pos}`]), "Qualquer um"); }
function num(name, label, min, max, def, tdBtn) {
  return `<label>${label}<span class="p-yd"><input type="number" data-f="${name}" min="${min}" max="${max}" value="${P.form[name] ?? def}">${tdBtn ? `<button type="button" class="btn small" data-act="toTD" data-n="${tdBtn}">TD</button>` : ""}</span></label>`;
}
function formHTML() {
  const g = P.sim, m = g.m, k = P.kind;
  const s = m.kick && k !== "kickoff" ? (m.kick === "home" ? "away" : "home") : m.pos, D = s === "home" ? "away" : "home";
  const goal = m.kick ? (g.lg === "nfl" ? 65 : 75) : g.toGoal();
  const lane = field("lane", "Lado", LANES, "Qualquer um"), conv = field("conv", "Se for touchdown", CONV);
  const F = {
    pass: () => men("qb", "Quarterback", s, "qb") + men("rec", "Recebedor", s, "rec") + num("yards", "Jardas", -20, goal, Math.min(8, goal), goal) + lane + field("depth", "Passe", DEPTH, "Qualquer um") + men("tk", "Tackle de", D, "def") + conv,
    rush: () => men("rb", "Corredor", s, "rb") + num("yards", "Jardas", -20, goal, Math.min(4, goal), goal) + lane + men("tk", "Tackle de", D, "def") + conv,
    inc: () => men("qb", "Quarterback", s, "qb") + men("rec", "Alvo", s, "rec") + lane + field("depth", "Passe", DEPTH, "Qualquer um") + men("tk", "Defendido por", D, "db"),
    sack: () => men("qb", "Quarterback", s, "qb") + men("tk", "Sack de", D, "rush") + num("yards", "Jardas perdidas", 1, 30, 7),
    int: () => men("qb", "Quarterback", s, "qb") + men("rec", "Alvo", s, "rec") + men("db", "Interceptado por", D, "db") + num("ret", "Jardas de retorno", 0, 100, 5) + field("td", "Pick-six", [["", "Não"], ["1", "Sim"]]) + lane + field("depth", "Passe", DEPTH, "Qualquer um"),
    fumble: () => men("rb", "Corredor", s, "rb") + num("yards", "Jardas antes", -10, 90, 3) + men("tk", "Forçado por", D, "def") + men("db", "Recuperado por", D, "def") + lane,
    fg: () => men("k", "Kicker", s, "k") + field("result", "Resultado", [["good", "Entrou"], ["left", "Errou à esquerda"], ["right", "Errou à direita"], ["short", "Curto"]]),
    punt: () => men("p", "Punter", s, "p") + num("yards", "Jardas do punt", 10, 75, 45) + field("result", "Resultado", [["fc", "Fair catch"], ["ret", "Retorno"], ["tb", "Touchback"], ["td", "Retorno para touchdown"]]) + men("ret", "Retornador", D, "ret") + num("back", "Jardas de retorno", 0, 90, 8),
    kickoff: () => { const K = m.kick || m.pos, R = K === "home" ? "away" : "home"; return men("k", "Kicker", K, "k") + field("result", "Resultado", [["tb", "Touchback"], ["ret", "Retorno"], ["td", "Retorno para touchdown"]]) + men("ret", "Retornador", R, "ret") + num("yards", "Jardas de retorno", 0, 94, 24); },
    pen: () => field("foul", "Falta", Object.entries(SIM_FOULS).map(([n, [w, y]]) => [n, `${n} (${w === "off" ? "ataque" : "defesa"}, ${y})`])),
  };
  return F[k]();
}
function readForm() {
  const o = {};
  document.querySelectorAll("#form [data-f]").forEach((e) => { if (e.value !== "") o[e.dataset.f] = e.type === "number" ? Number(e.value) : e.value; });
  if (o.td) o.td = true;
  return o;
}
const Q = [[1, "1º Q"], [2, "2º Q"], [3, "3º Q"], [4, "4º Q"], [5, "OT"], [6, "2OT"]];
const qLabel = (q) => Q.find(([n]) => n === q)?.[1] || `${q - 4}OT`;
function draw() {
  const g = P.sim;
  if (!g) return;
  const keep = $("ctl").scrollTop, open = new Set([...document.querySelectorAll("#ctl details[open]")].map((d) => d.id));
  const m = g.m, t = g.team, live = m.st === "in", over = m.st === "post", real = m.real;
  const plays = m.drives.flatMap((d) => d.plays), last = plays[plays.length - 1];
  const next = m.kick && !over ? `Kickoff: ${t[m.kick].abbr}` : g.ddText();
  const clock = m.st === "pre" ? "Não começou" : over ? "Final" : m.st === "half" ? "Intervalo" : `${qLabel(m.q)} · ${simClock(m.clk)}`;
  const side = (s) => `<div class="p-team ${s} ${live && !m.kick && m.pos === s ? "ball" : ""}"><img src="${esc(t[s].logo)}" alt=""><b>${esc((g.lg === "cfb" ? t[s].location : t[s].name) || t[s].abbr)}</b><span class="n">${m.score[s]}</span></div>`;
  const quick = (s) => `<div class="p-row"><img src="${esc(t[s].logo)}" alt="${esc(t[s].abbr)}">${[["td", "TD"], ["fg", "FG"], ["safety", "Safety"]].map(([k, n]) => `<button class="btn" data-act="score" data-s="${s}" data-k="${k}" aria-label="${n} de ${esc(t[s].abbr)}">${n}</button>`).join("")}</div>`;
  const own = m.yl <= 50 ? "home" : "away";
  $("undo").disabled = !P.undo.length;
  $("restart").disabled = false;
  $("ctl").innerHTML = `
    <div class="card"><div class="p-score">${side("away")}<div class="p-clock">${live ? '<span class="live">AO VIVO</span>' : ""}${esc(clock)}</div>${side("home")}</div>
      <p class="p-sit">${live ? esc(next) : ""}</p><p class="p-last">${esc(last?.text || "")}</p>
      ${g.real.length ? `<div class="p-row"><div class="seg" style="margin:0"><button data-act="mode" data-v="1" class="${real ? "on" : ""}">Jogadas reais</button><button data-act="mode" data-v="" class="${real ? "" : "on"}">Jogo novo</button></div></div>` : ""}
      <div class="p-row">
        ${m.st === "pre" ? '<button class="btn primary" data-act="start">Começar jogo</button>' : `<button class="btn primary" data-act="next" ${over ? "disabled" : ""}>Próxima jogada</button>`}
        <button class="btn" data-act="auto" aria-pressed="${!!P.auto}" ${over ? "disabled" : ""}>${P.auto ? "❚❚ Parar" : "▶ Jogo corrido"}</button>
        <select id="every" aria-label="Intervalo entre jogadas">${opts([[5, "a cada 5 s"], [10, "a cada 10 s"], [20, "a cada 20 s"], [40, "a cada 40 s"]], P.every)}</select>
        ${m.st === "pre" || over || real ? "" : `<button class="btn" data-act="period">${m.st === "half" ? "Começar o 3º Q" : m.q === 2 ? "Ir para o intervalo" : m.q >= 4 ? (m.score.home === m.score.away ? "Ir para o OT" : "Acabar o 4º Q") : `Acabar o ${qLabel(m.q)}`}</button>`}
        ${m.st === "pre" || over ? "" : '<button class="btn" data-act="final">Encerrar jogo</button>'}
      </div></div>
    ${over ? "" : `<div class="card"><h2>Pontuar</h2><div class="p-two">${quick("away")}${quick("home")}</div></div>
    <div class="card"><h2>Lançar jogada</h2><div class="p-kinds">${KINDS.map(([k, n]) => `<button class="btn small" data-act="kind" data-k="${k}" aria-pressed="${P.kind === k}">${n}</button>`).join("")}</div>
      <div class="p-form" id="form">${formHTML()}</div><div class="p-go"><button class="btn primary" data-act="play">Lançar</button></div></div>`}
    <div class="card"><details id="d-adj" ${open.has("d-adj") ? "open" : ""}><summary>Corrigir placar e situação</summary><div class="p-adj" id="adj">
      <label>${esc(t.away.abbr)}<input type="number" min="0" max="199" data-a="away" value="${m.score.away}"></label><label>${esc(t.home.abbr)}<input type="number" min="0" max="199" data-a="home" value="${m.score.home}"></label>
      <label>Período<select data-a="q">${opts(Q, m.q)}</select></label><label>Relógio<input data-a="clk" value="${simClock(m.clk)}" pattern="\\d{1,2}:\\d{2}" inputmode="numeric"></label>
      <label>Posse<select data-a="pos">${opts([["away", t.away.abbr], ["home", t.home.abbr]], m.pos)}</select></label><label>Down<select data-a="down">${opts([[1, "1st"], [2, "2nd"], [3, "3rd"], [4, "4th"]], m.down)}</select></label>
      <label>Jardas para o first<input type="number" min="1" max="99" data-a="dist" value="${m.dist}"></label><label>Bola na linha<span class="p-yd"><select data-a="half">${opts([["away", t.away.abbr], ["home", t.home.abbr]], own)}</select><input type="number" min="1" max="50" data-a="yard" value="${own === "home" ? m.yl : 100 - m.yl}"></span></label>
      </div><div class="p-go"><button class="btn" data-act="adjust">Aplicar</button></div></details></div>
    <div class="card p-note"><h2>Avisos no celular</h2>${P.push ? `<div class="p-row"><input id="code" value="${esc(pushCode())}" placeholder="Código do simulador" aria-label="Código do simulador" autocomplete="off" spellcheck="false"><button class="btn" data-act="code">Salvar</button></div>
      <div class="p-row"><label class="chk"><input type="checkbox" id="push" ${pushOn() ? "checked" : ""} ${pushCode() ? "" : "disabled"}>Enviar ao celular</label></div><ul class="p-msgs" id="msgs"></ul>` : '<p class="muted" style="margin:0">Os avisos ainda não estão ligados no site.</p>'}</div>
    ${plays.length ? `<div class="card"><h2>Jogadas</h2><ol class="p-log" reversed>${plays.slice().reverse().map((p) => `<li class="${p.scoringPlay ? "pts" : ""}"><span class="muted">${esc(qLabel(p.period?.number || 1))} ${esc(p.clock?.displayValue || "")} · ${esc(p.awayScore)}–${esc(p.homeScore)}</span> ${esc(p.text)}</li>`).join("")}</ol></div>` : ""}`;
  $("ctl").scrollTop = keep;
  drawMsgs();
}
const ACT = {
  start: () => change((g) => (g.m.real ? g.auto() : g.start())),
  next: () => change((g) => g.auto()),
  auto: toggleAuto,
  period: () => change((g) => g.endPeriod()),
  final: () => { stopAuto(); change((g) => g.finish()); },
  mode: (b) => { if (!!b.dataset.v !== P.sim.m.real) restart(!!b.dataset.v); },
  score: (b) => change((g) => g.scoreNow(b.dataset.s, b.dataset.k)),
  kind: (b) => { P.kind = b.dataset.k; P.form = {}; draw(); },
  toTD: (b) => { const i = b.parentNode.querySelector("input"); i.value = b.dataset.n; P.form[i.dataset.f] = +b.dataset.n; },
  play: () => { const o = readForm(); P.form = {}; change((g) => g.play(P.kind, o)); },
  code: () => { localStorage.setItem("simCode", $("code").value.trim()); localStorage.setItem("simPush", $("code").value.trim() ? "1" : "0"); draw(); },
  adjust: () => {
    const v = Object.fromEntries([...document.querySelectorAll("#adj [data-a]")].map((e) => [e.dataset.a, e.value]));
    const c = v.clk.match(/^(\d{1,2}):([0-5]\d)$/), int = (x, a, b) => Math.max(a, Math.min(b, Math.round(+x) || 0));
    if (!c) { document.querySelector('[data-a="clk"]').focus(); return; }
    const yard = int(v.yard, 1, 50);
    change((g) => g.adjust({ q: +v.q, clk: Math.min(900, c[1] * 60 + +c[2]), home: int(v.home, 0, 199), away: int(v.away, 0, 199), pos: v.pos, down: +v.down, dist: int(v.dist, 1, 99), yl: v.half === "home" ? yard : 100 - yard }));
  },
};
$("ctl").addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b && !b.disabled) ACT[b.dataset.act](b); });
$("ctl").addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.f) P.form[el.dataset.f] = el.value;
  else if (el.id === "push") localStorage.setItem("simPush", el.checked ? "1" : "0");
  else if (el.id === "every") { P.every = +el.value; if (P.auto) { stopAuto(); toggleAuto(); } }
});
$("undo").addEventListener("click", undo);
$("restart").addEventListener("click", () => restart(P.sim.m.real));
$("game").addEventListener("change", (e) => e.target.value && pick(e.target.value));
const seg = (id, fn) => $(id).addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); fn(b.dataset.v); });
seg("size", (v) => { P.size = v; fit(); });
seg("page", (v) => { P.page = v; openPage(); });
$("site").addEventListener("load", refreshSite);
new ResizeObserver(fit).observe($("stage"));

(async function init() {
  fit();
  // endereço do serviço de avisos; enquanto o arquivo não existir, os avisos estão desligados
  P.push = await getJSON("push.json").then((d) => d.url || null).catch(() => null);
  try { await loadGames(); } catch (e) { $("ctl").innerHTML = '<p class="p-err">A ESPN não respondeu. Recarregue a página para tentar de novo.</p>'; return; }
  const saved = JSON.parse(sessionStorage.getItem("simState") || "null"), was = localStorage.getItem("simGame") || "";
  const first = P.games.find((g) => `${g.lg}|${g.e.id}` === was) || P.games.find((g) => g.e.status.type.state === "pre") || P.games[0];
  const key = `${first.lg}|${first.e.id}`;
  $("game").value = key;
  pick(key, saved && saved.id === first.e.id ? saved.m : null);
})();
