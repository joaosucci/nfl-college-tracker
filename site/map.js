/* Mapa das divisões e conferências. */
"use strict";

// ---------- Mapa das divisões ----------
// Posições já projetadas (Albers EUA, viewBox 975x610), geradas uma vez a partir das cidades dos times.
const MAP_COLORS = {
  nfl: { "AFC East": "#dc2626", "AFC North": "#ea580c", "AFC South": "#ca8a04", "AFC West": "#db2777", "NFC East": "#1d4ed8", "NFC North": "#0d9488", "NFC South": "#7c3aed", "NFC West": "#16a34a" },
  cfb: { american: "#0891b2", acc: "#1d4ed8", big12: "#dc2626", big10: "#f59e0b", usa: "#65a30d", ind: "#6b7280", midam: "#db2777", mwest: "#92400e", pac12: "#0f766e", sec: "#7c3aed", belte: "#ea580c", beltw: "#b45309" },
};
const MAP_SPARE = ["#0891b2", "#1d4ed8", "#dc2626", "#f59e0b", "#65a30d", "#db2777", "#92400e", "#0f766e", "#7c3aed", "#ea580c"];
async function loadMap() {
  if (!state.map) state.map = await load("map");
  return state.map;
}
function mapGroups(lg) {
  if (lg === "nfl") {
    return state.nfl.conferences.flatMap((c) => c.divisions.map((d) => ({ key: d.name, label: d.name, color: MAP_COLORS.nfl[d.name] || "#888", teams: d.teams })));
  }
  return state.cfb.conferences.map((c, i) => ({ key: c.name, label: confLabel(c), color: MAP_COLORS.cfb[String(c.abbr || "").toLowerCase()] || MAP_SPARE[i % MAP_SPARE.length], teams: c.teams }));
}
// afasta escudos que caem na mesma cidade (ex.: Giants e Jets) sem tirar ninguém muito do lugar
function spreadPoints(pts, minD) {
  const p = pts.map((q) => ({ ...q, x: q.x0, y: q.y0 }));
  for (let it = 0; it < 80; it++) {
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
      let dx = p[j].x - p[i].x, dy = p[j].y - p[i].y, d = Math.hypot(dx, dy);
      if (d >= minD) continue;
      if (d < 0.01) { dx = Math.cos(i + j); dy = Math.sin(i + j); d = 1; }
      const push = (minD - d) / 2;
      p[i].x -= (dx / d) * push; p[i].y -= (dy / d) * push;
      p[j].x += (dx / d) * push; p[j].y += (dy / d) * push;
    }
    p.forEach((q) => { q.x += (q.x0 - q.x) * 0.04; q.y += (q.y0 - q.y) * 0.04; });
  }
  return p;
}
// contorno convexo dos escudos de cada divisão: vira uma "faixa" arredondada pintada no mapa
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// NFL começa com as áreas pintadas; no college são muitas e se cruzam, então só a que estiver em destaque
const mapAreasOn = (lg) => state.mapAreas?.[lg] ?? lg === "nfl";
function areasSVG(groups, placed, lg) {
  const w = lg === "nfl" ? 44 : 30;
  // Havaí fica num quadro à parte do mapa: entra na lista, mas não estica a área
  const inset = (p) => p.x0 < 330 && p.y0 > 480;
  return groups.map((g, gi) => {
    const h = hull(placed.filter((p) => p.gi === gi && !inset(p)).map((p) => [p.x, p.y]));
    if (!h.length) return "";
    const d = h.length === 1 ? `M${h[0][0]} ${h[0][1]}h0.1` : `M${h.map((q) => q.map((v) => v.toFixed(1)).join(" ")).join("L")}Z`;
    const id = `mk-${lg}-${gi}`;
    return `<g class="area" data-g="${gi}" style="--c:${g.color}">
      <mask id="${id}" maskUnits="userSpaceOnUse"><path d="${d}" stroke-width="${w + 6}" fill="#fff" stroke="#fff"/><path d="${d}" stroke-width="${w}" fill="#000" stroke="#000"/></mask>
      <path class="fill" d="${d}" stroke-width="${w}"/><path class="edge" d="${d}" stroke-width="${w + 6}" mask="url(#${id})"/></g>`;
  }).join("");
}
async function renderMap(lg) {
  lg = lg === "cfb" ? "cfb" : "nfl";
  app.innerHTML = `<p class="muted">Carregando o mapa…</p>`;
  let m;
  try { m = await loadMap(); } catch (e) { app.innerHTML = `<p class="muted">Não consegui carregar o mapa.</p>`; return; }
  if (!location.hash.startsWith("#/mapa")) return;
  const groups = mapGroups(lg);
  const size = lg === "nfl" ? 30 : 19;
  const pts = [];
  groups.forEach((g, gi) => g.teams.forEach((t) => {
    const xy = m[lg][t.id];
    if (xy) pts.push({ t, gi, x0: xy[0], y0: xy[1] });
  }));
  const placed = spreadPoints(pts, size * 0.82);
  const teamsSVG = placed.map((p) => {
    const moved = Math.hypot(p.x - p.x0, p.y - p.y0) > 3;
    return `<g class="mt" data-g="${p.gi}" data-id="${esc(p.t.id)}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})" style="--c:${groups[p.gi].color}">
      ${moved ? `<line class="mt-lead" x1="0" y1="0" x2="${(p.x0 - p.x).toFixed(1)}" y2="${(p.y0 - p.y).toFixed(1)}"/>` : ""}
      <g class="mt-in"><circle class="mt-ring" r="${size / 2 + 2}"/><image href="${esc(logoUrl(p.t.logo))}" x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}"/></g></g>`;
  }).join("");
  const hidden = (state.mapHidden ||= { nfl: [], cfb: [] })[lg];
  const list = groups.map((g, gi) => `<li class="${hidden.includes(g.key) ? "off" : ""}" data-g="${gi}"><input type="checkbox" class="map-vis" data-g="${gi}" aria-label="Mostrar ${esc(g.label)} no mapa" ${hidden.includes(g.key) ? "" : "checked"}><button class="map-grp" data-g="${gi}" style="--c:${g.color}"><span class="sw"></span><span class="nm">${esc(g.label)}</span><span class="ct">${g.teams.length}</span></button>
    <div class="map-teams" data-g="${gi}">${g.teams.map((t) => `<a href="#/time/${lg}/${esc(t.id)}" data-id="${esc(t.id)}"><img src="${esc(logoUrl(t.logo))}" alt="" loading="lazy" onerror="imgFail(this)">${esc(t.short || t.name)}<span class="muted">${esc(t.record || "")}</span></a>`).join("")}</div></li>`).join("");
  app.innerHTML = `
    <h1>Mapa</h1>
    <label class="map-toggle"><input type="checkbox" id="map-areas-on" ${mapAreasOn(lg) ? "checked" : ""}> Pintar a área de todas as ${lg === "nfl" ? "divisões" : "conferências"}</label>
    <div class="map-wrap">
      <div class="map-box" id="map-box">
        <svg viewBox="0 0 ${m.w} ${m.h}" class="usmap ${lg} ${mapAreasOn(lg) ? "" : "no-areas"}" id="usmap" role="img" aria-label="Mapa dos Estados Unidos com os times">
          <path class="nation" d="${m.nation}"/><path class="states" d="${m.states}"/>
          <g id="map-areas">${areasSVG(groups, placed, lg)}</g>
          <g id="map-teams">${teamsSVG}</g>
        </svg>
        <div class="map-tip" id="map-tip" hidden></div>
      </div>
      <div><div class="map-all"><button class="linkbtn" id="map-all-on">Mostrar todas</button> · <button class="linkbtn" id="map-all-off">Esconder todas</button></div>
      <ul class="map-list" id="map-list">${list}</ul></div>
    </div>`;
  bindMap(lg, groups);
}
function bindMap(lg, groups) {
  const svg = document.getElementById("usmap"), box = document.getElementById("map-box"), tip = document.getElementById("map-tip");
  const layer = document.getElementById("map-teams"), listEl = document.getElementById("map-list");
  if (!svg) return;
  let pinned = null, current = null;
  const hidden = state.mapHidden[lg];
  const applyHidden = () => {
    groups.forEach((g, gi) => {
      const off = hidden.includes(g.key);
      svg.querySelectorAll(`.mt[data-g="${gi}"], .area[data-g="${gi}"]`).forEach((el) => el.classList.toggle("off", off));
      listEl.querySelector(`li[data-g="${gi}"]`)?.classList.toggle("off", off);
    });
  };
  applyHidden();
  const setAll = (on) => {
    hidden.length = 0;
    if (!on) groups.forEach((g) => hidden.push(g.key));
    listEl.querySelectorAll(".map-vis").forEach((cb) => (cb.checked = on));
    applyHidden();
  };
  document.getElementById("map-all-on")?.addEventListener("click", () => setAll(true));
  document.getElementById("map-all-off")?.addEventListener("click", () => setAll(false));
  listEl.querySelectorAll(".map-vis").forEach((cb) => cb.addEventListener("change", () => {
    const key = groups[+cb.dataset.g].key, i = hidden.indexOf(key);
    if (cb.checked && i >= 0) hidden.splice(i, 1);
    if (!cb.checked && i < 0) hidden.push(key);
    applyHidden();
  }));
  document.getElementById("map-areas-on")?.addEventListener("change", (e) => {
    state.mapAreas = { ...(state.mapAreas || {}), [lg]: e.target.checked };
    svg.classList.toggle("no-areas", !e.target.checked);
  });
  const setActive = (gi) => {
    const on = gi != null && gi !== "";
    if (String(gi) === String(current)) return;
    current = gi;
    svg.classList.toggle("has-active", on);
    svg.querySelectorAll(".area").forEach((a) => a.classList.toggle("on", on && a.dataset.g === String(gi)));
    svg.querySelectorAll(".mt").forEach((el) => {
      const hit = on && el.dataset.g === String(gi);
      el.classList.toggle("on", hit);
      if (hit) layer.appendChild(el); // os da divisão ficam por cima dos outros
    });
    listEl.querySelectorAll(".map-grp").forEach((b) => b.classList.toggle("on", on && b.dataset.g === String(gi)));
    listEl.querySelectorAll(".map-teams").forEach((d) => d.classList.toggle("open", pinned != null && d.dataset.g === String(pinned)));
  };
  const pin = (gi) => { pinned = gi; current = undefined; setActive(pinned); };
  listEl.querySelectorAll(".map-grp").forEach((b) => {
    b.addEventListener("mouseenter", () => setActive(b.dataset.g));
    b.addEventListener("mouseleave", () => setActive(pinned));
    b.addEventListener("click", () => pin(pinned === b.dataset.g ? null : b.dataset.g));
  });
  const teamById = {};
  groups.forEach((g) => g.teams.forEach((t) => (teamById[t.id] = t)));
  const showTip = (el) => {
    const t = teamById[el.dataset.id]; if (!t) return;
    const g = groups[+el.dataset.g];
    tip.innerHTML = `<b>${esc(t.name)}</b><span>${esc(g.label)}${t.record ? ` · ${esc(t.record)}` : ""}</span>`;
    tip.style.setProperty("--c", g.color);
    tip.hidden = false;
    const r = el.querySelector(".mt-in").getBoundingClientRect(), b = box.getBoundingClientRect();
    const right = r.right - b.left + 6, left = r.left - b.left - 6;
    const flip = right + tip.offsetWidth > b.width;
    tip.style.left = `${flip ? left - tip.offsetWidth : right}px`;
    tip.style.top = `${r.top - b.top + r.height / 2 - tip.offsetHeight / 2}px`;
  };
  svg.querySelectorAll(".mt").forEach((el) => {
    el.addEventListener("mouseenter", () => {
      setActive(el.dataset.g);
      if (layer.lastElementChild !== el) layer.appendChild(el);
      el.classList.add("hover");
      listEl.querySelectorAll(".map-grp").forEach((b) => b.classList.toggle("hint", b.dataset.g === el.dataset.g));
      requestAnimationFrame(() => showTip(el));
    });
    el.addEventListener("mouseleave", () => {
      el.classList.remove("hover");
      tip.hidden = true;
      setActive(pinned);
      listEl.querySelectorAll(".map-grp.hint").forEach((b) => b.classList.remove("hint"));
    });
    el.addEventListener("click", () => { location.hash = `#/time/${lg}/${el.dataset.id}`; });
  });
  // passar o mouse no nome do time na lista também acende o escudo no mapa
  listEl.querySelectorAll(".map-teams a").forEach((a) => {
    const el = () => svg.querySelector(`.mt[data-id="${CSS.escape(a.dataset.id)}"]`);
    a.addEventListener("mouseenter", () => el()?.dispatchEvent(new Event("mouseenter")));
    a.addEventListener("mouseleave", () => el()?.dispatchEvent(new Event("mouseleave")));
  });
}
