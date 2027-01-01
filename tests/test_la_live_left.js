// A game in progress is not a game played. The matchup cards used to count a starter as done
// the moment his game kicked off, so his whole projection fell out of his side's total and
// out of the win bar for the three hours the game was on. These pin the fix: what is left is
// each starter's projection times the share of his game still to be played, read off the
// scoreboard's quarter and clock (or, until the scoreboard is in, the time since kickoff).
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',value:'',classList:{add(){},remove(){}},children:[],appendChild(){},querySelectorAll:()=>[]};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}},addEventListener(){},visibilityState:'visible'};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){}};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs');
const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return {
  laGameLeft, laStarterLeft, laLeftText, laLiveClockSig, laKickoffAt, laMatchupView, laChopSummarize, tcParseBoard, TC_SEASON, laWinProb,
  getMu:()=>_laMu, setSnapshot:(s)=>{leagueSnapshot=s;}, setPhaseVar:(p)=>{currentPhase=p;},
  setBoard:(b, wk)=>{ tcWeekBoard=()=>b; tcBoardWeek=()=>wk; },
  setKick:(f)=>{ laKickoffAt=f; }, setInfo:(f)=>{ laGameInfo=f; },
  setProj:(m)=>{ laAdjWeekProj=(p)=>({adj:m[p.id]||0}); },
  setSleeperFetch:(f)=>{sleeperFetch=f;} };`)();

let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const near=(a,b,e)=>Math.abs(a-b)<=(e||1e-9);

console.log('=== the kickoff instant ===');
app.setInfo((team)=> team==='CIN' ? {opp:'BAL', home:true, day:'Thu', time:'8:15 PM', date:'2026-12-31', bye:false} : (team==='BYE' ? {bye:true} : null));
chk(app.laKickoffAt('CIN', 17)===Date.UTC(2027,0,1,1,15,0), 'a Thursday 8:15 PM Eastern kickoff in December is 01:15 UTC the next day');
chk(app.laKickoffAt('BYE', 17)===null && app.laKickoffAt('XXX', 17)===null, 'a bye, or a team the schedule does not know, has no kickoff');

console.log('=== the scoreboard carries the quarter and clock ===');
const parsed=app.tcParseBoard({events:[{id:'e1', date:'2027-01-01T01:15Z', competitions:[{status:{period:1, displayClock:'2:38', type:{state:'in', shortDetail:'2:38 - 1st'}},
  competitors:[{homeAway:'home', team:{id:'4', abbreviation:'CIN'}, score:'7'},{homeAway:'away', team:{id:'33', abbreviation:'BAL'}, score:'0'}]}]}]});
chk(parsed.CIN.period===1 && parsed.CIN.clock==='2:38' && parsed.BAL.period===1, 'both sides of a game carry its period and clock, with or without a ball on the field');

console.log('=== how much of a game is left ===');
const BOARD={ CIN:{state:'in', period:1, clock:'2:38'}, BAL:{state:'in', period:1, clock:'2:38'}, DET:{state:'pre'}, SF:{state:'post', period:4, clock:'0:00'},
  KC:{state:'in', period:2, clock:'0:00'}, BUF:{state:'in', period:5, clock:'7:12'} };
app.setBoard(BOARD, 17); app.setKick(()=>null);
const cin=app.laGameLeft('CIN', 17);
chk(cin.live===true && near(cin.left, 1-(900-158)/3600), '2:38 left in the first quarter: the game is on and about four fifths of it is left ('+cin.left.toFixed(3)+')');
chk(app.laGameLeft('DET', 17).left===1 && app.laGameLeft('DET', 17).live===false, 'a game not kicked off has all of it left');
chk(app.laGameLeft('SF', 17).left===0 && app.laGameLeft('SF', 17).live===false, 'a final has none');
chk(near(app.laGameLeft('KC', 17).left, .5) && app.laGameLeft('KC', 17).live, 'halftime is half');
chk(app.laGameLeft('BUF', 17).left===0 && app.laGameLeft('BUF', 17).live===true, 'overtime: still on, but the projection has nothing left to add');
chk(app.laGameLeft('cin', 17).live===true, 'the team code is read in either case');
chk(app.laGameLeft('NYJ', 17)===null, 'no scoreboard row and no kickoff: unknown');

console.log('=== until the scoreboard is in, the time since kickoff ===');
app.setBoard({}, 17);
app.setKick(()=>Date.now()-48*60*1000);
const est=app.laGameLeft('CIN', 17);
chk(est.live===true && near(est.left, .75, .01), '48 minutes after kickoff with no scoreboard: on, about three quarters left ('+est.left.toFixed(3)+')');
app.setKick(()=>Date.now()+3600*1000);
chk(app.laGameLeft('CIN', 17).left===1 && !app.laGameLeft('CIN', 17).live, 'an hour before kickoff: all of it');
app.setKick(()=>Date.now()-5*3600*1000);
chk(app.laGameLeft('CIN', 17).left===0 && !app.laGameLeft('CIN', 17).live, 'five hours after kickoff: over');
app.setBoard(BOARD, 17);
chk(near(app.laGameLeft('CIN', 16).left, 0), 'another week does not read this week\'s scoreboard');
app.setKick(()=>null);

console.log('=== one starter ===');
chk(app.laStarterLeft('CIN', 16, 17, 0).left===0, 'an earlier week is over whatever the scoreboard says');
chk(app.laStarterLeft('NYJ', 17, 17, 12.4).left===0, 'nothing known about his game, but he has points: played');
chk(app.laStarterLeft('NYJ', 17, 17, 0).left===1, 'nothing known and no points: still to play');
chk(app.laStarterLeft('CIN', 17, 17, 17.94).live===true, 'a live game wins over "he has points"');

console.log('=== the words ===');
chk(app.laLeftText({ytp:9, live:3, rem:151.23}, 'all players done')==='3 playing · 6 to play · 151.2 left', 'three on the field and six to come');
chk(app.laLeftText({ytp:9, live:0, rem:111}, 'all players done')==='9 to play · 111.0 left', 'nobody on yet: as before');
chk(app.laLeftText({ytp:2, live:2, rem:8.04}, 'all players done')==='2 playing · 8.0 left', 'only the ones on the field left');
chk(app.laLeftText({ytp:0, live:0, rem:0}, 'all players done')==='all players done', 'all done');

console.log('=== the matchup card: the reported bug ===');
// Thursday night, 2:38 left in the first quarter. My side has three Bengals on the field with
// 17.94 between them and six men still to kick off; the other side has nine to come.
const mine=['c1','c2','c3','d1','d2','d3','d4','d5','d6'], theirs=['o1','o2','o3','o4','o5','o6','o7','o8','o9'];
const PROJ={}; ['c1','c2','c3'].forEach((id,i)=>{ PROJ[id]=[22,18,12][i]; }); ['d1','d2','d3','d4','d5','d6'].forEach(id=>{ PROJ[id]=88/6; }); theirs.forEach(id=>{ PROJ[id]=111/9; });
const SNAP={provider:'sleeper', leagueId:'L1', season:'2026', myUserId:'u1', rosterPositions:['QB','RB','RB','WR','WR','WR','TE','FLEX','FLEX'],
  teamList:[
    {rosterId:1, ownerId:'u1', teamName:'Mine', wins:26, losses:2, players:mine.map((id,i)=>({id, name:'Mine '+id, pos:'WR', team:i<3?'CIN':'DET'}))},
    {rosterId:2, ownerId:'u2', teamName:'Theirs', wins:25, losses:3, players:theirs.map(id=>({id, name:'Theirs '+id, pos:'WR', team:'DET'}))} ]};
app.setSnapshot(SNAP); app.setPhaseVar('League'); app.setSleeperFetch(async()=>{ throw new Error('no net in tests'); });
app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=17;
app.setProj(PROJ);
app.getMu().byWeek[17]={fetchedAt:Date.now(), sig:'s', rows:[
  {roster_id:1, matchup_id:1, points:17.94, starters:mine, starters_points:[8.5,6.44,3,0,0,0,0,0,0]},
  {roster_id:2, matchup_id:1, points:0, starters:theirs, starters_points:[0,0,0,0,0,0,0,0,0]} ]};
const left=1-(900-158)/3600, liveRem=52*left, myProj=17.94+88+liveRem;
const html=app.laMatchupView(SNAP);
const hero=html.slice(html.indexOf('la-mu-fscore'), html.indexOf('la-mu-starters'));
chk(hero.includes(`3 playing · 6 to play · ${(88+liveRem).toFixed(1)} left`), 'my side: three playing, six to play, and what is left includes the three on the field ('+(88+liveRem).toFixed(1)+', not 88.0)');
chk(hero.includes(`proj ${myProj.toFixed(1)}`) && !hero.includes('proj 105.9'), 'my projection is points + everything still to come ('+myProj.toFixed(1)+'), not points + the six yet to kick off (105.9)');
chk(hero.includes('9 to play · 111.0 left') && hero.includes('proj 111.0'), 'the other side, with nobody on yet, reads as before');
const wp=app.laWinProb(17.94, 88+liveRem, 0, 111);
chk(wp>.5 && hero.includes(`${Math.round(100*wp)}%`), 'the win bar is drawn from the same numbers: ahead on projection, '+Math.round(100*wp)+'% (it read 47%)');
chk(html.includes('draft-live') && !html.includes('la-mu-final'), 'the matchup is live, not final');
const row=(id)=>{ const i=html.indexOf('Mine '+id); return html.slice(i, html.indexOf('</div>\n    </div>', i)+1 || i+1400); };
chk(new RegExp(`<b>8\\.50</b><span class="la-mu-pproj la-mu-pproj-live"[^>]*>${(8.5+22*left).toFixed(2)}</span>`).test(html), 'a man on the field shows his points and what he is on course for ('+(8.5+22*left).toFixed(2)+')');
chk(new RegExp(`<b>–</b><span class="la-mu-pproj">${(88/6).toFixed(2)}</span>`).test(html), 'a man yet to kick off shows a dash and his projection');

console.log('=== it drains with the clock, and ends at the score ===');
BOARD.CIN={state:'in', period:4, clock:'1:00'}; BOARD.BAL=BOARD.CIN;
const late=app.laMatchupView(SNAP); const lateLeft=60/3600;
chk(late.includes(`3 playing · 6 to play · ${(88+52*lateLeft).toFixed(1)} left`), 'a minute from the end the three add almost nothing ('+(88+52*lateLeft).toFixed(1)+' left)');
BOARD.CIN={state:'post', period:4, clock:'0:00'}; BOARD.BAL=BOARD.CIN;
const fin=app.laMatchupView(SNAP);
chk(fin.includes('6 to play · 88.0 left') && fin.includes('proj 105.9'), 'at the final whistle it is exactly the old figure: six to play, 88.0 left, proj 105.9');
chk(!/la-mu-pproj-live/.test(fin), 'and nobody is marked as on the field');

console.log('=== the poll redraws as the clock runs ===');
BOARD.CIN={state:'in', period:1, clock:'15:00'}; BOARD.BAL=BOARD.CIN;
const s0=app.laLiveClockSig(17);
BOARD.CIN={state:'in', period:1, clock:'14:40'}; BOARD.BAL=BOARD.CIN;
chk(app.laLiveClockSig(17)===s0, 'twenty seconds of game clock is not a redraw');
BOARD.CIN={state:'in', period:2, clock:'15:00'}; BOARD.BAL=BOARD.CIN;
chk(app.laLiveClockSig(17)!==s0 && /CIN/.test(app.laLiveClockSig(17)) && !/DET|SF/.test(app.laLiveClockSig(17)), 'a quarter of game clock is, and only games in progress are in it');
chk(app.laLiveClockSig(16)==='', 'another week has no live clock');

console.log('=== a chopped league counts it the same way ===');
BOARD.CIN={state:'in', period:1, clock:'2:38'}; BOARD.BAL=BOARD.CIN;
const teamBy={1:SNAP.teamList[0]}, meta={}; SNAP.teamList.forEach(t=>t.players.forEach(p=>{ meta[p.id]=p; }));
const cs=app.laChopSummarize(SNAP, {roster_id:1, points:17.94, starters:mine, starters_points:[8.5,6.44,3,0,0,0,0,0,0]}, 17, {teamBy, meta, pm:{}, dvp:null, cur:17});
chk(near(cs.rem, 88+liveRem, 1e-6) && cs.ytp===9 && near(cs.proj, myProj, 1e-6), 'nine starters not finished, and the three on the field keep their unplayed share');

console.log(`\n${pass}/${total} passed`);
process.exit(pass===total?0:1);
