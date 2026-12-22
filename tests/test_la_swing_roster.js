// "How it moved": a play's names are read against the game's own box score, so a namesake on
// today's roster (Brian Robinson Jr., a Falcon now) never takes the plays of the man who was
// in the game (Bijan Robinson); and the recap opens from the six biggest swings to every big play.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',value:'',classList:{add(){},remove(){}},children:[],appendChild(){},querySelectorAll:()=>[]};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}},addEventListener(){},visibilityState:'visible'};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){}};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs');
const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return { lfReadPlay, lfRosterHit, gcAthletes, laSwingBuild, laSwingRecapHTML, laState, LA_SWING_KEYS, LA_SWING_BIG_MIN,
  setPlayers:(m)=>{ sleeperPlayers=m; _gcEspnIdx=null; _lf.nameIdx=null; _lf.nameIdxHot=false; } };`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};

// Today's player table: BOTH Robinsons are Falcons, and the receiver has since moved to SF.
app.setPlayers({
  '9509':{name:'Bijan Robinson', pos:'RB', team:'ATL', espn_id:'4430807'},
  '8154':{name:'Brian Robinson Jr.', pos:'RB', team:'ATL', espn_id:'4241474'},
  '2216':{name:'Mike Evans', pos:'WR', team:'SF', espn_id:'16737'},
  '100':{name:'Kirk Cousins', pos:'QB', team:'ATL', espn_id:'14880'},
});
// The box score of a 2025 game: Bijan played for ATL, Evans for TB; Brian Robinson was not in it.
const ath=(id,name)=>({athlete:{id, displayName:name}});
const SUM={boxscore:{teams:[{team:{id:'1',abbreviation:'ATL'}},{team:{id:'27',abbreviation:'TB'}}], players:[
  {team:{abbreviation:'ATL'}, statistics:[{name:'rushing', athletes:[ath('4430807','Bijan Robinson')]},{name:'passing', athletes:[ath('14880','Kirk Cousins')]}]},
  {team:{abbreviation:'TB'}, statistics:[{name:'receiving', athletes:[ath('16737','Mike Evans')]}]}]}};
const roster=app.gcAthletes(SUM);

console.log('=== names are read against the men who played ===');
const noRoster=app.lfReadPlay({id:'1', type:'Rushing Touchdown', text:'B.Robinson left end for 93 yards, TOUCHDOWN.', yds:93, team:'ATL', athletes:[]});
chk(noRoster.roles.primary==='9509' || noRoster.roles.primary==='8154', 'without the box score "B.Robinson" on ATL is a guess between two men');
const r=app.lfReadPlay({id:'1', type:'Rushing Touchdown', text:'B.Robinson left end for 93 yards, TOUCHDOWN.', yds:93, team:'ATL', athletes:[], roster});
chk(r.roles.primary==='9509' && /B\. Robinson 93 yd rush TD/.test(r.title) && r.stats['9509'] && !r.stats['8154'], 'with it, the 93-yard run is Bijan Robinson\'s — he was in the game, Brian Robinson was not');
const rc=app.lfReadPlay({id:'2', type:'Pass Reception', text:'K.Cousins pass short right to B.Robinson to LA 4 for 9 yards.', yds:9, team:'ATL', athletes:[], roster});
chk(rc.roles.receiver==='9509' && rc.roles.primary==='100', 'a catch is his too, and the passer is still found');
const ev=app.lfReadPlay({id:'3', type:'Pass Reception', text:'B.Mayfield pass deep left to M.Evans for 30 yards.', yds:30, team:'TB', athletes:[], roster});
chk(ev.roles.receiver==='2216', 'a player who has changed clubs since is found on the club he played for that day (TB), not today\'s (SF)');
const two=app.gcAthletes({boxscore:{teams:[], players:[{team:{abbreviation:'ATL'}, statistics:[{name:'rushing', athletes:[ath('4430807','Bijan Robinson'), ath('4241474','Brian Robinson Jr.')]}]}]}});
chk(app.lfRosterHit(two,'Bi.Robinson','ATL','primary').id==='4430807' && app.lfRosterHit(two,'Br.Robinson','ATL','primary').id==='4241474', 'when both are in one game, the two-letter lead tells them apart');
chk(app.lfRosterHit(roster,'Z.Nobody','ATL','primary')===null, 'a name the box score does not have is left to the old lookup');

console.log('=== the recap: the biggest swings, or every big play ===');
// a matchup of one starter a side, one game; eight scoring plays of different sizes
const plays=[]; let at=1000;
const P=(pid, yds, td)=>plays.push({eid:'g1', at:(at+=60000), q:2, clock:'8:00', kind:td?'rushTd':'rush', title:`${pid} ${yds} yd`, stats:{[pid]:{rush_yd:yds, rush_att:1, rush_td:td?1:0}}, yds});
P('a',12,0); P('b',40,1); P('a',25,1); P('b',6,0); P('a',55,1); P('b',30,1); P('a',8,0); P('b',45,1); P('a',20,1); P('b',3,0);
plays.push({eid:'g1', at:(at+=60000), q:4, clock:'0:00', kind:'final', title:'Final', stats:{}});
const built=app.laSwingBuild({mine:['a'], opp:['b'], proj:{a:15,b:15}, teamOf:{a:'ATL',b:'ATL'}, pos:{a:'RB',b:'RB'}, games:{ATL:{eid:'g1', kick:1000, state:'post', loaded:true}}, plays, scoring:null, actualFinal:{}});
const byAbs=built.series.filter(s=>s.pid).sort((x,y)=>Math.abs(y.dp)-Math.abs(x.dp));
chk(built.keys.length<=app.LA_SWING_KEYS && built.keys.every(k=>byAbs.slice(0,built.keys.length).includes(k)), 'the pinned plays are exactly the ones that moved the chance most');
chk(built.big.length>=built.keys.length && built.big.every(k=>Math.abs(k.dp)>=app.LA_SWING_BIG_MIN) && built.keys.every(k=>built.big.includes(k)) && built.big.every((k,i)=>i===0||k.t>=built.big[i-1].t), 'the long list is every play over the bar, in the order it happened, the pinned ones among them');
app.laState.swingAll=false;
let h=app.laSwingRecapHTML(built, {a:'Alpha', b:'Beta'});
const rows=(s)=>(s.match(/class="la-swing-row /g)||[]).length;
chk(rows(h)===built.keys.length && (built.big.length>built.keys.length ? new RegExp(`Show all ${built.big.length} big plays`).test(h) : true), 'closed: the biggest swings and a button for the rest');
app.laState.swingAll=true;
h=app.laSwingRecapHTML(built, {a:'Alpha', b:'Beta'});
chk(built.big.length>built.keys.length ? (rows(h)===built.big.length && (h.match(/la-swing-keyrow/g)||[]).length===built.keys.length && /biggest only/.test(h)) : rows(h)===built.keys.length, 'open: every big play, the biggest marked, and a way back');
chk(/onclick="laSwingScrub\(\d+\)"/.test(h), 'a row takes the chart to its moment');
app.laState.swingAll=false;

console.log('=== the highlight popup can be put away ===');
// A class that sets display beats the bare hidden attribute, so every element this code hides
// with .hidden needs its own [hidden] rule — without it the popup stays up for good.
const css=fs.readFileSync(require('path').join(__dirname,'..','src','css','72-inseason.css'),'utf8');
chk(/\.la-swing-callout\{[^}]*display:flex/.test(css) && /\.la-swing-callout\[hidden\]\{display:none;?\}/.test(css), 'the popup sets display:flex, so it carries a [hidden]{display:none} rule of its own');
chk(/function laSwingCalloutArm\(/.test(code) && /LA_SWING_CALLOUT_MS/.test(code) && /key==='Escape'/.test(code), 'and it goes on a tap elsewhere, on Escape, and by itself after a few seconds');
chk(/function laSwingRedraw\(/.test(code) && /ResizeObserver/.test(code), 'the chart is redrawn at its card\'s width when the card is resized');
console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'SOME FAILED'}`);
if(pass!==total) process.exit(1);
