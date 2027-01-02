// ── Defensive weekly card (DL/LB/DB), ESPN-style table layout ─────────────
// Seed payload: NFLVERSE[season].def_weekly[normName] = {
//   name,team,pos,group,totals:{...},weeks:[{week,opp,tackles,sacks,pressures,...}]
// }
// Two defenders who share a name (the Seattle tackle Byron Murphy II and the Minnesota
// cornerback Byron Murphy) are keyed "normName|<gsis id>" instead, and there is NO bare-name
// entry for them. Always read a record through defWeeklyRec — never def_weekly[name].

const DEF_CARD_POS = new Set(['DE','DT','NT','DL','LB','MLB','OLB','ILB','WLB','SLB','DB','CB','S','FS','SS']);

const _DW_GROUP_OF = {DE:'DL',DT:'DL',NT:'DL',DL:'DL',EDGE:'DL', LB:'LB',MLB:'LB',OLB:'LB',ILB:'LB',WLB:'LB',SLB:'LB',
  DB:'DB',CB:'DB',S:'DB',FS:'DB',SS:'DB'};
// The "name|gsis" keys under a name. A scan, not an index: it only runs when the bare name is
// absent (a namesake, or a player the table does not have), and the in-season refresh swaps
// rows into these tables in place, which a cached index would not see.
function _dwShared(d, norm){
  const pre=norm+'|', out=[];
  for(const k in d){ if(k.length>pre.length && k.startsWith(pre)) out.push(k); }
  return out;
}
// Does any season key this name "name|id" — is it a name two defenders are known to share?
function _dwNameIsShared(norm){
  if(typeof NFLVERSE==='undefined' || !NFLVERSE) return false;
  return Object.keys(NFLVERSE).some(s=>{ const d=NFLVERSE[s]&&NFLVERSE[s].def_weekly; return !!d && _dwShared(d, norm).length>0; });
}
// One game a week: a record with the same week twice is two men's seasons appended together.
// Seeds built before namesakes were split carry a few (and a phone can hold an old seed for a
// long time); showing nothing beats showing a tackle 74 coverage targets.
function _dwIsMerged(rec){
  const seen=new Set();
  for(const w of (rec&&rec.weeks)||[]){ if(w && w.week!=null){ if(seen.has(w.week)) return true; seen.add(w.week); } }
  return false;
}
// A defender's weekly record for a season, or null. `who` is the player as Sleeper has him:
// {name, team, pos, gsis_id}. A name one defender carries is read directly. Among namesakes
// the player's own gsis id decides; without one (a rookie Sleeper has not mapped yet) his
// position group narrows the field, then his team, and the record is returned only when
// exactly one is left — a season he spent on another club still resolves by group.
function defWeeklyRec(season, who){
  const d=(typeof NFLVERSE!=='undefined' && NFLVERSE && NFLVERSE[season] && NFLVERSE[season].def_weekly) || null;
  if(!d || !who) return null;
  const norm=ecrNormName(who.name||'');
  if(!norm) return null;
  const gsis=String(who.gsis_id||'').trim();
  const grp=_DW_GROUP_OF[String(who.pos||'').toUpperCase()];
  const one=d[norm];
  if(one){
    if(_dwIsMerged(one)) return null;
    // The only man of that name THIS season — but is it him? In 2021-23 the only Byron Murphy
    // was the cornerback; the tackle of that name was in college. The record says whose it
    // is. A different id is believed when the name is known to be shared (some season keys
    // it "name|id") or the record is at another position group; otherwise it is more likely
    // a wrong id in Sleeper's table than a second man, and the record stands.
    const diffGroup = !!(grp && one.group && one.group!==grp);
    if(gsis && one.gsis){
      if(String(one.gsis)===gsis) return one;
      return (diffGroup || _dwNameIsShared(norm)) ? null : one;
    }
    // no id on one side (a rookie Sleeper has not mapped, a seed from before records carried
    // one): a shared name at another position group is the namesake
    return (diffGroup && _dwNameIsShared(norm)) ? null : one;
  }
  const keys=_dwShared(d, norm);
  if(!keys.length) return null;
  if(gsis) return d[`${norm}|${gsis}`] || null;      // every keyed record names its man
  let pool=keys.map(k=>d[k]).filter(Boolean);
  if(grp){ const g=pool.filter(r=>r.group===grp); if(g.length) pool=g; }
  const tm=String(who.team||'').toUpperCase();
  if(tm && pool.length>1){ const t=pool.filter(r=>String(r.team||'').toUpperCase()===tm); if(t.length) pool=t; }
  return pool.length===1 ? pool[0] : null;
}
function _pcardDefWho(pid){
  return (typeof sleeperPlayers!=='undefined'&&sleeperPlayers&&sleeperPlayers[pid])||{};
}

function pcardDefWeeklySeasons(who){
  if(typeof NFLVERSE==='undefined' || !NFLVERSE) return [];
  return Object.keys(NFLVERSE)
    .filter(s=>!!defWeeklyRec(s, who))
    .sort((a,b)=>b-a);
}

function pcardDefWeeklyAvailable(pid){
  return pcardDefWeeklySeasons(_pcardDefWho(pid)).length>0;
}

// Format one weekly cell. `dp` = decimal places. `pct:true` means the SEED stores the value
// as a 0-1 fraction (nflverse ships missed_tackle_pct as 0.125, i.e. 12.5%) so we scale it to
// a human percentage here — the seed is NOT changed, only the display.
function _dwNum(v, dp=1, pct=false){
  if(v==null || Number.isNaN(v)) return '–';
  const n = pct ? Number(v)*100 : Number(v);
  return n.toFixed(dp) + (pct ? '%' : '');
}

// ═══════════════════════════════════════════════════════════════════════════
// COLOR THRESHOLDS FOR THE DEFENSIVE WEEKLY CARD — EDIT THESE
// ═══════════════════════════════════════════════════════════════════════════
// One line per stat. Two helpers, and the argument order differs between them:
//   _tri(v, good, ok)     → HIGHER is better.  v >= good = green, v >= ok = yellow, else red
//   _triLow(v, good, ok)  → LOWER is better.   v <= good = green, v <= ok = yellow, else red
// All values are PER GAME (one row = one week). `missed_tackle_pct` is compared AFTER the
// 0-1 → 0-100 scaling below, so its thresholds are on a 0-100 scale like a human would read.
// ═══════════════════════════════════════════════════════════════════════════
function _dwCellClass(key, v, group){
  if(v==null || Number.isNaN(v)) return '';
  // pressures per pass-rush snap (PFR's count over the snaps he rushed): the 2026 league
  // sits at ~5.7% median / 7.4% upper quartile for linemen, lower for the linebacker group
  // that mixes edge rushers with off-ball players
  if(key==='prs_rate') return group==='LB' ? _tri(v,7,4) : _tri(v,8,5.5);
  // missed_tackle_pct arrives as a fraction (0.125); compare on the same 0-100 scale we show.
  if(key==='missed_tackles') return _triLow(v,1,2);
  if(key==='missed_tackle_pct') return _triLow(v*100, 15, 25);
  // snap share is a FRACTION from the seed too; higher = more on the field = better.
  if(key==='snap_pct') return _tri(v*100, 70, 40);   // 70%+ green, 40%+ yellow
  if(key==='tackles') return _tri(v,4.5,2.5);                 // tackles/game: 6+ green, 4+ yellow
  if(key==='sacks') return _tri(v,1,0.5);                 // sacks/game
  if(key==='pressures') return _tri(v,4,2);               // pressures/game
  if(key==='hurries') return _tri(v,3,1);                 // hurries/game
  if(key==='qb_hits') return _tri(v,2,1);                 // QB hits/game
  if(key==='blitzes') return _tri(v,4,1);                 // blitzes/game
  if(key==='ints') return _tri(v,1,0.5);                  // INTs/game
  if(key==='td_allowed') return _triLow(v,0,1);           // TDs allowed in coverage/game
  if(key==='rating_allowed') return _triLow(v,75,100);    // passer rating when targeted (0-158.3)
  // NOTE: one shared rule for three very different stats — 5/8 is sensible for targets and
  // completions allowed, but 5/8 YARDS allowed is far too strict. Split these if you want
  // yds_allowed to read sensibly (e.g. _triLow(v,25,50)).
  if(key==='cmp_allowed' || key==='targets') return _triLow(v,5,8);
  if(key==='yds_allowed') return _triLow(v,35,60);
  if(key==='adot') return _triLow(v,10,30);
  if(key==='yac_allowed') return _triLow(v,10,20);
  return '';
}

// Column spec for one defensive group's weekly table. Each entry is:
//   k    = key into the week object from the seed (e.g. w.missed_tackle_pct)
//   l    = the <th> label shown to the user
//   d    = decimal places for display
//   pct  = seed stores a 0-1 fraction; multiply by 100 and append '%' when rendering
// `group` is the seed's own DL/LB/DB bucket (rec.group), NOT the roster position — a 3-4 OLB
// is grouped LB even though its position code is OLB. Anything unrecognised falls to the DB
// table at the bottom.
function _dwCols(group){
  if(group==='DL'){
    return [
      {k:'snap_pct', l:'SNP%', d:0, pct:true},
      {k:'tackles', l:'TKL', d:0}, {k:'tfl', l:'TFL', d:0}, {k:'sacks', l:'SACK', d:1}, {k:'pressures', l:'PRS', d:1}, {k:'prs_rate', l:'PRS%', d:1, unit:'%'},
      {k:'hurries', l:'HUR', d:1}, {k:'qb_hits', l:'HIT', d:1}, {k:'blitzes', l:'BLZ', d:1}, {k:'ff', l:'FF', d:0},
      {k:'missed_tackles', l:'MISS', d:1}, {k:'missed_tackle_pct', l:'MISS%', d:1, pct:true},
    ];
  }
  if(group==='LB'){
    return [
      {k:'snap_pct', l:'SNP%', d:0, pct:true},
      {k:'tackles', l:'TKL', d:0}, {k:'tfl', l:'TFL', d:0}, {k:'sacks', l:'SACK', d:1}, {k:'pressures', l:'PRS', d:1}, {k:'prs_rate', l:'PRS%', d:1, unit:'%'},
      {k:'blitzes', l:'BLZ', d:1}, {k:'targets', l:'TGT', d:1}, {k:'cmp_allowed', l:'CMP', d:1},
      {k:'yds_allowed', l:'YDS', d:1}, {k:'pd', l:'PD', d:0}, {k:'ints', l:'INT', d:1}, {k:'rating_allowed', l:'RTG', d:1},
      {k:'ff', l:'FF', d:0}, {k:'missed_tackles', l:'MISS', d:1}, {k:'missed_tackle_pct', l:'MISS%', d:1, pct:true},
    ];
  }
  return [
    {k:'snap_pct', l:'SNP%', d:0, pct:true},
    {k:'targets', l:'TGT', d:1}, {k:'cmp_allowed', l:'CMP', d:1}, {k:'yds_allowed', l:'YDS', d:1},
    {k:'td_allowed', l:'TD', d:1}, {k:'pd', l:'PD', d:0}, {k:'ints', l:'INT', d:1}, {k:'rating_allowed', l:'RTG', d:1},
    {k:'adot', l:'aDOT', d:1}, {k:'yac_allowed', l:'YAC', d:1}, {k:'tackles', l:'TKL', d:0}, {k:'ff', l:'FF', d:0},
    {k:'missed_tackles', l:'MISS', d:1}, {k:'missed_tackle_pct', l:'MISS%', d:1, pct:true},
  ];
}

function _dwTitleForSeason(season, rec, extra){
  const tm = rec && rec.team ? rec.team : '';
  const lg = tm ? NFL_LOGO(tm) : '';
  const teamTag = tm ? ` <span class="pcard-season-team">· ${lg?`<img src="${lg}" class="pcard-season-logo" onerror="this.style.display='none'">`:''}${tm}</span>` : '';
  return `<div class="pcard-season-title">${season}${teamTag}${extra||''}</div>`;
}
// The totals over the shared week window, built from the rows inside it the way the builder
// builds the season's (def_weekly in src/nflverse/nflverse.py): the counting stats add; the
// four rates the builder averages week by week (passer rating allowed, aDOT, missed-tackle %,
// snap share) are the mean of the window's weeks that carry them; the pressure rate is
// pressures per pass-rush snap over the weeks carrying both, five snaps or more. `games` is
// the weeks PFR charted, `gp` the weeks he took a snap — the same pair the season carries.
const _DW_SUM=['targets','cmp_allowed','yds_allowed','td_allowed','yac_allowed','blitzes','hurries','qb_hits','sacks','pressures',
  'tackles','missed_tackles','ints','tackles_solo','tfl','pd','ff','def_td','snaps','pass_snaps'];
const _DW_MEAN=['rating_allowed','adot','missed_tackle_pct','snap_pct'];
function _dwWindowTotals(rec, win){
  const rows=(rec.weeks||[]).filter(w=>win.has(w.week));
  const t={ gp:rows.length, games:rows.filter(w=>['tackles','targets','pressures','sacks'].some(f=>w[f]!=null)).length };
  for(const f of _DW_SUM){ const v=pcardWSum(rows, f); if(v!=null) t[f]=Math.round(v*100)/100; }
  for(const f of _DW_MEAN){
    const vals=rows.map(w=>w[f]).filter(v=>v!=null && Number.isFinite(Number(v)));
    if(vals.length) t[f]=Math.round(vals.reduce((a,b)=>a+Number(b),0)/vals.length*100)/100;
  }
  let prs=0, ps=0;
  rows.forEach(w=>{ if(w.pressures!=null && w.pass_snaps!=null){ prs+=Number(w.pressures)||0; ps+=Number(w.pass_snaps)||0; } });
  if(ps>=5) t.prs_rate=Math.round(prs/ps*1000)/10;
  return t;
}
// What a windowed total cell says about itself.
function _dwWindowTip(key, win){
  if(_DW_MEAN.indexOf(key)>=0) return `${pcardWeekLabelCap(win)}: the mean of the weeks' values, the way the season figure is built`;
  if(key==='prs_rate') return `${pcardWeekLabelCap(win)}: pressures per pass-rush snap over the weeks carrying both (five snaps or more)`;
  return `${pcardWeekLabelCap(win)}: added over the weeks`;
}

function renderPcardDefWeekly(pid){
  const who=_pcardDefWho(pid);
  const seasons=pcardDefWeeklySeasons(who);
  if(!seasons.length) return '<div class="pcard-loading">No nflverse defensive weekly data for this player.</div>';
  const meta=(typeof sleeperPlayers!=='undefined'&&sleeperPlayers&&sleeperPlayers[pid])||{};
  const notePlayer=noteTargetFromArgs(pid, meta.pos||'', meta.team||'');
  const seasonBlocks = [];
  for(const season of seasons){
    const rec=defWeeklyRec(season, who);
    if(!rec || !Array.isArray(rec.weeks) || !rec.weeks.length) continue;
    const cols=_dwCols(rec.group||'DB');
    const colHead = cols.map(c=>`<th>${c.l}</th>`).join('');
    // The shared week window (64b-pcard-weeks.js): rows outside it dim, totals come from inside.
    const win=(typeof pcardWeekWindow==='function') ? pcardWeekWindow(season) : null;
    const bodyRows = rec.weeks.map(w=>{
      const outCls=(win && !win.has(w.week)) ? ' class="pcard-out-row"' : '';
      const ol = w.opp ? NFL_LOGO(w.opp) : '';
      const opp = w.opp
        ? `<span class="pcard-opp-inner"><span class="pcard-vs">vs</span>${ol?`<img src="${ol}" class="pcard-opp-logo" onerror="this.style.display='none'">`:''}<span>${w.opp}</span></span>`
        : '–';
      const cells = cols.map(c=>{
        const v = w[c.k];
        const cls = _dwCellClass(c.k, v, rec.group);
        const txt=v==null?'–':_dwNum(v, c.d, c.pct)+(c.unit||'');
        return `<td class="pcard-cell ${cls}">${noteWrapHtml(escHtml(txt), { label:c.l, value:txt, source:'def_weekly', statKey:c.k, context:`${season} wk ${w.week||''} · ${w.opp?`vs ${w.opp}`:'—'}`, player:notePlayer, team:notePlayer.team }, 'note-tag-hit')}</td>`;
      }).join('');
      return `<tr${outCls}><td class="pcard-wk">${w.week||''}</td><td class="pcard-opp home">${opp}</td>${cells}</tr>`;
    }).join('');
    // The season in progress: his team's remaining games, opponent shown, every cell blank.
    const futTeam = rec.team || meta.team || '';
    const futureRows = (futTeam && typeof tcIsLiveSeason==='function' && tcIsLiveSeason(season) && typeof pcardFutureRowsHTML==='function')
      ? pcardFutureRowsHTML(futTeam, Math.max(0, ...rec.weeks.map(w=>Number(w.week)||0)), cols.map(()=>'<td class="pcard-cell bye">–</td>').join('')) : '';
    const totals = win ? _dwWindowTotals(rec, win) : (rec.totals||{});
    const totCells = cols.map(c=>{
      const v=totals[c.k];
      const txt=v==null?'–':_dwNum(v,c.d,c.pct)+(c.unit||'');
      return `<td class="pcard-cell pcard-total-cell"${win?` title="${escAttr(_dwWindowTip(c.k, win))}"`:''}>${noteWrapHtml(escHtml(txt), { label:c.l, value:txt, source:'def_weekly_total', statKey:c.k, context:win?`${season} ${win.label} totals`:`${season} totals`, player:notePlayer, team:notePlayer.team }, 'note-tag-hit')}</td>`;
    }).join('');
    // games = weeks PFR charted; gp = weeks he actually took a snap. When they differ, say so:
    // "9/16g" is honest where a bare "16g" would imply every row carries stats.
    const gp = totals.gp!=null ? totals.gp : rec.weeks.length;
    const ch = totals.games!=null ? totals.games : rec.weeks.length;
    const gLbl = (gp && ch && gp!==ch) ? `${ch}/${gp}g` : `${ch||gp}g`;
    const gTip = ((gp && ch && gp!==ch)
      ? `Played ${gp} games; PFR charted advanced stats in ${ch}. Uncharted weeks still appear (snap share proves he played) but their stat cells are blank.`
      : `${ch||gp} games played`) + (win ? ` · ${win.label}` : '');
    const totalRow = (win && !gp)
      ? `<tr class="pcard-total-row"><td class="pcard-wk">TOT</td><td class="pcard-opp">0g</td><td class="pcard-cell pcard-total-cell pcard-total-none" colspan="${cols.length}">no games played in ${escHtml(win.label)}</td></tr>`
      : `<tr class="pcard-total-row"><td class="pcard-wk">TOT</td><td class="pcard-opp" title="${gTip}">${gLbl}</td>${totCells}</tr>`;
    seasonBlocks.push(`<div class="pcard-season">
      ${_dwTitleForSeason(season, rec, win ? pcardWeekTagHTML(win, 'Totals') : '')}
      <div class="pcard-table-scroll"><table class="pcard-table">
        <thead><tr><th class="pcard-th-wk">WK</th><th>OPP</th>${colHead}</tr></thead>
        <tbody>${bodyRows}${futureRows}${totalRow}</tbody>
      </table></div>
    </div>`);
  }
  if(!seasonBlocks.length) return '<div class="pcard-loading">No defensive weekly rows for this player.</div>';
  return `<div class="dw-wrap">${seasonBlocks.join('')}<div class="pcard-src">nflverse · Pro Football Reference's charting ${(typeof tcInfoBtn==='function')?tcInfoBtn('def_weekly_src','Where these numbers come from — and why PFF’s pressures run higher'):''}</div></div>`;
}
// The ⓘ under the table. Pressures are the question it gets asked most: PFF and Next Gen
// Stats chart a pressure by their own rules and post two to three times PFR's count for the
// same edge rusher, so a card reading 8 beside a site reading 25 looks broken when it is not.
TC_INFO_BOOK.def_weekly_src={title:'Defensive stats: the source', body:`
  <p>Every advanced column here — <b>PRS</b>, <b>HUR</b>, <b>HIT</b>, <b>BLZ</b>, the coverage columns, <b>MISS</b> — is <b>Pro Football Reference’s charting</b>, delivered through nflverse. Tackles, TFL, PD, FF and INT are the box score; snap share is the participation file.</p>
  <p><b>A pressure here is PFR’s pressure</b>: a hurry, a hit on the quarterback, or a sack, as PFR charts it. PRS is the sum of HUR, HIT and SACK. PFF and Next Gen Stats chart pressures by their own rules and routinely post two to three times PFR’s number for the same player — an edge rusher at 25 on PFF is often 8 to 10 here. Neither of those feeds is public, so the card carries PFR’s, and ranks and colours compare players on the same scale.</p>
  <p><b>PRS%</b> is the rate those sites actually judge a rusher by: PFR’s pressures per pass-rush snap. A pass-rush snap is a dropback he was on the field for — counted exactly once nflverse’s participation file posts for the season, and until then estimated as his defensive snaps × the share of his team’s defensive plays that were dropbacks that week. A week needs 5 such snaps for a rate; the season rate pools the weeks. Among 2026 linemen the median is about 5.7% and the upper quarter 7.4%, so 8%+ reads green.</p>
  <p class="tc-info-sub">A week PFR has not charted yet shows blank advanced cells; the snap share still proves he played. PFR’s charting lands within a day or two of the game.</p>`};
