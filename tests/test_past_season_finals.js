// A finished season shows what happened: the playoffs as they were played (every game and
// its score, the conference champions, the Super Bowl) and the draft as it was held (every
// pick, the club that made it, the player — each a player card). Driven by the real 2021–25
// results (tests/fixtures/nfl_games_2021_2025.csv, cut from nflverse games.csv) and the
// shipped draft file, so the tiebreak code is also checked against five real brackets.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},appendChild(){},setAttribute(){},getAttribute(){return null},value:'',checked:false,dataset:{}};return elStore[id];}
global.document={getElementById:mkEl,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>mkEl('x'+Math.random()),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){}};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return {
  picture:nflPlayoffPicture, render:renderNflPlayoffPicture, post:nflPostseason, losers:nflPostseasonLosers, sbName:nflSuperBowlName,
  order:nflDraftOrder, renderDraft:renderNflDraftOrder, results:nflDraftResults, readable:nflDraftsReadable, isPast:nflDraftIsPast, page:renderProspectPage,
  round:(r)=>{ _nfldrRound=r; _nfldrTeam=''; }, team:(t)=>{ _nfldrTeam=t; }, projected:(b)=>{ _nfldrProjected=b; },
  load:(season, csv)=>{ _weeklyOppBySeason[String(season)]=_parseWeeklySchedule(csv, String(season)); _nflpoMemo={}; _nfldoMemo={}; },
  setDrafts:(d)=>{ DRAFTS=d; _draftsTried=true; _draftsPromise=null; _nfldrMemo={}; _nfldrProjected=false; _nfldrRound=1; _nfldrTeam=''; },
  setYear:(y)=>{ TC_SEASON.year=y; }, setPlayers:(p)=>{ sleeperPlayers=p; },
  openPick:nflDraftOpenPick, hookCard:(fn)=>{ openPlayerCard=fn; }, setBoard:(b)=>{ PROSPECTS=b; _prospectsTried=true; },
};`)();
let pass=0,total=0;
function chk(c,m){ total++; if(c){ pass++; console.log('PASS: '+m); } else console.log('FAIL: '+m); }
const CSV=fs.readFileSync(path.join(__dirname,'fixtures','nfl_games_2021_2025.csv'),'utf8');
const DRAFTS=JSON.parse(fs.readFileSync(path.join(__dirname,'..','seeds','triplecrown_seed.drafts.json'),'utf8'));
const hdr=CSV.split('\n')[0];

console.log('=== the postseason comes out of the same schedule file ===');
app.load(2025, CSV);
let po=app.post('2025');
chk(po && po.rounds.WC.length===6 && po.rounds.DIV.length===4 && po.rounds.CON.length===2 && po.rounds.SB.length===1, '2025: six wild-card games, four divisional, two title games, one Super Bowl');
chk(po.done && po.champion==='SEA' && po.runnerUp==='NE' && po.played===13, 'Seattle beat New England in the last of 13 games');
chk(po.rounds.SB[0].neutral && po.rounds.SB[0].hs===13 && po.rounds.SB[0].as===29, 'the score is kept by side: 29-13, on a neutral field');
chk(po.rounds.WC.every(g=>g.conf==='AFC'||g.conf==='NFC') && po.rounds.WC.filter(g=>g.conf==='AFC').length===3 && po.rounds.SB[0].conf===null, 'every game knows its conference; the Super Bowl has none');
chk(po.rounds.WC.find(g=>g.home==='CAR').away==='LAR' && po.rounds.WC.find(g=>g.home==='CAR').winner==='LAR', 'nflverse\'s "LA" is the app\'s LAR');
chk(app.picture('2025').done && app.picture('2025').played===272, 'and the regular season is untouched by it: 272 games, none of them a playoff game');
chk(app.sbName('2025')==='Super Bowl LX' && app.sbName('2021')==='Super Bowl LVI' && app.sbName('1966')==='Super Bowl I', 'the Super Bowl is numbered from the season');

console.log('=== our seeds against five real brackets ===');
['2021','2022','2023','2024','2025'].forEach(yr=>{
  app.load(yr, CSV);
  const pic=app.picture(yr), p=app.post(yr);
  const seed={}; pic.conferences.forEach(cf=>cf.seeds.forEach(r=>{ seed[r.code]=r.seed; }));
  // The league pairs 2v7, 3v6, 4v5 at the better seed's ground; the top seed sits out.
  const wcOk=p.rounds.WC.every(g=>seed[g.home] && seed[g.away] && seed[g.home]+seed[g.away]===9 && seed[g.home]<seed[g.away]);
  const inWc=new Set(p.rounds.WC.flatMap(g=>[g.home,g.away]));
  const byeOk=pic.conferences.every(cf=>!inWc.has(cf.seeds[0].code) && cf.seeds.slice(1).every(r=>inWc.has(r.code)));
  // Re-seeding: in the divisional round the top seed meets the lowest seed left.
  const dvOk=p.rounds.DIV.every(g=>seed[g.home]<seed[g.away]) && pic.conferences.every(cf=>{ const g=p.rounds.DIV.filter(x=>x.conf===cf.conf); const top=g.find(x=>seed[x.home]===1); return top && seed[top.away]===Math.max(...g.map(x=>seed[x.away])); });
  chk(wcOk && byeOk && dvOk, `${yr}: the seeds this page computes are the seeds the league played (2v7 · 3v6 · 4v5, bye for #1, re-seeded)`);
});

console.log('=== a finished season renders the results, not the picture ===');
app.load(2025, CSV);
let html=app.render('2025');
chk(/2025 NFL playoffs/.test(html) && /final · \S[^<]* won Super Bowl LX/.test(html), 'the head says how it ended');
chk(!/if the season ended today/.test(html) && !/bk-pickable/.test(html) && !/tap a team to advance/.test(html) && !/Sniffin/.test(html), 'no "what if": nothing to pick, nobody in the hunt');
chk((html.match(/class="po-pts"/g)||[]).length===26, 'a score for both clubs in all 13 games');
const sides=html.split('<div class="bk-side').slice(1);
const side=(code, pts)=>sides.find(x=>new RegExp(`<b>${code}</b>`).test(x) && new RegExp(`class="po-pts">${pts}<`).test(x))||'';
chk(/^ bk-win po-won/.test(side('SEA',29)) && /bk-lose/.test(side('NE',13)), 'the winner is marked and the loser dimmed');
chk(/are the 2025 champions/.test(html) && /29–13 over /.test(html) && /Feb 8, 2026/.test(html), 'the Super Bowl card names the champion, the score and the day');
chk((html.match(/bk-upset/g)||[]).length===po.rounds.WC.concat(po.rounds.DIV, po.rounds.CON).filter(g=>{ const s={}; app.picture('2025').conferences.forEach(cf=>cf.seeds.forEach(r=>{ s[r.code]=r.seed; })); return s[g.winner]>s[g.loser]; }).length, 'an upset by seed gets the gold border, and only an upset');
chk((html.match(/bk-byelbl/g)||[]).length===2 && /Missed the playoffs/.test(html) && /How the seeds were decided/.test(html), 'each top seed has its bye; the clubs that missed and the tiebreaks are still there');
chk(/AFC Championship/.test(html) && (html.match(/won the conference/g)||[]).length===2, 'each conference names its champion');
chk(!/undefined|NaN|null/.test(html.replace(/<img[^>]*>/g,'')), 'no undefined / NaN / null in the page');

console.log('=== a bracket still being played ===');
// 2025 with the conference title games and the Super Bowl not yet played.
const partial=CSV.split('\n').filter(l=>l===hdr || l.startsWith('2025,')).map(l=>{
  const c=l.split(','); if(c[1]==='CON'){ c[5]=''; c[7]=''; } return c[1]==='SB' ? null : c.join(',');
}).filter(Boolean).join('\n');
app.load(2025, partial);
po=app.post('2025'); html=app.render('2025');
chk(po && !po.done && po.played===10 && po.champion===null && app.losers('2025')===null, 'ten games played, no champion yet');
chk(/in progress · 10 of 13 games played/.test(html) && /Decided once both conference title games are played/.test(html), 'the page says it is in progress and leaves the Super Bowl open');
chk((html.match(/class="po-pts"/g)||[]).length===20 && /bk-open/.test(html), 'scores for what has been played; the title games are drawn without one');
// A season in progress: no playoff game exists yet, so the picture is what shows.
const inSeason=CSV.split('\n').filter(l=>l===hdr || l.startsWith('2025,REG')).map(l=>{ const c=l.split(','); if(Number(c[2])>=17){ c[5]=''; c[7]=''; } return c.join(','); }).join('\n');
app.load(2025, inSeason);
chk(app.post('2025')===null && /if the season ended today/.test(app.render('2025')) && /bk-pickable/.test(app.render('2025')), 'a season in progress keeps the playoff picture and its pick-a-winner bracket');
// The regular season is over but the schedule file has no playoff game yet: final seeding.
app.load(2025, CSV.split('\n').filter(l=>l===hdr || l.startsWith('2025,REG')).join('\n'));
chk(app.post('2025')===null && /final seeding/.test(app.render('2025')), 'final standings before the bracket is in the file: the seeding, still as a picture');

console.log('=== the draft order reads the real playoff results ===');
app.load(2025, CSV); app.setDrafts(null); app.setYear(2025);
let o=app.order('2025');
const grp=(g)=>o.picks.filter(p=>p.group===g).map(p=>p.code);
chk(o.projectedPlayoffs===false && o.picks.length===32 && new Set(o.picks.map(p=>p.code)).size===32, 'all 32 clubs, and the playoff rounds are no longer projected');
chk(o.picks[31].code==='SEA' && o.picks[30].code==='NE', 'the champion picks last, the Super Bowl loser 31st');
chk(grp('conf').sort().join()==='DEN,LAR' && grp('div').sort().join()==='BUF,CHI,HOU,SF' && grp('wc').sort().join()==='CAR,GB,JAX,LAC,PHI,PIT', 'each club sits in the round it really lost in');
chk(grp('out').length===18 && o.picks.slice(0,18).every(p=>p.seed==null), 'the 18 that missed still come first, worst record first');
html=app.renderDraft('2025');
chk(/from the final standings and the playoff results/.test(html) && !/projected by record/.test(html) && /as the playoffs were played/.test(html), 'and the page says so');
app.load(2025, partial); o=app.order('2025');
chk(o.projectedPlayoffs===true, 'until the Super Bowl is played the rounds stay a projection');

console.log('=== the draft as it happened ===');
app.load(2025, CSV); app.setDrafts(DRAFTS); app.setYear(2026);
let d=app.results('2026');
chk(d && d.picks.length>=250 && d.rounds.join()==='1,2,3,4,5,6,7' && d.picks.every((p,i)=>p.pick===i+1), 'the 2026 draft: seven rounds, every pick in order');
chk(d.picks[0].name==='Fernando Mendoza' && d.picks[0].team==='LV' && d.picks[0].slot===1 && d.picks.filter(p=>p.round===1).length===32, 'the first pick, the club that made it, 32 in the first round');
chk(app.results('2027')===null && app.isPast('2026') && !app.isPast('2027'), 'a draft not yet held is not there, and the app knows which is which');
html=app.renderDraft('2025');
chk(/2026 NFL Draft/.test(html) && /the picks as they were made/.test(html) && (html.match(/class="do-pick"/g)||[]).length===32, 'a past season\'s Draft Order page is the real first round');
chk(/onclick="nflDraftOpenPick\('2026',1\)"/.test(html) && />Fernando Mendoza</.test(html) && /advGotoTeam\('LV'\)/.test(html) && />Indiana</.test(html), 'each row: the player (a card), the club (its page), the college');
chk(!/TOP NEEDS/.test(html) && !/if the season ended today/.test(html), 'no needs column and no projection wording');
chk((html.match(/nflDraftRound\(/g)||[]).length===8 && /class="sr-cat pb-chip active" onclick="nflDraftRound\(1\)"/.test(html) && /<option value="">Every club<\/option>/.test(html), 'a chip a round plus all of them, and a club picker');
app.round(4); html=app.renderDraft('2025');
chk((html.match(/class="do-pick"/g)||[]).length===d.picks.filter(p=>p.round===4).length && /round 4/.test(html) && /4\.01/.test(html), 'another round');
app.round('all'); html=app.renderDraft('2025');
chk((html.match(/class="do-pick"/g)||[]).length===d.picks.length && (html.match(/class="do-sep"/g)||[]).length===7, 'all of it, a heading a round');
app.team('NYJ'); html=app.renderDraft('2025');
const nyj=d.picks.filter(p=>p.team==='NYJ');
chk((html.match(/class="do-pick"/g)||[]).length===nyj.length && nyj.filter(p=>p.round===1).length>=2 && / · \d+ picks</.test(html) && /<option value="NYJ" selected>/.test(html), 'one club\'s class, traded picks included (the Jets made several first-round picks)');
app.team(''); app.round(1); app.projected(true); html=app.renderDraft('2025');
chk(/2026 NFL draft order/.test(html) && /before trades/.test(html) && /nflDraftShowProjected\(false\)/.test(html) && (html.match(/class="do-pick"/g)||[]).length===32, 'the order the standings set is one tap away, and has the way back');
app.projected(false);
chk(/nflDraftShowProjected\(true\)/.test(app.renderDraft('2025')), 'and the results link to it');
['2021','2022','2023','2024'].forEach(yr=>{ app.load(yr, CSV); });
chk(['2021','2022','2023','2024'].every(yr=>/the picks as they were made/.test(app.renderDraft(yr))), 'every past season the app carries has its draft');
chk(!/undefined|NaN|null/.test(app.renderDraft('2025').replace(/<img[^>]*>/g,'')), 'no undefined / NaN / null in the page');
const evil={schema:1, cols:DRAFTS.cols, drafts:{'2026':[[1,1,'LV','<img src=x onerror=1>',"Q'B",'A&M <b>','00-1']]}};
app.setDrafts(evil); html=app.renderDraft('2025');
chk(!/<img src=x/.test(html) && /&lt;img src=x/.test(html) && /A&amp;M/.test(html), 'names and colleges are escaped');

console.log('=== a pick opens the player\'s card ===');
app.setDrafts(DRAFTS);
const opened=[]; app.hookCard((...a)=>opened.push(a));
app.setPlayers({'9001':{player_id:'9001', name:'Fernando Mendoza', pos:'QB', team:'LV', gsis_id:d.picks[0].gsis}});
app.openPick('2026', 1);
chk(opened.length===1 && opened[0][0]==='9001' && opened[0][1]==='QB' && opened[0][2]==='LV', 'by his nflverse id: the Sleeper card, whatever position the draft file calls him');
app.openPick('2026', 2);
chk(opened.length===2 && opened[1][0]===d.picks[1].name && opened[1][2]===d.picks[1].team, 'no id in the player map: by name, position and club');
app.openPick('2026', 99999);
chk(opened.length===2, 'a pick that does not exist opens nothing');

console.log('=== the season in progress is unchanged ===');
app.setYear(2026); app.load(2026, inSeason.replace(/^2025,/gm, '2026,'));
html=app.renderDraft('2026');
chk(/2027 NFL draft order/.test(html) && /if the season ended today/.test(html) && !/the picks as they were made/.test(html) && !/nflDraftShowProjected/.test(html), 'this season still projects next spring\'s order');
chk(/class="do-need|TOP NEEDS|do-pick/.test(html), 'with its table');

console.log('=== the Prospects page for a class already drafted ===');
app.setBoard({draft_year:2027, players:[{id:'1', name:'A', pos:'QB', score:50, rank:1, pct:{}, stats:{}}]});
html=app.page('2025');
chk(/The 2026 class has been drafted/.test(html) && /advTab\('draft'\)/.test(html), 'points at the draft that took them');

console.log('=== the shape Ask and the MCP read ===');
const rd=app.readable();
chk(rd && Object.keys(rd).length===Object.keys(DRAFTS.drafts).length && rd['2026'][0].name==='Fernando Mendoza' && rd['2026'][0].round===1 && rd['2026'][0].team==='LV' && !('slot' in rd['2026'][0]), 'drafts.<year> → named fields, pick by pick');

console.log(`\n${pass}/${total} passed`);
process.exit(pass===total?0:1);
