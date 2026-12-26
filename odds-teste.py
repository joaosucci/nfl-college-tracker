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
import gzip, base64
us, sb, mk = (json.load(open(f"out/{n}.json")) for n in ("us", "sb", "markets"))
used = {k for d in (us, sb) for f in d for b in f["bookmakerOdds"].values() for k in b["markets"]}
mk = [m for m in mk if str(m["marketId"]) in used or m["sportId"] in (12, 20) and "layer" not in str(m)]
keep = {}
for d in (us, sb):
    for f in d: keep.setdefault((id(d), f["tournamentId"]), []).append(f)
blob = base64.b64encode(gzip.compress(json.dumps({"m": mk, "us": [f for k, v in keep.items() if k[0] == id(us) for f in v[:3]], "sb": [f for k, v in keep.items() if k[0] == id(sb) for f in v[:3]]}).encode())).decode()
print("TAM", len(blob))
for i in range(0, min(len(blob), 6000000), 4000): print("B64:" + blob[i:i + 4000])
