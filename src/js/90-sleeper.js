// ═════════════════════════════════════════════════════════════════════════════
// Sleeper live data integration
// ═════════════════════════════════════════════════════════════════════════════
const SLEEPER_STAT_MAP = {
  pass_yd:'passing_yards', pass_td:'passing_touchdowns', pass_att:'passing_attempts',
  pass_cmp:'passing_completions', pass_int:'interceptions_thrown',
  rush_yd:'rushing_yards', rush_td:'rushing_touchdowns', rush_att:'rushing_attempts',
  rec:'receptions', rec_yd:'receiving_yards', rec_td:'receiving_touchdowns',
  rec_tgt:'receiving_targets', fum_lost:'fumbles_lost', gp:'games_played',
  pass_2pt:'passing_2pt', rush_2pt:'rushing_2pt', rec_2pt:'receiving_2pt', fum:'fumbles',
  adp_std:'adp', adp_ppr:'adp_ppr', adp_half_ppr:'adp_half_ppr', adp_2qb:'adp_2qb',
};
const POS_KEEP = {QB:1,RB:1,WR:1,TE:1};

async function sleeperFetch(url, opts){
  // Guard against a stalled connection hanging a load forever (which would strand the
  // seasonLoading flag and block further season clicks). AbortController enforces a cap.
  const ctrl = (typeof AbortController!=='undefined') ? new AbortController() : null;
  const timer = ctrl ? setTimeout(()=>ctrl.abort(), 20000) : null;
  const _dev = (typeof TC_DEV_MODE!=='undefined' && TC_DEV_MODE);
  const t0 = _dev ? performance.now() : 0;
  try{
    // fresh: a live read (the scoreboard, a live game's summary) must not come back from the
    // browser's cache — ESPN sends max-age=9, longer than the tracker's poll
    const res = await fetch(url, {headers:{'Accept':'application/json'}, signal: ctrl?ctrl.signal:undefined, cache:(opts&&opts.fresh)?'no-store':undefined});
    if(!res.ok) throw new Error(`Sleeper ${res.status}`);
    const data = await res.json();
    if(_dev) try{ console.info(`[fetch] ${(performance.now()-t0).toFixed(0)}ms  ${url}`); }catch(_e){}
    return data;
  }catch(e){
    if(_dev) try{ console.warn(`[fetch] FAILED (${e.message})  ${url}`); }catch(_e){}
    if(e && e.name==='AbortError') throw new Error('request timed out');
    throw e;
  }finally{
    if(timer) clearTimeout(timer);
  }
}

// Load (and cache in-memory) the big Sleeper player DB — fetched at most once.
// Keep ALL skill players (even currently teamless / retired) so historical seasons
// can still resolve a player's name even if they're no longer rostered.
// `silent` suppresses the loading toast for background boots (seed already loaded).
// Concurrent callers share a single in-flight promise: without this, a slow/pending
// background load could be awaited by a season click, stranding it (and the season's
// seasonLoading guard) until that fetch resolved. On rejection we clear the promise so
// a later call can retry.
var _sleeperPlayersAt = 0;   // when the DB last landed (injury designations ride on it)
// ── A small on-device store for data the app has already worked out ──────────
// The Cache API holds megabytes without touching the localStorage session store. Absent on
// file:// and in private modes that refuse it — every caller treats a miss as "not kept".
var TC_LOCAL_CACHE = 'tc-local-v1';
var TC_PLAYERS_KEY = 'sleeper-players', TC_PLAYERS_KEEP_MS = 7*24*60*60*1000;
function _tcLocalUrl(key){ return './__tc_local/'+encodeURIComponent(key); }
async function tcLocalGet(key){
  try{
    if(typeof caches==='undefined' || !caches || typeof caches.open!=='function') return null;
    const c=await caches.open(TC_LOCAL_CACHE), hit=await c.match(_tcLocalUrl(key));
    return hit ? await hit.json() : null;
  }catch(e){ return null; }
}
async function tcLocalPut(key, value){
  try{
    if(typeof caches==='undefined' || !caches || typeof caches.open!=='function' || typeof Response==='undefined') return false;
    const c=await caches.open(TC_LOCAL_CACHE);
    await c.put(_tcLocalUrl(key), new Response(JSON.stringify(value), {headers:{'Content-Type':'application/json'}}));
    return true;
  }catch(e){ return false; }
}
async function tcLocalDel(key){
  try{ if(typeof caches==='undefined' || !caches) return; const c=await caches.open(TC_LOCAL_CACHE); await c.delete(_tcLocalUrl(key)); }catch(e){}
}
async function loadSleeperPlayers(silent, force){
  if(sleeperPlayers && !force) return sleeperPlayers;
  if(sleeperPlayersPromise && !force) return sleeperPlayersPromise;   // a load is already running — reuse it
  if(!silent) toast('Fetching Sleeper player database…');
  sleeperPlayersPromise = (async()=>{
    // The DB is 2.5MB on the wire and 15MB to parse, and it changes slowly. The slimmed copy
    // from the last launch serves this one at once; a copy older than the staleness window
    // is still shown, then replaced in the background once the app is up.
    if(!force){
      const kept = await tcLocalGet(TC_PLAYERS_KEY);
      if(kept && kept.at && kept.slim && typeof kept.slim==='object' && (Date.now()-kept.at) < TC_PLAYERS_KEEP_MS && Object.keys(kept.slim).length>1000){
        sleeperPlayers = kept.slim;
        _sleeperPlayersAt = kept.at;
        buildSleeperNameIndex();
        if(typeof scrubGhostRosters==='function') scrubGhostRosters();
        if(typeof window!=='undefined' && typeof window.setTimeout==='function')
          window.setTimeout(()=>{ try{ refreshSleeperPlayersIfStale(); }catch(e){} }, 5000);
        return kept.slim;
      }
    }
    const raw = await sleeperFetch(SLEEPER_PLAYERS_URL);
    const slim = {};
    for(const pid in raw){
      const p = raw[pid];
      // Keep all individual players (skill + defensive + K) so their cards resolve; exclude only
      // team defenses ('DEF'). Seed/roster logic still filters to POS_KEEP separately.
      if(!p.position || p.position==='DEF') continue;
      slim[pid] = {
        player_id:pid, name:`${p.first_name||''} ${p.last_name||''}`.trim(),
        pos:p.position, team:p.team||null, age:p.age||null, years_exp:p.years_exp,
        height:p.height||null, weight:p.weight||null, college:p.college||null,
        number:(p.number!=null?p.number:null), espn_id:(p.espn_id!=null?String(p.espn_id):null),
        // Roster-truth fields for the projection path. Sleeper's DB leaves some long-retired
        // players looking Active on a team (Roethlisberger: team=PIT, active=true, years after
        // retiring), so team/active/status alone aren't enough — a depth-chart slot or recent
        // news separates real roster members from ghosts.
        active:(p.active!==false), status:p.status||null,
        dcp:p.depth_chart_position||null, news:(p.news_updated!=null?p.news_updated:null),
        // In-season: injury designation for badges/lineup gating, and the gsis id that maps
        // this player onto nflverse weekly data (both absent = those features quietly no-op).
        injury_status:p.injury_status||null, injury_note:p.injury_notes||p.injury_note||null,
        injury_body_part:p.injury_body_part||null,
        gsis_id:(p.gsis_id!=null?String(p.gsis_id).trim():null),
      };
    }
    sleeperPlayers = slim;
    _sleeperPlayersAt = Date.now();
    buildSleeperNameIndex();
    // Player DB just landed: scrub any ghost rosters loaded from a stale seed or a restored
    // session (see scrubGhostRosters — this is the half of the race where the DB arrives
    // after the session restore).
    if(typeof scrubGhostRosters==='function') scrubGhostRosters();
    tcLocalPut(TC_PLAYERS_KEY, {at:_sleeperPlayersAt, slim});
    return slim;
  })();
  try{
    return await sleeperPlayersPromise;
  }catch(e){
    sleeperPlayersPromise = null;   // clear so a later attempt can retry
    throw e;
  }
}

// name(+pos) → player_id, so imported players (or any without an id) can be matched to a
// Sleeper player_id and therefore get a Sleeper headshot.
let sleeperNameIdx=null;
// Whitespace is collapsed BEFORE the suffix is stripped (a trailing space used to keep "Jr" on
// the key) and a curly apostrophe is dropped like a straight one. The builders' _norm /
// _norm_name do exactly the same — the keys have to agree.
function normName(s){ return (s||'').toLowerCase().replace(/[.'’\-]/g,'').replace(/\s+/g,' ').trim().replace(/\s(jr|sr|ii|iii|iv|v)$/,''); }
// name → pid, and name|POS → pid. The table holds every player Sleeper has ever listed, so a
// name is often two people (Lamar Jackson the quarterback and a defensive back; an active
// receiver and a retired one). Last-one-wins handed the name to whichever id was larger.
// Now the man a fantasy app most likely means keeps it: on a roster today beats not, a
// fantasy position beats a non-fantasy one; only a true tie still goes to the later id.
let sleeperNamePos=null;     // name → the positions listed under it (for resolvePlayerId)
function _sleeperNameRank(p){
  const rostered = p && p.active!==false && !!p.team;
  const fantasy = p && /^(QB|RB|WR|TE|K)$/.test(String(p.pos||''));
  return (rostered?2:0) + (fantasy?1:0);
}
function buildSleeperNameIndex(){
  sleeperNameIdx={}; sleeperNamePos={};
  if(!sleeperPlayers) return;
  const put=(key, pid, p)=>{
    const old=sleeperNameIdx[key];
    if(old==null || _sleeperNameRank(p) >= _sleeperNameRank(sleeperPlayers[old])) sleeperNameIdx[key]=pid;
  };
  for(const pid in sleeperPlayers){
    const p=sleeperPlayers[pid], n=normName(p.name);
    put(n, pid, p);
    if(p.pos){
      put(n+'|'+p.pos, pid, p);
      const list=(sleeperNamePos[n]=sleeperNamePos[n]||[]);
      if(list.indexOf(p.pos)<0) list.push(p.pos);
    }
  }
}
// Resolve a player_id from a name (and optional position). Returns null if no match.
// With a position: that exact label first; then another label of the same position FAMILY
// (a caller's "RT" is Sleeper's "OT", "DB" is "CB"); and the bare name only when the man it
// reaches is not plainly someone else — "Jonah Williams, RT" must not open the defensive
// lineman Jonah Williams.
function resolvePlayerId(name,pos){
  if(!sleeperNameIdx) buildSleeperNameIndex();
  if(!sleeperNameIdx) return null;
  const n=normName(name);
  if(!pos) return sleeperNameIdx[n] || null;
  if(sleeperNameIdx[n+'|'+pos]) return sleeperNameIdx[n+'|'+pos];
  if(!sleeperNamePos || !sleeperNamePos[n]) return sleeperNameIdx[n] || null;   // nobody of that name has a position to compare
  const fam=(typeof NAME_POS_FAMILY!=='undefined') ? NAME_POS_FAMILY : {};
  const want=fam[String(pos).toUpperCase()];
  if(want && sleeperNamePos && sleeperNamePos[n]){
    const q=sleeperNamePos[n].find(x=>fam[String(x).toUpperCase()]===want);
    if(q) return sleeperNameIdx[n+'|'+q];
  }
  const bare=sleeperNameIdx[n] || null;
  if(bare && want){
    const got=fam[String((sleeperPlayers[bare]||{}).pos||'').toUpperCase()];
    if(got && got!==want) return null;
  }
  return bare;
}

// Pull season team + identity off the stat/projection row itself, since a player's
// team changes year to year. The row's `team` is the team they were on THAT season.
function normalizeSleeperRow(row){
  const s = row.stats||{}; const out={};
  for(const k in SLEEPER_STAT_MAP){ if(s[k]!=null) out[SLEEPER_STAT_MAP[k]] = s[k]; }
  // ADP lives under stats (adp_ppr, adp_half_ppr, adp_2qb, adp_std, …); 999 = unranked.
  const adp = {
    adp_std: s.adp_std!=null ? s.adp_std : 999,
    adp_ppr: s.adp_ppr!=null ? s.adp_ppr : 999,
    adp_half_ppr: s.adp_half_ppr!=null ? s.adp_half_ppr : 999,
    adp_2qb: s.adp_2qb!=null ? s.adp_2qb : 999,
    adp: (s.adp_ppr!=null ? s.adp_ppr : (s.adp_std!=null ? s.adp_std : 999)),
  };
  return {
    stats:out, pid:String(row.player_id),
    team: row.team || null,
    pos: row.position || (row.player&&row.player.position) || null,
    name: (row.player && `${row.player.first_name||''} ${row.player.last_name||''}`.trim()) || null,
    adp,
  };
}

// Build a SEED-shaped object {team:{QB/RB/WR/TE:[...]}} from a per-season index.
// The index is keyed by player_id; each value carries that SEASON's team/pos/name/stats,
// so a player lands on the team they actually played for that year, and rotating backup QBs
// resolve correctly per season.
// True when the Sleeper DB says this player is on a real current roster. Used ONLY for the
// projection season (historical seasons must keep departed players on their historical teams).
// A player qualifies with a team + not retired/inactive + (a depth-chart slot OR news within
// ~13 months). Verified league-wide: this drops every "ghost" (Roethlisberger, Haskins et al
// that Sleeper still lists on a team) while keeping real fringe players who lack a depth slot
// but have recent news. 400 days clears a full offseason of quiet.
function sleeperProjectableRoster(meta){
  if(!meta || !meta.team) return false;
  // Some callers/tests provide sparse player objects with only id/name/pos/team.
  // When roster-truth fields are absent, treat the row as eligible and let team/pos gating decide.
  const hasRosterSignals = (meta.active!=null) || (meta.status!=null) || (meta.dcp!=null) || (meta.news!=null);
  if(!hasRosterSignals) return true;
  if(meta.active===false) return false;
  if(meta.status==='Retired' || meta.status==='Inactive') return false;
  if(meta.dcp) return true;
  return !!(meta.news && (Date.now()-meta.news) < 400*24*3600*1000);
}

function buildSeedEntry(pid, row, meta, isProjection){
  // Projection season: the player DB's CURRENT team is the truth (the projections feed can
  // carry a stale historical team), and ghosts are dropped entirely. Historical seasons keep
  // the row's team — that's the team the player was actually on that year.
  if(isProjection){
    if(meta && meta.player_id!=null && !sleeperProjectableRoster(meta)) return null;
    var team = (meta && meta.team) || row.team;
  } else {
    var team = row.team || meta.team;
  }
  const pos  = row.pos  || meta.pos;
  const name = row.name || meta.name || 'Unknown';
  if(!team) return null;
  if(!POS_KEEP[pos]) return null;
  const st = row.stats || {};
  const ad = row.adp || {};
  const entry={
    name, slug:null, player_id:pid, pos, team, headshot:null, age:meta.age||null,
    years_exp:(meta.years_exp!=null?meta.years_exp:null),
    passing_yards:st.passing_yards||0, passing_touchdowns:st.passing_touchdowns||0,
    passing_tds:st.passing_touchdowns||0,
    passing_attempts:st.passing_attempts||0, passing_completions:st.passing_completions||0,
    interceptions_thrown:st.interceptions_thrown||0,
    rushing_yards:st.rushing_yards||0, rushing_tds:st.rushing_touchdowns||0,
    rushing_attempts:st.rushing_attempts||0,
    receiving_targets:st.receiving_targets||0, receptions:st.receptions||0,
    receiving_yards:st.receiving_yards||0, receiving_tds:st.receiving_touchdowns||0,
    two_point_conversions:(st.passing_2pt||0)+(st.rushing_2pt||0)+(st.receiving_2pt||0),
    fumbles:st.fumbles||0,
    adp:ad.adp||999, adp_ppr:ad.adp_ppr||999, adp_half_ppr:ad.adp_half_ppr||999, adp_2qb:ad.adp_2qb||999, adp_std:ad.adp_std||999,
    bye_week:null, risk:5, upside:5,
    games_played: (row.games_played!=null?row.games_played:(st.games_played||0)),
    games_started: (row.games_started!=null?row.games_started:(st.games_started||0)),
    snap_pct: (row.snap_pct!=null?row.snap_pct:null),
  };
  if(!entry.receiving_targets && entry.receptions){
    const cr = pos==='TE' ? 0.68 : 0.65;
    entry.receiving_targets = Math.round(entry.receptions / cr);
  }
  const skillInvolved = entry.passing_yards||entry.rushing_attempts||entry.receiving_targets||entry.receptions;
  const qbInvolved = entry.passing_attempts>0 || entry.passing_yards>0 || (entry.games_played||0)>0;
  const include = pos==='QB' ? qbInvolved : skillInvolved;
  return include ? entry : null;
}

function finalizeSeed(seed, isProjection){
  for(const t in seed){
    ['RB','WR','TE'].forEach(pos=>{
      seed[t][pos].sort((a,b)=>(a.adp_ppr||999)-(b.adp_ppr||999)
        || -((b.passing_yards+b.rushing_yards+b.receiving_yards)-(a.passing_yards+a.rushing_yards+a.receiving_yards)));
    });
    // For projections, Sleeper sets gp=18 for everyone (useless). Derive projected games
    // from each QB's share of the team's projected passing yards instead.
    if(isProjection) projectQBGames(seed[t].QB);
    seed[t].QB.sort((a,b)=>
      (b.games||b.games_played||0)-(a.games||a.games_played||0)
      || (b.passing_attempts||0)-(a.passing_attempts||0)
      || (b.passing_yards||0)-(a.passing_yards||0));
    assignQBSnapShares(seed[t].QB);
    // For non-projection (historical) data, games come straight from real gp.
    if(!isProjection) seed[t].QB.forEach(q=>{ if(q.games==null) q.games=q.games_played||0; });
  }
  return seed;
}

// Project games played for a team's QBs from their share of projected passing yards.
// - A clear bell-cow (>=75% of team pass yards) → 17 games, everyone else → 0.
// - A genuine committee (e.g. ATL Tua 57% / Penix 40%) → games ∝ yard share, rounded up.
// - QBs with a tiny share (Sleeper padding so they aren't buried in ADP) → 0 games.
function projectQBGames(qbs){
  if(!qbs||!qbs.length) return;
  if(qbs.length===1){ qbs[0].games=SEASON_GAMES; qbs[0].games_played=SEASON_GAMES; return; }
  const total=qbs.reduce((s,q)=>s+(q.passing_yards||0),0);
  if(total<=0){ qbs.forEach((q,i)=>{ q.games=i===0?SEASON_GAMES:0; q.games_played=q.games; }); return; }
  const shares=qbs.map(q=>(q.passing_yards||0)/total);
  const top=Math.max(...shares);
  if(top>=0.75){
    // clear starter
    qbs.forEach((q,i)=>{ q.games=shares[i]===top?SEASON_GAMES:0; q.games_played=q.games; });
    return;
  }
  // committee: games proportional to yards, rounded up; cap each at 17; ignore <12% padding
  qbs.forEach((q,i)=>{
    const g = shares[i] < 0.12 ? 0 : Math.min(SEASON_GAMES, Math.ceil(shares[i]*SEASON_GAMES));
    q.games=g; q.games_played=g;
  });
}

function assembleSeed(players, idx, isProjection){
  const seed={}; TEAMS.forEach(t=>seed[t]={QB:[],RB:[],WR:[],TE:[]});
  for(const pid in idx){
    const entry=buildSeedEntry(pid, idx[pid], players[pid]||{}, isProjection);
    if(entry && seed[entry.team]) seed[entry.team][entry.pos].push(entry);
  }
  return finalizeSeed(seed, isProjection);
}

// Record-list variant: each record is one team-stint (a traded player yields 2+ records).
function assembleSeedFromRecords(players, records, isProjection){
  const seed={}; TEAMS.forEach(t=>seed[t]={QB:[],RB:[],WR:[],TE:[]});
  records.forEach(row=>{
    const entry=buildSeedEntry(row.pid, row, players[row.pid]||{}, isProjection);
    if(entry && seed[entry.team]) seed[entry.team][entry.pos].push(entry);
  });
  return finalizeSeed(seed, isProjection);
}

// Default snap share from games played (gp). The primary QB (most games) gets exactly
// gp/SEASON_GAMES (so Rodgers at 16 of 17 ≈ 94%). The remaining share is split among the
// other QBs in proportion to their own games. A lone QB gets 100%.
function assignQBSnapShares(qbs){
  if(!qbs||!qbs.length) return;
  if(qbs.length===1){ qbs[0].snap_share=1; return; }
  const anyGP = qbs.some(q=>(q.games_played||0)>0);
  if(!anyGP){ qbs.forEach(q=>{ q.snap_share=1/qbs.length; }); return; }
  const starter=qbs[0]; // already sorted by gp desc
  const starterShare=Math.min(1,(starter.games_played||0)/SEASON_GAMES);
  starter.snap_share=starterShare;
  const remainder=Math.max(0,1-starterShare);
  const others=qbs.slice(1);
  const othersGP=others.reduce((s,q)=>s+(q.games_played||0),0);
  if(othersGP>0){ others.forEach(q=>{ q.snap_share=remainder*((q.games_played||0)/othersGP); }); }
  else { others.forEach(q=>{ q.snap_share=remainder/others.length; }); }
}

// Pull current-season projections live and make them the working seed.
// Background refresh of the current projection season's ADP (and, opportunistically, fresh
// projection numbers) from Sleeper, MERGED into the already-loaded embedded seed. This keeps
// ADP current for VONA/VOR without a rebuild, and is best-effort: if the network is blocked
// (file:// / offline), it silently keeps the baked seed. It NEVER touches the user's edited
// working projections or historical seasons — only the read-only SEED baseline's ADP, plus
// projection stats for players the user hasn't edited.
// `var`, not `let`: boot() lives in 85-import-export.js, which is concatenated BEFORE this
// file, and its embedded-seed path calls backgroundRefreshADP() synchronously. The function
// declaration hoists fine, but a `let` here would still be in the temporal dead zone at that
// moment — so on a baked/offline file the very first call threw
// "Cannot access '_bgAdpRefreshed' before initialization" and the background ADP refresh
// never ran. `var` hoists as undefined, which is falsy, which is exactly the initial state.
// (The hosted path got away with it only because it calls this from an async continuation,
// by which time the whole bundle has finished executing.)
var _bgAdpRefreshed = false;
var _bgAdpWaited = null, _bgAdpBusy = false;
async function backgroundRefreshADP(){
  if(_bgAdpRefreshed) return;
  // An 8MB payload to parse: it waits until the first screen is up and the live season has
  // had its turn, so it never competes with them for the phone's one thread.
  if(typeof window!=='undefined' && typeof window.setTimeout==='function'){
    _bgAdpWaited = _bgAdpWaited || new Promise(r=>window.setTimeout(r, 8000));
    await _bgAdpWaited;
    if(_bgAdpRefreshed || _bgAdpBusy) return;
  }
  _bgAdpBusy = true;
  try{
    const rows = await sleeperFetch(SLEEPER_PROJ_URL(PROJ_SEASON));
    if(!Array.isArray(rows) || !rows.length) return;
    // Build a pid → {adp fields, fresh proj stats} index from the live feed.
    const live = {};
    rows.forEach(r=>{ const n=normalizeSleeperRow(r); if(n.pid) live[n.pid]=n; });
    let adpUpdated=0, teamsTouched=new Set();
    // Merge ADP into every SEED entry by player_id (read-only baseline — safe to update).
    TEAMS.forEach(t=>{
      ['QB','RB','WR','TE'].forEach(pos=>{
        (SEED[t] && SEED[t][pos] || []).forEach(e=>{
          const l = live[e.player_id];
          if(l && l.adp){
            const before=e.adp_ppr;
            e.adp = l.adp.adp; e.adp_ppr = l.adp.adp_ppr;
            e.adp_half_ppr = l.adp.adp_half_ppr; e.adp_2qb = l.adp.adp_2qb;
            e.adp_std = l.adp.adp_std;
            if(before!==e.adp_ppr){ adpUpdated++; teamsTouched.add(t); }
          }
        });
      });
    });
    _bgAdpRefreshed = true;
    if(adpUpdated>0){
      // The player list caches ADP from the seed rows; bump the epoch so the next build
      // (and the rankings HTML cache behind it) actually picks the new numbers up.
      if(typeof invalidateBuildPlayerCache==='function') invalidateBuildPlayerCache();
      // If the rankings or a team view is showing, re-render so fresh ADP flows into VOR/VONA.
      if(currentPhase==='Rankings') renderRankings();
      else if(currentTeam) renderContent();
      toast(`ADP refreshed from Sleeper (${adpUpdated} players) ✓`,'ok');
    }
  }catch(e){ /* offline / CORS / file:// — keep the baked seed silently */ }
  finally{ _bgAdpBusy = false; }
}

// Injury designations (and depth-chart/roster truth) come from the Sleeper player DB, which
// is fetched once per session. A tab left open across days would keep showing the day it was
// opened, so re-pull when it goes stale — cheap, cross-origin (never SW-cached), and it
// repaints the boards that show designations.
var _spRefreshing = false;
async function refreshSleeperPlayersIfStale(maxAgeMs){
  const maxAge = maxAgeMs || 6*60*60*1000;
  if(_spRefreshing || !sleeperPlayers) return false;
  if(Date.now() - _sleeperPlayersAt < maxAge) return false;
  _spRefreshing = true;
  try{
    await loadSleeperPlayers(true, true);
    if(typeof invalidateBuildPlayerCache==='function') invalidateBuildPlayerCache();   // age/rookie cols ride the DB too
    if(typeof currentPhase!=='undefined'){
      if(currentPhase==='Rankings' && typeof renderRankings==='function') renderRankings();
      else if(currentPhase==='League' && typeof renderLeagueAnalyzer==='function') renderLeagueAnalyzer();
      else if(typeof currentTeam!=='undefined' && currentTeam && typeof renderContent==='function') renderContent();
    }
    return true;
  }catch(e){ return false; }
  finally{ _spRefreshing = false; }
}

async function refreshFromSleeper(bootRestore){
  try{
    const players=await loadSleeperPlayers();
    toast(`Fetching ${PROJ_SEASON} projections…`);
    const rows=await sleeperFetch(SLEEPER_PROJ_URL(PROJ_SEASON));
    const idx={}; rows.forEach(r=>{const n=normalizeSleeperRow(r);idx[n.pid]=n;});
    SEED=assembleSeed(players,idx,true); rosterMergedTeams.clear();
    seasonStatsCache['proj']=SEED;
    projSeed=SEED;
    // reset the working set to the fresh seed
    workingProj={}; userProj=workingProj; importedSnapshot=null; dirtySinceImport=false;
    importedAnalystData=null; importedRawPayload=null; projBaseline=null;
    activeSeason='proj';
    // On the very first (boot) load, restore any saved session over the fresh seed. A manual
    // "refresh from Sleeper" (bootRestore=false) intentionally starts clean instead.
    let restored=false;
    if(bootRestore){ restored=restoreSession(); _persistReady=true; }
    // The board is a different dataset now — a cached pre-reset/pre-load rankings page must
    // never be served over it (the cache key has no seed identity).
    if(typeof invalidateBuildPlayerCache==='function') invalidateBuildPlayerCache();
    renderSeasonTabs(); renderSidebar();
    if(currentTeam){ ensureTeam(currentTeam); renderContent(); }
    else document.getElementById('content').innerHTML=emptyHTML();
    toast(`Loaded live ${PROJ_SEASON} projections from Sleeper${restored?' · session restored':''} ✓`,'ok');
    // In-season, the live-pull boot path needs the same hooks the seed paths get: pull the
    // running season into HISTORY and freeze the kickoff baseline (both no-op pre-season).
    if(typeof refreshLiveSeasonStats==='function') refreshLiveSeasonStats().catch(()=>{});
    if(typeof maybeFreezePaceBaseline==='function'){ try{ maybeFreezePaceBaseline(); }catch(e){} }
  }catch(e){
    if(bootRestore) _persistReady = true;   // allow saves once the app is interactive
    toast('Sleeper fetch failed: '+e.message,'err');
    // If we have nothing loaded at all, show actionable guidance.
    const empty = !SEED || !Object.keys(SEED).some(t=>SEED[t]&&(SEED[t].QB.length||SEED[t].WR.length||SEED[t].RB.length||SEED[t].TE.length));
    if(empty){
      document.getElementById('content').innerHTML=`<div class="empty">
        <div class="empty-icon">${TC_ICON("warning","tc-ico-lg")}</div><div class="empty-title">Couldn't reach Sleeper</div>
        <div class="empty-body">The live pull was blocked (often browser CORS when opening the file directly).
        Two easy fixes:<br><br>
        <b>1.</b> Serve the file over http (e.g. <code>python -m http.server</code>) so it can reach Sleeper,
        then hit <b>↺ Reset</b> to retry.<br>
        <b>2.</b> Or run <code>python build_seed.py</code> and host the generated <code>triplecrown_seed.json</code>
        next to the app — it auto-loads on open.</div></div>`;
    }
  }
}

// App-side mirror of build_seed.py's weekly aggregation. Splits a QB's season by team
// using per-week snap share, so a live reference load (no prebuilt seed) still shows a
// traded QB on each team with snap-based games. STARTER threshold matches the builder.
const STARTER_SNAP_THRESHOLD = 0.50;
function aggregateWeeksByTeam(weekly){
  const byTeam={};
  for(const wk in (weekly||{})){
    const row=weekly[wk];
    if(!row || typeof row!=='object') continue;
    const s=row.stats||{}; const team=row.team;
    if(!team) continue;
    const b=byTeam[team]||(byTeam[team]={team,games_played:0,games_started:0,starter_games:0,
      off:0,tmoff:0,starterOff:0,starterTm:0,stats:{}});
    const off=s.off_snp||0, tmoff=s.tm_off_snp||0, gp=s.gp||0;
    const hasSnapData = tmoff>0;   // the team's snaps logged and none of his: active, not under center
    const wkSnap = hasSnapData ? off/tmoff : 0;
    b.off+=off; b.tmoff+=tmoff; b.games_started+=s.gs||0;
    // Count as a starter game if snap share exceeds threshold, OR if snap data is missing
    // but the player had a recorded game (some weeks on Sleeper lack snap tracking).
    if(gp && (wkSnap>=STARTER_SNAP_THRESHOLD || !hasSnapData)){ b.starter_games++; b.starterOff+=off; b.starterTm+=tmoff; }
    for(const k in SLEEPER_STAT_MAP){
      if(['gp','gs','off_snp','tm_off_snp'].includes(k)) continue;
      if(s[k]!=null) b.stats[SLEEPER_STAT_MAP[k]]=(b.stats[SLEEPER_STAT_MAP[k]]||0)+s[k];
    }
  }
  const out=[];
  for(const team in byTeam){
    const b=byTeam[team];
    b.games_played=b.starter_games;
    const denom=b.starterTm||b.tmoff, num=b.starterOff||b.off;
    b.snap_pct=denom>0?Math.round(num/denom*1000)/10:null;
    b.stats.games_played=b.games_played; b.stats.games_started=b.games_started;
    out.push({team:b.team,games_played:b.games_played,games_started:b.games_started,snap_pct:b.snap_pct,stats:b.stats});
  }
  out.sort((a,b)=>(b.games_played-a.games_played)||(b.stats.passing_yards||0)-(a.stats.passing_yards||0));
  return out;
}

// Build a reference-season seed live from Sleeper, fetching weekly data for QODs (QBs with
// games) so traded QBs split by team. Falls back to season-grouping for everyone else.
async function buildLiveReferenceSeed(season, players, seasonIdx){
  // Identify QBs who played, to fetch their weekly splits.
  const qbPids=[];
  for(const pid in seasonIdx){
    const r=seasonIdx[pid];
    const isQB = r.pos==='QB' || (players[pid]&&players[pid].pos==='QB');
    const gp = (r.stats&&r.stats.games_played)||0;
    if(isQB && gp>0) qbPids.push(pid);
  }
  // Fetch weekly for those QBs (bounded; cached per session).
  const records=[];
  const handled=new Set();
  for(const pid of qbPids){
    try{
      const weekly=await sleeperFetch(SLEEPER_WEEKLY_URL(pid,season));
      const split=aggregateWeeksByTeam(weekly);
      if(split.length){
        const meta=players[pid]||{};
        split.forEach(r=>records.push({pid, team:r.team, pos:'QB', name:meta.name||(seasonIdx[pid]&&seasonIdx[pid].name),
          games_played:r.games_played, games_started:r.games_started, snap_pct:r.snap_pct, stats:r.stats}));
        handled.add(pid);
      }
    }catch(e){ /* skip this QB's split on error; falls back below */ }
  }
  // Everyone else (and any QB whose weekly failed) uses their season-grouping row.
  for(const pid in seasonIdx){
    if(handled.has(pid)) continue;
    const r=seasonIdx[pid];
    records.push({pid, team:r.team, pos:r.pos, name:r.name, stats:r.stats,
      games_played:(r.stats&&r.stats.games_played)||0});
  }
  const meta={};
  for(const pid in players) meta[pid]=players[pid];
  return assembleSeedFromRecords(meta, records);
}
// Background-enhance a season's seed with per-team QB splits from weekly data.
// Fetches all QBs in PARALLEL (not sequential) so it completes in ~1-2 seconds,
// then re-renders regardless of which tab the user is on.
async function enhanceQBSplits(season, players, seasonIdx){
  try{
    const qbPids=[];
    for(const pid in seasonIdx){
      const r=seasonIdx[pid];
      const isQB = r.pos==='QB' || (players[pid]&&players[pid].pos==='QB');
      const gp = (r.stats&&r.stats.games_played)||0;
      if(isQB && gp>0) qbPids.push(pid);
    }
    if(!qbPids.length) return;
    // Fetch weekly for all QBs in parallel — much faster than sequential.
    const results=await Promise.allSettled(
      qbPids.map(pid=>sleeperFetch(SLEEPER_WEEKLY_URL(pid,season)).then(w=>({pid,weekly:w})))
    );
    const records=[];
    const handled=new Set();
    for(const r of results){
      if(r.status!=='fulfilled'||!r.value) continue;
      const {pid,weekly}=r.value;
      const split=aggregateWeeksByTeam(weekly);
      if(split && split.length){
        const meta=players[pid]||{};
        split.forEach(s=>records.push({pid, team:s.team, pos:'QB',
          name:meta.name||(seasonIdx[pid]&&seasonIdx[pid].name),
          games_played:s.games_played, games_started:s.games_started,
          snap_pct:s.snap_pct, stats:s.stats}));
        handled.add(pid);
      }
    }
    if(!handled.size) return;
    // Everyone not handled uses their season-grouping row.
    for(const pid in seasonIdx){
      if(handled.has(pid)) continue;
      const r=seasonIdx[pid];
      records.push({pid, team:r.team, pos:r.pos, name:r.name, stats:r.stats,
        games_played:(r.stats&&r.stats.games_played)||0});
    }
    const meta={};
    for(const pid in players) meta[pid]=players[pid];
    seasonStatsCache[season]=assembleSeedFromRecords(meta, records);
    // Re-render if still viewing this season — works from ANY tab (QB, Passing, etc).
    if(activeSeason===season){
      SEED=seasonStatsCache[season];
      referenceProj={}; userProj=referenceProj;
      if(currentTeam){ ensureTeam(currentTeam); renderContent(); }
      toast(`QB team splits loaded for ${season} ✓`,'ok');
    }
  }catch(e){ /* background enhancement failed — season still works unsplit */ }
}
// re-render so things like the vacated-production note can appear once the data arrives.
// Used when running off a live Sleeper pull (no prebuilt HISTORY) and we need last year.
async function ensureSeasonStats(season){
  if(seasonStatsCache[season] || seasonStatsFetching[season]) return;
  seasonStatsFetching[season]=true;
  try{
    const players=await loadSleeperPlayers();
    const rows=await sleeperFetch(SLEEPER_STATS_URL(season));
    const idx={}; rows.forEach(r=>{const n=normalizeSleeperRow(r);idx[n.pid]=n;});
    seasonStatsCache[season]=assembleSeed(players,idx);
    // re-render the current view so the note/record now has data
    if(currentTeam) renderContent();
  }catch(e){ /* offline / CORS — silently skip; note just won't show */ }
  finally{ seasonStatsFetching[season]=false; }
}
async function loadSeason(season){
  if(season===activeSeason) return;
  // Switching to proj or to an already-loaded/buildable season needs no network — allow it
  // even if another season's live fetch is in flight (so clicks are never dead-ended).
  if(season==='proj'){
    activeSeason='proj';
    SEED = projSeed || seasonStatsCache['proj'] || SEED;
    userProj = workingProj;     // restore the editable working set
    afterSeasonSwitch();
    return;
  }
  // The season IN PROGRESS enters through the live refresher, awaited: on opening night the
  // old flow raced it — loadSeason built from a HISTORY that had no current-season rows yet
  // and fell through to the heavyweight players-dump path (or rendered blank) while the
  // proper fetch was still in flight. Refresh first, then build like any reference year.
  if(typeof tcIsLiveSeason==='function' && tcIsLiveSeason(season)
     && typeof refreshLiveSeasonStats==='function' && !seasonStatsCache[season]){
    if(seasonLoading){ toast('Still loading another season — one moment…'); return; }
    seasonLoading=true;
    const host0=document.getElementById('seasonTabs');
    if(host0){ host0.querySelectorAll('.season-tab').forEach(b=>{if(b.textContent===season)b.textContent=season+' …';}); }
    try{ await refreshLiveSeasonStats(true); }catch(e){}
    seasonLoading=false;
  }
  // entering reference mode — build that season's seed from embedded history if possible
  if(!seasonStatsCache[season] && HISTORY && Object.keys(HISTORY).length){
    const built=buildSeedFromHistory(season);
    if(built) seasonStatsCache[season]=built;
  }
  if(!seasonStatsCache[season] && typeof tcIsLiveSeason==='function' && tcIsLiveSeason(season)){
    // Live year with nothing to show yet (kickoff hasn't happened / fetch failed):
    // say so honestly instead of dead-ending into the players-dump path.
    renderSeasonTabs();
    toast('No completed games in the season yet — stats appear as games finish','ok');
    return;
  }
  if(seasonStatsCache[season]){ enterReference(season); return; }
  // Past here we need a live Sleeper fetch. Only THIS path is guarded, so a stuck/slow
  // live load can't block switching to proj or to cached seasons.
  if(seasonLoading){ toast('Still loading another season — one moment…'); return; }
  seasonLoading=true;
  const host=document.getElementById('seasonTabs');
  if(host){ const btns=host.querySelectorAll('.season-tab'); btns.forEach(b=>{if(b.textContent===season)b.textContent=season+' …';}); }
  try{
    const players=await loadSleeperPlayers();
    toast(`Fetching ${season} stats…`);
    const rows=await sleeperFetch(SLEEPER_STATS_URL(season));
    const idx={}; rows.forEach(r=>{const n=normalizeSleeperRow(r);idx[n.pid]=n;});
    // Load immediately with season-grouping data (fast, one call).
    seasonStatsCache[season]=assembleSeed(players,idx);
    seasonLoading=false;
    enterReference(season);
    toast(`Loaded ${season} actual stats ✓`,'ok');
    // Then enhance QB splits in the background (optional; traded QBs land on correct teams).
    enhanceQBSplits(season, players, idx);
  }catch(e){
    seasonLoading=false;
    renderSeasonTabs();
    toast(`Could not load ${season}: ${e.message} — this needs a live connection to Sleeper`,'err');
  }
}

// Enter read-only reference mode for a past season. Working set is preserved untouched.
function enterReference(season){
  if(activeSeason==='proj') workingProj = userProj;  // stash the working set
  activeSeason=season;
  SEED = seasonStatsCache[season];
  referenceProj = {};
  userProj = referenceProj;     // render code now reads the reference state
  afterSeasonSwitch();
  // fetch the team's record for that season (ESPN) in the background
  if(currentTeam) fetchTeamRecord(season,currentTeam);
  // A finished season's standings come from ESPN (32 records + 32 schedules). The season in
  // progress already has both — this week's board carries every record and the season's
  // results ride in the schedule — so the Live view used to fire 64 requests on every start
  // for nothing. It asks only if the board has not arrived a few seconds in.
  if(typeof tcPrimeHistoricalStandings==='function'){
    const live = typeof tcIsLiveSeason==='function' && tcIsLiveSeason(season);
    if(!live) tcPrimeHistoricalStandings(season);
    else if(typeof window!=='undefined' && typeof window.setTimeout==='function'){
      window.setTimeout(()=>{
        try{
          const b=(typeof tcWeekBoard==='function') ? tcWeekBoard() : null;
          if((!b || !Object.keys(b).length) && String(activeSeason)===String(season)) tcPrimeHistoricalStandings(season);
        }catch(e){}
      }, 6000);
    }
  }
}

// Build a seed from embedded HISTORY. New shape: player_id → { season: [ {team, pos,
// name, games_played, games_started, snap_pct, stats}, ... ] } — a LIST so a traded
// player appears on each team with that stint's stats.
// Older builds stored a single object or flat stats; both are handled.
function buildSeedFromHistory(season){
  if(!HISTORY||!Object.keys(HISTORY).length) return null;
  const meta={};
  const base=seasonStatsCache['proj']|| (typeof SEED_DATA!=='undefined'?SEED_DATA:{});
  // Iterate the four position arrays explicitly. A plain `for(pos in base[t])` would also
  // pick up non-array bookkeeping keys like `_rosterMerged` (added by mergeRosterPlayers
  // after a team is opened), and calling .forEach on that boolean throws — which silently
  // killed season switching after a team had been selected.
  for(const t in base){
    if(!base[t]) continue;
    ['QB','RB','WR','TE'].forEach(pos=>{
      const arr=base[t][pos];
      if(!Array.isArray(arr)) return;
      arr.forEach(p=>{
        if(p.player_id) meta[p.player_id]={player_id:p.player_id,name:p.name,pos:p.pos,team:p.team,age:p.age};
      });
    });
  }
  // Flatten to a list of normalized records (one per team-stint).
  const records=[];
  for(const pid in HISTORY){
    const rec=HISTORY[pid][season];
    if(!rec) continue;
    const list = Array.isArray(rec) ? rec : [rec];
    list.forEach(r=>{
      const stats = r.stats || (r.team?{}:r); // flat-stats fallback
      records.push({
        pid, stats,
        team: r.team||null, pos: r.pos||null, name: r.name||null,
        games_played: r.games_played!=null?r.games_played:(stats.games_played||0),
        games_started: r.games_started!=null?r.games_started:(stats.games_started||0),
        snap_pct: r.snap_pct!=null?r.snap_pct:null,
      });
    });
  }
  if(!records.length) return null;
  return assembleSeedFromRecords(meta, records);
}

function afterSeasonSwitch(){
  // We DON'T wipe the working set anymore — proj mode restores workingProj, reference mode
  // uses a fresh referenceProj. Just re-render for the active view.
  if(currentTeam && !(SEED[currentTeam])) currentTeam=null;
  renderSeasonTabs(); renderSidebar();
  // League-wide views (Full Rankings, league-wide Advanced Stats) aren't team-scoped, so keep
  // showing them across a season switch — same idea as preserving a selected team.
  if(currentPhase==='Rankings' || currentPhase==='AdvancedLeague'){ renderContent(); return; }
  if(currentTeam){ ensureTeam(currentTeam); renderContent(); }
  else document.getElementById('content').innerHTML=emptyHTML();
}

function renderSeasonTabs(){
  const host=document.getElementById('seasonTabs'); if(!host) return;
  // If a prebuilt seed bundled history, show exactly those seasons. Otherwise offer the
  // last 10 seasons (clickable; each fetches live from Sleeper on demand). This way you
  // always have reference years even when running off a live pull with no prebuilt seed.
  const hist = (HISTORY_SEASONS && HISTORY_SEASONS.length)
    ? HISTORY_SEASONS
    : Array.from({length:10},(_,n)=>String(PROJ_SEASON-1-n));
  const started = (typeof hasSeasonStarted==='function') && hasSeasonStarted();
  const yr = String(TC_SEASON.year);
  // While the season is in progress, the current year lives in the Live segment, not the
  // history strip; at rollover it drops back in as a normal past-season tab automatically.
  const shownHist = started ? hist.filter(s=>s!==yr) : hist;
  const tab = s=>{
    const label = s==='proj' ? `${PROJ_SEASON} Proj` : s;
    return `<button class="season-tab ${activeSeason===s?'active':''}" onclick="${s==='proj'?`tcPickSeasonTab('proj')`:`loadSeason('${s}')`}">${label}</button>`;
  };
  // In-season: one Live toggle — the season to date, viewed through the standard read-only
  // reference machinery on the current year. Tapping it again returns to the projections.
  let seg='';
  if(started){
    const mode = (typeof currentProjViewMode==='function') ? currentProjViewMode() : null;
    const gamesOn = typeof tcGamesLive==='function' && tcGamesLive();
    const updated = (typeof tcLiveUpdatedText==='function') ? tcLiveUpdatedText() : '';
    const liveTip = gamesOn ? `games in progress · stats refresh every minute${updated?` · updated ${updated}`:''}` : `${yr} season to date · live from Sleeper`;
    seg = `<span class="season-mode">`
      + `<button class="season-tab mode-tab ${mode==='live'?'active':''}${gamesOn?' live-on':''}" onclick="setProjViewMode('${mode==='live'?'proj':'live'}', true)" title="${liveTip}${(typeof tcLiveDataTitle==='function'&&tcLiveDataTitle())?' · '+tcLiveDataTitle().replace(/"/g,'&quot;'):''}">${gamesOn?'<span class="live-dot"></span>':''}Live</button>`
      + `</span>`;
  }
  host.innerHTML = tab('proj') + seg + shownHist.map(tab).join('');
}

