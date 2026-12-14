// The top-level Advanced view (flat tabs, team jump, its own nav entry) and back/forward:
// every change of page is a history entry, a player card is one more, and settings are not.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={id,innerHTML:'',style:{},textContent:'',value:'',hidden:true,_cls:new Set(),classList:{add(){},remove(){},toggle(){} },children:[],appendChild(){},querySelectorAll:()=>[],querySelector:()=>null,setAttribute(k){ if(k==='hidden') this.hidden=true; },removeAttribute(k){ if(k==='hidden') this.hidden=false; },remove(){}};return elStore[id];}
['menuProjView','menuRankView','menuLeagueView','menuGamesView','menuAdvView','tabProj','tabRank','tabLeague','tabGames','tabAdv'].forEach(id=>{ const e=mkEl(id); e.on=new Set(); e.classList={toggle:(c,v)=>{ v?e.on.add(c):e.on.delete(c); },add:(c)=>e.on.add(c),remove:(c)=>e.on.delete(c)}; });
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){},classList:{add(){},remove(){},toggle(){}}},documentElement:{classList:{add(){},remove(){}},scrollHeight:0},addEventListener(){},visibilityState:'visible'};
// A browser history, enough of one: entries, an index, popstate on back/forward.
const H={stack:[null], i:0, pop:null};
global.history={ get state(){ return H.stack[H.i]; }, get length(){ return H.stack.length; },
  pushState(s){ H.stack=H.stack.slice(0,H.i+1); H.stack.push(s); H.i++; }, replaceState(s){ H.stack[H.i]=s; },
  back(){ if(H.i>0){ H.i--; H.pop && H.pop({state:H.stack[H.i]}); } }, forward(){ if(H.i<H.stack.length-1){ H.i++; H.pop && H.pop({state:H.stack[H.i]}); } } };
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener:(ev,fn)=>{ if(ev==='popstate') H.pop=fn; },scrollTo(){},innerWidth:1200,innerHeight:800,requestAnimationFrame:()=>0};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};
const fs=require('fs');
const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return {
  note:tcNavNote, snap:tcNavSnap, key:tcNavKey, apply:tcNavApply, canBack:tcNavCanBack, back:tcNavBack, nav:()=>_tcNav,
  cardOpened:tcNavCardOpened, cardClosed:tcNavCardClosed, pop:tcNavPop,
  advTab, advTabNow, tabs:renderCategoryTabs, jump:advTeamJumpHTML, gotoTeam:advGotoTeam, showAdv:showAdvancedView, sync:syncAppChrome,
  phase:()=>currentPhase, team:()=>currentTeam, table:()=>sharpTable, cat:()=>sharpCategory, chart:()=>_sosChartTab,
  set:(o)=>{ if('phase' in o) currentPhase=o.phase; if('team' in o) currentTeam=o.team; if('scope' in o) rankScope=o.scope; if('laTab' in o) laState.laTab=o.laTab; if('pane' in o) laState.seasonPane=o.pane; if('step' in o) laState.step=o.step; if('gc' in o) _gcm.tab=o.gc; if('card' in o) pcardOpen=o.card; },
  la:()=>laState, gcTab:()=>_gcm.tab, cardOpen:()=>pcardOpen,
  stub:()=>{ renderContent=()=>{ rendered++; tcNavNote(); }; renderSidebar=()=>{}; ensureTeam=()=>{}; renderSharpLeague=()=>{ tcNavNote(); }; closePlayerCard=(h)=>{ pcardOpen=false; closed.push(h===true); }; },
  setSOS:(s)=>{ SOS=s; } };
  var rendered=0, closed=[];`.replace('var rendered=0, closed=[];','') )();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
let closed=[];
// the stubs need shared counters: put them on global
global.rendered=0; global.closed=closed;
app.stub();

console.log('=== what counts as a page ===');
chk(app.key({phase:'Passing',team:'BUF'})==='team|BUF|Passing' && app.key({phase:'Rushing',team:'BUF'})!==app.key({phase:'Passing',team:'BUF'}), 'a team and its tab');
chk(app.key({phase:'Rankings',scope:'all',team:'BUF'})==='rankings' && app.key({phase:'Rankings',scope:'all',team:'KC'})==='rankings', 'the full rankings are one page whatever team is behind them');
chk(app.key({phase:'AdvancedLeague',adv:{table:'pace',cat:'offense'}})===app.key({phase:'AdvancedLeague',adv:{table:'offense',cat:'offense'}}), 'two stat tables in the same family are one page (a setting, not a place)');
chk(app.key({phase:'AdvancedLeague',adv:{table:'__sos__',chart:'power'}})==='adv|power' && app.key({phase:'AdvancedLeague',adv:{table:'__sos__',chart:'sos'}})==='adv|sos', 'Schedule, Power Score and Playoffs are pages');
chk(app.key({phase:'League',la:{step:'view',tab:'season',pane:'dvp'}})!==app.key({phase:'League',la:{step:'view',tab:'season',pane:'lineup'}}) && app.key({phase:'League',la:{step:'view',tab:'trade',pane:'dvp'}})===app.key({phase:'League',la:{step:'view',tab:'trade',pane:'lineup'}}), 'a League tab is a page; the Season pane only counts on the Season tab');
chk(app.key({phase:'Games',gc:{tab:'leaders'}})==='games|leaders', 'and the Games tabs');

console.log('=== entries ===');
app.set({phase:'Passing', team:'BUF', scope:'team'}); app.note();
chk(H.stack.length===1 && H.stack[0].tcNav.team==='BUF' && !app.canBack(), 'the first page replaces the entry the app loaded on — nothing to go back to');
app.note();
chk(H.stack.length===1, 'rendering the same page again adds nothing');
app.set({phase:'Rushing'}); app.note();
app.set({phase:'AdvancedLeague'}); app.advTab('playoffs');
chk(H.stack.length===3 && app.nav().key==='adv|playoffs' && app.canBack(), 'each new page is an entry');
chk(mkEl('tcBackBtn').hidden===false && mkEl('tcBackFab').hidden===false, 'and the back buttons show');
app.advTab('power'); app.set({phase:'Rankings', scope:'all'}); app.note();
chk(H.stack.length===5 && H.stack[4].idx===4, 'five pages deep');

console.log('=== back and forward ===');
history.back();
chk(app.phase()==='AdvancedLeague' && app.table()==='__sos__' && app.chart()==='power' && H.stack.length===5, 'Back: the Power Score page, and no new entry is written for it');
history.back();
chk(app.chart()==='playoffs', 'Back again: Playoffs');
history.back();
chk(app.phase()==='Rushing' && app.team()==='BUF', 'Back again: the Bills rushing page');
history.forward();
chk(app.phase()==='AdvancedLeague' && app.chart()==='playoffs', 'Forward returns');
history.back(); history.back();
chk(app.phase()==='Passing' && !app.canBack() && mkEl('tcBackBtn').hidden===true, 'at the first page the back buttons hide');
app.set({phase:'Receiving'}); app.note();
chk(H.stack.length===2, 'a new page after going back drops the forward entries, as a browser does');

console.log('=== a player card is an entry ===');
app.set({card:true}); app.cardOpened();
chk(H.stack.length===3 && history.state.tcCard===true && app.canBack(), 'opening a card adds one');
app.cardOpened();
chk(H.stack.length===3, 'moving from card to card does not stack more');
history.back();
chk(app.cardOpen()===false && global.closed.length===1 && global.closed[0]===true && app.phase()==='Receiving', 'Back closes the card and stays on the page');
app.set({card:true}); app.cardOpened(); app.set({card:false});
app.cardClosed();
setTimeout(()=>{
  chk(H.i===1 && !(history.state && history.state.tcCard), 'closing the card with its own button drops its entry');
  app.set({card:true}); app.cardOpened();
  app.set({phase:'Rankings', scope:'all'}); app.note();
  chk(H.stack.length===3 && !history.state.tcCard && app.nav().key==='rankings', 'leaving the page with a card up reuses the card\'s entry');

  console.log('=== restoring a League or Games page ===');
  app.apply({phase:'League', la:{step:'view', tab:'season', pane:'dvp'}});
  chk(app.phase()==='League' && app.la().laTab==='season' && app.la().seasonPane==='dvp' && app.la().step==='start', 'a League page comes back on its tab — and on the connect screen if the league is gone');
  app.apply({phase:'Games', gc:{tab:'leaders'}});
  chk(app.phase()==='Games' && app.gcTab()==='leaders', 'a Games page comes back on its tab');

  console.log('=== the Advanced view ===');
  app.setSOS({BUF:{rank:1}});
  app.set({phase:'AdvancedLeague'}); app.advTab('sos');
  let t=app.tabs();
  chk(/advTab\('sos'\)/.test(t) && /advTab\('power'\)/.test(t) && /advTab\('playoffs'\)/.test(t) && />Schedule</.test(t) && />Power Score</.test(t) && />Playoffs</.test(t), 'Schedule, Power Score and Playoffs sit in the top row');
  chk(/sr-cat active[^>]*advTab\('sos'\)/.test(t) && app.advTabNow()==='sos', 'the open page is the lit tab');
  app.advTab('playoffs');
  chk(app.table()==='__sos__' && app.chart()==='playoffs' && /sr-cat active[^>]*advTab\('playoffs'\)/.test(app.tabs()), 'one tap reaches the playoff picture');
  const j=app.jump();
  chk(/adv-team-jump/.test(j) && /optgroup label="AFC North"/.test(j) && (j.match(/<option value="[A-Z]{2,3}"/g)||[]).length===32, 'the team jump lists all 32 clubs by division');
  app.sync();
  chk(mkEl('tabAdv').on.has('active') && !mkEl('tabLeague').on.has('active') && mkEl('menuAdvView').on.has('active') && !mkEl('menuLeagueView').on.has('active'), 'Advanced lights its own nav button, not Leagues');
  app.set({phase:'League'}); app.sync();
  chk(!mkEl('tabAdv').on.has('active') && mkEl('tabLeague').on.has('active'), 'and Leagues lights its own');

  console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'FAILURES'}`);
  process.exit(pass===total?0:1);
}, 20);
