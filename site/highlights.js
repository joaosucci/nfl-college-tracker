/* Melhores momentos: as jogadas que mais mudaram a chance de vitória, em sequência no campo animado (playfield.js).
   Só aparece em jogo encerrado. A chance de vitória é a da ESPN; sem ela, valem as pontuações. */

const HL_COUNT = 5, HL_MIN = 0.05; // abaixo de 5 pontos percentuais a mudança é ruído: completa com as pontuações
const HL_DULL = /\b(kneels?|spiked)\b|kneel down/i;
// kickoff comum não é lance; só conta se teve onside, bola perdida, touchdown ou retorno longo
const hlPlainKick = (p) => /kickoff/i.test(p.type?.text || "") && !p.scoringPlay && !/onside|fumble|muff|blocked/i.test(p.text || "")
  && !(+(p.text?.match(/return (\d+) yards/) || p.text?.match(/\. .*? for (\d+) yards/) || [])[1] >= 40);

// devolve [{ i, before, after }] em ordem de jogo; i é a posição em plays (as jogadas que o campo sabe animar)
function pickHighlights(d, plays, lg) {
  const wp = new Map((d.winprobability || []).map((w) => [w.playId, w.homeWinPercentage]));
  const pos = new Map(plays.map((p, i) => [p.id, i]));
  const list = [];
  // na prorrogação do college a chance da ESPN pula de 0% para 47% entre uma jogada e outra: lá valem os lances que decidem
  const noWp = (p) => lg === "cfb" && (p.period?.number || 1) > 4;
  let cur = null, last = null, lead = 0, margin = 0;
  for (const p of pfPlays(d)) {
    const ot = noWp(p), before = ot ? null : cur;
    cur = ot ? null : wp.get(p.id) ?? cur;
    const i = pos.get(p.id);
    // timeout, fim de quarto e kickoff comum: a ESPN às vezes só atualiza a chance neles, então conta para a jogada anterior
    if (i == null || hlPlainKick(p)) { if (last && !ot) last.after = cur; continue; }
    const diff = (p.homeScore || 0) - (p.awayScore || 0), now = Math.sign(diff);
    last = { i, before: before ?? cur, after: cur, turn: now !== lead, td: /touchdown/i.test(p.type?.text || ""), score: !!p.scoringPlay, pts: diff - margin,
      decides: ot && (p.scoringPlay || /field goal|interception|fumble recovery \(opp/i.test(p.type?.text || "") || i === plays.length - 1) };
    lead = now; margin = diff;
    const t = pfText(p);
    if (!/no play/i.test(t.full) && p.type?.text !== "Penalty" && !HL_DULL.test(t.full)) list.push(last);
  }
  // touchdown que piora a chance de quem marcou é erro da fonte: fica sem a porcentagem
  list.forEach((x) => { if (x.td && x.pts && (x.after - x.before) * x.pts < 0) x.before = x.after = null; });
  const swing = (x) => (x.decides ? 0.3 : x.after == null || x.before == null ? 0 : Math.abs(x.after - x.before));
  const big = list.filter((x) => swing(x) >= HL_MIN);
  const rank = (x) => (x.turn ? 4 : 0) + (x.td ? 2 : 0) + (x.score ? 1 : 0);
  const fill = list.filter((x) => swing(x) < HL_MIN && rank(x)).sort((a, b) => rank(b) - rank(a) || swing(b) - swing(a) || b.i - a.i);
  return [...big.sort((a, b) => swing(b) - swing(a) || b.i - a.i), ...fill].slice(0, HL_COUNT).sort((a, b) => a.i - b.i);
}

class PlayReel extends PlayField {
  constructor(host, lg) {
    super(host, lg);
    this.at = -1; this.reel = [];
    const card = this.$(".pf"), stage = this.$(".pf-stage");
    card.classList.add("reel", "idle");
    stage.insertAdjacentHTML("beforebegin", '<div class="hl-segs"></div>');
    stage.insertAdjacentHTML("beforeend", '<button class="hl-play" aria-label="Ver os melhores momentos"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6L19 12z"/></svg></button>');
    stage.after(this.$(".pf-top"));
    this.$(".pf-cap").insertAdjacentHTML("beforeend", '<div class="hl-res"></div>');
    this.$('[data-a="live"]').remove();
    this.$(".hl-play").addEventListener("click", () => this.go(0));
    this.$(".hl-segs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) this.go(+b.dataset.i); });
  }
  load(d, plays, reel) {
    const id = String(d.header?.id);
    if (this.gameId === id && this.at >= 0) return; // já está passando: a atualização da página não recomeça
    this.gameId = id; this.plays = plays; this.reel = reel; this.ctx = pfContext(d, this.lg);
    this.$(".hl-segs").innerHTML = reel.map(({ i }, n) => {
      const p = plays[i], q = p.period?.number || 1;
      const when = q > 4 && this.lg === "cfb" ? qLabel(q) : `${qLabel(q)} ${p.clock?.displayValue || ""}`; // a prorrogação do college não tem relógio
      return `<button type="button" data-i="${n}" aria-label="Momento ${n + 1}: ${esc(when)}"><span>${esc(when)}</span><i><b></b></i></button>`;
    }).join("");
    this.bars = [...this.$(".hl-segs").querySelectorAll("b")];
    this.layout();
    this.draw();
  }
  go(n) {
    if (!this.reel[n]) return;
    this.at = n; this.playing = true;
    this.$(".pf").classList.remove("idle");
    this.$(".hl-segs").querySelectorAll("button").forEach((b, k) => b.setAttribute("aria-current", k === n));
    this.wait = true; // até a jogada nova ficar pronta, a tela fica na anterior
    this.show(this.reel[n].i);
    const next = this.reel[n + 1];
    if (next) pfParticipants(this.ctx, this.plays[next.i]);
  }
  build() { this.wait = false; super.build(); }
  step(n) { this.go(this.at + n); }
  toggle() { if (this.frozen) this.go(0); else super.toggle(); }
  paintNav() {
    this.$('[data-a="prev"]').disabled = this.at <= 0;
    this.$('[data-a="next"]').disabled = this.at >= this.reel.length - 1;
  }
  hold() { return 3.4 + (this.script?.tdSide ? 1.2 : 0); }
  advance(dt) {
    if (this.wait) return;
    this.clock += dt;
    const end = this.script.end + this.hold(), last = this.at >= this.reel.length - 1;
    if (this.clock < end - (last ? 0.5 : 0)) return;
    if (this.reduced) { this.once = false; this.clock = this.script.end + 1; return; }
    if (last) { this.clock = end - 0.5; this.frozen = true; this.paintBtn(); } else this.go(this.at + 1);
  }
  draw() {
    if (this.wait) return;
    if (!this.script) {
      if (this.el) this.el.world.setAttribute("transform", `translate(${this.W / 2 - this.full.x * this.full.s} ${this.H / 2 - this.full.y * this.full.s}) scale(${this.full.s})`);
      return;
    }
    super.draw();
    const k = this.frozen ? 1 : Math.max(0, Math.min(1, (this.clock + PF_INTRO) / (this.script.end + this.hold() + PF_INTRO)));
    this.bars.forEach((b, n) => { b.style.transform = `scaleX(${n < this.at ? 1 : n > this.at ? 0 : k.toFixed(3)})`; });
  }
  caption(t, m, noDown) {
    const was = this.capKey;
    super.caption(t, 0, noDown);
    if (was === this.capKey) return;
    const p = this.cur, x = this.reel[this.at], { home, away } = this.ctx;
    let res = "";
    if (t >= this.script.end) {
      res = `<b>${esc(away.abbr)} ${esc(p.awayScore)} – ${esc(p.homeScore)} ${esc(home.abbr)}</b>`;
      const up = x.after >= x.before, pc = (v) => Math.round((up ? v : 1 - v) * 100);
      if (x.before != null && pc(x.after) > pc(x.before)) res += `<span>Chance de vitória: ${esc((up ? home : away).abbr)} ${pc(x.before)}% → <b>${pc(x.after)}%</b></span>`;
    }
    this.$(".hl-res").innerHTML = res;
  }
}

function mountHighlights(d, lg) {
  const host = document.getElementById("hl-host");
  if (!host) return;
  const plays = pfPlays(d).filter(pfAnimatable), reel = pickHighlights(d, plays, lg);
  if (!(pfCurrent instanceof PlayReel) || pfCurrent.dead || pfCurrent.host !== host) {
    pfCurrent?.destroy();
    host.dataset.loaded = "1"; // a atualização automática da página não mexe aqui dentro
    pfCurrent = new PlayReel(host, lg);
  }
  pfCurrent.load(d, plays, reel);
}
