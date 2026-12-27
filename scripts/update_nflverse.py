#!/usr/bin/env python3
"""Números avançados da NFL publicados pelo nflverse (https://github.com/nflverse/nflverse-data, CC BY 4.0, pede crédito).
Grava em site/data:
  epa-nfl.json    EPA e taxa de sucesso por jogada de cada time, no ataque e na defesa, no total, no passe e na corrida
  usage-nfl.json  por jogador: snaps, alvos e corridas de cada semana, situação no último treino e Next Gen Stats
Só baixa se os dados tiverem mais de 4 horas e algum arquivo de lá tiver mudado, a não ser com --force.
"""
import csv
import gzip
import io
import json
import os
import re
import sys
import time
import urllib.request
from collections import defaultdict

from update_depth import DATA

BASE = "https://github.com/nflverse/nflverse-data/releases/download"
MAX_AGE = 4 * 3600
ABBR = {"LA": "LAR", "WAS": "WSH"}  # sigla do nflverse -> sigla da ESPN
FILES = {
    "pbp": "pbp/play_by_play_{}.csv.gz",
    "snaps": "snap_counts/snap_counts_{}.csv.gz",
    "week": "stats_player/stats_player_week_{}.csv.gz",
    "team": "stats_team/stats_team_week_{}.csv.gz",
    "injuries": "injuries/injuries_{}.csv.gz",
    "passing": "nextgen_stats/ngs_passing.csv.gz",
    "rushing": "nextgen_stats/ngs_rushing.csv.gz",
    "receiving": "nextgen_stats/ngs_receiving.csv.gz",
}
# Next Gen Stats: coluna do arquivo, casas decimais e se há melhor e pior (1 = maior é melhor, 0 = sem posição no ranking)
NGS = {
    "passing": [("avg_time_to_throw", 2, 0), ("completion_percentage_above_expectation", 1, 1), ("avg_intended_air_yards", 1, 0), ("aggressiveness", 1, 0), ("max_completed_air_distance", 1, 1)],
    "rushing": [("rush_yards_over_expected_per_att", 2, 1), ("rush_yards_over_expected", 0, 1), ("percent_attempts_gte_eight_defenders", 1, 0), ("avg_time_to_los", 2, 0)],
    "receiving": [("avg_separation", 1, 1), ("avg_cushion", 1, 0), ("avg_intended_air_yards", 1, 0), ("percent_share_of_intended_air_yards", 1, 1), ("avg_yac_above_expectation", 1, 1)],
}
PRACTICE = {"Full": "F", "Limi": "L", "Did ": "D"}
OFFENSE = {"QB", "RB", "FB", "HB", "WR", "TE", "T", "G", "C", "OL", "OT", "OG", "LT", "RT"}


def request(path, method="GET"):
    return urllib.request.urlopen(urllib.request.Request(f"{BASE}/{path}", method=method, headers={"User-Agent": "nfl-college-tracker"}), timeout=120)


def table(path):
    with request(path) as r:
        return csv.DictReader(io.StringIO(gzip.decompress(r.read()).decode("utf-8")))


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def yes(v):
    return num(v) == 1


def read(name):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def write(name, data):
    with open(os.path.join(DATA, name), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def epa(rows, team_id):
    """{time: {"off"|"def": {"all"|"pass"|"run": [EPA por jogada, % de sucesso, jogadas]}}}, na temporada regular.
    Conta passe (com sack e scramble) e corrida; ficam de fora spike, joelho no chão e conversão de 2 pontos."""
    acc = defaultdict(lambda: [0.0, 0, 0])
    for r in rows:
        kind = "pass" if yes(r["pass"]) else "run" if yes(r["rush"]) else None
        if r["season_type"] != "REG" or not kind or not r["epa"] or r["epa"] == "NA" or not r["down"] or yes(r["qb_kneel"]) or yes(r["qb_spike"]) or yes(r["two_point_attempt"]):
            continue
        for team, side in ((r["posteam"], "off"), (r["defteam"], "def")):
            for k in ("all", kind):
                a = acc[(team, side, k)]
                a[0] += float(r["epa"])
                a[1] += yes(r["success"])
                a[2] += 1
    out = {}
    for (team, side, k), (total, good, n) in acc.items():
        out.setdefault(team_id[ABBR.get(team, team)], {}).setdefault(side, {})[k] = [round(total / n, 3), round(100 * good / n, 1), n]
    return out


def usage(snaps, weeks, teams, gsis, pfr):
    """{id: {"w": {semana: [% dos snaps, % dos alvos, % das corridas]}, "a": [as mesmas, somadas nos jogos em que atuou]}}"""
    whole = {(r["team"], r["week"]): (num(r["targets"]), num(r["carries"])) for r in teams if r["season_type"] == "REG"}
    out = defaultdict(lambda: {"w": {}, "sum": [0.0] * 6})
    for r in snaps:
        pid = pfr.get(r["pfr_player_id"])
        side = "offense" if r["position"] in OFFENSE else "defense"
        if r["game_type"] != "REG" or not pid or not num(r[f"{side}_snaps"]):
            continue
        n, pct = num(r[f"{side}_snaps"]), num(r[f"{side}_pct"])
        p = out[pid]
        p["w"][r["week"]] = [round(100 * pct), 0, 0]
        p["sum"][0] += n
        p["sum"][1] += n / pct if pct else 0
    for r in weeks:
        pid = gsis.get(r["player_id"])
        team = whole.get((r["team"], r["week"]))
        if r["season_type"] != "REG" or not team or pid not in out or r["week"] not in out[pid]["w"]:
            continue
        p = out[pid]
        for i, (mine, all_) in enumerate(((num(r["targets"]), team[0]), (num(r["carries"]), team[1]))):
            p["w"][r["week"]][1 + i] = round(100 * mine / all_) if all_ else 0
            p["sum"][2 + 2 * i] += mine
            p["sum"][3 + 2 * i] += all_
    for p in out.values():
        s = p.pop("sum")
        p["a"] = [round(100 * s[i] / s[i + 1]) if s[i + 1] else 0 for i in (0, 2, 4)]
        p["w"] = {k: v if v[1] or v[2] else v[:1] for k, v in sorted(p["w"].items(), key=lambda x: int(x[0]))}
    return out


def practice(rows, gsis):
    """Último relatório de treino: a semana e {id: [treino, lesão, situação para o jogo]}"""
    rows = [r for r in rows if r["week"].isdigit()]
    week = max((int(r["week"]) for r in rows), default=0)
    out = {}
    for r in rows:
        pid, how = gsis.get(r["gsis_id"]), PRACTICE.get(r["practice_status"][:4])
        if int(r["week"]) == week and pid and (how or r["report_status"]):
            out[pid] = [how or "", r["practice_primary_injury"] or r["report_primary_injury"], r["report_status"]]
    return week, out


def next_gen(rows, cols, season, gsis):
    """{id: [[número, posição na liga ou 0], ...]} na ordem de cols. A liga publica só quem tem o mínimo de jogadas."""
    rows = [r for r in rows if r["season"] == season and r["season_type"] == "REG" and r["week"] == "0"]
    out = {}
    for r in rows:
        pid = gsis.get(r["player_gsis_id"])
        if pid:
            out[pid] = [[round(num(r[c]), d) if r[c] else None, 1 + sum(num(x[c]) > num(r[c]) for x in rows) if best and r[c] else 0] for c, d, best in cols]
    return out


def main():
    nfl, old = read("nfl.json"), read("usage-nfl.json")
    season = int(nfl["season"])
    files = {k: v.format(season) for k, v in FILES.items()}
    force = "--force" in sys.argv
    if not force and time.time() - old.get("updated", 0) < MAX_AGE:
        print("usage-nfl.json tem menos de 4 horas, nada a fazer")
        return
    tags = {}
    for k, path in files.items():
        with request(path, "HEAD") as r:
            tags[k] = re.sub(r'W/|"', "", r.headers.get("ETag") or "")
    if not force and old.get("tags") == tags:
        print("nflverse: nada mudou")
        return
    team_id = {t["abbr"]: t["id"] for c in nfl["conferences"] for d in c["divisions"] for t in d["teams"]}
    gsis, pfr = {}, {}
    with request("players/players.csv") as r:
        for p in csv.DictReader(io.StringIO(r.read().decode("utf-8"))):
            if p["espn_id"]:
                gsis[p["gsis_id"]] = pfr[p["pfr_id"]] = p["espn_id"]
    gsis.pop("", None)
    pfr.pop("", None)

    now = int(time.time())
    teams = epa(table(files["pbp"]), team_id)
    if len(teams) < 32:
        print(f"nflverse: EPA de só {len(teams)} times, mantém os arquivos anteriores")
        return
    players = usage(table(files["snaps"]), table(files["week"]), list(table(files["team"])), gsis, pfr)
    week, health = practice(table(files["injuries"]), gsis)
    for pid, v in health.items():
        players[pid]["p"] = v
    for kind, cols in NGS.items():
        for pid, v in next_gen(table(files[kind]), cols, str(season), gsis).items():
            players[pid].setdefault("n", {})[kind] = v
    for p in players.values():
        p.pop("sum", None)  # quem só aparece no relatório de treino
    write("epa-nfl.json", {"updated": now, "season": season, "teams": teams})
    write("usage-nfl.json", {"updated": now, "season": season, "week": week, "tags": tags, "players": players})
    print(f"nflverse: {len(teams)} times, {len(players)} jogadores, treinos da semana {week}")


if __name__ == "__main__":
    main()
