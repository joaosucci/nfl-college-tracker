#!/usr/bin/env python3
"""Transfer portal do college football, do CollegeFootballData (a ESPN não tem).
Grava site/data/portal-cfb.json com as duas últimas janelas. São 2 chamadas, no máximo a cada 20 horas
(o plano grátis dá 1.000 por mês, divididas com o cfbd.py). Sem CFBD_API_KEY, não faz nada.
"""
import json
import os
import re
import sys
import time

from cfbd import MAX_AGE, _get
from update_depth import DATA

OUT = os.path.join(DATA, "portal-cfb.json")


def norm(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def read(name, default):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def team_finder(teams):
    """Nome do time no CFBD -> id da ESPN. Time de fora da FBS fica sem id (o site mostra só o nome)."""
    short = {norm(t["short"]): t["id"] for t in teams}

    def find(name):
        n = norm(name)
        if not n:
            return None
        if n in short:
            return short[n]
        # "Florida Atlantic" -> "Florida Atlantic Owls"; o que sobra tem de ser só o mascote
        hits = [t["id"] for t in teams if t["name"].lower().startswith(name.lower() + " ")]
        return hits[0] if len(hits) == 1 else None

    return find


def main():
    old = read("portal-cfb.json", {})
    key = os.environ.get("CFBD_API_KEY", "").strip()
    if not key:
        print("portal: sem CFBD_API_KEY, pulando")
        return
    if "--force" not in sys.argv and time.time() - old.get("updated", 0) < MAX_AGE:
        print("portal-cfb.json tem menos de 20 horas, nada a fazer")
        return
    cfb = read("cfb.json", {})
    find = team_finder([t for c in cfb.get("conferences", []) for t in c["teams"]])
    ids = {(norm(p["n"]), str(p["t"])): str(p["id"]) for p in read("players-cfb.json", []) if p.get("n")}
    rows = []
    # a janela de janeiro de 2027 é o ano 2027 no CFBD
    for year in (cfb["season"], cfb["season"] + 1):
        for r in _get("/player/portal", {"year": year}, key):
            name = f"{r.get('firstName') or ''} {r.get('lastName') or ''}".strip()
            src, dst = r.get("origin"), r.get("destination")
            fid, tid = find(src), find(dst)
            pid = next((ids[(norm(name), t)] for t in (tid, fid) if (norm(name), t) in ids), None)
            # data, nome, posição, de (id ou nome), para (id, nome ou null), estrelas, id do jogador
            rows.append([(r.get("transferDate") or "")[:10], name, r.get("position"), fid or src, tid or dst, r.get("stars"), pid])
    if len(rows) < len(old.get("rows", [])) // 3 or not rows:
        print("portal: poucas linhas, mantém o arquivo anterior")
        return
    rows.sort(key=lambda r: r[0], reverse=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"updated": int(time.time()), "rows": rows}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"portal: {len(rows)} jogadores")


if __name__ == "__main__":
    main()
