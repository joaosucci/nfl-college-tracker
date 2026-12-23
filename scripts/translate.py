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

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "site", "data", "report.json")
API = "https://api.cloudflare.com/client/v4/accounts"
MODEL = os.environ.get("TRANSLATE_MODEL", "@cf/openai/gpt-oss-120b")
BATCH = 8  # notícias por pedido
MAX_ITEMS = 120  # por rodada; um dia cheio tem umas 60 notícias

PROMPT = """Você é redator de um site brasileiro de futebol americano. Traduza para o português do Brasil o título ("t") e o resumo ("d") de cada notícia.

Regras:
- Escreva natural, como um jornalista esportivo brasileiro, sem traduzir ao pé da letra. Não invente nem omita informação.
- Título em estilo de manchete: só a primeira palavra e os nomes próprios com maiúscula, sem ponto final.
- Mantenha em inglês os termos do jogo: touchdown, TD, field goal, safety, sack, tackle, fumble, snap, blitz, drive, red zone, pick-six, playoffs, wild card, bye, seed, draft, transfer portal, waivers, injured reserve, practice squad, bowl, kicker, punter, quarterback, running back, wide receiver, tight end, linebacker, cornerback, edge e as siglas de posição (QB, RB, WR, TE, DE, LB...).
- Traduza: yards = jardas; interception = interceptação; win = vitória; tie = empate; overtime = prorrogação; quarter = quarto; halftime = intervalo; two-point conversion = conversão de 2 pontos; head coach = técnico principal; coach = técnico; offensive/defensive coordinator = coordenador ofensivo/defensivo; rookie = calouro; starter = titular; season = temporada; Week = Semana; comeback/rally = virada (só se o time venceu depois de estar atrás) ou reação.
- "beat", "defeat", "top" e "rout" são vencer; "stun" é surpreender; "clinch" é garantir; "hold off" é segurar a reação; "accounts for 3 TDs" é participar de 3 TDs.
- Nomes de pessoas, times, universidades, conferências, divisões, bowls e veículos ficam como no original: Eagles, Bears, Miami of Ohio, AFC East, Cure Bowl. Times e universidades levam artigo masculino: "os Eagles", "o Texas".
- "No. 5 Texas" vira "Texas (nº 5)". Placar "31-21" vira "31 a 21"; campanha de vitórias e derrotas, como "13-1", fica "13-1".
- Copie todos os números em algarismos, sem mudar nenhum. Se o texto terminar em "…", a tradução também termina em "…", sem completar a frase.
- Resumo vazio continua vazio.

Responda só com JSON, sem comentários: {"itens":[{"i":0,"t":"...","d":"..."}]}, com um item para cada notícia recebida."""

WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
         "first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5, "sixth": 6, "seventh": 7, "eighth": 8, "ninth": 9, "tenth": 10}


def call(url, token, body=None):
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                                 data=json.dumps(body).encode() if body else None)
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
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


def faithful(src, out):
    """Tradução aceitável: não vazia, de tamanho parecido e com os mesmos números do original."""
    if not src:
        return not out
    if not isinstance(out, str) or not out.strip() or len(out) > 2 * len(src) + 40:
        return False
    extra = re.findall(r"\d+", out)
    for n in re.findall(r"\d+", src):
        if n not in extra:
            return False
        extra.remove(n)
    # número a mais só se estava por extenso no original ("four touchdowns" -> "4 touchdowns")
    spelled = {str(WORDS[w]) for w in re.findall(r"[a-z]+", src.lower()) if w in WORDS}
    return all(n in spelled for n in extra)


def key(a):
    return a["headline"], a.get("desc") or ""


def articles(rep):
    return [a for r in rep.values() if r for part in ("recaps", "news") for a in r.get(part) or []]


def reuse(rep, old):
    """Leva as traduções já feitas para o report novo."""
    done = {key(a): a["pt"] for a in articles(old) + articles(rep) if a.get("pt")}
    for a in articles(rep):
        if key(a) in done:
            a["pt"] = done[key(a)]


def translate(rep, ask):
    """Preenche "pt" no que falta. "ask" recebe a lista de notícias e devolve o texto do modelo."""
    todo = list({key(a): a for a in articles(rep) if not a.get("pt")}.values())[:MAX_ITEMS]
    for k in range(0, len(todo), BATCH):
        part = todo[k:k + BATCH]
        try:
            got = parse(ask([{"i": i, "t": a["headline"], "d": a.get("desc") or ""} for i, a in enumerate(part)]))
        except (RuntimeError, OSError) as e:
            print(f"::warning::A tradução das notícias parou: {e}")
            break
        for i, a in enumerate(part):
            t, d = (got.get(i) or {}).get("t"), (got.get(i) or {}).get("d") or ""
            if faithful(a["headline"], t) and faithful(a.get("desc") or "", d):
                a["pt"] = {"headline": t.strip(), "desc": d.strip()}
            else:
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
    acc = None

    def ask(news):
        nonlocal acc
        acc = acc or account(token)
        body = {"messages": [{"role": "system", "content": PROMPT}, {"role": "user", "content": json.dumps(news, ensure_ascii=False)}],
                "max_tokens": 6000, "temperature": 0.2}
        if "gpt-oss" in MODEL:
            body["reasoning_effort"] = "low"
        return answer_text(call(f"{API}/{acc}/ai/run/{MODEL}", token, body))

    done, total = translate(rep, ask)
    print(f"{done} de {total} notícias novas traduzidas")
    if done:
        with open(PATH, "w", encoding="utf-8") as f:
            json.dump(rep, f, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
