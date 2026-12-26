#!/usr/bin/env python3
"""Baixa os dados da API pública da ESPN e gera os JSON usados pelo site.

Uso:
    python scripts/update_data.py            # só atualiza se há jogo ao vivo, que acabou há pouco ou que ficou para trás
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
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import carreira  # noqa: E402  (recordes de carreira da NFL)
import cfbd  # noqa: E402  (complemento do college via CollegeFootballData)
import futebol  # noqa: E402
import nba  # noqa: E402
import report  # noqa: E402  (report automático da rodada)
import schedule  # noqa: E402  (calendário da temporada inteira)
import solo  # noqa: E402  (esportes sem jogo entre dois times)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "site", "data")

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
        # a ESPN nem sempre manda a campanha pronta na NBA
        "record": s.get("total") or f"{s.get('wins')}-{s.get('losses')}",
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
    """Placar atual de cada liga: a semana corrente na NFL e no college (FBS), o dia na NBA e no futebol."""
    out = {}
    for key, url in (("nfl", f"{SITE}/nfl/scoreboard"), ("cfb", f"{SITE}/college-football/scoreboard?groups=80&limit=300"), ("nba", f"{nba.SITE}/scoreboard"),
                     *((lg, f"{futebol.site(lg)}/scoreboard") for lg in futebol.LEAGUES), *((lg, f"https://site.api.espn.com/apis/site/v2/sports/{m.PATH}/scoreboard") for lg, m in solo.LEAGUES.items())):
        try:
            out[key] = solo.LEAGUES[key].board(get_json) if hasattr(solo.LEAGUES.get(key), "board") else get_json(url)
        except RuntimeError:
            out[key] = {"events": []}
    return out


def nfl_next_week(board: dict) -> list:
    """Jogos da semana seguinte da NFL: o placar da ESPN só traz a atual."""
    stype = (board.get("season") or {}).get("type")
    week = (board.get("week") or {}).get("number")
    if not week or stype not in (2, 3) or (stype == 3 and week >= 4):
        return []
    if stype == 2:
        stype, week = (2, week + 1) if week < 18 else (3, 1)
    else:
        week += 1
    try:
        return get_json(f"{SITE}/nfl/scoreboard?seasontype={stype}&week={week}").get("events", [])
    except RuntimeError:
        return []


def briefs(lg: str, board: dict) -> list:
    """Jogos do placar da ESPN, resumidos; em esporte sem dois times, os eventos que o módulo dele achar."""
    return solo.LEAGUES[lg].games(board) if lg in solo.LEAGUES else [game_brief(ev) for ev in board.get("events", [])]


def end_of(lg: str, g: dict) -> dt.datetime:
    """Fim previsto: o do evento, se ele disser, ou o começo mais a duração de um jogo da liga."""
    if g.get("end"):
        return dt.datetime.fromisoformat(g["end"].replace("Z", "+00:00"))
    return dt.datetime.fromisoformat(g["date"].replace("Z", "+00:00")) + dt.timedelta(hours=GAME_HOURS[lg])


def should_update(boards: dict, hours: float) -> bool:
    """True se há jogo em andamento ou se algum terminou nas últimas `hours` horas."""
    now = dt.datetime.now(dt.timezone.utc)
    for lg, sb in boards.items():
        for g in briefs(lg, sb):
            if g["state"] == "in":
                return True
            # conta a partir do fim aproximado
            if g["completed"] and now - end_of(lg, g) < dt.timedelta(hours=hours):
                return True
    return False


GAME_HOURS = {"nfl": 3.5, "cfb": 3.5, "nba": 2.5, **{lg: 2 for lg in futebol.LEAGUES}, **{lg: m.HOURS for lg, m in solo.LEAGUES.items()}}   # duração aproximada de um jogo
SETTLE_HOURS = 8   # a ESPN ainda corrige estatísticas depois do jogo: atualiza mais uma vez


def load_saved(name: str) -> dict:
    try:
        with open(os.path.join(DATA_DIR, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def missed_game(boards: dict, saved: dict, updated: str | None, now: dt.datetime) -> bool:
    """True se os dados salvos ficaram para trás: o GitHub atrasa ou pula execuções do cron,
    e aí o fim de um jogo pode passar sem nenhuma atualização."""
    if not updated:
        return True
    last = dt.datetime.fromisoformat(updated)
    for lg, sb in boards.items():
        if not sb.get("events"):
            continue  # placar não respondeu: melhor manter o que já está salvo
        old = {g["id"]: g for g in saved.get(lg, {}).get("games", [])}
        fresh = {g["id"]: g for g in briefs(lg, sb)}
        games, current = {**old, **fresh}, set(fresh)
        for gid, g in games.items():
            end = end_of(lg, g)
            before = old.get(gid, {}).get("state")
            if g["state"] == "post":
                # acabou e ainda está salvo como ao vivo ou por começar
                if before in ("in", "pre"):
                    return True
                if g.get("completed") and any(last < mark <= now for mark in (end, end + dt.timedelta(hours=SETTLE_HOURS))):
                    return True
            elif gid not in current and end < now:
                return True  # a semana virou antes de salvar o resultado
    return False


# ---------------------------------------------------------------- líderes por time

STATS_URL = "https://site.web.api.espn.com/apis/common/v3/sports/football"

# apelido -> (categoria, estatística) da ESPN. Listas são somadas.
STAT_KEYS = {
    "gp": [("general", "gamesPlayed")],
    "ff": [("general", "fumblesForced")],
    "fr": [("general", "fumblesRecovered")],
    "cmp": [("passing", "completions")],
    "att": [("passing", "passingAttempts")],
    "pyd": [("passing", "passingYards")],
    "ptd": [("passing", "passingTouchdowns")],
    "int": [("passing", "interceptions")],
    "rtg": [("passing", "QBRating")],
    "car": [("rushing", "rushingAttempts")],
    "ryd": [("rushing", "rushingYards")],
    "rtd": [("rushing", "rushingTouchdowns")],
    "rlong": [("rushing", "longRushing")],
    "fum": [("rushing", "rushingFumbles"), ("receiving", "receivingFumbles")],
    "fl": [("rushing", "rushingFumblesLost"), ("receiving", "receivingFumblesLost")],
    "rec": [("receiving", "receptions")],
    "tgt": [("receiving", "receivingTargets")],
    "recyd": [("receiving", "receivingYards")],
    "rectd": [("receiving", "receivingTouchdowns")],
    "tkl": [("defensive", "totalTackles")],
    "sacks": [("defensive", "sacks")],
    "tfl": [("defensive", "tacklesForLoss")],
    "pd": [("defensive", "passesDefended")],
    "dint": [("defensiveinterceptions", "interceptions")],
    "dinttd": [("defensiveinterceptions", "interceptionTouchdowns")],
    "fgm": [("kicking", "fieldGoalsMade")],
    "fga": [("kicking", "fieldGoalAttempts")],
    "fglong": [("kicking", "longFieldGoalMade")],
    "fg50": [("kicking", "fieldGoalsMade50")],
    "xpm": [("kicking", "extraPointsMade")],
    "xpa": [("kicking", "extraPointAttempts")],
    "punts": [("punting", "punts")],
    "pavg": [("punting", "grossAvgPuntYards")],
    "pnet": [("punting", "netAvgPuntYards")],
    "pin20": [("punting", "puntsInside20")],
    "kr": [("returning", "kickReturns")],
    "kryd": [("returning", "kickReturnYards")],
    "krtd": [("returning", "kickReturnTouchdowns")],
    "pr": [("returning", "puntReturns")],
    "pryd": [("returning", "puntReturnYards")],
    "prtd": [("returning", "puntReturnTouchdowns")],
    "pts": [("scoring", "totalPoints")],
    "td": [("scoring", "totalTouchdowns")],
}


def fetch_players(league_key: str, season: int) -> list:
    """Estatísticas da temporada de todos os jogadores da liga (ataque, defesa e special teams)."""
    slug = LEAGUES[league_key]["slug"]
    players: dict = {}
    urls = []
    for cat in ("offense", "defense", "specialTeams"):
        base = (f"{STATS_URL}/{slug}/statistics/byathlete?region=us&lang=en&contentorigin=espn"
                f"&isqualified=false&limit=1000&category={cat}&season={season}&seasontype=2")
        first = get_json(base + "&page=1")
        pages = first.get("pagination", {}).get("pages", 1)
        yield_pages = [first]
        if pages > 1:
            with ThreadPoolExecutor(max_workers=6) as pool:
                yield_pages += list(pool.map(lambda n: get_json(f"{base}&page={n}"), range(2, pages + 1)))
        for page in yield_pages:
            names = {c["name"]: c["names"] for c in page.get("categories", [])}
            for a in page.get("athletes", []):
                ath = a["athlete"]
                vals = {}
                for c in a.get("categories", []):
                    for n, v in zip(names.get(c["name"], []), c.get("values", [])):
                        if v is not None:
                            vals[(c["name"], n)] = v
                p = players.setdefault(ath["id"], {
                    "id": ath["id"],
                    "n": ath.get("displayName"),
                    "t": str(ath.get("teamId")),
                    "p": (ath.get("position") or {}).get("abbreviation"),
                    "j": ath.get("jersey"),
                })
                for alias, sources in STAT_KEYS.items():
                    total = sum(vals.get(src, 0) or 0 for src in sources)
                    if total and alias not in p:
                        p[alias] = round(total, 1) if isinstance(total, float) and not total.is_integer() else int(total)
    out = [p for p in players.values() if any(k not in ("id", "n", "t", "p", "j", "gp") for k in p)]
    return out


import re

# a ESPN omite o que é zero: "28/53, 437 YDS, 2 TD" (sem INT), "7 CAR, 35 YDS" (sem TD)
LINE_PATTERNS = {
    "passingLeader": (re.compile(r"(\d+)/(\d+), (-?[\d,]+) YDS(?:, (\d+) TD)?(?:, (\d+) INT)?"), ("cmp", "att", "pyd", "ptd", "int")),
    "rushingLeader": (re.compile(r"(\d+) CAR, (-?[\d,]+) YDS(?:, (\d+) TD)?"), ("car", "ryd", "rtd")),
    "receivingLeader": (re.compile(r"(\d+) REC, (-?[\d,]+) YDS(?:, (\d+) TD)?"), ("rec", "recyd", "rectd")),
}


def enrich_cfb_offense(players: list, season: int, team_ids: list) -> list:
    """No college a ESPN não entrega as estatísticas de ataque por jogador na lista geral.
    Completa com os líderes de cada time (que trazem todos os jogadores com estatística) e o roster."""
    by_id = {p["id"]: p for p in players}

    def one(tid):
        try:
            lead = get_json(f"{CORE}/college-football/seasons/{season}/types/2/teams/{tid}/leaders")
            roster = get_json(f"{SITE}/college-football/teams/{tid}/roster")
        except RuntimeError:
            return tid, None, None
        return tid, lead, roster

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(one, team_ids))
    for tid, lead, roster in results:
        HEAD_COACHES.setdefault("cfb", {})[str(tid)] = head_coach(roster)
        if not lead:
            continue
        people = {}
        for g in (roster or {}).get("athletes", []):
            for a in g.get("items", []):
                people[str(a["id"])] = a
        rtg = {}
        for cat in lead.get("categories", []):
            name = cat.get("name")
            for l in cat.get("leaders", []):
                ref = (l.get("athlete") or {}).get("$ref", "")
                if "/athletes/" not in ref:
                    continue
                aid = ref.split("/athletes/")[1].split("?")[0]
                if name == "quarterbackRating":
                    rtg[aid] = l.get("value")
                    continue
                pat = LINE_PATTERNS.get(name)
                if not pat:
                    continue
                m = pat[0].search(l.get("displayValue") or "")
                if not m:
                    continue
                person = people.get(aid, {})
                p = by_id.get(aid)
                if not p:
                    p = by_id[aid] = {"id": aid, "n": person.get("displayName"), "t": str(tid),
                                      "p": (person.get("position") or {}).get("abbreviation"), "j": person.get("jersey")}
                for key, val in zip(pat[1], m.groups()):
                    v = int((val or "0").replace(",", ""))
                    if v:
                        p[key] = v
        for aid, v in rtg.items():
            if aid in by_id and v and by_id[aid].get("att"):
                by_id[aid]["rtg"] = round(v, 1)
    # o roster da ESPN vem incompleto: quem tem estatística mas não está nele é buscado um a um
    def fill(p):
        try:
            a = get_json(f"{CORE}/college-football/seasons/{season}/athletes/{p['id']}")
        except RuntimeError:
            return
        p.update(n=a.get("displayName"), p=(a.get("position") or {}).get("abbreviation"), j=a.get("jersey"))

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(fill, [p for p in by_id.values() if not p.get("n")]))
    for p in by_id.values():
        if not p.get("td"):
            td = (p.get("rtd") or 0) + (p.get("rectd") or 0)
            if td:
                p["td"] = td
    return [p for p in by_id.values() if p.get("n")]


HEAD_COACHES: dict = {}


def head_coach(roster: dict | None) -> dict | None:
    c = ((roster or {}).get("coach") or [None])[0]
    if not c:
        return None
    return {"name": f"{c.get('firstName', '')} {c.get('lastName', '')}".strip(), "exp": c.get("experience")}


WIKI_GROUPS = {
    "head coaches": "head",
    "offensive coaches": "offense",
    "defensive coaches": "defense",
    "special teams coaches": "special",
    "strength and conditioning": "strength",
}
WIKI_LINK = re.compile(r"\[\[(?:[^|\]]*\|)?([^\]]+)\]\]")
WIKI_JUNK = re.compile(r"<[^>]+>|\{\{[^}]*\}\}|'{2,}")


def wiki_text(title: str) -> str:
    """Texto de uma página da Wikipedia; vazio se ela não respondeu."""
    url = f"https://en.wikipedia.org/w/index.php?title={urllib.parse.quote(title)}&action=raw"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "gridiron-tracker/1.0 (site pessoal de estatisticas)"})
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read().decode("utf-8", "replace")
    except Exception:  # noqa: BLE001
        return ""


def wiki_staff(team_name: str) -> list:
    """Comissão técnica da NFL a partir do template '<Time> staff' da Wikipedia."""
    text = wiki_text("Template:" + team_name.replace(" ", "_") + "_staff")
    group = None
    staff = []
    for line in text.splitlines():
        line = line.strip()
        if line.startswith(";"):
            key = line[1:].strip().lower()
            group = next((g for k, g in WIKI_GROUPS.items() if key.startswith(k)), None)
            continue
        if not group or not line.startswith("*"):
            continue
        sep = "–" if "–" in line else (" - " if " - " in line else None)
        if not sep:
            continue
        role, _, who = line[1:].partition(sep)
        who = WIKI_JUNK.sub("", WIKI_LINK.sub(r"\1", who)).strip()
        role = WIKI_JUNK.sub("", WIKI_LINK.sub(r"\1", role)).strip()
        if who:
            staff.append({"g": group, "role": role, "name": re.sub(r"\s+", " ", who)})
    return staff


def build_coaches(nfl: dict) -> dict:
    nfl_teams = [t for c in nfl["conferences"] for d in c["divisions"] for t in d["teams"]]

    def one(t):
        try:
            roster = get_json(f"{SITE}/nfl/teams/{t['id']}/roster")
        except RuntimeError:
            roster = None
        return t["id"], {"head": head_coach(roster), "staff": wiki_staff(t["name"])}

    with ThreadPoolExecutor(max_workers=6) as pool:
        return dict(pool.map(one, nfl_teams))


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
            "ls": [x.get("value") for x in c.get("linescores", [])],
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
        "tbd": comp.get("timeValid") is False,
        "teams": teams,
    }


# ---------------------------------------------------------------- NFL

ODDS_URL = "https://site.web.api.espn.com/apis/fitt/v3/sports/{}/powerindex?region=us&lang=en&season={}&limit=1000"
ODDS_KEYS = {"probmakeplayoffs": "playoffs", "probwindiv": "div", "probmakedivplayoffs": "divRound", "probmakeconfchamp": "confGame",
             "probmaketitlegame": "final", "playinchance": "playin", "probwintitle": "title", "probwinconf": "conf", "projectedw": "projW", "projectedl": "projL", "fpi": "fpi",
             "avgsosrank": "sos", "sosremainingrank": "sosLeft", "fpirank": "fpiRank", "epaoffense": "epaO", "epadefense": "epaD"}


def fetch_odds(path: str, season: int) -> dict:
    """Chances do FPI (BPI na NBA) da ESPN (simulação da temporada feita pela própria ESPN), por time."""
    try:
        d = get_json(ODDS_URL.format(path, season))
    except RuntimeError:
        return {}
    names = {c["name"]: c.get("names", []) for c in d.get("categories", [])}
    out = {}
    for t in d.get("teams", []):
        row = {}
        for c in t.get("categories", []):
            for k, v in zip(names.get(c["name"], []), c.get("values", [])):
                if k in ODDS_KEYS and v is not None and ODDS_KEYS[k] not in row:
                    row[ODDS_KEYS[k]] = round(v, 1)
        out[str(t["team"]["id"])] = row
    return {"updated": d.get("lastUpdated"), "teams": out}


TEAMSTATS_URL = "https://site.web.api.espn.com/apis/common/v3/sports/football/{}/statistics/byteam?region=us&lang=en&contentorigin=espn&limit=300{}"


def fetch_teamstats(slug: str) -> dict:
    """Estatísticas do time inteiro (ataque = próprias, defesa = dos adversários), para os rankings de ataque e defesa."""
    try:
        d = get_json(TEAMSTATS_URL.format(slug, "&groups=80" if slug != "nfl" else ""))
    except RuntimeError:
        return {}
    names = {c["name"]: c.get("names", []) for c in d.get("categories", [])}
    out = {}
    for t in d.get("teams", []):
        own, opp = {}, {}
        for c in t.get("categories", []):
            side = opp if (c.get("displayName") or "").startswith("Opponent") else own
            for k, v in zip(names.get(c["name"], []), c.get("values", [])):
                key = f"{c['name']}.{k}"
                if v is not None and key not in side:
                    side[key] = v
        def pick(x):
            g = x.get("general.gamesPlayed") or 0
            plays = (x.get("passing.passingAttempts") or 0) + (x.get("passing.sacks") or 0) + (x.get("rushing.rushingAttempts") or 0)
            tot = x.get("passing.netTotalYards") or x.get("passing.totalYards") or 0
            r = {
                "g": g,
                "ppg": x.get("passing.totalPointsPerGame"),
                "ypg": x.get("passing.netYardsPerGame") or x.get("passing.yardsPerGame"),
                "pypg": x.get("passing.netPassingYardsPerGame"),
                "rypg": x.get("rushing.rushingYardsPerGame"),
                "ypp": tot / plays if plays else None,
                "td": (x.get("passing.passingTouchdowns") or 0) + (x.get("rushing.rushingTouchdowns") or 0),
                "third": x.get("miscellaneous.thirdDownConvPct"),
                "int": x.get("passing.interceptions"),
                "sacks": x.get("passing.sacks"),
                "fl": x.get("general.fumblesLost"),
                "fd": x.get("miscellaneous.firstDowns"),
            }
            if r["pypg"] is None and r["ypg"] is not None and r["rypg"] is not None:
                r["pypg"] = r["ypg"] - r["rypg"]
            if x.get("passing.interceptions") is not None:
                r["to"] = (x.get("passing.interceptions") or 0) + (x.get("general.fumblesLost") or 0)
            return {k: (round(v, 2) if isinstance(v, float) else v) for k, v in r.items() if v is not None}
        out[str(t["team"]["id"])] = {"off": pick(own), "def": pick(opp),
                                     "take": own.get("miscellaneous.totalTakeaways"), "give": own.get("miscellaneous.totalGiveaways")}
    return out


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

    # jogos de playoff; o Super Bowl vem na semana 4 ou 5, conforme o ano, e a outra traz o Pro Bowl ou nada
    playoff_games = []
    for week in (1, 2, 3, 4, 5):
        try:
            sb = get_json(f"{SITE}/nfl/scoreboard?seasontype=3&week={week}")
        except RuntimeError:
            continue
        for ev in sb.get("events", []):
            g = game_brief(ev)
            if week > 3 and "Super Bowl" not in (g["note"] or ""):
                continue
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
    post_games = []
    for ev in sb.get("events", []):
        g = game_brief(ev)
        post_games.append(g)
        if g["note"] and "Playoff" in g["note"]:
            cfp_games.append(g)

    if season is None:
        season = sb.get("season", {}).get("year")

    return {"season": season, "conferences": conferences, "rankings": rankings, "cfpGames": cfp_games, "postGames": post_games}


# ---------------------------------------------------------------- main

def write(name: str, data) -> None:
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(os.path.join(DATA_DIR, name), "w") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def update_nfl(board: dict, now: str) -> dict:
    nfl = build_nfl()
    players = fetch_players("nfl", nfl["season"])
    write("players-nfl.json", players)
    try:  # só a página Recordes usa: se falhar, o resto da NFL não espera
        write("career-nfl.json", carreira.build(get_json, CORE, players, wiki_text(carreira.WINS), load_saved("career-nfl.json")))
    except Exception as e:  # noqa: BLE001
        print(f"::warning::recordes de carreira não atualizaram ({type(e).__name__}: {e})")
    nfl["games"] = [game_brief(e) for e in board.get("events", []) + nfl_next_week(board)]
    nfl["week"] = (board.get("week") or {}).get("number")
    nfl["updated"] = now
    nfl["odds"] = fetch_odds("football/nfl", nfl["season"])
    nfl["teamStats"] = fetch_teamstats("nfl")
    print(f"NFL: {sum(len(d['teams']) for c in nfl['conferences'] for d in c['divisions'])} times")
    return nfl


def update_cfb(board: dict, now: str) -> dict:
    cfb = build_cfb()
    teams = [t for c in cfb["conferences"] for t in c["teams"]]
    ids = sorted({t["id"] for t in teams})
    players = enrich_cfb_offense(fetch_players("cfb", cfb["season"]), cfb["season"], ids)
    write("players-cfb.json", cfbd.enrich(players, cfb["season"], teams, os.path.join(DATA_DIR, "cfbd-cfb.json")))
    cfb["games"] = [game_brief(e) for e in board.get("events", [])]
    cfb["updated"] = now
    cfb["odds"] = fetch_odds("football/college-football", cfb["season"])
    cfb["teamStats"] = fetch_teamstats("college-football")
    print(f"College: {len(ids)} times")
    return cfb


def two_days(board: dict, site: str) -> list:
    """O placar da ESPN traz só um dia, e de manhã ainda é o da véspera: guarda ontem e hoje, na data de lá."""
    events = {e["id"]: e for e in board.get("events", [])}
    east = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=5)
    for day in (east - dt.timedelta(days=1), east):
        events.update({e["id"]: e for e in get_json(f"{site}/scoreboard?dates={day:%Y%m%d}").get("events", [])})
    return [game_brief(e) for e in events.values()]


def update_nba(board: dict, now: str) -> dict:
    d = nba.standings(get_json, standing_row)
    write("players-nba.json", nba.players(get_json, d["season"]))
    d["games"] = two_days(board, nba.SITE)
    d["updated"] = now
    d["odds"] = fetch_odds(nba.PATH, d["season"])
    d["teamStats"] = nba.team_stats(get_json)
    print(f"NBA: {sum(len(v['teams']) for c in d['conferences'] for v in c['divisions'])} times")
    return d


COACHES = {}  # técnicos do futebol, que vêm junto com os outros dados da liga


def update_soccer(lg: str):
    def update(board: dict, now: str) -> dict:
        plan, clock = load_saved(f"schedule-{lg}.json"), dt.datetime.now(dt.timezone.utc)
        if futebol.is_cup(lg) and plan.get("season") != futebol.season(lg, get_json, clock)[0]:
            plan = schedule.run(lg, get_json, plan, clock)  # na copa, parte dos times só aparece no calendário
        d, players, COACHES[lg], matches = futebol.build(lg, get_json, clock, load_saved(f"{lg}.json"), plan, load_saved(f"matches-{lg}.json"))
        write(f"matches-{lg}.json", matches)  # o site não lê: é a soma dos jogos já contados
        write(f"players-{lg}.json", players)
        d["games"] = [g for g in two_days(board, futebol.site(lg)) if g["status"] != "Postponed"]
        d["updated"] = now
        if futebol.is_cup(lg):
            past = load_saved(f"cup-{lg}.json")
            write(f"cup-{lg}.json", futebol.history(lg, get_json, schedule.brief, d["season"], past))
        print(f"{futebol.LEAGUES[lg]['name']}: {sum(len(c['teams']) for c in d['conferences'])} times")
        return d
    return update


def update_solo(lg: str):
    def update(board: dict, now: str) -> dict:
        d = {**solo.LEAGUES[lg].update(get_json, board, dt.datetime.fromisoformat(now), load_saved, write), "updated": now}
        print(f"{lg}: {sum(len(c['teams']) for c in d['conferences'])} atletas e equipes")
        return d
    return update


# Liga nova: a chave é a do LEAGUES do site (site/leagues.js) e a função devolve o que vai em data/<liga>.json.
UPDATES = {"nfl": update_nfl, "cfb": update_cfb, "nba": update_nba, **{lg: update_soccer(lg) for lg in futebol.LEAGUES}, **{lg: update_solo(lg) for lg in solo.LEAGUES}}


def update_all(lgs: list, boards: dict, saved: dict, now: str) -> tuple[dict, list]:
    """Atualiza cada liga da lista por conta própria: a que falhar fica com os dados que já tinha. Devolve (dados, ligas que falharam)."""
    data, failed = {}, []
    for lg in lgs:
        try:
            data[lg] = UPDATES[lg](boards.get(lg) or {"events": []}, now)
            write(f"{lg}.json", data[lg])
        except Exception as e:  # noqa: BLE001
            print(f"::warning::{lg} não atualizou ({type(e).__name__}: {e})")  # aparece no resumo da rotina no GitHub
            data[lg] = saved.get(lg) or {}
            failed.append(lg)
    return data, failed


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="atualiza mesmo sem jogos recentes")
    ap.add_argument("--window", type=float, default=1.0,
                    help="atualiza se algum jogo terminou nas últimas N horas (padrão 1)")
    ap.add_argument("--only", default="", help="só estas ligas, separadas por vírgula (ex.: nba)")
    args = ap.parse_args()
    only = [lg for lg in UPDATES if lg in args.only.split(",")] or list(UPDATES)

    boards = scoreboards()
    saved = {lg: load_saved(f"{lg}.json") for lg in UPDATES}
    # cada liga anda sozinha: jogo da NBA quase todo dia não refaz NFL e college
    meta, clock = load_saved("meta.json"), dt.datetime.now(dt.timezone.utc)
    seen = {lg: meta.get("leagues", {}).get(lg) or (meta.get("updated") if saved[lg] else None) for lg in UPDATES}
    turned = lambda lg: lg in futebol.LEAGUES and saved[lg] and boards.get(lg, {}).get("leagues") and futebol.season(lg, lambda _: boards[lg], clock)[0] != saved[lg].get("season")  # noqa: E731
    due = lambda lg: hasattr(solo.LEAGUES.get(lg), "due") and solo.LEAGUES[lg].due(saved[lg], clock)  # noqa: E731
    # evento a cada uma ou duas semanas: sem isto, luta ou inscrição que mudou no meio só entraria no evento seguinte
    daily = lambda lg: lg in solo.LEAGUES and (not seen[lg] or clock - dt.datetime.fromisoformat(seen[lg]) > dt.timedelta(hours=23))  # noqa: E731
    lgs = [lg for lg in only if args.force or turned(lg) or daily(lg) or due(lg) or missed_game({lg: boards[lg]}, saved, seen[lg], clock) or should_update({lg: boards[lg]}, args.window)]
    if not lgs:
        print(f"Nenhum jogo em andamento, terminado nas últimas {args.window}h ou faltando nos dados salvos. Nada a atualizar.")
        return 0

    now = clock.isoformat(timespec="minutes")
    data, failed = update_all(lgs, boards, saved, now)
    if len(failed) == len(lgs):
        return 1
    coaches = load_saved("coaches.json")
    if data.get("nfl"):
        coaches["nfl"] = build_coaches(data["nfl"])
    if HEAD_COACHES.get("cfb"):  # vieram junto com os elencos do college
        coaches["cfb"] = {tid: {"head": h, "staff": []} for tid, h in HEAD_COACHES["cfb"].items()}
    if data.get("nba"):
        coaches["nba"] = nba.coaches(get_json, data["nba"], head_coach, coaches.get("nba", {}))
    for lg, found in COACHES.items():
        coaches[lg] = {tid: c for tid, c in {**coaches.get(lg, {}), **found}.items() if c}
        if futebol.is_cup(lg):  # o clube que também joga uma liga daqui tem o técnico de lá, atualizado mais vezes
            ids = {t["id"] for c in data[lg]["conferences"] for t in c["teams"]} | {t["id"] for t in data[lg].get("others", [])}
            coaches[lg].update({tid: c for x in futebol.LEAGUES if not futebol.is_cup(x) for tid, c in coaches.get(x, {}).items() if tid in ids})
    write("coaches.json", coaches)
    for lg in lgs:
        name = f"schedule-{lg}.json"
        write(name, schedule.run(lg, get_json, load_saved(name), dt.datetime.now(dt.timezone.utc)))
    report.run(get_json, boards, {lg: d for lg, d in data.items() if d}, DATA_DIR)  # depois do calendário: o do futebol lê a rodada de lá
    # a liga que falhou fica com a hora antiga, e a próxima rodada tenta de novo
    write("meta.json", {"updated": now, "leagues": {**{lg: t for lg, t in seen.items() if t}, **{lg: now for lg in lgs if lg not in failed}}})
    return 0


if __name__ == "__main__":
    sys.exit(main())
