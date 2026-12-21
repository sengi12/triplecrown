"""The quarterback-start rows behind the Betrayal Index (nflverse.betrayal_qb_games)."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
import pandas as pd
from nflverse import nflverse as n

passed = total = 0
def chk(cond, label):
    global passed, total
    total += 1
    if cond:
        passed += 1
        print("  PASS:", label)
    else:
        print("  FAIL:", label)

def play(pid, pos, de, ptype, epa, passer=None, rusher=None, db=0, st=0, qb_epa=None, week=1, gid="g1", stype="REG"):
    return {"game_id": gid, "play_id": pid, "season_type": stype, "week": week, "posteam": pos, "defteam": de,
            "play_type": ptype, "special_teams_play": st, "qb_dropback": db, "epa": epa,
            "qb_epa": epa if qb_epa is None else qb_epa, "passer_player_id": passer, "rusher_player_id": rusher}

rows = [
    play(1, "BBB", "AAA", "kickoff", 0.5, st=1),                       # AAA kicks off: BBB returns well
    play(2, "BBB", "AAA", "pass", 1.0, passer="qB", db=1),
    play(3, "BBB", "AAA", "run", -0.5, rusher="rbB"),
    play(4, "BBB", "AAA", "punt", -0.25, st=1),
    play(5, "AAA", "BBB", "pass", 2.0, passer="qA", db=1),
    play(6, "AAA", "BBB", "run", 0.75, rusher="qA"),                   # a designed quarterback run
    play(7, "AAA", "BBB", "run", 1.5, rusher="qA", db=1),              # a scramble
    play(8, "AAA", "BBB", "run", 0.4, rusher="rbA"),
    play(9, "AAA", "BBB", "pass", -3.0, passer="qA", db=1, qb_epa=-1.0),   # a pick the receiver fumbled away: qb_epa softens it
    play(10, "AAA", "BBB", "pass", 0.3, passer="wrA", db=1),           # a trick pass late: not the starter
    play(11, "AAA", "BBB", "field_goal", 0.6, st=1),
    play(12, "AAA", "BBB", "pass", 9.0, passer="qA", db=1, week=19, gid="p1", stype="POST"),   # playoffs: not counted
]
n._load_pbp = lambda season, cols=None: pd.DataFrame(rows)
n._aux_csv = lambda url, usecols=None: pd.DataFrame({"gsis_id": ["qA", "qB"], "full_name": ["Ace Alpha", "Bo Bravo"]})

print("=== one row per start ===")
out = n.betrayal_qb_games(2031)
chk(len(out) == 2 and [r[1] for r in out] == ["AAA", "BBB"] and all(r[0] == 1 for r in out), "a row for each team's starter, regular season only")
a, b = out
chk(a[2] == "qA" and a[3] == "Ace Alpha" and b[2] == "qB" and b[3] == "Bo Bravo", "the starter is the passer on the team's first dropbacks, named in full")
chk(abs(a[4] - (2.0 + 0.75 + 1.5 - 1.0)) < 1e-9, "his own EPA: passes, scrambles and designed runs, on qb_epa (the trick pass and the back's run are not his)")
chk(abs(a[5] - (2.0 + 0.75 + 1.5 + 0.4 - 3.0 + 0.3)) < 1e-9, "the offense's EPA is every play from scrimmage")
# AAA net = its own plays - the other side's: (2+.75+1.5+.4-3+.3+.6) - (.5+1-.5-.25) = 2.55 - 0.75 = 1.8
chk(abs(a[6] - (1.8 - a[5])) < 1e-9 and abs(a[6] - (-0.15)) < 1e-9, "defense + special teams is the rest of the game: every defensive snap, kick and return")
chk(abs((a[5] + a[6]) + (b[5] + b[6])) < 1e-9, "the two sides of a game sum to zero")
chk(abs(b[4] - 1.0) < 1e-9 and abs(b[5] - 0.5) < 1e-9, "the other side reads the same way")

print("=== riding in the weekly pack, and capped with it ===")
from nflverse import inseason
fn = inseason.truncate_inseason({"weeks": [1, 2], "adv_weekly": {"2031": {"weeks": [1, 2], "teams": {"AAA": [[1], [2]]},
     "qb_games": [[1, "AAA", "qA", "Ace Alpha", 1, 1, 1], [2, "AAA", "qA", "Ace Alpha", 2, 2, 2]]}}}, 1)
chk(fn is not None and [r[0] for r in fn["adv_weekly"]["2031"]["qb_games"]] == [1], "a week cap on the in-season file drops the later starts too")

print(f"\nRESULT: {passed}/{total} " + ("ALL PASS" if passed == total else "SOME FAILED"))
sys.exit(0 if passed == total else 1)
