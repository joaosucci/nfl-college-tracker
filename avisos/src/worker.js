// Avisos dos jogos no celular. Um único objeto (Vigia) guarda os aparelhos inscritos, confere o placar da ESPN
// a cada 5 s enquanto houver jogo de um time favorito de alguém, e manda o aviso. Sem jogo, acorda uma vez por hora.
import { DurableObject } from "cloudflare:workers";
import { LEAGUES } from "./leagues.js";
import { readGame, diff, isBackwards } from "./games.js";
import { newVapid, vapidToken, pushHost, send } from "./push.js";

const FAST = 5e3; // com jogo
const SLOW = 3600e3; // sem jogo: confere a agenda
const EARLY = 3 * 60e3; // começa a vigiar antes do horário marcado
const LATE = 4 * 3600e3; // jogo atrasado: até quando insistir
const GAP = 5 * 60e3; // sem consultar há mais que isso, pontos antigos não viram aviso
const CONFIRM = 20e3; // placar que diminui só vale se continuar assim
const MAX_SUBS = 500;
const MAX_SENDS = 40; // o plano grátis permite 50 chamadas externas por vez, contando a ESPN
const TYPES = ["start", "score", "final"];
const TTL = { start: 600, score: 900, final: 4 * 3600, test: 300 };
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "content-type", "Access-Control-Max-Age": "86400" };
const json = (o, status = 200) => Response.json(o, { status, headers: { ...CORS, "Cache-Control": "no-store" } });

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const path = new URL(req.url).pathname;
    const vigia = env.VIGIA.get(env.VIGIA.idFromName("unico"));
    try {
      if (req.method === "GET" && path === "/chave") return json({ key: await vigia.key() });
      if (req.method === "GET" && path === "/status") return json(await vigia.status());
      if (req.method !== "POST" || !["/sync", "/sair", "/teste", "/simular"].includes(path)) return json({ error: "não existe" }, 404);
      const text = await req.text();
      if (text.length > 60e3) return json({ error: "grande demais" }, 413);
      let body;
      try { body = JSON.parse(text); } catch { return json({ error: "JSON inválido" }, 400); }
      const [status, out] = await vigia.post(path, body, req.headers.get("CF-Connecting-IP") || "");
      return json(out, status);
    } catch (e) {
      console.error(e);
      return json({ error: "erro" }, 500);
    }
  },
};

export class Vigia extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS subs (endpoint TEXT PRIMARY KEY, keys TEXT, favs TEXT, types TEXT, code TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS games (key TEXT PRIMARY KEY, json TEXT);
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);`);
    this.subs = [...this.sql.exec("SELECT * FROM subs")].map((s) => ({ ...s, keys: JSON.parse(s.keys), favs: new Set(JSON.parse(s.favs)), types: JSON.parse(s.types) }));
    this.games = new Map([...this.sql.exec("SELECT * FROM games")].map((r) => [r.key, JSON.parse(r.json)]));
    this.polled = this.get("polled") || {}; // liga -> última consulta que deu certo
    this.savedPolled = Date.now();
    this.log = this.get("log") || [];
    this.info = {}; // liga -> última resposta da ESPN, para /status
    this.outbox = [];
    this.hits = new Map(); // limite de uso, só na memória
    this.back = new Map(); // jogo -> desde quando o placar está menor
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
    if (this.subs.length && (!alarm || alarm < Date.now() - 60e3)) await this.ctx.storage.setAlarm(alarm = Date.now());
    return { agora: new Date().toISOString(), aparelhos: this.subs.length, proxima: alarm && new Date(alarm).toISOString(), ligas: this.info, avisos: this.log };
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

  async post(path, b, ip) {
    if (path === "/simular") return this.simulate(b);
    const endpoint = b?.sub?.endpoint;
    if (typeof endpoint !== "string" || endpoint.length > 1000 || !pushHost(endpoint)) return [400, { error: "inscrição inválida" }];
    const old = this.subs.find((s) => s.endpoint === endpoint);
    if (path === "/sair") { if (old) this.drop(old); return [200, {}]; }
    if (path === "/teste") {
      if (!old) return [404, { error: "aparelho não inscrito" }];
      if (!this.allow(old.code, 30, 600e3)) return [429, { error: "muitos testes" }];
      const status = await this.deliver(old, this.message("Sport Stats", "Os avisos estão funcionando.", "#/jogos", `teste-${Date.now()}`), TTL.test);
      return [200, { status }];
    }
    // /sync: inscreve ou atualiza times e tipos
    const { p256dh, auth } = b.sub.keys || {};
    if (!/^[\w-]{87}=?$/.test(p256dh || "") || !/^[\w-]{22}=*$/.test(auth || "")) return [400, { error: "inscrição inválida" }];
    if (!old && (this.subs.length >= MAX_SUBS || !this.allow(`ip:${ip}`, 10, 3600e3))) return [429, { error: "limite de aparelhos" }];
    const favs = (Array.isArray(b.favs) ? b.favs : []).filter((f) => typeof f === "string" && /^[a-z0-9]{2,8}:\d{1,9}$/.test(f)).slice(0, 300);
    const types = TYPES.filter((t) => b.types?.includes?.(t));
    const s = { endpoint, keys: { p256dh, auth }, favs: new Set(favs), types, at: Date.now(), code: old?.code || newCode() };
    this.sql.exec("INSERT OR REPLACE INTO subs VALUES (?, ?, ?, ?, ?, ?)", endpoint, JSON.stringify(s.keys), JSON.stringify(favs), JSON.stringify(types), s.code, s.at);
    if (old) this.subs[this.subs.indexOf(old)] = s; else this.subs.push(s);
    // a escolha pode ter mudado a agenda: refaz a conta já
    await this.ctx.storage.setAlarm(Date.now());
    return [200, { code: s.code }];
  }

  drop(s) {
    this.sql.exec("DELETE FROM subs WHERE endpoint = ?", s.endpoint);
    this.subs = this.subs.filter((x) => x.endpoint !== s.endpoint);
  }

  // Painel de simulação: compara dois eventos no formato da ESPN e avisa só o aparelho dono do código.
  async simulate(b) {
    const code = String(b?.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const s = code && this.subs.find((x) => x.code === code);
    if (!s) return [403, { error: "código errado" }];
    let prev, g, news;
    try {
      if (!Object.hasOwn(LEAGUES, b.lg)) throw new Error("liga");
      prev = readGame(b.lg, b.prev);
      g = readGame(b.lg, b.event);
      news = diff(prev, g);
    } catch { return [400, { error: "evento inválido" }]; }
    const notices = [];
    for (const n of news) {
      if (!this.allow(code, 30, 600e3)) return [429, { error: "muitos envios", notices }];
      const title = `Simulação · ${n.title}`;
      notices.push({ title, body: n.body, status: await this.deliver(s, this.message(title, n.body, `#/jogo/${g.lg}/${g.id}`, `sim-${Date.now()}`), TTL.test) });
    }
    return [200, { notices }];
  }

  // ---------------------------------------------------------------- envio
  // Formato "declarativo" da Apple: o iPhone mostra o aviso mesmo se o service worker falhar. O sw.js lê os mesmos campos.
  message(title, body, hash, tag) {
    return { web_push: 8030, notification: { title: title.slice(0, 120), body: body.slice(0, 240), lang: "pt-BR", tag, navigate: this.env.SITE + hash, silent: false } };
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

  async deliver(s, message, ttl) {
    try {
      const status = await send(s, message, ttl, await this.vapid(), await this.token(pushHost(s.endpoint)));
      if (status === 404 || status === 410) this.drop(s); // desinstalou ou bloqueou
      return status;
    } catch (e) { console.log("envio", String(e)); return 0; }
  }

  async flush() {
    const now = Date.now();
    const jobs = this.outbox.filter((j) => j.until > now && this.subs.some((s) => s.endpoint === j.sub.endpoint));
    this.outbox = jobs.splice(MAX_SENDS);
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
  watched(g) { return g.teams.some((t) => this.subs.some((s) => s.types.length && s.favs.has(`${g.lg}:${t.id}`))); }
  isOn(g, now) {
    if (g.off || g.state === "post") return false;
    const start = Date.parse(g.date);
    return g.state === "in" ? now - start < 12 * 3600e3 : now > start - EARLY && now < start + LATE;
  }

  async alarm() {
    const now = Date.now();
    // marca a próxima antes de tudo: se algo falhar no meio, a vigia continua
    await this.ctx.storage.setAlarm(now + FAST);
    const leagues = Object.keys(LEAGUES).filter((lg) => this.subs.some((s) => s.types.length && [...s.favs].some((f) => f.startsWith(`${lg}:`))));
    const live = new Set([...this.games.values()].filter((g) => this.isOn(g, now) && this.watched(g)).map((g) => g.lg));
    await Promise.all(leagues.filter((lg) => live.has(lg) || now - (this.polled[lg] || 0) >= SLOW).map((lg) => this.poll(lg)));
    await this.flush();
    if (!leagues.length) return this.ctx.storage.deleteAlarm();
    // próxima: em 5 s com jogo; senão, pouco antes do próximo jogo ou em uma hora
    const mine = [...this.games.values()].filter((g) => leagues.includes(g.lg) && this.watched(g));
    if (this.outbox.length || mine.some((g) => this.isOn(g, Date.now()))) return;
    const starts = mine.filter((g) => g.state === "pre" && !g.off).map((g) => Date.parse(g.date) - EARLY + 1).filter((t) => t > now);
    // liga que falhou tenta de novo em 1 minuto
    const checks = leagues.map((lg) => Math.max((this.polled[lg] || 0) + SLOW, now + 60e3));
    await this.ctx.storage.setAlarm(Math.max(Math.min(...starts, ...checks), Date.now() + FAST));
  }

  async poll(lg) {
    const t0 = Date.now();
    let events;
    try {
      const r = await fetch(this.env[`URL_${lg}`] || LEAGUES[lg].url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8e3) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      events = (await r.json()).events;
      if (!Array.isArray(events)) throw new Error("sem jogos na resposta");
    } catch (e) {
      this.info[lg] = { ...this.info[lg], erro: String(e.message || e), erroEm: new Date().toISOString() };
      return;
    }
    const now = Date.now();
    const gap = now - (this.polled[lg] || 0) > GAP;
    for (const e of events) {
      let g;
      try { g = readGame(lg, e); if (g.teams.length !== 2) continue; } catch { continue; }
      this.see(g, gap, now);
    }
    this.polled[lg] = now;
    this.info[lg] = { em: new Date(now).toISOString(), ms: now - t0, jogos: events.length, aoVivo: events.filter((e) => e.status?.type?.state === "in").length };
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
    if (gap) news = news.filter((n) => n.type === "final" ? prev.state === "in" : n.type === "start" && now - Date.parse(g.date) < 10 * 60e3);
    this.games.set(key, g);
    const same = prev && prev.state === g.state && prev.off === g.off && prev.date === g.date && prev.afterTd === g.afterTd && prev.teams.every((t, i) => t.score === g.teams[i].score);
    // o relógio muda a cada consulta e não vale uma gravação; estado e placar, sim
    if (!same) this.sql.exec("INSERT OR REPLACE INTO games VALUES (?, ?)", key, JSON.stringify(g));
    for (const n of news) this.notify(g, n, now);
  }

  notify(g, n, now) {
    const to = this.subs.filter((s) => s.types.includes(n.type) && g.teams.some((t) => s.favs.has(`${g.lg}:${t.id}`)));
    if (!to.length) return;
    const entry = { t: now, em: new Date(now).toISOString(), jogo: `${g.lg}:${g.id}`, aviso: `${n.title} | ${n.body}`, enviados: 0 };
    this.log = [entry, ...this.log].slice(0, 60);
    const message = this.message(n.title, n.body, `#/jogo/${g.lg}/${g.id}`, `${g.lg}-${g.id}-${n.key}`);
    for (const sub of to) this.outbox.push({ sub, message, ttl: TTL[n.type], until: now + TTL[n.type] * 1e3, tries: 0, entry });
  }

  clean(now) {
    for (const [key, g] of this.games) if (now - Date.parse(g.date) > 3 * 86400e3) { this.games.delete(key); this.sql.exec("DELETE FROM games WHERE key = ?", key); }
  }
}

function newCode() {
  // sem letras e números que se confundem (0/O, 1/I/L)
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return [...crypto.getRandomValues(new Uint8Array(10))].map((x) => abc[x % abc.length]).join("");
}
