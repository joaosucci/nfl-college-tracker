"""Calendário da temporada inteira (site/data/schedule.json): todos os jogos de cada liga, separados por semana.

A aba Jogos e a aba Jogos de cada liga abrem qualquer dia ou semana a partir daqui; o placar ao vivo entra por cima, no navegador.
Semana que já acabou não é baixada de novo.
"""

from __future__ import annotations

import datetime as dt

SITE = "https://site.api.espn.com/apis/site/v2/sports/football"
LEAGUES = {"nfl": ("nfl", ""), "cfb": ("college-football", "&groups=80&limit=400")}
SETTLED = dt.timedelta(hours=24)  # a ESPN ainda corrige placares depois do jogo
NFL_POST = {"Wild Card": "Wild Card", "Divisional Round": "Divisional", "Conference Championships": "Finais de conferência"}


def week_name(lg: str, stype: int, value: int, label: str) -> str:
    if stype == 1:
        return "Pré-temporada"
    if stype == 2:
        return f"Semana {value}"
    return NFL_POST.get(label, label) if lg == "nfl" else "Bowls e playoff"


def weeks_of(lg: str, board: dict) -> list:
    """(tipo da temporada, número, nome) de cada semana do calendário da ESPN, sem a folga entre temporadas."""
    out = []
    for part in board["leagues"][0].get("calendar", []):
        if isinstance(part, dict) and int(part.get("value", 0)) in (1, 2, 3):
            stype = int(part["value"])
            out += [(stype, int(w["value"]), week_name(lg, stype, int(w["value"]), w["label"])) for w in part.get("entries", [])]
    return out


def brief(ev: dict, teams: dict) -> dict | None:
    """Jogo resumido; "t", "s" e "l" vêm na ordem visitante, mandante. Time fica à parte, em teams."""
    comp = ev["competitions"][0]
    sides = {c.get("homeAway"): c for c in comp["competitors"]}
    if set(sides) != {"home", "away"}:
        return None
    pair = [sides["away"], sides["home"]]
    for c in pair:
        t = c["team"]
        if int(t["id"]) > 0:  # negativo = adversário a definir
            teams[str(t["id"])] = [t.get("abbreviation"), t.get("displayName"), t.get("logo")]
    kind = comp["status"]["type"]
    g = {"i": ev["id"], "d": ev["date"], "t": [str(c["team"]["id"]) for c in pair], "st": kind["state"]}
    if kind["state"] != "pre":
        g["s"] = [str(c.get("score") or "0") for c in pair]
        g["x"] = kind.get("shortDetail")
        if all(c.get("linescores") for c in pair):
            g["l"] = [[int(x.get("value") or 0) for x in c["linescores"]] for c in pair]
    if kind.get("completed"):
        g["c"] = 1
    note = next((n["headline"] for n in comp.get("notes", []) if n.get("headline")), None)
    if note:
        g["n"] = note
    names = (comp.get("broadcasts") or [{}])[0].get("names")
    if names and kind["state"] != "post":
        g["b"] = names[0]
    if comp.get("timeValid") is False:
        g["u"] = 1  # horário a definir
    return g


def is_settled(week: dict, now: dt.datetime) -> bool:
    games = week["games"]
    return bool(games) and all(g["st"] == "post" and now - dt.datetime.fromisoformat(g["d"].replace("Z", "+00:00")) > SETTLED for g in games)


def build(lg: str, get_json, saved: dict, now: dt.datetime) -> dict:
    slug, extra = LEAGUES[lg]
    board = get_json(f"{SITE}/{slug}/scoreboard?{extra.lstrip('&')}")
    season = board["leagues"][0]["season"]["year"]
    if saved.get("season") != season:
        saved = {}
    old = {w["k"]: w for w in saved.get("weeks", [])}
    teams, weeks, seen = dict(saved.get("teams", {})), [], set()
    for stype, value, name in weeks_of(lg, board):
        key = f"{stype}-{value}"
        week = old.get(key)
        if not week or not is_settled(week, now):
            try:
                events = get_json(f"{SITE}/{slug}/scoreboard?seasontype={stype}&week={value}&dates={season}{extra}").get("events", [])
                week = {"k": key, "n": name, "games": [g for g in (brief(e, teams) for e in events) if g]}
            except RuntimeError as e:
                print(f"Calendário {lg} {key}: {e}")
                if not week:
                    continue
        # a ESPN repete no "CFP" os jogos dos bowls
        week["games"] = [g for g in week["games"] if g["i"] not in seen]
        seen.update(g["i"] for g in week["games"])
        if lg == "cfb" and stype == 2 and sum("Championship" in g.get("n", "") for g in week["games"]) * 2 > len(week["games"]):
            week["n"] = "Finais de conferência"
        if week["games"]:
            weeks.append(week)
    return {"season": season, "teams": teams, "weeks": weeks}


def run(get_json, saved: dict, now: dt.datetime) -> dict:
    out = {}
    for lg in LEAGUES:
        try:
            out[lg] = build(lg, get_json, saved.get(lg) or {}, now)
        except (RuntimeError, KeyError, IndexError) as e:
            print(f"Calendário {lg}: {e}")
            out[lg] = saved.get(lg) or {"season": None, "teams": {}, "weeks": []}
        print(f"Calendário {lg}: {sum(len(w['games']) for w in out[lg]['weeks'])} jogos")
    return out
