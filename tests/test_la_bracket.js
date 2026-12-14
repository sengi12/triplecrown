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
const app=new Function(code+`return { TC_SEASON, format:laBracketFormat, projected:laBracketProjected, actual:laBracketActual, card:laBracketCardHTML,
  order:_bkOrder, pick:(id,k,sd)=>{ (_bkPicks[id]=_bkPicks[id]||{})[k]=sd; }, clearPicks:()=>{ _bkPicks={}; }, scen:bkScenarios, compute:bkCompute, open:bkOpen, standings:laStandingsView, fmt:_laPlayoffFormat,
  setBracket:(ref, rows)=>{ _laBr={ref, rows, fetching:false, at:Date.now()}; }, ref:(s)=>laSnapshotRef(s), getBr:()=>_laBr,
  setMu:(wk, rows)=>{ _laMu.byWeek[wk]={rows, fetchedAt:Date.now(), sig:''}; },
  setFetch:(f)=>{ sleeperFetch=f; }, setSnapshot:(s)=>{leagueSnapshot=s;}, setPhaseVar:(p)=>{currentPhase=p;} };`)();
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

console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'SOME FAILED'}`);
if(pass!==total) process.exit(1);
