#!/usr/bin/env python3
"""Refresh only the parts of the seed that are actually stale, then refuse to ship a bad one.

WHY THIS EXISTS
    build_seed.py rebuilds everything (its --refresh flags are per-source, but a human has
    to pick them). Running it unattended on a schedule would re-scrape a dozen sources daily
    to pick up the one that changed — rude to those sites, slow, and far more likely to trip
    a rate limit or a bot filter. This script decides staleness per source instead.

    It would also be DANGEROUS, which is the real reason for this script. Several build steps
    degrade to an empty result when a scrape fails: build_ecr() prints a warning and returns
    {} if FantasyPros blocks the request. A human running the build sees that warning. A cron
    job does not — it would quietly commit a seed with no rankings in it, overwriting good
    data with nothing.

HOW IT WORKS
    Two ideas, neither of which requires changing build_seed.py:

    1. SELECTIVE CACHE INVALIDATION. Every fetcher in build_seed.py follows the pattern
       `if not refresh and os.path.exists(cache_path): use cache`. A cache MISS therefore
       forces a fetch regardless of any flag. So to refresh exactly one source, delete exactly
       that source's cache entries and run a plain build. Nothing else touches the network.

    2. VALIDATE BEFORE COMMIT. The previous seed is kept, the new one is compared against it,
       and anything that looks like data loss aborts the run and restores the old seed. The
       default posture is "keep yesterday's good data", never "ship today's empty data".

FRESHNESS
    nflverse publishes a timestamp.json per release, so its cadence is READ, not guessed —
    which matters because its sections update on different schedules. Everything else uses a
    simple interval, because those sources publish no freshness signal.

USAGE
    python tools/seed_refresh.py --check            # what's stale? (no network writes, no build)
    python tools/seed_refresh.py                    # refresh what's due, validate, write
    python tools/seed_refresh.py --force ecr,ktc    # refresh these regardless of schedule
    python tools/seed_refresh.py --dry-run          # decide + report, but don't build
    python tools/seed_refresh.py --carried-due      # which carried refits (trade values, market model) are owed
"""
import argparse
import calendar
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "cache")
SEEDS = os.path.join(ROOT, "seeds")
SEED_MAIN = os.path.join(SEEDS, "triplecrown_seed.json")
STATE_PATH = os.path.join(SEEDS, "refresh-state.json")

DAY = 86400

SIDECAR_INSEASON = os.path.join(SEEDS, "triplecrown_seed.inseason.json")


def _seed_state():
    """The committed seed's NFL-state block: {season, season_type, week} (best-effort)."""
    try:
        with open(SEED_MAIN) as f:
            j = json.load(f)
        st = j.get("state") or {}
        y = int(st.get("season") or j.get("season") or 0)
        if 2000 <= y <= 2100:
            return {"season": y, "season_type": str(st.get("season_type") or "off"),
                    "week": int(st.get("week") or 0)}
    except Exception:
        pass
    t = time.gmtime()
    return {"season": t.tm_year - 1 if t.tm_mon < 3 else t.tm_year,
            "season_type": "off", "week": 0}


_SEED_STATE = _seed_state()
_CUR_SEASON = _SEED_STATE["season"]

# ── Source manifest ───────────────────────────────────────────────────────────
# `paths`    cache entries to delete (relative to cache/), globs allowed
# `every`    minimum seconds between refreshes; None = never on a schedule
# `why`      shown in the report so a run explains itself
#
# Cadences are set to how often the SOURCE actually changes, not how often we'd like fresh
# data. Scraping a monthly page daily gets you the same bytes and a worse reputation.
SOURCES = {
    "sleeper": {
        "paths": ["players.json", "proj_*.json", "stats_*.json", "weekly"],
        "every": 1 * DAY,
        "why": "Sleeper players/projections/stats — ADP and rosters move daily",
    },
    "ecr": {
        "paths": ["fantasypros"],
        "every": 7 * DAY,
        "why": "FantasyPros ECR — experts re-rank weekly in season",
    },
    # The chart is republished monthly, on no fixed day. A 30-day interval anchors to whenever
    # the last refresh happened, not to the post: refreshed on 20 November, it would first see
    # December's chart on 20 December, three weeks stale for most of every month. The look is
    # two requests (the tag index, then the newest article), so look weekly and a new chart
    # lands within seven days of going up. An unchanged month rebuilds to the same block.
    "dynasty": {
        "paths": ["dynasty"],
        "every": 7 * DAY,
        "why": "FantasyPros dynasty trade chart — republished monthly on no fixed day, so looked for weekly",
    },
    "ktc": {
        "paths": ["ktc"],
        "every": 30 * DAY,
        "why": "KeepTradeCut player id map — only changes as players enter the league",
    },
    "contracts": {
        # The position tables only. cache/contracts/players/ holds one page per player, keyed
        # by his summary line (APY, total, FA year), so a deal that moved re-reads itself and
        # the other eight hundred stay put. Wiping the whole directory — which this did until
        # 2026-11-02 — sent every refresh to fetch all of them cold, and once OverTheCap
        # slowed down that was more than the job's ninety minutes: the run was killed, no
        # state advanced, no cache was saved, and the next run did it all again.
        "paths": ["contracts/*.json"],
        "every": 14 * DAY,
        "why": "OverTheCap contracts — signings land year-round, heaviest in March",
    },
    # The HISTORICAL block: five completed seasons of advanced metrics, OL grades, coaching
    # charting. Completed seasons do not change, so this only needs to move in the OFFSEASON,
    # when the season that just ended gets folded in (nflverse finishes publishing pbp
    # participation / FTN / snap counts for it through February). During the season nflverse
    # republishes pbp, rosters and snap counts nightly; timestamp-driven staleness would wipe
    # and rebuild all five seasons nearly every day (a full ~1 GB re-download under the job
    # timeout) for data that is not changing. The CURRENT season lives in the `inseason`
    # sidecar below, which is what updates weekly while games are being played.
    "nflverse": {
        "paths": ["nflverse"],
        "every": None,          # driven by upstream timestamps, see nflverse_stale()
        "offseason_only": True, # completed seasons only move between the Super Bowl and kickoff
        # Even when a watched release moves, a full rebuild wipes cache/nflverse and
        # re-snapshots LIVING inputs (historical contracts, players) into frozen-season
        # outputs — so back-to-back rebuilds always differ a little. Damping bounds that
        # churn: at most one historical rebuild a week, whatever upstream does.
        "min_gap": 7 * DAY,
        "why": "nflverse advanced metrics — rebuilt when a release changes, at most weekly, offseason only",
    },
    "sharp": {
        "paths": ["sharp"],
        "every": 30 * DAY,
        "why": "Warren Sharp splits + strength of schedule — season-stable",
    },
    "coordinators": {
        "paths": ["coordinators"],
        "every": 30 * DAY,
        "why": "Wikipedia coordinators/head coaches — changes in hiring season",
    },
    # College prospect profiles for the incoming rookie class (src/cfb/).
    #
    # This was 180 days on the assumption that a rebuild was expensive — the underlying
    # cfbfastR parquets are ~110-130 MB per season. Measured, that assumption is wrong: the
    # build's cache key is a hash of the linked athlete ids, so an unchanged rookie set is a
    # plain JSON read. A no-op refresh takes 0.02s and touches no parquet at all.
    #
    # With the cost gone, the argument for a long interval goes with it, and a real argument
    # against it appears: a fixed interval anchors to whenever it last ran, not to the draft.
    # Land a 180-day tick in January and the next one is July — after most dynasty rookie
    # drafts. A rookie with no college profile during rookie-draft season is exactly the
    # failure this feature exists to prevent. The class is not fixed on draft night either;
    # Sleeper keeps adding UDFAs and camp signings through the summer, and each one changes
    # the id set and so needs a rebuild to get a profile.
    #
    # 90 days is ~4 runs a year and guarantees a rebuild within three months of the draft
    # whatever the phase. The honest trigger would be "the rookie id set changed" rather than
    # elapsed time — the cache key already encodes precisely that — but this scheduler has no
    # event triggers, and at 0.02s a wasted tick costs nothing worth engineering around.
    # Since the veteran extension (profiles.build_all) the block is one bucket per rookie
    # year, each cached on its own id set — a roster move only rebuilds the class it touches.
    "cfb": {
        "paths": ["cfb"],
        "every": 90 * DAY,
        "why": "cfbfastR college production — rookie set keeps growing through the summer",
    },
    # The TC veteran projection model's inputs (nflverse weekly stats + ffopportunity XFP).
    # The prior-season stats it scores from are frozen once a season ends; what actually
    # moves between builds is the DESTINATION context — a signing or trade changes
    # team_changed/dest_vacated for everyone involved. The Sleeper player DB that carries
    # those teams refreshes on its own cadence; this entry just makes sure the model's raw
    # stat downloads themselves get re-pulled now and then (upstream stat corrections land
    # for weeks after a season wraps). Weekly, cheap, and build_seed's tcproj block is
    # fail-soft + floor-guarded (MIN_SCORED) so a bad pull can't silently gut the block.
    "tcproj": {
        "paths": ["tcproj"],
        "every": 7 * DAY,
        "why": "TC projection model inputs — stat corrections + roster-movement context",
    },
    # Offseason roster movement, derived from nflverse rosters/draft/trades. This used to be
    # Spotrac, which could never be scheduled: it answers 403 to datacenter IPs, and a blocked
    # fetch would have emptied the tab. nflverse has no bot protection, so it now runs here
    # like everything else. Weekly is generous — the draft and trade feeds move in bursts, and
    # rosters churn all season.
    "roster_moves": {
        "paths": ["nflverse_moves"],
        "every": None,          # upstream-driven, like nflverse
        "upstream": ["rosters", "draft_picks", "trades"],
        "why": "nflverse rosters/draft/trades — rebuilt only when one of those feeds moves",
    },
    # The current-season sidecar (seeds/triplecrown_seed.inseason.json), UPSTREAM-DRIVEN
    # in-season. It was weekly, then a 6-hour clock — and a clock is the wrong instrument:
    # nflverse posts a game's pbp at an irregular hour the morning after (its workflow
    # fires at 05:33 UTC after TNF/SNF/MNF, 09:03 daily, 22:03/00:07 UTC on Sunday, each
    # delayed by GitHub's queue), and a clock either rebuilt for nothing or sat on
    # Wednesday's data all weekend. So the refresher watches the releases the sidecar is
    # built from (SIDECAR_UPSTREAM) and rebuilds when one of them has moved since the last
    # bake — with a daily ceiling in case timestamp.json is ever unreachable or wrong.
    # The workflow wakes every two hours in season to look; a look costs nothing.
    #
    # EVERY file the sidecar reads has to be listed here, not just the pbp. The nflverse cache
    # is download-once (nflverse._cache_remote reuses whatever exists), so a release this
    # source WATCHES but does not INVALIDATE triggers a rebuild that re-reads the old copy.
    # That is what happened from September to 2026-11-23: only pbp/roster/games were listed,
    # so snap counts, Next Gen Stats and PFR's weekly files stayed at whatever a forced
    # `nflverse` wipe had last fetched — the sidecar recorded today's release stamps, the pulse
    # said "current", and weeks of snaps / NGS / defender logs were missing until someone
    # forced the five-season rebuild by hand. The aux cache names files `<md5>_<basename>`,
    # hence the leading globs. Only the current season's files, plus the handful of
    # season-spanning ones (NGS, PFR season tables, the players id map) that carry it.
    "inseason": {
        "paths": [f"nflverse/raw/pbp/pbp_{_CUR_SEASON}.csv.gz",
                  f"nflverse/raw/aux/*_roster_{_CUR_SEASON}.csv",
                  f"nflverse/raw/aux/*_roster_weekly_{_CUR_SEASON}.parquet",
                  "nflverse/raw/aux/*_games.csv",
                  # snap_counts: the snap tracker, snap share on every player-week
                  f"nflverse/raw/aux/*_snap_counts_{_CUR_SEASON}.parquet",
                  # pfr_advstats: defender logs, QB accuracy band, pressure rates
                  f"nflverse/raw/aux/*_advstats_week_*_{_CUR_SEASON}.parquet",
                  "nflverse/raw/aux/*_advstats_season_*.csv",
                  # nextgen_stats: one file per stat family, every season in it
                  "nflverse/raw/aux/*_ngs_*.csv.gz",
                  # ftn_charting: nflverse.py also re-fetches this one itself, but keys that on
                  # the CALENDAR year — which stops matching the season on 1 January
                  f"nflverse/raw/aux/*_ftn_charting_{_CUR_SEASON}.csv",
                  f"nflverse/raw/aux/*_stats_player_week_{_CUR_SEASON}.parquet",
                  # PFR id → GSIS id: without a fresh copy a mid-season call-up's snaps never join
                  "nflverse/raw/aux/*_players.parquet"],
        "every": 1 * DAY,       # ceiling only — the trigger is an upstream release moving
        "upstream": ["pbp", "nextgen_stats", "snap_counts", "pfr_advstats", "ftn_charting"],
        "in_season_only": True,     # dormant in the offseason — nothing is moving
        "why": "current-season nflverse sidecar — rebuilt when an nflverse release it reads moves",
    },
}

# The releases the in-season sidecar is built from (mirrors src/nflverse/inseason.py's
# SIDECAR_UPSTREAM — kept as a literal here so this script stays stdlib-only and can run
# as the workflow's pre-install probe). pbp is the game itself; nextgen_stats the morning-after
# tracking data; snap_counts / pfr_advstats / ftn_charting the per-game companions.
SIDECAR_UPSTREAM = SOURCES["inseason"]["upstream"]

# nflverse releases whose movement means the HISTORICAL block's inputs changed. Each exposes
# a timestamp.json, so we compare the published timestamp to what we saw last time rather
# than assuming a cadence.
#
# players / rosters / weekly_rosters are deliberately NOT here any more: their release
# timestamps move near-daily in August (camp churn) and nightly in season, while the
# completed-season files inside them are frozen. Watching them meant the historical block
# rebuilt almost every day — a ~50-minute full re-download whose only output change was
# living inputs (today's contracts table, roster snapshots) being re-photographed into
# frozen-season percentiles: a one-point OL-percentile wiggle committed and deployed daily.
# Those living feeds have their own consumers with their own cadences (roster_moves watches
# rosters/draft_picks/trades; tcproj and sleeper carry current-season context).
NFLVERSE_RELEASES = [
    "pbp", "pbp_participation", "pfr_advstats", "nextgen_stats",
    "ftn_charting", "snap_counts",
]
NFLVERSE_TS = "https://github.com/nflverse/nflverse-data/releases/download/{tag}/timestamp.json"

# ── Seed guards ───────────────────────────────────────────────────────────────
# A rebuilt seed is compared against the previous one before it is allowed to stand.
# `min_ratio` is how much of the previous entry count must survive; anything less is treated
# as a failed scrape rather than as real change. These are intentionally loose enough to
# allow genuine movement (players retire, charts get trimmed) and tight enough to catch a
# source returning nothing.
GUARDS = {
    # The college block is optional and fail-soft in build_seed.py; guarding it as never_empty
    # would turn a missing pandas into a rejected build.
    "cfb":            {"min_ratio": 0.70, "never_empty": False},
    "ecr":            {"min_ratio": 0.80, "never_empty": True},
    "contracts":      {"min_ratio": 0.80, "never_empty": True},
    "dynasty_values": {"min_ratio": 0.70, "never_empty": True},
    "ktc":            {"min_ratio": 0.80, "never_empty": True},
    "sharp":          {"min_ratio": 0.70, "never_empty": True},
    "seed":           {"min_ratio": 0.90, "never_empty": True},
    "history":        {"min_ratio": 0.90, "never_empty": True},
    "nflverse":       {"min_ratio": 0.80, "never_empty": True},
    "coordinators":   {"min_ratio": 0.70, "never_empty": True},
    # `additions` only empties when an nflverse roster csv fails to download (build_additions
    # returns {} on any fetch error) — it does NOT fold into history — so it is guarded.
    "additions":      {"min_ratio": 0.50, "never_empty": True},
    "sos":            {"min_ratio": 0.80, "never_empty": True},
    "hc_history":     {"min_ratio": 0.80, "never_empty": True},
}

# Blocks that are dicts of per-source sub-tables, each fetched by its own request. The total
# can stay above its floor while one sub-table silently comes back empty (one FantasyPros
# format rate-limited, one Sharp page blocked, one OverTheCap position page refused): check
# every sub-key that existed before against its own previous size.
SUBKEY_GUARDS = {
    "ecr":   0.80,   # one entry per ranking format
    "sharp": 0.70,   # one entry per Sharp table
}


def log(msg=""):
    print(msg, flush=True)


def load_state():
    try:
        with open(STATE_PATH) as f:
            return json.load(f)
    except Exception:
        return {"sources": {}, "nflverse": {}}


def save_state(state):
    os.makedirs(SEEDS, exist_ok=True)
    state["updated_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    with open(STATE_PATH, "w") as f:
        json.dump(state, f, indent=2, sort_keys=True)
        f.write("\n")


def fetch_text(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": "TripleCrown-seed-refresh"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def nflverse_stale(state, tags=None, bucket="nflverse"):
    """Ask each nflverse release when it was last published; stale if any moved.

    Returns (is_stale, latest_timestamps, notes). A release we cannot reach is NOT treated as
    stale — an outage should not trigger a full rebuild against half-missing data.

    `tags` selects which releases to watch and `bucket` which slot in the state file records
    them, so two sources can watch overlapping sets without clobbering each other's history.
    """
    seen = state.get(bucket, {})
    latest, changed, notes = {}, [], []
    for tag in (tags or NFLVERSE_RELEASES):
        try:
            ts = json.loads(fetch_text(NFLVERSE_TS.format(tag=tag)))["last_updated"]
        except Exception as e:
            notes.append(f"{tag}: unreachable ({type(e).__name__}) — treated as unchanged")
            if tag in seen:
                latest[tag] = seen[tag]
            continue
        latest[tag] = ts
        if seen.get(tag) != ts:
            changed.append(f"{tag} → {ts}")
    return bool(changed), latest, notes + [f"changed: {c}" for c in changed]


_TZ_OFFSETS = {"EST": -5, "EDT": -4, "CST": -6, "CDT": -5, "MST": -7, "MDT": -6,
               "PST": -8, "PDT": -7, "UTC": 0, "GMT": 0}


def parse_nflverse_ts(ts):
    """'2026-09-11 10:01:38 EDT' → epoch seconds (None when unparseable)."""
    try:
        date, clock, tz = str(ts).strip().split()
        wall = calendar.timegm(time.strptime(f"{date} {clock}", "%Y-%m-%d %H:%M:%S"))
        return wall - _TZ_OFFSETS.get(tz.upper(), -4) * 3600
    except Exception:
        return None


def _short_ts(ts):
    """'2026-09-11 10:01:38 EDT' → 'Fri 09-11 10:01 EDT'; a missing stamp is '—'."""
    if not ts:
        return "—"
    e = parse_nflverse_ts(ts)
    if e is None:
        return str(ts)
    tz = str(ts).split()[-1]
    return time.strftime("%a %m-%d %H:%M", time.gmtime(e + _TZ_OFFSETS.get(tz.upper(), -4) * 3600)) + " " + tz


def _age(e, now):
    if e is None:
        return ""
    h = max(0.0, (now - e) / 3600)
    return f"{h * 60:.0f}m ago" if h < 1 else f"{h:.1f}h ago" if h < 48 else f"{h / 24:.1f}d ago"


def sidecar_provenance():
    """What the committed sidecar says about itself: {asof, weeks, games, upstream}."""
    try:
        with open(SIDECAR_INSEASON) as f:
            side = json.load(f)
    except Exception:
        return None
    return {"asof": side.get("asof"), "weeks": side.get("weeks") or [],
            "games": side.get("games") or {}, "upstream": side.get("upstream") or {}}


def pulse_lines(published, now):
    """The nflverse pulse: for each release the live sidecar reads, when nflverse last
    published it vs. the stamp the sidecar was built from; then which games the sidecar's
    plays actually cover. Plain text lines (also rendered to the Actions step summary)."""
    side = sidecar_provenance()
    if not published and not side:
        return []
    built = (side or {}).get("upstream") or {}
    lines = ["nflverse pulse — the live sidecar's inputs (stamps in ET, as nflverse writes them)",
             f"  {'release'.ljust(15)} {'nflverse published'.ljust(30)} {'sidecar built from'.ljust(22)} status"]
    for tag in SIDECAR_UPSTREAM:
        pub, was = published.get(tag), built.get(tag)
        pe = parse_nflverse_ts(pub) if pub else None
        if not pub:
            status = "unreachable"
        elif not was:
            status = "no stamp in sidecar (built before provenance)"
        elif pub == was:
            status = "current"
        else:
            status = "MOVED — rebuild pending"
        lines.append(f"  {tag.ljust(15)} {(_short_ts(pub) + ('  ' + _age(pe, now) if pe else '')).ljust(30)} "
                     f"{_short_ts(was).ljust(22)} {status}")
    if side:
        games = [(d, wk, a, h) for wk, gl in (side.get("games") or {}).items() for a, h, d in gl]
        games.sort(reverse=True)
        baked = side.get("asof") or "?"
        try:
            be = calendar.timegm(time.strptime(baked, "%Y-%m-%dT%H:%M:%SZ"))
            baked_s = f"{time.strftime('%a %m-%d %H:%M UTC', time.gmtime(be))} ({_age(be, now)})"
        except Exception:
            baked_s = baked
        wk = side.get("weeks") or []
        lines.append(f"  sidecar baked {baked_s} · weeks {wk[0]}–{wk[-1]}" if wk else f"  sidecar baked {baked_s} · no plays yet")
        if games:
            by_day = {}
            for d, wk_, a, h in games:
                by_day.setdefault(d, []).append(f"{a}@{h}")
            days = sorted(by_day, reverse=True)[:2]
            for d in days:
                try:
                    lab = time.strftime("%a %m-%d", time.strptime(d, "%Y-%m-%d"))
                except Exception:
                    lab = d
                lines.append(f"    plays through {lab}: {', '.join(by_day[d])}" if d == days[0]
                             else f"    and {lab}: {', '.join(by_day[d])}")
            lines.append(f"    {len(games)} game{'s' if len(games) != 1 else ''} in the file")
    return lines


def step_summary(lines):
    """Mirror the pulse into the GitHub Actions run page, so 'did the game land?' is
    answered from the workflow list without opening a log."""
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not path or not lines:
        return
    try:
        with open(path, "a") as f:
            f.write("### " + lines[0] + "\n\n```\n" + "\n".join(lines[1:]) + "\n```\n")
    except Exception:
        pass


def upstream_damped(name, spec, state, now):
    """Upstream moved, but this source rebuilt recently enough that another full rebuild
    isn't worth its cost yet (see the nflverse min_gap note). → (damped, reason). The
    caller must NOT record the new upstream timestamps when damped — the movement has to
    stay visible so the rebuild fires once the gap has passed."""
    gap = spec.get("min_gap")
    if not gap:
        return False, ""
    last = state.get("sources", {}).get(name, {}).get("last", 0)
    age = now - last
    if last and age < gap:
        return True, f"upstream moved, but rebuilt {age / DAY:.1f}d ago (min gap {gap / DAY:.0f}d) — damped"
    return False, ""


# A source whose block failed its guard keeps its cadence anchor so it is retried — but not
# on every look. KeepTradeCut's page changed shape on 2026-08-22; from the day its 30-day
# interval lapsed (09-21) it was "due" on every wake-up, failed, was held back, and was due
# again half an hour later. The probe never once said "Nothing is stale", so for two months
# every look installed pandas, rebuilt the seed, ran the twelve-minute suite and fetched
# keeptradecut.com again. A held-back source now waits this long between attempts.
RETRY_GAP = 1 * DAY

# The same idea for the in-season sidecar, on a shorter leash. A rebuilt sidecar that fails
# its guard (a companion file that would not download) is rolled back and its upstream
# stamps are left unconsumed, so the very next look sees "moved" again and rebuilds again.
# That was bounded by how rarely a look arrived; now that the workflow watches every ten
# minutes and each run hands over to the next, it would be a rebuild every quarter of an
# hour for as long as the file stayed broken. Half an hour between attempts still lands a
# fixed upstream promptly.
SIDECAR_RETRY_GAP = 30 * 60


def due(name, spec, state, now):
    """Is this source due for a refresh?  → (bool, reason)"""
    if spec["every"] is None and name != "nflverse":
        return False, "manual-only"
    tried = state.get("sources", {}).get(name, {}).get("attempt", 0)
    if tried and 0 <= now - tried < RETRY_GAP:
        return False, (f"held back {(now - tried) / 3600:.0f}h ago (its guard kept the previous block) "
                       f"— next attempt {RETRY_GAP / DAY:.0f}d after that one")
    last = state.get("sources", {}).get(name, {}).get("last", 0)
    age = now - last
    if last == 0:
        return True, "never refreshed"
    if spec["every"] is not None and age >= spec["every"]:
        return True, f"{age / DAY:.1f}d old (limit {spec['every'] / DAY:.0f}d)"
    return False, f"fresh ({age / DAY:.1f}d of {spec['every'] / DAY:.0f}d)" if spec["every"] else "manual-only"


# ── Carried artifacts ─────────────────────────────────────────────────────────
# seeds/trade_values.json and seeds/market_model.json are refit by their own crawlers
# (tools/trade_corpus.py, tools/draft_corpus.py) and baked into the seed by the next build.
# They used to be pinned to ONE cron slot each — "the 06:37 run", "Monday's 13:17 run" — read
# off github.event.schedule. GitHub delivers a scheduled run hours late or not at all (in
# December 2026: 3-6 of the ~26 looks asked for per day), and a late run of a different cron
# line does not carry the pinned slot's schedule string, so the refits simply did not happen:
# the market model missed three Mondays running. They are due on elapsed time instead, read
# from the state file, so whichever run comes next picks them up.
CARRIED = {
    "trade_values": 20 * 3600,          # daily, with slack so it does not drift an hour a day
    "market_model": int(6.5 * DAY),     # weekly
}


# A refit whose step FAILED stays due — but not on the very next look. With a run always
# watching, "due again at once" would be the crawl, the install and the failure every few
# minutes until someone fixed it; a failed refit waits this long before its next attempt.
CARRIED_RETRY_GAP = 6 * 3600


def carried_due(state, now, forced=()):
    """Which carried artifacts are owed a refit → [names], in CARRIED order."""
    out = []
    for name, every in CARRIED.items():
        entry = (state.get("carried") or {}).get(name, {})
        last, tried = entry.get("last", 0), entry.get("attempt", 0)
        if name in forced:
            out.append(name)
        elif tried and 0 <= now - tried < CARRIED_RETRY_GAP:
            continue
        elif not last or now - last >= every:
            out.append(name)
    return out


def invalidate(spec):
    """Delete this source's cache entries so the next build re-fetches exactly them."""
    removed = []
    for pat in spec["paths"]:
        for p in glob.glob(os.path.join(CACHE, pat)):
            if os.path.isdir(p):
                shutil.rmtree(p, ignore_errors=True)
            else:
                try:
                    os.remove(p)
                except OSError:
                    continue
            removed.append(os.path.relpath(p, CACHE))
    return removed


def block_size(node):
    """A comparable 'how much is in here' number for a seed block."""
    if isinstance(node, dict):
        return sum(block_size(v) for v in node.values()) if node else 0
    if isinstance(node, list):
        return len(node)
    return 1


def measure(seed):
    return {k: block_size(v) for k, v in seed.items()}


def ecr_list_complete(table, min_players=150):
    """Is an ECR table a whole consensus list — ranks 1..N with (nearly) nothing missing?
    {key: {rank_ecr, ...}}. A trimmed list is complete; a blocked or half-loaded page is not."""
    if not isinstance(table, dict) or len(table) < min_players:
        return False
    ranks = set()
    for v in table.values():
        r = (v or {}).get("rank_ecr") if isinstance(v, dict) else None
        if isinstance(r, (int, float)) and r >= 1:
            ranks.add(int(r))
    n = len(table)
    if not ranks or max(ranks) != n:
        return False
    return len(ranks) >= 0.95 * n


def validate(old, new):
    """Compare a rebuilt seed against the previous one. → (ok, problems, warnings)"""
    problems, warnings = [], []
    if not isinstance(new, dict) or not new:
        return False, ["new seed is empty or not an object"], []

    before, after = measure(old) if old else {}, measure(new)

    for key, guard in GUARDS.items():
        was, now = before.get(key, 0), after.get(key, 0)
        if guard["never_empty"] and was > 0 and now == 0:
            problems.append(f"{key}: {was} → 0 (block emptied — almost certainly a failed fetch)")
            continue
        if was > 0 and now < was * guard["min_ratio"]:
            problems.append(
                f"{key}: {was} → {now} "
                f"({100 * now / was:.0f}% of previous, floor is {100 * guard['min_ratio']:.0f}%)"
            )
        elif was > 0 and now < was:
            warnings.append(f"{key}: {was} → {now} (down {100 * (1 - now / was):.1f}%, within tolerance)")

    # Sub-table guards (see SUBKEY_GUARDS): a format / table that existed before must still
    # be there at most modestly smaller.
    for key, ratio in SUBKEY_GUARDS.items():
        ob, nb = (old or {}).get(key), (new or {}).get(key)
        if not isinstance(ob, dict) or not isinstance(nb, dict):
            continue
        for sub, oval in ob.items():
            was = block_size(oval)
            # This guards whole sub-tables (an ECR format, a Sharp table) vanishing or coming
            # back empty. Tiny sub-keys (single players/rows) come and go legitimately.
            if was < 10:
                continue
            # A sub-key that vanished entirely must count as 0, not block_size(None) == 1.
            now = block_size(nb[sub]) if sub in nb else 0
            if now == 0:
                problems.append(f"{key}.{sub}: {was} → 0 (that source came back empty or vanished)")
            elif now < was * ratio:
                # FantasyPros trims a consensus list as the season goes (dynasty superflex went
                # 549 → 427 after week 1). A list whose ranks run 1..N with nothing missing is a
                # complete scrape, however much shorter — a blocked or half-loaded page never
                # comes back contiguous. Note it; don't reject the whole seed over it.
                if key == "ecr" and ecr_list_complete(nb.get(sub)):
                    warnings.append(f"{key}.{sub}: {was} → {now} ({100 * now / was:.0f}% of previous) — "
                                    f"the source trimmed its list; ranks are contiguous, so the scrape is complete")
                else:
                    problems.append(f"{key}.{sub}: {was} → {now} ({100 * now / was:.0f}% of previous, floor {100 * ratio:.0f}%)")

    # Contracts are fetched one OverTheCap page per position, and a page that gets
    # rate-limited silently drops that whole position. A total count cannot see it (QB+TE+
    # defenders still add up), so every position the previous seed had must still be there.
    try:
        have_old = {v.get("pos") for v in ((old or {}).get("contracts") or {}).values()}
        have_new = {v.get("pos") for v in ((new or {}).get("contracts") or {}).values()}
        need = sorted(p for p in have_old if p and p not in have_new)
        if need:
            problems.append(f"contracts: no {', '.join(need)} entries any more (an OverTheCap page failed)")
    except Exception:
        pass

    # The TC model rides INSIDE seed["seed"] player objects (no top-level block of its own),
    # so the block guards above can't see it. If most players carried a "tc" projection
    # before and it collapsed, the tcproj build failed — reject rather than silently ship a
    # seed that lost the model.
    try:
        def _tc_count(s):
            return sum(1 for t in ((s or {}).get("seed") or {}).values()
                       for rows in t.values() for p in rows if isinstance(p, dict) and p.get("tc"))
        tc_was, tc_now = _tc_count(old), _tc_count(new)
        if tc_was >= 50 and tc_now < tc_was * 0.70:
            problems.append(f"tc model: {tc_was} → {tc_now} players carry a projection "
                            f"({100 * tc_now / tc_was:.0f}% of previous, floor 70%)")
    except Exception:
        pass

    # Sleeper opens a new season's projection rows weeks before it fills them (every row
    # present, no stats): the row counts above grow while every number goes to zero. Require
    # the projected volume itself to hold up, the way the tc guard requires the model.
    try:
        def _proj_count(s):
            return sum(1 for t in ((s or {}).get("seed") or {}).values()
                       for rows in t.values() for p in rows
                       if isinstance(p, dict) and any((p.get(k) or 0) > 0
                                                      for k in ("passing_yards", "rushing_yards", "receiving_yards")))
        pj_was, pj_now = _proj_count(old), _proj_count(new)
        if pj_was >= 50 and pj_now < pj_was * 0.70:
            problems.append(f"projections: {pj_was} → {pj_now} players carry a projected line "
                            f"({100 * pj_now / pj_was:.0f}% of previous, floor 70%) — an unfilled season?")
    except Exception:
        pass

    # Any block that had content and is now present-but-empty is a failed fetch, guarded or not.
    for key, was in before.items():
        if was > 0 and key in after and after[key] == 0 and key not in GUARDS:
            problems.append(f"{key}: {was} → 0 (block emptied)")

    # A block that existed before and vanished entirely is always a problem, guarded or not.
    for key in before:
        if key not in after and before[key] > 0:
            problems.append(f"{key}: block disappeared from the seed")

    return not problems, problems, warnings


# ── Per-block fallback ──────────────────────────────────────────────────────
# A rejected guard used to restore the WHOLE previous seed and fail the run — so at a
# season rollover, when one source legitimately has nothing yet (no schedule for the new
# year, no dynasty chart), every other source stalled with it and CI went red every half
# hour. Now a block that fails its guard is dropped back to the previous seed's copy of
# that block alone; the rest of the rebuild ships. The fallen-back block's source keeps
# its cadence anchor, so the next run retries it. The run still fails when the previous
# seed cannot supply the block, or when the new seed will not parse at all.
BLOCK_SOURCE = {   # seed block → the SOURCES entry that produces it (for the anchor)
    "seed": "sleeper", "history": "sleeper", "ecr": "ecr", "dynasty_values": "dynasty", "ktc": "ktc",
    "contracts": "contracts", "sharp": "sharp", "nflverse": "nflverse", "coordinators": "coordinators",
    "hc_history": "coordinators", "additions": "roster_moves", "cfb": "cfb",
}


def problem_block(problem):
    """The seed block a validate() problem is about, or None ('tc model' and 'projections'
    ride inside the seed block; 'ecr.dynasty' is the ecr block)."""
    p = str(problem)
    if p.startswith("tc model") or p.startswith("projections"):
        return "seed"
    m = re.match(r"^([a-z_]+)(?:\.[a-z_]+)?:", p)
    return m.group(1) if m else None


def fallback_blocks(old, new, problems):
    """Replace every block a problem names with the previous seed's copy (when it has one).
    → (kept: {block: [problems]}, unresolved: [problems])."""
    kept, unresolved = {}, []
    for p in problems:
        key = problem_block(p)
        if key and isinstance(old, dict) and key in old and old[key]:
            if key not in kept:
                new[key] = old[key]
            kept.setdefault(key, []).append(p)
        else:
            unresolved.append(p)
    return kept, unresolved


# ── The per-season lazy sidecars ─────────────────────────────────────────────
# validate() above compares the MAIN seed block by block. The lazy sidecars written beside it
# (coaching.<season>, def_weekly, ol_weekly, adv_weekly, cfb_logs) were never looked at, and
# that is how a coaching sidecar rebuilt with no play-action and no motion shipped without the
# refresh noticing: the Scheme tab read "Not charted for this season" for all 32 teams of a
# season that WAS charted, and only a test caught it, days later, naming an assertion rather
# than the loss.
#
# Two questions per file. How much is in it (a sidecar that came back empty is a failed
# fetch), and — for coaching — does it still carry the charted tendencies it carried before.
# Size alone cannot answer the second: the payload moved from a bucket per down x distance x
# play-type to one row per play and got ~44% SMALLER doing it, so a tight size floor would
# have rejected a real improvement while the actual loss hid inside rows that were still there.
SIDECAR_MIN_RATIO = 0.4    # generous on purpose: this catches a collapse, not a diet

# The same bits the app filters on, so this guard and the Scheme tab can never disagree about
# whether a season was charted: 1 pass, 2 play-action, 4 motion, 8 no-huddle, 16 red zone.
COACHING_CHARTED_MASK = 2 | 4 | 8
COACHING_TYPE_BIT = {"pa": 2, "motion": 4, "nohuddle": 8}


def season_sidecars():
    """{name: path} for every lazy sidecar except the in-season one, which has its own guard."""
    out = {}
    for path in sorted(glob.glob(os.path.join(SEEDS, "triplecrown_seed.*.json"))):
        name = os.path.basename(path)[len("triplecrown_seed."):-len(".json")]
        if name != "inseason":
            out[name] = path
    return out


def coaching_charted_bits(team):
    """Which charted types one team's payload carries — the Python of the app's hasType()."""
    if not isinstance(team, dict):
        return 0
    rows = team.get("plays")
    if isinstance(rows, list) and rows:
        bits = 0
        for r in rows:
            if isinstance(r, list) and len(r) > 4:
                try:
                    bits |= int(r[4] or 0)
                except (TypeError, ValueError):
                    pass
        return bits
    views = team.get("views")
    if not isinstance(views, dict):
        return 0
    inner = views.get("all") if isinstance(views.get("all"), dict) else None
    src = inner.get("all") if isinstance(inner, dict) and isinstance(inner.get("all"), dict) else views
    bits = 0
    for key, bit in COACHING_TYPE_BIT.items():
        if isinstance(src, dict) and src.get(key):
            bits |= bit
    return bits


def coaching_census(doc):
    """{team: charted-bit-mask} for a coaching sidecar, encoded (v3+) or raw."""
    teams = doc.get("teams") if isinstance(doc, dict) else None
    if not isinstance(teams, dict):
        teams = doc if isinstance(doc, dict) else {}
    return {code: coaching_charted_bits(t) for code, t in teams.items()
            if code not in ("v", "leg") and isinstance(t, dict)}


def check_season_sidecars(old_docs):
    """Regress each lazy sidecar against its previous copy.
    → [(name, path, note)] for every one that should be rolled back."""
    bad = []
    for name, path in season_sidecars().items():
        old = old_docs.get(name)
        if old is None:
            continue                       # new file, or none before — nothing to regress against
        try:
            with open(path) as f:
                new = json.load(f)
        except FileNotFoundError:
            bad.append((name, path, "the rebuild did not write it"))
            continue
        except Exception as e:
            bad.append((name, path, f"will not parse ({e})"))
            continue
        was, now = block_size(old), block_size(new)
        if was > 0 and now == 0:
            bad.append((name, path, f"{was} → 0 (came back empty)"))
            continue
        if was > 0 and now < was * SIDECAR_MIN_RATIO:
            bad.append((name, path, f"{was} → {now} ({100 * now / was:.0f}% of previous, "
                                    f"floor {100 * SIDECAR_MIN_RATIO:.0f}%)"))
            continue
        if name.startswith("coaching."):
            ob, nb = coaching_census(old), coaching_census(new)
            lost = sorted(t for t, bits in ob.items()
                          if (bits & COACHING_CHARTED_MASK) & ~nb.get(t, 0))
            if lost:
                shown = ", ".join(lost[:4]) + (f" and {len(lost) - 4} more" if len(lost) > 4 else "")
                bad.append((name, path, f"charted tendencies vanished for {len(lost)} team(s) "
                                        f"({shown}) — play-action / motion / no-huddle would read "
                                        f"'—' for a season that was charted"))
    return bad


# The sidecar's top-level blocks, and how much of the previous snap coverage must survive.
# Every part of the sidecar is fail-soft: a companion file that will not download makes its
# builder print "omitting" and the rest ships. That was harmless while those files were
# never re-fetched; now that each rebuild downloads them fresh (see the inseason paths), one
# dropped connection would otherwise publish a sidecar with no snaps or no defender logs —
# worse than the stale copy it replaced.
SIDECAR_BLOCKS = ("adv_weekly", "player_weekly", "def_vs_pos", "schedule")
SIDECAR_SNAPS_FLOOR = 0.9    # stat corrections move a handful of rows; a failed read moves all


def sidecar_live_parts(side):
    """The live nflverse parts a sidecar carries for its own season (team, ngs_weekly, …)."""
    if not isinstance(side, dict):
        return set()
    blk = (side.get("nflverse") or {}).get(str(side.get("season")))
    return {k for k, v in blk.items() if v} if isinstance(blk, dict) else set()


def sidecar_snap_rows(side):
    """How many player-weeks carry a snap count."""
    pw = side.get("player_weekly") if isinstance(side, dict) else None
    if not isinstance(pw, dict):
        return 0
    cols = pw.get("cols") or []
    if "snaps" not in cols:
        return 0
    i, n = cols.index("snaps"), 0
    for p in (pw.get("players") or {}).values():
        for row in ((p or {}).get("w") or {}).values():
            if isinstance(row, list) and len(row) > i and isinstance(row[i], (int, float)) and row[i] > 0:
                n += 1
    return n


def check_inseason_sidecar(old_side):
    """Sidecar-only guard. The additions-style policy (near-empty at week 1 is fine) is
    implicit — growth and first appearance always pass. Hard rules, all for the SAME season:
    the weeks list must never shrink (a shrunk list = a failed pbp read); a block or live
    part the previous sidecar carried must still be there, and the snap counts must not
    collapse (either = a companion file that failed to download); and the file may not
    vanish mid-season. → (ok, note)."""
    try:
        with open(SIDECAR_INSEASON) as f:
            new_side = json.load(f)
    except Exception:
        new_side = None
    if old_side is None:
        return True, None                       # nothing to regress against
    if new_side is None:
        if _SEED_STATE["season_type"] in ("regular", "post"):
            return False, "in-season sidecar vanished mid-season"
        return True, None                       # offseason retirement is correct
    if int(new_side.get("season") or 0) == int(old_side.get("season") or -1):
        ow, nw = len(old_side.get("weeks") or []), len(new_side.get("weeks") or [])
        if nw < ow:
            return False, f"weeks list shrank {ow} → {nw} for the same season (failed pbp read)"
        gone = sorted([b for b in SIDECAR_BLOCKS if old_side.get(b) and not new_side.get(b)]
                      + list(sidecar_live_parts(old_side) - sidecar_live_parts(new_side)))
        if gone:
            return False, (f"{', '.join(gone)} vanished for the same season "
                           f"(a companion file failed to download)")
        snaps_was, snaps_now = sidecar_snap_rows(old_side), sidecar_snap_rows(new_side)
        if snaps_was >= 50 and snaps_now < snaps_was * SIDECAR_SNAPS_FLOOR:
            return False, (f"player-weeks with a snap count fell {snaps_was} → {snaps_now} for the "
                           f"same season (failed snap_counts read)")
    return True, None


def effectively_unchanged(old, new):
    """True when the rebuilt seed differs from the previous one ONLY by state.asof.
    build_seed stamps the state block with the build time on every run, so byte-comparing
    the files would call every rebuild 'changed' — and the workflow would commit and deploy
    a seed whose sole difference is a timestamp."""
    if not isinstance(old, dict) or not isinstance(new, dict):
        return False

    def norm(s):
        t = dict(s)
        st = t.get("state")
        if isinstance(st, dict):
            st = dict(st)
            st.pop("asof", None)
            t["state"] = st
        return t
    return norm(old) == norm(new)


def run_build(extra_args):
    cmd = [sys.executable, "build_seed.py"] + extra_args
    log(f"  $ {' '.join(cmd)}")
    r = subprocess.run(cmd, cwd=ROOT)
    return r.returncode == 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="report what is stale and exit")
    ap.add_argument("--dry-run", action="store_true", help="decide and invalidate nothing; no build")
    ap.add_argument("--force", default="", help="comma-separated sources to refresh regardless of schedule")
    ap.add_argument("--force-build", action="store_true",
                    help="rebuild even when nothing upstream is stale, to bake changed carried "
                         "artifacts (market_model / trade_values) into the seed")
    ap.add_argument("--carried-due", action="store_true",
                    help="print the carried artifacts owed a refit (space-separated) and exit")
    ap.add_argument("--carried", default="",
                    help="comma-separated carried artifacts that were just refit: rebuild to bake "
                         "them in (as --force-build) and record the refit in the state file")
    ap.add_argument("--carried-failed", default="",
                    help="comma-separated carried artifacts whose refit step failed: stamp the "
                         "attempt so the retry waits CARRIED_RETRY_GAP instead of the next look")
    ap.add_argument("--build-args", default="", help="extra args passed through to build_seed.py")
    args = ap.parse_args()

    state = load_state()
    now = time.time()
    forced = {s.strip() for s in args.force.split(",") if s.strip()}
    if args.carried_due:
        print(" ".join(carried_due(state, now, forced)))
        return 0
    carried = [c.strip() for c in args.carried.split(",") if c.strip() in CARRIED]
    if carried:
        args.force_build = True
    failed_refits = [c.strip() for c in args.carried_failed.split(",") if c.strip() in CARRIED]
    if failed_refits and not args.check and not args.dry_run:
        for name in failed_refits:
            entry = state.setdefault("carried", {}).setdefault(name, {})
            entry["attempt"] = int(now)
            entry["attempt_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        save_state(state)
    # market_model / trade_values are carried artifacts refreshed by their own workflow gates
    # (draft_corpus / trade_corpus), not build_seed sources — the seed just bakes whatever is
    # on disk. The workflow forwards the same --force string here, so accept and drop them.
    # "prospects" likewise: the weekly prospect board has its own step and its own clock.
    forced -= {"market_model", "trade_values", "prospects"}
    unknown = forced - set(SOURCES)
    if unknown:
        log(f"unknown source(s): {', '.join(sorted(unknown))}")
        log(f"known: {', '.join(sorted(SOURCES))}")
        return 2

    log("TripleCrown seed refresh\n")

    # ── Decide ────────────────────────────────────────────────────────────────
    stale, reasons = [], {}
    nfl_latest, nfl_notes = None, []
    upstream_latest, upstream_notes = {}, []
    for name, spec in SOURCES.items():
        if name in forced:
            stale.append(name)
            reasons[name] = "forced"
            continue
        if spec.get("in_season_only") and _SEED_STATE["season_type"] not in ("regular", "post"):
            reasons[name] = "offseason — dormant"
            continue
        if spec.get("offseason_only") and _SEED_STATE["season_type"] in ("regular", "post"):
            reasons[name] = "in season — completed seasons are frozen (the inseason sidecar carries the live one)"
            continue
        if spec.get("upstream") or name == "nflverse":
            bucket = "nflverse" if name == "nflverse" else f"upstream_{name}"
            is_stale, latest, notes = nflverse_stale(state, spec.get("upstream"), bucket)
            upstream_latest[bucket] = latest
            upstream_notes.extend(f"{name}: {n}" for n in notes)
            if name == "nflverse":
                nfl_latest, nfl_notes = latest, notes
            if is_stale:
                damped, dreason = upstream_damped(name, spec, state, now)
                if damped:
                    reasons[name] = dreason
                    upstream_latest.pop(bucket, None)   # keep the old stamps: still stale next run
                    continue
                tried = state.get("sources", {}).get(name, {}).get("attempt", 0)
                if name == "inseason" and tried and 0 <= now - tried < SIDECAR_RETRY_GAP:
                    reasons[name] = (f"upstream moved, but the rebuilt sidecar was rejected "
                                     f"{(now - tried) / 60:.0f}m ago — next attempt "
                                     f"{SIDECAR_RETRY_GAP / 60:.0f}m after that one")
                    upstream_latest.pop(bucket, None)   # keep the old stamps: still stale next look
                    continue
                stale.append(name)
                reasons[name] = "upstream release changed"
                # The trades feed is the one that has been visibly behind: until it catches
                # up, build_additions backfills the missing deals from the frozen Spotrac
                # baseline. Say so loudly when it finally moves, because that is the signal
                # that the baseline can be retired.
                if any("trades" in n for n in notes):
                    upstream_notes.append(
                        "  ** the nflverse TRADES feed moved — re-derived roster moves may now "
                        "cover deals that were being backfilled from the Spotrac baseline **")
            elif spec.get("every") is not None:
                # A ceiling under the upstream trigger: rebuild anyway once it is this old
                # (timestamp.json unreachable for a day, or a bake that quietly failed).
                ok, why = due(name, spec, state, now)
                if ok:
                    stale.append(name)
                    reasons[name] = f"no upstream release changed, but {why} — ceiling"
                else:
                    reasons[name] = "no upstream release changed"
            else:
                reasons[name] = "no upstream release changed"
            continue
        ok, why = due(name, spec, state, now)
        reasons[name] = why
        if ok:
            stale.append(name)

    width = max(len(n) for n in SOURCES)
    for name in SOURCES:
        mark = "REFRESH" if name in stale else "  skip "
        log(f"  [{mark}] {name.ljust(width)}  {reasons[name]}")
    for n in upstream_notes:
        log(f"            {n}")

    # Which games the live tabs actually hold, and whether nflverse has posted since —
    # the question behind every "did last night's game land yet?".
    pulse = pulse_lines(upstream_latest.get("upstream_inseason") or state.get("upstream_inseason") or {}, now)
    if pulse:
        log("")
        for line in pulse:
            log(f"  {line}")
        step_summary(pulse)

    if not stale and not args.force_build:
        log("\nNothing is stale. No build needed.")
        # Only rewrite the state file when a recorded timestamp actually moved — save_state
        # bumps updated_at, and committing a bookkeeping-only change would deploy for nothing.
        moved = {b: l for b, l in upstream_latest.items() if l and state.get(b) != l}
        if moved and not args.check and not args.dry_run:
            for bucket, latest in moved.items():
                state[bucket] = latest
            save_state(state)
        return 0

    if stale:
        log(f"\n{len(stale)} source(s) to refresh: {', '.join(stale)}")
    else:
        log("\nNothing upstream is stale, but --force-build was given: rebuilding so a changed")
        log("carried artifact (market_model / trade_values) is baked into the seed.")
    if args.check or args.dry_run:
        log("(--check/--dry-run: stopping before any change)")
        return 0

    # ── Preserve the current seed so a bad build can be undone ────────────────
    backup = SEED_MAIN + ".prev"
    old_seed = None
    if os.path.exists(SEED_MAIN):
        shutil.copy2(SEED_MAIN, backup)
        try:
            with open(SEED_MAIN) as f:
                old_seed = json.load(f)
        except Exception:
            old_seed = None
    # The in-season sidecar gets its own backup so a bad build can roll back JUST that file.
    side_backups = [(SIDECAR_INSEASON, SIDECAR_INSEASON + ".prev"),
                    (SIDECAR_INSEASON + ".gz", SIDECAR_INSEASON + ".gz.prev")]
    old_sidecar = None
    if os.path.exists(SIDECAR_INSEASON):
        try:
            with open(SIDECAR_INSEASON) as f:
                old_sidecar = json.load(f)
        except Exception:
            old_sidecar = None
    for src_p, dst_p in side_backups:
        if os.path.exists(src_p):
            shutil.copy2(src_p, dst_p)
    # The per-season lazy sidecars get the same treatment, so one that comes back gutted can
    # be rolled back on its own rather than taking the whole rebuild down (or, as it did
    # before this guard existed, shipping).
    season_side_docs, season_side_backups = {}, []
    for _name, _path in season_sidecars().items():
        try:
            with open(_path) as f:
                season_side_docs[_name] = json.load(f)
        except Exception:
            pass
        for _p in (_path, _path + ".gz"):
            if os.path.exists(_p):
                shutil.copy2(_p, _p + ".prev")
                season_side_backups.append((_p, _p + ".prev"))

    # ── Invalidate exactly what is stale ──────────────────────────────────────
    log("\nInvalidating cache entries:")
    for name in stale:
        removed = invalidate(SOURCES[name])
        log(f"  {name}: {len(removed)} entr{'y' if len(removed) == 1 else 'ies'} cleared")

    # ── Build ─────────────────────────────────────────────────────────────────
    # No refresh flags: every fetcher re-downloads on a cache MISS, so the deletions above are
    # precisely the refresh instruction. Anything still cached is left alone.
    log("\nBuilding seed:")
    extra = args.build_args.split() if args.build_args else []
    if not run_build(extra):
        log("\nBUILD ITSELF FAILED — restoring the previous seed.")
        if os.path.exists(backup):
            shutil.move(backup, SEED_MAIN)
        for src_p, dst_p in side_backups + season_side_backups:
            if os.path.exists(dst_p):
                shutil.move(dst_p, src_p)
        return 1

    # ── Validate ──────────────────────────────────────────────────────────────
    log("\nValidating the rebuilt seed against the previous one:")
    try:
        with open(SEED_MAIN) as f:
            new_seed = json.load(f)
    except Exception as e:
        log(f"  new seed will not parse ({e}) — restoring previous.")
        if os.path.exists(backup):
            shutil.move(backup, SEED_MAIN)
        for src_p, dst_p in side_backups + season_side_backups:
            if os.path.exists(dst_p):
                shutil.move(dst_p, src_p)
        return 1

    ok, problems, warnings = validate(old_seed, new_seed)
    for w in warnings:
        log(f"  note: {w}")
    kept_blocks = {}
    held = set()
    if not ok:
        # One source's bad day must not take the rest of the rebuild down with it: drop the
        # failing block(s) back to the previous seed's copy and validate again.
        kept_blocks, problems = fallback_blocks(old_seed, new_seed, problems)
        for key, ps in kept_blocks.items():
            for p in ps:
                log(f"  FELL BACK: {p}")
            log(f"  kept the previous {key} block (its source will be retried on the next run)")
        if kept_blocks and not problems:
            ok, problems, _ = validate(old_seed, new_seed)
        if not ok or problems:
            for p in problems:
                log(f"  REJECTED: {p}")
            log("\nThe rebuilt seed looks like it lost data the previous seed cannot stand in for.")
            log("Restoring the previous seed and leaving the cache cleared so the next run")
            log("retries. Nothing has been committed.")
            if os.path.exists(backup):
                shutil.move(backup, SEED_MAIN)
            for src_p, dst_p in side_backups + season_side_backups:
                if os.path.exists(dst_p):
                    shutil.move(dst_p, src_p)
            return 1
        with open(SEED_MAIN, "w") as f:
            json.dump(new_seed, f)
        # the fallen-back blocks' sources were NOT consumed: their anchors stay put
        held = {BLOCK_SOURCE[k] for k in kept_blocks if k in BLOCK_SOURCE}
        if held:
            log(f"  not advancing the cadence of: {', '.join(sorted(held))}")
            stale = [n for n in stale if n not in held]

    log("  all guards passed" if not kept_blocks else f"  guards passed with {len(kept_blocks)} block(s) kept from the previous seed")
    if effectively_unchanged(old_seed, new_seed) and os.path.exists(backup):
        log("  content identical to the previous seed (only the state.asof build stamp moved)")
        log("  — keeping the previous bytes so nothing is committed or deployed for a timestamp.")
        shutil.move(backup, SEED_MAIN)
    elif os.path.exists(backup):
        os.remove(backup)

    # ── Sidecar guard (rolls back only the in-season file, never the whole run) ──
    ok_side, side_note = check_inseason_sidecar(old_sidecar)
    if not ok_side:
        log(f"  SIDECAR REJECTED: {side_note} — restoring the previous in-season sidecar only")
        for src_p, dst_p in side_backups:
            if os.path.exists(dst_p):
                shutil.move(dst_p, src_p)
        # The old sidecar stands, so its inputs were NOT consumed: leave the upstream
        # stamps and the anchor alone and the next look tries again.
        upstream_latest.pop("upstream_inseason", None)
        if "inseason" in stale:
            held.add("inseason")             # stamps an attempt below: see SIDECAR_RETRY_GAP
        stale = [n for n in stale if n != "inseason"]
    else:
        for _, dst_p in side_backups:
            if os.path.exists(dst_p):
                os.remove(dst_p)

    # ── Per-season sidecar guard (rolls back only the files that regressed) ────
    bad_sides = check_season_sidecars(season_side_docs)
    rolled = {name for name, _p, _n in bad_sides}
    for name, path, note in bad_sides:
        log(f"  SIDECAR REJECTED: {name}: {note} — keeping the previous copy")
    bad_paths = {p for _n, p, _x in bad_sides}
    for src_p, dst_p in season_side_backups:
        if not os.path.exists(dst_p):
            continue
        # a sidecar and its .gz stand or fall together
        base = src_p[:-3] if src_p.endswith(".gz") else src_p
        if base in bad_paths:
            shutil.move(dst_p, src_p)
        else:
            os.remove(dst_p)
    if rolled:
        # Those sidecars come out of the nflverse build, and the old copies stand — so its
        # inputs were NOT consumed and the next run must try again rather than treating the
        # cadence as satisfied.
        log(f"  not advancing the cadence of: nflverse ({len(rolled)} sidecar(s) held back)")
        stale = [n for n in stale if n != "nflverse"]

    # ── Record ────────────────────────────────────────────────────────────────
    stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    for name in stale:
        state.setdefault("sources", {})[name] = {"last": int(now), "at": stamp}
    # A held-back source keeps its anchor (it is still owed a refresh) and gains an attempt
    # stamp, which due() reads to space the retries out — see RETRY_GAP. A later success
    # replaces the whole entry above, which clears it.
    for name in sorted(held):
        entry = state.setdefault("sources", {}).setdefault(name, {})
        entry["attempt"], entry["attempt_at"] = int(now), stamp
    for bucket, latest in upstream_latest.items():
        if latest:
            state[bucket] = latest
    for name in carried:
        state.setdefault("carried", {})[name] = {"last": int(now), "at": stamp}
    save_state(state)

    log(f"\nRefreshed: {', '.join(stale + carried)}")
    log(f"State written to {os.path.relpath(STATE_PATH, ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
