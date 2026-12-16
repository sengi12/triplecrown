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


_EXTRA = {}     # athlete_id → a scored row that missed the board's per-position cut
_THIN = {}      # athlete_id → {seasons, conf, low:{key, n, floor}} for players under the volume floor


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
    # Earlier seasons, for the card's season table (the score reads this season only). The
    # refresh workflow has these cached; a season that cannot be read is simply left out.
    history = {}
    for yr in (season - 2, season - 1):
        try:
            for aid, blk in cfbfastr.build_season(yr, pool).items():
                history.setdefault(aid, {})[str(yr)] = {k: v for k, v in blk.items() if k != "log"}
        except Exception as e:
            if verbose:
                print(f"  college {yr} unavailable for the season tables ({type(e).__name__})")
        _unit_tables(yr)
        cfbfastr._PBP_CACHE.pop(yr, None)
    df = cfbfastr.load_pbp(season)
    _unit_tables(season)
    through = int(df["week"].max()) if len(df) else None
    rows = []
    for aid, block in blocks.items():
        p = pool[aid]
        pos = p["pos"]
        key, floor = MIN_VOLUME[pos]
        seasons = dict(history.get(aid, {}), **{str(season): {k: v for k, v in block.items() if k != "log"}})
        if (block.get(key) or 0) < floor:
            # Too little work to rank (a backup, an injury). Kept aside: if the scouting board
            # ranks him anyway his card still gets the season table, and says why no score.
            _THIN[aid] = {"name": p["name"], "pos": pos, "seasons": seasons, "conf": block.get("conf"),
                          "low": {"key": key, "n": int(block.get(key) or 0), "floor": floor}}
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
                     "stats": {k: v for k, v in block.items() if k not in ("log", "team", "conf", "games", "opp_elo")},
                     "seasons": seasons})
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
        ranked = sorted((r for r in rows if r["pos"] == pos), key=lambda r: -r["score"])
        for i, r in enumerate(ranked):
            r["pos_rank"] = i + 1
        out["players"].extend(ranked[:KEEP[pos]])
        # Scored but outside the board's cut: held for attach_scouting(), which brings back
        # anyone the scouting board ranks (a famous name with an ordinary season).
        for r in ranked[KEEP[pos]:]:
            _EXTRA[r["id"]] = r
    out["players"].sort(key=lambda r: -r["score"])
    for i, r in enumerate(out["players"]):
        r["rank"] = i + 1
    return out


# ── Unit context for linemen and defenders ───────────────────────────────────
# College play-by-play attributes nothing to a blocker or a defender, so the cards of the
# scouting board's linemen and defenders carry what rookie linemen's cards already do: how
# the UNIT he played on did, season by season (ol_unit.py, def_unit.py).
_UNITS = {}          # season → {"ol": {team: row}, "def": {team: row}, "teams": {athlete_id: team}}
OL_SCOUT = ("OT", "OG", "C", "G", "T", "OL", "IOL")


def _unit_tables(season):
    """Stash one season's unit tables and who was on which roster. Fail-soft: a season that
    cannot be read just leaves those cards without that year's row."""
    try:
        import pandas as pd
        from src.cfb import ol_unit, def_unit
        ros = pd.read_parquet(link._cache_remote(link.ROSTER_URL.format(season=season), f"cfb roster {season}"),
                              columns=["athlete_id", "team", "year"])
        ros = ros[ros["athlete_id"].notna()]
        _UNITS[int(season)] = {
            "ol": ol_unit.team_units(season), "def": def_unit.team_units(season),
            "teams": dict(zip(ros["athlete_id"].astype("int64").astype(str), ros["team"])),
            "years": {str(int(a)): int(y) for a, y in zip(ros["athlete_id"], ros["year"]) if y == y and y},
        }
        ol_unit._UNITS.pop(season, None)
        def_unit._UNITS.pop(season, None)
    except Exception as e:
        print(f"  unit context for {season} unavailable ({type(e).__name__}: {e})")


def attach_units(board):
    """Give each ranked lineman / defender the unit rows for the seasons he was on a roster."""
    from src.cfb import ol_unit, def_unit
    for sp in (board.get("scout") or {}).get("players", []):
        pos = sp.get("pos")
        kind = "ol" if pos in OL_SCOUT else "def" if pos in def_unit.DEF_POSITIONS else None
        latest = max(_UNITS) if _UNITS else None
        if latest and sp["id"] in _UNITS[latest]["years"]:
            sp["year"] = _UNITS[latest]["years"][sp["id"]]
        if not kind:
            continue
        rows = []
        for season in sorted(_UNITS):
            team = _UNITS[season]["teams"].get(sp["id"])
            row = _UNITS[season][kind].get(str(team)) if team else None
            if row:
                rows.append({"season": season, "team": str(team), **row})
        if rows:
            sp[kind + "_unit"] = {"schema": ol_unit.SCHEMA if kind == "ol" else def_unit.SCHEMA, "seasons": rows}
    return board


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
        # ESPN grades the class nearer the draft; until then the attribute is empty.
        try:
            if at.get("grade") not in (None, "", 0, "0"):
                out[-1]["grade"] = round(float(at["grade"]), 1)
        except (TypeError, ValueError):
            pass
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
    _rekey(board, scout)
    by_id = {p["id"]: p for p in board["players"]}
    # A ranked prospect is never left without his production numbers because he missed our
    # cut: scored players come back onto the board (at their true position rank), and a
    # player under the volume floor carries his season table and the reason on his row.
    back = [_EXTRA[sp["id"]] for sp in scout if sp["id"] not in by_id and sp["id"] in _EXTRA]
    if back:
        board["players"].extend(back)
        board["players"].sort(key=lambda r: -r["score"])
        for i, r in enumerate(board["players"]):
            r["rank"] = i + 1
        by_id = {p["id"]: p for p in board["players"]}
    for sp in scout:
        thin = _THIN.get(sp["id"]) if sp["id"] not in by_id else None
        if thin:
            sp["seasons"], sp["low"] = thin["seasons"], thin["low"]
            if thin.get("conf"):
                sp["conf"] = thin["conf"]
        mine = by_id.get(sp["id"])
        if mine:
            mine["scout_rank"] = sp["rank"]
            sp["score"] = mine["score"]
            sp["prod_rank"] = mine["pos_rank"]
            if not sp.get("college"):
                sp["college"] = mine.get("college")
    board["scout"] = {"source": "ESPN", "players": scout}
    attach_units(board)
    _project_hits(board)
    return board


def _rekey(board, scout):
    """The scouting board's athlete id is usually the college data's, but not always (a second
    ESPN record for the same player). Where a ranked skill player's id is unknown to us and
    exactly one player of that name and position is, he is that player: his rows are re-keyed
    to the scouting id so the two boards join."""
    import re
    import unicodedata

    def nn(s):
        s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
        return re.sub(r"\b(jr|sr|ii|iii|iv|v)\b|[^a-z]", "", s)
    known = {p["id"] for p in board["players"]} | set(_EXTRA) | set(_THIN)
    names = {}
    for p in board["players"]:
        names.setdefault((nn(p.get("name")), p.get("pos")), []).append(("board", p["id"]))
    for src, d in (("extra", _EXTRA), ("thin", _THIN)):
        for aid, r in d.items():
            names.setdefault((nn(r["name"]), r["pos"]), []).append((src, aid))
    for sp in scout:
        if sp["id"] in known or sp.get("pos") not in POSITIONS:
            continue
        hits = names.get((nn(sp.get("name")), sp["pos"])) or []
        if len(hits) != 1:
            continue
        src, aid = hits[0]
        if src == "board":
            next(p for p in board["players"] if p["id"] == aid)["id"] = sp["id"]
        elif src == "extra":
            _EXTRA[sp["id"]] = dict(_EXTRA.pop(aid), id=sp["id"])
        else:
            _THIN[sp["id"]] = _THIN.pop(aid)


def _project_hits(board):
    """The rookie cards' fantasy-relevance model, run early: draft capital is its strongest
    input, and before the draft the best stand-in is where the scouting board has him. Only
    for players that board ranks — without a rank there is no draft slot to assume. Age and
    testing are unknown until the combine, so the model fills them with its training medians;
    the row is marked projected and the card says so."""
    try:
        from src.cfb import combine
    except Exception:
        return
    for p in board["players"]:
        rank = p.get("scout_rank")
        if not rank:
            continue
        try:
            prof = {"pos": p["pos"], "final": str(board["season"]), "seasons": p.get("seasons") or {}}
            extras = combine.college_extras(prof, 0)
            prob = combine.score(p["pos"], rank, None, None, p.get("wt"), None, None, extras)
            if prob is None:
                continue
            p["prospect"] = {"pick": rank, "projected": True, "age": None, "stats": {}, "pct": {},
                             "prob": prob, "pctl": combine.pctl_of(p["pos"], prob), "x": extras}
        except Exception:
            continue
