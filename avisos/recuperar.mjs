// Usado só pelo workflow "Recuperar dados": monta o pedido e mostra a resposta.
import { readFile } from "node:fs/promises";

const { ALVO, QUANDO = "", MARCA = "", VALER, CHAVE } = process.env;
const { url } = JSON.parse(await readFile(new URL("../site/push.json", import.meta.url)));
const when = QUANDO.trim().match(/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)$/);
if (QUANDO.trim() && !when) throw new Error('A hora precisa ser como "2027-01-10 14:30".');
const body = JSON.stringify({ chave: CHAVE, alvo: ALVO, valer: VALER === "true", marca: MARCA.trim(), quando: when ? `${when[1]}T${when[2]}:00-03:00` : "" });
// a chave leva alguns segundos para valer: até lá, o endereço responde 404 e nada acontece
for (let i = 0; ; i++) {
  const r = await fetch(`${url}/recuperar`, { method: "POST", body });
  const text = await r.text();
  if (r.status === 404 && i < 12) { await new Promise((ok) => setTimeout(ok, 5e3)); continue; }
  console.log(text);
  if (!r.ok || JSON.parse(text).ok === false) process.exit(1);
  break;
}
