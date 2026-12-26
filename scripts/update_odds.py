#!/usr/bin/env python3
"""Odds de várias casas de apostas (The Odds API, plano grátis: 500 consultas por mês). Grava site/data/odds.json.

Precisa da variável ODDS_API_KEY (segredo do repositório); sem ela não faz nada, e o site mostra só as odds que a ESPN traz.
Cada consulta traz uma liga inteira, com até 10 casas (BOOKS), e gasta 1 do limite. As listas de esportes e de jogos são de graça:
servem para só gastar com liga que tem jogo perto. Cada liga é atualizada uma vez por dia e de novo antes dos jogos, se sobrar limite.
"""
import calendar
import datetime as dt
import difflib
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "data")
OUT = os.path.join(DATA, "odds.json")
API = "https://api.the-odds-api.com/v4/sports"
# até 10 casas contam como uma região só; os nomes que aparecem no site ficam em BET_BOOKS (site/odds.js)
BOOKS = ["draftkings", "fanduel", "betmgm", "pinnacle", "betano_uk", "betfair_sb_uk", "betsson", "onexbet", "williamhill", "sport888"]
SPORTS = {"americanfootball_nfl": "nfl", "americanfootball_ncaaf": "cfb", "basketball_nba": "nba", "soccer_epl": "eng", "soccer_brazil_campeonato": "bra",
          "soccer_conmebol_copa_libertadores": "lib", "soccer_uefa_champs_league": "ucl", "mma_mixed_martial_arts": "ufc"}
SOLO = ("ufc", "ten")  # sem jogo entre dois times: o site acha pelo nome dos dois
HOUR = 3600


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


def words(name):
    s = unicodedata.normalize("NFKD", name.replace("ø", "o").replace("ı", "i")).encode("ascii", "ignore").decode().lower()
    return [w for w in re.findall(r"[a-z0-9]+", s) if w not in ("fc", "cf", "ac", "sc", "fk", "afc", "club", "de", "the")]


def alike(a, b):
    a, b = words(a), words(b)
    if not a or not b:
        return 0
    return max(2 * len(set(a) & set(b)) / (len(set(a)) + len(set(b))), 0.9 * difflib.SequenceMatcher(None, "".join(a), "".join(b)).ratio())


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


def main():
    if not os.environ.get("ODDS_API_KEY", "").strip():
        print("sem ODDS_API_KEY: ficam só as odds da ESPN")
        return
    try:
        with open(OUT) as f:
            old = json.load(f)
    except (OSError, ValueError):
        old = {}
    seen, games, duels = old.get("seen", {}), old.get("games", {}), old.get("duels", {})
    now = time.time()
    today = dt.datetime.now(dt.timezone.utc)
    days = calendar.monthrange(today.year, today.month)[1] - today.day + 1
    sports, left = call("/")
    changed = False
    for key in sorted(s["key"] for s in sports if s.get("active") and league(s["key"])):
        lg, age = league(key), now - seen.get(key, 0)
        if age < 6 * HOUR:
            continue
        try:
            starts = [stamp(e["commence_time"]) - now for e in call(f"/{key}/events")[0]]
            ahead = min((s for s in starts if s > 0), default=None)
            if ahead is None or ahead > (10 if lg == "ufc" else 3) * 24 * HOUR:
                continue
            # a segunda consulta do dia, perto dos jogos, só com folga para uma por dia em cada liga até o fim do mês
            if left is not None and left < 3 or age < 20 * HOUR and (ahead > 4 * HOUR or left is None or left < days * 10):
                continue
            found, left = call(f"/{key}/odds", bookmakers=",".join(BOOKS), markets="h2h", oddsFormat="american")
        except RuntimeError as e:
            print(f"{key}: {e}")
            continue
        seen[key], changed, lost = int(now), True, []
        if lg in SOLO:
            duels[lg] = [x for x in duels.get(lg, []) if x["k"] != key] + [
                {"k": key, "d": ev["commence_time"], "n": [ev["home_team"], ev["away_team"]], "u": int(now), "o": o} for ev in found if (o := prices(ev))]
        else:
            plan, teams = schedule(lg)
            for ev in found:
                o = prices(ev)
                g, swap = find(ev, plan, teams) if o else (None, False)
                if g:
                    games[f"{lg}:{g['i']}"] = {"d": ev["commence_time"], "u": int(now), "o": {b: [p[1], p[0], *p[2:]] for b, p in o.items()} if swap else o}
                elif o:
                    lost.append(f"{ev['away_team']} @ {ev['home_team']}")
        print(f"{key}: {len(found)} jogos, restam {left} consultas" + (f"; sem par na ESPN: {', '.join(lost)}" if lost else ""))
    if not changed:
        print("odds em dia, nada a fazer")
        return
    fresh = lambda x: stamp(x["d"]) > now - 3 * HOUR
    out = {"seen": seen, "games": {k: g for k, g in games.items() if fresh(g)}, "duels": {lg: [x for x in xs if fresh(x)] for lg, xs in duels.items()}}
    with open(OUT, "w") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as e:
        sys.exit(f"odds: {e}")
