#!/usr/bin/env python3
"""Treina o modelo da 4ª descida (site/fourth.js) com as jogadas da NFL publicadas pelo nflverse (CC BY 4.0) e grava site/data/fourth-nfl.json.
A ideia é a do nfl4th (https://github.com/nflverse/nfl4th, licença MIT): a chance de vitória de cada escolha é a média das situações a que ela leva.
Fora da rotina: rodar à mão uma vez por ano, quando a temporada acaba. Precisa do numpy e do pandas.
  python3 scripts/train_fourth.py 2019 2026 [pasta com play_by_play_<ano>.csv.gz já baixados]
"""
import json
import os
import sys

import numpy as np
import pandas as pd

from update_depth import DATA

URL = "https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_{}.csv.gz"
COLS = ["game_id", "season", "season_type", "week", "posteam", "home_team", "down", "ydstogo", "goal_to_go", "yardline_100", "qtr", "half_seconds_remaining", "game_seconds_remaining", "score_differential",
        "posteam_timeouts_remaining", "defteam_timeouts_remaining", "home_opening_kickoff", "spread_line", "vegas_wp", "pass", "rush", "first_down", "touchdown", "td_team", "yards_gained", "play_type",
        "field_goal_result", "kick_distance", "special", "play_deleted", "result", "punt_blocked", "desc"]
QS = np.arange(0.05, 1, 0.1)  # dez fatias iguais de cada distribuição


def features(sd, gs, hs, yl, to, dto, recv, spread):
    """Entradas da rede de chance de vitória; site/fourth.js faz a mesma conta."""
    left = gs / 3600
    return np.stack([sd / 14, np.clip(sd / np.sqrt(gs + 30) * 4, -8, 8), left, np.sqrt(left), hs / 1800, np.sqrt(hs / 1800), yl / 100, to / 3, dto / 3, recv, spread / 7 * np.exp(-4 * (1 - left)), spread / 7 * left], 1)


def train_wp(x, y, hidden=28, epochs=60, batch=512):
    """Rede pequena (duas camadas, tanh) que imita a chance de vitória do nflfastR nas primeiras descidas."""
    rng = np.random.default_rng(4)
    sizes = [x.shape[1], hidden, hidden, 1]
    w = [rng.normal(0, 1 / np.sqrt(a), (a, b)) for a, b in zip(sizes, sizes[1:])]
    b = [np.zeros(s) for s in sizes[1:]]
    par = w + b
    m, v, step = [np.zeros_like(p) for p in par], [np.zeros_like(p) for p in par], 0
    for ep in range(epochs):
        lr = 0.004 * 0.5 * (1 + np.cos(np.pi * ep / epochs)) + 2e-5
        order = rng.permutation(len(x))
        for i in range(0, len(x), batch):
            k = order[i:i + batch]
            h1 = np.tanh(x[k] @ w[0] + b[0])
            h2 = np.tanh(h1 @ w[1] + b[1])
            p = 1 / (1 + np.exp(-(h2 @ w[2] + b[2])[:, 0]))
            d3 = ((p - y[k]) / len(k))[:, None]  # entropia cruzada
            d2 = d3 @ w[2].T * (1 - h2 ** 2)
            d1 = d2 @ w[1].T * (1 - h1 ** 2)
            grads = [x[k].T @ d1, h1.T @ d2, h2.T @ d3, d1.sum(0), d2.sum(0), d3.sum(0)]
            step += 1
            for j, g in enumerate(grads):
                m[j] = 0.9 * m[j] + 0.1 * g
                v[j] = 0.999 * v[j] + 0.001 * g * g
                par[j] -= lr * (m[j] / (1 - 0.9 ** step)) / (np.sqrt(v[j] / (1 - 0.999 ** step)) + 1e-8)
    return w, b


def predict(net, x):
    w, b = net
    return 1 / (1 + np.exp(-(np.tanh(np.tanh(x @ w[0] + b[0]) @ w[1] + b[1]) @ w[2] + b[2])[:, 0]))


def logistic(x, y, ridge=1e-3):
    x = np.column_stack([np.ones(len(x)), x])
    c = np.zeros(x.shape[1])
    for _ in range(40):
        p = 1 / (1 + np.exp(-x @ c))
        h = (x * (p * (1 - p))[:, None]).T @ x + ridge * np.eye(len(c))
        c += np.linalg.solve(h, x.T @ (y - p) - ridge * c)
    return c


def conv_x(d):
    """chance de converter: distância, distância da end zone e força do ataque segundo as casas de apostas"""
    t, y = d.ydstogo.to_numpy(float), d.yardline_100.to_numpy(float)
    return np.column_stack([np.log(t), t, t == 1, d.goal_to_go == 1, (d.goal_to_go == 1) * np.log(t), np.maximum(0, 20 - y) / 20, d.spread / 7])


def quants(s):
    return [round(float(q), 1) for q in np.quantile(s, QS)]


def main():
    a, b = int(sys.argv[1]), int(sys.argv[2])
    where = sys.argv[3] if len(sys.argv) > 3 else None
    df = pd.concat([pd.read_csv(os.path.join(where, f"play_by_play_{y}.csv.gz") if where else URL.format(y), usecols=COLS, low_memory=False) for y in range(a, b + 1)], ignore_index=True)
    home = df.posteam == df.home_team
    df["spread"] = np.where(home, df.spread_line, -df.spread_line)  # quantos pontos o time com a bola é favorito
    df["recv"] = ((df.qtr <= 2) & (np.where(home, df.home_opening_kickoff == 1, df.home_opening_kickoff == 0) == False)).astype(float)  # noqa: E712  recebe o kickoff do 2º tempo

    # chance de vitória, treinada nas primeiras descidas até o fim do 4º quarto
    f = df[(df.down == 1) & (df.qtr <= 4) & df.vegas_wp.notna() & df.yardline_100.notna() & df.spread_line.notna()]
    x = features(*[f[c].to_numpy(float) for c in ("score_differential", "game_seconds_remaining", "half_seconds_remaining", "yardline_100", "posteam_timeouts_remaining", "defteam_timeouts_remaining", "recv", "spread")])
    y = f.vegas_wp.to_numpy(float)
    games = f.game_id.astype("category").cat.codes.to_numpy()
    test = games % 10 == 0
    net = train_wp(x[~test], y[~test])
    p = predict(net, x[test])
    print(f"chance de vitória: {len(f)} primeiras descidas; erro médio {100 * np.abs(p - y[test]).mean():.2f} pontos, em jogos fora do treino")

    # converter: 3ª e 4ª descidas em que o ataque tentou
    g = df[df.down.isin([3, 4]) & ((df["pass"] == 1) | (df["rush"] == 1)) & df.spread_line.notna() & df.yards_gained.notna()].copy()
    g["ok"] = ((g.first_down == 1) | ((g.touchdown == 1) & (g.td_team == g.posteam))).astype(float)
    cx = np.column_stack([conv_x(g), g.down == 4, (g.down == 4) * np.log(g.ydstogo)])
    conv = logistic(cx, g.ok.to_numpy())
    pc = 1 / (1 + np.exp(-(conv[0] + cx @ conv[1:])))
    four = g.down == 4
    print("converter na 4ª, previsto e real:", {k: (round(float(pc[four & m].mean()), 3), round(float(g.ok[four & m].mean()), 3), int((four & m).sum())) for k, m in
          {"1": g.ydstogo == 1, "2": g.ydstogo == 2, "3-4": g.ydstogo.between(3, 4), "5-7": g.ydstogo.between(5, 7), "8-10": g.ydstogo.between(8, 10), "11+": g.ydstogo > 10, "goal": g.goal_to_go == 1}.items()})
    free = g[g.yardline_100 >= 40]  # longe da end zone, para o campo não cortar o ganho
    edges = [(1, 1), (2, 3), (4, 6), (7, 10), (11, 99)]
    beyond = [quants((free.yards_gained - free.ydstogo)[(free.ok == 1) & free.ydstogo.between(*e)].clip(0)) for e in edges]
    short = [round(float((free.yards_gained)[(free.ok == 0) & free.ydstogo.between(*e)].clip(-10).mean()), 1) for e in edges]

    # field goal: só as últimas 4 temporadas, porque os kickers melhoraram
    k = df[df.play_type.eq("field_goal") & df.kick_distance.notna() & (df.season > b - 4)]
    kd = k.kick_distance.to_numpy(float)
    kx = np.column_stack([kd / 10, np.maximum(0, kd - 57) / 10])  # de muito longe só chuta quem confia no kicker, e mesmo assim cai depressa
    fg = logistic(kx, k.field_goal_result.eq("made").to_numpy(float))
    pk = 1 / (1 + np.exp(-(fg[0] + kx @ fg[1:])))
    print("field goal, previsto e real:", {f"{lo}-{hi}": (round(float(pk[(kd >= lo) & (kd <= hi)].mean()), 3), round(float(k.field_goal_result.eq("made")[(kd >= lo) & (kd <= hi)].mean()), 3), int(((kd >= lo) & (kd <= hi)).sum())) for lo, hi in ((18, 29), (30, 39), (40, 49), (50, 54), (55, 59), (60, 70))})

    # onde o adversário começa depois de um punt ou de um kickoff: a jogada seguinte do mesmo jogo com descida
    real = df[df.down.notna() | df.play_type.isin(["punt", "kickoff"])]
    nxt = real.groupby("game_id")[["posteam", "yardline_100", "down", "qtr"]].shift(-1)
    pt = real[real.play_type.eq("punt")].join(nxt, rsuffix="_n")
    pt = pt[(pt.down_n == 1) & (pt.posteam_n != pt.posteam)]
    punt = [[y0, quants(pt.yardline_100_n[pt.yardline_100.between(y0 - 4, y0 + 4)])] for y0 in range(35, 96, 5)]
    ko = real[real.play_type.eq("kickoff") & (real.season == b)].join(nxt, rsuffix="_n")  # a regra do kickoff muda: só o último ano
    ko = ko[(ko.down_n == 1) & (ko.half_seconds_remaining > 60)]
    kick = float(ko.yardline_100_n.mean())
    print(f"kickoff: o adversário começa a {kick:.1f} jardas da end zone; punts: {len(pt)}")

    rnd = lambda v: [rnd(z) for z in v] if isinstance(v, (list, np.ndarray)) else round(float(v), 4)  # noqa: E731
    out = {"years": [a, b], "wp": {"w": rnd(net[0]), "b": rnd(net[1])}, "conv": rnd(conv), "edges": [e[0] for e in edges], "beyond": beyond, "short": short, "fg": rnd(fg), "punt": punt, "kick": round(kick, 1)}
    path = os.path.join(DATA, "fourth-nfl.json")
    with open(path, "w", encoding="utf-8") as h:
        json.dump(out, h, separators=(",", ":"))
    print(f"{path}: {os.path.getsize(path) // 1024} KB")
    if os.environ.get("CASOS"):  # exemplos para o teste comparar com a conta do site
        i = np.random.default_rng(1).choice(np.flatnonzero(test), 3000, replace=False)
        cols = ["score_differential", "game_seconds_remaining", "half_seconds_remaining", "yardline_100", "posteam_timeouts_remaining", "defteam_timeouts_remaining", "recv", "spread", "vegas_wp"]
        f.iloc[i][cols].assign(net=predict(net, x[i])).to_json(os.environ["CASOS"], orient="values")


if __name__ == "__main__":
    main()
