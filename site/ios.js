/* Movimento de aplicativo no celular: a marca que desliza entre as opções, a barra de baixo que encolhe e a janela que fecha
   arrastando e o puxar para atualizar. As cores e formas estão no ios.css. */
"use strict";
(function () {
  const phone = matchMedia("(max-width: 720px)"), still = matchMedia("(prefers-reduced-motion: reduce)");
  document.addEventListener("touchstart", () => {}, { passive: true }); // sem isto o iPhone não mostra o botão apertado (:active)

  // ---- a marca do item escolhido desliza do antigo para o novo, mesmo quando a página é redesenhada no meio
  const GROUPS = ".seg, .gtabs, .lgbar-tabs, .days", ON = ".on, [aria-selected='true'], [aria-current], [aria-pressed='true']";
  const kind = (g) => ["seg", "gtabs", "lgbar-tabs", "days"].find((c) => g.classList.contains(c));
  const current = (g) => [...g.children].find((x) => x.matches(ON));
  document.addEventListener("click", (e) => {
    const g = phone.matches && !still.matches && e.target.closest?.(GROUPS), old = g && current(g);
    if (!old || old.contains(e.target)) return;
    const sel = `.${kind(g)}`, at = [...document.querySelectorAll(sel)].indexOf(g), from = { left: old.offsetLeft, width: old.offsetWidth }, size = g.children.length;
    let tries = 0;
    (function wait() {
      const now = document.querySelectorAll(sel)[at], on = now && now.children.length === size && current(now);
      if (!on || on.offsetLeft === from.left) { if (++tries < 40) requestAnimationFrame(wait); return; }
      on.animate([{ transform: `translateX(${from.left - on.offsetLeft}px)`, width: `${from.width}px` }, { transform: "none", width: `${on.offsetWidth}px` }],
        { duration: 380, easing: "cubic-bezier(.3,1.2,.4,1)", pseudoElement: "::before" });
    })();
  }, true);

  // ---- descendo, a barra encolhe; subindo ou no começo da página, volta
  let last = 0, turn = 0;
  window.addEventListener("scroll", () => {
    const y = Math.max(0, window.scrollY), down = y > last;
    if (down !== turn.down) turn = { down, y: last };
    last = y;
    if (y < 40) document.body.classList.remove("bar-min");
    else if (Math.abs(y - turn.y) > 24) document.body.classList.toggle("bar-min", down);
  }, { passive: true });

  // ---- entrada da página nova; ao voltar não anima, porque o iPhone já faz o gesto dele
  let back = false;
  window.addEventListener("popstate", (e) => { back = !!e.state?.k; });
  window.addEventListener("hashchange", () => {
    document.body.classList.remove("bar-min");
    const app = document.getElementById("app");
    app.classList.remove("page-in");
    if (!back) { void app.offsetWidth; app.classList.add("page-in"); }
    back = false;
  });
  document.getElementById("app").addEventListener("animationend", (e) => { if (e.animationName === "page-in") e.target.classList.remove("page-in"); });

  // ---- janela: arrasta pelo alto para fechar
  let drag = null;
  document.addEventListener("pointerdown", (e) => {
    const head = phone.matches && e.target.closest?.(".sheet .modal-head");
    if (!head || e.target.closest("button")) return;
    drag = { sheet: head.closest(".sheet"), y: e.clientY, t: e.timeStamp, id: e.pointerId };
    head.setPointerCapture(e.pointerId);
  });
  document.addEventListener("pointermove", (e) => {
    if (drag?.id === e.pointerId) drag.sheet.style.transform = `translateY(${Math.max(0, e.clientY - drag.y)}px)`;
  });
  const drop = (e) => {
    if (drag?.id !== e.pointerId) return;
    const { sheet, y, t } = drag, dy = e.clientY - y, fast = dy / Math.max(1, e.timeStamp - t) > .5;
    drag = null;
    if (e.type === "pointerup" && (dy > 110 || (fast && dy > 30))) {
      const from = sheet.style.transform;
      sheet.style.transform = "";
      if (still.matches) { sheet.close(); return; }
      sheet.animate([{ transform: from }, { transform: "translateY(110%)" }], { duration: 200, easing: "ease-in" }).finished.then(() => sheet.close(), () => sheet.close());
    } else {
      const from = sheet.style.transform;
      sheet.style.transform = "";
      if (from) sheet.animate([{ transform: from }, { transform: "none" }], { duration: 300, easing: "cubic-bezier(.3,1.2,.4,1)" });
    }
  };
  document.addEventListener("pointerup", drop);
  document.addEventListener("pointercancel", drop);

  // ---- puxar a página para baixo atualiza. Só no app instalado: no Safari o próprio iPhone já faz isso
  const pull = document.getElementById("pull"), mark = pull.firstElementChild, OPEN = 52, FIRE = 64;
  const installed = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  let tug = null, held = 0;
  const open = (h, ms = 0) => { held = h; pull.style.transition = ms && !still.matches ? `height ${ms}ms ease-out` : "none"; pull.style.height = `${h}px`; };
  // janelas, listas que rolam por dentro e desenhos que se arrastam ficam com o gesto deles
  const busy = (el) => {
    for (; el && el !== document.body; el = el.parentElement) {
      const c = getComputedStyle(el);
      if (el.matches("dialog, input, select, textarea, .search-box") || c.touchAction === "none" || (/auto|scroll/.test(c.overflowY) && el.scrollHeight > el.clientHeight + 1)) return true;
    }
    return false;
  };
  if (installed) {
    document.addEventListener("touchstart", (e) => {
      const t = e.touches[0];
      tug = phone.matches && e.touches.length === 1 && window.scrollY <= 0 && !document.getElementById("refresh").disabled && !busy(e.target) ? { x: t.clientX, y: t.clientY, on: false } : null;
      if (!tug && held && !document.body.classList.contains("reloading")) open(0, 250); // segundo dedo desiste
    }, { passive: true });
    document.addEventListener("touchmove", (e) => {
      if (!tug) return;
      const t = e.touches[0], dx = t.clientX - tug.x, dy = t.clientY - tug.y;
      if (!tug.on) {
        if (!dx && !dy) return;
        if (dy <= Math.abs(dx) || !e.cancelable) { tug = null; return; } // subindo ou indo para o lado
        tug.on = true;
      }
      e.preventDefault();
      const h = dy > 0 ? 130 * (1 - Math.exp(-dy / 190)) : 0; // vai ficando mais pesado
      open(h);
      mark.style.transform = `rotate(${h * 4}deg)`;
      mark.style.opacity = Math.min(1, h / FIRE);
      pull.classList.toggle("ready", h >= FIRE);
    }, { passive: false });
    const letGo = (e) => {
      if (!tug?.on) { tug = null; return; }
      tug = null;
      pull.classList.remove("ready");
      mark.style.transform = "";
      if (e.type === "touchend" && held >= FIRE) { open(OPEN, 200); document.getElementById("refresh").click(); } else open(0, 250);
    };
    document.addEventListener("touchend", letGo);
    document.addEventListener("touchcancel", letGo);
    // sem internet a página não recarrega: fecha o espaço, e o botão diz que falhou
    new MutationObserver(() => { if (held && !tug && !document.body.classList.contains("reloading")) open(0, 250); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  }

  // ---- o botão Atualizar é só o desenho; quando algo falha, o aviso aparece escrito
  const btn = document.getElementById("refresh");
  btn.setAttribute("aria-label", "Atualizar");
  new MutationObserver(() => btn.classList.toggle("say", /falhou/i.test(btn.textContent))).observe(btn, { childList: true, characterData: true, subtree: true });
})();
