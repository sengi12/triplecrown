// ═════════════════════════════════════════════════════════════════════════════
// Rankings over a stretch of weeks
// ═════════════════════════════════════════════════════════════════════════════
// On a real season (the one in progress or a past one) the Rankings board carries the same
// week card the team tabs and the league-wide Advanced page draw. Narrow it — a span, or
// picked weeks — and the board is that stretch: every stat column, FPTS and VOR summed over
// those weeks, with points per game and where that ranks at the position beside it.
//
// Cost is the thing to protect here. Nothing happens until a window is set. Then the numbers
// come from the league window pool the rank chips already build (64-pcard-rank.js): Sleeper's
// week rows, read through fetchWeekStats — memory first, Cache Storage for a finished week,
// the network only for a week never seen — and summed once per (season, weeks). A board for
// a window is rendered once and kept by the render cache like any other board; the season
// board is untouched while a window loads.
// The window is the league-wide one (ADV_LEAGUE_RANGE_KEY), so the Advanced page and this
// board look at the same weeks.
const RANK_WINDOW_STATS=['passing_yards','passing_tds','passing_attempts','passing_completions','interceptions_thrown',
  'rushing_yards','rushing_tds','rushing_attempts','receiving_yards','receiving_tds','receptions','receiving_targets','fumbles_lost','two_point_conversions'];
let _rankWeekDrag=null;   // [lo, hi] while a thumb is down

// Can this board be windowed at all? A real season, the whole league, not mid-draft.
function rankWeeksAvailable(teamScoped){
  if(teamScoped) return false;                       // a team's own tab has the team's card
  if(typeof activeSeason==='undefined' || !/^\d{4}$/.test(String(activeSeason))) return false;
  if(typeof draftId!=='undefined' && draftId) return false;
  if(typeof ktcGameState!=='undefined' && ktcGameState && ktcGameState.active) return false;
  return typeof ADV_LEAGUE_RANGE_KEY!=='undefined' && typeof getSharedWeekRange==='function' && typeof weekRangeCardHTML==='function';
}
// The window on the board, or null for the whole season: {season, weeks, key, lo, hi}.
function rankWeekWindow(teamScoped){
  if(!rankWeeksAvailable(teamScoped)) return null;
  const s=String(activeSeason);
  const [lo,hi]=getSharedWeekRange(ADV_LEAGUE_RANGE_KEY, s);
  const picks=(typeof weekPicks==='function') ? weekPicks(ADV_LEAGUE_RANGE_KEY, s) : new Set();
  if(!(lo>1 || hi<18 || picks.size)) return null;
  const played=(typeof tcSeasonPlayedWeek==='function') ? tcSeasonPlayedWeek(s) : 18;
  const weeks=picks.size ? [...picks].filter(w=>w<=played).sort((a,b)=>a-b)
    : Array.from({length:Math.max(0, Math.min(hi,played)-lo+1)}, (_,i)=>lo+i);
  if(!weeks.length) return null;
  if(!picks.size && weeks.length>=played && lo<=1) return null;     // every week played IS the season
  return {season:s, weeks, key:`${s}:${weeks.join(',')}`, lo:weeks[0], hi:weeks[weeks.length-1]};
}
function rankWeekPool(win){ return (win && typeof _lgWindowPools!=='undefined' && _lgWindowPools[win.key]) || null; }
// For the render cache: which window, and whether its numbers have landed.
function rankWeekSig(teamScoped){
  const win=rankWeekWindow(teamScoped);
  const open=(typeof _wrChipsOpen!=='undefined' && _wrChipsOpen) ? 'o' : '';
  if(!win) return rankWeeksAvailable(teamScoped) ? 'wk:all'+open : '';
  return `wk:${win.key}:${rankWeekPool(win)?1:0}${open}`;
}
// Put the window's totals on the board's rows. Returns the rows that played in it, each with
// games, fpg and (where he has the games) pos_fpg_rank / pos_fpg_n; null while the pool loads.
function rankApplyWeekWindow(all, win){
  const pool=rankWeekPool(win);
  if(!pool){
    if(typeof ensureLeagueWindowPool==='function' && typeof fetchWeekStats==='function') ensureLeagueWindowPool(win.season, win.weeks);
    return null;
  }
  let idx=pool._rankIdx;
  if(!idx){
    idx={byId:new Map(), byName:new Map()};
    const norm=(typeof ecrNormName==='function') ? ecrNormName : (s=>String(s||'').toLowerCase());
    pool.forEach(r=>{ idx.byId.set(String(r.player_id), r); idx.byName.set(norm(r.name)+'|'+r.pos, r); });
    Object.defineProperty(pool, '_rankIdx', {value:idx, enumerable:false});
  }
  const norm=(typeof ecrNormName==='function') ? ecrNormName : (s=>String(s||'').toLowerCase());
  const out=[];
  for(let i=0;i<all.length;i++){
    const p=all[i];
    const r=(p.player_id!=null && idx.byId.get(String(p.player_id))) || idx.byName.get(norm(p.name)+'|'+p.pos);
    if(!r || !(r.games>0)) continue;
    for(let k=0;k<RANK_WINDOW_STATS.length;k++){ const f=RANK_WINDOW_STATS[k]; p[f]=+r[f]||0; }
    p.games=r.games;
    p.fpts=calcFpts(p);
    p.fpg=p.fpts/r.games;
    p.ypc=(p.rushing_attempts>0) ? p.rushing_yards/p.rushing_attempts : 0;
    p.pos_fpg_rank=null;
    out.push(p);
  }
  // points per game at the position, among those with a third of the most games played there
  const byPos={};
  out.forEach(p=>{ (byPos[p.pos]||(byPos[p.pos]=[])).push(p); });
  Object.keys(byPos).forEach(pos=>{
    const rows=byPos[pos]; let most=0; rows.forEach(p=>{ if(p.games>most) most=p.games; });
    const min=Math.max(1, Math.ceil(most/3));
    const q=rows.filter(p=>p.games>=min).sort((a,b)=>b.fpg-a.fpg);
    q.forEach((p,i)=>{ p.pos_fpg_rank=(i>0 && q[i-1].fpg===p.fpg) ? q[i-1].pos_fpg_rank : i+1; p.pos_fpg_n=q.length; p.pos_fpg_min=min; });
  });
  if(typeof computeVOR==='function') computeVOR(out);
  return out;
}
// The PTS/G cell: the number, and the position rank as a quartile-coloured tag.
function rankFpgCellHtml(p){
  if(p.fpg==null) return '<td class="c-fpg"></td>';
  let tag='';
  if(p.pos_fpg_rank){
    const q=p.pos_fpg_n>1 ? (p.pos_fpg_rank-1)/(p.pos_fpg_n-1) : 0;
    const cls=q<=0.25?'rk-good':q<=0.5?'rk-okhi':q<=0.75?'rk-oklo':'rk-bad';
    tag=`<span class="pc-rank ${cls}" title="${escAttr(`${ordinal(p.pos_fpg_rank)} of ${p.pos_fpg_n} ${p.pos}s in points per game over these weeks (min ${p.pos_fpg_min} game${p.pos_fpg_min===1?'':'s'})`)}">${p.pos}${p.pos_fpg_rank}</span>`;
  }
  return `<td class="c-fpg" title="${escAttr(`${p.fpts.toFixed(1)} fantasy points in ${p.games} game${p.games===1?'':'s'}`)}"><span class="num">${p.fpg.toFixed(1)}</span>${tag}<small class="c-fpg-g">${p.games}g</small></td>`;
}

// A window is read by points per game, so the board sorts that way the moment its numbers
// land (once: any header tapped after that is the reader's choice), and goes back to what it
// was when the window is lifted.
let _rankWeekSorted=false, _rankWeekPrevSort=null;
function rankWeekSortSync(teamScoped){
  const win=rankWeekWindow(teamScoped);
  if(win && rankWeekPool(win)){
    if(!_rankWeekSorted){ _rankWeekPrevSort=[rankSortKey, rankSortDir]; rankSortKey='fpg'; rankSortDir=-1; _rankWeekSorted=true; }
  }else if(!win){
    if(_rankWeekSorted && _rankWeekPrevSort && rankSortKey==='fpg'){ rankSortKey=_rankWeekPrevSort[0]; rankSortDir=_rankWeekPrevSort[1]; }
    else if(rankSortKey==='fpg'){ rankSortKey=(typeof rankDefaultSortKey==='function') ? rankDefaultSortKey() : 'ecr'; rankSortDir=-1; }
    _rankWeekSorted=false; _rankWeekPrevSort=null;
  }
}

// ── The card ──────────────────────────────────────────────────────────────────
function rankWeekCardHTML(teamScoped){
  if(!rankWeeksAvailable(teamScoped)) return '';
  const s=String(activeSeason), team=ADV_LEAGUE_RANGE_KEY;
  const [lo,hi]=getSharedWeekRange(team, s);
  const maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(s) : 18;
  const played=(typeof tcSeasonPlayedWeek==='function') ? tcSeasonPlayedWeek(s) : maxWk;
  const win=rankWeekWindow(teamScoped);
  const rail=(typeof renderWeekNumberRail==='function') ? renderWeekNumberRail('wr-week-adv', {pickTeam:team, season:s}) : '';
  return `<div class="rank-weeks">${weekRangeCardHTML({
    team, season:s, lo, hi, maxWk, played, league:true,
    active:!!win, loading:!!(win && !rankWeekPool(win)),
    idPrefix:'rk-wr',
    onDrag:(which)=>`rankWeekDrag('${which}',this.value)`,
    onCommit:'rankWeekCommit()',
    onReset:'rankWeekReset()',
    rail,
  })}</div>`;
}
function rankWeekDrag(which, val){
  const s=String(activeSeason), team=ADV_LEAGUE_RANGE_KEY;
  const maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(s) : 18;
  const played=(typeof tcSeasonPlayedWeek==='function') ? tcSeasonPlayedWeek(s) : maxWk;
  const cur=_rankWeekDrag || getSharedWeekRange(team, s);
  let lo=Math.min(cur[0], played), hi=Math.min(cur[1], played);
  const n=Math.max(1, Math.min(played, parseInt(val,10)||1));
  if(which==='lo') lo=Math.min(n, hi); else hi=Math.max(n, lo);
  _rankWeekDrag=[lo,hi];
  if(typeof document==='undefined') return;
  const loEl=document.getElementById(`rk-wr-lo-${team}`); if(loEl) loEl.textContent=lo;
  const hiEl=document.getElementById(`rk-wr-hi-${team}`); if(hiEl) hiEl.textContent=hi;
  const fill=document.getElementById(`rk-wr-fill-${team}`), span=Math.max(1, maxWk-1);
  if(fill){ fill.style.left=((lo-1)/span*100)+'%'; fill.style.right=((maxWk-hi)/span*100)+'%'; }
}
function rankWeekCommit(){
  const s=String(activeSeason), team=ADV_LEAGUE_RANGE_KEY;
  const next=_rankWeekDrag || getSharedWeekRange(team, s);
  _rankWeekDrag=null;
  setSharedWeekRange(team, s, next[0], next[1]);
  if(typeof setSharedWeekPicks==='function') setSharedWeekPicks(team, s, null);   // a span, not picks
  if(typeof renderContent==='function') renderContent();
}
function rankWeekReset(){
  const s=String(activeSeason), team=ADV_LEAGUE_RANGE_KEY;
  _rankWeekDrag=null;
  setSharedWeekRange(team, s, 1, 18);
  if(typeof setSharedWeekPicks==='function') setSharedWeekPicks(team, s, null);
  if(typeof renderContent==='function') renderContent();
}
