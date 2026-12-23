#!/usr/bin/env python3
"""Liga o nome de cada jogador das movimentações da NFL e da NBA ao id da ESPN (foto e página do jogador).
O /transactions da ESPN só manda texto, sem id. Grava site/data/athletes-<liga>.json.
Só roda se os dados tiverem mais de 12 horas, a não ser com --force.
"""
import datetime as dt
import difflib
import json
import os
import re
import sys
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

from espn_search import key, players
from update_depth import DATA, get

SPORT = {"nfl": "football", "nba": "basketball"}
TX = "https://site.api.espn.com/apis/site/v2/sports/{}/{}/transactions?limit=1000&season={}&page={}"
ATHLETES = "https://sports.core.api.espn.com/v3/sports/{}/{}/athletes?limit=1000&page={}"
ATHLETE = "https://sports.core.api.espn.com/v2/sports/{}/leagues/{}/athletes/{}"


def pages(url, *args):
    first = get(url.format(*args, 1))
    if not first:
        return []
    with ThreadPoolExecutor(6) as ex:
        rest = ex.map(lambda p: get(url.format(*args, p)), range(2, (first.get("pageCount") or 1) + 1))
        return [first, *[r for r in rest if r]]


POS = "QB|RB|FB|WR|TE|OL|OT|OG|LT|RT|T|G|C|DL|DE|DT|NT|LB|OLB|ILB|MLB|EDGE|DB|CB|S|FS|SS|SAF|K|PK|P|LS|PG|SG|SF|PF|F"
WORD = rf"(?!(?:{POS})s?\b)[A-Z][\w.'’-]*"
NAME = rf"{WORD}(?: (?:{WORD}|[IV]+\b)){{1,3}}"
LIST = re.compile(rf"\b(?:{POS})s? ({NAME}(?:(?:, and |, | and ){NAME})*)")


def misspelled(lg, texts, names):
    """A ESPN escreve alguns nomes com erro ou com o apelido trocado (Skoronksi, Kenneth Gainwell): procura o mais parecido."""
    miss = {n for t in texts for m in LIST.finditer(t) for n in re.split(r", and |, | and ", m[1]) if key(n) not in names and " " in key(n)}

    def one(n):
        k = key(n)
        xs = [x for x in players(n) or [] if x[1] == lg]
        for i, _, full, team in xs[:3]:
            f = key(full)
            close = difflib.SequenceMatcher(None, k, f).ratio() >= 0.85
            nick = len(xs) == 1 and team and f.split()[-1] == k.split()[-1] and f[0] == k[0]
            # id curto é de gente antiga: só vale se ainda joga
            if (close or nick) and (int(i) > 2000000 or (get(ATHLETE.format(SPORT[lg], lg, i)) or {}).get("active")):
                return k, i
        return k, None

    with ThreadPoolExecutor(6) as ex:
        return {k: i for k, i in ex.map(one, sorted(miss)) if i}


def update(lg):
    sport, path = SPORT[lg], os.path.join(DATA, f"athletes-{lg}.json")
    old = {}
    if os.path.exists(path):
        try:
            old = json.load(open(path))
        except ValueError:
            old = {}
    if "--force" not in sys.argv and time.time() - old.get("updated", 0) < 12 * 3600:
        print(f"athletes-{lg}.json tem menos de 12 horas, nada a fazer")
        return
    year = dt.date.today().year
    texts = [t.get("description", "") for y in (year, year - 1) for d in pages(TX, sport, lg, y) for t in d.get("transactions", [])]
    text = " ".join(texts)
    text = f" {key(text)} "
    by_name = defaultdict(list)
    for d in pages(ATHLETES, sport, lg):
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
        pos = dict(zip(ids, ex.map(lambda i: ((get(ATHLETE.format(sport, lg, i)) or {}).get("position") or {}).get("abbreviation"), ids)))
    for k, v in doubt.items():
        names[k] = [[i, pos[i]] for i in v if pos.get(i)]
    fixed = misspelled(lg, texts, names)
    names.update(fixed)
    print(f"{lg}: grafias corrigidas: {len(fixed)}")
    print(f"nomes: {len(names)}, repetidos: {len(doubt)}")
    if len(names) < len(old.get("names", {})) // 2 or not names:
        print("poucos nomes, mantém o arquivo anterior")
        return
    with open(path, "w") as f:
        json.dump({"updated": int(time.time()), "names": dict(sorted(names.items()))}, f, ensure_ascii=False, separators=(",", ":"))


def main():
    for lg in [a for a in sys.argv[1:] if a in SPORT] or SPORT:
        update(lg)


if __name__ == "__main__":
    main()
