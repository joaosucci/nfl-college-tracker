import sys, json, os
sys.path.insert(0, "scripts")
import update_odds as u
os.makedirs("out", exist_ok=True)
def save(n, f):
    try:
        d = f(); json.dump(d, open(f"out/{n}.json", "w"))
        print(n, "ok", len(d))
    except Exception as e: print(n, type(e).__name__, e)
def acc():
    s = u.papi("account")["subscriptions"][0]; print(s["request_limit"], s["request_count"])
save("markets", lambda: u.papi("markets"))
import collections
mk = [m for m in json.load(open("out/markets.json")) if not m["playerProp"]]
print("CNT", collections.Counter((m["sportId"], m["marketType"], m["period"], m["marketName"][:40]) for m in mk if m["sportId"] in (12, 20)).most_common(60))
want = [m for m in mk if m["period"] in ("fulltime", "result") and m["marketType"] in ("spreads", "totals", "totals-corners", "spreads-games", "totals-games", "totals-rounds", "spreads-sets", "totals-sets", "bothteamsscore", "doublechance") and m["sportId"] in (10, 11, 12, 14, 20)]
out = json.dumps([[m["sportId"], m["marketType"], m["marketId"], m["handicap"], [[o["outcomeId"], o["outcomeName"]] for o in m["outcomes"]], m["marketName"]] for m in want])
for i in range(0, len(out), 4000): print("B64:" + out[i:i+4000].replace("\n", " "))
