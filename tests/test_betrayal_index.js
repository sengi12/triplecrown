// The Betrayal Index (Advanced): each quarterback's own EPA rank against his team's defense
// and special teams rank, per start, among quarterbacks with three or more starts.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},dataset:{},classList:{add(){},remove(){},toggle(){}},setAttribute(){},getAttribute(){return '';},appendChild(){},querySelectorAll:()=>[],addEventListener(){}};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){}}),body:{appendChild(){}},addEventListener(){}};
global.window={};global.Chart=function(){return{destroy(){}}};global.confirm=()=>1;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.AbortController=class{constructor(){this.signal={}}abort(){}};global.localStorage={getItem:()=>null,setItem(){},removeItem(){}};global.fetch=()=>Promise.reject(new Error('offline'));
const fs=require('fs');const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return { table:betrayalTable, page:renderBetrayalIndex, svg:betrayalChartSVG, surname:_betraySurname, tabs:renderCategoryTabs, sos:renderSOSView, navKey:tcNavKey, TABS:SOS_CHART_TABS,
  setTab:(t)=>{ _sosChartTab=t; }, focus:(id)=>{ _betrayFocus=id; }, sort:(c,d)=>{ _betraySort=c; _betraySortDir=d; },
  setPack:(season,pack)=>{ NFLVERSE[season]=Object.assign(NFLVERSE[season]||{}, {adv_weekly:pack, team:{}}); _betrayMemo={}; },
  clear:(season)=>{ NFLVERSE[String(season)]={team:{}}; _betrayMemo={}; _advPowerKick={}; },
  setSOS:(s)=>{ SOS=s; }, setSeason:(y)=>{ sharpSeasonOverride=String(y); _sharpSeasonAtOverride=String(activeSeason); },
  setRange:(f)=>{ _advGetWeekRange=f; }, setPicks:(f)=>{ _advWeekPicks=f; }, setEnsure:(f)=>{ ensureNflverseSection=f; } };`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};

// four quarterbacks over four weeks: [week, team, id, name, qb_epa, off_epa, dst_epa]
const G=[];
const add=(wk,tm,id,nm,qb,dst)=>G.push([wk,tm,id,nm,qb,qb+1,dst]);
[1,2,3,4].forEach(w=>{ add(w,'AAA','q1','Ace Alpha',10,-9);        // best QB, worst defense: betrayed
                        add(w,'BBB','q2','Bo Bravo Jr.',5,2);
                        add(w,'CCC','q3','Cy Charlie',0,5);
                        add(w,'DDD','q4','Dee Delta',-8,9); });     // worst QB, best defense: propped up
add(1,'EEE','q5','Ed Echo',30,30); add(2,'EEE','q5','Ed Echo',30,30);   // two starts: below the bar
app.setPack('2031',{weeks:[1,2,3,4],cols:[],teams:{},qb_games:G});
app.setRange(()=>[1,18]); app.setPicks(()=>new Set());

console.log('=== the table ===');
let T=app.table('2031',1,18,null);
chk(T.n===4 && T.min===3 && !T.rows.some(r=>r.qid==='q5'), 'three starts to qualify: a two-start quarterback is left out');
const by={}; T.rows.forEach(r=>by[r.qid]=r);
chk(by.q1.qbRank===1 && by.q1.dstRank===4 && by.q1.gap===3, 'the best quarterback with the worst defense and special teams is betrayed by three places');
chk(by.q4.qbRank===4 && by.q4.dstRank===1 && by.q4.gap===-3, 'the worst quarterback with the best is propped up by three');
chk(by.q2.gap===1 && by.q3.gap===-1 && T.rows.map(r=>r.qid).join()==='q1,q2,q3,q4', 'rows run in order of the quarterback\'s own rank');
chk(by.q1.starts===4 && Math.abs(by.q1.qbPer-10)<1e-9 && Math.abs(by.q1.dstPer+9)<1e-9, 'both numbers are per start');
T=app.table('2031',1,2,null);
chk(T.min===2 && T.n===5 && T.rows[0].qid==='q5' && T.weeks.join()==='1,2', 'a two-week window asks for a start in each week, and ranks on those weeks alone');
T=app.table('2031',1,18,new Set([4]));
chk(T.picked && T.weeks.join()==='4' && T.n===4 && T.min===1, 'picked weeks count only those weeks');
const moved=G.concat([5,6,7].map(w=>[w,'ZZZ','q1','Ace Alpha',-20,-19,20]), [[5,'YYY','q2','Bo Bravo Jr.',5,6,2]]);
app.setPack('2032',{weeks:[1,2,3,4,5,6,7],cols:[],teams:{},qb_games:moved});
T=app.table('2032',1,18,null); const st=T.rows.filter(r=>r.qid==='q1');
chk(st.length===2 && st.every(r=>r.split) && st.find(r=>r.team==='AAA').starts===4 && st.find(r=>r.team==='ZZZ').starts===3, 'a quarterback who changed clubs is one entry per club, each with its own starts');
chk(st.find(r=>r.team==='AAA').gap>0 && st.find(r=>r.team==='ZZZ').gap<0, 'so he can be betrayed at one stop and propped up at the next');
chk(T.rows.filter(r=>r.qid==='q2').length===1 && !T.rows.find(r=>r.qid==='q2').split && T.rows.find(r=>r.qid==='q2').team==='BBB', 'a stint short of the bar is left out, and the one that counts is not marked as split');
{ app.setSeason('2032'); const hh=app.page('2032'); app.setSeason('2031');
  chk(/Alpha <tspan class="bt-name-tm">AAA<\/tspan>/.test(hh) && /Alpha <tspan class="bt-name-tm">ZZZ<\/tspan>/.test(hh) && /his starts for this club only/.test(hh), 'the chart and the table say which club each of his entries is'); }
chk(app.surname('Bo Bravo Jr.')==='Bravo' && app.surname('Ace Alpha')==='Alpha' && app.surname('Cher')==='Cher', 'the chart labels by surname, a Jr. not mistaken for one');

console.log('=== the page ===');
app.setSeason('2031');
let h=app.page('2031');
chk(/2031 Betrayal Index/.test(h) && /quarterbacks with 3\+ starts in weeks 1–4/.test(h), 'the heading names the season, the bar and the weeks');
chk((h.match(/class="bt-col /g)||[]).length===4 && (h.match(/class="bt-qb"/g)||[]).length===4 && (h.match(/class="bt-dst"/g)||[]).length===4 && (h.match(/class="bt-line"/g)||[]).length===4, 'one column a quarterback: his dot, his defense and special teams\' dot, the line between');
chk((h.match(/bt-col bt-red/g)||[]).length===2 && (h.match(/bt-col bt-blue/g)||[]).length===2, 'betrayed columns are red, propped-up ones blue');
chk(h.indexOf('>Alpha<')<h.indexOf('>Bravo<') && h.indexOf('>Bravo<')<h.indexOf('>Delta<'), 'columns run left to right by the quarterback\'s own rank');
chk(/MOST BETRAYED<\/span>.*Ace Alpha.*\+3/.test(h.replace(/\n/g,' ')) && /MOST PROPPED UP<\/span>.*Dee Delta.*−3/.test(h.replace(/\n/g,' ')), 'the leaders of each kind are called out above the chart');
chk(/class="sr-league-table bt-table"/.test(h) && (h.match(/<tr class="pw-row /g)||[]).length===4 && /QB EPA/.test(h) && /DEF \+ ST EPA/.test(h) && /BETRAYAL ▼/.test(h), 'the table under it lists every quarterback, most betrayed first');
chk(h.indexOf('Ace Alpha', h.indexOf('bt-table'))<h.indexOf('Dee Delta', h.indexOf('bt-table')), 'in that order');
chk(/\+10\.0/.test(h) && /−9\.0/.test(h) && /betrayed<\/span>/.test(h) && /propped up<\/span>/.test(h), 'each rank carries its EPA a start, each gap its word');
chk(/After The Athletic's index of the same name/.test(h) && /only the games he started/.test(h), 'the note says what is measured and where the idea comes from');
app.focus('q3|CCC'); h=app.page('2031');
chk((h.match(/bt-col [a-z-]+ bt-focus/g)||[]).length===1 && (h.match(/bt-dim/g)||[]).length===3 && /pw-row-focus/.test(h) && /Cy Charlie: 3rd himself, defense and special teams 2nd · propped up by 1/.test(h), 'following one quarterback lights his column and row and says where he stands');
app.focus(null);
app.sort('qbRank',1); h=app.page('2031');
chk(/QB EPA ▲/.test(h) && h.indexOf('Ace Alpha', h.indexOf('bt-table'))<h.indexOf('Bo Bravo', h.indexOf('bt-table')), 'the table sorts on any column');
app.sort('gap',-1);
app.setRange(()=>[3,4]); h=app.page('2031');
chk(/weeks 3–4 \(the week range above\)/.test(h) && /2\+ starts/.test(h), 'the league-wide week filter narrows the starts counted');
app.setRange(()=>[1,18]);

console.log('=== before the data is in ===');
app.clear('2033'); let asked=null; app.setEnsure((sec,s)=>{ asked=[sec,String(s)]; return new Promise(()=>{}); });
h=app.page('2033');
chk(/reading the season's play-by-play/.test(h) && asked && asked[0]==='adv_weekly' && asked[1]==='2033', 'a season whose weekly file is not loaded yet says so and asks for it');
app.setPack('2034',{weeks:[1],cols:[],teams:{}});
chk(/have not been built yet/.test(app.page('2034')), 'a weekly file from before the index says the starts are still to come');

console.log('=== in the Advanced view ===');
app.setSOS({AAA:{win_total:9,rank:1,name:'A'}});
const tabs=app.tabs();
chk(/advTab\('betrayal'\)[^>]*>Betrayal Index</.test(tabs) && tabs.indexOf("advTab('power')")<tabs.indexOf("advTab('betrayal')") && tabs.indexOf("advTab('betrayal')")<tabs.indexOf("advTab('playoffs')"), 'Betrayal Index is its own page, beside Power Score');
chk(app.TABS.includes('betrayal'), 'and a page the view can be sent to');
app.setTab('betrayal'); const v=app.sos();
chk(/2031 Betrayal Index/.test(v) && !/sos-table|pw-table|SOS RANK/.test(v), 'it stands alone: no schedule table under it');
app.setTab('sos');
chk(app.navKey({phase:'AdvancedLeague', adv:{table:'__sos__', chart:'betrayal'}})==='adv|betrayal', 'the back button treats it as its own page');

console.log('\nRESULT: '+pass+'/'+total+' '+(pass===total?'ALL PASS':'SOME FAILED'));
process.exit(pass===total?0:1);
