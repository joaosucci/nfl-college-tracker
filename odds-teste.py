import sys
sys.path.insert(0, "scripts")
import update_odds as u
s, left = u.call("/", all="true")
print("Z1 restam", left, [(x["key"], x["active"]) for x in s if "brazil" in x["key"] or "conmebol" in x["key"]])
for t in u.papi("tournaments", sportId=10):
    if t["categoryName"] in ("Brazil", "International Clubs", "South America") or t["tournamentId"] in (390, 373, 480, 372, 92, 377, 379):
        print("Z2", t["tournamentId"], t["categoryName"], "|", t["tournamentName"], t.get("upcomingFixtures"), t.get("futureFixtures"))
a = u.papi("account")["subscriptions"][0]; print("Z3", a["request_limit"], a["request_count"])
