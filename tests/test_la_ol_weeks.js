// Leagues · O-Line on the shared week card. The boards' stretch is the app's league-wide
// week window (ADV_LEAGUE_RANGE_KEY — the card on the Rankings board and the Defenses lens):
// a span, or picked weeks, cut to the weeks the ol_weekly block holds; picks win over the
// span; the whole season means no stretch and a best-to-worst ranking. "Last 4 wks" is one
// tap and a second tap gives the season back. Dragging a thumb moves nothing until it is let
// go; the stretch table is the exact recompute over those weeks.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},appendChild(){},insertAdjacentHTML(){},remove(){},getAttribute(){return null}};return elStore[id];}
global.document={getElementById:mkEl,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>mkEl('x'+Math.random()),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){}};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};global.confirm=()=>1;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.AbortController=class{constructor(){this.signal={}}abort(){}};
global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};global.fetch=()=>Promise.reject(new Error('offline'));
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`
  toast=function(){};
  let rerenders=0, renders=0;
  laRerenderKeepScroll=()=>{ rerenders++; };
  renderContent=()=>{ renders++; };
  return { weeks:laOlWeeks, held:_laOlHeld, card:laOlWeekCardHTML, drag:laOlWeekDrag, commit:laOlWeekCommit, reset:laOlWeekReset, last:laOlLast, lastOn:laOlLastIsOn,
    form:_laOlForm, boards:_laOlFormBoards, pane:laOlineView, range:_advComputeOlRangeTables, score:_rbRunScoreAndRankFromTable, dvpWeeks:laDvpWeeks,
    TC_SEASON, KEY:ADV_LEAGUE_RANGE_KEY, setNV:(n)=>{ NFLVERSE=n; }, clear:()=>{ _advOlRangeCache={}; }, cache:()=>_advOlRangeCache, setInseason:(x)=>{ TC_INSEASON=x; },
    get:()=>getSharedWeekRange(ADV_LEAGUE_RANGE_KEY, '2026'), set:(a,b)=>setSharedWeekRange(ADV_LEAGUE_RANGE_KEY, '2026', a, b), pick:(w)=>setSharedWeekPicks(ADV_LEAGUE_RANGE_KEY, '2026', w),
    picks:()=>[...weekPicks(ADV_LEAGUE_RANGE_KEY, '2026')], rerenders:()=>rerenders, el:(id)=>document.getElementById(id) };
`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};

const pass_cols=['dropbacks','designed_rushes','sacks','times_pressured','times_hit','times_hurried','times_blitzed','non_qb_sacks','no_blitz_pressures','pocket_time_w','pocket_time_att'];
const run_cols=['designed_rushes','stuffed','explosive','rush_yards','ybc','yac','broken_tackles','rush_first_downs','ngs_att','roe_w','box8_w','tlos_w','rush_successes','rush_rb_att'];
const good=[30, 2, 8, 220, 80, 110, 1, 12, 30, 18, 200, 40, 20, 30];
const mid =[30, 6, 4, 150, 50, 70,  4, 6,  30, 10, 300, 60, 11, 30];
const bad =[30, 10,1, 90,  25, 30,  8, 2,  30, 3,  400, 90, 4,  30];
const flatPass=[30,30,2,8,3,4,8,1,2,60,25];
const team=(rows)=>({ pass: rows.map(()=>flatPass), run: rows });
// Six weeks held. KC opens holes early and stops; SEA is ordinary except for two big weeks
// (2 and 5); DEN is the same line every week.
const pack={weeks:[1,2,3,4,5,6], pass_cols, run_cols, teams:{
  KC:  team([good,good,bad,bad,bad,bad]),
  SEA: team([mid,good,mid,mid,good,mid]),
  DEN: team([mid,mid,mid,mid,mid,mid]),
}};
app.setNV({'2026':{ol_weekly:pack, team:{}}}); app.clear();
app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=7;   // six weeks played
app.setInseason({v:1, season:2026, weeks:[1,2,3,4,5,6], asof:'x', schedule:{}, def_vs_pos:{cols:[], teams:{}}});
const KEY=app.KEY;

console.log('=== the whole season ===');
app.set(1,18); app.pick(null);
chk(JSON.stringify(app.held())==='[1,2,3,4,5,6]', 'the weeks on offer are the ones the block holds, up to the week played');
chk(app.weeks()===null, 'weeks 1–18 on the card: no stretch');
app.set(1,6); chk(app.weeks()===null, 'weeks 1–6 is every held week: still the season'); app.set(1,18);
let F=app.form(app.weeks());
chk(F && F.length===3 && F.every(t=>t.lo===1 && t.hi===6 && t.weeks===null && t.dRunRk===0), 'the rows run through week 6 and nothing moves against itself');
let h=app.boards();
chk(/O-LINE · RUN BLOCKING · THRU WK 6/.test(h) && /BEST/.test(h) && /WORST/.test(h) && !/SURGING/.test(h), 'the boards: the season so far, best to worst');
chk(/la-ol-last/.test(h) && !/la-ol-last active/.test(h) && /onclick="laOlLast\(4\)"/.test(h), 'with more than four weeks held a Last 4 chip rides the subtitle, off');
let card=app.card();
chk(/week-range-card/.test(card) && /data-wr-team="__LEAGUE__"/.test(card) && /data-wr-season="2026"/.test(card), 'the shared week card, on the league-wide key for the season in progress');
chk(/id="ol-wr-lo-__LEAGUE__">1</.test(card) && /id="ol-wr-hi-__LEAGUE__">6</.test(card) && /of 6 played/.test(card), 'its ids carry the ol-wr prefix; the thumbs are held to the six weeks played');
chk(/laOlWeekDrag\('lo',this.value\)/.test(card) && /laOlWeekDrag\('hi',this.value\)/.test(card) && /onchange="laOlWeekCommit\(\)"/.test(card) && !/Reset to full season/.test(card), 'this view\'s handlers; no reset link while the whole season is on');
chk(/wr-week-rail/.test(card) && /weekPickToggle\('__LEAGUE__',3,event,'2026'\)/.test(card), 'the week-number rail, each played week a tap that picks it');
const pv=app.pane({});
chk(pv.indexOf('la-ol-weeks')>=0 && pv.indexOf('la-ol-weeks')<pv.indexOf('O-LINE · RUN BLOCKING') && /laoline/.test(pv), 'the pane: the card above the boards, the info button below');

console.log('=== Last 4 ===');
const r0=app.rerenders();
app.last(4);
chk(JSON.stringify(app.weeks())==='[3,4,5,6]' && app.lastOn(4) && app.get().join()==='3,6' && app.rerenders()===r0+1, 'one tap: the four latest weeks held, written to the shared store, one repaint');
chk(JSON.stringify(app.dvpWeeks())==='[3,4,5,6]', 'the Defenses lens reads the same window');
F=app.form(app.weeks());
const kc=F.find(t=>t.tm==='KC');
chk(kc.lo===3 && kc.hi===6 && kc.runR.rank===3 && kc.dRunRk===kc.runA.rank-kc.runR.rank, 'the stretch column is weeks 3–6: the line that stopped opening holes is last in it');
const direct=app.score(app.range('2026', 3, 6, new Set([3,4,5,6])).runTbl, 'KC');
chk(Math.abs(direct.score-kc.runR.score)<1e-9 && direct.rank===kc.runR.rank, 'and it is the exact recompute over those weeks');
h=app.boards();
chk(/O-LINE · RUN BLOCKING · WKS 3–6/.test(h) && /SURGING/.test(h) && /SLIPPING/.test(h) && /4 weeks vs the season thru wk 6/.test(h) && /la-ol-last active/.test(h), 'the boards split surging from slipping over wks 3–6, the chip lit');
chk(/Reset to full season/.test(app.card()) && /laOlWeekReset\(\)/.test(app.card()), 'the card offers the season back');
app.last(4);
chk(app.weeks()===null && app.get().join()==='1,18' && !/la-ol-last active/.test(app.boards()), 'a second tap gives the season back');

console.log('=== the thumbs ===');
app.drag('lo','5'); app.drag('hi','99');
chk(app.get().join()==='1,18' && app.weeks()===null, 'dragging does not move the window');
chk(app.el('ol-wr-lo-__LEAGUE__').textContent===5 && app.el('ol-wr-hi-__LEAGUE__').textContent===6, 'but the card\'s labels follow the thumb, held to the weeks played');
const r1=app.rerenders();
app.commit();
chk(app.get().join()==='5,6' && JSON.stringify(app.weeks())==='[5,6]' && app.rerenders()===r1+1, 'letting go commits it (clamped) and repaints once');
h=app.boards();
chk(/WKS 5–6/.test(h) && /2 weeks is a small sample/.test(h), 'two weeks: the boards say so');
app.reset();
chk(app.weeks()===null && app.get().join()==='1,18', 'reset: the whole season');

console.log('=== picked weeks win over the span ===');
app.set(2,5); app.pick([2,5]);
chk(JSON.stringify(app.weeks())==='[2,5]', 'weeks 2 and 5 picked: the stretch is those two, not the span 2–5');
F=app.form(app.weeks());
const sea=F.find(t=>t.tm==='SEA');
chk(sea.lo===2 && sea.hi===5 && JSON.stringify(sea.weeks)==='[2,5]' && sea.runR.rank===1, 'the line with the two big weeks leads the picked stretch');
chk(!!app.cache()['2026:2-5:p2,5'], 'the recompute was asked for exactly those weeks');
h=app.boards();
chk(/O-LINE · RUN BLOCKING · WKS 2, 5/.test(h) && /2 weeks vs the season/.test(h), 'the title names the picked weeks');
card=app.card();
chk(/Picked weeks: <b>wk 2, 5<\/b>/.test(card) && /wr-picked/.test(card), 'the card shows the picks, ringed on the rail');
app.pick([9,12]);
chk(app.weeks()===null, 'picks the block does not hold (unplayed weeks) leave no stretch: the season');
app.pick(null); app.set(1,18);

console.log('=== without the block ===');
app.setNV({'2026':{}}); app.clear();
chk(app.held().length===0 && app.weeks()===null && app.card()==='' && app.boards()==='', 'no weekly block: no weeks, no card, no boards');
app.set(3,6);
chk(app.weeks()===null, 'a window set elsewhere is no stretch here until the block lands');
app.set(1,18);

console.log(`\n${pass}/${total} passed`);
process.exit(pass===total?0:1);
