// ══════════════════════════════════════════════════════════════════
// Who a name in a play's text is.
//
// A play names people as "T.Hunter": an initial and a surname, no team. The
// Game Center looked that up on the offense's side of the box score first and
// took ANY man with the surname there, whatever his initial. In JAX @ HOU
// (2026-12-20) that made Danielle Hunter, a Texan, intercept his own
// quarterback — the pick was Travis Hunter's — and, less visibly, credited
// every tackle by either Hunter to the other one (13 tackle lines in that game).
//
// The rules now, in order:
//   1. the expected team, first initial matching (two-letter lead, then role, among namesakes)
//   2. the other team, first initial matching
//   3. a surname exactly one man carries, whatever the initial (box-score nicknames)
// and the expected team is the right one for the role: an interceptor and a
// tackler are on the defense, a fumble goes to the club the text names.
// ══════════════════════════════════════════════════════════════════
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',value:'',classList:{add(){},remove(){},toggle(){},contains(){return false;}},children:[],appendChild(){},querySelectorAll:()=>[],setAttribute(){},getAttribute(){return null;}};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}},addEventListener(){},visibilityState:'visible'};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){}};
global.localStorage={getItem:()=>null,setItem(){},removeItem(){},length:0,key:()=>null};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs');
const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return { gcFindAth, gcOtherTeam, gcAthletes, gcFeedBuild, gcPlayNames, lfReadPlay, lfRosterHit, lfPidFor,
  setPlayers:(m)=>{ sleeperPlayers=m; _gcEspnIdx=null; _lf.nameIdx=null; _lf.nameIdxHot=false; } };`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};

// Today's player table (Sleeper).
app.setPlayers({
  'TH':{name:'Travis Hunter', pos:'WR', team:'JAX', espn_id:'4685415'},
  'DH':{name:'Danielle Hunter', pos:'DE', team:'HOU', espn_id:'2976560'},
  'CS':{name:'C.J. Stroud', pos:'QB', team:'HOU', espn_id:'4432577'},
  'NC':{name:'Nico Collins', pos:'WR', team:'HOU', espn_id:'4258173'},
  'WM':{name:'Woody Marks', pos:'RB', team:'HOU', espn_id:'4429501'},
  'QE':{name:'Quinn Ewers', pos:'QB', team:'JAX', espn_id:'4889929'},
  'JD':{name:'J.K. Dobbins', pos:'RB', team:'JAX', espn_id:'4241985'},
  'SG':{name:'Ahmad Gardner', pos:'CB', team:'NYJ'},
  'HB':{name:'Marquise Brown', pos:'WR', team:'KC'},
  'KH':{name:'Kareem Hunt', pos:'RB', team:'KC'},
});
const ath=(id,name)=>({athlete:{id, displayName:name}});
// The box score of the game the bug was reported from (the men that matter).
const SUM=()=>({
  boxscore:{teams:[{team:{id:'30',abbreviation:'JAX'}},{team:{id:'34',abbreviation:'HOU'}}], players:[
    {team:{abbreviation:'JAX'}, statistics:[
      {name:'passing', athletes:[ath('4889929','Quinn Ewers')]},
      {name:'rushing', athletes:[ath('4241985','J.K. Dobbins')]},
      {name:'defensive', athletes:[ath('4685415','Travis Hunter')]},
      {name:'interceptions', athletes:[ath('4685415','Travis Hunter')]}]},
    {team:{abbreviation:'HOU'}, statistics:[
      {name:'passing', athletes:[ath('4432577','C.J. Stroud')]},
      {name:'receiving', athletes:[ath('4258173','Nico Collins')]},
      {name:'rushing', athletes:[ath('4429501','Woody Marks')]},
      {name:'defensive', athletes:[ath('2976560','Danielle Hunter')]}]}]},
  drives:{previous:[
    {team:{id:'34',abbreviation:'HOU'}, plays:[
      {id:'1', sequenceNumber:1, type:{text:'Rush'}, text:'N.Thomas reported in as eligible.  W.Marks right tackle to HST 38 for 2 yards (T.Hunter).', statYardage:2, period:{number:1}, clock:{displayValue:'10:00'}, start:{down:1,distance:10,team:{id:'34'}}},
      {id:'2', sequenceNumber:2, type:{text:'Pass Interception Return'}, text:'(Shotgun) C.Stroud pass deep right INTERCEPTED by T.Hunter at JAX 20. T.Hunter to JAX 35 for 15 yards.', statYardage:15, isTurnover:true, period:{number:4}, clock:{displayValue:'0:02'}, start:{down:2,distance:10,team:{id:'34'}}}]},
    {team:{id:'30',abbreviation:'JAX'}, plays:[
      {id:'3', sequenceNumber:3, type:{text:'Rush'}, text:'J.Dobbins right guard to JAX 29 for 4 yards (D.Hunter).', statYardage:4, period:{number:2}, clock:{displayValue:'9:00'}, start:{down:1,distance:10,team:{id:'30'}}}]}]}});
const roster=app.gcAthletes(SUM());
const who=(r)=>r?`${r.name}/${r.team}`:null;

console.log('=== the reported bug: Travis Hunter\'s pick is not Danielle Hunter\'s ===');
const feed=app.gcFeedBuild(SUM());
const pick=feed.find(p=>p.id==='2');
chk(pick.title==='INT! C. Stroud picked off by T. Hunter', `the headline names the interceptor: "${pick.title}"`);
chk(pick.who.some(w=>w.ath.name==='Travis Hunter' && w.ath.team==='JAX' && /INT/.test(w.line)), 'the INT line under it is Travis Hunter (JAX)');
chk(!pick.who.some(w=>w.ath.name==='Danielle Hunter'), 'Danielle Hunter, a Texan, is not credited with picking off his own quarterback');
chk(pick.who.some(w=>w.ath.name==='C.J. Stroud' && /INT/.test(w.line)), 'the interception still counts against the passer');

console.log('=== rule 1: the expected team, initial matching ===');
chk(who(app.gcFindAth(roster,'JAX','T.Hunter'))==='Travis Hunter/JAX', 'T.Hunter on JAX is Travis');
chk(who(app.gcFindAth(roster,'HOU','D.Hunter'))==='Danielle Hunter/HOU', 'D.Hunter on HOU is Danielle');

console.log('=== rule 2: a namesake with the wrong initial never beats the right man across the field ===');
chk(who(app.gcFindAth(roster,'HOU','T.Hunter'))==='Travis Hunter/JAX', 'T.Hunter looked up on HOU (the wrong side) is still Travis, not Danielle');
chk(who(app.gcFindAth(roster,'JAX','D.Hunter'))==='Danielle Hunter/HOU', 'D.Hunter looked up on JAX is still Danielle, not Travis');
chk(who(app.gcFindAth(roster,'','T.Hunter'))==='Travis Hunter/JAX', 'with no team at all the initial alone settles it');

console.log('=== rule 3: a nickname in the box score, when the surname is one man\'s ===');
const nick=app.gcAthletes({boxscore:{teams:[{team:{id:'20',abbreviation:'NYJ'}},{team:{id:'12',abbreviation:'KC'}}], players:[
  {team:{abbreviation:'NYJ'}, statistics:[{name:'interceptions', athletes:[ath('900','Sauce Gardner')]}]},
  {team:{abbreviation:'KC'}, statistics:[{name:'receiving', athletes:[ath('901','Hollywood Brown')]},{name:'rushing', athletes:[ath('902','Kareem Hunt')]}]}]}});
chk(who(app.gcFindAth(nick,'NYJ','A.Gardner','picker'))==='Sauce Gardner/NYJ', '"A.Gardner" is Sauce Gardner: the only Gardner on the club');
chk(who(app.gcFindAth(nick,'KC','M.Brown','receiver'))==='Hollywood Brown/KC', '"M.Brown" is Hollywood Brown');
chk(who(app.gcFindAth(nick,'KC','A.Gardner'))==='Sauce Gardner/NYJ', 'and the only Gardner in the game is found from the other side too');
chk(app.gcFindAth(nick,'KC','K.Hunter')===null, 'a different surname is never "close enough" (Hunt is not Hunter)');
chk(app.gcFindAth(nick,'KC','Z.Nobody')===null && app.gcFindAth(nick,'KC','')===null && app.gcFindAth(null,'KC','A.Gardner')===null, 'unknown names and empty input are null');

console.log('=== two namesakes, neither initial fits: nobody is guessed ===');
const twoSmiths=app.gcAthletes({boxscore:{teams:[{team:{id:'1',abbreviation:'ATL'}},{team:{id:'2',abbreviation:'BUF'}}], players:[
  {team:{abbreviation:'ATL'}, statistics:[{name:'defensive', athletes:[ath('801','Darius Smith'), ath('802','Marcus Smith')]}]},
  {team:{abbreviation:'BUF'}, statistics:[{name:'defensive', athletes:[ath('803','Keon Smith')]}]}]}});
chk(app.gcFindAth(twoSmiths,'ATL','T.Smith')===null, '"T.Smith" with Darius and Marcus Smith on the club: left as written, not pinned on one of them');
chk(who(app.gcFindAth(twoSmiths,'ATL','K.Smith'))==='Keon Smith/BUF', 'but "K.Smith" has exactly one reading, on the other club');
chk(who(app.gcFindAth(twoSmiths,'ATL','Ma.Smith'))==='Marcus Smith/ATL' && who(app.gcFindAth(twoSmiths,'ATL','D.Smith'))==='Darius Smith/ATL', 'initials and two-letter leads still pick among teammates');

console.log('=== same initial on one club: the two-letter lead, then the role ===');
const robs=app.gcAthletes({boxscore:{teams:[{team:{id:'1',abbreviation:'ATL'}}], players:[{team:{abbreviation:'ATL'}, statistics:[
  {name:'rushing', athletes:[ath('4430807','Bijan Robinson'), ath('4241474','Brian Robinson Jr.')]}]}]}});
chk(who(app.gcFindAth(robs,'ATL','Bi.Robinson'))==='Bijan Robinson/ATL' && who(app.gcFindAth(robs,'ATL','Br.Robinson'))==='Brian Robinson Jr./ATL', '"Bi." is Bijan, "Br." is Brian');
chk(who(app.lfRosterHit(robs,'Bi.Robinson','ATL','primary'))==='Bijan Robinson/ATL', 'the live feed reads names by the same rules');

console.log('=== the defense is the OTHER club ===');
chk(app.gcOtherTeam(roster,'HOU')==='JAX' && app.gcOtherTeam(roster,'JAX')==='HOU', 'the other club in the box score');
chk(app.gcOtherTeam(roster,'')==='' && app.gcOtherTeam(null,'HOU')==='', 'no team, no answer');
// Same initial AND surname on both clubs: only the side can tell them apart.
const mirror=app.gcAthletes({boxscore:{teams:[{team:{id:'1',abbreviation:'ATL'}},{team:{id:'2',abbreviation:'BUF'}}], players:[
  {team:{abbreviation:'ATL'}, statistics:[{name:'passing', athletes:[ath('700','Kirk Cousins')]},{name:'defensive', athletes:[ath('701','Jalen Jones')]}]},
  {team:{abbreviation:'BUF'}, statistics:[{name:'defensive', athletes:[ath('702','Jordan Jones')]}]}]},
  drives:{previous:[{team:{id:'1',abbreviation:'ATL'}, plays:[
    {id:'9', sequenceNumber:1, type:{text:'Pass Interception Return'}, text:'K.Cousins pass short middle INTERCEPTED by J.Jones at BUF 30. J.Jones to BUF 34 for 4 yards.', statYardage:4, isTurnover:true, period:{number:1}, clock:{displayValue:'5:00'}, start:{down:1,distance:10,team:{id:'1'}}}]}]}});
const mfeed=app.gcFeedBuild({boxscore:{teams:[{team:{id:'1',abbreviation:'ATL'}},{team:{id:'2',abbreviation:'BUF'}}], players:[
  {team:{abbreviation:'ATL'}, statistics:[{name:'passing', athletes:[ath('700','Kirk Cousins')]},{name:'defensive', athletes:[ath('701','Jalen Jones')]}]},
  {team:{abbreviation:'BUF'}, statistics:[{name:'defensive', athletes:[ath('702','Jordan Jones')]}]}]},
  drives:{previous:[{team:{id:'1',abbreviation:'ATL'}, plays:[
    {id:'9', sequenceNumber:1, type:{text:'Pass Interception Return'}, text:'K.Cousins pass short middle INTERCEPTED by J.Jones at BUF 30. J.Jones to BUF 34 for 4 yards.', statYardage:4, isTurnover:true, period:{number:1}, clock:{displayValue:'5:00'}, start:{down:1,distance:10,team:{id:'1'}}}]}]}});
chk(mfeed[0].who.some(w=>w.ath.name==='Jordan Jones' && w.ath.team==='BUF') && !mfeed[0].who.some(w=>w.ath.name==='Jalen Jones'), 'a J.Jones on each club: the pick off an ATL pass goes to the BUF one');
chk(who(app.lfRosterHit(mirror,'J.Jones','ATL','picker'))==='Jordan Jones/BUF', 'the live feed looks for an interceptor on the other club too');
chk(who(app.lfRosterHit(mirror,'J.Jones','ATL','primary'))==='Jalen Jones/ATL', 'while a ball carrier is looked for on the offense');

console.log('=== a fumble goes to the club the text names ===');
const n=app.gcPlayNames('C.Stroud sacked at HST 20 for -8 yards (D.Hunter). FUMBLES (D.Hunter), RECOVERED by JAX-T.Hunter at HST 18.');
chk(n.recoverer==='T.Hunter' && n.recovererTeam==='JAX', 'the recovering club is read out of "RECOVERED by JAX-T.Hunter"');
chk(app.gcPlayNames('J.Dobbins up the middle. FUMBLES, RECOVERED by HST-D.Hunter at JAX 30.').recovererTeam==='HOU', 'ESPN\'s text spelling (HST) is the board\'s HOU');
chk(app.gcPlayNames('J.Dobbins right guard to JAX 29 for 4 yards (D.Hunter).').recovererTeam==='', 'no fumble, no recovering club');

console.log('=== the live feed (what a play was worth) credits the right man ===');
const live=app.lfReadPlay({id:'2', type:'Pass Interception Return', text:'(Shotgun) C.Stroud pass deep right INTERCEPTED by T.Hunter at JAX 20. T.Hunter to JAX 35 for 15 yards.', yds:15, team:'HOU', athletes:[], roster});
chk(live.roles.picker==='TH', 'with the box score: the interception is Travis Hunter\'s');
chk(live.roles.primary==='CS', 'and the pass is C.J. Stroud\'s');
const board=app.lfReadPlay({id:'2', type:'Pass Interception Return', text:'(Shotgun) C.Stroud pass deep right INTERCEPTED by T.Hunter at JAX 20.', yds:15, team:'HOU', opp:'JAX', athletes:[]});
chk(board.roles.picker==='TH', 'from the scoreboard alone, told who the defense is: still Travis Hunter');
const blind=app.lfReadPlay({id:'2', type:'Pass Interception Return', text:'(Shotgun) C.Stroud pass deep right INTERCEPTED by T.Hunter at JAX 20.', yds:15, team:'HOU', athletes:[]});
chk(blind.roles.picker!=='DH', 'not told who the defense is: the interceptor is left unnamed, never a teammate of the passer');
// the play's own athletes list: same surname, the initial decides
const listed=app.lfReadPlay({id:'2', type:'Pass Interception Return', text:'C.Stroud pass deep right INTERCEPTED by T.Hunter at JAX 20.', yds:15, team:'HOU',
  athletes:[{id:'2976560', name:'Danielle Hunter', team:'HOU'},{id:'4685415', name:'Travis Hunter', team:'JAX'}]});
chk(listed.roles.picker==='TH', 'two Hunters among the play\'s athletes: the one whose initial fits');

console.log('=== today\'s rosters: the loose surname fallback has limits ===');
chk(app.lfPidFor('T.Hunter','JAX',null,'picker')==='TH', 'initial and surname on the team');
chk(app.lfPidFor('T.Hunter','HOU',null,'picker','JAX')==='TH', 'not on the team, but on the opponent the caller named: taken from there before any loose match');
chk(app.lfPidFor('H.Brown','KC',null,'receiver')==='HB', '"H.Brown" is still Marquise (Hollywood) Brown: the only Brown on the club');
chk(app.lfPidFor('T.Stroud','HOU',null,'picker')===null, 'an interceptor is never a quarterback who happens to share the surname');
chk(app.lfPidFor('T.Stroud','HOU',null,'primary')==='CS', 'the same loose match is still allowed for a ball handler');
chk(app.lfPidFor('K.Hunter','KC',null,'primary')===null, 'Hunt is not Hunter');

console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'SOME FAILED'}`);
process.exit(pass===total?0:1);
