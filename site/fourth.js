/* 4ª descida da NFL: chance de vencer indo para a jogada, chutando o field goal ou devolvendo no punt.
   Mesma ideia do nfl4th (github.com/nflverse/nfl4th, licença MIT), com modelos próprios treinados por scripts/train_fourth.py. Não vale para a prorrogação. */
"use strict";

let m4 = null; // data/fourth-nfl.json
const loadFourth = () => (m4 ? Promise.resolve(m4) : load("fourth-nfl").then((d) => (m4 = d)).catch(() => null));

// Situação: sd (diferença de pontos de quem tem a bola), gs (segundos até o fim do jogo), yl (jardas até a end zone), to e dto (timeouts de quem ataca e de quem defende),
// recv (1 se quem tem a bola recebe o kickoff do 2º tempo), spread (por quantos pontos quem tem a bola é favorito)
function wpNet(s) {
  const left = s.gs / 3600, hs = s.gs > 1800 ? s.gs - 1800 : s.gs;
  const x = [s.sd / 14, Math.max(-8, Math.min(8, (s.sd / Math.sqrt(s.gs + 30)) * 4)), left, Math.sqrt(left), hs / 1800, Math.sqrt(hs / 1800), s.yl / 100, s.to / 3, s.dto / 3, s.gs > 1800 ? s.recv : 0,
    (s.spread / 7) * Math.exp(-4 * (1 - left)), (s.spread / 7) * left];
  const layer = (v, i) => m4.wp.b[i].map((b, j) => v.reduce((sum, a, k) => sum + a * m4.wp.w[i][k][j], b));
  return 1 / (1 + Math.exp(-layer(layer(layer(x, 0).map(Math.tanh), 1).map(Math.tanh), 2)[0]));
}
// chance de vitória de quem tem a 1ª descida, já com o tempo da jogada descontado (sec)
function wpFirst(s, sec) {
  const half1 = s.gs > 1800, gs = s.gs - sec;
  if (half1 && gs <= 1800) { // acabou o 1º tempo: kickoff do 2º
    const k = { ...s, gs: 1800, yl: m4.kick, to: 3, dto: 3, recv: 0 };
    return s.recv ? wpNet(k) : 1 - wpNet({ ...k, sd: -s.sd, spread: -s.spread });
  }
  if (gs <= 0) return s.sd > 0 ? 1 : s.sd < 0 ? 0 : 0.5;
  if (s.sd > 0 && gs <= 42 * (3 - s.dto)) return 1; // dá para ajoelhar até o fim
  return wpNet({ ...s, gs, yl: Math.max(1, Math.min(99, s.yl)) });
}
// a mesma situação vista pelo adversário, que fica com a bola a yl jardas da end zone
const flip4 = (s, yl, sd = s.sd) => ({ ...s, sd: -sd, yl, to: s.dto, dto: s.to, recv: s.gs > 1800 ? 1 - s.recv : 0, spread: -s.spread });
const wpLost = (s, yl, sec, sd) => 1 - wpFirst(flip4(s, yl, sd), sec);
const mean4 = (list) => list.reduce((a, b) => a + b, 0) / list.length;

function convProb(togo, yl, spread) {
  const c = m4.conv, goal = togo >= yl ? 1 : 0, lt = Math.log(togo);
  const z = [1, lt, togo, togo === 1 ? 1 : 0, goal, goal * lt, Math.max(0, 20 - yl) / 20, spread / 7, 1, lt].reduce((s, v, i) => s + v * c[i], 0);
  return 1 / (1 + Math.exp(-z));
}
function fgProb(yl) {
  const kd = yl + 18, p = 1 / (1 + Math.exp(-(m4.fg[0] + (m4.fg[1] * kd) / 10 + (m4.fg[2] * Math.max(0, kd - 57)) / 10)));
  return p * Math.max(0, Math.min(1, (75 - kd) / 10));
}
// depois do touchdown vale a melhor escolha entre o extra point e a conversão de 2 pontos
function wpTouchdown(s, sec) {
  const after = (pts) => wpLost(s, m4.kick, sec, s.sd + pts), none = after(6);
  return Math.max(0.945 * after(7) + 0.055 * none, 0.485 * after(8) + 0.515 * none);
}
// { go, fg, punt: chance de vitória; conv, make: chance de dar certo }; fg e punt ficam null onde ninguém faz isso
function fourthDown(s) {
  const togo = Math.max(1, Math.min(s.togo, s.yl)), hs = s.gs > 1800 ? s.gs - 1800 : s.gs;
  const i = m4.edges.filter((e) => e <= togo).length - 1, conv = convProb(togo, s.yl, s.spread);
  const run = hs > 300 ? 37 : hs > 120 ? 28 : 12; // o relógio segue depois da 1ª descida; no fim do tempo os times correm
  const good = mean4(m4.beyond[i].map((b) => { const yl = s.yl - togo - b; return yl <= 0 ? wpTouchdown(s, 6) : wpFirst({ ...s, yl }, run); }));
  const fail = wpLost(s, Math.max(1, 100 - s.yl + Math.min(m4.short[i], togo - 1)), 6);
  const make = fgProb(s.yl), out = { go: conv * good + (1 - conv) * fail, conv, fg: null, make, punt: null };
  if (make > 0.05) out.fg = make * wpLost(s, m4.kick, 6, s.sd + 3) + (1 - make) * wpLost(s, Math.min(80, Math.max(1, 100 - s.yl - 8)), 6);
  if (s.yl > 32) {
    const P = m4.punt, k = Math.max(0, Math.min(P.length - 1.001, (s.yl - P[0][0]) / 5)), a = P[Math.floor(k)][1], b = P[Math.floor(k) + 1][1], f = k % 1;
    out.punt = mean4(a.map((v, j) => wpLost(s, v + (b[j] - v) * f, 9)));
  }
  return out;
}

// ------------------------------------------------------------------ na página do jogo
const clockSec = (c) => { const [m, s] = String(c || "0:00").split(":").map(Number); return m * 60 + (s || 0); };
const pct4 = (v) => `${Math.round(v * 100)}%`;
const NEAR4 = 0.015; // menos que isso, tanto faz
// jardas até a end zone; nos punts do mandante o yardsToEndzone da ESPN vem trocado, e o texto ("BAL 36") vem certo
function toGoal4(x, team) {
  const [side, n] = String(x?.possessionText || "").split(" ");
  return !n ? (side === "50" ? 50 : x?.yardsToEndzone || 0) : side === team?.abbreviation ? 100 - n : +n;
}
// todas as jogadas com o placar de antes, os timeouts e quem recebe o kickoff do 2º tempo
function fourthGame(d, home, away) {
  const line = (d.pickcenter || [])[0], close = parseFloat(line?.pointSpread?.home?.close?.line), fav = -(Number.isFinite(close) ? close : line?.spread || 0);
  const opened = d.drives?.previous?.[0]?.team?.id || d.drives?.current?.team?.id, used = { [home.team.id]: 0, [away.team.id]: 0 }, H = home.team.id;
  let hs = 0, as = 0, half = 1;
  const at = (id, q, clock, togo, yl) => ({ sd: id === H ? hs - as : as - hs, gs: (4 - q) * 900 + clockSec(clock), yl, togo, to: 3 - used[id], dto: 3 - used[id === H ? away.team.id : H],
    recv: q <= 2 && id !== opened ? 1 : 0, spread: id === H ? fav : -fav });
  const list = pfPlays(d).map((p) => {
    const q = p.period?.number || 1, h = q > 2 ? 2 : 1, st = p.start || {}, id = st.team?.id, yl = toGoal4(st, [home, away].find((c) => c.team.id === id)?.team);
    if (h !== half) { half = h; used[H] = used[away.team.id] = 0; }
    const s = st.down === 4 && yl > 0 && q <= 4 && id in used ? at(id, q, p.clock?.displayValue, st.distance, yl) : null;
    if (s && p.scoringPlay) s.gs += 5; // nos pontos o relógio da ESPN é o do fim da jogada
    // pedido de tempo, ou desafio perdido ("Washington challenged the ... (Timeout #1.)")
    const t = /^\s*Timeout #(\d) by (\w+)/.exec(p.text || ""), ch = !t && /([\w. ]+) challenged the .*\(Timeout #(\d)/.exec(p.text || "");
    if (t || ch) {
      const abbr = t && ({ LA: "LAR", WAS: "WSH", BLT: "BAL", CLV: "CLE", HST: "HOU", ARZ: "ARI" }[t[2]] || t[2]);
      const who = [home, away].find((c) => (t ? c.team.abbreviation === abbr : ch[1].endsWith(c.team.displayName) || ch[1].endsWith(c.team.location)));
      if (who) used[who.team.id] = Math.min(3, +(t ? t[1] : ch[2]));
    }
    hs = p.homeScore ?? hs; as = p.awayScore ?? as;
    return { p, s, id };
  });
  return { list, at };
}
const FOURTH_KINDS = [["go", "Arriscar"], ["fg", "Field goal"], ["punt", "Punt"]];
// a melhor escolha, ou "" quando as duas primeiras são quase iguais
function best4(o) {
  const k = FOURTH_KINDS.map(([x]) => x).filter((x) => o[x] != null).sort((a, b) => o[b] - o[a]);
  return k[1] && o[k[0]] - o[k[1]] < NEAR4 ? "" : k[0];
}
// ao vivo, antes da jogada: as escolhas lado a lado
function fourthNow(d, comp, home, away) {
  const last = pfPlays(d).pop(), e = last?.end, q = comp.status?.period || last?.period?.number, team = [home, away].find((c) => c.team.id === e?.team?.id), yl = toGoal4(e, team?.team);
  if (!m4 || e?.down !== 4 || !(yl > 0) || q > 4 || !team) return "";
  const o = fourthDown(fourthGame(d, home, away).at(team.team.id, q, comp.status?.displayClock || last.clock?.displayValue, e.distance, yl)), top = best4(o);
  const sub = { go: `converte ${pct4(o.conv)}`, fg: `acerta ${pct4(o.make)}`, punt: "" };
  return `<div class="fourth"><h3>Vale arriscar a 4ª descida?</h3><p class="muted small">${esc(team.team.shortDisplayName || team.team.name || team.team.abbreviation)}: chance de vitória</p>
    <div class="fourth-row">${FOURTH_KINDS.filter(([k]) => o[k] != null).map(([k, name]) => `<div class="${k === top ? "best" : ""}"><span>${name}</span><b>${pct4(o[k])}</b><small>${sub[k]}</small></div>`).join("")}</div></div>`;
}
// na aba Jogadas: cada 4ª descida do jogo, com o que o time fez
function fourthList(d, home, away) {
  if (!m4) return "";
  const rows = fourthGame(d, home, away).list.map(({ p, s, id }) => {
    const type = p.type?.text || "", text = p.text || "";
    if (!s || /penalty|timeout|end |warning/i.test(type) || /no play\./i.test(text)) return null;
    const did = /punt/i.test(type) || /\bpunts\b/.test(text) ? "punt" : /field goal/i.test(type + text) ? "fg" : "go", o = fourthDown(s);
    if (o[did] == null) return null;
    const max = Math.max(...FOURTH_KINDS.map(([k]) => o[k] ?? 0)), lost = max - o[did], t = (id === home.team.id ? home : away).team;
    return `<li>${img(t.logo || t.logos?.[0]?.href, t.abbreviation, "dlogo")}<div><span class="muted small">${esc(qLabel(p.period?.number || 1))} ${esc(p.clock?.displayValue || "")} · ${esc(p.start.downDistanceText || "")}</span>
      <div class="fourth-opts">${FOURTH_KINDS.filter(([k]) => o[k] != null).map(([k, name]) => `<span class="${k === did ? "did" : ""}">${name} <b>${pct4(o[k])}</b></span>`).join("")}</div></div>
      ${lost >= NEAR4 ? `<span class="fourth-lost">${signed(-lost * 100, 1)}</span>` : '<span class="fourth-ok" role="img" aria-label="Boa escolha">✓</span>'}</li>`;
  }).filter(Boolean).reverse();
  return rows.length ? `<details class="sec" open><summary><h2>4ª descida <span class="muted small">· chance de vitória em cada escolha</span></h2></summary><ul class="card fourth-list">${rows.join("")}</ul><p class="muted small">Dados: ${NFLVERSE}.</p></details>` : "";
}

if (typeof module !== "undefined") module.exports = { fourthDown, toGoal4, set: (d) => { m4 = d; } };
