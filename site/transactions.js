/* Transferências da NFL e, no fim do arquivo, o transfer portal do college. A ESPN manda cada movimentação como frase em inglês ("Signed WR Fulano to the
   practice squad."); aqui a frase vira linhas com jogador, posição e tipo. Usa funções do app.js. */
"use strict";

const TX_TYPES = {
  trade: "Trocas",
  in: "Contratações",
  out: "Dispensas",
  ir: "Lesões e retornos",
  ps: "Practice squad",
  staff: "Comissão técnica",
  other: "Outras",
};
const TX_POS = new Set("QB RB HB FB WR TE OL OT LT RT OG T G C DL DE DT NT EDGE LB OLB ILB MLB CB DB S SAF FS SS K PK P LS KR DS".split(" "));
const TX_VERBS = "Signed|Re-signed|Re-sign|Placed|Activated|Activating|Reinstated|Designated|Waived/injured|Waived|Waiving|Released|Claimed|Reverted|Elevated|Elevating|Elevate|Elevation|Acquired|Acquire|Traded|Hired|Fired|Named|Promoted|Agreed|Verbally|Announced|Terminated|Exercised|Tendered|Restructured|Suspended|Assigned";
const TX_VERB_RE = new RegExp(`^(${TX_VERBS})\\s+(.+)$`, "i");

// Igual ao key() do scripts/update_athletes.py
const txKey = (s) => fold(s).replace(/-/g, " ").replace(/[^a-z0-9 ]/g, "").trim().replace(/\s(jr|sr|ii|iii|iv|v)$/, "").replace(/\s+/g, " ");
const txPosGroup = (p) => {
  if (/^(DE|DT|NT|DL|EDGE|LB|OLB|ILB|MLB)$/.test(p)) return "front";
  if (/^(CB|DB|S|SAF|FS|SS)$/.test(p)) return "db";
  if (/^(OL|OT|LT|RT|OG|T|G|C)$/.test(p)) return "ol";
  if (/^(RB|HB|FB)$/.test(p)) return "rb";
  return p === "PK" ? "K" : p;
};
function txAthleteId(name, pos) {
  const hit = state.tx.names[txKey(name)];
  if (!hit || typeof hit === "string") return hit || null;
  const same = hit.filter(([, p]) => pos && txPosGroup(p) === txPosGroup(pos));
  return same.length === 1 ? same[0][0] : null; // na dúvida entre dois jogadores com o mesmo nome, fica sem foto
}

// "the Los Angeles Rams", "N.Y. Jets", "Carolina" -> time. "New York" e "Los Angeles" sozinhos ficam sem time.
function txTeam(txt) {
  const q = txKey(String(txt || "").replace(/N\.Y\./, "New York").replace(/L\.A\./, "Los Angeles").replace(/^the /i, "").replace(/['’]s?$/, ""));
  if (!q) return null;
  const teams = allTeams("nfl");
  const hits = teams.filter((t) => txKey(t.name) === q || txKey(t.short) === q);
  if (hits.length) return hits[0];
  const city = teams.filter((t) => txKey(t.name).startsWith(`${q} `));
  return city.length === 1 ? city[0] : null;
}

// "CB Fulano, LBs Beltrano e Sicrano" -> [{ pos, name }]
function txPeople(txt) {
  let pos = "";
  return txt
    .replace(/^(?:to )?terms with /i, "").replace(/^undrafted free agents? /i, "").replace(/\s*\([^)]*\)/g, "")
    .split(/,\s*(?:and\s+)?|\s+and\s+/)
    .map((x) => x.trim()).filter(Boolean)
    .map((x) => {
      x = x.replace(/^(?:UDFA|ERFA|OLD|RN|RD|LN) /, "").replace(/^([A-Z]+)\/[A-Z]+ /, "$1 "); // siglas digitadas errado e "C/G"
      const m = /^([A-Z]+)(s?)\s+(.+)$/.exec(x);
      if (m && (TX_POS.has(m[1]) || (m[1].endsWith("S") && TX_POS.has(m[1].slice(0, -1))))) {
        pos = TX_POS.has(m[1]) ? m[1] : m[1].slice(0, -1);
        return { pos, name: m[3] };
      }
      return { pos, name: x };
    })
    .filter((p) => /^[A-ZÀ-Þ]/.test(p.name) && / /.test(p.name));
}

const TX_ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7 };
// o que cada time recebeu numa troca: jogadores e picks do draft
function txAssets(txt) {
  const out = [];
  let year = "", pos = "";
  for (let x of txt.replace(/\s*\([^)]*\)/g, "").replace(/,?\s*pending .*$/i, "").split(/,\s*(?:and\s+)?|\s+and\s+/)) {
    x = x.trim().replace(/^an? /i, "");
    if (!x) continue;
    const ord = /\b(first|second|third|fourth|fifth|sixth|seventh)\b/i.exec(x);
    if (ord) {
      year = (/\b20\d\d\b/.exec(x) || [year])[0];
      out.push({ pick: `Pick de ${TX_ORD[ord[1].toLowerCase()]}ª rodada${year ? ` de ${year}` : ""}${/conditional/i.test(x) ? " (condicional)" : ""}` });
    } else if (/draft considerations/i.test(x)) out.push({ pick: "Compensação no draft" });
    else {
      const [p] = txPeople(x);
      if (p) { pos = p.pos || pos; out.push({ ...p, pos }); } else out.push({ pick: x });
    }
  }
  return out;
}
function txTrade(verb, rest, team) {
  const got = /^Acq/i.test(verb);
  const m = (got ? /^(.+?) from (?:trade with )?(.+?)(?: (?:in exchange )?for (.+))?$/ : /^(.+?) to (.+?)(?: (?:in exchange )?for (.+))?$/).exec(rest);
  let a = rest, other = null, b = "";
  if (m) {
    [, a, , b = ""] = m;
    other = txTeam(m[2].replace(/,?\s*pending .*$/i, ""));
    if (other?.id === team.id) other = null; // a ESPN às vezes repete o próprio time
  } else {
    const x = /^(.+?) in exchange for (.+)$/.exec(rest);
    if (x) [, a, b] = x;
  }
  const mine = txAssets(got ? a : b), theirs = txAssets(got ? b : a);
  return { cat: "trade", team, other, mine, theirs };
}

function txStaff(verb, rest, team) {
  const label = /^(Fired|Released)/i.test(verb) ? "Demitido" : /^(Re-)?signed/i.test(verb) ? "Renovou" : /^Promoted/i.test(verb) ? "Promovido" : "Contratado";
  const rows = [];
  if (/^(Fired|Released|(Re-)?signed)/i.test(verb)) { // aqui o cargo vem antes do nome
    for (const x of rest.split(/,\s*(?:and\s+)?|\s+and\s+(?=[a-z]+ |[A-Z][a-z]+ [A-Z][a-z]+ [A-Z])/)) {
      const m = /^(.*?)\s*([A-ZÀ-Þ][\w.'’-]+ [A-ZÀ-Þ][\w.'’-]+)$/.exec(x.trim());
      if (m) rows.push({ cat: "staff", team, name: m[2], sub: m[1].toLowerCase(), label });
    }
    return rows;
  }
  const NAME = "[A-ZÀ-Þ][\\w.'’-]+ [A-ZÀ-Þ][\\w.'’-]+";
  // cada pessoa começa com Nome Sobrenome seguido do cargo em minúscula (ou "as"/"to")
  const parts = rest.split(new RegExp(`(?:,\\s*(?:and\\s+)?|\\s+and\\s+)(?=${NAME}(?:\\s+(?:as|to|[a-z])|\\s+and\\s+[A-Z]))`));
  for (const x of parts) {
    const m = new RegExp(`^(${NAME})\\s+(?:(?:as|to)\\s+)?(?:(?:the|an?)\\s+)?(.+)$`).exec(x.trim());
    if (m) rows.push({ cat: "staff", team, name: m[1], sub: m[2].replace(/ on an? .*contract.*$/, ""), label });
    else if (new RegExp(`^${NAME}$`).test(x.trim())) rows.push({ cat: "staff", team, name: x.trim(), sub: "", label });
  }
  // "Fulano e Sicrano como assistentes": o cargo só aparece no último
  for (let i = rows.length - 2; i >= 0; i--) rows[i].sub = rows[i].sub || rows[i + 1].sub;
  return rows;
}

// tipo, texto da direita e detalhe de uma frase, a partir do verbo e do que vem depois dos nomes
function txKind(verb, tail) {
  const v = verb.toLowerCase(), t = tail.toLowerCase();
  const ps = /practice squad/.test(t), inj = /injured|injury|\bir\b|\bpup\b|\bnfi\b|physically unable|illness/.test(t);
  const list = /\bpup\b|physically unable/.test(t) ? "PUP" : /\bnfi\b|non-football/.test(t) ? "NFI" : "injured reserve";
  if (/^(signed|re-sign|agreed|assigned|exercised|tendered|restructured)/.test(v)) {
    if (/from .*practice squad|to the active roster/.test(t)) return { cat: "in", label: "Contratado", sub: /['’]s? practice squad/.test(t) ? "de outro practice squad" : ps ? "subiu do practice squad" : "active roster" };
    if (ps) return { cat: "ps", label: "Contratado", sub: "practice squad" };
    if (/extension/.test(t)) return { cat: "in", label: "Renovou" };
    if (/futures/.test(t)) return { cat: "in", label: "Contratado", sub: "reserve/futures" };
    if (/rookie/.test(t)) return { cat: "in", label: "Contratado", sub: "rookie" };
    if (/udfa|undrafted/.test(t)) return { cat: "in", label: "Contratado", sub: "undrafted" };
    if (v.startsWith("re-sign")) return { cat: "in", label: "Renovou" };
    if (v === "exercised") return { cat: "in", label: "Opção do 5º ano" };
    if (v === "tendered") return { cat: "other", label: "Tender" };
    if (v === "restructured") return { cat: "other", label: "Contrato refeito" };
    return { cat: "in", label: "Contratado" };
  }
  if (/^waived\/injured/.test(v)) return { cat: "out", label: "Dispensado", sub: "lesionado" };
  if (/^(waiv|releas|terminat)/.test(v)) return { cat: ps ? "ps" : "out", label: "Dispensado", sub: ps ? "practice squad" : inj ? "lesionado" : "" };
  if (/^claimed/.test(v)) return { cat: "in", label: "Claimed", sub: "waivers" };
  if (/^elevat/.test(v)) return { cat: "ps", label: "Elevado", sub: "practice squad" };
  if (/^promoted/.test(v)) return { cat: "in", label: "Active roster", sub: "subiu do practice squad" };
  if (/^designated/.test(v)) {
    if (/return/.test(t)) return { cat: "ir", label: "Volta a treinar", sub: list };
    return { cat: /assignment/.test(t) ? "out" : "other", label: /assignment/.test(t) ? "Dispensado" : "Exemption" };
  }
  if (/^(activat|reinstat)/.test(v)) return { cat: inj || !t ? "ir" : "other", label: "Voltou", sub: inj ? list : "" };
  if (/^(placed|reverted)/.test(v)) {
    if (/retire/.test(t)) return { cat: "other", label: "Aposentado" };
    if (/suspend/.test(t)) return { cat: "other", label: "Suspenso" };
    if (/waivers\.?$/.test(t) && !inj) return { cat: "out", label: "Dispensado" };
    if (inj) return { cat: "ir", label: list === "injured reserve" ? "Injured reserve" : list, sub: ps ? "practice squad" : "" };
    return { cat: "other", label: "Exempt list" };
  }
  if (/^suspended/.test(v)) return { cat: "other", label: "Suspenso" };
  return null;
}

const TX_TAIL = /\s(?:to|toa|from|form|in|one|two|three|four|six|off|on|with|for|after|as|worth|pending|back|remains|will|returned|who)\s/;
function txSentence(s, team) {
  const raw = (txt) => [{ cat: "other", team, raw: txt }];
  let m;
  if ((m = /^(?:Announced the )?(retirement|resignation) of (.+)$/i.exec(s.replace(/^Announced the /i, "")))) {
    const bye = /^ret/i.test(m[1]) ? "Aposentado" : "Saiu do cargo";
    if (!TX_POS.has(m[2].split(" ")[0])) return txStaff("Fired", m[2], team).map((r) => ({ ...r, label: bye }));
    return txPeople(m[2]).map((p) => ({ cat: "other", team, ...p, label: bye }));
  }
  if ((m = /^(.+?) announced (?:his|their) retirement$/i.exec(s))) return txPeople(m[1]).map((p) => ({ cat: "other", team, ...p, label: "Aposentado" }));
  m = TX_VERB_RE.exec(s);
  if (!m) return raw(s);
  const verb = m[1];
  let rest = m[2];
  if (/^(Acquired?|Traded)$/i.test(verb)) return [txTrade(verb, rest, team)];
  const firstWord = rest.split(" ")[0].replace(/s$/, "");
  const isPlayer = TX_POS.has(firstWord) || TX_POS.has(firstWord.replace(/S$/, ""));
  if (/^(Hired|Fired|Named)$/i.test(verb) || (/^Promoted$/i.test(verb) && !isPlayer)) {
    const rows = txStaff(verb, rest, team);
    return rows.length ? rows : raw(s);
  }
  if (/^(Signed|Re-signed|Released)$/i.test(verb) && /^(?:head coach|general manager|[a-z ]+ coordinator) /.test(rest)) {
    const rows = txStaff(verb, rest.replace(/ to (?:an? )?(?:new |multi|[a-z]+-year|contract).*$/, ""), team);
    return rows.length ? rows : raw(s);
  }
  if (/^Verbally$/i.test(verb) || (/^Agreed$/i.test(verb) && /\bas (?:the )?(?:head coach|general manager|.*coordinator)/i.test(rest))) {
    const rows = txStaff("Hired", rest.replace(/^agreed to hire /i, "").replace(/^to terms? with /i, ""), team);
    return rows.length ? rows : raw(s);
  }
  if (/^Announced$/i.test(verb)) {
    m = /^(?:that )?(.+?) (remains|will remain|returned)\b/i.exec(rest);
    const back = m && /^ret/i.test(m[2]);
    return m ? txPeople(m[1]).map((p) => ({ cat: "ir", team, ...p, label: back ? "Voltou a treinar" : "Injured reserve", sub: back ? "" : "continua fora" })) : raw(s);
  }
  if (/^Agreed$/i.test(verb)) rest = rest.replace(/^to terms? with /i, "");
  rest = rest.replace(/^(?:the |all )?contracts? (?:of|with) /i, "").replace(/^the (?:fifth|5th)[- ]year options? (?:on|for) /i, "");
  // "Placed a second-round tender on CB Fulano", "Placed the franchise tag on WR Fulano"
  if ((m = /^(?:an?|the) (.*?(?:tender|tag)) on (.+)$/i.exec(rest))) return txPeople(m[2]).map((p) => ({ cat: "other", team, ...p, label: /franchise/i.test(m[1]) ? "Franchise tag" : /transition/i.test(m[1]) ? "Transition tag" : "Tender" }));
  const cut = rest.search(TX_TAIL);
  let who = cut < 0 ? rest : rest.slice(0, cut), tail = cut < 0 ? "" : rest.slice(cut + 1);
  // "Placed LB A on injured reserve and TE B on the practice squad injured list": duas movimentações na mesma frase
  const again = /(?:,| and) (?:and )?([A-Z]+)s? [A-Z]/.exec(tail);
  let more = [];
  if (again && TX_POS.has(again[1])) {
    more = txSentence(`${verb} ${tail.slice(again.index).replace(/^(?:,| and) (?:and )?/, "")}`, team);
    tail = tail.slice(0, again.index);
  }
  const undrafted = /^undrafted/i.test(who);
  const kind = txKind(verb, undrafted ? `${tail} undrafted` : tail);
  const people = txPeople(who);
  if (!kind || !people.length) return [...raw(s), ...more];
  const from = /^claimed/i.test(verb) ? /waivers from (.+)$/i.exec(tail) : /from (.+?)(?:['’]s?)? practice squad/i.exec(tail);
  const fromTeam = from && !/^the$/i.test(from[1]) ? txTeam(from[1]) : null;
  return [...people.map((p) => ({ team, ...p, ...kind, from: fromTeam?.id === team.id ? null : fromTeam })), ...more];
}
const TX_SPLIT = new RegExp(`\\.\\s+(?=(?:${TX_VERBS})\\s)`, "i");
function txParse(rec, team) {
  const day = rec.date.slice(0, 10);
  return String(rec.description || "").trim().split(TX_SPLIT)
    .map((s) => s.trim().replace(/(?<!\b(?:Jr|Sr))\.+$/, ""))
    .filter(Boolean)
    .flatMap((s) => txSentence(s, team))
    .map((r) => ({ ...r, day }));
}

// Cada troca aparece no texto dos dois times (e às vezes de novo no dia seguinte): junta tudo em uma só.
function txMerge(rows) {
  const out = [], seen = new Set(), trades = [];
  for (const r of rows) {
    if (r.cat !== "trade") {
      const k = [r.day, r.team.id, txKey(r.name || r.raw), r.label].join("|");
      if (!seen.has(k)) { seen.add(k); out.push(r); }
      continue;
    }
    const names = [...r.mine, ...r.theirs].filter((x) => x.name).map((x) => txKey(x.name));
    const twin = trades.find((x) => Math.abs(new Date(x.r.day) - new Date(r.day)) <= 10 * 864e5 && names.some((n) => x.names.includes(n)));
    if (!twin) { trades.push({ r, names }); out.push(r); continue; }
    if (!twin.r.other && r.team.id !== twin.r.team.id) twin.r.other = r.team;
    const size = (x) => (x.other ? 10 : 0) + (x.mine.length ? 5 : 0) + (x.theirs.length ? 5 : 0);
    if (size(r) > size(twin.r)) Object.assign(twin.r, { team: r.team, other: r.other, mine: r.mine, theirs: r.theirs });
  }
  return out;
}

// ------------------------------------------------------------------ busca na ESPN
// Sem filtro, vem de 100 em 100. Com filtro, blocos maiores, porque muita coisa fica de fora da lista.
// O filtro de time da ESPN (&team=) não serve: ele perde as trocas que só o outro time anunciou.
function txSource(team, type) {
  return { limit: team !== "all" || type !== "all" ? 1000 : 100, year: new Date().getUTCFullYear(), page: 1, recs: [], done: false };
}
async function txNext(src) {
  const url = `${ESPN_SITE}/nfl/transactions?limit=${src.limit}&page=${src.page}&season=${src.year}`;
  const d = await espn(url);
  const teams = teamMap("nfl");
  for (const t of d.transactions || []) {
    const team = teams[String(t.team?.id)];
    if (team) src.recs.push(...txParse(t, team));
  }
  if (src.page < (d.pageCount || 0)) src.page++;
  else if (!d.count && src.year < new Date().getUTCFullYear()) src.done = true;
  else { src.year--; src.page = 1; }
}

// ------------------------------------------------------------------ tela
// Foto do jogador. Quem ainda não tem foto na NFL aparece com a da faculdade; sem nenhuma das duas, com as iniciais.
function shot(lg, id, name) {
  const words = String(name || "").replace(/\s(Jr\.?|Sr\.?|I{2,3}|IV|V)$/, "").split(/\s+/).filter(Boolean);
  const ini = words.length ? words[0][0] + (words.length > 1 ? words.at(-1)[0] : "") : "";
  const src = id ? safeUrl(headshot(lg, id)) : "";
  const next = lg === "nfl" && id ? safeUrl(headshot("cfb", id)) : "";
  return `<span class="tx-shot"><i>${esc(ini.toUpperCase())}</i>${src ? `<img src="${src}" data-next="${next}" alt="" loading="lazy" onload="this.classList.add('ok')" onerror="shotNext(this)">` : ""}</span>`;
}
function shotNext(im) {
  const next = im.dataset.next;
  im.dataset.next = "";
  if (next) im.src = next; else im.remove();
}
const txShot = (p) => {
  const id = txAthleteId(p.name, p.pos);
  return { id, html: shot("nfl", id, p.name) };
};
const txName = (id, name) => (id ? `<a href="${playerHref("nfl", id)}">${esc(name)}</a>` : esc(name));
const txLogo = (t) => `<a class="tx-logo" href="#/time/nfl/${esc(t.id)}" title="${esc(t.name)}">${img(t.logo, t.name)}</a>`;
function txRow(r) {
  if (r.cat === "trade") {
    const side = (t, items) => `<div class="tx-side"><div class="tx-get">${t ? `${txLogo(t)}<span>${esc(t.short)} recebem</span>` : "<span>Outro time recebe</span>"}</div>${items.map((x) => {
      if (x.pick) return `<div class="tx-asset"><span class="tx-pick">${esc(x.pick)}</span></div>`;
      const s = txShot(x);
      return `<div class="tx-asset">${s.html}<span><b>${txName(s.id, x.name)}</b> <span class="muted small">${esc(x.pos)}</span></span></div>`;
    }).join("") || '<div class="tx-asset muted">Não informado</div>'}</div>`;
    return `<div class="tx-trade"><div class="tx-kind">Troca</div>${side(r.team, r.mine)}${side(r.other, r.theirs)}</div>`;
  }
  if (r.raw) return `<div class="tx-row">${txLogo(r.team)}<span class="tx-who">${esc(r.raw)}</span></div>`;
  const s = r.cat === "staff" ? { id: null, html: "" } : txShot(r);
  const sub = [r.pos, r.sub].filter(Boolean).join(" · ");
  const cls = r.cat === "in" || r.label === "Contratado" ? "pos" : r.cat === "out" || /^(Dispensado|Demitido)$/.test(r.label) ? "neg" : "";
  return `<div class="tx-row">${txLogo(r.team)}${s.html}<span class="tx-who"><b>${txName(s.id, r.name)}</b><span class="muted small">${esc(sub)}${r.from ? ` · ex-${esc(r.from.short)}` : ""}</span></span><span class="tx-label ${cls}">${esc(r.label)}</span></div>`;
}

const nflTabs = (on) => `<div class="seg">${[["tabela", "Classificação", "#/nfl"], ["playoffs", "Playoffs", "#/nfl/playoffs"], ["transferencias", "Transferências", "#/transferencias"], ["draft", "Draft", "#/draft"]]
  .map(([k, label, href]) => `<a class="${k === on ? "on" : ""}" href="${href}">${label}</a>`).join("")}</div>`;

const txHead = (lg) => `<div class="tx-head"><h1>${lg === "cfb" ? "Transfer portal" : "Transferências"}</h1><div class="seg"><a class="${lg === "nfl" ? "on" : ""}" href="#/transferencias">NFL</a><a class="${lg === "cfb" ? "on" : ""}" href="#/transferencias/cfb">College</a></div></div>`;
const txDay = (day) => {
  const old = day.slice(0, 4) !== String(new Date().getUTCFullYear());
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC", weekday: "long", day: "2-digit", month: "2-digit", ...(old ? { year: "numeric" } : {}) });
};

async function renderTransactions(team) {
  const tx = (state.tx = state.tx || { names: null, type: "all" });
  const teams = [...allTeams("nfl")].sort((a, b) => a.name.localeCompare(b.name));
  const mine = favs.list().filter((k) => k.startsWith("nfl:")).map((k) => k.slice(4));
  tx.team = team === "meus" && mine.length ? "meus" : teams.some((t) => t.id === team) ? team : "all";
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(label)}</option>`;
  app.innerHTML = `${txHead("nfl")}
    ${nflTabs("transferencias")}
    <div class="tx-filters">
      <select id="tx-type" aria-label="Tipo">${opt("all", "Todos os tipos", tx.type)}${Object.entries(TX_TYPES).map(([k, l]) => opt(k, l, tx.type)).join("")}</select>
      <select id="tx-team" aria-label="Time">${opt("all", "Todos os times", tx.team)}${mine.length ? opt("meus", "Meus times", tx.team) : ""}${teams.map((t) => opt(t.id, t.name, tx.team)).join("")}</select>
    </div>
    <div id="tx-list"></div>
    <button class="btn tx-more" id="tx-more" hidden>Mostrar mais</button>`;
  const list = document.getElementById("tx-list"), more = document.getElementById("tx-more");
  const STEP = 60;
  let src, want, run = 0;

  const matches = () => txMerge(src.recs.map((r) => ({ ...r }))).filter((r) => {
    if (tx.type !== "all" && r.cat !== tx.type) return false;
    const ids = tx.team === "all" ? null : tx.team === "meus" ? mine : [tx.team];
    return !ids || ids.includes(r.team.id) || ids.includes(r.other?.id);
  });
  function draw(rows) {
    const days = new Map();
    for (const r of rows) (days.get(r.day) || days.set(r.day, []).get(r.day)).push(r);
    let n = 0, cutOff = false;
    const html = [];
    for (const [day, xs] of days) {
      if (n >= want) { cutOff = true; break; } // o dia nunca é cortado no meio
      n += xs.length;
      const trades = xs.filter((r) => r.cat === "trade"), rest = xs.filter((r) => r.cat !== "trade");
      html.push(`<h3 class="day">${esc(txDay(day))}</h3>${trades.length ? `<div class="tx-trades">${trades.map(txRow).join("")}</div>` : ""}${rest.length ? `<div class="card tx-day">${rest.map(txRow).join("")}</div>` : ""}`);
    }
    list.innerHTML = html.join("") || '<p class="muted">Nenhuma movimentação com esse filtro.</p>';
    more.hidden = src.done && !cutOff;
  }
  async function fill() {
    const me = ++run, s = src;
    more.disabled = true;
    try {
      if (!tx.names) tx.names = (await load("athletes-nfl").catch(() => ({}))).names || {};
      let rows = matches();
      for (let i = 0; rows.length < want && !s.done && i < 6; i++) {
        await txNext(s);
        if (me !== run) return; // o filtro mudou enquanto carregava
        rows = matches();
      }
      if (me !== run || !list.isConnected) return;
      draw(rows);
    } catch (e) {
      if (me !== run || !list.isConnected) return;
      if (!s.recs.length) list.innerHTML = '<p class="muted">Não consegui carregar as transferências agora.</p>';
      more.hidden = false;
    }
    more.disabled = false;
  }
  function start() {
    src = txSource(tx.team, tx.type);
    want = STEP;
    more.hidden = true;
    list.innerHTML = '<p class="muted">Carregando…</p>';
    fill();
  }
  document.getElementById("tx-type").addEventListener("change", (e) => { tx.type = e.target.value; start(); });
  document.getElementById("tx-team").addEventListener("change", (e) => {
    tx.team = e.target.value;
    history.replaceState(null, "", `#/transferencias${tx.team === "all" ? "" : `/${tx.team}`}`);
    start();
  });
  more.addEventListener("click", () => { want += STEP; fill(); });
  start();
}

// ------------------------------------------------------------------ transfer portal do college
// Linhas de data/portal-cfb.json: [data em que entrou, nome, posição, de, para, estrelas, id do jogador].
// "de" e "para" são o id do time na FBS ou, fora dela, só o nome.
async function renderPortal(team) {
  const st = (state.portal = state.portal || { rows: null, status: "all" });
  const teams = [...allTeams("cfb")].sort((a, b) => a.name.localeCompare(b.name)), tm = teamMap("cfb");
  const mine = favs.list().filter((k) => k.startsWith("cfb:")).map((k) => k.slice(4));
  let cur = team === "meus" && mine.length ? "meus" : tm[team] ? team : "all";
  const opt = (v, label, on) => `<option value="${esc(v)}" ${v === on ? "selected" : ""}>${esc(label)}</option>`;
  app.innerHTML = `${txHead("cfb")}
    <div class="tx-filters">
      <select id="tx-type" aria-label="Situação">${opt("all", "Todos", st.status)}${opt("moved", "Já escolheram time", st.status)}${opt("open", "Ainda no portal", st.status)}</select>
      <select id="tx-team" aria-label="Time">${opt("all", "Todos os times", cur)}${mine.length ? opt("meus", "Meus times", cur) : ""}${teams.map((t) => opt(t.id, t.name, cur)).join("")}</select>
    </div>
    <div id="tx-list"><p class="muted">Carregando…</p></div>
    <button class="btn tx-more" id="tx-more" hidden>Mostrar mais</button>`;
  const list = document.getElementById("tx-list"), more = document.getElementById("tx-more");
  const STEP = 60;
  let want = STEP;
  const side = (x) => {
    const logo = tm[x] ? "" : st.logos?.[x];
    return tm[x] ? txLogo(tm[x]) : `<span class="tx-logo ${logo ? "" : "tx-nologo"}" title="${esc(x || "")}">${logo ? img(`https://a.espncdn.com/i/teamlogos/ncaa/500/${logo}.png`, x) : ""}</span>`;
  };
  const nameOf = (x) => (tm[x] ? tm[x].short : x);
  const row = ([, name, pos, from, to, stars, id]) => `<div class="tx-row">${side(from)}${shot("cfb", id, name)}
    <span class="tx-who"><b>${id ? `<a href="${playerHref("cfb", id)}">${esc(name)}</a>` : esc(name)}</b><span class="muted small">${esc([pos, nameOf(from)].filter(Boolean).join(" · "))}${stars ? ` <span class="tx-stars" title="${stars} estrelas">${"★".repeat(stars)}</span>` : ""}</span></span>
    ${to ? `<span class="tx-to"><span>${esc(nameOf(to))}</span>${side(to)}</span>` : '<span class="tx-label">No portal</span>'}</div>`;
  function draw() {
    const ids = cur === "all" ? null : cur === "meus" ? mine : [cur];
    const rows = st.rows.filter((r) => (st.status === "all" || (st.status === "moved") === !!r[4]) && (!ids || ids.includes(r[3]) || ids.includes(r[4])));
    // são centenas por dia em janeiro: aqui o dia pode ser cortado no meio
    const days = new Map();
    for (const r of rows.slice(0, want)) (days.get(r[0]) || days.set(r[0], []).get(r[0])).push(r);
    list.innerHTML = [...days].map(([day, xs]) => `<h3 class="day">${esc(txDay(day))}</h3><div class="card tx-day">${xs.map(row).join("")}</div>`).join("") || '<p class="muted">Ninguém com esse filtro.</p>';
    more.hidden = rows.length <= want;
  }
  document.getElementById("tx-type").addEventListener("change", (e) => { st.status = e.target.value; want = STEP; if (st.rows) draw(); });
  document.getElementById("tx-team").addEventListener("change", (e) => {
    cur = e.target.value;
    history.replaceState(null, "", `#/transferencias/cfb${cur === "all" ? "" : `/${cur}`}`);
    want = STEP;
    if (st.rows) draw();
  });
  more.addEventListener("click", () => { want += STEP; draw(); });
  try {
    if (!st.rows) ({ rows: st.rows, logos: st.logos } = await load("portal-cfb"));
  } catch (e) {
    if (list.isConnected) list.innerHTML = '<p class="muted">Não consegui carregar o transfer portal agora.</p>';
    return;
  }
  if (list.isConnected) draw();
}
