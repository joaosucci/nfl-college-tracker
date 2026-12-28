"use strict";
// Aba "Regras": faltas, formações de ataque e defesa, coberturas e rotas.
// Conteúdo fixo (não depende da ESPN). Os desenhos são SVG feitos aqui mesmo.

// ------------------------------------------------------------------ desenho
// Campo com 100 de largura. Linha de scrimmage em y = LOS. Ataque abaixo, defesa acima.
const LOS = 50;
function diagram({ off = [], def = [], zones = [], routes = [], h = 80, y0 = 0, los = LOS, ball = true }) {
  const z = zones
    .map((r) => `<rect class="dg-zone ${r.c || ""}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="2"/>${r.t ? `<text class="dg-zt" x="${r.x + r.w / 2}" y="${r.y + r.h / 2 + 1}">${r.t}</text>` : ""}`)
    .join("");
  const rt = routes
    .map((r) => `<path class="dg-route ${r.c || ""}" d="${r.d}" marker-end="url(#arr)"/>${r.t ? `<text class="dg-rt" x="${r.tx}" y="${r.ty}">${r.t}</text>` : ""}`)
    .join("");
  const o = off.map(([t, x, y]) => `<g class="dg-o"><circle cx="${x}" cy="${y}" r="2.9"/><text x="${x}" y="${y + 1}">${t}</text></g>`).join("");
  const d = def.map(([t, x, y]) => `<g class="dg-d"><circle cx="${x}" cy="${y}" r="2.9"/><text x="${x}" y="${y + 1}">${t}</text></g>`).join("");
  // linhas a cada 5 jardas (≈ 13,5 unidades) a partir da linha de scrimmage
  const lines = [-6, -5, -4, -3, -2, -1, 1, 2].map((k) => los + k * 13.5).filter((y) => y > y0 && y < h).map((y) => `<line class="dg-yard" x1="0" x2="100" y1="${y}" y2="${y}"/>`).join("");
  return `<svg class="dg" viewBox="0 ${y0} 100 ${h - y0}" role="img" aria-hidden="true">
    <defs><marker id="arr" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="dg-arrow"/></marker></defs>
    ${lines}<line class="dg-los" x1="0" x2="100" y1="${los}" y2="${los}"/>${z}${rt}${ball ? `<ellipse class="dg-ball" cx="50" cy="${los + 0.2}" rx="1.3" ry="0.9"/>` : ""}${o}${d}</svg>`;
}
const OL = [["T", 38, 53], ["G", 44, 53], ["C", 50, 53], ["G", 56, 53], ["T", 62, 53]];
const OL_MINI = OL.map(([t, x, y]) => [t, x, y]);

// ------------------------------------------------------------------ faltas
// Ordem aproximada pela frequência numa temporada típica da NFL (holding e false start lideram todo ano).
const PENALTIES = [
  { tier: "Acontecem em quase todo jogo", items: [
    ["Holding ofensivo", "Offensive holding", "10 jardas", "Um jogador do ataque agarra ou puxa o defensor para impedir que ele chegue ao QB ou ao corredor. É a falta mais marcada da NFL."],
    ["False start", "False start", "5 jardas", "Um jogador do ataque que já estava parado na posição se mexe antes do snap. Bola morta, a jogada nem começa."],
    ["Interferência de passe defensiva", "Defensive pass interference (DPI)", "Bola no local da falta + automatic first down", "O defensor atrapalha o recebedor (empurra, segura, puxa o braço) antes de a bola chegar, quando o passe é pegável. Na NFL pode valer 40, 50 jardas de uma vez."],
    ["Holding defensivo", "Defensive holding", "5 jardas + automatic first down", "O defensor segura um recebedor ou bloqueador em jogada de passe, antes de a bola ser lançada."],
    ["Impedimento / zona neutra", "Offside / Neutral zone infraction", "5 jardas", "Um defensor está além da linha da bola no snap, ou avança e faz um jogador do ataque se mexer."],
    ["Bloqueio pelas costas", "Illegal block in the back", "10 jardas", "Bloqueio por trás, acima da cintura. Muito comum em retornos de punt e kickoff."],
    ["Conduta violenta desnecessária", "Unnecessary roughness", "15 jardas", "Contato excessivo: pancada depois do apito, golpe em jogador já fora da jogada, empurrão fora do campo."],
  ] },
  { tier: "Frequentes", items: [
    ["Roughing the passer", "Roughing the passer", "15 jardas + automatic first down", "Pancada no QB depois de ele soltar a bola, na cabeça ou nos joelhos, ou derrubar com o peso do corpo em cima."],
    ["Atraso de jogo", "Delay of game", "5 jardas", "O ataque não dá o snap antes de o relógio de jogada (40 s na NFL) zerar."],
    ["Formação ilegal", "Illegal formation", "5 jardas", "Menos de 7 jogadores na linha, ou recebedor mal posicionado (por exemplo, cobrindo o tight end, que vira inelegível)."],
    ["Interferência de passe ofensiva", "Offensive pass interference (OPI)", "10 jardas", "O recebedor empurra o defensor para abrir espaço antes de a bola chegar."],
    ["Uso ilegal das mãos", "Illegal use of hands", "Ataque: 10 jardas · Defesa: 5 + automatic first down", "Mão no rosto ou no capacete do adversário."],
    ["Encroachment", "Encroachment", "5 jardas", "O defensor cruza a linha e encosta em alguém do ataque antes do snap."],
    ["Face mask", "Face mask", "15 jardas", "Agarrar e puxar a grade do capacete do adversário."],
    ["Contato ilegal", "Illegal contact", "5 jardas + automatic first down", "Na NFL, o defensor não pode encostar no recebedor depois de 5 jardas da linha, antes de o passe ser lançado."],
    ["Intentional grounding", "Intentional grounding", "Loss of down + bola no local (ou 10 jardas)", "O QB, pressionado e dentro do pocket, joga a bola fora para evitar o sack, sem recebedor perto."],
  ] },
  { tier: "Ocasionais", items: [
    ["Conduta antidesportiva", "Unsportsmanlike conduct", "15 jardas", "Provocação, xingamento, tirar o capacete em campo, comemoração exagerada. Duas no mesmo jogo expulsam o jogador."],
    ["Taunting", "Taunting", "15 jardas", "Provocar o adversário de forma direta (apontar, falar na cara). É um tipo de conduta antidesportiva."],
    ["Shift ilegal", "Illegal shift", "5 jardas", "Dois ou mais jogadores do ataque se mexem ao mesmo tempo e não ficam parados por 1 segundo antes do snap."],
    ["Movimento ilegal", "Illegal motion", "5 jardas", "Um jogador em movimento antes do snap vai em direção à linha da bola."],
    ["Recebedor inelegível adiantado", "Ineligible man downfield", "5 jardas", "Um lineman ofensivo avança mais de 1 jarda (NFL) além da linha num passe que cruza a linha."],
    ["Jogadores demais em campo", "Too many men on the field", "5 jardas", "12 ou mais jogadores no snap. Às vezes é marcado só por ter 12 no huddle."],
    ["Horse collar", "Horse-collar tackle", "15 jardas", "Derrubar o adversário puxando por dentro da gola das ombreiras, por trás."],
    ["Rasteira", "Tripping", "15 jardas", "Usar a perna para derrubar o adversário."],
    ["Abaixar a cabeça no contato", "Use of helmet / Lowering the head", "15 jardas", "Iniciar contato com o topo do capacete."],
    ["Hip-drop tackle", "Hip-drop tackle", "15 jardas + automatic first down", "Segurar o adversário, girar o quadril e cair com o peso do corpo sobre as pernas dele. Proibido na NFL desde 2024."],
    ["Kickoff curto demais", "Kickoff short of landing zone", "Bola na jarda 40 de quem recebe", "O kickoff cai antes da landing zone, a área entre a jarda 20 e a end zone. Só existe na NFL."],
    ["Kickoff para fora", "Kickoff out of bounds", "Bola na jarda 40 de quem recebe", "O kickoff sai pela lateral sem que ninguém do time que recebe toque na bola."],
    ["Personal foul", "Personal foul", "15 jardas", "Nome geral das faltas violentas ou perigosas. No college, o texto da jogada muitas vezes não diz qual delas foi."],
  ] },
  { tier: "Raras", items: [
    ["Running into the kicker", "Running into the kicker", "5 jardas", "Esbarrar no kicker ou no punter depois do chute, sem a violência do roughing the kicker."],
    ["Bloqueio no ponto cego", "Blindside block", "15 jardas", "Bloqueio forte, com o ombro, o antebraço ou o capacete, de um jogador que vem na direção da própria end zone."],
    ["Bloqueio duplo ilegal", "Illegal double-team block", "15 jardas", "No kickoff, dois jogadores de quem recebe bloqueiam juntos o mesmo adversário numa situação proibida."],
    ["Toque ilegal", "Illegal touching", "5 jardas", "Tocar na bola sem poder: um recebedor inelegível ou que saiu do campo antes do passe, ou alguém do time que chutou antes da hora."],
    ["Sair do campo no chute", "Player out of bounds on kick", "5 jardas", "Quem cobre o punt ou o kickoff sai do campo por conta própria."],
    ["Linha adiantada no chute", "Ineligible downfield kick", "5 jardas", "Um jogador da linha avança antes de o punt ser chutado."],
    ["Snap ilegal", "Illegal snap", "5 jardas", "O center move a bola de forma irregular antes ou durante o snap."],
    ["Atrapalhar a contagem", "Disconcerting signals", "15 jardas", "A defesa grita ou imita a contagem do ataque para provocar um erro."],
    ["Roughing the kicker", "Roughing the kicker / punter", "15 jardas + automatic first down", "Derrubar o kicker ou punter depois do chute. Se for só um esbarrão é \"running into the kicker\": 5 jardas."],
    ["Chop block", "Chop block", "15 jardas", "Um jogador bloqueia o defensor no alto e outro, ao mesmo tempo, abaixo da cintura."],
    ["Bloqueio baixo / clipping", "Clipping / Low block", "15 jardas", "Bloqueio por trás abaixo da cintura, ou bloqueio baixo em situações proibidas (retornos)."],
    ["Interferência no fair catch", "Kick catch interference", "15 jardas", "Atrapalhar o retornador que está tentando pegar o punt ou pediu fair catch."],
    ["Passe para frente ilegal", "Illegal forward pass", "5 jardas + loss of down", "Passe para frente lançado depois de cruzar a linha de scrimmage, ou um segundo passe para frente na mesma jogada."],
    ["Alavanca / salto", "Leverage / Leaping", "15 jardas", "No chute de field goal, subir em cima de companheiros ou adversários para bloquear."],
    ["Substituição ilegal", "Illegal substitution", "5 jardas", "Jogador que entra e sai sem respeitar as regras de troca (por exemplo, sai pelo lado errado durante a jogada)."],
    ["Bater na bola / chutar a bola", "Illegal bat / Illegal kick", "10 jardas", "Dar um tapa ou chutar a bola solta de propósito."],
    ["Ato claramente injusto", "Palpably unfair act", "O árbitro decide (pode dar até o touchdown)", "Algo absurdo, como um jogador do banco entrar em campo para derrubar quem está correndo para o touchdown."],
  ] },
];
// [o que muda, explicação, título em PENALTIES, punição no college]: os dois últimos servem à explicação aberta na jogada (fouls.js)
const CFB_DIFF = [
  ["Targeting", "Golpe com a coroa do capacete, ou em jogador indefeso na cabeça e pescoço. 15 jardas e o jogador é expulso. Na segunda vez na temporada, perde também o 1º tempo do jogo seguinte; da terceira em diante, o jogo seguinte inteiro. Sempre revisado no vídeo.", "Targeting"],
  ["Interferência de passe defensiva", "No college vale no máximo 15 jardas (ou o local da falta, se for menos) + automatic first down. Na NFL é sempre no local, sem limite.", "Defensive pass interference (DPI)", "Até 15 jardas + automatic first down"],
  ["Holding defensivo", "No college são 10 jardas + automatic first down; na NFL, 5.", "Defensive holding", "10 jardas + automatic first down"],
  ["Uso ilegal das mãos", "No college são 10 jardas também para a defesa.", "Illegal use of hands", "Ataque: 10 jardas · Defesa: 10 + automatic first down"],
  ["Intentional grounding", "No college a bola fica sempre no local de onde o QB lançou, com loss of down.", "Intentional grounding", "Loss of down + bola no local"],
  ["Kickoff para fora", "No college a bola vai para a jarda 35 de quem recebe; na NFL, para a 40.", "Kickoff out of bounds", "Bola na jarda 35 de quem recebe"],
  ["Toque ilegal no chute", "No college não há perda de jardas: a bola fica no local do toque.", "Illegal touching", "Passe: 5 jardas · Chute: bola no local"],
  ["Atrapalhar a contagem", "No college são 5 jardas; na NFL, 15.", "Disconcerting signals", "5 jardas"],
  ["Lineman adiantado", "No college o lineman pode avançar até 3 jardas num passe; na NFL só 1 jarda.", "Ineligible man downfield"],
  ["Contato ilegal", "No college não existe a regra das 5 jardas: o contato é permitido até o passe ser lançado, desde que não vire interferência ou holding.", "Illegal contact"],
  ["Recepção", "No college basta um pé dentro do campo para a recepção valer. Na NFL são dois pés."],
  ["Relógio de jogada", "No college são 40 s (ou 25 s após paradas). Desde 2023 o relógio segue rodando após uma first down, exceto nos últimos 2 minutos de cada tempo."],
  ["Prorrogação", "No college cada time ataca a partir da jarda 25 adversária, sem relógio. A partir da 3ª prorrogação são só tentativas de 2 pontos. Na NFL a prorrogação tem 10 minutos com relógio."],
];

// ------------------------------------------------------------------ formações de ataque
const PERSONNEL = [
  ["11", "1 RB, 1 TE, 3 WR", "O pacote mais usado da NFL. Bom para passe e corrida."],
  ["12", "1 RB, 2 TE, 2 WR", "Mais força para correr sem perder o passe."],
  ["21", "2 RB (um é fullback), 1 TE, 2 WR", "Clássico do I-formation, corrida."],
  ["10", "1 RB, 0 TE, 4 WR", "Muito usado no college; espalha a defesa."],
  ["13 / 22 / 23", "3 TE, ou 2 RB e 2-3 TE", "Pacotes pesados de goal line e jarda curta."],
  ["00 / 01", "Nenhum RB, 4 ou 5 recebedores", "Formação empty, só passe."],
];
const OFF_FORMS = [
  { n: "Singleback (ou Ace)", p: "11 ou 12", d: "Um só running back, atrás do QB que recebe a bola embaixo do center. Formação equilibrada: dá para correr ou passar.",
    off: [...OL, ["QB", 50, 57], ["RB", 50, 66], ["TE", 68, 54], ["WR", 8, 53], ["WR", 80, 55], ["WR", 93, 53]] },
  { n: "I-Formation", p: "21", d: "Fullback e running back em fila atrás do QB, formando um \"I\". O fullback abre caminho para o RB. Formação de corrida por excelência.",
    off: [...OL, ["QB", 50, 57], ["FB", 50, 62], ["RB", 50, 68], ["TE", 68, 54], ["WR", 8, 53], ["WR", 92, 55]] },
  { n: "Shotgun", p: "11 / 10", d: "O QB fica 5 a 7 jardas atrás do center e recebe a bola no ar. Ganha tempo para ler a defesa e lançar. É a formação mais usada hoje.",
    off: [...OL, ["QB", 50, 63], ["RB", 44, 63], ["TE", 68, 54], ["WR", 8, 53], ["WR", 80, 55], ["WR", 93, 53]] },
  { n: "Pistol", p: "11", d: "Meio-termo: o QB fica 3 a 4 jardas atrás do center e o RB logo atrás dele. Permite correr para os dois lados e esconder quem vai receber a bola.",
    off: [...OL, ["QB", 50, 60], ["RB", 50, 67], ["TE", 68, 54], ["WR", 8, 53], ["WR", 80, 55], ["WR", 93, 53]] },
  { n: "Trips (3x1)", p: "11", d: "Três recebedores de um lado e um sozinho do outro. Força a defesa a escolher: proteger o lado de três ou deixar o recebedor isolado em man coverage.",
    off: [...OL, ["QB", 50, 63], ["RB", 44, 63], ["TE", 68, 54], ["WR", 80, 55], ["WR", 93, 53], ["WR", 8, 53]] },
  { n: "Spread (2x2)", p: "10", d: "Quatro recebedores, dois de cada lado, QB em shotgun. Abre o campo e tira gente do meio. Base dos ataques do college.",
    off: [...OL, ["QB", 50, 63], ["RB", 56, 63], ["WR", 8, 53], ["WR", 22, 55], ["WR", 78, 55], ["WR", 92, 53]] },
  { n: "Empty", p: "00 / 01 / 10", d: "Ninguém no backfield além do QB: cinco recebedores espalhados. Só passe, e o QB precisa soltar rápido porque a proteção tem só 5.",
    off: [...OL, ["QB", 50, 63], ["WR", 8, 53], ["WR", 20, 55], ["TE", 68, 54], ["WR", 80, 55], ["WR", 92, 53]] },
  { n: "Bunch", p: "11", d: "Três recebedores juntinhos, em triângulo. Dificulta a man coverage: um cruza na frente do outro e \"pica\" o defensor.",
    off: [...OL, ["QB", 50, 63], ["RB", 44, 63], ["WR", 8, 53], ["TE", 70, 54], ["WR", 74, 58], ["WR", 78, 54]] },
  { n: "Pro Set (Split backs)", p: "21", d: "Dois backs lado a lado atrás do QB. Formação antiga, boa para proteção e play-action.",
    off: [...OL, ["QB", 50, 57], ["RB", 42, 64], ["FB", 58, 64], ["TE", 68, 54], ["WR", 8, 53], ["WR", 92, 53]] },
  { n: "Goal line / Jumbo", p: "22 / 23", d: "Todo mundo grudado na linha: três tight ends, fullback e running back. Usada para ganhar 1 jarda ou fazer touchdown da jarda 1.",
    off: [...OL, ["QB", 50, 57], ["FB", 50, 62], ["RB", 50, 68], ["TE", 32, 54], ["TE", 68, 54], ["TE", 73, 57]] },
  { n: "Wildcat", p: "variável", d: "O snap vai direto para o running back. O QB fica aberto como recebedor (ou sai de campo). Cria um bloqueador a mais na corrida.",
    off: [...OL, ["RB", 50, 62], ["RB", 43, 62], ["TE", 68, 54], ["WR", 8, 53], ["WR", 80, 55], ["QB", 93, 53]] },
];

// ------------------------------------------------------------------ formações de defesa
const DL4 = [["DE", 34, 47], ["DT", 45, 47], ["DT", 55, 47], ["DE", 66, 47]];
const DEF_FORMS = [
  { n: "4-3", d: "4 defensive linemen e 3 linebackers. Base clássica, sólida contra a corrida. Os 4 da linha pressionam o QB sem precisar de blitz.",
    def: [...DL4, ["LB", 38, 40], ["LB", 50, 38], ["LB", 62, 40], ["CB", 8, 45], ["CB", 92, 45], ["S", 36, 26], ["S", 64, 26]] },
  { n: "3-4", d: "3 defensive linemen e 4 linebackers. Os dois linebackers de fora (OLB) costumam ser os grandes pass rushers. O ataque nunca sabe qual dos 4 vai atacar o QB.",
    def: [["DE", 40, 47], ["NT", 50, 47], ["DE", 60, 47], ["OLB", 30, 45], ["ILB", 44, 39], ["ILB", 56, 39], ["OLB", 70, 45], ["CB", 8, 45], ["CB", 92, 45], ["S", 36, 26], ["S", 64, 26]] },
  { n: "Nickel (4-2-5)", d: "Troca um linebacker por um quinto defensive back (o nickel, que marca o slot). Hoje é a defesa mais usada da NFL, porque quase todo ataque joga com 3 WR.",
    def: [...DL4, ["LB", 44, 39], ["LB", 56, 39], ["CB", 8, 45], ["NB", 80, 43], ["CB", 92, 45], ["S", 36, 26], ["S", 64, 26]] },
  { n: "Dime (4-1-6)", d: "Seis defensive backs e um só linebacker. Para situações óbvias de passe, como 3rd and long.",
    def: [...DL4, ["LB", 50, 38], ["CB", 8, 45], ["DB", 22, 42], ["NB", 80, 43], ["CB", 92, 45], ["S", 36, 24], ["S", 64, 24]] },
  { n: "3-3-5 (Stack)", d: "3 de linha, 3 linebackers empilhados atrás deles e 5 defensive backs. Comum no college contra ataques spread.",
    def: [["DE", 40, 47], ["NT", 50, 47], ["DE", 60, 47], ["LB", 40, 39], ["LB", 50, 39], ["LB", 60, 39], ["CB", 8, 45], ["NB", 80, 43], ["CB", 92, 45], ["S", 36, 24], ["S", 64, 24]] },
  { n: "46", d: "Criada pelo Bears de 1985. Oito homens perto da linha, com o strong safety jogando como linebacker. Muita pressão, um só safety lá atrás.",
    def: [["DE", 32, 47], ["DT", 44, 47], ["NT", 50, 47], ["DE", 60, 47], ["LB", 26, 45], ["LB", 40, 39], ["SS", 50, 39], ["LB", 60, 39], ["CB", 8, 45], ["CB", 92, 45], ["FS", 50, 22]] },
  { n: "Goal line (6-2 / 5-3)", d: "Todo mundo na linha para parar a corrida curta perto do próprio end zone.",
    def: [["DL", 30, 47], ["DL", 38, 47], ["DL", 46, 47], ["DL", 54, 47], ["DL", 62, 47], ["DL", 70, 47], ["LB", 40, 41], ["LB", 60, 41], ["CB", 14, 45], ["CB", 86, 45], ["S", 50, 36]] },
];
const BASE_DEF = [...DL4, ["LB", 44, 40], ["LB", 56, 40], ["CB", 8, 45], ["NB", 80, 43], ["CB", 92, 45]];
const COVERAGES = [
  { n: "Cover 0", d: "Todo mundo em man coverage e ninguém lá atrás. Sobra gente para blitz. Se um recebedor ganhar do marcador, é touchdown.",
    zones: [], def: [...BASE_DEF, ["S", 36, 38], ["S", 64, 38]], tag: "Man · blitz" },
  { n: "Cover 1", d: "Man coverage com um free safety no fundo do meio (o \"centerfielder\"). A outra peça fica de espião ou vem na blitz.",
    zones: [{ x: 25, y: 4, w: 50, h: 18, t: "fundo" }], def: [...BASE_DEF, ["S", 40, 36], ["FS", 50, 14]], tag: "Man + 1 deep" },
  { n: "Cover 2", d: "Dois safeties dividem o fundo do campo em duas metades. Os cornerbacks ficam com as underneath zones perto das laterais. Ponto fraco: o meio entre os safeties.",
    zones: [{ x: 2, y: 4, w: 47, h: 18, t: "1/2" }, { x: 51, y: 4, w: 47, h: 18, t: "1/2" }, { x: 2, y: 30, w: 18, h: 12, c: "u", t: "flat" }, { x: 80, y: 30, w: 18, h: 12, c: "u", t: "flat" }, { x: 22, y: 30, w: 56, h: 12, c: "u", t: "underneath" }],
    def: [...BASE_DEF, ["S", 26, 14], ["S", 74, 14]], tag: "Zone · 2 deep" },
  { n: "Tampa 2", d: "Cover 2 em que o linebacker do meio corre para o fundo e fecha o buraco entre os dois safeties. Ficou famosa no Buccaneers dos anos 2000.",
    zones: [{ x: 2, y: 4, w: 36, h: 18, t: "1/2" }, { x: 62, y: 4, w: 36, h: 18, t: "1/2" }, { x: 39, y: 14, w: 22, h: 14, c: "m", t: "MLB" }, { x: 2, y: 30, w: 18, h: 12, c: "u" }, { x: 80, y: 30, w: 18, h: 12, c: "u" }],
    def: [...BASE_DEF, ["S", 22, 14], ["S", 78, 14]], tag: "Zone · 2 deep + MLB" },
  { n: "Cover 3", d: "Fundo dividido em três terços (deep thirds): os dois cornerbacks e o free safety. Quatro defensores cuidam das underneath zones. Muito usada contra a corrida, porque o outro safety desce para a linha.",
    zones: [{ x: 2, y: 4, w: 31, h: 18, t: "1/3" }, { x: 34.5, y: 4, w: 31, h: 18, t: "1/3" }, { x: 67, y: 4, w: 31, h: 18, t: "1/3" }, { x: 2, y: 30, w: 96, h: 12, c: "u", t: "4 underneath" }],
    def: [...DL4, ["LB", 44, 40], ["LB", 56, 40], ["CB", 12, 30], ["NB", 80, 43], ["CB", 88, 30], ["SS", 30, 38], ["FS", 50, 14]], tag: "Zone · 3 deep" },
  { n: "Cover 4 (Quarters)", d: "Quatro defensores dividem o fundo em quartos. Protege muito bem contra passes longos e permite que os safeties ajudem na corrida.",
    zones: [{ x: 2, y: 4, w: 23, h: 18, t: "1/4" }, { x: 26, y: 4, w: 23, h: 18, t: "1/4" }, { x: 51, y: 4, w: 23, h: 18, t: "1/4" }, { x: 75, y: 4, w: 23, h: 18, t: "1/4" }],
    def: [...DL4, ["LB", 44, 40], ["LB", 56, 40], ["CB", 12, 32], ["NB", 80, 43], ["CB", 88, 32], ["S", 36, 22], ["S", 64, 22]], tag: "Zone · 4 deep" },
  { n: "Cover 6", d: "Mistura: um lado do campo joga Cover 4 (quartos) e o outro joga Cover 2 (metade). Costuma ser usada quando o ataque tem trips de um lado.",
    zones: [{ x: 2, y: 4, w: 47, h: 18, t: "1/2" }, { x: 51, y: 4, w: 23, h: 18, t: "1/4" }, { x: 75, y: 4, w: 23, h: 18, t: "1/4" }, { x: 2, y: 30, w: 18, h: 12, c: "u", t: "flat" }],
    def: [...DL4, ["LB", 44, 40], ["LB", 56, 40], ["CB", 8, 40], ["NB", 80, 43], ["CB", 88, 30], ["S", 26, 14], ["S", 64, 22]], tag: "Zone · half + quarters" },
  { n: "2-Man", d: "Dois safeties dividem o fundo e todos os outros jogam man por baixo, colados no recebedor. Ótima em 3rd down, porque o marcador pode ser agressivo sabendo que tem ajuda atrás.",
    zones: [{ x: 2, y: 4, w: 47, h: 18, t: "1/2" }, { x: 51, y: 4, w: 47, h: 18, t: "1/2" }], def: [...BASE_DEF, ["S", 26, 14], ["S", 74, 14]], tag: "Man + 2 deep" },
];

// ------------------------------------------------------------------ rotas
// O recebedor está do lado esquerdo do campo: "fora" = para a esquerda (lateral), "dentro" = para o meio.
const ROUTE_TREE = [
  ["0", "Hitch", "Corre 5 a 6 jardas, para e vira para o QB. Passe rápido contra marcador que está longe.", "M50 72 L50 56 L53 60"],
  ["1", "Flat", "Sai para a lateral quase em linha reta, logo atrás ou na linha de scrimmage.", "M50 72 L50 67 L18 63"],
  ["2", "Slant", "Dois ou três passos para frente e corta em diagonal para o meio. Rota rápida para ganhar o defensor por dentro.", "M50 72 L50 65 L78 46"],
  ["3", "Comeback", "Sobe fundo (12 a 15 jardas), para e volta em diagonal para a lateral. Exige timing perfeito entre QB e recebedor.", "M50 72 L50 32 L40 40"],
  ["4", "Curl", "Sobe 10 a 12 jardas, para e volta para dentro, de frente para o QB, num buraco da zone.", "M50 72 L50 36 L56 42"],
  ["5", "Out", "Sobe de 5 a 12 jardas e corta em 90° para a lateral. Bom para parar o relógio (sai de campo).", "M50 72 L50 46 L18 46"],
  ["6", "Dig (ou In)", "Sobe 10 a 15 jardas e corta em 90° para o meio do campo.", "M50 72 L50 42 L86 42"],
  ["7", "Corner", "Sobe 10 a 12 jardas e abre em diagonal para o canto do campo (a \"corner\" do end zone).", "M50 72 L50 44 L22 18"],
  ["8", "Post", "Sobe 10 a 12 jardas e corta em diagonal para o meio, em direção às traves (o \"post\"). Ataca o espaço entre os safeties.", "M50 72 L50 44 L78 16"],
  ["9", "Go / Fly / Streak", "Linha reta para o fundo, em velocidade. Passe longo, testa quem é mais rápido.", "M50 72 L50 8"],
];
const ROUTES_MORE = [
  ["Fade", "Variação do Go: o recebedor abre um pouco para a lateral e o QB coloca a bola por cima, perto da linha lateral. Muito usada perto do end zone.", "M50 72 Q44 40 30 10"],
  ["Seam", "Um Go que sai do slot ou do tight end, subindo pelo corredor entre os defensores em zone.", "M50 72 L52 30 L54 8"],
  ["Drag (ou Shallow)", "Cruza o campo raso, a 2 a 5 jardas, por baixo dos linebackers. Rota de segurança do QB.", "M50 72 L50 66 L90 64"],
  ["Stick", "Sobe 5 a 6 jardas e para, de frente para o QB, por dentro. Base de muitos conceitos de passe curto.", "M50 72 L50 58 L45 58"],
  ["Wheel", "Normalmente do running back: sai para a lateral como num flat e, de repente, sobe para o fundo.", "M50 76 Q30 76 26 64 L26 10"],
  ["Swing", "O running back sai do backfield em arco para a lateral e recebe atrás da linha.", "M58 76 Q36 80 18 68"],
  ["Angle (Texas)", "Do running back: sai para fora e corta de volta para dentro, por trás do linebacker.", "M50 76 L64 66 L50 50"],
  ["Bubble screen", "O recebedor dá um passo para trás e para fora e recebe atrás da linha, com bloqueadores na frente.", "M50 72 Q40 78 28 72"],
  ["Whip", "Parece um slant, mas o recebedor finca o pé e volta para fora.", "M50 72 L50 62 L62 57 L46 55"],
  ["Sluggo (slant and go)", "Finge o slant para atrair o defensor e sobe para o fundo. Rota de \"duplo movimento\".", "M50 72 L50 65 L58 59 L58 8"],
  ["Out and up", "Finge o out e sobe para o fundo. Pune o defensor que pula na rota curta.", "M50 72 L50 54 L40 54 L38 50 L38 8"],
];
const CONCEPTS = [
  ["Smash", "Hitch por fora + Corner por dentro. Contra Cover 2, o cornerback não consegue marcar os dois."],
  ["Flood (ou Sail)", "Três recebedores no mesmo lado em três alturas (flat, out médio e go). Sobrecarrega a zone."],
  ["Mesh", "Dois recebedores cruzando raso em direções opostas, quase encostando. Dificulta a man coverage."],
  ["Four Verticals", "Quatro recebedores sobem em linha reta. Ataca diretamente defesas de 2 ou 3 no fundo."],
  ["Levels", "Vários recebedores cortando para o meio em alturas diferentes (curto, médio, longo)."],
  ["Play-action", "O QB finge entregar a bola ao RB antes de lançar. Os linebackers sobem para a corrida e abrem espaço atrás."],
  ["RPO", "Run-pass option: o QB decide depois do snap se entrega para a corrida ou lança, olhando um defensor."],
];
const ROUTE_LEGEND = `<p class="small muted">Nos desenhos o recebedor está do lado esquerdo do campo: "fora" é para a lateral (esquerda) e "dentro" é para o meio (direita). A linha cheia é a linha de scrimmage.</p>`;


// ------------------------------------------------------------------ posições (ordem didática)
const POS_OFF = [
  ["QB", "Quarterback", "O cérebro do ataque. Recebe o snap, lê a defesa, lança os passes ou entrega a bola para a corrida. Costuma chamar a jogada no huddle."],
  ["C", "Center", "Fica no meio da offensive line e dá o snap. Também identifica a proteção (quem bloqueia quem) antes da jogada."],
  ["G", "Guard (LG / RG)", "Os dois ao lado do center. Abrem espaço no meio para a corrida e seguram a pressão por dentro."],
  ["T", "Tackle (LT / RT)", "Nas pontas da offensive line. O left tackle protege o lado cego de um QB destro, por isso costuma ser o mais valorizado da linha."],
  ["OL", "Offensive line", "Os cinco (C, 2 G, 2 T) juntos. Não podem receber passe e precisam proteger o QB e abrir caminho para o running back."],
  ["RB / HB", "Running back / Halfback", "O principal corredor. Também bloqueia na proteção e recebe passes curtos."],
  ["FB", "Fullback", "Running back mais pesado que vai na frente abrindo caminho. Hoje é raro na NFL."],
  ["TE", "Tight end", "Meio offensive lineman, meio recebedor: fica colado na linha, bloqueia e também sai para receber passes."],
  ["WR", "Wide receiver", "Recebedores abertos perto da lateral. O X fica na linha, o Z fica um passo atrás (off the line)."],
  ["Slot", "Slot receiver", "WR posicionado entre o tackle e o recebedor aberto. Faz rotas rápidas no meio do campo."],
];
const POS_DEF = [
  ["DL", "Defensive line", "Os jogadores na frente, de mão no chão. Param a corrida e pressionam o QB."],
  ["DT / NT", "Defensive tackle / Nose tackle", "Ocupam o meio da linha. O nose tackle fica bem em cima do center e segura dois bloqueadores."],
  ["DE / EDGE", "Defensive end / Edge rusher", "Nas pontas da linha. A função principal é o pass rush: chegar no QB pelo lado de fora. É quem mais faz sacks."],
  ["LB", "Linebacker", "Segunda linha da defesa. Faz tackles na corrida, cobre o meio no passe e às vezes vai na blitz."],
  ["MLB / MIKE", "Middle linebacker", "O linebacker do meio. Costuma ser quem recebe a chamada do coordenador e organiza a defesa."],
  ["OLB (SAM / WILL)", "Outside linebacker", "Os de fora. O SAM fica do lado do tight end (strong side) e o WILL do lado fraco (weak side). Na 3-4, os OLBs são pass rushers."],
  ["CB", "Cornerback", "Marcam os wide receivers perto das laterais. Precisam de velocidade e boa técnica em man coverage."],
  ["NB", "Nickelback / Slot corner", "O quinto defensive back, que marca o slot receiver. Entra no lugar de um linebacker."],
  ["S", "Safety", "A última linha. O free safety (FS) cuida do fundo do campo; o strong safety (SS) joga mais perto da linha e ajuda na corrida."],
  ["DB", "Defensive back", "Nome geral para cornerbacks e safeties (a secondary)."],
];
const POS_ST = [
  ["K", "Kicker", "Chuta field goals, extra points e kickoffs."],
  ["P", "Punter", "Chuta o punt no 4th down, quando o time desiste de converter."],
  ["LS", "Long snapper", "Especialista em dar o snap longo para o punter e para o holder no field goal."],
  ["H", "Holder", "Segura a bola no chão para o kicker no field goal (normalmente é o punter)."],
  ["KR / PR", "Kick returner / Punt returner", "Recebe o kickoff ou o punt e tenta avançar o máximo possível."],
  ["Gunner", "Gunner", "Corre na frente na cobertura do punt para derrubar o returner."],
];
const posTable = (list) => `<table class="pos-table"><tbody>${list.map(([a, n, d]) => `<tr><td class="l"><b>${a}</b></td><td class="l"><b>${n}</b><div class="muted small">${d}</div></td></tr>`).join("")}</tbody></table>`;
const posSection = (title, ...lists) => `<details class="card pos-sec"><summary><h3>${title}</h3></summary>${lists.join("")}</details>`;

// ------------------------------------------------------------------ guia de defesa: man, zone, blitz
const DEF_GUIDE = [
  { t: "Man coverage", d: "Cada defensor segue um recebedor específico para onde ele for. Funciona bem contra rotas curtas e com cornerbacks muito bons. Ponto fraco: se o recebedor ganhar do marcador, não tem ajuda, e o defensor fica de costas para o QB (não vê a bola sair).", sub: [
    ["Press man", "O cornerback fica colado no recebedor na linha e usa as mãos (jam) para atrapalhar a saída dele. Atrasa o timing da jogada."],
    ["Off man", "O cornerback começa 6 a 8 jardas longe do recebedor. Evita ser batido no fundo, mas cede passes curtos."],
    ["Trail technique", "O defensor marca por trás e por dentro do recebedor, contando com um safety lá atrás para proteger o fundo. Comum no 2-Man."],
    ["Bracket", "Dois defensores marcam o mesmo recebedor, um por dentro e um por fora (ou um por baixo e um por cima). Usado contra o melhor recebedor do adversário."],
    ["Banjo / switch", "Dois defensores trocam de marcação quando os recebedores se cruzam, para não ficar presos em picks."],
    ["Robber", "No Cover 1, o safety que sobra fica no meio do campo, raso, lendo os olhos do QB para interceptar rotas como dig e crossing."],
    ["Spy", "Um defensor (geralmente linebacker) fica só vigiando um QB que corre bem, pronto para derrubar se ele sair do pocket."],
  ] },
  { t: "Zone coverage", d: "Cada defensor cuida de uma área do campo e marca quem entrar nela. Os defensores ficam de frente para o QB, então veem a bola e reagem. Ponto fraco: os espaços entre as zones (as \"seams\" e os \"holes\") e ataques que colocam dois recebedores na mesma zone (flood).", sub: [
    ["Deep zones", "As áreas do fundo do campo (metades, terços ou quartos). Quem está lá não pode deixar ninguém passar por cima."],
    ["Underneath zones", "As áreas curtas: flat (perto da lateral), curl (entre 10 e 15 jardas por fora), hook (no meio) e o hole do meio."],
    ["Spot drop", "Zone clássica: o defensor corre para um ponto fixo do campo e reage à bola."],
    ["Pattern match", "Zone moderna: começa como zone e vira man quando o recebedor entra na área. Usada no Cover 3 match e no Quarters. É o padrão hoje na NFL e no college."],
    ["Single-high (MOFC)", "Um só safety no fundo do meio (middle of the field closed). Família do Cover 1 e do Cover 3. Deixa mais um homem para a corrida."],
    ["Two-high (MOFO)", "Dois safeties no fundo (middle of the field open). Família do Cover 2, Cover 4 e Cover 6. Protege melhor contra passes longos."],
    ["Rotation", "A defesa mostra uma coisa antes do snap e gira para outra depois (por exemplo, mostra two-high e roda para Cover 3). Serve para enganar a leitura do QB."],
    ["Cloud / Sky", "Quem cuida do flat em Cover 3: no Cloud é o cornerback; no Sky é o safety."],
  ] },
  { t: "Blitz e pressão", d: "Blitz é mandar mais jogadores atrás do QB do que os 4 da linha (normalmente 5 ou mais). Gera pressão rápida, mas deixa menos gente na cobertura: se o QB soltar a bola a tempo, sobra espaço.", sub: [
    ["Linebacker blitz", "Um ou mais linebackers atacam o QB. A mais comum."],
    ["A-gap blitz / Double A-gap", "Linebackers entram pelos espaços entre o center e os guards (A-gaps), o caminho mais curto até o QB. No Double A-gap os dois ficam ameaçando ali antes do snap."],
    ["Corner / Nickel blitz", "Um cornerback ou o nickelback vem de fora, por surpresa. Difícil de o ataque identificar."],
    ["Safety blitz", "O safety desce e ataca o QB. Arriscado porque tira gente do fundo."],
    ["Zone blitz / Fire zone", "Manda 5 na pressão, mas tira um homem da linha (geralmente um defensive end) para cair em zone. A cobertura atrás fica com 3 no fundo e 3 por baixo."],
    ["Cover 0 blitz", "Blitz com 6 ou mais e todo mundo atrás em man, sem safety. Tudo ou nada."],
    ["Simulated pressure / Creeper", "Mostra blitz, manda só 4, mas troca quem vai: um linebacker entra e um homem da linha cai em cobertura. Pressão sem arriscar a cobertura."],
    ["Stunt / Twist", "Os jogadores da linha trocam de caminho entre si (um vai por dentro, o outro dá a volta por fora) para confundir os bloqueadores. Exemplos: T-E stunt e E-T stunt."],
    ["Green dog / Hug", "O linebacker que estava em man num running back vai na blitz assim que o RB fica para bloquear."],
    ["Disguise", "Esconder a cobertura e a blitz antes do snap: todo mundo se mexe e só mostra a verdade no último segundo."],
  ] },
];
const defGuideHTML = () => DEF_GUIDE.map((g) => `<details class="card guide" open><summary><h3>${g.t}</h3></summary><p>${g.d}</p><ul class="plain">${g.sub.map(([n, d]) => `<li><b>${n}.</b> ${d}</li>`).join("")}</ul></details>`).join("");


// ------------------------------------------------------------------ como funciona o jogo (do básico ao avançado)
const BASICS = [
  { lvl: "Básico", items: [
    ["O objetivo", "Dois times de 11 jogadores. Um ataca (offense) e o outro defende (defense). O ataque tenta levar a bola até a <b>end zone</b> do adversário, a área pintada no fim do campo. O campo tem 100 jardas (cerca de 91 metros) entre as duas end zones."],
    ["Touchdown: 6 pontos", "Entrar na end zone com a bola, correndo ou pegando um passe lá dentro, é um <b>touchdown</b> e vale 6 pontos. Depois o time tem uma tentativa extra: chutar entre as traves (<b>extra point</b>, 1 ponto) ou tentar entrar na end zone de novo a partir da linha de 2 jardas (<b>two-point conversion</b>, 2 pontos)."],
    ["Downs: 4 tentativas para andar 10 jardas", "O ataque tem 4 tentativas, chamadas <b>downs</b>, para avançar pelo menos 10 jardas. Cada jogada é um down: 1st down, 2nd down, 3rd down, 4th down. Se em até 4 tentativas o time andar as 10 jardas, ganha um novo <b>first down</b>: a contagem volta para a primeira tentativa e ele precisa de mais 10 jardas. É assim que o time vai empurrando o campo até a end zone."],
    ["Como ler o placar de downs", "\"3rd & 4\" quer dizer 3ª tentativa, faltando 4 jardas para o first down. \"1st & 10\" é a situação padrão de quem acabou de ganhar um first down. \"& Goal\" aparece quando a end zone está a menos de 10 jardas: aí não há mais first down, só o touchdown."],
    ["Field goal: 3 pontos", "Em qualquer down o time pode chutar a bola entre as traves. É o <b>field goal</b>, que vale 3 pontos. Costuma acontecer no 4th down, quando o time está perto o bastante (até umas 50 a 55 jardas de distância do gol) mas não conseguiu o first down."],
    ["Punt", "No 4th down longe do gol, o time normalmente desiste de tentar e chuta a bola para longe: é o <b>punt</b>. A posse passa para o adversário, mas ele começa bem mais longe da end zone que precisa atacar."],
    ["Turnover on downs", "Se o time tenta no 4th down e não consegue as jardas, perde a posse ali mesmo. É o <b>turnover on downs</b>, e o adversário começa com a bola naquele ponto. Por isso arriscar no 4th down é uma decisão grande."],
    ["Correr ou passar", "Cada jogada começa com o <b>snap</b>: o center passa a bola para o quarterback (QB). Ele pode entregar para um running back correr (<b>run</b>) ou lançar para frente para um recebedor (<b>pass</b>). Só é permitido um passe para frente por jogada, e ele precisa sair de trás da linha de scrimmage."],
    ["Quando a jogada acaba", "A jogada termina quando quem está com a bola é derrubado (<b>tackle</b>), sai do campo, faz touchdown, ou quando o passe cai no chão sem ninguém pegar (<b>incomplete pass</b>). No passe incompleto a bola volta para onde estava e o down é gasto."],
  ] },
  { lvl: "Intermediário", items: [
    ["Linha de scrimmage", "É a linha imaginária onde a bola está antes de cada jogada. Ataque e defesa ficam um de cada lado e ninguém pode cruzar antes do snap (se cruzar, é falta)."],
    ["Turnovers: interception e fumble", "O ataque perde a bola de dois jeitos durante a jogada: quando a defesa pega um passe (<b>interception</b>) ou quando quem está com a bola deixa ela cair e a defesa recupera (<b>fumble</b>). A defesa pode até correr com a bola e fazer touchdown (pick-six, no caso da interception)."],
    ["Sack", "Quando a defesa derruba o quarterback atrás da linha de scrimmage antes de ele lançar. O ataque perde jardas e o down."],
    ["Safety: 2 pontos", "Se quem está com a bola é derrubado dentro da própria end zone, a defesa ganha 2 pontos (<b>safety</b>) e ainda recebe a bola de volta."],
    ["Kickoff", "Todo tempo começa, e todo placar recomeça, com um chute longo para o adversário: o <b>kickoff</b>. Quem recebe tenta correr de volta o máximo possível (<b>return</b>). Se a bola cai na end zone ou o recebedor se ajoelha lá, é <b>touchback</b> e o time começa num ponto fixo do campo."],
    ["Fair catch", "No punt ou no kickoff, o recebedor pode levantar o braço para pedir <b>fair catch</b>: ninguém pode encostar nele, mas ele também não pode correr depois de pegar."],
    ["Penalties (as faltas)", "Os árbitros jogam uma bandeira amarela (<b>flag</b>) quando há falta. A punição costuma ser em jardas (5, 10 ou 15) e às vezes um first down automático. O time que sofreu pode recusar a punição se o resultado da jogada for melhor para ele. Veja a lista completa na aba Penalties."],
    ["Tempo de jogo", "São 4 quartos de 15 minutos (60 minutos no total), com intervalo depois do 2º quarto (halftime). O relógio para em passes incompletos, quando o jogador sai pela lateral, em faltas, pontos e timeouts. Cada time tem 3 <b>timeouts</b> por tempo. Há um aviso automático aos 2 minutos de cada tempo (two-minute warning, na NFL)."],
    ["Overtime", "Empate no fim do tempo normal vai para a prorrogação. Na NFL são 10 minutos em que os dois times têm a chance de ter a bola (nos playoffs segue até alguém vencer). No college cada time ataca a partir da jarda 25 do adversário, alternando, até alguém vencer."],
  ] },
  { lvl: "Avançado", items: [
    ["Field position", "Onde o time começa com a bola importa muito: começar na própria jarda 20 é bem pior que começar no meio do campo. Por isso punts bem colocados, retornos longos e turnovers mudam jogos, mesmo sem virar pontos na hora."],
    ["Red zone", "As últimas 20 jardas antes da end zone. Times bons convertem a red zone em touchdown, e não só em field goal. É uma estatística muito olhada."],
    ["Clock management", "No fim do jogo, quem está ganhando tenta gastar o relógio (correndo com a bola, que mantém o relógio andando, ou ajoelhando: <b>kneel down</b>). Quem está perdendo usa passes para a lateral, timeouts e o <b>spike</b> (jogar a bola no chão de propósito para parar o relógio, gastando um down)."],
    ["Ir para o 4th down", "Times modernos arriscam mais no 4th down do que antigamente, guiados por estatística (analytics): perto do meio do campo e com poucas jardas para andar, tentar costuma valer mais que chutar."],
    ["Two-point conversion", "Em vez do extra point de 1 ponto, o time tenta mais uma jogada da linha de 2 jardas (de 3 no college) valendo 2. Usado quando o placar pede (por exemplo, para ficar 8 pontos atrás, ou empatar no fim)."],
    ["Onside kick", "Kickoff curto e de propósito, para o time que chutou tentar recuperar a bola. Usado quando está perdendo no fim do jogo. Hoje é raro e difícil de dar certo."],
    ["Challenge e replay", "O técnico pode desafiar uma marcação jogando uma bandeira vermelha (<b>challenge</b>). Os árbitros revisam no vídeo. Algumas jogadas (pontos e turnovers) são revisadas automaticamente."],
    ["Playoffs da NFL", "14 times vão aos playoffs: 7 de cada conferência (AFC e NFC). Os 4 campeões de divisão são os seeds 1 a 4 e os 3 melhores restantes são <b>wild cards</b> (seeds 5 a 7). Só o seed 1 folga na primeira rodada (bye). O campeão de cada conferência vai ao Super Bowl."],
    ["College Football Playoff", "No college, 12 times vão aos playoffs (CFP), escolhidos por um comitê. Têm vaga garantida os campeões da SEC, Big Ten, Big 12 e ACC, o melhor time do Group of 6 e Notre Dame, se terminar entre os 12 primeiros. Os 4 primeiros do ranking folgam na primeira rodada. Os outros times bons jogam os <b>bowls</b>, jogos de fim de temporada com patrocinadores."],
  ] },
];
const basicsHTML = () => BASICS.map((g, gi) => `<h2>${g.lvl}</h2>${g.items.map(([t, d], i) => `<details class="card guide basic" ${gi === 0 ? "open" : ""}><summary><h3>${t}</h3></summary><p>${d}</p></details>`).join("")}`).join("");

// ------------------------------------------------------------------ página
function renderRules(sub) {
  const app = document.getElementById("app");
  const tabs = [["jogo", "Como funciona"], ["faltas", "Penalties"], ["ataque", "Formações de ataque"], ["defesa", "Defesa e coverages"], ["rotas", "Rotas"]];
  sub = tabs.some((t) => t[0] === sub) ? sub : "jogo";
  const seg = `<div class="seg">${tabs.map(([k, l]) => `<a class="segl ${k === sub ? "on" : ""}" href="#/regras/${k}">${l}</a>`).join("")}</div>`;
  let body = "";
  if (sub === "jogo") {
    body = `<p class="lede">Do básico ao avançado. Comece pelo objetivo e pelos downs: o resto do jogo gira em torno disso.</p>${basicsHTML()}`;
  } else if (sub === "faltas") {
    body = `<p class="lede">Da mais comum para a mais rara, pela frequência numa temporada típica da NFL. A ordem é aproximada: muda um pouco de ano para ano.</p>
      ${PENALTIES.map((g) => `<h2>${g.tier}</h2><div class="pen-list">${g.items
        .map(([pt, en, pen, desc]) => `<div class="card pen"><div class="pen-top"><b>${en}</b></div><div class="pen-yds">${pen}</div><p>${desc}</p></div>`)
        .join("")}</div>`).join("")}
      <h2>No college é diferente</h2><div class="card"><ul class="plain">${CFB_DIFF.map(([t, d]) => `<li><b>${t}.</b> ${d}</li>`).join("")}</ul></div>
      <p class="small muted">Quando há falta, o time prejudicado pode recusar a punição se o resultado da jogada for melhor para ele. Falta com "automatic first down" dá uma nova série ao ataque, mesmo que as jardas não bastem.</p>`;
  } else if (sub === "ataque") {
    body = `<p class="lede">Como o ataque se arruma antes do snap. A linha ofensiva (T, G, C) é sempre a mesma; o que muda é onde ficam QB, running backs, tight ends e recebedores.</p>
      <h2>O que significam os números (personnel)</h2>
      <div class="card"><p>O primeiro número é a quantidade de running backs; o segundo, de tight ends. O resto, até completar 5 jogadores além da linha e do QB, são wide receivers. "12" é 1 RB e 2 TE (sobram 2 WR).</p>
      <table><thead><tr><th class="l">Personnel</th><th class="l">Quem está em campo</th><th class="l hide-sm">Para quê</th></tr></thead><tbody>${PERSONNEL.map(([p, w, u]) => `<tr><td class="l"><b>${p}</b></td><td class="l">${w}</td><td class="l hide-sm">${u}</td></tr>`).join("")}</tbody></table></div>
      <h2>Posições</h2>${posSection("Posições do ataque", posTable(POS_OFF))}${posSection("Posições de special teams", posTable(POS_ST))}
      <h2>Formações</h2><div class="grid three">${OFF_FORMS.map((f) => `<div class="card form-card">${diagram({ off: f.off, y0: 40, h: 72 })}<h3>${f.n} <span class="muted small">personnel ${f.p}</span></h3><p>${f.d}</p></div>`).join("")}</div>`;
  } else if (sub === "defesa") {
    body = `<p class="lede">A defesa tem dois nomes para cada jogada: o <b>front</b> (quantos defensive linemen e quantos linebackers, como 4-3) e a <b>coverage</b> (como os de trás marcam o passe, como Cover 3).</p>
      <h2>Posições</h2>${posSection("Posições da defesa", posTable(POS_DEF))}
      <h2>Man, zone e blitz</h2>${defGuideHTML()}
      <h2>Fronts</h2><div class="grid three">${DEF_FORMS.map((f) => `<div class="card form-card">${diagram({ def: f.def, off: OL_MINI, h: 58 })}<h3>${f.n}</h3><p>${f.d}</p></div>`).join("")}</div>
      <h2>Coverages</h2>
      <p class="small muted">As áreas sombreadas são as deep zones (escuras) e as underneath zones (claras).</p>
      <div class="grid three">${COVERAGES.map((c) => `<div class="card form-card">${diagram({ def: c.def, off: OL_MINI, zones: c.zones, h: 58 })}<h3>${c.n} <span class="muted small">${c.tag}</span></h3><p>${c.d}</p></div>`).join("")}</div>`;
  } else {
    const routeCard = ([num, n, d, path]) => `<div class="card form-card">${diagram({ off: [["WR", 50, 72]], routes: [{ d: path }], y0: 4, h: 80, los: 69.5, ball: false })}<h3>${num !== null ? `<span class="route-n">${num}</span> ` : ""}${n}</h3><p>${d}</p></div>`;
    // árvore no formato clássico: tronco saindo do WR, rotas curtas embaixo e as longas saindo do mesmo ponto lá em cima
    const H = 30; // ponto de onde saem as rotas longas
    const T = [
      ["M50 76 L50 52 Q50 46 44 46 L14 46", "1 Flat", 9, 47.2, "end"],
      ["M50 52 L57 58", "(0) Hitch", 58, 65, "start"],
      ["M50 54 L70 38", "2 Slant", 74, 37, "start"],
      [`M50 76 L50 6`, "9 Go", 50, 3.5, "middle"],
      [`M50 ${H} L28 12`, "7 Corner", 25, 8.5, "end"],
      [`M50 ${H} L72 12`, "8 Post", 75, 8.5, "start"],
      [`M50 ${H} L20 ${H}`, "5 Out", 14, H + 1.2, "end"],
      [`M50 ${H} L80 ${H}`, "6 Dig", 86, H + 1.2, "start"],
      [`M50 ${H} L40 40`, "3 Comeback", 38, 44, "end"],
      [`M50 ${H} L58 39`, "4 Curl", 60, 43, "start"],
    ];
    const tree = `<svg class="dg tree-svg" viewBox="0 0 100 84" role="img" aria-label="Árvore de rotas">
      <defs><marker id="arr2" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="dg-arrow"/></marker></defs>
      ${T.map(([d]) => `<path class="dg-route" d="${d}" marker-end="url(#arr2)"/>`).join("")}
      ${T.map(([, t, x, y, an]) => `<text class="dg-rt" x="${x}" y="${y}" text-anchor="${an}">${t}</text>`).join("")}
      <g class="dg-o"><circle cx="50" cy="78" r="2.9"/><text x="50" y="79">WR</text></g></svg>`;
    body = `<p class="lede">Cada recebedor tem um caminho combinado na jogada: a rota. As principais formam a "árvore de rotas", numerada de 0 a 9 (a numeração muda um pouco de time para time).</p>
      ${ROUTE_LEGEND}
      <div class="grid two"><div class="card tree">${tree}</div><div class="card"><ol class="tree-list">${ROUTE_TREE.map(([num, n]) => `<li><span class="route-n">${num}</span> ${n}</li>`).join("")}</ol></div></div>
      <h2>A árvore, rota por rota</h2><div class="grid three">${ROUTE_TREE.map(routeCard).join("")}</div>
      <h2>Outras rotas comuns</h2><div class="grid three">${ROUTES_MORE.map(([n, d, p]) => routeCard([null, n, d, p])).join("")}</div>
      <h2>Conceitos (rotas combinadas)</h2><div class="card"><ul class="plain">${CONCEPTS.map(([n, d]) => `<li><b>${n}.</b> ${d}</li>`).join("")}</ul></div>`;
  }
  app.innerHTML = `<h1>Regras e jogadas</h1>${seg}${body}`;
}
