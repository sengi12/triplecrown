"""Team identity counts from a synthetic season: per team-week numerators and the
denominators they share, both sides of the ball, with the charting and the snap counts each
allowed to be missing."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import pandas as pd  # noqa: E402
from src.nflverse import identity as I  # noqa: E402

P = F = 0


def chk(c, label):
    global P, F
    if c:
        P += 1
        print("  PASS:", label)
    else:
        F += 1
        print("  FAIL:", label)


rows = []
pid = 0


def play(wk, off, de, kind, **kw):
    """kind: 'pass' (an attempt), 'run', 'scramble', 'kneel'."""
    global pid
    pid += 1
    is_pass = kind in ("pass", "scramble")
    r = {"game_id": f"G{wk}{off}", "play_id": pid, "posteam": off, "defteam": de, "week": wk, "season_type": "REG",
         "play_type": "pass" if kind == "pass" else "run", "pass": int(is_pass), "rush": int(kind in ("run", "kneel")),
         "down": kw.get("down", 1), "qb_dropback": int(is_pass), "qb_scramble": int(kind == "scramble"),
         "qb_kneel": int(kind == "kneel"), "qb_spike": 0, "no_huddle": int(kw.get("nohuddle", False)),
         "air_yards": kw.get("air") if kind == "pass" else None, "pass_location": kw.get("ploc") if kind == "pass" else None,
         "run_location": kw.get("rloc"), "run_gap": kw.get("gap"), "xpass": kw.get("xpass", 0.5),
         "rusher_player_id": kw.get("rusher"), "passer_player_id": "QB1" if kind == "pass" else None, "sack": 0,
         "qb_location": kw.get("loc", "S"), "is_motion": kw.get("motion", False), "is_play_action": kw.get("pa", False),
         "is_screen_pass": kw.get("screen", False), "is_qb_out_of_pocket": kw.get("oop", False),
         "n_pass_rushers": kw.get("rushers", 4 if is_pass else 0), "n_defense_box": kw.get("box", 7)}
    rows.append(r)


for wk in (1, 2):
    # AIR throws 30 and runs 10; GRD the reverse. Each faces the other.
    for i in range(30):
        play(wk, "AIR", "GRD", "pass", air=12 if i < 15 else 3, ploc="middle" if i < 6 else "left", pa=(i < 3),
             screen=(i >= 27), oop=(i < 9), motion=(i % 2 == 0), nohuddle=(i < 10), rushers=5 if i < 12 else (3 if i < 15 else 4),
             down=3 if i < 10 else 1, xpass=0.6)
    for i in range(10):
        play(wk, "AIR", "GRD", "run", rloc="middle" if i < 2 else "left", gap=None if i < 2 else ("end" if i < 8 else "tackle"),
             rusher="RB1", loc="U" if i < 5 else "S", box=6 if i < 7 else 8, xpass=0.4)
    for i in range(10):
        play(wk, "GRD", "AIR", "pass", air=2, ploc="right", xpass=0.6)
    for i in range(30):
        play(wk, "GRD", "AIR", "run", rloc="left", gap="guard", rusher="QB1" if i < 6 else "RB2", loc="U", box=8, xpass=0.4)
    play(wk, "GRD", "AIR", "scramble", xpass=0.7)
    play(wk, "GRD", "AIR", "kneel")
# QB1 has to have thrown 15 for his carries to count as quarterback runs: he has (40 a week)
d = pd.DataFrame(rows)

snaps = pd.DataFrame(
    [{"game_type": "REG", "week": wk, "team": tm, "position": pos, "offense_snaps": o, "defense_snaps": dn}
     for wk in (1, 2) for tm, pos, o, dn in [
         ("AIR", "T", 40, 0), ("AIR", "WR", 40, 0), ("AIR", "WR", 40, 0), ("AIR", "WR", 30, 0), ("AIR", "TE", 40, 0), ("AIR", "RB", 40, 0), ("AIR", "FB", 4, 0),
         ("AIR", "DT", 0, 41), ("AIR", "DE", 0, 41), ("AIR", "LB", 0, 41), ("AIR", "CB", 0, 41), ("AIR", "S", 0, 41), ("AIR", "DB", 0, 20),
         ("GRD", "G", 41, 0), ("GRD", "WR", 41, 0), ("GRD", "TE", 41, 0), ("GRD", "TE", 41, 0), ("GRD", "RB", 41, 0),
         ("GRD", "NT", 0, 40), ("GRD", "LB", 0, 40), ("GRD", "LB", 0, 40), ("GRD", "CB", 0, 40)]])

out = I.identity_from_frames(d, snaps)
print("=== shape ===")
chk(out["schema"] == "identity_v1" and out["weeks"] == [1, 2] and out["n_teams"] == 2 and out["has_ftn"] and out["has_snaps"], "schema, weeks, teams, both sources present")
chk(len(out["off"]["traits"]) == 16 and len(out["def"]["traits"]) == 16, "sixteen traits a side")
chk(all(len({t[1] for t in out[s]["traits"][q * 4:q * 4 + 4]}) == 1 for s in ("off", "def") for q in range(4)), "four families of four, in wheel order")
chk(all(0 <= t[3] < len(out[s]["dens"]) for s in ("off", "def") for t in out[s]["traits"]), "every trait points at a denominator that ships")


def val(team, side, key, wk="1"):
    m = out[side]
    i = [t[0] for t in m["traits"]].index(key)
    row = out["teams"][team][side][wk]
    den = row[m["traits"][i][3]]
    return (row[len(m["dens"]) + i], den)


print("=== offense ===")
chk(val("AIR", "off", "wr") == (110, 40) and val("AIR", "off", "te") == (40, 40) and val("AIR", "off", "rb") == (44, 40), "receivers, tight ends and backs per snap come off the snap counts (a fullback is a back)")
chk(val("AIR", "off", "uc") == (5, 40), "under center over charted plays")
n, den = val("AIR", "off", "proe")
chk(den == 40 and abs(n - (30 * 0.4 + 10 * -0.4)) < 1e-6, "pass over expected sums pass − xpass")
chk(val("AIR", "off", "pa") == (3, 30) and val("AIR", "off", "screen") == (3, 30) and val("AIR", "off", "oop") == (9, 30), "play action, screens and out-of-pocket over dropbacks")
chk(val("AIR", "off", "motion") == (15, 40) and val("AIR", "off", "tempo") == (10, 40), "motion over charted plays, no-huddle over plays")
chk(val("AIR", "off", "mid") == (6, 30) and val("AIR", "off", "air10") == (15, 30), "the middle third and 10+ air yards over throws")
chk(val("AIR", "off", "inside") == (2, 10) and val("AIR", "off", "edge") == (6, 10) and val("AIR", "off", "tackle") == (2, 10), "run gaps over designed runs")
chk(val("GRD", "off", "qbrun") == (6, 30) and val("GRD", "off", "inside") == (30, 30), "a passer's carries are quarterback runs; a scramble and a kneel are not designed runs")
chk(val("GRD", "off", "tempo")[1] == 41, "the scramble is a play, the kneel is not")

print("=== defense ===")
chk(val("GRD", "def", "blitz") == (12, 30) and val("GRD", "def", "drop8") == (3, 30) and val("GRD", "def", "heavy") == (0, 30), "blitz is 5+ rushers, a three-man rush is 3, over the pass rushes charted")
chk(val("GRD", "def", "blitz3") == (10, 10), "third-down blitzes over third-down pass rushes")
chk(val("GRD", "def", "stack") == (3, 10) and val("GRD", "def", "light") == (7, 10), "stacked and light boxes over the runs faced")
chk(val("GRD", "def", "edge") == (6, 10) and val("GRD", "def", "air10") == (15, 30) and val("GRD", "def", "pa") == (3, 30), "what the opponent ran and threw is the defense's 'faced'")
chk(val("GRD", "def", "dl") == (40, 40) and val("GRD", "def", "lb") == (80, 40) and val("GRD", "def", "db") == (40, 40), "linemen, linebackers and backs per defensive snap")
chk(val("AIR", "def", "db") == (102, 41), "corners, safeties and 'DB' all count as defensive backs")
n, den = val("GRD", "def", "box")
chk((n, den) == (30 * 7 + 7 * 6 + 3 * 8, 40), "the box is averaged over the plays that charted one")

print("=== missing sources ===")
bare = I.identity_from_frames(d.drop(columns=["qb_location", "is_motion", "is_play_action", "is_screen_pass", "is_qb_out_of_pocket", "n_pass_rushers", "n_defense_box"]))
i_m = [t[0] for t in bare["off"]["traits"]].index("motion")
row = bare["teams"]["AIR"]["off"]["1"]
chk(not bare["has_ftn"] and not bare["has_snaps"], "no charting and no snap counts are both flagged")
chk(row[bare["off"]["dens"].index("ch")] == 0 and row[len(bare["off"]["dens"]) + i_m] == 0 and row[bare["off"]["dens"].index("snaps")] == 0, "their traits ship as 0 of 0, never a made-up rate")
i_a = [t[0] for t in bare["off"]["traits"]].index("air10")
chk(row[len(bare["off"]["dens"]) + i_a] == 15, "the play-by-play traits stand without them")
chk(I.identity_from_frames(d.iloc[:0])["n_teams"] == 0, "an empty frame is an empty block")
typo = d.copy()
typo.loc[typo.index[0], "n_pass_rushers"] = 63
t2 = I.identity_from_frames(typo, snaps)
i_b = [t[0] for t in t2["def"]["traits"]].index("blitz")
r2 = t2["teams"]["GRD"]["def"]["1"]
chk(r2[t2["def"]["dens"].index("rushed")] == 29 and r2[len(t2["def"]["dens"]) + i_b] == 11, "a charting typo (63 rushers) is dropped, not counted as a blitz")

print(f"\n{P}/{P + F} passed")
sys.exit(1 if F else 0)
