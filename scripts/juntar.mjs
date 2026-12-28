// Junta e encolhe os arquivos do site antes de publicar: os <script src> e <link rel="stylesheet"> do index.html,
// na ordem em que estão, viram tudo.js e tudo.css. Os originais ficam na pasta, para quem ainda tem o index.html antigo.
// Uso: npm i --no-save esbuild@0.28.2 && node scripts/juntar.mjs <pasta com uma cópia do site>
import fs from "node:fs";
import path from "node:path";
import { transform } from "esbuild";

const dir = process.argv[2];
if (!dir) throw new Error("falta a pasta do site");
const read = (f) => fs.readFileSync(path.join(dir, f), "utf8");
const JS = /[ \t]*<script src="([\w-]+\.js)\?v=([^"]*)"><\/script>\n/g, CSS = /[ \t]*<link rel="stylesheet" href="([\w-]+\.css)\?v=([^"]*)">\n/g;
let html = read("index.html");

// cada arquivo começa com "use strict"; junto, só vale o do primeiro, então nenhum pode faltar
async function join(re, loader, out, tag, sep) {
  const found = [...html.matchAll(re)], files = found.map((m) => m[1]);
  if (!files.length || files.includes(out)) throw new Error(`${out}: nada para juntar no index.html`);
  const loose = loader === "js" ? files.filter((f) => !/^"use strict";/m.test(read(f))) : [];
  if (loose.length) throw new Error(`falta "use strict" em ${loose.join(", ")}`);
  const src = (loader === "js" ? '"use strict";\n' : "") + files.map(read).join(sep);
  const { code } = await transform(src, { loader, minify: true, charset: "utf8", ...(loader === "js" ? { target: "es2022" } : {}) });
  let first = true;
  html = html.replace(re, () => { const t = first ? `  ${tag(found[0][2])}\n` : ""; first = false; return t; });
  console.log(`${out}: ${files.length} arquivos, ${Math.round(src.length / 1024)} KB para ${Math.round(code.length / 1024)} KB`);
  return [out, code];
}
const made = [
  await join(JS, "js", "tudo.js", (v) => `<script src="tudo.js?v=${v}"></script>`, "\n;\n"),
  await join(CSS, "css", "tudo.css", (v) => `<link rel="stylesheet" href="tudo.css?v=${v}">`, "\n"),
];
// o index.html fica por último: se algo falhar antes, o site segue com os arquivos separados
for (const [f, code] of made) fs.writeFileSync(path.join(dir, f), code);
fs.writeFileSync(path.join(dir, "index.html"), html);
