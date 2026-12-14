// The NFL playoff picture: standings from the season's own results, seeds by the league's
// tiebreak procedure (division first, then wild card), the conservative clinched / eliminated
// calls, and the view. Games go in through the app's real games.csv parser.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},appendChild(){},insertAdjacentHTML(){},remove(){}};return elStore[id];}
global.document={getElementById:mkEl,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>mkEl('x'+Math.random()),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){}};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};global.fetch=()=>Promise.reject(new Error('offline'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return {
  pick:(id,k,sd)=>{ (_bkPicks[id]=_bkPicks[id]||{})[k]=sd; }, clearPicks:()=>{ _bkPicks={}; },
  picture:nflPlayoffPicture, render:renderNflPlayoffPicture, seeds:nflpoSeedCount,
  load:(season, csv)=>{ _weeklyOppBySeason[String(season)]=_parseWeeklySchedule(csv, String(season)); _nflpoMemo={}; },
  clear:(season)=>{ delete _weeklyOppBySeason[String(season)]; _nflpoMemo={}; },
};`)();
let pass=0,total=0;
function chk(c,m){ total++; if(c){ pass++; console.log('PASS: '+m); } else console.log('FAIL: '+m); }

// [winner, loser] plays in week order; "A@B?" style unplayed games go in as [home, away, null].
function season(yr, games){
  const rows=['season,game_type,week,home_team,away_team,home_score,away_score'];
  const wkOf={};
  games.forEach(g=>{
    const [a,b,played]=g;
    const wk=Math.max(wkOf[a]||0, wkOf[b]||0)+1; wkOf[a]=wk; wkOf[b]=wk;
    rows.push(played===null ? `${yr},REG,${wk},${a},${b},,` : `${yr},REG,${wk},${a},${b},${g[2]!=null?g[2]:24},${g[3]!=null?g[3]:17}`);
  });
  app.load(yr, rows.join('\n'));
  return app.picture(yr);
}
const conf=(pic, c)=>pic.conferences.find(x=>x.conf===c);
const row=(pic, code)=>pic.conferences.flatMap(c=>c.rows).find(r=>r.code===code);

console.log('=== division ties ===');
let pic=season(2026, [['BUF','NE'],['KC','BUF'],['NE','KC']]);
chk(row(pic,'BUF').divWinner && row(pic,'BUF').divStep==='h2h' && row(pic,'BUF').divOver.join()==='NE', 'level records in a division: head-to-head decides');
pic=season(2026, [['BUF','MIA'],['DAL','BUF'],['NYJ','NE'],['NE','DAL']]);
chk(row(pic,'BUF').divPos < row(pic,'NE').divPos && row(pic,'BUF').divStep==='div', 'no meeting: the division record decides');
pic=season(2026, [['BUF','DAL'],['PHI','BUF'],['NE','DAL'],['NYG','NE'],['PHI','MIA'],['MIA','NYG'],['MIA','KC'],['DEN','MIA']]);
// BUF and NE: 1-1, never met, no division games, both 1-0 v DAL … common opponents: DAL only → level; conference 0-0.
chk(['sov','sos','confRank','allRank','netCommon','netAll','common','coin'].includes(row(pic,'BUF').divStep||row(pic,'NE').divStep), 'a tie that survives the records falls through to the later steps, and says which');

console.log('=== wild-card ties ===');
pic=season(2026, [['BAL','PIT'],['DEN','KC'],['PIT','DAL'],['PIT','NYG'],['KC','DAL'],['KC','CLE']]);
chk(row(pic,'BAL').divWinner && row(pic,'DEN').divWinner && !row(pic,'KC').divWinner && !row(pic,'PIT').divWinner, 'the unbeaten clubs lead their divisions');
chk(row(pic,'KC').pos < row(pic,'PIT').pos && row(pic,'KC').step==='conf', 'two wild cards that never met: the conference record decides');
// KC beat LV; LV has the better conference record. A naive three-way tie would hand it to LV —
// the league settles the division first, so KC stays ahead and LV waits its turn.
pic=season(2026, [['DEN','NYG'],['DEN','DAL'],['BAL','DAL'],['BAL','NYG'],['KC','LV'],['CIN','KC'],['LV','PIT'],['LV','CLE'],['DAL','LV'],['PIT','DAL']]);
chk(row(pic,'KC').pos < row(pic,'LV').pos && row(pic,'LV').pos < row(pic,'PIT').pos, 'clubs of one division are settled by the division before the wild-card steps');
chk(row(pic,'KC').step==='conf' || row(pic,'KC').step==='divOrder', 'and the note says so');
pic=season(2026, [['BUF','BAL'],['BUF','DEN'],['DAL','BUF'],['BAL','DAL'],['BAL','NYG'],['DEN','DAL'],['DEN','NYG']]);
chk(conf(pic,'AFC').seeds[0].code==='BUF' && row(pic,'BUF').step==='sweep' && row(pic,'BUF').over.length===2, 'three division leaders level: a head-to-head sweep takes the top seed');

console.log('=== seeds and the bracket ===');
chk(conf(pic,'AFC').seeds.length===7 && conf(pic,'AFC').seeds.slice(0,4).every(r=>r.divWinner) && conf(pic,'AFC').seeds.slice(4).every(r=>!r.divWinner), 'four division winners, then three wild cards');
chk(new Set(conf(pic,'AFC').seeds.slice(0,4).map(r=>r.div)).size===4, 'one winner from each division, whatever its record');
chk(app.seeds(2019)===6 && app.seeds(2020)===7, 'six seeds a conference through 2019, seven since');
const p19=season(2019, [['BUF','NE']]);
chk(conf(p19,'AFC').seeds.length===6, 'a 2019 picture seeds six');

console.log('=== clinched and eliminated, on records alone ===');
pic=season(2026, [['BUF','NE'],['BUF','MIA'],['BUF','NYJ'],
  ['DEN','DAL'],['DEN','NYG'],['DEN','PHI'],['KC','DAL'],['KC','NYG'],['LV','DAL'],['LV','NYG'],['LAC','DAL'],['LAC','NYG'],
  ['BUF','WAS',null],['NE','WAS',null],['MIA','ARI',null],['NYJ','ARI',null]]);
chk(row(pic,'BUF').status==='division' || row(pic,'BUF').status==='top', 'a division nobody can catch is clinched');
chk(row(pic,'NE').status==='out', 'cannot win the division and three non-champions are out of reach: eliminated');
chk(row(pic,'KC').status!=='out' && row(pic,'KC').seed!=null, 'a wild card inside the field is not called early');
chk(!pic.done && row(pic,'NE').left===1, 'unplayed games are counted as still to come');
pic=season(2026, [['BUF','NE'],['KC','DEN']]);
chk(pic.done && row(pic,'BUF').status==='division' && row(pic,'KC').status==='division', 'with nothing left to play the seeds are final');

console.log('=== the view ===');
pic=season(2026, [['BAL','PIT'],['DEN','KC'],['PIT','DAL'],['PIT','NYG'],['KC','DAL'],['KC','CLE'],['BUF','WAS',null]]);
let h=app.render(2026);
chk(/2026 NFL playoff picture/.test(h) && /AFC/.test(h) && /NFC/.test(h) && /bk-bye/.test(h) && /Wild card/.test(h) && /Divisional/.test(h) && /AFC Championship/.test(h) && /AFC champion/.test(h), 'both conferences drawn through to a champion, the bye included');
chk(/class="bk bk-reseed"/.test(h) && /onclick="bkPick\('nfl-2026-AFC','0:2-7',7\)"/.test(h) && /Who lands where/.test(h), 're-seeded: every side is a tap, and the who-lands-where lines sit under it');
const afc=()=>app.render(2026).split('NFC<span>')[0];
const seedAt=(k)=>app.picture(2026).conferences[0].seeds[k-1].code;
chk(new RegExp(`hosts <b>#7 ${seedAt(7)}</b> <i>if ${seedAt(7)} wins`).test(afc()), 'the 1 seed hosts the 7 if the 7 wins');
app.pick('nfl-2026-AFC','0:2-7',7);
chk(/your picks/.test(afc()) && /bk-upset/.test(afc()) && new RegExp(`bkPick\\('nfl-2026-AFC','1:1-7',7\\)`).test(afc()), 'advance the 7 seed: the divisional round redraws with 1 v 7');
app.clearPicks();
chk(/bk-open/.test(afc()) && /Lowest seed left/.test(afc()) && !new RegExp(`bkPick\\('nfl-2026-AFC','1:`).test(afc()), 'the 7 seed advanced, the 1 v 7 game is real — and after clearing, nothing past the wild-card round names a matchup');
chk(!/bk-upset/.test(afc()) && !/your picks/.test(afc()) && /AFC Championship winner/.test(afc()), 'cleared: no picks, and the champion slot is open');
chk(/Sniffin' it/.test(h), 'and the clubs just outside the field are listed');
chk(/on conference record/.test(h), 'a seed decided by a tiebreak names the step');
pic=season(2026, [['BUF','NE'],['KC','BUF'],['NE','KC'],['BUF','WAS',null]]);
chk(/leads the AFC East over NE on head-to-head/.test(app.render(2026)), 'a division won on a tiebreak says which');
app.clear(2026);
chk(/Loading the 2026 schedule/.test(app.render(2026)), 'no schedule yet: it says so and asks for it');

console.log(`\n${pass}/${total}`);
if(pass!==total) process.exit(1);
