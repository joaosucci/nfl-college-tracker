"""Busca de jogadores da ESPN: acha o id de quem não está nos elencos que o site já tem."""
import re
import unicodedata
import urllib.parse

from update_depth import get

URL = "https://site.web.api.espn.com/apis/search/v2?type=player&limit=20&query="

LEAGUE_IDS = {28: "nfl", 23: "cfb", 46: "nba"}


def key(name):
    """Igual ao txKey do site/transactions.js: sem acento, pontuação nem sufixo (Jr., III)."""
    s = unicodedata.normalize("NFD", name or "")
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    s = re.sub(r"[^a-z0-9 ]", "", s.replace("-", " ")).strip()
    return re.sub(r"\s+", " ", re.sub(r"\s(jr|sr|ii|iii|iv|v)$", "", s))


def players(name):
    """[(id, liga "nfl"/"cfb"/"nba"/"mma", nome, time)] ou None se a busca falhou."""
    d = get(URL + urllib.parse.quote(name))
    if d is None:
        return None
    out = []
    for r in d.get("results") or []:
        for c in r.get("contents") or []:
            uid = c.get("uid") or ""
            lg = "mma" if uid.startswith("s:3301~") else next((lg for code, lg in LEAGUE_IDS.items() if f"~l:{code}~" in uid), None)
            if lg and "~a:" in uid:
                out.append((uid.split("~a:")[1], lg, c.get("displayName") or "", c.get("subtitle") or ""))
    return out
