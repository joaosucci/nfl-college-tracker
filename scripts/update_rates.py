#!/usr/bin/env python3
"""Cotação do dólar para as moedas das preferências (Frankfurter, bancos centrais, sem chave).
Grava site/data/rates.json. Só roda se os dados tiverem mais de 20 horas, a não ser com --force.
"""
import json
import os
import sys
import time

from update_depth import DATA, get

OUT = os.path.join(DATA, "rates.json")
URL = "https://api.frankfurter.dev/v1/latest?base=USD&symbols=BRL,EUR,GBP"


def main():
    old = {}
    if os.path.exists(OUT):
        try:
            old = json.load(open(OUT))
        except ValueError:
            old = {}
    if "--force" not in sys.argv and time.time() - old.get("updated", 0) < 20 * 3600:
        print("rates.json tem menos de 20 horas, nada a fazer")
        return
    d = get(URL) or {}
    rates = d.get("rates") or {}
    if not all(isinstance(rates.get(c), (int, float)) and rates[c] > 0 for c in ("BRL", "EUR", "GBP")):
        print("cotação não veio, mantém a anterior")
        return
    with open(OUT, "w") as f:
        json.dump({"updated": int(time.time()), "date": d.get("date"), "USD": 1, **rates}, f, separators=(",", ":"))
    print(f"cotação de {d.get('date')}: {rates}")


if __name__ == "__main__":
    main()
