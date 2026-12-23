// ── Next Gen Stats · live ──────────────────────────────────────────────────
// The in-season companion under each chart. NGS is player TRACKING (not
// charting), so it updates the morning after every game — separation and
// cushion for receivers, time-to-throw and CPOE for passers, efficiency and
// yards over expected for rushers. The sidecar bakes it per game
// (NFLVERSE[season].ngs_weekly, see ngs_weekly in src/nflverse/nflverse.py);
// the strip follows the chart's game chip, and reads every tile against the
// league median — no hardcoded notion of good.
const NGS_TILES = {
  rec: [
    ['sep',    'Separation', 'hi', 'yds', 'Average yards of separation from the nearest defender at the catch/incompletion (NGS)'],
    ['cush',   'Cushion',    null, 'yds', 'Average yards between the receiver and the defender lined up across him at the snap — press vs off coverage (NGS)'],
    ['yac_oe', 'YAC +/−',    'hi', 'yds', 'Yards after catch above what the tracking model expected from that catch point (NGS)'],
    ['share',  'Air-Yd Share','hi', '%',  'Share of the team\'s intended air yards that went his way (NGS)'],
    ['iay',    'aDOT',       null, 'yds', 'Average intended air yards per target (NGS)'],
  ],
  qb: [
    ['ttt',    'Time to Throw', null, 's', 'Average seconds from snap to release (NGS)'],
    ['cpoe',   'CPOE',          'hi', '%', 'Completion percentage above the tracking model\'s expectation for those throws (NGS)'],
    ['agg',    'Aggressive',    null, '%', 'Share of throws into tight coverage (a defender within a yard) (NGS)'],
    ['sticks', 'Air to Sticks', null, 'yds', 'Average intended air yards relative to the first-down marker (NGS)'],
    ['cay',    'Comp Air Yds',  null, 'yds', 'Average air yards on completions (NGS)'],
  ],
  rb: [
    ['ryoe',   'RYOE / att', 'hi', 'yds', 'Rush yards over the tracking model\'s expectation per carry — the runner minus his blocking (NGS)'],
    ['eff',    'Efficiency', 'lo', '',    'Yards travelled per yard gained — lower is more north-south (NGS)'],
    ['box8',   '8+ in Box',  null, '%',   'Share of carries against eight or more defenders in the box (NGS)'],
    ['tlos',   'Time to LOS', 'lo', 's',  'Average seconds to reach the line of scrimmage (NGS)'],
  ],
};

function _ngsNode(norm, season){
  const blk=(typeof NFLVERSE!=='undefined' && NFLVERSE && NFLVERSE[String(season)] && NFLVERSE[String(season)].ngs_weekly)||null;
  return blk && blk.players && blk.players[norm] ? {node:blk.players[norm], lg:(blk.lg||{})} : null;
}

function _ngsFmt(v, unit){
  if(v==null || Number.isNaN(Number(v))) return '—';
  const n=Number(v);
  if(unit==='%') return `${n.toFixed(1)}%`;
  if(unit==='s') return `${n.toFixed(2)}s`;
  if(unit==='') return n.toFixed(2);
  return (Math.abs(n)>=10 ? n.toFixed(1) : n.toFixed(2));
}

// kind: 'rec' | 'qb' | 'rb'. selWk: the chart's selected game (null = season to date), or a
// Set of weeks — the shared week window. NGS publishes averages, which do not add: the
// window's tile is the mean of the weeks' values weighted by his targets (a receiver) or
// attempts (a passer, a rusher) that week, which every weekly row carries; a tile no row in
// the window carries is left out. NGS ranks a season or a week, so the window shows none.
function pcardNgsStrip(kind, norm, season, selWk){
  const found=_ngsNode(norm, season);
  if(!found || !NGS_TILES[kind]) return '';
  const {node, lg}=found;
  if(node.kind!==kind) return '';
  const windowed = !!(selWk && typeof selWk==='object' && typeof selWk.has==='function');
  const wkey = kind==='rec' ? 'tgt' : 'att';
  let line, winRows=null;
  if(windowed){
    winRows=(node.games||[]).filter(g=>pcardGameInSel(g, selWk) && Number(g[wkey])>0);
    if(!winRows.length) return '';
    line={rk:{}};
    NGS_TILES[kind].forEach(([k])=>{ line[k]=pcardWAvg(winRows, k, wkey); });
    line[wkey]=pcardWSum(winRows, wkey);
  } else {
    line = (selWk!=null) ? (node.games||[]).find(g=>g.wk===Number(selWk)) : (node.season && Object.keys(node.season).length ? node.season : null);
  }
  if(!line) return '';
  const med=lg[kind]||{};
  const notePlayer=(typeof noteTargetFromArgs==='function' && typeof pcardState!=='undefined' && pcardState)
    ? noteTargetFromArgs(pcardState.pid, pcardState.posc, pcardState.team) : null;
  const ctx=`${season} Next Gen Stats${windowed?` · ${pcardSelLabel(selWk)}`:(selWk!=null?` · week ${selWk}`:'')}`;
  const wrap=(html, label, val, k)=>(typeof noteWrapHtml==='function')
    ? noteWrapHtml(html, {label, value:val, source:'ngs_live', statKey:k, context:ctx, player:notePlayer, team:(notePlayer&&notePlayer.team)||node.team||''}, 'note-tag-hit') : html;
  const tiles=NGS_TILES[kind].map(([k,label,dir,unit,tip])=>{
    const v=line[k];
    if(v==null) return '';
    const m=med[k];
    let cls='';
    if(dir && m!=null){
      const d=Number(v)-Number(m);
      const good = dir==='hi' ? d>0 : d<0;
      cls = Math.abs(d)<1e-9 ? '' : (good ? 'ngs-good' : 'ngs-bad');
    }
    return `<div class="qpc-tile ngs-tile ${cls}" title="${escAttr(tip)}"><label>${label}</label><b>${wrap(_ngsFmt(v,unit), label, _ngsFmt(v,unit), k)}</b>${m!=null?`<small>lg ${_ngsFmt(m,unit)}</small>`:''}${(typeof pcardRankTag==='function')?pcardRankTag(line.rk||{}, k, node.pos):''}</div>`;
  }).join('');
  if(!tiles) return '';
  const scope = windowed ? `${pcardWeekLabelCap({label:pcardSelLabel(selWk)})} · ${winRows.length} game${winRows.length===1?'':'s'}` : (selWk!=null ? `Wk ${selWk}` : 'season');
  const vol = kind==='rec' ? (line.tgt!=null?`${line.tgt} tgt`:'') : kind==='qb' ? (line.att!=null?`${line.att} att`:'') : (line.att!=null?`${line.att} att`:'');
  const how = windowed ? `<span class="tt-sub ngs-how" title="${escAttr(`NGS publishes averages, which do not add up: each tile is the mean of the weeks' values weighted by his ${kind==='rec'?'targets':'attempts'} that week. NGS ranks a season or a week, so the window carries no ranks.`)}">· weighted by ${kind==='rec'?'targets':'attempts'}</span>` : '';
  return `<div class="ngs-wrap">
    <div class="ngs-head"><span class="tt-badge" title="Next Gen Stats player tracking — updates the morning after each game, no charting lag. Tiles are colored against the league median.">◉ NEXT GEN · live</span><span class="tt-sub">${escHtml(scope)}${vol?` · ${escHtml(vol)}`:''}</span>${how}</div>
    <div class="qpc-totals ngs-tiles">${tiles}</div>
  </div>`;
}
