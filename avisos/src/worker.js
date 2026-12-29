// Avisos dos jogos no celular. Um único objeto (Vigia) guarda os aparelhos inscritos, confere o placar da ESPN
// a cada 5 s enquanto houver jogo de um time favorito de alguém, e manda o aviso. Sem jogo, acorda uma vez por hora.
import { DurableObject } from "cloudflare:workers";
import { LEAGUES, eventsOf } from "./leagues.js";
import { readEvent, diff, isBackwards, SOON } from "./games.js";
import { FEEDS } from "./feeds.js";
import { CORS, json } from "./http.js";
import { accounts, accountOf, Contas, newCode, cleanCode as clean } from "./contas.js";
import { Rotina, GAME_EVERY } from "./rotina.js";
import { toHours, inQuiet, wantsMorning, morningOf, nextMorning, morningText, yesterdayUrl, dayOf } from "./manha.js";
import { Rewind, recover } from "./recuperar.js";
import { newVapid, vapidToken, pushHost, send } from "./push.js";

const FAST = 5e3; // com jogo
const SLOW = 3600e3; // sem jogo: confere a agenda
const EARLY = 3 * 60e3; // começa a vigiar antes do horário marcado
const LATE = 4 * 3600e3; // jogo atrasado: até quando insistir
const GAP = 5 * 60e3; // sem consultar há mais que isso, pontos antigos não viram aviso
const CONFIRM = 20e3; // placar que diminui só vale se continuar assim
const FAN_BEFORE = 2 * 3600e3; // aviso do fantasy: quanto antes da primeira trava da rodada
const MAX_SUBS = 40; // o João e umas poucas pessoas; o site é público, e isto impede um estranho de gastar o plano grátis
const MAX_CALLS = 48; // o plano grátis permite 50 chamadas externas por vez, contando a ESPN
const MAX_SENDS = 40;
const TYPES = ["soon", "start", "score", "quarter", "close", "final", "moves", "news"];
const GAME_TYPES = TYPES.filter((t) => t !== "moves" && t !== "news");
const TTL = { soon: 900, start: 600, quarter: 600, close: 300, news: 6 * 3600, moves: 12 * 3600, score: 900, final: 4 * 3600, morning: 4 * 3600, fantasy: 2 * 3600, test: 300 };

export { Contas };

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const url = new URL(req.url);
    const path = url.pathname;
    if (path === "/conta" || path.startsWith("/conta/")) return accounts(req, env, url).catch((e) => { console.error(e); return json({ error: "erro" }, 500); });
    const vigia = env.VIGIA.get(env.VIGIA.idFromName("unico"));
    try {
      if (req.method === "GET" && path === "/chave") return json({ key: await vigia.key() });
      if (req.method === "GET" && path === "/status") { await vigia.status(); return json({ ok: true }); } // acorda a vigia; os detalhes pedem o código do dono
      if (req.method === "POST" && path === "/recuperar") return recover(req, env);
      if (req.method !== "POST" || !["/sync", "/sair", "/visto", "/teste", "/simular", "/dono", "/status"].includes(path)) return json({ error: "não existe" }, 404);
      const text = await req.text();
      if (text.length > 60e3) return json({ error: "grande demais" }, 413);
      let body;
      try { body = JSON.parse(text); } catch { return json({ error: "JSON inválido" }, 400); }
      const account = path === "/sync" ? await accountOf(env, body?.conta) : undefined;
      const [status, out] = await vigia.post(path, body, req.headers.get("CF-Connecting-IP") || "", account);
      return json(out, status);
    } catch (e) {
      console.error(e);
      return json({ error: "erro" }, 500);
    }
  },
};

export class Vigia extends Rewind(DurableObject) {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS subs (endpoint TEXT PRIMARY KEY, keys TEXT, favs TEXT, types TEXT, code TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS games (key TEXT PRIMARY KEY, json TEXT);
      CREATE TABLE IF NOT EXISTS people (code TEXT PRIMARY KEY, owner INTEGER, day TEXT, used INTEGER);
      CREATE TABLE IF NOT EXISTS links (code TEXT PRIMARY KEY, account TEXT);
      CREATE TABLE IF NOT EXISTS hours (code TEXT PRIMARY KEY, json TEXT, done TEXT);
      CREATE TABLE IF NOT EXISTS held (code TEXT, k TEXT, v TEXT, PRIMARY KEY (code, k));
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);`);
    const links = new Map([...this.sql.exec("SELECT * FROM links")].map((l) => [l.code, l.account])); // aparelho -> conta do Google
    this.subs = [...this.sql.exec("SELECT * FROM subs")].map((s) => ({ ...s, account: links.get(s.code) || "", keys: JSON.parse(s.keys), rules: toRules(JSON.parse(s.favs), JSON.parse(s.types)) }));
    const hours = new Map([...this.sql.exec("SELECT * FROM hours")].map((h) => [h.code, h])); // resumo da manhã e silêncio, por aparelho
    for (const s of this.subs) { const h = hours.get(s.code); if (h) { s.hours = JSON.parse(h.json); s.done = h.done; } }
    this.people = new Map([...this.sql.exec("SELECT * FROM people")].map((p) => [p.code, p])); // limite por conta ou, sem conta, por aparelho
    if (!this.get("ownerCode")) {
      // uma vez só, na chegada desta versão: o único aparelho inscrito até aqui é o do dono
      this.put("ownerCode", newCode(10));
      if (this.subs.length === 1) this.person(this.subs[0], { owner: 1 });
    }
    this.games = new Map([...this.sql.exec("SELECT * FROM games")].map((r) => [r.key, JSON.parse(r.json)]));
    this.polled = this.get("polled") || {}; // liga -> última consulta que deu certo
    this.savedPolled = Date.now();
    this.log = this.get("log") || [];
    this.info = {}; // liga -> última resposta da ESPN, para /status
    this.tried = {};
    this.feedAt = this.get("feedAt") || {}; // fonte -> última consulta que deu certo
    this.feedTried = {};
    this.outbox = [];
    this.counted = new Set(); // aviso já descontado do limite: em dois aparelhos da mesma conta, conta uma vez
    this.hits = new Map(); // limite de uso, só na memória
    this.back = new Map(); // jogo -> desde quando o placar está menor
    this.rotina = new Rotina(env, this);
  }

  get(k) { const r = [...this.sql.exec("SELECT v FROM kv WHERE k = ?", k)][0]; return r ? JSON.parse(r.v) : null; }
  put(k, v) { this.sql.exec("INSERT OR REPLACE INTO kv VALUES (?, ?)", k, JSON.stringify(v)); }

  // ---------------------------------------------------------------- pedidos do site
  // a chave nasce aqui e nunca sai: não há segredo de aviso para guardar no GitHub
  async vapid() {
    return this.vapidKeys ??= this.get("vapid") || await this.ctx.blockConcurrencyWhile(async () => {
      const v = this.get("vapid") || await newVapid();
      this.put("vapid", v);
      return v;
    });
  }
  async key() { return (await this.vapid()).pub; }

  async status() {
    let alarm = await this.ctx.storage.getAlarm();
    // a vigia parou (limite do dia estourado, por exemplo): religa
    if ((this.subs.length || this.rotina.on) && (!alarm || alarm < Date.now() - 60e3)) await this.ctx.storage.setAlarm(alarm = Date.now());
    return { agora: new Date().toISOString(), aparelhos: this.subs.length, proxima: alarm && new Date(alarm).toISOString(), ligas: this.info, rotina: this.rotina.status(), avisos: this.log };
  }

  forgetGames() { this.sql.exec("DELETE FROM games"); this.games.clear(); }

  // dono e uso do dia de um aparelho; "change" grava
  personKey(s) { return s.account ? `g:${s.account}` : s.code; }
  person(s, change) {
    const key = this.personKey(s);
    const day = new Date().toLocaleDateString("sv", { timeZone: "America/Sao_Paulo" });
    let p = this.people.get(key) || { code: key, owner: 0, day, used: 0 };
    if (p.day !== day) p = { ...p, day, used: 0 };
    if (change) {
      p = { ...p, ...change };
      this.sql.exec("INSERT OR REPLACE INTO people VALUES (?, ?, ?, ?)", p.code, p.owner, p.day, p.used);
    }
    this.people.set(key, p);
    return p;
  }
  // liga o aparelho à conta: o dono continua dono em todos os aparelhos em que entrar
  link(s, account) {
    if (s.account === account) return;
    const was = this.person(s);
    s.account = account;
    if (!account) { this.sql.exec("DELETE FROM links WHERE code = ?", s.code); return; }
    this.sql.exec("INSERT OR REPLACE INTO links VALUES (?, ?)", s.code, account);
    const p = this.person(s);
    this.person(s, { owner: p.owner || was.owner, used: Math.max(p.used, was.used) });
  }
  // a conta foi apagada
  forget(account) {
    for (const s of this.subs) if (s.account === account) this.link(s, "");
    this.sql.exec("DELETE FROM links WHERE account = ?", account);
    this.sql.exec("DELETE FROM people WHERE code = ?", `g:${account}`);
    this.people.delete(`g:${account}`);
  }
  get limit() { return +this.env.DAILY_LIMIT || 300; }
  get ownerCode() { return this.env.OWNER_CODE || this.get("ownerCode"); } // o código nunca vai para o repositório
  account(s) {
    const p = this.person(s);
    return { code: s.code, owner: !!p.owner, used: p.used, ...(p.owner ? { ownerCode: this.ownerCode } : { limit: this.limit }) };
  }

  // no máximo "max" usos em "ms" por nome
  allow(name, max, ms) {
    const now = Date.now();
    const l = (this.hits.get(name) || []).filter((t) => now - t < ms);
    if (l.length < max) l.push(now); else return false;
    if (this.hits.size > 5000) this.hits.clear();
    this.hits.set(name, l);
    return true;
  }

  async post(path, b, ip, account) {
    if (path === "/simular") return this.simulate(b);
    if (path === "/status") {
      if (!this.allow(`dono:${ip}`, 10, 3600e3)) return [429, { error: "muitas tentativas" }];
      return clean(b?.code) === clean(this.ownerCode) ? [200, await this.status()] : [403, { error: "código errado" }];
    }
    const endpoint = b?.sub?.endpoint;
    if (typeof endpoint !== "string" || endpoint.length > 1000 || !pushHost(endpoint)) return [400, { error: "inscrição inválida" }];
    const old = this.subs.find((s) => s.endpoint === endpoint);
    if (path === "/sair") { if (old) this.drop(old); return [200, {}]; }
    if (path === "/visto") { if (old) this.badge(old, 0); return [200, {}]; }
    if (path === "/dono") {
      if (!old) return [404, { error: "aparelho não inscrito" }];
      if (!this.allow(`dono:${ip}`, 10, 3600e3)) return [429, { error: "muitas tentativas" }];
      if (clean(b.code) !== clean(this.ownerCode)) return [403, { error: "código errado" }];
      this.person(old, { owner: 1 });
      return [200, this.account(old)];
    }
    if (path === "/teste") {
      if (!old) return [404, { error: "aparelho não inscrito" }];
      if (!this.allow(old.code, 30, 600e3)) return [429, { error: "muitos testes" }];
      const status = await this.deliver(old, this.message("Sport Stats", "Os avisos estão funcionando.", "#/jogos", `teste-${Date.now()}`), TTL.test);
      return [200, { status }];
    }
    // /sync: inscreve ou atualiza times e tipos
    const { p256dh, auth } = b.sub.keys || {};
    if (!/^[\w-]{87}=?$/.test(p256dh || "") || !/^[\w-]{22}=*$/.test(auth || "")) return [400, { error: "inscrição inválida" }];
    // o iPhone trocou o endereço da inscrição: o código do aparelho mostra que é o mesmo, com o mesmo limite
    const moved = !old && b.code && this.subs.find((s) => s.code === clean(b.code));
    if (!old && !moved && (this.subs.length >= MAX_SUBS || !this.allow(`ip:${ip}`, 10, 3600e3))) return [429, { error: "limite de aparelhos" }];
    const s = { endpoint, keys: { p256dh, auth }, rules: toRules(b.rules || b.favs, b.types), at: Date.now(), code: (old || moved)?.code || newCode(10), account: (old || moved)?.account || "", hours: (old || moved)?.hours, done: (old || moved)?.done || "" };
    if (moved) this.drop(moved, true);
    if (old || moved) this.badge(s, 0); // abriu o site
    // a coluna "favs" guarda as escolhas; "types" sobrou da primeira versão
    this.sql.exec("INSERT OR REPLACE INTO subs VALUES (?, ?, ?, ?, ?, ?)", endpoint, JSON.stringify(s.keys), JSON.stringify(s.rules), "[]", s.code, s.at);
    if (old) this.subs[this.subs.indexOf(old)] = s; else this.subs.push(s);
    if (account !== undefined) this.link(s, account);
    if (b.hora !== undefined) this.setHours(s, toHours(b.hora));
    // a escolha pode ter mudado a agenda: refaz a conta já
    await this.ctx.storage.setAlarm(Date.now());
    return [200, this.account(s)];
  }

  setHours(s, hours) {
    if (JSON.stringify(s.hours) === JSON.stringify(hours)) return;
    // ligou depois da hora de hoje: o primeiro é amanhã
    if (!wantsMorning(s.hours) && wantsMorning(hours) && Date.now() >= morningOf(hours, Date.now())) s.done = dayOf(Date.now());
    s.hours = hours;
    this.sql.exec("INSERT OR REPLACE INTO hours VALUES (?, ?, ?)", s.code, JSON.stringify(hours), s.done);
  }

  drop(s, keep) {
    if (!keep) for (const t of ["hours", "held"]) this.sql.exec(`DELETE FROM ${t} WHERE code = ?`, s.code);
    if (!keep) { this.sql.exec("DELETE FROM links WHERE code = ?", s.code); this.sql.exec("DELETE FROM people WHERE code = ?", s.code); this.people.delete(s.code); }
    if (!keep) this.badge(s, 0);
    this.sql.exec("DELETE FROM subs WHERE endpoint = ?", s.endpoint);
    this.subs = this.subs.filter((x) => x.endpoint !== s.endpoint);
  }

  // Painel de simulação: compara dois eventos no formato da ESPN e avisa só o aparelho daquele código, se for do João.
  async simulate(b) {
    const code = clean(b?.code);
    const s = code && this.subs.find((x) => x.code === code);
    if (!s || !this.person(s).owner) return [403, { error: "código errado" }];
    const news = [];
    try {
      if (!Object.hasOwn(LEAGUES, b.lg)) throw new Error("liga");
      const old = new Map(readEvent(b.lg, b.prev).map((g) => [g.id, g]));
      for (const g of readEvent(b.lg, b.event)) if (old.has(g.id)) news.push(...diff(old.get(g.id), g).map((n) => ({ ...n, hash: gameHash(g) })));
    } catch { return [400, { error: "evento inválido" }]; }
    const notices = [];
    for (const n of news) {
      if (!this.allow(code, 30, 600e3)) return [429, { error: "muitos envios", notices }];
      const title = `Simulação · ${n.title}`;
      notices.push({ title, body: n.body, status: await this.deliver(s, this.message(title, n.body, n.hash, `sim-${Date.now()}`), TTL.test) });
    }
    return [200, { notices }];
  }

  // ---------------------------------------------------------------- envio
  // Formato "declarativo" da Apple: o iPhone mostra o aviso mesmo se o service worker falhar. O sw.js lê os mesmos campos.
  message(title, body, hash, tag, max = 240) {
    return { web_push: 8030, notification: { title: title.slice(0, 120), body: body.slice(0, max), lang: "pt-BR", tag, navigate: hash.startsWith("https://") ? hash : this.env.SITE + hash, silent: false } };
  }

  async token(origin) {
    const all = this.get("tokens") || {};
    // a Apple pede para não trocar a assinatura mais de uma vez por hora; vale 12 h, troca com 10
    if (!all[origin] || Date.now() - all[origin].at > 10 * 3600e3) {
      all[origin] = { at: Date.now(), t: await vapidToken(await this.vapid(), origin, this.env.SITE) };
      this.put("tokens", all);
    }
    return all[origin].t;
  }

  // número no ícone do app: quantos avisos chegaram desde a última visita
  badge(s, change) {
    const all = this.get("badges") || {}, n = change ? Math.max(0, (all[s.code] || 0) + change) : 0;
    if (n === (all[s.code] || 0)) return n;
    if (n) all[s.code] = n; else delete all[s.code];
    this.put("badges", all);
    return n;
  }

  async deliver(s, message, ttl) {
    const counts = ttl !== TTL.test;
    if (counts) message = { ...message, notification: { ...message.notification, app_badge: String(this.badge(s, 1)) } };
    const status = await this.push(s, message, ttl);
    if (counts && !(status >= 200 && status < 300)) this.badge(s, -1);
    return status;
  }
  async push(s, message, ttl) {
    try {
      const status = await send(s, message, ttl, await this.vapid(), await this.token(pushHost(s.endpoint)));
      if (status === 404 || status === 410) this.drop(s); // desinstalou ou bloqueou
      return status;
    } catch (e) { console.log("envio", String(e)); return 0; }
  }

  async flush() {
    const now = Date.now();
    const jobs = this.outbox.filter((j) => j.until > now && this.subs.some((s) => s.endpoint === j.sub.endpoint));
    this.outbox = jobs.splice(Math.max(1, Math.min(MAX_SENDS, MAX_CALLS - (this.calls || 0)))); // o resto vai na próxima, logo em seguida
    let logged = false;
    // em lotes de 6, o limite de conexões ao mesmo tempo
    for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(async (j) => {
      const status = await this.deliver(j.sub, j.message, j.ttl);
      if ((status === 0 || status === 429 || status >= 500) && ++j.tries < 4) this.outbox.push(j);
      if (status >= 200 && status < 300) { j.entry.enviados++; j.entry.ms = Date.now() - j.entry.t; logged = true; }
    }));
    if (logged) this.put("log", this.log);
  }

  // ---------------------------------------------------------------- vigia
  // o aparelho quer este tipo de aviso deste jogo, pela liga, por um time, pela conferência ou por ser este bowl?
  wants(s, g, type, minor) { return [...(minor ? [] : [g.lg]), ...g.teams.map((t) => `${g.lg}:${t.id}`), ...(g.tags || []).map((t) => `${g.lg}:${t}`)].some((k) => s.rules[k]?.includes(type)); }
  watched(g) { return this.subs.some((s) => GAME_TYPES.some((t) => this.wants(s, g, t))); }
  // hora de buscar o lembrete de antes do jogo
  isDue(g, now) { const start = Date.parse(g.date); return g.state === "pre" && !g.off && g.soon === false && now >= start - SOON && now < start - EARLY; }
  isOn(g, now) {
    if (g.off || g.state === "post") return false;
    const start = Date.parse(g.date);
    return g.state === "in" ? now - start < 12 * 3600e3 : now > start - EARLY && now < start + LATE;
  }

  // de quanto em quanto tempo olhar uma liga sem jogo seguido por alguém
  every(lg, now) {
    return this.rotina.on && [...this.games.values()].some((g) => g.lg === lg && !g.part && this.isOn(g, now)) ? this.rotina.ms(GAME_EVERY) : SLOW;
  }

  async alarm() {
    const now = Date.now();
    // marca a próxima antes de tudo: se algo falhar no meio, a vigia continua
    await this.ctx.storage.setAlarm(now + FAST);
    this.calls = 0;
    const leagues = Object.keys(LEAGUES).filter((lg) => this.rotina.on || this.asked(lg, GAME_TYPES)); // a rotina vigia todos os jogos
    const feeds = FEEDS.filter((f) => this.asked(f.lg, [f.type])).map((f) => ({ ...f, every: this.env.FEED_MS || f.every })); // FEED_MS: só nos testes
    const live = new Set([...this.games.values()].filter((g) => (this.isOn(g, now) || this.isDue(g, now)) && this.watched(g)).map((g) => g.lg));
    // alarme extra só para esvaziar a fila de envio não precisa consultar de novo
    await Promise.all(leagues.filter((lg) => now - (this.tried[lg] || 0) > FAST - 1500 && (live.has(lg) || now - (this.polled[lg] || 0) >= this.every(lg, now))).map((lg) => this.poll(lg)));
    await this.rotina.run(now);
    await Promise.all(feeds.filter((f) => now - Math.max(this.feedAt[f.name] || 0, this.feedTried[f.name] || 0) >= f.every).map((f) => this.feed(f)));
    const morning = await this.mornings(now), fantasy = await this.fantasy(now);
    await this.flush();
    if (!leagues.length && !feeds.length && !morning && !fantasy) return this.ctx.storage.deleteAlarm();
    // próxima: em 5 s com jogo; senão, pouco antes do próximo jogo ou em uma hora
    const mine = [...this.games.values()].filter((g) => leagues.includes(g.lg) && this.watched(g));
    // sobrou aviso na fila (muitos aparelhos): cada execução pode mandar mais 40, então emenda outra já
    if (this.outbox.some((j) => !j.tries)) return this.ctx.storage.setAlarm(Date.now());
    if (this.outbox.length || mine.some((g) => this.isOn(g, Date.now()))) return;
    const starts = mine.filter((g) => g.state === "pre" && !g.off).flatMap((g) => [Date.parse(g.date) - SOON + 1, Date.parse(g.date) - EARLY + 1]).filter((t) => t > now);
    if (mine.some((g) => this.isDue(g, Date.now()))) starts.push(now + 60e3); // a ESPN falhou: tenta em 1 minuto
    // liga que falhou tenta de novo em 1 minuto
    const checks = leagues.map((lg) => Math.max((this.polled[lg] || 0) + this.every(lg, now), now + Math.min(60e3, this.every(lg, now))));
    checks.push(...feeds.map((f) => Math.max(this.feedAt[f.name] || 0, this.feedTried[f.name] || 0) + f.every));
    checks.push(this.rotina.next());
    if (morning) checks.push(morning);
    if (fantasy) checks.push(fantasy);
    await this.ctx.storage.setAlarm(Math.max(Math.min(...starts, ...checks), Date.now() + FAST));
  }

  // Fantasy: avisa uma vez, antes da primeira trava da rodada, quem ligou isso e entrou com a conta. Devolve quando olhar de novo (0 = ninguém quer)
  async fantasy(now) {
    const to = this.subs.filter((s) => s.hours?.fantasy && s.account);
    if (!to.length) return this.fanNext = 0;
    if (now < (this.fanNext || 0)) return this.fanNext;
    let r;
    try {
      this.calls++;
      r = await this.env.CONTAS.get(this.env.CONTAS.idFromName("unico")).fantasyCheck([...new Set(to.map((s) => s.account))]);
    } catch (e) { console.log("fantasy", String(e)); return this.fanNext = now + 5 * 60e3; }
    const due = r && r.at - FAN_BEFORE;
    if (r && now >= due && now < r.at && this.get("fantasyDone") !== r.key) {
      this.put("fantasyDone", r.key);
      const hour = new Date(r.at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
      for (const s of to) this.queue([s], "fantasy", this.message(`Fantasy: o primeiro jogo começa às ${hour}`, r.todo[s.account], "#/nfl/fantasy", `fantasy-${r.key}`), "fantasy", now);
    }
    return this.fanNext = r && due > now ? Math.min(due, now + SLOW) : now + SLOW;
  }

  // Resumo da manhã de quem já está na hora; devolve quando é o próximo (0 = ninguém quer)
  async mornings(now) {
    const next = () => { const all = this.subs.filter((s) => wantsMorning(s.hours)).map((s) => nextMorning(s.hours, s.done, now)); return all.length ? Math.min(...all) : 0; };
    const due = this.subs.filter((s) => wantsMorning(s.hours) && nextMorning(s.hours, s.done, now) <= now);
    if (!due.length) return next();
    if (now < (this.morningRetry || 0)) return this.morningRetry;
    if (this.calls > MAX_CALLS / 2) return now + FAST; // as consultas desta vez já foram muitas: o resumo sai na próxima
    const teams = new Map(due.map((s) => [s, new Set([...s.hours.times, ...Object.keys(s.rules).filter((k) => /:\d+$/.test(k))])]));
    const games = new Map(); // a etapa da F1 vem inteira: ficam só as sessões de ontem
    let failed = false;
    for (const lg of Object.keys(LEAGUES)) {
      if (![...teams.values()].some((t) => [...t].some((k) => k.startsWith(`${lg}:`)))) continue;
      try {
        this.calls++;
        const r = await fetch(yesterdayUrl(lg, now), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8e3) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        for (const e of eventsOf(lg, await r.json())) { try { for (const g of readEvent(lg, e)) if (now - Date.parse(g.date) < 34 * 3600e3) games.set(`${lg}:${g.id}`, g); } catch { /* jogo sem dados */ } }
      } catch (e) { failed = true; console.log("resumo", lg, String(e)); }
    }
    // a ESPN falhou: tenta de novo por meia hora e, depois, manda o que tiver
    if (failed && due.some((s) => now < morningOf(s.hours, now) + 30 * 60e3)) return this.morningRetry = now + 60e3;
    for (const s of due) {
      const held = [...this.sql.exec("SELECT k, v FROM held WHERE code = ?", s.code)];
      const mine = [...games].filter(([, g]) => g.teams.some((t) => teams.get(s).has(`${g.lg}:${t.id}`)));
      const seen = new Set(mine.map(([k]) => k));
      const kept = held.filter((h) => !h.v && !seen.has(h.k)).map((h) => games.get(h.k) || this.games.get(h.k)).filter(Boolean);
      const text = morningText([...mine.map(([, g]) => g), ...kept], held.filter((h) => h.v).map((h) => h.v));
      const day = s.done = dayOf(now);
      this.sql.exec("INSERT OR REPLACE INTO hours VALUES (?, ?, ?)", s.code, JSON.stringify(s.hours), day);
      if (held.length) this.sql.exec("DELETE FROM held WHERE code = ?", s.code);
      if (text) this.queue([s], "morning", this.message("Resumo da manhã", text, mine.length ? "#/favoritos" : "#/jogos", `manha-${day}`, 1200), "resumo", now);
    }
    return next();
  }

  // alguém escolheu um destes tipos, na liga ou num time dela?
  asked(lg, types) { return this.subs.some((s) => Object.entries(s.rules).some(([k, l]) => k.split(":")[0] === lg && l.some((t) => types.includes(t)))); }

  // notícias e transferências: avisa o que apareceu desde a última consulta
  async feed(f) {
    const now = this.feedTried[f.name] = Date.now();
    const load = async (url) => {
      this.calls++;
      const r = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10e3) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    };
    let items;
    try {
      const data = [await load(f.url(this.env.SITE))];
      if (f.extra) {
        // times e conferências quase não mudam: guarda por 6 horas
        const url = f.extra(this.env.SITE), kept = (this.extra ||= {})[url];
        if (!kept || now - kept.at > 6 * 3600e3) this.extra[url] = { at: now, d: await load(url) };
        data.push(this.extra[url].d);
      }
      items = f.read(...data);
    } catch (e) {
      this.info[f.name] = { ...this.info[f.name], erro: String(e.message || e), erroEm: new Date(now).toISOString() };
      return;
    }
    const old = this.get(`seen:${f.name}`) || [];
    const seen = new Set(old);
    // primeira consulta, ou um dia parado: só anota, para não despejar o acumulado
    const fresh = now - (this.feedAt[f.name] || 0) > 86400e3 ? [] : items.filter((i) => !seen.has(i.id));
    const ids = [...new Set(items.map((i) => i.id))];
    if (ids.some((i) => !seen.has(i))) { const cur = new Set(ids); this.put(`seen:${f.name}`, [...ids, ...old.filter((i) => !cur.has(i)).slice(0, 500)]); }
    this.feedAt[f.name] = now;
    this.put("feedAt", this.feedAt);
    this.info[f.name] = { em: new Date(now).toISOString(), itens: items.length };
    if (!fresh.length) return;
    for (const s of this.subs) {
      const mine = fresh.filter((i) => (!i.minor && s.rules[f.lg]?.includes(f.type)) || i.teams.some((t) => s.rules[`${f.lg}:${t}`]?.includes(f.type)));
      // muita novidade de uma vez (portal abrindo, por exemplo) vira um aviso só
      const list = mine.length > 3 ? [{ id: `${now}`, title: `${f.label}: ${mine.length} novidades`, body: mine.slice(0, 3).map((i) => i.body).join(" · "), url: f.all }] : mine;
      // a mesma novidade de um clube chega pela liga e pela copa: com a mesma etiqueta, uma troca a outra no celular
      for (const i of list) this.queue([s], f.type, this.message(i.title, i.body, i.url, `${f.type}-${i.id}`.slice(0, 100)), f.name, now);
    }
  }

  async poll(lg) {
    const t0 = this.tried[lg] = Date.now();
    let events;
    try {
      const own = this.env[`URL_${lg}`];
      events = (await Promise.all((own ? [own] : LEAGUES[lg].urls?.(t0) || [LEAGUES[lg].url]).map(async (url) => {
        this.calls++;
        const r = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8e3) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return eventsOf(lg, await r.json());
      }))).flat();
    } catch (e) {
      this.info[lg] = { ...this.info[lg], erro: String(e.message || e), erroEm: new Date().toISOString() };
      return;
    }
    const now = Date.now();
    const gap = now - (this.polled[lg] || 0) > GAP;
    for (const e of events) {
      let games;
      try { games = readEvent(lg, e); } catch { continue; }
      for (const g of games) this.see(g, gap, now);
    }
    this.polled[lg] = now;
    this.info[lg] = { em: new Date(now).toISOString(), ms: now - t0, jogos: events.length, aoVivo: events.filter((e) => (e.status?.type?.state || e.status) === "in").length };
    if (gap || now - this.savedPolled > 60e3) {
      this.put("polled", this.polled);
      this.savedPolled = now;
      this.clean(now);
    }
  }

  see(g, gap, now) {
    const key = `${g.lg}:${g.id}`;
    const prev = this.games.get(key);
    if (prev && isBackwards(prev, g)) {
      if (!this.back.has(key)) this.back.set(key, now);
      if (now - this.back.get(key) < CONFIRM) return;
    }
    this.back.delete(key);
    let news = prev ? diff(prev, g) : [];
    if (gap) news = news.filter((n) => n.type === "final" ? prev.state === "in" : n.type === "soon" || (n.type === "start" && now - Date.parse(g.date) < 10 * 60e3));
    this.games.set(key, g);
    const same = LEAGUES[g.lg].read ? JSON.stringify(prev) === JSON.stringify(g) : prev && prev.state === g.state && prev.off === g.off && prev.date === g.date && String(prev.tags) === String(g.tags) && prev.soon === g.soon && prev.ended === g.ended && prev.afterTd === g.afterTd && prev.close === g.close && (!LEAGUES[g.lg].score || prev.teams.every((t, i) => t.score === g.teams[i].score));
    // o relógio muda a cada consulta e não vale uma gravação; estado e placar, sim (na NBA, nem o placar: muda o jogo inteiro)
    if (!same) this.sql.exec("INSERT OR REPLACE INTO games VALUES (?, ?)", key, JSON.stringify(g));
    if (prev && prev.state !== "post" && g.state === "post" && !g.part) this.rotina.ended(now, g.lg);
    for (const n of news) this.notify(g, n, now);
  }

  notify(g, n, now) {
    const to = this.subs.filter((s) => this.wants(s, g, n.type, n.minor));
    if (!to.length) return;
    this.queue(to, n.type, this.message(n.title, n.body, gameHash(g), `${g.lg}-${g.id}-${n.key}`), `${g.lg}:${g.id}`, now);
  }

  queue(to, type, message, from, now) {
    // horário de silêncio: guarda para o Resumo da manhã. De um jogo, basta saber qual foi: o resumo mostra o resultado
    to = to.filter((s) => {
      if (type === "morning" || !inQuiet(s.hours, now)) return true;
      const { title, body, tag } = message.notification, game = GAME_TYPES.includes(type);
      this.sql.exec("INSERT OR IGNORE INTO held VALUES (?, ?, ?)", s.code, game ? from : tag, game ? "" : `${title}: ${body}`);
      return false;
    });
    if (!to.length) return;
    const { title, body } = message.notification;
    const entry = { t: now, em: new Date(now).toISOString(), de: from, aviso: `${title} | ${body}`, enviados: 0 };
    this.log = [entry, ...this.log].slice(0, 60);
    const push = (sub, m) => this.outbox.push({ sub, message: m, ttl: TTL[type], until: now + TTL[type] * 1e3, tries: 0, entry });
    for (const sub of to) {
      const p = this.person(sub);
      const once = `${this.personKey(sub)}|${message.notification.tag}`;
      if (this.counted.has(once)) { push(sub, message); continue; }
      if (!p.owner && p.used >= this.limit) continue;
      if (this.counted.size > 5000) this.counted.clear();
      this.counted.add(once);
      push(sub, message);
      const used = this.person(sub, { used: p.used + 1 }).used;
      if (!p.owner && used === this.limit) push(sub, this.message("Limite de avisos de hoje", `Você já recebeu ${used} avisos hoje. Eles voltam à meia-noite.`, "#/preferencias", `limite-${p.day}`));
    }
  }

  clean(now) {
    for (const [key, g] of this.games) if (now - Date.parse(g.date) > 3 * 86400e3) { this.games.delete(key); this.sql.exec("DELETE FROM games WHERE key = ?", key); }
  }
}

// Escolhas do aparelho, só o que é válido: { "nfl": ["final"], "nfl:26": ["start", "score"] }.
// A primeira versão mandava uma lista de times e uma de tipos.
function toRules(v, types) {
  const src = Array.isArray(v) ? Object.fromEntries(v.map((k) => [k, types])) : v && typeof v === "object" ? v : {};
  const out = {};
  for (const [k, l] of Object.entries(src).slice(0, 400)) {
    const ok = Array.isArray(l) ? TYPES.filter((t) => l.includes(t)) : [];
    if (ok.length && /^[a-z0-9]{2,8}(:[a-z]{0,3}\d{0,10})?$/.test(k) && Object.hasOwn(LEAGUES, k.split(":")[0])) out[k] = ok;
  }
  return out;
}

const gameHash = (g) => `#/jogo/${g.lg}/${g.page || g.id}`;
