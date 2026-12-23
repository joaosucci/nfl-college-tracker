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
MONTHS = {m: i for i, m in enumerate("january february march april may june july august september october november december".split(), 1)}
HEAD = re.compile(r"^(=+)[ \t]*((?:transfers?|loan(?:s|ed)?)?[ \t]*(?:in|out)|released(?:[ \t]*/[^=\n]*)?)[ \t]*=+[ \t]*$", re.I | re.M)
YOUTH = re.compile(r"academy|under-?\d|\bu-?\d\d|b team|youth|reserves|women", re.I)  # subtítulo dentro da tabela: base e time feminino
NOTE = re.compile(r"\{\{\s*(?:efn|refn)\s*\|(?:\s*\w+\s*=[^|{}]*\|)*([^{}]*)\}\}", re.I)  # nota de rodapé: só interessa no valor
REF = re.compile(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", re.S)


def day_of(text: str) -> str | None:
    month = lambda x: MONTHS.get(x.lower()) or next((n for name, n in MONTHS.items() if len(x) >= 3 and name.startswith(x.lower())), None)  # noqa: E731
    m = re.search(r"(\d{1,2}) ([A-Z][a-z]+)\.? (\d{4})", text)
    if m and month(m[2]):
        return f"{m[3]}-{month(m[2]):02}-{int(m[1]):02}"
    m = re.search(r"([A-Z][a-z]+)\.? (\d{1,2}), (\d{4})", text)
    if m and month(m[1]):
        return f"{m[3]}-{month(m[1]):02}-{int(m[2]):02}"
    m = re.search(r"\b(20\d\d)-(\d\d)-(\d\d)\b", text) or re.search(r"\{\{dts\|(20\d\d)\|(\d+)\|(\d+)", text)
    return f"{m[1]}-{int(m[2]):02}-{int(m[3]):02}" if m else None


def cells_of(chunk: str) -> list:
    """[(texto sem os atributos, rowspan, colspan)] das células de uma linha de tabela."""
    out = []
    chunk = re.sub(r"\{\{[^{}]*\}\}", lambda m: m[0].replace("||", "|"), chunk)  # {{sort||GK}} não separa células
    for c in re.split(r"\n[|!](?!\})|\|\||!!", "\n" + chunk.strip("\n"))[1:]:
        attrs = re.match(r"(?:[^\[{|]|\{\{[^{}]*\}\})*=(?:[^\[{|]|\{\{[^{}]*\}\})*\|(?!\|)", c)
        size = lambda k: int((re.search(rf"{k}\s*=\s*[\"']?(\d+)", attrs[0] if attrs else "") or [0, 1])[1])  # noqa: E731
        out.append(((c[attrs.end():] if attrs else c).strip(), size("rowspan"), size("colspan")))
    return out


def tables(body: str) -> list:
    """Tabelas do trecho, cada uma como lista de linhas: ("head", células), ("section", texto) ou ("row", células, linha original).
    As células mescladas voltam a ocupar o lugar delas em cada linha."""
    out = []
    for raw in re.findall(r"^\{\|.*?(?=^[ \t]*\|\}|\Z)", body, re.S | re.M):
        rows, held, width = [], {}, 0
        for chunk in re.split(r"\n\|-[^\n]*", raw):
            clean = NOTE.sub("\x01\\1\x02", REF.sub("", chunk))
            at = re.search(r"\n[|!]", clean)
            cells = cells_of(clean[at.start():]) if at else []
            if not cells:
                continue
            if "\n!" in clean and not re.search(r"\n\|", clean):
                if len(cells) >= 3:
                    rows.append(("head", [words(c) for c, *_ in cells]))
                    held, width = {}, len(cells)
                else:
                    rows.append(("section", words(cells[0][0])))
                continue
            if len(cells) == 1 and cells[0][2] > 2:
                rows.append(("section", words(cells[0][0])))
                continue
            row = []
            while cells or (len(row) < width and len(row) in held):
                i = len(row)
                if i in held:
                    text, left = held[i]
                    held[i] = (text, left - 1)
                    if left <= 1:
                        del held[i]
                    row.append(text)
                    continue
                text, down, across = cells.pop(0)
                for n in range(across):
                    if down > 1:
                        held[i + n] = (text, down - 1)
                    row.append(text)
            rows.append(("row", row, chunk))
        out.append(rows)
    return out


def words(cell: str) -> str:
    """Só o texto, com o que importa das predefinições."""
    cell = re.sub(r"\{\{\s*(?:sort|nts|small|nowrap|abbr|dts)\s*\|([^{}]*)\}\}", lambda m: next((x for x in reversed(m[1].split("|")) if x.strip()), ""), cell, flags=re.I)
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


def kind(text: str, loan: bool) -> str:
    """volta (fim de empréstimo), emprestimo, fim (de contrato), livre ou compra."""
    t = text.lower()
    if re.search(r"loan (return|end|spell end)|return(ed|ing)? (from|to|of)|end of (the )?loan|loan expired|back from loan", t):
        return "volta"
    if re.search(r"loan made permanent|permanent|option|purchase|bought", t):
        return "compra"
    if loan or "loan" in t:
        return "emprestimo"
    if re.search(r"end(ed)? of contract|contract (end|expir|terminat)|rescind|releas|mutual|retire", t):
        return "fim"
    if re.search(r"\bfree\b", t):
        return "livre"
    return "compra"


def country(cell: str) -> str:
    m = re.search(r"\{\{\s*(?:#invoke:\s*flag\s*\|\s*\w+|flagg\s*\|\s*\w+|flag ?icon|fbaicon|fbicon|flagdeco|flag)\s*\|\s*([A-Za-z ]{3,})", cell, re.I)
    return m[1].strip().lower()[:3] if m and len(m[1].strip()) == 3 else ""


COLS = (("n", r"^(player|name)"), ("p", r"^pos"), ("d", r"^((entry|exit|transfer|start|effective) )?date( from)?$|^start$"),
        ("c", r"^(?!date|join).*\b(from|to)\b|^(from|to|club)|(subsequent|new|next) club"), ("v", r"fee|value"), ("k", r"^type|^notes?"))


def club_rows(raw: str, linked: bool = False) -> list:
    """[(entrada?, linha)] das tabelas de entradas, saídas e dispensas do artigo. Da base, só quem teve valor divulgado.
    linked = os artigos misturam a base com o time principal: quem não tem artigo próprio na Wikipedia conta como da base."""
    out = []
    raw = re.sub(r"<!--.*?-->", "", raw, flags=re.S)
    raw = re.sub(r"^(==+)[^=\n]*\bwomen\b[^=\n]*==+[ \t]*$.*?(?=^==?[^=]|\Z)", "", raw, flags=re.S | re.M | re.I)  # clube com os dois times no mesmo artigo
    for m in HEAD.finditer(raw):
        after = raw[m.end():]
        stop = re.search(rf"\n={{1,{len(m[1])}}}[^=]", after)  # os subtítulos (verão, inverno) ficam
        title = m[2].lower()
        for table in tables(after[:stop.start()] if stop else after):
            cols, youth = {}, False
            for kind_of, cells, *rest in table:
                if kind_of == "section":
                    youth = bool(YOUTH.search(cells))
                elif kind_of == "head":
                    cols = {}
                    for i, h in enumerate(cells):
                        key = next((k for k, pat in COLS if k not in cols and re.search(pat, h.strip(), re.I)), None)
                        if key:
                            cols[key] = i
                elif "n" in cols and "c" in cols and len(cells) > max(cols["n"], cols["c"]):
                    row = club_row(lambda k: cells[cols[k]] if k in cols and cols[k] < len(cells) else "", title, rest[0], "d" in cols)
                    if row and (row["v"] or not (youth or linked and "[[" not in cells[cols["n"]])):
                        out.append((title.endswith("in"), row))
    return out


def club_row(get, title: str, chunk: str, dated: bool) -> dict | None:
    """Uma linha da tabela; get(coluna) é o texto da célula, title é o título da seção."""
    name, club = (words(re.sub(r"\x01.*?\x02", "", get(k), flags=re.S)) for k in ("n", "c"))
    if re.search(r"\(\s*\[\[20\d\d", get("c")) or re.search(r"\([^)]*(liga|league)[^)]*\)$", club, re.I):  # "Bayer Leverkusen (Bundesliga)"
        club = re.sub(r"\s*\([^)]*\)$", "", club)
    if not name or "|" in name + club or max(len(name), len(club)) > 45:  # marcação que não soubemos ler
        return None
    cites = [x for x in (day_of(r) for r in re.findall(r"\|\s*date\s*=\s*([^|}]+)", chunk)) if x]
    terms = f"{words(get('v'))} {words(get('k'))}"
    free_agent = re.search(r"unattached|free agent|retire|released|without club|^[-–—?]*$|^none$|tbd|tbc|^n/a$", club, re.I)
    return {"d": day_of(get("d")) if dated else min(cites, default=None), "n": name, "p": position(words(get("p"))),
            "club": "" if free_agent else club, "c": country(get("c")), "k": "fim" if title.startswith("released") else kind(terms, "loan" in title), "v": money(terms)}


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
        for title in ([pages[key]] if pages.get(key) else [futebol.LEAGUES[lg]["club_wiki"].format(y=futebol.span(lg, year), club=c) for c in names.get(t["id"], [])[:3]]):
            raw = futebol.wiki_page(title)
            time.sleep(1)  # a Wikipedia recusa pedidos em sequência
            go = re.match(r"#REDIRECT\s*\[\[([^\]#]+)", raw or "", re.I)
            if go:
                title, raw = go[1], futebol.wiki_page(go[1])
            if raw:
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


def finish(groups: list, teams: list, players: list) -> list:
    """Linhas do site: acha os ids dos times e dos jogadores."""
    names = {t["id"]: t["short"] for t in teams}
    ids = {norm(n): t["id"] for t in teams for n in (t["name"], t["short"])}
    find = lambda club: ids.get(futebol.WIKI_TEAM.get(norm(club), norm(club)))  # noqa: E731
    people = {}
    for p in players:
        people.setdefault(norm(p["n"]), []).append(p)
    out = []
    for tid, year, rows in groups:
        for came, r in rows or []:
            other = find(r["club"])
            a, b = (other, tid) if came else (tid, other)
            row = {"d": r["d"], "n": r["n"], "p": r["p"], "k": r["k"], "v": r["v"], "y": year, "o": tid}
            for k, i, side in (("f", a, not came), ("t", b, came)):
                row[k] = names[i] if i else r["club"]
                if i:
                    row[f"{k}i"] = i
                elif not side and r["c"]:
                    row[f"{k}c"] = r["c"]
            same = people.get(norm(r["n"]), [])
            hit = [p for p in same if {p["t"], *(c[0] for c in p.get("c", []))} & {a, b}]  # xará de outro clube não serve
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


def merge(rows: list) -> list:
    """Tira as repetidas: a mesma transferência aparece no artigo dos dois clubes e no elenco da ESPN."""
    out = []
    for r in sorted(rows, key=lambda r: (r.get("s") == "espn", not r.get("v"), not r.get("d"))):
        twin = next((x for x in out if (norm(x["n"]) == norm(r["n"]) or (r.get("id") and r.get("id") == x.get("id"))) and same_move(x, r)), None)
        if twin:
            for k, v in r.items():
                if v and not twin.get(k):
                    twin[k] = v
        else:
            out.append(dict(r))
    # o clube novo diz só que ele estava livre: de onde saiu está na linha da dispensa
    for x in out:
        gone = next((r for r in out if not x["f"] and x["t"] and r["f"] and not r["t"] and left_for(r, {**x, "f": r["f"]})), None)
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
    for x in futebol.LEAGUES if futebol.is_cup(lg) else ():
        if not futebol.is_cup(x):
            shared.update({t["id"]: x for c in load_saved(f"{x}.json").get("conferences", []) for t in c["teams"] if t["id"] in ids})
    alone = [t for t in teams if t["id"] not in shared]
    year = max(now.year, league["season"])
    years = [year + 1, year] if now.month >= 11 else [year]
    since = f"{year - 1}-11-01"
    if futebol.LEAGUES[lg].get("split"):  # um artigo só cobre a janela do verão europeu e a de janeiro
        year = now.year if now.month >= 6 else now.year - 1
        years, since = [year], f"{year}-06-01"
    groups = [g for y in years for g in from_wikipedia(lg, y, alone, seen)]
    rows = finish(groups, teams, players)
    # artigo que não respondeu: valem as linhas da última vez
    lost = {(tid, y) for tid, y, got in groups if got is None}
    rows += [r for r in old.get("rows", []) if (r.get("o"), r.get("y")) in lost or r.get("s") == "espn"]
    rows += from_rosters(lg, league["season"], teams, players, seen, now.strftime("%Y-%m-%d"))
    for x in sorted(set(shared.values())):
        for r in load_saved(f"transfers-{x}.json").get("rows", []):
            if shared.get(r.get("fi")) or shared.get(r.get("ti")):
                # o id só vale para clube que está na copa: é ele que tem página lá
                rows.append({**{k: v for k, v in r.items() if k not in ("fi", "ti") or v in ids}, "o": x})
    rows = [r for r in merge(rows) if not r["d"] or r["d"] >= since]
    rows.sort(key=lambda r: r["d"] or "", reverse=True)
    if old.get("rows") and len(rows) < len(old["rows"]) / 2 and old.get("year") == year:
        print(f"transferências {lg}: poucas linhas ({len(rows)}), mantém o arquivo anterior")
        return
    write(name, {"updated": now.isoformat(timespec="seconds"), "year": year, "rows": rows})
    write(f"transfers-{lg}-seen.json", seen)
    print(f"transferências {lg}: {len(rows)} linhas, {sum(1 for t, y, g in groups if g)} artigos com tabela, {len(lost)} sem resposta")


if __name__ == "__main__":
    for league_key in futebol.LEAGUES:
        update(league_key, dt.datetime.now(dt.timezone.utc))
