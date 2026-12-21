"""Complementa as estatísticas do college com o CollegeFootballData (CFBD).

A ESPN não manda special teams nem fumbles dos jogadores de college. O CFBD tem, mas o plano grátis
dá 1.000 chamadas por mês. Por isso as respostas ficam guardadas em site/data/cfbd-cfb.json e só são
buscadas de novo depois de 20 horas (5 chamadas por vez, umas 150 por mês no máximo).

A chave vem da variável de ambiente CFBD_API_KEY (secret do repositório no GitHub). Sem chave, não faz nada.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

API = "https://api.collegefootballdata.com"
CATEGORIES = ("kicking", "punting", "kickReturns", "puntReturns", "fumbles")
# (categoria do CFBD, statType) -> chave usada no site
MAP = {
    ("kicking", "FGM"): "fgm", ("kicking", "FGA"): "fga", ("kicking", "LONG"): "fglong",
    ("kicking", "XPM"): "xpm", ("kicking", "XPA"): "xpa",
    ("punting", "NO"): "punts", ("punting", "YPP"): "pavg", ("punting", "In 20"): "pin20",
    ("kickReturns", "NO"): "kr", ("kickReturns", "YDS"): "kryd", ("kickReturns", "TD"): "krtd",
    ("puntReturns", "NO"): "pr", ("puntReturns", "YDS"): "pryd", ("puntReturns", "TD"): "prtd",
    ("fumbles", "FUM"): "fum", ("fumbles", "LOST"): "fl",
}
MAX_AGE = 20 * 3600


def _get(path: str, params: dict, key: str):
    url = f"{API}{path}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {key}", "Accept": "application/json", "User-Agent": "nfl-college-tracker"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def _num(v):
    try:
        f = float(str(v).replace(",", ""))
    except ValueError:
        return None
    return int(f) if f.is_integer() else round(f, 1)


def load_rows(season: int, cache_path: str) -> list:
    """Linhas do CFBD (do cache, ou baixadas de novo se o cache for velho e houver chave)."""
    cache = {}
    if os.path.exists(cache_path):
        try:
            cache = json.load(open(cache_path))
        except ValueError:
            cache = {}
    key = os.environ.get("CFBD_API_KEY", "").strip()
    fresh = cache.get("season") == season and time.time() - cache.get("updated", 0) < MAX_AGE
    if fresh or not key:
        if not key and not cache:
            print("CFBD: sem CFBD_API_KEY, pulando")
        return cache.get("rows", [])
    rows = []
    try:
        for cat in CATEGORIES:
            data = _get("/stats/player/season", {"year": season, "seasonType": "regular", "category": cat}, key)
            for r in data:
                k = MAP.get((r.get("category"), r.get("statType")))
                if k and r.get("playerId"):
                    rows.append([str(r["playerId"]), r.get("player"), r.get("position"), r.get("team"), k, _num(r.get("stat"))])
    except Exception as e:  # noqa: BLE001
        print(f"CFBD falhou ({e}); usando o cache anterior", file=sys.stderr)
        return cache.get("rows", [])
    with open(cache_path, "w") as f:
        json.dump({"season": season, "updated": int(time.time()), "rows": rows}, f, separators=(",", ":"))
    print(f"CFBD: {len(rows)} números baixados")
    return rows


def enrich(players: list, season: int, teams: list, cache_path: str) -> list:
    """Preenche nos jogadores de college os números que a ESPN deixou vazios."""
    rows = load_rows(season, cache_path)
    if not rows:
        return players
    by_id = {str(p["id"]): p for p in players}
    norm = lambda s: re.sub(r"[^a-z0-9]", "", (s or "").lower())  # noqa: E731
    team_id = {}
    for t in teams:
        for n in (t.get("short"), t.get("location"), t.get("name")):
            if n:
                team_id.setdefault(norm(n), t["id"])
    added = 0
    for pid, name, pos, team, k, v in rows:
        if v is None:
            continue
        p = by_id.get(pid)
        if p is None:
            tid = team_id.get(norm(team))
            if not tid:
                continue
            p = by_id[pid] = {"id": pid, "n": name, "t": tid, "p": pos}
            players.append(p)
            added += 1
        if p.get(k) in (None, 0):
            p[k] = v
    print(f"CFBD: {added} jogadores novos (special teams) adicionados")
    return players
