#!/usr/bin/env python3
"""Odds das casas de apostas antes dos jogos. Grava site/data/odds.json, de duas fontes, cada uma com a sua chave (segredos do repositório):

- The Odds API (ODDS_API_KEY, 500 consultas por mês): cada consulta traz uma liga com até 10 casas (BOOKS). Uma por dia em cada liga e
  outra antes dos jogos, se sobrar limite. As listas de esportes e de jogos são de graça e evitam gastar com liga sem jogo perto.
- OddsPapi (ODDSPAPI_KEY, 250 por mês): as casas que os brasileiros mais usam (PAPI_BOOKS). Cada consulta traz uma casa em até 5 ligas,
  uma vez por dia; com o limite apertado, as últimas da lista ficam de fora. Dela vêm também os outros tipos de aposta (extras), sem gastar mais.

Sem as chaves, o site mostra só as odds que a ESPN traz.
"""
import calendar
import datetime as dt
import difflib
import json
import os
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "data")
OUT = os.path.join(DATA, "odds.json")
API = "https://api.the-odds-api.com/v4/sports"
# até 10 casas contam como uma região só, sem as que só existem nos EUA; os nomes que aparecem no site ficam em BET_BOOKS (site/odds.js)
BOOKS = ["betmgm", "pinnacle", "betano_uk", "betfair_sb_uk", "betsson", "onexbet", "williamhill", "sport888"]
SPORTS = {"americanfootball_nfl": "nfl", "americanfootball_ncaaf": "cfb", "basketball_nba": "nba", "soccer_epl": "eng", "soccer_brazil_campeonato": "bra",
          "soccer_brazil_serie_b": "brb", "soccer_conmebol_copa_libertadores": "lib", "soccer_conmebol_copa_sudamericana": "sul", "soccer_uefa_champs_league": "ucl", "mma_mixed_martial_arts": "ufc"}
SOLO = ("ufc", "ten")  # sem jogo entre dois times: o site acha pelo nome dos dois
HOUR, DAY = 3600, 86400
PAPI = "https://api.oddspapi.io/v4"
PAPI_BOOKS = ["bet365", "sportingbet", "kto", "estrelabet"]  # em ordem de importância
# em ordem de importância, porque só cabem 10 torneios por dia no limite. UFC e tênis têm um torneio por evento e entram antes dos PAPI_LAST
PAPI_LEAGUES = {"nfl": 31, "cfb": 27653, "nba": 132, "eng": 17, "ucl": 7, "bra": 325, "lib": 384, "cdb": 373, "pau": 372, "brb": 390, "sul": 480}
PAPI_LAST = {"car": 92, "gau": 377, "min": 379}
PAPI_PHASE = {"cfb": ((12, 1), 27625), "lib": ((2, 3), 53382), "sul": ((2, 3), 53384)}  # nestes meses o torneio é outro: bowls e playoff, fase prévia
WINNER = {10: 101, 11: 111, 12: 121, 14: 141, 20: 201}  # esporte deles -> mercado de quem vence; os resultados são m e m+1 (futebol: m, empate m+1, m+2)

# {esporte deles: {tipo: {mercado: linha}}}; cada linha ("mais de 2,5", "mais de 3") é um mercado, com resultados m, m+1...
# h = handicap [linha do mandante, mandante, visitante]; t = total e c = escanteios [linha, mais, menos]; b = ambos marcam [sim, não]; d = dupla chance [1X, 12, X2]
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "odds_markets.json")) as _f:
    MARKETS = json.load(_f)


def league(key):
    return "ten" if re.match(r"tennis_(atp|wta)_", key) else SPORTS.get(key)


def call(path, **params):
    """(resposta, consultas que restam). A chave vai no endereço, por isso o erro nunca mostra o endereço."""
    url = f"{API}{path}?{urllib.parse.urlencode({'apiKey': os.environ['ODDS_API_KEY'].strip(), **params})}"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "sport-stats"}), timeout=30) as r:
            left = r.headers.get("x-requests-remaining")
            return json.load(r), int(float(left)) if left else None
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code} em {path or '/'}") from None
    except (OSError, ValueError) as e:
        raise RuntimeError(f"{type(e).__name__} em {path or '/'}") from None


def stamp(iso):
    return dt.datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp()


# o que não distingue um clube: siglas do nome oficial e estado ("CR Flamengo RJ")
NOISE = set("fc cf ac sc fk afc club de the cr ec se ca aa cs cn fr fe fb ser acd ae "
            "al am ap ba ce df es go ma mg ms mt pa pb pe pi pr rj rn ro rr rs sp to".split())


def words(name):
    s = unicodedata.normalize("NFKD", name.replace("ø", "o").replace("ı", "i")).encode("ascii", "ignore").decode().lower()
    return [w for w in re.findall(r"[a-z0-9]+", s) if w not in NOISE]


def alike(a, b):
    a, b = words(a), words(b)
    if not a or not b:
        return 0
    part = 0.8 if set(a) <= set(b) or set(b) <= set(a) else 0  # "Portuguesa" e "Associacao Portuguesa de Desportos"
    return max(part, 2 * len(set(a) & set(b)) / (len(set(a)) + len(set(b))), 0.9 * difflib.SequenceMatcher(None, "".join(a), "".join(b)).ratio())


def find(ev, games, teams):
    """Jogo da ESPN que corresponde ao da API, pelo horário e pelos nomes; diz também se o mando está trocado."""
    at, best = stamp(ev["commence_time"]), (0, None, False)
    for g in games:
        if abs(g["at"] - at) > 12 * HOUR or any(t not in teams for t in g["t"]):
            continue
        away, home = (teams[t][1] for t in g["t"])
        for swap, pair in ((False, (home, away)), (True, (away, home))):
            s = alike(ev["home_team"], pair[0]), alike(ev["away_team"], pair[1])
            if max(s) >= 0.75 and sum(s) >= 1 and sum(s) > best[0]:
                best = (sum(s), g, swap)
    return best[1:]


def prices(ev):
    """{casa: [mandante, visitante, empate]}, no formato americano."""
    out = {}
    for b in ev.get("bookmakers", []):
        m = next((m for m in b["markets"] if m["key"] == "h2h"), None)
        p = {o["name"]: o["price"] for o in m["outcomes"]} if m else {}
        if ev["home_team"] in p and ev["away_team"] in p:
            out[b["key"]] = [p[ev["home_team"]], p[ev["away_team"]], *([p["Draw"]] if "Draw" in p else [])]
    return out


def schedule(lg):
    with open(os.path.join(DATA, f"schedule-{lg}.json")) as f:
        s = json.load(f)
    parts = [(s["teams"], [g for w in s["weeks"] for g in w["games"]])]
    if s.get("next"):
        parts.append((s["next"]["teams"], s["next"]["games"]))
    return [{"i": g["i"], "t": g["t"], "at": stamp(g["d"])} for _, gs in parts for g in gs if g["st"] == "pre"], {k: v for t, _ in parts for k, v in t.items()}


def update_main(data, now, days):
    seen, games, duels = data["seen"], data["games"], data["duels"]
    sports, left = call("/")
    changed = False
    for key in sorted(s["key"] for s in sports if s.get("active") and league(s["key"])):
        lg, age = league(key), now - seen.get(key, 0)
        if age < 6 * HOUR:
            continue
        try:
            starts = [stamp(e["commence_time"]) - now for e in call(f"/{key}/events")[0]]
            ahead = min((s for s in starts if s > 0), default=None)
            if ahead is None or ahead > (10 if lg == "ufc" else 3) * DAY:
                continue
            # a segunda consulta do dia, perto dos jogos, só com folga para uma por dia em cada liga até o fim do mês
            if left is not None and left < 3 or age < 20 * HOUR and (ahead > 4 * HOUR or left is None or left < days * 10):
                continue
            found, left = call(f"/{key}/odds", bookmakers=",".join(BOOKS), markets="h2h", oddsFormat="american")
        except RuntimeError as e:
            print(f"{key}: {e}")
            continue
        seen[key], changed, lost = int(now), True, []
        rows = [(ev, o) for ev in found if (o := prices(ev))]
        if lg in SOLO:
            duels[lg] = [x for x in duels.get(lg, []) if x["k"] != key] + [duel(key, ev, o, now) for ev, o in rows]
        else:
            lost = put(games, lg, rows, "u", "o", now)
        print(f"{key}: {len(rows)} jogos, restam {left} consultas" + (f"; sem par na ESPN: {', '.join(lost)}" if lost else ""))
    return changed


def duel(key, ev, o, now):
    return {"k": key, "d": ev["commence_time"], "n": [ev["home_team"], ev["away_team"]], "u": int(now), "o": o}


def put(games, lg, rows, when, where, now):
    """Guarda as odds no jogo da ESPN; "u" e "o" são da The Odds API, "v", "p" e "m" (outros tipos de aposta) da OddsPapi. Devolve os jogos sem par."""
    plan, teams = schedule(lg)
    lost = []
    for ev, o, *more in rows:
        g, swap = find(ev, plan, teams)
        if not g:
            lost.append(f"{ev['away_team']} @ {ev['home_team']}")
            continue
        x = games.setdefault(f"{lg}:{g['i']}", {})
        x["d"], x[when] = ev["commence_time"], int(now)
        x[where] = {**(x.get(where, {}) if where == "p" else {}), **({b: [p[1], p[0], *p[2:]] for b, p in o.items()} if swap else o)}
        if more:
            x["m"] = {**x.get("m", {}), **{b: flip(m) if swap else m for b, m in more[0].items()}}
    return lost


# ------------------------------------------------------------------ OddsPapi
def papi(path, **params):
    time.sleep(1.1)  # o limite deles é por segundo
    url = f"{PAPI}/{path}?{urllib.parse.urlencode({**params, 'apiKey': os.environ['ODDSPAPI_KEY'].strip()})}"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "sport-stats"}), timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code} em {path}") from None
    except (OSError, ValueError) as e:
        raise RuntimeError(f"{type(e).__name__} em {path}") from None


def near(lg, now):
    """Eventos da liga que começam nos próximos dias (torneio de tênis: também os que estão em andamento)."""
    path = os.path.join(DATA, f"schedule-{lg}.json")
    if not os.path.exists(path):  # liga que ainda não entrou no site
        return []
    with open(path) as f:
        s = json.load(f)
    gs = [g for w in s["weeks"] for g in w["games"]] + (s.get("next") or {}).get("games", [])
    return [g for g in gs if g.get("st") != "post" and now - (0 if lg != "ten" else 14 * DAY) < stamp(g["d"]) < now + (10 if lg == "ufc" else 3) * DAY
            and (lg != "ten" or stamp(g["e"]) > now)]


def tournaments(data, sport, now, days):
    """Torneios do esporte com jogo marcado; a lista gasta uma consulta, por isso fica guardada por alguns dias."""
    old = data["tours"].get(str(sport), {})
    if now - old.get("u", 0) > days * DAY:
        found = [[t["tournamentId"], t["categoryName"], t["tournamentName"]] for t in papi("tournaments", sportId=sport)
                 if t["categoryName"] in ("UFC", "ATP", "WTA") and (t.get("upcomingFixtures") or t.get("futureFixtures")) and "Doubles" not in t["tournamentName"]]
        old = data["tours"][str(sport)] = {"u": int(now), "t": found}
    return old["t"]


def papi_leagues(data, now):
    """{torneio da OddsPapi: liga do site}, só do que tem jogo perto, no máximo 10."""
    out, month = {}, dt.datetime.now(dt.timezone.utc).month
    for lg, tid in PAPI_LEAGUES.items():
        if near(lg, now):
            months, other = PAPI_PHASE.get(lg, ((), tid))
            out[other if month in months else tid] = lg
    if fights := near("ufc", now):
        ts = tournaments(data, 20, now, 7)
        out.update({max(ts, key=lambda t: alike(t[2], g["n"]))[0]: "ufc" for g in fights[:2] if ts})
    if near("ten", now):
        out.update({t[0]: "ten" for t in tournaments(data, 12, now, 3)})
    out.update({tid: lg for lg, tid in PAPI_LAST.items() if near(lg, now)})
    return dict(list(out.items())[:10])


def american(market):
    """{resultado: odd americana} de um mercado, só do que está aberto."""
    return {int(k): int(p["priceAmerican"]) for k, o in market.get("outcomes", {}).items() for p in o["players"].values() if p.get("active", True) and p.get("priceAmerican")}


def extras(sport, markets, lines):
    """{tipo: odds} de uma casa. A linha é a mesma da primeira casa (lines), para dar para comparar; sem ela, a principal da casa,
    e, se ela não marca a principal, a mais equilibrada. No total de gols, 2,5, que é a que todas têm."""
    out = {}
    for kind, ids in MARKETS.get(str(sport), {}).items():
        want, found = 2.5 if sport == 10 and kind == "t" else lines.get(kind), []
        for m in ids.keys() & markets.keys():
            if not markets[m].get("marketActive", True):
                continue
            price = american(markets[m])
            pick = [price.get(int(m) + i) for i in range(3 if kind == "d" else 2)]
            if None in pick:
                continue
            main = any(p.get("mainLine") for o in markets[m]["outcomes"].values() for p in o["players"].values())
            over, under = (abs(p) / (abs(p) + 100) if p < 0 else 100 / (p + 100) for p in pick[:2])
            found.append((ids[m] != want, not main, abs(over - under), ids[m], pick))
        if found:
            *_, line, pick = min(found)
            out[kind] = pick if kind in "bd" else [line, *pick]
            lines.setdefault(kind, line)
    return out


def flip(kinds):
    """As mesmas odds com o mando trocado."""
    turn = {"h": lambda p: [-p[0], p[2], p[1]], "d": lambda p: [p[2], p[1], p[0]]}
    return {k: turn.get(k, list)(p) for k, p in kinds.items()}


def person(name):
    return " ".join(reversed(name.split(", ", 1)))  # "Brady, Sean"


def update_papi(data, now, days):
    if now - data["seen"].get("papi", 0) < 20 * HOUR:
        return False
    plan = papi("account")["subscriptions"][0]  # de graça
    left = plan["request_limit"] - plan["request_count"]
    if left < 5:
        print("OddsPapi: limite do mês no fim")
        return False
    tours = papi_leagues(data, now)
    if not tours:
        return False
    ids = list(tours)
    groups = [ids[i:i + 5] for i in range(0, len(ids), 5)]
    rows, done = {}, []
    for n, book in enumerate(PAPI_BOOKS, 1):
        if left < len(groups) or n > 2 and n * len(groups) > left / days + 1:
            break
        for group in groups:
            left -= 1
            try:
                found = papi("odds-by-tournaments", bookmaker=book, tournamentIds=",".join(map(str, group)), verbosity=3)
            except RuntimeError as e:
                print(f"OddsPapi {book}: {e}")
                continue
            done.append(book)
            for f in found:
                b, m = (f.get("bookmakerOdds") or {}).get(book) or {}, WINNER.get(f["sportId"])
                lg, x = tours.get(f["tournamentId"]), (b.get("markets") or {}).get(str(m)) or {}
                if f["statusId"] != 0 or not lg or not x.get("marketActive", True) or b.get("suspended"):
                    continue
                price = american(x)
                pick = [price.get(m + i) for i in ((0, 2, 1) if f["sportId"] == 10 else (0, 1))]
                if None in pick:
                    continue
                ev = rows.setdefault(f["fixtureId"], (lg, {"commence_time": f["startTime"].replace(".000Z", "Z"), "home_team": person(f["participant1Name"]), "away_team": person(f["participant2Name"])}, {}, {}, {}))
                ev[2][book], ev[3][book] = pick, extras(f["sportId"], b["markets"], ev[4])
    data["seen"]["papi"] = int(now)  # também quando nada veio: sem odds publicadas eles respondem 404, e tentar a cada 30 minutos gastaria o limite
    if not done:
        return True
    lost = []
    for lg in dict.fromkeys(tours.values()):
        mine = [(ev, o, m) for l, ev, o, m, _ in rows.values() if l == lg]
        if lg in SOLO:
            data["duels"][lg] = [x for x in data["duels"].get(lg, []) if x["k"] != "papi"] + [{**duel("papi", ev, o, now), "m": m} for ev, o, m in mine]
        else:
            lost += put(data["games"], lg, mine, "v", "p", now)
    print(f"OddsPapi: {', '.join(dict.fromkeys(done))} em {len(rows)} jogos, restam {left} consultas" + (f"; sem par na ESPN: {', '.join(lost)}" if lost else ""))
    return True


def main():
    try:
        with open(OUT) as f:
            data = json.load(f)
    except (OSError, ValueError):
        data = {}
    for k in ("seen", "games", "duels", "tours"):
        data.setdefault(k, {})
    now, today = time.time(), dt.datetime.now(dt.timezone.utc)
    days = calendar.monthrange(today.year, today.month)[1] - today.day + 1
    changed = False
    for key, update in (("ODDS_API_KEY", update_main), ("ODDSPAPI_KEY", update_papi)):
        if not os.environ.get(key, "").strip():
            print(f"sem {key}")
            continue
        try:
            changed = update(data, now, days) or changed
        except (RuntimeError, KeyError, IndexError, TypeError) as e:  # uma fonte fora do ar ou com resposta diferente não derruba a outra
            print(f"{update.__name__}: {type(e).__name__} {e}")
    if not changed:
        print("odds em dia, nada a fazer")
        return
    fresh = lambda x: stamp(x["d"]) > now - 3 * HOUR
    data["games"] = {k: g for k, g in data["games"].items() if fresh(g)}
    data["duels"] = {lg: [x for x in xs if fresh(x)] for lg, xs in data["duels"].items()}
    with open(OUT, "w") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
