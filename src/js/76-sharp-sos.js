// ── Advanced Stats (nflverse "Sharp") data helpers ──────────────────────────
// Read-only reference feeding both the per-team Advanced card and the league-wide sortable
// table below. None of this touches projections. (Named "Sharp" for historical reasons — the
// Warren Sharp source is gone; every table here is computed from the nflverse seed.)
function sharpHasData(){ return activeSharp() && Object.keys(activeSharp()).length>0; }
// Which season the Advanced Stats tables describe. Follows the season tabs: on a completed
// season the nflverse seed carries team data for, the tables show THAT season; on the
// projection view (or a season with no team data) it falls back to the seed's reference season
// (SHARP_SEASON, the newest completed year). Single hook for the whole feature — every renderer
// reads activeSharp(), which reads this.
// The league view's own season pills. A pick sticks until the header season tabs move
// (then the header wins again), so "2025 → 2026 · wk 1 → 2025" is two taps, not a trip
// through the header.
let sharpSeasonOverride = null;
let _sharpSeasonAtOverride = null;
function advSeasonsAvailable(){
  if(typeof NFLVERSE==='undefined' || !NFLVERSE) return [];
  return Object.keys(NFLVERSE).filter(y=>/^\d{4}$/.test(y) && NFLVERSE[y] && NFLVERSE[y].team).sort((a,b)=>b-a);
}
function setSharpSeason(s){
  s=String(s||'');
  sharpSeasonOverride = advSeasonsAvailable().includes(s) ? s : null;
  _sharpSeasonAtOverride = String(activeSeason);
  sharpSortCol=null;
  renderSharpLeague();
}
function advTeamSeason(){
  if(sharpSeasonOverride){
    if(String(activeSeason)===_sharpSeasonAtOverride && NFLVERSE && NFLVERSE[sharpSeasonOverride] && NFLVERSE[sharpSeasonOverride].team) return sharpSeasonOverride;
    sharpSeasonOverride=null;   // the header moved: follow it
  }
  const s = String(activeSeason);
  if(activeSeason!=='proj' && NFLVERSE && NFLVERSE[s] && NFLVERSE[s].team) return s;
  // In-season, the projection view's Advanced tab is about THIS season to date (the live
  // sidecar merges the current year's team tables). Before the sidecar lands — or in the
  // offseason — it stays on the last completed season.
  if(typeof tcIsLiveSeason==='function' && typeof TC_SEASON!=='undefined'){
    const yr=String(TC_SEASON.year);
    if(tcIsLiveSeason(yr) && NFLVERSE && NFLVERSE[yr] && NFLVERSE[yr].team) return yr;
  }
  // The reference season moves with Sleeper's year at the rollover, days before the seed
  // carries the season just played: show the newest season that HAS team tables until then.
  if(NFLVERSE && !(NFLVERSE[String(SHARP_SEASON)] && NFLVERSE[String(SHARP_SEASON)].team)){
    const have=Object.keys(NFLVERSE).filter(y=>/^\d{4}$/.test(y) && NFLVERSE[y] && NFLVERSE[y].team).sort();
    if(have.length) return have[have.length-1];
  }
  return String(SHARP_SEASON);
}
// Adapt the nflverse team tables for the ACTIVE season into the dict the league view renders
// (adds title/category/pct_cols). Returns {} when there's no nflverse team data for it.
function nflverseSharpTables(){
  const t=(NFLVERSE && NFLVERSE[advTeamSeason()] && NFLVERSE[advTeamSeason()].team) || null;
  if(!t) return {};
  const HIDE_LAST5 = new Set(['Y/PL Last 5','Neutral DB Rate Last 5','Sec/Play Last 5']);
  const META={
    offense:{title:'Offensive Metrics',category:'offense'},
    defense:{title:'Defensive Metrics',category:'defense'},
    tendencies:{title:'Tendencies',category:'offense'},
    offensive_line_pass:{title:'O-Line: Pass Protection',category:'offense'},
    offensive_line_run:{title:'O-Line: Run Blocking',category:'offense'},
    pace:{title:'Pace',category:'offense'},
    personnel:{title:'Personnel',category:'offense'},
    coverage:{title:'Coverage (man/zone)',category:'defense'},
    def_tendencies:{title:'Defensive Tendencies',category:'defense'},
    defensive_line:{title:'Pass Rush & Run D',category:'defense'},
  };
  const PCT=['Explosive Play Rate','Down Conversion Rate','Rush Success Rate','Pass Success Rate','Shotgun Rate','NoHuddle Rate','3WR Rate','Multi TE Rate','Man Rate','Zone Rate',
    'Motion Rate','Play Action Rate','RPO Rate','Screen Rate','Trick Play Rate','Drop Rate','Blitz Rate',
    'Rush Stuff Rate','Pressure Rate','No Blitz Pressure Rate',
    'Hit Rate','Hurry Rate','Sack Rate','Non-QB Sack Rate','Last 5 Sack Rate',
    'Stuff Rate','Explosive Run Rate','Success Rate','Rush 1D Rate','Broken Tackle Rate','8+ Box Rate',
    '11 Personnel','12 Personnel','13 Personnel','21 Personnel','Multi RB Rate','Sub Package Rate','Nickel Rate','Dime+ Rate',
    'Neutral DB Rate','Neutral DB Rate Last 5','Middle Closed Rate','Middle Open Rate','Cover 1','Cover 2','Cover 3'];
  const out={};
  const ORDER={
    offense:['EPA/Play','EPA/Pass','EPA/Rush','Points Scored','Yards Per Play','Points Per Drive','Explosive Play Rate','Down Conversion Rate','Rush Success Rate','Pass Success Rate'],
    defense:['EPA/Play','EPA/Pass Allowed','EPA/Rush Allowed','Points Allowed','Yards Per Play','Y/PL Last 5','Points Per Drive','Explosive Play Rate','Down Conversion Rate','Rush Success Rate','Pass Success Rate','Turnovers'],
  };
  const metricName=(c,isDefense)=>({
    'EPA/DB':isDefense?'EPA/Pass Allowed':'EPA/Pass',
    'EPA/PASS':isDefense?'EPA/Pass Allowed':'EPA/Pass',
    'EPA/Rush':isDefense?'EPA/Rush Allowed':'EPA/Rush',
    'EPA/RUSH':isDefense?'EPA/Rush Allowed':'EPA/Rush',
    'EPA/PASS Allowed':'EPA/Pass Allowed', 'EPA/RUSH Allowed':'EPA/Rush Allowed',
  }[c]||c);
  for(const k in t){
    if(!t[k] || !Array.isArray(t[k].columns)) continue;
    const m=META[k]||{title:k,category:'offense'};
    const isDefense=k==='defense';
    const rawCols=(t[k].columns||[]).filter(c=>!HIDE_LAST5.has(c)).map(c=>metricName(c,isDefense));
    const preferred=ORDER[isDefense?'defense':'offense']||[];
    const cols=[...preferred.filter(c=>rawCols.includes(c)), ...rawCols.filter(c=>!preferred.includes(c))];
    const teams=t[k].teams;
    if(teams && typeof teams==='object'){
      for(const tm in teams){
        const row=teams[tm];
        if(row && !Array.isArray(row) && row.values){
          ['values','ranks'].forEach(part=>{
            if(!row[part]) return;
            for(const old of Object.keys(row[part])){
              const next=metricName(old,isDefense);
              if(next!==old && row[part][next]==null) row[part][next]=row[part][old];
            }
          });
        }
      }
      const firstTeam=teams && teams[Object.keys(teams)[0]];
      if(firstTeam && !Array.isArray(firstTeam) && firstTeam.values && firstTeam.ranks){
        const lowerCols=isDefense ? ['EPA/Pass Allowed','EPA/Rush Allowed','Points Allowed'] : [];
        lowerCols.forEach(col=>{
          const entries=Object.keys(teams).map(tm=>({tm,v:teams[tm]&&teams[tm].values&&Number(teams[tm].values[col])}))
            .filter(x=>Number.isFinite(x.v)).sort((a,b)=>a.v-b.v);
          entries.forEach((x,i)=>{ let rank=i+1; if(i>0 && x.v===entries[i-1].v) rank=entries[i-1].rank; x.rank=rank; });
          entries.forEach(x=>{ teams[x.tm].ranks[col]=x.rank; });
        });
        if(!isDefense){
          ['EPA/Pass','EPA/Rush','Points Scored'].forEach(col=>{
            const entries=Object.keys(teams).map(tm=>({tm,v:teams[tm]&&teams[tm].values&&Number(teams[tm].values[col])}))
              .filter(x=>Number.isFinite(x.v)).sort((a,b)=>b.v-a.v);
            entries.forEach((x,i)=>{ let rank=i+1; if(i>0 && x.v===entries[i-1].v) rank=entries[i-1].rank; x.rank=rank; });
            entries.forEach(x=>{ teams[x.tm].ranks[col]=x.rank; });
          });
        }
      }
    }
    out[k]={columns:cols, title:m.title, category:m.category,
            pct_cols:cols.filter(c=>PCT.includes(c)), teams:t[k].teams};
    // An inferred table (the season in progress, before its participation file): the card
    // says so — {from, note} and, for a partly inferred card, the columns it covers.
    if(t[k].estimated) out[k].estimated=t[k].estimated;
  }
  // The season in progress: a table that only the post-season participation file can fill
  // shows as a pending card rather than vanishing, so nobody wonders where it went.
  if(typeof tcIsLiveSeason==='function' && tcIsLiveSeason(advTeamSeason())){
    if(!out.coverage) out.coverage=Object.assign({columns:[], teams:{}, pct_cols:[], pending:'Coverage charting (man / zone, the shells) publishes after the season.'}, META.coverage);
    if(!out.personnel) out.personnel=Object.assign({columns:[], teams:{}, pct_cols:[], pending:'Personnel groupings arrive with the first charted week (FTN) and are estimated until the participation file publishes.'}, META.personnel);
  }
  return out;
}
// The active source for the league-wide Advanced Stats tables (nflverse-computed).
function activeSharp(){
  return nflverseSharpTables();
}
// League-rank → quartile color class (top 8 = best, bottom 8 = worst).
function sharpRankClass(rank){
  if(rank==null) return '';
  if(rank<=8)  return 'sr-good';    // top quarter
  if(rank<=16) return 'sr-okhi';
  if(rank<=24) return 'sr-oklo';
  return 'sr-bad';                  // bottom quarter
}
function sharpRankBadge(rank){
  if(rank==null) return '';
  return `<span class="sr-badge ${sharpRankClass(rank)}">${ordinal(rank)}</span>`;
}
function fmtSharpVal(v, isPct){
  if(v==null) return '—';
  if(typeof v!=='number') return v;
  let s;
  if(Number.isInteger(v)){
    s = String(v);
  } else {
    // Small-magnitude metrics (e.g. EPA/Play, ~ -0.25..0.25) need 2 decimals — 1 decimal
    // collapses meaningful differences (0.19 → 0.2). Larger stats read fine at 1 decimal.
    const dp = (Math.abs(v) < 1 && !isPct) ? 2 : 1;
    s = v.toFixed(dp);
  }
  return isPct ? s+'%' : s;
}
// Is a column a percentage in the given table? (build_seed flags these in pct_cols.)
function sharpColIsPct(tbl, col){
  return !!(tbl && Array.isArray(tbl.pct_cols) && tbl.pct_cols.includes(col));
}

async function showSharpLeague(target){
  rankScope='all'; currentPhase='AdvancedLeague';
  if(target==='sos'){ sharpTable='__sos__'; sharpSortCol=null; sharpSortDir=1; }
  // Render immediately. Opponent win totals are baked into the seed; when they aren't (older
  // seed), renderSOSView() itself kicks off the schedule fetch in the background and re-renders
  // on arrival — so we never block the SOS view on a network round-trip.
  renderContent();
}
function setSharpTable(key){ sharpTable=key; sharpSortCol=null; renderSharpLeague(); }
function setSharpCategory(cat){
  sharpCategory=cat;
  // Jump to the first table in the newly selected category.
  const SRC=activeSharp();
  const keys=Object.keys(SRC).filter(k=>(SRC[k].category||'offense')===cat);
  if(keys.length){ sharpTable=keys[0]; sharpSortCol=null; }
  renderSharpLeague();
}
function sortSharpBy(col){
  if(sharpSortCol===col){ sharpSortDir*=-1; } else { sharpSortCol=col; sharpSortDir=1; }
  if(typeof tcPreserveViewScroll==='function') tcPreserveViewScroll(()=>renderSharpLeague(), ['.sr-table-wrap']);
  else renderSharpLeague();
}
function renderSharpLeague(){
  const host=document.getElementById('content'); if(!host) return;
  if(typeof tcNavNote==='function') tcNavNote();
  const SRC=activeSharp();
  const hasSharp=sharpHasData(), hasSOS=SOS&&Object.keys(SOS).length>0;
  if(!hasSharp && !hasSOS){
    host.innerHTML=`<div class="empty"><div class="empty-icon">${TC_ICON("chart","tc-ico-lg")}</div><div class="empty-title">No advanced stats loaded</div>
      <div class="empty-body">Run <code>build_seed.py</code> and load the 📦 seed.</div></div>`;
    return;
  }
  const srcLabel = `nflverse (computed)`;
  const leagueWeekRange = (typeof renderAdvLeagueWeekRange==='function') ? renderAdvLeagueWeekRange() : '';
  const headerBar=`
    <div class="team-header sr-league-header">
      <div><div class="team-abbr">${TC_ICON("trend")} Advanced — League-Wide</div>
        <div class="team-qb-name"><b>${(typeof tcSeasonLabel==='function')?tcSeasonLabel(advTeamSeason()):advTeamSeason()} season</b> ${(typeof tcInfoBtn==='function')?tcInfoBtn('advleague','About these tables'):''}</div>
        <div class="rt-seasons sr-league-seasons">${advSeasonsAvailable().map(y=>`<button class="rt-season-btn ${String(y)===String(advTeamSeason())?'active':''}" onclick="setSharpSeason('${y}')">${(typeof tcSeasonLabel==='function')?tcSeasonLabel(y):y}</button>`).join('')}</div></div>
      <div class="team-nav">
        ${currentTeam?`<button class="btn btn-ghost" onclick="showCurrentTeamAdvanced()">← ${teamDisplayName(currentTeam)} card</button>`:''}
        ${advTeamJumpHTML()}</div>
    </div>`;

  // The SOS view is its own "table" selection.
  if(sharpTable==='__sos__' && hasSOS){
    // the week filter drives the schedule and power pages; the bracket, the draft order and the
    // prospect board are whole-season pages, so it stays off them
    const wk=(_sosChartTab==='playoffs'||_sosChartTab==='draft'||_sosChartTab==='prospects') ? '' : leagueWeekRange;
    host.innerHTML = headerBar + advNavHTML('') + wk + renderSOSView();
    advNavReveal();
    return;
  }

  const keys=Object.keys(SRC).filter(k=>(SRC[k].category||'offense')===sharpCategory);
  if(!sharpTable || sharpTable==='__sos__' || !SRC[sharpTable] || (SRC[sharpTable].category||'offense')!==sharpCategory){
    sharpTable = keys[0];
  }
  if(!sharpTable){ // no tables in this category
    host.innerHTML = headerBar + advNavHTML('') + `<div class="sr-desc">No tables in this category.</div>`;
    return;
  }
  const baseTbl=SRC[sharpTable];
  // a table that only the post-season charting can fill: the tabs stay, the note says when
  const tabsHtml=(cur)=>keys.map(k=>`<button class="sr-tab ${k===cur?'active':''}" onclick="setSharpTable('${k}')">${SRC[k].title||k}${SRC[k].estimated?tcEstMark(SRC[k].estimated.note||'Estimated'):''}</button>`).join('');
  if(baseTbl.pending){
    host.innerHTML = headerBar + advNavHTML(tabsHtml(sharpTable)) + leagueWeekRange + `<div class="sr-desc">${escHtml(baseTbl.pending)}</div>`;
    advNavReveal();
    return;
  }
  const tbl=(typeof _advTableForRange==='function') ? _advTableForRange(sharpTable, baseTbl, '__LEAGUE__') : baseTbl;
  const isProjTable = (sharpTable==='offensive_line_pass' || sharpTable==='offensive_line_run');
  const projWhich = sharpTable==='offensive_line_pass' ? 'pass' : (sharpTable==='offensive_line_run' ? 'run' : null);
  const projSeason = String((typeof PROJ_SEASON!=='undefined' && PROJ_SEASON) ? PROJ_SEASON : new Date().getFullYear());
  const baseSeason = String(advTeamSeason());
  // Mid-season, the offseason depth-chart projection is stale next to real games played —
  // swap it for the same windowed recompute (ol_weekly) the O-Line trends board ranks.
  const liveOlSeason = isProjTable && (typeof tcIsLiveSeason==='function') && tcIsLiveSeason(baseSeason)
    && (typeof completedWeeks==='function') && completedWeeks()>0;
  const liveWk = liveOlSeason ? ((typeof olSeasonHi==='function') ? olSeasonHi(baseSeason) : completedWeeks()) : 0;
  const liveAgg = (liveOlSeason && typeof _advComputeOlRangeTables==='function') ? _advComputeOlRangeTables(baseSeason, 1, liveWk) : null;
  const projCol = liveOlSeason ? baseSeason : `Proj ${projSeason}`;
  const overallLabel = `Overall (${baseSeason})`;
  const showProjCol = isProjTable;
  const baseCols = (tbl.columns||[]).slice();
  let cols = baseCols;
  let colSource = {};
  baseCols.forEach(c=>{ colSource[c]=c; });
  if(showProjCol){
    const rest = baseCols.filter(c=>c!=='Overall Score');
    cols = [projCol, overallLabel, ...rest];
    colSource = {[projCol]:'__proj__', [overallLabel]:'Overall Score'};
    rest.forEach(c=>{ colSource[c]=c; });
  }
  let rows=Object.keys(tbl.teams).map(code=>{
    const base={code, ...tbl.teams[code]};
    if(!showProjCol || !projWhich) return base;
    if(liveOlSeason){
      const r=_advLiveOlScore(liveAgg, code, projWhich);
      base._projScore=(r.score!=null && !Number.isNaN(Number(r.score))) ? Number(r.score) : null;
      base._projRank=(r.rank!=null && !Number.isNaN(Number(r.rank))) ? Number(r.rank) : null;
      return base;
    }
    if(typeof projectedOlScore!=='function') return base;
    const p=projectedOlScore(code, projWhich);
    base._projScore=(p && p.score!=null && !Number.isNaN(Number(p.score))) ? Number(p.score) : null;
    base._projRank=(p && p.rank!=null && !Number.isNaN(Number(p.rank))) ? Number(p.rank) : null;
    return base;
  });

  if(!sharpSortCol && showProjCol) sharpSortCol = projCol;
  const sortCol = sharpSortCol || cols[0];
  rows.sort((a,b)=>{
    let ra=null, rb=null;
    if(sortCol===projCol){
      ra=a._projRank; rb=b._projRank;
    }else{
      const srcCol=colSource[sortCol]||sortCol;
      ra=a.ranks?a.ranks[srcCol]:null;
      rb=b.ranks?b.ranks[srcCol]:null;
    }
    if(ra==null && rb==null) return 0;
    if(ra==null) return 1;
    if(rb==null) return -1;
    return (ra-rb)*sharpSortDir;
  });

  const tableTabs = tabsHtml(sharpTable);
  const lagBtn = (typeof _advPfrLagInfoBtn==='function') ? _advPfrLagInfoBtn(sharpTable, baseSeason) : '';
  const head = `<th class="sr-th-team">TEAM</th>`+cols.map(c=>{
    const active = c===sortCol;
    const arrow = active ? (sharpSortDir>0?' ▲':' ▼') : '';
    const title = c===projCol
      ? (liveOlSeason
          ? `${baseSeason} OL ${projWhich==='pass'?'pass-protection':'run-blocking'} overall score, weeks 1\u2013${liveWk}`
          : `Projected ${projSeason} OL ${projWhich==='pass'?'pass-protection':'run-blocking'} overall score`)
      : `Sort by ${c}`;
    return `<th class="sr-th ${active?'active':''}" onclick="sortSharpBy('${c.replace(/'/g,"\\'")}')" title="${title}">${c}${arrow}</th>`;
  }).join('');

  // Row/cell attribute split (same as the rankings table): context, source, team and
  // relevance are constant for a whole row — emitting them per CELL serialized + escaped
  // the same strings ~384 times per render, and a header-sort tap re-renders everything.
  const _noteRelev = noteRelevanceForTableKey(sharpTable);
  const _noteSeason = advTeamSeason();
  const body = rows.map(r=>{
    const rowScope = noteScopeAttrs({
      context: `${teamDisplayName(r.code)} · ${tbl.title} · ${_noteSeason} season`,
      source: 'league_advanced',
      team: r.code,
      relevance: _noteRelev,
    });
    const cells = cols.map(c=>{
      let v, rk, txt;
      if(c===projCol){
        v=r._projScore; rk=r._projRank;
        txt = v!=null?Number(v).toFixed(1):'—';
      } else {
        const srcCol=colSource[c]||c;
        v=r.values?r.values[srcCol]:null; rk=r.ranks?r.ranks[srcCol]:null;
        txt = fmtSharpVal(v, sharpColIsPct(tbl,c));
      }
      // `value` omitted on purpose: it's exactly the cell's rendered text, read back from
      // the DOM at click time (see the rankings table's identical note).
      // The sorted column carries each team's season-over-season sparkline (the same one
      // the team card draws per stat) — how this year compares to the last few, at a glance.
      let spark='';
      if(c===sortCol && c!==projCol && typeof advTrendFor==='function' && typeof advSparkSvg==='function'){
        const tr=advTrendFor(r.code, sharpTable, colSource[c]||c);
        if(tr) spark=`<span class="sr-td-spark">${advSparkSvg(tr, sharpColIsPct(tbl,c), _noteSeason)}</span>`;
      }
      return `<td class="sr-td ${sharpRankClass(rk)}"><span class="sr-td-val">${noteCellHtml(escHtml(txt), {
        label: c,
        statKey: sharpTable,
      }, 'note-tag-hit')}</span><span class="sr-td-rank">${rk!=null?rk:''}</span>${spark}</td>`;
    }).join('');
    return `<tr${rowScope}><td class="sr-td-team"><span class="sr-td-team-inner"><img src="${NFL_LOGO(r.code)}" class="sr-logo" loading="lazy" decoding="async" onerror="this.style.display='none'">${r.code}</span></td>${cells}</tr>`;
  }).join('');
  host.innerHTML = headerBar + advNavHTML(tableTabs, lagBtn) + leagueWeekRange + `
    <div class="card sr-table-wrap" style="padding:0;overflow-x:auto">
      <table class="sr-league-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
    </div>`;
  advNavReveal();
}
// The Advanced view's navigation as one block: the pages on a single rail, and under it the
// tables of the open page as quieter text tabs. Neither rail wraps: a row too long for the
// screen scrolls sideways, so the table starts at the same height on every page.
function advNavHTML(subTabs, extra){
  const sub = subTabs ? `<div class="adv-subrow"><div class="sr-league-tabs adv-subtabs" role="tablist" aria-label="Tables">${subTabs}</div>${extra||''}</div>` : '';
  return `<div class="adv-nav">${renderCategoryTabs()}${sub}</div>`;
}
// Bring the open tab into view on a rail that scrolls. scrollLeft, not scrollIntoView, which
// would also scroll the page.
function advNavReveal(){
  if(typeof document==='undefined' || !document.querySelectorAll) return;
  document.querySelectorAll('.adv-nav .sr-cat-row, .adv-nav .adv-subtabs').forEach(rail=>{
    const on=rail.querySelector('.active'); if(!on) return;
    const l=on.offsetLeft, w=on.offsetWidth, vw=rail.clientWidth;
    if(l < rail.scrollLeft+12 || l+w > rail.scrollLeft+vw-12) rail.scrollLeft=Math.max(0, l-(vw-w)/2);
  });
}

// Offense / Defense / SOS category selector row for the league-wide view.
// The Advanced view's pages, as one flat row: the two families of team-stat tables, then the
// three league pictures. (Schedule, Power Score and Playoffs used to be a chart toggle inside a
// "Strength of Schedule" category — three taps down from a page that was itself hard to find.)
const SOS_CHART_TABS = ['sos','power','betrayal','playoffs','draft','prospects'];
function advTabNow(){
  if(sharpTable!=='__sos__') return sharpCategory==='defense' ? 'defense' : 'offense';
  return SOS_CHART_TABS.includes(_sosChartTab) ? _sosChartTab : 'sos';
}
function advTab(k){
  if(k==='offense' || k==='defense'){ setSharpCategory(k); return; }
  sharpTable='__sos__'; sharpSortCol=null; sharpSortDir=1;
  _sosChartTab = SOS_CHART_TABS.includes(k) ? k : 'sos';
  renderSharpLeague();
}
function renderCategoryTabs(){
  const SRC=activeSharp();
  const hasOff=Object.keys(SRC).some(k=>(SRC[k].category||'offense')==='offense');
  const hasDef=Object.keys(SRC).some(k=>SRC[k].category==='defense');
  const hasSOS=SOS&&Object.keys(SOS).length>0;
  const now=advTabNow();
  const btn=(k,label,tip)=>`<button class="sr-cat ${now===k?'active':''}" onclick="advTab('${k}')" title="${tip}">${label}</button>`;
  let out='<div class="sr-cat-row adv-tabs">';
  if(hasOff) out+=btn('offense','Offense','Every offense, ranked, table by table');
  if(hasDef) out+=btn('defense','Defense','Every defense, ranked, table by table');
  if(hasSOS){
    out+=btn('sos','Schedule','Strength of schedule');
    out+=btn('power','Power Score','Power score, week by week');
    if(typeof renderBetrayalIndex==='function') out+=btn('betrayal','Betrayal Index','Each quarterback against his own defense and special teams: who is let down, who is carried');
    if(typeof renderNflPlayoffPicture==='function') out+=btn('playoffs','Playoffs','The playoff picture and bracket');
    if(typeof renderNflDraftOrder==='function') out+=btn('draft','Draft Order','Next spring\'s first round if the season ended today, with each club\'s needs');
    if(typeof renderProspectPage==='function') out+=btn('prospects','Prospects','The coming draft class: the scouting ranking and our production score, every one a player card');
  }
  out+='</div>';
  return out;
}
// Jump from the league-wide pages to one team's own Advanced page.
function advTeamJumpHTML(){
  if(typeof SIDEBAR_DIVISIONS==='undefined') return '';
  const groups=SIDEBAR_DIVISIONS.map(d=>`<optgroup label="${escAttr(d.title)}">${d.teams.map(c=>`<option value="${c}">${escHtml((typeof teamDisplayName==='function'?teamDisplayName(c):c))}</option>`).join('')}</optgroup>`).join('');
  return `<select class="adv-team-jump" onchange="advGotoTeam(this.value)" aria-label="Go to a team" title="Open one team's advanced page"><option value="">Go to a team…</option>${groups}</select>`;
}
function advGotoTeam(code){
  if(!code) return;
  currentTeam=code;
  showCurrentTeamAdvanced();
}
// The top-level entry (menu, bottom bar): the Advanced view, on whichever page was last open.
function showAdvancedView(){
  if(typeof rememberProjectionsView==='function' && currentPhase!=='AdvancedLeague' && currentPhase!=='League' && currentPhase!=='Games') rememberProjectionsView();
  showSharpLeague();
}

// The Strength-of-Schedule view: a recreation of Sharp's descending-diagonal chart
// (easiest at top-left → hardest at bottom-right, split by the league-average line),
// plus the full sortable table beneath it.
function renderSOSView(){
  const entries=Object.keys(SOS).map(code=>({code, ...SOS[code]})).filter(e=>e.rank!=null||e.opp_win_total!=null);
  const n=entries.length||32;

  // Opponent win-total sum drives OUR ranking. Prefer the value baked into the seed; only when it
  // is absent (older seed) do we fetch each team's schedule live and sum it in the browser.
  const baked = entries.length>0 && entries.every(e=>e.opp_win_total!=null);
  if(!baked && !_sosSchedLoading && !_sosSchedLoaded){
    _sosSchedLoading=true;
    Promise.all(entries.map(e=>fetchTeamSchedule(e.code))).then(()=>{
      _sosSchedLoaded=true; _sosSchedLoading=false;
      if(currentPhase==='AdvancedLeague' && sharpTable==='sos') renderContent();
    }).catch(()=>{ _sosSchedLoading=false; });
  }

  // Attach each team's summed-opponent-win-total (baked, else live).
  let haveOppData=false, minT=Infinity, maxT=-Infinity;
  entries.forEach(e=>{
    if(e.opp_win_total!=null){ e.oppTotal=e.opp_win_total; e.oppGames=e.opp_games||17; }
    else { const o=opponentWinTotal(e.code); e.oppTotal=o?o.total:null; e.oppGames=o?o.games:0; }
    if(e.oppTotal!=null){ haveOppData=true; if(e.oppTotal<minT)minT=e.oppTotal; if(e.oppTotal>maxT)maxT=e.oppTotal; }
  });
  // OUR ranking: sort by summed opponent win total ascending (1 = easiest slate). Overrides any
  // scraped rank once every team has an opponent total; until then the existing order stands.
  if(entries.every(e=>e.oppTotal!=null)){
    entries.slice().sort((a,b)=>a.oppTotal-b.oppTotal).forEach((e,i)=>{ e.rank=i+1; });
  }
  entries.sort((a,b)=>a.rank-b.rank);

  // Chart geometry
  const W=920, H=430, padL=30, padR=30, padT=52, padB=30;
  const plotW=W-padL-padR, plotH=H-padT-padB;
  const x=(rank)=> padL + (plotW*(rank-1)/(n-1));
  // Y by rank (fallback, straight diagonal) until opponent sums are in.
  const yByRank=(rank)=> padT + (plotH*(rank-1)/(n-1));
  // Y by summed opponent win total: HIGHEST total (hardest) at the BOTTOM, lowest at top.
  // Falls back to the rank position for any team missing opponent data (keeps it where the
  // straight-line placement would have put it, per design).
  const span = (maxT>minT) ? (maxT-minT) : 1;
  // Y by summed opponent win total: hardest (max total) at the BOTTOM, easiest at top.
  // Teams missing opponent data fall back to their rank-diagonal position (kept in place).
  const yHard=(e)=> (e.oppTotal==null) ? yByRank(e.rank)
                   : padT + plotH*( (e.oppTotal - minT) / span );
  const useArc = haveOppData;
  const y=(e)=> useArc ? yHard(e) : yByRank(e.rank);

  const midY = padT + plotH/2;
  const logos=entries.map(e=>{
    const cx=x(e.rank), cy=y(e);
    const oppNote = e.oppTotal!=null ? ` · opp win total ${e.oppTotal.toFixed(1)}${e.oppGames<17?` (${e.oppGames} tracked)`:''}` : '';
    return `<image href="${NFL_LOGO(e.code)}" x="${cx-13}" y="${cy-13}" width="26" height="26"
        class="sr-sos-dot" onclick="tcGotoTeamProjections('${e.code}')">
      <title>${e.name||e.code} — SOS ${ordinal(e.rank)}, Vegas win total ${e.win_total}${oppNote} · tap for their projections</title></image>
      <text x="${cx}" y="${cy+22}" class="sos-rank-lbl" text-anchor="middle">${e.rank}</text>`;
  }).join('');
  const subline = useArc
    ? `Height = sum of opponents' Vegas win totals · easier slate (top) → harder slate (bottom)`
    : (_sosSchedLoading ? `Loading opponent schedules…` : `Based on Vegas Forecasted Win Totals · easiest (1) → hardest (${n})`);
  const chart=`<svg viewBox="0 0 ${W} ${H}" class="sos-chart" preserveAspectRatio="xMidYMid meet">
    <rect x="${padL}" y="${padT}" width="${plotW}" height="${midY-padT}" class="sos-band-easy"/>
    <rect x="${padL}" y="${midY}" width="${plotW}" height="${padT+plotH-midY}" class="sos-band-hard"/>
    <line x1="${padL}" y1="${midY}" x2="${padL+plotW}" y2="${midY}" class="sos-midline"/>
    <text x="${padL+plotW-4}" y="${midY-6}" class="sos-band-lbl" text-anchor="end">EASIER SLATE ▲</text>
    <text x="${padL+plotW-4}" y="${midY+16}" class="sos-band-lbl" text-anchor="end">HARDER SLATE ▼</text>
    <text x="${padL}" y="34" class="sos-title">${PROJ_SEASON} NFL Strength of Schedule</text>
    <text x="${padL}" y="48" class="sos-sub">${subline}</text>
    ${logos}
  </svg>`;
  // Power Score, tracked as the season goes: rank over the league-wide week range, with the
  // week-by-week trajectory (season to date after each week) as a sparkline. It reads
  // offense AND defense, so it lives here rather than under either category.
  const pwSeason=String(advTeamSeason());
  const [pwLo,pwHi]=(typeof _advGetWeekRange==='function')?_advGetWeekRange(ADV_LEAGUE_RANGE_KEY):[1,18];
  const pwPicks=(typeof _advWeekPicks==='function')?_advWeekPicks(ADV_LEAGUE_RANGE_KEY):null;
  const power=(typeof advPowerTable==='function')?advPowerTable(pwSeason, pwLo, pwHi, pwPicks):null;
  const traj=(power && typeof advPowerTrajectory==='function')?advPowerTrajectory(pwSeason, pwLo, pwHi, pwPicks):null;
  if(power) entries.forEach(e=>{ const r=power.rows.find(x=>x.team===e.code); e.power=r||null; e.powerRank=r?r.leagueRank:null; });
  // Table beneath
  let sortDir=sharpSortDir;
  // the Power Score page lists by power score: its table has no schedule column to sort on
  const onPower=_sosChartTab==='power' && !!(power && traj);
  const sortCol=onPower ? 'power' : (sharpSortCol||'rank');
  const rows=entries.slice().sort((a,b)=>{
    let av,bv;
    if(sortCol==='win_total'){ av=a.win_total; bv=b.win_total; }
    else if(sortCol==='opp'){ av=a.oppTotal; bv=b.oppTotal; }
    else if(sortCol==='power'){ av=a.powerRank; bv=b.powerRank; }
    else { av=a.rank; bv=b.rank; }
    if(av==null&&bv==null)return 0; if(av==null)return 1; if(bv==null)return -1;
    return (av-bv)*sortDir;
  });
  const th=(col,label)=>{
    const active=sortCol===col; const arrow=active?(sortDir>0?' ▲':' ▼'):'';
    return `<th class="sr-th ${active?'active':''}" onclick="sortSOSBy('${col}')">${label}${arrow}</th>`;
  };
  const powerCell=(e)=>{
    if(!power) return '';
    if(!e.power) return `<td class="sr-td"><span class="sr-td-val">—</span></td>`;
    const p=e.power;
    const tip=`Power Score ${ordinal(p.leagueRank)} of ${power.size} · avg rank ${p.avg.toFixed(2)} over wk ${power.lo}–${Math.min(power.hi, power.weeks[power.weeks.length-1])}\n`
      + p.parts.map(x=>`${x.label}: ${x.key.startsWith('points')?x.value.toFixed(1):x.value.toFixed(3)} · #${x.rank}`).join('\n')
      + (power.actualPoints?'':'\n(points from drive expected points — sidecar predates the scoreboard columns)');
    const tr=(traj && traj[e.code] && traj[e.code].length>1 && typeof advSparkSvg==='function')
      ? `<span class="sr-td-spark">${advSparkSvg(traj[e.code].map(t=>({y:'wk '+t.week, v:t.avg, r:t.rank})), false, null)}</span>` : '';
    return `<td class="sr-td ${sharpRankClass(p.leagueRank)}" title="${escAttr(tip)}"><span class="sr-td-val">${ordinal(p.leagueRank)}</span><span class="sr-td-rank">${p.avg.toFixed(1)}</span>${tr}</td>`;
  };
  const body=(sosCols)=>rows.map(e=>`<tr class="${power?'pw-row':''} ${power&&_sosPowerFocus===e.code?'pw-row-focus':''}"${power?` onclick="sosPowerFocus('${e.code}')" title="Follow ${escAttr(teamDisplayName(e.code))} on the Power Score chart"`:''}>
    <td class="sr-td-team"><span class="sr-td-team-inner sr-team-jump" onclick="event.stopPropagation();tcGotoTeamProjections('${e.code}')" title="Open ${teamDisplayName(e.code)}'s projections"><img src="${NFL_LOGO(e.code)}" class="sr-logo" onerror="this.style.display='none'">${teamDisplayName(e.code)}</span></td>
    ${powerCell(e)}
    ${sosCols?`<td class="sr-td ${sharpRankClass(e.rank)}"><span class="sr-td-val">${ordinal(e.rank)}</span></td>
    <td class="sr-td"><span class="sr-td-val">${e.oppTotal!=null?e.oppTotal.toFixed(1):'—'}</span></td>
    <td class="sr-td"><span class="sr-td-val">${e.win_total!=null?e.win_total:'—'}</span></td>`:''}
  </tr>`).join('');
  const powerTh = power ? th('power', `${pwSeason} POWER SCORE`) : '';
  const powerNote = power ? `<div class="la-note la-note-min">Power Score: average league rank of offensive pass and run EPA/play, defensive pass and run EPA/play allowed, points scored and points allowed${power.actualPoints?'':' (drive expected points until the sidecar refreshes)'} · weeks ${power.lo}–${Math.min(power.hi, power.weeks[power.weeks.length-1])} · the sparkline is the rank after each week · the small number is the average rank</div>` : '';
  // Two charts share the page: the SOS arc and the Power Score bump chart, as tabs.
  const powerChart=(power && traj) ? renderPowerTrendChart(power, traj) : '';
  // ...and the playoff picture (76b-nfl-playoffs.js), which needs only the season's results.
  const poOn=(typeof renderNflPlayoffPicture==='function');
  const doOn=(typeof renderNflDraftOrder==='function');
  const pbOn=(typeof renderProspectPage==='function');
  const btOn=(typeof renderBetrayalIndex==='function');
  const tabNow=(_sosChartTab==='power' && powerChart) ? 'power' : (_sosChartTab==='betrayal' && btOn) ? 'betrayal' : (_sosChartTab==='playoffs' && poOn) ? 'playoffs' : (_sosChartTab==='draft' && doOn) ? 'draft' : (_sosChartTab==='prospects' && pbOn) ? 'prospects' : 'sos';
  const chartCard = tabNow==='power' ? powerChart : tabNow==='betrayal' ? renderBetrayalIndex(pwSeason) : tabNow==='playoffs' ? renderNflPlayoffPicture(pwSeason) : tabNow==='draft' ? renderNflDraftOrder(pwSeason) : tabNow==='prospects' ? renderProspectPage(pwSeason) : `<div class="card sos-card">${chart}</div>`;
  // The schedule table belongs to the Schedule page. The Power Score page keeps the team list it
  // is driven from (a row picks the team the chart follows), without the schedule columns; the
  // bracket, the draft order and the prospect board stand alone.
  if(tabNow!=='sos' && tabNow!=='power') return chartCard;
  const sosCols = tabNow==='sos';
  return `${chartCard}
    <div class="card sr-table-wrap" style="padding:0;overflow-x:auto;margin-top:12px">
      <table class="sr-league-table ${sosCols?'sos-table':'pw-table'}"><thead><tr>
        <th class="sr-th-team">TEAM</th>${powerTh}${sosCols?th('rank',PROJ_SEASON+' SOS RANK')+th('opp','OPP WIN TOTAL')+th('win_total','VEGAS WIN TOTAL'):''}
      </tr></thead><tbody>${body(sosCols)}</tbody></table>
    </div>${powerNote}`;
}
// ── Power Score through the season: a bump chart ─────────────────────────────
// One line per team in the team's colour, a numbered circle at every week (the league rank
// after that week, season to date), the team's name at the end of its line. Tap a line, a
// name, or a row of the table below to follow one team — it comes forward, the rest fade.
// The SVG is drawn at a fixed size (a column per week, a row per rank): on a desktop it
// scales to the card, on a phone it keeps its size inside a scrolling frame so 32 teams
// over 18 weeks stay legible.
var _sosPowerFocus = null, _sosChartTab = 'sos';
function sosChartTab(t){ _sosChartTab = SOS_CHART_TABS.includes(t) ? t : 'sos'; renderSharpLeague(); }
// Straight to the league's Power Score through the season, this team's line lit — from the
// badge on a team page, instead of Team → Adv Metrics → League → SOS → Power Score.
function sosOpenPower(team){
  _sosPowerFocus = team ? String(team).toUpperCase() : null;
  _sosChartTab = 'power';
  return showSharpLeague('sos');
}
function sosPowerFocus(code){
  _sosPowerFocus = (_sosPowerFocus===code) ? null : code;
  if(_sosPowerFocus) _sosChartTab='power';
  if(typeof tcPreserveViewScroll==='function') tcPreserveViewScroll(()=>renderSharpLeague(), ['.sr-table-wrap','.pw-scroll']);
  else renderSharpLeague();
}
// Line colours: the team's primary, except where that is near-black on this background —
// those take the team's bright secondary.
const PW_TEAM_COLORS = { CHI:'#C83803', CLE:'#FF3C00', HOU:'#A71930', LV:'#A5ACAF', NE:'#C60C30', SEA:'#69BE28',
  TEN:'#4B92DB', GB:'#FFB612', IND:'#3B7DD8', NYG:'#3F6BD4', WAS:'#B0413E', BAL:'#7B5CD6', LAR:'#FFA300', CIN:'#F26522', PHI:'#2E8B8B', DAL:'#3F6BD4' };
function pwTeamColor(t){ return PW_TEAM_COLORS[t] || (typeof teamColor==='function' ? teamColor(t) : '#888'); }
function renderPowerTrendChart(power, traj){
  const weeks=power.weeks.slice(); if(!weeks.length) return '';
  const teams=Object.keys(traj).filter(t=>traj[t] && traj[t].length);
  if(!teams.length) return '';
  // Nodes are pills wide enough for "32nd"; a column per week, a row per rank.
  const n=Math.max(power.size, 2), pw=34, ph=20;
  const colW=weeks.length>1 ? 74 : 0, rowH=30, padL=24, padR=54, padT=58, padB=22, logo=20;
  const W=padL+padR+pw+colW*Math.max(0,weeks.length-1), H=padT+padB+rowH*(n-1);
  const x=(w)=>{ const i=Math.max(0, weeks.indexOf(w)); return padL+pw/2+colW*i; };
  const y=(rank)=> padT + rowH*(rank-1);
  const focus=_sosPowerFocus && traj[_sosPowerFocus] ? _sosPowerFocus : null;
  const team=(t)=>{
    const pts=traj[t], c=pwTeamColor(t), hi=focus===t, dim=focus && !hi;
    const d=pts.map((p,i)=>`${i?'L':'M'}${x(p.week)},${y(p.rank)}`).join(' ');
    const tip=`${teamDisplayName(t)} — rank after each week: `+pts.map(p=>`wk ${p.week} ${ordinal(p.rank)}`).join(' · ');
    const dots=pts.map(p=>`<g><rect x="${x(p.week)-pw/2}" y="${y(p.rank)-ph/2}" width="${pw}" height="${ph}" rx="${ph/2}" class="pw-node"/><text x="${x(p.week)}" y="${y(p.rank)+3.6}" class="pw-num" text-anchor="middle">${ordinal(p.rank)}</text></g>`).join('');
    const last=pts[pts.length-1];
    return `<g class="pw-team${hi?' pw-focus':''}${dim?' pw-dim':''}" style="--pw-c:${c}" onclick="sosPowerFocus('${t}')"><title>${escAttr(tip)}</title>
      <path d="${d}" class="pw-line"/>${dots}
      <image href="${NFL_LOGO(t)}" x="${x(last.week)+pw/2+6}" y="${y(last.rank)-logo/2}" width="${logo}" height="${logo}" class="pw-logo"/></g>`;
  };
  // Focused team drawn last so it sits on top.
  const order=teams.filter(t=>t!==focus).concat(focus?[focus]:[]);
  const lines=order.map(team).join('');
  const xlbl=weeks.map(w=>`<text x="${x(w)}" y="${padT-18}" class="pw-xlbl" text-anchor="middle">${w}</text>`).join('');
  const lo=power.weeks[0], hi=power.weeks[power.weeks.length-1];
  const picksTxt = (power.weeks.length>1 && power.weeks.some((w,i)=>i>0 && w!==power.weeks[i-1]+1)) ? `weeks ${power.weeks.join(', ')} only (picked above)` : '';
  const windowTxt = picksTxt || ((power.lo>1 || power.hi<18) ? `weeks ${lo}–${hi} only (the week range above)` : `weeks ${lo}–${hi}`);
  const caption = focus ? (()=>{ const p=traj[focus]; const a=p[0].rank, b=p[p.length-1].rank, d=a-b;
      return `${teamDisplayName(focus)}: ${ordinal(b)} now${p.length>1?` · ${d>0?`up ${d}`:d<0?`down ${-d}`:'unchanged'} since week ${p[0].week}`:''} · tap again to release`; })()
    : 'tap a line, a logo, or a row below to follow one team';
  return `<div class="card sos-card pw-card">
    <div class="pw-head"><span class="sos-title-h">${power.season} Power Score through the season</span><span class="pw-sub">league rank after each week within ${escHtml(windowTxt)} · 1st = best · ${escHtml(caption)}</span></div>
    <div class="pw-scroll"><svg viewBox="0 0 ${W} ${H}" class="pw-chart" style="--pw-w:${W}px;--pw-h:${H}px" preserveAspectRatio="xMinYMin meet">
      <text x="${padL}" y="${padT-34}" class="pw-xhead">week</text>${xlbl}${lines}
    </svg></div>
  </div>`;
}
function sortSOSBy(col){
  if(sharpSortCol===col){ sharpSortDir*=-1; } else { sharpSortCol=col; sharpSortDir=1; }
  if(typeof tcPreserveViewScroll==='function') tcPreserveViewScroll(()=>renderSharpLeague(), ['.sr-table-wrap']);
  else renderSharpLeague();
}



// ─────────────────────────────────────────────────────────────────────────────
// Per-team schedule strip (Advanced tab → SOS block)
// Week-by-week opponents with their Vegas win totals, colored by difficulty. Collapsed it
// is a single rail of logos; tapping the block expands it into a bar chart (bar height =
// the opponent's win total), the same read Warren Sharp's SOS graphic gives.
// Schedule comes from the runtime nflverse games.csv map that already backs the slider
// opponent rails; win totals come from SOS[code].win_total.
// ─────────────────────────────────────────────────────────────────────────────
var _sosStripSchedTried = false;
// Jump to a team but KEEP the current view: clicking the Ravens on the Bengals' passing
// page lands on the Ravens' passing page. League-wide surfaces fall back to projections.
function tcGotoTeamSameView(code){
  const t=String(code||'').toUpperCase();
  if(!t || typeof selectTeam!=='function') return;
  const teamViews=['Passing','Receiving','Rushing','Advanced','Additions'];
  if(typeof currentPhase!=='undefined' && teamViews.includes(currentPhase)){
    try{ selectTeam(t); }catch(e){}
    return;
  }
  tcGotoTeamProjections(t);
}
// Jump straight to a team's projections page from any logo in the app.
function tcGotoTeamProjections(code){
  const t=String(code||'').toUpperCase();
  if(!t || typeof selectTeam!=='function') return;
  try{
    if(typeof currentPhase!=='undefined' && currentPhase==='League' && typeof leaveLeagueAnalyzer==='function') leaveLeagueAnalyzer();
    // League-wide views aren't team-scoped, so land on the team's main projections tab.
    if(typeof currentPhase!=='undefined' && (currentPhase==='AdvancedLeague'||currentPhase==='League'||
       (currentPhase==='Rankings' && typeof rankScope!=='undefined' && rankScope==='all'))) currentPhase='Passing';
    selectTeam(t);
  }catch(e){}
}
// Difficulty bucket for an opponent's win total (Vegas). Mirrors the Sharp read:
// sub-7-win opponents are green, 9.5+ are red, the middle is neutral.
function sosDiffCls(wt){
  if(wt==null || !Number.isFinite(+wt)) return 'sos-na';
  const v=+wt;
  if(v < 7) return 'sos-easy';
  if(v >= 9.5) return 'sos-hard';
  return 'sos-mid';
}
function renderTeamScheduleStrip(team){
  const tm=String(team||'').toUpperCase();
  const season=String(PROJ_SEASON);
  const byWeek=(typeof weekOpponentMap==='function') ? weekOpponentMap(tm, season) : null;
  if(!byWeek){
    // Not fetched yet — kick the shared schedule load once and repaint when it lands.
    if(!_sosStripSchedTried && typeof ensureWeeklyOppSchedule==='function'){
      _sosStripSchedTried = true;
      ensureWeeklyOppSchedule(season).then(ok=>{
        // The rail now rides every team view, so repaint whichever one is showing.
        if(ok && typeof renderContent==='function'
           && ['Passing','Receiving','Rushing','Advanced'].includes(currentPhase)) renderContent();
        if(!ok) _sosStripSchedTried = false;   // transient failure — allow a later retry
      }).catch(()=>{ _sosStripSchedTried = false; });
    }
    return '';
  }
  const wt=(code)=>{ const s=(typeof SOS!=='undefined' && SOS) ? SOS[code] : null; return (s && s.win_total!=null) ? +s.win_total : null; };
  const WEEKS=18;
  const cells=[];
  for(let w=1; w<=WEEKS; w++){
    const g=byWeek[w] || byWeek[String(w)];
    if(!g || !g.opp){ cells.push({w, bye:true}); continue; }
    const opp=String(g.opp).toUpperCase();
    cells.push({w, opp, home:!!g.home, wt:wt(opp), cls:sosDiffCls(wt(opp))});
  }
  const played=cells.filter(c=>!c.bye && c.wt!=null);
  if(!played.length) return '';
  // Bar geometry: a fixed 3–13 win domain keeps every team's chart directly comparable.
  const LO=3, HI=13;
  const pct=(v)=> Math.max(4, Math.min(100, ((v-LO)/(HI-LO))*100));
  const logo=(c)=>`<img src="${NFL_LOGO(c.opp)}" class="sos-wk-logo" alt="${c.opp}" loading="lazy" decoding="async" onerror="this.style.display='none'">`;
  const railCell=(c)=> c.bye
    ? `<div class="sos-wk sos-wk-bye" title="Week ${c.w} — bye"><span class="sos-wk-num">${c.w}</span><span class="sos-wk-bye-lbl">BYE</span></div>`
    : `<div class="sos-wk ${c.cls}" title="Week ${c.w} · ${c.home?'vs':'@'} ${c.opp}${c.wt!=null?` · Vegas win total ${c.wt}`:''} — tap to open ${c.opp} here"
         onclick="event.stopPropagation();tcGotoTeamSameView('${c.opp}')">
        <span class="sos-wk-num">${c.w}</span>${logo(c)}
        <span class="sos-wk-ha">${c.home?'vs':'@'}</span>
        <span class="sos-wk-wt">${c.wt!=null?c.wt:'—'}</span></div>`;
  const avg=(played.reduce((s,c)=>s+c.wt,0)/played.length);
  const infoBtn=(typeof tcInfoBtn==='function')?tcInfoBtn('sos','About this schedule strip'):'';
  return `<div class="sos-sched">
    <div class="sos-sched-rail">${cells.map(railCell).join('')}${infoBtn?`<div class="sos-wk sos-wk-info">${infoBtn}</div>`:''}</div>
  </div>`;
}
if(typeof TC_INFO_BOOK!=='undefined'){
  TC_INFO_BOOK.advleague={title:'League-wide advanced stats', body:()=>`
    All 32 teams, <b>${advTeamSeason()} season</b>, computed from nflverse play-by-play (nflfastR).
    Each cell shows the stat value with its league rank; cell color is the quartile —
    <b style="color:#00d4aa">green</b> best through <b style="color:#ff6b6b">red</b> worst.
    Click any column header to sort (best→worst, click again to flip).
    The SOS view ranks schedules by the <b>sum of each team's opponents' Vegas win totals</b> —
    rank 1 is the easiest slate, 32 the hardest. Its <b>Power Score</b> column is the average
    league rank of six things — offensive pass and run EPA/play, defensive pass and run EPA/play
    allowed, points scored, points allowed — over the selected weeks, with the rank after each
    week as a sparkline. It reads both sides of the ball, so it sits here rather than under
    Offense or Defense.`};
  TC_INFO_BOOK.sos={title:'Schedule & strength of schedule', body:()=>`
    The <b>${PROJ_SEASON}</b> week-by-week slate. Each cell is one opponent, colored by their
    Vegas win total: <b style="color:#00d4aa">green</b> under 7 wins (softer matchup),
    neutral 7–9.5, <b style="color:#ff6b6b">red</b> 9.5+ (tougher). Tap any opponent to open
    that team in the view you're already on. Schedule from nflverse; win totals from the
    Vegas markets — context for your projections, never a projection itself.`};
}
