#!/usr/bin/env python3
"""Fantasy da NFL (#/nfl/fantasy): pontos de cada jogador por rodada e o preço dele, em site/data/fantasy-nfl.json.

Todos os valores do jogo (pontos, orçamento, preço) ficam em scripts/fantasy_rules.json. Daqui eles vão junto com os dados, e é de lá que o
site e o serviço leem. Uma moeda = um ponto esperado: no fim da rodada o preço anda uma parte ("step") da diferença entre os pontos e ele. A rodada seguinte abre com os preços novos, que não mudam mais. Os pontos ainda são refeitos por alguns dias, porque a ESPN corrige estatísticas.

A mesma conta de pontos existe em site/fantasy.js, para os jogos ao vivo: mudou aqui, muda lá (tests/fantasy.test.mjs compara as duas).
Começo de temporada: --seed refaz os preços com os jogos da temporada passada e os desta até agora.
"""
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

from update_depth import DATA, get

OUT = os.path.join(DATA, "fantasy-nfl.json")
API = "https://site.api.espn.com/apis/site/v2/sports/football/nfl"
ROUNDS = [f"2-{w}" for w in range(1, 19)] + ["3-1", "3-2", "3-3"]
BOWL = ["3-4", "3-5"]  # o Super Bowl está em uma das duas, conforme o ano; a outra traz o Pro Bowl ou nada
# rodadas que valem, e em qual edição; "max" = jogadores do mesmo time
EDITIONS = {"2-17": {"ed": "teste"}, "2-18": {"ed": "teste"}, **{k: {"ed": "playoffs", "max": 5} for k in ROUNDS[18:] + BOWL}}
POSITIONS = {"QB": "QB", "RB": "RB", "FB": "RB", "WR": "WR", "TE": "TE", "PK": "K", "K": "K"}
RULES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fantasy_rules.json")))
PTS, PRICE = RULES["points"], RULES["price"]
KEEP = 4  # rodadas guardadas com preços e pontos, além das que valem
HOUR = 3600


def number(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


def tier(table, n):
    """Valor da primeira faixa, [até, pontos], em que n cabe."""
    return next(pts for top, pts in table if n <= top)


DEF_TD = re.compile(r"Interception Return|Fumble Return|Fumble Recovery|Punt Return|Kickoff Return|Return of Blocked|Blocked (Kick|Punt)|Recovered Kickoff", re.I)
OFFENSE = re.compile(r"Yd (pass|rush|run)\b", re.I)
TWO = re.compile(r"\((?:(.+?) Pass to )?([^()]+?)(?: Run)? for Two-Point Conversion\)", re.I)
FIELD_GOAL = re.compile(r"^(.+?) (\d+) Yd Field Goal", re.I)


def score_game(box, plays, scores):
    """{id: pontos} de um jogo. box = boxscore.players, plays = scoringPlays, scores = {id do time: placar}; a defesa é "D" + id do time."""
    pts, names = {}, {}
    teams = list(scores)
    defense = {t: tier(PTS["allowed"], scores[o]) for t, o in zip(teams, reversed(teams))}
    rival = dict(zip(teams, reversed(teams)))
    for side in box:
        t = str(side["team"]["id"])
        for group in side.get("statistics", []):
            for a in group.get("athletes", []):
                if not a.get("stats"):
                    continue
                v, kind = dict(zip(group["keys"], a["stats"])), group["name"]
                who = str(a["athlete"].get("id"))
                x = None
                if kind == "passing":
                    x = PTS["passYard"] * number(v["passingYards"]) + PTS["passTD"] * number(v["passingTouchdowns"]) + PTS["interception"] * number(v["interceptions"])
                    # pelo passe do adversário: às vezes a ESPN dá o sack ao time, e a nenhum jogador
                    defense[rival[t]] += PTS["sack"] * number(v.get("sacks-sackYardsLost", "").split("-")[0])
                elif kind == "rushing":
                    x = PTS["rushYard"] * number(v["rushingYards"]) + PTS["rushTD"] * number(v["rushingTouchdowns"])
                elif kind == "receiving":
                    x = PTS["reception"] * number(v["receptions"]) + PTS["recYard"] * number(v["receivingYards"]) + PTS["recTD"] * number(v["receivingTouchdowns"])
                elif kind == "fumbles":
                    x = PTS["fumbleLost"] * number(v["fumblesLost"])
                    defense[rival[t]] += PTS["takeaway"] * number(v["fumblesLost"])
                elif kind == "kicking":
                    made, tried = map(number, v["fieldGoalsMade/fieldGoalAttempts"].split("/"))
                    xp, xpa = map(number, v["extraPointsMade/extraPointAttempts"].split("/"))
                    # a distância só vem nas jogadas: aqui todo field goal vale o mínimo
                    x = PTS["fg"][0][1] * made + PTS["fgMissed"] * (tried - made) + PTS["xp"] * xp + PTS["xpMissed"] * (xpa - xp)
                elif kind == "interceptions":
                    defense[t] += PTS["takeaway"] * number(v["interceptions"])
                if x is not None:
                    pts[who] = pts.get(who, 0) + x
                    names[a["athlete"].get("displayName")] = who
    for p in plays:
        text = p.get("text") or ""
        fg = FIELD_GOAL.search(text)
        if fg:
            if fg[1] in names:
                pts[names[fg[1]]] += tier(PTS["fg"], int(fg[2])) - PTS["fg"][0][1]
            continue
        two = TWO.search(text)
        for n in (two.groups() if two else ()):
            if n in names:
                pts[names[n]] += PTS["twoPoint"]
        main, t = re.sub(r"\([^()]*\)", "", text), str((p.get("team") or {}).get("id"))
        if t in defense and not OFFENSE.search(main):
            defense[t] += PTS["defTD"] if DEF_TD.search(main) else PTS["safety"] if re.search("Safety", main, re.I) else 0
    pts.update({f"D{t}": x for t, x in defense.items()})
    return {k: round(x + 1e-9, 1) for k, x in pts.items()}


def board(season, k):
    """Jogos de uma rodada: [{id, at, state, off, note}]"""
    kind, week = k.split("-")
    d = get(f"{API}/scoreboard?seasontype={kind}&week={week}&dates={season}")
    if not d:
        return None
    return [{"id": e["id"], "at": int(datetime.fromisoformat(e["date"].replace("Z", "+00:00")).timestamp()), "state": e["status"]["type"]["state"], "off": not e["status"]["type"].get("completed"),
             "note": " ".join(n.get("headline") or "" for n in e["competitions"][0].get("notes") or [])}
            for e in d.get("events", []) if (e.get("season") or {}).get("year") == season]


def after(season, k):
    """Rodada que vem depois de k: None se a temporada acabou, "" se a ESPN ainda não mostra o Super Bowl."""
    if k in BOWL:
        return None
    if k != ROUNDS[-1]:
        return ROUNDS[ROUNDS.index(k) + 1]
    return next((b for b in BOWL if any("Super Bowl" in g["note"] for g in board(season, b) or [])), "")


def game_points(gid):
    d = get(f"{API}/summary?event={gid}")
    if not d or not (d.get("boxscore") or {}).get("players"):
        return None
    sides = d["header"]["competitions"][0]["competitors"]
    return score_game(d["boxscore"]["players"], d.get("scoringPlays") or [], {str(c["id"]): int(number(c.get("score"))) for c in sides})


def fetch_points(games):
    with ThreadPoolExecutor(8) as pool:
        return dict(zip([g["id"] for g in games], pool.map(lambda g: game_points(g["id"]), games)))


def moved(price, pts, players):
    """Preços da rodada seguinte. Quem chega agora entra no mínimo da posição; quem saiu da lista guarda o último preço, para o caso de voltar."""
    out = {who: p for who, p in price.items() if who not in players}
    for who, (_, _, pos, _) in players.items():
        low = PRICE["min"][pos]
        p = max(low, price.get(who, low))
        out[who] = round(max(low, p + PRICE["step"] * (pts[who] - p)) + 1e-9, 1) if who in pts else p
    return out


def merged(games):
    return {who: x for g in games.values() for who, x in g.items()}


def rosters(teams):
    """{id: [nome, id do time, posição, situação]} de quem pode ser escalado; None se faltou time."""
    with ThreadPoolExecutor(8) as pool:
        got = list(pool.map(lambda t: get(f"{API}/teams/{t['id']}/roster"), teams))
    if not all(got):
        return None
    out = {}
    for t, r in zip(teams, got):
        out[f"D{t['id']}"] = [t["name"], t["id"], "DEF", ""]
        for group in r["athletes"]:
            if group["position"] == "practiceSquad":
                continue
            for a in group["items"]:
                pos = POSITIONS.get(a["position"]["abbreviation"])
                if pos:
                    out[str(a["id"])] = [a["displayName"], t["id"], pos, ((a.get("injuries") or [{}])[0] or {}).get("status") or ""]
    return out


def add_stats(stats, pts):
    for who, x in pts.items():
        s = stats.get(who, [0, 0])
        stats[who] = [round(s[0] + x, 1), s[1] + 1]


def seed(season, players):
    """Preços de hoje a partir da temporada passada inteira e das rodadas já encerradas desta. No começo, a média de quem jogou
    pouco é puxada para a da posição: "seedGames" jogos de "seedMean" pontos."""
    old = {}
    for k in ROUNDS[:18]:
        add_stats(old, merged({g: p for g, p in fetch_points(board(season - 1, k)).items() if p}))
    price = {}
    for who, (total, n) in old.items():
        if who in players:
            pos = players[who][2]
            more = PRICE["seedGames"][pos]
            price[who] = round((total + PRICE["seedMean"][pos] * more) / (n + more), 1)
    price = moved(price, {}, players)
    stats = {}
    k = ROUNDS[0]
    while k:
        games = board(season, k)
        if any(g["state"] != "post" for g in games):
            return {"season": season, "stats": stats, "players": players, "rosterAt": int(time.time()), "rounds": [open_round(k, price)]}
        pts = merged({g: p for g, p in fetch_points(games).items() if p})
        add_stats(stats, pts)
        price = moved(price, pts, players)
        k = after(season, k)
    sys.exit("a temporada já acabou, ou falta a ESPN mostrar o Super Bowl")


def open_round(k, price):
    return {"k": k, **EDITIONS.get(k, {}), "price": price, "games": {}}


def refresh(d, now):
    """Põe os pontos dos jogos encerrados e abre a rodada seguinte quando a atual acaba."""
    daily = now - d.get("checked", 0) > 20 * HOUR  # a ESPN corrige estatísticas até alguns dias depois
    for r in list(d["rounds"]):
        if r.get("done") and not (daily and now - r["done"] < 4 * 24 * HOUR):
            continue
        games = board(d["season"], r["k"])
        if not games:
            continue
        ended = [g for g in games if g["state"] == "post" and not g["off"]]
        todo = [g for g in ended if g["id"] not in r["games"] or daily or now - g["at"] < 6 * HOUR]
        r["games"].update({g: p for g, p in fetch_points(todo).items() if p})
        # adiado ou cancelado não segura a rodada; sem os pontos de um jogo, espera a próxima tentativa
        if not r.get("done") and all(g["state"] == "post" for g in games) and all(g["id"] in r["games"] for g in ended):
            nxt = after(d["season"], r["k"])
            if nxt == "":
                continue  # a rodada só fecha quando dá para abrir a seguinte
            r["done"] = now
            if nxt:
                d["rounds"].append(open_round(nxt, moved(r["price"], merged(r["games"]), d["players"])))
            add_stats(d["stats"], merged(r["games"]))
    if daily:
        d["checked"] = now
    d["rounds"] = [r for i, r in enumerate(d["rounds"]) if r.get("ed") or i >= len(d["rounds"]) - KEEP]


def main():
    now = int(time.time())
    nfl = json.load(open(os.path.join(DATA, "nfl.json")))
    season = int(nfl["season"])
    teams = [t for c in nfl["conferences"] for v in c["divisions"] for t in v["teams"]]
    if "--seed" in sys.argv:
        players = rosters(teams)
        if not players:
            sys.exit("a ESPN não mandou todos os elencos")
        d = seed(season, players)
    elif os.path.exists(OUT):
        d = json.load(open(OUT))
    else:
        sys.exit("falta fantasy-nfl.json: rode com --seed")
    before = json.dumps(d)
    if d["season"] == season:
        refresh(d, now)
    if now - d.get("rosterAt", 0) > 5 * HOUR:
        players = rosters(teams)
        if players:
            # dispensado no meio da rodada: continua na lista, para o time de quem o escalou não ficar com um buraco
            on = {who for r in d["rounds"] if r.get("ed") for g in r["games"].values() for who in g}
            players.update({who: [*x[:3], "Cut"] for who, x in d.get("players", {}).items() if who not in players and (x[3] != "Cut" or who in on)})
            d.update(players=players, rosterAt=now)
    d["rules"] = RULES
    if json.dumps(d) == before:
        print("fantasy: nada mudou")
        return
    d["updated"] = now
    with open(OUT, "w") as f:
        json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    print(f"fantasy: {d['rounds'][-1]['k']}, {len(d.get('players', {}))} jogadores")


if __name__ == "__main__":
    main()
