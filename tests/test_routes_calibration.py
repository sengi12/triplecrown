"""The in-season routes-run estimate (snaps x dropback rate) is corrected for role by a fit on
the last charted season: blocking tight ends come down, everyone else barely moves, and
without a charted season to learn from the plain estimate stands."""
import os
import sys

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(root, "src", "nflverse"))
import nflverse as nv  # noqa: E402

ok = True
def chk(c, label):
    global ok
    print(("  PASS: " if c else "  FAIL: ") + label)
    ok = ok and bool(c)

# Last season, charted. Thirty tight ends: the plain estimate says 300 for every one of them;
# the more he was thrown to, the more of those snaps were really routes. Thirty receivers whose
# plain estimate was simply right.
true, base, pos, tgt = {}, {}, {}, {}
for i in range(30):
    g = f"TE{i}"; share = 0.04 + 0.006 * i                 # targets per estimated route
    base[g] = 300.0; pos[g] = "TE"; tgt[g] = 300 * share
    true[g] = int(round(300 * (0.60 + 2.0 * share)))        # 0.68 … 1.03 of the estimate
    w = f"WR{i}"; base[w] = 400.0; pos[w] = "WR"; tgt[w] = 60 + i; true[w] = 400
base["OL1"] = 500.0; pos["OL1"] = "T"; true["OL1"] = 480

def install(season_now_base, season_now_pos, season_now_tgt, charted=True):
    nv._ROUTES_CACHE.clear(); nv._ROUTES_ESTIMATED.clear(); nv._ROUTES_CALIBRATED.clear()
    def _true(season):
        if season == 2025 and charted:
            return dict(true)
        raise RuntimeError("no participation file")
    nv._routes_true = _true
    nv._routes_base = lambda season: (dict(base), dict(pos)) if season == 2025 else (dict(season_now_base), dict(season_now_pos))
    nv._routes_usage = lambda season: (dict(tgt), {}) if season == 2025 else (dict(season_now_tgt), {})

# This season: a tight end nobody throws to, one who is a real receiver, a receiver, a rookie
# tight end with no history, and a returning blocker (TE0) who is suddenly being thrown to.
nb = {"blocker": 300.0, "receiver": 300.0, "wr": 400.0, "TE0": 300.0, "TE29": 300.0}
npos = {"blocker": "TE", "receiver": "TE", "wr": "WR", "TE0": "TE", "TE29": "TE"}
ntg = {"blocker": 300 * 0.04, "receiver": 300 * 0.20, "wr": 80, "TE0": 300 * 0.20, "TE29": 300 * 0.214}

install(nb, npos, ntg)
cal = nv._routes_calibration(2025)
chk(cal is not None and set(cal["coef"]) == {"TE", "WR"}, "the fit is made per skill position; a lineman is never fitted")
c = cal["coef"]["TE"]
chk(abs(c[0] - 0.60) < 0.02 and abs(c[1] - 2.0) < 0.1, "it recovers how a tight end's targets tell blocking from routes")
est = nv._routes_estimate(2026)
chk(abs(est["blocker"] - 204) <= 4, "a tight end nobody throws to is cut to the routes a blocker runs (300 -> about 204)")
chk(abs(est["receiver"] - 300) <= 6, "a tight end with a receiver's targets keeps his")
chk(abs(est["wr"] - 400) <= 4, "a wide receiver, whose plain estimate was already right, does not move")
# TE0 blocked last year (factor 0.68, weight 300/600): halfway between that and this year's role
chk(abs(est["TE0"] - 300 * (0.5 * 1.0 + 0.5 * 0.68)) <= 6, "a returning player's own factor from last season counts for half at 300 routes")
chk(est["TE29"] > est["TE0"], "and a returning receiver stays above a returning blocker with the same targets this year")
chk(2026 in nv._ROUTES_ESTIMATED and nv._ROUTES_CALIBRATED.get(2026) == 2025, "the season is flagged estimated, and calibrated against 2025")
chk(all(isinstance(v, int) for v in est.values()), "routes are whole numbers")

install(nb, npos, ntg, charted=False)
est2 = nv._routes_estimate(2026)
chk(est2 == {k: int(round(v)) for k, v in nb.items()} and 2026 not in nv._ROUTES_CALIBRATED and 2026 in nv._ROUTES_ESTIMATED,
    "with no charted season to learn from, the plain estimate stands and is still flagged estimated")

install({}, {}, {})
chk(nv._routes_estimate(2026) == {} and 2026 not in nv._ROUTES_ESTIMATED, "before snap counts publish there is nothing to estimate and nothing is flagged")

# a wild fit can never push a player outside the sane band
install({"x": 100.0}, {"x": "TE"}, {"x": 100 * 0.5})
nv._ROUTES_CACHE[("calib", 2025)] = {"coef": {"TE": [5.0, 0.0, 0.0]}, "prior": {}}
chk(nv._routes_estimate(2026)["x"] == 180, "the correction is capped (1.8x at most)")

print("RESULT: " + ("ALL PASS" if ok else "SOME FAILED"))
raise SystemExit(0 if ok else 1)
