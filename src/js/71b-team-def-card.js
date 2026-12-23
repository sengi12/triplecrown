// ─────────────────────────────────────────────────────────────────────────────
// Team defense (D/ST) player card. Team defenses aren't in the Sleeper player DB and have
// no ESPN athlete id, so the normal gamelog paths don't apply. Instead we pull Sleeper's
// per-week DEF stats for the team and render a gamelog of what Sleeper actually tracks,
// scored with its base (std) fantasy points. Quick + self-contained: fetch → cache → table.
// ─────────────────────────────────────────────────────────────────────────────

// A player card "pid" that is a bare team abbreviation (PIT, SF, JAX…) is a team defense.
function pcardIsTeamDef(pid, posc){
  return posc==='DEF' && /^[A-Z]{2,4}$/.test(String(pid||''));
}

// Compact hero for a team defense — team name + logo, one stats tab. Mirrors the pcard shell
// markup so all the existing overlay CSS applies, minus the person-only meta grid.
function renderTeamDefShell(pid){
  const team = String(pid).toUpperCase();
  const full = (typeof teamDisplayName==='function' ? teamDisplayName(team) : team);
  let tc = (typeof teamColor==='function') ? teamColor(team) : 'var(--surface2)';
  if(typeof _hexLum==='function' && typeof _darken==='function' && _hexLum(tc) > 0.4) tc = _darken(tc, 0.45);
  const heroStyle = `background:linear-gradient(135deg, ${tc} 0%, ${tc} 42%, var(--surface) 100%);`;
  const html = `
    <div class="pcard" onclick="event.stopPropagation()">
      <div class="pcard-hero" style="${heroStyle}">
        <div class="pcard-hero-logo" style="background-image:url('${(typeof NFL_LOGO_HI==='function'?NFL_LOGO_HI:NFL_LOGO)(team)}')"></div>
        <img src="${(typeof NFL_LOGO_HI==='function'?NFL_LOGO_HI:NFL_LOGO)(team)}" class="pcard-hero-img pcard-hero-dst" onerror="this.style.display='none'">
        <div class="pcard-hero-main">
          <div class="pcard-name">${full}</div>
          <div class="pcard-sub"><span class="pos-badge pos-DEF">D/ST</span><span class="pcard-team">Team Defense</span></div>
        </div>
        ${typeof pcardBackButtonHTML==='function' ? pcardBackButtonHTML() : ''}
        <button class="pcard-close" onclick="closePlayerCard()" aria-label="Close">${typeof TC_ICON==='function'?TC_ICON('close'):'\u2715'}</button>
      </div>
      <div class="pcard-tabs" id="pcardTabs"></div>
      <div class="pcard-body" id="pcardBody">
        <div class="pcard-loading">Loading defensive game logs…</div>
      </div>
    </div>`;
  const overlay = document.getElementById('pcardOverlay');
  if(overlay){ overlay.innerHTML = html; if(typeof attachPcardSwipe==='function') attachPcardSwipe(overlay.querySelector('.pcard')); }
  else {
    const div = document.createElement('div');
    div.id='pcardOverlay'; div.className='pcard-overlay';
    div.onclick = closePlayerCard;
    div.innerHTML = html;
    document.body.appendChild(div);
    if(typeof attachPcardSwipe==='function') attachPcardSwipe(div.querySelector('.pcard'));
  }
}

// season → { [TEAM]: [{week, opp, stats}] }, fetched once per season and cached. Sleeper's
// grouping=week endpoint actually returns a single season-aggregate row, so we pull each week
// individually (1–18) and assemble the gamelog. Weeks are fetched in parallel; missing weeks
// (bye, or not yet played) simply don't appear.
const _dstWeekCache = {};
// Four seasons × 18 weeks used to go out as 72 simultaneous requests, every failure was
// swallowed into "that week didn't exist", and whatever came back was cached for the
// session — so a rate-limited open showed a 15-game season (or "No 2024 defensive weeks")
// with no way to recover. Now: one in-flight promise per season, a small concurrency
// window, and a season with failed weeks is NOT cached (the next open retries) and says so.
let _dstInFlight = {};
const _DST_CONCURRENCY = 4;
async function pcardFetchDstSeason(season){
  // An in-progress season only has weeks up to the one being played; asking for the rest
  // wastes 12 round trips and (in a frozen build) would leak weeks that "haven't happened".
  // (tcSeasonMaxWeek is the whole season — the slider's track — not the weeks with games.)
  const maxWk = (typeof tcSeasonPlayedWeek==='function') ? tcSeasonPlayedWeek(season)
              : (typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(season) : 18;
  const ck = `${season}:${maxWk}`;
  if(_dstWeekCache[ck]) return _dstWeekCache[ck];
  if(_dstInFlight[ck]) return _dstInFlight[ck];
  _dstInFlight[ck] = (async()=>{
  const WEEKS = maxWk;
  const weeks = []; for(let w=1; w<=WEEKS; w++) weeks.push(w);
  const results = [];
  let i = 0;
  const worker = async()=>{
    while(i < weeks.length){
      const w = weeks[i++];
      try{ results.push({w, rows: await sleeperFetch(SLEEPER_WEEK_STATS_URL(season, w, 'DEF'))}); }
      catch(e){ results.push({w, rows:null, failed:true}); }
    }
  };
  await Promise.all(Array.from({length:_DST_CONCURRENCY}, worker));
  const failed = results.filter(r=>r.failed).map(r=>r.w).sort((a,b)=>a-b);
  const byTeam = {};
  results.forEach(({w, rows})=>{
    (Array.isArray(rows)?rows:[]).forEach(r=>{
      const tm = r.player_id || r.team || (r.player&&r.player.team);
      if(!tm || !r.stats) return;
      // A defense only has a row in a week it actually played; skip empty stat blobs.
      if(r.stats.gp==null && r.stats.pts_std==null && r.stats.sack==null) return;
      (byTeam[tm] = byTeam[tm] || []).push({ week:w, opp:r.opponent||null, stats:r.stats });
    });
  });
  Object.values(byTeam).forEach(list=>list.sort((a,b)=>(a.week||0)-(b.week||0)));
  Object.defineProperty(byTeam, '__failedWeeks', { value: failed, enumerable:false });
  if(!failed.length) _dstWeekCache[ck] = byTeam;   // partial seasons are retried next open
  return byTeam;
  })().finally(()=>{ delete _dstInFlight[ck]; });
  return _dstInFlight[ck];
}

// Columns to show — the meaningful subset of what Sleeper tracks for a defense, in the order
// a fantasy manager reads them. `pts` is Sleeper's own base (std) scoring for the unit.
const _DST_COLS = [
  {k:'sack',        l:'SACK', d:0},
  {k:'int',         l:'INT',  d:0},
  {k:'fum_rec',     l:'FR',   d:0},
  {k:'ff',          l:'FF',   d:0},
  {k:'def_td',      l:'DEF TD', d:0},
  {k:'def_st_td',   l:'ST TD', d:0},
  {k:'safe',        l:'SAF',  d:0},
  {k:'blk_kick',    l:'BLK',  d:0},
  {k:'pts_allow',   l:'PA',   d:0},
  {k:'yds_allow',   l:'YA',   d:0},
  {k:'pts_std',     l:'FPTS', d:1},
];

// Per-game grading for a team-defense stat. Thresholds are single-game figures for a fantasy
// D/ST: two sacks is a decent day, a takeaway is a good one, and points/yards allowed invert
// (fewer is better). Returns the same g/y/r classes the rest of the player cards use.
const _DST_GRADE = {
  sack:      v => v>=3 ? 'g' : (v>=2 ? 'y' : (v>0 ? '' : 'r')),
  int:       v => v>=2 ? 'g' : (v>=1 ? 'y' : ''),
  fum_rec:   v => v>=2 ? 'g' : (v>=1 ? 'y' : ''),
  ff:        v => v>=2 ? 'g' : (v>=1 ? 'y' : ''),
  def_td:    v => v>=1 ? 'g' : '',
  def_st_td: v => v>=1 ? 'g' : '',
  safe:      v => v>=1 ? 'g' : '',
  blk_kick:  v => v>=1 ? 'g' : '',
  pts_allow: v => v<=10 ? 'g' : (v<=20 ? 'y' : 'r'),
  yds_allow: v => v<=275 ? 'g' : (v<=350 ? 'y' : 'r'),
  pts_std:   v => v>=12 ? 'g' : (v>=6 ? 'y' : 'r'),
};
function _dstCls(key, v){
  if(v==null || !isFinite(+v)) return '';
  const f=_DST_GRADE[key];
  return f ? (f(+v)||'') : '';
}

function _dstNum(v, d){
  if(v==null) return '–';
  const n = +v;
  if(!isFinite(n)) return '–';
  return d ? n.toFixed(d) : String(Math.round(n));
}

// Which seasons to offer. Sleeper has DEF weekly stats back many years; we show the last few
// completed seasons so the card isn't a wall. Uses the projection season as the anchor.
function _dstSeasons(){
  const proj = (typeof PROJ_SEASON!=='undefined') ? parseInt(PROJ_SEASON,10) : new Date().getFullYear();
  const out = [];
  // The season in progress goes first — "how has this defense done so far" is the whole
  // point of opening the card in-season. Completed seasons follow as reference.
  if(typeof hasSeasonStarted==='function' && hasSeasonStarted() &&
     typeof completedWeeks==='function' && completedWeeks()>0 && typeof TC_SEASON!=='undefined'){
    out.push(String(TC_SEASON.year));
  }
  for(let y=proj-1; y>=proj-4; y--){ const v=String(y); if(out.indexOf(v)<0) out.push(v); }
  return out;
}

// Render entry: kicks off async fetches for each season, shows a loading note, fills in as
// data arrives. Mirrors the def-weekly card's table styling so it feels native.
function renderPcardTeamDef(pid){
  const team = String(pid).toUpperCase();
  const seasons = _dstSeasons();
  const host = 'dstBody_' + team;
  // Fire the fetches; each re-renders its own season block on arrival.
  seasons.forEach(season=>{
    pcardFetchDstSeason(season).then(byTeam=>{
      if(!pcardOpen) return;
      const cell = document.getElementById(`dst_${team}_${season}`);
      if(!cell) return;
      const failed = byTeam.__failedWeeks || [];
      cell.innerHTML = _dstSeasonBlock(byTeam[team], season, team)
        + (failed.length ? `<div class="pcard-loading">Week${failed.length>1?'s':''} ${failed.join(', ')} did not load (Sleeper rate limit) — close and reopen the card to retry.</div>` : '');
    }).catch(()=>{});
  });
  const blocks = seasons.map(season=>
    `<div id="dst_${team}_${season}" class="pcard-season"><div class="pcard-loading">Loading ${(typeof tcSeasonLabel==='function')?tcSeasonLabel(season):season}…</div></div>`
  ).join('');
  return `<div class="dw-wrap" id="${host}">${blocks}
    <div class="pcard-src">Team defense weekly stats from Sleeper · base (std) scoring.</div></div>`;
}

function _dstSeasonBlock(weeks, season, team){
  const isLive=(typeof tcIsLiveSeason==='function') && tcIsLiveSeason(season);
  // The season in progress keeps going past the last game: the opponents still to come, blank.
  const futureRows = (isLive && typeof pcardFutureRowsHTML==='function')
    ? pcardFutureRowsHTML(team, Math.max(0, ...(weeks||[]).map(w=>Number(w.week)||0)), _DST_COLS.map(()=>'<td class="pcard-cell bye">–</td>').join('')) : '';
  if((!weeks || !weeks.length) && !futureRows) return `<div class="pcard-mini-note">No ${(typeof tcSeasonLabel==='function')?tcSeasonLabel(season):season} defensive weeks yet.</div>`;
  weeks = weeks||[];
  const noteTeam=String(team||'').toUpperCase();
  const colHead = _DST_COLS.map(c=>`<th>${c.l}</th>`).join('');
  // The shared week window (64b-pcard-weeks.js): rows outside it dim and stay out of the sums.
  const win=(typeof pcardWeekWindow==='function') ? pcardWeekWindow(season) : null;
  const inWin=(w)=>!win || win.has(w.week);
  const tot = {};
  const bodyRows = weeks.map(w=>{
    const counted=inWin(w);
    const ol = w.opp ? NFL_LOGO(w.opp) : '';
    const opp = w.opp
      ? `<span class="pcard-opp-inner"><span class="pcard-vs">vs</span>${ol?`<img src="${ol}" class="pcard-opp-logo" onerror="this.style.display='none'">`:''}<span>${w.opp}</span></span>`
      : '–';
    const cells = _DST_COLS.map(c=>{
      const v = w.stats[c.k];
      if(counted && v!=null && isFinite(+v)) tot[c.k] = (tot[c.k]||0) + (+v);
      const txt=_dstNum(v, c.d);
      return `<td class="pcard-cell ${_dstCls(c.k, v)}">${noteWrapHtml(escHtml(txt), { label:c.l, value:txt, source:'team_def_weekly', statKey:c.k, context:`${season} wk ${w.week||''} · ${w.opp?`vs ${w.opp}`:'—'}`, team:noteTeam, relevance:'QB,RB,WR,TE' }, 'note-tag-hit')}</td>`;
    }).join('');
    return `<tr${counted?'':' class="pcard-out-row"'}><td class="pcard-wk">${w.week||''}</td><td class="pcard-opp home">${opp}</td>${cells}</tr>`;
  }).join('');
  // PA/YA total as an average reads better than a sum over a season.
  const nIn = win ? weeks.filter(inWin).length : weeks.length;
  const gp = nIn || 1;
  const totCells = _DST_COLS.map(c=>{
    let v = tot[c.k];
    if(v!=null && (c.k==='pts_allow' || c.k==='yds_allow')) v = v/gp;   // per-game average
    // PA/YA are per-game averages in this row so they grade on the single-game scale; FPTS is
    // converted to per-game for the same reason. Counting stats are season sums, which would
    // false-positive against per-game thresholds — left uncoloured rather than implying a grade.
    const perGame = (c.k==='pts_allow'||c.k==='yds_allow');
    const cls = perGame ? _dstCls(c.k, v) : (c.k==='pts_std' && v!=null ? _dstCls(c.k, v/gp) : '');
    const txt=v==null?'\u2013':_dstNum(v, perGame?1:c.d);
    return `<td class="pcard-cell pcard-total-cell ${cls}">${noteWrapHtml(escHtml(txt), { label:c.l, value:txt, source:'team_def_weekly_total', statKey:c.k, context:win?`${season} ${win.label} D/ST totals`:`${season} D/ST totals`, team:noteTeam, relevance:'QB,RB,WR,TE' }, 'note-tag-hit')}</td>`;
  }).join('');
  const totalRow = (win && !nIn)
    ? `<tr class="pcard-total-row"><td class="pcard-wk">TOT</td><td class="pcard-opp">0g</td><td class="pcard-cell pcard-total-cell pcard-total-none" colspan="${_DST_COLS.length}">no games played in ${escHtml(win.label)}</td></tr>`
    : `<tr class="pcard-total-row"><td class="pcard-wk">TOT</td><td class="pcard-opp" title="${gp} games (PA/YA shown per game)${win?` · ${escAttr(win.label)}`:''}">${gp}g</td>${totCells}</tr>`;
  const full = (typeof teamDisplayName==='function' ? teamDisplayName(team) : team);
  const seasonLbl = (typeof tcSeasonLabel==='function') ? tcSeasonLabel(season) : season;
  const liveTag = (typeof tcIsLiveSeason==='function' && tcIsLiveSeason(season))
    ? ` <span class="pcard-live-tag" title="Season in progress — through the completed weeks">in progress</span>` : '';
  return `<div class="pcard-season-title"><img src="${NFL_LOGO(team)}" class="pcard-dst-logo" onerror="this.style.display='none'"> ${full} D/ST · ${seasonLbl}${liveTag}${win?pcardWeekTagHTML(win, 'Totals'):''}</div>
    <div class="pcard-table-scroll"><table class="pcard-table">
      <thead><tr><th class="pcard-th-wk">WK</th><th>OPP</th>${colHead}</tr></thead>
      <tbody>${bodyRows}${futureRows}${weeks.length?totalRow:''}</tbody>
    </table></div>`;
}
