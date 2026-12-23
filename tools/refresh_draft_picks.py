"""
refresh_draft_picks.py — the NFL drafts that have actually happened, as their own small seed.

WHY THIS EXISTS
    The Draft Order page projects next spring's first round from today's standings. For a past
    season that projection is a guess about something that is now a fact: the draft was held,
    picks were traded, and every club took a real player. This writes those drafts — every
    round, the club that made the pick, the player — so a past season shows what happened.

WHAT IT DOES
    1. Downloads nflverse's draft_picks.csv (one row a pick, every draft since 1980).
    2. Keeps the drafts the app has a season for (FIRST_DRAFT onward).
    3. Writes seeds/triplecrown_seed.drafts.json (+ .gz), and nothing when the picks on disk
       are already the same — so the daily refresh can run it without churning a commit.

    A draft appears upstream a few days after it is held. Until then the app keeps showing the
    projected order for that draft; nothing here needs to know the calendar.

Usage:
    python tools/refresh_draft_picks.py
    python tools/refresh_draft_picks.py --csv /path/to/draft_picks.csv   # offline / tests
    python tools/refresh_draft_picks.py --dry-run
"""
import argparse
import csv
import datetime
import gzip
import io
import json
import os
import sys
import urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(REPO, "seeds", "triplecrown_seed.drafts.json")
URL = "https://github.com/nflverse/nflverse-data/releases/download/draft_picks/draft_picks.csv"
# The app's earliest season is 2021; its Draft Order page is about the draft that FOLLOWS a
# season, and the one before it is kept so a rookie class can be looked up from its own year.
FIRST_DRAFT = 2021
# draft_picks.csv carries Pro Football Reference's club codes; the app uses nflverse's.
TEAM_FIX = {"GNB": "GB", "KAN": "KC", "LVR": "LV", "NOR": "NO", "NWE": "NE", "SFO": "SF", "TAM": "TB",
            "OAK": "LV", "SDG": "LAC", "STL": "LAR", "LA": "LAR", "RAM": "LAR", "RAI": "LV"}
COLS = ["round", "pick", "team", "name", "pos", "college", "gsis"]
# A complete modern draft is 250-odd picks over seven rounds. Fewer than this is a partial
# upstream file (the draft is being entered) and must not replace a good one.
MIN_PICKS, ROUNDS = 220, 7


def parse(text, first=FIRST_DRAFT):
    """draft_picks.csv → {"<year>": [[round, pick, team, name, pos, college, gsis], …]} in pick order."""
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        try:
            yr, rnd, pick = int(r["season"]), int(r["round"]), int(r["pick"])
        except (KeyError, TypeError, ValueError):
            continue
        if yr < first:
            continue
        team = (r.get("team") or "").strip().upper()
        name = (r.get("pfr_player_name") or "").strip()
        if not team or not name:
            continue
        out.setdefault(str(yr), []).append([
            rnd, pick, TEAM_FIX.get(team, team), name,
            (r.get("position") or "").strip().upper(), (r.get("college") or "").strip(),
            (r.get("gsis_id") or "").strip(),
        ])
    for yr in out:
        out[yr].sort(key=lambda p: p[1])
    return out


def complete(picks):
    """True when a draft looks whole: every round present, picks numbered 1..n without a gap."""
    if len(picks) < MIN_PICKS:
        return False
    if {p[0] for p in picks} != set(range(1, ROUNDS + 1)):
        return False
    return [p[1] for p in picks] == list(range(1, len(picks) + 1))


def build(text, previous=None):
    """The seed block. A draft that arrives incomplete keeps the copy already on disk."""
    prev = (previous or {}).get("drafts") or {}
    drafts, held = {}, []
    for yr, picks in sorted(parse(text).items()):
        if complete(picks):
            drafts[yr] = picks
        elif yr in prev:
            drafts[yr] = prev[yr]
            held.append(yr)
        else:
            held.append(yr)
    for yr, picks in prev.items():          # never drop a draft the app already shows
        drafts.setdefault(yr, picks)
    return {"schema": 1, "source": "nflverse draft_picks", "cols": COLS,
            "drafts": dict(sorted(drafts.items()))}, held


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", default=None, help="read this file instead of downloading")
    ap.add_argument("--out", default=OUT)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    if a.csv:
        with open(a.csv, encoding="utf-8") as f:
            text = f.read()
    else:
        req = urllib.request.Request(URL, headers={"User-Agent": "triplecrown-seed-refresh"})
        with urllib.request.urlopen(req, timeout=60) as r:
            text = r.read().decode("utf-8")
    previous = None
    if os.path.exists(a.out):
        try:
            with open(a.out, encoding="utf-8") as f:
                previous = json.load(f)
        except (OSError, ValueError):
            previous = None
    block, held = build(text, previous)
    if not block["drafts"]:
        sys.exit("ERROR: no complete draft in the download — keeping what is on disk.")
    for yr, picks in block["drafts"].items():
        print(f"  {yr}: {len(picks)} picks, first {picks[0][3]} ({picks[0][2]})")
    for yr in held:
        print(f"  {yr}: incomplete upstream — {'kept the copy on disk' if yr in block['drafts'] else 'not shipped yet'}")
    if previous and previous.get("drafts") == block["drafts"]:
        print("draft picks unchanged — nothing written")
        return
    block["asof"] = datetime.date.today().isoformat()
    if a.dry_run:
        print("dry run — nothing written")
        return
    body = json.dumps(block, separators=(",", ":"), ensure_ascii=False)
    with open(a.out, "w", encoding="utf-8") as f:
        f.write(body)
    with open(a.out + ".gz", "wb") as f:
        with gzip.GzipFile(filename="", mode="wb", fileobj=f, compresslevel=9, mtime=0) as g:
            g.write(body.encode("utf-8"))
    print(f"wrote {os.path.relpath(a.out, REPO)} ({len(body) // 1024} KB)")


if __name__ == "__main__":
    main()
