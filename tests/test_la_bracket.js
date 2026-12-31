// League Analyzer · the playoff bracket: the league's own format (spots, byes, round weeks,
// re-seeded or fixed), the projected bracket from the standings' seeds, Sleeper's bracket once
// the playoffs are on, and the card on the Standings pane.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',value:'',classList:{add(){},remove(){}},children:[],appendChild(){},querySelectorAll:()=>[]};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}},addEventListener(){},visibilityState:'visible'};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){}};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};
const fs=require('fs');const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return { TC_SEASON, roundOf:laPlayoffRoundOf, banner:laPoBannerHTML, trophy:laPoTrophySVG, matchup:laMatchupView, format:laBracketFormat, projected:laBracketProjected, actual:laBracketActual, card:laBracketCardHTML,
  order:_bkOrder, pick:(id,k,sd)=>{ (_bkPicks[id]=_bkPicks[id]||{})[k]=sd; }, clearPicks:()=>{ _bkPicks={}; }, scen:bkScenarios, compute:bkCompute, open:bkOpen, standings:laStandingsView, fmt:_laPlayoffFormat,
  setBracket:(ref, rows)=>{ _laBr={ref, rows, fetching:false, at:Date.now()}; }, ref:(s)=>laSnapshotRef(s), getBr:()=>_laBr,
  setMu:(wk, rows)=>{ _laMu.byWeek[wk]={rows, fetchedAt:Date.now(), sig:''}; },
  clearMu:()=>{ _laMu.byWeek={}; _laMu.fetching={}; }, leagueWeek:()=>laLeagueWeek(), muWeek:()=>laMuWeek(), go:(w,r)=>laBracketGo(w,r), st:()=>laState, hist:()=>laHistoricalSeason(), setFetch:(f)=>{ sleeperFetch=f; }, setSnapshot:(s)=>{leagueSnapshot=s;}, setPhaseVar:(p)=>{currentPhase=p;} };`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const T=(id,w,l,pf)=>({rosterId:id, ownerId:'u'+id, owner:'o'+id, teamName:'Team '+id, wins:w, losses:l, ties:0, fpts:pf, fptsAgainst:1000, division:null, streak:'', players:[]});
// Twelve teams after 12 of 14 weeks; team id = its seed.
const teams=[T(1,11,1,1500),T(2,10,2,1450),T(3,9,3,1400),T(4,8,4,1350),T(5,7,5,1300),T(6,7,5,1250),T(7,6,6,1200),T(8,6,6,1150),T(9,4,8,1100),T(10,2,10,1050),T(11,1,11,1000),T(12,1,11,950)];
const snap=(playoffs)=>({provider:'sleeper', leagueId:'L9', season:'2026', myUserId:'u4', rosterPositions:['QB'], playoffs:Object.assign({teams:6, weekStart:15, divisions:0, divNames:{}, seedType:0, type:0, roundType:0}, playoffs||{}), teamList:teams});
app.setPhaseVar('League'); app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=13;
app.setFetch(async()=>{ throw new Error('no net'); });
const seedsOf=(g)=>[g.a, g.b].map(x=>x.row ? x.row.seed : x.label);

console.log('=== the format, from the league settings ===');
let f=app.format(snap());
chk(f.spots===6 && f.size===8 && f.byes===2 && f.rounds.length===3 && !f.reseed, 'six of twelve: a field of eight with two byes, three rounds, fixed by default');
chk(f.rounds.map(r=>r.weeks.join('-')).join()==='15,16,17' && f.rounds.map(r=>r.label).join()==='Quarterfinals,Semifinals,Championship', 'one week a round from the start week, rounds named from the final back');
chk(app.format(snap({roundType:1})).rounds.map(r=>r.weeks.join('-')).join()==='15,16,17-18', 'a two-week championship');
chk(app.format(snap({roundType:2, teams:4})).rounds.map(r=>r.weeks.join('-')).join()==='15-16,17-18', 'two weeks a round');
chk(app.format(snap({teams:4})).byes===0 && app.format(snap({teams:8})).byes===0 && app.format(snap({teams:7})).byes===1, 'byes are whatever the field leaves over');
chk(app.format(snap({seedType:1})).reseed, 'the league\'s re-seed setting is read');
chk(app.fmt({settings:{playoff_teams:6, playoff_round_type:2, playoff_seed_type:1}}).roundType===2, 'the snapshot carries the round type');
chk(app.order(8).join()==='1,8,4,5,2,7,3,6', 'the standard bracket order');

// A game as "hi v lo → winner"; a bye as "bye N".
const G=(g)=> g.bye!=null ? `bye ${g.bye}` : `${g.hi}v${g.lo}>${g.win}`;
const R=(m, r)=>m.rounds[r].games.map(G).join(' ');

console.log('=== projected: a fixed bracket, on chalk ===');
app.clearPicks();
let br=app.projected(snap());
chk(R(br.model,0)==='bye 1 4v5>4 bye 2 3v6>3', 'first round: the top two seeds sit out, 4 v 5 and 3 v 6 — the better seed advances by default');
chk(R(br.model,1)==='1v4>1 2v3>2' && R(br.model,2)==='1v2>1' && br.model.champion===1, 'fixed: 1 meets the 4/5 winner, 2 the 3/6 winner, down to a champion');
app.pick(br.cfg.id, '0:4-5', 5); app.pick(br.cfg.id, '0:3-6', 6);
br=app.projected(snap());
chk(R(br.model,1)==='1v5>1 2v6>2', 'pick the upsets: a fixed bracket keeps its lines — 1 gets 5, 2 gets 6');
app.clearPicks();
br=app.projected(snap({teams:4}));
chk(R(br.model,0)==='1v4>1 2v3>2' && br.model.rounds.length===2, 'four teams: 1 v 4, 2 v 3, then the final');

console.log('=== projected: re-seeded, the way the NFL does it ===');
br=app.projected(snap({seedType:1}));
chk(br.model.rounds[0].byes.join()==='1,2' && R(br.model,0)==='3v6>3 4v5>4', 'first round: best against worst — 3 v 6, 4 v 5');
chk(R(br.model,1)==='1v4>1 2v3>2', 'on chalk the 1 seed draws the 4, the lowest seed left');
app.pick(br.cfg.id, '0:3-6', 6);
br=app.projected(snap({seedType:1}));
chk(R(br.model,1)==='1v6>1 2v4>2', 'the 6 seed wins: now the 1 seed plays the 6 and the 2 seed drops to the 4 — re-seeded');
app.pick(br.cfg.id, '1:1-6', 6);
br=app.projected(snap({seedType:1}));
chk(R(br.model,2)==='2v6>2' && br.model.champion===2, 'and a pick in the next round carries on to the final');
app.clearPicks();
br=app.projected(snap({seedType:1, teams:8}));
chk(R(br.model,0)==='1v8>1 2v7>2 3v6>3 4v5>4' && R(br.model,1)==='1v4>1 2v3>2', 'eight teams, no byes');

console.log('=== who lands where ===');
const nm=(k)=>'T'+k;
let sc=app.scen(app.projected(snap({seedType:1})).cfg, nm);
const line=(x)=>`${x.seed}${x.needsWin?'*':''}: `+x.cases.map(c=>`${c.hosts?'hosts':'at'} ${c.opp} ${c.when}`).join(' | ');
chk(line(sc[0])==='1: hosts 6 if T6 wins | hosts 5 if T5 wins and so does T3 | hosts 4 if T4 wins and so does T3', 'the 1 seed: the 6 if it wins, else the 4/5 winner — every case spelled out');
chk(line(sc[1])==='2: hosts 5 if T5 wins and so does T6 | hosts 4 if T4 wins and so does T6 | hosts 3 if T3 wins', 'the 2 seed gets the other one');
chk(sc[2].seed===3 && sc[2].needsWin && sc[2].cases.every(c=>!c.hosts) , 'a first-round club is listed "with a win", and the 3 seed travels');
chk(app.scen(app.projected(snap()).cfg, nm).length===0, 'a fixed bracket needs no scenarios: the lines say it');

console.log('=== sniffin\' it ===');
br=app.projected(snap());
chk(br.sniff.map(r=>r.t.rosterId).join()==='7,8' , 'the clubs below the line that can still reach it');
chk(br.sniff[0].gb===1 && br.sniff[0].remaining===2, 'with their games behind and games left');

console.log('=== the card ===');
let h=app.card(snap());
chk(/PLAYOFF BRACKET/.test(h) && /if the regular season ended today/.test(h) && /bk-bye/.test(h) && /Quarterfinals/.test(h) && /wk 15/.test(h) && /Championship/.test(h) && /bk-champ/.test(h), 'rounds with their weeks, the byes, a champion, and that it is a projection');
chk(/class="bk bk-fixed"/.test(h) && /bk-pair/.test(h) && /onclick="bkPick\('la-L9','0:4-5',5\)"/.test(h) && /faint slots/.test(h), 'drawn as a bracket: paired games, and every side a tap to advance');
console.log('=== the open bracket: nobody is named a winner ===');
{
  app.clearPicks();
  const fx={id:'t-fixed', n:8, byes:0, reseed:false, rounds:[{label:'Quarterfinals'},{label:'Semifinals'},{label:'Championship'}]};
  let o=app.open(fx);
  chk(o.rounds[0].games.every(g=>g.key && g.win===null), 'round one: every game is real, none decided');
  chk(o.rounds[1].games[0].top.join()==='1,8' && o.rounds[1].games[0].bot.join()==='4,5' && o.rounds[1].games[0].key===null, 'fixed: a semifinal slot holds exactly the two clubs that feed it');
  chk(o.rounds[2].games[0].top.join()==='1,4,5,8' && o.champion.length===8, 'the final and the champion are wide open');
  app.pick('t-fixed','0:4-5',5); app.pick('t-fixed','0:1-8',1);
  o=app.open(fx);
  chk(o.rounds[1].games[0].key==='1:1-5' && o.rounds[1].games[0].win===null && o.rounds[0].games[1].win===5 && o.rounds[0].games[1].upset, 'pick both feeders and the semifinal becomes a real, pickable game');
  chk(o.rounds[1].games[1].key===null && o.champion.length===6, 'the other half stays open');
  const rs={id:'t-re', n:7, byes:1, reseed:true, rounds:[{label:'Wild card'},{label:'Divisional'},{label:'Conference'}]};
  o=app.open(rs);
  chk(o.rounds[1].games[0].top.join()==='1' && o.rounds[1].games[0].bot.join()==='4,5,6,7', 're-seeded: the bye club is known, its opponent is the lowest seed left — any of four');
  chk(o.rounds[1].games[1].top.join()==='2,3,4,5' && o.rounds[1].games[1].bot.join()==='3,4,5,6', 'the other divisional game depends on all three results');
  app.pick('t-re','0:2-7',7);
  o=app.open(rs);
  chk(o.rounds[1].games[0].key==='1:1-7', 'the 7 seed winning settles the 1 seed\'s game on its own');
  chk(o.rounds[1].games[1].top.join()==='3,4,5' && o.rounds[1].games[1].key===null, 'while the other game still waits on two results');
  app.pick('t-re','0:3-6',3); app.pick('t-re','0:4-5',4);
  o=app.open(rs);
  chk(o.rounds[1].games[1].key==='1:3-4' && o.champion.join()==='1,3,4,7', 'all three picked: the divisional round is set, four clubs can still win it');
  app.clearPicks();
  const hh=app.card(snap());
  chk(/bk-maybe/.test(hh) && /Winner of 4 v 5/.test(hh) && /Championship winner/.test(hh), 'the card draws open slots in words');
  chk(!/onclick="bkPick\('la-L9','1:/.test(hh), 'and offers no tap on a game whose clubs are not known');
}
chk(/fixed bracket/.test(h) && /6 of 12 make it/.test(h) && /top 2 seeds get a bye/.test(h), 'the league\'s format in words');
const hr=app.card(snap({seedType:1}));
chk(/re-seeded every round: the top seed left plays the lowest seed left/.test(hr) && /class="bk bk-reseed"/.test(hr) && /Who lands where/.test(hr) && /if Team 6 wins/.test(hr), 're-seeding is spelled out, drawn on a rail, with the who-lands-where lines');
chk(/Sniffin' it/.test(h) && /1 back/.test(h), 'the hunters and how far back');
chk(/po-mine/.test(h), 'my own team is marked');
chk(/PLAYOFF BRACKET/.test(app.standings(snap())) && app.standings(snap()).indexOf('PLAYOFF BRACKET') < app.standings(snap()).indexOf('la-std-table'), 'it sits on the Standings pane, above the table');

console.log('=== once the playoffs start: Sleeper\'s bracket ===');
app.TC_SEASON.week=16;
const S=snap();
chk(app.actual(S)===null && /if the regular season ended today/.test(app.card(S)), 'no bracket from Sleeper yet: the projection stays');
app.setBracket(app.ref(S), [
  {r:1, m:1, t1:4, t2:5, w:5, l:4}, {r:1, m:2, t1:3, t2:6, w:3, l:6},
  {r:2, m:3, t1:1, t2:5, t2_from:{w:1}, w:null, l:null}, {r:2, m:4, t1:2, t2:3, t2_from:{w:2}, w:null, l:null},
  {r:2, m:5, t1:4, t2:6, t1_from:{l:1}, t2_from:{l:2}, p:5},
  {r:3, m:6, t1:null, t2:null, t1_from:{w:3}, t2_from:{w:4}, p:1}, {r:3, m:7, t1:null, t2:null, t1_from:{l:3}, t2_from:{l:4}, p:3} ]);
app.setMu(15, [{roster_id:4, points:101.5},{roster_id:5, points:120.25},{roster_id:3, points:99},{roster_id:6, points:88}]);
app.setMu(16, []);
br=app.actual(S);
chk(br && br.actual && br.rounds.length===3 && br.rounds.map(r=>r.games.length).join()==='2,2,1', 'the title path only: place games fed by losers are left out');
br=app.actual(S);
chk(br.rounds[0].games[0].b.won && br.rounds[0].games[0].a.lost && br.rounds[0].games[0].b.pts===120.25, 'who advanced is Sleeper\'s call; the points come from the matchup cache');
chk(br.rounds[0].byes.map(r=>r.seed).join()==='1,2', 'the clubs that enter in round two had the bye');
chk(br.rounds[1].games[0].a.row.seed===1 && br.rounds[1].games[0].b.row.seed===5 && br.rounds[1].live, 'round two as Sleeper drew it, marked live in its week');
chk(br.rounds[2].games[0].a.label==='winner to come', 'the final waits for its winners');
h=app.card(S);
chk(/under way/.test(h) && /120\.25/.test(h) && /po-won/.test(h) && /po-lost/.test(h) && !/Sniffin' it/.test(h) && !/bkPick/.test(h), 'the card switches to the real bracket, scores and all, and nothing in it is a pick');
app.setBracket(app.ref(S), [{r:1, m:1, t1:1, t2:2, w:2, l:1, p:1}]);
chk(/champion: <b>Team 2<\/b>/.test(app.card(snap({teams:2}))), 'and names the champion when it is over');
app.setBracket('someone-else', [{r:1, m:1, t1:1, t2:2, w:2, l:1, p:1}]);
app.card(S);
chk(app.getBr().ref===app.ref(S) && app.getBr().rows===null, 'another league\'s bracket is never shown for this one');


console.log('=== a median league in playoff week: results are not weeks, and the round just played settles on points ===');
{
  // Twelve teams, 14 weeks, a second result every week against the league median (28 results).
  const M=(id,w,pf)=>({rosterId:id, ownerId:'m'+id, owner:'o'+id, teamName:'Club '+id, wins:w, losses:28-w, ties:0, fpts:pf, fptsAgainst:1000, division:null, streak:'', players:[]});
  const mt=[M(12,26,2014),M(9,25,1654),M(10,20,1683),M(6,18,1645),M(3,17,1580),M(7,17,1530),M(11,17,1456),M(2,9,1412),M(4,7,1231),M(8,6,1200),M(1,5,1094),M(5,1,1004)];
  const ms=(po)=>({provider:'sleeper', leagueId:'LM', season:'2026', myUserId:'m6', rosterPositions:['QB'], playoffs:Object.assign({teams:6, weekStart:15, divisions:0, divNames:{}, seedType:0, type:0, roundType:0}, po||{}), teamList:mt});
  chk(app.fmt({settings:{league_average_match:1}}).median===true && app.fmt({settings:{}}).median===false, 'the snapshot keeps the median-game setting');
  for(const po of [{median:true}, {}]){
    const html=app.standings(ms(po));
    chk(!/28 of 14/.test(html) && /regular season final · 14 weeks/.test(html), `the header counts weeks, not results (${po.median?'setting kept':'older snapshot, read from the records'})`);
    chk(/6 in the playoffs/.test(html) && /6 out/.test(html) && !/on the bubble/.test(html), 'a finished regular season has no bubble: six in, six out');
    chk(/against the league median/.test(html), 'the 26-2 records are explained');
  }
  // Sleeper's bracket the morning after the quarterfinals: no winner named yet.
  const s=ms({median:true});
  app.setBracket(app.ref(s), [{m:1,r:1,l:null,w:null,t1:6,t2:3},{m:2,r:1,l:null,w:null,t1:7,t2:10},{m:3,r:2,l:null,w:null,t1:12,t2:null,t2_from:{w:1}},{m:4,r:2,l:null,w:null,t1:9,t2:null,t2_from:{w:2}},
    {p:5,m:5,r:2,l:null,w:null,t1:null,t2:null,t2_from:{l:2},t1_from:{l:1}},{p:1,m:6,r:3,l:null,w:null,t1:null,t2:null,t2_from:{w:4},t1_from:{w:3}},{p:3,m:7,r:3,l:null,w:null,t1:null,t2:null,t2_from:{l:4},t1_from:{l:3}}]);
  app.setMu(15, [{roster_id:6,points:137.74},{roster_id:3,points:128.36},{roster_id:7,points:111.66},{roster_id:10,points:144.38},{roster_id:12,points:129.68},{roster_id:9,points:0}]);
  app.setMu(16, mt.map(x=>({roster_id:x.rosterId, points:0})));
  app.TC_SEASON.week=15; app.TC_SEASON.displayWeek=15;
  let br=app.actual(s);
  chk(br.rounds[0].live && !br.rounds[0].games[0].done && br.rounds[1].games[0].b.label==='winner to come', 'while week 15 is on, nothing is settled');
  app.TC_SEASON.week=16;                                         // the NFL week has turned; Sleeper has not named winners
  br=app.actual(s);
  const q=br.rounds[0].games, sf=br.rounds[1].games;
  chk(!br.rounds[0].live && br.rounds[0].final && br.rounds[0].pending, 'the finished round reads final, not live');
  chk(q[0].a.row.seed===4 && q[0].a.won && q[0].b.lost && q[1].a.row.seed===3 && q[1].a.won && q[1].b.row.seed===6, 'higher points advance, the better seed drawn on top');
  chk(seedsOf(sf[0]).join()==='1,4' && seedsOf(sf[1]).join()==='2,3', 'winners are carried into the semifinals: 1 v 4, 2 v 3');
  chk(br.rounds[0].items.map(it=>it.bye?'bye'+it.bye.seed:it.g.a.row.seed+'v'+it.g.b.row.seed).join()==='bye1,4v5,bye2,3v6', 'each bye is drawn beside the game whose winner it meets, not beside the other bye');
  chk(br.rounds[1].items.map(it=>seedsOf(it.g).join('v')).join()==='1v4,2v3', 'the semifinals sit in the order the final takes them');
  chk(!sf[0].done && sf[0].a.pts===0 && !br.champ, 'a round not yet played has no winner (0-0 is not a result)');
  const card=app.card(s);
  chk(/wk 15 · final/.test(card) && /until Sleeper confirms/.test(card), 'the card says the round is final and where the winners came from');
  app.setBracket(app.ref(s), app.getBr().rows.map(m=>m.m===1?Object.assign({},m,{w:3,l:6}):m));
  chk(app.actual(s).rounds[1].games[0].b.row.seed===5, 'once Sleeper names a winner, Sleeper\'s call stands over the points');
  app.TC_SEASON.week=13; app.TC_SEASON.displayWeek=null;
}


console.log('=== an earlier season of the league: every week is played, none is current ===');
{
  const M=(id,w,pf)=>({rosterId:id, ownerId:'p'+id, owner:'o'+id, teamName:'Old '+id, wins:w, losses:14-w, ties:0, fpts:pf, fptsAgainst:1000, division:null, streak:'', players:[]});
  const pt=[M(1,12,1500),M(2,11,1450),M(3,10,1400),M(4,9,1350),M(5,8,1300),M(6,7,1250),M(7,5,1200),M(8,4,1100)];
  const s={provider:'sleeper', leagueId:'LP', season:'2025', myUserId:'p2', rosterPositions:['QB'], playoffs:{teams:6, weekStart:15, divisions:0, divNames:{}, seedType:0, type:0, roundType:0}, teamList:pt,
    seasonChain:[{season:'2026', leagueId:'LN'},{season:'2025', leagueId:'LP'}]};
  app.setSnapshot(s); app.TC_SEASON.year=2026; app.TC_SEASON.week=15; app.TC_SEASON.displayWeek=null;
  chk(app.hist()==='2025' && app.leagueWeek()>18, 'the 2025 league, looked at in week 15 of 2026, is past its last week');
  chk(app.muWeek()===17, 'its matchups open on the title week, not on this season\'s week');
  app.clearMu(); const asked=[]; app.setFetch(async(u)=>{ asked.push(u); return []; });
  app.setBracket(app.ref(s), [{m:1,r:1,w:4,l:5,t1:4,t2:5},{m:2,r:1,w:3,l:6,t1:3,t2:6},{m:3,r:2,w:1,l:4,t1:1,t2:null,t2_from:{w:1}},{m:4,r:2,w:2,l:3,t1:2,t2:null,t2_from:{w:2}},{p:1,m:6,r:3,w:1,l:2,t1:null,t2:null,t1_from:{w:3},t2_from:{w:4}}]);
  let br=app.actual(s);
  chk([15,16,17].every(w=>asked.some(u=>new RegExp('/matchups/'+w+'$').test(u))), 'every round\'s scores are asked for — the later rounds too');
  app.setMu(15,[{roster_id:4,points:110},{roster_id:5,points:90},{roster_id:3,points:120},{roster_id:6,points:80}]);
  app.setMu(16,[{roster_id:1,points:130},{roster_id:4,points:100},{roster_id:2,points:125},{roster_id:3,points:99}]);
  app.setMu(17,[{roster_id:1,points:140.5},{roster_id:2,points:139}]);
  br=app.actual(s);
  chk(br.rounds.every(rd=>!rd.live && rd.final) && br.champ && br.champ.seed===1, 'no round is live; all are final and the champion is named');
  chk(seedsOf(br.rounds[1].games[0]).join()==='1,4' && br.rounds[1].games[0].a.pts===130 && br.rounds[2].games[0].a.pts===140.5 && br.rounds[2].games[0].b.pts===139, 'the semifinals and the final carry their scores');
  const card=app.card(s);
  chk((card.match(/onclick="laBracketGo\(/g)||[]).length===5 && /laBracketGo\(17,1\)/.test(card), 'every played game opens its matchup: five games, the final on week 17');
  app.go(16, 2);
  chk(app.st().muWeek===16 && app.st().seasonPane==='matchup' && app.st().muFocusRoster===2, 'a tap goes to that week\'s matchup pane with that club\'s game asked for');
  app.go(17, 1);
  chk(app.st().muWeek===null && app.muWeek()===17, 'the title week is the pane\'s own default');
  app.st().muFocusRoster=null; app.st().seasonPane=null; app.setSnapshot(null); app.TC_SEASON.week=13;
}

console.log('=== the round on the matchup card: bronze, silver, gold ===');
{
  // Six of twelve make it; 1 and 2 sit out round 1. Week 16 also holds the 5th-place game and
  // week 17 the 3rd-place game: only the title path wears a banner.
  const s6=snap();
  const rows6=[{r:1,m:1,t1:3,t2:6},{r:1,m:2,t1:4,t2:5},
    {r:2,m:3,t1:1,t2:3,t2_from:{w:1}},{r:2,m:4,t1:2,t2:5,t2_from:{w:2}},{r:2,m:5,t1:6,t2:4,t1_from:{l:1},t2_from:{l:2},p:5},
    {r:3,m:6,t1:1,t2:2,t1_from:{w:3},t2_from:{w:4},p:1},{r:3,m:7,t1:3,t2:5,t1_from:{l:3},t2_from:{l:4},p:3}];
  app.setBracket(app.ref(s6), null);
  chk(app.roundOf(s6, 17, 1, 2)===null, 'no banner is guessed before the bracket has been read');
  app.setBracket(app.ref(s6), rows6);
  const r1=app.roundOf(s6, 15, 3, 6), sf=app.roundOf(s6, 16, 5, 2), fin=app.roundOf(s6, 17, 1, 2);
  chk(r1 && r1.tier==='bronze' && r1.label==='Round 1' && r1.leg===null, 'the first round is bronze, "Round 1"');
  chk(sf && sf.tier==='silver' && sf.label==='Semi-Finals', 'the semi-finals are silver, whichever way round the two clubs are given');
  chk(fin && fin.tier==='gold' && fin.label==='Championship' && fin.round===3, 'the title game is gold');
  chk(app.roundOf(s6, 17, 3, 5)===null && app.roundOf(s6, 16, 6, 4)===null, 'the 3rd-place and 5th-place games, played the same weeks, wear nothing');
  chk(app.roundOf(s6, 14, 1, 2)===null && app.roundOf(s6, 17, 9, 10)===null, 'nor does a regular-season week, or two clubs outside the bracket');
  chk(app.roundOf(s6, 16, 1, 2)===null, 'nor a pairing that is in the bracket, but not in that round');
  app.setBracket('some-other-league', rows6);
  chk(app.roundOf(s6, 17, 1, 2)===null, 'another league\'s bracket is never read for this one');
  // four clubs, a two-week final: the semis are silver in week 15, the title game gold in 16 and 17
  const s4=snap({teams:4, roundType:1});
  app.setBracket(app.ref(s4), [{r:1,m:1,t1:1,t2:4},{r:1,m:2,t1:2,t2:3},{r:2,m:3,t1:1,t2:2,p:1},{r:2,m:4,t1:4,t2:3,t1_from:{l:1},t2_from:{l:2},p:3}]);
  const f1=app.roundOf(s4, 16, 1, 2), f2=app.roundOf(s4, 17, 2, 1);
  chk(app.roundOf(s4, 15, 1, 4).tier==='silver' && f1.tier==='gold' && f1.leg.join()==='1,2' && f2.leg.join()==='2,2', 'a four-club bracket starts at silver; a two-week final is gold both weeks and says which');
  const gold=app.banner(fin), silver=app.banner(sf), leg=app.banner(f2);
  chk(/la-po-banner la-po-gold/.test(gold) && />Championship</.test(gold) && (gold.match(/la-po-svg/g)||[]).length===2 && /la-po-spark/.test(gold), 'the gold banner: its name, a trophy at each end, and the sparkle');
  chk(/la-po-silver/.test(silver) && />Semi-Finals</.test(silver) && !/la-po-spark/.test(silver), 'silver has its own colours and no sparkle');
  chk(/laPoB-gold/.test(gold) && /laPoG-silver/.test(silver) && !/laPo[A-Z]-gold/.test(silver) && !/laPo[A-Z]-silver/.test(gold), 'each tier paints from its own gradient, so two rounds on one page cannot share a colour');
  chk(app.trophy('football','gold')!==app.trophy('cup','gold') && /rotate\(-44\)/.test(app.trophy('football','gold')) && !/rotate\(/.test(app.trophy('cup','gold')), 'the title game\'s trophy is the football on its stand; the earlier rounds get the cup');
  chk(/Championship · week 2 of 2/.test(leg), 'a two-week final says which week it is');
  chk(app.banner(null)==='', 'no round, no banner');
  // on the card itself
  app.setSnapshot(s6); app.setBracket(app.ref(s6), rows6); app.TC_SEASON.week=17; app.clearMu();
  const mu=(rid, mid, pts)=>({roster_id:rid, matchup_id:mid, points:pts, starters:[], starters_points:[]});
  app.setMu(17, [mu(1,1,120), mu(2,1,110), mu(3,2,100), mu(5,2,90)]);
  app.st().muWeek=17; app.st().swingHide=true;
  app.st().muFocus=0; const cardA=app.matchup(s6);
  app.st().muFocus=1; const cardB=app.matchup(s6);
  const heroOf=(h)=>((/<div class="card la-mu-hero[^"]*"/.exec(h)||[''])[0]);
  const [title, third] = /la-po-gold/.test(heroOf(cardA)) ? [cardA, cardB] : [cardB, cardA];
  chk(/la-mu-hero la-po la-po-gold/.test(heroOf(title)) && /la-po-banner la-po-gold/.test(title), 'the championship pairing\'s card is gold, banner and border');
  chk(heroOf(third)==='<div class="card la-mu-hero"' && !/la-po-banner/.test(third), 'the 3rd-place card beside it is the plain card');
  app.st().muWeek=null; app.st().muFocus=0; app.st().swingHide=false; app.clearMu(); app.TC_SEASON.week=13;
}

console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'SOME FAILED'}`);
if(pass!==total) process.exit(1);
