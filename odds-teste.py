import sys, json
sys.path.insert(0, "scripts")
import update_odds as u
T = {373: "cdb", 372: "pau", 92: "car", 377: "gau", 379: "min"}
ev = u.papi("odds-by-tournaments", bookmaker="bet365", tournamentIds=",".join(map(str, T)), verbosity=3)
print("Z1", len(ev))
for f in ev: print("Z2", json.dumps([T.get(f["tournamentId"]), f["startTime"], f["participant1Name"], f["participant2Name"], len(((f.get("bookmakerOdds") or {}).get("bet365") or {}).get("markets") or {})]))
