"""Dados do tênis (ATP e WTA) para site/data. Registrado em solo.py.

A ESPN chama de evento o torneio inteiro, com simples e duplas dos dois circuitos. Para o site, o "jogo" da aba Jogos é um dia de
torneio ("188-2026~2026-07-06") e cada partida é uma lista curta (compact); site/tennis.js lê o mesmo formato e monta igual o placar ao vivo.

    ten.json                 tenistas (com ranking) e as partidas dos dias perto de hoje
    schedule-ten.json        torneios por mês: categoria, piso, dias com jogo e campeões
    matches-ten-<ano>.json   todas as partidas da chave principal da temporada
    past-ten.json            campeões e vices de cada torneio desde 2007
    h2h-ten.json             confrontos diretos até o fim da temporada passada
    champions-ten.json       campeões dos Grand Slams desde 1968 (até 2026 vieram da Wikipedia; os seguintes entram daqui)
"""
from __future__ import annotations

import datetime as dt
import re
import unicodedata

PATH = "tennis/atp"
SITE = "https://site.api.espn.com/apis/site/v2/sports/tennis"
HEADER = "https://site.web.api.espn.com/apis/v2/scoreboard/header?sport=tennis"
HOURS = 3
NEWS_PT = True
FIRST = 2007  # antes disso a ESPN não tem as chaves
NEAR = dt.timedelta(days=3)
LAST: dict = {}  # o que update() montou, para o calendário e o report
MONTHS = "Janeiro Fevereiro Março Abril Maio Junho Julho Agosto Setembro Outubro Novembro Dezembro".split()
# tipo na ESPN: 1 simples masculino, 2 simples feminino, 3 duplas masculinas, 4 duplas femininas, 6 duplas mistas
MEN, WOMEN = ("1", "3"), ("2", "4")
TOUR = {"1": "m", "2": "w", "3": "m", "4": "w", "6": "x"}
ROUNDS = {1, 2, 3, 4, 5, 6, 7, 15}  # chave principal; 11 a 14 são o qualifying
STATES = {"pre": 0, "in": 1, "post": 2}
OFF = {"STATUS_RETIRED": "ret", "STATUS_WALKOVER": "wo", "STATUS_CANCELED": "can", "STATUS_POSTPONED": "adi", "STATUS_SUSPENDED": "sus"}

# id do torneio na ESPN -> (nome, categoria na ATP, categoria na WTA, piso). A ESPN não diz categoria nem piso.
# Torneio feminino fora da lista é WTA 125, que o site não mostra; masculino novo aparece sem categoria.
TOURS = {
    "154": ("Australian Open", "GS", "GS", "dura"), "172": ("Roland Garros", "GS", "GS", "saibro"), "188": ("Wimbledon", "GS", "GS", "grama"), "189": ("US Open", "GS", "GS", "dura"),
    "411": ("Indian Wells", "1000", "1000", "dura"), "713": ("Miami", "1000", "1000", "dura"), "42": ("Monte Carlo", "1000", "", "saibro"), "413": ("Madri", "1000", "1000", "saibro"),
    "414": ("Roma", "1000", "1000", "saibro"), "421": ("Canadá", "1000", "1000", "dura"), "718": ("Cincinnati", "1000", "1000", "dura"), "315": ("Xangai", "1000", "", "dura"), "13": ("Paris", "1000", "", "dura coberta"),
    "339": ("ATP Finals", "Finals", "", "dura coberta"), "865": ("Next Gen Finals", "Next Gen", "", "dura coberta"), "382": ("WTA Finals", "", "Finals", "dura"),
    "970": ("Brisbane", "250", "500", "dura"), "925": ("Auckland", "250", "250", "dura"), "971": ("Hong Kong", "250", "", "dura"), "611": ("Adelaide", "250", "500", "dura"), "29": ("Montpellier", "250", "", "dura coberta"),
    "4": ("Roterdã", "500", "", "dura coberta"), "299": ("Buenos Aires", "250", "", "saibro"), "836": ("Dallas", "500", "", "dura coberta"), "25": ("Dubai", "500", "1000", "dura"), "119": ("Doha", "500", "", "dura"),
    "296": ("Delray Beach", "250", "", "dura"), "375": ("Rio Open", "500", "", "saibro"), "620": ("Santiago", "250", "", "saibro"), "711": ("Acapulco", "500", "", "dura"), "28": ("Marrakech", "250", "", "saibro"),
    "145": ("Houston", "250", "", "saibro"), "974": ("Bucareste", "250", "", "saibro"), "12": ("Munique", "500", "", "saibro"), "338": ("Barcelona", "500", "", "saibro"), "396": ("Genebra", "250", "", "saibro"),
    "942": ("Hamburgo", "500", "", "saibro"), "49": ("Stuttgart", "250", "", "grama"), "415": ("'s-Hertogenbosch", "250", "250", "grama"), "27": ("Halle", "500", "", "grama"), "129": ("Queen's", "500", "", "grama"),
    "444": ("Eastbourne", "250", "250", "grama"), "637": ("Mallorca", "250", "", "grama"), "306": ("Båstad", "250", "", "saibro"), "941": ("Båstad", "250", "", "saibro"), "7": ("Gstaad", "250", "", "saibro"), "22": ("Umag", "250", "", "saibro"),
    "304": ("Kitzbühel", "250", "", "saibro"), "400": ("Estoril", "250", "", "saibro"), "424": ("Los Cabos", "250", "", "dura"), "888": ("Washington", "500", "500", "dura"), "363": ("Winston-Salem", "250", "", "dura"),
    "441": ("Chengdu", "250", "", "dura"), "1001": ("Hangzhou", "250", "", "dura"), "5": ("Tóquio", "500", "", "dura"), "959": ("Pequim", "500", "1000", "dura"), "440": ("Bruxelas", "250", "", "dura coberta"),
    "708": ("Almaty", "250", "", "dura coberta"), "110": ("Lyon", "250", "", "dura coberta"), "10": ("Viena", "500", "", "dura coberta"), "23": ("Basileia", "500", "", "dura coberta"), "148": ("Estocolmo", "250", "", "dura coberta"),
    "245": ("Hobart", "", "250", "dura"), "793": ("Cluj-Napoca", "", "250", "dura coberta"), "930": ("Abu Dhabi", "", "500", "dura"), "1053": ("Ostrava", "", "250", "dura coberta"), "256": ("Doha", "", "1000", "dura"),
    "908": ("Austin", "", "250", "dura"), "911": ("Mérida", "", "500", "dura"), "228": ("Charleston", "", "500", "saibro"), "524": ("Bogotá", "", "250", "saibro"), "199": ("Linz", "", "500", "saibro coberto"),
    "254": ("Stuttgart", "", "500", "saibro coberto"), "900": ("Rouen", "", "250", "saibro coberto"), "231": ("Rabat", "", "250", "saibro"), "237": ("Estrasburgo", "", "500", "saibro"), "997": ("Queen's", "", "500", "grama"),
    "635": ("Berlim", "", "500", "grama"), "866": ("Nottingham", "", "250", "grama"), "636": ("Bad Homburg", "", "500", "grama"), "1069": ("Atenas", "", "250", "dura"), "874": ("Iași", "", "250", "saibro"),
    "401": ("Praga", "", "250", "dura"), "1002": ("Hamburgo", "", "250", "saibro"), "1067": ("Memphis", "", "250", "dura"), "341": ("Monterrey", "", "500", "dura"), "887": ("Guadalajara", "", "500", "dura"),
    "1005": ("SP Open", "", "250", "dura"), "811": ("Seul", "", "250", "dura"), "1009": ("Singapura", "", "500", "dura"), "381": ("Wuhan", "", "1000", "dura"), "345": ("Osaka", "", "250", "dura"), "963": ("Ningbo", "", "500", "dura"),
    "232": ("Guangzhou", "", "250", "dura"), "264": ("Tóquio", "", "500", "dura"), "380": ("Hong Kong", "", "250", "dura"), "889": ("Chennai", "", "250", "dura"),
    "425": ("Olimpíada", "OLI", "OLI", "dura"), "771": ("Olimpíada", "OLI", "OLI", ""),
}
FINALS = {"339", "382", "276", "865", "395"}  # têm fase de grupos
SLAMS = {"154": "ao", "172": "rg", "188": "wi", "189": "us"}
# torneios femininos de temporadas passadas, já extintos ou com outro id: abaixo de 700, só estes eram WTA 125; de 700 em diante, só estes eram do circuito
OLD_125 = {"504", "503", "368", "422", "499", "500", "505", "553", "554", "599"}
OLD_TOUR = {"701", "702", "704", "709", "737", "740", "742", "745", "746", "766", "769", "771", "772", "778", "782", "785", "787", "788", "789", "792", "797", "835", "841", "868", "879", "881", "883", "885", "890", "898", "902", "926", "927", "935", "1003"}
# a ESPN trocou o id de vários torneios ao longo dos anos: id de hoje -> os antigos
OLD_IDS = {"970": "336 340 406 610 931", "925": "30 316 215 923", "611": "766 902", "25": "208 934 317 282", "256": "279 359", "711": "6 216 410 935", "375": "985 409 376", "411": "45 251 788 936", "713": "327 328 412", "413": "41 343 952", "414": "303 319 938", "421": "46 290 953 898", "718": "47 266 417", "888": "39 362 416", "959": "21 223 418 698", "415": "117 250 939", "444": "305 234 397 940", "400": "26 196 372", "338": "113", "942": "40 350", "1002": "782 841", "306": "135 247", "304": "81", "866": "394 390 988", "811": "399 233", "401": "278 704", "524": "224 378", "382": "276"}
SAME = {old: new for new, olds in OLD_IDS.items() for old in olds.split()}
MOVED = {"110": [("Marselha", 2026)], "440": [("Antuérpia", 2025)], "708": [("Nur-Sultan", 2022), ("Astana", 2024)]}  # torneio que mudou de cidade: nome antigo e o ano da mudança
# Correções do que a ESPN tem errado ou não tem, conferidas com os artigos de cada temporada na Wikipedia
# torneio do circuito que cairia fora por ter id de WTA 125 ou por vir só no placar da ATP: (nome, categorias)
EXTRA_TOUR = {
    "208-2010": ("Dubai", {"m": "500", "w": ""}), "216-2011": ("Acapulco", {"m": "500", "w": ""}), "216-2012": ("Acapulco", {"m": "500", "w": ""}), "394-2016": ("Nottingham", {"w": ""}),
    "781-2021": ("Parma", {"w": ""}), "774-2021": ("Gdynia", {"w": ""}), "783-2021": ("Cluj-Napoca", {"w": ""}), "786-2021": ("Portoroz", {"w": ""}), "790-2021": ("Courmayeur", {"w": ""}),
    "774-2022": ("Varsóvia", {"w": ""}), "786-2022": ("Portoroz", {"w": ""}), "896-2022": ("Parma", {"w": ""}), "774-2023": ("Varsóvia", {"w": ""}), "1032-2024": ("Bogotá", {"w": "250"}),
    "366-2012": ("Olimpíada", {"m": "OLI", "w": "OLI"}),
}
NOT_TOUR = {"483-2019", "704-2020", "710-2020", "811-2021", "874-2022", "874-2023", "900-2022", "900-2023", "1002-2024", "227-2025", "525-2025"}  # WTA 125 e challengers
# finais que a ESPN não tem: ano -> linhas de past-ten.json (sem id, o torneio não tem página)
EXTRA_FINALS = {
    2007: [["", "Bad Gastein", "2007-07-29", {"w": ""}, {"2": ["378", "Francesca Schiavone", "ita", "Yvonne Meusburger", "6-1 6-4"]}]],
    2008: [["", "Olimpíada", "2008-08-17", {"m": "OLI", "w": "OLI"}, {"1": ["261", "Rafael Nadal", "esp", "Fernando Gonzalez", "6-3 7-6(7-2) 6-3"], "2": ["377", "Elena Dementieva", "rus", "Dinara Safina", "3-6 7-5 6-3"]}]],
    2013: [["", "Düsseldorf", "2013-05-25", {"m": "250"}, {"1": ["352", "Juan Monaco", "arg", "Jarkko Nieminen", "6-4 6-3"]}]],
    2022: [["", "Pune", "2022-02-06", {"m": "250"}, {"1": ["2109", "João Sousa", "por", "Emil Ruusuvuori", "7-6(11-9) 4-6 6-1"]}]],
}
# placar da final do ponto de vista do primeiro lado, e quem venceu, quando a ESPN parou no meio ou errou: (torneio, tipo) -> (campeão, placar dele)
FINAL_FIX = {
    ("6-2007", "1"): ("356", "6-3 7-6(7-2)"), ("231-2008", "2"): ("342", "7-6(7-2) 7-6(7-5)"), ("336-2012", "1"): ("235", "6-1 6-3"), ("361-2012", "2"): ("947", "6-3 6-1"),
    ("283-2013", "1"): ("1317", "6-3 6-7(2-7) 6-3"), ("47-2013", "1"): ("261", "7-6(10-8) 7-6(7-3)"), ("369-2014", "2"): ("1638", "6-2 4-6 6-3"), ("22-2014", "1"): ("", "6-3 6-4"),
    ("12-2015", "1"): ("235", "7-6(7-4) 5-7 7-6(7-4)"), ("396-2016", "1"): ("264", "6-4 7-6(13-11)"), ("208-2016", "2"): ("636", "6-0 6-2"), ("232-2016", "2"): ("1726", "6-4 3-6 6-4"),
    ("385-2016", "2"): ("213", "7-6(7-3) 6-2"), ("375-2017", "1"): ("1852", "7-5 6-4"), ("25-2017", "1"): ("235", "6-3 6-2"), ("215-2017", "2"): ("1929", "6-3 6-1"),
    ("237-2018", "2"): ("824", "6-7(5-7) 7-6(7-3) 7-6(8-6)"), ("110-2024", "1"): ("", "6-4 6-3"),
}
# A ESPN deu a tenistas novos o id de quem já tinha parado: id -> (último ano do antigo, nome, país). O antigo passa a ser 9000000 + id
OLD_OWNER = {"440": (2015, "Victor Hanescu", "rom"), "3548": (2018, "Mirjana Lucic-Baroni", "cro"), "5029": (2019, "", ""), "543": (2007, "", ""), "766": (2007, "", ""), "3308": (2007, "", ""),
             "1119": (2008, "", ""), "1955": (2013, "", ""), "2673": (2016, "", ""), "2904": (2014, "", ""), "3659": (2018, "", "")}
NICK = {"2028": "Bia", "296": "Nole Djoko", "3782": "Carlitos"}  # para a busca
SPELL = {"Shenzen": "Shenzhen", "Challener": "Challenger", "Rio de janeiro": "Rio de Janeiro", "Sao Paulo": "São Paulo", "Budapset": "Budapest", "Solvenia": "Slovenia"}
SPONSOR = re.compile(r" (?:presented|powered|sponsored|présenté|presentado) (?:by|por|par) .*| \[Postponed\]", re.I)


def when(iso: str) -> dt.datetime:
    d = dt.datetime.fromisoformat(iso.replace("Z", "+00:00"))
    return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)


def br_day(iso: str) -> str:
    """Dia em Brasília; partida sem horário traz só a data."""
    return iso if len(iso) == 10 else (when(iso) - dt.timedelta(hours=3)).strftime("%Y-%m-%d")


def norm(s: str) -> str:
    return re.sub(r"[^a-z ]", "", unicodedata.normalize("NFD", (s or "").replace("ł", "l").replace("ø", "o")).encode("ascii", "ignore").decode().lower().replace("-", " "))


# nomes de brasileiros como se escreve aqui (a ESPN manda sem acento)
NAMES = {"Joao Fonseca": "João Fonseca", "Joao Lucas Reis Da Silva": "João Lucas Reis da Silva", "Nauhany Vitoria Leme Da Silva": "Nauhany Silva",
         "Joao Souza": "João Souza", "Andre Sa": "André Sá", "Rogerio Dutra Silva": "Rogério Dutra Silva", "Flavio Saretta": "Flávio Saretta"}


def name_of(ath: dict) -> str:
    return NAMES.get(ath["displayName"], ath["displayName"])


def flag(ath: dict) -> str:
    f = ath.get("flag")
    return ((f.get("href") if isinstance(f, dict) else f) or "").rsplit("/", 1)[-1].split(".")[0].replace("blank", "")


# ---------------------------------------------------------------- partidas

def who(c: dict, people: dict) -> str:
    """Id do lado: "3623" ou, na dupla, "2862-2860". "" se ainda não se sabe. Guarda nome e país em people."""
    if c.get("type") == "athlete" or "athlete" in c:
        a = c.get("athlete") or {}
        if not c["id"].isdigit() or a.get("displayName") in (None, "TBD"):
            return ""
        people.setdefault(c["id"], [name_of(a), flag(a)])
        return c["id"]
    aths = (c.get("roster") or {}).get("athletes") or []
    ids = [m[1] for a in aths for m in [re.search(r"/id/(\d+)", " ".join(x.get("href", "") for x in a.get("links") or []))] if m]
    if len(ids) != 2:
        return ""
    for i, a in zip(ids, aths):
        people.setdefault(i, [name_of(a), flag(a)])
    return "-".join(ids)


def sets(a: dict, b: dict) -> str:
    """Placar do ponto de vista do primeiro: "7-6(7-2) 3-6 1-0(10-8)"; parênteses são o tie-break."""
    out = []
    for x, y in zip(a.get("linescores") or [], b.get("linescores") or []):
        tb = f"({x['tiebreak']}-{y['tiebreak']})" if x.get("tiebreak") is not None and y.get("tiebreak") is not None else ""
        out.append(f"{int(x.get('value') or 0)}-{int(y.get('value') or 0)}{tb}")
    return " ".join(out)


def compact(c: dict, rnd: int, people: dict) -> list:
    """[id, tipo, rodada, data (só o dia se não há horário), quadra, lado A, lado B, placar, estado 0/1/2, vencedor 0/1/-1, ocorrência, seed A, seed B]"""
    a, b = sorted(c["competitors"], key=lambda x: x.get("order", 9))[:2]
    st = c["status"]["type"]
    win = 0 if a.get("winner") else 1 if b.get("winner") else -1
    seed = lambda x: x.get("tournamentSeed") or (x.get("curatedRank") or {}).get("current") or 0  # noqa: E731
    note = (c.get("notes") or [{}])[0].get("text") or ""
    # "(1) Jannik Sinner (ITA) bt (2) Alexander Zverev": o cabeça de chave de quem venceu vem primeiro
    seeds = [int(m[1]) if (m := re.match(r"\((\d+)\) ", s)) else 0 for s in note.split(" bt ")] if " bt " in note else []
    sa, sb = (seeds if win == 0 else seeds[::-1]) if len(seeds) == 2 and win >= 0 else (seed(a), seed(b))
    date = c["date"] if c.get("timeValid", True) else c["date"][:10]
    return [str(c["id"]), str(c["type"]["id"]), rnd, date, (c.get("venue") or {}).get("court") or "", who(a, people), who(b, people), sets(a, b),
            STATES.get(st["state"], 0), win, OFF.get(st["name"], ""), sa if sa < 33 else 0, sb if sb < 33 else 0]


def round_of(ev: dict, c: dict) -> int:
    """Rodada; em anos antigos a fase de grupos dos torneios de fim de ano vem sem ela."""
    r = int((c.get("round") or {}).get("id") or (15 if tid_of(ev) in FINALS else 0))
    return 7 if r == 9 else r  # na Olimpíada, 9 é a disputa do ouro (e 8 a do bronze, que fica de fora)


def tid_of(ev: dict) -> str:
    return ev["id"].split("-")[0]


def cats(tid: str, tour: str, year: int, now_year: int) -> dict | None:
    """Categoria em cada circuito; None se o torneio não entra no site (WTA 125)."""
    if tid in TOURS:
        _, m, w, _ = TOURS[tid]
        return {k: v for k, v in (("m", m), ("w", w)) if v}
    if tour == "atp":
        return {"m": ""}
    return {"w": ""} if year < now_year and (tid in OLD_TOUR or int(tid) < 700 and tid not in OLD_125) else None


def year_of(get_json, year: int, now_year: int) -> list:
    """Torneios do ano nos dois circuitos, cada um uma vez, já sem os WTA 125: [(evento, categorias)]."""
    seen, out = {}, []
    # Doha de 2012 e 2013 começou em dezembro, e a ESPN só o tem no ano anterior
    for tour, y in [(t, y) for y in ((year, year - 1) if year in (2012, 2013) else (year,)) for t in ("atp", "wta")]:
        for ev in get_json(f"{SITE}/{tour}/scoreboard?dates={y}&limit=1000").get("events", []):
            if not ev["id"].endswith(f"-{year}") or ev["id"] in NOT_TOUR or re.search(r"Davis Cup|ATP Cup|Team (Cup|Championships)|Fed Cup", ev["name"]):
                continue
            c = dict(EXTRA_TOUR[ev["id"]][1]) if ev["id"] in EXTRA_TOUR else cats(tid_of(ev), tour, year, now_year)
            if c is None:
                continue
            if ev["id"] in seen:
                seen[ev["id"]].update({} if tid_of(ev) in TOURS or ev["id"] in EXTRA_TOUR else c)
                continue
            seen[ev["id"]] = c
            out.append((ev, c))
    # às vezes a ESPN repete um torneio, vazio, com outro id
    known = {ev["name"] for ev, _ in out if tid_of(ev) in TOURS}
    return sorted((x for x in out if tid_of(x[0]) in TOURS or x[0]["name"] not in known or any(g["competitions"] for g in x[0].get("groupings", []))), key=lambda x: x[0]["date"])


def main_draw(ev: dict, cat: dict, people: dict) -> list:
    """Partidas da chave principal, sem as repetidas nem as de circuito que não entra."""
    out, seen = [], set()
    for g in ev.get("groupings", []):
        if not re.fullmatch(r"(mens|womens)-(singles|doubles)|mixed-doubles", g["grouping"]["slug"]):
            continue
        for c in g["competitions"]:
            if len(c.get("competitors", [])) != 2 or round_of(ev, c) not in ROUNDS or str(c["type"]["id"]) not in TOUR:
                continue
            m = compact(c, round_of(ev, c), people)
            t = TOUR[m[1]]
            if ev["id"] == "366-2012" and not "2012-07" < m[3] < "2012-09":
                continue  # a ESPN juntou a Olimpíada com o torneio de Shenzhen
            key = (m[1], m[2], frozenset(m[5:7])) if m[5] and m[6] and m[2] != 15 else m[0]
            if key in seen or (t != "x" and t not in cat):
                continue
            seen.add(key)
            out.append(m)
    return repair(ev, out)


def repair(ev: dict, ms: list) -> list:
    """Conserta a chave: uma final por categoria, a partida que ninguém fechou e o que está em FINAL_FIX."""
    for k in TOUR:
        finals = sorted((m for m in ms if m[1] == k and m[2] == 7), key=lambda m: (m[8] == 2 and m[9] >= 0, m[3]))
        for m in finals[:-1]:
            m[2] = 6  # às vezes as semifinais vêm marcadas como final
        if finals and finals[-1][9] >= 0:
            ms = [m for m in ms if m not in finals[:-1] or m[8] == 2]  # final repetida que ficou sem resultado
        for m in finals[-1:]:
            who_, score = FINAL_FIX.get((ev["id"], k), ("", ""))
            if score:
                m[9] = m[5:7].index(who_) if who_ else m[9]
                m[7] = score if m[9] == 0 else flip(score)
    for m in ms:
        if m[8] == 0 and m[5] and m[6]:
            on = [n for n in (0, 1) if any(x[1] == m[1] and m[2] < x[2] < 15 and m[5 + n] in x[5:7] and x[8] == 2 for x in ms)]
            if len(on) == 1:
                m[8:10] = [2, on[0]]  # seguiu na chave sem a ESPN ter o resultado
    return ms


def flip(score: str) -> str:
    return " ".join(re.sub(r"(\d+)-(\d+)(?:\((\d+)-(\d+)\))?", lambda x: f"{x[2]}-{x[1]}" + (f"({x[4]}-{x[3]})" if x[3] else ""), s) for s in score.split())


def final_of(ms: list, kind: str):
    return next((m for m in ms if m[1] == kind and m[2] == 7 and m[8] == 2 and m[9] >= 0 and m[5] and m[6]), None)


def champion(m: list, people: dict) -> list:
    """[id, nome, país, vice, placar do ponto de vista do campeão]"""
    w, l = (m[5], m[6]) if m[9] == 0 else (m[6], m[5])
    name = lambda p: " / ".join(people[i][0] if "-" not in p else people[i][0].split()[-1] for i in p.split("-"))  # noqa: E731
    score = m[7] if m[9] == 0 else flip(m[7])
    return [w, name(w), people[w.split("-")[0]][1], name(l), score + {"ret": " des.", "wo": "W.O."}.get(m[10], "")]


def tour_name(ev: dict) -> str:
    tid = SAME.get(tid_of(ev), tid_of(ev))
    if ev["id"] in EXTRA_TOUR:
        return EXTRA_TOUR[ev["id"]][0]
    if old := next((n for n, y in MOVED.get(tid, []) if int(ev["id"].split("-")[1]) < y), None):
        return old
    return TOURS[tid][0] if tid in TOURS else re.sub("|".join(SPELL), lambda m: SPELL[m[0]], re.sub(r"^(ATP|WTA)( & WTA| Tour)? ", "", SPONSOR.sub("", ev["name"]))).strip()


def brief(ev: dict, cat: dict, ms: list, people: dict) -> dict:
    """Torneio resumido: t = categorias, s = piso, y = {dia: [partidas, começo, fim da última, falta jogar]}, w = campeões, o = rodada de cada tipo que é a das oitavas."""
    place = ((ev.get("venue") or {}).get("displayName") or "").split(", ")
    g = {"i": ev["id"], "n": tour_name(ev), "f": SPONSOR.sub("", ev["name"]), "d": ev["date"], "e": ev["endDate"], "t": cat, "s": TOURS[tid_of(ev)][3] if tid_of(ev) in TOURS else "", "c": place[-2:]}
    known = [m for m in ms if m[5] and m[6]]
    days: dict = {}
    for m in known:
        days.setdefault(br_day(m[3]), []).append(m)
    if days:
        g["y"] = {d: [len(xs), min(m[3] for m in xs), max(m[3] for m in xs), sum(m[8] != 2 for m in xs)] for d, xs in sorted(days.items())}
    won = {k: champion(f, people) for k in TOUR if (f := final_of(ms, k))}
    if won:
        g["w"] = won
    last16 = {}
    for k in TOUR:
        n = {r: sum(m[1] == k and m[2] == r for m in ms) for r in (1, 2, 3, 4)}
        r = max((r for r in n if n[r]), default=0)
        if r and n[r] <= 8 and any(m[1] == k and m[2] == 5 for m in ms):
            last16[k] = r
    if last16:
        g["o"] = last16
    old = {str(w["type"]["id"]): [m[1] if (m := re.search(r"/id/(\d+)", str(w.get("links")))) else "", w["displayName"]] for w in ev.get("previousWinners") or [] if str((w.get("type") or {}).get("id")) in ("1", "2")}
    old = {k: v for k, v in old.items() if TOUR[k] in cat}
    if old and not won:
        g["l"] = old
    return g


# ---------------------------------------------------------------- tenistas

def rankings(get_json) -> dict:
    """{id: {rk, pts, prev, ...}} dos 150 primeiros de cada circuito, e a data."""
    out, day = {}, {}
    for tour, k in (("atp", "m"), ("wta", "w")):
        r = get_json(f"{SITE}/{tour}/rankings")["rankings"][0]
        day[k] = r["update"][:10]
        for x in r["ranks"]:
            a = x["athlete"]
            out[a["id"]] = {"k": k, "name": name_of(a), "cc": flag(a), "rk": x["current"], "prev": x.get("previous") or x["current"], "pts": int(x.get("points") or 0), "age": a.get("age")}
    return {"who": out, "day": day}


def athletes(rank: dict, tours: list, people: dict) -> list:
    """Quem está no ranking ou jogou a chave principal de simples nas temporadas baixadas, mais todos os brasileiros."""
    side, wl = {i: x["k"] for i, x in rank.items()}, {}
    for ms in tours:
        for m in ms:
            for n, p in enumerate((m[5], m[6])):
                for i in filter(None, p.split("-")):
                    if m[1] in ("1", "2") or (people[i][1] == "bra" and m[1] != "6"):
                        side.setdefault(i, TOUR[m[1]])
                if m[1] in ("1", "2") and p and m[8] == 2 and m[9] >= 0 and m[10] != "wo":
                    wl.setdefault(p, [0, 0])[0 if m[9] == n else 1] += 1
    teams = {"m": [], "w": []}
    for i, k in side.items():
        r, (name, cc) = rank.get(i, {}), (rank[i]["name"], rank[i]["cc"]) if i in rank else people[i]
        w, l = wl.get(i, (0, 0))
        last = re.sub(r" (Jr|Sr|I{2,3})\.?$", "", name).split()
        t = {"id": i, "name": name, "short": f"{name[0]}. {' '.join(last[1:])}" if len(last) > 1 else name, "abbr": last[-1][:12], "cc": cc, "record": f"{w}-{l}", "logo": f"https://a.espncdn.com/i/headshots/tennis/players/full/{i}.png"}
        if i in NICK:
            t["nick"] = NICK[i]
        if r:
            t.update({"seed": r["rk"], "rk": r["rk"], "pts": r["pts"], "prev": r["prev"], "age": r["age"]})
        teams[k].append(t)
    return [{"name": n, "k": k, "teams": sorted(teams[k], key=lambda t: (t.get("rk", 999), t["name"]))} for k, n in (("m", "Masculino"), ("w", "Feminino"))]


# ---------------------------------------------------------------- temporadas passadas e confrontos

def past(get_json, saved: dict, h2h: dict, season: int) -> tuple[dict, dict]:
    """Campeões de cada torneio e os confrontos diretos. Ano fechado não é baixado de novo: só entram os que faltam."""
    pairs = h2h.get("pairs", {})
    for y in range(FIRST, season):
        if str(y) in saved:
            continue
        rows, seen = [], set()
        for ev, cat in year_of(get_json, y, season):
            people: dict = {}
            ms = main_draw(ev, cat, people)
            for i, (until, name, cc) in OLD_OWNER.items():
                if y <= until and i in people:
                    people[new := str(9000000 + int(i))] = [name, cc]
                    for m in ms:
                        m[5:7] = [new if p == i else p for p in m[5:7]]
            won = {k: champion(f, people) for k in ("1", "2") if (f := final_of(ms, k))}
            when_ = max((m[3] for m in ms if m[2] == 7), default=ev["endDate"])[:10]
            # em alguns anos a ESPN repete o torneio com outro id: mesma final, mesma semana
            fresh = {k: c for k, c in won.items() if (k, c[0], c[3], c[4], when_[:7]) not in seen}
            if won and not fresh:
                continue
            seen |= {(k, c[0], c[3], c[4], when_[:7]) for k, c in fresh.items()}
            if fresh:
                rows.append([ev["id"], tour_name(ev), when_, cat, fresh])
            for m in ms:
                if m[1] not in fresh and won or m[1] not in ("1", "2") or m[8] != 2 or m[9] < 0 or m[10] == "wo" or not (m[5] and m[6]):
                    continue
                a, b = sorted((m[5], m[6]), key=int)
                x = pairs.setdefault(f"{a}-{b}", [0, 0, []])
                w = [m[5], m[6]][m[9]]
                x[0 if w == a else 1] += 1
                x[2] = (x[2] + [[y, tour_name(ev), m[2], champion(m, people)[4], int(w)]])[-4:]
        saved = {**saved, str(y): sorted(rows + EXTRA_FINALS.get(y, []), key=lambda r: r[2])}
        h2h = {"until": y, "pairs": pairs}
    return saved, h2h


def slam_champions(saved: dict, briefs: list) -> dict:
    """Acrescenta os campeões que ainda não estão na lista. Cada linha: [ano, {ao, rg, wi, us: [nome, país, id]}]"""
    for g in briefs:
        tid, year = g["i"].split("-")
        if tid not in SLAMS:
            continue
        for kind, side in (("1", "m"), ("2", "w")):
            c = (g.get("w") or {}).get(kind)
            if not c:
                continue
            rows = saved.setdefault(side, [])
            row = next((r for r in rows if r[0] == int(year)), None)
            if not row:
                rows.append(row := [int(year), {}])
            if SLAMS[tid] in row[1]:
                continue
            row[1][SLAMS[tid]] = c[1:3][:1] + [c[2], c[0]]
            total = saved.setdefault("total", {}).setdefault(side, [])
            old = next((t for t in total if t[2] == c[0]), None)
            if old:
                old[3] += 1
            else:
                total.append([c[1], c[2], c[0], 1])
            total.sort(key=lambda t: -t[3])
    return saved


# ---------------------------------------------------------------- contrato com solo.py

def board(get_json) -> dict:
    """Partidas de hoje nos dois circuitos. O placar normal da ESPN traz a chave inteira (2 MB num Grand Slam); este, só o dia."""
    return {"events": [e for s in get_json(HEADER).get("sports", []) for lg in s.get("leagues", []) for e in lg.get("events", [])]}


def day_games(rows: list) -> list:
    """Um "jogo" por dia de torneio, de [(torneio, dia, começo, fim da última partida, faltam)]. Enquanto falta partida o dia fica "pre": a página
    já mostra o placar ao vivo, e a rotina só precisa rodar no fim do dia (e de quatro em quatro horas: due)."""
    return [{"id": f"{i}~{d}", "date": a if len(a) > 10 else f"{a}T12:00Z", "end": (when(b if len(b) > 10 else f"{b}T22:00Z") + dt.timedelta(hours=HOURS)).strftime("%Y-%m-%dT%H:%MZ"),
             "state": "pre" if left else "post", "completed": not left} for i, d, a, b, left in rows]


def games(board: dict) -> list:
    """O placar do dia, por torneio. Os WTA 125 não contam."""
    by: dict = {}
    for e in board.get("events", []):
        cat = cats(e["id"].split("-")[0], "wta" if "~l:900~" in e.get("uid", "") else "atp", 9999, 9999)
        kind = str((e.get("competitionType") or {}).get("id"))
        if cat is None or TOUR.get(kind) not in {*cat, "x"} or e.get("round") not in {*ROUNDS, 9}:
            continue
        by.setdefault((e["id"], br_day(e["date"])), []).append(e)
    return day_games([(i, d, min(e["date"] for e in es), max(e["date"] for e in es), sum(e["status"] != "post" for e in es)) for (i, d), es in by.items()])


def due(saved: dict, now: dt.datetime) -> bool:
    """Com torneio em andamento ou com a chave para sair, atualiza a cada quatro horas mesmo sem o dia ter acabado."""
    return any(when(a) - dt.timedelta(days=2) < now < when(b) for a, b in saved.get("busy", [])) and now - when(saved["updated"]) > dt.timedelta(hours=4)


def update(get_json, board: dict, now: dt.datetime, load_saved, write) -> dict:
    people: dict = {}
    load = lambda y: [(ev, cat, main_draw(ev, cat, people)) for ev, cat in year_of(get_json, y, now.year)]  # noqa: E731
    years = {y: load(y) for y in (now.year, now.year + 1)}
    begun = lambda y: any(m[8] == 2 and m[9] >= 0 for *_, ms in years[y] for m in ms)  # noqa: E731
    # a temporada só vira quando acaba a primeira partida do ano novo (que pode ser ainda em dezembro)
    season = next((y for y in (now.year + 1, now.year) if begun(y)), now.year - 1)
    if season not in years:
        years[season] = load(season)
    shown = [x for y, xs in sorted(years.items()) if y >= season for x in xs]
    briefs = [brief(ev, cat, ms, people) for ev, cat, ms in shown if ms or ev["name"]]
    current = years[season]
    done = {ev["id"]: [m for m in ms if m[5] and m[6]] for ev, _, ms in current}
    ids = {i for ms in done.values() for m in ms for p in m[5:7] for i in p.split("-")}
    write(f"matches-ten-{season}.json", {"season": season, "people": {i: people[i] for i in sorted(ids, key=int)}, "tours": {k: v for k, v in done.items() if v}})

    rank = rankings(get_json)
    confs = athletes(rank["who"], [ms for *_, ms in current], people)
    near, names, rows = {}, {}, []
    for ev, _, ms in shown:
        for m in ms:
            if m[5] and m[6] and abs(when(m[3] if len(m[3]) > 10 else f"{m[3]}T12:00Z") - now) < NEAR:
                near.setdefault(ev["id"], []).append(m)
                names.update({i: people[i] for p in m[5:7] for i in p.split("-")})
    for g in briefs:
        # partida que não terminou num dia que já passou não acontece mais ali
        rows += [(g["i"], d, a, b, left if d >= br_day(now.isoformat()) else 0) for d, (_, a, b, left) in g.get("y", {}).items() if g["i"] in near and any(br_day(m[3]) == d for m in near[g["i"]])]

    months: dict = {}
    for g in sorted(briefs, key=lambda g: g["d"]):
        d = when(g["d"]) + dt.timedelta(days=1)  # a data é a da véspera, na hora de Nova York
        months.setdefault((d.year, d.month), []).append(g)
    LAST.update({"plan": {"season": season, "weeks": [{"k": f"{y}-{m:02}", "n": f"{MONTHS[m - 1]} de {y}", "games": gs} for (y, m), gs in months.items()]}, "done": done, "people": people, "briefs": briefs, "rank": rank["who"]})

    old, h2h = past(get_json, load_saved("past-ten.json"), load_saved("h2h-ten.json"), season)
    write("past-ten.json", old)
    # só entre quem está no site: o resto não aparece em lugar nenhum
    here = {t["id"] for c in confs for t in c["teams"]}
    write("h2h-ten.json", {**h2h, "pairs": {k: v for k, v in h2h.get("pairs", {}).items() if set(k.split("-")) <= here}})
    write("champions-ten.json", slam_champions(load_saved("champions-ten.json"), briefs))
    return {"season": season, "rankDay": rank["day"], "conferences": confs, "busy": [[g["d"], g["e"]] for g in briefs if now < when(g["e"]) < now + dt.timedelta(days=25)], "near": {"people": names, "tours": near}, "games": day_games(rows)}


def schedule(get_json, saved: dict, now: dt.datetime) -> dict:
    """O calendário sai do mesmo download de update(), que roda antes."""
    return LAST.get("plan") or saved


# ---------------------------------------------------------------- destaques da página Notícias

ROUND_PT = {5: "quartas de final", 6: "semifinal", 7: "final"}
WEIGHT = {"GS": 5, "Finals": 4, "OLI": 4, "1000": 3, "500": 2, "250": 1}


def report(get_json, d: dict, prev: dict | None) -> dict:
    """Títulos, vitórias de brasileiros e zebras dos últimos sete dias com jogo."""
    briefs = {g["i"]: g for g in LAST.get("briefs", [])}
    people, rank = LAST.get("people", {}), LAST.get("rank", {})
    all_ = [(tid, m) for tid, ms in LAST.get("done", {}).items() for m in ms if m[8] == 2 and m[9] >= 0 and m[10] != "wo"]
    if not all_:
        return prev or {"label": "", "events": [], "items": [], "clinched": [], "recaps": []}
    last = when(max(m[3] for _, m in all_ if len(m[3]) > 10))
    ago = lambda days: (last - dt.timedelta(days=days)).strftime("%Y-%m-%dT%H:%MZ")  # noqa: E731
    week, month = ago(7), ago(45)
    items = []
    for tid, m in all_:
        # os títulos ficam por mais tempo: no fim do ano a última semana quase não tem jogo
        if m[3] < (month if m[2] == 7 else week) or m[1] == "6":
            continue
        g, (w, wn, cc, ln, score) = briefs[tid], champion(m, people)
        cat = g["t"].get(TOUR[m[1]], "")
        single, br = m[1] in ("1", "2"), any(people[i][1] == "bra" for i in w.split("-"))
        lost = (m[6] if m[9] == 0 else m[5])
        a, b = rank.get(w, {}).get("rk", 200), rank.get(lost, {}).get("rk", 200)
        upset = single and b <= 10 and a > b + 15
        if m[2] == 7:
            kind, title = "title", f"{wn} {'são campeões' if m[1] == '3' else 'são campeãs' if m[1] == '4' else 'conquista o título'}: {g['n']}"
        elif upset:
            kind, title = "upset", f"{wn} ({a}º) venceu {ln} ({b}º)" if a < 200 else f"{wn} venceu {ln} ({b}º)"
        elif br:
            kind, title = "br", f"{wn} {'venceu' if single else 'venceram'} {ln}"
        else:
            continue
        stage = ROUND_PT.get(m[2], "fase de grupos" if m[2] == 15 else "oitavas de final" if g.get("o", {}).get(m[1]) == m[2] else f"{m[2]}ª rodada")
        line = f"Final contra {ln} · {score}" if m[2] == 7 else f"{g['n']}, {stage} · {score}"
        rate = (3 if kind == "title" else 2) * (1 if single else .4) * (1 + WEIGHT.get(cat, 0)) + (4 if br else 0) + m[2] / 10
        items.append((rate, {"kind": "player", "id": w.split("-")[0], "name": wn, "cat": kind, "title": title, "line": line, "event": f"{tid}~{m[0]}", "game": g["n"]}))
    items.sort(key=lambda x: -x[0])
    return {"label": "Últimos resultados", "events": sorted({x["event"] for _, x in items[:10]}), "items": [x for _, x in items[:10]], "clinched": [], "recaps": []}
