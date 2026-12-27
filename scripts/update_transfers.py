#!/usr/bin/env python3
"""Transferências do futebol: a ESPN não tem. Vêm de dois lugares:
- o artigo da temporada de cada clube na Wikipedia (entradas e saídas, com data e valor);
- a comparação dos elencos da ESPN de um dia para o outro, que cobre os clubes sem artigo.
Grava site/data/transfers-<liga>.json, no máximo a cada 20 horas. Em transfers-<liga>-seen.json (o site não lê) ficam o último elenco e os artigos achados.
Cada linha: {d: dia, n: nome, id: id na ESPN, p: posição, f/t: clube de onde e para onde, fi/ti: id do clube na liga, fc/tc: país do clube, k: tipo, v: valor, s: "espn" se veio do elenco}.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import futebol  # noqa: E402
from futebol import norm  # noqa: E402
from update_data import DATA_DIR, get_json, load_saved, write  # noqa: E402

HOURS = 20
LEAGUES = [lg for lg, x in futebol.LEAGUES.items() if x.get("club_wiki")]
MONTHS = {m: i for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split(), 1)}
# títulos: "== In ==", "'''In'''" ou "; In"
HEAD = re.compile(r"^(?:(=+)[ \t]*(.+?)[ \t]*=+|'''([^'\n]+)''':?|;[ \t]*([^\n]+?))[ \t]*$", re.M)
SECTION = re.compile(r"transfer|loan|released|out of contract|arrivals|departures|^(?:players? |summer |winter )?(?:in|out)$", re.I)
SKIP = re.compile(r"^(new )?contracts?$|contract (extension|renewal)s?|renewal|overall|squad|statist|out on loan", re.I)  # quem só renovou
YOUTH = re.compile(r"academy|youth|reserve|b team|under-?\d|\bU-?\d\d", re.I)  # base: só entra quem teve valor divulgado
LINK = re.compile(r"\[\[|\{\{\s*(?:sortname|ill|interlanguage)", re.I)
WOMEN = re.compile(r"\bwomen|feminin", re.I)
NOTE = re.compile(r"\{\{\s*(?:efn|refn)\s*\|(?:\s*\w+\s*=[^|{}]*\|)*([^{}]*)\}\}", re.I)  # nota de rodapé: só interessa no valor
REF = re.compile(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", re.S)


def day_of(text: str) -> str | None:
    """Primeira data do texto: "1 July 2026", "1 Jul 2026", "July 1, 2026", "2026-07-01" ou {{dts|2026|7|1}}."""
    for pattern, order in ((r"(\d{1,2}) ([A-Z][a-z]{2,}) (\d{4})", (3, 2, 1)), (r"([A-Z][a-z]{2,}) (\d{1,2}), (\d{4})", (3, 1, 2)), (r"\b(20\d\d)-(\d\d)-(\d\d)\b", (1, 2, 3)),
                           (r"\{\{\s*(?:dts|start date|date)\s*\|(?:\w+=\w+\|)*(20\d\d)\|(\d+)\|(\d+)", (1, 2, 3))):
        m = re.search(pattern, text, re.I if "dts" in pattern else 0)
        if m:
            y, mon, d = (m[i] for i in order)
            mon = int(mon) if mon.isdigit() else MONTHS.get(mon[:3].lower())
            if mon:
                return f"{y}-{mon:02}-{int(d):02}"
    return None


def split_top(text: str, marks: tuple) -> list:
    """Separa o texto nas marcas que estão fora de {{ }} e [[ ]]."""
    out, depth, start, i = [], 0, 0, 0
    while i < len(text):
        two = text[i:i + 2]
        if two in ("{{", "[["):
            depth, i = depth + 1, i + 2
        elif two in ("}}", "]]"):
            depth, i = max(0, depth - 1), i + 2
        elif depth == 0 and any(text.startswith(m, i) for m in marks):
            mark = next(m for m in marks if text.startswith(m, i))
            out.append(text[start:i])
            i += len(mark)
            start = i
        else:
            i += 1
    return [*out, text[start:]]


def table_rows(body: str) -> list:
    """[(só cabeçalho?, [células])] de uma tabela, com as células mescladas (rowspan e colspan) repetidas."""
    out, held = [], {}
    for chunk in re.split(r"\n\|-[^\n]*", body):
        cells = []  # (é cabeçalho?, atributos, texto)
        for part in re.split(r"\n(?=[|!])", chunk)[1:]:
            if part.startswith(("|+", "|}")):
                continue
            head = part[0] == "!"
            for c in split_top(part[1:], ("||", "!!") if head else ("||",)):
                attrs, *text = split_top(c, ("|",))
                if text and "[[" not in attrs and ("=" in attrs or not attrs.strip() or re.search(r':[^"]*"\s*$', attrs)):  # o último: 'width:50px;"', com o style= esquecido
                    cells.append((head, attrs, "|".join(text).strip()))
                else:
                    cells.append((head, "", c.strip()))
        if not cells:
            continue
        row, only_head = [], all(h for h, *_ in cells)
        while cells or held.get(len(row), (0,))[0]:
            left, text = held.get(len(row), (0, ""))
            if left:
                held[len(row)] = (left - 1, text)
                row.append(text)
                continue
            _, attrs, text = cells.pop(0)
            size = lambda k: int((re.search(rf'{k}\s*=\s*"?\s*(\d+)', attrs) or [0, 1])[1])  # noqa: E731, B023
            for _ in range(min(size("colspan"), 20)):
                held[len(row)] = (size("rowspan") - 1, text)
                row.append(text)
        out.append((only_head, row))
    return out


def words(cell: str) -> str:
    """Só o texto, com o que importa das predefinições."""
    cell = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]", r"\1", cell)
    cell = re.sub(r"\{\{\s*(?:#invoke:\s*flag|flag|fba|fbicon)[^{}]*\}\}", "", cell, flags=re.I)
    cell = re.sub(r"\{\{\s*(?:sort|nts|small|nowrap|abbr|tooltip|dts)\s*\|([^{}]*)\}\}", lambda m: next((x for x in reversed(m[1].split("|")) if x.strip()), ""), cell, flags=re.I)
    return re.sub(r"\s+", " ", futebol._plain(cell).replace("''", "").replace("&nbsp;", " ")).strip()


def money(text: str) -> str:
    """"~$4,000,000" -> "US$ 4 mi". Quando há mais de uma moeda, vale o euro."""
    found = {}
    for cur, n, unit in re.findall(r"(US\$|R\$|\$|€|£)\s*~?\s*([\d.,]+)\s*(m(?:illion|i)?\b|k\b|thousand\b)?", text, re.I):
        n = n.rstrip(".,")
        if unit:
            v = float(n.replace(",", ".") if n.count(",") == 1 and len(n.split(",")[1]) != 3 else n.replace(",", ""))
            v *= 1e6 if unit[0].lower() == "m" else 1e3
        else:
            digits = re.sub(r"[.,](?=\d{3}(?:\D|$))", "", n).replace(",", ".")
            if not re.fullmatch(r"\d+(\.\d+)?", digits):
                continue
            v = float(digits)
        if v >= 1e4:
            found.setdefault({"$": "US$"}.get(cur, cur.upper()), v)
    for cur in ("€", "£", "US$", "R$"):
        if cur in found:
            v = found[cur]
            n, unit = (v / 1e6, "mi") if v >= 1e6 else (v / 1e3, "mil")
            return f"{cur} {f'{n:.1f}'.rstrip('0').rstrip('.').replace('.', ',')} {unit}"
    return ""


OPTION = re.compile(r"(?:option|obligation) to buy for\b.*", re.I | re.S)  # o preço da opção não é o que foi pago


def kind(text: str, loan: bool) -> str:
    """volta (fim de empréstimo), emprestimo, fim (de contrato), livre ou compra."""
    t = re.sub(r"after return from loan", "", text.lower())  # vendido depois de voltar
    if re.search(r"loan (return|end|spell end)|return(ed|ing)? (from|to|of)|end of (the )?loan|loans? (ended|expired|returns?)|back from loan|loan (cancell?ed|rescinded)", t):
        return "volta"
    if re.search(r"permanent|definitive|loan fee.*obligation to buy|exercised|activated|triggered|bought|purchased|loan to buy", t):
        return "compra"
    if loan or "loan" in t:
        return "emprestimo"
    if re.search(r"end(ed)? of contract|contract (end|expir|terminat)|rescind|releas|mutual|retire", t):
        return "fim"
    if re.search(r"\bfree\b", t):
        return "livre"
    return "compra"


def country(cell: str) -> str:
    m = re.search(r"\{\{\s*(?:#invoke:\s*flag\s*\|\s*\w+|flag ?icon|fbaicon|fbicon|flagdeco|flagg\s*\|[^|{}]*|flag)\s*\|\s*([A-Za-z ]{3,})", cell, re.I)
    return m[1].strip().lower()[:3] if m and len(m[1].strip()) == 3 else ""


COLS = (("n", r"^(player|name)"), ("p", r"^pos"), ("c", r"^(?!.*\b(date|until|option|contract)\b).*(\b(from|to)\b|\bclub\b|^joined$|^destination)"),
        ("d", r"^((entry|exit|transfer|start|effective|join(ed)?) )?date( signed| from)?$|^start$"), ("v", r"fee|value"), ("k", r"^type|^notes?"), ("k2", r"^notes?"))


def sections(raw: str) -> list:
    """[(títulos que valem para o trecho, do maior para o menor, texto)]"""
    marks, out, path = list(HEAD.finditer(raw)), [], []
    for m, after in zip(marks, [*marks[1:], None]):
        level = len(m[1]) if m[1] else 9
        path = [x for x in path if x[0] < level] + [(level, words(m[2] or m[3] or m[4]))]
        out.append(([h for _, h in path], raw[m.end():after.start() if after else None]))
    return out


def club_rows(raw: str, linked: bool = False) -> list:
    """[(entrada?, linha)] das tabelas de transferências do artigo. Quem é da base e não teve valor divulgado sai com "base": só completa a linha do outro clube.
    linked = os artigos misturam a base com o time principal: quem não tem artigo próprio na Wikipedia conta como da base."""
    out = []
    raw = re.sub(r"<!--.*?-->", "", raw, flags=re.S)
    for path, text in sections(raw):
        if not any(SECTION.search(h) for h in path) or SKIP.search(path[-1]) or not SECTION.search(path[-1]) and SKIP.search(" ".join(path[-2:-1])) or any(WOMEN.search(h) for h in path):
            continue
        for body in re.findall(r"^\{\|[^\n]*(\n.*?)\n\|\}(?!\})", text, re.S | re.M):
            out += transfer_table(path, body, linked)
    return out


def transfer_table(path: list, body: str, linked: bool) -> list:
    """As linhas de uma tabela. path = títulos acima dela, do maior para o menor."""
    # as fontes saem do texto, mas a data delas serve quando a tabela não tem data
    cites = []
    def cite(m):  # noqa: E306
        cites.append(min((x for x in (day_of(r) for r in re.findall(r"\|\s*date\s*=\s*([^|}]+)", m[0])) if x), default=""))
        return f"\x03{len(cites) - 1}\x04"
    body = NOTE.sub("\x01\\1\x02", REF.sub(cite, body))
    out, cols, came, club_head, skip = [], {}, True, "", False
    young = base = any(YOUTH.search(h) for h in path)
    for only_head, cs in table_rows(body):
        plain = [words(re.sub(r"\x03\d+\x04", "", c)) for c in cs]
        if len(set(plain)) == 1 and len(cs) > 1:  # faixa que separa a tabela: "First team", "Academy", "Winter"
            skip, young = bool(SKIP.search(plain[0]) or WOMEN.search(plain[0])), base or bool(YOUTH.search(plain[0]))
            continue
        if only_head:
            found = {}
            for i, h in enumerate(plain):
                key = next((k for k, pat in COLS if k not in found and re.search(pat, h, re.I)), None)
                if key:
                    found[key] = i
            if "n" in found and "c" in found:
                cols, club_head = found, plain[found["c"]].lower()
                # o título diz o lado; nas voltas de empréstimo e nos títulos sem lado, vale a coluna
                sides = [] if re.search(r"return|ended", path[-1], re.I) else [m[0].lower() for h in path[::-1] for m in [re.search(r"\b(in|out|arrivals|departures|released)\b", h, re.I)] if m]
                came = sides[0] in ("in", "arrivals") if sides else bool(re.search(r"\bfrom\b", club_head))
            continue
        if not cols or skip or len(cs) <= max(cols["n"], cols["c"]):
            continue
        get = lambda k: cs[cols[k]] if k in cols and cols[k] < len(cs) else ""  # noqa: E731, B023
        bare = lambda c: words(re.sub(r"\x01.*?\x02|\x03\d+\x04", "", c, flags=re.S))  # noqa: E731
        name, club = bare(get("n")), re.sub(r"\s*\([^()]{4,}\)$", "", bare(get("c")))  # "Lens (Ligue 1)"
        name = re.sub(r"\s*\((?:captain|on loan|c)\)$", "", name, flags=re.I)
        if not name or "|" in name + club or max(len(name), len(club)) > 45 or re.search(r"^promoted", club, re.I):  # marcação que não soubemos ler, ou veio da base
            continue
        pound = lambda c: re.sub(r"\{\{\s*abbr\s*\|([^{}|]*£[^{}|]*)\|[^{}]*\}\}", r"\1", c, flags=re.I)  # {{abbr|£60m|€70m}}: vale a libra  # noqa: E731
        terms = " ".join(words(re.sub(r"\x03\d+\x04", "", pound(get(k)))) for k in ("v", "k", "k2"))
        paid = money(OPTION.sub("", terms))
        free_agent = re.search(r"unattached|contract|free (?:agent|transfer)|retire|released|without club|^[-–—?]*$|^(none|n/a)$|tb[acd]", club, re.I)
        what = " ".join([h for h in path[-2:-1] if not re.search(r"transfer", h, re.I)] + [path[-1], club_head])
        gone = re.search(r"released|out of contract", what, re.I)
        k = "volta" if re.search(r"loan(?:s|ed)? (return|ended)|return(ed|ing)", what, re.I) else "fim" if gone else kind(terms, "loan" in what.lower())
        if free_agent and k == "compra" and not paid:
            k = "livre" if came else "fim"
        seen = [cites[int(n)] for n in re.findall(r"\x03(\d+)\x04", "".join(cs)) if cites[int(n)]]
        youth = (young or linked and not LINK.search(get("n"))) and not paid  # só completa a linha do outro clube
        out.append((came, {"d": day_of(get("d")) if "d" in cols else min(seen, default=None), "n": name, "p": position(words(get("p"))),
                           "club": "" if free_agent else club, "c": country(get("c")), "k": k, "v": paid, "w": link(get("n")), "cw": link(get("c")), "base": youth}))
    return out


def link(cell: str) -> str:
    """O artigo da Wikipedia que a célula cita: o mesmo jogador ou clube pode ter dois nomes."""
    m = re.search(r"\[\[([^\]|#]+)", cell)
    return norm(m[1]) if m else ""


def position(p: str) -> str:
    p = re.split(r"\s*[/,]\s*", p.upper())[0]
    if p in ("GK", "GOALKEEPER"):
        return "GOL"
    if re.search(r"^(DF|D|CB|LB|RB|LWB|RWB|FB|DEFENDER)$|BACK", p):
        return "DEF"
    if re.search(r"^(MF|M|DM|CM|AM|LM|RM|CDM|CAM|LAM|RAM|MIDFIELDER)$|MIDFIELD", p):
        return "MEI"
    return "ATA" if re.search(r"^(FW|F|ST|CF|LW|RW|SS|FORWARD)$|STRIKER|WING|FORWARD", p) else ""


def from_wikipedia(lg: str, year: int, teams: list, seen: dict) -> list:
    """[(id do time, ano, linhas ou None se o artigo não respondeu)]"""
    out, pages = [], seen.setdefault("pages", {})
    names = futebol.articles(lg, year, teams)
    for t in teams:
        key = f"{year}:{t['id']}"
        got = [] if names else None  # sem o artigo da liga não dá para saber os títulos
        for title in ([pages[key]] if pages.get(key) else [futebol.LEAGUES[lg]["club_wiki"].format(y=futebol.span(lg, year), club=re.sub(r" \(.*?\)$", "", c)) for c in names.get(t["id"], [])[:3]]):
            raw = futebol.wiki_page(title)
            time.sleep(1)  # a Wikipedia recusa pedidos em sequência
            go = re.match(r"#REDIRECT\s*\[\[([^\]#]+)", raw or "", re.I)
            if go:
                title, raw = go[1], futebol.wiki_page(go[1])
            if raw and futebol.span(lg, year) in title:  # sem artigo da temporada, o endereço às vezes leva ao do clube
                pages[key], got = title, club_rows(raw, bool(futebol.LEAGUES[lg].get("split")))
                break
            got = [] if raw == "" else None
        out.append((t["id"], year, got))
    return out


def arrived(lg: str, pid: str, tid: str, year: int) -> dict | None:
    """Clube de onde o jogador veio, pela carreira na ESPN. None se ele é da base ou se a passagem anterior é antiga."""
    d = get_json(f"https://site.web.api.espn.com/apis/common/v3/sports/{futebol.LEAGUES[lg]['path']}/athletes/{pid}/bio")
    past = []
    for c in d.get("teamHistory") or []:
        years = [int(y) for y in re.findall(r"\d{4}", str(c.get("seasons")))]
        if str(c.get("id")) != tid and "/countries/" not in (c.get("logo") or "") and years:
            past.append((9999 if "CURRENT" in str(c["seasons"]) else max(years), c))
    end, club = max(past, key=lambda x: x[0], default=(0, None))
    return club if end >= year - 1 else None


def from_rosters(lg: str, year: int, teams: list, players: list, seen: dict, today: str) -> list:
    """Quem apareceu ou trocou de time desde a última vez."""
    before, had, names = seen.get("roster"), set(seen.get("teams", [])), {t["id"]: t["short"] for t in teams}
    now = {p["id"]: p["t"] for p in players}
    seen["roster"], seen["teams"] = {**(before or {}), **now}, sorted(names)
    rows = []
    fresh = [p for p in players if before and p["t"] in had and before.get(p["id"]) != p["t"]]
    if len(fresh) > 80:  # elenco refeito pela ESPN, não uma janela
        print(f"transferências {lg}: {len(fresh)} mudanças de uma vez, ignoradas")
        return []
    for p in fresh:
        row = {"d": today, "n": p["n"], "id": p["id"], "p": p.get("p") or "", "ti": p["t"], "t": names.get(p["t"], ""), "k": "", "v": "", "s": "espn"}
        old = before.get(p["id"])
        if old in names:
            row.update(fi=old, f=names[old])
        else:
            try:
                club = arrived(lg, p["id"], p["t"], year)
            except RuntimeError:
                club = None
            if not club:
                continue
            row["f"] = club["displayName"]
        rows.append(row)
    return rows


ALIAS = {"abdul fatawu": "fatawu issahaku", "alex grimaldo": "alejandro grimaldo", "oleksandr karavayev": "oleksandr karavaev", "aleksey batrakov": "alexey batrakov", "joane gadou": "kouakou gadou"}  # Wikipedia -> ESPN, quando não há como deduzir


def similar(name: str, p: dict, pos: str) -> bool:
    """O mesmo jogador escrito de outro jeito: "Dan Bentley" e "Daniel Bentley", "Florentino Luís" e "Florentino"."""
    a, b = ([norm(w) for w in re.split(r"[\s-]+", n)] for n in (name, p["n"]))
    if ALIAS.get(" ".join(a)) == " ".join(b):
        return True
    if pos and p.get("p") and pos != p["p"]:
        return False
    if set(a) <= set(b) or set(b) <= set(a):
        return min(len(a), len(b)) > 1 or bool(pos and p.get("p"))  # só o primeiro nome: a posição tem de confirmar
    return len(a) > 1 and len(b) > 1 and a[-1] == b[-1] and a[0] != b[0] and min(len(a[0]), len(b[0])) >= 3 and (a[0].startswith(b[0]) or b[0].startswith(a[0]))


def finish(groups: list, teams: list, players: list, find) -> list:
    """Linhas do site: acha os ids dos times e dos jogadores. find = futebol.team_finder."""
    names = {t["id"]: t["short"] for t in teams}
    people = {}
    for p in players:
        people.setdefault(norm(p["n"]), []).append(p)
    out = []
    listed = {norm(r["n"]) for *_, rows in groups for _, r in rows or []}
    called = {}  # nomes de cada clube de fora: "Westerlo" e "KVC Westerlo" são o mesmo artigo
    for *_, rows in groups:
        for _, r in rows or []:
            if r["cw"] and r["club"]:
                called.setdefault(r["cw"], []).append(r["club"])
    for tid, year, rows in groups:
        for came, r in rows or []:
            other = find(r["club"], r["c"])
            short = min(known := called.get(r["cw"], [r["club"]]), key=lambda n: (-known.count(n), len(n), n))  # o mais usado
            if r["club"] and (norm(short) in norm(r["club"]) or norm(r["club"]) in norm(short)):
                r["club"] = short
            a, b = (other, tid) if came else (tid, other)
            row = {"d": r["d"], "n": r["n"], "p": r["p"], "k": r["k"], "v": r["v"], "y": year, "o": tid, "w": r["w"], "base": r["base"]}
            for k, i, side in (("f", a, not came), ("t", b, came)):
                row[k] = names[i] if i else r["club"]
                if i:
                    row[f"{k}i"] = i
                elif not side and r["c"]:
                    row[f"{k}c"] = r["c"]
            same = people.get(norm(r["n"]), [])
            hit = [p for p in same if {p["t"], *(c[0] for c in p.get("c", []))} & {a, b}]  # xará de outro clube não serve
            if not same and b:
                hit = [p for p in players if p["t"] == b and norm(p["n"]) not in listed and similar(r["n"], p, r["p"])]
            if len(hit) == 1:
                row["id"] = hit[0]["id"]
                row["p"] = row["p"] or hit[0].get("p") or ""
            out.append(row)
    # a outra ponta do caminho: Sicrano saiu do time A para o B, e depois do B para fora da liga
    ends = lambda r: {norm(r["f"]), norm(r["t"])} - {""}  # noqa: E731
    found = True
    while found:
        found = False
        for r in out:
            near = {x["id"] for x in out if "id" in x and norm(x["n"]) == norm(r["n"]) and ends(x) & ends(r)} if "id" not in r else set()
            if len(near) == 1:
                r["id"], found = near.pop(), True
    return out


def same_names(rows: list, teams: list, find) -> None:
    """Um nome só para cada clube: o artigo de um diz "Milan" e o de outro, "AC Milan"; o de uma liga daqui fica como o site escreve."""
    mine = {t["id"]: t["short"] for t in teams}
    known, owners = {}, {}
    for x in LEAGUES:
        league = load_saved(f"{x}.json")
        main = [t for c in league.get("conferences", []) for t in c["teams"]]
        known.update({norm(n): t["short"] for t in main for n in (t["name"], t["short"])})
        for t in main + league.get("others", []):
            for n in (t["name"], t["short"], re.sub(r"\s*\(.*?\)", "", t["name"])):
                owners.setdefault(norm(n), set()).add(t["id"])
    known = {n: short for n, short in known.items() if len(owners[n]) == 1}  # nome de dois clubes fica como está no artigo
    bare = lambda n: norm(re.sub(r"\b(FC|AC|SC|CF|AFC|FK|SK|Calcio)\b", "", n)) or norm(n)  # noqa: E731
    used = {}
    for n in (r[k] for r in rows for k in "ft" if r[k] and f"{k}i" not in r):
        used.setdefault(bare(n), []).append(n)
    for key in list(used):
        for other in (key + x for x in ("city", "town", "rovers", "wanderers", "athletic", "argyle")):
            if other in used:  # "Swansea" e "Swansea City"
                used[key] = used[other] = used[key] + used[other]
    for r in rows:
        for k in "ft":
            if not r[k] or f"{k}i" in r:
                continue
            key, tid = futebol.WIKI_TEAM.get(norm(r[k]), norm(r[k])), find(r[k], r.get(f"{k}c", ""))
            if tid:
                r[k], r[f"{k}i"] = mine[tid], tid
                r.pop(f"{k}c", None)
            else:
                same = used[bare(r[k])]
                r[k] = known.get(key) or max(sorted(set(same)), key=same.count)


def merge(rows: list) -> list:
    """Tira as repetidas: a mesma transferência aparece no artigo dos dois clubes e no elenco da ESPN."""
    out = []
    for r in sorted(rows, key=lambda r: (bool(r.get("base")), r.get("s") == "espn", not r.get("v"), not r.get("d"))):
        twin = next((x for x in out if (norm(x["n"]) == norm(r["n"]) or any(r.get(k) and r.get(k) == x.get(k) for k in ("id", "w"))) and same_move(x, r)), None)
        if twin:
            if r.get("id") and not twin.get("id"):
                twin["n"] = r["n"]  # o nome que o resto do site usa
            if r["k"] == "livre" and twin["k"] == "compra" and not twin["v"]:
                twin["k"] = "livre"  # um artigo diz "não divulgado", o outro diz que foi de graça
            for k, v in r.items():
                if v and k != "base" and not twin.get(k):
                    twin[k] = v
        elif not r.get("base"):
            out.append(dict(r))
    # o clube novo diz só que ele estava livre: de onde saiu está na linha da dispensa (menos quando ele voltou para o mesmo clube)
    for x in out:
        gone = next((r for r in out if not x["f"] and x["t"] and r["f"] and not r["t"] and norm(r["f"]) != norm(x["t"]) and left_for(r, {**x, "f": r["f"]})), None)
        if gone:
            x.update({k: gone[k] for k in ("f", "fi", "fc") if k in gone})
    # "ficou sem clube" e, semanas depois, o clube novo: é a mesma saída
    return [r for r in out if r["t"] or not any(left_for(r, x) for x in out)]


def left_for(gone: dict, x: dict) -> bool:
    if not x["t"] or x["k"] in ("emprestimo", "volta") or norm(x["n"]) != norm(gone["n"]) or norm(x["f"]) != norm(gone["f"]):
        return False
    return not gone["d"] or not x["d"] or 0 <= (dt.date.fromisoformat(x["d"]) - dt.date.fromisoformat(gone["d"])).days <= 120


def same_move(a: dict, b: dict) -> bool:
    if a.get("ti") and b.get("ti"):
        if a["ti"] != b["ti"]:
            return False
    elif norm(a["t"]) != norm(b["t"]) and not (norm(a["t"]) and norm(b["t"]) and (norm(a["t"]) in norm(b["t"]) or norm(b["t"]) in norm(a["t"]))):
        return False
    if a.get("fi") and b.get("fi") and a["fi"] != b["fi"]:
        return False
    if not a["d"] or not b["d"]:
        return True
    return abs((dt.date.fromisoformat(a["d"]) - dt.date.fromisoformat(b["d"])).days) <= 75


def update(lg: str, now: dt.datetime) -> None:
    name = f"transfers-{lg}.json"
    old, seen = load_saved(name), load_saved(f"transfers-{lg}-seen.json")
    if old.get("updated") and now - dt.datetime.fromisoformat(old["updated"]) < dt.timedelta(hours=HOURS) and "--force" not in sys.argv:
        print(f"transferências {lg}: menos de {HOURS} horas, nada a fazer")
        return
    league, players = load_saved(f"{lg}.json"), load_saved(f"players-{lg}.json")
    teams = [t for c in league["conferences"] for t in c["teams"]] + league.get("others", [])
    ids = {t["id"] for t in teams}
    # copa: o clube que também joga uma liga daqui já tem as transferências lá
    shared = {}
    for x in LEAGUES if futebol.is_cup(lg) else ():
        if not futebol.is_cup(x):
            shared.update({t["id"]: x for c in load_saved(f"{x}.json").get("conferences", []) for t in c["teams"] if t["id"] in ids})
    alone = [t for t in teams if t["id"] not in shared]
    year = max(now.year, league["season"])
    years = [year + 1, year] if now.month >= 11 else [year]
    since = f"{year - 1}-11-01"
    if futebol.LEAGUES[lg].get("split"):  # um artigo só cobre a janela do verão europeu e a de janeiro
        year = now.year if now.month >= 6 else now.year - 1
        years, since = [year], f"{year}-05-01"
    groups = [g for y in years for g in from_wikipedia(lg, y, alone, seen)]
    find = futebol.team_finder(teams, futebol.countries(lg, league["season"], teams))
    rows = finish(groups, teams, players, find)
    # artigo que não respondeu: valem as linhas da última vez
    lost = {(tid, y) for tid, y, got in groups if got is None}
    rows += [r for r in old.get("rows", []) if (r.get("o"), r.get("y")) in lost or r.get("s") == "espn"]
    rows += from_rosters(lg, league["season"], teams, players, seen, now.strftime("%Y-%m-%d"))
    for x in sorted(set(shared.values())):
        for r in load_saved(f"transfers-{x}.json").get("rows", []):
            if shared.get(r.get("fi")) or shared.get(r.get("ti")):
                # o id só vale para clube que está na copa: é ele que tem página lá
                rows.append({**{k: v for k, v in r.items() if k not in ("fi", "ti") or v in ids}, "o": x})
    same_names(rows, teams, find)
    if futebol.LEAGUES[lg].get("split"):  # o contrato acabou no meio do ano, mas ele renovou: já jogou pelo clube nesta temporada
        played = {(p["id"], p["t"]) for p in players if p.get("gp")}
        rows = [r for r in rows if r["t"] or r["k"] != "fim" or (r["d"] or "9") >= f"{year}-08" or (r.get("id"), r.get("fi")) not in played]
    rows = [r for r in merge(rows) if not r["d"] or r["d"] >= since]
    rows = [{k: v for k, v in r.items() if k not in ("w", "base")} for r in rows]
    if lost:  # sem o artigo do clube de onde ele saiu, vale a origem que já se sabia
        for r in (r for r in rows if not r["f"]):
            before = next((x for x in old.get("rows", []) if x["f"] and (x["n"], x["d"], x["t"]) == (r["n"], r["d"], r["t"])), {})
            r.update({k: before[k] for k in ("f", "fi", "fc") if k in before})
    rows.sort(key=lambda r: r["d"] or "", reverse=True)
    if old.get("rows") and len(rows) < len(old["rows"]) / 2 and old.get("year") == year:
        print(f"transferências {lg}: poucas linhas ({len(rows)}), mantém o arquivo anterior")
        return
    write(name, {"updated": now.isoformat(timespec="seconds"), "year": year, "rows": rows})
    write(f"transfers-{lg}-seen.json", seen)
    print(f"transferências {lg}: {len(rows)} linhas, {sum(1 for t, y, g in groups if g)} artigos com tabela, {len(lost)} sem resposta")


if __name__ == "__main__":
    for league_key in LEAGUES:
        update(league_key, dt.datetime.now(dt.timezone.utc))
