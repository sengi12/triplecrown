// ─────────────────────────────────────────────────────────────────────────────
// College prospect panel (rookie player cards — and every projected veteran drafted since 2015)
// ─────────────────────────────────────────────────────────────────────────────
// A rookie has no NFL snaps, so their card's NFL tab is empty and the College tab has
// historically shown a raw ESPN box score — attempts, yards, TDs, longs. Those numbers can't
// answer the only question that matters about a prospect: is that good?
//
// This panel sits above the ESPN game logs on the College tab and answers it, from the seed's
// `cfb` block (build_seed.py --cfb, built by src/cfb/). Each headline metric is shown as a
// percentile against every drafted player at the same position from the 2018-2025 classes, so
// "25% dominator" reads as "51st percentile" — median, not the star number it looks like.
//
// EVERY NUMBER HERE IS NOTE-TAGGABLE. Percentiles, season stats, the summary line and the
// school itself all carry data-noteable attributes, so any of them can be attached to a player
// note the same way rankings and OL-card stats are. Percentile rows and season cells tag the
// PERCENTILE and the RAW STAT respectively, which are different claims about the same player —
// "84th percentile target share" and "95 targets" are both worth being able to cite.
//
// DEGRADES TO NOTHING. Roughly 3% of rookies have no CFBD coverage at all (D2/D3/NAIA/Ivy),
// and a seed built before --cfb existed has no block. In both cases every function here
// returns '' and the College tab renders exactly as it did before — the ESPN gamelog below is
// never replaced, only preceded.

// ── Lazy per-game logs ───────────────────────────────────────────────────────
// Season lines and percentiles ride inline in the main seed (~81 KB gzipped); the per-game
// logs are ~60% of the payload and only matter once a specific rookie's card is open, so they
// follow def_weekly's pattern and live in a sidecar fetched on first use.
const _CFB_LOGS_URL = 'seeds/triplecrown_seed.cfb_logs.json';
let _cfbLogsLoaded = false;
let _cfbLogsPromise = null;

function resetCfbLazy(){
  _cfbLogsLoaded = false;
  _cfbLogsPromise = null;
  CFB_LOGS = (typeof SEED_CFB_LOGS!=='undefined') ? SEED_CFB_LOGS : {};
}

function cfbLogsReady(){
  return _cfbLogsLoaded || !!(CFB_LOGS && Object.keys(CFB_LOGS).length);
}

function ensureCfbLogs(){
  if(cfbLogsReady()) return Promise.resolve(true);
  if(_cfbLogsPromise) return _cfbLogsPromise;
  _cfbLogsPromise = (async()=>{
    try{
      const raw = await fetchSeedJson(_CFB_LOGS_URL);
      if(!raw) return false;
      CFB_LOGS = raw;
      _cfbLogsLoaded = true;
      return true;
    }catch(e){ return false; }
  })();
  return _cfbLogsPromise;
}

// ── Lookup ───────────────────────────────────────────────────────────────────
function cfbProfile(pid){
  // A draft prospect's profile comes from the prospect board, in the same shape.
  if(typeof isProspectPid==='function' && isProspectPid(pid)) return prospectProfile(pid);
  const players = CFB && CFB.players;
  if(!players) return null;
  return players[String(pid)] || null;
}

function cfbHasProfile(pid){ return !!cfbProfile(pid); }

// ── Note tagging ─────────────────────────────────────────────────────────────
// Full names for the season-table columns. The table headers are abbreviated to fit a phone;
// a note that just said "TGT" a month later would be useless, so tags carry the long form.
const _CFB_STAT_LABELS = {
  games:'College games', att:'College pass attempts', comp:'College completions',
  pass_yds:'College passing yards', pass_td:'College passing TDs', int:'College interceptions',
  ypa:'College yards per attempt', rushes:'College carries', rush_yds:'College rushing yards',
  rush_td:'College rushing TDs', ypc:'College yards per carry',
  epa_play:'College EPA per play', succ:'College success rate',
  expl_rate:'College explosive rate', stuff_rate:'College stuff rate',
  rush_share:'College rush share', tgt:'College targets', tgt_share:'College target share',
  rec:'College receptions', rec_yds:'College receiving yards', rec_td:'College receiving TDs',
  ypr:'College yards per reception', dominator:'College dominator rating',
  scrim_share:'College scrimmage-yards share',
  yptpa:'College yards per team pass attempt',
};

function _cfbStatLabel(key){ return _CFB_STAT_LABELS[key] || (CFB.labels && CFB.labels[key]) || key; }

// Shared note metadata for everything in this panel. `source` is distinct from the ESPN gamelog
// below it so a note records which of the two it came from.
function _cfbNoteBase(prof, pid){
  const team = (typeof pcardState!=='undefined' && pcardState && pcardState.team) || '';
  return {
    source: 'cfb_prospect',
    team: team,
    relevance: prof.pos,
    player: (typeof noteTargetFromArgs==='function')
      ? noteTargetFromArgs(pid, prof.pos, team) : null,
  };
}

function _cfbTagAttrs(meta){
  return (typeof noteTagAttrs==='function') ? noteTagAttrs(meta) : '';
}

// ── Rendering ────────────────────────────────────────────────────────────────
// Percentile → color band. Deliberately the same green/yellow/red vocabulary the gamelog
// cells already use, so one card doesn't speak two visual languages.
function _cfbPctClass(v){
  if(v==null) return '';
  if(v>=80) return 'cfb-elite';
  if(v>=60) return 'cfb-good';
  if(v>=40) return 'cfb-avg';
  if(v>=20) return 'cfb-poor';
  return 'cfb-bad';
}

// The attributes go straight onto the existing value/label divs rather than wrapping them in a
// span: this row is a CSS grid, and an extra element between the grid and its children would
// collapse the column alignment.
function _cfbBar(label, pct, raw, meta){
  const cls = _cfbPctClass(pct);
  const w = Math.max(2, Math.min(100, pct));
  const shown = Math.round(pct);
  const rawTxt = raw==null ? '' : ` (${_cfbNum(raw)})`;
  const cellMeta = meta && Object.assign({}, meta, {
    label: `${label} percentile`,
    value: `${_cfbOrdinal(shown)} percentile${rawTxt}`,
  });
  const attrs = cellMeta ? _cfbTagAttrs(cellMeta) : '';
  return `<div class="cfb-bar-row">
      <div class="cfb-bar-label">${escHtml(label)}</div>
      <div class="cfb-bar-track"><div class="cfb-bar-fill ${cls}" style="width:${w}%"></div></div>
      <div class="cfb-bar-val ${cls} note-tag-hit"${attrs}>${shown}</div>
    </div>`;
}

// Ordinal suffix for the plain-English summary line ("84th percentile").
function _cfbOrdinal(n){
  n = Math.round(n);
  const t = n % 100;
  if(t>=11 && t<=13) return n + 'th';
  return n + ({1:'st', 2:'nd', 3:'rd'}[n % 10] || 'th');
}

// The season table. Columns differ by position because the interesting numbers do.
const _CFB_SEASON_COLS = {
  QB: [['games','G'], ['att','ATT'], ['comp','CMP'], ['pass_yds','YDS'], ['pass_td','TD'],
       ['int','INT'], ['ypa','Y/A'], ['epa_play','EPA/DB'], ['succ','SUCC%'],
       ['rushes','RU'], ['rush_yds','RUYDS'], ['rush_td','RUTD']],
  RB: [['games','G'], ['rushes','ATT'], ['rush_yds','YDS'], ['rush_td','TD'], ['ypc','Y/C'],
       ['epa_play','EPA/RU'], ['succ','SUCC%'], ['expl_rate','EXPL%'], ['stuff_rate','STUFF%'],
       ['rush_share','RU%'], ['tgt','TGT'], ['rec_yds','RECYDS'], ['dominator','DOM%']],
  WR: [['games','G'], ['tgt','TGT'], ['rec','REC'], ['rec_yds','YDS'], ['rec_td','TD'],
       ['ypr','Y/R'], ['epa_play','EPA/TGT'], ['succ','SUCC%'], ['dominator','DOM%'],
       ['tgt_share','TGT%'], ['yptpa','YPTPA']],
};
_CFB_SEASON_COLS.TE = _CFB_SEASON_COLS.WR;

function _cfbNum(v){
  if(v==null || v==='') return '–';
  if(typeof v!=='number') return escHtml(String(v));
  return Number.isInteger(v) ? String(v) : String(Math.round(v*100)/100);
}

// Row scope carries what's constant for a season (player, team, which season); each cell adds
// only the label/value/statKey that varies. That split is what noteScopeAttrs/noteCellHtml
// exist for, and it keeps a twelve-column row from repeating the player on every cell.
function _cfbSeasonTable(prof, pid, base){
  const cols = _CFB_SEASON_COLS[prof.pos];
  if(!cols) return '';
  const years = Object.keys(prof.seasons||{}).sort();
  if(!years.length) return '';
  const head = cols.map(c=>`<th>${c[1]}</th>`).join('');
  const rows = years.map(y=>{
    const s = prof.seasons[y] || {};
    const school = s.team || prof.college || '';
    const ctx = `${school}${school?' · ':''}${y} college season`;
    const scope = (typeof noteScopeAttrs==='function')
      ? noteScopeAttrs(Object.assign({}, base, { context: ctx })) : '';
    const tds = cols.map(c=>{
      const key = c[0], v = s[key];
      const txt = _cfbNum(v);
      if(v==null) return `<td>${txt}</td>`;   // nothing to cite in an empty cell
      const cell = (typeof noteCellHtml==='function')
        ? noteCellHtml(txt, { label:`${_cfbStatLabel(key)} (${y})`, value:txt,
                              source:'cfb_prospect', statKey:key }, 'note-tag-hit')
        : txt;
      return `<td>${cell}</td>`;
    }).join('');
    const teamTxt = school ? escHtml(school) : '–';
    return `<tr${scope}><th class="cfb-season-th">${escHtml(y)}<span class="cfb-season-team">${teamTxt}</span></th>${tds}</tr>`;
  }).join('');
  // CAREER row: counting stats sum; rates recompute from the sums where possible and
  // games-weight otherwise — a career line an injured season can't erase.
  const career = _cfbCareerRow(prof, cols);
  return `<div class="pcard-table-scroll"><table class="pcard-table cfb-table">
      <thead><tr><th class="cfb-season-th">SEASON</th>${head}</tr></thead>
      <tbody>${rows}${career}</tbody>
    </table></div>`;
}

// Career aggregation for the season table. SUM for counting stats; recomputed ratios where
// the numerator/denominator are both summable; games-weighted mean for the share/efficiency
// metrics whose denominators (team totals) we don't carry.
const _CFB_SUM_KEYS = new Set(['games','att','comp','pass_yds','pass_td','int','rushes',
  'rush_yds','rush_td','tgt','rec','rec_yds','rec_td']);
function _cfbCareerRow(prof, cols){
  const years = Object.keys(prof.seasons||{}).sort();
  if(years.length < 2) return '';   // one season IS the career — no duplicate row
  const sums={}, wsum={}, wtot={};
  years.forEach(y=>{
    const s=prof.seasons[y]||{}; const g=Number(s.games)||0;
    for(const k in s){
      const v=s[k]; if(typeof v!=='number') continue;
      if(_CFB_SUM_KEYS.has(k)) sums[k]=(sums[k]||0)+v;
      else if(g>0){ wsum[k]=(wsum[k]||0)+v*g; wtot[k]=(wtot[k]||0)+g; }
    }
  });
  const get=(k)=>{
    if(k in sums) return sums[k];
    if(k==='ypa')  return sums.att   ? sums.pass_yds/sums.att  : null;
    if(k==='ypc')  return sums.rushes? sums.rush_yds/sums.rushes: null;
    if(k==='ypr')  return sums.rec   ? sums.rec_yds/sums.rec   : null;
    if(wtot[k])    return wsum[k]/wtot[k];
    return null;
  };
  const tds = cols.map(c=>`<td>${_cfbNum(get(c[0]))}</td>`).join('');
  return `<tr class="cfb-career-row"><th class="cfb-season-th">CAREER<span class="cfb-season-team">${years.length} seasons</span></th>${tds}</tr>`;
}

// College logo lookup (ESPN NCAA CDN), from the seed-baked name→id map. '' when unmapped —
// callers fall back to the text name.
function cfbCollegeLogo(college){
  const m = (typeof CFB!=='undefined' && CFB && CFB.team_logos) || null;
  if(!m || !college) return '';
  const norm = (x)=>String(x).normalize('NFKD').replace(/[^a-zA-Z0-9]/g,'').toLowerCase();
  // Sleeper and ESPN disagree on qualifiers ('Miami (FL)' vs 'Miami') — try exact, then
  // parenthetical-stripped, then the pre-comma piece.
  const cands = [college, String(college).replace(/\s*\(.*?\)/g,''), String(college).split(',')[0]];
  for(const c of cands){
    const id = m[norm(c)];
    if(id) return `https://a.espncdn.com/i/teamlogos/ncaa/500/${id}.png`;
  }
  return '';
}

// The main entry point: the whole panel for one player, or '' when there's nothing to show.
function renderCfbProspect(pid){
  const prof = cfbProfile(pid);
  // A profile with no production seasons (a rookie lineman's, which carries only the unit
  // context the OL tab renders) has nothing for this panel.
  if(!prof || !prof.seasons || !Object.keys(prof.seasons).length) return '';
  const headline = (CFB.headline && CFB.headline[prof.pos]) || [];
  const labels = CFB.labels || {};
  const pct = prof.pct || {};
  const cls = (CFB.reference && CFB.reference.classes) || [];
  const refTxt = prof.ref_txt || (cls.length===2 ? `${cls[0]}–${cls[1]} draft classes` : 'past draft classes');
  const base = _cfbNoteBase(prof, pid);
  const finalSeason = (prof.seasons && prof.final && prof.seasons[prof.final]) || {};
  // The percentiles rank the REPRESENTATIVE season (seed's `rep`: the most recent one that
  // meets the reference pool's volume floor). An injury-shortened final year — JSN 2022,
  // 3 games — must not read as an all-zeros prospect, and must SAY which season is shown.
  const repYr = prof.rep || prof.final;
  const repSeason = (prof.seasons && repYr && prof.seasons[repYr]) || finalSeason;
  const repNote = (prof.rep && String(prof.rep)!==String(prof.final))
    ? `<div class="cfb-repnote">Final season ${escHtml(String(prof.final))} was ${finalSeason.games||0} game${(finalSeason.games||0)===1?'':'s'} — percentiles use his ${escHtml(String(repYr))} season (${repSeason.games||'?'} gm).</div>`
    : '';
  const pctCtx = `${prof.college||''}${prof.college?' · ':''}college percentile vs ${refTxt} (${repYr} season)`;

  const bars = headline.filter(m=>pct[m]!=null)
    .map(m=>_cfbBar(labels[m] || m, pct[m], repSeason[m],
                    Object.assign({}, base, { statKey:`pct_${m}`, context: pctCtx })))
    .join('');

  // A one-line plain-English read, using the position's leading metric. Percentile bars are
  // precise but not immediate; this says the thing out loud.
  let summary = '';
  const lead = headline.find(m=>pct[m]!=null);
  if(lead){
    const leadLabel = labels[lead] || lead;
    const inner = `<b class="${_cfbPctClass(pct[lead])}">${_cfbOrdinal(pct[lead])} percentile</b>`;
    const tagged = (typeof noteWrapHtml==='function')
      ? noteWrapHtml(inner, Object.assign({}, base, {
          label: `${leadLabel} percentile`,
          value: `${_cfbOrdinal(pct[lead])} percentile among ${prof.pos} prospects`,
          statKey: `pct_${lead}`,
          context: pctCtx,
        }), 'note-tag-hit')
      : inner;
    summary = `<div class="cfb-summary">${escHtml(leadLabel)} ranks ${tagged}
      among ${escHtml(prof.pos)} prospects${(prof.rep&&String(prof.rep)!==String(prof.final))?` (${escHtml(String(repYr))} season)`:''}.</div>`;
  }
  summary += repNote;

  // School/conference/final season: not a stat, but the thing a note most often needs to say
  // alongside one ("dominant, but in the MAC").
  // Veterans carry their draft class (profiles exist for every projected player drafted
  // since 2015, not only rookies), so the panel says whose college career this is.
  const clsTxt = prof.class ? `${prof.class} draft class` : '';
  const metaBits = [prof.college, prof.conf, prof.final ? (prof.board ? `${prof.final} season` : `final season ${prof.final}`) : '', clsTxt]
    .filter(Boolean);
  const metaTxt = metaBits.join(' · ');
  const metaInner = [
    prof.college ? escHtml(prof.college) : '',
    prof.conf ? `<span class="cfb-meta-sep">·</span>${escHtml(prof.conf)}` : '',
    prof.final ? `<span class="cfb-meta-sep">·</span>${prof.board?'':'final season '}${escHtml(prof.final)}${prof.board?' season':''}` : '',
    clsTxt ? `<span class="cfb-meta-sep">·</span>${escHtml(clsTxt)}` : '',
  ].join('');
  const metaTagged = (typeof noteWrapHtml==='function' && metaTxt)
    ? noteWrapHtml(metaInner, Object.assign({}, base, {
        label: 'College program', value: metaTxt, statKey: 'college_program',
        context: `${prof.college||''} college career`,
      }), 'note-tag-hit')
    : metaInner;

  // ── Fantasy relevance + combine (nflverse) ──────────────────────────────────
  // The HIGHLIGHTED row at the very top: the calibrated pre-NFL hit probability, so
  // card-to-card glances compare on one number. Below it, official combine percentiles.
  const pro = prof.prospect || null;
  let relevanceRow = '';
  let combineRows = '';
  if(pro){
    if(pro.prob!=null){
      const pp = Math.round(pro.prob*100);
      const ptl = pro.pctl!=null ? pro.pctl : pp;
      const cls2 = _cfbPctClass(ptl);
      const pickTxt = pro.projected ? `projected from ${prof.scout_src||'the scouting board'} rank ${pro.pick}` : (pro.pick!=null ? `pick ${pro.pick}` : 'undrafted');
      // Veterans keep the row for glance-comparison, framed honestly as their PRE-NFL read.
      const curCls = Number(CFB['class'])||null;
      const vet = prof.class && curCls && Number(prof.class) < curCls;
      // One word everywhere — the ⓘ owns the explanation, the bar owns the row.
      const relLabel = `PROSPECT${vet?` <span class="cfb-rel-vet">pre-NFL · '${String(prof.class).slice(2)}</span>`:''}`;
      const relInner = `<div class="cfb-rel-row" title="${pro.projected?`PROJECTED — assumes he is drafted where ${escAttr(prof.scout_src||'the scouting board')} ranks him (#${pro.pick}); age and testing are unknown until the spring. `:''}Calibrated probability of a top-12 (QB/TE) / top-24 (RB/WR) PPR season within 3 years — from draft capital, age and athletic testing">
        <div class="cfb-rel-label">${relLabel} ${(typeof tcInfoBtn==='function')?tcInfoBtn('prospect','How this number is built'):''}</div>
        <div class="cfb-bar-track cfb-rel-track"><div class="cfb-bar-fill ${cls2}" style="width:${Math.max(3,ptl)}%"></div></div>
        <div class="cfb-rel-val ${cls2}" title="${pp}% calibrated hit probability">${(typeof noteWrapHtml==='function')?noteWrapHtml(`${_cfbOrdinal(ptl)}`, Object.assign({}, base, {
          label:'Fantasy relevance', value:`${_cfbOrdinal(ptl)} percentile vs two decades of drafted ${prof.pos}s · ${pp}% hit probability (${pickTxt}${pro.age!=null?`, age ${pro.age}`:''})`,
          statKey:'prospect_prob', context:'pre-NFL model · drafted-cohort percentile',
        }), 'note-tag-hit'):`${_cfbOrdinal(ptl)}`}</div>
      </div>`;
      relevanceRow = relInner;
    }
    const CMB=[['forty','40 Yd'],['vertical','Vert'],['broad_jump','Broad'],['cone','3-Cone'],['shuttle','Shuttle'],['bench','Bench']];
    const rows = CMB.filter(([k])=>pro.pct && pro.pct[k]!=null)
      .map(([k,lb])=>_cfbBar(lb, pro.pct[k], pro.stats?pro.stats[k]:null,
        Object.assign({}, base, { statKey:`combine_${k}`, context:`NFL combine · percentile vs 2000+ ${prof.pos}s` })))
      .join('');
    if(rows) combineRows = `<div class="cfb-sec-label">COMBINE${pro.pick!=null?` · <span class="cfb-sec-pick">Pick ${pro.pick}</span>`:''}</div><div class="cfb-bars">${rows}</div>`;
    else if(pro.projected) combineRows = `<div class="cfb-sec-label cfb-sec-empty">Prospect grade assumes a pick near his ${escHtml(prof.scout_src||'scouting')} rank (#${pro.pick}) · age and combine testing arrive in the spring</div>`;
    else if(pro.prob!=null) combineRows = `<div class="cfb-sec-label cfb-sec-empty">No combine testing on record</div>`;
  }

  return `<div class="cfb-panel">
      ${relevanceRow}
      <div class="cfb-head">
        <div class="cfb-title">College production</div>
        <div class="cfb-meta">${metaTagged}</div>
      </div>
      ${summary}
      <div class="cfb-bars">${bars}</div>
      ${combineRows}
      ${_cfbSeasonTable(prof, pid, base)}
      <div class="pcard-src">College play-by-play via cfbfastR / CollegeFootballData; combine + draft via nflverse. No air yards, routes or snap data exists for college football.</div>
    </div>`;
}
if(typeof TC_INFO_BOOK!=='undefined'){
  TC_INFO_BOOK.prospect={title:'Prospect grade', body:`
    <b>A grade measuring this player's percentage chance of becoming fantasy-relevant</b>,
    shown as a percentile vs two decades of drafted players at the position —
    where this prospect's pre-NFL profile ranks among everyone who came before him (hover or
    tag for the underlying calibrated hit probability: a top-12 QB/TE / top-24 RB/WR PPR
    season within three years). Built from draft capital (by far the strongest signal), age
    at draft, weight-adjusted speed and jump burst — and for <b>QB</b> college success rate
    + completion % / for <b>TE</b> teammate-adjusted dominator + yards per team pass attempt,
    the two positions where the 2016–2022 study showed college production adds real signal
    beyond the draft slot (for RB/WR the scouts already priced it in). Calibrated so the
    probability means what it says; capped at 97% because no model gets certainty. A base
    rate, not a verdict: Trent Richardson scored high and busted. Combine bars are
    percentiles vs every combine at the position since 2000 (times inverted).`};
}
