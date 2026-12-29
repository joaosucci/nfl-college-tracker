/* Favoritar liga ou time, e os avisos de cada um no celular. O serviço fica em avisos/ (Cloudflare) e o endereço dele
   em push.json, que a rotina de publicação do serviço cria. Sem esse arquivo, sobra só a estrela.
   Uma chave vale para liga ("nfl") ou time ("nfl:26"): followHTML(chave) desenha a estrela e o sino em qualquer página,
   panelHTML(chave) os interruptores. Os cliques são tratados aqui, uma vez só, para a página toda. */
"use strict";

// tipo novo: uma linha aqui, o nome em TYPES (avisos/src/worker.js) e quem o detecta: diff (avisos/src/games.js) ou FEEDS (avisos/src/feeds.js)

const NOTICE_TYPES = [["soon", "30 minutos antes"], ["start", "Início do jogo"], ["score", "Pontuação"], ["quarter", "Fim de cada quarto"], ["close", "Final apertado"], ["final", "Fim de jogo"], ["moves", "Transferências"], ["news", "Notícias"]];
const SOCCER_NAMES = { score: "Gols", quarter: "Intervalo" };
const noticeTypes = (lg) => NOTICE_TYPES.filter(([t]) => (LEAGUES[lg].notices ? LEAGUES[lg].notices.includes(t) : t !== "close")).map(([t, name]) => [t, (kit(lg).soccer && SOCCER_NAMES[t]) || solo(lg)?.notices?.[t] || name]);
const favLeagues = {
  list() { try { return JSON.parse(localStorage.getItem("favLigas")) || []; } catch { return []; } },
  has(lg) { return this.list().includes(lg); },
  toggle(lg) { const l = this.list(); localStorage.setItem("favLigas", JSON.stringify(l.includes(lg) ? l.filter((x) => x !== lg) : [...l, lg])); },
};
// Além de liga e time, a chave pode ser um grupo da liga: conferência ("cfb:c8"), um bowl ("cfb:g4018..."), o playoff
// ("cfb:cfp") ou as finais de conferência ("cfb:ccg"). Grupo favoritado fica em favLeagues, junto das ligas.
const isTeamKey = (key) => /:\d+$/.test(key);
const isFollowed = (key) => (isTeamKey(key) ? favs.has(...key.split(":")) : favLeagues.has(key));
const CONF_ID = { sec: 8, acc: 1, big12: 4, big10: 5, pac12: 9, usa: 12, midam: 15, mwest: 17, ind: 18, belte: 37, beltw: 37, american: 151 }; // igual a avisos/src/leagues.js
const confKey = (c) => `cfb:c${CONF_ID[String(c.abbr || "").toLowerCase()] || 0}`;
const confName = (c) => (/^belt/i.test(c.abbr || "") ? "Sun Belt" : confLabel(c));
// conferência de um time do college, na forma "cfb:c8"
function teamConf(id) {
  const c = state.cfb?.conferences.find((x) => x.teams.some((t) => t.id === id));
  return c ? confKey(c) : "";
}
const bowlName = (g) => (g.note || "Jogo").replace(/ Presented by .*/, "");
const CFB_GROUPS = [["cfb:cfp", "Playoff do college"], ["cfb:ccg", "Finais de conferência"]];
// nome e página de uma liga ou conferência favoritada; null se não existe mais
function followInfo(key) {
  const [lg, tag] = key.split(":");
  if (!LEAGUES[lg]) return null;
  if (!tag) return { name: LG_NAME[lg], href: `#/${lg}/resumo`, logo: LEAGUES[lg].logo };
  const c = lg === "cfb" && state.cfb.conferences.find((x) => confKey(x) === key);
  return c ? { name: confName(c), href: "#/cfb", logo: LEAGUES.cfb.logo } : null;
}

const notices = {
  url: null, me: {}, busy: false, msg: "", open: "",
  supported: "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
  // { "nfl": ["final"], "nfl:26": ["start", "score"] }; null = nunca ligou neste aparelho
  get rules() {
    let v = null;
    try { v = JSON.parse(localStorage.getItem("avisos")); } catch { /* vazio */ }
    // primeira versão: uma lista de tipos que valia para todos os favoritos
    if (Array.isArray(v)) { v = Object.fromEntries(favs.list().map((k) => [k, v])); localStorage.setItem("avisos", JSON.stringify(v)); }
    // liga de futebol nova no site: o clube que já tinha aviso em outra passa a ter nela
    for (const k of Object.keys(v || {})) sameTeam(k).forEach((x) => { v[x] ||= v[k]; });
    return v;
  },
  set rules(v) { localStorage.setItem("avisos", JSON.stringify(v)); },
  get on() { return !!this.rules && this.supported && Notification.permission === "granted"; },
  has(key, type) { return this.on && !!this.rules[key]?.includes(type); },

  // resumo da manhã, horário de silêncio e aviso do fantasy: { manha: true, silencio: [0, 7], fantasy: true }; quem envia é avisos/src/manha.js
  get hours() { try { return JSON.parse(localStorage.getItem("avisosHora")) || {}; } catch { return {}; } },
  async setHours(change) {
    await this.allow();
    localStorage.setItem("avisosHora", JSON.stringify({ ...this.hours, ...change }));
    this.syncSoon();
  },

  async post(path, body) {
    const r = await fetch(this.url + path, { method: "POST", body: JSON.stringify(body), keepalive: true });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  },
  async sub(create) {
    const reg = await navigator.serviceWorker.ready;
    const have = await reg.pushManager.getSubscription();
    if (have || !create) return have;
    const { key } = await (await fetch(`${this.url}/chave`)).json();
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)) });
  },
  // manda as escolhas ao serviço; se o iPhone descartou a inscrição, cria outra
  // conta do Google (site/conta.js): o limite por dia e o "sem limite" do dono valem para ela, em qualquer aparelho
  session() { try { return JSON.parse(localStorage.getItem("conta"))?.token || ""; } catch { return ""; } },
  async sync() {
    if (!this.url || !this.on) return;
    this.me = await this.post("/sync", { sub: await this.sub(true), rules: this.rules, hora: { ...this.hours, times: [...new Set(favs.list().flatMap(sameTeam))] }, code: localStorage.getItem("avisosCodigo") || "", conta: this.session() });
    localStorage.setItem("avisosCodigo", this.me.code); // se o iPhone trocar a inscrição, o serviço reconhece o aparelho
  },
  // abriu ou saiu do site: o que chegou até aqui já foi visto
  async seen() {
    navigator.clearAppBadge?.().catch(() => {});
    const sub = this.url && this.on && await this.sub(false);
    if (sub) await this.post("/visto", { sub });
  },
  syncSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync().then(() => { this.msg = ""; }, () => { this.msg = "Sem conexão com os avisos. A escolha vale quando o site abrir de novo."; }).then(paintNotices), 600);
  },
  // a permissão tem de ser pedida direto no toque, antes de qualquer espera
  async allow() {
    if (this.on) return;
    if (Notification.permission !== "granted" && await Notification.requestPermission() !== "granted") throw new Error("Permissão negada. Libere os avisos do Sport Stats nos Ajustes do aparelho.");
    this.rules = this.rules || {};
  },
  async toggle(key, type) {
    await this.allow();
    const r = this.rules, l = r[key] || [];
    const list = l.includes(type) ? l.filter((t) => t !== type) : [...l, type];
    sameTeam(key).forEach((k) => { if (list.length) r[k] = list; else delete r[k]; });
    this.rules = r;
    this.syncSoon();
  },
  // deixou de seguir: os avisos dele também param
  clear(key) {
    const r = this.rules;
    if (!r?.[key]) return;
    sameTeam(key).forEach((k) => delete r[k]);
    this.rules = r;
    this.syncSoon();
  },
  // aparelho do dono do site: sem limite por dia e com o código do simulador
  async claim(code) {
    await this.allow();
    await this.sync();
    try { this.me = await this.post("/dono", { sub: await this.sub(false), code }); } catch (e) { throw new Error(/403/.test(e.message) ? "Código errado." : "Não deu para conferir agora. Tente mais tarde."); }
  },
  async test() {
    await this.allow();
    const r = await this.sync().then(async () => this.post("/teste", { sub: await this.sub(false) })).catch(() => ({}));
    if (!(r.status >= 200 && r.status < 300)) throw new Error("O aviso de teste não saiu. Tente de novo em instantes.");
  },
};
const IOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const noticesShown = () => !!notices.url && (notices.supported || IOS);

// ------------------------------------------------------------------ desenho
const BELL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z"/><path d="M10 21.5h4"/></svg>';
const bellHTML = (key) => `<button type="button" class="btn icon" data-bell="${esc(key)}" aria-label="Avisos" title="Avisos" hidden>${BELL}</button>`;
const followHTML = (key) => `<span class="follow"><button type="button" class="btn" data-star="${esc(key)}"></button>${bellHTML(key)}</span>`;
const panelHTML = (key) => `<div class="card notice-panel" data-panel="${esc(key)}" hidden>${switchesHTML(key)}<p class="pref-msg" data-nmsg role="status" hidden></p></div>`;
function switchesHTML(key) {
  if (!notices.supported) return '<p class="muted">Para receber avisos, abra o site pelo ícone na tela de início.</p>';
  const gameOnly = /:(g\d+|cfp|ccg)$/.test(key); // bowl e playoff só têm aviso de jogo
  return noticeTypes(key.split(":")[0]).filter(([t]) => !gameOnly || (t !== "moves" && t !== "news")).map(([t, name]) => `<label class="sw-row"><span>${name}<small class="muted" hidden></small></span><button type="button" class="sw" role="switch" data-sw="${esc(key)}" data-type="${t}" aria-label="${name}"></button></label>`).join("");
}

function noticesHTML() {
  if (!noticesShown()) return "";
  if (!notices.supported) return `<div class="pref"><span>Avisos</span><span class="muted">Abra o site pelo ícone na tela de início</span></div>`;
  return `<div class="pref-h">Avisos</div><p class="pref-msg" data-nmsg role="status" hidden></p>
    ${Object.entries(LEAGUES).map(([lg, l]) => `<details class="nt" data-nt="${lg}"><summary>${img(l.logo)}<b>${esc(l.name)}</b><span class="muted small" data-count="${lg}"></span></summary><div class="nt-body"></div></details>`).join("")}
    <div class="pref"><span>Resumo da manhã<small class="muted" data-morning></small></span><button type="button" class="sw" role="switch" data-hour="manha" aria-label="Resumo da manhã"></button></div>
    <div class="pref"><span>Horário de silêncio</span><button type="button" class="sw" role="switch" data-hour="silencio" aria-label="Horário de silêncio"></button></div>
    <div class="quiet" data-quiet hidden>${[["De", "Início"], ["às", "Fim"]].map(([t, label]) => `<label>${t} <select class="btn" aria-label="${label} do silêncio">${Array.from({ length: 24 }, (_, h) => `<option value="${h}">${h}h</option>`).join("")}</select></label>`).join("")}</div>
    <div class="pref"><span>Aviso de teste</span><button type="button" class="btn" data-ntest>Enviar</button></div>
    <div class="pref" data-me="used" hidden><span>Avisos de hoje</span><b></b></div>
    <div class="pref" data-me="code" hidden><span>Código do simulador</span><code class="pref-code"></code></div>
    <div class="pref" data-me="ownerCode" hidden><span>Código do dono</span><code class="pref-code"></code></div>
    ${location.hash.endsWith("/dono") ? '<form class="pref" data-claim><input class="btn" name="code" placeholder="Código do dono" aria-label="Código do dono" autocomplete="off" autocapitalize="characters"><button class="btn primary">Liberar</button></form>' : ""}`;
}
// times, conferências e interruptores só entram na página quando a linha é aberta: com todos de uma vez, o iPhone travava
function openLeague(box) {
  const lg = box.dataset.nt, body = box.querySelector(".nt-body");
  if (body.innerHTML) return;
  if (!state[lg]) { loadLeague(lg).then(() => { if (box.open) openLeague(box); }, () => {}); return; }
  // quem tem aviso ligado ou é favorito vem primeiro
  const rank = (t) => (notices.rules?.[`${lg}:${t.id}`] ? 0 : favs.has(lg, t.id) ? 1 : 2);
  const teams = allTeams(lg).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  const row = (key, name, logo = "") => `<details class="nt-team"><summary>${logo ? img(logo) : ""}<span>${esc(name)}</span><i data-lit="${esc(key)}">${BELL}</i></summary></details>`;
  const teamRow = (t) => row(`${lg}:${t.id}`, t.name, t.logo);
  const all = (name, key) => `<div class="nt-all"><b>${name}</b>${switchesHTML(key)}</div>`;
  const groups = lg === "cfb" ? collegeGroups(teams, row, teamRow, all) : [];
  body.innerHTML = `${all("Toda a liga", lg)}
    <input type="search" class="btn nt-find" placeholder="Procurar${solo(lg) ? "" : " time"}" aria-label="Procurar${solo(lg) ? "" : " time"}">
    <div class="nt-hits" hidden></div>
    <div class="nt-list">${groups.length ? groups.map((g, i) => `<details class="nt-group" data-group="${i}" data-keys="${esc(g.keys.join(" "))}"><summary><b>${esc(g.name)}</b><i data-litany>${BELL}</i></summary></details>`).join("") : teams.map(teamRow).join("")}</div>`;
  body.addEventListener("toggle", (e) => {
    const d = e.target;
    if (!d.open || d.childElementCount > 1) return;
    if (d.matches(".nt-group")) d.insertAdjacentHTML("beforeend", groups[d.dataset.group].html());
    else if (d.matches(".nt-team")) d.insertAdjacentHTML("beforeend", switchesHTML(d.querySelector("[data-lit]").dataset.lit));
    else return;
    paintNotices();
  }, true);
  const hits = body.querySelector(".nt-hits"), list = body.querySelector(".nt-list");
  body.querySelector(".nt-find").addEventListener("input", (e) => {
    const q = fold(e.target.value.trim());
    hits.hidden = !q;
    list.hidden = !!q;
    hits.innerHTML = q ? teams.filter((t) => fold(t.name).includes(q)).map(teamRow).join("") : "";
    paintNotices();
  });
  paintNotices();
}
// college: bowls e playoff, e depois cada conferência com os avisos dela e os times
function collegeGroups(teams, row, teamRow, all) {
  const bowls = (state.cfb.postGames || []).filter((g) => !g.completed && !/College Football Playoff/i.test(g.note || "")).sort((a, b) => new Date(a.date) - new Date(b.date)).map((g) => [`cfb:g${g.id}`, bowlName(g)]);
  const cups = [...CFB_GROUPS, ...bowls];
  const confs = [...new Map(sortConfs(state.cfb.conferences).map((c) => [confKey(c), confName(c)]))];
  return [
    { name: "Bowls e playoff", keys: cups.map(([k]) => k), html: () => cups.map(([k, n]) => row(k, n)).join("") },
    ...confs.map(([key, name]) => {
      const mine = teams.filter((t) => teamConf(t.id) === key);
      return { name, keys: [key, ...mine.map((t) => `cfb:${t.id}`)], html: () => all("Toda a conferência", key) + mine.map(teamRow).join("") };
    }),
  ];
}

// acerta estrelas, sinos e interruptores da página sem redesenhar nada (o que está aberto continua aberto)
function paintNotices() {
  const each = (sel, f) => document.querySelectorAll(sel).forEach(f);
  const box = document.getElementById("notices");
  if (box && !box.innerHTML && noticesShown()) {
    box.innerHTML = noticesHTML();
    box.querySelectorAll("[data-nt]").forEach((d) => d.addEventListener("toggle", () => { if (d.open) openLeague(d); }));
  }
  // lidos uma vez só: a permissão e o localStorage são lentos no iPhone, e aqui passam centenas de botões
  const rules = (notices.on && notices.rules) || {};
  const has = (key, type) => !!rules[key]?.includes(type);
  const lit = (key) => !!rules[key];
  // só mexe no que mudou
  const text = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  const attr = (el, k, v) => { if (el.getAttribute(k) !== String(v)) el.setAttribute(k, v); };
  each("[data-star]", (b) => {
    const on = isFollowed(b.dataset.star);
    text(b, on ? "★ Favorito" : "☆ Favoritar");
    b.classList.toggle("on", on);
    attr(b, "aria-pressed", on);
  });
  each("[data-bell]", (b) => {
    b.hidden = !noticesShown();
    b.classList.toggle("on", lit(b.dataset.bell));
    attr(b, "aria-expanded", notices.open === b.dataset.bell);
  });
  each("[data-panel]", (p) => { p.hidden = !noticesShown() || notices.open !== p.dataset.panel; });
  each("[data-lit]", (i) => i.classList.toggle("on", lit(i.dataset.lit)));
  each("[data-keys]", (d) => d.querySelector("[data-litany]").classList.toggle("on", d.dataset.keys.split(" ").some(lit)));
  each("[data-sw]", (b) => {
    const { sw: key, type } = b.dataset, lg = key.split(":")[0];
    // a liga ou a conferência inteira já avisa este tipo: o do time não muda nada
    // (menos no portal do college: a liga só avisa quem tem 4 estrelas ou mais; a conferência e o time, todos)
    const conf = lg === "cfb" && isTeamKey(key) ? teamConf(key.split(":")[1]) : "";
    const from = key !== lg && has(lg, type) && !(lg === "cfb" && type === "moves") ? LG_NAME[lg] : conf && has(conf, type) ? "toda a conferência" : "";
    attr(b, "aria-checked", !!from || has(key, type));
    b.disabled = !!from;
    const note = b.closest(".sw-row").querySelector("small");
    note.hidden = !from;
    text(note, from ? ` já vem de ${from}` : "");
  });
  each("[data-count]", (s) => {
    const lg = s.dataset.count, mine = Object.keys(rules).filter((k) => k.startsWith(`${lg}:`));
    const count = (re, one, many) => { const n = mine.filter((k) => re.test(k)).length; return n ? `${n} ${n === 1 ? one : many}` : ""; };
    text(s, [lit(lg) ? "Toda a liga" : "", count(/:c\d+$/, "conferência", "conferências"), count(/:(g\d+|cfp|ccg)$/, "bowl", "bowls"), count(/:\d+$/, "time", "times")].filter(Boolean).join(" · "));
  });
  const hours = notices.on ? notices.hours : {}, quiet = hours.silencio;
  each("[data-hour]", (b) => {
    // com silêncio, o resumo vem sempre: é nele que aparece o que ficou guardado
    attr(b, "aria-checked", b.dataset.hour === "fantasy" ? !!hours.fantasy : !!quiet || (b.dataset.hour === "manha" && !!hours.manha));
    b.disabled = b.dataset.hour === "manha" && !!quiet;
  });
  each("[data-morning]", (el) => text(el, `às ${quiet && (quiet[0] < quiet[1] ? quiet[0] <= 8 && 8 < quiet[1] : quiet[0] <= 8 || 8 < quiet[1]) ? quiet[1] : 8}h`));
  each("[data-quiet]", (d) => {
    d.hidden = !quiet;
    if (quiet) d.querySelectorAll("select").forEach((x, i) => { if (+x.value !== quiet[i]) x.value = quiet[i]; });
  });
  each("[data-nmsg]", (p) => { p.hidden = !notices.msg; text(p, notices.msg); });
  each("[data-me]", (d) => {
    const { me } = notices, k = d.dataset.me;
    const v = k === "used" ? (!me.code ? "" : me.owner ? "Sem limite" : `${me.used} de ${me.limit}`) : me.owner ? me[k] : "";
    d.hidden = !v;
    text(d.lastElementChild, v || "");
  });
  each("[data-claim]", (f) => { f.hidden = !!notices.me.owner; });
  each("[data-ntest]", (b) => { b.disabled = notices.busy; });
}

document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-star], [data-bell], [data-sw], [data-hour], [data-ntest]");
  if (!b || b.disabled) return;
  const { star, bell, sw, type, hour } = b.dataset;
  notices.msg = "";
  if (star) {
    if (isTeamKey(star)) favs.toggle(...star.split(":")); else { favLeagues.toggle(star); if (!favLeagues.has(star)) notices.clear(star); }
    notices.open = isFollowed(star) ? star : ""; // favoritou: já abre os interruptores
  } else if (bell) notices.open = notices.open === bell ? "" : bell;
  else {
    notices.busy = true;
    // começa dentro do toque: o iPhone exige para pedir a permissão
    const { manha, silencio, fantasy } = notices.on ? notices.hours : {};
    (sw ? notices.toggle(sw, type) : hour === "manha" ? notices.setHours({ manha: !manha }) : hour === "fantasy" ? notices.setHours({ fantasy: !fantasy }) : hour ? notices.setHours({ silencio: silencio ? null : [0, 7] }) : notices.test()).catch((err) => { notices.msg = err.message; }).then(() => { notices.busy = false; paintNotices(); });
  }
  paintNotices();
});
document.addEventListener("change", (e) => {
  const box = e.target.closest?.("[data-quiet]");
  if (!box) return;
  const [from, to] = [...box.querySelectorAll("select")].map((x) => +x.value);
  // início igual ao fim não é um horário: empurra o outro uma hora
  const silencio = from !== to ? [from, to] : e.target === box.querySelector("select") ? [from, (from + 1) % 24] : [(to + 23) % 24, to];
  notices.setHours({ silencio }).catch((err) => { notices.msg = err.message; }).then(paintNotices);
});
document.addEventListener("submit", (e) => {
  if (!e.target.matches("[data-claim]")) return;
  e.preventDefault();
  notices.msg = "";
  notices.claim(e.target.elements.code.value).catch((err) => { notices.msg = err.message; }).then(paintNotices);
});
window.addEventListener("hashchange", () => { notices.open = ""; notices.msg = ""; });
document.addEventListener("visibilitychange", () => notices.seen().catch(() => {}));

(async function startNotices() {
  // toque no aviso com o site já aberto: o sw.js manda a página do jogo
  navigator.serviceWorker?.addEventListener("message", (e) => { if (/^#\//.test(e.data?.go || "")) location.hash = e.data.go; });
  try {
    const r = await fetch("push.json", { cache: "no-cache" });
    if (!r.ok) return;
    const { url } = await r.json();
    if (!/^https:\/\//.test(url) && !/^http:\/\/localhost/.test(url)) return;
    notices.url = url.replace(/\/$/, "");
    paintNotices();
    navigator.clearAppBadge?.().catch(() => {});
    await notices.sync();
    paintNotices();
  } catch (e) { /* sem rede: tenta na próxima abertura */ }
})();
