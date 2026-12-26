/* Entrar com o Google: favoritos, preferências e escolhas de avisos iguais em todos os aparelhos. O serviço é o mesmo dos
   avisos (avisos/src/contas.js explica o caminho do login). Sem conta, tudo continua salvo só no aparelho.
   O resto do site não sabe que a conta existe: ele lê e grava no localStorage, e aqui se compara com a última cópia igual
   à da conta ("contaVisto") para saber o que mudou neste aparelho. Preferência nova só precisa entrar em SYNC_KEYS
   e em KEYS (contas.js). */
"use strict";

// "avisosCodigo" fica de fora: identifica o aparelho
const SYNC_KEYS = /^(favs|favLigas|avisos|avisosHora|home|bar|sports|resumos|theme|units|odd(?:-[a-z]{2,8})?|ufcFicha|cur-[a-z0-9]{2,8})$/;
const LOGIN_TTL = 10 * 60e3; // igual a avisos/src/contas.js

const conta = {
  url: null, on: false, busy: false, msg: "", erasing: false,
  read(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  write(k, v) { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); },
  get me() { return this.read("conta"); }, // { token, user }
  get user() { return this.me?.user || null; },
  // login começado neste aparelho e ainda não terminado
  get pending() { const p = this.read("contaLogin"); return p && Date.now() - p.at < LOGIN_TTL ? p : null; },

  async post(path, data) {
    const body = JSON.stringify(data);
    // keepalive: o pedido termina mesmo se o app for fechado (o navegador só aceita até 64 KB)
    const r = await fetch(`${this.url}/conta${path}`, { method: "POST", body, keepalive: body.length < 60e3 });
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
    return r.json();
  },
  async start() {
    const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const secret = b64(crypto.getRandomValues(new Uint8Array(32)));
    const id = b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
    this.write("contaLogin", { secret, at: Date.now(), from: location.hash });
    location.href = `${this.url}/conta/entrar?d=${id}`;
  },
  async claim(code) {
    let me;
    try { me = await this.post("/pegar", { secret: this.pending?.secret || "", code }); } catch (e) {
      throw new Error(e.status === 403 ? "Código errado ou vencido." : "Sem conexão. Tente de novo.");
    }
    this.write("contaLogin", null);
    // outra pessoa entrou neste aparelho: valem as escolhas da conta dela, sem misturar com as que estavam aqui
    const last = this.read("contaDono");
    if (last !== me.user.id) this.write("contaVisto", null);
    if (last && last !== me.user.id) {
      const old = Object.keys(this.local());
      old.forEach((k) => localStorage.removeItem(k));
      applySynced(old);
    }
    this.write("contaDono", me.user.id);
    this.write("conta", me);
    document.dispatchEvent(new Event("conta")); // os palpites dependem de quem entrou
    await this.sync().catch(() => {});
    notices.syncSoon();
  },

  local() { return Object.fromEntries(Object.keys(localStorage).filter((k) => SYNC_KEYS.test(k)).map((k) => [k, localStorage.getItem(k)])); },
  changes() {
    const seen = this.read("contaVisto") || {}, now = this.local(), out = {};
    for (const k of new Set([...Object.keys(seen), ...Object.keys(now)])) if ((seen[k] ?? null) !== (now[k] ?? null)) out[k] = now[k] ?? null;
    return out;
  },
  // manda o que mudou aqui e recebe o que mudou nos outros aparelhos. Uma de cada vez
  sync() { return this.running ??= this.run().finally(() => { this.running = null; }); },
  async run() {
    const { me } = this;
    if (!me || !this.url) return;
    // sem cópia anterior, ainda não dá para saber o que mudou: primeiro recebe
    const seen = this.read("contaVisto"), first = !seen;
    const sent = first ? {} : this.changes();
    let r;
    try { r = await this.post("/dados", { token: me.token, set: sent }); } catch (e) {
      if (e.status === 401) { this.write("conta", null); this.msg = "Sua sessão acabou. Entre de novo."; paintConta(); }
      throw e;
    }
    if (this.me?.token !== me.token) return; // saiu enquanto esperava
    this.write("conta", { ...me, user: r.user });
    const before = this.local();
    for (const k of new Set([...Object.keys(before), ...Object.keys(r.data)])) {
      const mine = before[k] ?? null, theirs = r.data[k] ?? null;
      if (mine === theirs) continue;
      if (!first && mine !== (k in sent ? sent[k] : seen[k] ?? null)) continue; // mudou de novo durante a espera: vai na próxima
      const v = first ? join(k, mine, theirs) : theirs;
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
    }
    this.write("contaVisto", r.data);
    const after = this.local();
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => before[k] !== after[k]);
    if (changed.length) applySynced(changed);
    paintConta();
    if (Object.keys(this.changes()).length) this.soon();
  },
  soon() { clearTimeout(this.timer); this.timer = setTimeout(() => this.sync().catch(() => {}), 1000); },
  // mudou algo neste aparelho?
  check() { if (this.me && this.url && this.read("contaVisto") && Object.keys(this.changes()).length) this.soon(); },

  async leave(erase) {
    const { me } = this;
    if (!me) return;
    if (erase) {
      try { await this.post("/apagar", { token: me.token }); } catch (e) { if (e.status !== 401) throw new Error("Sem conexão. A conta não foi apagada."); }
      ["contaVisto", "contaDono"].forEach((k) => this.write(k, null));
    } else {
      await this.sync().catch(() => {});
      this.post("/sair", { token: me.token }).catch(() => {});
    }
    this.write("conta", null);
    notices.syncSoon();
  },
};

// primeira vez neste aparelho: soma os favoritos e avisos daqui com os da conta; no resto, vale a conta
function join(k, mine, theirs) {
  if (mine === null || theirs === null) return mine ?? theirs;
  try {
    const a = JSON.parse(theirs), b = JSON.parse(mine);
    if (k === "favs" || k === "favLigas") return JSON.stringify([...new Set([...a, ...b])]);
    if (k === "avisos" && a && b && !Array.isArray(a) && !Array.isArray(b)) {
      return JSON.stringify(Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((x) => [x, [...new Set([...(a[x] || []), ...(b[x] || [])])]])));
    }
  } catch { /* conteúdo estragado: vale a conta */ }
  return theirs;
}

// mostra na hora o que veio de outro aparelho
function applySynced(keys) {
  if (keys.includes("theme")) applyTheme();
  if (keys.includes("bar")) { paintBar(); markTabs(); }
  if (keys.some((k) => /^(favs|avisos|avisosHora)$/.test(k))) notices.syncSoon();
  paintNotices();
  if (!state.nfl || !state.cfb) return; // o site ainda está abrindo e já vai ler os valores novos
  const page = location.hash.split("/")[1];
  if (keys.includes("sports") && /^(jogos)?$/.test(page || "")) redrawGames(true);
  if (keys.includes("resumos") && /\/resumo$/.test(location.hash)) redrawHome();
  // Preferências só se redesenha se algum campo dela mudou: redesenhar fecha as ligas e os times abertos
  if (page === "favoritos" || (page === "preferencias" && keys.some((k) => !/^(favs|favLigas|avisos|avisosHora)$/.test(k)))) route(true, true);
}

// ------------------------------------------------------------------ desenho
const GOOGLE_G = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const googleBtn = (label) => `<button type="button" class="btn google" data-conta="start" ${conta.busy ? "disabled" : ""}>${GOOGLE_G}<span>${label}</span></button>`;

function contaHTML() {
  if (!conta.on && !conta.user) return "";
  const msg = conta.msg ? `<p class="pref-msg" role="status">${esc(conta.msg)}</p>` : "";
  const u = conta.user;
  if (u) {
    return `<div class="pref"><span class="conta-who">${esc(u.name)}<small class="muted">${esc(u.email)}</small></span><span class="conta-acts">${conta.erasing
      ? '<button type="button" class="btn" data-conta="keep">Cancelar</button><button type="button" class="btn danger" data-conta="erase">Apagar conta e dados</button>'
      : '<button type="button" class="btn" data-conta="ask">Apagar conta</button><button type="button" class="btn" data-conta="leave">Sair</button>'}</span></div>${msg}`;
  }
  if (IOS && conta.pending) {
    return `<form class="pref" data-conta-code><label for="conta-code">Código do login</label><span class="conta-acts"><input id="conta-code" class="btn" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" placeholder="6 números" required><button class="btn primary">Entrar</button></span></form>
      <div class="pref"><span class="muted small">Não apareceu um código?</span>${googleBtn("Tentar de novo")}</div>${msg}`;
  }
  return `<div class="pref"><span>Conta</span>${googleBtn("Fazer login com o Google")}</div>${msg}`;
}
// foto no topo do celular; sem conta, ou se a foto não carregar, fica o desenho que já está no index.html
const avatar = document.querySelector(".avatar"), avatarBlank = avatar.innerHTML;
function paintAvatar() {
  const pic = conta.user?.pic || "";
  if ((avatar.dataset.pic || "") === pic) return;
  avatar.dataset.pic = pic;
  avatar.innerHTML = avatarBlank;
  if (!pic) return;
  const photo = new Image();
  photo.alt = "";
  photo.referrerPolicy = "no-referrer"; // com o endereço do site no pedido, o Google às vezes recusa a foto
  photo.onload = () => { if (avatar.dataset.pic === pic) avatar.replaceChildren(photo); };
  photo.src = pic;
}
function paintConta() {
  paintAvatar();
  const box = document.getElementById("conta");
  if (!box) return;
  const html = contaHTML();
  if (box.dataset.html === html) return; // não apaga o que está sendo digitado
  box.innerHTML = html;
  box.dataset.html = html;
}

// Volta do Google. Com o segredo aqui, entra direto. Sem ele, esta é a janela que o iPhone abriu por cima do app
async function renderLogin(code) {
  const failed = { erro: "O login não deu certo. Tente de novo.", cancelado: "Login cancelado.", cheio: "O Sport Stats não aceita mais contas no momento." }[code];
  const own = conta.pending;
  if (/^\d{6}$/.test(code || "") && !own && !conta.user) {
    app.innerHTML = `<h1>Falta um passo</h1><div class="card conta-code"><p>Feche esta janela e digite este código no Sport Stats, em Preferências:</p><b>${code}</b><p class="muted">Vale por 10 minutos. Não passe a ninguém.</p></div>`;
    return;
  }
  // volta para a página em que a pessoa tocou em entrar; o código não fica no histórico
  history.replaceState(null, "", /^#\/nfl\/(palpites|fantasy)/.test(own?.from) ? own.from : "#/preferencias");
  if (failed) { conta.write("contaLogin", null); conta.msg = failed; }
  else if (own) {
    app.innerHTML = '<p class="muted">Entrando…</p>';
    await contaReady;
    try { await conta.claim(code); conta.msg = ""; } catch (e) { conta.write("contaLogin", null); conta.msg = e.message; }
  }
  route();
}

document.addEventListener("click", (e) => {
  const act = e.target.closest?.("[data-conta]")?.dataset.conta;
  if (!act) return;
  conta.msg = "";
  conta.erasing = act === "ask";
  const run = { start: () => conta.start(), leave: () => conta.leave(false), erase: () => conta.leave(true) }[act];
  if (run && !conta.busy) {
    conta.busy = true;
    run().catch((err) => { conta.msg = err.message; }).then(() => { conta.busy = false; paintConta(); });
  }
  paintConta();
});
document.addEventListener("submit", (e) => {
  if (!e.target.matches("[data-conta-code]")) return;
  e.preventDefault();
  if (conta.busy) return;
  conta.busy = true;
  conta.msg = "";
  conta.claim(e.target.elements.code.value.trim()).catch((err) => { conta.msg = err.message; }).then(() => { conta.busy = false; paintConta(); });
});
// qualquer toque pode ter mudado um favorito ou uma preferência
["click", "change"].forEach((t) => document.addEventListener(t, () => setTimeout(() => conta.check(), 0)));
// voltou ao app (inclusive da janela do Google): busca o que mudou nos outros aparelhos
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { if (conta.me && conta.url && conta.read("contaVisto") && Object.keys(conta.changes()).length) conta.sync().catch(() => {}); return; }
  paintConta();
  conta.sync().catch(() => {});
});
window.addEventListener("storage", (e) => { if (e.key === "conta" || e.key === "contaLogin") paintConta(); });
window.addEventListener("hashchange", () => { conta.msg = ""; conta.erasing = false; });

paintAvatar();
const contaReady = (async () => {
  try {
    const r = await fetch("push.json", { cache: "no-cache" });
    if (!r.ok) return;
    const { url } = await r.json();
    if (!/^https:\/\//.test(url) && !/^http:\/\/localhost/.test(url)) return;
    conta.url = url.replace(/\/$/, "");
    conta.on = !!(await (await fetch(`${conta.url}/conta`)).json()).on;
  } catch { /* sem rede: tenta na próxima abertura */ }
  paintConta();
  conta.sync().catch(() => {});
})();
