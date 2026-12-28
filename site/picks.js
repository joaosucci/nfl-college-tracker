// ------------------------------------------------------------------ O que assistir hoje
// Nota de cada jogo, de 0 a 1: força dos dois times (45%), equilíbrio esperado (35%) e peso na briga por playoff (20%).
// Usa o FPI e as chances de playoff da ESPN, já salvos em state[liga].odds.
"use strict";
function pickScore(lg, g) {
  const T = state[lg]?.odds?.teams || {};
  const home = g.teams.find((t) => t.homeAway === "home") || g.teams[0];
  const away = g.teams.find((t) => t !== home);
  const h = T[home?.id], a = T[away?.id];
  if (h?.fpi == null || a?.fpi == null) return null;
  // college tem 138 times: só os 50 melhores contam como fortes, senão um time mediano valeria mais que um bom da NFL
  const n = lg === "cfb" ? 50 : Object.keys(T).length;
  const strength = Math.max(0, 1 - ((h.fpiRank || n) + (a.fpiRank || n)) / 2 / n);
  const bowl = lg === "cfb" && (g.season === 3 || /Bowl/i.test(g.note || "")); // campo neutro
  const wp = winProb(h.fpi + (bowl ? 0 : 2), a.fpi);
  const balance = 1 - Math.abs(wp - 50) / 50;
  const open = (x) => { const p = (x.playoffs || 0) / 100; return 4 * p * (1 - p); }; // máximo com 50% de chance, zero se já decidido
  const knockout = /Playoff|Wild Card|Divisional|Championship|Super Bowl/i.test(g.note || "") && !/^FCS/.test(g.note);
  const stakes = knockout ? 1 : bowl ? 0 : (open(h) + open(a)) / 2;
  return 0.45 * strength + 0.35 * balance + 0.2 * stakes;
}
// xs: jogos de um dia, [{ lg, g }]. Os jogos dos seus times entram sempre, além dos 3.
function dayPicks(xs) {
  const mine = xs.filter((x) => x.g.teams.some((t) => favs.has(x.lg, t.id)));
  const best = xs.filter((x) => !mine.includes(x)).map((x) => ({ ...x, s: pickScore(x.lg, x.g) })).filter((x) => x.s != null).sort((a, b) => b.s - a.s).slice(0, 3);
  const byTime = (a, b) => new Date(a.g.date) - new Date(b.g.date);
  return [...mine.sort(byTime), ...best.sort(byTime)];
}
// canal no Brasil em poucas letras; o "?" marca o que é estimativa
function pickTV(lg, g) {
  const b = brTV(lg, g);
  if (!b) return "";
  const short = (ks) => ks.filter((k) => !["gamepass", "disney", "globoplay"].includes(k)).map((k) => BR[k].n.replace(/ \(.*/, "")).join("/");
  const sure = short(b.sure), maybe = short(b.maybe);
  return sure || (maybe ? `${maybe}?` : "Game Pass");
}
function picksHTML(xs) {
  if (xs.length <= 3) return ""; // com poucos jogos, a lista do dia já responde
  const rows = dayPicks(xs).filter((x) => x.g.state !== "post"); // o que acabou sai, sem dar lugar a jogo pior
  if (!rows.length) return "";
  return `<div class="picks"><h4>O que assistir hoje</h4>${rows.map(({ lg, g }) => {
    const away = g.teams.find((t) => t.homeAway === "away") || g.teams[1], home = g.teams.find((t) => t !== away);
    const fav = g.teams.some((t) => favs.has(lg, t.id));
    const time = g.state === "in" ? '<span class="live">AO VIVO</span>' : esc(new Date(g.date).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }));
    return `<a class="pick" href="${gameHref(lg, g.id)}"><span class="pick-t">${time}</span><span class="pick-g">${sides(lg, away, home).map((t) => `${img(t.logo)}<b>${esc(shortName(lg, t))}</b>`).join('<span class="muted">x</span>')}${fav ? ' <span class="pick-f">★</span>' : ""}</span><span class="pick-tv">${esc(pickTV(lg, g))}</span></a>`;
  }).join("")}</div>`;
}
