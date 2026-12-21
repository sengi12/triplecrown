#!/usr/bin/env python3
"""
inseason.py — the small weekly sidecar for the season IN PROGRESS.
─────────────────────────────────────────────────────────────────────────────
Everything else nflverse-shaped in the seed describes completed seasons and is
rebuilt on the offseason cadence. This module builds the one block that must
move during the season — weekly team aggregates, per-player weekly usage, and
defense-vs-position allowances — from the current season's play-by-play, plus
the full-season schedule (future opponents included) for matchup context.

Design constraints:
  * SMALL. The payload ships to phones weekly; raw components only, rounded,
    column-packed. The client computes rates/ranks/fantasy points itself, so
    league scoring is always respected.
  * Fail-soft. Any missing upstream (early September, nflverse lag) returns {}
    and the seed build carries on — same contract as the nflverse/cfb blocks.
  * Players are keyed by GSIS id with a normalized name+pos fallback; the app
    resolves GSIS → Sleeper id through the Sleeper player DB's gsis_id field.

Payload shape (v1):
  { "v": 1, "season": 2026, "weeks": [1..N], "asof": iso-utc,
    "adv_weekly": {"<season>": <adv_weekly_team block>},         # reused verbatim
    "player_weekly": {"cols": [...], "players": {gsis: {"n": name, "p": pos,
        "t": team, "w": {"<week>": [...]}}}},
    "def_vs_pos": {"cols": [...], "teams": {CODE: {"QB"|"RB"|"WR"|"TE":
        {"<week>": [...]}}}},
    "schedule": {CODE: {"<week>": "OPP"}},
    "games": {"<week>": [[AWAY, HOME, "YYYY-MM-DD"], ...]},   # the games the plays actually cover
    "upstream": {"pbp": "<nflverse last_updated>", ...} }     # the release stamps it was built from
"""
import json
import time
import urllib.request

try:
    import pandas as pd
    HAVE_PANDAS = True
except Exception:  # pragma: no cover — builder degrades to an empty block
    HAVE_PANDAS = False

from . import nflverse as _nfl
from . import identity as _identity

NFLDATA_GAMES_URL = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"

# The nflverse releases this sidecar is built from. Each publishes a timestamp.json; the
# stamps are recorded in the payload (`upstream`) so the app and tools/seed_refresh.py can
# say exactly which nflverse build the live tabs reflect — and the refresher can skip a
# rebuild when none of them has moved since the last one. Keep in step with
# seed_refresh.SIDECAR_UPSTREAM (a test pins the two together).
SIDECAR_UPSTREAM = ("pbp", "nextgen_stats", "snap_counts", "pfr_advstats", "ftn_charting")
NFLVERSE_TS_URL = "https://github.com/nflverse/nflverse-data/releases/download/{tag}/timestamp.json"


def upstream_stamps(tags=SIDECAR_UPSTREAM, timeout=15):
    """{tag: "YYYY-MM-DD HH:MM:SS TZ"} for every release that answers. Fail-soft: a release
    we cannot reach is simply absent, never a build failure."""
    out = {}
    for tag in tags:
        try:
            req = urllib.request.Request(NFLVERSE_TS_URL.format(tag=tag),
                                         headers={"User-Agent": "TripleCrown-inseason"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                ts = json.loads(r.read().decode("utf-8", "replace")).get("last_updated")
            if ts:
                out[tag] = str(ts)
        except Exception:
            pass
    return out


def games_covered(pbp):
    """{week: [[AWAY, HOME, "YYYY-MM-DD"], ...]} — the games whose plays are IN the pbp, so
    "data through Thu 9/10 (LAR@SF)" is a fact read off the file, not a guess from the
    calendar. nflverse game ids are SEASON_WK_AWAY_HOME."""
    if pbp is None or pbp.empty or "game_id" not in pbp.columns:
        return {}
    cols = [c for c in ("week", "game_id", "game_date") if c in pbp.columns]
    out = {}
    for _, row in pbp[cols].drop_duplicates("game_id").iterrows():
        parts = str(row["game_id"]).split("_")
        if len(parts) < 4:
            continue
        away = _nfl.NFLVERSE_TO_SEED.get(parts[2], parts[2])
        home = _nfl.NFLVERSE_TO_SEED.get(parts[3], parts[3])
        day = str(row["game_date"])[:10] if "game_date" in cols and str(row["game_date"]) != "nan" else ""
        out.setdefault(str(int(row["week"])), []).append([away, home, day])
    for wk in out:
        out[wk].sort(key=lambda g: (g[2], g[0]))
    return out

# Per-player weekly columns (raw counts; the app derives shares/rates).
PLAYER_WEEK_COLS = ["tgt", "rec", "rec_yd", "rec_td", "air_yd",
                    "carry", "rush_yd", "rush_td",
                    "pass_att", "pass_yd", "pass_td", "pass_int",
                    "epa_touch", "team_tgt",
                    "comp_tgt", "close_tgt", "garbage_tgt", "over_tgt",
                    "comp_carry", "close_carry", "garbage_carry", "over_carry",
                    "team_comp_tgt", "team_garbage_tgt", "team_comp_carry", "team_garbage_carry",
                    # nflverse snap counts (PFR): offensive snaps and the share of the team's,
                    # as an integer percent. The app's snap tracker reads Sleeper's own snap
                    # fields first and falls back to these where Sleeper left a player-week
                    # blank; a player with snaps but no touches gets a row of zeros here.
                    "snaps", "snap_pct",
                    # two-point conversions, split the way Sleeper splits them (the passer,
                    # the rusher, the receiver each get one); scored, never a target/carry
                    "pass_2pt", "rush_2pt", "rec_2pt"]
# Defense-vs-position weekly columns — enough to score fantasy points allowed
# under any league's settings client-side.
DVP_COLS = ["tgt", "rec", "rec_yd", "rec_td",
            "carry", "rush_yd", "rush_td",
            "pass_att", "pass_yd", "pass_td", "pass_int"]

_POS_KEEP = {"QB", "RB", "WR", "TE"}
# Roster position variants folded into the four fantasy buckets.
_POS_FOLD = {"HB": "RB", "FB": "RB"}


def _fold_pos(p):
    p = str(p or "").upper()
    p = _POS_FOLD.get(p, p)
    return p if p in _POS_KEEP else None


def _r1(v):
    """Round to 1dp, dropping float noise; ints stay ints."""
    f = float(v or 0)
    i = int(f)
    return i if abs(f - i) < 1e-9 else round(f, 1)


def build_schedule(season, meta=None):
    """Full-season opponent map (future weeks included): {TEAM: {week: OPP}}.
    With `meta` (a dict), also fills {TEAM: {week: [OPP, home(1/0), weekday, kickoff ET]}}
    so the lineup views can say "Sun 1:00 PM vs TB" the way the Sleeper app does."""
    g = _nfl._aux_csv(NFLDATA_GAMES_URL,
                      usecols=["season", "game_type", "week", "away_team", "home_team",
                               "gameday", "weekday", "gametime"])
    g = g[(g["season"] == int(season)) & (g["game_type"] == "REG")]
    out = {}
    for _, row in g.iterrows():
        wk = int(row["week"])
        home = _nfl.NFLVERSE_TO_SEED.get(row["home_team"], row["home_team"])
        away = _nfl.NFLVERSE_TO_SEED.get(row["away_team"], row["away_team"])
        out.setdefault(home, {})[str(wk)] = away
        out.setdefault(away, {})[str(wk)] = home
        if meta is not None:
            wd = str(row.get("weekday") or "")[:3]
            tm = _kickoff_12h(row.get("gametime"))
            day = str(row.get("gameday") or "")
            meta.setdefault(home, {})[str(wk)] = [away, 1, wd, tm, day]
            meta.setdefault(away, {})[str(wk)] = [home, 0, wd, tm, day]
    return out


def _kickoff_12h(t):
    """'13:00' (ET, as nfldata ships it) → '1:00 PM'; blank when unknown."""
    s = str(t or "").strip()
    if not s or s.lower() == "nan":
        return ""
    try:
        hh, mm = s.split(":")[:2]
        h = int(hh)
        ap = "AM" if h < 12 else "PM"
        h12 = h % 12 or 12
        return f"{h12}:{int(mm):02d} {ap}"
    except Exception:
        return s


def _weekly_frames(season):
    """The pbp slices player_weekly and def_vs_pos are computed from."""
    cols = ["week", "season_type", "posteam", "defteam", "play_type", "game_id", "game_date",
            "pass_attempt", "complete_pass", "sack",
            "passing_yards", "receiving_yards", "rushing_yards", "air_yards",
            "pass_touchdown", "rush_touchdown", "interception", "epa",
            "vegas_wp", "two_point_attempt", "two_point_conv_result",
            "passer_player_id", "receiver_player_id", "rusher_player_id", "td_player_id"]
    pbp = _nfl._load_pbp(season, cols)
    pbp = pbp[(pbp["season_type"] == "REG") & pbp["posteam"].notna()].copy()
    if pbp.empty:
        return None
    for c in ("posteam", "defteam"):
        pbp[c] = pbp[c].replace(_nfl.NFLVERSE_TO_SEED)
    pbp["week"] = pd.to_numeric(pbp["week"], errors="coerce")
    pbp = pbp[pbp["week"].notna()].copy()
    pbp["week"] = pbp["week"].astype(int)
    for c in ("passing_yards", "receiving_yards", "rushing_yards", "air_yards", "epa"):
        pbp[c] = pd.to_numeric(pbp[c], errors="coerce").fillna(0)
    for c in ("pass_attempt", "complete_pass", "sack", "pass_touchdown",
              "rush_touchdown", "interception", "two_point_attempt"):
        pbp[c] = pd.to_numeric(pbp[c], errors="coerce").fillna(0).astype(int)
    pbp["vegas_wp"] = pd.to_numeric(pbp["vegas_wp"], errors="coerce")
    pbp["_comp"] = pbp["vegas_wp"].between(0.05, 0.95, inclusive="both")
    pbp["_close"] = pbp["vegas_wp"].between(0.20, 0.80, inclusive="both")
    pbp["_garbage"] = pbp["vegas_wp"].notna() & ~pbp["_comp"]
    pbp["_over"] = pbp["vegas_wp"].notna() & ((pbp["vegas_wp"] <= 0.02) | (pbp["vegas_wp"] >= 0.98))
    return pbp


def _scoring_frame(pbp):
    """The box-score columns the weekly builders score from, filled in where a frame (an
    older cache, a test fixture) lacks them: `two_point_attempt` / `two_point_conv_result`
    and `rec_td`, the receiving TD credited to the man who actually scored (see
    nflverse._receiver_td — a lateral TD is not the targeted receiver's)."""
    pbp = pbp.copy()
    if "two_point_attempt" not in pbp.columns:
        pbp["two_point_attempt"] = 0
    pbp["two_point_attempt"] = pd.to_numeric(pbp["two_point_attempt"], errors="coerce").fillna(0).astype(int)
    if "two_point_conv_result" not in pbp.columns:
        pbp["two_point_conv_result"] = None
    pbp["rec_td"] = _nfl._receiver_td(pbp)
    return pbp


def build_player_weekly(season, pbp):
    """Per-player weekly usage lines from pbp (receiving / rushing / passing)."""
    pos_map = _nfl._pos_map(season)
    name_map = _nfl._name_map(season)
    players = {}

    def node(gid, team):
        p = players.get(gid)
        if p is None:
            p = players[gid] = {"n": name_map.get(gid, ""), "p": _fold_pos(pos_map.get(gid)),
                                "t": team, "w": {}}
        p["t"] = team  # last team seen that season wins (matches trade reality)
        return p

    def line(p, wk):
        return p["w"].setdefault(str(int(wk)), [0] * len(PLAYER_WEEK_COLS))

    ci = {c: i for i, c in enumerate(PLAYER_WEEK_COLS)}
    pbp = _scoring_frame(pbp)

    # A target = a pass attempt (sacks excluded) with a charted receiver. A two-point try is
    # neither a target nor a carry in anyone's box score; it is counted below on its own.
    tgt = pbp[(pbp["pass_attempt"] == 1) & (pbp["sack"] == 0) & pbp["receiver_player_id"].notna()
              & (pbp["two_point_attempt"] == 0)]
    team_tgts = tgt.groupby(["posteam", "week"]).size()
    team_state_tgts = tgt.groupby(["posteam", "week"])[["_comp", "_garbage"]].sum()
    for (gid, team, wk), grp in tgt.groupby(["receiver_player_id", "posteam", "week"]):
        row = line(node(gid, team), wk)
        row[ci["tgt"]] += len(grp)
        row[ci["rec"]] += int(grp["complete_pass"].sum())
        row[ci["rec_yd"]] = _r1(row[ci["rec_yd"]] + grp["receiving_yards"].sum())
        row[ci["rec_td"]] += int(grp["rec_td"].sum())
        row[ci["air_yd"]] = _r1(row[ci["air_yd"]] + grp["air_yards"].sum())
        row[ci["epa_touch"]] = _r1(row[ci["epa_touch"]] + grp["epa"].sum())
        row[ci["team_tgt"]] = int(team_tgts.get((team, wk), 0))
        row[ci["comp_tgt"]] += int(grp["_comp"].sum())
        row[ci["close_tgt"]] += int((grp["_close"] & grp["vegas_wp"].notna()).sum())
        row[ci["garbage_tgt"]] += int(grp["_garbage"].sum())
        row[ci["over_tgt"]] += int(grp["_over"].sum())
        if (team, wk) in team_state_tgts.index:
            row[ci["team_comp_tgt"]] = int(team_state_tgts.loc[(team, wk), "_comp"])
            row[ci["team_garbage_tgt"]] = int(team_state_tgts.loc[(team, wk), "_garbage"])

    rush = pbp[(pbp["play_type"] == "run") & pbp["rusher_player_id"].notna() & (pbp["two_point_attempt"] == 0)]
    team_state_carries = rush.groupby(["posteam", "week"])[["_comp", "_garbage"]].sum()
    for (gid, team, wk), grp in rush.groupby(["rusher_player_id", "posteam", "week"]):
        row = line(node(gid, team), wk)
        row[ci["carry"]] += len(grp)
        row[ci["rush_yd"]] = _r1(row[ci["rush_yd"]] + grp["rushing_yards"].sum())
        row[ci["rush_td"]] += int(grp["rush_touchdown"].sum())
        row[ci["epa_touch"]] = _r1(row[ci["epa_touch"]] + grp["epa"].sum())
        row[ci["comp_carry"]] += int(grp["_comp"].sum())
        row[ci["close_carry"]] += int((grp["_close"] & grp["vegas_wp"].notna()).sum())
        row[ci["garbage_carry"]] += int(grp["_garbage"].sum())
        row[ci["over_carry"]] += int(grp["_over"].sum())
        if (team, wk) in team_state_carries.index:
            row[ci["team_comp_carry"]] = int(team_state_carries.loc[(team, wk), "_comp"])
            row[ci["team_garbage_carry"]] = int(team_state_carries.loc[(team, wk), "_garbage"])

    qb = pbp[(pbp["pass_attempt"] == 1) & pbp["passer_player_id"].notna() & (pbp["two_point_attempt"] == 0)]
    for (gid, team, wk), grp in qb.groupby(["passer_player_id", "posteam", "week"]):
        row = line(node(gid, team), wk)
        row[ci["pass_att"]] += int((grp["sack"] == 0).sum())
        row[ci["pass_yd"]] = _r1(row[ci["pass_yd"]] + grp["passing_yards"].sum())
        row[ci["pass_td"]] += int(grp["pass_touchdown"].sum())
        row[ci["pass_int"]] += int(grp["interception"].sum())

    # Two-point conversions that worked: the passer, the receiver and the rusher each get
    # one, the way Sleeper (and every league's scoring) credits them.
    conv = pbp[(pbp["two_point_attempt"] == 1) & (pbp["two_point_conv_result"] == "success")]
    for col, idc in (("passer_player_id", "pass_2pt"), ("receiver_player_id", "rec_2pt"),
                     ("rusher_player_id", "rush_2pt")):
        for (gid, team, wk), grp in conv[conv[col].notna()].groupby([col, "posteam", "week"]):
            line(node(gid, team), wk)[ci[idc]] += len(grp)

    try:
        merge_snaps(players, snap_counts_by_gsis(season), pos_map, name_map)
    except Exception as e:  # snap counts lag pbp by a day or two; never sink the block
        print(f"  [inseason] snap counts skipped ({e})")

    # Keep only fantasy positions with something to say.
    players = {g: p for g, p in players.items() if p["p"] and p["w"]}
    return {"cols": PLAYER_WEEK_COLS, "players": players}


def snap_counts_by_gsis(season):
    """{gsis: {week: (offense_snaps, offense_pct 0-100, team)}} from nflverse's weekly snap
    counts (PFR's, keyed by PFR id and joined through the players parquet). Regular season
    only. Missing upstream → {} — the rows simply carry no snap columns yet."""
    try:
        snaps = _nfl._aux_parquet(_nfl.SNAP_COUNTS_URL.format(season=season),
                                  columns=["game_type", "week", "team", "pfr_player_id",
                                           "offense_snaps", "offense_pct"])
    except Exception:
        return {}
    snaps = snaps[snaps["game_type"] == "REG"]
    if snaps.empty:
        return {}
    p2g = _nfl._pfr_to_gsis_map()
    return _snaps_frame_to_map(snaps, p2g)


def _snaps_frame_to_map(snaps, p2g):
    out = {}
    for _, r in snaps.iterrows():
        gid = p2g.get(str(r["pfr_player_id"]))
        if not gid:
            continue
        n = pd.to_numeric(r["offense_snaps"], errors="coerce")
        pct = pd.to_numeric(r["offense_pct"], errors="coerce")
        if n != n:  # NaN
            continue
        if pct == pct:
            pct = float(pct) * 100.0 if float(pct) <= 1.0 else float(pct)   # fraction or percent upstream
        else:
            pct = None
        out.setdefault(gid, {})[int(r["week"])] = (int(n), pct, str(r["team"]).upper())
    return out


def merge_snaps(players, snaps, pos_map, name_map):
    """Write snaps/snap_pct into each player-week row; add rows of zeros for player-weeks
    the pbp never saw (dressed, played, no touch). A week with no snap entry keeps the
    column at 0 with snap_pct None, which the app reads as unknown, not zero."""
    if not snaps:
        return players
    ci = {c: i for i, c in enumerate(PLAYER_WEEK_COLS)}
    for gid, weeks in snaps.items():
        pos = _fold_pos(pos_map.get(gid)) if pos_map else None
        p = players.get(gid)
        if p is None:
            if not pos:
                continue
            p = players[gid] = {"n": (name_map or {}).get(gid, ""), "p": pos, "t": "", "w": {}}
        for wk, (n, pct, team) in weeks.items():
            row = p["w"].get(str(wk))
            if row is None:
                if n <= 0:
                    continue
                row = p["w"][str(wk)] = [0] * len(PLAYER_WEEK_COLS)
                if not p.get("t"):
                    p["t"] = team
            while len(row) < len(PLAYER_WEEK_COLS):
                row.append(0)
            row[ci["snaps"]] = int(n)
            row[ci["snap_pct"]] = (int(round(pct)) if pct is not None else None)
    return players


def build_def_vs_pos(season, pbp):
    """Weekly production ALLOWED by each defense, split by the producer's position."""
    pos_map = _nfl._pos_map(season)
    ci = {c: i for i, c in enumerate(DVP_COLS)}
    teams = {}

    def line(dteam, pos, wk):
        return (teams.setdefault(dteam, {}).setdefault(pos, {})
                .setdefault(str(int(wk)), [0] * len(DVP_COLS)))

    pbp = _scoring_frame(pbp)
    tgt = pbp[(pbp["pass_attempt"] == 1) & (pbp["sack"] == 0) & pbp["receiver_player_id"].notna()
              & (pbp["two_point_attempt"] == 0)]
    for (dteam, wk, gid), grp in tgt.groupby(["defteam", "week", "receiver_player_id"]):
        pos = _fold_pos(pos_map.get(gid))
        if not pos:
            continue
        row = line(dteam, pos, wk)
        row[ci["tgt"]] += len(grp)
        row[ci["rec"]] += int(grp["complete_pass"].sum())
        row[ci["rec_yd"]] = _r1(row[ci["rec_yd"]] + grp["receiving_yards"].sum())
        row[ci["rec_td"]] += int(grp["rec_td"].sum())

    rush = pbp[(pbp["play_type"] == "run") & pbp["rusher_player_id"].notna() & (pbp["two_point_attempt"] == 0)]
    for (dteam, wk, gid), grp in rush.groupby(["defteam", "week", "rusher_player_id"]):
        pos = _fold_pos(pos_map.get(gid))
        if not pos:
            continue
        row = line(dteam, pos, wk)
        row[ci["carry"]] += len(grp)
        row[ci["rush_yd"]] = _r1(row[ci["rush_yd"]] + grp["rushing_yards"].sum())
        row[ci["rush_td"]] += int(grp["rush_touchdown"].sum())

    qb = pbp[(pbp["pass_attempt"] == 1) & pbp["passer_player_id"].notna() & (pbp["two_point_attempt"] == 0)]
    for (dteam, wk, gid), grp in qb.groupby(["defteam", "week", "passer_player_id"]):
        if _fold_pos(pos_map.get(gid)) != "QB":
            continue
        row = line(dteam, "QB", wk)
        row[ci["pass_att"]] += int((grp["sack"] == 0).sum())
        row[ci["pass_yd"]] = _r1(row[ci["pass_yd"]] + grp["passing_yards"].sum())
        row[ci["pass_td"]] += int(grp["pass_touchdown"].sum())
        row[ci["pass_int"]] += int(grp["interception"].sum())

    return {"cols": DVP_COLS, "teams": teams}


def truncate_inseason(blk, max_week):
    """Time machine: drop every week after max_week from a built sidecar (schedule stays
    whole — future opponents are the point of it). Mutates and returns blk."""
    if not blk or max_week is None:
        return blk
    mw = int(max_week)
    blk["weeks"] = [w for w in (blk.get("weeks") or []) if int(w) <= mw]
    if blk.get("games"):
        blk["games"] = {wk: g for wk, g in blk["games"].items() if int(wk) <= mw}
    adv = blk.get("adv_weekly") or {}
    for _season, packed in list(adv.items()):
        wks = packed.get("weeks") or []
        keep = [i for i, w in enumerate(wks) if int(w) <= mw]
        packed["weeks"] = [wks[i] for i in keep]
        packed["teams"] = {tm: [rows[i] for i in keep if i < len(rows)]
                           for tm, rows in (packed.get("teams") or {}).items()}
        if packed.get("qb_games"):
            packed["qb_games"] = [r for r in packed["qb_games"] if int(r[0]) <= mw]
    pw = (blk.get("player_weekly") or {}).get("players") or {}
    for gid in list(pw):
        pw[gid]["w"] = {wk: v for wk, v in pw[gid]["w"].items() if int(wk) <= mw}
        if not pw[gid]["w"]:
            del pw[gid]
    dv = (blk.get("def_vs_pos") or {}).get("teams") or {}
    for tm in dv:
        for pos in dv[tm]:
            dv[tm][pos] = {wk: v for wk, v in dv[tm][pos].items() if int(wk) <= mw}
    return blk


# The per-season nflverse blocks the app's player cards / Advanced tab read, rebuilt weekly
# for the season in progress so the route tree, pass chart, rushing fan, advanced player
# tables and team tables show THIS season to date instead of stopping at last year.
LIVE_NFLVERSE_PARTS = ("team", "players", "routes", "qb_passing", "rb_fan", "rosters", "ol_weekly",
                       # per-game companions (current season only): they ride the sidecar, never the seed
                       "qb_passing_weekly", "rb_fan_weekly", "scheme_weekly", "target_trees", "routes_weekly",
                       # Next Gen Stats per game (tracking data — updates the morning after)
                       "ngs_weekly",
                       # individual defenders' weekly logs (PFR's weekly defense file, within a day)
                       "def_weekly",
                       # play-calling tendencies to date (pbp + FTN): the Playbook's Tendencies tab
                       "tendencies",
                       # per-week identity counts (pbp + FTN + snap counts): the Playbook's Identity wheel
                       "identity",
                       # the QB card's accuracy & decisions band (PFR's weekly passing file + FTN)
                       "qb_charting",
                       # the sidebar's head coach line (pbp), so a mid-season change shows up
                       "head_coaches")


def build_live_nflverse(season, parts=LIVE_NFLVERSE_PARTS):
    """Current-season nflverse blocks. Each part is independent and fail-soft (early September,
    a lagging upstream, a missing charting file) — whatever builds, ships."""
    out = {}
    builders = {
        "team": lambda: _nfl.build_team_block(season)[0],
        # Per-GAME chart splits: the season charts' in-season companions. The
        # route one waits on nflverse publishing the season's participation
        # file and simply omits itself until then.
        "qb_passing_weekly": lambda: _nfl.qb_passing_weekly(season, min_attempts_game=1),
        "rb_fan_weekly": lambda: _nfl.rb_fan_weekly(season, min_attempts_game=1),
        "scheme_weekly": lambda: _nfl.scheme_weekly(season),
        "target_trees": lambda: _nfl.target_trees_weekly(season, min_targets_game=1, min_targets_season=1),
        "ngs_weekly": lambda: _nfl.ngs_weekly(season),
        "def_weekly": lambda: _nfl.defensive_weekly_players(season),
        "routes_weekly": lambda: _nfl.routes_weekly(season),
        "players": lambda: _nfl.build_player_tables(season),
        "routes": lambda: _nfl.route_trees(season),
        # The season in progress keeps EVERY player who touched the ball (one attempt,
        # one carry, one target): the point of the live charts is per-game filtering,
        # and a two-pass relief appearance is still a game that happened. The seed's
        # frozen seasons keep their full-season thresholds.
        "qb_passing": lambda: _nfl.qb_passing_zones(season, min_attempts=1),
        "rb_fan": lambda: _nfl.rb_rushing_fans(season, min_attempts=1, min_lane_attempts=1),
        "rosters": lambda: _nfl.team_rosters(season),
        "ol_weekly": lambda: _nfl.ol_weekly_team(season),
        "tendencies": lambda: _nfl._tendencies_block(season),
        "identity": lambda: _identity.build_identity(season),
        "qb_charting": lambda: _nfl.qb_charting(season, min_attempts=1),
        "head_coaches": lambda: _nfl.season_head_coaches(season),
    }
    for part in parts:
        fn = builders.get(part)
        if not fn:
            continue
        try:
            blk = fn()
            if blk:
                out[part] = blk
                n = len(blk.get("players", blk)) if isinstance(blk, dict) else 0
                print(f"  [inseason] live {part}: ok ({n} entries)")
            else:
                print(f"  [inseason] live {part}: empty")
        except Exception as e:
            print(f"  [inseason] live {part} failed ({type(e).__name__}: {str(e)[:120]}) — omitting")
    return out


def build_inseason(season, max_week=None):
    """The whole sidecar block for one season. {} whenever the data isn't there yet.
    max_week (time machine): keep only weeks <= max_week; None = everything available."""
    if not HAVE_PANDAS:
        print("  [inseason] pandas not available — skipping")
        return {}
    season = int(season)
    # Cap every pbp-derived builder at the completed weeks (time machine). Restored after.
    _prev_cap = _nfl.MAX_WEEK
    _nfl.MAX_WEEK = int(max_week) if max_week is not None else None
    try:
        return _build_inseason(season, max_week)
    finally:
        _nfl.MAX_WEEK = _prev_cap


def _schedule_only(season):
    """Week zero: no plays exist yet, but the season's full schedule does — and
    opening week is exactly when the app's game lines, player-card schedule
    strips and bye handling are first needed. Ship a sidecar with the schedule
    and an empty weeks list; every stats consumer (DvP, weekly form, advanced
    blocks) already degrades cleanly when its block is absent, and the next
    weekly refresh replaces this with the real thing."""
    out = {"v": 1, "season": season, "weeks": [],
           "asof": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    try:
        meta = {}
        out["schedule"] = build_schedule(season, meta)
        out["schedule_meta"] = meta
    except Exception as e:
        print(f"  [inseason] schedule-only build failed too ({e}) — skipping")
        return {}
    out["upstream"] = upstream_stamps()
    print(f"  [inseason] no plays for {season} yet — shipping schedule-only sidecar")
    return out


def _build_inseason(season, max_week):
    try:
        pbp = _weekly_frames(season)
    except Exception as e:
        print(f"  [inseason] no pbp for {season} yet ({e})")
        return _schedule_only(season)
    if pbp is None or pbp.empty:
        print(f"  [inseason] no regular-season plays for {season} yet")
        return _schedule_only(season)
    weeks = sorted(int(w) for w in pbp["week"].unique())
    out = {"v": 1, "season": season, "weeks": weeks,
           "asof": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
           "games": games_covered(pbp),
           "upstream": upstream_stamps()}
    try:
        out["adv_weekly"] = {str(season): _nfl.adv_weekly_team(season)}
    except Exception as e:
        print(f"  [inseason] adv_weekly failed ({e}) — omitting")
    try:
        out["player_weekly"] = build_player_weekly(season, pbp)
    except Exception as e:
        print(f"  [inseason] player_weekly failed ({e}) — omitting")
    try:
        out["def_vs_pos"] = build_def_vs_pos(season, pbp)
    except Exception as e:
        print(f"  [inseason] def_vs_pos failed ({e}) — omitting")
    try:
        meta = {}
        out["schedule"] = build_schedule(season, meta)
        out["schedule_meta"] = meta
    except Exception as e:
        print(f"  [inseason] schedule failed ({e}) — omitting")
    # Live per-season nflverse blocks (player cards + Advanced tab for the season in progress).
    # The player tables' full-season minimums scale to the weeks actually played.
    _prev_scale = _nfl.MIN_SCALE
    _nfl.MIN_SCALE = max(1, weeks[-1]) / 17.0
    try:
        live = build_live_nflverse(season)
    finally:
        _nfl.MIN_SCALE = _prev_scale
    if live:
        out["nflverse"] = {str(season): live}
    if max_week is not None:
        truncate_inseason(out, max_week)
        weeks = out["weeks"]
        if not weeks:
            print(f"  [inseason] {season}: nothing completed before week {int(max_week)+1} — skipping")
            return {}
    n_players = len((out.get("player_weekly") or {}).get("players", {}))
    print(f"  [inseason] {season}: weeks {weeks[0]}–{weeks[-1]}, {n_players} players")
    return out
