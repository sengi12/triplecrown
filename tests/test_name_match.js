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
  ecrEntry, contractFor, contractEntry, contractSummaryHTML, nameSamePosFamily, tcOwnerOf, resolvePlayerIdLoose, tcChatGroundPlayers,
  setPlayers:(m)=>{ sleeperPlayers=m; sleeperNameIdx=null; _gcEspnIdx=null; _lf.nameIdx=null; _lf.nameIdxHot=false; },
  setTables:(e,c)=>{ ECR=e; CONTRACTS=c; rankFormat='half_ppr'; }, setSnapshot:(x)=>{ leagueSnapshot=x; },
  setBoard:(b)=>{ _chat.board=b; }, setTeam:(t)=>{ currentTeam=t; },
  defWeeklyRec, pcardDefWeeklyAvailable, olPlayerRec, pcardOlSeasons, _rbOlCardRec, _schemeResolveRosterPlayerCalc,
  setNflverse:(n)=>{ NFLVERSE=n; if(typeof _schemeLookupBump==='function') _schemeLookupBump(); },
  normName, ecrNormName, resolvePlayerId, tcSeedNameFor, _ltWeekUsage, setInseason:(x)=>{ TC_INSEASON=x; } };`)();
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

// ══ The rest of the app joins tables on a NAME. Two players can share one. ══
console.log('=== rankings and contracts: a namesake\'s entry is not yours ===');
app.setTables(
  {half_ppr:{'antonio williams':{rank_ecr:510, tier:12, team:'FA', pos:'RB'},
             'connor heyward':{rank_ecr:623, tier:14, team:'LV', pos:'TE'},
             'jahmyr gibbs':{rank_ecr:1, tier:1, team:'DET', pos:'RB'}}},
  {'michael carter':{apy:2750000, fa:2027, total:2750000, pos:'CB'},
   'byron murphy':{apy:18000000, fa:2028, total:54000000, pos:'CB'},
   'elijah higgins':{apy:8333333, fa:2029, total:25000000, pos:'WR'},
   'jahmyr gibbs':{apy:4461158, fa:2027, total:17844632, pos:'RB'}});
chk(app.ecrEntry({name:'Antonio Williams', pos:'WR', team:'WAS'})===null, 'the receiver Antonio Williams (WAS) does not wear the free-agent running back\'s rank');
chk((app.ecrEntry({name:'Antonio Williams', pos:'RB', team:'FA'})||{}).rank_ecr===510, 'the running back still gets it');
chk((app.ecrEntry({name:'Connor Heyward', pos:'RB', team:'LV'})||{}).rank_ecr===623, 'one man two sources label differently (RB here, TE there, same club) keeps his rank');
chk((app.ecrEntry({name:'Jahmyr Gibbs', pos:'RB', team:'DET'})||{}).rank_ecr===1 && (app.ecrEntry({name:'Jahmyr Gibbs'})||{}).rank_ecr===1, 'an ordinary lookup, with or without a position, is unchanged');
chk(app.contractEntry({name:'Michael Carter', pos:'RB'})===null, 'the running back Michael Carter is not on the cornerback Michael Carter II\'s contract');
chk(app.contractFor('Byron Murphy II','DT')===null && (app.contractFor('Byron Murphy','CB')||{}).apy===18000000, 'the tackle Byron Murphy II does not get the cornerback\'s deal; the cornerback does');
chk((app.contractFor('Elijah Higgins','TE')||{}).apy===8333333, 'a tight end the cap site lists as a receiver is one man: same family');
chk((app.contractFor('Jahmyr Gibbs')||{}).apy===4461158, 'no position given: the name alone, as before');
chk(app.contractSummaryHTML('Michael Carter','RB')==='' && app.contractSummaryHTML('Jahmyr Gibbs','RB')!=='', 'the player card shows no contract band for the namesake, and still shows a real one');
chk(app.nameSamePosFamily('LB','EDGE') && app.nameSamePosFamily('LT','OT') && app.nameSamePosFamily('','QB') && app.nameSamePosFamily('DEF','QB') && !app.nameSamePosFamily('RB','CB') && !app.nameSamePosFamily('DT','CB') && !app.nameSamePosFamily('K','WR'), 'position families: hybrids and unknown labels match, different sides of the ball do not');

console.log('=== who owns him: an id that is not rostered is not rostered ===');
app.setSnapshot({provider:'sleeper', leagueId:'L1', season:2026, takenAt:1, myUserId:'u1', teamList:[
  {rosterId:1, teamName:'Mine', owner:'me', ownerId:'u1', players:[{id:'13301', name:'Antonio Williams', pos:'WR'}]},
  {rosterId:2, teamName:'Theirs', owner:'them', ownerId:'u2', players:[{id:'espn:999', name:'Unmatched Player', pos:'WR', unresolved:true}]}]});
chk((app.tcOwnerOf('13301','Antonio Williams')||{}).teamName==='Mine', 'the rostered receiver is owned');
chk(app.tcOwnerOf('7777','Antonio Williams')===null, 'the running back of the same name, a different id, is a free agent');
chk((app.tcOwnerOf('5555','Unmatched Player')||{}).teamName==='Theirs', 'a player the import could not match is still found by name');
chk((app.tcOwnerOf(null,'Antonio Williams')||{}).teamName==='Mine', 'with no id at all the name is all there is');
app.setSnapshot(null);

console.log('=== opening a player card from a short name ===');
// as the app stores them: every current player carries active:true
app.setPlayers({'TH':{name:'Travis Hunter', pos:'WR', team:'JAX', active:true}, 'DH':{name:'Danielle Hunter', pos:'DE', team:'HOU', active:true},
  'HB':{name:'Marquise Brown', pos:'WR', team:'KC', active:true}, 'KH':{name:'Kareem Hunt', pos:'RB', team:'KC', active:true}});
chk(app.resolvePlayerIdLoose('T. Hunter','','HOU')==='TH', '"T. Hunter" with a Texans hint is Travis Hunter: the initial outranks the team');
app.setTeam('HOU');
chk(app.resolvePlayerIdLoose('T. Hunter','','')==='TH', 'and while the Texans page is open');
chk(app.resolvePlayerIdLoose('D. Hunter','','HOU')==='DH', '"D. Hunter" is Danielle');
chk(app.resolvePlayerIdLoose('Hollywood Brown','WR','KC')==='HB', 'a nickname still finds the only Brown on the club');
chk(app.resolvePlayerIdLoose('Z. Hunter','','DAL')===null, 'nobody fits and the team has no Hunter: no guess');
app.setPlayers({'GM':{name:'Gardner Minshew II', pos:'QB', team:'KC', active:true}, 'TH':{name:'Travis Hunter', pos:'WR', team:'JAX', active:true}});
chk(app.resolvePlayerIdLoose('G. Minshew','QB','KC')==='GM', 'a suffix is not a surname: "G. Minshew" finds Gardner Minshew II');
app.setTeam('');

console.log('=== the chat: a surname is not a suffix ===');
app.setBoard([{name:'James Cook III', pos:'RB', team:'BUF'},{name:'Brady Cook', pos:'QB', team:'NYJ'},{name:'Kenneth Walker III', pos:'RB', team:'SEA'},{name:'Chase Brown', pos:'RB', team:'CIN'}]);
const named=(t)=>app.tcChatGroundPlayers(t).map(p=>p.name);
chk(named('should i start cook this week').length===0, '"cook" is two players (James Cook III and Brady Cook): the chat does not pick Brady');
chk(named('is walker a buy').join()==='Kenneth Walker III', '"walker" finds Kenneth Walker III');
chk(named('thoughts on james cook iii').join()==='James Cook III' && named('brown or bust').join()==='Chase Brown', 'full names and unique surnames still work');
app.setBoard(null);

// ══ Tables the seed builders key by name: namesakes are keyed "name|<gsis id>". ══
console.log('=== defenders: two Byron Murphys are two records ===');
const wk=(n,extra)=>Object.assign({week:n, opp:'XXX', tackles:3}, extra||{});
app.setNflverse({
  '2025':{def_weekly:{
    'byron murphy|00-0039309':{name:'Byron Murphy II', team:'SEA', pos:'DT', group:'DL', totals:{tackles:62}, weeks:[wk(1),wk(2)]},
    'byron murphy|00-0035236':{name:'Byron Murphy', team:'MIN', pos:'CB', group:'DB', totals:{targets:74}, weeks:[wk(1),wk(2)]},
    'david long|00-0035665':{name:'David Long', team:'MIA', pos:'LB', group:'LB', totals:{}, weeks:[wk(1)]},
    'david long|00-0035292':{name:'David Long', team:'LV', pos:'CB', group:'DB', totals:{}, weeks:[wk(1)]},
    'will anderson':{name:'Will Anderson Jr.', team:'HOU', pos:'DE', group:'DL', totals:{sacks:12}, weeks:[wk(1)]}}},
  // a seed built before the split: one record, two men's weeks appended
  '2024':{def_weekly:{'byron murphy':{name:'Byron Murphy II', team:'SEA', pos:'DT', group:'DL', totals:{targets:74}, weeks:[wk(1,{opp:'SF'}),wk(1,{opp:'CHI'}),wk(2)]},
    'will anderson':{name:'Will Anderson Jr.', team:'HOU', pos:'DE', group:'DL', totals:{}, weeks:[wk(1),wk(2)]}}}});
const dw=(s,w)=>{ const r=app.defWeeklyRec(s,w); return r?`${r.name}/${r.team}`:null; };
chk(dw('2025',{name:'Byron Murphy II', team:'SEA', pos:'DT', gsis_id:'00-0039309'})==='Byron Murphy II/SEA', 'the Seattle tackle, by his own id');
chk(dw('2025',{name:'Byron Murphy', team:'MIN', pos:'CB', gsis_id:'00-0035236'})==='Byron Murphy/MIN', 'the Minnesota cornerback, by his');
chk(dw('2025',{name:'Byron Murphy II', team:'SEA', pos:'DT'})==='Byron Murphy II/SEA' && dw('2025',{name:'Byron Murphy', team:'MIN', pos:'CB'})==='Byron Murphy/MIN', 'with no id: position group and team tell them apart');
chk(dw('2025',{name:'David Long', team:'SF', pos:'LB'})==='David Long/MIA', 'a season spent on another club still resolves by position group');
chk(dw('2025',{name:'Byron Murphy'})===null, 'a bare name that is two men is nobody');
chk(dw('2025',{name:'Will Anderson Jr.', team:'HOU', pos:'DE'})==='Will Anderson Jr./HOU', 'a name one defender carries reads as it always did');
chk(dw('2024',{name:'Byron Murphy II', team:'SEA', pos:'DT'})===null, 'an old seed\'s glued record (the same week twice) is not shown');
chk(dw('2024',{name:'Will Anderson Jr.', team:'HOU', pos:'DE'})==='Will Anderson Jr./HOU', 'while every ordinary record in that old seed still is');
// a season only ONE of the two played: his record sits under the bare name
app.setNflverse({
  '2025':{def_weekly:{
    'byron murphy|00-0039309':{name:'Byron Murphy II', team:'SEA', pos:'DT', group:'DL', gsis:'00-0039309', totals:{}, weeks:[wk(1)]},
    'byron murphy|00-0035236':{name:'Byron Murphy', team:'MIN', pos:'CB', group:'DB', gsis:'00-0035236', totals:{}, weeks:[wk(1)]},
    'danielle hunter':{name:'Danielle Hunter', team:'HOU', pos:'DE', group:'DL', gsis:'00-0031941', totals:{}, weeks:[wk(1)]}}},
  '2022':{def_weekly:{
    'byron murphy':{name:'Byron Murphy', team:'ARI', pos:'CB', group:'DB', gsis:'00-0035236', totals:{}, weeks:[wk(1)]},
    'danielle hunter':{name:'Danielle Hunter', team:'MIN', pos:'LB', group:'LB', gsis:'00-0031941', totals:{}, weeks:[wk(1)]}}}});
chk(dw('2022',{name:'Byron Murphy II', team:'SEA', pos:'DT', gsis_id:'00-0039309'})===null, '2022 had one Byron Murphy, the cornerback: the tackle (in college) does not wear that season');
chk(dw('2022',{name:'Byron Murphy', team:'MIN', pos:'CB', gsis_id:'00-0035236'})==='Byron Murphy/ARI', 'the cornerback does, by his id, on the club he played for then');
chk(dw('2022',{name:'Byron Murphy II', team:'SEA', pos:'DT'})===null, 'even with no id: a shared name at another position group is the namesake');
chk(dw('2022',{name:'Danielle Hunter', team:'HOU', pos:'DE', gsis_id:'00-0031941'})==='Danielle Hunter/MIN', 'an edge rusher listed LB one year and DL the next is one man: his id says so');
chk(dw('2022',{name:'Danielle Hunter', team:'HOU', pos:'DE'})==='Danielle Hunter/MIN' && dw('2022',{name:'Danielle Hunter', team:'HOU', pos:'DE', gsis_id:'00-9999999'})===null, 'with no id an unshared name still reads; a different id at another group does not');
chk(dw('2025',{name:'Byron Murphy', team:'DAL', pos:'CB', gsis_id:'00-0000001'})===null, 'a third man of the name, known by id, gets neither record');
chk(dw('2025',{name:'Nobody Here', pos:'LB'})===null && dw('1999',{name:'Will Anderson Jr.'})===null && dw('2025',null)===null, 'unknown player, unknown season, no player: null');
app.setPlayers({'BM2':{name:'Byron Murphy II', pos:'DT', team:'SEA', gsis_id:'00-0039309', active:true}, 'BM1':{name:'Byron Murphy', pos:'CB', team:'MIN', gsis_id:'00-0035236', active:true}});
chk(app.pcardDefWeeklyAvailable('BM2') && app.pcardDefWeeklyAvailable('BM1'), 'both players\' cards find their defense tab');

console.log('=== linemen: two Connor McGoverns ===');
app.setNflverse({'2023':{ol_players:{
  'connor mcgovern|00-0035262':{name:'Connor McGovern', team:'BUF', slot:'LG', pass_grade:'B+'},
  'connor mcgovern|00-0032371':{name:'Connor McGovern', team:'NYJ', slot:'C', pass_grade:'C'},
  'penei sewell':{name:'Penei Sewell', team:'DET', slot:'RT', pass_grade:'A'}}}});
const ol=(w)=>{ const r=app.olPlayerRec('2023',w); return r?`${r.team}/${r.slot}`:null; };
chk(ol({name:'Connor McGovern', team:'NYJ'})==='NYJ/C' && ol({name:'Connor McGovern', team:'BUF'})==='BUF/LG', 'each on his own team');
chk(ol({name:'Connor McGovern', team:'DAL', gsis_id:'00-0035262'})==='BUF/LG', 'his id finds him whatever team Sleeper lists today');
chk(ol({name:'Connor McGovern'})===null && ol({name:'Connor McGovern', team:'DAL'})===null, 'a name that is still two men is nobody');
chk(ol({name:'Penei Sewell'})==='DET/RT' && ol({name:'Nobody'})===null, 'a unique name reads as before');
chk(app.pcardOlSeasons({name:'Connor McGovern', team:'NYJ'}).join()==='2023', 'the card lists the season for the Jets centre');
chk((app._rbOlCardRec('Connor McGovern','NYJ')||{}).slot==='C' && app._rbOlCardRec('Connor McGovern','')===null, 'the rushing fan reads his grade by team, and does not guess without one');

console.log('=== the playbook: a slot is the player its id names ===');
// rosters rows: [name, pos, jersey, yrs_exp, age, sleeper_id, status, snaps]
app.setNflverse({'2025':{rosters:{SEA:[
  ['Zach Charbonnet','RB','26',2,24,'S2',null,520],
  ['Kenneth Walker III','RB','9',3,24,'S1',null,480],
  ['Cooper Kupp','WR','10',8,32,'S3',null,700]]}}});
app.setPlayers({'S1':{name:'Kenneth Walker III', pos:'RB', team:'SEA', gsis_id:'00-0038134', active:true},
  'S2':{name:'Zach Charbonnet', pos:'RB', team:'SEA', gsis_id:'00-0039165', active:true},
  'S9':{name:'Kareem Hunt', pos:'RB', team:'KC', gsis_id:'00-0033923', active:true}});
const slot=(short, sl, gsis, pos)=>{ const r=app._schemeResolveRosterPlayerCalc('SEA', pos||'RB', short, sl, '2025', gsis); return `${r.name}#${r.player_id}`; };
chk(slot('III','RB1','00-0038134')==='Kenneth Walker III#S1', 'RB1 "III" is Kenneth Walker III, by id (it was Zach Charbonnet, by slot order)');
chk(slot('Walker','RB1','00-0038134')==='Kenneth Walker III#S1' && slot('Charbonnet','RB2','00-0039165')==='Zach Charbonnet#S2', 'a repaired seed resolves the same way');
chk(slot('Hunt','RB2','00-0033923')==='Kareem Hunt#S9', 'a man the season roster does not list is still himself, from the player table');
chk(slot('III','RB1','')==='RB1#', 'a suffix with no id is nobody: the slot is named rather than guessed');
chk(slot('Walker','RB1','')==='Kenneth Walker III#S1', 'with no id a real surname still finds its man');
chk(slot('Hunter','RB1','')==='Hunter#' && slot('Walk','RB1','')==='Walk#', 'a surname has to match a whole word: nobody is picked for playing the most snaps');
chk(slot('Kupp','WR1','','WR')==='Cooper Kupp#S3', 'other positions resolve the same way');

console.log('=== one normaliser, app and builders ===');
chk(app.normName('Brian Thomas Jr. ')==='brian thomas' && app.ecrNormName('  Kenneth  Walker III ')==='kenneth walker', 'a trailing space no longer keeps the suffix on the key');
chk(app.normName('D’Andre Swift')==='dandre swift' && app.normName("D'Andre Swift")==='dandre swift', 'a curly apostrophe is dropped like a straight one');
chk(app.normName('Amon-Ra St. Brown')==='amonra st brown' && app.normName('Ivy Lee V')==='ivy lee' && app.normName('V')==='v' && app.normName(null)==='', 'ordinary names are untouched');
chk(['Marvin Harrison Jr.','Odell Beckham Jr','C.J. Stroud','Ja\'Marr Chase','Michael Pittman Jr.'].every(n=>app.normName(n)===app.ecrNormName(n)), 'normName and ecrNormName agree');

console.log('=== the Sleeper name index: who a bare name means ===');
app.setPlayers({
  '4881':{name:'Lamar Jackson', pos:'QB', team:'BAL', active:true},
  '6994':{name:'Lamar Jackson', pos:'DB', team:null, active:false},
  '7344':{name:'Jonah Williams', pos:'DL', team:'LAR', active:true},
  '100':{name:'Mike Williams', pos:'WR', team:'LAC', active:true},
  '9100':{name:'Mike Williams', pos:'WR', team:null, active:false},
  '200':{name:'Penei Sewell', pos:'OT', team:'DET', active:true},
  '300':{name:'Trent McDuffie', pos:'CB', team:'KC', active:true}});
chk(app.resolvePlayerId('Lamar Jackson')==='4881', 'the quarterback on a roster, not the later id of a namesake');
chk(app.resolvePlayerId('Lamar Jackson','DB')==='6994' && app.resolvePlayerId('Lamar Jackson','QB')==='4881', 'a position still picks between them');
chk(app.resolvePlayerId('Mike Williams','WR')==='100' && app.resolvePlayerId('Mike Williams')==='100', 'same name and position: the one on a roster today, not the retired one');
chk(app.resolvePlayerId('Jonah Williams','RT')===null, '"Jonah Williams, RT" is not the defensive lineman Jonah Williams');
chk(app.resolvePlayerId('Jonah Williams','DE')==='7344' && app.resolvePlayerId('Jonah Williams')==='7344', 'the same family (DE for a DL) and the bare name still find him');
chk(app.resolvePlayerId('Penei Sewell','RT')==='200' && app.resolvePlayerId('Trent McDuffie','DB')==='300', 'a caller\'s RT is Sleeper\'s OT, its DB a CB');
chk(app.resolvePlayerId('Penei Sewell','DEF')==='200' && app.resolvePlayerId('Nobody At All','QB')===null, 'an unknown label never rules a man out; an unknown name is null');

console.log('=== route trees: an alias that is another player\'s own name ===');
app.setNflverse({'2025':{routes:{'michael thomas':{}, 'joshua palmer':{}}}});
app.setPlayers({
  'MT1':{name:'Mike Thomas', pos:'WR', team:'CIN', active:true},
  'MT2':{name:'Michael Thomas', pos:'WR', team:'NO', active:true},
  'JP':{name:'Josh Palmer', pos:'WR', team:'BUF', active:true}});
chk(app.tcSeedNameFor('MT1')==='mike thomas', '"Mike Thomas" does not borrow Michael Thomas\'s route tree');
chk(app.tcSeedNameFor('MT2')==='michael thomas', 'Michael Thomas has his own');
chk(app.tcSeedNameFor('JP')==='joshua palmer', 'a real alias (Josh Palmer is the seed\'s Joshua Palmer) still resolves');

(async()=>{
  console.log('=== the on-device usage tool: a part of a name several players share ===');
  app.setInseason({player_weekly:{cols:[], players:{
    g1:{n:'josh allen', p:'QB', t:'BUF', w:{}}, g2:{n:'keenan allen', p:'WR', t:'LAC', w:{}}, g3:{n:'puka nacua', p:'WR', t:'LAR', w:{}}}}});
  const many=await app._ltWeekUsage({name:'allen'});
  chk(/matches 2 players/.test(many) && /Josh Allen/i.test(many) && /Keenan Allen/i.test(many), '"allen" asks which Allen instead of answering about the first');
  const one=await app._ltWeekUsage({name:'nacua'});
  chk(/Puka Nacua/i.test(one) && !/matches/.test(one), 'a part only one player has still finds him');
  const exact=await app._ltWeekUsage({name:'Josh Allen'});
  chk(/Josh Allen/i.test(exact) && !/matches/.test(exact), 'and a full name is never ambiguous');

  console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'SOME FAILED'}`);
  process.exit(pass===total?0:1);
})();
