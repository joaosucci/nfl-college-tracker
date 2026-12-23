"""Ligas de esportes em que o evento não é um jogo entre dois times (Fórmula 1, UFC, tênis).

Cada uma tem um módulo próprio, com:
    PATH                    endereço na ESPN ("racing/f1")
    HOURS                   duração aproximada de um evento, para quando ele não traz "end"
    NEWS_PT                 True se a ESPN do Brasil tem notícias da liga
    games(board)            eventos do placar da ESPN: [{id, date, end, state, completed}]
    update(get_json, board, now, load_saved, write)
                            o que vai em data/<liga>.json: season, conferences (atletas e equipes, como se fossem times) e games
    schedule(get_json, saved, now)
                            data/schedule-<liga>.json: {season, weeks: [{k, n, games}]}
    report(get_json, d, prev)
                            destaques da página Notícias: {label, events, items, clinched, recaps}
    board(get_json)         opcional: o placar, quando o endereço comum da ESPN não serve
    due(saved, now)         opcional: True para atualizar mesmo sem evento recente
"""
import f1
import tennis
import ufc

LEAGUES: dict = {"ufc": ufc, "f1": f1, "ten": tennis}
