// The Game Center's scoreboard read can FAIL — ESPN's edge answers some networks (a VPN's
// exit, a content blocker) with a 403 that carries no CORS header, so the fetch rejects.
// The list used to sit on "loading games…" for good. It must say the read failed, offer a
// retry, pick the games up when a later read lands, and repaint when the live board lands.
const elStore={};
const mkCls=()=>({_s:new Set(),add(...c){c.forEach(x=>this._s.add(x));},remove(...c){c.forEach(x=>this._s.delete(x));},toggle(c,on){ if(on===undefined) on=!this._s.has(c); on?this._s.add(c):this._s.delete(c); return on; },contains(c){return this._s.has(c);}});
function mkEl(id){if(!elStore[id])elStore[id]={id,innerHTML:'',hidden:false,style:{},dataset:{},classList:mkCls(),setAttribute(){},getAttribute(){return '';},appendChild(){},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},getBoundingClientRect(){return {height:300,width:390,right:390};}};return elStore[id];}
const main={appendChild(el){ elStore[el.id]=el; }};
const body={appendChild(el){ elStore[el.id]=el; },classList:mkCls(),style:{}};
global.document={getElementById:(id)=>mkEl(id),querySelector:(q)=>q==='.main'?main:null,querySelectorAll:()=>[],createElement:()=>({id:'',className:'',innerHTML:'',hidden:false,style:{},classList:mkCls(),appendChild(){},querySelector:()=>null,querySelectorAll:()=>[]}),body,documentElement:{style:{},classList:mkCls()},addEventListener(){},visibilityState:'visible'};
global.window={addEventListener(){},removeEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}}),innerWidth:390,innerHeight:780,setTimeout:(fn,ms)=>{ const t=setTimeout(fn,ms); if(t&&t.unref) t.unref(); return t; }};global.Chart=function(){return{destroy(){}}};global.confirm=()=>1;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.AbortController=class{constructor(){this.signal={}}abort(){}};
global.requestAnimationFrame=(fn)=>setTimeout(fn,0);global.cancelAnimationFrame=(id)=>clearTimeout(id);
global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};global.fetch=()=>Promise.reject(new Error('offline'));
const fs=require('fs');const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`
  toast=function(){};
  fetchWeekStats=async()=>[];
  const BOARD={events:[{id:'9',date:'2026-12-11T01:15Z',competitions:[{status:{type:{state:'post',shortDetail:'Final'}},competitors:[{homeAway:'home',team:{abbreviation:'NE'},score:'9',records:[{type:'total',summary:'8-5'}]},{homeAway:'away',team:{abbreviation:'MIN'},score:'7',records:[{type:'total',summary:'6-7'}]}]}]},
    {id:'10',date:'2026-12-13T18:00Z',competitions:[{status:{type:{state:'pre',shortDetail:'12/13 - 1:00 PM EST'}},competitors:[{homeAway:'home',team:{abbreviation:'CIN'},score:'0',records:[]},{homeAway:'away',team:{abbreviation:'KC'},score:'0',records:[]}]}]}]};
  let mode='fail', calls=0;
  sleeperFetch=async(url)=>{ if(/scoreboard/.test(url)){ calls++; if(mode==='fail') throw new TypeError('Failed to fetch'); if(mode==='empty') return {events:[]}; return BOARD; } throw new Error('x'); };
  hasSeasonStarted=()=>true; TC_SEASON.year=2026; TC_SEASON.phase='regular'; TC_SEASON.week=14; TC_SEASON.displayWeek=14; isMobileTeamPickerLayout=()=>true;
  sleeperPlayers={}; leagueSnapshot=null; renderContent=()=>{}; syncAppChrome=()=>{};
  _gcd.tab='stats'; _gcd.side='fantasy';
  return { html:()=>gcHTML(true), setMode:(m)=>{ mode=m; }, calls:()=>calls, gc:()=>_gc, tb:()=>_tcBoard, retry:gcRetryBoard, fail:gcBoardFail, list:gcListHTML,
    setWeek:(w)=>{ _gc.week=w; }, setPhase:(p)=>{ currentPhase=p; }, landed:tcBoardLanded, parse:tcParseBoard, board:()=>BOARD,
    spyRender:()=>{ let n=0; const was=renderGamesView; renderGamesView=function(){ n++; }; return { n:()=>n, restore:()=>{ renderGamesView=was; } }; } };
`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const settle=()=>new Promise(r=>setTimeout(r,25));
(async()=>{
  console.log('=== the scoreboard read fails: the list says so and offers a retry ===');
  let h=app.html();
  chk(/loading games…/.test(h) && !/gc-boarderr/.test(h), 'before the read answers: loading games…');
  await settle(); h=app.html();
  chk(/gc-boarderr/.test(h) && /Couldn’t reach ESPN’s scoreboard/.test(h) && !/loading games…/.test(h), 'the read failed: the list names the failure, not "loading games…"');
  chk(/onclick="gcRetryBoard\(event\)"/.test(h), 'a Try again button');
  chk(app.fail(14) && app.fail(14).n>=1, 'the failure is remembered for the week');
  const c0=app.calls(); app.html(); app.html(); await settle();
  chk(app.calls()===c0, 'repaints inside the pause do not hammer ESPN');

  console.log('=== Try again: the read goes out at once; a good answer shows the games ===');
  app.setMode('ok'); app.retry(); await settle(); h=app.html();
  chk(app.calls()>c0, 'the retry reads the scoreboard again');
  chk(/gcPick\('MIN@NE'\)/.test(h) && /gcPick\('KC@CIN'\)/.test(h) && !/gc-boarderr/.test(h) && !/loading games…/.test(h), 'the games are listed and the error is gone');
  chk(!app.fail(14), 'the failure is forgotten once a read lands');

  console.log('=== another week that fails, then a week with no games ===');
  app.setMode('fail'); app.setWeek(15); app.html(); await settle(); h=app.html();
  chk(/gc-boarderr/.test(h), 'week 15 failing: the error, for that week');
  app.setWeek(14); h=app.html();
  chk(/gcPick\('MIN@NE'\)/.test(h) && !/gc-boarderr/.test(h), 'week 14 still shows its games');
  app.setMode('empty'); app.setWeek(16); app.html(); await settle(); h=app.html();
  chk(/no games this week/.test(h) && !/loading games…/.test(h) && !/gc-boarderr/.test(h), 'ESPN answering with no events reads "no games this week"');

  console.log('=== the list markup ===');
  chk(/\(3 tries\)/.test(app.list(null, null, {n:3})), 'repeated failures count the tries');
  chk(app.list(null, null, null)==='<div class="ld-empty">loading games…</div>', 'no failure, no games yet: loading');

  console.log('=== the live board landing repaints the Games view (no game picked yet) ===');
  app.setPhase('Games'); app.gc().game=null;
  const spy=app.spyRender();
  app.tb().teams=app.parse(app.board()); app.tb().sig=''; app.landed();
  chk(spy.n()>=1, 'tcBoardLanded repaints the Game Center when the board first lands');
  spy.restore();
  console.log(`\n${pass}/${total} passed`);
  process.exit(pass===total?0:1);
})();
