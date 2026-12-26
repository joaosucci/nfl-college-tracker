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
acc()
save("markets", lambda: u.papi("markets"))
acc()
save("us", lambda: u.papi("odds-by-tournaments", bookmaker="bet365", tournamentIds="31,132,17,27625", verbosity=3))
save("sb", lambda: u.papi("odds-by-tournaments", bookmaker="sportingbet", tournamentIds="31,132,17,27625", verbosity=3))
acc()
