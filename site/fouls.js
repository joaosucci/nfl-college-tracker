"use strict";
// Faltas no texto das jogadas: o nome vira um botão que abre a explicação da página Regras (PENALTIES, em rules.js).

// [como a ESPN escreve, título em inglês na página Regras]. Com dois títulos (ataque, defesa), decide pelo time que fez a falta.
// O mais específico vem antes: "Defensive Offside" antes de "Offside".
const FOULS = [
  ["Offensive Holding", "Offensive holding"],
  ["Defensive Holding", "Defensive holding"],
  ["Holding", "Offensive holding", "Defensive holding"],
  ["Defensive Pass Interference", "Defensive pass interference (DPI)"],
  ["Offensive Pass Interference", "Offensive pass interference (OPI)"],
  ["Pass Interference", "Offensive pass interference (OPI)", "Defensive pass interference (DPI)"],
  ["False Start", "False start"],
  ["(?:Defensive |Offensive )?Offsides?|Neutral Zone Infraction", "Offside / Neutral zone infraction"],
  ["Illegal Block Above the Waist|Illegal Block in (?:the )?Back", "Illegal block in the back"],
  ["Unnecessary Roughness", "Unnecessary roughness"],
  ["Roughing the Passer", "Roughing the passer"],
  ["Delay of Game", "Delay of game"],
  ["Illegal Formation", "Illegal formation"],
  ["Illegal Use of (?:the )?Hands", "Illegal use of hands"],
  ["Encroachment", "Encroachment"],
  ["Face ?mask", "Face mask"],
  ["Illegal Contact", "Illegal contact"],
  ["Intentional Grounding", "Intentional grounding"],
  ["Unsportsmanlike Conduct", "Unsportsmanlike conduct"],
  ["Taunting", "Taunting"],
  ["Illegal Shift", "Illegal shift"],
  ["Illegal Motion", "Illegal motion"],
  ["Ineligible Downfield Kick", "Ineligible downfield kick"],
  ["Ineligible Downfield(?: on)? Pass|Ineligible (?:Man|Player|Receiver) Downfield", "Ineligible man downfield"],
  ["(?:Defensive |Offensive )?Too Many (?:Men|Players)(?: on (?:the )?Field)?", "Too many men on the field"],
  ["Horse[ -]Collar(?: Tackle)?", "Horse-collar tackle"],
  ["Hip[ -]Drop(?: Tackle)?", "Hip-drop tackle"],
  ["Tripping", "Tripping"],
  ["Lowering the Head(?: to (?:Initiate|Make) Contact)?|(?:Illegal )?Use of Helmet", "Use of helmet / Lowering the head"],
  ["Targeting", "Targeting"],
  ["Personal Foul", "Personal foul"],
  ["Kickoff Short of Landing Zone", "Kickoff short of landing zone"],
  ["Kickoff Out of Bounds", "Kickoff out of bounds"],
  ["Roughing the (?:Kicker|Punter)", "Roughing the kicker / punter"],
  ["Running into the (?:Kicker|Punter)", "Running into the kicker"],
  ["Chop Block", "Chop block"],
  ["Clipping|Low Block|(?:Illegal )?Block Below (?:the )?Waist", "Clipping / Low block"],
  ["(?:Fair|Kick) Catch Interference|Interference with Opportunity to Catch", "Kick catch interference"],
  ["Illegal Forward Pass", "Illegal forward pass"],
  ["Leverage|Leaping", "Leverage / Leaping"],
  ["Illegal Substitution", "Illegal substitution"],
  ["Illegal Bat(?:ting)?|Illegal Kick(?:ing)?", "Illegal bat / Illegal kick"],
  ["Palpably Unfair Act", "Palpably unfair act"],
  ["Illegal Blindside Block|Blindside Block", "Blindside block"],
  ["Illegal Double-Team Block", "Illegal double-team block"],
  ["Illegal Touch(?:ing)?[ -](?:of )?(?:Free )?(?:Kick|Pass)|Illegal Touching", "Illegal touching"],
  ["Player Out of Bounds on Kick", "Player out of bounds on kick"],
  ["Illegal Snap", "Illegal snap"],
  ["Disconcerting Signals", "Disconcerting signals"],
];
const FOUL_RE = new RegExp(`\\b(?:${FOULS.map(([re]) => `(${re})`).join("|")})\\b`, "gi");

// time que fez a falta: a sigla vem logo antes do nome ("PENALTY Mo St Holding")
function foulSide(ctx, before) {
  const m = before.match(/([A-Z][A-Za-z&]*(?: St)?)\s+$/);
  return m ? pfSide(ctx, m[1]) || pfSide(ctx, m[1].toUpperCase().replace(/ /g, "")) : null;
}
// o college escreve só "Holding" e "Pass Interference", sem dizer se foi do ataque ou da defesa
function foulTitles([, off, def], p, ctx, before, after) {
  if (!def) return [off];
  const own = after.split(/declined|offsetting|PENALTY/i)[0]; // só o que se refere a esta falta
  if (/1ST DOWN/i.test(own)) return [def]; // só a da defesa dá first down
  if (/^[^,]*?\d+ yards?\b/.test(own)) return [off]; // aplicada sem first down: do ataque, ou de quem bloqueava num retorno
  const side = foulSide(ctx, before), offId = String(p.start?.team?.id || "");
  if (!side || !offId) return [off, def];
  return [ctx[side].id === offId ? off : def];
}
// faltas citadas depois da palavra "penalty", com a posição de cada uma no texto
function foulsIn(text, p, ctx) {
  const from = text.search(/penalty/i);
  if (from < 0) return [];
  return [...text.slice(from).matchAll(FOUL_RE)].map((m) => {
    const at = from + m.index;
    return { at, name: m[0], titles: foulTitles(FOULS[m.slice(1).findIndex((x) => x != null)], p, ctx, text.slice(from, at), text.slice(at)) };
  });
}
const foulBtn = (f, lg) => `<button type="button" class="foul" data-foul="${esc(f.titles.join("|"))}" data-foul-lg="${lg}" aria-haspopup="dialog">${esc(f.name)}</button>`;
function foulHTML(p, ctx) {
  const text = String(p?.text || "");
  let out = "", i = 0;
  for (const f of foulsIn(text, p, ctx)) { out += esc(text.slice(i, f.at)) + foulBtn(f, ctx.lg); i = f.at + f.name.length; }
  return out + esc(text.slice(i));
}

function foulCard(title, lg) {
  const cfb = lg === "cfb" && CFB_DIFF.find((x) => x[2] === title);
  const item = PENALTIES.flatMap((g) => g.items).find((x) => x[1] === title);
  const yards = (cfb && cfb[3]) || item?.[2];
  return { title: item ? title : cfb?.[0] || title, body: `${yards ? `<div class="pen-yds">${yards}</div>` : ""}${item ? `<p>${item[3]}</p>` : ""}${cfb && !cfb[3] ? `<p>${cfb[1]}</p>` : ""}` };
}
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("[data-foul]");
  if (!b) return;
  const cards = b.dataset.foul.split("|").map((t) => foulCard(t, b.dataset.foulLg));
  openSheet(cards.length > 1 ? esc(b.textContent) : cards[0].title,
    `<div class="pen foul-info">${cards.map((c) => (cards.length > 1 ? `<h3>${c.title}</h3>` : "") + c.body).join("")}</div>`,
    '<a class="btn" href="#/regras/faltas">Todas as faltas</a>');
});
