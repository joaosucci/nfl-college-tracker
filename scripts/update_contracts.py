#!/usr/bin/env python3
"""Contratos e salary cap da NFL: dados do Over The Cap, publicados todo dia pelo nflverse.
Grava site/data/contracts-nfl.json. O arquivo de origem é parquet: precisa do pyarrow, que só é
instalado quando há algo a fazer (python update_contracts.py --check sai com erro 1 se está na hora).
"""
import csv
import io
import json
import os
import sys
import time
import urllib.request

from update_depth import DATA

OUT = os.path.join(DATA, "contracts-nfl.json")
BASE = "https://github.com/nflverse/nflverse-data/releases/download"
MAX_AGE = 20 * 3600
# Teto oficial por time, em milhões de dólares. A NFL anuncia o do ano seguinte em fevereiro ou março: incluir aqui.
# https://www.nfl.com/news/nfl-announces-2026-salary-cap-set-at-301-2-million-per-team
CAP = {2026: 301.2}
COLUMNS = ["player", "team", "is_active", "otc_id", "gsis_id", "year_signed", "years", "value", "apy", "guaranteed", "season_history"]


def read(name):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def download(path):
    req = urllib.request.Request(f"{BASE}/{path}", headers={"User-Agent": "nfl-college-tracker"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def main():
    old = read("contracts-nfl.json")
    stale = "--force" in sys.argv or time.time() - old.get("updated", 0) >= MAX_AGE
    if "--check" in sys.argv:
        sys.exit(1 if stale else 0)
    if not stale:
        print("contracts-nfl.json tem menos de 20 horas, nada a fazer")
        return
    import pyarrow.parquet as pq

    nfl = read("nfl.json")
    season = int(nfl["season"])
    team_id = {t["short"]: t["id"] for c in nfl["conferences"] for d in c["divisions"] for t in d["teams"]}
    espn = {r["gsis_id"]: r["espn_id"] for r in csv.DictReader(io.StringIO(download("players/players.csv").decode("utf-8"))) if r.get("gsis_id") and r.get("espn_id")}
    rows = pq.read_table(io.BytesIO(download("contracts/historical_contracts.parquet")), columns=COLUMNS).to_pylist()

    r3 = lambda v: round(v or 0, 3)  # noqa: E731
    used, seen, players = {}, set(), {}
    # um jogador aparece uma vez por contrato, sempre com o mesmo ano a ano: o ativo primeiro, e cada um conta uma vez
    for x in sorted(rows, key=lambda x: (not x["is_active"], -(x["year_signed"] or 0))):
        if x["otc_id"] in seen:
            continue
        seen.add(x["otc_id"])
        years = [s for s in x["season_history"] or [] if (s["year"] or "").isdigit()]
        pid = espn.get(x["gsis_id"])
        for s in years:
            t = team_id.get(s["team"])
            if int(s["year"]) == season and t and s["cap_number"]:
                used.setdefault(t, []).append([r3(s["cap_number"]), pid, x["player"]])
        if not x["is_active"] or not pid:
            continue
        ahead = [[int(s["year"]), r3(s["cash_paid"]), r3(s["cap_number"])] for s in years if int(s["year"]) >= season and (s["cash_paid"] or s["cap_number"])]
        players[pid] = {"s": x["year_signed"], "y": x["years"], "v": r3(x["value"]), "a": r3(x["apy"]), "g": r3(x["guaranteed"]), "by": ahead}
    if len(players) < 1500 or len(used) < 32:
        print(f"contratos: só {len(players)} jogadores e {len(used)} times, mantém o arquivo anterior")
        return
    teams = {t: {"used": round(sum(c for c, _, _ in v), 3), "top": sorted(v, key=lambda c: -c[0])[:10]} for t, v in used.items()}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"updated": int(time.time()), "season": season, "cap": CAP.get(season), "teams": teams, "players": players}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"contratos: {len(players)} jogadores")


if __name__ == "__main__":
    main()
