// Horário de silêncio e Resumo da manhã: as contas de hora e, depois, o Worker inteiro com o relógio adiantado.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";
import * as ece from "http_ece";
import { event, game } from "./fake.mjs";
import { toHours, inQuiet, morningOf, nextMorning, morningText, yesterdayUrl, wantsMorning } from "../src/manha.js";

const br = (s) => Date.parse(`${s}-03:00`);

test("horas do silêncio e do resumo", () => {
  const night = toHours({ silencio: [0, 7], times: ["nfl:26", "xyz:1", "nfl:c8"] });
  assert.deepEqual(night, { manha: false, silencio: [0, 7], times: ["nfl:26"], fantasy: false });
  for (const bad of [null, {}, { silencio: [7, 7] }, { silencio: [0, 24] }, { silencio: "0" }]) assert.equal(toHours(bad).silencio, null);
  assert.ok(wantsMorning(night) && !wantsMorning(toHours({})));
  assert.deepEqual(["2026-12-22T23:59:59", "2026-12-23T00:00:00", "2026-12-23T06:59:59", "2026-12-23T07:00:00"].map((t) => inQuiet(night, br(t))), [false, true, true, false]);
  const late = toHours({ silencio: [22, 9] });
  assert.deepEqual(["2026-12-22T21:59:00", "2026-12-22T22:00:00", "2026-12-23T08:30:00", "2026-12-23T09:00:00"].map((t) => inQuiet(late, br(t))), [false, true, true, false]);
  assert.equal(morningOf(night, br("2026-12-23T01:00:00")), br("2026-12-23T08:00:00"));
  assert.equal(morningOf(late, br("2026-12-23T01:00:00")), br("2026-12-23T09:00:00"));
  assert.equal(nextMorning(night, "2026-12-22", br("2026-12-23T08:00:01")), br("2026-12-23T08:00:00")); // está na hora
  assert.equal(nextMorning(night, "2026-12-23", br("2026-12-23T08:01:00")), br("2026-12-24T08:00:00"));
  assert.equal(nextMorning(night, "2026-12-20", br("2026-12-23T15:00:00")), br("2026-12-24T08:00:00")); // passou da hora: só amanhã
  assert.match(yesterdayUrl("cfb", br("2026-12-23T08:00:00")), /groups=80&limit=300&dates=20261222$/);
});

test("texto do resumo", () => {
  assert.equal(morningText([game("pre", 0, 0)], []), "");
  assert.equal(morningText([game("post", 20, 17), game("in", 3, 0)], ["Notícia · Bills: A"]), "Seahawks 20 x 17 Eagles\nSeahawks 3 x 0 Eagles (em andamento)\nNotícia · Bills: A");
  assert.match(morningText(Array(10).fill(game("post", 1, 0)), Array(5).fill("n")), /\ne mais 2 jogos\nn\nn\nn\ne mais 2 novidades$/);
});

test("silencia de madrugada e manda um resumo só às 8h", { timeout: 60e3 }, async (t) => {
  // o mesmo Worker, com um relógio que o teste acerta
  const src = fileURLToPath(new URL("../src/worker.js", import.meta.url));
  const { outputFiles } = await build({
    stdin: { resolveDir: fileURLToPath(new URL(".", import.meta.url)), contents: `
      import app, { Vigia as V, Contas } from ${JSON.stringify(src)};
      let skew = 0; const real = Date.now; Date.now = () => real() + skew;
      export class Vigia extends V {
        constructor(ctx, env) { const set = ctx.storage.setAlarm.bind(ctx.storage); ctx.storage.setAlarm = (t) => set(t - skew); super(ctx, env); }
        async clock(t) { skew = t - real(); await this.ctx.storage.setAlarm(Date.now()); }
      }
      export { Contas };
      export default { async fetch(req, env, ctx) {
        const u = new URL(req.url);
        if (u.pathname === "/relogio") { await env.VIGIA.get(env.VIGIA.idFromName("unico")).clock(+u.searchParams.get("t")); return new Response("ok"); }
        return app.fetch(req, env, ctx);
      } };` },
    bundle: true, format: "esm", external: ["cloudflare:workers"], write: false,
  });
  const kick = "2026-12-23T03:00:00Z";
  let now = event("pre", 0, 0, { date: kick }), down = false;
  const inbox = [], asked = [], phones = {};
  const phone = (name) => { const ec = crypto.createECDH("prime256v1"); const pub = ec.generateKeys(); const auth = crypto.randomBytes(16); phones[name] = { ec, auth }; return { endpoint: `https://web.push.apple.com/${name}`, keys: { p256dh: pub.toString("base64url"), auth: auth.toString("base64url") } }; };
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: outputFiles[0].text, compatibilityDate: "2026-12-01", bindings: { SITE: "https://joaosucci.github.io/nfl-college-tracker/" },
    durableObjects: { VIGIA: { className: "Vigia", useSQLite: true }, CONTAS: { className: "Contas", useSQLite: true } },
    async outboundService(req) {
      const u = new URL(req.url);
      if (u.hostname === "site.api.espn.com") { const d = u.searchParams.get("dates"); if (d) { asked.push(d); if (down) return new Response("", { status: 500 }); } return Response.json({ events: [now] }); }
      const p = phones[u.pathname.slice(1)];
      inbox.push({ to: u.pathname.slice(1), ...JSON.parse(ece.decrypt(Buffer.from(await req.arrayBuffer()), { version: "aes128gcm", privateKey: p.ec, authSecret: p.auth }).toString()).notification });
      return new Response(null, { status: 201 });
    },
  }));
  t.after(() => mf.dispose());
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const clock = async (s) => { await mf.dispatchFetch(`http://x/relogio?t=${br(s)}`); await wait(1200); };
  const sync = async (sub, rules, hora) => (await mf.dispatchFetch("http://x/sync", { method: "POST", body: JSON.stringify({ sub, rules, hora }) })).json();
  const got = () => inbox.splice(0).map((n) => `${n.to}: ${n.title} | ${n.body}`).sort();

  await clock("2026-12-23T00:05:00");
  const quiet = phone("quieto"), night = phone("coruja"), fav = phone("favorito");
  await sync(quiet, { nfl: ["start", "final"] }, { silencio: [0, 7], times: [] });
  await sync(night, { nfl: ["start", "final"] }, { manha: false, silencio: null, times: [] });
  await sync(fav, {}, { manha: true, times: ["nfl:26"] }); // só favorito, nenhum aviso de jogo
  await wait(600);
  now = event("in", 0, 0, { date: kick });
  await clock("2026-12-23T00:06:00");
  now = event("post", 20, 17, { date: kick });
  await clock("2026-12-23T00:07:00");
  assert.deepEqual(got(), ["coruja: Começou o jogo | Seahawks x Eagles", "coruja: Final: vitória de Seahawks | SEA 20 x 17 PHI"]);
  await clock("2026-12-23T07:59:00");
  assert.deepEqual(got(), []);
  // um site antigo, sem "hora", não apaga a escolha
  await sync(quiet, { nfl: ["start", "final"] });
  // a ESPN falha na primeira tentativa: espera um minuto e manda
  down = true;
  await clock("2026-12-23T08:00:01");
  assert.deepEqual(got(), []);
  assert.equal(asked[0], "20261222");
  down = false;
  await clock("2026-12-23T08:01:30");
  assert.deepEqual(got(), ["favorito: Resumo da manhã | Seahawks 20 x 17 Eagles", "quieto: Resumo da manhã | Seahawks 20 x 17 Eagles"]);
  await clock("2026-12-23T08:05:00");
  assert.deepEqual(got(), []); // um só por dia
  // ligou depois das 8h: o primeiro é amanhã
  await sync(night, {}, { manha: true, times: ["nfl:21"] });
  await wait(500);
  assert.deepEqual(got(), []);
  await clock("2026-12-24T08:00:01");
  assert.deepEqual(got(), ["coruja: Resumo da manhã | Seahawks 20 x 17 Eagles", "favorito: Resumo da manhã | Seahawks 20 x 17 Eagles"]);
});
