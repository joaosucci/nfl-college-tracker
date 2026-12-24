/* Movimento de aplicativo no celular: a marca que desliza entre as opções, a barra de baixo que encolhe e a janela que fecha
   arrastando. As cores e formas estão no ios.css. */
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

  // ---- o botão Atualizar é só o desenho; quando algo falha, o aviso aparece escrito
  const btn = document.getElementById("refresh");
  btn.setAttribute("aria-label", "Atualizar");
  new MutationObserver(() => btn.classList.toggle("say", /falhou/i.test(btn.textContent))).observe(btn, { childList: true, characterData: true, subtree: true });
})();
