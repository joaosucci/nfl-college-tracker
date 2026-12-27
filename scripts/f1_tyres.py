#!/usr/bin/env python3
"""Pneus e paradas da Fórmula 1: data/f1/tyres-<ano>.json, das corridas e sprints desde 2023.

Vem do histórico grátis do OpenF1 (openf1.org, licença CC BY-NC-SA 4.0: citar a fonte, sem fins comerciais). O ao vivo de lá é pago e não é usado:
o que falta é pedido na atualização seguinte ao fim da corrida.

    {"sessions": {id da sessão na ESPN: {id do piloto: {"s": [[pneu, primeira volta, última volta, voltas que o pneu já tinha]], "p": [[volta, segundos no box, segundos parado]]}}}}

Pneu: S macio, M médio, H duro, I intermediário, W chuva, "" sem informação. Tempo que o OpenF1 não tem fica null.
Temporadas passadas: python scripts/f1_tyres.py 2023 2026
"""
from __future__ import annotations

import datetime as dt
import sys
import time
from statistics import median

API = "https://api.openf1.org/v1"
FIRST = 2023        # primeiro ano do OpenF1
PAUSE = 2.2         # segundos entre pedidos: o limite grátis é de 30 por minuto
READY = 2           # horas depois da largada em que já vale pedir
SETTLED = 72        # horas em que os dados ainda podem ser corrigidos
GIVE_UP = 14        # dias em que uma corrida que falta ainda é pedida
KINDS = {"race": "Race", "sprint": "Sprint"}
COMPOUNDS = {"SOFT": "S", "MEDIUM": "M", "HARD": "H", "INTERMEDIATE": "I", "WET": "W"}


def utc(s: str) -> dt.datetime:
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))


def ask(get_json, path: str) -> list:
    time.sleep(PAUSE)
    try:
        return get_json(f"{API}/{path}")
    except RuntimeError as x:
        if "404" in str(x):  # é assim que ele responde quando não há nada, como as paradas de uma sprint
            return []
        raise


def match(sessions: list, kind: str, date: str) -> int | None:
    """Sessão do OpenF1 com a mesma largada (a hora pode variar um pouco entre as fontes)."""
    near = [(abs(utc(s["date_start"]) - utc(date)), s["session_key"]) for s in sessions if s.get("session_name") == KINDS[kind] and s.get("date_start")]
    gap, key = min(near, default=(None, None))
    return key if key and gap < dt.timedelta(hours=12) else None


def pair(ends: list, pits: list) -> dict:
    """{posição em ends: posição em pits}: a troca e a parada da mesma volta e, depois, as que diferem em uma volta."""
    out: dict = {}
    for far in (0, 1):
        for i, end in enumerate(ends):
            if i not in out:
                j = next((j for j, p in enumerate(pits) if j not in out.values() and abs(p[0] - end) == far), None)
                if j is not None:
                    out[i] = j
    return out


def slim(stints: list, many: int) -> list:
    """Tira trechos até sobrarem "many": sem parada não há troca. Sai primeiro o vazio, depois o mais curto com o pneu igual ao anterior."""
    xs, span = list(stints), lambda x: (x[2] or 0) - x[1]
    while len(xs) > many:
        empty = [i for i, x in enumerate(xs) if span(x) < 0]
        same = [i for i in range(1, len(xs)) if xs[i][0] == xs[i - 1][0]]
        if not empty and not same:
            return xs[:1] if many == 1 else xs
        i = empty[0] if empty else min(same, key=lambda i: min(span(xs[i]), span(xs[i - 1])))
        if not empty:
            xs[i - 1] = [xs[i][0], xs[i - 1][1], xs[i][2], xs[i - 1][3]]
        del xs[i]
    return xs


def fix(stints: list, pits: list, laps: int) -> list:
    """Trechos [pneu, primeira volta, última, idade] acertados pelas paradas, que o OpenF1 registra melhor que as trocas.
    Com tantas trocas quanto paradas, cada troca é na parada de mesma ordem, mesmo que a volta dela esteja errada (quase sempre 1)."""
    stints = slim(stints, len(pits) + 1)
    ends = [max(b[1] - 1, 0) for b in stints[1:]]
    same = {i: i for i in range(len(ends))} if len(ends) == len(pits) else pair(ends, pits)
    lost, extra = [i for i in range(len(ends)) if i not in same], [j for j in range(len(pits)) if j not in same.values()]
    cuts = sorted([(pits[j][0], stints[i + 1]) for i, j in same.items()] + [(ends[i], stints[i + 1]) for i in lost] + [(pits[j][0], ["", 0, 0, 0]) for j in extra if pits[j][0] > 1], key=lambda c: c[0])
    out, now, first = [], stints[0], 1
    for end, new in cuts:
        if first <= end < laps:
            out.append([now[0], first, end, now[3]])
            first = end + 1
        if end < laps:
            now = new
    return out + [[now[0], first, laps, now[3]]]


def join(rows: list, names: dict, numbers: dict, stints: list, pits: list, laps: list | None = None) -> tuple[dict, bool]:
    """(trechos e paradas por piloto da ESPN, se trocas e paradas batem). O piloto é achado pelo nome e, sem ele, pelo número do carro.
    laps: voltas do OpenF1; a que sai do box confirma as paradas."""
    import f1
    who = f1.finder({r["a"]: names[r["a"]] for r in rows if r["a"] in names})
    by_number = {str(r.get("n")): r["a"] for r in rows}
    ids = {n: who(name) or by_number.get(str(n)) for n, name in numbers.items()}
    ran, out = {r["a"]: r["l"] for r in rows if r.get("l")}, {r["a"] for r in rows if r.get("o") == "dnf"}
    tyres: dict = {}
    stops: dict = {a: [] for a in ran}
    for x in sorted(stints, key=lambda x: x.get("stint_number") or 0):
        a = ids.get(x["driver_number"])
        if a in ran and 1 <= (x.get("lap_start") or 0) <= ran[a]:
            tyres.setdefault(a, []).append([COMPOUNDS.get(x.get("compound"), ""), x["lap_start"], x.get("lap_end"), x.get("tyre_age_at_start") or 0])
    for x in sorted(pits, key=lambda x: x.get("lap_number") or 0):
        a, lane = ids.get(x["driver_number"]), x.get("lane_duration") or x.get("pit_duration")
        if a in ran and x.get("lap_number") and lane:  # sem tempo nenhum é a saída para o grid
            stops[a].append([x["lap_number"], round(lane, 1), x.get("stop_duration") and round(x["stop_duration"], 1)])
    if laps:
        left: dict = {}
        for x in laps:
            if x.get("is_pit_out_lap") and x["lap_number"] > 1:
                left.setdefault(ids.get(x["driver_number"]), set()).add(x["lap_number"] - 1)
        for a in stops:
            times = {p[0]: p for p in stops[a]}
            # com volta de saída, vale ela; a parada da última volta não tem saída
            stops[a] = [times.get(n) or [n, None, None] for n in sorted(left.get(a, set()) | {n for n in times if n in (1, ran[a]) or any(abs(x[1] - 1 - n) <= 1 for x in tyres.get(a, [])[1:]) and not left.get(a, set()) & {n - 1, n + 1}})]
    for a in out & set(stops):  # recolher o carro aos boxes não é parada
        stops[a] = [p for p in stops[a] if p[0] < ran[a]]
    usual = median([p[1] for ps in stops.values() for p in ps if p[1] and p[1] < 120] or [0])
    espn = {r["a"]: r.get("s") or 0 for r in rows}
    for a, xs in tyres.items():
        through = [p for p in stops[a] if p[1] and not p[2] and p[1] < usual * .86]  # só passou pelo box: punição ou atrás do safety car
        stops[a] = [p for p in stops[a] if p not in through]
        if laps and a not in out and len(stops[a]) + len(through) < espn[a]:  # parada que só a ESPN e a troca de pneu registram
            ends = [x[1] - 1 for x in xs[1:]]
            hit = pair(ends, stops[a])
            stops[a] = sorted(stops[a] + [[n, None, None] for i, n in enumerate(ends) if i not in hit and n > 3][:espn[a] - len(stops[a]) - len(through)], key=lambda p: p[0])
    good = all(len(pair([b[1] - 1 for b in xs[1:]], stops[a])) == len(xs) - 1 == len(stops[a]) for a, xs in tyres.items())
    return {a: {"s": fix(xs, stops[a], ran[a]), "p": stops[a]} for a, xs in tyres.items()}, good


def update(get_json, results: dict, load_saved, write, now: dt.datetime, again: bool = False) -> None:
    """Baixa as corridas que faltam ou que acabaram há pouco. results = data/f1/<ano>.json"""
    year = results["season"]
    if year < FIRST:
        return
    saved = dict(load_saved(f"f1/tyres-{year}.json").get("sessions") or {})
    want = []
    for e in results["events"]:
        for s in e["sessions"]:
            ago = now - utc(s["d"])
            if s["k"] in KINDS and s.get("rows") and ago > dt.timedelta(hours=READY) and (again or ago < dt.timedelta(hours=SETTLED) or s["i"] not in saved and ago < dt.timedelta(days=GIVE_UP)):
                want.append((e, s))
    if not want:
        return
    sessions = ask(get_json, f"sessions?year={year}")
    for e, s in want:
        key = match(sessions, s["k"], s["d"])
        if not key:
            print(f"F1, pneus, {e['n']} {s['k']}: sem sessão no OpenF1")
            continue
        try:
            numbers = {x["driver_number"]: x.get("full_name") for x in ask(get_json, f"drivers?session_key={key}")}
            args = [s["rows"], results["drivers"], numbers, ask(get_json, f"stints?session_key={key}"), ask(get_json, f"pit?session_key={key}")]
            got, good = join(*args)
            if not good:
                got, _ = join(*args, ask(get_json, f"laps?session_key={key}"))
        except RuntimeError as x:
            print(f"F1, pneus, {e['n']} {s['k']}: {x}")
            continue
        if len(got) >= sum(1 for r in s["rows"] if r.get("l")) / 2 > 0:  # menos que isso é resposta pela metade
            saved[s["i"]] = got
    if saved:
        write(f"f1/tyres-{year}.json", {"source": "OpenF1 (https://openf1.org)", "license": "CC BY-NC-SA 4.0", "sessions": saved})


if __name__ == "__main__":
    import update_data as u
    for y in range(int(sys.argv[1]), int(sys.argv[2]) + 1):
        update(u.get_json, u.load_saved(f"f1/{y}.json"), u.load_saved, u.write, dt.datetime.now(dt.timezone.utc), again=True)
        print(y, len(u.load_saved(f"f1/tyres-{y}.json").get("sessions") or {}), "sessões", flush=True)
