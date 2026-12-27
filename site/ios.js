/* Movimento de aplicativo no celular: a marca que desliza entre as opções, o placar que muda, a estrela, a barra de baixo que encolhe,
   a janela que fecha arrastando e o puxar para atualizar. As cores e formas estão no ios.css. */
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
        { duration: 250, easing: "cubic-bezier(.3,1.2,.4,1)", pseudoElement: "::before" });
    })();
  }, true);

  // ---- trocou o dia na aba Jogos: a lista nova entra do lado para onde se foi no calendário
  const dayOn = () => document.querySelector(".days > [aria-pressed='true']")?.dataset.day;
  let dayWas;
  document.addEventListener("click", (e) => { dayWas = e.target.closest?.("[data-day]") && dayOn(); }, true);
  document.addEventListener("click", () => {
    const day = dayWas && phone.matches && !still.matches && dayOn();
    if (!day || day === dayWas) return;
    const from = { opacity: 0, transform: `translateX(${day > dayWas ? 30 : -30}px)` };
    document.querySelectorAll("#app > .picks, #app > .gl-all, #app > .gl-empty").forEach((x) => x.animate([from, { opacity: 1, transform: "none" }], { duration: 250, easing: "ease-out" }));
  });

  // ---- favoritou: a estrela dá um pulinho
  const HOP = [{ transform: "none" }, { transform: "translateY(-5px) scale(1.3)", offset: .45 }, { transform: "scale(.92)", offset: .8 }, { transform: "none" }];
  document.addEventListener("click", (e) => {
    const b = phone.matches && !still.matches && e.target.closest?.("[data-star], .fav-pick");
    if (!b || b.getAttribute("aria-pressed") !== "true") return;
    const drawn = b.closest(".lgbar"), star = b.querySelector(".ic") || b; // na barra da liga a estrela é um desenho no ::before
    star.animate(HOP, { duration: 250, easing: "ease-out", ...(drawn && { pseudoElement: "::before" }) });
  });

  // ---- placar mudou: o número antigo sobe, o novo entra por baixo e a linha do time brilha
  // Guarda o placar de cada jogo que está na tela. A comparação é pelo jogo, e não pelo lugar, porque a lista troca de ordem sozinha.
  const app = document.getElementById("app");
  let seen = new Map(), due = false;
  function scores() {
    const now = new Map();
    const add = (key, live, score, team) => now.set(key, { live, score, team, v: score.textContent });
    app.querySelectorAll(".gr[data-href]").forEach((r) => {
      const teams = r.querySelectorAll(".gr-team");
      r.querySelectorAll(".gr-score > span").forEach((s, i) => { if (teams[i]) add(`${r.dataset.href} ${i}`, r.classList.contains("is-live"), s, teams[i]); });
    });
    const live = !!app.querySelector(".bowl-head .status .live");
    app.querySelectorAll(".bowl-head .bowl-team .big").forEach((s, i) => add(`${location.hash} big ${i}`, live, s, s.parentElement));
    return now;
  }
  function roll({ score, team, v }, was) {
    score.dataset.was = was;
    const wide = "-30px";
    score.animate([{ transform: "translateY(100%)", clipPath: `inset(-100% ${wide} 100%)` }, { transform: "none", clipPath: `inset(0 ${wide} 0)` }], { duration: 250, easing: "ease-out" })
      .finished.catch(() => {}).then(() => { delete score.dataset.was; });
    if (!(parseInt(v, 10) > parseInt(was, 10))) return; // placar corrigido para baixo não brilha
    team.style.setProperty("--glow", `${score.getBoundingClientRect().right - team.getBoundingClientRect().left + 10}px`);
    team.dataset.glow = "";
    team.animate([{ opacity: 0 }, { opacity: .3, offset: .2 }, { opacity: 0 }], { duration: 1000, easing: "ease-out", pseudoElement: "::before" })
      .finished.catch(() => {}).then(() => { delete team.dataset.glow; team.style.removeProperty("--glow"); });
  }
  new MutationObserver(() => {
    if (due || !phone.matches) return;
    due = true;
    requestAnimationFrame(() => {
      due = false;
      const now = scores();
      if (!still.matches) now.forEach((x, key) => { const old = seen.get(key); if (old && old.v && x.v && old.v !== x.v && (old.live || x.live)) roll(x, old.v); });
      seen = now;
    });
  }).observe(app, { childList: true, characterData: true, subtree: true });

  // ---- descendo, a barra encolhe; subindo ou no começo da página, volta
  let last = 0, turn = 0;
  window.addEventListener("scroll", () => {
    const y = Math.max(0, window.scrollY), down = y > last;
    if (down !== turn.down) turn = { down, y: last };
    last = y;
    if (y < 40) document.body.classList.remove("bar-min");
    else if (Math.abs(y - turn.y) > 24) document.body.classList.toggle("bar-min", down);
  }, { passive: true });

  // ---- tocou num jogo da lista: a linha dele vira o topo da página do jogo. Só onde o navegador tem a passagem pronta (iOS 18)
  let tapped = null, moving = false;
  document.addEventListener("click", (e) => {
    const row = phone.matches && !still.matches && document.startViewTransition && e.target.closest?.(".gr[data-href]");
    tapped = row && row.querySelectorAll(".gr-team img").length === 2 ? { row, to: row.dataset.href } : null;
  }, true);
  window.movePage = (go) => {
    if (!moving) { go(); return; }
    const root = document.documentElement, { row } = tapped;
    moving = false;
    tapped = null;
    row.classList.add("move-from");
    root.classList.add("moving");
    const vt = document.startViewTransition(() => { root.classList.add("moving-to"); go(); });
    window.moved = vt.finished.catch(() => {}).then(() => { root.classList.remove("moving", "moving-to"); row.classList.remove("move-from"); });
  };

  // ---- letra do tamanho escolhido nos Ajustes do iPhone: 17 é o normal dele. Passando de 1,3 as tabelas não cabem
  if (CSS.supports("font", "-apple-system-body") && CSS.supports("-webkit-touch-callout", "none")) {
    const probe = document.createElement("span");
    probe.style.cssText = "font:-apple-system-body;-webkit-text-size-adjust:none;position:absolute;visibility:hidden";
    document.body.append(probe);
    const letter = () => {
      const size = parseFloat(getComputedStyle(probe).fontSize) || 17;
      const x = Math.min(1.3, Math.max(.88, size / 17)).toFixed(2);
      document.documentElement.style.setProperty("--letter", x); // colunas de largura fixa
      document.documentElement.style.webkitTextSizeAdjust = phone.matches ? `${Math.round(x * 100)}%` : "";
    };
    letter();
    document.addEventListener("visibilitychange", () => { if (!document.hidden) letter(); });
  }

  // ---- entrada da página nova; ao voltar não anima, porque o iPhone já faz o gesto dele
  let back = false;
  window.addEventListener("popstate", (e) => { back = !!e.state?.k; });
  window.addEventListener("hashchange", () => {
    document.body.classList.remove("bar-min");
    app.classList.remove("page-in");
    moving = !back && !!tapped && tapped.to === location.hash && tapped.row.isConnected;
    if (!back && !moving) { void app.offsetWidth; app.classList.add("page-in"); }
    back = false;
  });
  app.addEventListener("animationend", (e) => { if (e.animationName === "page-in") e.target.classList.remove("page-in"); });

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
  const pull = document.getElementById("pull"), mark = pull.firstElementChild, OPEN = 52, SLACK = 24, FIRE = 86; // só atualiza com o dedo uns 230px abaixo de onde tocou, para não recarregar sem querer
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
      const h = dy > SLACK ? 130 * (1 - Math.exp((SLACK - dy) / 190)) : 0; // vai ficando mais pesado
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
