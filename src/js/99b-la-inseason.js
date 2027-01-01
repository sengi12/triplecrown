// ═════════════════════════════════════════════════════════════════════════════
// League Analyzer — in-season tools (Matchup · Lineup · DvP · Trends)
//
// Four tabs that exist only once the season starts (hasSeasonStarted()). All
// state that must survive a re-render lives on laState (99-league-analyzer.js);
// everything transient (matchup cache, poll timer, sidecar status) is module-
// level here and never persisted. Data comes from three places, all shared with
// the rest of the app: live Sleeper (matchups per week), the pace machinery
// (58-pace.js / 17-pace-baseline.js), and the in-season nflverse sidecar
// (TC_INSEASON via ensureInseasonSidecar()).
// ═════════════════════════════════════════════════════════════════════════════

const LA_MATCHUPS_URL = (lid, wk)=>`https://api.sleeper.app/v1/league/${lid}/matchups/${wk}`;

// Transient matchup state: per-week rows cache + poll bookkeeping.
var _laMu = { byWeek:{}, fetching:{}, pollTimer:null, lastSig:'' };
var _laInsRerenderQueued = false;

// The week the matchup opens on: the tracker's week, which holds the week just played through
// Tuesday and until Wednesday morning (tcTrackerWeek) — Tuesday is recap day, the matchup is
// still the one that just finished. The Game Center keeps the same week, so the two agree.
function laCurrentWeek(){
  const w = (typeof tcTrackerWeek==='function') ? Number(tcTrackerWeek()||0)
          : ((typeof TC_SEASON!=='undefined') ? Number(TC_SEASON.week||0) : 0);
  return Math.min(18, Math.max(1, w||1));
}
// The week after the recap's, while the recap holds: the coming week's matchup is there to look
// at (projections, who plays whom) without pretending it is the current one.
function laNextWeek(){
  const w = (typeof TC_SEASON!=='undefined') ? Math.min(18, Number(TC_SEASON.week||0)) : 0;
  return w>laCurrentWeek() ? w : null;
}
// The LEAGUE's week. laCurrentWeek is this NFL season's; an earlier season of the league (the
// season picker) is over — every week of it is played, none is "current" or live — so it reads
// as past the last week. Matchups, the bracket and the chop board ask this one.
function laLeagueWeek(){
  return (typeof laHistoricalSeason==='function' && laHistoricalSeason()) ? 19 : laCurrentWeek();
}
// The last week an earlier season has to show: its championship week (17 unless the league's
// playoff settings say otherwise).
function laPastLastWeek(){
  const s=leagueSnapshot;
  try{ if(s && typeof laBracketFormat==='function'){ const r=laBracketFormat(s).rounds; const w=r.length ? Math.max(...r[r.length-1].weeks) : 0; if(w>=14 && w<=18) return w; } }catch(e){}
  return 17;
}
// The week the matchup pane opens on: this week, or an earlier season's title week.
function laMuDefaultWeek(){ return laLeagueWeek()>18 ? laPastLastWeek() : laCurrentWeek(); }
// The week to PLAN for — set a lineup, work the wire, read the matchups ahead. While the
// tracker holds the week just played (Monday night to Wednesday morning, recap time), that
// week has no decisions left in it: the plan is next week's.
function laPlanWeek(){ return laNextWeek() || laCurrentWeek(); }
function laMuWeek(){ return laState.muWeek!=null ? laState.muWeek : laMuDefaultWeek(); }
function laSetMuWeek(w){ laState.muWeek = (Number(w)===laMuDefaultWeek()) ? null : Number(w); laState.muFocus=null; laRerenderKeepScroll(); }
// From the bracket: open that game in the matchup pane (its week, that pairing in front).
function laBracketGo(week, rosterId){
  laState.muWeek = (Number(week)===laMuDefaultWeek()) ? null : Number(week);
  laState.muFocus=null; laState.muFocusRoster=Number(rosterId);
  laState.tabChosen=true; laState.laTab='season'; laState.seasonPane='matchup';
  if(typeof renderLeagueAnalyzer==='function') renderLeagueAnalyzer();
  try{ const el=document.querySelector('.la-mu-hero'); if(el && el.scrollIntoView) el.scrollIntoView({block:'start', behavior:'smooth'}); else if(typeof window!=='undefined' && window.scrollTo) window.scrollTo(0,0); }catch(e){}
}

// ── The Season tab: four panes behind one tab ────────────────────────────────
// The in-season tools are PANES inside a single "Season" tab (icon chips), not four more
// top-level tabs — one tap deep, and the analyzer bar stays six tabs wide.
function laActivePane(){
  const t=laState.laTab;
  if(t==='season') return laState.seasonPane||'matchup';
  return (t==='matchup'||t==='lineup'||t==='dvp'||t==='oline'||t==='trends'||t==='chop'||t==='standings') ? t : null;
}
function laSetPane(k){
  laState.tabChosen=true;
  laState.laTab='season'; laState.seasonPane=k;
  laRerenderKeepScroll();
}
function laSeasonView(s, paneOverride){
  // A Chopped league has no matchups — the week's lowest total is out — so its first pane
  // is the Chopping Block (99e-la-chop.js) in place of Matchup.
  const chopped=(typeof laIsChopped==='function')&&laIsChopped(s);
  const pastSeason=!!(typeof laHistoricalSeason==='function' && laHistoricalSeason());
  let pane=paneOverride||laActivePane()||(chopped?'chop':'matchup');
  if(chopped && pane==='matchup') pane='chop'; else if(!chopped && pane==='chop') pane='matchup';
  // Standings & the playoff picture (99f-la-standings.js): a head-to-head league's second
  // pane; a Chopped league has no standings to speak of (it has a Chopping Block).
  const panes=[chopped?['chop','Chop','axe']:['matchup','Matchup','versus']]
    .concat(chopped?[]:[['standings','Standings','trophy']])
    // Lineup, Defense, O-Line and Trends are this week's tools, built on this season's data:
    // an earlier season of the league keeps what happened — its matchups and its standings.
    .concat(pastSeason?[]:[['lineup','Lineup','clipboard'],['dvp','Defense','shield'],['oline','O-Line','wall'],['trends','Trends','chart']]);
  if(chopped && pane==='standings') pane='chop';
  if(pastSeason && !panes.some(x=>x[0]===pane)) pane=panes[0][0];
  // phase-tabs + data-swipe-primary: within the Season tab, left/right swipes slide between
  // these PANES (the outer icon bar stays tappable); swiping on past the last pane continues
  // to the Team tab (data-swipe-next) — Season is the first tab, so nothing lies before it. Touches inside the matchup hero are claimed by the
  // hero's own matchup pager first.
  const bar=`<div class="phase-tabs la-pane-tabs" data-swipe-primary data-swipe-next="myteam">${panes.map(([k,l,ic])=>
    `<button class="phase-tab pane-tab ${pane===k?'active':''}" onclick="laSetPane('${k}')" title="${l}">${TC_ICON(ic)}<span class="tab-lbl">${l}</span></button>`).join('')}</div>`;
  const body = pane==='lineup'?laLineupView(s) : pane==='dvp'?laDvpView(s)
             : pane==='oline'?laOlineView(s)
             : pane==='trends'?laTrendsView(s) : pane==='chop'?laChopView(s)
             : pane==='standings'&&typeof laStandingsView==='function'?laStandingsView(s) : laMatchupView(s);
  return bar+body;
}

// ── Dispatch (99's render calls this; also the swipe-preview entry point) ────
function laTabViewHTML(key, s){
  laLivePollSync();
  // Off-season (or a stale restored session): the in-season tab doesn't exist — fall back.
  if(typeof hasSeasonStarted!=='function' || !hasSeasonStarted()) return null;
  switch(key){
    case 'season': return laSeasonView(s);
    case 'matchup':               // legacy keys render their pane, chrome included —
    case 'lineup':                // no state mutation here (previews call this too)
    case 'dvp':
    case 'oline':
    case 'chop':
    case 'standings':
    case 'trends': return laSeasonView(s, key);
    case 'hub': return (typeof hubViewHTML==='function') ? hubViewHTML(s) : null;   // This Week: every league
    default: return null;
  }
}

// Re-render the analyzer once, next tick — used by async data arrivals so three parallel
// loads don't paint three times.
// A background repaint (a summary landing, the score poll) must not swap the card out from
// under a finger: while a matchup swipe is in flight it is held and run when the swipe ends.
var _laMuSwiping=false, _laInsRerenderHeld=false;
function _laMuSwipeEnd(){
  _laMuSwiping=false;
  if(_laInsRerenderHeld){ _laInsRerenderHeld=false; _laInsRerender(); }
}
function _laInsRerender(){
  if(_laMuSwiping){ _laInsRerenderHeld=true; return; }
  if(_laInsRerenderQueued) return;
  _laInsRerenderQueued = true;
  setTimeout(()=>{ _laInsRerenderQueued=false;
    if(currentPhase==='League') renderLeagueAnalyzer(); }, 0);
}

// Player meta from the snapshot (pid → {name,pos,team}); K/DEF starters fall back to the
// Sleeper player DB when it's loaded.
function _laRosterMeta(s){
  const m={};
  (s.teamList||[]).forEach(t=>(t.players||[]).forEach(p=>{ m[p.id]=p; }));
  return m;
}
function _laPidMeta(metaMap, pid){
  if(metaMap[pid]) return metaMap[pid];
  const sp = (typeof sleeperPlayers!=='undefined' && sleeperPlayers) ? sleeperPlayers[pid] : null;
  if(sp) return {id:pid, name:sp.name||`${sp.first_name||''} ${sp.last_name||''}`.trim(), pos:sp.pos||sp.position, team:sp.team};
  return {id:pid, name:String(pid), pos:'', team:''};
}
function _laMyTeamRow(s){
  return (s.myUserId && (s.teamList||[]).find(t=>t.ownerId===s.myUserId)) || (s.teamList||[])[0] || null;
}

// ── Matchups: fetch + poll ───────────────────────────────────────────────────
async function laFetchMatchups(week, silent){
  const s=leagueSnapshot;
  if(!s || _laMu.fetching[week]) return;
  if(s.provider==='espn' && typeof espnFetchMatchupRows!=='function') return;
  _laMu.fetching[week]=true;
  // Snapshot identity guard: if the user switches leagues while this request is in flight,
  // league A's late rows must not repopulate the cache under league B.
  const ref=(typeof laSnapshotRef==='function')?laSnapshotRef(s):null;
  try{
    // Provider-specific fetch, identical row shape from here down.
    const rows = s.provider==='espn'
      ? await espnFetchMatchupRows(s.leagueId, s.season, week)
      : await sleeperFetch(LA_MATCHUPS_URL(s.leagueId, week));
    if(ref && typeof laSnapshotRef==='function' && laSnapshotRef()!==ref) return;
    if(Array.isArray(rows) && rows.length){
      // BAFL: the category lines come from the week's stats, re-read on the same cadence.
      if(typeof laBaflActive==='function' && laBaflActive() && typeof laBaflWeekData==='function') laBaflWeekData(week);
      const sig = rows.map(r=>`${r.roster_id}:${r.points}`).sort().join('|') + '#' + laLiveClockSig(week);
      const prev = _laMu.byWeek[week];
      _laMu.byWeek[week] = { rows, fetchedAt: Date.now(), sig };
      // Re-render only when something actually moved (poll ticks would otherwise reset scroll).
      if(!silent || !prev || prev.sig!==sig) _laInsRerender();
    } else if(!silent){
      _laMu.byWeek[week] = { rows:[], fetchedAt: Date.now(), sig:'' };
      _laInsRerender();
    }
  }catch(e){ /* offline — the view keeps its loading/empty state */ }
  finally{ _laMu.fetching[week]=false; }
}

// Start/stop the 45s score poll. Runs ONLY while: on the Matchup tab of the League view,
// viewing the current week, season running, tab visible, Sleeper league. Anything else
// clears the timer; a stray tick self-heals by calling this first.
function laLivePollSync(){
  const want = typeof currentPhase!=='undefined' && currentPhase==='League'
    && leagueSnapshot
    && (laActivePane()==='matchup'||laActivePane()==='chop') && laMuWeek()===laLeagueWeek()
    && (typeof TC_SEASON!=='undefined' && (TC_SEASON.phase==='regular'||TC_SEASON.phase==='post'))
    && (typeof document==='undefined' || document.visibilityState==='visible');
  if(want && !_laMu.pollTimer){
    _laMu.pollTimer = setInterval(()=>{ laLivePollSync(); if(_laMu.pollTimer) laFetchMatchups(laCurrentWeek(), true); }, 45000);
  } else if(!want && _laMu.pollTimer){
    clearInterval(_laMu.pollTimer); _laMu.pollTimer=null;
  }
}
if(typeof document!=='undefined' && document.addEventListener)
  document.addEventListener('visibilitychange', ()=>{ try{ laLivePollSync(); }catch(e){} });

// ── Matchup / Scoreboard view ────────────────────────────────────────────────

// ── An earlier season's week, as it was ───────────────────────────────────────
// Looking back at a past season (the season picker), a player's club, opponent and projection
// must be THAT week's — not this season's roster, schedule or model. Sleeper keeps both feeds
// for every past week: the stat lines say which club he actually played for (the projection
// feed's club can lag a trade), the projections say what he was expected to score. The game
// itself — home or away, and how it ended — is the season's schedule (ensureWeeklyOppSchedule).
const LA_PAST_STATS_URL = (season, wk)=>`https://api.sleeper.com/stats/nfl/${season}/${wk}?season_type=regular`+LA_WEEK_PROJ_POS.map(p=>`&position[]=${p}`).join('');
var _laPast = { byKey:{} };
function laPastWeekRows(season, wk){
  if(!season || !wk) return null;
  const key=`${season}|${wk}`;
  const d=_laPast.byKey[key] = _laPast.byKey[key] || { rows:null, busy:false, fails:0 };
  if(typeof ensureWeeklyOppSchedule==='function' && !(typeof _weeklyOppBySeason!=='undefined' && _weeklyOppBySeason[String(season)])){
    try{ const pr=ensureWeeklyOppSchedule(season); if(pr && pr.then) pr.then(ok=>{ if(ok) _laInsRerender(); }, ()=>{}); }catch(e){}
  }
  if(!d.rows && !d.busy && d.fails<3 && typeof sleeperFetch==='function'){
    d.busy=true;
    const safe=(u)=>sleeperFetch(u).then(x=>Array.isArray(x)?x:[], ()=>null);
    Promise.all([safe(LA_WEEK_PROJ_URL(season, wk)), safe(LA_PAST_STATS_URL(season, wk))]).then(([proj, stats])=>{
      if(proj===null && stats===null){ d.fails++; return; }
      const rows={};
      (proj||[]).forEach(r=>{ const pid=r.player_id; if(pid==null) return;
        rows[String(pid)]={ team:r.team||null, opp:r.opponent||null, proj:r.stats||null, played:false }; });
      (stats||[]).forEach(r=>{ const pid=r.player_id; if(pid==null) return;
        const x=rows[String(pid)] = rows[String(pid)] || { team:null, opp:null, proj:null };
        if(r.team){ x.team=r.team; x.opp=r.opponent||x.opp; }      // where he actually played
        x.played=true; });
      if(!Object.keys(rows).length){ d.fails++; return; }
      d.rows=rows; _laInsRerender();
    }).finally(()=>{ d.busy=false; });
  }
  return d.rows;
}
// One player's past week: {team, opp, proj, played}, or null (not loaded, or he was nowhere).
function laPastWeekRow(season, wk, p){
  const rows=laPastWeekRows(season, wk);
  if(!rows || !p) return null;
  const id = p.id!=null ? String(p.id) : '';
  return (id && rows[id]) || (p.pos==='DEF' ? rows[String(p.team||'').toUpperCase()] : null) || null;
}
// That week's game for a club, from the season's schedule: {opp, home, pf, pa, res} | {bye} | null.
function laPastGame(season, team, wk){
  const tm=String(team||'').toUpperCase(); if(!tm) return null;
  const by=(typeof weekOpponentMap==='function') ? weekOpponentMap(tm, season) : null;
  if(!by) return null;
  return by[wk] || by[String(wk)] || {bye:true};
}
function laPastGameLineHTML(season, row, wk){
  if(!row || !row.team) return '';
  const g=laPastGame(season, row.team, wk);
  if(g && g.bye) return `<span class="la-gm la-gm-bye">BYE</span>`;
  const opp=(g && g.opp) || row.opp; if(!opp) return '';
  const at=(g && g.home===false) ? '@' : 'vs';
  // opponent first: on a narrow card the line is cut from the right, and "vs GB" must survive
  const res=(g && g.res) ? ` <span class="la-gm-res la-gm-res-${g.res}">${g.res} ${g.pf}–${g.pa}</span>` : '';
  return `<span class="la-gm"><span class="la-gm-opp">${at} ${escHtml(opp)}</span>${res}</span>`;
}

// ── Shared in-season helpers ─────────────────────────────────────────────────
// Schedule line for a team-week: "Sun 1:00 PM vs TB" / "@ HOU" / "BYE". schedule_meta rides
// in the sidecar ([opp, home, weekday, kickoff ET, date]); the plain schedule is the fallback.
function laGameInfo(team, wk){
  const ins=(typeof TC_INSEASON!=='undefined'&&TC_INSEASON)||null;
  const tm=String(team||'').toUpperCase();
  if(!ins || !tm) return null;
  const m=ins.schedule_meta && ins.schedule_meta[tm];
  if(m){
    const row=m[String(wk)];
    if(!row) return (ins.schedule&&ins.schedule[tm]) ? {bye:true} : null;
    return {opp:row[0], home:!!row[1], day:row[2]||'', time:row[3]||'', date:row[4]||'', bye:false};
  }
  const sch=ins.schedule && ins.schedule[tm];
  if(!sch) return null;
  const opp=sch[String(wk)];
  return opp ? {opp, home:null, day:'', time:'', date:'', bye:false} : {bye:true};
}
// Has this team's game for the week kicked off (ET kickoff vs now)? null = unknown.
function laGameStarted(team, wk){
  const t=laKickoffAt(team, wk);
  return t==null ? null : Date.now()>=t;
}
// The instant a team's game kicks off, or null when the schedule does not say.
function laKickoffAt(team, wk){
  const g=laGameInfo(team, wk);
  if(!g || g.bye || !g.date) return null;
  try{
    // date is YYYY-MM-DD, time "1:00 PM" in ET; build the instant (ET ≈ UTC-4/-5 by month).
    const m=/^(\d+):(\d+)\s*(AM|PM)$/i.exec(g.time||'');
    let h=m?Number(m[1])%12+(m[3].toUpperCase()==='PM'?12:0):13, mi=m?Number(m[2]):0;
    const [y,mo,d]=g.date.split('-').map(Number);
    const off=(mo>=11||mo<=3)?5:4;   // EST Nov–Mar, EDT otherwise (close enough for "has it started")
    const t=Date.UTC(y,mo-1,d,h+off,mi,0);
    return Number.isFinite(t) ? t : null;
  }catch(e){ return null; }
}
// How much of a team's game is still to be played: {left, live}, left running from 1 (not
// kicked off) to 0 (over). A projection is for the whole game, so a man two minutes into the
// first quarter has nearly all of his still ahead of him. Counting him as played from the
// kickoff dropped his whole projection out of his side's total, and out of the win bar, for
// the three hours his game was on. The scoreboard's quarter and clock say where the game is
// (overtime counts as played out: the projection has nothing to say about it); until the
// scoreboard is in, the time since kickoff over a game's usual length stands in for it.
const LA_GAME_MS = 3.2*60*60*1000;
function laGameLeft(team, wk){
  const code=String(team||'').toUpperCase();
  let g=null;
  try{
    if(code && typeof tcBoardWeek==='function' && typeof tcWeekBoard==='function' && Number(wk)===tcBoardWeek()){ const b=tcWeekBoard(); g=(b&&b[code])||null; }
  }catch(e){}
  if(g){
    if(g.state==='post') return {left:0, live:false};
    if(g.state==='pre') return {left:1, live:false};
    if(g.state==='in' && g.period && typeof laSwingGameFrac==='function') return {left:1-laSwingGameFrac(g.period, g.clock), live:true};
  }
  const at=laKickoffAt(team, wk);
  if(at==null) return null;
  const el=Date.now()-at;
  if(el<0) return {left:1, live:false};
  if(el>=LA_GAME_MS) return {left:0, live:false};
  return {left:1-el/LA_GAME_MS, live:true};
}
// One starter's share of his projection still to come. `cur` is the league's current week (an
// earlier week is over); with no schedule to go by, points on the board mean he has played.
function laStarterLeft(team, wk, cur, pts){
  if(wk<cur) return {left:0, live:false};
  return laGameLeft(team, wk) || ((pts||0)>0 ? {left:0, live:false} : {left:1, live:false});
}
// What is left for a side, in words: "3 playing · 6 to play · 151.2 left".
function laLeftText(S, doneText){
  if(!S.ytp) return doneText;
  const wait=S.ytp-(S.live||0);
  return [S.live?`${S.live} playing`:'', wait?`${wait} to play`:'', `${S.rem.toFixed(1)} left`].filter(Boolean).join(' · ');
}
// The games in progress, by how far along each is (a twentieth of a game at a time): the score
// poll redraws the card when this moves, so a projection drains with the clock between scores.
function laLiveClockSig(wk){
  try{
    if(typeof tcBoardWeek!=='function' || typeof tcWeekBoard!=='function' || Number(wk)!==tcBoardWeek()) return '';
    const b=tcWeekBoard()||{};
    return Object.keys(b).filter(c=>b[c].state==='in').sort().map(c=>`${c}${Math.round(20*laGameLeft(c, wk).left)}`).join('');
  }catch(e){ return ''; }
}
function laGameLineHTML(p, wk, dvp){
  const g=laGameInfo(p.team, wk);
  if(!g) return '';
  if(g.bye) return `<span class="la-gm la-gm-bye">BYE</span>`;
  const rk=(dvp&&dvp.ranks[g.opp]&&dvp.ranks[g.opp][p.pos])||null;
  const n=(dvp&&dvp.codes.length)||32;
  const rkCls=rk?(rk<=Math.ceil(n/4)?'la-gm-soft':rk>Math.ceil(3*n/4)?'la-gm-hard':''):'';
  const when=[g.day,g.time].filter(Boolean).join(' ');
  return `<span class="la-gm">${when?`<span class="la-gm-when">${escHtml(when)}</span> `:''}<span class="la-gm-opp ${rkCls}">${g.home===false?'@':'vs'} ${escHtml(g.opp)}${rk?` <span class="la-gm-rk" title="${escAttr(g.opp)} allows the #${rk} most fantasy points to ${p.pos}s (of ${n}) — ${rk<=Math.ceil(n/4)?'a matchup to attack':rk>Math.ceil(3*n/4)?'a tough draw':'middle of the pack'}">(${ordinal(rk)})</span>`:''}</span></span>`;
}
// Normal CDF (Abramowitz–Stegun) for win probability.
function _laNormCdf(z){ const t=1/(1+0.2316419*Math.abs(z)); const d=0.3989423*Math.exp(-z*z/2);
  let p=d*t*(0.3193815+t*(-0.3565638+t*(1.781478+t*(-1.821256+t*1.330274)))); return z>0?1-p:p; }
// Live win probability for side A: margin now + remaining projections, spread by what's left.
function laWinProb(aPts,aRem,bPts,bRem){
  const margin=(aPts+aRem)-(bPts+bRem);
  const sd=Math.sqrt(aRem*aRem+bRem*bRem)*0.45+1.5;
  return _laNormCdf(margin/sd);
}
function laOwnerHandle(t){ return t&&t.owner?`@${escHtml(t.owner)}`:''; }
function laTeamAvatar(t,cls){ return laTeamIcon(t, cls||'la-mu-av'); }
function _laPosOf(p){ return String(p.pos||'').toUpperCase(); }
// Display name: "J. Burrow" on phones, full on desktop — the CSS hides one of the two.
function laNameHTML(p, cls){
  const full=escHtml(p.name||'');
  const short=escHtml(typeof abbrevName==='function'?abbrevName(p.name||''):p.name||'');
  return `<span class="la-nm ${cls||''} clickable-player" onclick="${pcardOnclick(p.id||p.name,p.pos,p.team||'')}" title="${escAttr(p.name||'')}"><span class="la-nm-full">${full}</span><span class="la-nm-short">${short}</span></span>`;
}
// gsis → Sleeper id (for sidecar-keyed rows), built once per player DB.
var _laGsisMap=null, _laGsisSrc=null;
function laPidFromGsis(g){
  if(typeof sleeperPlayers==='undefined' || !sleeperPlayers) return null;
  if(_laGsisSrc!==sleeperPlayers){ _laGsisMap={}; for(const pid in sleeperPlayers){ const x=sleeperPlayers[pid]; if(x&&x.gsis_id) _laGsisMap[String(x.gsis_id).trim()]=pid; } _laGsisSrc=sleeperPlayers; }
  return _laGsisMap[String(g||'').trim()]||null;
}
function laPidFromName(name,pos){
  if(typeof resolvePlayerId==='function'){ try{ return resolvePlayerId(name,pos)||null; }catch(e){} }
  return null;
}

// ── Matchup / Scoreboard view ────────────────────────────────────────────────
function _laEspnInseasonNote(){
  return `<div class="card la-ins-empty">
    <div class="empty-title">Live scoring for ESPN leagues is coming</div>
    <div class="empty-body">Sleeper leagues get the live scoreboard today; the Lineup, DvP and Trends tabs work for every league.</div></div>`;
}
function laToggleMuBench(){ laState.muBench=!laState.muBench; laRerenderKeepScroll(); }
// Swipe left/right on the hero card to walk the league's other matchups; swipes anywhere
// else keep changing tabs like the rest of the app. Tapping a scoreboard card jumps to it.
function laMuFocus(i){ laState.muFocus=i; laRerenderKeepScroll(); }
function laMuFocusStep(d, total){
  const cur=laState.muFocus!=null?laState.muFocus:0;
  laMuFocus(((cur+d)%total+total)%total);
}
// The neighbouring matchup's hero card as a detached element, for the swipe to pull in beside
// the one on screen. Rendered through the view itself (focus moved, then put back) so it is
// exactly the card the swipe lands on; the swing chart's "current chart" handles are restored.
function _laMuNeighbourHero(d, total){
  const s=(typeof leagueSnapshot!=='undefined') ? leagueSnapshot : null;
  if(!s || typeof document==='undefined' || !document.createElement) return null;
  const keep=laState.muFocus, cur=keep!=null?keep:0;
  const sw=(typeof _laSwing!=='undefined' && _laSwing) ? {last:_laSwing.last, names:_laSwing.names, meta:_laSwing.meta} : null;
  let html='';
  try{ laState.muFocus=((cur+d)%total+total)%total; html=laMatchupView(s); }catch(e){ html=''; }
  laState.muFocus=keep;
  if(sw){ _laSwing.last=sw.last; _laSwing.names=sw.names; _laSwing.meta=sw.meta; }
  if(!html) return null;
  const box=document.createElement('div'); box.innerHTML=html;
  const el=box.querySelector ? box.querySelector('.la-mu-hero') : null;
  if(el && el.parentNode) el.parentNode.removeChild(el);
  return el;
}
const LA_MU_SWIPE_GAP=12;
function _laBindMuHeroSwipe(host){
  const hero=host && host.querySelector ? host.querySelector('.la-mu-hero') : null;
  if(!hero || hero._muSwipeBound) return;
  hero._muSwipeBound=true;
  // Landing after a hero swipe that had no neighbour to pull in (the fallback): the fresh
  // hero slides in from the side it was pulled toward.
  if(laState._muSlideIn){
    const dir=laState._muSlideIn; laState._muSlideIn=null;
    const w=hero.offsetWidth||320;
    hero.style.transition='none'; hero.style.transform=`translateX(${dir>0?w:-w}px)`;
    requestAnimationFrame(()=>{ hero.style.transition='transform .18s ease-out'; hero.style.transform='translateX(0px)'; });
  }
  const total=Number(hero.dataset.muTotal||0); if(total<2) return;
  let x0=null,y0=null,t0=0,claimed=false,lost=false,W=0,raf=0,pend=0,watch=0;
  // The two neighbours ride along beside the card: next on the right, previous on the left.
  // They are BUILT ahead of the finger, in an idle moment after the card paints: rendering a
  // whole matchup inside the first touchmove was the hitch at the start of every swipe.
  const built={}, ghosts={};
  const build=(d)=>{ if(!(d in built)) built[d]=_laMuNeighbourHero(d, total)||null; return built[d]; };
  if(typeof window!=='undefined' && ('ontouchstart' in window || (typeof navigator!=='undefined' && navigator.maxTouchPoints>0))){
    const idle=window.requestIdleCallback ? (f)=>window.requestIdleCallback(f,{timeout:600}) : (f)=>setTimeout(f,120);
    idle(()=>{ if(hero.isConnected!==false && !_laMuSwiping){ build(1); if(total>2) idle(()=>{ if(hero.isConnected!==false && !_laMuSwiping) build(-1); }); } });
  }
  const ghostFor=(d)=>{
    if(d in ghosts) return ghosts[d];
    const g=(total===2 && built[-d] && !ghosts[-d]) ? built[-d] : build(d);   // two matchups: one neighbour, either way
    ghosts[d]=g||null;
    const par=hero.parentNode;
    if(g && par){
      par.classList.add('la-mu-swiping');
      g.classList.add('la-mu-ghost');
      g.style.top=hero.offsetTop+'px'; g.style.left=hero.offsetLeft+'px'; g.style.width=W+'px';
      g.style.transition='none'; g.style.transform=`translate3d(${d*(W+LA_MU_SWIPE_GAP)}px,0,0)`;
      par.appendChild(g);
    }
    return ghosts[d];
  };
  const place=(dx, anim)=>{
    const tr=anim?'transform .2s cubic-bezier(.2,.8,.2,1)':'none';
    hero.style.transition=tr; hero.style.transform=dx||anim?`translate3d(${dx}px,0,0)`:'';
    [1,-1].forEach(d=>{ const g=ghosts[d]; if(g){ g.style.transition=tr; g.style.transform=`translate3d(${dx+d*(W+LA_MU_SWIPE_GAP)}px,0,0)`; } });
  };
  const clear=()=>{
    [1,-1].forEach(d=>{ const g=ghosts[d]; if(g && g.parentNode) g.parentNode.removeChild(g); delete ghosts[d]; });
    if(hero.parentNode) hero.parentNode.classList.remove('la-mu-swiping');
    hero.style.transition=''; hero.style.transform='';
  };
  const giveUp=()=>{ clearTimeout(watch); if(raf){ cancelAnimationFrame(raf); raf=0; } x0=null; claimed=false; place(0,true); setTimeout(()=>{ clear(); _laMuSwipeEnd(); }, 210); };
  hero.addEventListener('touchstart',e=>{
    if(e.touches.length!==1){ x0=null; return; }
    const t=e.touches[0];
    if(_laMuSwiping) _laMuSwipeEnd();   // a swipe that never reported its end must not hold repaints
    // The WHOLE card pages between matchups — score, win chance, rosters. It used to be the
    // score header alone, with the rest of the card changing tabs instead, so a swipe across
    // most of the card never moved it. The tab bar above is the way between views.
    x0=t.clientX; y0=t.clientY; t0=Date.now(); claimed=false; lost=false; W=hero.offsetWidth||320;
  },{passive:true});
  hero.addEventListener('touchmove',e=>{
    if(x0==null || lost) return; const t=e.touches[0];
    const dx=t.clientX-x0, dy=t.clientY-y0;
    if(!claimed){
      if(Math.abs(dy)>10 && Math.abs(dy)>Math.abs(dx)){ lost=true; return; }          // a scroll, not a swipe
      if(Math.abs(dx)<8 || Math.abs(dx)<Math.abs(dy)*1.2) return;
      // a table that scrolls sideways under the finger keeps its own gesture
      if(typeof tsScrollerClaims==='function' && e.target && e.target!==hero){ let n=e.target, own=false;
        while(n && n!==hero){ if(n.scrollWidth>n.clientWidth+2 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)){ own=true; break; } n=n.parentNode; }
        if(own){ lost=true; return; } }
      claimed=true; _laMuSwiping=true;
    }
    e.stopPropagation();
    // The card follows the finger and the matchup it is heading for comes in beside it;
    // one paint per frame however many touch events arrive.
    pend=dx;
    if(!raf) raf=requestAnimationFrame(()=>{ raf=0; if(x0==null) return; if(pend) ghostFor(pend<0?1:-1); place(pend, false); });
    clearTimeout(watch); watch=setTimeout(()=>{ if(claimed && x0!=null) giveUp(); }, 4000);   // a touch that never ends
  },{passive:true});
  const settle=(e)=>{
    if(x0==null) return; const t=e.changedTouches[0];
    const dx=t.clientX-x0, dy=t.clientY-y0, dt=Date.now()-t0; x0=null; clearTimeout(watch);
    if(raf){ cancelAnimationFrame(raf); raf=0; }
    // Past a fifth of the card, or a quick flick: land on the neighbour. Otherwise back.
    const far=Math.abs(dx)>Math.max(55, W*0.2), flick=Math.abs(dx)>28 && dt<260;
    if(claimed && e.type!=='touchcancel' && (far||flick) && Math.abs(dx)>Math.abs(dy)){
      e.stopPropagation();
      const d=dx<0?1:-1, g=ghostFor(d);
      place(-d*(W+LA_MU_SWIPE_GAP), true);
      // with the neighbour already in place the landing needs no second slide
      laState._muSlideIn = g ? null : d;
      setTimeout(()=>{ clear(); _laMuSwiping=false; _laInsRerenderHeld=false; laMuFocusStep(d, total); }, 210);
    } else if(claimed){
      place(0, true);
      setTimeout(()=>{ clear(); _laMuSwipeEnd(); }, 210);
    }
    claimed=false;
  };
  hero.addEventListener('touchend',settle,{passive:true});
  hero.addEventListener('touchcancel',settle,{passive:true});
}
// BAFL leagues: the matchup is best-3-of-5 categories and renders as the BAFL app's own
// card — see 99d-la-bafl-matchup.js. laMatchupView swaps its score block and scoreboard for
// those cards when BAFL Mode is on.
function laMatchupView(s){
  if(s.provider==='espn') return _laEspnInseasonNote();
  const wk=laMuWeek(), cur=laLeagueWeek();
  const past=(cur>18 && typeof laHistoricalSeason==='function') ? laHistoricalSeason() : null;   // the earlier season's year, or null
  const nxt=past ? null : laNextWeek();
  // an earlier season of the league (the season picker) has every week to look back on
  const top=past ? Math.max(17, laPastLastWeek()) : (nxt||cur);
  const weekSel = `<select class="la-tc-sel la-wk-sel" onchange="laSetMuWeek(this.value)">
    ${Array.from({length:top},(_,i)=>top-i).map(w=>`<option value="${w}" ${w===wk?'selected':''}>Week ${w}${w===cur?' · current':(w===nxt?' · next':'')}</option>`).join('')}
  </select>`;
  const head = `<div class="la-ins-bar"><span class="la-ins-lbl">MATCHUPS</span>${weekSel}</div>`;
  const data=_laMu.byWeek[wk];
  if(!data){
    laFetchMatchups(wk);
    return `${head}<div class="card la-ins-empty"><div class="empty-body">Loading week ${wk} matchups…</div></div>`;
  }
  if(!data.rows.length)
    return `${head}<div class="card la-ins-empty"><div class="empty-body">No matchups for week ${wk} — Sleeper hasn't published this week yet.</div></div>`;
  const meta=_laRosterMeta(s);
  const teamBy={}; (s.teamList||[]).forEach(t=>{ teamBy[t.rosterId]=t; });
  const pm=laProjMap();
  const dvp=laDvpTable();
  if(!dvp) _laSidecarKick();
  // BAFL: category scoring from the week's Sleeper stat lines, projections blended in for the
  // current week — the BAFL app's card, fed by the BAFL app's feeds.
  const bafl=(typeof laBaflActive==='function')&&laBaflActive();
  const baflWd=bafl?laBaflWeekData(wk):null;
  const projOf=(pid)=>{ const p=_laPidMeta(meta,pid); const a=laAdjWeekProj(p,wk,pm,dvp); return a.adj; };
  const pairs={};
  data.rows.forEach(r=>{ (pairs[r.matchup_id||('solo'+r.roster_id)]=pairs[r.matchup_id||('solo'+r.roster_id)]||[]).push(r); });
  const my=_laMyTeamRow(s);
  const myRow = my && data.rows.find(r=>r.roster_id===my.rosterId);
  const myPair = myRow && pairs[myRow.matchup_id];

  // Per-team summary for a matchup row: points, projected, remaining, yet-to-play.
  const summarize=(row)=>{
    const t=teamBy[row.roster_id]||{};
    const starters=row.starters||[], pts=row.starters_points||[];
    // ytp: starters not finished; live: those of them whose game is on now
    let proj=0, rem=0, ytp=0, live=0;
    starters.forEach((pid,i)=>{
      if(!pid||pid==='0') return;
      const p=_laPidMeta(meta,pid); const pr=projOf(pid); proj+=pr;
      const g=laStarterLeft(p.team, wk, cur, pts[i]);
      rem+=pr*g.left;
      if(g.live) live++;
      if(g.live || g.left>0) ytp++;
    });
    return {t, row, name:t.teamName||`Roster ${row.roster_id}`, rec:`${t.wins!=null?t.wins:'–'}-${t.losses!=null?t.losses:'–'}`,
      pts:Number(row.points||0), proj, rem, ytp, live, n:starters.filter(x=>x&&x!=='0').length};
  };
  // One hero for every league format: avatars, names, records, the big number with its
  // projection under it, then ONE win-probability track across both sides (the BAFL app's
  // bar — team A's share from the left, the rest is team B's, a decided matchup is one colour
  // end to end). A points league's big number is points; BAFL's is the category score, and
  // the category rows follow the bar. `S.big/S.sub/S.cls` carry the format's numbers.
  const sideHTML=(S, side)=>{
    return `<div class="la-mu-side la-mu-${side}">
      <div class="la-mu-idrow">${laTeamAvatar(S.t,'la-mu-av')}<div class="la-mu-id"><b class="la-mu-tname" title="${escAttr(S.name)}">${escHtml(S.name)}</b><span class="la-mu-sub">${laOwnerHandle(S.t)} · ${S.rec}</span></div></div>
      <div class="la-mu-score"><span class="la-mu-pts ${S.cls||''}"${S.tip?` title="${escAttr(S.tip)}"`:''}>${S.big}</span>${S.sub?`<span class="la-mu-projsm">${S.sub}</span>`:''}</div>
      <div class="la-mu-ytp">${S.ytpText}</div>
    </div>`;
  };
  const heroHTML=(A, B, p1, decided, below)=>`<div class="la-mu-fscore">${sideHTML(A,'home')}<div class="la-mu-vs">vs</div>${sideHTML(B,'away')}</div>
      ${laBaflWinBarHTML({p1, p2:1-p1}, decided)}${below||''}`;
  const playerCell=(pid, pts, side)=>{
    if(!pid||pid==='0') return `<div class="la-mu-p la-mu-p-${side} la-mu-p-empty">— empty —</div>`;
    const p=_laPidMeta(meta,pid);
    const a=laAdjWeekProj(p,wk,pm,dvp);
    // an earlier season: the club he was on that week (blank until the week's feed is in)
    const tmTxt = a.past ? (a.team || (a.loaded ? (p.pos==='DEF' ? (p.team||'') : '—') : '…')) : (p.team||'FA');
    // his game: not kicked off (a dash and his projection), on now (his points, and what he
    // is on course for: those points plus the unplayed share of his projection), or over
    const g=laStarterLeft(p.team, wk, cur, pts);
    const played = g.live || g.left<=0;
    const projTxt = a.bye ? 'BYE' : (a.past && a.slp==null) ? '–' : (g.live ? (Number(pts||0)+a.adj*g.left).toFixed(2) : a.adj.toFixed(2));
    return `<div class="la-mu-p la-mu-p-${side}">
      <span class="clickable-player la-mu-hs" onclick="${pcardOnclick(p.id||p.name,p.pos,p.team||'')}">${laPlayerImg(p,'la-mu-hsimg')}</span>
      <div class="la-mu-pinfo">${laNameHTML(p)}
        <div class="la-mu-pmeta"><span class="la-pos-${_laPosOf(p)}">${_laPosOf(p)}</span> · ${escHtml(tmTxt)}${a.out?` <span class="la-lh-flag la-lh-sit">${escHtml(String(a.status).toUpperCase())}</span>`:''}</div>
        <div class="la-mu-pgame${a.past?' la-mu-pgame-past':''}">${a.past ? laPastGameLineHTML(past, laPastWeekRow(past, wk, p), wk) : laGameLineHTML(p, wk, dvp)}</div></div>
      ${bafl
        ? `<div class="la-mu-ppts la-bafl-ppts">${laBaflLinesHTML(p, wk, a)}</div>`
        : `<div class="la-mu-ppts ${played?'':'la-mu-ppts-pre'}"><b>${played?(pts!=null?pts:0).toFixed(2):'–'}</b><span class="la-mu-pproj${g.live?' la-mu-pproj-live':''}"${g.live?` title="On course for ${projTxt}: his points so far plus the unplayed share of his ${a.adj.toFixed(2)} projection"`:''}>${projTxt}</span></div>`}
    </div>`;
  };
  const slotLabels=laSlotLabels(s.rosterPositions);
  const benchRows=(row)=>{
    const starters=new Set((row.starters||[]));
    return (row.players||[]).filter(pid=>!starters.has(pid)).map(pid=>{ const p=_laPidMeta(meta,pid); const pts=(row.players_points||{})[pid]; return {pid,p,pts:pts!=null?Number(pts):0}; })
      .sort((a,b)=>b.pts-a.pts);
  };
  // Every pairing, ordered with mine first — the hero card walks this list by swipe.
  const pairList=Object.keys(pairs).map(k=>pairs[k]).filter(pr=>pr.length===2);
  const myIdx=my ? pairList.findIndex(pr=>pr.some(r=>r.roster_id===my.rosterId)) : -1;
  if(myIdx>0){ const [mp]=pairList.splice(myIdx,1); pairList.unshift(mp); }
  if(laState.muFocusRoster!=null){                             // sent here from the bracket: that game in front
    const at=pairList.findIndex(pr=>pr.some(r=>Number(r.roster_id)===Number(laState.muFocusRoster)));
    if(at>=0) laState.muFocus=at;
    laState.muFocusRoster=null;
  }
  let focus=Math.min(Math.max(0, laState.muFocus!=null?laState.muFocus:0), Math.max(0,pairList.length-1));
  const baflCs=(bafl&&baflWd&&baflWd.stats)?laBaflCatStats(data.rows, baflWd.stats):null;
  const baflPcs=(bafl&&baflCs)?laBaflProjFor(data.rows, baflWd):null;
  const baflName=(rid)=>(teamBy[rid]||{}).teamName||`Roster ${rid}`;
  let featured='', heroDecided=false;
  if(pairList.length){
    const pr=pairList[focus];
    const isMine = !!(s.myUserId && my && my.ownerId===s.myUserId) && pr.some(r=>r.roster_id===my.rosterId);   // "my" only when the league knows who is looking
    const [a,b] = (isMine && pr[1].roster_id===my.rosterId) ? [pr[1],pr[0]] : [pr[0],pr[1]];
    const A=summarize(a), B=summarize(b);
    // A playoff game wears its round: bronze, silver, gold (99g). The bracket is asked for
    // here too, so the banner does not wait for a visit to the Standings pane.
    if(typeof laBracketEnsure==='function') laBracketEnsure(s);
    const po=(typeof laPlayoffRoundOf==='function') ? laPlayoffRoundOf(s, wk, a.roster_id, b.roster_id) : null;
    let fscore;
    if(bafl){
      // Category score, projected category score, the bar from the five-draw model, then the
      // category rows — the BAFL app's card body inside the shared hero.
      const r1=a.roster_id, r2=b.roster_id;
      if(!baflCs){
        A.big='–'; B.big='–'; A.cls='tie'; B.cls='tie'; A.ytpText=B.ytpText='';
        fscore=heroHTML(A, B, .5, false, `<div class="la-mc-loading">loading the week's stat lines…</div>`);
      } else {
        const r=laBaflResult(baflCs, r1, r2);
        let pcs=baflPcs;
        const live=!!(pcs && ((pcs.rem[r1]||0)>0 || (pcs.rem[r2]||0)>0));
        if(!live) pcs=null;
        const wp=live ? laBaflWinProb(pcs, r1, r2) : laBaflDecidedWP(r);
        const pr=pcs ? laBaflResult(pcs, r1, r2) : null;
        const tbTip='Category tie broken on total yards';
        Object.assign(A, {big:r.tb1?`${r.s1}*`:String(r.s1), cls:r.s1dec>r.s2dec?'win':r.s1dec<r.s2dec?'loss':'tie', tip:r.tb1?tbTip:'', sub:pr?`proj ${pr.s1}`:'', ytpText:A.ytp?`${A.ytp} to play`:'all players done'});
        Object.assign(B, {big:r.tb2?`${r.s2}*`:String(r.s2), cls:r.s2dec>r.s1dec?'win':r.s2dec<r.s1dec?'loss':'tie', tip:r.tb2?tbTip:'', sub:pr?`proj ${pr.s2}`:'', ytpText:B.ytp?`${B.ytp} to play`:'all players done'});
        // The category rows, straight from the card (header and bar stripped — the hero has its own).
        const card=laBaflMatchupCard(r1, r2, baflCs, pcs, baflName, {});
        const body=card.slice(card.indexOf('<div class="la-proj-bar')>0?card.indexOf('<div class="la-proj-bar'):card.indexOf('<div class="la-mc-table-scroll'));
        fscore=heroHTML(A, B, wp.p1, !live, body.replace(/<\/div>\s*$/,''));
      }
    } else {
      const wpA=laWinProb(A.pts,A.rem,B.pts,B.rem);
      const decided = A.ytp===0 && B.ytp===0;
      const p1 = decided ? (A.pts>B.pts?1:A.pts<B.pts?0:.5) : wpA;
      Object.assign(A, {big:A.pts.toFixed(2), sub:past ? (A.proj>0?`was proj ${A.proj.toFixed(1)}`:'') : `proj ${(A.pts+A.rem).toFixed(1)}`, ytpText:laLeftText(A, past?'final':'all players done')});
      Object.assign(B, {big:B.pts.toFixed(2), sub:past ? (B.proj>0?`was proj ${B.proj.toFixed(1)}`:'') : `proj ${(B.pts+B.rem).toFixed(1)}`, ytpText:laLeftText(B, past?'final':'all players done')});
      heroDecided=decided;
      fscore=heroHTML(A, B, p1, decided);
    }
    // How the chance moved across the week, from the left side's chair (mine, when it is my matchup).
    const swing = (!bafl && typeof laSwingSectionHTML==='function') ? laSwingSectionHTML(wk, a, b, {meta, pm, dvp, names:{mine:A.name}}) : '';
    const rows=slotLabels.map((lbl,i)=>`<div class="la-mu-row">
        ${playerCell((a.starters||[])[i], (a.starters_points||[])[i], 'home')}
        <div class="la-mu-slot"><span class="la-slot la-slot-${lbl.replace(/[^A-Z]/g,'')||'X'}">${escHtml(lbl)}</span></div>
        ${playerCell((b.starters||[])[i], (b.starters_points||[])[i], 'away')}
      </div>`).join('');
    // Bench rows carry the full player cell — headshot, game line, points and projection —
    // exactly like the starters, so scrolling down never drops into a different design.
    const bench = laState.muBench ? (()=>{
      const ba=benchRows(a), bb=benchRows(b); const n=Math.max(ba.length,bb.length);
      const cell=(x,side)=> x ? playerCell(x.pid, x.pts, side) : `<div class="la-mu-p la-mu-p-${side} la-mu-p-empty"></div>`;
      return Array.from({length:n},(_,i)=>`<div class="la-mu-row la-mu-row-bn">${cell(ba[i],'home')}<div class="la-mu-slot"><span class="la-slot la-slot-BN">BN</span></div>${cell(bb[i],'away')}</div>`).join('');
    })() : '';
    const pager = pairList.length>1
      ? `<span class="la-mu-pager">${pairList.map((_,i)=>`<span class="la-mu-dot ${i===focus?'on':''}" onclick="laMuFocus(${i})"></span>`).join('')}</span>`
      : '';
    featured = `<div class="card la-mu-hero${po?` la-po la-po-${po.tier}`:''}" data-mu-total="${pairList.length}">
      ${po?laPoBannerHTML(po):''}<div class="la-mu-fhead"><span class="la-ins-lbl">${isMine?'MY MATCHUP':'MATCHUP'} · WEEK ${wk}</span>${wk===cur?(heroDecided?`<span class="la-mu-final">FINAL</span>`:`<span class="draft-live">LIVE</span>`):''}${pager}</div>
      ${fscore}${swing}
      <div class="la-mu-starters">
        <div class="la-mu-rowhead"><span>Starters</span><span class="la-ins-sub">${bafl?'stat line · → projected':'points · projected'}</span></div>
        ${rows}
        ${bench}
        <button class="btn btn-ghost btn-sm la-mu-bnbtn" onclick="laToggleMuBench()">${laState.muBench?'Hide bench':'Show bench'}</button>
      </div>
      ${pairList.length>1?`<div class="la-mu-swipehint">swipe this card for the league's other matchups</div>`:''}
    </div>`;
  }
  const board = pairList.map((pr,k)=>{
    const [a,b]=pr;
    if(bafl) return laBaflMatchupCard(a.roster_id, b.roster_id, baflCs, baflPcs, baflName,
      {mine: !!(my && (a.roster_id===my.rosterId||b.roster_id===my.rosterId)), focus:k===focus, onclick:`laMuFocus(${k})`});
    const A=summarize(a), B=summarize(b);
    // Nobody left to play: it is decided — a one-point final is 100–0, not a coin flip's 26–74.
    const wp=(A.ytp===0 && B.ytp===0) ? (A.pts>B.pts?1:A.pts<B.pts?0:.5) : laWinProb(A.pts,A.rem,B.pts,B.rem);
    const mine = my && (a.roster_id===my.rosterId||b.roster_id===my.rosterId);
    const lead = A.pts===B.pts ? 0 : (A.pts>B.pts?1:-1);
    const line=(S,ld,w)=>`<div class="la-mu-grow ${ld?'la-mu-lead':''}">${laTeamAvatar(S.t,'la-mu-av-sm')}<span class="la-mu-gname"><span>${escHtml(S.name)}</span><span class="la-mu-gsub">${laOwnerHandle(S.t)} · ${S.rec}${S.ytp?` · ${S.ytp} to play`:''}</span></span><span class="la-mu-gwp">${Math.round(w*100)}%</span><b class="la-mu-gpts">${S.pts.toFixed(2)}</b></div>`;
    return `<div class="la-mu-game ${mine?'la-mu-mine':''} ${k===focus?'la-mu-focus':''}" onclick="laMuFocus(${k})" title="Show this matchup up top">${line(A,lead>0,wp)}${line(B,lead<0,1-wp)}</div>`;
  }).join('');
  const asof = data.fetchedAt ? new Date(data.fetchedAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}) : '';
  return `${head}${featured}
    <div class="la-ins-bar"><span class="la-ins-lbl">${bafl?'ALL MATCHUPS':'SCOREBOARD'}</span>${past?`<span class="la-ins-sub">${escHtml(past)} · week ${wk} · final</span>`:asof?`<span class="la-ins-sub">updated ${asof}${wk===cur?' · refreshes every 45s while you watch':''}</span>`:''}</div>
    <div class="${bafl?'la-mc-grid':'la-mu-board'}">${board}</div>
    <div class="la-note la-note-min">${(typeof tcInfoBtn==='function')?tcInfoBtn(bafl?'labaflwp':'lawinpct','How win % works'):''}</div>`;
}

// ── DvP: fantasy points allowed per game, by position ────────────────────────
// Built from the sidecar's raw allowed-production components and scored under the LEAGUE's
// own scoring, so a 6-pt-passing-TD league ranks defenses differently than a 4-pt one.
// `only` (an array of weeks) narrows it to those games — the Defenses lens's week filter. Every
// other caller (the lineup adjustment, the game lines, the Players lens) asks for the season.
// `adj` turns on the opponent adjustment: every game is judged against what THAT offense
// normally scores at the position in its other games, so 28 points to a quarterback who averages
// 26 is an ordinary day, and 18 to one who averages 11 is a bad one. See _laDvpAdjusted.
var _laDvpMemo=null, _laDvpSig='', _laDvpWinMemo=null, _laDvpWinSig='', _laDvpAdjMemo={};
function laDvpAdjOn(){ return !!laState.dvpAdj; }
function laToggleDvpAdj(){ laState.dvpAdj=!laState.dvpAdj; laRerenderKeepScroll(); }
function laDvpAdjToggleHTML(){
  return `<label class="la-dvp-adj" title="Judge each game against what that offense normally scores at the position, so a defense is not punished for facing a stud or flattered by facing a backup"><input type="checkbox" ${laDvpAdjOn()?'checked':''} onchange="laToggleDvpAdj()"> Adjust for opponent</label>`;
}
// Fantasy points each defense allowed to each position, week by week: {code:{pos:{wk:pts}}} —
// only the weeks the defense played (a positional shutout is a real 0).
function _laDvpWeekPts(){
  const dv=TC_INSEASON.def_vs_pos, ci={}; (dv.cols||[]).forEach((c,i)=>ci[c]=i);
  const out={};
  for(const code in (dv.teams||{})){
    const sch=(TC_INSEASON.schedule||{})[code]||null;
    out[code]={};
    ['QB','RB','WR','TE'].forEach(pos=>{
      const wkMap=(dv.teams[code]||{})[pos]||{}, o={};
      const wks=(sch && Array.isArray(TC_INSEASON.weeks)) ? TC_INSEASON.weeks.filter(w=>sch[String(w)]).map(String) : Object.keys(wkMap);
      wks.forEach(w=>{ const r=wkMap[w]||[]; const g=(c)=>r[ci[c]]||0;
        o[w]=calcFpts({pos, receiving_targets:g('tgt'), receptions:g('rec'), receiving_yards:g('rec_yd'), receiving_tds:g('rec_td'),
          rushing_attempts:g('carry'), rushing_yards:g('rush_yd'), rushing_tds:g('rush_td'), passing_attempts:g('pass_att'),
          passing_yards:g('pass_yd'), passing_tds:g('pass_td'), interceptions_thrown:g('pass_int')}); });
      out[code][pos]=o;
    });
  }
  return out;
}
// The adjusted table. For defense D against offense O in week w:
//   over = points D allowed − O's average at the position in its OTHER games (whole season)
// and D's number is the league average plus its mean `over`. It stays in points per game, so it
// reads exactly like the raw table; `raw` rides along on each cell for the comparison.
function _laDvpAdjusted(base, win){
  const pts=_laDvpWeekPts(), sch=TC_INSEASON.schedule||{};
  const POS=['QB','RB','WR','TE'], teams={}, ranks={};
  const codes=base.codes;
  POS.forEach(pos=>{
    // what each OFFENSE scored at the position, by week = what its opponent allowed that week
    const off={};
    codes.forEach(o=>{ const m={}; const os=sch[o]||{};
      for(const w in os){ const d=os[w]; if(pts[d] && pts[d][pos] && pts[d][pos][w]!=null) m[w]=pts[d][pos][w]; }
      off[o]=m; });
    const all=[]; codes.forEach(c=>{ for(const w in pts[c][pos]) all.push(pts[c][pos][w]); });
    const lg=all.length ? all.reduce((a,b)=>a+b,0)/all.length : 0;
    codes.forEach(c=>{
      let sum=0, g=0;
      for(const w in pts[c][pos]){
        if(win && !win.has(Number(w))) continue;
        const o=(sch[c]||{})[w], om=off[o]||{};
        let os=0, on=0; for(const w2 in om){ if(w2!==w){ os+=om[w2]; on++; } }
        sum+=pts[c][pos][w] - (on ? os/on : lg);   // an offense with no other game is taken as average
        g++;
      }
      const rawCell=base.teams[c][pos];
      (teams[c]=teams[c]||{})[pos]={fppg: g ? lg+sum/g : 0, games:g, raw:rawCell?rawCell.fppg:null, adjusted:true};
    });
    const order=codes.filter(c=>teams[c][pos].games>0).sort((a,b)=>teams[b][pos].fppg-teams[a][pos].fppg);
    codes.forEach(c=>{ (ranks[c]=ranks[c]||{})[pos]=null; });
    order.forEach((c,i)=>{ ranks[c][pos]=i+1; });
  });
  return {teams, ranks, codes, ranked:codes.filter(c=>teams[c].QB.games>0).length, adjusted:true};
}
function laDvpTable(only, adj){
  if(adj){
    const base=laDvpTable(only);
    if(!base || !TC_INSEASON.schedule) return base;
    const w=(Array.isArray(only) && only.length) ? new Set(only.map(Number)) : null;
    const k=`${TC_INSEASON.asof||''}~${buildPlayerScoringSig()}~${w?[...w].sort((a,b)=>a-b).join(','):'all'}`;
    if(_laDvpAdjMemo.k!==k) _laDvpAdjMemo={k, v:_laDvpAdjusted(base, w)};
    return _laDvpAdjMemo.v;
  }
  if(typeof TC_INSEASON==='undefined' || !TC_INSEASON || !TC_INSEASON.def_vs_pos) return null;
  const dv=TC_INSEASON.def_vs_pos;
  const win=(Array.isArray(only) && only.length) ? new Set(only.map(Number)) : null;
  const sig=`${TC_INSEASON.asof||''}~${buildPlayerScoringSig()}`;
  if(!win && _laDvpMemo && _laDvpSig===sig) return _laDvpMemo;
  const wsig=win ? `${sig}~${[...win].sort((a,b)=>a-b).join(',')}` : '';
  if(win && _laDvpWinMemo && _laDvpWinSig===wsig) return _laDvpWinMemo;
  const ci={}; (dv.cols||[]).forEach((c,i)=>ci[c]=i);
  const POS=['QB','RB','WR','TE'];
  const teams={};
  for(const code in (dv.teams||{})){
    teams[code]={};
    // Divisor = games this defense actually played in the sidecar window (schedule-derived),
    // NOT weeks-with-rows: a positional shutout used to shrink the divisor and make the
    // defense's BEST performance read as an easier matchup.
    const schedGames=(()=>{ const sch=TC_INSEASON.schedule && TC_INSEASON.schedule[code];
      if(!sch || !Array.isArray(TC_INSEASON.weeks)) return null;
      return TC_INSEASON.weeks.filter(w=>sch[String(w)] && (!win || win.has(Number(w)))).length || null; })();
    POS.forEach(pos=>{
      const wkMap=(dv.teams[code]||{})[pos]||{};
      const weeks=Object.keys(wkMap).filter(w=>!win || win.has(Number(w)));
      const sum=(c)=>weeks.reduce((a,w)=>a+((wkMap[w]||[])[ci[c]]||0),0);
      const row={pos, receiving_targets:sum('tgt'), receptions:sum('rec'),
        receiving_yards:sum('rec_yd'), receiving_tds:sum('rec_td'),
        rushing_attempts:sum('carry'), rushing_yards:sum('rush_yd'), rushing_tds:sum('rush_td'),
        passing_attempts:sum('pass_att'), passing_yards:sum('pass_yd'),
        passing_tds:sum('pass_td'), interceptions_thrown:sum('pass_int')};
      // In a window a defense can have no game at all (its bye): it has no number, not a zero.
      const g0=schedGames || weeks.length;
      const g=g0 || 1;
      teams[code][pos]={fppg: calcFpts(row)/g, games:g0||0};
    });
  }
  const codes=Object.keys(teams);
  const ranks={};
  POS.forEach(pos=>{
    // Rank 1 = MOST points allowed = the matchup you want. Fantasy asks "who do I pick on",
    // so the whole surface (colors, sorts, the "(3rd)" tags) reads easiest-first.
    const order=codes.filter(c=>teams[c][pos].games>0).sort((a,b)=>teams[b][pos].fppg-teams[a][pos].fppg);
    order.forEach((c,i)=>{ (ranks[c]=ranks[c]||{})[pos]=i+1; });
    codes.forEach(c=>{ ranks[c]=ranks[c]||{}; if(ranks[c][pos]==null) ranks[c][pos]=null; });
  });
  const out={teams, ranks, codes:codes.sort(), ranked:codes.filter(c=>teams[c].QB && teams[c].QB.games>0).length};
  if(win){ _laDvpWinMemo=out; _laDvpWinSig=wsig; return out; }
  _laDvpMemo=out;
  _laDvpSig=sig;
  return _laDvpMemo;
}
// ── D/ST as a fifth position ─────────────────────────────────────────────────
// The same question asked of an OFFENSE: how many fantasy points do opposing D/STs score
// against it? Sleeper's weekly DEF rows (the ones the team-defense card reads) scored under
// the league's own table, averaged over the weeks the sidecar holds. Shown when no league is
// synced or the synced league starts a defense. The opponent adjustment does not reach it.
var _laDst={key:'', byTeam:null, busy:false, fails:0};
var _laDstMemo=(typeof WeakMap!=='undefined') ? new WeakMap() : null;
function laDstOn(){
  const sn=(typeof leagueSnapshot!=='undefined' && leagueSnapshot) || null;
  const rp=sn && Array.isArray(sn.rosterPositions) ? sn.rosterPositions : null;
  return !rp || !rp.length || rp.includes('DEF');
}
function _laDstData(){
  const season=_laDvpSeason(); if(!season) return null;
  const key=`${season}|${(typeof tcSeasonPlayedWeek==='function')?tcSeasonPlayedWeek(season):''}`;
  if(_laDst.key!==key) _laDst={key, byTeam:_laDst.byTeam && _laDst.key.split('|')[0]===season ? _laDst.byTeam : null, busy:false, fails:0, fresh:false};
  if(!_laDst.fresh && !_laDst.busy && _laDst.fails<2 && typeof pcardFetchDstSeason==='function'){
    _laDst.busy=true;
    const mine=_laDst;
    Promise.resolve().then(()=>pcardFetchDstSeason(season)).then(bt=>{
      if(bt && Object.keys(bt).length){ mine.byTeam=bt; mine.fresh=true; } else mine.fails++;
    }).catch(()=>{ mine.fails++; }).finally(()=>{ mine.busy=false;
      if(mine.fresh){ if(typeof _laInsRerender==='function') _laInsRerender(); if(typeof laDvpPopRefresh==='function') laDvpPopRefresh(); } });
  }
  return _laDst.byTeam;
}
function _laDstPts(stats){
  if(!stats) return null;
  const sc=(typeof leagueSnapshot!=='undefined' && leagueSnapshot && leagueSnapshot.scoringRaw) || null;
  if(sc && typeof tcSleeperPoints==='function'){ const v=tcSleeperPoints(stats, sc); if(v!=null) return v; }
  return stats.pts_std!=null ? +stats.pts_std : null;
}
// The table `t` with a DEF entry on every team: {fppg: points opposing D/STs average against
// this offense, games}. Rank 1 = gives up the most = the defense to stream against it.
function laDvpWithDst(t, only){
  if(!t || t.dst || !laDstOn()) return t;
  const bt=_laDstData(); if(!bt) return t;
  const ins=(typeof TC_INSEASON!=='undefined' && TC_INSEASON) || {};
  const win=(Array.isArray(only) && only.length) ? new Set(only.map(Number)) : null;
  const sn=(typeof leagueSnapshot!=='undefined' && leagueSnapshot) || null;
  const k=`${_laDst.key}~${ins.asof||''}~${sn?(sn.leagueId||sn.name||'lg'):'app'}~${win?[...win].sort((a,b)=>a-b).join(','):'all'}`;
  const hit=_laDstMemo && _laDstMemo.get(t);
  if(hit && hit.k===k && hit.bt===bt) return hit.v;
  const held=new Set((Array.isArray(ins.weeks)?ins.weeks:[]).map(Number));
  const sch=ins.schedule||{};
  const acc={};
  for(const d in bt){
    (bt[d]||[]).forEach(g=>{
      const w=Number(g.week);
      if(held.size && !held.has(w)) return;
      if(win && !win.has(w)) return;
      const opp=(sch[d] && sch[d][String(w)]) || g.opp; if(!opp) return;
      const pts=_laDstPts(g.stats); if(pts==null) return;
      const a=(acc[opp]=acc[opp]||{sum:0,g:0}); a.sum+=pts; a.g++;
    });
  }
  const teams={}, ranks={};
  t.codes.forEach(c=>{ const a=acc[c];
    teams[c]=Object.assign({}, t.teams[c], {DEF:{fppg:a&&a.g?a.sum/a.g:0, games:a?a.g:0}});
    ranks[c]=Object.assign({}, t.ranks[c], {DEF:null}); });
  t.codes.filter(c=>teams[c].DEF.games>0).sort((a,b)=>teams[b].DEF.fppg-teams[a].DEF.fppg || (a<b?-1:1))
    .forEach((c,i)=>{ ranks[c].DEF=i+1; });
  const v=Object.assign({}, t, {teams, ranks, dst:true});
  if(_laDstMemo) _laDstMemo.set(t, {k, bt, v});
  return v;
}
function _laDvpPosList(t){ return (t && t.dst) ? ['QB','RB','WR','TE','DEF'] : ['QB','RB','WR','TE']; }
function _laPosLbl(p){ return p==='DEF' ? 'D/ST' : p; }
// ★ yours / rostered, by normalised name, from the synced league: {mine, taken} or nulls.
function _laOwnSets(){
  const snap=(typeof leagueSnapshot!=='undefined')&&leagueSnapshot;
  if(!snap || !Array.isArray(snap.teamList)) return {mine:null, taken:null};
  const mine=new Set(), taken=new Set();
  snap.teamList.forEach(tm=>(tm.players||[]).forEach(pl=>{ const k=ecrNormName(pl.name); taken.add(k);
    if(snap.myUserId!=null && tm.ownerId===snap.myUserId) mine.add(k); }));
  return {mine, taken};
}
function _laDstName(code){ return `${(typeof teamDisplayName==='function')?teamDisplayName(code):code} D/ST`; }

// ── The team popup: who a matchup touches ────────────────────────────────────
// Tap a team in the Playoffs lens and its own players at the position come up, best
// projected first, with a projection for every playoff week. Tap a defense in the Defenses
// lens (a position picked) and the players who FACE it come up, week by week from this week
// through the playoffs. Every row opens the player card.
var _laPop=null;
function _laPopWeeks(){
  const sn=(typeof leagueSnapshot!=='undefined' && leagueSnapshot) || null;
  return laPrimerWeeks((sn && sn.playoffs) ? sn : null);
}
// A team's players at a position (null = every position), as {id,name,pos,team}.
function _laPopTeamPlayers(list, code, pos, posList){
  const out=[];
  for(const p of list){
    if(p.team!==code || !posList.includes(p.pos)) continue;
    if(pos && p.pos!==pos) continue;
    out.push({id:p.player_id||p.id||'', name:p.name, pos:p.pos, team:p.team});
  }
  if(posList.includes('DEF') && (!pos || pos==='DEF')) out.push({id:code, name:_laDstName(code), pos:'DEF', team:code});
  return out;
}
function laDvpPop(code, pos, mode){
  _laPop={code:String(code||'').toUpperCase(), pos:(pos && pos!=='ALL')?pos:null, mode:mode==='def'?'def':'primer'};
  laDvpPopRefresh();
}
function laDvpPopClose(){
  _laPop=null;
  const el=(typeof document!=='undefined' && document.getElementById) ? document.getElementById('laDvpPop') : null;
  if(el && el.parentNode) el.parentNode.removeChild(el);
}
function laDvpPopRefresh(){
  if(!_laPop || typeof document==='undefined' || !document.getElementById) return;
  const html=laDvpPopHTML(_laPop); if(!html){ laDvpPopClose(); return; }
  let el=document.getElementById('laDvpPop');
  if(!el){
    if(!document.body || !document.createElement) return;
    el=document.createElement('div'); el.id='laDvpPop'; el.className='la-pop-overlay';
    el.onclick=(e)=>{ if(e.target===el) laDvpPopClose(); };
    document.body.appendChild(el);
  }
  const sc=el.querySelector ? el.querySelector('.la-pop-body') : null, y=sc?sc.scrollTop:0;
  el.innerHTML=html;
  const sc2=el.querySelector ? el.querySelector('.la-pop-body') : null; if(sc2 && y) sc2.scrollTop=y;
}
if(typeof document!=='undefined' && document.addEventListener){
  document.addEventListener('keydown', (e)=>{ if(e && e.key==='Escape' && _laPop && !(document.getElementById && document.getElementById('pcardOverlay'))) laDvpPopClose(); });
}
// {title, sub, weeks, sections:[{head, cols:[wk], rows:[{p, cells:[{txt,cls}], total, mine, taken}]}]}
function laDvpPopModel(st){
  if(!st) return null;
  let t=laDvpTable(); if(!t) return null;
  if(laDvpAdjOn()) t=laDvpTable(null, true)||t;
  t=laDvpWithDst(t);
  const posList=_laDvpPosList(t);
  const pos=(st.pos && posList.includes(st.pos)) ? st.pos : null;
  const n=t.ranked||t.codes.length;
  const pm=laProjMap();
  const list=(typeof buildProjectionList==='function')?buildProjectionList():[];
  const {mine, taken}=_laOwnSets();
  const cur=laPlanWeek();
  const pw=_laPopWeeks();
  const full=(c)=>(typeof teamDisplayName==='function')?teamDisplayName(c):c;
  const plural=(p)=> p==='DEF' ? 'D/ST' : `${p}s`;
  const gameOf=(team, wk)=>{ const g=laGameInfo(team, wk); return (!g) ? null : g; };
  const gameTxt=(g)=> !g ? '—' : (g.bye ? 'BYE' : `${g.home===false?'@':'vs'} ${g.opp}`);
  const proj=(p, wk)=>{ const a=laAdjWeekProj(p, wk, pm, t); return a; };
  const cellOf=(p, wk)=>{
    const a=proj(p, wk);
    if(a.bye) return {txt:'BYE', v:0, cls:'la-pop-off'};
    if(a.out) return {txt:a.status||'Out', v:0, cls:'la-pop-off'};
    const rk=(a.opp && t.ranks[a.opp]) ? t.ranks[a.opp][p.pos] : null;
    return {txt:(a.adj||0).toFixed(1), v:a.adj||0, cls:rk?laQuartile(rk, n):'', rate:a.baseRate||0};
  };
  const mark=(p)=>{ const k=ecrNormName(p.name); const m=!!(mine && mine.has(k)); return {mine:m, taken:!!(taken && taken.has(k) && !m), free:!!(taken && !taken.has(k))}; };
  const build=(players, weeks, cap)=>{
    const rows=players.map(p=>{ const cells=weeks.map(w=>cellOf(p, w));
      const total=cells.reduce((a,c)=>a+c.v,0), rate=Math.max(0,...cells.map(c=>c.rate||0));
      return Object.assign({p, cells, total, rate}, mark(p)); });
    // worth naming: a real projection in the window, or a starter sitting on a zero
    const keep=rows.filter(r=> r.p.pos==='DEF' || r.total>=1.5*weeks.length || r.rate>=4);
    keep.sort((a,b)=>b.total-a.total || b.rate-a.rate);
    return keep.slice(0, cap);
  };
  if(st.mode==='primer'){
    const weeks=pw.weeks;
    const games=weeks.map(w=>gameOf(st.code, w));
    const cols=weeks.map((w,i)=>{ const g=games[i]; const d=(pos && g && g.opp && t.teams[g.opp]) ? t.teams[g.opp][pos] : null;
      return {wk:w, game:gameTxt(g), final:i>=weeks.length-pw.finals, rank:(d && d.games>0)?t.ranks[g.opp][pos]:null, fppg:(d && d.games>0)?d.fppg:null}; });
    const rows=build(_laPopTeamPlayers(list, st.code, pos, posList), weeks, pos?12:16);
    return {mode:'primer', code:st.code, pos, n, title:`${full(st.code)} ${pos?plural(pos):'players'}`,
      sub:`${weeks.length===1?`week ${weeks[0]}`:`weeks ${weeks[0]}–${weeks[weeks.length-1]}`} · projected points, best first`,
      sections:[{head:'', cols, rows}], mineOn:!!mine};
  }
  // Defenses lens: who faces this team, from this week through the playoffs
  const weeks=[...new Set([cur, ...pw.weeks.filter(w=>w>=cur)])].filter(w=>w>=1 && w<=18).sort((a,b)=>a-b);
  const sections=[];
  weeks.forEach(w=>{
    const g=gameOf(st.code, w);
    if(!g) return;
    const fin=pw.weeks.indexOf(w)>=pw.weeks.length-pw.finals && pw.weeks.includes(w);
    const tag=pw.weeks.includes(w) ? (fin?'championship week':'playoffs') : (w===cur?'this week':'');
    if(g.bye){ sections.push({head:`Week ${w} · bye`, tag, cols:[], rows:[], empty:'No game this week.'}); return; }
    const rows=build(_laPopTeamPlayers(list, g.opp, pos, posList), [w], pos?6:8);
    sections.push({head:`Week ${w} · ${full(g.opp)} ${g.home===false?'host':'visit'} ${st.code}`, tag, opp:g.opp,
      cols:[{wk:w, game:`${g.home===false?'vs':'@'} ${st.code}`}], rows, empty:'Nobody with a projection worth naming.'});
  });
  const cell=pos ? t.teams[st.code] && t.teams[st.code][pos] : null;
  const rk=pos ? t.ranks[st.code] && t.ranks[st.code][pos] : null;
  return {mode:'def', code:st.code, pos, n, title:pos==='DEF' ? `D/STs facing the ${full(st.code)}` : `${pos?plural(pos):'Players'} facing the ${full(st.code)}`,
    sub: (cell && cell.games>0) ? `${cell.fppg.toFixed(1)} a game allowed to ${pos==='DEF'?'opposing D/STs':plural(pos)} · #${rk} of ${n} easiest` : 'projected points for the week, best first',
    sections, mineOn:!!mine};
}
function laDvpPopHTML(st){
  const m=laDvpPopModel(st); if(!m) return '';
  const face=(p)=> p.pos==='DEF'
    ? `<img src="${NFL_LOGO(p.team)}" class="la-pool-face la-pop-dst" loading="lazy" onerror="this.style.display='none'">`
    : (p.id?`<img src="${SLEEPER_HEADSHOT(p.id)}" class="la-pool-face" loading="lazy" onerror="this.style.display='none'">`:'<span class="la-pool-face"></span>');
  const secHTML=(sec)=>{
    const multi=sec.cols.length>1;
    const head=sec.cols.length ? `<tr><th></th>${sec.cols.map(c=>`<th class="${c.final?'la-prm-final':''}">${multi?`WK ${c.wk}${c.final?' ★':''}<span class="la-pop-thg">${escHtml(c.game)}${c.rank?` · #${c.rank}`:''}</span>`:'PROJ'}</th>`).join('')}${multi?'<th>TOTAL</th>':''}</tr>` : '';
    const rows=sec.rows.map(r=>`<tr class="${r.taken?'la-pool-taken':''}">
      <td class="la-pool-player"><span class="clickable-player la-pool-idrow" onclick="${pcardOnclick(r.p.id||r.p.name, r.p.pos, r.p.team||'')}">${face(r.p)}
        <span class="la-pool-idtxt"><b>${r.mine?'★ ':''}${escHtml(r.p.name)}</b>
        <span class="la-pool-sub">${_laPosLbl(r.p.pos)} · ${escHtml(r.p.team||'FA')}${r.taken?' · rostered':(r.free?' · available':'')}</span></span></span></td>
      ${r.cells.map(c=>`<td class="la-pop-cell ${c.cls||''}">${escHtml(c.txt)}</td>`).join('')}${multi?`<td class="la-pop-cell la-pop-total"><b>${r.total.toFixed(1)}</b></td>`:''}</tr>`).join('');
    return `${sec.head?`<div class="la-pop-sec"><b>${escHtml(sec.head)}</b>${sec.tag?`<span class="la-pop-tag">${escHtml(sec.tag)}</span>`:''}</div>`:''}
      ${sec.rows.length ? `<table class="la-pop-table ${multi?'la-pop-multi':''}"><thead>${head}</thead><tbody>${rows}</tbody></table>` : `<div class="la-pop-empty">${escHtml(sec.empty||'Nobody with a projection worth naming.')}</div>`}`;
  };
  const defBtn = m.mode==='def'
    ? `<button class="pos-filter-btn la-pop-card" onclick="openPlayerCard('${m.code}','DEF','${m.code}')">Open the ${m.code} defense card</button>` : '';
  return `<div class="la-pop" role="dialog" aria-label="${escAttr(m.title)}">
    <div class="la-pop-head"><img src="${NFL_LOGO(m.code)}" class="la-dvp-logo" onerror="this.style.display='none'">
      <div class="la-pop-ttl"><b>${escHtml(m.title)}</b><span>${escHtml(m.sub)}</span></div>
      <button class="la-pop-x" onclick="laDvpPopClose()" aria-label="Close">${(typeof TC_ICON==='function')?TC_ICON('close'):'✕'}</button></div>
    <div class="la-pop-body">${m.sections.length ? m.sections.map(secHTML).join('') : '<div class="la-pop-empty">No upcoming games on the schedule.</div>'}
      <div class="la-pop-foot">${defBtn}<span>matchup-adjusted projection, the Lineup pane's math${m.mineOn?' · ★ yours':''} · tap a player for the card</span></div></div></div>`;
}
// ── The Defenses lens's week filter ──────────────────────────────────────────
// The app's own week card on the league-wide filter (the one Rankings uses), so a stretch set
// here is the stretch there. The weeks on offer are the ones the sidecar holds.
var _laDvpDrag=null;
function _laDvpSeason(){ return String((typeof TC_SEASON!=='undefined' && TC_SEASON && TC_SEASON.year) || (typeof activeSeason!=='undefined' ? activeSeason : '')); }
function _laDvpHeld(){
  const w=(typeof TC_INSEASON!=='undefined' && TC_INSEASON && Array.isArray(TC_INSEASON.weeks)) ? TC_INSEASON.weeks.map(Number).filter(n=>n>0) : [];
  return w.sort((a,b)=>a-b);
}
function laDvpWeeks(){
  const held=_laDvpHeld(); if(!held.length || typeof getSharedWeekRange!=='function') return null;
  const key=ADV_LEAGUE_RANGE_KEY, s=_laDvpSeason();
  const [lo,hi]=getSharedWeekRange(key, s);
  const picks=(typeof weekPicks==='function') ? weekPicks(key, s) : new Set();
  const weeks=picks.size ? held.filter(w=>picks.has(w)) : held.filter(w=>w>=lo && w<=hi);
  if(!weeks.length || weeks.length>=held.length) return null;       // nothing in it, or all of it: the season
  return weeks;
}
function laDvpWeekCardHTML(){
  const held=_laDvpHeld(); if(!held.length || typeof weekRangeCardHTML!=='function') return '';
  const key=ADV_LEAGUE_RANGE_KEY, s=_laDvpSeason();
  const [lo,hi]=getSharedWeekRange(key, s);
  const maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(s) : 18;
  const played=held[held.length-1];
  const rail=(typeof renderWeekNumberRail==='function') ? renderWeekNumberRail('wr-week-adv', {pickTeam:key, season:s}) : '';
  return `<div class="la-dvp-weeks">${weekRangeCardHTML({
    team:key, season:s, lo, hi, maxWk, played, league:true, active:!!laDvpWeeks(), idPrefix:'dvp-wr',
    onDrag:(which)=>`laDvpWeekDrag('${which}',this.value)`, onCommit:'laDvpWeekCommit()', onReset:'laDvpWeekReset()', rail,
  })}</div>`;
}
// A thumb moving on a league-wide card: the span being dragged, clamped to the weeks played, and
// the card's own labels and fill repainted in place (ids `${px}-lo/hi/fill-${key}`). Returns the
// span to keep until the thumb is let go; nothing is stored until then.
function _laLeagueWeekDrag(px, dragging, played, which, val){
  const key=ADV_LEAGUE_RANGE_KEY, s=_laDvpSeason();
  const maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(s) : 18;
  const cur=dragging || getSharedWeekRange(key, s);
  let lo=Math.min(cur[0], played), hi=Math.min(cur[1], played);
  const n=Math.max(1, Math.min(played, parseInt(val,10)||1));
  if(which==='lo') lo=Math.min(n, hi); else hi=Math.max(n, lo);
  if(typeof document!=='undefined'){
    const loEl=document.getElementById(`${px}-lo-${key}`); if(loEl) loEl.textContent=lo;
    const hiEl=document.getElementById(`${px}-hi-${key}`); if(hiEl) hiEl.textContent=hi;
    const fill=document.getElementById(`${px}-fill-${key}`), span=Math.max(1, maxWk-1);
    if(fill){ fill.style.left=((lo-1)/span*100)+'%'; fill.style.right=((maxWk-hi)/span*100)+'%'; }
  }
  return [lo,hi];
}
function laDvpWeekDrag(which, val){
  const held=_laDvpHeld();
  _laDvpDrag=_laLeagueWeekDrag('dvp-wr', _laDvpDrag, held[held.length-1]||18, which, val);
}
function _laDvpSetRange(lo, hi){
  const key=ADV_LEAGUE_RANGE_KEY, s=_laDvpSeason();
  _laDvpDrag=null;
  setSharedWeekRange(key, s, lo, hi);
  if(typeof setSharedWeekPicks==='function') setSharedWeekPicks(key, s, null);   // a span, not picks
  laRerenderKeepScroll();
}
function laDvpWeekCommit(){ const n=_laDvpDrag || getSharedWeekRange(ADV_LEAGUE_RANGE_KEY, _laDvpSeason()); _laDvpSetRange(n[0], n[1]); }
function laDvpWeekReset(){ _laDvpSetRange(1, 18); }
// "Last 4": the four latest weeks the sidecar holds. A second tap gives the season back.
function laDvpLastIsOn(n){
  const held=_laDvpHeld(), w=laDvpWeeks();
  return !!(w && held.length>n && w.length===n && w.join()===held.slice(-n).join());
}
function laDvpLast(n){
  const held=_laDvpHeld();
  if(laDvpLastIsOn(n) || held.length<=n){ laDvpWeekReset(); return; }
  _laDvpSetRange(held[held.length-n], held[held.length-1]);
}
function laSetDvpSort(col){
  const s=laState.dvpSort||{col:'QB',dir:1};
  laState.dvpSort = (s.col===col) ? {col, dir:-s.dir} : {col, dir:1};
  laRerenderKeepScroll();
}
function laSetDvpPos(p){ laState.dvpPos=p; laRerenderKeepScroll(); }
// The Players lens sorts by any of its three numbers: the matchup (points the opponent
// allows to the position), the adjustment, the week's projection. A second tap flips it.
function laSetDvpPoolSort(col){
  const s=laState.dvpPoolSort||{col:'proj',dir:-1};
  laState.dvpPoolSort = (s.col===col) ? {col, dir:-s.dir} : {col, dir:-1};
  laRerenderKeepScroll();
}
function laSetDvpMode(m){ laState.dvpMode=m; laRerenderKeepScroll(); }
function laToggleDvpAvail(){ laState.dvpAvail=!laState.dvpAvail; laRerenderKeepScroll(); }
// The two lenses over one table: who gives up points (Defenses), and who's positioned
// to take them THIS week (Players).
function laDvpModeToggle(){
  const m=laState.dvpMode||'def';
  return `<div class="mode-toggle la-dvp-mode">
    <button class="mode-btn ${m==='def'?'active':''}" onclick="laSetDvpMode('def')">Defenses</button>
    <button class="mode-btn ${m==='pool'?'active':''}" onclick="laSetDvpMode('pool')">Players</button>
    <button class="mode-btn ${m==='primer'?'active':''}" onclick="laSetDvpMode('primer')" title="Who has the softest schedule through the fantasy playoffs">Playoffs</button></div>`;
}
// ── Playoff primer: whose schedule sets up through the fantasy playoffs ───────
// The Defenses table turned around and pointed at the weeks that decide a league: for every
// NFL offense, how much each playoff opponent gives up to a position against the league
// average, with championship week counting half again as much as the rounds before it.
// The weeks are the synced league's own playoff weeks when it has them, else 15–17.
const LA_PRIMER_DEFAULT=[15,16,17], LA_PRIMER_FINAL_W=1.5;
const LA_PRIMER_POS=['QB','RB','WR','TE'];
const LA_PRIMER_DEPTH={QB:1, RB:2, WR:3, TE:1}, LA_PRIMER_FLOOR=60;   // season points to be worth naming
function laPrimerWeeks(s){
  const po=(s&&s.playoffs)||null;
  const start=po?Number(po.weekStart)||0:0, teams=po?Number(po.teams)||0:0;
  let weeks=LA_PRIMER_DEFAULT.slice(), finals=1, own=false;
  if(start>=10 && start<=18 && teams>=2){
    const rounds=Math.max(1, Math.ceil(Math.log2(teams)));
    const rt=Number(po.roundType)||0;                // 0 one week a round · 1 two-week final · 2 two weeks a round
    const per=(r)=> rt===2 ? 2 : (rt===1 && r===rounds-1 ? 2 : 1);
    const w=[]; let wk=start;
    for(let r=0;r<rounds;r++) for(let k=0;k<per(r);k++) w.push(wk++);
    const kept=w.filter(x=>x<=18);
    if(kept.length){ weeks=kept; finals=Math.min(kept.length, per(rounds-1)); own=true; }
  }
  const raw=weeks.map((_,i)=> i>=weeks.length-finals ? LA_PRIMER_FINAL_W : 1);
  const tot=raw.reduce((a,b)=>a+b,0)||1;
  return {weeks, weights:raw.map(x=>x/tot), finals, own};
}
// {weeks, weights, avg:{pos}, teams:{code:{games:[{wk,opp,home,bye}], QB:{score, cells:[{fppg,rank,delta}|null]}}}, ranks:{code:{pos}}}
// score = the weighted average of (points the opponent allows − league average): fantasy points
// a game better or worse than an average matchup. A bye in the window is a zero, not a skip.
function laPrimerTable(t, pw){
  if(!t || !pw || !pw.weeks.length) return null;
  const POS=_laDvpPosList(t);
  const avg={};
  POS.forEach(p=>{ const have=t.codes.filter(c=>t.teams[c][p] && t.teams[c][p].games>0);
    avg[p]=have.reduce((a,c)=>a+t.teams[c][p].fppg,0)/Math.max(1,have.length); });
  const teams={}; let any=false;
  t.codes.forEach(code=>{
    const games=pw.weeks.map(wk=>{ const g=laGameInfo(code, wk);
      if(!g) return {wk, opp:null, home:null, bye:false, unknown:true};
      if(g.bye) return {wk, opp:null, home:null, bye:true};
      any=true; return {wk, opp:g.opp, home:g.home, bye:false}; });
    const row={games};
    POS.forEach(p=>{
      let score=0;
      const cells=games.map((g,i)=>{
        const d=g.opp && t.teams[g.opp] && t.teams[g.opp][p];
        if(!d || !(d.games>0)) return null;
        const delta=d.fppg-avg[p];
        score+=pw.weights[i]*delta;
        return {fppg:d.fppg, rank:t.ranks[g.opp][p], delta};
      });
      row[p]={score, cells};
    });
    teams[code]=row;
  });
  if(!any) return null;
  const ranks={};
  POS.forEach(p=>{
    [...t.codes].sort((a,b)=>teams[b][p].score-teams[a][p].score || (a<b?-1:1))
      .forEach((c,i)=>{ (ranks[c]=ranks[c]||{})[p]=i+1; });
  });
  return {weeks:pw.weeks, weights:pw.weights, finals:pw.finals, own:pw.own, avg, teams, ranks, codes:t.codes, pos:POS};
}
// The fantasy-relevant players on each offense, best first: {code:{pos:[{id,name,pos,team,fpts}]}}.
function laPrimerPlayers(withDst, codes){
  const out={};
  const list=(typeof buildProjectionList==='function')?buildProjectionList():[];
  for(const p of list){
    if(!LA_PRIMER_POS.includes(p.pos) || !p.team) continue;
    const slot=((out[p.team]=out[p.team]||{})[p.pos]=out[p.team][p.pos]||[]);
    slot.push({id:p.player_id||p.id||'', name:p.name, pos:p.pos, team:p.team, fpts:p.fpts||0});
  }
  // Under the floor a player is not worth naming — except that every offense keeps its best one,
  // so no row of the table comes up empty.
  for(const c in out) for(const pos in out[c]){ const l=out[c][pos].sort((a,b)=>b.fpts-a.fpts);
    out[c][pos]=l.filter((x,i)=>i===0 || x.fpts>=LA_PRIMER_FLOOR).slice(0, LA_PRIMER_DEPTH[pos]); }
  // a defense is its own one-man position group
  if(withDst) (codes||[]).forEach(c=>{ (out[c]=out[c]||{}).DEF=[{id:c, name:_laDstName(c), pos:'DEF', team:c, fpts:0}]; });
  return out;
}
function _laPrimerSigned(v){ return `${v>=0?'+':'−'}${Math.abs(v).toFixed(1)}`; }
function laPrimerView(t, s){
  const pw=laPrimerWeeks((s && s.playoffs) ? s : (((typeof leagueSnapshot!=='undefined')&&leagueSnapshot) || null));
  const pr=laPrimerTable(t, pw);
  const PPOS=_laDvpPosList(t);
  const chips=PPOS.map(p=>`<button class="pos-filter-btn ${((laState.dvpPos||'ALL')===p)?'active':''}" onclick="laSetDvpPos('${p}')">${p}</button>`).join('');
  const allChip=`<button class="pos-filter-btn ${PPOS.includes(laState.dvpPos)?'':'active'}" onclick="laSetDvpPos('ALL')">ALL</button>`;
  const wkTxt=pw.weeks.length===1?`WEEK ${pw.weeks[0]}`:`WEEKS ${pw.weeks[0]}–${pw.weeks[pw.weeks.length-1]}`;
  const bar=(sub)=>`<div class="la-ins-bar"><span class="la-ins-lbl">PLAYOFF PRIMER — ${wkTxt}</span>
      ${laDvpModeToggle()}
      <div class="pos-filter">${allChip}${chips}</div>${laDvpAdjToggleHTML()}
      <span class="la-ins-sub">${sub}</span></div>`;
  if(!pr) return `${bar('the softest schedules through the fantasy playoffs')}
    <div class="card la-ins-empty"><div class="empty-title">No playoff schedule yet</div>
    <div class="empty-body">The primer needs the schedule for ${wkTxt.toLowerCase()} and at least one played week of defensive numbers.</div></div>`;
  const n=pr.codes.length;
  const pos1=PPOS.includes(laState.dvpPos)?laState.dvpPos:null;
  const players=laPrimerPlayers(!!t.dst, pr.codes);
  const {mine, taken}=_laOwnSets();
  const isFinal=(i)=> i>=pr.weeks.length-pr.finals;
  const pctTxt=pr.weights.map((w,i)=>`wk ${pr.weeks[i]} ${Math.round(w*100)}%`).join(' · ');
  const plHTML=(p)=>{ const k=ecrNormName(p.name); const m=mine&&mine.has(k), tk=taken&&taken.has(k)&&!m;
    return `<span class="la-prm-pl clickable-player ${m?'la-prm-mine':''}${tk?'la-prm-taken':''}${taken&&!tk&&!m?'la-prm-free':''}" onclick="${pcardOnclick(p.id||p.name,p.pos,p.team||'')}">${m?'★ ':''}${escHtml(p.name)}</span>`; };
  const logo=(c)=>`<img src="${NFL_LOGO(c)}" class="la-dvp-logo" loading="lazy" onerror="this.style.display='none'">`;
  // The headline: the three softest roads at each position.
  const best=PPOS.map(p=>{
    const top=[...pr.codes].sort((a,b)=>pr.ranks[a][p]-pr.ranks[b][p]).slice(0,3);
    return `<div class="la-prm-best ${pos1===p?'active':''}" onclick="laSetDvpPos('${p}')"><span class="la-prm-best-pos">${_laPosLbl(p)}</span>${top.map(c=>
      `<span class="la-prm-best-tm">${logo(c)}<b>${c}</b><i>${_laPrimerSigned(pr.teams[c][p].score)}</i></span>`).join('')}</div>`;
  }).join('');
  // With a league synced: who on your roster (and on the wire) owns one of the eight softest roads.
  let calls='';
  if(taken){
    const cut=Math.max(1, Math.ceil(n/4));
    const good=[], free=[], rough=[];
    (pos1?[pos1]:PPOS).forEach(p=>pr.codes.forEach(c=>((players[c]||{})[p]||[]).forEach(pl=>{
      const k=ecrNormName(pl.name), rk=pr.ranks[c][p];
      if(mine.has(k)){ if(rk<=cut) good.push({pl,rk}); else if(rk>n-cut) rough.push({pl,rk}); }
      else if(!taken.has(k) && rk<=cut) free.push({pl,rk});
    })));
    const row=(lbl, cls, arr)=> arr.length ? `<div class="la-prm-call ${cls}"><span class="la-prm-call-l">${lbl}</span>${arr.sort((a,b)=>a.rk-b.rk||b.pl.fpts-a.pl.fpts).slice(0,10).map(x=>`${plHTML(x.pl)}<i class="la-prm-call-rk">${_laPosLbl(x.pl.pos)} #${x.rk}</i>`).join('')}</div>` : '';
    calls=row('Yours, set up well','la-prm-good',good)+row('Available with a soft road','la-prm-avail',free)+row('Yours, rough road','la-prm-bad',rough);
    if(calls) calls=`<div class="card la-prm-calls">${calls}</div>`;
  }
  const sort=laState.dvpSort||{col:'QB',dir:1};
  const sortCol=pos1 || (PPOS.includes(sort.col)?sort.col:'QB');
  const dir=pos1?1:sort.dir;
  const codes=[...pr.codes].sort((a,b)=>(pr.ranks[a][sortCol]-pr.ranks[b][sortCol])*dir);
  const gameTxt=(g)=> g.bye?'BYE':(g.opp?`${g.home===false?'@':'vs'} ${g.opp}`:'—');
  let head, rows;
  if(pos1){
    head=`<tr><th class="la-dvp-th-team">OFFENSE</th>${pr.weeks.map((w,i)=>`<th class="${isFinal(i)?'la-prm-final':''}" title="${isFinal(i)?'Championship week — counts 1.5×':''}">WK ${w}${isFinal(i)?' ★':''}</th>`).join('')}<th class="active">${_laPosLbl(pos1)} ROAD</th></tr>`;
    rows=codes.map(c=>{
      const tr=pr.teams[c], rk=pr.ranks[c][pos1];
      const cells=tr.games.map((g,i)=>{ const cell=tr[pos1].cells[i];
        if(!cell) return `<td class="la-dvp-cell la-dvp-nogame ${isFinal(i)?'la-prm-final':''}"><div class="la-dvp-val"><b>${gameTxt(g)}</b></div></td>`;
        return `<td class="la-dvp-cell ${laQuartile(cell.rank, n)} ${isFinal(i)?'la-prm-final':''}"><div class="la-dvp-val"><b>${escHtml(gameTxt(g))}</b><span class="la-rk">#${cell.rank}</span></div>
          <div class="la-dvp-vs">${cell.fppg.toFixed(1)} allowed · ${_laPrimerSigned(cell.delta)}</div></td>`; }).join('');
      const pls=((players[c]||{})[pos1]||[]).map(plHTML).join('');
      return `<tr><td class="la-dvp-team la-prm-team"><span class="la-prm-num">${rk}</span><span class="la-dvp-open" onclick="laDvpPop('${c}','${pos1}','primer')" title="${c} ${_laPosLbl(pos1)}: everyone this road touches">${logo(c)}</span><div><b class="la-dvp-open" onclick="laDvpPop('${c}','${pos1}','primer')">${c}</b><span class="la-prm-pls">${pls||'<span class="la-dvp-tsub">—</span>'}</span></div></td>${cells}
        <td class="la-dvp-cell la-prm-score ${laQuartile(rk, n)}"><div class="la-dvp-val"><b>${_laPrimerSigned(tr[pos1].score)}</b><span class="la-rk">#${rk}</span></div><div class="la-dvp-vs">pts/game vs avg</div></td></tr>`;
    }).join('');
  } else {
    head=`<tr><th class="la-dvp-th-team">OFFENSE</th>${PPOS.map(p=>`<th onclick="laSetDvpSort('${p}')" class="la-dvp-th ${sortCol===p?'active':''}">${_laPosLbl(p)} ROAD${sortCol===p?(dir<0?' ↓':' ↑'):''}</th>`).join('')}</tr>`;
    rows=codes.map(c=>{
      const tr=pr.teams[c];
      const cells=PPOS.map(p=>{ const rk=pr.ranks[c][p];
        return `<td class="la-dvp-cell ${laQuartile(rk, n)}"><div class="la-dvp-val"><b>${_laPrimerSigned(tr[p].score)}</b><span class="la-rk">#${rk}</span></div></td>`; }).join('');
      return `<tr><td class="la-dvp-team"><span class="la-dvp-open" onclick="laDvpPop('${c}','ALL','primer')" title="${c}: everyone this road touches">${logo(c)}</span><div><b class="la-dvp-open" onclick="laDvpPop('${c}','ALL','primer')">${c}</b><span class="la-dvp-tsub">${escHtml(tr.games.map(gameTxt).join(' · '))}</span></div></td>${cells}</tr>`;
    }).join('');
  }
  return `${bar(`points a game better or worse than an average matchup · ${pctTxt}${pr.own?' · your league\'s playoff weeks':''}${t.adjusted?' · defenses adjusted for opponent':''}${mine?' · ★ yours, grey = rostered':''}${pos1==='DEF'?' · D/ST: points opposing defenses score on each offense, never opponent-adjusted':''} · tap a team for its players`)}
    <div class="la-prm-bests">${best}</div>${calls}
    <div class="card card-flush"><div class="la-dvp-wrap">
      <table class="la-dvp-table la-prm-table ${pos1?'la-prm-one':''}"><thead>${head}</thead><tbody>${rows}</tbody></table></div></div>
    <div class="la-note la-note-min">${(typeof tcInfoBtn==='function')?tcInfoBtn('laprimer','How the primer scores a schedule'):''}</div>`;
}
// ── Players lens: the pool ranked by THIS week's matchup-adjusted projection ──
// Same engine as the Lineup pane (laAdjWeekProj: 35% season proj + 30% season-to-date
// + 35% last-3 form, × the DvP ±10% multiplier, zeroed on bye/out) — one number,
// three surfaces. With a league synced, ★ = yours and rostered players grey out,
// so the top ungreyed rows ARE the week's waiver list.
function laDvpPoolView(t){
  const wk=laPlanWeek(), n=t.codes.length;
  const pm=laProjMap();
  const list=(typeof buildProjectionList==='function')?buildProjectionList():[];
  const pos1=(laState.dvpPos&&laState.dvpPos!=='ALL')?laState.dvpPos:null;
  const snap=(typeof leagueSnapshot!=='undefined')&&leagueSnapshot;
  let mine=null, taken=null;
  if(snap && Array.isArray(snap.teamList)){
    mine=new Set(); taken=new Set();
    snap.teamList.forEach(tm=>(tm.players||[]).forEach(pl=>{
      const k=ecrNormName(pl.name);
      taken.add(k);
      if(snap.myUserId!=null && tm.ownerId===snap.myUserId) mine.add(k);
    }));
  }
  const availOnly=!!(taken && laState.dvpAvail);
  const rows=[];
  const kdef=(typeof laWeekProjKdefRows==='function')?laWeekProjKdefRows(wk):[];
  for(const p of list.concat(kdef)){
    if(!['QB','RB','WR','TE','K','DEF'].includes(p.pos)) continue;
    if(pos1 && p.pos!==pos1) continue;
    if(availOnly && taken.has(ecrNormName(p.name))) continue;   // the waiver cut: unrostered only
    const a=laAdjWeekProj({id:p.player_id||p.id, name:p.name, pos:p.pos, team:p.team}, wk, pm, t);
    // relevance floor: a playing fringe body stays off; a sidelined STAR stays on
    // (his zero + the reason is the information).
    if((a.adj||0)<2 && (a.baseRate||0)<3) continue;
    rows.push({p, a});
  }
  // bar scale: the most generous defense per position pins 100%, like the Defenses table
  const mxA={}; ['QB','RB','WR','TE'].forEach(pp=>{ mxA[pp]=Math.max(...t.codes.map(c=>(t.teams[c][pp]||{}).fppg||0))||1; });
  const ps=laState.dvpPoolSort||{col:'proj',dir:-1};
  const allowedOf=(r)=>(r.a.opp&&t.teams[r.a.opp]&&t.teams[r.a.opp][r.p.pos]&&!r.a.bye&&!r.a.out)?t.teams[r.a.opp][r.p.pos].fppg:null;
  const keyOf=(r)=> ps.col==='matchup' ? allowedOf(r) : ps.col==='adj' ? ((r.a.bye||r.a.out)?null:r.a.defMult) : r.a.adj;
  rows.sort((x,y)=>{
    const kx=keyOf(x), ky=keyOf(y);
    if(kx==null && ky==null) return (y.a.adj-x.a.adj);
    if(kx==null) return 1; if(ky==null) return -1;             // byes and outs sit last either way
    return (ps.dir<0 ? ky-kx : kx-ky) || (y.a.adj-x.a.adj) || (y.a.baseRate-x.a.baseRate);
  });
  const top=rows.slice(0, pos1?45:60);
  const body=top.map(({p,a},i)=>{
    const key=ecrNormName(p.name);
    const isMine=mine&&mine.has(key), isTaken=taken&&taken.has(key)&&!isMine;
    const rk=(a.opp&&t.ranks[a.opp])?(t.ranks[a.opp][p.pos]||null):null;
    const allowed=(a.opp&&t.teams[a.opp]&&t.teams[a.opp][p.pos])?t.teams[a.opp][p.pos].fppg:null;
    const g=laGameInfo(p.team, wk);
    const oppTxt=a.bye?'BYE':(a.opp?`${g&&g.home===false?'@':'vs'} ${a.opp}`:'—');
    const qcls=rk?laQuartile(rk,n):'';
    const oppCell=a.bye
      ? `<td class="la-pool-opp la-pool-off">BYE</td>`
      : a.out
      ? `<td class="la-pool-opp la-pool-off">${escHtml(a.status||'Out')}</td>`
      : `<td class="la-pool-opp ${qcls}"><span class="la-pool-oppline">${escHtml(oppTxt)}${rk?` <span class="la-rk">#${rk}</span>`:''}</span>
          ${allowed!=null?`<div class="la-pool-barwrap"><div class="la-pool-bar ${qcls}" style="width:${Math.max(4,100*allowed/mxA[p.pos]).toFixed(0)}%"></div></div>
          <div class="la-pool-allowed">${allowed.toFixed(1)} allowed</div>`:''}</td>`;
    const multTxt=(a.bye||a.out)?'—':(a.src==='sleeper'?'Slpr':`×${a.defMult.toFixed(2)}`);
    const projTxt=(a.bye||a.out)?'0.0':a.adj.toFixed(1);
    const parts=[`season rate ${a.baseRate!=null?a.baseRate.toFixed(1):'—'}`,
                 a.seas!=null?`to-date ${a.seas.toFixed(1)}`:null,
                 a.rec3!=null?`last 3 ${a.rec3.toFixed(1)}`:null,
                 a.slp!=null?`Sleeper ${a.slp.toFixed(1)}${a.src==='sleeper-gate'?' (not starting — their call stands)':a.src==='sleeper'?' (their line, your scoring)':' (60%)'}`:null].filter(Boolean).join(' · ');
    return `<tr class="${isTaken?'la-pool-taken':''}${(a.bye||a.out)?' la-pool-down':''}">
      <td class="la-pool-num">${i+1}</td>
      <td class="la-pool-player"><span class="clickable-player la-pool-idrow" onclick="${pcardOnclick(p.player_id||p.id||p.name,p.pos,p.team||'')}">
        ${(p.player_id||p.id)?`<img src="${SLEEPER_HEADSHOT(p.player_id||p.id)}" class="la-pool-face" loading="lazy" onerror="this.style.display='none'">`:''}
        <span class="la-pool-idtxt"><b>${isMine?'★ ':''}${escHtml(p.name)}</b>
        <span class="la-pool-sub">${p.pos} · ${escHtml(p.team||'FA')}${isTaken?' · rostered':''}</span></span></span></td>
      ${oppCell}
      <td class="la-pool-mult">${multTxt}</td>
      <td class="la-pool-proj" title="${escAttr(parts)} × matchup"><b>${projTxt}</b></td></tr>`;
  }).join('');
  const wkDone=(typeof completedWeeks==='function')?completedWeeks():0;
  const chips=['ALL','QB','RB','WR','TE','K','DEF'].map(pp=>`<button class="pos-filter-btn ${((laState.dvpPos||'ALL')===pp)?'active':''}" onclick="laSetDvpPos('${pp}')">${pp}</button>`).join('');
  return `
    <div class="la-ins-bar"><span class="la-ins-lbl">THIS WEEK'S MATCHUPS — WEEK ${wk}</span>
      ${laDvpModeToggle()}
      <div class="pos-filter">${chips}${taken?`<button class="pos-filter-btn ${laState.dvpAvail?'active':''}" onclick="laToggleDvpAvail()" title="Only players NOT on any roster in your league — the waiver wire, ranked for this week">Available</button>`:''}</div>
      <span class="la-ins-sub">week-adjusted projection · same math as the Lineup pane${mine?' · ★ yours, grey = rostered':''}</span></div>
    <div class="card card-flush"><div class="la-dvp-wrap">
      <table class="la-pool-table"><thead><tr><th></th><th>PLAYER</th>${[['matchup','MATCHUP','Sort by the matchup: points the opponent allows to the position'],['adj','ADJ','Sort by the matchup adjustment'],['proj','PROJ WK','Sort by this week\'s projection']].map(([k,l,tip])=>`<th class="la-pool-th ${ps.col===k?'active':''}" onclick="laSetDvpPoolSort('${k}')" title="${tip}">${l}${ps.col===k?(ps.dir<0?' ▼':' ▲'):''}</th>`).join('')}</tr></thead>
      <tbody>${body}</tbody></table></div></div>
    <div class="la-note la-note-min">${(typeof tcInfoBtn==='function')?tcInfoBtn('ladvp','Reading this table'):''}</div>`;
}

function laDvpView(s){
  let t=laDvpTable();
  if(!t){
    if(typeof ensureInseasonSidecar==='function'){
      const st=_laSidecarKick();
      if(st==='loading') return `<div class="card la-ins-empty"><div class="empty-body">Loading defensive splits…</div></div>`;
    }
    return `<div class="card la-ins-empty"><div class="empty-title">No defensive data yet</div>
      <div class="empty-body">Defense-vs-position builds from played games — both lenses here (<b>Defenses</b>:
      points allowed by every defense · <b>Players</b>: the whole pool ranked by the week's
      matchup-adjusted projection) light up once week 1 is in the books and the hosted seed refreshes.</div></div>`;
  }
  if((laState.dvpMode||'def')==='pool') return laDvpPoolView(t);
  const adj=laDvpAdjOn();
  if(laState.dvpMode==='primer') return laPrimerView(laDvpWithDst(adj ? (laDvpTable(null, true)||t) : t), s);
  const season=laDvpWithDst(adj ? (laDvpTable(null, true)||t) : t);
  t=season;
  const winWeeks=laDvpWeeks();
  if(winWeeks){ const tw=laDvpTable(winWeeks, adj); t=tw ? laDvpWithDst(tw, winWeeks) : season; }
  const POS=_laDvpPosList(t);
  const sort0=laState.dvpSort||{col:'QB',dir:1};
  const sort=POS.includes(sort0.col) ? sort0 : {col:'QB',dir:1};
  const pos1=POS.includes(laState.dvpPos)?laState.dvpPos:null;
  const codes=[...t.codes].sort((a,b)=>{
    const col=pos1||sort.col;
    const ga=t.teams[a][col].games>0, gb=t.teams[b][col].games>0;
    if(ga!==gb) return ga?-1:1;                                             // no game in the window: last
    return (t.teams[b][col].fppg-t.teams[a][col].fppg)*(pos1?1:sort.dir);   // easiest matchups first
  });
  const n=t.ranked||t.codes.length;
  const heldWks=_laDvpHeld();
  const wk=heldWks.length ? heldWks[heldWks.length-1] : ((typeof completedWeeks==='function')?completedWeeks():0);
  const sample=winWeeks ? winWeeks.length : wk;
  const small = sample>0 && sample<=4
    ? `<div class="discrepancy-note">${TC_ICON("warning")} ${sample} game${sample===1?'':'s'} is a small sample — ${winWeeks?'one big day moves these ranks a long way.':'these ranks move a lot early in the season.'}</div>` : '';
  const span = !winWeeks ? `thru wk ${wk}`
    : (winWeeks.length===1 ? `wk ${winWeeks[0]} only`
      : (winWeeks[winWeeks.length-1]-winWeeks[0]+1===winWeeks.length ? `wks ${winWeeks[0]}–${winWeeks[winWeeks.length-1]}` : `wks ${winWeeks.join(', ')}`));
  const last4=_laDvpHeld().length>4 ? `<button class="pos-filter-btn la-dvp-last ${laDvpLastIsOn(4)?'active':''}" onclick="laDvpLast(4)" title="Only the four most recent weeks">Last 4 wks</button>` : '';
  const chips = ['ALL',...POS].map(p=>`<button class="pos-filter-btn ${((pos1||'ALL')===p)?'active':''}" onclick="laSetDvpPos('${p}')">${p}</button>`).join('');
  const posCols = pos1?[pos1]:POS;
  // League average per position, for the bar scale + the "vs avg" read.
  const avg={}; POS.forEach(p=>{ avg[p]=t.codes.reduce((a,c)=>a+(t.teams[c][p].games>0?t.teams[c][p].fppg:0),0)/Math.max(1,n); });
  const mx={}; POS.forEach(p=>{ mx[p]=Math.max(...t.codes.map(c=>t.teams[c][p].fppg))||1; });
  const header = `<tr><th class="la-dvp-th-team">${pos1==='DEF'?'OFFENSE':'DEFENSE'}</th>${posCols.map(p=>`<th onclick="laSetDvpSort('${p}')" class="la-dvp-th ${(!pos1&&sort.col===p)?'active':''}"${p==='DEF'?' title="Fantasy points opposing D/STs score against this team\'s offense"':''}>${p==='DEF'?'to D/ST':`vs ${p}`}${!pos1&&sort.col===p?(sort.dir<0?' ↓':' ↑'):''}</th>`).join('')}</tr>`;
  const nextOppOf=(code)=>{ const g=laGameInfo(code, laPlanWeek()); return g? (g.bye?'BYE':`${g.home===false?'@':'vs'} ${g.opp}`) : ''; };
  const rows = codes.map(c=>{
    const cells=posCols.map(p=>{
      const cell=t.teams[c][p]; const rk=t.ranks[c][p];
      if(!(cell.games>0)) return `<td class="la-dvp-cell la-dvp-nogame"><div class="la-dvp-val"><b>—</b></div><div class="la-dvp-vs">no game</div></td>`;
      const d=cell.fppg-avg[p];
      return `<td class="la-dvp-cell ${laQuartile(rk, n)}">
        <div class="la-dvp-val"><b>${cell.fppg.toFixed(1)}</b><span class="la-rk">#${rk}</span></div>
        <div class="la-dvp-barwrap"><div class="la-dvp-bar" style="width:${Math.max(3,100*cell.fppg/mx[p]).toFixed(0)}%"></div></div>
        <div class="la-dvp-vs">${d>=0?'+':'−'}${Math.abs(d).toFixed(1)} vs avg${cell.adjusted&&cell.raw!=null?` · raw ${cell.raw.toFixed(1)}`:''}</div></td>`;
    }).join('');
    const full=(typeof TEAM_NAMES!=='undefined'&&TEAM_NAMES&&TEAM_NAMES[c])||c;
    const tap=pos1 ? `laDvpPop('${c}','${pos1}','def')` : `openPlayerCard('${c}','DEF','${c}')`;
    const tip=pos1 ? `Who faces ${c}: ${pos1==='DEF'?'D/STs':pos1+'s'} from this week through the playoffs` : `${escHtml(String(full))} defense — season to date`;
    return `<tr><td class="la-dvp-team"><span class="la-dvp-open clickable-player" onclick="${tap}" title="${tip}"><img src="${NFL_LOGO(c)}" class="la-dvp-logo" loading="lazy" onerror="this.style.display='none'"></span><div><b class="la-dvp-open" onclick="${tap}" title="${tip}">${c}</b><span class="la-dvp-tsub">${escHtml(String(full).replace(/^.*\s/,''))}${nextOppOf(c)?` · next ${escHtml(nextOppOf(c))}`:''}</span></div></td>${cells}</tr>`;
  }).join('');
  return `${small}
    <div class="la-ins-bar"><span class="la-ins-lbl">FANTASY POINTS ALLOWED / GAME</span>
      ${laDvpModeToggle()}
      <div class="pos-filter">${chips}${last4}</div>${laDvpAdjToggleHTML()}
      <span class="la-ins-sub">your league's scoring · ${span} · #1 = easiest matchup (most points allowed)${adj?' · adjusted for the offenses each defense has faced':''}${t.dst?` · to D/ST = what opposing defenses score on this offense${adj?' (never adjusted)':''}`:''}${pos1?' · tap a team for the players who face it':''}</span></div>
    ${laDvpWeekCardHTML()}
    <div class="card card-flush"><div class="la-dvp-wrap">
      <table class="la-dvp-table ${pos1?'la-dvp-one':''}"><thead>${header}</thead><tbody>${rows}</tbody></table></div></div>
    <div class="la-note la-note-min">${(typeof tcInfoBtn==='function')?tcInfoBtn('ladvp','Reading this table'):''}${adj&&typeof tcInfoBtn==='function'?tcInfoBtn('ladvpadj','What the opponent adjustment does'):''}</div>`;
}

// ── Lineup (your team this week) ─────────────────────────────────────────────
// Injury designations that mean "will not play" — a zero for the week, whatever the pace.
const LA_OUT_STATUS = { Out:1, IR:1, PUP:1, Sus:1, Suspended:1, NA:1, DNR:1 };
function laWeekAvailability(p, wk){
  const sched=(typeof TC_INSEASON!=='undefined' && TC_INSEASON && TC_INSEASON.schedule)||null;
  const team=String(p.team||'').toUpperCase();
  // On a bye = the schedule knows the team and has no opponent that week. (No schedule, or
  // a team code it doesn't know → unknown, assume playing.)
  const bye = !!(sched && team && sched[team] && !sched[team][String(wk)]);
  const sp=(typeof sleeperPlayers!=='undefined' && sleeperPlayers && p.id) ? sleeperPlayers[p.id] : null;
  const st=sp && sp.injury_status ? String(sp.injury_status) : '';
  const out=!!(st && LA_OUT_STATUS[st]);
  return { bye, out, status: st };
}
// Recent form: fantasy points per game over the last 3 PLAYED weeks, scored under the
// league's own settings, straight from the sidecar's per-player weekly usage lines.
var _laFormMemo=null, _laFormSig='';
function laWeeklyFormMap(){
  const pw=(typeof TC_INSEASON!=='undefined'&&TC_INSEASON&&TC_INSEASON.player_weekly)||null;
  if(!pw) return null;
  const sig=`${TC_INSEASON.asof||''}~${buildPlayerScoringSig()}`;
  if(_laFormMemo && _laFormSig===sig) return _laFormMemo;
  const ci={}; (pw.cols||[]).forEach((c,i)=>ci[c]=i);
  const m=new Map();
  for(const g in pw.players){
    const pl=pw.players[g];
    const weeks=Object.keys(pl.w).map(Number).sort((a,b)=>a-b);
    if(!weeks.length) continue;
    const score=(r)=>calcFpts({pos:pl.p, receptions:r[ci['rec']]||0, receiving_yards:r[ci['rec_yd']]||0,
      receiving_tds:r[ci['rec_td']]||0, receiving_targets:r[ci['tgt']]||0,
      rushing_yards:r[ci['rush_yd']]||0, rushing_tds:r[ci['rush_td']]||0, rushing_attempts:r[ci['carry']]||0,
      passing_yards:r[ci['pass_yd']]||0, passing_tds:r[ci['pass_td']]||0, passing_attempts:r[ci['pass_att']]||0,
      interceptions_thrown:r[ci['pass_int']]||0, fumbles_lost:0,
      two_point_conversions:(r[ci['pass_2pt']]||0)+(r[ci['rush_2pt']]||0)+(r[ci['rec_2pt']]||0)});
    const last3=weeks.slice(-3);
    const f3=last3.reduce((a,w)=>a+score(pl.w[String(w)]||[]),0)/last3.length;
    const entry={f3, n3:last3.length, lastWk:weeks[weeks.length-1]};
    const pid=laPidFromGsis(g);
    if(pid) m.set(String(pid), entry);
    m.set(ecrNormName(pl.n||'')+'|'+(pl.p||''), entry);
  }
  _laFormMemo=m; _laFormSig=sig;
  return m;
}
// ── Sleeper's weekly projections: the informant ──────────────────────────────
// Our blend knows production; it does not know who is starting Sunday. Sleeper's weekly
// line does — an injured or benched player projects at zero there — and it carries a full
// stat line for every position, kickers and defenses included, with the opponent. Measured
// on week 2 of 2026 against the Fantasy Footballers' rankings (Spearman, top of each
// position): ours alone QB .76 / RB .92 / WR .72 / TE .55, Sleeper alone .83 / .93 / .90 /
// .87, and a 60/40 blend toward Sleeper .87 / .98 / .88 / .86 — the best RB figure and
// within a few hundredths of the best everywhere else. So: LA_WEEK_SLEEPER_W of the number
// is Sleeper's, and when Sleeper says "not playing" (under LA_WEEK_SLEEPER_GATE) while we
// still project a starter's day — a backup quarterback, a player who has not won the job —
// its call stands. K and D/ST take Sleeper's line outright, scored under the league's own
// table (tcSleeperPoints), since the weekly model has no matchup table for them.
const LA_WEEK_PROJ_POS = ['QB','RB','WR','TE','K','DEF'];
const LA_WEEK_PROJ_URL = (season, wk)=>`https://api.sleeper.com/projections/nfl/${season}/${(typeof SLEEPER_WEEK_PATH==='function')?SLEEPER_WEEK_PATH(wk):`${wk}?season_type=regular`}`+LA_WEEK_PROJ_POS.map(p=>`&position[]=${p}`).join('');
const LA_WEEK_PROJ_TTL = 30*60*1000;
const LA_WEEK_SLEEPER_W = 0.6;
const LA_WEEK_SLEEPER_GATE = 1.5;
var _laWp = { byWeek:{} };
function _laWpEntry(wk){
  const season=(typeof TC_SEASON!=='undefined' && TC_SEASON) ? TC_SEASON.year : null;
  if(!season || !wk) return null;
  const key=`${season}|${wk}`;
  return _laWp.byWeek[key] = _laWp.byWeek[key] || { rows:null, at:0, busy:false, fails:0, promise:null, season, wk };
}
// The week's rows ({pid → {stats, opp, team, pos}}) from the cache — and, unless told not
// to, a fetch kicked off when they are missing or (the current week) stale.
function laWeekProjFeed(wk, kick){
  const d=_laWpEntry(wk); if(!d) return null;
  const cur = (typeof laLeagueWeek==='function') && wk===laLeagueWeek();
  if(kick!==false && !d.busy && d.fails<3 && typeof sleeperFetch==='function'
     && (!d.rows || (cur && Date.now()-d.at>LA_WEEK_PROJ_TTL))){
    d.busy=true;
    d.promise = sleeperFetch(LA_WEEK_PROJ_URL(d.season, wk)).then(list=>{
      const rows={};
      (list||[]).forEach(r=>{ const pid=r.player_id||(r.player&&r.player.player_id); if(!pid || !r.stats) return;
        rows[String(pid)]={ stats:r.stats, opp:r.opponent||null, team:r.team||null, pos:(r.player&&r.player.position)||null }; });
      if(Object.keys(rows).length){ d.rows=rows; d.at=Date.now(); laWeekProjLanded(); }
      else d.fails++;
      return d.rows;
    }).catch(()=>{ d.fails++; return d.rows; }).finally(()=>{ d.busy=false; });
  }
  return d.rows;
}
// The same, as a promise (the Multi-League hub waits for it before pricing a league).
function laWeekProjLoad(wk){
  const rows=laWeekProjFeed(wk); const d=_laWpEntry(wk);
  return (d && d.promise) ? d.promise : Promise.resolve(rows);
}
function laWeekProjAt(wk){ const d=_laWpEntry(wk); return d ? d.at : 0; }
function laWeekProjLanded(){
  if(typeof laDvpPopRefresh==='function') laDvpPopRefresh();
  if(typeof _laInsRerender==='function') _laInsRerender();
  if(typeof renderRightSidebar==='function'){ try{ renderRightSidebar(); }catch(e){} }   // the Game Center's projected lines
  if(typeof _hubSnapMemo!=='undefined' && _hubSnapMemo) _hubSnapMemo.sig='';
  if(typeof renderWeekHub==='function') renderWeekHub();
}
// One player's projected row: by Sleeper id, or for a defense by its team code (Sleeper's
// id for a D/ST is the team abbreviation).
function laWeekProjRow(rows, p){
  if(!rows || !p) return null;
  const id = p.id!=null ? String(p.id) : '';
  return (id && rows[id]) || (p.pos==='DEF' ? rows[String(p.team||'').toUpperCase()] : null) || null;
}
// Points for a projected line: the league's own scoring table when one is synced, else the
// app's format (Sleeper's own half-PPR / PPR / standard totals).
function laWeekProjPts(row, scRaw){
  if(!row || !row.stats) return null;
  if(scRaw && typeof tcSleeperPoints==='function'){ const v=tcSleeperPoints(row.stats, scRaw); if(v!=null) return v; }
  const st=row.stats;
  const rec=(typeof scoringSettings!=='undefined' && scoringSettings) ? Number(scoringSettings.receptions||0) : 0.5;
  const k = rec>=1 ? 'pts_ppr' : rec>0 ? 'pts_half_ppr' : 'pts_std';
  return st[k]!=null ? +st[k] : (st.pts_half_ppr!=null ? +st.pts_half_ppr : null);
}
// Kickers and defenses as projection rows for the week's boards, from the feed (the
// projection list carries neither): {player_id, name, pos, team}.
function laWeekProjKdefRows(wk){
  const rows=laWeekProjFeed(wk, false); const out=[];
  if(!rows) return out;
  for(const pid in rows){
    const r=rows[pid]; if(r.pos!=='K' && r.pos!=='DEF') continue;
    if(r.pos==='DEF'){ const code=String(pid).toUpperCase(); out.push({player_id:code, name:`${(typeof teamDisplayName==='function')?teamDisplayName(code):code} D/ST`, pos:'DEF', team:code}); }
    else { const sp=(typeof sleeperPlayers!=='undefined' && sleeperPlayers) ? sleeperPlayers[pid] : null; if(!sp || !sp.name) continue; out.push({player_id:String(pid), name:sp.name, pos:'K', team:sp.team||r.team||''}); }
  }
  return out;
}
// ── The in-season blend, one rule for the week, the hub and the trade value ──────
// August's projection gives way to the season's evidence AS THE EVIDENCE GROWS: the
// in-season share (season-to-date + last three) ramps from nothing to LA_BLEND_RECENT_MAX
// over LA_BLEND_FULL_GP games. One bad week moves a WR1 a little, not off the top — three
// in a row move him a lot. At five games and beyond this is exactly the old 35/30/35 split.
// A player with no preseason projection at all (a role that did not exist in August) reads
// the season's evidence alone.
//
// Two ramps, one rule. THIS WEEK's projection and the waiver wire ramp linearly (one game
// gives 13%): a role change — the back who just took the backfield — is visible in one
// game's usage and belongs on the wire now. A player's rest-of-season VALUE (the trade
// calculator, the redraft lens) ramps on the square (one game 2.6%, two 10%, three 23%):
// one opener is noise against seventeen weeks, and a linear ramp was enough to price
// Jonathan Taylor over Ja'Marr Chase after week 1. Dynasty and keeper leagues never read
// this at all — they price on the market chart (see laValMode).
const LA_BLEND_FULL_GP = 5, LA_BLEND_RECENT_MAX = 0.65, LA_BLEND_VALUE_POW = 2;
function laInSeasonBlend(base, seas, rec3, gp, pow){
  if(seas==null || !(gp>0)) return base||0;
  const recent = (rec3!=null && gp>=2) ? (0.30/0.65)*seas + (0.35/0.65)*rec3 : seas;
  if(!(base>0)) return recent;
  const w = LA_BLEND_RECENT_MAX*Math.pow(Math.min(1, gp/LA_BLEND_FULL_GP), pow||1);
  return (1-w)*base + w*recent;
}
// Weekly projection = OUR blend, not a flat season-projection ÷ 17:
//   35% season projection rate + 30% season-to-date FPPG + 35% last-3-weeks FPPG,
// then the opponent's defense-vs-position multiplier (±10%). A back who took over the
// backfield two weeks ago projects like the starter he now is (the old formula gave
// Kimani Vidal 0.15 the week he scored 17), and a faded role fades the number.
// Then Sleeper's weekly line (above): 60% of the answer, and the whole answer when it says
// he is not playing; kickers and defenses take it outright.
function laAdjWeekProj(p, wk, pm, dvp){
  // An earlier season: what Sleeper projected for him THAT week, under the league's scoring —
  // this season's model, schedule and injury report say nothing about it.
  const hs=(typeof laHistoricalSeason==='function') ? laHistoricalSeason() : null;
  if(hs){
    const r=laPastWeekRow(hs, wk, p);
    const scRaw=(typeof leagueSnapshot!=='undefined' && leagueSnapshot && leagueSnapshot.scoringRaw) || null;
    const slp=(r && r.proj) ? laWeekProjPts({stats:r.proj}, scRaw) : null;
    const g=(r && r.team) ? laPastGame(hs, r.team, wk) : null;
    const v=slp||0;
    return {adj:v, base:v, baseRate:v, seas:null, rec3:null, defMult:1, opp:(g&&g.opp)||(r&&r.opp)||null, slp, src:'past',
      past:true, team:r?r.team:null, loaded:!!laPastWeekRows(hs, wk), bye:!!(g&&g.bye), out:false, status:''};
  }
  const paceE=(typeof paceForPlayer==='function')?paceForPlayer(p.name,p.pos,p.id):null;
  const projG=(paceE && paceE.projGames>0)?paceE.projGames:17;
  const base=(pm.get(ecrNormName(p.name)+'|'+p.pos)||0)/projG;
  const avail=laWeekAvailability(p, wk);
  const zero={adj:0, base, baseRate:base, seas:null, rec3:null, defMult:1, opp:null, bye:avail.bye, out:avail.out, status:avail.status};
  // Bye week / ruled out: zero, so the optimizer never "starts" a player who cannot score.
  if(avail.bye || avail.out) return zero;
  const wp=laWeekProjRow(laWeekProjFeed(wk), p);
  const scRaw=(typeof leagueSnapshot!=='undefined' && leagueSnapshot && leagueSnapshot.scoringRaw) || null;
  const slp=wp ? laWeekProjPts(wp, scRaw) : null;
  if((p.pos==='K' || p.pos==='DEF') && slp!=null)
    return {adj:slp, base:slp, baseRate:slp, seas:null, rec3:null, defMult:1, opp:wp.opp||null, slp, src:'sleeper', bye:false, out:false, status:avail.status};
  const pace=(typeof paceForPlayer==='function')?paceForPlayer(p.name,p.pos,p.id):null;
  const gp=pace?pace.gp:0;
  const seas=(pace && gp>0)?pace.act/gp:null;
  const form=laWeeklyFormMap();
  const fe=form ? (form.get(String(p.id||''))||form.get(ecrNormName(p.name)+'|'+p.pos)) : null;
  const rec3=fe?fe.f3:null;
  if(!(base>0) && seas==null && rec3==null) return zero;
  let exp=laInSeasonBlend(base, seas, rec3, gp);
  let defMult=1, opp=null;
  const sched=(typeof TC_INSEASON!=='undefined' && TC_INSEASON && TC_INSEASON.schedule)||null;
  if(dvp && sched && p.team && sched[p.team]) opp=sched[p.team][String(wk)]||null;
  if(dvp && opp && dvp.ranks[opp] && dvp.ranks[opp][p.pos]){
    // rank 1 (most generous / easiest) → 1.10, last (stingiest) → 0.90, linear between.
    const r=dvp.ranks[opp][p.pos], n=dvp.codes.length||32;
    defMult=1.10 - 0.20*((r-1)/Math.max(1,n-1));
  }
  let adj=exp*defMult, src='blend';
  if(slp!=null){
    if(slp<LA_WEEK_SLEEPER_GATE && adj>3){ adj=slp; src='sleeper-gate'; }   // not playing / not starting: their call
    else adj=(1-LA_WEEK_SLEEPER_W)*adj + LA_WEEK_SLEEPER_W*slp;
  }
  return {adj, base, baseRate:base, seas, rec3, defMult, opp: opp||(wp&&wp.opp)||null, slp, src,
    thin: gp>0 && gp<3};
}
// ── Waivers, ranked for THIS WEEK ───────────────────────────────────────────
// The Waivers tab's season lens answers "who is worth rostering"; this lens
// answers the in-season question that actually recurs — "who do I add to start
// THIS week" — by pricing the unrostered pool with the same week-adjusted
// projection the Lineup pane trusts (base/season/last-3 blend × defense-vs-
// position), and flagging anyone who would beat the weakest starter he could
// displace in YOUR optimal lineup. Skill positions only: the weekly model has
// no defensive matchup table for K/DEF, and pretending otherwise would just be
// the season lens with extra steps.
function laWeekPickupsHTML(s){
  const wk=laPlanWeek();
  const pm=laProjMap();
  const dvp=laDvpTable();
  if(!dvp) _laSidecarKick();
  const rostered=new Set();
  s.teamList.forEach(t=>t.players.forEach(p=>rostered.add(ecrNormName(p.name))));
  const posF=laState.baPos||'ALL';
  let pool=[];
  try{ pool=buildProjectionList()||[]; }catch(e){}
  const kdef=(typeof laWeekProjKdefRows==='function')?laWeekProjKdefRows(wk):[];
  const scored=pool.concat(kdef)
    .filter(p=>['QB','RB','WR','TE','K','DEF'].includes(p.pos)
      && !rostered.has(ecrNormName(p.name)) && !(p.pos==='DEF' && rostered.has(ecrNormName(p.team||'')))
      && (posF==='ALL'||p.pos===posF))
    .map(p=>({ p, a: laAdjWeekProj({id:p.player_id, name:p.name, pos:p.pos, team:p.team}, wk, pm, dvp) }))
    .filter(x=>x.a.adj>0 && !x.a.bye && !x.a.out)
    .sort((x,y)=>y.a.adj-x.a.adj).slice(0,40);
  // Your lineup's floor at each position: what a pickup would have to beat to
  // actually PLAY rather than sit on your bench.
  const my=_laMyTeamRow(s);
  let floorOf=()=>null;
  if(my){
    const mine=(my.players||[]).filter(p=>p&&p.pos)
      .map(p=>Object.assign({},p,{_a:laAdjWeekProj(p,wk,pm,dvp)}))
      .sort((a,b)=>b._a.adj-a._a.adj);
    const filled=laFillStarters(mine, s.rosterPositions);
    floorOf=(pos)=>{
      const elig=filled.filter(f=>f.player &&
        (f.slot===pos || (FLEX_ELIGIBLE[f.slot]||[]).includes(pos)));
      return elig.length ? Math.min(...elig.map(f=>f.player._a.adj)) : null;
    };
  }
  const chips=['ALL','QB','RB','WR','TE','K','DEF'].map(x=>
    `<button class="format-btn ${posF===x?'active':''}" onclick="laState.baPos='${x}';renderLeagueAnalyzer()">${x}</button>`).join('');
  if(!scored.length)
    return `<div class="la-lens"><span class="la-lens-lbl">Position:</span>${chips}</div>
      <div class="la-note">Nobody unrostered projects for week ${wk}${posF!=='ALL'?` at ${posF}`:''}.</div>`;
  // A FAAB league prices every row with the wire's bid (the chop market in a Chopped league).
  const bids=(typeof laWireBidMap==='function')?laWireBidMap(s):null;
  const hasBids=!!(bids && bids.size);
  const rows=scored.map((x,i)=>{
    const {p,a}=x;
    const fl=floorOf(p.pos);
    const startable=(fl!=null && a.adj>fl+0.05);
    const pr={id:p.player_id, name:p.name, pos:p.pos, team:p.team};
    return `<div class="la-ba-row ${startable?'la-ba-startable':''}">
      <span class="la-ba-rk">${i+1}</span>
      <span class="rt-slot ${slotClass(p.pos)}">${p.pos}</span>
      <span class="clickable-player" onclick="${pcardOnclick(p.player_id||p.name,p.pos,p.team||'')}">${laPlayerImg(pr)}</span>
      <span class="la-ba-name clickable-player" onclick="${pcardOnclick(p.player_id||p.name,p.pos,p.team||'')}">${escHtml(p.name)}
        ${startable?`<span class="la-lh-flag la-lh-start" title="Projects ${(a.adj-fl).toFixed(1)} above the weakest starter he could displace in your optimal lineup">STARTS +${(a.adj-fl).toFixed(1)}</span>`:''}</span>
      <span class="la-ba-game">${laGameLineHTML(pr, wk, dvp)||'<span class="la-gm la-gm-none">—</span>'}</span>
      ${hasBids?`<span class="la-ba-bid">${laWireBidChip(bids, p.name, p.pos)||'<span class="la-ba-nobid">–</span>'}</span>`:''}
      <span class="la-ba-fpts"><b title="${escAttr(`${a.adj.toFixed(1)} = projection blend${a.defMult!==1?` × ${a.defMult.toFixed(2)} matchup`:''}`)}">${a.adj.toFixed(1)}</b></span>
    </div>`;
  }).join('');
  return `<div class="la-lens"><span class="la-lens-lbl">Position:</span>${chips}</div>
    <div class="la-ba la-ba-week">
      <div class="la-ba-row la-ba-head"><span class="la-ba-rk">#</span><span class="rt-slot" style="visibility:hidden">POS</span>
        <span class="la-ba-name">PLAYER</span><span class="la-ba-game">WEEK ${wk}</span>
        ${hasBids?`<span class="la-ba-bid" title="The wire's price: the bid the Lineup pane would put on him">BID</span>`:''}
        <span class="la-ba-fpts" title="Week-adjusted projection: our blend (35% preseason + 30% season FPPG + 35% last-3, × defense-vs-position) at 40% and Sleeper's weekly line at 60%; Sleeper's call stands when it has him not playing">WK PROJ</span></div>
      ${rows}
    </div>
    <div class="la-note la-note-min">${dvp?'':'matchup adjustment pending — defensive splits still loading · '}rostered players in this league are excluded · K and D/ST are Sleeper's weekly line under this league's scoring</div>`;
}

function laToggleLhShowAll(){ laState.lhShowAll=!laState.lhShowAll; laRerenderKeepScroll(); }
function laLineupView(s){
  const my=_laMyTeamRow(s);
  if(!my) return `<div class="card la-ins-empty"><div class="empty-body">No roster found in this snapshot.</div></div>`;
  // …then the wire: each ADD names the DROP it beats, in the same rows.
  return _laLineupPaneHTML(s, my) + ((typeof laWaiverSectionHTML==='function') ? laWaiverSectionHTML(s) : '');
}
function _laLineupPaneHTML(s, my){
  const wk=laPlanWeek();
  const pm=laProjMap();
  const dvp=laDvpTable();
  if(!dvp) _laSidecarKick();   // adjustments improve when it lands; render now regardless
  // BAFL: every row prints the projected stat line, the hero the projected category totals.
  const bafl=(typeof laBaflActive==='function')&&laBaflActive();
  if(bafl && typeof laBaflWeekData==='function') laBaflWeekData(wk);
  const meta=_laRosterMeta(s);
  const pool=(my.players||[]).filter(p=>p&&p.pos&&['QB','RB','WR','TE','K','DEF'].includes(p.pos));
  const scored=pool.map(p=>{ const a=laAdjWeekProj(p,wk,pm,dvp); return Object.assign({},p,{_a:a}); })
    .sort((a,b)=>b._a.adj-a._a.adj);
  const optimal=laFillStarters(scored, s.rosterPositions);
  // Current lineup: the week's matchup row carries the set starters.
  const mu=_laMu.byWeek[wk];
  if(!mu) laFetchMatchups(wk);
  const myRow=mu && mu.rows.find(r=>r.roster_id===my.rosterId);
  const currentSet=new Set((myRow&&myRow.starters||[]).filter(pid=>pid&&pid!=='0'));
  const optimalSet=new Set(optimal.filter(f=>f.player).map(f=>f.player.id));
  const haveCurrent=currentSet.size>0;
  const slotLabels=laSlotLabels(s.rosterPositions);
  const projTotal=optimal.reduce((a,f)=>a+(f.player?f.player._a.adj:0),0);
  // Only compare against the set lineup when every set starter is on the snapshot roster —
  // a starter who has since been dropped would read as a 0 and inflate the "gain".
  const allKnown = haveCurrent && [...currentSet].every(pid=>scored.some(p=>p.id===pid));
  const curTotal=allKnown ? scored.filter(p=>currentSet.has(p.id)).reduce((a,p)=>a+p._a.adj,0) : null;
  const gain = curTotal!=null ? projTotal-curTotal : 0;
  const paceTag=(p)=>{ const e=(typeof paceForPlayer==='function')?paceForPlayer(p.name,p.pos,p.id):null;
    if(!e||!(e.base>0)||!(e.gp>0)) return ''; return `<span class="pace-chip ${e.cls}" title="17-game pace ${e.pace17.toFixed(0)} vs proj ${e.base.toFixed(0)}">${e.cls==='pace-thin'?'':(e.delta>=0?'▲':'▼')}${e.pct>=0?'+':'−'}${Math.round(Math.abs(e.pct)*100)}%</span>`; };
  const playerRow=(p, slotLbl, kind)=>{
    const a=p._a;
    const inCur=currentSet.has(p.id);
    const swap = kind==='start' && haveCurrent && !inCur && !a.bye && !a.out && a.adj>0;
    const flags=[];
    if(a.bye) flags.push('<span class="la-lh-flag la-lh-sit" title="On a bye this week">BYE</span>');
    else if(a.out) flags.push(`<span class="la-lh-flag la-lh-sit" title="Sleeper injury status: ${escAttr(a.status)}">${escHtml(String(a.status).toUpperCase())}</span>`);
    if(swap) flags.push('<span class="la-lh-flag la-lh-start">START</span>');
    if(kind==='sit') flags.push('<span class="la-lh-flag la-lh-sit">SIT?</span>');
    if(a.thin) flags.push('<span class="la-lh-flag la-lh-thin" title="Fewer than 3 games of live data behind the pace adjustment">THIN</span>');
    const slotKey=String(slotLbl||'').replace(/[^A-Z]/g,'')||'BN';
    return `<div class="la-tm-row ${swap?'la-lh-swap':''} ${kind==='sit'?'la-lh-sitrow':''} ${kind==='bench'?'la-lh-benchrow':''}">
      <span class="la-slot la-slot-${slotKey}">${escHtml(slotLbl||'BN')}</span>
      <span class="clickable-player la-tm-hs" onclick="${pcardOnclick(p.id||p.name,p.pos,p.team||'')}">${laPlayerImg(p,'la-tm-hsimg')}</span>
      <div class="la-tm-main">
        <div class="la-tm-l1">${laNameHTML(p,'la-tm-nm')} <span class="la-tm-pos la-pos-${_laPosOf(p)}">${_laPosOf(p)}</span><span class="la-tm-team">· ${escHtml(p.team||'FA')}</span>${paceTag(p)}</div>
        <div class="la-tm-l2">${laGameLineHTML(p, wk, dvp)||'<span class="la-gm la-gm-none">schedule pending</span>'}</div>
        ${flags.length?`<div class="la-tm-l3">${flags.join('')}</div>`:''}
      </div>
      ${bafl ? `<div class="la-tm-proj la-bafl-proj">${laBaflLinesHTML(p, wk, a, {projOnly: !(laGameStarted(p.team,wk)===true)})}</div>` : `<div class="la-tm-proj"><b title="${escAttr(`${a.adj.toFixed(1)} = blend of the preseason projection (${(a.baseRate||0).toFixed(1)}/gm)${a.seas!=null?`, season ${a.seas.toFixed(1)} FPPG`:''}${a.rec3!=null?`, last 3 wks ${a.rec3.toFixed(1)} FPPG`:''}${a.defMult!==1?` × ${a.defMult.toFixed(2)} matchup`:''}`)}">${a.bye||a.out?'0.0':a.adj.toFixed(1)}</b>${(a.baseRate>0&&Math.abs(a.adj-a.baseRate)>0.05&&!a.bye&&!a.out)?`<span class="la-lh-base">proj ${a.baseRate.toFixed(1)}</span>`:''}</div>`}
    </div>`;
  };
  const rows=optimal.map((f,i)=>{
    const lbl=slotLabels[i]||f.slot;
    if(!f.player) return `<div class="la-tm-row la-lh-empty-slot"><span class="la-slot">${escHtml(lbl)}</span><span class="la-tm-main">— no eligible player —</span></div>`;
    return playerRow(f.player, lbl, 'start');
  }).join('');
  const sits=haveCurrent ? scored.filter(p=>currentSet.has(p.id)&&!optimalSet.has(p.id)) : [];
  const sitRows=sits.map(p=>playerRow(p,'—','sit')).join('');
  const benchList=scored.filter(p=>!optimalSet.has(p.id)&&!sits.includes(p));
  const bench=laState.lhShowAll ? benchList.map(p=>playerRow(p,'BN','bench')).join('') : '';
  const notes=[];
  if(bafl) notes.push('stat lines: Sleeper\'s week projection per player, live once his game is on (board per-game rates until it loads) · lineup picked on the BAFL category lens');
  else notes.push('proj: 35% season projection + 30% season FPPG + 35% last-3-weeks FPPG');
  notes.push(dvp?'matchup: opponent defense-vs-position (±10%)':'matchup adjustment off — defensive splits not loaded yet');
  if(!haveCurrent) notes.push(s.provider==='espn'?'ESPN league: optimal lineup only (no live starters feed)':'your set starters load with the week’s matchups');
  const g=laGameInfo(null, wk);
  return `
    <div class="card la-tm-hero">
      <div class="la-tm-herorow">${laTeamAvatar(my,'la-mu-av')}<div class="la-mu-id"><b class="la-mu-tname">${escHtml(my.teamName||'My team')}</b><span class="la-mu-sub">${laOwnerHandle(my)} · ${my.wins!=null?my.wins:'–'}-${my.losses!=null?my.losses:'–'}</span></div>
        ${bafl
          ? `<div class="la-tm-herototal"><span class="la-mu-projsm">week ${wk} · projected categories</span>${curTotal!=null&&gain>0.05?`<span class="la-tm-gain">swaps below improve the lineup</span>`:curTotal!=null?`<span class="la-tm-gain la-tm-gain-ok">lineup is set optimally</span>`:''}</div>`
          : `<div class="la-tm-herototal"><span class="la-mu-projsm">week ${wk} projected</span><b>${projTotal.toFixed(1)}</b>${curTotal!=null&&gain>0.05?`<span class="la-tm-gain">+${gain.toFixed(1)} with the swaps below</span>`:curTotal!=null?`<span class="la-tm-gain la-tm-gain-ok">lineup is set optimally</span>`:''}</div>`}</div>
      ${bafl ? laBaflLineupSummaryHTML(optimal.map(f=>f.player), wk) : ''}
    </div>
    <div class="la-ins-bar"><span class="la-ins-lbl">OPTIMAL LINEUP · WEEK ${wk}</span>
      <span class="la-ins-sub">${haveCurrent?'highlighted rows = start over your current lineup':'projection-driven, adjusted for matchup and recent form'}</span>${(typeof tcLiveFreshHTML==='function')?tcLiveFreshHTML():''}
      <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="laToggleLhShowAll()">${laState.lhShowAll?'Hide bench':`Show bench (${benchList.length})`}</button></div>
    <div class="card la-tm-card">${rows}${sitRows?`<div class="la-tm-sep">currently starting · not in the optimal lineup</div>${sitRows}`:''}${bench?`<div class="la-tm-sep">bench</div>${bench}`:''}</div>
    <div class="la-note">${notes.join(' · ')} · tap a name for the player card</div>`;
}

// ── Trends: pace vs baseline, regression candidates, weekly trending ─────────
var _laSidecarState='cold';
function _laSidecarKick(){
  // 'ready' is only believable while the payload is actually in memory — the week-advance
  // recheck (and seed reloads) null TC_INSEASON without touching this flag.
  if(_laSidecarState==='ready' && !(typeof TC_INSEASON!=='undefined' && TC_INSEASON)) _laSidecarState='cold';
  if(_laSidecarState==='ready'||_laSidecarState==='loading') return _laSidecarState;
  if(typeof ensureInseasonSidecar!=='function'){ _laSidecarState='error'; return _laSidecarState; }
  _laSidecarState='loading';
  ensureInseasonSidecar().then(ok=>{ _laSidecarState=ok?'ready':'error'; if(ok) _laInsRerender(); });
  return _laSidecarState;
}
function laSetTrndScope(sc){ laState.trndScope=sc; laRerenderKeepScroll(); }
function laSetTrndTab(t){ laState.trndTab=t; laRerenderKeepScroll(); }
// ── The Trends lenses' week filter ───────────────────────────────────────────
// The same league-wide window the Defenses lens (and Rankings) use, read through the shared
// store every render so the padlock's pinned window is honoured. A window redefines a
// board's comparison as the chosen weeks against the rest of the season OUTSIDE them — not
// against the whole season, which would count the window twice. laDvpWeeks() is the window
// (null = none set); the weeks are already cut to the ones the sidecar holds.
var _laTrndDrag=null;
// "wks 1–10, 17" / "wk 5": consecutive weeks collapse to a range, gaps stay as commas.
function _laWeeksLabel(ws, word){
  const w=(ws||[]).map(Number).filter(n=>n>0).sort((a,b)=>a-b);
  if(!w.length) return '';
  const runs=[]; let a=w[0], b=w[0];
  for(let i=1;i<w.length;i++){ if(w[i]===b+1){ b=w[i]; continue; } runs.push([a,b]); a=b=w[i]; }
  runs.push([a,b]);
  const txt=runs.map(([x,y])=>x===y?`${x}`:`${x}–${y}`).join(', ');
  const one=w.length===1;
  const noun=word ? (one ? word.replace(/s$/,'') : word) : (one ? 'wk' : 'wks');
  return `${noun} ${txt}`;
}
function laTrndWeekCardHTML(){
  const held=_laDvpHeld(); if(!held.length || typeof weekRangeCardHTML!=='function') return '';
  const key=ADV_LEAGUE_RANGE_KEY, s=_laDvpSeason();
  const [lo,hi]=getSharedWeekRange(key, s);
  const maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(s) : 18;
  const played=held[held.length-1];
  const rail=(typeof renderWeekNumberRail==='function') ? renderWeekNumberRail('wr-week-adv', {pickTeam:key, season:s}) : '';
  return `<div class="la-trnd-weeks">${weekRangeCardHTML({
    team:key, season:s, lo, hi, maxWk, played, league:true, active:!!laDvpWeeks(), idPrefix:'tr-wr',
    onDrag:(which)=>`laTrndWeekDrag('${which}',this.value)`, onCommit:'laTrndWeekCommit()', onReset:'laTrndWeekReset()', rail,
  })}</div>`;
}
function laTrndWeekDrag(which, val){
  const key=ADV_LEAGUE_RANGE_KEY, s=_laDvpSeason(), held=_laDvpHeld();
  const played=held[held.length-1]||18, maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(s) : 18;
  const cur=_laTrndDrag || getSharedWeekRange(key, s);
  let lo=Math.min(cur[0], played), hi=Math.min(cur[1], played);
  const n=Math.max(1, Math.min(played, parseInt(val,10)||1));
  if(which==='lo') lo=Math.min(n, hi); else hi=Math.max(n, lo);
  _laTrndDrag=[lo,hi];
  if(typeof document==='undefined') return;
  const loEl=document.getElementById(`tr-wr-lo-${key}`); if(loEl) loEl.textContent=lo;
  const hiEl=document.getElementById(`tr-wr-hi-${key}`); if(hiEl) hiEl.textContent=hi;
  const fill=document.getElementById(`tr-wr-fill-${key}`), span=Math.max(1, maxWk-1);
  if(fill){ fill.style.left=((lo-1)/span*100)+'%'; fill.style.right=((maxWk-hi)/span*100)+'%'; }
}
function laTrndWeekCommit(){ const n=_laTrndDrag || getSharedWeekRange(ADV_LEAGUE_RANGE_KEY, _laDvpSeason()); _laTrndDrag=null; _laDvpSetRange(n[0], n[1]); }
function laTrndWeekReset(){ _laTrndDrag=null; _laDvpSetRange(1, 18); }
// A board the window cannot reach says so when one is set, so the reader is not left
// wondering why the slider did nothing.
function _laTrndNoWindowNote(win, why){
  if(!win) return '';
  return `<div class="la-note la-note-min la-trnd-nowin">The week slider (${_laWeeksLabel(win, 'weeks')}) does not apply to this board: ${why}</div>`;
}
// Names rostered in this league, for the scope filters.
function _laLeagueNameSet(s){
  const set=new Set();
  (s.teamList||[]).forEach(t=>(t.players||[]).forEach(p=>set.add(ecrNormName(p.name)+'|'+p.pos)));
  return set;
}
// Minimum kickoff-baseline (season fantasy points) for the pace board.
const LA_TRND_MIN_BASE = 60;
// Proper display name: the sidecar's weekly lines carry lowercased roster names — prefer the
// Sleeper DB's real name, fall back to title case, never print "jaxon smithnjigba".
function _laDisplayName(p, pid){
  const sp=(pid && typeof sleeperPlayers!=='undefined' && sleeperPlayers) ? sleeperPlayers[pid] : null;
  if(sp && sp.name) return sp.name;
  return String(p.name||'').replace(/\b[a-z]/g, c=>c.toUpperCase());
}
// One trend row, Sleeper-style: rank · headshot · name over a pos–team sub-line · one big
// right-aligned value (with a small caption). Everything else rides in the sub-line.
function _laTrendRow(p, detail, verdict, cls, rank){
  const pid=p.id||p.pid||laPidFromName(p.name,p.pos);
  const pp={id:pid, name:_laDisplayName(p,pid), pos:p.pos, team:p.team};
  const inj=(typeof tcInjuryTag==='function')?tcInjuryTag(pid):'';
  // The on-your-roster ★ rides the NAME line, never the verdict column — boards append it
  // to the verdict string for convenience, so lift it out here to keep the numbers aligned.
  verdict=String(verdict||'');
  let star='', bid='';
  const sm=verdict.match(/<span class="la-trnd-mine"[^>]*>[^<]*<\/span>/);
  if(sm){ star=sm[0]; verdict=verdict.replace(sm[0],''); }
  // The wire's bid chip rides the sub-line too (the verdict column keeps its one number).
  const bm=verdict.match(/<span class="la-wv-bid la-trnd-bid[^>]*>.*?<\/span>/);
  if(bm){ bid=bm[0]; verdict=verdict.replace(bm[0],''); }
  return `<div class="la-trnd-row ${cls||''}">
    ${rank?`<span class="la-trnd-rank">${rank}</span>`:''}
    <span class="clickable-player la-trnd-hs" onclick="${pcardOnclick(pid||pp.name,p.pos,p.team||'')}">${laPlayerImg(pp,'la-trnd-hsimg')}</span>
    <div class="la-trnd-main"><span class="la-trnd-nmline">${laNameHTML(pp,'la-trnd-name')}${star}${inj}</span><div class="la-trnd-sub"><span class="la-pos-${_laPosOf(p)}">${_laPosOf(p)}</span> · ${escHtml(p.team||'FA')}${detail?` · ${detail}`:''}${bid?` ${bid}`:''}</div></div>
    <div class="la-trnd-verdict">${verdict}</div></div>`;
}
// Team-row variant: logo + full team name, same right-hand verdict.
function _laTeamRow(code, detail, verdict, cls, rank){
  const nm=(typeof teamDisplayName==='function')?teamDisplayName(code):code;
  return `<div class="la-trnd-row ${cls||''}">
    ${rank?`<span class="la-trnd-rank">${rank}</span>`:''}
    <span class="la-trnd-hs"><img src="${NFL_LOGO(code)}" class="la-trnd-hsimg la-trnd-logo" loading="lazy" decoding="async" onerror="this.style.display='none'"></span>
    <div class="la-trnd-main"><span class="la-nm la-trnd-name">${escHtml(nm)}</span><div class="la-trnd-sub">${detail||''}</div></div>
    <div class="la-trnd-verdict">${verdict}</div></div>`;
}
// Sleeper-style verdict block: one big colored number, one quiet caption under it.
function _laVerdict(big, cap, cls){
  return `<div class="la-trnd-bigwrap"><b class="la-trnd-big ${cls||''}">${big}</b>${cap?`<span class="la-trnd-cap">${cap}</span>`:''}</div>`;
}
// Scope filter: whose players a board shows. 'waiver' = unrostered in THIS league.
function _laScopeKeeps(scope, mySet, lgSet){
  return (name,pos)=>{
    const k=ecrNormName(name)+'|'+pos;
    if(scope==='myteam')   return mySet.has(k);
    if(scope==='rostered') return lgSet.has(k);
    if(scope==='waiver')   return !lgSet.has(k);
    return true;   // league
  };
}
// Sidecar per-player summaries the Usage/Regression/Trending boards share. `win` (an array
// of weeks) cuts every sum to the weeks in it — a player's `weeks` are then only the weeks
// he has a row for inside the window, so his totals are the window's totals.
function _laUsagePlayers(win){
  const pw=(typeof TC_INSEASON!=='undefined'&&TC_INSEASON&&TC_INSEASON.player_weekly)||null;
  if(!pw) return null;
  const ci={}; (pw.cols||[]).forEach((c,i)=>ci[c]=i);
  const winSet=Array.isArray(win) ? new Set(win.map(Number)) : null;
  const players=Object.keys(pw.players).map(g=>{
    const p=pw.players[g]; const weeks=Object.keys(p.w).map(Number).filter(w=>!winSet || winSet.has(w)).sort((a,b)=>a-b);
    const sum=(c,set)=> (set||weeks).reduce((a,w)=>a+((p.w[String(w)]||[])[ci[c]]||0),0);
    const last3=weeks.slice(-3);
    const shareOf=(set)=>{ let tg=0,tt=0; (set||weeks).forEach(w=>{ const r=p.w[String(w)]||[]; tg+=r[ci['tgt']]||0; tt+=r[ci['team_tgt']]||0; }); return tt?100*tg/tt:0; };
    return {g, id:laPidFromGsis(g), name:p.n, pos:p.p, team:p.t, weeks, last3,
      tgt:sum('tgt'), rec_td:sum('rec_td'), carry:sum('carry'), rush_td:sum('rush_td'),
      compTgt:sum('comp_tgt'), garbageTgt:sum('garbage_tgt'),
      compCarry:sum('comp_carry'), garbageCarry:sum('garbage_carry'),
      tgt3:sum('tgt',last3), carry3:sum('carry',last3),
      share:shareOf(), share3:shareOf(last3), gp:weeks.length, gp3:last3.length};
  });
  return {players, ci, pw};
}
function laTrendsView(s){
  const wk=(typeof completedWeeks==='function')?completedWeeks():0;
  const scope=laState.trndScope||'rostered';
  const tab=laState.trndTab||'trending';
  const my=_laMyTeamRow(s);
  const mySet=new Set(((my&&my.players)||[]).map(p=>ecrNormName(p.name)+'|'+p.pos));
  const lgSet=_laLeagueNameSet(s);
  const keeps=_laScopeKeeps(scope, mySet, lgSet);
  // A FAAB league tags every unrostered player with the bid the wire would price him at
  // (the chop market in a Chopped league) — the Waivers scope is the waiver wire, valued.
  const wres=(typeof hubSnapshotResult==='function') ? hubSnapshotResult(s) : null;
  const wireMap=new Map();
  if(wres && wres.faab && Array.isArray(wres.faab.wire)) wres.faab.wire.forEach(r=>wireMap.set(ecrNormName(r.name)+'|'+r.pos, r));
  const bidTag=(name,pos)=>{ const r=wireMap.get(ecrNormName(name)+'|'+pos); return r ? hubBidChipHTML(r.faab, wres, r.pos, 'la-wv-bid la-trnd-bid') : ''; };
  const mineMark=(name,pos)=> (mySet.has(ecrNormName(name)+'|'+pos) ? '<span class="la-trnd-mine" title="on your roster">★</span>' : '') + bidTag(name,pos);
  const tabs=[['trending','Trending'],['pace','Pace'],['usage','Usage'],['snaps','Snaps'],['regression','TDs'],['teams','Teams'],['ros','ROS']]
    .map(([k,l])=>`<button class="pane-tab ${tab===k?'active':''}" onclick="laSetTrndTab('${k}')">${l}</button>`).join('');
  const scopes=(tab==='teams')?'':`<div class="pos-filter la-trnd-scope">${[['rostered','Rostered'],['myteam','My Team'],['waiver','Waivers'],['league','League']]
    .map(([k,l])=>`<button class="pos-filter-btn ${scope===k?'active':''}" onclick="laSetTrndScope('${k}')">${l}</button>`).join('')}</div>`;
  const bar=`<div class="la-trnd-bar"><div class="la-pane-tabs la-trnd-tabs">${tabs}</div>
    ${scopes?`<div class="la-trnd-scoperow"><span class="tc-label">Scope</span>${scopes}</div>`:''}</div>`;
  // The shared week window (null = none set). The boards that compare a stretch against the
  // season take it — Trending, Usage, Snaps, Teams — and show the card; Pace, TDs and ROS
  // read season aggregates (or look forward) and only say so when a window is set.
  const win=(typeof laDvpWeeks==='function') ? laDvpWeeks() : null;
  const windowedTab=/^(trending|usage|snaps|teams)$/.test(tab);
  const weekCard=windowedTab ? laTrndWeekCardHTML() : '';
  const winLbl=win ? _laWeeksLabel(win) : '';
  const two=(title,sub,upLbl,upRows,dnLbl,dnRows)=>`
    <div class="la-ins-bar la-trnd-barhd"><span class="la-ins-lbl la-trnd-lbl">${title}</span><span class="la-ins-sub">${sub}</span></div>
    <div class="card la-trnd-card"><div class="la-trnd-cols">
      <div><div class="la-trnd-h la-trnd-up">${upLbl}</div>${upRows||'<div class="la-ins-sub">nobody in this scope yet</div>'}</div>
      <div><div class="la-trnd-h la-trnd-dn">${dnLbl}</div>${dnRows||'<div class="la-ins-sub">nobody in this scope yet</div>'}</div>
    </div></div>`;
  const needSidecar=()=>{
    const st=_laSidecarKick();
    return `<div class="card la-ins-empty"><div class="empty-body">${st==='loading'?'Loading weekly usage…':'Weekly usage needs the in-season nflverse sidecar (hosted seed, first week complete).'}</div></div>`;
  };
  let body='';
  if(tab==='pace'){
    const idx=(typeof buildPaceIndex==='function')?buildPaceIndex():null;
    if(!idx){
      body=`<div class="card la-ins-empty"><div class="empty-title">No pace data yet</div>
        <div class="empty-body">Pace compares live stats to the projections frozen at kickoff — it lights up once week 1 completes.</div></div>`;
    } else {
      const seen=new Set(); let rows=[];
      idx.forEach((e,key)=>{
        if(key.indexOf('|')<0 || seen.has(key)) return; seen.add(key);
        // One game extrapolates to a wild 17-game pace, but week 1 IS the story of week 1:
        // show it from the first game, marked thin under three.
        if(!(e.base>=LA_TRND_MIN_BASE) || !(e.gp>=1)) return;
        if(!keeps(e.name,e.pos)) return;
        e.delta = e.pace17 - e.base;
        rows.push(e);
      });
      rows.sort((a,b)=>b.delta-a.delta);
      const half=(list)=>list.map((e,i)=>_laTrendRow(e, `${e.gp} gm${e.gp===1?'':'s'}${e.gp<3?' · thin':''} · pace ${e.pace17.toFixed(0)} vs proj ${e.base.toFixed(0)}`,
        _laVerdict(`${e.pct>=0?'+':'−'}${Math.round(Math.abs(e.pct)*100)}%`, 'vs projection', e.pct>=0?'la-trnd-up':'la-trnd-dn')+mineMark(e.name,e.pos), e.cls, i+1)).join('');
      body=two('PACE VS PROJECTION',`17-game pace vs the kickoff baseline · thru wk ${wk}${wk<3?' · thin under 3 games':''}`,
        '▲ AHEAD',half(rows.filter(e=>e.delta>0).slice(0,15)),
        '▼ BEHIND',half(rows.filter(e=>e.delta<0).reverse().slice(0,15)))
        + _laTrndNoWindowNote(win, 'pace is the season’s fantasy points to date (Sleeper’s season totals) against the kickoff projection, and those totals do not split by week.');
    }
  } else if(tab==='usage'){
    const idx=(typeof buildPaceIndex==='function')?buildPaceIndex():null;
    if(!idx){
      body=`<div class="card la-ins-empty"><div class="empty-body">Opportunity vs projection needs the kickoff baseline — it lights up once week 1 completes.</div></div>`;
    } else {
      // With a window, the actual side is the window's targets (carries) per game from the
      // sidecar's weekly rows — the projection is the same per-game rate either way, so
      // nothing is double-counted. Without one, Sleeper's season rate, as before.
      const form=_laUsagePlayers(win);
      let winOf=null;
      if(win && form){
        const byId=new Map(), byName=new Map();
        form.players.forEach(p=>{ if(p.id!=null) byId.set(String(p.id), p); byName.set(ecrNormName(_laDisplayName(p,p.id))+'|'+p.pos, p); });
        winOf=(e)=> (e.id!=null && byId.get(String(e.id))) || byName.get(ecrNormName(e.name)+'|'+e.pos) || null;
      }
      const seen=new Set(); const tgtRows=[], carRows=[];
      idx.forEach((e,key)=>{
        if(key.indexOf('|')<0 || seen.has(key)) return; seen.add(key);
        if(!(e.gp>=1) || !e.stats) return;
        if(!keeps(e.name,e.pos)) return;
        let tg=e.stats.receiving_targets, ca=e.stats.rushing_attempts, gp=e.gp;
        if(winOf){
          const p=winOf(e); if(!p || !p.gp) return;            // no game in the window
          gp=p.gp;
          const rate=(st, n)=>{ if(!st || !(st.bRate>0)) return st; const aRate=n/gp; return {aRate, bRate:st.bRate, pct:(aRate-st.bRate)/st.bRate}; };
          tg=rate(tg, p.tgt); ca=rate(ca, p.carry);
        }
        if(tg && tg.bRate>=2.5 && e.pos!=='QB') tgtRows.push({e, st:tg, gp});
        if(ca && ca.bRate>=4 && e.pos==='RB') carRows.push({e, st:ca, gp});
      });
      tgtRows.sort((a,b)=>b.st.pct-a.st.pct); carRows.sort((a,b)=>b.st.pct-a.st.pct);
      const uRow=(x,i,cap)=>_laTrendRow(x.e, `${x.st.aRate.toFixed(1)}/gm${winOf?` ${winLbl}`:''} vs proj ${x.st.bRate.toFixed(1)} · ${x.gp} gm${x.gp===1?'':'s'}${x.gp<3?' · thin':''}`,
        _laVerdict(`${x.st.pct>=0?'+':'−'}${Math.round(Math.abs(x.st.pct)*100)}%`, cap, x.st.pct>=0?'la-trnd-up':'la-trnd-dn')+mineMark(x.e.name,x.e.pos),
        x.st.pct>=0.1?'pace-ahead':x.st.pct<=-0.1?'pace-behind':'', i+1);
      const winTitle=winOf ? ` · ${winLbl.toUpperCase()}` : '';
      const winSub=winOf ? `${_laWeeksLabel(win,'weeks')} only (the week slider) · ` : '';
      body=two(`TARGETS VS PROJECTION${winTitle}`,`${winSub}who's seeing more (or less) than the projection called for${winOf?'':` · thru wk ${wk}`}`,
          '▲ MORE THAN PROJECTED',tgtRows.filter(x=>x.st.pct>0).slice(0,12).map((x,i)=>uRow(x,i,'tgt volume')).join(''),
          '▼ LESS THAN PROJECTED',tgtRows.filter(x=>x.st.pct<0).reverse().slice(0,12).map((x,i)=>uRow(x,i,'tgt volume')).join(''))
        + two(`CARRIES VS PROJECTION${winTitle}`,`${winSub}rushing workload against the projected share (RB)`,
          '▲ MORE THAN PROJECTED',carRows.filter(x=>x.st.pct>0).slice(0,12).map((x,i)=>uRow(x,i,'carry volume')).join(''),
          '▼ LESS THAN PROJECTED',carRows.filter(x=>x.st.pct<0).reverse().slice(0,12).map((x,i)=>uRow(x,i,'carry volume')).join(''));
      if(form){
        const allStateRows=form.players.map(p=>{
          const touches=p.tgt+p.carry, comp=p.compTgt+p.compCarry, garbage=p.garbageTgt+p.garbageCarry;
          return {p,touches,comp,garbage,classified:comp+garbage};
        }).filter(x=>x.touches>=4 && x.classified>0);
        const scopedStateRows=allStateRows.filter(x=>keeps(x.p.name,x.p.pos));
        const stateRows=scopedStateRows.length ? scopedStateRows : allStateRows;
        const stateScopeNote=scopedStateRows.length ? '' : ' · showing league-wide data because this scope has no matched player identities';
        const stateRow=(x,i)=>_laTrendRow({id:x.p.id,name:x.p.name,pos:x.p.pos,team:x.p.team}, `${x.comp}/${x.touches} competitive · ${x.garbage} garbage${x.classified<x.touches?` · ${x.touches-x.classified} unclassified`:''}`, _laVerdict(`${Math.round(x.comp/x.touches*100)}%`, 'competitive volume', x.comp/x.touches>=0.8?'la-trnd-up':(x.comp/x.touches<0.5?'la-trnd-dn':'')), '', i+1);
        const stateTarget=stateRows.filter(x=>x.p.tgt>0).sort((a,b)=>b.comp-a.comp || b.touches-a.touches);
        const stateCarry=stateRows.filter(x=>x.p.carry>0).sort((a,b)=>b.comp-a.comp || b.touches-a.touches);
        body += two(`GAMEPLAN VOLUME · TARGETS${winTitle}`,`pre-play win probability: competitive 5–95% · garbage outside that range · ${win?`${_laWeeksLabel(win,'weeks')} only`:`thru wk ${wk}`}${stateScopeNote}`,
          'MOST COMPETITIVE',stateTarget.slice(0,12).map(stateRow).join(''),
          'MOST GARBAGE-TIME DEPENDENT',stateTarget.slice().sort((a,b)=>b.garbage/b.touches-a.garbage/a.touches).slice(0,12).map(stateRow).join(''))
          + two(`GAMEPLAN VOLUME · CARRIES${winTitle}`,`the same game-state split for rushing volume · unclassified plays lacked win probability${stateScopeNote}`,
          'MOST COMPETITIVE',stateCarry.slice(0,12).map(stateRow).join(''),
          'MOST GARBAGE-TIME DEPENDENT',stateCarry.slice().sort((a,b)=>b.garbage/b.touches-a.garbage/a.touches).slice(0,12).map(stateRow).join(''));
      }
    }
  } else if(tab==='snaps'){
    // The snap tracker (99h-la-snaps.js): Sleeper's weekly snap counts, the sidecar's
    // nflverse numbers where Sleeper is blank, last season as the week-1 baseline.
    body=(typeof laSnapsBoardHTML==='function') ? laSnapsBoardHTML(s, keeps, mineMark, two, win) : '';
  } else if(tab==='regression'){
    const U=_laUsagePlayers();
    if(!U) body=needSidecar();
    else {
      const pctl=(arr,v)=>{ if(!arr.length) return 0; let c=0; arr.forEach(x=>{ if(x<=v) c++; }); return 100*c/arr.length; };
      const reg={pos:[],neg:[]};
      ['WR','TE','RB'].forEach(pos=>{
        const grp=U.players.filter(p=>p.pos===pos && (p.tgt+p.carry)>=Math.max(10, wk*3));
        // Real red-zone chances (live Sleeper aggregates) weigh double: scoring-position
        // volume is the strongest TD-regression signal in the building.
        const vols=grp.map(p=>{ const rz=_laRzOpp(p.id); return p.tgt+p.carry+(rz!=null?2*rz:0); });
        const tdRates=grp.map(p=>(p.rec_td+p.rush_td)/Math.max(1,p.tgt+p.carry));
        grp.forEach((p,i)=>{
          if(!keeps(_laDisplayName(p,p.id),p.pos)) return;
          const vPct=pctl(vols, vols[i]), tPct=pctl(tdRates, tdRates[i]);
          if(vPct-tPct>30) reg.pos.push({p, gap:vPct-tPct});
          else if(tPct-vPct>30) reg.neg.push({p, gap:tPct-vPct});
        });
      });
      reg.pos.sort((a,b)=>b.gap-a.gap); reg.neg.sort((a,b)=>b.gap-a.gap);
      const regRow=(x,up,i)=>{ const rz=_laRzOpp(x.p.id);
        return _laTrendRow(x.p, `${x.p.tgt?`${x.p.tgt} tgt`:''}${x.p.tgt&&x.p.carry?' · ':''}${x.p.carry?`${x.p.carry} car`:''}${rz!=null?` · ${rz} RZ chances`:''}`,
          _laVerdict(`${x.p.rec_td+x.p.rush_td} TD`, up?'TDs coming':'TD-dependent', up?'la-trnd-up':'la-trnd-dn')+mineMark(_laDisplayName(x.p,x.p.id),x.p.pos), '', i+1); };
      body=two('TD REGRESSION','heavy volume + few TDs (or the reverse) — touchdown luck evens out',
        'POSITIVE (TDs coming)',reg.pos.slice(0,12).map((x,i)=>regRow(x,true,i)).join(''),
        'NEGATIVE (TD-dependent)',reg.neg.slice(0,12).map((x,i)=>regRow(x,false,i)).join(''))
        + _laTrndNoWindowNote(win, 'touchdown luck evens out over a season, and the red-zone chances that weigh double here are Sleeper’s season totals, which do not split by week.');
    }
  } else if(tab==='teams'){
    const T=_laTeamTrends(win);
    // The swing board compares the last 3 weeks to the season. Until a fourth week is in,
    // that window IS the whole season (idx3===idxAll in _laTeamTrends), so every dRate/dEpa
    // is exactly 0 and both filtered columns come up empty — hence "nobody in this scope yet".
    // Gate on the weeks actually in the pack (not just completedWeeks) and fall back to the
    // season-so-far board until there are more than 3, the same way the O-Line pane does.
    // A week window has its own gate: both sides (the window, the rest) hold a week.
    const _pk=_laTeamPack();
    const _nWk=(_pk && Array.isArray(_pk.weeks) && _pk.weeks.length) || wk;
    const tWin=T && T.windowed;
    if(!T) body=needSidecar();
    else if(!tWin && _nWk<4){
      // Not enough weeks for a swing against the season: show the season so far instead.
      const avgRate=T.reduce((a,t)=>a+t.rateA,0)/T.length;
      const byRate=[...T].sort((a,b)=>b.rateA-a.rateA);
      const rateRow=(t,i)=>_laTeamRow(t.tm, `${t.rateA.toFixed(0)}% pass · league ${avgRate.toFixed(0)}%`,
        _laVerdict(`${t.rateA-avgRate>=0?'+':'−'}${Math.abs(t.rateA-avgRate).toFixed(1)}%`, t.rateA>=avgRate?'vs league':'vs league', t.rateA>=avgRate?'la-trnd-up':'la-trnd-dn'),
        t.rateA-avgRate>=3?'pace-ahead':t.rateA-avgRate<=-3?'pace-behind':'', i+1);
      const byEpa=[...T].sort((a,b)=>b.epaA-a.epaA);
      const epaRow=(t,i)=>_laTeamRow(t.tm, `${t.epaA>=0?'+':'−'}${Math.abs(t.epaA).toFixed(2)} EPA/play thru wk ${wk}`,
        _laVerdict(`${t.epaA>=0?'+':'−'}${Math.abs(t.epaA).toFixed(2)}`, 'EPA/play', t.epaA>=0?'la-trnd-up':'la-trnd-dn'),
        t.epaA>=0.05?'pace-ahead':t.epaA<=-0.05?'pace-behind':'', i+1);
      body=two(`PASS ↔ RUN LEAN · THRU WK ${wk}`,'who is throwing, who is running — swings against the season identity arrive at week 4',
          'PASS-HEAVY',byRate.slice(0,10).map(rateRow).join(''),
          'RUN-HEAVY',byRate.slice().reverse().slice(0,10).map(rateRow).join(''))
        + two(`OFFENSES · HOT & COLD · THRU WK ${wk}`,'efficiency so far (EPA per play)',
          '🔥 HOTTEST',byEpa.slice(0,10).map(epaRow).join(''),
          '🧊 COLDEST',byEpa.slice().reverse().slice(0,10).map(epaRow).join(''));
    } else {
      // With a window: the window's weeks against the rest of the season (not the whole
      // season, which would count the window twice). Without: last 3 vs the season, as ever.
      const recL=tWin ? _laWeeksLabel(T.recentW) : 'last 3', baseL=tWin ? _laWeeksLabel(T.baseW) : 'season';
      const byLean=[...T].sort((a,b)=>b.dRate-a.dRate);
      const leanRow=(t,i)=>_laTeamRow(t.tm, `${t.rateA.toFixed(0)}% pass ${baseL} → <b>${t.rate3.toFixed(0)}%</b> ${recL}`,
        _laVerdict(`${t.dRate>=0?'+':'−'}${Math.abs(t.dRate).toFixed(1)}%`, t.dRate>=0?'more passing':'more rushing', t.dRate>=0?'la-trnd-up':'la-trnd-dn'),
        t.dRate>=3?'pace-ahead':t.dRate<=-3?'pace-behind':'', i+1);
      const byHeat=[...T].sort((a,b)=>b.dEpa-a.dEpa);
      const heatRow=(t,i)=>_laTeamRow(t.tm, `${t.epa3>=0?'+':'−'}${Math.abs(t.epa3).toFixed(2)} EPA/play ${recL} · ${t.epaA>=0?'+':'−'}${Math.abs(t.epaA).toFixed(2)} ${baseL}`,
        _laVerdict(`${t.dEpa>=0?'+':'−'}${Math.abs(t.dEpa).toFixed(2)}`, 'EPA/play swing', t.dEpa>=0?'la-trnd-up':'la-trnd-dn'),
        t.dEpa>=0.05?'pace-ahead':t.dEpa<=-0.05?'pace-behind':'', i+1);
      const vs=tWin ? `${_laWeeksLabel(T.recentW,'weeks')} vs ${_laWeeksLabel(T.baseW,'weeks')} (the week slider against the rest of the season)` : '';
      body=two(tWin ? `PASS ↔ RUN LEAN · ${recL.toUpperCase()} VS ${baseL.toUpperCase()}` : 'PASS ↔ RUN LEAN · LAST 3 WEEKS',
          tWin ? `${vs} · who is throwing more in these weeks than in the rest` : 'who is throwing more than their season identity — and who is leaning on the ground game',
          'PASSING MORE',byLean.filter(t=>t.dRate>0).slice(0,10).map(leanRow).join(''),
          'RUN-HEAVY LATELY',byLean.filter(t=>t.dRate<0).reverse().slice(0,10).map(leanRow).join(''))
        + two('OFFENSES · HOT & COLD', tWin ? `efficiency ${vs} (EPA per play)` : 'efficiency last 3 weeks vs the season baseline (EPA per play)',
          '🔥 HEATING UP',byHeat.filter(t=>t.dEpa>0).slice(0,10).map(heatRow).join(''),
          '🧊 GOING COLD',byHeat.filter(t=>t.dEpa<0).reverse().slice(0,10).map(heatRow).join(''));
    }
  } else if(tab==='ros'){
    const idx=(typeof buildPaceIndex==='function')?buildPaceIndex():null;
    const dvp=laDvpTable();
    if(!idx) body=`<div class="card la-ins-empty"><div class="empty-body">The rest-of-season outlook needs the kickoff baseline — it lights up once week 1 completes.</div></div>`;
    else {
      const form=laWeeklyFormMap();
      const seen=new Set(); const rows=[];
      idx.forEach((e,key)=>{
        if(key.indexOf('|')<0 || seen.has(key)) return; seen.add(key);
        if(!(e.base>=LA_TRND_MIN_BASE)) return;
        if(!keeps(e.name,e.pos)) return;
        const baseR=e.base/(e.projGames||17);
        const seasR=e.gp>0 ? e.act/e.gp : null;
        const fe=form ? (form.get(String(e.id)) || form.get(`${ecrNormName(e.name)}|${e.pos}`)) : null;
        const rec3=(fe && fe.n3>=2) ? fe.f3 : null;
        let ros = (e.gp>=2 && rec3!=null && seasR!=null) ? 0.35*baseR+0.30*seasR+0.35*rec3
                : (seasR!=null) ? 0.55*baseR+0.45*seasR : baseR;
        const sched=_laRosSched(e.team, e.pos, dvp);
        if(sched) ros*=sched.mult;
        // Injury-aware: an active OUT/IR/PUP/SUS designation discounts the outlook by the
        // estimated missed share of the remaining schedule (a floor, user-visible, never a
        // silent projection rewrite).
        const inj=(typeof tcInjuryInfo==='function')?tcInjuryInfo(e.id):null;
        let injNote='';
        if(inj && inj.sev==='o' && typeof tcInjuryAbsenceWeeks==='function'){
          const remain=(sched&&sched.games)||Math.max(1, 19-laCurrentWeek());
          const miss=Math.min(remain, tcInjuryAbsenceWeeks(inj));
          ros*=(remain-miss)/remain;
          injNote=` · ${inj.code} ${miss>=remain?'likely out for the season':`est. ${miss}${miss>=4?'+':''} wk${miss===1?'':'s'} out`}`;
        }
        const pct=baseR>0?(ros-baseR)/baseR:0;
        rows.push({e, ros, baseR, pct, sched, inj, injNote});
      });
      rows.sort((a,b)=>b.pct-a.pct);
      const rosRow=(x,i)=>_laTrendRow(x.e,
        `${x.ros.toFixed(1)} proj/gm rest of season · ${x.baseR.toFixed(1)} preseason${x.sched?` · sched ${x.sched.mult>=1?'+':'−'}${Math.abs((x.sched.mult-1)*100).toFixed(0)}%`:''}${x.injNote||''}`,
        _laVerdict(`${x.pct>=0?'+':'−'}${Math.round(Math.abs(x.pct)*100)}%`, 'ROS vs projection', x.pct>=0?'la-trnd-up':'la-trnd-dn')+mineMark(x.e.name,x.e.pos),
        x.pct>=0.08?'pace-ahead':x.pct<=-0.08?'pace-behind':'', i+1);
      body=two('REST OF SEASON OUTLOOK','projection rate blended with season + recent form, adjusted for the remaining schedule and injuries',
        '▲ UPGRADED',rows.filter(x=>x.pct>0).slice(0,15).map(rosRow).join(''),
        '▼ DOWNGRADED',rows.filter(x=>x.pct<0).reverse().slice(0,15).map(rosRow).join(''))
        + _laTrndNoWindowNote(win, 'the outlook looks forward — the whole season to date and the last three weeks feed it, and the games still to come decide it.');
    }
  } else { // trending — the Sleeper-style headline board
    const U=_laUsagePlayers();
    const sleeperBoard=_laSleeperTrendingHTML(keeps, mineMark);
    // The windows ride the weeks the sidecar actually carries (every one of them complete),
    // never the calendar: on a Tuesday the calendar says week 6 is done while the sidecar
    // still ends at 5, and a window anchored to 6 would read a week of zeros.
    const weeksAll=U ? _laSidecarWeeks(U) : [];
    if(!U) body=needSidecar()+sleeperBoard;
    else if(weeksAll.length<2) body=_laWeekBreakoutsHTML(U, wk, keeps, mineMark)+sleeperBoard;
    else {
      const T=_laRoleTrends(U, weeksAll, keeps, win);
      const recL=_laWeeksLabel(T.recentW), priL=_laWeeksLabel(T.priorW);
      const fmt=(x,v)=> x.p.pos==='RB' ? v.toFixed(1) : `${v.toFixed(1)}%`;
      const tRow=(x,i)=>_laTrendRow(x.p,
        `${fmt(x,x.prior)} → <b>${fmt(x,x.recent)}</b> ${x.p.pos==='RB'?'touches/gm':'tgt share'}${x.missedPrior?` · missed ${x.missedPrior} of ${x.priorGames} prior`:''}${x.missedRecent?` · missed ${x.missedRecent} of ${x.recentGames} recent`:''}`,
        _laVerdict(`${x.score>=0?'+':'−'}${Math.abs(x.score).toFixed(1)}${x.p.pos==='RB'?'':'%'}`, x.p.pos==='RB'?'touches/gm':'tgt share', x.score>=0?'la-trnd-up':'la-trnd-dn')+mineMark(_laDisplayName(x.p,x.p.id),x.p.pos),
        x.score>=0?'pace-ahead':'pace-behind', i+1);
      // The words live behind the ⓘ: how the board is measured, and who was held out and why.
      // The bar keeps one short line and a count.
      _laTrendInfo={T, recL, priL};
      const nHeld=T.heldInjured.length+T.heldAbsent.length+T.heldReturn.length;
      const vsNote=T.windowed ? `${_laWeeksLabel(T.recentW,'weeks')} vs ${_laWeeksLabel(T.priorW,'weeks')} (the week slider against the rest of the season) · ` : '';
      const sub=`${vsNote}tgt share (WR/TE) · touches/gm (RB)${nHeld?` · ${nHeld} held out`:''} ${(typeof tcInfoBtn==='function')?tcInfoBtn('la_role_trends','How role trends are measured, and who was held out'):''}`;
      body=two(`ROLE TRENDS · ${recL.toUpperCase()} VS ${priL.toUpperCase()}`, sub,
          '▲ TRENDING UP · role growing',T.up.slice(0,12).map(tRow).join(''),
          '▼ TRENDING DOWN · role shrinking',T.down.slice(0,12).map(tRow).join(''))
        + sleeperBoard;
    }
  }
  return `${bar}${weekCard}${body}<div class="la-note">★ = on your roster · tap a name for the player card</div>`;
}

// The Trending board's ⓘ: the method, then the names held out of the current board.
var _laTrendInfo=null;
TC_INFO_BOOK.la_role_trends={title:'Role trends', body:()=>{
  const i=_laTrendInfo; const T=i&&i.T;
  const nm=(x)=>escHtml(_laDisplayName(x.p,x.p.id));
  const list=(arr,fmt)=>arr.length?`<div class="tc-info-list">${arr.map(fmt).join(', ')}</div>`:'';
  return `<p>Who is getting more of the ball, and who less. For a WR or TE it is his <b>share of his team’s targets</b>; for an RB it is his <b>touches per game</b> (carries + targets).${i&&T&&T.windowed?` The weeks on the week slider (<b>${escHtml(i.recL)}</b>) are set against the rest of the season outside them (<b>${escHtml(i.priL)}</b>) — not against the whole season, which would count the window twice`:i?` The last window (<b>${escHtml(i.recL)}</b>) is set against the one before it (<b>${escHtml(i.priL)}</b>)`:' Two completed weeks compare the latest against the one before; from four, the last three against the three before'}; ${T&&T.windowed?'reset the slider and ':''}the window grows with the season and uses only weeks every team has finished.</p>
    <p>A bye week is left out of both windows. A game the team played and the player did not shows up as a game with zero usage, so a backup stepping into a role has a real zero behind him. Shares are pooled over the window’s games (targets ÷ team targets), not averaged week by week. A riser has to be at 10% of the targets or 7 touches a game now; a faller has to have been there before. Moves under 3 points do not make the board.</p>
    <p><b>Held out</b>, because a trend that stopped at the training room predicts nothing: players on IR, OUT, PUP or suspended; players who missed every game of the recent window (an absence, not a drop); and players who missed every game of the prior window (a return, not a rise).</p>
    ${T&&T.heldInjured.length?`<p class="tc-info-sub"><b>Injured (${T.heldInjured.length})</b></p>${list(T.heldInjured,(x)=>`${nm(x)} <span class="muted">${escHtml(x.code)}</span>`)}`:''}
    ${T&&T.heldAbsent.length?`<p class="tc-info-sub"><b>Missed every recent game (${T.heldAbsent.length})</b></p>${list(T.heldAbsent,nm)}`:''}
    ${T&&T.heldReturn.length?`<p class="tc-info-sub"><b>Back from missing every prior game (${T.heldReturn.length})</b></p>${list(T.heldReturn,nm)}`:''}
    <p class="tc-info-sub">Source: nflverse weekly usage (the in-season sidecar) · injury designations from Sleeper.</p>`;
}};
// The weeks the in-season sidecar carries, from the players' own rows (TC_INSEASON.weeks
// says the same when it is kept up; the union of rows is the truth either way).
// A week counts only once it is complete: the nightly build lands a Thursday game's rows
// on Friday, and a trend window that took that week would read two teams' games against
// everyone else's nothing. A week with rows from fewer than 70% of the teams the sidecar
// knows (a bye week sits at 26–30 of 32; a Thursday night alone at 2) is still being played.
function _laSidecarWeeks(U){
  const teams=new Map(), all=new Set();
  U.players.forEach(p=>{ const t=String(p.team||'').toUpperCase(); all.add(t); p.weeks.forEach(x=>{ const w=Number(x); if(!(w>0)) return; if(!teams.has(w)) teams.set(w,new Set()); teams.get(w).add(t); }); });
  const need=Math.max(2, Math.ceil(0.7*all.size));
  return [...teams.keys()].filter(w=>teams.get(w).size>=need).sort((a,b)=>a-b);
}
// Role trends, the math behind the Trending board. Two completed weeks compare the latest
// against the one before; from four, the last three against the three before. For every
// WR, TE and RB the recent window's usage is set against the prior window's — share of the
// team's targets for a receiver, touches per game for a back — pooled over the games in
// each window (sum of targets over sum of team targets, not an average of weekly shares,
// so a 2-target week in a 20-target game does not count like a 2-target week in a 40).
//
// A week the team did not play (bye) is left out of both windows. A week the team played
// and the player has no row for counts as a game with zero usage: a backup stepping into a
// role has a real zero behind him. Two kinds of player are held out and named under the
// board rather than ranked: anyone on IR, OUT, PUP or suspended — a trend that stopped at
// the training room predicts nothing — and anyone who missed every game of the recent
// window, whose "drop" is an absence, not a role — and, the mirror, anyone who missed every
// game of the prior window, whose "rise" is a return. A player who missed games inside a
// window is kept and says so in his line. The held-out are named only when they had, or
// now have, a role worth the floor; a fringe player's absence is nobody's news. Relevance floors keep the noise off: a riser must be at
// 10% of the targets or 7 touches a game now, a faller must have been there before.
const LA_TREND_MIN_DELTA=3, LA_TREND_MIN_SHARE=10, LA_TREND_MIN_TOUCH=7;
//
// `win` (an array of weeks, the shared week slider) makes the recent window those weeks and
// the prior window every other completed week — the window against the rest of the season,
// not against the whole season (which would count the window twice). It needs a week on
// each side; otherwise, and with no window, the growing last-vs-before windows above.
function _laRoleTrends(U, weeksAll, keeps, win){
  const n=weeksAll.length;
  let recentW, priorW, windowed=false;
  if(Array.isArray(win) && win.length){
    const set=new Set(win.map(Number));
    const r=weeksAll.filter(w=>set.has(w)), rest=weeksAll.filter(w=>!set.has(w));
    if(r.length && rest.length){ recentW=r; priorW=rest; windowed=true; }
  }
  if(!windowed){
    const R=Math.min(3, Math.max(1, Math.floor(n/2))), P=R;
    recentW=weeksAll.slice(-R); priorW=weeksAll.slice(0,-R).slice(-P);
  }
  // which teams played which weeks, and each team's targets per week (from any teammate's row);
  // the sidecar spells the Rams both ways (LA from nflverse, LAR elsewhere), so team keys are
  // normalised or a Ram's teammates would not count as his team
  const tm=(t)=>{ const x=String(t||'').toUpperCase(); return x==='LA'?'LAR':x; };
  const played=new Set(), teamTgt=new Map();
  U.players.forEach(p=>{ p.weeks.forEach(w=>{ const r=U.pw.players[p.g].w[String(w)]||[]; const k=tm(p.team)+'|'+w; played.add(k);
    const tt=r[U.ci['team_tgt']]||0; if(tt>(teamTgt.get(k)||0)) teamTgt.set(k, tt); }); });
  const up=[], down=[], heldInjured=[], heldAbsent=[], heldReturn=[];
  U.players.forEach(p=>{
    if(!/^(WR|TE|RB)$/.test(p.pos)) return;
    if(!keeps(_laDisplayName(p,p.id),p.pos)) return;
    const games=(ws)=>ws.filter(w=>played.has(tm(p.team)+'|'+w));
    const rec=games(recentW), pri=games(priorW);
    if(!rec.length || !pri.length) return;
    const rowOf=(w)=>U.pw.players[p.g].w[String(w)]||null;
    const usage=(ws)=>{ let tg=0,tt=0,touch=0,miss=0; ws.forEach(w=>{ const r=rowOf(w); if(!r){ miss++; } else { tg+=r[U.ci['tgt']]||0; touch+=(r[U.ci['tgt']]||0)+(r[U.ci['carry']]||0); } tt+=teamTgt.get(tm(p.team)+'|'+w)||0; });
      return {share: tt?100*tg/tt:0, touches: touch/ws.length, miss}; };
    const a=usage(pri), b=usage(rec);
    // the Sleeper id the row renderer resolves (gsis map first, then the name), so the
    // designation check sees the same player the IR tag is drawn for
    const pid=p.id || laPidFromName(_laDisplayName(p,null), p.pos);
    const inj=(typeof tcInjuryInfo==='function')?tcInjuryInfo(pid):null;
    const code=inj && inj.code;
    const isRB=p.pos==='RB';
    const prior=isRB?a.touches:a.share, recent=isRB?b.touches:b.share;
    const floor=isRB?LA_TREND_MIN_TOUCH:LA_TREND_MIN_SHARE;
    if(code && /^(IR|OUT|PUP|SUS)$/.test(code)){ if(prior>=floor||recent>=floor) heldInjured.push({p, code}); return; }
    // absent every recent game: an absence, not a role (named only when he had a role to lose);
    // absent every prior game: a return, not a rise
    if(b.miss===rec.length){ if(prior>=floor) heldAbsent.push({p}); return; }
    if(a.miss===pri.length){ if(recent>=floor) heldReturn.push({p}); return; }
    const score=recent-prior;
    if(Math.abs(score)<LA_TREND_MIN_DELTA) return;
    const row={p, prior, recent, score, missedPrior:a.miss, priorGames:pri.length, missedRecent:b.miss, recentGames:rec.length};
    if(score>0 && recent>=floor) up.push(row);
    else if(score<0 && prior>=floor) down.push(row);
  });
  up.sort((a,b)=>b.score-a.score); down.sort((a,b)=>a.score-b.score);
  return {recentW, priorW, windowed, up, down, heldInjured, heldAbsent, heldReturn};
}
// ── Week-1 trends: this week's breakouts, and Sleeper's own trending feed ────────────
// Week 1 has no "before" to trend against, but it has the games: a starter's usage this
// week against the projection that kicked off the season IS the first trend. From week 2
// the week-over-week board takes over; Sleeper's 24-hour adds/drops ride under both, the
// league-wide read of what everyone else just noticed.
function _laWeekBreakoutsHTML(U, wk, keeps, mineMark){
  const idx=(typeof buildPaceIndex==='function')?buildPaceIndex():null;
  const lastWk=U.players.reduce((m,p)=>Math.max(m, p.weeks[p.weeks.length-1]||0), 0);
  if(!lastWk) return `<div class="card la-ins-empty"><div class="empty-body">The first week's usage lands with the Tuesday sidecar refresh.</div></div>`;
  const tgtRows=[], carRows=[];
  U.players.forEach(p=>{
    const name=_laDisplayName(p,p.id);
    if(!keeps(name,p.pos)) return;
    const r=U.pw.players[p.g].w[String(lastWk)]; if(!r) return;
    const tgt=r[U.ci['tgt']]||0, car=r[U.ci['carry']]||0, tt=r[U.ci['team_tgt']]||0;
    const e=idx ? (idx.get(`${ecrNormName(name)}|${p.pos}`) || (p.id!=null ? idx.get(String(p.id)) : null)) : null;
    const st=e && e.stats;
    const projT=st && st.receiving_targets ? st.receiving_targets.bRate : null;
    const projC=st && st.rushing_attempts ? st.rushing_attempts.bRate : null;
    if(p.pos!=='QB' && (tgt>=3 || (projT!=null && projT>=2.5))) tgtRows.push({p, tgt, share:tt?100*tgt/tt:0, proj:projT, d: projT!=null && projT>0 ? (tgt-projT)/projT : null});
    if(p.pos==='RB' && (car>=5 || (projC!=null && projC>=4))) carRows.push({p, car, proj:projC, d: projC!=null && projC>0 ? (car-projC)/projC : null});
  });
  const key=(x)=> x.d!=null ? x.d : -9;
  tgtRows.sort((a,b)=>key(b)-key(a)); carRows.sort((a,b)=>key(b)-key(a));
  const tRow=(x,i)=>_laTrendRow(x.p, `${x.tgt} tgt · ${x.share.toFixed(0)}% of team${x.proj!=null?` · proj ${x.proj.toFixed(1)}/gm`:''}`,
    x.d!=null ? _laVerdict(`${x.d>=0?'+':'−'}${Math.round(Math.abs(x.d)*100)}%`, 'vs projected', x.d>=0?'la-trnd-up':'la-trnd-dn')+mineMark(_laDisplayName(x.p,x.p.id),x.p.pos)
              : _laVerdict(`${x.tgt}`, 'targets', 'la-trnd-up')+mineMark(_laDisplayName(x.p,x.p.id),x.p.pos),
    x.d!=null&&x.d>=0.15?'pace-ahead':x.d!=null&&x.d<=-0.15?'pace-behind':'', i+1);
  const cRow=(x,i)=>_laTrendRow(x.p, `${x.car} carries${x.proj!=null?` · proj ${x.proj.toFixed(1)}/gm`:''}`,
    x.d!=null ? _laVerdict(`${x.d>=0?'+':'−'}${Math.round(Math.abs(x.d)*100)}%`, 'vs projected', x.d>=0?'la-trnd-up':'la-trnd-dn')+mineMark(_laDisplayName(x.p,x.p.id),x.p.pos)
              : _laVerdict(`${x.car}`, 'carries', 'la-trnd-up')+mineMark(_laDisplayName(x.p,x.p.id),x.p.pos),
    x.d!=null&&x.d>=0.15?'pace-ahead':x.d!=null&&x.d<=-0.15?'pace-behind':'', i+1);
  const two=(title,sub,upLbl,upRows,dnLbl,dnRows)=>`
    <div class="la-ins-bar la-trnd-barhd"><span class="la-ins-lbl la-trnd-lbl">${title}</span><span class="la-ins-sub">${sub}</span></div>
    <div class="card la-trnd-card"><div class="la-trnd-cols">
      <div><div class="la-trnd-h la-trnd-up">${upLbl}</div>${upRows||'<div class="la-ins-sub">nobody in this scope yet</div>'}</div>
      <div><div class="la-trnd-h la-trnd-dn">${dnLbl}</div>${dnRows||'<div class="la-ins-sub">nobody in this scope yet</div>'}</div>
    </div></div>`;
  const up=(rows)=>rows.filter(x=>x.d==null||x.d>0).slice(0,12), dn=(rows)=>rows.filter(x=>x.d!=null&&x.d<0).reverse().slice(0,12);
  return two(`WEEK ${lastWk} TARGETS VS THE PROJECTION`,'the first read: who got fed, who did not — week-over-week trending starts at week 2',
      '▲ FED',up(tgtRows).map(tRow).join(''), '▼ QUIET',dn(tgtRows).map(tRow).join(''))
    + two(`WEEK ${lastWk} CARRIES VS THE PROJECTION`,'backfield workloads against what was projected (RB)',
      '▲ WORKHORSE',up(carRows).map(cRow).join(''), '▼ LIGHT',dn(carRows).map(cRow).join(''));
}
// Sleeper's trending adds and drops over the last 24 hours — fetched once per half hour,
// repainted when they land. The count is how many Sleeper leagues moved on the player.
var _laSleeperTrend={at:0, adds:null, drops:null, busy:false};
function _laSleeperTrendingFetch(){
  if(_laSleeperTrend.busy || Date.now()-_laSleeperTrend.at<30*60*1000) return;
  _laSleeperTrend.busy=true;
  const one=(kind)=>sleeperFetch(`https://api.sleeper.app/v1/players/nfl/trending/${kind}?lookback_hours=24&limit=40`).catch(()=>null);
  Promise.all([one('add'), one('drop')]).then(([adds, drops])=>{
    if(Array.isArray(adds)) _laSleeperTrend.adds=adds;
    if(Array.isArray(drops)) _laSleeperTrend.drops=drops;
    _laSleeperTrend.at=Date.now();
    if(Array.isArray(adds)||Array.isArray(drops)) _laInsRerender();
  }).finally(()=>{ _laSleeperTrend.busy=false; });
}
function _laSleeperTrendingHTML(keeps, mineMark){
  _laSleeperTrendingFetch();
  const meta=(pid)=>{ const sp=(typeof sleeperPlayers!=='undefined'&&sleeperPlayers)?sleeperPlayers[String(pid)]:null; return sp ? {id:String(pid), name:sp.name, pos:sp.pos, team:sp.team} : null; };
  const rows=(list, cap, cls)=>(list||[]).map(r=>({m:meta(r.player_id), n:+r.count||0})).filter(x=>x.m && ['QB','RB','WR','TE','K'].includes(String(x.m.pos||'').toUpperCase()))
    .filter(x=>keeps(x.m.name,x.m.pos)).slice(0,12)
    .map((x,i)=>_laTrendRow(x.m, `${x.n.toLocaleString()} leagues in 24h`, _laVerdict(`${x.n>=1000?(x.n/1000).toFixed(1)+'k':x.n}`, cap, cls)+mineMark(x.m.name,x.m.pos), '', i+1)).join('');
  const have=_laSleeperTrend.adds||_laSleeperTrend.drops;
  const sub = have ? 'what every Sleeper league moved on in the last 24 hours' : 'loading Sleeper\'s 24-hour adds and drops…';
  return `<div class="la-ins-bar"><span class="la-ins-lbl">TRENDING ON SLEEPER · 24H</span><span class="la-ins-sub">${sub}</span></div>
    <div class="card la-trnd-card"><div class="la-trnd-cols">
      <div><div class="la-trnd-h la-trnd-up">▲ MOST ADDED</div>${rows(_laSleeperTrend.adds,'adds','la-trnd-up')||'<div class="la-ins-sub">nobody in this scope</div>'}</div>
      <div><div class="la-trnd-h la-trnd-dn">▼ MOST DROPPED</div>${rows(_laSleeperTrend.drops,'drops','la-trnd-dn')||'<div class="la-ins-sub">nobody in this scope</div>'}</div>
    </div></div>`;
}

// ── Trends data helpers ──────────────────────────────────────────────────────
// Team weekly pack (current season): {weeks, cols, teams:{CODE:[[…per week…]]}} — additive
// counts, so any week window is an exact recompute.
function _laTeamPack(){
  const yr=String(TC_SEASON.year);
  const pack=(typeof NFLVERSE!=='undefined'&&NFLVERSE&&NFLVERSE[yr]&&NFLVERSE[yr].adv_weekly)||null;
  return (pack && pack.teams && Array.isArray(pack.weeks) && Array.isArray(pack.cols)) ? pack : null;
}
// ── O-line form: run blocking and pass protection, a stretch of weeks vs the season ──
// Both tables come from the same recompute the team card's week slider uses
// (_advComputeOlRangeTables in 74-team-tabs, over the in-season ol_weekly block), so the
// stretch and the season are the same method on different weeks. The stretch is the app's
// league-wide week window (ADV_LEAGUE_RANGE_KEY — the card the Rankings board and the
// Defenses lens draw), so weeks set here are the weeks there: a span, or picked weeks, cut
// to the weeks the weekly block holds. Run = the rushing fan's rank-average run-blocking
// score; pass = the windowed Pass Score. Ranked among the lines that played in the window.
var _laOlDrag=null;
// The weeks the weekly block holds for the season on screen, up to the week played.
function _laOlHeld(){
  const season=_laDvpSeason();
  const pack=(typeof NFLVERSE!=='undefined' && NFLVERSE && NFLVERSE[season] && NFLVERSE[season].ol_weekly)||null;
  if(!pack || !Array.isArray(pack.weeks)) return [];
  const wk=(typeof tcPlayedWeeks==='function')?tcPlayedWeeks():((typeof completedWeeks==='function')?completedWeeks():0);
  return pack.weeks.map(Number).filter(n=>n>0 && n<=wk).sort((a,b)=>a-b);
}
// The window on the boards — the held weeks in the span, or the picked ones — or null for the season.
function laOlWeeks(){
  const held=_laOlHeld(); if(!held.length || typeof getSharedWeekRange!=='function') return null;
  const key=ADV_LEAGUE_RANGE_KEY, s=_laDvpSeason();
  const [lo,hi]=getSharedWeekRange(key, s);
  const picks=(typeof weekPicks==='function') ? weekPicks(key, s) : new Set();
  const weeks=picks.size ? held.filter(w=>picks.has(w)) : held.filter(w=>w>=lo && w<=hi);
  if(!weeks.length || weeks.length>=held.length) return null;       // nothing in it, or all of it: the season
  return weeks;
}
function laOlWeekCardHTML(){
  const held=_laOlHeld(); if(!held.length || typeof weekRangeCardHTML!=='function') return '';
  const key=ADV_LEAGUE_RANGE_KEY, s=_laDvpSeason();
  const [lo,hi]=getSharedWeekRange(key, s);
  const maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(s) : 18;
  const played=held[held.length-1];
  const rail=(typeof renderWeekNumberRail==='function') ? renderWeekNumberRail('wr-week-adv', {pickTeam:key, season:s}) : '';
  return `<div class="la-ol-weeks">${weekRangeCardHTML({
    team:key, season:s, lo, hi, maxWk, played, league:true, active:!!laOlWeeks(), idPrefix:'ol-wr',
    onDrag:(which)=>`laOlWeekDrag('${which}',this.value)`, onCommit:'laOlWeekCommit()', onReset:'laOlWeekReset()', rail,
  })}</div>`;
}
function laOlWeekDrag(which, val){
  const held=_laOlHeld();
  _laOlDrag=_laLeagueWeekDrag('ol-wr', _laOlDrag, held[held.length-1]||18, which, val);
}
function _laOlSetRange(lo, hi){
  const key=ADV_LEAGUE_RANGE_KEY, s=_laDvpSeason();
  _laOlDrag=null;
  setSharedWeekRange(key, s, lo, hi);
  if(typeof setSharedWeekPicks==='function') setSharedWeekPicks(key, s, null);   // a span, not picks
  laRerenderKeepScroll();
}
function laOlWeekCommit(){ const n=_laOlDrag || getSharedWeekRange(ADV_LEAGUE_RANGE_KEY, _laDvpSeason()); _laOlSetRange(n[0], n[1]); }
function laOlWeekReset(){ _laOlSetRange(1, 18); }
// "Last 4": the four latest weeks the block holds — the one-tap read. A second tap gives the season back.
function laOlLastIsOn(n){
  const held=_laOlHeld(), w=laOlWeeks();
  return !!(w && held.length>n && w.length===n && w.join()===held.slice(-n).join());
}
function laOlLast(n){
  const held=_laOlHeld();
  if(laOlLastIsOn(n) || held.length<=n){ laOlWeekReset(); return; }
  _laOlSetRange(held[held.length-n], held[held.length-1]);
}
// The rows: season score (rank) and the stretch's, for every line that played. `weeks` is the
// window (laOlWeeks()) or null, in which case the stretch IS the season and every move is 0.
function _laOlForm(weeks){
  if(typeof _advComputeOlRangeTables!=='function' || typeof _rbRunScoreAndRankFromTable!=='function') return null;
  const season=_laDvpSeason();
  const held=_laOlHeld(); if(!held.length) return null;
  const wk=held[held.length-1];
  const all=_advComputeOlRangeTables(season, 1, wk);
  if(!all || !all.runTbl || !all.passTbl) return null;
  const win=(Array.isArray(weeks) && weeks.length) ? weeks : null;
  const rec=win ? _advComputeOlRangeTables(season, win[0], win[win.length-1], new Set(win)) : all;
  if(!rec || !rec.runTbl || !rec.passTbl) return null;
  const passOf=(tbl,tm)=>{ const r=tbl.passTbl.teams[tm]||{}; const v=r.values&&r.values['Pass Score'], k=r.ranks&&r.ranks['Pass Score'];
    return (v!=null && Number.isFinite(Number(v))) ? {score:Number(v), rank:(k!=null?Number(k):null)} : {score:null, rank:null}; };
  const out=[];
  for(const tm in all.runTbl.teams){
    const runA=_rbRunScoreAndRankFromTable(all.runTbl, tm), runR=_rbRunScoreAndRankFromTable(rec.runTbl, tm);
    const passA=passOf(all, tm), passR=passOf(rec, tm);
    if(runA.score==null && passA.score==null) continue;
    out.push({tm, lo:win?win[0]:1, hi:win?win[win.length-1]:wk, weeks:win, runA, runR, passA, passR,
      dRunRk:(runA.rank!=null && runR.rank!=null) ? runA.rank-runR.rank : null,     // + = climbed
      dPassRk:(passA.rank!=null && passR.rank!=null) ? passA.rank-passR.rank : null});
  }
  return out.length ? out : null;
}
// The Trends pane's two-column board, as a shared helper (the O-Line pane draws the same card).
function _laTwoCols(title,sub,upLbl,upRows,dnLbl,dnRows){
  return `
    <div class="la-ins-bar la-trnd-barhd"><span class="la-ins-lbl la-trnd-lbl">${title}</span><span class="la-ins-sub">${sub}</span></div>
    <div class="card la-trnd-card"><div class="la-trnd-cols">
      <div><div class="la-trnd-h la-trnd-up">${upLbl}</div>${upRows||'<div class="la-ins-sub">nobody in this scope yet</div>'}</div>
      <div><div class="la-trnd-h la-trnd-dn">${dnLbl}</div>${dnRows||'<div class="la-ins-sub">nobody in this scope yet</div>'}</div>
    </div></div>`;
}
// ── The O-Line pane: every line's run blocking and pass protection, a stretch vs the season ──
function laOlineView(s){
  const boards=_laOlFormBoards();
  if(!boards){
    // The boards recompute from the nflverse `ol_weekly` sidecar (74-team-tabs), the same
    // fetch a team card's Advanced tab kicks off when its week-range slider first renders.
    // Nothing else asks for it — so a league that never had a team card opened first sat
    // here forever with a stale "no weeks yet" message even with real weeks already played.
    if(typeof _advEnsureWeeklyLoaded==='function') _advEnsureWeeklyLoaded();
    const olLoading = typeof _advWeeklySeedLoading!=='undefined' && _advWeeklySeedLoading;
    const st=(typeof _laSidecarKick==='function')?_laSidecarKick():null;
    if(olLoading || st==='loading') return `<div class="card la-ins-empty"><div class="empty-body">Loading the weekly offensive-line block…</div></div>`;
    return `<div class="card la-ins-empty"><div class="empty-title">No offensive-line weeks yet</div>
      <div class="empty-body">Every line's run blocking and pass protection by week builds from played games (nflverse play-by-play, FTN and PFR's weekly files) — it lights up once week 1 is in the books and the hosted seed refreshes.</div></div>`;
  }
  return laOlWeekCardHTML() + boards + `<div class="la-note la-note-min">${(typeof tcInfoBtn==='function')?tcInfoBtn('laoline','Reading these boards'):''}</div>`;
}
function _laOlFormBoards(){
  const two=_laTwoCols;
  const win=laOlWeeks();
  const F=_laOlForm(win);
  if(!F) return '';
  const held=_laOlHeld(), wk=held[held.length-1];
  const last4=held.length>4 ? `<span class="la-ol-win"><button class="pos-filter-btn la-ol-last ${laOlLastIsOn(4)?'active':''}" onclick="laOlLast(4)" title="Only the four most recent weeks">Last 4 wks</button></span>` : '';
  const fmt=(x)=> x==null?'—':x.toFixed(1);
  const rk=(r)=> r==null?'':`#${r}`;
  if(!win){
    // The whole season: nothing to compare against — the season so far, best to worst.
    const byRun=[...F].filter(t=>t.runA.score!=null).sort((a,b)=>b.runA.score-a.runA.score);
    const byPass=[...F].filter(t=>t.passA.score!=null).sort((a,b)=>b.passA.score-a.passA.score);
    const runRow=(t,i)=>_laTeamRow(t.tm, `run blocking ${fmt(t.runA.score)} thru wk ${wk}`, _laVerdict(rk(t.runA.rank), 'of 32', t.runA.rank<=10?'la-trnd-up':(t.runA.rank>=23?'la-trnd-dn':'')), t.runA.rank<=10?'pace-ahead':(t.runA.rank>=23?'pace-behind':''), i+1);
    const passRow=(t,i)=>_laTeamRow(t.tm, `pass protection ${fmt(t.passA.score)} thru wk ${wk}`, _laVerdict(rk(t.passA.rank), 'of 32', t.passA.rank<=10?'la-trnd-up':(t.passA.rank>=23?'la-trnd-dn':'')), t.passA.rank<=10?'pace-ahead':(t.passA.rank>=23?'pace-behind':''), i+1);
    const sub = wk<2 ? `the season so far — form against the season arrives at week 2 ${last4}`
      : `the season so far — narrow the weeks above to see form against the season ${last4}`;
    return two(`O-LINE · RUN BLOCKING · THRU WK ${wk}`, sub,
        'BEST', byRun.slice(0,10).map(runRow).join(''), 'WORST', byRun.slice().reverse().slice(0,10).map(runRow).join(''))
      + two(`O-LINE · PASS PROTECTION · THRU WK ${wk}`, 'the season so far (pass score: pressure, hits, hurries, sacks, pocket time)',
        'BEST', byPass.slice(0,10).map(passRow).join(''), 'WORST', byPass.slice().reverse().slice(0,10).map(passRow).join(''));
  }
  const byRun=[...F].filter(t=>t.dRunRk!=null).sort((a,b)=>b.dRunRk-a.dRunRk || (b.runR.score-a.runR.score));
  const byPass=[...F].filter(t=>t.dPassRk!=null).sort((a,b)=>b.dPassRk-a.dPassRk || (b.passR.score-a.passR.score));
  const move=(d)=> d>0?`▲ ${d}`:(d<0?`▼ ${Math.abs(d)}`:'—');
  const runRow=(t,i)=>_laTeamRow(t.tm, `${fmt(t.runA.score)} (${rk(t.runA.rank)}) season → <b>${fmt(t.runR.score)} (${rk(t.runR.rank)})</b>`,
    _laVerdict(move(t.dRunRk), t.dRunRk>0?'spots up':(t.dRunRk<0?'spots down':'no move'), t.dRunRk>0?'la-trnd-up':(t.dRunRk<0?'la-trnd-dn':'')), t.dRunRk>=4?'pace-ahead':(t.dRunRk<=-4?'pace-behind':''), i+1);
  const passRow=(t,i)=>_laTeamRow(t.tm, `${fmt(t.passA.score)} (${rk(t.passA.rank)}) season → <b>${fmt(t.passR.score)} (${rk(t.passR.rank)})</b>`,
    _laVerdict(move(t.dPassRk), t.dPassRk>0?'spots up':(t.dPassRk<0?'spots down':'no move'), t.dPassRk>0?'la-trnd-up':(t.dPassRk<0?'la-trnd-dn':'')), t.dPassRk>=4?'pace-ahead':(t.dPassRk<=-4?'pace-behind':''), i+1);
  const span=_laWeeksLabel(win);
  const n=win.length, games=`${n} week${n===1?'':'s'}`;
  const small = n<=2 ? ` — ${games} is a small sample` : '';
  return two(`O-LINE · RUN BLOCKING · ${span.toUpperCase()}`, `${games} vs the season thru wk ${wk}: who is opening holes right now${small} ${last4}`,
      '▲ SURGING', byRun.filter(t=>t.dRunRk>0).slice(0,10).map(runRow).join(''), '▼ SLIPPING', byRun.filter(t=>t.dRunRk<0).reverse().slice(0,10).map(runRow).join(''))
    + two(`O-LINE · PASS PROTECTION · ${span.toUpperCase()}`, `${games} vs the season: pass score (pressure, hits, hurries, sacks, pocket time)`,
      '▲ SURGING', byPass.filter(t=>t.dPassRk>0).slice(0,10).map(passRow).join(''), '▼ SLIPPING', byPass.filter(t=>t.dPassRk<0).reverse().slice(0,10).map(passRow).join(''));
}
// Team swing: the last 3 weeks (rate3/epa3) against the season (rateA/epaA). With `win`
// (the shared week slider, an array of weeks) the "recent" side is the window's weeks and
// the "season" side is every other week in the pack — the window against the rest, never
// against a season that already holds the window. The array carries `windowed`, `recentW`
// and `baseW` so the board can say which weeks each number is.
function _laTeamTrends(win){
  const pack=_laTeamPack(); if(!pack) return null;
  const ci={}; pack.cols.forEach((c,i)=>ci[c]=i);
  if(ci.off_pass_plays==null || ci.off_epa==null) return null;
  const n=pack.weeks.length;
  const idxAll=[...Array(n).keys()];
  let idx3=idxAll.slice(-3), idxBase=idxAll, windowed=false;
  if(Array.isArray(win) && win.length){
    const set=new Set(win.map(Number));
    const r=idxAll.filter(i=>set.has(Number(pack.weeks[i]))), rest=idxAll.filter(i=>!set.has(Number(pack.weeks[i])));
    if(r.length && rest.length){ idx3=r; idxBase=rest; windowed=true; }
  }
  const get=(rows,set,c)=>set.reduce((a,i)=>a+((rows[i]||[])[ci[c]]||0),0);
  const out=[];
  out.windowed=windowed; out.recentW=idx3.map(i=>Number(pack.weeks[i])); out.baseW=idxBase.map(i=>Number(pack.weeks[i]));
  for(const tm in pack.teams){
    const rows=pack.teams[tm];
    if(!Array.isArray(rows)) continue;
    const passA=get(rows,idxBase,'off_pass_plays'), runA=get(rows,idxBase,'off_run_plays');
    const pass3=get(rows,idx3,'off_pass_plays'), run3=get(rows,idx3,'off_run_plays');
    if(!(passA+runA)) continue;
    const rateA=100*passA/(passA+runA);
    const rate3=(pass3+run3)?100*pass3/(pass3+run3):rateA;
    const epaSumA=get(rows,idxBase,'off_epa'), playsA=get(rows,idxBase,'off_plays');
    const epaSum3=get(rows,idx3,'off_epa'), plays3=get(rows,idx3,'off_plays');
    const epaA=playsA?epaSumA/playsA:0, epa3=plays3?epaSum3/plays3:epaA;
    out.push({tm, rateA, rate3, dRate:rate3-rateA, epaA, epa3, dEpa:epa3-epaA});
  }
  return out.length?out:null;
}
// Real red-zone chances to date, from the live Sleeper season aggregates in HISTORY.
function _laRzOpp(pid){
  const yr=String(TC_SEASON.year);
  const rec=(pid && typeof HISTORY!=='undefined' && HISTORY[pid]) ? HISTORY[pid][yr] : null;
  if(!rec) return null;
  const list=Array.isArray(rec)?rec:[rec]; let opp=0, found=false;
  list.forEach(r=>{ const st=r.stats||{};
    if(st.rec_rz_tgt!=null||st.rush_rz_att!=null){ found=true; opp+=(st.rec_rz_tgt||0)+(st.rush_rz_att||0); } });
  return found?opp:null;
}
// Average remaining-schedule multiplier for a team+position (same 0.90–1.10 scale the
// Lineup Helper uses per week). null when the schedule or DvP table isn't loaded.
function _laRosSched(team, pos, dvp){
  const ins=(typeof TC_INSEASON!=='undefined'&&TC_INSEASON)||null;
  if(!ins || !ins.schedule || !dvp || !team) return null;
  const sch=ins.schedule[String(team).toUpperCase()]; if(!sch) return null;
  const cur=laPlanWeek(); let sum=0, ct=0;
  const nTeams=dvp.codes.length||32;
  for(let w=cur; w<=18; w++){
    const opp=sch[String(w)]; if(!opp) continue;               // bye
    const r=dvp.ranks[opp] && dvp.ranks[opp][pos]; if(!r) continue;
    sum += 1.10 - 0.20*((r-1)/Math.max(1,nTeams-1)); ct++;     // rank 1 = most generous
  }
  return ct ? {mult:sum/ct, games:ct} : null;
}

if(typeof TC_INFO_BOOK!=='undefined'){
  TC_INFO_BOOK.lawinpct={title:'Live win %', body:`
    Current points plus what's still projected to come, weighed against the spread of what's
    left on both rosters. Projections are TripleCrown's \u2014 matchup- and form-adjusted.`};
  TC_INFO_BOOK.laoline={title:'O-line form', body:`
    Every offensive line over a stretch of weeks against its season, both from the same
    week-window recompute the team card's Advanced slider uses. The stretch is the week card
    above the boards — the same league-wide window the Rankings board and the Defenses lens
    filter on, so weeks set here are the weeks there; <b>Last 4 wks</b> is the one-tap read.
    <b>Run blocking</b> is the rushing fan's score: the line's league rank on stuff rate,
    explosive rate, yards per rush, yards before and after contact, first-down rate, broken
    tackles, rush yards over expected, box counts and time to the line, averaged.
    <b>Pass protection</b> is the windowed pass score: pressure, hit, hurry and sack rates,
    non-QB sacks, no-blitz pressure and pocket time. Rows read season score (rank) → stretch
    score (rank); the move on the right is rank spots gained or lost. Fields PFR has not
    published yet are left out, never counted as zero. With the card on the whole season the
    boards show the season so far, best to worst.`};
  TC_INFO_BOOK.laprimer={title:'Playoff primer', body:`
    For every NFL offense, the defenses it meets in the fantasy playoffs. Each game is scored as
    the fantasy points that defense allows to the position, per game under your league's
    scoring, minus the league average — so <b>+3.0</b> is a matchup worth three points a game
    more than an average one. The road score is the weighted average of those games, with
    <b>championship week counting 1.5×</b> the rounds before it: a soft final matters more than
    a soft first round, because the first round you only have to survive.
    The weeks are your synced league's own playoff weeks; without a league, 15 through 17.
    Opponent numbers are season to date, so they keep moving until the games are played.
    With a league synced, ★ marks your players, grey ones are rostered, and the rest are on the wire.
    <b>D/ST</b> (when your league starts a defense) reads the other way round: the road is the
    offenses that unit meets, scored by what opposing defenses average against each of them.
    Tap a team for everyone that road touches, with a projection for each playoff week.`};
  TC_INFO_BOOK.ladvpadj={title:'Adjust for opponent', body:`
    Raw points allowed blame a defense for its schedule: give up 27 to the best quarterback in
    the league and you look soft, hold a backup to 12 and you look stout. With the box ticked,
    every game is measured against what <b>that offense normally scores at the position in its
    other games</b>. Allow 27 to a passer who averages 26 and you were a point worse than
    expected; allow 18 to one who averages 11 and you were seven worse. A defense's number is
    the league average plus its average miss, so it still reads as points per game and the
    ranks, colours and the Playoffs lens all follow it. The raw figure stays under each cell.
    Early in the season the baselines are thin, so the adjusted ranks move more than the raw ones.`};
  TC_INFO_BOOK.ladvp={title:'Defense vs position', body:`
    Fantasy points allowed per game to each position, under your league's scoring.
    <b style="color:#00d4aa">Green</b> = easy matchup (allows the most points),
    <b style="color:#ff6b6b">red</b> = tough. Tap a column to sort; #1 = easiest matchup.
    <b>Players</b> flips the same table around: the player pool ranked by THIS week's
    matchup-adjusted projection — the Lineup pane's exact math (35% season projection,
    30% season to date, 35% last-3 form, ±10% by the defense faced), byes and ruled-out
    players zeroed. With a league synced, ★ marks your players and rostered ones grey
    out — the top ungreyed rows are the week's waiver list.
    <b>to D/ST</b> turns the question on the offense: the fantasy points opposing defenses
    average against it, so #1 is the offense to stream a defense against. It shows when your
    league starts a defense and is never opponent-adjusted.
    With a position picked, tap a team for the players who face it, this week through the playoffs.`};
}
