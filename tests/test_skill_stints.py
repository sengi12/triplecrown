"""A traded back/receiver/tight end's past season is cut into what he did for each club
(build_seed.skill_stints_from_weeks), and only replaces the season row when it adds back up."""
import importlib.util
import os

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
spec = importlib.util.spec_from_file_location("build_seed", os.path.join(root, "build_seed.py"))
bs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bs)

ok = True
def chk(c, label):
    global ok
    print(("  PASS: " if c else "  FAIL: ") + label)
    ok = ok and bool(c)

def row(pid, team, **st):
    return {"player_id": pid, "team": team, "stats": st}

# Weeks 1-3 for the Raiders, a bye, then four for the Jets; a teammate who never moved; a
# quarterback who sat on a second roster without playing; a week with no file.
weeks = [
    [row("wr", "LV", gp=1, gs=1, rec=5, rec_yd=59, rec_tgt=8, off_snp=50, tm_off_snp=60), row("te", "LV", gp=1, rec=2, rec_yd=20)],
    [row("wr", "LV", gp=1, gs=1, rec=9, rec_yd=110, rec_tgt=12), row("te", "LV", gp=1, rec=1, rec_yd=9)],
    [row("wr", "LV", gp=1, gs=1, rec=4, rec_yd=40, rec_td=1), row("qb", "NYG", gp=1, pass_yd=200)],
    None,
    [row("wr", "NYJ", gp=1, rec=3, rec_yd=30), row("qb", "MIN", gp=0)],
    [row("wr", "NYJ", gp=1, gs=1, rec=7, rec_yd=91, rush_att=1, rush_yd=4), row("wr2", "NYJ")],
    [row("wr", "NYJ", gp=0), row("te", "LV", gp=1, rec=3, rec_yd=31)],
    [row("wr", "NYJ", gp=1, rec=6, rec_yd=72)],
    [row("wr", "NYJ", gp=1, rec=1, rec_yd=10)],
]
st = bs.skill_stints_from_weeks(weeks)
chk(set(st) == {"wr"}, "only the player who PLAYED for two clubs is split (not the one-club tight end, not the QB who sat)")
nyj, lv = st["wr"]
chk(nyj["team"] == "NYJ" and lv["team"] == "LV", "most games first")
chk(nyj["games_played"] == 4 and lv["games_played"] == 3 and lv["games_started"] == 3 and nyj["games_started"] == 1, "games are weeks played for that club; a week on the roster without playing is not one")
chk(lv["stats"]["receiving_yards"] == 209 and lv["stats"]["receptions"] == 18 and lv["stats"]["receiving_touchdowns"] == 1 and lv["stats"]["off_snaps"] == 50, "the Raiders stint: its own catches, yards, scores and snaps")
chk(nyj["stats"]["receiving_yards"] == 203 and nyj["stats"]["rushing_yards"] == 4 and nyj["stats"]["games_played"] == 4, "the Jets stint: its own, in the seed's stat names")
chk(lv["snap_pct"] is None and "gp" not in lv["stats"], "the record has the shape of every other history record")

season = {"receiving_yards": 412, "receptions": 35, "rushing_yards": 4, "rushing_attempts": 1}
chk(bs._stints_match_season(st["wr"], season), "the stints add back up to the season row: they replace it")
chk(not bs._stints_match_season(st["wr"], dict(season, receiving_yards=520)), "a week file that disagrees with the season row keeps the season row")

# build_history wires it in: the receiver gets two records, the tight end keeps his one.
bs.fetch_week_stats = lambda season, w: weeks[w - 1] if w <= len(weeks) else []
bs.fetch_weekly = lambda *a, **k: None
players = {"wr": {"pos": "WR", "name": "Mover"}, "te": {"pos": "TE", "name": "Stayer"}}
sidx = {"wr": {"team": "NYJ", "pos": "WR", "name": "Mover", "stats": dict(season, games_played=7)},
        "te": {"team": "LV", "pos": "TE", "name": "Stayer", "stats": {"receiving_yards": 60, "games_played": 3}}}
h = bs.build_history(players, {"2024": sidx}, False)
chk([r["team"] for r in h["wr"]["2024"]] == ["NYJ", "LV"] and h["wr"]["2024"][1]["stats"]["receiving_yards"] == 209 and h["wr"]["2024"][0]["pos"] == "WR" and h["wr"]["2024"][0]["name"] == "Mover",
    "build_history: the traded receiver's season is two records, each with its name and position")
chk(len(h["te"]["2024"]) == 1 and h["te"]["2024"][0]["team"] == "LV" and h["te"]["2024"][0]["stats"]["receiving_yards"] == 60, "the one-club tight end keeps his season row")
bs.fetch_week_stats = lambda season, w: None
h2 = bs.build_history(players, {"2024": sidx}, False)
chk(len(h2["wr"]["2024"]) == 1 and h2["wr"]["2024"][0]["team"] == "NYJ", "no week files (offline): everyone keeps the season row, as before")

print("RESULT: " + ("ALL PASS" if ok else "SOME FAILED"))
raise SystemExit(0 if ok else 1)
