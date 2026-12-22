#!/usr/bin/env python3
"""Liga o nome de cada jogador das movimentações da NFL ao id da ESPN (foto e página do jogador).
O /transactions da ESPN só manda texto, sem id. Grava site/data/athletes-nfl.json.
Só roda se os dados tiverem mais de 12 horas, a não ser com --force.
"""
import datetime as dt
import json
import os
import re
import sys
import time
import unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from update_depth import DATA, get

OUT = os.path.join(DATA, "athletes-nfl.json")
TX = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/transactions?limit=1000&season={}&page={}"
ATHLETES = "https://sports.core.api.espn.com/v3/sports/football/nfl/athletes?limit=1000&page={}"
ATHLETE = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/athletes/{}"


def key(name):
    """Igual ao txKey do site/transactions.js: sem acento, pontuação nem sufixo (Jr., III)."""
    s = unicodedata.normalize("NFD", name or "")
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"[^a-z0-9 ]", "", s.replace("-", " ")).strip()
    return re.sub(r"\s+", " ", re.sub(r"\s(jr|sr|ii|iii|iv|v)$", "", s))


def pages(url, *args):
    first = get(url.format(*args, 1))
    if not first:
        return []
    with ThreadPoolExecutor(6) as ex:
        rest = ex.map(lambda p: get(url.format(*args, p)), range(2, (first.get("pageCount") or 1) + 1))
        return [first, *[r for r in rest if r]]


def main():
    old = {}
    if os.path.exists(OUT):
        try:
            old = json.load(open(OUT))
        except ValueError:
            old = {}
    if "--force" not in sys.argv and time.time() - old.get("updated", 0) < 12 * 3600:
        print("athletes-nfl.json tem menos de 12 horas, nada a fazer")
        return
    year = dt.date.today().year
    text = " ".join(t.get("description", "") for y in (year, year - 1) for d in pages(TX, y) for t in d.get("transactions", []))
    text = f" {key(text)} "
    by_name = defaultdict(list)
    for d in pages(ATHLETES):
        for a in d.get("items", []):
            k = key(a.get("fullName"))
            if " " in k and f" {k} " in text:
                by_name[k].append(a)
    names = {}
    doubt = {}
    for k, xs in by_name.items():
        xs = [a for a in xs if a.get("active")] or xs
        if len(xs) == 1:
            names[k] = str(xs[0]["id"])
        else:
            doubt[k] = [str(a["id"]) for a in xs]
    # nomes repetidos: guarda a posição de cada um, e o site escolhe pela posição escrita na movimentação
    with ThreadPoolExecutor(6) as ex:
        ids = [i for v in doubt.values() for i in v]
        pos = dict(zip(ids, ex.map(lambda i: ((get(ATHLETE.format(i)) or {}).get("position") or {}).get("abbreviation"), ids)))
    for k, v in doubt.items():
        names[k] = [[i, pos[i]] for i in v if pos.get(i)]
    print(f"nomes: {len(names)}, repetidos: {len(doubt)}")
    if len(names) < len(old.get("names", {})) // 2 or not names:
        print("poucos nomes, mantém o arquivo anterior")
        return
    with open(OUT, "w") as f:
        json.dump({"updated": int(time.time()), "names": dict(sorted(names.items()))}, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
