// ═════════════════════════════════════════════════════════════════════════════
// Live current-season stats — once the season starts, the current season becomes
// a normal reference season, fed from Sleeper as the weeks complete.
//
// One season-aggregate call per completed week writes history-shaped records into
// HISTORY[pid][year], so everything that already understands a past season —
// buildSeedFromHistory, player cards, red-zone/air-yard columns, per-game math —
// lights up for the season in progress with zero new assembly code. The working
// projection set (workingProj/projSeed) is never touched: same isolation contract
// as backgroundRefreshADP.
// ═════════════════════════════════════════════════════════════════════════════

// Pure: Sleeper season-aggregate rows → history-shaped records. Each record's stats
// object holds the RAW Sleeper blob (rec_rz_tgt, rec_air_yd, …) overlaid with the
// mapped names buildSeedEntry reads (receiving_yards, games_played, …) so both the
// seed assembler and the opportunity/red-zone readers find what they need.
function liveSeasonRecordsFromRows(rows){
  const records=[];
  (Array.isArray(rows)?rows:[]).forEach(row=>{
    const n=normalizeSleeperRow(row);
    if(!n.pid || !POS_KEEP[n.pos]) return;
    const raw=row.stats||{};
    const stats=Object.assign({}, raw, n.stats);
    const gp=Number(stats.games_played||0);
    const involved=gp>0 || stats.passing_attempts||stats.rushing_attempts||stats.receiving_targets||stats.receptions;
    if(!involved) return;
    const snap=(raw.off_snp!=null && raw.tm_off_snp>0) ? raw.off_snp/raw.tm_off_snp : null;
    records.push({pid:n.pid, team:n.team, pos:n.pos, name:n.name,
      games_played:gp, games_started:Number(stats.games_started||raw.gs||0),
      snap_pct:snap, stats});
  });
  return records;
}

var _liveSeasonRetryTimer = null;
var _liveSeasonWeek = -1;   // last completedWeeks() we fetched for — also the UI cache epoch
var _liveSeasonAt = 0;      // when we last fetched — the aggregate moves DURING games
var _liveSeasonBusy = false;
var _liveSeasonSig = '';
// djb2 over the serialized rows — a few milliseconds for a few megabytes, once a minute.
function _tcRowsFingerprint(rows){
  let s; try{ s=JSON.stringify(rows); }catch(e){ return String(Date.now()); }
  let h=5381; for(let i=0;i<s.length;i++){ h=((h<<5)+h+s.charCodeAt(i))|0; }
  return `${s.length}:${h}`;
}
// The completedWeeks() latch alone froze the season opener: completedWeeks() is 0 for all
// of week 1, so one successful Thursday fetch latched and Sunday never refetched. Completed
// weeks are immutable, but the aggregate always carries the week IN PROGRESS too — so the
// latch only holds for a short TTL while the season is live.
var _LIVE_SEASON_TTL = 5*60*1000;
// While games are being played the aggregate moves play by play: refresh every minute
// (Sleeper's season endpoint updates live) instead of every five.
var _LIVE_SEASON_TTL_INGAME = 50*1000;
function liveSeasonTtl(){ return (typeof tcGamesLive==='function' && tcGamesLive()) ? _LIVE_SEASON_TTL_INGAME : _LIVE_SEASON_TTL; }
function liveSeasonEpoch(){ return _liveSeasonWeek < 0 ? 0 : _liveSeasonWeek; }
// While the user is ON the live season view, keep it breathing: a gentle poll that the
// TTL makes cheap (one aggregate call at most every 5 minutes), paused when hidden.
var _liveSeasonPollTimer = null;
function liveSeasonPollSync(){
  const on = typeof tcIsLiveSeason==='function' && typeof activeSeason!=='undefined'
    && tcIsLiveSeason(activeSeason)
    && (typeof document==='undefined' || document.visibilityState!=='hidden');
  // window.setInterval on purpose: only a real browser polls — the node test
  // harnesses stub window bare, and a live 3-minute timer there hangs the process.
  if(on && !_liveSeasonPollTimer && typeof window!=='undefined' && typeof window.setInterval==='function'){
    // A one-minute tick; the TTL decides whether it fetches (every minute during games,
    // every five otherwise). The tick also keeps the week board — the "games on" signal —
    // current, whichever view is open.
    _liveSeasonPollTimer = window.setInterval(()=>{
      if(typeof tcWeekBoard==='function'){ try{ tcWeekBoard(); }catch(e){} }
      refreshLiveSeasonStats().catch(()=>{});
    }, 60*1000);
  } else if(!on && _liveSeasonPollTimer){
    clearInterval(_liveSeasonPollTimer); _liveSeasonPollTimer = null;
  }
}
if(typeof document!=='undefined' && document.addEventListener){
  document.addEventListener('visibilitychange', ()=>{
    liveSeasonPollSync();
    if(document.visibilityState!=='hidden' && typeof tcIsLiveSeason==='function'
       && typeof activeSeason!=='undefined' && tcIsLiveSeason(activeSeason))
      refreshLiveSeasonStats().catch(()=>{});
  });
}

// Fetch this season's aggregate stats and fold them into HISTORY. Idempotent: refetches at
// most once per completed week (force overrides). Writes ONLY HISTORY / HISTORY_SEASONS /
// seasonStatsCache — never the working projections.
async function refreshLiveSeasonStats(force){
  if(typeof hasSeasonStarted!=='function' || !hasSeasonStarted()) return false;
  const yr = String(TC_SEASON.year);
  if(!force && _liveSeasonWeek === completedWeeks()
     && (Date.now()-_liveSeasonAt) < liveSeasonTtl()) return false;
  if(_liveSeasonBusy) return false;
  _liveSeasonBusy = true;
  try{
    // Time machine: the season-aggregate endpoint would leak the whole (finished) season, so
    // rebuild the aggregate from the weeks that were complete as of the frozen week.
    // Sleeper's season aggregate lags the games (a Sunday final showed nothing for the team
    // until the next day); the per-week endpoint moves play by play. So the live season is
    // the sum of its weeks: completed weeks from the cache, the week in progress refetched
    // (it may be empty before kickoff). Time machine: only the weeks complete as of the
    // frozen week. The aggregate endpoint stays as the fallback if a week won't load.
    const tm = typeof tcTimeMachine==='function' && tcTimeMachine();
    const liveWeek = tm ? completedWeeks() : Math.max(completedWeeks(), Number(TC_SEASON.week||0));
    let rows = await liveSeasonRowsThroughWeek(yr, liveWeek, tm ? {byTeam:true} : {optional:[liveWeek], byTeam:true});
    if(rows===null && tm){
      // Partial fetch — keep last good data and quietly try again in a bit.
      if(!_liveSeasonRetryTimer) _liveSeasonRetryTimer=setTimeout(()=>{ _liveSeasonRetryTimer=null; refreshLiveSeasonStats(true).catch(()=>{}); }, 45000);
      return false;
    }
    if(!tm && (rows===null || !rows.length)) rows = await sleeperFetch(SLEEPER_STATS_URL(yr));
    const records = liveSeasonRecordsFromRows(rows);
    if(!records.length) return false;
    // The aggregate is re-read every minute during games, but between plays it is the same
    // payload; rebuilding the season and repainting Rankings for an identical read was the
    // one big job the phone did each minute. A cheap fingerprint of the rows says whether
    // anything moved.
    const sig=`${yr}|${liveWeek}|${_tcRowsFingerprint(rows)}`;
    if(sig===_liveSeasonSig){ _liveSeasonWeek = completedWeeks(); _liveSeasonAt = Date.now(); return true; }
    _liveSeasonSig=sig;
    const byPid={};
    records.forEach(r=>{ (byPid[r.pid]=byPid[r.pid]||[]).push({team:r.team, pos:r.pos, name:r.name,
      games_played:r.games_played, games_started:r.games_started, snap_pct:r.snap_pct, stats:r.stats}); });
    for(const pid in byPid){ if(byPid[pid].length>1) byPid[pid].sort((x,y)=>(y.games_played||0)-(x.games_played||0)); }
    // Replace this season's records wholesale — live data supersedes the previous pull.
    for(const pid in byPid){ (HISTORY[pid]=HISTORY[pid]||{})[yr]=byPid[pid]; }
    if(HISTORY_SEASONS.indexOf(yr)<0) HISTORY_SEASONS.unshift(yr);
    delete seasonStatsCache[yr];   // stale assembly — rebuilt from HISTORY on next view
    _liveSeasonWeek = completedWeeks();
    _liveSeasonAt = Date.now();
    if(typeof renderSeasonTabs==='function') renderSeasonTabs();
    if(activeSeason===yr){
      const built=buildSeedFromHistory(yr);
      if(built){
        seasonStatsCache[yr]=built; SEED=built;
        if(typeof invalidateBuildPlayerCache==='function') invalidateBuildPlayerCache();
        // In-game refreshes land every minute: repaint in place, scroll where it was.
        const repaint=()=>{ if(currentPhase==='Rankings') renderRankings(); else if(currentTeam) renderContent(); };
        if(typeof tcPreserveViewScroll==='function') tcPreserveViewScroll(repaint, ['.rankings-table-wrap','.sr-table-wrap']); else repaint();
      }
    }
    return true;
  }catch(e){ return false; }   // offline / CORS / preseason quirk — try again next trigger
  finally{ _liveSeasonBusy=false; }
}

// Season-to-date aggregate built from per-week rows (weeks 1..maxWeek). Counting stats sum;
// games = weeks with gp>0; team/position follow the latest week. Used by the time machine
// and usable as a fallback whenever the aggregate endpoint is behind the weekly feed.
async function liveSeasonRowsThroughWeek(season, maxWeek, opts){
  const weeks=[]; for(let w=1; w<=Math.max(0,maxWeek); w++) weeks.push(w);
  if(!weeks.length) return [];
  // `optional` weeks (the one in progress) may come back empty — before kickoff there is
  // nothing to sum — without failing the build; completed weeks must all land.
  // A week is missing only when its pull FAILED (null): an empty array is Sleeper's honest
  // "no stats for that week" and retrying it changes nothing. An all-empty season returns
  // null so the caller falls back to the aggregate endpoint.
  const optional=new Set((opts && opts.optional) || []);
  const byTeam=!!(opts && opts.byTeam);
  const isMissing=(w,i)=>!Array.isArray(perWeek[i]);
  // These are big responses; on a phone one or two routinely time out or hit a 429. A season
  // aggregate built from 3 of 9 weeks poisons everything downstream (pace said "3 gms played",
  // the Live view showed a third of a season), so: retry the misses with a pause, and if any
  // week STILL failed, return null — the caller keeps last good data and tries again later.
  // The completed weeks never change, yet every launch used to pull and parse all of them
  // (2MB apiece) to add them up again. Their sum is kept — in memory for the minute-by-minute
  // refresh during games, on the device between launches — so a launch reads one saved sum
  // and fetches only the week in progress.
  const live = String(season)===String(TC_SEASON.year) && !(typeof tcTimeMachine==='function' && tcTimeMachine());
  const doneWeeks = live ? weeks.filter(w=>_weekIsCompleted(season, w)) : [];
  const openWeeks = weeks.filter(w=>doneWeeks.indexOf(w)<0);
  const baseKey = `live-agg|${season}|${doneWeeks.length}`;
  if(live && doneWeeks.length>=2 && openWeeks.every(w=>optional.has(w))){
    let base = (_liveAggBase.key===baseKey) ? _liveAggBase.agg : null;
    if(!base){
      const kept = await tcLocalGet(baseKey);
      if(kept && kept.v===_LIVE_AGG_V && kept.at && (Date.now()-kept.at)<_WEEK_UNSETTLED_TTL && kept.agg && Object.keys(kept.agg).length){ base=kept.agg; _liveAggBase={key:baseKey, agg:base}; }
    }
    if(base){
      const cur = await fetchWeekRange(season, openWeeks, null);
      const agg = {};
      for(const pid in base){ const a=base[pid]; agg[pid]=Object.assign({}, a, {stats:Object.assign({}, a.stats)}); }
      cur.forEach((rows,i)=>_liveAggAdd(agg, rows, openWeeks[i]));
      return _liveAggRows(agg, byTeam);
    }
  }
  let perWeek = await fetchWeekRange(season, weeks, null);
  // A failed pull of the week in progress is "nothing yet" — never a retry with a pause.
  weeks.forEach((w,i)=>{ if(optional.has(w) && !Array.isArray(perWeek[i])) perWeek[i]=[]; });
  for(let attempt=0; attempt<2; attempt++){
    const missing = weeks.filter(isMissing);
    if(!missing.length) break;
    await new Promise(r=>setTimeout(r, 1200*(attempt+1)));
    const retry = await fetchWeekRange(season, missing, null);
    missing.forEach((w,j)=>{ const i=weeks.indexOf(w); if(Array.isArray(retry[j])) perWeek[i]=retry[j]; });
  }
  if(weeks.some(isMissing)) return null;
  if(!perWeek.some(rows=>Array.isArray(rows) && rows.length)) return null;
  const agg = {};
  let saved = false;
  weeks.forEach((w,i)=>{
    // every completed week is in: keep their sum before the week in progress is added
    if(!saved && live && doneWeeks.length>=2 && i===doneWeeks.length && openWeeks.every(x=>optional.has(x))
       && doneWeeks.every((d,j)=>weeks[j]===d && Array.isArray(perWeek[j]) && perWeek[j].length)){
      saved = true;
      const keep = {};
      for(const pid in agg){ const a=agg[pid]; keep[pid]=Object.assign({}, a, {stats:Object.assign({}, a.stats)}); }
      _liveAggBase = {key:baseKey, agg:keep};
      tcLocalPut(baseKey, {v:_LIVE_AGG_V, at:Date.now(), agg:keep});
      if(doneWeeks.length>2) tcLocalDel(`live-agg|${season}|${doneWeeks.length-1}`);
    }
    _liveAggAdd(agg, perWeek[i], w);
  });
  return _liveAggRows(agg, byTeam);
}
var _LIVE_AGG_V = 3;   // 2: summed per player AND team · 3: quarterback starts
var _liveAggBase = { key:null, agg:null };
const _LIVE_SUM_SKIP = /^(pos_rank_|rank_|.*_ypr$|.*_ypt$|.*_ypa$|.*_ypc$|.*_lng$|.*_pct$|.*_rate$)/;
var _SUM_SKIP_MEMO = {};   // a few hundred stat names, tested a few hundred thousand times a build
// The sum is kept per player AND team: Sleeper's weekly rows carry the team a player was on
// that week, so a mid-season move (a receiver traded in week 10) leaves two stints — what he
// did for each club — instead of a whole season credited to wherever he is now.
function _liveAggAdd(agg, rows, week){
  (Array.isArray(rows)?rows:[]).forEach(row=>{
    const pid=row.player_id; if(!pid) return;
    const st=row.stats||{}; if(!Object.keys(st).length) return;
    const key=pid+'|'+(row.team||'');
    const a = agg[key] = agg[key] || { player_id:pid, player:row.player, team:row.team, position:row.position, stats:{}, _weeks:0, _starts:0, _last:0 };
    a.position=row.position||a.position; if(row.player) a.player=row.player;
    if(week!=null && Number(week)>=a._last) a._last=Number(week);
    for(const k in st){
      const v=st[k]; if(typeof v!=='number' || !Number.isFinite(v)) continue;
      let skip=_SUM_SKIP_MEMO[k]; if(skip===undefined) skip=_SUM_SKIP_MEMO[k]=_LIVE_SUM_SKIP.test(k);
      if(skip) continue;
      a.stats[k]=(a.stats[k]||0)+v;
    }
    if((st.gp||0)>0) a._weeks++;   // played, not merely active on the roster
    if(tcQbStarted(st)) a._starts=(a._starts||0)+1;   // led the offense (read for quarterbacks only)
  });
}
// byTeam: one row per stint (the team pages). Otherwise one row per player — the stints
// folded back into a season line under the team he was last on (the leaders, the rankings).
function _liveAggRows(agg, byTeam){
  let list=Object.values(agg);
  if(!byTeam){
    const byPid={};
    list.sort((x,y)=>(x._last||0)-(y._last||0)).forEach(a=>{
      const m=byPid[a.player_id];
      if(!m){ byPid[a.player_id]=a; return; }
      for(const k in a.stats) m.stats[k]=(m.stats[k]||0)+a.stats[k];
      m._weeks+=a._weeks; m._starts=(m._starts||0)+(a._starts||0); m._last=a._last;
      if(a.team) m.team=a.team; if(a.position) m.position=a.position; if(a.player) m.player=a.player;
    });
    list=Object.values(byPid);
  }
  return list.map(a=>{
    // A quarterback's games are the games he led: a backup's four mop-up appearances are not
    // four games. The appearances stay beside it (gp_app).
    const qb=String(a.position||(a.player&&a.player.position)||'').toUpperCase()==='QB';
    a.stats.gp = qb ? (a._starts||0) : a._weeks;
    if(qb) a.stats.gp_app=a._weeks;
    delete a._weeks; delete a._starts; delete a._last; if(a.stats.rec>0) a.stats.rec_ypr=+(a.stats.rec_yd/a.stats.rec).toFixed(2); if(a.stats.rush_att>0) a.stats.rush_ypa=+(a.stats.rush_yd/a.stats.rush_att).toFixed(2); return a; });
}
// The truncated aggregate is the honest one whenever the sum of weeks is what's wanted —
// use it for the frozen build; live seasons still use the single aggregate endpoint.

// ── Per-week league-wide stats (weekly trends, DvP, matchup context) ─────────
// Completed weeks are immutable, so they cache forever: in-memory first, then the
// Cache API (its own quota — never squeezes the localStorage session store; simply
// absent on file://, which degrades to memory-only).
var _weekStatsMem = {};
const TC_WEEKS_CACHE = 'tc-sleeper-weeks-v1';
function _weekIsCompleted(season, week){
  const cur = String(TC_SEASON.year);
  if(String(season)!==cur) return Number(season)<Number(cur);
  return week <= completedWeeks();
}
var _weekStatsAt = {};
var _WEEK_UNSETTLED_TTL = 24*60*60*1000;
var _WEEK_LIVE_TTL = 45*1000;   // the week in progress moves play by play
async function fetchWeekStats(season, week, pos){
  const key = `${season}|${week}|${pos||''}`;
  if(_weekStatsMem[key] && (_weekIsCompleted(season, week) || (Date.now()-(_weekStatsAt[key]||0)) < _WEEK_LIVE_TTL)) return _weekStatsMem[key];
  const url = SLEEPER_WEEK_STATS_URL(season, week, pos);
  let cache=null, stale=null;
  if(_weekIsCompleted(season, week)){
    try{ if(typeof caches!=='undefined') cache = await caches.open(TC_WEEKS_CACHE); }catch(e){ cache=null; }
  }
  if(cache){
    // A week's numbers still move for a few days after it ends (stat corrections). A copy
    // saved once a LATER week had also finished is final; one saved sooner is good for a day.
    try{
      const hit=await cache.match(url);
      if(hit){
        const doneThen=Number(hit.headers.get('X-TC-Done')||0), at=Number(hit.headers.get('X-TC-At')||0);
        const cur=String(season)===String(TC_SEASON.year);
        const settled = !cur || doneThen>Number(week) || (!at && Number(week)<completedWeeks());
        if(settled || (at && (Date.now()-at)<_WEEK_UNSETTLED_TTL)){ const rows=await hit.json(); _weekStatsMem[key]=rows; return rows; }
        stale=hit;
      }
    }catch(e){}
  }
  let rows;
  try{ rows = await sleeperFetch(url); }
  catch(e){
    if(!stale) throw e;
    try{ rows=await stale.json(); _weekStatsMem[key]=rows; return rows; }catch(_e){ throw e; }   // offline: yesterday's copy beats none
  }
  // Only memoize real data: caching a failed/empty pull would freeze the failure for the
  // whole session (every retry would "succeed" with nothing).
  if(!(Array.isArray(rows) && rows.length)) return rows;
  _weekStatsMem[key]=rows; _weekStatsAt[key]=Date.now();
  if(cache && Array.isArray(rows) && rows.length){
    try{ await cache.put(url, new Response(JSON.stringify(rows), {headers:{'Content-Type':'application/json', 'X-TC-At':String(Date.now()),
      'X-TC-Done':String(String(season)===String(TC_SEASON.year) ? completedWeeks() : 99)}})); }catch(e){}
  }
  return rows;
}
// Bounded fan-out: run week fetches through a fixed-width promise pool. Failed weeks
// resolve null so one bad fetch never sinks the batch.
async function _tcPool(tasks, width){
  const out=new Array(tasks.length); let i=0;
  async function worker(){ while(i<tasks.length){ const k=i++; out[k]=await tasks[k]().catch(()=>null); } }
  await Promise.all(Array.from({length:Math.min(width||3, tasks.length)}, worker));   // 3-wide: phones and Sleeper rate limits both prefer it
  return out;
}
async function fetchWeekRange(season, weeks, pos){
  return _tcPool(weeks.map(w=>()=>fetchWeekStats(season, w, pos)), 3);
}
