#!/usr/bin/env python3
"""Transfer portal do college football, do CollegeFootballData (a ESPN não tem).
Grava site/data/portal-cfb.json com as duas últimas janelas. São 2 chamadas ao CFBD, no máximo a cada 20 horas
(o plano grátis dá 1.000 por mês, divididas com o cfbd.py). Sem CFBD_API_KEY, não faz nada.
"""
import json
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor

from cfbd import MAX_AGE, _get
from espn_search import key as name_key, players
from update_depth import DATA, get

OUT = os.path.join(DATA, "portal-cfb.json")
FOUND = "portal-cfb-ids.json"  # buscas já feitas; o site não lê este arquivo
TEAMS = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams?limit=2000"
ATHLETE = "https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/athletes/{}"
# posições parecidas no CFBD e na ESPN, para não trocar um jogador por um xará
GROUPS = [{"QB"}, {"RB", "FB", "APB"}, {"WR", "TE", "ATH"}, {"OL", "OT", "OG", "G", "C", "IOL", "T"},
          {"DL", "DT", "DE", "NT", "EDGE", "LB", "OLB", "ILB"}, {"DB", "CB", "S", "FS", "SS", "SAF"}, {"K", "PK", "P", "LS"}]
RETRY = 14 * 86400  # quem não foi achado é procurado de novo depois de 2 semanas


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


def same_pos(a, b):
    return any(a in g and b in g for g in GROUPS)


def find_player(name, pos, schools, moved):
    """Id da ESPN pelo nome completo e pelo time; None se não achou, False se a busca falhou."""
    found = players(name)
    if found is None:
        return False
    hits = [x for x in found if x[1] == "cfb" and name_key(x[2]) == name_key(name)]
    for i, _, _, team in hits:
        if any(team == s or team.startswith(s + " ") for s in schools):
            return i
    # saiu do time e já aparece em outro: só vale se o nome é único, recente e da mesma posição
    if not moved and len(hits) == 1 and int(hits[0][0]) > 4300000:
        a = get(ATHLETE.format(hits[0][0]))
        if a is None:
            return False
        if same_pos(pos, (a.get("position") or {}).get("abbreviation")):
            return hits[0][0]
    return None


def fill_ids(rows, old, names):
    """Procura na ESPN quem não está nos elencos do site. O resultado fica guardado, então cada um é buscado uma vez só."""
    now = int(time.time())
    seen = {k: v for k, v in old.items() if v[0] or now - v[1] < RETRY}
    todo = {}
    for r in rows:
        if not r[6]:
            todo[f"{r[1]}|{r[3]}|{r[4] or ''}"] = r
    new = {k: r for k, r in todo.items() if k not in seen}

    def one(r):
        return find_player(r[1], r[2], [names.get(x, x) for x in (r[3], r[4]) if x], bool(r[4]))

    with ThreadPoolExecutor(6) as ex:
        for k, i in zip(new, ex.map(one, new.values())):
            if i is not False:
                seen[k] = [i, now]
    seen = {k: seen[k] for k in todo if k in seen}
    for r in rows:
        if not r[6]:
            r[6] = (seen.get(f"{r[1]}|{r[3]}|{r[4] or ''}") or [None])[0]
    print(f"portal: {len(new)} buscas, {sum(1 for r in rows if r[6])} de {len(rows)} com id")
    return seen


def logos(rows, old):
    """Time de fora da FBS -> id da ESPN, só para o logo."""
    d = get(TEAMS)
    try:
        teams = [t["team"] for t in d["sports"][0]["leagues"][0]["teams"]]
    except (TypeError, KeyError, IndexError):
        return old
    by = {}
    for field in ("location", "shortDisplayName", "nickname", "displayName"):
        for t in teams:
            if t.get(field) and t.get("logos"):
                by.setdefault(norm(t[field]), t["id"])
    schools = sorted({x for r in rows for x in r[3:5] if x and not x.isdigit()})
    return {x: by[norm(x)] for x in schools if norm(x) in by}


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
    teams = [t for c in cfb.get("conferences", []) for t in c["teams"]]
    find = team_finder(teams)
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
    found = fill_ids(rows, read(FOUND, {}), {t["id"]: t["name"] for t in teams})
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"updated": int(time.time()), "rows": rows, "logos": logos(rows, old.get("logos", {}))}, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(DATA, FOUND), "w", encoding="utf-8") as f:
        json.dump(found, f, ensure_ascii=False, separators=(",", ":"))
    print(f"portal: {len(rows)} jogadores")


if __name__ == "__main__":
    main()
