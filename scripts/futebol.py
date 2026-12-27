"""Dados das ligas de futebol para site/data: tabela, jogos por rodada, elencos com números, estatísticas dos times e técnicos.
Quem chama é o update_data.py (dados da liga), o schedule.py (calendário) e o update_stadiums.py. Liga nova: uma entrada em LEAGUES."""
from __future__ import annotations

import datetime as dt
import json
import re
import statistics
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

# path = liga na ESPN; wiki = artigo da temporada na Wikipedia em inglês (zonas da tabela, técnicos e estádios)
# club_wiki = artigo da temporada de cada clube (transferências); nos títulos, {y} vem de span()
# split = a temporada cruza o ano: 2026 na ESPN é 2026-27
# zones = zonas usadas enquanto o artigo não responde: posição -> zona (nomes em ZONES, no site/soccer.js)
# cup = copa com fases (grupos, mata-mata): os jogos são separados por fase, e os números dos times vêm da soma dos jogos.
#   first = primeira temporada do histórico (data/cup-<liga>.json); shift = até este ano a ESPN chama a temporada pelo ano anterior
#   bracket, bracket_at = artigo do mata-mata e o que vem logo antes dos oito confrontos das oitavas (sem eles, a ordem sai de quem enfrentou quem)
#   slugs = nomes de fase que nesta copa querem dizer outra coisa (vêm antes de PHASES); late = meses do ano seguinte em que a temporada ainda teve jogo
# of = "da" ou "do" antes do nome (sem ele, "da"); country = país dos clubes de uma liga nacional (sem ele, a chave da liga)
# words = a ESPN põe a mesma notícia em todas as ligas do clube: aqui só entra a que fala do campeonato
# table = predefinição com a tabela, quando o artigo da temporada só a cita (é de lá que saem as zonas)
# sem club_wiki, a liga não tem transferências: quase nenhum clube dela tem artigo da temporada, e os da Série A já estão no Brasileirão
LEAGUES = {
    "bra": {
        "path": "soccer/bra.1", "name": "Brasileirão", "wiki": "{y}_Campeonato_Brasileiro_Série_A", "club_wiki": "{y} {club} season",
        "zones": {**{n: "lib" for n in range(1, 5)}, 5: "lib2", 6: "lib2", **{n: "sula" for n in range(7, 13)}, **{n: "reb" for n in range(17, 21)}},
    },
    "brb": {
        "path": "soccer/bra.2", "words": "Série B|Segundona", "name": "Série B", "wiki": "{y}_Campeonato_Brasileiro_Série_B", "country": "bra",
        "zones": {1: "ace", 2: "ace", **{n: "pac" for n in range(3, 7)}, **{n: "reb" for n in range(17, 21)}},
    },
    "eng": {
        "path": "soccer/eng.1", "name": "Premier League", "wiki": "{y}_Premier_League", "club_wiki": "{y} {club} season", "split": True,
        "zones": {**{n: "ucl" for n in range(1, 5)}, 5: "uel", **{n: "reb" for n in range(18, 21)}},
    },
    "esp": {
        "path": "soccer/esp.1", "name": "LALIGA", "wiki": "{y}_La_Liga", "table": "Template:{y}_La_Liga_table", "club_wiki": "{y} {club} season", "split": True,
        "zones": {**{n: "ucl" for n in range(1, 5)}, 5: "uel", 6: "uecl", **{n: "reb" for n in range(18, 21)}},
    },
    "ita": {
        "path": "soccer/ita.1", "name": "Serie A", "wiki": "{y}_Serie_A", "club_wiki": "{y} {club} season", "split": True,
        "zones": {**{n: "ucl" for n in range(1, 5)}, 5: "uel", 6: "uecl", **{n: "reb" for n in range(18, 21)}},
    },
    "lib": {
        "path": "soccer/conmebol.libertadores", "name": "Libertadores", "wiki": "{y}_Copa_Libertadores", "club_wiki": "{y} {club} season",
        "zones": {1: "oit", 2: "oit", 3: "sula"}, "cup": {"first": 2005, "shift": 2015, "bracket": "{y}_Copa_Libertadores_final_stages", "bracket_at": r"\{\{16TeamBracket"},
    },
    "ucl": {
        "path": "soccer/uefa.champions", "name": "Champions League", "wiki": "{y}_UEFA_Champions_League", "club_wiki": "{y} {club} season", "split": True,
        "zones": {**{n: "oit" for n in range(1, 9)}, **{n: "kp" for n in range(9, 25)}},
        "cup": {"first": 2003, "shift": 0, "bracket": "{y}_UEFA_Champions_League_knockout_phase", "bracket_at": r"<!--\s*Round of 16\s*-->"},
    },
    "sul": {
        "path": "soccer/conmebol.sudamericana", "words": "Sul-Americana|Sudamericana", "name": "Sul-Americana", "wiki": "{y}_Copa_Sudamericana",
        "zones": {1: "oit", 2: "kp"}, "cup": {"first": 2005, "shift": 0, "bracket": "{y}_Copa_Sudamericana_final_stages", "bracket_at": r"<!--\s*Round of 16\s*-->"},
    },
    "cdb": {
        "path": "soccer/bra.copa_do_brazil", "words": "Copa do Brasil", "name": "Copa do Brasil", "wiki": "{y}_Copa_do_Brasil",
        "zones": {}, "cup": {"first": 2013, "shift": 0, "late": {2020: ["202102", "202103"]}},
    },
    # estaduais: fase de grupos ou tabela única, mata-mata e, em alguns, a taça de quem caiu cedo e o rebaixamento
    "pau": {
        "path": "soccer/bra.camp.paulista", "words": "Paulista|Paulistão", "name": "Paulista", "of": "do", "wiki": "{y}_Campeonato_Paulista",
        "zones": {**{n: "qua" for n in range(1, 9)}, 15: "reb", 16: "reb"}, "cup": {"first": 2008, "shift": 0},
    },
    "car": {
        "path": "soccer/bra.camp.carioca", "words": "Carioca|Taça Guanabara|Taça Rio", "name": "Carioca", "of": "do", "wiki": "{y}_Campeonato_Carioca",
        "zones": {**{n: "qua" for n in range(1, 5)}, 5: "req", 6: "req"}, "cup": {"first": 2021, "shift": 0, "slugs": ((r"taca-guanabara", "g", "Grupos"),)},
    },
    "gau": {
        "path": "soccer/bra.camp.gaucho", "words": "Gaúcho|Gauchão", "name": "Gaúcho", "of": "do", "wiki": "{y}_Campeonato_Gaúcho",
        "zones": {**{n: "qua" for n in range(1, 5)}, 5: "req", 6: "req"},
        # em 2020 houve dois turnos, cada um com a sua final
        "cup": {"first": 2015, "shift": 0, "slugs": ((r"grand-finals", "fin", "Final"), (r"(first|second)-round---.*", "x", "Outros jogos"), (r"first-round", "g", "Grupos"))},
    },
    "min": {
        "path": "soccer/bra.camp.mineiro", "words": "Campeonato Mineiro", "name": "Mineiro", "of": "do", "wiki": "{y}_Campeonato_Mineiro",
        "zones": {**{n: "qua" for n in range(1, 5)}, 6: "reb"}, "cup": {"first": 2017, "shift": 0},
    },
}
# nomes que a Wikipedia escreve diferente da ESPN
WIKI_TEAM = {"atleticomineiro": "atleticomg", "lduquito": "ligadequito", "junior": "atleticojunior", "universidadcentral": "ucvfc", "nacionalpotosi": "nacionalpotosi", "universidadcatolicaecuador": "universidadcatolicaquito",
             "bodglimt": "bodoglimt", "porto": "fcporto", "roma": "asroma", "lask": "lasklinz", "viking": "vikingfk", "recoleta": "deportivorecoleta",
             "athleticbilbao": "athleticclub", "deportivoacoruna": "deportivo", "deportivolacoruna": "deportivo", "rcceltadevigo": "celtavigo", "celtadevigo": "celtavigo", "botafogofr": "botafogo"}
# cidades que têm nome em português
CITIES = {"London": "Londres", "Seville": "Sevilha", "Madrid": "Madri", "A Coruña": "Corunha", "Rome": "Roma", "Milan": "Milão", "Turin": "Turim", "Naples": "Nápoles", "Florence": "Florença", "Venice": "Veneza", "Genoa": "Gênova", "Bologna": "Bolonha"}
# fases de copa pelo nome da ESPN (event.season.slug): chave, nome no site
PHASES = (
    (r"first-stage|first-round", "f1", "1ª fase"), (r"second-stage|second-round", "f2", "2ª fase"), (r"third-stage|third-round", "f3", "3ª fase"),
    (r"fourth-round", "f4", "4ª fase"), (r"fifth-round", "f5", "5ª fase"),
    (r"knockout-round-play-?offs", "kp", "Playoffs"), (r"round-of-16", "r16", "Oitavas"), (r"quarter-?finals?|cuartos-de-final", "qf", "Quartas"), (r"semi-?finals?", "sf", "Semifinais"), (r"finals?", "fin", "Final"),
    (r"play-?offs?(-\w)?", "po", "Fase preliminar"), (r"group-stage.*|league-phase|1st-phase|regular-season|temporada-regular", "g", "Grupos"),
    (r"relegation.*", "reb", "Rebaixamento"), (r"promotion-playoffs", "ac", "Playoffs de acesso"),
)
# taças dos estaduais para quem caiu cedo: o começo do nome da fase
SIDE_CUPS = {"taca-rio": "Taça Rio", "farroupilha": "Taça Farroupilha", "trofeu-inconfidencia": "Troféu Inconfidência"}
KNOCKOUT = ("kp", "r16", "qf", "sf", "fin")
SHOW_NEXT = dt.timedelta(days=14)  # a temporada nova só entra no lugar da que acabou quando falta isto para o primeiro jogo

POS = {"G": "GOL", "D": "DEF", "M": "MEI", "F": "ATA"}
PLAYER_KEYS = {
    "gp": "appearances", "sub": "subIns", "g": "totalGoals", "a": "goalAssists", "sh": "totalShots", "sot": "shotsOnTarget", "off": "offsides", "fc": "foulsCommitted",
    "fs": "foulsSuffered", "yc": "yellowCards", "rc": "redCards", "og": "ownGoals", "sv": "saves", "sf": "shotsFaced", "gc": "goalsConceded",
}
# "pg" = a ESPN manda o total e o site mostra por jogo
OFF_KEYS = {"gpg": "avgGoals", "xg": "avgExpectedGoals", "poss": "possessionPct"}
OFF_PER_GAME = {"sh": "totalShots", "sot": "shotsOnTarget", "bc": "bigChanceCreated", "cor": "wonCorners"}
DEF_KEYS = {"gpg": "avgGoalsConceded", "xg": "avgExpectedGoalsConceded", "cs": "cleanSheet", "yc": "yellowCards", "rc": "redCards"}
DEF_PER_GAME = {"sv": "saves", "tkl": "totalTackles", "int": "interceptions", "fc": "foulsCommitted"}


def site(lg: str) -> str:
    return f"https://site.api.espn.com/apis/site/v2/sports/{LEAGUES[lg]['path']}"


def core(lg: str) -> str:
    sport, league = LEAGUES[lg]["path"].split("/")
    return f"https://sports.core.api.espn.com/v2/sports/{sport}/leagues/{league}"


def span(lg: str, year: int) -> str:
    """A temporada como a Wikipedia escreve: "2026" ou, se ela cruza o ano, "2026–27"."""
    return f"{year}–{(year + 1) % 100:02}" if LEAGUES[lg].get("split") else str(year)


def is_cup(lg: str) -> bool:
    return bool(LEAGUES.get(lg, {}).get("cup"))


def phase(slug: str, lg: str = "") -> tuple:
    """(chave, nome) da fase de um jogo. A ESPN às vezes põe a competição antes: "playoffs---semifinals", "torneo-paulista-2014---cuartos-de-final"."""
    slug = slug or ""
    own = (LEAGUES.get(lg, {}).get("cup") or {}).get("slugs", ())
    before, last = re.fullmatch(r"(?:(.*?)-{2,})?(.*)", slug).groups()
    k, n = next(((k, n) for pattern, k, n in own if re.fullmatch(pattern, slug)), None) or next(((k, n) for pattern, k, n in PHASES if re.fullmatch(pattern, last)), ("x", "Outros jogos"))
    side = next((name for start, name in SIDE_CUPS.items() if (before or "").startswith(start)), None)
    return (f"c{k}", f"{side} · {n}") if side else (k, n)


LETTERS = str.maketrans("ıøØłŁđĐ", "ioOlLdD")  # as que não perdem o acento sozinhas


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", (s or "").translate(LETTERS)).encode("ascii", "ignore").decode().lower())


def _short(v):
    v = round(float(v), 2)
    return int(v) if v.is_integer() else v


# ---------------------------------------------------------------- temporada

def season(lg: str, get_json, now: dt.datetime) -> tuple[int, dt.date, dt.date]:
    """(ano, começo, fim) da temporada que o site mostra. A ESPN vira o ano semanas antes do primeiro jogo, com a tabela zerada."""
    league = get_json(f"{site(lg)}/scoreboard")["leagues"][0]
    s = league["season"]
    a, b = (dt.date.fromisoformat(s[k][:10]) for k in ("startDate", "endDate"))
    # copa: o calendário é a lista de fases ("detail": "Feb 3-12"), e a primeira começa no primeiro jogo, não na data dela
    phases = [e for c in league.get("calendar", []) if isinstance(c, dict) for e in c.get("entries", [])]
    days = [d for d in league.get("calendar", []) if isinstance(d, str)] or [x for x in (_first_day(e) for e in phases[:1]) if x]
    if days and now.date() < dt.date.fromisoformat(min(days)[:10]) - SHOW_NEXT:
        return s["year"] - 1, a.replace(year=a.year - 1), b.replace(year=b.year - 1)
    return s["year"], a, b


def _first_day(entry: dict) -> str | None:
    m = re.match(r"([A-Z][a-z]{2})[a-z]* (\d+)", entry.get("detail") or "")
    try:
        return f"{dt.datetime.strptime(f'{m[1]} {m[2]} {entry['startDate'][:4]}', '%b %d %Y').date()}" if m else entry.get("startDate")
    except ValueError:
        return entry.get("startDate")


# ---------------------------------------------------------------- classificação

def group_name(name: str) -> str:
    """"COPA LIBERTADORES - GROUP A" -> "Grupo A"."""
    m = re.search(r"group (\w+)$", name, re.I)
    return f"Grupo {m[1].upper()}" if m else name


# clubes pequenos da Copa do Brasil: a ESPN escreve em maiúsculas, com erro ou com o nome cortado
CLUB_NAMES = {"Potiguar de Mossoro": "Potiguar de Mossoró", "Uniáo TO": "União-TO", "Castanhal U20": "Castanhal", "Bare": "Baré", "Oratorio": "Oratório", "Portuguesa-R": "Portuguesa-RJ", "CPEC": "Capitão Poço",
              "AGRO ESPORTE CLUB": "Agro", "AGRO": "Agro", "DECISÃO GOIANA FUTEBOL CLUBE": "Decisão Goiana", "Joseense": "São Joseense", "São JoséAP": "São José-AP", "SÃO JOSÉ AP": "São José-AP", "União São": "União São João",
              "Esporte Clube Santo André": "Santo André", "Gremio Barueri": "Grêmio Barueri"}


def club_name(name: str) -> str:
    name = CLUB_NAMES.get(name.strip(), name.strip())
    return " ".join(w.lower() if w in ("DE", "DO", "DA", "DOS") else w.capitalize() for w in name.split()) if name.isupper() and any(len(w) > 4 for w in name.split()) else name


def club_abbr(abbr: str | None, name: str) -> str:
    """Sigla em maiúsculas; a ESPN às vezes repete o nome no lugar dela."""
    abbr = {"U. de Chile": "UCH"}.get(abbr, (abbr or "").strip())
    return abbr if abbr.isupper() and len(abbr) < 6 else re.sub(r"[^A-Z]", "", unicodedata.normalize("NFD", club_name(name).upper()))[:3]


NO_LOGO = "icons/club.svg"  # escudo cinza de quem a ESPN não tem


def short_name(name: str) -> str:
    return re.sub(r"^Universidad ", "U. ", club_name(name))  # a ESPN manda "Boca " com espaço


def standings(lg: str, get_json, year: int) -> list:
    st = get_json(f"https://site.api.espn.com/apis/v2/sports/{LEAGUES[lg]['path']}/standings?season={year}")

    def team(e):
        t, s = e["team"], {x.get("type"): x.get("summary") or x.get("displayValue") for x in e["stats"]}
        return {"id": str(t["id"]), "name": club_name(t["displayName"]), "short": short_name(t.get("shortDisplayName") or t["displayName"]), "abbr": club_abbr(t.get("abbreviation"), t["displayName"]),
                "logo": (t.get("logos") or [{}])[0].get("href") or NO_LOGO, "seed": s.get("rank"), "record": "-".join(s.get(k) or "0" for k in ("wins", "ties", "losses")),
                "pts": s.get("points"), "gp": s.get("gamesplayed"), "w": s.get("wins"), "d": s.get("ties"), "l": s.get("losses"),
                "pf": s.get("pointsfor"), "pa": s.get("pointsagainst"), "diff": s.get("pointdifferential")}

    children = st.get("children") or []  # copa antes do sorteio ainda não tem grupos
    groups = [{"name": group_name(c["name"]) if len(children) > 1 else LEAGUES[lg]["name"], "abbr": "", "teams": [team(e) for e in c["standings"]["entries"]]} for c in children]
    for g in groups:
        g["teams"].sort(key=lambda t: int(t["seed"] or 99))
    return groups


def others(lg: str, get_json, plan: dict, known: set) -> list:
    """Times da copa que não estão em grupo nenhum: os das fases preliminares."""
    ids = {t for w in plan.get("weeks", []) for g in w["games"] for t in g["t"]} - known
    info = {}
    if ids:
        for x in get_json(f"{site(lg)}/teams?limit=200")["sports"][0]["leagues"][0].get("teams", []):
            info[str(x["team"]["id"])] = x["team"]
    out = []
    for tid in ids:
        if tid in plan["teams"]:
            abbr, name, logo = plan["teams"][tid]
            t = info.get(tid, {})
            out.append({"id": tid, "name": name, "short": short_name(t.get("shortDisplayName") or name), "abbr": abbr, "logo": logo, **({"color": t["color"]} if t.get("color") else {})})
    return sorted(out, key=lambda t: norm(t["name"]))


# ---------------------------------------------------------------- jogadores e times

def _splits(d: dict) -> dict:
    return {s["name"]: s.get("value") for c in ((d or {}).get("splits") or {}).get("categories", []) for s in c.get("stats", [])}


RECENT = dt.timedelta(hours=36)  # a ESPN ainda corrige o jogo no dia seguinte: até lá ele é lido de novo


# copa: números do time em cada jogo, como vêm no resumo dele
BOX_KEYS = {"poss": "possessionPct", "sh": "totalShots", "sot": "shotsOnTarget", "cor": "wonCorners", "pa": "accuratePasses", "pt": "totalPasses",
            "sv": "saves", "tkl": "totalTackles", "int": "interceptions", "fc": "foulsCommitted", "yc": "yellowCards", "rc": "redCards"}


def match_totals(lg: str, get_json, year: int, games: list, saved: dict, now: dt.datetime) -> tuple[dict, dict, dict]:
    """Soma os números de cada jogador jogo a jogo: o total da ESPN só conta o clube em que ele mais jogou, e some com quem saiu.
    games = [(id, data)]. Devolve (o que guardar, {id do jogador: total com os jogos recentes}, {id do time: soma dos jogos, só nas copas})."""
    cup = is_cup(lg)
    if saved.get("season") != year:
        saved = {"season": year, "done": [], "p": {}, **({"t": {}, "v": {}} if cup else {})}
    done = set(saved["done"])
    todo = [(gid, day) for gid, day in games if gid not in done and day < now - dt.timedelta(minutes=100)]

    def read(g):
        try:
            d = get_json(f"{site(lg)}/summary?event={g[0]}")
        except RuntimeError:
            return g, None, None
        if not d["header"]["competitions"][0]["status"]["type"].get("completed"):
            return g, None, None
        return g, from_events(d), box(d, g[0]) if cup else None

    def from_events(d):
        """Escalações. Onde a ESPN não manda os números de cada jogador (Carioca, Gaúcho e Mineiro), eles saem da escalação e dos lances."""
        sides = d.get("rosters") or []
        if any(x.get("stats") for s in sides for x in s.get("roster") or []):
            return sides
        did = {}
        for e in d.get("keyEvents") or []:
            kind, who = (e.get("type") or {}).get("type") or "", [str((p.get("athlete") or {}).get("id")) for p in e.get("participants") or []]
            if e.get("shootout") or not who:
                continue
            names = ("ownGoals",) if kind == "own-goal" else ("totalGoals", "goalAssists") if e.get("scoringPlay") else ("yellowCards",) if kind == "yellow-card" else ("redCards",) if kind == "red-card" else ()
            for pid, name in zip(who, names):
                did.setdefault(pid, {}).setdefault(name, 0)
                did[pid][name] += 1
        for s in sides:
            for x in s.get("roster") or []:
                if x.get("starter") or x.get("subbedIn"):
                    v = {"appearances": 1, "subIns": int(not x.get("starter")), **did.get(str(x["athlete"]["id"]), {})}
                    x["stats"] = [{"name": n, "value": k} for n, k in v.items()]
        return sides

    def box(d, gid):
        """O que cada time fez no jogo. O total que a ESPN dá por temporada deixa de fora as fases preliminares e as oitavas."""
        sides = d["header"]["competitions"][0]["competitors"]
        out = {}
        for me, op in (sides, sides[::-1]):
            tid = str(me["id"])
            stats = next((t.get("statistics") or [] for t in d.get("boxscore", {}).get("teams", []) if str(t["team"]["id"]) == tid), [])
            v = {s["name"]: float(s["displayValue"]) for s in stats if re.fullmatch(r"-?[\d.]+", str(s.get("displayValue")))}
            row = {"n": 1, "gf": int(me.get("score") or 0), "ga": int(op.get("score") or 0)}
            if v.get("totalPasses"):  # jogo sem estatística (decidido fora de campo) só conta os gols
                row.update({"m": 1, **{k: v.get(x, 0) for k, x in BOX_KEYS.items()}})
                try:
                    xg = _splits(get_json(f"{core(lg)}/events/{gid}/competitions/{gid}/competitors/{tid}/statistics")).get("expectedGoals")
                except RuntimeError:
                    xg = None
                if xg is not None:
                    row.update({"xm": 1, "xg": xg})
            out[tid] = row
        for me, op in (list(out), list(out)[::-1]):
            if "xg" in out[op]:
                out[me]["xa"] = out[op]["xg"]
        venue = (d.get("gameInfo") or {}).get("venue") or {}
        if venue.get("fullName") and not d["header"]["competitions"][0].get("neutralSite") and len({c["id"] for c in sides}) == 2:
            home = next((str(c["id"]) for c in sides if c.get("homeAway") == "home"), "")
            out["venue"] = [home, venue["fullName"], (venue.get("address") or {}).get("city") or ""]
        return out

    def add_box(teams, venues, b):
        for tid, row in (b or {}).items():
            if tid == "venue":
                venues.setdefault(row[0], {}).setdefault("|".join(row[1:]), 0)
                venues[row[0]]["|".join(row[1:])] += 1
                continue
            t = teams.setdefault(tid, {})
            t["cs"] = t.get("cs", 0) + (row["ga"] == 0)
            for k, x in row.items():
                t[k] = _short(t.get(k, 0) + x)

    def add(people, rosters, day):
        for side in rosters or []:
            xs = side.get("roster") or []
            crowded = sum(1 for x in xs if x.get("starter")) > 11
            for x in xs:
                v = {s["name"]: s.get("value") for s in x.get("stats") or []}
                # titular repetido com outro id: vem sem lugar na formação
                if not v.get("appearances") or (crowded and x.get("starter") and not int(x.get("formationPlace") or 0)):
                    continue
                a = x["athlete"]
                p = people.setdefault(str(a["id"]), {"d": "", "c": {}})
                club = p["c"].setdefault(str(side["team"]["id"]), {"a": day, "b": day, "s": {}})
                club["a"], club["b"] = min(club["a"], day), max(club["b"], day)
                if day >= p["d"]:
                    pos = (x.get("position") or {}).get("abbreviation")
                    p.update({"d": day, "n": a["displayName"], "t": str(side["team"]["id"]), "j": x.get("jersey"), **({"p": pos} if pos and pos != "SUB" else {})})
                for k, n in PLAYER_KEYS.items():
                    if v.get(n):
                        club["s"][k] = _short(club["s"].get(k, 0) + v[n])

    fresh = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for (gid, day), rosters, b in pool.map(read, todo):
            if rosters is None:
                continue
            if day < now - RECENT and (rosters or cup):  # nas primeiras fases da Copa do Brasil a ESPN só tem o placar
                add(saved["p"], rosters, day.strftime("%Y-%m-%d"))
                if cup:
                    add_box(saved["t"], saved["v"], b)
                done.add(gid)
            elif rosters or b:
                fresh.append((rosters, day.strftime("%Y-%m-%d"), b))
    keep = {"season": year, "done": sorted(done), "p": saved["p"], **({"t": saved["t"], "v": saved["v"]} if cup else {})}
    total, teams = json.loads(json.dumps(saved["p"])), json.loads(json.dumps(saved.get("t", {})))
    for rosters, day, b in fresh:
        add(total, rosters, day)
        add_box(teams, {}, b)
    for p in total.values():
        clubs = sorted(p["c"].items(), key=lambda c: c[1]["a"])
        # jogando pelos dois clubes na mesma época: são dois xarás com o mesmo id na ESPN, e fica o que mais jogou
        if any(x["b"] > y["a"] for (_, x), (_, y) in zip(clubs, clubs[1:])):
            clubs = [max(clubs, key=lambda c: c[1]["s"].get("gp", 0))]
            p["t"] = clubs[0][0]
        p["c"], p["s"] = clubs, {}
        for _, c in clubs:
            for k, v in c["s"].items():
                p["s"][k] = _short(p["s"].get(k, 0) + v)
    return keep, total, teams


def cup_stats(totals: dict) -> dict:
    """O mesmo formato de team_stats, a partir da soma dos jogos."""
    out = {}
    for tid, t in totals.items():
        off, de = {"gpg": _short(t["gf"] / t["n"])}, {"gpg": _short(t["ga"] / t["n"]), "cs": t.get("cs", 0)}
        if t.get("xm"):
            off["xg"], de["xg"] = _short(t["xg"] / t["xm"]), _short(t.get("xa", 0) / t["xm"])
        if t.get("m"):
            off.update({k: _short(t[k] / t["m"]) for k in ("poss", "sh", "sot", "cor")})
            off["pass"] = _short(100 * t["pa"] / t["pt"])
            de.update({"yc": t["yc"], "rc": t["rc"], **{k: _short(t[k] / t["m"]) for k in ("sv", "tkl", "int", "fc")}})
        out[tid] = {"off": off, "def": de}
    return out


def line_position(abbr: str | None) -> str | None:
    """Posição no campo ("CD-L", "AM", "LW") -> as quatro do site."""
    a = (abbr or "").split("-")[0]
    if a in ("G", "GK"):
        return "GOL"
    if a in ("D", "CD", "LB", "RB", "CB", "LWB", "RWB", "SW"):
        return "DEF"
    if a in ("M", "DM", "CM", "AM", "LM", "RM"):
        return "MEI"
    return "ATA" if a in ("F", "CF", "LF", "RF", "LW", "RW", "ST", "S") else None


def players(lg: str, get_json, year: int, teams: list, totals: dict) -> list:
    """Elencos com os números da temporada. Quem saiu do clube no meio do ano some do elenco: os artilheiros e garçons que faltam vêm da lista da liga."""
    def one(tid):
        now = get_json(f"{site(lg)}/teams/{tid}/roster?season={year}").get("athletes", [])
        # antes do primeiro jogo a ESPN ainda não montou o elenco do ano: vale o do ano passado, sem os números
        return tid, now or [{**a, "statistics": None} for a in get_json(f"{site(lg)}/teams/{tid}/roster?season={year - 1}").get("athletes", [])]

    out = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        for tid, roster in pool.map(one, teams):
            for a in roster:
                v = _splits(a.get("statistics"))
                p = {"id": str(a["id"]), "n": a.get("displayName"), "t": tid, "p": POS.get((a.get("position") or {}).get("abbreviation")), "j": a.get("jersey"), "age": a.get("age"),
                     "nat": a.get("citizenship")}
                p.update(totals[p["id"]]["s"] if p["id"] in totals else {k: _short(v[n]) for k, n in PLAYER_KEYS.items() if v.get(n)})
                p = {k: x for k, x in p.items() if x is not None}
                # quem trocou de clube aparece em dois elencos: vale o do último jogo
                if p["id"] not in out or (totals[p["id"]]["t"] == tid if p["id"] in totals else p.get("gp", 0) > out[p["id"]].get("gp", 0)):
                    out[p["id"]] = p
    for pid, x in totals.items():  # jogou e já saiu
        if pid not in out:
            out[pid] = {k: v for k, v in {"id": pid, "n": x["n"], "t": x["t"], "p": line_position(x.get("p")), "j": x.get("j"), **x["s"]}.items() if v is not None}
    for pid, x in totals.items():  # mais de um clube na temporada: [clube, primeiro jogo, último, jogos, gols, assistências]
        if len(x["c"]) > 1:
            out[pid]["c"] = [[tid, c["a"], c["b"], *(c["s"].get(k, 0) for k in ("gp", "g", "a"))] for tid, c in x["c"]]
    for p in out.values():
        if p.get("g") or p.get("a"):
            p["ga"] = p.get("g", 0) + p.get("a", 0)
        if p.get("p") == "GOL" and p.get("sv"):
            p["svp"] = _short(100 * p["sv"] / (p["sv"] + p.get("gc", 0)))
    return list(out.values())


def team_stats(lg: str, get_json, year: int, teams: list) -> dict:
    """"off" é o que o time faz com a bola; "def", o que ele sofre e o que faz sem ela."""
    def one(tid):
        try:
            v = _splits(get_json(f"{core(lg)}/seasons/{year}/types/1/teams/{tid}/statistics"))
        except RuntimeError:
            return tid, None
        n = v.get("appearances")
        if not n:
            return tid, None
        row = {}
        for side, keys, per in (("off", OFF_KEYS, OFF_PER_GAME), ("def", DEF_KEYS, DEF_PER_GAME)):
            row[side] = {k: _short(v[x]) for k, x in keys.items() if v.get(x) is not None}
            row[side].update({k: _short(v[x] / n) for k, x in per.items() if v.get(x) is not None})
        if not v.get("avgExpectedGoals"):  # a Série B não tem: vem tudo zerado
            for side in row.values():
                side.pop("xg", None)
        if v.get("totalPasses"):
            row["off"]["pass"] = _short(100 * v["accuratePasses"] / v["totalPasses"])
        return tid, row

    with ThreadPoolExecutor(max_workers=6) as pool:
        return {tid: row for tid, row in pool.map(one, teams) if row}


# ---------------------------------------------------------------- jogos por rodada

def _weeks(parts: list) -> list:
    return [{"k": f"r-{i}", "n": f"Rodada {i}", "games": sorted(part, key=lambda g: g["d"])} for i, part in enumerate(parts, 1)]


def rounds_by_date(games: list, weeks: list) -> list | None:
    """Rodadas quando os ids não ajudam (Premier League): valem as já guardadas (weeks), porque o adiado muda de data e não de rodada. Na primeira vez,
    com o calendário ainda sem adiados, cada jogo fica na primeira rodada em que os dois times estão livres. None se sobrar rodada incompleta."""
    known = {tuple(g["t"]): int(w["k"][2:]) for w in weeks if w["k"].startswith("r-") for g in w["games"]}
    by_pair = {}
    for g in sorted(games, key=lambda g: int(g["i"])):  # jogo remarcado com outro id: vale o novo
        by_pair[tuple(g["t"])] = g
    n = len({t for g in games for t in g["t"]})
    if not n or n % 2:
        return None
    keep = all(pair in known for pair in by_pair)
    parts, busy = {}, {}
    for pair, g in sorted(by_pair.items(), key=lambda x: (x[1]["d"], int(x[1]["i"]))):
        r = known[pair] if keep else next(r for r in range(1, len(games) + 2) if not any(r in busy.get(t, ()) for t in pair))
        for t in pair:
            busy.setdefault(t, set()).add(r)
        parts.setdefault(r, []).append(g)
    if not keep and any(len(p) != n // 2 for p in parts.values()):
        return None
    return _weeks([parts[r] for r in sorted(parts)])


def rounds(games: list) -> list | None:
    """Separa os jogos por rodada. A ESPN não manda o número: os ids foram criados rodada a rodada, então cada leva de n/2 ids seguidos é uma rodada
    com todos os times. O jogo adiado que ganha outro id fica na rodada do original ("o" guarda o id antigo). None se as levas não fecharem."""
    by_pair = {}
    for g in sorted(games, key=lambda g: int(g.get("o") or g["i"])):
        old = by_pair.get(tuple(g["t"]))
        if old:
            g = {**(g if int(g["i"]) > int(old["i"]) else old), "o": old.get("o") or old["i"]}
        by_pair[tuple(g["t"])] = g
    games = sorted(by_pair.values(), key=lambda g: int(g.get("o") or g["i"]))
    n = len({t for g in games for t in g["t"]})
    if not n or n % 2 or len(games) % (n // 2):
        return None
    parts = [games[i:i + n // 2] for i in range(0, len(games), n // 2)]
    if any(len({t for g in part for t in g["t"]}) != n for part in parts):
        return None
    # a ordem é a da data em que a maior parte da rodada se joga: um adiado não muda o número dela
    parts.sort(key=lambda part: statistics.median(dt.datetime.fromisoformat(g["d"].replace("Z", "+00:00")).timestamp() for g in part))
    return _weeks(parts)


def cup_weeks(games: list, lg: str = "") -> list:
    """Jogos de copa separados por fase, na ordem em que acontecem; os grupos, por rodada. games = [(slug da fase, jogo)]."""
    by_phase = {}
    for slug, g in games:
        k, n = phase(slug, lg)
        by_phase.setdefault(k, {"k": k, "n": n, "games": []})["games"].append(g)
    out = []
    for k, w in by_phase.items():
        parts = rounds(w["games"]) if k == "g" else None
        if k == "g" and not parts:  # os ids não fecharam: vale a ordem dos jogos de cada time
            seen, by_n = {}, {}
            for g in sorted(w["games"], key=lambda g: g["d"]):
                n = max(seen.get(t, 0) for t in g["t"]) + 1
                seen.update({t: n for t in g["t"]})
                by_n.setdefault(n, []).append(g)
            parts = [{"k": f"r-{n}", "n": f"Rodada {n}", "games": xs} for n, xs in sorted(by_n.items())]
        out += parts or [w]
    for w in out:
        w["games"].sort(key=lambda g: g["d"])
        first = {}  # jogo de volta: guarda o placar da ida ("f"), na mesma ordem de times
        for g in w["games"]:
            pair = tuple(sorted(g["t"]))
            if g.get("e") == 2 and pair in first and first[pair].get("c"):
                g["f"] = first[pair]["s"] if first[pair]["t"] == g["t"] else first[pair]["s"][::-1]
            elif int(g["t"][0]) > 0:
                first[pair] = g
    return sorted(out, key=lambda w: w["games"][0]["d"])


# Jogos antigos que a ESPN guarda errado, conferidos na Wikipedia. Valores na ordem visitante, mandante:
# s = placar, pk = pênaltis, w = id de quem passou sem jogo, a = o que houve; None apaga.
FIXES = {
    "183791": {"pk": [5, 4]},  # 2005, Athletico-PR x Cerro Porteño
    "197089": {"pk": [3, 5]},  # 2006, Libertad x Tigres
    "197654": {"pk": [3, 4]},  # 2006, São Paulo x Estudiantes
    "218874": {"s": ["0", "2"], "pk": [2, 4]},  # 2007, Grêmio x Defensor: os pênaltis vinham somados ao placar
    "267369": {"s": None, "c": None, "e": None, "st": "pre", "w": "2684", "a": "San Luis desistiu"},  # 2009
    "267368": {"e": None, "w": "2026", "a": "Guadalajara desistiu"},
    "192051": {"pk": [3, 4], "w": "5"},  # Sul-Americana de 2005, Boca x Pumas
    "468619": {"e": None, "w": "9318", "a": "Título dado à Chapecoense depois do acidente aéreo"},  # Sul-Americana de 2016
    "419840": {"s": ["0", "0"], "c": 1, "st": "post", "a": "Volta suspensa no intervalo"},  # 2015, Boca x River
    # quartas de 2016
    "448512": {"s": ["0", "1"]}, "448510": {"s": ["0", "1"]}, "448509": {"s": ["1", "2"]},
    "448507": {"s": ["1", "1"]}, "448506": {"s": ["1", "3"]}, "448505": {"s": ["1", "2"]},
    "511434": {"s": ["0", "3"], "a": "Santos punido com 3 a 0 na ida"},  # 2018
    "206538": {"pk": [3, 1]},  # Sul-Americana de 2006, Boca x Nacional
    "266355": {"s": ["2", "1"], "c": 1, "st": "post"},  # Paulista de 2009, Palmeiras x Santos: parado aos 58 minutos na ESPN
    "316188": {"s": ["1", "2"]},  # Paulista de 2011, Corinthians x Oeste
    "287442": {"w": "2674", "a": "Melhor campanha"},  # Paulista de 2010, Santos x Santo André
    "602627": {"w": "7632", "a": "Melhor campanha"},  # Mineiro de 2021, Atlético-MG x América-MG
    "180737": {"s": ["3", "0"], "a": "Volta suspensa, 3 a 0 para o Milan"},  # Champions de 2004-05, Milan x Inter
    "180739": {"s": ["1", "1"]},  # Champions de 2004-05, PSV x Lyon: os pênaltis vinham somados ao placar
}
DROP = {"267426", "267427", "267418", "267419",  # 2009: jogos dos mexicanos que não houve, repetidos na ESPN
        "468620"}  # 2016: ida da final da Sul-Americana, que não houve


def history(lg: str, get_json, brief, season_now: int, saved: dict) -> dict:
    """Mata-mata das temporadas que já acabaram: {"teams": {id: [sigla, nome, escudo]}, "seasons": {ano: {"weeks", "top"}}}. Só baixa o que falta."""
    cup = LEAGUES[lg]["cup"]
    out = {"teams": dict(saved.get("teams", {})), "seasons": dict(saved.get("seasons", {}))}
    for year in range(cup["first"], season_now):
        if str(year) in out["seasons"]:
            continue
        espn = year - 1 if year <= cup["shift"] else year
        try:
            events = [e for dates in (f"{year}", f"{year + 1}" if LEAGUES[lg].get("split") else f"{year + 1}01", *cup.get("late", {}).get(year, ())) for e in get_json(f"{site(lg)}/scoreboard?dates={dates}&limit=1000").get("events", [])]
        except RuntimeError as e:
            print(f"histórico {lg} {year}: {e}")
            continue
        games = []
        for e in events:
            if e["season"]["year"] == espn and phase(e["season"].get("slug"), lg)[0] in KNOCKOUT:
                g = brief(e, out["teams"])
                if g and g["i"] not in DROP:
                    g = {k: v for k, v in {**g, **FIXES.get(g["i"], {})}.items() if v is not None}
                    if not g.get("c") and "w" not in g:  # o jogo adiado que foi remarcado com outro id não conta
                        continue
                    games.append((e["season"]["slug"], {k: v for k, v in g.items() if k not in ("l", "x", "n", "b")}))
        weeks = cup_weeks(games, lg)
        if not any(w["k"] == "fin" for w in weeks):
            continue
        raw = wiki(lg, year)
        top = top_scorer(raw)
        out["seasons"][str(year)] = {"weeks": weeks, **({"top": top} if top else {})}
        time.sleep(1)
    return out


def bracket(lg: str, year: int, teams: list) -> list:
    """Confrontos das oitavas na ordem da chave, [[id, id], ...], pelo artigo do mata-mata. A ESPN não manda a chave."""
    if not LEAGUES[lg]["cup"].get("bracket"):
        return []
    raw = wiki_page(LEAGUES[lg]["cup"]["bracket"].format(y=span(lg, year))) or ""
    at = re.search(LEAGUES[lg]["cup"]["bracket_at"], raw)
    if not at:
        return []
    ids = {norm(n): t["id"] for t in teams for n in (t["name"], t["short"])}
    rows = re.findall(r"^\|[^\n]*\|\s*\d*\s*\|[^\n]*\[\[[^\n]*$", raw[at.end():], re.M)[:8]
    out = []
    for row in rows:
        names = [norm(x) for x in re.findall(r"\[\[(?:[^|\]]*\|)?([^\]]+)\]\]", row)]
        found = [ids[WIKI_TEAM.get(n, n)] for n in names if WIKI_TEAM.get(n, n) in ids]
        if len(found) != 2:
            return []
        out.append(found)
    return out if len(out) == 8 else []


# ---------------------------------------------------------------- Wikipedia: zonas, técnicos e estádios

def top_scorer(raw: str) -> list | None:
    """[nomes, gols] do artilheiro na ficha do artigo da temporada."""
    field = re.search(r"\|\s*top_(?:goal_?)?scorers?\s*=(.*?)(?=\n\s*\||\n\s*\}\}|\Z)", raw, re.S)
    if not field:
        return None
    text = re.sub(r"<ref.*?(?:/>|</ref>)|<!--.*?-->|</?small>", "", field[1], flags=re.S)
    text = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", text)
    m = re.search(r"(.*?)\(?\b(\d+)(?:(?:&nbsp;|\s)+goals|\))", text, re.S)
    if not m:
        return None
    text = re.sub(r"\{\{ill\|([^|{}]*)[^{}]*\}\}", r"\1", re.sub(r"\s+and\s+", ", ", m[1]))
    text = re.sub(r"\{\{(?:flagicon|fbicon)[^{}]*\}\}|\{\{\w*\s*\w*\||[{}]|'{2,}", "", text)
    text = re.sub(r"\([^()]*\)", "", text)  # clube de cada um
    names = [x for x in (n.strip(" *(") for n in re.split(r"(?i)<br\s*/?>|\n|,|\|", text)) if x and not re.fullmatch(r"\w+ players", x)]
    return [", ".join(names), int(m[2])] if names else None


def wiki_page(title: str) -> str | None:
    """Texto do artigo, "" se ele não existe e None se a Wikipedia não respondeu."""
    req = urllib.request.Request(f"https://en.wikipedia.org/w/index.php?title={urllib.parse.quote(title)}&action=raw", headers={"User-Agent": "Mozilla/5.0 (compatible; sports-site)"})
    for wait in (2, 8, 0):  # a Wikipedia às vezes recusa por alguns segundos
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return ""
        except OSError:
            pass
        time.sleep(wait)
    return None


def wiki(lg: str, year: int) -> str:
    """Artigo da temporada da liga."""
    return wiki_page(LEAGUES[lg]["wiki"].format(y=span(lg, year))) or ""


ZONE_WORDS = ((r"relegat", "reb"), (r"promotion.*play-?offs?", "pac"), (r"promotion", "ace"), (r"UEFA Champions League", "ucl"), (r"UEFA Europa League", "uel"), (r"UEFA Conference League", "uecl"), (r"Libertadores.*group", "lib"), (r"Libertadores", "lib2"), (r"Sudamericana", "sula"))


def zones(raw: str) -> dict:
    """{posição: zona} da tabela do artigo. Inclui a vaga que veio de copa, no lugar em que o time terminou."""
    kind = {}
    for code, text in re.findall(r"\|\s*text_([\w-]+?)\s*=([^\n]*)", raw):
        kind[code] = next((z for pattern, z in ZONE_WORDS if re.search(pattern, text, re.I)), None)
    return {int(n): kind[code] for n, code in re.findall(r"\|\s*result(\d+)\s*=\s*([\w-]+)", raw) if kind.get(code)}


def _plain(cell: str) -> str:
    cell = re.sub(r"\{\{\s*(?:nobreak|nowrap)\s*\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}", r"\1", cell, flags=re.I)
    cell = re.sub(r"\{\{\s*nts\s*\|([\d,]+)\}\}", r"\1", cell, flags=re.I)
    cell = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->|\{\{[^{}]*\}\}|<[^>]+>", "", cell, flags=re.S)
    return re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]+)\]\]", r"\1", cell).replace("'''", "").strip()


def table(raw: str, head: str) -> list:
    """Linhas da primeira tabela depois do título "head", com as células mescladas (rowspan) repetidas. Só o texto."""
    at = re.search(rf"==+\s*{head}[^=\n]*==+", raw)
    body = raw[at.end():] if at else ""
    body = re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", body[body.find("{|"):body.find("\n|}")], flags=re.S)
    rows, held = [], {}
    for chunk in body.split("\n|-")[1:]:
        cells = [c for c in re.split(r"\n\|(?!\})|\|\|", chunk)[1:]]
        if not cells or "\n!" in chunk:
            continue
        row, i = [], 0
        while cells or held.get(i, (0,))[0]:
            left, text = held.get(i, (0, ""))
            if left:
                held[i] = (left - 1, text)
            elif cells:
                cell = cells.pop(0)
                span = re.match(r'[^\[{]*rowspan\s*=\s*"?(\d+)', cell)
                attrs = re.match(r"[^\[{|]*=[^\[{|]*\|(?!\|)", cell)
                text = _plain(cell[attrs.end():] if attrs else cell)
                if span:
                    held[i] = (int(span.group(1)) - 1, text)
            row.append(text)
            i += 1
        rows.append(row)
    return rows


def column(raw: str, head: str, name: str) -> int:
    """Lugar da coluna (0, 1...) cujo título casa com "name" na tabela depois do título "head"; 1 se não achar."""
    at = re.search(rf"==+\s*{head}[^=\n]*==+", raw)
    top = re.search(r"\{\|.*?\n!(.*?)\n\|-", raw[at.end():] if at else "", re.S)
    cells = [_plain(c.rsplit("|", 1)[-1] if "=" in c else c) for c in re.split(r"\n!|!!", top[1])] if top else []
    return next((i for i, c in enumerate(cells) if re.search(name, c, re.I)), 1)


def by_team(rows: list, teams: list) -> dict:
    """{id: linha}, achando o time pelo nome."""
    ids = {norm(n): t["id"] for t in teams for n in (t["name"], t["short"])}
    out = {}
    for r in rows:
        name = norm(r[0]) if r else ""
        tid = ids.get(WIKI_TEAM.get(name, name))
        if tid:
            out[tid] = r
    return out


def articles(lg: str, year: int, teams: list) -> dict:
    """{id do time: nomes do clube na Wikipedia}, tirados dos links do artigo da liga."""
    ids, out = {norm(n): t["id"] for t in teams for n in (t["name"], t["short"])}, {}
    # estadual: o artigo do ano só aparece perto do começo
    for target, label in re.findall(r"\[\[([^|\]#]+)(?:\|([^\]]+))?\]\]", wiki(lg, year) or wiki(lg, year - 1)):
        n = norm(label or target)
        tid = ids.get(WIKI_TEAM.get(n, n))
        if tid and target not in out.setdefault(tid, []) and not re.search(r"^\d{4}|\d{4}[–-]|season|derby|rivalry", target):
            out[tid].append(target)
    return out


# país como a Wikipedia escreve nas bandeiras; siglas que variam ficam iguais
COUNTRY = {"argentina": "arg", "bolivia": "bol", "brazil": "bra", "chile": "chi", "colombia": "col", "ecuador": "ecu", "paraguay": "par", "peru": "per", "uruguay": "uru", "venezuela": "ven",
           "chl": "chi", "ury": "uru", "pry": "par", "deu": "ger", "nld": "ned", "prt": "por", "che": "sui", "hrv": "cro", "grc": "gre", "dnk": "den", "wal": "eng", "mon": "fra"}


def countries(lg: str, year: int, teams: list) -> dict:
    """{id do time: país}, pelas bandeiras e pelas vagas do artigo da copa ("Universidad Católica (Chile 2)"). Numa liga nacional é o país dela."""
    if not is_cup(lg):
        return {t["id"]: LEAGUES[lg].get("country", lg) for t in teams}
    raw, found = wiki(lg, year), {}
    for code, target, label in re.findall(r"\{\{\s*(?:flag ?icon|fbaicon|fbicon|flagdeco)\s*\|\s*(\w+)[^{}]*\}\}\s*'*\[\[([^|\]#]+)(?:\|([^\]]+))?\]\]", raw):
        found.setdefault((target, label or target), code.lower())
    for target, label, name in re.findall(r"\[\[([^|\]#\n]+)(?:\|([^\]\n]+))?\]\]\s*(?:\{\{\w+\|)*\(([A-Z][a-z]+) \d+\)", raw):
        if name.lower() in COUNTRY:
            found[target, label or target] = COUNTRY[name.lower()]
    out = {}
    for (target, label), code in found.items():
        tid = team_finder(teams, {})(re.sub(r"^C\.?D\.? ", "", target) if "(" in target else label) or team_finder(teams, {})(label)
        if tid:
            out.setdefault(tid, COUNTRY.get(code, code))
    return out


def team_finder(teams: list, homes: dict):
    """Função (nome, país) -> id do time. homes = {id: país}: com os dois países conhecidos, o xará de outro país não serve."""
    exact, loose = {}, {}
    for t in teams:
        for n in (t["name"], t["short"]):
            exact.setdefault(norm(n), []).append(t["id"])
            loose.setdefault(norm(re.sub(r"\s*\(.*?\)", "", n)), []).append(t["id"])  # "Universidad Católica (Quito)"

    def find(name: str, country: str = "") -> str | None:
        key, country = WIKI_TEAM.get(norm(name), norm(name)), COUNTRY.get(country, country)
        if not country:
            return exact.get(key, [None])[0]
        return next((i for i in exact.get(key, []) if homes.get(i, "" if len(set(loose.get(key, []))) > 1 else country) == country), None) or next((i for i in loose.get(key, []) if homes.get(i) == country), None)
    return find


def club(raw: str) -> dict:
    """{"coach", "capacity", "ground", "city"} da ficha do artigo do clube."""
    get = lambda k: _plain(re.sub(r"<br\s*/?>", ", ", (re.search(rf"^\s*\|\s*(?:{k})\s*=([^\n]*)", raw, re.M | re.I) or ["", ""])[1]))  # noqa: E731
    coach, cap = re.sub(r"\s*\(.*?\)|,.*", "", get("manager|coach|head coach|mgr")).strip(), re.sub(r"[.,\s]", "", (re.match(r"[\d.,\s]+", get("capacity")) or [""])[0])
    ground, city = (([x.strip() for x in get("ground|stadium").split(",", 1)] + [""])[:2])
    return {"coach": "" if re.search(r"vacant|interim|caretaker|TBD", coach, re.I) else coach, "capacity": int(cap) if cap else None,
            "ground": ground, "city": city.split(",")[0].strip()}


def coaches(raws: list, teams: list) -> dict:
    """Técnico de cada time. Os artigos vêm do mais novo para o mais velho: entre as temporadas, a troca aparece primeiro no da próxima."""
    out = {}
    for raw in raws:
        col = column(raw, "Personnel", "manager|coach")
        for tid, r in by_team(table(raw, "Personnel"), teams).items():
            name = re.sub(r"\s*\(.*?\)", "", r[col]).strip() if len(r) > col else ""
            if re.search(r"vacant", name, re.I):
                out.setdefault(tid, None)  # sem técnico: não vale o do artigo anterior
            elif name and not re.search(r"interim|TBD", name, re.I):
                out.setdefault(tid, {"head": {"name": name}, "staff": []})
    return out


def stadiums(raws: list, teams: list) -> dict:
    """Estádio, cidade, gramado e capacidade: colunas time, cidade, estado, estádio, gramado e capacidade; na Série B, sem o gramado, e na Inglaterra, sem ele e sem o estado."""
    out = {}
    for raw in raws:
        for tid, r in by_team(table(raw, "Stadiums"), teams).items():
            if len(r) >= 5:
                cap = re.sub(r"\D", "", r[-1 if len(r) == 5 else 5])
                out.setdefault(tid, {"name": r[3], "city": r[1], **({"grass": not re.search("artificial", r[4], re.I), "indoor": False} if len(r) > 5 else {}), "capacity": int(cap) if cap else None})
            elif len(r) == 4:
                cap = re.sub(r"\D", "", r[3])
                out.setdefault(tid, {"name": r[2], "city": CITIES.get(r[1], r[1]), "capacity": int(cap) if cap else None})
    return out


# ---------------------------------------------------------------- tudo junto

def build(lg: str, get_json, now: dt.datetime, saved: dict, plan: dict, matches: dict) -> tuple[dict, list, dict, dict]:
    """(data/<liga>.json, data/players-<liga>.json, técnicos, data/matches-<liga>.json). plan = data/schedule-<liga>.json; matches = a soma já guardada."""
    year = season(lg, get_json, now)[0]
    groups = standings(lg, get_json, year)
    games = [(g["i"], dt.datetime.fromisoformat(g["d"].replace("Z", "+00:00"))) for w in plan.get("weeks", []) for g in w["games"]] if plan.get("season") == year else []
    if is_cup(lg):
        return build_cup(lg, get_json, now, saved, plan if games else {}, matches, year, groups, games)
    teams = [t for g in groups for t in g["teams"]]
    ids = [t["id"] for t in teams]
    raws = [wiki(lg, year + 1), wiki(lg, year)]
    z = zones(raws[1]) or zones(LEAGUES[lg].get("table") and wiki_page(LEAGUES[lg]["table"].format(y=span(lg, year))) or "") or (saved.get("zones") if saved.get("season") == year else None) or LEAGUES[lg]["zones"]
    d = {"season": year, "conferences": groups, "zones": z, "teamStats": team_stats(lg, get_json, year, ids)}
    keep, totals, _ = match_totals(lg, get_json, year, games, matches, now)
    return d, players(lg, get_json, year, ids, totals), coaches([*raws, wiki(lg, year - 1)], teams), keep


def build_cup(lg, get_json, now, saved, plan, matches, year, groups, games) -> tuple[dict, list, dict, dict]:
    """O mesmo de build, para copa: "others" são os times fora dos grupos e "bracket" é a ordem da chave. Os técnicos vêm do update_stadiums.py."""
    teams = [t for g in groups for t in g["teams"]]
    extra = others(lg, get_json, plan, {t["id"] for t in teams})
    everyone = [*teams, *extra]
    d = {"season": year, "conferences": groups, "others": extra, "zones": LEAGUES[lg]["zones"]}
    if any(w["k"] == "r16" for w in plan.get("weeks", [])):
        same = saved.get("season") == year
        d["bracket"] = (saved.get("bracket") if same else None) or bracket(lg, year, teams)
    keep, totals, sums = match_totals(lg, get_json, year, games, matches, now)
    d["teamStats"] = cup_stats(sums)
    return d, players(lg, get_json, year, [t["id"] for t in everyone], totals), {}, keep
