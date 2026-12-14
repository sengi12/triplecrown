// Rankings over a stretch of weeks, and pts/game ranked at the position on the team tabs.
// The board's rows take the window pool's totals (FPTS, VOR, pts/game, its rank among those
// with the games); nothing is fetched or recomputed until a window is set, the season board
// stands while a window loads, and the render cache keys on the window.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},appendChild(){},insertAdjacentHTML(){},remove(){},getAttribute(){return null}};return elStore[id];}
global.document={getElementById:mkEl,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>mkEl('x'+Math.random()),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){}};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};global.fetch=()=>Promise.reject(new Error('offline'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`
  let ensured=[], renders=0;
  ensureLeagueWindowPool=(s,w)=>{ ensured.push(s+':'+w.join(',')); return Promise.resolve(null); };
  fetchWeekStats=async()=>[];
  tcSeasonPlayedWeek=()=>PLAYED; let PLAYED=18;
  renderContent=()=>{ renders++; };
  return { avail:rankWeeksAvailable, win:rankWeekWindow, sig:rankWeekSig, apply:rankApplyWeekWindow, cell:rankFpgCellHtml, card:rankWeekCardHTML,
    drag:rankWeekDrag, commit:rankWeekCommit, reset:rankWeekReset, sortSync:rankWeekSortSync, key:rankingsRenderCacheKey,
    chip:leagueFptsPgChip, fpgOf:_lgFpgOf, stat:sidebarFptsStat,
    setSeason:(s)=>{ activeSeason=s; }, setPlayed:(n)=>{ PLAYED=n; }, setDraft:(d)=>{ draftId=d; },
    range:()=>getSharedWeekRange(ADV_LEAGUE_RANGE_KEY, String(activeSeason)), setRange:(a,b)=>setSharedWeekRange(ADV_LEAGUE_RANGE_KEY, String(activeSeason), a, b),
    pick:(w)=>setSharedWeekPicks(ADV_LEAGUE_RANGE_KEY, String(activeSeason), w),
    setPool:(k,p)=>{ _lgWindowPools[k]=p; _lgDistCache={}; _lgDistSig=null; }, clearPools:()=>{ _lgWindowPools={}; _lgDistCache={}; _lgDistSig=null; },
    ensured:()=>ensured, renders:()=>renders, sort:()=>[rankSortKey, rankSortDir], setSort:(k,d)=>{ rankSortKey=k; rankSortDir=d; },
    scoring:()=>scoringSettings, calc:calcFpts,
    seasonPool:(list)=>{ buildPlayerList=()=>list; _buildPlayerCache.list=list; _lgDistCache={}; _lgDistSig=null; }, setTeam:(t)=>{ currentTeam=t; }, teamRange:(t,a,b)=>setSharedWeekRange(t, String(activeSeason), a, b) };
`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};

const Z={passing_yards:0,passing_tds:0,passing_attempts:0,passing_completions:0,interceptions_thrown:0,rushing_yards:0,rushing_tds:0,rushing_attempts:0,receiving_yards:0,receiving_tds:0,receptions:0,receiving_targets:0,fumbles_lost:0,two_point_conversions:0};
const row=(id,name,pos,team,o)=>Object.assign({player_id:id,name,pos,team,fpts:999,vor:0}, Z, o||{});
const board=()=>[row('1','Alpha Back','RB','AAA',{rushing_yards:1500,rushing_tds:12}), row('2','Bravo Back','RB','BBB',{rushing_yards:900}), row('3','Charlie Back','RB','CCC',{rushing_yards:800}),
  row('4','Delta Wide','WR','AAA',{receiving_yards:1200}), row(null,'Echo Wide','WR','BBB',{receiving_yards:700}), row('6','Foxtrot Idle','WR','CCC',{receiving_yards:600})];
const pool=()=>[row('1','Alpha Back','RB','AAA',{rushing_yards:200,rushing_tds:1,games:4}), row('2','Bravo Back','RB','BBB',{rushing_yards:300,rushing_tds:3,fumbles_lost:1,games:4}),
  row('3','Charlie Back','RB','CCC',{rushing_yards:150,rushing_tds:2,games:1}), row('4','Delta Wide','WR','AAA',{receiving_yards:320,receptions:20,receiving_targets:30,games:4}),
  row('55','Echo Wide','WR','BBB',{receiving_yards:100,receptions:5,games:2}), row('6','Foxtrot Idle','WR','CCC',{games:0})];

console.log('=== when there is a window ===');
app.setSeason('proj'); chk(!app.avail(false) && app.win(false)===null && app.card(false)==='' && app.sig(false)==='', 'the projection board has no week card and no window');
app.setSeason('2026'); app.setPlayed(13);
chk(app.avail(false) && !app.avail(true), 'a real season has one; a team-scoped board leaves it to the team\'s own card');
chk(app.win(false)===null && app.sig(false)==='wk:all', 'no window until the card is narrowed');
chk(app.ensured().length===0, 'and nothing is fetched for it');
app.setDraft('d1'); chk(!app.avail(false), 'not while a draft is being followed'); app.setDraft(null);
app.setRange(1,18); chk(app.win(false)===null, 'weeks 1–18 is the season');
app.setRange(1,13); chk(app.win(false)===null, 'so is every week played so far');
app.setRange(10,18);
let w=app.win(false);
chk(w && w.key==='2026:10,11,12,13' && w.lo===10 && w.hi===13, 'a span stops at the last week played');
app.pick([3,7,15]); w=app.win(false);
chk(w.key==='2026:3,7' , 'picked weeks are the window (an unplayed one is dropped)');
app.pick(null); app.setRange(10,13);

console.log('=== the board over the window ===');
let all=board();
chk(app.apply(all, app.win(false))===null && app.ensured().join()==='2026:10,11,12,13', 'no pool yet: the season board stands and the pool is asked for once');
chk(all[0].fpts===999, 'the rows are untouched while it loads');
chk(/:0$/.test(app.sig(false)), 'the render cache key says the window has not landed');
const k0=app.key(false);
app.setPool('2026:10,11,12,13', pool());
chk(/:1$/.test(app.sig(false)) && app.key(false)!==k0, 'when it lands the key changes, so the board is rebuilt');
all=board(); const out=app.apply(all, app.win(false));
const by=(n)=>out.find(p=>p.name===n);
chk(out.length===5 && !by('Foxtrot Idle'), 'only those who played in the window are on the board');
chk(by('Alpha Back').rushing_yards===200 && by('Alpha Back').games===4, 'the stat columns are the window\'s totals');
const sc=app.scoring();
chk(Math.abs(by('Alpha Back').fpts-app.calc(by('Alpha Back')))<1e-9 && by('Alpha Back').fpts<100, 'FPTS is rescored from them under the league\'s settings');
chk(Math.abs(by('Bravo Back').fpts-(300/sc.rushing_yards_yardage*sc.rushing_yards_points+3*sc.rushing_touchdowns+sc.fumbles_lost))<1e-9, 'a lost fumble counts');
chk(Math.abs(by('Bravo Back').fpg-by('Bravo Back').fpts/4)<1e-9, 'points per game divides by the games he played in it');
chk(by('Bravo Back').pos_fpg_rank===1 && by('Alpha Back').pos_fpg_rank===2 && by('Alpha Back').pos_fpg_n===2, 'ranked at the position by points per game');
chk(by('Charlie Back').pos_fpg_rank===null && by('Charlie Back').fpg>by('Bravo Back').fpg, 'one big game out of four does not lead the table (a third of the most games to qualify)');
chk(by('Echo Wide').games===2 && by('Echo Wide').pos_fpg_rank===2, 'a row with no id matches by name and position');
chk(typeof by('Alpha Back').vor==='number' && by('Bravo Back').vor>by('Alpha Back').vor, 'VOR is recomputed on the window\'s points');
let c=app.cell(by('Bravo Back'));
chk(/class="c-fpg"/.test(c) && />RB1</.test(c) && /4g</.test(c) && /1st of 2 RBs in points per game over these weeks \(min 2 games\)/.test(c), 'the PTS/G cell: the number, the position rank, the games');
chk(!/pc-rank/.test(app.cell(by('Charlie Back'))) && /1g</.test(app.cell(by('Charlie Back'))), 'an unqualified player shows his number without a rank');

console.log('=== the card and the sort ===');
let card=app.card(false);
chk(/week-range-card/.test(card) && /rankWeekDrag\('lo',this.value\)/.test(card) && /onchange="rankWeekCommit\(\)"/.test(card) && /rankWeekReset\(\)/.test(card), 'the shared week card, with this board\'s handlers');
chk(/id="rk-wr-lo-/.test(card) && />10<\/b>/.test(card) && />13<\/b>/.test(card) && /wr-week-rail/.test(card), 'it shows the span and the tappable week rail');
app.setSort('ecr',-1); app.sortSync(false);
chk(app.sort()[0]==='fpg' && app.sort()[1]===-1, 'when the window lands the board sorts by points per game');
app.setSort('rushing_yards',-1); app.sortSync(false);
chk(app.sort()[0]==='rushing_yards', 'a header tapped after that is kept');
app.setSort('fpg',-1); const r0=app.renders(); app.reset();
chk(app.win(false)===null && app.renders()===r0+1, 'reset lifts the window and repaints once');
app.sortSync(false); chk(app.sort()[0]==='ecr', 'and the sort goes back to what it was');
app.drag('lo','5'); app.drag('hi','99');
chk(app.range().join()==='1,18', 'dragging does not move the window');
const r1=app.renders(); app.commit();
chk(app.range().join()==='5,13' && app.renders()===r1+1, 'letting go commits it (clamped to the weeks played) and repaints once');
app.reset(); app.clearPools();

console.log('=== pts/game at the position, on the team tabs ===');
const season=[row('1','A','RB','AAA',{rushing_yards:1700,games:17}), row('2','B','RB','BBB',{rushing_yards:850,games:17}), row('3','C','RB','CCC',{rushing_yards:400,games:2}),
  row('4','D','RB','DDD',{rushing_yards:340,games:17}), row('9','Q','QB','AAA',{passing_yards:4250,passing_tds:34,games:17}), row('8','R','QB','BBB',{passing_yards:2500,games:17})];
app.seasonPool(season); app.setTeam('AAA');
chk(Math.abs(app.fpgOf(season[0], false)-(1700/sc.rushing_yards_yardage)/17)<1e-9 && app.fpgOf({games:0}, false)===null, 'the pool\'s pts/game is the row\'s own formula; no games, no number');
let chip=app.chip('RB', 10, 17);
chk(/pc-rank/.test(chip) && />1st</.test(chip) && /1st of 3 RBs in pts\/game \(min 6 games\) league-wide/.test(chip), 'ranked against the position; a two-game back is not in the table');
chk(/>3rd</.test(app.chip('RB', 1.5, 17)) && app.chip('RB', 99, 2)==='', 'a back under the floor gets no chip');
chk(/of 2 QBs/.test(app.chip('QB', 20, 17)) && app.chip('K', 9, 17)==='' && app.chip('RB', null, 17)==='', 'quarterbacks rank among quarterbacks; nothing for a position without a pool');
app.teamRange('AAA', 10, 13);
chk(app.chip('RB', 10, 4)==='' , 'with the team\'s week filter on and its pool not landed, the chip stays blank rather than rank against the season');
app.setPool('2026:10,11,12,13', pool());
chip=app.chip('RB', 99, 4);
chk(/1st of 2 RBs in pts\/game \(min 2 games\)/.test(chip), 'once it lands the rank is over the same weeks');
const st=app.stat({games_played:4, pos:'RB', baseline_yards:300, baseline_tds:3, baseline_rec:0}, 'rush');
chk(/Pts\/G <b>/.test(st) && /pc-rank/.test(st), 'the Pts/G stat on a share row carries the chip');

console.log(`\n${pass}/${total} passed`);
process.exit(pass===total?0:1);
