"""The draft-class production board (src/cfb/prospects.py + tools/refresh_prospect_board.py).

No network: the scoring is exercised on hand-made season blocks, and the shipped board file is
checked for shape. Run from the repository root.
"""
import datetime
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
passed = total = 0


def chk(cond, label):
    global passed, total
    total += 1
    passed += bool(cond)
    print(("  PASS: " if cond else "  FAIL: ") + label)


try:
    from src.cfb import prospects, percentiles
    import pandas  # noqa: F401
except Exception as e:  # the bare interpreter has no pandas: nothing to test here
    print(f"  SKIP: needs pandas ({type(e).__name__})")
    print("RESULT: 0/0 skipped")
    sys.exit(0)

print("=== level of competition ===")
chk(prospects.level("SEC") == "P4" and prospects.level("FBS Independents") == "P4", "power conferences and FBS independents count in full")
chk(prospects.level("Sun Belt") == "G5" and prospects.level("Mid-American") == "G5", "the rest of FBS a little less")
chk(prospects.level("Big Sky") == "FCS" and prospects.level(None) == "FCS", "FCS, and anything unknown, a lot less")
chk(prospects.LEVEL_FACTOR["P4"] > prospects.LEVEL_FACTOR["G5"] > prospects.LEVEL_FACTOR["FCS"], "the factors are ordered")

print("=== the comparison pool comes from the seed's own profiles ===")
profiles = {}
for i in range(40):
    profiles[f"w{i}"] = {"pos": "WR", "rep": "2024", "seasons": {"2024": {
        "tgt": 60 + i, "dominator": 10 + i, "tgt_share": 10 + i * .5, "yptpa": 1 + i * .05, "epa_play": i * .02,
        "succ": 40 + i * .5, "ypr": 10 + i * .2, "expl_rate": 5 + i * .3}}}
profiles["thin"] = {"pos": "WR", "rep": "2024", "seasons": {"2024": {"tgt": 3, "dominator": 99, "tgt_share": 99, "yptpa": 9, "epa_play": 9, "succ": 99, "ypr": 40, "expl_rate": 90}}}
ref = prospects.reference_from_profiles(profiles)
chk(ref["pos"]["WR"]["dominator"]["n"] == 40, "a four-target season is not part of the pool")
chk(percentiles.rank(ref, "WR", "dominator", 49) == 100.0 and percentiles.rank(ref, "WR", "dominator", 10) == 0.0, "the best and worst of the pool rank 100 and 0")
mid = percentiles.rank(ref, "WR", "dominator", 29.5)
chk(45 <= mid <= 55, "the middle of the pool ranks about 50")

print("=== the tool's clock ===")
sys.path.insert(0, "tools")
import refresh_prospect_board as tool  # noqa: E402
chk(tool.college_season(datetime.date(2026, 12, 16)) == 2026, "December: this fall's season")
chk(tool.college_season(datetime.date(2027, 3, 1)) == 2026, "March: still last fall's (the draft has not happened)")
chk(tool.college_season(datetime.date(2027, 9, 5)) == 2027, "September: the new season")

print("=== joining the scouting board ===")
bd = {"players": [{"id": "7", "pos": "WR", "pos_rank": 2, "score": 88.0, "college": "Ohio State"}, {"id": "8", "pos": "QB", "pos_rank": 1, "score": 70.0, "college": "Utah"}]}
sc = [{"id": "x", "rank": 1, "pos": "EDGE", "name": "E", "college": "Texas"}, {"id": "7", "rank": 2, "pos": "WR", "name": "W", "college": None}]
prospects.attach_scouting(bd, sc)
chk(bd["players"][0]["scout_rank"] == 2 and "scout_rank" not in bd["players"][1], "our row learns its scouting rank, matched on the athlete id")
chk(sc[1]["score"] == 88.0 and sc[1]["prod_rank"] == 2 and sc[1]["college"] == "Ohio State" and "score" not in sc[0], "the scouting row learns our score (and a missing school)")
chk(bd["scout"]["source"] == "ESPN" and len(bd["scout"]["players"]) == 2, "the board carries the scouting list and names its source")
bd2 = {"players": []}
chk("scout" not in prospects.attach_scouting(bd2, []), "nothing published: no scouting block at all")

print("=== the shipped board ===")
path = os.path.join("seeds", "triplecrown_seed.prospects.json")
if os.path.exists(path):
    b = json.load(open(path))
    ps = b["players"]
    chk(b["schema"] == prospects.SCHEMA and b["class"] == b["season"] + 1, "schema, and the class is the spring after the season")
    chk(all(p["pos"] in prospects.POSITIONS for p in ps) and len({p["id"] for p in ps}) == len(ps), "skill positions only, nobody twice")
    chk([p["rank"] for p in ps] == list(range(1, len(ps) + 1)) and all(ps[i]["score"] >= ps[i + 1]["score"] for i in range(len(ps) - 1)), "ranked 1..n by score")
    for pos in prospects.POSITIONS:
        got = [p for p in ps if p["pos"] == pos]
        chk(12 <= len(got) <= prospects.KEEP[pos] and [p["pos_rank"] for p in got] == list(range(1, len(got) + 1)), f"{pos}: a full room, position ranks in order")
    chk(all(p["level"] in prospects.LEVEL_FACTOR and p.get("stats") for p in ps), "every row carries its level and its stat line")
    chk(all((p["stats"].get(prospects.MIN_VOLUME[p["pos"]][0]) or 0) >= prospects.MIN_VOLUME[p["pos"]][1] for p in ps if prospects.MIN_VOLUME[p["pos"]][0] in p["stats"]), "nobody below a starter's workload")
    chk(os.path.exists(path + ".gz"), "the .gz the app downloads is there")
    if b.get("scout"):
        sp = b["scout"]["players"]
        chk([p["rank"] for p in sp] == sorted(p["rank"] for p in sp) and all(p.get("name") and p.get("pos") for p in sp), "scouting rows are in rank order with a name and a position")
        chk(not any("analysis" in p or "text" in p for p in sp), "none of the source's written reports are shipped")
else:
    print("  (no board file in this checkout — shape checks skipped)")

print(f"\nRESULT: {passed}/{total} passed")
sys.exit(0 if passed == total else 1)
