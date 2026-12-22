/* Contratos e salary cap da NFL (Over The Cap, via nflverse) e valores na moeda escolhida para cada liga.
   Os valores do arquivo estão em milhões de dólares. Usa funções do app.js. */
"use strict";

const CURRENCIES = { USD: ["US$", "Dólar"], BRL: ["R$", "Real"], EUR: ["€", "Euro"], GBP: ["£", "Libra"] };
// Moeda por liga: vale para toda liga do LEAGUES com "money" (a moeda em que ela paga), que é também o padrão.
for (const [lg, l] of Object.entries(LEAGUES)) {
  if (!l.money) continue;
  Object.defineProperty(prefs, `cur-${lg}`, { get() { const c = localStorage.getItem(`cur-${lg}`); return CURRENCIES[c] ? c : l.money; } });
}
let moneyLoading = null;
function loadMoney() {
  moneyLoading = moneyLoading || Promise.all([load("contracts-nfl"), load("rates").catch(() => null)])
    .then(([contracts, rates]) => { state.contracts = contracts; state.rates = rates; })
    .catch((e) => { moneyLoading = null; throw e; });
  return moneyLoading;
}
// milhões na moeda da liga -> "US$ 56,8 mi", "R$ 2,54 bi", "US$ 795 mil"
function fmtMoney(lg, mi) {
  const from = LEAGUES[lg].money, r = state.rates;
  let cur = prefs[`cur-${lg}`];
  if (cur !== from && !(r?.[cur] && r?.[from])) cur = from; // sem cotação, mostra na moeda original
  const v = cur === from ? mi : (mi / r[from]) * r[cur];
  const n = (x, d) => x.toLocaleString("pt-BR", { maximumFractionDigits: d });
  const txt = v >= 999.95 ? `${n(v / 1000, 2)} bi` : v >= 0.9995 ? `${n(v, 1)} mi` : `${n(v * 1000, 0)} mil`;
  return `${CURRENCIES[cur][0]}\u00a0${txt.replace(" ", "\u00a0")}`;
}

function contractHTML(id) {
  const c = state.contracts?.players?.[id];
  if (!c || !c.by.length) return "";
  const season = state.contracts.season, m = (v) => esc(fmtMoney("nfl", v));
  const paid = c.by.filter((y) => y[1] > 0), now = c.by.find((y) => y[0] === season);
  const end = paid.length ? paid[paid.length - 1][0] : season;
  const rows = [
    ["Contrato", `${c.y > 0 ? `${c.y} ano${c.y > 1 ? "s" : ""} · ` : ""}${m(c.v)}`],
    ["Assinado em", `${c.s}, vai até ${end}`],
    c.y > 1 && ["Média por ano", m(c.a)],
    c.g > 0 && ["Garantido", m(c.g)],
    now && ["Salário em " + season, m(now[1])],
    now && ["Cap hit em " + season, m(now[2])],
  ].filter(Boolean);
  const table = c.by.length > 1 ? `<details class="contract-years"><summary>Ano a ano</summary><table><thead><tr><th>Ano</th><th>Salário</th><th>Cap hit</th></tr></thead><tbody>${c.by
    .map(([y, cash, cap]) => `<tr><td>${y}</td><td>${m(cash)}</td><td>${m(cap)}</td></tr>`).join("")}</tbody></table></details>` : "";
  return `<h2>Contrato</h2><div class="card"><dl class="bio">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>${table}</div><p class="legend">Contratos: Over The Cap, via nflverse</p>`;
}
// preenche o espaço da página do jogador quando os dados chegam
async function fillContract(id, here) {
  try { await loadMoney(); } catch (e) { return; }
  const el = document.getElementById("contract");
  if (el && location.hash === here) el.innerHTML = contractHTML(id);
}

function capHTML(id) {
  const d = state.contracts, t = d?.teams?.[id];
  if (!t) return '<p class="muted">Salary cap indisponível agora.</p>';
  const pct = d.cap ? (t.used / d.cap) * 100 : null, m = (v) => esc(fmtMoney("nfl", v));
  const max = t.top[0]?.[0] || 1;
  return `<div class="card cap">
    <div class="cap-top"><div class="fact"><b>${m(t.used)}</b><span>Elenco em ${d.season}</span></div>
      ${d.cap ? `<div class="fact"><b>${m(d.cap)}</b><span>Teto da NFL</span></div><div class="fact"><b>${Math.round(pct)}%</b><span>Do teto</span></div>` : ""}</div>
    ${pct != null ? `<div class="cap-bar"><i style="width:${Math.min(100, pct).toFixed(1)}%"></i></div>` : ""}
    <h3>Maiores cap hits</h3>
    <ol class="cap-list">${t.top.map(([v, pid, name]) => `<li><span class="tx-shot">${pid ? img(headshot("nfl", pid)) : ""}</span><span class="who"><b>${pid ? `<a href="${playerHref("nfl", pid)}">${esc(name)}</a>` : esc(name)}</b><i class="cap-line"><i style="width:${((v / max) * 100).toFixed(1)}%"></i></i></span><span class="val">${m(v)}</span></li>`).join("")}</ol>
  </div><p class="legend">Contratos: Over The Cap, via nflverse. Sem o dinheiro ainda contado de quem já saiu (dead money).</p>`;
}
async function fillCap(id, here) {
  await loadMoney().catch(() => {});
  const el = document.getElementById("cap");
  if (el && location.hash === here) el.innerHTML = capHTML(id);
}
