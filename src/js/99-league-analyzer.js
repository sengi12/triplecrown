// ═══ League Analyzer (dynasty) ═══════════════════════════════════════════════
// Sync a Sleeper league → take a point-in-time SNAPSHOT of every roster, owner, and future
// pick, then analyze it against the FantasyPros dynasty trade values baked into the seed
// (DYNASTY_VALUES). Phase 1 ships: sync flow, the snapshot, and the Rosters view.
// Compare / Best Available / Trade Calculator hang off the same snapshot in later phases.
//
// Design decisions:
//  • Snapshot is EXPLICIT — a "Re-sync" button with a visible "taken <date>" stamp, never an
//    auto-refresh. Dynasty rosters move slowly, and stable numbers matter mid-negotiation.
//  • Values are FORMAT-AWARE from the SNAPSHOT's own settings (not the builder page's):
//    superflex leagues price QBs off the SF column, TE-premium leagues price TEs off TEP.
//  • The whole feature reads one global (leagueSnapshot, persisted with the session) so every
//    future tab — compare, trade calc, best-available — shares a single source of truth.

const LA_ROSTERS_URL = (lid)=>`https://api.sleeper.app/v1/league/${lid}/rosters`;
const LA_TRADED_PICKS_URL = (lid)=>`https://api.sleeper.app/v1/league/${lid}/traded_picks`;
const LA_LEAGUE_URL = (lid)=>`https://api.sleeper.app/v1/league/${lid}`;

// ── Provider refs ────────────────────────────────────────────────────────────
// A league used to be identified by a bare Sleeper league_id, and that id is passed around as
// a string through saved-league buttons, the season picker, resync and the session payload.
// ESPN needs TWO values (league id + season, since the same id is reused every year), so a
// ref is now a namespaced string: "espn:1241838:2026". A bare id still means Sleeper, which
// keeps every stored session, saved league and existing test working unchanged.
function laParseRef(ref){
  if(ref && typeof ref==='object'){
    return { provider: ref.provider||'sleeper', leagueId: String(ref.leagueId||''),
             season: ref.season!=null ? String(ref.season) : null };
  }
  const s=String(ref==null?'':ref);
  const m=/^(sleeper|espn):([^:]+)(?::(\d{4}))?$/.exec(s);
  if(m) return { provider:m[1], leagueId:m[2], season:m[3]||null };
  return { provider:'sleeper', leagueId:s, season:null };
}
// The inverse — the canonical string form. Sleeper stays bare so nothing that already stores
// a plain id has to migrate.
function laRefKey(r){
  const p=laParseRef(r);
  if(p.provider==='sleeper') return p.leagueId;
  return `${p.provider}:${p.leagueId}${p.season?`:${p.season}`:''}`;
}
// The ref for whatever is currently synced.
function laSnapshotRef(s){
  const snap = s || leagueSnapshot;
  if(!snap) return null;
  return laRefKey({ provider:snap.provider||'sleeper', leagueId:snap.leagueId, season:snap.season });
}

// Transient UI state for the analyzer's own league picker (mirrors leaguePickerState but is
// kept separate so the rankings-page picker and this one can't clobber each other).
let laState = { step: leagueSnapshot? 'view':'start', busy:false, error:null,
                user:null, leagues:[], laTab:'myteam',
                // Which platform the setup screen is asking about. Only affects the setup
                // step — once a snapshot exists every view is provider-blind.
                provider:'sleeper',
                espnMembers:[],    // managers in a pasted ESPN league (the "which one is you?" step)
                espnLeague:null,   // {leagueId, season, name} the user pasted, pending identification
                lens:'value',      // Compare lens: 'value' (dynasty chart) | 'proj' (our projections)
                baPos:'ALL',       // Best Available position filter
                myLens:'value',    // My Team lens: 'value' (dynasty) | 'proj' (redraft, our projections)
                myPicks:true,      // My Team: include draft picks in power scores
                myStarters:false,  // My Team: starters only (ignore bench capital)
                fndSeed:0,         // Trade Finder shuffle seed — 🔄 bumps it for new variations
                // Team view: which roster is on screen (null = the synced user's own team).
                // Clicking any team in Power Rankings / Compare / Rosters swaps the whole
                // analysis to them — same charts, same lenses, their roster.
                viewTeam:null,
                fndPos:'AUTO',     // Trade Finder target position (AUTO = my weakest by rank)
                fndShape:'ANY',    // Trade Finder package filter (ANY, BAL, 1v1, 2v2, 3v3, xv1, 1vx)
                cmpPicks:true,     // Compare: include pick capital in the value lens
                cmpStarters:false, // Compare: rank on starting lineups only (mirrors My Team)
                cmpSort:{col:'total',dir:-1},  // Compare column sort (click a header)
                radarAxis:null,    // My Team radar: selected axis for inline details
                // In-season tabs (99b-la-inseason.js):
                seasonPane:'matchup', // Season tab: which pane is showing (matchup|lineup|dvp|trends)
                muWeek:null,       // Matchup: viewed week (null = the current week)
                dvpPos:'ALL',      // DvP: single-position filter
                dvpSort:{col:'QB',dir:1},   // DvP: sorted column + direction
                trndScope:'rostered',       // Trends: 'rostered' | 'myteam' | 'league'
                lhShowAll:false }; // Lineup Helper: show the full bench, not just flags

const LA_AUTO_REFRESH_MS = 15 * 60 * 1000;   // 15 min stale window for background refresh
let _laAutoRefreshInFlight = false;
let _laAutoRefreshLastAttempt = 0;

// Called whenever DYNASTY_VALUES is (re)assigned by an async seed load. The analyzer's value
// caches are built lazily and, on a cold boot or resume, the League view can render once
// BEFORE the dynasty-values JSON has finished fetching — showing every value/rank/persona as
// 0. When the values finally land we must drop the stale caches and repaint the view, or it
// stays stuck at 0 until the user manually re-syncs. This is the hook that closes that gap.
function laOnValuesLoaded(){
  _laTierVals = null;
  _laPosRankCache = null;
  try{
    if(typeof currentPhase!=='undefined' && currentPhase==='League'
       && typeof leagueSnapshot!=='undefined' && leagueSnapshot
       && typeof renderLeagueAnalyzer==='function'){
      renderLeagueAnalyzer();
    }
  }catch(e){}
}

// ── Value lookups ────────────────────────────────────────────────────────────
// Every dynasty number in this file is (chart points x LA_VAL_SCALE). Keep it that way:
// players, superflex QBs, TEP tight ends and PICKS must share one scale or the trade math,
// the tier multipliers and the power scores all quietly disagree with each other.
const LA_VAL_SCALE = 100;
// The tradesourced blend: real Sleeper dynasty trades say the FP chart is a little off on some
// players (it pays Gibbs/McBride/Allen less than the market does, Marvin Harrison more). The
// trade_values seed carries, per market, a solved value and the FP value it was fit from — the
// difference is the market's disagreement with the chart. We add a SHRUNK slice of that delta:
//   • 'fp'      the chart verbatim (no market tilt)
//   • 'blend'   chart + delta × n/(n+K) — thin trade counts barely move; well-traded players move
//   • 'market'  chart + the full delta (the raw tradesourced value)
// K is the trade count at which half the delta lands. The delta is applied to the CURRENT chart
// value, so a fresh FP update still shows through even against a day-old trade fit.
const LA_TRADE_CONF_K = 12;
function laValSource(){
  try{ const s=localStorage.getItem('la_val_source'); return (s==='fp'||s==='market')?s:'blend'; }
  catch(e){ return 'blend'; }
}
function laSetValSource(s){
  try{ localStorage.setItem('la_val_source', s); }catch(e){}
  _laTierVals=null; _laPosRankCache=null; _laPickTierCache=null; if(typeof laSituReset==='function') laSituReset();
  if(typeof renderLeagueAnalyzer==='function') renderLeagueAnalyzer();
}
// Is there tradesourced data for the snapshot league's market? (Gates the Source control.)
function laHasTradeData(){
  const mk=(leagueSnapshot && leagueSnapshot.superflex) ? 'sf' : '1qb';
  const tv=TRADE_VALUES && TRADE_VALUES.markets && TRADE_VALUES.markets[mk];
  return !!(tv && tv.players && Object.keys(tv.players).length);
}
// Nudge a raw FP chart value (0-100 points) toward the market. Returns fpRaw unchanged when
// the lens is the chart, the player isn't in the corpus, or the value basis isn't the chart.
function laTradeBlend(fpRaw, name, pos){
  if(fpRaw==null) return fpRaw;
  const src=laValSource();
  if(src==='fp' || laIsRedraft()) return fpRaw;   // VOR/redraft is its own basis; no market tilt
  const mk=(leagueSnapshot && leagueSnapshot.superflex) ? 'sf' : '1qb';
  const tv=TRADE_VALUES && TRADE_VALUES.markets && TRADE_VALUES.markets[mk];
  const ent=tv && tv.players && tv.players[ecrNormName(name)];
  if(!ent || ent.trade==null || ent.fp==null) return fpRaw;
  if(pos && ent.pos && ent.pos!==pos) return fpRaw;
  const n=ent.n||0;
  const conf = src==='market' ? 1 : n/(n+LA_TRADE_CONF_K);
  return fpRaw + (ent.trade-ent.fp)*conf;
}
// Dynasty value for one player under the SNAPSHOT league's format. Returns null when the
// player is off the chart (deep depth pieces) — callers render those as unvalued, not 0,
// because "not charted" and "worthless" are different claims.
function dynastyValueFor(name, pos){
  const dv = DYNASTY_VALUES && DYNASTY_VALUES.players;
  if(!dv || !name) return null;
  const e = dv[ecrNormName(name)];
  if(!e || (pos && e.pos && e.pos !== pos)) return null;
  const snap = leagueSnapshot || {};
  // ONE scale for every asset. The seed stores raw 0-100 chart points; LA_VAL_SCALE lifts
  // them into the working range the tier multipliers and trade math operate in.
  // The SF/TEP branches used to return the raw column while the base branch scaled — so in a
  // superflex league Josh Allen priced at 100 against Ja'Marr Chase's 8900, i.e. ~1% of his
  // real worth. Every return here now goes through the same multiplier.
  if(e.pos==='QB' && snap.superflex && e.sf!=null) return laTradeBlend(e.sf, name, pos)*LA_VAL_SCALE;
  if(e.pos==='TE' && snap.tep && e.tep!=null) return laTradeBlend(e.tep, name, pos)*LA_VAL_SCALE;
    return e.v!=null ? laTradeBlend(e.v, name, pos) * LA_VAL_SCALE : null;
}
// Value for a future rookie pick. Exact rows exist for the chart's listed seasons; later
// seasons reuse the year-out table (dynasty convention: value the unknown like next year's).
// A first is three different assets depending on who it came from: a 1.02 and a 1.11 are not
// the same thing. `tier` ('e' early, 'm' mid, 'l' late) picks the matching third of the
// chart's listed slots (1.01 … 1.12); a round the chart lists as one row fans out by
// LA_PICK_TIER_SPREAD. No tier → the middle row, as before.
const LA_PICK_TIER_SPREAD = {e:1.18, m:1, l:0.84};
const LA_PICK_TIER_LABEL = {e:'early', m:'mid', l:'late'};
function dynastyPickValue(season, round, tier){
  const pk = DYNASTY_VALUES && DYNASTY_VALUES.picks;
  if(!pk) return null;
  const rows = pk[String(season)] || pk[String(Math.max(...Object.keys(pk).map(Number)))] || null;
  if(!rows) return null;
  const col = leagueSnapshot && leagueSnapshot.superflex ? 2 : 1;
  // Round → representative row: match "1." labels for R1, "2nd"/"3rd"… tiers otherwise.
  const rx = round===1 ? /^1\.|1st/i : new RegExp(`${round}(nd|rd|th)`, 'i');
  const hits = rows.filter(r=>rx.test(r[0]));
  if(!hits.length) return round>=5 ? (rows[rows.length-1] ? rows[rows.length-1][col] : null) : null;
  const t = (round===1 && tier && LA_PICK_TIER_SPREAD[tier]) ? tier : null;
  if(t){
    const slots=hits.filter(r=>/^\s*1\s*[.:]\s*\d/.test(String(r[0])));
    if(slots.length>=3){
      const n=slots.length, third=Math.max(1, Math.floor(n/3));
      const part = t==='e' ? slots.slice(0,third) : t==='l' ? slots.slice(n-third) : slots.slice(third, n-third);
      const use = part.length ? part : slots;
      return use.reduce((a,r)=>a+(+r[col]||0),0)/use.length*LA_VAL_SCALE;
    }
    return hits[Math.floor(hits.length/2)][col]*LA_PICK_TIER_SPREAD[t]*LA_VAL_SCALE;
  }
  // Use the MIDDLE row of the matching tier (mid-1st for an unknown future 1st, mid-2nd, …).
  return hits[Math.floor(hits.length/2)][col]*LA_VAL_SCALE;
}
// Which third of the draft a roster's own pick should land in: the standings once three
// games are in, else the roster's player value (the thin roster drafts early). Only this
// year's and next year's firsts are tiered; further out nobody knows.
let _laPickTierCache=null;
function laPickTier(s, origRosterId, season){
  s = s || leagueSnapshot;
  if(!s || !Array.isArray(s.teamList) || origRosterId==null) return null;
  const cur=Number(s.season||0);
  if(cur && Number(season)>cur+1) return null;
  const sig=`${s.leagueId}|${s.takenAt}`;
  if(!_laPickTierCache || _laPickTierCache.sig!==sig){
    const teams=s.teamList;
    const games=(t)=>(t.wins||0)+(t.losses||0)+(t.ties||0);
    const played=teams.every(t=>games(t)>=3);
    const score=(t)=> played
      ? ((t.wins||0)-(t.losses||0))*1e6 + (t.fpts||0)
      : laTcAdjusted(t.players.map(p=>laVal(p.name,p.pos,p.team)).filter(v=>v>0));
    const order=[...teams].sort((a,b)=>score(a)-score(b));   // worst first
    const n=order.length, by={};
    order.forEach((t,i)=>{ by[t.rosterId] = i<n/3 ? 'e' : (i>=2*n/3 ? 'l' : 'm'); });
    _laPickTierCache={sig, by, played};
  }
  return _laPickTierCache.by[origRosterId]||null;
}

// ── Pick tiering ─────────────────────────────────────────────────────────────
// Players get a tier multiplier (LA_TIER_MULT); picks got nothing, so every pick was
// implicitly priced at a tier-4 "1.0" while the players around it were boosted or faded.
// Rather than invent a tier for a pick, we DERIVE one from what it's worth: build a
// tier -> median-player-value table from the actual chart, then a pick takes the multiplier
// of the tier whose players are worth about the same. A 1.01 that trades like a tier-1 WR
// gets tier-1 treatment; a late 4th gets the same fade as the fringe players it competes with.
let _laTierVals = null;
function laTierValueTable(){
  if(_laTierVals) return _laTierVals;
  const buckets={};
  const dv=(DYNASTY_VALUES&&DYNASTY_VALUES.players)||{};
  for(const k in dv){
    const e=dv[k];
    const t=laDynTier(e.n||k);
    if(t==null) continue;
    const v=dynastyValueFor(e.n||k, e.pos);
    if(v==null||v<=0) continue;
    (buckets[t]=buckets[t]||[]).push(v);
  }
  const table=Object.keys(buckets).map(t=>{
    const a=buckets[t].sort((x,y)=>x-y);
    return {tier:+t, med:a[Math.floor(a.length/2)]};
  }).sort((a,b)=>a.tier-b.tier);
  // Do NOT cache an empty result: on a resume the analyzer can render before the async seed
  // reload has repopulated DYNASTY_VALUES. Caching [] here would poison every value/rank/
  // persona to 0 permanently (they only recompute on re-sync). Returning without caching
  // means the next render — after values land — builds the real table.
  if(!table.length) return table;
  _laTierVals=table;
  return _laTierVals;
}
// Tier multiplier appropriate to a raw asset value (used for picks).
function laTierMultForValue(v){
  const tbl=laTierValueTable();
  if(!tbl.length || v==null) return 1;
  let best=tbl[0], bd=Infinity;
  tbl.forEach(x=>{ const d=Math.abs(x.med-v); if(d<bd){ bd=d; best=x; } });
  return LA_TIER_MULT[best.tier] || 1;
}
// The pick equivalent of laDynVal(): chart value with its value-equivalent tier boost.
// Every ranking view should use THIS for picks, never the raw dynastyPickValue().
function laPickVal(season, round, origRosterId){
  const tier = (origRosterId!=null && round===1) ? laPickTier(leagueSnapshot, origRosterId, season) : null;
  const v=dynastyPickValue(season, round, tier);
  if(v==null) return 0;
  return v * laTierMultForValue(v);
}

// ── Tier-weighted valuation ──────────────────────────────────────────────────
// THE "CHASE + JSN" FIX. Raw per-position value sums reward depth hoarding: eight mid WRs
// summing 300 outrank two tier-1 studs at 174, which is nonsense in dynasty — you start two.
// Two corrections, applied wherever teams are ranked:
//   1. TIER MULTIPLIER — the dynasty ECR tiers (the same tiers the rankings page shows) boost
//      elite players: tier 1 ×1.15, tier 2 ×1.08, tier 3 ×1.03. Tiers encode the cliffs that
//      a flat 0-100 value understates.
//   2. CONSOLIDATION — position strength is laTcAdjusted() of those values (1/.75/.55/.40/…),
//      the exact same math the trade calculator trusts. Best players dominate; depth decays.
const LA_TIER_MULT = {1:1.15, 2:1.08, 3:1.03, 4:1.0, 5:0.99, 6:0.97, 7:0.95, 8:0.93, 9:0.91, 10:0.89, 11:0.87, 12:0.85, 13:0.83, 14:0.81, 15:0.79, 16:0.77, 17:0.75, 18:0.75, 19:0.75, 20:0.75};
function laDynTier(name){
  const fmt = (leagueSnapshot&&leagueSnapshot.superflex) ? 'dynasty_superflex' : 'dynasty';
  const t = ECR && ECR[fmt] && ECR[fmt][ecrNormName(name)];
  return t && t.tier!=null ? t.tier : null;
}
// A player's dynasty value with the tier boost applied. This is the number every ranking
// view uses;
function laDynVal(name,pos){
  const v = dynastyValueFor(name,pos);
  if(v==null) return 0;
  const t = laDynTier(name);
    return Math.round(v * (LA_TIER_MULT[t] || 1));
}

// ═══ Redraft valuation (VOR) ═════════════════════════════════════════════════
// A dynasty league prices a player on what the market thinks he's worth for YEARS; a redraft
// league only cares what he'll SCORE this season against a freely-available replacement. So
// in redraft every value in this file comes from VOR — and from the SAME engine the rankings
// board uses (computeVOR in 60-rankings-data.js), not a second implementation that could
// drift. That engine reads the league's scoring settings and roster slots, and laTakeSnapshot
// already applies both globally on sync (applySleeperScoring + lineupFromRosterPositions), so
// VOR here is deterministic from the synced league exactly like the rankings page.
//
// 'auto' follows the league type; the user can pin either lens from the header.
function laValMode(){
  // A look-back season can ONLY be valued on what actually happened. The dynasty chart prices
  // players for today's market, so applying it to a 2022 roster is meaningless — and worse, it
  // doesn't move when you change seasons, which is exactly the "values aren't changing" symptom.
  // Past seasons are therefore always VOR, in dynasty leagues too; the manual pin doesn't
  // override it because there is no sensible dynasty answer for a finished year.
  if(laHistoricalSeason()) return 'redraft';
  const pin=laValPin();
  if(pin!=='auto') return pin;
  // Sleeper type: 0 redraft, 1 keeper, 2 dynasty, 3 chopped (elimination). Keeper and
  // dynasty carry rosters forward, so they keep the dynasty chart unless the user pins
  // otherwise; a chopped league is this season only — redraft value, like 0.
  const t=leagueSnapshot ? leagueSnapshot.leagueType : null;
  return (t===0 || t===3) ? 'redraft' : 'dynasty';
}
function laIsRedraft(){ return laValMode()==='redraft'; }
// The lens pin is PER LEAGUE. It used to be one flag for the whole analyzer, so a VOR pin
// made while looking at a keeper league followed you into a dynasty league — where it priced
// Jonathan Taylor above Ja'Marr Chase off one big opener. Each league keeps its own pin;
// a league you have not pinned follows its type.
function laValPinKey(){ return (leagueSnapshot && leagueSnapshot.leagueId!=null) ? String(leagueSnapshot.leagueId) : '_'; }
function laValPin(){
  const by=(laState && laState.valModeBy) || {};
  const v=by[laValPinKey()];
  return (v==='dynasty' || v==='redraft') ? v : 'auto';
}
function laSetValMode(mv){
  laState.valModeBy = laState.valModeBy || {};
  if(mv==='dynasty' || mv==='redraft') laState.valModeBy[laValPinKey()]=mv; else delete laState.valModeBy[laValPinKey()];
  renderLeagueAnalyzer();
}
// What the numbers on this page ARE — the chart, or rest-of-season worth — said in one tag,
// with the pin beside it where the league type leaves a choice (keeper / dynasty).
function laValueBasisHTML(){
  const hist=laHistoricalSeason(), red=laIsRedraft();
  const dvAsof=(typeof DYNASTY_VALUES!=='undefined' && DYNASTY_VALUES && DYNASTY_VALUES.asof) ? ` · ${DYNASTY_VALUES.asof}` : '';
  const txt = hist ? `${hist} · value over replacement` : (red ? 'rest-of-season value' : `dynasty chart${dvAsof}`);
  const tip = hist ? 'A finished season is valued on what actually happened.'
    : red ? 'Value over replacement from your projections, blended with this season’s games as they come (one week barely moves it; five weeks move it a lot). Week-to-week form counts here — redraft and chopped leagues, or a league you pinned to VOR.'
          : 'FantasyPros dynasty trade values with the tier boost. The season’s games do not move these — a market chart does.';
  const pinned = laValPin()!=='auto' ? '<span class="la-basis-pin">pinned</span>' : '';
  return `<span class="la-basis" title="${escAttr(tip)}">${escHtml(txt)}${pinned}</span>`;
}
function laValPinBarHTML(){
  if(laHistoricalSeason() || (leagueSnapshot && (leagueSnapshot.leagueType===0 || leagueSnapshot.leagueType===3))) return '';
  const valBar = `<span class="la-valmode" title="Keeper leagues sit between the two: they carry rosters forward like dynasty but reset like redraft. Pin whichever lens fits this league; the pin is remembered for this league only.">
    <span class="la-lens-lbl">Value:</span>
    ${['auto','redraft','dynasty'].map(mv=>`<button class="format-btn ${laValPin()===mv?'active':''}" onclick="laSetValMode('${mv}')">${mv==='auto'?`Auto (${laValMode()})`:mv==='redraft'?'VOR':'Dynasty'}</button>`).join('')}
  </span>`;
  return valBar + laValSourceBarHTML();
}
// The Source control: chart vs the tradesourced blend. Only shown on the dynasty basis (the
// blend is a chart tilt — it means nothing to VOR) and only when the corpus actually covers
// this league's market. `n` on the win/loss of a whole market keeps thin days from moving much.
function laValSourceBarHTML(){
  if(laIsRedraft() || !laHasTradeData()) return '';
  const src=laValSource();
  const tvAsof=(TRADE_VALUES && TRADE_VALUES.asof) ? ` · ${TRADE_VALUES.asof}` : '';
  const opts=[['fp','Chart'],['blend','Blend'],['market','Market']];
  return `<span class="la-valmode la-valsrc" title="Chart is the FantasyPros dynasty values verbatim. Blend nudges each player toward what real Sleeper trades pay, weighted by how often they're traded (thinly-traded players barely move). Market applies the full trade-implied value${tvAsof}.">
    <span class="la-lens-lbl">Source:</span>
    ${opts.map(([k,lbl])=>`<button class="format-btn ${src===k?'active':''}" onclick="laSetValSource('${k}')">${lbl}</button>`).join('')}
  </span>`;
}

// K and DEF live outside the projection builder's universe (POS_KEEP is QB/RB/WR/TE), so the
// analyzer carries its own small map for them, captured at snapshot time. Sleeper publishes
// season projections for both; we use its projected points as the starting point and derive a
// replacement level the same way computeVOR does — last starter consumed at that position.
function laKdefVorMap(){
  const m=new Map();
  const s=leagueSnapshot;
  if(!s || !Array.isArray(s.kdef) || !s.kdef.length) return m;
  const slots=s.rosterPositions||[];
  const teams=s.teams||12;
  ['K','DEF'].forEach(pos=>{
    const pool=s.kdef.filter(x=>x.pos===pos && x.pts!=null).sort((a,b)=>b.pts-a.pts);
    if(!pool.length) return;
    const n=slots.filter(x=>x===pos).length*teams;
    // No slot for this position in the league → nothing is startable, so everyone sits at
    // the top of the pool as replacement (VOR 0) rather than inheriting a phantom baseline.
    const base = n>0 ? pool[Math.min(Math.max(n-1,0), pool.length-1)].pts : pool[0].pts;
    pool.forEach(x=>{
      const vor=+(x.pts-base).toFixed(1);
      m.set(ecrNormName(x.name)+'|'+pos, vor);
      // Insurance for defenses: the roster names them from TEAM_NAMES while the projections
      // name them from Sleeper. Those agree today ("Philadelphia Eagles D/ST" both sides),
      // but a club missing from TEAM_NAMES falls back to the bare code — so register the
      // team abbreviation as an alias and the lookup still resolves.
      if(pos==='DEF' && x.team) m.set(ecrNormName(x.team)+'|DEF', vor);
    });
  });
  return m;
}

// Snapshots taken before K/DEF capture existed have no `kdef`, which silently prices every
// kicker and defense at 0 — and since laRankOf counts how many beat you, a league where
// everyone is 0 shows EVERY team ranked 1st at those slots. Rather than force a re-sync,
// backfill the snapshot in the background the first time we notice, then re-render.
let _laKdefBackfilling=false;
function laEnsureKdef(){
  const s=leagueSnapshot;
  if(!s || _laKdefBackfilling) return;
  if(Array.isArray(s.kdef) && s.kdef.length) return;
  if(!(s.rosterPositions||[]).some(x=>x==='K'||x==='DEF')) return;
  _laKdefBackfilling=true;
  laFetchKdef(s.season).then(rows=>{
    _laKdefBackfilling=false;
    if(!rows || !rows.length) return;
    leagueSnapshot.kdef=rows;
    try{ saveSession(); }catch(e){}
    renderLeagueAnalyzer();
  }).catch(()=>{ _laKdefBackfilling=false; });
}

// When the snapshot is an earlier season of the league, "value" should mean what players
// actually DID that year, not what we project for the upcoming one — otherwise a historical roster
// gets priced on current projections and reads as nonsense. Returns the season string when the
// snapshot predates the projection season, else null.
function laHistoricalSeason(){
  const s=leagueSnapshot;
  if(!s || !s.season) return null;
  const chain=s.seasonChain;
  if(Array.isArray(chain) && chain.length>1){
    // "Previous" is relative to the league's OWN lineage, not to the projection year. That
    // matters in the off-season: Sleeper doesn't roll a league over until the new year starts,
    // so a live dynasty league can still be labelled one year behind projections — comparing against
    // PROJ_SEASON would wrongly call the CURRENT league historical and strip its dynasty
    // values. Newest season in the chain is current; anything older is a look-back.
    const newest=Math.max(...chain.map(c=>parseInt(c.season,10)||0));
    return (parseInt(s.season,10) < newest) ? String(s.season) : null;
  }
  // No chain discovered yet. Fall back to the projection year but allow a season of slack so
  // an un-rolled-over current league isn't misread as history while the walk is in flight.
  const snap=parseInt(s.season,10), proj=parseInt(PROJ_SEASON,10);
  return (snap && proj && snap < proj-1) ? String(snap) : null;
}
// Build that season's player list (with .vor attached by computeVOR) without disturbing the
// user's live view. SEED/userProj/activeSeason are swapped for the duration and restored in
// a finally, so an exception can't strand the app on a reference season.
// Make sure we have a stat seed for `season`. The embedded HISTORY block only covers the
// seasons build_seed captured, but Sleeper serves season stats much further
// back — so for anything older we pull it live, cache it, and re-render. Returns true when the
// data is ready now, false when a fetch is in flight (callers render 0s for one paint).
let _laSeasonFetching={};
function laEnsureSeasonStats(season){
  season=String(season);
  if(typeof seasonStatsCache==='undefined') return false;
  if(seasonStatsCache[season]) return true;
  // Free path first: build from the embedded history block if it covers this year.
  try{
    if(typeof buildSeedFromHistory==='function'){
      const built=buildSeedFromHistory(season);
      if(built){ seasonStatsCache[season]=built; return true; }
    }
  }catch(e){}
  if(_laSeasonFetching[season]) return false;
  _laSeasonFetching[season]=true;
  (async()=>{
    try{
      const players=await loadSleeperPlayers();
      const rows=await sleeperFetch(SLEEPER_STATS_URL(season));
      const idx={};
      (rows||[]).forEach(r=>{ const n=normalizeSleeperRow(r); if(n && n.pid) idx[n.pid]=n; });
      if(Object.keys(idx).length){
        seasonStatsCache[season]=assembleSeed(players, idx);
        _laVorCache=null; _laDefierCut=null;
        // Clear the in-flight flag BEFORE repainting, or the header renders the
        // "loading…" note on the very paint that already has the data.
        _laSeasonFetching[season]=false;
        renderLeagueAnalyzer();
      }
    }catch(e){ /* offline or no data that far back — the view just stays unvalued */ }
    finally{ _laSeasonFetching[season]=false; }
  })();
  return false;
}
// True while we're fetching a season's stats — lets the view say so instead of showing zeros
// with no explanation.
function laSeasonLoading(){
  const h=laHistoricalSeason();
  return !!(h && _laSeasonFetching[String(h)]);
}
function laHistoricalPlayerList(season){
  if(!laEnsureSeasonStats(season)) return [];
  const savedSeed=SEED, savedProj=userProj, savedActive=activeSeason;
  try{
    SEED=seasonStatsCache[season];
    userProj={};              // throwaway derived state; never touches the working set
    activeSeason=season;
    return buildPlayerList(); // computeVOR runs inside, using THIS league's slots + scoring
  }catch(e){ return []; }
  finally{ SEED=savedSeed; userProj=savedProj; activeSeason=savedActive; }
}

// Everything the analyzer's derived maps depend on: projection edits bump the build-list
// epoch (markTeamEdited → invalidateBuildPlayerCache), scoring/format/league shape have
// their own signatures, and the historical lens + snapshot ride alongside. Keying the memo
// on this instead of clearing per render means a tab/chip tap stops paying a full
// buildPlayerList walk (~1,100 object clones + ~4,500 regex calls) before any HTML renders.
function _laDerivedSig(){
  return [
    (typeof _buildPlayerCacheEpoch!=='undefined')?_buildPlayerCacheEpoch:0,
    String(activeSeason), String(rankFormat),
    (typeof buildPlayerScoringSig==='function')?buildPlayerScoringSig():'',
    (typeof buildPlayerShapeSig==='function')?buildPlayerShapeSig():'',
    String(laHistoricalSeason()||''),
  ].join('|');
}
// name|pos → VOR. Memoized on _laDerivedSig + the snapshot object, so edits to your
// projections still show up immediately (they bump the epoch) while plain re-renders reuse it.
let _laVorCache=null;
function laVorMap(){
  const sig=_laDerivedSig()+'|'+((typeof TC_INSEASON!=='undefined'&&TC_INSEASON&&TC_INSEASON.asof)||'')+'|'+((typeof laCurrentWeek==='function')?laCurrentWeek():'');
  if(_laVorCache && _laVorCache.sig===sig && _laVorCache.snap===leagueSnapshot) return _laVorCache.m;
  const m=new Map();
  try{
    const hist=laHistoricalSeason();
    const list=hist ? laHistoricalPlayerList(hist) : buildProjectionList();
    list.forEach(p=>{ if(p.vor!=null) m.set(ecrNormName(p.name)+'|'+p.pos, p.vor); });
    // In season the preseason VOR gives way to rest-of-season worth (laRosValueMap).
    if(!hist) laRosValueMap().forEach((v,k)=>m.set(k,v));
  }catch(e){ /* seed not loaded → empty map; views render 0s rather than crashing */ }
  laKdefVorMap().forEach((v,k)=>m.set(k,v));
  _laVorCache={sig, snap:leagueSnapshot, m};
  return m;
}
const LA_VOR_SCALE = 100;   // lift VOR into the same working range as (chart pts x LA_VAL_SCALE)
// In season a redraft asset is worth what he will score FROM HERE, not what August thought:
// the per-game rate the weekly model trusts (laInSeasonBlend — the season's share ramps
// with games played, so one bad week moves a WR1 a little and three in a row move him a
// lot; a long-term absence halves it) over the replacement level, times the weeks
// left. Replacement is half a bench body per team past the last starter — what the wire
// hands you for free — so a useful bench player carries worth and a hot waiver back who
// has outrun that level is not a zero. Same units as the preseason VOR (season points over
// replacement), so the trade calculator and the Waivers tab read it unchanged.
const LA_ROS_LONG_OUT = { IR:1, PUP:1, Sus:1, Suspended:1, NA:1, DNR:1 };
function laRosValueMap(){
  const m=new Map();
  if(typeof hasSeasonStarted!=='function' || !hasSeasonStarted()) return m;
  let list=[]; try{ list=buildProjectionList()||[]; }catch(e){ return m; }
  const wk=(typeof laCurrentWeek==='function')?laCurrentWeek():1;
  const weeksLeft=Math.max(1, 18-wk);
  const form=(typeof laWeeklyFormMap==='function')?laWeeklyFormMap():null;
  const byPos={QB:[],RB:[],WR:[],TE:[]};
  list.forEach(p=>{
    if(!byPos[p.pos]) return;
    const pace=(typeof paceForPlayer==='function')?paceForPlayer(p.name,p.pos,p.player_id):null;
    const projG=(pace&&pace.projGames>0)?pace.projGames:17;
    const fp=(p.fpts!=null)?+p.fpts:((typeof calcFpts==='function')?(+calcFpts(p)||0):0);
    const base=fp/projG, gp=pace?pace.gp:0, seas=(pace&&gp>0)?pace.act/gp:null;
    const fe=form?(form.get(String(p.player_id||''))||form.get(ecrNormName(p.name)+'|'+p.pos)):null;
    const rec3=fe?fe.f3:null;
    // rest-of-season WORTH: the squared ramp — one game is noise against the season
    let r=laInSeasonBlend(base, seas, rec3, gp, (typeof LA_BLEND_VALUE_POW!=='undefined')?LA_BLEND_VALUE_POW:2);
    const sp=(typeof sleeperPlayers!=='undefined'&&sleeperPlayers)?sleeperPlayers[String(p.player_id||'')]:null;
    const st=sp&&sp.injury_status?String(sp.injury_status):'';
    if(st && LA_ROS_LONG_OUT[st]) r*=0.5;
    byPos[p.pos].push({key:ecrNormName(p.name)+'|'+p.pos, r});
  });
  const shape=(typeof leagueStarterCounts==='function')?leagueStarterCounts():null;
  const teams=(shape&&shape.teams)||12, base=(shape&&shape.base)||{QB:1,RB:2,WR:2,TE:1};
  const flexTypes=(shape&&shape.flexTypes)||{FLEX:1,WRRB_FLEX:0,REC_FLEX:0}, superflex=(shape&&shape.superflex)||0;
  Object.keys(byPos).forEach(k=>byPos[k].sort((a,b)=>b.r-a.r));
  const used={QB:base.QB*teams, RB:base.RB*teams, WR:base.WR*teams, TE:base.TE*teams};
  const idx={QB:used.QB, RB:used.RB, WR:used.WR, TE:used.TE};
  [['WRRB_FLEX',['RB','WR']],['REC_FLEX',['WR','TE']],['FLEX',['RB','WR','TE']],['SF',['QB','RB','WR','TE']]].forEach(([ft,elig])=>{
    let left=(ft==='SF'?superflex:((flexTypes&&flexTypes[ft])||0))*teams;
    while(left>0){ let bp=null,bv=-Infinity; elig.forEach(pos=>{ const nx=byPos[pos][idx[pos]]; if(nx&&nx.r>bv){bv=nx.r;bp=pos;} }); if(!bp) break; idx[bp]++; used[bp]++; left--; }
  });
  Object.keys(byPos).forEach(pos=>{
    const pool=byPos[pos]; if(!pool.length) return;
    const at=Math.max(0, Math.min(pool.length-1, used[pos]+Math.round(teams*0.5)-1));
    const repl=pool[at].r;
    pool.forEach(x=>m.set(x.key, +(Math.max(0, x.r-repl)*weeksLeft).toFixed(1)));
  });
  return m;
}
function laRedraftVal(name,pos,team){
  const map=laVorMap();
  let v=map.get(ecrNormName(name)+'|'+pos);
  if(v==null && pos==='DEF' && team) v=map.get(ecrNormName(team)+'|DEF');
  if(v==null) return 0;
  // Below replacement = streamable off waivers, so no trade value. Clamping at 0 rather than
  // going negative keeps the consolidation weights and fairness bands — which all assume
  // non-negative asset values — behaving exactly as they do under the dynasty lens.
    return Math.max(0, Math.round(v * LA_VOR_SCALE));
}
// THE value entry point. Every tab reads worth through here, so switching lens switches the
// whole analyzer coherently instead of one view at a time.
function laVal(name,pos,team){ return laIsRedraft() ? laRedraftVal(name,pos,team) : laDynVal(name,pos); }
// Rookie picks are dynasty capital; in a redraft league they don't exist as assets.
function laPickValFor(season,round,origRosterId){ return laIsRedraft() ? 0 : laPickVal(season,round,origRosterId); }

// Player thumbnail. Team defenses have no headshot (they're not people and aren't in the
// Sleeper player DB), so they render the club logo instead — Sleeper keys a DEF by its team
// abbreviation, which is exactly what NFL_LOGO wants.
// Resolve a defense's TEAM CODE from however it's named — "PHI", "Philadelphia Eagles",
// "philadelphia eagles dst" (the VOR map's normalized keys) all land on PHI. Defenses have
// no headshot; the club logo IS the icon, so a missing code means a blank row.
function laDefTeamCode(name){
  const raw=String(name||'').trim();
  if(!raw) return '';
  const up=raw.toUpperCase();
  if(/^[A-Z]{2,3}$/.test(up) && typeof TEAM_NAMES!=='undefined' && TEAM_NAMES[up]) return up;
  const n=ecrNormName(raw);
  if(Array.isArray(TEAMS)){
    for(const c of TEAMS){
      if(n.startsWith(ecrNormName(teamDisplayName(c)))) return c;
    }
  }
  return '';
}
function laPlayerImg(p, cls){
  cls = cls || 'player-headshot';
  const isDef = p.pos==='DEF';
  let code = isDef ? (p.team || p.id || p.player_id) : null;
  if(isDef && !code) code = laDefTeamCode(p.name);   // waiver rows arrive team-less
  if(isDef && code) return imgTag(NFL_LOGO(String(code).toUpperCase()), cls+' la-def-logo');
  return imgTag(hsPack({player_id:p.player_id||p.id, name:p.name, pos:p.pos}), cls);
}

// League / team icons — real Sleeper avatars with emoji fallback (older persisted snapshots
// predate avatar capture, and orphan rosters have none; both degrade gracefully).
// Avatar URLs are MEMBER-CONTROLLED strings (Sleeper metadata.avatar / ESPN team logo) —
// escape them and accept only http(s) so a crafted value can't inject markup or a javascript: URL.
function _laSafeAvatar(u){
  const v=String(u||'').trim();
  return /^https?:\/\//i.test(v) ? escAttr(v) : null;
}
function laLeagueIcon(s,cls){ const u=s&&_laSafeAvatar(s.avatar); return u?`<img src="${u}" class="${cls}" onerror="if(this.parentNode)this.outerHTML=TC_ICON('stadium')">`:TC_ICON('stadium'); }
function laTeamIcon(t,cls){ const u=t&&_laSafeAvatar(t.avatar); return u?`<img src="${u}" class="${cls}" onerror="if(this.parentNode)this.outerHTML=TC_ICON('football')">`:'<span class="'+cls+' la-av-blank">'+TC_ICON('football')+'</span>'; }

// ── Entry + navigation ───────────────────────────────────────────────────────
function openLeagueAnalyzer(){
  // Snapshot where we were so leaving the analyzer returns here (see showProjectionsView).
  if(typeof rememberProjectionsView==='function') rememberProjectionsView();
  laState.step = leagueSnapshot ? 'view' : 'start';
  currentPhase='League';
  renderContent();
  refreshLeagueSyncBtn();
  laMaybeAutoRefreshSnapshot('open');
}
function leaveLeagueAnalyzer(){ showProjectionsView(); }
// Header button reflects state: plain sync CTA before a snapshot, league name after.
function refreshLeagueSyncBtn(){
  // The League entry point lives in the ☰ menu now; show the synced league's icon + name
  // there so the menu doubles as the sync indicator the old header button used to be.
  const label = leagueSnapshot
    ? `${laLeagueIcon(leagueSnapshot,'la-btn-av')} ${escHtml(leagueSnapshot.name)}`
    : TC_ICON('stadium')+' Leagues';
  const m=document.getElementById('menuLeagueView');
  if(m) m.innerHTML = label;
  // Kept for any build that still renders the old header button.
  const b=document.getElementById('leagueSyncBtn');
  if(b){ b.innerHTML = leagueSnapshot ? label : '\ud83d\udd17 My League';
      if(b.classList && typeof b.classList.toggle==='function') b.classList.toggle('synced', !!leagueSnapshot);
      else if(b.classList && leagueSnapshot && typeof b.classList.add==='function') b.classList.add('synced');
      else if(b.classList && !leagueSnapshot && typeof b.classList.remove==='function') b.classList.remove('synced'); }
}

// ── Remembered Sleeper profile (leagues for quick switching) ─────────────────
// Kept in its own localStorage key rather than the projection session, deliberately: the
// session payload is season-guarded (restoreSession refuses a payload whose season doesn't
// match PROJ_SEASON), so folding the league list in there would silently lose it every
// season rollover. It's also tiny and unrelated to projections, so clearing your working
// set shouldn't forget which leagues you're in.
// Shape: {username, user:{user_id,display_name,avatar}, leagues:[...], fetchedAt}
const TC_SLEEPER_KEY = 'triplecrown.sleeper.v1';
function laSaveSleeperProfile(username, user, leagues){
  if(!persistAvailable()) return;
  try{
    localStorage.setItem(TC_SLEEPER_KEY, JSON.stringify({
      username: username || '',
      user: user ? {user_id:user.user_id, display_name:user.display_name, avatar:user.avatar||null} : null,
      // Store only what the switcher renders — a full league object carries roster_positions,
      // scoring settings and metadata we'd never read here.
      leagues: (leagues||[]).map(lg=>({
        league_id: lg.league_id, name: lg.name, total_rosters: lg.total_rosters,
        type: (lg.settings&&lg.settings.type)||0,
        sf: (lg.roster_positions||[]).includes('SUPER_FLEX'),
        avatar: lg.avatar||null,
        // In-season only leagues that are actually being played belong in the hub and the
        // card's leagues pill: Sleeper's status (in_season / drafting / pre_draft / complete)
        // and our own "carried over from last year" flag ride along.
        status: lg.status||null, season: lg.season||null, stale: !!lg.stale,
      })),
      fetchedAt: Date.now(),
    }));
  }catch(e){ /* quota / serialization — the switcher just won't have history */ }
}
function laLoadSleeperProfile(){
  if(!persistAvailable()) return null;
  try{
    const raw = localStorage.getItem(TC_SLEEPER_KEY);
    if(!raw) return null;
    const p = JSON.parse(raw);
    return (p && Array.isArray(p.leagues)) ? p : null;
  }catch(e){ return null; }
}
// ── Remembered ESPN account ──────────────────────────────────────────────────
// Mirrors the Sleeper profile above, keyed on the SWID instead of a username. Kept in its own
// key for the same reason: it's tiny, unrelated to projections, and must survive both a season
// rollover and a cleared working set.
// Shape: {swid, username, leagues:[{leagueId,season,teamId,name,teams,teamName}], fetchedAt}
const TC_ESPN_KEY = 'triplecrown.espn.v1';
function laSaveEspnProfile(swid, leagues, username){
  if(!persistAvailable()) return;
  try{
    localStorage.setItem(TC_ESPN_KEY, JSON.stringify({
      swid: swid||'', username: username||null,
      leagues: (leagues||[]).map(l=>({
        leagueId:l.leagueId, season:l.season, teamId:l.teamId,
        name:l.name, teams:l.teams, teamName:l.teamName, readable:l.readable,
      })),
      fetchedAt: Date.now(),
    }));
  }catch(e){ /* quota — the switcher just won't have history */ }
}
function laLoadEspnProfile(){
  if(!persistAvailable()) return null;
  try{
    const raw=localStorage.getItem(TC_ESPN_KEY);
    if(!raw) return null;
    const p=JSON.parse(raw);
    return (p && Array.isArray(p.leagues)) ? p : null;
  }catch(e){ return null; }
}

// Sync a remembered league straight from the switcher (by ref — the saved list is independent
// of laState.leagues, so index-based laPickLeague isn't safe here).
async function laSyncSavedLeague(leagueId){
  if(!leagueId || laState.busy) return;
  await laTakeSnapshot(leagueId);
}

// Quick-switch list shown under the username field: the leagues we already know this
// account is in. Excludes the league you're currently synced to (you'd be re-syncing what
// you already have — that's what ↻ Resync is for) and the draft-page linked league (already
// offered as its own button right above, so listing it twice would be noise).
// Returns '' when there's nothing worth showing, so first-run stays clean.
function laSavedLeaguesHTML(){
  const currentRef = leagueSnapshot ? String(laSnapshotRef()) : null;
  const linkedRef  = (window._laLinkedLeague && String(window._laLinkedLeague.id)) || null;
  const rows=[];
  const sp = laLoadSleeperProfile();
  (sp && sp.leagues || []).forEach(lg=>{
    rows.push({ ref:String(lg.league_id), platform:'Sleeper',
                name:lg.name||'League',
                sub:`${lg.total_rosters||'?'}-team · ${lg.type===2?'dynasty':lg.type===1?'keeper':lg.type===3?'chopped':'redraft'}${lg.sf?' · SF':''}` });
  });
  const ep = laLoadEspnProfile();
  (ep && ep.leagues || []).forEach(lg=>{
    rows.push({ ref:laRefKey({provider:'espn', leagueId:lg.leagueId, season:lg.season}), platform:'ESPN',
                name:lg.name||'ESPN League',
                sub:`${lg.season}${lg.teams?` · ${lg.teams}-team`:''}${lg.teamName?` · ${lg.teamName}`:''}` });
  });
  const others = rows.filter(r=>r.ref!==currentRef && r.ref!==linkedRef);
  if(!others.length) return '';
  const who = (sp && sp.user && sp.user.display_name) || (sp && sp.username) || 'your accounts';
  return `<div class="la-saved">
    <div class="la-saved-title">Your other leagues <span class="la-saved-who">— ${escHtml(who)}</span></div>
    <div class="la-league-list">
      ${others.map(lg=>`
        <button class="la-league" ${laState.busy?'disabled':''}
                onclick="laSyncSavedLeague('${escJsSingle(lg.ref)}')">
          <b>${escHtml(lg.name)}</b>
          <span><span class="la-plat">${lg.platform}</span>${escHtml(lg.sub)}</span>
        </button>`).join('')}
    </div>
    <div class="la-saved-note">or search another account above</div>
  </div>`;
}

// ── Setup screen ─────────────────────────────────────────────────────────────
// One screen, one tab per platform. Everything past the snapshot is provider-blind, so this
// is the only place in the analyzer that knows more than one fantasy site exists.
// Yahoo is deliberately absent. Its Fantasy Sports scope is not grantable to a self-serve
// app — `scope=fspt-r` returns invalid_scope, and the registration form no longer offers the
// permission at all; access now goes through Yahoo's approval queue. Rather than show a
// greyed-out tab promising something with no timeline, the app simply does not claim to
// support Yahoo. The gateway retains a working OAuth implementation should that change.
const LA_PROVIDERS = [
  { id:'sleeper', label:'Sleeper', on:true },
  { id:'espn',    label:'ESPN',    on:true },
];
function laSetProvider(p){
  if(laState.busy) return;
  laState.provider=p; laState.error=null; laState.leagues=[]; laState.step='start';
  renderLeagueAnalyzer();
}
function laSetupStartHTML(){
  const tabs=`<div class="la-prov-tabs">${LA_PROVIDERS.map(p=>
    `<button class="la-prov ${laState.provider===p.id?'active':''}${p.on?'':' la-prov-off'}"
             ${laState.busy?'disabled':''} onclick="laSetProvider('${p.id}')">${p.label}</button>`).join('')}</div>`;
  const prov=LA_PROVIDERS.find(p=>p.id===laState.provider)||LA_PROVIDERS[0];
  const values=DYNASTY_VALUES&&DYNASTY_VALUES.asof?` (<b>${DYNASTY_VALUES.asof}</b> update)`:'';
  const linked=window._laLinkedLeague?`<div class="la-linked">or <button class="btn btn-sm btn-accent" ${laState.busy?'disabled':''}
    onclick="laTakeSnapshot('${escJsSingle(window._laLinkedLeague.id)}')">${TC_ICON("link")} Sync ${escHtml(window._laLinkedLeague.name)}</button>
    <span class="la-linked-note">(the league linked on your draft/rankings page)</span></div>`:'';

  if(!prov.on){
    return `${tabs}
      <div class="la-setup-title">${escHtml(prov.label)} leagues</div>
      <div class="la-setup-body">${escHtml(prov.note||'Not available yet.')}</div>
      ${laSavedLeaguesHTML()}`;
  }
  if(laState.provider==='espn'){
    const prof=laLoadEspnProfile()||{};
    // Once we know the account, this screen behaves exactly like the Sleeper one: it opens on
    // the league list. The identify-yourself step only ever happens on first use.
    const known=!!prof.swid;
    return `${tabs}
      <div class="la-setup-title">Sync your ESPN league</div>
      <div class="la-setup-body">Reads your league's teams, owners, rosters and scoring from ESPN — every player,
        stat and projection still comes from Sleeper, so rankings and values work exactly as they do for a Sleeper league.</div>
      <div class="la-row">
        <input id="laEspnLeague" placeholder="Paste your ESPN league link"
               onkeydown="if(event.key==='Enter')laSubmitEspnLeague()">
        <button class="btn btn-accent" ${laState.busy?'disabled':''} onclick="laSubmitEspnLeague()">${laState.busy?'Loading…':known?'Sync':'Continue'}</button>
      </div>
      <div class="la-note">Open your league on ESPN and copy the address bar — it looks like
        <code>fantasy.espn.com/football/league?leagueId=…</code>. ${known?'':'We\u2019ll ask which manager is you, then find your other leagues automatically.'}</div>
      ${known?`<div class="la-alt">
        <div class="la-alt-title">or pick from your account</div>
        <button class="btn btn-sm" ${laState.busy?'disabled':''} onclick="laEspnRefreshLeagues()">${TC_ICON("link")} Show my ESPN leagues</button>
      </div>`:''}
      <div class="la-note la-warn">Only leagues set to <b>public</b> can be read. ESPN's private-league cookies
        can't be sent from another site, so a private league will fail with a message telling you which setting to change.</div>
      ${linked}
      ${laSavedLeaguesHTML()}`;
  }
  return `${tabs}
    <div class="la-setup-title">Sync your Sleeper league</div>
    <div class="la-setup-body">Takes a snapshot of every roster, owner, and future pick — then values them with the
      FantasyPros dynasty trade chart${values}.
      Nothing auto-refreshes; you control when the snapshot updates.</div>
    <div class="la-row">
      <input id="laUsername" placeholder="Sleeper username" value="${escAttr((laLoadSleeperProfile()||{}).username||'')}"
             onkeydown="if(event.key==='Enter')laSubmitUsername()">
      <button class="btn btn-accent" ${laState.busy?'disabled':''} onclick="laSubmitUsername()">${laState.busy?'Looking up…':'Find my leagues'}</button>
    </div>
    ${linked}
    ${laSavedLeaguesHTML()}`;
}

// ── ESPN: identifying the account ────────────────────────────────────────────
// ESPN has no username lookup, and a SWID is a cookie value no ordinary user can produce. So
// we start from the one identifier an ESPN user always has — their league link — and read the
// account id out of that league's own member list. Flow:
//
//   paste league link → "which manager is you?" → SWID learned (and kept) → all their leagues
//
// After the first time, the SWID is remembered and the ESPN tab opens straight on the league
// list, exactly like the Sleeper tab does with a remembered username.
async function laSubmitEspnLeague(){
  const inp=document.getElementById('laEspnLeague');
  const ref=espnParseLeagueRef(inp?inp.value:'');
  if(!ref){ toast('Paste your ESPN league link (or just the league ID)','err'); return; }
  const season=ref.season||String(PROJ_SEASON);
  const prof=laLoadEspnProfile();
  // Account already known → this is just "sync that league".
  if(prof && prof.swid){
    await laTakeSnapshot(laRefKey({provider:'espn', leagueId:ref.leagueId, season}));
    return;
  }
  laState.busy=true; laState.error=null; renderLeagueAnalyzer();
  try{
    const got=await espnFetchLeagueMembers(ref.leagueId, season);
    laState.espnLeague={ leagueId:ref.leagueId, season:got.season, name:got.leagueName };
    laState.espnMembers=got.members;
    laState.step='espn-who';
    laState.busy=false;
    // A one-manager league (or one we can't read owners from) has nothing to disambiguate.
    if(got.members.length===1){ laState.busy=true; renderLeagueAnalyzer(); await laEspnPickMember(0); return; }
    if(!got.members.length){
      laState.step='start';
      laState.error='Couldn\u2019t read the managers in that league. It may not be public.';
    }
  }catch(e){
    laState.busy=false; laState.step='start';
    laState.error=laEspnErrorText(e);
  }
  renderLeagueAnalyzer();
}

// "Which manager is you?" — the click that turns a league into an account.
async function laEspnPickMember(idx){
  const m=laState.espnMembers[idx];
  const lg=laState.espnLeague;
  if(!m || !lg) return;
  laState.busy=true; laState.error=null; renderLeagueAnalyzer();
  let leagues=[];
  try{
    leagues=await espnFetchFanLeagues(m.swid);
  }catch(e){ leagues=[]; }   // non-fatal: we can still sync the league they pasted
  // Make sure the league they actually pasted is in the list even if the fan profile didn't
  // mention it (it only reports PUBLIC leagues, and its view can lag a fresh one).
  if(!leagues.some(l=>String(l.leagueId)===String(lg.leagueId))){
    leagues.unshift({ leagueId:lg.leagueId, season:lg.season, teamId:m.teamId,
                      name:lg.name, teams:laState.espnMembers.length, teamName:m.teamName });
  }
  // Label the ones we can't read BEFORE showing the list (see espnMarkReadable).
  try{ await espnMarkReadable(leagues); }catch(e){}
  laSaveEspnProfile(m.swid, leagues, m.name);
  laState.leagues=leagues;
  laState.busy=false;
  // One league → skip the picker entirely and sync it.
  const usable=leagues.filter(l=>l.readable!==false);
  if(usable.length===1 && leagues.length===1){ await laPickLeague(0); return; }
  laState.step='pick';
  renderLeagueAnalyzer();
}

// Re-list the account's leagues (the ☰ "Show my ESPN leagues" path, and after a re-sync).
async function laEspnRefreshLeagues(){
  const prof=laLoadEspnProfile();
  if(!prof || !prof.swid){ laState.step='start'; renderLeagueAnalyzer(); return; }
  laState.busy=true; laState.error=null; laState.provider='espn'; renderLeagueAnalyzer();
  try{
    const leagues=await espnFetchFanLeagues(prof.swid);
    try{ await espnMarkReadable(leagues); }catch(e){}
    laSaveEspnProfile(prof.swid, leagues.length?leagues:prof.leagues, prof.username);
    laState.leagues=leagues.length?leagues:(prof.leagues||[]);
    laState.step='pick'; laState.busy=false;
    if(!laState.leagues.length){
      laState.error=(leagues.totalLeagues>0)
        ? `ESPN says this account is in ${leagues.totalLeagues} league${leagues.totalLeagues===1?'':'s'}, but none of them are public — so none can be read. Set one to public in ESPN, or paste its link above.`
        : 'No public fantasy football leagues found on that ESPN account.';
    }
  }catch(e){
    laState.busy=false;
    laState.leagues=prof.leagues||[];
    laState.step=laState.leagues.length?'pick':'start';
    laState.error=`Couldn\u2019t reach ESPN (${e.message}).`;
  }
  renderLeagueAnalyzer();
}

// Start over from the league box (forgetting the remembered account).
function laEspnForgetAccount(){
  try{ if(persistAvailable()) localStorage.removeItem(TC_ESPN_KEY); }catch(e){}
  laState.step='start'; laState.leagues=[]; laState.error=null;
  renderLeagueAnalyzer();
}

// Season dropdown: jump to an earlier year of THIS league (discovered via previous_league_id).
// Hidden until the background chain walk finds more than one season. Past seasons are valued
// on that year's real stats — see laHistoricalSeason.
function laSeasonPicker(s){
  const chain=s.seasonChain;
  if(!Array.isArray(chain) || chain.length<2) return '';
  return `<select class="la-season-sel" title="Look back at an earlier season of this league"
      onchange="laGoToSeason(this.value)">
    ${chain.map(c=>`<option value="${escAttr(c.leagueId)}" ${String(c.leagueId)===String(laSnapshotRef(s))?'selected':''}>${c.season}</option>`).join('')}
  </select>`;
}
async function laGoToSeason(leagueId){
  if(!leagueId || laState.busy) return;
  if(leagueSnapshot && String(laSnapshotRef())===String(leagueId)) return;
  // Seed the cache with what we already know before switching, so the new snapshot inherits
  // the FULL chain (including the season we're leaving, which its own backward walk can't see).
  laCacheChain(laMergeChain(_laChainCache[String(leagueId)],
                            (leagueSnapshot && leagueSnapshot.seasonChain) || []));
  await laTakeSnapshot(leagueId);
  renderLeagueAnalyzer();
}

// ── Sync flow ────────────────────────────────────────────────────────────────
async function laSubmitUsername(){
  const inp=document.getElementById('laUsername');
  const username=inp?inp.value.trim():'';
  if(!username){ toast('Enter your Sleeper username','err'); return; }
  laState.busy=true; laState.error=null; renderLeagueAnalyzer();
  try{
    const user=await resolveSleeperUser(username);
    const leagues=await laFetchLeaguesForAnalyzer(user.user_id);
    laState.user=user; laState.leagues=leagues;
    laState.step='pick'; laState.busy=false;
    // Remember this account's leagues so "change league" can offer them directly next time
    // (including after a reload — laState itself is in-memory only).
    laSaveSleeperProfile(username, user, leagues);
    if(!leagues.length) laState.error='No NFL leagues found for this account.';
  }catch(e){
    laState.busy=false;
    laState.error=/No such/.test(e.message)?'Username not found on Sleeper.':`Couldn't reach Sleeper (${e.message}).`;
  }
  renderLeagueAnalyzer();
}
// Unlike the draft-follow lookup (which swaps whole-season when the current year is empty),
// the analyzer MERGES the current season with the previous one and dedupes by lineage. Reason:
// people routinely have some leagues already renewed for the new year and others (often
// redraft) not yet rolled over — the old all-or-nothing swap hid the un-renewed ones entirely.
// A prior-season league is only added when its lineage isn't already present via a newer entry,
// and it's tagged {stale:true, staleSeason} so the picker can label it "last active <year>".
async function laFetchLeaguesForAnalyzer(userId){
  const season=await fetchCurrentSeason();
  const prev=String(parseInt(season,10)-1);
  const [cur, old] = await Promise.all([
    sleeperFetch(SLEEPER_LEAGUES_URL(userId, season)).catch(()=>[]),
    sleeperFetch(SLEEPER_LEAGUES_URL(userId, prev)).catch(()=>[]),
  ]);
  const out=[...(cur||[])];
  const haveIds=new Set(out.map(l=>String(l.league_id)));
  // A current league points back to its prior year via previous_league_id — that id IS the
  // prior-season league, so anything reachable that way is already represented.
  const haveLineage=new Set(out.map(l=>String(l.previous_league_id||'')).filter(Boolean));
  (old||[]).forEach(l=>{
    const id=String(l.league_id);
    if(haveIds.has(id) || haveLineage.has(id)) return;
    out.push({...l, stale:true, staleSeason:prev});
  });
  return out;
}
async function laPickLeague(idx){
  const lg=laState.leagues[idx]; if(!lg) return;
  if(laState.provider==='espn'){
    // The fan lookup already told us which team is ours in this league — pass it through so
    // the snapshot stars the right roster without a second round-trip.
    await laTakeSnapshot(laRefKey({provider:'espn', leagueId:lg.leagueId, season:lg.season}),
                         { myTeamId: lg.teamId });
    return;
  }
  await laTakeSnapshot(lg.league_id);
}
async function laResync(){
  if(!leagueSnapshot) return;
  await laTakeSnapshot(laSnapshotRef());
}
function laChangeLeague(){
  laState.step='start'; laState.error=null; renderLeagueAnalyzer();
}
// Same, but reachable from the ☰ menu while you're in the Projections view: switch into the
// analyzer and land on its setup screen rather than re-rendering a view that isn't on screen.
function laMenuChangeLeague(){
  laState.step='start'; laState.error=null;
  currentPhase='League';
  renderContent();
}

// The snapshot itself: league + users + rosters + traded picks + the Sleeper player DB
// (for id→name/pos), assembled into one persisted object. This is the only network moment
// in the whole analyzer — everything downstream reads the snapshot.
// Sleeper season projections for K and DEF → [{name, pos, team, pts}]. Sleeper's own
// projected points are the starting point for valuing these two positions (the component
// scoring for field-goal distance buckets and points-allowed tiers isn't modelled yet), so
// a league with unusual K/DEF scoring will price them approximately rather than exactly.
async function laFetchKdef(season){
  const url=`https://api.sleeper.com/projections/nfl/${season}?season_type=regular`
          + `&position[]=K&position[]=DEF&order_by=pts_half_ppr`;
  const rows=await sleeperFetch(url);
  const out=[];
  (rows||[]).forEach(r=>{
    const pos=r.position||(r.player&&r.player.position);
    if(pos!=='K' && pos!=='DEF') return;
    const pl=r.player||{};
    const name=`${pl.first_name||''} ${pl.last_name||''}`.trim() || r.player_id;
    const st=r.stats||{};
    const pts=st.pts_half_ppr!=null?st.pts_half_ppr:(st.pts_ppr!=null?st.pts_ppr:st.pts_std);
    if(pts==null) return;
    // DEF rows are keyed by club, and the roster carries the same abbreviation as the id —
    // store the "<Club> D/ST" form the snapshot builds so the two sides match on lookup.
    out.push({ name: pos==='DEF' ? `${name} D/ST` : name,
               pos, team:r.team||pl.team||null, pts:+pts });
  });
  return out;
}

// Sleeper chains a league to its prior year via previous_league_id. Walk it (bounded) so the
// analyzer can offer a season dropdown — same league, earlier years, real final rosters.
// Runs in the background after a snapshot so it never delays the view.
async function laBuildSeasonChain(leagueId, season, name){
  const chain=[{season:String(season), leagueId:String(leagueId)}];
  let cur=leagueId;
  for(let i=0;i<8;i++){
    let lg;
    try{ lg=await sleeperFetch(LA_LEAGUE_URL(cur)); }catch(e){ break; }
    const prev=lg && lg.previous_league_id;
    if(!prev || prev==='0') break;
    let plg;
    try{ plg=await sleeperFetch(LA_LEAGUE_URL(prev)); }catch(e){ break; }
    if(!plg || !plg.season) break;
    chain.push({season:String(plg.season), leagueId:String(prev)});
    cur=prev;
  }
  return chain;
}
// ESPN keeps ONE league id for the life of the league and varies only the season in the URL,
// so there's no previous_league_id to follow — we probe backwards a year at a time and stop at
// the first season that isn't there. Chain entries carry provider REFS (see laRefKey) rather
// than bare ids, which is what lets the season picker tell 2024 from 2025 for the same league.
// Bounded to 6 look-backs and stops on the first gap, so a long-running league costs at most a
// handful of small requests once, in the background, after the snapshot is already on screen.
async function laBuildSeasonChainEspn(leagueId, season){
  const cur=parseInt(season,10);
  const chain=[{ season:String(season), leagueId:laRefKey({provider:'espn',leagueId,season}) }];
  if(!isFinite(cur)) return chain;
  for(let i=1;i<=6;i++){
    const y=String(cur-i);
    try{
      const d=await espnFetch(ESPN_LEAGUE_URL(y, leagueId, ['mSettings']));
      if(!d || !d.seasonId) break;
      chain.push({ season:y, leagueId:laRefKey({provider:'espn',leagueId,season:y}) });
    }catch(e){ break; }   // 401/404 = that season isn't public or doesn't exist
  }
  return chain;
}

// Every league in one lineage shares the same chain, so cache it under EVERY id in it. This
// is what makes the picker work in both directions: previous_league_id only walks BACKWARD,
// so a chain built from an older league id is [that year..earliest] and would otherwise drop the next season
// entry you arrived from. Cache + merge means once a season is known it stays reachable.
let _laChainCache = {};
function laMergeChain(a, b){
  const byId=new Map();
  [...(a||[]), ...(b||[])].forEach(c=>{ if(c && c.leagueId) byId.set(String(c.leagueId), c); });
  // Newest season first so the dropdown reads the way people think about years.
  return [...byId.values()].sort((x,y)=>parseInt(y.season,10)-parseInt(x.season,10));
}
function laCacheChain(chain){
  if(!chain || !chain.length) return chain;
  chain.forEach(c=>{ _laChainCache[String(c.leagueId)]=chain; });
  return chain;
}
// What the snapshot about to be replaced knows of this league's seasons has to outlive it. A
// sync builds a NEW snapshot, and its chain can only be re-walked backward from its own year —
// so after a reload (this cache empty) the re-sync of an EARLIER season's league rebuilt the
// picker from that year down: the seasons after it were gone and there was no way forward.
// Called with the ref a sync is about to load; the chain is kept when that league is in it.
function laKeepSeasonChain(ref){
  const s=leagueSnapshot;
  const chain=(s && Array.isArray(s.seasonChain)) ? s.seasonChain : null;
  if(!chain || !chain.length) return;
  const key=String(laRefKey(ref));
  if(chain.some(c=>c && String(c.leagueId)===key)) laCacheChain(laMergeChain(_laChainCache[key], chain));
}
// previous_league_id only points backward, so a league reached by an earlier year's id can
// never find the seasons after it on its own. The account's league list can: each league in
// it is walked back, and the one whose history passes through this league supplies the
// missing years. Once per league a session, and only when the chain stops short of the
// account's newest season — it is what rescues a picker that already lost its way forward.
let _laChainHealTried={};
function laHealSeasonChainForward(){
  const s=leagueSnapshot;
  if(!s || (s.provider && s.provider!=='sleeper') || typeof laLoadSleeperProfile!=='function') return;
  const ref=String(laSnapshotRef(s));
  if(_laChainHealTried[ref]) return;
  const prof=laLoadSleeperProfile();
  const have=new Set((s.seasonChain||[]).map(c=>String(c.leagueId)));
  const newest=Math.max(parseInt(s.season,10)||0, ...(s.seasonChain||[]).map(c=>parseInt(c.season,10)||0));
  const yr=(l)=>parseInt(l.season,10)||0;
  const cands=((prof && prof.leagues)||[]).filter(l=>l && l.league_id && !have.has(String(l.league_id)) && yr(l)>newest)
    .sort((a,b)=>((b.name===s.name)-(a.name===s.name)) || (yr(b)-yr(a))).slice(0,6);   // the same name first: a league rarely renames
  if(!cands.length) return;
  _laChainHealTried[ref]=true;
  (async()=>{
    for(const l of cands){
      let chain=null;
      try{ chain=await laBuildSeasonChain(l.league_id, l.season, l.name); }catch(e){ chain=null; }
      if(!chain || !chain.some(c=>String(c.leagueId)===ref)) continue;
      if(!leagueSnapshot || String(laSnapshotRef())!==ref) return;
      leagueSnapshot.seasonChain=laCacheChain(laMergeChain(leagueSnapshot.seasonChain, chain));
      try{ saveSession(); }catch(e){}
      renderLeagueAnalyzer();
      return;
    }
  })();
}
function laRefreshSeasonChain(){
  const s=leagueSnapshot;
  if(!s) return;
  const ref=laSnapshotRef(s);
  // Anything we already know about this lineage — from the cache, or carried on the snapshot.
  const known=laMergeChain(_laChainCache[String(ref)], s.seasonChain);
  if(known.length){
    const had=(s.seasonChain||[]).length;
    s.seasonChain=laCacheChain(known);
    // the chain rides the saved session, so a reload on an earlier season still knows the later ones
    if(known.length!==had){ try{ saveSession(); }catch(e){} }
    if(known.some(c=>String(c.leagueId)===String(ref)) && known.length>1){
      // Already complete enough to render the picker; no need to re-walk.
      laHealSeasonChainForward();
      return;
    }
  }
  const walk = (s.provider==='espn')
    ? laBuildSeasonChainEspn(s.leagueId, s.season)
    : laBuildSeasonChain(s.leagueId, s.season, s.name);
  walk.then(chain=>{
    if(!leagueSnapshot || laSnapshotRef()!==ref) return;
    // MERGE, never replace: the walk can only see this season and earlier.
    const merged=laMergeChain(leagueSnapshot.seasonChain, chain);
    leagueSnapshot.seasonChain=laCacheChain(merged);
    try{ saveSession(); }catch(e){}
    if(merged.length>1) renderLeagueAnalyzer();
    laHealSeasonChainForward();
  }).catch(()=>{});
}

// Dispatcher. Takes a provider ref (see laParseRef) and routes to the adapter that knows how
// to talk to that platform. Every adapter's contract is the same: produce a leagueSnapshot
// with players already resolved to Sleeper player_ids and roster slots already in Sleeper's
// vocabulary, so nothing downstream of here is provider-aware.
// Every sync/link/switch lands here once the new snapshot is in place. One choke point
// for all the per-league caches and view state that used to leak across leagues: the
// matchup rows keyed by week only, the redraft VOR map, the defier cut-offs, position
// ranks, VONA, and a viewTeam roster id that exists in every league.
let _laSyncSeq = 0;
function tcLeagueContextChanged(){
  try{ if(typeof _laMu!=='undefined' && _laMu){ _laMu.byWeek={}; _laMu.fetching={}; _laMu.lastSig=''; } }catch(e){}
  _laVorCache=null; _laPosRankCache=null; _laDefierCut=null;
  try{ if(typeof _vonaCache!=='undefined') _vonaCache={key:null,val:null}; }catch(e){}
  laState.viewTeam=null; laState.trade=null; laState.muWeek=null;
  try{ if(typeof laThReset==='function') laThReset(); }catch(e){}
  if(laState.rosterPick!==undefined) laState.rosterPick='all';
  if(typeof invalidateBuildPlayerCache==='function') invalidateBuildPlayerCache();
}

async function laTakeSnapshot(ref){
  const opts = (arguments.length>1 && arguments[1]) ? arguments[1] : null;
  const r = laParseRef(ref);
  laKeepSeasonChain(r);
  if(r.provider==='espn') return laTakeSnapshotEspn(r, opts);
  return laTakeSnapshotSleeper(r.leagueId, opts);
}

async function laTakeSnapshotSleeper(leagueId, opts){
  const background = !!(opts && opts.background);
  const mySeq = background ? _laSyncSeq : ++_laSyncSeq;
  if(!background){
    laState.busy=true; laState.error=null; renderLeagueAnalyzer();
  }
  try{
    const [lg, users, rosters, traded] = await Promise.all([
      sleeperFetch(LA_LEAGUE_URL(leagueId)),
      sleeperFetch(SLEEPER_LG_USERS_URL(leagueId)),
      sleeperFetch(LA_ROSTERS_URL(leagueId)),
      sleeperFetch(LA_TRADED_PICKS_URL(leagueId)).catch(()=>[]),
    ]);
    // Kicker + team-defense projections. These positions sit outside the projection builder
    // (POS_KEEP is QB/RB/WR/TE), so we capture Sleeper's own season projections for them and
    // keep them on the snapshot — enough to value and rank K/DEF in redraft leagues that
    // start them. Only fetched when the league actually has those slots; a failure is
    // non-fatal (they simply come out unvalued).
    let kdef=[];
    if((lg.roster_positions||[]).some(x=>x==='K'||x==='DEF')){
      kdef = await laFetchKdef(lg.season).catch(()=>[]);
    }
    // Champion of a COMPLETED season. Sleeper stamps the winner on the league metadata the
    // moment a season finalizes; the winners bracket is the fallback (its p:1 match is the
    // championship, winner in `w`). Only meaningful once status==='complete', so we skip the
    // extra request on in-progress seasons.
    let championRosterId=null;
    if(lg.status==='complete'){
      const metaWin=lg.metadata && lg.metadata.latest_league_winner_roster_id;
      if(metaWin!=null && metaWin!==''){
        championRosterId=+metaWin;
      } else {
        try{
          const wb=await sleeperFetch(`${LA_LEAGUE_URL(leagueId)}/winners_bracket`);
          const finalM=(wb||[]).filter(m=>m.p===1).sort((a,b)=>(b.r||0)-(a.r||0))[0];
          if(finalM && finalM.w!=null) championRosterId=+finalM.w;
        }catch(e){}
      }
    }
    await loadSleeperPlayers(true);
    // A background refresh of league A that resolves after the user switched to league B
    // must not overwrite B's snapshot, scoring and shape.
    if(background && mySeq!==_laSyncSeq) return;
    const uById={}; (users||[]).forEach(u=>uById[u.user_id]=u);
    const rp=lg.roster_positions||[];
    // Two QB slots without a SUPER_FLEX slot is still a superflex league for valuation —
    // the draft page already treats it that way (leagueIsSuperflex).
    const superflex = (typeof leagueIsSuperflex==='function') ? leagueIsSuperflex(rp) : rp.includes('SUPER_FLEX');
    const tep = +((lg.scoring_settings||{}).bonus_rec_te||0) > 0;
    // Sleeper league type: 0 = redraft, 1 = keeper, 2 = dynasty. This is what decides whether
    // a player's worth comes from the dynasty chart or from THIS season's VOR — see laVal().
    const leagueType = +((lg.settings||{}).type) || 0;

    // Future pick ownership. Default: every roster owns its own R1-R4 for the horizon
    // seasons; traded_picks rows then reassign {season, round, roster_id(original)} → owner.
    const horizon=[1,2,3].map(n=>String(+lg.season+n));
    const rounds=Math.min(4, +( (lg.settings||{}).draft_rounds )||4);
    const own={};   // "season|round|origRosterId" → current owner roster_id
    (rosters||[]).forEach(r=>{ horizon.forEach(s=>{ for(let rd=1;rd<=rounds;rd++) own[`${s}|${rd}|${r.roster_id}`]=r.roster_id; }); });
    (traded||[]).forEach(t=>{
      const k=`${t.season}|${t.round}|${t.roster_id}`;
      if(k in own) own[k]=t.owner_id;   // Sleeper's traded_picks owner_id is a ROSTER id
    });

    const teams=(rosters||[]).map(r=>{
      const u=uById[r.owner_id]||{};
      const players=(r.players||[]).map(pid=>{
        // sleeperPlayers is the SLIMMED map from loadSleeperPlayers: {name, pos, team, ...} —
        // not the raw Sleeper API shape (full_name/position). Read the slim keys.
        const sp=(sleeperPlayers||{})[pid]||{};
        if(sp.name) return { id:pid, name:sp.name, pos:sp.pos||'?', team:sp.team||'FA' };
        // Team defenses aren't in the slim player DB (it excludes position 'DEF'), and Sleeper
        // uses the TEAM ABBREVIATION as the DEF player_id — so an unresolved id that looks like
        // a team code is a defense. Resolve it to the club name + code rather than leaving a
        // raw "PIT" with pos '?' sitting on the roster.
        if(/^[A-Z]{2,4}$/.test(pid)){
          return { id:pid, name:(typeof teamDisplayName==='function'?teamDisplayName(pid):pid)+' D/ST',
                   pos:'DEF', team:pid, isDef:true };
        }
        return { id:pid, name:pid, pos:'?', team:'FA' };
      });
      const picks=[];
      for(const k in own){ if(own[k]!==r.roster_id) continue;
        const [s,rd,orig]=k.split('|');
        picks.push({season:s, round:+rd, origRosterId:+orig});
      }
      picks.sort((a,b)=> a.season===b.season ? a.round-b.round : a.season.localeCompare(b.season));
      return { rosterId:r.roster_id, ownerId:r.owner_id||null,
               coOwners:Array.isArray(r.co_owners)?r.co_owners.slice():[],
               owner:u.display_name||'(orphan)',
               isChampion: championRosterId!=null && r.roster_id===championRosterId,
               // Team icon: Sleeper's per-league team avatar (metadata.avatar, a full URL)
               // beats the account avatar (an id we turn into a CDN thumb). Null → emoji.
               avatar:(u.metadata&&u.metadata.avatar)||(u.avatar?SLEEPER_AVATAR_THUMB(u.avatar):null),
               teamName:(u.metadata&&u.metadata.team_name)||u.display_name||`Roster ${r.roster_id}`,
               wins:(r.settings&&r.settings.wins)||0, losses:(r.settings&&r.settings.losses)||0,
               ties:(r.settings&&r.settings.ties)||0,
               // Standings: points for / against (Sleeper splits the decimals off), the
               // division, the streak — what the Standings pane orders and explains.
               fpts:_laPts(r.settings, 'fpts'), fptsAgainst:_laPts(r.settings, 'fpts_against'),
               division:(r.settings&&r.settings.division!=null)?Number(r.settings.division):null,
               streak:(r.metadata&&r.metadata.streak)||'',
               // FAAB spent so far — the Lineup pane's wire prices bids against what is left.
               faabUsed:(r.settings&&+r.settings.waiver_budget_used)||0,
               players, picks };
    });
    // myUserId identifies YOUR team. laState.user is in-memory only, so after a reload it's
    // gone — which is why a restored snapshot could re-render with a random team starred as
    // "My Team". Fall back through: the live user → the saved snapshot (same league) → the
    // persisted Sleeper profile (survives reloads). Also stamp the resolved username onto the
    // snapshot so the player search and league lookups have it without a round-trip.
    const _prof=(typeof laLoadSleeperProfile==='function'?laLoadSleeperProfile():null);
    const _myId=(laState.user&&laState.user.user_id)
      || ((leagueSnapshot&&leagueSnapshot.leagueId===leagueId)?leagueSnapshot.myUserId:null)
      || (_prof&&_prof.user&&_prof.user.user_id)
      || null;
    // If we still don't know which roster is ours, match the profile username against this
    // league's owners so a restored session lands on the right team instead of roster 1.
    let _resolvedId=_myId;
    if(_resolvedId==null && _prof && _prof.username){
      const mine=(users||[]).find(u=>(u.display_name||'').toLowerCase()===String(_prof.username).toLowerCase());
      if(mine) _resolvedId=mine.user_id;
    }
    // A co-owner's account is on r.co_owners, never r.owner_id, so every "is this mine"
    // comparison (ownerId === myUserId) used to star roster 1 for co-owners. Re-key that
    // roster to the user so all consumers agree without learning about co-ownership.
    if(_resolvedId!=null && !teams.some(t=>t.ownerId===_resolvedId)){
      const mine=teams.find(t=>(t.coOwners||[]).includes(_resolvedId));
      if(mine) mine.ownerId=_resolvedId;
    }
    leagueSnapshot = {
      provider:'sleeper',
      leagueId, name:lg.name||'League', season:lg.season,
      avatar: lg.avatar ? SLEEPER_AVATAR_THUMB(lg.avatar) : null,
      teams:lg.total_rosters||teams.length, superflex, tep, leagueType, kdef,
      // Chopped leagues: the week the chopping starts and the last week anyone is chopped.
      chop: leagueType===3 ? { startWeek:+((lg.settings||{}).start_week)||1, lastLeg:+((lg.settings||{}).last_chopped_leg)||0 } : null,
      // Waivers: Sleeper waiver_type 2 is FAAB; the budget prices the Lineup pane's wire.
      waiverType:+((lg.settings||{}).waiver_type)||0, waiverBudget:+((lg.settings||{}).waiver_budget)||0,
      // Sleeper's own scoring table, verbatim: Σ stat × setting over matching keys scores any
      // Sleeper stat row exactly as the league does — offense, kickers, defenders, D/ST.
      scoringRaw: (lg.scoring_settings && typeof lg.scoring_settings==='object') ? Object.assign({}, lg.scoring_settings) : null,
      // The playoff format, for the Standings pane's picture: how many make it, when they
      // start (the regular season ends the week before), divisions and how they seed.
      playoffs: _laPlayoffFormat(lg),
      championRosterId,
      rosterPositions:rp, takenAt:Date.now(),
      myUserId:_resolvedId,
      username:(laState.user&&laState.user.display_name)||(_prof&&_prof.username)||(leagueSnapshot&&leagueSnapshot.username)||null,
      teamList:teams,
    };
    // Tie to the draft-page sync: adopt this league's scoring + roster shape exactly like
    // pickLeague does, so projections (the Compare 'proj' lens, PROJ in Best Available, and
    // the rankings page itself) are scored under THIS league's rules — one league, one truth.
    try{
      if(typeof applySleeperScoring==='function') applySleeperScoring(lg.scoring_settings);
      // BAFL Mode, exactly as the draft follower switches it: a league named BAFL is a
      // best-3-of-5 category league, so every value the analyzer computes — projections,
      // VOR, week projections, the hub — reads through the category lens.
      { const wasBafl=!!scoringSettings.baflMode;
        scoringSettings.baflMode = /\bBAFL\b/i.test(lg.name||'');
        if(scoringSettings.baflMode && !wasBafl && typeof toast==='function') toast('BAFL Mode: category scoring \u2713','ok'); }
      if(typeof lineupFromRosterPositions==='function' && Array.isArray(lg.roster_positions) && lg.roster_positions.length){
        const shape=lineupFromRosterPositions(lg.roster_positions);
        leagueShape={ teams: lg.total_rosters||teams.length, lineup: shape.lineup, bench: shape.bench };
        draftLineup=shape.lineup; draftBenchCount=shape.bench;
      }
      window._laLinkedLeague = { id: leagueId, name: lg.name||'League' };
    }catch(e){}
    tcLeagueContextChanged();
    laRefreshSeasonChain();   // background: discover earlier seasons of this league
    _laTierVals=null;   // format (SF/TEP) may have changed → rebuild the pick-tier table
    _laPosRankCache=null;   // roster set changed → positional ranks are stale
    laState.step='view';
    laState.busy=false;
    saveSession();
    if(!background) toast(`Snapshot of ${leagueSnapshot.name} taken`,'ok');
  }catch(e){
    laState.busy=false;
    if(!background) laState.error=`Sync failed: ${e.message}`;
  }
  renderLeagueAnalyzer();
  // Taking a snapshot doesn't go through renderContent(), so sync the chrome explicitly —
  // this is what reveals the League actions (Re-sync / Change league) in the ☰ menu.
  if(typeof syncAppChrome==='function') syncAppChrome(); else refreshLeagueSyncBtn();
}

// ESPN adapter. Same contract, same tail: build the snapshot, adopt the league's scoring and
// lineup shape, refresh the chrome. See 91-espn-league.js for the translation itself.
async function laTakeSnapshotEspn(ref, opts){
  const background = !!(opts && opts.background);
  const mySeq = background ? _laSyncSeq : ++_laSyncSeq;
  if(!background){
    laState.busy=true; laState.error=null; renderLeagueAnalyzer();
  }
  try{
    const season = ref.season || (leagueSnapshot && leagueSnapshot.provider==='espn'
                                  && String(leagueSnapshot.leagueId)===String(ref.leagueId)
                                  ? leagueSnapshot.season : null)
                 || String(PROJ_SEASON);
    // Which team is ours: prefer what the fan lookup told us for THIS league, then whatever a
    // prior snapshot of the same league already resolved.
    const prof = laLoadEspnProfile();
    let myTeamId = (opts && opts.myTeamId) || null;
    if(myTeamId==null && prof && prof.leagues){
      const known = prof.leagues.find(l=>String(l.leagueId)===String(ref.leagueId)
                                      && String(l.season)===String(season));
      if(known) myTeamId = known.teamId;
    }
    const built = await espnBuildSnapshot(ref.leagueId, season, {
      myTeamId,
      mySwid: (prof && prof.swid) || null,
      username: (prof && prof.username) || null,
    });
    // Carry a previously-discovered season chain across a re-sync of the same league.
    const prevChain = (leagueSnapshot && leagueSnapshot.provider==='espn'
                       && String(leagueSnapshot.leagueId)===String(ref.leagueId))
                    ? leagueSnapshot.seasonChain : null;
    if(background && mySeq!==_laSyncSeq) return;
    leagueSnapshot = built.snapshot;
    if(prevChain) leagueSnapshot.seasonChain = prevChain;

    // Same tail as the Sleeper path: one league, one truth. The projection builder, the
    // rankings page and the 'proj' value lens all score under THIS league's rules.
    try{
      if(typeof applySleeperScoring==='function') applySleeperScoring(built.scoring);
      if(typeof lineupFromRosterPositions==='function' && built.rosterPositions.length){
        const shape=lineupFromRosterPositions(built.rosterPositions);
        leagueShape={ teams: leagueSnapshot.teams, lineup: shape.lineup, bench: shape.bench };
        draftLineup=shape.lineup; draftBenchCount=shape.bench;
      }
      window._laLinkedLeague = { id: laSnapshotRef(), name: leagueSnapshot.name };
    }catch(e){}
    tcLeagueContextChanged();

    laRefreshSeasonChain();
    _laTierVals=null;
    _laPosRankCache=null;
    laState.step='view';
    laState.busy=false;
    saveSession();
    if(!background){
      toast(`Snapshot of ${leagueSnapshot.name} taken`,'ok');
      // Unresolved players stay ON the roster but can't be valued or projected, so say so
      // rather than letting a team quietly score low for a reason nothing explains.
      if(built.unresolved.length){
        const n=built.unresolved.length;
        toast(`${n} player${n===1?'':'s'} couldn't be matched to Sleeper — they'll show unvalued`,'err');
        try{ if(typeof TC_DEV_MODE!=='undefined' && TC_DEV_MODE) console.warn('[espn] unresolved:', built.unresolved); }catch(e){}
      }
    }
  }catch(e){
    laState.busy=false;
    if(!background) laState.error = laEspnErrorText(e);
  }
  renderLeagueAnalyzer();
  if(typeof syncAppChrome==='function') syncAppChrome(); else refreshLeagueSyncBtn();
}

// ESPN answers a private (or missing) league with a bare 401, which as a raw "Sync failed:
// ESPN 401" tells the user nothing actionable. Name the actual cause and the actual fix.
function laEspnErrorText(e){
  const msg=(e && e.message) || 'unknown error';
  if(/\b401\b/.test(msg)){
    return 'That ESPN league is private. TripleCrown can only read leagues set to public — '
         + 'in ESPN, open League Settings → Basic Settings and set Make League Viewable to Public, then try again.';
  }
  if(/\b404\b/.test(msg)) return 'No ESPN league found with that ID for this season.';
  return `Sync failed: ${msg}`;
}

function laMaybeAutoRefreshSnapshot(reason){
  if(currentPhase!=='League') return;
  if(!leagueSnapshot || !leagueSnapshot.leagueId) return;
  if(_laAutoRefreshInFlight || laState.busy) return;
  const now = Date.now();
  const age = now - (+leagueSnapshot.takenAt || 0);
  if(age < LA_AUTO_REFRESH_MS) return;
  // Avoid repeated retries while navigating within the analyzer.
  if((now - _laAutoRefreshLastAttempt) < 60 * 1000) return;
  _laAutoRefreshLastAttempt = now;
  _laAutoRefreshInFlight = true;
  laTakeSnapshot(laSnapshotRef(), { background: true, reason: reason||'auto' })
    .finally(()=>{ _laAutoRefreshInFlight = false; });
}

// ── Rendering ────────────────────────────────────────────────────────────────
function renderLeagueAnalyzer(){
  const host=document.getElementById('content'); if(!host) return;
  if(currentPhase!=='League') return;
  // A matchup card under a finger is not swapped out by a repaint from elsewhere (a score
  // poll, a chart landing): it is held and runs when the swipe ends (99b-la-inseason.js).
  if(typeof _laMuSwiping!=='undefined' && _laMuSwiping){ _laInsRerenderHeld=true; return; }
  if(typeof tcNavNote==='function') tcNavNote();
  // laVorMap/laProjMap are memoized on _laDerivedSig(): projection edits bump the build
  // epoch and rebuild them; plain tab/chip re-renders reuse the maps.
  if(laIsRedraft()) laEnsureKdef();   // heal pre-kdef snapshots (see laEnsureKdef)
  laSeasonFirst();
  const back=`<button class="btn btn-ghost" onclick="leaveLeagueAnalyzer()">← Projections</button>`;
  if(laState.step!=='view' || !leagueSnapshot){
    host.innerHTML=`
      <div class="team-header"><div><div class="team-abbr">${TC_ICON("stadium")} Leagues</div>
        <div class="team-qb-name">dynasty rosters · values · trades — powered by your league snapshot</div></div>
        <div class="team-nav">${back}</div></div>
      <div class="la-setup card">
        ${laState.step==='start'? laSetupStartHTML()
          : laState.step==='espn-who'? `
          <div class="la-setup-title">Which manager are you?</div>
          <div class="la-setup-body">These are the managers in <b>${escHtml((laState.espnLeague||{}).name||'that league')}</b>.
            Tap yourself and we'll find the rest of your ESPN leagues — you only do this once.</div>
          <div class="la-league-list">
            ${(laState.espnMembers||[]).map((m,i)=>`
              <button class="la-league" ${laState.busy?'disabled':''} onclick="laEspnPickMember(${i})">
                <b>${escHtml(m.name)}</b>
                <span>${m.teamName?escHtml(m.teamName):''}</span>
              </button>`).join('')}
          </div>
          <button class="btn btn-ghost btn-sm" onclick="laChangeLeague()">← back</button>`
          :`
          <div class="la-setup-title">Pick a league</div>
          <div class="la-league-list">
            ${laState.provider==='espn'
              ? laState.leagues.map((lg,i)=>`
                <button class="la-league${lg.readable===false?' la-league-off':''}"
                        ${laState.busy||lg.readable===false?'disabled':''}
                        ${lg.readable===false?'title="This ESPN league is private. Set it to public in League Settings → Basic Settings to read it here."':''}
                        onclick="laPickLeague(${i})">
                  <b>${escHtml(lg.name)}</b>
                  <span>${lg.readable===false?'<span class="la-stale-tag">private</span> ':''}${lg.season}${lg.teams?` · ${lg.teams}-team`:''}${lg.teamName?` · ${escHtml(lg.teamName)}`:''}</span>
                </button>`).join('')
              : laState.leagues.map((lg,i)=>`
                <button class="la-league" ${laState.busy?'disabled':''} onclick="laPickLeague(${i})">
                  <b>${escHtml(lg.name)}</b>
                  <span>${lg.total_rosters}-team · ${(lg.settings&&lg.settings.type)===2?'dynasty':(lg.settings&&lg.settings.type)===1?'keeper':(lg.settings&&lg.settings.type)===3?'chopped':'redraft'}
                    ${ (lg.roster_positions||[]).includes('SUPER_FLEX')?' · SF':'' }${lg.stale?` <span class="la-stale-tag">last active ${lg.staleSeason}</span>`:''}</span>
                </button>`).join('')}
          </div>
          ${laState.provider==='espn'
            ? `<button class="btn btn-ghost btn-sm" onclick="laEspnForgetAccount()">← use a different ESPN account</button>`
            : `<button class="btn btn-ghost btn-sm" onclick="laChangeLeague()">← different username</button>`}`}
        ${laState.busy&&laState.step==='pick'?`<div class="la-busy">Taking snapshot…</div>`:''}
        ${laState.error?`<div class="la-error">${escHtml(laState.error)}</div>`:''}
      </div>`;
    return;
  }
  const s=leagueSnapshot;
  laMaybeAutoRefreshSnapshot('render');
  // Re-renders must not feel like page loads: keep the tab strip where the user scrolled it
  // (it used to snap back to My Team on every tab tap) and keep the reading position.
  const _prevTabs=host.querySelector('.phase-tabs');
  const _tabScroll=_prevTabs?_prevTabs.scrollLeft:null;
  const _hostScroll=host.scrollTop, _winScroll=(typeof window!=='undefined'&&window.scrollY)||0;
  const taken=new Date(s.takenAt);
  const stamp=`${taken.toLocaleDateString(undefined,{month:'short',day:'numeric'})} ${taken.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}`;
  const fmt=[`${s.teams}-team`, s.superflex?'Superflex':'1QB', s.tep?'TEP':null].filter(Boolean).join(' · ');
  host.innerHTML=`
    <div class="team-header"><div><div class="team-abbr la-hdr">${laLeagueIcon(s,'la-lg-av')}<span class="la-hdr-name">${escHtml(s.name)}</span>${laSeasonPicker(s)}</div>
      <div class="team-qb-name">${fmt} · snapshot taken <b>${stamp}</b>
        ${laHistoricalSeason()
          ? (laSeasonLoading()
              ? ` · <span class="la-loading-note">loading ${laHistoricalSeason()} stats\u2026</span>`
              : ` · values: <b>${laHistoricalSeason()}</b> actual stats (VOR)`)
          : (DYNASTY_VALUES&&DYNASTY_VALUES.asof&&!laIsRedraft()
              ? ` · values: FantasyPros dynasty chart <b>${DYNASTY_VALUES.asof}</b>`
              : ' · values: value over replacement (VOR)')}</div></div>
      </div>
    <div class="phase-tabs la-icon-tabs">
      ${(()=>{
        // Sleeper-style icon tabs: icon + one-word label, six tabs at most. The four
        // in-season tools live INSIDE the Season tab as panes, not as tabs of their own.
        const started = (typeof hasSeasonStarted==='function' && hasSeasonStarted());
        const onTab = (typeof laActivePane==='function' && laActivePane()) ? 'season' : laState.laTab;
        // In season the Season tab leads and is where the analyzer opens (laSeasonFirst):
        // this week's matchup is the reason you came. Out of season it does not exist.
        const tabs=(started?[['season','Season','football']]:[]).concat(
                   [['myteam','Team','user'],['rosters','Rosters','clipboard'],['compare','Compare','scale'],
                    ['best','Waivers','search'],['trade','Trades','swap']]);
        if(started) tabs.push(['hub','Multi-League','calendar']);
        return tabs.map(([k,l,ic])=>`<button class="phase-tab icon-tab ${onTab===k?'active':''}" onclick="laSetTab('${k}')" title="${l}">${TC_ICON(ic)}<span class="tab-lbl">${l}</span></button>`).join('');
      })()}
    </div>
    ${(typeof laTabViewHTML==='function' && laTabViewHTML(laState.laTab, s)) ||
      (laState.laTab==='compare' ? laCompareView(s) : laState.laTab==='best' ? laBestAvailView(s) : laState.laTab==='trade' ? laTradeView(s) : laState.laTab==='rosters' ? laRostersView(s) : laMyTeamView(s))}`;
  try{
    const tabs=host.querySelector('.phase-tabs');
    if(tabs){
      if(_tabScroll!=null) tabs.scrollLeft=_tabScroll;
      const act=tabs.querySelector('.phase-tab.active');
      // Keep the active tab visible without yanking the whole page around.
      if(act && act.offsetLeft!=null){
        const lo=tabs.scrollLeft, hi=lo+tabs.clientWidth;
        if(act.offsetLeft<lo || act.offsetLeft+act.offsetWidth>hi)
          tabs.scrollLeft=Math.max(0, act.offsetLeft-(tabs.clientWidth-act.offsetWidth)/2);
      }
    }
    if(laState._keepScroll){
      host.scrollTop=_hostScroll;
      if(typeof window!=='undefined' && window.scrollTo) window.scrollTo(0,_winScroll);
    }
    laState._keepScroll=false;
    if(typeof _laBindMuHeroSwipe==='function') _laBindMuHeroSwipe(host);
    if(typeof laPackMyGrid==='function') laPackMyGrid(host);
  }catch(e){}
}
// In-view controls (scope chips, sort taps, week picks) re-render in place — the page must
// not jump to the top. Tab CHANGES scroll to the top on purpose (a new page).
function laRerenderKeepScroll(){
  laState._keepScroll=true;
  if(typeof ldWindowSync==='function') ldWindowSync();   // a week card in a lens moves the Leaders' window too
  if(typeof tcRerenderInPlace==='function') tcRerenderInPlace(()=>renderLeagueAnalyzer());
  else renderLeagueAnalyzer();
}

// One card per team: players sorted by dynasty value, unvalued depth collapsed to a count,
// future picks listed with their tier values. "My" team (the syncing user) sorts first.
function laRostersView(s){
  const teams=[...s.teamList].sort((a,b)=>{
    if(s.myUserId){ if(a.ownerId===s.myUserId) return -1; if(b.ownerId===s.myUserId) return 1; }
    return laTeamValue(b)-laTeamValue(a);
  });
  // Twelve full rosters stacked vertically is an enormous amount of scrolling on a phone, so
  // offer a picker that narrows to one team. 'all' keeps the original stacked view for desktop
  // (and for anyone comparing side by side). The choice lives on laState so it survives the
  // re-renders that value/lens changes trigger.
  const sel = laState.rosterPick || 'all';
  const shown = (sel==='all') ? teams : teams.filter(t=>String(t.rosterId)===String(sel));
  const opts = [`<option value="all" ${sel==='all'?'selected':''}>All teams (${teams.length})</option>`]
    .concat(teams.map(t=>{
      const me = s.myUserId && t.ownerId===s.myUserId ? '\u2605 ' : '';
      return `<option value="${t.rosterId}" ${String(t.rosterId)===String(sel)?'selected':''}>${me}${escHtml(t.teamName)}</option>`;
    })).join('');
  return `<div class="la-roster-pick">
      <label class="la-roster-pick-lbl" for="laRosterPick">Show</label>
      <select id="laRosterPick" class="la-season-sel" onchange="laSetRosterPick(this.value)">${opts}</select>
    </div>
    <div class="la-grid">${(shown.length?shown:teams).map(t=>laTeamCard(t,s)).join('')}</div>`;
}
function laSetRosterPick(v){
  laState.rosterPick = v || 'all';
  renderLeagueAnalyzer();
}
function laTeamValue(t){
  // Consolidated + tier-weighted (see laDynVal): a roster's worth is its stars first, its
  // depth at a steep discount — matching the trade calculator's worldview so the Rosters
  // totals, Compare ranks and Trade verdicts can never disagree about who's loaded.
  return Math.round(
    laTcAdjusted(t.players.map(p=>laVal(p.name,p.pos,p.team)).filter(v=>v>0)) +
    // laPickValFor is 0 in redraft — the snapshot still carries pick rows (Sleeper reports
    // them for every league) but they're not assets, so they must not inflate roster worth.
    laTcAdjusted(t.picks.map(pk=>laPickValFor(pk.season,pk.round,pk.origRosterId)).filter(v=>v>0)));
}
function laTeamCard(t,s){
  const valued=[], depth=[];
  t.players.forEach(p=>{
    const v=laVal(p.name,p.pos,p.team);
    (v!=null?valued:depth).push({...p,v:v||0});
  });
  valued.sort((a,b)=>b.v-a.v);
  const mine=s.myUserId && t.ownerId===s.myUserId;
  const total=laTeamValue(t);
  // No rookie-pick chips in redraft — the snapshot carries pick rows for every league, but
  // they aren't assets when the whole roster resets each year.
  const pickChips=(laIsRedraft()?[]:t.picks).map(pk=>{
    // laPickVal, not the raw chart value: players on this card are tier-boosted and scaled,
    // so a raw pick number here would be ~1% of a comparable player and read as worthless.
    const v=Math.round(laPickVal(pk.season,pk.round,pk.origRosterId))||null;
    const label=`${pk.season} ${pk.round}${['','st','nd','rd','th'][pk.round]||'th'}`;
    const orig=pk.origRosterId!==t.rosterId?` (via ${laRosterName(s,pk.origRosterId)})`:'';
    return `<span class="la-pick" title="${label}${orig}${v!=null?` · value ${v}`:''}">${label}${orig?'*':''}${v!=null?` <b>${v}</b>`:''}</span>`;
  }).join('');
  return `<div class="la-card ${mine?'mine':''}">
    <div class="la-card-head">
      ${laTeamIcon(t,'la-tm-av-sm')}
      <div class="la-team la-clickteam" onclick="laViewTeam(${t.rosterId})" title="View this team\u2019s analysis">${mine?'\u2605 ':''}${escHtml(t.teamName)}${t.isChampion?` <span class="la-champ" title="${leagueSnapshot.season} champion">${TC_ICON('trophy','tc-ico-champ')}</span>`:''}</div>
      <div class="la-owner">@${escHtml(t.owner)} · ${t.wins}-${t.losses}</div>
      <div class="la-total" title="Sum of player + pick dynasty values">${total}</div>
    </div>
    <div class="la-players">
      ${valued.map(p=>`<div class="la-p">
        <span class="rt-slot ${slotClass(p.pos)}">${p.pos}</span>
        <span class="clickable-player" onclick="${pcardOnclick(p.player_id||p.name,p.pos,p.team||'')}">${laPlayerImg(p)}</span>
        <span class="share-name clickable-player" title="${escAttr(p.name)}" onclick="${pcardOnclick(p.player_id||p.name, p.pos, p.team||'')}">${escHtml(p.name)}</span>${laCliffMark(p.name,p.pos)}
        <img src="${NFL_LOGO(p.team)}" class="team-logo-sm" alt="${escAttr(p.team||'')}" loading="lazy" decoding="async" onerror="this.style.display='none'">
        <span class="la-pval">${p.v}</span></div>`).join('')}
      ${depth.length?`<div class="la-depth">+ ${depth.length} unvalued depth</div>`:''}
    </div>
    ${pickChips?`<div class="la-picks">${pickChips}</div>`:''}
  </div>`;
}
function laRosterName(s,rosterId){
  const t=s.teamList.find(x=>x.rosterId===rosterId);
  return t?t.teamName:('R'+rosterId);
}

// Boot: reflect a session-restored snapshot on the header button. Scripts run after the DOM
// exists (end of body), and session restore has already run by 90-sleeper's boot path — but
// guard with a microtask so we never race it.
setTimeout(refreshLeagueSyncBtn, 0);

// ═══ Phase 2: Compare + Best Available ═══════════════════════════════════════

// name|pos → projected fantasy points under the CURRENT scoring settings, straight from the
// builder's own projection engine (buildPlayerList). This is the analyzer's second lens: the
// dynasty chart says what the market thinks a player is WORTH; this says what our projections
// think his roster will actually SCORE. Both on the same screen is the whole point.
let _laProjCache=null;
function laProjMap(){
  const sig=_laDerivedSig();
  if(_laProjCache && _laProjCache.sig===sig) return _laProjCache.m;
  const m=new Map();
  try{
    buildProjectionList().forEach(p=>{ m.set(ecrNormName(p.name)+'|'+p.pos, p.fpts||0); });
  }catch(e){ /* seed not loaded yet → empty map; views render 0s rather than crashing */ }
  _laProjCache={sig, m};
  return m;
}

// Greedy starting-lineup fill for the SNAPSHOT league's roster slots. `players` must arrive
// sorted best-first (by whatever metric the caller cares about); dedicated slots fill before
// flex so a WR3 doesn't steal the FLEX from a better RB2. BN/IR/TAXI are not starting slots.
function laFillStarters(players, rosterPositions){
  const slots=(rosterPositions||[]).filter(x=>x!=='BN'&&x!=='IR'&&x!=='TAXI');
  const filled=slots.map(slot=>({slot,player:null}));
  const used=new Set();
  filled.forEach(f=>{
    if(FLEX_ELIGIBLE[f.slot]) return;                       // dedicated pass first
    const p=players.find(x=>!used.has(x.id)&&x.pos===f.slot);
    if(p){ f.player=p; used.add(p.id); }
  });
  filled.forEach(f=>{
    if(!FLEX_ELIGIBLE[f.slot]||f.player) return;            // then flex
    const elig=FLEX_ELIGIBLE[f.slot];
    const p=players.find(x=>!used.has(x.id)&&elig.includes(x.pos));
    if(p){ f.player=p; used.add(p.id); }
  });
  return filled;
}

// Rank → quartile class for cell coloring (1 = best). Green top quartile → red bottom.
function laQuartile(rank,n){
  if(rank<=Math.max(1,Math.ceil(n/4))) return 'la-q1';
  if(rank<=Math.ceil(n/2)) return 'la-q2';
  if(rank<=Math.ceil(3*n/4)) return 'la-q3';
  return 'la-q4';
}

// ── Compare: every team side by side, league-relative ranks per column ───────
// Two lenses, deliberately different aggregation:
//   value: DYNASTY worth per position = sum over ALL rostered players (depth is an asset in
//          dynasty), plus a Picks column, plus Total. This is "who owns the most capital".
//   proj:  next-season POINTS per position = starters only (bench points don't play), filled
//          greedily from our projections. This is "who actually wins games this year".
// A team ranked 2nd in value but 9th in projection is rebuilding; the reverse is win-now.
function laCompareView(s){
  const lens=laState.lens||'value';
  const POS=['QB','RB','WR','TE'];
  const pm=laProjMap();
  const cmpSource = lens==='value' ? 'league_analyzer_value' : 'league_analyzer_proj';
  const withPicks = lens==='value' && laState.cmpPicks && !laIsRedraft();
  const rows=s.teamList.map(t=>{
    const by={QB:0,RB:0,WR:0,TE:0};
    let picks=0;
    if(lens==='value'){
      // Position strength = consolidation-adjusted, tier-boosted (elite duos outrank depth
      // piles — the Chase+JSN fix). Picks consolidate the same way, toggleable.
      const byPos={QB:[],RB:[],WR:[],TE:[]};
      // starters-only mirrors the My Team filter: per-position strength from the starting
      // lineup alone, so a deep-but-benchy position stops flattering the rank.
      const srcP = laState.cmpStarters
        ? laTeamEngine(s,t,'value',pm,{picks:false,startersOnly:true}).starters.filter(f=>f.player).map(f=>f.player)
        : t.players;
      srcP.forEach(p=>{ const v=laVal(p.name,p.pos,p.team); if(byPos[p.pos]&&v>0) byPos[p.pos].push(v); });
      POS.forEach(pos=>{ by[pos]=+laTcAdjusted(byPos[pos]).toFixed(0); });
      picks=+laTcAdjusted(t.picks.map(pk=>laPickVal(pk.season,pk.round,pk.origRosterId)).filter(v=>v>0)).toFixed(0);
    }else{
      const withF=t.players.map(p=>({...p, fpts:pm.get(ecrNormName(p.name)+'|'+p.pos)||0}))
                           .sort((a,b)=>b.fpts-a.fpts);
      laFillStarters(withF, s.rosterPositions).forEach(f=>{
        if(f.player && by[f.player.pos]!=null) by[f.player.pos]+=f.player.fpts;
      });
    }
    // TOTAL = the SAME power score as the My Team page (starters + 35% bench + 50% picks),
    // so the two tabs can never rank the league differently when their settings agree.
    const total=+laTeamEngine(s,t,lens,pm,{picks:withPicks,startersOnly:laState.cmpStarters}).score.toFixed(0);
    return {t, by, picks, total};
  });
  const cols=[...POS, ...(withPicks?['picks']:[]), 'total'];
  const ranks={};
  cols.forEach(c=>{
    const vals=rows.map(r=> c==='total'?r.total : c==='picks'?r.picks : r.by[c]);
    const sorted=[...vals].sort((a,b)=>b-a);
    ranks[c]=vals.map(v=>sorted.indexOf(v)+1);
  });
  const n=rows.length;
  const fmtV=(v)=> lens==='value' ? Math.round(v) : v.toFixed(0);
  // Sortable: click a header to rank the table by that column (repeated click flips).
  const sc=laState.cmpSort||{col:'total',dir:-1};
  if(!cols.includes(sc.col) && sc.col!=='team') sc.col='total';
  const colVal=(r,c)=> c==='total'?r.total : c==='picks'?r.picks : r.by[c];
  const order=rows.map((r,i)=>({r,i})).sort((a,b)=>{
    if(sc.col==='team') return sc.dir*a.r.t.teamName.localeCompare(b.r.t.teamName);
    return sc.dir*(colVal(a.r,sc.col)-colVal(b.r,sc.col));
  });
  const arrow=c=> sc.col===c ? (sc.dir<0?' \u2193':' \u2191') : '';
  const th=(c,label)=>`<th onclick="laCmpSort('${c}')" class="la-cmp-sortable" title="Sort by ${label}">${label}${arrow(c)}</th>`;
  return `
    <div class="la-lens">
      <span class="la-lens-lbl">Lens:</span>
      <button class="format-btn ${lens==='value'?'active':''}" onclick="laState.lens='value';renderLeagueAnalyzer()" title="${laIsRedraft()?'Value over replacement from YOUR projections, under this league\u2019s scoring and roster slots':'Dynasty capital: tier-boosted values, consolidation-adjusted'}">${laHistoricalSeason()?laHistoricalSeason()+' value (VOR)':laIsRedraft()?'Redraft value (VOR)':'Dynasty value'}</button>
      <button class="format-btn ${lens==='proj'?'active':''}" onclick="laState.lens='proj';renderLeagueAnalyzer()" title="Projected points from YOUR projections: best starting lineup under this league's slots">Projected starters</button>
      ${(lens==='value'&&!laIsRedraft())?`<label class="la-chk" title="Count owned rookie-pick capital (PICKS column + inside TOTAL)">
        <input type="checkbox" ${laState.cmpPicks?'checked':''} onchange="laState.cmpPicks=this.checked;renderLeagueAnalyzer()"> incl. picks</label>`:''}
      ${laValPinBarHTML()}
      <label class="la-chk" title="Rank on starting lineups only — same filter as the My Team page">
        <input type="checkbox" ${laState.cmpStarters?'checked':''} onchange="laState.cmpStarters=this.checked;renderLeagueAnalyzer()"> starters only</label>
    </div>
    <div class="la-cmp-wrap"><table class="la-cmp">
      <thead><tr><th onclick="laCmpSort('team')" class="la-cmp-team la-cmp-sortable">TEAM${arrow('team')}</th>
        ${POS.map(p=>th(p,p)).join('')}
        ${withPicks?th('picks','PICKS'):''}
        ${th('total','TOTAL')}</tr></thead>
      <tbody>
      ${order.map(({r,i})=>{
        const mine=s.myUserId && r.t.ownerId===s.myUserId;
        const cell=(c,v,label)=>`<td class="${laQuartile(ranks[c][i],n)}">${noteWrapHtml(`<b>${fmtV(v)}</b><span class="la-rk">#${ranks[c][i]}</span>`, { label, value:`${fmtV(v)} · league rank #${ranks[c][i]}`, source:cmpSource, statKey:c, context:`League Analyzer compare · ${lens==='value'?'value':'projected starters'}`, team:r.t.teamCode||'', relevance:'QB,RB,WR,TE' }, 'note-tag-hit')}</td>`;
        return `<tr class="${mine?'mine':''}">
          <td class="la-cmp-team la-clickteam" onclick="laViewTeam(${r.t.rosterId})" title="View ${escAttr(r.t.teamName)}\u2019s analysis">${laTeamIcon(r.t,'la-tm-av-sm')}${mine?'\u2605 ':''}${escHtml(r.t.teamName)}${r.t.isChampion?` <span class="la-champ" title="${s.season} champion">${TC_ICON('trophy','tc-ico-champ')}</span>`:''}<span class="la-cmp-own">@${escHtml(r.t.owner)}</span></td>
          ${POS.map(p=>cell(p,r.by[p],p)).join('')}
          ${withPicks?cell('picks',r.picks,'Picks'):''}
          ${cell('total',r.total,'Total')}</tr>`;
      }).join('')}
      </tbody></table></div>
    <div class="la-note la-note-min">${(typeof tcInfoBtn==='function')?tcInfoBtn(lens==='value'?'lacmpvalue':'lacmpproj','How TOTAL is computed'):''}</div>`;
}
function laCmpSort(col){
  const sc=laState.cmpSort||(laState.cmpSort={col:'total',dir:-1});
  if(sc.col===col) sc.dir=-sc.dir;
  else { sc.col=col; sc.dir = col==='team'?1:-1; }
  laRerenderKeepScroll();
}

// ── Best Available: the valued free agents ───────────────────────────────────
// Everyone on the FP chart minus everyone rostered in the snapshot. Sorted by format-aware
// dynasty value, with our projected points alongside so you can spot the "worth little,
// scores plenty" waiver adds that dynasty charts systematically underrate.
function laBestAvailView(s){
  // In season, the tab has two lenses: season-long value (below) and "this
  // week" (laWeekPickupsHTML) — who to add to START, not just to roster.
  const inSeason = laIsRedraft() && typeof hasSeasonStarted==='function' && hasSeasonStarted()
    && typeof laWeekPickupsHTML==='function';
  const lens = (inSeason && laState.baLens==='week') ? 'week' : 'value';
  const lensBar = inSeason ? `<div class="la-lens"><span class="la-lens-lbl">Rank by:</span>
      <button class="format-btn ${lens==='value'?'active':''}" onclick="laState.baLens='value';renderLeagueAnalyzer()">Season value</button>
      <button class="format-btn ${lens==='week'?'active':''}" onclick="laState.baLens='week';renderLeagueAnalyzer()">This week</button></div>` : '';
  if(lens==='week') return lensBar + laWeekPickupsHTML(s);
  const rostered=new Set(), rosteredPos=new Map();
  s.teamList.forEach(t=>t.players.forEach(p=>{
    const k=ecrNormName(p.name); rostered.add(k);
    if(p.pos){ if(!rosteredPos.has(k)) rosteredPos.set(k,new Set()); rosteredPos.get(k).add(p.pos); }
  }));
  const pm=laProjMap();
  const posF=laState.baPos||'ALL';
  const rows=[];
  if(laIsRedraft()){
    // Redraft: the free-agent universe is everyone our projections cover (plus K/DEF), ranked
    // by VOR. Walking the dynasty chart instead would both miss K/DEF entirely and rank the
    // waiver wire by long-term worth — the wrong question when the season is all there is.
    //
    // K/DEF metadata: the VOR map is keyed by normalized strings and registers a team-code
    // ALIAS per defense — walked raw, a defense rendered as a lowercase, icon-less row, its
    // alias rendered as a DUPLICATE row, and a rostered D/ST could sneak back in through the
    // alias. Resolve each key through the snapshot's kdef block (real names + team codes).
    const kdefMeta=new Map();
    ((s&&s.kdef)||[]).forEach(x=>{
      if(!x || !x.name || !x.pos) return;
      const meta={name:x.name, team:String(x.team||'').toUpperCase(), pos:x.pos};
      kdefMeta.set(ecrNormName(x.name)+'|'+x.pos, meta);
      if(x.pos==='DEF' && x.team) kdefMeta.set(ecrNormName(x.team)+'|DEF', meta);
    });
    const seenDef=new Set();
    // Two projections under one name at different positions are two people (the receiver
    // Antonio Williams and the running back). Rostering one must not take the other off the
    // wire, so for those names the position has to match as well. Any other name is matched
    // as before, position label or not — sources disagree on hybrids.
    const nameN=new Map();
    laVorMap().forEach((vor,key)=>{ const i=key.lastIndexOf('|'); if(i>0){ const k=key.slice(0,i); nameN.set(k,(nameN.get(k)||0)+1); } });
    const isRostered=(k,pos)=>{
      if(!rostered.has(k)) return false;
      const ps=rosteredPos.get(k);
      return !((nameN.get(k)||0)>1 && ps && !ps.has(pos));
    };
    laVorMap().forEach((vor,key)=>{
      const i=key.lastIndexOf('|'); if(i<0) return;
      const k=key.slice(0,i), pos=key.slice(i+1);
      if(posF!=='ALL' && pos!==posF) return;
      let name=k, team='';
      const meta=(pos==='K'||pos==='DEF') ? kdefMeta.get(key) : null;
      if(meta){
        name=meta.name; team=meta.team;
        if(pos==='DEF'){
          const code=team || laDefTeamCode(name);
          if(code){ if(seenDef.has(code)) return; seenDef.add(code); team=code; }
        }
        if(rostered.has(ecrNormName(name))) return;
      } else if(pos==='DEF'){
        const code=laDefTeamCode(k);
        if(code){ if(seenDef.has(code)) return; seenDef.add(code); team=code; name=`${teamDisplayName(code)} D/ST`; }
      }
      if(isRostered(k,pos)) return;
      rows.push({name, pos, team, v:Math.max(0,Math.round(vor*LA_VOR_SCALE)),
                 fpts:pm.get(key)||0});
    });
    // Prefer the projection list's display name/team where we have it (the VOR map is keyed
    // by normalized name, which reads badly in a table).
    try{
      const meta=new Map();
      buildProjectionList().forEach(pl=>meta.set(ecrNormName(pl.name)+'|'+pl.pos,{n:pl.name,t:pl.team}));
      rows.forEach(r=>{ const m=meta.get(ecrNormName(r.name)+'|'+r.pos); if(m){ r.name=m.n; r.team=m.t||''; } });
    }catch(e){}
  } else {
  const dv=(DYNASTY_VALUES&&DYNASTY_VALUES.players)||{};
  for(const k in dv){
    if(rostered.has(k)) continue;
    const e=dv[k];
    if(posF!=='ALL' && e.pos!==posF) continue;
    const v=(e.pos==='QB'&&s.superflex&&e.sf!=null)?e.sf
           :(e.pos==='TE'&&s.tep&&e.tep!=null)?e.tep
           :laDynVal(e.n||k, e.pos);
    // e.n = display name (added to the seed builder); older seeds fall back to the norm key.
    rows.push({name:e.n||k, pos:e.pos, team:e.team||'', v:v||0, fpts:pm.get(k+'|'+e.pos)||0});
  }
  }
  rows.sort((a,b)=>b.v-a.v);
  const top=rows.slice(0,60);
  const extraPos=(laIsRedraft()?['K','DEF']:[]).filter(x=>(s.rosterPositions||[]).includes(x));
  const chips=['ALL','QB','RB','WR','TE'].concat(extraPos).map(p=>
    `<button class="format-btn ${posF===p?'active':''}" onclick="laState.baPos='${p}';renderLeagueAnalyzer()">${p}</button>`).join('');
  if(!top.length) return `${lensBar}<div class="la-lens">${chips}</div><div class="la-note">No unrostered players on the value chart${posF!=='ALL'?` at ${posF}`:''} — deep league!</div>`;
  // A FAAB league prices every row with the wire's bid (the chop market in a Chopped league).
  const bids=(typeof laWireBidMap==='function')?laWireBidMap(s):null;
  const hasBids=!!(bids && bids.size);
  return `${lensBar}
    <div class="la-lens"><span class="la-lens-lbl">Position:</span>${chips}</div>
    <div class="la-ba">
      <div class="la-ba-row la-ba-head"><span class="la-ba-rk">#</span><span class="rt-slot" style="visibility:hidden">POS</span>
        <span class="la-ba-name">PLAYER</span><span class="la-ba-team">TM</span>
        ${hasBids?`<span class="la-ba-bid" title="The wire's price: the bid the Lineup pane would put on him${bids.res&&bids.res.faab&&bids.res.faab.chop?' — the chop market for his caliber and the teams alive':' — his rest-of-season value over replacement, split across the league'}">BID</span>`:''}
        <span class="la-ba-val" title="FantasyPros dynasty value (format-aware)">VALUE</span>
        <span class="la-ba-fpts" title="Projected fantasy points from your projections">PROJ</span></div>
      ${top.map((r,i)=>`<div class="la-ba-row">
        <span class="la-ba-rk">${i+1}</span>
        <span class="rt-slot ${slotClass(r.pos)}">${r.pos}</span>
        <span class="clickable-player" onclick="${pcardOnclick(r.pos==='DEF'?(r.team||r.name):r.name,r.pos,r.team||'')}">${laPlayerImg(r)}</span>
        <span class="la-ba-name clickable-player" onclick="${pcardOnclick(r.pos==='DEF'?(r.team||r.name):r.name,r.pos,r.team||'')}">${escHtml(r.name)}</span>
        <span class="la-ba-team">${escHtml(r.team)}</span>
        ${hasBids?`<span class="la-ba-bid">${laWireBidChip(bids, r.name, r.pos)||'<span class="la-ba-nobid">–</span>'}</span>`:''}
        <span class="la-ba-val">${noteWrapHtml(String(r.v), { label:'Value', value:String(r.v), source:'league_analyzer_best_avail', statKey:'value', context:`League Analyzer best available · ${posF}`, player:noteTargetFromArgs(r.name,r.pos,r.team||''), team:r.team||'' }, 'note-tag-hit')}</span>
        <span class="la-ba-fpts">${noteWrapHtml(escHtml(r.fpts?r.fpts.toFixed(0):'–'), { label:'Projected Points', value:r.fpts?r.fpts.toFixed(0):'–', source:'league_analyzer_best_avail', statKey:'proj', context:`League Analyzer best available · ${posF}`, player:noteTargetFromArgs(r.name,r.pos,r.team||''), team:r.team||'' }, 'note-tag-hit')}</span></div>`).join('')}
    </div>
    <div class="la-note la-note-min">${(typeof tcInfoBtn==='function')?tcInfoBtn('lafa','About these free agents'):''}</div>`;
}

// ═══ Phase 3: Trade Calculator + Finder ═══════════════════════════════════════
//
// THE FAIRNESS MODEL — raw sums never decide a trade. Two adjustments:
//
//  1. CONSOLIDATION DISCOUNT. Within a side, assets are sorted best-first and each additional
//     asset counts less: weights 1 / .75 / .55 / .40 / .30, then .25 for everything deeper.
//     Roster spots are scarce and depth is replaceable, so five 18-value players are NOT worth
//     90 — they're worth ~54 here, and they can never buy an 89 no matter how many you stack.
//
//  2. STUD PREMIUM. The side with the single best player gets a bonus of 25% of the gap
//     between the two sides' best assets. Elite players are irreplaceable in a way their
//     value number understates — this is why "Nabers + a real piece ≈ Chase" while
//     "Nabers + scraps" is not, and why a 2-for-1 must overpay a little.
//
//  A trade is FAIR when the effective totals land within max(4 points, 5% of the bigger side).
//  Tune LA_TC_* below to taste — every verdict in the UI flows from these four numbers.
const LA_TC_W    = [1, .75, .55, .40, .30]; // per-asset weights, best-first
const LA_TC_TAIL = .25;                     // weight for the 6th asset onward
const LA_TC_STUD = .55;                     // stud premium: fraction of the best-asset gap (the help copy quotes this)
const LA_TC_BAND = (a,b)=>Math.max(4, .05*Math.max(a,b));   // fair window

// The corpus can say what the market actually pays for consolidation (tools/trade_corpus.py
// fits the second-asset weight and the stud premium from real x-for-1 trades). When it has,
// and the lens is the market's, those numbers replace the constants — bounded, so a bad fit
// can never flip the verdict's shape.
function laTcCalib(){
  const c=(typeof TRADE_VALUES!=='undefined' && TRADE_VALUES && TRADE_VALUES.calib) ? TRADE_VALUES.calib : null;
  if(!c || !(c.n>=150)) return null;
  if(typeof laValSource==='function' && laValSource()==='fp') return null;
  if(typeof laIsRedraft==='function' && laIsRedraft()) return null;
  const w2=+c.w2, stud=+c.stud;
  if(!(w2>=0.45 && w2<=1) || !(stud>=0.1 && stud<=1)) return null;
  return {w2, stud};
}
function laTcAdjusted(vals){
  const s=[...vals].sort((x,y)=>y-x);
  const c=laTcCalib();
  return s.reduce((a,v,i)=>a+v*(i===1&&c ? c.w2 : (LA_TC_W[i]!=null?LA_TC_W[i]:LA_TC_TAIL)),0);
}
// Verdict for two sides of raw values. diff>0 → side A gives more (B is winning the trade).
function laTcVerdict(valsA, valsB, faabA, faabB){
  // FAAB is added AFTER the diminishing-returns curve and never counts toward the stud
  // premium: a pile of money is not a best player, and the premium exists to say that one
  // great player beats the same value spread across three good ones.
  const adjA=laTcAdjusted(valsA)+(+faabA||0), adjB=laTcAdjusted(valsB)+(+faabB||0);
  const bestA=valsA.length?Math.max(...valsA):0, bestB=valsB.length?Math.max(...valsB):0;
  const c=laTcCalib(); const stud = c ? c.stud : LA_TC_STUD;
  const effA=adjA + (bestA>bestB ? (bestA-bestB)*stud : 0);
  const effB=adjB + (bestB>bestA ? (bestB-bestA)*stud : 0);
  const band=LA_TC_BAND(effA,effB);
  const diff=effA-effB;
  return { adjA:+adjA.toFixed(1), adjB:+adjB.toFixed(1),
           effA:+effA.toFixed(1), effB:+effB.toFixed(1),
           diff:+diff.toFixed(1), band:+band.toFixed(1), fair:Math.abs(diff)<=band };
}

// ── Tradeable assets for one roster: players + owned picks, with stable keys ─
function laAssetPools(s, rosterId){
  const t=s.teamList.find(x=>x.rosterId===rosterId);
  if(!t) return {players:[],picks:[],team:null};
  const players=t.players.map(p=>({
    key:'p|'+ecrNormName(p.name), type:'p', id:p.id, name:p.name, pos:p.pos, team:p.team,
    v:laVal(p.name,p.pos,p.team)||0,
    age:laDynAge(p.name), posRank:laPosRankOf(s,p.name,p.pos),
  })).sort((a,b)=>b.v-a.v);
  // Rookie picks are dynasty capital. A redraft league drafts fresh every year and owns no
  // future picks as tradeable assets, so the pool is players only.
  const picks=laIsRedraft() ? [] : t.picks.map(pk=>({
    key:`k|${pk.season}|${pk.round}|${pk.origRosterId}`, type:'k',
    season:pk.season, round:pk.round, orig:pk.origRosterId,
    label:`${pk.season} ${pk.round}${['','st','nd','rd','th'][pk.round]||'th'}${pk.origRosterId!==t.rosterId?'*':''}${(()=>{ const tr=pk.round===1?laPickTier(s,pk.origRosterId,pk.season):null; return tr?` (${LA_PICK_TIER_LABEL[tr]})`:''; })()}`,
    tier: pk.round===1 ? laPickTier(s,pk.origRosterId,pk.season) : null,
    // MUST match how players are priced two lines up (laDynVal = scaled + tier-boosted).
    // Mixing a raw pick value in here made every pick ~1% of a player's worth, so the
    // calculator happily called "your whole pick chest for my WR3" a fair trade.
    v:Math.round(laPickVal(pk.season,pk.round,pk.origRosterId)),
  }));
  return {players,picks,team:t};
}
function laTradeInit(s){
  if(laState.trade && s.teamList.some(t=>t.rosterId===laState.trade.a)
                   && s.teamList.some(t=>t.rosterId===laState.trade.b)) return;
  const mine=(s.myUserId && s.teamList.find(t=>t.ownerId===s.myUserId)) || s.teamList[0];
  const other=[...s.teamList].filter(t=>t!==mine).sort((a,b)=>laTeamValue(b)-laTeamValue(a))[0];
  laState.trade={ a:mine.rosterId, b:other?other.rosterId:mine.rosterId, giveA:[], giveB:[], faabA:0, faabB:0 };
}
function laTradeSetTeam(side, rosterId){
  laState.trade[side]=+rosterId;
  laState.trade[side==='a'?'giveA':'giveB']=[];   // new team → its give list resets
  laState.trade[side==='a'?'faabA':'faabB']=0;    // and so does its money
  renderLeagueAnalyzer();
}
// FAAB is a continuous amount, not a toggled key, so it gets its own setter. A team can only
// send what it still has: the budget it has already bid away is gone.
function laTradeSetFaab(side, amount){
  const s=leagueSnapshot;
  const rid=laState.trade[side];
  const left=(typeof laFaabLeft==='function' && s) ? laFaabLeft(s, rid) : 0;
  laState.trade[side==='a'?'faabA':'faabB']=Math.max(0, Math.min(left, Math.round(+amount||0)));
  renderLeagueAnalyzer();
}
function laTradeToggle(side, key){
  const arr=laState.trade[side==='a'?'giveA':'giveB'];
  const i=arr.indexOf(key);
  if(i>=0) arr.splice(i,1); else arr.push(key);
  renderLeagueAnalyzer();
}
function laTradeClear(){ laState.trade.giveA=[]; laState.trade.giveB=[]; laState.trade.faabA=0; laState.trade.faabB=0; renderLeagueAnalyzer(); }
function laLoadProposal(aId,bId,giveA,giveB){
  laState.trade={a:aId,b:bId,giveA:giveA.slice(),giveB:giveB.slice(),faabA:0,faabB:0};
  renderLeagueAnalyzer();
  const el=document.querySelector('.la-tc-grid'); if(el) el.scrollIntoView({behavior:'smooth',block:'start'});
}

// ── "Even this trade" — smallest additions that land inside the fair window ──
// Candidates come from the SHORT side's remaining assets. Singles first; if no single can
// reach fair, best pairs from that side's top remaining assets. Never suggests scraps-for-a-
// stud: the stud premium is inside laTcVerdict, so a pile of smalls simply won't verdict fair.
function laTcSuggestions(s, pools, give, vals, otherVals, side){
  const inTrade=new Set(give);
  const remaining=[...pools.players,...pools.picks].filter(x=>!inTrade.has(x.key)&&x.v>0);
  const test=(adds)=>{
    const v=laTcVerdict(side==='a'?[...vals,...adds.map(x=>x.v)]:otherVals,
                        side==='a'?otherVals:[...vals,...adds.map(x=>x.v)]);
    return v;
  };
  const singles=remaining.map(x=>({adds:[x], v:test([x])}))
    .sort((p,q)=>Math.abs(p.v.diff)-Math.abs(q.v.diff));
  const out=singles.slice(0,6);
  if(!singles.some(x=>x.v.fair)){
    const top=remaining.slice(0,12), pairs=[];
    for(let i=0;i<top.length;i++) for(let j=i+1;j<top.length;j++){
      pairs.push({adds:[top[i],top[j]], v:test([top[i],top[j]])});
    }
    pairs.sort((p,q)=>Math.abs(p.v.diff)-Math.abs(q.v.diff));
    out.push(...pairs.slice(0,3));
  }
  const fairFirst=out.sort((p,q)=>(q.v.fair-p.v.fair)||(Math.abs(p.v.diff)-Math.abs(q.v.diff)));
  return fairFirst.filter(x=>x.v.fair).slice(0,4);
}

// ── Trade Finder — proposals from MY weaknesses × THEIR strengths ────────────
// Positional capital per team (dynasty values, same aggregation as the Compare tab) ranks me
// at QB/RB/WR/TE. My worst rank = the weakness to fix; my best = the surplus to spend. For
// every league-mate STRONGER than me at my weakness, try my top surplus assets against their
// top assets at my weak position — 1-for-1 first, then my-two-for-their-one (consolidating UP
// pays the stud premium honestly). Only proposals whose verdict is already fair (or one
// suggested add away from fair) survive.
const LA_LANE_LABEL={big:'BIG FISH', mid:'UPGRADE', value:'VALUE', buy:'BREAKOUT', sell:'SELL HIGH', now:'WIN NOW'};
const LA_LANE_TIP={
  big:'A top-tier player at your weak spot — the biggest single upgrade, but it costs real assets.',
  mid:'A solid mid-priced starter — moves the needle without gutting another position.',
  value:'A cheap contributor — low cost, low risk; useful depth in a deeper league.',
  buy:'A young player entering their breakout window, priced before the leap.',
  sell:'Move value your timeline discounts — a player at the age cliff — to a team that can use him, for the picks and youth you want.',
  now:'Spend picks and prospects on a rebuilding team\'s proven starter — they want the future, you want the points.'};
const LA_SHAPE_LABEL={
  ANY:'Any shape',
  BAL:'Balanced only (same number of assets each side)',
  '1v1':'1-for-1',
  '2v2':'2-for-2',
  '3v3':'3-for-3',
  'xv1':'x-for-1',
  '1vx':'1-for-x',
};
function laTradeFinder(s){
  const POS=['QB','RB','WR','TE'];
  const totals=s.teamList.map(t=>{
    const by={QB:0,RB:0,WR:0,TE:0};
    t.players.forEach(p=>{ const v=laVal(p.name,p.pos,p.team)||0; if(by[p.pos]!=null) by[p.pos]+=v; });
    return {t,by};
  });
  const mine=totals.find(x=>s.myUserId && x.t.ownerId===s.myUserId) || totals[0];
  const rankAt=(pos,row)=>totals.filter(x=>x.by[pos]>row.by[pos]).length+1;
  const myRanks=POS.map(pos=>({pos, rank:rankAt(pos,mine)}));
  // TARGETING: AUTO derives the target from my weakest league rank; a chip pins it to a
  // position the user chose. When pinned we relax two AUTO-mode rules: partners no longer
  // need to be stronger than me there (maybe I'm hunting an upgrade at a strength), and my
  // give pool widens to my best assets at every OTHER position, not just my single surplus.
  const target = (laState.fndPos && laState.fndPos!=='AUTO') ? laState.fndPos : null;
  const shapeTarget = (laState.fndShape && LA_SHAPE_LABEL[laState.fndShape]) ? laState.fndShape : 'ANY';
  const weak = target ? {pos:target, rank:rankAt(target,mine)} : [...myRanks].sort((a,b)=>b.rank-a.rank)[0];
  const strong=[...myRanks].filter(r=>r.pos!==weak.pos).sort((a,b)=>a.rank-b.rank)[0] || weak;
  if(weak.pos===strong.pos) return {weak,strong,proposals:[],targeted:!!target};
  const myPool=laAssetPools(s, mine.t.rosterId);
  const coreKeep = new Set(myPool.players.slice(0,1).map(p=>p.key)); // keep my top star mostly out
  const rawGive = myPool.players.filter(p=>p.v>0 && (target ? p.pos!==target : true));
  const giveOrdered = [...rawGive.filter(p=>p.pos===strong.pos), ...rawGive.filter(p=>p.pos!==strong.pos)]
    .filter((x,i,a)=>a.findIndex(y=>y.key===x.key)===i);
  // Primary give pool favors realistic middle-tier outgoing assets.
  const myGiveMain = giveOrdered.filter(p=>!coreKeep.has(p.key)).slice(0,8);
  // Keep a small star lane so big swings are still shown sometimes.
  const myGiveStar = rawGive.filter(p=>coreKeep.has(p.key)).slice(0,1);
  const myGive = [...myGiveMain, ...myGiveStar]
    .filter((x,i,a)=>a.findIndex(y=>y.key===x.key)===i);

  // ── League size shapes the whole strategy ─────────────────────────────────
  // In a shallow league (8-10 teams) the talent pool is concentrated, so the only upgrade
  // that matters is a big fish — starters are already good league-wide. In a deep league
  // (12-14+) the waiver/bench tier is thin, so a cheap ascending player is a real edge and
  // a blockbuster that guts another position is often a net loss. `deep` tilts the mix toward
  // cheaper, roster-friendly gets; `shallow` keeps the big-fish bias.
  const nTeams=s.teamList.length;
  const deep = nTeams>=12, shallow = nTeams<=10;

  // What I'd give up hurts more if it drops me at a position where I'm already thin. Net
  // roster impact = value gained at the weak spot MINUS a penalty for how much the pieces I
  // send weaken their positions relative to the league. A fair-value blockbuster that leaves
  // me WR-poor can score WORSE than a cheap add that costs me nothing I start.
  const posDepth={};   // how many startable-ish bodies I have per position (for cost weighting)
  POS.forEach(pos=>{ posDepth[pos]=myPool.players.filter(p=>p.pos===pos && p.v>0).length; });
  const costPenalty=(giveArr)=>{
    let pen=0;
    giveArr.forEach(g=>{
      if(g.type!=='p') return;                 // picks cost you nothing on the field
      const depth=posDepth[g.pos]||0;
      // giving from a thin position (≤2 bodies) hurts; from a stacked one barely stings
      const scarcity = depth<=2 ? 1.0 : depth===3 ? 0.55 : 0.25;
      pen += g.v * scarcity;
    });
    return pen;
  };
  // A proposal's worth to ME: value in at the weak spot, minus the scarcity-weighted cost of
  // what leaves. Deep leagues weight the cost more (depth is precious); shallow leagues less.
  const impact=(getArr,giveArr)=>{
    const gained=getArr.reduce((a,g)=>a+(g.v||0),0);
    const costW = deep ? 0.55 : shallow ? 0.30 : 0.42;
    return gained - costW*costPenalty(giveArr);
  };

  const proposals=[];
  const mkBundles = (assets, sizes, opts)=>{
    const out=[];
    const list=(assets||[]).filter(a=>a && (+a.v||0)>0);
    const seenSig=new Set();
    const allow=opts&&typeof opts.allow==='function' ? opts.allow : (()=>true);
    const maxEach=(opts&&opts.maxEach)||18;
    const take=(k, arr)=>{
      if(sizes.indexOf(k)<0) return;
      const sig=arr.map(x=>x.key).sort().join('|');
      if(seenSig.has(sig)) return;
      if(!allow(arr)) return;
      seenSig.add(sig);
      out.push({size:k, assets:arr.slice(), total:arr.reduce((s,a)=>s+(+a.v||0),0)});
    };
    for(let i=0;i<list.length;i++) take(1,[list[i]]);
    for(let i=0;i<list.length-1;i++) for(let j=i+1;j<list.length;j++) take(2,[list[i],list[j]]);
    for(let i=0;i<list.length-2;i++) for(let j=i+1;j<list.length-1;j++) for(let k=j+1;k<list.length;k++) take(3,[list[i],list[j],list[k]]);
    const bySize={1:[],2:[],3:[]};
    out.forEach(b=>bySize[b.size].push(b));
    [1,2,3].forEach(k=>bySize[k].sort((a,b)=>b.total-a.total));
    return {
      1: bySize[1].slice(0, maxEach),
      2: bySize[2].slice(0, maxEach),
      3: bySize[3].slice(0, maxEach),
    };
  };
  totals.forEach(row=>{
    if(row===mine) return;
    if(!target && row.by[weak.pos]<=mine.by[weak.pos]) return;  // AUTO: they must be STRONGER where I'm weak
    const theirPool=laAssetPools(s,row.t.rosterId);
    // Their targets at the weak position, split into value tiers so the finder can't fixate
    // only on the big fish: take the top few AND some mid/cheap ones. Deep leagues get more
    // of the cheaper lane; shallow leagues lean big.
    const atPos=theirPool.players.filter(p=>p.pos===weak.pos&&p.v>0).sort((a,b)=>b.v-a.v);
    const bigN = shallow?4:deep?2:3, midN = shallow?1:deep?4:3;
    const gets=[...atPos.slice(0,bigN), ...atPos.slice(bigN, bigN+midN)]
      .filter((x,i,arr)=>arr.indexOf(x)===i);
    const theirSupports=[
      ...theirPool.players.filter(p=>p.pos!==weak.pos&&p.v>0).slice(0,5),
      ...theirPool.picks.filter(p=>p.v>0).slice(0,4),
    ].filter((x,i,a)=>a.findIndex(y=>y.key===x.key)===i);
    const theirTargetPool=[...gets, ...theirSupports]
      .filter((x,i,a)=>a.findIndex(y=>y.key===x.key)===i)
      .slice(0,12);
    const myTargetPool=[
      ...myGive,
      ...myPool.picks.filter(p=>p.v>0).slice(0,4),
    ].filter((x,i,a)=>a.findIndex(y=>y.key===x.key)===i)
      .slice(0,12);

    const myBundles = mkBundles(myTargetPool, [1,2,3], { maxEach: 16 });
    const theirBundles = mkBundles(theirTargetPool, [1,2,3], {
      maxEach: 16,
      allow: arr => arr.some(a=>a.type==='p' && a.pos===weak.pos),
    });
    const shapes=[[1,1],[2,1],[3,1],[1,2],[2,2],[3,2],[1,3],[2,3],[3,3]];
    shapes.forEach(([ga,gb])=>{
      const mineSet = myBundles[ga]||[];
      const theirsSet = theirBundles[gb]||[];
      mineSet.forEach(mb=>{
        theirsSet.forEach(tb=>{
          const v=laTcVerdict(mb.assets.map(x=>x.v), tb.assets.map(x=>x.v));
          const near = Math.abs(v.diff) <= v.band*1.35;
          if(v.fair || near){
            proposals.push({
              give: mb.assets,
              get: tb.assets,
              b: row.t,
              v,
              near: !v.fair,
              shape: `${ga}for${gb}`,
            });
          }
        });
      });
    });
  });
  // ── BREAKOUT BUYS — not every trade is a big swing ──────────────────────────
  // The classic dynasty edge: buy players entering their breakout window BEFORE the price
  // moves — 2nd-year TEs/QBs, 3rd-year WRs, young RBs. Candidates: modestly-priced (8-42)
  // players at the target position in that age window, bought with one small asset of mine.
  const LA_BREAKOUT_AGE = {QB:[22,25.5], RB:[21,24.5], WR:[23,26], TE:[22,25.5]};
  const bw=LA_BREAKOUT_AGE[weak.pos];
  const buys=[];
  if(bw){
    // Everything I could part with cheaply, in scale-space (values are chart×100). "Cheap
    // breakout" targets are the low-to-mid of the position — priced BELOW the league median
    // at the spot — who are still in their breakout age window.
    const myAssets=[...myPool.players.filter(x=>x.pos!==weak.pos&&x.v>0),...myPool.picks.filter(x=>x.v>0)]
      .sort((a,b)=>a.v-b.v);
    const medAtPos=(()=>{ const vs=[]; totals.forEach(r=>{ if(r===mine)return;
      laAssetPools(s,r.t.rosterId).players.filter(p=>p.pos===weak.pos&&p.v>0).forEach(p=>vs.push(p.v)); });
      vs.sort((a,b)=>a-b); return vs.length?vs[Math.floor(vs.length/2)]:0; })();
    totals.forEach(row=>{
      if(row===mine) return;
      laAssetPools(s,row.t.rosterId).players
        .filter(c=>c.pos===weak.pos && c.v>0 && c.v<=Math.max(medAtPos, 1))   // below the positional median
        .filter(c=>{ const a=laDynAge(c.name); return a!=null && a>=bw[0] && a<=bw[1]; })
        .slice(0,3)
        .forEach(c=>{
          // Try a single cheap asset first; if my smallest still overpays, look for a fair
          // combo of my two cheapest — a young buy shouldn't require shipping a real player.
          let g=myAssets.find(g1=>laTcVerdict([g1.v],[c.v]).fair);
          if(g){ buys.push({give:[g],get:[c],b:row.t,v:laTcVerdict([g.v],[c.v]),buy:true}); return; }
          for(let i=0;i<Math.min(4,myAssets.length);i++) for(let j=i+1;j<Math.min(6,myAssets.length);j++){
            const vv=laTcVerdict([myAssets[i].v,myAssets[j].v],[c.v]);
            if(vv.fair){ buys.push({give:[myAssets[i],myAssets[j]],get:[c],b:row.t,v:vv,buy:true}); return; }
          }
          // Still can't reach fair with my cheap stuff? Offer my single closest asset anyway —
          // a near-miss breakout buy is worth showing so the reader can adjust it themselves.
          const near=myAssets.map(a=>({a,vv:laTcVerdict([a.v],[c.v])})).sort((x,y)=>Math.abs(x.vv.diff)-Math.abs(y.vv.diff))[0];
          if(near && Math.abs(near.vv.diff) <= c.v*0.35) buys.push({give:[near.a],get:[c],b:row.t,v:near.vv,buy:true});
        });
    });
  }
  proposals.push(...buys);
  // deals shaped by the situations (SELL HIGH for a rebuild, WIN NOW for a contender) —
  // every one already fair-or-near on the market and ahead in both chairs
  if(typeof laSituProposals==='function'){ try{ proposals.push(...laSituProposals(s, mine.t.rosterId)); }catch(e){} }
  const seen=new Set();
  const uniq=proposals.filter(p=>{
    const k=p.b.rosterId+'|'+p.give.map(x=>x.key).sort().join(',')+'>'+p.get.map(x=>x.key).sort().join(',');
    if(seen.has(k)) return false; seen.add(k); return true;
  }).map(p=>({
    ...p,
    shape:p.shape || `${p.give.length}for${p.get.length}`,
    valueIn:p.get.reduce((s,x)=>s+(+x.v||0),0),
    valueOut:p.give.reduce((s,x)=>s+(+x.v||0),0),
    rawDelta:p.get.reduce((s,x)=>s+(+x.v||0),0)-p.give.reduce((s,x)=>s+(+x.v||0),0),
    impact:impact(p.get, p.give),
    coreCost:p.give.some(g=>coreKeep.has(g.key)) ? 1 : 0,
    givePositions:new Set(p.give.filter(g=>g.type==='p').map(g=>g.pos)).size,
  })).map(p=>{
    // Team-first scoring: prefer proposals that improve my weak spot enough to offset what I lose,
    // while penalizing fairness gaps where I am the one overpaying.
    const tcPenalty = Math.max(0, p.v.diff||0) * 0.38;
    const teamGain = p.impact + (p.rawDelta*0.10) - tcPenalty;
    const realistic = p.v.fair
      ? teamGain >= -120
      : (Math.abs(p.v.diff)<=p.v.band*1.15 && teamGain >= 180);
    const improvesTeam = teamGain >= 0;
    // the same deal from each chair: a proposal both sides should want leads the board
    const fit = p.fit || ((typeof laSituFitFor==='function') ? laSituFitFor(s, mine.t.rosterId, p.b.rosterId, p.give, p.get) : null);
    const mutual = !!(fit && fit.mutual);
    const likely = fit ? fit.likely : '';
    return {...p, tcPenalty, teamGain, realistic, improvesTeam, fit, mutual, likely};
  })
    // Best NET improvement first — a cheap add that costs nothing you start can outrank a
    // blockbuster that guts another position. Ties broken by fairness.
    .sort((a,b)=>
      (b.mutual-a.mutual) ||
      (b.improvesTeam-a.improvesTeam) ||
      (b.realistic-a.realistic) ||
      (a.coreCost-b.coreCost) ||
      ((a.near?1:0)-(b.near?1:0)) ||
      (b.givePositions-a.givePositions) ||
      (b.teamGain-a.teamGain) ||
      (b.impact-a.impact) ||
      (Math.abs(a.v.diff)-Math.abs(b.v.diff))
    );
  // 🔄 variations: instead of always the same top-6, deal a seeded shuffle biased toward the
  // front of the sorted list and toward partner diversity — every press of refresh reseeds.
  let seed=(laState.fndSeed*2654435761)>>>0 || 1;
  const rnd=()=>{ seed^=seed<<13; seed>>>=0; seed^=seed>>17; seed^=seed<<5; seed>>>=0; return seed/4294967296; };
  // Breakout buys ride a separate lane so big swings can't crowd them out entirely:
  // up to 2 guaranteed seats (seed-rotated), the rest sampled from everything.
  // Classify every proposal by the COST of the headline get, so the six shown always span
  // price points instead of all being blockbusters: a "big fish" (top-tier get), a "value"
  // add (mid), and breakout buys. The reader sees a menu, not six versions of the same swing.
  const laneOf=(p)=>{
    if(p.lane) return p.lane;
    if(p.buy) return 'buy';
    const head = p.get.reduce((m,x)=>Math.max(m,+x.v||0),0);
    return head>=6000 ? 'big' : head>=3000 ? 'mid' : 'value';
  };
  // a deal that costs me more than an eighth in my own chair is not a suggestion, whatever
  // the chart says about it
  const viable = uniq.filter(x=>(x.realistic || x.improvesTeam) && !(x.fit && x.fit.mine && x.fit.mine.pct < -0.12));
  const rankedPool = viable.length ? viable : uniq;
  const shapeMatch = (p)=>{
    if(shapeTarget==='ANY') return true;
    const m=/^(\d+)for(\d+)$/.exec(p.shape||'');
    if(!m) return true;
    const ga=+m[1], gb=+m[2];
    if(shapeTarget==='BAL') return ga===gb;
    if(shapeTarget==='1v1') return ga===1 && gb===1;
    if(shapeTarget==='2v2') return ga===2 && gb===2;
    if(shapeTarget==='3v3') return ga===3 && gb===3;
    if(shapeTarget==='xv1') return gb===1 && ga>1;
    if(shapeTarget==='1vx') return ga===1 && gb>1;
    return true;
  };
  const scopedPool = rankedPool.filter(shapeMatch);
  const boardPool = scopedPool.length ? scopedPool : rankedPool;
  boardPool.forEach(p=>{ p.lane=laneOf(p); });
  // a breakout buy only earns its guaranteed seat when the seller would plausibly take it
  const buyPool=boardPool.filter(x=>x.lane==='buy' && !(x.fit && x.fit.theirs && x.fit.theirs.pct < -0.08));
  const situPool=boardPool.filter(x=>x.lane==='sell'||x.lane==='now');
  const mainPool=boardPool.filter(x=>x.lane!=='buy' && x.lane!=='sell' && x.lane!=='now');
  const mainNoCore=mainPool.filter(x=>!x.coreCost);
  const mainCore=mainPool.filter(x=>x.coreCost);
  const pool=[...mainPool];
  const picksOut=[]; const usedPartner={}; const usedLane={};
  // the situation's own deals lead: up to two seats, rotating with the seed
  for(let k=0;k<Math.min(2,situPool.length);k++){ const c=situPool[(laState.fndSeed+k)%situPool.length]; if(!picksOut.includes(c)) picksOut.push(c); }
  // Guarantee spread: up to 2 breakout buys and at least one non-"big" (value/mid) seat, so a
  // stack of fair blockbusters can't monopolise the list — the exact thing you flagged.
  for(let k=0;k<Math.min(deep?2:1,buyPool.length);k++){
    picksOut.push(buyPool[(laState.fndSeed+k)%buyPool.length]);
  }
  const cheap=mainPool.filter(p=>p.lane!=='big');
  if(cheap.length){ const c=cheap[laState.fndSeed%cheap.length];
    if(!picksOut.includes(c)){ picksOut.push(c); const i=pool.indexOf(c); if(i>=0) pool.splice(i,1); } }
  // Guarantee realistic proposals first: reserve up to 4 slots for non-core outgoing packages.
  const noCoreSeeded=[...mainNoCore];
  let rot=laState.fndSeed % Math.max(1, noCoreSeeded.length);
  while(noCoreSeeded.length && picksOut.length<Math.min(4,6)){
    const p=noCoreSeeded.splice(rot%noCoreSeeded.length,1)[0];
    if(!picksOut.includes(p)){
      picksOut.push(p);
      const i=pool.indexOf(p); if(i>=0) pool.splice(i,1);
    }
    rot += 1;
  }
  while(picksOut.length<6 && pool.length){
    // exponential bias to the front keeps quality high while still rotating variety
    let i=Math.min(pool.length-1, Math.floor(-Math.log(1-rnd())*2.2));
    // light partner-diversity pressure: skip a partner already shown twice if others remain
    let guard=0;
    while(guard++<8 && (usedPartner[pool[i].b.rosterId]||0)>=2 && pool.some(p=>(usedPartner[p.b.rosterId]||0)<2)){
      i=Math.min(pool.length-1, Math.floor(-Math.log(1-rnd())*2.2));
    }
    // Soft cap on blockbusters: once 3 "big" gets are shown, prefer variety if any remains.
    let g2=0;
    while(g2++<8 && pool[i] && pool[i].lane==='big' && (usedLane['big']||0)>=3
          && pool.some(p=>p.lane!=='big')){
      i=Math.min(pool.length-1, Math.floor(-Math.log(1-rnd())*2.2));
    }
    const pr=pool.splice(i,1)[0];
    usedPartner[pr.b.rosterId]=(usedPartner[pr.b.rosterId]||0)+1;
    usedLane[pr.lane]=(usedLane[pr.lane]||0)+1;
    picksOut.push(pr);
  }
  // If the board is still short and we have star-cost proposals left, include a couple.
  if(picksOut.length<6 && mainCore.length){
    for(let i=0;i<mainCore.length && picksOut.length<6;i++){
      const p=mainCore[(laState.fndSeed+i)%mainCore.length];
      if(!picksOut.includes(p)) picksOut.push(p);
    }
  }
    const fairCount = boardPool.filter(x=>x.v&&x.v.fair).length;
    const betterCount = boardPool.filter(x=>x.improvesTeam).length;
    const mutualCount = boardPool.filter(x=>x.mutual).length;
    const mySit = (typeof laTeamSituation==='function') ? laTeamSituation(s, mine.t.rosterId) : null;
    return {weak,strong,proposals:picksOut, total:boardPool.length, fairCount, betterCount, mutualCount, targeted:!!target,
      deep, shallow, nTeams, myRosterId:mine.t.rosterId, shapeTarget, mySit, situCount:situPool.length};
}

// League-wide positional value ranks, computed live from the snapshot: every rostered player
// at a position, sorted by dynasty value, so "WR14" means 14th-most-valuable WR IN THIS LEAGUE.
// Cached per snapshot (invalidated on re-sync alongside the pick-tier table).
let _laPosRankCache = null;
function laPosRanks(s){
  if(_laPosRankCache) return _laPosRankCache;
  const byPos={};
  s.teamList.forEach(t=>t.players.forEach(p=>{
    const v=laVal(p.name,p.pos,p.team)||0;
    (byPos[p.pos]=byPos[p.pos]||[]).push({key:ecrNormName(p.name), v});
  }));
  const rank={};
  Object.keys(byPos).forEach(pos=>{
    byPos[pos].sort((a,b)=>b.v-a.v).forEach((x,i)=>{ rank[pos+'|'+x.key]=i+1; });
  });
  const built={rank, counts:Object.fromEntries(Object.keys(byPos).map(k=>[k,byPos[k].length]))};
  // Don't cache an all-zero table (values not loaded yet) — see laTierValueTable.
  if(!Object.keys(rank).length) return built;
  _laPosRankCache=built;
  return _laPosRankCache;
}
// Age tint for the trade rows: amber within a year of the positional cliff, red past it.
// Works straight off the age we already have (LA_AGE_CLIFF is the same table laCliffInfo uses).
function laAgeCliffClass(pos,age){
  const cliff=LA_AGE_CLIFF[pos];
  if(cliff==null || age==null) return 'la-tc-age';
  if(age>=cliff) return 'la-tc-age la-tc-age-past';
  if(age>=cliff-1) return 'la-tc-age la-tc-age-edge';
  return 'la-tc-age';
}
function laPosRankOf(s, name, pos){
  const r=laPosRanks(s); return r.rank[pos+'|'+ecrNormName(name)] || null;
}

// ── Rendering ────────────────────────────────────────────────────────────────
function laAssetRow(x, side, inTrade){
  const btn=`<button class="la-tc-btn ${inTrade?'rm':''}" onclick="laTradeToggle('${side}','${escJsSingle(x.key)}')">${inTrade?'\u2715':'+'}</button>`;
  if(x.type==='k')
    return `<div class="la-tc-row"><span class="la-pick">${x.label}${x.v?` <b>${x.v}</b>`:''}</span><span class="la-tc-fill"></span>${btn}</div>`;
  return `<div class="la-tc-row">
    <span class="rt-slot ${slotClass(x.pos)}">${x.pos}</span>
    <span class="clickable-player" onclick="${pcardOnclick(x.id||x.name,x.pos,x.team||'')}">${laPlayerImg(x)}</span>
    <span class="la-tc-nmwrap"><span class="share-name clickable-player la-tc-nm" title="${escAttr(x.name)}" onclick="${pcardOnclick(x.id||x.name,x.pos,x.team||'')}">${escHtml(x.name)}</span>
      <span class="la-tc-meta">${x.posRank?`${x.pos}${x.posRank}`:''}${x.age!=null?`${x.posRank?' \u00b7 ':''}<span class="${laAgeCliffClass(x.pos,x.age)}">${x.age.toFixed(0)}yo</span>`:''}</span></span>
    <span class="la-pval">${x.v||'\u2013'}</span>${btn}</div>`;
}
function laTradeView(s){
  laTradeInit(s);
  const tr=laState.trade;
  const poolA=laAssetPools(s,tr.a), poolB=laAssetPools(s,tr.b);
  const all=(p)=>[...p.players,...p.picks];
  const givenA=all(poolA).filter(x=>tr.giveA.includes(x.key));
  const givenB=all(poolB).filter(x=>tr.giveB.includes(x.key));
  // FAAB is the third asset a Sleeper league trades. What it is worth is read off this
  // league's own wire (laFaabValueOf), so the same control is hard currency in a Chopped
  // league and small change in a redraft one without either being a special case.
  const faabOn=(typeof laFaabOn==='function') && laFaabOn(s);
  const fA=faabOn?Math.max(0,+tr.faabA||0):0, fB=faabOn?Math.max(0,+tr.faabB||0):0;
  const fvA=faabOn?laFaabValueOf(s,fA):0, fvB=faabOn?laFaabValueOf(s,fB):0;
  const v=laTcVerdict(givenA.map(x=>x.v), givenB.map(x=>x.v), fvA, fvB);
  const started=givenA.length||givenB.length||fA||fB;
  const sel=(side,cur)=>`<select class="la-tc-sel" onchange="laTradeSetTeam('${side}',this.value)">
    ${s.teamList.map(t=>`<option value="${t.rosterId}" ${t.rosterId===cur?'selected':''}>${s.myUserId&&t.ownerId===s.myUserId?'\u2605 ':''}${escHtml(t.teamName)}</option>`).join('')}</select>`;
  // verdict bar: 50/50 = dead even; the fill leans toward whichever side gives MORE.
  const lean=started ? Math.max(8,Math.min(92, 50 - (v.diff/(v.effA+v.effB||1))*100 )) : 50;
  let verdictTxt='Add assets to both sides';
  if(started){
    const nameA=escHtml(poolA.team.teamName), nameB=escHtml(poolB.team.teamName);
    verdictTxt = v.fair ? `${TC_ICON("check")} Fair trade <span class="la-vd-sub">(within \u00b1${v.band})</span>`
      : (v.diff>0 ? `<b>${nameB}</b> wins by ${Math.abs(v.diff).toFixed(0)}`
                  : `<b>${nameA}</b> wins by ${Math.abs(v.diff).toFixed(0)}`);
  }
  // even-the-trade suggestions for whichever side is short
  let sugHtml='';
  if(started && !v.fair){
    const shortSide = v.diff>0 ? 'b' : 'a';
    const sugs=laTcSuggestions(s, shortSide==='a'?poolA:poolB, shortSide==='a'?tr.giveA:tr.giveB,
                               (shortSide==='a'?givenA:givenB).map(x=>x.v),
                               (shortSide==='a'?givenB:givenA).map(x=>x.v), shortSide);
    // Money evens a deal as readily as a player does, and in a Chopped league more cheaply.
    // The figure is the inverse of the same curve, so the line is always true of this wire.
    let faabSug='';
    if(faabOn){
      const shortIsA=shortSide==='a';
      const gap=Math.abs(v.diff);
      const already=shortIsA?fA:fB;
      const cap=laFaabLeft(s, shortIsA?tr.a:tr.b) - already;   // what is still unspent AND unoffered
      const need=laFaabCostOf(s, gap, cap);
      const who=escHtml((shortIsA?poolA:poolB).team.teamName);
      if(need>0){
        // A figure on its own says nothing about whether it hurts. $7 of $140 is a rounding
        // error; $120 of $140 is the season. Price it against the budget it comes out of.
        const pct=Math.round(need/Math.max(1,cap)*100);
        faabSug=`<div class="la-sug la-sug-faab"><span class="la-sug-lbl">${who} evens it with money:</span>
          <button class="la-sug-chip" onclick="laTradeSetFaab('${shortSide}',${already+need})"
            title="${escAttr(laFaabBuys(s,need))}">+ $${need} FAAB <b>${laFaabValueOf(s,need)}</b></button>
          <span class="la-sug-budget">${pct}% of the $${cap} left \u00b7 $${cap-need} after</span></div>`;
      } else if(cap>0){
        // The budget cannot reach the gap. Say so, and say how far it does get, rather than
        // showing nothing and letting it look as though money was never an option.
        faabSug=`<div class="la-sug la-sug-faab"><span class="la-sug-lbl">${who} cannot cover it with money:</span>
          <span class="la-sug-budget">the whole $${cap} is worth <b>${laFaabValueOf(s,cap)}</b> against a gap of ${Math.round(gap)}</span></div>`;
      }
    }
    if(sugs.length){
      sugHtml=faabSug+`<div class="la-sug"><span class="la-sug-lbl">${escHtml((shortSide==='a'?poolA:poolB).team.teamName)} evens it with:</span>
        ${sugs.map(x=>`<button class="la-sug-chip" onclick="${x.adds.map(a=>`laTradeToggle('${shortSide}','${escJsSingle(a.key)}')`).join(';')}">
          + ${escHtml(x.adds.map(a=>a.type==='k'?a.label:a.name).join(' + '))} <b>${x.adds.reduce((t,a)=>t+a.v,0)}</b></button>`).join('')}</div>`;
    } else {
      // Money alone can close it, so don't also say the gap needs a real piece — it doesn't.
      sugHtml=faabSug || `<div class="la-sug la-sug-none">No single addition gets this fair \u2014 the gap needs a real piece, not scraps.</div>`;
    }
  }
  // The money row. A stepper and a box rather than preset chips, because the evener answers
  // in exact dollars and a $25-only control could never take its suggestion.
  const faabRow=(side)=>{
    if(!faabOn) return '';
    const rid=side==='a'?tr.a:tr.b, cur=side==='a'?fA:fB, val=side==='a'?fvA:fvB;
    const left=laFaabLeft(s, rid);
    return `<div class="la-tc-faab${cur?' on':''}">
      <span class="la-tc-faab-lbl">FAAB</span>
      <button class="la-tc-faab-step" onclick="laTradeSetFaab('${side}',${Math.max(0,cur-5)})" title="\u2212$5" ${cur<=0?'disabled':''}>\u2212</button>
      <span class="la-tc-faab-amt">$<input type="number" min="0" max="${left}" step="1" value="${cur}" id="la-faab-${side}"
        oninput="laTradeSetFaab('${side}',this.value)" aria-label="FAAB from ${escAttr(side==='a'?poolA.team.teamName:poolB.team.teamName)}"></span>
      <button class="la-tc-faab-step" onclick="laTradeSetFaab('${side}',${cur+5})" title="+$5" ${cur>=left?'disabled':''}>+</button>
      <span class="la-tc-faab-of">of $${left}</span>
      ${cur?`<span class="la-tc-faab-v" title="${escAttr(laFaabBuys(s,cur))}">worth <b>${val}</b></span>`:''}
    </div>`;
  };
  // trade finder
  const fnd=laTradeFinder(s);
  const fndHtml = fnd.proposals.length ? ((typeof laFndCardHTML==='function')
    ? `<div class="la-fnd-cards">${fnd.proposals.map(p=>laFndCardHTML(p, fnd)).join('')}</div>`
    : fnd.proposals.map(p=>`
    <div class="la-fnd-row">
      <span class="la-fnd-lane la-lane-${p.lane}" title="${LA_LANE_TIP[p.lane]}">${LA_LANE_LABEL[p.lane]}</span>
      <span class="la-fnd-shape">${escHtml((p.shape||'1for1').replace('for','-for-'))}</span>
      <span class="la-fnd-deal">${p.buy?'<span class="la-fnd-gem" title="Breakout-window buy: young player (2nd-yr TE/QB, 3rd-yr WR window) priced before the leap \u2014 small cost, big compounding upside">\ud83d\udc8e</span> ':''}Send <b>${escHtml(p.give.map(x=>x.type==='k'?x.label:x.name).join(' + '))}</b>
        \u2192 <b>${escHtml(p.b.teamName)}</b> for <b>${escHtml(p.get.map(x=>x.type==='k'?x.label:x.name).join(' + '))}</b></span>
      <span class="la-fnd-v ${p.v.fair?'ok':''}">${p.v.fair?'fair':(p.v.diff>0?'-':'+')+Math.abs(p.v.diff).toFixed(0)}</span>
      <button class="btn btn-sm btn-ghost" onclick="laLoadProposal(${fnd.myRosterId},${p.b.rosterId},[${p.give.map(x=>`'${escJsSingle(x.key)}'`).join(',')}],[${p.get.map(x=>`'${escJsSingle(x.key)}'`).join(',')}])">Load</button>
    </div>`).join(''))
    : `<div class="la-note">No viable upgrades found for ${escHtml(LA_SHAPE_LABEL[fnd.shapeTarget]||'this shape')} at ${escHtml(fnd.weak.pos)} right now. Try another shape or press refresh.</div>`;
  const situA=(typeof laSituCardHTML==='function')?laSituCardHTML(s, tr.a):'', situB=(typeof laSituCardHTML==='function')?laSituCardHTML(s, tr.b):'';
  const fitHtml=(started && typeof laSituFitHTML==='function') ? laSituFitHTML(s, tr.a, tr.b, givenA, givenB) : '';
  const meLine = fnd.mySit ? `<div class="la-fnd-me">You are ${laSituBadge(fnd.mySit)} <b>${escHtml(fnd.mySit.title||'')}</b> · you want <b>${escHtml(fnd.mySit.wants)}</b>${fnd.situCount?` · ${fnd.situCount} deal${fnd.situCount===1?'':'s'} work in both chairs`:''}</div>` : '';
  return `<div class="la-trade">
    <div class="la-basis-row">${laValueBasisHTML()}${laValPinBarHTML()}</div>
    <div class="la-tc-grid">
      <div class="la-tc-side">
        <div class="la-tc-head">${sel('a',tr.a)} <span class="la-tc-gives">gives</span></div>
        ${situA}
        <div class="la-tc-box">${givenA.length?givenA.map(x=>laAssetRow(x,'a',true)).join(''):'<div class="la-tc-empty">click + below to add</div>'}
          ${faabRow('a')}
          <div class="la-tc-tot">adjusted <b>${started?v.adjA:0}</b>${v.effA!==v.adjA&&started?` \u00b7 with stud premium <b>${v.effA}</b>`:''}</div></div>
        <div class="la-tc-pool">${all(poolA).map(x=>tr.giveA.includes(x.key)?'':laAssetRow(x,'a',false)).join('')}</div>
      </div>
      <div class="la-tc-mid">
        <div class="la-vd-txt">${verdictTxt}</div>
        <div class="la-bar"><div class="la-bar-fill" style="width:${lean}%"></div><div class="la-bar-mid"></div></div>
        <div class="la-tc-mid-lbls"><span>${escHtml(poolA.team.teamName)}</span><span>${escHtml(poolB.team.teamName)}</span></div>
        ${fitHtml}
        ${sugHtml}
        ${started?`<button class="btn btn-sm btn-ghost la-tc-clear" onclick="laTradeClear()">clear trade</button>`:''}
      </div>
      <div class="la-tc-side">
        <div class="la-tc-head">${sel('b',tr.b)} <span class="la-tc-gives">gives</span></div>
        ${situB}
        <div class="la-tc-box">${givenB.length?givenB.map(x=>laAssetRow(x,'b',true)).join(''):'<div class="la-tc-empty">click + below to add</div>'}
          ${faabRow('b')}
          <div class="la-tc-tot">adjusted <b>${started?v.adjB:0}</b>${v.effB!==v.adjB&&started?` \u00b7 with stud premium <b>${v.effB}</b>`:''}</div></div>
        <div class="la-tc-pool">${all(poolB).map(x=>tr.giveB.includes(x.key)?'':laAssetRow(x,'b',false)).join('')}</div>
      </div>
    </div>
    <div class="la-fnd">
      <div class="la-fnd-title">${TC_ICON("search")} Suggested trades for you
        <span class="la-fnd-sub">${fnd.targeted?`targeting <b>${escHtml(fnd.weak.pos)}</b> (you rank #${fnd.weak.rank})`:`weakest: <b>${escHtml(fnd.weak.pos)}</b> (#${fnd.weak.rank} in league)`} \u00b7 paying from: <b>${fnd.targeted?'any position':escHtml(fnd.strong.pos+' (#'+fnd.strong.rank+')')}</b>${fnd.total?` \u00b7 ${fnd.total} viable deals (${fnd.betterCount||0} team-improving, ${fnd.fairCount||0} fair)`:''}
          <span class="la-fnd-size">${fnd.nTeams}-team \u00b7 ${fnd.deep?'deep league \u2014 favouring cheaper, roster-friendly adds':fnd.shallow?'shallow league \u2014 big fish matter most':'balanced mix'}</span></span>
        <span class="la-fnd-chips">${['AUTO','QB','RB','WR','TE'].map(x=>`<button class="format-btn ${laState.fndPos===x?'active':''}" onclick="laState.fndPos='${x}';renderLeagueAnalyzer()" title="${x==='AUTO'?'Target my weakest position automatically':'Hunt deals at '+x}">${x}</button>`).join('')}</span>
        <span class="la-fnd-chips">${['ANY','BAL','1v1','2v2','3v3','xv1','1vx'].map(x=>`<button class="format-btn ${laState.fndShape===x?'active':''}" onclick="laState.fndShape='${x}';renderLeagueAnalyzer()" title="${LA_SHAPE_LABEL[x]}">${x}</button>`).join('')}</span>
        <button class="btn btn-sm btn-ghost la-fnd-refresh" onclick="laState.fndSeed++;renderLeagueAnalyzer()" title="Deal me different variations">${TC_ICON("refresh")} refresh</button></div>
      ${meLine}
      ${fndHtml}
    </div>
    <div class="la-note la-note-min">${(typeof tcInfoBtn==='function')?tcInfoBtn('latrade','How verdicts are judged'):''}</div>
    ${(typeof laTradeHistoryHTML==='function')?laTradeHistoryHTML(s):''}</div>`;
}

// Switch analyzer tabs. Also scrolls back to the tab bar: these views differ wildly in
// length (a 12-team Rosters grid vs. a short summary), so switching while scrolled down
// otherwise drops you into the middle of the new view with no context.
// In season the analyzer OPENS on the Season tab: the untouched default (Team) becomes Season
// the first time a league is on screen. Any tab the user picks — or a link that asks for a
// roster — is a choice, and is left alone from then on.
function laSeasonFirst(){
  if(laState.tabChosen || laState.step!=='view' || !leagueSnapshot) return;
  laState.tabChosen=true;
  if(laState.laTab==='myteam' && typeof hasSeasonStarted==='function' && hasSeasonStarted()) laState.laTab='season';
}
function laSetTab(k){
  laState.tabChosen=true;
  laState.laTab=k;
  renderLeagueAnalyzer();
  const t=document.querySelector('.phase-tabs');
  if(t && t.getBoundingClientRect().top < 0) t.scrollIntoView({block:'start', behavior:'smooth'});
}
// Switch the Team view to any roster ('' → back to my own) and land on that tab.
function laViewTeam(rosterId){
  laState.viewTeam = (rosterId===''||rosterId==null) ? null : +rosterId;
  laState.tabChosen=true;
  laState.laTab='myteam';
  renderLeagueAnalyzer();
  const c=document.getElementById('content'); if(c) c.scrollTop=0;
}

// ═══ My Team — the landing view: how MY roster stacks up ═════════════════════
// FantasyPros-Playbook-style analysis of the syncing user's roster: league power rankings,
// per-position and per-starting-slot ranks, a starting-lineup chart, and a strength radar.
// Two lenses (laState.myLens): 'value' = tier-boosted dynasty capital; 'proj' = REDRAFT, i.e.
// this season's points from our own projection engine. Filters: include picks (value lens
// only — picks don't score points), and starters-only (ignore bench capital entirely).

// Per-team engine room: starters (greedy lineup fill under the league's slots), bench, and
// the power score = starters full weight + bench at 35% + picks at 50% (all consolidation-
// adjusted). Tune the LA_PW_* weights; the UI normalizes the league best to 100 like FP.
const LA_PW_BENCH = .35;
const LA_PW_PICKS = .50;
// opts: {picks, startersOnly} — callers outside the My Team page (Compare totals, the
// trajectory engine) pass their own; when omitted we follow the My Team page's checkboxes.
function laTeamEngine(s, t, lens, pm, opts){
  const o = opts || {picks: laState.myPicks, startersOnly: laState.myStarters};
  const val = p => lens==='proj' ? (pm.get(ecrNormName(p.name)+'|'+p.pos)||0) : laVal(p.name,p.pos,p.team);
  const ranked = t.players.map(p=>({...p, _v:val(p)})).sort((a,b)=>b._v-a._v);
  const filled = laFillStarters(ranked, s.rosterPositions);
  const starterIds = new Set(filled.filter(f=>f.player).map(f=>f.player.id));
  const starters = filled;
  const bench = ranked.filter(p=>!starterIds.has(p.id));
  const pickVals = t.picks.map(pk=>laPickVal(pk.season,pk.round,pk.origRosterId)).filter(v=>v>0);
  const sVals = starters.filter(f=>f.player).map(f=>f.player._v);
  let score = laTcAdjusted(sVals);
  if(!o.startersOnly) score += laTcAdjusted(bench.map(p=>p._v)) * LA_PW_BENCH;
  if(o.picks && lens==='value') score += laTcAdjusted(pickVals) * LA_PW_PICKS;
  const byPos={QB:[],RB:[],WR:[],TE:[]};
  (o.startersOnly ? starters.filter(f=>f.player).map(f=>f.player) : ranked)
    .forEach(p=>{ if(byPos[p.pos]&&p._v>0) byPos[p.pos].push(p._v); });
  // FLEX strength = the players actually starting in flex-type slots (FLEX/SFLX/W-R/W-T) —
  // a real axis of its own: two teams with identical RB/WR rooms can differ a lot in what
  // they can afford to flex after the dedicated slots are filled.
  const flexVals = starters.filter(f=>f.player && FLEX_ELIGIBLE[f.slot]).map(f=>f.player._v);
  return { t, starters, bench, score,
           pos:{QB:laTcAdjusted(byPos.QB), RB:laTcAdjusted(byPos.RB),
                WR:laTcAdjusted(byPos.WR), TE:laTcAdjusted(byPos.TE)},
           flex:laTcAdjusted(flexVals),
           startersAdj:laTcAdjusted(sVals),
           benchAdj:laTcAdjusted(bench.map(p=>p._v)) };
}
// Slot labels with per-position numbering: QB, RB1, RB2, WR1… FLX, SFLX.
function laSlotLabels(rosterPositions){
  const slots=(rosterPositions||[]).filter(x=>x!=='BN'&&x!=='IR'&&x!=='TAXI');
  const seen={}, out=[];
  const short={FLEX:'FLX',SUPER_FLEX:'SFLX',WRRB_FLEX:'W/R',REC_FLEX:'W/T'};
  const counts={};
  slots.forEach(x=>counts[x]=(counts[x]||0)+1);
  slots.forEach(x=>{
    const base=short[x]||x;
    if(counts[x]>1){ seen[x]=(seen[x]||0)+1; out.push(base+seen[x]); }
    else out.push(base);
  });
  return out;
}
function laRankOf(v, all){ return all.filter(x=>x>v+1e-9).length+1; }
// ordinal() (60-rankings-data.js) is the app-wide 1st/2nd/3rd helper; laOrd was a duplicate.

function laSetRadarAxis(axis){
  laState.radarAxis = laState.radarAxis===axis ? null : axis;
  if(typeof renderLeagueAnalyzer==='function') renderLeagueAnalyzer();
}

function laRadarDetailHTML(axisMeta){
  if(!axisMeta || !axisMeta.length) return '';
  const axis = laState.radarAxis && axisMeta.find(a=>a.label===laState.radarAxis) ? laState.radarAxis : null;
  if(!axis) return `<div class="la-rd-detail la-rd-detail-empty">Tap a dot to see your league rank for that position.</div>`;
  const meta = axisMeta.find(a=>a.label===axis) || axisMeta[0];
  const focus = meta.rank!=null && meta.total!=null
    ? `Your league rank for ${escHtml(meta.label)} is <b>#${meta.rank}</b> of <b>${meta.total}</b> teams.`
    : `League rank data is not available for ${escHtml(meta.label)}.`;
  return `<div class="la-rd-detail">
    <div class="la-rd-detail-head">
      <span class="la-rd-detail-lbl">${escHtml(meta.label)}</span>
      <button type="button" class="la-rd-detail-close" onclick="laSetRadarAxis('${escJsSingle(meta.label)}')">Clear</button>
    </div>
    <div class="la-rd-detail-body">${focus}</div>
  </div>`;
}

// Strength radar: two polygons (starters solid, bench faint) over the position axes,
// each axis scaled to the league max so the shape reads "where am I elite vs empty".
function laRadarSVG(axes, mine, benchVals, axisMeta){
  const W=210, cx=W/2, cy=W/2, R=72, N=axes.length;
  const pt=(i,r)=>{ const a=-Math.PI/2+i*2*Math.PI/N; return [(cx+Math.cos(a)*r*R).toFixed(1), (cy+Math.sin(a)*r*R).toFixed(1)]; };
  const ring=r=>`<polygon points="${axes.map((_,i)=>pt(i,r).join(',')).join(' ')}" class="la-rd-ring"/>`;
  const poly=(vals,cls)=>`<polygon points="${vals.map((v,i)=>pt(i,Math.max(.04,v)).join(',')).join(' ')}" class="${cls}"/>`;
  const labels=axes.map((a,i)=>{ const [x,y]=pt(i,1.22); return `<text x="${x}" y="${y}" class="la-rd-lbl">${a}</text>`; }).join('');
  const dots=(axisMeta||axes.map((label,i)=>({label, rank:null, total:null, value:mine[i], body:''}))).map((m,i)=>{
    const [x,y]=pt(i,Math.max(.04,mine[i]));
    const left=(x/W*100).toFixed(3), top=(y/W*100).toFixed(3);
    return `<button type="button" class="la-rd-dot${laState.radarAxis===m.label?' active':''}" style="left:${left}%;top:${top}%"
      aria-label="${escAttr(m.rank!=null&&m.total!=null ? `${m.label} rank #${m.rank} of ${m.total}` : `${m.label} strength`)}"
      onclick="event.stopPropagation();laSetRadarAxis('${escJsSingle(m.label)}')"></button>`;
  }).join('');
  return `<div class="la-radar-wrap">${dots}
    <svg viewBox="0 0 ${W} ${W}" class="la-radar">${[.25,.5,.75,1].map(ring).join('')}
      ${axes.map((_,i)=>`<line x1="${cx}" y1="${cy}" x2="${pt(i,1)[0]}" y2="${pt(i,1)[1]}" class="la-rd-ring"/>`).join('')}
      ${poly(benchVals,'la-rd-bench')}${poly(mine,'la-rd-me')}${labels}</svg></div>`;
}

// ── Team personas ────────────────────────────────────────────────────────────
// Every dynasty roster is somewhere on the contend/rebuild arc, and knowing where is half
// the job. The ladder (rank = power score, value lens, picks included):
//   CONTENDER        top ~25% — win-now moves; picks are for banners.
//   ONE PIECE AWAY   middle, young core, upper half — one real add tips it.
//   ASCENDING        middle + young — risers; buy breakout-window players early.
//   EDGE OF THE CLIFF middle with ≥35% of value on/near positional age-cliffs — push all-in
//                    NOW or sell the vets at peak; waiting is the only wrong answer.
//   1-YR RELOAD      middle/upper, aging but capital-rich — flip vets at peak, reload fast.
//   MULTI-YR REBUILD aging + thinning, or bottom with bones — proper teardown.
//   HARD REBUILD     bottom, old, asset-poor — everything must go.
const LA_TRAJ_TOP = .25, LA_TRAJ_BOT = .25;
const LA_TRAJ_YOUNG = 25.5;
// ── Positional age cliffs — the dynasty concept that drives the personas ────
// Most players fall off hard past these ages (RB yr 6-7, WR yr 7-8, TE 31+, QB 35). A team
// whose value is concentrated in at/near-cliff vets is living on borrowed time no matter what
// its power rank says. EXCEPT: some players are so far past the cliff and still elite (the
// Henry / Kelce / Evans class) that selling at a discount is wrong — those are DEFIERS: still
// startable by current league distribution at their own position despite being past the line.
// Advice: just hold.
const LA_AGE_CLIFF = {RB:27.5, WR:29.5, TE:31, QB:35};
const LA_CLIFF_EDGE = 1.0;          // within this many years of the cliff = "on the edge"
// A defier is meant to be rare — the Henry/Kelce case where age says sell but production says
// hold. The old absolute cutoff (55) predates the current value scale, where rostered players
// routinely sit in the thousands, so effectively EVERY past-cliff player with a value qualified.
// Defining it against the league's own distribution keeps it exclusive no matter how values are
// scaled: you must be inside the top slice of everything rostered.
// A defier must still be a startable-calibre asset AT HIS OWN POSITION despite being past the
// age cliff — that's the Henry/Kelce case. Deliberately NOT gated on dynasty tier: a defier's
// tier is depressed precisely because of his age (Derrick Henry sits at tier 7), so a tier test
// would make the state unreachable. Positional rank is the honest measure.
const LA_DEFIER_POS_RANK = 12;      // top-12 at his position among rostered players
const LA_TRAJ_CLIFFSHARE = .35;     // % of team value on/past the cliff → "Edge of the Cliff"
// Cliff state for one player: null (no age / no cliff), 'edge', 'past', or 'defier'.
// Value of the LA_DEFIER_POS_RANK-th best rostered player at each position — the bar a
// past-cliff player must clear to count as a defier. Cached per render.
let _laDefierCut=null;
function laDefierCut(pos){
  if(!_laDefierCut){
    const s=leagueSnapshot;
    _laDefierCut={};
    if(s && Array.isArray(s.teamList)){
      const byPos={};
      s.teamList.forEach(t=>(t.players||[]).forEach(p=>{
        const v=laVal(p.name,p.pos,p.team);
        if(v>0) (byPos[p.pos]=byPos[p.pos]||[]).push(v);
      }));
      for(const k in byPos){
        const arr=byPos[k].sort((a,b)=>b-a);
        _laDefierCut[k] = arr.length>=LA_DEFIER_POS_RANK ? arr[LA_DEFIER_POS_RANK-1] : (arr[arr.length-1]||Infinity);
      }
    }
  }
  const c=_laDefierCut[pos];
  return c==null ? Infinity : c;
}
function laCliffInfo(name,pos){
  // Age cliffs are a dynasty concern: they price the RISK that an asset stops being worth
  // what it is today. A redraft roster is spent at the end of the year, so a 32-year-old who
  // still scores is worth exactly what he scores. Returning null here switches off every
  // cliff marker, warning and persona input across the analyzer in one place.
  if(laIsRedraft()) return null;
  const cliff=LA_AGE_CLIFF[pos]; if(!cliff) return null;
  const age=laDynAge(name); if(age==null) return null;
  if(age>=cliff){
    const v=laDynVal(name,pos);
    // Defier rule: still top startable value at the same position even after crossing the cliff.
    // We intentionally do not gate on dynasty tier; age naturally pushes tiers down for vets.
    const isDefier = v>0 && v>=laDefierCut(pos);
    return {age, cliff, state: isDefier ? 'defier' : 'past'};
  }
  if(age>=cliff-LA_CLIFF_EDGE) return {age, cliff, state:'edge'};
  return {age, cliff, state:'ok'};
}
// Marker span for player rows: ⚠ near/past the cliff (amber/red), 🛡 defier (hold).
// Persistent, tappable explanation for a cliff badge. Deliberately reuses the pace popover's
// classes so it inherits that styling and viewport clamping rather than inventing a second look.
let _laPopsMaybeOpen=false;   // set on open; closers no-op until then (see closeWeekFilterPacePops)
function laCloseCliffPops(){
  if(!_laPopsMaybeOpen) return;
  if(document && document.querySelectorAll) document.querySelectorAll('.la-cliff-pop').forEach(el=>el.remove());
}
function laToggleCliffPop(btn, label, body){
  if(!btn || !btn.parentNode) return;
  const wrap=btn.parentNode;
  const open=wrap.querySelector && wrap.querySelector('.la-cliff-pop');
  if(open){ open.remove(); return; }
  laCloseCliffPops();
  const pop=document.createElement('div');
  pop.className='pace-info-pop la-cliff-pop';
  pop.onclick=e=>e.stopPropagation();
  pop.innerHTML=`<div class="pace-info-pop-head">
      <span class="pace-info-pop-lbl">${escHtml(label)}</span>
      <button class="pace-info-pop-close" onclick="this.closest('.la-cliff-pop').remove()" aria-label="Close">\u2715</button>
    </div>
    <div class="pace-info-pop-body">${escHtml(body)}</div>`;
  wrap.appendChild(pop);
  _laPopsMaybeOpen=true;
  // Viewport-fixed and clamped so it can't run off a narrow screen; flips above when needed.
  try{
    const M=8, vw=window.innerWidth, vh=window.innerHeight;
    const br=btn.getBoundingClientRect(), pr=pop.getBoundingClientRect();
    let left=br.left+br.width/2-pr.width/2;
    if(left+pr.width>vw-M) left=vw-M-pr.width;
    if(left<M) left=M;
    let top=br.bottom+6;
    if(top+pr.height>vh-M) top=br.top-pr.height-6;
    if(top<M) top=M;
    pop.style.position='fixed'; pop.style.left=left+'px'; pop.style.top=top+'px'; pop.style.right='auto';
  }catch(e){}
}
// Radar popovers, mirroring laCloseCliffPops above. This was missing entirely, so BOTH
// call sites threw a ReferenceError: laShowRadarPop() died before it created the popover
// (so radar dots never opened one at all), and the document-level click handler threw on
// every single click anywhere in the app.
function laCloseRadarPops(){
  if(!_laPopsMaybeOpen) return;
  if(document && document.querySelectorAll) document.querySelectorAll('.la-radar-pop').forEach(el=>el.remove());
}
function laShowRadarPop(btn, label, body){
  if(!btn || !btn.parentNode) return;
  const wrap=btn.parentNode;
  const open=wrap.querySelector && wrap.querySelector('.la-radar-pop');
  if(open && open.dataset && open.dataset.label===String(label||'')) return;
  laCloseRadarPops();
  const pop=document.createElement('div');
  pop.className='pace-info-pop la-radar-pop';
  pop.dataset.label=String(label||'');
  pop.onclick=e=>e.stopPropagation();
  pop.innerHTML=`<div class="pace-info-pop-head">
      <span class="pace-info-pop-lbl">${escHtml(label)}</span>
      <button class="pace-info-pop-close" onclick="this.closest('.la-radar-pop').remove()" aria-label="Close">\u2715</button>
    </div>
    <div class="pace-info-pop-body">${escHtml(body)}</div>`;
  wrap.appendChild(pop);
  _laPopsMaybeOpen=true;
  try{
    const M=8;
    const wr=wrap.getBoundingClientRect();
    const br=btn.getBoundingClientRect();
    const pr=pop.getBoundingClientRect();
    let left=br.left-wr.left+br.width/2-pr.width/2;
    if(left+pr.width>wr.width-M) left=wr.width-M-pr.width;
    if(left<M) left=M;
    let top=br.top-wr.top+br.height+6;
    if(top+pr.height>wr.height-M) top=br.top-wr.top-pr.height-6;
    if(top<M) top=M;
    pop.style.position='absolute';
    pop.style.left=left+'px';
    pop.style.top=top+'px';
    pop.style.right='auto';
  }catch(e){}
}
if(typeof document!=='undefined' && document.addEventListener){
  document.addEventListener('click', e=>{
    const t=e.target;
    if(t && t.closest && (t.closest('.la-cliff-wrap') || t.closest('.la-radar-wrap'))) return;
    laCloseCliffPops();
    laCloseRadarPops();
    _laPopsMaybeOpen=false;
  });
}
function laCliffMark(name,pos){
  const c=laCliffInfo(name,pos);
  if(!c||c.state==='ok') return '';
  // These used to be title= tooltips, which simply don't exist on a phone — the badge was an
  // unexplained symbol. They're now buttons that open the same persistent popover the 17-game
  // pace uses, so the reasoning is readable (and selectable) on touch.
  const mk=(cls, label, icon, body)=>
    `<span class="la-cliff-wrap"><button type="button" class="la-cliff ${cls}"
       aria-label="${escAttr(label)}" title="${escAttr(body)}"
       onclick="event.stopPropagation();laToggleCliffPop(this,'${escJsSingle(label)}','${escJsSingle(body)}')">${icon}</button></span>`;
  if(c.state==='defier') return mk('la-cliff-defy','Cliff defier','\ud83d\udee1',
    `Age ${c.age} \u2014 past the ${pos} cliff (~${c.cliff}) yet still one of the most valuable players rostered in this league. A true cliff-defier: hold. Selling at an age discount is the mistake.`);
  if(c.state==='past') return mk('la-cliff-past','Past the age cliff','\u26a0',
    `Age ${c.age} \u2014 at or past the ${pos} age-cliff (~${c.cliff}). Value decays fast from here; the sell window is closing.`);
  return mk('la-cliff-warn','Approaching the age cliff','\u26a0',
    `Age ${c.age} \u2014 within a year of the ${pos} age-cliff (~${c.cliff}). Peak sell window is NOW.`);
}
function laDynAge(name){
  const fmt=(leagueSnapshot&&leagueSnapshot.superflex)?'dynasty_superflex':'dynasty';
  const e=ECR&&ECR[fmt]&&ECR[fmt][ecrNormName(name)];
  const a=e&&e.age!=null?parseFloat(e.age):NaN;
  return isNaN(a)?null:a;
}
// Contention is a THIS-YEAR question. A roster of proven-but-aging starters (Henry, Higgins)
// can be a genuine title threat while its dynasty capital — which prices future years — reads
// mid-pack. Ranking personas off capital alone therefore called real contenders "rebuilds".
// So the ladder ranks on a BLEND, weighted toward the season in front of you:
//   nowScore = projected points from the best legal starting lineup under league scoring
//   futScore = dynasty capital (tier-boosted, consolidation-adjusted, incl. picks)
// Both are normalised to the league best (0-1) before blending so the two very different
// units — fantasy points vs chart value — can be compared at all.
const LA_CONTEND_NOW = 0.70;   // weight on this season; the remainder is dynasty capital
function laTrajectories(s, pm){
  const eng=s.teamList.map(t=>laTeamEngine(s,t,'value',pm,{picks:true,startersOnly:false}));
  const engNow=s.teamList.map(t=>laTeamEngine(s,t,'proj',pm,{picks:false,startersOnly:true}));
  const nowById={}; engNow.forEach(e=>nowById[e.t.rosterId]=e.score);
  const maxNow=Math.max(...engNow.map(e=>e.score))||1;
  const maxFut=Math.max(...eng.map(e=>e.score))||1;
  const n=eng.length;
  const maxPick=Math.max(...s.teamList.map(t=>laTcAdjusted(t.picks.map(pk=>laPickVal(pk.season,pk.round,pk.origRosterId)).filter(v=>v>0))))||1;
  const rows=eng.map(e=>{
    const vals=e.t.players.map(p=>({v:laDynVal(p.name,p.pos), age:laDynAge(p.name)})).filter(x=>x.v>0);
    const tot=vals.reduce((a,x)=>a+x.v,0)||1;
    const aged=vals.filter(x=>x.age!=null);
    const coreAge=aged.length?aged.reduce((a,x)=>a+x.v*x.age,0)/aged.reduce((a,x)=>a+x.v,0):null;
    const youth=vals.filter(x=>x.age!=null&&x.age<=25).reduce((a,x)=>a+x.v,0)/tot;
    const pickStr=laTcAdjusted(e.t.picks.map(pk=>laPickVal(pk.season,pk.round,pk.origRosterId)).filter(v=>v>0))/maxPick;
    // Cliff exposure: how much of this roster's VALUE sits on players at/near their
    // positional age-cliff (defiers included — they're still mortal), and how many defiers.
    let cliffVal=0, defiers=0;
    e.t.players.forEach(p=>{ const c=laCliffInfo(p.name,p.pos); if(!c) return;
      if(c.state!=='ok') cliffVal+=laDynVal(p.name,p.pos);
      if(c.state==='defier') defiers++; });
    const cliffShare=cliffVal/tot;
    // now/fut normalised 0-1 vs the league best, then blended. contendScore is the ONLY
    // thing the top/bottom bands rank on.
    const now=(nowById[e.t.rosterId]||0)/maxNow;
    const fut=e.score/maxFut;
    // Redraft has no "later" to blend in: the roster is spent at the end of the year, so the
    // only question is what the STARTING LINEUP scores. (fut still means something here — it's
    // total roster VOR, i.e. depth — but it wins no games directly, so it stays out of the
    // ranking and feeds the fragility read instead.)
    const contendScore=laIsRedraft() ? now : (LA_CONTEND_NOW*now + (1-LA_CONTEND_NOW)*fut);
    return {t:e.t, score:e.score, coreAge, youth, pickStr, cliffShare, defiers,
            startersAdj:e.startersAdj, now, fut, contendScore};
  });
  rows.sort((a,b)=>b.contendScore-a.contendScore);
  rows.forEach((r,i)=>{
    const rk=i+1;
    const top = rk<=Math.max(1,Math.round(n*LA_TRAJ_TOP));
    const bot = rk> n-Math.max(1,Math.round(n*LA_TRAJ_BOT));
    // ── Redraft personas ────────────────────────────────────────────────────
    // Dynasty bands rank a roster on two clocks (now vs later) and lean on age, youth and
    // pick capital. None of that exists in redraft, so these bands read one thing — how the
    // starting lineup projects against the league — and the advice is about consolidation
    // and the waiver wire rather than timelines.
    if(laIsRedraft()){
      const depth = r.fut;                      // total roster VOR vs league best = depth
      const thin  = r.now>=0.75 && depth<=0.55; // strong top, little behind it
      let t2, c2, a2;
      if(top){ t2='Contender'; c2='traj-cont';
        a2='Your starters are the class of the league. Bench points don\u2019t score \u2014 consolidate depth into an upgrade at your weakest starting slot, and stay ahead of bye weeks.'; }
      else if(r.now>=0.85){ t2='One Piece Away'; c2='traj-1pc';
        a2='Your lineup already projects like a contender \u2014 one real starter separates you from the top. Package bench pieces now; hoarding depth wins nothing in a redraft league.'; }
      else if(rk<=Math.ceil(n*0.5)){ t2='In the Hunt'; c2='traj-1yr';
        a2='Right in the mix \u2014 your weakest starting slot is the whole season. Trade from a position where you start two comparable players into the slot that\u2019s costing you points every week.'; }
      else if(bot){ t2='Swing for Upside'; c2='traj-hard';
        a2='Longest odds in the league \u2014 floor plays can\u2019t close this gap. Consolidate two mid starters into one difference-maker, take the high-variance side of every trade, and work the wire aggressively.'; }
      else { t2='Fading'; c2='traj-multi';
        a2='Below the cut line and running out of weeks. You need ceiling, not floor \u2014 turn surplus depth into one genuine starter and stream the rest.'; }
      if(thin) a2 += ' Heads up: your lineup is top-heavy \u2014 one injury or bye at the wrong spot and there\u2019s nothing behind it.';
      r.title=t2; r.cls=c2; r.advice=a2; r.rank=rk;
      return;
    }
    const old = (r.coreAge!=null && r.coreAge>=28.0) || r.cliffShare>=LA_TRAJ_CLIFFSHARE;
    const young = r.coreAge!=null && r.coreAge<=LA_TRAJ_YOUNG;
    let title, cls, advice;
    const cliffy = r.cliffShare>=LA_TRAJ_CLIFFSHARE;
    // How this roster splits: strong THIS year vs strong for LATER. The gap is the story —
    // now >> fut is a closing window; fut >> now is a rebuild that's working.
    const nowStrong = r.now>=0.80, nowWeak = r.now<0.60;
    if(top){ title='Contender'; cls='traj-cont';
      advice='You\u2019re built \u2014 capital is for banners now. Push future picks for win-now pieces, buy proven vets on value dips'+(cliffy?' \u2014 but note your cliff exposure: this window is short, so go all-in THIS year.':'.'); }
    else if(bot){
      if(!young && (old || (r.youth<.35 && r.pickStr<.5))){ title='Hard Rebuild'; cls='traj-hard';
        advice='Old and asset-poor at the bottom \u2014 everything movable should move, ESPECIALLY anyone near an age-cliff. Sell for picks and breakout-window youth; the timeline restarts today.'; }
      else { title='Multi-Yr Rebuild'; cls='traj-multi';
        advice='Bottom of the league but the rebuild has bones \u2014 keep stacking picks and sub-25 talent. Do NOT buy aging vets, even cheap ones: a rebuild has no use for players near their cliff.'; }
    }
    else if(cliffy){ title='Edge of the Cliff'; cls='traj-cliff';
      advice=Math.round(100*r.cliffShare)+'% of your value sits on players at or near their positional age-cliff. Either commit to one last all-in push NOW, or sell those vets at peak before the market does it for you \u2014 the one wrong answer is waiting.'; }
    else if(nowStrong){ title='One Piece Away'; cls='traj-1pc';
      advice='Your starters already project like a contender \u2014 you are one real add from the top tier, not a rebuild. Spend a pick or bench depth on the weakest starting slot; do not sell win-now pieces.'; }
    // A young team can rank high on the BLEND purely on future capital — that isn't "one
    // piece away", that's a rebuild working. Require a live lineup this year as well.
    else if(young && !nowWeak && rk<=Math.ceil(n*0.5)){ title='One Piece Away'; cls='traj-1pc';
      advice='Young core already competing \u2014 you\u2019re one real win-now add from the top tier. This is the moment to spend a pick or depth on the missing piece; don\u2019t over-save.'; }
    else if(young){ title='Ascending'; cls='traj-asc';
      advice='Up-and-coming: young vets about to level up. Hold your risers, and buy OTHER teams\u2019 breakout-window players (2nd-yr TE/QB, 3rd-yr WR) before their price moves. A couple of key adds here compound fast.'; }
    else if(rk<=Math.ceil(n*0.5)){ title='1-Yr Reload'; cls='traj-1yr';
      advice='Aging core but real capital \u2014 flip veterans at peak value NOW and one aggressive offseason puts you right back in it.'; }
    else if(!nowWeak){ title='1-Yr Reload'; cls='traj-1yr';
      advice='Middling on both clocks but your lineup is live \u2014 one aggressive move at your worst starting slot swings the season. Sell the aging depth, not the starters.'; }
    else { title='Multi-Yr Rebuild'; cls='traj-multi';
      advice='Aging core and thinning capital \u2014 a proper teardown beats treading water. Move the vets (mind the cliffs), hoard picks, get young.'; }
    r.rank=rk; r.title=title; r.cls=cls; r.advice=advice;
  });
  const byId={}; rows.forEach(r=>byId[r.t.rosterId]=r);
  return byId;
}

function laMyTeamView(s){
  const lens=laState.myLens||'value';
  const pm=laProjMap();
  const eng=s.teamList.map(t=>laTeamEngine(s,t,lens,pm));
  // The team on screen: laState.viewTeam when set, else my own, else the first roster. Every
  // chart below reads mineEng, so this one line is what makes the whole view switchable.
  const ownEng=eng.find(e=>s.myUserId && e.t.ownerId===s.myUserId) || eng[0];
  const mineEng=(laState.viewTeam!=null && eng.find(e=>e.t.rosterId===laState.viewTeam)) || ownEng;
  const isOwn = mineEng===ownEng;
  const traj=laTrajectories(s,pm);
  const myTraj=traj[mineEng.t.rosterId];
  const maxScore=Math.max(...eng.map(e=>e.score))||1;
  const power=[...eng].sort((a,b)=>b.score-a.score);
  const POS=['QB','RB','WR','TE'];
  // Per-slot values across the league → my rank at every starting slot.
  const slotLabels=laSlotLabels(s.rosterPositions);
  const slotVals=slotLabels.map((_,i)=>eng.map(e=>(e.starters[i]&&e.starters[i].player)?e.starters[i].player._v:0));
  const switcher=`
    <div class="la-switch">
      <select class="la-tc-sel la-switch-sel" onchange="laViewTeam(this.value)">
        ${[...s.teamList].sort((a,b)=>{
            if(s.myUserId){ if(a.ownerId===s.myUserId) return -1; if(b.ownerId===s.myUserId) return 1; }
            return a.teamName.localeCompare(b.teamName);
          }).map(t=>`<option value="${t.rosterId}" ${t.rosterId===mineEng.t.rosterId?'selected':''}>${s.myUserId&&t.ownerId===s.myUserId?'\u2605 ':''}${escHtml(t.teamName)}</option>`).join('')}
      </select>
      ${!isOwn?`<button class="btn btn-sm btn-ghost" onclick="laViewTeam('')" title="Back to your own team">\u21a9 my team</button>`:''}
      ${mineEng.t.isChampion?`<span class="la-champ-badge">${TC_ICON('trophy','tc-ico-champ')} ${s.season} champion</span>`:''}
    </div>`;
  const controls=`
    <div class="la-lens">
      <span class="la-lens-lbl">Lens:</span>
      <button class="format-btn ${lens==='value'?'active':''}" onclick="laState.myLens='value';renderLeagueAnalyzer()" title="${laIsRedraft()?'Whole-roster value over replacement, starters plus bench':'Dynasty capital: tier-boosted FantasyPros values, consolidation-adjusted'}">${laHistoricalSeason()?laHistoricalSeason()+' value (VOR)':laIsRedraft()?'Roster value (VOR)':'Dynasty value'}</button>
      <button class="format-btn ${lens==='proj'?'active':''}" onclick="laState.myLens='proj';renderLeagueAnalyzer()" title="This season's projected points from YOUR projections: best starting lineup">${laIsRedraft()?'Projected starters':'Redraft (proj)'}</button>
      ${laIsRedraft()?'':`<label class="la-chk ${lens==='proj'?'la-chk-off':''}" title="Count owned rookie picks toward power scores (dynasty lens only — picks don't score points)">
        <input type="checkbox" ${laState.myPicks?'checked':''} ${lens==='proj'?'disabled':''} onchange="laState.myPicks=this.checked;renderLeagueAnalyzer()"> incl. picks</label>`}
      <label class="la-chk" title="Rank on starting lineups only — ignore bench capital">
        <input type="checkbox" ${laState.myStarters?'checked':''} onchange="laState.myStarters=this.checked;renderLeagueAnalyzer()"> starters only</label>
    </div>`;
  const powerTbl=`
    <div class="la-my-card"><div class="la-my-title">Power Rankings</div>
      <table class="la-pw"><thead><tr><th>RK</th><th>TEAM</th><th>SCORE</th></tr></thead><tbody>
      ${power.map((e,i)=>`<tr class="${e===mineEng?'mine':''}">
        <td class="la-pw-rk">${i+1}.</td>
        <td class="la-pw-team la-clickteam" onclick="laViewTeam(${e.t.rosterId})" title="View ${escAttr(e.t.teamName)}\u2019s analysis">${laTeamIcon(e.t,'la-tm-av-sm')}${escHtml(e.t.teamName)}
          <span class="la-traj ${traj[e.t.rosterId].cls}" title="${escAttr(traj[e.t.rosterId].advice)}">${escHtml(traj[e.t.rosterId].title)}</span>
          <span class="la-cmp-own">@${escHtml(e.t.owner)}</span></td>
        <td class="la-pw-score"><div class="la-pw-bar" style="width:${(100*e.score/maxScore).toFixed(0)}%"></div><b>${Math.round(100*e.score/maxScore)}</b></td></tr>`).join('')}
      </tbody></table></div>`;
  const posRows=[...POS.map(pos=>({lbl:pos, mine:mineEng.pos[pos], all:eng.map(e=>e.pos[pos])})),
    {lbl:'STARTERS', mine:mineEng.startersAdj, all:eng.map(e=>e.startersAdj)},
    {lbl:'BENCH', mine:mineEng.benchAdj, all:eng.map(e=>e.benchAdj)}];
  const posTbl=`
    <div class="la-my-card"><div class="la-my-title">Positional Rankings</div>
      ${posRows.map(r=>{ const rank=laRankOf(r.mine,r.all), n=eng.length, mx=Math.max(...r.all)||1;
        return `<div class="la-pr-row"><span class="la-pr-lbl">${r.lbl}</span>
          <div class="la-pr-track"><div class="la-pr-bar ${laQuartile(rank,n)}" style="width:${Math.max(4,100*r.mine/mx).toFixed(0)}%"></div></div>
          <span class="la-pr-rank">${ordinal(rank)}</span></div>`; }).join('')}
    </div>`;
  const slotTbl=`
    <div class="la-my-card"><div class="la-my-title">Starter Rankings</div>
      ${slotLabels.map((lbl,i)=>{ const vals=slotVals[i];
        const mp=(mineEng.starters[i]&&mineEng.starters[i].player)||null;
        const mineV=mp?mp._v:0;
        const rank=laRankOf(mineV,vals), n=eng.length, mx=Math.max(...vals)||1;
        return `<div class="la-pr-row"><span class="la-pr-lbl">${lbl}</span>
          ${mp?`<span class="la-pr-nm clickable-player" title="${escAttr(mp.name)}" onclick="${pcardOnclick(mp.id||mp.name,mp.pos,mp.team||'')}">${escHtml(abbrevName(mp.name))}</span>`:`<span class="la-pr-nm la-pr-empty">\u2014</span>`}
          <div class="la-pr-track"><div class="la-pr-bar ${laQuartile(rank,n)}" style="width:${Math.max(4,100*mineV/mx).toFixed(0)}%"></div></div>
          <span class="la-pr-rank">${ordinal(rank)}</span></div>`; }).join('')}
    </div>`;
  // Starting-lineup chart: my starters as columns, height = my slot value vs league max.
  const lineup=`
    <div class="la-my-card la-my-wide"><div class="la-my-title">Starting Lineup</div>
      <div class="la-lu">
      ${slotLabels.map((lbl,i)=>{ const f=mineEng.starters[i]; const p=f&&f.player;
        const vals=slotVals[i]; const mx=Math.max(...vals)||1;
        const v=p?p._v:0; const rank=laRankOf(v,vals);
        // Height encodes the league RANK at this slot (1st = full, last = stub) — a #1 WR2
        // reads tall even in a league where WR2 values are globally modest.
        const h=Math.max(12, 100*(eng.length-rank+1)/eng.length);
        return `<div class="la-lu-col">
          <span class="la-lu-rk">#${rank}</span>
          <div class="la-lu-bar ${laQuartile(rank,eng.length)}" style="height:${h.toFixed(0)}%"></div>
          ${p?`<span class="clickable-player" onclick="${pcardOnclick(p.id||p.name,p.pos,p.team||'')}">${laPlayerImg(p,'la-lu-hs')}</span>`
             :`<span class="la-lu-hs la-lu-empty">\u2014</span>`}
           <span class="la-lu-lbl" title="${escAttr(p?p.name:'empty')}">${escHtml(lbl)}</span></div>`; }).join('')}
      </div></div>`;
  // Radar: starters vs bench strength per position, scaled to league max per axis. FLEX is
  // its own axis when the league starts flex slots: starters = who's actually IN the flex
  // slots; bench = flex-eligible reserves (best RB/WR/TE depth that could step into flex).
  const posAxes=POS.filter(p=>eng.some(e=>e.pos[p]>0));
  const hasFlex=eng.some(e=>e.flex>0);
  const axes=hasFlex ? [...posAxes,'FLEX'] : posAxes;
  const flexElig=(()=>{ const set=new Set();
    (s.rosterPositions||[]).forEach(sl=>{ (FLEX_ELIGIBLE[sl]||[]).forEach(pp=>set.add(pp)); });
    return set.size?set:new Set(['RB','WR','TE']); })();
  const maxPos={}; posAxes.forEach(p=>maxPos[p]=Math.max(...eng.map(e=>e.pos[p]))||1);
  if(hasFlex) maxPos.FLEX=Math.max(...eng.map(e=>e.flex))||1;
  const radarMeta=axes.map(p=>{
    const vals=p==='FLEX' ? eng.map(e=>e.flex) : eng.map(e=>e.pos[p]);
    const mineVal=p==='FLEX' ? mineEng.flex : mineEng.pos[p];
    const rank=laRankOf(mineVal, vals);
    const total=vals.length;
    return {
      label:p,
      rank,
      total,
      value:mineVal,
      body:'Your ' + p + (p==='FLEX' ? '' : ' starters') + ' strength ranks #' + rank + ' of ' + total + ' teams in this league.',
    };
  });
  const meAx=axes.map(p=>{
    if(p==='FLEX') return Math.min(1, mineEng.flex/maxPos.FLEX);
    const st=laTcAdjusted(mineEng.starters.filter(f=>f.player&&f.player.pos===p).map(f=>f.player._v));
    return Math.min(1, st/maxPos[p]); });
  const bnAx=axes.map(p=>{
    if(p==='FLEX'){ const bn=laTcAdjusted(mineEng.bench.filter(x=>flexElig.has(x.pos)).map(x=>x._v));
      return Math.min(1, bn/maxPos.FLEX); }
    const bn=laTcAdjusted(mineEng.bench.filter(x=>x.pos===p).map(x=>x._v));
    return Math.min(1, bn/maxPos[p]); });
  const radar='<div class="la-my-card"><div class="la-my-title">Position Strength <span class="la-rd-key"><i class="la-rd-k-me"></i>starters <i class="la-rd-k-bn"></i>bench</span></div>'
    + laRadarSVG(axes, meAx, bnAx, radarMeta)
    + laRadarDetailHTML(radarMeta)
    + '</div>';
  const summary='<div class="la-my-sum">'
    + laTeamIcon(mineEng.t,'la-tm-av')
    + '<div class="la-my-sum-body">'
    + '<div class="la-my-sum-head">' + escHtml(mineEng.t.teamName) + ' \u00b7 <span class="la-traj ' + myTraj.cls + '">' + escHtml(myTraj.title) + '</span></div>'
    + '<div class="la-my-sum-line">'
    + (laIsRedraft()
      ? ('#' + myTraj.rank + ' by projected starters '
        + ' \u00b7 lineup <b>' + Math.round(100*myTraj.now) + '%</b> of league best '
        + ' \u00b7 roster depth <b>' + Math.round(100*myTraj.fut) + '%</b>')
      : ('#' + myTraj.rank + ' in dynasty capital' + (myTraj.coreAge ? (' \u00b7 core age <b>' + myTraj.coreAge.toFixed(1) + '</b>') : '')
        + ' \u00b7 <b>' + Math.round(100*myTraj.youth) + '%</b> of value age \u226425'
        + ' \u00b7 <b class="' + (myTraj.cliffShare>=LA_TRAJ_CLIFFSHARE ? 'la-cliff-hot' : '') + '">' + Math.round(100*myTraj.cliffShare) + '%</b> on the age-cliff'
        + (myTraj.defiers ? (' (' + myTraj.defiers + ' defier' + (myTraj.defiers>1 ? 's' : '') + ' \ud83d\udee1)') : '')
        + ' \u00b7 pick chest <b>' + Math.round(100*myTraj.pickStr) + '%</b> of league best'))
    + '</div>'
    + '<div class="la-my-sum-adv">' + escHtml(myTraj.advice) + '</div>'
    + '</div></div>';
  // The overview cards (99g-la-myteam-cards.js) share one rank table, computed here once.
  // Positional + Starter Rankings stack in one column cell so they match Power Rankings'
  // height; the rest pack as a masonry (CSS columns), and the wide lineup chart follows.
  const pr=(typeof laPosRankTable==='function')?laPosRankTable(eng):null;
  const card=(fn,...args)=>(pr && typeof fn==='function')?(fn(...args)||''):'';
  const thisWeek=card(typeof laThisWeekStripHTML==='function'?laThisWeekStripHTML:null, s, mineEng);
  const cards = '<div class="la-my-stack">' + posTbl + slotTbl + '</div>'
    + card(typeof laUpgradePathHTML==='function'?laUpgradePathHTML:null, s, eng, mineEng, slotLabels, slotVals, lens, pr)
    + card(typeof laTradeFitHTML==='function'?laTradeFitHTML:null, s, eng, mineEng, pr)
    + card(typeof laHeatGridHTML==='function'?laHeatGridHTML:null, s, eng, mineEng, pr)
    + radar
    + card(typeof laByeExposureHTML==='function'?laByeExposureHTML:null, s, mineEng, slotLabels)
    + card(typeof laAgeTimelineHTML==='function'?laAgeTimelineHTML:null, s, mineEng)
    + card(typeof laRosterConstructionHTML==='function'?laRosterConstructionHTML:null, s, eng, mineEng);
  return switcher + controls + summary + thisWeek
    + '<div class="la-my-grid">' + powerTbl + cards + '</div>'
    + lineup
    + '<div class="la-note la-note-min">' + ((typeof tcInfoBtn==='function')?tcInfoBtn(lens==='value'?'lamyvalue':'lamyproj','How the power score works'):'') + '</div>';
}

if(typeof TC_INFO_BOOK!=='undefined'){
  TC_INFO_BOOK.lacmpvalue={title:'Dynasty strength (TOTAL)', body:`
    Consolidation-adjusted FantasyPros values: stars count full, depth decays at 75/55/40/30/25%,
    dynasty-ECR tier 1 gets a \u00d71.15 boost. TOTAL is the same power score as the My Team page:
    starters + 35% bench (+ 50% picks when picks are synced). Click any column to sort.`};
  TC_INFO_BOOK.lacmpproj={title:'Projected points (TOTAL)', body:`
    Your projection engine, scoring each team's best legal starting lineup under this league's
    roster slots. TOTAL matches the My Team redraft power score. Click any column to sort.`};
  TC_INFO_BOOK.lafa={title:'Best available', body:`
    Free agents = the FantasyPros value chart minus every rostered player in the snapshot.
    <b>PROJ</b> is your projection engine under current scoring \u2014 a high PROJ on a cheap value
    is the classic dynasty waiver add.`};
  TC_INFO_BOOK.latrade={title:'Trade verdicts', body:`
    Consolidation-adjusted values: extra assets on a side count at 75/55/40/30/25%, and the side
    holding the single best player gets a premium worth 55% of the best-asset gap \u2014 a stack of
    depth can't buy a stud, but star + real piece can. Fair = within \u00b1max(4, 5%).
    Under the verdict, the same deal is judged from each chair: a rebuild prices picks and youth
    up and the age cliff down, a contender the reverse. A deal both sides come out ahead on in
    their own chair is one someone might actually make.`};
  TC_INFO_BOOK.lamyvalue={title:'Dynasty power score', body:`
    Tier-boosted FantasyPros values (T1 \u00d71.15), consolidation-adjusted \u2014 stars carry, depth
    decays. Power score = starters + 35% bench (+ 50% picks when synced), league best = 100.`};
  TC_INFO_BOOK.lamyproj={title:'Redraft power score', body:`
    This season's projected points from your own projection engine under this league's scoring.
    Picks are excluded \u2014 they don't score.`};
}

// ── Standings fields for the snapshot ─────────────────────────────────────────
// Sleeper keeps points as an integer plus a two-digit decimal field; the playoff format
// lives in league.settings (division names in league.metadata).
function _laPts(settings, key){
  if(!settings || settings[key]==null) return null;
  const whole=Number(settings[key])||0, dec=Number(settings[key+'_decimal'])||0;
  return Math.round((whole + dec/100)*100)/100;
}
function _laPlayoffFormat(lg){
  const st=(lg&&lg.settings)||{}, md=(lg&&lg.metadata)||{};
  const divisions=Number(st.divisions)||0;
  const divNames={};
  for(let i=1;i<=divisions;i++){ divNames[i]=md['division_'+i]||('Division '+i); }
  return { teams:Number(st.playoff_teams)||0, weekStart:Number(st.playoff_week_start)||0,
           divisions, divNames, seedType:Number(st.playoff_seed_type)||0, type:Number(st.playoff_type)||0,
           roundType:Number(st.playoff_round_type)||0,
           median:Number(st.league_average_match)===1 };   // each week also counts a game against the league median
}
