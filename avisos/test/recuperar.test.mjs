// Volta no tempo. O simulador do Cloudflare não guarda histórico: aqui o histórico é de mentira, e o workflow tem um ensaio no serviço de verdade.
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { allowed, recover, rehearse } from "../src/recuperar.js";

const now = Date.now(), KEY = `${now}.${"a".repeat(64)}`;

// banco com histórico: a volta só vale depois de reiniciar, e reiniciar derruba a chamada
function bank(rows = "hoje") {
  const log = [], b = {
    rows, log, next: null,
    tally: async () => ({ users: b.rows }), markAt: async (ms) => `m:${ms ? "antigo" : b.rows}`,
    prepare: async (m) => { b.next = m.slice(2); return `m:${b.rows}`; },
    restart: async () => { log.push("reiniciou"); b.rows = b.next; throw new Error("recuperação"); },
    note: async (v) => { if (v) b.rows = v; return b.rows; }, forgetGames: async () => { log.push("esqueceu os jogos"); },
  };
  return b;
}
const ask = async (env, body) => { const r = await recover(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), { RECUPERAR: KEY, ...env }); return [r.status, await r.json()]; };
const space = (b) => ({ idFromName: (n) => n, get: () => b });

test("a chave vence em 20 minutos e sem ela o endereço não existe", async () => {
  assert.ok(allowed(KEY, KEY, now));
  assert.ok(!allowed(KEY, KEY, now + 21 * 60e3));
  for (const [secret, given] of [[undefined, undefined], ["", ""], [KEY, ""], [KEY, "outra"], ["curta", "curta"]]) assert.ok(!allowed(secret, given, now));
  assert.equal((await ask({}, { chave: "outra", alvo: "contas" }))[0], 404);
});

test("sem confirmar só conta; confirmando, volta e devolve como desfazer", async () => {
  const b = bank(), env = { CONTAS: space(b) }, quando = new Date(now - 86400e3).toISOString();
  assert.deepEqual(await ask(env, { chave: KEY, alvo: "contas", quando }), [200, { antes: { users: "hoje" } }]);
  assert.deepEqual(b.log, []);
  const [, out] = await ask(env, { chave: KEY, alvo: "contas", quando, valer: true });
  assert.deepEqual(out, { antes: { users: "hoje" }, depois: { users: "antigo" }, desfazer: "m:hoje" });
  await ask(env, { chave: KEY, alvo: "contas", marca: out.desfazer, valer: true });
  assert.equal(b.rows, "hoje");
});

test("hora ausente, futura ou velha demais não mexe em nada", async () => {
  const b = bank();
  for (const quando of ["", new Date(now + 3600e3).toISOString(), new Date(now - 31 * 86400e3).toISOString()]) assert.equal((await ask({ CONTAS: space(b) }, { chave: KEY, alvo: "contas", quando, valer: true }))[0], 400);
  assert.deepEqual(b.log, []);
});

test("nos avisos, esquece o placar velho; o ensaio confere o que voltou", async () => {
  const b = bank();
  await ask({ VIGIA: space(b) }, { chave: KEY, alvo: "avisos", quando: new Date(now - 3600e3).toISOString(), valer: true });
  assert.deepEqual(b.log, ["reiniciou", "esqueceu os jogos"]);
  assert.deepEqual(await rehearse(() => bank.one ||= bank()), { ok: true, leu: "antes" });
});

test("quando algo falha, a resposta diz em que passo", async () => {
  const b = bank();
  b.markAt = async () => { throw new Error("sem histórico"); };
  assert.deepEqual(await ask({ CONTAS: space(b) }, { chave: KEY, alvo: "ensaio" }), [500, { error: "marca de agora: sem histórico" }]);
});

test("no Worker: conta as linhas dos dois bancos", { timeout: 60e3 }, async (t) => {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL("../src/worker.js", import.meta.url))], bundle: true, format: "esm", external: ["cloudflare:workers"], write: false });
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: outputFiles[0].text, compatibilityDate: "2026-12-01", bindings: { RECUPERAR: KEY, SITE: "https://x/" },
    durableObjects: { VIGIA: { className: "Vigia", useSQLite: true }, CONTAS: { className: "Contas", useSQLite: true } }, outboundService: () => new Response("", { status: 500 }),
  }));
  t.after(() => mf.dispose());
  const post = async (body) => { const r = await mf.dispatchFetch("http://x/recuperar", { method: "POST", body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  assert.equal((await post({ alvo: "contas" }))[0], 404);
  const [, contas] = await post({ chave: KEY, alvo: "contas" }), [, avisos] = await post({ chave: KEY, alvo: "avisos" });
  assert.deepEqual([contas.antes.users, contas.antes.fantasy, contas.antes.bolao, avisos.antes.subs], [0, 0, 0, 0]);
});
