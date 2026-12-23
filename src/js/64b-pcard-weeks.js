// ── The player card over the shared week window ──────────────────────────────
// The week slider's window (05-week-range.js) — a span, picked weeks, or the padlock's
// window on every card — reaches into the player card: the game log dims the weeks outside
// it and totals the ones inside, and every chart with a game picker offers the window as a
// choice beside the single games. The card reads the window under the same key the pts/g
// rank chips do (64-pcard-rank.js, _lgWindow): the team in view, so the card agrees with the
// page it opened from; with no team in view, the league-wide key, so the padlock still
// reaches a card opened from the Rankings board. Always read at render time, through
// getSharedWeekRange / weekPicks — the lock can move the window from any page, and nothing
// here may cache a range across renders.
const PCARD_WIN='win';   // the game picker's "the window" choice: pcardChartGame[chart]===PCARD_WIN
function _pcardWindowKey(){
  const tm=(typeof currentTeam!=='undefined') ? String(currentTeam||'').toUpperCase() : '';
  return tm || ((typeof ADV_LEAGUE_RANGE_KEY!=='undefined') ? ADV_LEAGUE_RANGE_KEY : '');
}
// The window on the card's season, or null for the whole season:
//   {season, team, lo, hi, weeks:[…], set, picks, label:'weeks 11–16' | 'wk 3, 7' | 'week 5', key, has(wk)}
// Weeks not yet played fall off the end; a span that covers every week played IS the season.
function pcardWeekWindow(season){
  try{
    const s=String(season==null ? ((typeof activeSeason!=='undefined')?activeSeason:'') : season);
    if(!/^\d{4}$/.test(s) || typeof getSharedWeekRange!=='function') return null;
    const tm=_pcardWindowKey(); if(!tm) return null;
    const [lo,hi]=getSharedWeekRange(tm, s);
    const picks=(typeof weekPicks==='function') ? weekPicks(tm, s) : new Set();
    if(!(lo>1 || hi<18 || picks.size)) return null;
    const played=(typeof tcSeasonPlayedWeek==='function') ? tcSeasonPlayedWeek(s) : 18;
    const weeks=picks.size ? [...picks].filter(w=>w<=played).sort((a,b)=>a-b)
      : Array.from({length:Math.max(0, Math.min(hi,played)-lo+1)}, (_,i)=>lo+i);
    if(!weeks.length) return null;
    if(!picks.size && lo<=1 && weeks.length>=played) return null;
    const set=new Set(weeks);
    const label = picks.size ? `wk ${weeks.join(', ')}`
      : (weeks.length===1 ? `week ${weeks[0]}` : `weeks ${weeks[0]}–${weeks[weeks.length-1]}`);
    return {season:s, team:tm, lo:weeks[0], hi:weeks[weeks.length-1], weeks, set, picks:picks.size>0, label,
            key:`${s}:${weeks.join(',')}`, has:(wk)=>set.has(Number(wk))};
  }catch(e){ return null; }
}
// "Weeks 11–16" — the label with a capital, for a chip or a chart title.
function pcardWeekLabelCap(win){ const l=String((win&&win.label)||''); return l.charAt(0).toUpperCase()+l.slice(1); }
// The small tag beside a season title: the window, and a reset that lifts it. `what` names
// what the window governs in the tooltip ("Totals and grades").
function pcardWeekTagHTML(win, what){
  if(!win) return '';
  const icon=(typeof TC_ICON==='function') ? TC_ICON('calendar') : '';
  const locked=(typeof weekLocked==='function') && weekLocked();
  const tip=`${what||'Totals'} over ${win.label} (${win.weeks.length} week${win.weeks.length===1?'':'s'}) — ${locked?'the padlock holds these weeks on every week slider':'the week slider\u2019s window'} · games outside it are dimmed · ↺ shows the full season`;
  return ` <span class="pcard-week-tag${locked?' locked':''}" title="${escAttr(tip)}">${icon}<span class="pcard-week-lbl">${escHtml(win.label)}</span><button type="button" class="pcard-week-reset" title="Back to the full season" aria-label="Back to the full season" onclick="pcardWeekReset('${escJsSingle(win.team)}','${escJsSingle(win.season)}',event)">↺</button></span>`;
}
// Lift the window — the same reset the slider's own "↺ Reset to full season" runs (with the
// padlock closed that opens the lock's window to the whole season, as the slider's does) —
// then redraw the card body on the season.
function pcardWeekReset(team, season, ev){
  try{ if(ev && ev.stopPropagation) ev.stopPropagation(); }catch(e){}
  if(typeof weekPickClear==='function') weekPickClear(team, season);
  else { setSharedWeekRange(team, season, 1, 18); if(typeof setSharedWeekPicks==='function') setSharedWeekPicks(team, season, null); }
  pcardRerenderBody();
}
// Redraw the open card's body for the tab it is on. The game log keeps the season tab it
// was on (a full reload would bounce it to the newest season).
function pcardRerenderBody(){
  if(typeof pcardState==='undefined' || !pcardState) return;
  const mode=(typeof pcardStatsMode!=='undefined') ? pcardStatsMode : 'pro';
  if(mode==='pro' && pcardState.isSkill && typeof _pcardSeasonSel!=='undefined' && _pcardSeasonSel
     && typeof pcardSelectSeason==='function' && typeof document!=='undefined' && document.getElementById('pcardSeasonBody')){
    pcardSelectSeason(String(pcardState.pid), _pcardSeasonSel, pcardState.posc);
    return;
  }
  if(typeof pcardLoadStats==='function') pcardLoadStats(mode);
}
// ── Charts with a game picker ───────────────────────────────────────────────────
// The games of a weekly block that fall in the window on `season`: {win, games}, or null when
// there is no window or none of his games is in it (a playoff game is never in a window).
function pcardWinGames(games, season){
  if(!Array.isArray(games) || !games.length) return null;
  const win=pcardWeekWindow(season); if(!win) return null;
  const inWin=games.filter(g=>g && !(g.post || g.wk>18) && win.has(g.wk));
  return inWin.length ? {win, games:inWin} : null;
}
// What a chart shows: {sel, win, games}. sel is null for the season, a week number for one
// game, PCARD_WIN for the window (its window and games alongside). A PCARD_WIN left over
// from a window since lifted reads as the season.
function pcardChartSel(chartKey, games, season){
  if(!games) return {sel:null, win:null, games:null};
  const raw=(typeof pcardChartGame!=='undefined' && pcardChartGame) ? pcardChartGame[chartKey] : undefined;
  if(raw===PCARD_WIN){
    const w=pcardWinGames(games, season);
    return w ? {sel:PCARD_WIN, win:w.win, games:w.games} : {sel:null, win:null, games:null};
  }
  return {sel:(raw==null)?null:raw, win:null, games:null};
}
// The selection a map, a split or the NGS strip filters games by: null (the regular season),
// a week, or — for the window — its Set of weeks.
function pcardMapSel(ch){ return (ch && ch.sel===PCARD_WIN) ? ch.win.set : (ch ? ch.sel : null); }
// A week-number selection for things that take exactly one week (the NGS chart link).
function pcardOneWeek(ch){ return (ch && ch.sel!=null && ch.sel!==PCARD_WIN) ? ch.sel : null; }
// Is game g in a selection? null = the regular season; a week; a Set of weeks.
function pcardGameInSel(g, sel){
  if(!g) return false;
  const post=!!(g.post || g.wk>18);
  if(sel==null) return !post;
  if(typeof sel==='object' && typeof sel.has==='function') return !post && sel.has(Number(g.wk));
  return Number(g.wk)===Number(sel);
}
// A label for a selection that is a Set of weeks ("weeks 11–16", "wk 3, 7").
function pcardSelLabel(sel){
  if(!(sel && typeof sel==='object' && typeof sel.has==='function')) return '';
  const w=[...sel].map(Number).sort((a,b)=>a-b); if(!w.length) return '';
  const span=w.length>1 && w[w.length-1]-w[0]===w.length-1;
  return w.length===1 ? `week ${w[0]}` : (span ? `weeks ${w[0]}–${w[w.length-1]}` : `wk ${w.join(', ')}`);
}
// Combining games: counts add; a rate or an average does not. Where each row carries its own
// weight (attempts, targets) the window's figure is the weighted mean of the rows that have
// one — a rate that is Σx/Σn week by week comes back exactly; a rating comes back as the
// attempts-weighted mean of the weekly ratings. Null when no row weighs anything.
function pcardWAvg(rows, key, wkey){
  let num=0, den=0;
  for(const r of (rows||[])){
    const v=r ? r[key] : null, w=r ? Number(r[wkey]) : 0;
    if(v==null || !(w>0) || !Number.isFinite(Number(v))) continue;
    num+=Number(v)*w; den+=w;
  }
  return den>0 ? num/den : null;
}
// Σ of `key` over rows, or null when no row carries it (so a stat the bake lacks stays blank).
function pcardWSum(rows, key){
  let any=false, s=0;
  for(const r of (rows||[])){ if(r && r[key]!=null && Number.isFinite(Number(r[key]))){ any=true; s+=Number(r[key]); } }
  return any ? s : null;
}
