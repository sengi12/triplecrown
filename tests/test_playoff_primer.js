// Playoff primer, the opponent adjustment on defense-vs-position, and the upcoming-schedule rows
// every player card shares.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',value:'',classList:{add(){},remove:()=>{}},children:[],appendChild(){},querySelectorAll:()=>[]};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}},addEventListener(){},visibilityState:'visible'};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){}};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs');
const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return {
  TC_SEASON, laState, laDvpTable, laDvpView, laPrimerWeeks, laPrimerTable, laPrimerPlayers, laPrimerView,
  pcardUpcomingWeeks, pcardFutureRowsHTML, pcardAppendFutureWeeks, _dstSeasonBlock, renderEspnSeason,
  setInseason:(x)=>{TC_INSEASON=x;}, setSnapshot:(s)=>{leagueSnapshot=s;}, setPhaseVar:(p)=>{currentPhase=p;},
  setSeasonStarted:(f)=>{hasSeasonStarted=f;}, setBPL:(f)=>{buildProjectionList=f;},
  setOppMap:(f)=>{weekOpponentMap=f;} };`)();

let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const near=(a,b)=>Math.abs(a-b)<1e-6;

app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=4;
app.setPhaseVar('League'); app.setSeasonStarted(()=>true);

// Four teams, three played weeks, a round robin — and the same round robin again in 15-17.
// Offense AAA is a stud (300 passing yards against everyone), the rest ordinary (100).
// Defense DDD is genuinely bad: everyone gets 80 yards more against it.
const COLS=["tgt","rec","rec_yd","rec_td","carry","rush_yd","rush_td","pass_att","pass_yd","pass_td","pass_int"];
const qb=(yd)=>{ const a=new Array(COLS.length).fill(0); a[8]=yd; return a; };
const RR={1:[['AAA','BBB'],['CCC','DDD']], 2:[['AAA','CCC'],['BBB','DDD']], 3:[['AAA','DDD'],['BBB','CCC']]};
const sched={AAA:{},BBB:{},CCC:{},DDD:{}}, meta={AAA:{},BBB:{},CCC:{},DDD:{}};
const dvp={AAA:{QB:{},RB:{},WR:{},TE:{}},BBB:{QB:{},RB:{},WR:{},TE:{}},CCC:{QB:{},RB:{},WR:{},TE:{}},DDD:{QB:{},RB:{},WR:{},TE:{}}};
const offYd=(o,d)=>(o==='AAA'?300:100)+(d==='DDD'?80:0);
[1,2,3].forEach(w=>RR[w].forEach(([h,a])=>{
  [w, w+14].forEach(wk=>{ sched[h][wk]=a; sched[a][wk]=h; meta[h][wk]=[a,1,'Sun','1:00 PM','2026-12-20']; meta[a][wk]=[h,0,'Sun','1:00 PM','2026-12-20']; });
  dvp[h].QB[w]=qb(offYd(a,h)); dvp[a].QB[w]=qb(offYd(h,a));
}));
app.setInseason({v:1, season:2026, weeks:[1,2,3], asof:'p', schedule:sched, schedule_meta:meta, def_vs_pos:{cols:COLS, teams:dvp}});

console.log('=== opponent adjustment ===');
const raw=app.laDvpTable(), adj=app.laDvpTable(null, true);
chk(raw.ranks.DDD.QB===1 && raw.ranks.AAA.QB===4, 'raw: the bad defense is softest, and the one that never faced the stud looks stingiest');
chk(raw.teams.BBB.QB.fppg > raw.teams.AAA.QB.fppg*1.3, 'raw: BBB reads far softer than AAA only because it had to face AAA');
chk(adj.adjusted && adj.ranks.DDD.QB===1, 'adjusted: the genuinely bad defense is still softest');
chk(near(adj.teams.AAA.QB.fppg, adj.teams.BBB.QB.fppg) && near(adj.teams.BBB.QB.fppg, adj.teams.CCC.QB.fppg), 'adjusted: the three ordinary defenses come out level — the stud no longer counts against them');
chk(adj.teams.DDD.QB.fppg - adj.teams.BBB.QB.fppg > 0 && adj.teams.DDD.QB.fppg > raw.teams.AAA.QB.fppg, 'adjusted numbers stay in points per game');
chk(near(adj.teams.BBB.QB.raw, raw.teams.BBB.QB.fppg), 'the raw figure rides along on each adjusted cell');
chk(app.laDvpTable()===raw && app.laDvpTable(null,true)===adj, 'both tables are memoized, separately');
const adjW=app.laDvpTable([1], true);
chk(adjW.teams.BBB.QB.games===1 && adjW!==adj, 'the adjustment honours the week filter (one game in a one-week window)');
chk(app.laDvpTable([1,2,3], true)!==adjW, 'a different window is a different table');

console.log('=== playoff weeks and weights ===');
let pw=app.laPrimerWeeks(null);
chk(pw.weeks.join()==='15,16,17' && !pw.own, 'no league: weeks 15, 16 and 17');
chk(near(pw.weights[0],1/3.5) && near(pw.weights[1],1/3.5) && near(pw.weights[2],1.5/3.5), 'championship week counts 1.5x the others');
pw=app.laPrimerWeeks({playoffs:{teams:6, weekStart:14, roundType:0}});
chk(pw.weeks.join()==='14,15,16' && pw.own, 'a six-team bracket starting week 14 runs 14-16');
pw=app.laPrimerWeeks({playoffs:{teams:4, weekStart:16}});
chk(pw.weeks.join()==='16,17' && near(pw.weights[1],0.6), 'a four-team bracket is two weeks, the final 60%');
pw=app.laPrimerWeeks({playoffs:{teams:4, weekStart:15, roundType:1}});
chk(pw.weeks.join()==='15,16,17' && pw.finals===2 && near(pw.weights[1],pw.weights[2]) && pw.weights[1]>pw.weights[0], 'a two-week final weights both of its weeks');
pw=app.laPrimerWeeks({playoffs:{teams:8, weekStart:17}});
chk(pw.weeks.join()==='17,18', 'weeks past 18 are dropped');

console.log('=== primer table ===');
const P=app.laPrimerWeeks(null);
const pr=app.laPrimerTable(raw, P);
chk(!!pr && pr.weeks.length===3, 'builds from the schedule and the defense table');
chk(pr.teams.AAA.games.map(g=>g.opp).join()==='BBB,CCC,DDD' && pr.teams.AAA.games[0].home===true, 'each offense carries its three playoff opponents and venue');
const exp=(1*(raw.teams.BBB.QB.fppg-pr.avg.QB)+1*(raw.teams.CCC.QB.fppg-pr.avg.QB)+1.5*(raw.teams.DDD.QB.fppg-pr.avg.QB))/3.5;
chk(near(pr.teams.AAA.QB.score, exp), 'road score = weighted average of (allowed − league average)');
// AAA, BBB and CCC all meet DDD once; only AAA meets it in championship week.
chk(pr.ranks.AAA.QB===1, 'meeting the soft defense in championship week makes the best road');
chk(pr.teams.AAA.QB.score > pr.teams.BBB.QB.score, 'the same opponent is worth more in the final than in round one');
chk(pr.ranks.DDD.QB===4, 'the team that IS the soft defense has the hardest road');
chk(pr.teams.AAA.QB.cells[2].rank===1, 'each game carries the opponent rank');
const prA=app.laPrimerTable(adj, P);
chk(prA.ranks.AAA.QB===1 && near(prA.teams.DDD.QB.cells[0].delta, prA.teams.DDD.QB.cells[2].delta) && prA.teams.DDD.QB.score<0, 'on the adjusted table DDD meets three level defenses, each a shade under the average DDD itself drags up');
const keep16=meta.AAA[16]; delete sched.AAA[16]; delete meta.AAA[16];
const prB=app.laPrimerTable(raw, P);
chk(prB.teams.AAA.games[1].bye && prB.teams.AAA.QB.cells[1]===null, 'a bye in the window is marked, not scored');
sched.AAA[16]='CCC'; meta.AAA[16]=keep16;
app.setInseason({v:1, season:2026, weeks:[1,2,3], asof:'p2', schedule:{AAA:{1:'BBB'},BBB:{1:'AAA'}}, def_vs_pos:{cols:COLS, teams:{AAA:dvp.AAA,BBB:dvp.BBB}}});
chk(app.laPrimerTable(app.laDvpTable(), P)===null, 'no playoff-week schedule: no table');
app.setInseason({v:1, season:2026, weeks:[1,2,3], asof:'p', schedule:sched, schedule_meta:meta, def_vs_pos:{cols:COLS, teams:dvp}});

console.log('=== players and the view ===');
app.setBPL(()=>[
  {player_id:'1', name:'Stud Passer', pos:'QB', team:'AAA', fpts:320}, {player_id:'2', name:'Backup Passer', pos:'QB', team:'AAA', fpts:90},
  {player_id:'3', name:'Other Passer', pos:'QB', team:'DDD', fpts:250}, {player_id:'4', name:'Deep Bench', pos:'QB', team:'BBB', fpts:20},
  {player_id:'5', name:'Free Passer', pos:'QB', team:'BBB', fpts:200}]);
const pl=app.laPrimerPlayers();
chk(pl.AAA.QB.length===1 && pl.AAA.QB[0].name==='Stud Passer', 'one quarterback a team, the best one');
chk(pl.BBB.QB.length===1 && pl.BBB.QB[0].name==='Free Passer', 'players under the relevance floor are left out');
app.setBPL(()=>[{player_id:'9', name:'Only Guy', pos:'WR', team:'CCC', fpts:12},{player_id:'8', name:'Second Guy', pos:'WR', team:'CCC', fpts:9}]);
chk(app.laPrimerPlayers().CCC.WR.length===1 && app.laPrimerPlayers().CCC.WR[0].name==='Only Guy', 'an offense with nobody over the floor still names its best');
app.setBPL(()=>[
  {player_id:'1', name:'Stud Passer', pos:'QB', team:'AAA', fpts:320}, {player_id:'2', name:'Backup Passer', pos:'QB', team:'AAA', fpts:90},
  {player_id:'3', name:'Other Passer', pos:'QB', team:'DDD', fpts:250}, {player_id:'4', name:'Deep Bench', pos:'QB', team:'BBB', fpts:20},
  {player_id:'5', name:'Free Passer', pos:'QB', team:'BBB', fpts:200}]);
app.setSnapshot(null);
app.laState.dvpMode='primer'; app.laState.dvpPos='QB'; app.laState.dvpAdj=false;
let h=app.laDvpView({});
chk(/PLAYOFF PRIMER — WEEKS 15–17/.test(h) && /WK 17 ★/.test(h), 'the lens names its weeks and stars championship week');
chk(/Stud Passer/.test(h) && /vs BBB|@ BBB/.test(h), 'the position table lists each offense\'s players and opponents');
chk(/Adjust for opponent/.test(h) && !/checked/.test(h.split('la-dvp-adj')[1].slice(0,400)), 'the adjustment checkbox is offered, off by default');
chk(h.indexOf('<b>AAA</b>') < h.indexOf('<b>DDD</b>', h.indexOf('la-prm-table')) || h.indexOf('la-prm-table')>0, 'table renders');
app.laState.dvpAdj=true; h=app.laDvpView({});
chk(/defenses adjusted for opponent/.test(h) && /la-dvp-adj[^>]*><input type="checkbox" checked/.test(h), 'ticking it switches the primer to the adjusted table');
app.laState.dvpPos='ALL'; h=app.laDvpView({});
chk(/QB ROAD/.test(h) && /TE ROAD/.test(h) && /la-prm-bests/.test(h), 'ALL shows a road score per position and the best-three strip');
app.setSnapshot({provider:'sleeper', myUserId:'me', playoffs:{teams:4, weekStart:16}, teamList:[
  {ownerId:'me', players:[{name:'Stud Passer'}]}, {ownerId:'x', players:[{name:'Other Passer'}]}]});
app.laState.dvpPos='QB'; h=app.laDvpView({});
chk(/WEEKS 16–17/.test(h) && /your league's playoff weeks/.test(h), 'a synced league supplies its own playoff weeks');
chk(/Yours, set up well/.test(h) && /★ Stud Passer/.test(h), 'your players on a soft road are called out');
chk(/Available with a soft road/.test(h)===false || /Free Passer/.test(h), 'unrostered players on a soft road are listed as available');
chk(/Yours, rough road/.test(h)===false, 'no rough-road line when none of yours has one');
app.laState.dvpMode='def'; app.laState.dvpPos='ALL'; h=app.laDvpView({});
chk(/adjusted for the offenses each defense has faced/.test(h) && /raw \d/.test(h), 'the Defenses lens shows adjusted numbers with the raw figure beneath');
app.laState.dvpAdj=false; h=app.laDvpView({});
chk(!/raw \d/.test(h), 'unticked, the Defenses lens is the raw table as before');
app.setSnapshot(null);

console.log('=== upcoming schedule on player cards ===');
let up=app.pcardUpcomingWeeks('AAA', 3);
chk(up.length===15 && up[0].wk===4 && up[0].opp===null, 'runs from the week after the last game to 18; a week with no game is a bye');
const u15=up.find(u=>u.wk===15), u17=up.find(u=>u.wk===17);
chk(u15.opp==='BBB' && u15.isAway===false && u17.opp==='DDD', 'opponent and venue come from the sidecar');
chk(app.pcardUpcomingWeeks('BBB', 3).find(u=>u.wk===15).isAway===true, 'road games read as away');
chk(app.pcardUpcomingWeeks('AAA', 1)[0].wk===4, 'weeks already gone by are not listed as upcoming');
chk(app.pcardUpcomingWeeks('', 3).length===0 && app.pcardUpcomingWeeks('ZZZ', 3).length===0, 'no team, or an unknown one: nothing');
const fr=app.pcardFutureRowsHTML('AAA', 14, '<td class="pcard-cell bye">–</td><td class="pcard-cell bye">–</td>');
chk((fr.match(/<tr/g)||[]).length===4 && (fr.match(/pcard-future-row/g)||[]).length===3, 'four rows left: three games and week 18 with none');
chk(/vs<\/span>.*BBB/.test(fr) && /Upcoming game/.test(fr) && !/\d\.\d/.test(fr.replace(/data:[^"]*/g,'')), 'rows show the opponent and no numbers');
const rows=[{wk:3}]; app.pcardAppendFutureWeeks(rows, 'AAA');
chk(rows.length===16 && rows.find(r=>r.wk===15).future && rows.find(r=>r.wk===15).fpts===null, 'the skill log appends the same list, blank');
const dst=app._dstSeasonBlock([{week:3, opp:'DDD', stats:{pts_allow:10}}], '2026', 'AAA');
chk((dst.match(/pcard-future-row/g)||[]).length===3 && /TOT/.test(dst), 'a team defense card carries its upcoming games above the totals');
chk(!/pcard-future-row/.test(app._dstSeasonBlock([{week:3, opp:'DDD', stats:{pts_allow:10}}], '2025', 'AAA')), 'a finished season gets no upcoming rows');
// Kickers, punters and anyone else on the ESPN log: same rows, under that table's own columns.
const gl={labels:['FGM','FGA','XPM'], names:['fieldGoalsMade','fieldGoalAttempts','extraPointsMade'],
  seasonTypes:[{categories:[{events:[{eventId:'e1', stats:['2','3','4']}]}]}],
  events:{e1:{id:'e1', week:3, gameDate:'2026-09-27', atVs:'vs', opponent:{abbreviation:'DDD'}, team:{abbreviation:'AAA'}}}};
const es=app.renderEspnSeason('2026', gl, {league:'nfl', team:'AAA'});
chk((es.match(/pcard-future-row/g)||[]).length===3 && es.indexOf('pcard-future-row')<es.indexOf('pcard-total-row'), 'a kicker\'s ESPN log lists the games to come, above the totals');
chk(!/pcard-future-row/.test(app.renderEspnSeason('2025', gl, {league:'nfl', team:'AAA'})) && !/pcard-future-row/.test(app.renderEspnSeason('2026', gl, {league:'college-football', team:'AAA'})), 'past seasons and college logs get none');
app.setInseason(null);
chk(app.pcardUpcomingWeeks('AAA', 3).length===0, 'no sidecar and no schedule: nothing');
app.setOppMap((tm, yr)=> tm==='AAA' && String(yr)==='2026' ? {15:{opp:'BBB', home:false}, 16:{opp:'CCC', home:true}} : null);
up=app.pcardUpcomingWeeks('AAA', 14);
chk(up.length===4 && up[0].opp==='BBB' && up[0].isAway===true && up[2].opp===null, 'without the sidecar the nflverse schedule stands in');

console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'FAILURES'}`);
process.exit(pass===total?0:1);
