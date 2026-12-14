#!/usr/bin/env python3
"""Seed refresh scheduling + the guards that stop a bad seed being published.

The guards matter more than the scheduling. Several build_seed.py steps degrade to an empty
result when a scrape is blocked — build_ecr() prints a warning and returns {} if FantasyPros
refuses the request. A person running the build sees that warning; a cron job does not. Without
these guards an automated run would commit a seed with no rankings, silently replacing good
data with nothing.

So the bulk of what follows constructs seeds that LOOK like a failed scrape and asserts the
validator rejects them.
"""
import os
import sys
import tempfile
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import seed_refresh as SR  # noqa: E402

PASS = FAILED = 0


def chk(cond, label):
    global PASS, FAILED
    if cond:
        PASS += 1
        print("  PASS:", label)
    else:
        FAILED += 1
        print("  MISS:", label)


def seed(**blocks):
    """A seed-shaped dict. Each block is a dict of N synthetic entries."""
    return {k: {f"p{i}": {"x": 1} for i in range(n)} for k, n in blocks.items()}


print("=== TEST 1: the exact breakage this exists to prevent ===")
# build_ecr() returns {} when FantasyPros blocks the request. That must never ship.
old = seed(ecr=400, seed=1200, history=900, contracts=1600)
new = seed(ecr=0, seed=1200, history=900, contracts=1600)
ok, problems, _ = SR.validate(old, new)
chk(not ok, "a seed whose ECR block emptied is REJECTED")
chk(any("ecr" in p and "0" in p for p in problems), "the rejection names the ecr block")

new2 = seed(seed=1200, history=900, contracts=1600)   # block absent entirely
ok2, problems2, _ = SR.validate(old, new2)
chk(not ok2, "a seed that lost the ECR block entirely is REJECTED")
chk(any("disappeared" in p for p in problems2), "the rejection says the block disappeared")

print("\n=== TEST 2: partial scrapes that return less data ===")
# A source returning half its rows is the more insidious case — no error, just less data.
half = seed(ecr=200, seed=1200, history=900, contracts=1600)
ok, problems, _ = SR.validate(old, half)
chk(not ok, "ECR at 50% of previous is REJECTED (floor is 80%)")
chk(any("50%" in p for p in problems), "the rejection reports the actual percentage")

contracts_gone = seed(ecr=400, seed=1200, history=900, contracts=100)
ok, _, _ = SR.validate(old, contracts_gone)
chk(not ok, "contracts collapsing from 1600 to 100 is REJECTED")

core_loss = seed(ecr=400, seed=600, history=900, contracts=1600)
ok, _, _ = SR.validate(old, core_loss)
chk(not ok, "the core seed block halving is REJECTED (tightest guard, 90%)")

print("\n=== TEST 3: legitimate change is allowed through ===")
same = seed(ecr=400, seed=1200, history=900, contracts=1600)
ok, problems, _ = SR.validate(old, same)
chk(ok, "an unchanged seed passes")

grown = seed(ecr=460, seed=1250, history=980, contracts=1700)
ok, _, _ = SR.validate(old, grown)
chk(ok, "a seed that grew passes")

drift = seed(ecr=380, seed=1180, history=880, contracts=1550)
ok, _, warnings = SR.validate(old, drift)
chk(ok, "small real-world shrinkage (players retiring) passes")
chk(len(warnings) > 0, "…but is reported as a note, so drift stays visible")

print("\n=== TEST 4: a brand-new block is not treated as loss ===")
fresh = seed(ecr=400, seed=1200, history=900, contracts=1600, ktc=500)
ok, _, _ = SR.validate(old, fresh)
chk(ok, "adding a block nobody had before is fine")

ok, _, _ = SR.validate({}, seed(ecr=400, seed=1200))
chk(ok, "a first-ever build (no previous seed) is not blocked")

print("\n=== TEST 5: additions emptying is rejected ===")
# build_additions returns {} ONLY when an nflverse roster csv failed to download — the block
# never folds into history — so a 32 → 0 drop is a broken build, not the end of an offseason.
old_add = seed(ecr=400, seed=1200, additions=32)
new_add = seed(ecr=400, seed=1200, additions=0)
ok, problems, _ = SR.validate(old_add, new_add)
chk(not ok and any('additions' in p for p in problems), "additions going to zero is rejected (roster csv download error)")
# And a sub-table disappearing inside a healthy-looking total is caught too.
old_sub = seed(ecr=400, seed=1200); old_sub["ecr"] = {"ppr": {str(i): {"x": 1} for i in range(200)}, "half_ppr": {str(i): {"x": 1} for i in range(200)}}
new_sub = seed(ecr=400, seed=1200); new_sub["ecr"] = {"ppr": {str(i): {"x": 1} for i in range(400)}, "half_ppr": {}}
ok, problems, _ = SR.validate(old_sub, new_sub)
chk(not ok and any('ecr.half_ppr' in p for p in problems), "one ECR format emptying is rejected even when the total grew")

print("\n=== TEST 6: a broken build is never accepted ===")
ok, _, _ = SR.validate(old, {})
chk(not ok, "an empty seed is rejected")
ok, _, _ = SR.validate(old, None)
chk(not ok, "a null seed is rejected")
ok, _, _ = SR.validate(old, "not a seed")
chk(not ok, "a non-object seed is rejected")

print("\n=== TEST 7: scheduling ===")
now = time.time()
st = {"sources": {}}
isdue, why = SR.due("sleeper", SR.SOURCES["sleeper"], st, now)
chk(isdue and "never" in why, "a source never refreshed is due")

st = {"sources": {"sleeper": {"last": now - 2 * SR.DAY}}}
isdue, _ = SR.due("sleeper", SR.SOURCES["sleeper"], st, now)
chk(isdue, "sleeper is due after 2 days (daily cadence)")

st = {"sources": {"sleeper": {"last": now - 3600}}}
isdue, why = SR.due("sleeper", SR.SOURCES["sleeper"], st, now)
chk(not isdue, "sleeper an hour old is not due")
chk("fresh" in why, "…and says why")

st = {"sources": {"ecr": {"last": now - 3 * SR.DAY}}}
isdue, _ = SR.due("ecr", SR.SOURCES["ecr"], st, now)
chk(not isdue, "ECR is not re-scraped after 3 days (weekly cadence)")
st = {"sources": {"ecr": {"last": now - 8 * SR.DAY}}}
isdue, _ = SR.due("ecr", SR.SOURCES["ecr"], st, now)
chk(isdue, "ECR is due after 8 days")

# The chart is monthly but posted on no fixed day; a 30-day interval anchored to the last
# refresh left the previous month's chart up for weeks after the new one went out.
st = {"sources": {"dynasty": {"last": now - 3 * SR.DAY}}}
isdue, _ = SR.due("dynasty", SR.SOURCES["dynasty"], st, now)
chk(not isdue, "the dynasty chart is not scraped again three days on")
st = {"sources": {"dynasty": {"last": now - 8 * SR.DAY}}}
isdue, _ = SR.due("dynasty", SR.SOURCES["dynasty"], st, now)
chk(isdue, "but it is looked for weekly, so a new month's chart lands within seven days of posting")

print("\n=== TEST 8: roster movement is scheduled, now that Spotrac is gone ===")
# Spotrac could never be scheduled (403 from datacenter IPs). nflverse can, which is the
# whole point of the swap — offseason moves now refresh unattended like everything else.
chk("spotrac" not in SR.SOURCES, "Spotrac is no longer a source at all")
chk("roster_moves" in SR.SOURCES, "roster movement is sourced from nflverse")
# Driven by upstream timestamps, not a clock: the draft and trade feeds move in bursts, so a
# fixed interval would either re-scrape for nothing or sit stale for days after a real update.
spec = SR.SOURCES["roster_moves"]
chk(spec["every"] is None, "roster movement has no fixed interval")
chk(spec.get("upstream") == ["rosters", "draft_picks", "trades"],
    "it watches exactly the three feeds build_additions reads")
chk("trades" in spec["upstream"],
    "including the trades feed — the one that lags and is backfilled from the baseline")

print("\n=== TEST 8b: the college cadence beats the draft, not the clock ===")
# A rebuild with an unchanged rookie set is 0.02s (measured) — the cache key is a hash of the
# linked athlete ids, so no parquet is touched. With the cost gone, the only thing a long
# interval buys is phase drift: a 180-day tick landing in January next fires in July, AFTER
# dynasty rookie drafts, which is the one window this data exists for. Sleeper also keeps
# adding UDFAs and camp signings all summer, each changing the id set.
chk(SR.SOURCES["cfb"]["every"] == 90 * SR.DAY, "college profiles refresh every 90 days")
chk(SR.SOURCES["cfb"]["every"] <= 90 * SR.DAY,
    "…and never longer, or a class can miss its own rookie-draft season")
st = {"sources": {"cfb": {"last": now - 95 * SR.DAY}}}
isdue, _ = SR.due("cfb", SR.SOURCES["cfb"], st, now)
chk(isdue, "due once a quarter has passed")
chk(SR.GUARDS["cfb"]["never_empty"] is False,
    "an absent pandas degrades the block rather than rejecting the whole build")
chk(SR.GUARDS["cfb"]["min_ratio"] == 0.70,
    "a ratio floor tolerates the one big step each April when a class turns over")

print("\n=== TEST 9: nflverse freshness is read, not assumed ===")
state = {"nflverse": {t: "2020-01-01 00:00:00 EST" for t in SR.NFLVERSE_RELEASES}}
chk(len(SR.NFLVERSE_RELEASES) == 6, "the 6 frozen-feed releases are tracked (living feeds moved out — see TEST 13)")
chk("pbp" in SR.NFLVERSE_RELEASES and "ftn_charting" in SR.NFLVERSE_RELEASES,
    "including pbp and the charting family")
chk(SR.SOURCES["nflverse"]["every"] is None,
    "nflverse has no fixed cadence — its sections update on different schedules")

print("\n=== TEST 10: cache invalidation hits only its own source ===")
with tempfile.TemporaryDirectory() as tmp:
    real_cache = SR.CACHE
    SR.CACHE = tmp
    try:
        for d in ("fantasypros", "contracts", "nflverse", "sharp"):
            os.makedirs(os.path.join(tmp, d))
            open(os.path.join(tmp, d, "x.json"), "w").write("{}")
        for f in ("players.json", "proj_2026.json", "stats_2025.json"):
            open(os.path.join(tmp, f), "w").write("{}")

        removed = SR.invalidate(SR.SOURCES["ecr"])
        chk(not os.path.exists(os.path.join(tmp, "fantasypros")), "refreshing ECR clears cache/fantasypros")
        chk(os.path.exists(os.path.join(tmp, "contracts")), "…and leaves contracts alone")
        chk(os.path.exists(os.path.join(tmp, "players.json")), "…and leaves Sleeper alone")
        chk(len(removed) == 1, "it reports what it cleared")

        SR.invalidate(SR.SOURCES["sleeper"])
        chk(not os.path.exists(os.path.join(tmp, "players.json")), "the sleeper glob clears players.json")
        chk(not os.path.exists(os.path.join(tmp, "stats_2025.json")), "…and the stats_* glob")
        chk(os.path.exists(os.path.join(tmp, "nflverse")), "…and still leaves nflverse alone")

        SR.invalidate({"paths": ["does_not_exist_*"]})
        chk(True, "invalidating a missing path does not raise")
    finally:
        SR.CACHE = real_cache

print("\n=== TEST 11: every source is well formed ===")
for name, spec in SR.SOURCES.items():
    chk(isinstance(spec.get("paths"), list) and spec["paths"], f"{name}: has cache paths")
    chk("why" in spec and spec["why"], f"{name}: explains itself in the report")

print("\n=== TEST 12: the in-season sidecar source + its own guard ===")
# Upstream-driven, scoped to the CURRENT season's cache files only. It was weekly, then a
# 6-hour clock; a clock is the wrong instrument for data that lands at an irregular hour
# the morning after a game (2026-09-11: a forced refresh moved the anchor, the next cron
# skipped the sidecar while nflverse already carried the previous night's game; the fix
# of "rebuild every run" then rebuilt twice a day for nothing). Now the refresher watches
# the releases the sidecar reads and rebuilds when one has moved — with a daily ceiling.
ins = SR.SOURCES["inseason"]
chk(ins.get("upstream") == ["pbp", "nextgen_stats", "snap_counts", "pfr_advstats", "ftn_charting"],
    "inseason: watches exactly the releases the sidecar is built from")
chk(ins["every"] == SR.DAY, "inseason: a daily ceiling under the upstream trigger")
chk(SR.SIDECAR_UPSTREAM == ins["upstream"], "SIDECAR_UPSTREAM is the same list")
try:
    import src.nflverse.inseason as _ins_mod  # needs pandas; parity check only where importable
    chk(list(_ins_mod.SIDECAR_UPSTREAM) == list(SR.SIDECAR_UPSTREAM),
        "…and matches the builder's own SIDECAR_UPSTREAM (the stamps it records)")
except Exception:
    pass
chk(ins.get("in_season_only") is True, "inseason: dormant outside the season")
chk(any(str(SR._CUR_SEASON) in p for p in ins["paths"]), "inseason: invalidates only the current season's files")
# And the mirror image: the five completed seasons are frozen while games are being played,
# so nightly nflverse republishes cannot trigger a full five-season rebuild every day.
chk(SR.SOURCES["nflverse"].get("offseason_only") is True, "nflverse (historical): frozen in season")
chk(not SR.SOURCES["inseason"].get("offseason_only") and not SR.SOURCES["nflverse"].get("in_season_only"),
    "the two nflverse sources are gated to opposite halves of the year")

import json as _json  # noqa: E402


def _side_case(old, new, season_type="regular"):
    """Run check_inseason_sidecar with `new` on disk (None = file absent)."""
    real_path, real_state = SR.SIDECAR_INSEASON, SR._SEED_STATE
    fd = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
    try:
        if new is None:
            fd.close()
            os.unlink(fd.name)
        else:
            fd.write(_json.dumps(new))
            fd.close()
        SR.SIDECAR_INSEASON = fd.name
        SR._SEED_STATE = dict(real_state, season_type=season_type)
        return SR.check_inseason_sidecar(old)
    finally:
        SR.SIDECAR_INSEASON, SR._SEED_STATE = real_path, real_state
        if new is not None and os.path.exists(fd.name):
            os.unlink(fd.name)


ok, _ = _side_case({"season": 2026, "weeks": [1, 2, 3]}, {"season": 2026, "weeks": [1, 2]})
chk(not ok, "weeks list shrinking for the same season is REJECTED (a broken pbp read)")
ok, _ = _side_case({"season": 2026, "weeks": [1, 2]}, {"season": 2026, "weeks": [1, 2, 3]})
chk(ok, "weeks growing passes")
ok, _ = _side_case({"season": 2026, "weeks": [1, 2]}, {"season": 2027, "weeks": [1]})
chk(ok, "a NEW season starting near-empty passes (additions-style policy)")
ok, _ = _side_case(None, {"season": 2026, "weeks": [1]})
chk(ok, "first-ever sidecar passes")
ok, _ = _side_case({"season": 2026, "weeks": [1, 2]}, None, season_type="regular")
chk(not ok, "sidecar vanishing MID-SEASON is REJECTED")
ok, _ = _side_case({"season": 2026, "weeks": list(range(1, 19))}, None, season_type="off")
chk(ok, "offseason retirement of the sidecar passes")

print("\n=== TEST 13: the historical block only watches frozen-feed releases ===")
# players/rosters/weekly_rosters release stamps move near-daily (camp churn / nightly in
# season) while their completed-season files are frozen — watching them rebuilt the whole
# historical block daily. See the NFLVERSE_RELEASES note.
for tag in ("players", "rosters", "weekly_rosters"):
    chk(tag not in SR.NFLVERSE_RELEASES, f"'{tag}' is not a historical-block trigger any more")
for tag in ("pbp", "pfr_advstats", "ftn_charting", "snap_counts"):
    chk(tag in SR.NFLVERSE_RELEASES, f"'{tag}' still is")
chk(set(SR.SOURCES["roster_moves"]["upstream"]) == {"rosters", "draft_picks", "trades"},
    "roster_moves keeps watching the living roster feeds on its own")

print("\n=== TEST 14: upstream damping — at most one historical rebuild per min_gap ===")
_now = time.time()
_spec = SR.SOURCES["nflverse"]
chk(_spec.get("min_gap") == 7 * SR.DAY, "nflverse carries a 7d min gap")
d, why = SR.upstream_damped("nflverse", _spec, {"sources": {"nflverse": {"last": _now - 2 * SR.DAY}}}, _now)
chk(d and "damped" in why, "upstream moved 2d after a rebuild → damped")
d, _ = SR.upstream_damped("nflverse", _spec, {"sources": {"nflverse": {"last": _now - 8 * SR.DAY}}}, _now)
chk(not d, "8d after a rebuild the movement goes through")
d, _ = SR.upstream_damped("nflverse", _spec, {"sources": {}}, _now)
chk(not d, "never-refreshed is never damped")
d, _ = SR.upstream_damped("roster_moves", SR.SOURCES["roster_moves"], {"sources": {"roster_moves": {"last": _now - 1}}}, _now)
chk(not d, "sources without a min_gap (roster_moves) are never damped")

print("\n=== TEST 15: a rebuild that only moved the state.asof build stamp is a no-op ===")
_old = {"state": {"season": 2026, "season_type": "pre", "week": 3, "asof": "2026-08-27T09:00:00Z"},
        "seed": {"KC": {"QB": [{"name": "Mahomes"}]}}, "ecr": {"ppr": {"a": 1}}}
import copy as _copy
_new = _copy.deepcopy(_old)
_new["state"]["asof"] = "2026-08-28T09:00:00Z"
chk(SR.effectively_unchanged(_old, _new), "asof-only difference → effectively unchanged (previous bytes kept)")
_new2 = _copy.deepcopy(_new)
_new2["seed"]["KC"]["QB"][0]["name"] = "Smith"
chk(not SR.effectively_unchanged(_old, _new2), "a real data change is never masked")
_new3 = _copy.deepcopy(_new)
_new3["state"]["week"] = 4
chk(not SR.effectively_unchanged(_old, _new3), "a real STATE change (week rollover) is never masked")
chk(not SR.effectively_unchanged(None, _new), "no previous seed → not 'unchanged'")

print("\n=== TEST 16: the nflverse pulse — stamps read, ages right, games named ===")
_e = SR.parse_nflverse_ts("2026-09-11 10:01:38 EDT")
chk(_e is not None and time.strftime("%Y-%m-%d %H:%M", time.gmtime(_e)) == "2026-09-11 14:01",
    "an EDT stamp parses to the right UTC instant")
_e2 = SR.parse_nflverse_ts("2026-02-10 13:54:06 EST")
chk(_e2 is not None and time.strftime("%H:%M", time.gmtime(_e2)) == "18:54", "…and EST is five hours, not four")
chk(SR.parse_nflverse_ts("garbage") is None and SR._short_ts(None) == "—", "unparseable / missing stamps degrade to a dash")
chk(SR._short_ts("2026-09-11 10:01:38 EDT") == "Fri 09-11 10:01 EDT", "the short form keeps nflverse's own zone")

# A sidecar on disk with provenance: which games its plays cover, which stamps it was built from.
_real_side = SR.SIDECAR_INSEASON
_tmp = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
_json.dump({"season": 2026, "weeks": [1], "asof": "2026-09-11T15:56:37Z",
            "games": {"1": [["SEA", "NE", "2026-09-09"], ["LAR", "SF", "2026-09-10"]]},
            "upstream": {"pbp": "2026-09-11 10:01:38 EDT", "nextgen_stats": "2026-09-11 08:15:55 EDT",
                         "snap_counts": "2026-09-10 12:10:07 EDT", "pfr_advstats": "2026-09-10 06:47:07 EDT",
                         "ftn_charting": "2026-08-31 23:30:12 EDT"}}, _tmp)
_tmp.close()
SR.SIDECAR_INSEASON = _tmp.name
try:
    _now = SR.parse_nflverse_ts("2026-09-11 15:40:00 EDT")
    _pub = {"pbp": "2026-09-11 10:01:38 EDT", "nextgen_stats": "2026-09-11 08:15:55 EDT",
            "snap_counts": "2026-09-11 12:10:07 EDT", "pfr_advstats": "2026-09-10 06:47:07 EDT"}
    lines = SR.pulse_lines(_pub, _now)
    txt = "\n".join(lines)
    chk(len(lines) >= 8, f"the pulse has a row per release plus the sidecar's own lines ({len(lines)} lines)")
    chk("pbp" in txt and "5.6h ago" in txt and "current" in txt, "pbp: published stamp, its age, and 'current' (the sidecar has it)")
    chk("snap_counts" in txt and "MOVED" in txt, "snap_counts moved since the bake → flagged for rebuild")
    chk("ftn_charting" in txt and "unreachable" in txt, "a release nflverse did not answer for says so")
    chk("plays through Thu 09-10: LAR@SF" in txt, "the latest game night is named from the file")
    chk("and Wed 09-09: SEA@NE" in txt, "…and the night before it")
    chk("2 games in the file" in txt, "with the game count")
    chk("sidecar baked Fri 09-11 15:56 UTC" in txt, "and when the sidecar itself was baked")
    # Step summary: only when the workflow provides the file.
    _sum = tempfile.NamedTemporaryFile("w", suffix=".md", delete=False); _sum.close()
    os.environ["GITHUB_STEP_SUMMARY"] = _sum.name
    SR.step_summary(lines)
    with open(_sum.name) as f:
        _md = f.read()
    chk(_md.startswith("### nflverse pulse") and "```" in _md, "the pulse is mirrored to the Actions step summary as a code block")
    del os.environ["GITHUB_STEP_SUMMARY"]
    os.unlink(_sum.name)
finally:
    SR.SIDECAR_INSEASON = _real_side
    os.unlink(_tmp.name)
chk(SR.pulse_lines({}, time.time()) == [] or SR.sidecar_provenance() is not None,
    "no published stamps and no sidecar → no pulse at all")

# The decision: an upstream move rebuilds; nothing moved + young → skip; nothing moved + a day old → ceiling.
_state = {"sources": {"inseason": {"last": time.time() - 3 * 3600}}, "upstream_inseason": {"pbp": "x"}}
_ok, _why = SR.due("inseason", SR.SOURCES["inseason"], _state, time.time())
chk(not _ok and "fresh" in _why, "three hours after a bake with no upstream movement the sidecar is left alone")
_state["sources"]["inseason"]["last"] = time.time() - 26 * 3600
_ok, _why = SR.due("inseason", SR.SOURCES["inseason"], _state, time.time())
chk(_ok, "…but a day later the ceiling rebuilds it regardless")

print("\n=== TEST 16b: the in-season rebuild re-fetches EVERY file the sidecar reads ===")
# September → 2026-11-23: the source watched five releases and invalidated one of them. The
# nflverse cache is download-once, so a snap_counts / nextgen_stats / pfr_advstats release
# moving triggered a rebuild that re-read the old file — weeks 8–10 carried no snaps, no NGS
# and no defender logs until a forced five-season `nflverse` wipe, and week 11 lost them again.
_Y = SR._CUR_SEASON
_live = [f"nflverse/raw/pbp/pbp_{_Y}.csv.gz"] + [f"nflverse/raw/aux/0123abcd_{b}" for b in (
    f"roster_{_Y}.csv", f"roster_weekly_{_Y}.parquet", "games.csv", f"snap_counts_{_Y}.parquet",
    f"advstats_week_pass_{_Y}.parquet", f"advstats_week_rush_{_Y}.parquet", f"advstats_week_def_{_Y}.parquet",
    "advstats_season_pass.csv", "advstats_season_rush.csv", "advstats_season_def.csv",
    "ngs_passing.csv.gz", "ngs_rushing.csv.gz", "ngs_receiving.csv.gz",
    f"ftn_charting_{_Y}.csv", f"stats_player_week_{_Y}.parquet", "players.parquet")]
_frozen = [f"nflverse/raw/pbp/pbp_{_Y - 1}.csv.gz"] + [f"nflverse/raw/aux/0123abcd_{b}" for b in (
    f"roster_{_Y - 1}.csv", f"roster_weekly_{_Y - 1}.parquet", f"snap_counts_{_Y - 1}.parquet",
    f"advstats_week_def_{_Y - 1}.parquet", f"ftn_charting_{_Y - 1}.csv",
    f"stats_player_week_{_Y - 1}.parquet", f"pbp_participation_{_Y - 1}.csv")]
with tempfile.TemporaryDirectory() as _td:
    _real_cache = SR.CACHE
    SR.CACHE = _td
    try:
        for _rel in _live + _frozen:
            _p = os.path.join(_td, *_rel.split("/"))
            os.makedirs(os.path.dirname(_p), exist_ok=True)
            with open(_p, "w") as f:
                f.write("x")
        SR.invalidate(SR.SOURCES["inseason"])
        for _rel in _live:
            chk(not os.path.exists(os.path.join(_td, *_rel.split("/"))),
                f"re-fetched on an in-season rebuild: {_rel.rsplit('/', 1)[1].replace('0123abcd_', '')}")
        for _rel in _frozen:
            chk(os.path.exists(os.path.join(_td, *_rel.split("/"))),
                f"a completed season's file is left alone: {_rel.rsplit('/', 1)[1].replace('0123abcd_', '')}")
    finally:
        SR.CACHE = _real_cache


def _side(weeks=(1, 2), parts=("team", "ngs_weekly", "def_weekly"), rows=60, snaps=40, drop=()):
    """A sidecar-shaped dict: `rows` player-weeks, each carrying `snaps`."""
    d = {"season": 2026, "weeks": list(weeks), "adv_weekly": {"2026": {"weeks": list(weeks)}},
         "player_weekly": {"cols": ["tgt", "snaps", "snap_pct"],
                           "players": {f"00-{i:07d}": {"n": f"p{i}", "p": "WR", "t": "KC",
                                                       "w": {"1": [3, snaps, 55]}} for i in range(rows)}},
         "def_vs_pos": {"teams": {"KC": {"WR": {"1": [1]}}}}, "schedule": {"KC": {"1": "DEN"}},
         "nflverse": {"2026": {p: {"x": 1} for p in parts}}}
    for k in drop:
        d.pop(k, None)
    return d


# Re-fetching has a price: every part is fail-soft, so a download that drops mid-run omits
# its part and the rest would ship. The guard keeps the previous sidecar instead.
chk(SR.sidecar_snap_rows(_side()) == 60 and SR.sidecar_snap_rows(_side(snaps=0)) == 0
    and SR.sidecar_snap_rows({"weeks": []}) == 0, "snap coverage is counted off the player-week rows")
chk(SR.sidecar_live_parts(_side()) == {"team", "ngs_weekly", "def_weekly"} and SR.sidecar_live_parts({}) == set(),
    "the live parts are read from the sidecar's own season")
ok, _ = _side_case(_side(), _side(weeks=(1, 2, 3), rows=90))
chk(ok, "a sidecar that grew passes")
ok, note = _side_case(_side(), _side(parts=("team", "def_weekly")))
chk(not ok and "ngs_weekly" in (note or ""), "a live part that vanished (NGS failed to download) is REJECTED, by name")
ok, note = _side_case(_side(), _side(drop=("def_vs_pos",)))
chk(not ok and "def_vs_pos" in (note or ""), "…and so is a top-level block that vanished")
ok, note = _side_case(_side(), _side(snaps=0))
chk(not ok and "snap" in (note or ""), "snap counts collapsing to nothing is REJECTED (a failed snap_counts read)")
ok, _ = _side_case(_side(), _side(rows=57))
chk(ok, "a few rows moving on a stat correction passes (90% floor)")
ok, _ = _side_case(_side(snaps=0), _side(snaps=0))
chk(ok, "no snaps before and none now passes (opening week, before the file exists)")
ok, _ = _side_case(_side(), dict(_side(weeks=(1,), parts=(), rows=0), season=2027))
chk(ok, "none of it applies across a season change")

print("\n=== TEST 16c: a held-back source is retried daily, not on every look ===")
# KeepTradeCut, 2026-09-21 → 11-23: past its interval, failing its guard, never advancing —
# so every half-hourly look found it due and ran the whole build. The probe's cheap exit
# ("Nothing is stale") did not fire once in two months.
_now = time.time()
_ktc = SR.SOURCES["ktc"]
_st = {"sources": {"ktc": {"last": _now - 92 * SR.DAY}}}
_ok, _ = SR.due("ktc", _ktc, _st, _now)
chk(_ok, "92 days past a 30-day interval is due")
_st["sources"]["ktc"]["attempt"] = _now - 2 * 3600
_ok, _why = SR.due("ktc", _ktc, _st, _now)
chk(not _ok and "held back" in _why, "…but not two hours after an attempt that was held back")
_st["sources"]["ktc"]["attempt"] = _now - 25 * 3600
_ok, _ = SR.due("ktc", _ktc, _st, _now)
chk(_ok, "…and due again a day after that attempt")
_ok, _ = SR.due("ktc", _ktc, {"sources": {"ktc": {"attempt": _now - 60}}}, _now)
chk(not _ok, "a never-refreshed source that was just held back waits too")
chk(SR.RETRY_GAP == SR.DAY, "the retry gap is a day")

print("\n=== TEST 17: a trimmed-but-complete ECR list is not a failed scrape ===")
# 2026-09-14: FantasyPros cut dynasty superflex from 549 to 427 players after week 1 — ranks
# 1..427 with nothing missing. Three refreshes in a row were rejected at 78% of previous.
def ecr_table(n, gaps=()):
    return {f"p{i}": {"rank_ecr": i, "tier": 1, "pos": "WR"} for i in range(1, n + 1) if i not in gaps}
old_e = {"ecr": {"dynasty_superflex": ecr_table(549), "dynasty": ecr_table(437)}, "seed": seed(seed=1200)["seed"]}
trimmed = {"ecr": {"dynasty_superflex": ecr_table(427), "dynasty": ecr_table(476)}, "seed": seed(seed=1200)["seed"]}
ok, problems, warnings = SR.validate(old_e, trimmed)
chk(ok and not problems, "dynasty superflex 549 → 427 with contiguous ranks passes (78% of previous)")
chk(any("dynasty_superflex" in w and "contiguous" in w for w in warnings), "and it is noted as a trimmed list, not silently accepted")
torn = {"ecr": {"dynasty_superflex": ecr_table(549, gaps=set(range(200, 330))), "dynasty": ecr_table(476)}, "seed": seed(seed=1200)["seed"]}
ok, problems, _ = SR.validate(old_e, torn)
chk(not ok and any("dynasty_superflex" in p for p in problems), "a list with a hole in its ranks (a half-loaded page) is still REJECTED")
tiny = {"ecr": {"dynasty_superflex": ecr_table(120), "dynasty": ecr_table(476)}, "seed": seed(seed=1200)["seed"]}
ok, problems, _ = SR.validate(old_e, tiny)
chk(not ok, "a contiguous list far too short to be a consensus (120) is still REJECTED")
chk(SR.ecr_list_complete(ecr_table(427)) and not SR.ecr_list_complete(ecr_table(427, gaps={5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25})),
    "ecr_list_complete: 1..N intact → True; 5% of ranks missing → False")
chk(not SR.ecr_list_complete(seed(ecr=400)["ecr"]), "a table with no ranks at all is not 'complete'")

print("=== per-block fallback: one source's bad day no longer takes the run down ===")
old = seed(ecr=400, seed=1200, history=900, contracts=1600, dynasty_values=300)
new = seed(ecr=0, seed=1200, history=900, contracts=1600, dynasty_values=300)
ok, problems, _ = SR.validate(old, new)
chk(SR.problem_block(problems[0]) == "ecr" and SR.problem_block("ecr.dynasty: 300 → 0 (x)") == "ecr"
    and SR.problem_block("tc model: 900 → 100 players carry a projection") == "seed"
    and SR.problem_block("projections: 900 → 100 players carry a projected line") == "seed"
    and SR.problem_block("something odd") is None,
    "a problem names its block (sub-tables and the two in-seed guards resolve to their block)")
kept, left = SR.fallback_blocks(old, new, problems)
chk(list(kept) == ["ecr"] and not left and new["ecr"] is old["ecr"], "the emptied ECR block is replaced by the previous seed's copy, nothing left unresolved")
ok2, problems2, _ = SR.validate(old, new)
chk(ok2 and not problems2, "and the merged seed then passes every guard")
new = seed(ecr=400, seed=1200, history=900, contracts=1600)   # dynasty chart vanished entirely
_, problems, _ = SR.validate(old, new)
kept, left = SR.fallback_blocks(old, new, problems)
chk("dynasty_values" in kept and new.get("dynasty_values") is old["dynasty_values"] and not left, "a block that vanished (the chart not published yet) comes back from the previous seed too")
brand_new = seed(ecr=0, seed=1200, history=900, contracts=1600)
kept, left = SR.fallback_blocks({}, brand_new, ["ecr: 400 → 0 (block emptied)"])
chk(not kept and left == ["ecr: 400 → 0 (block emptied)"], "with no previous copy to stand in, the problem stays unresolved (the run rejects as before)")
chk(SR.BLOCK_SOURCE["dynasty_values"] == "dynasty" and SR.BLOCK_SOURCE["ecr"] == "ecr" and SR.BLOCK_SOURCE["seed"] == "sleeper"
    and all(v in SR.SOURCES for v in SR.BLOCK_SOURCE.values()), "every fallen-back block maps to a real source, whose cadence anchor is then held")
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools", "seed_refresh.py")).read()
chk("kept_blocks, problems = fallback_blocks(old_seed, new_seed, problems)" in src and "stale = [n for n in stale if n not in held]" in src
    and "json.dump(new_seed, f)" in src, "main(): falls back, writes the merged seed, and does not advance the held sources")

print("=== invalidating contracts keeps the per-player pages ===")
# cache/contracts/players/ is one page per player, keyed by his summary line, so only a deal
# that moved re-reads itself. Wiping it with the position tables sent every refresh to fetch
# ~800 pages cold; once OverTheCap slowed down that outran the job and the refresh looped on
# the timeout for four days (2026-10-29 → 11-02).
with tempfile.TemporaryDirectory() as td:
    _old_cache = SR.CACHE
    SR.CACHE = td
    os.makedirs(os.path.join(td, "contracts", "players"))
    for rel in ("contracts/QB.json", "contracts/WR.json", "contracts/players/joe-burrow-8741.json"):
        with open(os.path.join(td, rel), "w") as f:
            f.write("{}")
    removed = SR.invalidate(SR.SOURCES["contracts"])
    chk(not os.path.exists(os.path.join(td, "contracts", "QB.json")) and not os.path.exists(os.path.join(td, "contracts", "WR.json")),
        "the position tables are cleared, so the next build re-reads them")
    chk(os.path.exists(os.path.join(td, "contracts", "players", "joe-burrow-8741.json")),
        "the per-player pages survive — a deal that moved re-reads itself off its summary key")
    chk(sorted(removed) == ["contracts/QB.json", "contracts/WR.json"], f"and the log names exactly what went ({removed})")
    SR.CACHE = _old_cache

print("=== the stale inputs reach a human ===")
bs = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "build_seed.py")).read()
chk("⚠ HC_PRIOR_JOBS is stale" in bs and "⚠ HC_PLAYCALLERS is stale" in bs, "the build warns when a new head coach has no former-role line, or a playcaller entry names a departed coach")
wf = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".github", "workflows", "refresh-seed.yml")).read()
chk("issues: write" in wf and "Flag inputs that need a hand" in wf and "is stale|kept the previous" in wf
    and "gh issue list --state open" in wf and "gh issue create" in wf, "the refresh workflow turns those lines into one open issue, and never a second while one is open")
chk("actions/cache/restore@v4" in wf and "actions/cache/save@v4" in wf
    and "if: always() && steps.probe.outputs.stale == 'true'" in wf.split("Save scrape cache")[1][:200],
    "the scrape cache is saved by an explicit step that runs even when the job is cancelled at its timeout — the pages a crawl did fetch are kept for the next run")

print("=== the looks do not depend on GitHub delivering a cron ===")
# GitHub delivered 3-6 scheduled runs a day of the ~26 asked for (December 2026), so nflverse's
# Thursday-night play-by-play waited twelve hours for a look. In season the probe step now
# watches, and each run hands over to the next.
probe = wf.split("id: probe")[1].split("- name:")[0]
chk("while :; do" in probe and "seed_refresh.py --check" in probe and "LOOK_EVERY_MINUTES: 10" in probe
    and "sleep 60" in probe, "the probe step looks again every ten minutes instead of once")
chk("01|02|09|10|11|12" in probe and '[ "$DRY_RUN" = "true" ] || [ -n "$FORCE" ]' in probe,
    "it watches only in season, and a dry run or a forced refresh still gets one look and an answer")
chk("yielding the watch" in probe and 'status == \\"pending\\"' in probe,
    "a run queued behind the watch (a manual dispatch) is let through at once")
hand = wf.split("Hand the watch to the next run")[1].split("- name:")[0]
chk("if: success() && github.event.inputs.dry_run != 'true'" in hand and "gh workflow run refresh-seed.yml --ref main" in hand,
    "a run that ended well dispatches its successor; a failed one does not (no rebuild-and-fail loop)")
chk("it carries the watch on" in hand, "and never a second successor while one is already waiting")
chk("github.event.schedule" not in wf.split("jobs:")[1], "no step is pinned to which cron line fired")
chk("--carried-due" in probe and '--carried ${DONE#,}' in wf
    and "steps.probe.outputs.mm == 'true'" in wf and "steps.probe.outputs.tv == 'true'" in wf,
    "the trade-values and market-model refits are asked of the state file, and recorded there")
for _nm in ("Refresh market model (weekly)", "Refresh trade values (daily)"):
    _st = wf.split("- name: " + _nm)[1].split("- name:")[0]
    chk("set -o pipefail" in _st and "continue-on-error: true" in _st,
        f"{_nm}: a crash shows as a failed step (no `| tail` hiding it) and does not stop the refresh")
chk('steps.tv_run.outcome }}" = "success"' in wf and "--carried-failed" in wf and "refit is stale" in wf,
    "only a refit that succeeded is recorded; a failed one is stamped, warned about and reaches the issue")

print("=== the carried refits are due on elapsed time ===")
_now = 2_000_000_000
chk(SR.carried_due({}, _now) == ["trade_values", "market_model"], "never recorded: both are due")
_st = {"carried": {"trade_values": {"last": _now - 3 * 3600}, "market_model": {"last": _now - 2 * SR.DAY}}}
chk(SR.carried_due(_st, _now) == [], "trade values 3h ago, market model 2d ago: neither")
_st["carried"]["trade_values"]["last"] = _now - 21 * 3600
chk(SR.carried_due(_st, _now) == ["trade_values"], "trade values 21h ago: due, whichever run comes next")
_st["carried"]["market_model"]["last"] = _now - 7 * SR.DAY
chk(SR.carried_due(_st, _now) == ["trade_values", "market_model"], "market model a week ago: due on any day, not only a Monday slot")
chk(SR.carried_due({"carried": {"trade_values": {"last": _now}, "market_model": {"last": _now}}}, _now, {"market_model"}) == ["market_model"],
    "a forced one is due regardless")

_st = {"carried": {"trade_values": {"last": _now - 3 * SR.DAY, "attempt": _now - 3600}, "market_model": {"last": _now}}}
chk(SR.carried_due(_st, _now) == [], "a refit that failed an hour ago is not tried again on the next look")
_st["carried"]["trade_values"]["attempt"] = _now - 7 * 3600
chk(SR.carried_due(_st, _now) == ["trade_values"], "seven hours on, it is")

print("=== a rejected sidecar is not rebuilt on every look ===")
# Its stamps stay unconsumed so it is retried — which, with a look every ten minutes and a
# run always watching, would be a rebuild every quarter of an hour.
import io, contextlib


def _check(state):
    was = (SR.load_state, SR.nflverse_stale, SR.pulse_lines, SR._SEED_STATE, sys.argv)
    SR.load_state = lambda: state
    SR.nflverse_stale = lambda st, tags=None, bucket="nflverse": (bucket == "upstream_inseason", {"pbp": "new"}, [])
    SR.pulse_lines = lambda *a, **k: []
    SR._SEED_STATE = {"season": 2026, "season_type": "regular", "week": 14}
    sys.argv = ["seed_refresh.py", "--check"]
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            SR.main()
    finally:
        SR.load_state, SR.nflverse_stale, SR.pulse_lines, SR._SEED_STATE, sys.argv = was
    return buf.getvalue()


_t = time.time()
_fresh = {n: {"last": _t} for n in SR.SOURCES}
out = _check({"sources": dict(_fresh)})
chk("[REFRESH] inseason" in out and "upstream release changed" in out, "upstream moved: the sidecar is rebuilt")
out = _check({"sources": dict(_fresh, inseason={"last": _t, "attempt": _t - 10 * 60})})
chk("[  skip ] inseason" in out and "rejected 10m ago" in out and "Nothing is stale" in out,
    "rejected ten minutes ago: this look leaves it alone")
out = _check({"sources": dict(_fresh, inseason={"last": _t, "attempt": _t - 45 * 60})})
chk("[REFRESH] inseason" in out, "rejected 45 minutes ago: it is tried again")

print(f"\nRESULT: {'PASS' if FAILED == 0 else 'MISS'} ({PASS}/{PASS + FAILED} checks)")
sys.exit(0 if FAILED == 0 else 1)
