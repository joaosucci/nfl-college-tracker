#!/usr/bin/env python3
"""Baixa os dados da API pública da ESPN e gera os JSON usados pelo site.

Uso:
    python scripts/update_data.py            # só atualiza se há jogo ao vivo ou que acabou há pouco
    python scripts/update_data.py --window 36  # ...ou que acabou nas últimas 36h
    python scripts/update_data.py --force    # atualiza tudo agora

Sem dependências externas (só a biblioteca padrão do Python).
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import os
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "site", "data")
CACHE_FILE = os.path.join(ROOT, "cache", "athletes.json")

SITE = "https://site.api.espn.com/apis/site/v2/sports/football"
STANDINGS = "https://site.api.espn.com/apis/v2/sports/football"
CORE = "https://sports.core.api.espn.com/v2/sports/football/leagues"

LEAGUES = {
    "nfl": {"slug": "nfl", "headshot": "nfl"},
    "cfb": {"slug": "college-football", "headshot": "college-football"},
}


# ---------------------------------------------------------------- HTTP

def get_json(url: str, retries: int = 3):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "Mozilla/5.0 (gridiron-tracker)", "Accept-Encoding": "gzip"},
            )
            with urllib.request.urlopen(req, timeout=30) as r:
                raw = r.read()
                if r.headers.get("Content-Encoding") == "gzip" or raw[:2] == b"\x1f\x8b":
                    raw = gzip.decompress(raw)
                return json.loads(raw)
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Falha ao baixar {url}: {last}")


def https(url: str) -> str:
    return url.replace("http://", "https://", 1)


# ---------------------------------------------------------------- helpers

def stat_map(entry: dict) -> dict:
    out = {}
    for s in entry.get("stats", []):
        key = s.get("type") or s.get("name")
        out[key] = s.get("displayValue") if s.get("displayValue") is not None else s.get("summary")
        if s.get("summary"):
            out[key] = s["summary"]
    return out


def logo(team: dict) -> str | None:
    logos = team.get("logos") or []
    return logos[0]["href"] if logos else team.get("logo")


def team_brief(team: dict) -> dict:
    return {
        "id": str(team["id"]),
        "name": team.get("displayName") or team.get("location"),
        "short": team.get("shortDisplayName") or team.get("nickname") or team.get("location") or team.get("abbreviation"),
        "abbr": team.get("abbreviation"),
        "logo": logo(team),
        "color": team.get("color"),
    }


def standing_row(entry: dict) -> dict:
    s = stat_map(entry)
    return {
        **team_brief(entry["team"]),
        "record": s.get("total"),
        "wins": s.get("wins"),
        "losses": s.get("losses"),
        "ties": s.get("ties"),
        "pct": s.get("winpercent") or s.get("leaguewinpercent"),
        "conf": s.get("vsconf"),
        "div": s.get("vsdiv") or s.get("divisionrecord"),
        "home": s.get("home") or s.get("homerecord"),
        "away": s.get("road") or s.get("awayrecord"),
        "pf": s.get("pointsfor"),
        "pa": s.get("pointsagainst"),
        "diff": s.get("pointdifferential") or s.get("differential"),
        "streak": s.get("streak"),
        "seed": s.get("playoffseed"),
        "clincher": s.get("clincher"),
    }


# ---------------------------------------------------------------- jogos recentes

def scoreboards() -> dict:
    """Placar atual (semana corrente) de NFL e college (FBS)."""
    out = {}
    for key, league, extra in (("nfl", "nfl", ""), ("cfb", "college-football", "?groups=80&limit=300")):
        try:
            out[key] = get_json(f"{SITE}/{league}/scoreboard{extra}")
        except RuntimeError:
            out[key] = {"events": []}
    return out


def should_update(boards: dict, hours: float) -> bool:
    """True se há jogo em andamento ou se algum terminou nas últimas `hours` horas."""
    now = dt.datetime.now(dt.timezone.utc)
    for sb in boards.values():
        for ev in sb.get("events", []):
            status = ev["competitions"][0]["status"]["type"]
            if status.get("state") == "in":
                return True
            if status.get("completed"):
                start = dt.datetime.fromisoformat(ev["date"].replace("Z", "+00:00"))
                # jogo dura ~3h30; conta a partir do fim aproximado
                if now - (start + dt.timedelta(hours=3.5)) < dt.timedelta(hours=hours):
                    return True
    return False


# ---------------------------------------------------------------- líderes por time

def load_cache() -> dict:
    try:
        with open(CACHE_FILE) as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def athlete_info(league: str, ref: str, cache: dict) -> dict:
    ath_id = ref.split("/athletes/")[1].split("?")[0]
    key = f"{league}:{ath_id}"
    if key not in cache:
        d = get_json(https(ref))
        cache[key] = {
            "id": ath_id,
            "name": d.get("displayName"),
            "short": d.get("shortName"),
            "pos": (d.get("position") or {}).get("abbreviation"),
            "jersey": d.get("jersey"),
            "headshot": (d.get("headshot") or {}).get("href"),
        }
    return cache[key]


OFFENSE = [("passingLeader", "Passe"), ("rushingLeader", "Corrida"), ("receivingLeader", "Recepção")]
DEFENSE = [("sacks", "Sacks"), ("totalTackles", "Tackles"), ("interceptions", "Interceptações")]


def team_leaders(league_key: str, season: int, team_id: str, cache: dict) -> dict:
    slug = LEAGUES[league_key]["slug"]
    try:
        d = get_json(f"{CORE}/{slug}/seasons/{season}/types/2/teams/{team_id}/leaders")
    except RuntimeError:
        return {}
    cats = {c["name"]: c for c in d.get("categories", [])}

    def top(name: str):
        c = cats.get(name)
        if not c or not c.get("leaders"):
            return None
        lead = c["leaders"][0]
        ref = (lead.get("athlete") or {}).get("$ref")
        if not ref:
            return None
        return {**athlete_info(league_key, ref, cache), "value": lead.get("value"), "line": lead.get("displayValue")}

    offense = []
    for name, label in OFFENSE:
        p = top(name)
        if p:
            offense.append({**p, "category": label})

    defense = []
    for name, label in DEFENSE:
        p = top(name)
        if p:
            defense.append({**p, "category": label})

    # Destaque da defesa: quem mais se destaca em relação a uma referência da temporada.
    ref_values = {"Sacks": 8.0, "Tackles": 90.0, "Interceptações": 4.0}
    standout = None
    if defense:
        standout = max(defense, key=lambda p: (p["value"] or 0) / ref_values[p["category"]])
    return {"offense": offense, "defense": defense, "standout": standout}


def all_leaders(league_key: str, season: int, team_ids: list[str], cache: dict) -> dict:
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = pool.map(lambda tid: (tid, team_leaders(league_key, season, tid, cache)), team_ids)
        return {tid: data for tid, data in results}


# ---------------------------------------------------------------- jogos do playoff

def game_brief(ev: dict) -> dict:
    comp = ev["competitions"][0]
    teams = []
    for c in comp["competitors"]:
        t = c.get("team", {})
        teams.append({
            "id": str(t.get("id")),
            "abbr": t.get("abbreviation"),
            "name": t.get("displayName"),
            "logo": t.get("logo"),
            "score": c.get("score"),
            "winner": c.get("winner", False),
            "homeAway": c.get("homeAway"),
        })
    notes = [n.get("headline") for n in comp.get("notes", []) if n.get("headline")]
    return {
        "id": ev["id"],
        "date": ev["date"],
        "name": ev.get("shortName"),
        "note": notes[0] if notes else None,
        "status": comp["status"]["type"].get("shortDetail"),
        "state": comp["status"]["type"].get("state"),
        "broadcast": (comp.get("broadcasts") or [{}])[0].get("names", [None])[0] if comp.get("broadcasts") else None,
        "completed": comp["status"]["type"].get("completed", False),
        "teams": teams,
    }


# ---------------------------------------------------------------- NFL

def build_nfl() -> dict:
    st = get_json(f"{STANDINGS}/nfl/standings?level=3")
    season = st.get("seasons", [{}])[0].get("year") if st.get("seasons") else None
    conferences = []
    for conf in st["children"]:
        divisions = []
        conf_rows = []
        for div in conf["children"]:
            rows = [standing_row(e) for e in div["standings"]["entries"]]
            conf_rows.extend(rows)
            divisions.append({"name": div["name"], "abbr": div.get("abbreviation"), "teams": rows})
        seeds = sorted([r for r in conf_rows if r["seed"] and r["seed"].isdigit() and int(r["seed"]) <= 7],
                       key=lambda r: int(r["seed"]))
        conferences.append({
            "name": conf["name"], "abbr": conf["abbreviation"], "divisions": divisions, "seeds": seeds,
        })

    if season is None:
        season = dt.date.today().year if dt.date.today().month >= 8 else dt.date.today().year - 1

    # jogos de playoff (rodadas 1 a 5 da pós-temporada)
    playoff_games = []
    for week in (1, 2, 3, 5):
        try:
            sb = get_json(f"{SITE}/nfl/scoreboard?seasontype=3&week={week}")
        except RuntimeError:
            continue
        for ev in sb.get("events", []):
            g = game_brief(ev)
            g["round"] = week
            playoff_games.append(g)

    return {"season": season, "conferences": conferences, "playoffGames": playoff_games}


# ---------------------------------------------------------------- College

def build_cfb() -> dict:
    st = get_json(f"{STANDINGS}/college-football/standings?group=80&level=3")
    season = st.get("seasons", [{}])[0].get("year") if st.get("seasons") else None
    conferences = []

    def collect(node):
        if node.get("standings", {}).get("entries"):
            rows = [standing_row(e) for e in node["standings"]["entries"]]
            conferences.append({"name": node["name"], "abbr": node.get("abbreviation"), "teams": rows})
        for ch in node.get("children", []):
            collect(ch)

    for ch in st.get("children", []):
        collect(ch)

    rk = get_json(f"{SITE}/college-football/rankings")
    rankings = {}
    for r in rk.get("rankings", []):
        key = r.get("type")
        rankings[key] = {
            "name": r.get("name"),
            "headline": r.get("headline"),
            "teams": [{
                "rank": x.get("current"),
                "previous": x.get("previous"),
                "record": x.get("recordSummary"),
                **team_brief(x["team"]),
            } for x in r.get("ranks", [])],
        }

    # jogos do CFP na pós-temporada
    sb = get_json(f"{SITE}/college-football/scoreboard?seasontype=3&groups=80&limit=300")
    cfp_games = []
    for ev in sb.get("events", []):
        g = game_brief(ev)
        if g["note"] and "Playoff" in g["note"]:
            cfp_games.append(g)

    if season is None:
        season = sb.get("season", {}).get("year")

    return {"season": season, "conferences": conferences, "rankings": rankings, "cfpGames": cfp_games}


# ---------------------------------------------------------------- main

def write(name: str, data) -> None:
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(os.path.join(DATA_DIR, name), "w") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="atualiza mesmo sem jogos recentes")
    ap.add_argument("--window", type=float, default=1.0,
                    help="atualiza se algum jogo terminou nas últimas N horas (padrão 1)")
    args = ap.parse_args()

    boards = scoreboards()
    if not args.force and not should_update(boards, args.window):
        print(f"Nenhum jogo em andamento nem terminado nas últimas {args.window}h. Nada a atualizar.")
        return 0

    cache = load_cache()
    now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")

    nfl = build_nfl()
    nfl_ids = [t["id"] for c in nfl["conferences"] for d in c["divisions"] for t in d["teams"]]
    nfl["leaders"] = all_leaders("nfl", nfl["season"], nfl_ids, cache)
    nfl["games"] = [game_brief(e) for e in boards["nfl"].get("events", [])]
    nfl["week"] = (boards["nfl"].get("week") or {}).get("number")
    nfl["updated"] = now
    write("nfl.json", nfl)
    print(f"NFL: {len(nfl_ids)} times")

    cfb = build_cfb()
    cfb_ids = sorted({t["id"] for c in cfb["conferences"] for t in c["teams"]})
    cfb["leaders"] = all_leaders("cfb", cfb["season"], cfb_ids, cache)
    cfb["games"] = [game_brief(e) for e in boards["cfb"].get("events", [])]
    cfb["updated"] = now
    write("cfb.json", cfb)
    print(f"College: {len(cfb_ids)} times")

    os.makedirs(os.path.dirname(CACHE_FILE), exist_ok=True)
    with open(CACHE_FILE, "w") as f:
        json.dump(cache, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    write("meta.json", {"updated": now})
    return 0


if __name__ == "__main__":
    sys.exit(main())
