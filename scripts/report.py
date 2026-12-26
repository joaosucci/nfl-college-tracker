"""Report automático da rodada: os 10 destaques (jogadores e times), calculados pelos números.

NFL: a última semana com todos os jogos encerrados. College: os jogos encerrados nos últimos 7 dias
(na pós-temporada são os bowls). NBA: os dois últimos dias de jogos. Futebol: a última rodada. Cada report só é recalculado quando muda o conjunto de jogos,
para não repetir as ~16 chamadas de box score a cada rodada da rotina.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re

import futebol
import solo
import translate

SITE = "https://site.api.espn.com/apis/site/v2/sports"
SLUG = {"nfl": "football/nfl", "cfb": "football/college-football", "nba": "basketball/nba", **{lg: x["path"] for lg, x in futebol.LEAGUES.items()}, **{lg: m.PATH for lg, m in solo.LEAGUES.items()}}
NATIVE = {*futebol.LEAGUES, *(lg for lg, m in solo.LEAGUES.items() if m.NEWS_PT)}  # ligas com notícias da ESPN do Brasil
PT = "lang=pt&region=br"  # no futebol a ESPN manda as notícias e os lances em português


def _num(v):
    try:
        return float(str(v).split("/")[0].split("-")[0])
    except ValueError:
        return 0.0


def _int(v):
    return int(round(_num(v)))


def _brief(comp):
    """Placar curto 'SF 31 x 20 ARI' e infos dos dois times."""
    teams = []
    for c in comp["competitors"]:
        t = c["team"]
        rec = (c.get("records") or c.get("record") or [{}])
        rec = rec[0].get("summary") or rec[0].get("displayValue") if rec else ""
        lines = [_num(l.get("value", l.get("displayValue", 0))) for l in c.get("linescores", [])]
        teams.append({"id": str(t["id"]), "abbr": t.get("abbreviation"), "name": t.get("displayName"), "score": _int(c.get("score", 0)),
                      "home": c.get("homeAway") == "home", "winner": bool(c.get("winner")), "record": rec or "", "lines": lines})
    away = next((t for t in teams if not t["home"]), teams[0])
    home = next((t for t in teams if t["home"]), teams[-1])
    return away, home, f"{away['abbr']} {away['score']} x {home['score']} {home['abbr']}"


def _pct(rec: str, won: bool, adjust: bool):
    """Aproveitamento antes do jogo (tira o resultado do próprio jogo do registro)."""
    try:
        parts = [int(x) for x in rec.split("-")]
    except ValueError:
        return None
    w, l, t = (parts + [0, 0, 0])[:3]
    if adjust:
        if won:
            w -= 1
        else:
            l -= 1
    g = w + l + t
    return (w + t / 2) / g if g > 0 else None


def _player_items(lg, box, game_txt, event_id):
    out = []
    for side in box.get("players", []):
        tid = str(side["team"]["id"])
        tabbr = side["team"].get("abbreviation")
        for cat in side.get("statistics", []):
            keys = cat.get("keys") or []
            for a in cat.get("athletes", []):
                s = dict(zip(keys, a.get("stats", [])))
                ath = a.get("athlete", {})
                pid, name = str(ath.get("id")), ath.get("displayName")
                base = {"kind": "player", "lg": lg, "id": pid, "name": name, "team": tid, "teamAbbr": tabbr, "game": game_txt, "event": event_id}
                n = cat["name"]
                if n == "passing":
                    yds, td, it = _int(s.get("passingYards")), _int(s.get("passingTouchdowns")), _int(s.get("interceptions"))
                    if (yds >= 325 or td >= 4) and it <= 1:
                        out.append({**base, "cat": "pass", "score": yds / 100 * 2 + td * 3 - it * 2, "title": f"{name} comandou o ataque pelo ar",
                                    "line": f"{s.get('completions/passingAttempts', '')}, {yds} jardas, {td} TD, {it} INT"})
                elif n == "rushing":
                    yds, td = _int(s.get("rushingYards")), _int(s.get("rushingTouchdowns"))
                    if yds >= 120 or (yds >= 80 and td >= 2):
                        out.append({**base, "cat": "rush", "score": yds / 100 * 6 + td * 3, "title": f"{name} dominou no chão",
                                    "line": f"{_int(s.get('rushingAttempts'))} corridas, {yds} jardas, {td} TD"})
                elif n == "receiving":
                    yds, td = _int(s.get("receivingYards")), _int(s.get("receivingTouchdowns"))
                    if yds >= 120 or (yds >= 80 and td >= 2):
                        out.append({**base, "cat": "rec", "score": yds / 100 * 6 + td * 3, "title": f"{name} foi o alvo preferido",
                                    "line": f"{_int(s.get('receptions'))} recepções, {yds} jardas, {td} TD"})
                elif n == "defensive":
                    sk, tk, dtd = _num(s.get("sacks")), _int(s.get("totalTackles")), _int(s.get("defensiveTouchdowns"))
                    if sk >= 2 or tk >= 14 or dtd:
                        out.append({**base, "cat": "def", "score": sk * 5 + max(0, tk - 8) * 0.6 + dtd * 6, "title": f"{name} foi um pesadelo para o ataque",
                                    "line": f"{tk} tackles, {sk:g} sacks" + (f", {dtd} TD defensivo" if dtd else "")})
                elif n == "interceptions":
                    it, td = _int(s.get("interceptions")), _int(s.get("interceptionTouchdowns", 0))
                    if it >= 2 or td:
                        out.append({**base, "cat": "def", "score": it * 5 + td * 5, "title": f"{name} roubou a bola" + (" e fez pick-six" if td else ""),
                                    "line": f"{it} interceptions" + (f", {td} TD" if td else "")})
    return out


NBA_STATS = {"points": "pontos", "rebounds": "rebotes", "assists": "assistências", "steals": "roubos", "blocks": "tocos"}


def _nba_player_items(lg, box, game_txt, event_id):
    out = []
    for side in box.get("players", []):
        for cat in side.get("statistics", []):
            for a in cat.get("athletes", []):
                if not a.get("stats"):
                    continue  # não jogou
                s = dict(zip(cat.get("keys") or [], a["stats"]))
                v = {k: _int(s.get(k)) for k in NBA_STATS}
                pts, reb, ast, tens = v["points"], v["rebounds"], v["assists"], sum(x >= 10 for x in v.values())
                threes = _int(s.get("threePointFieldGoalsMade-threePointFieldGoalsAttempted"))
                name = a["athlete"].get("displayName")
                if tens >= 3:
                    cat_, title = "td3", f"{name} fez um triple-double"
                elif pts >= 40:
                    cat_, title = "pts", f"{name} passou dos 40 pontos" if pts > 40 else f"{name} fez 40 pontos"
                elif threes >= 8:
                    cat_, title = "tp", f"{name} acertou {threes} bolas de 3"
                elif reb >= 18:
                    cat_, title = "reb", f"{name} dominou o garrafão"
                elif ast >= 15:
                    cat_, title = "ast", f"{name} distribuiu {ast} assistências"
                elif v["blocks"] >= 6 or v["steals"] >= 6:
                    cat_, title = "def", f"{name} parou o ataque"
                elif pts >= 34:
                    cat_, title = "pts", f"{name} comandou o ataque"
                else:
                    continue
                line = ", ".join(f"{v[k]} {pt}" for k, pt in NBA_STATS.items() if v[k] >= (3 if k in ("steals", "blocks") else 1) or k == "points")
                score = (pts + 1.2 * reb + 1.5 * ast + 3 * v["steals"] + 3 * v["blocks"]) / 4 + (4 if tens >= 3 else 0)
                out.append({"kind": "player", "lg": lg, "id": str(a["athlete"]["id"]), "name": name, "team": str(side["team"]["id"]), "teamAbbr": side["team"].get("abbreviation"),
                            "game": game_txt, "event": event_id, "cat": cat_, "score": score, "title": title, "line": line + (f", {threes} de 3" if cat_ == "tp" else "")})
    return out


def _nba_team_items(lg, away, home, game_txt, event_id):
    win, lose = (away, home) if away["score"] > home["score"] else (home, away)
    margin, extra = win["score"] - lose["score"], len(win["lines"]) - 4
    base = {"kind": "team", "lg": lg, "id": win["id"], "name": win["name"], "game": game_txt, "event": event_id, "cat": "team"}
    out = []
    if margin >= 30:
        out.append({**base, "score": margin / 2, "title": f"{win['name']} atropelou o {lose['name']}", "line": f"Vitória por {margin} pontos ({game_txt})"})
    pw, pl = _pct(win["record"], True, True), _pct(lose["record"], False, True)
    if pw is not None and pl is not None and pl - pw >= 0.3:
        out.append({**base, "score": (pl - pw) * 40, "title": f"Zebra: {win['name']} derrubou o {lose['name']}", "line": f"{game_txt}. Antes do jogo: {pw:.0%} de vitórias contra {pl:.0%}"})
    behind = max((sum(lose["lines"][:n]) - sum(win["lines"][:n]) for n in (1, 2, 3)), default=0)
    if behind >= 12:
        out.append({**base, "score": behind, "title": f"Virada do {win['name']}", "line": f"Chegou a fechar um quarto perdendo por {behind:g} e venceu ({game_txt})"})
    if extra > 0:
        out.append({**base, "score": 12 + 3 * extra, "title": f"{win['name']} venceu na prorrogação", "line": game_txt if extra == 1 else f"{game_txt}, depois de {extra} prorrogações"})
    return out


def _team_items(lg, away, home, game_txt, event_id, adjust_records):
    out = []
    win = away if away["winner"] else home if home["winner"] else None
    if not win:
        return out
    lose = home if win is away else away
    margin = win["score"] - lose["score"]
    base = {"kind": "team", "lg": lg, "id": win["id"], "name": win["name"], "game": game_txt, "event": event_id}
    if margin >= 21:
        out.append({**base, "cat": "team", "score": margin / 2, "title": f"{win['name']} atropelou o {lose['name']}", "line": f"Vitória por {margin} pontos ({game_txt})"})
    pw, pl = _pct(win["record"], True, adjust_records), _pct(lose["record"], False, adjust_records)
    if pw is not None and pl is not None and pl - pw >= 0.2:
        out.append({**base, "cat": "team", "score": (pl - pw) * 40, "title": f"Zebra: {win['name']} derrubou o {lose['name']}", "line": f"{game_txt}. Antes do jogo: {pw:.0%} de vitórias contra {pl:.0%}"})
    if len(win["lines"]) >= 3 and len(lose["lines"]) >= 3:
        deficit = sum(lose["lines"][:3]) - sum(win["lines"][:3])
        if deficit >= 10:
            out.append({**base, "cat": "team", "score": deficit * 1.5, "title": f"Virada do {win['name']}", "line": f"Perdia por {deficit:g} no fim do 3º quarto e venceu ({game_txt})"})
    total = win["score"] + lose["score"]
    if total >= 65:
        out.append({**base, "cat": "team", "score": total / 7, "title": f"Tiroteio entre {away['name']} e {home['name']}", "line": f"{total} pontos no jogo ({game_txt})"})
    if margin <= 3 and len(win["lines"]) > 4:
        out.append({**base, "cat": "team", "score": 8, "title": f"{win['name']} venceu na prorrogação", "line": game_txt})
    return out


def _soccer_player_items(lg, summ, game_txt, event_id):
    out = []
    for side in summ.get("rosters", []):
        for a in side.get("roster", []):
            s = {x["name"]: _int(x.get("value")) for x in a.get("stats", [])}
            g, ast, saves, against = (s.get(k, 0) for k in ("totalGoals", "goalAssists", "saves", "goalsConceded"))
            name = a["athlete"].get("displayName")
            if g >= 3:
                cat, score, title = "goal", 14 + 4 * g, f"{name} fez {g} gols" if g > 3 else f"{name} fez um hat-trick"
            elif g + ast >= 3:
                cat, score, title = "goal", 11 + 3 * g + 2 * ast, f"{name} participou de {g + ast} gols"
            elif g == 2:
                cat, score, title = "goal", 14 + ast, f"{name} marcou duas vezes"
            elif saves >= 6 and against <= 1:
                cat, score, title = "gk", 6 + saves - 2 * against, f"{name} fechou o gol"
            else:
                continue
            parts = [(g, "gol", "gols"), (ast, "assistência", "assistências"), (saves if cat == "gk" else 0, "defesa", "defesas")]
            line = ", ".join(f"{n} {one if n == 1 else many}" for n, one, many in parts if n)
            out.append({"kind": "player", "lg": lg, "id": str(a["athlete"]["id"]), "name": name, "team": str(side["team"]["id"]), "teamAbbr": side["team"].get("abbreviation"),
                        "game": game_txt, "event": event_id, "cat": cat, "score": score, "title": title, "line": line})
    return out


def _soccer_team_items(lg, summ, home, away, game_txt, event_id, places):
    """places = {time: posição na tabela}, vazio nas primeiras rodadas, quando a posição ainda não diz nada."""
    base = {"kind": "team", "lg": lg, "game": game_txt, "event": event_id, "cat": "team"}
    out, total = [], home["score"] + away["score"]
    if home["score"] != away["score"]:
        win, lose = (home, away) if home["score"] > away["score"] else (away, home)
        base.update(id=win["id"], name=win["name"])
        margin = win["score"] - lose["score"]
        if margin >= 3:
            out.append({**base, "score": 9 + 2 * margin, "title": f"Goleada: {win['name']} {win['score']} a {lose['score']}", "line": game_txt})
        half = {str(c["team"]["id"]): _int((c.get("linescores") or [{}])[0].get("displayValue", 0)) for c in summ["header"]["competitions"][0]["competitors"]}
        behind = half.get(lose["id"], 0) - half.get(win["id"], 0)
        if behind > 0:
            out.append({**base, "score": 11 + 2 * behind, "title": f"{win['name']} venceu de virada", "line": f"Perdia por {half[lose['id']]} a {half[win['id']]} no intervalo ({game_txt})"})
        up = places.get(win["id"], 0) - places.get(lose["id"], 0)
        if up >= 10:
            out.append({**base, "score": 3 + up, "title": f"Zebra: {win['name']} derrubou quem está no alto", "line": f"{game_txt}. {places[win['id']]}º contra {places[lose['id']]}º na tabela"})
    if total >= 6:
        out.append({**base, "id": home["id"], "name": home["name"], "score": 6 + total, "title": f"{home['name']} e {away['name']} fizeram {total} gols", "line": game_txt})
    return out


def _short(txt, n=160):
    """Só o começo do resumo (o texto completo fica no link da ESPN)."""
    txt = (txt or "").strip().lstrip("—- ").strip()
    return txt if len(txt) <= n else txt[: n].rsplit(" ", 1)[0] + "…"


def news(get_json, lg, n=8):
    try:
        d = get_json(f"{SITE}/{SLUG[lg]}/news?limit=60{'&' + PT if lg in NATIVE else ''}")
    except Exception:  # noqa: BLE001
        return []
    out, about = [], futebol.LEAGUES.get(lg, {}).get("words")
    for a in d.get("articles", []):
        url = ((a.get("links") or {}).get("web") or {}).get("href", "")
        if not a.get("headline") or not url or "/betting/" in url or "/fantasy/" in url:
            continue
        if lg in NATIVE and a.get("type") == "Media":
            continue  # vídeo
        if about and not re.search(rf"\b({about})\b", f"{a['headline']} {a.get('description') or ''}"):
            continue
        out.append({"headline": a["headline"], "desc": _short(a.get("description")), "url": url.replace("http://", "https://"),
                    "published": a.get("published"), "kind": (_news_kind_pt if lg in NATIVE else _news_kind)(a)})
    # até n de cada tipo
    res, cnt = [], {}
    for a in out:
        if cnt.get(a["kind"], 0) < n:
            cnt[a["kind"]] = cnt.get(a["kind"], 0) + 1
            res.append(a)
    return res


INJURY_WORDS = re.compile(r"\b(injur|IR\b|injured reserve|out for|ruled out|torn|tear|ACL\b|MCL\b|concussion|hamstring|ankle|knee|surgery|questionable|doubtful|sidelined|week-to-week|day-to-day|fracture|broken)", re.I)
HIGHLIGHT_WORDS = re.compile(r"\b(record|career[- ]high|franchise[- ]best|historic|first time since|win streak|winning streak|straight wins|clinch\w*|routs?|stuns?|upsets?|comeback|rall(y|ies)|walk-off|in (OT|overtime)|\d+ TDs|\d+ touchdowns|\d{3} yards|triple-doubles?|\d{2} points|buzzer|playoff berth|division title|eliminat\w*|victory over|defeats?|beats?|tops?|edges?|holds? off|survives?|blows? out|shuts? out)\b", re.I)
# opinião, debate, fantasy, apostas, mercado: vão para "Outras" mesmo que falem de vitória
OTHER_WORDS = re.compile(r"(Stephen A|Rex |Kiper|McAfee|Wetzel|Connelly|Dopp|\bwhy\b|\bshould\b|\?|contenders|pretenders|rankings?\b|power rank|predict|picks?\b|odds|bet|fantasy|mock draft|draft|transfer|portal|carousel|coaching search|hire[ds]?\b|fired|contract|extension|signs?\b|trade|awards?|grades?|takeaways|what we learned|sizing up|tracking|playoff picture|chances|funding|Senate|NCAA calls|NIL)", re.I)


def _news_kind(a):
    txt = f"{a.get('headline', '')} {a.get('description', '')}"
    if INJURY_WORDS.search(txt):
        return "injury"
    if a.get("type") == "Recap":
        return "highlight"
    if OTHER_WORDS.search(a.get("headline", "")):
        return "other"
    if HIGHLIGHT_WORDS.search(txt):
        return "highlight"
    return "other"


MARKET_PT = re.compile(r"\b(contrat\w+|reforç\w+|renov\w+|renova\w*|empr[ée]st\w+|negoci\w+|transfer\w+|venda|vend\w+|compra\w*|proposta|rescis\w+|acerto|acert\w+|mercado|interess\w+|mira\w*|sondag\w+|anuncia|saída|despede|troca|chega\w*|retorno)\b", re.I)
INJURY_PT = re.compile(r"\b(les[ãõ]\w+|lesion\w+|machuc\w+|cirurgia\w*|desfal\w+|departamento médico|fratur\w+|ruptura|ligamento\w*|contus\w+|estiramento)\b", re.I)
HIGHLIGHT_PT = re.compile(r"\b(venc\w+|vit[óo]ria|gole\w+|empat\w+|derrot\w+|perde\w*|virada|gols?|hat-trick|classific\w+|elimin\w+|t[íi]tulo|campe\w+|lideran\w+|rebaix\w+|recorde)\b", re.I)


def _news_kind_pt(a):
    head = a.get("headline", "")
    if INJURY_PT.search(head):
        return "injury"
    if MARKET_PT.search(head):
        return "market"
    return "highlight" if HIGHLIGHT_PT.search(head) else "other"


MIN_SCORE = 11  # abaixo disso não é destaque de verdade


def _pick(items, n=10, per_game=2, per_cat=3):
    """Os maiores destaques: no máximo 2 por jogo e 3 do mesmo tipo (para não virar só lista de QB)."""
    items = sorted((i for i in items if i["score"] >= MIN_SCORE), key=lambda x: -x["score"])
    used, cats, out = {}, {}, []
    seen = set()
    for it in items:
        key = (it["kind"], it["id"])
        c = it.get("cat", "team")
        if key in seen or used.get(it["event"], 0) >= per_game or cats.get(c, 0) >= per_cat:
            continue
        cats[c] = cats.get(c, 0) + 1
        seen.add(key)
        used[it["event"]] = used.get(it["event"], 0) + 1
        out.append({k: v for k, v in it.items() if k != "score"} | {"score": round(it["score"], 1)})
        if len(out) >= n:
            break
    return out


def _streaks(lg, conferences, least):
    out = []
    for conf in conferences:
        groups = conf.get("divisions") or [conf]
        for g in groups:
            for t in g["teams"]:
                s = str(t.get("streak") or "")
                if s[:1] == "W" and s[1:].isdigit() and int(s[1:]) >= least:
                    out.append({"kind": "team", "lg": lg, "id": t["id"], "name": t["name"], "game": "", "event": f"streak-{t['id']}",
                                "cat": "streak", "score": int(s[1:]) * 2.2, "title": f"{t['name']} não para de vencer", "line": f"{int(s[1:])} vitórias seguidas ({t.get('record', '')})"})
    return out


def build(lg, events, get_json, label, conferences, prev, clinch_prev=None, extra=()):
    """Monta o report a partir de uma lista de eventos encerrados."""
    ids = sorted(str(e["id"]) for e in events)
    if prev and prev.get("events") == ids and prev.get("label") == label:
        return prev  # nada mudou: não gasta chamadas
    items, recaps = list(extra), []
    for ev in events:
        comp = ev["competitions"][0]
        away, home, txt = _brief(comp)
        if lg in futebol.LEAGUES:
            txt = f"{home['abbr']} {home['score']} x {away['score']} {away['abbr']}"  # mandante primeiro
            try:
                summ = get_json(f"{SITE}/{SLUG[lg]}/summary?event={ev['id']}&{PT}")
                teams = [t for c in conferences for t in c["teams"]]
                places = {t["id"]: int(t["seed"]) for t in teams} if len(conferences) == 1 and all(int(t["gp"] or 0) >= 8 for t in teams) else {}
                items += _soccer_player_items(lg, summ, txt, str(ev["id"])) + _soccer_team_items(lg, summ, home, away, txt, str(ev["id"]), places)
            except Exception:  # noqa: BLE001
                pass
            continue
        items += _nba_team_items(lg, away, home, txt, str(ev["id"])) if lg == "nba" else _team_items(lg, away, home, txt, str(ev["id"]), adjust_records=True)
        try:
            summ = get_json(f"{SITE}/{SLUG[lg]}/summary?event={ev['id']}")
            items += (_nba_player_items if lg == "nba" else _player_items)(lg, summ.get("boxscore", {}), txt, str(ev["id"]))
            art = summ.get("article") or {}
            if art.get("headline"):
                recaps.append({"game": txt, "event": str(ev["id"]), "headline": art["headline"], "desc": _short(art.get("description")),
                               "url": ((art.get("links") or {}).get("web") or {}).get("href", "").replace("http://", "https://")})
        except Exception:  # noqa: BLE001
            continue
    items += _streaks(lg, conferences, 7 if lg == "nba" else 4)
    # vagas garantidas na rodada (compara com o report anterior)
    clinched = {}
    for conf in conferences:
        for g in conf.get("divisions") or [conf]:
            for t in g["teams"]:
                if t.get("clincher") and t["clincher"] not in ("e", "pb"):
                    clinched[t["id"]] = t
    if clinch_prev is not None:
        for tid, t in clinched.items():
            if tid not in clinch_prev:
                items.append({"kind": "team", "lg": lg, "id": tid, "name": t["name"], "game": "", "event": f"clinch-{tid}", "cat": "clinch", "score": 12,
                              "title": f"{t['name']} garantiu vaga nos playoffs", "line": f"Campanha {t.get('record', '')}"})
    return {"label": label, "events": ids, "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"),
            "games": len(events), "items": _pick(items), "clinched": sorted(clinched), "recaps": recaps}


def nfl_report(get_json, boards, nfl, prev):
    """Report da última semana da NFL com todos os jogos encerrados."""
    sb = boards["nfl"]
    events = sb.get("events", [])
    week = (sb.get("week") or {}).get("number")
    stype = (sb.get("season") or {}).get("type", 2)
    done = [e for e in events if e["status"]["type"]["state"] == "post"]
    pending = len(events) - len(done)
    # semana atual já quase toda jogada (ex.: só falta o Monday Night): mostra ela, marcada como parcial
    if events and pending and len(done) / len(events) < 0.6:
        pending = 0
        if not week or week <= 1:
            return prev
        week -= 1
        sb = get_json(f"{SITE}/{SLUG['nfl']}/scoreboard?seasontype={stype}&week={week}")
        events = sb.get("events", [])
    events = [e for e in events if e["status"]["type"]["state"] == "post"]
    if not events:
        return prev
    label = f"Semana {week}" if stype == 2 else f"Playoffs, rodada {week}"
    if pending:
        label += f" (falta{'m' if pending > 1 else ''} {pending} jogo{'s' if pending > 1 else ''})"
    clinch_prev = None
    same = prev and prev.get("week") == week
    if prev and not same:
        clinch_prev = set(prev.get("clinched", []))
    elif same:
        clinch_prev = set(prev.get("clinchedBefore", [])) if prev.get("clinchedBefore") is not None else None
    rep = build("nfl", events, get_json, label, nfl["conferences"], prev, clinch_prev)
    if rep is not prev:
        rep["clinchedBefore"] = sorted(clinch_prev) if clinch_prev is not None else None
        rep["week"] = week
    return rep


def _last_days(get_json, url, days, now):
    """Jogos encerrados nos últimos dias, um pedido por dia."""
    events, seen = [], set()
    for d in range(days, -1, -1):
        day = (now - dt.timedelta(days=d)).strftime("%Y%m%d")
        try:
            sb = get_json(f"{url}dates={day}")
        except Exception:  # noqa: BLE001
            continue
        for e in sb.get("events", []):
            if e["status"]["type"]["state"] == "post" and e["status"]["type"].get("completed") and e["id"] not in seen:
                seen.add(e["id"])
                events.append(e)
    return events


def cfb_report(get_json, cfb, prev):
    """College: jogos encerrados nos últimos 7 dias (na pós-temporada, os bowls)."""
    now = dt.datetime.now(dt.timezone.utc)
    events = _last_days(get_json, f"{SITE}/{SLUG['cfb']}/scoreboard?groups=80&limit=300&", 7, now)
    if not events:
        return prev
    label = f"Últimos 7 dias (até {now.strftime('%d/%m')})"
    rep = build("cfb", events, get_json, label, cfb["conferences"], prev if prev and prev.get("events") == sorted(str(e["id"]) for e in events) else None)
    rep["label"] = label
    return rep


def nba_report(get_json, nba, prev):
    """NBA: jogos encerrados ontem e hoje, na data dos Estados Unidos."""
    events = _last_days(get_json, f"{SITE}/{SLUG['nba']}/scoreboard?", 1, dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=5))
    if not events:
        return prev
    return build("nba", events, get_json, "Últimos 2 dias", nba["conferences"], prev)


def cup_items(lg, week, teams):
    """Mata-mata: quem passou de fase, quem caiu e o campeão. teams = {id: [sigla, nome, escudo]}."""
    out, final = [], week["k"] in ("fin", "cfin")
    cup = week["n"].split(" · ")[0] if week["k"] == "cfin" else futebol.LEAGUES[lg]["name"]
    of = "do" if cup.startswith("Troféu") else "da" if week["k"] == "cfin" else futebol.LEAGUES[lg].get("of", "da")
    for g in week["games"]:
        if not g.get("c") or week["k"].startswith("r-") or week["k"] in ("reb", "x") or g.get("e") == 1:
            continue
        total = [int(a) + int(b) for a, b in zip(g["s"], g.get("f") or ("0", "0"))]
        score = total if total[0] != total[1] else g.get("pk") or total
        if score[0] == score[1] or not all(t in teams for t in g["t"]):
            continue
        w = 0 if score[0] > score[1] else 1
        win, lose = teams[g["t"][w]], teams[g["t"][1 - w]]
        line = f"{total[w]} a {total[1 - w]}{' no agregado' if g.get('f') else ''}" + (f", {g['pk'][w]} a {g['pk'][1 - w]} nos pênaltis" if g.get("pk") else "")
        title = f"{win[1]} é campeão {of} {cup}" if final else f"{win[1]} eliminou {lose[1]}"
        out.append({"kind": "team", "lg": lg, "id": g["t"][w], "name": win[1], "game": f"{win[0]} x {lose[0]}", "event": g["i"], "cat": "champion" if final else "advance",
                    "score": 60 if final else 16 + (4 if g.get("pk") else 0), "title": title, "line": line})
    return out


def soccer_report(get_json, lg, d, data_dir, prev):
    """Futebol: a última rodada com pelo menos metade dos jogos encerrada, tirada do calendário salvo."""
    with open(os.path.join(data_dir, f"schedule-{lg}.json"), encoding="utf-8") as f:
        plan = json.load(f)
    weeks = plan["weeks"]
    played = [w for w in weeks if sum(1 for g in w["games"] if g.get("c")) * 2 >= len(w["games"])]
    if not played:
        return {**(prev or {"label": "", "events": [], "items": [], "clinched": [], "recaps": []}), "native": True}
    week = max(played, key=lambda w: sorted(g["d"] for g in w["games"])[len(w["games"]) // 2])
    done = {g["i"]: g["d"] for g in week["games"] if g.get("c")}
    left = len(week["games"]) - len(done)
    label = week["n"] + (f" (falta{'m' if left > 1 else ''} {left} jogo{'s' if left > 1 else ''})" if left else "")
    if prev and prev.get("events") == sorted(done) and prev.get("label") == label:
        return prev
    days = {(dt.datetime.fromisoformat(x.replace("Z", "+00:00")) - dt.timedelta(hours=5)).strftime("%Y%m%d") for x in done.values()}
    events = [e for day in sorted(days) for e in get_json(f"{SITE}/{SLUG[lg]}/scoreboard?dates={day}").get("events", []) if e["id"] in done]
    return {**build(lg, events, get_json, label, d["conferences"], prev, extra=cup_items(lg, week, plan["teams"]) if futebol.is_cup(lg) else ()), "native": True}


def run(get_json, boards, data, data_dir):
    """data = { liga: dados } só das ligas atualizadas agora; as outras ficam como estavam."""
    path = os.path.join(data_dir, "report.json")
    old = {}
    if os.path.exists(path):
        try:
            old = json.load(open(path))
        except ValueError:
            old = {}
    make = {"nfl": lambda: nfl_report(get_json, boards, data["nfl"], old.get("nfl")), "cfb": lambda: cfb_report(get_json, data["cfb"], old.get("cfb")),
            "nba": lambda: nba_report(get_json, data["nba"], old.get("nba")),
            **{lg: lambda lg=lg: soccer_report(get_json, lg, data[lg], data_dir, old.get(lg)) for lg in futebol.LEAGUES},
            **{lg: lambda lg=lg: {**solo.LEAGUES[lg].report(get_json, data[lg], old.get(lg)), "native": lg in NATIVE} for lg in solo.LEAGUES}}
    out = {}
    for lg in make:
        out[lg] = old.get(lg)
        if lg not in data:
            continue
        try:
            out[lg] = make[lg]()
        except Exception as e:  # noqa: BLE001
            print(f"report {lg} falhou: {e}")
        if out[lg] is not None:
            out[lg] = {**out[lg], "news": news(get_json, lg, 12)}
    translate.reuse(out, old)
    with open(path, "w") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    for lg in data:
        r = out.get(lg) or {}
        print(f"report {lg}: {r.get('label')} · {len(r.get('items', []))} destaques")
