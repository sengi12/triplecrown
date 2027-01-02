// ═════════════════════════════════════════════════════════════════════════════
// The live feed — every game at once, filtered to the leagues you play in
// ═════════════════════════════════════════════════════════════════════════════
// The Sunday-slate view: one place for the plays that matter to your teams while eight
// games run at once. One scoreboard poll carries, per live game, the situation and LAST
// PLAY, which keeps the feed current cheaply. A summary read when each game first appears
// fills plays missed before the app opened; later summary reads merge by ESPN wallclock.
//
// Filters: All games, or any of your synced leagues (multi-select). A league picked means
// MY MATCHUP there: a play shows only when one of my starters, or one of the ones I am
// playing that week, is in it — tagged with the league and carrying the points it just
// moved under THAT league's scoring, exact for the stats a play produces (yards, catches,
// touchdowns, interceptions). On a Sunday slate that is the whole point of the view.
// History: each live game's summary (read once, then every ten minutes) fills the feed
// back to kickoff with every play's own clock; the board's last play keeps it current.
var _lf = { rows:[], seen:{}, leagues:[], games:{}, seedHist:{}, nameIdx:null, nameIdxAt:0, seenAt:0,
  // how the players in the plays were found — read this when a name looks wrong
  stat:{ byId:0, byName:0, bySurname:0, unresolved:0 } };
// The feed keeps the whole week (every game already played, back to Thursday night) and
// shows it a page at a time, newest first.
const LF_MAX_ROWS = 6000;
const LF_PAGE = 150;

// ── Names → the app's player ids ─────────────────────────────────────────────
// A play names people as "A.Rodgers" with a team; the athletes ESPN lists carry their own
// ids. Both roads lead to a Sleeper id: the espn_id map first, then TEAM|A.rodgers.
function lfNameIndex(){
  const sp=(typeof sleeperPlayers!=='undefined' && sleeperPlayers) ? sleeperPlayers : null;
  // Called for every name in every play. Counting the player table (eleven thousand keys)
  // each time made one reading of a week's plays cost half a second on a desktop and seconds
  // on a phone, so the count is taken once per run of the script: the mark set here is
  // cleared as soon as the current work yields, and players added after that are seen.
  if(_lf.nameIdx && _lf.nameIdxSrc===sp && _lf.nameIdxHot) return _lf.nameIdx;
  const n=sp?Object.keys(sp).length:0;
  _lf.nameIdxSrc=sp;
  if(!_lf.nameIdxHot){ _lf.nameIdxHot=true; Promise.resolve().then(()=>{ _lf.nameIdxHot=false; }); }
  if(_lf.nameIdx && _lf.nameIdxAt===n) return _lf.nameIdx;
  const idx={};
  if(sp) for(const pid in sp){
    const p=sp[pid]; const nm=String((p&&p.name)||'').trim(); const tm=String((p&&p.team)||'').toUpperCase();
    if(!nm || !tm) continue;
    const i=nm.indexOf(' '); if(i<0) continue;
    const last=(typeof gcNameNorm==='function')?gcNameNorm(nm.slice(i+1)):nm.slice(i+1).toLowerCase();
    const cand={pid, pos:String((p&&p.pos)||'').toUpperCase(), first:nm.slice(0,i).toLowerCase()};
    (idx[`${tm}|${nm[0].toLowerCase()}.${last}`]=idx[`${tm}|${nm[0].toLowerCase()}.${last}`]||[]).push(cand);   // initial + surname
    (idx[`${tm}|*.${last}`]=idx[`${tm}|*.${last}`]||[]).push(cand);                                              // surname alone
  }
  _lf.nameIdx=idx; _lf.nameIdxAt=n;
  return idx;
}
// Who a role can plausibly be. Among namesakes on one team the ball goes to the skill
// player, not the tackle; a single candidate is taken as named (a tackle-eligible catch
// is real). Never a different surname.
const LF_ROLE_POS = {
  primary:  ['QB','RB','FB','WR','TE','K','P'],
  receiver: ['WR','TE','RB','FB','QB'],
  picker:   ['CB','S','SS','FS','DB','LB','OLB','ILB','MLB','DE','DT','DL','NT'],
};
const LF_LINE = new Set(['C','G','T','OL','OT','OG','LS']);
function lfPickByRole(cands, role){
  if(!cands || !cands.length) return null;
  if(cands.length===1) return cands[0].pid;
  const pref=LF_ROLE_POS[role]||[];
  for(const pos of pref){ const c=cands.find(x=>x.pos===pos); if(c) return c.pid; }
  const skill=cands.find(x=>!LF_LINE.has(x.pos)); if(skill) return skill.pid;
  return cands[0].pid;
}
// A name in a play → a Sleeper id, from TODAY'S rosters. In order:
//   1. the ESPN athlete id, when the board carries one
//   2. the team's man with that initial and surname (two-letter lead, then role, among namesakes)
//   3. the same on `otherTeam`, when the caller knows the opponent — a play names both sides
//   4. a surname only ONE man on the team carries, whatever his initial: "H.Brown" is
//      Marquise (Hollywood) Brown. Never for an interceptor who is not a defender: that
//      fallback is how a same-surname player on the wrong side got another man's pick.
const LF_OFFENSE_POS = new Set(['QB','RB','FB','WR','TE','K','P','C','G','T','OL','OT','OG','LS']);
function lfPidFor(token, team, espnId, role, otherTeam){
  if(espnId && typeof gcEspnIndex==='function'){ const p=gcEspnIndex()[String(espnId)]; if(p){ _lf.stat.byId++; return p; } }
  if(!token) return null;
  const m=/^([A-Za-z][a-z]?)\.(.+)$/.exec(String(token)); if(!m) return null;
  const prefix=m[1].toLowerCase(), init=prefix[0];
  const norm=(typeof gcNameNorm==='function') ? gcNameNorm(m[2]) : String(m[2]).toLowerCase();
  const idx=lfNameIndex(); const tm=String(team||'').toUpperCase(), ot=String(otherTeam||'').toUpperCase();
  const named=(t)=>{
    let cands=t ? idx[`${t}|${init}.${norm}`] : null;
    if(cands && cands.length>1 && prefix.length>1){ const nn=cands.filter(c=>String(c.first||'').startsWith(prefix)); if(nn.length) cands=nn; }   // two-letter lead tells namesakes apart
    return lfPickByRole(cands, role);
  };
  const exact=named(tm) || (ot && ot!==tm ? named(ot) : null);
  if(exact){ _lf.stat.byName++; return exact; }
  const bySur=idx[`${tm}|*.${norm}`];
  if(bySur && bySur.length===1 && !(role==='picker' && LF_OFFENSE_POS.has(bySur[0].pos))){ _lf.stat.bySurname++; return bySur[0].pid; }
  _lf.stat.unresolved++;
  return null;
}

// Who a name in the play text is, from the GAME'S OWN box score (gcAthletes). The text gives
// an initial and a surname — "B.Robinson" — and today's rosters are the wrong place to look
// that up: Bijan and Brian Robinson are both Falcons now, and a game from an earlier season
// was played by whoever was on the club then. The box score lists exactly the men who played.
// Namesakes in one game are told apart by a two-letter lead when the text has one, then by
// who handles the ball. Returns the box-score record ({id, name, team, pid, pos}) or null.
function lfRosterHit(roster, tok, team, role){
  if(!roster || !roster.bySur || !tok || typeof gcFindAth!=='function') return null;
  // one set of rules for every reading of a play's names: gcFindAth (32b-game-detail.js).
  // An interceptor is looked for on the other club first.
  const tm=String(team||'').toUpperCase();
  const side = role==='picker' ? ((typeof gcOtherTeam==='function' && gcOtherTeam(roster, tm)) || tm) : tm;
  return gcFindAth(roster, side, tok, role);
}

// ── What a play did, in fantasy stats ────────────────────────────────────────
// The board's last play gives the type, the yardage and who was in it. That is enough to
// say exactly which counting stats the play produced — and so, under any league's table,
// exactly how many points it just moved.
function lfPlayStats(kind, yds, roles){
  const out={};
  const add=(who, k, v)=>{ if(!who) return; (out[who]=out[who]||{})[k]=(out[who][k]||0)+v; };
  switch(kind){
    case 'rush': case 'rushTd':
      add('primary','rush_yd',yds); add('primary','rush_att',1);
      if(kind==='rushTd') add('primary','rush_td',1); break;
    case 'rec': case 'recTd':
      add('receiver','rec',1); add('receiver','rec_yd',yds); add('primary','pass_yd',yds); add('primary','pass_cmp',1); add('primary','pass_att',1);
      if(kind==='recTd'){ add('receiver','rec_td',1); add('primary','pass_td',1); } break;
    case 'inc': add('primary','pass_att',1); break;
    case 'int': add('primary','pass_att',1); add('primary','pass_int',1); break;
    case 'fg': add('primary','fgm',1); add('primary','fga',1); break;
    case 'fgMiss': add('primary','fga',1); break;
    case 'xp': add('primary','xpm',1); add('primary','xpa',1); break;
    case 'xpMiss': add('primary','xpa',1); break;
    default: break;
  }
  const byPid={};
  for(const role in out){ const pid=roles[role]; if(pid) byPid[pid]=Object.assign(byPid[pid]||{}, out[role]); }
  return byPid;
}
// The play, typed for the feed: what it was, who did it, what it produced.
function lfReadPlay(lp){
  const type=String(lp.type||''), text=String(lp.text||'');
  // the yardage: the board's number, else the words ("for 60 yards", "32 yard field goal")
  let yds=Number(lp.yds||0);
  if(!yds){ const m=/for (-?\d+) yards?/.exec(text) || /(\d+) yard field goal/.exec(text); if(m) yds=Number(m[1]); }
  const names=(typeof gcPlayNames==='function') ? gcPlayNames(text) : {primary:'', receiver:'', picker:''};
  let kind='other', title='';
  let fumbleBase='', fumbleBy='', fumbleLost=false;
  const ath=Array.isArray(lp.athletes)?lp.athletes:[];
  const roleTok={ primary:names.primary, receiver:names.receiver, picker:names.picker };
  const roles={};
  ['primary','receiver','picker'].forEach(r=>{
    const tok=roleTok[r]; if(!tok) return;
    const m=/^([A-Za-z][a-z]?)\.(.+)$/.exec(tok); const last=m?m[2]:'';
    // the play's own athletes: the one with that surname AND that initial; a lone surname
    // match only when nobody in the play fits both (the board lists nicknames)
    const sameSur=ath.filter(a=>{
      const nm=String(a.name||''); const i=nm.indexOf(' '); const ln=i>0?nm.slice(i+1):nm;
      return (typeof gcNameNorm==='function') ? gcNameNorm(ln)===gcNameNorm(last) : ln.toLowerCase()===last.toLowerCase();
    });
    const ini=m?m[1][0].toLowerCase():'';
    const hit=sameSur.find(a=>String(a.name||'').trim()[0].toLowerCase()===ini) || (sameSur.length===1 ? sameSur[0] : null);
    // the game's box score first (a whole-game read hands it over as lp.roster)
    const rh=lp.roster ? lfRosterHit(lp.roster, tok, lp.team, r) : null;
    if(rh){ roles[r]=rh.pid || lfPidFor(`${String(rh.first||'').slice(0,2)}.${last}`, rh.team, rh.id, r) || null; return; }
    // an interceptor is on the OTHER club. When the play does not say who that is, he is
    // left unnamed rather than looked for among the quarterback's own teammates.
    const opp=String(lp.opp || (lp.roster && typeof gcOtherTeam==='function' ? gcOtherTeam(lp.roster, lp.team) : '') || '').toUpperCase();
    const side=(hit&&hit.team) || (r==='picker' ? opp : lp.team);
    roles[r]=lfPidFor(tok, side, hit&&hit.id, r, r==='picker' ? '' : opp);
  });
  const nm=(role, tok)=>{
    const pid=roles[role];
    const sp=(typeof sleeperPlayers!=='undefined' && sleeperPlayers) ? sleeperPlayers : {};
    const full=(pid && sp[pid] && sp[pid].name) || '';
    return full ? ((typeof gcShort==='function')?gcShort(full):full) : String(tok||'').replace('.', '. ');
  };
  if(/Rushing Touchdown/.test(type)){ kind='rushTd'; title=`${nm('primary',names.primary)} ${yds} yd rush TD 🎉`; }
  else if(/Passing Touchdown/.test(type)){ kind='recTd'; title=`${nm('receiver',names.receiver)} ${yds} yd TD catch 🎉`; }
  else if(type==='Rush'){ kind='rush'; title=`${nm('primary',names.primary)} ${yds} yd rush`; }
  else if(type==='Pass Reception'){ kind='rec'; title=`${nm('primary',names.primary)} ${yds} yd pass to ${nm('receiver',names.receiver)}`; }
  else if(type==='Pass Incompletion'){ kind='inc'; title=`${nm('primary',names.primary)} incomplete`; }
  else if(/Interception/.test(type)){ kind='int'; title=`INT! ${nm('primary',names.primary)} picked off${/Touchdown/.test(type)?' — pick six 🎉':''}`; }
  else if(type==='Field Goal Good'){ kind='fg'; title=`${nm('primary',names.primary)} ${yds} yd FG 🙌`; }
  else if(/Field Goal Missed|Blocked Field Goal/.test(type)){ kind='fgMiss'; title=`${nm('primary',names.primary)} ${yds} yd FG, no good`; }
  else if(type==='Extra Point Good'){ kind='xp'; title=`${nm('primary',names.primary)} XP, good`; }
  else if(/Extra Point Missed|Blocked Extra Point/.test(type)){ kind='xpMiss'; title=`${nm('primary',names.primary)} XP, missed`; }
  else if(/^Sack/.test(type)){ kind='sack'; title=`${nm('primary',names.primary)} sacked, ${yds} yds`; }
  else if(/Fumble/.test(type)){
    // The play was a run or a catch until the ball came out: those yards are the carrier's
    // (ESPN's statYardage is the gain before the fumble), then the fumble itself — and the
    // lost one, when the other club came up with it. Read for the right man: the receiver on
    // a catch, the runner or the sacked passer otherwise.
    kind='fum';
    const body=(typeof gcPlayBody==='function') ? gcPlayBody(text) : text;
    const caught=/ pass (?:short |deep )?(?:left|middle|right)?\s*to /i.test(body) && !/incomplete/i.test(body);
    const sacked=/ sacked /i.test(body);
    const carrier = caught ? 'receiver' : 'primary';
    fumbleBase = caught ? 'rec' : (sacked ? 'sack' : 'rush');
    const rec=/RECOVERED by ([A-Z]{2,3})-/i.exec(body);
    const offense=(typeof gcAbbr==='function') ? gcAbbr(lp.team) : String(lp.team||'').toUpperCase();
    const lostTo = rec ? ((typeof gcAbbr==='function') ? gcAbbr(rec[1]) : rec[1].toUpperCase()) : '';
    fumbleLost = !!(lostTo && offense && lostTo!==offense);
    fumbleBy = carrier;
    title=`Fumble! ${nm(carrier, roleTok[carrier])}${fumbleLost?' loses it':' — recovered'}${/TOUCHDOWN/i.test(body)?' 🎉':''}`;
  }
  else if(type==='Punt'){ kind='punt'; title=`${nm('primary',names.primary)} punts`; }
  else if(type==='Kickoff'){ kind='ko'; title=`${nm('primary',names.primary)} kicks off`; }
  else if(type==='Penalty'){ kind='pen'; const m=/penalty on ([A-Z]{2,3})-([^,]+), ([^,.]+)/i.exec(text); title=m?`Flag: ${m[3]} on ${(typeof gcAbbr==='function')?gcAbbr(m[1]):m[1]}`:'Penalty'; }
  else { title=text.replace(/^\s*(\([^)]*\)\s*)+/,'').slice(0,90); }
  let stats=lfPlayStats(kind, yds, roles);
  if(fumbleBase){
    stats=lfPlayStats(fumbleBase, yds, roles);
    const pid=roles[fumbleBy];
    if(pid){ const s=stats[pid]=stats[pid]||{}; s.fum=(s.fum||0)+1; if(fumbleLost) s.fum_lost=(s.fum_lost||0)+1; }
  }
  return {kind, title, roles, stats, tokens:roleTok};
}
// The kinds the feed keeps when it is not showing everything.
const LF_KEY_KINDS = new Set(['rushTd','recTd','fg','fgMiss','int','fum','sack','xp','xpMiss']);
function lfIsKey(r){ return LF_KEY_KINDS.has(r.kind) || r.yds>=20 || r.scoreValue>0; }

// ── The rolling feed, fed by every board poll ────────────────────────────────
function lfSortTrim(){
  _lf.rows.sort((a,b)=>b.at-a.at || String(b.key).localeCompare(String(a.key)));
  if(_lf.rows.length>LF_MAX_ROWS) _lf.rows.length=LF_MAX_ROWS;
}
function lfOnBoard(teams){
  if(!teams) return 0;
  const games={};
  Object.keys(teams).forEach(code=>{
    const t=teams[code]; if(!t || t.state!=='in' || !t.eid || !t.sit || !t.sit.lastPlay) return;
    const eid=String(t.eid);
    if(!games[eid]) games[eid]={ eid, sit:t.sit, home:t.home?code:t.opp, away:t.home?t.opp:code,
      hs:t.home?t.score:t.oppScore, as:t.home?t.oppScore:t.score };
  });
  // The games already over this week: the feed reads them back too (lfSeedFinals), so what
  // happened before the feed was opened is there to scroll to.
  _lf.finals=_lf.finals||{};
  Object.keys(teams).forEach(code=>{
    const t=teams[code]; if(!t || t.state!=='post' || !t.eid) return;
    const eid=String(t.eid);
    if(!_lf.finals[eid]) _lf.finals[eid]={ eid, state:'post', home:t.home?code:t.opp, away:t.home?t.opp:code,
      hs:t.home?t.score:t.oppScore, as:t.home?t.oppScore:t.score, kick:t.date?Date.parse(t.date)||0:0 };
    if(!_lf.games[eid] || _lf.games[eid].state!=='post') _lf.games[eid]=_lf.finals[eid];
  });
  let changed=0, added=0;
  const hadRows={}; _lf.rows.forEach(r=>{ hadRows[r.eid]=true; });   // games the feed already followed before this landing
  Object.keys(games).forEach(eid=>{
    const g=games[eid], lp=g.sit.lastPlay, id=String(lp.id||'');
    _lf.games[eid]=g;
    if(!id) return;
    // a pause is not a play: timeouts, the two-minute warning, the end of a quarter (the
    // game feed's own skip list)
    if(typeof GC_SKIP_TYPES!=='undefined' && GC_SKIP_TYPES.has(String(lp.type||''))) return;
    const key=`${eid}:${id}`;
    const prev=_lf.rows.find(r=>r.key===key);
    if(prev && prev.text.trim()===String(lp.text||'').trim() && prev.scoreValue===Number(lp.scoreValue||0)) return;   // the same play again
    if(prev && prev.src==='sum') return;   // the summary already has this play, with its own clock — the board adds nothing
    _lf.seen[eid]=id;
    // the board knows both clubs: tell the reader who the defense is
    const read=lfReadPlay(Object.assign({}, lp, { opp: lp.team ? (lp.team===g.home ? g.away : g.home) : '' }));
    if(read.kind==='other' && !lp.text) return;
    const row={
      key, eid, id, at:Number(lp.at)||Date.now(), src:'board',
      home:g.home, away:g.away, hs:g.hs, as:g.as, team:lp.team||'',
      q:Number(g.sit.period||0), clock:String(g.sit.clock||''),
      down:Number(lp.down||0), ddt:String(lp.ddt||''), spot:String(lp.spot||''),
      rz: lp.yte!=null && lp.yte<=20, yds:Number(lp.yds||0), scoreValue:Number(lp.scoreValue||0),
      kind:read.kind, title:read.title, roles:read.roles, stats:read.stats, tokens:read.tokens, text:String(lp.text||''),
    };
    if(prev){ Object.assign(prev, row, {at:prev.at, corrected:true}); }   // a correction: same place, new words
    else { _lf.rows.unshift(row); added++; }
    changed++;
  });
  // History: each live game's summary carries every play so far — not only the one a poll
  // happened to catch — so the feed reads back to kickoff, with each play's own clock.
  Object.keys(games).forEach(eid=>{ try{ const n=lfSeedGame(games[eid], !hadRows[eid]); added+=n; changed+=n; }catch(e){} });
  lfSortTrim();
  if(added && typeof lfRepaint==='function') lfRepaint();
  return changed;
}
function lfClear(){ _lf.rows=[]; _lf.seen={}; _lf.games={}; _lf.finals={}; _lf.seedHist={}; _lf.seedAt={}; _lf.seenAt=0; _lf.page=1; }
// The finished games of the week, read into the feed as history. Only while the feed is on
// screen, the latest game first and two at a time: each summary that lands repaints the feed,
// and that repaint asks for the next two, so sixteen games never go out in one burst.
const LF_FINALS_AT_ONCE = 2;
function lfSeedFinals(){
  if(typeof gcSummary!=='function' || typeof _gcd==='undefined') return 0;
  const f=_lf.finals||{}; _lf.seedAt=_lf.seedAt||{};
  const todo=Object.keys(f).map(k=>f[k]).filter(g=>!_lf.seedAt[g.eid]).sort((a,b)=>(b.kick||0)-(a.kick||0));
  const busy=Object.keys(f).filter(eid=>_lf.seedAt[eid] && _gcd.busy && _gcd.busy[eid]).length;
  let asked=0, added=0;
  todo.forEach(g=>{
    const c=_gcd.sum[g.eid];
    if(c && c.data){ _lf.seedAt[g.eid]=Date.now(); added+=lfIngestSummary(g, c.data, true); return; }   // already read for the Game Center
    if(busy+asked>=LF_FINALS_AT_ONCE) return;
    _lf.seedAt[g.eid]=Date.now(); _lf.seedHist[g.eid]=true; asked++;
    try{ gcSummary({eid:g.eid, state:'post'}); }catch(e){}
  });
  if(added) lfSortTrim();
  return asked;
}
function lfShowEarlier(){ _lf.page=(_lf.page||1)+1; lfRepaint(); }
// A live game's summary is read once when it first shows in the feed and again every ten
// minutes (the Game Center's own polling keeps the picked game's fresher than that); every
// board landing folds whatever summary is cached into the rows.
const LF_SEED_TTL = 10*60*1000;
function lfSeedGame(g, hist){
  if(typeof gcSummary!=='function' || typeof _gcd==='undefined' || !g || !g.eid) return 0;
  const eid=String(g.eid); _lf.seedAt=_lf.seedAt||{};
  if(!_lf.seedAt[eid] || Date.now()-_lf.seedAt[eid]>LF_SEED_TTL){ _lf.seedAt[eid]=Date.now(); _lf.seedHist[eid]=!!hist; try{ gcSummary({eid, state:'in'}); }catch(e){} }
  const c=_gcd.sum[eid]; if(!c || !c.data) return 0;
  return lfIngestSummary(g, c.data, hist);
}
function lfSummaryLanded(eid, sum){
  eid=String(eid||''); const g=_lf.games[eid];
  if(!g || !sum) return 0;
  const added=lfIngestSummary(g,sum,!!_lf.seedHist[eid]);
  delete _lf.seedHist[eid];
  lfSortTrim();
  return added;
}
// The summary's plays into the feed: one row per play id the feed does not have yet, in the
// game's order; a row the board caught first takes the play's own clock and score.
// hist: the game's first fill (the feed had nothing of it before this landing) is history, not news.
function lfIngestSummary(g, sum, hist){
  const plays=(typeof gcPlays==='function') ? gcPlays(sum) : []; if(!plays.length) return 0;
  const eid=String(g.eid); let added=0; const now=Date.now();
  hist=!!hist;
  const mine=_lf.rows.filter(r=>r.eid===eid), byKey={}; mine.forEach(r=>{ byKey[r.key]=r; });   // this game's rows, looked up once
  const roster=(typeof gcAthletes==='function') ? gcAthletes(sum) : null;                       // who played in THIS game
  plays.forEach((p,i)=>{
    if(typeof GC_PAUSE_KINDS!=='undefined' && GC_PAUSE_KINDS.has(p.kind)) return;   // the game feed shows the stoppages; this cross-game feed skips them
    const id=String(p.id||''); if(!id) return;
    const key=`${eid}:${id}`;
    const scoreValue = p.scoring ? (/Touchdown/.test(p.type)?6:(/Field Goal/.test(p.type)?3:1)) : 0;
    const prev=byKey[key];
    if(prev){
      if(prev.src!=='sum') Object.assign(prev, { at:p.at||prev.at, q:p.q||prev.q, clock:p.clock||prev.clock, hs:p.hs!=null?p.hs:prev.hs, as:p.as!=null?p.as:prev.as, src:'sum' });
      return;
    }
    const lp={ id, type:p.type, text:p.text, yds:p.yds, team:p.team, down:p.down, ddt:p.ddt, spot:p.spot, yte:p.yte, scoreValue, athletes:[], roster };
    const read=lfReadPlay(lp);
    if(read.kind==='other' && !lp.text) return;
    // its place in time: just under the game's next play if the feed already has one, else its order in the game
    const later=p.at ? [] : mine.filter(r=>Number(r.id)>Number(id));
    const at = p.at || (later.length ? Math.min.apply(null, later.map(r=>r.at))-(plays.length-i) : now-(plays.length-1-i));
    _lf.rows.push({ key, eid, id, at, src:'sum', hist, home:g.home, away:g.away, hs:p.hs!=null?p.hs:g.hs, as:p.as!=null?p.as:g.as, team:p.team||'',
      q:Number(p.q||0), clock:String(p.clock||''), down:Number(p.down||0), ddt:String(p.ddt||''), spot:String(p.spot||''),
      rz:p.yte!=null && p.yte<=20, yds:Number(p.yds||0), scoreValue, kind:read.kind, title:read.title, roles:read.roles, stats:read.stats, tokens:read.tokens, text:String(p.text||'') });
    added++;
  });
  if(added) lfSortTrim();
  return added;
}

// ── Leagues: who is rostered where, and what a play was worth there ──────────
// The leagues: the player card's map (every synced league — rosters, owners, scoring —
// loaded on the Game Center's first paint) with this week's matchup per league from
// gcMatchupFor; the Week Hub's results stand in when that map has not loaded.
function lfLeagueList(){
  const out=[];
  const pc=(typeof _pcardLg!=='undefined' && _pcardLg && _pcardLg.byLeague) ? _pcardLg.byLeague : {};
  const wk=(typeof gcCurWeek==='function') ? gcCurWeek() : ((typeof TC_SEASON!=='undefined')?Number(TC_SEASON.week||0):0);
  Object.keys(pc).forEach(id=>{
    const L=pc[id]; if(!L || L.inactive || L.error || L.noRoster) return;   // a league I only run: no team to follow
    const m=(typeof gcMatchupFor==='function') ? gcMatchupFor(id, wk) : null;
    const rostered=new Set(Object.keys(L.byPid||{}));
    const mineRoster=new Set(Object.keys(L.byPid||{}).filter(p=>L.byPid[p]&&L.byPid[p].mine));
    out.push({ id:String(id), name:String(L.name||'League'), avatar:L.avatar||null, scoring:L.scoring||null, rostered,
      mine:(m&&!m.pending)?m.mine:mineRoster, opp:(m&&!m.pending)?m.opp:new Set(), oppName:(m&&m.oppName)||'' });
  });
  if(out.length) return out;
  const res=(typeof hubState!=='undefined' && hubState && hubState.results) ? hubState.results : {};
  Object.keys(res).forEach(id=>{
    const r=res[id]; if(!r || r.inactive || !r.league) return;
    out.push({ id:String(id), name:String(r.league.name||'League'),
      scoring:(r.league.scoring_settings && typeof r.league.scoring_settings==='object')?r.league.scoring_settings:null,
      rostered:r.rostered || new Set(),
      mine:new Set(((r.lineup&&r.lineup.starters)||[]).map(String)),
      opp:new Set(((r.lineup&&r.lineup.oppStarters)||[]).map(String)),
      oppName:(r.lineup&&r.lineup.opponent)||'' });
  });
  return out;
}
function lfSelected(){
  const all=lfLeagueList();
  if(!_lf.leagues.length) return [];
  return all.filter(l=>_lf.leagues.includes(l.id));
}
function lfToggleLeague(id){
  _lf.page=1;
  id=String(id);
  const i=_lf.leagues.indexOf(id);
  if(i<0) _lf.leagues.push(id); else _lf.leagues.splice(i,1);
  if(typeof lfRepaint==='function') lfRepaint();
}
function lfSetAll(){ _lf.page=1; _lf.leagues=[]; if(typeof lfRepaint==='function') lfRepaint(); }
// Every league you are in: the plays that touch anyone you or a leaguemate rosters.
function lfSetAllLeagues(){ _lf.page=1; _lf.leagues=lfLeagueList().map(l=>l.id); if(typeof lfRepaint==='function') lfRepaint(); }
function lfAllLeaguesOn(){ const all=lfLeagueList(); return all.length>0 && _lf.leagues.length===all.length; }
// A league chip means my matchup in that league — my starters and the ones I am playing.
// What this play moved in one league: Σ stat × setting over the players it involved.
function lfDelta(row, lg){
  if(!lg || !lg.scoring) return null;
  let sum=0, hit=false;
  for(const pid in row.stats){
    if(!lg.rostered.has(String(pid))) continue;
    const v=(typeof tcSleeperPoints==='function') ? tcSleeperPoints(row.stats[pid], lg.scoring) : null;
    if(v!=null){ sum+=v; hit=true; }
  }
  return hit ? Math.round(sum*100)/100 : null;
}
// Which selected leagues care about this play, and how.
function lfRelevance(row){
  const sel=lfSelected(); if(!sel.length) return {show:true, tags:[]};
  const tags=[];
  sel.forEach(lg=>{
    const pids=Object.keys(row.roles).map(k=>row.roles[k]).filter(Boolean);
    const inLg=pids.filter(p=>lg.rostered.has(String(p)));
    if(!inLg.length) return;
    const mine=inLg.some(p=>lg.mine.has(String(p)));
    const opp=inLg.some(p=>lg.opp.has(String(p)));
    if(!mine && !opp) return;   // a league picked means MY matchup there: my starters and the ones I am playing
    tags.push({ id:lg.id, name:lg.name, mine, opp, delta:lfDelta(row, lg) });
  });
  return {show:tags.length>0, tags};
}
// The badge on the Live feed tab: how many plays that matter (under the filters in force)
// have arrived since the feed was last on screen. A game's first fill is history, not news.
function lfUnseen(){
  let n=0;
  for(const r of _lf.rows){ if(r.hist || !(r.at>_lf.seenAt)) continue; if(lfRelevance(r).show) n++; }
  return n;
}
function lfMarkSeen(){ _lf.seenAt=Date.now(); }
// The rows under the filters in force, newest first, a page at a time (limit 0 = all of them).
function lfRows(limit){
  const out=[]; _lf.more=false;
  for(const r of _lf.rows){
    const rel=lfRelevance(r);
    if(!rel.show) continue;
    if(limit && out.length>=limit){ _lf.more=true; break; }
    out.push(Object.assign({}, r, {tags:rel.tags}));
  }
  return out;
}

// ── The panel ────────────────────────────────────────────────────────────────
function lfRepaint(){
  if(typeof renderRightSidebar!=='function') return;
  const paint=()=>{ if(typeof tcPreserveViewScroll==='function') tcPreserveViewScroll(()=>renderRightSidebar(), ['.lf-body','.gcm-sheet','.gc-body']); else renderRightSidebar(); };
  if(typeof tcRepaintWhenIdle==='function') tcRepaintWhenIdle('rsb', paint); else paint();   // never under a finger or an open picker
}
function lfLiveCount(){
  const b=(typeof tcWeekBoard==='function') ? tcWeekBoard() : null;
  if(!b) return 0;
  const eids=new Set();
  Object.keys(b).forEach(c=>{ const t=b[c]; if(t && t.state==='in' && t.eid) eids.add(String(t.eid)); });
  return eids.size;
}
// A league chip is its Sleeper icon (the name on hover); a league without one, or whose icon
// fails to load, shows its initials — so a row of nine leagues stays one row of icons.
function lfLeagueInitials(name){
  const words=String(name||'').replace(/[^\p{L}\p{N}\s]/gu,' ').trim().split(/\s+/).filter(Boolean);
  const ini=words.length>1 ? words.slice(0,3).map(w=>w[0]).join('') : String(name||'L').slice(0,3);
  return ini.toUpperCase();
}
function lfLeagueChipInner(l){
  const ini=escHtml(lfLeagueInitials(l.name));
  if(!l.avatar) return `<span class="lf-lg-ini">${ini}</span>`;
  return `<img class="lf-lg-av" src="${escAttr(l.avatar)}" alt="" onerror="this.hidden=true;this.nextElementSibling.hidden=false"><span class="lf-lg-ini" hidden>${ini}</span>`;
}
function lfChipsHTML(){
  const list=lfLeagueList(), sel=_lf.leagues;
  const chips=[`<button class="ld-pos ${sel.length?'':'active'}" onclick="lfSetAll()">All games</button>`]
    .concat(list.length>1 ? [`<button class="ld-pos ${lfAllLeaguesOn()?'active':''}" onclick="lfSetAllLeagues()">All leagues</button>`] : [])
    .concat(list.map(l=>`<button class="ld-pos lf-lg ${sel.includes(l.id)?'active':''}" onclick="lfToggleLeague('${escAttr(l.id)}')" title="${escAttr(l.name)}" aria-label="${escAttr(l.name)}">${lfLeagueChipInner(l)}</button>`));
  return `<div class="ld-posrow lf-chips">${chips.join('')}</div>`;
}
function lfTagHTML(t){
  const d=t.delta;
  const cls = t.mine ? 'lf-tag-mine' : (t.opp ? 'lf-tag-opp' : '');
  const who = t.mine ? '★' : (t.opp ? 'vs' : '');
  return `<span class="lf-tag ${cls}">${who?`<b>${who}</b>`:''}${escHtml(t.name.length>18?t.name.slice(0,17)+'…':t.name)}${d!=null&&d!==0?`<em class="${d>0?'lf-up':'lf-down'}">${d>0?'+':''}${d.toFixed(2)}</em>`:''}</span>`;
}
// Blue for your starters, red for the ones you are playing — across the leagues in view
// (every league you are in when the feed is showing all games).
function lfSideSets(){
  const sel=lfSelected(); const use=sel.length?sel:lfLeagueList();
  const mine=new Set(), opp=new Set();
  use.forEach(l=>{ l.mine.forEach(p=>mine.add(String(p))); l.opp.forEach(p=>opp.add(String(p))); });
  return {mine, opp};
}
// The headline with its names coloured like the line under it (blue mine, red theirs).
function lfTitleHTML(r, S){
  let t=escHtml(r.title);
  const sp=(typeof sleeperPlayers!=='undefined' && sleeperPlayers) ? sleeperPlayers : {};
  Object.keys(r.roles||{}).forEach(role=>{
    const pid=r.roles[role]; if(!pid) return;
    const side=S.mine.has(String(pid)) ? 'gc-mine' : (S.opp.has(String(pid)) ? 'gc-opp' : '');
    if(!side) return;
    const p=sp[pid]||{}; const nm=p.name?((typeof gcShort==='function')?gcShort(p.name):p.name):''; if(!nm) return;
    const esc=escHtml(nm); if(t.indexOf(esc)<0) return;
    t=t.replace(esc, `<span class="${side}">${esc}</span>`);
  });
  return t;
}
function lfRowHTML(r, sides){
  const S=sides||lfSideSets();
  const pids=Object.keys(r.roles).map(k=>r.roles[k]).filter(Boolean);
  const sp=(typeof sleeperPlayers!=='undefined' && sleeperPlayers) ? sleeperPlayers : {};
  const who=pids.map(pid=>{
    const p=sp[pid]||{}; const nm=p.name?((typeof gcShort==='function')?gcShort(p.name):p.name):pid;
    const pos=String(p.pos||'').toUpperCase();
    const click=(pos && pos!=='DEF' && typeof pcardOnclick==='function') ? ` onclick="${pcardOnclick(pid, pos, p.team||'')}"` : '';
    const side=S.mine.has(String(pid)) ? ' gc-mine' : (S.opp.has(String(pid)) ? ' gc-opp' : '');
    return `<span class="lf-who"${click}><span class="gcf-name${side}">${escHtml(nm)}</span>${pos?`<span class="gcf-pos gcf-pos-${escAttr(pos.toLowerCase())}">${escHtml(pos)}</span>`:''}</span>`;
  }).join('');
  const sit=r.down>0 ? `${r.ddt}${r.spot?` @ ${r.spot}`:''}` : '';
  const score=`<span>${r.away} ${r.as!=null?r.as:'–'}</span><span class="gcf-dash">–</span><span>${r.hs!=null?r.hs:'–'} ${r.home}</span>`;
  const tags=(r.tags||[]).map(lfTagHTML).join('');
  return `<div class="gcf-row lf-row gcf-${r.kind==='rushTd'||r.kind==='recTd'?'td':(r.kind==='int'||r.kind==='fum'?'to':r.kind)}" data-key="${escAttr(String(r.key||''))}">
    <img src="${NFL_LOGO(r.team||r.home)}" class="gcf-logo" onerror="this.style.display='none'">
    <div class="gcf-main">
      <div class="gcf-sit">${escHtml(sit)}${r.rz?' <span class="gcf-rz">RZ</span>':''}</div>
      <div class="gcf-title">${lfTitleHTML(r, S)}</div>
      ${who?`<div class="lf-whos">${who}</div>`:''}
      ${tags?`<div class="lf-tags">${tags}</div>`:''}
    </div>
    <div class="gcf-right"><div class="gcf-clock">${r.q?`Q${r.q}`:''} ${escHtml(r.clock)}</div><div class="gcf-score">${score}</div></div>
  </div>`;
}
// The feed itself — the filters and the plays. The Game Center hosts this under its own
// header (one home for both the sidebar and the phone sheet).
function lfBodyHTML(){
  const live=lfLiveCount();
  const reading=lfSeedFinals();   // the week's finished games, read in behind the live ones
  const rows=lfRows(LF_PAGE*(_lf.page||1));
  const more=_lf.more ? `<button class="btn btn-ghost btn-sm lf-more" onclick="lfShowEarlier()">Show earlier plays</button>`
    : (reading ? `<div class="ld-empty lf-reading">reading the week's earlier games…</div>` : '');
  const list = rows.length
    ? (()=>{ const S=lfSideSets(); return `<div class="gcf lf-list">${rows.map(r=>lfRowHTML(r, S)).join('')}${more}</div>`; })()
    : `<div class="ld-empty">${live
        ? (_lf.leagues.length ? 'no plays yet in your matchups' : 'waiting for the next play…')
        : (reading ? 'reading the week\'s games…' : _lf.rows.length ? (_lf.leagues.length ? 'no plays in your matchups this week yet' : 'nothing on right now — the last plays are above') : 'the feed fills as games kick off')}</div>`;
  lfMarkSeen();   // painted = seen
  return `<div class="lf-body">${lfChipsHTML()}${list}</div>`;
}
function lfPanelHTML(phone){
  const live=lfLiveCount();
  const btns=phone ? `<button class="rsb-btn gcm-x" onclick="gcmSet('closed')" title="Close" aria-label="Close">×</button>` : (typeof rsbButtonsHTML==='function'?rsbButtonsHTML():'');
  const head=`<div class="gc-head"><div class="sidebar-section ld-title">Live feed</div><span class="lf-live ${live?'on':''}">${live?`${live} live`:'no games on'}</span>${(live && typeof tcFreshHTML==='function')?tcFreshHTML(''):''}${btns}</div>`;
  return `<div class="gc lf">${head}${lfBodyHTML()}</div>`;
}
