/* Motor do painel de simulação: guarda o estado do jogo simulado e monta as respostas
   no mesmo formato da ESPN, para o site mostrar a simulação sem saber que é uma. */
(function (root) {
  const other = (s) => (s === "home" ? "away" : "home");
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const any = (l) => l[Math.floor(Math.random() * l.length)];
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const ORD = ["", "1st", "2nd", "3rd", "4th"];
  const qName = (q) => (q > 4 ? (q === 5 ? "OT" : `${q - 4}OT`) : ORD[q]);
  const T = {
    kickoff: ["53", "Kickoff", "K"], koTD: ["32", "Kickoff Return Touchdown", "TD"], rush: ["5", "Rush", "RUSH"], rushTD: ["68", "Rushing Touchdown", "TD"],
    pass: ["24", "Pass Reception", "REC"], passTD: ["67", "Passing Touchdown", "TD"], inc: ["3", "Pass Incompletion", ""], sack: ["7", "Sack", ""],
    int: ["26", "Pass Interception Return", "INTR"], pick6: ["36", "Interception Return Touchdown", "TD"], fumble: ["29", "Fumble Recovery (Opponent)", ""],
    punt: ["52", "Punt", "PUNT"], puntTD: ["34", "Punt Return Touchdown", "TD"], fg: ["59", "Field Goal Good", "FG"], fgMiss: ["60", "Field Goal Missed", "FGM"],
    pen: ["8", "Penalty", "PEN"], safety: ["20", "Safety", "SF"], timeout: ["21", "Timeout", "TO"], endQ: ["2", "End Period", "EP"], half: ["65", "End of Half", "EH"], end: ["66", "End of Game", "EG"],
  };
  const FOULS = { // falta: [de quem, jardas, first down automático]
    "False Start": ["off", 5], "Offensive Holding": ["off", 10], "Delay of Game": ["off", 5], "Offensive Pass Interference": ["off", 10],
    "Defensive Offside": ["def", 5], "Encroachment": ["def", 5], "Defensive Holding": ["def", 5, true], "Defensive Pass Interference": ["def", 15, true], "Roughing the Passer": ["def", 15, true], "Unnecessary Roughness": ["def", 15, true],
  };
  // posições que servem para cada função, e a estatística da temporada que põe os titulares na frente
  const ROLES = {
    qb: [/^QB$/, "att"], rb: [/^(RB|FB|QB|WR|HB|TB)$/, "car"], rec: [/^(WR|TE|RB|FB)$/, "rec"], k: [/^(PK|K)$/, "fgm"], p: [/^P$/, "punts"],
    def: [/^(CB|S|SS|FS|DB|LB|ILB|OLB|MLB|DE|DT|NT|DL|EDGE)$/, "tkl"], db: [/^(CB|S|SS|FS|DB|LB|ILB|OLB|MLB)$/, "tkl"], rush: [/^(DE|DT|NT|DL|EDGE|LB|OLB|ILB|MLB)$/, "sck"],
    ret: [/^(WR|RB|CB|S|DB)$/, "krt"], ol: [/^(OT|G|C|OL|T|OG)$/, "gp"], pen: [/^(OT|G|C|OL|T|OG|TE|WR)$/, "gp"],
  };

  class SimGame {
    // base = resumo da ESPN; event = o mesmo jogo no scoreboard; rosters = { home: [...], away: [...] }
    constructor({ lg, base, event, rosters }) {
      Object.assign(this, { lg, base, event, rosters });
      this.id = String(event.id);
      const cs = base.header.competitions[0].competitors;
      this.team = {};
      for (const s of ["home", "away"]) {
        const t = cs.find((c) => c.homeAway === s).team;
        this.team[s] = { ...t, id: String(t.id), abbr: t.abbreviation, logo: t.logos?.[0]?.href || t.logo };
      }
      // sigla usada no texto das jogadas: só letras, senão o campo animado não reconhece
      const code = (t) => { const c = t.abbr.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4); return c.length > 1 ? c : String(t.location || t.displayName).toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3); };
      for (const s of ["home", "away"]) this.team[s].code = code(this.team[s]);
      this.real = (base.drives?.previous || []).flatMap((d) => (d.plays || []).map((p) => ({ p, d })));
      this.reset();
    }
    reset(real = false) {
      this.m = { real, ri: 0, st: "pre", q: 1, clk: 900, score: { home: 0, away: 0 }, line: { home: [], away: [] }, pos: "away", yl: 65, down: 1, dist: 10, kick: "home", opener: "home", drives: [], scoring: [], wp: [], parts: {}, n: 0, to: { home: 3, away: 3 }, at: null };
    }
    dir(s) { return s === "home" ? 1 : -1; }
    toGoal(s = this.m.pos, yl = this.m.yl) { return s === "home" ? 100 - yl : yl; }
    fromOwn(s, y) { return s === "home" ? y : 100 - y; } // jarda y do próprio campo na escala da ESPN
    spot(yl, key = "code") { yl = Math.round(yl); return yl === 50 ? "50" : yl < 50 ? `${this.team.home[key]} ${yl}` : `${this.team.away[key]} ${100 - yl}`; }
    ddText(m = this.m) {
      if (m.down < 1) return "";
      const g = this.toGoal(m.pos, m.yl);
      return `${ORD[m.down]} & ${m.dist >= g ? "Goal" : m.dist} at ${this.spot(m.yl, "abbr")}`;
    }
    list(side, role) {
      const [re, st] = ROLES[role];
      const l = (this.rosters[side] || []).filter((a) => re.test(a.pos));
      const pool = l.length ? l : this.rosters[side] || [];
      const own = role === "rb" ? (a) => (/^(RB|HB|TB|FB)$/.test(a.pos) ? 1000 : 0) : () => 0;
      return [...pool].sort((a, b) => (b.st?.[st] || 0) + own(b) - (a.st?.[st] || 0) - own(a));
    }
    // jogador escolhido pelo id, ou um dos principais da função
    who(side, role, id, top = 1, not) {
      const l = this.list(side, role).filter((a) => a.id !== not);
      return (id && (this.rosters[side] || []).find((a) => a.id === String(id))) || any(l.slice(0, top)) || { id: "", name: this.team[side].abbr, short: this.team[side].abbr };
    }

    // ---------------------------------------------------------------- relógio e períodos
    start() { const m = this.m; if (m.st === "pre") { m.st = "in"; m.at = new Date().toISOString(); } }
    // deixa o jogo pronto para receber uma jogada
    ready() {
      const m = this.m;
      if (m.st === "post") return false;
      this.start();
      if (m.st === "half") this.second();
      if (m.clk <= 0) { this.endPeriod(); if (m.st === "half") this.second(); }
      return m.st === "in";
    }
    second() { const m = this.m; m.st = "in"; m.q = 3; m.clk = 900; m.to = { home: 3, away: 3 }; m.kick = other(m.opener); }
    endPeriod() {
      const m = this.m;
      if (m.st === "post") return;
      if (m.st === "half") { this.second(); return; }
      this.start();
      m.clk = 0;
      const tie = m.score.home === m.score.away;
      const over = m.q >= 4 && !tie;
      this.note(over ? T.end : m.q === 2 ? T.half : T.endQ, over ? "END GAME" : `END QUARTER ${m.q}`);
      if (over) this.finish(true);
      else if (m.q === 2) { this.close("END OF HALF"); m.st = "half"; }
      else { m.q++; m.clk = m.q > 4 ? 600 : 900; if (m.q > 4) { this.close("END OF HALF"); m.kick = any(["home", "away"]); } }
    }
    finish(noted) {
      const m = this.m;
      if (m.st === "post") return;
      this.start();
      if (!noted) this.note(T.end, "END GAME");
      this.close("END OF GAME");
      m.clk = 0; m.st = "post";
    }
    timeout(side) {
      if (!this.ready() || !this.m.to[side]) return;
      this.m.to[side]--;
      this.note(T.timeout, `Timeout #${3 - this.m.to[side]} by ${this.team[side].code} at ${mmss(this.m.clk).padStart(5, "0")}.`);
    }

    // ---------------------------------------------------------------- drives e registro das jogadas
    drive(side) {
      const m = this.m, last = m.drives[m.drives.length - 1];
      if (last && !last.result && last.side === side) return last;
      if (last && !last.result) this.close("");
      const d = { id: `${this.id}9${m.drives.length + 1}`, side, start: null, end: null, plays: [], yards: 0, result: "", t0: this.tick() };
      m.drives.push(d);
      return d;
    }
    tick() { return (this.m.q - 1) * 900 + (900 - this.m.clk); }
    at() { return { period: { type: "quarter", number: this.m.q }, clock: { displayValue: mmss(this.m.clk) }, yardLine: this.m.yl, text: this.spot(this.m.yl, "abbr") }; }
    close(result) { const d = this.m.drives[this.m.drives.length - 1]; if (d && !d.result) { d.result = result || "END"; d.end = d.end || this.at(); } }
    pointOf(side, yl, down, dist) {
      const g = this.toGoal(side, yl), o = { down, distance: dist, yardLine: yl, yardsToEndzone: g, team: { id: this.team[side].id } };
      if (down >= 1) { const t = this.ddText({ pos: side, yl, down, dist }); Object.assign(o, { downDistanceText: t, shortDownDistanceText: t.split(" at ")[0], possessionText: this.spot(yl, "abbr") }); }
      return o;
    }
    here(side = this.m.pos) { return this.pointOf(side, this.m.yl, this.m.kick ? 0 : this.m.down, this.m.dist); }
    // aviso sem jogada (timeout, fim de quarto)
    note(type, text) {
      const h = this.here();
      const m = this.m, last = m.drives[m.drives.length - 1], end = last?.end;
      this.push(m.kick && last ? last : this.drive(m.kick ? other(m.kick) : m.pos), { type, text, start: h, end: h, yards: 0, secs: 0, parts: [] });
      if (m.kick && last) last.end = end; // drive que já acabou: o fim dele não muda
    }
    push(d, { type, text, start, end, yards, secs, parts, air, pts, clock }) {
      const m = this.m, id = `${this.id}7${String(++m.n).padStart(4, "0")}`;
      const p = {
        id, sequenceNumber: String(m.n * 100), type: { id: type[0], text: type[1], abbreviation: type[2] }, text,
        awayScore: m.score.away, homeScore: m.score.home, period: { number: m.q }, clock: { value: m.clk, displayValue: mmss(clock ?? m.clk) },
        scoringPlay: !!pts, scoreValue: pts ? pts.n : 0, statYardage: yards, start, end, wallclock: new Date().toISOString(),
      };
      if (pts) {
        const t = this.team[pts.side];
        const sc = { TD: ["touchdown", "Touchdown"], FG: ["field-goal", "Field Goal"], SF: ["safety", "Safety"] }[pts.kind];
        p.scoringType = { name: sc[0], displayName: sc[1], abbreviation: pts.kind };
        m.scoring.push({ id, type: p.type, text: pts.text, awayScore: p.awayScore, homeScore: p.homeScore, period: p.period, clock: p.clock, scoringType: p.scoringType, team: { id: t.id, displayName: t.displayName, abbreviation: t.abbr, logo: t.logo } });
      }
      d.start = d.start || { ...this.at(), yardLine: start.yardLine, text: this.spot(start.yardLine, "abbr") };
      d.plays.push(p);
      m.parts[id] = { list: parts.filter((x) => x.a?.id).map((x) => ({ type: x.r, side: x.s, id: x.a.id, name: x.a.name, short: x.a.short, jersey: x.a.jersey })), air, yards, kind: type[1] };
      m.clk = Math.max(0, m.clk - (secs || 0));
      d.end = { ...this.at(), yardLine: end.yardLine, text: this.spot(end.yardLine, "abbr") };
      d.secs = this.tick() - d.t0;
      m.wp.push({ homeWinPercentage: this.winPct(), tiePercentage: 0, playId: id });
      return p;
    }
    winPct() {
      const m = this.m, left = Math.max(1, m.q > 4 ? m.clk : 3600 - this.tick());
      const ball = m.kick ? 0 : this.dir(m.pos) * (3 - this.toGoal() / 25);
      return clamp(1 / (1 + Math.exp(-(m.score.home - m.score.away + ball) / (7.5 * Math.sqrt(left / 3600) + 0.4))), 0.001, 0.999);
    }
    points(side, n) { const m = this.m; m.score[side] += n; for (const s of ["home", "away"]) while (m.line[s].length < m.q) m.line[s].push(0); m.line[side][m.q - 1] += n; }

    // ---------------------------------------------------------------- jogadas
    // põe a bola com um time a tantas jardas da end zone adversária
    ball(side, toGoal, down = 1, dist = 10) {
      const m = this.m;
      if (m.pos !== side || m.kick) this.close("");
      Object.assign(m, { kick: null, pos: side, yl: side === "home" ? 100 - toGoal : toGoal, down, dist: Math.min(dist, toGoal) });
    }
    conversion(side, conv, k, o) {
      const nm = (a) => a.short;
      if (conv === "2pt" || conv === "2ptfail") {
        const ok = conv === "2pt", q = this.who(side, "qb", o.qb), r = this.who(side, "rec", null, 3);
        return { n: ok ? 2 : 0, long: ` TWO-POINT CONVERSION ATTEMPT. ${nm(q)} pass to ${nm(r)} is ${ok ? "complete. ATTEMPT SUCCEEDS." : "incomplete. ATTEMPT FAILS."}`, short: ok ? `(${q.name} Pass to ${r.name} for Two-Point Conversion)` : "(Two-Point Pass Conversion Failed)", parts: [] };
      }
      const ok = conv !== "xpmiss";
      return { n: ok ? 1 : 0, long: ` ${nm(k)} extra point is ${ok ? "GOOD" : "No Good"}.`, short: ok ? `(${k.name} Kick)` : "(Kick failed)", parts: [{ r: "patScorer", s: side, a: k, ok }] };
    }
    turnover(side, yl) { Object.assign(this.m, { pos: side, yl: clamp(yl, 1, 99), down: 1, dist: 10, kick: null }); this.m.dist = Math.min(10, this.toGoal()); }
    play(k, o = {}) {
      if (!this.ready()) return null;
      const m = this.m;
      if (k === "kickoff" && !m.kick) m.kick = m.pos;
      if (k !== "kickoff" && m.kick) { this.kickoff({ result: "tb" }); if (!this.ready()) return null; }
      if (k === "td") return this.play(o.how || "pass", { ...o, yards: this.toGoal() });
      return this[k === "int" ? "intercept" : k](o);
    }
    // aplica o ganho e devolve o ponto final
    gain(y) {
      const m = this.m;
      m.yl += this.dir(m.pos) * y;
      if (y >= m.dist) { m.down = 1; m.dist = Math.min(10, this.toGoal()); } else { m.down++; m.dist -= y; }
      const out = m.down > 4;
      if (out) { this.turnover(other(m.pos), m.yl); }
      return out;
    }
    yds(n) { return n === 0 ? "no gain" : `${n} yard${Math.abs(n) === 1 ? "" : "s"}`; }
    lane(o, w) { return o.lane || any(w); }
    td(side, conv, o, main, short, type, base) {
      const k = this.who(side, "k", null), c = this.conversion(side, conv, k, o);
      this.points(side, 6 + c.n);
      const end = { down: -1, distance: -1, yardLine: side === "home" ? 100 : 0, yardsToEndzone: 0, team: { id: this.team[side].id } };
      this.m.kick = side; this.m.yl = this.fromOwn(side, 35);
      return this.push(base.d, { ...base, type, end, text: `${main}, TOUCHDOWN.${c.long}`, parts: [...base.parts, ...c.parts], pts: { side, n: 6 + c.n, kind: "TD", text: `${short} ${c.short}` } });
    }
    pass(o) {
      const m = this.m, s = m.pos, D = other(s), g = this.toGoal();
      const y = clamp(Math.round(o.yards ?? rnd(3, 16)), -(99 - g), g), isTD = y >= g;
      const q = this.who(s, "qb", o.qb), r = this.who(s, "rec", o.rec, 5, q.id), t = this.who(D, "def", o.tk, 9);
      const deep = o.depth ? o.depth === "deep" : y > 18;
      const air = o.air ?? (y <= 0 ? y - 1 : Math.round(y * (deep ? 0.8 : 0.6)));
      const d = this.drive(s), start = this.here(), lane = this.lane(o, ["left", "middle", "right"]);
      const caught = this.lg === "cfb" && !isTD ? ` caught at ${this.spot(clamp(m.yl + this.dir(s) * air, 1, 99))},` : "";
      const head = `${o.gun === false ? "" : "(Shotgun) "}${q.short} pass ${deep ? "deep" : "short"} ${lane} to ${r.short}${caught}`;
      const base = { d, start, yards: y, secs: isTD ? 8 : rnd(24, 38), air, parts: [{ r: "passer", s, a: q }, { r: "receiver", s, a: r }] };
      if (isTD) { d.yards += y; this.close("TD"); return this.td(s, o.conv, o, `${head} for ${this.yds(y)}`, `${r.name} ${y} Yd pass from ${q.name}`, T.passTD, base); }
      return this.normal(base, y, T.pass, `${head} to ${this.spot(m.yl + this.dir(s) * y)} for ${this.yds(y)} (${t.short}).`, { r: "tackler", s: D, a: t });
    }
    normal(base, y, type, text, tk) {
      base.d.yards += y;
      const out = this.gain(y);
      if (out) this.close("DOWNS");
      return this.push(base.d, { ...base, type, text, end: this.here(), parts: tk ? [...base.parts, tk] : base.parts });
    }
    inc(o) {
      const s = this.m.pos, D = other(s), q = this.who(s, "qb", o.qb), r = this.who(s, "rec", o.rec, 5, q.id);
      const pd = o.tk || Math.random() < 0.4 ? this.who(D, "db", o.tk, 6) : null;
      return this.normal({ d: this.drive(s), start: this.here(), yards: 0, secs: rnd(5, 8), parts: [{ r: "passer", s, a: q }, { r: "target", s, a: r }] }, 0, T.inc,
        `(Shotgun) ${q.short} pass incomplete ${o.depth || any(["short", "short", "deep"])} ${this.lane(o, ["left", "middle", "right"])} to ${r.short}${pd ? ` (${pd.short})` : ""}.`, pd && { r: "passDefender", s: D, a: pd });
    }
    rush(o) {
      const m = this.m, s = m.pos, D = other(s), g = this.toGoal();
      const y = clamp(Math.round(o.yards ?? rnd(-1, 9)), -(99 - g), g), isTD = y >= g;
      const r = this.who(s, "rb", o.rb, 2), t = this.who(D, "def", o.tk, 9), d = this.drive(s);
      const L = { left: "left end", middle: "up the middle", right: "right end" };
      const lane = o.lane ? L[o.lane] : any(["left end", "left tackle", "left guard", "up the middle", "right guard", "right tackle", "right end"]);
      const base = { d, start: this.here(), yards: y, secs: isTD ? 7 : rnd(30, 42), parts: [{ r: "rusher", s, a: r }] };
      if (isTD) { d.yards += y; this.close("TD"); return this.td(s, o.conv, o, `${r.short} ${lane} for ${this.yds(y)}`, `${r.name} ${y} Yd Run`, T.rushTD, base); }
      return this.normal(base, y, T.rush, `${r.short} ${lane} to ${this.spot(m.yl + this.dir(s) * y)} for ${this.yds(y)} (${t.short}).`, { r: "tackler", s: D, a: t });
    }
    sack(o) {
      const m = this.m, s = m.pos, D = other(s), room = 100 - this.toGoal();
      const y = Math.abs(Math.round(o.yards ?? rnd(4, 9))) || 1;
      if (y >= room) return this.safety({ ...o, qb: o.qb });
      const q = this.who(s, "qb", o.qb), t = this.who(D, "rush", o.tk, 4);
      return this.normal({ d: this.drive(s), start: this.here(), yards: -y, secs: rnd(28, 38), parts: [{ r: "passer", s, a: q }] }, -y, T.sack,
        `(Shotgun) ${q.short} sacked at ${this.spot(m.yl - this.dir(s) * y)} for ${this.yds(-y)} (${t.short}).`, { r: "sackedBy", s: D, a: t });
    }
    safety(o) {
      const m = this.m, s = m.pos, D = other(s), q = this.who(s, "qb", o.qb), t = this.who(D, "rush", o.tk, 4), y = 100 - this.toGoal();
      const d = this.drive(s), start = this.here();
      this.points(D, 2);
      this.close("SAFETY");
      m.kick = s; m.yl = this.fromOwn(s, 20);
      return this.push(d, { type: T.safety, start, end: { down: -1, distance: -1, yardLine: s === "home" ? 0 : 100, yardsToEndzone: 0, team: { id: this.team[D].id } }, yards: -y, secs: 6,
        text: `(Shotgun) ${q.short} sacked in End Zone for ${this.yds(-y)} (${t.short}), SAFETY.`, parts: [{ r: "passer", s, a: q }, { r: "sackedBy", s: D, a: t }], pts: { side: D, n: 2, kind: "SF", text: `${t.name} Safety` } });
    }
    intercept(o) {
      const m = this.m, s = m.pos, D = other(s), dir = this.dir(s), q = this.who(s, "qb", o.qb), r = this.who(s, "rec", o.rec, 5, q.id);
      const x = this.who(D, "db", o.db, 5), t = this.who(s, "rec", null, 5, r.id), d = this.drive(s), start = this.here();
      const deep = o.depth === "deep";
      const at = clamp(m.yl + dir * (deep ? 22 : 7), 1, 99), room = this.toGoal(D, at);
      const ret = o.td ? room : clamp(Math.round(o.ret ?? rnd(0, 15)), 0, room), isTD = ret >= room;
      const head = `(Shotgun) ${q.short} pass ${deep ? "deep" : "short"} ${this.lane(o, ["left", "middle", "right"])} intended for ${r.short} INTERCEPTED by ${x.short} at ${this.spot(at)}. ${x.short}`;
      const base = { d, start, yards: ret, secs: 9, parts: [{ r: "passer", s, a: q }, { r: "target", s, a: r }, { r: "returner", s: D, a: x }] };
      if (isTD) { this.close("INT TD"); return this.td(D, o.conv, {}, `${head} for ${this.yds(ret)}`, `${x.name} ${ret} Yd Interception Return`, T.pick6, base); }
      const y2 = at - dir * ret;
      this.close("INT");
      this.turnover(D, y2);
      return this.push(d, { ...base, type: T.int, end: this.here(), text: `${head} to ${this.spot(y2)} for ${this.yds(ret)} (${t.short}).`, parts: [...base.parts, { r: "tackler", s, a: t }] });
    }
    fumble(o) {
      const m = this.m, s = m.pos, D = other(s), dir = this.dir(s), g = this.toGoal();
      const y = clamp(Math.round(o.yards ?? rnd(0, 8)), -(98 - g), g - 1), at = m.yl + dir * y;
      const r = this.who(s, "rb", o.rb, 2), t = this.who(D, "def", o.tk, 9), x = this.who(D, "def", o.db, 9, t.id), d = this.drive(s), start = this.here();
      d.yards += y;
      this.close("FUMBLE");
      this.turnover(D, at);
      return this.push(d, { type: T.fumble, start, end: this.here(), yards: y, secs: 9, text: `${r.short} ${o.lane === "left" ? "left end" : o.lane === "right" ? "right end" : "up the middle"} to ${this.spot(at)} for ${this.yds(y)}. FUMBLES (${t.short}), RECOVERED by ${this.team[D].code}-${x.short} at ${this.spot(at)}.`,
        parts: [{ r: "rusher", s, a: r }, { r: "forcedBy", s: D, a: t }, { r: "recoverer", s: D, a: x }] });
    }
    kickoff(o) {
      const m = this.m, K = m.kick, R = other(K), dir = this.dir(K);
      const k = this.who(K, "k", o.k), r = this.who(R, "ret", o.ret, 3), t = this.who(K, "def", null, 9);
      const from = m.yl = this.fromOwn(K, this.toGoal(K, m.yl) === 80 ? 20 : 35), start = { down: 1, distance: 10, yardLine: from, yardsToEndzone: 65, team: { id: this.team[K].id } };
      m.pos = R; m.kick = null; // o drive começa com o time que recebe
      const last = m.drives[m.drives.length - 1];
      if (last && !last.result) this.close("");
      const d = this.drive(R), head = `${k.short} kicks`;
      const kp = { r: "kicker", s: K, a: k }, rp = { r: "returner", s: R, a: r };
      if (!["ret", "td"].includes(o.result)) {
        const tb = this.lg === "nfl" ? 35 : 25;
        this.turnover(R, this.fromOwn(R, tb));
        return this.push(d, { type: T.kickoff, start, end: this.here(), yards: 65, secs: 0, text: `${head} 65 yards from ${this.spot(from)} to end zone, Touchback to the ${this.spot(m.yl)}.`, parts: [kp] });
      }
      const own = 5, land = this.fromOwn(R, own), dist = Math.abs(land - from);
      const y = o.result === "td" ? 100 - own : clamp(Math.round(o.yards ?? rnd(15, 32)), 0, 94);
      const text = `${head} ${dist} yards from ${this.spot(from)} to ${this.spot(land)}. ${r.short}`;
      if (o.result === "td") { m.pos = R; this.close("KICKOFF RETURN TD"); return this.td(R, o.conv, {}, `${text} for ${this.yds(y)}`, `${r.name} ${y} Yd Kickoff Return`, T.koTD, { d, start, yards: y, secs: 13, parts: [kp, rp] }); }
      this.turnover(R, land - dir * y);
      return this.push(d, { type: T.kickoff, start, end: this.here(), yards: y, secs: 6, text: `${text} to ${this.spot(m.yl)} for ${this.yds(y)} (${t.short}).`, parts: [kp, rp, { r: "tackler", s: K, a: t }] });
    }
    punt(o) {
      const m = this.m, s = m.pos, R = other(s), dir = this.dir(s), g = this.toGoal();
      const k = this.who(s, "p", o.p), r = this.who(R, "ret", o.ret, 3), t = this.who(s, "def", null, 9), d = this.drive(s), start = this.here();
      let y = clamp(Math.round(o.yards ?? rnd(38, 52)), 10, 75);
      const tb = o.result === "tb" || y >= g;
      if (tb) y = g;
      const land = m.yl + dir * y, kp = { r: "punter", s, a: k }, rp = { r: "returner", s: R, a: r };
      const base = { d, start, yards: y, secs: 9 };
      this.close("PUNT");
      if (tb) { this.turnover(R, this.fromOwn(R, 20)); return this.push(d, { ...base, type: T.punt, end: this.here(), text: `${k.short} punts ${y} yards to end zone, Touchback.`, parts: [kp] }); }
      const head = `${k.short} punts ${y} yards to ${this.spot(land)}`;
      if (o.result === "td") { d.result = "PUNT RETURN TD"; const n = this.toGoal(R, land); return this.td(R, o.conv, {}, `${head}. ${r.short} for ${this.yds(n)}`, `${r.name} ${n} Yd Punt Return`, T.puntTD, { ...base, parts: [kp, rp] }); }
      if (o.result !== "ret") { this.turnover(R, land); return this.push(d, { ...base, type: T.punt, end: this.here(), text: `${head}, fair catch by ${r.short}.`, parts: [kp, rp] }); }
      const n = clamp(Math.round(o.back ?? rnd(3, 16)), 0, this.toGoal(R, land) - 1);
      this.turnover(R, land - dir * n);
      return this.push(d, { ...base, type: T.punt, end: this.here(), text: `${head}. ${r.short} to ${this.spot(m.yl)} for ${this.yds(n)} (${t.short}).`, parts: [kp, { ...rp, y: n }, { r: "tackler", s, a: t }] });
    }
    fg(o) {
      if (this.toGoal() > 50) this.ball(this.m.pos, 25, 4); // longe demais para chutar: aproxima
      const m = this.m, s = m.pos, D = other(s), n = this.toGoal() + 17 + (this.toGoal() < 1 ? 1 : 0), k = this.who(s, "k", o.k), d = this.drive(s), start = this.here();
      const good = !o.result || o.result === "good";
      const base = { start, yards: n, secs: 5 };
      if (good) {
        this.points(s, 3); this.close("FG");
        m.kick = s; m.yl = this.fromOwn(s, 35);
        return this.push(d, { ...base, type: T.fg, end: { down: -1, distance: -1, yardLine: m.yl, yardsToEndzone: 65, team: { id: this.team[s].id } }, text: `${k.short} ${n} yard field goal is GOOD.`, parts: [{ r: "kicker", s, a: k, good }], pts: { side: s, n: 3, kind: "FG", text: `${k.name} ${n} Yd Field Goal` } });
      }
      this.close("MISSED FG");
      this.turnover(D, clamp(m.yl - this.dir(s) * 7, 1, 99));
      return this.push(d, { ...base, type: T.fgMiss, end: this.here(), text: `${k.short} ${n} yard field goal is No Good, ${{ left: "Wide Left", right: "Wide Right", short: "Short" }[o.result] || "Wide Right"}.`, parts: [{ r: "kicker", s, a: k }] });
    }
    pen(o) {
      const m = this.m, s = m.pos, name = FOULS[o.foul] ? o.foul : any(Object.keys(FOULS)), [who, n, auto] = FOULS[name];
      const side = who === "off" ? s : other(s), a = this.who(side, who === "off" ? (name === "Delay of Game" ? "qb" : name === "Offensive Pass Interference" ? "rec" : "ol") : /Pass Interference|Holding/.test(name) ? "db" : "rush", o.a, name === "Delay of Game" ? 1 : 5), d = this.drive(s), start = this.here(), from = m.yl;
      const g = this.toGoal(), y = who === "off" ? Math.min(n, Math.floor((100 - g) / 2) || 0) : g <= n ? Math.floor(g / 2) : n;
      m.yl += this.dir(s) * (who === "off" ? -y : y);
      if (who === "off") m.dist += y;
      else if (auto || y >= m.dist) { m.down = 1; m.dist = Math.min(10, this.toGoal()); } else m.dist -= y;
      return this.push(d, { type: T.pen, start, end: this.here(), yards: who === "off" ? -y : y, secs: 0, text: `PENALTY on ${this.team[side].code}-${a.short}, ${name}, ${y} yards, enforced at ${this.spot(from)} - No Play.`, parts: [{ r: "penalized", s: side, a }] });
    }
    kneel() {
      const m = this.m, s = m.pos, q = this.who(s, "qb");
      const y = this.toGoal() >= 99 ? 0 : -1;
      return this.normal({ d: this.drive(s), start: this.here(), yards: y, secs: 40, parts: [{ r: "rusher", s, a: q }] }, y, T.rush, `${q.short} kneels to ${this.spot(m.yl + this.dir(s) * y)} for ${this.yds(y)}.`);
    }
    // pontuação direta: leva a bola para um lugar plausível e faz a jogada
    scoreNow(side, kind, o = {}) {
      if (!this.ready()) return null;
      if (kind === "safety") { this.ball(other(side), 97); return this.safety({}); }
      const near = !this.m.kick && this.m.pos === side && this.toGoal() <= (kind === "fg" ? 40 : 45);
      if (!near) this.ball(side, kind === "fg" ? rnd(12, 30) : rnd(4, 38));
      return kind === "fg" ? this.fg({}) : this.play("td", { how: any(["pass", "pass", "rush"]), ...o });
    }
    // jogada que faz sentido para a situação
    auto() {
      if (this.m.real) return this.nextReal();
      if (!this.ready()) return null;
      const m = this.m, R = Math.random();
      if (m.kick) return this.play("kickoff", { result: R < 0.6 ? "tb" : R < 0.99 ? "ret" : "td" });
      const g = this.toGoal();
      const lead = m.score[m.pos] - m.score[other(m.pos)];
      if (m.q === 4 && m.clk < 110 && lead > 0) return this.play("kneel");
      if (m.down === 4) {
        const go = m.q === 4 && m.clk < 240 && lead < -3;
        if (!go && g <= 38) { const p = clamp(1.05 - g / 90, 0.5, 0.98); return this.play("fg", { result: Math.random() < p ? "good" : any(["left", "right"]) }); }
        if (!go && !(m.dist <= 2 && g < 55)) return this.play("punt", { result: any(["fc", "ret", "ret"]) });
      }
      if (R < 0.05) return this.play("pen");
      const short = g <= 12;
      if (R < 0.56) {
        const x = Math.random();
        if (x < 0.06) return this.play("sack");
        if (x < 0.085) return this.play("int", { td: Math.random() < 0.12 });
        if (x < 0.37) return this.play("inc");
        return this.play("pass", { yards: Math.random() < 0.1 && !short ? rnd(20, 48) : Math.min(rnd(1, 15), g) });
      }
      if (Math.random() < 0.015) return this.play("fumble");
      return this.play("rush", { yards: Math.random() < 0.06 ? rnd(12, 32) : any([-2, 0, 1, 2, 3, 3, 4, 4, 5, 6, 8, 10]) });
    }
    // próxima jogada real de um jogo que já aconteceu
    nextReal() {
      const m = this.m, x = this.real[m.ri];
      if (m.st === "post") return null;
      this.start();
      if (m.st === "half") m.st = "in";
      if (!x) { this.finish(true); return null; }
      m.ri++;
      const { p, d } = x, side = String(d.team?.id) === this.team.home.id ? "home" : "away";
      let dr = m.drives[m.drives.length - 1];
      if (!dr || dr.real !== d.id) { this.close(""); dr = { id: d.id, real: d.id, side, start: d.start, end: null, plays: [], yards: 0, result: "" }; m.drives.push(dr); }
      m.q = p.period?.number || m.q;
      for (const s of ["home", "away"]) { const v = p[`${s}Score`] ?? m.score[s]; if (v !== m.score[s]) this.points(s, v - m.score[s]); }
      const [a, b] = String(p.clock?.displayValue || "0:00").split(":").map(Number);
      m.clk = a * 60 + (b || 0);
      const e = p.end || {}, es = e.team ? (String(e.team.id) === this.team.home.id ? "home" : "away") : side;
      m.pos = es; m.yl = e.yardLine ?? m.yl; m.down = e.down >= 1 ? e.down : 1; m.dist = e.distance > 0 ? e.distance : 10;
      m.kick = null;
      const sc = (this.base.scoringPlays || []).find((q) => q.id === p.id);
      if (p.scoringPlay || sc) { const by = sc?.team ? (String(sc.team.id) === this.team.home.id ? "home" : "away") : es; m.kick = by; m.yl = this.fromOwn(by, 35); }
      if (sc) m.scoring.push(sc);
      dr.plays.push(p);
      dr.yards = dr.plays.length === d.plays.length ? d.yards || 0 : dr.yards + (p.end?.team?.id === p.start?.team?.id ? Math.round(this.dir(side) * ((p.end?.yardLine ?? 0) - (p.start?.yardLine ?? 0))) : 0);
      dr.end = { ...this.at(), yardLine: p.end?.yardLine ?? m.yl, text: this.spot(p.end?.yardLine ?? m.yl, "abbr") };
      if (dr.plays.length === d.plays.length) { dr.result = d.result || d.displayResult || "END"; dr.end = d.end || dr.end; dr.desc = d.description; }
      const wp = (this.base.winprobability || []).find((w) => w.playId === p.id);
      m.wp.push(wp || { homeWinPercentage: this.winPct(), tiePercentage: 0, playId: p.id });
      m.n++;
      if (/end of half/i.test(p.type?.text || "") && m.q === 2) m.st = "half";
      if (/end of game/i.test(p.type?.text || "") || m.ri >= this.real.length) { m.st = "post"; m.clk = 0; }
      return p;
    }
    // correção manual do placar e da situação
    adjust(v) {
      const m = this.m;
      if (m.st === "post" || m.st === "half") m.st = "in";
      this.start();
      m.q = v.q; m.clk = v.clk;
      for (const s of ["home", "away"]) if (v[s] !== m.score[s]) this.points(s, v[s] - m.score[s]);
      if (v.pos !== m.pos || v.yl !== m.yl || v.down !== m.down || v.dist !== m.dist) { // mexeu na bola: não espera mais o kickoff
        const side = v.pos !== m.pos;
        if (side || m.kick) this.close("");
        Object.assign(m, { pos: v.pos, yl: v.yl, down: v.down, kick: null });
        m.dist = Math.min(v.dist, this.toGoal());
      }
    }

    // ---------------------------------------------------------------- respostas no formato da ESPN
    status() {
      const m = this.m, q = qName(m.q), c = mmss(m.clk);
      const t = m.st === "pre" ? { id: "1", name: "STATUS_SCHEDULED", state: "pre", completed: false, description: "Scheduled", detail: "Scheduled", shortDetail: "Scheduled" }
        : m.st === "post" ? { id: "3", name: "STATUS_FINAL", state: "post", completed: true, description: "Final", detail: m.q > 4 ? "Final/OT" : "Final", shortDetail: m.q > 4 ? "Final/OT" : "Final" }
        : m.st === "half" ? { id: "23", name: "STATUS_HALFTIME", state: "in", completed: false, description: "Halftime", detail: "Halftime", shortDetail: "Halftime" }
        : { id: "2", name: "STATUS_IN_PROGRESS", state: "in", completed: false, description: "In Progress", detail: `${c} - ${q}${m.q > 4 ? "" : " Quarter"}`, shortDetail: `${c} - ${q}` };
      return { clock: m.clk, displayClock: c, period: m.st === "pre" ? 0 : m.q, type: t };
    }
    situation() {
      const m = this.m, ds = m.drives, lp = ds[ds.length - 1]?.plays.slice(-1)[0];
      const dd = m.kick ? "" : this.ddText();
      return { ...(m.kick ? {} : { possession: this.team[m.pos].id }), down: m.kick ? 0 : m.down, distance: m.dist, yardLine: m.yl, downDistanceText: dd, shortDownDistanceText: dd.split(" at ")[0], possessionText: this.spot(m.yl, "abbr"), isRedZone: !m.kick && this.toGoal() <= 20,
        homeTimeouts: m.to.home, awayTimeouts: m.to.away, ...(lp ? { lastPlay: { id: lp.id, type: lp.type, text: lp.text, scoreValue: lp.scoreValue || 0 } } : {}) };
    }
    side(c) {
      const m = this.m, s = c.homeAway, o = { ...c, winner: m.st === "post" && m.score[s] > m.score[other(s)], score: String(m.score[s]) };
      if (m.st === "pre") { delete o.linescores; o.score = "0"; } else o.linescores = Array.from({ length: m.q }, (_, i) => ({ value: m.line[s][i] || 0, displayValue: String(m.line[s][i] || 0), period: i + 1 }));
      return o;
    }
    scoreboard() {
      const e = this.event, c = e.competitions[0], st = this.status(), date = this.m.at || e.date;
      const comp = { ...c, date, startDate: date, status: st, competitors: c.competitors.map((x) => this.side(x)) };
      delete comp.situation;
      if (this.m.st === "in") comp.situation = this.situation();
      return { ...e, date, status: st, competitions: [comp] };
    }
    summary() {
      const m = this.m, b = this.base, h = b.header, c = h.competitions[0];
      const wasPre = c.status?.type?.state === "pre";
      const st = m.st === "pre" && wasPre ? c.status : this.status();
      const out = { ...b, header: { ...h, competitions: [{ ...c, date: m.at || c.date, status: st, competitors: c.competitors.map((x) => this.side(x)) }] }, scoringPlays: m.scoring, winprobability: m.wp };
      delete out.drives; delete out.situation;
      if (m.st === "pre") { if (!wasPre) out.boxscore = { teams: [], players: [] }; return out; }
      const ds = m.drives.filter((d) => d.plays.length).map((d) => ({
        id: d.id, team: { id: this.team[d.side].id, abbreviation: this.team[d.side].abbr, displayName: this.team[d.side].displayName, logos: [{ href: this.team[d.side].logo }] },
        start: d.start, end: d.end, plays: d.plays, yards: d.yards, result: d.result === "END" ? "" : d.result, isScore: ["TD", "FG"].includes(d.result),
        description: d.desc || `${d.plays.length} plays, ${d.yards} yards${d.secs ? `, ${mmss(d.secs)}` : ""}`,
      }));
      const live = m.st !== "post" && ds.length && !m.drives[m.drives.length - 1].result;
      out.drives = live ? { previous: ds.slice(0, -1), current: ds[ds.length - 1] } : { previous: ds };
      if (m.st === "in") out.situation = this.situation();
      out.boxscore = this.box();
      return out;
    }
    participants(pid) {
      const x = this.m.parts[pid];
      if (!x) return null;
      return { id: pid, participants: x.list.map((p, i) => ({ order: i + 1, type: p.type === "target" ? "receiver" : p.type, athlete: { $ref: `https://sports.core.api.espn.com/sim/athletes/${p.id}` }, ...(p.type === "passer" && x.air != null ? { playStatistics: { $ref: `https://sports.core.api.espn.com/sim/air/${pid}` } } : {}) })) };
    }
    air(pid) { return { splits: { categories: [{ stats: [{ name: "passingYardsAtCatch", value: this.m.parts[pid]?.air }] }] } }; }

    // box score somado das jogadas lançadas aqui
    box() {
      const m = this.m, P = {}, tm = { home: {}, away: {} };
      if (m.real && m.st === "post" && !Object.keys(m.parts).length) return this.base.boxscore;
      const st = (p) => (P[p.id] = P[p.id] || { p, v: {} }).v;
      const add = (p, k, n = 1) => { const v = st(p); v[k] = (v[k] || 0) + n; };
      const max = (p, k, n) => { const v = st(p); v[k] = Math.max(v[k] || 0, n); };
      const T2 = (s, k, n = 1) => { tm[s][k] = (tm[s][k] || 0) + n; };
      for (const d of m.drives) for (const pl of d.plays) {
        const x = m.parts[pl.id];
        if (!x) continue;
        const by = (r) => x.list.find((q) => q.type === r), k = x.kind, y = x.yards, TD = /Touchdown/.test(k);
        const q = by("passer"), r = by("receiver"), ru = by("rusher"), kk = by("kicker"), pu = by("punter"), re = by("returner"), pat = by("patScorer"), tk = by("tackler"), sk = by("sackedBy");
        const s = q?.side || ru?.side;
        if (s) {
          T2(s, "plays");
          if (pl.start.down === 3) { T2(s, "third"); if (pl.end.down === 1 && pl.end.team.id === pl.start.team.id || (TD && !/Interception/.test(k))) T2(s, "third1"); }
          if (k !== "Penalty" && (y >= pl.start.distance && (r || ru) && !/Interception|Fumble/.test(k))) T2(s, "first");
        }
        if (q && !sk) {
          add(q, "att");
          T2(s, "att");
          if (r) { add(q, "cmp"); add(q, "pyd", y); add(r, "rec"); add(r, "recyd", y); add(r, "tgt"); max(r, "reclong", y); T2(s, "cmp"); T2(s, "pass", y); if (TD) { add(q, "ptd"); add(r, "rectd"); } }
          else { const t = by("target"); if (t) add(t, "tgt"); }
          if (/Interception/.test(k)) { add(q, "int"); T2(s, "int"); T2(s, "to"); if (re) { add(re, "dint"); add(re, "dintyd", y); if (TD) add(re, "dinttd"); } }
        }
        if (sk) { add(q, "sk"); add(q, "skyd", Math.abs(y)); add(sk, "sck"); add(sk, "tkl"); T2(s, "sk"); T2(s, "skyd", Math.abs(y)); T2(s, "pass", y); }
        if (ru) { add(ru, "car"); add(ru, "ryd", y); max(ru, "rlong", y); T2(s, "rush", y); T2(s, "car"); if (TD) add(ru, "rtd"); if (/Fumble/.test(k)) { add(ru, "fum"); add(ru, "lost"); T2(s, "to"); T2(s, "lost"); const c = by("recoverer"); if (c) add(c, "frec"); } }
        const fb = by("forcedBy"); if (fb) add(fb, "tkl");
        if (tk) add(tk, "tkl");
        const pd = by("passDefender"); if (pd) add(pd, "pd");
        if (/Field Goal/.test(k) && kk) { add(kk, "fga"); if (/Good/.test(k)) { add(kk, "fgm"); max(kk, "fglong", y); } }
        if (pat) { add(pat, "xpa"); if (/extra point is GOOD/.test(pl.text)) add(pat, "xpm"); }
        if (/Kickoff/.test(k) && re) { add(re, "kr"); add(re, "kryd", y); max(re, "krlong", y); if (TD) add(re, "krtd"); }
        if (pu) { add(pu, "punts"); add(pu, "puntyd", y); max(pu, "puntlong", y); if (/Touchback/.test(pl.text)) add(pu, "puntb"); }
        if (/^Punt/.test(k) && re && !/fair catch/.test(pl.text)) { const n = +(pl.text.match(/for (\d+) yards?(?: \(|, TOUCHDOWN)/) || [])[1] || 0; add(re, "pr"); add(re, "pryd", n); max(re, "prlong", n); if (TD) add(re, "prtd"); }
        const pn = by("penalized"); if (pn) { T2(pn.side, "pen"); T2(pn.side, "penyd", Math.abs(y)); }
      }
      const avg = (a, b) => (b ? (a / b).toFixed(1) : "0.0"), n = (v, k) => v[k] || 0;
      const rate = (v) => { const c = (x) => clamp(x, 0, 2.375), a = v.att; return a ? (((c((n(v, "cmp") / a - 0.3) * 5) + c((n(v, "pyd") / a - 3) * 0.25) + c((n(v, "ptd") / a) * 20) + c(2.375 - (n(v, "int") / a) * 25)) / 6) * 100).toFixed(1) : "0.0"; };
      const CATS = [
        ["passing", "att", ["C/ATT", "YDS", "AVG", "TD", "INT", "SACKS", "RTG"], ["completions/passingAttempts", "passingYards", "yardsPerPassAttempt", "passingTouchdowns", "interceptions", "sacks-sackYardsLost", "QBRating"], (v) => [`${n(v, "cmp")}/${n(v, "att")}`, n(v, "pyd"), avg(n(v, "pyd"), v.att), n(v, "ptd"), n(v, "int"), `${n(v, "sk")}-${n(v, "skyd")}`, rate(v)]],
        ["rushing", "car", ["CAR", "YDS", "AVG", "TD", "LONG"], ["rushingAttempts", "rushingYards", "yardsPerRushAttempt", "rushingTouchdowns", "longRushing"], (v) => [v.car, n(v, "ryd"), avg(n(v, "ryd"), v.car), n(v, "rtd"), n(v, "rlong")]],
        ["receiving", "tgt", ["REC", "YDS", "AVG", "TD", "LONG", "TGTS"], ["receptions", "receivingYards", "yardsPerReception", "receivingTouchdowns", "longReception", "receivingTargets"], (v) => [n(v, "rec"), n(v, "recyd"), avg(n(v, "recyd"), v.rec), n(v, "rectd"), n(v, "reclong"), v.tgt]],
        ["fumbles", (v) => v.fum || v.frec, ["FUM", "LOST", "REC"], ["fumbles", "fumblesLost", "fumblesRecovered"], (v) => [n(v, "fum"), n(v, "lost"), n(v, "frec")]],
        ["defensive", (v) => v.tkl || v.pd, ["TOT", "SOLO", "SACKS", "PD"], ["totalTackles", "soloTackles", "sacks", "passesDefended"], (v) => [n(v, "tkl"), n(v, "tkl"), n(v, "sck"), n(v, "pd")]],
        ["interceptions", "dint", ["INT", "YDS", "TD"], ["interceptions", "interceptionYards", "interceptionTouchdowns"], (v) => [v.dint, n(v, "dintyd"), n(v, "dinttd")]],
        ["kickReturns", "kr", ["NO", "YDS", "AVG", "LONG", "TD"], ["kickReturns", "kickReturnYards", "yardsPerKickReturn", "longKickReturn", "kickReturnTouchdowns"], (v) => [v.kr, n(v, "kryd"), avg(n(v, "kryd"), v.kr), n(v, "krlong"), n(v, "krtd")]],
        ["puntReturns", "pr", ["NO", "YDS", "AVG", "LONG", "TD"], ["puntReturns", "puntReturnYards", "yardsPerPuntReturn", "longPuntReturn", "puntReturnTouchdowns"], (v) => [v.pr, n(v, "pryd"), avg(n(v, "pryd"), v.pr), n(v, "prlong"), n(v, "prtd")]],
        ["kicking", (v) => v.fga || v.xpa, ["FG", "LONG", "XP", "PTS"], ["fieldGoalsMade/fieldGoalAttempts", "longFieldGoalMade", "extraPointsMade/extraPointAttempts", "totalKickingPoints"], (v) => [`${n(v, "fgm")}/${n(v, "fga")}`, n(v, "fglong"), `${n(v, "xpm")}/${n(v, "xpa")}`, n(v, "fgm") * 3 + n(v, "xpm")]],
        ["punting", "punts", ["NO", "YDS", "AVG", "TB", "LONG"], ["punts", "puntYards", "grossAvgPuntYards", "touchbacks", "longPunt"], (v) => [v.punts, n(v, "puntyd"), avg(n(v, "puntyd"), v.punts), n(v, "puntb"), n(v, "puntlong")]],
      ];
      const teamObj = (s) => { const t = this.team[s]; return { id: t.id, abbreviation: t.abbr, displayName: t.displayName, shortDisplayName: t.shortDisplayName || t.name, logo: t.logo, color: t.color }; };
      const isIn = (f, v) => (typeof f === "string" ? v[f] : f(v));
      const players = ["away", "home"].map((s) => ({ team: teamObj(s), statistics: CATS.map(([name, f, labels, keys, row]) => ({
        name, labels, keys, athletes: Object.values(P).filter((x) => x.p.side === s && isIn(f, x.v)).map((x) => ({ athlete: { id: x.p.id, displayName: x.p.name, shortName: x.p.short.replace(".", ". "), jersey: x.p.jersey }, stats: row(x.v).map(String) }))
          .sort((a, b) => parseFloat(b.stats[1]) - parseFloat(a.stats[1])) })) }));
      // jogo real sendo repetido: a ESPN só dá os números finais, então mostra os nomes sem adiantar as estatísticas
      if (m.real) for (const t of players) for (const c of this.base.boxscore?.players?.find((x) => String(x.team.id) === t.team.id)?.statistics || []) {
        const mine = t.statistics.find((x) => x.name === c.name);
        if (mine) (c.athletes || []).forEach((a) => { if (!mine.athletes.some((z) => z.athlete.id === String(a.athlete.id))) mine.athletes.push({ athlete: a.athlete, stats: mine.labels.map(() => "–") }); });
      }
      const rows = (s) => { const v = tm[s]; return [
        ["firstDowns", "1st Downs", n(v, "first")], ["thirdDownEff", "3rd down efficiency", `${n(v, "third1")}-${n(v, "third")}`], ["totalOffensivePlays", "Total Plays", n(v, "plays")],
        ["totalYards", "Total Yards", n(v, "pass") + n(v, "rush")], ["netPassingYards", "Passing", n(v, "pass")], ["completionAttempts", "Comp/Att", `${n(v, "cmp")}/${n(v, "att")}`], ["rushingYards", "Rushing", n(v, "rush")], ["rushingAttempts", "Rushing Attempts", n(v, "car")],
        ["sacksYardsLost", "Sacks-Yards Lost", `${n(v, "sk")}-${n(v, "skyd")}`], ["totalPenaltiesYards", "Penalties", `${n(v, "pen")}-${n(v, "penyd")}`], ["turnovers", "Turnovers", n(v, "to")],
      ].map(([name, label, x]) => ({ name, label, displayValue: String(x) })); };
      return { teams: ["away", "home"].map((s) => ({ team: teamObj(s), homeAway: s, statistics: m.real ? [] : rows(s) })), players };
    }
  }

  // jogador do elenco da ESPN no formato usado aqui; "short" imita o texto da NFL (P.Mahomes)
  function readRoster(j, stats) {
    return (j.athletes || []).filter((g) => !/injured|suspended/i.test(g.position || "")).flatMap((g) => (g.items || []).map((a) => {
      const w = String(a.displayName || "").replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/, "").split(" ");
      return { id: String(a.id), name: a.displayName, short: `${w[0][0]}.${w.slice(1).join(" ") || w[0]}`, jersey: a.jersey, pos: a.position?.abbreviation || "", squad: /practice/i.test(g.position || ""), st: stats?.[a.id] };
    }));
  }
  root.SimGame = SimGame;
  root.SIM_FOULS = FOULS;
  root.simReadRoster = readRoster;
  root.simClock = mmss;
  if (typeof module !== "undefined") module.exports = { SimGame, readRoster, FOULS };
})(typeof window === "undefined" ? globalThis : window);
