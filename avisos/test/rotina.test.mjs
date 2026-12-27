// Fim de jogo -> pedido ao GitHub para atualizar os dados do site.
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";
import { Rotina } from "../src/rotina.js";
import { event } from "./fake.mjs";

const MIN = 60e3;
const T = Date.parse("2026-12-27T21:00:00Z");
function make(env = { GITHUB_KEY: "chave" }) {
  const kv = {};
  const store = { get: (k) => kv[k] ?? null, put: (k, v) => { kv[k] = structuredClone(v); } };
  return { store, r: new Rotina(env, store) };
}
// anda de minuto em minuto e devolve em que minutos houve pedido
async function minutes(t, r, from, to, answer = () => new Response(null, { status: 204 })) {
  const at = [];
  let now;
  t.mock.method(globalThis, "fetch", async (url, o) => { at.push((now - T) / MIN); return answer(url, o); });
  for (now = T + from * MIN; now <= T + to * MIN; now += MIN) await r.run(now);
  t.mock.restoreAll();
  return at;
}

test("pede 2 min depois do fim e mais uma vez meia hora depois", async (t) => {
  const { r } = make();
  r.ended(T);
  assert.deepEqual(await minutes(t, r, 0, 120), [2, 30]);
  assert.equal(r.next(), Infinity);
});

test("jogos que acabam juntos viram um pedido, com 10 min entre um e outro", async (t) => {
  const { r } = make();
  r.ended(T); r.ended(T + MIN);
  assert.deepEqual(await minutes(t, r, 0, 4), [2]);
  r.ended(T + 5 * MIN);
  assert.deepEqual(await minutes(t, r, 5, 120), [12, 35]);
});

test("o pedido leva só as ligas dos jogos que acabaram", async (t) => {
  const { r } = make();
  const sent = [];
  const answer = (url, o) => { sent.push(JSON.parse(o.body).inputs.ligas); return new Response(null, { status: sent.length === 1 ? 500 : 204 }); };
  r.ended(T, "nba"); r.ended(T, "nfl"); r.ended(T + MIN, "nba");
  await minutes(t, r, 0, 120, answer);
  assert.deepEqual(sent, ["nba,nfl", "nba,nfl", "nba,nfl"]);
  r.ended(T + 200 * MIN, "nba");
  await minutes(t, r, 200, 300, answer);
  assert.deepEqual(sent.slice(3), ["nba", "nba"]);
});

test("o plano sobrevive ao desligamento do Worker", async (t) => {
  const { r, store } = make();
  r.ended(T);
  assert.deepEqual(await minutes(t, new Rotina({ GITHUB_KEY: "chave" }, store), 0, 120), [2, 30]);
});

test("se o GitHub recusar, tenta de 5 em 5 min e desiste; o jogo seguinte recomeça", async (t) => {
  const { r } = make();
  const no = () => new Response("{}", { status: 401 });
  r.ended(T);
  const tries = await minutes(t, r, 0, 300, no);
  assert.ok(tries.length >= 6 && tries.length <= 12, String(tries));
  assert.equal(r.next(), Infinity);
  assert.equal(r.status().erro, "HTTP 401");
  r.ended(T + 400 * MIN);
  assert.deepEqual(await minutes(t, r, 400, 500), [402, 430]);
  assert.equal(r.status().erro, undefined);
});

test("sem a chave, não faz nada", async (t) => {
  const { r } = make({});
  r.ended(T);
  assert.deepEqual(await minutes(t, r, 0, 120), []);
  assert.equal(r.status().ligada, false);
});

test("no Worker: vigia o jogo mesmo sem ninguém inscrito e pede a atualização", { timeout: 60e3 }, async (t) => {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL("../src/worker.js", import.meta.url))], bundle: true, format: "esm", external: ["cloudflare:workers"], write: false });
  let now = event("in", 7, 0);
  const asked = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: outputFiles[0].text, compatibilityDate: "2026-12-01", bindings: { GITHUB_KEY: "chave\n", ROTINA_MS: 1000, OWNER_CODE: "DONO1234", SITE: "https://x/" },
    durableObjects: { VIGIA: { className: "Vigia", useSQLite: true }, CONTAS: { className: "Contas", useSQLite: true } },
    async outboundService(req) {
      const u = new URL(req.url);
      if (u.hostname === "site.api.espn.com") return Response.json({ events: u.pathname.includes("/nfl/") ? [now] : [] });
      asked.push([req.method, req.url, req.headers.get("authorization"), !!req.headers.get("user-agent"), await req.json()]);
      return Response.json({ workflow_run_id: 1 });
    },
  }));
  t.after(() => mf.dispose());
  const status = async (code = "dono-1234") => (await mf.dispatchFetch("http://x/status", { method: "POST", body: JSON.stringify({ code }) })).json();
  const until = async (f) => { for (let i = 0; i < 100; i++, await new Promise((r) => setTimeout(r, 200))) if (await f()) return; assert.fail("tempo esgotado"); };
  // aberto a todos: acorda a vigia e não conta nada; os detalhes, só com o código do dono
  assert.deepEqual(await (await mf.dispatchFetch("http://x/status")).json(), { ok: true });
  assert.deepEqual(await status("outro"), { error: "código errado" });
  await until(async () => (await status()).ligas.nfl?.aoVivo === 1);
  now = event("post", 7, 0);
  await until(() => asked.length > 0);
  assert.deepEqual(asked[0], ["POST", "https://api.github.com/repos/joaosucci/nfl-college-tracker/actions/workflows/update.yml/dispatches", "Bearer chave", true, { ref: "main", inputs: { force: "true", ligas: "nfl" } }]);
  const s = await status();
  assert.ok(s.rotina.ligada && s.rotina.pedido);
  assert.ok(!JSON.stringify(s).includes("chave"));
});
