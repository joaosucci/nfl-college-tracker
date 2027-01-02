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

async function start(t, vars = { GOOGLE_CLIENT_ID: CLIENT }, espn, fantasy) {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL("../src/worker.js", import.meta.url))], bundle: true, format: "esm", external: ["cloudflare:workers"], write: false });
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: outputFiles[0].text, compatibilityDate: "2026-12-01", bindings: { SITE, ...vars },
    durableObjects: { VIGIA: { className: "Vigia", useSQLite: true }, CONTAS: { className: "Contas", useSQLite: true } },
    outboundService(req) {
      if (espn && req.url.includes("espn.com")) return espn(req.url);
      if (fantasy && req.url.startsWith(`${SITE}data/fantasy-nfl.json`)) return Response.json(fantasy);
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

test("foto do Google: vem no login, só do endereço do Google, e muda no login seguinte", async (t) => {
  const { post, back, begin } = await start(t);
  const enter = async (picture) => {
    const { secret, state } = begin();
    return (await post("/pegar", { secret, code: await back({ state, id_token: idToken({ sub: "1", nonce: state, email: "a@x.com", name: "Ana", picture }) }) }))[1];
  };
  const a = "https://lh3.googleusercontent.com/a/abc=s96-c", first = await enter(a);
  assert.equal(first.user.pic, a);
  assert.equal((await post("/dados", { token: first.token }))[1].user.pic, a);
  for (const bad of ["https://x.com/a.png", "javascript:alert(1)", undefined]) assert.equal("pic" in (await enter(bad)).user, false);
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

// Wild Card de 2025, com os ids da ESPN: 6 jogos; seeds 1 (não jogam): 26 (SEA) e 7 (DEN)
const WC = [["29", "14"], ["3", "9"], ["30", "2"], ["21", "25"], ["17", "24"], ["23", "34"]];
const FULL = [["14", "3", "21", "2", "17", "34"], ["26", "3", "7", "17"], ["26", "17"], ["26"]];
const board = (games, date, state = "pre") => Response.json({ events: games.map((g) => ({ date: new Date(date).toISOString(), status: { type: { state } }, competitions: [{ timeValid: true, competitors: g.map((id) => ({ team: { id } })) }] })) });

test("palpites: só com os times definidos, escondidos até fechar e guardados por conta", async (t) => {
  const { post, enter } = await start(t, undefined, () => board(WC.map(() => ["-1", "-2"]), Date.now() + 9e7));
  const ana = await enter("ana silva");
  assert.equal((await post("/bolao", { token: "x" }))[0], 401);
  let [, r] = await post("/bolao", { token: ana.token, picks: FULL });
  assert.deepEqual([r.open, r.closed, r.refused, r.players], [false, false, true, []]);
  await t.test("com os times definidos", async () => {
    const s = await start(t, undefined, () => board(WC, Date.now() + 9e7));
    const a = await s.enter("ana silva"), b = await s.enter("bia");
    const send = async (who, body) => (await s.post("/bolao", { token: who.token, ...body }))[1];
    const [wc, div, champs, sb] = FULL;
    for (const bad of ["x", [wc, div, champs], [["29", "14"], [], [], []], [[], ["14"], [], []], [wc, ["26", "3", "14"], [], []], [wc, div, ["26", "3"], []], [wc, div, champs, ["3"]], [wc, div, champs, [26]], [["1"], [], [], []], [[], ["26", "19"], [], []]]) assert.equal((await send(a, { picks: bad })).refused, true, JSON.stringify(bad));
    r = await send(a, { picks: FULL });
    assert.deepEqual([r.open, r.refused, r.players], [true, false, [{ id: 1, name: "ana", n: 13, me: true, picks: FULL }]]);
    r = await send(b, { picks: [["14"], [], [], []], name: "  Bia\n Souza " });
    assert.deepEqual(r.players, [{ id: 1, name: "ana", n: 13 }, { id: 2, name: "Bia Souza", n: 1, me: true, picks: [["14"], [], [], []] }]);
    assert.ok(!JSON.stringify(r).includes("@"));
    await s.post("/apagar", { token: a.token });
    assert.deepEqual((await send(b)).players.map((p) => p.name), ["Bia Souza"]);
  });
});

test("palpites: fecham no primeiro jogo e aí todos veem todos", async (t) => {
  const lock = Date.now() + 2500;
  const { post, enter } = await start(t, undefined, () => board(WC, lock));
  const ana = await enter("ana"), bia = await enter("bia");
  assert.equal((await post("/bolao", { token: ana.token, picks: FULL }))[1].refused, false);
  await new Promise((ok) => setTimeout(ok, lock - Date.now() + 100));
  const [, r] = await post("/bolao", { token: bia.token, picks: FULL });
  assert.deepEqual([r.open, r.closed, r.refused, r.players], [false, true, true, [{ id: 1, name: "ana", n: 13, picks: FULL }]]);
});

test("fantasy: grava por conta, esconde dos outros e some com a conta", async (t) => {
  const slots = ["QB", "FLEX"], players = { 10: ["Quarterback", "1", "QB", ""], 20: ["Corredor", "2", "RB", ""] };
  const data = { season: 2026, players, rules: { budget: 100, minBudget: 100, slots, price: { min: {} } }, rounds: [{ k: "2-17", ed: "teste", price: { 10: 60, 20: 41 }, games: {} }] };
  const later = Date.now() + 9e7;
  const { post, enter } = await start(t, undefined, () => Response.json({ events: [[["1", "3"], Date.now() - 1000, "in"], [["2", "4"], later, "pre"]].map(([ids, date, state]) => ({ date: new Date(date).toISOString(), status: { type: { state } }, competitions: [{ competitors: ids.map((id) => ({ team: { id } })) }] })) }), data);
  const ana = await enter("ana silva"), bia = await enter("bia");
  const send = async (who, body) => (await post("/fantasy", { token: who.token, ...body }))[1];
  assert.equal((await post("/fantasy", { token: "x" }))[0], 401);
  let r = await send(ana);
  assert.deepEqual([r.k, r.open, r.refused, r.locks[2], r.eds], ["2-17", true, "", later, [{ ed: "teste", players: [] }]]);
  assert.equal((await send(ana, { team: ["10", null], cap: null })).refused, "trava");
  assert.equal((await send(ana, { team: [null, "10"], cap: null })).refused, "time");
  r = await send(ana, { team: [null, "20"], cap: "20" });
  const mine = { team: [null, "20"], cap: "20", wallet: 100 };
  assert.deepEqual([r.refused, r.eds[0].players], ["", [{ id: 1, name: "ana", wallet: 100, rounds: { "2-17": mine }, me: true }]]);
  r = await send(bia, { name: "ignorado sem time" });
  assert.deepEqual(r.eds[0].players, [{ id: 1, name: "ana", wallet: 100, rounds: { "2-17": { team: [null, "?"], cap: "?", wallet: 100 } } }]);
  assert.ok(!JSON.stringify(r).includes("@"));
  await post("/apagar", { token: ana.token });
  assert.deepEqual((await send(bia)).eds[0].players, []);
});

test("fantasy: ligas com código", async (t) => {
  const data = { season: 2026, players: {}, rules: { budget: 100, minBudget: 100, slots: ["QB"], price: { min: {} } }, rounds: [{ k: "2-17", ed: "teste", price: {}, games: {} }] };
  const { post, enter } = await start(t, undefined, () => Response.json({ events: [] }), data);
  const ana = await enter("ana"), bia = await enter("bia"), caio = await enter("caio");
  const send = async (who, league) => (await post("/fantasy", { token: who.token, league }))[1];
  let r = await send(ana, { create: "  Os   Craques " });
  const [l] = r.leagues;
  assert.deepEqual([r.refused, r.joined, l.name, l.members], ["", l.id, "Os Craques", [{ id: 1, name: "ana" }]]);
  assert.match(l.code, /^[A-HJKMNP-Z2-9]{6}$/);
  assert.equal((await send(ana, { create: "   " })).refused, "nome");
  r = await send(bia, { join: "ZZZ" });
  assert.deepEqual([r.refused, r.leagues], ["codigo", []]);
  assert.equal((await send(bia, { join: null })).refused, "codigo");
  r = await send(bia, { join: ` ${l.code.toLowerCase().slice(0, 3)}-${l.code.slice(3)} ` });
  assert.deepEqual([r.refused, r.joined, r.leagues[0].members.map((m) => m.name)], ["", l.id, ["ana", "bia"]]);
  assert.equal((await send(bia, { join: l.code })).leagues[0].members.length, 2); // de novo não repete
  assert.deepEqual((await send(caio)).leagues, []); // quem está fora não vê a liga nem o código
  assert.deepEqual((await send(ana, { leave: l.id })).leagues, []);
  for (let i = 0; i < 9; i++) await send(bia, { create: `Liga ${i}` });
  assert.equal((await send(bia, { create: "Mais uma" })).refused, "ligas");
  assert.equal((await send(caio, { join: l.code })).refused, "");
  await post("/apagar", { token: bia.token });
  assert.deepEqual((await send(caio)).leagues.map((x) => x.members.map((m) => m.name)), [["caio"]]);
  await send(caio, { leave: l.id });
  assert.equal((await send(ana, { join: l.code })).refused, "codigo"); // a liga vazia sumiu
});
