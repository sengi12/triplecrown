// A league-rank chip must not copy the league. buildPlayerList() hands every caller its own
// copy of every row (callers sort and annotate it), and a chip asked for that copy just to
// learn whether the list had changed. A Receiving page draws dozens of chips, so one render
// copied ~600 players dozens of times: 70% of the page's build, twice per tab swipe (once
// for the preview under the finger, once when the swipe landed). These pin the shared,
// uncopied read the chips use now, and that it is still the same data, refreshed on the same
// signals.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={id,innerHTML:'',style:{},textContent:'',value:'',dataset:{},classList:{add(){},remove(){},toggle(){}},setAttribute(){},getAttribute(){return '';},children:[],appendChild(){},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}}};
const store={};
global.localStorage={getItem:k=>store[k]==null?null:store[k], setItem:(k,v)=>{store[k]=String(v);}, removeItem:k=>{delete store[k];}};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),matchMedia:()=>({matches:false}),innerWidth:1200};
global.Chart=function(){return{destroy(){},update(){},data:{datasets:[{}]}};};
global.confirm=()=>true;global.btoa=s=>Buffer.from(s,'binary').toString('base64');global.FileReader=function(){};global.Range=function(){};
global.AbortController=class{constructor(){this.signal={};}abort(){}};
const fs=require('fs');
const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`
  toast=function(){}; renderContent=function(){}; renderSeasonTabs=function(){}; renderSidebar=function(){}; syncAppChrome=function(){};
  sleeperFetch=async()=>{ throw new Error('no net'); };
  let __copies=0; const __bpl=buildPlayerList; buildPlayerList=function(){ __copies++; return __bpl.apply(this, arguments); };
  return {
  assembleSeed, normalizeSleeperRow, setSEED:(s)=>{SEED=s;seasonStatsCache.proj=s;projSeed=s;},
  ensureTeam, initPassingShares, initRushingShares, buildPlayerList:()=>buildPlayerList(), shared:()=>buildPlayerListShared(), pool:()=>_lgPool(),
  copies:()=>__copies, invalidate:()=>invalidateBuildPlayerCache(),
  setActive:(s)=>{activeSeason=s;}, setUserProj:(u)=>{userProj=u;workingProj=u;}, setShape:(sh)=>{leagueShape=sh;},
  selectTeam:t=>{currentTeam=t;ensureTeam(t);},
  chip:leagueRankChip, shareChip:leagueShareRankChip, teamChip:leagueTeamRankChip,
  receiving:(t)=>{ initPassingShares(t); return renderReceiving(t, userProj[t]); },
  passing:(t)=>renderPassing(t, userProj[t]), rushing:(t)=>{ initRushingShares(t); return renderRushing(t, userProj[t]); },
};`)();

let pass=0,total=0;
const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};

const players={ qb:{player_id:'qb',name:'Joe Burrow',pos:'QB',team:'CIN'}, wr1:{player_id:'wr1',name:"Ja'Marr Chase",pos:'WR',team:'CIN'}, wr2:{player_id:'wr2',name:'Tee Higgins',pos:'WR',team:'CIN'}, rb:{player_id:'rb',name:'Chase Brown',pos:'RB',team:'CIN'} };
const idx={ qb:app.normalizeSleeperRow({player_id:'qb',team:'CIN',position:'QB',stats:{pass_yd:4500,pass_att:600,pass_td:35,gp:17}}),
  wr1:app.normalizeSleeperRow({player_id:'wr1',team:'CIN',position:'WR',stats:{rec:110,rec_tgt:160,rec_yd:1500,rec_td:12,gp:17}}),
  wr2:app.normalizeSleeperRow({player_id:'wr2',team:'CIN',position:'WR',stats:{rec:70,rec_tgt:110,rec_yd:950,rec_td:8,gp:17}}),
  rb:app.normalizeSleeperRow({player_id:'rb',team:'CIN',position:'RB',stats:{rush_att:230,rush_yd:1000,rush_td:7,rec:40,rec_tgt:50,rec_yd:300,gp:17}}) };
app.setSEED(app.assembleSeed(players,idx));
app.setActive('proj'); app.setUserProj({}); app.selectTeam('CIN'); app.initPassingShares('CIN'); app.initRushingShares('CIN');
app.setShape({teams:12,lineup:['QB','RB','RB','WR','WR','TE','FLEX'],bench:6});

console.log('=== the shared list is the cached one, uncopied ===');
const copy=app.buildPlayerList();
const a=app.shared(), b=app.shared();
chk(a.length>0 && a===b, 'two reads in a row hand back the very same array ('+a.length+' players)');
chk(a!==copy && a[0]!==copy[0], 'buildPlayerList() still hands its caller a copy of its own');
chk(JSON.stringify(a.map(p=>[p.name,p.pos,p.team,p.fpts]))===JSON.stringify(copy.map(p=>[p.name,p.pos,p.team,p.fpts])), 'and the two hold the same players and points');
copy[0].fpts=-999; copy.reverse();
chk(app.shared()[0].fpts!==-999 && app.shared()[0].name===a[0].name, 'a caller scribbling on its copy does not reach the shared list');
chk(app.pool()===a, 'the league-rank pool IS the shared list');

console.log('=== a chip costs no copy ===');
const before=app.copies();
for(let i=0;i<60;i++){ app.chip('WR','receiving_yards',1500,'hi'); app.shareChip('WR','receiving_targets',.4,'hi'); app.teamChip('WR','receiving_yards',2450,'hi'); }
chk(app.copies()===before, '180 chips drew without one call to the copying builder (it was one full copy of the league per chip)');
chk(/1st/.test(app.chip('WR','receiving_yards',1500,'hi')), 'and the chips still rank: 1,500 yards is 1st among the receivers');

console.log('=== a whole page costs no copy either ===');
const b2=app.copies();
const pages=[app.passing('CIN'), app.receiving('CIN'), app.rushing('CIN')];
chk(pages.every(h=>typeof h==='string' && h.length>500), 'Passing, Receiving and Rushing all render');
chk(app.copies()===b2, 'none of the three pages asked for a copy of the league ('+(app.copies()-b2)+' copies)');

console.log('=== it still follows every signal the list does ===');
app.invalidate();
const c=app.shared();
chk(c!==a && c.length===a.length, 'an invalidated cache is rebuilt: a new array with the same players');
chk(app.shared()===c, 'and that one is then reused');
const vor1=app.shared().find(p=>p.name==="Ja'Marr Chase").vor;
app.setShape({teams:10,lineup:['QB','RB','RB','WR','WR','WR','TE','FLEX','FLEX'],bench:6});
const d=app.shared();
chk(d!==c, 'a change of league shape rebuilds it without being told to');
// (four players cannot move a replacement level, so the values are checked against a fresh
// copying build under the new shape rather than against the old shape's)
const fresh=app.buildPlayerList();
chk(Number.isFinite(vor1) && JSON.stringify(d.map(p=>[p.name,p.vor]))===JSON.stringify(fresh.map(p=>[p.name,p.vor])), 'and the rebuilt list carries exactly the values a fresh build under the new shape gives');
chk(app.pool()===d, 'which is what the chips then rank against');

console.log(`\n${pass}/${total} passed`);
process.exit(pass===total?0:1);
