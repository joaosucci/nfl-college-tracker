/* Campo animado do jogo ao vivo.
   Dado real (ESPN): quem fez a jogada, de onde saiu, onde terminou, jardas, lado (left/middle/right),
   onde o passe foi recebido ou interceptado, faltas e pontuação.
   Estimado: a curva exata do caminho, a posição na largura do campo e quem entregou a bola na corrida. */

// ------------------------------------------------------------------ Leitura da jogada
const PF_SKIP = /timeout|warning|end (of|period)|coin toss|^end /i;
const pfAnimatable = (p) => !!p && !PF_SKIP.test(p.type?.text || "") && !/^(END |timeout|official timeout)/i.test(p.text || "") && p.start?.yardLine != null;
// siglas que a NFL usa no texto da jogada e a ESPN escreve diferente
const PF_CODES = { ARZ: "ARI", BLT: "BAL", CLV: "CLE", HST: "HOU", WAS: "WSH", LA: "LAR" };
const PF_SPOT = "(?:the )?([A-Z][A-Z&]{1,5}) ?-?(\\d{1,2})(?!\\d)";

function pfPlays(d) {
  const prev = d.drives?.previous || [], cur = d.drives?.current;
  const all = [...prev];
  if (cur) { const i = all.findIndex((x) => x.id === cur.id); if (i >= 0) all[i] = cur; else all.push(cur); }
  return all.flatMap((dr) => dr.plays || []);
}

// contexto do jogo: times, cores, siglas usadas nos textos e nomes dos jogadores
function pfContext(d, lg) {
  const comp = d.header?.competitions?.[0] || {};
  const cs = comp.competitors || [];
  const side = (ha) => {
    const t = (cs.find((c) => c.homeAway === ha) || {}).team || {};
    const c = teamColor(lg, t);
    return { id: String(t.id), abbr: t.abbreviation || "", color: c.startsWith("#") ? c : "#555555", alt: /^[0-9a-f]{6}$/i.test(t.alternateColor || "") ? `#${t.alternateColor}` : "#ffffff",
      name: (lg === "nfl" ? t.name : t.location) || t.shortDisplayName || t.abbreviation || "" };
  };
  const ctx = { lg, event: d.header?.id, home: side("home"), away: side("away"), roster: [], votes: {} };
  (d.boxscore?.players || []).forEach((tm) => (tm.statistics || []).forEach((s) => (s.athletes || []).forEach(({ athlete: a }) => {
    if (a?.id && !ctx.roster.some((x) => x.id === String(a.id))) ctx.roster.push({ id: String(a.id), n: a.displayName || "", j: a.jersey, t: String(tm.team?.id) });
  })));
  // aprende a que time pertence cada sigla comparando o texto com a posição final informada
  pfPlays(d).forEach((p) => {
    if (!/^(Rush|Pass Reception)$/.test(p.type?.text || "") || p.end?.yardLine == null || /penalty/i.test(p.text)) return;
    const m = (p.text || "").match(new RegExp(` to ${PF_SPOT}`));
    if (!m || +m[2] === 50) return;
    const v = (ctx.votes[m[1]] = ctx.votes[m[1]] || { home: 0, away: 0 });
    if (p.end.yardLine === +m[2]) v.home++;
    else if (p.end.yardLine === 100 - m[2]) v.away++;
  });
  return ctx;
}
function pfSide(ctx, code) {
  const v = ctx.votes[code];
  if (v && v.home !== v.away) return v.home > v.away ? "home" : "away";
  const c = PF_CODES[code] || code;
  if (c === ctx.home.abbr) return "home";
  if (c === ctx.away.abbr) return "away";
  const sub = (s) => { let i = 0; for (const ch of s.toUpperCase()) if (ch === c[i]) i++; return i === c.length; };
  const h = sub(ctx.home.name), a = sub(ctx.away.name);
  return h !== a ? (h ? "home" : "away") : null;
}
const pfYard = (ctx, code, n) => { if (+n === 50) return 50; const s = pfSide(ctx, code); return s ? (s === "home" ? +n : 100 - n) : null; };
// todas as posições citadas depois de uma palavra (to / at), na escala 0-100 a partir da end zone do mandante
function pfSpots(ctx, txt, word) {
  const out = [];
  const re = new RegExp(`\\b${word} (?:${PF_SPOT}|(50)\\b)`, "g");
  let m;
  while ((m = re.exec(txt))) { const y = m[3] ? 50 : pfYard(ctx, m[1], m[2]); if (y != null) out.push(y); }
  return out;
}

const pfLast = (n) => String(n || "").replace(/^#\d+\s*/, "").replace(/^[A-Z][a-z']{0,2}\.(?=\S)/, "").trim();
function pfFind(ctx, name, teamId) {
  const m = String(name || "").trim().match(/^(?:#(\d+)\s*)?(?:([A-Z][A-Za-z']{0,2})\.)?\s*(.+)$/);
  if (!m) return null;
  const norm = (x) => foldK(x).replace(/\s+(jr|sr|ii|iii|iv|v)$/, "").replace(/\s+/g, " ").trim();
  const last = norm(m[3]), ini = foldK(m[2] || "");
  const pool = ctx.roster.filter((r) => r.t === String(teamId));
  let hit = pool.filter((r) => { const full = norm(r.n); if (!ini) return full === last; return full.startsWith(ini) && full.endsWith(` ${last}`); });
  if (hit.length > 1 && m[1]) { const j = hit.filter((r) => String(r.j) === m[1]); if (j.length) hit = j; }
  return hit.length === 1 ? hit[0] : null;
}

// limpa o texto: decisão revertida, avisos de lesão, extra point e faltas ficam separados
function pfText(p) {
  let t = String(p.text || "").replace(/\s+/g, " ").trim();
  const rev = t.match(/(?:was|been) REVERSED\.\s*(.+)$/);
  if (rev && rev[1].length > 15) t = rev[1];
  t = t.replace(/\(Original Play.*$/i, "").replace(/The previous play is under.*$/i, "").replace(/\*\* Injury Update:.*?(?=PENALTY|\*\*|$)/gi, "").replace(/The Replay Official.*$/i, "").trim();
  const pen = t.match(/PENALTY.*$/i);
  let main = pen ? t.slice(0, pen.index) : t;
  const td = main.search(/TOUCHDOWN/);
  if (td >= 0) main = main.slice(0, td + 9);
  main = main.replace(/^\(\d*:\d\d\)\s*/, "").replace(/^(\([^)]*\)\s*)+/, "").replace(/^(No Huddle-Shotgun|No Huddle|Shotgun)\s+/i, "")
    .replace(/^.*reported in as eligible\.\s+/, "").replace(/^Direct snap to \S+\s+/, "").replace(/^Kneel down by (.+?) at /, "$1 kneels at ").trim();
  return { full: t, main, pen: pen ? pen[0] : "", gun: /shotgun/i.test(t) };
}
const PF_STOP = "(?= to | for | at | ran | pushed | caught | thrown | broken | QB hurried | return | INTERCEPTED| intercepted| \\(| \\[|, |\\.\\s*$|\\.\\s+(?:[A-Z*]{2}|The |Penalty)|$)";
const pfNm = (txt, re) => { const m = txt.match(new RegExp(re.replace("@", `(.+?)${PF_STOP}`))); return m ? m[1].trim() : ""; };
const pfTackler = (txt) => {
  const all = [...txt.matchAll(/\(([^()]*)\)/g)].map((m) => m[1]).filter((s) => /^(#\d+ )?[A-Z][a-z']{0,2}\.\S/.test(s) || /^sack split by/.test(s));
  return all.length ? all[all.length - 1].replace(/^sack split by /, "").split(/;|,| and /)[0].trim() : "";
};
const pfHash = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const PF_CY = 160 / 6; // meio do campo na largura (53,3 jardas)
const pfClampY = (y) => Math.max(2.5, Math.min(50.8, y));

// monta o roteiro da jogada: quem aparece, por onde anda, onde a bola vai
function pfScript(p, ctx, parts, before) {
  const type = p.type?.text || "";
  const T = pfText(p), s = T.main;
  const offId = String(p.start?.team?.id || "");
  const off = offId === ctx.away.id ? "away" : "home", def = off === "home" ? "away" : "home";
  const dir = off === "home" ? 1 : -1;
  const los = 10 + p.start.yardLine;
  const seed = pfHash(p.id), flip = seed % 2 ? 1 : -1;
  const cy = PF_CY + ((seed >> 3) % 7) - 3;
  const at = (dx, dy) => ({ x: Math.max(1, Math.min(119, los + dir * dx)), y: pfClampY(cy + dir * dy) });
  const abs = (yl, y) => ({ x: Math.max(1, Math.min(119, 10 + yl)), y: pfClampY(y) });
  const S = { id: p.id, off, dir, los, actors: [], ball: [], trails: [], marks: [], end: 0, tdSide: null, tag: "", text: "", sub: "", noPlay: false, fail: false };

  const used = new Set();
  const byRole = (roles) => { for (const r of roles) { const x = (parts || []).find((q) => q.type === r && !used.has(q.id)); if (x) return x.id; } return null; };
  // cria o jogador: a foto vem do id informado pela ESPN; se faltar, procura pelo nome no box score
  const actor = (side, name, roles, keys, o = {}) => {
    const found = name ? pfFind(ctx, name, ctx[side].id) : null;
    const id = found?.id || byRole(roles) || null;
    const known = id ? ctx.roster.find((r) => r.id === id) : null;
    if (!name && !known) return null;
    if (id) used.add(id);
    const full = known?.n || String(name).replace(/^#\d+\s*/, "");
    const a = { side, id, name: full, last: name ? pfLast(name) : full.split(" ").slice(1).join(" ") || full, keys, main: !!o.main, small: !!o.small };
    S.actors.push(a);
    return a;
  };
  const key = (a, t, pt) => { if (a) a.keys.push({ t, x: pt.x, y: pt.y }); };
  const carry = (t0, t1, a, pt) => S.ball.push({ k: "carry", t0, t1, a, from: pt, to: pt });
  const fly = (t0, t1, from, to, h, a, b) => S.ball.push({ k: "fly", t0, t1, from, to, h, a, b });
  const trail = (t0, t1, kind) => S.trails.push({ t0, t1, kind });
  const mark = (t, text, kind = "") => S.marks.push({ t, text, kind });
  const yds = (n) => `${Math.abs(n)} jarda${Math.abs(n) === 1 ? "" : "s"}`;
  const nice = (a, n) => a?.name || String(n || "").replace(/^#\d+\s*/, "");

  const isTD = /touchdown/i.test(type) || /TOUCHDOWN(?! nullified)/.test(T.full) || (p.scoringPlay && p.scoringType?.name === "touchdown");
  const endY = p.end?.yardLine;
  const noPlay = /no play/i.test(T.full) || type === "Penalty";
  const ob = /\b(ran|pushed) ob\b|out of bounds/i.test(s);
  const sideDy = /\bleft\b/.test(s) ? -1 : /\bright\b/.test(s) ? 1 : 0;

  // corre com a bola de um ponto a outro, com uma curva leve; devolve o tempo final
  const run = (a, t, from, to, kind = "run", side2) => {
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const dur = Math.max(0.5, Math.min(3.4, 0.45 + dist / 14));
    key(a, t, from);
    if (dist > 7) key(a, t + dur * 0.5, { x: (from.x + to.x) / 2, y: pfClampY((from.y + to.y) / 2 + flip * Math.min(3.5, dist * 0.12)) });
    key(a, t + dur, to);
    carry(t, t + dur, a, to);
    trail(t, t + dur, kind + (side2 || ""));
    return t + dur;
  };
  const tackle = (side, name, t, pt, d2) => {
    if (isTD || !name) return;
    actor(side, name, ["tackler", "assistedBy"], [{ t: Math.max(0, t - 1.5), x: pt.x + d2 * 8, y: pfClampY(pt.y + flip * 7) }, { t, x: pt.x + d2 * 1.2, y: pfClampY(pt.y + flip * 0.8) }], { small: true });
  };
  const tdAt = (yl) => ({ x: yl >= 50 ? 115 : 5 });
  const finish = (t) => { S.end = Math.max(t, ...S.actors.flatMap((a) => a.keys.map((k) => k.t))); };
  const score = (t, side) => { S.tdSide = side; S.tdT = t; S.tag = "TOUCHDOWN"; };
  // onde a jogada parou antes de aplicar falta
  const stop = (txt, fallback) => { const a = pfSpots(ctx, txt, "to"); return a.length ? a[a.length - 1] : fallback; };
  const plain = !T.pen && String(p.end?.team?.id || "") === offId;

  // --- falta sem jogada
  if (noPlay) {
    S.noPlay = true;
    const from = at(0, 0), to = abs(endY ?? p.start.yardLine, from.y);
    const pm = T.pen.match(/PENALTY on ([A-Z]{2,4})(?:-([^,]+))?, ([^,.]+)/i) || null;
    const cm = pm ? null : T.pen.match(/PENALTY ([A-Z&]+) ([A-Za-z:'\-/ ]+?)(?: \((#\d+ [^)]+)\))?(?= -?\d+ yard|,|\.| declined|$)/);
    const code = pm?.[1] || cm?.[1], who = pm?.[2] || cm?.[3] || "", foul = (pm?.[3] || cm?.[2] || "Penalty").trim();
    const sd = code ? pfSide(ctx, code) : null;
    let a = null;
    if (who && sd) a = actor(sd, who, ["penalized"], [{ t: 0, ...at(sd === off ? -3 : 3, 6 * flip) }], { main: true });
    const moved = Math.round(Math.abs(to.x - from.x));
    S.ball.push({ k: "carry", t0: 0, t1: 1.2, a: null, from, to: from });
    fly(1.2, 2.2, from, to, 0, null, null);
    trail(1.2, 2.2, "pen");
    S.flag = at(-1, 3 * flip);
    mark(0.4, "PENALTY", "flag");
    S.tag = "Penalty";
    S.text = `${foul}${sd ? ` · ${ctx[sd].abbr}` : ""}${a ? ` · ${nice(a)}` : ""}`;
    S.sub = moved ? `${yds(moved)} de falta. A jogada não valeu.` : "A jogada não valeu.";
    finish(2.3);
    return S;
  }

  // --- field goal
  if (/field goal/i.test(type)) {
    const kn = pfNm(s, "^@").replace(/ \d+ yard.*$| field goal.*$/i, "").replace(/ \d+ Yd.*$/i, "");
    const spot = at(-7.5, 0);
    const long = p.statYardage && !/touchdown|blocked/i.test(type) ? p.statYardage : +(s.match(/(\d+) (?:yard|yd) field goal/i) || s.match(/from (\d+) yards/i) || [])[1] || Math.round((dir > 0 ? 100 - p.start.yardLine : p.start.yardLine) + 17);
    const nm = /Return of Blocked/i.test(s) ? "" : kn;
    const k = actor(off, nm, ["kicker"], [{ t: 0, ...at(-10.5, -2.2) }, { t: 0.7, ...at(-10.5, -2.2) }, { t: 1.15, ...at(-8, -0.6) }], { main: true });
    S.ball.push({ k: "fly", t0: 0.3, t1: 0.65, from: at(0, 0), to: spot, h: 0.6 });
    const gx = dir > 0 ? 119.6 : 0.4;
    if (/blocked/i.test(type)) {
      const bl = pfNm(s, "BLOCKED \\(@").replace(/\).*$/, "") || (s.match(/blocked by (#?\d* ?\S+)/) || [])[1] || "";
      const hit = at(-3.5, 1);
      actor(def, bl, ["blocker", "passDefender"], [{ t: 0.2, ...at(1.5, 3) }, { t: 1.35, ...hit }], { small: !isTD });
      fly(1.15, 1.35, spot, hit, 1);
      const loose = at(-7, 5 * flip);
      fly(1.35, 2, hit, loose, 1.5);
      trail(1.15, 2, "kick");
      mark(1.35, "BLOCKED", "bad");
      let t = 2;
      if (isTD) {
        const rn = (T.full.match(/^(.+?) \d+ Yd Return/) || [])[1] || "";
        const r = actor(def, rn, ["scorer", "returner"], [{ t: 0.8, ...at(3, 8 * flip) }], { main: true });
        t = run(r, 2, loose, { ...tdAt(endY), y: loose.y }, "run", " d");
        score(t, def);
        S.sub = r ? `${nice(r)} levou até a end zone.` : "";
      }
      S.tag = S.tag || "FG bloqueado"; S.fail = !isTD;
      S.text = `Field goal de ${yds(long)} de ${nice(k, nm) || ctx[off].abbr} bloqueado`;
      finish(t);
      return S;
    }
    const good = /good/i.test(type);
    const wide = /wide left|left upright/i.test(s) ? -1 : /wide right|right upright/i.test(s) ? 1 : 0;
    const short = /short/i.test(s) && !good;
    const to = { x: short ? gx - dir * 5 : gx, y: PF_CY + dir * (good ? 0 : wide * 5 || (short ? 0 : 5 * flip)) };
    const t1 = 1.15 + Math.max(1.1, Math.min(2.1, long / 28));
    fly(1.15, t1, spot, to, 7 + long / 8);
    trail(1.15, t1, "kick");
    mark(t1, good ? "IT'S GOOD!" : "NO GOOD", good ? "good" : "bad");
    S.tag = good ? "Field goal" : "FG errado"; S.fail = !good; S.fg = good;
    S.text = `${nice(k, nm)}: field goal de ${yds(long)}`;
    S.sub = good ? "Entrou, 3 pontos." : short ? "Curto." : wide ? `Para fora, ${wide < 0 ? "à esquerda" : "à direita"}.` : "Não entrou.";
    finish(t1);
    return S;
  }

  // --- kickoff e punt
  // fumble no retorno: o tipo que a ESPN manda é só "Fumble Recovery", então vale também o texto
  const fi = s.search(/ FUMBLES| fumbled? by/);
  const kickText = /fumble/i.test(type) ? (s.match(/^\S+ ?\S* (punts?|kicks|kickoff)(?: onside)? \d+ yards/) || [])[1] || "" : "";
  const punt = /punt/i.test(type + kickText), kick = !punt && /kick/i.test(kickText || (/kickoff/i.test(type) ? type : ""));
  const kickFum = (punt || kick) && fi >= 0 && !/muff|blocked/i.test(T.full);
  let t = 0, spot, carrier = null, carrierSide = off;
  if (punt || kick) {
    const kn = pfNm(s, punt ? "^@" : "^@").replace(/ (onside )?(punts?|kicks?|kickoff)\b.*$/i, "");
    const dist = +(s.match(/(?:punts?|kicks?|kickoff)(?: onside)? (-?\d+) yards/i) || [])[1] || p.statYardage || (punt ? 42 : 62);
    const from = punt ? at(-13, 0) : at(0, 0);
    const back = punt ? at(-14, 0) : at(-8, -3);
    const tb = /touchback/i.test(T.full), blocked = /blocked/i.test(T.full);
    const spots = pfSpots(ctx, kickFum ? s.slice(0, fi + 1) : s, "to");
    const endZ = /to end zone/i.test(s);
    let land = spots.length && !endZ ? spots[0] : p.start.yardLine + dir * dist;
    if (blocked) land = p.start.yardLine - dir * 5;
    if (tb && (land <= 0 || land >= 100 || endZ)) land = dir > 0 ? 103 : -3;
    const lp = abs(land, cy + dir * 7 * flip);
    const k = actor(off, /^(PENALTY|.* Yd)/.test(kn) ? "" : kn, [punt ? "punter" : "kicker"], [{ t: 0, ...back }, { t: 0.7, ...back }, { t: 1.2, ...from }], { small: false });
    if (punt) { S.ball.push({ k: "fly", t0: 0.3, t1: 0.8, from: at(0, 0), to: back, h: 0.8, b: k }); carry(0.8, 1.2, k, from); }
    const t1 = 1.2 + (blocked ? 0.6 : Math.max(1.2, Math.min(2.3, Math.abs(dist) / 28)));
    const rec = T.full.match(/recovered by ([A-Z&]{2,6})[- ]((?:#\d+ )?.+?) at (?:the )?([A-Z&]{2,6}) ?(\d{1,2})/i);
    const fair = /fair catch/i.test(s), muff = /muff/i.test(T.full), down = /downed by/i.test(s);
    let rn = pfNm(s, "fair catch by @") || (s.match(/(?:^|\. )([A-Z][a-z']{0,2}\.[^.()]+?) MUFFS/) || s.match(/muffed by (#\d+ .+?) at /) || [])[1] || "";
    if (!rn) rn = (s.match(/ (#\d+ [^#()]+?) return (?:-?\d+ yards|for loss of)/) || [])[1] || "";
    if (!rn && !tb && !down) rn = (s.match(/(?:\d|zone|Center-[^.]+\.[^.]+|field goal)\. ((?:[A-Z][a-z']{0,2}\.)[^.()]+?(?:\. [A-Z][a-z]+)?) (?:to|for|pushed|ran|MUFFS) /) || [])[1] || "";
    const wait = { x: lp.x + dir * 5, y: pfClampY(lp.y - flip * 2) };
    const r = tb || down || blocked ? null : actor(def, rn, ["returner", ...(muff ? [] : ["scorer"])], [{ t: 0, ...wait }, { t: 1.4, ...wait }, { t: t1, ...lp }], { main: true });
    fly(1.2, t1, from, lp, blocked ? 1.5 : punt ? 12 : 13, punt ? k : null, r);
    trail(1.2, t1, "kick");
    t = t1;
    S.tag = punt ? "Punt" : /onside/i.test(s) ? "Onside kick" : "Kickoff";
    S.text = `${nice(k, kn) || ctx[off].abbr}: ${punt ? "punt" : "kickoff"} de ${yds(dist)}`;
    if (blocked) { mark(t1, "BLOCKED", "bad"); S.text = `${punt ? "Punt" : "Kickoff"} de ${nice(k, kn) || ctx[off].abbr} bloqueado`;
      const sd = rec ? pfSide(ctx, rec[1]) || def : def;
      if (rec) {
        const lo = abs(pfYard(ctx, rec[3], rec[4]) ?? land, lp.y - 5 * flip);
        const a = actor(sd, rec[2], ["recoverer", "returner"], [{ t: 0.6, x: lo.x + dir * 9, y: lo.y }, { t: t1 + 0.6, ...lo }], { main: true });
        fly(t1, t1 + 0.6, lp, lo, 1.2, null, a); trail(t1, t1 + 0.6, "loose");
        t = isTD ? run(a, t1 + 0.6, lo, { ...tdAt(endY), y: lo.y }, "run", " d") : t1 + 0.6;
        S.sub = isTD ? `${nice(a, rec[2])} levou até a end zone.` : `Recuperado por ${nice(a, rec[2])} (${ctx[sd].abbr}).`;
      }
    }
    else if (tb) { mark(t1, "TOUCHBACK"); S.sub = "Touchback."; }
    else if (fair) { mark(t1, "FAIR CATCH"); S.sub = `Fair catch de ${nice(r, rn)}.`; }
    else if (muff) {
      mark(t1, "MUFFED", "bad");
      const y2 = rec ? pfYard(ctx, rec[3], rec[4]) : endY;
      const lo = abs(y2 ?? land, lp.y + 4 * flip);
      fly(t1, t1 + 0.7, lp, lo, 1.2, r, null);
      const sd = rec ? pfSide(ctx, rec[1]) || off : off;
      const a = actor(sd, rec?.[2] || "", ["recoverer"], [{ t: t1 - 0.8, x: lo.x - dir * 9, y: lo.y }, { t: t1 + 0.7, ...lo }], { main: true });
      carry(t1 + 0.7, t1 + 0.8, a, lo);
      t = t1 + 0.8;
      const by = nice(a, rec?.[2]) || ctx[sd].abbr;
      S.sub = `${nice(r, rn)} deixou cair e ${by === nice(r, rn) ? "" : `${by} `}recuperou.`;
    } else if (r) {
      let e = isTD && !kickFum ? null : spots.length > 1 ? spots[spots.length - 1] : T.pen ? null : endY;
      if ((isTD && !kickFum) || e != null) {
        const to = isTD && !kickFum ? { ...tdAt(endY), y: pfClampY(lp.y + 5 * flip) } : abs(e, ob ? (lp.y > PF_CY ? 52 : 1) : lp.y - 6 * flip);
        t = run(r, t1, lp, to, "run", " d");
        tackle(off, pfTackler(s), t, to, dir);
        const ry = Math.round((lp.x - to.x) * dir);
        spot = to;
        S.sub = isTD ? `${nice(r, rn)} retornou até a end zone.` : ry ? `${nice(r, rn)} ${ry > 0 ? "retornou" : "perdeu"} ${yds(ry)}${ry > 0 ? "" : " no retorno"}.` : `Sem retorno de ${nice(r, rn)}.`;
      } else S.sub = `Retorno de ${nice(r, rn)}.`;
    } else if (down) S.sub = "O próprio time parou a bola.";
    else if (/out of bounds/i.test(s)) S.sub = "Saiu pela lateral.";
    if (kickFum && r) {
      spot = spot || lp; carrier = r; carrierSide = def;
      S.text = `${nice(r, rn)} perdeu a bola no retorno do ${punt ? "punt" : "kickoff"}`;
    } else {
      if (isTD) score(t, def);
      finish(t);
      return S;
    }
  }

  // --- jogadas do ataque: passe, sack, corrida (e fumble depois)
  const abort = /FUMBLES \(Aborted\)/.test(s);
  const base = fi >= 0 ? s.slice(0, fi + 1) : s;
  const after = fi >= 0 ? s.slice(fi) : "";
  const isInt = /interception/i.test(type) || /intercepted/i.test(s);
  const isSack = /sacked/i.test(base) || (/^sack/i.test(type) && !abort && !/ pass /.test(base));
  const scoreTxt = s.match(/^(.+?) (-?\d+) Yd (?:pass from (.+?)|Run|Rush)(?= \(|$)/i); // texto curto das pontuações
  const isPass = isInt || / pass /.test(base) || /^pass/i.test(type) || !!scoreTxt?.[3];

  const qbStart = at(T.gun ? -5 : -1.4, 0);
  const snap = (qb, to) => fly(0.35, 0.65, at(0, 0), to, 0.4, null, qb);
  if (kickFum) { /* já desenhado acima: falta só o fumble */ } else if (isSack || abort) {
    const qn = (abort ? s.match(/^(.+?) FUMBLES/) : base.match(/^(.+?) sacked/) || [])?.[1] || "";
    const loss = p.statYardage && !fi ? p.statYardage : null;
    const ys = pfSpots(ctx, base, "at").concat(pfSpots(ctx, base, "to"));
    const y = abort ? pfSpots(ctx, after, "at")[0] : ys[ys.length - 1];
    spot = y != null ? abs(y, cy + 2.5 * flip) : at(loss ?? -7, 2.5 * flip);
    const q = actor(off, qn, ["passer", "fumbler"], [{ t: 0, ...qbStart }, { t: 0.65, ...qbStart }], { main: fi < 0 });
    snap(q, qbStart);
    if (abort) { t = 1; key(q, t, spot); carry(0.65, t, q, spot); }
    else {
      const depth = Math.min(-6, (spot.x - los) * dir + 1.5);
      const drop = at(depth, -1.5 * flip);
      key(q, 1.6, drop); key(q, 2.5, spot); carry(0.65, 2.5, q, spot); trail(0.65, 2.5, "loss"); t = 2.5;
      const dn = pfTackler(base);
      const d = actor(def, dn, ["sackedBy", "tackler"], [{ t: 0.3, ...at(1.5, 8 * flip) }, { t: 1.6, ...at(depth / 2, 7 * flip) }, { t: 2.5, x: spot.x + dir * 1.2, y: spot.y + flip * 0.8 }]);
      mark(t, "SACK", "bad");
      S.tag = "Sack"; S.fail = true;
      const lost = Math.round((los - spot.x) * dir);
      S.text = `${d ? nice(d, dn) : "Sack"} derrubou ${nice(q, qn)}`;
      S.sub = lost > 0 ? `Perda de ${yds(lost)}.` : "";
    }
    carrier = q;
  } else if (isPass) {
    const qn = scoreTxt?.[3] || (base.match(/^(.+?) pass /) || base.match(/^(.+?) spiked/) || [])[1] || "";
    const inc = /incomplete/i.test(base) || /incompletion/i.test(type) || /spiked/.test(base);
    const deep = /\bdeep\b/.test(base);
    const goalDist = dir > 0 ? 100 - p.start.yardLine : p.start.yardLine;
    const rn = scoreTxt?.[3] ? scoreTxt[1] : isInt ? pfNm(base, "intended for @") : pfNm(base, " pass(?: (?:incomplete|complete))?(?: (?:short|deep))?(?: (?:left|middle|right))? to @");
    const drop = at(-7, 0);
    const q = actor(off, qn, ["passer"], [{ t: 0, ...qbStart }, { t: 0.65, ...qbStart }, { t: 1.5, ...drop }]);
    snap(q, qbStart); carry(0.65, 1.7, q, drop);
    // distância do passe: real quando a ESPN informa; senão estimada por short/deep
    const seen = pfSpots(ctx, base, "(?:caught at|thrown to|intercepted by .+? at|INTERCEPTED by .+? at)");
    const gain = isInt || inc ? null : isTD && fi < 0 ? goalDist : p.statYardage ?? 0;
    let air = !isInt && !inc && parts?.air != null ? parts.air : seen.length ? (seen[0] - p.start.yardLine) * dir : null;
    S.airReal = air != null;
    if (air == null) air = inc || isInt ? Math.min(deep ? 24 : 7, goalDist + 6) : gain <= 0 ? gain : Math.min(gain, deep ? Math.max(18, gain * 0.75) : 6);
    if (isTD && !isInt && fi < 0 && air >= goalDist - 1) air = goalDist + 4;
    const lane = sideDy ? sideDy * 13 : 3 * flip;
    const tgt = at(air, lane);
    const line = at(-0.5, sideDy ? sideDy * 16 : 12 * flip);
    const t0 = 1.7, t1 = t0 + Math.max(0.55, Math.min(1.7, 0.3 + Math.hypot(tgt.x - drop.x, tgt.y - drop.y) / 24));
    const r = actor(off, rn, ["receiver"], [{ t: 0, ...line }, { t: 0.65, ...line }], { main: !isInt });
    key(r, t0, { x: line.x + (tgt.x - line.x) * 0.55, y: line.y + (tgt.y - line.y) * 0.15 });
    key(r, t1, isInt ? { x: tgt.x - dir * 2.5, y: tgt.y + 2.2 * flip } : tgt);
    trail(t0, t1, "pass");
    if (/spiked/.test(base)) {
      S.ball.pop(); S.trails.pop(); carry(0.65, 0.8, q, qbStart); fly(0.8, 1.1, qbStart, at(-1, 0), 0);
      if (q) q.keys = [{ t: 0, ...qbStart }];
      S.tag = "Spike"; S.text = `${nice(q, qn)} jogou a bola no chão para parar o relógio`; S.fail = true;
      finish(1.3); return S;
    }
    if (isInt) {
      const im = s.match(/INTERCEPTED by (.+?)(?= \[| \(| at )/i);
      const inm = im ? im[1].replace(/\s*\(.*$/, "") : "";
      const d = actor(def, inm, ["returner", "passDefender"], [{ t: 0.4, ...at(Math.min(air + 5, 200), lane - 7 * flip) }, { t: t1, ...tgt }], { main: true });
      fly(t0, t1, drop, tgt, 2 + Math.abs(air) / 7, q, d);
      mark(t1, "INTERCEPTION", "bad");
      S.tag = "Interceptação"; S.turnover = true;
      S.text = `${nice(d, inm) || ctx[def].abbr} interceptou o passe de ${nice(q, qn)}${rn ? ` para ${nice(r, rn)}` : ""}`;
      t = t1;
      const tail = s.slice((im?.index || 0) + (im?.[0].length || 0));
      const ends = pfSpots(ctx, tail, "to");
      const ey = isTD ? endY : ends.length ? ends[ends.length - 1] : null;
      if (ey != null) {
        const to = isTD ? { ...tdAt(endY), y: pfClampY(tgt.y + 6 * flip) } : abs(ey, ob ? (tgt.y > PF_CY ? 52 : 1) : tgt.y + 4 * flip);
        const ry = Math.round(((isTD ? 10 + endY : to.x) - tgt.x) * -dir);
        if (Math.abs(to.x - tgt.x) > 0.6) { t = run(d, t1, tgt, to, "run", " d"); tackle(off, pfTackler(tail), t, to, dir); }
        S.sub = isTD ? `Pick-six: ${yds(ry)} de retorno.` : ry > 0 ? `Retorno de ${yds(ry)}.` : "Sem retorno.";
      }
      if (isTD) score(t, def);
      carrier = d; carrierSide = def; spot = null;
    } else if (inc) {
      const miss = { x: tgt.x + dir * 2, y: pfClampY(tgt.y + 1.5 * flip) };
      fly(t0, t1, drop, miss, 1.5 + Math.abs(air) / 7, q, null);
      fly(t1, t1 + 0.45, miss, { x: miss.x + dir * 1.8, y: miss.y }, 0.8);
      const pd = pfTackler(base) || pfNm(base, "broken up by @");
      const pa = pd && actor(def, pd, ["passDefender"], [{ t: 0.4, x: tgt.x + dir * 5, y: pfClampY(tgt.y - 5 * flip) }, { t: t1, x: tgt.x + dir * 1.5, y: pfClampY(tgt.y - flip) }], { small: true });
      t = t1 + 0.45;
      mark(t1, "INCOMPLETE", "bad");
      S.tag = "Passe incompleto"; S.fail = true;
      S.text = `${nice(q, qn)}${rn ? ` tentou o passe para ${nice(r, rn)}` : " jogou a bola fora"}`;
      S.sub = pd ? `Defendido por ${nice(pa, pd)}.` : "";
    } else {
      fly(t0, t1, drop, tgt, 1.5 + Math.abs(air) / 7, q, r);
      const ends = pfSpots(ctx, base, "to");
      const ey = isTD && fi < 0 ? null : ends.length ? ends[ends.length - 1] : plain && fi < 0 && endY != null ? endY : p.start.yardLine + dir * gain;
      spot = isTD && fi < 0 ? { ...tdAt(endY), y: tgt.y } : abs(ey, ob ? (tgt.y > PF_CY ? 52 : 1) : tgt.y - 3 * flip);
      t = t1;
      if (isTD && fi < 0 && air >= goalDist) spot = tgt;
      else if (Math.abs(spot.x - tgt.x) > 0.6) t = run(r, t1, tgt, spot);
      else carry(t1, t1 + 0.1, r, tgt);
      if (fi < 0) tackle(def, pfTackler(base), t, spot, dir);
      const g = isTD && fi < 0 ? goalDist : Math.round((spot.x - los) * dir);
      S.tag = "Passe completo";
      S.text = `${nice(q, qn)} para ${nice(r, rn)}: ${g > 0 ? yds(g) : g < 0 ? `perda de ${yds(g)}` : "sem ganho"}`;
      if (S.airReal && g > 0 && !S.sub) { const yac = Math.round(g - Math.min(air, goalDist)); S.sub = yac > 0 && (yac <= g || air < 0) ? `${yds(yac)} depois da recepção.` : ""; }
      if (isTD && fi < 0) score(t, off);
      carrier = r;
    }
  } else {
    // corrida
    const rm = base.match(/^(.+?) (?:scrambles|kneels|rush|left (?:end|tackle|guard)|right (?:end|tackle|guard)|up the middle|to |for |pushed ob|ran ob)/);
    const rn = scoreTxt ? scoreTxt[1] : rm?.[1] || "";
    const kneel = /kneel/i.test(base), scr = /scrambles/.test(base);
    const qbName = before?.[offId] || "";
    const isQB = scr || kneel || (qbName && foldK(pfLast(qbName)) === foldK(pfLast(rn)));
    const width = /end\b/.test(base) ? 13 : /tackle/.test(base) ? 6 : /guard/.test(base) ? 3 : 8;
    const lane = sideDy ? sideDy * width : 1.2 * flip;
    const ends = pfSpots(ctx, base, "to");
    const ey = ends.length ? ends[ends.length - 1] : plain && fi < 0 && endY != null ? endY : p.start.yardLine + dir * (p.statYardage || 0);
    const tdRun = isTD && fi < 0;
    spot = tdRun ? { ...tdAt(endY), y: at(0, lane).y } : abs(ey, ob ? (at(0, lane || flip).y > PF_CY ? 52 : 1) : at(0, lane).y);
    if (kneel) {
      const q = actor(off, rn, ["rusher"], [{ t: 0, ...qbStart }, { t: 0.65, ...qbStart }, { t: 1.3, ...spot }], { main: true });
      snap(q, qbStart); carry(0.65, 1.3, q, spot);
      S.tag = "Kneel"; S.text = `${nice(q, rn)} ajoelhou para gastar o relógio`;
      finish(1.4); return S;
    }
    let from, t0, r;
    if (isQB) {
      from = at(scr ? -7 : -5, 0); t0 = scr ? 1.7 : 1;
      r = actor(off, rn, ["rusher"], [{ t: 0, ...qbStart }, { t: 0.65, ...qbStart }], { main: true });
      snap(r, qbStart); carry(0.65, t0, r, from);
    } else {
      from = at(-5, 1.2 * (sideDy || flip)); t0 = 1.05;
      const qs = at(T.gun ? -5 : -1.4, 0), rb = at(T.gun ? -5.5 : -7.5, T.gun ? -4 * (sideDy || flip) : 0);
      r = actor(off, rn, ["rusher"], [{ t: 0, ...rb }, { t: 0.6, ...rb }], { main: true });
      const q = qbName ? actor(off, qbName, [], [{ t: 0, ...qs }, { t: 0.65, ...qs }, { t: t0, ...at(-4.5, 0) }, { t: t0 + 0.8, ...at(-7, -2 * (sideDy || flip)) }], { small: true }) : null;
      S.guessQB = !!q;
      snap(q || r, qs); carry(0.65, t0, q || r, from);
    }
    const hole = at(0, lane);
    if ((spot.x - los) * dir > 1.5) {
      const d1 = Math.hypot(hole.x - from.x, hole.y - from.y);
      const tm = t0 + 0.3 + d1 / 16;
      key(r, t0, from); key(r, tm, hole);
      carry(t0, tm, r, hole); trail(t0, tm, "run");
      t = run(r, tm, hole, spot);
    } else t = run(r, t0, from, spot);
    if (fi < 0) tackle(def, pfTackler(base), t, spot, dir);
    const g = tdRun ? (dir > 0 ? 100 - p.start.yardLine : p.start.yardLine) : Math.round((spot.x - los) * dir);
    S.tag = scr ? "Scramble" : "Corrida";
    S.text = `${nice(r, rn) || ctx[off].abbr}: ${scr ? "scramble" : "corrida"} ${g > 0 ? `de ${yds(g)}` : g < 0 ? `com perda de ${yds(g)}` : "sem ganho"}`;
    if (g < 0) S.fail = true;
    if (tdRun) score(t, off);
    carrier = r;
  }

  // --- fumble: a bola solta, quem recuperou e o retorno
  if (fi >= 0 && spot) {
    mark(t + 0.05, "FUMBLE", "bad");
    const rec = after.match(/recovered by ([A-Z]{2,5})[- ]((?:#\d+ )?.+?) at (?:the )?([A-Z]{2,5}) ?(\d{1,2})/i);
    const own = !rec && /and recovers/.test(after);
    const ry = rec ? pfYard(ctx, rec[3], rec[4]) : pfSpots(ctx, after, "recovers at")[0];
    const sd = rec ? pfSide(ctx, rec[1]) || (/opponent|opp|return touchdown/i.test(type) ? def : off) : own ? off : /opp|return touchdown/i.test(type) ? def : off;
    const lo = abs(ry ?? endY ?? spot.x - 10, spot.y + 4 * flip);
    if (Math.abs(lo.y - spot.y) < 1) lo.y = pfClampY(spot.y - 4 * flip);
    fly(t, t + 0.7, spot, lo, 1.3, carrier, null);
    trail(t, t + 0.7, "loose");
    const d2 = sd === off ? dir : -dir;
    const sameGuy = own || (rec && carrier && foldK(pfLast(rec[2])) === foldK(carrier.last) && sd === carrierSide);
    let a = carrier;
    if (sameGuy) { key(carrier, t + 0.05, spot); key(carrier, t + 0.7, lo); }
    else a = actor(sd, rec?.[2] || "", ["recoverer", "scorer"], [{ t: t - 0.9, x: lo.x - d2 * 8, y: pfClampY(lo.y + 6 * flip) }, { t: t + 0.7, ...lo }], { main: true });
    t += 0.7;
    const tail = rec ? after.slice(rec.index + rec[0].length) : "";
    const ends = pfSpots(ctx, tail, "to");
    if (isTD) { t = run(a, t, lo, { ...tdAt(endY), y: lo.y }, "run", sd === off ? "" : " d"); score(t, sd); }
    else if (ends.length && Math.abs(10 + ends[ends.length - 1] - lo.x) > 0.6) t = run(a, t, lo, abs(ends[ends.length - 1], lo.y), "run", sd === off ? "" : " d");
    else carry(t, t + 0.1, a, lo);
    S.tag = isTD ? "TOUCHDOWN" : "Fumble"; S.turnover = kickFum ? sd === off : sd !== off;
    S.sub = sameGuy ? "Ele mesmo recuperou." : `Recuperado por ${nice(a, rec?.[2]) || ctx[sd].abbr} (${ctx[sd].abbr}).`;
    if (abort) S.text = `Fumble de ${nice(carrier)}`;
  }
  if (/safety/i.test(type) || /SAFETY/.test(T.full)) { mark(t, "SAFETY", "bad"); S.tag = "Safety"; S.sub = "2 pontos para a defesa."; }
  finish(t);
  return S;
}

// extra point ou conversão de 2 pontos, para a legenda do touchdown
function pfConversion(p) {
  const t = p.text || "";
  if (/two.point.*(fail|no good)/i.test(t)) return "Conversão de 2 pontos falhou.";
  if (/two.point/i.test(t)) return /succe|good|conversion\)|\bfor two/i.test(t) ? "Conversão de 2 pontos boa." : "";
  if (/extra point is (no good|blocked|aborted)|kick attempt (no good|failed|blocked)|pat failed|kick\) failed|failed\)/i.test(t)) return "Extra point errado.";
  if (/extra point is good|kick attempt good|kick\)/i.test(t)) return "Extra point bom.";
  return "";
}

// ------------------------------------------------------------------ Quem participou (ids e distância real do passe)
const pfPartsCache = new Map();
async function pfParticipants(ctx, p) {
  const k = `${ctx.lg}:${p.id}:${p.text}`;
  if (pfPartsCache.has(k)) return pfPartsCache.get(k);
  const get = async (u) => {
    const c = new AbortController(), to = setTimeout(() => c.abort(), 4000);
    try { const r = await fetch(u, { signal: c.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(to); }
  };
  let parts = null;
  try {
    const league = ctx.lg === "cfb" ? "college-football" : "nfl";
    const ev = encodeURIComponent(ctx.event);
    const j = await get(`https://sports.core.api.espn.com/v2/sports/football/leagues/${league}/events/${ev}/competitions/${ev}/plays/${encodeURIComponent(p.id)}`);
    parts = (j.participants || []).map((x) => ({ type: x.type, id: (x.athlete?.$ref || "").match(/athletes\/(\d+)/)?.[1] })).filter((x) => x.id);
    const passer = (j.participants || []).find((x) => x.type === "passer");
    if (ctx.lg === "nfl" && passer?.playStatistics?.$ref && /reception|passing touchdown|fumble/i.test(p.type?.text || "")) {
      const st = await get(passer.playStatistics.$ref.replace(/^http:/, "https:")).catch(() => null);
      const v = st?.splits?.categories?.flatMap((c) => c.stats || []).find((x) => x.name === "passingYardsAtCatch")?.value;
      if (typeof v === "number") parts.air = v;
    }
    pfPartsCache.set(k, parts);
  } catch (e) { /* sem os ids: usa os nomes do texto e o box score */ }
  return parts;
}
// último quarterback que passou por cada time antes desta jogada (para mostrar a entrega na corrida)
function pfQBs(plays, idx) {
  const out = {};
  const see = (p) => {
    const id = String(p.start?.team?.id || "");
    if (!id || out[id]) return;
    const m = pfText(p).main.match(/^(.+?) (?:pass |sacked|scrambles|spiked)/);
    if (m && m[1].length < 32) out[id] = m[1];
  };
  for (let i = idx; i >= 0; i--) see(plays[i]);
  for (let i = idx; i < plays.length; i++) see(plays[i]);
  return out;
}

// ------------------------------------------------------------------ Desenho e animação
const PF_NS = "http://www.w3.org/2000/svg";
const pfLum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
const pfEase = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const pfMix = (a, b, k) => a + (b - a) * k;
const PF_INTRO = 1.5, PF_HOLD = 4.5, PF_LOOPS = 3; // passa 3 vezes e congela até sair a próxima jogada

function pfPos(keys, t) {
  if (t <= keys[0].t) return keys[0];
  const n = keys.length - 1;
  if (t >= keys[n].t) return keys[n];
  let i = 0;
  while (keys[i + 1].t < t) i++;
  const a = keys[i], b = keys[i + 1], dt = b.t - a.t || 1e-6, u = (t - a.t) / dt;
  const tan = (j, c) => {
    if (j === 0 || j === n) return 0;
    const p = keys[j - 1], q = keys[j], r = keys[j + 1];
    if ((p.x === q.x && p.y === q.y) || (q.x === r.x && q.y === r.y)) return 0;
    return (r[c] - p[c]) / (r.t - p.t || 1e-6);
  };
  const h = (c) => {
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * a[c] + (u3 - 2 * u2 + u) * dt * tan(i, c) + (3 * u2 - 2 * u3) * b[c] + (u3 - u2) * dt * tan(i + 1, c);
  };
  return { x: h("x"), y: h("y") };
}

function pfFieldSVG(ctx) {
  const ez = (side) => {
    const T = ctx[side], x = side === "home" ? 0 : 110;
    const clash = side === "away" && ctx.home.color.toLowerCase() === ctx.away.color.toLowerCase();
    const bg = clash ? T.alt : T.color;
    const fg = pfLum(bg) > 0.62 ? "#1d1d1b" : "#ffffff";
    const nm = T.name.toUpperCase();
    const fs = Math.min(7.4, 47 / (nm.length * 0.56));
    const cx = x + 5, rot = side === "home" ? -90 : 90;
    return `<rect x="${x}" y="0" width="10" height="53.33" fill="${bg}"/><rect class="pf-ez" data-ez="${side}" x="${x}" y="0" width="10" height="53.33" fill="#fff" opacity="0"/>
      <text data-cx="${cx}" data-rot="${rot}" data-len="${(nm.length * 0.7 * fs).toFixed(1)}" transform="translate(${cx} ${PF_CY}) rotate(${rot})" text-anchor="middle" dominant-baseline="central" font-size="${fs.toFixed(2)}" fill="${fg}" class="pf-ezt">${esc(nm)}</text>`;
  };
  let g = '<rect x="-30" y="-60" width="180" height="180" class="pf-out"/>';
  for (let i = 0; i < 10; i++) g += `<rect x="${10 + i * 10}" y="0" width="10" height="53.33" class="pf-g${i % 2}"/>`;
  g += ez("home") + ez("away");
  for (let x = 15; x < 110; x += 5) g += `<line x1="${x}" x2="${x}" y1="0" y2="53.33" class="pf-yl" stroke-width="${x % 10 ? 0.12 : 0.24}"/>`;
  let h = "";
  for (let x = 11; x < 110; x++) if (x % 5) h += `M${x} 23.1v.9M${x} 29.3v.9M${x} .5v.9M${x} 51.9v.9`;
  g += `<path d="${h}" class="pf-yl" stroke-width=".12"/>`;
  for (let i = 1; i < 10; i++) {
    const n = (i <= 5 ? i : 10 - i) * 10;
    g += `<text x="${10 + i * 10}" y="48" class="pf-num">${n}</text><text transform="translate(${10 + i * 10} 5.4) rotate(180)" class="pf-num">${n}</text>`;
  }
  g += '<rect x="0" y="0" width="120" height="53.33" class="pf-bd"/><path d="M10 0v53.33M110 0v53.33" class="pf-bd"/>';
  // traves no fundo das end zones
  g += [0, 120].map((x) => `<g class="pf-post"><line x1="${x}" x2="${x}" y1="${PF_CY - 3.1}" y2="${PF_CY + 3.1}"/><circle cx="${x}" cy="${PF_CY - 3.1}" r=".55"/><circle cx="${x}" cy="${PF_CY + 3.1}" r=".55"/></g>`).join("");
  return g;
}

let pfSeq = 0;
class PlayField {
  constructor(host, lg) {
    this.host = host; this.lg = lg; this.uid = ++pfSeq;
    this.idx = -1; this.follow = true; this.playing = true; this.queue = []; this.loops = 0; this.clock = 0; this.visible = true;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    host.innerHTML = `<div class="card pf">
      <div class="pf-top"><span class="pf-sit"></span><span class="pf-when muted small"></span></div>
      <div class="pf-stage"><svg class="pf-svg" role="img" aria-label="Campo com a animação da jogada"></svg></div>
      <div class="pf-cap" aria-live="polite"><b class="pf-tag"></b><span class="pf-text"></span><span class="pf-sub muted"></span></div>
      <div class="pf-ctl"><button class="btn small" data-a="prev" aria-label="Jogada anterior">‹</button><button class="btn small" data-a="play"></button><button class="btn small" data-a="next" aria-label="Próxima jogada">›</button><button class="btn small primary" data-a="live" hidden>Última jogada</button></div></div>`;
    this.$ = (q) => host.querySelector(q);
    this.svg = this.$(".pf-svg");
    host.querySelector(".pf-ctl").addEventListener("click", (e) => {
      const a = e.target.closest("button")?.dataset.a;
      if (a === "prev") this.step(-1);
      else if (a === "next") this.step(1);
      else if (a === "live") { this.follow = true; this.show(this.plays.length - 1); }
      else if (a === "play") this.toggle();
    });
    this.ro = new ResizeObserver(() => { this.measure(); this.draw(); });
    this.ro.observe(this.$(".pf-stage"));
    this.io = new IntersectionObserver((es) => { this.visible = es[es.length - 1].isIntersecting; if (this.visible) this.start(); });
    this.io.observe(host);
    this.paintBtn();
  }
  destroy() { cancelAnimationFrame(this.raf); this.raf = 0; this.ro.disconnect(); this.io.disconnect(); this.dead = true; }
  paintBtn() { this.$('[data-a="play"]').textContent = this.frozen ? "▶ Ver de novo" : this.playing && !this.reduced ? "❚❚ Pausar" : "▶ Ver jogada"; }
  toggle() {
    if (this.reduced) { this.once = true; this.clock = -PF_INTRO; this.start(); return; }
    if (this.frozen) { this.frozen = false; this.playing = true; this.loops = 0; this.clock = -PF_INTRO; this.paintBtn(); this.start(); return; }
    this.playing = !this.playing; this.paintBtn(); if (this.playing) this.start();
  }
  // dados novos do jogo: se saiu jogada nova, mostra em ordem; se nada mudou, a animação continua como está
  // jump: vai direto para a última jogada, sem passar pelas do meio (usado na simulação)
  update(d, jump) {
    const key = String(d.header?.id);
    const fresh = key !== this.gameId;
    const ctx = pfContext(d, this.lg);
    if (fresh || !this.ctx || this.ctx.home.color !== ctx.home.color) { this.gameId = key; this.ctx = ctx; this.layout(); if (fresh) { this.idx = -1; this.follow = true; this.queue = []; this.cur = null; } }
    const extra = this.ctx.roster.filter((r) => r.extra);
    this.ctx = ctx; ctx.roster.push(...extra.filter((r) => !ctx.roster.some((x) => x.id === r.id)));
    const curId = this.plays?.[this.idx]?.id, lastId = this.plays?.[this.plays.length - 1]?.id;
    this.plays = pfPlays(d).filter(pfAnimatable);
    this.host.hidden = !this.plays.length;
    if (!this.plays.length) return;
    const at = this.plays.findIndex((p) => p.id === curId);
    const wasLast = this.plays.findIndex((p) => p.id === lastId);
    if (at < 0 || (jump && at < this.plays.length - 1)) { this.follow = true; this.show(this.plays.length - 1); return; }
    this.idx = at;
    if (this.follow && wasLast >= 0 && wasLast < this.plays.length - 1) {
      this.queue = this.plays.slice(wasLast + 1).slice(-3).map((p) => p.id);
      if (this.loops > 0 || !this.playing || this.reduced) this.nextQueued(); // senão, espera terminar a animação atual
    } else if (this.plays[at].text !== this.cur?.text) this.show(at);
    else this.paintNav();
  }
  nextQueued() { const id = this.queue.shift(); const i = this.plays.findIndex((p) => p.id === id); if (i >= 0) this.show(i, true); }
  step(n) { const i = Math.max(0, Math.min(this.plays.length - 1, this.idx + n)); this.queue = []; this.follow = i === this.plays.length - 1; this.show(i); }
  paintNav() {
    this.$('[data-a="prev"]').disabled = this.idx <= 0;
    this.$('[data-a="next"]').disabled = this.idx >= this.plays.length - 1;
    this.$('[data-a="live"]').hidden = this.idx >= this.plays.length - 1;
  }
  async show(i, keepQueue) {
    const p = this.plays[i];
    if (!p) return;
    if (!keepQueue) this.queue = [];
    this.idx = i; this.cur = p; this.loops = 0; this.frozen = false; this.paintBtn();
    this.paintNav();
    const tok = (this.tok = (this.tok || 0) + 1);
    const ctx = this.ctx;
    let parts = await pfParticipants(ctx, p);
    if (tok !== this.tok || this.dead) return;
    const before = pfQBs(this.plays, i);
    const make = () => { try { return pfScript(p, ctx, parts, before); } catch (e) { console.error("playfield", p.id, e); return null; } };
    let s = make();
    // jogador que ainda não está no box score (ex.: defesa): procura na lista da temporada
    if (s && (s.actors.some((a) => !a.id) || (parts || []).some((x) => !ctx.roster.some((r) => r.id === x.id)))) {
      try {
        const ids = new Set([ctx.home.id, ctx.away.id]);
        (await loadPlayers(this.lg)).forEach((r) => { if (ids.has(String(r.t)) && !ctx.roster.some((x) => x.id === String(r.id))) ctx.roster.push({ id: String(r.id), n: r.n, j: r.j, t: String(r.t), extra: true }); });
      } catch (e) { /* fica com as iniciais */ }
      if (tok !== this.tok || this.dead) return;
      s = make();
    }
    if (!s || !s.ball.length) s = this.plain(p);
    this.script = s;
    this.build();
    this.clock = this.reduced ? s.end + 1 : -PF_INTRO;
    this.last = 0;
    this.start();
    this.draw();
  }
  // jogada que não deu para entender: mostra só a bola indo do início ao fim
  plain(p) {
    const a = { x: 10 + p.start.yardLine, y: PF_CY }, b = { x: 10 + (p.end?.yardLine ?? p.start.yardLine), y: PF_CY };
    const off = String(p.start?.team?.id) === this.ctx.away.id ? "away" : "home";
    return { id: p.id, off, dir: off === "home" ? 1 : -1, los: a.x, actors: [], ball: [{ k: "fly", t0: 0.4, t1: 1.6, from: a, to: b, h: 0 }], trails: [{ t0: 0.4, t1: 1.6, kind: "run" }], marks: [], end: 1.6, tag: p.type?.text || "Jogada", text: p.text || "", sub: "" };
  }
  measure() {
    const w = this.$(".pf-stage").clientWidth || 340;
    this.W = w; this.H = Math.round(Math.max(210, Math.min(470, w * 0.475)));
    this.svg.setAttribute("viewBox", `0 0 ${this.W} ${this.H}`);
    this.svg.style.height = `${this.H}px`;
    this.r = w < 560 ? 15 : w < 900 ? 18 : 21;
    this.full = { s: Math.min(this.W / 122.5, this.H / 55), x: 60, y: PF_CY };
    if (this.script) this.cam = this.frame();
  }
  layout() {
    this.measure();
    const u = this.uid;
    this.svg.innerHTML = `<defs><clipPath id="pfc${u}"><circle r="1"/></clipPath></defs>
      <g class="pf-world">${pfFieldSVG(this.ctx)}<g class="pf-fd"><line y1="0" y2="53.33"/></g><g class="pf-los"><line y1="0" y2="53.33"/></g></g>
      <g class="pf-trails"></g><g class="pf-flag" opacity="0"><path d="M-7 5L-5-6L7-4L4 6Z"/></g><g class="pf-toks"></g>
      <ellipse class="pf-sh" rx="6" ry="2.6"/><g class="pf-ball"><path d="M-8.5 0C-5-5.6 5-5.6 8.5 0C5 5.6-5 5.6-8.5 0Z"/><path class="lace" d="M-3 0H3M-1.8-1.5V1.5M0-1.5V1.5M1.8-1.5V1.5"/></g>
      <g class="pf-conf"></g><g class="pf-big" opacity="0"><text text-anchor="middle" dominant-baseline="central"></text></g>`;
    const q = (s) => this.svg.querySelector(s);
    this.el = { world: q(".pf-world"), fd: q(".pf-fd"), los: q(".pf-los"), trails: q(".pf-trails"), flag: q(".pf-flag"), toks: q(".pf-toks"), sh: q(".pf-sh"), ball: q(".pf-ball"), conf: q(".pf-conf"), big: q(".pf-big"), bigT: q(".pf-big text") };
  }
  // enquadramento: aproxima o bastante para a jogada ficar grande, sem cortar ninguém
  frame() {
    const s = this.script, pts = [{ x: s.los, y: PF_CY }];
    s.actors.forEach((a) => pts.push(...a.keys));
    s.ball.forEach((b) => { pts.push(b.from, b.to); if (b.h) pts.push({ x: (b.from.x + b.to.x) / 2, y: (b.from.y + b.to.y) / 2 - b.h * 0.7 }); });
    if (s.tdSide) { const x = 10 + (this.cur.end?.yardLine ?? 0); pts.push({ x: x > 60 ? 120 : 0, y: PF_CY }); }
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pad = this.r * 2.1;
    const sc = Math.max(this.full.s, Math.min((this.W - pad * 2) / Math.max(1, x1 - x0), (this.H - pad * 2 - 10) / Math.max(1, y1 - y0), Math.max(8, this.full.s * 1.5)));
    const hw = this.W / 2 / sc, hh = this.H / 2 / sc;
    const lim = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));
    return { s: sc, x: lim((x0 + x1) / 2, hw - 1.5, 121.5 - hw), y: lim((y0 + y1) / 2 + 4 / sc, hh - 3, 56.5 - hh) };
  }
  build() {
    const s = this.script, C = this.ctx;
    this.cam = this.frame();
    // quem carrega a bola por último fica por cima e não é empurrado
    const order = [...s.actors].sort((a, b) => (a.main ? 1 : 0) - (b.main ? 1 : 0));
    this.el.toks.innerHTML = order.map((a) => {
      const r = this.r * (a.small ? 0.82 : 1), T = C[a.side];
      const ini = a.last.replace(/[^A-Za-zÀ-ÿ]/g, "").slice(0, 2).toUpperCase();
      const nm = a.last.length > 13 ? a.last.slice(0, 12) + "…" : a.last;
      return `<g class="pf-tok"><title>${esc(a.name)} (${esc(T.abbr)})</title><circle r="${r}" fill="${T.color}"/><circle r="${r - 1.5}" class="bg"/><text class="ini" text-anchor="middle" dominant-baseline="central" font-size="${(r * 0.85).toFixed(1)}">${esc(ini)}</text>
        ${a.id ? `<g transform="scale(${r - 1.5})" clip-path="url(#pfc${this.uid})"><image href="${headshot(this.lg, encodeURIComponent(a.id))}" x="-1.12" y="-1.12" width="2.24" height="2.24" preserveAspectRatio="xMidYMax slice"/></g>` : ""}
        <circle r="${r - 0.8}" fill="none" stroke="${T.color}" stroke-width="2.4"/><circle r="${r + 0.8}" fill="none" stroke="#fff" stroke-width="1"/><text class="nm" y="${r + 9.5}" text-anchor="middle">${esc(nm)}</text></g>`;
    }).join("");
    [...this.el.toks.children].forEach((g, i) => {
      order[i].g = g;
      const im = g.querySelector("image"), ini = g.querySelector(".ini");
      im?.addEventListener("load", () => ini.remove());
      im?.addEventListener("error", () => im.remove());
    });
    this.order = order;
    this.el.trails.innerHTML = s.trails.map((t) => `<path class="pf-tr ${t.kind}"/>`).join("");
    this.trailEls = [...this.el.trails.children];
    const col = [C[s.tdSide || s.off].color, C[s.tdSide || s.off].alt, "#ffffff", "#f3c623"];
    this.el.conf.innerHTML = s.tdSide ? Array.from({ length: 46 }, (_, i) => `<rect x="-3" y="-1.8" width="6" height="3.6" fill="${col[i % 4]}" opacity="0"/>`).join("") : "";
    this.conf = [...this.el.conf.children];
    this.bigKey = null; this.capKey = null;
    this.svg.querySelectorAll(".pf-ez").forEach((e) => e.setAttribute("opacity", 0));
    this.svg.setAttribute("aria-label", `${s.tag}: ${s.text}. ${s.sub}`);
  }
  hold() { return PF_HOLD + (this.script?.tdSide ? 1.8 : 0); }
  start() {
    if (this.raf || this.dead) return;
    this.last = 0;
    const tick = (now) => {
      this.raf = 0;
      if (this.dead) return;
      if (!this.host.isConnected) { this.destroy(); return; }
      const run = this.script && this.visible && !this.frozen && (this.reduced ? this.once : this.playing);
      if (!run) return;
      const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
      this.last = now;
      if (!document.getElementById("sheet")?.open) this.advance(dt); // espera quem abriu a explicação de uma falta
      this.draw();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  advance(dt) {
    this.clock += dt;
    // na última repetição para um pouco antes, para congelar sem o campo começar a se afastar
    const last = this.loops >= PF_LOOPS - 1 && !this.queue.length;
    if (this.clock < this.script.end + this.hold() - (last ? 0.5 : 0)) return;
    this.loops++;
    if (this.reduced) { this.once = false; this.clock = this.script.end + 1; return; }
    if (this.queue.length) { this.clock = -PF_INTRO; this.nextQueued(); return; }
    // congela no fim da jogada, ainda com o campo aproximado e os jogadores à vista
    if (this.loops >= PF_LOOPS) { this.frozen = true; this.clock = this.script.end + this.hold() - 0.5; this.paintBtn(); } else this.clock = -PF_INTRO;
    this.onLoop?.(this.loops);
  }
  ballAt(t) {
    const B = this.script.ball;
    let b = B[0];
    if (t <= b.t0) return { x: b.from.x, y: b.from.y, h: 0, a: null, k: 0 };
    for (const x of B) if (x.t0 <= t) b = x;
    if (b.k === "carry") return b.a ? { ...pfPos(b.a.keys, Math.min(t, this.script.end)), h: 0, a: b.a, k: 1 } : { ...b.to, h: 0, a: null, k: 0 };
    const u = Math.min(1, (t - b.t0) / (b.t1 - b.t0));
    const done = u >= 1;
    return { x: pfMix(b.from.x, b.to.x, u), y: pfMix(b.from.y, b.to.y, u), h: b.h * 4 * u * (1 - u), a: done ? b.b || null : null, k: (b.a ? 1 - u : 0) + (b.b ? u : 0), dx: b.to.x - b.from.x, dy: b.to.y - b.from.y - b.h * 4 * (1 - 2 * u), fly: !done };
  }
  draw() {
    const s = this.script;
    if (!s || !this.el || !this.cam) return;
    const t = this.clock, E = this.el, p = this.cur;
    // câmera: campo inteiro, aproxima, e volta no fim do ciclo
    const total = s.end + this.hold();
    const z = Math.min(pfEase((t + 0.85) / 0.8), pfEase((total - t) / 0.45));
    const F = this.full, K = this.cam;
    const sc = pfMix(F.s, K.s, z);
    const px = this.W / 2 - pfMix(F.x, K.x, z) * sc, py = this.H / 2 - pfMix(F.y, K.y, z) * sc;
    const X = (x) => px + x * sc, Y = (y) => py + y * sc;
    E.world.setAttribute("transform", `translate(${px.toFixed(2)} ${py.toFixed(2)}) scale(${sc.toFixed(4)})`);
    // o nome do time na end zone acompanha a câmera, para continuar inteiro com o campo aproximado
    const top = Math.max(0, -py / sc), bot = Math.min(53.33, (this.H - py) / sc);
    this.svg.querySelectorAll(".pf-ezt").forEach((e) => e.setAttribute("transform", `translate(${e.dataset.cx} ${((top + bot) / 2).toFixed(2)}) rotate(${e.dataset.rot}) scale(${Math.min(1, ((bot - top) * 0.94) / e.dataset.len).toFixed(3)})`));
    // linhas: as da jogada durante a animação; as da próxima depois que ela acaba
    const m = s.tdSide || s.fg ? 0 : pfEase((t - s.end - 0.8) / 0.6);
    const line = (st) => {
      if (st?.yardLine == null) return null;
      const d = String(st.team?.id) === this.ctx.away.id ? -1 : 1, x = 10 + st.yardLine, f = x + d * st.distance;
      return { x, f: st.down >= 1 && st.down <= 4 && st.distance > 0 && f > 10.01 && f < 109.99 ? f : null };
    };
    const L0 = line(p.start), L1 = line(p.end) || L0;
    const noDown = !(p.start.down >= 1) || /kickoff/i.test(p.type?.text || "");
    const lx = pfMix(L0.x, L1.x, m);
    E.los.setAttribute("transform", `translate(${lx.toFixed(2)} 0)`);
    const f0 = noDown ? null : L0.f, f1 = L1.f;
    const fx = f0 != null && f1 != null ? pfMix(f0, f1, m) : m > 0.5 ? f1 : f0;
    E.fd.setAttribute("transform", `translate(${(fx ?? 0).toFixed(2)} 0)`);
    E.fd.setAttribute("opacity", fx == null ? 0 : 1);
    this.caption(t, m, noDown);
    // jogadores
    const show = Math.max(0, Math.min(1, (t + 0.7) / 0.4)) * Math.min(1, Math.max(0, (total - t - 0.1) / 0.3));
    const tt = Math.min(t, s.end);
    const td = s.tdSide && t > s.tdT ? t - s.tdT : 0;
    const P = this.order.map((a) => { const q = pfPos(a.keys, tt); return { a, x: X(q.x), y: Y(q.y), r: this.r * (a.small ? 0.82 : 1) }; });
    for (let n = 0; n < 3; n++) for (let i = P.length - 1; i > 0; i--) for (let j = i - 1; j >= 0; j--) {
      const A = P[i], B = P[j];
      let dx = B.x - A.x, dy = B.y - A.y;
      const need = (A.r + B.r) * 1.02, d = Math.hypot(dx, dy);
      if (d >= need) continue;
      if (d < 0.5) { dx = 0.4; dy = j % 2 ? 1 : -1; }
      const l = Math.hypot(dx, dy), push = need - d;
      B.x += (dx / l) * push; B.y += (dy / l) * push;
    }
    const last = s.ball[s.ball.length - 1];
    const scorer = s.tdSide ? last.a && last.k === "carry" ? last.a : last.b : null;
    const at = new Map();
    P.forEach((o) => {
      let k = 1, y = o.y;
      if (td && o.a === scorer) { k = 1 + 0.45 * pfEase(td / 0.4); y -= Math.abs(Math.sin(td * 5)) * 9 * Math.max(0, 1 - td / 3.2); }
      const mx = Math.max(o.r, Math.min(13, o.a.last.length) * 2.9) * k;
      const x = Math.max(mx, Math.min(this.W - mx, o.x));
      y = Math.max(o.r * k + 1, Math.min(this.H - o.r * k - 13, y));
      at.set(o.a, { x, y, r: o.r * k });
      o.a.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${k.toFixed(3)})`);
      o.a.g.setAttribute("opacity", show.toFixed(2));
    });
    // bola
    const b = this.ballAt(tt);
    const c = b.a ? at.get(b.a) : null;
    const gx = c ? c.x : X(b.x), gy = c ? c.y : Y(b.y);
    const rr = c ? c.r : this.r, off = b.k || 0;
    const bx = gx + rr * 0.78 * off, by = gy + rr * 0.72 * off - (b.h || 0) * sc * 0.7;
    const ang = b.fly && (b.dx || b.dy) ? (Math.atan2(b.dy, b.dx) * 180) / Math.PI : -20;
    const bs = (this.r / 18) * (1 + Math.min(0.5, (b.h || 0) / 22)) * pfMix(0.8, 1, z);
    // depois da jogada, a bola vai para o ponto onde a próxima começa (ex.: falta aplicada)
    E.ball.setAttribute("transform", `translate(${bx.toFixed(1)} ${by.toFixed(1)}) rotate(${ang.toFixed(0)}) scale(${bs.toFixed(2)})`);
    E.sh.setAttribute("transform", `translate(${(gx + rr * 0.78 * off).toFixed(1)} ${(gy + rr * 0.72 * off + 5).toFixed(1)})`);
    E.sh.setAttribute("opacity", b.h ? 0.35 : 0);
    // rastro
    s.trails.forEach((tr, i) => {
      const e = this.trailEls[i];
      if (tt <= tr.t0) { e.setAttribute("d", ""); return; }
      const t1 = Math.min(tt, tr.t1), n = Math.max(2, Math.ceil((t1 - tr.t0) * 22));
      let d = "";
      for (let j = 0; j <= n; j++) { const q = this.ballAt(tr.t0 + 0.001 + ((t1 - tr.t0 - 0.002) * j) / n); d += `${j ? "L" : "M"}${X(q.x).toFixed(1)} ${(Y(q.y) - (q.h || 0) * sc * 0.7).toFixed(1)}`; }
      e.setAttribute("d", d);
      e.setAttribute("opacity", show.toFixed(2));
    });
    if (s.flag) { E.flag.setAttribute("transform", `translate(${X(s.flag.x).toFixed(1)} ${Y(s.flag.y).toFixed(1)}) rotate(${(Math.min(1, Math.max(0, t) / 0.4) * 200).toFixed(0)})`); E.flag.setAttribute("opacity", t > 0.05 ? show : 0); } else E.flag.setAttribute("opacity", 0);
    // letreiro (SACK, INTERCEPTION, TOUCHDOWN...)
    let big = null;
    s.marks.forEach((k) => { if (t >= k.t && t < k.t + 1.5) big = k; });
    if (td && td < 3.6) big = { t: s.tdT, text: "TOUCHDOWN!", kind: "td" };
    if (big) {
      const bk = `${big.text}${this.W}`;
      if (this.bigKey !== bk) {
        this.bigKey = bk;
        E.bigT.textContent = big.text;
        E.big.setAttribute("class", `pf-big ${big.kind}`);
        E.bigT.setAttribute("font-size", Math.min(big.kind === "td" ? 84 : 54, (this.W * (big.kind === "td" ? 0.76 : 0.6)) / (big.text.length * 0.5)).toFixed(0));
        E.bigT.style.fill = big.kind === "td" ? "#ffffff" : "";
        E.bigT.style.stroke = big.kind === "td" ? this.ctx[s.tdSide].color : "";
      }
      const age = t - big.t, life = big.kind === "td" ? 3.6 : 1.5;
      const k = 0.6 + 0.4 * pfEase(age / 0.22) + (age < 0.35 ? 0.12 * Math.sin((Math.PI * age) / 0.35) : 0);
      // longe da bola para não cobrir a jogada
      const yy = by > this.H * 0.5 ? this.H * 0.2 : this.H * 0.8;
      if (this.bigAt !== big.t || age < 0.05) { this.bigAt = big.t; this.bigY = yy; }
      E.big.setAttribute("transform", `translate(${this.W / 2} ${this.bigY.toFixed(0)}) scale(${k.toFixed(3)})`);
      E.big.setAttribute("opacity", Math.min(1, age / 0.12, (life - age) / 0.3).toFixed(2));
    } else E.big.setAttribute("opacity", 0);
    // festa na end zone
    if (s.tdSide) {
      const right = (p.end?.yardLine ?? 0) >= 50;
      this.svg.querySelector(`[data-ez="${right ? "away" : "home"}"]`)?.setAttribute("opacity", td && td < 3.4 ? (0.38 * Math.abs(Math.sin(td * 5.2))).toFixed(2) : 0);
      const ox = X(right ? 115 : 5), oy = Y(PF_CY);
      this.conf.forEach((e, i) => {
        const h = pfHash(`c${i}x`), a = ((h % 628) / 100), v = 60 + (h >> 5) % 130, dly = ((h >> 9) % 60) / 100, u = td - dly;
        if (!td || u <= 0 || u > 2.8) { e.setAttribute("opacity", 0); return; }
        const cx = ox + Math.cos(a) * v * (1 - Math.exp(-1.8 * u)) * 1.3, cyy = oy + Math.sin(a) * v * (1 - Math.exp(-1.8 * u)) * 0.8 - 40 * Math.min(u, 0.5) + 26 * u * u;
        e.setAttribute("transform", `translate(${cx.toFixed(1)} ${cyy.toFixed(1)}) rotate(${((h % 360) + u * 300).toFixed(0)}) scale(1 ${Math.abs(Math.cos(u * 7 + i)).toFixed(2)})`);
        e.setAttribute("opacity", Math.min(1, (2.8 - u) / 0.7).toFixed(2));
      });
    }
  }
  caption(t, m, noDown) {
    const s = this.script, p = this.cur, done = t >= s.end;
    const k = `${p.id}|${p.text}|${done}|${m > 0.5}`;
    if (this.capKey === k) return;
    this.capKey = k;
    const dn = (st) => { const c = String(st?.team?.id) === this.ctx.away.id ? this.ctx.away.abbr : this.ctx.home.abbr; return st?.down >= 1 && st.downDistanceText ? `${c} · ${st.downDistanceText}` : ""; };
    const now = m > 0.5 && dn(p.end);
    this.$(".pf-sit").textContent = now ? `Agora: ${now}` : noDown ? `${this.ctx[s.off].abbr} · ${s.tag === "TOUCHDOWN" ? p.type?.text : s.tag}` : dn(p.start);
    this.$(".pf-when").textContent = [qLabel(p.period?.number || 0), p.clock?.displayValue].filter(Boolean).join(" ");
    const tag = this.$(".pf-tag");
    tag.textContent = done ? s.tag : "Jogada";
    tag.className = `pf-tag${!done ? "" : s.tdSide || s.fg ? " good" : s.turnover ? " turn" : s.noPlay ? " flag" : s.fail ? " fail" : ""}`;
    // o resultado só aparece quando a jogada termina na tela
    const fouls = done ? foulsIn(pfText(p).pen, p, this.ctx) : [];
    const own = s.noPlay && fouls.find((f) => s.text.includes(f.name)); // jogada anulada: a falta já é o texto da legenda
    let text = esc(done ? s.text : "…");
    if (own) text = text.replace(esc(own.name), () => foulBtn(own, this.ctx.lg));
    const rest = fouls.filter((f, i) => f !== own && fouls.findIndex((g) => g.name === f.name) === i);
    this.$(".pf-text").innerHTML = text;
    this.$(".pf-sub").innerHTML = done ? [esc([s.sub, s.tdSide ? pfConversion(p) : ""].filter(Boolean).join(" ")), ...rest.map((f) => foulBtn(f, this.ctx.lg))].filter(Boolean).join(" ") : "";
  }
}

// liga o campo à página do jogo; a mesma instância continua entre as atualizações
let pfCurrent = null;
function mountPlayField(d, lg, jump = false) {
  const host = document.getElementById("pf-host");
  if (!host) return null;
  if (!pfCurrent || pfCurrent.dead || pfCurrent.host !== host) {
    pfCurrent?.destroy();
    host.dataset.loaded = "1"; // a atualização automática da página não mexe aqui dentro
    pfCurrent = new PlayField(host, lg);
  }
  pfCurrent.lg = lg;
  pfCurrent.update(d, jump);
  return pfCurrent;
}

// ------------------------------------------------------------------ Simulação: um jogo que já acabou, passando como se fosse ao vivo
const SIM_GAME = { lg: "nfl", id: "401873138" };
// uma jogada real de cada tipo: [nome, liga|jogo|jogada]
const SIM_KINDS = [
  ["Passe", "nfl|401873138|401873138106"],
  ["Corrida", "nfl|401873138|4018731382826"],
  ["Touchdown de passe", "nfl|401873138|401873138599"],
  ["Touchdown de corrida", "nfl|401873138|4018731382349"],
  ["Interceptação", "nfl|401873124|4018731241781"],
  ["Pick-six", "nfl|401873138|4018731383087"],
  ["Sack", "nfl|401873138|4018731381932"],
  ["Fumble", "nfl|401873124|4018731242542"],
  ["Passe incompleto", "nfl|401873138|401873138307"],
  ["Punt", "nfl|401873138|4018731381530"],
  ["Kickoff", "nfl|401873138|40187313839"],
  ["Field goal", "nfl|401873124|4018731243907"],
  ["FG errado", "nfl|401873124|4018731243399"],
  ["Falta", "nfl|401873124|401873124308"],
  ["Retorno de punt para TD (college)", "cfb|401869545|40186954578"],
];
// corta o jogo na jogada escolhida: placar, drives, pontuações e chance de vitória ficam como estavam naquele momento
function simSnapshot(full, playId) {
  const prev = full.drives?.previous || [];
  const seen = new Set(), drives = [];
  let last = null;
  const qs = {};
  for (const dr of prev) {
    const i = (dr.plays || []).findIndex((p) => p.id === playId);
    const plays = i >= 0 ? dr.plays.slice(0, i + 1) : dr.plays || [];
    plays.forEach((p) => { seen.add(p.id); last = p; qs[p.period?.number || 1] = [p.awayScore, p.homeScore]; });
    drives.push(i >= 0 ? { ...dr, plays, result: i === dr.plays.length - 1 ? dr.result : undefined, displayResult: undefined, end: i === dr.plays.length - 1 ? dr.end : { ...(dr.end || {}), yardLine: last?.end?.yardLine, text: last?.end?.possessionText || "" }, description: `${plays.length} plays` } : dr);
    if (i >= 0) break;
  }
  const h = full.header, c = h.competitions[0];
  const line = (k) => { let was = 0; return Array.from({ length: last.period?.number || 1 }, (_, q) => { const v = qs[q + 1]?.[k] ?? was, r = v - was; was = v; return { displayValue: String(r) }; }); };
  const comp = { ...c, status: { ...c.status, type: { state: "in", completed: false, shortDetail: `${last.clock?.displayValue || ""} - ${qLabel(last.period?.number || 1)}` } },
    competitors: c.competitors.map((x) => ({ ...x, winner: false, score: String(x.homeAway === "home" ? last.homeScore : last.awayScore), linescores: line(x.homeAway === "home" ? 1 : 0) })) };
  return { ...full, header: { ...h, competitions: [comp] }, drives: { previous: drives.slice(0, -1), current: drives[drives.length - 1] },
    situation: { possession: last.end?.team?.id, downDistanceText: last.end?.down >= 1 ? last.end.downDistanceText : "", lastPlay: { text: last.text } },
    scoringPlays: (full.scoringPlays || []).filter((p) => seen.has(p.id)), winprobability: (full.winprobability || []).filter((w) => seen.has(w.playId)) };
}
async function simLoad(lg, id) {
  const S = (state.sim = state.sim || { games: {} });
  const k = `${lg}:${id}`;
  if (!S.games[k]) S.games[k] = await espn(`${ESPN_SITE}/${lg === "cfb" ? "college-football" : "nfl"}/summary?event=${encodeURIComponent(id)}`);
  return S.games[k];
}
async function renderSim(lg = SIM_GAME.lg, id = SIM_GAME.id) {
  lg = lg === "cfb" ? "cfb" : "nfl";
  const here = location.hash;
  app.innerHTML = '<p class="muted">Carregando simulação…</p>';
  const S = (state.sim = state.sim || { games: {} });
  const go = async (g, gid, playId, auto) => {
    let full;
    try { full = await simLoad(g, gid); } catch (e) { full = null; }
    if (location.hash !== here) return;
    const list = full ? pfPlays(full).filter(pfAnimatable) : [];
    if (!list.length) { app.innerHTML = '<p class="muted">Não consegui carregar as jogadas deste jogo para simular.</p>'; return; }
    Object.assign(S, { lg: g, id: gid, list, i: Math.max(0, playId ? list.findIndex((p) => p.id === playId) : Math.min(5, list.length - 1)), auto });
    await draw(true);
  };
  const draw = async (jump) => {
    const full = S.games[`${S.lg}:${S.id}`];
    await renderGame(S.lg, S.id, { d: simSnapshot(full, S.list[S.i].id), panel: panel(), jump: !!jump });
    if (location.hash !== here) return;
    if (!S.shown) { S.shown = true; document.getElementById("sim-panel")?.scrollIntoView({ block: "start" }); } // no celular o campo fica abaixo do placar
    const f = pfCurrent;
    if (f) f.onLoop = (n) => { if (location.hash === here && S.auto && f.follow && n >= 1 && S.i < S.list.length - 1) { S.i++; draw(); } };
    const box = document.getElementById("sim-panel");
    if (box && !box.dataset.bound) {
      box.dataset.bound = "1";
      box.addEventListener("click", (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.sim) { const [g, gid, pid] = b.dataset.sim.split("|"); S.kind = b.dataset.sim; go(g, gid, pid, false); }
        else if (b.dataset.auto) { S.auto = !S.auto; S.kind = null; if (S.auto && S.i < S.list.length - 1) S.i++; draw(); }
      });
    }
  };
  const panel = () => `<div class="card sim-panel" id="sim-panel"><b>Simulação</b>
    <div class="sim-btns"><button class="btn small ${S.auto ? "primary" : ""}" data-auto="1" aria-pressed="${!!S.auto}">${S.auto ? "❚❚ Parar o jogo corrido" : "▶ Jogo corrido"}</button>${SIM_KINDS.map(([n, k]) => `<button class="btn small ${S.kind === k ? "primary" : ""}" data-sim="${k}" aria-pressed="${S.kind === k}">${esc(n)}</button>`).join("")}</div></div>`;
  S.kind = null; S.shown = false;
  await go(lg, id, null, true);
}
