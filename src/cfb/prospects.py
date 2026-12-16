"""The next draft class, from this college season — a production board for QB/RB/WR/TE.

What this is: every draft-eligible skill player on a 2026 college roster, run through the SAME
play-by-play tables the rookie cards use (cfbfastr.py), and ranked by how his season compares
with the final college seasons of players who made the NFL (the profiles the seed already
ships). It is a PRODUCTION board: it knows what a player did and against whom, not how he
moves, how he tests or what scouts think. The app says so.

What it is not: linemen and defenders. College play-by-play does not attribute a snap to them,
so there is nothing to rank (ol_unit.py explains the same gap for the rookie cards).

Eligibility is three years out of high school. The roster's class year says so for juniors and
seniors; a third-year sophomore is caught by having been on a roster two seasons earlier.

    python tools/refresh_prospect_board.py        # writes seeds/triplecrown_seed.prospects.json
"""
import os
import time

from src.cfb import link, cfbfastr, percentiles

SCHEMA = "cfb_board_v1"
POSITIONS = ("QB", "RB", "WR", "TE")
KEEP = {"QB": 40, "RB": 50, "WR": 80, "TE": 36}
# A season has to be a starter's season to rank: well above the percentile pools' own floors.
MIN_VOLUME = {"QB": ("dropbacks", 200), "RB": ("rushes", 110), "WR": ("tgt", 55), "TE": ("tgt", 32)}
# How much each headline number counts. Efficiency on real volume first; raw totals least.
WEIGHTS = {
    "QB": {"epa_play": 3, "succ": 2, "ypa": 2, "comp_pct": 1, "sack_pct": 1, "pass_td": 1, "rush_yds": 1},
    "RB": {"dominator": 2, "epa_play": 2, "succ": 2, "ypc": 2, "expl_rate": 2, "rush_share": 1, "tgt_share": 1},
    "WR": {"dominator": 3, "tgt_share": 2, "yptpa": 3, "epa_play": 2, "succ": 1, "ypr": 1, "expl_rate": 1},
}
WEIGHTS["TE"] = WEIGHTS["WR"]
STALE_DAYS = 6
POWER = {"SEC", "Big Ten", "Big 12", "ACC", "FBS Independents"}
GROUP = {"American Athletic", "Sun Belt", "Mountain West", "Mid-American", "Conference USA", "Pac-12"}
LEVEL_FACTOR = {"P4": 1.0, "G5": 0.88, "FCS": 0.7}


def level(conf):
    return "P4" if conf in POWER else "G5" if conf in GROUP else "FCS"


def _fresh_remote(url, label):
    """Like link._cache_remote, but a file older than STALE_DAYS is fetched again: the season
    in progress grows every week, and the cache is otherwise download-once."""
    path = link._md5_cache_path(url)
    if os.path.exists(path) and time.time() - os.path.getmtime(path) > STALE_DAYS * 86400:
        os.remove(path)
    return link._cache_remote(url, label)


def reference_from_profiles(players):
    """Cut points per position and metric from the profiles the seed ships: the last college
    season of every player who reached the NFL pool. Same shape percentiles.rank() reads."""
    pools = {}
    for p in (players or {}).values():
        pos = p.get("pos")
        if pos not in percentiles.METRICS:
            continue
        block = (p.get("seasons") or {}).get(str(p.get("rep") or p.get("final") or ""))
        if not block or not percentiles.qualifies(pos, block):
            continue
        for metric, _ in percentiles.METRICS[pos]:
            v = block.get(metric)
            if v is not None:
                pools.setdefault(pos, {}).setdefault(metric, []).append(v)
    ref = {"steps": percentiles.STEPS, "pos": {}}
    for pos, metrics in pools.items():
        ref["pos"][pos] = {m: {"n": len(vs), "cuts": percentiles._quantiles(vs),
                               "higher_is_better": dict(percentiles.METRICS[pos])[m]}
                           for m, vs in metrics.items()}
    return ref


def eligible(season):
    """{athlete_id: {name, pos, college, year, ht, wt}} for draft-eligible skill players."""
    import pandas as pd
    cols = ["athlete_id", "first_name", "last_name", "team", "weight", "height", "year", "position"]
    df = pd.read_parquet(_fresh_remote(link.ROSTER_URL.format(season=season), f"cfb roster {season}"), columns=cols)
    df = df[df["position"].isin(POSITIONS) & df["athlete_id"].notna()]
    earlier = set()
    try:
        old = pd.read_parquet(link._cache_remote(link.ROSTER_URL.format(season=season - 2),
                                                 f"cfb roster {season - 2}"), columns=["athlete_id"])
        earlier = set(old["athlete_id"].dropna().astype("int64").astype(str))
    except Exception:
        pass
    out = {}
    for r in df.itertuples(index=False):
        aid = str(int(r.athlete_id))
        yr = int(r.year) if r.year == r.year and r.year is not None and 1 <= int(r.year) <= 6 else None
        if not ((yr and yr >= 3) or aid in earlier):
            continue
        name = f"{r.first_name or ''} {r.last_name or ''}".strip()
        if not name:
            continue
        out[aid] = {"athlete_id": aid, "name": name, "pos": r.position, "college": r.team, "year": yr,
                    "ht": int(r.height) if r.height == r.height and r.height else None,
                    "wt": int(r.weight) if r.weight == r.weight and r.weight else None}
    return out


def build(season, ref, verbose=True):
    """The board for the draft after `season`'s college season."""
    season = int(season)
    pool = eligible(season)
    if verbose:
        print(f"  prospect board: {len(pool)} draft-eligible skill players on {season} rosters")
    path = link._md5_cache_path(cfbfastr.PBP_URL.format(season=season))
    if os.path.exists(path) and time.time() - os.path.getmtime(path) > STALE_DAYS * 86400:
        os.remove(path)
    blocks = cfbfastr.build_season(season, pool)
    df = cfbfastr.load_pbp(season)
    through = int(df["week"].max()) if len(df) else None
    rows = []
    for aid, block in blocks.items():
        p = pool[aid]
        pos = p["pos"]
        key, floor = MIN_VOLUME[pos]
        if (block.get(key) or 0) < floor:
            continue
        pct, sw, sv = {}, 0, 0
        for metric, w in WEIGHTS[pos].items():
            r = percentiles.rank(ref, pos, metric, block.get(metric))
            if r is None:
                continue
            pct[metric] = r
            sw += w
            sv += w * r
        if not sw:
            continue
        rows.append({"id": aid, "name": p["name"], "pos": pos, "college": block.get("team") or p["college"],
                     "conf": block.get("conf"), "year": p["year"], "ht": p["ht"], "wt": p["wt"],
                     "games": block.get("games"), "opp_elo": block.get("opp_elo"),
                     "raw": round(sv / sw, 1), "pct": pct,
                     "stats": {k: v for k, v in block.items() if k not in ("log", "team", "conf", "games", "opp_elo")}})
    # Level of competition. Opponent Elo is only trustworthy between FBS teams (an FCS slate
    # reads as strong as the Big Ten's), so the level comes from the conference: the power
    # conferences count in full, the rest of FBS a little less, FCS and below a lot less. Inside
    # FBS the slate's Elo then moves the score by up to 8% either way.
    elos = sorted(r["opp_elo"] for r in rows if r["opp_elo"] is not None and level(r["conf"]) != "FCS")
    for r in rows:
        lvl = level(r["conf"])
        s = 0.5
        if lvl != "FCS" and elos and r["opp_elo"] is not None:
            s = sum(1 for e in elos if e <= r["opp_elo"]) / len(elos)
        r["level"] = lvl
        r["sched"] = round(s * 100) if lvl != "FCS" else None
        r["score"] = round(r["raw"] * LEVEL_FACTOR[lvl] * (0.92 + 0.16 * s), 1)
    out = {"schema": SCHEMA, "class": season + 1, "season": season, "through_week": through,
           "built": time.strftime("%Y-%m-%d", time.gmtime()), "ref_n": {p: max((m["n"] for m in ref["pos"].get(p, {}).values()), default=0) for p in POSITIONS},
           "weights": WEIGHTS, "min_volume": {p: list(v) for p, v in MIN_VOLUME.items()}, "players": []}
    for pos in POSITIONS:
        best = sorted((r for r in rows if r["pos"] == pos), key=lambda r: -r["score"])[:KEEP[pos]]
        for i, r in enumerate(best):
            r["pos_rank"] = i + 1
        out["players"].extend(best)
    out["players"].sort(key=lambda r: -r["score"])
    for i, r in enumerate(out["players"]):
        r["rank"] = i + 1
    return out


# ── The scouting board ───────────────────────────────────────────────────────
# ESPN publishes its ranked board for the coming draft on the same public API the app already
# reads for game data: overall rank, position rank, measurements — every position, linemen and
# defenders included, which the production board cannot do. Its athlete id is the same number
# as the college data's, so the two boards join exactly. Only the facts are taken (rank, name,
# position, school, size); ESPN's written scouting reports are theirs and are not copied.
ESPN_DRAFT = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/{year}/draft/athletes"


def _get_json(url, timeout=25):
    import json
    import urllib.request
    req = urllib.request.Request(url.replace("http://", "https://"), headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def scouting_board(draft_year, verbose=True):
    """[{id, rank, pos_rank, name, pos, college, ht, wt}] in rank order, or [] when ESPN has
    not published one (or cannot be reached — the production board stands on its own)."""
    from concurrent.futures import ThreadPoolExecutor
    try:
        refs, page = [], 1
        while page <= 12:
            d = _get_json(f"{ESPN_DRAFT.format(year=draft_year)}?limit=100&page={page}")
            refs += [i["$ref"] for i in d.get("items", []) if i.get("$ref")]
            if page >= (d.get("pageCount") or 1):
                break
            page += 1
        with ThreadPoolExecutor(6) as ex:
            athletes = list(ex.map(_get_json, refs))
        colleges = {}
        for a in athletes:
            ref = (a.get("college") or {}).get("$ref")
            if ref and ref not in colleges:
                colleges[ref] = None
        with ThreadPoolExecutor(6) as ex:
            for ref, c in zip(list(colleges), ex.map(lambda u: _try(_get_json, u), list(colleges))):
                colleges[ref] = (c or {}).get("name") or (c or {}).get("shortName")
    except Exception as e:
        if verbose:
            print(f"  scouting board unavailable ({type(e).__name__}: {e})")
        return []
    out = []
    for a in athletes:
        at = {x.get("name"): x.get("value") for x in a.get("attributes") or []}
        if not at.get("overall") or not a.get("displayName"):
            continue
        cid = ((a.get("athlete") or {}).get("$ref") or "").split("/athletes/")[-1].split("?")[0]
        out.append({"id": cid or str(a.get("id")), "rank": int(at["overall"]),
                    "pos_rank": int(at["rank"]) if at.get("rank") else None,
                    "name": a["displayName"], "pos": (a.get("position") or {}).get("abbreviation"),
                    "college": colleges.get((a.get("college") or {}).get("$ref")),
                    "ht": int(a["height"]) if a.get("height") else None,
                    "wt": int(a["weight"]) if a.get("weight") else None})
    out.sort(key=lambda r: r["rank"])
    if verbose:
        print(f"  scouting board: {len(out)} ranked prospects from ESPN for {draft_year}")
    return out


def _try(fn, *a):
    try:
        return fn(*a)
    except Exception:
        return None


def attach_scouting(board, scout):
    """Join the two boards on the athlete id, both ways."""
    if not scout:
        return board
    by_id = {p["id"]: p for p in board["players"]}
    for sp in scout:
        mine = by_id.get(sp["id"])
        if mine:
            mine["scout_rank"] = sp["rank"]
            sp["score"] = mine["score"]
            sp["prod_rank"] = mine["pos_rank"]
            if not sp.get("college"):
                sp["college"] = mine.get("college")
    board["scout"] = {"source": "ESPN", "players": scout}
    return board
