"""Dados do UFC para site/data: lutadores por categoria, calendário de eventos e as lutas de cada card. Registrado em solo.py.

Aqui o "jogo" é o evento, com umas 13 lutas; em vez de times há lutadores. O ranking e os campeões são de update_ufc.py (Wikipedia):
o ranking da ESPN parou em 2021.
"""
from __future__ import annotations

import datetime as dt
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

PATH = "mma/ufc"
SITE = f"https://site.api.espn.com/apis/site/v2/sports/{PATH}"
CARD = f"https://site.web.api.espn.com/apis/common/v3/sports/{PATH}/fightcenter"
HOURS = 6  # preliminares e card principal
MAIN_HOURS = 3
NEWS_PT = True
FIRST = 1993
SETTLED = dt.timedelta(hours=36)  # depois disso o card não é baixado de novo
LAST: dict = {}  # o que update() baixou, para o calendário e o report
# id da categoria na ESPN -> chave no site, na ordem em que aparecem (NAMES; o site usa os mesmos em site/mma.js)
DIVISIONS = {"982": "hw", "990": "lhw", "972": "mw", "969": "ww", "986": "lw", "999": "fw", "970": "bw", "956": "flw", "1003": "wbw", "1007": "wflw", "1006": "wsw"}
NAMES = {"hw": "Peso-pesado", "lhw": "Meio-pesado", "mw": "Peso-médio", "ww": "Meio-médio", "lw": "Peso-leve", "fw": "Peso-pena", "bw": "Peso-galo", "flw": "Peso-mosca",
         "wbw": "Peso-galo feminino", "wflw": "Peso-mosca feminino", "wsw": "Peso-palha feminino", "cw": "Peso combinado"}
# a ESPN põe por último uma luta que passou depois da principal: evento -> um lutador da principal
MAIN = {"400253904": "Anderson Silva", "400253410": "Anderson Silva", "400251935": "Anthony Pettis"}
MONTHS = "Janeiro Fevereiro Março Abril Maio Junho Julho Agosto Setembro Outubro Novembro Dezembro".split()
STATS = {"knockDowns": "kd", "totalStrikes": "tot", "sigStrikes": "sig", "headStrikes": "head", "bodyStrikes": "body", "legStrikes": "leg", "timeInControl": "ctl", "takedowns": "td", "submissions": "sub"}


def when(iso: str) -> dt.datetime:
    return dt.datetime.fromisoformat(iso.replace("Z", "+00:00"))


def known(c: dict) -> bool:
    """Luta ainda sem adversário vem com o lutador "TBA"."""
    return not (c.get("athlete") or {}).get("displayName", "TBA").upper().endswith("TBA")


def country(ath: dict) -> str:
    """Sigla da bandeira: ".../countries/500/bra.png" -> "bra"."""
    code = ((ath.get("flag") or {}).get("href") or "").rsplit("/", 1)[-1].split(".")[0]
    return "" if code == "blank" else code


def record(summary: str | None) -> str:
    """ "37-12-0" -> "37-12"; o empate só aparece se houver."""
    return (summary or "").removesuffix("-0") if (summary or "").count("-") == 2 else summary or ""


def corners(comp: dict) -> list:
    """Na ordem do cartaz: o primeiro é o campeão ou o favorito."""
    return sorted(comp.get("competitors", []), key=lambda c: c.get("order", 9))


def is_ufc(ev: dict) -> bool:
    """A ESPN mistura o Contender Series e as semifinais do The Ultimate Fighter: essas lutas não contam como do UFC."""
    return bool(ev.get("competitions")) and not re.search(r"Contender Series|Ultimate Fighter .*Semifinal", ev["name"])


def years(get_json, *which: int) -> dict:
    return {y: [e for e in get_json(f"{SITE}/scoreboard?dates={y}&limit=1000").get("events", []) if is_ufc(e)] for y in which}


def norm(s: str) -> str:
    return re.sub(r"[^a-z ]", "", unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower())


def main_fight(ev: dict) -> dict:
    """A luta principal é a última; em alguns eventos antigos sobra uma cancelada depois dela, e aí vale a que dá nome ao evento."""
    title, full = norm(ev["name"].split(":", 1)[-1]).split(), [c for c in ev["competitions"] if len(c.get("competitors", [])) == 2 and all(known(x) for x in c["competitors"])]
    named = [c for c in full if all(set(norm(x["athlete"]["displayName"]).split()) & set(title) for x in c["competitors"])]
    fixed = [c for c in full if any(x["athlete"]["displayName"] == MAIN.get(ev["id"]) for x in c["competitors"])]
    return (fixed or named or full or ev["competitions"])[-1]


def main_card(ev: dict) -> str:
    """Horário do card principal: o da última luta."""
    return ev["competitions"][-1]["date"]


def brief(ev: dict) -> dict:
    """Evento resumido: "f" é a luta principal, "p" os ids de todos os lutadores do card."""
    comps, kind = ev["competitions"], ev["status"]["type"]
    last = main_fight(ev)
    place = ((last.get("venue") or (ev.get("venues") or [{}])[0]) or {})
    adr, br = place.get("address") or {}, when(ev["date"]) - dt.timedelta(hours=3)
    g = {"i": ev["id"], "d": ev["date"], "m": main_card(ev), "n": ev["name"], "v": place.get("fullName") or "", "c": ", ".join(x for x in (adr.get("city"), adr.get("state") or adr.get("country")) if x),
         "w": f"{MONTHS[br.month - 1]} de {br.year}", "st": kind["state"], "q": len(comps),
         "f": [[c["id"], c["athlete"]["displayName"], country(c["athlete"])] for c in corners(last) if known(c)],
         "p": [c["id"] for x in comps for c in corners(x) if known(c)]}
    if kind["name"] in ("STATUS_POSTPONED", "STATUS_CANCELED"):
        g["x"] = "Adiado" if kind["name"] == "STATUS_POSTPONED" else "Cancelado"
    win = next((i for i, c in enumerate(corners(last)) if c.get("winner")), None)
    if win is not None:
        g["o"] = win
    tv = next((n for b in last.get("broadcasts") or [] for n in b.get("names", [])), None)
    if tv and kind["state"] != "post":
        g["b"] = tv
    return g


def value(s: dict):
    """ "7/10" -> [7, 10]; "1:05" (tempo de controle) -> 65 segundos; o resto, número."""
    text = str(s.get("displayValue") or "0")
    if "/" in text:
        return [int(float(x or 0)) for x in text.split("/")]
    return int(float(s.get("value") or 0))


def fighter(c: dict) -> dict:
    a = c["athlete"]
    out = {"id": c["id"], "n": a["displayName"], "s": a.get("shortName") or a["displayName"], "c": country(a), "r": record(c.get("displayRecord")), "age": a.get("age"),
           "h": a.get("displayHeight"), "w": a.get("displayWeight"), "reach": a.get("displayReach"), "st": (a.get("stance") or {}).get("text")}
    if c.get("winner"):
        out["win"] = 1
    odds = next((v.get("odds") for o in (c.get("bets") or {}).get("odds", []) if o.get("type") == "moneyline" for v in o.get("values", [])), None)
    if odds:
        out["ml"] = odds
    stats = {STATS[s["name"]]: value(s) for s in c.get("stats") or [] if s.get("name") in STATS}
    if stats:
        out["x"] = stats
    return {k: v for k, v in out.items() if v not in (None, "")}


def card(d: dict) -> list:
    """Lutas de um evento, da principal para a primeira. É o mesmo formato que ufcCard(), em site/mma.js, monta com a resposta ao vivo."""
    out = []
    for seg, part in d.get("cards", {}).items():
        for m in part.get("competitions", []):
            st, note = m["status"], m.get("note") or ""
            res = st.get("result") or {}
            f = {"id": m["id"], "seg": seg, "d": m["date"].replace(":00.000+00:00", "Z"), "k": DIVISIONS.get((m.get("type") or {}).get("id"), "cw"), "state": st["type"]["state"], "name": st["type"]["name"],
                 "f": [fighter(c) if known(c) else {} for c in corners(m)]}
            if "Title Fight" in note:
                f["title"] = 1
            if "Main Event" in note:
                f["main"] = 1
            if st["type"]["state"] != "pre":
                f.update({"p": st.get("period") or 0, "t": st.get("displayClock") or ""})
            if res.get("name"):
                f.update({"res": res["name"], **({"how": res["displayDescription"]} if res.get("displayDescription") else {})})
            out.append(f)
    return out


def ended(ev: dict) -> bool:
    """Cinco eventos dos anos 90 ficaram "a realizar" na ESPN, com todas as lutas encerradas."""
    kind = ev["status"]["type"]
    return bool(kind.get("completed")) and kind["state"] == "post" or kind["name"] == "STATUS_SCHEDULED" and all(((c.get("status") or {}).get("type") or {}).get("name") == "STATUS_FINAL" for c in ev["competitions"])


def nicknames(get_json, people: dict, saved: dict) -> None:
    """O apelido, para a busca ("Poatan"), só vem na página de cada lutador: baixa uma vez e guarda, mesmo vazio."""
    had = {t["id"]: t["nick"] for c in saved.get("conferences", []) for t in c["teams"] if "nick" in t}
    def one(i):
        try:
            return i, (get_json(f"{CARD.removesuffix('/fightcenter')}/athletes/{i}").get("athlete") or {}).get("nickname") or ""
        except (RuntimeError, KeyError):
            return i, None  # tenta de novo na próxima
    with ThreadPoolExecutor(max_workers=6) as pool:
        had.update({i: n for i, n in pool.map(one, [i for i in people if i not in had]) if n is not None})
    for i, p in people.items():
        if i in had:
            p["nick"] = had[i]


def season_of(events: list, now: dt.datetime) -> int:
    """A ESPN vira o ano assim que acaba o último evento: aqui só vira quando o primeiro do ano novo termina."""
    done = [when(e["date"]).year for e in events if e["status"]["type"]["state"] == "post"]
    return max(done, default=now.year)


def update(get_json, board: dict, now: dt.datetime, load_saved, write) -> dict:
    """data/ufc.json, com os lutadores e os eventos perto de hoje; guarda também as lutas da temporada e os eventos dos anos passados."""
    saved_cards, ranking = load_saved("cards-ufc.json"), load_saved("rankings-ufc.json")
    ranked = {x["id"]: k for k, xs in ranking.get("ranks", {}).items() if k in NAMES for x in xs if x.get("id")}  # o ranking vale mais que a última luta
    by_year = years(get_json, now.year - 1, now.year, now.year + 1)
    events = sorted((e for es in by_year.values() for e in es), key=lambda e: e["date"])
    season = season_of(events, now)
    shown = [e for e in events if when(e["date"]).year >= season]

    # lutadores: quem lutou no último ano e pouco ou tem luta marcada
    people, div = {}, {}
    for e in events:
        for m in e["competitions"]:
            for c in corners(m):
                if not known(c):
                    continue
                a = c["athlete"]
                people[c["id"]] = {"id": c["id"], "name": a["displayName"], "short": a.get("shortName") or a["displayName"], "abbr": re.sub(r" (Jr|Sr|I{2,3})\.?$", "", a["displayName"]).split()[-1][:12], "cc": country(a),
                                   "record": record((c.get("records") or [{}])[0].get("summary")), "logo": f"https://a.espncdn.com/i/headshots/mma/players/full/{c['id']}.png"}
                k = DIVISIONS.get(m["type"]["id"])
                if k:
                    div[c["id"]] = k
    nicknames(get_json, people, load_saved("ufc.json"))
    div.update({i: k for i, k in ranked.items() if i in people})
    confs = [{"name": NAMES[k], "k": k, "teams": sorted((p for i, p in people.items() if div.get(i) == k), key=lambda p: p["name"])} for k in DIVISIONS.values()]
    lost = [p for i, p in people.items() if i not in div]
    if lost:  # só lutou em peso combinado
        confs.append({"name": NAMES["cw"], "k": "cw", "teams": lost})

    old = saved_cards.get("events", {}) if saved_cards.get("season") == season else {}
    def one(e):
        prev = old.get(e["id"])
        if prev and now - when(main_card(e)) > SETTLED and all(f["state"] == "post" for f in prev):
            return e["id"], prev
        try:
            return e["id"], card(get_json(f"{CARD}/{e['id']}"))
        except (RuntimeError, KeyError) as err:
            print(f"UFC {e['id']}: {err}")
            return e["id"], prev or []
    with ThreadPoolExecutor(max_workers=6) as pool:
        cards = {i: c for i, c in pool.map(one, shown) if c}

    briefs = [brief(e) for e in shown]
    months = {}
    for g in briefs:
        months.setdefault(g.pop("w"), []).append(g)
    LAST.update({"plan": {"season": season, "weeks": [{"k": g[0]["d"][:7], "n": n, "games": g} for n, g in months.items()]}, "cards": cards})
    write("cards-ufc.json", {"season": season, "events": cards})
    write("past-ufc.json", past(get_json, load_saved("past-ufc.json"), season))
    return {"season": season, "conferences": confs, "games": [g for g in games({"events": shown}) if abs(when(g["date"]) - now) < dt.timedelta(days=4)]}


def games(board: dict) -> list:
    return [{"id": ev["id"], "date": ev["date"], "end": (when(main_card(ev)) + dt.timedelta(hours=MAIN_HOURS)).strftime("%Y-%m-%dT%H:%MZ"),
             "state": ev["status"]["type"]["state"], "completed": bool(ev["status"]["type"].get("completed"))} for ev in board.get("events", []) if is_ufc(ev)]


def schedule(get_json, saved: dict, now: dt.datetime) -> dict:
    """O calendário sai do mesmo download de update(), que roda antes."""
    return LAST.get("plan") or saved


ABROAD = [(r"NSW|VIC", "Australia/Sydney"), (r"QLD", "Australia/Brisbane"), (r"SA", "Australia/Adelaide"), (r"Perth, WA", "Australia/Perth"), (r"New Zealand", "Pacific/Auckland"), (r"Japan", "Asia/Tokyo"),
          (r"Singapore", "Asia/Singapore"), (r"United Arab Emirates", "Asia/Dubai")]

# a hora da ESPN está errada e leva ao dia vizinho (conferido na lista de eventos da Wikipedia)
DAYS = {"400252266": "2010-04-10", "400513115": "2014-01-04", "400551477": "2014-06-28", "400543518": "2014-09-20", "400944285": "2017-06-17", "401025730": "2018-06-23", "401053588": "2018-12-02"}


def local_day(event: str, date: str, city: str) -> str:
    """Dia do evento no lugar, ao meio-dia de Brasília: em UTC ou no nosso horário, a noite nos Estados Unidos já é o dia seguinte.
    Antes de 2010 a ESPN põe a noite americana em todos, até nos do Japão."""
    zone = next((z for r, z in ABROAD if re.search(rf"(^|, )({r})$", city)), None) if date >= "2010" else None
    return f"{DAYS.get(event) or when(date).astimezone(ZoneInfo(zone or 'America/New_York')).date()}T15:00Z"


def past(get_json, saved: dict, season: int) -> dict:
    """Eventos dos anos anteriores, só com a luta principal. Ano fechado não é baixado de novo."""
    out = {}
    for y in range(FIRST, season):
        out[str(y)] = saved.get(str(y)) or [{**{k: v for k, v in b.items() if k in ("i", "d", "n", "c", "f", "o")}, "d": local_day(b["i"], b["d"], b["c"])}
                                             for b in map(brief, (e for e in years(get_json, y)[y] if ended(e)))]
    return out


# ---------------------------------------------------------------- destaques da página Notícias

WINS = {"kotko": ("nocauteou", "ko"), "tko": ("nocauteou", "ko"), "submission": ("finalizou", "sub")}


def report(get_json, d: dict, prev: dict | None) -> dict:
    """Os resultados que mais importam do último evento: cinturão, luta principal e quem decidiu mais cedo."""
    done = [g for w in LAST.get("plan", {}).get("weeks", []) for g in w["games"] if g["st"] == "post" and not g.get("x") and LAST["cards"].get(g["i"])]
    if not done:
        return prev or {"label": "", "events": [], "items": [], "clinched": [], "recaps": []}
    ev = max(done, key=lambda g: g["d"])
    def weight(f):
        early = f.get("res", "").split("---")[0] in WINS
        return (bool(f.get("title")), bool(f.get("main")), f["seg"] == "main" and early, early, f["seg"] == "main", -(f.get("p") or 9))
    items = []
    for f in sorted((f for f in LAST["cards"][ev["i"]] if any(x.get("win") for x in f["f"])), key=weight, reverse=True)[:10]:
        w, l = sorted(f["f"], key=lambda x: not x.get("win"))
        verb, cat = WINS.get(f.get("res", "").split("---")[0], ("venceu", "dec"))
        line = f"{NAMES[f['k']]}{' · disputa de cinturão' if f.get('title') else ''} · {f.get('p')}º round, {f.get('t')}" if cat != "dec" else f"{NAMES[f['k']]}{' · disputa de cinturão' if f.get('title') else ''} · decisão dos juízes"
        items.append({"kind": "player", "id": w["id"], "name": w["n"], "cat": cat, "title": f"{w['n']} {verb} {l['n']}", "line": line, "event": ev["i"], "game": ev["n"]})
    return {"label": ev["n"], "events": [ev["i"]], "items": items, "clinched": [], "recaps": []}
