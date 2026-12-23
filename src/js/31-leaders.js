// ═════════════════════════════════════════════════════════════════════════════
// Leaders — the right-hand sidebar (desktop): this week's top fantasy finishes
// ═════════════════════════════════════════════════════════════════════════════
// The mirror of the team picker on the other side of the screen: every player ranked by
// fantasy points under the loaded scoring (the synced league's), straight from Sleeper's
// week stats — the current week by default, any week or the season to date from a small
// dropdown, a position filter like the rankings page (QB / RB / WR / TE / Rookie). Each row:
// headshot, a shortened name, the points in bold. Desktop only; in season only. The week
// in progress re-reads on the same cadence as the Live view (fetchWeekStats' 45s TTL).
// The season can be a stretch of weeks instead: see "A stretch of weeks" below.
var _ld = { week:'current', pos:'ALL', rows:null, key:'', shown:'', busy:false, timer:null, at:0, sort:'pts' };
const LD_POS = ['ALL','QB','RB','WR','TE','ROOKIE'];
const LD_TOP = 40;
// ── The list grows with the sidebar ─────────────────────────────────────────
// Drag the sidebar out and the line fills in: past LD_FULL_W the names go from "C. Williams"
// to "Caleb Williams"; every LD_COL_W beyond that adds one of the position's own stat
// columns, in this order, and any column header sorts the list by it (PTS brings it back).
const LD_FULL_W = 280, LD_COL_W = 64;
const LD_COLS = {
  QB:  [['pass_yd','PASS YD'],['pass_td','PASS TD'],['pass_int','INT'],['cmp_att','CMP/ATT'],['rush_yd','RUSH YD'],['rush_td','RUSH TD']],
  RB:  [['rush_att','ATT'],['rush_yd','RUSH YD'],['rush_td','RUSH TD'],['rec','REC'],['rec_yd','REC YD'],['rec_td','REC TD'],['rec_tgt','TGT']],
  WR:  [['rec_tgt','TGT'],['rec','REC'],['rec_yd','REC YD'],['rec_td','REC TD'],['rush_yd','RUSH YD']],
  TE:  [['rec_tgt','TGT'],['rec','REC'],['rec_yd','REC YD'],['rec_td','REC TD'],['rush_yd','RUSH YD']],
  ALL: [['tot_yd','TOT YD'],['tot_td','TOT TD'],['pass_yd','PASS YD'],['rush_yd','RUSH YD'],['rec','REC'],['rec_yd','REC YD']],
};
function ldStat(r, k){
  const s=(r&&r.stats)||{};
  const g=(a,b)=>{ const v=s[a]!=null?s[a]:s[b]; return Number(v)||0; };
  switch(k){
    case 'pass_yd': return g('pass_yd','passing_yards');
    case 'pass_td': return g('pass_td','passing_touchdowns');
    case 'pass_int': return g('pass_int','interceptions_thrown');
    case 'cmp_att': return g('pass_cmp','passing_completions');
    case 'rush_att': return g('rush_att','rushing_attempts');
    case 'rush_yd': return g('rush_yd','rushing_yards');
    case 'rush_td': return g('rush_td','rushing_touchdowns');
    case 'rec': return g('rec','receptions');
    case 'rec_yd': return g('rec_yd','receiving_yards');
    case 'rec_td': return g('rec_td','receiving_touchdowns');
    case 'rec_tgt': return g('rec_tgt','receiving_targets');
    case 'tot_yd': return ldStat(r,'pass_yd')+ldStat(r,'rush_yd')+ldStat(r,'rec_yd');
    case 'tot_td': return ldStat(r,'pass_td')+ldStat(r,'rush_td')+ldStat(r,'rec_td');
    default: return 0;
  }
}
function ldStatText(r, k){
  if(k==='cmp_att'){ const s=r.stats||{}; const att=Number(s.pass_att!=null?s.pass_att:s.passing_attempts)||0; return `${ldStat(r,'cmp_att')}/${att}`; }
  const v=ldStat(r,k); return Number.isInteger(v)?String(v):v.toFixed(1);
}
// The sidebar's width as rendered (an inline width while it is being dragged, its CSS width otherwise).
function ldWidth(el){
  if(!el) return 200;
  const cw=el.clientWidth||(el.getBoundingClientRect?el.getBoundingClientRect().width:0);
  if(cw>0) return cw;
  const sw=parseFloat(el.style&&el.style.width); return sw>0?sw:200;
}
// The phone's Games sheet has no drag: the list is as wide as the phone, so it takes the
// compact budget — full names past LD_PHONE_FULL_W, a stat column every LD_PHONE_COL_W
// (three columns on a 390px phone; the columns themselves are narrower there, see CSS).
const LD_PHONE_FULL_W = 200, LD_PHONE_COL_W = 56;
function ldColsFor(width, phone){
  const spec=LD_COLS[_ld.pos==='ROOKIE'?'ALL':_ld.pos]||LD_COLS.ALL;
  const n=Math.max(0, Math.floor((width-(phone?LD_PHONE_FULL_W:LD_FULL_W))/(phone?LD_PHONE_COL_W:LD_COL_W)));
  return spec.slice(0, Math.min(spec.length, n));
}
function ldSort(k){ _ld.sort=(k && k!=='pts' && _ld.sort!==k) ? k : 'pts'; if(typeof tcRerenderInPlace==='function') tcRerenderInPlace(()=>renderLeaders(true)); else renderLeaders(true); }

function ldOn(){
  return typeof hasSeasonStarted==='function' && hasSeasonStarted()
    && typeof TC_SEASON!=='undefined' && TC_SEASON.week>=1
    && (!(typeof isMobileTeamPickerLayout==='function' && isMobileTeamPickerLayout()) || (typeof ldPhoneOpen==='function' && ldPhoneOpen()));
}
// "Now" for the list is the tracker's week: the finished week holds through Tuesday and
// until Wednesday morning (tcTrackerWeek), so a Tuesday look still ranks the week just played.
function ldCurWeek(){ return (typeof tcTrackerWeek==='function') ? tcTrackerWeek() : Math.max(1, Number(TC_SEASON.week||1)); }
function ldWeek(){ return (_ld.week==='current'||_ld.week==='season') ? ldCurWeek() : _ld.week; }
// Has any game of the week kicked off? null until the week's board is known.
function ldWeekStarted(wk){
  const b=(typeof gcBoard==='function')?gcBoard(wk):null; if(!b) return null;
  const games=(typeof gcGames==='function')?gcGames(b):[]; if(!games.length) return null;
  return games.some(g=>g.state && g.state!=='pre');
}
// What the list shows: 'season' or a week. "Current" before the week's first kickoff is
// the season to date — a Wednesday has no week-2 scores to rank, and "nothing yet this
// week" is not a ranking. The first game turns it into the week in progress.
function ldSeasonMode(){
  if(_ld.week==='season') return true;
  return _ld.week==='current' && ldWeekStarted(ldCurWeek())===false;
}
// ── A stretch of weeks ──────────────────────────────────────────────────────────
// In Season mode the list follows the app's league-wide week window — the card on the Rankings
// board and the Leagues lenses (ADV_LEAGUE_RANGE_KEY, the season in progress). Narrow it and
// the list is the points over those weeks, from the league window pool the rank chips build
// (ensureLeagueWindowPool, 64-pcard-rank.js: Sleeper's week rows summed once per window and
// kept). Picks win over the span; both are cut to the weeks the season has reached. Nothing is
// fetched until a window is set, and the season list stands while a window's pool loads.
const LD_CARD_MIN_W = 400;   // narrower than this the rail's 18 week numbers overlap: the card is slider-only
var _ldWeekDrag=null;        // [lo, hi] while a thumb is down
function ldWindow(){
  if(typeof getSharedWeekRange!=='function' || typeof ADV_LEAGUE_RANGE_KEY==='undefined' || typeof TC_SEASON==='undefined') return null;
  const s=String(TC_SEASON.year), cur=ldCurWeek();
  const [lo,hi]=getSharedWeekRange(ADV_LEAGUE_RANGE_KEY, s);
  const picks=(typeof weekPicks==='function') ? weekPicks(ADV_LEAGUE_RANGE_KEY, s) : new Set();
  if(!(lo>1 || hi<18 || picks.size)) return null;
  const weeks=picks.size ? [...picks].filter(w=>w>=1 && w<=cur).sort((a,b)=>a-b)
    : Array.from({length:Math.max(0, Math.min(hi,cur)-lo+1)}, (_,i)=>lo+i);
  if(!weeks.length) return null;
  if(!picks.size && lo<=1 && weeks.length>=cur) return null;     // every week so far IS the season
  return {season:s, weeks, key:`${s}:${weeks.join(',')}`, lo:weeks[0], hi:weeks[weeks.length-1]};
}
// The window the list shows, or null: Season mode with the card narrowed.
function ldWindowOn(){ return ldSeasonMode() ? ldWindow() : null; }
function ldWindowPool(win){ return (win && typeof _lgWindowPools!=='undefined' && _lgWindowPools[win.key]) || null; }
// "wk 4" · "wks 3–6" · "wks 3, 5, 7"
function ldWindowLabel(win){
  const w=win.weeks;
  if(w.length===1) return `wk ${w[0]}`;
  return (w[w.length-1]-w[0]+1===w.length) ? `wks ${w[0]}–${w[w.length-1]}` : `wks ${w.join(', ')}`;
}
// What the list is for: the season, a window, or a week — the rows' cache key.
function ldKey(){
  const season=String(TC_SEASON.year);
  if(!ldSeasonMode()) return `${season}|${ldWeek()}`;
  const win=ldWindow();
  return win ? `${season}|${win.key}` : `${season}|season`;
}
// The pool's rows (summed Sleeper week stats in the projection row's names) as the records
// this panel reads — Sleeper's stats blob with the long names ldPoints and ldStat look for.
function ldRecordsFromPool(pool){
  const out=[];
  (Array.isArray(pool)?pool:[]).forEach(r=>{
    if(!r || !(r.games>0) || !/^(QB|RB|WR|TE)$/.test(r.pos||'')) return;
    const pid=String(r.player_id);
    let name=r.name;
    if(!name || name===pid){
      const sp=(typeof sleeperPlayers!=='undefined' && sleeperPlayers) ? sleeperPlayers[pid] : null;
      name=sp ? `${sp.first_name||''} ${sp.last_name||''}`.trim() : pid;
    }
    out.push({pid, team:r.team||null, pos:r.pos, name, games_played:r.games, stats:{
      passing_yards:r.passing_yards||0, passing_touchdowns:r.passing_tds||0, interceptions_thrown:r.interceptions_thrown||0,
      passing_attempts:r.passing_attempts||0, passing_completions:r.passing_completions||0,
      rushing_yards:r.rushing_yards||0, rushing_touchdowns:r.rushing_tds||0, rushing_attempts:r.rushing_attempts||0,
      receptions:r.receptions||0, receiving_yards:r.receiving_yards||0, receiving_touchdowns:r.receiving_tds||0, receiving_targets:r.receiving_targets||0,
      fumbles_lost:r.fumbles_lost||0, two_point_conversions:r.two_point_conversions||0, games_played:r.games }});
  });
  return out;
}
// The card. The sidebar at its usual width holds the slider and its label (compact: no rail of
// week numbers — picks made on another card still show); dragged past LD_CARD_MIN_W, or on the
// phone's sheet where the card already has its compact form, it is the whole card.
function ldWeekCardHTML(width, phone){
  if(!ldSeasonMode() || typeof weekRangeCardHTML!=='function' || typeof ADV_LEAGUE_RANGE_KEY==='undefined') return '';
  const s=String(TC_SEASON.year), key=ADV_LEAGUE_RANGE_KEY, win=ldWindow();
  const [lo,hi]=getSharedWeekRange(key, s);
  const maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(s) : 18;
  const compact=!phone && !(width>=LD_CARD_MIN_W);
  const rail=(!compact && typeof renderWeekNumberRail==='function') ? renderWeekNumberRail('wr-week-adv', {pickTeam:key, season:s}) : '';
  return `<div class="ld-weeks${compact?' ld-weeks-compact':''}">${weekRangeCardHTML({
    team:key, season:s, lo, hi, maxWk, played:ldCurWeek(), league:true,
    active:!!win, loading:!!(win && !ldWindowPool(win)), idPrefix:'ld-wr',
    onDrag:(which)=>`ldWeekDrag('${which}',this.value)`, onCommit:'ldWeekCommit()', onReset:'ldWeekReset()', rail,
  })}</div>`;
}
function ldWeekDrag(which, val){
  const s=String(TC_SEASON.year), key=ADV_LEAGUE_RANGE_KEY, played=ldCurWeek();
  const maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(s) : 18;
  const cur=_ldWeekDrag || getSharedWeekRange(key, s);
  let lo=Math.min(cur[0], played), hi=Math.min(cur[1], played);
  const n=Math.max(1, Math.min(played, parseInt(val,10)||1));
  if(which==='lo') lo=Math.min(n, hi); else hi=Math.max(n, lo);
  _ldWeekDrag=[lo,hi];
  if(typeof document==='undefined') return;
  const loEl=document.getElementById(`ld-wr-lo-${key}`); if(loEl) loEl.textContent=lo;
  const hiEl=document.getElementById(`ld-wr-hi-${key}`); if(hiEl) hiEl.textContent=hi;
  const fill=document.getElementById(`ld-wr-fill-${key}`), span=Math.max(1, maxWk-1);
  if(fill){ fill.style.left=((lo-1)/span*100)+'%'; fill.style.right=((maxWk-hi)/span*100)+'%'; }
}
function _ldSetRange(lo, hi){
  const s=String(TC_SEASON.year), key=ADV_LEAGUE_RANGE_KEY;
  _ldWeekDrag=null;
  setSharedWeekRange(key, s, lo, hi);
  if(typeof setSharedWeekPicks==='function') setSharedWeekPicks(key, s, null);   // a span, not picks
  renderLeaders();   // the list stands while the window's pool loads; the card says loading
  if(typeof renderContent==='function') renderContent();   // the Rankings board / a lens on screen reads the same window
}
function ldWeekCommit(){ const n=_ldWeekDrag || getSharedWeekRange(ADV_LEAGUE_RANGE_KEY, String(TC_SEASON.year)); _ldSetRange(n[0], n[1]); }
function ldWeekReset(){ _ldSetRange(1, 18); }
// A window moved on another card (the Rankings board, a Leagues lens, the padlock): repaint
// the list if what it should show has changed. Called from the app's repaint choke points.
function ldWindowSync(){
  try{
    if(!_ld.shown) return;                            // never painted: nothing to keep in step
    if(typeof TC_SEASON==='undefined' || !ldOn()) return;
    if(ldKey()===_ld.shown) return;
    renderLeaders();
  }catch(e){}
}
function ldHost(){
  let el=document.getElementById('leaders');
  if(!el){
    const main=document.querySelector('.main'); if(!main) return null;
    el=document.createElement('div'); el.id='leaders'; el.className='sidebar leaders';
    main.appendChild(el);
  }
  return el;
}
function ldSetWeek(v){ _ld.week = v==='season' ? 'season' : v==='current' ? 'current' : Number(v); _ld.rows=null; renderLeaders(); }
function ldSetPos(p){ _ld.pos=p; renderLeaders(); }
function ldShortName(name){
  if(typeof abbrevName==='function') return abbrevName(name||'');
  const parts=String(name||'').trim().split(/\s+/); if(parts.length<2) return name||'';
  return `${parts[0][0]}. ${parts.slice(1).join(' ')}`;
}
// Fantasy points under the loaded scoring for one Sleeper record. The record's stats carry
// Sleeper's names (pass_td, rush_td…) plus the app's long names for yards/attempts; calcFpts
// wants the projection row's names, so the touchdown and fumble fields are spelled out here.
function ldPoints(rec){
  const s=rec.stats||{};
  const row={ pos:rec.pos,
    passing_yards:s.passing_yards||s.pass_yd||0, passing_tds:s.pass_td||s.passing_touchdowns||0, interceptions_thrown:s.interceptions_thrown||s.pass_int||0,
    passing_attempts:s.passing_attempts||s.pass_att||0, passing_completions:s.passing_completions||s.pass_cmp||0,
    rushing_yards:s.rushing_yards||s.rush_yd||0, rushing_tds:s.rush_td||s.rushing_touchdowns||0, rushing_attempts:s.rushing_attempts||s.rush_att||0,
    receptions:s.receptions||s.rec||0, receiving_yards:s.receiving_yards||s.rec_yd||0, receiving_tds:s.rec_td||s.receiving_touchdowns||0,
    receiving_targets:s.receiving_targets||s.rec_tgt||0, fumbles_lost:s.fumbles_lost||s.fum_lost||0,
    fumbles:s.fumbles||s.fum||0,
    two_point_conversions:(s.two_point_conversions!=null ? s.two_point_conversions
      : (s.passing_2pt||s.pass_2pt||0)+(s.rushing_2pt||s.rush_2pt||0)+(s.receiving_2pt||s.rec_2pt||0)) };
  try{ return (typeof calcFpts==='function') ? Number(calcFpts(row)||0) : 0; }catch(e){ return 0; }
}
function ldRookie(pid){
  const sp=(typeof sleeperPlayers!=='undefined' && sleeperPlayers) ? sleeperPlayers[String(pid)] : null;
  return !!(sp && Number(sp.years_exp)===0);
}
// Pull the rows for the picked window (cached per window; the current week re-reads via the
// week cache's own live TTL), then re-render when they land.
async function ldLoad(){
  const season=String(TC_SEASON.year), wk=ldWeek(), seasonMode=ldSeasonMode();
  const win=seasonMode ? ldWindow() : null;
  const key=ldKey();
  if(_ld.busy) return;
  _ld.busy=true;
  try{
    let recs=null;
    if(win){
      // a stretch of weeks: the league window pool, built once per window and kept
      let pool=ldWindowPool(win);
      if(!pool && typeof ensureLeagueWindowPool==='function' && typeof fetchWeekStats==='function') pool=await ensureLeagueWindowPool(win.season, win.weeks);
      if(pool) recs=ldRecordsFromPool(pool);
    } else {
      let rows=null;
      if(seasonMode){
        rows = (typeof liveSeasonRowsThroughWeek==='function') ? await liveSeasonRowsThroughWeek(season, wk, {optional:[wk]}) : null;
      } else if(typeof fetchWeekStats==='function'){
        const parts = await Promise.all(['QB','RB','WR','TE'].map(pos=>fetchWeekStats(season, wk, pos).catch(()=>null)));
        rows = [].concat(...parts.map(p=>Array.isArray(p)?p:[]));
      }
      if(rows) recs = rows.length ? ((typeof liveSeasonRecordsFromRows==='function') ? liveSeasonRecordsFromRows(rows) : []) : [];
    }
    if(recs){ _ld.rows=recs; _ld.key=key; _ld.at=Date.now(); }
  }catch(e){ /* offline — keep what we have */ }
  finally{ _ld.busy=false; }
  // The rows landed: paint them — unless the sidebar has since grown into the Game Center
  // or shrunk to the rail, which this paint must not overwrite.
  if(typeof _gc!=='undefined' && _gc && _gc.mode && _gc.mode!=='normal' && !ldPhoneOpen()) return;
  renderLeaders(true);
}
function ldRowsHTML(width, phone){
  const recs=_ld.rows||[];
  const pos=_ld.pos;
  width=width||200;
  // On a phone the stats live under each player (Sleeper-style cards), so every stat column
  // for the position is available; the desktop sidebar fits as many as its width allows.
  const cols = phone ? (LD_COLS[pos==='ROOKIE'?'ALL':pos] || LD_COLS.ALL) : ldColsFor(width, phone);
  const full = phone ? true : width>=LD_FULL_W;
  const sortKey=(_ld.sort!=='pts' && cols.some(c=>c[0]===_ld.sort)) ? _ld.sort : 'pts';
  const list=recs.filter(r=> pos==='ALL' ? true : pos==='ROOKIE' ? ldRookie(r.pid) : r.pos===pos)
    .map(r=>({r, pts:ldPoints(r)})).filter(x=>x.pts>0)
    .sort((a,b)=> sortKey==='pts' ? (b.pts-a.pts) : ((ldStat(b.r,sortKey)-ldStat(a.r,sortKey)) || (b.pts-a.pts)))
    .slice(0, LD_TOP);
  if(!list.length) return `<div class="ld-empty">${_ld.rows?(ldWindowOn()?'nothing in these weeks':'nothing yet this week'):'loading…'}</div>`;
  const bafl=(typeof scoringSettings!=='undefined' && scoringSettings.baflMode);
  // Phone: each player a card — headshot + name + a boxed FPTS on top, the position's stats as
  // tappable chips underneath; tapping a chip (or FPTS) re-sorts with the leaders on top.
  if(phone){
    return list.map((x,i)=>{
      const mineCls=(typeof gcSideClass==='function')?gcSideClass(x.r.pid).replace('gc-','ld-'):((typeof gcIsMine==='function' && gcIsMine(x.r.pid))?' ld-mine':'');
      const chips=cols.map(c=>`<button class="ld-chip ${sortKey===c[0]?'active':''}" onclick="event.stopPropagation();ldSort('${c[0]}')" title="Sort by ${escAttr(c[1])}"><span class="ld-chip-l">${escHtml(c[1])}</span><span class="ld-chip-v">${escHtml(ldStatText(x.r,c[0]))}</span></button>`).join('');
      return `<div class="ld-card" onclick="${pcardOnclick(x.r.pid, x.r.pos, x.r.team||'')}">
        <div class="ld-card-top">
          <span class="ld-rank">${i+1}</span>
          <img class="ld-hs" src="${SLEEPER_HEADSHOT(x.r.pid)}" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">
          <span class="ld-name"><span class="ld-nm${mineCls}">${escHtml(x.r.name)}</span><span class="ld-sub"><span class="la-pos-${escAttr(x.r.pos)}">${escHtml(x.r.pos)}</span> ${escHtml(x.r.team||'FA')}</span></span>
          <button class="ld-fpts ${sortKey==='pts'?'active':''}" onclick="event.stopPropagation();ldSort('pts')" title="Sort by points"><span class="ld-fpts-l">FPTS</span><b>${bafl?x.pts.toFixed(1):x.pts.toFixed(2)}</b></button>
        </div>
        <div class="ld-card-stats">${chips}</div>
      </div>`;
    }).join('');
  }
  const head = cols.length ? `<div class="ld-row ld-hdr"><span class="ld-rank"></span><span class="ld-hs-sp"></span><span class="ld-name">Player</span>
    ${cols.map(c=>`<button class="ld-col ld-colh ${sortKey===c[0]?'active':''}" onclick="event.stopPropagation();ldSort('${c[0]}')" title="Sort by ${escAttr(c[1])}">${c[1].split(' ').map(w=>`<span>${escHtml(w)}</span>`).join('')}</button>`).join('')}
    <button class="ld-pts ld-colh ${sortKey==='pts'?'active':''}" onclick="event.stopPropagation();ldSort('pts')" title="Sort by points">PTS</button></div>` : '';
  return head + list.map((x,i)=>`<div class="ld-row" onclick="${pcardOnclick(x.r.pid, x.r.pos, x.r.team||'')}" title="${escAttr(`${x.r.name} · ${x.r.pos} · ${x.r.team||'FA'}`)}">
    <span class="ld-rank">${i+1}</span>
    <img class="ld-hs" src="${SLEEPER_HEADSHOT(x.r.pid)}" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">
    <span class="ld-name"><span class="ld-nm${(typeof gcSideClass==='function')?gcSideClass(x.r.pid).replace('gc-','ld-'):((typeof gcIsMine==='function' && gcIsMine(x.r.pid))?' ld-mine':'')}">${escHtml(full?x.r.name:ldShortName(x.r.name))}</span><span class="ld-sub"><span class="la-pos-${escAttr(x.r.pos)}">${escHtml(x.r.pos)}</span> ${escHtml(x.r.team||'FA')}</span></span>
    ${cols.map(c=>`<span class="ld-col ${sortKey===c[0]?'active':''}">${escHtml(ldStatText(x.r, c[0]))}</span>`).join('')}
    <b class="ld-pts">${bafl?x.pts.toFixed(1):x.pts.toFixed(2)}</b>
  </div>`).join('');
}
// The panel's markup, for either home (the desktop sidebar, the phone's Games sheet).
// `width` decides the names and the columns; `btns` is the home's own controls.
// Narrower than this the top row cannot hold the title, the week select and the controls.
const LD_HEAD_SEL_MIN=290;
function ldPanelHTML(width, btns, fromLoad, phone){
  const cur=ldCurWeek(), wk=ldWeek(), seasonMode=ldSeasonMode(), win=seasonMode ? ldWindow() : null;
  const key=ldKey();
  _ld.shown=key;   // what this paint is for (ldWindowSync repaints when the window moves it)
  const stale = _ld.key!==key || !_ld.rows || (!seasonMode && wk===cur && Date.now()-_ld.at>60*1000);
  if(stale && !fromLoad) ldLoad();
  const weeks=Array.from({length:cur},(_,i)=>cur-i);
  const sel=`<select class="ld-sel" onchange="ldSetWeek(this.value)" title="Which week">
    ${weeks.map(w=>`<option value="${w===cur?'current':w}" ${!seasonMode&&((_ld.week==='current'&&w===cur)||_ld.week===w)?'selected':''}>Week ${w}${w===cur?' · now':''}</option>`).join('')}
    <option value="season" ${seasonMode?'selected':''}>Season</option></select>`;
  const posBtns=LD_POS.map(p=>`<button class="ld-pos ${_ld.pos===p?'active':''}" onclick="ldSetPos('${p}')">${p==='ROOKIE'?'RK':p}</button>`).join('');
  const fmt=(typeof scoringSettings!=='undefined' && scoringSettings.baflMode) ? 'BAFL lens' : ((typeof leagueSnapshot!=='undefined' && leagueSnapshot && leagueSnapshot.name) ? escHtml(leagueSnapshot.name) : 'loaded scoring');
  // The Leaders | Game Center toggle and the hide chevron sit in the top row here as they do
  // in the Game Center, so they never move between the two panes. The week select shares
  // that row when the panel is wide enough for all three, and otherwise drops to the
  // scoring line, where the controls used to be.
  const selTop = !btns || !(width>0) || width>=LD_HEAD_SEL_MIN;
  return `<div class="ld-head"><div class="sidebar-section ld-title">Leaders</div>${selTop?sel:''}${btns||''}</div>
    <div class="ld-posrow">${posBtns}</div>
    <div class="ld-fmt"><span title="Points under the loaded scoring">${fmt}${!seasonMode&&wk===cur?' · live':(win?` · ${ldWindowLabel(win)}`:(seasonMode&&_ld.week==='current'?` · season to date, until week ${cur} kicks off`:''))}</span>${selTop?'':sel}</div>
    ${ldWeekCardHTML(width, phone)}
    <div class="ld-list">${ldRowsHTML(width, phone)}</div>`;
}
// Is the phone's Games sheet showing the Leaders? Then the list lives there, not here.
function ldPhoneOpen(){
  return typeof gcPhoneOn==='function' && gcPhoneOn() && typeof _gcm!=='undefined' && _gcm && _gcm.open!=='closed' && _gcm.tab==='leaders';
}
function renderLeaders(fromLoad){
  // The Game Center is a full view now; refresh it in place rather than the retired sheet.
  if(typeof gcInGamesView==='function' && gcInGamesView()){ if(typeof renderGamesView==='function'){ renderGamesView(); return; } }
  if(ldPhoneOpen()){ if(typeof renderGamesPhone==='function') renderGamesPhone(fromLoad); return; }
  const el=ldHost(); if(!el) return;
  if(!ldOn()){ el.hidden=true; if(_ld.timer){ clearTimeout(_ld.timer); _ld.timer=null; } return; }
  el.hidden=false;
  const cur=ldCurWeek(), wk=ldWeek();
  const btns=(typeof rsbButtonsHTML==='function')?rsbButtonsHTML():'';
  const grip=(el.querySelector && el.querySelector('.rsb-grip') && typeof rsbGripHTML==='function') ? rsbGripHTML() : '';
  tcMorph(el, grip+ldPanelHTML(ldWidth(el), btns, fromLoad));   // in place: a minute repaint moves a few numbers, not the panel
  // The week in progress keeps up: a re-render a minute from now re-reads it.
  if(_ld.timer){ clearTimeout(_ld.timer); _ld.timer=null; }
  if(_ld.week!=='season' && wk===cur && typeof window!=='undefined' && typeof window.setTimeout==='function'
     && (typeof document==='undefined' || document.visibilityState!=='hidden')){
    _ld.timer=window.setTimeout(()=>{ _ld.timer=null; (typeof renderRightSidebar==='function'?renderRightSidebar:renderLeaders)(); }, 61*1000);
  }
}
