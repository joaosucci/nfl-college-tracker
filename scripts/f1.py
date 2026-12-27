#!/usr/bin/env python3
"""Fórmula 1 (chave "f1"). O evento do site é a sessão (treino, classificação, sprint, corrida); a etapa junta as sessões do fim de semana.

Arquivos:
    data/f1.json              pilotos e equipes (como se fossem times), sessões perto de hoje e os pilotos da próxima temporada
    data/schedule-f1.json     calendário: uma "semana" por etapa, com o pódio; já inclui a temporada seguinte, quando a ESPN publica
    data/f1/<ano>.json        resultado de cada sessão e a classificação final daquele ano
    data/f1/champions.json    campeões desde 1950
    data/f1/circuits.json     pistas
    data/f1/history.json      temporadas de cada piloto e equipe desde 2010 e os vencedores em cada pista
    data/f1/tyres-<ano>.json  pneus e paradas (f1_tyres.py)
    data/f1/wiki.json         o que veio da Wikipedia (o site não lê)

ESPN: calendário, resultados e pontos. Wikipedia: números da carreira, títulos, base e motor.
Temporadas passadas (uma vez só): python scripts/f1.py 2010 2025
"""
from __future__ import annotations

import datetime as dt
import json
import re
import sys
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import f1_tyres

PATH, HOURS, NEWS_PT = "racing/f1", 2, False
SITE = f"https://site.api.espn.com/apis/site/v2/sports/{PATH}"
STAND = f"https://site.api.espn.com/apis/v2/sports/{PATH}/standings"
CORE = "https://sports.core.api.espn.com/v2/sports/racing/leagues/f1"
FIRST = 2010        # primeira temporada com resultados completos na ESPN
SHOW_NEXT = 14      # dias antes da primeira sessão em que o site troca de temporada
SETTLED = 72        # horas em que o resultado ainda pode mudar (punições)
WIKI_DAYS = 7       # de quanto em quanto tempo os artigos de pilotos e equipes são lidos de novo

KINDS = {"FP1": 60, "FP2": 60, "FP3": 60, "SS": 45, "SR": 60, "Qual": 75, "Race": 120}  # sessão na ESPN: minutos que costuma durar
KEY = {"FP1": "fp1", "FP2": "fp2", "FP3": "fp3", "SS": "sq", "SR": "sprint", "Qual": "quali", "Race": "race"}
RACES = ("sprint", "race")

GPS = {  # nome na ESPN, sem o patrocinador: nome no site com a preposição, país (bandeira)
    "Australian": ("da Austrália", "aus"), "Chinese": ("da China", "chn"), "Japanese": ("do Japão", "jpn"), "Bahrain": ("do Bahrein", "brn"),
    "Saudi Arabian": ("da Arábia Saudita", "ksa"), "Miami": ("de Miami", "usa"), "Canadian": ("do Canadá", "can"), "Canada": ("do Canadá", "can"), "Monaco": ("de Mônaco", "mon"),
    "Barcelona-Catalunya": ("de Barcelona", "esp"), "Spanish": ("da Espanha", "esp"), "Austrian": ("da Áustria", "aut"), "British": ("da Grã-Bretanha", "gbr"),
    "Belgian": ("da Bélgica", "bel"), "Hungarian": ("da Hungria", "hun"), "Dutch": ("da Holanda", "ned"), "Italian": ("da Itália", "ita"), "Azerbaijan": ("do Azerbaijão", "aze"),
    "Singapore": ("de Singapura", "sgp"), "United States": ("dos Estados Unidos", "usa"), "Mexico City": ("da Cidade do México", "mex"), "Mexican": ("do México", "mex"), "Mexico": ("da Cidade do México", "mex"),
    "São Paulo": ("de São Paulo", "bra"), "Brazilian": ("do Brasil", "bra"), "Brazil": ("de São Paulo", "bra"), "Las Vegas": ("de Las Vegas", "usa"), "Qatar": ("do Catar", "qat"),
    "Abu Dhabi": ("de Abu Dhabi", "uae"), "Portuguese": ("de Portugal", "por"), "Turkish": ("da Turquia", "tur"), "Malaysian": ("da Malásia", "mas"), "European": ("da Europa", None),
    "German": ("da Alemanha", "ger"), "Korean": ("da Coreia do Sul", "kor"), "Indian": ("da Índia", "ind"), "Russian": ("da Rússia", "rus"), "French": ("da França", "fra"),
    "Tuscan": ("da Toscana", "ita"), "Eifel": ("de Eifel", "ger"), "Emilia Romagna": ("da Emília-Romanha", "ita"), "Sakhir": ("de Sakhir", "brn"), "70th Anniversary": ("dos 70 anos", "gbr"),
    "San Marino": ("de San Marino", "ita"), "Argentine": ("da Argentina", "arg"), "Dallas": ("de Dallas", "usa"), "Las Vegas Strip": ("de Las Vegas", "usa"),
}
SPONSOR = re.compile(r"Qatar Airways|Singapore Air(lines)?|MSC Cruises|Made in Italy", re.I)  # patrocinador com nome de país
# nome e cidade como o brasileiro conhece; km, voltas e curvas vêm da ESPN
CIRCUITS = {
    "601": ("Albert Park", "Melbourne"), "602": ("Sepang", "Kuala Lumpur"), "603": ("Sakhir", "Bahrein"), "605": ("Madring", "Madri"), "606": ("Monte Carlo", "Mônaco"),
    "607": ("Circuito de Baku", "Baku"), "608": ("Gilles Villeneuve", "Montreal"), "609": ("Circuito das Américas", "Austin"), "610": ("Paul Ricard", "Le Castellet"),
    "611": ("Silverstone", "Inglaterra"), "612": ("Hockenheim", "Alemanha"), "613": ("Hungaroring", "Budapeste"), "614": ("Istanbul Park", "Istambul"),
    "615": ("Monza", "Itália"), "616": ("Spa-Francorchamps", "Bélgica"), "617": ("Interlagos", "São Paulo"), "618": ("Suzuka", "Japão"), "619": ("Circuito de Xangai", "Xangai"),
    "740": ("Marina Bay", "Singapura"), "744": ("Yas Marina", "Abu Dhabi"), "753": ("Yeongam", "Coreia do Sul"), "754": ("Buddh", "Nova Délhi"), "779": ("Red Bull Ring", "Spielberg"),
    "780": ("Parque Olímpico", "Sóchi"), "782": ("Hermanos Rodríguez", "Cidade do México"), "1102": ("Zandvoort", "Holanda"), "1125": ("Algarve", "Portimão"),
    "3971": ("Mugello", "Itália"), "3984": ("Sakhir, anel externo", "Bahrein"), "3985": ("Ímola", "Itália"), "3990": ("Nürburgring", "Alemanha"), "4069": ("Circuito de Jidá", "Jidá"),
    "4211": ("Lusail", "Catar"), "4243": ("Autódromo de Miami", "Miami"), "4250": ("Circuito de Las Vegas", "Las Vegas"), "5826": ("Barcelona-Catalunha", "Barcelona"), "valencia": ("Circuito de Valência", "Valência"),
}
SAME_TRACK = {"3954": "779", "3955": "611"}  # a segunda corrida de 2020 na mesma pista tem outro número na ESPN
FIX_TRACK = {"1125": {"laps": 66, "turns": 15}, "602": {"laps": 56, "turns": 15}, "614": {"laps": 58, "turns": 14}, "4069": {"laps": 50, "turns": 27}}  # sem número ou com ele trocado na ESPN

TEAMS = {  # nome na ESPN: sigla e cor (as da ESPN somem no fundo branco ou se repetem)
    "Mercedes": ("MER", "00A19B"), "Ferrari": ("FER", "E8002D"), "Red Bull": ("RBR", "3671C6"), "McLaren": ("MCL", "FF8000"), "Racing Bulls": ("RB", "6692FF"),
    "Alpine": ("ALP", "0093CC"), "Haas": ("HAA", "8C9094"), "Audi": ("AUD", "A3122A"), "Williams": ("WIL", "1868DB"), "Aston Martin": ("AMR", "229971"), "Cadillac": ("CAD", "5B6167"),
    "Sauber": ("SAU", "3FAE6B"), "Alfa Romeo": ("ALF", "900000"), "AlphaTauri": ("AT", "2B4562"), "Toro Rosso": ("STR", "469BFF"), "Renault": ("REN", "D9A900"),
    "Racing Point": ("RP", "E36FA5"), "Force India": ("FI", "E36FA5"), "Lotus": ("LOT", "A98B4F"), "Caterham": ("CAT", "005030"), "Marussia": ("MAR", "6E0000"),
    "Manor": ("MNR", "C93A3A"), "HRT": ("HRT", "8A7A55"), "Virgin": ("VIR", "C82E37"), "Brawn": ("BRA", "80A000"),
}
# a ESPN chama a equipe pelo nome de hoje: (nome lá, último ano) -> nome da época
OLD_NAMES = [("Alpine", 2011, "Renault"), ("Alpine", 2015, "Lotus"), ("Alpine", 2020, "Renault"), ("Racing Bulls", 2019, "Toro Rosso"), ("Racing Bulls", 2023, "AlphaTauri"),
             ("AlphaTauri", 2019, "Toro Rosso"), ("RB", 2025, "Racing Bulls"), ("Alfa Romeo Racing", 2018, "Sauber"), ("Alfa Romeo Racing", 2023, "Alfa Romeo"), ("Alfa Romeo", 2018, "Sauber"), ("Audi", 2018, "Sauber"), ("Audi", 2023, "Alfa Romeo"), ("Audi", 2025, "Sauber"),
             ("Kick Sauber", 2025, "Sauber"), ("BMW Sauber", 2010, "Sauber"), ("Aston Martin", 2018, "Force India"), ("Aston Martin", 2020, "Racing Point"), ("Racing Point", 2018, "Force India")]
# erros da ESPN, conferidos com a Wikipedia
FIX_POINTS = {(2021, "Max Verstappen"): 395.5, (2014, "Sebastian Vettel"): 167, (2019, "Lewis Hamilton"): 413, (2020, "George Russell"): 3, (2014, "Red Bull"): 405, (2015, "Red Bull"): 187}
FIX_RACE = {(2019, "GP de Abu Dhabi", "868"): 26, (2020, "GP de Sakhir", "5503"): 3}  # faltou o ponto da volta mais rápida
BASES = {"Mercedes": "Brackley, Inglaterra", "Ferrari": "Maranello, Itália", "Red Bull": "Milton Keynes, Inglaterra", "McLaren": "Woking, Inglaterra", "Racing Bulls": "Faenza, Itália", "Alpine": "Enstone, Inglaterra",
         "Haas": "Kannapolis, Estados Unidos", "Audi": "Hinwil, Suíça", "Williams": "Grove, Inglaterra", "Aston Martin": "Silverstone, Inglaterra", "Cadillac": "Fishers, Estados Unidos"}
MAKER = {"Red Bull Racing": "Red Bull", "Aston Martin Aramco": "Aston Martin", "Atlassian Williams": "Williams"}  # nome no quadro da Wikipedia


def utc(s: str) -> dt.datetime:
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))


def iso(d: dt.datetime) -> str:
    return d.strftime("%Y-%m-%dT%H:%MZ")


def plain(s: str) -> str:
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"\b(jr|andrea)\b|[^a-z ]", "", s).split())


def flag(cc: str | None) -> str | None:
    return f"https://a.espncdn.com/i/teamlogos/countries/500/{cc}.png" if cc else None


def whole(x):
    return int(x) if x == int(x) else x


def gp_of(ev: dict) -> tuple[str, str | None]:
    """("GP da Austrália", "aus") a partir do nome com patrocinador."""
    name, year = ev["name"], ev["date"][:4]
    if "in Malaysia" in name:  # em 2026 o GP do Bahrein foi disputado na Malásia
        return "GP do Bahrein (Malásia)", "mas"
    if year == "2020" and name.endswith("Prix 2"):
        return ("GP da Estíria", "aut") if "Austrian" in name else ("GP dos 70 anos", "gbr")
    text = SPONSOR.sub("", name) if re.search(r"\w", SPONSOR.sub("", name).split(" G")[0]) else name
    for k in sorted(GPS, key=len, reverse=True):
        if re.search(rf"(?<!\w){re.escape(k)}(?!\w)", text):
            return f"GP {GPS[k][0]}", GPS[k][1]
    return re.sub(r"\s*Grand Prix.*", "", name), None


def track_of(ev: dict) -> str | None:
    cid, year = (ev.get("circuit") or {}).get("id"), int(ev["date"][:4])
    if "European" in ev["name"]:
        return "607" if year == 2016 else "valencia"
    if cid == "605" and year < 2026:  # a ESPN mudou o GP da Espanha antigo para a pista nova
        return "5826"
    return SAME_TRACK.get(cid, cid)


def is_off(ev: dict) -> bool:
    return any(c["status"]["type"]["name"] == "STATUS_CANCELED" for c in ev["competitions"] if (c.get("type") or {}).get("abbreviation") == "Race")


def sessions(ev: dict) -> list:
    """Sessões da etapa: {id, k, date, end, state, off, completed, top}."""
    out = []
    for c in ev.get("competitions", []):
        ab = (c.get("type") or {}).get("abbreviation")
        if ab not in KINDS:
            continue
        kind = c["status"]["type"]
        off = kind["name"] == "STATUS_CANCELED"
        who = sorted((x for x in c.get("competitors", []) if x.get("order")), key=lambda x: x["order"])
        out.append({"id": c["id"], "k": KEY[ab], "date": c["date"], "end": iso(utc(c["date"]) + dt.timedelta(minutes=KINDS[ab])), "state": kind["state"],
                    "off": off, "completed": bool(kind.get("completed")) and not off, "top": [x["id"] for x in who[:3]]})
    return sorted(out, key=lambda s: s["date"])


def games(board: dict) -> list:
    """Sessões do placar da ESPN, uma por linha, com a etapa em "week"."""
    out = []
    for ev in board.get("events", []):
        if is_off(ev):
            continue
        name, cc = gp_of(ev)
        out += [{"id": s["id"], "week": ev["id"], "k": s["k"], "name": name, "cc": cc, "date": s["date"], "end": s["end"], "state": s["state"], "completed": s["completed"],
                 **({"top": s["top"]} if s["state"] != "pre" else {}), "teams": []} for s in sessions(ev) if not s["off"]]
    return out


# ------------------------------------------------------------------ resultados

def old_name(team: str | None, year: int) -> str | None:
    return next((new for name, last, new in OLD_NAMES if name == team and year <= last), team)


def stat_map(d: dict) -> dict:
    return {s["name"]: s.get("displayValue") for c in (d.get("splits") or {}).get("categories", []) for s in c.get("stats", [])}


def clean(v: str | None) -> str | None:
    """Tempo da ESPN; None quando é zero."""
    v = (v or "").strip()
    return v if v and not re.fullmatch(r"\+?[0:.]+", v) else None


def result(get_json, ev_id: str, comp_id: str, key: str, year: int, pool: ThreadPoolExecutor) -> list:
    """Linhas do resultado: a piloto, t equipe, n número, p posição, g largada, l voltas, x tempo (do vencedor ou a volta do treino), d diferença,
    v voltas atrás, pt pontos, s paradas, b volta mais rápida da prova (só quem fez), q [Q1, Q2, Q3], o quando não terminou (dnf, dns, dsq)."""
    base = f"{CORE}/events/{ev_id}/competitions/{comp_id}"
    who = get_json(f"{base}?limit=50").get("competitors", [])

    def safe(url):
        try:
            return get_json(url, 2)
        except RuntimeError:  # quem não largou às vezes fica sem os números
            return {}
    stats = pool.map(lambda c: stat_map(safe(f"{base}/competitors/{c['id']}/statistics")), who)
    status = pool.map(lambda c: safe(f"{base}/competitors/{c['id']}/status"), who)
    rows = []
    for c, s, st in zip(who, stats, status):
        name = (st.get("type") or {}).get("name", "")
        num = lambda k: int(float(s.get(k) or 0))  # noqa: B023, E731
        car = c.get("vehicle") or {}
        r = {"a": str(c["id"]), "t": old_name(car.get("manufacturer"), year), "n": car.get("number"), "p": c.get("order") or num("place") or 99, "l": num("lapsCompleted") or None}
        if key in RACES:
            out = "dsq" if "DISQUAL" in name else "dns" if re.search(r"NOT_START|DNS|WITHDR", name) else "dnf" if name and "CLASSIFIED" not in name else None
            r.update(g=c.get("startOrder"), pt=float(s.get("championshipPts") or 0), s=num("pitsTaken") or None, b=clean(s.get("fastestLap")), o=out)
            if not out:
                r.update({"x": clean(s.get("totalTime"))} if r["p"] == 1 else {"v": num("behindLaps")} if num("behindLaps") else {"d": clean(s.get("behindTime"))})
        else:
            q = [clean(s.get(f"qual{i}TimeMS")) for i in (1, 2, 3)]
            r.update(x=clean(s.get("totalTime")), q=q if any(q) else None, o="dsq" if "DISQUAL" in name else None)
        rows.append({k: v for k, v in r.items() if v is not None})
    return sorted(rows, key=lambda r: (r.get("o") == "dns", r["p"], -r.get("l", 0)))


TABLE = (25, 18, 15, 12, 10, 8, 6, 4, 2, 1)


def split_sprint(e: dict) -> None:
    """Com sprint, a ESPN soma os pontos dela na corrida: separa. Em 2021 e 2022 ela não tem a sessão da sprint: esses pontos ficam em "sp". Tira os zeros."""
    by = {s["k"]: s.get("rows") or [] for s in e["sessions"]}
    race, sprint = by.get("race", []), {r["a"]: r.get("pt", 0) for r in by.get("sprint", [])}
    if sum(r.get("pt", 0) for r in race) > 102:  # uma corrida dá 101 (102 com a volta mais rápida)
        best = next((r["a"] for r in race if r.get("b")), None)
        for r in race:
            own = r.get("pt", 0) - sprint.get(r["a"], 0) if sprint else min(r.get("pt", 0), (TABLE[r["p"] - 1] if r["p"] <= 10 else 0) + (r["a"] == best and r["p"] <= 10))
            if not sprint and r.get("pt", 0) > own:
                r["sp"] = whole(r["pt"] - own)
            r["pt"] = own
    for s in e["sessions"]:
        for r in s.get("rows") or []:
            if "pt" in r:
                r["pt"] = whole(r["pt"])
                if not r["pt"]:
                    del r["pt"]


def starters(e: dict, year: int) -> None:
    """Quem não largou ou não completou 90% da prova: a ESPN mistura com quem abandonou e com quem chegou; até 2017, lista até piloto de teste."""
    for s in e["sessions"]:
        rows = s.get("rows") or []
        if s["k"] not in RACES or not rows:
            continue
        laps = rows[0].get("l") or 0
        for r in rows:
            if r.get("o") == "dnf" and not r.get("l") and not r.get("g"):
                r["o"] = "dns"
            elif not r.get("o") and laps and r.get("v", 0) > laps * .1 + 1:
                r["o"] = "dns" if r["v"] >= laps else "dnf"
                r["l"] = laps - r.pop("v")
        s["rows"] = [r for r in rows if not (r.get("o") == "dns" and year < 2018 and not r.get("g"))]


def season_results(get_json, year: int, events: list, saved: dict, now: dt.datetime, practice: bool = True) -> dict:
    """data/f1/<ano>.json: baixa só as sessões que faltam ou que acabaram há pouco."""
    old = {s["i"]: s for e in saved.get("events", []) for s in e["sessions"]}
    out, people, rnd = [], dict(saved.get("drivers", {})), 0
    with ThreadPoolExecutor(12) as pool:
        for ev in events:
            name, cc = gp_of(ev)
            off = is_off(ev)
            rnd += not off
            e = {"id": ev["id"], "n": name, "cc": cc, "c": track_of(ev), "date": ev["date"], **({"off": 1} if off else {"r": rnd}), "sessions": []}
            for c in ev["competitions"]:
                for x in c.get("competitors", []):
                    a = x["athlete"]
                    people.setdefault(x["id"], [a["displayName"], a.get("shortName") or a["displayName"], ((a.get("flag") or {}).get("href") or "").split("/")[-1].split(".")[0] or None])
            for s in [] if off else sessions(ev):
                row, prev = {"i": s["id"], "k": s["k"], "d": s["date"]}, old.get(s["id"], {}).get("rows")
                # uma etapa de 2020 ficou "por começar" na ESPN, com o resultado
                if (s["completed"] or year < now.year and not s["off"]) and (practice or not s["k"].startswith("fp")):
                    try:
                        row["rows"] = prev if prev and now - utc(s["end"]) > dt.timedelta(hours=SETTLED) else result(get_json, ev["id"], s["id"], s["k"], year, pool)
                    except RuntimeError as x:
                        print(f"F1 {year} {name} {s['k']}: {x}")
                        row["rows"] = prev or []
                if row.get("rows") or practice:
                    e["sessions"].append(row)
            split_sprint(e)
            starters(e, year)
            for s in e["sessions"]:
                for r in s.get("rows") or []:
                    r["t"] = old_name(r.get("t"), year) or ("Sauber" if year in (2024, 2025) else None)  # a ESPN ficou sem o nome dela
                    if s["k"] == "race" and (year, name, r["a"]) in FIX_RACE:
                        r["pt"] = FIX_RACE[year, name, r["a"]]
            out.append(e)
    used = {r["a"] for e in out for s in e["sessions"] for r in s.get("rows", [])}
    return {"season": year, "events": out, "drivers": {k: v for k, v in people.items() if k in used}}


def standings(get_json, year: int) -> dict:
    """{d: [(linha, dados da ESPN)], t: [...]}; linha = [id do piloto ou nome da equipe, pontos], na ordem da classificação (por pontos: em 2014 a ESPN troca Vettel e Bottas)."""
    out = {"d": [], "t": []}
    for c in get_json(f"{STAND}?season={year}").get("children", []):
        for x in (c.get("standings") or {}).get("entries", []):
            s = {z["name"]: z.get("value") for z in x["stats"]}
            who = x.get("athlete") or x["team"]
            pts = whole(FIX_POINTS.get((year, who["displayName"]), s.get("championshipPts", s.get("points")) or 0))
            out["d" if "athlete" in x else "t"].append((s.get("rank") or 99, [str(who["id"]) if "athlete" in x else old_name(who["displayName"], year), pts], who))
    return {k: [(row, who) for _, row, who in sorted(v, key=lambda r: (-r[1][1], r[0]))] for k, v in out.items()}


def with_standings(d: dict, stand: dict) -> dict:
    """Junta a classificação ao arquivo da temporada; piloto que só aparece nela entra na lista de nomes."""
    for (i, _), who in stand["d"]:
        d["drivers"].setdefault(i, [who["displayName"], who.get("shortName"), ((who.get("flag") or {}).get("href") or "").split("/")[-1].split(".")[0] or None])
    raced = {r["a"] for e in d["events"] for s in e["sessions"] if s["k"] in RACES for r in s.get("rows", [])}
    return {**d, "stand": {"d": [row for row, _ in stand["d"] if row[1] or row[0] in raced], "t": [row for row, _ in stand["t"]]}}


# ------------------------------------------------------------------ Wikipedia

def tidy(s: str) -> str:
    """Tira notas, modelos e colchetes do texto de um artigo."""
    s = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", "", s or "", flags=re.S)
    s = re.sub(r"\{\{(?:nowrap|small|nobr)\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}", r"\1", s, flags=re.S | re.I)
    while re.search(r"\{\{[^{}]*\}\}", s):
        s = re.sub(r"\{\{[^{}]*\}\}", "", s)
    s = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"<[^>]+>", "", re.sub(r"<br\s*/?>", " · ", s))
    return re.sub(r"\s+", " ", re.sub(r"'{2,}", "", s)).strip(" ·,|{}\n")


def field(raw: str, name: str) -> str:
    """Valor de um campo do quadro do artigo (o primeiro com esse nome)."""
    m = re.search(rf"^\|\s*{name}\s*=[ \t]*(.*?)(?=\n\s*\||\n\}}\}}|\n\n)", raw, re.S | re.M | re.I)
    return m.group(1).strip() if m else ""


def entries(raw: str) -> list:
    """Equipes e pilotos da temporada, do quadro "Entries" do artigo."""
    out = []
    part = (re.split(r"\n==\s*Entries\s*==", raw) + [""])[1].split("\n|}")[0]
    part = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", "", part, flags=re.S)
    for row in re.split(r"\n\|-", part):
        cells = re.split(r"\n[|!]", row)[1:]
        if len(cells) < 6 or "[[" not in cells[1]:
            continue
        cells = [re.sub(r"^\s*(?:(?:align|nowrap|data-sort-value|scope|rowspan|style)\b[^|\[{]*)\|", "", c) for c in cells]
        maker = re.search(r"\[\[([^|\]]+)(?:\|([^\]]+))?\]\]", cells[1])
        people = re.findall(r"\[\[([^|\]]+)(?:\|([^\]]+))?\]\]", re.sub(r"\{\{efn.*", "", cells[5], flags=re.S))
        nums = re.findall(r"\d+", cells[4])
        name = maker.group(2) or maker.group(1)
        out.append({"article": maker.group(1), "maker": MAKER.get(name, name), "full": tidy(cells[0]), "car": tidy(cells[2]), "engine": tidy(cells[3].lstrip("| ")),
                    "drivers": [[title, label or title, nums[i] if i < len(nums) else ""] for i, (title, label) in enumerate(people)]})
    return out


def stat_table(raw: str) -> dict:
    """Template:F1stat e F1cstat: {código: {wins, podiums...}}."""
    out = {}
    for code, body in re.findall(r"\|\s*([A-Z0-9]{2,4})\s*=\s*\{\{safesubst:<noinclude />#switch:(.*?)\n\}\}", raw, re.S):
        vals = {k: tidy(v) for k, v in re.findall(r"\|\s*(\w+)\s*=\s*([^\n]*)", body)}
        out[code] = {k: whole(float(m.group().replace(",", ""))) for k, v in vals.items() if (m := re.match(r"\d[\d,.]*", v))}
    return out


def wiki_text(title: str) -> str:
    """Texto do artigo, seguindo redirecionamento; vazio se não existir."""
    import futebol
    raw = ""
    for _ in range(3):
        for wait in (1, 3, 8):
            time.sleep(wait)
            raw = futebol.wiki_page(title.replace(" ", "_"))
            if raw:
                break
        m = re.match(r"\s*#REDIRECT\s*:?\s*\[\[([^\]#|]+)", raw or "", re.I)
        if not m:
            break
        title = m.group(1)
    return raw or ""


def official(raw: str) -> dict:
    """Resultado oficial de cada corrida, do artigo da temporada: {etapa: {pole, fast: nome, rows: {nome: "3", "17", "Ret", "DNS", "DSQ", "NC"... ou ""}}}."""
    raw = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->|<ref[^>]*>", "", raw, flags=re.S)
    out: dict = {}

    def name(cell):
        m = re.findall(r"\[\[([^\]|]*)\|?([^\]]*)\]\]", re.split(r"\{\{efn", cell, flags=re.I)[0])  # a nota cita outros pilotos
        return re.sub(r"\s*\(.*?\)", "", m[-1][1] or m[-1][0]) if m else None
    at = re.search(r"===\s*Grands Prix\s*===", raw)
    table = raw[at.end():].split("\n|}")[0] if at else ""
    for row in re.split(r"\n\|-[^\n]*", table)[1:]:
        c = [x for x in re.split(r"\n[|!]|\|\|", row) if x.strip()]
        n = len(c) >= 6 and re.search(r"(\d+)\s*$", c[0])
        if n:
            out[int(n[1])] = {"pole": name(c[2]), "fast": name(c[3]), "rows": {}, "art": (re.findall(r"\[\[([^\]|]+)\|\s*Report", row) or [None])[0]}
    at = re.search(r"===\s*World Drivers' Championship standings\s*===", raw)
    table = raw[at.end():].split("Constructors' Championship standings")[0] if at else ""
    for row in re.split(r"\n\|-[^\n]*", table)[1:]:
        c = re.split(r"\n\s*[|!]", row)[1:]
        i = next((k for k, x in enumerate(c[:3]) if "[[" in x and re.search("flagicon|flagg", x)), None)
        if i is None:
            continue
        cells = [x for x in c[i + 1:] for _ in range(int((re.search(r'colspan="?(\d+)', x) or [0, 1])[1]))]
        for n, x in enumerate(cells[:max(out, default=0)], 1):
            g = re.search(r"position\|\s*([^|}]*)", x)
            code = re.match(r"[A-Za-z0-9]*", re.sub(r"'|<.*", "", g[1] if g else re.sub(r"^.*?\|(?=[^|]*$)", "", x)).strip())[0]
            if n in out:
                out[n]["rows"].setdefault(name(c[i]), code)
    return out


def finder(drivers: dict):
    """Acha o id do piloto pelo nome escrito na Wikipedia."""
    words = lambda s: set(plain(s.replace("-", " ")).split())  # noqa: E731
    known = {i: words(v[0]) for i, v in drivers.items()}

    def who(name):
        w = words(name or "")
        full = plain((name or "").replace("-", " ")).split()
        near = [i for i, k in known.items() if k == w] or [i for i, k in known.items() if full and full[-1] in k and any(x[:3] == full[0][:3] for x in k)]
        same = near or [i for i, k in known.items() if full and full[-1] in k]
        return same[0] if near or len(same) == 1 else None
    return who


def correct(d: dict, right: dict) -> None:
    """Passa o resultado oficial para a temporada: a ESPN erra poles, voltas mais rápidas, algumas posições e quem não largou.
    Quem completou 90% da prova é classificado mesmo sem cruzar a linha."""
    who = finder(d["drivers"])
    for e in d["events"]:
        race = next((s for s in e["sessions"] if s["k"] == "race" and s.get("rows")), None)
        r = right.get(e.get("r")) or right.get(str(e.get("r")))
        if not race or not r:
            continue
        codes = {who(n): c for n, c in r["rows"].items() if who(n)}
        rows = {x["a"]: x for x in race["rows"]}
        same = [str(x["p"]) == codes[a] for a, x in rows.items() if not x.get("o") and codes.get(a, "").isdigit()]
        if len(same) < 10 or sum(same) < .6 * len(same):  # tabela ainda sem esta corrida, ou fora de ordem
            continue
        laps = race["rows"][0].get("l") or 0
        for a, c in codes.items():
            x = rows.get(a)
            if not x and c in ("DNS", "Ret") or not x and c.isdigit():
                near = next((y for f in d["events"] for s in f["sessions"] for y in s.get("rows") or [] if y["a"] == a), {})
                x = rows[a] = {k: v for k, v in {"a": a, "t": near.get("t"), "n": near.get("n"), "p": 99}.items() if v is not None}
            if not x:
                continue
            if c.isdigit():
                if x.pop("o", None) and laps and x.get("l", laps) < laps:
                    x["v"] = laps - x["l"]
                x["p"] = int(c)
            elif c == "DNS" or c in ("Ret", "NC", "DSQ"):
                x["o"] = {"DNS": "dns", "DSQ": "dsq"}.get(c, "dnf")
                for k in ("x", "d", "v") + (("l", "s", "b") if c == "DNS" else ()):
                    x.pop(k, None)
            elif not x.get("l") and not x.get("pt"):  # só treinou
                del rows[a]
        for a in [a for a, x in rows.items() if a not in codes and not x.get("l") and not x.get("pt")]:  # nem está na tabela oficial
            del rows[a]
        race["rows"] = sorted(rows.values(), key=lambda x: (x.get("o") == "dns", x.get("o") == "dsq", bool(x.get("o")), -x.get("l", 0) if x.get("o") else x["p"]))
        for n, x in enumerate(race["rows"], 1):
            if x.get("o"):
                x["p"] = n
        if who(r["pole"]):
            e["pole"] = who(r["pole"])
        fast = who(r["fast"])
        for x in race["rows"]:
            if x["a"] != fast:
                x.pop("b", None)
            else:
                x.setdefault("b", "")  # sem o tempo


def grids(raw: str) -> dict:
    """Largada no artigo de uma etapa: {"race": {nome: posição, "PL" (dos boxes) ou ""}, "sprint": {...}}."""
    raw = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", "", raw, flags=re.S)
    raw = re.sub(r"\{\{sortname\|([^|}]+)\|([^|}]+)[^}]*\}\}", r"[[\1 \2]]", raw, flags=re.I)
    out: dict = {}
    for at in re.finditer(r"\n\s*\{\|(.*?)\n\s*\|\}", raw, re.S):
        parts = re.split(r"\n\s*\|-[^\n]*", at[1])
        for k, h in enumerate(parts[:3]):
            head = re.split(r"\n\s*!|!!", h)[1:]
            col = next((i for i, x in enumerate(head) if re.search(r"\b(Grid|Start)\b", x)), None)
            who = next((i for i, x in enumerate(head) if "Driver" in x), None)
            if col is None or who is None or not any("Laps" in x for x in head):  # a da classificação não tem voltas
                continue
            title = (re.findall(r"\n===?\s*([^=\n]+?)\s*===?", raw[:at.start()]) or [""])[-1]
            rows = {}
            for row in parts[k + 1:]:
                c = re.split(r"\n\s*[|!]|\|\|", row)[1:]
                m = len(c) > col and re.findall(r"\[\[([^\]|]*)\|?([^\]]*)\]\]", re.split(r"\{\{efn", c[who], flags=re.I)[0])
                if m:
                    v = re.sub(r"\{\{(ref|efn|sup)\b.*|<sup.*?</sup>|<[^>]*>|'", "", c[col], flags=re.I | re.S)
                    v = "PL" if re.search(r"\bPL\b|pit", v, re.I) else v.split("|")[-1].strip()
                    rows[re.sub(r"\s*\(.*?\)", "", m[-1][1] or m[-1][0])] = int(v) if v.isdigit() else v if v == "PL" else ""
            out["sprint" if "sprint" in title.lower() else "race"] = rows
    return out


def start(e: dict, right: dict, who) -> bool:
    """Passa a largada oficial para a etapa. Quem saiu dos boxes conta como largando atrás de todos."""
    done = False
    for s in e["sessions"]:
        rows = {r["a"]: r for r in s.get("rows") or []}
        want = {who(n): g for n, g in (right.get(s["k"]) or {}).items() if who(n) in rows}
        nums = [g for g in want.values() if isinstance(g, int)]
        if len(nums) < .7 * len(rows) or len(want) < .9 * len(rows) or len(set(nums)) != len(nums):
            continue
        last = max(nums)
        for a in sorted((a for a, g in want.items() if g == "PL"), key=lambda a: rows[a].get("g") or 99):
            last += 1
            want[a] = last
        for a, g in want.items():
            rows[a].pop("g", None)
            if g:
                rows[a]["g"] = g
            elif rows[a].get("o") == "dnf" and not rows[a].get("l"):  # nem alinhou
                rows[a]["o"] = "dns"
        done = done or s["k"] == "race"
    return done


def line_up(d: dict, right: dict, saved: dict, now: dt.datetime) -> None:
    """A largada da ESPN erra em metade das corridas: vem do artigo da etapa, lido até dar certo nas duas semanas seguintes. "go" marca as conferidas."""
    who, had = finder(d["drivers"]), {e["id"] for e in saved.get("events", []) if e.get("go")}
    for e in d["events"]:
        race = next((s for s in e["sessions"] if s["k"] == "race" and s.get("rows")), None)
        ago = race and now - utc(race["d"])
        if e["id"] in had:
            e["go"] = 1
        elif race and dt.timedelta(hours=SETTLED + 3) < ago < dt.timedelta(days=14):
            try:
                art = (right.get(e["r"]) or right.get(str(e["r"])) or {}).get("art")
                if art and start(e, grids(wiki_text(art)), who):
                    e["go"] = 1
            except Exception as x:  # noqa: BLE001
                print(f"F1, largada, {e['n']}: {type(x).__name__}: {x}")


def pole(e: dict) -> str | None:
    """Pole oficial; sem ela, quem largou em primeiro."""
    return e.get("pole") or next((r["a"] for s in e["sessions"] if s["k"] == "race" for r in s.get("rows") or [] if r.get("g") == 1), None)


def years(txt: str) -> list:
    return [int(y) for y in re.findall(r"\{\{F1\|(\d{4})", txt)]


def gp_link(txt: str) -> str | None:
    """"[[2015 Australian Grand Prix]]" -> "GP da Austrália de 2015"."""
    m = re.search(r"[\[|](\d{4}) ([A-Z][^\[\]|{}]+)", txt)  # às vezes é {{F1GP||2001 Australian}}
    return f"{gp_of({'name': m.group(2), 'date': m.group(1)})[0]} de {m.group(1)}" if m else None


def bio(raw: str, team: bool) -> dict:
    code = re.search(r"\{\{F1c?stat\|([A-Z0-9]{2,4})\|wins", raw, re.I)
    out = {"code": code and code.group(1).upper(), "debut": gp_link(field(raw, "Debut" if team else "first_entry"))}
    if not team:
        return {**out, "from": tidy(field(raw, "birth_place")), "win1": gp_link(field(raw, "first_win")), "titles": years(field(raw, "championships"))}
    parts = [p for p in (tidy(x) for x in re.split(r"<br\s*/?>|\n\s*\*", field(raw, "Base").replace("{{plainlist|", ""))) if p]
    at = next((i for i, p in enumerate(parts) if "present" in p), 0)
    town = parts[at - 1] if at and parts[at].startswith("(") else parts[at] if parts else ""
    return {**out, "base": re.sub(r"\s*\(.*?\)", "", town), "titles": years(field(raw, "Cons_champ")), "dtitles": years(field(raw, "Drivers_champ"))}


def wiki_data(year: int, old: dict, now: dt.datetime) -> dict:
    """{date, seasons: {ano: equipes}, drivers: {artigo: dados}, teams: {artigo: dados}, dstat, tstat}. Os artigos são relidos a cada WIKI_DAYS; os números, sempre."""
    fresh = bool(old.get("date")) and now - utc(old["date"]) < dt.timedelta(days=WIKI_DAYS)
    out = {"date": old["date"] if fresh else iso(now), "seasons": {}, "drivers": {}, "teams": {}}
    for y in (str(year), str(year + 1)):
        raw = wiki_text(f"{y} Formula One World Championship")
        found = entries(raw)
        if y == str(year):
            out["official"] = official(raw) or old.get("official") or {}
        out["seasons"][y] = found if len(found) >= 8 else (old.get("seasons") or {}).get(y, [])
    out["dstat"] = stat_table(wiki_text("Template:F1stat")) or old.get("dstat", {})
    out["tstat"] = stat_table(wiki_text("Template:F1cstat")) or old.get("tstat", {})
    teams = [t for s in out["seasons"].values() for t in s]
    for kind, titles in (("drivers", {d[0] for t in teams for d in t["drivers"]}), ("teams", {t["article"] for t in teams})):
        for title in sorted(titles):
            had = (old.get(kind) or {}).get(title) or {}
            raw = "" if fresh and had else wiki_text(title)
            out[kind][title] = bio(raw, kind == "teams") if "infobox f1" in raw.lower() else had
    return out


# ------------------------------------------------------------------ data/f1.json

def chip(abbr: str, color: str) -> str:
    """A ESPN não tem escudo de equipe: um quadrado na cor dela, com a sigla."""
    svg = (f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><rect width='40' height='40' rx='9' fill='%23{color}'/>"
           f"<text x='20' y='21' fill='white' font-family='system-ui,Arial,sans-serif' font-size='{15 if len(abbr) < 4 else 12}' font-weight='700' text-anchor='middle' dominant-baseline='middle'>{abbr}</text></svg>")
    return f"data:image/svg+xml,{svg.replace('<', '%3C').replace('>', '%3E').replace(' ', '%20')}"


def team_style(name: str, espn: dict | None = None) -> tuple[str, str]:
    return TEAMS.get(name) or ((espn or {}).get("abbreviation") or name[:3].upper(), (espn or {}).get("color") or "777777")


def tally(results: dict) -> tuple[dict, dict]:
    """Vitórias, pódios, poles, abandonos etc. da temporada, por piloto e por equipe, e a última equipe de cada piloto."""
    count: dict = {}
    last: dict = {}

    def add(who, key, n=1):
        count.setdefault(who, {})
        count[who][key] = count[who].get(key, 0) + n
    for e in results["events"]:
        for s in e["sessions"]:
            for r in s.get("rows", []):
                last[r["a"]] = (r.get("t"), r.get("n"))
                for who in (r["a"], r.get("t")):
                    if s["k"] == "race":
                        if r.get("o") != "dns":
                            add(who, "gp")
                        if r["p"] == 1:
                            add(who, "w")
                        if r["p"] <= 3 and not r.get("o"):
                            add(who, "pod")
                        if r.get("o") == "dnf":
                            add(who, "dnf")
                        if r["a"] == pole(e):
                            add(who, "pole")
                        if "b" in r:
                            add(who, "fl")
                    elif s["k"] == "sprint" and r["p"] == 1:
                        add(who, "sw")
    return count, last


def season_of(get_json, now: dt.datetime) -> tuple[int, dict]:
    """(temporada que o site mostra, {ano: etapas}); a seguinte entra SHOW_NEXT dias antes da primeira sessão."""
    boards = {}
    for y in (now.year - 1, now.year, now.year + 1):
        try:
            boards[y] = sorted(get_json(f"{SITE}/scoreboard?dates={y}&limit=500").get("events", []), key=lambda e: e["date"])
        except RuntimeError:
            if y == now.year:
                raise
            boards[y] = []
    ready = [y for y, evs in boards.items() if evs and utc(evs[0]["date"]) - now < dt.timedelta(days=SHOW_NEXT)]
    return max(ready), boards


def circuits(get_json, ids: set, saved: dict) -> dict:
    out = dict(saved)
    for cid in sorted(i for i in ids if i and i not in saved):
        name, city = CIRCUITS.get(cid, (None, None))
        if not cid.isdigit():
            out[cid] = {"name": name, "city": city}
            continue
        try:
            c = get_json(f"{CORE}/circuits/{cid}")
        except RuntimeError:
            continue
        maps = [x["href"] for x in c.get("diagrams", []) if x["href"].endswith(".svg") and x["rel"][-1] == "circuit"]
        km = lambda k: float(m.group()) if (m := re.match(r"[\d.]+", c.get(k) or "")) else None  # noqa: B023, E731
        out[cid] = {k: v for k, v in {"name": name or c["fullName"], "city": city or (c.get("address") or {}).get("city"), "km": km("length"), "dist": km("distance"), "laps": c.get("laps"), "turns": c.get("turns"),
                                      "map": maps[0].split("/")[-1][:-4] if maps else None, **FIX_TRACK.get(cid, {})}.items() if v}
    return out


def update(get_json, board: dict, now: dt.datetime, load_saved, write) -> dict:
    year, boards = season_of(get_json, now)
    saved = load_saved("f1.json")
    results = season_results(get_json, year, boards[year], load_saved(f"f1/{year}.json"), now)
    stand = standings(get_json, year)
    results = with_standings(results, stand)
    write("f1/circuits.json", circuits(get_json, {track_of(e) for y in (year, year + 1) for e in boards.get(y, [])}, load_saved("f1/circuits.json")))
    try:
        wiki = wiki_data(year, load_saved("f1/wiki.json"), now)
        write("f1/wiki.json", wiki)
    except Exception as e:  # noqa: BLE001
        print(f"F1, Wikipedia: {type(e).__name__}: {e}")
        wiki = load_saved("f1/wiki.json")
    correct(results, wiki.get("official") or {})
    line_up(results, wiki.get("official") or {}, load_saved(f"f1/{year}.json"), now)
    write(f"f1/{year}.json", results)
    try:
        f1_tyres.update(get_json, results, load_saved, write, now)
    except Exception as e:  # noqa: BLE001
        print(f"F1, pneus: {type(e).__name__}: {e}")
    count, last = tally(results)
    seasons = wiki.get("seasons") or {}
    lineup, coming = seasons.get(str(year), []), seasons.get(str(year + 1), [])
    title_of = {plain(label): title for s in (lineup, coming) for t in s for title, label, _ in t["drivers"]}
    bios = {i: p for i, p in ((t["id"], t) for c in saved.get("conferences", []) if c["name"] == "Pilotos" for t in c["teams"])}
    if not last:  # antes da primeira sessão a classificação da ESPN vem vazia: entra quem a Wikipedia já dá como inscrito, na ordem do ano anterior
        for kind, conf, names in (("d", "Pilotos", [d[1] for t in lineup for d in t["drivers"]]), ("t", "Equipes", [t["maker"] for t in lineup])):
            old = sorted((t for c in saved.get("conferences", []) if c["name"] == conf for t in c["teams"]), key=lambda t: t["seed"])
            has, want = {who["id"] if kind == "d" else row[0] for row, who in stand[kind]}, {plain(n) for n in names}
            stand[kind] += [([t["id"] if kind == "d" else t["name"], 0], {"id": t["id"], "displayName": t["name"], "abbreviation": t.get("abbr"), "flag": {"href": t.get("logo"), "alt": t.get("country")}})
                            for t in old if (t["id"] if kind == "d" else t["name"]) not in has and plain(t["name"]) in want]
    people = {row[0]: who for row, who in stand["d"]}
    points = {row[0]: (n + 1, row[1]) for n, (row, _) in enumerate(stand["d"])}
    if not any(p for _, p in points.values()) and not last:  # antes da primeira corrida a classificação vem vazia ou com os do ano anterior
        order = {plain(d[1]) for t in lineup for d in t["drivers"]}
        people = {i: w for i, w in people.items() if not order or plain(w["displayName"]) in order}
    car = {plain(d[1]): (t["maker"], d[2]) for t in lineup for d in t["drivers"]}

    drivers = []
    for i, w in people.items():
        old, name = bios.get(i, {}), w["displayName"]
        if not old.get("born"):  # foto, data de nascimento
            try:
                a = get_json(f"{CORE}/seasons/{year}/athletes/{i}", 2)
                old = {"born": (a.get("dateOfBirth") or "")[:10] or None, "photo": (a.get("headshot") or {}).get("href")}
            except RuntimeError:
                old = {}
        team, num = last.get(i) or car.get(plain(name)) or (None, None)
        info = (wiki.get("drivers") or {}).get(title_of.get(plain(name)), {})
        s = (wiki.get("dstat") or {}).get(info.get("code"), {})
        d = {"id": i, "name": name, "short": name, "abbr": w.get("abbreviation") or name.split()[-1][:3].upper(), "logo": (w.get("flag") or {}).get("href"), "country": (w.get("flag") or {}).get("alt"),
             "color": team_style(team)[1] if team else None, "team": team, "num": num, "seed": points[i][0], "pts": points[i][1], **count.get(i, {}), "born": old.get("born"), "photo": old.get("photo"),
             "from": info.get("from"), "debut": info.get("debut"), "win1": info.get("win1"), "titles": info.get("titles"), "career": {k: s[k] for k in ("starts", "wins", "podiums", "poles", "fastestlaps", "careerpoints") if k in s} or None}
        drivers.append({k: v for k, v in d.items() if v is not None})
    teams = []
    for n, (row, w) in enumerate(stand["t"]):
        name = row[0]
        entry = next((t for t in lineup if t["maker"] == name), {})
        info = (wiki.get("teams") or {}).get(entry.get("article"), {})
        s = (wiki.get("tstat") or {}).get(info.get("code"), {})
        abbr, color = team_style(name, w)
        d = {"id": str(w["id"]), "name": name, "short": name, "abbr": abbr, "logo": chip(abbr, color), "color": color, "seed": n + 1, "pts": row[1], **count.get(name, {}),
             "full": entry.get("full"), "car": entry.get("car"), "engine": entry.get("engine"), "base": BASES.get(name) or info.get("base"), "debut": info.get("debut"), "titles": info.get("titles"), "dtitles": info.get("dtitles"),
             "career": {k: s[k] for k in ("starts", "wins", "podiums", "poles", "fastestlaps", "totalpoints") if k in s} or None}
        teams.append({k: v for k, v in d.items() if v is not None})

    # quem corre no ano que vem: [equipe, [[id, nome, número]]]
    ids = {plain(d["name"]): d["id"] for d in drivers}
    grid = [[t["maker"], [[ids.get(plain(label)), label, num] for _, label, num in t["drivers"]]] for t in coming if t["drivers"]]
    near = [e for y in (year, year + 1) for e in boards.get(y, []) if not is_off(e)]
    ahead = [e for e in near if utc(sessions(e)[-1]["end"]) > now][:2]
    behind = [e for e in near if utc(sessions(e)[-1]["end"]) <= now][-1:]
    first_next = next((e for e in boards.get(year + 1, [])), None)
    champions(load_saved, write, results, now)
    history(load_saved, write, year)
    return {"season": year, "conferences": [{"name": "Pilotos", "teams": drivers}, {"name": "Equipes", "teams": teams}], "games": games({"events": behind + ahead}), "grid": {"season": year + 1, "teams": sorted(grid, key=lambda g: next((t["seed"] for t in teams if t["name"] == g[0]), 99))} if grid else None,
            "switch": iso(utc(first_next["date"]) - dt.timedelta(days=SHOW_NEXT)) if first_next else None}


def due(saved: dict, now: dt.datetime) -> bool:
    """Na hora de trocar de temporada."""
    return bool(saved.get("switch")) and utc(saved["switch"]) <= now


def schedule(get_json, saved: dict, now: dt.datetime) -> dict:
    year, boards = season_of(get_json, now)
    file = Path(__file__).resolve().parents[1] / "site/data/f1/circuits.json"
    tracks = json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}  # o nome da pista serve à busca
    weeks = []
    for y in (year, year + 1):
        rnd = 0
        for ev in boards.get(y, []):
            name, cc = gp_of(ev)
            off = is_off(ev)
            rnd += not off
            track = tracks.get(str(track_of(ev))) or {}
            weeks.append({"k": ev["id"], "n": name, "y": y, "c": track_of(ev), "v": f"{track.get('name', '')} {track.get('city', '')}".strip(), "cc": cc, **({"off": 1} if off else {"r": rnd}),
                          "games": [{"i": s["id"], "k": s["k"], "d": s["date"], "e": s["end"], "st": s["state"], **({"c": 1} if s["completed"] else {}), **({"top": s["top"]} if s["completed"] else {})} for s in sessions(ev) if off or not s["off"]]})
    return {"season": year, "weeks": weeks}


def history(load_saved, write, last: int) -> None:
    """data/f1/history.json: cada temporada de cada piloto e equipe desde FIRST, e os vencedores em cada pista.
    drivers: {id: {n nome, cc país, s: [[ano, equipe, posição, pontos, corridas, vitórias, pódios, poles]]}}; teams: {nome: [[ano, posição, pontos, vitórias, pódios, poles]]};
    tracks: {pista: [[ano, etapa, id do vencedor, equipe, id da pole]]}"""
    out: dict = {"drivers": {}, "teams": {}, "tracks": {}}
    for y in range(last, FIRST - 1, -1):
        d = load_saved(f"f1/{y}.json")
        if not d or not d.get("stand"):
            continue
        count, team = tally(d)
        for n, (i, pts) in enumerate(d["stand"]["d"]):
            c = count.get(i, {})
            if not c.get("gp"):
                continue
            name, _, cc = d["drivers"][i]
            out["drivers"].setdefault(i, {"n": name, "cc": cc, "s": []})["s"].append([y, team.get(i, (None,))[0], n + 1, pts, *(c.get(k, 0) for k in ("gp", "w", "pod", "pole"))])
        for n, (t, pts) in enumerate(d["stand"]["t"]):
            out["teams"].setdefault(t, []).append([y, n + 1, pts, *(count.get(t, {}).get(k, 0) for k in ("w", "pod", "pole"))])
        for e in reversed(d["events"]):
            race = next((s["rows"] for s in e["sessions"] if s["k"] == "race" and s.get("rows")), None)
            if race:
                out["tracks"].setdefault(e["c"], []).append([y, e["id"], race[0]["a"], race[0].get("t"), pole(e)])
    write("f1/history.json", out)


def champions(load_saved, write, results: dict, now: dt.datetime) -> None:
    """Acrescenta o campeão do ano quando a última corrida acaba."""
    runs = [s for e in results["events"] if not e.get("off") for s in e["sessions"] if s["k"] == "race"]
    if not runs or not all(s.get("rows") for s in runs) or not results["stand"]["d"]:
        return
    old, y = load_saved("f1/champions.json") or [], results["season"]
    i, pts = results["stand"]["d"][0]
    team = next((r["t"] for s in reversed(runs) for r in s["rows"] if r["a"] == i), None)
    row = {"y": y, "a": i, "name": results["drivers"][i][0], "cc": results["drivers"][i][2], "car": team, "pts": pts, "w": sum(1 for s in runs if s["rows"][0]["a"] == i), "t": results["stand"]["t"][0][0]}
    write("f1/champions.json", sorted([c for c in old if c["y"] != y] + [row], key=lambda c: -c["y"]))


# ------------------------------------------------------------------ destaques

def report(get_json, d: dict, prev: dict | None) -> dict:
    """Destaques da última etapa disputada."""
    import update_data
    res = update_data.load_saved(f"f1/{d['season']}.json")
    done = [e for e in res.get("events", []) if any(s["k"] == "race" and s.get("rows") for s in e["sessions"])]
    if not done:
        return prev or {"label": "", "events": [], "items": [], "clinched": [], "recaps": []}
    e = done[-1]
    by = {s["k"]: s for s in e["sessions"]}
    race, name = by["race"]["rows"], lambda r: res["drivers"][r["a"]][0]
    out = []

    def add(r, cat, score, title, line):
        out.append({"kind": "team", "lg": "f1", "id": r["a"], "name": name(r), "game": e["n"], "event": e["id"], "cat": cat, "score": score, "title": title, "line": line})
    before = [s["rows"] for x in done[:-1] for s in x["sessions"] if s["k"] == "race" and s.get("rows")]
    wins = sum(1 for rows in before if rows[0]["a"] == race[0]["a"]) + 1
    add(race[0], "win", 60, f"{name(race[0])} vence o {e['n']}", f"{wins}ª vitória no ano, largando em {race[0].get('g')}º" if race[0].get("g") else f"{wins}ª vitória no ano")
    career = next((t for c in d["conferences"] for t in c["teams"] if t["id"] == race[0]["a"]), {}).get("career", {})
    if career.get("wins") == 1:
        out[-1]["line"] = "Primeira vitória na Fórmula 1"
    r = next((r for r in race if r["a"] == pole(e)), None)
    if r:
        lap = next((q.get("x") for q in by.get("quali", {}).get("rows", []) if q["a"] == r["a"]), None)
        add(r, "pole", 40, f"{name(r)} fez a pole", f"Volta de {lap.replace('.', ',')}" if lap else f"Pela {r.get('t')}")
    if by.get("sprint", {}).get("rows"):
        r = by["sprint"]["rows"][0]
        add(r, "win", 38, f"{name(r)} vence a sprint", f"Pela {r.get('t')}")
    up = max((r for r in race if r.get("g") and not r.get("o")), key=lambda r: r["g"] - r["p"], default=None)
    if up and up["g"] - up["p"] >= 5:
        add(up, "gain", 30 + up["g"] - up["p"], f"{name(up)} ganhou {up['g'] - up['p']} posições", f"Largou em {up['g']}º e chegou em {up['p']}º")
    r = next((r for r in race if r.get("b")), None)
    if r:
        add(r, "lap", 25, f"{name(r)} fez a volta mais rápida", r["b"].replace(".", ","))
    row = next((x for x in (update_data.load_saved("f1/champions.json") or []) if x["y"] == d["season"]), None)
    if row:
        r = next(x for x in race if x["a"] == row["a"]) if any(x["a"] == row["a"] for x in race) else {"a": row["a"]}
        add(r, "champion", 70, f"{row['name']} é campeão de {d['season']}", f"{row['pts']} pontos e {row['w']} vitórias pela {row['car']}")
    return {"label": e["n"], "events": [e["id"]], "items": sorted(out, key=lambda x: -x["score"]), "clinched": [], "recaps": []}


def past(first: int, last: int) -> None:
    """Baixa temporadas que já acabaram."""
    import update_data as u
    now = dt.datetime.now(dt.timezone.utc)
    tracks = u.load_saved("f1/circuits.json")
    for y in range(first, last + 1):
        evs = sorted(u.get_json(f"{SITE}/scoreboard?dates={y}&limit=500").get("events", []), key=lambda e: e["date"])
        d = with_standings(season_results(u.get_json, y, evs, u.load_saved(f"f1/{y}.json"), now, practice=False), standings(u.get_json, y))
        raw = wiki_text(f"{y} Formula One World Championship")
        if f"{{{{F1R{y}|" in raw:  # 2020: os resultados ficam numa predefinição
            cells = dict(re.findall(r"^ \| ([A-Z]{3}) = \{\{safesubst(.*?)(?=^ \| [A-Z]{3} = \{\{safesubst|\Z)", wiki_text(f"Template:F1R{y}"), re.S | re.M))
            raw = re.sub(rf"\{{\{{F1R{y}\|(\w+)\|(\w+)\}}\}}", lambda m: (re.search(rf"^ \| {m[2]} = \{{\{{Coltit[^}}]*\}}\}}(.*)", cells.get(m[1], ""), re.M) or ["", ""])[1], raw)
        right = official(raw)
        correct(d, right)
        for e in d["events"]:
            if (right.get(e.get("r")) or {}).get("art") and start(e, grids(wiki_text(right[e["r"]]["art"])), finder(d["drivers"])):
                e["go"] = 1
        ran = {r["a"] for e in d["events"] for s in e["sessions"] if s["k"] in ("race", "sprint") for r in s.get("rows") or []}
        d["stand"]["d"] = [x for x in d["stand"]["d"] if x[1] or x[0] in ran]  # reservas que não correram
        u.write(f"f1/{y}.json", d)
        print(y, len(evs), "etapas", flush=True)
        tracks = circuits(u.get_json, {track_of(e) for e in evs}, tracks)
    if tracks:
        u.write("f1/circuits.json", tracks)


if __name__ == "__main__":
    past(int(sys.argv[1]), int(sys.argv[2]))
