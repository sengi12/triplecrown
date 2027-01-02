# Changelog

Every change ships as one squash-merged pull request through the CI gate (`tools/gate.sh`), so
this file is the merge history, newest first, one line per PR. Add a line when a PR merges;
`git log --pretty='%ad %s' --date=short | grep '(#'` regenerates the same list.

Open work lives in [TODO.md](TODO.md).

## 2027-01-02

- fix(games): a play's names go to the right man — the Game Center looked a name like `T.Hunter` up on the offense's side of the box score first and took any man with that surname there, whatever his initial. In JAX @ HOU that made Danielle Hunter, a Texan, intercept his own quarterback (the pick was Travis Hunter's) and credited every tackle by either Hunter to the other; in other games a Quinnen Williams sack went to a Jaguar and Trevor Lawrence tackled his own running back. The first initial has to fit now, an interceptor and a tackler are looked for on the defense, a fumble goes to the club the text names, and between two namesakes whose initials both miss nobody is guessed. The live feed that scores plays for your leagues reads names by the same rules. A review of every other place the app joins on a name fixed the same class of error there: a rank or a contract written for a namesake at another position is no longer shown (the receiver Antonio Williams wore a free-agent running back's rank, the running back Michael Carter a cornerback's contract), rostering one namesake no longer marks the other as owned or takes him off the waiver board, a short name opens the card of the man whose initial fits rather than the one on the page's team, and the chat reads "cook" as a surname two players share instead of as Brady Cook alone. Three seed builders had it too, and the committed seeds are repaired along with them: defenders who share a name were one record (the Seattle tackle Byron Murphy II carried the Minnesota cornerback's 74 coverage targets; Byron Young, Jordan Phillips, Jaylon Jones, David Long and others, 2021 to 2026) and are now one record each, stamped with the player's id so a season only one of them played is not read as the other's; the playbook stored 43 players as "III" or "Jr." and then guessed who that was from slot order (Kenneth Walker III read as Zach Charbonnet), and now resolves every slot by its player id; and a lineman's namesake is a second record instead of a lost one. A bare name now means the player on a roster today rather than whoever has the larger id, "Jonah Williams, RT" no longer opens a defensive lineman, and "Mike Thomas" no longer borrows Michael Thomas's route tree.

## 2027-01-01

- feat(rankings): the board fits the screen, and taps paint sooner — the table's height was `100dvh - 320px`, a guess at the chrome around it: on a phone the page scrolled ~130px before the board did and then showed a dead strip above the tab bar, and on a desktop ~90px of nothing sat under the card. The height is measured now, so the page is exactly one screen and the board is the only thing that scrolls. The title, player count and Scoring Settings share one row (the panel takes space only while open) and the phone toolbar is one row instead of two, so the first player starts ~110px higher on a phone and ~90px higher on a desktop (14 to 18 rows visible on a Pixel, 18 to 22 on an iPad, 11 to 14 on a 1366px laptop). On tablets the team rail shrinks to logos and the Leaders rail steps aside on this page, so the table gets 700px instead of 330px; on a 1366px laptop slimmer gutters let all 19 columns show without a sideways scroll. FPTS is shown whenever the board is ordered by it (in season), so the sort is no longer invisible. On phones a sort, format or season change paints a screenful first (60 rows, then 80 a frame) and going back to ALL or clearing a search reveals rows the same way: on a 4x-throttled phone a sort reaches the screen in ~0.5s instead of ~1.0s and ALL in ~0.3s instead of ~0.7s. The phone scoring panel lays its fields out three to a row (385px tall instead of 960px).

- perf(projections): a league-rank chip no longer copies the league — every chip on the Passing, Receiving and Rushing tabs asked for the player list just to learn whether it had changed, and each ask copied all ~600 players; a Receiving page did that dozens of times (70% of its build), twice per swipe. The chips read the cached list uncopied now: Receiving builds in 2 ms where it took 70, and a swipe between tabs no longer freezes.

## 2026-12-31

- fix(leagues): a game in progress is not a game played — the matchup cards counted a starter as done the moment his game kicked off, so his whole projection fell out of his side's total and out of the win bar for the three hours the game was on (the bar read 47% while the chart under it read 69%). What is left is now each starter's projection times the share of his game still to play, off the scoreboard's quarter and clock; the card says who is playing, and a man on the field shows what he is on course for.
- fix(leagues): the season picker keeps the way forward — after a reload on an earlier season the re-sync rebuilt the list of seasons backward from that year and the later ones were gone. The list now outlives the re-sync and is saved with the session, and a picker that had already lost its later seasons finds them again through the account's own leagues.
- feat(leagues): a playoff matchup wears its round — a bronze banner for the early rounds, silver for the semi-finals, gold for the championship, with a trophy at each end (a cup, and for the title game a football on its stand). Sleeper's bracket decides which games are on the title path, so the 3rd-place game played the same week stays plain.

## 2026-12-27

- feat(leagues): the win-chance recap shows a stack — when a quarterback and the man who caught it start for the same side, the row names both, shows the side's combined points with each man's share, and wears a stack tag; a play that scored for both sides says what each got. The line itself always counted both.

## 2026-12-23

- feat(weeks): the week slider reaches the rest of the app — the Leagues O-Line lens (replacing its Last N chips), the Trends lenses (the window against the rest of the season), the Leaders panel's Season list, every Playbook tab but Tendencies (one card for the whole sheet, the Game dropdown and the card agree), and the player card (game-log totals and every chart over the window). The padlock pins all of them.
- feat(weeks): a padlock on the week slider — close it and the weeks on screen are the weeks on every week slider in the app, whatever the team or season, until it is opened again; the lock survives a reload.
- feat(advanced): a finished season shows what happened — the Playoffs tab draws the bracket as played (every score, the conference champions, the Super Bowl) and the Draft Order tab lists the real draft, all seven rounds, each pick a player card; draft picks ship as a new sidecar (`seeds/triplecrown_seed.drafts.json`, `tools/refresh_draft_picks.py`) served over MCP and Ask as `drafts/` (#206)

## 2026-11-02

- fix(refresh): the seed refresh finishes again — every run since 2026-10-29 was killed at the 90-minute timeout inside the OverTheCap contract-years crawl, because invalidating `contracts` also wiped the per-player page cache and sent ~800 pages to be fetched cold against a site that had slowed down; the cache now keeps the player pages (a deal that moved re-reads itself off its summary key), the crawl has a 15-minute budget and a breaker on refusals, a cache hit no longer waits out the politeness pause (five minutes of every run), and the scrape cache is saved even when a job is cancelled, so a run that hits the wall hands its pages to the next one instead of a cold start (#170)

## 2026-10-20

- fix(game-center): on the phone the pinned score strip no longer vanishes when a play is tapped for replay — the repaint rebuilds the pane with the pinned flag, and the scroll watcher always re-applies it (#204)
- feat(game-center): on the phone a horizontal swipe across the game's head (hero, field, chart, tabs, or the stuck scoreboard strip at any scroll depth) turns to the next or previous game of the week, the neighbouring panel riding in beside it like a tab page and the page keeping its depth; the games either side are fetched ahead; the week rail no longer yanks the page up on each repaint (#203)
- fix(game-center): on the phone the field pins itself with position:sticky — the hero scrolls away, the stick part (a slim score strip, the field, the chart, the tabs) never changes height, and the content column and body stop being scroll containers so sticky can work — in place of the hand pin that folded under the finger (#202)
- fix(game-center): a game, week or tab swapped to lands open at the top of its plays as a cut, never a fold; the short-pane auto-fold is gone — scrolling into the plays folds the block, scrolling back up opens it (#201)
- fix(game-center): a new game, week or tab starts the pinned block open and the balance check measures with the fold's transitions off, so the plays never come up stuck condensed; on the phone the team picker's live line and the Games pill open the Games tab, never the retired slide-up sheet (#200)
- feat(card): PRS% on the defensive weekly table — PFR's pressures per pass-rush snap, week by week and for the season, the denominator exact from the participation file after a season and estimated from snaps × the team's dropback share in season, coloured on the 2026 league (#199)
- fix(card): the defensive weekly table names its source — PFR's charting via nflverse — in one short line with an ⓘ that explains what a pressure is here and why PFF's and Next Gen's counts run two to three times higher (#198)
- feat(game-center): the hero wears the club logos as faded watermarks (a 192px logo tier keeps them crisp here and on the player and defense cards), the win-probability chart glows in the leader's colour with gridlines and each side's chance at the edge, possession is marked by a real football, and the pinned block's fold is a transition rather than a cut (#197)

## 2026-10-19

- feat(game-center): the pinned block over the plays condenses the moment the feed is scrolled — a slim score line, the field, the win-probability line and the tabs stay, the rest folds — on the desktop sidebar and pinned to the top of the phone's page alike, and a tapped play paints at once and always animates (#196)
- fix(team): with a week range or picked games on, the rank chips rank against the league over the same weeks — a window pool built from Sleeper's week stats for every skill player — instead of against season totals, which read a one-week total as last of all (#195)
- feat(game-center): a tap on the win probability line also jumps the field to that play — the drive up to it, the play drawn, the Replay tag — and closing the bubble hands the field back (#194)
- feat(game-center): tap or drag the win probability line and a bubble names the play behind that point — quarter and clock, the score as it stood, the play, the favoured side's chance and the move from the play before (#193)
- feat(team): one week filter for the whole team view — a picked game survives the walk from Passing to Receiving to Adv Metrics, the Adv Metrics card is the projections card (W/L rail, taps, chips, fold) on the same shared pick, the league-wide Advanced page picks by week number and the Power Score follows; one builder and one class draw every week slider (#192)

## 2026-10-16

- fix(analyzer): the Trending board says what it measures — one short bar with an ⓘ for the method and the held-out names — holds out injured, absent and returning players, anchors its windows to the sidecar's complete weeks with byes skipped, and pools target shares over the window (#191)
- fix(team): the week rail's W and L ride the logo's outer corner — top-right above the slider line, bottom-right below it — a size smaller and tucked onto the logo, so nothing sits on the line (#190)

## 2026-10-15

- fix(game-center): punts and kickoffs hang higher on the drive chart — the arc's peak clears the field's top edge and stays under the yard numbers; a throw is unchanged (#189)
- fix(team): the week rail's schedule is fetched fresh each load (force-cache had frozen a pre-score copy on desktop, hiding every W and L), the results are bare green W / red L letters instead of circle badges, and the phone's card folds to the slider until a tap opens the game chips (#188)
- fix(team): every played game on the week rail wears its W or L — green and red badges on the logos and the phone chips before anything is tapped; a pick still rings its game and dims the rest (#187)
- feat(card): tap the contract band on a player card and it opens the deal year by year — base, bonuses, cap hit with its share, dead cap, cut savings — with the season in progress lit, void years marked and a POTENTIAL OUT divider before the first year a cut saves cap; the builder follows OverTheCap's player links for the table, cached per deal (#185)
- fix(sidebar): the Leaders | Game Center toggle and the hide chevron sit in the top row of the Leaders pane too, so they stay put when switching panes; the week select shares that row when the panel is wide enough and otherwise drops to the scoring line (#186)
- fix(team): a picked game's result is a solid badge on the logo's corner — white W on green, L on red — instead of a small coloured letter beside it (#184)
- feat(team): tap a game on a team page's week rail to filter to it — the game wears its W or L from the schedule's scores, the rest dim, tap more to add them, click off the card to clear; phones get a row of chips under the slider at thumb size (#183)
- feat(sidebar): the right sidebar's controls say what they do — a Leaders | Game Center pair with the open panel lit and a chevron that hides the sidebar, the rail's chevron reopening whichever was up last — in place of the − and + that stepped through three states (#182)

## 2026-10-14

- feat(analyzer): the swing replay shows the highlights — a callout per swing with the player's headshot and the play in his club's colour, the clock holding on each — and the hero's scores, projections and win bar move with the sweep; the scrubber carries a dot per swing, a tap on a dot or a pinned mark opens its highlight (#181)
- fix(ol): one scorer for every offensive-line surface — the QB card's Offensive Line tab, the rushing fan's run-blocking banner and the team page's O-Line card all read the weekly recompute over the weeks a season has (the QB card showed the preseason projection all year, the fan the builder's season table; the Bengals read 63.9/#21, 55/#13 and 51.0 at once); the projection stays on the QB card as a labeled comparison, and the letters say whether they are pass- or run-block grades (#180)

## 2026-10-13

- feat(team): the Power Score badge on a team page carries "all teams ›" — one tap to the league's Power Score through the season with that team's line lit, instead of Team → Adv Metrics → League → SOS → Power Score (#179)
- fix(analyzer): Tuesday is recap day — the Matchup tab holds the week just played until Wednesday morning (the Game Center's tracker week), with the coming week in the picker as "next"; and a week's swing chart reads that week's own board, so week 6 no longer replays week 5's plays (#178)
- feat(analyzer): the swing chart replays the week — a Replay button sweeps the line from the first kickoff with the swings appearing as it passes them and a readout of the chance, points and projections, a scrubber steps to any play — and on a desktop the drawing is 960 wide with the recap beside it instead of a phone card stretched across the page; the block no longer waits on the 45-second poll to notice the week's board has landed (#177)

## 2026-10-12

- fix(game-center): kicks to the Rams land at the Rams' end — ESPN's play text calls them "LA" while its board says "LAR", so a kickoff to LA 4 read as the other club's 4 and drew at the wrong end of the field (#176)
- feat(game-center): a player's points in the fantasy pane are a tap — Sleeper's score-breakdown sheet, each stat the scoring pays for, what it pays, what it paid, priced the same way the card's number was — and every fumble counts: the model gains `fumbles` (Sleeper's fum, ESPN's 68) beside the lost one, and the Live feed reads a fumble play as the run or catch it was, then the fumble, then the loss (#175)
- fix(game-center): a punt's snap is where the play's words put it — ESPN stamps some punts' yardsToEndzone from the receiving side, which dragged the drive line across the field and arced the kick from the wrong end — and a punt or kickoff now hangs high, its arc rising with the distance (#174)
- perf(live): a game on the phone repaints what moved, not the page — the live views are patched in place (one text node for a score, one row for a play), the live loop ticks every 10 s and stops in the background, the season refresh skips rebuilds between plays, pulses animate opacity only and the tab bar drops its backdrop blur; measured 90 s live: style recalcs 5,773 → 134, layouts 413 → 39, busy time 11.8 s → 1.2 s (#173)
- feat(analyzer): the matchup card shows how the win chance moved, play by play — one line from the first kickoff to the final whistle, replayed from ESPN's play log under the league's own scoring, the biggest swings pinned by the player who made them, finals snapping to Sleeper's totals so the line ends on the scoreboard (#172)
- fix(scoring): two-point conversions count in fantasy points everywhere (one setting, a 2-PT CONV field, Sleeper's three keys and ESPN's ids map to it; the weekly sidecar gains pass/rush/rec 2-pt columns and stops counting a try as a target or carry) — and a completion lateralled on for the score is the lateral man's touchdown, not the targeted receiver's, in the route tab, the target map and the weekly lines (Evans → Samuel, 2026 wk 3) (#171)

## 2026-10-11

- fix(seed): a KeepTradeCut scrape that parses two players out of four hundred is a page that moved, not a fetch that worked — it used to print "ok (2 players)" and cache them; it now fails loudly, caches nothing, and names the field names the rows carry so the repair is a rename (#170)
- fix(game-center): the line to gain lands where the down actually ends — it was mirrored about the 50 on every home-club drive, because the one piece of the drawing that spans the field's height went round the field the wrong way (#170)
- feat(game-center): a throw reads as a throw next to the run after it — the air leg is a hook with a floor under its height, so three air yards is no longer a smudge against a fifteen-yard run, and the label splits the gain the way the drawing does: "T. Higgins 12 yds · 3 air + 9 YAC" (#170)
- feat(game-center): the line to gain is drawn on the field, the yellow one every broadcast has — only while that drive is the one in progress and that club has the ball, and never on goal-to-go, where the line to gain is the goal line (#169)
- fix(game-center): the last play's headline and the field read ONE feed — the scoreboard polls faster than the summary and kept its own copy, so a rush could read "-4 yds" over a ball that plainly moved forward (#169)
- fix(game-center): the hero answers its own width — a club nickname no longer sits on top of the score on a phone or in a narrowed sidebar, each score stays beside its own club, and the hero holds one height all game instead of hopping every time the down and distance come and go (#169)
- fix(cards): the player card's active tab keeps its icon — the navy theme made the active chip white while the icon was still pinned to white, so the NFL and College tabs (which are the wordmark alone) rendered as blank pills (#169)
- fix(game-center): a punt whose words carry no distance reads as what it is — a blocked kick said "A. Cole punts  yds", an empty number and a double space (#169)

## 2026-09-19

- fix(seed): the lazy sidecars are regressed against their previous copies like the main seed already was — a coaching season that loses its play-action, motion or no-huddle charting is rolled back to the copy that had it, and the bucket-to-per-play migration that got 44% smaller without losing anything still passes (#163)
- fix(playbook): a rebuilt season keeps its play-action, motion and no-huddle rates — the Scheme tab asked for a bucket key the per-play payload does not have, so every season the builder refreshed reported itself uncharted and showed '—' for all 32 teams (#162)
- fix(seed): the nine head coaches hired in 2026 have their former team and role, so the scheme carryover works for them — and Miami leaves the playcaller table, because its new head coach is a defensive coach who does not call the offense (#161)
- fix(seed): a download that dies half-way no longer poisons the nflverse cache for good — the daily refresh went red four runs running because a truncated FTN csv sat in the restored cache, every reader swallowed the parse error, and the 2025 coaching sidecar shipped shaped like a season that was never charted (#160)
- feat(analyzer): every trade the league has made, at the bottom of the Trade Center — Sleeper's per-week transaction log read into a ledger you can filter by player, position, draft pick, manager and season, with picks naming whose they originally are, FAAB shown as money, and earlier seasons behind a button because the renewal chain costs a full sweep per season (#159)
- fix(cards): an uncharted target is the mark alone, without the dotted stem it used to hang on — the receiving and passing maps drew a line from the line of scrimmage that no charting supports (#158)
- feat(analyzer): FAAB is a tradeable asset, priced by what this league's wire actually sells — the same chop market that prices the Lineup pane's bids, read as a price list, so a dollar is hard currency in a Chopped league and a sweetener in redraft without either being a special case; the evener answers in exact dollars and against the budget they come out of (#157)
- docs(todo): FAAB as a tradeable asset, because a dollar is worth what the wire sells (#156)

## 2026-09-18

- fix(playbook): the formation diagrams line up the way the formations they are named after do — Power I and Maryland I were each other's definitions, Flexbone and I-Bone both drew a wishbone, six “Full House” names sat in groupings with only two backs, the under-centre quarterback stood off the ball, a tight end who motioned into the backfield was drawn as the tailback, and attached, wing and flexed ends all landed on one spot (#155)
- fix(cards): a player's Routes, Passing and Rushing tabs find his nflverse data under the name nflverse uses — Joshua Palmer's route map was missing because the seed knows him as "josh palmer" (#149)
- fix(live): a game kicking off or going final redraws the Live view on its own — the week sliders, the "thru wk" chip and the games-played counts follow the games as they happen (#148)
- feat(playbook): the playsheet filters by game — pick a week and every formation card reads that game alone, combining with down, distance and play type; the coaching payload ships a row per play instead of a bucket per filter combination, ~40% smaller (#153)

- feat(cards): the run after a catch is drawn, not ruled — it leans and settles the way a runner does, and carries on to the sideline when the play ended out of bounds; the uncharted stem from the line of scrimmage bends too (#151)
- fix(mobile): tapping a text box no longer zooms the page and stays zoomed; the rankings position strip is reachable; a baked copy stops 404ing its own icons (#150)
- fix(live): a game kicking off or going final redraws the Live view on its own — the week sliders, the "thru wk" chip and the games-played counts follow the games as they happen (#148)

- fix(live): the week sliders show the whole season and follow the games a team has played — a Thursday-night team's week is in on Friday, not on Tuesday (#147)
- fix(tracker+cards): the drive line and uprights on the field's centre, the win probability filled for the winner with the clubs on the right, no sideline bar on out-of-bounds runs, and no two runs alike (#146)
- feat(cards): the maps are per-game views that open on the latest game (Season is the zone view / the fan); out-of-bounds runs angle out to the sideline they left by; playoff games join the game picker; the picker owns a row on phones and the season chip is the bare year; manager pills are a star or a dot in narrow rows (#143)
- feat(tracker): the game page, Sleeper's way — a hero that carries the situation, the last play as one line, the drive drawn on the field, win probability, a pill rail (#145)
- fix(pace): the 17-game pace popup says the week the stats run through, not the last week Sleeper closed (#144)
- feat(analyzer): the snap tracker — Trends · Snaps, snap share week over week from Sleeper's weekly rows, nflverse filling the blanks via the sidecar, last season as the week-1 baseline, role tiers (#142)

## 2026-09-17

- fix(tracker): a live read never repaints under your finger, an open picker or a focused field; the left sidebar repaints only on a state change; no position filter row in the Game Center (#141)
- feat(live-feed): the tab's badge counts the plays that matter since you last looked, not the games on (#140)
- fix(live-feed): timeouts, the two-minute warning and the end of a quarter are pauses, not plays — the live feed skips them like the game feed does (#139)
- feat(tracker): the scoreboard's last play leads the game feed while the summary is behind, and the ticking "Ns ago" is back on the refresh mark (#138)
- fix(tracker): halftime says Halftime, live reads skip the browser cache, and the refresh mark is the icon alone (#137)
- feat(tracker): a freshness stamp — when ESPN was last read, ticking, and a tap that reads again now (#136)
- feat(tracker): a 5-second live poll, the fantasy pane scored off the box score as the plays land, the live feed back to kickoff, and a league chip that means my matchup (#135)
- fix(tracker): a live game's plays came through twice and one play late — ESPN lists the drive in progress under both previous and current, and its summary lags the scoreboard (#134)
- fix(cards): the scoring throw is one arc again on the pass map and the target map — bowed perpendicular to the throw, landing on the catch dot (#133)
- feat(cards): the top bar fits a phone — wordmark + icon tabs, the vs-projection chips behind a tap on the PROJECTIONS row, a season menu, one shared edge for every band (#132)
- fix(cards): availability leaves the hero — a LEAGUES · Availability line under the contract band, Sleeper style; the contract line abbreviates to one line on phones (#131)
- fix(cards): the scoring throw lands on the catch dot; runs bend early and finish straight; the phone hero foot never overlaps (#130)
- feat(cards): the scoring throw is a real lob from where the passer stood (FTN formation + out of pocket); the tags off the top of a map never overlap (#129)
- feat(analyzer): the O-Line pane — every line's run blocking and pass protection over a recent stretch vs the season, surging and slipping, beside Defense in the Season tools (#128)
- feat(cards): the rushing fan's run-blocking banner follows the selected game; unpublished PFR weekly fields stay missing in the week-window recompute (#127)
- feat(cards): the carry map — every carry of every game drawn from the backfield through its gap, NGS-style, Map first on the rushing fan; scoring-throw arcs on the pass and target maps; the maps' field goes grey (#126)
- feat(cards): the pass map — every attempt of every game on the QB's field with the receiver on the mark, Map first on the passing chart; the offseason bakes the season just played (#125)
- fix(cards): the Map / Zones / Tree toggle keeps its place — the view row is its own row, the metric buttons take the row beneath (#124)
- feat(league): My Team overview cards and a height-packed layout — this week, upgrade path, trade fit, heat map, bye exposure, age timeline, roster construction (#123)
- feat(cards): the target map — every target of every game on the field, the charted route to each catch once a season's charting lands, Map first on the Routes tab; baked copies adopt the in-season sidecar offline (#122)
- fix(analyzer): the value lens pin is per league, the trade page says what its numbers are, and one week is noise in rest-of-season worth (#115)
- feat(cards): the news is its own tab — the card still opens on the stats (#114)
- feat(cards+tracker): a player's latest news on the card; the game tracker lists only leagues I have a roster in (#113)
- feat(live-feed): league chips are the league's icon — nine leagues fit one row instead of spilling names (#112)
- feat(personnel): the live prior is keyed on what FTN measures — Advanced tab groupings and Playbook sets both read the H-back right (#111)
- feat(adv-metrics): the season in progress tracks PFR's weekly charting and infers personnel; rollover guards (#110)
- feat(keys+playbook): shortcuts for the Game Center, Rankings and Leagues you can rebind; every Tendencies number taggable (#109)
- fix(cards): the open-alongside search reaches every player — a linebacker's card finds his teammate at the position (#108)
- fix(game-center): my players ARE blue — the blue rule lost the cascade to the names' own colour (#107)
- feat(cards): a D/ST row in the Game Center opens the team defense's card; the compare reaches every player in the app (#106)
- fix(game-center): blue and red throughout — for the league in view and the WEEK in view (#105)
- fix(game-center): a LIST of linemen reporting eligible is stripped too (the Ezeudu touchdown); names resolve by role, tolerate a nickname initial, and colour the headline (#104)

## 2026-09-16

- fix(game-center): the week picker reads in order, swipes follow the week on screen, plays name the right man, your team is blue and your opponent red (#103)
- feat(game-center): a live feed of every game at once, filtered to the leagues you play in (#102)
- feat(game-center): the feed paints the moment ESPN posts a play; the playoff rounds are weeks 19-22 everywhere (#101)
- fix(game-center): every synced league in the switcher (loaded on first paint), the whole season in the week picker, a 15-second live poll (#100)
- feat(game-center): a play feed, the quarter line, box scores, and a fantasy pane that scores any synced league — from ESPN's game summary (#99)
- feat(ai+mcp): the chat browses every nflverse season (tendencies, team tables, coaching payloads); the MCP table of contents names tendencies and charted sets (#98)
- ux(tendencies): the predictability stamp is a rank, not a grade — neutral yellow, and the info button says why (and what pp is) (#97)
- fix(playbook): the sheet's player labels take lanes so they never overlap; Tendencies says predictable, and its rank reads from the nearer end (#96)
- ux(playbook): the explanations go behind info buttons — the Tendencies method, the charted-sets note, the sheet's footnote (#95)
- feat(playbook): charted sets carry the team's own personnel codes and estimated routes for the season in progress (#94)
- feat(playbook+advanced): the season in progress gets a Playbook on charted sets; team rush and pass success rate with league rank; the Playbook's tab row holds one line on a phone (#93)
- fix(playbook+mobile): Tendencies in the Playbook's tab row, the call sheet back to one page (its grid had gone empty), 2026 tendencies from the sidecar; the phone sign-in hops by an Android intent link (#92)
- feat(playbook+mobile): Tendencies as the call sheet's own page, on a phone too; the phone sign-in returns through an https page; the build shows in the sign-in modal (#91)
- feat(playbook): Tendencies — when a team calls what, and how guessable it is (The Side Quest's methods); the sign-in's cold-relaunch return (#90)
- fix(mobile): drive the Browser and App plugins through the injected bridge (#89)
- fix(mobile): reach the Browser and App plugins from the live-site page (#88)
- feat(mobile+tracker): the sheet's swipes slide the next game in under the finger; Google sign-in inside the app; the Leaders open on the season until kickoff (#87)
- feat(mobile): the launcher icon and splash, generated from the app's icon (#86)
- feat(mobile): the app as a native shell for Android and iOS (Capacitor), and the in-season blend ramps with games played (#85)
- feat(game-center): a game still ahead shows each side's projected lines; the picker looks three weeks ahead (#84)
- feat(in-season): Sleeper's weekly line informs every projection, defenses and kickers get one, redraft values are rest-of-season worth (#83)

## 2026-09-15

- fix(ol): the pre-snap rows reach the seed — and Rush 1D Rate has its column (#82)
- feat(ol): a rookie lineman's grade reads draft capital + college line + level — and says so with an asterisk (#81)
- feat: phone leaders columns, every pane swipes, the Waivers tab priced, sorts that hold their place, O-line tables that fill from the play-by-play (#80)
- feat(ai): Ask TripleCrown sees every league and the season in progress (#79)
- feat(analyzer): every FAAB league prices its whole wire — the board and the Trends tags (#78)
- feat(analyzer): the chop market on the Lineup pane's wire — every free agent priced (#77)
- feat(hub): the chop market reads every Eliminator season — the hand-chopped years too (#76)
- fix(hub): the chop-market bid no longer rides one outlier — interpolated percentiles, shrinkage toward the study, the 60th percentile, a cap over the market (#75)
- feat(hub): Chopped leagues price a released player on the chop market — caliber × teams alive, from the league's own history (#74)
- fix(leaders): a real drag handle on the sidebar's edge — wider, half outside, with a visible pill (#73)
- feat(in-season): the tracker holds the finished week until Wednesday morning; the phone's Games sheet gets the Leaders; Standings & the playoff picture in the League Analyzer (#72)
- feat(game-center): the Games sheet — the Game Center on a phone, in the draft follow's corner (#72)

## 2026-09-14

- feat(ol): rookie linemen graded on draft capital — the first-season composite their slot has earned, on the same scale as the NFL grades (#71)
- feat(rookies): college line context for rookie offensive linemen — the unit's line by season, as division percentiles (#70)
- feat(game-center): the game banner wears both clubs' colours, meeting in the middle (#69)
- feat(leaders): the list grows with the sidebar — full names, then the position's stat columns, sortable by header (#68)
- feat(app): Game Center by kickoff order with filters, a drag-to-resize sidebar, every defender's week, one QB box line everywhere (#67)
- fix(refresh): a trimmed-but-complete FantasyPros list no longer rejects the whole seed (#66)
- feat(standings): the sidebar's divisions follow the NFL's own tiebreakers (#65)
- feat(in-season): defenders keep updating — the live sidecar carries def_weekly, the card loads every season, the live Roster tab leads with the depth chart (#64)
- feat(app): the right sidebar — Leaders and a Game Center with scores and stat lines (#63)
- feat(league): the Trends pane fills from week 1 — breakouts against the projection, Sleeper's 24h adds/drops, thin-marked pace and usage, season-so-far team boards (#62)
- feat(league): Chopped leagues in season — the Chopping Block: safe %, league-wide rank, chop/danger/safe bands (#61)
- fix(ci): a queued refresh decides on the latest main and keeps its own seed on a push race (#60)
- fix(advanced): the Power Score chart's phone frame scrolls sideways only (#59)
- fix(pcard): the row is "Under pressure"; PFR's line is "PFR pressures" (#58)
- fix(pcard): Under Duress says "FTN charting not posted yet" instead of a zero-blitz line (#57)
- feat(pcard): Under Duress on the passing chart — a game's dropbacks by what the defense did; refresh looks every 30 min on game days (#56)

## 2026-09-13

- fix(season): the Live view is the sum of the weeks — Sleeper's season aggregate lags the games (#55)
- feat(season): live stats during games — the Live view refreshes every minute while a game is on (#54)

## 2026-09-12

- feat(sidebar): in season, each division lists as the standings — the leader first (#53)
- fix(advanced): the Power Score chart draws at its natural size on a desktop (#52)
- fix(playbook): the in-season Red Zone / Regression freeze — a repaint loop, plus the frozen seasons' weekly blocks never loading in season (#51)
- feat(advanced): Power Score chart — logos end the lines, ordinal pills at every week, the week range names its window (#50)
- feat(season): the Power Score tracked through the season (line graph + SOS column, real points); Live view game dots and the big record (#49)

## 2026-09-11

- fix(league): the matchup hero fits a phone — stacked score, no vs column, tight bar; win % in green and red (#48)
- feat(league): one matchup hero for every format — the BAFL win bar across both sides; BAFL carries its category score and rows inside it (#47)
- fix(league): BAFL stat lines fit a phone — under the name in matchup rows, wrapping in lineup rows (#46)
- feat(league): BAFL Mode prints what each player is projected FOR — stat lines in the category currency, not a points number (#45)
- feat(league): BAFL matchups render as the BAFL app's own card — categories, ticks, projected finishes, the win-probability bar (#44)
- feat(season): the live tabs say which games they hold — "thru Thu 9/10 · LAR@SF" in the Lineup pane, the full story on hover (#43)
- feat(seed): the nflverse pulse — the live sidecar says which games it holds, the refresher rebuilds when nflverse moves, the workflow looks every two hours in season (#42)
- feat(league): waiver engine weighs sticky vs fleeting; dynasty leagues price the wire on chart value; Chopped is redraft; SR on the rushing fan (#41)
- feat(league): BAFL Mode in the League Analyzer — the category lens on sync, and a best-3-of-5 matchup card (#40)
- fix(league): projections stay projections on the Live tab; in-season only leagues in play (#39)
- feat(league+pcard): waiver wire in the Lineup pane's own rows; Leagues pill on the card; mobile hero + team-header fixes (#38)
- feat(season): in-season the Projections view opens on Live once a game has been played (#37)
- fix(rbfan): the lane label is a bare percentage; the subtitle names it (rush success rate) (#36)
- fix(ai): tool calls written as text run like real ones, the last request always answers, no call ever reaches the bubble; the Shortcuts menu icon (#35)
- feat(league): the Team tab carries This Week for the league on screen; the hub tab reads "Multi-League"; in-season refresh every scheduled run (#34)

## 2026-09-10

- feat(keys): keyboard shortcuts, one table for the handler and the sheet; the tab strip scrolls sideways (#33)
- feat(pcard+ai): open another player alongside (same chart, season, game); Compare knows what week it is (#32)
- feat(week): waiver suggestions on VOR with a protected roster; rushing-fan fantasy metrics per game (#31)
- feat(league): This Week — every league, one action list (lineup callouts, waiver reasons, FAAB pacing) (#30)
- feat(advanced): league-wide view gets its own season pills and season-over-season sparklines (#29)
- fix(charts): receiving ranks are per position (#28)
- feat(charts): league ranks on every live chart total, target chart v3, game picker, scramble rate; fix lanes/grades/OL columns in-season (#27)
- feat(inseason): Next Gen Stats per game under every chart; FTN/pbp stand-ins for the participation splits; routes-run estimate (#26)
- feat(pcard): player tabs across the card (Sleeper-style); live charts keep every player who touched the ball (#25)
- fix(inseason+pcard): live Advanced tab and season charts after one game; the back button was under ⚖ (#24)
- fix(playbook+inseason): the live-season Playbook hang, and the weekly blocks that never built (#23)
- fix(ai): the chat guard knows players by initials, and knows what "stats" means (#22)
- feat(inseason): live Playbook cards + the target chart - the free in-season route view (#21)
- feat(charts): per-game route trees, rush fans and passing charts for the season in progress (#20)
- feat(pcard)+fix(live): season tabs (BAFL design), college honesty, week-1 receiving, rookie NFL default (#19)
- fix(live): opening night showed a blank Live tab - entry raced the refresher, and the week latch froze mid-week (#18)

## 2026-09-09

- fix(advisory): BAFL derivative weighting compared partial draft sums - and had no cap (#17)

## 2026-09-08

- feat(cheat-sheet): the QB shelf at every one of your picks (#16)
- feat(advisory+ai): tier-break urgency, BAFL derivative weighting, local app-data tools (#15)
- feat(advisory): TD-scaled QB-receiver stacking in both decision cores (#14)
- feat(scoring): BAFL Mode - a category-league lens for the whole advisory (#13)
- feat(playbook): QB-first openings join the forced-pattern grid (#12)
- fix(sim): room culture applies to every chair when seats are unassigned (#11)
- feat(sim): room priors - a league's own history outweighs the market (#10)

## 2026-09-07

- feat(sim): opponents wear their validated draft personalities (#9)
- feat(manager-profile): v2/v3 study - draft tendencies are stable personal traits (#8)
- fix(ol): run half of Overall Score was a constant 50; Success Rate is RB-only and joins the grade (#7)
- feat(advanced): sparklines track league rank with a viewed-season dot; OL run card gains rush Success Rate (#6)

## 2026-09-05

- fix(mobile): seed retries behind the live board; tray only offers live columns; ADP joins the default-hidden set (#5)
- perf(link)+fix(layout): faster Sleeper league linking; window-bottom-aware shell (#4)
- fix(mobile): reveal-tray chips survive their own taps (#3)
- perf(mobile): team logos baked in — 32 data URIs, zero fetches, instant dropdown (#2)
- feat(rankings): the house columns wear the crown — TC and TC★ headers become the app logo (#1)

## Before the gate (2026-07 → 2026-09-05)

- v1.7 (2026-09-05): TC model takes opponent strength / SOS as a projection input (QB only; RB/WR null, TE rejected in the era-split test).
- Coaching / coordinator-change signal for the TC model investigated and rejected (2026-09-05): playcaller track records add nothing over the environment terms; the table stays as display data.
- Bring-your-own-model compare (⚖ on every card): browser built-in AI, a local WebLLM model, your own key against any OpenAI-compatible endpoint, or copy the grounding packet for any assistant; free-first, keys opt-in.
- MCP server (`tools/tc_mcp.py`) and the remote Cloudflare worker (`tools/mcp_worker/`): the whole seed as tools for Claude Desktop / Claude Code / the phone app; in-app Research loop bounded at three lookups.
