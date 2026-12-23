/* Campo com a formação dos times. */
"use strict";

// ------------------------------------------------------------------ Campo (formação)
// posições em % do campo. Ataque embaixo, defesa em cima, linha de scrimmage em 50%.
// Visto de trás do ataque: a esquerda da defesa fica no lado direito da tela.
const SPOTS = {
  lt: [36, 57], lg: [43, 57], c: [50, 57], rg: [57, 57], rt: [64, 57], te: [71, 58], te2: [29, 58],
  wr1: [7, 57], wr2: [93, 61], wr3: [82, 62], qb: [50, 73], rb: [40, 76], fb: [50, 66], rb2: [60, 76],
  // 4-3 / 4-2-5
  lde: [71, 43], ldt: [56, 43], rdt: [44, 43], rde: [29, 43], nt: [50, 43],
  slb: [69, 29], mlb: [50, 28], wlb: [31, 29], lb1: [59, 29], lb2: [41, 29],
  lilb: [58, 28], rilb: [42, 28],
  lcb: [92, 39], rcb: [8, 39], nb: [81, 34], ss: [64, 12], fs: [36, 12],
};
const SPOTS_34 = { lde: [64, 43], rde: [36, 43], slb: [77, 40], wlb: [23, 40] };
const POS_LABEL = { lt: "LT", lg: "LG", c: "C", rg: "RG", rt: "RT", te: "TE", te2: "TE", wr1: "WR", wr2: "WR", wr3: "WR", qb: "QB", rb: "RB", rb2: "RB", fb: "FB",
  lde: "DE", rde: "DE", ldt: "DT", rdt: "DT", nt: "NT", slb: "LB", mlb: "LB", wlb: "LB", lb1: "LB", lb2: "LB", lilb: "LB", rilb: "LB", lcb: "CB", rcb: "CB", nb: "NB", ss: "SS", fs: "FS",
  pk: "K", p: "P", ls: "LS", kr: "KR", pr: "PR", h: "H" };

async function fetchDepth(lg, id) {
  const cache = state.rosters;
  const key = `dc:${lg}:${id}`;
  // a ESPN nem sempre libera o depth chart para o navegador: usa a cópia da rotina e só tenta direto se faltar
  if (lg === "nfl" && !(key in cache)) {
    try {
      state.depthNfl = state.depthNfl || (await load("depth-nfl"));
      const dc = state.depthNfl.teams?.[id];
      if (dc) cache[key] = dc;
    } catch (e) { /* segue para a ESPN */ }
  }
  if (!(key in cache)) {
    try {
      const slug = lg === "nfl" ? "nfl" : "college-football";
      const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/${slug}/teams/${encodeURIComponent(id)}/depthcharts`, { cache: "no-cache" });
      cache[key] = r.ok ? await r.json() : null;
    } catch (e) { cache[key] = null; }
  }
  return cache[key];
}

// Monta {off, def, st} com {key: athleteId} e os nomes das formações
function formationFromDepth(dc) {
  const charts = dc?.depthchart || [];
  if (!charts.length) return null;
  const off = charts.find((c) => /WR|TE/.test(c.name));
  const def = charts.find((c) => /\d-\d|Nickel|Dime|D$/.test(c.name) && c !== off);
  const st = charts.find((c) => /Special/.test(c.name));
  if (!off || !def) return null;
  const first = (pos) => pos?.athletes?.[0]?.id && String(pos.athletes[0].id);
  const o = {};
  const wr = +(off.name.match(/(\d)\s*WR/)?.[1] || 3);
  const te = +(off.name.match(/(\d)\s*TE/)?.[1] || 1);
  const rbs = Math.max(0, 5 - wr - te);
  for (const [k, v] of Object.entries(off.positions)) {
    if (k === "fb" && rbs < 2) continue;
    if (/^wr\d$/.test(k) && +k.slice(2) > wr) continue;
    if (k === "wr") { v.athletes.slice(0, wr).forEach((a, i) => (o[`wr${i + 1}`] = String(a.id))); continue; }
    if (k === "te" && te >= 2) { o.te = first(v); o.te2 = v.athletes[1] && String(v.athletes[1].id); continue; }
    o[k] = first(v);
  }
  const m = def.name.match(/(\d)-(\d)/);
  const dl = m ? +m[1] : 4;
  const lb = m ? +m[2] : 3;
  const dbs = 11 - dl - lb;
  const d = {};
  for (const [k, v] of Object.entries(def.positions)) {
    if (k === "nb" && dbs < 5) continue;
    d[k] = first(v);
  }
  const s = {};
  if (st) for (const k of ["pk", "p", "ls", "kr", "pr"]) if (st.positions[k]) s[k] = first(st.positions[k]);
  return { off: o, def: d, st: s, offName: off.name, defName: def.name, wr, te, rbs, dl, lb, dbs, is34: dl === 3 };
}

// College: a ESPN não publica depth chart. Estima os titulares pela produção (11 personnel e nickel 4-2-5).
function formationFromRoster(roster, statsById) {
  const items = (roster.athletes || []).filter((g) => ["offense", "defense", "specialTeam"].includes(g.position)).flatMap((g) => g.items);
  // o roster de college da ESPN às vezes vem incompleto: junta quem tem estatística no time
  const known = new Set(items.map((a) => String(a.id)));
  Object.values(statsById).forEach((p) => {
    if (!known.has(String(p.id))) items.push({ id: p.id, displayName: p.n, jersey: p.j, position: { abbreviation: p.p } });
  });
  const byPos = (re) => items.filter((a) => re.test(a.position?.abbreviation || ""));
  const st = (a) => statsById[String(a.id)] || {};
  const top = (list, fn, n) => [...list].sort((a, b) => fn(st(b), b) - fn(st(a), a)).slice(0, n);
  const exp = (a) => a.experience?.years || 0;
  const used = new Set();
  const take = (list) => list.filter((a) => !used.has(a.id)).map((a) => (used.add(a.id), a));
  const o = {};
  const [qb] = take(top(byPos(/^QB$/), (x) => x.att || 0, 1));
  const [rb] = take(top(byPos(/^(RB|HB)$/), (x) => (x.car || 0) + (x.rec || 0), 1));
  const wrs = take(top(byPos(/^WR$/), (x) => (x.recyd || 0) + 1, 3));
  const [te] = take(top(byPos(/^TE$/), (x) => (x.recyd || 0) + 1, 1));
  const centers = byPos(/^C$/);
  const ol = take(top([...centers, ...byPos(/^(OL|OT|OG|T|G)$/)], (x, a) => (centers.includes(a) ? 100 : 0) + exp(a), 5));
  if (qb) o.qb = qb.id;
  if (rb) o.rb = rb.id;
  wrs.forEach((a, i) => (o[`wr${i + 1}`] = a.id));
  if (te) o.te = te.id;
  const olKeys = ["c", "lt", "rt", "lg", "rg"];
  ol.forEach((a, i) => (o[olKeys[i]] = a.id));
  const d = {};
  const dl = take(top(byPos(/^(DL|DE|DT|NT|EDGE)$/), defScore, 4));
  const ends = [...dl].sort((a, b) => (st(b).sacks || 0) - (st(a).sacks || 0));
  [["lde", ends[0]], ["rde", ends[1]], ["ldt", ends[2]], ["rdt", ends[3]]].forEach(([k, a]) => a && (d[k] = a.id));
  take(top(byPos(/^(LB|ILB|OLB|MLB)$/), defScore, 2)).forEach((a, i) => (d[`lb${i + 1}`] = a.id));
  const saf = take(top(byPos(/^(S|FS|SS)$/), defScore, 2));
  const cbs = take(top(byPos(/^(CB|DB)$/), defScore, 5 - saf.length));
  const safeties = [...saf, ...cbs.slice(3)];
  [["ss", safeties[0]], ["fs", safeties[1]]].forEach(([k, a]) => a && (d[k] = a.id));
  [["lcb", cbs[0]], ["rcb", cbs[1]], ["nb", cbs[2]]].forEach(([k, a]) => a && (d[k] = a.id));
  const s = {};
  const [k] = top(byPos(/^(PK|K)$/), (x) => x.fga || 0, 1);
  const [pt] = top(byPos(/^P$/), (x) => x.punts || 0, 1);
  if (k) s.pk = k.id;
  if (pt) s.p = pt.id;
  return { off: o, def: d, st: s, offName: "3WR 1TE", defName: "Nickel 4-2-5", wr: 3, te: 1, rbs: 1, dl: 4, lb: 2, dbs: 5, is34: false, estimated: true };
}


// ------------------------------------------------------------------ escolher formação
// Cada formação diz onde fica cada vaga e de qual grupo vem o jogador (o 1º, o 2º...).
// Os grupos são ordenados por "quem é mais titular": depth chart primeiro, depois produção na temporada.
const QB_UC = [50, 64], QB_GUN = [50, 72];
// a linha ofensiva fica sempre a mesma da formação base (cada um na sua posição)
const OL_SPOTS = [["lt", "base", 0, 36, 57, "LT"], ["lg", "base", 1, 43, 57, "LG"], ["c", "base", 2, 50, 57, "C"], ["rg", "base", 3, 57, 57, "RG"], ["rt", "base", 4, 64, 57, "RT"]];
const OFF_TPL = {
  "11-gun": { n: "Shotgun (11 personnel)", rbs: 1, te: 1, wr: 3, s: [["qb", "qb", 0, ...QB_GUN, "QB"], ["rb", "rb", 0, 41, 72, "RB"], ["te", "te", 0, 71, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr2", "wr", 1, 93, 61, "WR"], ["wr3", "wr", 2, 82, 62, "WR"]] },
  "11-ace": { n: "Singleback (11 personnel)", rbs: 1, te: 1, wr: 3, s: [["qb", "qb", 0, ...QB_UC, "QB"], ["rb", "rb", 0, 50, 77, "RB"], ["te", "te", 0, 71, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr2", "wr", 1, 93, 61, "WR"], ["wr3", "wr", 2, 82, 62, "WR"]] },
  "11-trips": { n: "Trips 3x1 (11 personnel)", rbs: 1, te: 1, wr: 3, s: [["qb", "qb", 0, ...QB_GUN, "QB"], ["rb", "rb", 0, 41, 72, "RB"], ["te", "te", 0, 71, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr2", "wr", 1, 93, 57, "WR"], ["wr3", "wr", 2, 83, 62, "WR"]] },
  "12-ace": { n: "Singleback 2 TE (12 personnel)", rbs: 1, te: 2, wr: 2, s: [["qb", "qb", 0, ...QB_UC, "QB"], ["rb", "rb", 0, 50, 77, "RB"], ["te", "te", 0, 71, 58, "TE"], ["te2", "te", 1, 29, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr2", "wr", 1, 93, 61, "WR"]] },
  "21-i": { n: "I-Formation (21 personnel)", rbs: 2, te: 1, wr: 2, s: [["qb", "qb", 0, ...QB_UC, "QB"], ["fb", "fb", 0, 50, 70, "FB"], ["rb", "rb", 0, 50, 79, "RB"], ["te", "te", 0, 71, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr2", "wr", 1, 93, 61, "WR"]] },
  "10-spread": { n: "Spread 2x2 (10 personnel)", rbs: 1, te: 0, wr: 4, s: [["qb", "qb", 0, ...QB_GUN, "QB"], ["rb", "rb", 0, 59, 72, "RB"], ["wr1", "wr", 0, 7, 57, "WR"], ["wr4", "wr", 3, 19, 62, "WR"], ["wr3", "wr", 2, 81, 62, "WR"], ["wr2", "wr", 1, 93, 57, "WR"]] },
  "empty": { n: "Empty (11 personnel, 5 abertos)", rbs: 1, te: 1, wr: 3, s: [["qb", "qb", 0, ...QB_GUN, "QB"], ["wr1", "wr", 0, 7, 57, "WR"], ["rb", "rb", 0, 19, 62, "RB"], ["te", "te", 0, 71, 58, "TE"], ["wr3", "wr", 2, 82, 62, "WR"], ["wr2", "wr", 1, 93, 57, "WR"]] },
  "22-heavy": { n: "Heavy / goal line (22 personnel)", rbs: 2, te: 2, wr: 1, s: [["qb", "qb", 0, ...QB_UC, "QB"], ["fb", "fb", 0, 50, 70, "FB"], ["rb", "rb", 0, 50, 79, "RB"], ["te", "te", 0, 71, 58, "TE"], ["te2", "te", 1, 29, 58, "TE"], ["wr1", "wr", 0, 7, 57, "WR"]] },
};
const DEF_TPL = {
  "43": { n: "4-3 base", dl: 4, lb: 3, dbs: 4, s: [["lde", "de", 0, 71, 43, "DE"], ["ldt", "dt", 0, 56, 43, "DT"], ["rdt", "dt", 1, 44, 43, "DT"], ["rde", "de", 1, 29, 43, "DE"], ["slb", "lb", 1, 69, 29, "LB"], ["mlb", "lb", 0, 50, 28, "MLB"], ["wlb", "lb", 2, 31, 29, "LB"], ["lcb", "cb", 0, 92, 39, "CB"], ["rcb", "cb", 1, 8, 39, "CB"], ["ss", "s", 0, 64, 14, "SS"], ["fs", "s", 1, 36, 12, "FS"]] },
  "34": { n: "3-4 base", dl: 3, lb: 4, dbs: 4, s: [["lde", "de", 0, 62, 43, "DE"], ["nt", "dt", 0, 50, 43, "NT"], ["rde", "de", 1, 38, 43, "DE"], ["lolb", "edge", 0, 76, 40, "OLB"], ["rolb", "edge", 1, 24, 40, "OLB"], ["lilb", "lb", 0, 57, 28, "ILB"], ["rilb", "lb", 1, 43, 28, "ILB"], ["lcb", "cb", 0, 92, 39, "CB"], ["rcb", "cb", 1, 8, 39, "CB"], ["ss", "s", 0, 64, 14, "SS"], ["fs", "s", 1, 36, 12, "FS"]] },
  "nickel": { n: "Nickel 4-2-5", dl: 4, lb: 2, dbs: 5, s: [["lde", "de", 0, 71, 43, "DE"], ["ldt", "dt", 0, 56, 43, "DT"], ["rdt", "dt", 1, 44, 43, "DT"], ["rde", "de", 1, 29, 43, "DE"], ["lb1", "lb", 0, 58, 29, "LB"], ["lb2", "lb", 1, 42, 29, "LB"], ["lcb", "cb", 0, 92, 39, "CB"], ["rcb", "cb", 1, 8, 39, "CB"], ["nb", "cb", 2, 81, 34, "NB"], ["ss", "s", 0, 64, 14, "SS"], ["fs", "s", 1, 36, 12, "FS"]] },
  "dime": { n: "Dime 4-1-6", dl: 4, lb: 1, dbs: 6, s: [["lde", "de", 0, 71, 43, "DE"], ["ldt", "dt", 0, 56, 43, "DT"], ["rdt", "dt", 1, 44, 43, "DT"], ["rde", "de", 1, 29, 43, "DE"], ["mlb", "lb", 0, 50, 29, "LB"], ["lcb", "cb", 0, 92, 39, "CB"], ["rcb", "cb", 1, 8, 39, "CB"], ["nb", "cb", 2, 81, 34, "NB"], ["db", "cb", 3, 19, 34, "DB"], ["ss", "s", 0, 64, 12, "S"], ["fs", "s", 1, 36, 12, "S"]] },
  "335": { n: "3-3-5 stack", dl: 3, lb: 3, dbs: 5, s: [["lde", "de", 0, 62, 43, "DE"], ["nt", "dt", 0, 50, 43, "NT"], ["rde", "de", 1, 38, 43, "DE"], ["lb1", "lb", 0, 62, 30, "LB"], ["lb2", "lb", 1, 50, 30, "LB"], ["lb3", "lb", 2, 38, 30, "LB"], ["lcb", "cb", 0, 92, 39, "CB"], ["rcb", "cb", 1, 8, 39, "CB"], ["nb", "cb", 2, 81, 34, "NB"], ["ss", "s", 0, 64, 14, "S"], ["fs", "s", 1, 36, 12, "S"]] },
};
const POOL_OF = { qb: "qb", rb: "rb", hb: "rb", fb: "fb", wr: "wr", wr1: "wr", wr2: "wr", wr3: "wr", te: "te", lt: "ol", lg: "ol", c: "ol", rg: "ol", rt: "ol",
  lde: "de", rde: "de", de: "de", ldt: "dt", rdt: "dt", dt: "dt", nt: "dt", slb: "lb", mlb: "lb", wlb: "lb", lilb: "lb", rilb: "lb", lb: "lb", lolb: "edge", rolb: "edge", olb: "edge",
  lcb: "cb", rcb: "cb", cb: "cb", nb: "cb", ss: "s", fs: "s", s: "s" };
const ROSTER_POOL = { QB: "qb", RB: "rb", HB: "rb", FB: "fb", WR: "wr", TE: "te", OT: "ol", T: "ol", OG: "ol", G: "ol", C: "ol", OL: "ol",
  DE: "de", EDGE: "de", DT: "dt", NT: "dt", DL: "dt", LB: "lb", ILB: "lb", MLB: "lb", OLB: "edge", CB: "cb", DB: "cb", S: "s", SS: "s", FS: "s" };
function buildPools(depth, roster, statsById, base) {
  const pools = {};
  const add = (pool, id) => { if (!id) return; const p = (pools[pool] = pools[pool] || []); if (!p.includes(String(id))) p.push(String(id)); };
  // 1) titulares da formação base (na ordem das vagas)
  const keyPool = (k) => POOL_OF[k] || POOL_OF[k.replace(/\d+$/, "")];
  [...Object.entries(base.off), ...Object.entries(base.def)].forEach(([k, id]) => keyPool(k) && add(keyPool(k), id));
  // 2) o resto do depth chart, por ordem de profundidade
  const ranked = [];
  (depth?.depthchart || []).forEach((c) => Object.entries(c.positions || {}).forEach(([k, v]) => (v.athletes || []).forEach((a, i) => keyPool(k) && ranked.push([i, keyPool(k), a.id]))));
  ranked.sort((a, b) => a[0] - b[0]).forEach(([, p, id]) => add(p, id));
  // 3) o elenco, pela produção na temporada
  const st = (a) => statsById[String(a.id)] || {};
  const items = (roster?.athletes || []).flatMap((g) => g.items || []);
  Object.values(statsById).forEach((p) => items.push({ id: p.id, position: { abbreviation: p.p } }));
  items.map((a) => [a, ROSTER_POOL[a.position?.abbreviation]]).filter(([, p]) => p)
    .sort(([a], [b]) => offScore(st(b)) + defScore(st(b)) - offScore(st(a)) - defScore(st(a)) || (b.experience?.years || 0) - (a.experience?.years || 0))
    .forEach(([a, p]) => add(p, a.id));
  // edge rusher pode vir do grupo de DE e vice-versa
  pools.edge = [...(pools.edge || []), ...(pools.de || [])].filter((v, i, arr) => arr.indexOf(v) === i);
  pools.de = [...(pools.de || []), ...(pools.dt || []).slice(2)].filter((v, i, arr) => arr.indexOf(v) === i);
  pools.fb = [...(pools.fb || []), ...(pools.rb || []).slice(1), ...(pools.te || []).slice(1)].filter((v, i, arr) => arr.indexOf(v) === i);
  return pools;
}
function applyTemplates(base, pools, offKey, defKey) {
  const f = { ...base, spots: {}, labels: {} };
  const fill = (tpl) => {
    const used = new Set();
    const out = {};
    // vagas do mesmo grupo são preenchidas na ordem (1º, 2º, ...), cada jogador uma vez só
    [...tpl].sort((a, b) => a[2] - b[2]).forEach(([key, pool, , x, y, label]) => {
      const id = pool === "base" ? base.off[key] && String(base.off[key]) : (pools[pool] || []).find((v) => !used.has(v));
      if (!id) return;
      used.add(id);
      out[key] = id;
      f.spots[key] = [x, y];
      f.labels[key] = label;
    });
    return out;
  };
  if (offKey && OFF_TPL[offKey]) {
    const t = OFF_TPL[offKey];
    f.off = fill([...OL_SPOTS, ...t.s]);
    Object.assign(f, { offName: t.n, rbs: t.rbs, te: t.te, wr: t.wr });
  }
  if (defKey && DEF_TPL[defKey]) {
    const t = DEF_TPL[defKey];
    f.def = fill(t.s);
    Object.assign(f, { defName: t.n, dl: t.dl, lb: t.lb, dbs: t.dbs, is34: false });
  }
  return f;
}

function formationText(f) {
  const personnel = `${f.rbs}${f.te}`;
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const offTxt = `<b>${personnel} personnel</b> <span class="muted">(${esc(f.offName)})</span><br><span class="small">${plural(f.rbs, "running back", "running backs")}, ${plural(f.te, "tight end", "tight ends")} e ${plural(f.wr, "wide receiver", "wide receivers")}.</span>`;
  let defName = `${f.dl}-${f.lb}`;
  if (f.dbs === 5) defName = `Nickel ${f.dl}-${f.lb}-5`;
  if (f.dbs === 6) defName = `Dime ${f.dl}-${f.lb}-6`;
  const defTxt = `<b>${esc(defName)}</b> <span class="muted">(${esc(f.defName)})</span><br><span class="small">${f.dl} na linha defensiva, ${f.lb} linebackers e ${f.dbs} defensive backs.</span>`;
  return { offTxt, defTxt };
}

// Celular: abre a linha ofensiva e desce quem ficaria por cima de outro jogador
const OL_PHONE = { lt: 26, lg: 38, c: 50, rg: 62, rt: 74 };
function phoneOffense(keys, spot) {
  const out = {}, placed = [];
  const free = ([x, y]) => placed.every(([a, b]) => Math.abs(a - x) >= 11.5 || Math.abs(b - y) >= 11);
  keys.filter((k) => OL_PHONE[k]).forEach((k) => placed.push((out[k] = [OL_PHONE[k], 57])));
  const X = { te: 87, te2: 13, wr1: 7, wr2: 93 };
  keys.filter((k) => !OL_PHONE[k]).map((k) => [k, spot(k) || [50, 85]]).sort((a, b) => a[1][1] - b[1][1]).forEach(([k, [x, y]]) => {
    const p = [X[k] ?? x, y];
    while (!free(p) && p[1] < 92) p[1] += 1;
    placed.push((out[k] = p));
  });
  return (k) => out[k];
}
function fieldHTML(lg, f, info) {
  const dot = (key, id, side, pos) => {
    if (!id) return "";
    const a = info(id);
    const last = (a.name || "").split(" ").slice(1).join(" ") || a.name || "";
    const style = pos ? `left:${pos[0]}%;top:${pos[1]}%` : "";
    return `<button class="dot ${side}" data-id="${esc(id)}" style="${style}" title="${esc(a.name)}">
      <span class="ring"><img src="${headshot(lg, esc(id))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"></span>
      <span class="plabel">${esc(f.labels?.[key] || POS_LABEL[key] || key.toUpperCase())}${a.jersey ? " #" + esc(a.jersey) : ""}</span>
      <span class="nm">${esc(last)}</span></button>`;
  };
  const spot = (k) => f.spots?.[k] || (f.is34 && SPOTS_34[k]) || SPOTS[k];
  const offSpot = isPhone() ? phoneOffense(Object.keys(f.off).filter((k) => f.off[k]), spot) : spot;
  const extra = Object.keys(f.def).filter((k) => !spot(k));
  const offDots = Object.entries(f.off).map(([k, id]) => dot(k, id, "off", offSpot(k) || [50, 85])).join("");
  const defDots = Object.entries(f.def).map(([k, id]) => dot(k, id, "def", spot(k) || [20 + extra.indexOf(k) * 15, 26])).join("");
  const stDots = Object.entries(f.st).map(([k, id]) => dot(k, id, "off", null)).join("");
  return `<div class="field" id="field">
      <span class="side-tag" style="top:8px">Defesa</span><span class="side-tag" style="bottom:8px">Ataque</span>
      ${defDots}${offDots}
    </div>
    ${stDots ? `<div class="side-label">Special teams</div><div class="st-row">${stDots}</div>` : ""}`;
}

// fundo escurecido atrás de um card flutuante; clicar nele fecha o card
function dimBackground(onClose) {
  const d = document.createElement("div");
  d.className = "dim";
  d.addEventListener("click", (e) => { e.stopPropagation(); onClose(); });
  document.body.appendChild(d);
  document.body.classList.add("no-scroll");
  return () => { d.remove(); if (!document.querySelector(".dim")) document.body.classList.remove("no-scroll"); };
}
const isPhone = () => matchMedia("(max-width: 720px)").matches;

function bindField(lg, container, info) {
  let pop = null, undim = null;
  const close = () => { if (pop) { pop.remove(); pop = null; } undim?.(); undim = null; container.querySelectorAll(".dot.sel").forEach((d) => d.classList.remove("sel")); };
  container.querySelectorAll(".dot").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const wasSel = b.classList.contains("sel");
      close();
      if (wasSel) return;
      b.classList.add("sel");
      const a = info(b.dataset.id);
      pop = document.createElement("div");
      pop.className = "pop";
      const bio = [a.pos, a.age ? `${a.age} anos` : "", fmtHeight(a.height), fmtWeight(a.weight), a.exp].filter(Boolean).join(" · ");
      pop.innerHTML = `<div class="pop-x"><button class="x" aria-label="Fechar">×</button></div>
        <div class="head"><img src="${headshot(lg, esc(b.dataset.id))}" alt="" onerror="this.style.visibility='hidden'"><div><b>${esc(a.name)}</b><span class="bio">${a.jersey ? "#" + esc(a.jersey) + " · " : ""}${esc(bio)}</span></div></div>
        <div class="st">${esc(statLine(a.stats)) || '<span class="muted">Sem estatísticas na temporada.</span>'}</div>
        <p style="margin:8px 0 0"><a class="btn small" href="${playerHref(lg, b.dataset.id)}">Ver página do jogador</a></p>`;
      pop.addEventListener("click", (ev) => ev.stopPropagation());
      pop.querySelector(".x").addEventListener("click", close);
      if (isPhone()) {
        // no celular vira um card no meio da tela, com o fundo escurecido
        pop.classList.add("modal");
        document.body.appendChild(pop);
        undim = dimBackground(close);
        return;
      }
      const host = b.closest(".field") || b.closest(".st-row").parentElement;
      host.style.position = "relative";
      host.appendChild(pop);
      const hr = host.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      let left = br.left - hr.left + br.width / 2 - 135;
      left = Math.max(6, Math.min(left, hr.width - 276));
      let top = br.bottom - hr.top + 6;
      if (top + 170 > hr.height && br.top - hr.top > 180) top = br.top - hr.top - pop.offsetHeight - 6;
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    })
  );
  document.addEventListener("click", (e) => { if (pop && !pop.contains(e.target)) close(); });
}

// ------------------------------------------------------------------ Formação dos dois times na página do jogo
async function fillLineup(lg, tid, el, here) {
  try {
    const players = await loadPlayers(lg).catch(() => []);
    const statsById = Object.fromEntries(players.filter((p) => p.t === tid).map((p) => [String(p.id), p]));
    const [roster, depth] = await Promise.all([fetchRoster(lg, tid), lg === "nfl" ? fetchDepth(lg, tid) : Promise.resolve(null)]);
    if (location.hash !== here || !el.isConnected) return;
    const people = {};
    (roster.athletes || []).forEach((g) => g.items.forEach((a) => (people[String(a.id)] = a)));
    (depth?.depthchart || []).forEach((c) => Object.values(c.positions).forEach((p) => p.athletes.forEach((a) => {
      if (!people[String(a.id)]) people[String(a.id)] = { id: a.id, displayName: a.displayName, jersey: a.jersey, position: p.position };
    })));
    const info = (aid) => {
      const a = people[String(aid)] || {};
      const st = statsById[String(aid)];
      const exp = lg === "nfl" ? (a.experience?.years != null ? (a.experience.years === 0 ? "novato" : `${a.experience.years}º ano na liga`) : "") : a.experience?.displayValue || "";
      return { name: a.displayName || st?.n || "", jersey: a.jersey, pos: a.position?.abbreviation || st?.p, age: a.age, height: a.displayHeight, weight: a.displayWeight, exp, stats: st };
    };
    const base = formationFromDepth(depth) || formationFromRoster(roster, statsById);
    const f = applyTemplates(base, buildPools(depth, roster, statsById, base), "", "");
    const t2 = formationText(f);
    el.innerHTML = `<div class="formation-head"><div class="card"><h3>Ataque · ${esc(base.offName || "")}</h3>${t2.offTxt}</div><div class="card"><h3>Defesa · ${esc(base.defName || "")}</h3>${t2.defTxt}</div></div>${fieldHTML(lg, f, info)}`;
    bindField(lg, el, info);
  } catch (e) {
    el.innerHTML = '<p class="muted">Não consegui carregar a formação deste time agora.</p>';
  }
}
function lineupsHTML(lg, away, home) {
  const blk = (c) => `<details class="bgroup lineup" data-tid="${esc(c.team.id)}"><summary><h3>${img(c.team.logo || c.team.logos?.[0]?.href, "", "dlogo")} ${esc(c.team.displayName || c.team.abbreviation)}</h3></summary><div class="lineup-body"><p class="muted small">Carregando…</p></div></details>`;
  return `<details class="sec" open><summary><h2>Formações</h2></summary>
    <p class="muted small">${lg === "nfl" ? "Titulares pelo depth chart, não é a escalação oficial do dia." : "Titulares estimados pela produção na temporada."}</p>
    ${blk(away)}${blk(home)}</details>`;
}
