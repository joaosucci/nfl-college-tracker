// Login com Google no simulador oficial do Cloudflare, com um Google de mentira que assina de verdade.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";

const SITE = "https://joaosucci.github.io/nfl-college-tracker/", CLIENT = "cliente.apps.googleusercontent.com";
const google = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }), fake = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function idToken(claims, key = google.privateKey) {
  const body = `${part({ alg: "RS256", kid: "k1" })}.${part({ iss: "https://accounts.google.com", aud: CLIENT, exp: Date.now() / 1000 + 600, ...claims })}`;
  return `${body}.${crypto.sign("sha256", Buffer.from(body), key).toString("base64url")}`;
}

async function start(t, vars = { GOOGLE_CLIENT_ID: CLIENT }) {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL("../src/worker.js", import.meta.url))], bundle: true, format: "esm", external: ["cloudflare:workers"], write: false });
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: outputFiles[0].text, compatibilityDate: "2026-12-01", bindings: { SITE, ...vars },
    durableObjects: { VIGIA: { className: "Vigia", useSQLite: true }, CONTAS: { className: "Contas", useSQLite: true } },
    outboundService(req) {
      assert.equal(req.url, "https://www.googleapis.com/oauth2/v3/certs");
      return Response.json({ keys: [{ ...google.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256" }] });
    },
  }));
  t.after(() => mf.dispose());
  const post = async (path, body) => { const r = await mf.dispatchFetch(`http://x/conta${path}`, { method: "POST", body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  const back = async (form) => (await mf.dispatchFetch("http://x/conta/volta", { method: "POST", body: new URLSearchParams(form), redirect: "manual" })).headers.get("location").replace(`${SITE}#/entrar/`, "");
  const begin = () => { const secret = crypto.randomBytes(32).toString("base64url"); return { secret, state: crypto.createHash("sha256").update(secret).digest("base64url") }; };
  const enter = async (sub) => {
    const { secret, state } = begin();
    const code = await back({ state, id_token: idToken({ sub, nonce: state, email: `${sub}@x.com`, name: sub }) });
    return (await post("/pegar", { secret, code }))[1];
  };
  return { mf, post, back, begin, enter };
}

test("sem o cliente do Google, o login fica desligado", async (t) => {
  const { mf, post } = await start(t, {});
  assert.deepEqual(await (await mf.dispatchFetch("http://x/conta")).json(), { on: false });
  assert.equal((await post("/dados", {}))[0], 503);
});

test("login: só vale com o documento certo, o segredo do aparelho e o código", async (t) => {
  const { mf, post, back, begin } = await start(t);
  const { secret, state } = begin();
  const go = await mf.dispatchFetch(`http://x/conta/entrar?d=${state}`, { redirect: "manual" });
  const q = new URL(go.headers.get("location")).searchParams;
  assert.deepEqual([q.get("redirect_uri"), q.get("nonce"), q.get("client_id")], ["http://x/conta/volta", state, CLIENT]);

  const good = { sub: "1", nonce: state, email: "a@x.com", name: "Ana" };
  for (const bad of [idToken(good, fake.privateKey), idToken({ ...good, aud: "outro" }), idToken({ ...good, nonce: "outro" }), idToken({ ...good, exp: 1 }), idToken({ ...good, iss: "https://x.com" }), "lixo"]) assert.equal(await back({ state, id_token: bad }), "erro");
  assert.equal(await back({ state, error: "access_denied" }), "cancelado");

  const code = await back({ state, id_token: idToken(good) });
  assert.match(code, /^\d{6}$/);
  assert.equal((await post("/pegar", { secret: "de outro aparelho", code }))[0], 403);
  const [st, { token, user }] = await post("/pegar", { secret, code });
  assert.equal(st, 200);
  assert.deepEqual(user, { id: "1", email: "a@x.com", name: "Ana" });
  assert.equal((await post("/pegar", { secret, code }))[0], 403); // só uma vez
  assert.equal((await post("/dados", { token }))[0], 200);
  assert.equal((await post("/dados", { token: "x" }))[0], 401);

  // cinco códigos errados encerram o login, mesmo que o sexto esteja certo
  const two = begin(), right = await back({ state: two.state, id_token: idToken({ ...good, nonce: two.state }) });
  for (let i = 0; i < 5; i++) assert.equal((await post("/pegar", { secret: two.secret, code: "errado" }))[0], 403);
  assert.equal((await post("/pegar", { secret: two.secret, code: right }))[0], 403);
});

test("dados iguais nos aparelhos da conta e separados entre contas", async (t) => {
  const { post, enter } = await start(t);
  const phone = await enter("ana"), mac = await enter("ana"), other = await enter("bia");
  await post("/dados", { token: phone.token, set: { favs: '["nfl:26"]', theme: "dark", avisosCodigo: "X", units: 5 } });
  assert.deepEqual((await post("/dados", { token: mac.token }))[1].data, { favs: '["nfl:26"]', theme: "dark" });
  assert.deepEqual((await post("/dados", { token: other.token }))[1].data, {});
  assert.deepEqual((await post("/dados", { token: mac.token, set: { theme: null } }))[1].data, { favs: '["nfl:26"]' });
  await post("/sair", { token: mac.token });
  assert.equal((await post("/dados", { token: mac.token }))[0], 401);
  assert.equal((await post("/apagar", { token: phone.token }))[0], 200);
  assert.equal((await post("/dados", { token: phone.token }))[0], 401);
  assert.deepEqual((await post("/dados", { token: (await enter("ana")).token }))[1].data, {});
  assert.equal((await post("/dados", { token: other.token }))[0], 200);
});

test("dono e limite de avisos valem para a conta, em qualquer aparelho", async (t) => {
  const { mf, post, enter } = await start(t, { GOOGLE_CLIENT_ID: CLIENT, OWNER_CODE: "DONO" });
  const device = (name) => { const ec = crypto.createECDH("prime256v1"); return { endpoint: `https://web.push.apple.com/${name}`, keys: { p256dh: ec.generateKeys().toString("base64url"), auth: crypto.randomBytes(16).toString("base64url") } }; };
  const push = async (path, body) => (await mf.dispatchFetch(`http://x${path}`, { method: "POST", body: JSON.stringify(body) })).json();
  const phone = device("phone"), mac = device("mac"), other = device("other");
  await push("/sync", { sub: phone, rules: {} });
  assert.equal((await push("/dono", { sub: phone, code: "DONO" })).owner, true);
  assert.equal((await push("/sync", { sub: mac, rules: {} })).owner, false);
  const a = await enter("ana"), b = await enter("ana"), c = await enter("bia");
  assert.equal((await push("/sync", { sub: phone, rules: {}, conta: a.token })).owner, true); // o aparelho do dono leva a conta junto
  assert.equal((await push("/sync", { sub: mac, rules: {}, conta: b.token })).owner, true);
  assert.equal((await push("/sync", { sub: other, rules: {}, conta: c.token })).owner, false);
  assert.equal((await push("/sync", { sub: other, rules: {}, conta: "inventada" })).owner, false);
  assert.equal((await push("/sync", { sub: mac, rules: {} })).owner, false); // saiu da conta
  assert.equal((await push("/sync", { sub: mac, rules: {}, conta: b.token })).owner, true);
  await post("/apagar", { token: a.token });
  assert.equal((await push("/sync", { sub: mac, rules: {} })).owner, false);
  assert.equal((await push("/sync", { sub: phone, rules: {} })).owner, true); // o aparelho dele continua
});
