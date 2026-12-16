const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},appendChild(){},insertAdjacentHTML(){},remove(){}};return elStore[id];}
global.document={getElementById:mkEl,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>mkEl('x'+Math.random()),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){}};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};global.fetch=()=>Promise.reject(new Error('offline'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return {
  order:nflDraftOrder, needs:nflDraftNeeds, render:renderNflDraftOrder, traded:NFL_DRAFT_TRADED_R1, tabs:SOS_CHART_TABS,
  advTab, tabNow:advTabNow, catTabs:renderCategoryTabs,
  board:renderProspectBoard, boardPos:(k)=>{ _pbPos=k; _pbAll=false; }, boardAll:(b)=>{ _pbAll=b; }, boardView:(v)=>{ _pbView=v; }, fits:prospectsForNeed, setBoard:(b)=>{ PROSPECTS=b; _prospectsTried=true; },
  load:(season, csv)=>{ _weeklyOppBySeason[String(season)]=_parseWeeklySchedule(csv, String(season)); _nflpoMemo={}; _nfldoMemo={}; },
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
app.set({year:2030});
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
chk(/TC SCORE/.test(bh) && /TripleCrown production score — 1st at WR/.test(bh) && (bh.match(/class="do-muted">—/g)||[]).length===5, 'our production score sits beside the players we can score; a dash for the rest');
chk(/ESPN's<\/b> board/.test(bh), 'the note says whose ranking it is');
app.boardPos('OL'); bh=app.board('2027');
chk(/Tackle One/.test(bh) && /Guard One/.test(bh) && !/Edge One/.test(bh), 'OL gathers tackles, guards and centres');
app.boardView('prod'); app.boardPos('ALL'); bh=app.board('2027');
chk(/Production score<\/button>/.test(bh) && /ESPN #3/.test(bh) && /production<\/b> board/.test(bh), 'the production tab is one tap away and shows the scouting rank where there is one');
chk(app.fits('EDGE',3).map(p=>p.name).join()==='Edge One,Edge Two' && app.fits('OL',1)[0].name==='Tackle One' && app.fits('QB',3).length===0, 'a need can name the best of the board at its position');
delete bd.scout; app.setBoard(bd); app.boardView(null);
chk(/production<\/b> board/.test(app.board('2027')) && !/pb-views/.test(app.board('2027')), 'no scouting board published: the production board stands alone');
app.set({year:2026});
season(2026, [['BUF','MIA'],['HOU','TEN'],['MIA','TEN',null]]);
chk(/id="pbBoard"/.test(app.render('2026')), 'the board sits on the Draft Order page');

console.log('=== the Advanced tab ===');
chk(app.tabs.includes('draft'), 'draft is one of the league pages');
app.sos(); app.advTab('draft');
chk(app.tabNow()==='draft', 'advTab(draft) lands on it');
chk(/advTab\('draft'\)/.test(app.catTabs()), 'and the tab row offers it');
console.log(`\nRESULT: ${pass}/${total} passed`);
process.exit(pass===total?0:1);
