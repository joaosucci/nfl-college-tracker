"""Dados das ligas de futebol para site/data: tabela, jogos por rodada, elencos com números, estatísticas dos times e técnicos.
Quem chama é o update_data.py (dados da liga), o schedule.py (calendário) e o update_stadiums.py. Liga nova: uma entrada em LEAGUES."""
from __future__ import annotations

import datetime as dt
import json
import re
import statistics
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

# path = liga na ESPN; wiki = artigo da temporada na Wikipedia em inglês (zonas da tabela, técnicos e estádios)
# club_wiki = artigo da temporada de cada clube (transferências)
# zones = zonas usadas enquanto o artigo não responde: posição -> zona (nomes em ZONES, no site/soccer.js)
LEAGUES = {
    "bra": {
        "path": "soccer/bra.1", "name": "Brasileirão", "wiki": "{y}_Campeonato_Brasileiro_Série_A", "club_wiki": "{y} {club} season",
        "zones": {**{n: "lib" for n in range(1, 5)}, 5: "lib2", 6: "lib2", **{n: "sula" for n in range(7, 13)}, **{n: "reb" for n in range(17, 21)}},
    },
}
# nomes que a Wikipedia escreve diferente da ESPN
WIKI_TEAM = {"atleticomineiro": "atleticomg"}
SHOW_NEXT = dt.timedelta(days=14)  # a temporada nova só entra no lugar da que acabou quando falta isto para o primeiro jogo

POS = {"G": "GOL", "D": "DEF", "M": "MEI", "F": "ATA"}
PLAYER_KEYS = {
    "gp": "appearances", "sub": "subIns", "g": "totalGoals", "a": "goalAssists", "sh": "totalShots", "sot": "shotsOnTarget", "off": "offsides", "fc": "foulsCommitted",
    "fs": "foulsSuffered", "yc": "yellowCards", "rc": "redCards", "og": "ownGoals", "sv": "saves", "sf": "shotsFaced", "gc": "goalsConceded",
}
# "pg" = a ESPN manda o total e o site mostra por jogo
OFF_KEYS = {"gpg": "avgGoals", "xg": "avgExpectedGoals", "poss": "possessionPct"}
OFF_PER_GAME = {"sh": "totalShots", "sot": "shotsOnTarget", "bc": "bigChanceCreated", "cor": "wonCorners"}
DEF_KEYS = {"gpg": "avgGoalsConceded", "xg": "avgExpectedGoalsConceded", "cs": "cleanSheet", "yc": "yellowCards", "rc": "redCards"}
DEF_PER_GAME = {"sv": "saves", "tkl": "totalTackles", "int": "interceptions", "fc": "foulsCommitted"}


def site(lg: str) -> str:
    return f"https://site.api.espn.com/apis/site/v2/sports/{LEAGUES[lg]['path']}"


def core(lg: str) -> str:
    sport, league = LEAGUES[lg]["path"].split("/")
    return f"https://sports.core.api.espn.com/v2/sports/{sport}/leagues/{league}"


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower())


def _short(v):
    v = round(float(v), 2)
    return int(v) if v.is_integer() else v


# ---------------------------------------------------------------- temporada

def season(lg: str, get_json, now: dt.datetime) -> tuple[int, dt.date, dt.date]:
    """(ano, começo, fim) da temporada que o site mostra. A ESPN vira o ano semanas antes do primeiro jogo, com a tabela zerada."""
    league = get_json(f"{site(lg)}/scoreboard")["leagues"][0]
    s = league["season"]
    a, b = (dt.date.fromisoformat(s[k][:10]) for k in ("startDate", "endDate"))
    days = [d for d in league.get("calendar", []) if isinstance(d, str)]
    if days and now.date() < dt.date.fromisoformat(min(days)[:10]) - SHOW_NEXT:
        return s["year"] - 1, a.replace(year=a.year - 1), b.replace(year=b.year - 1)
    return s["year"], a, b


# ---------------------------------------------------------------- classificação

def standings(lg: str, get_json, year: int) -> list:
    st = get_json(f"https://site.api.espn.com/apis/v2/sports/{LEAGUES[lg]['path']}/standings?season={year}")

    def team(e):
        t, s = e["team"], {x.get("type"): x.get("summary") or x.get("displayValue") for x in e["stats"]}
        return {"id": str(t["id"]), "name": t["displayName"], "short": t.get("shortDisplayName") or t["displayName"], "abbr": t.get("abbreviation"),
                "logo": (t.get("logos") or [{}])[0].get("href"), "seed": s.get("rank"), "record": "-".join(s.get(k) or "0" for k in ("wins", "ties", "losses")),
                "pts": s.get("points"), "gp": s.get("gamesplayed"), "w": s.get("wins"), "d": s.get("ties"), "l": s.get("losses"),
                "pf": s.get("pointsfor"), "pa": s.get("pointsagainst"), "diff": s.get("pointdifferential")}

    groups = [{"name": c["name"] if len(st["children"]) > 1 else LEAGUES[lg]["name"], "abbr": "", "teams": [team(e) for e in c["standings"]["entries"]]} for c in st["children"]]
    for g in groups:
        g["teams"].sort(key=lambda t: int(t["seed"] or 99))
    return groups


# ---------------------------------------------------------------- jogadores e times

def _splits(d: dict) -> dict:
    return {s["name"]: s.get("value") for c in ((d or {}).get("splits") or {}).get("categories", []) for s in c.get("stats", [])}


RECENT = dt.timedelta(hours=36)  # a ESPN ainda corrige o jogo no dia seguinte: até lá ele é lido de novo


def match_totals(lg: str, get_json, year: int, games: list, saved: dict, now: dt.datetime) -> tuple[dict, dict]:
    """Soma os números de cada jogador jogo a jogo: o total da ESPN só conta o clube em que ele mais jogou, e some com quem saiu.
    games = [(id, data)]. Devolve (o que guardar, {id do jogador: total com os jogos recentes})."""
    if saved.get("season") != year:
        saved = {"season": year, "done": [], "p": {}}
    done = set(saved["done"])
    todo = [(gid, day) for gid, day in games if gid not in done and day < now - dt.timedelta(minutes=100)]

    def read(g):
        try:
            d = get_json(f"{site(lg)}/summary?event={g[0]}")
        except RuntimeError:
            return g, None
        status = d["header"]["competitions"][0]["status"]["type"]
        return g, d.get("rosters") or [] if status.get("completed") else None

    def add(people, rosters, day):
        for side in rosters or []:
            xs = side.get("roster") or []
            crowded = sum(1 for x in xs if x.get("starter")) > 11
            for x in xs:
                v = {s["name"]: s.get("value") for s in x.get("stats") or []}
                # titular repetido com outro id: vem sem lugar na formação
                if not v.get("appearances") or (crowded and x.get("starter") and not int(x.get("formationPlace") or 0)):
                    continue
                a = x["athlete"]
                p = people.setdefault(str(a["id"]), {"d": "", "c": {}})
                club = p["c"].setdefault(str(side["team"]["id"]), {"a": day, "b": day, "s": {}})
                club["a"], club["b"] = min(club["a"], day), max(club["b"], day)
                if day >= p["d"]:
                    pos = (x.get("position") or {}).get("abbreviation")
                    p.update({"d": day, "n": a["displayName"], "t": str(side["team"]["id"]), "j": x.get("jersey"), **({"p": pos} if pos and pos != "SUB" else {})})
                for k, n in PLAYER_KEYS.items():
                    if v.get(n):
                        club["s"][k] = _short(club["s"].get(k, 0) + v[n])

    fresh = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for (gid, day), rosters in pool.map(read, todo):
            if rosters and day < now - RECENT:
                add(saved["p"], rosters, day.strftime("%Y-%m-%d"))
                done.add(gid)
            elif rosters:
                fresh.append((rosters, day.strftime("%Y-%m-%d")))
    keep = {"season": year, "done": sorted(done), "p": saved["p"]}
    total = json.loads(json.dumps(saved["p"]))
    for rosters, day in fresh:
        add(total, rosters, day)
    for p in total.values():
        clubs = sorted(p["c"].items(), key=lambda c: c[1]["a"])
        # jogando pelos dois clubes na mesma época: são dois xarás com o mesmo id na ESPN, e fica o que mais jogou
        if any(x["b"] > y["a"] for (_, x), (_, y) in zip(clubs, clubs[1:])):
            clubs = [max(clubs, key=lambda c: c[1]["s"].get("gp", 0))]
            p["t"] = clubs[0][0]
        p["c"], p["s"] = clubs, {}
        for _, c in clubs:
            for k, v in c["s"].items():
                p["s"][k] = _short(p["s"].get(k, 0) + v)
    return keep, total


def line_position(abbr: str | None) -> str | None:
    """Posição no campo ("CD-L", "AM", "LW") -> as quatro do site."""
    a = (abbr or "").split("-")[0]
    if a in ("G", "GK"):
        return "GOL"
    if a in ("D", "CD", "LB", "RB", "CB", "LWB", "RWB", "SW"):
        return "DEF"
    if a in ("M", "DM", "CM", "AM", "LM", "RM"):
        return "MEI"
    return "ATA" if a in ("F", "CF", "LF", "RF", "LW", "RW", "ST", "S") else None


def players(lg: str, get_json, year: int, teams: list, totals: dict) -> list:
    """Elencos com os números da temporada. Quem saiu do clube no meio do ano some do elenco: os artilheiros e garçons que faltam vêm da lista da liga."""
    def one(tid):
        now = get_json(f"{site(lg)}/teams/{tid}/roster?season={year}").get("athletes", [])
        # antes do primeiro jogo a ESPN ainda não montou o elenco do ano: vale o do ano passado, sem os números
        return tid, now or [{**a, "statistics": None} for a in get_json(f"{site(lg)}/teams/{tid}/roster?season={year - 1}").get("athletes", [])]

    out = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        for tid, roster in pool.map(one, teams):
            for a in roster:
                v = _splits(a.get("statistics"))
                p = {"id": str(a["id"]), "n": a.get("displayName"), "t": tid, "p": POS.get((a.get("position") or {}).get("abbreviation")), "j": a.get("jersey"), "age": a.get("age"),
                     "nat": a.get("citizenship")}
                p.update(totals[p["id"]]["s"] if p["id"] in totals else {k: _short(v[n]) for k, n in PLAYER_KEYS.items() if v.get(n)})
                p = {k: x for k, x in p.items() if x is not None}
                # quem trocou de clube aparece em dois elencos: vale o do último jogo
                if p["id"] not in out or (totals[p["id"]]["t"] == tid if p["id"] in totals else p.get("gp", 0) > out[p["id"]].get("gp", 0)):
                    out[p["id"]] = p
    for pid, x in totals.items():  # jogou e já saiu
        if pid not in out:
            out[pid] = {k: v for k, v in {"id": pid, "n": x["n"], "t": x["t"], "p": line_position(x.get("p")), "j": x.get("j"), **x["s"]}.items() if v is not None}
    for pid, x in totals.items():  # mais de um clube na temporada: [clube, primeiro jogo, último, jogos, gols, assistências]
        if len(x["c"]) > 1:
            out[pid]["c"] = [[tid, c["a"], c["b"], *(c["s"].get(k, 0) for k in ("gp", "g", "a"))] for tid, c in x["c"]]
    for p in out.values():
        if p.get("g") or p.get("a"):
            p["ga"] = p.get("g", 0) + p.get("a", 0)
        if p.get("p") == "GOL" and p.get("sv"):
            p["svp"] = _short(100 * p["sv"] / (p["sv"] + p.get("gc", 0)))
    return list(out.values())


def team_stats(lg: str, get_json, year: int, teams: list) -> dict:
    """"off" é o que o time faz com a bola; "def", o que ele sofre e o que faz sem ela."""
    def one(tid):
        try:
            v = _splits(get_json(f"{core(lg)}/seasons/{year}/types/1/teams/{tid}/statistics"))
        except RuntimeError:
            return tid, None
        n = v.get("appearances")
        if not n:
            return tid, None
        row = {}
        for side, keys, per in (("off", OFF_KEYS, OFF_PER_GAME), ("def", DEF_KEYS, DEF_PER_GAME)):
            row[side] = {k: _short(v[x]) for k, x in keys.items() if v.get(x) is not None}
            row[side].update({k: _short(v[x] / n) for k, x in per.items() if v.get(x) is not None})
        if v.get("totalPasses"):
            row["off"]["pass"] = _short(100 * v["accuratePasses"] / v["totalPasses"])
        return tid, row

    with ThreadPoolExecutor(max_workers=6) as pool:
        return {tid: row for tid, row in pool.map(one, teams) if row}


# ---------------------------------------------------------------- jogos por rodada

def rounds(games: list) -> list | None:
    """Separa os jogos por rodada. A ESPN não manda o número: os ids foram criados rodada a rodada, então cada leva de n/2 ids seguidos é uma rodada
    com todos os times. O jogo adiado que ganha outro id fica na rodada do original ("o" guarda o id antigo). None se as levas não fecharem."""
    by_pair = {}
    for g in sorted(games, key=lambda g: int(g.get("o") or g["i"])):
        old = by_pair.get(tuple(g["t"]))
        if old:
            g = {**(g if int(g["i"]) > int(old["i"]) else old), "o": old.get("o") or old["i"]}
        by_pair[tuple(g["t"])] = g
    games = sorted(by_pair.values(), key=lambda g: int(g.get("o") or g["i"]))
    n = len({t for g in games for t in g["t"]})
    if not n or n % 2 or len(games) % (n // 2):
        return None
    parts = [games[i:i + n // 2] for i in range(0, len(games), n // 2)]
    if any(len({t for g in part for t in g["t"]}) != n for part in parts):
        return None
    # a ordem é a da data em que a maior parte da rodada se joga: um adiado não muda o número dela
    parts.sort(key=lambda part: statistics.median(dt.datetime.fromisoformat(g["d"].replace("Z", "+00:00")).timestamp() for g in part))
    return [{"k": f"r-{i}", "n": f"Rodada {i}", "games": sorted(part, key=lambda g: g["d"])} for i, part in enumerate(parts, 1)]


# ---------------------------------------------------------------- Wikipedia: zonas, técnicos e estádios

def wiki_page(title: str) -> str | None:
    """Texto do artigo, "" se ele não existe e None se a Wikipedia não respondeu."""
    req = urllib.request.Request(f"https://en.wikipedia.org/w/index.php?title={urllib.parse.quote(title)}&action=raw", headers={"User-Agent": "Mozilla/5.0 (compatible; sports-site)"})
    for wait in (2, 8, 0):  # a Wikipedia às vezes recusa por alguns segundos
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return ""
        except OSError:
            pass
        time.sleep(wait)
    return None


def wiki(lg: str, year: int) -> str:
    """Artigo da temporada da liga."""
    return wiki_page(LEAGUES[lg]["wiki"].format(y=year)) or ""


ZONE_WORDS = ((r"relegat", "reb"), (r"Libertadores.*group", "lib"), (r"Libertadores", "lib2"), (r"Sudamericana", "sula"))


def zones(raw: str) -> dict:
    """{posição: zona} da tabela do artigo. Inclui a vaga que veio de copa, no lugar em que o time terminou."""
    kind = {}
    for code, text in re.findall(r"\|\s*text_([\w-]+?)\s*=([^\n]*)", raw):
        kind[code] = next((z for pattern, z in ZONE_WORDS if re.search(pattern, text, re.I)), None)
    return {int(n): kind[code] for n, code in re.findall(r"\|\s*result(\d+)\s*=\s*([\w-]+)", raw) if kind.get(code)}


def _plain(cell: str) -> str:
    cell = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->|\{\{[^{}]*\}\}|<[^>]+>", "", cell, flags=re.S)
    return re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]+)\]\]", r"\1", cell).replace("'''", "").strip()


def table(raw: str, head: str) -> list:
    """Linhas da primeira tabela depois do título "head", com as células mescladas (rowspan) repetidas. Só o texto."""
    at = re.search(rf"==+\s*{head}[^=\n]*==+", raw)
    body = raw[at.end():] if at else ""
    body = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", body[body.find("{|"):body.find("\n|}")], flags=re.S)
    rows, held = [], {}
    for chunk in body.split("\n|-")[1:]:
        cells = [c for c in re.split(r"\n\|(?!\})|\|\|", chunk)[1:]]
        if not cells or "\n!" in chunk:
            continue
        row, i = [], 0
        while cells or held.get(i, (0,))[0]:
            left, text = held.get(i, (0, ""))
            if left:
                held[i] = (left - 1, text)
            elif cells:
                cell = cells.pop(0)
                span = re.match(r'[^\[{]*rowspan\s*=\s*"?(\d+)', cell)
                attrs = re.match(r"[^\[{|]*=[^\[{|]*\|(?!\|)", cell)
                text = _plain(cell[attrs.end():] if attrs else cell)
                if span:
                    held[i] = (int(span.group(1)) - 1, text)
            row.append(text)
            i += 1
        rows.append(row)
    return rows


def by_team(rows: list, teams: list) -> dict:
    """{id: linha}, achando o time pelo nome."""
    ids = {norm(n): t["id"] for t in teams for n in (t["name"], t["short"])}
    out = {}
    for r in rows:
        name = norm(r[0]) if r else ""
        tid = ids.get(WIKI_TEAM.get(name, name))
        if tid:
            out[tid] = r
    return out


def coaches(raws: list, teams: list) -> dict:
    """Técnico de cada time. Os artigos vêm do mais novo para o mais velho: entre as temporadas, a troca aparece primeiro no da próxima."""
    out = {}
    for raw in raws:
        for tid, r in by_team(table(raw, "Personnel"), teams).items():
            name = re.sub(r"\s*\(.*?\)", "", r[1]).strip() if len(r) > 1 else ""
            if name and not re.search(r"vacant|interim|TBD", name, re.I):
                out.setdefault(tid, {"head": {"name": name}, "staff": []})
    return out


def stadiums(raws: list, teams: list) -> dict:
    """Estádio, cidade, gramado e capacidade: colunas time, cidade, estado, estádio, gramado e capacidade."""
    out = {}
    for raw in raws:
        for tid, r in by_team(table(raw, "Stadiums"), teams).items():
            if len(r) >= 6:
                cap = re.sub(r"\D", "", r[5])
                out.setdefault(tid, {"name": r[3], "city": r[1], "grass": not re.search("artificial", r[4], re.I), "indoor": False, "capacity": int(cap) if cap else None})
    return out


# ---------------------------------------------------------------- tudo junto

def build(lg: str, get_json, now: dt.datetime, saved: dict, plan: dict, matches: dict) -> tuple[dict, list, dict, dict]:
    """(data/<liga>.json, data/players-<liga>.json, técnicos, data/matches-<liga>.json). plan = data/schedule-<liga>.json; matches = a soma já guardada."""
    year = season(lg, get_json, now)[0]
    groups = standings(lg, get_json, year)
    teams = [t for g in groups for t in g["teams"]]
    ids = [t["id"] for t in teams]
    raws = [wiki(lg, year + 1), wiki(lg, year)]
    z = zones(raws[1]) or (saved.get("zones") if saved.get("season") == year else None) or LEAGUES[lg]["zones"]
    d = {"season": year, "conferences": groups, "zones": z, "teamStats": team_stats(lg, get_json, year, ids)}
    games = [(g["i"], dt.datetime.fromisoformat(g["d"].replace("Z", "+00:00"))) for w in plan.get("weeks", []) for g in w["games"]] if plan.get("season") == year else []
    keep, totals = match_totals(lg, get_json, year, games, matches, now)
    return d, players(lg, get_json, year, ids, totals), coaches([*raws, wiki(lg, year - 1)], teams), keep
