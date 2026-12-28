// Chave dos playoffs, com arrastar, zoom e tela cheia. Dois desenhos:
//   largo: uma metade de cada lado e a final no meio (computador e celular deitado)
//   empilhado: uma metade em cima da outra e a final à direita (celular em pé)
// Usada nos playoffs da temporada atual e nas temporadas passadas (NFL e college).
//
// Nó da árvore: { match, kids: [de cima, de baixo] }  ou  { bye: lado }
//   match: { a, b, href, cap, live }   lado: { team, seed, score, res: "win"|"lose" } ou { fallback }
//          pick: valor do toque, quando dá para escolher o vencedor; mark: "hit"|"miss", palpite certo ou errado
//   kid nulo = de onde vem o time ainda não está decidido (guarda o lugar, sem linha)
//   kid.loose = o jogo aparece no lugar, mas sem linha (na NFL o cruzamento é refeito a cada rodada)
"use strict";

const BRK = { w: 138, row: 38, cap: 22, head: 44 };
const brViews = {}; // zoom e posição de cada chave, para não perder quando a página atualiza

function brSide(s) {
  if (!s?.team) return `<div class="bk-row tbd"><span class="bk-tbd">${esc(s?.fallback || "A definir")}</span></div>`;
  return `<div class="bk-row ${s.res || ""} ${s.mark || ""}"${s.pick ? ` data-pick="${esc(s.pick)}" role="button" aria-pressed="${s.res === "win"}"` : ""} title="${esc(s.team.name || s.team.abbr || "")}"><span class="bk-seed">${esc(s.seed || "")}</span>${img(s.team.logo, "", "bk-logo")}<span class="bk-abbr">${esc(s.team.abbr || s.team.short || "")}</span><span class="bk-score">${esc(s.score ?? "")}${s.pens != null ? `<small>(${esc(s.pens)})</small>` : ""}</span></div>`;
}
function brBox(node, x, y, extra = "") {
  if (node.bye) {
    return `<div class="bk-box bye" style="left:${x}px;top:${y - (BRK.row + BRK.cap) / 2}px"><div class="bk-cap">Folga</div>${brSide(node.bye)}</div>`;
  }
  const m = node.match;
  const top = y - BRK.cap - BRK.row; // a divisa entre os dois times fica na altura da linha
  const inner = `<div class="bk-cap${m.live ? " live" : ""}" title="${esc(m.cap || "")}">${esc(m.cap || "")}</div>${brSide(m.a)}${brSide(m.b)}`;
  const tag = m.href ? "a" : "div";
  return `<${tag} class="bk-box${extra}"${m.href ? ` href="${m.href}" draggable="false"` : ""} style="left:${x}px;top:${top}px">${inner}</${tag}>`;
}
const brSpecs = {}; // a chave de cada página, para redesenhar quando o celular vira
const brPhone = () => Math.min(window.innerWidth, window.innerHeight) < 600;
const brPortrait = () => window.innerHeight > window.innerWidth;

// spec: { key, left, right, final, heads, leftTitle, rightTitle, finalTitle }; heads vai da 1ª rodada até a semifinal
function brDraw(spec, stack) {
  const narrow = brPhone();
  const gap = narrow ? 18 : 34;
  const pitch = 124;
  const cols = spec.heads.length;
  const colX = (i) => 12 + i * (BRK.w + gap);
  const total = stack ? cols + 1 : cols * 2 + 1;
  const width = colX(total - 1) + BRK.w + 12;
  const leaves = cols > 1 ? 2 ** (cols - 1) : 1;
  const split = stack && cols ? 26 : 0; // respiro entre as duas metades
  const half = Math.max(leaves * pitch, stack && cols ? 150 : 330);
  const bodyH = stack && cols ? half * 2 + split : half;
  const height = BRK.head + bodyH + 12;
  const mid = BRK.head + bodyH / 2;
  let boxes = "";
  let lines = "";

  const drawSide = (root, mirror, second, top) => {
    if (!root) return;
    // cada nó ocupa uma faixa vertical; os filhos dividem a faixa ao meio
    const place = (n, level, y0, y1) => {
      const y = (y0 + y1) / 2;
      const ci = mirror ? total - 1 - level : level;
      const x = colX(ci);
      boxes += brBox(n, x, y);
      (n.kids || []).forEach((k, i) => {
        if (!k || level === 0) return;
        const ky = place(k, level - 1, i ? y : y0, i ? y1 : y);
        if (k.loose) return;
        const from = mirror ? x + BRK.w + gap : x - gap;
        const to = mirror ? x + BRK.w : x;
        const turn = (from + to) / 2;
        const ty = y + (i ? 1 : -1) * (BRK.row / 2); // chega na linha do próprio time
        lines += `<path d="M${from} ${ky}H${turn}V${ty}H${to}"${n.match?.[i ? "b" : "a"]?.team ? ' class="on"' : ""}/>`;
      });
      return y;
    };
    const y = place(root, cols - 1, top, top + half);
    const x = colX(mirror ? cols + 1 : cols - 1);
    const from = mirror ? x : x + BRK.w;
    const to = mirror ? x - gap : x + BRK.w + gap;
    const ty = (stack ? mid : y) + (second ? 1 : -1) * (BRK.row / 2);
    lines += `<path d="M${from} ${y}H${(from + to) / 2}V${ty}H${to}"${spec.final.match[second ? "b" : "a"]?.team ? ' class="on"' : ""}/>`;
  };
  drawSide(spec.left, false, false, BRK.head);
  drawSide(spec.right, !stack, true, stack ? BRK.head + half + split : BRK.head);
  boxes += brBox(spec.final, colX(cols), mid, " final");

  const champ = [spec.final.match.a, spec.final.match.b].find((s) => s?.res === "win");
  if (champ) boxes += `<div class="bk-champ" style="left:${colX(cols) - gap / 2}px;width:${BRK.w + gap}px;top:${mid - BRK.cap - BRK.row - 112}px">${img(champ.team.logo, "", "", 220)}<b>Campeão</b></div>`;

  const head = (i, t, sub) => `<div class="bk-head" style="left:${colX(i) - gap / 2}px;width:${BRK.w + gap}px">${sub ? `<small>${esc(sub)}</small>` : ""}${esc(t)}</div>`;
  const heads = spec.heads.map((t, i) => (stack ? head(i, t) : head(i, t, spec.leftTitle) + head(total - 1 - i, t, spec.rightTitle))).join("") + head(cols, spec.finalTitle)
    + (stack ? [spec.leftTitle, spec.rightTitle].map((t, i) => (t ? `<div class="bk-conf" style="left:${colX(cols - 1)}px;width:${BRK.w}px;top:${BRK.head + (i ? half + split : 0) + 24}px">${esc(t)}</div>` : "")).join("") : "");

  return { width, height, html: `<svg width="${width}" height="${height}" aria-hidden="true">${lines}</svg>${heads}${boxes}` };
}
function bracketHTML(spec) {
  brSpecs[spec.key] = spec;
  return `<div class="bk${spec.plain ? " plain" : ""}" data-bk="${esc(spec.key)}">
    <div class="bk-view"><div class="bk-canvas"></div></div>
    <div class="bk-tools">
      <button type="button" data-z="out" aria-label="Diminuir zoom" title="Diminuir zoom">−</button>
      <button type="button" data-z="in" aria-label="Aumentar zoom" title="Aumentar zoom">+</button>
      <button type="button" data-z="fit" title="Ver a chave inteira">Inteira</button>
      <button type="button" data-z="full" class="bk-full-btn">Tela cheia</button>
    </div></div>`;
}

// celular em pé com uma seta virando para o celular deitado
const BR_TURN = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="2.5" width="8.5" height="14" rx="1.8"/><path d="M14.5 13H19.200A1.8 1.8 0 0 1 21 14.8V19.700A1.8 1.8 0 0 1 19.200 21.5H8.8A1.8 1.8 0 0 1 7 19.700"/><path d="M15 4.5A5 5 0 0 1 19.5 9.5M17.300 7.8L19.5 10L21.700 7.8"/></svg>';

// Liga o arrastar e o zoom nas chaves que estão na página
function bindBrackets(root = document) {
  root.querySelectorAll(".bk").forEach((el) => {
    const view = el.querySelector(".bk-view");
    const canvas = el.querySelector(".bk-canvas");
    const spec = brSpecs[el.dataset.bk];
    // full: tela cheia; auto: abriu (ou passou a depender) de virar o aparelho, então fecha ao desvirar
    const v = (brViews[el.dataset.bk] ||= { s: 0, x: 0, y: 0, full: false, auto: false, stack: null });
    let W = 1, H = 1, rot = false, drawn = null;
    let fit = 1;
    const MAX = 2.5;

    const apply = () => {
      const vw = view.clientWidth, vh = view.clientHeight;
      v.s = Math.min(MAX, Math.max(fit, v.s));
      const cw = W * v.s, ch = H * v.s;
      v.x = cw <= vw ? (vw - cw) / 2 : Math.min(0, Math.max(vw - cw, v.x));
      v.y = ch <= vh ? (vh - ch) / 2 : Math.min(0, Math.max(vh - ch, v.y));
      canvas.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.s})`;
      const zoomed = v.s > fit * 1.01;
      // chave inteira na tela: o dedo rola a página normalmente; com zoom: o dedo arrasta a chave
      view.classList.toggle("zoomed", zoomed || v.full);
      el.querySelector('[data-z="out"]').disabled = !zoomed;
      el.querySelector('[data-z="in"]').disabled = v.s >= MAX;
    };
    // escolhe o desenho e a posição da tela; só refaz o que mudou
    const draw = () => {
      rot = v.full && brPhone() && brPortrait(); // aparelho em pé: a chave é que deita
      const stack = brPhone() && brPortrait() && !v.full;
      el.classList.toggle("full", v.full);
      el.classList.toggle("rot", rot);
      const fullBtn = el.querySelector(".bk-full-btn");
      const label = v.full ? "Fechar" : brPhone() ? "Virar de lado" : "Tela cheia";
      if (fullBtn.getAttribute("aria-label") !== label) {
        fullBtn.setAttribute("aria-label", label);
        fullBtn.innerHTML = !v.full && brPhone() ? BR_TURN : label;
      }
      if (drawn === stack) return;
      drawn = stack;
      const d = brDraw(spec, stack);
      W = d.width; H = d.height;
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      canvas.innerHTML = d.html;
      if (v.stack !== stack) { v.stack = stack; v.s = 0; }
    };
    const measure = () => {
      draw();
      const wasFit = !v.s || v.s <= fit * 1.01;
      const vw = view.clientWidth;
      if (!vw) return;
      if (!v.full) view.style.height = `${Math.round(Math.max(H * Math.min(1, vw / W), 300))}px`;
      else view.style.height = "";
      fit = Math.min(1, vw / W, view.clientHeight / H);
      if (wasFit) v.s = fit;
      apply();
    };
    const zoomAt = (s, px, py) => {
      const ns = Math.min(MAX, Math.max(fit, s));
      v.x = px - ((px - v.x) * ns) / v.s;
      v.y = py - ((py - v.y) * ns) / v.s;
      v.s = ns;
      apply();
    };
    const setFull = (on) => {
      v.full = on;
      v.auto = false;
      v.s = 0;
      measure();
    };

    el.querySelector(".bk-tools").addEventListener("click", (e) => {
      const z = e.target.closest("button")?.dataset.z;
      const cx = view.clientWidth / 2, cy = view.clientHeight / 2;
      if (z === "in") zoomAt(v.s * 1.5, cx, cy);
      else if (z === "out") zoomAt(v.s / 1.5, cx, cy);
      else if (z === "fit") { v.s = fit; apply(); }
      else if (z === "full") setFull(!v.full);
    });
    el.addEventListener("keydown", (e) => { if (e.key === "Escape" && v.full) setFull(false); });

    // dedo e mouse: um ponteiro arrasta, dois fazem pinça
    const pts = new Map();
    let moved = false, start = null, pinch = null;
    const local = (e) => {
      const r = view.getBoundingClientRect();
      return rot ? { x: e.clientY - r.top, y: r.right - e.clientX } : { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const grip = () => {
      const [a, b] = [...pts.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    const anchor = () => {
      pinch = pts.size === 2 ? { ...grip(), s: v.s, vx: v.x, vy: v.y } : null;
      start = pts.size === 1 ? { ...[...pts.values()][0], vx: v.x, vy: v.y } : null;
    };
    view.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (!pts.size) moved = false;
      if (pts.size >= 2) return;
      pts.set(e.pointerId, local(e));
      if (pts.size === 2) { moved = true; pts.forEach((_, id) => { try { view.setPointerCapture(id); } catch (err) { /* ponteiro já solto */ } }); }
      anchor();
    });
    view.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, local(e));
      if (pinch) {
        const g = grip();
        const ns = Math.min(MAX, Math.max(fit, (pinch.s * g.d) / pinch.d));
        v.x = g.x - ((pinch.x - pinch.vx) * ns) / pinch.s;
        v.y = g.y - ((pinch.y - pinch.vy) * ns) / pinch.s;
        v.s = ns;
        apply();
      } else if (start) {
        const p = pts.get(e.pointerId);
        const dx = p.x - start.x, dy = p.y - start.y;
        if (!moved && Math.hypot(dx, dy) < 7) return;
        if (!moved) { moved = true; view.setPointerCapture(e.pointerId); view.classList.add("drag"); }
        v.x = start.vx + dx;
        v.y = start.vy + dy;
        apply();
      }
    });
    const up = (e) => {
      if (!pts.delete(e.pointerId)) return;
      if (!pts.size) view.classList.remove("drag");
      anchor();
    };
    ["pointerup", "pointercancel"].forEach((t) => view.addEventListener(t, up));
    // o mouse pode soltar fora da chave antes de o arrasto começar
    view.addEventListener("pointerleave", (e) => { if (!moved) up(e); });
    // depois de arrastar, soltar o dedo em cima de um jogo não abre o jogo
    view.addEventListener("click", (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); } }, true);
    view.addEventListener("dragstart", (e) => e.preventDefault());
    // pinça do trackpad (ou Ctrl + roda); na tela cheia a roda sozinha também dá zoom
    view.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !v.full) return;
      e.preventDefault();
      const p = local(e);
      zoomAt(v.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), p.x, p.y);
    }, { passive: false });
    // Safari: a pinça não pode dar zoom na página inteira
    view.addEventListener("gesturestart", (e) => e.preventDefault());

    // virar o celular com a chave na tela abre em tela cheia; desvirar fecha
    let seen = false, wasPortrait = brPortrait();
    new IntersectionObserver((es) => { seen = es[es.length - 1].intersectionRatio >= 0.4; }, { threshold: [0, 0.4, 1] }).observe(view);
    const onTurn = () => {
      if (!el.isConnected) { window.removeEventListener("resize", onTurn); return; }
      const p = brPortrait();
      if (brPhone() && p !== wasPortrait) {
        if (!p && (seen || v.full)) { v.full = true; v.auto = true; v.s = 0; }
        else if (p && v.auto) { v.full = false; v.auto = false; v.s = 0; }
      }
      wasPortrait = p;
      measure();
    };
    window.addEventListener("resize", onTurn);
    if (v.auto && brPortrait()) { v.full = false; v.auto = false; }
    measure();
    new ResizeObserver(measure).observe(el);
  });
}

// ------------------------------------------------------------------ dados → chave
const brDate = (iso) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "short" }).replace(".", "").replace(" de ", " ");
const brBowl = (note) => {
  const m = /(Rose|Sugar|Orange|Cotton|Fiesta|Peach) Bowl/i.exec(note || "");
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} Bowl` : "";
};
function brCap(g) {
  if (g.state === "in") return `AO VIVO · ${g.status}`;
  if (g.completed) return [brBowl(g.note), brDate(g.date)].filter(Boolean).join(" · ");
  return brBowl(g.note) ? `${brBowl(g.note)} · ${brDate(g.date)}` : fmtDate(g.date);
}
// a, b: { team, seed } ou { fallback }
function brMatch(lg, a, b, games, cap = "") {
  const g = a?.team && b?.team ? findGame(games, a.team.id, b.team.id) : null;
  const side = (s) => {
    const t = s?.team && g ? g.teams.find((x) => x.id === s.team.id) : null;
    return { ...s, score: t && g.state !== "pre" ? t.score : "", res: t && g.completed ? (t.winner ? "win" : "lose") : "" };
  };
  return { a: side(a), b: side(b), href: g ? gameHref(lg, g.id) : "", cap: g ? brCap(g) : cap, live: g?.state === "in" };
}

// Monta a árvore de trás para a frente, seguindo de que jogo veio cada time.
// rounds: listas de jogos da 1ª rodada até a final; seedOf(id) dá o seed.
function brTree(lg, rounds, seedOf) {
  const last = rounds.length - 1;
  const build = (g, r) => {
    const kids = g.teams.map((t) => {
      const team = { ...t, seed: undefined };
      const prev = r > 0 ? rounds[r - 1].find((x) => winnerId(x) === t.id) : null;
      const node = prev ? build(prev, r - 1) : r === 1 && last > 1 ? { bye: { team, seed: seedOf(t.id) } } : null;
      return { side: { team, seed: seedOf(t.id) }, node, min: Math.min(node?.min ?? 99, seedOf(t.id) || 99) };
    }).sort((p, q) => p.min - q.min);
    return { match: brMatch(lg, kids[0].side, kids[1].side, [g]), kids: kids.map((k) => k.node), min: kids[0].min };
  };
  const fin = rounds[last]?.[0];
  return fin ? build(fin, last) : null;
}
