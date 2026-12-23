"""Dados da NBA para site/data: classificação, números por jogo dos jogadores e dos times e técnicos. Quem chama é o update_data.py."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor

PATH = "basketball/nba"
SITE = f"https://site.api.espn.com/apis/site/v2/sports/{PATH}"
STANDINGS = f"https://site.api.espn.com/apis/v2/sports/{PATH}/standings?level=3"
STATS = f"https://site.web.api.espn.com/apis/common/v3/sports/{PATH}/statistics"

# apelido -> nome na ESPN. Tudo por jogo, menos gp, dd e td3 (totais da temporada)
PLAYER_KEYS = {
    "gp": "gamesPlayed", "min": "avgMinutes", "pts": "avgPoints", "reb": "avgRebounds", "ast": "avgAssists", "stl": "avgSteals", "blk": "avgBlocks",
    "tov": "avgTurnovers", "fgp": "fieldGoalPct", "fga": "avgFieldGoalsAttempted", "tpm": "avgThreePointFieldGoalsMade", "tpp": "threePointFieldGoalPct",
    "tpa": "avgThreePointFieldGoalsAttempted", "ftp": "freeThrowPct", "fta": "avgFreeThrowsAttempted", "dd": "doubleDouble", "td3": "tripleDouble",
}
TEAM_KEYS = {
    "ppg": "avgPoints", "fgp": "fieldGoalPct", "tpp": "threePointFieldGoalPct", "tpm": "avgThreePointFieldGoalsMade", "ftp": "freeThrowPct",
    "reb": "avgRebounds", "ast": "avgAssists", "tov": "avgTurnovers", "stl": "avgSteals", "blk": "avgBlocks",
}


def _short(v):
    v = round(float(v), 1)
    return int(v) if v.is_integer() else v


def standings(get_json, row) -> dict:
    """Conferências com as divisões. O seed da ESPN é a posição na conferência (1 a 15), já com os desempates."""
    st = get_json(STANDINGS)

    def team(e):
        s = {x.get("type"): x.get("summary") or x.get("displayValue") for x in e["stats"]}
        return {**row(e), "pf": s.get("avgpointsfor"), "pa": s.get("avgpointsagainst"), "diff": s.get("differential"),
                "l10": s.get("lasttengames")}

    confs = [{"name": c["name"], "abbr": c.get("abbreviation"),
              "divisions": [{"name": d["name"], "abbr": d.get("abbreviation"), "teams": [team(e) for e in d["standings"]["entries"]]} for d in c["children"]]}
             for c in st["children"]]
    return {"season": st["seasons"][0]["year"], "conferences": confs}


def players(get_json, season: int) -> list:
    # isqualified=false: sem isso só vêm os 300 e poucos com o mínimo de jogos
    url = f"{STATS}/byathlete?region=us&lang=en&contentorigin=espn&isqualified=false&limit=200&season={season}&seasontype=2"
    first = get_json(f"{url}&page=1")
    pages = [first] + [get_json(f"{url}&page={n}") for n in range(2, first.get("pagination", {}).get("pages", 1) + 1)]
    out = {}
    for page in pages:
        names = {c["name"]: c["names"] for c in page["categories"]}
        for a in page.get("athletes", []):
            vals = {n: v for c in a["categories"] for n, v in zip(names.get(c["name"], []), c.get("values", [])) if v is not None}
            ath = a["athlete"]
            p = {"id": ath["id"], "n": ath.get("displayName"), "t": str(ath.get("teamId")), "p": (ath.get("position") or {}).get("abbreviation"), "j": ath.get("jersey")}
            p.update({k: _short(vals[n]) for k, n in PLAYER_KEYS.items() if vals.get(n)})
            if p.get("gp"):
                out[p["id"]] = p
    return list(out.values())


def team_stats(get_json) -> dict:
    """Por jogo: "off" é o que o time faz e "def" o que os adversários fazem contra ele (menos stl e blk, que são os do próprio time)."""
    d = get_json(f"{STATS}/byteam?region=us&lang=en&contentorigin=espn&limit=300")
    names = {c["name"]: c["names"] for c in d["categories"] if c.get("names")}
    out = {}
    for t in d["teams"]:
        side = {"off": {}, "def": {}}
        for c in t["categories"]:
            if c["name"] != "differential":
                side["def" if c["displayName"].startswith("Opponent") else "off"].update(zip(names[c["name"]], c["values"]))
        row = {k: {a: round(v[n], 1) for a, n in TEAM_KEYS.items() if v.get(n) is not None} for k, v in side.items()}
        for a in ("stl", "blk"):
            row["def"][a] = row["off"].pop(a, None)
        out[str(t["team"]["id"])] = row
    return out


def coaches(get_json, data: dict, head_coach, old: dict) -> dict:
    ids = [t["id"] for c in data["conferences"] for d in c["divisions"] for t in d["teams"]]

    def one(tid):
        try:
            return tid, {"head": head_coach(get_json(f"{SITE}/teams/{tid}/roster")), "staff": []}
        except RuntimeError:
            return tid, old.get(tid) or {"head": None, "staff": []}

    with ThreadPoolExecutor(max_workers=6) as pool:
        return dict(pool.map(one, ids))
