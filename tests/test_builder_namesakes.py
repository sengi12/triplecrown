"""The seed builders key tables by a player's NAME, and two players can share one.

Three places did it wrong, all found reviewing name matching after the Game Center credited
Travis Hunter's interception to Danielle Hunter:

  * defensive_weekly_players appended every "Byron Murphy" week into one record — the Seattle
    tackle Byron Murphy II and the Minnesota cornerback: 34 games, a tackle with 74 targets;
  * the playbook shipped the LAST WORD of a name as the surname, so Kenneth Walker III was
    "III" (43 slots across 2023-26), and the app guessed who "III" was from slot order;
  * _ol_grades_by_player kept one row per name, so the Jets centre Connor McGovern vanished
    behind the Cowboys/Bills guard — and groupby().first() could fill one man's gaps from
    the other's row.

The committed seeds are checked too: a record with the same week twice is two seasons glued
together, whatever the builder says.
"""
import gzip
import json
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import pandas as pd  # noqa: E402
import src.nflverse.nflverse as nv  # noqa: E402

P = F = 0


def chk(c, label):
    global P, F
    if c:
        P += 1
        print("  PASS: " + label)
    else:
        F += 1
        print("  FAIL: " + label)


print("=== a surname is not a suffix ===")
chk(nv._surname("Kenneth Walker III") == "Walker", '"Kenneth Walker III" → Walker')
chk(nv._surname("Deebo Samuel Sr.") == "Samuel" and nv._surname("Marvin Harrison Jr.") == "Harrison", "Sr. and Jr. with a full stop")
chk(nv._surname("Oronde Gadsden II") == "Gadsden" and nv._surname("Amon-Ra St. Brown") == "Brown", "II; and an ordinary name keeps its last word")
chk(nv._surname("Jaxon Smith-Njigba") == "Smith-Njigba", "a hyphenated surname is one word")
chk(nv._surname("V") == "V" and nv._surname("") == "" and nv._surname(None) == "", "a lone word is kept; nothing in, nothing out")

print("=== defenders: one record per player, namesakes keyed apart ===")
by_id = {
    "00-0039309": {"name": "Byron Murphy II", "team": "SEA", "group": "DL", "_norm": "byron murphy", "weeks": [{"week": 1}]},
    "00-0035236": {"name": "Byron Murphy", "team": "MIN", "group": "DB", "_norm": "byron murphy", "weeks": [{"week": 1}]},
    "00-0036932": {"name": "Will Anderson Jr.", "team": "HOU", "group": "DL", "_norm": "will anderson", "weeks": [{"week": 1}]},
}
out = nv._defenders_by_name(by_id)
chk(set(out) == {"byron murphy|00-0039309", "byron murphy|00-0035236", "will anderson"}, "namesakes get name|gsis, everyone else the bare name")
chk("byron murphy" not in out, "no bare-name entry for a shared name: a name-only reader finds nobody, not the wrong man")
chk(out["byron murphy|00-0039309"]["team"] == "SEA" and out["byron murphy|00-0035236"]["team"] == "MIN", "each key holds its own player")
chk(all("_norm" not in d for d in out.values()), "the working field is stripped")
chk(out["will anderson"]["gsis"] == "00-0036932" and out["byron murphy|00-0035236"]["gsis"] == "00-0035236", "every record says whose it is (a season only one namesake played keys him by bare name)")

print("=== the committed seeds: nobody plays the same week twice ===")


def _load(name):
    p = os.path.join(ROOT, "seeds", name)
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    if os.path.exists(p + ".gz"):
        with gzip.open(p + ".gz", "rt", encoding="utf-8") as f:
            return json.load(f)
    return None


side = _load("triplecrown_seed.def_weekly.json")
if side:
    wk_ix = side["wf"].index("week")
    glued = [f"{y}/{k}" for y, node in side["years"].items() for k, p in node.items()
             if len([w[wk_ix] for w in p[5]]) != len({w[wk_ix] for w in p[5]})]
    chk(not glued, f"frozen seasons: no defender record holds a week twice ({len(glued)} do: {glued[:4]})")
    noid = [f"{y}/{k}" for y, node in side["years"].items() for k, p in node.items() if len(p) < 7 or not p[6]]
    chk(not noid, f"frozen seasons: every defender record carries its player id ({len(noid)} do not: {noid[:4]})")
    y22 = side["years"].get("2022", {})
    chk("byron murphy" in y22 and y22["byron murphy"][6] == "00-0035236", "2022's only Byron Murphy is stamped as the cornerback, so the tackle's card can tell it is not him")
    y25 = side["years"].get("2025", {})
    chk("byron murphy" not in y25 and sum(1 for k in y25 if k.startswith("byron murphy|")) == 2, "2025: the two Byron Murphys are two records")
    m = {p[1]: p for k, p in y25.items() if k.startswith("byron murphy|")}
    chk(set(m) == {"SEA", "MIN"} and m["SEA"][3] == "DL" and m["MIN"][3] == "DB", "one is Seattle's lineman, the other Minnesota's defensive back")
    tg_ix = side["wf"].index("targets")
    sea_t = (m.get("SEA") or [None] * 5)[4] or []
    chk(len(sea_t) <= tg_ix or (sea_t[tg_ix] or 0) < 20, "the tackle no longer carries the cornerback's coverage targets")
else:
    print("  (no def_weekly sidecar here — skipped)")
live = _load("triplecrown_seed.inseason.json")
if live:
    node = (live.get("nflverse") or {}).get(str(live.get("season")), {}).get("def_weekly") or {}
    glued = [k for k, p in node.items() if len([w.get("week") for w in p.get("weeks", [])]) != len({w.get("week") for w in p.get("weeks", [])})]
    chk(not glued, f"this season: no defender record holds a week twice ({glued[:4]})")
else:
    print("  (no in-season sidecar here — skipped)")

print("=== the committed playbooks: no player is named by his suffix ===")
import glob  # noqa: E402
import re  # noqa: E402
weak = []
for p in sorted(glob.glob(os.path.join(ROOT, "seeds", "triplecrown_seed.coaching.*.json"))):
    with open(p, encoding="utf-8") as f:
        c = json.load(f)
    for tm, blk in (c.get("teams") or {}).items():
        for gid, nm in (blk.get("names") or {}).items():
            if re.fullmatch(r"(Jr\.?|Sr\.?|II|III|IV|V)", str(nm)):
                weak.append(f"{os.path.basename(p)}:{tm}:{nm}")
chk(not weak, f"every playbook slot carries a surname ({len(weak)} are a bare suffix: {weak[:4]})")

print("=== linemen: a namesake is a second record, not a lost one ===")
rows = [
    # name, team, slot, pos, snaps, pass_grade, run_grade, gsis
    ("Connor McGovern", "BUF", "LG", "G", 2728, "B+", None, "00-0035262"),
    ("Connor McGovern", "NYJ", "C", "C", 1114, "C", "B-", "00-0032371"),
    ("Penei Sewell", "DET", "RT", "T", 3000, "A", "A", "00-0036908"),
    ("Penei Sewell", "DET", "LT", "T", 200, "B", "B", "00-0036908"),       # one man, two rows
]
df = pd.DataFrame(rows, columns=["name", "team", "slot", "pos", "pass_snaps", "pass_grade", "run_grade", "gsis_id"])
tmp = tempfile.NamedTemporaryFile("w", suffix=f".{os.getpid()}.csv", delete=False)
df.to_csv(tmp.name, index=False)
tmp.close()
_old_csv, _old_memo = nv._OL_GRADES_CACHE_CSV, dict(nv._OL_GRADES_BY_PLAYER)
try:
    nv._OL_GRADES_CACHE_CSV = tmp.name
    nv._OL_GRADES_BY_PLAYER.clear()
    ol = nv._ol_grades_by_player()
finally:
    nv._OL_GRADES_CACHE_CSV = _old_csv
    nv._OL_GRADES_BY_PLAYER.clear()
    nv._OL_GRADES_BY_PLAYER.update(_old_memo)
    os.unlink(tmp.name)
chk(set(ol) == {"connor mcgovern|00-0035262", "connor mcgovern|00-0032371", "penei sewell"}, f"both Connor McGoverns ship, keyed by id; the unique name keeps its bare key ({sorted(ol)})")
nyj = ol.get("connor mcgovern|00-0032371") or {}
buf = ol.get("connor mcgovern|00-0035262") or {}
chk(nyj.get("team") == "NYJ" and nyj.get("slot") == "C" and nyj.get("pass_grade") == "C", "the Jets centre is himself: his team, his slot, his grade")
chk(buf.get("team") == "BUF" and buf.get("run_grade") is None, "the Bills guard's missing run grade is NOT filled in from his namesake")
chk((ol.get("penei sewell") or {}).get("slot") == "RT" and (ol.get("penei sewell") or {}).get("pass_snaps") == 3000, "one man with two rows is still one record, his highest-snap row")

print(f"\nRESULT: {P}/{P + F} {'ALL PASS' if not F else 'SOME FAILED'}")
sys.exit(1 if F else 0)
