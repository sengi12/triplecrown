// ─────────────────────────────────────────────────────────────────────────────
// Rankings
// ─────────────────────────────────────────────────────────────────────────────
// Fantasy points for one player under the CURRENT scoring settings.
//   p  = a player row from buildPlayerList() — carries pos + raw stat totals
//   sc = the live scoringSettings object (the scoring panel writes straight into it)
//   f  = the running points total
// `*_yardage` fields are yards-PER-POINT (25 = 1pt per 25 yds), which is why they divide.
function calcFpts(p){
  if(scoringSettings.baflMode) return calcBaflCat(p);
  const sc=scoringSettings;let f=0;
  f+=(p.passing_yards||0)/sc.passing_yards_yardage*sc.passing_yards_points;
  f+=(p.passing_tds||0)*sc.passing_touchdowns;
  f+=(p.interceptions_thrown||0)*sc.interceptions_thrown;
  f+=(p.passing_attempts||0)*sc.passing_attempts;
  f+=(p.passing_completions||0)*sc.passing_completions;
  f+=(p.receiving_yards||0)/sc.receiving_yards_yardage*sc.receiving_yards_points;
  f+=(p.receiving_tds||0)*sc.receiving_touchdowns;
  // Receptions, plus the TE-premium bonus for tight ends only. Because VOR baselines derive
  // from these fpts, TEP cascades correctly: TEs score more -> they win more FLEX slots in
  // leagueStarterCounts() -> the TE replacement level rises -> TE VOR reshapes on its own.
  f+=(p.receptions||0)*(sc.receptions + (p.pos==='TE' ? (sc.receptions_te_bonus||0) : 0));
  f+=(p.rushing_yards||0)/sc.rushing_yards_yardage*sc.rushing_yards_points;
  f+=(p.rushing_tds||0)*sc.rushing_touchdowns;
  f+=(p.rushing_attempts||0)*sc.rushing_attempts;
  f+=(p.fumbles_lost||0)*sc.fumbles_lost;
  // Two-point conversions of every kind, summed into one count by whoever built the row
  // (buildSeedEntry, ldPoints, the week-hub scorers). Projections never carry one.
  f+=(p.two_point_conversions||0)*(sc.two_point_conversions||0);
  f+=(p.fumbles||0)*(sc.fumbles||0);
  return f;
}
// BAFL Mode: matchups are best-3-of-5 CATEGORIES (pass yds −20/INT · rush yds · rec yds ·
// all TDs · kicking), so a player's worth is his push on the category scoreboard, not points.
// Each stat is scaled by its category's season-level variability (weekly team-category SD
// × 17: pass 1547, rush 833, rec 1343, TD 29.75 — from the BAFL room simulations,
// 2026-09-08), so one "unit" moves every category's win odds about equally; ×60 only to
// land in a familiar fantasy-points range. Receptions are worth 0 here — BAFL has no
// catches category — and a rushing QB is a three-category player, which this makes visible.
// VOR/VONA/tracker all read these fpts, so the whole advisory inherits the category lens.
function calcBaflCat(p){
  const pass=(p.passing_yards||0) - 20*(p.interceptions_thrown||0);
  const lev = pass/1547
            + (p.rushing_yards||0)/833
            + (p.receiving_yards||0)/1343
            + ((p.passing_tds||0)+(p.rushing_tds||0)+(p.receiving_tds||0))/29.75;
  return lev*60;
}
// ── FantasyPros ECR lookup (replaces ADP) ──
// Normalize a name to match the ECR keys built by build_seed.py.
function ecrNormName(s){
  return (s||'').toLowerCase().replace(/[.'’\-]/g,'').replace(/\s+/g,' ').trim().replace(/\s(jr|sr|ii|iii|iv|v)$/,'');   // = normName
}
// Which ECR table to read for the current format. Superflex uses the half-PPR superflex
// page by default; dynasty/std/ppr/half each have their own.
function ecrTableFor(fmt){
  if(fmt==='dynasty_superflex') return ECR.dynasty_superflex || ECR.dynasty || ECR.superflex || {};
  if(fmt==='superflex') return ECR.superflex || ECR.superflex_ppr || {};
  if(fmt==='dynasty')   return ECR.dynasty || {};
  if(fmt==='std')       return ECR.std || {};
  if(fmt==='ppr')       return ECR.ppr || {};
  return ECR.half_ppr || {};  // half_ppr default
}
// ── Namesakes ────────────────────────────────────────────────────────────────
// The ECR, contract and KTC tables are keyed by a NAME, and two players can share one: the
// receiver Antonio Williams (WAS) and a free-agent running back, the running back Michael
// Carter and the cornerback Michael Carter II (the suffix is stripped from the key), the
// tackle Byron Murphy II and the cornerback Byron Murphy. Each entry carries the position of
// the man it was written for, so a lookup can tell when it has reached the other one.
//
// Positions are compared by FAMILY, not label: sources disagree on hybrids (a tight end
// listed as a receiver, a fullback as a running back, an edge rusher as a linebacker), and
// those are the same person. A different family is a different person.
const NAME_POS_FAMILY = {
  QB:'skill', RB:'skill', FB:'skill', HB:'skill', WR:'skill', TE:'skill',
  LT:'line', RT:'line', T:'line', OT:'line', G:'line', LG:'line', RG:'line', OG:'line', C:'line', OL:'line', IOL:'line',
  EDGE:'front', IDL:'front', DE:'front', DT:'front', NT:'front', DL:'front', LB:'front', OLB:'front', ILB:'front', MLB:'front',
  CB:'back', S:'back', FS:'back', SS:'back', DB:'back',
  K:'spec', P:'spec', LS:'spec',
};
// Could these two position labels be one player? Unknown or missing labels never rule it out.
function nameSamePosFamily(a, b){
  const fa=NAME_POS_FAMILY[String(a||'').toUpperCase()], fb=NAME_POS_FAMILY[String(b||'').toUpperCase()];
  return !fa || !fb || fa===fb;
}
// Look up a player's ECR entry for the active format. Returns {rank_ecr, tier, age} or null.
// The entry names its own position and team. A different position on a different team is a
// namesake: the receiver must not wear the running back's rank. (A different position on
// the SAME team is one man two sources label differently — Connor Heyward, RB here, TE there.)
function ecrEntry(p){
  const tbl=ecrTableFor(rankFormat);
  const e=tbl[ecrNormName(p.name)] || null;
  if(e && e.pos && p.pos && String(e.pos).toUpperCase()!==String(p.pos).toUpperCase()
     && !(e.team && p.team && String(e.team).toUpperCase()===String(p.team).toUpperCase())) return null;
  return e;
}
function ecrFor(p){
  const e=ecrEntry(p);
  if(!(e&&e.rank_ecr!=null)) return null;
  const v = Number(e.rank_ecr);
  return Number.isFinite(v) && v>0 ? v : null;
}
function ecrTierFor(p){
  const e=ecrEntry(p);
  if(!(e&&e.tier!=null)) return null;
  const v = Number(e.tier);
  return Number.isFinite(v) && v>0 ? v : null;
}
function hasECR(){ const t=ecrTableFor(rankFormat); return t && Object.keys(t).length>0; }

// ── SumerSports advanced stats (rankings "Advanced" toggle) ──────────────────
// Reference-season only: available whenever the rankings page views a completed season the
// nflverse seed carries (every entry in `history_seasons`). Never on
// the projection season. Already fully per-season: switch the season tabs and Adv. Metrics
// follows automatically — there is no allowlist to maintain.
// The data is fully data-driven: each position table carries its own ordered `columns` +
// `pct_cols`, so the app renders whatever the seed provides (and future refinements slot in).
function sumerSeasonKey(){
  // activeSeason is 'proj' or a year string; return the year only when we have adv data for it.
  const D=advSumerData();
  if(activeSeason!=='proj') return (D && D[activeSeason]) ? String(activeSeason) : null;
  // Projection view during the season: advanced metrics are this season's, to date (the
  // live sidecar merges the current year's player tables).
  if(typeof tcIsLiveSeason==='function' && typeof TC_SEASON!=='undefined'){
    const yr=String(TC_SEASON.year);
    if(tcIsLiveSeason(yr) && D && D[yr]) return yr;
  }
  return null;
}
function sumerAvailable(){ return !!sumerSeasonKey(); }
// Columns that are percentages in the nflverse player tables (for correct formatting).
function _nflversePct(cols){
  const pct=['Scramble %','Sack %','Success %','Comp %','TFL %','Explosive %','First Down %','Catch %','Target Share'];
  return cols.filter(c=>pct.includes(c));
}
// The advanced player-stats map {season:{pos:{columns,players,pct_cols,refinements}}}.
// SumerSports was retired as a source — these are now always computed from nflverse play-by-play,
// carrying each position's situational `refinements` (with per-refinement pct_cols) through.
// Memoized by NFLVERSE identity: the adapted structure is built ONCE (not per player row per
// render), so the rankings "Adv. Metrics" view has no per-render rebuild latency. The cache
// auto-invalidates when a new seed reassigns NFLVERSE (object identity changes).
let _advSumerCache=null, _advSumerCacheSrc=null;
function advSumerData(){
  if(_advSumerCacheSrc===NFLVERSE) return _advSumerCache||{};
  _advSumerCacheSrc = NFLVERSE;
  if(!NFLVERSE){ _advSumerCache={}; return _advSumerCache; }
  const out={};
  for(const s in NFLVERSE){
    const pl=(NFLVERSE[s]&&NFLVERSE[s].players)||{};
    const tbl={};
    ['QB','RB','WR','TE'].forEach(pos=>{
      const t=pl[pos];
      if(!(t&&t.columns)) return;
      const entry={columns:t.columns, players:t.players, pct_cols:_nflversePct(t.columns)};
      // in-season routes are an estimate (no charted routes until the season is over): keep the
      // seed's flag, or the ≈ marker never shows on the rankings page
      if(t.routes_estimated) entry.routes_estimated=true;
      if(t.routes_calibrated) entry.routes_calibrated=t.routes_calibrated;
      if(t.refinements){
        entry.refinements={};
        for(const r in t.refinements){
          const rt=t.refinements[r];
          entry.refinements[r]={columns:rt.columns||t.columns, players:rt.players,
                                pct_cols:_nflversePct(rt.columns||t.columns)};
        }
      }
      tbl[pos]=entry;
    });
    if(Object.keys(tbl).length) out[s]=tbl;
  }
  _advSumerCache=out;
  return out;
}
// Ordered list + display labels for the "Situational" refinement dropdown (SumerSports splits).
// Order is the sequence shown in the dropdown; only the refinements a position actually tracks
// (present in its baked `refinements` map) are offered.
const SUMER_REFINE_ORDER = ["when_leading","when_trailing","red_zone","non_garbage_time",
  "1st_down","2nd_down","3rd_down","4th_down",
  "late_down","early_downs","play_action","pure_dropback","vs_man","vs_zone","blitzed","pressured",
  "zone-concepts","duo-concepts","gap-concepts",
  "light_box","7_box","stacked_box",
  "under-7-box-defenders","7-box-defenders","8-plus-box-defenders"];
const SUMER_REFINE_LABELS = {
  when_leading:"When Leading", when_trailing:"When Trailing", red_zone:"Red Zone",
  non_garbage_time:"Non-Garbage Time", late_down:"Late Downs", early_downs:"Early Downs",
  "1st_down":"1st Down", "2nd_down":"2nd Down", "3rd_down":"3rd Down", "4th_down":"4th Down",
  play_action:"Play Action", pure_dropback:"Pure Dropback", vs_man:"vs. Man",
  vs_zone:"vs. Zone", blitzed:"When Blitzed", pressured:"When Pressured",
  "zone-concepts":"Zone Concepts", "duo-concepts":"Duo Concepts", "gap-concepts":"Gap Concepts",
  light_box:"Light Box (<7)", "7_box":"7-Man Box", stacked_box:"Stacked Box (8+)",
  "under-7-box-defenders":"Light Box (<7)", "7-box-defenders":"7-Man Box", "8-plus-box-defenders":"Stacked Box (8+)",
};
// The situational refinements available for the current position filter. Single position → its
// own baked refinements; ALL/FLEX → the refinements COMMON to every position in view (so a split
// the dropdown offers is guaranteed to exist for each row's position). Ordered per SUMER_REFINE_ORDER.
function sumerRefinementsForFilter(){
  const k=sumerSeasonKey(); if(!k) return [];
  const s=advSumerData()[k]; const pos=rankPosFilter;
  const refsOf=(pp)=> (s[pp] && s[pp].refinements) ? Object.keys(s[pp].refinements) : [];
  let avail;
  if(pos==='QB'||pos==='RB'||pos==='WR'||pos==='TE'){
    avail=new Set(refsOf(pos));
  } else {
    const posList=(pos==='FLEX')?['RB','WR','TE']:['QB','RB','WR','TE'];
    const lists=posList.map(refsOf).filter(l=>l.length);
    if(!lists.length) return [];
    let common=lists[0].slice();
    for(let i=1;i<lists.length;i++) common=common.filter(x=>lists[i].includes(x));
    avail=new Set(common);
  }
  return SUMER_REFINE_ORDER.filter(r=>avail.has(r));
}
function sumerTableFor(pos){
  const k=sumerSeasonKey(); if(!k) return null;
  const s=advSumerData()[k]; const base=(s && s[pos]) ? s[pos] : null;
  if(!base) return null;
  // Situational view: swap in the selected refinement's table (its own columns/pct/players),
  // falling back to the base table when this position doesn't track the chosen split.
  if(sumerRefinement && base.refinements && base.refinements[sumerRefinement]){
    const r=base.refinements[sumerRefinement];
    return {columns:r.columns||base.columns, pct_cols:r.pct_cols||base.pct_cols,
            players:r.players, refinements:base.refinements,
            routes_estimated:base.routes_estimated, routes_calibrated:base.routes_calibrated};
  }
  return base;
}
// A player's Sumer row for the active reference season (matched by normalized name), or null.
function sumerEntry(p){
  const t=sumerTableFor(p.pos); if(!t) return null;
  return t.players[ecrNormName(p.name)] || null;
}
// The ordered stat columns to show for the current position filter. A specific position uses
// that position's columns; ALL/FLEX use the labels COMMON to every available position table
// (so mixed-position rows never render blank columns for a stat a position doesn't track).
function sumerColumnsForFilter(){
  const k=sumerSeasonKey(); if(!k) return null;
  const pos=rankPosFilter;
  if(pos==='QB'||pos==='RB'||pos==='WR'||pos==='TE'){
    const t=sumerTableFor(pos); return t ? {cols:t.columns.slice(), pct:new Set(t.pct_cols||[]), single:pos, est:_sumerEstCols([t])} : null;
  }
  // ALL / FLEX → intersection of columns across the positions in view (FLEX excludes QB).
  const posList = (pos==='FLEX') ? ['RB','WR','TE'] : ['QB','RB','WR','TE'];
  const tables = posList.map(pp=>sumerTableFor(pp)).filter(Boolean);
  if(!tables.length) return null;
  let common = tables[0].columns.slice();
  const pct = new Set();
  tables.forEach(t=>{ common = common.filter(c=>t.columns.includes(c)); (t.pct_cols||[]).forEach(c=>pct.add(c)); });
  if(!common.length) return null;
  return {cols:common, pct, single:null, est:_sumerEstCols(tables)};
}
// In-season, Routes Run (and everything per route) is the snap-count estimate until the
// charted participation file publishes after the post-season — the header says so.
const _SUMER_ROUTE_COLS=['Routes Run','Targets/Route Run','YPRR'];
function _sumerEstCols(tables){
  if(!(tables||[]).some(t=>t && t.routes_estimated)) return null;
  const est=new Set(_SUMER_ROUTE_COLS);
  const cal=(tables||[]).map(t=>t && t.routes_calibrated).find(Boolean);
  est.note = sumerRoutesNote(cal);
  return est;
}
// How the in-season routes number is made, in the words the ≈ popover shows.
function sumerRoutesNote(cal){
  return 'Routes run is not published during the season: the play-by-play that lists who was on the field for each dropback comes out after the playoffs. Until then it is estimated from each player\'s offensive snaps and how often his team dropped back that week'
    + (cal ? `, then corrected for role using the ${cal} season, where the true number is known: a tight end who is rarely thrown to is mostly in to block, a third-down back is mostly out in a route. Tested on a full season it lands within about 5% for wide receivers and 8% for tight ends and backs. `
           : '. It runs high for blocking tight ends. ')
    + 'Targets per route and yards per route are built on it, so they carry the same uncertainty. The estimate is replaced by the charted numbers once they publish.';
}
// Look up one player's value for a Sumer column label (indexes into their position's table),
// so ALL/FLEX views can read a common column from each player's own position row.
function sumerValue(p, label){
  const t=sumerTableFor(p.pos); if(!t) return null;
  const e=t.players[ecrNormName(p.name)]; if(!e) return null;
  const i=t.columns.indexOf(label); if(i<0) return null;
  const v=e.values[i];
  return (v===undefined) ? null : v;
}
// Format a Sumer value for display (numbers keep a sensible precision; % columns get a %).
function fmtSumer(v, isPct){
  if(v==null || v==='') return '—';
  if(typeof v!=='number') return v;
  let s;
  if(Number.isInteger(v)) s=v.toLocaleString();
  else s=(Math.abs(v)<1 && !isPct)? v.toFixed(2) : v.toFixed(1);
  return isPct ? s+'%' : s;
}
// Which minimum-volume bucket a position falls in (WR and TE share the "routes" bucket).
function sumerBucket(pos){ return pos==='QB' ? 'QB' : pos==='RB' ? 'RB' : 'WRTE'; }
// The Sumer column that represents "volume" for a position — the one the minimum filter reads.
// Memoised: the answer depends only on (position, active season table, refinement), yet this
// was called twice per rendered row — ~1,100 times for one Adv. Metrics render — and each call
// copied the column array and ran up to six regexes over it.
// Keyed on the nflverse payload by OBJECT IDENTITY (same trick advSumerData() uses) plus the
// active season and refinement — all three are plain comparisons, no allocation per call.
let _sumerVolColMemo = {ref:undefined, season:undefined, refine:undefined, map:null};
function sumerVolCol(pos){
  const ref    = (typeof NFLVERSE!=='undefined') ? NFLVERSE : null;
  const season = (typeof activeSeason!=='undefined') ? activeSeason : '';
  const refine = (typeof sumerRefinement!=='undefined') ? (sumerRefinement||'') : '';
  const m = _sumerVolColMemo;
  if(m.ref!==ref || m.season!==season || m.refine!==refine || !m.map){
    _sumerVolColMemo = {ref, season, refine, map:new Map()};
  }
  const cache = _sumerVolColMemo.map;
  if(cache.has(pos)) return cache.get(pos);
  const v = _sumerVolColCompute(pos);
  cache.set(pos, v);
  return v;
}
function _sumerVolColCompute(pos){
  const t=sumerTableFor(pos);
  const cols=(t && Array.isArray(t.columns)) ? t.columns.slice() : [];
  const pick=(rx)=>cols.find(c=>rx.test(String(c||'').toLowerCase()) && !/\//.test(String(c||''))) || null;
  const fallback = pos==='QB' ? 'Plays' : (pos==='RB' ? 'Rushes' : 'Routes Run');
  if(!cols.length) return fallback;
  if(pos==='QB'){
    return pick(/\bplays?\b/) || pick(/\bdropbacks?\b/) || pick(/\battempts?\b/) || fallback;
  }
  if(pos==='RB'){
    return pick(/\brush(?:es| attempts?)\b/) || pick(/\bcarries?\b/) || fallback;
  }
  return pick(/\broutes?(?: run)?\b/) || pick(/\btargets?\b/) || fallback;
}

// ── OverTheCap contract lookup (Dynasty tab only: Age / APY / Free-Agency year) ──
// Reuses the same name-normalization as ECR so the keys line up with build_seed.py.
// The entry names the position it was signed at; a contract from another position family
// belongs to a namesake (Michael Carter the running back is not on a cornerback's deal).
function contractFor(name, pos){
  const c = (typeof CONTRACTS!=='undefined' && CONTRACTS) ? CONTRACTS[ecrNormName(name)] : null;
  if(!c) return null;
  return nameSamePosFamily(pos, c.pos) ? c : null;
}
function contractEntry(p){ return contractFor(p.name, p.pos); }

// Rankings age source should match player cards: Sleeper player metadata first.
// Falls back to base-seed age, then contract age if neither is available.
function rankingAgeFromSleeper(p, baseEntry){
  let pid = p && p.player_id ? String(p.player_id) : '';
  if(!pid && typeof resolvePlayerId==='function'){
    pid = resolvePlayerId(p.name, p.pos) || resolvePlayerId(p.name) || '';
  }
  const sp = (pid && typeof sleeperPlayers!=='undefined' && sleeperPlayers)
    ? sleeperPlayers[pid]
    : null;
  if(sp && sp.age!=null && !Number.isNaN(Number(sp.age))) return Number(sp.age);
  if(baseEntry && baseEntry.age!=null && !Number.isNaN(Number(baseEntry.age))) return Number(baseEntry.age);
  const c = contractEntry(p);
  if(c && c.age!=null && !Number.isNaN(Number(c.age))) return Number(c.age);
  return null;
}

function rankingYearsExpFromSleeper(p, baseEntry){
  let pid = p && p.player_id ? String(p.player_id) : '';
  if(!pid && typeof resolvePlayerId==='function'){
    pid = resolvePlayerId(p.name, p.pos) || resolvePlayerId(p.name) || '';
  }
  const sp = (pid && typeof sleeperPlayers!=='undefined' && sleeperPlayers)
    ? sleeperPlayers[pid]
    : null;
  if(sp && sp.years_exp!=null && !Number.isNaN(Number(sp.years_exp))) return (typeof tcYearsExpFor==='function') ? tcYearsExpFor(sp) : Number(sp.years_exp);
  if(baseEntry && baseEntry.years_exp!=null && !Number.isNaN(Number(baseEntry.years_exp))) return Number(baseEntry.years_exp);
  return null;
}

function rankingIsRookieForSeason(p, season){
  if(!p) return false;
  const exp = Number(p.years_exp);
  const hasExp = Number.isFinite(exp) && exp>=0;
  if(String(season||'')==='proj') return hasExp ? exp===0 : !!(p.is_rookie===true);
  const yr = Number(season);
  const cur = Number(PROJ_SEASON);
  if(hasExp && Number.isFinite(yr) && Number.isFinite(cur)) return (cur - exp)===yr;
  return hasExp ? exp===0 : !!(p.is_rookie===true);
}

function hasContracts(){ return CONTRACTS && Object.keys(CONTRACTS).length>0; }
// Format an APY (annual salary in dollars) compactly, e.g. 40250000 → "$40.3M".
function fmtAPY(v){
  if(v==null || isNaN(v)) return '';
  if(v>=1e6) return '$'+(v/1e6).toFixed(1).replace(/\.0$/,'')+'M';
  if(v>=1e3) return '$'+Math.round(v/1e3)+'K';
  return '$'+v;
}
// A compact contract band for the top of a player card, built from the baked OverTheCap data
// (already loaded in CONTRACTS — no network). Shows APY, derived length, total value, guaranteed
// and free-agency year. Returns '' when we have no contract for the player (rendered nowhere).
function contractSummaryHTML(name, pos){
  if(!hasContracts() || !name) return '';
  const c = contractFor(name, pos);
  if(!c || (c.apy==null && c.total==null && c.fa==null)) return '';
  // Every part carries a long and a short form; a narrow phone shows the short ones
  // (5 yrs · $275M total → 5y · $275M, FA 2030 → FA '30) so the band stays one line.
  const two=(l,s)=> l===s ? l : `<span class="ct-l">${l}</span><span class="ct-s">${s}</span>`;
  const parts=[];
  if(c.apy!=null) parts.push(`<span><b>${fmtAPY(c.apy)}</b><span class="muted">/yr</span></span>`);
  const sub=[], subS=[];
  const yrs = (c.total!=null && c.apy>0) ? Math.round(c.total/c.apy) : null;
  if(yrs){ sub.push(`${yrs} yr${yrs===1?'':'s'}`); subS.push(`${yrs}y`); }
  if(c.total!=null){ sub.push(`${fmtAPY(c.total)} total`); subS.push(fmtAPY(c.total)); }
  if(sub.length) parts.push(`<span class="muted pcard-ct-len">${two(sub.join(' · '), subS.join(' · '))}</span>`);
  if(c.gtd!=null) parts.push(`<span class="muted">${fmtAPY(c.gtd)} gtd</span>`);
  if(c.fa!=null) parts.push(`<span class="pcard-ct-fa">FA <b>${two(String(c.fa), "’"+String(c.fa).slice(-2))}</b></span>`);
  // With the year-by-year table baked (the player's OverTheCap page), the band is a tap that
  // opens it: each year's pay and cap hit, the dead money, and the potential out.
  const yrsTbl = (Array.isArray(c.years) && c.years.length) ? c.years : null;
  if(!yrsTbl) return `<div class="pcard-contract"><span class="pcard-contract-lbl">CONTRACT</span>${parts.join('')}</div>`;
  const open = !!(typeof pcardState!=='undefined' && pcardState && pcardState.contractOpen);
  return `<div class="pcard-contract pcard-contract-tap${open?' open':''}" role="button" tabindex="0" aria-expanded="${open}" aria-controls="pcardContractDetail" onclick="pcardContractToggle(event)" onkeydown="if(event.key==='Enter'||event.key===' '){pcardContractToggle(event);}" title="Year by year">
      <span class="pcard-contract-lbl">CONTRACT</span>${parts.join('')}<span class="pcard-ct-chev" aria-hidden="true">▾</span></div>
    <div class="pcard-ct-detail" id="pcardContractDetail"${open?'':' hidden'}>${contractDetailHTML(c)}</div>`;
}
// The columns the builder bakes a contract year in (build_seed.py CONTRACT_YEAR_COLS).
const CONTRACT_YEAR_COLS = ['yr','age','base','pro','opt','roster','gtd','cap','pct','dead','save','void','note'];
function contractYearRows(c){
  return (c.years||[]).map(a=>{ const o={}; CONTRACT_YEAR_COLS.forEach((k,i)=>{ o[k]=a[i]; }); return o; });
}
// The year table: Year · Base · Bonuses (prorated signing + option + roster) · Cap hit · Dead
// cap · Savings. The season in progress is lit; the void years read as such; the potential
// out — the first year from now on where a cut saves cap — sits as a divider before that
// year, with the dead cap it would carry, the way the contract sites mark it.
function contractDetailHTML(c){
  const rows=contractYearRows(c); if(!rows.length) return '';
  const now=(typeof TC_SEASON!=='undefined' && TC_SEASON) ? Number(TC_SEASON.year||0) : 0;
  const m=(v)=> (v==null) ? '<span class="muted">–</span>' : fmtAPY(Math.abs(v));
  const signed=(v)=> (v==null) ? '<span class="muted">–</span>' : (v<0 ? `<span class="ct-neg">(${fmtAPY(-v)})</span>` : fmtAPY(v));
  const outRow=c.out ? rows.find(r=>r.yr===c.out) : null;
  const body=rows.map(r=>{
    const bonuses=(r.pro||0)+(r.opt||0)+(r.roster||0);
    const cls=[r.yr===now?'ct-now':'', r.void?'ct-void':'', (c.out && r.yr>=c.out)?'ct-after-out':''].filter(Boolean).join(' ');
    const outDiv = (c.out && r.yr===c.out)
      ? `<tr class="ct-out"><td colspan="6"><span class="ct-out-lbl">POTENTIAL OUT</span> <b>${c.out}</b>${outRow&&outRow.dead!=null?` · ${fmtAPY(outRow.dead)} dead cap`:''}${outRow&&outRow.save!=null?` · saves ${fmtAPY(outRow.save)}`:''}</td></tr>` : '';
    return `${outDiv}<tr${cls?` class="${cls}"`:''}>
      <td class="ct-yr"><b>${r.yr}</b>${r.age!=null?`<span class="ct-age">${r.age}</span>`:''}${r.note?`<span class="ct-note">${escHtml(r.note)}</span>`:''}</td>
      <td class="n">${r.void?'<span class="ct-voidlbl">VOID</span>':m(r.base)}</td>
      <td class="n ct-l">${bonuses?fmtAPY(bonuses):'<span class="muted">–</span>'}</td>
      <td class="n"><b>${m(r.cap)}</b>${r.pct!=null?`<span class="ct-pct">${r.pct}%</span>`:''}</td>
      <td class="n">${m(r.dead)}</td>
      <td class="n ct-l">${signed(r.save)}</td>
    </tr>`;
  }).join('');
  return `<table class="ct-tbl"><thead><tr><th>Year</th><th class="n">Base</th><th class="n ct-l">Bonuses</th><th class="n">Cap hit</th><th class="n">Dead cap</th><th class="n ct-l">Cut saves</th></tr></thead><tbody>${body}</tbody></table>
    <div class="pcard-src">OverTheCap · base salary, prorated signing and option bonuses, roster bonus, cap number; dead cap and savings on a pre-June-1 cut. Potential out: the first year from now on where a cut saves cap.${c.out?'':' None on this deal.'}</div>`;
}
function pcardContractToggle(ev){
  try{ ev.stopPropagation(); }catch(e){}
  const d=document.getElementById('pcardContractDetail'); if(!d) return;
  const open=d.hidden;
  d.hidden=!open;
  const band=d.previousElementSibling; if(band && band.classList){ band.classList.toggle('open', open); band.setAttribute('aria-expanded', String(open)); }
  if(typeof pcardState!=='undefined' && pcardState) pcardState.contractOpen=open;
}

// ── KeepTradeCut dynasty link (player card) ──────────────────────────────────
// KTC (keeptradecut.com) crowd-sources dynasty trade values. The seed bakes a {nameKey:{slug,pos}}
// map, so we can deep-link a player straight to their KTC page. Position-guarded so a same-named
// player on the other side of the ball doesn't borrow a skill player's link. Returns null on miss.
function ktcEntry(name, pos){
  if(!KTC || !name) return null;
  const e = KTC[ecrNormName(name)];
  if(!e || !e.slug) return null;
  if(pos && e.pos && e.pos!==pos) return null;   // position mismatch → not the same player
  return e;
}
// A small KTC icon link for the player-card hero (bottom-right). Opens the player's KTC dynasty
// page in a new tab. Returns '' when we have no KTC slug for them (so nothing renders).
function ktcLinkHTML(name, pos){
  const e = ktcEntry(name, pos);
  if(!e) return '';
  const url = `https://keeptradecut.com/dynasty-rankings/players/${e.slug}`;
  return `<a class="pcard-ktc" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="View ${name} on KeepTradeCut (opens in a new tab)" title="View on KeepTradeCut — dynasty trade value"><img src="${KTC_ICON}" class="pcard-ktc-img" alt="KeepTradeCut"></a>`;
}

let _buildPlayerCache = {
  userProjRef: null,
  activeSeason: null,
  rankFormat: null,
  scoringSig: '',
  list: null,
};
let _buildPlayerCacheEpoch = 0;

function buildPlayerScoringSig(){
  const sc = scoringSettings || {};
  return [
    sc.passing_yards_points, sc.passing_yards_yardage,
    sc.passing_touchdowns, sc.interceptions_thrown,
    sc.passing_attempts, sc.passing_completions,
    sc.receiving_yards_points, sc.receiving_yards_yardage,
    sc.receiving_touchdowns, sc.receptions, sc.receptions_te_bonus,
    sc.rushing_yards_points, sc.rushing_yards_yardage,
    sc.rushing_touchdowns, sc.rushing_attempts,
    sc.fumbles_lost,
  ].join('|');
}

// The PROJECTION board regardless of the active season tab. buildPlayerList follows
// activeSeason — on the Live tab (the in-season default now) its rows are the season
// to date, and anything that meant "projections" (the League Analyzer's lineup and
// value maps, the Multi-League hub, Compare, the card's alongside search) silently read
// one game's points as a full-season projection. Same swap the historical lens uses;
// its own one-slot cache so it never thrashes buildPlayerList's.
let _projListCache={sig:'', list:null};
function buildProjectionList(){
  if(activeSeason==='proj') return buildPlayerList();
  const sig=[(typeof _buildPlayerCacheEpoch!=='undefined')?_buildPlayerCacheEpoch:0, String(rankFormat),
    (typeof buildPlayerScoringSig==='function')?buildPlayerScoringSig():'', (typeof buildPlayerShapeSig==='function')?buildPlayerShapeSig():''].join('|');
  if(_projListCache.list && _projListCache.sig===sig && _projListCache.ref===workingProj) return _projListCache.list.map(p=>Object.assign({}, p));
  const savedSeed=SEED, savedProj=userProj, savedActive=activeSeason;
  let list=[];
  try{
    if(projSeed) SEED=projSeed;
    userProj=workingProj;
    activeSeason='proj';
    list=buildPlayerList();
  }catch(e){ list=[]; }
  finally{ SEED=savedSeed; userProj=savedProj; activeSeason=savedActive;
    // drop buildPlayerList's one-slot cache (it now holds proj rows) WITHOUT bumping the epoch
    _buildPlayerCache.userProjRef=null; _buildPlayerCache.activeSeason=null; }
  _projListCache={sig, ref:workingProj, list};
  return list.map(p=>Object.assign({}, p));
}
function invalidateBuildPlayerCache(){
  if(typeof TC_DEV_MODE!=='undefined' && TC_DEV_MODE)
    try{ console.debug('[buildPlayerList] cache invalidated (epoch→'+(_buildPlayerCacheEpoch+1)+')'); }catch(_e){}
  _buildPlayerCache.userProjRef = null;
  _buildPlayerCache.activeSeason = null;
  _buildPlayerCache.rankFormat = null;
  _buildPlayerCache.scoringSig = '';
  _buildPlayerCache.list = null;
  _buildPlayerCacheEpoch++;
  if(typeof invalidateRankingsRenderCache==='function') invalidateRankingsRenderCache();
}

// Everything VOR depends on besides scoring: the league's roster shape (a synced league,
// a followed draft) and the ADP refresh. None of these were in the cache key, so linking a
// 10-team 3-WR league with the same scoring as before returned the 12-team 2-WR VOR.
function buildPlayerShapeSig(){
  try{
    const sc = (typeof leagueStarterCounts==='function') ? leagueStarterCounts() : null;
    return JSON.stringify([sc, (typeof draftId!=='undefined')?draftId:null,
      (typeof _adpRefreshEpoch!=='undefined')?_adpRefreshEpoch:0]);
  }catch(e){ return ''; }
}

const _STINT_SUM = ['passing_yards','passing_tds','passing_attempts','passing_completions','interceptions_thrown',
  'rushing_yards','rushing_tds','rushing_attempts','receiving_yards','receiving_tds','receptions','receiving_targets','fumbles_lost'];
function _foldPlayerStints(list){
  const byPid=new Map();
  list.forEach((p,i)=>{ if(p && p.player_id!=null){ const k=String(p.player_id); if(!byPid.has(k)) byPid.set(k, []); byPid.get(k).push(i); } });
  const drop=new Set();
  const live=typeof tcIsLiveSeason==='function' && tcIsLiveSeason(activeSeason);
  byPid.forEach((idxs, pid)=>{
    if(idxs.length<2) return;
    const stints=idxs.map(i=>list[i]);
    if(new Set(stints.map(s=>s.team)).size<2) return;
    let keep=null;
    if(live && typeof sleeperPlayers!=='undefined' && sleeperPlayers && sleeperPlayers[pid]) keep=stints.find(s=>s.team===sleeperPlayers[pid].team)||null;
    if(!keep) keep=stints.slice().sort((a,b)=>(Number(b.games)||0)-(Number(a.games)||0))[0];
    const others=stints.filter(s=>s!==keep);
    others.forEach(o=>{
      _STINT_SUM.forEach(k=>{ keep[k]=(Number(keep[k])||0)+(Number(o[k])||0); });
      keep.games=(Number(keep.games)||0)+(Number(o.games)||0);
    });
    keep.stint_teams=[keep.team].concat(others.map(o=>o.team));
    idxs.forEach(i=>{ if(list[i]!==keep) drop.add(i); });
  });
  if(!drop.size) return list;
  const kept=list.filter((p,i)=>!drop.has(i));
  list.length=0; kept.forEach(p=>list.push(p));
  return list;
}
// The same list WITHOUT the copy, for callers that only read it. buildPlayerList() hands every
// caller its own copy of all ~600 rows so a caller may sort and annotate freely, and that copy
// is the whole cost of a cache hit. A league-rank chip asks for the list just to learn whether
// it has changed; a Receiving page draws dozens of chips, and was copying the league dozens of
// times per render (70% of the page's build). Treat what this returns as frozen: never sort,
// push to or write on it.
function buildPlayerListShared(){
  const hit = (_buildPlayerCache.list
    && _buildPlayerCache.userProjRef===userProj
    && _buildPlayerCache.activeSeason===activeSeason
    && _buildPlayerCache.rankFormat===rankFormat
    && _buildPlayerCache.scoringSig===buildPlayerScoringSig()
    && _buildPlayerCache.shapeSig===buildPlayerShapeSig());
  if(!hit) buildPlayerList();
  return _buildPlayerCache.list || [];
}
function buildPlayerList(){
  const scoringSig = buildPlayerScoringSig();
  const shapeSig = buildPlayerShapeSig();
  const cacheHit = (_buildPlayerCache.list
    && _buildPlayerCache.userProjRef===userProj
    && _buildPlayerCache.activeSeason===activeSeason
    && _buildPlayerCache.rankFormat===rankFormat
    && _buildPlayerCache.scoringSig===scoringSig
    && _buildPlayerCache.shapeSig===shapeSig);
  if(cacheHit){
    if(typeof TC_DEV_MODE!=='undefined' && TC_DEV_MODE)
      try{ console.debug('[buildPlayerList] cache hit ('+_buildPlayerCache.list.length+' players, epoch='+_buildPlayerCacheEpoch+')'); }catch(_e){}
    // Return detached rows so callers can sort/annotate without mutating the cache.
    return _buildPlayerCache.list.map(p=>Object.assign({}, p));
  }

  const list=[];
  // Index of list position by `team|name`. The receiving and rushing passes below need to know
  // whether a player is already in the list, and used to answer that with list.findIndex() —
  // a linear scan of a list that grows as they run, i.e. roughly n^2 string comparisons over
  // ~500 shares. It is survivable at today's ~560 players and gets worse as the pool grows
  // (mergeRosterPlayers already pushes it higher).
  const listIdx = new Map();
  const _lk = (team, name)=>team+'|'+name;
  const pushPlayer = (obj)=>{ listIdx.set(_lk(obj.team, obj.name), list.length); list.push(obj); };
  const findPlayer = (team, name)=>{ const i=listIdx.get(_lk(team,name)); return i==null ? -1 : i; };
  // Per-team lookup of a player's base seed row, built once per team instead of re-spreading
  // four position arrays into a fresh array on every single lookup.
  const _baseByTeam = new Map();
  const teamBaseIndex = (team)=>{
    let idx = _baseByTeam.get(team);
    if(!idx){
      idx = {byName:new Map(), byId:new Map()};
      ['QB','RB','WR','TE'].forEach(pos=>{
        (getBase(team,pos)||[]).forEach(x=>{
          if(x && x.name!=null && !idx.byName.has(x.name)) idx.byName.set(x.name, x);
          if(x && x.player_id!=null && !idx.byId.has(x.player_id)) idx.byId.set(x.player_id, x);
        });
      });
      _baseByTeam.set(team, idx);
    }
    return idx;
  };
  // Auto-populate: make sure every team with seed data is initialized so all players
  // appear in the rankings without the user opening each team first.
  TEAMS.forEach(team=>{
    if(!userProj[team] && SEED[team] &&
       (SEED[team].QB.length||SEED[team].RB.length||SEED[team].WR.length||SEED[team].TE.length)){
      ensureTeam(team);
      // Materialised for the rankings math — NOT opened by the user. Without this mark the
      // sidebar's "opened, untouched" dot lit up all 32 teams the moment anything computed
      // fantasy points (opening one team does, via its per-row point tags).
      if(userProj[team]) userProj[team]._auto = true;
    }
  });
  TEAMS.forEach(team=>{
    const state=userProj[team]; if(!state) return;
    // Ensure receiver/rusher shares exist so every player auto-populates in the rankings.
    if(!state.passing_shares) initPassingShares(team);
    if(!state.rushing||!state.rushing.shares) initRushingShares(team);
    const totalTgts=teamTargetPool(state);
    const totalPassTDs=teamPassTDs(state);
    state.qbs.forEach(qb=>{
      pushPlayer({name:qb.name,team,pos:'QB',headshot:qb.headshot,slug:qb.slug,player_id:qb.player_id||null,
        passing_yards:qb.passing_yards,passing_tds:qb.passing_tds,passing_attempts:qb.passing_attempts,
        passing_completions:qb.passing_completions,interceptions_thrown:qb.interceptions_thrown,
        rushing_yards:qb.qb_rush_yards,rushing_tds:qb.qb_rush_tds,rushing_attempts:qb.qb_rush_attempts,
        receiving_yards:0,receiving_tds:0,receptions:0,receiving_targets:0,fumbles_lost:0,
        proj_games:(qb.games!=null?Number(qb.games):null), games:Number(qb.games_played)||0});
    });
    // Roster fills (camp bodies merged in from the Sleeper DB so they're selectable) stay off
    // the board until they're given a share. Before this, whether a team's ~9 zero-point
    // WR/TEs showed up depended on whether its state was built before or after the player DB
    // loaded — 564 players at boot, 841 after a reset/import — which looked like the pool
    // "changing on its own".
    const untouchedFill = p => !!p.fill && !(p.share>0) && !(p.td_share>0);
    if(state.passing_shares){
      state.passing_shares.forEach(p=>{
        if(untouchedFill(p) && findPlayer(team,p.name)<0) return;
        const projTgts=Math.round(p.share*totalTgts);
        const projRec=Math.round(projTgts*(p.catch_rate||0.65));
        const projYds=Math.round(projTgts*(p.ypt||9));
        const projTDs=parseFloat((p.td_share*totalPassTDs).toFixed(1));
        const bp=teamBaseIndex(team).byName.get(p.name)||{};
        const ex=findPlayer(team,p.name);
        if(ex>=0){list[ex].receiving_yards=projYds;list[ex].receiving_tds=projTDs;list[ex].receptions=projRec;list[ex].receiving_targets=projTgts;
          list[ex].games=Math.max(list[ex].games||0, Number(p.games_played)||0);
          if(p.player_id&&!list[ex].player_id)list[ex].player_id=p.player_id;}
        else pushPlayer({name:p.name,team,pos:p.pos,headshot:p.headshot,slug:p.slug,player_id:p.player_id||null,
          passing_yards:0,passing_tds:0,passing_attempts:0,passing_completions:0,interceptions_thrown:0,
          rushing_yards:bp.rushing_yards||0,rushing_tds:bp.rushing_tds||bp.rushing_touchdowns||0,rushing_attempts:bp.rushing_attempts||0,
          receiving_yards:projYds,receiving_tds:projTDs,receptions:projRec,receiving_targets:projTgts,fumbles_lost:0,games:Number(p.games_played)||0});
      });
    }
    if(state.rushing.shares){
      const r=state.rushing;
      const totalRushTDs=teamRushTDs(state);
      r.shares.forEach(p=>{
        if(untouchedFill(p) && findPlayer(team,p.name)<0) return;
        const att=Math.round(p.share*r.total_attempts);
        const yds=Math.round(att*(p.ypc||r.ypa||4));
        const tds=parseFloat((p.td_share*totalRushTDs).toFixed(1));
        const ex=findPlayer(team,p.name);
        if(ex>=0){list[ex].rushing_yards=yds;list[ex].rushing_tds=tds;list[ex].rushing_attempts=att;
          list[ex].games=Math.max(list[ex].games||0, Number(p.games_played)||0);
          if(p.player_id&&!list[ex].player_id)list[ex].player_id=p.player_id;}
        else{
          pushPlayer({name:p.name,team,pos:'RB',headshot:p.headshot,slug:p.slug,player_id:p.player_id||null,
            passing_yards:0,passing_tds:0,passing_attempts:0,passing_completions:0,interceptions_thrown:0,
            rushing_yards:yds,rushing_tds:tds,rushing_attempts:att,
            receiving_yards:0,receiving_tds:0,receptions:0,receiving_targets:0,fumbles_lost:0,games:Number(p.games_played)||0});}
      });
    }
  });
  // A real season (not the projection) lists a traded player once per club he played for —
  // right for a team's page, wrong for a league-wide board, where his season is one line.
  // Fold the stints: counting stats and games add up, under the club he is on now (the
  // season in progress) or the one he played the most for (a finished season).
  if(activeSeason!=='proj') _foldPlayerStints(list);
  // Fantasy points + ECR rank/tier + YPC + (dynasty) contract age/APY/FA for each player.
  list.forEach(p=>{
    p.fpts=calcFpts(p);
    p.ecr=ecrFor(p);
    p.ecr_tier=ecrTierFor(p);
    p.ypc = (p.rushing_attempts>0) ? p.rushing_yards/p.rushing_attempts : 0;
    // Attach ADP (all formats) from the base seed entry so VONA can model who others draft.
    const be = basePlayerEntryIdx(teamBaseIndex(p.team), p.name, p.player_id);
    p.adp = be && be.adp!=null ? be.adp : 999;
    // TC model projection rides on the projection-seed entry; null for rookies and in
    // reference seasons (whose seed rows never carry a tc block) — the column hides there.
    // The column shows a SEASON total in the league's scoring so it reads next to FPTS:
    // the model's opinion is a ratio vs the Sleeper baseline (both PPR/G), applied to this
    // player's league-scored fpts. Deep-bench baselines (<5 PPR/G) bake in playing time the
    // model doesn't predict, so the ratio is meaningless there — fall back to the model's
    // 17-game PPR pace. Ratio clamped: the model's edge is an adjustment, not a rewrite.
    const _tc = be && be.tc;
    p.tcFpg = (_tc && _tc.fpg!=null) ? _tc.fpg : null;
    if(p.tcFpg==null) p.tcPts = null;
    else if(_tc.base!=null && _tc.base>=5 && p.fpts>0)
      p.tcPts = p.fpts * Math.min(2, Math.max(0.25, _tc.fpg/_tc.base));
    else p.tcPts = p.tcFpg*17;
    p.adp_ppr = be && be.adp_ppr!=null ? be.adp_ppr : 999;
    p.adp_half_ppr = be && be.adp_half_ppr!=null ? be.adp_half_ppr : 999;
    p.adp_std = be && be.adp_std!=null ? be.adp_std : 999;
    p.adp_2qb = be && be.adp_2qb!=null ? be.adp_2qb : 999;
    const c=contractEntry(p);
    p.age = rankingAgeFromSleeper(p, be);
    p.years_exp = rankingYearsExpFromSleeper(p, be);
    p.is_rookie = (p.years_exp===0);
    p.apy = c && c.apy!=null ? c.apy : null;
    p.fa  = c && c.fa!=null ? c.fa : null;
  });
  computeVOR(list);   // scarcity-aware value over replacement (last-starter baseline)
  _buildPlayerCache.userProjRef = userProj;
  _buildPlayerCache.activeSeason = activeSeason;
  _buildPlayerCache.rankFormat = rankFormat;
  _buildPlayerCache.scoringSig = scoringSig;
  _buildPlayerCache.shapeSig = shapeSig;
  _buildPlayerCache.list = list.map(p=>Object.assign({}, p));
  if(typeof TC_DEV_MODE!=='undefined' && TC_DEV_MODE)
    try{ console.debug('[buildPlayerList] rebuilt '+list.length+' players (epoch='+_buildPlayerCacheEpoch+', season='+activeSeason+', fmt='+rankFormat+')'); }catch(_e){}
  return list;
}
// Find a player's base seed entry (for ADP etc.) by id first, then name+team.
// Kept for any external caller; buildPlayerList uses the prebuilt per-team index instead of
// re-spreading four arrays per player.
function basePlayerEntry(team, pos, name, pid){
  const pool=[...getBase(team,'QB'),...getBase(team,'RB'),...getBase(team,'WR'),...getBase(team,'TE')];
  if(pid){ const byId=pool.find(x=>x.player_id===pid); if(byId) return byId; }
  return pool.find(x=>x.name===name) || null;
}
function basePlayerEntryIdx(idx, name, pid){
  if(!idx) return null;
  if(pid!=null){ const byId=idx.byId.get(pid); if(byId) return byId; }
  return idx.byName.get(name) || null;
}
// Return the ADP value appropriate to the active scoring format (used for VONA's "who will
// be drafted before my next pick" model). Superflex/2QB formats boost QBs, so use adp_2qb;
// PPR/half/standard pick the matching column; falls back to the generic adp.
function adpFor(p){
  const f=rankFormat;
  let v;
  if(f==='superflex'||f==='dynasty_superflex') v=p.adp_2qb;
  else if(f==='ppr') v=p.adp_ppr;
  else if(f==='half_ppr') v=p.adp_half_ppr;
  else if(f==='std') v=(p.adp_std!=null && p.adp_std<999) ? p.adp_std : p.adp;   // `adp` is the PPR board
  else v=p.adp_ppr;   // dynasty (non-SF) → ppr board as the closest proxy
  if(v==null||v>=999){ v=p.adp_ppr!=null&&p.adp_ppr<999?p.adp_ppr:(p.adp!=null&&p.adp<999?p.adp:999); }
  return v;
}
// ── Value Over Replacement (VOR) ────────────────────────────────────────────
// Rank players by points ABOVE a replacement-level player at their position, rather than by
// raw points — which is what makes scoring settings and league shape matter realistically
// (an elite RB's edge over a waiver RB is bigger than an elite QB's edge over a waiver QB).
//
// Replacement level = the "last starter" at each position across the whole league, derived
// from the actual roster shape: starters at each position PLUS the share of FLEX/superflex
// demand that lands on that position given YOUR projections. We simulate filling every team's
// starting lineup from the projection pool (best-first), and the last player consumed at each
// position sets that position's baseline. Everything is scoring-independent because it all
// flows from each player's fpts under the current scoring.
function leagueStarterCounts(){
  // Per-position starter demand across the league, in priority order:
  //   1. a LIVE linked draft's lineup (most authoritative — it's the actual draft)
  //   2. the linked LEAGUE's roster_positions, which we now keep even when its draft is
  //      COMPLETE. This is the case that used to silently fall through to a generic
  //      12-team/2-WR board, so a 3-WR league's WR baseline sat at ~WR24 instead of ~WR36.
  //   3. no league at all → a standard 12-team lineup shaped by the current rankFormat, so
  //      flipping the format dropdown to Superflex still moves QB scarcity.
  let lineup=null, teams=null;
  if(draftId && draftLineup && draftLineup.length){
    lineup = draftLineup;
    teams  = (draftMeta && draftMeta.settings && draftMeta.settings.teams)
             || (leagueShape && leagueShape.teams) || 12;
  } else if(leagueShape && leagueShape.lineup && leagueShape.lineup.length){
    lineup = leagueShape.lineup;
    teams  = leagueShape.teams || 12;
  }
  const base = { QB:1, RB:2, WR:2, TE:1 };
  let flex=0, superflex=0;
  // Flex demand PER TYPE: a WRRB or REC flex must never hand its demand to an ineligible
  // position (folding them into generic FLEX let RBs absorb a WR/TE-only slot's demand,
  // deflating the WR/TE baselines in exactly the leagues built around that restriction).
  let flexTypes={FLEX:0, WRRB_FLEX:0, REC_FLEX:0};
  if(lineup){
    const c={QB:0,RB:0,WR:0,TE:0,FLEX:0,WRRB_FLEX:0,REC_FLEX:0,SUPER_FLEX:0};
    lineup.forEach(s=>{ if(c[s]!=null) c[s]++; });
    // Use the REAL counts. A zero is meaningful (e.g. a superflex-only lineup with no
    // dedicated QB slot) — the old `c.QB||1` defaults masked that.
    base.QB=c.QB; base.RB=c.RB; base.WR=c.WR; base.TE=c.TE;
    flexTypes={FLEX:c.FLEX, WRRB_FLEX:c.WRRB_FLEX, REC_FLEX:c.REC_FLEX};
    flex=c.FLEX+c.WRRB_FLEX+c.REC_FLEX; superflex=c.SUPER_FLEX;
  } else {
    teams = 12;
    flex  = 1;
    flexTypes={FLEX:1, WRRB_FLEX:0, REC_FLEX:0};
    if(rankFormat==='superflex' || rankFormat==='dynasty_superflex') superflex=1;
  }
  return { teams: teams||12, base, flex, flexTypes, superflex };
}
function computeVOR(list){
  if(!list||!list.length) return;
  const { teams, base, flexTypes, superflex } = leagueStarterCounts();
  // Pools sorted by projected points (best first) per position.
  const byPos={QB:[],RB:[],WR:[],TE:[]};
  list.forEach(p=>{ if(byPos[p.pos]) byPos[p.pos].push(p); });
  Object.keys(byPos).forEach(k=>byPos[k].sort((a,b)=>b.fpts-a.fpts));
  // Fill dedicated starter slots first.
  const used={QB:base.QB*teams, RB:base.RB*teams, WR:base.WR*teams, TE:base.TE*teams};
  // FLEX demand: consume the best remaining player among the positions ELIGIBLE for each
  // flex type. Restricted types run first so the generic flex absorbs whatever's left.
  const flexIdx={RB:used.RB, WR:used.WR, TE:used.TE};
  [['WRRB_FLEX',['RB','WR']], ['REC_FLEX',['WR','TE']], ['FLEX',['RB','WR','TE']]].forEach(([ft, eligible])=>{
    let flexLeft=((flexTypes&&flexTypes[ft])||0)*teams;
    while(flexLeft>0){
      // pick the position whose NEXT available player has the highest fpts
      let bestPos=null, bestVal=-Infinity;
      eligible.forEach(pos=>{
        const nx=byPos[pos][flexIdx[pos]];
        if(nx && nx.fpts>bestVal){ bestVal=nx.fpts; bestPos=pos; }
      });
      if(!bestPos) break;
      flexIdx[bestPos]++; used[bestPos]++; flexLeft--;
    }
  });
  // SUPERFLEX demand (QB/RB/WR/TE): usually consumed by QBs.
  let sfLeft=superflex*teams;
  const sfIdx={QB:used.QB, RB:used.RB, WR:used.WR, TE:used.TE};
  while(sfLeft>0){
    let bestPos=null, bestVal=-Infinity;
    ['QB','RB','WR','TE'].forEach(pos=>{
      const nx=byPos[pos][sfIdx[pos]];
      if(nx && nx.fpts>bestVal){ bestVal=nx.fpts; bestPos=pos; }
    });
    if(!bestPos) break;
    sfIdx[bestPos]++; used[bestPos]++; sfLeft--;
  }

  // Superflex QB replacement floor: 2.3 QBs per team.
  if(superflex>0){
    const qbFloor = Math.ceil(teams * 2.3);
    used.QB = Math.max(used.QB, qbFloor);
  }

  // Replacement baseline per position = fpts of the LAST starter consumed (index used-1),
  // clamped to the pool. Store both the baseline and each player's VOR.
  const baseline={};
  ['QB','RB','WR','TE'].forEach(pos=>{
    const pool=byPos[pos];
    if(!pool.length){ baseline[pos]=0; return; }
    const idx=Math.min(Math.max(used[pos]-1,0), pool.length-1);
    baseline[pos]=pool[idx].fpts;
  });
  VOR_BASELINE=baseline;
  list.forEach(p=>{ p.vor = (baseline[p.pos]!=null) ? +(p.fpts-baseline[p.pos]).toFixed(1) : 0; });
}

// ── Generic display utils (used app-wide) ───────────────────────────────────
// Full team name for team pages (e.g. "Cincinnati Bengals"); falls back to the code.
function teamDisplayName(code){ return (TEAM_NAMES && TEAM_NAMES[code]) || code; }
// 1 → "1st", 2 → "2nd", 22 → "22nd", etc. The single ordinal helper for the whole app
// (the League Analyzer's positional ranks call this too).
function ordinal(n){
  if(n==null) return '';
  const s=n%100;
  const suff=(s>=11&&s<=13)?'th':(n%10===1)?'st':(n%10===2)?'nd':(n%10===3)?'rd':'th';
  return n+suff;
}
// NOTE: the Advanced Stats (nflverse "Sharp") data helpers — sharpHasData / advTeamSeason /
// nflverseSharpTables / activeSharp / sharpRankClass / sharpRankBadge / fmtSharpVal /
// sharpColIsPct — live with their renderers in 76-sharp-sos.js.

// ── Roster Changes (Spotrac offseason: free agency, draft, trades, losses) ──
// Read-only per-team view tying prior-season weaknesses to how the team addressed them.


// ── TripleCrown Rating (validated 2026-09-06) ────────────────────────────────
// The market, tilted toward the TC model exactly as far as history proves the
// tilt helps. Per-position blend of the ADP rank (z, inverted) and the TC model
// projection (z), weights PRE-REGISTERED on 2017-2022 targets and evaluated
// one-shot on 2023-2025 (pooled Spearman vs realized FPG never lost to ADP:
// tie, +.018, +.016). RB is deliberately 0% model — ADP is unbeatable there —
// and QB nearly so; the model earns its say at WR and TE, where markets thin.
// Displayed as a 0-100 percentile within position. Re-fit at each annual retrain.
const TC_RATING_W = { QB:0.125, RB:0.0, WR:0.5, TE:0.25 };
function tcRatingsFor(list){
  const out=new Map();
  ['QB','RB','WR','TE'].forEach(pos=>{
    const rows=(list||[]).filter(p=>p.pos===pos && p.tcPts!=null && typeof adpFor==='function' && adpFor(p)<999);
    if(rows.length<8) return;
    const adps=rows.map(p=>adpFor(p));
    const tcs=rows.map(p=>p.tcPts);
    const mz=(a)=>{const mu=a.reduce((x,y)=>x+y,0)/a.length;
      const sd=Math.sqrt(a.reduce((x,y)=>x+(y-mu)*(y-mu),0)/a.length)||1;
      return a.map(v=>(v-mu)/sd);};
    // rank-space for ADP (picks are log-ish), raw z for the projection
    const rankOf=new Map([...adps].sort((x,y)=>x-y).map((v,i)=>[v,i+1]));
    const adpZ=mz(adps.map(v=>rankOf.get(v))).map(z=>-z);
    const tcZ=mz(tcs);
    const w=TC_RATING_W[pos];
    const blend=rows.map((p,i)=>w*tcZ[i]+(1-w)*adpZ[i]);
    const pctOf=new Map([...blend].sort((x,y)=>x-y).map((v,i)=>[v,i]));
    rows.forEach((p,i)=>{
      const pct=blend.length>1 ? pctOf.get(blend[i])/(blend.length-1) : 0.5;
      out.set(String(p.player_id||p.name), Math.round(100*pct));
    });
  });
  return out;
}