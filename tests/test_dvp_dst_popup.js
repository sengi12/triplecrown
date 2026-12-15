// The Defenses tab's D/ST column (what opposing defenses score on each offense), the popup of
// players a matchup touches, and the desktop rule that sends "Games" to the sidebar.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',value:'',hidden:false,classList:{add(){},remove:()=>{},toggle(){},contains:()=>false},children:[],appendChild(){},querySelectorAll:()=>[],querySelector:()=>null};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}},addEventListener(){},visibilityState:'visible'};
let WIDE=false;
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){},matchMedia:()=>({matches:!WIDE})};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs');
const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return {
  TC_SEASON, laState, laDvpTable, laDvpView, laDvpWithDst, laDstOn, laPrimerWeeks, laPrimerTable, laPrimerPlayers,
  laDvpPopModel, laDvpPopHTML, showGamesView, gcSidebarHasGames, _gc,
  phase:()=>currentPhase, setPhaseVar:(p)=>{currentPhase=p;},
  setInseason:(x)=>{TC_INSEASON=x;}, setSnapshot:(s)=>{leagueSnapshot=s;},
  setSeasonStarted:(f)=>{hasSeasonStarted=f;}, setBPL:(f)=>{buildProjectionList=f;},
  setDstFetch:(f)=>{pcardFetchDstSeason=f;}, setRerender:(f)=>{_laInsRerender=f;} };`)();

let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const near=(a,b)=>Math.abs(a-b)<1e-6;
const tick=()=>new Promise(r=>setTimeout(r,5));

(async()=>{
app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=4;
app.setPhaseVar('League'); app.setSeasonStarted(()=>true); app.setRerender(()=>{});

// Four teams, three played weeks in a round robin, the same round robin again in 15-17.
const COLS=["tgt","rec","rec_yd","rec_td","carry","rush_yd","rush_td","pass_att","pass_yd","pass_td","pass_int"];
const line=(yd)=>{ const a=new Array(COLS.length).fill(0); a[2]=yd; a[8]=yd; return a; };
const RR={1:[['AAA','BBB'],['CCC','DDD']], 2:[['AAA','CCC'],['BBB','DDD']], 3:[['AAA','DDD'],['BBB','CCC']]};
const T=['AAA','BBB','CCC','DDD'];
const sched={}, meta={}, dvp={}, dst={};
T.forEach(c=>{ sched[c]={}; meta[c]={}; dvp[c]={QB:{},RB:{},WR:{},TE:{}}; dst[c]=[]; });
[1,2,3].forEach(w=>RR[w].forEach(([h,a])=>{
  [w, w+14].forEach(wk=>{ sched[h][wk]=a; sched[a][wk]=h; meta[h][wk]=[a,1,'Sun','1:00 PM','2026-12-20']; meta[a][wk]=[h,0,'Sun','1:00 PM','2026-12-20']; });
  ['QB','WR'].forEach(p=>{ dvp[h][p][w]=line(a==='AAA'?200:100); dvp[a][p][w]=line(h==='AAA'?200:100); });
  // every D/ST scores 5, except against the DDD offense: 15 (and three sacks, for league scoring)
  dst[h].push({week:w, opp:a, stats:{gp:1, pts_std:a==='DDD'?15:5, sack:a==='DDD'?3:1}});
  dst[a].push({week:w, opp:h, stats:{gp:1, pts_std:h==='DDD'?15:5, sack:h==='DDD'?3:1}});
}));
app.setInseason({v:1, season:2026, weeks:[1,2,3], asof:'d', schedule:sched, schedule_meta:meta, def_vs_pos:{cols:COLS, teams:dvp}});
app.setSnapshot(null);

console.log('=== D/ST as a position ===');
let calls=0; app.setDstFetch(async()=>{ calls++; return dst; });
const base=app.laDvpTable();
chk(app.laDvpWithDst(base)===base, 'before the defense weeks land the table is unchanged');
await tick();
const t=app.laDvpWithDst(base);
chk(t!==base && t.dst && calls===1, 'once they land the table carries a DEF entry, from one fetch');
chk(near(t.teams.DDD.DEF.fppg,15) && t.teams.DDD.DEF.games===3 && t.ranks.DDD.DEF===1, 'the offense D/STs feast on is rank 1: 15 a game over three games');
chk(near(t.teams.AAA.DEF.fppg,5) && t.ranks.AAA.DEF>1, 'an ordinary offense gives up 5');
chk(t.teams.AAA.QB===base.teams.AAA.QB && base.teams.AAA.DEF===undefined, 'the skill positions are untouched and the base table is not mutated');
chk(app.laDvpWithDst(base)===t, 'memoized on the table it extends');
const w1=app.laDvpWithDst(app.laDvpTable([1]), [1]);
chk(w1.teams.DDD.DEF.games===1 && w1.teams.BBB.DEF.games===1, 'the week filter reaches the D/ST column');
app.setSnapshot({provider:'sleeper', leagueId:'L1', myUserId:'me', rosterPositions:['QB','RB','WR','TE','FLEX','BN'], teamList:[]});
chk(!app.laDstOn() && app.laDvpWithDst(base)===base, 'a league that starts no defense gets no D/ST column');
app.setSnapshot({provider:'sleeper', leagueId:'L2', myUserId:'me', rosterPositions:['QB','RB','WR','TE','DEF'], scoringRaw:{sack:2}, playoffs:{teams:4, weekStart:15, roundType:0},
  teamList:[{ownerId:'me', players:[{name:'Alpha One', pos:'WR', team:'AAA'}]},{ownerId:'x', players:[{name:'Alpha Two', pos:'WR', team:'AAA'}]}]});
const tl=app.laDvpWithDst(base);
chk(near(tl.teams.DDD.DEF.fppg,6) && near(tl.teams.AAA.DEF.fppg,2), 'a synced league scores the D/ST under its own table (2 a sack)');

console.log('=== the two lenses ===');
app.laState.dvpMode='def'; app.laState.dvpPos='DEF';
let h=app.laDvpView(null);
chk(/to D\/ST/.test(h) && /OFFENSE<\/th>/.test(h) && /laDvpPop\('DDD','DEF','def'\)/.test(h), 'Defenses lens, D/ST picked: an offense table whose teams open the popup');
app.laState.dvpPos='WR'; h=app.laDvpView(null);
chk(/laDvpPop\('AAA','WR','def'\)/.test(h) && !/openPlayerCard\('AAA','DEF'/.test(h), 'a position picked: the team opens the players who face it');
app.laState.dvpPos='ALL'; h=app.laDvpView(null);
chk(/openPlayerCard\('AAA','DEF','AAA'\)/.test(h) && !/laDvpPop\(/.test(h) && /to D\/ST/.test(h), 'no position picked: the team still opens its defense card, and D/ST is a fifth column');
app.laState.dvpPos='K'; h=app.laDvpView(null);
chk(/vs QB/.test(h) && /vs TE/.test(h), 'a position the table does not carry (left over from the Players lens) falls back to all');
app.laState.dvpMode='primer'; app.laState.dvpPos='DEF'; h=app.laDvpView(null);
chk(/D\/ST ROAD/.test(h) && /D\/ST<\/span>/.test(h) && /laDvpPop\('AAA','DEF','primer'\)/.test(h), 'Playoffs lens has a D/ST road, each row naming the unit');
const pr=app.laPrimerTable(tl, app.laPrimerWeeks({playoffs:{teams:4, weekStart:15, roundType:0}}));
chk(pr.pos.includes('DEF') && pr.teams.AAA.DEF.cells.length===2, 'the primer scores a D/ST road over the league\'s playoff weeks');
// weeks 15,16: BBB meets AAA then DDD (the final); CCC meets DDD then AAA. The final counts more.
chk(pr.ranks.BBB.DEF===1 && pr.teams.BBB.DEF.score>pr.teams.CCC.DEF.score, 'the D/ST that draws the generous offense in championship week has the best road');
app.laState.dvpPos='WR'; h=app.laDvpView(null);
chk(/laDvpPop\('AAA','WR','primer'\)/.test(h), 'Playoffs lens, WR picked: the team opens its own receivers');

console.log('=== the popup ===');
app.setBPL(()=>[
  {player_id:'1', name:'Alpha One', pos:'WR', team:'AAA', fpts:255},
  {player_id:'2', name:'Alpha Two', pos:'WR', team:'AAA', fpts:170},
  {player_id:'3', name:'Alpha Three', pos:'WR', team:'AAA', fpts:8},
  {player_id:'4', name:'Alpha Back', pos:'RB', team:'AAA', fpts:200},
  {player_id:'5', name:'Bravo One', pos:'WR', team:'BBB', fpts:204},
]);
let m=app.laDvpPopModel({code:'AAA', pos:'WR', mode:'primer'});
const names=(sec)=>sec.rows.map(r=>r.p.name).join();
chk(m && m.sections.length===1 && names(m.sections[0])==='Alpha One,Alpha Two', 'the team\'s receivers, best projected first, the fringe body left off');
chk(m.sections[0].cols.length===2 && m.sections[0].cols[1].final && m.sections[0].rows[0].cells.length===2, 'a projection for every playoff week, the final marked');
chk(near(m.sections[0].rows[0].total, m.sections[0].rows[0].cells.reduce((a,c)=>a+c.v,0)) && m.sections[0].rows[0].total>m.sections[0].rows[1].total, 'the total is the sum of the weeks and orders the list');
chk(m.sections[0].rows[0].mine && m.sections[0].rows[1].taken && !m.sections[0].rows[1].mine, '★ yours and rostered are marked from the league');
m=app.laDvpPopModel({code:'AAA', pos:null, mode:'primer'});
chk(names(m.sections[0]).includes('Alpha Back') && names(m.sections[0]).includes('D/ST'), 'no position: every position on the team, its D/ST included');
m=app.laDvpPopModel({code:'BBB', pos:'WR', mode:'def'});
const s15=m.sections.find(s=>/^Week 15/.test(s.head)), s16=m.sections.find(s=>/^Week 16/.test(s.head));
chk(s15 && s15.opp==='AAA' && names(s15)==='Alpha One,Alpha Two', 'Defenses lens: the receivers who face this defense that week');
chk(s16 && s16.opp==='DDD' && s16.rows.length===0 && s16.tag==='championship week', 'each upcoming week is its own section through the final');
chk(/facing the/.test(m.title) && /allowed to WRs/.test(m.sub), 'the header says what the defense allows to the position');
h=app.laDvpPopHTML({code:'AAA', pos:'WR', mode:'primer'});
chk(/la-pop-total/.test(h) && /Alpha One/.test(h) && /openPlayerCard|pcard/i.test(h) && /laDvpPopClose\(\)/.test(h), 'the popup renders rows that open the player card, and a close button');
h=app.laDvpPopHTML({code:'BBB', pos:'WR', mode:'def'});
chk(/Open the BBB defense card/.test(h), 'the defense card is still one tap away');

console.log('=== Games on a desktop ===');
app.setPhaseVar('Passing'); WIDE=false;
chk(!app.gcSidebarHasGames(), 'a phone has no sidebar Game Center');
app.showGamesView();
chk(app.phase()==='Games', 'so Games is its own page there');
app.setPhaseVar('Passing'); WIDE=true; app._gc.mode='min';
chk(app.gcSidebarHasGames(), 'a wide screen in season has it in the sidebar');
app.showGamesView();
chk(app.phase()==='Passing' && app._gc.mode==='max', 'so Games opens the sidebar\'s Game Center and the page stays put');

console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'SOME FAILED'}`);
process.exit(pass===total?0:1);
})();
