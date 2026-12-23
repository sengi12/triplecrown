"""tools/refresh_draft_picks.py: nflverse's draft_picks.csv → the drafts seed, and the guards
that keep a half-entered draft from replacing a whole one. Standard library only."""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import refresh_draft_picks as rd  # noqa: E402

passed = total = 0


def chk(cond, msg):
    global passed, total
    total += 1
    passed += bool(cond)
    print(("PASS: " if cond else "FAIL: ") + msg)


HDR = "season,round,pick,team,gsis_id,pfr_player_id,cfb_player_id,pfr_player_name,hof,position,category,side,college"


def draft(year, n=256, teams=("GNB", "KAN", "LVR", "NOR", "NWE", "SFO", "TAM", "DAL")):
    rows = []
    for i in range(n):
        rnd = min(7, i * 7 // n + 1)
        rows.append(f"{year},{rnd},{i + 1},{teams[i % len(teams)]},00-00{year}{i:03d},x,y,Player {year} {i + 1},FALSE,WR,WR,O,\"State, Tech\"")
    return rows


text = "\n".join([HDR] + draft(2019) + draft(2025) + draft(2026))
d = rd.parse(text)
chk(sorted(d) == ["2025", "2026"], "drafts before the app's first season are left out")
chk(len(d["2026"]) == 256 and d["2026"][0][:4] == [1, 1, "GB", "Player 2026 1"], "a row is round, pick, club, player …")
chk(d["2026"][0][5] == "State, Tech" and d["2026"][0][6] == "00-002026000", "… position, college (quoted commas survive) and the nflverse id")
chk({p[2] for p in d["2026"]} == {"GB", "KC", "LV", "NO", "NE", "SF", "TB", "DAL"}, "Pro Football Reference's club codes become the app's")
chk(rd.complete(d["2026"]), "a whole draft is complete")
chk(not rd.complete(d["2026"][:100]) and not rd.complete(d["2026"][:10] + d["2026"][11:]), "a short one, or one with a gap in the numbering, is not")

block, held = rd.build(text)
chk(block["cols"] == rd.COLS and sorted(block["drafts"]) == ["2025", "2026"] and held == [], "the seed block: the columns and a list a draft")

# The next draft is being entered upstream: only its first round is there.
partial = "\n".join([HDR] + draft(2025) + draft(2026) + draft(2027, n=32))
block2, held2 = rd.build(partial, previous=block)
chk("2027" not in block2["drafts"] and held2 == ["2027"], "a draft still being entered is not shipped")
chk(block2["drafts"] == block["drafts"], "and the drafts already on file are unchanged — so nothing is rewritten")
# An upstream file that lost a draft the app already shows must not take it away.
block3, held3 = rd.build("\n".join([HDR] + draft(2026)), previous=block)
chk("2025" in block3["drafts"] and block3["drafts"]["2025"] == block["drafts"]["2025"], "a draft that vanishes upstream is kept from disk")
block4, held4 = rd.build("\n".join([HDR] + draft(2025) + draft(2026, n=40)), previous=block)
chk(block4["drafts"]["2026"] == block["drafts"]["2026"] and held4 == ["2026"], "a draft that arrives cut short keeps the whole copy on disk")

print("=== the file that ships ===")
with open(os.path.join("seeds", "triplecrown_seed.drafts.json"), encoding="utf-8") as f:
    seed = json.load(f)
chk(seed["cols"] == rd.COLS and len(seed["drafts"]) >= 6, f"{len(seed['drafts'])} drafts on file")
chk(all(rd.complete(p) for p in seed["drafts"].values()), "every one of them whole")
codes = {p[2] for picks in seed["drafts"].values() for p in picks}
chk(len(codes) == 32 and not (codes & set(rd.TEAM_FIX)), "32 clubs, all in the app's codes")
chk(all(p[3] and p[6] for picks in seed["drafts"].values() for p in picks), "every pick has a name and an nflverse id")

print(f"\n{passed}/{total} passed")
sys.exit(0 if passed == total else 1)
