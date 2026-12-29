# NFL & College Tracker

Site para acompanhar a NFL e o college football (FBS): placar ao vivo, classificação por divisão e
conferência, chaveamento dos playoffs, rankings (CFP, AP, Coaches), líderes de estatística da liga,
favoritos (salvos no navegador) e uma página por time com destaques do elenco, elenco
completo e a formação titular desenhada no campo. Tem modo claro e escuro.

## Como funciona

- `scripts/update_data.py` baixa os dados da API pública da ESPN e grava `site/data/*.json`.
  Só usa a biblioteca padrão do Python.
- `site/` é um site estático (HTML, CSS e JavaScript puro) que lê esses JSON.
- `.github/workflows/update.yml` roda a cada 30 minutos. Se há jogo ao vivo ou que acabou na
  última hora, atualiza os dados, salva no repositório e publica no GitHub Pages. Fora disso
  não faz nada. O GitHub costuma atrasar ou pular execuções: por isso cada uma também confere se
  algum jogo acabou desde a última atualização e, se acabou, atualiza. Uma vez por dia (7h15 de Brasília) também confere as últimas 36 horas.
- Quando um jogo acaba, o Worker dos avisos pede essa atualização na hora, sem esperar o agendamento (veja "Atualizar quando o jogo acaba").
- A página aberta no navegador recarrega os dados sozinha a cada 5 minutos.

## Rodar localmente

```bash
python3 scripts/update_data.py --force
cd site && python3 -m http.server 8000
# abra http://localhost:8000
```

## Testes

`tests/site.test.js` abre as páginas principais nos tamanhos de celular, tablet e computador, com os dados salvos e sem a ESPN. Roda em cada pull request e antes de cada publicação; se falhar, o site continua na versão anterior. Quando a rotina só atualiza os dados, os testes de toque ficam de fora (`SO_DADOS=1`): uma falha neles não pode segurar os dados novos.

Ao publicar, `scripts/juntar.mjs` junta os scripts e estilos do `index.html` em `tudo.js` e `tudo.css`, encolhidos; o teste usa essa versão. Todo arquivo de `site/` precisa de `"use strict"` no começo, e o que é usado ao carregar tem de vir de um script anterior. Para testar junto: `cp -r site pronto && node scripts/juntar.mjs pronto && SITE=pronto node tests/site.test.js`.

```bash
npm i --no-save playwright-core@1.56.1 && node tests/site.test.js
```

## Playoffs da NFL ao vivo

`site/race.js` refaz a classificação como se os jogos em andamento acabassem agora e escreve o que cada time precisa ("se classifica se vencer"). As 20 mil
temporadas sorteadas do simulador descartam o que é falso; o que sobra só vira frase se `seasonExists()`, que procura um contraexemplo contando também os empates, não achar nenhum.

## Atualizar na hora

Em **Actions → Atualizar dados e publicar → Run workflow**.

## Atualizar quando o jogo acaba

`avisos/src/rotina.js` vigia os jogos de todas as ligas, mesmo os que ninguém segue, e dispara o `update.yml` 2 minutos depois do
fim e de novo meia hora após o último jogo, quando a ESPN já corrigiu as estatísticas. Jogos que acabam juntos viram um pedido só, e só as ligas deles são atualizadas.

Precisa do segredo `GITHUB_KEY` no Worker (Cloudflare → `sport-stats-avisos` → Settings → Variables and Secrets): um *fine-grained
token* do GitHub só deste repositório, com a permissão *Actions: Read and write*. Sem ele, tudo segue pelo agendamento.
O campo `rotina` do estado do serviço (abaixo) mostra o último pedido e o erro, se houver (`HTTP 401` = chave vencida ou errada).

## Organização das páginas

Cada página tem o seu arquivo em `site/` (`game.js`, `team.js`, `player.js`, `stats.js`...), com uma linha no alto que diz o que há nele. `base.js` traz o que todas usam, `live.js` busca os dados na ESPN e `app.js` tem as rotas e a abertura do site. Os scripts dividem as mesmas funções, sem módulos: arquivo novo entra na lista do `index.html`, antes do `app.js`.

O menu tem só o que é geral: Jogos, Favoritos, Notícias e Buscar. Todo o resto fica dentro da liga: `site/league.js` desenha a
faixa com nome, temporada e abas, e `leagueAt()` diz a que liga e aba cada endereço pertence. Página nova de uma liga entra em
`tabs` ou `more` da ficha dela e em `leagueAt()`.

`site/barra.js` guarda o que cada pessoa escolheu para a barra de baixo do celular a ordem dos esportes na aba Jogos e os quadros do resumo de cada liga (`homeParts()`, em `league.js`). Aba nova em `tabs` e esporte
novo em `SPORTS` entram sozinhos nas opções. Código que mostra os esportes usa `sportsInOrder()`, e não `SPORTS`.

`site/ios.css` vem depois do `style.css`: as cores, a letra do sistema e os cabeçalhos cinza valem em todo tamanho de tela; as formas de aplicativo de iPhone, só no celular (até 720px); `site/ios.js` cuida do
movimento. Regra nova no `style.css` usa `--font`, `--display`, `--cond`, `--caps` e `--track` em vez de fonte e caixa alta fixas.

`site/leagues.js` tem as fichas: `SPORTS` (esportes) e `LEAGUES` (ligas), com nome, logo, endereço na ESPN, abas, páginas e as partes
que só algumas ligas têm (`has`: depth chart, draft, salários, coordenadores). As páginas comuns leem a ficha em vez de perguntar se é a NFL.

Liga nova:
1. uma entrada em `LEAGUES` (e, se o esporte for novo, em `SPORTS`). Sem `start: true`, os dados dela só são baixados quando fazem falta;
2. quem busca o placar e a classificação em `LIVE` (`site/live.js`);
3. `data/<liga>.json`: uma função em `UPDATES` (`scripts/update_data.py`). Se uma liga falhar, ela fica com os dados que tinha e as outras seguem;
4. `data/schedule-<liga>.json`: uma linha em `LEAGUES` (`scripts/schedule.py`), e em `BY_MONTH` se a liga joga quase todo dia;
5. avisos: o placar em `avisos/src/leagues.js`, as notícias em `avisos/src/feeds.js` e os tipos de aviso em `notices`, na ficha.

Esporte novo: além disso, uma ficha em `SPORT_KIT`, em arquivo próprio (`football.js`, `basketball.js`, `soccer.js`), com o que muda de um esporte
para o outro: quadros de estatísticas, líderes, tabela da classificação, box score e resumo do jogo. As páginas comuns pedem tudo por `kit(liga)`.

Esporte sem jogo entre dois times (Fórmula 1, UFC, tênis): a ficha em `SPORT_KIT` ganha `solo`, com as funções que as páginas comuns chamam no lugar
das delas (a lista está em `site/leagues.js`), e os dados saem de um módulo próprio, registrado em `scripts/solo.py`.

No futebol, `site/shots.js` desenha a pressão (Resumo) e o mapa de finalizações (Estatísticas) com os lances com posição da ESPN. A liga que os tem leva
`plays` na ficha: `"all"` com todos os lances, `"shots"` só com os principais (sem a pressão). `node --test tests/shots.test.mjs` confere as contas.

No UFC (`scripts/ufc.py`, `site/mma.js`), o evento é o "jogo" e os lutadores entram no lugar dos times, por categoria. A página do evento
usa o `fightcenter` da ESPN: `card()` em Python e `mmaCard()` no site montam o mesmo formato. O ranking da ESPN parou em 2021, por isso
`scripts/update_ufc.py` lê o ranking e a lista de campeões da Wikipedia em inglês uma vez por dia (nome diferente na ESPN: `ALIASES`).
O link do Tapology em cada lutador vem do Wikidata, uma vez por semana (`scripts/update_tapology.py`); sem página confirmada, o link abre a busca de lá.

Na Fórmula 1 (`scripts/f1.py`, `site/f1.js`), cada sessão (treino, quali, sprint, corrida) é um "jogo" e a página do jogo é a etapa inteira;
pilotos e equipes entram no lugar dos times. Os resultados ficam em `site/data/f1/<ano>.json`, e `python scripts/f1.py 2010 2025` baixa anos
que já acabaram. Correções de erros da ESPN, cores e nomes das equipes ficam no começo do `f1.py`. Equipe nova também entra em `avisos/src/f1.js`.
Os pneus e as paradas (`scripts/f1_tyres.py`, `site/data/f1/tyres-<ano>.json`, desde 2023) vêm do histórico grátis do [OpenF1](https://openf1.org), com licença
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): o crédito tem de aparecer na página, o uso não pode ser comercial e esses arquivos seguem a mesma licença.

No tênis (`scripts/tennis.py`, `site/tennis.js`), ATP e WTA são uma liga só, o "jogo" é um dia de torneio e os tenistas entram no lugar dos times.
O placar do dia vem de outro endereço da ESPN (`board` no módulo Python, `scores` na ficha, `urls` e `events` nos avisos), porque o comum traz a chave
inteira. Categoria e piso não vêm da ESPN: ficam em `TOURS`, no começo do `tennis.py`. Torneio novo entra lá e em `avisos/src/tennis.js` (o teste
dos avisos confere se as duas listas batem).
O que a ESPN tem errado ou não tem fica em tabelas ao lado de `TOURS` (`EXTRA_TOUR`, `NOT_TOUR`, `EXTRA_FINALS`, `FINAL_FIX`, `OLD_OWNER`). Depois de mexer nelas, apague `past-ten.json` e `h2h-ten.json` e rode `python3 scripts/update_data.py --only ten --force`.

`python scripts/update_data.py --only nba --force` baixa só uma liga.

Toda página de liga começa pelos próximos jogos: `nextCard()`, em `site/league.js`, mostra poucos e abre a lista inteira ali mesmo. No futebol, quando a
temporada acaba, eles vêm de `next` em `schedule-<liga>.json`: os jogos já marcados da temporada seguinte, até o site trocar de ano.

Copa (`cup` nas duas fichas): os grupos usam a tabela das ligas e o mata-mata é de `site/cup.js`. Cada jogo sabe a fase e, com ida e
volta, o placar da ida e os pênaltis; as temporadas passadas ficam em `cup-<liga>.json`. O mesmo clube tem o mesmo id em todas as ligas de
futebol da ESPN: favorito e avisos dele valem em todas (`sameTeam`, em `site/prefs.js`). Fase de liga com tabela única (Champions):
`oneTable`, em `site/cup.js`, e `extra: true` em `avisos/src/leagues.js`, porque o empate no agregado tem prorrogação antes dos pênaltis.

Liga nova de futebol: os dados saem todos de `scripts/futebol.py` (uma entrada em `LEAGUES`, com o endereço na ESPN e as zonas da tabela)
e as telas de `site/soccer.js`. No site, a ficha é uma linha de `soccerLeague()` em `site/leagues.js`; faltam só as palavras da busca
(`site/search.js`), as cores (`site/colors.js`) e os avisos (`avisos/src/leagues.js`). Com `off: true`, a liga começa desligada no filtro das abas Jogos e Notícias (LALIGA e Serie A). Os números de cada jogador são a soma dos jogos (`matches-<liga>.json`), porque o total da ESPN só conta
um clube por jogador e perde quem saiu.

`site/games.js` tem a aba Jogos (um dia por vez, por liga) e a de cada liga (uma semana por vez). Os jogos da temporada inteira vêm
de `site/data/schedule-<liga>.json` (`scripts/schedule.py`); o placar ao vivo entra por cima. O filtro de ligas fica salvo no navegador.

## Simulador de playoffs

`site/seeding.js` calcula os seeds da NFL com os critérios oficiais de desempate (dá os mesmos 16 lugares por conferência que a ESPN
nas temporadas de 2021 a 2025). `site/simulator.js` tem as duas telas: o simulador, em que a pessoa escolhe os vencedores que faltam
(guardados no navegador), e "Para quem torcer", que joga o resto da temporada 20 mil vezes com o ESPN FPI e compara os resultados da rodada.

## Palpites dos playoffs

`site/bolao.js` (`#/nfl/palpites`): quem entra com a conta do Google escolhe quem passa em cada rodada da NFL, e cada toque já grava.
`avisos/src/bolao.js` abre os palpites quando a ESPN define os 12 times do Wild Card e fecha no primeiro jogo; antes disso, o serviço
não manda a ninguém os palpites dos outros. Um acerto vale 1, 2, 4 ou 8 pontos, conforme a rodada (`BOLAO_PTS`), e conta o time que
passou, mesmo que o adversário tenha sido outro. O ranking mostra só o nome que a pessoa escolher, nunca o e-mail.

## Fantasy

`#/nfl/fantasy`: quem entra com a conta do Google monta um time com um orçamento; os jogadores pontuam e mudam de preço a cada rodada.

- `scripts/fantasy_rules.json` tem todos os valores do jogo: pontos, orçamento, capitão, vagas e valorização. Só se mexe nele.
- `scripts/fantasy.py` calcula pontos e preços depois dos jogos e grava `site/data/fantasy-nfl.json`, com os valores junto. Os preços de uma rodada aberta não mudam mais.
  `EDITIONS` diz quais rodadas valem e em qual edição; cada edição começa com o orçamento cheio. No começo de uma temporada, rodar com `--seed`.
- `avisos/src/fantasy.js` guarda os times, confere saldo e vagas, trava cada jogador quando o jogo dele começa e só então o mostra aos outros.
- Ligas: quem cria recebe um código de 6 letras, que também vale como link (`#/nfl/fantasy/CÓDIGO`). Ficam em `avisos/src/contas.js`; a liga que esvazia some.
- Aviso de fechamento: quem liga em `#/nfl/fantasy` recebe um aviso 2 h antes do primeiro jogo da rodada, com o que falta no time (`fantasy` em `avisos/src/worker.js`).
- `site/fantasy.js` é a tela; `site/fantasy-points.js` repete a conta de pontos para os jogos ao vivo (`tests/fantasy.test.mjs` compara as duas contas).

## Melhores momentos

`site/highlights.js` escolhe as 5 jogadas que mais mudaram a chance de vitória (dado da ESPN) de um jogo encerrado e passa em
sequência no campo animado (`site/playfield.js`). Se faltar jogada decisiva, completa com as pontuações.

## Notícias em português

`scripts/translate.py` traduz títulos e resumos com o Workers AI, na cota grátis do Cloudflare, usando o mesmo `CLOUDFLARE_API_TOKEN` dos
avisos. A tradução fica no campo `pt` de cada notícia em `report.json`, ao lado do original. Se um número mudar na tradução, ela é
recusada; o que não foi traduzido aparece em inglês e é tentado de novo na rodada seguinte.

## Faltas nas jogadas

`site/fouls.js` transforma o nome da falta, no texto da jogada, em botão que abre a explicação da página Regras. O texto vem de
`PENALTIES` e `CFB_DIFF` (`site/rules.js`); falta nova precisa entrar também em `FOULS`.

## Transferências

`site/transactions.js` lê as movimentações da NFL direto da ESPN, que manda só frases em inglês, e separa
jogador, posição e tipo. `scripts/update_athletes.py` liga os nomes aos ids da ESPN (foto e página do jogador).

O transfer portal do college vem do CollegeFootballData (`scripts/update_portal.py`).

As do futebol (`scripts/update_transfers.py`, uma vez por dia) vêm do artigo da temporada de cada clube na Wikipedia, com data e valor, e da
comparação dos elencos da ESPN de um dia para o outro. O valor de mercado fica só no Transfermarkt, que o site abre por link.

## Draft

`scripts/update_draft.py` guarda os drafts desde 2004 em `site/data/draft/` (NFL) e `site/data/draft/nba/`, e os prospects do próximo em `next.json`.
Ano fechado não é baixado de novo. A tela está em `site/draft.js`.

## Contratos e salary cap

`scripts/update_contracts.py` lê os contratos do Over The Cap publicados pelo [nflverse](https://github.com/nflverse/nflverse-data)
e `scripts/update_rates.py` a cotação do dólar. `site/contracts.js` mostra os valores na moeda escolhida para cada liga: liga nova
com salários só precisa de `money` no `LEAGUES`. O teto de cada ano fica em `CAP`, no `update_contracts.py`.

## Números avançados da NFL

`scripts/update_nflverse.py` lê os arquivos do [nflverse](https://github.com/nflverse/nflverse-data) (CC BY 4.0: o crédito precisa aparecer na página) e grava
`epa-nfl.json` (EPA e taxa de sucesso dos times) e `usage-nfl.json` (snaps, alvos e corridas por semana, último treino e Next Gen Stats).
As telas estão em `site/advanced.js`. Número novo do Next Gen Stats entra em `NGS`, no script, e em `NGS_ROWS`, na tela, na mesma ordem.

`site/fourth.js` diz se vale arriscar a 4ª descida: ao vivo, no alto do jogo, e depois na aba Jogadas. A ideia é a do [nfl4th](https://github.com/nflverse/nfl4th)
(licença MIT). Os números do modelo ficam em `fourth-nfl.json`, treinados à mão uma vez por ano, no fim da temporada: `python3 scripts/train_fourth.py 2019 2026`
(precisa do numpy e do pandas). Não vale para a prorrogação.

## Preferências

`#/preferencias` guarda no navegador a página em que o site abre, o tema (automático, claro ou escuro) e a unidade de
altura e peso. Para mostrar altura ou peso em página nova, use `fmtHeight` e `fmtWeight` (`site/prefs.js`).

## Odds

`scripts/update_odds.py` busca na [The Odds API](https://the-odds-api.com/) as odds de 8 casas (`BOOKS`), uma consulta por liga e por dia, e de novo
perto dos jogos se sobrar limite (o plano grátis dá 500 por mês). A [OddsPapi](https://oddspapi.io/) (250 por mês)
traz bet365, Sportingbet, KTO e EstrelaBet (`PAPI_BOOKS`), uma vez por dia, e na mesma consulta os outros tipos de aposta (`extras`): handicap, total, ambos marcam, dupla chance e escanteios. O número de cada linha está em
`scripts/odds_markets.json`, tirado do endereço `/v4/markets` deles. As chaves ficam nos segredos `ODDS_API_KEY` e `ODDSPAPI_KEY` do repositório e nunca vão para o site.
O resultado sai em `site/data/odds.json`; `site/odds.js` junta com a Bet365 da ESPN no futebol e mostra a tabela só antes do jogo, no formato escolhido nas
Preferências (geral ou por esporte). Quem usa escolhe as casas na aba Odds ou nas Preferências (`odd-casas` guarda as escondidas). Casas que só existem nos EUA ficam de fora. Liga nova entra em `SPORTS` e `PAPI_LEAGUES` (ou `PAPI_LAST`, se só vale quando sobra espaço); casa nova, em `BOOKS` e em `BET_BOOKS`. A Fórmula 1 não tem fonte grátis.

## Conta do Google

Opcional: quem entra tem os mesmos favoritos, preferências e escolhas de avisos em todos os aparelhos. `site/conta.js` faz a
sincronização e `avisos/src/contas.js` o login, no mesmo Worker dos avisos. Preferência nova só precisa entrar em `SYNC_KEYS` e `KEYS`.
O login não usa senha nem segredo: basta o `GOOGLE_CLIENT_ID` (público) no `wrangler.jsonc`; vazio, o login não aparece no site.
No Google Cloud, o endereço de volta é `https://sport-stats-avisos.joaosucci.workers.dev/conta/volta`.

## Observação

A API da ESPN não é oficial e pode mudar sem aviso. Se algo quebrar, o
[CollegeFootballData.com](https://collegefootballdata.com) é a alternativa para o college.

## Busca

`site/search.js` procura páginas, times, jogadores, estatísticas, estádios, bowls e regras, em português
e em inglês, com tolerância a erro de digitação. Página nova no site entra em `searchPages()`; termo novo,
em `SEARCH_TERMS` (uma linha por termo, com os dois idiomas).

## Campo animado e simulação

`site/playfield.js` desenha o campo da página do jogo ao vivo e anima a última jogada em repetição.
Para ver sem ter jogo ao vivo, abra `#/simular` (ou `#/simular/nfl/ID_DO_JOGO`, também pelo botão
na página de um jogo encerrado): é um jogo real que já acabou, passando como se fosse ao vivo.
Jogadores, jardas e resultado vêm da ESPN; a curva do caminho e a posição na largura do campo são estimadas.

## Avisos no celular

`avisos/` é um Worker do Cloudflare (plano grátis) que confere o placar da ESPN a cada 5 segundos enquanto há jogo que alguém pediu,
e manda a notificação. Notícias são conferidas a cada 5 minutos e transferências a cada 10 (o portal do college muda uma vez por dia).
Cada liga e cada time tem estrela e sino (`followHTML` e `panelHTML`, em `site/avisos.js`), e as Preferências juntam tudo; no iPhone,
só com o site aberto pelo ícone na tela de início.

- `src/games.js` compara dois placares e decide o aviso; `src/football.js` e `src/soccer.js` dão nome à pontuação; `src/feeds.js` tem notícias e
  transferências; liga nova entra em `src/leagues.js`. Tipo novo de aviso: `NOTICE_TYPES` no site e `TYPES` no `worker.js`.
- Além de liga e time, dá para seguir uma conferência, um bowl, o playoff ou as finais de conferência do college (`tagsOf`, em `games.js`).
- Cada pessoa (conta do Google ou, sem ela, o aparelho) recebe até `DAILY_LIMIT` avisos por dia (`wrangler.jsonc`); o do dono não tem limite e é o único que usa o simulador.
  O dono vale para a conta: basta entrar com ela em outro aparelho. Sem conta: buscar "Código do dono" no site e digitar o código que aparece nas Preferências do primeiro.
- Resumo da manhã e horário de silêncio (`avisos/src/manha.js`): no silêncio, o aviso é guardado e entra no resumo, que sai às 8h
  (ou no fim do silêncio, se ele passar das 8h) com os resultados de ontem dos times favoritos ou com aviso ligado.
- `.github/workflows/avisos.yml` testa e publica. Precisa do segredo `CLOUDFLARE_API_TOKEN` e grava o endereço em `site/push.json`;
  sem esse arquivo, a opção não aparece no site.
- A chave que assina os avisos nasce no próprio Worker e fica guardada nele. Apagar o Worker obriga todos a ligar os avisos de novo.
- `POST /status` com `{"code": "<código do dono>"}` mostra a última consulta e os últimos avisos, sem dados dos aparelhos. O `GET /status`,
  aberto a todos, só acorda o serviço. `POST /simular` manda um evento simulado só ao
  aparelho dono do código mostrado nas Preferências.

```bash
cd avisos && npm ci && npm test
```

### Recuperar contas, palpites, fantasy ou avisos

O Cloudflare guarda 30 dias de histórico dos dois bancos (`avisos/src/recuperar.js`). Se algo se perder, em **Actions → Recuperar dados → Run workflow**:

1. `ensaio` prova que a volta no tempo funciona, num banco à parte. Não mexe em nada de verdade.
2. `contas` (contas, preferências, palpites e fantasy) ou `avisos` (aparelhos inscritos), sem marcar "Voltar de verdade", só conta quantas linhas há em cada tabela.
3. Com a hora de Brasília de antes do problema e "Voltar de verdade" marcado, o banco inteiro volta àquele momento, e tudo o que foi gravado depois dele some.
   O resultado traz `desfazer`: colar esse código no campo "marca" e rodar de novo anula a volta.

Quem entrou na conta depois da hora escolhida precisa entrar de novo.
