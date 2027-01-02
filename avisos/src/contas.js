// Conta do Google: quem é a pessoa, e os favoritos, preferências e avisos dela, iguais em todos os aparelhos.
//
// O caminho do login:
// 1. O site cria um segredo, que fica só no aparelho, e abre /conta/entrar com o resumo (SHA-256) dele.
// 2. O Google devolve em /conta/volta um documento assinado, que é conferido aqui. Não existe senha nem chave para guardar.
// 3. O site reabre em #/entrar/<código de 6 números> e troca segredo + código por uma sessão.
// No app instalado, o iPhone pode abrir o Google numa janela que não enxerga o segredo. Nesse caso ela mostra o código, e a
// pessoa o digita no app. O segredo impede que um código visto por outra pessoa sirva para ela entrar.
import { DurableObject } from "cloudflare:workers";
import { json } from "./http.js";
import { Rewind } from "./recuperar.js";
import { seasonOf, maxAge, fetchWildCard, validPicks, cleanName } from "./bolao.js";
import { loadFantasy, replay, refusal, hide, checkup } from "./fantasy.js";

const CERTS = "https://www.googleapis.com/oauth2/v3/certs";
const LOGIN_TTL = 10 * 60e3; // tempo para digitar o código
const TRIES = 5;
const SESSION_TTL = 180 * 86400e3; // sem abrir o site
const MAX_USERS = 200; // o site é público, e isto impede estranhos de gastar o plano grátis
const MAX_SESSIONS = 20; // aparelhos por conta
const MAX_LEAGUES = 10; // ligas do fantasy por conta
const MAX_MEMBERS = 50;
const KEYS = /^(favs|favLigas|avisos|avisosHora|home|bar|sports|resumos|theme|units|odd(?:-[a-z]{2,8})?|ufcFicha|cur-[a-z0-9]{2,8})$/; // o que pode ser guardado (site/conta.js manda)
const MAX_VALUE = 40e3;
const PIC = /^https:\/\/[\w-]+\.googleusercontent\.com\/[^\s"'<>]{1,500}$/; // foto de perfil
const HASH = /^[\w-]{43}$/;

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const sha = async (s) => b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
// código para digitar, sem letras e números que se confundem (0/O, 1/I/L)
export function newCode(n) {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return [...crypto.getRandomValues(new Uint8Array(n))].map((x) => abc[x % abc.length]).join("");
}
export const cleanCode = (code) => String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));

export async function accounts(req, env, url) {
  const db = env.CONTAS.get(env.CONTAS.idFromName("unico"));
  const path = url.pathname.slice("/conta".length);
  const redirect = `${url.origin}/conta/volta`;
  const back = (to) => new Response(null, { status: 303, headers: { Location: `${env.SITE}#/entrar/${to}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  if (req.method === "GET" && !path) return json({ on: !!env.GOOGLE_CLIENT_ID });
  if (!env.GOOGLE_CLIENT_ID) return json({ error: "login desligado" }, 503);

  if (req.method === "GET" && path === "/entrar") {
    const id = url.searchParams.get("d") || "";
    if (!HASH.test(id)) return back("erro");
    const q = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: "id_token", response_mode: "form_post", scope: "openid email profile", state: id, nonce: id, prompt: "select_account", hl: "pt-BR" });
    return new Response(null, { status: 302, headers: { Location: `https://accounts.google.com/o/oauth2/v2/auth?${q}`, "Cache-Control": "no-store" } });
  }
  if (req.method !== "POST") return json({ error: "não existe" }, 404);
  const text = await req.text();
  if (text.length > 400e3) return json({ error: "grande demais" }, 413);

  if (path === "/volta") {
    const f = new URLSearchParams(text);
    if (f.get("error")) return back("cancelado");
    try {
      const id = f.get("state") || "";
      if (!HASH.test(id)) throw new Error("state");
      const code = await db.login(id, await readToken(f.get("id_token") || "", env.GOOGLE_CLIENT_ID, id));
      return back(code || "cheio");
    } catch (e) {
      console.log("login", String(e));
      return back("erro");
    }
  }
  let b;
  try { b = JSON.parse(text); } catch { return json({ error: "JSON inválido" }, 400); }
  if (path === "/pegar") {
    if (typeof b?.secret !== "string" || b.secret.length > 100) return json({ error: "pedido inválido" }, 400);
    const token = random();
    const user = await db.claim(await sha(b.secret), String(b.code || ""), await sha(token));
    return user ? json({ token, user }) : json({ error: "código errado ou vencido" }, 403);
  }
  if (!["/dados", "/bolao", "/fantasy", "/sair", "/apagar"].includes(path)) return json({ error: "não existe" }, 404);
  const session = typeof b?.token === "string" ? await sha(b.token) : "";
  const out = path === "/dados" ? await db.sync(session, b.set) : path === "/bolao" ? await db.bolao(session, b) : path === "/fantasy" ? await db.fantasy(session, b) : path === "/sair" ? await db.leave(session) : await db.erase(session);
  if (path === "/apagar" && out) { await env.VIGIA.get(env.VIGIA.idFromName("unico")).forget(out.id); return json({}); }
  return out ? json(out) : json({ error: "sessão encerrada" }, 401);
}

// Para os avisos: id da conta de uma sessão do site; "" se não vale; undefined se não deu para conferir agora.
export async function accountOf(env, token) {
  if (typeof token !== "string" || !token) return "";
  try { return (await env.CONTAS.get(env.CONTAS.idFromName("unico")).who(await sha(token)))?.id || ""; } catch (e) { console.log("conta", String(e)); }
}

// Confere a assinatura do Google e devolve a pessoa.
let certs = { at: 0, keys: [] };
async function readToken(token, clientId, nonce) {
  const [h, p, s] = token.split(".");
  const read = (x) => JSON.parse(new TextDecoder().decode(unb64(x)));
  const { alg, kid } = read(h);
  if (alg !== "RS256") throw new Error("algoritmo");
  // o Google troca as chaves de tempos em tempos: chave desconhecida busca de novo, no máximo uma vez por minuto
  const age = Date.now() - certs.at;
  if (age > 3600e3 || (age > 60e3 && !certs.keys.some((k) => k.kid === kid))) {
    const r = await fetch(CERTS, { signal: AbortSignal.timeout(8e3) });
    if (!r.ok) throw new Error(`chaves do Google: HTTP ${r.status}`);
    certs = { at: Date.now(), keys: (await r.json()).keys };
  }
  const jwk = certs.keys.find((k) => k.kid === kid);
  if (!jwk) throw new Error("chave desconhecida");
  const rsa = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e }, rsa, false, ["verify"]);
  if (!await crypto.subtle.verify(rsa, key, unb64(s), new TextEncoder().encode(`${h}.${p}`))) throw new Error("assinatura");
  const c = read(p);
  if (!["https://accounts.google.com", "accounts.google.com"].includes(c.iss) || c.aud !== clientId || c.nonce !== nonce || !(c.exp * 1000 > Date.now()) || !c.sub) throw new Error("documento de outro login");
  return { id: String(c.sub), email: String(c.email || ""), name: String(c.name || c.email || "").slice(0, 100), pic: PIC.test(c.picture) ? c.picture : null };
}

export class Contas extends Rewind(DurableObject) {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT, name TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS data (user TEXT, k TEXT, v TEXT, PRIMARY KEY (user, k));
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user TEXT, seen INTEGER);
      CREATE TABLE IF NOT EXISTS logins (id TEXT PRIMARY KEY, user TEXT, code TEXT, tries INTEGER, at INTEGER);
      CREATE TABLE IF NOT EXISTS bolao (id INTEGER PRIMARY KEY, user TEXT, season INTEGER, name TEXT, picks TEXT, UNIQUE (user, season));
      CREATE TABLE IF NOT EXISTS bolao_info (season INTEGER PRIMARY KEY, json TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS fantasy (user TEXT, ed TEXT, k TEXT, json TEXT, PRIMARY KEY (user, ed, k));
      CREATE TABLE IF NOT EXISTS fantasy_names (id INTEGER PRIMARY KEY, user TEXT UNIQUE, name TEXT);
      CREATE TABLE IF NOT EXISTS fantasy_leagues (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, name TEXT);
      CREATE TABLE IF NOT EXISTS fantasy_members (league INTEGER, user TEXT, PRIMARY KEY (league, user));`);
    if (!this.one("SELECT 1 FROM pragma_table_info('users') WHERE name = 'pic'")) this.sql.exec("ALTER TABLE users ADD COLUMN pic TEXT"); // contas de antes da foto
  }
  one(q, ...a) { return [...this.sql.exec(q, ...a)][0]; }

  // o Google confirmou: guarda a pessoa e devolve o código; null se não cabe mais gente
  login(id, u) {
    const now = Date.now();
    this.sql.exec("DELETE FROM logins WHERE at < ?", now - LOGIN_TTL);
    this.sql.exec("DELETE FROM sessions WHERE seen < ?", now - SESSION_TTL);
    if (!this.one("SELECT id FROM users WHERE id = ?", u.id) && this.one("SELECT COUNT(*) AS n FROM users").n >= MAX_USERS) return null;
    this.sql.exec("INSERT INTO users (id, email, name, at, pic) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET email = excluded.email, name = excluded.name, pic = excluded.pic", u.id, u.email, u.name, now, u.pic);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, "0");
    this.sql.exec("INSERT OR REPLACE INTO logins VALUES (?, ?, ?, 0, ?)", id, u.id, code, now);
    return code;
  }

  claim(id, code, hash) {
    const l = this.one("SELECT * FROM logins WHERE id = ?", id);
    if (!l) return null;
    const ok = l.code === code && Date.now() - l.at < LOGIN_TTL;
    // código certo ou tentativas demais: este login acabou
    if (ok || l.tries + 1 >= TRIES) this.sql.exec("DELETE FROM logins WHERE id = ?", id);
    else this.sql.exec("UPDATE logins SET tries = tries + 1 WHERE id = ?", id);
    const user = ok && this.user(l.user);
    if (!user) return null;
    this.sql.exec("INSERT INTO sessions VALUES (?, ?, ?)", hash, l.user, Date.now());
    this.sql.exec("DELETE FROM sessions WHERE user = ?1 AND hash NOT IN (SELECT hash FROM sessions WHERE user = ?1 ORDER BY seen DESC, rowid DESC LIMIT ?2)", l.user, MAX_SESSIONS);
    return user;
  }

  user(id) {
    const u = this.one("SELECT id, email, name, pic FROM users WHERE id = ?", id);
    if (u && !u.pic) delete u.pic;
    return u || null;
  }

  // de quem é a sessão; null se não vale mais
  who(hash) {
    const s = this.one("SELECT * FROM sessions WHERE hash = ?", hash);
    const now = Date.now();
    if (!s || now - s.seen > SESSION_TTL) return null;
    if (now - s.seen > 86400e3) this.sql.exec("UPDATE sessions SET seen = ? WHERE hash = ?", now, hash);
    return this.user(s.user);
  }

  // grava o que mudou no aparelho (null apaga) e devolve tudo o que a conta tem
  sync(hash, set) {
    const user = this.who(hash);
    if (!user) return null;
    const read = () => Object.fromEntries([...this.sql.exec("SELECT k, v FROM data WHERE user = ?", user.id)].map((r) => [r.k, r.v]));
    let data = read();
    for (const [k, v] of Object.entries(set && typeof set === "object" ? set : {})) {
      if (!KEYS.test(k) || (data[k] ?? null) === v) continue;
      if (v === null) this.sql.exec("DELETE FROM data WHERE user = ? AND k = ?", user.id, k);
      else if (typeof v === "string" && v.length <= MAX_VALUE && (k in data || Object.keys(data).length < 40)) this.sql.exec("INSERT OR REPLACE INTO data VALUES (?, ?, ?)", user.id, k, v);
      data = read();
    }
    return { user, data };
  }

  // jogos do Wild Card e hora de fechar; sem resposta da ESPN, vale a última que veio
  async wildCard(season) {
    const old = this.one("SELECT * FROM bolao_info WHERE season = ?", season);
    const info = old && JSON.parse(old.json), now = Date.now();
    if (old && now - old.at < maxAge(info, now)) return info;
    try {
      const fresh = await fetchWildCard(season) || info;
      this.sql.exec("INSERT OR REPLACE INTO bolao_info VALUES (?, ?, ?)", season, JSON.stringify(fresh || null), now);
      return fresh;
    } catch (e) { console.log("bolao", String(e)); return info; }
  }

  // palpites dos playoffs: grava os da pessoa, se ainda dá tempo, e devolve quem está no ranking
  async bolao(hash, { picks, name }) {
    if (!this.who(hash)) return null;
    const season = seasonOf(Date.now()), info = await this.wildCard(season);
    const user = this.who(hash); // a conta pode ter sido apagada durante a espera
    if (!user) return null;
    const closed = !!info && (info.started || Date.now() >= info.lock);
    let refused = false;
    if (picks !== undefined) {
      if (info && !closed && validPicks(picks, info.games)) {
        this.sql.exec("INSERT INTO bolao (user, season, name, picks) VALUES (?, ?, ?, ?) ON CONFLICT (user, season) DO UPDATE SET picks = excluded.picks", user.id, season, cleanName(user.name.split(" ")[0]) || "Sem nome", JSON.stringify(picks));
      } else refused = true;
    }
    if (typeof name === "string" && cleanName(name)) this.sql.exec("UPDATE bolao SET name = ? WHERE user = ? AND season = ?", cleanName(name), user.id, season);
    const players = [...this.sql.exec("SELECT * FROM bolao WHERE season = ? ORDER BY id", season)].map((r) => {
      const p = JSON.parse(r.picks), me = r.user === user.id;
      return { id: r.id, name: r.name, n: p.flat().length, ...(me && { me }), ...((me || closed) && { picks: p }) };
    }).filter((p) => p.n || p.me);
    return { season, open: !!info && !closed, closed, lock: info?.lock, tbd: info?.tbd, games: info?.games, refused, players };
  }

  // fantasy: grava o time da rodada aberta, se a mudança vale, e devolve os times de cada edição da temporada
  async fantasy(hash, { team, cap, name, league }) {
    if (!this.who(hash)) return null;
    const { data, cur, locks } = await loadFantasy(this.env.SITE);
    const user = this.who(hash); // a conta pode ter sido apagada durante a espera
    if (!user) return null;
    const now = Date.now(), key = (ed) => `${data.season}-${ed}`, open = !!cur?.ed;
    const saved = (id, ed) => Object.fromEntries([...this.sql.exec("SELECT k, json FROM fantasy WHERE user = ? AND ed = ?", id, key(ed))].map((r) => [r.k, JSON.parse(r.json)]));
    let refused = "";
    if (team !== undefined) {
      const mine = open && replay(data, cur.ed, saved(user.id, cur.ed));
      refused = open ? refusal(data, cur, locks, now, mine.rounds[cur.k], { team, cap }, mine.wallet) : "fechado";
      if (!refused) {
        this.fantasyName(user);
        this.sql.exec("INSERT OR REPLACE INTO fantasy VALUES (?, ?, ?, ?)", user.id, key(cur.ed), cur.k, JSON.stringify({ team, cap }));
      }
    }
    let joined;
    if (league && typeof league === "object") ({ refused = "", joined } = this.league(user, league));
    if (typeof name === "string" && cleanName(name)) this.sql.exec("UPDATE fantasy_names SET name = ? WHERE user = ?", cleanName(name), user.id);
    const names = [...this.sql.exec("SELECT * FROM fantasy_names ORDER BY id")];
    const eds = [...new Set(data.rounds.map((r) => r.ed).filter(Boolean))].map((ed) => ({ ed, players: names.flatMap((n) => {
      const me = n.user === user.id, { rounds, wallet } = replay(data, ed, saved(n.user, ed));
      if (!Object.keys(rounds).length) return [];
      if (open && !me && rounds[cur.k]) rounds[cur.k] = hide(rounds[cur.k], data, locks, now);
      return [{ id: n.id, name: n.name, wallet, rounds, ...(me && { me }) }];
    }) }));
    const leagues = [...this.sql.exec("SELECT l.* FROM fantasy_leagues l JOIN fantasy_members m ON m.league = l.id WHERE m.user = ? ORDER BY l.id", user.id)]
      .map((l) => ({ ...l, members: [...this.sql.exec("SELECT n.id, n.name FROM fantasy_members m JOIN fantasy_names n ON n.user = m.user WHERE m.league = ? ORDER BY n.id", l.id)] }));
    return { k: cur?.k, ed: cur?.ed, open, locks, refused, eds, leagues, joined };
  }
  fantasyName(user) { this.sql.exec("INSERT INTO fantasy_names (user, name) VALUES (?, ?) ON CONFLICT (user) DO NOTHING", user.id, cleanName(user.name.split(" ")[0]) || "Sem nome"); }

  // ligas do fantasy: { create: nome }, { join: código } ou { leave: id }; devolve { refused } ou { joined: id }
  league(user, { create, join, leave }) {
    if (leave !== undefined) { this.leaveLeagues(user.id, Number(leave) || 0); return {}; }
    const name = cleanName(create), code = cleanCode(join);
    let l = create === undefined ? this.one("SELECT * FROM fantasy_leagues WHERE code = ?", code) : null;
    if (create === undefined ? !l : !name) return { refused: create === undefined ? "codigo" : "nome" };
    if (l && this.one("SELECT 1 FROM fantasy_members WHERE league = ? AND user = ?", l.id, user.id)) return { joined: l.id };
    if (this.one("SELECT COUNT(*) AS n FROM fantasy_members WHERE user = ?", user.id).n >= MAX_LEAGUES) return { refused: "ligas" };
    if (l && this.one("SELECT COUNT(*) AS n FROM fantasy_members WHERE league = ?", l.id).n >= MAX_MEMBERS) return { refused: "cheia" };
    l ||= this.one("INSERT INTO fantasy_leagues (code, name) VALUES (?, ?) RETURNING *", newCode(6), name);
    this.fantasyName(user);
    this.sql.exec("INSERT INTO fantasy_members VALUES (?, ?)", l.id, user.id);
    return { joined: l.id };
  }
  // sai de uma liga ou, sem o id, de todas; a que fica vazia some
  leaveLeagues(user, id = null) {
    this.sql.exec("DELETE FROM fantasy_members WHERE user = ?1 AND (?2 IS NULL OR league = ?2)", user, id);
    this.sql.exec("DELETE FROM fantasy_leagues WHERE id NOT IN (SELECT league FROM fantasy_members)");
  }

  // para o aviso de fechamento: a rodada aberta, a hora da primeira trava e o que falta no time de cada conta; null sem rodada aberta
  async fantasyCheck(users) {
    const { data, cur, locks } = await loadFantasy(this.env.SITE);
    if (!cur?.ed || !Object.keys(locks).length) return null;
    return { key: `${data.season}-${cur.k}`, at: Math.min(...Object.values(locks)), todo: Object.fromEntries(users.map((id) => {
      const saved = Object.fromEntries([...this.sql.exec("SELECT k, json FROM fantasy WHERE user = ? AND ed = ?", id, `${data.season}-${cur.ed}`)].map((r) => [r.k, JSON.parse(r.json)]));
      return [id, checkup(data, replay(data, cur.ed, saved).rounds[cur.k], locks)];
    })) };
  }

  leave(hash) { this.sql.exec("DELETE FROM sessions WHERE hash = ?", hash); return {}; }

  erase(hash) {
    const user = this.who(hash);
    if (!user) return null;
    this.leaveLeagues(user.id);
    for (const t of ["data", "bolao", "fantasy", "fantasy_names", "sessions", "logins"]) this.sql.exec(`DELETE FROM ${t} WHERE user = ?`, user.id);
    this.sql.exec("DELETE FROM users WHERE id = ?", user.id);
    return { id: user.id };
  }
}
