/* Comparador de jogadores e de times. */
"use strict";

// ------------------------------------------------------------------ Comparador de jogadores e de times
async function renderCompare(lg, mode, a, b) {
  lg = LEAGUES[lg] ? lg : "nfl";
  const K = kit(lg);
  mode = mode === "t" ? "t" : "j";
  const seg = `<h1>Comparar</h1>${subTabs(mode, [["j", "Jogadores", `#/comparar/${lg}/j`], ["t", "Times", `#/comparar/${lg}/t`]])}`;
  const go = (x, y) => { location.hash = `#/comparar/${lg}/${mode}/${encodeURIComponent(x || "-")}/${encodeURIComponent(y || "-")}`; };
  a = a && a !== "-" ? decodeURIComponent(a) : "";
  b = b && b !== "-" ? decodeURIComponent(b) : "";
  const tm = teamMap(lg);
  if (mode === "t" && isCup(lg) && !schedule.base[lg]) { // a campanha da copa sai dos jogos
    const here = location.hash;
    await loadSchedule([lg]);
    if (location.hash !== here) return;
  }
  if (mode === "j") {
    app.innerHTML = `${seg}<p class="muted">Carregando jogadores…</p>`;
    const ps = await loadPlayers(lg);
    if (!location.hash.startsWith(`#/comparar/${lg}`)) return;
    const byId = Object.fromEntries(ps.map((p) => [p.id, p]));
    const label = (p) => `${p.n} (${p.p || "?"}, ${tm[p.t]?.abbr || ""})`;
    const opts = ps.slice().sort((x, y) => x.n.localeCompare(y.n)).map((p) => `<option value="${esc(label(p))}">`).join("");
    const P = [byId[a], byId[b]];
    const keys = K.boards.map((g) => ({ g: g.g, items: g.items.filter((it) => P.some((p) => p && p[it.k])) })).filter((g) => g.items.length);
    // posição só entre quem tem o mínimo de jogos ou tentativas, como na aba Estatísticas
    const rankOf = (it, p) => {
      const ok = boardOk(it, lg), v = p[it.k];
      return ok(p) ? ps.filter((q) => ok(q) && (K.lower.has(it.k) ? q[it.k] < v : q[it.k] > v)).length + 1 : null;
    };
    const fmt = (it, v) => (v == null ? "—" : K.val(it, v));
    const head = (p) => (p ? `<a class="cmp-head" href="${playerHref(lg, p.id)}"><img class="rep-pic" src="${headshot(lg, p.id)}" alt="" data-n="${esc(p.n)}" onerror="photoFail(this)"><span><b>${esc(p.n)}</b><span class="muted small">${esc(p.p || "")} · ${esc(tm[p.t]?.short || "")} · ${p.gp || 0} jogos</span></span></a>` : '<span class="muted">Escolha um jogador</span>');
    const table = P[0] && P[1] ? keys.map((g) => `<h3>${esc(g.g)}</h3><table class="cmp2"><tbody>${g.items.map((it) => {
      const [x, y] = P.map((p) => p[it.k] ?? null);
      const better = x == null || y == null || x === y ? 0 : (K.lower.has(it.k) ? x < y : x > y) ? 1 : 2;
      const tot = Math.abs(x || 0) + Math.abs(y || 0) || 1;
      const rk = (p) => { const r = rankOf(it, p); return r ? `<span class="rk">${r}º</span>` : ""; };
      return `<tr><td class="${better === 1 ? "win" : ""}">${fmt(it, x)} ${rk(P[0])}</td><td class="mid"><div class="cmp-lab">${esc(it.label)}</div><div class="cmp-bar"><span style="width:${(Math.abs(x || 0) / tot) * 100}%"></span><span style="width:${(Math.abs(y || 0) / tot) * 100}%"></span></div></td><td class="${better === 2 ? "win" : ""}">${fmt(it, y)} ${rk(P[1])}</td></tr>`;
    }).join("")}</tbody></table>`).join("") : '<p class="muted">Escolha os dois jogadores para ver a comparação.</p>';
    app.innerHTML = `${seg}
      <div class="cmp-pick"><input list="cmp-pl" id="cmp-a" placeholder="Jogador 1" value="${P[0] ? esc(label(P[0])) : ""}"><span>x</span><input list="cmp-pl" id="cmp-b" placeholder="Jogador 2" value="${P[1] ? esc(label(P[1])) : ""}"><datalist id="cmp-pl">${opts}</datalist></div>
      <div class="cmp-heads">${head(P[0])}${head(P[1])}</div>
      ${table}`;
    const find = (v) => ps.find((p) => label(p) === v) || ps.find((p) => fold(p.n) === fold(v));
    ["a", "b"].forEach((s, i) => document.getElementById(`cmp-${s}`).addEventListener("change", (e) => {
      const p = find(e.target.value);
      if (!p) return;
      go(i === 0 ? p.id : P[0]?.id, i === 1 ? p.id : P[1]?.id);
    }));
    return;
  }
  // times
  const teams = allTeams(lg).slice().sort((x, y) => x.name.localeCompare(y.name));
  const ts = state[lg].teamStats || {};
  const odds = state[lg].odds?.teams || {};
  const power = K.soccer ? [] : powerRows(lg);
  const pIdx = Object.fromEntries(power.map((r, i) => [r.t.id, i + 1]));
  const T = [tm[a], tm[b]];
  const sel = (id, cur) => `<select id="${id}"><option value="">Escolha um time</option>${teams.map((t) => `<option value="${esc(t.id)}" ${cur?.id === t.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>`;
  const rk = (side, k, dir, id) => {
    const rows = Object.entries(ts).filter(([, v]) => v[side]?.[k] != null).sort((x, y) => dir * (y[1][side][k] - x[1][side][k]));
    const i = rows.findIndex(([tid]) => tid === id);
    return i >= 0 ? `<span class="rk">${i + 1}º</span>` : "";
  };
  const line = (label, x, y, dir, fx = (v) => v, rx = ["", ""]) => {
    const better = x == null || y == null || x === y ? 0 : (dir > 0 ? x > y : x < y) ? 1 : 2;
    return `<tr><td class="${better === 1 ? "win" : ""}">${fx(x)} ${rx[0]}</td><td class="mid"><div class="cmp-lab">${esc(label)}</div></td><td class="${better === 2 ? "win" : ""}">${fx(y)} ${rx[1]}</td></tr>`;
  };
  let body = '<p class="muted">Escolha os dois times para ver a comparação.</p>';
  if (T[0] && T[1]) {
    const [A, B] = T;
    const sec = (side, title) => `<h3>${title}</h3><table class="cmp2"><tbody>${colsOf(lg, side).map(([k, label, dir]) => line(label, ts[A.id]?.[side]?.[k], ts[B.id]?.[side]?.[k], dir, (v) => teamFmt(k, v), [rk(side, k, dir, A.id), rk(side, k, dir, B.id)])).join("")}</tbody></table>`;
    const pc = (k) => line(k === "playoffs" ? "Chance de playoff" : "Chance de título", odds[A.id]?.[k], odds[B.id]?.[k], 1, k === "playoffs" && lg !== "cfb" ? picPct : pctTxt);
    body = `<h3>Geral</h3><table class="cmp2"><tbody>
      <tr><td>${esc(recText(lg, teamRecord(lg, A)))}</td><td class="mid"><div class="cmp-lab">Campanha</div></td><td>${esc(recText(lg, teamRecord(lg, B)))}</td></tr>
      ${K.soccer && (!isCup(lg) || (+A.gp && A.conference === B.conference)) ? line("Posição", +A.seed, +B.seed, -1, (v) => `${v}º`) + line("Pontos", +A.pts, +B.pts, 1) + line("Saldo de gols", +A.diff, +B.diff, 1, (v) => (v > 0 ? `+${v}` : v)) : ""}
      ${power.length ? line("Power ranking do site", pIdx[A.id], pIdx[B.id], -1, (v) => (v ? `${v}º` : "—")) : ""}
      ${odds[A.id]?.fpi == null ? "" : line("ESPN FPI", odds[A.id]?.fpi, odds[B.id]?.fpi, 1, (v) => (v == null ? "—" : v.toFixed(1).replace(".", ",")))}
      ${K.soccer ? "" : pc("playoffs") + pc("title")}</tbody></table>
      ${sec("off", "Ataque")}${sec("def", "Defesa")}`;
  }
  app.innerHTML = `${seg}
    <div class="cmp-pick">${sel("cmp-a", T[0])}<span>x</span>${sel("cmp-b", T[1])}</div>
    <div class="cmp-heads">${T.map((t) => (t ? `<a class="cmp-head" href="#/time/${lg}/${esc(t.id)}">${img(t.logo, "", "rep-pic logo")}<span><b>${esc(t.name)}</b><span class="muted small">${esc(K.soccer ? K.place(t, lg) : t.division || t.conference || "")}</span></span></a>` : '<span class="muted">Escolha um time</span>')).join("")}</div>
    ${body}`;
  ["a", "b"].forEach((s, i) => document.getElementById(`cmp-${s}`).addEventListener("change", (e) => go(i === 0 ? e.target.value : T[0]?.id, i === 1 ? e.target.value : T[1]?.id)));
}
