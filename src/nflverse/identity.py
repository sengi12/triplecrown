#!/usr/bin/env python3
"""
identity.py — what a team IS on each side of the ball, week by week
─────────────────────────────────────────────────────────────────────────────
The Playbook's Identity tab draws a wheel: sixteen traits in four families, each wedge
filled to the team's league percentile, for any stretch of weeks. The idea is the NFL's
Next Gen Stats "team identity" chart; the numbers are not theirs. NGS classifies run
schemes and route breaks from player tracking, which nobody publishes, so every trait here
is one the public data can count honestly, every week:

  play-by-play (nightly)      pass over expected, no-huddle, air yards, the throw's third of
                              the field, the run's gap, who carried it
  FTN charting (~48 h)        motion, play action, screens, under center, out of the
                              pocket, the rushers sent, the box
  snap counts (within a day)  how many receivers, tight ends and backs — and linemen,
                              linebackers and defensive backs — are on the field per snap

Only COUNTS ship: for each team-week a numerator per trait and the denominators they
share. The client sums whatever weeks the reader picked and ranks the 32 teams itself, so
"the last four weeks" and "through week 6" are the same code path as the season.
"""
try:
    import pandas as pd
    HAVE_PANDAS = True
except Exception:  # pragma: no cover
    pd = None
    HAVE_PANDAS = False

SCHEMA = "identity_v1"

# The denominators a side's traits are counted against, in the order they ship.
OFF_DENS = ["snaps", "plays", "xp", "ch", "chdb", "att", "runs"]
DEF_DENS = ["snaps", "boxn", "rushed", "rushed3", "chdb", "att", "runs", "chruns", "xp"]

# (key, family, label, denominator, how the value reads: "pct" a share of the denominator,
#  "avg" a per-snap average, "pp" percentage points over expected)
OFF_TRAITS = [
    ("wr",     "Personnel",      "Receivers on the field", "snaps", "avg"),
    ("te",     "Personnel",      "Tight ends on the field", "snaps", "avg"),
    ("rb",     "Personnel",      "Backs on the field",     "snaps", "avg"),
    ("uc",     "Personnel",      "Under center",           "ch",    "pct"),
    ("proe",   "Play selection", "Pass over expected",     "xp",    "pp"),
    ("pa",     "Play selection", "Play action",            "chdb",  "pct"),
    ("motion", "Play selection", "Motion",                 "ch",    "pct"),
    ("tempo",  "Play selection", "No-huddle",              "plays", "pct"),
    ("screen", "Passing",        "Screens",                "chdb",  "pct"),
    ("mid",    "Passing",        "Over the middle",        "att",   "pct"),
    ("air10",  "Passing",        "10+ air yards",          "att",   "pct"),
    ("oop",    "Passing",        "Out of the pocket",      "chdb",  "pct"),
    ("inside", "Rushing",        "Between the guards",     "runs",  "pct"),
    ("tackle", "Rushing",        "Off tackle",             "runs",  "pct"),
    ("edge",   "Rushing",        "Around the edge",        "runs",  "pct"),
    ("qbrun",  "Rushing",        "Quarterback runs",       "runs",  "pct"),
]
DEF_TRAITS = [
    ("dl",     "Personnel",      "Linemen on the field",     "snaps",  "avg"),
    ("lb",     "Personnel",      "Linebackers on the field", "snaps",  "avg"),
    ("db",     "Personnel",      "Defensive backs on the field", "snaps", "avg"),
    ("box",    "Personnel",      "Men in the box",           "boxn",   "avg"),
    ("blitz",  "Pass rush",      "Blitz (5+ rushers)",       "rushed",   "pct"),
    ("heavy",  "Pass rush",      "Six or more rushers",      "rushed",   "pct"),
    ("blitz3", "Pass rush",      "Blitz on third down",      "rushed3", "pct"),
    ("drop8",  "Pass rush",      "Three-man rush",           "rushed",   "pct"),
    ("proe",   "Passes faced",   "Pass over expected",       "xp",     "pp"),
    ("mid",    "Passes faced",   "Over the middle",          "att",    "pct"),
    ("air10",  "Passes faced",   "10+ air yards",            "att",    "pct"),
    ("pa",     "Passes faced",   "Play action",              "chdb",   "pct"),
    ("stack",  "Run defense",    "Stacked box (8+)",         "chruns", "pct"),
    ("light",  "Run defense",    "Light box (6 or fewer)",   "chruns", "pct"),
    ("inside", "Run defense",    "Runs between the guards",  "runs",   "pct"),
    ("edge",   "Run defense",    "Runs around the edge",     "runs",   "pct"),
]

PBP_COLS = [
    "game_id", "play_id", "posteam", "defteam", "week", "season_type", "play_type", "pass", "rush",
    "down", "qb_dropback", "qb_scramble", "qb_kneel", "qb_spike", "no_huddle", "air_yards", "pass_location",
    "run_location", "run_gap", "xpass", "rusher_player_id", "passer_player_id", "sack",
]
FTN_COLS = ["nflverse_game_id", "nflverse_play_id", "qb_location", "is_motion", "is_play_action",
            "is_screen_pass", "is_qb_out_of_pocket", "n_pass_rushers", "n_defense_box"]

OFF_POS = {"wr": {"WR"}, "te": {"TE"}, "rb": {"RB", "FB", "HB"}}
DEF_POS = {"dl": {"DL", "DT", "DE", "NT"}, "lb": {"LB", "OLB", "ILB", "MLB"},
           "db": {"CB", "S", "DB", "FS", "SS"}}


def _num(s):
    return pd.to_numeric(s, errors="coerce")


def _flag(s):
    """FTN booleans arrive as True/False, 'TRUE'/'FALSE', 1/0 or NaN → 1.0 / 0.0 / NaN."""
    if s.dtype == bool:
        return s.astype(float)
    t = s.astype(str).str.strip().str.lower()
    out = pd.Series(float("nan"), index=s.index)
    out[t.isin(["true", "1", "1.0"])] = 1.0
    out[t.isin(["false", "0", "0.0"])] = 0.0
    return out


def _r(v):
    """Counts ship as ints; the one fractional numerator (pass over expected) to 2 dp."""
    v = float(v)
    return int(v) if v == int(v) else round(v, 2)


def _play_counts(d):
    """One frame of scrimmage plays → per (team, week) counts, both sides.
    Returns ({(team, wk): {name: n}}, same for the defence)."""
    d = d.copy()
    for c in PBP_COLS + FTN_COLS:
        if c not in d.columns:
            d[c] = float("nan")
    d = d[d["play_type"].isin(["pass", "run"]) & d["posteam"].notna()
          & (_num(d["qb_kneel"]).fillna(0) == 0) & (_num(d["qb_spike"]).fillna(0) == 0)].copy()
    if "season_type" in d.columns and d["season_type"].notna().any():
        d = d[d["season_type"] == "REG"]
    if d.empty:
        return {}, {}
    one = pd.Series(1.0, index=d.index)
    db = (_num(d["qb_dropback"]).fillna(0) == 1)
    scr = (_num(d["qb_scramble"]).fillna(0) == 1)
    run = (_num(d["rush"]).fillna(0) == 1) & ~scr & ~db
    air = _num(d["air_yards"])
    att = air.notna() & (_num(d["sack"]).fillna(0) == 0)
    xp = _num(d["xpass"])
    hasxp = xp.notna()
    loc = d["qb_location"].astype(str).str.strip().str.upper().str[:1]
    charted = loc.isin(["U", "S", "P"])
    gap = d["run_gap"].astype(str).str.lower()
    rloc = d["run_location"].astype(str).str.lower()
    # a quarterback, for "quarterback runs", is anyone who has thrown 15 passes this season
    passers = d.loc[att, "passer_player_id"].value_counts()
    qbs = set(passers[passers >= 15].index)
    qbrun = run & d["rusher_player_id"].isin(qbs)
    rushers = _num(d["n_pass_rushers"])
    rushers = rushers.where((rushers >= 1) & (rushers <= 9))       # 0 = not a pass rush; 60 = a typo
    third = (_num(d["down"]) == 3)
    box = _num(d["n_defense_box"]).where(lambda s: (s >= 3) & (s <= 11))
    chdb = charted & db
    rushed = chdb & rushers.notna()
    chrun = charted & run & box.notna()
    f = pd.DataFrame({
        "plays": one, "xp": hasxp.astype(float), "ch": charted.astype(float),
        "chdb": chdb.astype(float), "att": att.astype(float), "runs": run.astype(float),
        "uc": (charted & (loc == "U")).astype(float),
        "proe": (_num(d["pass"]).fillna(0) - xp).where(hasxp, 0.0),
        "pa": (chdb & (_flag(d["is_play_action"]) == 1)).astype(float),
        "motion": (charted & (_flag(d["is_motion"]) == 1)).astype(float),
        "tempo": (_num(d["no_huddle"]).fillna(0) == 1).astype(float),
        "screen": (chdb & (_flag(d["is_screen_pass"]) == 1)).astype(float),
        "mid": (att & (d["pass_location"].astype(str).str.lower() == "middle")).astype(float),
        "air10": (att & (air >= 10)).astype(float),
        "oop": (chdb & (_flag(d["is_qb_out_of_pocket"]) == 1)).astype(float),
        "inside": (run & ((rloc == "middle") | (gap == "guard"))).astype(float),
        "tackle": (run & (gap == "tackle")).astype(float),
        "edge": (run & (gap == "end")).astype(float),
        "qbrun": qbrun.astype(float),
        # the defence's own
        "rushed": rushed.astype(float),
        "blitz": (rushed & (rushers >= 5)).astype(float),
        "heavy": (rushed & (rushers >= 6)).astype(float),
        "rushed3": (rushed & third).astype(float),
        "blitz3": (rushed & third & (rushers >= 5)).astype(float),
        "drop8": (rushed & (rushers <= 3)).astype(float),
        "boxn": (charted & box.notna()).astype(float),
        "box": box.where(charted, 0.0).fillna(0.0),
        "chruns": chrun.astype(float),
        "stack": (chrun & (box >= 8)).astype(float),
        "light": (chrun & (box <= 6)).astype(float),
    })
    f["posteam"], f["defteam"], f["week"] = d["posteam"].values, d["defteam"].values, _num(d["week"]).values
    f = f[f["week"].notna()]
    cols = [c for c in f.columns if c not in ("posteam", "defteam", "week")]
    off = {(str(t), int(w)): row for (t, w), row in f.groupby(["posteam", "week"])[cols].sum().iterrows()}
    dfn = {(str(t), int(w)): row for (t, w), row in f.groupby(["defteam", "week"])[cols].sum().iterrows()}
    return off, dfn


def _snap_counts(snaps):
    """nflverse snap counts → {(team, wk): {"osnaps", "wr", "te", "rb", "dsnaps", "dl", "lb", "db"}}.
    A team's snaps in a game are the most any one of its players logged (a lineman, usually)."""
    out = {}
    if snaps is None or snaps.empty:
        return out
    s = snaps.copy()
    if "game_type" in s.columns:
        s = s[s["game_type"] == "REG"]
    s["position"] = s["position"].astype(str).str.upper()
    for (tm, wk), g in s.groupby(["team", "week"]):
        o, dn = _num(g["offense_snaps"]).fillna(0), _num(g["defense_snaps"]).fillna(0)
        row = {"osnaps": float(o.max()), "dsnaps": float(dn.max())}
        for k, pos in OFF_POS.items():
            row[k] = float(o[g["position"].isin(pos)].sum())
        for k, pos in DEF_POS.items():
            row[k] = float(dn[g["position"].isin(pos)].sum())
        out[(str(tm), int(wk))] = row
    return out


def identity_from_frames(plays, snaps=None):
    """The block from a merged pbp+FTN frame and (optionally) the snap-count frame; team
    codes already in the seed's spelling. Pure, so the test can feed it synthetic plays."""
    off, dfn = _play_counts(plays)
    sn = _snap_counts(snaps)
    teams, weeks = {}, set()
    has_ftn = any(r["ch"] > 0 for r in off.values())

    def _row(side, play, snap):
        dens_, traits = (OFF_DENS, OFF_TRAITS) if side == "off" else (DEF_DENS, DEF_TRAITS)
        snap = snap or {}
        dens = [snap.get("osnaps" if side == "off" else "dsnaps", 0) if n == "snaps" else play[n] for n in dens_]
        nums = [snap.get(k, 0) if den == "snaps" else play[k] for k, _, _, den, _ in traits]
        return [_r(x) for x in dens + nums]

    for side, counts in (("off", off), ("def", dfn)):
        for (tm, wk), play in counts.items():
            if play["plays"] < 10:
                continue
            weeks.add(wk)
            teams.setdefault(tm, {"off": {}, "def": {}})[side][str(wk)] = _row(side, play, sn.get((tm, wk)))
    meta = lambda dens, traits: {"dens": dens,
                                 "traits": [[k, fam, lab, dens.index(den), kind] for k, fam, lab, den, kind in traits]}
    return {"schema": SCHEMA, "weeks": sorted(weeks), "off": meta(OFF_DENS, OFF_TRAITS),
            "def": meta(DEF_DENS, DEF_TRAITS), "teams": teams, "n_teams": len(teams),
            "has_ftn": bool(has_ftn), "has_snaps": bool(sn)}


def build_identity(season):
    """The season's identity counts from nflverse pbp + FTN charting + snap counts. FTN and
    the snap counts are each fail-soft: their traits ship as 0-of-0 and the wheel leaves
    those wedges empty rather than drawing a zero."""
    from . import nflverse as _nfl
    pbp = _nfl._load_pbp(season, PBP_COLS)
    pbp = pbp[pbp["play_type"].isin(["pass", "run"]) & pbp["posteam"].notna()].copy()
    if pbp.empty:
        return {}
    try:
        ftn = _nfl._aux_csv(_nfl.FTN_URL.format(season=season), usecols=FTN_COLS)
        d = pbp.merge(ftn, left_on=["game_id", "play_id"],
                      right_on=["nflverse_game_id", "nflverse_play_id"], how="left")
    except Exception as e:
        print(f"  (identity: no FTN charting for {season}: {type(e).__name__})")
        d = pbp
    for c in ("posteam", "defteam"):
        d[c] = d[c].replace(_nfl.NFLVERSE_TO_SEED)
    try:
        snaps = _nfl._aux_parquet(_nfl.SNAP_COUNTS_URL.format(season=season))
        snaps["team"] = snaps["team"].replace(_nfl.NFLVERSE_TO_SEED)
    except Exception as e:
        print(f"  (identity: no snap counts for {season}: {type(e).__name__})")
        snaps = None
    return identity_from_frames(d, snaps)
