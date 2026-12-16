#!/usr/bin/env python3
"""
def_unit.py — college defense context for defensive prospects
─────────────────────────────────────────────────────────────
The mirror of ol_unit.py. College play-by-play (cfbfastR) names the ball carrier and the
target, never the tackler, the rusher or the man in coverage, so no defender can be graded
from public data. What it can say is how his UNIT played, per team-season, from every
non-garbage-time snap the defense was on the field for:

    epa      EPA allowed per play
    succ     % of plays the offense "won" (success rate allowed)
    ly       line yards allowed per carry (the front's share of each run)
    stuff    % of carries stopped at or behind the line
    sack     % of dropbacks that ended in a sack
    pass_epa EPA allowed per dropback
    comp     completion % allowed
    expl     % of dropbacks that gained 20+ yards

Each is also a percentile among that season's units in the same division (FBS or FCS),
higher = better for the defense in every case. This is CONTEXT, not a grade: it describes
the defense he played on, and the card labels it as the unit's.
"""
try:
    import pandas as pd
except Exception:
    pd = None

from src.cfb import cfbfastr, ol_unit

SCHEMA = "cfb_def_unit_v1"
MIN_PLAYS = 350
# (metric, higher is better for the defense)
METRICS = (("epa", False), ("succ", False), ("ly", False), ("stuff", True), ("sack", True),
           ("pass_epa", False), ("comp", False), ("expl", False))
# ESPN's draft-board codes for defenders.
DEF_POSITIONS = ("EDGE", "DE", "DT", "NT", "DL", "LB", "OLB", "ILB", "CB", "S", "FS", "SS", "DB")

_UNITS = {}


def _num(s):
    return pd.to_numeric(s, errors="coerce")


def unit_table(df):
    """{team: {plays, <metric>…, opp_elo, conf, pool, pct:{metric: 0-100}}} per defense."""
    d = df[~df["garbage"]] if "garbage" in df.columns else df
    is_rush = (_num(d["rush"]).fillna(0) == 1) & (_num(d["sack"]).fillna(0) != 1)
    is_db = (_num(d["pass"]).fillna(0) == 1) | (_num(d["sack"]).fillna(0) == 1)
    d = d[is_rush | is_db].copy()
    d["is_rush"] = is_rush[d.index]
    d["is_db"] = is_db[d.index]
    yg = _num(d["yards_gained"]).fillna(0)
    d["epa"] = _num(d["EPA"])
    d["succ"] = _num(d["success"])
    d["ly"] = yg.clip(upper=0) * 1.2 + yg.clip(lower=0, upper=4) + (yg.clip(lower=4, upper=10) - 4) * 0.5
    d["stuff"] = (yg <= 0).astype(int)
    d["sackn"] = _num(d["sack"]).fillna(0)
    d["compn"] = _num(d["completion"]).fillna(0)
    d["attn"] = _num(d["pass_attempt"]).fillna(0)
    d["expl"] = (yg >= cfbfastr.EXPLOSIVE_PASS_YDS).astype(int)
    # the offense's own Elo is the schedule a DEFENSE faced
    d["off_elo"] = d["home_team_pregame_elo"].where(d["pos_team"] == d["home_team"], d["away_team_pregame_elo"])
    g = d.groupby("def_pos_team")
    r, p = d[d["is_rush"]].groupby("def_pos_team"), d[d["is_db"]].groupby("def_pos_team")
    t = pd.DataFrame({"plays": g.size(), "epa": g["epa"].mean(), "succ": g["succ"].mean() * 100,
                      "opp_elo": g["off_elo"].mean()})
    t["rushes"] = r.size()
    t["ly"] = r["ly"].mean()
    t["stuff"] = r["stuff"].mean() * 100
    t["dropbacks"] = p.size()
    t["sack"] = p["sackn"].mean() * 100
    t["pass_epa"] = p["epa"].mean()
    t["comp"] = p["compn"].sum() / p["attn"].sum().where(p["attn"].sum() > 0) * 100
    t["expl"] = p["expl"].mean() * 100
    # a defense's conference is the one its own offense plays in
    conf = df.groupby("pos_team")["conference"].agg(
        lambda s: s.dropna().mode().iloc[0] if len(s.dropna().mode()) else None)
    t["conf"] = conf.reindex(t.index)
    t = t[t["plays"] >= MIN_PLAYS]
    out = {}
    if not len(t):
        return out
    t["pool"] = t["conf"].map(ol_unit._pool)
    pcts = {m: t.groupby("pool")[m].rank(ascending=hi, pct=True) * 100 for m, hi in METRICS}
    nd = {"epa": 3, "pass_epa": 3, "ly": 2}
    for team, row in t.iterrows():
        out[str(team)] = {
            "plays": int(row["plays"]),
            **{m: (round(float(row[m]), nd.get(m, 1)) if pd.notna(row[m]) else None) for m, _ in METRICS},
            "opp_elo": int(round(float(row["opp_elo"]))) if pd.notna(row["opp_elo"]) else None,
            "conf": str(row["conf"]) if pd.notna(row["conf"]) else None,
            "pool": str(row["pool"]),
            "pct": {m: (int(round(float(pcts[m][team]))) if pd.notna(pcts[m][team]) else None) for m, _ in METRICS},
        }
    return out


def team_units(season):
    if season not in _UNITS:
        _UNITS[season] = unit_table(cfbfastr.load_pbp(season))
    return _UNITS[season]
