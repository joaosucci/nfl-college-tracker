// Volta no tempo: o Cloudflare guarda 30 dias de histórico de cada banco. Só o workflow "Recuperar dados" chega aqui:
// ele cria uma chave que vale 20 minutos, usa e apaga. Sem a chave, o endereço não existe.
import { json } from "./http.js";

const TTL = 20 * 60e3, DAYS = 30 * 86400e3;
const HOME = { contas: "CONTAS", avisos: "VIGIA" };

// entra nas duas classes de banco
export const Rewind = (Base) => class extends Base {
  tally() { return Object.fromEntries([...this.ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB '_*' AND name NOT GLOB 'sqlite_*'")].map(({ name }) => [name, this.ctx.storage.sql.exec(`SELECT COUNT(*) AS n FROM "${name}"`).one().n])); }
  markAt(ms) { return ms ? this.ctx.storage.getBookmarkForTime(ms) : this.ctx.storage.getCurrentBookmark(); }
  // devolve a marca que desfaz; vale quando o banco reinicia
  prepare(mark) { return this.ctx.storage.onNextSessionRestoreBookmark(mark); }
  restart() { this.ctx.abort("recuperação"); }
  // só no ensaio, que usa um banco à parte
  note(v) {
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS ensaio (id INTEGER PRIMARY KEY, v TEXT)");
    if (v) this.ctx.storage.sql.exec("INSERT OR REPLACE INTO ensaio VALUES (1, ?)", v);
    return [...this.ctx.storage.sql.exec("SELECT v FROM ensaio")][0]?.v;
  }
};

export function allowed(secret, given, now = Date.now()) {
  const at = +String(secret || "").split(".")[0];
  return String(secret || "").length > 40 && given === secret && now - at < TTL && at <= now + 60e3;
}

const step = async (name, run) => { try { return await run(); } catch (e) { throw new Error(`${name}: ${e?.message || e}`); } };
// open() devolve o banco; depois de reiniciar é preciso pedir de novo, e ele pode demorar um pouco a responder
async function rewind(open, mark) {
  const undo = await step("marcar a volta", () => open().prepare(mark));
  try { await open().restart(); } catch { /* reiniciar derruba a própria chamada */ }
  await step("voltar a abrir", async () => {
    for (let i = 0; ; i++) {
      try { return await open().tally(); } catch (e) { if (i === 5) throw e; await new Promise((ok) => setTimeout(ok, 1000)); }
    }
  });
  return undo;
}

export async function rehearse(open) {
  await step("gravar", () => open().note("antes"));
  const mark = await step("marca de agora", () => open().markAt());
  await step("marca pela hora", () => open().markAt(Date.now() - 1000)); // é a busca que a volta de verdade usa
  await step("gravar de novo", () => open().note("depois"));
  await rewind(open, mark);
  const got = await step("ler", () => open().note());
  return { ok: got === "antes", leu: got };
}

export async function recover(req, env) {
  let b;
  try { b = await req.json(); } catch { b = null; }
  if (!allowed(env.RECUPERAR, b?.chave)) return json({ error: "não existe" }, 404);
  try { return await answer(b, env); } catch (e) { return json({ error: String(e?.message || e) }, 500); }
}
async function answer(b, env) {
  if (b.alvo === "ensaio") return json(await rehearse(() => env.CONTAS.get(env.CONTAS.idFromName("ensaio"))));
  const space = env[HOME[b.alvo]];
  if (!space) return json({ error: "alvo desconhecido" }, 400);
  const open = () => space.get(space.idFromName("unico"));
  const antes = await open().tally();
  if (!b.valer) return json({ antes });
  const at = b.marca ? 0 : Date.parse(b.quando), now = Date.now();
  if (!b.marca && !(at < now && at > now - DAYS)) return json({ error: "hora inválida: use os últimos 30 dias" }, 400);
  const desfazer = await rewind(open, b.marca || await open().markAt(at));
  if (b.alvo === "avisos") await open().forgetGames(); // placar velho viraria aviso atrasado
  return json({ antes, depois: await open().tally(), desfazer });
}
