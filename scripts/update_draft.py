#!/usr/bin/env python3
"""Draft da NFL, da ESPN: um arquivo por ano em site/data/draft/ e os prospects do próximo em site/data/draft/next.json.
Ano fechado não muda mais. O ano atual é refeito a cada 20 horas, e nos dias do draft a cada execução (--force refaz tudo).
"""
import datetime as dt
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache

from update_depth import DATA, get

OUT = os.path.join(DATA, "draft")
BASE = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/{}/draft"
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
ORIGIN = re.compile(r"\b(?:from|fr)\s+(" + "|".join(re.escape(t) for t in sorted(TEAMS, key=len, reverse=True)) + r")\b", re.I)
BY_NAME = {k.lower(): str(v) for k, v in TEAMS.items()}


def origin(note, team):
    """Time que era dono da pick, ou None se ela não foi trocada."""
    m = ORIGIN.search(note or "")
    i = BY_NAME[m[1].lower()] if m else None
    return i if i != team else None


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


def picks(year):
    d = get(BASE.format(year) + "/rounds")
    todo = [p for r in (d or {}).get("items", []) for p in r.get("picks", [])]
    with ThreadPoolExecutor(8) as ex:
        ath = list(ex.map(lambda p: get(ref(p["athlete"])) if p.get("athlete") else None, todo))
        if any(p.get("athlete") and not a for p, a in zip(todo, ath)):
            return None  # faltou alguém: tenta de novo na próxima
        who = list(ex.map(lambda a: player(a) if a else [None, None, None, None, None], ath))
    # rodada, pick geral, time, dono original da pick, compensatória (0 ou 1), jogador
    out = []
    for p, w in zip(todo, who):
        team, note = ref_id(p.get("team")), p.get("tradeNote") or ""
        out.append([p["round"], p["overall"], team, origin(note, team), int("compensatory" in note.lower()), *w])
    return out


def prospects(year):
    d = get(BASE.format(year) + "/athletes?limit=300")
    with ThreadPoolExecutor(8) as ex:
        ath = [a for a in ex.map(lambda x: get(ref(x)), (d or {}).get("items", [])) if a]
        rank = [next((int(x.get("value") or 0) for x in a.get("attributes") or [] if x.get("name") == "overall"), 0) for a in ath]
        who = list(ex.map(player, ath))
    return sorted([[r, *w] for r, w in zip(rank, who) if r], key=lambda x: x[0])


def write(name, data):
    with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def main():
    os.makedirs(OUT, exist_ok=True)
    force = "--force" in sys.argv
    today = dt.date.today()
    try:
        with open(os.path.join(OUT, "next.json"), encoding="utf-8") as f:
            old = json.load(f)
    except (OSError, ValueError):
        old = {}
    live = today.month == 4 and today.day >= 20 or today.month == 5 and today.day <= 3
    fresh = time.time() - old.get("updated", 0) < 20 * 3600 and not live
    for year in range(FIRST, today.year + 1):
        path = os.path.join(OUT, f"{year}.json")
        if os.path.exists(path) and not force and (year < today.year or fresh):
            continue
        rows = picks(year)
        if rows:
            write(f"{year}.json", rows)
        print(f"draft {year}: {len(rows or [])} picks")
    if fresh and not force:
        return
    years = [y for y in range(FIRST, today.year + 1) if os.path.exists(os.path.join(OUT, f"{y}.json"))]
    # até o draft do ano acontecer, o próximo é o deste ano
    nxt = years[-1] + 1 if years else today.year
    rows = prospects(nxt) or (old.get("prospects") if old.get("year") == nxt else [])
    write("next.json", {"updated": int(time.time()), "years": years, "year": nxt, "prospects": rows})
    print(f"prospects {nxt}: {len(rows)}")


if __name__ == "__main__":
    main()
