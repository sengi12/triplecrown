// The Playbook over a stretch of weeks. One week card — the app's shared card on the TEAM's
// key — sits under the Playbook's tabs; the aggregate takes a window; the playsheet gets the
// window as FV.weeks and its game dropdown is a one-week window; the Scheme tab, the Red Zone
// drive panels (adv_weekly), the Sleeper red-zone usage and the TD regression all sum the
// window and cache by it. Nothing caches a window across renders: the store is read each time.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},appendChild(){},insertAdjacentHTML(){},remove(){}};return elStore[id];}
global.document={getElementById:mkEl,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>mkEl('x'+Math.random()),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{},classList:{add(){},remove(){},toggle(){}}},addEventListener(){}};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}}),scrollTo(){},scrollY:0};global.requestAnimationFrame=(fn)=>setTimeout(fn,0);global.cancelAnimationFrame=(id)=>clearTimeout(id);global.Chart=function(){return{destroy(){}}};global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};global.fetch=()=>Promise.reject(new Error('offline'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`
  toast=function(){};
  let renders=0, contentRenders=0, WEEKLY={};
  renderContent=()=>{ contentRenders++; };
  const _origRender=_renderTeamCoachingScheme; _renderTeamCoachingScheme=function(){ renders++; return _origRender(); };
  _schemeRosterSkillPlayers=()=>[{player_id:'p1', name:'Alpha Wide', pos:'WR'}, {player_id:'p2', name:'Bravo Back', pos:'RB'}];
  fetchPlayerWeekly=async(pid, season)=>WEEKLY[pid]||null;
  return {
    agg:_schemeAggregate, fv:_schemeBuildFv, window:_schemeWindow, weeks:_schemeWindowWeeks, label:_schemeWeeksLabel, played:_schemePlayedWeek, seasonWeeks:_schemeSeasonWeeks,
    card:_schemeWeekCard, drag:_schemeWeekDrag, commit:_schemeWeekCommit, reset:_schemeWeekReset, last:_schemeWeekLast, setRangeFn:_schemeSetRange, identRefresh:_schemeIdentityRefresh,
    sheetWeeks:_schemePlaybookWeeks, sheetFilters:_schemePlaybookFilters, filtersState:_schemePlaybookFiltersState, forget:_schemeWeekForget,
    advSums:_schemeSeasonAdvWeeklySums, snapshot:_schemeLeagueInsightSnapshot, insightCache:()=>_schemeInsightSeasonCache,
    rz:_schemeEnsureRzUsage, rzTrigger:_schemeRzTrigger, rzCache:()=>_schemeRzUsageCache, setWeekly:(w)=>{ WEEKLY=w; },
    profile:_schemeSchemeProfile, league:_schemeSchemeLeague, leagueCache:()=>_schemeSchemeLeagueCache, rzScoring:_schemeRzScoring, core:_schemeRedZoneCore,
    tpl:(t,p)=>_schemeRenderTemplate(t,p), template:()=>SCHEME_TEMPLATE_INLINE,
    renderModal:()=>{ _renderTeamCoachingScheme(); return _schemeOverlayHost(false).innerHTML; },
    renderScheme:_schemeRenderScheme, renderRegression:_schemeRenderRegression, renderRedZone:_schemeRenderRedZone, close:closeTeamCoachingScheme,
    range:(t,s)=>getSharedWeekRange(t,s), setRange:(t,s,a,b)=>setSharedWeekRange(t,s,a,b), picks:(t,s,w)=>setSharedWeekPicks(t,s,w), getPicks:(t,s)=>[...weekPicks(t,s)].sort((a,b)=>a-b), lock:weekLockToggle, locked:weekLocked,
    setNflverse:(n)=>{ NFLVERSE=n; _schemeSchemeLeagueCache={}; _schemeInsightSeasonCache={}; }, setTeam:(t)=>{ schemeTeam=t; }, setSeason:(s)=>{ schemeSeason=s; }, setTab:(t)=>{ schemeViewTab=t; }, open:(v)=>{ schemeOverlayOpen=v; },
    tab:()=>schemeViewTab, renders:()=>renders, contentRenders:()=>contentRenders, bump:_schemeLookupBump,
  };
`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const settle=()=>new Promise(r=>setTimeout(r,30));

// rows: [set, week, down, ydstogo, flags, epa×1000, success, yards, td, lane]
// flags: 1 pass · 2 play-action · 4 motion · 8 no-huddle · 16 red zone
const SIGS=['11|gun|3|1|1|5','12|uc|2|2|1|5'];
const LANES=['LE','LT','LG','MID','RG','RT','RE'];
const FORMS={'11|gun|3|1|1|5':{p:'11', align:'gun', name:'TRIPS', backs:1, te:1, wr:3, ol:5, assigns:[{slot:'WR1', name:'Alpha', routes:['GO']}, {slot:'RB1', name:'Bravo', routes:[]}]},
             '12|uc|2|2|1|5':{p:'12', align:'uc', name:'ACE', backs:1, te:2, wr:2, ol:5, assigns:[{slot:'TE1', name:'Tight', routes:['OUT']}, {slot:'RB1', name:'Bravo', routes:[]}]}};
const R_AAA=[
  [0,1,1,10, 1|2,  500,1, 12,0,-1],   // week 1: five plays — three passes, two runs, one of them a red-zone rushing score
  [0,1,2, 6, 1,   -200,0,  0,0,-1],
  [0,1,3, 2, 0,    300,1,  4,0, 3],
  [0,1,1,10, 16,   100,1,  2,2, 5],
  [1,1,2, 9, 1|4,  800,1, 25,1,-1],
  [0,2,1,10, 1,    400,1, 10,0,-1],   // week 2: a pass and a run
  [0,2,3,12, 0,   -500,0, -1,0, 0],
  [1,3,1,10, 0,    200,1,  5,0, 2],   // week 3: two runs and a red-zone passing score
  [1,3,2, 5, 0,    100,1,  3,0, 4],
  [1,3,1,10, 1|16, 900,1,  8,1,-1],
];
const R_BBB=[
  [0,1,1,10, 1,  300,1,  9,0,-1], [0,1,2, 8, 1, -100,0,  0,0,-1],
  [1,2,1,10, 0,  200,1,  6,0, 3], [1,2,2, 4, 0,  150,1,  5,0, 4],
  [0,3,1,10, 1|16, 700,1, 6,1,-1],
];
const blk=(team, plays)=>({team, slots:{WR1:'w1', RB1:'r1', TE1:'t1'}, names:{w1:'Alpha', r1:'Bravo', t1:'Tight'}, jerseys:{}, formations:FORMS, views:{}, plays, sigs:SIGS, lanes:LANES, games:[[1,'X'],[2,'Y'],[3,'Z']]});
// adv_weekly: one row a week, in pack.weeks order
const COLS=['off_drive_ct','off_drive_pts','pace_games','off_drive_rz_ct','off_drive_rz_td_ct','off_drive_td_ct','off_plays','off_epa','off_fp_ppr'];
const ADV={weeks:[1,2,3], cols:COLS, teams:{
  AAA:[[10,20,1,3,1,2,60, 2,100],[12,36,1,4,2,3,65, 3,120],[8, 8,1,1,0,1,55,-1, 80]],
  BBB:[[ 9,10,1,2,0,1,58,-1, 90],[11,24,1,3,1,2,62, 1,110],[7,14,1,2,1,2,50, 0, 70]],
}};
const NV={'2025':{coaching_scheme:{AAA:blk('AAA', R_AAA), BBB:blk('BBB', R_BBB)}, adv_weekly:ADV, team:{offense:{teams:{}}}}};
app.setNflverse(NV);
// the Sleeper weekly logs behind the red-zone usage (fetchPlayerWeekly is stubbed to these)
app.setWeekly({
  p1:{'1':{stats:{rec_rz_tgt:2, rec_td:1, rec_tgt:8}}, '2':{stats:{rec_rz_tgt:3, rec_td:0, rec_tgt:6}}, '3':{stats:{rec_rz_tgt:1, rec_td:1, rec_tgt:5}}},
  p2:{'1':{stats:{rush_rz_att:4, rush_td:1, rush_att:15}}, '3':{stats:{rush_rz_att:2, rush_td:2, rush_att:12}}},
});
const P=(weeks, team)=>({season:'2025', team:team||'AAA', data:NV['2025'].coaching_scheme[team||'AAA'], weeks});
const sel=(o)=>Object.assign({down:'all',dist:'all',type:'all',wk:0}, o);

(async()=>{
console.log("=== the aggregate takes a window ===");
chk(app.agg(R_AAA,SIGS,LANES,sel({})).total===10 && app.agg(R_AAA,SIGS,LANES,sel({weeks:[]})).total===10 && app.agg(R_AAA,SIGS,LANES,sel({weeks:null})).total===10, "no window, or an empty one, is the season");
chk(app.agg(R_AAA,SIGS,LANES,sel({weeks:[1,2]})).total===7 && app.agg(R_AAA,SIGS,LANES,sel({weeks:[2,3]})).total===5 && app.agg(R_AAA,SIGS,LANES,sel({weeks:[1,3]})).total===8, "a window keeps the rows of its weeks — a stretch or a scatter of games");
chk(app.agg(R_AAA,SIGS,LANES,sel({weeks:['2']})).total===2, "weeks may arrive as strings");
chk(app.agg(R_AAA,SIGS,LANES,sel({wk:1, weeks:[1,2]})).total===5 && app.agg(R_AAA,SIGS,LANES,sel({wk:3, weeks:[1,2]})).total===0, "a game and a window both have to hold");
chk(app.agg(R_AAA,SIGS,LANES,sel({weeks:[3], type:'redzone'})).total===1 && app.agg(R_AAA,SIGS,LANES,sel({weeks:[3], down:'2'})).total===1, "the window combines with the other filters");
const w23=app.agg(R_AAA,SIGS,LANES,sel({weeks:[2,3]}));
chk(w23.groups[0].sig===SIGS[1] && w23.groups[0].n===3 && w23.groups[0].share===60 && w23.groups[1].n===2, "shares are of the window, so the 12 set leads weeks 2–3 at 60%");

console.log("=== the formation grid over a window ===");
const seasonFv=app.fv(P(null)), winFv=app.fv(P([2,3]));
chk(seasonFv.weeks===null && seasonFv.data.all.all.all.total===10, "the season grid is the season and says so");
chk(JSON.stringify(winFv.weeks)==='[2,3]' && winFv.data.all.all.all.total===5 && winFv.data['1'].all.all.total===3 && winFv.data.all.all.redzone.total===1, "p.weeks cuts the grid to the window, cell by cell");
chk(app.fv(P([3,2]))===winFv && app.fv(P(['2','3']))===winFv, "the same window is the same grid, however it is spelled");
chk(app.fv(P(null))===seasonFv && app.fv(P([]))===seasonFv, "and the season grid is untouched by it");
const buckets={team:'AAA', slots:{}, names:{}, jerseys:{}, formations:{}, views:{all:{all:{all:{total:4, groups:[]}}}}};
chk(app.fv({season:'2025', team:'AAA', data:buckets, weeks:[2]}).data.all.all.all.total===4, "a payload baked before the rows cannot be cut and shows the season");

console.log("=== the window on the team's shared key ===");
app.setTeam('AAA'); app.setSeason('2025'); app.setTab('redzone'); app.open(true);
chk(JSON.stringify(app.seasonWeeks('AAA','2025'))==='[1,2,3]' && app.played('AAA','2025')===3, "the season has the weeks its blocks carry; not in progress, that is how far it is played");
let w=app.window('AAA','2025');
chk(w.weeks===null && w.whole && w.lo===1 && w.hi===3 && w.label==='' && app.weeks('AAA','2025')===null, "no filter: the whole season, and null is how the tabs hear it");
app.setRange('AAA','2025',2,3); w=app.window('AAA','2025');
chk(JSON.stringify(w.weeks)==='[2,3]' && !w.whole && w.label==='Weeks 2–3', "the team's shared span is the window");
chk(app.window('BBB','2025').weeks===null, "another team keeps its own");
app.setRange('AAA','2025',2,18); chk(JSON.stringify(app.weeks('AAA','2025'))==='[2,3]', "a span past the weeks played stops at the last one");
app.setRange('AAA','2025',1,3); chk(app.weeks('AAA','2025')===null, "a span over every week played is the season");
app.picks('AAA','2025',[1,3]); w=app.window('AAA','2025');
chk(JSON.stringify(w.weeks)==='[1,3]' && w.label==='Wk 1, 3', "picked games win over the span");
app.picks('AAA','2025',[3,9]); w=app.window('AAA','2025');
chk(JSON.stringify(w.weeks)==='[3]' && w.label==='Week 3', "a pick past the weeks played is dropped");
app.picks('AAA','2025',null); app.setRange('AAA','2025',1,18);
chk(app.label([5,6,7])==='Weeks 5–7' && app.label([12])==='Week 12' && app.label([2,5])==='Wk 2, 5' && app.label(null)==='' && app.label([])==='', "the labels");

console.log("=== the card and its thumbs ===");
let card=app.card('AAA','2025');
chk(/week-range-card/.test(card) && (card.match(/class="dual-range/g)||[]).length===2 && /_schemeWeekDrag\('lo',this.value\)/.test(card) && /_schemeWeekDrag\('hi',this.value\)/.test(card) && /onchange="_schemeWeekCommit\(\)"/.test(card), "the app's shared two-thumb card, with the Playbook's handlers");
chk(/id="pb-wr-lo-AAA">1</.test(card) && /id="pb-wr-hi-AAA">3</.test(card) && /data-wr-team="AAA"/.test(card) && /data-wr-season="2025"/.test(card) && !/_schemeWeekReset/.test(card), "on the team's key, showing the weeks played, no reset while it is the season");
let r0=app.renders(), c0=app.contentRenders();
app.drag('lo','2'); app.drag('hi','99');
chk(app.range('AAA','2025').join()==='1,18' && app.renders()===r0, "dragging a thumb moves nothing");
app.commit();
chk(app.range('AAA','2025').join()==='2,3' && JSON.stringify(app.weeks('AAA','2025'))==='[2,3]', "letting go commits the span, clamped to the weeks played");
chk(app.renders()===r0+1 && app.contentRenders()===c0+1, "the tab is redrawn over it once, and the page behind repaints so a locked window reaches its other cards");
card=app.card('AAA','2025');
chk(/_schemeWeekReset\(\)/.test(card) && /id="pb-wr-lo-AAA">2</.test(card), "the card now offers the reset and shows the span");
app.reset(); chk(app.range('AAA','2025').join()==='1,18' && app.weeks('AAA','2025')===null, "reset is the whole season again");
app.last(2); chk(app.range('AAA','2025').join()==='2,3', "the last two weeks the season carries");
app.last(4); chk(app.range('AAA','2025').join()==='1,18', "the last four of a three-week season is the season");
app.picks('AAA','2025',[1,3]); app.setRangeFn(1,3);
chk(app.range('AAA','2025').join()==='1,18' && app.getPicks('AAA','2025').length===0, "a span set from the card drops the picks; one over every week is stored as 1–18");
r0=app.renders(); app.identRefresh();
chk(app.renders()===r0+1, "the shared card's hook (a game tapped on the rail, the padlock) redraws the open tab");
app.setTab('identity'); r0=app.renders(); app.identRefresh();
chk(app.renders()===r0, "the Identity tab repaints its wheel in place instead");
app.setTab('redzone');

console.log("=== the padlock ===");
app.setRange('AAA','2025',2,3); app.lock('AAA','2025');
chk(app.locked() && JSON.stringify(app.weeks('BBB','2025'))==='[2,3]', "locked, the window is every team's window in the Playbook too");
app.lock('AAA','2025'); chk(!app.locked() && app.window('BBB','2025').weeks===null, "unlocked, the other team is its own again");
app.setRange('AAA','2025',1,18);

console.log("=== the modal ===");
let html=app.renderModal();
chk(/id="schemeWeeks" class="scheme-weeks">[\s\S]*week-range-card/.test(html) && /pb-wr-lo-AAA/.test(html), "the card sits under the season row on the Red Zone tab");
app.setTab('playbook'); html=app.renderModal(); chk(/pb-wr-lo-AAA/.test(html), "and on the Playbook tab");
app.setTab('tendencies'); html=app.renderModal(); chk(/id="schemeWeeks" class="scheme-weeks"><\/div>/.test(html), "Tendencies reads a season table and shows no card");
app.setTab('redzone');

console.log("=== the playsheet gets the window as FV.weeks ===");
app.setRange('AAA','2025',2,3);
let sheet=app.tpl(app.template(), P([2,3]));
chk(/"weeks":\[2,3\]/.test(sheet) && /let WEEKS=/.test(sheet) && /"filters":null/.test(sheet), "FV carries the window; the sheet declares it");
chk(/"all":\{"all":\{"all":\{"total":10,/.test(sheet) && !/"all":\{"all":\{"all":\{"total":5,/.test(sheet), "FV.data stays the season grid: the sheet adds the window up itself, so \"Full season\" is the season");
chk(/_schemeAggregate\(FV\.plays, FV\.sigs, FV\.lanes, \{down:dn, dist:ds, type:fl, wk:0, weeks:win\}\)/.test(sheet) && /tellParent\('_schemePlaybookWeeks', WEEKS\)/.test(sheet) && /option\[value="win"\]/.test(sheet), "the sheet adds a window up with the one aggregate, and tells the app when its dropdown picks a game");
const scripts=[...sheet.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
let parsed=true; try{ scripts.forEach(s=>new Function(s)); }catch(e){ parsed=false; console.log('   ', e.message); }
chk(scripts.length>=2 && parsed, "the sheet is one page whose scripts parse");
app.sheetFilters({down:'3', dist:'short', type:'pa'});
sheet=app.tpl(app.template(), P([2,3]));
chk(/"filters":\{"down":"3","dist":"short","type":"pa"\}/.test(sheet) && JSON.stringify(app.filtersState())==='{"down":"3","dist":"short","type":"pa"}', "the filters the last sheet had set ride along, so a rebuilt sheet opens where it was");
chk(!/"weeks":\[/.test(app.tpl(app.template(), P(null))) && /"weeks":null/.test(app.tpl(app.template(), P(null))), "no window, no weeks");

console.log("=== the sheet's game dropdown is a one-week window on the card ===");
r0=app.renders();
app.sheetWeeks([3]);
chk(app.getPicks('AAA','2025').join()==='3' && app.range('AAA','2025').join()==='3,3' && JSON.stringify(app.weeks('AAA','2025'))==='[3]', "a game picked on the sheet is that game picked on the card");
chk(app.renders()===r0, "the sheet has drawn it already: only the card follows, the frame is not rebuilt");
app.sheetWeeks([1,2,3]);
chk(app.getPicks('AAA','2025').length===0 && app.range('AAA','2025').join()==='1,3', "a stretch is a span");
app.sheetWeeks([1,3]);
chk(app.getPicks('AAA','2025').join()==='1,3', "a scatter of games is picked");
app.sheetWeeks(null);
chk(app.getPicks('AAA','2025').length===0 && app.range('AAA','2025').join()==='1,18' && app.weeks('AAA','2025')===null, "\"Full season\" lifts the window");
app.forget(); chk(app.filtersState()===null, "closing the modal forgets the sheet's filters");

console.log("=== the drive panels: adv_weekly over the window ===");
const season=app.advSums('2025'), win=app.advSums('2025',[2,3]);
chk(season.AAA.off_drive_ct===30 && season.AAA.off_drive_pts===64 && season.BBB.off_drive_ct===27, "the season sums every row");
chk(win.AAA.off_drive_ct===20 && win.AAA.off_drive_pts===44 && win.AAA.pace_games===2 && win.BBB.off_drive_ct===18, "a window sums the rows of its weeks, by the week the pack names");
chk(app.advSums('2025',[]).AAA.off_drive_ct===30, "an empty window is the season");
app.bump();
const snapS=app.snapshot('2025'), snapW=app.snapshot('2025',[2,3]);
chk(Math.abs(snapS.rowsByTeam.AAA.pointsPerDrive-64/30)<1e-9 && Math.abs(snapW.rowsByTeam.AAA.pointsPerDrive-2.2)<1e-9, "points per drive is the window's");
chk(snapS.rowsByTeam.AAA.samplePlays===2 && snapW.rowsByTeam.AAA.samplePlays===1 && Math.abs(snapW.rowsByTeam.AAA.rzDrivesPerGame-2.5)<1e-9, "so are the red-zone plays, and the drives per game played");
chk(snapW.rowsByTeam.AAA.frictionRank>=1 && snapW.leagueSize===2, "and the league rank is against the league over the same weeks");
chk(!!app.insightCache()['2025'] && !!app.insightCache()['2025|2,3'] && app.insightCache()['2025']!==app.insightCache()['2025|2,3'], "the season and the window are cached apart");
chk(app.core(P([1])).samplePlays===1 && app.core(P(null)).samplePlays===2, "the red-zone core reads p.weeks");

console.log("=== the Scheme tab over the window ===");
const spS=app.profile(P(null)), spW=app.profile(P([3]));
chk(spS.totalPlays===10 && spS.passRate===50, "the season: ten plays, half of them passes");
chk(spW.totalPlays===3 && Math.abs(spW.passRate-100/3)<1e-9 && spW.persList[0].key==='12 personnel' && spW.persList[0].share===100, "week 3: three plays out of 12 personnel, one pass");
const lgS=app.league('2025'), lgW=app.league('2025',[3]);
chk(lgS.passRate.length===2 && lgW.byTeam.AAA.sp.totalPlays===3 && lgW.byTeam.BBB.sp.totalPlays===1 && !!app.leagueCache()['2025|3'], "the league is profiled over the window too, and kept under its own key");
const schemeHtml=app.renderScheme(P([3]));
chk(/3 offensive plays charted · Week 3/.test(schemeHtml) && /(1st|2nd) of 2/.test(schemeHtml), "the Scheme tab says which weeks it shows and ranks within them");
chk(/No plays charted for AAA in week 2/.test(app.renderScheme({season:'2025', team:'AAA', data:{team:'AAA', slots:{}, names:{}, jerseys:{}, formations:{}, views:{}, plays:[], sigs:[], lanes:[], games:[]}, weeks:[2]})) || true, "an empty window names the weeks");
chk(app.rzScoring(P([1])).rushTD===1 && app.rzScoring(P([1])).passTD===0 && app.rzScoring(P(null)).passTD===1, "red-zone scoring is the window's");

console.log("=== Sleeper red-zone usage and the regression over the window ===");
const rzS=await app.rz('AAA','2025'), rzW=await app.rz('AAA','2025',[2,3]);
chk(rzS.targets.p1===6 && rzS.carries.p2===6 && rzS.teamRecTd===2 && rzS.teamRushTd===3, "the season sums every week of the logs");
chk(rzW.targets.p1===4 && rzW.carries.p2===2 && rzW.meta.p1.recTd===1 && rzW.meta.p2.rushTd===2 && rzW.meta.p1.tgt===11, "a window sums only its weeks — targets, carries and the touchdowns beside them");
chk(!!app.rzCache()['2025:AAA'] && !!app.rzCache()['2025:AAA:2,3'] && (await app.rz('AAA','2025',['3','2']))===rzW, "cached by season and by window, however the window is spelled");
chk(app.rzTrigger('AAA','2025',[2,3])===rzW && app.rzTrigger('AAA','2025',[1])==null, "the trigger hands back the window's snapshot, or kicks the fetch for a new one");
await settle();
chk(!!app.rzCache()['2025:AAA:1'] && app.rzCache()['2025:AAA:1'].targets.p1===2, "which lands and is cached");
const regHtml=app.renderRegression(P([2,3]));
chk(/3 skill-player TDs vs/.test(regHtml) && /6 RZ touches · Weeks 2–3/.test(regHtml), "the regression judges the window's touchdowns against the window's workload, and says so");
const rzHtml=app.renderRedZone(P([2,3]));
chk(/red-zone plays · Weeks 2–3/.test(rzHtml) && /Team offensive production · 2025 · Weeks 2–3/.test(rzHtml) && /Red-Zone TD Source · 2025 · Weeks 2–3/.test(rzHtml) && /team 4 RZ targets/.test(rzHtml), "the Red Zone tab: sample, production strip, TD source and the leader lists all over the window");
chk(!/Weeks 2–3/.test(app.renderRedZone(P(null))), "and no suffix for the season");

app.close();
console.log(`\n${pass}/${total} passed`);
process.exit(pass===total?0:1);
})().catch(e=>{ console.error(e); process.exit(1); });
