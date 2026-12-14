// DvP + Lineup Helper: fantasy-points-allowed built from raw sidecar components under the
// LEAGUE's scoring (memo keyed on it), rank direction, small-sample banner, and the lineup
// adjustment multipliers with their clamps and declared degradation.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',value:'',classList:{add(){},remove:()=>{}},children:[],appendChild(){},querySelectorAll:()=>[]};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}},addEventListener(){},visibilityState:'visible'};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){}};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs');
const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return {
  dvpWeeks:laDvpWeeks, dvpLast:laDvpLast, dvpLastOn:laDvpLastIsOn, dvpReset:laDvpWeekReset, dvpDrag:laDvpWeekDrag, dvpCommit:laDvpWeekCommit, dvpView:laDvpView, dvpCard:laDvpWeekCardHTML, dvpState:()=>laState,
  TC_SEASON, NFL_LOGO, laDvpTable, laDvpView, laDvpPoolView, laAdjWeekProj, laLineupView, laState,
  laWeekPickupsHTML, laBestAvailView, pcardAppendFutureWeeks,
  setBPL:(f)=>{buildPlayerList=f;}, setProjMap:(f)=>{laProjMap=f;},
  setSeasonStarted:(f)=>{hasSeasonStarted=f;}, setIsRedraft:(f)=>{laIsRedraft=f;},
  setInseason:(x)=>{TC_INSEASON=x;}, setSnapshot:(s)=>{leagueSnapshot=s;}, setPhaseVar:(p)=>{currentPhase=p;},
  setSleeperFetch:(f)=>{sleeperFetch=f;},
  setPaceForPlayer:(f)=>{paceForPlayer=f;},
  laInSeasonBlend, setWeekProj:(wk,rows)=>{ const d=_laWpEntry(wk); d.rows=rows; d.at=Date.now(); d.fails=9; }, laWeekProjKdefRows, laWeekProjPts, laProjMap,
  setPlayers:(p)=>{ sleeperPlayers=Object.assign({}, (typeof sleeperPlayers!=='undefined'&&sleeperPlayers)||{}, p); },
  scoring:scoringSettings };`)();

let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};

app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=3;
app.setPhaseVar('League');
app.setSleeperFetch(async()=>{ throw new Error('no net'); });

// DVP fixture: cols must match src/nflverse/inseason.py DVP_COLS. Team AAA is stingy vs WR,
// team BBB generous (double the yardage/receptions).
const COLS=["tgt","rec","rec_yd","rec_td","carry","rush_yd","rush_td","pass_att","pass_yd","pass_td","pass_int"];
const wr=(t,r,y,td)=>{ const a=new Array(COLS.length).fill(0); a[0]=t; a[1]=r; a[2]=y; a[3]=td; return a; };
app.setInseason({v:1, season:2026, weeks:[1,2], asof:'x',
  schedule:{MIA:{'3':'AAA'}, BUF:{'3':'BBB'}, CCC:{'1':'MIA','2':'BUF'}},
  def_vs_pos:{cols:COLS, teams:{
    AAA:{WR:{'1':wr(20,12,110,0),'2':wr(18,10,95,1)},  QB:{'1':new Array(COLS.length).fill(0)}, RB:{}, TE:{}},
    BBB:{WR:{'1':wr(30,24,230,2),'2':wr(28,22,210,2)}, QB:{'1':new Array(COLS.length).fill(0)}, RB:{}, TE:{}},
    CCC:{WR:{'1':wr(30,24,230,2)}, QB:{}, RB:{}, TE:{}},   // one big week, then a shutout
  }}});

console.log('=== team logos: baked-in, never a mobile fetch stampede ===');
chk(String(app.NFL_LOGO('DET')).startsWith('data:image/webp'), 'a real team logo is a baked data URI — zero network');
chk(String(app.NFL_LOGO('ZZZ')).startsWith('https://'), 'an unknown code still falls back to the CDN');
chk(['ARI','BUF','KC','LA','WAS','JAX'].every(c=>String(app.NFL_LOGO(c)).length<9000), 'every baked logo stays tiny');

console.log('=== DvP table ===');
const t=app.laDvpTable();
chk(!!t,'table builds from the sidecar');
chk(t.ranks.BBB.WR===1 && t.ranks.CCC.WR===2 && t.ranks.AAA.WR===3,'MOST points allowed = rank 1 (easiest matchup first — the fantasy read)');
chk(t.teams.BBB.WR.fppg > t.teams.AAA.WR.fppg,'generous defense allows more fppg');
// CCC allowed BBB's week-1 line, then shut WRs out in week 2. The divisor must be games
// PLAYED (2, schedule-derived), not weeks-with-rows (1) — under the old math the shutout
// made CCC read MORE generous than BBB (fppg = the one big week undivided).
chk(t.teams.CCC.WR.games===2,'shutout week still counts as a game played');
chk(t.teams.CCC.WR.fppg < t.teams.BBB.WR.fppg,'positional shutout lowers fppg (was: inflated past BBB)');
const before=t.teams.BBB.WR.fppg;
const oldRec=app.scoring.receptions; app.scoring.receptions=oldRec+1;   // league-scoring aware
const t2=app.laDvpTable();
chk(t2.teams.BBB.WR.fppg>before,'fppg respects the league scoring (memo re-keys on it)');
app.scoring.receptions=oldRec;

console.log('=== DvP view ===');
const dvpHtml=app.laDvpView({});
chk(dvpHtml.includes('small sample'),'small-sample banner through week 4');
chk(dvpHtml.includes('la-dvp-table'),'table renders');

console.log('=== Players lens: the pool ranked for THIS week ===');
{
  const P=(id,name,pos,team,fpts)=>({player_id:id,name,pos,team,fpts});
  app.setBPL(()=>[
    P('w1','Easy Street','WR','BUF',180),     // faces BBB (rank 1, most generous)
    P('w2','Hard Knocks','WR','MIA',180),     // faces AAA (rank 3, stingy)
    P('w3','Bye Guy','WR','CCC',200),         // CCC has no week-3 game → bye
    P('w4','Fringe Fellow','WR','BUF',20),    // irrelevant, filtered
  ]);
  app.setProjMap(()=>new Map([['easy street|WR',180],['hard knocks|WR',180],['bye guy|WR',200],['fringe fellow|WR',20]]));
  app.laState.dvpMode='pool'; app.laState.dvpPos='WR';
  const html=app.laDvpView({});
  chk(html.includes('la-pool-table') && /Defenses/.test(html) && /Players/.test(html), 'the lens renders with the mode toggle');
  const iEasy=html.indexOf('Easy Street'), iHard=html.indexOf('Hard Knocks');
  chk(iEasy>=0 && iHard>iEasy, 'identical players sort by matchup — the soft draw leads');
  chk(/vs BBB.*#1/s.test(html), 'the opponent cell carries the easiest-first rank');
  chk(/BYE/.test(html), 'a bye player shows BYE, projection zeroed');
  chk(!html.includes('Fringe Fellow'), 'sub-relevant players stay off the board');
  chk(/allowed/.test(html), 'the defense\u2019s allowed fppg is shown for the matchup');
  // league synced → mine starred, rostered greyed
  app.setSnapshot({myUserId:'u1', teamList:[
    {ownerId:'u1', players:[{name:'Easy Street'}]},
    {ownerId:'u2', players:[{name:'Hard Knocks'}]}]});
  const html2=app.laDvpView({});
  chk(/★ Easy Street/.test(html2), 'your player wears the star');
  chk(/la-pool-taken/.test(html2) && /rostered/.test(html2), 'someone else\u2019s player greys out as rostered');
  chk(/la-pool-opp la-q1/.test(html2) && /la-pool-bar la-q1/.test(html2),
      'the matchup cell wears the quartile color AND a filled bar, like the Defenses table');
  chk(/sleepercdn\.com\/content\/nfl\/players\/w1\.jpg/.test(html2), 'headshots ride the row');
  chk(/Available/.test(html2), 'a synced league offers the Available filter');
  app.laState.dvpAvail=true;
  const html3=app.laDvpView({});
  chk(!/Easy Street/.test(html3) && !/Hard Knocks/.test(html3), 'Available hides every rostered player — yours included');
  chk(/Bye Guy/.test(html3), 'the unrostered pool remains');
  app.laState.dvpAvail=false;
  app.setSnapshot(null);
console.log('=== the Players lens sorts by matchup, adjustment or projection ===');
app.laState.dvpMode='pool'; app.laState.dvpPos='ALL'; app.laState.dvpPoolSort=null;
const poolDefault=app.laDvpView({});
chk(/laSetDvpPoolSort\('matchup'\)/.test(poolDefault) && /laSetDvpPoolSort\('proj'\)/.test(poolDefault) && /la-pool-th active[^>]*>PROJ WK ▼/.test(poolDefault), 'three sortable headers, projection active by default');
const allowedSeq=(html)=>[...html.matchAll(/(\d+\.\d) allowed/g)].map(m=>+m[1]);
app.laState.dvpPoolSort={col:'matchup',dir:-1};
const byMatch=allowedSeq(app.laDvpView({}));
chk(byMatch.length>=2 && byMatch.every((v,i)=>!i || byMatch[i-1]>=v), 'sorted by matchup: the most generous defence first');
app.laState.dvpPoolSort={col:'matchup',dir:1};
const byMatchUp=allowedSeq(app.laDvpView({}));
chk(byMatchUp.length>=2 && byMatchUp.every((v,i)=>!i || byMatchUp[i-1]<=v), 'flipped: the stingiest first');
app.laState.dvpPoolSort=null;
console.log('=== Sleeper\'s weekly line: 60% of the number, the whole number when he is not playing, K and D/ST outright ===');
app.TC_SEASON.week=3;
app.setBPL(()=>[{player_id:'w1',name:'Easy Street',pos:'WR',team:'BUF',fpts:180},{player_id:'w2',name:'Hard Knocks',pos:'WR',team:'MIA',fpts:180}]);
app.setProjMap(()=>new Map([['easy street|WR',180],['hard knocks|WR',180]]));
app.setSnapshot(null); app.laState.dvpMode='pool'; app.laState.dvpPos='ALL'; app.laState.dvpPoolSort=null; app.laState.dvpAvail=false;
const t3=app.laDvpTable(), pm3=app.laProjMap?app.laProjMap():new Map([['easy street|WR',180],['hard knocks|WR',180]]);
const ours=app.laAdjWeekProj({id:'w1',name:'Easy Street',pos:'WR',team:'BUF'}, 3, pm3, t3);
app.setWeekProj(3, { w1:{stats:{pts_half_ppr:20, pts_ppr:24, pts_std:16}, opp:'BBB', pos:'WR'}, w2:{stats:{pts_half_ppr:0.5}, opp:'AAA', pos:'WR'},
  BUF:{stats:{sack:3, int:1, pts_allow_7_13:1, pts_half_ppr:9}, opp:'MIA', pos:'DEF'}, '7777':{stats:{fgm:2, xpm:3, pts_half_ppr:9}, opp:'NYJ', pos:'K'} });
const blend=app.laAdjWeekProj({id:'w1',name:'Easy Street',pos:'WR',team:'BUF'}, 3, pm3, t3);
chk(Math.abs(blend.adj-(0.4*ours.adj+0.6*20))<1e-6 && blend.slp===20 && blend.src==='blend', `Easy Street: 40% ours (${ours.adj.toFixed(1)}) + 60% Sleeper (20) = ${blend.adj.toFixed(1)}`);
const gated=app.laAdjWeekProj({id:'w2',name:'Hard Knocks',pos:'WR',team:'MIA'}, 3, pm3, t3);
chk(gated.adj===0.5 && gated.src==='sleeper-gate', 'Hard Knocks: Sleeper has him at 0.5 while we projected a starter\'s day — their call stands');
app.setSnapshot({provider:'sleeper', leagueId:'L7', season:'2026', myUserId:'u1', teamList:[{rosterId:1, ownerId:'u1', players:[]}], scoringRaw:{sack:1, int:2, pts_allow_7_13:4, fgm:3, xpm:1}});
const dst=app.laAdjWeekProj({id:'BUF',name:'Buffalo Bills D/ST',pos:'DEF',team:'BUF'}, 3, pm3, t3);
chk(dst.adj===9 && dst.src==='sleeper' && dst.opp==='MIA', 'a defense takes Sleeper\'s line under the league\'s own table: 3 sacks + 1 INT + 7-13 allowed = 9, opponent from the feed');
app.setPlayers({'7777':{name:'Leg Kicker',pos:'K',team:'LAC'}});
const kd=app.laWeekProjKdefRows(3);
chk(kd.some(r=>r.pos==='DEF' && r.player_id==='BUF' && /D\/ST/.test(r.name)) && kd.some(r=>r.pos==='K' && r.name==='Leg Kicker'), 'kickers and defenses become projection rows from the feed');
app.laState.dvpPos='DEF';
const poolDef=app.laDvpView({});
chk(/Buffalo Bills D\/ST|BUF D\/ST/.test(poolDef) && /Slpr/.test(poolDef) && /laSetDvpPos\('DEF'\)/.test(poolDef) && /laSetDvpPos\('K'\)/.test(poolDef), 'the Players lens lists defenses with Sleeper\'s number and offers K and DEF chips');
app.setSnapshot(null);
const noLg=app.laAdjWeekProj({id:'BUF',name:'Buffalo Bills D/ST',pos:'DEF',team:'BUF'}, 3, pm3, t3);
chk(noLg.adj===9 && noLg.src==='sleeper', 'without a synced league a defense reads Sleeper\'s half-PPR total');
app.laState.dvpPos='ALL'; app.laState.dvpPoolSort=null;
  app.laState.dvpMode='def'; app.laState.dvpPos='ALL';
  chk(app.laDvpView({}).includes('la-dvp-table'), 'toggling back restores the Defenses lens');
}

console.log('=== lineup adjustment ===');
const pm=new Map();
const norm=(n)=>n.toLowerCase();
// laAdjWeekProj keys pm by ecrNormName(name)+'|'+pos — use simple lowercase-safe names.
pm.set('gamma wideout|WR', 170);   // 10/wk
pm.set('epsilon wideout|WR', 170);
const dvp=app.laDvpTable();
const good=app.laAdjWeekProj({name:'Gamma Wideout',pos:'WR',team:'MIA',id:'p3'}, 3, pm, dvp);
chk(Math.abs(good.defMult-0.90)<1e-9,'stingiest opponent → 0.90 multiplier');
const bad=app.laAdjWeekProj({name:'Epsilon Wideout',pos:'WR',team:'BUF',id:'p5'}, 3, pm, dvp);
chk(Math.abs(bad.defMult-1.10)<1e-9,'most generous opponent → 1.10 multiplier');
const noDvp=app.laAdjWeekProj({name:'Gamma Wideout',pos:'WR',team:'MIA',id:'p3'}, 3, pm, null);
chk(noDvp.defMult===1,'no sidecar → matchup multiplier degrades to 1');
// The weekly number is OUR blend now: 55% season-projection rate + 45% season FPPG when no
// recent-form data is loaded (the sidecar here carries no player_weekly).
app.setPaceForPlayer(()=>({gp:5, base:100, act:100, pace17:300}));   // 20 FPPG to date
const blended=app.laAdjWeekProj({name:'Gamma Wideout',pos:'WR',team:'MIA',id:'p3'}, 3, pm, dvp);
chk(Math.abs(blended.adj-(0.35*10+0.65*20)*0.90)<1e-6,'weekly proj at five games = 35% yours + 65% season FPPG, × matchup');
app.setPaceForPlayer(()=>null);
const noPace=app.laAdjWeekProj({name:'Gamma Wideout',pos:'WR',team:'MIA',id:'p3'}, 3, pm, dvp);
chk(Math.abs(noPace.adj-10*0.90)<1e-6,'no live data → your projection rate alone, × matchup');

console.log('=== lineup view smoke ===');
app.setSnapshot({provider:'sleeper', leagueId:'L1', season:'2026', myUserId:'u1',
  rosterPositions:['QB','WR','WR','FLEX','BN'],
  teamList:[{rosterId:1, ownerId:'u1', teamName:'Me', players:[
    {id:'p1',name:'Alpha Quarterback',pos:'QB',team:'CIN'},
    {id:'p3',name:'Gamma Wideout',pos:'WR',team:'MIA'},
    {id:'p5',name:'Epsilon Wideout',pos:'WR',team:'BUF'},
    {id:'p2',name:'Beta Back',pos:'RB',team:'DET'}]}]});
const lh=app.laLineupView({provider:'sleeper', leagueId:'L1', season:'2026', myUserId:'u1',
  rosterPositions:['QB','WR','WR','FLEX','BN'],
  teamList:[{rosterId:1, ownerId:'u1', teamName:'Me', players:[
    {id:'p1',name:'Alpha Quarterback',pos:'QB',team:'CIN'},
    {id:'p3',name:'Gamma Wideout',pos:'WR',team:'MIA'},
    {id:'p5',name:'Epsilon Wideout',pos:'WR',team:'BUF'},
    {id:'p2',name:'Beta Back',pos:'RB',team:'DET'}]}]});
chk(lh.includes('OPTIMAL LINEUP'),'lineup helper renders');
chk(lh.includes('Gamma Wideout') && lh.includes('Beta Back'),'roster players placed into slots');
chk(lh.includes('matchup: opponent defense-vs-position'),'active adjustments footnoted');

console.log('=== waivers: the This-Week lens ===');
{
  // FA universe: one stud WR into the generous matchup, one afterthought, one QB,
  // plus the rostered names (which must be excluded, not re-listed).
  app.setBPL(()=>[
    {player_id:'f1', name:'Zeta Wideout',  pos:'WR', team:'BUF'},
    {player_id:'f2', name:'Eta Wideout',   pos:'WR', team:'MIA'},
    {player_id:'f3', name:'Theta Passer',  pos:'QB', team:'CIN'},
    {player_id:'p3', name:'Gamma Wideout', pos:'WR', team:'MIA'},   // rostered
  ]);
  // My own starters need projections too, or their floor is zero and every FA
  // "starts" — which is exactly what this test exists to catch.
  const pm=new Map([['zeta wideout|WR',180],['eta wideout|WR',34],
                    ['theta passer|QB',150],['gamma wideout|WR',170],
                    ['alpha quarterback|QB',300],['epsilon wideout|WR',150],
                    ['beta back|RB',140]]);
  app.setProjMap(()=>pm);
  app.setPaceForPlayer(()=>null);
  const snap={provider:'sleeper', leagueId:'L1', season:'2026', myUserId:'u1',
    rosterPositions:['QB','WR','WR','FLEX','BN'],
    teamList:[{rosterId:1, ownerId:'u1', teamName:'Me', players:[
      {id:'p1',name:'Alpha Quarterback',pos:'QB',team:'CIN'},
      {id:'p3',name:'Gamma Wideout',pos:'WR',team:'MIA'},
      {id:'p5',name:'Epsilon Wideout',pos:'WR',team:'BUF'},
      {id:'p2',name:'Beta Back',pos:'RB',team:'DET'}]}]};
  app.laState.baPos='ALL'; app.laState.baLens='week';
  const html=app.laWeekPickupsHTML(snap);
  chk(html.includes('WK PROJ'), 'the weekly table renders');
  const zi=html.indexOf('Zeta Wideout'), ei=html.indexOf('Eta Wideout');
  chk(zi>=0 && ei>=0, 'free agents are listed');
  chk(zi<ei, 'the better weekly projection ranks first');
  chk(html.indexOf('>Gamma Wideout<')<0, 'players rostered in the league are excluded');
  chk(html.includes('STARTS +'), 'a pickup who beats your weakest starter is flagged');
  // Eta (2 fppg) must not carry the flag — assert the flag count, not just presence.
  chk((html.match(/STARTS \+/g)||[]).length===1, 'and only the one who actually would');
  app.laState.baPos='QB';
  const qb=app.laWeekPickupsHTML(snap);
  chk(qb.includes('Theta Passer') && !qb.includes('Zeta Wideout'), 'the position filter holds');
  app.laState.baPos='ALL';
  // The lens toggle: in season the Waivers tab offers both lenses and routes.
  app.setSeasonStarted(()=>true);
  app.setIsRedraft(()=>true);
  const tab=app.laBestAvailView(snap);
  chk(tab.includes('Season value') && tab.includes('This week'), 'both lenses offered in season');
  chk(tab.includes('WK PROJ'), "and baLens='week' routes to the weekly table");
  app.laState.baLens='value';
}

console.log('=== player card: the live season lists what is coming ===');
{
  // Restore the sidecar the earlier block cleared.
  app.setInseason({v:1, season:2026, weeks:[1,2], asof:'x',
    schedule:{MIA:{'3':'AAA','5':'BUF'}},
    schedule_meta:{MIA:{'3':['AAA',1,'Sun','1:00 PM','d'],'5':['BUF',0,'Mon','8:15 PM','d']}},
    def_vs_pos:null});
  app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=3;
  const played=[{wk:1, opp:'CCC', isAway:false, gp:1, bye:false, dnp:false, stats:{gp:1},
                 team:'MIA', fpts:10, pprFpts:12, snp:80, rank:5},
                {wk:2, opp:'DDD', isAway:true, gp:1, bye:false, dnp:false, stats:{gp:1},
                 team:'MIA', fpts:8, pprFpts:9, snp:75, rank:9}];
  const rows=played.slice();
  app.pcardAppendFutureWeeks(rows, 'MIA');
  chk(rows.length===18, 'the log runs to week 18');
  const w3=rows.find(r=>r.wk===3), w4=rows.find(r=>r.wk===4), w5=rows.find(r=>r.wk===5);
  chk(w3 && w3.future && w3.opp==='AAA' && w3.isAway===false,
      'a scheduled future week carries its opponent and venue');
  chk(w5 && w5.future && w5.opp==='BUF' && w5.isAway===true, 'road games read as away');
  chk(w4 && !w4.future && w4.bye && !w4.opp, 'a week with no game is a BYE, not a blank');
  chk(rows.filter(r=>r.future).every(r=>r.gp===0 && r.fpts==null),
      'future rows carry no invented production');
  // Totals must ignore them entirely.
  const tot=rows.filter(r=>r.gp>0).length;
  chk(tot===2, 'played games still count exactly themselves');
  // No sidecar, no team → untouched.
  chk(app.pcardAppendFutureWeeks(played.slice(), null).length===2, 'a free agent gets no schedule');
  app.setInseason(null);
  chk(app.pcardAppendFutureWeeks(played.slice(), 'MIA').length===2, 'preseason (no sidecar) appends nothing');
}




console.log('=== the in-season blend ramps with games played ===');
{
  const b=app.laInSeasonBlend;
  chk(Math.abs(b(20, 5, null, 1)-(0.87*20+0.13*5))<1e-9, 'one game: 87% the projection, 13% the week — a WR1 with a bad opener is still a WR1 (this week / the wire: the linear ramp)');
  chk(Math.abs(b(20, 5, 5, 3)-((1-0.39)*20+0.39*5))<1e-9, 'three games: 39% the season');
  chk(Math.abs(b(20, 5, null, 1, 2)-(0.974*20+0.026*5))<1e-9 && Math.abs(b(20, 5, 5, 3, 2)-((1-0.234)*20+0.234*5))<1e-9, 'rest-of-season VALUE takes the squared ramp: one game 2.6%, three games 23.4%');
  chk(Math.abs(b(20, 5, 8, 5)-(0.35*20+0.30*5+0.35*8))<1e-9 && Math.abs(b(20, 5, 8, 12)-(0.35*20+0.30*5+0.35*8))<1e-9, 'five games and beyond: the full 35/30/35 split');
  chk(b(0, 12, 14, 1)===12 && Math.abs(b(0, 12, 14, 2)-((0.30/0.65)*12+(0.35/0.65)*14))<1e-9, 'no preseason projection → the season\'s evidence alone');
  chk(b(20, null, null, 3)===20 && b(20, 9, null, 0)===20, 'no games yet → the projection');
}

console.log('=== the Defenses lens: a week window ===');
{
  const z=()=>new Array(COLS.length).fill(0);
  const wk6={}; const wkA={}, wkB={};
  for(let w=1;w<=6;w++){ wkA[w]=wr(10,5,50,0); wkB[w]=wr(10,5,w>=5?300:20,0); }
  delete wkB[4];                                                    // BBB's bye is week 4
  app.setInseason({v:1, season:2026, weeks:[1,2,3,4,5,6], asof:'y',
    schedule:{AAA:{1:'X',2:'X',3:'X',4:'X',5:'X',6:'X'}, BBB:{1:'X',2:'X',3:'X',5:'X',6:'X'}},
    def_vs_pos:{cols:COLS, teams:{AAA:{WR:wkA,QB:{},RB:{},TE:{}}, BBB:{WR:wkB,QB:{},RB:{},TE:{}}}}});
  app.dvpReset();
  chk(app.dvpWeeks()===null, 'no filter: the season');
  const season=app.laDvpTable();
  chk(season.ranks.BBB.WR===1 && season.teams.BBB.WR.games===5, 'the season table is what it was (bye not counted as a game)');
  const early=app.laDvpTable([1,2,3]);
  chk(early.ranks.AAA.WR===1 && early.ranks.BBB.WR===2 && early.teams.BBB.WR.games===3, 'weeks 1–3 only: the early-season order, over three games');
  chk(app.laDvpTable().ranks.BBB.WR===1, 'a window does not disturb the season table the lineup engine reads');
  const bye=app.laDvpTable([4]);
  chk(bye.teams.BBB.WR.games===0 && bye.ranks.BBB.WR===null && bye.ranks.AAA.WR===1 && bye.ranked===1, 'a defense on its bye in the window has no number and no rank');
  app.dvpLast(4);
  chk(JSON.stringify(app.dvpWeeks())==='[3,4,5,6]' && app.dvpLastOn(4), 'Last 4: the four latest weeks the sidecar holds');
  let h=app.dvpView({});
  chk(/wks 3–6/.test(h) && /la-dvp-last active/.test(h) && /week-range-card/.test(h) && (h.match(/class="dual-range/g)||[]).length===2 && /Reset to full season/.test(h), 'the lens says which weeks, lights the button and shows the two-thumb card');
  chk(/4 games is a small sample/.test(h), 'and warns that four games is not many');
  app.dvpLast(4);
  chk(app.dvpWeeks()===null && !/la-dvp-last active/.test(app.dvpView({})), 'a second tap gives the season back');
  app.dvpDrag('lo','4'); app.dvpDrag('hi','4'); 
  chk(app.dvpWeeks()===null, 'dragging does not move the window');
  app.dvpCommit();
  h=app.dvpView({});
  chk(JSON.stringify(app.dvpWeeks())==='[4]' && /wk 4 only/.test(h) && /la-dvp-nogame/.test(h) && /no game/.test(h), 'letting go commits it; the bye team reads "no game", not zero');
  app.dvpReset();
  app.setInseason({v:1, season:2026, weeks:[1,2,3], asof:'z', schedule:{}, def_vs_pos:{cols:COLS, teams:{AAA:{WR:{1:wr(1,1,1,0)},QB:{},RB:{},TE:{}}}}});
  chk(!/la-dvp-last/.test(app.dvpView({})), 'no Last 4 button until there are more than four weeks');
}

console.log(`\n${pass}/${total}`);
if(pass!==total) process.exit(1);
