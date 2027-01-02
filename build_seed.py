#!/usr/bin/env python3
"""
TripleCrown seed builder
─────────────────────
Fetches Sleeper's player database, current-season projections, and the last N
seasons of real stats, caches them locally (so re-runs are fast), and emits a
single `seeds/triplecrown_seed.json` (plus optional nflverse sidecars) that the
TripleCrown web app auto-loads.

Usage:
    python build_seed.py                    # build current-season projections + 5 prior seasons of stats
    python build_seed.py --season <year>    # choose the projection season
    python build_seed.py --history 5        # how many prior seasons of stats to bundle
    python build_seed.py --refresh sleeper  # re-download one source by name (repeat / comma-separate
                                            # for more: --refresh sleeper,ecr --refresh sharp)
    python build_seed.py --refresh-all      # refresh every source

Refresh is per-source — each name maps to exactly one upstream site/API:
    sleeper, ecr, dynasty, ktc, contracts, sharp, sos, coordinators,
    roster_moves, sumer, nflverse, cfb
Anything not named stays cached. Run with no flags to rebuild from caches,
fetching only what is missing.

Mirrors the caching approach in draft.py's update_players(): the big players
payload is fetched once and saved to players.json, then reused.
"""
import argparse, gzip, json, os, re, sys, time
from urllib import request, error

SLEEPER_STATE_URL = "https://api.sleeper.app/v1/state/nfl"


def _nfl_season_for(tm):
    """The league year a calendar moment belongs to — Jan/Feb still belong to the prior season."""
    return tm.tm_year - 1 if tm.tm_mon < 3 else tm.tm_year


def _sleeper_state():
    """Best-effort Sleeper NFL state: {season, season_type, week}.

    season_type is one of pre/regular/post/off. Falls back to a month-aware guess of the
    current league year (offseason, week 0) when the probe fails.
    """
    fallback = {"season": _nfl_season_for(time.gmtime()), "season_type": "off", "week": 0}
    try:
        req = request.Request(SLEEPER_STATE_URL, headers={"Accept": "application/json"})
        with request.urlopen(req, timeout=8) as r:
            state = json.loads(r.read().decode("utf-8", "replace")) or {}
        y = int(state.get("league_season") or state.get("season") or 0)
        if not (2000 <= y <= 2100):
            return fallback
        stype = str(state.get("season_type") or "off").lower()
        if stype not in ("pre", "regular", "post", "off"):
            stype = "off"
        wk_raw = state.get("week") if state.get("week") is not None else state.get("display_week")
        try:
            week = int(wk_raw or 0)
        except (TypeError, ValueError):
            week = 0
        return {"season": y, "season_type": stype, "week": max(0, min(23, week))}
    except Exception:
        return fallback


# ── Time machine (--as-of SEASON:WEEK) ───────────────────────────────────────
# Build the seed as if it were that regular-season week: the projection season is SEASON,
# the NFL state block says "regular season, week WEEK" and is marked frozen (the app skips
# its live Sleeper state probe and truncates live pulls to the completed weeks), and the
# in-season sidecar carries only weeks < WEEK. That makes every in-season tool — pace,
# matchups, lineup, DvP, trends, live season stats — testable from the offseason, against
# a real season, offline (bake_seed.py) or hosted (preview.py --seeds DIR).
# Parsed before argparse because the Sleeper state feeds argparse's own defaults.
def _parse_as_of(argv):
    for i, a in enumerate(argv):
        val = None
        if a.startswith("--as-of="):
            val = a.split("=", 1)[1]
        elif a == "--as-of" and i + 1 < len(argv):
            val = argv[i + 1]
        if val is None:
            continue
        m = re.match(r"^\s*(\d{4})\D+(\d{1,2})\s*$", val)
        if not m:
            sys.exit(f"--as-of expects SEASON:WEEK (e.g. 2025:10), got {val!r}")
        season, week = int(m.group(1)), int(m.group(2))
        if not (1 <= week <= 18):
            sys.exit("--as-of week must be 1–18 (a regular-season week)")
        return {"season": season, "season_type": "regular", "week": week, "frozen": True}
    return None


AS_OF = _parse_as_of(sys.argv[1:])
TC_STATE = AS_OF or _sleeper_state()
DEFAULT_PROJ_SEASON = TC_STATE["season"]
# A season's projection feed counts as published once this many rows carry stats (Sleeper
# lists ~7,600 players; a filled season carries thousands, an opened-but-unfilled one none).
PROJ_MIN_LIVE_ROWS = 200
if AS_OF:
    print(f"TIME MACHINE: building as of {AS_OF['season']} regular season, week {AS_OF['week']}")

# ── Seed compaction codecs ───────────────────────────────────────────────────
# Shrink the hosted downloads: the fantasy seed, the def_weekly sidecar, and each
# per-season coaching sidecar are written in compact form. The app reverses this on
# load via seed_decoders.js (decodeAnySeed). If the codec modules aren't present,
# fall back to identity so the build still succeeds (writing plain files).

def _indexer():
    order, pos = [], {}

    def idx(x):
        if x not in pos:
            pos[x] = len(order)
            order.append(x)
        return pos[x]

    return order, idx

def _encode_coaching(seed, round_epa=3):
    rt, rt_i = _indexer()
    ln, ln_i = _indexer()
    al, al_i = _indexer()

    def R(x):
        return None if x is None else round(x, round_epa)

    def enc_routes(routes):
        return [[rt_i(name), pct] for name, pct in (routes or [])]

    out_teams = {}
    for code, t in seed.items():
        sig_order = list(t["formations"].keys())
        sig_ix = {s: i for i, s in enumerate(sig_order)}

        forms = []
        for sig in sig_order:
            f = t["formations"][sig]
            al_i(f["align"])
            # third element (appended): where the routes came from on a charted-sets season —
            # 1 estimated from target zones + last season's habits, 2 last season's tree.
            assigns_c = [[a["slot"], enc_routes(a.get("routes")), {"inf": 1, "szn": 2}.get(a.get("src"), 0)] for a in f["assigns"]]
            # v3 tail (appended, read defensively on decode): 1 when the TE/WR split is
            # assumed — the season in progress on charted sets, no participation file yet.
            # v4 tail: the estimated personnel mix inside a charted set ([["12", 62], ["11", 31]]).
            # v5 tail: how many backs the personnel had ON THE FIELD. It differs from `backs`
            # (how many stood in the backfield) exactly when one split out — which is what
            # makes a one-back grouping an EMPTY set.
            forms.append([sig, f["name"], f["backs"], f["te"], f["wr"], f["ol"], assigns_c,
                          1 if f.get("pers_assumed") else 0, f.get("pers_mix") or [],
                          int(f.get("pbacks", f["backs"]))])

        def enc_lanes(lanes):
            return [[ln_i(l[0]), l[1], R(l[2])] for l in (lanes or [])]

        def enc_group(g):
            # nr is dropped: nr == n - np always holds, recomputed on decode.
            # WARNING: fixed-order array — any group field NOT listed here is silently
            # discarded at encode time. Always APPEND new fields (never insert), and read
            # the tail defensively on decode so older seeds keep working.
            return [sig_ix[g["sig"]], g["n"], g["share"], g["pass_rate"],
                    R(g["epa"]), g["succ"],
                    g["np"], R(g["ep"]), g["sp"],
                    R(g["er"]), g["sr"],
                    enc_lanes(g.get("lanes")),
                    # v3: production out of this formation (yards / TDs, pass vs run)
                    int(g.get("py") or 0), int(g.get("ptd") or 0),
                    int(g.get("ry") or 0), int(g.get("rtd") or 0)]

        out_teams[code] = {"team": t["team"], "slots": t["slots"], "names": t["names"],
                           "jerseys": t.get("jerseys", {}), "forms": forms}
        # v5: one row per play instead of a bucket per down × distance × play-type. The rows
        # already index `forms`, so they encode as-is; the app adds up whichever ones the
        # filters select, which is what lets the playsheet filter by game.
        if t.get("plays") is not None:
            out_teams[code]["plays"] = t["plays"]
            out_teams[code]["lanes"] = t.get("lanes") or []
            out_teams[code]["games"] = t.get("games") or []
        else:
            vout = {}
            for dk, dnode in (t.get("views") or {}).items():
                vout[dk] = {}
                for dsk, dsnode in dnode.items():
                    vout[dk][dsk] = {}
                    for pk, node in dsnode.items():
                        vout[dk][dsk][pk] = None if not node else \
                            [node["total"], [enc_group(g) for g in node["groups"]]]
            out_teams[code]["views"] = vout
        if t.get("charting_only"):
            out_teams[code]["co"] = 1      # charted sets: the app labels the sheet accordingly

    return {"v": 5, "leg": {"rt": rt, "ln": ln, "al": al}, "teams": out_teams}

def _idx():
    order, pos = [], {}
    def f(x):
        if x not in pos:
            pos[x] = len(order); order.append(x)
        return pos[x]
    return order, f


# fields that live at the top of a history record (everything else -> `extra`)
_HREC = ("team", "games_played", "games_started", "snap_pct")

_RB_LANES = ["LE", "LT", "LG", "MID", "RG", "RT", "RE"]
# NOTE: append-only. The codec is positional, so new keys MUST go on the end — an older
# seed simply decodes without the trailing fields rather than mis-mapping the existing ones.
_RB_LANE_KEYS = ["attempts", "ypc", "success_rate", "league_ypc", "ypc_diff", "yards", "td"]
_RB_TOT_KEYS = ["attempts", "yards", "ypc", "success_rate"]
_QB_ZONES = [d + "|" + l for d in ("deep", "inter", "short", "behind")
             for l in ("left", "middle", "right")]
_QB_ZONE_KEYS = ["rating", "league_avg", "attempts", "yards", "td"]
_QB_TOT_KEYS = ["passer_rating", "comp_pct", "yards", "td", "int", "attempts"]


def _enc_table(cnode):
    """Columnarize a rank table ({columns?, teams:{TEAM:{values:{col:v}, ranks:{col:v}}}}).
    values/ranks dicts repeated every column name per team; -> two parallel arrays against a
    vcols list stored once. Used for both `sharp` categories and nflverse per-season `team`
    tables (identical shape). Extra per-team keys ride as an optional third element."""
    if not isinstance(cnode, dict) or not isinstance(cnode.get("teams"), dict):
        return cnode
    c2 = {k: v for k, v in cnode.items() if k != "teams"}
    vcols = None
    rows = {}
    for tm, rec in cnode["teams"].items():
        vals = rec.get("values") or {}
        ranks = rec.get("ranks") or {}
        if vcols is None:
            vcols = list(vals.keys())
        row = [[vals.get(cn) for cn in vcols], [ranks.get(cn) for cn in vcols]]
        extra = {k: v for k, v in rec.items() if k not in ("values", "ranks")}
        if extra:
            row.append(extra)
        rows[tm] = row
    c2["vcols"] = vcols or []
    c2["teams"] = rows
    return c2


def _dec_table(cnode):
    """Inverse of _enc_table, for reading tables back OUT of a committed seed (which stores
    the columnarized vcols + parallel-array form). Returns the raw {teams:{TEAM:{values,
    ranks, …extras}}} shape the build pipeline works with; passes a raw table through."""
    if not isinstance(cnode, dict) or "vcols" not in cnode or not isinstance(cnode.get("teams"), dict):
        return cnode
    vcols = cnode.get("vcols") or []
    teams = {}
    for tm, row in cnode["teams"].items():
        if isinstance(row, dict):   # already raw
            teams[tm] = row
            continue
        vals = row[0] if len(row) > 0 else []
        ranks = row[1] if len(row) > 1 else []
        rec = {"values": {cn: (vals[i] if i < len(vals) else None) for i, cn in enumerate(vcols)},
               "ranks": {cn: ranks[i] for i, cn in enumerate(vcols)
                         if i < len(ranks) and ranks[i] is not None}}
        if len(row) > 2 and isinstance(row[2], dict):
            rec.update(row[2])
        teams[tm] = rec
    out = {k: v for k, v in cnode.items() if k not in ("vcols", "teams")}
    out["teams"] = teams
    return out


def _trim_nulls(arr):
    while arr and arr[-1] is None:
        arr.pop()
    return arr


def _enc_map_arr(m, intern):
    """{KEY: v} -> index-aligned array against the intern order (None = key absent)."""
    if not isinstance(m, dict):
        return m
    tmp = {intern(k): v for k, v in m.items()}
    if not tmp:
        return []
    return [tmp.get(i) for i in range(max(tmp) + 1)]


def _encode_fantasy(seed, ol_round=3):
    out = dict(seed)  # shallow copy; we replace only the sections we touch
    if "history" not in seed and "nflverse" not in seed:
        return out  # nothing this codec handles; leave untouched (no marker added)
 
    # ---- history --------------------------------------------------------------
    sf, sf_i = _idx()
 
    def enc_stats(st):
        row = [None] * 64
        mx = -1
        for k, v in st.items():
            i = sf_i(k); row[i] = v; mx = max(mx, i)
        return row[:mx + 1]
 
    hist_c = {}
    for pid, seasons in seed.get("history", {}).items():
        name = pos = None
        sc = {}
        for yr, recs in seasons.items():
            rows = []
            for r in recs:
                name = r["name"]; pos = r["pos"]
                base = [r.get("team"), r.get("games_played"),
                        r.get("games_started"), r.get("snap_pct"), enc_stats(r.get("stats", {}))]
                extra = {k: v for k, v in r.items()
                         if k not in _HREC and k not in ("name", "pos", "stats")}
                if extra:
                    base.append(extra)
                rows.append(base)
            sc[yr] = rows
        hist_c[pid] = [name, pos, sc]
 
    # ---- nflverse: routes + ol_players ---------------------------------------
    rt, rt_i = _idx()
 
    def enc_routekeyed(dct):
        return {str(rt_i(k)): v for k, v in dct.items()} if isinstance(dct, dict) else dct
 
    def round_floats(o):
        if isinstance(o, float):
            return round(o, ol_round)
        if isinstance(o, dict):
            return {k: round_floats(v) for k, v in o.items()}
        if isinstance(o, list):
            return [round_floats(v) for v in o]
        return o
 
    nv_c = {}
    for yr, node in seed.get("nflverse", {}).items():
        n2 = dict(node)
        # fantasy-2: routes -> one row per player. The four {ROUTE: n} maps become four
        # index-aligned arrays against the rt intern order (null = route absent, so a genuine
        # 0 stat survives the round-trip). Kills both the repeated route keys AND the four
        # per-map dict skeletons per player.
        if isinstance(node.get("routes"), dict):
            r2 = {}
            for pname, rec in node["routes"].items():
                r2[pname] = [rec.get("pos"), rec.get("total"), rec.get("total_rec"),
                             rec.get("total_yds"), rec.get("total_tds"),
                             _enc_map_arr(rec.get("tree") or {}, rt_i),
                             _enc_map_arr(rec.get("route_rec") or {}, rt_i),
                             _enc_map_arr(rec.get("route_yds") or {}, rt_i),
                             _enc_map_arr(rec.get("route_tds") or {}, rt_i)]
            n2["routes"] = r2
        # fantasy-2: players + their 14 refinement tables -> ONE row per player name:
        # [base_values, ref1_values, ...] against a refs order stored once. This is where a
        # star's name used to appear ~15x per season (~70x per seed) and the identical columns
        # array repeated per refinement. null = absent from that table (refinements have their
        # own qualify thresholds, so ~3k players exist in a refinement but not the base).
        if isinstance(node.get("players"), dict):
            p2 = {}
            for pos, blk in node["players"].items():
                if not isinstance(blk, dict) or "players" not in blk:
                    p2[pos] = blk
                    continue
                refs = list(blk.get("refinements", {}).keys())
                allnames = set(blk["players"])
                for rk in refs:
                    allnames.update(blk["refinements"][rk].get("players", {}))
                rows = {}
                for name in sorted(allnames):
                    base = blk["players"].get(name)
                    row = [base.get("values") if base else None]
                    for rk in refs:
                        r = blk["refinements"][rk]["players"].get(name)
                        row.append(r.get("values") if r else None)
                    rows[name] = row
                p2[pos] = {"columns": blk["columns"], "refs": refs, "players": rows}
                for flag in ("routes_estimated", "routes_calibrated"):
                    if blk.get(flag):
                        p2[pos][flag] = blk[flag]
            n2["players"] = p2
        # fantasy-2: rb_fan — lane dicts repeated 5 stat keys x up to 7 lanes per player, and
        # the OL `line` block was duplicated verbatim across every RB on the same team
        # (verified identical within a team-season). -> lanes as a 7-slot array against
        # _RB_LANES, line hoisted to one __lines[team] entry.
        if isinstance(node.get("rb_fan"), dict):
            lines = {}
            players = {}
            for name, rec in node["rb_fan"].items():
                tm = rec.get("team")
                if rec.get("line") is not None and tm is not None and tm not in lines:
                    lines[tm] = rec["line"]
                tot = rec.get("totals") or {}
                lanes = rec.get("lanes") or {}
                lane_arr = _trim_nulls([
                    ([lanes[l].get(k) for k in _RB_LANE_KEYS] if l in lanes else None)
                    for l in _RB_LANES])
                players[name] = [tm, [tot.get(k) for k in _RB_TOT_KEYS], lane_arr]
            n2["rb_fan"] = {"__lines": lines, "players": players}
        # fantasy-2: qb_passing — 12 zone dicts x 3 stat keys per QB -> a 12-slot array
        # against _QB_ZONES (depth-major), totals against a fixed key list.
        if isinstance(node.get("qb_passing"), dict):
            players = {}
            for name, rec in node["qb_passing"].items():
                zones = rec.get("zones") or {}
                zarr = []
                for zk in _QB_ZONES:
                    d, l = zk.split("|")
                    cell = (zones.get(d) or {}).get(l)
                    zarr.append([cell.get(k) for k in _QB_ZONE_KEYS] if cell else None)
                tot = rec.get("totals") or {}
                players[name] = [rec.get("team"), [tot.get(k) for k in _QB_TOT_KEYS],
                                 _trim_nulls(zarr)]
            n2["qb_passing"] = {"players": players}
        # fantasy-2: team tables are sharp-shaped rank tables -> same columnarizer.
        if isinstance(node.get("team"), dict):
            n2["team"] = {cat: _enc_table(cnode) for cat, cnode in node["team"].items()}
        if isinstance(node.get("ol_players"), dict):
            n2["ol_players"] = {k: round_floats(v) for k, v in node["ol_players"].items()}
        nv_c[yr] = n2
 
    # fantasy-2: sharp values/ranks dicts repeated every column name per team (32 teams x
    # 2 dicts x ~6 cols x 10 categories). -> two parallel arrays aligned to a vcols list
    # stored once per category; any extra per-team keys ride as an optional third element.
    if isinstance(seed.get("sharp"), dict):
        out["sharp"] = {cat: _enc_table(cnode) for cat, cnode in seed["sharp"].items()}

    out["history"] = {"__c": 1, "sf": sf, "players": hist_c}
    out["nflverse"] = {"__c": 1, "rt": rt, "years": nv_c}
    out["__codec"] = "fantasy-2"
    return out

def _field_legend(seed):
    seen, order = set(), []
    for node in seed.values():
        for p in node.values():
            dicts = list(p.get("weeks", []))
            if isinstance(p.get("totals"), dict):
                dicts.append(p["totals"])
            for dct in dicts:
                for k in dct:
                    if k not in seen:
                        seen.add(k); order.append(k)
    return order


def _encode_defweekly(seed):
    wf = _field_legend(seed)
    wf_ix = {k: i for i, k in enumerate(wf)}

    def enc_dict(dct):
        if dct is None:
            return None
        row = [None] * len(wf)
        for k, v in dct.items():
            row[wf_ix[k]] = v
        # trim trailing nulls to save bytes (decode pads back)
        while row and row[-1] is None:
            row.pop()
        return row

    years = {}
    for y, node in seed.items():
        pl = {}
        for pname, p in node.items():
            pl[pname] = [p.get("name"), p.get("team"), p.get("pos"), p.get("group"),
                         enc_dict(p.get("totals")),
                         [enc_dict(w) for w in p.get("weeks", [])]]
            if p.get("gsis"):                 # 7th slot: the player's id (see _defenders_by_name)
                pl[pname].append(p["gsis"])
        years[y] = pl
    return {"v": 1, "kind": "def_weekly", "wf": wf, "years": years}

CACHE_DIR = "cache"
PLAYERS_URL       = "https://api.sleeper.app/v1/players/nfl"
PROJECTIONS_URL   = "https://api.sleeper.com/projections/nfl/{season}?season_type={stype}&grouping=season"
STATS_URL         = "https://api.sleeper.com/stats/nfl/{season}?season_type={stype}&grouping=season"
# Per-week stats for a single player (used to split a traded player's season by team).
WEEKLY_URL        = "https://api.sleeper.com/stats/nfl/player/{pid}?season_type={stype}&season={season}&grouping=week"
UA = {"User-Agent": "Mozilla/5.0 (TripleCrown seed builder)"}

# Positions and teams we care about
POS_KEEP   = {"QB", "RB", "WR", "TE"}
TEAMS = ['ARI','ATL','BAL','BUF','CAR','CHI','CIN','CLE','DAL','DEN','DET','GB',
         'HOU','IND','JAX','KC','LAC','LAR','LV','MIA','MIN','NE','NO','NYG',
         'NYJ','PHI','PIT','SEA','SF','TB','TEN','WAS']

# Sleeper stat keys → our schema
STAT_MAP = {
    "pass_yd": "passing_yards", "pass_td": "passing_touchdowns",
    "pass_att": "passing_attempts", "pass_cmp": "passing_completions",
    "pass_int": "interceptions_thrown",
    "rush_yd": "rushing_yards", "rush_td": "rushing_touchdowns", "rush_att": "rushing_attempts",
    "rec": "receptions", "rec_yd": "receiving_yards", "rec_td": "receiving_touchdowns",
    "rec_tgt": "receiving_targets", "fum_lost": "fumbles_lost",
    "pass_2pt": "passing_2pt", "rush_2pt": "rushing_2pt", "rec_2pt": "receiving_2pt", "fum": "fumbles",
    "gp": "games_played", "gs": "games_started",
    "off_snp": "off_snaps", "tm_off_snp": "team_off_snaps",
}

def fetch(url, label):
    print(f"  → fetching {label} ...", end="", flush=True)
    req = request.Request(url, headers=UA)
    for attempt in range(3):
        try:
            with request.urlopen(req, timeout=60) as r:
                data = json.loads(r.read())
            print(f" ok ({len(data) if hasattr(data,'__len__') else '?'} items)")
            return data
        except error.HTTPError as e:
            if e.code == 404:
                print(" not found (404)")
                return None
            print(f" retry ({e.code})")
            time.sleep(2)
        except Exception as e:
            print(f" retry ({type(e).__name__})")
            time.sleep(2)
    print(" FAILED")
    return None

# ── FantasyPros Expert Consensus Rankings (ECR) ──────────────────────────────
# We replace ADP with ECR. Each scoring format has its own cheatsheet page; the page
# embeds a JSON blob `ecrData = {...};` whose `players` array gives rank_ecr, tier,
# player_name, player_team_id, player_position_id and player_age. We fetch each format
# and build {format: {playerKey: {rank_ecr, tier, age}}} for the app to consume.
import re as _re
from html.parser import HTMLParser as _HTMLParser
FANTASYPROS_URLS = {
    "half_ppr":  "https://www.fantasypros.com/nfl/rankings/half-point-ppr-cheatsheets.php",
    "ppr":       "https://www.fantasypros.com/nfl/rankings/ppr-cheatsheets.php",
    "std":       "https://www.fantasypros.com/nfl/rankings/consensus-cheatsheets.php",
    "dynasty":   "https://www.fantasypros.com/nfl/rankings/dynasty-overall.php",
    "dynasty_superflex": "https://www.fantasypros.com/nfl/rankings/dynasty-superflex.php",
    "superflex":      "https://www.fantasypros.com/nfl/rankings/half-point-ppr-superflex-cheatsheets.php",
    "superflex_ppr":  "https://www.fantasypros.com/nfl/rankings/ppr-superflex-cheatsheets.php",
}

def _norm_name(s):
    s = (s or "").lower()
    s = _re.sub(r"[.'’\-]", "", s)
    # whitespace first, THEN the suffix: a trailing space used to keep "jr" on the key.
    # Must stay identical to the app's normName / ecrNormName.
    s = _re.sub(r"\s+", " ", s).strip()
    return _re.sub(r"\s(jr|sr|ii|iii|iv|v)$", "", s)

def _extract_ecr_json(html):
    """Extract the ecrData object using brace-counting (robust against nested objects
    and '};' sequences that appear inside the JSON — a plain non-greedy regex breaks on
    real FantasyPros pages). Returns the JSON string, or None."""
    i = html.find("ecrData")
    if i < 0:
        return None
    eq = html.find("=", i)
    if eq < 0:
        return None
    start = html.find("{", eq)
    if start < 0:
        return None
    depth = 0
    in_str = False
    esc = False
    for j in range(start, len(html)):
        c = html[j]
        if in_str:
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = False
        else:
            if c == '"':
                in_str = True
            elif c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    return html[start:j + 1]
    return None

def fetch_fantasypros_ecr(fmt, url, refresh):
    """Fetch one FantasyPros cheatsheet page, parse the embedded ecrData JSON,
    return {playerKey: {rank_ecr, tier, age, team, pos}}. Cached as raw HTML→json."""
    cache_path = os.path.join(CACHE_DIR, "fantasypros", f"{fmt}.json")
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    if not refresh and os.path.exists(cache_path):
        print(f"  → ECR {fmt}: using cache")
        with open(cache_path) as f:
            return json.load(f)
    print(f"  → fetching ECR {fmt} ...", end="", flush=True)
    try:
        req = request.Request(url, headers=UA)
        with request.urlopen(req, timeout=60) as r:
            html = r.read().decode("utf-8", "replace")
    except Exception as e:
        print(f" FAILED ({type(e).__name__}: {e}) — skipping {fmt}")
        return {}
    if "ecrData" not in html:
        # Save the raw HTML so the user can inspect what FantasyPros actually returned.
        dbg = os.path.join(CACHE_DIR, "fantasypros", f"{fmt}_raw.html")
        with open(dbg, "w", encoding="utf-8") as f:
            f.write(html)
        print(f" no 'ecrData' in page ({len(html)} bytes) — saved raw HTML to {dbg}")
        print(f"     (FantasyPros may have blocked the request or changed its page layout)")
        return {}
    snippet = _extract_ecr_json(html)
    if not snippet:
        print(" found 'ecrData' but could not extract the JSON object")
        return {}
    try:
        data = json.loads(snippet)
    except Exception as e:
        dbg = os.path.join(CACHE_DIR, "fantasypros", f"{fmt}_ecrdata.txt")
        with open(dbg, "w", encoding="utf-8") as f:
            f.write(snippet)
        print(f" parse error ({type(e).__name__}) — saved extracted text to {dbg}")
        return {}
    out = {}
    for p in data.get("players", []):
        try:
            rank = int(float(p.get("rank_ecr"))) if p.get("rank_ecr") not in (None, "") else None
        except Exception:
            rank = None
        try:
            tier = int(float(p.get("tier"))) if p.get("tier") not in (None, "") else None
        except Exception:
            tier = None
        key = _norm_name(p.get("player_name"))
        if not key:
            continue
        out[key] = {
            "rank_ecr": rank, "tier": tier,
            "age": p.get("player_age"),
            "team": p.get("player_team_id"),
            "pos": _re.sub(r"\d+", "", p.get("player_position_id") or ""),
        }
    print(f" ok ({len(out)} players)")
    with open(cache_path, "w") as f:
        json.dump(out, f)
    return out

def build_ecr(refresh):
    """Build the full ECR map: {format: {playerKey: {rank_ecr, tier, age, team, pos}}}."""
    ecr = {}
    for fmt, url in FANTASYPROS_URLS.items():
        ecr[fmt] = fetch_fantasypros_ecr(fmt, url, refresh)
    total = sum(len(v) for v in ecr.values())
    if total == 0:
        print("\n  ⚠ WARNING: no ECR data was fetched from FantasyPros.")
        print("    The rankings page will show 'No FantasyPros ECR loaded'. Common causes:")
        print("      • No internet access where build_seed.py ran")
        print("      • FantasyPros blocked the request (try again, or run with --refresh)")
        print(f"      • Their page layout changed (check the *_raw.html files in {CACHE_DIR}/fantasypros/)")
    else:
        per = ", ".join(f"{f}={len(v)}" for f, v in ecr.items() if v)
        print(f"\n  ECR loaded: {per}")
    return ecr


# ── OverTheCap contracts (age / APY / total / guaranteed / free-agency year) ──
# Powers the Dynasty rankings Age/APY/FA columns AND the player-card contract band. Every
# OverTheCap position page shares the same 8-column table, so we pull all of them (not just the
# fantasy skill positions) — the card can then show a contract for any player. The tables are
# plain HTML (no JS), so stdlib + a light regex parse is enough — no BeautifulSoup dependency.
# Columns on the page: player, team, age, total value, avg/year (APY), total guaranteed,
# fully guaranteed, free agency (year the current deal expires → player hits FA).
OTC_URLS = {
    "QB":   "https://overthecap.com/position/quarterback",
    "RB":   "https://overthecap.com/position/running-back",
    "FB":   "https://overthecap.com/position/fullback",
    "WR":   "https://overthecap.com/position/wide-receiver",
    "TE":   "https://overthecap.com/position/tight-end",
    "LT":   "https://overthecap.com/position/left-tackle",
    "LG":   "https://overthecap.com/position/left-guard",
    "C":    "https://overthecap.com/position/center",
    "RG":   "https://overthecap.com/position/right-guard",
    "RT":   "https://overthecap.com/position/right-tackle",
    "IDL":  "https://overthecap.com/position/interior-defensive-line",
    "EDGE": "https://overthecap.com/position/edge-rusher",
    "LB":   "https://overthecap.com/position/linebacker",
    "CB":   "https://overthecap.com/position/cornerback",
    "S":    "https://overthecap.com/position/safety",
    "K":    "https://overthecap.com/position/kicker",
    "P":    "https://overthecap.com/position/punter",
    "LS":   "https://overthecap.com/position/long-snapper",
}

def _strip_tags(s):
    return _re.sub(r"<[^>]+>", "", s).replace("&nbsp;", " ").strip()

def _parse_otc_table(html, with_links=False):
    """Yield lists of cell-texts for each <tr> that has <td> cells. with_links=True yields
    (cells, href) pairs, the href being the row's first player link ('/player/joe-burrow/8741/')."""
    rows = []
    for tr in _re.findall(r"<tr[^>]*>(.*?)</tr>", html, _re.DOTALL | _re.IGNORECASE):
        cells = _re.findall(r"<td[^>]*>(.*?)</td>", tr, _re.DOTALL | _re.IGNORECASE)
        if cells:
            texts = [_strip_tags(c) for c in cells]
            if with_links:
                m = _re.search(r'href="(/player/[^"]+)"', tr)
                rows.append((texts, m.group(1) if m else None))
            else:
                rows.append(texts)
    return rows

# ── The contract, year by year (the player's own OverTheCap page) ──────────────
# A card's contract band expands to this: each year's base, bonuses, cap number, dead money
# and cap savings on a cut, the void years, the option notes, and the "potential out" — the
# first year from now on where cutting the player saves cap, which is the year the club can
# walk away (Spotrac's POTENTIAL OUT marker reads the same way). One page per player, only
# the fantasy positions, cached per player and re-read only when his summary line moved.
CONTRACT_YEAR_COLS = ["yr", "age", "base", "pro", "opt", "roster", "gtd", "cap", "pct", "dead", "save", "void", "note"]
OTC_YEARS_POS = {"QB", "RB", "WR", "TE", "K"}

def _otc_money_signed(raw):
    """'$27,049,784' → 27049784, '($72,449,784)' → -72449784, 'Void'/'' → None."""
    s = (raw or "").strip()
    m = _re.search(r"\(?\$([\d,]+)\)?", s)
    if not m:
        return None
    v = int(m.group(1).replace(",", ""))
    return -v if s.startswith("(") else v

def _otc_first_money(raw):
    """The first dollar figure in a cell that concatenates several ('$110,049,568$55,899,784…')."""
    m = _re.search(r"\(?\$[\d,]+\)?", raw or "")
    return _otc_money_signed(m.group(0)) if m else None

def parse_otc_contract_years(html, season):
    """The current contract's per-year table off a player page → {years:[[CONTRACT_YEAR_COLS…]], out}.
    Columns are found by header name, so a reshuffle on OTC's side does not mis-read a column."""
    tables = _re.findall(r"<table[^>]*>(.*?)</table>", html, _re.DOTALL | _re.IGNORECASE)
    for t in tables:
        if "Dead Money" not in t:
            continue
        # the FIRST header row, each header repeated by its colspan, so the slots line up with
        # the body's cells ("Prorated Bonus" spans the signing and option prorations, the
        # dead-money header spans dead money and cap savings)
        head_rows = _re.findall(r"<tr[^>]*>(.*?)</tr>", t, _re.DOTALL | _re.IGNORECASE)
        head_tr = next((r for r in head_rows if "<th" in r.lower()), "")
        heads = []
        for attrs, body in _re.findall(r"<th([^>]*)>(.*?)</th>", head_tr, _re.DOTALL | _re.IGNORECASE):
            span_m = _re.search(r'colspan="(\d+)"', attrs)
            span = int(span_m.group(1)) if span_m else 1
            label = _strip_tags(body).split("\n")[0].strip()
            heads.extend([label] * span)
        ix = {}
        for i, h in enumerate(heads):
            if h and h not in ix:
                ix[h] = i
        need = ["Year", "Base Salary", "CapNumber"]
        if any(k not in ix for k in need):
            continue
        years = []
        for tr in _re.findall(r"<tr[^>]*>(.*?)</tr>", t, _re.DOTALL | _re.IGNORECASE):
            tds = _re.findall(r"<td([^>]*)>(.*?)</td>", tr, _re.DOTALL | _re.IGNORECASE)
            if not tds:
                continue
            cells = [_strip_tags(v) for _, v in tds]
            classes = [a for a, _ in tds]
            ym = _re.match(r"\s*(20\d{2})", cells[0])
            if not ym or len(cells) <= ix["CapNumber"]:
                continue
            yr = int(ym.group(1))
            note = _re.sub(r"\s+", " ", cells[0][ym.end():]).replace("📝", "").strip(" :")
            cell = lambda k, off=0: cells[ix[k] + off] if (k in ix and ix[k] + off < len(cells)) else ""
            by_class = lambda c: next((cells[i] for i, a in enumerate(classes) if c in a), "")
            base_raw = cell("Base Salary")
            void = base_raw.strip().lower() == "void"
            age_m = _re.search(r"\d+", cell("Age"))
            pct_m = _re.search(r"[\d.]+", cell("Cap %"))
            dead = _otc_first_money(by_class("player-dead-money"))
            save = _otc_first_money(by_class("player-cap-savings"))
            years.append([
                yr,
                int(age_m.group()) if age_m else None,
                None if void else _otc_money_signed(base_raw),
                _otc_money_signed(cell("Prorated Bonus")),
                _otc_money_signed(cell("Prorated Bonus", 1)) if heads.count("Prorated Bonus") > 1 else None,
                _otc_money_signed(cell("Roster Bonus")),
                None if void else _otc_money_signed(cell("Guaranteed Salary")),
                _otc_money_signed(cell("CapNumber")),
                float(pct_m.group()) if pct_m else None,
                dead, save, 1 if void else 0, note,
            ])
        if not years:
            continue
        # the potential out: the first year from this season on where a cut saves cap
        out = next((y[0] for y in years if y[0] >= int(season) and y[10] is not None and y[10] > 0 and not y[11]), None)
        return {"years": years, "out": out}
    return None

def fetch_otc_contract_years(url, season, summary, refresh, live=True):
    """One player's per-year contract table, cached per player; the cache is reused while the
    player's summary line (apy / total / free-agency year) is unchanged, re-read when it moved.
    With live=False only the cache is consulted (None when it has nothing current). A page
    that could not be fetched answers False, so the caller can tell a refusal from a player
    whose page simply carries no table (None)."""
    if not url:
        return None
    slug = _re.sub(r"[^a-z0-9]+", "-", url.strip("/").split("/player/")[-1].lower()).strip("-")
    cache_path = os.path.join(CACHE_DIR, "contracts", "players", f"{slug}.json")
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    sig = f"{summary.get('apy')}|{summary.get('total')}|{summary.get('fa')}|{season}"
    if os.path.exists(cache_path):
        try:
            with open(cache_path) as f:
                cached = json.load(f)
            if cached.get("sig") == sig and (not refresh or cached.get("years")):
                return {"years": cached.get("years"), "out": cached.get("out")}
        except Exception:
            pass
    if not live:
        return None
    html = None
    for attempt in range(2):
        try:
            req = request.Request("https://overthecap.com" + url, headers=UA)
            # 30s, not 60: a year table is a nicety the next run can fill in, and two slow
            # attempts at 60s is four minutes of the crawl's budget spent on one player
            with request.urlopen(req, timeout=30) as r:
                html = r.read().decode("utf-8", "replace")
            break
        except Exception:
            time.sleep(2 * (attempt + 1))
    if html is None:
        return False
    parsed = parse_otc_contract_years(html, season)
    if not parsed:
        return None
    with open(cache_path, "w") as f:
        json.dump({"sig": sig, "years": parsed["years"], "out": parsed["out"]}, f)
    return parsed


# The crawl is BOUNDED. OverTheCap throttles a datacenter crawler — a position page that took
# a second in October took twelve by November — and the refresh job has ninety minutes for
# everything. Eight hundred player pages fetched cold at that pace is the whole job; a run
# killed at its timeout commits nothing, advances no state and saves no cache, so the next
# run starts cold again. The refresh went round that loop for four days (2026-10-29 → 11-02)
# before anyone noticed. So: a time budget for the LIVE fetches, measured from the start of
# the contracts step so the position pages count too, and a breaker on consecutive refusals.
# Past either, every remaining player keeps whatever table he has cached and the next run
# picks up where this one stopped. A cache hit costs nothing and waits for nothing: the
# politeness pause sits between live requests, not between players — it alone was five
# minutes of every run, hits included.
OTC_YEARS_BUDGET_S = 15 * 60
OTC_YEARS_MAX_MISSES = 8
OTC_YEARS_PAUSE_S = 0.35

def crawl_contract_years(todo, season, refresh, *, t0=None, budget_s=OTC_YEARS_BUDGET_S,
                         max_misses=OTC_YEARS_MAX_MISSES, fetch=None, sleep=None, clock=None):
    """Fill info["years"] / info["out"] for each (key, info) in todo, within the budget.
    Returns (got, live, stopped): tables filled, pages fetched live, and why the live fetching
    stopped early (None when it did not). fetch/sleep/clock are injectable for the tests."""
    fetch = fetch or fetch_otc_contract_years
    sleep = sleep or time.sleep
    clock = clock or time.monotonic
    t0 = clock() if t0 is None else t0
    got = live = misses = 0
    stopped = None
    print(f"  → contract years for {len(todo)} players ...", end="", flush=True)
    for n, (key, info) in enumerate(todo, 1):
        detail = fetch(info["url"], season, info, refresh, live=False)
        if detail is None and stopped is None:
            spent = clock() - t0
            if spent > budget_s:
                stopped = f"time budget ({budget_s // 60} min) spent after {live} live pages"
            elif misses >= max_misses:
                stopped = f"{misses} pages in a row would not come"
            else:
                if live:
                    sleep(OTC_YEARS_PAUSE_S)
                detail = fetch(info["url"], season, info, refresh, live=True)
                live += 1
                misses = misses + 1 if detail is False else 0
        if detail and detail.get("years"):
            info["years"] = detail["years"]
            if detail.get("out"):
                info["out"] = detail["out"]
            got += 1
        if n % 100 == 0:
            print(f" {n} ({(clock() - t0) / 60:.1f}m)", end="", flush=True)
    print(f" ok ({got} with a year-by-year table · {live} fetched live · {(clock() - t0) / 60:.1f} min)")
    if stopped:
        print(f"    stopped early — {stopped}; the rest keep last build's table or wait for the next run")
    return got, live, stopped

def _otc_money(raw):
    """Parse an OverTheCap dollar cell ('$64,000,000') → int dollars, or None."""
    m = _re.search(r"[\d,]+", (raw or "").replace("$", ""))
    if not m:
        return None
    try:
        return int(m.group().replace(",", ""))
    except Exception:
        return None

def fetch_otc_contracts(pos, url, refresh):
    """Fetch one OverTheCap position page → {nameKey: {age, apy, fa, total, gtd}}."""
    cache_path = os.path.join(CACHE_DIR, "contracts", f"{pos}.json")
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    if not refresh and os.path.exists(cache_path):
        print(f"  → contracts {pos}: using cache")
        with open(cache_path) as f:
            return json.load(f)
    print(f"  → fetching contracts {pos} ...", end="", flush=True)
    # OverTheCap rate-limits a burst of 18 position pages; a single failure used to return {}
    # and move on, which is how the shipped seed came to have QB/TE/FB contracts but no RB,
    # WR, K or interior-OL ones (331 of 565 projected players blank, and "Justin Jefferson"
    # resolving to a linebacker). Retry with backoff, and when the page still will not come,
    # keep the previous cache for that position rather than shipping nothing.
    html = None
    last = None
    for attempt in range(4):
        try:
            req = request.Request(url, headers=UA)
            with request.urlopen(req, timeout=60) as r:
                html = r.read().decode("utf-8", "replace")
            break
        except Exception as e:
            last = e
            time.sleep(2 * (attempt + 1))
    if html is None:
        if os.path.exists(cache_path):
            print(f" FAILED ({type(last).__name__}: {last}) — keeping the cached {pos} table")
            with open(cache_path) as f:
                return json.load(f)
        print(f" FAILED ({type(last).__name__}: {last}) — NO {pos} contracts this build")
        return {}
    rows = _parse_otc_table(html, with_links=True)
    out = {}
    for cells, link in rows:
        # Expected layout: [player, team, age, total value, avg/year, tot gtd, full gtd, free agency]
        if len(cells) < 8:
            continue
        name = cells[0]
        key = _norm_name(name)
        if not key:
            continue
        # age → int if possible
        age = None
        m = _re.search(r"\d+", cells[2])
        if m:
            age = int(m.group())
        # APY / total value / total guaranteed → normalized numeric dollars (strip $ and commas)
        apy = _otc_money(cells[4])
        total = _otc_money(cells[3])
        gtd = _otc_money(cells[5])
        # free agency → the 4-digit year the player becomes a free agent
        fa = None
        m = _re.search(r"(20\d{2})", cells[7])
        if m:
            fa = int(m.group(1))
        out[key] = {"age": age, "apy": apy, "fa": fa, "total": total, "gtd": gtd}
        if link:
            out[key]["url"] = link
    if not out and os.path.exists(cache_path):
        # A 200 with no parseable rows is a layout change or a bot page, not an empty position.
        print(" ok but EMPTY — keeping the cached table")
        with open(cache_path) as f:
            return json.load(f)
    print(f" ok ({len(out)} players)")
    with open(cache_path, "w") as f:
        json.dump(out, f)
    return out

# When two players share a normalized name, the one the app can actually show wins: every
# contract consumer (Dynasty columns, player-card summary) is a skill-position surface.
_OTC_POS_PRIORITY = {"QB": 0, "RB": 1, "WR": 2, "TE": 3, "K": 4, "FB": 5}

def _tcMonthAwareYearPy():
    import datetime as _dt
    d = _dt.date.today()
    return d.year - 1 if d.month < 3 else d.year

def build_contracts(refresh):
    """Build {nameKey: {age, apy, fa, total, gtd, pos}} merged across all positions."""
    t0 = time.monotonic()
    contracts = {}
    missing = []
    for pos, url in OTC_URLS.items():
        tbl = fetch_otc_contracts(pos, url, refresh)
        if not tbl:
            missing.append(pos)
        for key, info in tbl.items():
            info["pos"] = pos
            prev = contracts.get(key)
            if prev and _OTC_POS_PRIORITY.get(prev["pos"], 99) < _OTC_POS_PRIORITY.get(pos, 99):
                continue   # keep the skill-position namesake
            contracts[key] = info
        time.sleep(1.0)    # be polite between position pages; the burst is what gets blocked
    # the year-by-year table for every fantasy-position player with a page link — bounded by
    # the budget above, with the clock running since the position pages began
    season = str(SEASON) if "SEASON" in globals() else str(_tcMonthAwareYearPy())
    todo = [(k, v) for k, v in contracts.items() if v.get("pos") in OTC_YEARS_POS and v.get("url")]
    crawl_contract_years(todo, season, refresh, t0=t0)
    for v in contracts.values():
        v.pop("url", None)   # the link was for the build; the app has no use for it
    if missing:
        print(f"\n  ⚠ WARNING: no contracts for {', '.join(missing)} — those positions' "
              f"Age/APY/FA will be blank until the next successful fetch")
    total = len(contracts)
    if total == 0:
        print("\n  ⚠ WARNING: no contract data fetched from OverTheCap — the Dynasty tab's")
        print("    Age/APY/FA columns will be blank. (No internet, OTC blocked, or layout changed.)")
    else:
        print(f"\n  Contracts loaded: {total} players (age/APY/total/guaranteed/free-agency year)")
    return contracts


# ── KeepTradeCut dynasty player IDs (keeptradecut.com) ───────────────────────
# KTC is a popular crowd-sourced dynasty trade-value site. Its dynasty-rankings page embeds a
# `var playersArray = [...]` of every ranked dynasty asset, each carrying a ready-made URL slug
# (e.g. "bijan-robinson-1414"). We bake a {nameKey: {slug, pos}} map so a player card can link
# straight to that player's KTC page (opened in a new tab) for at-a-glance dynasty value/trend.
# Not browser-reachable (CORS / bot protection), so — like the other pulled sources — we fetch
# it here and bundle the result into the seed. A miss (no match) simply hides the link.
KTC_URL = "https://keeptradecut.com/dynasty-rankings"
KTC_POS_KEEP = {"QB", "RB", "WR", "TE"}
# The ranked dynasty pool runs ~450 deep. Anything near zero means the page moved, not that
# the site had a quiet week — see build_ktc.
KTC_MIN_PLAYERS = 100

def _extract_js_array(html, varname):
    """Extract a `var <varname> = [ ... ]` JSON array from page HTML via bracket-counting
    (robust against brackets/quotes inside the data). Returns the parsed list, or None."""
    i = html.find(varname)
    if i < 0:
        return None
    start = html.find("[", i)
    if start < 0:
        return None
    depth = 0
    in_str = False
    esc = False
    for j in range(start, len(html)):
        c = html[j]
        if in_str:
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = False
        else:
            if c == '"':
                in_str = True
            elif c == "[":
                depth += 1
            elif c == "]":
                depth -= 1
                if depth == 0:
                    try:
                        return json.loads(html[start:j + 1])
                    except Exception:
                        return None
    return None

def parse_ktc_players(html):
    """Parse KTC's embedded playersArray HTML → {nameKey: {slug, pos}} for skill players."""
    arr = _extract_js_array(html, "playersArray")
    out = {}
    for p in (arr or []):
        pos = p.get("position")
        slug = p.get("slug")
        name = p.get("playerName")
        if pos not in KTC_POS_KEEP or not slug or not name:
            continue
        key = _norm_name(name)
        if key:
            out[key] = {"slug": slug, "pos": pos}
    return out

def build_ktc(refresh):
    """Fetch KTC dynasty rankings → {nameKey: {slug, pos}} for skill players (QB/RB/WR/TE)."""
    cache_path = os.path.join(CACHE_DIR, "ktc", "players.json")
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    if not refresh and os.path.exists(cache_path):
        print("  → KTC: using cache")
        with open(cache_path) as f:
            return json.load(f)
    print("  → fetching KeepTradeCut dynasty rankings ...", end="", flush=True)
    try:
        req = request.Request(KTC_URL, headers=UA)
        with request.urlopen(req, timeout=60) as r:
            raw = r.read()
        # Some responses arrive gzip-encoded; decode when the magic bytes are present.
        if raw[:2] == b"\x1f\x8b":
            import gzip, io
            raw = gzip.GzipFile(fileobj=io.BytesIO(raw)).read()
        html = raw.decode("utf-8", "replace")
    except Exception as e:
        print(f" FAILED ({type(e).__name__}: {e}) — KTC links will be omitted")
        return {}
    out = parse_ktc_players(html)
    # A HANDFUL of players is not a success. The page answers 200 and playersArray is still
    # there, but when KTC renames a field every row fails the pos/slug/name filter and the
    # parse comes back with two or three stragglers. That printed " ok (2 players)" and
    # CACHED it — the seed guard caught the 928 → 4 collapse and kept the previous block, so
    # nothing bad shipped, but the log said the fetch had worked and the poisoned cache was
    # handed to the next build. The ranked dynasty pool is ~450 deep; a tenth of that is a
    # shape change, not a quiet week.
    if len(out) < KTC_MIN_PLAYERS:
        arr = _extract_js_array(html, "playersArray")
        n = len(arr) if isinstance(arr, list) else 0
        # Name what the rows carry NOW, so one refresh log says exactly which field moved and
        # the fix is a rename rather than another round of guessing at a page we cannot reach.
        shape = None
        if isinstance(arr, list) and arr and isinstance(arr[0], dict):
            shape = sorted(arr[0].keys())[:14]
        print(f" FAILED (parsed {len(out)} of {n} rows"
              + (f"; a row now carries {shape}" if shape else "; playersArray not found")
              + ") — KTC's page shape has moved; links will be omitted until the parser follows it")
        return {}
    print(f" ok ({len(out)} players)")
    with open(cache_path, "w") as f:
        json.dump(out, f)
    return out


# ── FantasyPros Dynasty Trade Value Chart ────────────────────────────────────
# FantasyPros publishes a monthly "Dynasty Trade Value Chart" article: a 0-100 consensus
# value for every relevant dynasty asset (players AND rookie picks), with separate SF values
# for QBs/picks and TEP values for TEs. The player tables are Datawrapper embeds whose raw
# data is fetchable as TSV at datawrapper.dwcdn.net/{id}/{ver}/dataset.csv; the rookie-pick
# tables are plain HTML tables in the article body.
#
# The article URL and Datawrapper IDs ROTATE MONTHLY (".../<year>/<month>/...-<month>-<year>-update/"),
# so we discover the newest article from FantasyPros' trade-value-chart tag index instead of
# hardcoding one, and cache the parsed result like every other pulled source.
#
# Output shape (seed key "dynasty_values"):
#   { "asof": "YYYY-MM", "source": "<article url>",
#     "players": { nameKey: {"pos","team","v",("sf")?,("tep")?} },       # 0-100 ints
#     "picks":   { "<year>": [[label, v1qb, vSF], ...], "<year+1>": [[...]] } } # display order kept
FP_TVC_INDEX_URL = "https://www.fantasypros.com/content/nfl-trade-value-chart/"
_fp_month_num = time.strftime("%m")
_fp_month_name = time.strftime("%B").lower()
FP_TVC_FALLBACK = (
    f"https://www.fantasypros.com/{DEFAULT_PROJ_SEASON}/{_fp_month_num}/"
    f"fantasy-football-rankings-dynasty-trade-value-chart-{_fp_month_name}-{DEFAULT_PROJ_SEASON}-update/"
)

def _fp_fetch(url):
    req = request.Request(url, headers=UA)
    with request.urlopen(req, timeout=60) as r:
        raw = r.read()
    if raw[:2] == b"\x1f\x8b":
        import gzip, io
        raw = gzip.GzipFile(fileobj=io.BytesIO(raw)).read()
    return raw.decode("utf-8", "replace")

def _fp_latest_dynasty_chart_url():
    """Newest dynasty-trade-value-chart article from the FP tag index (falls back to a
    known-good URL if the index can't be parsed)."""
    try:
        html = _fp_fetch(FP_TVC_INDEX_URL)
        m = re.findall(r'href="(https://www\.fantasypros\.com/\d{4}/\d{2}/[^"]*dynasty-trade-value-chart[^"]*)"', html)
        if m:
            return m[0]  # articles are listed newest-first
    except Exception:
        pass
    return FP_TVC_FALLBACK

def _parse_dw_tsv(text):
    rows = [r.split("\t") for r in text.strip().splitlines()]
    head = rows[0]
    return [dict(zip(head, r)) for r in rows[1:] if len(r) == len(head)]

def _int_or_none(x):
    try:
        return int(round(float(str(x).strip())))
    except Exception:
        return None

def _parse_pick_tables(html):
    """Rookie-pick values from the article's HTML tables. A pick table row is
    <td>label</td><td>1QB</td><td>SF</td> where both value cells are ints. Tables before the
    '<next-year>' heading are the upcoming draft; tables after it are the year-out draft."""
    picks = {}
    cur_year = str(DEFAULT_PROJ_SEASON)
    next_year = str(DEFAULT_PROJ_SEASON + 1)
    # Split the body at next season's heading so tables sort themselves into seasons.
    parts = re.split(rf"{re.escape(next_year)}\s+Dynasty\s+Rookie\s+Draft\s+Pick\s+Values", html, maxsplit=1)
    year_now = re.search(r"(\d{4})\s+Dynasty\s+Rookie\s+Draft\s+Pick\s+Values", html)
    seasons = [(year_now.group(1) if year_now else cur_year, parts[0])]
    if len(parts) > 1:
        seasons.append((next_year, parts[1]))
    for season, chunk in seasons:
        out = []
        for tbl in re.findall(r"<table[^>]*>(.*?)</table>", chunk, re.S):
            for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", tbl, re.S):
                cells = [re.sub(r"<[^>]+>", "", c).replace("&#8211;", "-").replace("\u2013", "-").strip()
                         for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S)]
                if len(cells) != 3:
                    continue
                v1, v2 = _int_or_none(cells[1]), _int_or_none(cells[2])
                if v1 is None or v2 is None:
                    continue  # header row
                out.append([cells[0], v1, v2])
        if out:
            picks[season] = out
    return picks

def build_dynasty_values(refresh):
    """Fetch + parse the latest FP dynasty trade value chart -> seed 'dynasty_values'."""
    cache_path = os.path.join(CACHE_DIR, "dynasty", "values.json")
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    if not refresh and os.path.exists(cache_path):
        print("  → dynasty values: using cache")
        with open(cache_path) as f:
            return json.load(f)
    url = _fp_latest_dynasty_chart_url()
    print(f"  → fetching FP dynasty trade values ({url.rsplit('/',3)[-2]}) ...", end="", flush=True)
    try:
        html = _fp_fetch(url)
    except Exception as e:
        print(f" FAILED ({type(e).__name__}: {e}) — dynasty values omitted")
        return {}
    # Datawrapper embeds, in article order QB, RB, WR, TE. Keep id+version pairs as found.
    dw = []
    for m in re.finditer(r"datawrapper\.dwcdn\.net/([A-Za-z0-9]+)/(\d+)", html):
        if m.group(1) not in [d[0] for d in dw]:
            dw.append((m.group(1), m.group(2)))
    if len(dw) < 4:
        print(f" FAILED (found {len(dw)} datawrapper embeds, need 4) — dynasty values omitted")
        return {}
    players = {}
    order = ["QB", "RB", "WR", "TE"]
    for pos, (dwid, ver) in zip(order, dw[:4]):
        try:
            tsv = _fp_fetch(f"https://datawrapper.dwcdn.net/{dwid}/{ver}/dataset.csv")
        except Exception as e:
            print(f" FAILED ({pos} dataset: {e}) — dynasty values omitted")
            return {}
        rows = _parse_dw_tsv(tsv)
        # Sanity-check the position mapping instead of trusting article order blindly:
        # the QB table carries "SF Value", the TE table carries "TEP Value".
        cols = set(rows[0].keys()) if rows else set()
        if pos == "QB" and "SF Value" not in cols:
            print(" WARNING: QB table missing 'SF Value' — article layout may have changed")
        if pos == "TE" and "TEP Value" not in cols:
            print(" WARNING: TE table missing 'TEP Value' — article layout may have changed")
        for r in rows:
            v = _int_or_none(r.get("Trade Value"))
            name = (r.get("Name") or "").strip()
            if v is None or not name:
                continue
            key = _norm_name(name)
            # "n" = display name as FP prints it; the dict key is NORMALIZED (lookup only)
            # and not fit to render ("jamarr chase"). Best Available shows e.n || key.
            ent = {"n": name, "pos": pos, "team": (r.get("Team") or "").strip(), "v": v}
            sf = _int_or_none(r.get("SF Value"))
            tep = _int_or_none(r.get("TEP Value"))
            if sf is not None:
                ent["sf"] = sf
            if tep is not None:
                ent["tep"] = tep
            players[key] = ent
    picks = _parse_pick_tables(html)
    m = re.search(r"fantasypros\.com/(\d{4})/(\d{2})/", url)
    asof = f"{m.group(1)}-{m.group(2)}" if m else ""
    out = {"asof": asof, "source": url, "players": players, "picks": picks}
    print(f" ok ({len(players)} players, picks for {'/'.join(picks.keys()) or 'none'})")
    with open(cache_path, "w") as f:
        json.dump(out, f)
    return out


# ── SumerSports advanced per-player stats (sumersports.com) ──────────────────────
# Per-player advanced metrics by position (QB/RB/WR/TE), for the "Advanced (SumerSports)"
# toggle on the rankings page. The pages are server-side rendered (the stat <table> is in the
# raw HTML), so stdlib fetch + a light parse is enough — but the browser can't reach them
# (no CORS), so we pull here and bake the result into the seed as SEED_SUMER.
#
# Reference-season only: these stats exist for completed seasons (2022+), so we
# bake one table per position PER SEASON. The app shows them only when viewing a matching
# reference season (never on projection season, never for seasons without data).
SUMER_POS_URLS = {
    "QB": "https://sumersports.com/players/quarterback/",
    "RB": "https://sumersports.com/players/running-back/",
    "WR": "https://sumersports.com/players/wide-receiver/",
    "TE": "https://sumersports.com/players/tight-end/",
}
# Seasons to bundle. SumerSports only publishes 2022+ (subject to change); missing seasons
# are simply omitted so the app never shows an empty tab for them.
def _default_sumer_seasons(proj_season):
    hi = int(proj_season) - 1
    lo = 2022
    if hi < lo:
        return []
    return list(range(hi, lo - 1, -1))
# Columns that identify the row rather than being a stat — dropped from the stat set. The rest
# (whatever the page shows for that position) become the ordered `columns` the app renders.
SUMER_META_COLS = {"Player Name", "Season", "Team", "Position", "Rank"}
# Refinement splits (When Leading / Red Zone / vs. Man / box counts / …) — the game-situation
# filters SumerSports exposes as its "Refinement" dropdown. We bake one extra table per
# refinement per position/season (URL: ?refinement=<value>&season=YYYY) so the app's
# "Situational" dropdown can swap the Adv. Metrics columns to a specific split. Values below
# are the exact refinement query values the site accepts for each position (verified live).
SUMER_REFINEMENTS = {
    "QB": ["when_leading", "when_trailing", "red_zone", "non_garbage_time", "late_down",
           "play_action", "pure_dropback", "vs_man", "vs_zone", "blitzed", "pressured"],
    "WR": ["when_leading", "when_trailing", "red_zone", "non_garbage_time", "late_down",
           "vs_man", "vs_zone"],
    "TE": ["when_leading", "when_trailing", "red_zone", "non_garbage_time", "late_down",
           "vs_man", "vs_zone"],
    "RB": ["when_leading", "when_trailing", "red_zone", "non_garbage_time", "late_down",
           "early_downs", "zone-concepts", "duo-concepts", "gap-concepts",
           "under-7-box-defenders", "7-box-defenders", "8-plus-box-defenders"],
}

class _SumerTableParser(_HTMLParser):
    """Parse the first <table> on a SumerSports page into (headers, rows-of-cells).
    Uses stdlib html.parser so `<thead>` isn't mistaken for a `<th>` (a naive regex on
    `<th[^>]*>` matches `<thead>` too)."""
    def __init__(self):
        super().__init__()
        self._in_table = False
        self._cell = False
        self._buf = ""
        self._row = []
        self.headers = []
        self.rows = []
    def handle_starttag(self, tag, attrs):
        if tag == "table":
            self._in_table = True
        elif self._in_table and tag in ("th", "td"):
            self._cell = True
            self._buf = ""
        elif self._in_table and tag == "tr":
            self._row = []
    def handle_endtag(self, tag):
        if tag == "table":
            self._in_table = False
        elif self._in_table and tag in ("th", "td"):
            self._cell = False
            self._row.append(self._buf.strip())
        elif self._in_table and tag == "tr" and self._row:
            if not self.headers and any(self._row):
                self.headers = self._row[:]
            else:
                self.rows.append(self._row[:])
    def handle_data(self, data):
        if self._cell:
            self._buf += data

def _sumer_num(raw):
    """Parse a SumerSports cell into a number when possible (strip commas + %), else the
    trimmed string. Percentages keep their numeric magnitude (e.g. '35.82%' -> 35.82)."""
    s = (raw or "").strip()
    if not s or s in ("-", "—", "N/A"):
        return None
    t = s.replace(",", "").replace("%", "").strip()
    try:
        return float(t) if ("." in t or "%" in s) else int(t)
    except ValueError:
        return s

def fetch_sumer_table(pos, season, refresh, refinement=None):
    """Fetch one SumerSports position page for a season → a data-driven table dict:
        {columns:[...], pct_cols:[...], players:{nameKey:{values:[...], team, rank}}}
    or None if the page couldn't be fetched/parsed. `refinement` selects a game-situation
    split (red_zone, when_trailing, …) via the site's ?refinement= param; None = base overall."""
    tag = refinement or "base"
    # Organize sumer files into per-season subfolders (like weekly): sumer/<season>/<pos>_<tag>.json
    cache_path = os.path.join(CACHE_DIR, "sumer", str(season), f"{pos}_{tag}.json")
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    if not refresh and os.path.exists(cache_path):
        print(f"  → sumer {pos} {season} ({tag}): using cache")
        with open(cache_path) as f:
            return json.load(f)
    url = SUMER_POS_URLS[pos] + f"?season={season}"
    if refinement:
        url += f"&refinement={refinement}"
    print(f"  → fetching sumer {pos} {season} ({tag}) ...", end="", flush=True)
    try:
        req = request.Request(url, headers=UA)
        with request.urlopen(req, timeout=60) as r:
            html = r.read().decode("utf-8", "replace")
    except Exception as e:
        print(f" FAILED ({type(e).__name__}: {e})")
        return None
    p = _SumerTableParser()
    p.feed(html)
    if not p.headers or not p.rows:
        print(" no table")
        return None
    headers = p.headers
    # Stat columns = every header that isn't a row-identifier. Preserve page order.
    stat_cols = [h for h in headers if h not in SUMER_META_COLS]
    name_i = headers.index("Player Name") if "Player Name" in headers else 0
    season_i = headers.index("Season") if "Season" in headers else None
    stat_idx = [headers.index(h) for h in stat_cols]
    players = {}
    pct = set()
    for cells in p.rows:
        if len(cells) < len(headers):
            continue
        # Row season may differ from the requested one on some pages — trust the request.
        raw_name = cells[name_i]
        name = _re.sub(r"^\s*\d+\.\s*", "", raw_name).strip()
        key = _norm_name(name)
        if not key:
            continue
        values = []
        for ci, col in zip(stat_idx, stat_cols):
            raw = cells[ci]
            if "%" in raw:
                pct.add(col)
            values.append(_sumer_num(raw))
        # Only the ordered `values` are consumed by the app (matched to `columns` by index);
        # the site's rank prefix + the empty team cell are dropped to keep the seed lean.
        players[key] = {"values": values}
    if not players:
        print(" empty")
        return None
    out = {"columns": stat_cols, "pct_cols": sorted(pct), "players": players}
    print(f" ok ({len(players)} players, {len(stat_cols)} cols)")
    with open(cache_path, "w") as f:
        json.dump(out, f)
    return out

def build_sumer(refresh, proj_season):
    """Build {season: {POS: {columns, pct_cols, players, refinements:{...}}}} across QB/RB/WR/TE
    for each completed season we can fetch. Each position also carries a `refinements` map of
    game-situation splits (When Leading / Red Zone / vs. Man / box counts …) keyed by the site's
    refinement value, each holding its own {columns, pct_cols, players}. Seasons/positions/
    refinements that fail are simply omitted so the app never renders an empty advanced tab."""
    sumer = {}
    for season in _default_sumer_seasons(proj_season):
        per_pos = {}
        for pos in SUMER_POS_URLS:
            tbl = fetch_sumer_table(pos, season, refresh)
            if tbl and tbl.get("players"):
                # Situational refinements ride along inside the base table (best-effort — any
                # that fail to fetch/parse are dropped so the base view is never blocked).
                refis = {}
                for r in SUMER_REFINEMENTS.get(pos, []):
                    rt = fetch_sumer_table(pos, season, refresh, refinement=r)
                    if rt and rt.get("players"):
                        refis[r] = rt
                if refis:
                    tbl = dict(tbl)
                    tbl["refinements"] = refis
                per_pos[pos] = tbl
        if per_pos:
            sumer[str(season)] = per_pos
    seasons = sorted(sumer.keys(), reverse=True)
    if not sumer:
        print("\n  ⚠ WARNING: no SumerSports data fetched — the Advanced (SumerSports) toggle")
        print("    won't appear. (No internet, site blocked, or layout changed.)")
    else:
        per = ", ".join(f"{s}:{sum(len(t['players']) for t in sumer[s].values())}" for s in seasons)
        print(f"\n  SumerSports loaded — players per season: {per}")
    return sumer


# ── Warren Sharp advanced offensive stats (sharpfootballanalysis.com) ────────────
# Read-only reference tables for the "Advanced Stats" tab: previous-season offensive
# metrics + pace/personnel/tendencies/O-line, plus league ranks per column. These pages
# are plain HTML tables keyed by team NICKNAME (e.g. "Rams"), so we map nickname → our
# team code. Like ECR/contracts, they can't be fetched from the browser (no CORS), so we
# pull here and bake the result into the seed as SEED_SHARP.
SHARP_URLS = {
    "offense":        "https://www.sharpfootballanalysis.com/stats-nfl/nfl-offensive-stats/",
    "offensive_line": "https://www.sharpfootballanalysis.com/stats-nfl/nfl-offensive-line-stats/",
    "tendencies":     "https://www.sharpfootballanalysis.com/stats-nfl/nfl-offensive-tendencies-stats/",
    "personnel":      "https://www.sharpfootballanalysis.com/stats-nfl/nfl-offensive-personnel/",
    "pace":           "https://www.sharpfootballanalysis.com/stats-nfl/nfl-team-pace-stats/",
    # Defensive tables (lesser priority, categorized separately in the app)
    "defensive":            "https://www.sharpfootballanalysis.com/stats-nfl/nfl-defensive-stats/",
    "defensive_line":       "https://www.sharpfootballanalysis.com/stats-nfl/nfl-defensive-line-stats/",
    "defensive_tendencies": "https://www.sharpfootballanalysis.com/stats-nfl/nfl-defensive-tendencies/",
    "coverage_schemes":     "https://www.sharpfootballanalysis.com/stats-nfl/nfl-coverage-schemes/",
    "coverage_by_position": "https://www.sharpfootballanalysis.com/stats-nfl/nfl-coverage-stats-by-position/",
}
# Friendly titles for the app's table toggle.
SHARP_TITLES = {
    "offense":        "Offensive Metrics",
    "offensive_line": "Offensive Line",
    "tendencies":     "Tendencies",
    "personnel":      "Personnel",
    "pace":           "Pace",
    "defensive":            "Defensive Metrics",
    "defensive_line":       "Defensive Line",
    "defensive_tendencies": "Defensive Tendencies",
    "coverage_schemes":     "Coverage Schemes",
    "coverage_by_position": "Coverage by Position",
}
# Which side of the ball each table belongs to (for the app's Offense/Defense grouping).
SHARP_CATEGORY = {
    "offense":"offense",
    "offensive_line":"offense",
    "tendencies":"offense",
    "personnel":"offense",
    "pace":"offense",
    "defensive":"defense",
    "defensive_line":"defense",
    "defensive_tendencies":"defense",
    "coverage_schemes":"defense",
    "coverage_by_position":"defense",
}
# Team NICKNAME (as shown in most Sharp stat tables) → our team code.
NICK_TO_CODE = {
    "cardinals":"ARI","falcons":"ATL","ravens":"BAL","bills":"BUF","panthers":"CAR",
    "bears":"CHI","bengals":"CIN","browns":"CLE","cowboys":"DAL","broncos":"DEN",
    "lions":"DET","packers":"GB","texans":"HOU","colts":"IND","jaguars":"JAX",
    "chiefs":"KC","chargers":"LAC","rams":"LAR","raiders":"LV","dolphins":"MIA",
    "vikings":"MIN","patriots":"NE","saints":"NO","giants":"NYG","jets":"NYJ",
    "eagles":"PHI","steelers":"PIT","seahawks":"SEA","49ers":"SF","buccaneers":"TB",
    "titans":"TEN","commanders":"WAS",
}
# Full team name (as shown on the SOS page) → our team code. Also emitted to the app so
# team pages can show "Cincinnati Bengals" instead of "CIN".
FULLNAME_TO_CODE = {
    "arizona cardinals":"ARI","atlanta falcons":"ATL","baltimore ravens":"BAL",
    "buffalo bills":"BUF","carolina panthers":"CAR","chicago bears":"CHI",
    "cincinnati bengals":"CIN","cleveland browns":"CLE","dallas cowboys":"DAL",
    "denver broncos":"DEN","detroit lions":"DET","green bay packers":"GB",
    "houston texans":"HOU","indianapolis colts":"IND","jacksonville jaguars":"JAX",
    "kansas city chiefs":"KC","los angeles chargers":"LAC","los angeles rams":"LAR",
    "las vegas raiders":"LV","miami dolphins":"MIA","minnesota vikings":"MIN",
    "new england patriots":"NE","new orleans saints":"NO","new york giants":"NYG",
    "new york jets":"NYJ","philadelphia eagles":"PHI","pittsburgh steelers":"PIT",
    "seattle seahawks":"SEA","san francisco 49ers":"SF","tampa bay buccaneers":"TB",
    "tennessee titans":"TEN","washington commanders":"WAS",
}
# code → full display name (inverse of the above) for the app.
CODE_TO_FULLNAME = {v: k.title().replace("Ny ","NY ").replace("Lv ","LV ") for k, v in FULLNAME_TO_CODE.items()}
# fix a couple of title-case quirks
CODE_TO_FULLNAME["SF"] = "San Francisco 49ers"
SHARP_SOS_URL = "https://www.sharpfootballanalysis.com/analysis/nfl-strength-of-schedule/"
# nflverse public schedule (plain CSV, stdlib-readable) — used to compute our OWN strength-of-
# schedule ranking from the sum of each team's opponents' Vegas win totals.
NFLDATA_GAMES_URL = "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv"
SCHED_TO_SEED = {"LA": "LAR"}   # nflverse schedule codes that differ from the seed's codes

# Columns where a LOWER value is better (so rank 1 = lowest). Everything else: higher=better.
# Matched by case-insensitive substring against the column header.
SHARP_OFF_LOWER_IS_BETTER = [
    "pressure rate allowed",
    "no blitz pressure rate allowed",
    "rush stuff rate",
    "sec/play",
    "sec/play last 5",
]
# Columns where a HIGHER value is better even though the header might otherwise look defensive.
# These override the lower-is-better rules when both match the same text.
SHARP_OFF_HIGHER_IS_BETTER = [
    "yards before contact per rb rush",
    "time to throw",
    "epa/play",
    "yards/play",
    "yards per play",
    "y/pl last 5",
    "points per drive",
    "explosive play rate",
    "down conversion rate",
    "neutral db rate",
    "neutral db rate last 5",
    "off plays/g",
    "total plays/g",
    "3wr rate",
    "3wr rate last 5",
    "multi te rate",
    "multi rb rate",
    "motion rate",
    "play action rate",
    "airyards/att",
    "shotgun rate",
    "nohuddle rate",
]
# Columns where a LOWER value is better (so rank 1 = lowest). Everything else: higher=better.
# Defensive stats that are "good" when low (e.g. yards/play allowed, points/play allowed, etc.)
SHARP_DEF_LOWER_IS_BETTER = [
    "yards before contact per rb rush",
    "ypt allowed wr",
    "ypt allowed te",
    "ypt allowed rb",
    "ypt allowed outside",
    "ypt allowed slot",
    "yards per play allowed",
    "y/pl last 5",
    "points per drive allowed",
    "explosive play rate allowed",
    "down conversion rate allowed",
]
# Columns where a HIGHER value is better.
# Defensive stats that are "good" when high (e.g. pressure rate, blitz rate, etc.)
SHARP_DEF_HIGHER_IS_BETTER = [
    "pressure rate",
    "no blitz pressure rate",
    "rush stuff rate",
    "blitz rate",
    "light box rate",
    "heavy box rate",
    "sub package rate",
    "man rate",
    "zone rate",
    "middle closed rate",
    "middle open rate",
    "epa/play",
]

def _sharp_off_col_lower_better(col):
    c = col.lower()
    if any(c in k for k in SHARP_OFF_HIGHER_IS_BETTER):
        return False
    return any(k in c for k in SHARP_OFF_LOWER_IS_BETTER)

def _sharp_def_col_lower_better(col):
    c = col.lower()
    if any(c in k for k in SHARP_DEF_HIGHER_IS_BETTER):
        return False
    return any(k in c for k in SHARP_DEF_LOWER_IS_BETTER)

def _parse_sharp_table(html):
    """Parse the first real data <table> on a Sharp page into (headers, rows-of-cells)
    using only stdlib regex — mirrors the user's BeautifulSoup parser without the dep."""
    # Grab the first <table>...</table> (their stat table is the first on the page body).
    m = _re.search(r"<table[^>]*>(.*?)</table>", html, _re.DOTALL | _re.IGNORECASE)
    if not m:
        return [], []
    tbl = m.group(1)
    # Headers: prefer <thead> ths; fall back to first row's th/td.
    headers = []
    thead = _re.search(r"<thead[^>]*>(.*?)</thead>", tbl, _re.DOTALL | _re.IGNORECASE)
    header_src = thead.group(1) if thead else tbl
    for th in _re.findall(r"<th[^>]*>(.*?)</th>", header_src, _re.DOTALL | _re.IGNORECASE):
        headers.append(_strip_tags(th))
    # Body rows
    body = _re.search(r"<tbody[^>]*>(.*?)</tbody>", tbl, _re.DOTALL | _re.IGNORECASE)
    body_src = body.group(1) if body else tbl
    rows = []
    for tr in _re.findall(r"<tr[^>]*>(.*?)</tr>", body_src, _re.DOTALL | _re.IGNORECASE):
        cells = [_strip_tags(td) for td in _re.findall(r"<td[^>]*>(.*?)</td>", tr, _re.DOTALL | _re.IGNORECASE)]
        if cells and (not headers or len(cells) == len(headers)):
            rows.append(cells)
    return headers, rows

def _sharp_cell_num(text):
    """Return a float if the cell is numeric (handles %, commas), else None."""
    t = (text or "").strip().rstrip("%").replace(",", "").strip()
    if t == "":
        return None
    try:
        return float(t)
    except ValueError:
        return None

def _sharp_col_is_rate(col):
    """Columns whose values are percentages — the app appends % at display time.
    We DON'T bake % into the stored number so ranking/sorting stay numeric."""
    c = (col or "").lower()
    return "rate" in c or "%" in c or "share" in c or col.strip().endswith("%")

def _sharp_row_code(name):
    """Map a Sharp table's team cell (nickname OR full name) to our code."""
    n = (name or "").strip().lower()
    return NICK_TO_CODE.get(n) or FULLNAME_TO_CODE.get(n)

def fetch_sharp_table(key, url, refresh):
    """Pull one Sharp page → {columns, title, category, pct_cols, teams:{CODE:{values,ranks}}}."""
    cache_path = os.path.join(CACHE_DIR, "sharp", f"{key}.json")
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    if not refresh and os.path.exists(cache_path):
        print(f"  → sharp {key}: using cache")
        with open(cache_path) as f:
            return json.load(f)
    print(f"  → fetching sharp {key} ...", end="", flush=True)
    try:
        req = request.Request(url, headers=UA)
        with request.urlopen(req, timeout=60) as r:
            html = r.read().decode("utf-8", "replace")
    except Exception as e:
        print(f" FAILED ({type(e).__name__}: {e}) — skipping {key}")
        return None
    headers, rows = _parse_sharp_table(html)
    if not headers or not rows:
        print(" no table found — skipping")
        return None
    # First column is the team name; the rest are stat columns.
    stat_cols = headers[1:]
    pct_cols = [c for c in stat_cols if _sharp_col_is_rate(c)]
    teams = {}
    raw_by_col = {c: [] for c in stat_cols}  # (code, value) for ranking
    for cells in rows:
        code = _sharp_row_code(cells[0])
        if not code:
            continue
        values = {}
        for ci, col in enumerate(stat_cols):
            v = _sharp_cell_num(cells[ci + 1])
            values[col] = v
            if v is not None:
                raw_by_col[col].append((code, v))
        teams[code] = {"values": values, "ranks": {}}
    # Compute 1..32 rank per column (1 = best), respecting per-column direction.
    for col, pairs in raw_by_col.items():
        if SHARP_CATEGORY[key] == "offense":
            lower_better = _sharp_off_col_lower_better(col)
        else:
            lower_better = _sharp_def_col_lower_better(col)
        ordered = sorted(pairs, key=lambda cv: cv[1], reverse=not lower_better)
        for rank, (code, _v) in enumerate(ordered, start=1):
            if code in teams:
                teams[code]["ranks"][col] = rank
    out = {"columns": stat_cols, "title": SHARP_TITLES.get(key, key),
           "category": SHARP_CATEGORY.get(key, "offense"), "pct_cols": pct_cols, "teams": teams}
    print(f" ok ({len(teams)} teams, {len(stat_cols)} cols, {SHARP_CATEGORY.get(key,'offense')})")
    with open(cache_path, "w") as f:
        json.dump(out, f)
    return out

# Sharp pages the autonomous runner cannot scrape: offensive_line gets a table-less variant
# on datacenter IPs (HTTP 200, no <table>) though it works from a residential connection;
# personnel no longer carries a parseable table at all. Treated as frozen snapshots: fetched
# live only on an explicit `--refresh sharp` (or --refresh-all) run, otherwise served from
# cache or carried forward from the previous committed seed. The cron runner passes no
# refresh flags, so it never burns a fetch — or a rejected build — on them.
SHARP_MANUAL_ONLY = {"offensive_line", "personnel"}

def _cached_sharp_table(key):
    cache_path = os.path.join(CACHE_DIR, "sharp", f"{key}.json")
    if os.path.exists(cache_path):
        with open(cache_path) as f:
            return json.load(f)
    return None

def build_sharp(refresh):
    """Build {tableKey: {columns, title, teams:{CODE:{values,ranks}}}} across all pages."""
    sharp = {}
    missing = []
    for key, url in SHARP_URLS.items():
        if key in SHARP_MANUAL_ONLY and not refresh:
            tbl = _cached_sharp_table(key)
            if tbl:
                print(f"  → sharp {key}: manual-only — using cache")
                sharp[key] = tbl
            else:
                missing.append(key)
            continue
        tbl = fetch_sharp_table(key, url, refresh)
        if tbl:
            sharp[key] = tbl
        else:
            missing.append(key)
    # A table the previous seed had that simply vanishes trips the refresher's sharp.*
    # sub-key guard — rejecting the whole rebuild. Carry the previous committed seed's copy
    # forward instead. Deliberately NOT written to the scrape cache, so a table that failed
    # to fetch is retried on the next eligible run and a real scrape replaces the stale
    # copy the moment Sharp serves it again.
    if missing:
        prev = {}
        try:
            with open("seeds/triplecrown_seed.json") as f:
                prev = json.load(f).get("sharp") or {}
        except Exception:
            pass
        for key in missing:
            tbl = prev.get(key)
            if tbl:
                # The committed seed stores tables in the columnarized codec form —
                # decode back to the raw shape or _encode_fantasy would double-encode.
                sharp[key] = _dec_table(tbl)
                why = ("manual-only; re-scrape with --refresh sharp"
                       if key in SHARP_MANUAL_ONLY else "live page had no table")
                print(f"  → sharp {key}: carried forward from the previous seed ({why})")
    if not sharp:
        print("\n  ⚠ WARNING: no Warren Sharp stats fetched — the Advanced Stats tab will be empty.")
    else:
        cols = sum(len(t["columns"]) for t in sharp.values())
        print(f"\n  Sharp advanced stats loaded: {len(sharp)} tables, {cols} total columns")
    return sharp


def _sos_opponent_ranks(win_totals, season, refresh):
    """Our own SOS: sum each team's opponents' Vegas win totals from the real schedule, then rank
    ascending (1 = easiest slate). Returns {CODE:{opp_win_total, opp_games, rank}} or {} on failure.
    Uses the nflverse schedule CSV (stdlib csv reader — no pandas needed)."""
    import csv, io
    cache_path = os.path.join(CACHE_DIR, "sharp", f"schedule_{season}.csv")
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    text = None
    if not refresh and os.path.exists(cache_path):
        with open(cache_path, encoding="utf-8") as f:
            text = f.read()
    if text is None:
        try:
            req = request.Request(NFLDATA_GAMES_URL, headers=UA)
            with request.urlopen(req, timeout=60) as r:
                text = r.read().decode("utf-8", "replace")
            with open(cache_path, "w", encoding="utf-8") as f:
                f.write(text)
        except Exception as e:
            print(f"  (SOS schedule fetch failed: {type(e).__name__}: {e})")
            return {}
    opps = {}
    for row in csv.DictReader(io.StringIO(text)):
        if str(row.get("season")) != str(season) or row.get("game_type") != "REG":
            continue
        h = SCHED_TO_SEED.get(row["home_team"], row["home_team"])
        a = SCHED_TO_SEED.get(row["away_team"], row["away_team"])
        opps.setdefault(h, []).append(a)
        opps.setdefault(a, []).append(h)
    if not opps:
        return {}
    out = {}
    for code, ol in opps.items():
        vals = [win_totals[o] for o in ol if win_totals.get(o) is not None]
        out[code] = {"opp_win_total": round(sum(vals), 1), "opp_games": len(vals)}
    for i, code in enumerate(sorted(out, key=lambda c: out[c]["opp_win_total"])):
        out[code]["rank"] = i + 1
    return out


def build_sos(refresh, season=None):
    """Strength of schedule → {CODE:{rank, win_total, opp_win_total, name}}.
    Vegas win totals come from the scraped table; the RANK is our own calculation = the sum of
    each team's opponents' win totals (rank 1 = easiest). Falls back to the scraped rank only if
    the schedule can't be fetched."""
    season = int(season or DEFAULT_PROJ_SEASON)
    cache_path = os.path.join(CACHE_DIR, "sharp", "sos.json")
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    if not refresh and os.path.exists(cache_path):
        print("  → SOS: using cache")
        with open(cache_path) as f:
            return json.load(f)
    print("  → fetching strength of schedule ...", end="", flush=True)
    try:
        req = request.Request(SHARP_SOS_URL, headers=UA)
        with request.urlopen(req, timeout=60) as r:
            html = r.read().decode("utf-8", "replace")
    except Exception as e:
        print(f" FAILED ({type(e).__name__}: {e})")
        return {}
    headers, rows = _parse_sharp_table(html)
    # Expected headers: ["<SEASON> SOS Ranking", "Team", "<SEASON> Vegas Win Total"]
    out = {}
    for cells in rows:
        if len(cells) < 3:
            continue
        rank = _sharp_cell_num(cells[0])
        code = _sharp_row_code(cells[1])
        win_total = _sharp_cell_num(cells[2])
        if code and rank is not None:
            out[code] = {"rank": int(rank), "win_total": win_total,
                         "name": CODE_TO_FULLNAME.get(code, code)}
    if not out:
        print(" no SOS table found")
        return out
    # Replace the scraped rank with our own opponent-win-total ranking.
    win_totals = {c: out[c]["win_total"] for c in out if out[c].get("win_total") is not None}
    ours = _sos_opponent_ranks(win_totals, season, refresh)
    if ours:
        for c in out:
            if c in ours:
                out[c]["rank"] = ours[c]["rank"]
                out[c]["opp_win_total"] = ours[c]["opp_win_total"]
                out[c]["opp_games"] = ours[c]["opp_games"]
        print(f" ok ({len(out)} teams, own opponent-win-total ranking)")
    else:
        print(f" ok ({len(out)} teams, scraped ranking — schedule unavailable)")
    with open(cache_path, "w") as f:
        json.dump(out, f)
    return out


# ── NFL coordinators (Wikipedia) + head-coach playcaller list ────────────────────
# Wikipedia lists current OCs/DCs with a "Previous coaching position" column that names
# the coach's PRIOR team and role — the key to the app's Coordinators tab. When a team has
# a brand-new (Since == projection season) coordinator who came from ANOTHER NFL team, the
# app can carry that former team's tendencies/personnel over as a forecast. When the
# coordinator has been in place since a PRIOR year (or was promoted internally), last
# season's stats already apply, so we just surface the name.
#
# Quirk: the coordinator NAME renders blank in the table cell (it's a stub link), but each
# row has a citation whose text contains the name ("Ravens Hire Declan Doyle as Offensive
# Coordinator"). Citations appear in row order, so we pair them up.
WIKI_OC_TITLE = "List_of_current_NFL_offensive_coordinators"
WIKI_DC_TITLE = "List_of_current_NFL_defensive_coordinators"
# MediaWiki parse API → rendered HTML of the page. The coordinators table is a standard
# <table class="wikitable"> whose cells (Team | Coordinator | Since | Previous position)
# contain the actual text — far more reliable than pulling raw wikitext or citations.
WIKI_API = ("https://en.wikipedia.org/w/api.php?action=parse&page={title}"
            "&prop=text&format=json&formatversion=2&redirects=1")

# Curated prior jobs for NEW head coaches. Wikipedia's HC table no longer carries a
# previous-position column and no free feed does, so this is the ONE sanctioned source for
# where a new head coach came from — a guess here stamps a job the coach never held onto the
# scheme carryover (that is how Mike McCarthy once shipped as a former Vikings HC).
# Module level, beside HC_PLAYCALLERS, so tests can see it: these two tables go stale every
# February and the refresh opens an issue when they do.
HC_PRIOR_JOBS = {
    "Mike McCarthy": ("DAL", "head coach", "2020–2024"),
    # The 2026 cycle — ten head-coach changes, tied for the most in an offseason. Each
    # prior job is the role held IMMEDIATELY before, sourced by hand (see the note above:
    # no feed carries this, and a guess here stamps a job the coach never held onto the
    # scheme carryover).
    "Jeff Hafley":     ("GB",  "defensive coordinator", "2024–2025"),
    "Jesse Minter":    ("LAC", "defensive coordinator", "2024–2025"),
    "Joe Brady":       ("BUF", "offensive coordinator", "2023–2025"),
    "John Harbaugh":   ("BAL", "head coach",            "2008–2025"),
    "Kevin Stefanski": ("CLE", "head coach",            "2020–2025"),
    "Klint Kubiak":    ("SEA", "offensive coordinator", "2025"),
    "Mike LaFleur":    ("LAR", "offensive coordinator", "2023–2025"),
    "Robert Saleh":    ("SF",  "defensive coordinator", "2025"),
    "Todd Monken":     ("BAL", "offensive coordinator", "2023–2025"),
}

# Head coaches who are their team's primary offensive playcaller. When true, the app notes
# that the OC is less pivotal (the HC drives the scheme). Maintained by hand each season.
# (Requested design: a short, clearly-labeled, editable list — accurate over heuristics.)
HC_PLAYCALLERS = {
    "CIN": "Zac Taylor", "LAR": "Sean McVay", "SF": "Kyle Shanahan", "BUF": "Joe Brady",
    "GB": "Matt LaFleur",
    "LV": "Klint Kubiak", "NO": "Kellen Moore", "DEN": "Sean Payton",
    "ARI": "Mike LaFleur", "MIN": "Kevin O'Connell", "KC": "Andy Reid", 
    "PIT": "Mike McCarthy", 
    "JAX": "Liam Coen", "CHI": "Ben Johnson",
    "IND": "Shane Steichen", "CLE": "Todd Monken", "CAR": "Dave Canales", "ATL": "Kevin Stefanski"
    
    # NOTE: verify/adjust each offseason — playcalling duties shift year to year.
}

def _norm_team_name_to_code(text):
    """Find an NFL team in free text and return its code (checks full names first, then
    nicknames). Returns (code, matched_full_name) or (None, None)."""
    t = (text or "").lower()
    for full, code in FULLNAME_TO_CODE.items():
        if full in t:
            return code, full
    for nick, code in NICK_TO_CODE.items():
        # word-ish boundary so "rams" doesn't match inside other words
        if _re.search(r"\b" + _re.escape(nick) + r"\b", t):
            return code, nick
    return None, None

def _parse_prev_position(prev_text):
    """From e.g. 'Chicago Bears offensive coordinator (2024)' or 'Miami Dolphins head
    coach (2021–2024)' extract (prev_code, role_label, years). Role is normalized to one
    of: head coach / offensive coordinator / defensive coordinator / <verbatim>."""
    if not prev_text:
        return {"prev_code": None, "prev_team_name": None, "role": None, "years": None}
    code, matched = _norm_team_name_to_code(prev_text)
    low = prev_text.lower()
    # Strip the team name and trailing (years) so we're classifying just the role phrase.
    role_txt = prev_text
    if matched:
        role_txt = _re.sub(_re.escape(matched), "", role_txt, flags=_re.IGNORECASE).strip()
    role_txt = _re.sub(r"\s*\([^)]*\)\s*$", "", role_txt).strip()
    role_txt = _re.sub(r"\s+", " ", role_txt).strip(" ,-–—")
    rl = role_txt.lower()
    # Qualified titles must win over the bare title (e.g. "assistant head coach" must NOT be
    # collapsed to "head coach"; "interim head coach", "co-offensive coordinator" preserved).
    QUALIFIERS = ("assistant", "interim", "associate", "co-", "co ", "passing game",
                  "run game", "senior", "acting")
    has_qualifier = any(q in rl for q in QUALIFIERS)
    if has_qualifier:
        # Keep the coach's actual descriptive title verbatim (cleaned).
        role = role_txt
    elif "head coach" in rl:
        role = "head coach"
    elif "offensive coordinator" in rl:
        role = "offensive coordinator"
    elif "defensive coordinator" in rl:
        role = "defensive coordinator"
    else:
        role = role_txt or None
    ym = _re.search(r"\(([^)]*)\)\s*$", prev_text)
    years = ym.group(1) if ym else None
    return {"prev_code": code, "prev_team_name": (CODE_TO_FULLNAME.get(code) if code else None),
            "role": role, "years": years}

def _extract_coord_names_from_citations(raw):
    """Pull coordinator names from citation text in row order. Patterns like
    'name X as (offensive|defensive) coordinator', 'Hire X as', 'promote X to', etc."""
    names = []
    # Citations live after the table; capture quoted headlines and dig names out.
    for m in _re.finditer(r'"([^"]{6,160})"', raw):
        head = m.group(1)
        hl = head.lower()
        if "coordinator" not in hl:
            continue
        # A capitalized 2–3 word name, following a hire/name/promote verb OR preceding a
        # role phrase. Two passes: verb-led, then role-trailing.
        name = None
        pat = _re.search(r"(?i:name[sd]?|hire[sd]?|promote[sd]?|add[sd]?|sign[sd]?|"
                         r"agree to terms with|hiring|expected to hire)\s+"
                         r"([A-Z][A-Za-z.'’-]+(?:\s+[A-Z][A-Za-z.'’-]+){1,2})", head)
        if pat:
            name = pat.group(1).strip()
        else:
            # e.g. "... Phillips as new O-coordinator" — grab the capitalized run before
            # 'as' or before 'offensive/defensive coordinator'.
            pat2 = _re.search(r"([A-Z][A-Za-z.'’-]+(?:\s+[A-Z][A-Za-z.'’-]+){1,2})\s+"
                              r"(?i:as\b|offensive coordinator|defensive coordinator)", head)
            if pat2:
                name = pat2.group(1).strip()
        # Trim a leading team word or stray verb that sometimes gets captured
        # (e.g. "Chargers Name X", "Hire X").
        if name:
            _VERBS={"hire","hires","hired","name","names","named","promote","promotes",
                    "promoted","add","adds","added","sign","signs","signed","hiring"}
            toks=name.split()
            while len(toks)>=3 and (toks[0].lower() in NICK_TO_CODE or toks[0].lower() in _VERBS):
                toks=toks[1:]
            # also handle a single leading verb leaving exactly a 2-word name
            if len(toks)>=3 and toks[0].lower() in _VERBS:
                toks=toks[1:]
            # strip trailing role words the capitalized run may have swept up
            _TAIL={"offensive","defensive","coordinator","coach","as","new","interim"}
            while len(toks)>=3 and toks[-1].lower() in _TAIL:
                toks=toks[:-1]
            name=" ".join(toks)
        names.append(name)
    return names

def _fetch_wiki_html(title, refresh, label):
    """Fetch a page's rendered HTML via the MediaWiki parse API and return (table_html, full_html).
    The parse API returns JSON: {parse:{text:"<...rendered html...>"}}."""
    cache_path = os.path.join(CACHE_DIR, "coordinators", f"{title}.html")
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    if not refresh and os.path.exists(cache_path):
        print(f"  → {label}: using cache")
        with open(cache_path, encoding="utf-8") as f:
            return f.read()
    api_url = WIKI_API.format(title=title)
    print(f"  → fetching {label} (MediaWiki API) ...", end="", flush=True)
    try:
        req = request.Request(api_url, headers=UA)
        with request.urlopen(req, timeout=60) as r:
            payload = json.loads(r.read().decode("utf-8", "replace"))
        html = payload.get("parse", {}).get("text", "")
        if isinstance(html, dict):   # older formatversion returns {"*": "..."}
            html = html.get("*", "")
        print(" ok")
        with open(cache_path, "w", encoding="utf-8") as f:
            f.write(html)
        return html
    except Exception as e:
        print(f" FAILED ({type(e).__name__}: {e})")
        return None

def _parse_wikitable(html):
    """Parse Wikipedia's coordinator wikitables into (headers, rows). Handles the fact that
    these pages have TWO data tables — one for the AFC and one for the NFC — by reading ALL
    tables whose opening tag mentions "wikitable" and concatenating their rows. Also (a) skips
    infobox/navbox tables that appear first, and (b) reads BOTH <th> and <td> cells per row,
    since Wikipedia renders the leading Team column as a <th> that a td-only parser would drop."""
    if not html:
        return [], []
    # Collect the inner HTML of every wikitable on the page (AFC table, NFC table, ...).
    wikitables = []
    for m in _re.finditer(r"<table\b([^>]*)>(.*?)</table>", html, _re.DOTALL | _re.IGNORECASE):
        attrs, inner = m.group(1), m.group(2)
        if "wikitable" in attrs.lower():
            wikitables.append(inner)
    if not wikitables:
        # Fall back to the largest table on the page (most likely the data table).
        tables = _re.findall(r"<table\b[^>]*>(.*?)</table>", html, _re.DOTALL | _re.IGNORECASE)
        if not tables:
            return [], []
        wikitables = [max(tables, key=len)]
    headers = []
    rows = []
    for tbl in wikitables:
        for tr in _re.findall(r"<tr\b[^>]*>(.*?)</tr>", tbl, _re.DOTALL | _re.IGNORECASE):
            # Read cells in document order, whether th or td.
            cells = [_strip_tags(c) for c in _re.findall(r"<t[hd]\b[^>]*>(.*?)</t[hd]>", tr, _re.DOTALL | _re.IGNORECASE)]
            if not cells:
                continue
            # A header row is all-<th> with no <td>. Capture the first as the column headers;
            # any later header rows (e.g. the NFC table repeats them) are skipped, not treated
            # as data.
            is_header_row = bool(_re.search(r"<th\b", tr, _re.IGNORECASE)) and not _re.search(r"<td\b", tr, _re.IGNORECASE)
            if is_header_row:
                if not headers:
                    headers = cells
                continue
            rows.append(cells)
    return headers, rows

def _parse_coordinator_page(html, side, proj_season):
    """Parse a coordinators page's rendered HTML into {CODE: {name, since, prev_*, ...}}.
    Reads the wikitable (Team | Coordinator | Since | Previous coaching position). The
    Coordinator cell holds the name directly in the API HTML."""
    if not html:
        return {}
    headers, rows = _parse_wikitable(html)
    # Fallback name source if a Coordinator cell is ever blank.
    cite_names = _extract_coord_names_from_citations(html)
    # Locate columns by header text when possible (robust to column reordering); else assume
    # the canonical order Team | Coordinator | Since | Previous.
    def col_idx(*names):
        for i, h in enumerate(headers):
            hl = (h or "").lower()
            if any(n in hl for n in names):
                return i
        return None
    i_team = col_idx("team")
    i_name = col_idx("coordinator", "name")
    i_since = col_idx("since", "tenure", "hired")
    i_prev = col_idx("previous", "prior", "former")
    out = {}
    row_i = 0
    for cells in rows:
        if len(cells) < 3:
            continue
        team_cell = cells[i_team] if i_team is not None and i_team < len(cells) else cells[0]
        name_cell = cells[i_name] if i_name is not None and i_name < len(cells) else (cells[1] if len(cells) > 1 else "")
        since_cell = cells[i_since] if i_since is not None and i_since < len(cells) else (cells[2] if len(cells) > 2 else "")
        prev_cell = cells[i_prev] if i_prev is not None and i_prev < len(cells) else (cells[3] if len(cells) > 3 else "")
        code, _m = _norm_team_name_to_code(team_cell)
        if not code:
            continue
        ym = _re.search(r"(20\d{2})", since_cell or "")
        since = int(ym.group(1)) if ym else None
        nm = (name_cell or "").strip() or None
        if not nm and row_i < len(cite_names):
            nm = cite_names[row_i]
        row_i += 1
        prev = _parse_prev_position(prev_cell)
        is_new = (since == proj_season)
        internal = (prev.get("prev_code") == code)
        carryover = (not is_new) or internal
        out[code] = {
            "name": nm, "since": since, "side": side,
            "prev_code": prev["prev_code"], "prev_team_name": prev["prev_team_name"],
            "prev_role": prev["role"], "prev_years": prev["years"],
            "is_new": is_new, "internal": internal, "carryover": carryover,
        }
    return out


def _parse_head_coach_page(html, proj_season):
    """Parse Wikipedia's current-head-coaches table into {CODE:{name,since,is_new}}.

    The HC table layout changed and no longer exposes a reliable "previous coaching
    position" column. We therefore parse only stable fields (team, coach, hired/since)
    here, and let `build_head_coach_history` enrich previous-team metadata via fallback
    sources when possible.
    """
    if not html:
        return {}
    headers, rows = _parse_wikitable(html)

    def col_idx(*names):
        for i, h in enumerate(headers):
            hl = (h or "").lower()
            if any(n in hl for n in names):
                return i
        return None

    i_team = col_idx("team")
    i_name = col_idx("coach", "head coach", "name")
    i_since = col_idx("hired", "since", "tenure")

    out = {}
    for cells in rows:
        if len(cells) < 3:
            continue
        team_cell = cells[i_team] if i_team is not None and i_team < len(cells) else cells[0]
        name_cell = cells[i_name] if i_name is not None and i_name < len(cells) else (cells[1] if len(cells) > 1 else "")
        since_cell = cells[i_since] if i_since is not None and i_since < len(cells) else (cells[2] if len(cells) > 2 else "")

        code, _m = _norm_team_name_to_code(team_cell)
        if not code:
            continue
        nm = (name_cell or "").strip() or None
        ym = _re.search(r"(20\d{2})", since_cell or "")
        since = int(ym.group(1)) if ym else None
        out[code] = {
            "name": nm,
            "since": since,
            "is_new": (since == proj_season),
        }
    return out

def build_coordinators(proj_season, refresh):
    """Build {CODE: {offense:{...}, defense:{...}}} from Wikipedia's OC/DC lists."""
    oc_html = _fetch_wiki_html(WIKI_OC_TITLE, refresh, "offensive coordinators (Wikipedia)")
    dc_html = _fetch_wiki_html(WIKI_DC_TITLE, refresh, "defensive coordinators (Wikipedia)")
    oc = _parse_coordinator_page(oc_html, "offense", proj_season)
    dc = _parse_coordinator_page(dc_html, "defense", proj_season)
    coords = {}
    for code in set(list(oc.keys()) + list(dc.keys())):
        coords[code] = {}
        if code in oc: coords[code]["offense"] = oc[code]
        if code in dc: coords[code]["defense"] = dc[code]
    if not coords:
        print("\n  ⚠ WARNING: no coordinator data parsed from Wikipedia — the Coordinators")
        print("    tab will be hidden. (No internet, page layout changed, or parse miss.)")
    else:
        n_new = sum(1 for c in coords.values()
                    for s in ("offense","defense") if c.get(s,{}).get("is_new") and not c.get(s,{}).get("internal"))
        print(f"\n  Coordinators loaded: {len(coords)} teams "
              f"({n_new} brand-new from another team → get a carryover Coordinators tab)")
    return coords


WIKI_HC_TITLE = "List_of_current_NFL_head_coaches"

def build_head_coach_history(proj_season, refresh, coordinators=None):
    """Pull Wikipedia's current-head-coaches table → {CODE: {name, since, prev_code,
    prev_team_name, prev_role, prev_years, is_new}}. This reuses the same table/row parser
    as the coordinator pages (Team | Coach | Since | Previous position). It exists so that
    when a team's HEAD COACH is the primary playcaller (per HC_PLAYCALLERS) AND is new for
    the projection season, the app can carry over the HC's FORMER team's offensive scheme —
    because with a playcalling HC the scheme travels with the coach, not the coordinator."""
    hc_html = _fetch_wiki_html(WIKI_HC_TITLE, refresh, "head coaches (Wikipedia)")
    # Curated prior jobs for NEW head coaches — Wikipedia's HC table no longer carries a
    # previous-position column and no free feed does. Verified by hand; names must match
    # the wiki table exactly. A coach absent here simply shows no former-team line.
    return out


def _parse_head_coach_page(html, proj_season):
    """Parse Wikipedia's current-head-coaches table into {CODE:{name,since,is_new}}.

    The HC table layout changed and no longer exposes a reliable "previous coaching
    position" column. We therefore parse only stable fields (team, coach, hired/since)
    here, and let `build_head_coach_history` enrich previous-team metadata via fallback
    sources when possible.
    """
    if not html:
        return {}
    headers, rows = _parse_wikitable(html)

    def col_idx(*names):
        for i, h in enumerate(headers):
            hl = (h or "").lower()
            if any(n in hl for n in names):
                return i
        return None

    i_team = col_idx("team")
    i_name = col_idx("coach", "head coach", "name")
    i_since = col_idx("hired", "since", "tenure")

    out = {}
    for cells in rows:
        if len(cells) < 3:
            continue
        team_cell = cells[i_team] if i_team is not None and i_team < len(cells) else cells[0]
        name_cell = cells[i_name] if i_name is not None and i_name < len(cells) else (cells[1] if len(cells) > 1 else "")
        since_cell = cells[i_since] if i_since is not None and i_since < len(cells) else (cells[2] if len(cells) > 2 else "")

        code, _m = _norm_team_name_to_code(team_cell)
        if not code:
            continue
        nm = (name_cell or "").strip() or None
        ym = _re.search(r"(20\d{2})", since_cell or "")
        since = int(ym.group(1)) if ym else None
        out[code] = {
            "name": nm,
            "since": since,
            "is_new": (since == proj_season),
        }
    return out

def build_coordinators(proj_season, refresh):
    """Build {CODE: {offense:{...}, defense:{...}}} from Wikipedia's OC/DC lists."""
    oc_html = _fetch_wiki_html(WIKI_OC_TITLE, refresh, "offensive coordinators (Wikipedia)")
    dc_html = _fetch_wiki_html(WIKI_DC_TITLE, refresh, "defensive coordinators (Wikipedia)")
    oc = _parse_coordinator_page(oc_html, "offense", proj_season)
    dc = _parse_coordinator_page(dc_html, "defense", proj_season)
    coords = {}
    for code in set(list(oc.keys()) + list(dc.keys())):
        coords[code] = {}
        if code in oc: coords[code]["offense"] = oc[code]
        if code in dc: coords[code]["defense"] = dc[code]
    if not coords:
        print("\n  ⚠ WARNING: no coordinator data parsed from Wikipedia — the Coordinators")
        print("    tab will be hidden. (No internet, page layout changed, or parse miss.)")
    else:
        n_new = sum(1 for c in coords.values()
                    for s in ("offense","defense") if c.get(s,{}).get("is_new") and not c.get(s,{}).get("internal"))
        print(f"\n  Coordinators loaded: {len(coords)} teams "
              f"({n_new} brand-new from another team → get a carryover Coordinators tab)")
    return coords


WIKI_HC_TITLE = "List_of_current_NFL_head_coaches"

def build_head_coach_history(proj_season, refresh, coordinators=None):
    """Pull Wikipedia's current-head-coaches table → {CODE: {name, since, prev_code,
    prev_team_name, prev_role, prev_years, is_new}}. This reuses the same table/row parser
    as the coordinator pages (Team | Coach | Since | Previous position). It exists so that
    when a team's HEAD COACH is the primary playcaller (per HC_PLAYCALLERS) AND is new for
    the projection season, the app can carry over the HC's FORMER team's offensive scheme —
    because with a playcalling HC the scheme travels with the coach, not the coordinator."""
    hc_html = _fetch_wiki_html(WIKI_HC_TITLE, refresh, "head coaches (Wikipedia)")
    # Curated prior jobs for NEW head coaches — Wikipedia's HC table no longer carries a
    # previous-position column and no free feed does. Verified by hand; names must match
    # the wiki table exactly. A coach absent here simply shows no former-team line.
    hc = _parse_head_coach_page(hc_html, proj_season)
    # The two hand-maintained tables go stale every February. Say so in the build log, where
    # the refresh workflow reads it and opens an issue (a ⚠ … is stale line, like the OL
    # grades' anchors): new head coaches with no former-role line, and playcaller entries
    # naming a coach who no longer heads that team.
    try:
        missing = sorted({str(d.get("name") or "").strip() for d in hc.values()
                          if d.get("is_new") and str(d.get("name") or "").strip() not in HC_PRIOR_JOBS})
        if missing:
            print(f"  ⚠ HC_PRIOR_JOBS is stale: no former-role line for new head coach(es) {', '.join(missing)} — add them in build_seed.py", file=sys.stderr)
        gone = sorted(f"{code} ({HC_PLAYCALLERS[code]} → {str((hc.get(code) or {}).get('name') or '?')})"
                      for code in HC_PLAYCALLERS if code in hc and str((hc[code] or {}).get("name") or "").strip()
                      and str(hc[code].get("name")).strip() != HC_PLAYCALLERS[code])
        if gone:
            print(f"  ⚠ HC_PLAYCALLERS is stale: {', '.join(gone)} — the listed playcaller no longer heads the team; verify in build_seed.py", file=sys.stderr)
    except Exception:
        pass

    # NOTE: Wikipedia's HC table no longer provides a stable previous-position column.
    # We keep previous-team fields nullable and fill best-effort fallbacks for new
    # playcaller HCs from that team's new OC carryover metadata when available.
    out = {}
    for code, d in hc.items():
        prev_code = None
        prev_team_name = None
        prev_role = None
        prev_years = None

        # No scraping fallback, ever. The old "borrow the new OC's former team" guess
        # stamped the OC's résumé onto the HC as 'head coach' — inventing jobs coaches
        # never held (Mike McCarthy shipped as a former Vikings HC). Unknown stays null.
        # HC_PRIOR_JOBS (module level, beside HC_PLAYCALLERS) is the one sanctioned source:
        # a hand-maintained table of REAL prior jobs for new head coaches.
        prior = HC_PRIOR_JOBS.get(str(d.get("name") or "").strip()) if d.get("is_new") else None
        if prior:
            prev_code, prev_role, prev_years = prior
            prev_team_name = CODE_TO_FULLNAME.get(prev_code)

        out[code] = {
            "name": d.get("name"), "since": d.get("since"),
            "prev_code": prev_code, "prev_team_name": prev_team_name,
            "prev_role": prev_role, "prev_years": prev_years,
            "is_new": d.get("is_new"),
        }
    if out:
        n_new_from = sum(1 for d in out.values() if d.get("is_new") and d.get("prev_code") and d["prev_code"] != None)
        print(f"  Head-coach history loaded: {len(out)} coaches ({n_new_from} new this season with a former team)")
    else:
        print("\n  ⚠ WARNING: no head-coach history parsed from Wikipedia — playcaller-HC")
        print("    scheme carryover will fall back to the coordinator's former team.")
    return out


# ── New Additions (nflverse: free agency, draft, trades) ─────────────────────────
# Offseason roster movement for the Roster Changes tab: who a team signed, drafted, traded
# for, and lost. Emits exactly the shape the tab has always consumed —
#   {CODE: {free_agents:[…], draft:[…], trades:[…], free_agents_lost:[…]}}
# — so nothing in the UI changes.
#
# WHY NOT SPOTRAC ANY MORE
#   Spotrac answers 403 to datacenter IPs (a CloudFront WAF), which meant this block could
#   only ever be refreshed from a personal machine and could never join the scheduled
#   refresh. Worse, a blocked fetch returned nothing, and "nothing" silently empties the tab.
#   nflverse publishes the same movement as plain CSV with no bot protection, so this now
#   rebuilds anywhere — including CI.
#
# HOW MOVEMENT IS DERIVED
#   Two season rosters, diffed, then classified:
#     absent last season   → drafted if they appear in this year's draft class, else a
#                            street/undrafted free agent
#     different team       → a trade if nflverse's trades feed lists them, else free agency
#     gone from their team → a loss, recorded against the team they left
#
#   Rosters are joined on gsis_id (a stable league id), never on name, so "Kenneth Walker III"
#   vs "Kenneth Walker" cannot split one player into a departure plus an arrival. Trades join
#   on pfr_id for the same reason.
#
# WHERE THE CONTRACT NUMBERS COME FROM
#   nflverse's movement feeds carry no money. Rather than add a dependency for it, the terms
#   are read from the OverTheCap block this build ALREADY fetches, which matches Spotrac's
#   figures exactly — verified against 496 of the 547 signings in the previous seed:
#     TOTAL ← otc.total     AAV ← otc.apy     TERM ← otc.fa − season
#   A player OTC does not list (typically a minimum-salary signing) comes through with the
#   movement recorded and the money blank, which is how the tab already renders a gap.
NFLVERSE_ROSTER_URL = "https://github.com/nflverse/nflverse-data/releases/download/rosters/roster_{season}.csv"
NFLVERSE_DRAFT_URL  = "https://github.com/nflverse/nflverse-data/releases/download/draft_picks/draft_picks.csv"
NFLVERSE_TRADES_URL = "https://github.com/nflverse/nflverse-data/releases/download/trades/trades.csv"

# nflverse is not internally consistent about team codes: the roster feed uses AZ/LA while
# the draft feed uses Pro-Football-Reference's three-letter codes (GNB, KAN, LVR…). Both are
# normalised here — a missing entry silently drops that team's rows, which is how 55 of the
# 257 2026 draft picks went missing the first time this ran.
NFLVERSE_TEAM_FIX = {
    "AZ": "ARI", "LA": "LAR",                                    # roster + trades feeds
    "GNB": "GB", "KAN": "KC", "LVR": "LV", "NOR": "NO",          # draft feed (PFR codes)
    "NWE": "NE", "SFO": "SF", "TAM": "TB", "CRD": "ARI",
    "RAM": "LAR", "RAI": "LV", "SDG": "LAC", "OTI": "TEN",
    "HTX": "HOU", "CLT": "IND", "RAV": "BAL",
}


def _nv_team(code):
    c = (code or "").strip().upper()
    return NFLVERSE_TEAM_FIX.get(c, c)


def _nv_csv(url, label, cache_name, refresh):
    """Download an nflverse CSV → list of dicts, cached like every other source here."""
    import csv as _csv
    cache_path = os.path.join(CACHE_DIR, "nflverse_moves", cache_name)
    os.makedirs(os.path.dirname(cache_path), exist_ok=True)
    if not refresh and os.path.exists(cache_path):
        print(f"  → {label}: using cache")
        with open(cache_path, newline="", encoding="utf-8") as f:
            return list(_csv.DictReader(f))
    print(f"  → fetching {label} ...", end="", flush=True)
    try:
        req = request.Request(url, headers=UA)
        with request.urlopen(req, timeout=120) as r:
            text = r.read().decode("utf-8", "replace")
    except Exception as e:
        print(f" FAILED ({type(e).__name__})")
        return []
    with open(cache_path, "w", newline="", encoding="utf-8") as f:
        f.write(text)
    rows = list(_csv.DictReader(text.splitlines()))
    print(f" ok ({len(rows)} rows)")
    return rows


def _otc_terms(contracts, name, season):
    """Contract TERM/TOTAL/AAV for a player, from the OverTheCap block already in the build.

    Returns (years, value_m, aav_m) with None for anything OTC does not have. `years` is
    derived as (free-agency year − this season): a deal signed this offseason runs until the
    player next hits free agency, which is exactly the term Spotrac used to print.
    """
    if not contracts:
        return None, None, None
    rec = contracts.get(_norm_name(name))
    if not rec:
        return None, None, None
    total = rec.get("total")
    apy = rec.get("apy")
    fa = rec.get("fa")
    years = None
    if isinstance(fa, int) and fa > season:
        years = fa - season
    return (years,
            round(total / 1e6, 2) if isinstance(total, (int, float)) and total else None,
            round(apy / 1e6, 2) if isinstance(apy, (int, float)) and apy else None)


def _nv_trade_details(trades, season):
    """Per traded player: (from_team, to_team, human-readable detail).

    nflverse splits one trade across several rows sharing a trade_id — a row per player and a
    row per pick. Regrouping by trade_id lets us rebuild the sentence the tab used to show
    ("Traded to X from Y for a 2026 1st round pick"), which no single row contains.
    """
    by_id = {}
    for r in trades:
        if str(r.get("season")) != str(season):
            continue
        by_id.setdefault(r.get("trade_id"), []).append(r)

    def describe(rows, exclude_pfr):
        bits = []
        for r in rows:
            if r.get("pfr_name") and r.get("pfr_id") != exclude_pfr:
                bits.append(r["pfr_name"])
            elif r.get("pick_round"):
                rd = r.get("pick_round")
                yr = r.get("pick_season") or ""
                num = f" (#{r['pick_number']})" if r.get("pick_number") else ""
                sfx = {"1": "st", "2": "nd", "3": "rd"}.get(str(rd), "th")
                bits.append(f"a {yr} {rd}{sfx} round pick{num}".strip())
        return bits

    out = {}
    for tid, rows in by_id.items():
        for r in rows:
            pid = r.get("pfr_id")
            if not pid or not r.get("pfr_name"):
                continue
            gave, recv = _nv_team(r.get("gave")), _nv_team(r.get("received"))
            others = describe(rows, pid)
            detail = f"Traded to {recv} from {gave}"
            if others:
                detail += " for " + ", ".join(others[:4])
            out[pid] = (gave, recv, detail)
    return out


def _load_moves_baseline(year):
    """The frozen Spotrac capture, or None.

    This exists to survive one specific failure: an upstream feed that is correct but behind.
    It is a fallback, never a source — nothing here is ever re-scraped, and every row it
    supplies is superseded the moment nflverse publishes the same deal.
    """
    path = os.path.join("seeds", "roster_moves_baseline.json")
    if not os.path.exists(path):
        return None
    try:
        with open(path) as f:
            data = json.load(f)
    except Exception:
        return None
    if str(data.get("season")) != str(year):
        # A baseline from another season describes moves that are now history; using it would
        # put last year's arrivals in this year's tab.
        return None
    return data.get("teams") or None


def build_additions(year, refresh, contracts=None):
    """Build {CODE: {free_agents, draft, trades, free_agents_lost}} from nflverse feeds."""
    print("  Deriving offseason roster changes from nflverse ...")
    cur = _nv_csv(NFLVERSE_ROSTER_URL.format(season=year), f"roster {year}", f"roster_{year}.csv", refresh)
    prev = _nv_csv(NFLVERSE_ROSTER_URL.format(season=year - 1), f"roster {year - 1}", f"roster_{year - 1}.csv", refresh)
    if not cur or not prev:
        print("\n  ⚠ WARNING: nflverse rosters unavailable — the Roster Changes tab will be hidden.")
        return {}
    draft_rows = _nv_csv(NFLVERSE_DRAFT_URL, "draft picks", "draft_picks.csv", refresh)
    trade_rows = _nv_csv(NFLVERSE_TRADES_URL, "trades", "trades.csv", refresh)

    def index(rows):
        d = {}
        for r in rows:
            k = r.get("gsis_id") or r.get("pfr_id") or r.get("full_name")
            if k:
                d[k] = r
        return d

    now, before = index(cur), index(prev)
    traded = _nv_trade_details(trade_rows, year)

    additions = {code: {"free_agents": [], "draft": [], "trades": [], "free_agents_lost": []}
                 for code in TEAMS}

    def signing(rec, kind):
        name, pos = rec.get("full_name"), rec.get("position") or ""
        yrs, val, aav = _otc_terms(contracts, name, year)
        return {"player": name, "pos": pos, "years": yrs, "value_m": val, "aav_m": aav, "kind": kind}

    # ── Draft ────────────────────────────────────────────────────────────────
    # Taken straight from the draft feed rather than inferred from a roster, because a pick
    # who was cut, stashed on IR or sent to the practice squad never appears on the 53 — and
    # is still that team's draft pick. (Note: draft_picks carries a gsis_id, but for the
    # current class it does not match the roster's, so the two are joined on name.)
    drafted_names = set()
    for r in draft_rows:
        if str(r.get("season")) != str(year):
            continue
        team = _nv_team(r.get("team"))
        name = r.get("pfr_player_name")
        if not name or team not in additions:
            continue
        drafted_names.add(name)
        yrs, val, aav = _otc_terms(contracts, name, year)
        additions[team]["draft"].append({
            "player": name, "pos": r.get("position") or "",
            "years": yrs, "value_m": val, "aav_m": aav, "kind": "draft",
        })

    # ── Signings, trades and losses ──────────────────────────────────────────
    # Only VETERAN movement counts as free agency. An undrafted rookie is a roster addition
    # but not a signing anyone means when they say "who did we sign", and including them
    # would swamp the tab — the 2026 class alone is ~450 undrafted arrivals against ~500 real
    # veteran signings.
    for key, rec in now.items():
        team = _nv_team(rec.get("team"))
        if team not in additions:
            continue
        name = rec.get("full_name")
        rookie = str(rec.get("entry_year") or rec.get("rookie_year") or "") == str(year)
        was = before.get(key)

        if was is None:
            if rookie:
                continue                              # drafted (already listed) or UDFA
            additions[team]["free_agents"].append(signing(rec, "free_agent"))
            continue

        old_team = _nv_team(was.get("team"))
        if old_team == team:
            continue                                  # stayed put — not a move

        tr = traded.get(rec.get("pfr_id"))
        if tr:
            gave, recv, detail = tr
            _, _, aav = _otc_terms(contracts, name, year)
            row = {
                "player": name, "pos": rec.get("position") or "",
                # nflverse carries no cap figure; a player's average annual value is the
                # closest honest stand-in for "cap acquired" and is what the column means.
                "cap_m": aav, "detail": detail,
            }
            # A trade belongs to BOTH teams' tabs — the side that acquired the player and the
            # side that gave him up. That is how the tab has always read (Spotrac listed each
            # deal under both clubs), and emitting only the receiving side would have quietly
            # dropped every outgoing trade from a team's page.
            for side in {recv, gave}:
                if side in additions and not any(
                        (r.get("player") or "").lower() == (name or "").lower()
                        for r in additions[side]["trades"]):
                    additions[side]["trades"].append(dict(row))
        else:
            additions[team]["free_agents"].append(signing(rec, "free_agent"))

        if old_team in additions:
            yrs, val, aav = _otc_terms(contracts, name, year)
            additions[old_team]["free_agents_lost"].append({
                "player": name, "pos": rec.get("position") or "", "to_team": team,
                "years": yrs, "value_m": val, "aav_m": aav,
            })

    # ── Backfill from the frozen Spotrac baseline ────────────────────────────
    # nflverse's trades feed lags. At the time of the switch it carried 23 of the 39 trades
    # Spotrac had, and the gap was not random — it was everything after the feed's last
    # publish. A Bengals fan should not lose the Dexter Lawrence deal because an upstream
    # CSV has not been regenerated.
    #
    # So the last good Spotrac capture is frozen in seeds/roster_moves_baseline.json and used
    # to fill ONLY the trades nflverse has not published. Matching is by player name within a
    # team, so once nflverse does publish a trade its version wins and the baseline row is
    # dropped — no duplicates, and the baseline quietly retires itself deal by deal.
    #
    # Only trades are backfilled. nflverse is equal or better on signings, draft and losses,
    # and merging those would resurrect players who have since moved again.
    baseline = _load_moves_baseline(year)
    backfilled = 0
    if baseline:
        for team, blocks in baseline.items():
            if team not in additions:
                continue
            have = {(r.get("player") or "").lower() for r in additions[team]["trades"]}
            for r in blocks.get("trades", []):
                nm = (r.get("player") or "").lower()
                if nm and nm not in have:
                    row = dict(r)
                    row.pop("date", None)          # not rendered; dropped for shape parity
                    row["from_baseline"] = True    # provenance, so the gap stays visible
                    additions[team]["trades"].append(row)
                    backfilled += 1
        if backfilled:
            print(f"    ({backfilled} trade(s) still only in the Spotrac baseline — "
                  f"nflverse has not published them yet)")
        else:
            print("    (nflverse now covers every trade in the baseline — it can be retired)")

    # Biggest money first, matching how the tab has always read.
    def money(r):
        return r.get("value_m") or 0
    for team, blocks in additions.items():
        for k in ("free_agents", "free_agents_lost"):
            blocks[k].sort(key=money, reverse=True)
        # Draft reads in pick order, which is how a draft class is always discussed.
        # (draft_rows arrive in that order, so this is a no-op kept for clarity.)

    additions = {k: v for k, v in additions.items()
                 if v["free_agents"] or v["draft"] or v["trades"] or v["free_agents_lost"]}
    if not additions:
        print("\n  ⚠ WARNING: no roster changes derived — the Roster Changes tab will be hidden.")
    else:
        nfa = sum(len(a["free_agents"]) for a in additions.values())
        ndr = sum(len(a["draft"]) for a in additions.values())
        ntr = sum(len(a["trades"]) for a in additions.values())
        nlost = sum(len(a["free_agents_lost"]) for a in additions.values())
        print(f"  Roster Changes loaded: {len(additions)} teams · {nfa} FA signings, {ndr} draft picks, "
              f"{ntr} trades, {nlost} FA losses")
    return additions


def cached(name, url, label, refresh):
    path = os.path.join(CACHE_DIR, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if not refresh and os.path.exists(path):
        print(f"  → {label}: using cache {path}")
        with open(path) as f:
            return json.load(f)
    data = fetch(url, label)
    if data is not None:
        with open(path, "w") as f:
            json.dump(data, f)
    return data

def get_players(refresh):
    players = cached("players.json", PLAYERS_URL, "Sleeper player DB", refresh)
    if not players:
        print("FATAL: could not load players DB"); sys.exit(1)
    # players is a dict keyed by player_id
    slim = {}
    for pid, p in players.items():
        pos = p.get("position")
        if pos not in POS_KEEP: continue
        slim[pid] = {
            "player_id": pid,
            "name": f"{p.get('first_name','')} {p.get('last_name','')}".strip(),
            "first_name": p.get("first_name",""), "last_name": p.get("last_name",""),
            "pos": pos, "team": p.get("team"),
            # Roster-truth fields (used to weed out stale/departed players the projections
            # endpoint still lists). `team` here is the player's CURRENT team (None for free
            # agents / departed / retired); `active` + `status` reflect current roster status.
            "active": p.get("active", True),
            "status": p.get("status"),   # e.g. "Active", "Inactive", "Retired"; None = unknown
            # Sleeper's DB is itself stale for some long-retired players (Roethlisberger shows
            # team=PIT, active=True, status=Active years after retiring). Two extra signals
            # separate real roster members from ghosts: a depth-chart slot (set for players
            # actually on the team's depth chart) and news recency (real players get news;
            # verified league-wide: every "ghost" lacks both, while real fringe players
            # missing a depth slot all have recent news).
            "depth_chart_position": p.get("depth_chart_position"),
            "news_updated": p.get("news_updated"),
            "age": p.get("age"), "years_exp": p.get("years_exp"),
            "headshot": None,  # Sleeper headshots use a CDN by player_id (handled in app)
            "bye_week": None,
        }
    print(f"  → kept {len(slim)} skill players (QB/RB/WR/TE with a team)")
    return slim

def _sidecar_season(path):
    """The season an in-season sidecar on disk describes (its own `season` field), or None."""
    for p, opener in ((path, open), (path + ".gz", gzip.open)):
        if not os.path.exists(p):
            continue
        try:
            with opener(p, "rt", encoding="utf-8") as f:
                return (json.load(f) or {}).get("season")
        except Exception:
            return None
    return None


def normalize_row(row):
    """Sleeper projection/stat row → {stats, team, pos, name, adp}. The row's team is the
    team the player was on THAT season, which is what we key the seed on."""
    stats = row.get("stats", {}) or {}
    out = {}
    for sk, ours in STAT_MAP.items():
        if sk in stats and stats[sk] is not None:
            out[ours] = stats[sk]
    player = row.get("player") or {}
    name = None
    if player.get("first_name") or player.get("last_name"):
        name = f"{player.get('first_name','')} {player.get('last_name','')}".strip()
    # ADP lives under `stats` in the projections feed (adp_ppr, adp_half_ppr, adp_2qb,
    # adp_std, adp_dynasty*, …). Sleeper uses 999 as "unranked". Capture the formats the
    # app uses; leave 999 when a format is missing so the app can detect "no ADP".
    def _adp(k):
        v = stats.get(k)
        return v if (v is not None) else 999
    adp = {
        "adp_std":  _adp("adp_std"),
        "adp_ppr":  _adp("adp_ppr"),
        "adp_half_ppr": _adp("adp_half_ppr"),
        "adp_2qb":  _adp("adp_2qb"),
        "adp_dynasty":       _adp("adp_dynasty"),
        "adp_dynasty_ppr":   _adp("adp_dynasty_ppr"),
        "adp_dynasty_2qb":   _adp("adp_dynasty_2qb"),
        # a generic "adp" = the PPR value (closest to a default board) when present, else std
        "adp": stats.get("adp_ppr") if stats.get("adp_ppr") is not None else _adp("adp_std"),
    }
    return {
        "stats": out,
        "team": row.get("team"),
        "pos": row.get("position") or player.get("position"),
        "name": name,
        "adp": adp,
    }, row.get("player_id")

def build_projection_index(season, refresh):
    rows = cached(f"proj_{season}.json", PROJECTIONS_URL.format(season=season, stype="regular"),
                  f"{season} projections", refresh)
    idx = {}
    if rows:
        for row in rows:
            rec, pid = normalize_row(row)
            if pid: idx[str(pid)] = rec
    return idx

def build_stats_index(season, refresh):
    rows = cached(f"stats_{season}.json", STATS_URL.format(season=season, stype="regular"),
                  f"{season} stats", refresh)
    idx = {}
    if rows:
        for row in rows:
            rec, pid = normalize_row(row)
            if pid: idx[str(pid)] = rec
    return idx

# Aggregate a single player's weekly rows into per-team season records. Returns a list
# of {team, games_played, games_started, snap_pct, stats:{...}} — one per team they
# played for that season.
#
# "games_played" here means games where the player was effectively the starter / primary,
# decided by that week's snap share (off_snp / tm_off_snp). A week where the QB took only
# mop-up snaps (e.g. Flacco weeks 16-17 in CIN at ~10-17%) does NOT count as a game played,
# so a backup who spelled the starter for garbage time isn't credited a full game. Stats are
# still summed from every week on that team (so the team's passing totals stay complete),
# but the games count reflects who actually led the offense.
STARTER_SNAP_THRESHOLD = 0.50   # ≥50% of team offensive snaps in a game = "started" it

def aggregate_weeks_by_team(weekly, season):
    by_team = {}
    for wk, row in (weekly or {}).items():
        if not row or not isinstance(row, dict): continue
        s = row.get("stats") or {}
        team = row.get("team")
        if not team: continue
        b = by_team.setdefault(team, {
            "team": team, "games_played": 0, "games_started": 0,
            "starter_games": 0, "off_snaps": 0, "team_off_snaps": 0,
            "starter_off_snaps": 0, "starter_team_off_snaps": 0, "stats": {},
        })
        off = s.get("off_snp", 0) or 0
        tm_off = s.get("tm_off_snp", 0) or 0
        gp = s.get("gp", 0) or 0
        has_snap_data = tm_off > 0   # the team's snaps logged and none of his: active, not under center
        week_snap = (off / tm_off) if has_snap_data else 0.0
        # always accumulate full snap totals (for an overall snap% reference)
        b["off_snaps"] += off
        b["team_off_snaps"] += tm_off
        b["games_started"] += s.get("gs", 0) or 0
        # a "game played" for our purposes = a game this player effectively started.
        # If snap data is missing but the player recorded a game, count it (some weeks
        # on Sleeper lack snap tracking, e.g. week 18).
        if gp and (week_snap >= STARTER_SNAP_THRESHOLD or not has_snap_data):
            b["starter_games"] += 1
            b["starter_off_snaps"] += off
            b["starter_team_off_snaps"] += tm_off
        # sum stats from EVERY week on this team (keeps the team passing totals complete)
        for sk, ours in STAT_MAP.items():
            if sk in ("gp", "gs", "off_snp", "tm_off_snp"): continue
            if sk in s and s[sk] is not None:
                b["stats"][ours] = b["stats"].get(ours, 0) + s[sk]
    out = []
    for team, b in by_team.items():
        # games_played = games this player started (snap-share based), not mop-up appearances
        b["games_played"] = b["starter_games"]
        # snap% reported is the average over the games they actually started
        denom = b["starter_team_off_snaps"] or b["team_off_snaps"]
        num = b["starter_off_snaps"] or b["off_snaps"]
        b["snap_pct"] = round(num / denom * 100.0, 1) if denom else None
        b["stats"]["games_played"] = b["games_played"]
        b["stats"]["games_started"] = b["games_started"]
        # drop the intermediate accumulators from the emitted record
        for k in ("starter_games", "starter_off_snaps", "starter_team_off_snaps"):
            b.pop(k, None)
        out.append(b)
    # most-involved team first (by starter games, then snaps)
    out.sort(key=lambda r: (-(r["games_played"]), -(r["off_snaps"])))
    return out

# ── Every other position: split a traded player's season from the league-wide week files ──
# The season-grouping row credits a whole season to the team a player FINISHED on: Davante
# Adams' 2024 read as 14 games for the Jets though three were for the Raiders, inflating one
# club's receiving room and shorting the other's. One league-wide file per week (18 a season,
# not one per player) carries the team each player was on that week — enough to cut any
# back's, receiver's or tight end's season into what he did for each club.
WEEK_STATS_URL = "https://api.sleeper.com/stats/nfl/{season}/{week}?season_type={stype}"

def fetch_week_stats(season, week):
    # A finished season's weeks never change: fetched once, then always the cached copy.
    return cached(os.path.join("weeks", str(season), f"{week}.json"),
                  WEEK_STATS_URL.format(season=season, week=week, stype="regular"),
                  f"{season} week {week} stats", False)

def skill_stints_from_weeks(weeks):
    """weeks: iterable of league-wide week row lists → {pid: [stint, …]} for every player
    who PLAYED (gp > 0) for more than one team. Each stint is a history record: team,
    games_played (weeks played), games_started, stats in our schema. Most games first."""
    by = {}   # pid -> team -> accumulator
    for rows in weeks:
        for row in rows or []:
            if not isinstance(row, dict): continue
            pid, team, st = row.get("player_id"), row.get("team"), row.get("stats") or {}
            if not pid or not team or not st: continue
            b = by.setdefault(str(pid), {}).setdefault(team, {"team": team, "games_played": 0, "games_started": 0, "stats": {}})
            if (st.get("gp") or 0) > 0:
                b["games_played"] += 1
            b["games_started"] += int(st.get("gs") or 0)
            for sk, ours in STAT_MAP.items():
                if sk in ("gp", "gs"): continue
                v = st.get(sk)
                if isinstance(v, (int, float)):
                    b["stats"][ours] = b["stats"].get(ours, 0) + v
    out = {}
    for pid, teams in by.items():
        played = [b for b in teams.values() if b["games_played"] > 0]
        if len(played) < 2: continue
        for b in played:
            b["snap_pct"] = None
            b["stats"]["games_played"] = b["games_played"]
            b["stats"]["games_started"] = b["games_started"]
        played.sort(key=lambda r: (-r["games_played"], -(r["stats"].get("off_snaps") or 0)))
        out[pid] = played
    return out

def _stints_match_season(stints, season_stats, tol=0.02):
    """The stints must add back up to the season row (within a rounding sliver) before they
    replace it — a week file that failed or disagrees keeps the season row instead."""
    for k in ("receiving_yards", "rushing_yards", "receptions", "rushing_attempts"):
        want = float(season_stats.get(k) or 0)
        got = sum(float(r["stats"].get(k) or 0) for r in stints)
        if abs(want - got) > max(1.0, abs(want) * tol):
            return False
    return True

def fetch_weekly(pid, season, refresh):
    # organize weekly files into per-season subfolders: cache/weekly/<season>/<pid>.json
    return cached(os.path.join("weekly", str(season), f"{pid}.json"),
                  WEEKLY_URL.format(pid=pid, season=season, stype="regular"),
                  f"{season} weekly for {pid}", refresh)

# Build a per-season history map. For each player, store a LIST of per-team records.
# To keep API usage sane we fetch weekly data only for QBs (the position where the
# games/snap-share feature matters and where mid-season trades most distort a team's
# passing picture). Everyone else uses their single season-grouping row.
#
# Why weekly data for ~80 QBs/year? The season-grouping endpoint reports only a player's
# FINAL team, so a mid-season trade (Flacco: CLE→CIN) is invisible there — the only way to
# detect and split it is the per-week feed. We fetch weekly for every QB who played, but the
# data is only actually *used* for the handful who turn out to be multi-team; the rest fall
# back to their season totals. All responses are cached under cache/weekly/<season>/
# so re-runs are instant and you only pay the fetch cost once.
def build_history(players, stats_by_season, refresh):
    history = {}  # pid -> { season: [ {team, games_played, games_started, snap_pct, stats}, ... ] }
    for season, sidx in stats_by_season.items():
        qb_pids = [pid for pid, rec in sidx.items()
                   if (rec.get("pos") == "QB" or (players.get(pid, {}).get("pos") == "QB"))
                   and (rec.get("stats", {}).get("games_played", 0) or 0) > 0]
        print(f"  → {season}: checking {len(qb_pids)} QBs for mid-season team changes…")
        weekly_calls = 0
        split_qbs = []
        week_files = [fetch_week_stats(season, w) for w in range(1, 19)]
        skill_stints = skill_stints_from_weeks(week_files) if sum(1 for w in week_files if isinstance(w, list)) >= 17 else {}
        split_skill = []
        for pid, rec in sidx.items():
            stats = rec.get("stats", {})
            season_team = rec.get("team")
            gp = stats.get("games_played", 0) or 0
            recs = None
            is_qb = pid in qb_pids
            if is_qb:
                weekly = fetch_weekly(pid, season, refresh)
                weekly_calls += 1
                if weekly:
                    split = aggregate_weeks_by_team(weekly, season)
                    if split:
                        recs = split
                        if len(split) > 1:
                            nm = rec.get("name") or players.get(pid, {}).get("name") or pid
                            split_qbs.append(f"{nm} ({'/'.join(r['team'] for r in split)})")
            if recs is None and not is_qb and gp > 0 and pid in skill_stints \
               and (rec.get("pos") or players.get(pid, {}).get("pos")) in ("RB", "WR", "TE") \
               and _stints_match_season(skill_stints[pid], stats):
                recs = [dict(r, stats=dict(r["stats"])) for r in skill_stints[pid]]
                for r in recs:
                    r["pos"] = rec.get("pos"); r["name"] = rec.get("name")
                split_skill.append(f"{rec.get('name') or pid} ({'/'.join(r['team'] for r in recs)})")
            if recs is None:
                recs = [{
                    "team": season_team, "pos": rec.get("pos"), "name": rec.get("name"),
                    "games_played": gp, "games_started": stats.get("games_started", 0),
                    "snap_pct": None, "stats": stats,
                }]
            else:
                for r in recs:
                    r["pos"] = rec.get("pos"); r["name"] = rec.get("name")
            history.setdefault(pid, {})[season] = recs
        note = f" · multi-team: {', '.join(split_qbs)}" if split_qbs else " · none switched teams"
        print(f"     ({weekly_calls} weekly lookups, cached){note}")
        print(f"     backs/receivers/tight ends who played for two clubs: {len(split_skill)}"
              + (f" — {', '.join(sorted(split_skill)[:8])}{' …' if len(split_skill) > 8 else ''}" if split_skill else ""))
    return history

def assemble(players, proj_idx, stats_by_season, history, proj_season):
    """Group players by team into the SEED_DATA structure the app expects.
    The current-season seed uses each player's projection-season team; the history
    map (prebuilt, supports per-team splits for traded players) is attached as-is."""
    seed = {t: {"QB": [], "RB": [], "WR": [], "TE": []} for t in TEAMS}

    # Build the current-season seed from the projection index (knows the season team).
    skipped_stale = []
    for pid, rec in proj_idx.items():
        meta = players.get(pid, {})
        proj = rec.get("stats", {})
        adp_d = rec.get("adp", {}) or {}
        # ROSTER TRUTH: the projections endpoint's `team` is unreliable for fringe/departed
        # players — it can carry a stale historical team (so a QB who last played for a team
        # years ago, or has since left/retired, still shows up on that roster). The Sleeper
        # PLAYER DB has the authoritative current team (None for free agents / departed /
        # retired). Prefer it; fall back to the projection team only when the DB has no record.
        db_team = meta.get("team")
        proj_team = rec.get("team")
        if meta:
            # We know this player. Trust the DB's current team. If the DB says they're NOT on
            # a team (free agent / retired / departed), or they're inactive/retired, drop them
            # from projectable rosters — they shouldn't appear on any team's projection-season depth chart.
            status = (meta.get("status") or "")
            is_inactive = (meta.get("active") is False) or (status in ("Retired", "Inactive"))
            # Ghost check: Sleeper leaves some long-retired players looking Active on a team.
            # A player with NO depth-chart slot AND no news in ~13 months isn't on a real
            # roster (400 days clears a full offseason so August builds don't drop players
            # who were quiet since last season).
            _news = meta.get("news_updated")
            _stale_news = (_news is None) or ((time.time() * 1000 - _news) > 400 * 24 * 3600 * 1000)
            is_ghost = (not meta.get("depth_chart_position")) and _stale_news
            if not db_team or is_inactive or is_ghost:
                skipped_stale.append((rec.get("name") or meta.get("name") or pid, proj_team,
                                      status if (not db_team or is_inactive) else "ghost (no depth slot, stale news)"))
                continue
            team = db_team
        else:
            # Unknown to the DB (rare) — fall back to the projection's team.
            team = proj_team
        pos  = rec.get("pos")  or meta.get("pos")
        name = rec.get("name") or meta.get("name") or "Unknown"
        if team not in seed: continue
        if pos not in ("QB", "RB", "WR", "TE"): continue
        entry = {
            "name": name, "slug": None,
            "player_id": pid, "pos": pos, "team": team,
            "headshot": None, "age": meta.get("age"),
            "passing_yards": proj.get("passing_yards", 0),
            "passing_touchdowns": proj.get("passing_touchdowns", 0),
            "passing_attempts": proj.get("passing_attempts", 0),
            "passing_completions": proj.get("passing_completions", 0),
            "interceptions_thrown": proj.get("interceptions_thrown", 0),
            "rushing_yards": proj.get("rushing_yards", 0),
            "rushing_tds": proj.get("rushing_touchdowns", 0),
            "rushing_attempts": proj.get("rushing_attempts", 0),
            "receiving_targets": proj.get("receiving_targets", 0),
            "receptions": proj.get("receptions", 0),
            "receiving_yards": proj.get("receiving_yards", 0),
            "receiving_tds": proj.get("receiving_touchdowns", 0),
            "adp": adp_d.get("adp", 999), "adp_ppr": adp_d.get("adp_ppr", 999),
            "adp_half_ppr": adp_d.get("adp_half_ppr", 999), "adp_2qb": adp_d.get("adp_2qb", 999),
            "adp_std": adp_d.get("adp_std", 999),
            "bye_week": None, "risk": 5, "upside": 5,
            "games_played": proj.get("games_played", 0) or (17 if pos != "QB" else 0),
            "snap_pct": None,
        }
        # Sleeper projections often omit targets; estimate from receptions.
        if not entry["receiving_targets"] and entry["receptions"]:
            cr = 0.68 if pos == "TE" else 0.65
            entry["receiving_targets"] = round(entry["receptions"] / cr)
        if pos == "QB":
            include = (entry["passing_attempts"] or entry["passing_yards"] or entry["games_played"])
        else:
            include = any(entry[k] for k in ("passing_yards","rushing_attempts","receiving_targets","receptions"))
        if include:
            seed[team][pos].append(entry)

    # Sort skill positions by ADP/volume; project QB games from passing-yards share
    # (Sleeper sets gp=18 for everyone in projections, so we can't use it directly).
    for team in seed:
        for pos in ("RB", "WR", "TE"):
            seed[team][pos].sort(key=lambda e: (e.get("adp_ppr") or 999,
                -(e.get("passing_yards",0)+e.get("rushing_yards",0)+e.get("receiving_yards",0))))
        _project_qb_games(seed[team]["QB"])
        seed[team]["QB"].sort(key=lambda e: (
            -(e.get("games", 0)), -(e.get("passing_attempts", 0)), -(e.get("passing_yards", 0))))
        _assign_qb_snap_shares(seed[team]["QB"])
    if skipped_stale:
        print(f"  → filtered {len(skipped_stale)} stale/departed players the projections feed "
              f"still listed (not on a current roster / inactive / retired).")
        # show a few examples so it's transparent what was removed
        for nm, pt, why in skipped_stale[:6]:
            print(f"       · {nm} (proj listed {pt or '—'}; {why})")
        if len(skipped_stale) > 6:
            print(f"       · … and {len(skipped_stale)-6} more")
    return seed, history

def _project_qb_games(qbs):
    """Project games for a team's QBs from their share of projected passing yards.
    Clear starter (>=75% of team pass yards) -> 17 games, others 0. Committee -> games
    proportional to yards (rounded up). Tiny share (<12%, Sleeper ADP padding) -> 0."""
    if not qbs:
        return
    if len(qbs) == 1:
        qbs[0]["games"] = 17
        qbs[0]["games_played"] = 17
        return
    total = sum(q.get("passing_yards", 0) for q in qbs)
    if total <= 0:
        for i, q in enumerate(qbs):
            q["games"] = 17 if i == 0 else 0
            q["games_played"] = q["games"]
        return
    shares = [q.get("passing_yards", 0) / total for q in qbs]
    top = max(shares)
    if top >= 0.75:
        for q, sh in zip(qbs, shares):
            q["games"] = 17 if sh == top else 0
            q["games_played"] = q["games"]
        return
    import math
    for q, sh in zip(qbs, shares):
        g = 0 if sh < 0.12 else min(17, math.ceil(sh * 17))
        q["games"] = g
        q["games_played"] = g

def _assign_qb_snap_shares(qbs):
    """Primary QB (most games) gets games/17; the remainder is split among the others by
    their games. A lone QB gets 100%."""
    if not qbs:
        return
    if len(qbs) == 1:
        qbs[0]["snap_share"] = 1
        return
    gkey = "games"
    if not any(q.get(gkey, q.get("games_played", 0)) for q in qbs):
        for q in qbs:
            q["snap_share"] = 1 / len(qbs)
        return
    starter = qbs[0]
    sg = starter.get(gkey, starter.get("games_played", 0))
    starter_share = min(1.0, sg / 17.0)
    starter["snap_share"] = starter_share
    remainder = max(0.0, 1.0 - starter_share)
    others = qbs[1:]
    others_gp = sum(q.get(gkey, q.get("games_played", 0)) for q in others)
    if others_gp > 0:
        for q in others:
            q["snap_share"] = remainder * (q.get(gkey, q.get("games_played", 0)) / others_gp)
    else:
        for q in others:
            q["snap_share"] = remainder / len(others)

# Every remote source, individually addressable via --refresh <name>. Names match
# tools/seed_refresh.py's SOURCES where one exists, so the cron and the CLI speak
# the same vocabulary.
REFRESH_SOURCES = {
    "sleeper":      "Sleeper player DB, projections, historical stats, weekly QB splits",
    "ecr":          "FantasyPros ECR rankings (all scoring formats)",
    "dynasty":      "FantasyPros dynasty trade values",
    "ktc":          "KeepTradeCut dynasty rankings",
    "contracts":    "OverTheCap contracts (age/APY/free agency)",
    "sharp":        "Warren Sharp advanced team stats (incl. the manual-only tables)",
    "sos":          "strength of schedule (nflverse schedule + opponent win totals)",
    "coordinators": "Wikipedia offensive/defensive coordinators + head-coach history",
    "roster_moves": "offseason roster changes (nflverse rosters/draft/trades)",
    "sumer":        "SumerSports per-player stats (only fetched with --sumer)",
    "nflverse":     "nflverse advanced metrics + the OL grades model",
    "cfb":          "college rookie profiles (link map, production tables, percentiles)",
    "tcproj":       "TC veteran projection model inputs (nflverse weekly stats + ffopportunity XFP)",
}


def main():
    ap = argparse.ArgumentParser(
        epilog="refresh sources:\n" + "\n".join(
            f"  {name:14} {desc}" for name, desc in REFRESH_SOURCES.items()),
        formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--season", type=int, default=DEFAULT_PROJ_SEASON,
                    help=f"projection season (default {DEFAULT_PROJ_SEASON}, from Sleeper state)")
    ap.add_argument("--history", type=int, default=5,
                    help="prior seasons of stats to bundle (default 5; e.g. --history 10 for ten years)")
    ap.add_argument("--refresh", metavar="SOURCE[,SOURCE…]", action="append", default=[],
                    help="re-download specific sources by name (see the list below). Repeatable "
                         "and comma-separable: --refresh sleeper,ecr --refresh sharp. Everything "
                         "not named stays cached. 'all' is accepted as a shorthand for every source.")
    ap.add_argument("--refresh-all", action="store_true",
                    help="refresh every source (same as --refresh all)")
    ap.add_argument("--nflverse", dest="nflverse", action="store_true", default=True,
                    help="compute nflverse advanced metrics (default: on; requires pandas) and add "
                        "them as a parallel 'nflverse' seed block")
    ap.add_argument("--no-nflverse", dest="nflverse", action="store_false",
                    help="skip nflverse advanced metrics")
    ap.add_argument("--cfb", dest="cfb", action="store_true", default=True,
                    help="build college production profiles for the incoming rookie class "
                         "(default: on; requires pandas) and add them as a 'cfb' seed block")
    ap.add_argument("--no-cfb", dest="cfb", action="store_false",
                    help="skip college rookie profiles")
    ap.add_argument("--tcproj", dest="tcproj", action="store_true", default=True,
                    help="score every veteran with the TC projection model (default: on; requires "
                         "pandas) and attach a per-player 'tc' block next to the Sleeper baseline")
    ap.add_argument("--no-tcproj", dest="tcproj", action="store_false",
                    help="skip the TC projection model")
    ap.add_argument("--as-of", dest="as_of", default=None,
                    help="TIME MACHINE: build as of SEASON:WEEK of a past regular season (e.g. "
                         "2025:10) so the in-season tools can be tested in the offseason. The "
                         "state block is frozen, the projection season follows, the in-season "
                         "sidecar stops at the completed weeks. Use with --out-dir to keep the "
                         "real seeds untouched.")
    ap.add_argument("--out-dir", default="seeds",
                    help="where to write the seed + sidecars (default seeds/; e.g. seeds_tm/ for a "
                         "time-machine build — preview.py --seeds and bake_seed.py --seed read it)")
    ap.add_argument("--sumer", action="store_true",
                    help="also scrape SumerSports advanced per-player stats into the seed (opt-in; "
                         "the app now defaults to nflverse for advanced metrics, so this is only for A/B analysis)")
    args = ap.parse_args()

    # Per-source refresh: each name in REFRESH_SOURCES maps to exactly one upstream
    # site/API. Anything not named stays cached (a cache MISS still re-fetches, so a
    # cold cache is never wrong — just slower).
    refresh = set()
    for spec in args.refresh:
        refresh |= {s.strip().lower().replace("-", "_") for s in spec.split(",") if s.strip()}
    if args.refresh_all or "all" in refresh:
        refresh = set(REFRESH_SOURCES)
    unknown = refresh - set(REFRESH_SOURCES)
    if unknown:
        ap.error(f"unknown refresh source(s): {', '.join(sorted(unknown))} — "
                 f"valid: {', '.join(REFRESH_SOURCES)}, all")

    print(f"TripleCrown seed builder — projections {args.season}, last {args.history} seasons of stats\n")
    print("Step 1/6: players")
    players = get_players("sleeper" in refresh)

    print("\nStep 2/6: projections")
    proj_idx = build_projection_index(args.season, "sleeper" in refresh)
    # At the rollover Sleeper opens the new season's projection rows weeks before it fills
    # them: every row exists, none carries stats, and every count-based guard passes an
    # all-zero pool. Count substance, and build on the last season that has numbers until
    # the new one does (the seed's state block says which season the numbers are).
    proj_season = args.season
    _live = sum(1 for r in proj_idx.values() if (r or {}).get("stats"))
    if _live < PROJ_MIN_LIVE_ROWS:
        _prev_idx = build_projection_index(args.season - 1, "sleeper" in refresh)
        _prev_live = sum(1 for r in _prev_idx.values() if (r or {}).get("stats"))
        if _prev_live >= PROJ_MIN_LIVE_ROWS:
            print(f"  ⚠ {args.season} projections carry no stats yet ({_live} of {len(proj_idx)} rows) "
                  f"— building on {args.season - 1}'s ({_prev_live} rows) until Sleeper fills them")
            proj_idx, proj_season = _prev_idx, args.season - 1
        else:
            print(f"  ⚠ {args.season} projections carry no stats yet ({_live} rows) and neither do "
                  f"{args.season - 1}'s — the pool will be empty")

    # The season just played belongs in the history window: after the Super Bowl Sleeper may
    # still report it as the season (or already the next year) — cover it either way.
    last_played = args.season if TC_STATE.get("season_type") in ("post", "off") else args.season - 1
    print(f"\nStep 3/6: historical stats ({last_played-args.history+1}–{last_played})")
    stats_by_season = {}
    for yr in range(last_played, last_played-args.history, -1):
        stats_by_season[str(yr)] = build_stats_index(yr, "sleeper" in refresh)

    print("\nStep 4/8: per-team history (a traded player's season split by club)")
    history = build_history(players, stats_by_season, "sleeper" in refresh)

    print("\nStep 5/8: assembling seed")
    seed, history = assemble(players, proj_idx, stats_by_season, history, args.season)

    print("\nStep 6/8: FantasyPros ECR (replaces ADP)")
    ecr = build_ecr("ecr" in refresh)

    print("\nStep 7/8: OverTheCap contracts (dynasty age/APY/FA)")
    contracts = build_contracts("contracts" in refresh)

    print("\nStep 8/8: Warren Sharp advanced stats (offense + defense) & strength of schedule")
    sharp = build_sharp("sharp" in refresh)
    sos = build_sos("sos" in refresh, args.season)
    coordinators = build_coordinators(args.season, "coordinators" in refresh)
    hc_history = build_head_coach_history(args.season, "coordinators" in refresh, coordinators)
    # Playcaller track records: career mean team-offense z (2010+) per HC/OC, from the model
    # research pipeline's Wikipedia staff history — a static file regenerated at each retrain
    # (projections/tc_model_research/coach_study.py emits seeds/coach_records.json).
    coach_records = {}
    try:
        with open(os.path.join("seeds", "coach_records.json"), encoding="utf-8") as fh:
            coach_records = json.load(fh)
        print(f"  Playcaller track records: {len(coach_records)} coaches (static, retrain-refreshed)")
    except FileNotFoundError:
        print("  (no seeds/coach_records.json — coordinator record chips will be absent)")
    print("\n  New Additions (nflverse free agency / draft / trades)")
    additions = build_additions(args.season, "roster_moves" in refresh, contracts)

    # SumerSports is now opt-in only (--sumer). nflverse advanced metrics are the app's default
    # advanced source, so we no longer bake the scraped SumerSports tables into the seed unless
    # explicitly requested for A/B analysis.
    sumer, sumer_seasons = {}, []
    if args.sumer:
        print("\n  SumerSports advanced per-player stats (opt-in — QB/RB/WR/TE, per season)")
        sumer = build_sumer("sumer" in refresh, args.season)
        sumer_seasons = sorted(sumer.keys(), reverse=True)

    print("\n  KeepTradeCut dynasty player IDs (player-card links)")
    ktc = build_ktc("ktc" in refresh)
    dynasty_values = build_dynasty_values("dynasty" in refresh)

    # Keep only seasons that actually returned stats (older years may be unavailable).
    nonempty_seasons = sorted([s for s, idx in stats_by_season.items() if idx], reverse=True)
    if len(nonempty_seasons) < len(stats_by_season):
        missing = sorted(set(stats_by_season) - set(nonempty_seasons), reverse=True)
        print(f"  (note: no data returned for {', '.join(missing)} — omitting those tabs)")

    # Default-on, additive, dependency-isolated: nflverse-computed advanced metrics.
    # Imported lazily so users can still opt out via --no-nflverse.
    nflverse = {}
    if args.nflverse:
        print("\n  nflverse advanced metrics (default-on, additive — requires pandas)")
        try:
            import src.nflverse.nflverse as _nfl
            if not _nfl.HAVE_PANDAS:
                print("    ⚠ pandas not installed — skipping nflverse metrics (the rest of the seed is unaffected)")
            else:
                # The rookie linemen's college line prior, read by the OL grades pipeline when it
                # grades a draftee before his first snap (ol_grades_pipeline.ROOKIE_COLLEGE): the
                # classes it grades on a prior are the season's draft and the one before. Built
                # from the same college unit tables the cfb block ships; fail-soft.
                if getattr(args, "cfb", True):
                    try:
                        import src.nflverse.ol_grades_pipeline as _olp
                        from src.cfb import ol_unit as _olu, link as _olk
                        _raw_ol = cached("players.json", PLAYERS_URL, "Sleeper player DB", False)
                        if AS_OF:
                            _olk.DB_SEASON = _sleeper_state()["season"]
                        _olp.ROOKIE_COLLEGE = _olu.prior_map(_raw_ol, [int(args.season) - 1, int(args.season)],
                                                             refresh="cfb" in refresh)
                        print(f"    → college line prior for {len(_olp.ROOKIE_COLLEGE)} rookie-lineman keys")
                    except Exception as e:
                        print(f"    ⚠ college line prior skipped: {type(e).__name__}: {e}")
                # Cover the same seasons we normally fetch history for (automated for future use).
                nflverse = _nfl.build_nflverse(nonempty_seasons, refresh="nflverse" in refresh)
        except Exception as e:
            print(f"    ⚠ nflverse metrics failed: {type(e).__name__}: {e}")
        # Offseason: the season just played gets its target maps — every target of every
        # game, with the charted route once the participation file lands (until then the
        # map draws the throw alone and the next weekly rebuild fills the routes in). Only
        # that one season rides the frozen block so the seed stays lean; in season the
        # weekly sidecar carries the live one and nothing is added here.
        if nflverse and TC_STATE["season_type"] in ("off", "pre") and str(last_played) in nflverse:
            try:
                import src.nflverse.nflverse as _nfl_tm
                _tm = _nfl_tm.target_trees_weekly(int(last_played), min_targets_game=1, min_targets_season=1)
                if _tm and _tm.get("players"):
                    nflverse[str(last_played)]["target_trees"] = _tm
                    print(f"    → {last_played} target maps: {len(_tm['players'])} receivers"
                          f"{', routes charted' if _tm.get('routes') else ', routes not published yet'}")
                # …and the passers' pass maps, every game, the same way.
                _qm = _nfl_tm.qb_passing_weekly(int(last_played), min_attempts_game=1)
                if _qm:
                    nflverse[str(last_played)]["qb_passing_weekly"] = _qm
                    print(f"    → {last_played} pass maps: {len(_qm)} passers")
                _rm = _nfl_tm.rb_fan_weekly(int(last_played), min_attempts_game=1)
                if _rm:
                    nflverse[str(last_played)]["rb_fan_weekly"] = _rm
                    print(f"    → {last_played} carry maps: {len(_rm)} rushers")
            except Exception as e:
                print(f"    ⚠ {last_played} target maps skipped: {type(e).__name__}: {e}")
    else:
        print("\n  nflverse advanced metrics disabled (--no-nflverse)")

    # Default-on, additive, dependency-isolated: college production profiles for the incoming
    # rookie class AND every projected veteran drafted since 2015, from cfbfastR/CFBD (see src/cfb/). Same contract as the nflverse block —
    # if pandas is missing or the build fails, the block is empty and the rest of the seed is
    # unaffected. Rookies are the players with no NFL production to show, so this is the only
    # evidence a card can offer for them.
    cfb, cfb_logs = {}, {}
    if args.cfb:
        print("\n  college rookie profiles (default-on, additive — requires pandas)")
        try:
            import src.cfb.profiles as _cfb
            if not _cfb.cfbfastr.HAVE_PANDAS:
                print("    ⚠ pandas not installed — skipping college profiles (the rest of the seed is unaffected)")
            else:
                # The slimmed player dict from get_players() drops college/search_rank, which the
                # linker needs, so re-read the raw Sleeper DB. It's already cached — no refetch.
                _raw = cached("players.json", PLAYERS_URL, "Sleeper player DB", False)
                # Every player the seed projects, not only the rookies: a second-year WR's
                # college profile is the best read on him there is until his NFL sample grows.
                _pool = {str(p.get("player_id")) for t in seed.values() for rows in t.values()
                         for p in rows if p.get("player_id")}
                if AS_OF:
                    # The player DB is today's; draft classes derive from years_exp against the
                    # live league year, not the frozen one (see src/cfb/link.py DB_SEASON).
                    _cfb.link.DB_SEASON = _sleeper_state()["season"]
                _blk = _cfb.build_all(args.season, _raw, only_pids=_pool, refresh="cfb" in refresh)
                cfb, cfb_logs = _cfb.split_for_seed(_blk)
                _cls = _blk.get("classes") or {}
                print(f"    → {len(cfb.get('players', {}))} college profiles across "
                      f"{len(_cls)} draft classes "
                      f"(percentiles vs {cfb.get('reference', {}).get('classes')} draft classes)")
        except Exception as e:
            print(f"    ⚠ college profiles failed: {type(e).__name__}: {e}")
    else:
        print("\n  college rookie profiles disabled (--no-cfb)")

    # Market archive: ADP + ECR snapshots appended at build time (tools/market_archive.py).
    # The market digests news the stats can't see, and history can't be backfilled — every
    # build files a dated line so model-vs-market becomes testable in a few seasons.
    try:
        from tools.market_archive import append_snapshot as _arch
        print("  market archive:", _arch(seed, ecr, args.season))
    except Exception as e:
        print(f"  ⚠ market archive skipped: {type(e).__name__}: {e}")

    # TC veteran projection model (default-on, additive, dependency-isolated — same contract
    # as the cfb block). Scores every player with an NFL season on tape and attaches a small
    # per-player "tc" block: the model's predicted PPR FPG, the Sleeper baseline's implied
    # PPR FPG (so the card compares both on one scoring basis), and the compact inputs the
    # ⓘ popup explains the number with. Rookies simply have no entry — the prospect model
    # is their read. Riding inside seed["seed"] means no new encode/bake/JS-global wiring.
    if args.tcproj:
        print("\n  TC projection model (default-on, additive — requires pandas)")
        try:
            import src.nflverse.tc_projections as _tcp
            _raw_tc = cached("players.json", PLAYERS_URL, "Sleeper player DB", False)
            _tc = _tcp.build_tc_projections(args.season, _raw_tc, refresh="tcproj" in refresh)
            _n = _nrk = 0
            for _t in seed.values():
                for _rows in _t.values():
                    for _p in _rows:
                        _pid = str(_p.get("player_id"))
                        _rec = _tc.get(_pid)
                        if _rec:
                            _p["tc"] = {"fpg": _rec["fpg"],
                                        "base": _tcp.baseline_ppr_fpg(_p),
                                        "in": _rec["in"]}
                            _n += 1
                            continue
                        # No NFL tape → the ROOKIE block: draft capital + draft age + the
                        # cfb prospect model's hit probability (the two models compose).
                        # Gated to the CURRENT draft class: college profiles exist for
                        # veterans too, and an injured vet with no recent tape must not be
                        # re-scored as if his rookie year were ahead of him.
                        _cp = (cfb.get("players") or {}).get(_pid) if cfb else None
                        _pr = (_cp or {}).get("prospect")
                        if _pr and _cp.get("class") == cfb.get("class"):
                            _fpg = _tcp.score_rookie(_p.get("pos"), _pr.get("pick") or 263,
                                                     _pr.get("age"), _pr.get("prob"))
                            if _fpg is not None:
                                _p["tc"] = {"fpg": round(_fpg, 1),
                                            "base": _tcp.baseline_ppr_fpg(_p),
                                            "in": {"rk": 1, "pick": _pr.get("pick"),
                                                   "prob": _pr.get("prob")}}
                                _nrk += 1
            print(f"    → TC model on {_n} veterans + {_nrk} rookies of "
                  f"{sum(len(r) for t in seed.values() for r in t.values())} projected players "
                  f"({len(_tc)} scored league-wide)")
        except Exception as e:
            print(f"    ⚠ TC projection model failed: {type(e).__name__}: {e}")
    else:
        print("\n  TC projection model disabled (--no-tcproj)")


    # In-season weekly sidecar: the one nflverse-shaped block that must move DURING the
    # season (weekly team aggregates, per-player weekly usage, defense-vs-position, schedule).
    # Built only while the season is actually running; same fail-soft contract as above.
    inseason = {}
    _live_coaching = {}
    if args.nflverse and TC_STATE["season_type"] in ("regular", "post"):
        print("\n  in-season weekly sidecar (current-season nflverse)")
        try:
            import src.nflverse.inseason as _ins
            # Time machine: only the weeks that were complete as of that week exist yet.
            _max_week = (TC_STATE["week"] - 1) if AS_OF else None
            inseason = _ins.build_inseason(args.season, max_week=_max_week)
        except Exception as e:
            print(f"    ⚠ in-season sidecar failed: {type(e).__name__}: {e}")
        # Live-season Playbook sidecar. Personnel groupings and routes come from the
        # participation file, which FTN hands nflverse only AFTER the post-season — so in
        # season the builder falls back to charted sets (FTN's QB alignment × backfield
        # count, pbp run lanes, no routes; marked charting_only) and the season's full
        # Playbook backfills in February.
        try:
            _lc = _nfl.coaching_scheme(int(args.season), allow_charting_only=True)
            if _lc:
                _live_coaching[str(args.season)] = _lc
                print(f"    → live coaching_scheme: {len(_lc)} teams (Playbook gets a {args.season} tab)")
            else:
                print("    → live coaching_scheme: empty (participation publishes post-season)")
        except Exception as e:
            print(f"    → live coaching_scheme skipped ({type(e).__name__}: {str(e)[:80]})")

    # Split the two largest, rarely-viewed nflverse blocks (def_weekly, coaching_scheme) out of
    # the main seed into sidecar files. The app lazy-loads them on demand (opening a defensive
    # player card / a team's coaching-scheme modal) so the initial seed load stays lean & fast.
    # The baked/offline build re-embeds them (see bake_seed.py) since file:// can't fetch.
    nflverse_def_weekly = {}
    nflverse_ol_weekly = {}
    nflverse_adv_weekly = {}
    nflverse_coaching = {}
    for _s, _blk in nflverse.items():
        if isinstance(_blk, dict):
            if "def_weekly" in _blk:
                nflverse_def_weekly[_s] = _blk.pop("def_weekly")
            if "ol_weekly" in _blk:
                nflverse_ol_weekly[_s] = _blk.pop("ol_weekly")
            if "adv_weekly" in _blk:
                nflverse_adv_weekly[_s] = _blk.pop("adv_weekly")
            if "coaching_scheme" in _blk:
                nflverse_coaching[_s] = _blk.pop("coaching_scheme")
    # The live season's block (built in the inseason path — the frozen-season loop above
    # deliberately skips the season in progress).
    nflverse_coaching.update(_live_coaching)


    # Emit the seed json the app loads (compact — no indentation. Pretty-printing this
    # file more than doubled it; the app fetches + JSON.parses it, so compact = smaller
    # download and faster parse with identical data).
    BUILDER_VERSION = "2.12-adp-fix"   # bump when aggregation logic changes

    # Market model: the draft advisory's fitted survival calibration
    # (tools/draft_corpus.py refresh). A committed artifact, not a fetch — the
    # weekly refresh workflow rewrites it; a build just carries it.
    market_model = None
    _mm_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "seeds", "market_model.json")
    if os.path.exists(_mm_path):
        try:
            with open(_mm_path) as _f:
                market_model = json.load(_f)
        except Exception:
            market_model = None
    # Trade values: the tradesourced dynasty blend (tools/trade_corpus.py refresh).
    # Also a committed artifact the daily refresh workflow rewrites; a build carries it.
    trade_values = None
    _tv_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "seeds", "trade_values.json")
    if os.path.exists(_tv_path):
        try:
            with open(_tv_path) as _f:
                trade_values = json.load(_f)
        except Exception:
            trade_values = None
    _fantasy_obj = {"season": args.season, "builder_version": BUILDER_VERSION,
                    "market_model": market_model,
                    # NFL state at build time: lets the app know the season phase/week without
                    # a live probe (baked/offline copies especially). Live state still wins.
                    "state": {"season": TC_STATE["season"], "season_type": TC_STATE["season_type"],
                              "week": TC_STATE["week"],
                              # the season the projection numbers are (the previous one while
                              # Sleeper's new-season rows are still unfilled at the rollover)
                              "projections_season": proj_season,
                              "asof": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                              # Time machine: the app must not let the live probe overwrite this,
                              # and years_exp in the (live) player DB is relative to db_season.
                              **({"frozen": True, "db_season": _sleeper_state()["season"]} if AS_OF else {})},
                    "seed": seed, "history": history,
                    "history_seasons": nonempty_seasons, "ecr": ecr,
                    "contracts": contracts, "sharp": sharp, "sos": sos,
                    "team_names": CODE_TO_FULLNAME, "coordinators": coordinators,
                    "coach_records": coach_records,
                    "hc_history": hc_history, "additions": additions,
                    "hc_playcallers": HC_PLAYCALLERS, "sharp_season": args.season-1,
                    "sumer": sumer, "sumer_seasons": sumer_seasons, "ktc": ktc,
                    "dynasty_values": dynasty_values,
                    "trade_values": trade_values,
                    "nflverse": nflverse, "cfb": cfb}
    # Every seed also gets a pre-gzipped twin (.json.gz, gzip -9, deterministic mtime=0).
    # The app fetches the .gz first (DecompressionStream) and falls back to plain .json —
    # this guarantees a small download on ANY host (local dev, no-CDN static hosting) and
    # beats CDN default compression levels; GitHub Pages compresses on the fly, but at a
    # lighter level and only when it feels like it.
    import gzip as _gzip

    def _write_seed(path, obj):
        blob = json.dumps(obj, separators=(",", ":")).encode()
        with open(path, "wb") as f:
            f.write(blob)
        with open(path + ".gz", "wb") as f:
            f.write(_gzip.compress(blob, compresslevel=9, mtime=0))
        return len(blob)

    OUT = args.out_dir.rstrip("/") or "seeds"
    os.makedirs(OUT, exist_ok=True)
    _write_seed(f"{OUT}/triplecrown_seed.json", _encode_fantasy(_fantasy_obj))
    # Sidecar files — lazy-loaded by the app on demand (hosted). Only written when non-empty.
    if nflverse_def_weekly:
        _write_seed(f"{OUT}/triplecrown_seed.def_weekly.json", _encode_defweekly(nflverse_def_weekly))
    if nflverse_ol_weekly:
        _write_seed(f"{OUT}/triplecrown_seed.ol_weekly.json", nflverse_ol_weekly)
    if nflverse_adv_weekly:
        _write_seed(f"{OUT}/triplecrown_seed.adv_weekly.json", nflverse_adv_weekly)
    # Per-game college logs are ~60% of the college payload and are only read when someone
    # opens one rookie's card, so they ride in a sidecar while the season lines and percentiles
    # stay inline (82 KB gz inline vs 219 KB gz together).
    if cfb_logs:
        _write_seed(f"{OUT}/triplecrown_seed.cfb_logs.json", cfb_logs)
    # In-season sidecar: written while the season runs; deleted in the offseason build,
    # when that season's data ships through the normal history/adv_weekly path instead.
    _inseason_path = f"{OUT}/triplecrown_seed.inseason.json"
    if inseason:
        _write_seed(_inseason_path, inseason)
    elif TC_STATE["season_type"] in ("off", "pre"):
        # Retire it only once the frozen nflverse block carries its season: nflverse publishes
        # the post-season files weeks after the Super Bowl, and until the offseason rebuild
        # folds that season in, the sidecar is the only copy of its charts and tables.
        _side_season = _sidecar_season(_inseason_path)
        if _side_season and str(_side_season) not in (nflverse or {}):
            print(f"  (keeping the {_side_season} in-season sidecar: the frozen block does not carry that season yet)")
        else:
            for _p in (_inseason_path, _inseason_path + ".gz"):
                if os.path.exists(_p):
                    try:
                        os.remove(_p)
                    except OSError:
                        pass
    # Playbook is the largest lazy block and is viewed one season at a time, so split it
    # into per-season sidecars the app fetches on demand (a typical user only downloads the
    # current season). Remove any stale combined file from older builds.
    _old_combined = f"{OUT}/triplecrown_seed.coaching.json"
    if os.path.exists(_old_combined):
        try:
            os.remove(_old_combined)
        except OSError:
            pass
    coaching_files = []
    for _s, _blk in sorted(nflverse_coaching.items(), key=lambda kv: kv[0], reverse=True):
        _fn = f"{OUT}/triplecrown_seed.coaching.{_s}.json"
        _write_seed(_fn, _encode_coaching(_blk))
        coaching_files.append(_fn)

    nplayers = sum(len(seed[t][p]) for t in seed for p in seed[t])
    print(f"\nDone (builder {BUILDER_VERSION}). {nplayers} players across {len(TEAMS)} teams.")
    print(f"  • seeds/triplecrown_seed.json (+ .gz twin) → load this in the app via the 📦 Seed button (recommended)")
    if nflverse_def_weekly:
        print("  • seeds/triplecrown_seed.def_weekly.json → lazy sidecar (defensive weekly player cards)")
    if nflverse_ol_weekly:
        print("  • seeds/triplecrown_seed.ol_weekly.json → lazy sidecar (OL weekly week-range charts)")
    if nflverse_adv_weekly:
        print("  • seeds/triplecrown_seed.adv_weekly.json → lazy sidecar (advanced weekly range recompute)")
    if coaching_files:
        print(f"  • seeds/triplecrown_seed.coaching.<season>.json → {len(coaching_files)} per-season lazy sidecars (playbook modal)")
    if cfb_logs:
        print("  • seeds/triplecrown_seed.cfb_logs.json → lazy sidecar (rookie college game logs)")
    print(f"  • {CACHE_DIR}/ → cached raw API responses (delete to force refresh)")
    print(f"\nNext: open the TripleCrown app (index.html). By default it pulls live {args.season}")
    print("projections from Sleeper on load. To use this prebuilt snapshot (with historical")
    print("seasons + advanced stats), click the 📦 Seed button and choose seeds/triplecrown_seed.json")
    print("— no HTML editing needed.")

if __name__ == "__main__":
    main()
