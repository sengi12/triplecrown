#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════
# FFForge Test Runner
# Extracts the app JS from the built HTML, then runs all test suites.
#
# Usage:
#   ./run_tests.sh                          # uses ../index.html
#   ./run_tests.sh /path/../index.html
# ═══════════════════════════════════════════════════════════════════════════

DIR="$(cd "$(dirname "$0")" && pwd)"
HTML="${1:-$DIR/../index.html}"

# Tee ALL output to a log file so results can be inspected/grepped after a single run
# (no need to run the suite twice). Overwritten each run; latest results always at this path.
LOG="$DIR/last_run.log"
exec > >(tee "$LOG") 2>&1

# Step 0: If the app is maintained as src/ partials, rebuild the single-file index.html first
# so the tests always run against the source of truth (build.py concatenation is byte-identical).
if [ "$HTML" = "$DIR/../index.html" ] && [ -f "$DIR/../build.py" ] && [ -d "$DIR/../src" ]; then
  echo "═══ Building index.html from src/ ═══"
  python3 "$DIR/../build.py" || { echo "✗ build failed"; exit 1; }
  echo ""
fi

if [ ! -f "$HTML" ]; then
  echo "ERROR: HTML file not found: $HTML"
  echo "Usage: ./run_tests.sh [path/../index.html]"
  exit 1
fi

# Step 1: Extract the <script> block into check.js
echo "═══ Extracting app JS from $(basename "$HTML") ═══"
node "$DIR/extract_app.js" "$HTML"
echo ""

# Step 2: Syntax check
echo "═══ Syntax check ═══"
if node --check "$DIR/check.js" 2>/dev/null; then
  echo "✓ Syntax OK"
else
  echo "✗ SYNTAX ERROR"
  exit 1
fi
echo ""

# Step 3: Run all JS test suites
echo "═══ Running test suites ═══"
PASS=0
FAIL=0
SKIP=0
TOTAL=0

# Suites are QUEUED here and run together further down, several at a time. Each is its own
# process reading the same check.js, so they do not need each other's company — running them
# one after another left three of a CI runner's four cores idle for nine minutes.
#   TEST_JOBS=1 ./run_tests.sh     # the old one-at-a-time order, for chasing a flaky suite
Q_KIND=(); Q_NAME=(); Q_DESC=()
run_js_test() { Q_KIND+=("js"); Q_NAME+=("$1"); Q_DESC+=("$2"); }
run_py_test() { Q_KIND+=("py"); Q_NAME+=("$1"); Q_DESC+=(""); }

PASS_RE="(^[[:space:]]*(✓[[:space:]]*)?PASS([[:space:]:(]|$))|RESULT:[[:space:]]*PASS|:[[:space:]]*PASS([[:space:]]|$)"
JS_FAIL_RE="(^[[:space:]]*(✗[[:space:]]*)?(FAIL|MISS)([[:space:]:(]|$))|RESULT:[[:space:]]*[0-9/]*[[:space:]]*(FAIL|SOME FAILED)|:[[:space:]]*FAIL([[:space:]]|$)"
PY_FAIL_RE="(^[[:space:]]*(✗[[:space:]]*)?(FAIL|MISS)([[:space:]:(]|$))|RESULT:[[:space:]]*[0-9/]*[[:space:]]*(FAIL|MISS|SOME FAILED)|:[[:space:]]*FAIL([[:space:]]|$)"

report_js_test() {
  local name="$1" desc="$2" outfile="$3" rc="$4"
  if [ ! -f "$DIR/${name}.js" ]; then
    echo "  SKIP  $name — file not found"
    SKIP=$((SKIP + 1))
    return
  fi
  local output
  output=$(cat "$outfile" 2>/dev/null)

  # Count PASS/FAIL on the result TOKEN, not any line containing the word: a PASS line whose
  # label says "failed weeks are listed" is a pass, and a test that crashes before printing
  # anything is a failure (it used to be reported as "no assertions" and skipped).
  local p f skipped
  p=$(echo "$output" | grep -cE "$PASS_RE" || true)
  f=$(echo "$output" | grep -cE "$JS_FAIL_RE" || true)
  skipped=$(echo "$output" | grep -c "SKIP:" || true)
  if [ "$rc" -ne 0 ] && [ "$f" -eq 0 ] && [ "$skipped" -eq 0 ]; then
    # Non-zero exit with no printed failure = the script CRASHED. Even a crash after some
    # passes is a failure now: the assertions past the throw never ran, and treating it as
    # OK hid a renderRosterBar crash that skipped half the roster-tracker suite.
    f=1
    output="$output"$'\n'"FAIL: test crashed (exit $rc) — assertions after the crash never ran"
  fi
  TOTAL=$((TOTAL + p + f))
  
  if [ "$skipped" -gt 0 ]; then
    echo "  SKIP  $name ($desc)"
    SKIP=$((SKIP + 1))
  elif [ "$f" -eq 0 ] && [ "$p" -gt 0 ]; then
    echo "  ✓ OK  $name — ${p} pass ($desc)"
    PASS=$((PASS + 1))
  elif [ "$f" -eq 0 ] && [ "$p" -eq 0 ]; then
    echo "  ?     $name — no assertions ($desc)"
    SKIP=$((SKIP + 1))
  else
    echo "  ✗ FAIL $name — ${p} pass, ${f} fail ($desc)"
    echo "$output" | grep -iE "FAIL" | head -3 | sed 's/^/         /'
    FAIL=$((FAIL + 1))
  fi
}

run_js_test test_harness      "Core unit tests — QB state, slider fill, delta display"
run_js_test test_edits         "Editable field handlers (targets, receptions, catch%, yards, TDs)"
run_js_test test_v5            "Slider key dispatch (QB stats, target share, rushing)"
run_js_test test_v6            "Multi-QB snap shares and game splits"
run_js_test test_roster        "Historical roster accuracy (per-season team assignment)"
run_js_test test_integration2  "End-to-end integration (seed→state→rankings)"
run_js_test test_inflation     "Target inflation fix (Chase actuals preserved)"
run_js_test test_cascade       "QB attempts cascade to receiver target pool"
run_js_test test_receivers     "Receivers populate when projections omit targets"
run_js_test test_pace          "Pace extrapolation (games slider scales stats)"
run_js_test test_zero          "0-games pace preservation (rate survives trip through 0)"
run_js_test test_workingset    "Working set preserved across reference season views"
run_js_test test_batch2        "Format presets, vacated production, auto-populate rankings"
run_js_test test_batch3        "Editable reception share, vacated roster membership"
run_js_test test_batch4        "Headshot resolution, roster merge, vacated sort, target reconcile"
run_js_test test_games         "Projected games from passing-yards share (ATL/CIN)"
run_js_test test_import_qbgames_roster "Import: committee QB games + QB/WR/RB roster preserved at 0"
run_js_test test_seasons       "10-year season tab rendering"
run_js_test test_discrepancy   "Receiving-yards discrepancy detection and reconcile"
run_js_test test_flacco_app    "Flacco per-team split flows through app correctly"
run_js_test test_app_weekly    "App-side weekly aggregation matches Python builder"
run_js_test test_season_click  "Season click loads instantly with real data"
run_js_test test_roster_merge_flag "mergeRosterPlayers must not pollute SEED[team] with a non-array flag (season-switch bug)"
run_js_test test_league_picker  "Sleeper league picker: username→leagues, scoring/SF labels, completed-draft handling"
run_js_test test_link_open       "League picker links an upcoming draft via existing follow machinery"
run_js_test test_espn_league     "ESPN league linking: league link→manager→account, player resolution to Sleeper ids, slot/scoring translation, public-only guard"
run_js_test test_espn_ui         "League setup screen: platform tabs render, limitations stated, Sleeper flow unchanged"
run_js_test test_gateway_crypto  "League gateway envelope encryption: tenant separation, tamper detection, key rotation, no plaintext at rest"
run_js_test test_gateway_validate "League gateway input validation: Cookie-header injection, SSRF boundary, OneID bundle rejection"
run_js_test test_roster_ownership "Roster ownership chip: id+name lookup, Sleeper/ESPN parity, leaguemate-controlled text escaping"
run_js_test test_dynasty_drafts   "Dynasty league /drafts resolution (real Sleeper data: single complete draft)"
run_js_test test_scoring_apply    "Sleeper scoring→model conversion + format detection (real QCK/dynasty data)"
run_js_test test_rounding        "Sleeper scoring float-noise rounding (clean 10/25, preserves custom values)"
run_js_test test_pick_applies_scoring "Linking a league applies its full scoring & switches format"
run_js_test test_dynasty_sf       "Dynasty-superflex format detection (dynasty_2qb) + graceful ECR fallback"
run_js_test test_sharp_app       "Advanced Stats (Warren Sharp): per-team cards, league-wide sortable table, rank badges"
run_js_test test_sumer          "Advanced (SumerSports) rankings: season gating, name lookup, data-driven columns, formatting"
run_js_test test_college_card   "Rookie college player cards (ESPN gamelog): data-driven cols, AVG→YPC, opponent logos, team tag, totals"
run_js_test test_epa_decimals   "EPA/Play shows 2 decimals for small-magnitude values; larger stats stay 1dp"
run_js_test test_sharp_edge      "Advanced Stats edge cases (empty seed, missing team, no-team fallback)"
run_js_test test_sos_defense    "SOS chart/table, defensive tables, Offense-Defense toggle, % on rate cols, full team names"
run_js_test test_coaches        "Coaching staff: live ESPN HC fetch, playcaller flag, coordinator classification + scheme carryover"
run_js_test test_dc_carry       "Defensive carryover excludes Coverage-by-Position (tendencies + coverage schemes only)"
run_js_test test_hc_playcaller  "Play-calling HC scheme carryover (HC former team drives offense, overrides OC)"
run_js_test test_additions_app  "New Additions tab: FA/draft/trades tables, sorting, money format, per-team gating"
run_js_test test_losses_app     "Notable Losses section: FA losses with destination team, sorting, tab rename to Roster Changes"
run_js_test test_pos_colors    "Additions/losses: fantasy positions (QB/RB/WR/TE) Sleeper-colored, defense neutral, destination logos"
run_js_test test_pcard          "Player card: FPTS from scoring, QB color thresholds (INT 0/1/2), season rows, BYE, render"
run_js_test test_pcard_click    "Player card click: onclick single-quote escaping (the no-popup bug), apostrophe names, overlay opens"
run_js_test test_player_notes   "Player notes: session persistence plus export/import round-trip"
run_js_test test_input_injection "Input-injection regression coverage: HTML/JS context escaping in card/render paths"
run_js_test test_supabase_validate "Cloud-save validation: prototype-pollution, bounds, size caps, field whitelist"
run_js_test test_teamcolor      "Player card: team-color hero gradient, light-color darkening, watermark logo"
run_js_test test_pcard_pos      "Player card positions: QB rushing group, RB/WR/TE schemas, YPC/YPT math, 3-group scroll"
run_js_test test_league_rank    "League-rank badges: distinct raw/share/team ranks, fewer-is-better, carry-share excludes QB, stale-distribution regression across a season switch"
run_js_test test_pcard_adv      "Player card advanced: RANK by format, QB/WR/RB new stats, season totals row (sum/max/rate)"
run_js_test test_pcard_meta     "Player card meta: height format, age decimal, jersey, HT/WT/college, is_away_team + opp logo"
run_js_test test_qb_passing     "QB passing consolidated: ATT|CMP|PCT|YD|LNG|RTG|RZ|TD order, ATT restored, totals"
run_js_test test_ol_tagging     "OL stat tagging: every stat taggable, whole line offered as targets, relevance by phase"
run_js_test test_ol_card        "OL grades card: tab wiring, coarse percentile bands (no false-precision rank), penalty split, attribution caveat"
run_js_test test_ol_college     "A rookie lineman's OL tab: his college unit's line by season with FBS percentiles — alone without NFL grades, beneath them with; the prospect panel stays out of the way"
run_js_test test_rb_fan         "RB rushing fan: tab wiring, SVG chart, OL slot cards for all five linemen, lane legend"
run_js_test test_ol_projection  "OL projection: ranks from projected starters, baseline ranks until depth charts load, roster fallback, RB fan rank"
run_js_test test_owner_surfaces "Owner pills: projection rows, rankings OWNER column, search row layout, nothing when no league is synced"
run_js_test test_playbook_insights "Playbook modal: swipe-close on every tab, league-baselined TD regression, RZ leader sample floor, modeled pool, Scheme ranks + pre-FTN blanks"
run_js_test test_progress_bar   "Team progress bar: counts edited working-set teams only — not materialised state, not Rankings, not reference seasons; undo/import"
run_js_test test_audit_fixes    "Live-audit regressions: import merge/targets/season, copy zeroing, shape-aware cache, weekly fetch cache, escaping, D/ST failed weeks, 2QB SF, onerror guards, shape restore"
run_js_test test_audit_fixes2   "Live-audit regressions II: week-range re-applies after season switch, draft follow lands on the projection season, traded picks credit the receiving roster"
run_js_test test_progress_baseline "Progress bar re-baselines on a Projections Manager load AND on every cloud Save (vs saved), keeps undo history, survives session restore, drops on reset/import"
run_js_test test_roster_fill      "Roster fills stay off the rankings/export until dialed up (564 not 841); progress bar repaints on the edit itself"
run_js_test test_time_machine     "Time machine (--as-of): frozen seed state pins the clock, skips the live probe, truncates live pulls to completed weeks"
run_js_test test_consistency    "Consistency grade: DNP weeks excluded and labelled, <10-snap games skipped, graded under the scoring shown on the card"
run_js_test test_route_tree     "Route tree card: alignment/route distribution rendering"
run_js_test test_qb_chart       "QB passing chart card rendering"
run_js_test test_ai_compare     "AI compare: BYO-model grounding, free-first call discipline, output escaping"
run_js_test test_def_weekly     "Defensive weekly card: per-defender logs and totals"
run_js_test test_live_defense   "In season: the defender card asks for the frozen file by last season and tries once; the live Roster tab leads with the ESPN depth chart"
run_js_test test_cfb_prospect   "College prospect panel: percentile bars vs past draft classes, per-position season tables, escaping, degrades to nothing without college data"
run_js_test test_tc_model       "TC model row on the player card: Sleeper-vs-model comparison, agree/disagree chip thresholds, degrades to nothing without a tc block"
run_js_test test_qb_extras      "QB extras: ATT/CMP/RZ color coding, vs prefix for home games"
run_js_test test_pcard_freeze   "Player card: WK + OPP columns frozen (sticky) like league-wide advanced stats"
run_js_test test_mobile_layout   "Mobile: horizontal-overflow lock, additions tables scroll in-container, frozen team column"
run_js_test test_pcard_layout   "Player card layout: fixed hero, single scroll region, non-sticky season title"
run_js_test test_persist        "Session persistence: save/load/restore working projections + scoring + format, season guard, reset clears"
run_js_test test_persist_quota  "Session persistence under storage pressure: capped persisted undo depth, degraded save keeps projections, memoized availability probe"
run_js_test test_sos_arc        "SOS arc: ESPN schedule parse, opponent win-total sum, missing-data skip, arc render"
run_js_test test_qb_duress      "Passing chart: the Under Duress panel — clean / hit-or-sacked / vs blitz lines with ratings, PFR pressure counts, one game or season to date"
run_js_test test_played_weeks   "Week sliders on the season in progress: the whole season on the track, the thumbs held to the weeks a team has played (the week in progress once its game kicked off), the rest dimmed; the banner chip reads the played week"
run_js_test test_slider_touch   "Week slider knobs on a touch screen: a 44px grab area above the rail, the drawn dot still on the rail's first and last week"
run_js_test test_dvp_dst_popup  "Defenses tab: the D/ST column, the popup of players a matchup touches, and Games opening the sidebar on a desktop"
run_js_test test_swing_fallback "Win-chance chart when ESPN is out of reach or the season is an earlier one, repaints held during a matchup swipe, the phone rankings table at full card width"
run_js_test test_ask_parity "Ask TripleCrown reads what the MCP serves: every MCP section is an on-device app_data root, sidecars load when asked for"
run_js_test test_betrayal_index "Betrayal Index: quarterback EPA rank against his defense and special teams rank per start, three-start bar, week filter, chart, table, its own Advanced page"
run_js_test test_matchup_swipe "Matchup card pages between matchups on a swipe from anywhere on it: one paint per frame, flick and distance thresholds, scrolls and inner scrollers left alone, no repaint mid-swipe"
run_js_test test_live_ingame    "In-game live stats: a one-minute cadence while games are on, five otherwise; the Live tab and banner say so"
run_js_test test_leaders        "Leaders sidebar: ranked by points under the loaded scoring from Sleeper week rows, position + rookie filters, week/season pick, shortened names, desktop + in-season only"
run_js_test test_leaders_weeks  "Leaders over a stretch of weeks: Season mode follows the league-wide week window from the rank chips' window pool (mapped to the panel's records), nothing fetched until a window is set, the season list stands while it loads, the card compact in the sidebar and whole when wide, a window moved elsewhere repaints the list"
run_js_test test_standings_tiebreak "Standings: the NFL's division tiebreakers over the season's results (sidecar points + ESPN boards), the multi-club restart, 0-0 between winners and losers"
run_js_test test_tracker_week   "The tracker's week: the finished week holds through Tuesday and until Wednesday 06:00 ET, only while Sleeper's display_week is behind; board, Game Center and Leaders agree"
run_js_test test_la_standings   "League Analyzer · Standings & playoff picture: Sleeper's order, the playoff line, division seeding, conservative clinched / in / bubble / out, games back"
run_js_test test_la_myteam_cards "League Analyzer · My Team cards: upgrade path (weakest slot + partners with a spare), trade fit (two-way partners only), league heat map, bye exposure from the sidecar, dynasty-only age timeline, roster construction, the this-week strip, masonry layout"
run_js_test test_game_center    "Game Center: the right sidebar minimised / maximised, the week's games with scores, per-game players by position (QB..K, D/ST, defenders) with the league's exact Sleeper points, stat lines and fantasy owners"
run_js_test test_live_feed      "Live feed: every game at once from the scoreboard's last play, filtered to your synced leagues with the points each play moved under that league's scoring, narrowable to your own matchup"
run_js_test test_game_detail    "Game detail: the ESPN summary — the play feed (key plays, headlines, running lines, RZ, score after), the quarter line, the box score, the fantasy pane's league switcher with owners and projections"
run_js_test test_gc_hero_layout "Game Center hero on a narrow screen: a size container (not a media query) so a 200px sidebar and a phone each lay out right, nicknames that clip instead of sitting on the score, each score beside its own club, one hero height all game, and the player card's active chip keeping its icon on a white ground"
run_js_test test_games_sheet    "Games sheet: the Game Center on a phone — a pill bottom-right (red while a game is on), a half/full bottom sheet with the week's games as a rail and the picked game's lines, the selected team's score in the picker bar; steps aside for a draft follow, desktop and off-season"
run_js_test test_gc_board_fail  "Game Center: a scoreboard read that fails (ESPN refusing the network) names the failure and offers a retry instead of an endless loading games; a later read or the live board landing fills the list; an empty week reads no games"
run_js_test test_gc_wheel  "Game tracker: a wheel turned over the pinned field scrolls the plays under it; over the plays, sideways, or pinching it stays out of the way"
run_js_test test_rank_weeks  "Rankings over a stretch of weeks: the board takes the window pool's totals, FPTS, VOR and pts/game with its rank at the position; nothing fetched until a window is set; the team tabs' pts/g carries a position rank over the same weeks"
run_js_test test_week_board     "Week board: ESPN scoreboard → game state + record per team; sidebar dots and the big header record in the Live view"
run_js_test test_power_score    "Power Score: six-metric average rank (real points), week-by-week trajectory, team chip, SOS column"
run_js_test test_sos_schedule   "SOS schedule strip: difficulty buckets, BYE weeks, collapse/expand bars, logo jumps (team projections, DvP defense card)"
run_js_test test_roster_tracker "Roster tracker: lineup from league settings, pick bucketing, slot-fill w/ FLEX+bench, username resolution, seat claim, bar+panel render, drawer swipe open/max/close"
run_js_test test_draft_scoring  "Draft scoring sync: mock draft applies its own scoring_type (ppr/half/std/2qb/dynasty), default bench=5"
run_js_test test_pick_projection "Projected-pick line: slot-on-clock for snake/linear/3RR, picks-until-my-turn (3 worked examples)"
run_js_test test_slot_counts   "Mock-draft lineup from settings.slots_* counts + bench = rounds - starters"
run_js_test test_pickline_hide  "Pick lines render with hide-drafted ON and OFF, placed correctly; ADP column after TIER sorts the market board"
run_js_test test_rank_cols      "Rankings column customization: TC column left of ADP, hide/reorder prefs, stat-group hiding, Reset button, reference seasons drop ADP+TC, persist round-trip"
run_js_test test_bafl_mode      "BAFL Mode: category-league lens through calcFpts (yardage over PPR, rushing QBs, INT bite), auto-on when the BAFL league links, panel toggle round-trip"
run_js_test test_stacking       "Stacking: TD-scaled QB-receiver correlation tie-breaker in the advisory, partner finder, cap, within-position leapfrog"
run_js_test test_advisory_reason "Advisory reasoning: tier-break urgency (bounded, VOR still decides), BAFL derivative category weighting, local app-data AI tools"
run_js_test test_pcard_seasons   "Player card seasons: BAFL-style tabs (lazy, newest auto-opens, empty greys), opponent logos on future/missed rows, college rep-season honesty + career row, week-1 RB receiving"
run_js_test test_chat_guard      "Chat guard: stats vocabulary, player initialisms/aliases ground and pass (JSN field report), empty-board race fails open, fence holds"
run_js_test test_playbook_live   "Playbook on the live season: a missing coaching sidecar is remembered, the modal falls to the newest playsheet, render path bounded (no microtask spin)"
run_js_test test_pcard_dock      "Player tabs (dock): drill-downs add tabs, switching restores the view, closing lands on the neighbour, ✕ clears all, bounded"
run_js_test test_ngs_live        "Next Gen Stats live strip: per-game/season tiles under the charts, colored vs league median with per-stat direction, honest absences"
run_js_test test_target_map      "Target map: every target drawn at its depth and side, after-catch tails, TD ring + tag, charted routes as paths to the catch, Map default / Zones / Tree views, NGS deep link"
run_js_test test_seed_names      "Seed names: a Sleeper name finds the nflverse key (Joshua/Josh Palmer), exact first, then alias, then the lone teammate; ambiguous or unknown stays plain"
run_js_test test_ol_window       "Offensive line by week window + the O-Line pane: unpublished PFR fields stay missing (never 0 / 32nd), pbp fields keep real zeros, the per-game run-blocking score averages what exists, the form boards and the Season pane"
run_js_test test_la_ol_weeks     "Leagues · O-Line on the shared week card: the league-wide window (span or picked weeks, cut to the weeks the block holds) is the stretch the boards rank, Last 4 wks is one tap, the same weeks the Defenses lens and the Rankings board filter on"
run_js_test test_tendencies_tab  "The Playbook's Tendencies tab: team vs league on paper, ranks, the live season in the season row, the sheet left as one page whose scripts parse"
run_js_test test_identity_tab  "The Playbook's Identity tab: per-week counts summed over the weeks picked, ranked into league percentiles and drawn as a wheel for either side of the ball; the trait's weekly line, signature, similar teams and table; byes and missing charting read honestly"
run_js_test test_playbook_charting  "The Playbook on charted sets for the season in progress: the flag, the assumed split, no routes, the subtitle"
run_js_test test_scheme_weeks  "The Playbook over a stretch of weeks: one shared week card under the tabs on the team's key; the aggregate takes a window; the playsheet gets it as FV.weeks and its game dropdown is a one-week window; Scheme, Red Zone drive panels, Sleeper RZ usage and the regression sum the window and cache by it"
run_js_test test_native_auth      "Google sign-in inside the phone app: system browser + the app's own callback scheme"
run_js_test test_manifest         "Installable app: the web manifest, its icons and the Pages deploy, the Capacitor shell config"
run_js_test test_week_hub        "This Week hub: per-league scoring contexts, week projection, lineup fill + lineup.py callout grades, waiver reasons, FAAB pacing, end-to-end league"
run_js_test test_faab_trade      "FAAB as a tradeable asset: the dollars->value curve off the league's own wire, the dollars that even a gap, money never counting as the stud, and a team only sending what it has left"
run_js_test test_la_trade_history "Trade history: Sleeper's transaction log read into a ledger (adds credit the receiver, drops are the mirror, picks follow owner_id, FAAB follows receiver), filters by player/position/picks/manager/season, the per-leg sweep with its cache and backoff, and earlier seasons resolved against their OWN roster map"
run_js_test test_ai_compare_week "Compare in-season: this-week line (projection, opponent DvP rank, last-3, live ranks) in the packet, start/sit prompt; off-season untouched"
run_js_test test_keys            "Keyboard shortcuts: one table drives handler + sheet; Mod is ⌘/Ctrl; never while typing (Esc excepted); Game Center / Rankings / Leagues groups; your own keys persist, a collision frees the old owner; Esc closes the top layer"
run_js_test test_ai_textcalls    "AI text-style tool calls: <invoke>/<function=>/fenced calls parse and run; the last request of a send is always an answer (no tools); leaked call blocks never render"
run_js_test test_live_default    "In-season the Projections view lands on Live once a game is played; taps remembered; past-season/Rankings boot untouched; once per session"
run_js_test test_pcard_topbar    "Player card · top bar: icon tabs (inactive collapse to icons on a phone), the PROJECTIONS toggle drops the model row down, one season picker that is a strip wide and a menu on a phone"
run_js_test test_pcard_news      "Player card · Latest news: Sleeper's per-player feed as collapsed rows (headline, age, source; description/analysis/link on tap), 10-min cache, none for a D/ST, empty on failure"
run_js_test test_pcard_leagues   "Player card · In your leagues: one row per synced Sleeper league (mine / owner / available), format subtitle, cached per session"
run_js_test test_projection_list "buildProjectionList: the projection board on any season tab (working set swapped in, globals restored, own cache); analyzer maps + hub read through it"
run_js_test test_la_trends_wk1   "Trends after week 1: breakouts vs the projection, Sleeper 24h adds/drops, thin pace/usage, season-so-far teams, the week-2 switch"
run_js_test test_la_chop         "Chopped leagues: the Chopping Block — safe % by simulation, chop/danger/safe bands, chopped teams read off finished weeks, the pane swap"
run_js_test test_la_bafl         "League Analyzer BAFL Mode: the BAFL app's matchup card — category math, blend, win probability, ticks, projected line, the pane in BAFL Mode"
run_js_test test_draft_lifecycle "Draft follow lifecycle: start/stop generation token, completion detection, keeper-aware clock, stop cleanup, follow persistence"
run_js_test test_vona_options   "VONA pools/pAvail export, options popover (render/toggle/empty), synced-league picker row + username carry-over"
run_js_test test_injury_timeline "Reported injury timelines beat the book estimate (popup + absence weeks); injury tag popup toggle-closes"
run_js_test test_scroll_guard   "Floating-surface scroll guard: page frozen behind popups/cards, inner scrollables (both axes) keep working"
run_js_test test_mobile_scale   "Mobile slider scale (compressed range, true-max typing) + the ⓘ info-popup system"
run_js_test test_vacated_rush    "Vacated carries note (+ RZ enrichment on vacated targets/carries)"
run_js_test test_history_path  "Prebuilt seed HISTORY path produces correct splits"
run_js_test test_snap_fallback "Snap-data-missing fallback counts games correctly"
run_js_test test_weekrange     "Week-range slider aggregation (Tucker Kraft hot stretch)"
run_js_test test_weekrange_e2e "Week-range filter flows through shares + pools end-to-end"
run_js_test test_week_lock     "Week slider padlock: one window on every week card, moved from any page, the tabs' numbers follow it, picks survive a click off, the lock survives a reload, unlock holds the card still"
run_js_test test_pcard_weeks   "Player card over the shared week window: the game log dims the weeks outside it and totals the ones inside (offense, defenders with rebuilt rates, D/ST); the charts combine the window's games (counts add, ratings and NGS weighted by attempts or targets, no ranks); the padlock reaches the card; reset lifts it; no window changes nothing"
run_js_test test_ecr           "ECR lookup, format↔scoring sync, default sort"
run_js_test test_ypc_build     "YPC calculation + ECR attached to player list"
run_js_test test_undo          "Per-team undo: restore, multi-step, isolation, dedup"
run_js_test test_autoload      "Auto-load ffforge_seed.json at boot (ECR), graceful CORS fallback"
run_js_test test_boot_parallel  "Boot network shape: seed download overlaps the Sleeper season probe, fetched once, cacheable"
run_js_test test_seed_fetch_encoding "Seed .gz loads whether the host inflates it (Content-Encoding) or serves it opaquely (GitHub Pages)"
run_js_test test_guarded_globals "Every 'typeof x' guard names something that actually exists"
run_js_test test_la_popovers    "League Analyzer radar/cliff popovers open, replace, and close without throwing"
run_js_test test_note_scope     "Stat-tag metadata splits across row scope + cell and reassembles identically"
run_js_test test_bounded_caches "Rankings HTML cache is byte-bounded; coaching seasons are LRU-evicted and trimmed on tab-hide"
run_js_test test_rankings_stream "Rankings mobile: rows stream into the tbody (no quick-open notice); Filters/search/pos taps update in place"
run_js_test test_mobile_hardening "iOS/Android hardening: safe-area+dvh in the build, keyboard-aware popups, bounded caches, undo budget, per-body sticky headers"
run_js_test test_vor_vona "VOR/VONA structure: restricted flexes, optimal lineup gain, keeper windows, K/DEF profiles, replacement line, DEF icons"
run_js_test test_boot_embedded_tdz "Baked/embedded boot path touches no not-yet-initialised binding (concat-order TDZ)"
run_js_test test_touch_inputs     "Phone text entry: every text-entry control is 16px under (pointer:coarse) so iOS never zooms the page, and the rule sits in the last stylesheet where no later file can undo it"
run_js_test test_playbook_games  "Playbook: the coaching payload ships a row per play instead of ~80 precomputed buckets (44% smaller), the app adds up whichever the filters select, and the playsheet can filter to one game"
run_js_test test_baked_boot    "Baked-in seed boots self-contained with no fetch (phone/file:// safe)"
run_js_test test_ecr_load      "Seed load populates ECR (incl. ECR-only seeds, the empty-seed bug fix)"
run_js_test test_copy_undo     "Undo for copy-to-working actions (cross-team Pittman case, seed+working revert)"
run_js_test test_copy_noroster "Copy-from-prev-season works when roster unverifiable (seed-only, no Sleeper DB)"
run_js_test test_contracts     "Dynasty contract columns (Age/APY/FA, next-year FA red, dynasty-only)"
run_js_test test_ktc           "KeepTradeCut player-card link: slug lookup, URL build, position guard, misses"
run_js_test test_ktc_game      "Keep Trade Cut game deltas enforce KEEP > TRADE > CUT ordering"
run_js_test test_tc_season      "TC_SEASON: month-aware fallback, full state parsing (phase+week), seed adoption precedence, started/completed truth table"
run_js_test test_seed_season_adopt "Seed loaders adopt the seed's own season + state block (2030 seed labels itself 2030)"
run_js_test test_startup_cache  "Startup: the player DB and the completed weeks' sum kept on the device, seeds asked for by content hash, the first screen on the last launch's NFL clock"
run_js_test test_live_season    "Live current-season stats: raw keys survive into HISTORY, working set untouched, once-per-completed-week guard"
run_js_test test_pace_baseline  "Kickoff snapshot: freeze-once, wrong-year/reference guards, quota degradation, late frozenWeek"
run_js_test test_pace_view      "Pace view: stint summing, badge thresholds, index vs frozen baseline, cache key varies by mode+epoch"
run_js_test test_la_inseason    "LA in-season tabs: season gating, matchup pairing + featured card, ESPN empty state, poll gating"
run_js_test test_player_list_shared "League-rank chips read the cached player list uncopied: no copy of the league per chip or per page, same data, same refresh signals"
run_js_test test_rank_fit "Rankings board fits the screen (no page scroll, no dead strip), one-row header, FPTS shown when sorted by it, phones reveal a screenful first"
run_js_test test_name_match "A play's names: the initial has to fit, the defender is on the other club, and a namesake is never guessed (T.Hunter is Travis, not Danielle)"
run_js_test test_la_live_left   "LA matchup cards: a game in progress keeps the unplayed share of its projections (quarter + clock off the scoreboard, kickoff time without it)"
run_js_test test_la_swing       "LA matchup swing chart: plays replayed into a win-chance line (game fraction, projections shrinking as games run, finals snapping to Sleeper totals, the swings pinned by player), the windows of the weekend, the SVG + recap, loading states"
run_js_test test_la_dvp_lineup  "DvP fppg under league scoring + rank direction; lineup adjustment clamps and degradation"
run_js_test test_playoff_primer "Playoff primer, opponent-adjusted DvP, upcoming schedule on cards"
run_js_test test_nav_history "Advanced view tabs and nav entry; back/forward history, player card entry"
run_js_test test_la_trends      "Trends overhaul: Season panes, team tendencies, real RZ regression input, ROS schedule multiplier, injury tags"
run_js_test test_la_snaps       "Trends · Snaps: snap share week over week from Sleeper's cached weekly rows, the sidecar's nflverse snaps where Sleeper is blank, last season as the week-1 baseline, role tiers, season highs, scope; a missing week is unknown, never a benching"
run_js_test test_la_trends_weeks "Trends over a stretch of weeks: the shared week card on Trending, Usage, Snaps and Teams, each comparing the chosen weeks against the rest of the season outside them (never the whole season); no window reads as before; Pace, TDs and ROS say the window does not apply"
run_js_test test_qb_room       "QB room: SPLIT SQUAD only with 2+ projected starters; one starter collapses to a minimized block; room toggle reveals the bench"
run_js_test test_qb_games_only  "Games-only mode: games shift without rescaling totals (rates re-derive), floor of 1, per-team toggle"
run_js_test test_swipe_la_preview "Tab swipe: laSetTab parsing, LA preview whitelist, cache-only previews (no fetch from a gesture)"
run_js_test test_la_value_lens   "League Analyzer value lens: dynasty on the chart (games do not move it), redraft on ROS worth, the VOR/Dynasty pin kept per league, the trade page's basis tag, one week is noise in the blend"
run_js_test test_la_trade_blend  "League Analyzer tradesourced blend: FP chart nudged toward real Sleeper trade values (confidence-weighted), the Chart/Blend/Market source pins, gated to the dynasty basis and covered players"
run_js_test test_la_trade_situation "Trade situations: contend/retool/rebuild per roster from the persona + standings, assets priced by the chair, deals judged from both chairs, SELL HIGH / WIN NOW lanes, the ledger's tendency tag, the cards on the page"
run_js_test test_theme           "Themes: the menu list, Navy default with no attribute, the choice on <html> and in localStorage, the PWA bar colour, a token block per theme, the early-boot replay"
run_js_test test_inseason_sidecar "In-season sidecar: adoption + NFLVERSE merge, baked path, reset, gz URL with query"
run_js_test test_live_freshness "Live-data provenance — which games the sidecar holds, when nflverse posted, when it was baked"
run_js_test test_live_adv_cards "Advanced tab in-season: PFR pressures + missed tackles in the week window, ≈ on inferred personnel, pending coverage card, the season fallback at rollover, post-season weeks 19-22"
run_js_test test_routes_est_flag "Routes Run estimate: the seed flag survives every table rebuild so the ≈ button shows on the rankings page, situational splits included"
run_js_test test_nfl_playoffs   "NFL playoff picture: standings from results, division and wild-card tiebreak order, seeds, clinched/eliminated on records, the bracket view"
run_js_test test_draft_order    "Projected NFL draft order: record, strength of schedule and tiebreak order, playoff rounds, traded picks, team needs from play and contracts, the Advanced tab"
run_js_test test_past_season_finals "A finished season shows what happened: the playoffs as played (scores, champions, checked against five real brackets), the draft order from real playoff results, and the draft as held, every pick a player card"
run_js_test test_la_bracket     "LA playoff bracket: league format (spots, byes, round weeks), fixed vs re-seeded projection, Sleeper bracket once under way, the Standings card"
run_js_test test_la_past_season "LA past seasons: each player's club, opponent, result and projection are that week's; planning tools move to next week during the hold; decided matchups read FINAL"
run_js_test test_la_swing_roster "How it moved: play names read against the game's own box score (namesakes, players who changed clubs); the recap opens to every big play"
run_js_test test_mcp_worker     "Cloudflare MCP worker: the bake, Streamable HTTP protocol, every tool byte-equal to the stdio server"

# Step 4: Python tests
echo ""
PYBUILD="$DIR/../build_seed.py"
if [ -f "$DIR/test_flacco_split.py" ] && [ -f "$PYBUILD" ]; then
  for pyt in test_builder_namesakes test_betrayal_games test_live_adv_metrics test_routes_calibration test_prospect_board test_flacco_split test_bake test_coord test_afc_nfc test_hc_hist test_hc_tables test_role_parse test_wiki_table test_ecr_py test_ecr_extract test_otc_extract test_sharp_pull test_sos_pull test_roster_moves test_roster_truth test_sumer_pull test_ktc_pull test_ktc_shape test_seed_refresh test_seed_cache test_sidecar_guard test_ol_pipeline test_state_block test_cfb_classes test_combine_prospect test_tc_projections test_market_archive test_inseason_truncate test_inseason_snaps test_def_pass_rush_rate test_draft_sim test_draft_picks test_draft_history test_draft_playbook test_draft_corpus test_trade_corpus test_manager_profile test_weekly_charts test_cfb_ol_unit test_tc_mcp test_ol_team_fallbacks test_tendencies test_identity test_team_success_rate test_coaching_charting test_site_stamp test_skill_stints; do
    [ -f "$DIR/${pyt}.py" ] && run_py_test "$pyt"
  done
else
  echo "(Skipping Python tests — build_seed.py not found at $PYBUILD)"
  SKIP=$((SKIP + 1))
fi

# Step 5: run everything that was queued, TEST_JOBS at a time, then report in queue order.
if [ -z "$TEST_JOBS" ]; then
  TEST_JOBS=$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 2)
fi
case "$TEST_JOBS" in ''|*[!0-9]*|0) TEST_JOBS=1 ;; esac
RUN_TMP=$(mktemp -d "${TMPDIR:-/tmp}/tc-suite.XXXXXX")
trap 'rm -rf "$RUN_TMP"' EXIT
# Parsed once, reused by every suite: each one loads the same multi-megabyte check.js.
export NODE_COMPILE_CACHE="${NODE_COMPILE_CACHE:-$RUN_TMP/v8}"

i=0
while [ "$i" -lt "${#Q_NAME[@]}" ]; do
  if [ "${Q_KIND[$i]}" = "js" ]; then
    [ -f "$DIR/${Q_NAME[$i]}.js" ] && printf '%s node %s\n' "$i" "$DIR/${Q_NAME[$i]}.js"
  else
    printf '%s python3 %s\n' "$i" "$DIR/${Q_NAME[$i]}.py"
  fi
  i=$((i + 1))
done > "$RUN_TMP/jobs"
echo "  (${#Q_NAME[@]} suites, $TEST_JOBS at a time)"
# One line per job: index, interpreter, file. No path here may hold a space.
# Every suite runs under a time limit. One that never exits (it happened once in CI: the same
# commit had passed an hour earlier) used to sit there until the workflow's 40-minute step
# timeout killed the whole run without naming it. Now it is stopped, given ONE more go (a hang
# that does not repeat is a flake, not a red build), and if it hangs again it fails by name.
TEST_TIMEOUT="${TEST_TIMEOUT:-300}"
TIMEOUT_BIN=$(command -v timeout || command -v gtimeout || true)
RUN_TMP="$RUN_TMP" TEST_TIMEOUT="$TEST_TIMEOUT" TIMEOUT_BIN="$TIMEOUT_BIN" xargs -P "$TEST_JOBS" -L 1 sh -c '
  run() { if [ -n "$TIMEOUT_BIN" ]; then "$TIMEOUT_BIN" -k 10 "$TEST_TIMEOUT" "$2" "$3"; else "$2" "$3"; fi > "$RUN_TMP/$1.out" 2>&1; }
  run "$@"; rc=$?
  if [ "$rc" -eq 124 ] || [ "$rc" -eq 137 ]; then
    echo "$3: no exit after ${TEST_TIMEOUT}s, trying once more" > "$RUN_TMP/$1.retry"
    run "$@"; rc=$?
    if [ "$rc" -eq 124 ] || [ "$rc" -eq 137 ]; then
      echo "FAIL: timed out — the suite did not exit within ${TEST_TIMEOUT}s, twice" >> "$RUN_TMP/$1.out"
    fi
  fi
  echo "$rc" > "$RUN_TMP/$1.rc"' _ < "$RUN_TMP/jobs"
# Say which suites needed the second go, so a recurring one gets noticed before it turns red.
for r in "$RUN_TMP"/*.retry; do [ -f "$r" ] && echo "  ⚠ $(cat "$r")"; done

PY_HEADER=0
i=0
while [ "$i" -lt "${#Q_NAME[@]}" ]; do
  name="${Q_NAME[$i]}"
  rc=$(cat "$RUN_TMP/$i.rc" 2>/dev/null || echo 1)
  if [ "${Q_KIND[$i]}" = "js" ]; then
    report_js_test "$name" "${Q_DESC[$i]}" "$RUN_TMP/$i.out" "$rc"
  else
    if [ "$PY_HEADER" -eq 0 ]; then echo ""; echo "═══ Python tests ═══"; PY_HEADER=1; fi
    pyt="$name"
    output=$(cat "$RUN_TMP/$i.out" 2>/dev/null)
    # Same token rule as the JS runner: count result markers, not any line containing the word.
    p=$(echo "$output" | grep -cE "$PASS_RE" || true)
    f=$(echo "$output" | grep -cE "$PY_FAIL_RE" || true)
    TOTAL=$((TOTAL + p + f))
    if [ "$f" -eq 0 ] && [ "$p" -eq 0 ] && echo "$output" | grep -q "^SKIP:"; then
      # Same as the JS runner: a test that declines to run (no numpy, no seed) is a skip, not a fail.
      echo "  SKIP  ${pyt}.py ($(echo "$output" | grep -m1 "^SKIP:" | cut -c7-70))"
      SKIP=$((SKIP + 1))
    elif [ "$f" -eq 0 ] && [ "$p" -gt 0 ]; then
      echo "  ✓ OK  ${pyt}.py"
      PASS=$((PASS + 1))
    else
      echo "  ✗ FAIL ${pyt}.py"
      echo "$output" | grep -iE "FAIL" | head -3 | sed 's/^/         /'
      FAIL=$((FAIL + 1))
    fi
  fi
  i=$((i + 1))
done

# Summary
echo ""
echo "═══════════════════════════════════════════════════"
if [ "$FAIL" -eq 0 ]; then
  echo "  ✓ ALL PASSED: ${PASS} suites, ${TOTAL} assertions, ${SKIP} skipped"
else
  echo "  ✗ ${FAIL} FAILED, ${PASS} passed, ${TOTAL} assertions, ${SKIP} skipped"
fi
echo "═══════════════════════════════════════════════════"
echo "  (full output logged to $LOG)"

[ "$FAIL" -eq 0 ] && exit 0 || exit 1
