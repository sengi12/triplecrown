// League Analyzer · an earlier season's matchups, as they were: each player's club, opponent,
// result and projection come from THAT week (Sleeper's past-week feeds + the season's schedule),
// never from this season's roster, schedule or model. Plus what the same look-over fixed for
// the current season: the planning tools move to next week while the finished week is held,
// and a decided matchup reads FINAL, 100–0.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',value:'',classList:{add(){},remove(){}},children:[],appendChild(){},querySelectorAll:()=>[]};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}},addEventListener(){},visibilityState:'visible'};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){}};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
global.localStorage={_s:{},getItem(k){return Object.prototype.hasOwnProperty.call(this._s,k)?this._s[k]:null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};
const fs=require('fs');
const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return { TC_SEASON, laState, laTabViewHTML, laMatchupView, laAdjWeekProj, laPlanWeek, laCurrentWeek, laMuWeek, laSeasonView,
  setHold:(f)=>{tcHoldsFinishedWeek=f;}, getMu:()=>_laMu, setSnapshot:(s)=>{leagueSnapshot=s;}, setPhaseVar:(p)=>{currentPhase=p;},
  setSched:(season, map)=>{ _weeklyOppBySeason[String(season)]=map; }, clearPast:()=>{ _laPast.byKey={}; },
  setSleeperFetch:(f)=>{sleeperFetch=f;},
  keepChain:laKeepSeasonChain, refreshChain:laRefreshSeasonChain, forgetChains:()=>{ _laChainCache={}; _laChainHealTried={}; }, getSnapshot:()=>leagueSnapshot,
  saveProfile:laSaveSleeperProfile, takeSrc:()=>String(laTakeSnapshot), setRender:(f)=>{ renderLeagueAnalyzer=f; },
  roundOf:laPlayoffRoundOf, ensureBracket:laBracketEnsure, setBracket:(ref, rows)=>{ _laBr={ref, rows, fetching:false, at:rows?Date.now():0}; }, ref:(s)=>laSnapshotRef(s) };`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const tick=()=>new Promise(r=>setTimeout(r,5));

// The snapshot carries each player's club as it is TODAY: the back was traded to DEN since.
const SNAP={provider:'sleeper', leagueId:'L25', season:'2025', myUserId:'u1', rosterPositions:['QB','RB','BN'],
  seasonChain:[{season:'2026', leagueId:'L26'},{season:'2025', leagueId:'L25'}],
  playoffs:{teams:4, weekStart:15, divisions:0, divNames:{}, seedType:0, type:0, roundType:0},
  teamList:[
    {rosterId:1, ownerId:'u1', teamName:'My Squad', wins:9, losses:5, players:[{id:'p1',name:'Alpha Quarterback',pos:'QB',team:'CHI'},{id:'p2',name:'Beta Back',pos:'RB',team:'DEN'},{id:'p9',name:'Idle Bench',pos:'RB',team:'NYJ'}]},
    {rosterId:2, ownerId:'u2', teamName:'Rival Club', wins:8, losses:6, players:[{id:'q1',name:'Zeta Quarterback',pos:'QB',team:'DAL'},{id:'q2',name:'Eta Back',pos:'RB',team:'MIA'}]},
  ]};
const MU=[{roster_id:1, matchup_id:1, points:83.68, starters:['p1','p2'], starters_points:[25,31.3], players:['p1','p2','p9'], players_points:{p1:25,p2:31.3,p9:0}},
          {roster_id:2, matchup_id:1, points:82.7, starters:['q1','q2'], starters_points:[8.32,12.6], players:['q1','q2'], players_points:{q1:8.32,q2:12.6}}];
const asked=[];
app.setSleeperFetch(async(u)=>{ asked.push(u);
  if(/projections\/nfl\/2025\/16/.test(u)) return [
    {player_id:'p1', team:'CHI', opponent:'GB', stats:{pts_half_ppr:17.06, pts_ppr:17.06, pts_std:17.06}},
    {player_id:'p2', team:'JAX', opponent:'DEN', stats:{pts_half_ppr:12.2, pts_ppr:12.2, pts_std:12.2}},   // the projection feed's club lags the trade
    {player_id:'q1', team:'MIN', opponent:'NYG', stats:{pts_half_ppr:19.57, pts_ppr:19.57, pts_std:19.57}},
    {player_id:'q2', team:'LAR', opponent:'SEA', stats:{pts_half_ppr:7.73, pts_ppr:7.73, pts_std:7.73}}];
  if(/stats\/nfl\/2025\/16/.test(u)) return [{player_id:'p1', team:'CHI', opponent:'GB', stats:{}},{player_id:'p2', team:'LV', opponent:'HOU', stats:{}},{player_id:'q1', team:'MIN', opponent:'NYG', stats:{}},{player_id:'q2', team:'LAR', opponent:'SEA', stats:{}}];
  throw new Error('no net'); });
app.setSched('2025', { CHI:{16:{opp:'GB', home:true, pf:22, pa:16, res:'W'}}, LV:{16:{opp:'HOU', home:false, pf:21, pa:23, res:'L'}}, MIN:{16:{opp:'NYG', home:false, pf:16, pa:13, res:'W'}}, LAR:{16:{opp:'SEA', home:false, pf:37, pa:38, res:'L'}}, NYJ:{16:{opp:'NO', home:false, pf:6, pa:29, res:'L'}}, DEN:{15:{opp:'GB', home:true}} });

(async()=>{
  app.setSnapshot(SNAP); app.setPhaseVar('Passing');   // off the League phase a landed feed asks for no repaint (the DOM here is a stub)
  app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=15; app.TC_SEASON.displayWeek=null;
  app.laState.step='view'; app.laState.muWeek=16; app.laState.muBench=true;
  app.getMu().byWeek[16]={rows:MU, fetchedAt:Date.now(), sig:'x'};

  console.log('=== an earlier season: the week as it was ===');
  let h=app.laMatchupView(SNAP);
  chk(/· …/.test(h) && !/· DEN/.test(h), 'until the week\'s feed is in, no club is shown — never today\'s');
  await tick(); await tick();
  chk(asked.some(u=>/projections\/nfl\/2025\/16/.test(u)) && asked.some(u=>/stats\/nfl\/2025\/16/.test(u)) && !asked.some(u=>/\/2026\//.test(u)), 'the 2025 week is asked for — projections and stat lines — and nothing from 2026');
  h=app.laMatchupView(SNAP);
  chk(/RB<\/span> · LV/.test(h) && !/· DEN/.test(h) && !/· JAX/.test(h), 'the back shows the club he PLAYED for that week (LV): not today\'s (DEN), not the projection feed\'s stale one (JAX)');
  chk(/@ HOU<\/span> <span class="la-gm-res la-gm-res-L">L 21–23/.test(h) && /vs GB<\/span> <span class="la-gm-res la-gm-res-W">W 22–16/.test(h), 'each game line is that week\'s opponent, home or away, and how it ended');
  chk(/<b>31\.30<\/b><span class="la-mu-pproj">12\.20/.test(h) && /<b>25\.00<\/b><span class="la-mu-pproj">17\.06/.test(h), 'points beside what Sleeper projected that week');
  chk(/was proj 29\.3/.test(h) && />final</.test(h) && !/draft-live/.test(h) && !/to play/.test(h), 'the hero reads final with the week\'s projection; nothing is live or left to play');
  chk(/Idle Bench[\s\S]*?RB<\/span> · —/.test(h), 'a bench player with no line that week shows no club rather than a wrong one');
  chk(/2025 · week 16 · final/.test(h) && /la-mu-gwp">100%<[\s\S]*la-mu-gwp">0%</.test(h), 'the scoreboard is final: a one-point game is 100–0, not a coin flip');
  const a=app.laAdjWeekProj({id:'p2',name:'Beta Back',pos:'RB',team:'DEN'}, 16, new Map(), null);
  chk(a.past && a.team==='LV' && a.opp==='HOU' && Math.abs(a.adj-12.2)<1e-9 && !a.out && !a.bye, 'the week projection for a past season is that week\'s, with that week\'s club and opponent');
  const sv=app.laSeasonView(SNAP);
  chk(/laSetPane\('matchup'\)/.test(sv) && /laSetPane\('standings'\)/.test(sv) && !/laSetPane\('(lineup|dvp|oline|trends)'\)/.test(sv), 'a past season keeps Matchup and Standings; this week\'s tools are not offered for it');
  app.laState.laTab='season'; app.laState.seasonPane='lineup';
  chk(/la-mu-hero|MATCHUPS/.test(app.laSeasonView(SNAP)), 'a remembered Lineup pane falls back to the matchup');

  console.log('=== this season: plan for the week ahead, call a finished game final ===');
  const NOW=Object.assign({}, SNAP, {season:'2026', leagueId:'L26', seasonChain:[{season:'2026', leagueId:'L26'},{season:'2025', leagueId:'L25'}]});
  app.setSnapshot(NOW); app.laState.muWeek=null; app.laState.seasonPane='matchup';
  app.TC_SEASON.week=16; app.TC_SEASON.displayWeek=15; app.setHold(()=>true);
  chk(app.laCurrentWeek()===15 && app.laPlanWeek()===16 && app.laMuWeek()===15, 'while the finished week is held, the matchup stays on it and the plan moves to next week');
  app.setHold(()=>false);
  chk(app.laCurrentWeek()===16 && app.laPlanWeek()===16, 'once the hold ends they are the same week');
  app.setHold(()=>true);
  app.getMu().byWeek[15]={rows:MU, fetchedAt:Date.now(), sig:'y'};
  h=app.laMatchupView(NOW);
  // every starter scored, so the week is decided even though it is still the "current" one
  chk(/la-mu-final">FINAL</.test(h) && !/draft-live/.test(h), 'a current-week matchup with nobody left to play reads FINAL, not LIVE');
  chk(/la-mu-gwp">100%<[\s\S]*la-mu-gwp">0%</.test(h), 'and its scoreboard line is 100–0');
  const lv=app.laSeasonView(NOW, 'lineup');
  chk(/WEEK 16/.test(lv) && !/OPTIMAL LINEUP · WEEK 15/.test(lv), 'the lineup pane plans week 16');

  console.log('=== the season picker keeps the way forward ===');
  {
    // On the 2025 season, the app is reloaded: the cache is empty, and the re-sync builds a NEW
    // snapshot that can only walk backward from 2025.
    const fresh=()=>({provider:'sleeper', leagueId:'L25', season:'2025', name:'Ohio Dynasty', myUserId:'u1', rosterPositions:['QB'], teamList:[]});
    const back=async(url)=>{ if(/\/league\/L25$/.test(url)) return {season:'2025', previous_league_id:'L24'}; if(/\/league\/L24$/.test(url)) return {season:'2024', previous_league_id:null}; if(/\/league\/L26$/.test(url)) return {season:'2026', previous_league_id:'L25'}; if(/\/league\/L99$/.test(url)) return {season:'2026', previous_league_id:null}; throw new Error('no such league '+url); };
    let renders=0; app.setRender(()=>{ renders++; });
    app.setSleeperFetch(back);
    const seasons=()=>(app.getSnapshot().seasonChain||[]).map(c=>c.season).join(',');
    chk(/laKeepSeasonChain\(/.test(app.takeSrc()), 'every sync first keeps what the outgoing snapshot knew of the seasons');

    app.forgetChains();
    app.setSnapshot(Object.assign(fresh(), {seasonChain:[{season:'2026', leagueId:'L26'},{season:'2025', leagueId:'L25'}]}));   // as restored from the session
    app.keepChain('L25');                         // what the re-sync does before it replaces the snapshot
    app.setSnapshot(fresh());                     // the re-synced snapshot: no chain of its own
    app.refreshChain(); for(let i=0;i<6;i++) await tick();
    chk(/^2026,2025/.test(seasons()), 'after a reload and a re-sync on 2025, 2026 is still in the picker');

    app.forgetChains();
    app.setSnapshot(Object.assign(fresh(), {seasonChain:[{season:'2025', leagueId:'L25'}]}));
    app.keepChain('L77');
    app.setSnapshot(Object.assign(fresh(), {leagueId:'L77', name:'Another League'}));
    app.setSleeperFetch(async()=>({season:'2025', previous_league_id:null}));
    app.refreshChain(); for(let i=0;i<6;i++) await tick();
    chk(seasons()==='2025' && app.getSnapshot().seasonChain[0].leagueId==='L77', 'a different league never inherits this one\'s seasons');

    // already stuck: the saved chain stops at 2025. The account's league list finds the way.
    app.forgetChains(); app.setSleeperFetch(back); renders=0;
    app.saveProfile('sengi12', {user_id:'u1', display_name:'sengi12'}, [{league_id:'L99', name:'Some Redraft', season:'2026'}, {league_id:'L26', name:'Ohio Dynasty', season:'2026'}]);
    app.setSnapshot(fresh());
    app.refreshChain(); for(let i=0;i<12;i++) await tick();
    chk(seasons()==='2026,2025,2024', 'a picker that had lost 2026 gets it back from the account\'s own leagues');
    chk(app.getSnapshot().seasonChain[0].leagueId==='L26' && renders>0, 'the right league supplies it (not the unrelated one), and the picker is redrawn');
    app.setRender(()=>{});
  }

  console.log('=== an earlier season\'s playoff games wear their round too ===');
  {
    const P=Object.assign({}, SNAP, {playoffs:{teams:4, weekStart:15, roundType:0, seedType:0, divisions:0, divNames:{}},
      teamList:[1,2,3,4].map(i=>({rosterId:i, ownerId:'u'+i, teamName:'T'+i, wins:0, losses:0, players:[]}))});
    app.setSnapshot(P);
    const asked=[]; app.setSleeperFetch(async(url)=>{ asked.push(url); return [{r:1,m:1,t1:1,t2:4},{r:1,m:2,t1:2,t2:3},{r:2,m:3,t1:1,t2:2,p:1},{r:2,m:4,t1:4,t2:3,t1_from:{l:1},t2_from:{l:2},p:3}]; });
    app.setBracket(null, null);
    app.ensureBracket(P); for(let i=0;i<4;i++) await tick();
    chk(asked.some(u=>/\/league\/L25\/winners_bracket$/.test(u)), 'the bracket asked for is that season\'s own league');
    const fin=app.roundOf(P, 16, 1, 2), semi=app.roundOf(P, 15, 2, 3);
    chk(fin && fin.tier==='gold' && semi && semi.tier==='silver' && app.roundOf(P, 16, 4, 3)===null, 'its title game is gold, its semi-final silver, its 3rd-place game plain');
  }

  console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'SOME FAILED'}`);
  if(pass!==total) process.exit(1);
})();
