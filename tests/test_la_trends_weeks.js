// Trends over a stretch of weeks: the shared league-wide week card on the Trending, Usage,
// Snaps and Teams lenses, each redefining its comparison as the chosen weeks against the rest
// of the season outside them (never against the whole season, which would hold the window
// too). With no window every board reads exactly as before. Pace, TDs and ROS take no window
// and say so when one is set.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',textContent:'',style:{},dataset:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},setAttribute(){},getAttribute(){return '';},appendChild(){},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){}};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},classList:{add(){},remove(){}}}),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){},visibilityState:'visible'};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};global.confirm=()=>1;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.AbortController=class{constructor(){this.signal={}}abort(){}};
global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};global.fetch=()=>Promise.reject(new Error('offline'));
const fs=require('fs');const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`
  toast=function(){}; let renders=0; renderLeagueAnalyzer=function(){ renders++; }; tcRerenderInPlace=(fn)=>fn();
  sleeperFetch=async()=>{ throw new Error('no net'); };
  sleeperPlayers={'1':{name:'Window Wide',pos:'WR',team:'AAA'},'2':{name:'Steady Back',pos:'RB',team:'BBB'},'p1':{name:'Swing Back',position:'RB',team:'AAA'},'p2':{name:'Flat Back',position:'RB',team:'BBB'}};
  laPidFromGsis=(g)=>({g1:'1',g2:'2'}[g]||null);
  // The kickoff baseline: a per-game target rate for the receiver, a carry rate for the back.
  const IDX=new Map();
  const put=(name,pos,id,base,act,gp,tg,ca)=>{ const e={id,name,pos,team:pos==='WR'?'AAA':'BBB',base,act,gp,projGames:17,pace17:gp?act/gp*17:0,pct:gp?(act/gp*17-base)/base:0,cls:'',stats:{receiving_targets:tg?{aRate:tg[0],bRate:tg[1],pct:(tg[0]-tg[1])/tg[1]}:null, rushing_attempts:ca?{aRate:ca[0],bRate:ca[1],pct:(ca[0]-ca[1])/ca[1]}:null}}; IDX.set(ecrNormName(name)+'|'+pos,e); IDX.set(String(id),e); };
  put('Window Wide','WR','1',200,60,5,[6.6,6]); put('Steady Back','RB','2',180,50,5,[2,2],[15,15]);
  buildPaceIndex=()=>IDX;
  // Five completed weeks of usage. The receiver's targets spike in weeks 2–3 (12 of 30) and
  // sit at 3 of 30 otherwise; the back carries 18 times in weeks 2–3 and 15 otherwise.
  const COLS=['tgt','rec','rec_yd','rec_td','carry','rush_yd','rush_td','comp_tgt','garbage_tgt','comp_carry','garbage_carry','team_tgt'];
  const R=(tgt,car,comp,garb)=>[tgt,tgt,tgt*9,0,car,car*4,0,comp,garb,car,0,30];
  const PW={ g1:{n:'window wide',p:'WR',t:'AAA',w:{'1':R(3,0,3,0),'2':R(12,0,6,6),'3':R(12,0,6,6),'4':R(3,0,3,0),'5':R(3,0,3,0)}},
             g2:{n:'steady back',p:'RB',t:'BBB',w:{'1':R(2,15,2,0),'2':R(2,18,2,0),'3':R(2,18,2,0),'4':R(2,15,2,0),'5':R(2,15,2,0)}} };
  TC_INSEASON={season:2026, weeks:[1,2,3,4,5], asof:'x', schedule:{}, player_weekly:{cols:COLS, players:PW}};
  // The team pack: AAA throws 75% in weeks 2–3 and 50% in the others; BBB is 50% throughout.
  const T=(p,r,epa)=>[p+r,epa,p,r];
  NFLVERSE['2026']=Object.assign(NFLVERSE['2026']||{}, {adv_weekly:{cols:['off_plays','off_epa','off_pass_plays','off_run_plays'], weeks:[1,2,3,4,5],
    teams:{AAA:[T(20,20,0),T(30,10,8),T(30,10,8),T(20,20,0),T(20,20,0)], BBB:[T(20,20,2),T(20,20,2),T(20,20,2),T(20,20,2),T(20,20,2)]}}});
  // Sleeper's weekly snap rows: Swing Back plays 80% in weeks 2–3 and 40% otherwise; Flat Back 60% always.
  const SH={p1:[0.4,0.8,0.8,0.4,0.4], p2:[0.6,0.6,0.6,0.6,0.6]};
  fetchWeekStats=async(season,wk,pos)=> pos==='RB' ? ['p1','p2'].map(pid=>({player_id:pid, position:'RB', team:pid==='p1'?'AAA':'BBB', stats:{off_snp:Math.round(SH[pid][wk-1]*60), tm_off_snp:60, gp:1}})) : [];
  HISTORY={};
  const s={provider:'sleeper', leagueId:'L', season:'2026', myUserId:'me', rosterPositions:['QB','RB','WR','BN'],
    teamList:[{rosterId:1, ownerId:'me', teamName:'Mine', players:[{id:'1',name:'Window Wide',pos:'WR',team:'AAA'}]},
              {rosterId:2, ownerId:'u2', teamName:'Theirs', players:[{id:'2',name:'Steady Back',pos:'RB',team:'BBB'}]}]};
  leagueSnapshot=s; currentPhase='League';
  return { TC_SEASON, laState, label:_laWeeksLabel, weeks:laDvpWeeks, trends:(tab)=>{ laState.trndTab=tab; laState.trndScope='league'; return laTrendsView(s); },
    teams:_laTeamTrends, role:(win)=>_laRoleTrends(_laUsagePlayers(), _laSidecarWeeks(_laUsagePlayers()), ()=>true, win), snap:laSnapTrend,
    drag:laTrndWeekDrag, commit:laTrndWeekCommit, reset:laTrndWeekReset, renders:()=>renders,
    range:()=>getSharedWeekRange(ADV_LEAGUE_RANGE_KEY,'2026'), setRange:(a,b)=>setSharedWeekRange(ADV_LEAGUE_RANGE_KEY,'2026',a,b),
    picks:()=>getSharedWeekPicks(ADV_LEAGUE_RANGE_KEY,'2026'), pick:(w)=>setSharedWeekPicks(ADV_LEAGUE_RANGE_KEY,'2026',w),
    lock:()=>weekLockToggle(ADV_LEAGUE_RANGE_KEY,'2026'), locked:weekLocked, info:()=>TC_INFO_BOOK.la_role_trends.body(),
    resetSnaps:()=>{ _laSnapMem={sig:null,index:null,loading:false,failed:false}; } };
`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const strip=h=>h.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
const tick=()=>new Promise(r=>setTimeout(r,30));
app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=6;   // weeks 1–5 complete

(async()=>{
  console.log('=== naming a set of weeks ===');
  chk(app.label([11,12,13,14,15,16])==='wks 11–16' && app.label([17])==='wk 17', 'a run is a range, one week is a week');
  chk(app.label([1,2,3,4,5,6,7,8,9,10,17])==='wks 1–10, 17' && app.label([2,4,5],'weeks')==='weeks 2, 4–5' && app.label([3],'weeks')==='week 3', 'gaps stay as commas, and the long word works too');

  console.log('=== no window: every board as before ===');
  chk(app.weeks()===null, 'weeks 1–18 is no window');
  let h=app.trends('teams');
  chk(/PASS ↔ RUN LEAN · LAST 3 WEEKS/.test(h) && /AAA[\s\S]*60% pass season → <b>58%<\/b> last 3/.test(h), 'Teams: last 3 weeks vs the season (AAA 60% → 58%)');
  chk(/week-range-card/.test(h) && /id="tr-wr-lo-__LEAGUE__"/.test(h) && /laTrndWeekDrag\('lo',this.value\)/.test(h) && /onchange="laTrndWeekCommit\(\)"/.test(h) && /la-trnd-weeks/.test(h), 'the shared week card rides under the tab bar with this lens\'s handlers');
  chk(!/Reset to full season/.test(h) && !/la-trnd-nowin/.test(h), 'the card is quiet with no window, and no board says anything about one');
  h=app.trends('trending');
  chk(/ROLE TRENDS · WKS 4–5 VS WKS 2–3/.test(h), 'Trending: five weeks compare the last two against the two before');
  // weeks 4–5 (6 of 60 = 10%) against weeks 2–3 (24 of 60 = 40%): a 30-point fall, listed
  chk(/TRENDING DOWN[\s\S]*Window Wide[\s\S]*40\.0% → <b>10\.0%<\/b> tgt share/.test(h), 'Window Wide falls from 40% to 10% of the targets, prior window first');
  h=app.trends('usage');
  chk(/TARGETS VS PROJECTION<\/span>/.test(h) && /6\.6\/gm vs proj 6\.0 · 5 gms/.test(h) && /thru wk 5/.test(h), 'Usage: Sleeper\'s season rate against the projection, through week 5');
  chk(/GAMEPLAN VOLUME · TARGETS<\/span>/.test(h) && /Window Wide[\s\S]*21\/33 competitive · 12 garbage/.test(h), 'the game-state split sums the whole season (21 of 33 competitive)');
  h=app.trends('pace'); chk(/PACE VS PROJECTION/.test(h) && /week-range-card/.test(h)===false, 'Pace has no week card');
  app.resetSnaps(); h=app.trends('snaps'); await tick(); h=app.trends('snaps');
  chk(/SNAP SHARE<\/span>/.test(h) && /week 5 against the prior three weeks/.test(h) && /Swing Back[\s\S]*67% \(wks 2–4\) → <b>40%<\/b> wk 5/.test(h), 'Snaps: week 5 against weeks 2–4 (Swing Back 67% → 40%)');

  console.log('=== a window: the chosen weeks against the rest ===');
  app.setRange(2,3);
  chk(app.weeks() && app.weeks().join()==='2,3', 'weeks 2–3 is the window');
  const T=app.teams(app.weeks()); const A=T.find(t=>t.tm==='AAA');
  chk(T.windowed===true && T.recentW.join()==='2,3' && T.baseW.join()==='1,4,5', 'Teams: the window is weeks 2–3, the base is weeks 1, 4 and 5 — not the season');
  chk(Math.round(A.rate3)===75 && Math.round(A.rateA)===50 && Math.round(A.dRate)===25, 'AAA: 75% passing in the window against 50% in the rest (+25; against the whole season it would read +15)');
  chk(Math.abs(A.epa3-0.2)<1e-9 && Math.abs(A.epaA)<1e-9, 'EPA/play the same way: 8 over 40 plays in the window, 0 outside it');
  h=app.trends('teams');
  chk(/PASS ↔ RUN LEAN · WKS 2–3 VS WKS 1, 4–5/.test(h) && /weeks 2–3 vs weeks 1, 4–5 \(the week slider against the rest of the season\)/.test(h), 'the board names both sides');
  chk(/AAA[\s\S]*50% pass wks 1, 4–5 → <b>75%<\/b> wks 2–3/.test(h) && /PASSING MORE[\s\S]*AAA/.test(h), 'and so does every row');
  chk(/Reset to full season/.test(h) && /laTrndWeekReset\(\)/.test(h), 'the card offers the way back');
  const Rl=app.role(app.weeks());
  chk(Rl.windowed===true && Rl.recentW.join()==='2,3' && Rl.priorW.join()==='1,4,5', 'Trending: recent = the window, prior = every other completed week');
  const ww=Rl.up.find(x=>/window wide/i.test(x.p.name));
  chk(ww && Math.abs(ww.recent-40)<1e-9 && Math.abs(ww.prior-10)<1e-9 && Math.abs(ww.score-30)<1e-9, 'Window Wide: 40% of the targets in the window against 10% in the rest, a rise of 30');
  h=app.trends('trending');
  chk(/ROLE TRENDS · WKS 2–3 VS WKS 1, 4–5/.test(h) && /weeks 2–3 vs weeks 1, 4–5 \(the week slider against the rest of the season\)/.test(h) && /TRENDING UP[\s\S]*Window Wide[\s\S]*10\.0% → <b>40\.0%<\/b> tgt share/.test(h), 'the Trending board says so, with the receiver now a riser');
  chk(/week slider[\s\S]*wks 2–3[\s\S]*rest of the season outside them[\s\S]*wks 1, 4–5/.test(app.info()), 'the ⓘ explains the window against the rest');
  h=app.trends('usage');
  chk(/TARGETS VS PROJECTION · WKS 2–3/.test(h) && /weeks 2–3 only \(the week slider\)/.test(h) && /Window Wide[\s\S]*12\.0\/gm wks 2–3 vs proj 6\.0 · 2 gms · thin/.test(h) && /\+100%/.test(h), 'Usage: the window\'s targets per game (12.0 over 2 games) against the same projection');
  chk(/CARRIES VS PROJECTION · WKS 2–3/.test(h) && /Steady Back[\s\S]*18\.0\/gm wks 2–3 vs proj 15\.0/.test(h) && /\+20%/.test(h), 'carries the same way (18.0 in the window against a 15.0 projection, +20%)');
  chk(/GAMEPLAN VOLUME · TARGETS · WKS 2–3/.test(h) && /weeks 2–3 only/.test(h) && /Window Wide[\s\S]*12\/24 competitive · 12 garbage/.test(h), 'the game-state split sums only the window (12 of 24 competitive)');
  app.resetSnaps(); h=app.trends('snaps'); await tick(); h=app.trends('snaps');
  chk(/SNAP SHARE · WKS 2–3 VS WKS 1, 4–5/.test(h) && /weeks 2–3 against weeks 1, 4–5 \(the week slider against the rest of the season/.test(h), 'Snaps: the window against the rest, named');
  chk(/RISING[\s\S]*Swing Back[\s\S]*40% \(wks 1, 4–5\) → <b>80%<\/b> wks 2–3/.test(h) && /\+40/.test(h) && !/season high/.test(h), 'Swing Back: 80% in the window against 40% outside it, +40 — no season high under a window');
  chk(!/Flat Back/.test(strip(h.slice(h.indexOf('SNAP SHARE')))), 'Flat Back moves nowhere and is not listed');
  h=app.trends('pace');
  chk(!/week-range-card/.test(h) && /la-trnd-nowin/.test(h) && /The week slider \(weeks 2–3\) does not apply to this board/.test(h) && /PACE VS PROJECTION/.test(h), 'Pace keeps its season board and says the window does not apply');
  h=app.trends('regression'); chk(/la-trnd-nowin/.test(h) && /TD REGRESSION/.test(h) && /red-zone chances/.test(h), 'TDs likewise, naming the season-only red-zone input');
  h=app.trends('ros'); chk(/la-trnd-nowin/.test(h) && /looks forward/.test(h), 'ROS likewise: it looks forward');

  console.log('=== the window needs a week on each side ===');
  app.setRange(1,5); chk(app.weeks()===null && !app.teams(null).windowed, 'every held week is the season, not a window');
  app.setRange(1,18); chk(app.weeks()===null && /LAST 3 WEEKS/.test(app.trends('teams')), 'and the full slider gives the old board back');
  app.setRange(4,5); app.pick([1,5]);
  chk(app.weeks().join()==='1,5', 'picked weeks win over the span');
  chk(app.teams(app.weeks()).recentW.join()==='1,5' && app.teams(app.weeks()).baseW.join()==='2,3,4' && /WKS 1, 5 VS WKS 2–4/.test(app.trends('teams')), 'picks compare against the weeks between them');
  const S={pid:'p9', name:'Edge Back', pos:'RB', team:'AAA', wks:{1:{share:0.5,snaps:30,src:'sleeper'},5:{share:0.7,snaps:42,src:'nflverse'}}};
  const st=app.snap(S, 5, 2026, [1,5]);
  chk(st===null, 'a player with no week outside the window (and no last season) has nothing to compare against');
  chk(app.snap(S, 5, 2026, [2,3])===null, 'nor one with no week inside it');
  const st2=app.snap(S, 5, 2026, [5]);
  chk(st2 && Math.abs(st2.delta-0.2)<1e-9 && st2.latestLbl==='wk 5' && st2.baseLbl==='wk 1' && st2.latest.src==='nflverse', 'one week each side reads week against week, and the nflverse fill is kept');

  console.log('=== the card\'s handlers ===');
  app.pick(null); app.setRange(1,18);
  const n0=app.renders();
  app.drag('lo', 3);
  chk(elStore['tr-wr-lo-__LEAGUE__'].textContent===3 && elStore['tr-wr-fill-__LEAGUE__'].style.left!==undefined && app.range().join()==='1,18' && app.renders()===n0, 'a drag moves the label and the fill only; nothing is committed or redrawn');
  app.drag('lo', 9);
  chk(elStore['tr-wr-lo-__LEAGUE__'].textContent===5, 'the low end cannot pass the last held week');
  app.drag('lo', 3); app.commit();
  chk(app.range().join()==='3,5' && app.weeks().join()==='3,4,5' && app.renders()===n0+1, 'the commit writes the shared range (cut to the weeks held) and redraws once');
  app.pick([4]); chk(app.weeks().join()==='4', 'a pick narrows it further');
  app.drag('hi', 4); app.commit();
  chk(app.picks()===null && app.range().join()==='3,4', 'committing a new span clears the picks');
  app.reset();
  chk(app.range().join()==='1,18' && app.weeks()===null && !/Reset to full season/.test(app.trends('teams')), 'reset is the full season again');

  console.log('=== the padlock ===');
  app.setRange(2,3); app.lock();
  chk(app.locked() && app.weeks().join()==='2,3' && /wr-locked/.test(app.trends('teams')), 'a locked window is the window here too, and the card shows the padlock on');
  app.lock();
  chk(!app.locked() && app.weeks().join()==='2,3', 'unlocking holds the window where it was');
  app.setRange(1,18);
  chk(app.weeks()===null, 'and the full slider is the season again');

  console.log(`\nRESULT: ${pass}/${total}${pass===total?' ALL PASS':''}`);
  if(pass!==total) process.exit(1);
})().catch(e=>{ console.error(e); process.exit(1); });
