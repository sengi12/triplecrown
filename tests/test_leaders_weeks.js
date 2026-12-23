// Leaders over a stretch of weeks. In Season mode the list follows the app's league-wide week
// window (ADV_LEAGUE_RANGE_KEY — the card on the Rankings board and the Leagues lenses): narrow
// it and the list is the points over those weeks, from the league window pool the rank chips
// build (64-pcard-rank.js), its rows mapped to the panel's records. Nothing is fetched until
// a window is set; the season list stands while a window's pool loads; the card is compact
// in the sidebar and whole once the panel is wide; a window moved on another card repaints.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={id,innerHTML:'',textContent:'',hidden:false,style:{},dataset:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},setAttribute(){},getAttribute(){return '';},appendChild(){},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){}};return elStore[id];}
const main={appendChild(el){ elStore[el.id]=el; }};
global.document={getElementById:(id)=>mkEl(id),querySelector:(q)=>q==='.main'?main:null,querySelectorAll:()=>[],createElement:()=>({id:'',className:'',innerHTML:'',hidden:false,style:{},classList:{add(){},remove(){}},appendChild(){}}),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){},visibilityState:'visible'};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}}),innerWidth:1200};global.Chart=function(){return{destroy(){}}};global.confirm=()=>1;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.AbortController=class{constructor(){this.signal={}}abort(){}};
global.localStorage={getItem:()=>null,setItem(){},removeItem(){}};global.fetch=()=>Promise.reject(new Error('offline'));
const fs=require('fs');const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`
  toast=function(){};
  let fetches=[], ensured=[], renders=0, landed={};
  const wkRows={QB:[{player_id:'q2',team:'NE',position:'QB',player:{first_name:'Drake',last_name:'Maye'},stats:{gp:1,pass_yd:350,pass_td:4}}], RB:[], WR:[], TE:[]};
  fetchWeekStats=async(season,wk,pos)=>{ fetches.push(wk+':'+pos); return wkRows[pos]||[]; };
  liveSeasonRowsThroughWeek=async(season,wk)=>{ fetches.push('season:'+wk); return [{player_id:'q2',team:'NE',position:'QB',player:{first_name:'Drake',last_name:'Maye'},stats:{gp:6,pass_yd:1800,pass_td:15,pass_int:4}},{player_id:'w1',team:'SEA',position:'WR',player:{first_name:'Jaxon',last_name:'Smith-Njigba'},stats:{gp:6,rec:40,rec_yd:620,rec_td:5}}]; };
  ensureLeagueWindowPool=async(season,weeks)=>{ const k=season+':'+weeks.join(','); ensured.push(k); if(landed[k]){ _lgWindowPools[k]=landed[k]; return landed[k]; } return null; };
  renderContent=()=>{ renders++; };
  sleeperPlayers={q2:{years_exp:1,first_name:'Drake',last_name:'Maye'}, r1:{years_exp:2,first_name:'Kenneth',last_name:'Walker'}, w1:{years_exp:2}};
  hasSeasonStarted=()=>true; TC_SEASON.year=2026; TC_SEASON.phase='regular'; TC_SEASON.week=6;
  isMobileTeamPickerLayout=()=>false;
  return { render:renderLeaders, html:()=>document.getElementById('leaders').innerHTML, setPos:ldSetPos, setWeek:ldSetWeek, panel:ldPanelHTML,
    win:ldWindow, winOn:ldWindowOn, key:ldKey, label:ldWindowLabel, recs:ldRecordsFromPool, points:ldPoints, stat:ldStat, drag:ldWeekDrag, commit:ldWeekCommit, reset:ldWeekReset, sync:ldWindowSync,
    fetches:()=>fetches, ensured:()=>ensured, renders:()=>renders, land:(k,pool)=>{ landed[k]=pool; }, pools:()=>_lgWindowPools, clearPools:()=>{ _lgWindowPools={}; },
    TC_SEASON, KEY:ADV_LEAGUE_RANGE_KEY, state:()=>_ld, calc:calcFpts, scoring:scoringSettings, el:(id)=>document.getElementById(id),
    get:()=>getSharedWeekRange(ADV_LEAGUE_RANGE_KEY, '2026'), set:(a,b)=>setSharedWeekRange(ADV_LEAGUE_RANGE_KEY, '2026', a, b), pick:(w)=>setSharedWeekPicks(ADV_LEAGUE_RANGE_KEY, '2026', w),
    setWidth:(px)=>{ document.getElementById('leaders').style.width=px+'px'; } };
`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const settle=()=>new Promise(r=>setTimeout(r,15));
const Z={passing_yards:0,passing_tds:0,passing_attempts:0,passing_completions:0,interceptions_thrown:0,rushing_yards:0,rushing_tds:0,rushing_attempts:0,receiving_yards:0,receiving_tds:0,receptions:0,receiving_targets:0,fumbles_lost:0,two_point_conversions:0,games:0};
const row=(id,name,pos,team,o)=>Object.assign({player_id:id,name,pos,team}, Z, o||{});
const pool345=[ row('q2','Drake Maye','QB','NE',{passing_yards:600,passing_tds:6,interceptions_thrown:1,passing_attempts:90,passing_completions:60,games:3}),
  row('r1','r1','RB','SEA',{rushing_yards:240,rushing_tds:2,rushing_attempts:50,receptions:6,receiving_yards:40,games:3}),      // no name on the rows: the player DB names him
  row('x9','Nobody Idle','WR','LV',{games:0}) ];
(async()=>{
  console.log('=== the season, with the card ===');
  app.set(1,18); app.pick(null); app.setWidth(200);
  app.setWeek('season'); await settle();
  let h=app.html();
  chk(app.fetches().some(f=>f==='season:6') && app.ensured().length===0, 'the season list is the season builder; no window, no window pool asked for');
  chk(app.win()===null && app.winOn()===null && app.key()==='2026|season', 'weeks 1–18 is the season');
  chk(/ld-weeks ld-weeks-compact/.test(h) && /week-range-card/.test(h) && /id="ld-wr-lo-__LEAGUE__">1</.test(h) && /id="ld-wr-hi-__LEAGUE__">6</.test(h), 'the shared week card in the panel, compact at the sidebar\'s width, ids with the ld-wr prefix, thumbs held to week 6');
  chk(!/wr-week-rail/.test(h) && !/Reset to full season/.test(h) && /ldWeekDrag\('lo',this.value\)/.test(h) && /onchange="ldWeekCommit\(\)"/.test(h), 'compact: no rail of week numbers; this panel\'s handlers');
  chk(/D\. Maye/.test(h) && /Smith-Njigba/.test(h), 'the season rows are on the list');
  app.setWidth(620); app.render(); await settle(); h=app.html();
  chk(/ld-weeks"/.test(h) && !/ld-weeks-compact/.test(h) && /wr-week-rail/.test(h) && /weekPickToggle\('__LEAGUE__',3,event,'2026'\)/.test(h), 'dragged wide the card is whole: the rail, each played week a tap');
  app.set(1,6); chk(app.win()===null, 'weeks 1–6 is every week so far: the season'); app.set(1,18);
  chk(/ld-weeks/.test(app.panel(400,'',true,false)) && !/ld-weeks-compact/.test(app.panel(400,'',true,false)) && /ld-weeks-compact/.test(app.panel(399,'',true,false)), 'the whole card from 400px');
  chk(!/ld-weeks-compact/.test(app.panel(390,'',true,true)) && /wr-week-rail/.test(app.panel(390,'',true,true)), 'the phone\'s sheet gets the whole card (its own compact form is CSS)');

  console.log('=== a window: the pool, mapped ===');
  const f0=app.fetches().length;
  app.set(3,5); app.render(); await settle(); h=app.html();
  const w=app.win();
  chk(w && w.key==='2026:3,4,5' && w.lo===3 && w.hi===5 && app.key()==='2026|2026:3,4,5', 'weeks 3–5 is a window');
  chk(app.ensured().join()==='2026:3,4,5' && app.fetches().length===f0, 'the window pool is asked for; nothing else is fetched');
  chk(/Drake Maye/.test(h) && /Smith-Njigba/.test(h) && /week-range-loading/.test(h) && /· wks 3–5/.test(h) && /Reset to full season/.test(h), 'the season list stands while the pool loads; the card says loading and the scoring line names the weeks');
  app.land('2026:3,4,5', pool345);
  app.render(); await settle(); h=app.html();
  chk(app.state().key==='2026|2026:3,4,5' && app.state().rows.length===2, 'the pool landed: two records (a player with no games in the window is not one)');
  chk(/Drake Maye/.test(h) && /Kenneth Walker/.test(h) && !/Smith-Njigba/.test(h) && !/Nobody/.test(h), 'the list is the window: the back the pool did not name is named from the player DB');
  const recs=app.recs(pool345), q=recs.find(r=>r.pid==='q2'), r=recs.find(r=>r.pid==='r1');
  chk(q.games_played===3 && q.stats.passing_yards===600 && q.stats.passing_touchdowns===6 && q.stats.interceptions_thrown===1 && r.stats.rushing_touchdowns===2 && r.stats.receptions===6, 'the pool\'s totals in the record\'s stat names');
  chk(app.stat(q,'pass_td')===6 && app.stat(q,'pass_yd')===600 && app.stat(r,'rush_td')===2 && app.stat(r,'rec')===6 && app.stat(q,'cmp_att')===60, 'so the stat columns read them');
  const exp=app.calc({pos:'QB',passing_yards:600,passing_tds:6,interceptions_thrown:1,passing_attempts:90,passing_completions:60,rushing_yards:0,rushing_tds:0,rushing_attempts:0,receptions:0,receiving_yards:0,receiving_tds:0,receiving_targets:0,fumbles_lost:0,fumbles:0,two_point_conversions:0});
  chk(Math.abs(app.points(q)-exp)<1e-9 && exp>0, 'and the points are the window\'s totals under the loaded scoring');
  app.setPos('QB'); await settle(); h=app.html();
  chk(/<span class="ld-col[^"]*">600<\/span>/.test(h) && /<span class="ld-col[^"]*">6<\/span>/.test(h) && !/Kenneth Walker/.test(h), 'the QB filter: the window\'s passing yards and touchdowns in the columns');
  app.setPos('ALL');
  chk(app.label({weeks:[4]})==='wk 4' && app.label({weeks:[3,4,5]})==='wks 3–5' && app.label({weeks:[2,5]})==='wks 2, 5', 'how a window reads');

  console.log('=== picks win over the span, cut to the weeks reached ===');
  app.pick([2,4]);
  chk(app.win().key==='2026:2,4' && app.label(app.win())==='wks 2, 4', 'picked weeks are the window');
  app.pick([2,9]);
  chk(app.win().key==='2026:2' && app.label(app.win())==='wk 2', 'a week the season has not reached is dropped');
  app.pick(null); app.set(10,18);
  chk(app.win()===null, 'a span past the weeks reached is no window');
  app.set(1,18);

  console.log('=== the thumbs ===');
  app.set(3,5); app.render(); await settle();         // the wks 3–5 list (its pool landed above) is on screen
  chk(app.state().key==='2026|2026:3,4,5', 'the window list is on screen');
  app.drag('lo','4'); app.drag('hi','99');
  chk(app.get().join()==='3,5' && app.el('ld-wr-lo-__LEAGUE__').textContent===4 && app.el('ld-wr-hi-__LEAGUE__').textContent===6, 'dragging moves the labels (held to week 6), not the window');
  const n0=app.renders(), e0=app.ensured().length;
  app.commit(); await settle();
  chk(app.get().join()==='4,6' && app.win().key==='2026:4,5,6' && app.renders()===n0+1, 'letting go commits it and repaints the page once (the Rankings board reads the same window)');
  chk(app.ensured().slice(e0).join()==='2026:4,5,6' && app.state().rows && app.state().key==='2026|2026:3,4,5', 'its pool is asked for; the last list stands until it lands');
  const f1=app.fetches().length;
  app.reset(); await settle();
  chk(app.get().join()==='1,18' && app.win()===null && app.fetches().slice(f1).join()==='season:6' && app.state().key==='2026|season', 'reset: the season list again, from the season builder');

  console.log('=== a window moved on another card ===');
  app.set(3,5);                       // the Rankings card, a lens, the padlock…
  const e1=app.ensured().length;
  app.sync(); await settle(); h=app.html();
  chk(app.state().key==='2026|2026:3,4,5' && /Drake Maye/.test(h) && /· wks 3–5/.test(h), 'the repaint choke point brings the list onto the window');
  const e2=app.ensured().length; app.sync(); await settle();
  chk(app.ensured().length===e2 && app.state().key==='2026|2026:3,4,5', 'nothing happens when the window has not moved');

  console.log('=== one week: no window, no card ===');
  app.setWeek('5'); await settle(); h=app.html();
  chk(app.winOn()===null && app.key()==='2026|5' && !/ld-weeks/.test(h) && app.fetches().filter(f=>/^5:/.test(f)).length===4, 'a week is a week: the card is gone and Sleeper\'s week rows are pulled');
  app.setWeek('season'); await settle();
  chk(app.winOn() && app.winOn().key==='2026:3,4,5', 'back to the season: the window is still on');
  app.set(1,18);

  console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'FAILED'}`);
  process.exit(pass===total?0:1);
})();
