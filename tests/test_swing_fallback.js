// The win-chance chart when ESPN cannot be reached (it used to read "reading the week's
// board…" forever), an earlier season's board, background repaints held during a matchup
// swipe, and the phone Rankings table running to its card's edges.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',value:'',hidden:false,classList:{add(){},remove:()=>{},toggle(){},contains:()=>false},children:[],appendChild(){},querySelectorAll:()=>[],querySelector:()=>null};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}},addEventListener(){},visibilityState:'visible'};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){},matchMedia:()=>({matches:true})};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return {
  TC_SEASON, laState, _gc, _laSwing, laSwingSectionHTML, laSwingBoard, laSwingBoardFail, laSwingRetry, laSwingSeason, gcBoardKey,
  swiping:(v)=>{ _laMuSwiping=v; }, swipeEnd:()=>_laMuSwipeEnd(), held:()=>_laInsRerenderHeld, rerender:()=>_laInsRerender(),
  setPhaseVar:(p)=>{currentPhase=p;}, setSnapshot:(s)=>{leagueSnapshot=s;}, setRender:(f)=>{renderLeagueAnalyzer=f;},
  setFetch:(f)=>{sleeperFetch=f;}, setGcBoard:(f)=>{gcBoard=f;}, setHist:(f)=>{laHistoricalSeason=f;} };`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const tick=(ms)=>new Promise(r=>setTimeout(r,ms||5));

(async()=>{
app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=14;
app.setPhaseVar('League'); app.setSnapshot({provider:'sleeper', season:'2026', leagueId:'L', teamList:[]});
let renders=0; app.setRender(()=>{ renders++; });
const A={roster_id:1, starters:[], starters_points:[], points:0}, B={roster_id:2, starters:[], starters_points:[], points:0};

console.log('=== ESPN out of reach ===');
app.setGcBoard(()=>null);
let h=app.laSwingSectionHTML(12, A, B, {});
chk(/reading the week's board/.test(h) && !/Try again/.test(h), 'while the board is on its way the card says it is reading');
app._gc.fail={}; app._gc.fail[app.gcBoardKey(12)]={at:Date.now(), n:1, msg:'Failed to fetch'};
h=app.laSwingSectionHTML(12, A, B, {});
chk(/Couldn't reach ESPN/.test(h) && /laSwingRetry\(12\)/.test(h) && !/reading the week's board/.test(h), 'once the read has failed it says so and offers another go');
chk(/VPN/.test(h) && /scores above are not affected/.test(h), 'and names the usual cause without alarming about the scores');
const before=app._gc.fail[app.gcBoardKey(12)].at;
app.laSwingRetry(12);
chk(before>0 && app._gc.fail[app.gcBoardKey(12)].at===0, 'Try again clears the back-off so the next read goes out now');
delete app._gc.fail[app.gcBoardKey(12)];
app._laSwing.gaveUp={'2026|12':1};
h=app.laSwingSectionHTML(12, A, B, {});
chk(/Couldn't reach ESPN/.test(h), 'a wait that ran out with no answer at all ends the same way');
app.laSwingRetry(12);
chk(!app._laSwing.gaveUp['2026|12'], 'and Try again starts the wait over');

console.log('=== an earlier season of the league ===');
const urls=[]; let answer=()=>Promise.reject(new Error('blocked'));
app.setFetch((u)=>{ if(!/espn\.com/.test(String(u))) return Promise.reject(new Error('no net')); urls.push(String(u)); return answer(); });
app.setHist(()=>'2024');
chk(app.laSwingSeason()==='2024', 'the chart follows the season picked');
chk(app.laSwingBoard(5)===null && /dates=2024/.test(urls[0]||'') && /week=5/.test(urls[0]||''), 'it reads that year\'s scoreboard, not this year\'s');
await tick();
chk(app.laSwingBoardFail(5) && urls.length===1, 'a failed read is remembered');
h=app.laSwingSectionHTML(5, A, B, {});
chk(/Couldn't reach ESPN/.test(h) && urls.length===1, 'and shown, without hammering ESPN on every repaint');
answer=()=>Promise.resolve({events:[]});
app.laSwingRetry(5); app.laSwingBoard(5); await tick();
chk(urls.length===2 && app.laSwingBoard(5) && !app.laSwingBoardFail(5), 'Try again reads it afresh and the board lands');
app.setHist(()=>null);

console.log('=== repaints during a swipe ===');
renders=0; app.rerender(); await tick();
chk(renders===1, 'a background repaint normally goes through');
app.swiping(true); app.rerender(); await tick();
chk(renders===1 && app.held(), 'during a matchup swipe it is held, so the card is not swapped out mid-drag');
app.swipeEnd(); await tick();
chk(renders===2 && !app.held(), 'and runs once the swipe ends');

console.log('=== the phone rankings table ===');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
chk(/class="card card-flush rank-main-card"/.test(html), 'the rankings card is marked');
const m=html.match(/\.card\.card-flush\.rank-main-card\{padding:12px (\d+)px 0;\}\s*\.rank-main-card \.rank-table-wrap\{margin-left:-(\d+)px;margin-right:-(\d+)px;\}/);
chk(m && m[1]===m[2] && m[2]===m[3] && Number(m[1])<=8, 'on a phone the table\'s negative margin cancels the card\'s padding exactly');
chk(/\.la-mu-ghost\{position:absolute/.test(html) && /\.la-mu-swiping\{position:relative;overflow-x:clip;\}/.test(html), 'the neighbour card is positioned beside the hero and clipped to the page');

console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'SOME FAILED'}`);
process.exit(pass===total?0:1);
})();
