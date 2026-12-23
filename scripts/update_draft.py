#!/usr/bin/env python3
"""Draft da NFL e da NBA, da ESPN: um arquivo por ano em site/data/draft/ (NBA em draft/nba/) e os prospects do próximo em next.json.
Ano fechado não muda mais. O ano atual é refeito a cada 20 horas, e nos dias do draft a cada execução (--force refaz tudo).
"""
import datetime as dt
import json
import os
import re
import sys
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

from update_depth import DATA, get

OUT = os.path.join(DATA, "draft")
CORE = "https://sports.core.api.espn.com/v2/sports/{}/seasons/{}/draft"
COLLEGE = "https://sports.core.api.espn.com/v2/colleges/{}"
FIRST = 2004  # antes disso quase ninguém tem id, e a lista ficaria sem fotos


# as notas de troca mudam de jeito a cada ano ("From CLE via SEA", "from N.Y. Jets", "from San Fransico through...")
TEAMS = {"ATL": 1, "Atlanta": 1, "Falcons": 1, "BUF": 2, "Buffalo": 2, "Bills": 2, "CHI": 3, "Chicago": 3, "Bears": 3, "CIN": 4, "Cincinnati": 4, "Bengals": 4,
         "CLE": 5, "Cleveland": 5, "Browns": 5, "DAL": 6, "Dallas": 6, "Cowboys": 6, "DEN": 7, "Denver": 7, "Broncos": 7, "DET": 8, "Detroit": 8, "Lions": 8,
         "GB": 9, "Green Bay": 9, "Packers": 9, "TEN": 10, "Tennessee": 10, "Titans": 10, "IND": 11, "Indianapolis": 11, "Indinapolis": 11, "Colts": 11,
         "KC": 12, "Kansas City": 12, "Chiefs": 12, "LV": 13, "OAK": 13, "Oakland": 13, "Raiders": 13, "LAR": 14, "LA": 14, "STL": 14, "St. Louis": 14, "Rams": 14,
         "MIA": 15, "Miami": 15, "Dolphins": 15, "MIN": 16, "MINN": 16, "Minnesota": 16, "Vikings": 16, "NE": 17, "New England": 17, "Patriots": 17,
         "NO": 18, "New Orleans": 18, "Saints": 18, "NYG": 19, "N.Y. Giants": 19, "NY Giants": 19, "New York Giants": 19, "Giants": 19,
         "NYJ": 20, "N.Y. Jets": 20, "NY Jets": 20, "New York Jets": 20, "Jets": 20, "PHI": 21, "Philadelphia": 21, "Eagles": 21,
         "ARI": 22, "Arizona": 22, "Cardinals": 22, "PIT": 23, "Pittsburgh": 23, "Steelers": 23, "LAC": 24, "SD": 24, "San Diego": 24, "Chargers": 24,
         "SF": 25, "San Francisco": 25, "San Fransico": 25, "49ers": 25, "SEA": 26, "Seattle": 26, "Seahawks": 26, "TB": 27, "Tampa Bay": 27, "Buccaneers": 27,
         "WSH": 28, "WAS": 28, "Washington": 28, "Redskins": 28, "CAR": 29, "Carolina": 29, "Panthers": 29, "JAX": 30, "JAC": 30, "Jacksonville": 30, "Jaguars": 30,
         "BAL": 33, "Baltimore": 33, "Ravens": 33, "HOU": 34, "Houston": 34, "Texans": 34}
NBA_TEAMS = {i: names.split("|") for i, names in {
    1: "ATL|Atlanta|Hawks", 2: "BOS|Boston|Celtics", 3: "NO|NOP|New Orleans|Pelicans", 4: "CHI|Chicago|Bulls", 5: "CLE|Cleveland|Cavaliers", 6: "DAL|Dallas|Mavericks",
    7: "DEN|Denver|Nuggets", 8: "DET|Detroit|Pistons", 9: "GS|GSW|Golden State|Warriors", 10: "HOU|Houston|Houson|Rockets", 11: "IND|Indiana|Pacers",
    12: "LAC|LA Clippers|L.A. Clippers|Clippers", 13: "LAL|LA Lakers|L.A. Lakers|Lakers", 14: "MIA|Miami|Heat", 15: "MIL|Milwaukee|Bucks", 16: "MIN|Minnesota|Timberwolves",
    17: "BKN|BRK|NJ|Brooklyn|New Jersey|Nets", 18: "NY|NYK|New York|NY Knicks|Knicks", 19: "ORL|Orlando|Magic", 20: "PHI|Philadelphia|Sixers|76ers", 21: "PHX|Phoenix|Suns",
    22: "POR|Portland|Trail Blazers", 23: "SAC|Sacramento|Kings", 24: "SA|SAS|San Antonio|Spurs", 25: "OKC|Oklahoma City|Thunder|Seattle|SuperSonics",
    26: "UTAH|UTA|UTH|Utah|Jazz", 27: "WSH|WAS|Washington|Wizards", 28: "TOR|Toronto|Raptors", 29: "MEM|Memphis|Grizzlies", 30: "CHA|Charlotte|Hornets|Bobcats"}.items()}


def finder(lead, teams):
    """Acha nas notas o time que vem depois de "lead" (from, traded to...)."""
    by_name = {k.lower(): str(v) for k, v in teams.items()}
    rx = re.compile(lead + r"\s+(?:the\s+)?(" + "|".join(re.escape(t) for t in sorted(teams, key=len, reverse=True)) + r")\b", re.I)

    def find(note):
        m = rx.search(note or "")
        return by_name[m[1].lower()] if m else None
    return find


nba_names = {n: i for i, names in NBA_TEAMS.items() for n in names}
nfl_from, nba_from = finder(r"\b(?:from|fr)", TEAMS), finder(r"\bfrom", nba_names)
nba_via, nba_to = finder(r"\bvia", nba_names), finder(r"\btraded to", nba_names)


def owners(lg, note, team):
    """(time que ficou com o jogador, time de quem veio a pick ou None se ela não foi trocada)"""
    if lg == "nfl":
        i = nfl_from(note)
        return team, i if i != team else None
    # na NBA quase metade das trocas é feita na noite do draft: um time escolhe e o jogador já vai para outro
    last = nba_to(note) or team
    first = nba_from(note) or (nba_via(note) if last == team else None) or team
    return last, first if first != last else None


# prospects da NBA: a ESPN não tem lista (a de 2027 veio vazia em 23/12/2026); quando tiver, entra sozinha
LEAGUES = {
    "nfl": {"path": "football/leagues/nfl", "out": OUT, "live": ((4, 20), (5, 3))},
    "nba": {"path": "basketball/leagues/nba", "out": os.path.join(OUT, "nba"), "live": ((6, 20), (7, 10))},
}


def ref(o):
    return ((o or {}).get("$ref") or "").replace("http://", "https://")


def ref_id(o):
    m = re.search(r"/(\d+)(?:\?|$)", ref(o))
    return m[1] if m else None


@lru_cache(None)
def college(i):
    d = get(COLLEGE.format(i)) or {}
    return d.get("shortName") or d.get("name")


def player(d):
    """[id da ESPN ou None, nome, posição, id da faculdade, faculdade]"""
    pid = next((m[1] for m in (re.search(r"/id/(\d+)", x.get("href", "")) for x in d.get("links") or []) if m), None) or ref_id(d.get("athlete"))
    name = d.get("displayName") or ""
    if name.isupper():
        name = name.title()
    cid = ref_id(d.get("college")) or ref_id(d.get("team"))
    return [pid, name, (d.get("position") or {}).get("abbreviation"), cid, college(cid) if cid else None]


def picks(lg, year):
    d = get(CORE.format(LEAGUES[lg]["path"], year) + "/rounds")
    todo = [p for r in (d or {}).get("items", []) for p in r.get("picks", [])]
    with ThreadPoolExecutor(8) as ex:
        ath = list(ex.map(lambda p: get(ref(p["athlete"])) if p.get("athlete") else None, todo))
        if any(p.get("athlete") and not a for p, a in zip(todo, ath)):
            return None  # faltou alguém: tenta de novo na próxima
        who = list(ex.map(lambda a: player(a) if a else [None, None, None, None, None], ath))
    # rodada, pick geral, time, dono original da pick, compensatória (0 ou 1), jogador
    out = []
    for p, w in zip(todo, who):
        note = p.get("tradeNote") or ""
        out.append([p["round"], p["overall"], *owners(lg, note, ref_id(p.get("team"))), int("compensatory" in note.lower()), *w])
    return out


def prospects(lg, year):
    d = get(CORE.format(LEAGUES[lg]["path"], year) + "/athletes?limit=300")
    with ThreadPoolExecutor(8) as ex:
        ath = [a for a in ex.map(lambda x: get(ref(x)), (d or {}).get("items", [])) if a]
        rank = [next((int(x.get("value") or 0) for x in a.get("attributes") or [] if x.get("name") == "overall"), 0) for a in ath]
        who = list(ex.map(player, ath))
    return sorted([[r, *w] for r, w in zip(rank, who) if r], key=lambda x: x[0])


def write(folder, name, data):
    with open(os.path.join(folder, name), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def name_key(s):
    return "".join(c for c in unicodedata.normalize("NFD", s or "") if c.isalnum()).lower()


def fill_ids(out):
    """A ESPN não liga ao jogador muitas escolhas da NBA que vieram de fora do college (Doncic, Jokic...): acha pelo nome em quem está na liga."""
    try:
        with open(os.path.join(DATA, "players-nba.json"), encoding="utf-8") as f:
            players = json.load(f)
    except (OSError, ValueError):
        return
    ids = {}
    for p in players:
        ids.setdefault(name_key(p["n"]), set()).add(p["id"])
    years = {}
    for name in os.listdir(out):
        if name[:4].isdigit():
            with open(os.path.join(out, name), encoding="utf-8") as f:
                years[name] = json.load(f)
    words = {p["id"]: {name_key(w) for w in p["n"].split()} for p in players}
    changed = dict.fromkeys(years, 0)
    for name, rows in years.items():
        for r in rows:
            if r[5] in words and not words[r[5]] & {name_key(w) for w in r[6].split()}:  # id de outra pessoa (Turiaf vinha com o de Drummond)
                r[5] = None
                changed[name] += 1
    used = {r[5] for rows in years.values() for r in rows}
    for name, rows in years.items():
        for r in rows:
            who = ids.get(name_key(r[6])) or ()
            if not r[5] and len(who) == 1 and not used & who:  # nome repetido (pai e filho) fica sem
                r[5] = next(iter(who))
                changed[name] += 1
        if changed[name]:
            write(out, name, rows)
            print(f"draft nba {name[:4]}: {changed[name]} ids acertados pelo nome")


def update(lg, force):
    out = LEAGUES[lg]["out"]
    os.makedirs(out, exist_ok=True)
    today = dt.date.today()
    try:
        with open(os.path.join(out, "next.json"), encoding="utf-8") as f:
            old = json.load(f)
    except (OSError, ValueError):
        old = {}
    first, last = LEAGUES[lg]["live"]
    live = first <= (today.month, today.day) <= last
    fresh = time.time() - old.get("updated", 0) < 20 * 3600 and not live
    for year in range(FIRST, today.year + 1):
        path = os.path.join(out, f"{year}.json")
        if os.path.exists(path) and not force and (year < today.year or fresh):
            continue
        rows = picks(lg, year)
        if rows:
            write(out, f"{year}.json", rows)
        print(f"draft {lg} {year}: {len(rows or [])} picks")
    if fresh and not force:
        return
    years = [y for y in range(FIRST, today.year + 1) if os.path.exists(os.path.join(out, f"{y}.json"))]
    # até o draft do ano acontecer, o próximo é o deste ano
    nxt = years[-1] + 1 if years else today.year
    rows = prospects(lg, nxt) or (old.get("prospects") if old.get("year") == nxt else [])
    write(out, "next.json", {"updated": int(time.time()), "years": years, "year": nxt, "prospects": rows})
    print(f"prospects {lg} {nxt}: {len(rows)}")


def main():
    only = [a for a in sys.argv[1:] if a in LEAGUES]
    for lg in only or LEAGUES:
        update(lg, "--force" in sys.argv)
        if lg == "nba":
            fill_ids(LEAGUES[lg]["out"])


if __name__ == "__main__":
    main()
