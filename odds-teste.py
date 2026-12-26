import sys, json
sys.path.insert(0, "scripts")
import update_odds as u
for t in (373, 372, 92, 377, 379):
    try:
        ev = u.papi("fixtures", tournamentId=t)
        ev = ev if isinstance(ev, list) else ev.get("fixtures", [])
        print("Z1", t, len(ev), sorted(ev[0]) if ev else "")
        for f in ev: print("Z2" + json.dumps([t, f.get("startTime"), f.get("participant1Name"), f.get("participant2Name")]))
    except Exception as e: print("Z3", t, type(e).__name__, e)
