#!/usr/bin/env python3
"""Traduz para português os títulos e resumos das notícias de site/data/report.json (campo "pt" de cada uma).

Usa a cota grátis do Workers AI, do Cloudflare: 10 mil "neurons" por dia. No plano grátis, passar disso dá erro, não cobrança.
Só traduz o que ainda não tem tradução. O que falhar fica em inglês e é tentado de novo na próxima rodada.
"""
from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from functools import partial

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "site", "data", "report.json")
API = "https://api.cloudflare.com/client/v4/accounts"
# o segundo só traduz o que o primeiro deixou de fora (às vezes ele responde que está cheio). Comparados em 23/12/2026 com 61 notícias
MODELS = ["@cf/google/gemma-4-26b-a4b-it", "@cf/mistralai/mistral-small-3.1-24b-instruct"]
BATCH = 6  # notícias por pedido
PARALLEL = 4  # pedidos ao mesmo tempo
MAX_ITEMS = 120  # por rodada; um dia cheio tem umas 60 notícias

PROMPT = """Você é redator de um site brasileiro de futebol americano, basquete (NBA) e Fórmula 1. Traduza para o português do Brasil o título ("t") e o resumo ("d") de cada notícia.

Regras:
- Escreva natural, como um jornalista esportivo brasileiro, sem traduzir ao pé da letra. Não invente nem omita informação.
- Título em estilo de manchete: só a primeira palavra e os nomes próprios com maiúscula, sem ponto final.
- Mantenha em inglês os termos do jogo: touchdown, TD, field goal, safety, sack, tackle, fumble, snap, blitz, drive, red zone, pick-six, playoffs, wild card, bye, seed, draft, transfer portal, waivers, injured reserve, practice squad, bowl, kicker, punter, quarterback, running back, wide receiver, tight end, linebacker, cornerback, edge e as siglas de posição (QB, RB, WR, TE, DE, LB...).
- Traduza: yards = jardas; interception = interceptação; win = vitória; tie = empate; overtime = prorrogação; quarter = quarto; halftime = intervalo; two-point conversion = conversão de 2 pontos; head coach = técnico principal; coach = técnico; offensive/defensive coordinator = coordenador ofensivo/defensivo; rookie = calouro; starter = titular; season = temporada; Week = Semana; comeback/rally = virada (só se o time venceu depois de estar atrás) ou reação.
- "beat", "defeat", "top" e "rout" são vencer; "stun" é surpreender; "clinch" é garantir; "hold off" é segurar a reação; "accounts for 3 TDs" é participar de 3 TDs, mas "throws 3 TDs" é lançar para 3 TDs e "runs for 174 yards and 4 TDs" é correr para 174 jardas e 4 TDs; "induct into the Ring of Honor" é incluir no Ring of Honor.
- turnover = turnover (não é só interceptação); scramble = scramble; score = touchdown ou pontuação; fantasy = fantasy; "pass rush", "run stop" e "win rate" são estatísticas: mantenha pass rush, defesa contra a corrida, taxa de vitórias nos duelos.
- "X is returning" ou "returning players" = jogadores que ficam ou continuam no time; "defending champion" = atual campeão; "for a 13-1 start" = e chegam a 13-1; "sweep" = vencer os dois jogos contra o rival; "first-time head coach" = técnico principal estreante; "in the fourth quarter" = no 4º quarto; "last-second" = no último segundo; "starts X at QB" = X será o QB titular; "holiday" = fim de ano; "movie theater" ou "theater" com filmes = cinema; "Source:" = Fonte:.
- Na Fórmula 1: Grand Prix = GP; pole, pit stop, safety car, grid e sprint ficam em inglês; qualifying = classificação; practice = treino livre; team principal = chefe de equipe; constructors = construtores; stewards = comissários; teammate = companheiro de equipe; podium = pódio.
- No basquete: rebound = rebote; assist = assistência; block = toco; steal = roubo de bola; 3-pointer = bola de 3; free throw = lance livre; buzzer-beater = cesta no estouro do cronômetro; "drops 40" ou "scores 40" = marca 40 pontos; center = pivô; guard = armador; forward = ala. Mantenha em inglês triple-double, double-double, play-in, playoffs, two-way e NBA Cup.
- Na posse, "Colts' CJ Allen" vira "CJ Allen, dos Colts". Se o original diz só o apelido, use só o apelido; se diz "Dallas Cowboys", use "Dallas Cowboys", nunca "Cowboys de Dallas".
- Vitória com placar leva "por": "vencem os Bears por 34 a 28".
- Toda palavra comum do inglês precisa ser traduzida, inclusive a primeira do título.
- Nomes de pessoas, times, universidades, conferências, divisões, bowls e veículos ficam como no original: Eagles, Bears, Miami of Ohio, AFC East, Cure Bowl. Times e universidades levam artigo masculino: "os Eagles", "o Texas".
- "No. 5 Texas" vira "Texas (nº 5)". Placar "31-21" vira "31 a 21"; campanha de vitórias e derrotas, como "13-1", fica "13-1".
- Copie todos os números, sem mudar nenhum e sem acrescentar placar ou número que não está naquele texto. Se o texto terminar em "…", a tradução também termina em "…", sem completar a frase.
- Resumo vazio continua vazio.

Responda só com JSON, sem comentários: {"itens":[{"i":0,"t":"...","d":"..."}]}, com um item para cada notícia recebida."""

# números por extenso, nos dois idiomas
WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
         "first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5, "sixth": 6, "seventh": 7, "eighth": 8, "ninth": 9, "tenth": 10,
         "um": 1, "uma": 1, "dois": 2, "duas": 2, "três": 3, "quatro": 4, "cinco": 5, "seis": 6, "sete": 7, "oito": 8, "nove": 9, "dez": 10,
         "primeir": 1, "segund": 2, "terceir": 3, "quart": 4, "quint": 5, "sext": 6, "sétim": 7, "oitav": 8, "non": 9, "décim": 10}


def call(url, token, body=None):
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                                 data=json.dumps(body).encode() if body else None)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code}: {e.read()[:300].decode(errors='replace')}") from None


def account(token):
    return os.environ.get("CLOUDFLARE_ACCOUNT_ID") or call(API, token)["result"][0]["id"]


def answer_text(d):
    """O texto da resposta; o formato muda de um modelo para outro."""
    r = d.get("result", d)
    if r.get("choices"):
        return r["choices"][0]["message"].get("content") or ""
    if r.get("response"):
        return r["response"] if isinstance(r["response"], str) else json.dumps(r["response"])
    return "".join(c.get("text", "") for o in r.get("output", []) if o.get("type") == "message" for c in o.get("content", []))


def parse(text):
    m = re.search(r"\{.*\}", text, re.S)
    try:
        return {int(x["i"]): x for x in json.loads(m.group(0))["itens"]}
    except (AttributeError, KeyError, TypeError, ValueError):
        return {}


def spelled(text):
    words = re.findall(r"[^\W\d_]+", text.lower())
    return {str(WORDS[x]) for w in words for x in (w, re.sub(r"[oa]s?$", "", w)) if x in WORDS}


def faithful(src, out):
    """Tradução aceitável: não vazia, de tamanho parecido e com os mesmos números do original."""
    if not src:
        return not out
    if not isinstance(out, str) or not out.strip() or len(out) > 2 * len(src) + 40:
        return False
    src = re.sub(r"['’](\d\d)\b", r"20\1", src)  # '27 é 2027
    out = re.sub(r"['’](\d\d)\b", r"20\1", out)
    a, b = re.findall(r"\d+", src), re.findall(r"\d+", out)
    for n in list(a):
        if n in b:
            a.remove(n)
            b.remove(n)
    # sobra de um lado só se estava por extenso no outro ("four touchdowns" -> "4 touchdowns", "10th" -> "décimo")
    return set(a) <= spelled(out) and set(b) <= spelled(src)


def key(a):
    return a["headline"], a.get("desc") or ""


def articles(rep):
    # "native" = liga com notícias já em português
    return [a for r in rep.values() if r and not r.get("native") for part in ("recaps", "news") for a in r.get(part) or []]


def reuse(rep, old):
    """Leva as traduções já feitas para o report novo."""
    done = {key(a): a["pt"] for a in articles(old) + articles(rep) if a.get("pt")}
    for a in articles(rep):
        if key(a) in done:
            a["pt"] = done[key(a)]


def translate(rep, ask):
    """Preenche "pt" no que falta. "ask" recebe a lista de notícias e devolve o texto do modelo."""
    todo = list({key(a): a for a in articles(rep) if not a.get("pt")}.values())[:MAX_ITEMS]
    parts = [todo[k:k + BATCH] for k in range(0, len(todo), BATCH)]

    def one(part):
        try:
            return parse(ask([{"i": i, "t": a["headline"], "d": a.get("desc") or ""} for i, a in enumerate(part)]))
        except (RuntimeError, OSError, IndexError, KeyError, ValueError) as e:
            print(f"::warning::Tradução das notícias: {e}")
            return {}

    with ThreadPoolExecutor(PARALLEL) as pool:
        answers = list(pool.map(one, parts))
    for part, got in zip(parts, answers):
        for i, a in enumerate(part):
            t, d = (got.get(i) or {}).get("t"), (got.get(i) or {}).get("d") or ""
            if faithful(a["headline"], t) and faithful(a.get("desc") or "", d):
                a["pt"] = {"headline": t.strip(), "desc": d.strip()}
            elif got:
                print(f"recusada: {a['headline']} | {t} | {d}")
    reuse(rep, {})  # a mesma notícia aparece às vezes no resumo do jogo e na lista
    return sum("pt" in a for a in todo), len(todo)


def main():
    token = os.environ.get("CLOUDFLARE_API_TOKEN")
    if not token:
        print("Sem CLOUDFLARE_API_TOKEN: as notícias ficam em inglês")
        return
    with open(PATH, encoding="utf-8") as f:
        rep = json.load(f)
    if all(a.get("pt") for a in articles(rep)):
        print("Todas as notícias já estão traduzidas")
        return
    acc = account(token)

    def ask(model, news):
        body = {"messages": [{"role": "system", "content": PROMPT}, {"role": "user", "content": json.dumps(news, ensure_ascii=False)}],
                "max_tokens": 6000, "temperature": 0.2}
        if "gemma-4" in model:
            body["chat_template_kwargs"] = {"enable_thinking": False}
        return answer_text(call(f"{API}/{acc}/ai/run/{model}", token, body))

    before = sum("pt" in a for a in articles(rep))
    for model in MODELS:
        done, total = translate(rep, partial(ask, model))
        print(f"{model}: {done} de {total} notícias novas traduzidas")
    if sum("pt" in a for a in articles(rep)) > before:
        with open(PATH, "w", encoding="utf-8") as f:
            json.dump(rep, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
