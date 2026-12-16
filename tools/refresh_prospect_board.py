"""
refresh_prospect_board.py — the next draft class's production board, as its own small seed.

WHY THIS EXISTS
    The Draft Order page lists who picks where; this is who there is to pick, at the positions
    college play-by-play can rank (QB / RB / WR / TE). It reads nothing from the rest of the
    build except the college profiles the seed already ships (the comparison pool), so it runs
    alone, weekly, and a failure costs nothing but last week's board.

WHAT IT DOES
    1. Skips, unless --force, when the board on disk is under six days old.
    2. Reads the profiles in seeds/triplecrown_seed.json and turns them into percentile cut
       points (src.cfb.prospects.reference_from_profiles).
    3. Downloads this college season's rosters and play-by-play (cfbfastR, free, on GitHub),
       scores every draft-eligible skill player, keeps the best at each position.
    4. Adds ESPN's ranked board for the same draft when it is published (every position;
       rank, name, school and size only), joined to ours on the athlete id.
    5. Writes seeds/triplecrown_seed.prospects.json (+ .gz).

Usage:
    python tools/refresh_prospect_board.py            # weekly: no-op when fresh
    python tools/refresh_prospect_board.py --force
    python tools/refresh_prospect_board.py --season 2026 --dry-run
"""
import argparse
import datetime
import gzip
import json
import os
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, REPO)
os.chdir(REPO)

OUT = os.path.join(REPO, "seeds", "triplecrown_seed.prospects.json")
FRESH_DAYS = 6
# Stats worth shipping per position: what the page shows, not the whole block.
SHOW = {
    "QB": ["comp_pct", "pass_yds", "pass_td", "int", "ypa", "epa_play", "succ", "sack_pct", "rush_yds", "rush_td", "dropbacks"],
    "RB": ["rushes", "rush_yds", "rush_td", "ypc", "rec", "rec_yds", "epa_play", "succ", "expl_rate", "dominator", "rush_share", "tgt_share"],
    "WR": ["tgt", "rec", "rec_yds", "rec_td", "ypr", "yptpa", "tgt_share", "dominator", "epa_play", "succ", "expl_rate"],
}
SHOW["TE"] = SHOW["WR"]


def college_season(today=None):
    """The college season whose players are next spring's class: the calendar year from August
    on, the year before until the draft is over (end of April)."""
    d = today or datetime.date.today()
    return d.year if d.month >= 8 else d.year - 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", default=os.path.join(REPO, "seeds", "triplecrown_seed.json"))
    ap.add_argument("--season", type=int, default=None, help="college season (default: the one in progress)")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    season = a.season or college_season()

    if os.path.exists(OUT) and not a.force:
        try:
            with open(OUT) as f:
                prev = json.load(f)
            age = (datetime.date.today() - datetime.date.fromisoformat(prev.get("built"))).days
            if prev.get("season") == season and 0 <= age < FRESH_DAYS:
                print(f"  prospect board is {age}d old (built {prev.get('built')}) — fresh, nothing to do")
                return 0
        except Exception:
            pass

    try:
        from src.cfb import prospects
    except Exception as e:
        print(f"error: needs pandas + pyarrow ({type(e).__name__}: {e})", file=sys.stderr)
        return 2
    with open(a.seed) as f:
        seed = json.load(f)
    profiles = (seed.get("cfb") or {}).get("players") or {}
    if len(profiles) < 300:
        print(f"error: the seed carries only {len(profiles)} college profiles — no comparison pool", file=sys.stderr)
        return 1
    ref = prospects.reference_from_profiles(profiles)
    board = prospects.build(season, ref)
    for p in board["players"]:
        st = p.pop("stats", {})
        p["stats"] = {k: st[k] for k in SHOW[p["pos"]] if st.get(k) is not None}
    prospects.attach_scouting(board, prospects.scouting_board(board["class"]))
    n = len(board["players"])
    by = {}
    for p in board["players"]:
        by[p["pos"]] = by.get(p["pos"], 0) + 1
    print(f"  {n} prospects for the {board['class']} draft (college week {board['through_week']}): {by}")
    # A thin board is a broken download, not a weak class: keep last week's.
    if n < 80 or any(by.get(pos, 0) < 12 for pos in ("QB", "RB", "WR", "TE")):
        print("error: board too thin to publish — keeping the previous one", file=sys.stderr)
        return 1
    for pos in ("QB", "RB", "WR", "TE"):
        top = [p for p in board["players"] if p["pos"] == pos][:5]
        print(f"    {pos}: " + ", ".join(f"{p['name']} ({p['college']}) {p['score']}" for p in top))
    if a.dry_run:
        return 0
    blob = json.dumps(board, separators=(",", ":"), sort_keys=True).encode()
    with open(OUT, "wb") as f:
        f.write(blob)
    with open(OUT + ".gz", "wb") as f:
        f.write(gzip.compress(blob, compresslevel=9, mtime=0))
    print(f"  → {os.path.relpath(OUT, REPO)} ({len(blob) // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
