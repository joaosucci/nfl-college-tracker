# Mais campeonatos do futebol brasileiro: onde parou (26/12/2026)

Em pausa até a parte das odds terminar. Só a pesquisa foi feita: nenhum código do site mudou.
Ao retomar: partir da main mais nova e apagar este arquivo antes de publicar.

Ordem: Copa do Brasil, Série B, Sul-Americana, estaduais (Paulista, Carioca, Gaúcho, Mineiro). Série C se der.

## O que a ESPN tem (visto em 26/12)
| chave | caminho | logo | observações |
|---|---|---|---|
| cdb | soccer/bra.copa_do_brazil | 528 | já em 2027 (1ª fase de 5 a 7/01). Sem classificação. Fases first-round a fifth-round, round-of-16, quarterfinals, semifinals, final. 2026: 1ª a 4ª em jogo único, 5ª à semi em ida e volta, final única. Lances e escalações só da 4ª fase em diante. História de 2013 a 2025 (final de 2020 jogada em março de 2021) |
| brb | soccer/bra.2 | 2299 | 380 jogos + promotion-playoffs (4 jogos). Números completos. 1 e 2 sobem, 3 a 6 playoff de acesso (empate: melhor campanha), 17 a 20 caem. 2027 começa em 20/03, ainda sem jogos. Tabela de 2011 parece errada |
| sul | soccer/conmebol.sudamericana | 1208 | 2026 completa; primeira fase de 2027 (32 jogos) a partir de 23/02. 1º do grupo às oitavas, 2º ao playoff. História desde 2005, tabela desde 2021 |
| pau | soccer/bra.camp.paulista | 2322 | 2027 começa em 09/01 (fase 1st-phase, tabela única de 16). 8 passam, quartas e semi únicas, final em 2 jogos, 2 caem. Números completos. História desde 2007 |
| car | soccer/bra.camp.carioca | 2265 | 13/01, 2 grupos de 6. Lances e escalações, mas sem números de jogador ou time. Copa paralela: Taça Rio. História desde 2021 |
| gau | soccer/bra.camp.gaucho | 2272 | 09/01, 2 grupos de 6. Sem números. A tabela de 2026 está em season=2025. Copa paralela: Taça Farroupilha. História desde 2015 |
| min | soccer/bra.camp.mineiro | 2360 | 03/01, 2 grupos de 6. Sem números. Copa paralela: Troféu Inconfidência. História desde 2017 |

## Regras de 2027
- Mineiro (No Ataque): 4 primeiros de cada grupo às quartas; todo o mata-mata em 2 jogos; último de cada grupo cai; os 4 eliminados nas quartas jogam o Troféu Inconfidência.
- Carioca (VAVEL): 4 primeiros de cada grupo às quartas em jogo único, com empate a favor dos 2 melhores; semi em 2 jogos, final única. O texto diz que os "quatro últimos de cada grupo" vão ao quadrangular do rebaixamento, o que não fecha com grupos de 6: devem ser 2 por grupo. CONFERIR.
- Gaúcho: falta confirmar as vagas de cada grupo e o rebaixamento.

## Série C
- A ESPN está vazia em 2026 e 2027 (bra.3).
- TheSportsDB (liga 4625) mostra placares de 2026 e temporadas desde 2020. API, limites e acesso pela rede ainda não testados.
- A Wikipédia em inglês tem a tabela e os placares da primeira fase de 2026, sem ao vivo.

## Desenho planejado
- scripts/futebol.py: phase(slug, liga) por liga; fases novas f4 e f5; copa paralela com nome próprio; playoff de acesso separado das rodadas; rebaixamento fora do mata-mata.
- site/cup.js: a chave precisa começar em r16, qf ou sf e aceitar final em 2 jogos.
- Carioca, Gaúcho e Mineiro: somar jogos, gols e cartões pelas escalações e lances; esconder quadros sem dado.
- Notícias: a ESPN repete os mesmos artigos entre as ligas brasileiras; juntar os repetidos.
- avisos: conferir o limite de 50 chamadas por execução com 7 ligas a mais; readTie só reconhece a fase "final".
- Comparar o mata-mata antigo com a Wikipédia antes de publicar.
- Conferir no iPhone a janelinha de ligas com a lista maior.
