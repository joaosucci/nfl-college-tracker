#!/usr/bin/env python3
"""Depth chart de cada time da NFL (a ESPN não libera esse endpoint para o navegador).
Grava site/data/depth-nfl.json. Só roda se os dados tiverem mais de 12 horas, a não ser com --force.
"""
import json
import os
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "site", "data")
OUT = os.path.join(DATA, "depth-nfl.json")
URL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/{}/depthcharts"


def get(url):
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "nfl-college-tracker"}), timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            if i == 2:
                print(f"falhou {url}: {e}", file=sys.stderr)
            time.sleep(1 + i)
    return None


def slim(dc):
    """Guarda só o necessário: nome da formação e, por posição, a lista de atletas (id, nome, número)."""
    out = []
    for c in (dc or {}).get("depthchart", []):
        pos = {}
        for k, v in (c.get("positions") or {}).items():
            pos[k] = {"position": {"abbreviation": (v.get("position") or {}).get("abbreviation")},
                      "athletes": [{"id": str(a.get("id")), "displayName": a.get("displayName"), "jersey": a.get("jersey")} for a in v.get("athletes", [])]}
        out.append({"name": c.get("name"), "positions": pos})
    return {"depthchart": out}


def main():
    old = {}
    if os.path.exists(OUT):
        try:
            old = json.load(open(OUT))
        except ValueError:
            old = {}
    if "--force" not in sys.argv and time.time() - old.get("updated", 0) < 12 * 3600:
        print("depth-nfl.json tem menos de 12 horas, nada a fazer")
        return
    nfl = json.load(open(os.path.join(DATA, "nfl.json")))
    ids = [t["id"] for c in nfl["conferences"] for d in c["divisions"] for t in d["teams"]]
    result = {"updated": int(time.time()), "teams": {}}
    for tid in ids:
        dc = get(URL.format(tid))
        if dc:
            result["teams"][tid] = slim(dc)
    print(f"depth charts: {len(result['teams'])} de {len(ids)} times")
    if len(result["teams"]) < len(ids) // 2 and old.get("teams"):
        print("poucos times, mantém o arquivo anterior")
        return
    with open(OUT, "w") as f:
        json.dump(result, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
