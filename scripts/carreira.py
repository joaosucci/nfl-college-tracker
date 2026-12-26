"""Quem está na ativa e mais perto de cada recorde de carreira da NFL (página Recordes).

Totais da lista de líderes de todos os tempos da ESPN. Jardas e TDs recebidos não vêm nela: saem da página de cada
jogador. Vitórias como QB titular só existem na Wikipedia.
"""
from __future__ import annotations

import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor

LISTS = {"passingYards": "pyd", "passingTouchdowns": "ptd", "rushingYards": "ryd", "rushingTouchdowns": "rtd",
         "receptions": "rec", "sacks": "sacks", "interceptions": "dint", "totalPoints": "pts"}
RECEIVING = {"receivingYards": "recyd", "receivingTouchdowns": "rectd"}
CANDIDATES = 20  # quantos recebedores conferir um a um
WINS = "List_of_NFL_career_quarterback_wins_leaders"


def _plain(name: str) -> str:
    return re.sub(r"[^a-z ]", "", unicodedata.normalize("NFD", name).lower()).strip()


def qb_wins(text: str, players: list) -> dict | None:
    """Primeiro QB marcado como ativo na lista da Wikipedia, que vem em ordem de vitórias."""
    ids = {_plain(p["n"]): p for p in players if p.get("p") == "QB"}
    for m in re.finditer(r"\* '''\[\[([^\]|]+)[^\]]*\]\]'''", text):
        p = ids.get(_plain(m.group(1)))
        # as vitórias são o primeiro número sozinho numa célula depois do nome
        won = re.search(r"^\|[^|\n]*\|\s*(\d+)\s*(?:<!--.*)?$", text[m.end():m.end() + 1500], re.M)
        if p and won:
            return {"id": p["id"], "n": p["n"], "t": p["t"], "v": int(won.group(1))}
    return None


def build(get_json, core: str, players: list, wins_text: str, saved: dict) -> dict:
    """{chave do recorde: {id, n, t, v}}. `players` são os que jogaram na temporada; o que faltar fica como estava."""
    by_id = {str(p["id"]): p for p in players}
    pick = lambda i, v: {"id": i, "n": by_id[i]["n"], "t": by_id[i]["t"], "v": round(v, 1) if v % 1 else int(v)}  # noqa: E731
    out, lists = dict(saved), {}
    for c in get_json(f"{core}/nfl/leaders?limit=300").get("categories", []):
        rows = [(re.search(r"/athletes/(\d+)", x["athlete"]["$ref"]).group(1), x["value"]) for x in c.get("leaders", [])]
        rows = lists[c["name"]] = [(i, v) for i, v in rows if i in by_id]
        if rows and c["name"] in LISTS:
            out[LISTS[c["name"]]] = pick(*max(rows, key=lambda r: r[1]))

    ids = sorted({i for name in ("receptions", "totalTouchdowns") for i, _ in lists.get(name, [])[:CANDIDATES]})
    with ThreadPoolExecutor(max_workers=6) as pool:
        pages = list(pool.map(lambda i: get_json(f"{core}/nfl/athletes/{i}/statistics"), ids))
    totals = [(i, {s["name"]: s.get("value") or 0 for c in d["splits"]["categories"] if c["name"] == "receiving" for s in c["stats"]})
              for i, d in zip(ids, pages)]
    for name, key in RECEIVING.items():
        if totals:
            i, vals = max(totals, key=lambda t: t[1].get(name, 0))
            if vals.get(name):
                out[key] = pick(i, vals[name])

    wins = qb_wins(wins_text, players)
    if wins:
        out["wins"] = wins
    return out
