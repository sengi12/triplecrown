// The week slider's padlock. Closed, the window on screen is the window on every week card in
// the app, whatever the team or the season; a thumb dragged or a week picked anywhere moves
// the lock; a page's filtered numbers follow the window wherever it was moved; a click on
// open space no longer clears the picks; the lock survives a reload. Open, each card is its
// own again: the card it opened on holds still, the rest return to what they had.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},appendChild(){},insertAdjacentHTML(){},remove(){},getAttribute(){return null}};return elStore[id];}
global.document={getElementById:mkEl,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>mkEl('x'+Math.random()),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){}};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};
global.localStorage={_s:{},getItem(k){return Object.prototype.hasOwnProperty.call(this._s,k)?this._s[k]:null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};
global.fetch=()=>Promise.reject(new Error('offline'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`
  let renders=0, applied=[], resets=[];
  renderContent=()=>{ renders++; };
  renderWeekOpponentRail=()=>'';
  tcSeasonPlayedWeek=()=>18; tcSeasonMaxWeek=()=>18;
  initPassingShares=()=>{}; initRushingShares=()=>{};
  applyWeekRange=(team,lo,hi,weeks)=>{ applied.push([team,lo,hi,weeks?[...weeks].sort((a,b)=>a-b):null]); };
  resetWeekRange=(team)=>{ resets.push(team); };
  const realTimeout=setTimeout; setTimeout=(fn)=>{ fn(); return 0; };
  return {
    get:getSharedWeekRange, set:setSharedWeekRange, getPicks:getSharedWeekPicks, setPicks:setSharedWeekPicks, picks:weekPicks,
    locked:weekLocked, toggle:weekLockToggle, sig:weekFilterSig, card:weekRangeCardHTML, clickOff:weekPickClickOff,
    slider:weekRangeSliderHTML, rankWin:rankWeekWindow, forget:()=>{ _weekLock=undefined; },
    setSeason:(s)=>{ activeSeason=s; }, setTeam:(t)=>{ currentTeam=t; },
    proj:(t,st)=>{ userProj[t]=st; }, renders:()=>renders, applied:()=>applied, resets:()=>resets,
    league:ADV_LEAGUE_RANGE_KEY, store:()=>localStorage._s, setCards:(list)=>{ document.querySelectorAll=(sel)=>/week-range-card/.test(sel)?list:[]; },
  };
`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const L=app.league;
app.setSeason('2025'); app.setTeam('CIN');

console.log('=== unlocked: every card is its own ===');
app.set('CIN','2025',3,9); app.set(L,'2025',5,7);
chk(eq(app.get('CIN','2025'),[3,9]) && eq(app.get('BAL','2025'),[1,18]) && eq(app.get(L,'2025'),[5,7]) && eq(app.get('CIN','2024'),[1,18]), 'ranges stay per team, per season, with the league key apart');
chk(!app.locked() && !/wr-lock on/.test(app.card({team:'CIN',season:'2025',lo:3,hi:9,onDrag:()=>'',onCommit:'',onReset:''})) && /class="wr-lock"[^>]*aria-pressed="false"/.test(app.card({team:'CIN',season:'2025',lo:3,hi:9,onDrag:()=>'',onCommit:'',onReset:''})), 'the card carries an open padlock');
chk(app.store().tc_week_lock===undefined, 'nothing is stored while open');

console.log('\n=== locked on the Bengals, weeks 11-16: every card is weeks 11-16 ===');
app.set('CIN','2025',11,16);
const r0=app.renders(); app.toggle('CIN','2025',{stopPropagation(){}});
chk(app.locked() && app.renders()===r0+1, 'the padlock closes and the page redraws');
chk(eq(app.get('BAL','2025'),[11,16]) && eq(app.get('KC','2021'),[11,16]) && eq(app.get(L,'2025'),[11,16]) && eq(app.get(L,'2024'),[11,16]), 'another team, another season, the league key: all weeks 11-16');
chk(app.picks('BAL','2024').size===0 && app.getPicks(L,'2025')===null, 'no picks ride along when none were picked');
const saved=JSON.parse(app.store().tc_week_lock||'null');
chk(saved && saved.lo===11 && saved.hi===16 && saved.picks===null, 'the lock is written to localStorage');
const html=app.card({team:'BAL',season:'2024',lo:11,hi:16,onDrag:()=>'',onCommit:'',onReset:''});
chk(/week-range-card wr-locked/.test(html) && /class="wr-lock on"[^>]*aria-pressed="true"/.test(html) && /follow you to every page/.test(html), 'the Ravens\' card draws the closed padlock and says the weeks follow you');
const win=app.rankWin(false);
chk(win && win.lo===11 && win.hi===16 && win.weeks.length===6, 'the Rankings board windows to weeks 11-16 on the locked range');

console.log('\n=== moved while locked: the lock moves, and everyone with it ===');
app.set(L,'2025',12,14);
chk(eq(app.get('CIN','2025'),[12,14]) && eq(app.get('DAL','2023'),[12,14]) && JSON.parse(app.store().tc_week_lock).lo===12, 'a drag on the Rankings card moves the Bengals\' window and the stored lock');
app.setPicks('DAL','2023',[14,12,12]);
chk(eq([...app.picks('CIN','2025')],[12,14]) && eq(app.getPicks(L,'2025'),[12,14]) && eq(JSON.parse(app.store().tc_week_lock).picks,[12,14]), 'weeks picked on the Cowboys\' card are the picks on every card, deduped and sorted, and stored');
let cleared=false;
app.setCards([{getAttribute:(k)=>k==='data-wr-team'?'CIN':'2025'}]);
const off=app.clickOff({target:{closest:()=>null}});
chk(off===false && eq([...app.picks('CIN','2025')],[12,14]), 'a click on open space leaves locked picks alone');

console.log('\n=== the projections tabs rebuild their numbers for the window the lock holds ===');
app.proj('CIN',{weekFilter:[3,9],weekFilterSig:app.sig(3,9,null),weekFilterData:{x:1},weekFilterLoading:false,rushing:{},qbs:[]});
app.slider('CIN',{weekFilter:[3,9],weekFilterSig:app.sig(3,9,null),weekFilterData:{x:1},weekFilterLoading:false,rushing:{},qbs:[]});
let a=app.applied();
chk(a.length===1 && a[0][0]==='CIN' && a[0][1]===12 && a[0][2]===14 && eq(a[0][3],[12,14]), 'the Bengals\' slider, built for weeks 3-9, re-applies weeks 12-14 with the picks');
const stOk={weekFilter:[12,14],weekFilterSig:app.sig(12,14,[12,14]),weekFilterData:{x:1},weekFilterLoading:false,rushing:{},qbs:[]};
app.slider('CIN',stOk);
chk(app.applied().length===1, 'a slider whose numbers are already for the window does nothing');
app.set('CIN','2025',1,18); app.setPicks('CIN','2025',null);
app.slider('CIN',{weekFilter:[12,14],weekFilterSig:app.sig(12,14,[12,14]),weekFilterData:{x:1},weekFilterLoading:false,rushing:{},qbs:[]});
chk(eq(app.resets(),['CIN']), 'the window opened back to the season: the filtered numbers are let go');
app.set('CIN','2025',11,16);

console.log('\n=== a reload reads the lock back ===');
app.forget();
chk(app.locked() && eq(app.get('NYJ','2022'),[11,16]), 'the stored lock is the lock after a fresh start');
app.store().tc_week_lock='{"lo":9,"hi":4}'; app.forget();
chk(!app.locked() && eq(app.get('NYJ','2022'),[1,18]), 'a stored lock that makes no sense is ignored');
app.store().tc_week_lock='not json'; app.forget();
chk(!app.locked(), 'garbage in storage is ignored');
app.store().tc_week_lock=JSON.stringify({lo:11,hi:16,picks:[13]}); app.forget();
chk(app.locked() && eq([...app.picks('CIN','2025')],[13]), 'picks come back with the window');

console.log('\n=== unlocked on the Ravens: they hold still, the Bengals go back to their own ===');
app.toggle('BAL','2025',{stopPropagation(){}});
chk(!app.locked() && app.store().tc_week_lock===undefined, 'the padlock opens and the store is cleared');
chk(eq(app.get('BAL','2025'),[11,16]) && eq([...app.picks('BAL','2025')],[13]), 'the Ravens\' card keeps weeks 11-16 and the picked week 13');
chk(eq(app.get('CIN','2025'),[11,16]) && eq(app.get(L,'2025'),[5,7]) && eq(app.get('KC','2021'),[1,18]), 'the league card is back on weeks 5-7 and the Chiefs on the whole season');

console.log(`\nRESULT: ${pass}/${total} ${pass===total?'PASS':'FAIL'}`);
process.exit(pass===total?0:1);
