#!/usr/bin/env python3
"""Ranking e campeões do UFC, dos artigos "UFC rankings" e "List of UFC champions" da Wikipedia (o ranking da ESPN parou em 2021).
Grava site/data/rankings-ufc.json e site/data/champions-ufc.json, no máximo a cada 20 horas, a não ser com --force.
Se o artigo mudar de formato e sair pouca coisa, fica o arquivo anterior.
"""
from __future__ import annotations

import datetime as dt
import os
import re
import sys
import time
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import espn_search  # noqa: E402
from ufc import norm  # noqa: E402
from update_data import load_saved, write  # noqa: E402

HOURS = 20
RAW = "https://en.wikipedia.org/w/index.php?action=raw&title="
# título da seção -> chave da categoria (as do ufc.py) e os dois rankings peso por peso
SECTIONS = {"heavyweight": "hw", "light heavyweight": "lhw", "middleweight": "mw", "welterweight": "ww", "lightweight": "lw", "featherweight": "fw", "bantamweight": "bw", "flyweight": "flw",
            "womens bantamweight": "wbw", "womens flyweight": "wflw", "womens strawweight": "wsw", "womens featherweight": "wfw", "mens poundforpound": "p4p", "womens poundforpound": "wp4p"}
# nome na Wikipedia -> nome na ESPN
ALIASES = {"Muhammad Saidov": "Muhammad Said", "Su Mudaerji": "Sumudaerji", "Beatriz Mesquita": "Bia Mesquita", "Mizuki Inoue": "Mizuki", "Abusupiyan Magomedov": "Abus Magomedov", "Sharabutdin Magomedov": "Shara Magomedov"}
MONTHS = {m: i for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split(), 1)}


def article(title: str) -> str:
    for wait in (0, 8, 20):
        time.sleep(wait)
        try:
            req = urllib.request.Request(RAW + urllib.parse.quote(title), headers={"User-Agent": "sport-stats/1.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                text = r.read().decode()
            return re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", "", text, flags=re.S)
        except OSError as e:
            print(f"Wikipedia, {title}: {e}")
    return ""


def plain(s: str) -> str:
    """Texto de uma célula, sem links, negrito e predefinições."""
    s = re.sub(r"\{\{\s*(?:flagicon|flag icon|flagu?)\s*\|[^{}]*\}\}", "", s)
    s = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]", r"\1", s)
    while re.search(r"\{\{[^{}]*\}\}", s):
        s = re.sub(r"\{\{([^{}]*)\}\}", lambda m: m[1].split("|")[-1] if "|" in m[1] else "", s)
    s = re.sub(r"\{\{\s*\w+\s*\||\}\}", "", s)  # predefinição que ficou aberta, cortada por um <br>
    return re.sub(r"\s+", " ", re.sub(r"<[^>]*>|'''?|&nbsp;", " ", s)).strip()


def rows(table: str) -> list:
    """Linhas de uma tabela: cada uma é a lista de (atributos, texto da célula)."""
    out = []
    for raw in re.split(r"\n\|-[^\n]*", table):
        cells = []
        for line in raw.split("\n"):
            if re.match(r"[|!](?![}+])", line):
                for c in re.split(r"\|\||!!", line[1:]):
                    # "align=center| 15–2": o que vem antes da barra solta são os atributos
                    m = re.match(r"((?:\s*[\w-]+\s*=\s*(?:\"[^\"]*\"|[^\s|\"]+))+)\s*\|(?!\|)", c)
                    cells.append([m[1] if m else "", c[m.end():] if m else c])
            elif cells:
                cells[-1][1] += "\n" + line
        if cells:
            out.append(cells)
    return out


def sections(text: str) -> list:
    """(título, conteúdo) de cada seção, em qualquer nível."""
    parts = re.split(r"^=+[ \t]*(.+?)[ \t]*=+[ \t]*$", text, flags=re.M)
    return list(zip(parts[1::2], parts[2::2]))


def table_of(body: str) -> str:
    m = re.search(r"\{\|.*?\n\|\}", body, re.S)
    return m[0] if m else ""


def day_of(text: str) -> str:
    m = re.search(r"([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), (\d{4})", text)
    return f"{m[3]}-{MONTHS[m[1].lower()]:02}-{int(m[2]):02}" if m and m[1].lower() in MONTHS else ""


# ---------------------------------------------------------------- ranking
def ranking(text: str) -> dict:
    """{categoria: [{r: "C", "IC" ou o número, n, rec, mv: posições ganhas ou "new", streak, next}]}. Vale o primeiro quadro de cada categoria: o oficial de hoje (Meta), e não o antigo, da imprensa."""
    out = {}
    for title, body in sections(text):
        k = SECTIONS.get(norm(title))
        if not k or k in out:
            continue
        got, p4p = [], k in ("p4p", "wp4p")
        for cells in rows(table_of(body)):
            head = plain(cells[0][1])
            pos = "IC" if "nterim" in cells[0][1] else "C" if "Champion" in cells[0][1] else head
            if len(cells) < 6 or not re.fullmatch(r"C|IC|\d+", pos):
                continue
            move, streak = (cells[5][1], cells[4][1]) if p4p else (cells[4][1], cells[5][1])
            m = re.search(r"fluc\s*\|\s*(-?\d+)", move)
            r = {"r": pos, "n": plain(cells[2][1]), "rec": plain(cells[3][1]).replace("–", "-"), "mv": int(m[1]) if m else "new" if "new" in move else 0, "streak": int((re.search(r"\d+", plain(streak)) or [0])[0])}
            defs = re.search(r"\((\d+) def", plain(streak))
            if defs:
                r["def"] = int(defs[1])
            got.append(r)
        if got:
            out[k] = got
    return out


# ---------------------------------------------------------------- campeões
def champions(text: str) -> dict:
    """{categoria: [reinados, do primeiro ao atual]}: {n, d: dia, e: evento, over: quem perdeu, def: defesas, i: interino} ou {gap: "vago"} quando o cinturão ficou sem dono."""
    out = {}
    for title, body in sections(text):
        m = re.match(r"(.+?) Championship\s*$", title)
        k = SECTIONS.get(norm(m[1])) if m else None
        if not k:
            continue
        got = []
        for cells in rows(table_of(body)):
            if "colspan" in cells[0][0]:
                note = plain(cells[0][1])
                if re.search(r"stripped|vacate|relinquish|retire", note) and got and "gap" not in got[-1]:
                    got.append({"gap": "retirado" if "stripped" in note else "vago", "d": day_of(note)})
                continue
            if len(cells) < 5 or not re.fullmatch(r"\d+|—|–|-", plain(cells[0][1])):
                continue
            who, where = re.split(r"<br\s*/?>", cells[1][1], maxsplit=1), re.split(r"<br\s*/?>", cells[2][1], maxsplit=1)
            r = {"n": re.sub(r"\s*\(\d+\)$", "", plain(who[0])), "d": day_of(plain(cells[3][1])), "e": plain(where[0]).strip("—")}
            over = re.search(r"def\.?\s*(.+?)(?: for .*)?$", plain(who[1])) if len(who) > 1 else None
            if over:
                r["over"] = over[1].strip()
            if not plain(cells[0][1]).isdigit():
                r["i"] = 1
            if len(cells) > 5:
                # empate também segura o cinturão, mas não conta como defesa
                n = len(re.findall(r"\d+\.\s*(?:\{\{\w+\|)?\s*def", plain(cells[5][1])))
                if n:
                    r["def"] = n
            got.append(r)
        if got:
            out[k] = got
    return out


# ---------------------------------------------------------------- ids da ESPN
class Ids:
    """Nome da Wikipedia -> id da ESPN. Xarás se separam pela categoria; quem não está no elenco é procurado na busca da ESPN, uma vez só."""
    def __init__(self, league: dict, old: dict):
        self.by_name, self.found = {}, dict(old)
        for c in league.get("conferences", []):
            for t in c["teams"]:
                self.by_name.setdefault(self.key(t["name"]), []).append((c["k"], t["id"]))

    @staticmethod
    def key(name: str) -> str:
        return " ".join(sorted(re.sub(r" (jr|sr|ii|iii)$", "", norm(name.replace("-", " ").replace("ł", "l").replace("ø", "o"))).split()))

    def get(self, name: str, k: str) -> str | None:
        name = ALIASES.get(name, name)
        have = self.by_name.get(self.key(name), [])
        if have:
            return next((i for d, i in have if d == k), have[0][1])
        if name not in self.found:
            hits = espn_search.players(name)
            if hits is None:
                return None  # a busca falhou: tenta no dia seguinte
            hits = [i for i, lg, n, _ in hits if lg == "mma" and self.key(n) == self.key(name)]
            self.found[name] = hits[0] if hits else ""
        return self.found[name] or None


def main() -> int:
    now = dt.datetime.now(dt.timezone.utc)
    old, reigns = load_saved("rankings-ufc.json"), load_saved("champions-ufc.json")
    if old.get("updated") and now - dt.datetime.fromisoformat(old["updated"]) < dt.timedelta(hours=HOURS) and "--force" not in sys.argv:
        print(f"UFC: ranking de menos de {HOURS} horas, nada a fazer")
        return 0
    whole = True  # sem as duas páginas a data não muda, para tentar de novo na próxima rodada
    ids = Ids(load_saved("ufc.json"), old.get("ids", {}))
    text = article("UFC_rankings")
    got = ranking(text)
    if len(got) < 11 or sum(len(v) for v in got.values()) < 120:
        print(f"UFC: ranking com {len(got)} quadros, mantém o anterior")
        whole, got = False, old.get("ranks", {})
        released = old.get("released", "")
    else:
        released = day_of((re.search(r"Rankings released on ([^.]*?),? after", text) or ["", ""])[1])
        for k, rs in got.items():
            for r in rs:
                r["id"] = ids.get(r["n"], k)
    time.sleep(3)
    hist = champions(article("List_of_UFC_champions"))
    if len(hist) < 11:
        print(f"UFC: campeões de {len(hist)} categorias, mantém o anterior")
        whole = False
    else:
        for k, rs in hist.items():
            for r in rs:
                if "n" in r:
                    r["id"] = ids.get(r["n"], k)
        reigns = hist
    write("rankings-ufc.json", {"updated": now.isoformat(timespec="seconds") if whole else old.get("updated", ""), "released": released, "ranks": got, "ids": ids.found})
    write("champions-ufc.json", reigns)
    lost = sorted({r["n"] for rs in [*got.values(), *reigns.values()] for r in rs if r.get("n") and not r.get("id")})
    print(f"UFC: {sum(len(v) for v in got.values())} no ranking, {sum(len(v) for v in reigns.values())} reinados; sem id: {', '.join(lost) or 'ninguém'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
