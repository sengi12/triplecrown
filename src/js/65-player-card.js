// ── Player card modal ───────────────────────────────────────────────────────
// Clicking any player name opens a card showing per-game stats by season, colored
// green/yellow/red relative to positional expectations. QB is implemented first; other
// positions fall back to a generic set until their schemas are added.
//
// Each column: {key, label, get(row,ctx)->number|null, color(v)->'g'|'y'|'r'|'' , fmt}.
// Thresholds are per-GAME (weekly) values tuned to fantasy relevance; users can eyeball
// and we can adjust. Higher-is-better unless the color fn says otherwise (INT is inverted).
function _tri(v, goodAt, okAt){ // higher is better
  if(v==null) return '';
  if(v>=goodAt) return 'g';
  if(v>=okAt) return 'y';
  return 'r';
}
function _triLow(v, goodBelow, okBelow){ // lower is better (e.g. INT)
  if(v==null) return '';
  if(v<=goodBelow) return 'g';
  if(v<=okBelow) return 'y';
  return 'r';
}
// Column keys are unique per column (e.g. p_yd vs ru_yd vs re_yd) so a position can repeat a
// stat label like "YD"/"TD" across PASSING/RUSHING/RECEIVING groups. `label` is what shows.
const _C = {
  fpts: {key:'fpts', label:'FPTS', fmt:v=>v==null?'–':v.toFixed(1), color:v=>_tri(v,18,10)},
  snp:  {key:'snp',  label:'SNP%', fmt:v=>v==null?'–':Math.round(v), color:v=>_tri(v,70,45)},
  rank: {key:'rank', label:'RANK', fmt:v=>v==null?'–':v, color:v=>v==null?'':_triLow(v,12,28)},
};
const PCARD_SCHEMA = {
  QB: {
    group:[['FANTASY',3],['PASSING',10],['RUSHING',4]],
    cols:[
      {..._C.fpts, grp:0}, {..._C.snp, grp:0}, {..._C.rank, grp:0},
      {key:'p_att', label:'ATT', grp:1, color:v=>_tri(v,35,25)},
      {key:'p_cmp', label:'CMP', grp:1, color:v=>_tri(v,24,16)},
      {key:'p_cmp_pct',label:'PCT', grp:1, fmt: v => v == null ? '–':(typeof v === 'string'?(v.endsWith('%')?v:v+'%'):(Number.isFinite(v)&& Number.isInteger(v)?`${v}%`:`${Number(v).toFixed(1)}%`)),color: v => _tri(v,68,58)},
      {key:'p_yd',  label:'YD',  grp:1, color:v=>_tri(v,275,200)},
      {key:'p_air_yd',  label:'AIR',  grp:1, color:v=>_tri(v,150,100)},
      {key:'p_lng', label:'LNG', grp:1, color:v=>_tri(v,40,20)},
      {key:'p_rtg', label:'RTG', grp:1, fmt:v=>v==null?'–':(Number.isInteger(v)?v:v.toFixed(1)), color:v=>_tri(v,100,85)},
      {key:'p_rz_att',label:'RZ',  grp:1, color:v=>_tri(v,4,2)},
      {key:'p_td',  label:'TD',  grp:1, color:v=>_tri(v,2,1)},
      {key:'p_int', label:'INT', grp:1, color:v=>_triLow(v,0,1)},
      {key:'p_sack',label:'SACK',grp:1, color:v=>_triLow(v,1,3)},
      {key:'ru_att',label:'ATT', grp:2, color:()=>''},
      {key:'ru_yd', label:'YD',  grp:2, color:v=>_tri(v,40,15)},
      {key:'ru_ypc',label:'YPC', grp:2, fmt:v=>v==null?'–':(Number.isInteger(v)?v:v.toFixed(2)), color:v=>_tri(v,5,3.5)},
      {key:'ru_rz_att',label:'RZ', grp:2, color:v=>_tri(v,2,1)},
      {key:'ru_td', label:'TD',  grp:2, color:v=>_tri(v,1,0.5)},
    ],
  },
  RB: {
    group:[['FANTASY',3],['RUSHING',6],['RECEIVING',6]],
    cols:[
      {..._C.fpts, grp:0}, {..._C.snp, grp:0}, {..._C.rank, grp:0},
      {key:'ru_att',label:'ATT', grp:1, color:()=>''},
      {key:'ru_yd', label:'YD',  grp:1, color:v=>_tri(v,80,45)},
      {key:'ru_ypc',label:'YPC', grp:1, fmt:v=>v==null?'–':(Number.isInteger(v)?v:v.toFixed(2)), color:v=>_tri(v,4.5,3.5)},
      {key:'ru_lng',label:'LNG', grp:1, color:v=>_tri(v,20,10)},
      {key:'ru_rz_att',label:'RZ', grp:1, color:v=>_tri(v,2,1)},
      {key:'ru_td', label:'TD',  grp:1, color:v=>_tri(v,1,0.5)},
      {key:'re_tar',label:'TAR', grp:2, color:v=>_tri(v,5,3)},
      {key:'re_rec',label:'REC', grp:2, color:v=>_tri(v,4,2)},
      {key:'re_yd', label:'YD',  grp:2, color:v=>_tri(v,40,20)},
      {key:'re_ypt',label:'YPT', grp:2, fmt:v=>v==null?'–':(Number.isInteger(v)?v:v.toFixed(2)), color:v=>_tri(v,8,5)},
      {key:'re_ypc',label:'YPC', grp:2, fmt:v=>v==null?'–':(Number.isInteger(v)?v:v.toFixed(2)), color:v=>_tri(v,9,6)},
      {key:'re_td', label:'TD',  grp:2, color:v=>_tri(v,1,0.5)},
    ],
  },
  WR: {
    group:[['FANTASY',3],['RECEIVING',9],['RUSHING',4]],
    cols:[
      {..._C.fpts, grp:0}, {..._C.snp, grp:0}, {..._C.rank, grp:0},
      {key:'re_tar',label:'TAR', grp:1, color:v=>_tri(v,8,5)},
      {key:'re_rec',label:'REC', grp:1, color:v=>_tri(v,6,4)},
      {key:'re_yd', label:'YD',  grp:1, color:v=>_tri(v,80,50)},
      {key:'re_ypt',label:'YPT', grp:1, fmt:v=>v==null?'–':(Number.isInteger(v)?v:v.toFixed(2)), color:v=>_tri(v,9,6)},
      {key:'re_ypc',label:'YPC', grp:1, fmt:v=>v==null?'–':(Number.isInteger(v)?v:v.toFixed(2)), color:v=>_tri(v,14,10)},
      {key:'re_air',label:'AIR', grp:1, color:v=>_tri(v,80,40)},
      {key:'re_lng',label:'LNG', grp:1, color:v=>_tri(v,25,15)},
      {key:'re_rz_tgt',label:'RZ', grp:1, color:v=>_tri(v,2,1)},
      {key:'re_td', label:'TD',  grp:1, color:v=>_tri(v,1,0.5)},
      {key:'ru_att',label:'ATT', grp:2, color:()=>''},
      {key:'ru_yd', label:'YD',  grp:2, color:v=>_tri(v,20,8)},
      {key:'ru_ypc',label:'YPC', grp:2, fmt:v=>v==null?'–':(Number.isInteger(v)?v:v.toFixed(2)), color:v=>_tri(v,7,4)},
      {key:'ru_td', label:'TD',  grp:2, color:v=>_tri(v,1,0.5)},
    ],
  },
};
// TE uses the same schema as WR for now.
PCARD_SCHEMA.TE = PCARD_SCHEMA.WR;
// Format a Sleeper height (total inches as number/string, or an already-formatted string)
// into feet'inches" (e.g. 76 → 6'4"). Returns '–' if unknown.
function _fmtHeight(h){
  if(h==null||h==='') return '–';
  const s=String(h).trim();
  if(s.includes("'")) return s;                 // already like 6'4"
  const inches=parseInt(s,10);
  if(isNaN(inches)||inches<=0) return '–';
  return `${Math.floor(inches/12)}'${inches%12}"`;
}
// Pick the Sleeper positional-rank field that matches the currently-selected ranking format.
// Sleeper exposes pos_rank_std / pos_rank_half_ppr / pos_rank_ppr; superflex/dynasty formats
// have no dedicated rank, so we map them to their nearest points basis (ppr / half_ppr).
function pcardRankKey(){
  switch(rankFormat){
    case 'std': return 'pos_rank_std';
    case 'ppr': return 'pos_rank_ppr';
    case 'superflex': return 'pos_rank_ppr';       // SF is PPR-based in most leagues
    case 'dynasty': return 'pos_rank_half_ppr';
    case 'dynasty_superflex': return 'pos_rank_ppr';
    case 'half_ppr':
    default: return 'pos_rank_half_ppr';
  }
}
// Pull per-game values for a position from a Sleeper weekly stats row. Keys match the schema.
function pcardRowValues(pos, s, ctx){
  s = s||{};
  const ru_att=s.rush_att||0, ru_yd=s.rush_yd||0, ru_td=s.rush_td||0;
  const re_tar=s.rec_tgt||0, re_rec=s.rec||0, re_yd=s.rec_yd||0, re_td=s.rec_td||0;
  const base = { fpts: ctx.fpts, snp: ctx.snp, rank: ctx.rank };
  const rushing = {
    ru_att, ru_yd, ru_td,
    ru_ypc: ru_att>0 ? Math.round(ru_yd/ru_att*100)/100 : (ru_yd?0:null),
    ru_lng: s.rush_lng!=null ? s.rush_lng : null,
    ru_rz_att: s.rush_rz_att!=null ? s.rush_rz_att : 0,
  };
  const receiving = {
    re_tar, re_rec, re_yd, re_td,
    re_ypt: re_tar>0 ? Math.round(re_yd/re_tar*100)/100 : (re_yd?0:null),
    re_ypc: re_rec>0 ? Math.round(re_yd/re_rec*100)/100 : (re_yd?0:null),
    re_air: s.rec_air_yd!=null ? s.rec_air_yd : null,
    re_lng: s.rec_lng!=null ? s.rec_lng : null,
    re_rz_tgt: s.rec_rz_tgt!=null ? s.rec_rz_tgt : 0,
  };
  if(pos==='QB'){
    const pcmp=s.pass_cmp||0, patt=s.pass_att||0;
    return {...base,
      p_att: patt, p_cmp: pcmp, p_yd: s.pass_yd||0, p_air_yd: s.pass_air_yd||0, p_td: s.pass_td||0, p_int: s.pass_int||0,
      p_cmp_pct: (s.cmp_pct!=null) ? s.cmp_pct : (patt>0 ? Math.round(pcmp/patt*1000)/10 : null),
      p_lng: s.pass_lng!=null ? s.pass_lng : null,
      p_rtg: s.pass_rtg!=null ? s.pass_rtg : null,
      p_rz_att: s.pass_rz_att!=null ? s.pass_rz_att : 0,
      p_sack: s.pass_sack!=null ? s.pass_sack : 0,
      ...rushing };
  }
  if(pos==='RB' || pos==='WR' || pos==='TE'){
    return {...base, ...rushing, ...receiving};
  }
  return base;
}
// Compute a single game's fantasy points from the user's scoring settings.
function pcardFptsFromStats(s, scoringOverride){
  s=s||{}; const sc=scoringOverride||scoringSettings;
  let pts=0;
  // `mult` is the *_yards_points multiplier calcFpts already applies; a league that scores no
  // points for yards carries 0 there (see applySleeperScoring).
  const perYd=(ydPer, yd, mult)=> (ydPer&&ydPer>0)? (yd/ydPer)*(mult!=null?mult:1) : 0;
  pts += perYd(sc.passing_yards_yardage, s.pass_yd||0, sc.passing_yards_points);
  pts += (s.pass_td||0)*(sc.passing_touchdowns||0);
  pts += (s.pass_int||0)*(sc.interceptions_thrown||0);
  pts += perYd(sc.rushing_yards_yardage, s.rush_yd||0, sc.rushing_yards_points);
  pts += (s.rush_td||0)*(sc.rushing_touchdowns||0);
  pts += perYd(sc.receiving_yards_yardage, s.rec_yd||0, sc.receiving_yards_points);
  // Same TE-premium bonus calcFpts applies to season projections (s.pos is stamped by
  // pcardSeasonRows); a TEP league previously undercounted every TE game here.
  pts += (s.rec||0)*((sc.receptions||0) + (String(s.pos||'').toUpperCase()==='TE' ? (sc.receptions_te_bonus||0) : 0));
  pts += (s.rec_td||0)*(sc.receiving_touchdowns||0);
  pts += (s.pass_att!=null?(s.pass_att*(sc.passing_attempts||0)):0);
  pts += (s.pass_cmp!=null?(s.pass_cmp*(sc.passing_completions||0)):0);
  pts += (s.rush_att!=null?(s.rush_att*(sc.rushing_attempts||0)):0);
  pts += (s.fum_lost||0)*(sc.fumbles_lost||0);
  // Sleeper's week row splits the conversions by how they were scored; the league scores
  // them alike. Left out, a 2-pt catch read as a plain catch and the week came up 2 short.
  pts += ((s.pass_2pt||0)+(s.rush_2pt||0)+(s.rec_2pt||0))*(sc.two_point_conversions||0);
  pts += (s.fum||0)*(sc.fumbles||0);
  return Math.round(pts*100)/100;
}
// Fixed full-PPR scoring the consistency benchmarks are defined in. The grade is meant to
// read the same in every league, so it is scored here rather than in the league's settings
// (a half-PPR or standard league was silently grading every receiver against a bar set one
// format higher than his points were computed in).
const PCARD_PPR_SCORING = {
  passing_yards_yardage:25, passing_yards_points:1, passing_touchdowns:4, interceptions_thrown:-2,
  passing_attempts:0, passing_completions:0,
  rushing_yards_yardage:10, rushing_yards_points:1, rushing_touchdowns:6, rushing_attempts:0,
  receiving_yards_yardage:10, receiving_yards_points:1, receiving_touchdowns:6, receptions:1, receptions_te_bonus:0,
  fumbles_lost:-2, two_point_conversions:2, fumbles:0,
};
// A game the player barely took part in (left hurt early, mop-up, Week 18 kneel-downs) is
// not evidence about his consistency. Sleeper gives offensive snaps per week; below this
// many the week is shown in the log but kept out of the grade.
const PCARD_CONSISTENCY_MIN_SNAPS = 10;
function pcardGameCountsForConsistency(r){
  if(!r || r.bye || !(r.gp>0) || !Number.isFinite(r.fpts)) return false;
  const st=r.stats||{};
  if(st.off_snp!=null && Number.isFinite(Number(st.off_snp)) && Number(st.off_snp) < PCARD_CONSISTENCY_MIN_SNAPS) return false;
  return true;
}

let pcardOpen=false;
let pcardNavStack = [];
let pcardRestoreState = null;
let pcardSuppressNavPush = false;

function pcardCaptureNavState(){
  if(!pcardState) return null;
  return {
    pid: pcardState.pid,
    pos: pcardState.posc,
    team: pcardState.team || '',
    mode: pcardStatsMode,
    routeSeason: pcardRouteSeason,
    qbPassingSeason: pcardQbPassingSeason,
    rbFanSeason: pcardRbFanSeason,
    olSeason: pcardOlSeason,
    qbOlSeason: (typeof pcardQbOlSeason!=='undefined') ? pcardQbOlSeason : null,
  };
}

function pcardBackButtonHTML(){
  if(!pcardNavStack.length) return '';
  // A lineman's card has its own tabs now; it opens as a card in its own right, not a
  // drill-down to step back out of.
  if(pcardState && pcardState.isOl) return '';
  return `<button class="pcard-back" onclick="pcardGoBack()" aria-label="Back">${typeof TC_ICON==='function'?TC_ICON('undo'):'←'}</button>`;
}

function openPlayerCardFromCard(nameOrId, pos, team){
  if(pcardState){
    const snap = pcardCaptureNavState();
    if(snap && String(snap.pid)!==String(nameOrId)) pcardNavStack.push(snap);
  }
  // openPlayerCard() also has a generic "push current card" path; suppress it so
  // in-card drilldowns only push once (prevents back-stack duplication bugs).
  pcardSuppressNavPush = true;
  openPlayerCard(nameOrId, pos, team);
}

function pcardGoBack(){
  if(!pcardNavStack.length) return;
  const prev = pcardNavStack.pop();
  if(!prev) return;
  pcardRestoreState = prev;
  pcardSuppressNavPush = true;
  openPlayerCard(prev.pid, prev.pos, prev.team);
}
// Player-card image fallback: walk the pipe-separated data-fallbacks (ESPN headshots) when the
// current src 404s, then hide once exhausted.
function pcardImgFallback(img){
  const list=(img.dataset.fallbacks||'').split('|').filter(Boolean);
  if(list.length){ img.dataset.fallbacks=list.slice(1).join('|'); img.onerror=function(){pcardImgFallback(this);}; img.src=list[0]; }
  else { img.onerror=null; img.style.visibility='hidden'; }
}
// Once the ESPN athlete id is known, point the hero photo at that league's ESPN headshot — used
// for rookies whose Sleeper record has no espn_id (so the shell couldn't queue it up front).
function pcardApplyEspnHeadshot(aid, league){
  if(!aid) return;
  const img=document.querySelector('#pcardOverlay .pcard-hero-img'); if(!img) return;
  const other = league==='nfl' ? 'college-football' : 'nfl';
  const urls=[ESPN_HEADSHOT(league,aid), ESPN_HEADSHOT(other,aid)];
  if(img.style.visibility==='hidden'){
    img.style.visibility=''; img.dataset.fallbacks=urls.slice(1).join('|'); img.onerror=function(){pcardImgFallback(this);}; img.src=urls[0];
  } else {
    img.dataset.fallbacks=urls.join('|');   // queue ESPN as the next fallback if the primary later fails
  }
}
// Build a safe attribute string for openPlayerCard(...) — single-quoted JS args so it can sit
// inside a double-quoted onclick="" attribute without breaking it. Escapes quotes/backslashes.
function pcardArg(s){
  return "'" + String(s==null?'':s).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/"/g,'&quot;') + "'";
}
function pcardOnclick(idOrName, pos, team){
  return `openPlayerCard(${pcardArg(idOrName)},${pcardArg(pos)},${pcardArg(team)})`;
}

function pcardPosCompatible(wantPos, gotPos){
  const w = String(wantPos||'').toUpperCase();
  const g = String(gotPos||'').toUpperCase();
  if(!w || !g) return true;
  if(w===g) return true;
  const ol = new Set(['OL','OT','OG','G','T','C','LT','LG','RG','RT']);
  if(ol.has(w) && ol.has(g)) return true;
  return false;
}

function resolvePlayerIdLoose(name, pos, team){
  if(!name || !sleeperPlayers) return null;
  const raw = String(name||'').trim();
  if(!raw) return null;
  const bits = raw.split(/\s+/).filter(Boolean);
  const first = normName(bits[0]||'');
  // the SURNAME, not the last word: "Gardner Minshew II" ends in a suffix
  const lastOf = (n)=> normName((typeof tcLastName==='function' ? tcLastName(n) : String(n||'').split(/\s+/).slice(-1)[0]) || '');
  const last = lastOf(raw);
  if(!last) return null;
  const teamHint = String(team||'').toUpperCase() || String(currentTeam||'').toUpperCase();
  // Same rule as a play's names (gcFindAth): a man whose first initial fits always beats a
  // namesake whose initial does not, whatever team the hint names. Without that, "T. Hunter"
  // opened from a Texans page scored Danielle Hunter (team) over Travis Hunter (initial).
  // A namesake with the wrong initial is taken only when nobody fits AND he is the only one
  // the team hint leaves — a nickname ("Hollywood Brown" for Marquise).
  let bestPid = null, bestScore = -1;      // initial agrees (or the name gave none)
  let missPid = null, missN = 0;           // initial disagrees, on the hinted team
  for(const pid in sleeperPlayers){
    const p = sleeperPlayers[pid] || {};
    const pLast = p.last_name ? normName(p.last_name) : lastOf(p.name);
    if(!pLast || pLast!==last) continue;
    const pPos = p.pos || p.position || '';
    if(!pcardPosCompatible(pos, pPos)) continue;
    const pFirst = normName(p.first_name || String(p.name||'').split(/\s+/)[0] || '');
    const onTeam = !!teamHint && String(p.team||'').toUpperCase()===teamHint;
    if(first && pFirst && pFirst[0]!==first[0]){
      if(onTeam){ missN++; missPid = pid; }
      continue;
    }
    let score = 0;
    if(first && pFirst===first) score += 4;
    else if(first && pFirst) score += 2;
    if(onTeam) score += 3;
    if(p.active===true) score += 1;
    if(score > bestScore){
      bestScore = score;
      bestPid = pid;
    }
  }
  if(bestScore >= 3) return bestPid;
  return (bestPid===null && missN===1) ? missPid : null;
}

function openPlayerCard(nameOrId, pos, team){
  // Ensure the Sleeper player map is available (needed for metadata + id resolution).
  if(!sleeperPlayers){
    loadSleeperPlayers(true).then(()=>openPlayerCard(nameOrId,pos,team)).catch(()=>{
      toast('Player data still loading — try again in a moment','err');
    });
    return;
  }
  // Resolve a player_id: accept an id directly, or resolve from name(+pos).
  let pid = null;
  // A team defense is addressed by its team abbreviation (PIT, SF…), which has no numeric
  // Sleeper id — carry it through as-is so the D/ST card can fetch by team.
  if(pos==='DEF'){
    // A team defense is addressed by its team code. Call sites variously pass the code
    // ('PIT'), the display name ('Pittsburgh Steelers D/ST'), or a snapshot row whose id
    // lives in a different field — so accept a code in either the id OR the team argument.
    const asCode = String(nameOrId||'').toUpperCase();
    pid = /^[A-Z]{2,4}$/.test(asCode) ? asCode
        : (team && /^[A-Z]{2,4}$/.test(String(team).toUpperCase()) ? String(team).toUpperCase() : null);
  }
  else if(typeof isProspectPid==='function' && isProspectPid(nameOrId)){
    // A draft prospect (cfb<ESPN college id>): not in Sleeper's map, so he is added to it
    // from the prospect board, which may still be on its way down.
    if(!prospectEnsure(nameOrId)){
      if(typeof PROSPECTS!=='undefined' && !PROSPECTS && typeof ensureProspectBoard==='function'){
        ensureProspectBoard().then(ok=>{ if(ok && prospectEnsure(nameOrId)) openPlayerCard(nameOrId,pos,team); else toast('No stats available for that player','err'); });
      } else toast('No stats available for that player','err');
      return;
    }
    pid = String(nameOrId);
  }
  else if(nameOrId && /^\d+$/.test(String(nameOrId))) pid = String(nameOrId);
  else pid = resolvePlayerId(nameOrId, pos) || resolvePlayerIdLoose(nameOrId, pos, team);
  if(!pid){ toast('No stats available for that player','err'); return; }
  if(!pcardSuppressNavPush && pcardOpen && pcardState){
    const snap = pcardCaptureNavState();
    if(snap && String(snap.pid)!==String(pid)) pcardNavStack.push(snap);
  }
  if(!pcardOpen && typeof tcNavCardOpened==='function') tcNavCardOpened();
  pcardOpen=true;
  pcardSuppressNavPush = false;
  _pcardLockPage(true);
  if(typeof _pcardDockAdd==='function') _pcardDockAdd(pid, pos, team);   // before the shell replaces pcardState
  renderPlayerCardShell(pid, pos, team);
  if(typeof _pcardDockRender==='function') _pcardDockRender();
  if(typeof pcardLeaguesOnOpen==='function') pcardLeaguesOnOpen(pid);
  loadPlayerCardData(pid, pos, team);
}
// The phone's season menu folds on a tap anywhere else (capture phase: the card itself
// stops click propagation, so a bubbling listener on the document would never hear it).
if(typeof document!=='undefined' && document && typeof document.addEventListener==='function'){
  document.addEventListener('click', (e)=>{
    const open = document.querySelector && document.querySelector('.pcard-season-pick.open');
    if(open && !(e && e.target && e.target.closest && e.target.closest('.pcard-season-pick'))) open.classList.remove('open');
  }, true);
}
// ── Swipe-down to close (touch) ──────────────────────────────────────────────
// Standard mobile sheet behaviour: drag the card down and it closes. The drag must begin on
// the HERO — that area doesn't scroll, so the gesture can never compete with the gamelog
// underneath it. Pointer events aren't used because they'd also capture mouse drags on
// desktop, where the close button is the right affordance.
function attachPcardSwipe(cardEl){
  if(!cardEl || cardEl._swipeWired) return;
  cardEl._swipeWired = true;
  const CLOSE_AT = 110;     // px dragged before it dismisses
  let y0=null, dy=0, dragging=false;
  const reset = (anim)=>{
    cardEl.style.transition = anim ? 'transform .18s ease-out' : '';
    cardEl.style.transform = '';
    if(anim) setTimeout(()=>{ cardEl.style.transition=''; }, 200);
  };
  cardEl.addEventListener('touchstart', e=>{
    if(e.touches.length!==1){ dragging=false; y0=null; return; }
    // The drag must START ON THE HERO. That region doesn't scroll, so a downward swipe there is
    // unambiguous — whereas starting inside the body would fight the gamelog's own scrolling
    // (and a scrollTop check still misbehaves with momentum/overscroll on iOS).
    const onHero = e.target && e.target.closest && e.target.closest('.pcard-hero');
    const onControl = e.target && e.target.closest && e.target.closest('.pcard-back,.pcard-close,.pcard-ktc');
    if(!onHero){ dragging=false; y0=null; return; }
    if(onControl){ dragging=false; y0=null; return; }
    y0 = e.touches[0].clientY; dy=0; dragging=true;
    cardEl.style.transition='';
  }, {passive:true});
  // NON-PASSIVE on purpose. A passive listener cannot call preventDefault(), which meant the
  // browser kept running its own gesture underneath the drag — pull-to-refresh at the top of
  // the page, and scrolling the content behind the card. Claiming the gesture here stops both.
  cardEl.addEventListener('touchmove', e=>{
    if(!dragging || y0==null) return;
    dy = e.touches[0].clientY - y0;
    if(dy<=0){ cardEl.style.transform=''; return; }
    // We own this gesture now: suppress native scroll / pull-to-refresh for the whole drag.
    if(e.cancelable) e.preventDefault();
    // 1:1 with the finger — the sheet is attached to the thumb, no fading, no resistance.
    cardEl.style.transform = `translateY(${dy.toFixed(1)}px)`;
  }, {passive:false});
  const finish = ()=>{
    if(!dragging){ return; }
    dragging=false; y0=null;
    if(dy > CLOSE_AT){
      // Sleeper-style dismissal: the card keeps going and slides off the BOTTOM of the
      // screen from wherever the finger let go — it never fades in place.
      const rest = Math.max(200, (window.innerHeight||800) - dy);
      cardEl.style.transition = `transform ${Math.min(0.32, rest/1600).toFixed(2)}s ease-in`;
      cardEl.style.transform = `translateY(${(window.innerHeight||800)+60}px)`;
      const ov=document.getElementById('pcardOverlay');
      if(ov) ov.style.transition='background .25s ease', ov.style.background='rgba(0,0,0,0)';
      setTimeout(closePlayerCard, 300);
    }
    else reset(true);
    dy=0;
  };
  cardEl.addEventListener('touchend', finish, {passive:true});
  cardEl.addEventListener('touchcancel', finish, {passive:true});
}

// While a card is open the page behind it must not scroll — otherwise the background creeps
// whenever a gesture isn't fully claimed, and on mobile the browser will happily pull-to-refresh
// from it. Applied as a class so the CSS owns the details (and scroll position is preserved,
// since overflow:hidden doesn't reset scrollTop).
function _pcardLockPage(on){
  try{ document.documentElement.classList.toggle('pcard-locked', !!on); }catch(e){}
}
function closePlayerCard(fromHistory){
  const wasOpen=pcardOpen;
  pcardOpen=false;
  if(wasOpen && fromHistory!==true && typeof tcNavCardClosed==='function') tcNavCardClosed();
  _pcardLockPage(false);
  if(typeof _pcardDockReset==='function') _pcardDockReset();
  pcardNavStack = [];
  pcardRestoreState = null;
  pcardSuppressNavPush = false;
  const el=document.getElementById('pcardOverlay'); if(el) el.remove();
}
function renderPlayerCardShell(pid, pos, team){
  // Team defense: no person behind it, so build a compact D/ST hero (team name + logo) and
  // a single stats tab, rather than the player meta grid that would all read "–".
  if(typeof pcardIsTeamDef==='function' && pcardIsTeamDef(pid, pos)){
    return renderTeamDefShell(pid);
  }
  const p = (sleeperPlayers&&sleeperPlayers[pid]) || {};
  const name = p.name || 'Player';
  const posc = pos || p.pos || '';
  const tm = team || p.team || '';
  // Age: show one decimal if the source has one (e.g. 29.5), else whole.
  const age = (p.age!=null) ? (Number.isInteger(p.age)?p.age:(Math.round(p.age*10)/10)) : '–';
  const _ye = (typeof tcYearsExpFor==='function') ? tcYearsExpFor(p) : p.years_exp;
  const exp = _ye!=null ? (_ye===0?'R':_ye) : '–';
  // A draft prospect: college photo, school and class where the NFL facts would go, and none
  // of the name-keyed NFL bands (a contract or trade value found by name would be another man's).
  const pro = p.prospect ? p : null;
  // Height: Sleeper stores total inches (e.g. "76") or sometimes a string; render as 6'4".
  const height = _fmtHeight(p.height);
  const weight = p.weight!=null && p.weight!=='' ? `${p.weight} lbs` : '–';
  const college = p.college || '–';
  const jersey = (p.number!=null && p.number!=='') ? `#${p.number}` : '';
  // Photo fallback chain is centralized in hsPack() so this hero matches every other surface.
  // Keep the pcard's ESPN fallback augmentation for unresolved rookies after lookups complete.
  const eid = p.espn_id||null;
  const heroPack = pro ? {src:ESPN_HEADSHOT('college-football', pro.cfb_id), fallbacks:[]}
    : (typeof hsPack==='function') ? hsPack({player_id:pid, name, pos:posc, team:tm}) : {src:hsURL({player_id:pid,pos:posc}), fallbacks:[]};
  const heroFallbacks = (heroPack.fallbacks||[]).slice();
  if(eid){
    const extra=[ESPN_HEADSHOT('nfl',eid), ESPN_HEADSHOT('college-football',eid)];
    extra.forEach(u=>{ if(u && !heroFallbacks.includes(u)) heroFallbacks.push(u); });
  }
  const overlay = document.getElementById('pcardOverlay');
  let tc = teamColor(tm);
  // A few team primaries are light (e.g. PIT gold, NO gold); darken those so the white hero
  // text stays legible while keeping the hue recognizable.
  if(_hexLum(tc) > 0.4) tc = _darken(tc, 0.45);
  // …and every hero gets pulled a notch toward Sleeper's muted tone — full-saturation
  // team paint reads neon next to their look.
  tc = _darken(tc, 0.16);
  const heroStyle = tm ? `background:${tc};` : '';
  const metaItem=(label,val)=> (val==null||val==='–'||val==='') ?
    `<div class="pcard-meta-item"><span class="pcard-meta-label">${label}</span><span class="pcard-meta-val pcard-meta-empty">–</span></div>` :
    `<div class="pcard-meta-item"><span class="pcard-meta-label">${label}</span><span class="pcard-meta-val">${val}</span></div>`;
  const contractBand = pro ? '' : contractSummaryHTML(name, posc);   // by position family: never a namesake's deal
  const ktcBand = pro ? '' : ktcLinkHTML(name, posc);
  const noteCount = playerNoteCount(pid, posc, tm);
  // Sleeper-style hero: an injury BANNER across the top; the name stacked on two lines; the
  // headshot large and anchored to the hero's bottom edge on the flat team color; a dark
  // rounded team plate (nickname · pos · code · jersey) tucked under the headshot.
  const inj = (typeof tcInjuryInfo==='function') ? tcInjuryInfo(pid) : null;
  const injWord = inj ? ({Q:'QUESTIONABLE', D:'DOUBTFUL', OUT:'OUT', IR:(inj.seasonOut?'IR · OUT FOR SEASON':'IR'), SUS:'SUSPENDED', PUP:'PUP'}[inj.code] || inj.code) : '';
  const injBanner = inj ? `<button class="pcard-inj-banner pcard-inj-${inj.sev}" onclick="event.stopPropagation();tcInjuryPop(event,'${String(pid)}')" title="Injury details"><span class="pcard-inj-dot">${inj.sev==='q'?'?':'!'}</span>${injWord}</button>` : '';
  const nmParts = String(name).trim().split(/\s+/);
  const nameHtml = nmParts.length>1
    ? `<span class="pcard-name-l1">${escHtml(nmParts[0])}</span><span class="pcard-name-l2">${escHtml(nmParts.slice(1).join(' '))}</span>`
    : `<span class="pcard-name-l1">${escHtml(name)}</span>`;
  const nick = tm ? String(teamDisplayName(tm)||tm).trim().split(/\s+/).slice(-1)[0] : '';
  const teamPlate = `<div class="pcard-team-plate">
        <div class="pcard-plate-team">${tm?escHtml(nick).toUpperCase():''}</div>
        <div class="pcard-plate-sub">${posc?`<span class="pcard-plate-pos pos-${posc}-t">${posc}</span>`:''}${tm?` · ${tm}`:''}${jersey?` · <span class="pcard-jersey">${jersey}</span>`:''}</div>
      </div>`;
  const proLogo = (pro && typeof cfbCollegeLogo==='function') ? cfbCollegeLogo(college) : '';
  const heroLogoStyle = pro ? (proLogo ? `background-image:url('${proLogo}')` : '')
    : (tm ? `background-image:url('${(typeof NFL_LOGO_HI==='function'?NFL_LOGO_HI:NFL_LOGO)(tm)}')` : '');
  const plate = pro ? `<div class="pcard-team-plate">
        <div class="pcard-plate-team">${escHtml(String(p.college||'Prospect')).toUpperCase()}</div>
        <div class="pcard-plate-sub">${posc?`<span class="pcard-plate-pos pos-${posc}-t">${posc}</span>`:''} · ${escHtml(String(pro.draft_class||''))} draft</div>
      </div>` : teamPlate;
  const html = `
    <div class="pcard${pro?' pcard-prospect':''}" onclick="event.stopPropagation()">
      <div class="pcard-hero pcard-hero-v2" style="${heroStyle}">
        ${injBanner}
        <div class="pcard-hero-row">
          <div class="pcard-hero-shot">
            <img src="${heroPack.src||''}" class="pcard-hero-img" data-fallbacks="${heroFallbacks.join('|')}" onerror="pcardImgFallback(this)">
          </div>
          <div class="pcard-hero-logo" style="${heroLogoStyle}"></div>
          <div class="pcard-hero-main">
            <div class="pcard-name">${nameHtml}</div>
            <div class="pcard-sub">${pro?'':(typeof tcOwnerChip==='function'?tcOwnerChip(pid, name):'')}</div>
            <div class="pcard-meta">
              ${metaItem('AGE', age)}
              ${metaItem('HT', height)}
              ${metaItem('WT', weight)}
              ${pro ? metaItem('CLASS', pro.class_year||'–') : metaItem('EXP', exp)}
              ${(()=>{ // the school's LOGO where we know it — the text name is the fallback
                const u=(typeof cfbCollegeLogo==='function' && college && college!=='–')?cfbCollegeLogo(college):'';
                if(!u) return metaItem('COLLEGE', college==null?college:escHtml(String(college)));
                return `<div class="pcard-meta-item"><span class="pcard-meta-label">COLLEGE</span>
                  <span class="pcard-meta-val pcard-college-val"><img src="${u}" class="pcard-college-ico" alt="${escAttr(String(college))}" title="${escAttr(String(college))}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display=''"><span style="display:none">${escHtml(String(college))}</span></span></div>`;
              })()}
            </div>
          </div>
        </div>
        <div class="pcard-hero-foot">
          ${plate}
          <div class="pcard-hero-draft" id="pcardHeroDraft"></div>
          ${ktcBand}
        </div>
        ${pcardBackButtonHTML()}
        <button id="pcardNoteBtn" class="pcard-note-btn" onclick="openPcardNotes()" aria-label="Open player notes" title="Player notes">${TC_ICON('clipboard')}${noteCount?`<span class="pcard-note-badge">${noteCount}</span>`:''}</button>
        ${(typeof pcardDockAddOpen==='function')?`<button class="pcard-note-btn pcard-add-btn" onclick="pcardDockAddOpen(event)" aria-label="Open another player alongside" title="Open another player alongside — same chart, same season">＋</button>`:''}
        <button class="pcard-close" onclick="closePlayerCard()" aria-label="Close">✕</button>
      </div>
      ${contractBand}
      ${(typeof pcardLeaguesBandHTML==='function')?pcardLeaguesBandHTML(pid):''}
      <div class="pcard-tabs" id="pcardTabs"></div>
      <div class="pcard-body" id="pcardBody">
        <div class="pcard-loading">Loading game logs…</div>
      </div>
    </div>`;
  if(overlay){ overlay.innerHTML=html; }
  else {
    const div=document.createElement('div');
    div.id='pcardOverlay'; div.className='pcard-overlay';
    div.onclick=closePlayerCard;
    div.innerHTML=html;
    document.body.appendChild(div);
    if(typeof attachPcardSwipe==='function' && div.querySelector) attachPcardSwipe(div.querySelector('.pcard'));
  }
  const cardHost = overlay || document.getElementById('pcardOverlay');
  const cardEl = (cardHost && cardHost.querySelector) ? cardHost.querySelector('.pcard') : null;
  if(typeof attachPcardSwipe==='function' && cardEl) attachPcardSwipe(cardEl);
  pcardFitHeroName(cardEl);
}
// On a phone the ＋ / notes / ✕ cluster sits over the top-right of the hero. A long
// name line would run under it — so, only when measuring says it would, the name
// block steps down below the cluster and the photo gap tightens; every other card
// keeps the layout untouched.
function pcardFitHeroName(cardEl){
  try{
    if(!cardEl || !cardEl.querySelector) return;
    const main=cardEl.querySelector('.pcard-hero-v2 .pcard-hero-main'); if(!main) return;
    const w=(typeof window!=='undefined' && window.innerWidth) || 0;
    if(!(w>0 && w<=560)){ main.classList.remove('pcard-name-under'); return; }
    const lines=[...main.querySelectorAll('.pcard-name-l1,.pcard-name-l2')];
    const avail=(main.clientWidth||0) - 128;          // the cluster: ✕ 10 · notes 52 · ＋ 96 → ~128px from the right
    const covered=lines.some(el=>(el.scrollWidth||0) > avail);
    main.classList.toggle('pcard-name-under', covered);
  }catch(e){}
}
// Player-card stats source: 'pro' (NFL career — Sleeper weekly for skill players, ESPN nfl for
// defense/other) or 'college' (ESPN college gamelog). Rookies default to college (no NFL games
// yet); every player can toggle to see their college production. The college feed is only fetched
// when that tab is opened, so it adds no cost to the default view.
let pcardState = null;        // {pid, posc, team, isSkill}
let pcardStatsMode = 'pro';
let pcardToken = 0;           // bumped on each source switch so a slow in-flight load can't clobber a newer one
let _pcardStickyResizeBound = false;
let _pcardStickyRaf = 0;

function pcardRefreshStickyStatHeaders(){
  _pcardStickyRaf = 0;
  const body = document.getElementById('pcardBody');
  if(!body || typeof body.getBoundingClientRect!=='function') return;
  const stickyTop = body.getBoundingClientRect().top;
  const wraps = body.querySelectorAll('.pcard-table-scroll');
  // All measurements first, then all writes — the old read→write→read alternation per table
  // forced a fresh style/layout pass for every table on every scroll tick.
  const jobs = [];
  wraps.forEach((wrap)=>{
    const table = wrap.querySelector('.pcard-table');
    const thead = table && table.tHead;
    if(!thead || !thead.rows || !thead.rows.length) return;
    const wrapRect = wrap.getBoundingClientRect();
    let headerHeight = 0;
    for(let i=0;i<thead.rows.length;i++) headerHeight += (thead.rows[i].getBoundingClientRect().height || 0);
    const maxOffset = Math.max(0, (wrapRect.bottom - wrapRect.top) - headerHeight);
    const offset = Math.max(0, Math.min(maxOffset, stickyTop - wrapRect.top));
    jobs.push([thead, offset]);
  });
  jobs.forEach(([thead, offset])=>{ thead.style.transform = offset>0 ? `translateY(${offset}px)` : ''; });
}

// Coalesce the scroll-driven refreshes to one per frame — iOS fires scroll much faster than
// paint during momentum, and each refresh forces layout.
function pcardScheduleStickyStatHeaders(){
  if(_pcardStickyRaf) return;
  if(typeof window!=='undefined' && window.requestAnimationFrame){
    _pcardStickyRaf = window.requestAnimationFrame(pcardRefreshStickyStatHeaders);
  } else {
    _pcardStickyRaf = 1;
    setTimeout(pcardRefreshStickyStatHeaders, 16);
  }
}

function pcardEnableStickyStatHeaders(){
  const body = document.getElementById('pcardBody');
  if(!body) return;
  // The overlay — and with it #pcardBody — is rebuilt for every card open, so the scroll
  // listener must bind per ELEMENT. The old module-wide flag bound it to the FIRST session's
  // body only: every card after the first had no scroll listener, and sticky headers died.
  if(!body._pcardStickyBound){
    body._pcardStickyBound = true;
    body.addEventListener('scroll', pcardScheduleStickyStatHeaders, { passive:true });
  }
  if(!_pcardStickyResizeBound && typeof window!=='undefined' && window.addEventListener){
    window.addEventListener('resize', pcardScheduleStickyStatHeaders, { passive:true });
    _pcardStickyResizeBound = true;   // the window listener really is once per session
  }
  pcardScheduleStickyStatHeaders();
}

async function loadPlayerCardData(pid, pos, team){
  const posc = pos || (sleeperPlayers&&sleeperPlayers[pid]&&sleeperPlayers[pid].pos) || 'QB';
  // Team defense: no draft/career/college machinery — just its Sleeper-sourced gamelog.
  if(typeof pcardIsTeamDef==='function' && pcardIsTeamDef(pid, posc)){
    pcardState = {pid:String(pid).toUpperCase(), posc:'DEF', team:String(pid).toUpperCase(),
                  isSkill:false, isOl:false, isDefense:true, isTeamDef:true};
    pcardStatsMode = 'pro';
    const body = document.getElementById('pcardBody');
    if(body) body.innerHTML = renderPcardTeamDef(pcardState.pid);
    const tabs = document.getElementById('pcardTabs');
    if(tabs) tabs.innerHTML = '';   // single view; no source toggle needed
    return;
  }
  // posc = the player's canonical position code (e.g. 'WR', 'CB', 'K').
  // isSkill  → fantasy skill positions, which have hand-built PCARD_SCHEMA gamelog tables.
  // isOl     → offensive line, routed to the dedicated OL card.
  // isDefense→ real defenders. NOTE: these three do NOT cover everything — K, P and LS are
  //            none of them, which is exactly why `!isSkill` must never be used as a stand-in
  //            for "is a defender" (that bug titled kicker gamelogs "DEFENSE").
  const isSkill = ['QB','RB','WR','TE'].includes(posc);
  const isOl = ['LT','LG','C','RG','RT','OL','G','T','OT','OG','IOL'].includes(posc);
  const isDefense = ['DE','DT','NT','DL','EDGE','LB','MLB','OLB','ILB','WLB','SLB','DB','CB','S','FS','SS'].includes(posc);
  const isProspect = !!(typeof isProspectPid==='function' && isProspectPid(pid));
  pcardState = {pid, posc, team, isSkill, isOl, isDefense, isProspect};
  const restoring = !!(pcardRestoreState && String(pcardRestoreState.pid)===String(pid));
  // Rookies default to college only while they have no NFL games — once the season
  // kicks off they're pros with a live game log, and College stays one tap away.
  pcardStatsMode = (isOl && typeof pcardOlAvailable==='function' && pcardOlAvailable(pid))
    ? 'olgrades'
    : ((isRookiePlayer(pid) && !(typeof hasSeasonStarted==='function' && hasSeasonStarted())) ? 'college' : 'pro');
  if(isProspect) pcardStatsMode = 'college';      // he has no NFL anything yet
  if(restoring && pcardRestoreState.mode && !isProspect){
    pcardStatsMode = pcardRestoreState.mode;
  }
  if(!restoring){
    pcardRouteSeason = null;        // reset the Routes-tab season for the new player
    pcardQbPassingSeason = null;    // reset the Passing Chart season for the new player
    pcardRbFanSeason = null;        // reset the Rushing Fan season for the new player
    pcardOlSeason = null;           // reset the OL Grades season for the new player
    if(typeof pcardQbOlSeason!=='undefined') pcardQbOlSeason = null;
  } else {
    if(pcardRestoreState.routeSeason!=null) pcardRouteSeason = pcardRestoreState.routeSeason;
    if(pcardRestoreState.qbPassingSeason!=null) pcardQbPassingSeason = pcardRestoreState.qbPassingSeason;
    if(pcardRestoreState.rbFanSeason!=null) pcardRbFanSeason = pcardRestoreState.rbFanSeason;
    if(pcardRestoreState.olSeason!=null) pcardOlSeason = pcardRestoreState.olSeason;
    if(typeof pcardQbOlSeason!=='undefined' && pcardRestoreState.qbOlSeason!=null) pcardQbOlSeason = pcardRestoreState.qbOlSeason;
    pcardRestoreState = null;
  }
  loadPcardDraft(pid);            // draft summary fills the hero banner (independent of stat source)
  renderPcardStatTabs();
  pcardLoadStats(pcardStatsMode);
}
// Fetch the player's draft summary once and drop it into the hero banner at the top of the card,
// independent of which stats source is showing. Uses the cached ESPN athlete-id + draft lookups.
async function loadPcardDraft(pid){
  try{
    if(typeof isProspectPid==='function' && isProspectPid(pid)){
      // No draft slot yet (and a by-name NFL lookup could find somebody else): where the
      // scouting board has him instead.
      const el0 = document.getElementById('pcardHeroDraft');
      if(el0) el0.innerHTML = prospectHeroLine(pid);
      return;
    }
    const aid = await resolveEspnAthleteId(pid, (sleeperPlayers[pid]||{}).name, 'nfl');
    const info = aid ? await fetchEspnDraftInfo(aid) : null;
    const el = document.getElementById('pcardHeroDraft');
    // Open A, tap B before A's lookup returns → A's draft banner landed in B's hero.
    if(el && pcardOpen && pcardState && pcardState.pid===pid) el.innerHTML = espnDraftHero(info);
  }catch(e){ /* leave the banner blank on failure */ }
}
// Render (or refresh) the NFL / College source toggle above the card body.
// Each tab is an icon + a label (the in-season tabs' grammar); on a phone the inactive
// tabs collapse to their icons so the whole row fits on one line. NFL and College carry
// the league wordmarks (NFL shield lettering, NCAA) drawn in the theme's color.
function renderPcardStatTabs(){
  const el = document.getElementById('pcardTabs');
  if(!el || !pcardState) return;
  const ico=(n)=> (typeof TC_ICON==='function') ? TC_ICON(n) : '';
  // The two wordmark tabs (NFL, NCAA) say it all — they carry no label, only the title.
  const tab=(mode,label,icon,bare)=>`<button class="pcard-tab ${pcardStatsMode===mode?'active':''}" onclick="setPcardStatsMode('${mode}')" title="${label}">${ico(icon)}${bare?'':`<span class="tab-lbl">${label}</span>`}</button>`;
  // The Routes tab only appears for skill players with baked nflverse route data.
  const routesTab = (pcardState.isSkill && typeof pcardRoutesAvailable==='function' && pcardRoutesAvailable(pcardState.pid))
    ? tab('routes','Routes','catch') : '';
  const passingTab = (pcardState.posc==='QB' && typeof pcardQbPassingAvailable==='function' && pcardQbPassingAvailable(pcardState.pid))
    ? tab('passing','Passing Chart','pass') : '';
  const qbOlTab = (pcardState.posc==='QB' && typeof pcardQbOlAvailable==='function' && pcardQbOlAvailable(pcardState.pid))
    ? tab('qbol','Offensive Line','wall') : '';
  const rbFanTab = (pcardState.posc==='RB' && typeof pcardRbFanAvailable==='function' && pcardRbFanAvailable(pcardState.pid))
    ? tab('rbfan','Rushing Fan','run') : '';
  const olTab = (pcardState.isOl && typeof pcardOlAvailable==='function' && pcardOlAvailable(pcardState.pid))
    ? tab('olgrades','OL Grades','wall') : '';
  // News: only once Sleeper's feed has notes for him (the fetch starts here; the tab row
  // repaints itself when the feed lands), so the card still opens on the stats.
  const newsTab = (typeof pcardNewsAvailable==='function' && pcardNewsAvailable(pcardState.pid)) ? tab('news','News','news') : '';
  if(pcardState.isProspect){ el.innerHTML = tab('college','College','ncaa'); return; }
  el.innerHTML = tab('pro','NFL','nfl',true) + tab('college','College','ncaa',true) + passingTab + qbOlTab + rbFanTab + olTab + routesTab + newsTab;
}
// ── "vs projection" drop-down: the live season's pace chips (the busy strip of
// Att / Yds / TD … vs the frozen projection) no longer sit in the log. They drop down
// directly under the PROJECTIONS row when it is tapped, and fold on the next tap. The
// season render hands the strip over here; open stays open from card to card.
let _pcardVsOpen = false;
let _pcardLastPace = '';
function pcardVsProjRender(){
  const slot = document.getElementById('pcardVsProj'); if(!slot) return;
  const has = !!_pcardLastPace;
  const show = has && _pcardVsOpen;
  slot.innerHTML = show ? _pcardLastPace : '';
  slot.hidden = !show;
  const tap = document.getElementById('pcardProjTap');
  if(tap){
    if(tap.classList && typeof tap.classList.toggle==='function'){ tap.classList.toggle('has-pace', has); tap.classList.toggle('open', show); }
    if(typeof tap.setAttribute==='function') tap.setAttribute('aria-expanded', show?'true':'false');
  }
}
function pcardVsProjToggle(){
  _pcardVsOpen = !_pcardVsOpen;
  pcardVsProjRender();
}
// Switch the card's stat source and reload the body from the matching feed.
function setPcardStatsMode(mode){
  if(!pcardState || pcardStatsMode===mode) return;
  pcardStatsMode = mode;
  renderPcardStatTabs();
  pcardLoadStats(mode);
}
// Retry the current card's stat load after a transient ESPN/network failure.
function retryPlayerCardData(){
  if(!pcardState) return;
  const pid = pcardState.pid;
  if(typeof clearEspnCardCaches==='function') clearEspnCardCaches(pid);
  pcardLoadStats(pcardStatsMode);
}
// Dispatch the body render for the chosen source. College always uses the ESPN college gamelog;
// pro uses Sleeper weekly (skill) or the ESPN nfl gamelog (defense / other).
function pcardLoadStats(mode){
  if(!pcardState) return;
  pcardToken++;
  // isDefense is needed for the ESPN `def` flag (stat grouping). It MUST be destructured
  // here — it's a const local to renderPlayerCardShell(), not a global.
  const {pid, posc, isSkill, isDefense} = pcardState;
  const body = document.getElementById('pcardBody');
  if(!body) return;
  // Team defense (pid is a team abbreviation, posc DEF): its own Sleeper-sourced gamelog.
  if(typeof pcardIsTeamDef==='function' && pcardIsTeamDef(pid, posc)){
    body.innerHTML = renderPcardTeamDef(pid);
    pcardScheduleWhenReady(()=>pcardLoadStats(mode));
    return;
  }
  if(mode==='routes'){
    body.innerHTML = renderPcardRoutes(pid);
    return;
  }
  if(mode==='news'){
    body.innerHTML = (typeof renderPcardNews==='function') ? renderPcardNews(pid) : '';
    return;
  }
  if(mode==='notes'){
    body.innerHTML = renderPcardNotes();
    return;
  }
  if(mode==='passing'){
    if(typeof renderPcardQbPassing==='function'){
      body.innerHTML = renderPcardQbPassing(pid);
      return;
    }
    body.innerHTML = `<div class="pcard-loading">Passing chart unavailable in this build.</div>`;
    return;
  }
  if(mode==='rbfan'){
    if(typeof renderPcardRbFan==='function'){
      body.innerHTML = renderPcardRbFan(pid);
      return;
    }
    body.innerHTML = `<div class="pcard-loading">Rushing fan unavailable in this build.</div>`;
    return;
  }
  if(mode==='qbol'){
    if(typeof renderPcardQbOl==='function'){
      body.innerHTML = renderPcardQbOl(pid);
      return;
    }
    body.innerHTML = `<div class="pcard-loading">QB offensive line tab unavailable in this build.</div>`;
    return;
  }
  if(mode==='olgrades'){
    if(typeof renderPcardOlGrades==='function'){
      body.innerHTML = renderPcardOlGrades(pid);
      return;
    }
    body.innerHTML = `<div class="pcard-loading">OL grades unavailable in this build.</div>`;
    return;
  }
  if(mode==='defweekly'){
    if(typeof renderPcardDefWeekly==='function'){
      body.innerHTML = renderPcardDefWeekly(pid);
      return;
    }
    body.innerHTML = `<div class="pcard-loading">Defensive weekly data unavailable in this build.</div>`;
    return;
  }
  if(mode==='college'){
    // `def` flips the stat GROUPING (tackles/coverage vs passing/rushing) — it must key off
    // isDefense, not !isSkill, or kickers/punters get bucketed as defenders.
    return loadEspnCardData(pid, posc, body, {league:'college-football', def:isDefense});
  }
  // Defensive weekly logs live in a lazy-loaded nflverse sidecar. If it isn't in memory yet
  // (hosted first-open), fetch it, then re-render this tab. Falls through to the ESPN gamelog
  // only if the sidecar genuinely has no data for this player.
  // The card shows every season the defender has: the frozen seasons come from the def_weekly
  // sidecar file, the season in progress rides the in-season sidecar's merge. In season the
  // merge alone used to satisfy the any-season readiness check (and the "available" early
  // return) and leave the frozen file unloaded — so readiness is asked of LAST season, which
  // only the file can answer, before anything renders. One try per card open: a failed fetch
  // falls through to what is in memory instead of re-arming.
  const _defPrev = String(Number(TC_SEASON.year)-1);
  const _defFileHave = !!((typeof _nflverseLazyLoaded!=='undefined' && _nflverseLazyLoaded.def_weekly)
    || (typeof NFLVERSE!=='undefined' && NFLVERSE && NFLVERSE[_defPrev] && NFLVERSE[_defPrev].def_weekly));
  if(mode==='pro' && pcardState.isDefense && typeof ensureNflverseSection==='function' && !_defFileHave && !pcardState.defTried){
    pcardState.defTried = true;
    body.innerHTML = `<div class="pcard-loading">Loading defensive weekly stats…</div>`;
    const tok = pcardToken;
    ensureNflverseSection('def_weekly', _defPrev).then(()=>{
      if(tok!==pcardToken || !pcardOpen || !pcardState || pcardState.pid!==pid) return;
      pcardLoadStats(mode);
    });
    return;
  }
  if(mode==='pro' && pcardState.isDefense && typeof pcardDefWeeklyAvailable==='function' && pcardDefWeeklyAvailable(pid) && typeof renderPcardDefWeekly==='function'){
    body.innerHTML = renderPcardDefWeekly(pid);
    pcardScheduleWhenReady(()=>pcardLoadStats(mode));
    return;
  }
  if(!isSkill){
    pcardScheduleWhenReady(()=>pcardLoadStats(mode));
    // Anything without a hand-built schema (defenders, K, P, LS) falls back to the ESPN
    // gamelog. Only pass def:true for ACTUAL defenders — a kicker with def:true lands in
    // espnStatGroup's defensive branch and every column gets headed "DEFENSE".
    return loadEspnCardData(pid, posc, body, {league:'nfl', def:isDefense, team:(sleeperPlayers && sleeperPlayers[pid] && sleeperPlayers[pid].team) || ''});
  }
  if(!PCARD_SCHEMA[posc]){
    body.innerHTML = `<div class="pcard-loading">Game logs aren't available for ${posc}.</div>`;
    return;
  }
  return loadSleeperCareerStats(pid, posc, body);
}
// Which NFL seasons deserve a tab. years_exp gives the whole career (the seed's
// HISTORY_SEASONS only covers what it baked); the current season joins once it has
// actually started; 2009 is where Sleeper's weekly data thins out (same floor as
// the BAFL viewer this design is ported from). years_exp is wrong often enough
// that an empty season self-corrects: its tab greys out on first click.
function pcardEligibleSeasons(pid){
  const cur = (typeof TC_SEASON!=='undefined' && TC_SEASON.year) ? Number(TC_SEASON.year) : new Date().getFullYear();
  const p = (typeof sleeperPlayers!=='undefined' && sleeperPlayers) ? sleeperPlayers[pid] : null;
  const exp = p && Number.isFinite(Number(p.years_exp)) ? Number(p.years_exp) : null;
  const started = typeof hasSeasonStarted==='function' && hasSeasonStarted();
  const newest = started ? cur : cur-1;
  const hist = (typeof HISTORY_SEASONS!=='undefined' && HISTORY_SEASONS) ? HISTORY_SEASONS.map(Number) : [];
  let first = exp==null ? (hist.length ? Math.min(...hist) : newest-4) : cur-exp;
  first = Math.max(2009, Math.min(first, newest));
  const out=[];
  for(let y=newest; y>=first; y--) out.push(String(y));
  return out;
}
// NFL career game logs, one SEASON TAB at a time (the BAFL card's design, ported):
// tabs render instantly from years_exp, the newest season auto-opens, past seasons
// fetch lazily on first click, and the season in progress also lists what's coming.
// The old card fetched EVERY season up front — a dozen requests before first paint.
var _pcardSeasonSel = null;
var _pcardLiveWeeklyAt = 0;
async function loadSleeperCareerStats(pid, posc, body){
  const seasons = pcardEligibleSeasons(pid);
  if(!seasons.length){
    body.innerHTML = `<div class="pcard-loading">No seasons to show for this player.</div>`;
    return;
  }
  // TC model comparison row (veterans only): rendered before the async fetch so it shows
  // immediately and survives a gamelog failure — same shape as the rookies' prospect panel.
  // Tapping it drops the live season's "vs projection" chips down directly beneath it.
  const tcRow = (typeof renderTcModel==='function') ? renderTcModel(pid) : '';
  const projBlock = tcRow
    ? `<div class="pcard-proj-tap ${_pcardVsOpen?'open':''}" id="pcardProjTap" role="button" aria-expanded="false" onclick="pcardVsProjToggle()">${tcRow}</div><div class="pcard-vsproj" id="pcardVsProj" hidden></div>`
    : '';
  // The season picker is one strip of season tabs on a wide screen and, on a phone, a
  // "2026 ▾" button whose menu IS that strip — same buttons, same ids, one code path.
  body.innerHTML = projBlock + `<div class="pcard-season-pick" id="pcardSeasonPick">`
    + `<button class="rt-gp-btn pcard-season-btn" onclick="this.parentNode.classList.toggle('open');event.stopPropagation()" title="Season"><span id="pcardSeasonBtnTxt">${seasons[0]}</span><span class="rt-gp-caret">▾</span></button>`
    + `<div class="pcard-season-tabs" id="pcardSeasonTabs">`
    + seasons.map(s=>`<button class="pcard-season-tab" id="pcst_${s}" onclick="pcardSelectSeason('${String(pid)}','${s}','${posc||''}')">${s}</button>`).join('')
    + `</div></div><div id="pcardSeasonBody"></div>`
    + `<div class="pcard-src">Per-game stats via Sleeper · FPTS uses your current scoring settings.</div>`;
  pcardSelectSeason(String(pid), seasons[0], posc);
}
async function pcardSelectSeason(pid, season, posc){
  const tok = pcardToken;
  _pcardSeasonSel = season;
  const tabs=document.getElementById('pcardSeasonTabs');
  if(tabs) tabs.querySelectorAll('.pcard-season-tab').forEach(b=>{
    if(b.classList) b.classList.toggle('active', b.id==='pcst_'+season);
  });
  const pickTxt=document.getElementById('pcardSeasonBtnTxt'); if(pickTxt) pickTxt.textContent=String(season);
  const pick=document.getElementById('pcardSeasonPick'); if(pick && pick.classList) pick.classList.remove('open');
  const bodyEl=document.getElementById('pcardSeasonBody');
  if(!bodyEl) return;
  bodyEl.innerHTML = `<div class="pcard-loading">Loading ${escHtml(String(season))} game log…</div>`;
  _pcardLastPace=''; pcardVsProjRender();   // a past season has no pace strip — the drop-down empties
  try{
    // The live season's weekly rows keep moving during games: drop the cache entry
    // when it's older than the live TTL so a re-opened card shows tonight, not kickoff.
    if(typeof tcIsLiveSeason==='function' && tcIsLiveSeason(season)
       && typeof weeklySkillCache!=='undefined'
       && (Date.now()-_pcardLiveWeeklyAt) > 5*60*1000){
      delete weeklySkillCache[`${season}:${pid}`];
      _pcardLiveWeeklyAt = Date.now();
    }
    const weekly = await fetchPlayerWeekly(pid, season);
    if(!pcardOpen || tok!==pcardToken || _pcardSeasonSel!==season) return;
    const rows = pcardSeasonRows(weekly, posc);
    const liveTeam = (sleeperPlayers && sleeperPlayers[pid] && sleeperPlayers[pid].team) || null;
    if(typeof tcIsLiveSeason==='function' && tcIsLiveSeason(season)){
      // The remaining schedule is in the in-season sidecar; wait for it rather than render a
      // log that simply stops at the last game played.
      if(typeof TC_INSEASON!=='undefined' && !TC_INSEASON && typeof ensureInseasonSidecar==='function'){
        try{ await ensureInseasonSidecar(); }catch(e){}
        if(!pcardOpen || tok!==pcardToken || _pcardSeasonSel!==season) return;
      }
      pcardAppendFutureWeeks(rows, liveTeam);
    }
    if(!rows.length){
      // years_exp lied, or he truly sat the year out — grey the tab so the card
      // remembers, and say so instead of rendering an empty table.
      const tab=document.getElementById('pcst_'+season);
      if(tab){ if(tab.classList) tab.classList.add('no-games'); tab.title='No games this season'; }
      bodyEl.innerHTML = `<div class="pcard-loading">No games in ${escHtml(String(season))}.</div>`;
      return;
    }
    bodyEl.innerHTML = renderPcardSeason(season, rows, posc);
    pcardVsProjRender();
    pcardEnableStickyStatHeaders();
  }catch(e){
    if(pcardOpen && tok===pcardToken && _pcardSeasonSel===season){
      bodyEl.innerHTML = `<div class="pcard-loading pcard-loading-retry"><span>Couldn't load the ${escHtml(String(season))} game log. Check your connection and try again.</span><button class="pcard-retry-btn" onclick="pcardSelectSeason('${String(pid)}','${season}','${posc||''}')">Refresh</button></div>`;
    }
  }
}
// Fill the live season's remaining weeks from the sidecar schedule: opponent
// shown, stat cells empty, byes labelled — the exact format a completed
// season's missed weeks already use. Mutates `rows` in place; a no-op without
// the sidecar or a team (free agents have no schedule).
function pcardAppendFutureWeeks(rows, team){
  const last=rows.length?Math.max(...rows.map(r=>r.wk)):0;
  pcardUpcomingWeeks(team, last).forEach(u=>{
    rows.push({wk:u.wk, opp:u.opp, isAway:u.isAway, gp:0, bye:true, dnp:false,
               future:!!u.opp, stats:{}, team, fpts:null, pprFpts:null, snp:null, rank:null});
  });
  return rows;
}
// The games a team still has to play this season, after the last week its log shows:
// [{wk, opp, isAway}] with opp null on a bye. Every card type reads this one list — the skill
// logs, defenders, team defenses and the ESPN logs kickers and punters fall back to — so they
// cannot disagree about a schedule. The in-season sidecar is the source; the nflverse schedule
// the week sliders already load stands in when the sidecar has not arrived.
function pcardUpcomingWeeks(team, lastWk){
  const tm=String(team||'').toUpperCase();
  if(!tm) return [];
  const ins=(typeof TC_INSEASON!=='undefined'&&TC_INSEASON)||null;
  const sch=ins&&ins.schedule?ins.schedule[tm]:null;
  const alt=(!sch && typeof weekOpponentMap==='function' && typeof TC_SEASON!=='undefined') ? weekOpponentMap(tm, TC_SEASON.year) : null;
  if(!sch && !alt) return [];
  const wkNow=(typeof TC_SEASON!=='undefined'&&TC_SEASON.phase==='regular')?Number(TC_SEASON.week)||0:0;
  const out=[];
  // a game already kicked off is not "upcoming", whether or not its row has reached the log
  const playedWk=(typeof tcPlayedWeeks==='function') ? tcPlayedWeeks(tm) : 0;
  for(let w=Math.max(Number(lastWk)||0, wkNow-1, playedWk)+1; w<=18; w++){
    if(sch){
      const opp=sch[String(w)]||null;
      const meta=(opp&&ins.schedule_meta&&ins.schedule_meta[tm]&&ins.schedule_meta[tm][String(w)])||null;
      out.push({wk:w, opp, isAway:meta?!meta[1]:false});
    } else {
      const g=alt[w]||null;
      out.push({wk:w, opp:g?g.opp:null, isAway:g?g.home===false:false});
    }
  }
  return out;
}
// The same upcoming games as finished table rows, for the logs that build their own markup:
// opponent and venue shown, every stat cell blank. `blankCells` is that table's run of empty
// cells (it knows its own column and spacer count).
function pcardFutureRowsHTML(team, lastWk, blankCells){
  return pcardUpcomingWeeks(team, lastWk).map(u=>{
    const opp=u.opp
      ? `<span class="pcard-opp-inner pcard-dnp-opp">${u.isAway?'<span class="pcard-at">@</span>':'<span class="pcard-vs">vs</span>'}<img src="${NFL_LOGO(u.opp)}" class="pcard-opp-logo" onerror="this.style.display='none'"><span>${escHtml(u.opp)}</span></span>`
      : 'BYE';
    return `<tr class="${u.opp?'pcard-future-row':''}"><td class="pcard-wk">${u.wk}</td><td class="pcard-opp" title="${u.opp?'Upcoming game':'Bye week'}">${opp}</td>${blankCells}</tr>`;
  }).join('');
}
// The schedule rides in a lazily loaded sidecar. A card opened before it arrives renders now and
// once more when it lands; `again` is that second render. One try per card.
function pcardScheduleWhenReady(again){
  if(typeof TC_INSEASON==='undefined' || TC_INSEASON || !pcardState || pcardState.schedTried) return;
  if(typeof ensureInseasonSidecar!=='function' || typeof hasSeasonStarted!=='function' || !hasSeasonStarted()) return;
  pcardState.schedTried=true;
  const tok=pcardToken, pid=pcardState.pid;
  Promise.resolve(ensureInseasonSidecar()).then(ok=>{
    if(ok && pcardOpen && tok===pcardToken && pcardState && pcardState.pid===pid) again();
  }).catch(()=>{});
}

// Build sorted weekly rows for one season from Sleeper weekly data.
function pcardSeasonRows(weekly, pos){
  const rows=[];
  for(const wk in (weekly||{})){
    const wn=parseInt(wk); if(isNaN(wn)) continue;
    const row=weekly[wk]; if(!row||typeof row!=='object') continue;
    const s=row.stats||{};
    const opp=row.opponent||row.opp||null;
    const team=row.team||null;
    // Sleeper marks home/away; if unavailable we just show the opp code.
    // Sleeper's weekly row has an is_away_team boolean; prefer it, with a game_id fallback.
    const isAway = (typeof row.is_away_team==='boolean') ? row.is_away_team
      : ((row.game_id && team && opp) ? (row.game_id.indexOf(team)>row.game_id.indexOf(opp)) : (row.home_or_away==='away'));
    const gp=s.gp||0;
    const snp = (('off_snp' in s)&&('tm_off_snp' in s)&&s.tm_off_snp>0)? Math.round(s.off_snp/s.tm_off_snp*1000)/10 : null;
    const rankKey = pcardRankKey();
    const rank = (gp>0 && s[rankKey]!=null) ? s[rankKey] : null;
    if(pos && s.pos==null) s.pos=String(pos).toUpperCase();
    // Sleeper's weekly payload never carries an opponent, so (gp===0 && !opp) is true for
    // EVERY non-played week. A true bye is simply absent (null) from the payload; a row
    // that exists with gp 0 but a team snap count / gms_active is an inactive, injured or
    // DNP week and must be labelled so, or every injury reads as a "BYE" in the log.
    const dnp = (gp===0) && Object.keys(s).some(k=>k!=='gp' && k!=='pos');
    rows.push({wk:wn, opp, isAway, gp, bye:(gp===0), dnp, stats:s, team,
      fpts: gp>0?pcardFptsFromStats(s):null, pprFpts: gp>0?pcardFptsFromStats(s, PCARD_PPR_SCORING):null,
      snp: gp>0?snp:null, rank});
  }
  rows.sort((a,b)=>a.wk-b.wk);
  return rows;
}
// Compute season totals from the weekly rows. Counting stats sum; "longest" takes the max;
// derived rates (YPC/YPT/CMP%) are recomputed from the summed components; FPTS sums; RANK
// isn't meaningful as a season total, so it's left blank in the totals row.
function pcardSeasonTotals(rows, pos){
  const t={}; // raw summed stats
  const SUM=['pass_cmp','pass_att','pass_yd', 'pass_air_yd','pass_td','pass_int','pass_rz_att','pass_sack',
    'rush_att','rush_yd','rush_td','rush_rz_att','rec_tgt','rec','rec_yd','rec_td',
    'rec_air_yd','rec_rz_tgt'];
  const MAX=['pass_lng','rush_lng','rec_lng'];
  let fptsSum=0, games=0, snpSum=0, snpN=0;
  for(const r of rows){
    if(r.bye || r.gp===0) continue;
    games++;
    const s=r.stats||{};
    for(const k of SUM) t[k]=(t[k]||0)+(s[k]||0);
    for(const k of MAX) t[k]=Math.max(t[k]||0, s[k]||0);
    if(r.fpts!=null) fptsSum+=r.fpts;
    if(r.snp!=null){ snpSum+=r.snp; snpN++; }
  }
  if(!games) return null;
  // Build a synthetic "stats" object and derive a value map via pcardRowValues, then override
  // the rate fields with totals-based recomputes.
  const avgSnp = snpN? Math.round(snpSum/snpN*10)/10 : null;
  const vals = pcardRowValues(pos, t, {fpts: Math.round(fptsSum*10)/10, snp: avgSnp, rank: null});
  // recompute rates from season totals (pcardRowValues already does this since it divides
  // summed components), and set pass rating / cmp% cleanly:
  if(pos==='QB'){
    vals.p_cmp_pct = t.pass_att>0 ? Math.round(t.pass_cmp/t.pass_att*1000)/10 : null;
    vals.p_rtg = _passerRating(t);   // season passer rating from totals
    vals.p_lng = t.pass_lng||null;
  }
  vals._games=games;
  return vals;
}
// NFL passer rating from cumulative pass stats (used for the QB season-totals row).
function _passerRating(t){
  const att=t.pass_att||0; if(!att) return null;
  const cmp=t.pass_cmp||0, yd=t.pass_yd||0, td=t.pass_td||0, intc=t.pass_int||0;
  let a=((cmp/att)-0.3)*5, b=((yd/att)-3)*0.25, c=(td/att)*20, d=2.375-((intc/att)*25);
  const cl=x=>Math.max(0,Math.min(2.375,x));
  a=cl(a);b=cl(b);c=cl(c);d=cl(d);
  return Math.round(((a+b+c+d)/6*100)*10)/10;
}
function renderPcardSeason(season, rows, pos){
  const schema=PCARD_SCHEMA[pos]; if(!schema) return '';
  const notePlayer = pcardNoteTarget();
  // group header row
  const grpCells = schema.group.map(([label,span])=>`<th class="pcard-grp" colspan="${span}">${label}</th>`).join('<th></th>');
  const colHead = schema.cols.map((c,i)=>{
    const prev=schema.cols[i-1];
    const sep = (prev && prev.grp!==c.grp) ? '<th></th>' : '';
    return sep+`<th>${c.label}</th>`;
  }).join('');
  // Season in progress? (declared before bodyRows — the live-week marker reads it)
  const live = (typeof tcIsLiveSeason==='function') && tcIsLiveSeason(season);
  // The shared week window (64b-pcard-weeks.js): the rows outside it dim, and the totals
  // row and the badges are built from the rows inside it. No window: every row, as ever.
  const win = (typeof pcardWeekWindow==='function') ? pcardWeekWindow(season) : null;
  const winRows = win ? rows.filter(r=>win.has(r.wk)) : rows;
  const outCls = (r)=> (win && !win.has(r.wk)) ? ' pcard-out-row' : '';
  const bodyRows = rows.map(r=>{
    if(r.bye){
      // A missed game keeps its opponent (a wall of "DNP" said nothing); snaps read 0 and the
      // stat cells stay blank. Only a true bye — no game that week — says BYE.
      const spans = schema.cols.map((c,i)=>{
        const prev=schema.cols[i-1]; const sep=(prev&&prev.grp!==c.grp)?'<td></td>':'';
        const v = (r.dnp && c.key==='snp') ? '0' : '–';
        return sep+`<td class="pcard-cell bye">${v}</td>`;
      }).join('');
      // Missed and upcoming games keep the full opponent treatment, logo included —
      // a greyed row is still a real matchup on a real schedule.
      const oppCell = ((r.dnp||r.future) && r.opp)
        ? `<span class="pcard-opp-inner pcard-dnp-opp">${r.isAway?'<span class="pcard-at">@</span>':'<span class="pcard-vs">vs</span>'}<img src="${NFL_LOGO(r.opp)}" class="pcard-opp-logo" onerror="this.style.display='none'"><span>${escHtml(r.opp)}</span></span>`
        : (r.dnp ? 'DNP' : 'BYE');
      const rowTitle = r.future ? 'Upcoming game'
        : r.dnp ? 'Did not play (inactive / injured) — not counted in the consistency grade'
        : 'Bye week';
      return `<tr class="${r.dnp?'pcard-dnp-row':''}${r.future?'pcard-future-row':''}${outCls(r)}"><td class="pcard-wk">${r.wk}</td><td class="pcard-opp" title="${rowTitle}">${oppCell}</td>${spans}</tr>`;
    }
    const ctx={ fpts:r.fpts, snp:r.snp, rank:r.rank };
    const vals=pcardRowValues(pos, r.stats, ctx);
    const cells = schema.cols.map((c,i)=>{
      const prev=schema.cols[i-1]; const sep=(prev&&prev.grp!==c.grp)?'<td></td>':'';
      const v=vals[c.key];
      const cls=c.color?c.color(v):'';
      const display = c.fmt?c.fmt(v):(v==null?'–':v);
      const oppCtx = r.opp ? `${r.isAway?'@':'vs'} ${r.opp}` : 'BYE';
      const body = noteWrapHtml(String(display), {
        label: c.label,
        value: display,
        source: 'player_card',
        statKey: c.key,
        context: `${season} week ${r.wk} · ${oppCtx}`,
        player: notePlayer,
        team: notePlayer && notePlayer.team,
      }, 'note-tag-hit');
      return sep+`<td class="pcard-cell ${cls}">${body}</td>`;
    }).join('');
    const oppTxt = r.opp
      ? `<span class="pcard-opp-inner">${r.isAway?'<span class="pcard-at">@</span>':'<span class="pcard-vs">vs</span>'}<img src="${NFL_LOGO(r.opp)}" class="pcard-opp-logo" onerror="this.style.display='none'"><span>${r.opp}</span></span>`
      : '–';
    // The current week's game, while the season runs, is live data that will still move.
    const isLiveWk = live && typeof TC_SEASON!=='undefined' && r.wk===Number(TC_SEASON.week) && TC_SEASON.phase==='regular';
    return `<tr class="${isLiveWk?'pcard-live-row':''}${outCls(r)}"><td class="pcard-wk">${r.wk}${isLiveWk?'<span class="pcard-live-dot" title="This week is in progress — numbers still moving"></span>':''}</td><td class="pcard-opp ${r.isAway?'away':'home'}">${oppTxt}</td>${cells}</tr>`;
  }).join('');
  // Season totals row (uncolored, bold) — counting stats summed, rates recomputed, LNG maxed.
  let totalsRow='';
  const tot=pcardSeasonTotals(winRows, pos);
  if(tot){
    const tcells = schema.cols.map((c,i)=>{
      const prev=schema.cols[i-1]; const sep=(prev&&prev.grp!==c.grp)?'<td></td>':'';
      // RANK has no meaningful season total; show a dash.
      const v = (c.key==='rank') ? null : tot[c.key];
      const display = v==null?'–':(c.fmt?c.fmt(v):v);
      const body = noteWrapHtml(String(display), {
        label: c.label,
        value: display,
        source: 'player_card_total',
        statKey: c.key,
        context: win ? `${season} ${win.label} total` : `${season} season total`,
        player: notePlayer,
        team: notePlayer && notePlayer.team,
      }, 'note-tag-hit');
      return sep+`<td class="pcard-cell pcard-total-cell">${body}</td>`;
    }).join('');
    totalsRow = `<tr class="pcard-total-row"><td class="pcard-wk">TOT</td>
      <td class="pcard-opp"${win?` title="${escAttr(`${tot._games} game${tot._games===1?'':'s'} played in ${win.label}`)}"`:''}>${tot._games}g</td>${tcells}</tr>`;
  } else if(win){
    // A window with none of his games in it: say so where the totals would be.
    totalsRow = `<tr class="pcard-total-row"><td class="pcard-wk">TOT</td><td class="pcard-opp">0g</td><td class="pcard-cell pcard-total-cell pcard-total-none" colspan="${schema.cols.length + schema.group.length - 1}">no games played in ${escHtml(win.label)}</td></tr>`;
  }
  // Season in progress: say so, and show how the line tracks the user's frozen projection.
  const liveTag = live ? ` <span class="pcard-live-tag" title="Season in progress — through this team's last game">thru wk ${(typeof tcPlayedWeeks==='function')?tcPlayedWeeks(notePlayer && notePlayer.team):completedWeeks()}</span>` : '';
  let paceLine='';
  if(live && typeof paceStatChipsHTML==='function' && typeof pcardState!=='undefined' && pcardState){
    const p=(typeof sleeperPlayers!=='undefined'&&sleeperPlayers&&sleeperPlayers[pcardState.pid])||{};
    const view = pos==='QB'?'qb':(pos==='RB'?'rush':'rec');
    const strip=paceStatChipsHTML(p.name||'', pos, pcardState.pid, view);
    if(strip) paceLine=`<div class="pcard-pace"><span class="pcard-pace-lbl">vs projection</span>${strip}</div>`;
  }
  // With a PROJECTIONS row above the log, the strip is that row's drop-down (pcardVsProjRender
  // fills the slot); without one — a rookie, a defense — it stays in the log as before.
  _pcardLastPace = paceLine;
  if(paceLine && document.getElementById('pcardVsProj')) paceLine='';
  return `<div class="pcard-season">
    <div class="pcard-season-title">${season}${liveTag}${pcardSeasonTeamTag(rows)}${win?pcardWeekTagHTML(win, 'Totals, pts/g and the consistency grade'):''}${pcardFptsPerGameBadge(winRows, pos, win&&win.label)}${pcardSeasonConsistencyBadge(winRows, pos, win&&win.label)}</div>${paceLine}
    <div class="pcard-table-scroll"><table class="pcard-table">
      <thead>
        <tr><th></th><th></th>${grpCells}</tr>
        <tr><th class="pcard-th-wk">WK</th><th>OPP</th>${colHead}</tr>
      </thead>
      <tbody>${bodyRows}${totalsRow}</tbody>
    </table></div>
  </div>`;
}

// Team abbreviation(s) a player logged games for in a season — shown next to the season title
// so a mid-season trade (or offseason move) reads clearly (e.g. "YYYY · CLE / CIN").
function pcardSeasonTeamTag(rows){
  const teams=[...new Set((rows||[]).filter(r=>!r.bye && r.team).map(r=>r.team))];
  return teams.length ? ` <span class="pcard-season-team">· ${teams.map(t=>`<img src="${NFL_LOGO(t)}" class="pcard-season-logo" onerror="this.style.display='none'">${t}`).join(' / ')}</span>` : '';
}

// Tweak these thresholds to change consistency benchmarks (PPR points per game).
const PCARD_CONSISTENCY_BENCHMARKS = {
  QB: 17,
  RB: 10,
  WR: 9,
  TE: 8,
};

function pcardConsistencyBenchmarkForPos(pos){
  const p = String(pos||'').toUpperCase();
  if(PCARD_CONSISTENCY_BENCHMARKS[p] != null) return Number(PCARD_CONSISTENCY_BENCHMARKS[p]);
  if(p==='HB') return Number(PCARD_CONSISTENCY_BENCHMARKS.RB);
  return null;
}

function pcardSeasonConsistency(rows, pos){
  const benchmark = pcardConsistencyBenchmarkForPos(pos);
  if(!Number.isFinite(benchmark)) return null;
  const played = (rows||[]).filter(r=>!r.bye && r.gp>0 && Number.isFinite(r.fpts));
  const counted = played.filter(pcardGameCountsForConsistency);
  // Grade against the SAME scoring the card displays. The old full-PPR/4-pt normalization
  // was internally consistent but read as nonsense: a 27 pts/g season in a 6-pt-passing
  // league graded C because the grader silently re-scored it lower than the visible column.
  const vals = counted.map(r=>Number(r.fpts));
  const n = vals.length;
  if(n < 2) return null;
  const hits = vals.filter(v=>v >= benchmark).length;
  const rate = hits / n;
  const skipped = played.length - n;
  let grade = 'F';
  if(rate >= 0.8) grade = 'A';
  else if(rate >= 0.7) grade = 'B';
  else if(rate >= 0.6) grade = 'C';
  else if(rate >= 0.5) grade = 'D';
  return { grade, benchmark, hits, n, rate, skipped };
}

// `scope` names the stretch the rows were cut to ("weeks 11–16") when the shared week window
// is on; the badge then says so, and grades the games inside it.
function pcardFptsPerGameBadge(rows, pos, scope){
  const benchmark = pcardConsistencyBenchmarkForPos(pos);
  if(!Number.isFinite(benchmark)) return '';
  const vals = (rows||[])
    .filter(r=>!r.bye && r.gp>0 && Number.isFinite(r.fpts))
    .map(r=>Number(r.fpts));
  if(vals.length < 2) return '';
  const avg = vals.reduce((a,b)=>a+b,0) / vals.length;
  const tip = `FPTS/game (games played only, current scoring): ${avg.toFixed(2)} pts/game over ${vals.length} games${scope?` in ${scope}`:''}.`;
  return ` <span class="pcard-cons-badge pcard-fptsg" title="${escAttr(tip)}">${avg.toFixed(1)} pts/g</span>`;
}

function pcardSeasonConsistencyBadge(rows, pos, scope){
  const c = pcardSeasonConsistency(rows, pos);
  if(!c) return '';
  const tip = `Consistency grade from benchmark hits (games played only${scope?`, ${scope}`:''}): ${c.hits}/${c.n} games (${(c.rate*100).toFixed(1)}%) at or above ${c.benchmark.toFixed(1)} points under the scoring shown on this card.${c.skipped?` ${c.skipped} game${c.skipped>1?'s':''} under ${PCARD_CONSISTENCY_MIN_SNAPS} snaps excluded.`:''}`;
  return ` <span class="pcard-cons-badge pcard-cons-${c.grade}" title="${escAttr(tip)}">Consistency ${c.grade}</span>`;
}

