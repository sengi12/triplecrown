const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},appendChild(){},insertAdjacentHTML(){},remove(){}};return elStore[id];}
global.document={getElementById:mkEl,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>mkEl('x'+Math.random()),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){}};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};global.fetch=()=>Promise.reject(new Error('offline'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return {
  order:nflDraftOrder, needs:nflDraftNeeds, render:renderNflDraftOrder, traded:NFL_DRAFT_TRADED_R1, tabs:SOS_CHART_TABS,
  advTab, tabNow:advTabNow, catTabs:renderCategoryTabs,
  board:renderProspectBoard, page:renderProspectPage, boardPos:(k)=>{ _pbPos=k; _pbAll=false; }, boardAll:(b)=>{ _pbAll=b; }, boardView:(v)=>{ _pbView=v; }, fits:prospectsForNeed, setBoard:(b)=>{ PROSPECTS=b; _prospectsTried=true; },
  pro:{pid:prospectPid, idOf:prospectIdOf, is:isProspectPid, ensure:prospectEnsure, profile:prospectProfile, panel:renderProspectPanel, units:renderProspectUnits, hero:prospectHeroLine, cfbProfile, college:renderCfbProspect, espnId:resolveEspnAthleteId, shell:renderPlayerCardShell, players:()=>sleeperPlayers, setCfb:(c)=>{ CFB=c; }},
  load:(season, csv)=>{ _weeklyOppBySeason[String(season)]=_parseWeeklySchedule(csv, String(season)); _nflpoMemo={}; _nfldoMemo={}; },
  setDrafts:(d)=>{ DRAFTS=d; _draftsTried=true; _draftsPromise=null; _nfldrMemo={}; _nfldrProjected=false; },
  set:(o)=>{ if(o.nv) NFLVERSE=o.nv; if(o.contracts) CONTRACTS=o.contracts; if(o.players) sleeperPlayers=o.players; if(o.year){ TC_SEASON.year=o.year; } _nfldnMemo={}; },
  divs:SIDEBAR_DIVISIONS, sos:()=>{ SOS={BUF:{rank:1}}; },
};`)();
let pass=0,total=0;
function chk(c,m){ total++; if(c){ pass++; console.log('PASS: '+m); } else console.log('FAIL: '+m); }
function season(yr, games){
  const rows=['season,game_type,week,home_team,away_team,home_score,away_score'];
  const wkOf={};
  games.forEach(g=>{ const [a,b,played]=g; const wk=Math.max(wkOf[a]||0, wkOf[b]||0)+1; wkOf[a]=wk; wkOf[b]=wk;
    rows.push(played===null ? `${yr},REG,${wk},${a},${b},,` : `${yr},REG,${wk},${a},${b},24,17`); });
  app.load(yr, rows.join('\n'));
  return app.order(yr);
}
const at=(o, code)=>o.picks.find(p=>p.code===code);

console.log('=== the order ===');
// [winner(home), loser]. MIA 0-3, TEN 0-2, the rest better.
let o=season(2026, [['BUF','MIA'],['NE','MIA'],['NYJ','MIA'],['HOU','TEN'],['JAX','TEN'],['KC','DEN'],['SF','SEA'],['DET','GB']]);
chk(o && o.picks.length===32 && o.draftYear==='2027', 'all 32 picks, for next spring\'s draft');
chk(new Set(o.picks.map(p=>p.code)).size===32 && o.picks.every((p,i)=>p.pick===i+1), 'every club once, numbered 1 to 32');
chk(o.picks.filter(p=>p.group==='out').length===18 && o.picks.filter(p=>p.group==='wc').length===6 && o.picks.filter(p=>p.group==='div').length===4 && o.picks.filter(p=>p.group==='conf').length===2 && o.picks.filter(p=>p.group==='sb').length===2, '18 out of the playoffs, then 6 / 4 / 2 / 2 by playoff round');
chk(o.picks.slice(0,18).every(p=>p.seed==null) && o.picks.slice(18).every(p=>p.seed!=null), 'no playoff club picks before a club that missed');
chk(o.picks.filter(p=>p.group==='wc').every(p=>p.seed!==1), 'a top seed is never a wild-card round loser (it has the bye)');
const outs=o.picks.filter(p=>p.group==='out');
chk(outs.every((p,i)=>!i || outs[i-1].pct<=p.pct+1e-9), 'out of the playoffs: worst record first');
chk(at(o,'MIA').gb===0 || o.picks[0].gb===0, 'games back are counted from the first pick');

console.log('=== strength of schedule breaks a tie, the weaker schedule first ===');
// MIA and TEN both 0-1. MIA lost to BUF (who then loses twice → weak), TEN lost to HOU (who wins twice → strong).
o=season(2026, [['BUF','MIA'],['HOU','TEN'],['NE','BUF'],['NYJ','BUF'],['HOU','JAX'],['HOU','IND']]);
const mia=at(o,'MIA'), ten=at(o,'TEN');
chk(mia.pct===ten.pct && mia.sos<ten.sos, 'two 0-1 clubs, one with the weaker schedule');
chk(mia.pick<ten.pick && mia.step==='sos' && mia.over.includes('TEN'), 'the weaker schedule picks first, and the row says why');
// games still to play count toward SOS (the whole schedule)
o=season(2026, [['BUF','MIA'],['HOU','TEN'],['KC','DEN'],['MIA','KC',null]]);
chk(Math.abs(at(o,'MIA').sos-1)<1e-9, 'an opponent not played yet still counts in SOS (BUF 1-0 and KC 1-0 → 1.000)');

console.log('=== level on record and schedule: the playoff tiebreak, reversed ===');
// NE and NYJ: both 1-1, same division, same opponents' records; NE beat NYJ → NYJ loses the tiebreak → NYJ picks first.
o=season(2026, [['NE','NYJ'],['NYJ','NE']]);
chk(at(o,'NE').pct===at(o,'NYJ').pct, 'split series: level');
o=season(2026, [['NE','NYJ'],['BUF','NE'],['NYJ','BUF']]);
const ne=at(o,'NE'), nyj=at(o,'NYJ'), buf=at(o,'BUF');
chk(ne.pct===nyj.pct && nyj.pct===buf.pct && Math.abs(ne.sos-nyj.sos)<1e-9, 'three clubs level on record and schedule');
chk([ne,nyj,buf].filter(p=>p.step==='divTie' || p.step==='coin').length>=1, 'the division tiebreak (or the coin) orders them, and is named');

console.log('=== streaks ===');
o=season(2026, [['BUF','MIA'],['NE','MIA'],['NYJ','MIA'],['MIA','KC']]);
chk(at(o,'MIA').streak.res==='W' && at(o,'MIA').streak.n===1, 'a win ends the losing streak: Won 1');
o=season(2026, [['BUF','MIA'],['NE','MIA'],['NYJ','MIA']]);
chk(at(o,'MIA').streak.res==='L' && at(o,'MIA').streak.n===3, 'three straight losses: Lost 3');

console.log('=== traded picks ===');
chk(app.traded['2027'] && app.traded['2027'].IND==='NYJ', 'the 2027 first-round trades are on file');
chk(at(o,'IND').traded && at(o,'IND').owner==='NYJ' && !at(o,'NYJ').traded && at(o,'NYJ').owner==='NYJ', 'the Colts\' pick belongs to the Jets; the Jets keep their own');
let o25=season(2025, [['BUF','MIA']]);
chk(o25.draftYear==='2026' && o25.picks.every(p=>!p.traded) && o25.tradedKnown===false, 'a draft with no trade table shows none and says so');

console.log('=== needs ===');
const codes=app.divs.flatMap(d=>d.teams);
const tbl=(cols, bad)=>({teams:Object.fromEntries(codes.map((c,i)=>[c,{values:{}, ranks:Object.fromEntries(cols.map(k=>[k, bad[c]&&bad[c][k]!=null ? bad[c][k] : 16]))}]))});
const nv=(bad)=>({'2026':{team:{
  offense:tbl(['EPA/Pass','Pass Success Rate','EPA/Rush','Explosive Play Rate','Down Conversion Rate'], bad.offense||{}),
  defense:tbl(['EPA/Pass Allowed','Pass Success Rate','EPA/Rush Allowed','Rush Success Rate','Explosive Play Rate','Down Conversion Rate'], bad.defense||{}),
  offensive_line_pass:tbl(['Overall Score','Pressure Rate'], bad.olp||{}), offensive_line_run:tbl(['Overall Score','Stuff Rate','YAC/Rush','Broken Tackle Rate','ROE/Att','Explosive Run Rate'], {}),
  defensive_line:tbl(['No Blitz Pressure Rate','Pressure Rate','Sacks','Rush Stuff Rate','Missed Tackles'], bad.dl||{}), tendencies:tbl(['Drop Rate'], {}),
}}});
const players={}, contracts={}; let pid=0;
const sign=(team, name, pos, apy, fa, exp, gtdShare)=>{ players[++pid]={name, team, pos, years_exp:exp, active:true}; contracts[name.toLowerCase()]={pos, apy, fa, age:27, total:apy*4, gtd:apy*4*(gtdShare==null?.4:gtdShare)}; };
codes.forEach(c=>{
  // every club: a paid quarterback and money at every other spot, so the baseline is flat
  if(c!=='MIA' && c!=='NE' && c!=='PIT') sign(c, c+' Passer', 'QB', 45e6, 2030, 7);
  ['RB','WR','TE','LT','IDL','EDGE','LB','CB','S'].forEach(p=>sign(c, `${c} ${p} One`, p, 10e6, 2030, 5));
});
sign('MIA', 'Bridge Guy', 'QB', 22.5e6, 2029, 4);                 // mid-money veteran
sign('NE', 'Kid Passer', 'QB', 9e6, 2030, 1, 1);                   // first-round rookie deal: fully guaranteed
sign('PIT', 'Late Pick', 'QB', 1.2e6, 2030, 1, .1);                // a late-round rookie
app.set({year:2026, players, contracts, nv:nv({offense:{MIA:{'EPA/Pass':31,'Pass Success Rate':32}, PIT:{'EPA/Pass':28,'Pass Success Rate':27}}, dl:{KC:{'No Blitz Pressure Rate':32,'Pressure Rate':31,'Sacks':30}}})});
let n=app.needs('2026');
chk(n && Object.keys(n).length===32 && n.MIA.length===10, 'ten position groups scored for every club');
chk(n.MIA[0].pos==='QB' && /not franchise money/.test(n.MIA[0].why.join(' ')) && /Bridge Guy/.test(n.MIA[0].why.join(' ')), 'a bottom passing game and a bridge contract: quarterback is the first need, and it says why');
chk(n.MIA[0].why.some(w=>/32nd in pass success rate/.test(w)), 'the reason names the worst of the unit\'s numbers');
chk(n.BUF[0].pos!=='QB' && n.BUF.find(x=>x.pos==='QB').franchise && n.BUF.findIndex(x=>x.pos==='QB')>=5, 'a franchise contract takes quarterback off the board');
chk(/first-round pick on his rookie deal/.test(n.NE.find(x=>x.pos==='QB').franchise||'') && n.NE.slice(0,3).every(x=>x.pos!=='QB'), 'a first-round pick on his rookie deal is not a quarterback need, whatever he is paid');
chk(n.PIT[0].pos==='QB', 'a late-round rookie on a struggling offense is');
chk(n.KC[0].pos==='EDGE' && /pressure/.test(n.KC[0].why.join(' ')), 'last in pressure without a blitz: edge rusher first');
chk(app.needs('2025')===null, 'needs are for the season in progress only (contracts and rosters are today\'s)');
// expiring money
sign('SF', 'SF CB Two', 'CB', 30e6, 2027, 8);
app.set({year:2026, players, contracts, nv:nv({})});
n=app.needs('2026');
const sfcb=n.SF.find(x=>x.pos==='CB');
chk(sfcb.expiring>.7 && sfcb.next===10e6, 'a contract that ends before the draft is not money committed for it');

console.log('=== the page ===');
o=season(2026, [['BUF','MIA'],['NE','MIA'],['NYJ','MIA'],['HOU','TEN'],['JAX','IND'],['KC','DEN'],['SF','SEA'],['DET','GB'],['MIA','TEN',null]]);
let html=app.render('2026');
chk(/2027 NFL draft order/.test(html) && /if the season ended today/.test(html), 'titled for the draft year, dated to the week');
chk((html.match(/class="do-pick"/g)||[]).length===32, '32 rows');
chk(/Wild card round losers/.test(html) && /Divisional round losers/.test(html) && /Conference championship losers/.test(html) && /Super Bowl/.test(html), 'the playoff rounds are marked off');
const indRow=html.split('<tr').find(r=>/advGotoTeam\('IND'\)/.test(r))||'';
chk(/do-traded/.test(indRow) && /do-own/.test(indRow) && /<b>NYJ<\/b>/.test(indRow) && !/do-own/.test(html.split('<tr').find(r=>/advGotoTeam\('MIA'\)/.test(r))), 'a traded pick shows the club that owns it');
chk(/TOP NEEDS/.test(html) && /do-need do-need-1/.test(html) && /onclick="nflDraftNeedPop\(event\)"/.test(html), 'three needs a row, each a button that opens its reason');
chk(/kept by hand/.test(html) && /TripleCrown's own read/.test(html), 'the note says where the trades and the needs come from');
app.set({year:2030}); app.setDrafts(null);   // the 2027 draft is past by then, and its picks are not on file
html=app.render('2026');
chk(!/TOP NEEDS/.test(html) && (html.match(/class="do-pick"/g)||[]).length===32, 'a past season: the order without needs');
app.load('2031', ''); 
chk(/Loading the 2031 schedule|starts once/.test(app.render('2031')), 'no results yet: a plain holding line');

console.log('=== the prospect board ===');
app.setBoard(null);
chk(app.board('2027')==='', 'no board file: the page simply has no board (after the fetch was tried)');
const mk=(i,pos)=>({rank:i, pos_rank:i, id:String(i), name:`Player ${pos} ${i}`, pos, college:i%7?'Ohio State':'Montana', conf:i%7?'Big Ten':'Big Sky', level:i%7?'P4':'FCS', year:3, ht:74, wt:210,
  games:12, sched:i%7?60:null, score:95-i, raw:95-i, pct:{epa_play:90-i, succ:70}, stats:{rec:60+i, rec_yds:900+i, rec_td:8, ypr:15.2, tgt_share:28.4, yptpa:2.61, dominator:33.3, comp_pct:66.1, pass_yds:3100, pass_td:28, int:6, ypa:8.4, rush_yds:300}});
const bd={schema:'cfb_board_v1', class:2027, season:2026, through_week:15, built:'2026-12-16', players:[]};
for(let i=1;i<=40;i++) bd.players.push(mk(i, ['QB','RB','WR','TE'][i%4]));
app.setBoard(bd); app.boardPos('ALL');
let bh=app.board('2027');
chk(/2027 prospect board/.test(bh) && /through week 15/.test(bh), 'titled for the class and dated to the college week');
chk((bh.match(/class="pb-name"/g)||[]).length===25 && /Show all 40/.test(bh), 'the top 25, with a way to the rest');
app.boardAll(true);
chk((app.board('2027').match(/class="pb-name"/g)||[]).length===40, 'show all lists everybody');
app.boardPos('WR'); bh=app.board('2027');
chk((bh.match(/class="pb-name"/g)||[]).length===10 && !/Player QB/.test(bh) && /<th>Y\/R<\/th>/.test(bh) && /POS RK/.test(bh), 'a position filter: only that position, with its own stat columns');
chk(/sr-cat pb-chip active[^>]*prospectBoardPos\('WR'\)/.test(bh), 'the chosen chip is lit');
app.boardPos('ALL'); bh=app.board('2027');
chk(/Montana · FCS/.test(bh) && /scaled down for the level of competition/.test(bh), 'a small-school player is marked and the hover says his score is scaled');
chk(/production<\/b> board/.test(bh) && /does not know size-speed testing, film or scouting grades/.test(bh) && /Offensive linemen and defenders are not here/.test(bh), 'the note says what the board is and what it cannot see');
chk(app.board('2028')==='', 'a board for a different draft is not shown');
// with a scouting board: it leads, every position, our score beside it
const sc=[['Edge One','EDGE'],['Tackle One','OT'],['Player WR 2','WR'],['Corner One','CB'],['Guard One','OG'],['Edge Two','EDGE']].map(([name,pos],i)=>({id:pos==='WR'?'2':'s'+i, rank:i+1, pos_rank:1, name, pos, college:'Texas', ht:76, wt:250}));
sc[2].score=93; sc[2].prod_rank=1;
bd.scout={source:'ESPN', players:sc}; bd.players[1].scout_rank=3;
app.setBoard(bd); app.boardView(null); app.boardPos('ALL');
bh=app.board('2027');
chk(/ESPN's top 6, every position/.test(bh) && /Edge One/.test(bh) && /Tackle One/.test(bh), 'a published scouting board leads, linemen and defenders included');
chk(/TC SCORE/.test(bh) && /TripleCrown production score — 1st at WR/.test(bh) && (bh.match(/class="do-muted"[^>]*>—/g)||[]).length===5, 'our production score sits beside the players we can score; a dash for the rest');
chk(/ESPN's<\/b> board/.test(bh), 'the note says whose ranking it is');
app.boardPos('OL'); bh=app.board('2027');
chk(/Tackle One/.test(bh) && /Guard One/.test(bh) && !/Edge One/.test(bh), 'OL gathers tackles, guards and centres');
app.boardView('prod'); app.boardPos('ALL'); bh=app.board('2027');
chk(/Production score<\/button>/.test(bh) && /ESPN #3/.test(bh) && /production<\/b> board/.test(bh), 'the production tab is one tap away and shows the scouting rank where there is one');
chk(app.fits('EDGE',3).map(p=>p.name).join()==='Edge One,Edge Two' && app.fits('OL',1)[0].name==='Tackle One' && app.fits('QB',3).length===0, 'a need can name the best of the board at its position');

console.log('=== prospect player cards ===');
(async()=>{})();
{
  const P=app.pro;
  app.set({players:{'4034':{player_id:'4034',name:'Somebody Else',pos:'WR',team:'BUF'}}});
  sc[0].def_unit={schema:'cfb_def_unit_v1', seasons:[{season:2026, team:'Alpha', conf:'SEC', pool:'FBS', plays:600, epa:-0.16, succ:34.5, ly:2.55, stuff:23.3, sack:7.9, pass_epa:-0.2, comp:55.1, expl:6.2, pct:{epa:96, succ:98, ly:92, stuff:93, sack:88, pass_epa:95, comp:90, expl:91}}]};
  sc[1].ol_unit={schema:'cfb_ol_unit_v1', seasons:[{season:2026, team:'Beta', conf:'Big 12', pool:'FBS', rushes:300, dropbacks:280, ly:3.5, stuff:16.2, tfl:10.1, power:71, sack:7.4, opp_elo:1600, pct:{ly:96, stuff:62, tfl:31, power:49, sack:33}}]};
  sc[0].year=3; sc[0].ht=75; sc[0].wt=250;
  bd.players[1].seasons={'2025':{games:12, tgt:90, rec:60, rec_yds:900, team:'Alpha'}, '2026':{games:13, tgt:120, rec:80, rec_yds:1300, team:'Alpha'}};
  bd.players[1].prospect={pick:3, projected:true, age:null, stats:{}, pct:{}, prob:.41, pctl:97, x:{}};
  app.setBoard(bd); app.boardView(null); app.boardPos('ALL');
  bh=app.board('2027');
  chk((bh.match(/class="pb-row" onclick="openProspectCard\('/g)||[]).length===6 && /headshots\/college-football\/players\/full\/s0\.png/.test(bh), 'every scouting row opens a card and carries the college headshot');
  app.boardView('prod'); chk(/class="pb-row"[^>]*onclick="openProspectCard\('2'\)"/.test(app.board('2027')), 'production rows open one too'); app.boardView(null);
  chk(P.pid('123')==='cfb123' && P.idOf('cfb123')==='123' && P.is('cfb123') && !P.is('123') && !P.is('BUF') && !P.is(null), 'a prospect id is prefixed so it cannot collide with a Sleeper id');
  const pid=P.ensure('s0');
  chk(pid==='' , 'an id that is not an ESPN number is not turned into a card');
  sc[0].id='900'; sc[1].id='901'; app.setBoard(Object.assign({}, bd));
  const e=P.ensure('900'), me=P.players()['cfb900'];
  chk(e==='cfb900' && me && me.name==='Edge One' && me.pos==='EDGE' && me.prospect===true && me.cfb_id==='900' && me.team==='' && me.height===75 && me.weight===250 && me.class_year==='Jr' && me.draft_class===2027, 'he is added to the player map with his size, school and class');
  chk(P.players()['4034'].name==='Somebody Else' && P.ensure('31337')==='', 'real players are untouched, and somebody on neither board gets no card');
  chk(P.ensure('cfb2')==='cfb2' && P.players()['cfb2'].pos==='WR', 'a production-board player resolves by pid as well');
  const prof=P.cfbProfile('cfb2');
  chk(prof && prof.pos==='WR' && prof.board===true && prof.final==='2026' && prof.rep==='2026' && prof.class===2027 && Object.keys(prof.seasons).join()==='2025,2026' && prof.prospect.projected===true && prof.scout_src==='ESPN', 'the card reads his profile in the seed\'s college shape');
  chk(P.cfbProfile('4034')===null || P.cfbProfile('4034')===undefined || !P.cfbProfile('4034'), 'a real player still reads the seed');
  const panel=P.panel('cfb2');
  chk(/ESPN RANK/.test(panel) && /#3/.test(panel) && /TC SCORE/.test(panel) && /on production/.test(panel), 'the strip shows where each board has him');
  chk(/skill positions only/.test(P.panel('cfb900')) && !/GRADE/.test(P.panel('cfb900')), 'a defender has a rank and no production score; no grade until the source publishes one');
  sc[0].grade=93.5; chk(/ESPN GRADE/.test(P.panel('cfb900')) && /93\.5/.test(P.panel('cfb900')), 'the scouting grade shows once it is published');
  bh=app.board('2027'); chk(/>GRADE<\/th>/.test(bh) && /<b>93\.5<\/b>/.test(bh), 'and the board grows a grade column'); delete sc[0].grade;
  const du=P.units('cfb900');
  chk(/College defense context/.test(du) && /defense's<\/b> numbers/.test(du) && /-0\.160/.test(du) && /96th percentile of FBS defenses/.test(du) && /not a grade of him/.test(du), 'a defender gets his defense\'s numbers, labelled as the unit\'s');
  P.ensure('901'); const ou=P.units('cfb901');
  chk(/College line context/.test(ou) && /unit's<\/b> numbers/.test(ou) && !/defense context/.test(ou), 'a lineman gets his line\'s, the same panel rookie linemen have');
  chk(P.units('cfb2')==='', 'a skill player has neither');
  chk(/PROSPECT/.test(P.hero('cfb900')) && /2027 draft/.test(P.hero('cfb900')) && /#1/.test(P.hero('cfb900')), 'the hero says which draft and where he is ranked');
  P.setCfb({headline:{WR:['dominator','epa_play']}, labels:{dominator:'Dominator', epa_play:'EPA/play'}, reference:{classes:[2018,2025]}, players:{}, class:2026});
  const cp=P.college('cfb2');
  chk(/College production/.test(cp) && /players who reached the NFL/.test(cp) && /2026 season/.test(cp) && !/final season/.test(cp), 'the College panel renders for him, against the right pool');
  chk(/data-note-player-name="Player WR 2"/.test(cp) && /data-note-player-id="cfb2"/.test(cp), 'a note on his card is filed under his name');
  chk(/PROJECTED — assumes he is drafted where ESPN ranks him \(#3\)/.test(cp) && /age and combine testing arrive in the spring/.test(cp) && !/undrafted/.test(cp), 'the prospect grade is marked as projected from the rank');
  P.espnId('cfb900', 'Edge One', 'college-football').then(a=>P.espnId('cfb900','Edge One','nfl').then(n=>{
    chk(a==='900' && n===null, 'his college game logs come straight off the id; no by-name NFL lookup');
    finish();
  }));
}
function finish(){
delete bd.scout; app.setBoard(bd); app.boardView(null);
chk(/production<\/b> board/.test(app.board('2027')) && !/pb-views/.test(app.board('2027')), 'no scouting board published: the production board stands alone');
app.set({year:2026});
season(2026, [['BUF','MIA'],['HOU','TEN'],['MIA','TEN',null]]);
chk(!/id="pbBoard"/.test(app.render('2026')) && /advTab\('prospects'\)/.test(app.render('2026')), 'the Draft Order page links to the board instead of carrying it');
chk(/id="pbBoard"/.test(app.page('2026')) && /The 2026 class has been drafted/.test(app.page('2025')) && /advTab\('draft'\)/.test(app.page('2025')), 'the Prospects page shows the coming class; a class already drafted points at its draft');
sc[3].pos='QB'; sc[3].low={key:'dropbacks', n:106, floor:200}; sc[4].pos='QB'; sc[3].id='903'; sc[4].id='904';
bd.scout={source:'ESPN', players:sc}; app.setBoard(Object.assign({}, bd)); app.pro.ensure('903'); app.pro.ensure('904');
chk(/106 dropbacks this season · 200 needed to rank/.test(app.pro.panel('cfb903')) && /no 2026 snaps on record/.test(app.pro.panel('cfb904')), 'a ranked skill player without a score says exactly why');
delete bd.scout; app.setBoard(bd);

console.log('=== the Advanced tab ===');
chk(app.tabs.includes('draft'), 'draft is one of the league pages');
app.sos(); app.advTab('draft');
chk(app.tabNow()==='draft', 'advTab(draft) lands on it');
chk(/advTab\('draft'\)/.test(app.catTabs()), 'and the tab row offers it');
chk(app.tabs.includes('prospects') && /advTab\('prospects'\)/.test(app.catTabs()), 'Prospects is its own league page, next to Draft Order');
app.advTab('prospects'); chk(app.tabNow()==='prospects', 'advTab(prospects) lands on it');
console.log(`\nRESULT: ${pass}/${total} passed`);
process.exit(pass===total?0:1);
}
