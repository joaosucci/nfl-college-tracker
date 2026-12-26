"""Calendário da temporada inteira (site/data/schedule-<liga>.json): todos os jogos da liga, separados por semana.

A aba Jogos e a aba Jogos de cada liga abrem qualquer dia ou semana a partir daqui; o placar ao vivo entra por cima, no navegador.
Semana que já acabou não é baixada de novo.
"""

from __future__ import annotations

import datetime as dt

import futebol
import solo

SITE = "https://site.api.espn.com/apis/site/v2/sports"
LEAGUES = {"nfl": ("football/nfl", ""), "cfb": ("football/college-football", "&groups=80&limit=400"), "nba": ("basketball/nba", ""),
           **{lg: (x["path"], "") for lg, x in futebol.LEAGUES.items()}}
BY_MONTH = {"nba", *futebol.LEAGUES}  # ligas sem semanas no calendário da ESPN: baixadas mês a mês e separadas aqui por semana, de segunda a domingo (futebol: por rodada)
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


def to_be_decided(team: dict) -> bool:
    """No futebol a ESPN usa times de mentira ("TBD Home"), com id positivo."""
    return (team.get("displayName") or "").startswith("TBD")


def brief(ev: dict, teams: dict) -> dict | None:
    """Jogo resumido; "t", "s" e "l" vêm na ordem visitante, mandante. Time fica à parte, em teams."""
    comp = ev["competitions"][0]
    sides = {c.get("homeAway"): c for c in comp["competitors"]}
    if set(sides) != {"home", "away"}:
        return None
    pair = [sides["away"], sides["home"]]
    for c in pair:
        t = c["team"]
        if int(t["id"]) > 0 and not to_be_decided(t):  # negativo = adversário a definir
            name = t.get("displayName") or ""
            teams[str(t["id"])] = [futebol.club_abbr(t.get("abbreviation"), name), futebol.club_name(name), t.get("logo") or futebol.NO_LOGO] if ev.get("uid", "").startswith("s:600~") else [t.get("abbreviation"), name, t.get("logo")]
    kind = comp["status"]["type"]
    g = {"i": ev["id"], "d": ev["date"], "t": ["-1" if to_be_decided(c["team"]) else str(c["team"]["id"]) for c in pair], "st": kind["state"]}
    if kind["state"] != "pre":
        g["s"] = [str(c.get("score") or "0") for c in pair]
        g["x"] = kind.get("shortDetail")
        if all(c.get("linescores") for c in pair):
            g["l"] = [[int(x.get("value") or 0) for x in c["linescores"]] for c in pair]
    if kind.get("completed"):
        g["c"] = 1
    if comp.get("leg"):
        g["e"] = int(comp["leg"].get("value") or 0)  # 1 = ida, 2 = volta
    if kind["state"] != "pre" and all(c.get("shootoutScore") is not None for c in pair) and any(c["shootoutScore"] for c in pair):
        g["pk"] = [int(c["shootoutScore"]) for c in pair]
    note = next((n["headline"] for n in comp.get("notes", []) if n.get("headline")), None)
    if note:
        g["n"] = note
    names = (comp.get("broadcasts") or [{}])[0].get("names")
    if names and kind["state"] != "post":
        g["b"] = names[0]
    if comp.get("timeValid") is False:
        g["u"] = 1  # horário a definir
    if kind["name"] in ("STATUS_POSTPONED", "STATUS_CANCELED") and kind["state"] == "post" and ev["season"].get("type") not in (1, 2, 3, 5):
        # futebol: o adiado vem como encerrado em 0 a 0; o jogo remarcado pode ganhar outro id
        g = {**{k: v for k, v in g.items() if k not in ("s", "l")}, "st": "pre", "x": "Adiado", "u": 1}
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


MONTHS = "jan fev mar abr mai jun jul ago set out nov dez".split()
NBA_ROUNDS = (("1st Round", "1ª rodada"), ("Semifinals", "Semifinais de conferência"), ("NBA Finals", "Finais da NBA"), ("Finals", "Finais de conferência"))
ROUND_ORDER = ["Playoffs", "1ª rodada", "Semifinais de conferência", "Finais de conferência", "Finais da NBA"]


def when(g: dict) -> dt.datetime:
    return dt.datetime.fromisoformat(g["d"].replace("Z", "+00:00"))


def week_by_date(stype: int, g: dict) -> tuple:
    """(chave, nome) da semana do jogo, pelo dia em Brasília; pré-temporada, play-in e cada rodada dos playoffs ficam juntos."""
    if stype == 1:
        return "1-1", "Pré-temporada"
    if stype == 5:
        return "5-1", "Play-in"
    if stype == 3:
        name = next((pt for en, pt in NBA_ROUNDS if en in g.get("n", "")), "Playoffs")
        return f"3-{ROUND_ORDER.index(name)}", name
    day = (when(g) - dt.timedelta(hours=3)).date()
    a = day - dt.timedelta(days=day.weekday())
    b = a + dt.timedelta(days=6)
    start = f"{a.day}" if a.month == b.month else f"{a.day} {MONTHS[a.month - 1]}"
    return f"2-{a}", f"{start} a {b.day} {MONTHS[b.month - 1]}"


def next_season(lg: str, get_json, weeks: list, year: int, saved: dict, now: dt.datetime) -> dict:
    """{"next": {season, teams, games}}: os jogos já marcados da temporada seguinte, enquanto o site ainda mostra a que acabou. Vazio com jogo por fazer."""
    if not weeks or any(g["st"] != "post" for w in weeks for g in w["games"]):
        return {}
    teams, games, empty = {}, [], 0
    y, m = now.year, now.month
    for _ in range(13):  # do mês em que uma acaba ao mês em que a outra acaba
        try:
            events = get_json(f"{SITE}/{LEAGUES[lg][0]}/scoreboard?dates={y}{m:02}&limit=1000").get("events", [])
        except RuntimeError as e:
            print(f"Calendário {lg} {year + 1}: {e}")
            return {"next": saved["next"]} if saved.get("next") else {}
        found = []
        for e in events:
            g = brief(e, teams) if e["season"]["year"] == year + 1 else None
            if not g or g["st"] != "pre":
                continue
            if futebol.is_cup(lg):  # a nota da ESPN vem em inglês ("1st Leg")
                g["n"] = futebol.phase(e["season"].get("slug"), lg)[1] + {1: ", ida", 2: ", volta"}.get(g.get("e"), "")
            found.append(g)
        games += found
        empty = 0 if found else empty + 1
        if empty == 3:  # três meses seguidos sem jogo: o resto ainda não foi marcado
            break
        y, m = (y, m + 1) if m < 12 else (y + 1, 1)
    return {"next": {"season": year + 1, "teams": teams, "games": sorted(games, key=lambda g: g["d"])}} if games else {}


def build_months(lg: str, get_json, saved: dict, now: dt.datetime) -> dict:
    """Um pedido por mês: o ano inteiro passa do limite de 1000 jogos da ESPN e vem cortado sem avisar."""
    slug = LEAGUES[lg][0]
    if lg in futebol.LEAGUES:
        year, first, last = futebol.season(lg, get_json, now)
    else:
        s = get_json(f"{SITE}/{slug}/scoreboard")["leagues"][0]["season"]
        year, first, last = s["year"], *(dt.date.fromisoformat(s[k][:10]) for k in ("startDate", "endDate"))
    if saved.get("season") != year:
        saved = {}
    old: dict = {}
    for w in saved.get("weeks", []):
        for g in w["games"]:
            old.setdefault(g["m"], []).append((w["k"], w["n"], g))
    teams, weeks = dict(saved.get("teams", {})), {}
    y, m = first.year, first.month
    while (y, m) <= (last.year, last.month):
        month = f"{y}{m:02}"
        rows = old.get(month, [])
        if not (month < now.strftime("%Y%m") and is_settled({"games": [g for *_, g in rows]}, now)):
            try:
                events = get_json(f"{SITE}/{slug}/scoreboard?dates={month}&limit=1000").get("events", [])
                pairs = [(e["season"], brief(e, teams)) for e in events if e["season"]["year"] == year]
                phased = lambda s: futebol.is_cup(lg) or (lg in futebol.LEAGUES and futebol.phase(s.get("slug"))[0] == "ac")  # noqa: E731
                rows = [(*week_by_date(s["type"], g), {**g, "m": month, **({"q": s["slug"]} if phased(s) else {})}) for s, g in pairs if g]
            except RuntimeError as e:
                print(f"Calendário {lg} {month}: {e}")
        for k, n, g in rows:
            weeks.setdefault(k, {"k": k, "n": n, "games": []})["games"].append(g)
        y, m = (y, m + 1) if m < 12 else (y + 1, 1)
    if futebol.is_cup(lg):
        # a fase fica no jogo ("q"): é o que separa quando o mês não é baixado de novo
        games = [(g["q"], {k: v for k, v in g.items() if k != "n"}) for w in weeks.values() for g in w["games"]]
        out = futebol.cup_weeks(games, lg)
        return {"season": year, "teams": teams, "weeks": out, **next_season(lg, get_json, out, year, saved, now)}
    if lg in futebol.LEAGUES:
        every = [g for w in weeks.values() for g in w["games"]]
        games = [g for g in every if "q" not in g]
        out = futebol.rounds(games) or futebol.rounds_by_date(games, saved.get("weeks", []))
        if out:
            out += futebol.cup_weeks([(g["q"], {k: v for k, v in g.items() if k != "n"}) for g in every if "q" in g])  # playoffs de acesso
            return {"season": year, "teams": teams, "weeks": out, **next_season(lg, get_json, out, year, saved, now)}
        print(f"Calendário {lg}: não deu para separar por rodada, ficou por semana")
    out = sorted(weeks.values(), key=lambda w: min(g["d"] for g in w["games"]))
    for w in out:
        w["games"].sort(key=lambda g: g["d"])
    return {"season": year, "teams": teams, "weeks": out}


def run(lg: str, get_json, saved: dict, now: dt.datetime) -> dict:
    try:
        out = solo.LEAGUES[lg].schedule(get_json, saved, now) if lg in solo.LEAGUES else (build_months if lg in BY_MONTH else build)(lg, get_json, saved, now)
    except (RuntimeError, KeyError, IndexError) as e:
        print(f"Calendário {lg}: {e}")
        out = saved or {"season": None, "teams": {}, "weeks": []}
    print(f"Calendário {lg}: {sum(len(w['games']) for w in out['weeks'])} {'eventos' if lg in solo.LEAGUES else 'jogos'}")
    return out
