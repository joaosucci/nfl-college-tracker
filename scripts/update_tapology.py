#!/usr/bin/env python3
"""Página de cada lutador do UFC no Tapology, pelo Wikidata (o robots.txt do Tapology não quer robôs: não baixar nada de lá).
Grava site/data/tapology-ufc.json, {id da ESPN: endereço no Tapology}, no máximo uma vez por semana, a não ser com --force.
Vale o id da ESPN que está no Wikidata; sem ele, o nome mais o dia do nascimento, para não trocar xarás.
Quem não aparece aqui ganha no site um link para a busca do Tapology.
"""
from __future__ import annotations

import csv
import datetime as dt
import io
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ufc import CARD  # noqa: E402
from update_data import get_json, load_saved, write  # noqa: E402
from update_ufc import Ids  # noqa: E402

DAYS = 7
# P9728 = Tapology, P10073 = ESPN, P569 = nascimento (precisão 11 = dia)
QUERY = """SELECT ?t ?e ?dob ?l WHERE { ?i wdt:P9728 ?t. OPTIONAL { ?i wdt:P10073 ?e }
  OPTIONAL { ?i p:P569/psv:P569 [wikibase:timeValue ?dob; wikibase:timePrecision 11] }
  OPTIONAL { ?i rdfs:label|skos:altLabel ?l FILTER(LANG(?l) IN ("en", "mul")) } }"""
# conferidos à mão, para quem não está no Wikidata: id da ESPN -> endereço
MANUAL = {"5147389": "267496-valter-rui-the-clean-monster", "4695736": "203365-carlos-ulberg-mr-marvelous", "5369438": "182873-magomed-saidov", "5291025": "243673-abdulrakhman-yakhyaev", "4848674": "116334-christian-duncan",
          "2504169": "charles-oliveira-do-bronx", "3028863": "16950-renato-carneiro-moicano", "4351319": "110826-youssef-zalaal", "4422355": "98539-joanderson-brito-tubarao", "4339130": "89335-montel-jackson",
          "4239928": "25031-brandon-royval", "4405109": "130802-sumidaerji", "4815978": "160416-mitch-raposo", "5289578": "359973-imanol-rodriguez-himan", "3896934": "46690-jafel-cavalcante-filho",
          "5310274": "210835-beatriz-mesquita", "4319785": "134566-chelsea-chandler", "5261515": "400890-maria-alice-lima", "4947922": "140510-melissa-croden", "5361791": "355001-nina-nikolija-milosevic",
          "4243624": "63711-tracy-cortez", "5075992": "188736-alexia-thainara-burguesinha", "3027998": "25717-mizuki-inoue"}


def wikidata() -> list:
    url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": QUERY})
    req = urllib.request.Request(url, headers={"User-Agent": "sport-stats/1.0", "Accept": "text/csv"})
    for wait in (0, 70):  # nos dias cheios o Wikidata só aceita um pedido por minuto
        time.sleep(wait)
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return list(csv.DictReader(io.StringIO(r.read().decode())))
        except urllib.error.HTTPError as e:
            if e.code != 429 or wait:
                raise


def born(i: str) -> str:
    """Nascimento na ESPN, que manda dia/mês/ano."""
    try:
        d = (get_json(f"{CARD.removesuffix('/fightcenter')}/athletes/{i}").get("athlete") or {}).get("displayDOB") or ""
    except (RuntimeError, KeyError):
        return ""
    m = re.fullmatch(r"(\d+)/(\d+)/(\d{4})", d)
    return f"{m[3]}-{int(m[2]):02}-{int(m[1]):02}" if m else ""


def match(people: dict, rows: list, birthday) -> dict:
    """{id: endereço}. people: {id da ESPN: nome}; birthday(id) só é chamada para quem precisa do nascimento."""
    by_id, by_name = {}, {}
    for r in rows:
        if not re.fullmatch(r"[\w%.-]+", r["t"]):
            continue
        if r["e"]:
            by_id.setdefault(r["e"], set()).add(r["t"])
        if r["l"] and r["dob"]:
            by_name.setdefault(Ids.key(r["l"]), set()).add((r["dob"][:10], r["t"]))
    out = {i: next(iter(by_id[i])) for i in people if len(by_id.get(i, ())) == 1}
    doubt = [i for i, n in people.items() if i not in out and Ids.key(n) in by_name]
    with ThreadPoolExecutor(max_workers=6) as pool:
        for i, day in zip(doubt, pool.map(birthday, doubt)):
            hits = {t for d, t in by_name[Ids.key(people[i])] if d == day}
            if len(hits) == 1:
                out[i] = hits.pop()
    return out


def main() -> int:
    now = dt.datetime.now(dt.timezone.utc)
    old = load_saved("tapology-ufc.json")
    if old.get("updated") and now - dt.datetime.fromisoformat(old["updated"]) < dt.timedelta(days=DAYS) and "--force" not in sys.argv:
        print(f"Tapology: lista de menos de {DAYS} dias, nada a fazer")
        return 0
    people = {t["id"]: t["name"] for c in load_saved("ufc.json").get("conferences", []) for t in c["teams"]}
    try:
        rows = wikidata()
    except OSError as e:
        print(f"Wikidata: {e}; mantém a lista anterior")
        return 0
    if len(rows) < 2000:
        print(f"Wikidata: só {len(rows)} linhas, mantém a lista anterior")
        return 0
    # o que já estava certo fica, mesmo se a ESPN falhar hoje
    links = {**old.get("links", {}), **match(people, rows, born), **MANUAL}
    write("tapology-ufc.json", {"updated": now.isoformat(timespec="seconds"), "links": dict(sorted(links.items()))})
    print(f"Tapology: {sum(i in links for i in people)} de {len(people)} lutadores com a página certa")
    return 0


if __name__ == "__main__":
    sys.exit(main())
