#!/usr/bin/env python3
"""Confere se alguma fonte parou e avisa por uma issue do GitHub, que chega por e-mail ao dono do repositório.

Cada arquivo de site/data guarda quando foi atualizado, e quem não consegue baixar mantém o arquivo e a data antigos. Então basta
olhar a idade: passou do limite, a fonte parou. A issue abre uma vez, muda se a lista mudar e fecha sozinha quando tudo volta.
Nos meses de ANUAL também abre a lista do que só muda à mão.

    python scripts/saude.py          # só mostra
    python scripts/saude.py --avisar # abre, atualiza ou fecha a issue (usa GITHUB_TOKEN e GITHUB_REPOSITORY)
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "site", "data")
DAY = 24
# arquivo: (o que é, chave da data, horas até avisar). O limite é umas três vezes o intervalo normal, para um dia ruim não virar aviso.
FILES = {
    "athletes-nba.json": ("Fichas dos jogadores da NBA", "updated", 3 * DAY),
    "athletes-nfl.json": ("Fichas dos jogadores da NFL", "updated", 3 * DAY),
    "contracts-nfl.json": ("Contratos da NFL (nflverse)", "updated", 4 * DAY),
    "depth-nfl.json": ("Depth chart da NFL", "updated", 3 * DAY),
    "draft/next.json": ("Próximo draft da NFL", "updated", 4 * DAY),
    "fantasy-nfl.json": ("Elencos do fantasy", "rosterAt", 2 * DAY),
    "portal-cfb.json": ("Transfer portal do college (CFBD)", "updated", 4 * DAY),
    "rankings-ufc.json": ("Rankings e campeões do UFC (Wikipedia)", "updated", 4 * DAY),
    "rates.json": ("Cotação das moedas", "updated", 4 * DAY),
    "stadiums.json": ("Estádios", "updated", 21 * DAY),
    "tapology-ufc.json": ("Links do Tapology (Wikidata)", "updated", 21 * DAY),
    **{f"transfers-{lg}.json": (f"Transferências ({name})", "updated", 4 * DAY)
       for lg, name in (("bra", "Brasileirão"), ("eng", "Premier League"), ("lib", "Libertadores"), ("ucl", "Champions"))},
}
SOURCE, YEARLY = "Uma fonte de dados parou", "Lista anual do site"
# mês em que a issue abre: o que conferir. Os nomes entre crases são o lugar no código.
ANUAL = {
    3: ["Teto salarial da NFL do ano (`CAP` em scripts/update_contracts.py)",
        "Formato do College Football Playoff da próxima temporada (texto e datas em site/tables.js e site/rules.js)",
        "Mudanças de regra da NFL e da NCAA (site/rules.js)",
        "Recordes da NFL que caíram na temporada (`NFL_SEASON_REC` e `NFL_CAREER_REC` em site/seasons.js)"],
    8: ["Onde assistir no Brasil: acordos de TV da temporada (site/game.js)",
        "Jogos da Netflix no Natal e no Thanksgiving (`NETFLIX_GAMES` em site/game.js)",
        "Preços iniciais do fantasy da NFL (`python3 scripts/fantasy.py --seed`)",
        "Rodadas do fantasy que valem (`EDITIONS` em scripts/fantasy.py)"],
}


def read(name):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def when(v):
    """Data gravada no arquivo: segundos ou texto ISO."""
    if isinstance(v, str) and v:
        d = dt.datetime.fromisoformat(v.replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)
    return dt.datetime.fromtimestamp(v, dt.timezone.utc) if v else None


def stopped(now, load=read):
    """[(nome, desde quando)] das fontes paradas."""
    out = []
    for name, (label, key, hours) in FILES.items():
        at = when(load(name).get(key))
        if not at or now - at > dt.timedelta(hours=hours):
            out.append((label, f"parado desde {at:%d/%m/%Y}" if at else "sem data de atualização"))
    seen = load("odds.json").get("seen", {})
    last = when(max(seen.values(), default=0))
    if not last or now - last > dt.timedelta(days=5):
        out.append(("Odds", f"parado desde {last:%d/%m/%Y}" if last else "sem data de atualização"))
    contracts = load("contracts-nfl.json")
    if contracts.get("season") and not contracts.get("cap"):
        out.append((f"Teto salarial da NFL de {contracts['season']}", "falta em `CAP`, no scripts/update_contracts.py"))
    return out


def failing(runs):
    """As três últimas rotinas que terminaram falharam?"""
    done = [r["conclusion"] for r in runs if r.get("conclusion") in ("success", "failure")][:3]
    return len(done) == 3 and set(done) == {"failure"}


def api(path, method="GET", body=None):
    req = urllib.request.Request(
        f"https://api.github.com/repos/{os.environ['GITHUB_REPOSITORY']}/{path}", method=method,
        data=json.dumps(body).encode() if body else None,
        headers={"Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}", "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def issues(state):
    # só as que a própria rotina abriu
    return [i for i in api(f"issues?state={state}&per_page=100") if "pull_request" not in i and i["user"]["login"] == "github-actions[bot]"]


def main():
    now = dt.datetime.now(dt.timezone.utc)
    bad = stopped(now)
    notify = "--avisar" in sys.argv
    if notify and failing(api("actions/workflows/update.yml/runs?status=completed&event=schedule&per_page=10")["workflow_runs"]):
        bad.insert(0, ("Rotina de atualização", "falhou nas três últimas vezes"))
    for label, text in bad:
        print(f"::warning::{label}: {text}")
    if not bad:
        print("fontes em dia")
    if not notify:
        return
    old = next((i for i in issues("open") if i["title"] == SOURCE), None)
    body = "\n".join(f"- **{label}**: {text}" for label, text in bad) + "\n\nO site continua no ar com os últimos dados. Esta página fecha sozinha quando tudo voltar."
    if bad and not old:
        api("issues", "POST", {"title": SOURCE, "body": body})
    elif bad and old["body"] != body:
        # comentário só para fonte nova na lista: é ele que manda outro e-mail
        new = set(re.findall(r"\*\*(.+?)\*\*", body)) - set(re.findall(r"\*\*(.+?)\*\*", old["body"] or ""))
        api(f"issues/{old['number']}", "PATCH", {"body": body})
        if new:
            api(f"issues/{old['number']}/comments", "POST", {"body": "Também parou: " + ", ".join(sorted(new))})
    elif not bad and old:
        api(f"issues/{old['number']}/comments", "POST", {"body": "Tudo voltou a atualizar."})
        api(f"issues/{old['number']}", "PATCH", {"state": "closed"})
    if now.month in ANUAL:
        title = f"{YEARLY}: {now:%m/%Y}"
        if not any(i["title"] == title for i in issues("all")):
            api("issues", "POST", {"title": title, "body": "O que só muda à mão:\n\n" + "\n".join(f"- [ ] {x}" for x in ANUAL[now.month])})


if __name__ == "__main__":
    main()
