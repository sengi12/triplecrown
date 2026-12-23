// The player card over the shared week window. The game log dims the weeks outside the
// window and totals the ones inside (offense sums its rows; defenders rebuild their totals
// from the rows, rates the way the builder makes them; a D/ST sums its rows); the charts with
// a game picker offer the window as a choice that combines its games — counts add, ratings
// and NGS averages are weighted by attempts or targets, ranks are left out; the window reads
// through the shared store under the team in view (the league key with none), so the
// padlock reaches it; a reset lifts it. With no window, nothing changes, byte for byte.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={id,innerHTML:'',textContent:'',style:{},hidden:false,classList:{add(){},remove(){},toggle(){},contains(){return false}},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},appendChild(){},insertAdjacentHTML(){},remove(){},getAttribute(){return null},setAttribute(){}};return elStore[id];}
global.document={getElementById:mkEl,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>mkEl('x'+Math.random()),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){}};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};global.confirm=()=>1;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.AbortController=class{constructor(){this.signal={}}abort(){}};
global.localStorage={_s:{},getItem(k){return Object.prototype.hasOwnProperty.call(this._s,k)?this._s[k]:null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};
global.fetch=()=>Promise.reject(new Error('offline'));
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`
  let renders=0, resel=[], loads=[];
  toast=function(){};
  renderContent=()=>{ renders++; };
  pcardSelectSeason=(pid,s,pos)=>{ resel.push([pid,s,pos]); };
  pcardLoadStats=(m)=>{ loads.push(m); };
  _schemeIdentityRefresh=()=>{};
  pcardToken=1; pcardOpen=true;
  return {
    win:pcardWeekWindow, tag:pcardWeekTagHTML, reset:pcardWeekReset, winGames:pcardWinGames, chartSel:pcardChartSel, inSel:pcardGameInSel,
    wavg:pcardWAvg, wsum:pcardWSum, mapSel:pcardMapSel, selLabel:pcardSelLabel,
    rows:pcardSeasonRows, render:renderPcardSeason, totals:pcardSeasonTotals,
    chips:_pcardGameChips, setGame:setPcardChartGame, defGame:_pcardDefaultGame, game:()=>pcardChartGame, clearGames:()=>{ pcardChartGame={}; },
    ttWin:_ttWindowView, tt:_renderTargetTree, routes:renderPcardRoutes, qb:renderPcardQbPassing, rb:renderPcardRbFan, ngs:pcardNgsStrip, def:renderPcardDefWeekly, dst:_dstSeasonBlock,
    tmPlays:_tmPlays, qbPlays:_qbMapPlays, rbPlays:_rbMapPlays, qtr:_qtrShareSplits, routesAsSeason:_routeGamesAsSeason, duress:pcardQbDuressHTML,
    get:getSharedWeekRange, set:setSharedWeekRange, picks:setSharedWeekPicks, lock:weekLockToggle, locked:weekLocked, league:ADV_LEAGUE_RANGE_KEY,
    setSeason:(s)=>{ activeSeason=s; }, setTeam:(t)=>{ currentTeam=t; }, setPlayed:(n)=>{ tcSeasonPlayedWeek=()=>n; },
    setScoring:(s)=>{ scoringSettings=s; }, setFormat:(f)=>{ rankFormat=f; }, setNV:(n)=>{ NFLVERSE=n; }, setPlayers:(p)=>{ sleeperPlayers=p; },
    setState:(st)=>{ pcardState=st; }, setMode:(m)=>{ pcardStatsMode=m; }, setSel:(s)=>{ _pcardSeasonSel=s; }, setQbView:(v)=>{ pcardQbView=v; }, setRbView:(v)=>{ pcardRbView=v; }, setTtView:(v)=>{ pcardTargetView=v; },
    renders:()=>renders, resel:()=>resel, loads:()=>loads, TC_SEASON,
  };
`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const count=(h,re)=>(String(h).match(re)||[]).length;
app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=13;
app.setSeason('2025'); app.setTeam('CIN');
app.setScoring({passing_yards_yardage:25,passing_touchdowns:4,interceptions_thrown:-2,rushing_yards_yardage:10,rushing_touchdowns:6,receiving_yards_yardage:10,receptions:1,receiving_touchdowns:6,passing_attempts:0,fumbles_lost:-2});
app.setFormat('ppr');
const S='2025';

console.log('=== the window the card reads ===');
chk(app.win(S)===null && app.win('proj')===null, 'no window until a slider is narrowed; the projection view never has one');
app.set('CIN',S,1,18); chk(app.win(S)===null, 'weeks 1–18 is the season');
app.setPlayed(13); app.set('CIN',S,1,13); chk(app.win(S)===null, 'so is every week played so far'); app.setPlayed(18);
app.set('CIN',S,2,3);
let w=app.win(S);
chk(w && w.lo===2 && w.hi===3 && w.weeks.join()==='2,3' && w.label==='weeks 2–3' && w.team==='CIN' && w.has(3) && !w.has(4), 'a span on the team in view: weeks 2–3');
chk(app.win('2024')===null, 'another season is its own: no window there');
app.picks('CIN',S,[4,1]); w=app.win(S);
chk(w.weeks.join()==='1,4' && w.label==='wk 1, 4' && w.picks===true, 'picked weeks are the window, sorted, and say so');
app.picks('CIN',S,null); app.set('CIN',S,5,5); chk(app.win(S).label==='week 5', 'one week reads as one week');
app.set('CIN',S,1,18);
app.setTeam(''); app.set(app.league,S,6,9);
chk(app.win(S) && app.win(S).team===app.league && app.win(S).label==='weeks 6–9', 'with no team in view the card reads the league-wide window (a card opened from the Rankings board)');
app.set(app.league,S,1,18); app.setTeam('CIN');
app.set('BAL',S,11,16); app.lock('BAL',S,{stopPropagation(){}});
chk(app.locked() && app.win(S).label==='weeks 11–16' && app.win('2021').label==='weeks 11–16', 'the padlock\'s window reaches the card, whatever the team or the season');
chk(/pcard-week-tag locked/.test(app.tag(app.win(S))) && /padlock holds these weeks/.test(app.tag(app.win(S))), 'and the tag says the padlock holds them');
app.lock('BAL',S,{stopPropagation(){}}); chk(!app.locked() && app.win(S)===null, 'unlocked: the Bengals\' card is back on the season');

console.log('\n=== the game log ===');
const weekly={
  '1':{team:'CIN',opponent:'NE',is_away_team:false,stats:{gp:1,rec_tgt:8,rec:6,rec_yd:80,rec_td:1,rec_lng:30,off_snp:60,tm_off_snp:60,pos_rank_ppr:4}},
  '2':{team:'CIN',opponent:'KC',is_away_team:true,stats:{gp:1,rec_tgt:10,rec:7,rec_yd:120,rec_td:0,rec_lng:45,off_snp:60,tm_off_snp:60,pos_rank_ppr:9}},
  '3':{team:'CIN',opponent:'BAL',is_away_team:false,stats:{gp:1,rec_tgt:4,rec:2,rec_yd:20,rec_td:0,rec_lng:12,off_snp:60,tm_off_snp:60,pos_rank_ppr:60}},
  '4':{team:'CIN',opponent:'PIT',is_away_team:true,stats:{gp:0,off_snp:0,tm_off_snp:62}},
  '5':{team:'CIN',opponent:'CLE',is_away_team:false,stats:{gp:1,rec_tgt:9,rec:8,rec_yd:95,rec_td:2,rec_lng:28,off_snp:60,tm_off_snp:60,pos_rank_ppr:1}},
};
const rows=app.rows(weekly,'WR');
const h0=app.render(S, rows, 'WR');
chk(!/pcard-out-row|pcard-week-tag/.test(h0) && /4g</.test(h0), 'no window: no dimmed row, no tag, four games in the totals');
app.set('CIN',S,1,18); chk(app.render(S, rows, 'WR')===h0, 'weeks 1–18 renders byte for byte the same');
app.setPlayed(5); app.set('CIN',S,1,5); chk(app.render(S, rows, 'WR')===h0, 'so does a span over every week played'); app.setPlayed(18);
app.set('CIN',S,2,3);
let h=app.render(S, rows, 'WR');
chk(count(h,/pcard-out-row/g)===3 && /class="pcard-dnp-row pcard-out-row"/.test(h), 'weeks 1, 4 and 5 dim — the missed game among them — and weeks 2–3 do not');
chk(/pcard-week-tag/.test(h) && /pcard-week-lbl">weeks 2–3</.test(h) && /pcardWeekReset\('CIN','2025',event\)/.test(h), 'the title carries the window and its reset');
const tot=app.totals(rows.filter(r=>r.wk>=2 && r.wk<=3), 'WR');
chk(tot._games===2 && tot.re_yd===140 && tot.re_tar===14 && tot.re_lng===45, 'the totals are the two games inside: 140 yards on 14 targets, LNG the max of the two');
chk(/>2g</.test(h) && /2 games played in weeks 2–3/.test(h) && />140</.test(h) && !/>315</.test(h), 'the totals row shows them, not the season\'s 315');
chk(/weeks 2–3 total/.test(h) && !/season total/.test(h), 'and its note context names the window');
const fp=h.match(/pcard-fptsg" title="([^"]*)"/);
chk(fp && /over 2 games in weeks 2–3/.test(fp[1]) && />([\d.]+) pts\/g</.test(h) && Math.abs(parseFloat(h.match(/>([\d.]+) pts\/g</)[1])-((7+12)+(2+2))/2)<0.06, 'pts/g is the two games\' mean (19 and 4 PPR points → 11.5)');
chk(/Consistency D/.test(h) && /games played only, weeks 2–3\): 1\/2 games/.test(h) && /Consistency B/.test(h0), 'the consistency grade is over the window too (1 of 2 at the WR benchmark → D; the season, 3 of 4, graded B)');
app.set('CIN',S,6,9); h=app.render(S, rows, 'WR');
chk(count(h,/pcard-out-row/g)===5 && />0g</.test(h) && /no games played in weeks 6–9/.test(h) && !/pts\/g</.test(h), 'a window with none of his games: every row dims, the totals row says so, no badges');
app.set('CIN',S,1,18);

console.log('\n=== the reset ===');
app.setState({pid:'p1',posc:'WR',isSkill:true}); app.setMode('pro'); app.setSel(S);
app.set('CIN',S,2,3); const r0=app.renders();
app.reset('CIN',S,{stopPropagation(){}});
chk(app.get('CIN',S).join()==='1,18' && app.win(S)===null, 'the reset lifts the window');
chk(app.renders()===r0+1, 'the page behind the card repaints once');
chk(app.resel().length===1 && app.resel()[0].join()==='p1,2025,WR' && app.loads().length===0, 'and the game log redraws on the season tab it was on, not the newest');
app.setMode('passing'); app.set('CIN',S,2,3); app.reset('CIN',S);
chk(app.loads().join()==='passing', 'a chart tab redraws through the tab loader');
app.set('CIN',S,1,18);

console.log('\n=== the game picker ===');
const games=[{wk:1,opp:'NE'},{wk:2,opp:'KC'},{wk:3,opp:'BAL'},{wk:19,opp:'BUF',post:true}];
chk(app.winGames(games, S)===null, 'no window: nothing to combine');
app.set('CIN',S,2,3);
let wg=app.winGames(games, S);
chk(wg && wg.games.map(g=>g.wk).join()==='2,3', 'the window\'s games are the ones inside it');
app.set('CIN',S,17,18); chk(app.winGames(games, S)===null, 'a window none of his games fall in combines nothing (a playoff game is never in one)');
app.set('CIN',S,2,3);
let c=app.chips('qbpass', games, null, 'CIN', S);
chk(/rt-gp-win[^>]*>Weeks 2–3 · 2g</.test(c) && /setPcardChartGame\('qbpass','win'\)/.test(c) && /rt-gp-btn[^>]*>Season/.test(c), 'the picker offers the window beside the games');
chk(!/rt-gp-win/.test(app.chips('qbpass', games, null, 'CIN')), 'not told the season, it offers only the games (as before)');
app.setGame('qbpass','win'); chk(app.game().qbpass==='win', 'choosing it sticks');
c=app.chips('qbpass', games, 'win', 'CIN', S);
chk(/rt-gp-btn[^>]*>Weeks 2–3 · 2g/.test(c) && /rt-gp-win active/.test(c), 'the button reads the window');
let sel=app.chartSel('qbpass', games, S);
chk(sel.sel==='win' && sel.games.length===2 && sel.win.label==='weeks 2–3' && app.mapSel(sel) instanceof Set && app.mapSel(sel).has(3), 'the chart reads its selection as the window, with the games and their weeks');
app.set('CIN',S,1,18); sel=app.chartSel('qbpass', games, S);
chk(sel.sel===null && sel.games===null, 'the window lifted, a stale choice reads as the season');
chk(app.chartSel('qbpass', games, S).sel===null && (app.setGame('qbpass',2), app.chartSel('qbpass', games, S).sel===2), 'a week is a week');
app.clearGames(); app.set('CIN',S,2,3); app.defGame('rbfan', games, S);
chk(app.game().rbfan==='win', 'a chart opened under a window opens on the window');
app.clearGames(); app.set('CIN',S,1,18); app.defGame('rbfan', games, S);
chk(app.game().rbfan===undefined, 'without one, a finished season opens on the season as before');
chk(app.inSel({wk:5},null) && !app.inSel({wk:19,post:true},null) && app.inSel({wk:5},5) && !app.inSel({wk:5},6) && app.inSel({wk:5},new Set([4,5])) && !app.inSel({wk:19},new Set([19])), 'a game is in the season, a week, or a set of weeks (never a playoff game in a set)');
chk(app.selLabel(new Set([2,3,4]))==='weeks 2–4' && app.selLabel(new Set([7,2]))==='wk 2, 7' && app.selLabel(new Set([9]))==='week 9' && app.selLabel(3)==='', 'a set of weeks labels itself');
chk(app.wavg([{r:100,a:30},{r:120,a:10},{r:50,a:0},{r:null,a:5}],'r','a')===105 && app.wavg([{r:1}],'r','a')===null && app.wsum([{x:1},{y:2},{x:2.5}],'x')===3.5 && app.wsum([{y:1}],'x')===null, 'weighted means weigh what has weight; sums are null when nothing carries the stat');

console.log('\n=== maps and splits filter by the window\'s weeks ===');
const node={games:[{wk:1,opp:'NE',plays:[[10,0,1,5]],qc:[1,1,1,1],qt:[10,10,10,10]},{wk:2,opp:'KC',plays:[[20,1,2,0],[5,2,0,0]],qc:[2,2,2,2],qt:[10,10,10,10]},{wk:3,opp:'BAL',plays:[[7,2,1,3]],qc:[3,3,3,3],qt:[10,10,10,10]},{wk:19,post:true,plays:[[1,1,1,1]]}]};
const set23=new Set([2,3]);
chk(app.tmPlays(node, set23, null).length===3 && app.tmPlays(node, set23, null).every(p=>p.wk===2||p.wk===3) && app.tmPlays(node, null, null).length===4 && app.tmPlays(node, 2, null).length===2, 'the target map draws the window\'s targets (the season\'s and a game\'s as before)');
chk(app.qbPlays({games:node.games, rcv:[]}, set23).length===3 && app.rbPlays({games:[{wk:1,plays:[[3,4,0]]},{wk:2,plays:[[3,5,1],[2,-1,8]]}]}, set23).length===2, 'so do the pass map and the carry map');
const q=app.qtr(node, set23, 'Target share by quarter', '', 'targeted throws', 'TAR');
chk(/5 of the team's 20 targeted throws in Q1/.test(q), 'the quarter splits add the window\'s games (2+3 of 10+10)');

console.log('\n=== the target chart over the window ===');
const ttNode={pos:'WR',team:'CIN',season:{tgt:30,rec:20,yds:300,td:3,yac:100,epa:5.5,fd:12,rk:{tgt:[3,80]},zones:{short:{left:{tgt:10,rec:8,yds:80,td:1}}}},
  games:[{wk:1,opp:'NE',tgt:8,rec:6,yds:80,td:1,yac:30,epa:2.5,fd:4,rk:{tgt:[2,80]},zones:{short:{left:{tgt:4,rec:3,yds:40,td:1}}}},
         {wk:2,opp:'KC',tgt:10,rec:7,yds:120,td:0,yac:40,epa:1.5,fd:5,rk:{tgt:[1,80]},zones:{short:{left:{tgt:3,rec:3,yds:20,td:0}},deep:{right:{tgt:2,rec:1,yds:50,td:0}}}},
         {wk:3,opp:'BAL',tgt:4,rec:2,yds:20,td:0,yac:5,epa:-1,fd:1,rk:{tgt:[50,80]},zones:{deep:{right:{tgt:1,rec:0,yds:0,td:0}}}}]};
app.set('CIN',S,2,3);
const tv=app.ttWin(ttNode.games.filter(g=>g.wk>=2), app.win(S));
chk(tv.tgt===14 && tv.rec===9 && tv.yds===140 && tv.td===0 && tv.epa===0.5 && tv.fd===6 && tv.zones.deep.right.tgt===3 && tv.zones.deep.right.yds===50 && tv.zones.short.left.tgt===3 && Object.keys(tv.rk).length===0 && tv.label==='Weeks 2–3 · 2 games', 'targets, catches, yards, EPA and first downs add zone by zone; no ranks ride along');
app.setPlayers({'p1':{name:'Test Wr',pos:'WR',team:'CIN'}});
app.setNV({'2025':{target_trees:{players:{'test wr':ttNode},lg:{}}}});
app.setState({pid:'p1',posc:'WR',team:'CIN',isSkill:true}); app.clearGames(); app.setTtView('zones');
h=app.routes('p1');
chk(/WEEKS 2–3 · 2 GAMES/.test(h) && /rt-gp-btn[^>]*>Weeks 2–3 · 2g/.test(h) && />14 targets</.test(h) && !/pc-rank/.test(h) && /added up; a league rank/.test(h), 'the zone chart opens on the window: its totals, no rank tags, and a note on what was left out');
app.setGame('routes', 1); h=app.routes('p1');
chk(/WEEK 1 · NE/.test(h) && /pc-rank/.test(h), 'a single game still carries its rank tags');
chk(app.routesAsSeason([{total:8,tree:{GO:{tgt:3,rec:2,yds:60,td:1}}},{total:5,tree:{GO:{tgt:2,rec:1,yds:10,td:0},SLANT:{tgt:3,rec:3,yds:30,td:1}}}]).tree.GO===5 && app.routesAsSeason([{total:8,tree:{GO:{tgt:3,rec:2,yds:60,td:1}}},{total:5,tree:{GO:{tgt:2,rec:1,yds:10,td:0}}}]).total_yds===70, 'the charted route tree adds the window\'s games route by route');

console.log('\n=== the passing chart over the window ===');
const qbGames=[
  {wk:1,opp:'NE',totals:{passer_rating:80,comp_pct:50,yards:200,td:1,int:1,attempts:20,scrambles:1,dropbacks:22,scramble_rate:4.5,rk:{yards:[5,30]}},zones:{deep:{left:{rating:60,attempts:4,yards:40,td:0}}},duress:{clean:{db:15,att:14,cmp:9,yds:150,td:1,int:0,sk:0,rating:95},pressured:{db:7,att:6,cmp:2,yds:50,td:0,int:1,sk:1,rating:40}}},
  {wk:2,opp:'KC',totals:{passer_rating:100,comp_pct:60,yards:300,td:2,int:0,attempts:30,scrambles:3,dropbacks:33,scramble_rate:9.1,rk:{yards:[2,30]}},zones:{deep:{left:{rating:120,attempts:6,yards:90,td:1}}},duress:{clean:{db:25,att:24,cmp:16,yds:250,td:2,int:0,sk:0,rating:110},pressured:{db:8,att:6,cmp:3,yds:50,td:0,int:0,sk:2,rating:80}}},
  {wk:3,opp:'BAL',totals:{passer_rating:120,comp_pct:80,yards:100,td:1,int:0,attempts:10,scrambles:0,dropbacks:11,scramble_rate:0,rk:{yards:[20,30]}},zones:{deep:{left:{rating:90,attempts:2,yards:30,td:0}}},duress:{clean:{db:9,att:8,cmp:7,yds:90,td:1,int:0,sk:0,rating:130},pressured:{db:2,att:2,cmp:1,yds:10,td:0,int:0,sk:0,rating:70}}},
];
app.setPlayers({'q1':{name:'Test Qb',pos:'QB',team:'CIN'}});
app.setNV({'2025':{qb_passing:{'test qb':{team:'CIN',totals:{passer_rating:100,comp_pct:65,yards:3000,td:20,int:5,attempts:400,rk:{yards:[1,30]}},zones:{deep:{left:{rating:90,league_avg:80,attempts:60,yards:600,td:6}}}}},
  qb_passing_weekly:{'test qb':{team:'CIN',games:qbGames}}, qb_charting:{players:{'test qb':{on_tgt_pct:78}},lg:{on_tgt_pct:75}}}});
app.setState({pid:'q1',posc:'QB',team:'CIN',isSkill:true}); app.clearGames(); app.setQbView('zones');
h=app.qb('q1');
chk(/WEEKS 2–3 · 2 GAMES/.test(h) && /rt-gp-btn[^>]*>Weeks 2–3 · 2g/.test(h), 'opens on the window and says so');
chk(/<text[^>]*>112.5<\/text>/.test(h) && /LEAGUE AVG: 80.0/.test(h) && />8 att</.test(h), 'the deep-left cell: the attempts-weighted rating (120×6 + 90×2)/8 = 112.5 against the season\'s league average, 8 attempts');
chk(/Passer Rating<\/label><b>[^]*?>105.0</.test(h) && /attempts-weighted mean of his 2 weekly ratings/.test(h), 'the passer rating tile is the weighted mean and its title says so');
chk(/Comp %<\/label><b>[^]*?>65.0</.test(h) && /Yards<\/label><b>[^]*?>400</.test(h) && /TD\/INT<\/label><b>[^]*?>3\/0</.test(h) && />40 located attempts</.test(h), 'completion % weighted by attempts is Σcmp/Σatt (65.0); yards, TD, INT and attempts add');
chk(/Scramble %<\/label><b>[^]*?>6.8%/.test(h) && /3 of 44/.test(h), 'scramble rate is rebuilt from the summed scrambles and dropbacks');
chk(!/pc-rank/.test(h) && !/qpc-charting/.test(h) && /league ranks and the season/.test(h), 'no rank tags and no season accuracy band; the note says what was left out');
chk(/UNDER DURESS · WEEKS 2–3/.test(h) && /Clean pocket<\/th><td>23\/32/.test(h) && /44 dropbacks/.test(h), 'under duress sums the window\'s dropbacks (34 clean + 10 pressured)');
app.setGame('qbpass', 2); h=app.qb('q1');
chk(/pc-rank/.test(h) && /UNDER DURESS · WK 2/.test(h) && /qpc-charting/.test(h), 'a single game is as it was: ranks, its own duress, the accuracy band');
app.setGame('qbpass', ''); h=app.qb('q1');
chk(/2025 REGULAR SEASON/.test(h) && /Yards<\/label><b>[^]*?>3,000</.test(h) && /UNDER DURESS · SEASON TO DATE/.test(h), 'and so is the season');
chk(/· SEASON TO DATE/.test(app.duress(null, qbGames, S, null)) && /· WK 1, 4/.test(app.duress(null, qbGames, S, null, 'wk 1, 4')), 'the duress head takes a scope label');

console.log('\n=== the rushing fan over the window ===');
const rbGames=[
  {wk:1,opp:'NE',attempts:10,yards:40,ypc:4,success_rate:40,td:0,fd:2,epa:0.5,rz:1,lanes:{MID:{attempts:5,yards:20,ypc:4,success_rate:40}},rk:{yards:[9,60]}},
  {wk:2,opp:'KC',attempts:20,yards:100,ypc:5,success_rate:50,td:1,fd:5,epa:1.5,rz:2,lanes:{MID:{attempts:10,yards:60,ypc:6,success_rate:60},LT:{attempts:4,yards:20,ypc:5,success_rate:50}},rk:{yards:[1,60]}},
  {wk:3,opp:'BAL',attempts:10,yards:30,ypc:3,success_rate:30,td:0,fd:1,epa:-0.5,rz:0,lanes:{MID:{attempts:5,yards:10,ypc:2,success_rate:20}},rk:{yards:[40,60]}},
];
app.setPlayers({'r1':{name:'Test Rb',pos:'RB',team:'CIN'}});
app.setNV({'2025':{rb_fan:{'test rb':{team:'CIN',totals:{attempts:200,yards:900,ypc:4.5,success_rate:45,td:8,fd:40,epa:10,rz:30,rk:{ypc:[5,60]}},lanes:{MID:{attempts:50,ypc:4,success_rate:40,league_ypc:4.2,ypc_diff:-0.2},LT:{attempts:30,ypc:4.4,success_rate:44,league_ypc:4.3,ypc_diff:0.1}},line:{}}},
  rb_fan_weekly:{'test rb':{team:'CIN',games:rbGames}}}});
app.setState({pid:'r1',posc:'RB',team:'CIN',isSkill:true}); app.clearGames(); app.setRbView('fan');
h=app.rb('r1');
chk(/WEEKS 2–3 · 2 GAMES/.test(h) && />30 carries</.test(h) && />4.33 YPC</.test(h) && />43.3% success</.test(h), 'the fan opens on the window: 30 carries, 130 yards → 4.33 YPC, success weighted by carries (50×20+30×10)/30');
chk(/TD<\/label><b>[^]*?>1</.test(h) && /1st downs<\/label><b>[^]*?>6</.test(h) && /RZ carries<\/label><b>[^]*?>2</.test(h) && /EPA<\/label><b>[^]*?>1.0</.test(h), 'the counting tiles add');
chk(!/pc-rank/.test(h) && /league ranks are left out/.test(h), 'no rank tags; the note says so');
chk(/15 att · 4.67 ypc/i.test(h) || /15 att/.test(h), 'the middle lane is the two games\' 15 carries');
app.setGame('rbfan', ''); h=app.rb('r1');
chk(/2025 REGULAR SEASON/.test(h) && />200 carries</.test(h) && /pc-rank/.test(h), 'the season is as it was');

console.log('\n=== the Next Gen strip over the window ===');
app.setNV({'2025':{ngs_weekly:{players:{'test wr':{pos:'WR',team:'CIN',kind:'rec',season:{sep:3,cush:6,tgt:30},
  games:[{wk:1,sep:2,cush:5,tgt:10,rk:{sep:[3,90]}},{wk:2,sep:3,cush:6,tgt:5,rk:{sep:[2,90]}},{wk:3,sep:4,yac_oe:1,tgt:15,rk:{sep:[1,90]}},{wk:4,sep:9,tgt:0}]},
  'test qb':{pos:'QB',team:'CIN',kind:'qb',season:{ttt:2.7,att:60},games:[{wk:2,ttt:2.5,cpoe:2,att:30},{wk:3,ttt:3.1,cpoe:-2,att:10}]}},lg:{rec:{sep:2.8,cush:6,yac_oe:0},qb:{ttt:2.7,cpoe:0}}}}});
h=app.ngs('rec','test wr',S,set23);
chk(/Weeks 2–3 · 2 games · 20 tgt/.test(h) && /weighted by targets/.test(h), 'the strip names the window, its games and targets, and how it was averaged');
chk(/Separation<\/label><b>[^]*?>3.75</.test(h) && /Cushion<\/label><b>[^]*?>6.00</.test(h) && /YAC \+\/−<\/label><b>[^]*?>1.00</.test(h), 'separation is the targets-weighted mean (3×5 + 4×15)/20; a tile only one week carries is that week\'s');
chk(!/Air-Yd Share/.test(h) && !/aDOT/.test(h) && !/pc-rank/.test(h), 'tiles no week in the window carries are left out, and so are the ranks');
chk(app.ngs('rec','test wr',S,new Set([4]))==='' && /Wk 1 · 10 tgt/.test(app.ngs('rec','test wr',S,1)) && /season · 30 tgt/.test(app.ngs('rec','test wr',S,null)), 'a window of games with no targets shows nothing; a game and the season read as before');
h=app.ngs('qb','test qb',S,set23);
chk(/weighted by attempts/.test(h) && /Time to Throw<\/label><b>[^]*?>2.65s</.test(h) && /40 att/.test(h), 'a passer\'s strip weighs by attempts: (2.5×30 + 3.1×10)/40 = 2.65s');

console.log('\n=== the defender card over the window ===');
app.setPlayers({'d1':{name:'Test De',pos:'DE',team:'CIN'}});
app.setNV({'2025':{def_weekly:{'test de':{name:'Test De',team:'CIN',pos:'DE',group:'DL',
  totals:{games:3,gp:3,tackles:11,sacks:3.5,pressures:14,pass_snaps:120,prs_rate:11.7,snap_pct:0.8,missed_tackle_pct:0.1,hurries:7,qb_hits:5,blitzes:2,tfl:3,ff:1,missed_tackles:2},
  weeks:[{week:1,opp:'CLE',tackles:3,tfl:1,sacks:1,pressures:4,hurries:2,qb_hits:1,blitzes:0,ff:0,missed_tackles:1,missed_tackle_pct:0.25,snaps:58,snap_pct:0.9,pass_snaps:40,prs_rate:10},
         {week:2,opp:'BAL',tackles:4,tfl:1,sacks:1.5,pressures:6,hurries:3,qb_hits:2,blitzes:1,ff:1,missed_tackles:1,missed_tackle_pct:0.2,snaps:50,snap_pct:0.8,pass_snaps:40,prs_rate:15},
         {week:3,opp:'PIT',tackles:4,tfl:1,sacks:1,pressures:4,hurries:2,qb_hits:2,blitzes:1,ff:0,missed_tackles:0,missed_tackle_pct:0,snaps:42,snap_pct:0.6,pass_snaps:40,prs_rate:10}]}}}});
app.setState({pid:'d1',posc:'DE',team:'CIN',isDefense:true}); app.set('CIN',S,1,18);
const d0=app.def('d1');
chk(!/pcard-out-row|pcard-week-tag/.test(d0) && />11</.test(d0) && />11.7%</.test(d0) && />3g</.test(d0), 'no window: the builder\'s totals, untouched');
app.set('CIN',S,2,3); h=app.def('d1');
chk(count(h,/pcard-out-row/g)===1 && /pcard-week-lbl">weeks 2–3</.test(h), 'week 1 dims; the title carries the window');
chk(/<td class="pcard-cell pcard-total-cell"[^>]*>[^]*?>8</.test(h) && />2.5</.test(h) && />10.0</.test(h) && />2g</.test(h) && /2 games played · weeks 2–3/.test(h), 'tackles 8, sacks 2.5, pressures 10 over the two games');
chk(/>12.5%</.test(h) && /pressures per pass-rush snap over the weeks carrying both/.test(h), 'the pressure rate is Σpressures/Σpass-rush snaps (10 of 80), not a mean of rates');
chk(/>70%</.test(h) && />10.0%</.test(h) && /the mean of the weeks' values, the way the season figure is built/.test(h), 'snap share and missed-tackle % are the mean of the window\'s weeks, as the builder makes them, and say so');
app.set('CIN',S,6,9); h=app.def('d1');
chk(count(h,/pcard-out-row/g)===3 && /no games played in weeks 6–9/.test(h), 'a window with none of his weeks says so');
app.set('CIN',S,1,18);

console.log('\n=== the D/ST card over the window ===');
const dw=[{week:1,opp:'NE',stats:{sack:2,int:1,pts_allow:20,yds_allow:300,pts_std:5}},{week:2,opp:'KC',stats:{sack:3,int:0,pts_allow:10,yds_allow:250,pts_std:10}},{week:3,opp:'BAL',stats:{sack:1,int:2,pts_allow:30,yds_allow:400,pts_std:2}}];
const b0=app.dst(dw, S, 'CIN');
chk(!/pcard-out-row|pcard-week-tag/.test(b0) && />3g</.test(b0) && />6</.test(b0) && />20.0</.test(b0), 'no window: three games, six sacks, 20.0 points allowed a game');
app.set('CIN',S,2,3); h=app.dst(dw, S, 'CIN');
chk(count(h,/pcard-out-row/g)===1 && />2g</.test(h) && /2 games \(PA\/YA shown per game\) · weeks 2–3/.test(h), 'week 1 dims and the totals count two games');
chk(/pcard-total-cell[^>]*>[^]*?>4</.test(h) && />20.0</.test(h) && />325.0</.test(h) && />12.0</.test(h) && /pcard-week-lbl">weeks 2–3</.test(h), 'sacks 4, 20.0 points and 325.0 yards allowed a game, 12.0 fantasy points — the window\'s two games');
app.set('CIN',S,6,9); h=app.dst(dw, S, 'CIN');
chk(/no games played in weeks 6–9/.test(h), 'a window with none of its weeks says so');
app.set('CIN',S,1,18);

console.log(`\nRESULT: ${pass}/${total} ${pass===total?'PASS':'FAIL'}`);
process.exit(pass===total?0:1);
