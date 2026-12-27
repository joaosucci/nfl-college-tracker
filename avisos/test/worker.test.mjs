// O Worker inteiro no simulador oficial do Cloudflare, com ESPN e Apple de mentira. O aviso é decifrado como o iPhone faz.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";
import * as ece from "http_ece";
import { event } from "./fake.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15e3) => { for (const t = Date.now(); Date.now() - t < ms; await wait(100)) if (f()) return; assert.fail("tempo esgotado"); };

test("inscreve, vigia, avisa só quem escolheu e simula", { timeout: 90e3 }, async (t) => {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL("../src/worker.js", import.meta.url))], bundle: true, format: "esm", external: ["cloudflare:workers"], write: false });
  let now = event("pre", 0, 0), gone = false, articles = [], moves = [];
  const inbox = [];
  const phone = (name) => { const ec = crypto.createECDH("prime256v1"); const pub = ec.generateKeys(); const auth = crypto.randomBytes(16); return { ec, auth, sub: { endpoint: `https://web.push.apple.com/${name}`, keys: { p256dh: pub.toString("base64url"), auth: auth.toString("base64url") } } }; };
  const phones = { fan: phone("fan"), other: phone("other"), league: phone("league") };
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: outputFiles[0].text, compatibilityDate: "2026-12-01", bindings: { FEED_MS: 1000, OWNER_CODE: "SEGREDO123", DAILY_LIMIT: "5", SITE: "https://joaosucci.github.io/nfl-college-tracker/" },
    durableObjects: { VIGIA: { className: "Vigia", useSQLite: true }, CONTAS: { className: "Contas", useSQLite: true } },
    async outboundService(req) {
      const u = new URL(req.url);
      if (u.hostname === "site.api.espn.com") return Response.json(u.pathname.endsWith("/news") ? { articles } : u.pathname.endsWith("/transactions") ? { transactions: moves } : { events: [now] });
      assert.equal(u.hostname, "web.push.apple.com");
      if (gone) return new Response("{}", { status: 410 });
      const p = phones[u.pathname.slice(1)];
      const [, jwt, k] = req.headers.get("authorization").match(/^vapid t=(.+), k=(.+)$/);
      const [h, b, s] = jwt.split(".");
      const raw = Buffer.from(k, "base64url");
      const key = crypto.createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") } });
      assert.ok(crypto.verify("sha256", Buffer.from(`${h}.${b}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")), "assinatura");
      const claims = JSON.parse(Buffer.from(b, "base64url"));
      assert.equal(claims.aud, "https://web.push.apple.com");
      assert.ok(claims.exp * 1000 < Date.now() + 86400e3);
      const text = ece.decrypt(Buffer.from(await req.arrayBuffer()), { version: "aes128gcm", privateKey: p.ec, authSecret: p.auth }).toString();
      inbox.push({ to: u.pathname.slice(1), ...JSON.parse(text).notification });
      return new Response(null, { status: 201 });
    },
  }));
  t.after(() => mf.dispose());
  const post = async (path, body) => { const r = await mf.dispatchFetch(`http://x${path}`, { method: "POST", body: JSON.stringify(body) }); return [r.status, await r.json()]; };

  assert.match((await (await mf.dispatchFetch("http://x/chave")).json()).key, /^B[\w-]{86}$/);
  assert.equal((await post("/sync", { sub: { ...phones.fan.sub, endpoint: "https://evil.com/x" } }))[0], 400);
  const all = ["soon", "start", "score", "quarter", "final"];
  const article = (id, teamId, headline) => ({ id, type: "HeadlineNews", published: new Date().toISOString(), headline, links: { web: { href: `https://www.espn.com/nfl/story/_/id/${id}` } }, categories: [{ type: "team", teamId, team: { shortDisplayName: "Time" } }] });
  const [st, { code }] = await post("/sync", { sub: phones.fan.sub, rules: { "nfl:26": all, "nfl": ["lixo"], "xyz": all } });
  assert.equal(st, 200);
  assert.equal((await post("/simular", { code, lg: "nfl", prev: event("in", 0, 0), event: event("in", 3, 0) }))[0], 403); // só o dono simula
  assert.equal((await post("/dono", { sub: phones.fan.sub, code: "CHUTE" }))[0], 403);
  assert.equal((await post("/dono", { sub: phones.fan.sub, code: "segredo123" }))[1].owner, true);
  await post("/sync", { sub: phones.other.sub, favs: ["nfl:1"], types: all });

  // formato antigo, de um site ainda aberto na versão anterior, e a liga inteira só com o placar final
  await post("/sync", { sub: phones.league.sub, rules: { nfl: ["final"], "nfl:26": ["final"] } });
  await until(() => true); await wait(500); // primeira consulta: só anota
  now = event("in", 0, 0);
  await until(() => inbox.length === 1);
  now = event("in", 6, 0, { text: "J.Cook left tackle for 1 yard, TOUCHDOWN." });
  await until(() => inbox.length === 2);
  now = event("in", 0, 0); // cópia velha: não pode repetir o touchdown
  await wait(5500);
  now = event("in", 7, 0);
  await wait(5500);
  now = event("post", 7, 0);
  await until(() => inbox.length === 4);
  assert.deepEqual(inbox.sort((x, y) => x.to.localeCompare(y.to)).map((n) => [n.to, n.title, n.body]), [
    ["fan", "Começou o jogo", "Seahawks x Eagles"],
    ["fan", "Touchdown: Seahawks", "SEA 6 x 0 PHI · 2º quarto · corrida de J. Cook, 1 jarda"],
    ["fan", "Final: vitória de Seahawks", "SEA 7 x 0 PHI"],
    ["league", "Final: vitória de Seahawks", "SEA 7 x 0 PHI"],
  ]);
  assert.equal(inbox[1].navigate, "https://joaosucci.github.io/nfl-college-tracker/#/jogo/nfl/1");

  // número no ícone: conta por aparelho e zera quando a pessoa abre o site
  const badges = (to) => inbox.filter((n) => n.to === to).map((n) => n.app_badge);
  assert.deepEqual([badges("fan"), badges("league")], [["1", "2", "3"], ["1"]]);
  assert.equal((await post("/visto", { sub: phones.league.sub }))[0], 200);

  // notícias e transferências: a primeira consulta só anota; depois, cada um recebe o que pediu
  inbox.length = 0;
  articles = [article(1, 26, "Antiga")];
  const tx = (id, description) => ({ date: new Date().toISOString(), description, team: { id, shortDisplayName: "Seahawks" } });
  moves = [tx("26", "Waived TE A.J. Um.")];
  await post("/sync", { sub: phones.fan.sub, rules: { "nfl:26": ["moves", "news"] } });
  await post("/sync", { sub: phones.league.sub, rules: { nfl: ["news"] } });
  await wait(1500);
  articles = [article(3, 1, "De outro time"), article(2, 26, "Do time"), ...articles];
  moves = [tx("26", "Waived TE A.J. Um. Signed WR B.J. Dois to the practice squad. Claimed K Tres Silva off waivers from Baltimore.")]; // a frase cresceu
  await until(() => inbox.length >= 4);
  await wait(6000); // não repete
  assert.deepEqual(inbox.map((n) => `${n.to}: ${n.body}`).sort(), ["fan: Contratou: K Tres Silva (waivers, ex-Baltimore)", "fan: Do time", "league: De outro time", "league: Do time"]);
  assert.deepEqual([badges("fan").sort(), badges("league").sort()], [["1", "2"], ["1", "2"]]);
  assert.equal(inbox.find((n) => n.body === "Do time").navigate, "https://www.espn.com/nfl/story/_/id/2");

  assert.equal((await post("/simular", { code: "ERRADO", lg: "nfl", prev: event("in", 0, 0), event: event("in", 3, 0) }))[0], 403);
  assert.equal((await post("/simular", { code, lg: "nfl", prev: {}, event: {} }))[0], 400);
  const [, sim] = await post("/simular", { code: code.toLowerCase(), lg: "nfl", prev: event("in", 0, 0), event: event("in", 3, 0) });
  assert.equal(sim.notices[0].status, 201);
  assert.equal(inbox.at(-1).title, "Simulação · Field goal: Seahawks");
  assert.equal(inbox.at(-1).app_badge, undefined); // teste e simulação não contam
  assert.equal((await post("/teste", { sub: phones.fan.sub }))[1].status, 201);

  // limite por dia: "league" já gastou 3 dos 5; no quinto chega o aviso do limite, e depois nada. O dono segue recebendo
  inbox.length = 0;
  await post("/sync", { sub: phones.fan.sub, rules: { "nfl:c9": ["news"], "nfl:26": ["news"] } });
  for (let i = 10; i < 13; i++) { articles = [article(i, 26, `N${i}`), ...articles]; await until(() => inbox.some((n) => n.to === "fan" && n.body === `N${i}`)); }
  await wait(1000);
  assert.deepEqual(inbox.filter((n) => n.to === "league").map((n) => n.title), ["Notícia · Time", "Notícia · Time", "Limite de avisos de hoje"]);
  // o iPhone trocou o endereço: com o código, continua o mesmo aparelho, com o mesmo uso
  const me = (await post("/sync", { sub: phones.league.sub, rules: {} }))[1];
  assert.equal(me.used, 5);
  assert.ok(!me.ownerCode);
  phones.new = phone("new");
  assert.deepEqual((await post("/sync", { sub: phones.new.sub, rules: {}, code: me.code }))[1], me);

  gone = true; // desinstalou: a inscrição some
  await post("/teste", { sub: phones.fan.sub });
  const s = await (await mf.dispatchFetch("http://x/status", { method: "POST", body: JSON.stringify({ code: "SEGREDO123" }) })).json();
  assert.equal(s.aparelhos, 2);
  assert.ok(!JSON.stringify(s).includes("push.apple.com") && !JSON.stringify(s).includes(code));
});
