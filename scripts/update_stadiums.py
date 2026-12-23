#!/usr/bin/env python3
"""Estádio de cada time: nome, cidade, grama/sintético e teto vêm da ESPN; capacidade vem das
listas de estádios da Wikipedia (NFL e FBS). No futebol, tudo vem do artigo da temporada. Grava site/data/stadiums.json.

Estádio quase nunca muda, então por padrão só roda se os dados tiverem mais de 7 dias.
Uso: python scripts/update_stadiums.py [--force]
"""
import json
import os
import re
import sys
import time
import urllib.request

import futebol

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "site", "data")
OUT = os.path.join(DATA, "stadiums.json")
UA = {"User-Agent": "nfl-college-tracker (GitHub Actions)"}
WIKI = "https://en.wikipedia.org/w/index.php?title={}&action=raw"
LISTS = {"nfl": "List_of_current_NFL_stadiums", "cfb": "List_of_NCAA_Division_I_FBS_football_stadiums", "nba": "List_of_NBA_arenas"}
SLUG = {"nfl": "football/nfl", "cfb": "football/college-football", "nba": "basketball/nba"}
# nomes da ESPN que a Wikipedia escreve diferente
WIKI_TEAM = {
    "Delaware Blue Hens": "Delaware Fightin' Blue Hens", "Florida International Panthers": "FIU Panthers",
    "Miami (OH) RedHawks": "Miami RedHawks", "San José State Spartans": "San Jose State Spartans",
    "Hawai'i Rainbow Warriors": "Hawaii Rainbow Warriors", "App State Mountaineers": "Appalachian State Mountaineers",
    "UL Monroe Warhawks": "Louisiana–Monroe Warhawks",
}


def get(url, as_json=True, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                body = r.read().decode("utf-8")
                return json.loads(body) if as_json else body
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                print(f"falhou {url}: {e}", file=sys.stderr)
                return None
            time.sleep(1 + i)


def teams_of(lg):
    d = json.load(open(os.path.join(DATA, f"{lg}.json")))
    out = []
    for conf in d["conferences"]:
        for grp in conf.get("divisions", [conf]):
            out.extend(grp["teams"])
    return out


def wiki_rows(lg):
    """Linhas das tabelas da lista: (texto bruto da linha, nome do estádio, capacidade)."""
    raw = get(WIKI.format(LISTS[lg]), as_json=False) or ""
    rows = []
    for chunk in raw.split("\n|-"):
        cap = None
        body = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", chunk, flags=re.S)
        m = re.search(r"\{\{nts\|([\d,]+)\}\}", body)
        if m:
            cap = int(m.group(1).replace(",", ""))
        else:
            nums = [int(x.replace(",", "")) for x in re.findall(r"(?<![\d,])(\d{2,3},\d{3})(?![\d,])", body)]
            nums = [n for n in nums if 5000 <= n <= 160000]
            cap = nums[0] if nums else None
        if not cap:
            continue
        links = re.findall(r"\[\[([^\]|]+)(?:\|[^\]]*)?\]\]", chunk)
        links = [l for l in links if not l.startswith(("File:", "Image:"))]
        if not links:
            continue
        rows.append((chunk, links, cap))
    return rows


def norm(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower().replace("–", "-"))


# correções manuais quando a ESPN/Wikipedia estão desatualizadas
OVERRIDES = {
    ("nfl", "2"): {"name": "Highmark Stadium", "city": "Orchard Park, NY", "grass": True, "indoor": False, "capacity": 62000},  # estádio novo de 2026
}


def home_venues(lg):
    """Ginásio em que cada time joga, pelo placar deste mês e do próximo: na NBA, o cadastro do time na ESPN guarda ginásios antigos."""
    now, seen = time.gmtime(), {}
    for y, m in ((now.tm_year, now.tm_mon), (now.tm_year + now.tm_mon // 12, now.tm_mon % 12 + 1)):
        d = get(f"https://site.api.espn.com/apis/site/v2/sports/{SLUG[lg]}/scoreboard?dates={y}{m:02}&limit=1000") or {}
        for e in d.get("events", []):
            c = e["competitions"][0]
            home = next((x["team"]["id"] for x in c["competitors"] if x["homeAway"] == "home"), None)
            if c.get("venue", {}).get("fullName") and not c.get("neutralSite"):
                seen.setdefault(home, []).append(c["venue"])
    out = {}
    for tid, vs in seen.items():
        names = [v["fullName"] for v in vs]
        out[tid] = vs[names.index(max(set(names), key=names.count))]
    return out


def main():
    force = "--force" in sys.argv
    old = {}
    if os.path.exists(OUT):
        try:
            old = json.load(open(OUT))
        except ValueError:
            old = {}
    if not force and all(lg in old for lg in futebol.LEAGUES) and time.time() - old.get("updated", 0) < 7 * 86400:
        print("stadiums.json tem menos de 7 dias, nada a fazer")
        return
    result = {"updated": int(time.time())}
    for lg in LISTS:
        rows = wiki_rows(lg)
        venues = home_venues(lg) if lg == "nba" else {}
        result[lg] = {}
        for t in teams_of(lg):
            info = get(f"https://site.api.espn.com/apis/site/v2/sports/{SLUG[lg]}/teams/{t['id']}") or {}
            v = (info.get("team", {}).get("franchise") or {}).get("venue") or {}
            v = venues.get(t["id"], v)
            name = v.get("fullName")
            entry = {
                "name": name,
                "city": ", ".join(x for x in [v.get("address", {}).get("city"), v.get("address", {}).get("state")] if x),
                "grass": v.get("grass"),
                "indoor": v.get("indoor"),
            }
            if lg == "nba":  # ginásio: gramado e cobertura não dizem nada
                del entry["grass"], entry["indoor"]
            # capacidade: primeiro pela linha que cita o time, depois pelo nome do estádio
            wn = WIKI_TEAM.get(t["name"], t["name"])
            team_names = [t["name"], wn, f"{wn} football"]
            cap = None
            for chunk, links, c in rows:
                if any(n in links for n in team_names):
                    cap = c
                    if not entry["name"]:
                        entry["name"] = links[0].replace("–", "-")
                    if not entry["city"] and len(links) > 1:
                        entry["city"] = links[1]
                    break
            if cap is None and name:
                for chunk, links, c in rows:
                    if any(norm(name) == norm(l) or norm(name) in norm(l) or norm(l) in norm(name) for l in links[:2]):
                        cap = c
                        break
            entry["capacity"] = cap
            if lg == "nba":
                entry["name"] = re.sub(r" \(.*\)$", "", entry["name"] or "")  # "Toyota Center (Houston)"
            entry.update(OVERRIDES.get((lg, t["id"]), {}))
            result[lg][t["id"]] = entry
        found = sum(1 for e in result[lg].values() if e["capacity"])
        print(f"{lg}: {len(result[lg])} times, {found} com capacidade")
    for lg in futebol.LEAGUES:
        d = json.load(open(os.path.join(DATA, f"{lg}.json")))
        raws = [futebol.wiki(lg, d["season"] + n) for n in (1, 0)]
        result[lg] = {**old.get(lg, {}), **futebol.stadiums(raws, teams_of(lg))}
        print(f"{lg}: {len(result[lg])} estádios")
    with open(OUT, "w") as f:
        json.dump(result, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
