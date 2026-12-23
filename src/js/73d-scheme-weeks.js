// ═════════════════════════════════════════════════════════════════════════════
// The Playbook's weeks — one window, one card, every tab
// ═════════════════════════════════════════════════════════════════════════════
// The card under the Playbook's tabs is the app's shared week card (05-week-range.js) on the
// TEAM's key: the span and the picked games are the ones the team's Passing / Receiving /
// Rushing tabs and its Adv Metrics card show, and the padlock pins one window on every card
// in the app. Nothing here keeps a window across renders — every read goes through the
// store — so the lock can move it from any page and this card follows.
//
// The window rides on the payload as p.weeks (null is the season; _renderTeamCoachingScheme
// sets it). The playsheet adds it up from its per-play rows inside its iframe (FV.weeks),
// the Scheme and Red Zone tabs through _schemeBuildFv, the drive panels through adv_weekly's
// rows, the leader lists and the regression through the Sleeper weekly logs, the Identity
// wheel through its own per-week counts. Tendencies reads a season table and shows no card.
let _schemeWeekDragPending = null;   // [lo, hi] while a thumb of the card is down
let _schemeSheetFilters = null;      // {down, dist, type} the playsheet last had set

function _schemeWeekCtx(){
  const season = (typeof schemeSeason!=='undefined' && schemeSeason!=null) ? String(schemeSeason) : '';
  const team = String((typeof schemeTeam!=='undefined' && schemeTeam) || '').toUpperCase();
  return (team && season) ? {team, season} : null;
}
// "Week 7" · "Weeks 5–9" · "Wk 3, 7, 12" — '' for the season.
function _schemeWeeksLabel(weeks){
  const w = (typeof _schemeWeeksArg==='function') ? _schemeWeeksArg(weeks) : null;
  if(!w) return '';
  if(w.length===1) return `Week ${w[0]}`;
  const run = w.every((x,i)=> i===0 || x===w[i-1]+1);
  return run ? `Weeks ${w[0]}–${w[w.length-1]}` : `Wk ${w.join(', ')}`;
}
// The weeks a season's blocks carry for the team — the playsheet's games, the identity
// counts, the adv_weekly rows. What "last 4 weeks" counts back over, and how far a season
// has been played when the live clock has nothing to say.
function _schemeSeasonWeeks(team, season){
  const s = String(season||''), tm = String(team||'').toUpperCase();
  const nv = (typeof NFLVERSE!=='undefined' && NFLVERSE && NFLVERSE[s]) || null;
  const out = new Set();
  const add = (w)=>{ const n=Number(w); if(n>=1 && n<=18) out.add(n); };
  if(nv){
    const cs = nv.coaching_scheme && nv.coaching_scheme[tm];
    if(cs && Array.isArray(cs.games) && cs.games.length) cs.games.forEach(g=>add(g && g[0]));
    else if(cs && Array.isArray(cs.plays)) cs.plays.forEach(r=>add(r && r[1]));
    const id = nv.identity;
    if(id && Array.isArray(id.weeks) && id.teams && id.teams[tm]) id.weeks.forEach(add);
    const adv = nv.adv_weekly;
    if(adv && Array.isArray(adv.weeks) && adv.teams && adv.teams[tm]) adv.weeks.forEach(add);
  }
  return [...out].sort((a,b)=>a-b);
}
// The last week the thumbs may reach. In the season in progress: what the team has played
// (the live clock) or the last week its blocks carry, whichever is later. On any other
// season: the last week its blocks carry — a finished season runs to week 18 — so a span
// over every week there is reads as the whole season, not as "weeks 1 to 18".
function _schemePlayedWeek(team, season){
  const maxWk = (typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(season) : 18;
  const all = _schemeSeasonWeeks(team, season);
  const have = all.length ? all[all.length-1] : 0;
  const live = (typeof tcIsLiveSeason==='function') && tcIsLiveSeason(season);
  if(!live) return Math.min(maxWk, Math.max(1, have || maxWk));
  const played = (typeof tcSeasonPlayedWeek==='function') ? Number(tcSeasonPlayedWeek(season, team)) || 0 : maxWk;
  return Math.min(maxWk, Math.max(1, played, have));
}
// The window on screen for (team, season). Picked games win over the span; either is cut to
// the weeks played. `weeks` is null for the whole season — no picks, the span over every
// week played — which is what "no filter" means to every consumer.
function _schemeWindow(team, season){
  const tm = String(team||'').toUpperCase(), s = String(season||'');
  const played = _schemePlayedWeek(tm, s);
  const picks = (typeof weekPicks==='function') ? [...weekPicks(tm, s)].map(Number).filter(w=>w>=1 && w<=played).sort((a,b)=>a-b) : [];
  const r = (typeof getSharedWeekRange==='function') ? getSharedWeekRange(tm, s) : [1,18];
  const lo = Math.max(1, Math.min(Number(r[0])||1, played));
  const hi = Math.max(lo, Math.min(Number(r[1])||18, played));
  let weeks;
  if(picks.length) weeks = picks;
  else { weeks = []; for(let w=lo; w<=hi; w++) weeks.push(w); }
  const whole = !picks.length && lo<=1 && hi>=played;
  return {weeks: whole ? null : weeks, lo, hi, picks, played, whole, label: whole ? '' : _schemeWeeksLabel(weeks)};
}
function _schemeWindowWeeks(team, season){ return _schemeWindow(team, season).weeks; }

// ── The card ──────────────────────────────────────────────────────────────────
function _schemeWeekCard(team, season){
  if(typeof weekRangeCardHTML!=='function' || typeof getSharedWeekRange!=='function') return '';
  const tm = String(team||'').toUpperCase(), s = String(season||'');
  if(!tm || !s) return '';
  const w = _schemeWindow(tm, s);
  const [lo, hi] = _schemeWeekDragPending || [w.lo, w.hi];
  const maxWk = (typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(s) : 18;
  // the opponents load once per season; the card redraws itself when they land
  if(typeof weekOpponentMap==='function' && !weekOpponentMap(tm, s) && typeof ensureWeeklyOppSchedule==='function'){
    try{ const pr=ensureWeeklyOppSchedule(s); if(pr && pr.then) pr.then(ok=>{ if(ok) _schemeWeekCardRefresh(); }, ()=>{}); }catch(e){}
  }
  const rail = (typeof renderWeekOpponentRail==='function') ? renderWeekOpponentRail(tm, s, 'wr-opp-adv') : '';
  return weekRangeCardHTML({
    team: tm, season: s, lo, hi, maxWk, played: w.played,
    active: !w.whole,
    idPrefix: 'pb-wr',
    onDrag: (which)=>`_schemeWeekDrag('${which}',this.value)`,
    onCommit: '_schemeWeekCommit()',
    onReset: '_schemeWeekReset()',
    rail: rail || ((typeof renderWeekNumberRail==='function') ? renderWeekNumberRail('wr-week-adv', {season:s}) : ''),
  });
}
// Redraw the card alone (the opponents landed; the sheet picked a game it has already drawn).
function _schemeWeekCardRefresh(){
  if(typeof document==='undefined' || typeof schemeOverlayOpen==='undefined' || !schemeOverlayOpen) return;
  const c = _schemeWeekCtx(); if(!c) return;
  const el = document.getElementById('schemeWeeks');
  if(el) el.innerHTML = (typeof schemeViewTab!=='undefined' && schemeViewTab==='tendencies') ? '' : _schemeWeekCard(c.team, c.season);
}
// The window moved — a thumb let go, a game picked on the rail, the padlock, a card on
// another page while locked: redraw the open tab over it. The Identity tab repaints its
// wheel in place; the others re-render the modal where it stands (the playsheet rebuilds
// its iframe from the new FV, with the filters it had set).
function _schemeWeekRefresh(){
  if(typeof document==='undefined' || typeof schemeOverlayOpen==='undefined' || !schemeOverlayOpen) return;
  const c = _schemeWeekCtx(); if(!c) return;
  const tab = (typeof schemeViewTab!=='undefined') ? schemeViewTab : 'playbook';
  if(tab==='identity' || tab==='tendencies'){
    _schemeWeekCardRefresh();
    if(tab==='identity'){
      const body = document.getElementById('schemeIdentBody');
      if(body && typeof _schemeIdentityBody==='function') body.innerHTML = _schemeIdentityBody(c.team, c.season);
    }
    return;
  }
  if(typeof _renderTeamCoachingScheme!=='function') return;
  if(typeof tcPreserveViewScroll==='function') tcPreserveViewScroll(()=>_renderTeamCoachingScheme(), ['.scheme-modal']);
  else _renderTeamCoachingScheme();
}

// ── The thumbs ────────────────────────────────────────────────────────────────
// A thumb moving: only the card's own numbers and fill follow, as on every other week card.
function _schemeWeekDrag(which, val){
  const c = _schemeWeekCtx(); if(!c) return;
  const w = _schemeWindow(c.team, c.season);
  const maxWk = (typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(c.season) : 18;
  const cur = _schemeWeekDragPending || [w.lo, w.hi];
  let lo = Math.min(cur[0], w.played), hi = Math.min(cur[1], w.played);
  const n = Math.max(1, Math.min(w.played, parseInt(val,10)||1));   // a thumb never reaches a week not yet played
  if(which==='lo') lo = Math.min(n, hi); else hi = Math.max(n, lo);
  _schemeWeekDragPending = [lo, hi];
  if(typeof document==='undefined') return;
  const loEl = document.getElementById(`pb-wr-lo-${c.team}`); if(loEl) loEl.textContent = lo;
  const hiEl = document.getElementById(`pb-wr-hi-${c.team}`); if(hiEl) hiEl.textContent = hi;
  const fill = document.getElementById(`pb-wr-fill-${c.team}`), span = Math.max(1, maxWk-1);
  if(fill){ fill.style.left = ((lo-1)/span*100)+'%'; fill.style.right = ((maxWk-hi)/span*100)+'%'; }
}
// Where the team's own tabs are showing this season, their filtered data follows the window
// (applyWeekRange / resetWeekRange), exactly as from the Adv card; anywhere else the page
// behind repaints, so a locked window reaches its other cards.
function _schemeWeekFollow(c, whole, lo, hi, picks){
  const drives = (typeof _weekPickDrivesProj==='function') && _weekPickDrivesProj(c.team, c.season);
  if(drives){
    try{
      userProj[c.team].weekPick = picks || null;
      if(whole){ if(typeof resetWeekRange==='function') resetWeekRange(c.team); }
      else if(typeof applyWeekRange==='function') applyWeekRange(c.team, lo, hi, picks ? new Set(picks) : undefined);
    }catch(e){}
  } else if(typeof renderContent==='function'){ try{ renderContent(); }catch(e){} }
}
// Set the team's shared span and drop its picks; the whole season is stored as 1–18.
function _schemeSetRange(lo, hi){
  const c = _schemeWeekCtx(); if(!c) return;
  _schemeWeekDragPending = null;
  const played = _schemePlayedWeek(c.team, c.season);
  lo = Math.max(1, Math.min(Number(lo)||1, played)); hi = Math.max(lo, Math.min(Number(hi)||18, played));
  const whole = (lo<=1 && hi>=played);
  setSharedWeekRange(c.team, c.season, whole?1:lo, whole?18:hi);
  if(typeof setSharedWeekPicks==='function') setSharedWeekPicks(c.team, c.season, null);
  _schemeWeekFollow(c, whole, lo, hi, null);
  _schemeWeekRefresh();
}
function _schemeWeekCommit(){
  const c = _schemeWeekCtx(); if(!c) return;
  const w = _schemeWindow(c.team, c.season);
  const next = _schemeWeekDragPending || [w.lo, w.hi];
  _schemeSetRange(next[0], next[1]);
}
function _schemeWeekReset(){ _schemeSetRange(1, 18); }
// The last n weeks the season's blocks carry (the Identity tab's chip).
function _schemeWeekLast(n){
  const c = _schemeWeekCtx(); if(!c) return;
  const all = _schemeSeasonWeeks(c.team, c.season), last = all.slice(-Math.max(1, n|0));
  if(!last.length) return;
  _schemeSetRange(last[0], last[last.length-1]);
}
function _schemeWeekForget(){ _schemeWeekDragPending = null; _schemeSheetFilters = null; }

// ── The playsheet's own controls, over the frame → parent path ────────────────
// The sheet's game dropdown is a shortcut to this card: a game picked there is a one-week
// window here (the card shows it picked), "Full season" lifts the window. The sheet calls
// these on window.parent, the way its note bridge calls noteOpenPicker; the parent never
// reaches into the frame — what the frame needs goes in as FV (see _schemeRenderTemplate).
function _schemePlaybookWeeks(weeks){
  const c = _schemeWeekCtx(); if(!c) return;
  _schemeWeekDragPending = null;
  const w = (typeof _schemeWeeksArg==='function') ? _schemeWeeksArg(weeks) : null;
  const played = _schemePlayedWeek(c.team, c.season);
  if(!w){
    setSharedWeekRange(c.team, c.season, 1, 18);
    if(typeof setSharedWeekPicks==='function') setSharedWeekPicks(c.team, c.season, null);
    _schemeWeekFollow(c, true, 1, played, null);
  } else {
    const run = w.every((x,i)=> i===0 || x===w[i-1]+1), lo = w[0], hi = w[w.length-1];
    const picks = (run && w.length>1) ? null : w;   // a stretch is a span; a game, or a scatter of games, is picked
    if(typeof setSharedWeekPicks==='function') setSharedWeekPicks(c.team, c.season, picks);
    setSharedWeekRange(c.team, c.season, lo, hi);
    _schemeWeekFollow(c, false, lo, hi, picks);
  }
  _schemeWeekCardRefresh();   // the sheet has drawn the window already; only the card follows
}
// The sheet's down / distance / play-type dropdowns, so a rebuilt sheet opens where it was.
function _schemePlaybookFilters(f){
  _schemeSheetFilters = (f && typeof f==='object')
    ? {down:String(f.down||'all'), dist:String(f.dist||'all'), type:String(f.type||'all')} : null;
}
function _schemePlaybookFiltersState(){ return _schemeSheetFilters ? Object.assign({}, _schemeSheetFilters) : null; }
