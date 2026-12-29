// Aviso de fechamento do fantasy: o Worker inteiro, com o relógio adiantado e uma conta de mentira.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";
import * as ece from "http_ece";

const br = (s) => Date.parse(`${s}-03:00`);
const SITE = "https://joaosucci.github.io/nfl-college-tracker/";

test("avisa uma vez, 2 h antes da primeira trava, só quem ligou e tem conta", { timeout: 60e3 }, async (t) => {
  const src = fileURLToPath(new URL("../src/worker.js", import.meta.url));
  const { outputFiles } = await build({
    stdin: { resolveDir: fileURLToPath(new URL(".", import.meta.url)), contents: `
      import app, { Vigia as V, Contas as C } from ${JSON.stringify(src)};
      let skew = 0; const real = Date.now; Date.now = () => real() + skew;
      export class Vigia extends V {
        constructor(ctx, env) { const set = ctx.storage.setAlarm.bind(ctx.storage); ctx.storage.setAlarm = (t) => set(t - skew); super(ctx, env); }
        async clock(t) { skew = t - real(); await this.ctx.storage.setAlarm(Date.now()); }
      }
      export class Contas extends C { who() { return { id: "u1" }; } }
      export default { async fetch(req, env, ctx) {
        const u = new URL(req.url);
        if (u.pathname === "/relogio") { await env.VIGIA.get(env.VIGIA.idFromName("unico")).clock(+u.searchParams.get("t")); return new Response("ok"); }
        return app.fetch(req, env, ctx);
      } };` },
    bundle: true, format: "esm", external: ["cloudflare:workers"], write: false,
  });
  const inbox = [], phones = {}, asked = [];
  const phone = (name) => { const ec = crypto.createECDH("prime256v1"); const pub = ec.generateKeys(); const auth = crypto.randomBytes(16); phones[name] = { ec, auth }; return { endpoint: `https://web.push.apple.com/${name}`, keys: { p256dh: pub.toString("base64url"), auth: auth.toString("base64url") } }; };
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: outputFiles[0].text, compatibilityDate: "2026-12-01", bindings: { SITE },
    durableObjects: { VIGIA: { className: "Vigia", useSQLite: true }, CONTAS: { className: "Contas", useSQLite: true } },
    async outboundService(req) {
      if (req.url.startsWith(`${SITE}data/fantasy-nfl.json`)) return Response.json({ season: 2026, players: {}, rules: { budget: 100, minBudget: 100, slots: ["QB"], price: { min: {} } }, rounds: [{ k: "2-17", ed: "teste", price: {}, games: {} }] });
      if (req.url.includes("espn.com")) { asked.push(req.url); return Response.json({ events: [["2027-01-01T01:15Z", "1", "2"], ["2027-01-03T18:00Z", "3", "4"]].map(([date, ...ids]) => ({ date, status: { type: { state: "pre" } }, competitions: [{ competitors: ids.map((id) => ({ team: { id } })) }] })) }); }
      const name = new URL(req.url).pathname.slice(1), p = phones[name];
      inbox.push({ to: name, ...JSON.parse(ece.decrypt(Buffer.from(await req.arrayBuffer()), { version: "aes128gcm", privateKey: p.ec, authSecret: p.auth }).toString()).notification });
      return new Response(null, { status: 201 });
    },
  }));
  t.after(() => mf.dispose());
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const clock = async (s) => { await mf.dispatchFetch(`http://x/relogio?t=${br(s)}`); await wait(1000); };
  const sync = (name, hora, conta) => mf.dispatchFetch("http://x/sync", { method: "POST", body: JSON.stringify({ sub: phone(name), rules: {}, hora, conta }) });
  const got = () => inbox.splice(0).map((n) => `${n.to}: ${n.title} | ${n.body} | ${n.navigate}`);

  await clock("2026-12-31T19:00:00");
  await sync("ligou", { fantasy: true }, "sessao");
  await sync("desligado", { fantasy: false }, "sessao");
  await sync("sem-conta", { fantasy: true }, "");
  await wait(500);
  await clock("2026-12-31T20:14:00");
  assert.deepEqual(got(), []);
  await clock("2026-12-31T20:15:30");
  assert.deepEqual(got(), [`ligou: Fantasy: o primeiro jogo começa às 22:15 | Você ainda não montou o time. | ${SITE}#/nfl/fantasy`]);
  const n = asked.length;
  await clock("2026-12-31T20:17:00");
  await clock("2026-12-31T21:20:00");
  assert.deepEqual(got(), []);
  assert.ok(asked.length <= n + 1, "consulta no máximo de hora em hora");
});
