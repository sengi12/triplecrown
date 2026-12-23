// ═════════════════════════════════════════════════════════════════════════════
// Week-range filtering (reference seasons only) — lets the user drag a dual
// slider to see what a WR/RB/TE put up over just a stretch of weeks (e.g. Tucker
// Kraft's hot weeks 1-9 before injury), instead of only the full-season total.
// Weekly data is fetched lazily (only for the team being viewed) and cached.
// ═════════════════════════════════════════════════════════════════════════════
let weeklySkillCache = {};   // `${season}:${pid}` -> raw weekly json from Sleeper (null = no stats)
let _weeklyInFlight = {};    // same key -> pending promise, so concurrent callers share one request
async function fetchPlayerWeekly(pid, season){
  const key = `${season}:${pid}`;
  // `in` rather than truthiness: Sleeper answers null for a season a player has no stats
  // in, and re-requesting that for every rookie on every card open was a 429 generator.
  if(key in weeklySkillCache) return weeklySkillCache[key];
  if(_weeklyInFlight[key]) return _weeklyInFlight[key];
  _weeklyInFlight[key] = sleeperFetch(SLEEPER_WEEKLY_URL(pid, season))
    .then(data=>{
      // Time machine: the frozen season only exists up to its completed weeks.
      if(data && typeof data==='object' && typeof TC_SEASON!=='undefined' && TC_SEASON.frozen
         && String(season)===String(TC_SEASON.year)){
        const max=(typeof completedWeeks==='function')?completedWeeks():0;
        const cut={}; for(const w in data){ if(Number(w)<=max) cut[w]=data[w]; }
        data = Object.keys(cut).length ? cut : null;
      }
      _tcCachePut(weeklySkillCache, key, data, 400); return data; })
    .finally(()=>{ delete _weeklyInFlight[key]; });
  return _weeklyInFlight[key];
}

// Shared week-range state across ALL week sliders (QB/RB/WR and Advanced OL).
// Keyed by season+team so every surface in that team/season stays synchronized.
let _sharedWeekRangeByTeam = {};  // `${season}:${TEAM}` -> [lo,hi]
function _sharedWeekRangeKey(team, season){
  return `${String(season||activeSeason)}:${String(team||'').toUpperCase()}`;
}
// ── The lock: one window for every week card ──────────────────────────────────
// The padlock on the card. Closed, the window on screen — the span and any picked weeks —
// is the window on EVERY week slider in the app, whatever the team or the season: walk from
// the Bengals' passing game to the Ravens' rushing game to the Rankings board and weeks
// 11–16 walk with you. Dragging a thumb or picking a week while locked moves the lock, so
// the whole app follows. Open it and each card is its own again: the card you unlocked on
// keeps the window it showed (no jump under the thumb), the rest go back to what they had.
// The lock outlives a reload (localStorage) so a phone that reopens the app keeps its weeks.
const TC_WEEK_LOCK_KEY='tc_week_lock';
let _weekLock;   // undefined until first read; then null or {lo, hi, picks: [wk,...] | null}
function _weekLockState(){
  if(_weekLock===undefined){
    _weekLock=null;
    try{
      const raw=(typeof localStorage!=='undefined' && localStorage) ? localStorage.getItem(TC_WEEK_LOCK_KEY) : null;
      const v=raw ? JSON.parse(raw) : null;
      const lo=Number(v && v.lo), hi=Number(v && v.hi);
      if(v && lo>=1 && hi>=lo && hi<=18){
        const picks=Array.isArray(v.picks) ? [...new Set(v.picks.map(Number).filter(w=>w>=1 && w<=18))].sort((a,b)=>a-b) : [];
        _weekLock={lo, hi, picks: picks.length ? picks : null};
      }
    }catch(e){ _weekLock=null; }
  }
  return _weekLock;
}
function _weekLockSave(){
  try{
    if(typeof localStorage==='undefined' || !localStorage) return;
    if(_weekLock) localStorage.setItem(TC_WEEK_LOCK_KEY, JSON.stringify(_weekLock));
    else localStorage.removeItem(TC_WEEK_LOCK_KEY);
  }catch(e){}
}
function weekLocked(){ return !!_weekLockState(); }
// The padlock tapped on the card for (team, season): close it on that card's window, or open it.
function weekLockToggle(team, season, ev){
  try{ if(ev && ev.stopPropagation) ev.stopPropagation(); }catch(e){}
  const tm=String(team||'').toUpperCase();
  const s=String(season==null ? (typeof activeSeason!=='undefined' ? activeSeason : '') : season);
  const L=_weekLockState();
  if(L){
    // Open: this card holds still on the locked window; the others return to their own.
    _weekLock=null;
    if(tm){ setSharedWeekRange(tm, s, L.lo, L.hi); setSharedWeekPicks(tm, s, L.picks); }
  } else {
    const [lo,hi]=getSharedWeekRange(tm, s);
    const picks=[...weekPicks(tm, s)].sort((a,b)=>a-b);
    _weekLock={lo, hi, picks: picks.length ? picks : null};
  }
  _weekLockSave();
  if(typeof renderContent==='function') renderContent();
  if(typeof _schemeIdentityRefresh==='function') _schemeIdentityRefresh();
}
function getSharedWeekRange(team, season){
  const L=_weekLockState(); if(L) return [L.lo, L.hi];
  const key=_sharedWeekRangeKey(team, season);
  return _sharedWeekRangeByTeam[key] || [1,18];
}
function setSharedWeekRange(team, season, lo, hi){
  const key=_sharedWeekRangeKey(team, season);
  const a=Math.max(1, Math.min(18, Number(lo)||1));
  const b=Math.max(1, Math.min(18, Number(hi)||18));
  const L=_weekLockState();
  if(L){ L.lo=Math.min(a,b); L.hi=Math.max(a,b); _weekLockSave(); return [L.lo, L.hi]; }
  _sharedWeekRangeByTeam[key] = [Math.min(a,b), Math.max(a,b)];
  return _sharedWeekRangeByTeam[key];
}
// The picked games ride beside the range, under the same key, so a pick made on the
// Passing tab is the pick the Receiving tab, the Adv Metrics card and the Power Score see.
// The league-wide card picks under its own key (ADV_LEAGUE_RANGE_KEY), season by season.
let _sharedWeekPicksByTeam = {};  // `${season}:${TEAM}` -> [wk, ...] sorted
function getSharedWeekPicks(team, season){
  const L=_weekLockState(); if(L) return L.picks ? L.picks.slice() : null;
  const v=_sharedWeekPicksByTeam[_sharedWeekRangeKey(team, season)];
  return (Array.isArray(v) && v.length) ? v.slice() : null;
}
function setSharedWeekPicks(team, season, weeks){
  const key=_sharedWeekRangeKey(team, season);
  const arr=Array.isArray(weeks) ? [...new Set(weeks.map(Number).filter(w=>w>=1 && w<=18))].sort((a,b)=>a-b) : [];
  const L=_weekLockState();
  if(L){ L.picks=arr.length ? arr : null; _weekLockSave(); return L.picks ? L.picks.slice() : null; }
  if(arr.length) _sharedWeekPicksByTeam[key]=arr; else delete _sharedWeekPicksByTeam[key];
  return arr.length ? arr : null;
}
// What a team's filtered numbers were built for: the span and the picks, as one string, so a
// tab can tell its data is for the window on screen (the lock can move it from another page).
function weekFilterSig(lo, hi, weeks){
  const picks=weeks ? [...weeks].map(Number).sort((a,b)=>a-b) : [];
  return `${Number(lo)||1}-${Number(hi)||18}:${picks.join(',')}`;
}

// ── Weekly schedule lookup for slider opponent rails ───────────────────────
// Runtime-only (no seed change): fetch nflverse schedule CSV once per season and build
// team -> week -> {opp, home} so sliders can show @/vs + opponent logo chips.
const WEEKLY_SCHEDULE_URL = 'https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv';
const _SCHED_TEAM_FIX = {LA:'LAR', OAK:'LV', SD:'LAC', STL:'LAR'};
let _weeklyOppBySeason = {};      // season -> { TEAM -> { week -> {opp, home} } }
let _weeklyOppPromise = {};       // season -> Promise<boolean>
// season -> [{type:'WC'|'DIV'|'CON'|'SB', wk, home, away, hs, as, played, date, neutral, ot}]
// The postseason from the same file: what a finished season's bracket is drawn from (76b).
let _postGamesBySeason = {};
const _POST_GAME_TYPES = ['WC','DIV','CON','SB'];

function _schedTeamCode(code){
  const t=String(code||'').toUpperCase();
  return _SCHED_TEAM_FIX[t] || t;
}
function _csvRow(line){
  const out=[];
  let cur='';
  let q=false;
  for(let i=0;i<line.length;i++){
    const ch=line[i];
    if(ch==='"'){
      if(q && line[i+1]==='"'){ cur+='"'; i++; }
      else q=!q;
      continue;
    }
    if(ch===',' && !q){ out.push(cur); cur=''; continue; }
    cur+=ch;
  }
  out.push(cur);
  return out;
}
// games.csv gains a week of scores every Monday, so it is re-validated on every load (the
// browser sends its ETag; GitHub answers 304 when nothing changed). Only when that request
// fails — offline — does the cached copy serve. It used to be force-cache, and a browser that
// had cached the file before the season's scores existed never saw a result again.
async function _fetchWeeklySchedule(){
  try{
    const r = await fetch(WEEKLY_SCHEDULE_URL, {cache:'no-cache'});
    if(r && r.ok) return r;
  }catch(e){}
  return fetch(WEEKLY_SCHEDULE_URL, {cache:'force-cache'});
}
async function ensureWeeklyOppSchedule(season){
  const s=String(season||'');
  if(!/^\d{4}$/.test(s)) return false;
  if(_weeklyOppBySeason[s]) return true;
  if(_weeklyOppPromise[s]) return _weeklyOppPromise[s];
  _weeklyOppPromise[s] = (async()=>{
    try{
      const r = await _fetchWeeklySchedule();
      if(!r || !r.ok) return false;
      const txt = await r.text();
      const map=_parseWeeklySchedule(txt, s);
      if(!map) return false;
      _weeklyOppBySeason[s]=map;
      if(typeof renderContent==='function') renderContent();
      return true;
    }catch(e){
      return false;
    }
  })();
  // A transient network failure must not disable the schedule for the whole session —
  // clear the cached promise on a false/rejected result so the next caller retries.
  _weeklyOppPromise[s].then(ok=>{ if(!ok) delete _weeklyOppPromise[s]; }, ()=>{ delete _weeklyOppPromise[s]; });
  return _weeklyOppPromise[s];
}
// games.csv → { TEAM -> { week -> {opp, home, pf, pa, res} } } for one season. The scores
// ride along once a game is played (nflverse fills home_score / away_score the same night),
// which is what the W / L marks on a picked game read.
function _parseWeeklySchedule(txt, season){
  const s=String(season||'');
  const lines = String(txt||'').split(/\r?\n/).filter(Boolean);
  if(!lines.length) return null;
  const hdr = _csvRow(lines[0]);
  const ix={}; hdr.forEach((h,i)=>{ ix[h]=i; });
  const need=['season','game_type','week','home_team','away_team'];
  if(need.some(k=>ix[k]==null)) return null;
  const map={}, post=[];
  for(let i=1;i<lines.length;i++){
    const row=_csvRow(lines[i]);
    if(String(row[ix.season])!==s) continue;
    const gt=String(row[ix.game_type]||'').toUpperCase();
    if(_POST_GAME_TYPES.includes(gt)){
      const ph=_schedTeamCode(row[ix.home_team]), pa=_schedTeamCode(row[ix.away_team]);
      if(ph && pa){
        const sh=(ix.home_score!=null) ? String(row[ix.home_score]).trim() : '', sa=(ix.away_score!=null) ? String(row[ix.away_score]).trim() : '';
        const done=sh!=='' && sa!=='' && Number.isFinite(Number(sh)) && Number.isFinite(Number(sa));
        post.push({type:gt, wk:parseInt(row[ix.week],10)||0, home:ph, away:pa, hs:done?Number(sh):null, as:done?Number(sa):null, played:done,
          date:(ix.gameday!=null) ? String(row[ix.gameday]||'') : '', neutral:(ix.location!=null) && String(row[ix.location]||'').toLowerCase()==='neutral',
          ot:(ix.overtime!=null) && String(row[ix.overtime]||'').trim()==='1'});
      }
      continue;
    }
    if(gt!=='REG') continue;
    const wk=parseInt(row[ix.week],10);
    if(!Number.isFinite(wk) || wk<1 || wk>18) continue;
    const home=_schedTeamCode(row[ix.home_team]);
    const away=_schedTeamCode(row[ix.away_team]);
    if(!home || !away) continue;
    const hs=(ix.home_score!=null) ? Number(row[ix.home_score]) : NaN, as=(ix.away_score!=null) ? Number(row[ix.away_score]) : NaN;
    const played = Number.isFinite(hs) && Number.isFinite(as) && String(row[ix.home_score]).trim()!=='' && String(row[ix.away_score]).trim()!=='';
    const res=(pf,pa)=> !played ? '' : (pf>pa ? 'W' : pf<pa ? 'L' : 'T');
    (map[home]=map[home]||{})[wk]=Object.assign({opp:away, home:true}, played?{pf:hs, pa:as, res:res(hs,as)}:{});
    (map[away]=map[away]||{})[wk]=Object.assign({opp:home, home:false}, played?{pf:as, pa:hs, res:res(as,hs)}:{});
  }
  _postGamesBySeason[s]=post;
  return map;
}
// The season's playoff games, in the order they were played (empty until the bracket is set).
function postseasonGames(season){
  return _postGamesBySeason[String(season||'')] || [];
}
function weekOpponentMap(team, season){
  const s=String(season||'');
  const tm=String(team||'').toUpperCase();
  const byS=_weeklyOppBySeason[s];
  return (byS && byS[tm]) ? byS[tm] : null;
}
function renderWeekOpponentRail(team, season, className=''){ 
  const s=String(season||'');
  if(!/^\d{4}$/.test(s)) return '';
  const tm=String(team||'').toUpperCase();
  const byWeek=weekOpponentMap(tm, s);
  if(!byWeek){
    ensureWeeklyOppSchedule(s);
    return `<div class="wr-opp-rail ${className}"><div class="wr-opp-loading">Loading weekly opponents…</div></div>`;
  }
  const cells=[];
  // The whole season on the rail; the weeks this team has not played yet are dimmed.
  const maxWk=(typeof tcSeasonMaxWeek==='function')?tcSeasonMaxWeek(s):18;
  const played=(typeof tcSeasonPlayedWeek==='function')?tcSeasonPlayedWeek(s, tm):maxWk;
  const span=Math.max(1,maxWk-1);
  // The rail is a picker on the projections page and on the Adv Metrics card alike: a played
  // game is a tap, every scored game wears its result — green W, red L — and the rest dim
  // while a pick is on. The pick is shared, so both cards show the same one.
  const pickable = className==='wr-opp-main' || className==='wr-opp-adv';
  const picks = pickable ? weekPicks(tm, s) : null;
  for(let wk=1; wk<=maxWk; wk++){
    const m=byWeek[wk];
    const ratio=((wk-1)/span).toFixed(6);
    const pos=`calc(var(--wr-pad, 0px) + (100% - (2 * var(--wr-pad, 0px))) * ${ratio})`;
    const laneCls = ((wk%2===0) ? ' wr-opp-top' : ' wr-opp-bottom') + (wk>played ? ' wr-unplayed' : '');
    if(!m || !m.opp){
      cells.push(`<div class="wr-opp-cell wr-opp-bye${laneCls}" style="left:${pos}" title="Week ${wk}: bye"><span class="wr-opp-stem"></span>—</div>`);
      continue;
    }
    const opp=String(m.opp).toUpperCase();
    const logo=(typeof NFL_LOGO==='function') ? NFL_LOGO(opp) : '';
    const ha=m.home?'vs':'@';
    const score = m.res ? ` · ${m.res} ${m.pf}-${m.pa}` : '';
    const canPick = pickable && wk<=played;
    const on = picks && picks.has(wk);
    // Every played game wears its result — green W, red L — picked or not; a pick adds the
    // ring and dims the rest, so the record reads at a glance and the pick still stands out.
    const pickCls = canPick ? ' wr-pickable' + (on ? ' wr-picked' : (picks && picks.size ? ' wr-dim' : '')) + (m.res ? ` wr-res-${m.res}` : '') : '';
    const tap = canPick ? ` role="button" tabindex="0" onclick="weekPickToggle('${tm}',${wk},event,'${s}')" onkeydown="if(event.key==='Enter'||event.key===' '){weekPickToggle('${tm}',${wk},event,'${s}');}"` : '';
    cells.push(`<div class="wr-opp-cell${laneCls}${pickCls}" style="left:${pos}" title="Week ${wk}: ${ha} ${opp}${score}${canPick?(on?' · tap to drop':' · tap to filter to this game'):''}"${tap}>
      <span class="wr-opp-stem"></span>
      <span class="wr-opp-ico">${logo?`<img src="${logo}" class="wr-opp-logo" alt="${opp}" onerror="this.style.display='none'">`:`<span class="wr-opp-fallback">${opp}</span>`}${(canPick && m.res)?`<span class="wr-res wr-res-badge" aria-label="${m.res==='W'?'Win':m.res==='L'?'Loss':'Tie'}">${m.res}</span>`:''}</span>
    </div>`);
  }
  return `<div class="wr-opp-rail ${className}">${cells.join('')}</div>`;
}
// ── Picked games: a week or several, filtered to on a tap ───────────────────
// Click a game on the rail (or its chip on a phone) and the page filters to that week; click
// more to add them; click anywhere off the card to clear. The picks ride the same filtered
// data the span slider builds, through a set of weeks instead of a range.
// The picks for a team (or the league key) in a season: the shared store first, else the
// projections state of the season on screen (which is also what the store mirrors into).
function weekPicks(team, season){
  const tm=String(team||'').toUpperCase();
  const s=String(season==null ? (typeof activeSeason!=='undefined' ? activeSeason : '') : season);
  const shared=getSharedWeekPicks(tm, s);
  if(shared) return new Set(shared);
  if(weekLocked()) return new Set();   // the lock's window has no picks: none, whatever this team once picked
  const st=(typeof userProj!=='undefined' && userProj && typeof activeSeason!=='undefined' && s===String(activeSeason)) ? userProj[tm] : null;
  return (st && Array.isArray(st.weekPick) && st.weekPick.length) ? new Set(st.weekPick) : new Set();
}
// Does this (team, season) drive the projections view — the one whose filtered data
// applyWeekRange builds? Anything else (the Adv card on the projection view, the league
// key, a past season's card) only needs the shared state and a repaint.
function _weekPickDrivesProj(team, season){
  return typeof activeSeason!=='undefined' && String(season)===String(activeSeason)
    && typeof userProj!=='undefined' && !!(userProj && userProj[team]);
}
function weekPickToggle(team, wk, ev, season){
  try{ if(ev && ev.stopPropagation) ev.stopPropagation(); }catch(e){}
  team=String(team||'').toUpperCase(); wk=Number(wk); if(!team || !wk) return;
  const s=String(season==null ? (typeof activeSeason!=='undefined' ? activeSeason : '') : season);
  const set=weekPicks(team, s);
  if(set.has(wk)) set.delete(wk); else set.add(wk);
  if(!set.size){ weekPickClear(team, s); return; }
  const weeks=[...set].sort((a,b)=>a-b);
  setSharedWeekPicks(team, s, weeks);
  setSharedWeekRange(team, s, weeks[0], weeks[weeks.length-1]);
  if(_weekPickDrivesProj(team, s)){
    userProj[team].weekPick=weeks;
    applyWeekRange(team, weeks[0], weeks[weeks.length-1], set);
  } else if(typeof renderContent==='function') renderContent();
  if(typeof _schemeIdentityRefresh==='function') _schemeIdentityRefresh();   // the Playbook's wheel shares these picks
}
function weekPickClear(team, season){
  team=String(team||'').toUpperCase();
  const s=String(season==null ? (typeof activeSeason!=='undefined' ? activeSeason : '') : season);
  setSharedWeekPicks(team, s, null);
  if(_weekPickDrivesProj(team, s)){
    userProj[team].weekPick=null;
    resetWeekRange(team);
  } else {
    setSharedWeekRange(team, s, 1, 18);
    if(typeof renderContent==='function') renderContent();
  }
  if(typeof _schemeIdentityRefresh==='function') _schemeIdentityRefresh();
}
// The phone's card is compact — the slider and its rail — until a tap inside it opens the
// row of game chips; a tap on a thumb, a chip, a game or the reset link is its own thing.
let _wrChipsOpen=false;
function weekCardTap(ev){
  const t=ev && ev.target;
  if(t && t.closest && t.closest('.wr-chip, .wr-opp-cell, .week-range-reset, .wr-lock, input, .tc-info-pop, #tcInfoPop')) return;
  const card=(t && t.closest) ? t.closest('.week-range-card') : null; if(!card) return;
  _wrChipsOpen=!card.classList.contains('wr-open');
  card.classList.toggle('wr-open', _wrChipsOpen);
  const more=card.querySelector('.wr-more'); if(more) more.textContent=_wrChipsOpen?'hide ▴':'games ▾';
}
// A click on the page's open space clears the picks — the "click off when you're done".
// A tab, a button, a link, a menu or the sidebar is never "off": the pick has to survive a
// walk from Passing to Receiving to Adv Metrics, which is the point of sharing it.
const WR_CLICK_OFF_KEEP='.week-range-card, .wr-chips, .tc-info-pop, #tcInfoPop, button, a, select, input, textarea, label, [role="button"], [role="tab"], [onclick], .tabs, .sub-tabs, .phase-tabs, .sidebar, .topbar, header, nav';
function weekPickClickOff(e){
  try{
    if(weekLocked()) return false;   // locked picks are meant to stay: the padlock or the clear chip lets them go
    const t=e.target;
    if(t && t.closest && t.closest(WR_CLICK_OFF_KEEP)) return;
    const cards=(typeof document!=='undefined' && document.querySelectorAll) ? document.querySelectorAll('.week-range-card[data-wr-team]') : [];
    let any=false;
    Array.from(cards).forEach(c=>{
      const tm=c.getAttribute('data-wr-team'), s=c.getAttribute('data-wr-season');
      if(tm && s && weekPicks(tm, s).size){ any=true; weekPickClear(tm, s); }
    });
    return any;
  }catch(err){ return false; }
}
if(typeof document!=='undefined' && document.addEventListener){
  document.addEventListener('click', weekPickClickOff, true);
}
// ── The week-range card: one builder, one class, for every surface ──────────────
// The projections tabs, a team's Adv Metrics card and the league-wide Advanced page all
// draw THIS card. What differs rides in on cfg — the ids the drag handlers update, the
// handlers themselves, the rail (opponents with their W or L, or the week numbers), and
// whether a pick is a game or a week. Edit the card here and every slider changes with it.
//   cfg: {team, season, lo, hi, maxWk, played, active, loading, league, idPrefix,
//         onDrag(which) -> js, onCommit -> js, onReset -> js, rail -> html, chips: bool}
function weekRangeCardHTML(cfg){
  const team=String(cfg.team||'').toUpperCase(), season=String(cfg.season||'');
  const league=!!cfg.league, px=cfg.idPrefix||'wr';
  const maxWk=cfg.maxWk||18, played=(cfg.played!=null)?cfg.played:maxWk, span=Math.max(1,maxWk-1);
  const lo=Math.min(cfg.lo||1, played), hi=Math.min(cfg.hi||maxWk, played);
  const loPct=(lo-1)/span*100, hiPct=(maxWk-hi)/span*100;
  const dead = played<maxWk ? `<div class="dual-slider-dead" style="left:${((played-1)/span*100).toFixed(2)}%" title="Weeks ${played+1}–${maxWk}: not played yet"></div>` : '';
  const picked=[...weekPicks(team, season)].sort((a,b)=>a-b);
  const open=(typeof _wrChipsOpen!=='undefined' && _wrChipsOpen);
  const what=league?'week':'game';
  const locked=weekLocked();
  const help=locked
    ? `locked · these weeks follow you to every page's slider · tap the padlock to let go`
    : `drag either end to zoom into a stretch of ${what}s · or tap a ${what} below to filter to it`;
  const icon=(typeof TC_ICON==='function')?TC_ICON('calendar'):'';
  const lockIcon=(typeof TC_ICON==='function')?TC_ICON(locked?'lock':'unlock'):(locked?'🔒':'🔓');
  const lockTitle=locked
    ? `Locked: weeks ${lo}–${hi}${picked.length?` (wk ${picked.join(', ')})`:''} on every week slider · tap to unlock`
    : 'Lock these weeks on every week slider in the app';
  const lockBtn=`<button type="button" class="wr-lock${locked?' on':''}" aria-pressed="${locked?'true':'false'}" title="${escAttr(lockTitle)}" aria-label="${escAttr(lockTitle)}" onclick="weekLockToggle('${escJsSingle(team)}','${escJsSingle(season)}',event)">${lockIcon}</button>`;
  return `<div class="week-range-card${open?' wr-open':''}${locked?' wr-locked':''}" data-wr-team="${team}" data-wr-season="${season}" onclick="weekCardTap(event)">
    <div class="week-range-label">
      <span>${icon} Filter weeks: <b id="${px}-lo-${team}">${lo}</b> – <b id="${px}-hi-${team}">${hi}</b>${played<maxWk?` <span class="week-range-hint">of ${played} played</span>`:''}${cfg.loading?' <span class="week-range-loading">loading…</span>':''}</span>
      ${cfg.active?`<span class="week-range-reset" onclick="${cfg.onReset}">↺ Reset to full season</span>`:`<span class="week-range-hint week-range-help">${help}</span>`}
      <span class="wr-tools">${lockBtn}<span class="wr-more" aria-hidden="true">${open?'hide ▴':`${what}s ▾`}</span></span>
    </div>
    ${picked.length?`<div class="week-range-picked">Picked ${what}${picked.length>1?'s':''}: <b>wk ${picked.join(', ')}</b> · click off to clear</div>`:''}
    <div class="dual-slider">
      <div class="dual-slider-track"></div>
      ${dead}<div class="dual-slider-fill" id="${px}-fill-${team}" style="left:${loPct}%;right:${hiPct}%"></div>
      <input type="range" min="1" max="${maxWk}" step="1" value="${lo}" class="dual-range dual-range-lo" oninput="${cfg.onDrag('lo')}" onchange="${cfg.onCommit}">
      <input type="range" min="1" max="${maxWk}" step="1" value="${hi}" class="dual-range dual-range-hi" oninput="${cfg.onDrag('hi')}" onchange="${cfg.onCommit}">
      ${cfg.rail||''}
    </div>
    ${cfg.chips===false?'':weekPickChipsHTML(team, season)}
  </div>`;
}
// The phone's way in: a game is too small a target on the rail, so a row of chips — week,
// opponent, the result — carries the same taps at thumb size.
function weekPickChipsHTML(team, season){
  const tm=String(team||'').toUpperCase(); const s=String(season||'');
  const league = typeof ADV_LEAGUE_RANGE_KEY!=='undefined' && tm===ADV_LEAGUE_RANGE_KEY;
  const byWeek=league ? null : weekOpponentMap(tm, s);
  if(!league && !byWeek) return '';
  const played=(typeof tcSeasonPlayedWeek==='function')?tcSeasonPlayedWeek(s, league?null:tm):18;
  const picks=weekPicks(tm, s);
  const chips=[];
  for(let wk=1; wk<=played; wk++){
    const on=picks.has(wk);
    if(league){   // the league-wide card: a week is a week, no opponent to name
      chips.push(`<button type="button" class="wr-chip${on?' wr-picked':''}" onclick="weekPickToggle('${tm}',${wk},event,'${s}')" title="Week ${wk}"><b>${wk}</b> wk</button>`);
      continue;
    }
    const m=byWeek[wk]; if(!m || !m.opp) continue;
    chips.push(`<button type="button" class="wr-chip${on?' wr-picked':''}${m.res?` wr-res-${m.res}`:''}" onclick="weekPickToggle('${tm}',${wk},event,'${s}')" title="Week ${wk}: ${m.home?'vs':'@'} ${m.opp}${m.res?` · ${m.res} ${m.pf}-${m.pa}`:''}"><b>${wk}</b> ${m.home?'vs':'@'} ${escHtml(String(m.opp))}${m.res?`<span class="wr-res">${m.res}</span>`:''}</button>`);
  }
  if(!chips.length) return '';
  return `<div class="wr-chips">${chips.join('')}${picks.size?`<button type="button" class="wr-chip wr-chip-clear" onclick="weekPickClear('${tm}','${s}')">clear</button>`:''}</div>`;
}

// opts.pickTeam (with opts.season) makes the numbers taps — the league-wide card's picker,
// where a week is a week: the picked ones ring, the rest dim while a pick is on.
function renderWeekNumberRail(className='', opts){
  opts=opts||{};
  const cells=[];
  const s=(opts.season!=null) ? String(opts.season) : ((typeof activeSeason!=='undefined')?activeSeason:undefined);
  const maxWk=(typeof tcSeasonMaxWeek==='function' && s!==undefined)?tcSeasonMaxWeek(s):18;
  const played=(typeof tcSeasonPlayedWeek==='function' && s!==undefined)?tcSeasonPlayedWeek(s):maxWk;
  const span=Math.max(1,maxWk-1);
  const pickTeam=opts.pickTeam ? String(opts.pickTeam).toUpperCase() : '';
  const picks=pickTeam ? weekPicks(pickTeam, s) : null;
  for(let wk=1; wk<=maxWk; wk++){
    const ratio=((wk-1)/span).toFixed(6);
    const pos=`calc(var(--wr-pad, 0px) + (100% - (2 * var(--wr-pad, 0px))) * ${ratio})`;
    const laneCls = ((wk%2===0) ? ' wr-week-top' : ' wr-week-bottom') + (wk>played ? ' wr-unplayed' : '');
    const canPick = !!pickTeam && wk<=played;
    const on = canPick && picks.has(wk);
    const pickCls = canPick ? ' wr-pickable' + (on ? ' wr-picked' : (picks.size ? ' wr-dim' : '')) : '';
    const tap = canPick ? ` role="button" tabindex="0" onclick="weekPickToggle('${pickTeam}',${wk},event,'${s}')" onkeydown="if(event.key==='Enter'||event.key===' '){weekPickToggle('${pickTeam}',${wk},event,'${s}');}"` : '';
    cells.push(`<div class="wr-week-cell${laneCls}${pickCls}" style="left:${pos}" title="Week ${wk}${canPick?(on?' · tap to drop':' · tap to filter to this week'):''}"${tap}>
      <span class="wr-week-stem"></span>
      <span class="wr-week-num">${wk}</span>
    </div>`);
  }
  return `<div class="wr-week-rail ${className}">${cells.join('')}</div>`;
}

// Sum one player's weekly rows between fromWk..toWk (inclusive), restricted to the
// given team (so a trade mid-window doesn't blend two teams' stats together).
function sumWeeklyRange(weekly, team, fromWk, toWk, weeks){
  const out = {receiving_targets:0, receptions:0, receiving_yards:0, receiving_tds:0,
               rushing_attempts:0, rushing_yards:0, rushing_tds:0, games_played:0};
  for(const wk in (weekly||{})){
    const wn = parseInt(wk);
    if(isNaN(wn) || wn<fromWk || wn>toWk) continue;
    if(weeks && weeks.size && !weeks.has(wn)) continue;   // picked games: only those weeks
    const row = weekly[wk];
    if(!row || typeof row!=='object' || row.team!==team) continue;
    const s = row.stats||{};
    if(s.gp) out.games_played += s.gp;
    out.receiving_targets += s.rec_tgt||0;
    out.receptions        += s.rec||0;
    out.receiving_yards   += s.rec_yd||0;
    out.receiving_tds     += s.rec_td||0;
    out.rushing_attempts  += s.rush_att||0;
    out.rushing_yards     += s.rush_yd||0;
    out.rushing_tds       += s.rush_td||0;
  }
  return out;
}

// QB version of sumWeeklyRange: passing + rushing totals over the requested window, restricted
// to the same team so a traded player's split doesn't blend multiple rosters together.
// Did a quarterback lead the offense that week? Half the team's snaps or more — the same
// line the seed builder draws for past seasons. Mop-up duty (Flacco at 8% of the snaps
// behind Burrow) is an appearance, not a game; a week Sleeper logged without snap counts
// counts if he played; a week with the team's snaps logged and none of his own does not.
// Everything he did still adds to the totals.
var TC_QB_START_SNAP = 0.50;
function tcQbStarted(st){
  if(!st || !((st.gp||0)>0)) return false;
  // the team's snaps are logged but none are his: he was active, not under center
  const tm=Number(st.tm_off_snp), off=Number(st.off_snp)||0;
  if(!(tm>0)) return true;
  return off/tm >= TC_QB_START_SNAP;
}
function sumWeeklyRangeQB(weekly, team, fromWk, toWk, weeks){
  const out = {pass_yards:0, pass_att:0, pass_td:0, comp:0, pass_int:0,
               rush_att:0, rush_yards:0, rush_td:0, games_played:0};
  for(const wk in (weekly||{})){
    const wn = parseInt(wk);
    if(isNaN(wn) || wn<fromWk || wn>toWk) continue;
    if(weeks && weeks.size && !weeks.has(wn)) continue;
    const row = weekly[wk];
    if(!row || typeof row!=='object' || row.team!==team) continue;
    const s = row.stats||{};
    if(tcQbStarted(s)) out.games_played += 1;
    out.pass_yards += s.pass_yd||0;
    out.pass_att   += s.pass_att||0;
    out.pass_td    += s.pass_td||0;
    out.comp       += s.pass_cmp||0;
    out.pass_int   += s.pass_int||0;
    out.rush_att   += s.rush_att||0;
    out.rush_yards += s.rush_yd||0;
    out.rush_td    += s.rush_td||0;
  }
  return out;
}

// Fetch + cache weekly data for every WR/RB/TE on a team's roster (reference season),
// then build {player_id -> filtered totals} for the given week window. Players whose
// fetch fails just fall back to season totals (handled by the caller).
async function buildWeekFilterData(team, season, fromWk, toWk, weeks){
  const roster=[...getBase(team,'WR'),...getBase(team,'TE'),...getBase(team,'RB')]
    .filter(p=>p.player_id);
  const results = await Promise.allSettled(
    roster.map(p=>fetchPlayerWeekly(p.player_id, season).then(w=>({pid:p.player_id, weekly:w})))
  );
  const data={};
  for(const r of results){
    if(r.status!=='fulfilled'||!r.value||!r.value.weekly) continue;
    data[r.value.pid]=sumWeeklyRange(r.value.weekly, team, fromWk, toWk, weeks);
  }
  return data;
}

// Per-QB filtered totals for the active week window. The passing/rushing tabs already use the
// aggregated QB pool; this finer map powers the QB phase itself and the 17-game pace tooltip.
async function buildWeekFilterQBData(team, season, fromWk, toWk, weeks){
  const qbs=getBase(team,'QB').filter(p=>p.player_id);
  const results = await Promise.allSettled(
    qbs.map(p=>fetchPlayerWeekly(p.player_id, season).then(w=>({pid:p.player_id, weekly:w})))
  );
  const data={};
  for(const r of results){
    if(r.status!=='fulfilled'||!r.value||!r.value.weekly) continue;
    data[r.value.pid]=sumWeeklyRangeQB(r.value.weekly, team, fromWk, toWk, weeks);
  }
  return data;
}

// Same idea for the team's QB(s) — used ONLY to keep the receiving-yards-available pool
// sane while a week window is active (does not touch the QB tab/editing state at all).
async function buildWeekFilterQBPool(team, season, fromWk, toWk, weeks){
  const qbs=getBase(team,'QB').filter(p=>p.player_id);
  const results = await Promise.allSettled(
    qbs.map(p=>fetchPlayerWeekly(p.player_id, season).then(w=>({pid:p.player_id, weekly:w})))
  );
  let pass_yards=0, pass_att=0, pass_tds=0, comp=0;
  for(const r of results){
    if(r.status!=='fulfilled'||!r.value||!r.value.weekly) continue;
    for(const wk in r.value.weekly){
      const wn=parseInt(wk); if(isNaN(wn)||wn<fromWk||wn>toWk) continue;
      if(weeks && weeks.size && !weeks.has(wn)) continue;
      const row=r.value.weekly[wk];
      if(!row||typeof row!=='object'||row.team!==team) continue;
      const s=row.stats||{};
      pass_yards+=s.pass_yd||0; pass_att+=s.pass_att||0; pass_tds+=s.pass_td||0; comp+=s.pass_cmp||0;
    }
  }
  return {pass_yards, pass_att, pass_tds, comp};
}

// Overlay week-filtered totals onto a roster list (used by initPassingShares /
// initRushingShares). Players with no filtered data (fetch still pending or failed)
// keep their season totals so the tab doesn't silently go blank.
function applyWeekFilterOverrides(list, filterData){
  if(!filterData) return list;
  return list.map(p=>{
    const f = p.player_id && filterData[p.player_id];
    if(!f) return p;
    return Object.assign({}, p, {
      receiving_targets:f.receiving_targets, receptions:f.receptions,
      receiving_yards:f.receiving_yards, receiving_tds:f.receiving_tds,
      rushing_attempts:f.rushing_attempts, rushing_yards:f.rushing_yards,
      rushing_tds:f.rushing_tds, games_played:f.games_played,
    });
  });
}

// HTML-escape a string that is going into a title="..." attribute.
function escAttr(s){
  return String(s==null?'':s)
    .replace(/&/g,'&amp;').replace(/"/g,'&quot;')
    .replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// HTML text-node escaping (safe for generic innerHTML interpolation in text content).
function escHtml(s){
  return String(s==null?'':s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');
}

// Viewport size for positioning fixed popups. visualViewport (when present) tracks the
// iOS/Android on-screen keyboard, which window.innerHeight does NOT — a popup opened while
// an input is focused would otherwise be placed under the keyboard and be unreachable.
function tcViewportSize(){
  const vv=(typeof window!=='undefined' && window.visualViewport) ? window.visualViewport : null;
  return { vw:(vv&&vv.width)||window.innerWidth||360, vh:(vv&&vv.height)||window.innerHeight||640 };
}
// Escape for JS single-quoted string literals used inside inline event attributes.
function escJsSingle(s){
  return String(s==null?'':s)
    .replace(/\\/g,'\\\\')
    .replace(/'/g,"\\'")
    .replace(/\r/g,'\\r')
    .replace(/\n/g,'\\n')
    .replace(/\u2028/g,'\\u2028')
    .replace(/\u2029/g,'\\u2029');
}
// Close any open 17-game pace popovers. The document-level click and capture-phase scroll
// listeners below call this on EVERY tap/scroll in the app — the flag makes those calls a
// boolean check instead of an app-wide querySelectorAll. ("Maybe open" is fine: a pop closed
// via its own ✕ leaves the flag set, and the next call does one sweep and clears it.)
let _pacePopsMaybeOpen=false;
function closeWeekFilterPacePops(){
  if(!_pacePopsMaybeOpen) return;
  if(!document || !document.querySelectorAll) return;
  document.querySelectorAll('.pace-info-pop').forEach(el=>el.remove());
  _pacePopsMaybeOpen=false;
}
// Toggle a persistent, selectable popover containing the 17-game pace text so the user can
// copy it without racing a hover tooltip.
function toggleWeekFilterPace(btn, text){
  if(!btn || !btn.parentNode) return;
  const wrap = btn.parentNode;
  const existing = wrap.querySelector ? wrap.querySelector('.pace-info-pop') : null;
  if(existing){ existing.remove(); return; }
  closeWeekFilterPacePops();
  const pop = document.createElement('div');
  pop.className='pace-info-pop';
  pop.onclick=(e)=>e.stopPropagation();
  pop.innerHTML = `<div class="pace-info-pop-head">
      <span class="pace-info-pop-lbl">17-game pace</span>
      <button class="pace-info-pop-close" onclick="this.closest('.pace-info-pop').remove()" aria-label="Close">✕</button>
    </div>
    <div class="pace-info-pop-body">${escAttr(text)}</div>`;
  wrap.appendChild(pop);
  _pacePopsMaybeOpen=true;
  // Position as viewport-fixed and clamp so it never runs off-screen (mobile or narrow desktop).
  // Prefer right-aligned to the button and below it; flip above / clamp to the edges as needed.
  try{
    const M=8, {vw, vh}=tcViewportSize();
    const br=btn.getBoundingClientRect(), pr=pop.getBoundingClientRect();
    let left=br.right-pr.width;
    if(left+pr.width>vw-M) left=vw-M-pr.width;
    if(left<M) left=M;
    let top=br.bottom+6;
    if(top+pr.height>vh-M) top=br.top-pr.height-6;   // flip above when no room below
    if(top<M) top=M;
    pop.style.position='fixed'; pop.style.left=left+'px'; pop.style.top=top+'px'; pop.style.right='auto';
  }catch(e){ /* positioning is best-effort; CSS fallback still shows it */ }
}
if(document && document.addEventListener){
  document.addEventListener('click', e=>{
    const t=e.target;
    if(t && t.closest && t.closest('.pace-info-wrap')) return;
    closeWeekFilterPacePops();
  });
  // The popover is viewport-fixed, so close it on scroll to avoid it detaching from its button.
  if(typeof window!=='undefined' && window.addEventListener) window.addEventListener('scroll', closeWeekFilterPacePops, true);
}
// 17-game pace helper shown beside a player's name when a historical week window is active.
// Scale from GAMES PLAYED in the filtered sample, not week span, so missed games/injuries are
// represented realistically. Returns '' when no filtered sample is available.
function weekFilterPaceText(state, pid, mode){
  if(activeSeason==='proj' || !state || !isWeekFilterActive(state) || !pid) return '';
  const src = (mode==='qb') ? (state.weekFilterQBData && state.weekFilterQBData[pid])
                            : (state.weekFilterData && state.weekFilterData[pid]);
  if(!src || !src.games_played) return '';
  const [lo,hi]=state.weekFilter||[1,18];
  const gp=src.games_played;
  const scale=v=>Math.round((v||0)/gp*SEASON_GAMES);
  let parts=[];
  if(mode==='qb'){
    parts=[`${scale(src.pass_yards).toLocaleString()} pass yds`, `${scale(src.pass_td)} pass TD`, `${scale(src.pass_att)} att`,
           `${scale(src.rush_att)} rush att`, `${scale(src.rush_yards)} rush yds`, `${scale(src.rush_td)} rush TD`];
  } else if(mode==='rush'){
    parts=[`${scale(src.rushing_attempts)} att`, `${scale(src.rushing_yards).toLocaleString()} rush yds`, `${scale(src.rushing_tds)} rush TD`];
  } else {
    parts=[`${scale(src.receiving_targets)} tgt`, `${scale(src.receptions)} rec`, `${scale(src.receiving_yards).toLocaleString()} rec yds`, `${scale(src.receiving_tds)} rec TD`];
  }
  return `17-game pace from weeks ${lo}-${hi} (${gp} game${gp===1?'':'s'}): ${parts.join(' · ')}`;
}
// Compute per-game FPTS for a player entry from passing_shares / rushing.shares.
// Uses the baseline_* values which already reflect the active week-range window
// (initPassingShares/initRushingShares rebuild from filtered data when active).
// Excludes games where the player didn't play via p.games_played.
// Always includes ALL fantasy-relevant stats (rush + rec) so dual-threat players
// like McCaffrey show their full FPTS regardless of which tab they appear on.
function sidebarFptsPerGame(p, mode){
  if(activeSeason==='proj' || typeof scoringSettings==='undefined') return null;
  const gp = p.games_played || 0;
  if(gp <= 0) return null;
  const sc = scoringSettings;
  // In rec mode: baseline_yards/tds = receiving. In rush mode: baseline_yards/tds = rushing.
  // The complementary side is stored under explicit names (baseline_rush_*/baseline_rec_*).
  const rec    = p.baseline_rec || 0;
  const rec_yd = mode==='rec' ? (p.baseline_yards||0) : (p.baseline_rec_yards||0);
  const rec_td = mode==='rec' ? (p.baseline_tds||0)   : (p.baseline_rec_tds||0);
  const rush_yd= mode==='rush'? (p.baseline_yards||0) : (p.baseline_rush_yards||0);
  const rush_td= mode==='rush'? (p.baseline_tds||0)   : (p.baseline_rush_tds||0);
  let fpts = 0;
  fpts += rec * (sc.receptions||0);
  fpts += rec_yd / (sc.receiving_yards_yardage||10);
  fpts += rec_td * (sc.receiving_touchdowns||6);
  fpts += rush_yd / (sc.rushing_yards_yardage||10);
  fpts += rush_td * (sc.rushing_touchdowns||6);
  return fpts / gp;
}
// Phone layout: the pts/g chip fought the player's NAME for width in the share rows (with an
// owner pill too, names collapsed to one letter). So the name row keeps the chip only on wide
// screens (.fptsg-top) and phones get it as one more stat in the row below (.fptsg-stat).
function sidebarFptsTagTop(p, mode){
  const t=sidebarFptsTag(p, mode);
  return t?`<span class="fptsg-top">${t}</span>`:'';
}
function sidebarFptsStat(p, mode){
  const v = sidebarFptsPerGame(p, mode);
  if(v==null) return '';
  return `<span class="share-stat fptsg-stat">Pts/G <b>${v.toFixed(1)}</b>${_fptsPgRank(p, v, mode)}</span>`;
}
// His standing at the position in pts/game over the weeks on screen (64-pcard-rank.js).
function _fptsPgRank(p, v, mode){
  if(typeof leagueFptsPgChip!=='function' || !(typeof _rankChipsOn==='function' && _rankChipsOn())) return '';
  const pos = mode==='qb' ? 'QB' : String((p && p.pos) || (mode==='rush' ? 'RB' : '')).toUpperCase();
  return leagueFptsPgChip(pos, v, p && p.games_played);
}
function sidebarFptsTag(p, mode){
  const v = sidebarFptsPerGame(p, mode);
  if(v==null) return '';
  const noteTeam=String((p&&p.team)||currentTeam||'').toUpperCase();
  const notePlayer=noteTargetFromArgs((p&&((p.player_id)||p.name))||'', (p&&p.pos)||'', noteTeam);
  const ctx=activeSeason==='proj'
    ? `${PROJ_SEASON} projections · ${(teamDisplayName(noteTeam)||noteTeam||'Team')} ${(mode==='rush')?'rushing':'receiving'} shares`
    : historicalTagContext(`${activeSeason} ${(mode==='rush')?'rushing':'receiving'} shares`, noteTeam, activeSeason);
  const shown=`${v.toFixed(1)} pts/g`;
  return noteWrapHtml(`<span class="share-fptsg">${v.toFixed(1)} <span class="share-fptsg-label">pts/g</span></span>`, {
    label:'Fantasy Points Per Game',
    value:shown,
    source:'projection_builder_fpts',
    statKey:(mode==='rush')?'rush_fpts_per_game':'rec_fpts_per_game',
    context:ctx,
    player:notePlayer,
    team:noteTeam,
    relevance:(mode==='rush')?'RB':'WR,TE,RB'
  }, 'note-tag-hit') + _fptsPgRank(p, v, mode);
}
function qbFptsPerGame(qb){
  if(activeSeason==='proj' || typeof scoringSettings==='undefined') return null;
  const gp = qb.games_played || 0;
  if(gp <= 0) return null;
  const sc = scoringSettings;
  let fpts = 0;
  fpts += (qb.passing_yards||0) / (sc.passing_yards_yardage||25) * (sc.passing_yards_points!=null?sc.passing_yards_points:1);
  fpts += (qb.passing_tds||0) * (sc.passing_touchdowns||4);
  fpts += (qb.interceptions_thrown||0) * (sc.interceptions_thrown||-2);
  fpts += (qb.qb_rush_yards||0) / (sc.rushing_yards_yardage||10) * (sc.rushing_yards_points!=null?sc.rushing_yards_points:1);
  fpts += (qb.qb_rush_tds||0) * (sc.rushing_touchdowns||6);
  return fpts / gp;
}
function qbFptsTag(qb){
  const v = qbFptsPerGame(qb);
  if(v==null) return '';
  const noteTeam=String((qb&&qb.team)||currentTeam||'').toUpperCase();
  const notePlayer=noteTargetFromArgs((qb&&((qb.player_id)||qb.name))||'', 'QB', noteTeam);
  const ctx=activeSeason==='proj'
    ? `${PROJ_SEASON} projections · ${(teamDisplayName(noteTeam)||noteTeam||'Team')} passing`
    : historicalTagContext(`${activeSeason} passing`, noteTeam, activeSeason);
  const shown=`${v.toFixed(1)} pts/g`;
  return noteWrapHtml(`<span class="share-fptsg">${v.toFixed(1)} <span class="share-fptsg-label">pts/g</span></span>`, {
    label:'Fantasy Points Per Game',
    value:shown,
    source:'projection_builder_qb',
    statKey:'qb_fpts_per_game',
    context:ctx,
    player:notePlayer,
    team:noteTeam,
    relevance:'QB'
  }, 'note-tag-hit') + _fptsPgRank(qb, v, 'qb');
}

// 17-game pace for the season IN PROGRESS, from the aggregates already in HISTORY — the
// Live view gets the same ⓘ popup the week-range slider gives past seasons, no filter (and
// no extra fetches) required.
function liveSeasonPaceText(pid, mode){
  if(typeof tcIsLiveSeason!=='function' || !tcIsLiveSeason(activeSeason)) return '';
  const rec=(pid && typeof HISTORY!=='undefined' && HISTORY[pid]) ? HISTORY[pid][String(activeSeason)] : null;
  if(!rec) return '';
  const sum=(typeof _paceSumStints==='function') ? _paceSumStints(rec) : null;
  if(!sum || !(sum.games_played>0)) return '';
  const gp=sum.games_played;
  const scale=v=>Math.round((v||0)/gp*SEASON_GAMES);
  let parts=[];
  if(mode==='qb'){
    parts=[`${scale(sum.passing_yards).toLocaleString()} pass yds`, `${scale(sum.passing_tds)} pass TD`, `${scale(sum.passing_attempts)} att`,
           `${scale(sum.rushing_attempts)} rush att`, `${scale(sum.rushing_yards)} rush yds`, `${scale(sum.rushing_tds)} rush TD`];
  } else if(mode==='rush'){
    parts=[`${scale(sum.rushing_attempts)} att`, `${scale(sum.rushing_yards).toLocaleString()} rush yds`, `${scale(sum.rushing_tds)} rush TD`, `${scale(sum.receptions)} rec`];
  } else {
    parts=[`${scale(sum.receiving_targets)} tgt`, `${scale(sum.receptions)} rec`, `${scale(sum.receiving_yards).toLocaleString()} rec yds`, `${scale(sum.receiving_tds)} rec TD`];
  }
  const last=Array.isArray(rec) ? rec[rec.length-1] : rec;   // the current stint carries the team
  const wk=liveSeasonPaceWeek(gp, last && last.team);
  return `17-game pace thru week ${wk} (${gp} game${gp===1?'':'s'}): ${parts.join(' · ')}`;
}
// The week the season-to-date aggregate runs through. completedWeeks() alone lags: Sleeper's
// aggregate carries the week IN PROGRESS play by play, so on a Friday after Thursday night
// the games count already includes this week while the counter still says last week. The
// player's own games count (more games than completed weeks → this week is in) and their
// team's game state on this week's board (kicked off → this week is in, played or not) move
// the label as the week goes; before either, it is the last completed week.
function liveSeasonPaceWeek(gp, team){
  const done=(typeof completedWeeks==='function') ? completedWeeks() : 0;
  const cur=(typeof TC_SEASON!=='undefined' && TC_SEASON.phase==='regular') ? Number(TC_SEASON.week||0) : 0;
  if(cur>done){
    if(gp>done) return cur;
    try{
      if(team && typeof tcTeamGameState==='function' && typeof tcBoardWeek==='function' && tcBoardWeek()===cur){
        const g=tcTeamGameState(team);
        if(g && (g.state==='in' || g.state==='post')) return cur;
      }
    }catch(e){}
  }
  return done>0 ? done : gp;
}
function weekFilterPaceButton(state, pid, mode){
  let text = weekFilterPaceText(state, pid, mode);
  let source='week_range_pace', ctxBase=`${activeSeason} week range`;
  if(!text){
    text = liveSeasonPaceText(pid, mode);
    if(text){ source='live_season_pace'; ctxBase=`${activeSeason} season to date`; }
  }
  if(!text) return '';
  const target = noteTargetFromArgs(pid, '', currentTeam||'');
  return `<span class="pace-info-wrap"${noteTagAttrs({ label:'17-game pace', value:text, source, statKey:'pace', context:historicalTagContext(ctxBase, target&&target.team, activeSeason), player:target, team:target&&target.team })}><button class="pace-info-btn" onclick="toggleWeekFilterPace(this, ${pcardArg(text)})" aria-label="Show 17-game pace">i</button></span>`;
}

function isWeekFilterActive(state){
  return !!(state.weekFilter && (state.weekFilter[0]>1 || state.weekFilter[1]<18));
}

function noteWeekRangeSuffix(team, season){
  const s = String(season==null ? activeSeason : season);
  if(s==='proj') return '';
  const tm = String(team||currentTeam||'').toUpperCase();
  let range = (typeof getSharedWeekRange==='function') ? getSharedWeekRange(tm, s) : null;
  const localRange = (s===String(activeSeason) && userProj && userProj[tm] && Array.isArray(userProj[tm].weekFilter))
    ? userProj[tm].weekFilter
    : null;
  const sharedFullSeason = Array.isArray(range) && range.length>=2
    && (parseInt(range[0], 10) || 1)===1 && (parseInt(range[1], 10) || 18)===18;
  const localFiltered = Array.isArray(localRange) && localRange.length>=2
    && ((parseInt(localRange[0], 10) || 1)>1 || (parseInt(localRange[1], 10) || 18)<18);
  if((!Array.isArray(range) || range.length<2 || (sharedFullSeason && localFiltered)) && localRange){
    range = localRange;
  }
  if(!Array.isArray(range) || range.length<2) return '';
  const lo = Math.max(1, parseInt(range[0], 10) || 1);
  const hi = Math.max(lo, Math.min(18, parseInt(range[1], 10) || 18));
  if(lo===1 && hi===18) return '';
  return ` · weeks ${lo}-${hi}`;
}

function historicalTagContext(base, team, season){
  return `${String(base||'').trim()}${noteWeekRangeSuffix(team, season)}`;
}

// Kick off a week-range fetch+recompute+rerender. Called when the slider is released.
async function applyWeekRange(team, fromWk, toWk, weeks){
  const state=userProj[team]; if(!state) return;
  if(!(weeks && weeks.size)){ state.weekPick=null; setSharedWeekPicks(team, activeSeason, null); }   // the slider's span replaces any picked games
  else { state.weekPick=[...weeks].sort((a,b)=>a-b); setSharedWeekPicks(team, activeSeason, state.weekPick); }
  setSharedWeekRange(team, activeSeason, fromWk, toWk);
  state.weekFilter=[fromWk,toWk];
  state.weekFilterSig=weekFilterSig(fromWk, toWk, weeks);
  state.weekFilterLoading=true;
  // Two quick commits ([1,9] then [1,5]) used to race: whichever resolved LAST wrote the
  // data while the label already said the newest range. Only the newest commit may land.
  const seq = (state._wfSeq = (state._wfSeq||0) + 1);
  renderContent();
  try{
    const [skillData, qbPool, qbData] = await Promise.all([
      buildWeekFilterData(team, activeSeason, fromWk, toWk, weeks),
      buildWeekFilterQBPool(team, activeSeason, fromWk, toWk, weeks),
      buildWeekFilterQBData(team, activeSeason, fromWk, toWk, weeks),
    ]);
    if(seq !== state._wfSeq) return;   // superseded by a newer range
    // If all player fetches were blocked (CORS / offline), skillData will be empty.
    // Detect this and show a clear message rather than silently leaving stats unchanged.
    const hasData = skillData && Object.keys(skillData).length > 0;
    if(!hasData){
      state.weekFilterLoading=false;
      state.weekFilter=null;
      setSharedWeekRange(team, activeSeason, 1, 18);
      toast('Weekly data unavailable — open the app from a web server or GitHub Pages to use the week-range filter','err');
      renderContent();
      return;
    }
    state.weekFilterData=skillData;
    state.weekFilterQBPool=qbPool;
    state.weekFilterQBData=qbData;
    state.weekFilterLoading=false;
    state.passing_shares=null; state.rushing.shares=null;  // force rebuild from filtered data
    initPassingShares(team); initRushingShares(team);
    renderContent();
  }catch(e){
    state.weekFilterLoading=false;
    toast('Could not load weekly data for that range','err');
    renderContent();
  }
}
function resetWeekRange(team){
  const state=userProj[team]; if(!state) return;
  setSharedWeekRange(team, activeSeason, 1, 18); setSharedWeekPicks(team, activeSeason, null);
  state.weekFilter=null; state.weekPick=null; state.weekFilterSig=null; state.weekFilterData=null; state.weekFilterQBPool=null; state.weekFilterQBData=null;
  state.passing_shares=null; state.rushing.shares=null;
  initPassingShares(team); initRushingShares(team);
  renderContent();
}
// Live label update while dragging (cheap — no fetch until release).
function weekRangeDrag(team, which, val){
  const state=userProj[team]; if(!state) return;
  const cur = getSharedWeekRange(team, activeSeason);
  const maxWk=(typeof tcSeasonMaxWeek==='function')?tcSeasonMaxWeek(activeSeason):18;
  const played=(typeof tcSeasonPlayedWeek==='function')?tcSeasonPlayedWeek(activeSeason, team):maxWk;
  let [lo,hi]=cur; hi=Math.min(hi,played); lo=Math.min(lo,played);
  val=Math.min(parseInt(val)||1, played);   // a thumb never reaches a week not yet played
  if(which==='lo'){ lo=Math.min(val,hi); } else { hi=Math.max(val,lo); }
  const loEl=document.getElementById(`wr-lo-${team}`); if(loEl) loEl.textContent=lo;
  const hiEl=document.getElementById(`wr-hi-${team}`); if(hiEl) hiEl.textContent=hi;
  const fill=document.getElementById(`wr-fill-${team}`);
  const span=Math.max(1,maxWk-1);
  if(fill){ fill.style.left=((lo-1)/span*100)+'%'; fill.style.right=((maxWk-hi)/span*100)+'%'; }
  state._weekDragPending=[lo,hi];
}
function weekRangeCommit(team){
  const state=userProj[team]; if(!state||!state._weekDragPending) return;
  const [lo,hi]=state._weekDragPending;
  setSharedWeekRange(team, activeSeason, lo, hi);
  applyWeekRange(team, lo, hi);
}
const TEAMS = ['CIN','PIT','BAL','CLE','HOU','JAX','TEN','IND','BUF','NE',
  'MIA','NYJ','KC','LAC','LV','DEN','GB','DET','MIN','CHI','TB','CAR',
  'ATL','NO','PHI','DAL','WAS','NYG','LAR','SF','SEA','ARI'];
const PCOLORS = ['#4a9eff','#00d4aa','#ff6b35','#c084fc','#fbbf24','#f472b6',
  '#34d399','#a78bfa','#fb923c','#60a5fa','#e879f9','#38bdf8','#f97316','#86efac'];
const SEASON_GAMES = 17;
const TARGET_RATE = 0.95; // targets ≈ pass attempts × this
// Jan/Feb still belong to the previous league year — the season that just played its playoffs.
function _tcMonthAwareYear(d){ const y=d.getFullYear(); return d.getMonth()<2 ? y-1 : y; }
let PROJ_SEASON = Number((typeof SEED_SEASON!=='undefined') ? SEED_SEASON : _tcMonthAwareYear(new Date()));
if(!Number.isFinite(PROJ_SEASON)) PROJ_SEASON = _tcMonthAwareYear(new Date());
// Single source of truth for "now" in NFL terms. A const object mutated in place so early
// references (concat order) never see a reassignment. source: 'fallback' | 'seed' | 'sleeper'.
const TC_SEASON = { year: PROJ_SEASON, phase: 'off', week: 0, source: 'fallback', fetchedAt: 0 };
const _tcScenarioName = document.getElementById('scenarioName');
if(_tcScenarioName) _tcScenarioName.value = PROJ_SEASON + ' Projections';

function _tcApplyProjSeason(nextSeason){
  const next = Number(nextSeason);
  if(!Number.isFinite(next) || next<2000 || next>2100) return PROJ_SEASON;
  const prev = PROJ_SEASON;
  if(next===prev) return PROJ_SEASON;
  PROJ_SEASON = next;
  const nameEl = document.getElementById('scenarioName');
  if(nameEl){
    const prevDefault = `${prev} Projections`;
    if(!nameEl.value || nameEl.value===prevDefault) nameEl.value = `${PROJ_SEASON} Projections`;
  }
  if(typeof SHARP_SEASON!=='undefined'){
    const prevSharp = Number(prev)-1;
    if(!Number.isFinite(Number(SHARP_SEASON)) || Number(SHARP_SEASON)===prevSharp){
      SHARP_SEASON = PROJ_SEASON-1;
    }
  }
  return PROJ_SEASON;
}

// Adopt a full Sleeper /state/nfl payload: season, phase and week — not just the year.
function _tcApplySleeperState(s){
  if(!s || typeof s!=='object') return TC_SEASON;
  if(TC_SEASON.frozen) return TC_SEASON;   // time machine: a live payload never unfreezes the clock
  const y = Number(s.league_season || s.season);
  if(Number.isFinite(y) && y>=2000 && y<=2100){ TC_SEASON.year = y; _tcApplyProjSeason(y); }
  const st = String(s.season_type||'').toLowerCase();
  if(st==='pre'||st==='regular'||st==='post'||st==='off') TC_SEASON.phase = st;
  let wk = Number(s.week!=null ? s.week : (s.display_week!=null ? s.display_week : s.leg));
  // The app counts the playoffs as weeks 19-22 (Wild Card … Super Bowl). Should Sleeper ever
  // report them as 1-4 of the post-season instead, they land on the same numbers.
  const postRound = (w)=> (st==='post' && Number.isFinite(w) && w>=1 && w<=4) ? w+18 : w;
  wk = postRound(wk);
  if(Number.isFinite(wk) && wk>=0 && wk<=23) TC_SEASON.week = wk;
  // Sleeper's own "week to show" lags its week counter through Tuesday; the tracker reads it.
  const dw = postRound(Number(s.display_week));
  TC_SEASON.displayWeek = (Number.isFinite(dw) && dw>=0 && dw<=23) ? dw : null;
  TC_SEASON.source = 'sleeper';
  TC_SEASON.fetchedAt = Date.now();
  return TC_SEASON;
}
// ── The tracker's week ────────────────────────────────────────────────────────
// Sleeper's week counter rolls over on Tuesday morning, hours after Monday night. The game
// tracker — the Game Center, the Leaders, the sidebar's dots and records — holds the finished
// week instead, through Tuesday and until Wednesday 06:00 Eastern, so the morning-after look
// still finds everything that happened. It holds only while Sleeper itself still displays the
// finished week (display_week behind week), so a season with an odd calendar never shows a
// week too early; a frozen time machine never holds.
function tcHoldsFinishedWeek(now){
  const d = now ? new Date(now) : new Date();
  let dow, hour;
  try{
    const parts = new Intl.DateTimeFormat('en-US', { timeZone:'America/New_York', weekday:'short', hour:'numeric', hour12:false }).formatToParts(d);
    dow = (parts.find(p=>p.type==='weekday')||{}).value;
    hour = Number((parts.find(p=>p.type==='hour')||{}).value);
  }catch(e){ dow = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()]; hour = d.getHours(); }
  if(hour===24) hour = 0;
  return dow==='Tue' || (dow==='Wed' && hour<6);
}
function tcTrackerWeek(now){
  const wk = Math.max(1, Number(TC_SEASON.week||1));
  if(wk<=1 || TC_SEASON.frozen) return wk;
  const dw = TC_SEASON.displayWeek;
  if(dw==null || !(Number(dw) < wk)) return wk;
  return tcHoldsFinishedWeek(now) ? wk-1 : wk;
}
// Adopt the state block a seed carries ({season, season_type, week}); live truth always wins.
function _tcApplySeedState(st){
  if(!st || typeof st!=='object') return TC_SEASON;
  // Time machine (build_seed.py --as-of): the seed's state is the truth, the live probe is
  // skipped, and live Sleeper pulls are cut off at the completed weeks.
  if(st.frozen){ TC_SEASON.frozen = true; TC_SEASON.dbYear = Number(st.db_season)||null; }
  else if(TC_SEASON.source==='sleeper') return TC_SEASON;
  const y = Number(st.season);
  if(Number.isFinite(y) && y>=2000 && y<=2100){ TC_SEASON.year = y; _tcApplyProjSeason(y); }
  const p = String(st.season_type||'').toLowerCase();
  if(p==='pre'||p==='regular'||p==='post'||p==='off') TC_SEASON.phase = p;
  const wk = Number(st.week);
  if(Number.isFinite(wk) && wk>=0 && wk<=23) TC_SEASON.week = wk;
  TC_SEASON.source = st.frozen ? 'frozen' : 'seed';
  if(st.frozen && typeof renderTimeMachineBadge==='function'){ try{ renderTimeMachineBadge(); }catch(e){} }
  return TC_SEASON;
}
function tcTimeMachine(){ return !!TC_SEASON.frozen; }
// A week slider shows the whole season (1-18) for any season — the season in progress too,
// with the weeks not yet played dimmed and the thumbs held to the games played.
function tcSeasonMaxWeek(season){ return 18; }
// The last week a team has PLAYED this season: the completed weeks, plus the week in
// progress once that team's game has kicked off (any team's, when no team is given) — a
// Thursday-night team's week 2 is in on Friday morning while the week is still being played.
function tcSeasonPlayedWeek(season, team){
  if(!(typeof tcIsLiveSeason==='function' && tcIsLiveSeason(season))) return 18;
  return Math.max(1, _tcLivePlayedWeek(team));
}
// 0 before a team's first kickoff of the season (the slider above still shows week 1).
function _tcLivePlayedWeek(team){
  const done=completedWeeks();
  const cur=(TC_SEASON.phase==='regular' && !TC_SEASON.frozen) ? Number(TC_SEASON.week||0) : 0;
  let played=done;
  if(cur>done){
    const code=team ? String(team).toUpperCase() : null;
    let b=null;
    try{
      if(typeof tcBoardWeek==='function' && typeof tcWeekBoard==='function' && tcBoardWeek()===cur) b=tcWeekBoard()||null;
    }catch(e){ b=null; }
    const on=(g)=>!!g && (g.state==='in' || g.state==='post');
    if(b && Object.keys(b).length){
      // the live board knows: it is the truth for every team it lists
      if(code ? (b[code] ? on(b[code]) : tcTeamKickedOff(code, cur)) : Object.keys(b).some(c=>on(b[c]))) played=cur;
    } else if(tcTeamKickedOff(code, cur)) played=cur;
  }
  return played;
}
// The live season's played week for a team (any team when none is given) — what a "thru wk"
// label and a season-to-date table should run through.
function tcPlayedWeeks(team){
  if(typeof TC_SEASON==='undefined') return 0;
  if(typeof hasSeasonStarted!=='function' || !hasSeasonStarted()) return 0;
  if(TC_SEASON.phase!=='regular') return completedWeeks();
  return _tcLivePlayedWeek(team);
}
// ── Has a team's game kicked off — without the live board ────────────────────
// ESPN's scoreboard is the best answer, but it does not always load (a VPN, a phone on a
// network ESPN turns away). Two sources the app already holds answer the same question:
// Sleeper's stats for the week in progress (a team with a player who has played is in) and
// the schedule's kickoff time from the in-season sidecar (date + Eastern time, in the past).
// Without them a Sunday game stayed "not played" until Sleeper rolled the week on Tuesday.
var _tcEtHourFmt = null;   // building a formatter is the slow part; one serves every call
function tcEtKickoffMs(date, time){
  const d=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date||'')); if(!d) return null;
  const t=/^(\d{1,2}):(\d{2})\s*([AP])M$/i.exec(String(time||'').trim());
  let h=13, mi=0;                                   // no time listed: the early-afternoon slot
  if(t){ h=Number(t[1])%12 + (/p/i.test(t[3])?12:0); mi=Number(t[2]); }
  // Eastern is UTC-5 or UTC-4: take the offset whose wall clock reads back the hour asked for.
  for(const off of [5,4]){
    const ms=Date.UTC(Number(d[1]), Number(d[2])-1, Number(d[3]), h+off, mi);
    try{
      _tcEtHourFmt = _tcEtHourFmt || new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York', hour:'numeric', hour12:false});
      const hh=Number(_tcEtHourFmt.format(new Date(ms)))%24;
      if(hh===h) return ms;
    }catch(e){ return ms; }
  }
  return Date.UTC(Number(d[1]), Number(d[2])-1, Number(d[3]), h+5, mi);
}
var _tcWeekTeams = { rows:null, set:null };
function tcSleeperWeekTeams(week){
  try{
    if(typeof _weekStatsMem==='undefined' || typeof TC_SEASON==='undefined') return null;
    const rows=_weekStatsMem[`${TC_SEASON.year}|${week}|`];
    if(!Array.isArray(rows) || !rows.length) return null;
    if(_tcWeekTeams.rows===rows) return _tcWeekTeams.set;
    const set=new Set();
    rows.forEach(r=>{ const st=r&&r.stats; if(r && r.team && st && ((st.gp||0)>0 || (st.off_snp||0)>0 || (st.def_snp||0)>0)) set.add(String(r.team).toUpperCase()); });
    _tcWeekTeams={ rows, set };
    return set;
  }catch(e){ return null; }
}
function tcTeamKickedOff(team, week, now){
  const wk=Number(week), code=team ? String(team).toUpperCase() : null;
  const teams=tcSleeperWeekTeams(wk);
  if(teams && (code ? teams.has(code) : teams.size>0)) return true;
  const meta=(typeof TC_INSEASON!=='undefined' && TC_INSEASON && TC_INSEASON.schedule_meta
    && String(TC_INSEASON.season)===String(TC_SEASON.year)) ? TC_INSEASON.schedule_meta : null;
  if(!meta) return false;
  const t=(now!=null) ? Number(now) : Date.now();
  const kicked=(c)=>{ const g=meta[c] && meta[c][wk]; if(!g) return false; const ms=tcEtKickoffMs(g[4], g[3]); return ms!=null && t>=ms; };
  return code ? kicked(code) : Object.keys(meta).some(kicked);
}
// A small banner chip so a frozen build is never mistaken for the live app.
function renderTimeMachineBadge(){
  if(typeof document==='undefined' || !TC_SEASON.frozen) return;
  let el=document.getElementById('tcTimeMachine');
  if(!el){
    el=document.createElement('div'); el.id='tcTimeMachine'; el.className='tc-time-machine';
    document.body.appendChild(el);
  }
  el.innerHTML=`⏱ TIME MACHINE · ${TC_SEASON.year} · ${TC_SEASON.phase==='post'?'playoffs':'week '+TC_SEASON.week}`;
  el.title=`This build is frozen at ${TC_SEASON.year} ${TC_SEASON.phase} season, week ${TC_SEASON.week} (build_seed.py --as-of). Live Sleeper pulls stop at week ${completedWeeks()}.`;
}
// The season has started once Sleeper flips to the regular season (or later).
function hasSeasonStarted(){
  return (TC_SEASON.phase==='regular' && TC_SEASON.week>=1) || TC_SEASON.phase==='post';
}
// How many weeks are fully in the books — the immutable-data boundary caches key on.
function completedWeeks(){
  return TC_SEASON.phase==='post' ? 18
       : TC_SEASON.phase==='regular' ? Math.max(0, TC_SEASON.week-1) : 0;
}
// ── The NFL clock from the last launch ───────────────────────────────────────
// The first screen used to wait for Sleeper's season probe (a second on a good connection,
// up to five on a bad one) though the answer changes twice a week. The last answer is kept
// on the device: a launch within half a day starts from it at once, the probe still goes
// out in the same tick, and if it disagrees the page reloads once onto the new clock.
var TC_STATE_KEY = 'tc_nfl_state_v1', TC_STATE_KEEP_MS = 12*60*60*1000;
function tcStateKeep(st){
  try{ if(st && typeof localStorage!=='undefined') localStorage.setItem(TC_STATE_KEY, JSON.stringify({at:Date.now(), st})); }catch(e){}
}
function tcStateSig(){ return [TC_SEASON.year, TC_SEASON.phase, TC_SEASON.week, TC_SEASON.displayWeek].join('|'); }
// Adopt the kept clock. Returns the signature it set (to compare with the probe's), or null.
function tcStateAdoptKept(){
  try{
    if(TC_SEASON.frozen || typeof localStorage==='undefined') return null;
    const raw=localStorage.getItem(TC_STATE_KEY); if(!raw) return null;
    const kept=JSON.parse(raw);
    if(!kept || !kept.st || !(Date.now()-Number(kept.at) < TC_STATE_KEEP_MS) || Number(kept.at)>Date.now()+60000) return null;
    _tcApplySleeperState(kept.st);
    TC_SEASON.fetchedAt = Number(kept.at);
    return tcStateSig();
  }catch(e){ return null; }
}
// The probe landed after a start from the kept clock: nothing to do when it agrees. When it
// does not (the week rolled since the last launch), start over on the right clock — once.
function tcStateSettle(sigAtStart){
  if(!sigAtStart || tcStateSig()===sigAtStart) return false;
  try{
    if(typeof sessionStorage!=='undefined'){
      if(sessionStorage.getItem('tc_state_reloaded')) return false;
      sessionStorage.setItem('tc_state_reloaded','1');
    }
    if(typeof location!=='undefined' && typeof location.reload==='function' && /^https?:$/.test(location.protocol)){ location.reload(); return true; }
  }catch(e){}
  return false;
}
var _tcStatePromise = null;             // shared in-flight probe (var: safe under concat order)
var _TC_STATE_TTL = 5*60*1000;
async function syncProjSeasonFromSleeper(force){
  if(typeof SLEEPER_STATE_URL==='undefined' || !SLEEPER_STATE_URL) return PROJ_SEASON;
  if(TC_SEASON.frozen) return PROJ_SEASON;   // time machine: the seed's clock is the clock
  if(!force && TC_SEASON.source==='sleeper' && (Date.now()-TC_SEASON.fetchedAt)<_TC_STATE_TTL) return PROJ_SEASON;
  if(_tcStatePromise) return _tcStatePromise;
  _tcStatePromise = (async()=>{
    try{
      const ctrl = (typeof AbortController!=='undefined') ? new AbortController() : null;
      const timer = ctrl ? setTimeout(()=>ctrl.abort(), 5000) : null;
      const res = await fetch(SLEEPER_STATE_URL, {cache:'no-store', signal: ctrl?ctrl.signal:undefined});
      if(timer) clearTimeout(timer);
      if(res && res.ok){ const st=await res.json(); _tcApplySleeperState(st); tcStateKeep(st); }
    }catch(e){ /* keep existing fallback (seed state or month-aware guess) */ }
    finally{ _tcStatePromise = null; }
    return PROJ_SEASON;
  })();
  return _tcStatePromise;
}
// Re-probe when the state we hold is old (Sleeper advances the week Tue/Wed). Fires the
// in-season hooks when the week or phase moved under a long-lived tab.
var _TC_RECHECK_AGE = 6*60*60*1000;
async function tcSeasonRecheck(force){
  // Piggyback the same resume hook: refresh the Sleeper player DB when it has gone stale,
  // so injury designations in a long-lived tab don't freeze on the day it was opened.
  if(typeof refreshSleeperPlayersIfStale==='function'){ try{ refreshSleeperPlayersIfStale(); }catch(e){} }
  if(TC_SEASON.frozen) return TC_SEASON;
  if(!force && (Date.now()-TC_SEASON.fetchedAt) < _TC_RECHECK_AGE) return TC_SEASON;
  const prevWeek = completedWeeks(), prevPhase = TC_SEASON.phase, prevYear = TC_SEASON.year;
  await syncProjSeasonFromSleeper(true);
  if(completedWeeks()!==prevWeek || TC_SEASON.phase!==prevPhase || TC_SEASON.year!==prevYear){
    if(typeof maybeFreezePaceBaseline==='function'){ try{ maybeFreezePaceBaseline(); }catch(e){} }
    if(typeof refreshLiveSeasonStats==='function'){ try{ refreshLiveSeasonStats(); }catch(e){} }
    if(typeof ensureInseasonSidecar==='function'){ try{ TC_INSEASON=null; _inseasonRevalidated=false; ensureInseasonSidecar(); }catch(e){} }
    if(typeof renderSeasonTabs==='function'){ try{ renderSeasonTabs(); }catch(e){} }
  }
  return TC_SEASON;
}

function hsPack(p){
  if(!p) return {src:'', fallbacks:[]};
  const add=(arr,u)=>{ const s=String(u||'').trim(); if(s && !arr.includes(s)) arr.push(s); };
  const urls=[];
  const rawPos=String(p.pos||'').toUpperCase();
  const isOl=/^(LT|LG|C|RG|RT|OL|G|T|OT|OG)$/.test(rawPos);

  let rid = p.player_id ? String(p.player_id) : '';
  if(!rid && typeof resolvePlayerId==='function'){
    rid = resolvePlayerId(p.name, p.pos) || '';
    if(!rid && isOl) rid = resolvePlayerId(p.name, 'OL') || resolvePlayerId(p.name) || '';
    if(!rid) rid = resolvePlayerId(p.name) || '';
    if(rid) p.player_id=rid;
  }

  // Team/depth and explicit payload headshots are usually the most reliable for OL.
  if(isOl && p.team && typeof _olDepthHeadshot==='function') add(urls, _olDepthHeadshot(String(p.team).toUpperCase(), p.name));
  add(urls, p.headshot);

  // ESPN headshots (when we can resolve an athlete id) are a reliable fallback for missing/403 Sleeper images.
  if(rid && typeof sleeperPlayers!=='undefined' && sleeperPlayers && sleeperPlayers[rid] && sleeperPlayers[rid].espn_id && typeof ESPN_HEADSHOT==='function'){
    const aid=String(sleeperPlayers[rid].espn_id||'');
    if(aid){
      if(isOl){
        add(urls, ESPN_HEADSHOT('nfl', aid));
        add(urls, ESPN_HEADSHOT('college-football', aid));
      }
    }
  }

  // Sleeper remains the primary source for non-OL players.
  if(rid && typeof SLEEPER_HEADSHOT==='function') add(urls, SLEEPER_HEADSHOT(rid));

  if(rid && typeof sleeperPlayers!=='undefined' && sleeperPlayers && sleeperPlayers[rid] && sleeperPlayers[rid].espn_id && typeof ESPN_HEADSHOT==='function'){
    const aid=String(sleeperPlayers[rid].espn_id||'');
    if(aid){
      if(!isOl){
        add(urls, ESPN_HEADSHOT('nfl', aid));
        add(urls, ESPN_HEADSHOT('college-football', aid));
      }else if(!urls.length){
        add(urls, ESPN_HEADSHOT('nfl', aid));
        add(urls, ESPN_HEADSHOT('college-football', aid));
      }
    }
  }

  return {src:urls[0]||'', fallbacks:urls.slice(1)};
}
function hsURL(p){
  return hsPack(p).src || '';
}
// loading="lazy" is the single biggest win on the rankings page: it renders ~570 rows with
// two images each (headshot + team logo), so eager loading fired >1,100 image fetches the
// moment the table mounted — most for rows far below the fold. The browser now fetches them
// as they approach the viewport. decoding="async" keeps decode work off the main thread so
// it can't block the first paint.
function imgTag(src,cls,fb=''){
  let fallbacks=[];
  if(src && typeof src==='object'){ fallbacks=Array.isArray(src.fallbacks)?src.fallbacks:[]; src=src.src||''; }
  if(!src) return `<div class="${cls} ph-err">${fb}</div>`;
  const fbList=fallbacks.filter(Boolean).join('|');
  const onerr = `const l=(this.dataset.fallbacks||'').split('|').filter(Boolean);if(l.length){this.dataset.fallbacks=l.slice(1).join('|');this.src=l[0];}else if(this.parentNode){this.outerHTML='<div class=\\'${cls} ph-err\\'>${fb}</div>';}`;
  return `<img src="${src}" class="${cls}" alt="" data-fallbacks="${fbList}" loading="lazy" decoding="async" onerror="${onerr}">`;
}
function imgSm(src,cls='share-hs',fb=''){
  let fallbacks=[];
  if(src && typeof src==='object'){ fallbacks=Array.isArray(src.fallbacks)?src.fallbacks:[]; src=src.src||''; }
  if(!src) return `<div class="${cls}-err">${fb}</div>`.replace(cls+'-err',cls.replace('share-hs','share-hs')+'-err');
  const fbList=fallbacks.filter(Boolean).join('|');
  const onerr = `const l=(this.dataset.fallbacks||'').split('|').filter(Boolean);if(l.length){this.dataset.fallbacks=l.slice(1).join('|');this.src=l[0];}else if(this.parentNode){this.outerHTML='<div class=\\'share-hs-err\\'>${fb}</div>';}`;
  return `<img src="${src}" class="${cls}" alt="" data-fallbacks="${fbList}" loading="lazy" decoding="async" onerror="${onerr}">`;
}

