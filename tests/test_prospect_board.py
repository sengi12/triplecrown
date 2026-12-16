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

print("=== unit context for linemen and defenders ===")
import pandas as pd  # noqa: E402
from src.cfb import def_unit, ol_unit  # noqa: E402
rows = []
for team, yards, sack_every in (("Stout", 1, 5), ("Soft", 7, 50)):
    for i in range(400):
        is_pass = i % 2 == 0
        sack = is_pass and i % (2 * sack_every) == 0
        rows.append({"pos_team": "Opp" + team, "def_pos_team": team, "conference": "SEC", "home_team": team, "away_team": "Opp" + team,
                     "home_team_pregame_elo": 1600, "away_team_pregame_elo": 1500, "rush": 0 if is_pass else 1, "pass": 1 if is_pass else 0,
                     "sack": 1 if sack else 0, "pass_attempt": 1 if is_pass and not sack else 0, "completion": 1 if is_pass and not sack and i % 4 == 0 else 0,
                     "yards_gained": -6 if sack else yards, "EPA": (yards - 4) / 10, "success": 1 if yards > 4 else 0, "garbage": False})
        rows.append(dict(rows[-1], pos_team=team, def_pos_team="Opp" + team))
units = def_unit.unit_table(pd.DataFrame(rows))
chk(set(units) >= {"Stout", "Soft"} and units["Stout"]["plays"] == 400, "one row per defense, counted on the snaps it defended")
chk(units["Stout"]["epa"] < units["Soft"]["epa"] and units["Stout"]["pct"]["epa"] > units["Soft"]["pct"]["epa"], "allowing less ranks higher")
chk(units["Stout"]["sack"] > units["Soft"]["sack"] and units["Stout"]["pct"]["sack"] > units["Soft"]["pct"]["sack"], "more sacks ranks higher")
chk(units["Stout"]["opp_elo"] == 1500 and units["Stout"]["pool"] == "FBS", "the schedule is the offenses it faced, and the pool is its division")
chk(all(set(u["pct"]) == {m for m, _ in def_unit.METRICS} for u in units.values()), "every metric has a percentile")
prospects._UNITS.clear()
prospects._UNITS[2026] = {"ol": {"Stout": {"ly": 3.1, "pct": {"ly": 80}}}, "def": units, "teams": {"1": "Stout", "2": "Stout", "3": "Nowhere"}, "years": {"1": 3}}
b = {"scout": {"players": [{"id": "1", "pos": "EDGE"}, {"id": "2", "pos": "OT"}, {"id": "3", "pos": "CB"}, {"id": "1", "pos": "WR"}]}}
prospects.attach_units(b)
sp = b["scout"]["players"]
chk(sp[0]["def_unit"]["seasons"][0]["team"] == "Stout" and sp[0]["def_unit"]["schema"] == def_unit.SCHEMA and sp[0]["year"] == 3, "a defender gets his defense's seasons, and his class year")
chk(sp[1]["ol_unit"]["seasons"][0]["ly"] == 3.1 and sp[1]["ol_unit"]["schema"] == ol_unit.SCHEMA and "def_unit" not in sp[1], "a lineman gets his line's")
chk("def_unit" not in sp[2] and "ol_unit" not in sp[3] and "def_unit" not in sp[3], "no row for a team without a table; none for a skill player")
prospects._UNITS.clear()

print("=== a ranked prospect keeps his numbers ===")
prospects._EXTRA.clear(); prospects._THIN.clear()
mk = lambda i, name, pos, score, pr: {"id": i, "name": name, "pos": pos, "score": score, "pos_rank": pr, "rank": 0}
bb = {"season": 2026, "players": [mk("1", "Top Passer", "QB", 90, 1)]}
prospects._EXTRA["7"] = mk("7", "Famous Name", "QB", 28, 84)
prospects._EXTRA["8"] = mk("8", "Nobody Ranked", "QB", 27, 85)
prospects._THIN["9"] = {"name": "Hurt Guy", "pos": "QB", "seasons": {"2026": {"dropbacks": 106}}, "conf": "Big Ten", "low": {"key": "dropbacks", "n": 106, "floor": 200}}
prospects._THIN["55"] = {"name": "Other Id Jr.", "pos": "WR", "seasons": {"2026": {"tgt": 20}}, "conf": "SEC", "low": {"key": "tgt", "n": 20, "floor": 55}}
sc = [{"id": "7", "rank": 1, "name": "Famous Name", "pos": "QB"}, {"id": "9", "rank": 2, "name": "Hurt Guy", "pos": "QB"},
      {"id": "77", "rank": 3, "name": "Other Id", "pos": "WR"}, {"id": "500", "rank": 4, "name": "Gone Away", "pos": "QB"}]
prospects.attach_scouting(bb, sc)
ids = [p["id"] for p in bb["players"]]
chk(ids == ["1", "7"] and bb["players"][1]["pos_rank"] == 84 and bb["players"][1]["rank"] == 2, "a ranked player outside our cut comes back, at his true position rank; an unranked one does not")
chk(sc[0]["score"] == 28 and sc[0]["prod_rank"] == 84, "and the scouting row shows his score")
chk(sc[1]["low"] == {"key": "dropbacks", "n": 106, "floor": 200} and "2026" in sc[1]["seasons"] and "score" not in sc[1], "a ranked player under the volume floor carries his seasons and the reason, not a score")
chk(sc[2].get("low", {}).get("n") == 20 and "77" in prospects._THIN, "a second id for the same player is matched by name and position")
chk("low" not in sc[3] and "score" not in sc[3], "a player with no snaps on record has neither")
prospects._EXTRA.clear(); prospects._THIN.clear()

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
        ranks = [p["pos_rank"] for p in got]
        chk(len(got) >= 12 and ranks == sorted(set(ranks)) and all(p.get("scout_rank") for p in got if p["pos_rank"] > prospects.KEEP[pos]),
            f"{pos}: a full room, position ranks in order; past the cut only players the scouting board ranks")
    chk(all(p["level"] in prospects.LEVEL_FACTOR and p.get("stats") for p in ps), "every row carries its level and its stat line")
    chk(all((p["stats"].get(prospects.MIN_VOLUME[p["pos"]][0]) or 0) >= prospects.MIN_VOLUME[p["pos"]][1] for p in ps if prospects.MIN_VOLUME[p["pos"]][0] in p["stats"]), "nobody below a starter's workload")
    chk(os.path.exists(path + ".gz"), "the .gz the app downloads is there")
    if b.get("scout"):
        sp = b["scout"]["players"]
        chk([p["rank"] for p in sp] == sorted(p["rank"] for p in sp) and all(p.get("name") and p.get("pos") for p in sp), "scouting rows are in rank order with a name and a position")
        chk(not any("analysis" in p or "text" in p for p in sp), "none of the source's written reports are shipped")
        line = [p for p in sp if p["pos"] in prospects.OL_SCOUT]
        dfn = [p for p in sp if p["pos"] in def_unit.DEF_POSITIONS]
        chk(sum("ol_unit" in p for p in line) >= len(line) * .7 and sum("def_unit" in p for p in dfn) >= len(dfn) * .7, "most ranked linemen and defenders carry unit context")
        chk(all(isinstance(p["grade"], (int, float)) for p in sp if "grade" in p), "a scouting grade, where published, is a number")
    proj = [p for p in ps if p.get("prospect")]
    chk(all(p.get("scout_rank") == p["prospect"]["pick"] and p["prospect"]["projected"] and 0 < p["prospect"]["prob"] < 1 for p in proj), "a projected hit chance exists only off a scouting rank, and says it is projected")
    chk(all(str(b["season"]) in p.get("seasons", {}) and "log" not in p["seasons"][str(b["season"])] for p in ps), "every production row has its season table, without game logs")
else:
    print("  (no board file in this checkout — shape checks skipped)")

print(f"\nRESULT: {passed}/{total} passed")
sys.exit(0 if passed == total else 1)
