/* Classificação da NFL e do college, rankings e guia do college. */
"use strict";

// ------------------------------------------------------------------ classificação
// A ESPN usa as mesmas letras com sentidos diferentes: na NFL, * é o 1º da conferência, z o campeão de divisão e y o wild card;
// na NBA, * é a melhor campanha da liga e z o 1º da conferência. O site troca por letras em português, as de CLINCH_TXT.
const CLINCH = {
  nfl: { "*": "C", z: "D", y: "P", x: "P", e: "E" },
  nba: { "*": "C", z: "C", y: "D", x: "P", xp: "P", pb: "PI", e: "E" },
};
const CLINCH_TXT = { C: "garantiu o 1º lugar da conferência", D: "garantiu a divisão", P: "garantiu vaga nos playoffs", PI: "garantiu o play-in", E: "eliminado" };
const clinchMark = (lg, t) => CLINCH[lg]?.[t.clincher] || "";
function clinchBadge(lg, t) {
  const m = clinchMark(lg, t);
  return m ? `<span class="badge ${m}" title="${CLINCH_TXT[m]}">${m}</span>` : "";
}
// só as letras que aparecem na tabela
function clinchLegend(lg) {
  const used = new Set(allTeams(lg).map((t) => clinchMark(lg, t)));
  return Object.keys(CLINCH_TXT).filter((m) => used.has(m)).map((m) => `${m}: ${CLINCH_TXT[m]}`).join(" · ");
}

function standingsTable(lg, teams, { showSeed = false, conf = false } = {}) {
  const rows = teams
    .map((t) => {
      const clinch = clinchBadge(lg, t);
      const fav = favs.has(lg, t.id) ? ' <span title="Favorito">★</span>' : "";
      return `<tr>
        <td>${showSeed ? `<span class="seed">${t.seed && +t.seed <= 7 ? esc(t.seed) : ""}</span>` : ""}${teamLink(lg, t, clinch + fav)}</td>
        <td>${esc(t.record)}</td>
        ${lg === "nfl" ? `<td class="hide-sm">${esc(t.pct)}</td>` : ""}
        ${conf ? `<td>${esc(t.conf)}</td>` : `<td class="hide-sm">${esc(t.div)}</td>`}
        <td class="hide-sm">${esc(t.home)}</td>
        <td class="hide-sm">${esc(t.away)}</td>
        <td class="hide-sm">${esc(t.pf)}</td>
        <td class="hide-sm">${esc(t.pa)}</td>
        <td class="${diffCls(t.diff)}">${esc(t.diff)}</td>
        <td>${esc(t.streak)}</td>
      </tr>`;
    })
    .join("");
  return `<div class="scroll"><table>
    <thead><tr><th>Time</th><th>V-D</th>${lg === "nfl" ? '<th class="hide-sm">%</th>' : ""}<th${conf ? "" : ' class="hide-sm"'}>${conf ? "Conf." : "Div."}</th><th class="hide-sm">Casa</th><th class="hide-sm">Fora</th><th class="hide-sm">PF</th><th class="hide-sm">PC</th><th>Saldo</th><th>Seq.</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

function renderNFL() {
  const d = state.nfl;
  const seg = `<div class="seg fill">
    <button data-v="div" class="${state.nflView === "div" ? "on" : ""}">Por divisão</button>
    <button data-v="conf" class="${state.nflView === "conf" ? "on" : ""}">Por conferência</button></div>`;
  let body = "";
  if (state.nflView === "div") {
    body = d.conferences
      .map((c) => `<h2>${esc(c.name)}</h2><div class="grid two">${c.divisions.map((dv) => `<div class="card"><h3>${esc(dv.name)}</h3>${standingsTable("nfl", dv.teams)}</div>`).join("")}</div>`)
      .join("");
  } else {
    body = `<div class="grid two">${d.conferences
      .map((c) => {
        const teams = c.divisions.flatMap((dv) => dv.teams);
        teams.sort((a, b) => (+a.seed || 99) - (+b.seed || 99));
        return `<div class="card"><h3>${esc(c.abbr)}</h3>${standingsTable("nfl", teams, { showSeed: true })}</div>`;
      })
      .join("")}</div>`;
  }
  app.innerHTML = `${seg}${body}
    <p class="legend">${clinchLegend("nfl")}</p>`;
  app.querySelectorAll(".seg button[data-v]").forEach((b) => b.addEventListener("click", () => { state.nflView = b.dataset.v; renderNFL(); }));
}

// ------------------------------------------------------------------ College
function rankList(r) {
  if (!r) return '<p class="muted">Ranking indisponível.</p>';
  return `<ol class="rank-list">${r.teams
    .map((t) => {
      let move = "";
      if (t.previous && t.previous !== t.rank && t.previous < 99) {
        const delta = t.previous - t.rank;
        move = `<span class="move ${delta > 0 ? "pos" : "neg"}">${delta > 0 ? "▲" : "▼"}${Math.abs(delta)}</span>`;
      }
      return `<li><span class="rank-num">${esc(t.rank)}</span>${teamLink("cfb", t)}<span class="muted small">${esc(t.record || "")}</span>${move}</li>`;
    })
    .join("")}</ol>`;
}

// ---------- Como funciona o college (aba College → Como funciona) ----------
// Regras conferidas em 21/12/2026 (CFP 2026-27, NCAA.com, collegefootballplayoff.com). Revisar todo ano: a partir de 2027-28 o CFP passa a ter 24 times.
function cfbGuideHTML() {
  const d = state.cfb;
  const nFBS = d.conferences.reduce((s, c) => s + c.teams.length, 0);
  const confRows = d.conferences.map((c) => {
    const tier = confRank(c) < 4 ? "Power 4" : String(c.abbr).toLowerCase() === "ind" ? "Independentes" : "Group of 6";
    return `<tr><td>${esc(confLabel(c))}</td><td>${tier}</td><td class="num">${c.teams.length}</td></tr>`;
  }).join("");
  const sec = (t, body, open = false) => `<details class="card guide" ${open ? "open" : ""}><summary><h3>${t}</h3></summary>${body}</details>`;
  return `
  <p class="lede">O college não tem uma liga única como a NFL. São centenas de universidades, separadas em níveis e agrupadas em conferências. Abaixo, do básico ao detalhe.</p>
  ${sec("1. Os níveis: FBS, FCS e o resto", `
    <p>A NCAA separa as universidades em divisões pelo tamanho do programa (bolsas, estádio, orçamento). Não existe promoção nem rebaixamento: a escola escolhe o nível e precisa cumprir as exigências dele.</p>
    <ul class="plain">
      <li><b>Division I FBS</b> (Football Bowl Subdivision): o nível mais alto, ${nFBS} times nesta temporada. É o que este site acompanha. Disputa o College Football Playoff (CFP) e os bowls.</li>
      <li><b>Division I FCS</b> (Football Championship Subdivision): cerca de 130 times, um degrau abaixo. Tem o próprio playoff de 24 times e a final em janeiro, em Nashville.</li>
      <li><b>Division II</b> e <b>Division III</b>: programas menores, cada um com o seu playoff. A D-III não dá bolsa esportiva.</li>
      <li>Fora da NCAA ainda existe a <b>NAIA</b>, com escolas pequenas.</li>
    </ul>
    <p>Times da FBS às vezes enfrentam times da FCS no começo da temporada (normalmente a FBS paga para o time menor ir jogar no estádio dela). Esses jogos contam no recorde, mas pesam pouco para o ranking.</p>`, true)}
  ${sec("2. E a Ivy League?", `
    <p>A <b>Ivy League</b> (Harvard, Yale, Princeton, Penn, Columbia, Cornell, Brown e Dartmouth) não é uma divisão, e sim uma <b>conferência da FCS</b>. É famosa pela história (o futebol americano universitário nasceu nesse meio no século 19) e pelo nível acadêmico, mas hoje o futebol dela é de segundo nível.</p>
    <p>As universidades da Ivy não dão bolsa esportiva. Durante décadas também se recusaram a jogar o playoff da FCS, e o campeão parava no fim da temporada regular. Desde 2025 o campeão da Ivy entra no playoff da FCS: em 2026 foi Harvard, que ganhou na 1ª rodada e caiu na 2ª.</p>`)}
  ${sec("3. Conferências: Power 4, Group of 6 e independentes", `
    <p>Dentro da FBS, os times se juntam em <b>conferências</b>, que funcionam como as divisões da NFL, só que bem maiores. Cada time joga uns 8 ou 9 jogos contra rivais da própria conferência e uns 3 ou 4 fora dela (os <i>non-conference games</i>).</p>
    <ul class="plain">
      <li><b>Power 4</b> (SEC, Big Ten, Big 12 e ACC): as conferências mais ricas e fortes. Quase todos os candidatos ao título saem daqui.</li>
      <li><b>Group of 6</b> (American, Mountain West, Pac-12, Sun Belt, MAC e Conference USA): as demais. Às vezes chamadas de "mid-majors". A Pac-12 era Power, mas perdeu quase todos os times em 2024 e foi remontada com escolas menores.</li>
      <li><b>Independentes</b>: times sem conferência no futebol. O mais importante é <b>Notre Dame</b>, que tem regra especial no playoff.</li>
    </ul>
    <div class="scroll"><table class="tbl guide-tbl"><thead><tr><th>Conferência</th><th>Grupo</th><th class="num">Times</th></tr></thead><tbody>${confRows}</tbody></table></div>`)}
  ${sec("4. Como funciona a classificação", `
    <p>A classificação de cada conferência é feita pelo <b>recorde dentro da conferência</b>, e não pelo recorde geral. Um time 10-2 que perdeu 2 jogos da conferência pode ficar atrás de um 9-3 que só perdeu fora dela.</p>
    <p>No começo de dezembro tem o <b>jogo do título da conferência</b> (<i>conference championship game</i>). Na maioria das conferências ele junta os 2 melhores da tabela. A Sun Belt ainda é dividida em Leste e Oeste, e a final é entre os campeões de cada lado. Cada conferência tem os próprios critérios de desempate (confronto direto, recorde contra adversários em comum, ranking, etc.).</p>
    <p>Como não dá para todo mundo jogar contra todo mundo, o college depende muito de <b>rankings</b> feitos por pessoas:</p>
    <ul class="plain">
      <li><b>AP Top 25</b>: votação de jornalistas, toda semana desde o começo da temporada.</li>
      <li><b>Coaches Poll</b>: votação de técnicos.</li>
      <li><b>Ranking do CFP</b>: feito por um comitê de seleção, sai às terças a partir do começo de novembro. <b>É o único que vale para o playoff.</b> O comitê olha recorde, força dos adversários (SOS), confrontos diretos, resultados contra adversários em comum e se o time é campeão da conferência.</li>
    </ul>`)}
  ${sec("5. O playoff (CFP) e o campeão nacional", `
    <p>O campeão nacional da FBS é quem vence o <b>College Football Playoff</b>. Em 2026-27 são <b>12 times</b>:</p>
    <ul class="plain">
      <li>Vagas automáticas: os <b>campeões da SEC, Big Ten, Big 12 e ACC</b>, mais o <b>melhor time do Group of 6</b> no ranking (não precisa ser campeão da própria conferência).</li>
      <li><b>Notre Dame</b> entra direto se terminar entre os 12 primeiros do ranking.</li>
      <li>As outras vagas (7, ou 6 se Notre Dame entrar) vão para os mais bem colocados no ranking final, de qualquer conferência. Um time que perdeu a final da conferência ainda pode entrar.</li>
      <li>Os seeds seguem o ranking final do comitê. Os <b>seeds 1 a 4 folgam</b> na 1ª rodada, sejam campeões de conferência ou não. Um classificado automático que estiver fora do top 12 entra como seed mais baixo. A chave não é rearrumada depois.</li>
    </ul>
    <div class="scroll"><table class="tbl guide-tbl"><thead><tr><th>Fase</th><th>Como é</th><th>Quando</th></tr></thead><tbody>
      <tr><td>Selection Day</td><td>Sai o ranking final e a chave</td><td>domingo depois das finais de conferência (6/12/2026)</td></tr>
      <tr><td>1ª rodada</td><td>5×12, 6×11, 7×10, 8×9 no estádio do seed mais alto</td><td>18 e 19/12/2026</td></tr>
      <tr><td>Quartas</td><td>Fiesta, Cotton, Peach e Rose Bowl; os seeds 1-4 entram aqui</td><td>30/12/2026 e 1/1/2027</td></tr>
      <tr><td>Semifinais</td><td>Orange Bowl e Sugar Bowl</td><td>14 e 15/1/2027</td></tr>
      <tr><td>Final</td><td>CFP National Championship, Allegiant Stadium (Las Vegas)</td><td>25/1/2027</td></tr>
    </tbody></table></div>
    <p>Os 6 bowls mais tradicionais (Rose, Sugar, Orange, Cotton, Fiesta e Peach) fazem rodízio entre quartas e semifinais a cada ano. A partir de 2027-28 o playoff passa a ter <b>24 times</b>, com os 8 primeiros folgando na 1ª rodada.</p>
    <p><a href="#/cfb/playoffs">Ver a chave e as chances de cada time no Playoff College ›</a></p>`)}
  ${sec("6. Os bowls", `
    <p>Os <b>bowls</b> são jogos avulsos de fim de temporada, entre meados de dezembro e o começo de janeiro. São mais de 40 por ano, com nome de patrocinador e cidade-sede fixa. Fora os que fazem parte do playoff, <b>eles não valem título</b>: são uma recompensa pela temporada, uma viagem para os jogadores e dinheiro extra para as escolas.</p>
    <ul class="plain">
      <li>Para jogar um bowl o time precisa, em regra, de <b>6 vitórias</b> (campanha 6-6 ou melhor). Se faltar time, entram alguns 5-7 com melhor desempenho acadêmico.</li>
      <li>Cada bowl tem acordo com conferências (<i>tie-ins</i>): por exemplo, um bowl pega o 3º colocado da SEC contra o 4º da Big Ten. Por isso os confrontos costumam misturar conferências.</li>
      <li>Muitos jogadores que vão para o draft da NFL não jogam o bowl (os <i>opt-outs</i>), e o transfer portal abre nessa época. Então o time que entra em campo às vezes é bem diferente do da temporada.</li>
    </ul>
    <p><a href="#/cfb/bowls">Ver todos os bowls desta temporada ›</a></p>`)}
  ${sec("7. Calendário da temporada", `
    <ul class="plain">
      <li><b>Fim de agosto a fim de novembro</b>: 12 jogos da temporada regular. A última semana é a "rivalry week", com os clássicos (Ohio State × Michigan, Alabama × Auburn, etc.).</li>
      <li><b>Primeiro fim de semana de dezembro</b>: finais de conferência. No dia seguinte, Selection Day.</li>
      <li><b>Meados de dezembro</b>: Army × Navy, sempre sozinho no calendário, e o começo dos bowls e do playoff.</li>
      <li><b>Janeiro</b>: semifinais e final do CFP.</li>
      <li><b>Abril</b>: draft da NFL, para onde vão os melhores jogadores.</li>
    </ul>`)}`;
}

function renderCFBRankings() {
  const d = state.cfb;
  const rk = d.rankings[state.cfbRank] || d.rankings.cfp || d.rankings.ap;
  app.innerHTML = `<div class="seg fill">${[["cfp", "CFP"], ["ap", "AP"], ["usa", "Coaches"]].map(([k, name]) => `<button data-r="${k}" class="${state.cfbRank === k ? "on" : ""}">${name}</button>`).join("")}</div>
    <div class="card"><p class="muted small">${esc(rk?.headline || "")}</p>${rankList(rk)}</div>`;
  app.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => { state.cfbRank = b.dataset.r; renderCFBRankings(); }));
}

function renderCFB(sub) {
  const d = state.cfb;
  if (sub === "rankings") { renderCFBRankings(); return; }
  if (sub === "como-funciona") { app.innerHTML = `<h1>Como funciona o college</h1>${cfbGuideHTML()}`; return; }
  if (sub === "bowls") { app.innerHTML = `${cfbPostTabs("bowls")}<div class="card">${bowlList()}</div>`; paintNotices(); return; }
  if (!state.cfbConf) {
    const preferred = d.conferences.find((c) => /Southeastern/.test(c.name));
    state.cfbConf = (preferred || d.conferences[0]).name;
  }
  const conf = d.conferences.find((c) => c.name === state.cfbConf) || d.conferences[0];
  const ranks = {};
  (d.rankings.cfp || d.rankings.ap || { teams: [] }).teams.forEach((t) => (ranks[t.id] = t.rank));
  const confTeams = conf.teams.map((t) => ({ ...t, short: ranks[t.id] ? `${ranks[t.id]} ${t.short}` : t.short }));
  app.innerHTML = `<div class="card">
      <select id="conf-sel" aria-label="Conferência">${d.conferences.map((c) => `<option value="${esc(c.name)}" ${c.name === conf.name ? "selected" : ""}>${esc(confLabel(c))}</option>`).join("")}</select> ${followHTML(confKey(conf))}
      ${panelHTML(confKey(conf))}
      <div style="margin-top:10px">${standingsTable("cfb", confTeams, { conf: true })}</div>
    </div>`;
  document.getElementById("conf-sel").addEventListener("change", (e) => { state.cfbConf = e.target.value; renderCFB(); });
  paintNotices();
}
