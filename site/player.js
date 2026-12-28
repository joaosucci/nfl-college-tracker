/* Página do jogador e cartões de jogador. */
"use strict";

// ------------------------------------------------------------------ jogadores: linhas de estatística e destaques
function statLine(p) {
  if (!p) return "";
  const parts = [];
  // passe só abre a linha de quem é passador; o passe solto de um RB ou punter vai para o fim
  const passer = p.att && (p.p === "QB" || p.att >= 20);
  const pass = p.att ? `${p.cmp || 0}/${p.att}, ${num(p.pyd || 0)} jds, ${p.ptd || 0} TD, ${p.int || 0} INT` : "";
  if (passer) parts.push(pass);
  if (p.car && (p.ryd || 0) >= 50) parts.push(`${p.car} corridas, ${num(p.ryd)} jds, ${p.rtd || 0} TD`);
  if (p.rec) parts.push(`${p.rec} rec, ${num(p.recyd)} jds, ${p.rectd || 0} TD`);
  const d = [];
  if (p.tkl) d.push(`${p.tkl} tackles`);
  if (p.sacks) d.push(`${num(p.sacks)} ${p.sacks === 1 ? "sack" : "sacks"}`);
  if (p.tfl && !passer) d.push(`${num(p.tfl)} TFL`);
  if (p.dint) d.push(`${p.dint} INT`);
  if (p.pd) d.push(`${p.pd} PD`);
  if (p.ff) d.push(`${p.ff} FF`);
  if (d.length && !passer && !p.rec && !p.punts) parts.push(d.join(", "));
  if (p.fga) parts.push(`FG ${p.fgm || 0}/${p.fga}${p.fglong ? `, mais longo ${p.fglong}` : ""}${p.xpa ? `, XP ${p.xpm || 0}/${p.xpa}` : ""}`);
  if (p.punts) parts.push(`${p.punts} punts, média ${num(p.pavg)}${p.pin20 ? `, ${p.pin20} dentro da 20` : ""}`);
  if ((p.kr || p.pr) && !passer) {
    const r = [];
    if (p.kr) r.push(`${p.kr} kick returns, ${num(p.kryd)} jds${p.krtd ? `, ${p.krtd} TD` : ""}`);
    if (p.pr) r.push(`${p.pr} punt returns, ${num(p.pryd)} jds${p.prtd ? `, ${p.prtd} TD` : ""}`);
    if (!parts.length || p.krtd || p.prtd) parts.push(r.join(" · "));
  }
  if (pass && !passer) parts.push(`passe: ${pass}`);
  return parts.join(" · ");
}

const offScore = (p) => (p.pyd || 0) * 0.04 + (p.ptd || 0) * 4 - (p.int || 0) * 2 + (p.ryd || 0) * 0.1 + (p.rtd || 0) * 6 + (p.recyd || 0) * 0.1 + (p.rectd || 0) * 6 + (p.rec || 0) * 0.5 - (p.fl || 0) * 2;
const defScore = (p) => (p.tkl || 0) + (p.sacks || 0) * 4 + (p.tfl || 0) * 1.5 + (p.dint || 0) * 5 + (p.pd || 0) * 1.5 + (p.ff || 0) * 4 + (p.dinttd || 0) * 6;
const isDefPos = (pos) => /^(DE|DT|NT|DL|LB|ILB|OLB|MLB|CB|S|FS|SS|DB|EDGE)$/.test(pos || "");

function teamHighlights(players, teamId) {
  const roster = players.filter((p) => p.t === teamId);
  const offense = roster.filter((p) => !isDefPos(p.p) && offScore(p) > 0).sort((a, b) => offScore(b) - offScore(a)).slice(0, 3);
  const defense = roster.filter((p) => isDefPos(p.p) || defScore(p) > 20).filter((p) => !offense.includes(p)).sort((a, b) => defScore(b) - defScore(a)).slice(0, 3);
  // special teams: só aparece se alguém realmente se destaca
  let special = null;
  const returners = roster.filter((p) => (p.krtd || 0) + (p.prtd || 0) > 0).sort((a, b) => (b.krtd || 0) + (b.prtd || 0) - ((a.krtd || 0) + (a.prtd || 0)));
  const kickers = roster.filter((p) => (p.fga || 0) >= 10 && p.fgm / p.fga >= 0.85).sort((a, b) => b.fgm / b.fga - a.fgm / a.fga || b.fgm - a.fgm);
  const punters = roster.filter((p) => (p.punts || 0) >= 20 && (p.pavg || 0) >= 48);
  if (returners.length) special = { ...returners[0], returner: true, why: "Retornador com touchdown" };
  else if (kickers.length) special = { ...kickers[0], why: `Kicker com ${Math.round((kickers[0].fgm / kickers[0].fga) * 100)}% nos field goals` };
  else if (punters.length) special = { ...punters[0], why: "Punter com média alta" };
  return { offense, defense, special };
}

function playerCard(lg, p, label) {
  if (!p) return "";
  return `<div class="card"><div class="player">
    <img class="shot" src="${headshot(lg, esc(p.id))}" alt="" data-n="${esc(p.n)}" loading="lazy" onerror="photoFail(this)">
    <div><div class="cat">${esc(label)}</div>
    <div class="name"><a href="${playerHref(lg, p.id)}">${esc(p.n)}</a> ${kit(lg).soccer ? "" : `<span class="muted small">${esc(p.p || "")}</span>`}</div>
    <div class="line">${marksHTML(lg, p) || esc(kit(lg).line(p))}</div></div></div></div>`;
}

// Parte do corpo que a ESPN informa na lesão ("Knee - ACL"); a que não está aqui aparece como veio
const INJ_PART = {
  Knee: "joelho", Ankle: "tornozelo", Hamstring: "posterior da coxa", Concussion: "concussão", Shoulder: "ombro", Foot: "pé", Quadriceps: "quadríceps", Calf: "panturrilha",
  Groin: "virilha", Back: "costas", Illness: "doença", Achilles: "tendão de Aquiles", Thumb: "polegar", Wrist: "punho", Personal: "motivo pessoal", Hip: "quadril", Abdomen: "abdômen",
  Elbow: "cotovelo", Neck: "pescoço", Toe: "dedo do pé", Ribs: "costelas", "Lower Leg": "perna", Leg: "perna", Hand: "mão", Oblique: "oblíquo", Shin: "canela", Biceps: "bíceps", Head: "cabeça",
  Pectoral: "peitoral", Finger: "dedo da mão", Forearm: "antebraço", Collarbone: "clavícula", Migraine: "enxaqueca", Heel: "calcanhar", Triceps: "tríceps", Chest: "peito", Teeth: "dentes",
  Rest: "descanso", "Coach's Decision": "decisão do técnico", Thigh: "coxa", Arm: "braço", Eye: "olho", Nose: "nariz", Face: "rosto", Jaw: "mandíbula", Glute: "glúteo", Undisclosed: "não divulgada",
  Meniscus: "menisco", "AC Joint": "articulação acromioclavicular", ACL: "LCA", MCL: "LCM", PCL: "LCP", LCL: "LCL", "ACL + MCL": "LCA e LCM",
};
const injPart = (s) => String(s || "").split(" - ").map((x) => INJ_PART[x] || x).join(", ");
// ------------------------------------------------------------------ Página do jogador
async function renderPlayer(lg, id) {
  app.innerHTML = '<p class="muted">Carregando jogador…</p>';
  const base = `${espnWeb(lg)}/athletes/${encodeURIComponent(id)}`;
  let info, stats, log;
  try {
    [info, stats, log] = await Promise.all([espn(base), kit(lg).soccer ? null : espn(`${base}/stats`).catch(() => null), espn(`${base}/gamelog${LEAGUES[lg].cup ? `?season=${state[lg].season}&league=${LEAGUES[lg].path.split("/")[1]}` : ""}`).catch(() => null)]);
  } catch (e) {
    app.innerHTML = failHTML("este jogador");
    return;
  }
  if (location.hash !== `#/jogador/${lg}/${id}`) return;
  const a = info.athlete || {};
  const team = a.team || {};
  const teams = teamMap(lg);
  const t = teams[String(team.id)];
  let mine = null;
  try { mine = (await loadPlayers(lg)).find((p) => String(p.id) === String(id)); } catch (e) { /* ok */ }
  const sc = kit(lg).soccer, posOf = kit(lg).posShort || ((x) => x || "");
  const bio = [
    ["Posição", kit(lg).pos?.[posOf(a.position?.abbreviation)] || a.position?.displayName],
    ["Número", a.displayJersey],
    ["Idade", a.age ? `${a.age} anos` : ""],
    ["Altura", fmtHeight(a.displayHeight)],
    ["Peso", fmtWeight(a.displayWeight)],
    ["Nascimento", [a.displayDOB, sc ? String(a.displayBirthPlace || "").replace(/[^,]+$/, (c) => ` ${natPT(c.trim())}`).trim() : a.displayBirthPlace].filter(Boolean).join(" · ")],
    ["Nacionalidade", sc ? natPT(a.citizenship) : ""],
    [LEAGUES[lg].pro ? "Experiência" : "Ano", String(sc ? "" : a.displayExperience || "").replace(/^(\d+)\w+ Season$/, "$1ª temporada").replace(/^Rookie$/, "Novato")],
    ["Draft", String(a.displayDraft || "").replace(/^(\d+): Rd (\d+), Pk (\d+)/, "$1 · $2ª rodada, pick $3")],
    ["College", LEAGUES[lg].pro ? a.college?.name : ""],
  ].filter(([, v]) => v);
  const status = a.status?.name && a.status.name !== "Active" ? `<span class="tag">${esc(a.status.name)}</span>` : "";
  const inj = (a.injuries || [])[0];

  // estatísticas por temporada
  const teamAbbr = (tid) => teams[String(tid)]?.abbr || "";
  const career = (stats?.categories || [])
    .filter((c) => c.statistics?.length)
    .map((c) => {
      const rows = [...c.statistics].reverse().map((r) => `<tr><td>${esc(r.season?.displayName || "")}</td><td class="l">${esc(teamAbbr(r.teamId) || r.teamSlug || "")}</td>${r.stats.map((v) => `<td>${esc(brNum(v))}</td>`).join("")}</tr>`).join("");
      const tot = c.totals?.length ? `<tr class="tot"><td>Carreira</td><td></td>${c.totals.map((v) => `<td>${esc(brNum(v))}</td>`).join("")}</tr>` : "";
      return `<details class="card stat-block" open><summary><h3>${esc(CAT_BR[c.name] || c.displayName)}</h3></summary><div class="scroll"><table><thead><tr><th>Temp.</th><th class="l">Time</th>${(c.labels || []).map((l, i) => `<th title="${esc(c.displayNames?.[i] || "")}">${esc(l)}</th>`).join("")}</tr></thead><tbody>${rows}${tot}</tbody></table></div></details>`;
    })
    .join("");

  // jogo a jogo da temporada atual
  let gamelog = "";
  const st0 = (log?.seasonTypes || []).find((x) => /Regular/.test(x.displayName)) || log?.seasonTypes?.[0];
  if (st0) {
    // copa: a ESPN separa por fase, da primeira para a última
    const evRows = (LEAGUES[lg].cup ? [...log.seasonTypes].reverse() : [st0]).flatMap((t) => t.categories.flatMap((c) => c.events || []));
    const rows = evRows
      .map((e) => {
        const ev = log.events?.[e.eventId] || {};
        const fix = sc ? scLogSide(lg, mine, ev) : null;
        const opp = fix?.opp || ev.opponent || {};
        if (fix) Object.assign(ev, fix);
        const res = ev.gameResult ? `<span class="${ev.gameResult === "W" ? "pos" : ev.gameResult === "L" ? "neg" : ""}">${ev.gameResult === "W" ? "V" : ev.gameResult === "L" ? "D" : "E"}</span> ${esc(ev.score || "")}` : "";
        const date = ev.gameDate ? new Date(ev.gameDate).toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" }) : "";
        return `<tr><td>${esc(date)}</td><td class="l"><span class="team">${sc ? (ev.atVs === "@" ? "fora" : "casa") : esc(ev.atVs || "")} ${img(opp.logo)}<span>${esc(opp.abbreviation || "")}</span></span></td><td class="l">${res}</td>${e.stats.map((v) => `<td>${esc(brNum(v))}</td>`).join("")}</tr>`;
      })
      .join("");
    if (rows) {
      gamelog = `<h2>Jogo a jogo · ${esc((LEAGUES[lg].cup ? seasonName(lg, state[lg].season) : st0.displayName).replace(/ Regular Season$/, "").replace(/Postseason$/, "playoffs").replace(/^(\d{4}) Brasileiro.*/, "$1").replace(/^(\d{4}-\d{2}) .*Premier League$/, "$1"))}</h2><div class="card scroll"><table><thead><tr><th>Data</th><th class="l">Adv.</th><th class="l">Resultado</th>${(log.labels || []).map((l, i) => (sc && SC_LOG[l]) || [l, log.displayNames?.[i] || ""]).map(([l, name]) => `<th title="${esc(name)}">${esc(l)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
    }
  }

  app.innerHTML = `
    <div class="team-head" style="--team:${teamColor(lg, t)}">
      <img class="player-photo" src="${headshot(lg, esc(id), 350)}" alt="" data-n="${esc(a.displayName || "")}" onerror="photoFail(this)">
      <div><h1>${esc(a.displayName || mine?.n || "")} ${status}</h1>
        <div class="muted">${t ? `<a href="#/time/${lg}/${esc(t.id)}">${esc(t.name)}</a> · ` : team.displayName ? esc(team.displayName) + " · " : ""}${sc ? esc(kit(lg).pos[posOf(a.position?.abbreviation)] || "") : esc(a.position?.abbreviation || "")} ${esc(a.displayJersey || "")}</div>
        ${mine ? `<div class="line" style="margin-top:6px">${esc(kit(lg).line(mine))}</div>` : ""}
        ${mine ? `<a class="btn small cmp-btn" href="#/comparar/${lg}/j/${encodeURIComponent(id)}/-">Comparar</a>` : ""}
        ${inj ? `<div class="small neg inj-line">Lesão: ${esc([injPart(inj.details?.type), INJ_STATUS[inj.status]?.[0] || inj.status].filter(Boolean).join(" · "))}</div>` : ""}
        <div class="small muted practice" id="practice"></div>
      </div>
    </div>
    ${sc ? scSeasonHTML(lg, mine) : ""}
    <h2>Perfil</h2>
    <div class="card"><dl class="bio">${bio.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div>
    <div id="contract"></div>${sc ? '<div id="clubs"></div>' : ""}${LEAGUES[lg].has.advanced ? '<div id="advanced"></div>' : ""}
    ${gamelog}
    ${career ? `<h2>Estatísticas por temporada</h2>${career}` : ""}`;
  if (sc) fillClubs(lg, id, location.hash);
  if (LEAGUES[lg].has.salary) fillContract(String(id), location.hash);
  if (LEAGUES[lg].has.advanced) fillAdvanced(String(id), team.id, location.hash);
}
const CAT_BR = { passing: "Passe", rushing: "Corrida", receiving: "Recepção", defensive: "Defesa", scoring: "Pontuação", kicking: "Chutes", punting: "Punts", returning: "Retornos", defensiveInterceptions: "Interceptações", general: "Geral", averages: "Médias por jogo", totals: "Totais", miscellaneous: "Outros" };
