// ═══════════════════════════════════════════════════════════════════════════
// Projected NFL draft order — "if the season ended today" — and each club's needs
// ═══════════════════════════════════════════════════════════════════════════
// The first round as the league would set it from today's standings. Everything comes from
// what the playoff picture already holds (76b-nfl-playoffs.js): nothing is fetched.
//
// The order, as the league sets it:
//   1–18    the clubs out of the playoffs, worst record first
//   19–24   wild-card round losers        25–28  divisional round losers
//   29–30   conference title losers       31     Super Bowl loser       32  the champion
//   Inside a group: record, then STRENGTH OF SCHEDULE (the weaker schedule picks first), then
//   the division or conference tiebreak when the clubs share one (the club that would LOSE
//   that tiebreak picks first), then head-to-head / common games / strength of victory across
//   conferences. A tie that survives all of it is a coin toss in the real thing: here it is
//   left alphabetical and marked.
// Until the playoffs are played the 14 playoff clubs are slotted by record, worst out first
// (a top seed cannot fall in the wild-card round) — a placeholder, and the page says so.
//
// Once the playoffs HAVE been played the placeholder goes: each club is slotted by the round
// it really lost in. And once the draft itself has been held the page stops projecting and
// shows the picks (nflDraftResults, further down) — the projection stays one tap away.
//
// Traded picks are NOT in any free feed until the league publishes the order in the spring,
// so first-round trades are a hand-kept table (NFL_DRAFT_TRADED_R1). An arrow shows the club
// that owns the pick; the needs shown are the owner's.

// {draftYear: {originalClub: owner}} — first round only. Last checked December 2026.
const NFL_DRAFT_TRADED_R1 = {
  '2027': { IND:'NYJ', DAL:'NYJ', GB:'DAL', LAR:'CLE' },
};
const NFLDO_GROUPS = [
  ['out','Out of the playoffs'], ['wc','Wild card round losers'], ['div','Divisional round losers'],
  ['conf','Conference championship losers'], ['sb','Super Bowl'],
];

// Strength of schedule the way the draft uses it: the combined record of every opponent on
// the WHOLE schedule (a club met twice counts twice), games still to play included.
function _nfldoSos(code, season, T){
  const byWeek=(typeof weekOpponentMap==='function') ? weekOpponentMap(code, season) : null;
  let w=0,l=0,t=0;
  if(byWeek) Object.keys(byWeek).forEach(wk=>{ const g=byWeek[wk]; const o=g && g.opp && T[String(g.opp).toUpperCase()]; if(o){ w+=o.w; l+=o.l; t+=o.t; } });
  return _nflpoPct(w,l,t);
}
function _nfldoStreak(team){
  const g=[...team.games].sort((a,b)=>b.wk-a.wk);
  if(!g.length) return null;
  let n=0; while(n<g.length && g[n].res===g[0].res) n++;
  return {res:g[0].res, n};
}
// Order one group for the draft: worst first. Returns [{code, step, over}] — `step` is what
// put this club AHEAD (earlier pick) of the clubs in `over`.
function _nfldoOrder(codes, ctx, sos){
  const T=ctx.T, pct=(c)=>_nflpoPct(T[c].w, T[c].l, T[c].t);
  const left=[...codes], out=[];
  const eq=(a,b)=>Math.abs(a-b)<1e-9;
  while(left.length){
    const mn=Math.min(...left.map(pct));
    let grp=left.filter(c=>eq(pct(c), mn));
    let step=null;
    if(grp.length>1){
      const ms=Math.min(...grp.map(c=>sos[c]));
      const low=grp.filter(c=>eq(sos[c], ms));
      if(low.length<grp.length) step='sos';
      if(low.length>1){
        // still level: the club that would LOSE the playoff tiebreak picks first
        const sameDiv=low.every(c=>T[c].div===T[low[0]].div), sameConf=low.every(c=>T[c].conf===T[low[0]].conf);
        let pick=null, why=null;
        if(sameDiv || sameConf){
          const ord=_nflpoOrder(low, sameDiv?'div':'wc', ctx);
          pick=ord[ord.length-1].code; why=ord[0].step==='coin' ? 'coin' : (sameDiv?'divTie':'confTie');
        } else {
          for(const [name, fn] of [['h2h', ()=>low.length===2 ? ctx.steps.h2h(low) : ctx.steps.sweep(low)], ['common', ()=>ctx.steps.common(low, 4)], ['sov', ()=>ctx.steps.sov(low)]]){
            const v=fn(); if(!v) continue;
            const lo=Math.min(...low.map(c=>v[c])); const worst=low.filter(c=>eq(v[c], lo));
            if(worst.length===1){ pick=worst[0]; why=name; break; }
          }
          if(!pick){ pick=[...low].sort()[0]; why='coin'; }
        }
        grp=[pick]; step=why;
      } else grp=low;
    }
    const c=grp[0];
    const tied=left.filter(x=>x!==c && eq(pct(x), mn));
    out.push({code:c, step:tied.length ? step : null, over:tied});
    left.splice(left.indexOf(c), 1);
  }
  return out;
}
const NFLDO_STEP_LABEL = { sos:'weaker schedule', divTie:'loses the division tiebreak', confTie:'loses the conference tiebreak',
  h2h:'lost head-to-head', common:'worse record in common games', sov:'weaker strength of victory', coin:'coin toss (unbroken)' };

var _nfldoMemo={};
function nflDraftOrder(season){
  const s=String(season||'');
  const pic=(typeof nflPlayoffPicture==='function') ? nflPlayoffPicture(s) : null;
  const T=pic ? nflpoTeams(s) : null;
  if(!pic || !T) return null;
  const sig=`${s}:${pic.played}:${(typeof postseasonGames==='function') ? postseasonGames(s).filter(g=>g.played).length : 0}`;
  if(_nfldoMemo.sig===sig) return _nfldoMemo.order;
  const codes=Object.keys(T);
  const ctx={T, steps:_nflpoSteps(T), divRank:{}};
  const seedOf={};
  pic.conferences.forEach(cf=>cf.rows.forEach(r=>{ ctx.divRank[r.code]=r.divPos-1; if(r.seed) seedOf[r.code]=r.seed; }));
  const sos={}; codes.forEach(c=>{ sos[c]=_nfldoSos(c, s, T); });
  // The playoff clubs, worst record first, fill the rounds from the bottom: six wild-card
  // losers (never a top seed — it has the bye), four in the divisional round, two in the
  // conference title games, and the best two meet in the Super Bowl.
  const po=_nfldoOrder(codes.filter(c=>seedOf[c]), ctx, sos);
  const byes=po.filter(r=>seedOf[r.code]===1), rest=po.filter(r=>seedOf[r.code]!==1);
  const wc=rest.slice(0,6);
  const later=po.filter(r=>!wc.includes(r));
  void byes;
  let groups={ out:_nfldoOrder(codes.filter(c=>!seedOf[c]), ctx, sos), wc, div:later.slice(0,4), conf:later.slice(4,6), sb:later.slice(6) };
  // Once the playoffs have been played the rounds are no longer a guess: each club is slotted
  // by the round it really lost in (same ordering inside a round), the champion last.
  const lost=(typeof nflPostseasonLosers==='function') ? nflPostseasonLosers(s) : null;
  const real=!!(lost && [...lost.wc, ...lost.div, ...lost.conf, ...lost.sb].every(c=>T[c]));
  if(real){
    const inPo=new Set([...lost.wc, ...lost.div, ...lost.conf, ...lost.sb]);
    groups={ out:_nfldoOrder(codes.filter(c=>!inPo.has(c)), ctx, sos), wc:_nfldoOrder(lost.wc, ctx, sos), div:_nfldoOrder(lost.div, ctx, sos),
             conf:_nfldoOrder(lost.conf, ctx, sos), sb:lost.sb.map(c=>({code:c, step:null, over:[]})) };
  }
  const draftYear=String(Number(s)+1);
  const traded=NFL_DRAFT_TRADED_R1[draftYear]||{};
  const first=groups.out[0] ? T[groups.out[0].code] : null;
  const picks=[];
  NFLDO_GROUPS.forEach(([g])=>groups[g].forEach(r=>{
    const t=T[r.code];
    picks.push({pick:picks.length+1, group:g, code:r.code, owner:traded[r.code]||r.code, traded:!!traded[r.code],
      w:t.w, l:t.l, t:t.t, left:t.left, pct:_nflpoPct(t.w,t.l,t.t), sos:sos[r.code], seed:seedOf[r.code]||null,
      gb:first ? ((t.w-first.w)+(first.l-t.l))/2 : 0, streak:_nfldoStreak(t), step:r.step, over:r.over});
  }));
  const order={season:s, draftYear, picks, week:pic.week, done:pic.done, projectedPlayoffs:!real, tradedKnown:!!NFL_DRAFT_TRADED_R1[draftYear]};
  _nfldoMemo={sig, order};
  return order;
}

// ── Positional needs ─────────────────────────────────────────────────────────
// A club's three biggest needs, from what the app already tracks. Three ingredients a
// position group, each a league percentile (1 = the worst of the 32):
//   play        how the unit has played: the league ranks of the team tables that group
//               drives (EPA per pass for the quarterback, pressure rate for the edge, …),
//               trusted only as far as the table really isolates the group (`conf`)
//   committed   money under contract at the position for the draft year, against the league
//   expiring    the share of the room's money that comes off the books before the draft
// …then scaled by how much a first-round pick at the position is worth, and the quarterback
// gets the one rule everybody applies by eye: a club with a franchise contract, or a young
// starter who is playing well, is not in the market; a club with neither is at the front.
// This is OUR read of the numbers, not a scouting consensus — the page says so.
const NFLDN_POS = ['QB','RB','WR','TE','OL','IDL','EDGE','LB','CB','S'];
const NFLDN_LABEL = { QB:'QB', RB:'RB', WR:'WR', TE:'TE', OL:'OL', IDL:'DT', EDGE:'EDGE', LB:'LB', CB:'CB', S:'S' };
const NFLDN_CONTRACT_POS = { QB:'QB', RB:'RB', WR:'WR', TE:'TE', LT:'OL', LG:'OL', C:'OL', RG:'OL', RT:'OL', IDL:'IDL', EDGE:'EDGE', LB:'LB', CB:'CB', S:'S' };
// [table, column, weight, short label]
const NFLDN_PLAY = {
  QB:  {conf:.9,  m:[['offense','EPA/Pass',2,'EPA per pass'],['offense','Pass Success Rate',1,'pass success rate']]},
  RB:  {conf:.6,  m:[['offense','EPA/Rush',1,'EPA per rush'],['offensive_line_run','YAC/Rush',1,'yards after contact'],['offensive_line_run','Broken Tackle Rate',1,'broken tackles'],['offensive_line_run','ROE/Att',1,'rush yards over expected'],['offensive_line_run','Explosive Run Rate',1,'explosive runs']]},
  WR:  {conf:.6,  m:[['offense','EPA/Pass',1,'EPA per pass'],['offense','Explosive Play Rate',1,'explosive plays'],['tendencies','Drop Rate',1,'drop rate']]},
  TE:  {conf:.35, m:[['offense','EPA/Pass',1,'EPA per pass'],['offense','Down Conversion Rate',1,'down conversions']]},
  OL:  {conf:.9,  m:[['offensive_line_pass','Overall Score',2,'pass-block score'],['offensive_line_run','Overall Score',2,'run-block score'],['offensive_line_pass','Pressure Rate',1,'pressure allowed'],['offensive_line_run','Stuff Rate',1,'runs stuffed']]},
  IDL: {conf:.6,  m:[['defensive_line','Rush Stuff Rate',2,'run stuffs'],['defense','EPA/Rush Allowed',1,'EPA per rush allowed'],['defense','Rush Success Rate',1,'rush success allowed']]},
  EDGE:{conf:.8,  m:[['defensive_line','No Blitz Pressure Rate',2,'pressure without a blitz'],['defensive_line','Pressure Rate',1,'pressure rate'],['defensive_line','Sacks',1,'sacks']]},
  LB:  {conf:.5,  m:[['defense','Rush Success Rate',1,'rush success allowed'],['defense','EPA/Rush Allowed',1,'EPA per rush allowed'],['defensive_line','Missed Tackles',1,'missed tackles'],['defense','Down Conversion Rate',1,'conversions allowed']]},
  CB:  {conf:.7,  m:[['defense','EPA/Pass Allowed',2,'EPA per pass allowed'],['defense','Pass Success Rate',1,'pass success allowed']]},
  S:   {conf:.5,  m:[['defense','Explosive Play Rate',2,'explosive plays allowed'],['defense','EPA/Pass Allowed',1,'EPA per pass allowed']]},
};
const NFLDN_VALUE = { QB:1.25, EDGE:1.1, OL:1.1, CB:1.05, WR:1.05, IDL:1, S:.9, LB:.9, TE:.85, RB:.8 };
const NFLDN_QB_FRANCHISE_APY = 30e6, NFLDN_QB_R1_APY = 3.3e6;

function _nfldnMoney(v){ return v>=1e6 ? `$${(v/1e6).toFixed(v>=1e7?0:1)}M` : (v>0 ? `$${Math.round(v/1e3)}K` : '$0'); }
// Everybody's contract, by club and position group. Club = where Sleeper has him today.
function _nfldnRooms(draftYear){
  if(typeof CONTRACTS==='undefined' || !CONTRACTS || typeof sleeperPlayers==='undefined' || !sleeperPlayers) return null;
  const norm=(typeof ecrNormName==='function') ? ecrNormName : (x=>String(x||'').toLowerCase());
  const teamOf={};
  Object.keys(sleeperPlayers).forEach(id=>{ const p=sleeperPlayers[id]; if(p && p.team && p.name){ const k=norm(p.name); if(!teamOf[k] || p.active) teamOf[k]={team:String(p.team).toUpperCase(), exp:p.years_exp, name:p.name}; } });
  const rooms={}; let n=0;
  Object.keys(CONTRACTS).forEach(k=>{
    const c=CONTRACTS[k], g=c && NFLDN_CONTRACT_POS[c.pos], who=teamOf[k];
    if(!g || !who || !(c.apy>0)) return;
    const r=((rooms[who.team]=rooms[who.team]||{})[g]=rooms[who.team][g]||{now:0, next:0, players:[]});
    const stays=Number(c.fa)>Number(draftYear);          // `fa` = the year he reaches the market
    r.now+=c.apy; if(stays) r.next+=c.apy;
    r.players.push({name:who.name, apy:c.apy, stays, exp:who.exp, age:c.age, gtd:c.gtd, total:c.total});
    n++;
  });
  return n>200 ? rooms : null;
}
var _nfldnMemo={};
function nflDraftNeeds(season){
  const s=String(season||'');
  // contracts and rosters are today's, so needs are only shown for the season in progress
  const live=(typeof TC_SEASON!=='undefined' && TC_SEASON) ? String(TC_SEASON.year) : null;
  const S=(live===s && typeof NFLVERSE!=='undefined' && NFLVERSE && NFLVERSE[s] && NFLVERSE[s].team) || null;
  if(!S || !S.offense || !S.defense || !S.offense.teams) return null;
  const draftYear=String(Number(s)+1);
  const rooms=_nfldnRooms(draftYear); if(!rooms) return null;
  const codes=Object.keys(S.offense.teams||{}); if(codes.length<20) return null;
  if(_nfldnMemo.src===S && _nfldnMemo.rooms===CONTRACTS) return _nfldnMemo.needs;
  const N=codes.length;
  const rankPct=(tbl,col,c)=>{ const t=S[tbl] && S[tbl].teams && S[tbl].teams[c]; const r=t && t.ranks && t.ranks[col]; return (r>=1) ? (r-1)/Math.max(1,N-1) : null; };
  const nextRank={};      // position → {club: percentile of money committed, 1 = least}
  NFLDN_POS.forEach(g=>{
    const sorted=[...codes].sort((a,b)=>((rooms[a]&&rooms[a][g]&&rooms[a][g].next)||0)-((rooms[b]&&rooms[b][g]&&rooms[b][g].next)||0));
    nextRank[g]={}; sorted.forEach((c,i)=>{ nextRank[g][c]={pct:1-i/Math.max(1,N-1), rank:N-i}; });
  });
  const needs={};
  codes.forEach(c=>{
    const list=NFLDN_POS.map(g=>{
      const def=NFLDN_PLAY[g]; let sw=0, sv=0, worst=null;
      def.m.forEach(([tbl,col,w,label])=>{ const v=rankPct(tbl,col,c); if(v==null) return; sw+=w; sv+=w*v;
        const rk=S[tbl].teams[c].ranks[col]; if(!worst || rk>worst.rank) worst={rank:rk, label}; });
      const play=sw ? sv/sw : .5;
      const room=(rooms[c] && rooms[c][g]) || {now:0, next:0, players:[]};
      const commit=nextRank[g][c].pct;
      const expiring=room.now>0 ? (room.now-room.next)/room.now : 1;
      const wP=.6*def.conf, wC=.3, wE=.1;
      let score=(wP*play + wC*commit + wE*expiring)/(wP+wC+wE);
      const why=[];
      if(worst && play>=.5) why.push(`${ordinal(worst.rank)} in ${worst.label}`);
      let franchise=null;
      if(g==='QB'){
        const kept=room.players.filter(p=>p.stays).sort((a,b)=>b.apy-a.apy)[0];
        const epaRank=(S.offense.teams[c].ranks||{})['EPA/Pass'];
        // A first-round pick still on his rookie deal is the plan whatever he is paid: the
        // contract gives it away (fully guaranteed, and above the second-round scale).
        const r1=room.players.filter(p=>p.stays && p.exp!=null && p.exp<=4 && p.apy>=NFLDN_QB_R1_APY && p.total>0 && p.gtd/p.total>=.95).sort((a,b)=>b.apy-a.apy)[0];
        if(kept && kept.apy>=NFLDN_QB_FRANCHISE_APY) franchise=`${kept.name} is paid as the franchise (${_nfldnMoney(kept.apy)} a year)`;
        else if(r1 && !(r1.exp>=3 && epaRank>=25)) franchise=`${r1.name} is a first-round pick on his rookie deal`;
        else if(kept && epaRank && epaRank<=10) franchise=`${kept.name} has the passing game ${ordinal(epaRank)}`;
        if(franchise) score*=.3;
        else { score=Math.min(1, score+(play>.5 ? .2 : .08)); why.push(kept ? `${kept.name} at ${_nfldnMoney(kept.apy)} a year is not franchise money` : `no quarterback signed for ${draftYear}`); }
      } else {
        if(commit>=.66) why.push(room.next>0 ? `${_nfldnMoney(room.next)} committed for ${draftYear} (${ordinal(nextRank[g][c].rank)})` : `nobody signed for ${draftYear}`);
        else if(expiring>=.45 && room.now>0) why.push(`${Math.round(expiring*100)}% of the room's money expires`);
      }
      if(!why.length && worst) why.push(`${ordinal(worst.rank)} in ${worst.label}`);
      return {pos:g, label:NFLDN_LABEL[g], score:score*NFLDN_VALUE[g], play, commit, expiring, next:room.next, why, franchise};
    }).sort((a,b)=>b.score-a.score);
    needs[c]=list;
  });
  _nfldnMemo={src:S, rooms:CONTRACTS, needs};
  return needs;
}

// ── View ─────────────────────────────────────────────────────────────────────
function _nfldoPct(v){ return (Math.round(v*1000)/1000).toFixed(3).replace(/^0/,''); }
function _nfldoLogo(code, cls){ return (typeof NFL_LOGO==='function') ? `<img class="${cls||'do-logo'}" src="${NFL_LOGO(code)}" alt="" loading="lazy" onerror="this.style.display='none'">` : ''; }
function renderNflDraftOrder(season){
  const s=String(season||'');
  // A draft that has been held is a list of picks, not a projection (below: nflDraftResults).
  const dy=String(Number(s)+1);
  const held=(typeof nflDraftResults==='function') ? nflDraftResults(dy) : null;
  if(held && !_nfldrProjected) return renderNflDraftResults(dy);
  if(!held && !DRAFTS && !_draftsTried){
    const p=ensureDraftResults();
    const again=()=>{ if(typeof _sosChartTab!=='undefined' && _sosChartTab==='draft' && typeof renderSharpLeague==='function') renderSharpLeague(); };
    // Only a draft that should already have happened is worth waiting for; this season's
    // order is drawn at once and simply redrawn if the file turns out to hold the picks.
    if(nflDraftIsPast(dy)){ p.then(again); return `<div class="card po-empty">Loading the ${escHtml(dy)} draft…</div>`; }
    p.then(ok=>{ if(ok && nflDraftResults(dy)) again(); });
  }
  const real=!!held;
  const order=nflDraftOrder(s);
  if(!order){
    if(typeof ensureWeeklyOppSchedule==='function'){
      const p=ensureWeeklyOppSchedule(s);
      if(p && p.then) p.then(ok=>{ if(ok && typeof _sosChartTab!=='undefined' && _sosChartTab==='draft' && typeof renderSharpLeague==='function') renderSharpLeague(); });
    }
    return `<div class="card po-empty">Loading the ${escHtml(s)} schedule…</div>`;
  }
  if(!order.picks.some(p=>p.w+p.l+p.t>0)) return `<div class="card po-empty">The ${escHtml(order.draftYear)} draft order starts once ${escHtml(s)} games are in the books.</div>`;
  const needs=nflDraftNeeds(s);
  const name=(c)=>(typeof teamDisplayName==='function') ? teamDisplayName(c) : c;
  const rows=[]; let lastGroup=null;
  order.picks.forEach(p=>{
    if(p.group!==lastGroup){
      lastGroup=p.group;
      if(p.group!=='out') rows.push(`<tr class="do-sep"><td colspan="${needs?8:7}">${escHtml(NFLDO_GROUPS.find(g=>g[0]===p.group)[1])}${order.projectedPlayoffs?' <span>projected by record</span>':''}</td></tr>`);
    }
    const st=p.streak ? `${p.streak.res==='W'?'Won':p.streak.res==='L'?'Lost':'Tied'} ${p.streak.n}` : '—';
    const stCls=p.streak && p.streak.n>=3 ? (p.streak.res==='W'?' do-hot':p.streak.res==='L'?' do-cold':'') : '';
    const why=p.step ? `Ahead of ${p.over.join(', ')} on: ${NFLDO_STEP_LABEL[p.step]||p.step}` : '';
    const own=p.traded ? `<span class="do-own" title="${escAttr(name(p.owner))} own this pick"><span class="do-arrow">→</span>${_nfldoLogo(p.owner,'do-logo do-logo-sm')}<b>${escHtml(p.owner)}</b></span>` : '';
    const nd=needs && needs[p.owner];
    const needCell=needs ? `<td class="do-needs">${nd ? nd.slice(0,3).map((x,i)=>`<span class="do-need${i===0?' do-need-1':''}" role="button" tabindex="0" data-est="${escAttr(`${name(p.owner)} — ${x.label}: ${x.why.join(' · ')||'the weakest mix of play and money on the roster'}`)}" onclick="nflDraftNeedPop(event)">${escHtml(x.label)}</span>`).join('') : '<span class="do-muted">—</span>'}</td>` : '';
    rows.push(`<tr class="${p.traded?'do-traded':''}">
      <td class="do-pick">${p.pick}</td>
      <td class="do-team" title="${escAttr(why)}"><span class="do-team-in" onclick="advGotoTeam('${p.code}')">${_nfldoLogo(p.code)}<span class="do-name"><span class="do-name-full">${escHtml(name(p.code))}</span><span class="do-name-code">${escHtml(p.code)}</span></span></span>${own}${(p.step && p.step!=='sos')?`<span class="do-tb" title="${escAttr(why)}">${p.step==='coin'?'coin toss':'tiebreak'}</span>`:''}</td>
      <td class="do-num">${_nflpoRecTxt(p)}</td><td class="do-num do-shade do-wide">${_nfldoPct(p.pct)}</td>
      <td class="do-num do-wide">${p.pick===1?'—':p.gb.toFixed(1)}</td><td class="do-num do-shade">${_nfldoPct(p.sos)}</td>
      <td class="do-streak do-wide${stCls}">${st}</td>${needCell}</tr>`);
  });
  const head=`<div class="po-head"><b>${escHtml(order.draftYear)} NFL draft order</b><span>${order.done?(order.projectedPlayoffs?'from the final regular-season standings':'from the final standings and the playoff results'):`if the season ended today · through week ${order.week}`} · first round${real?' · before trades':''}</span></div>${real?`<button class="btn-ghost pb-more dr-flip" onclick="nflDraftShowProjected(false)">← The ${escHtml(order.draftYear)} draft as it happened</button>`:''}`;
  const note=`<div class="la-note la-note-min">Picks 1–18 are the clubs out of the playoffs, worst record first; ties go to the weaker strength of schedule (SOS: the combined record of all 17 opponents), then the division or conference tiebreak (marked on the row). Playoff clubs follow by the round they ${order.projectedPlayoffs?'lose':'lost'} in${order.projectedPlayoffs?'; until those games are played they are slotted by record, the worst going out first':', as the playoffs were played'}.${order.tradedKnown?' Traded first-round picks (→) are kept by hand, last checked December 2026 — a recent trade may be missing.':' Traded picks are not shown for this draft.'}${needs?` <b>Needs</b> are TripleCrown's own read, for the club that owns the pick: how each position group has played (our advanced tables), the money committed there for ${escHtml(order.draftYear)}, and what is expiring. Tap a need for the reason.`:''}</div>`;
  // The prospect board has its own tab; from here it is one tap.
  const board=(typeof renderProspectPage==='function') ? `<button class="btn-ghost pb-more pb-jump" onclick="advTab('prospects')">${escHtml(order.draftYear)} prospect board →</button>` : '';
  return `${head}<div class="card sr-table-wrap do-wrap" style="padding:0;overflow-x:auto">
    <table class="sr-league-table do-table"><thead><tr><th>PICK</th><th class="do-th-team">TEAM</th><th>RECORD</th><th class="do-wide">WIN%</th><th class="do-wide">GB</th><th>SOS</th><th class="do-th-l do-wide">STREAK</th>${needs?'<th class="do-th-l">TOP NEEDS</th>':''}</tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>${note}${board}`;
}
// ── The draft as it happened ─────────────────────────────────────────────────
// tools/refresh_draft_picks.py writes every draft that has been held (nflverse's draft_picks:
// all seven rounds, the club that MADE each pick — trades already applied — and the player)
// to its own small sidecar. For a season whose draft is in that file the page shows the picks
// instead of the projection; the projection stays one tap away, because "what the standings
// said" against "what the clubs did" is the interesting comparison.
const _DRAFTS_URL = 'seeds/triplecrown_seed.drafts.json';
var DRAFTS = (typeof SEED_DRAFTS!=='undefined' && SEED_DRAFTS && SEED_DRAFTS.drafts) ? SEED_DRAFTS : null;
var _draftsPromise = null, _draftsTried = false;
var _nfldrRound = 1, _nfldrTeam = '', _nfldrProjected = false;
function ensureDraftResults(){
  if(DRAFTS) return Promise.resolve(true);
  if(_draftsPromise) return _draftsPromise;
  _draftsPromise=(async()=>{
    try{
      const raw=(typeof fetchSeedJson==='function') ? await fetchSeedJson(_DRAFTS_URL) : null;
      if(raw && raw.drafts && Object.keys(raw.drafts).length){ DRAFTS=raw; return true; }
    }catch(e){}
    return false;
  })().then(ok=>{ _draftsTried=true; return ok; });
  return _draftsPromise;
}
// Has this draft been held? The seed's own season is the clock: its draft and every one
// before it are history.
function nflDraftIsPast(draftYear){
  const now=(typeof TC_SEASON!=='undefined' && TC_SEASON && Number(TC_SEASON.year)) || (typeof SEED_SEASON!=='undefined' ? Number(SEED_SEASON) : 0);
  return !!now && Number(draftYear)<=now;
}
// → {year, picks:[{round, pick, team, name, pos, college, gsis}], rounds:[1…7]} or null
var _nfldrMemo={};
function nflDraftResults(draftYear){
  const y=String(draftYear||'');
  const rows=DRAFTS && DRAFTS.drafts && DRAFTS.drafts[y];
  if(!Array.isArray(rows) || !rows.length) return null;
  if(_nfldrMemo.src===DRAFTS && _nfldrMemo[y]) return _nfldrMemo[y];
  const picks=rows.map(r=>({round:Number(r[0]), pick:Number(r[1]), team:String(r[2]||''), name:String(r[3]||''), pos:String(r[4]||''), college:String(r[5]||''), gsis:String(r[6]||'')}));
  const inRound={};
  picks.forEach(p=>{ inRound[p.round]=(inRound[p.round]||0)+1; p.slot=inRound[p.round]; });
  const out={year:y, picks, rounds:Object.keys(inRound).map(Number).sort((a,b)=>a-b)};
  if(_nfldrMemo.src!==DRAFTS) _nfldrMemo={src:DRAFTS};
  _nfldrMemo[y]=out;
  return out;
}
// The drafts as named fields — the shape the MCP serves (tools/mcp_worker/bake_seed.js) and
// Ask TripleCrown reads: {"2026": [{round, pick, team, name, pos, college, gsis}, …]}.
function nflDraftsReadable(){
  if(!DRAFTS || !DRAFTS.drafts) return null;
  const out={};
  Object.keys(DRAFTS.drafts).forEach(y=>{ const d=nflDraftResults(y); if(d) out[y]=d.picks.map(p=>({round:p.round, pick:p.pick, team:p.team, name:p.name, pos:p.pos, college:p.college, gsis:p.gsis})); });
  return out;
}
function nflDraftRound(r){ _nfldrRound=(r==='all') ? 'all' : (Number(r)||1); _nfldrTeam=''; _nfldrRepaint(); }
function nflDraftTeam(t){ _nfldrTeam=String(t||'').toUpperCase(); if(_nfldrTeam) _nfldrRound='all'; else if(_nfldrRound==='all') _nfldrRound=1; _nfldrRepaint(); }
function nflDraftShowProjected(on){ _nfldrProjected=!!on; _nfldrRepaint(); }
function _nfldrRepaint(){ if(typeof renderSharpLeague==='function') renderSharpLeague(); }
// A drafted player's card: his nflverse id finds him in the player map whatever his position;
// the name is the fallback for the few the map does not carry an id for.
function nflDraftOpenPick(draftYear, pick){
  const d=nflDraftResults(draftYear); const p=d && d.picks.find(x=>x.pick===Number(pick));
  if(!p || typeof openPlayerCard!=='function') return;
  if(typeof sleeperPlayers!=='undefined' && !sleeperPlayers && typeof loadSleeperPlayers==='function'){
    loadSleeperPlayers(true).then(()=>nflDraftOpenPick(draftYear, pick)).catch(()=>{ if(typeof toast==='function') toast('Player data still loading — try again in a moment','err'); });
    return;
  }
  const pid=(p.gsis && typeof laPidFromGsis==='function') ? laPidFromGsis(p.gsis) : null;
  const sp=pid && sleeperPlayers ? sleeperPlayers[pid] : null;
  if(sp) openPlayerCard(pid, sp.pos, sp.team||p.team);
  else openPlayerCard(p.name, p.pos, p.team);
}
function renderNflDraftResults(draftYear){
  const d=nflDraftResults(draftYear);
  if(!d) return '';
  const y=d.year;
  const name=(c)=>(typeof teamDisplayName==='function') ? teamDisplayName(c) : c;
  const team=_nfldrTeam && d.picks.some(p=>p.team===_nfldrTeam) ? _nfldrTeam : '';
  const round=team ? 'all' : (_nfldrRound==='all' || d.rounds.includes(_nfldrRound) ? _nfldrRound : d.rounds[0]);
  const shown=d.picks.filter(p=>(round==='all' || p.round===round) && (!team || p.team===team));
  const chips=d.rounds.map(r=>`<button class="sr-cat pb-chip ${round===r?'active':''}" onclick="nflDraftRound(${r})">Round ${r}</button>`).join('')
    +`<button class="sr-cat pb-chip ${round==='all' && !team?'active':''}" onclick="nflDraftRound('all')">All ${d.picks.length}</button>`;
  const teams=[...new Set(d.picks.map(p=>p.team))].sort((a,b)=>name(a).localeCompare(name(b)));
  const sel=`<select class="dr-team" onchange="nflDraftTeam(this.value)" aria-label="Show one club's draft class"><option value="">Every club</option>${teams.map(c=>`<option value="${escAttr(c)}"${team===c?' selected':''}>${escHtml(name(c))}</option>`).join('')}</select>`;
  const rows=[]; let lastRound=null;
  shown.forEach(p=>{
    if(round==='all' && p.round!==lastRound){ lastRound=p.round; rows.push(`<tr class="do-sep"><td colspan="5">Round ${p.round}</td></tr>`); }
    rows.push(`<tr>
      <td class="do-pick">${p.pick}<span class="dr-slot">${p.round}.${String(p.slot).padStart(2,'0')}</span></td>
      <td class="do-team dr-club"><span class="do-team-in" onclick="advGotoTeam('${escAttr(p.team)}')">${_nfldoLogo(p.team)}<span class="do-name"><span class="do-name-full">${escHtml(name(p.team))}</span><span class="do-name-code">${escHtml(p.team)}</span></span></span></td>
      <td class="dr-player"><a class="dr-open" role="button" tabindex="0" onclick="nflDraftOpenPick('${escAttr(y)}',${p.pick})" title="Open ${escAttr(p.name)}'s player card">${escHtml(p.name)}</a></td>
      <td class="dr-pos">${escHtml(p.pos)}</td><td class="dr-college">${escHtml(p.college)}</td></tr>`);
  });
  const sub=team ? `${name(team)} · ${shown.length} pick${shown.length===1?'':'s'}` : round==='all' ? `all ${d.rounds.length} rounds` : `round ${round} · ${shown.length} picks`;
  const head=`<div class="po-head"><b>${escHtml(y)} NFL Draft</b><span>the picks as they were made · ${escHtml(sub)}</span></div>`;
  const note=`<div class="la-note la-note-min">The ${escHtml(y)} draft as it happened: each pick is shown with the club that made it, so traded picks sit with their new owner. Tap a player for his card, a club for its page, or choose a club to see its whole class. Picks are from nflverse's draft records.</div>`;
  const flip=`<button class="btn-ghost pb-more dr-flip" onclick="nflDraftShowProjected(true)">The first-round order the ${escHtml(String(Number(y)-1))} standings set, before trades →</button>`;
  return `${head}<div class="dr-bar"><div class="pb-chips">${chips}</div>${sel}</div><div class="card sr-table-wrap do-wrap" style="padding:0;overflow-x:auto">
    <table class="sr-league-table do-table dr-table"><thead><tr><th>PICK</th><th class="do-th-team">TEAM</th><th class="do-th-l">PLAYER</th><th>POS</th><th class="do-th-l">COLLEGE</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>${note}${flip}`;
}

function nflDraftNeedPop(ev){
  const el=ev && (ev.currentTarget||ev.target); if(!el || typeof tcPopShow!=='function') return;
  const txt=(el.getAttribute && el.getAttribute('data-est'))||'';
  const i=txt.indexOf(': ');
  const lab=(el.textContent||'').trim();
  const fits=(typeof prospectsForNeed==='function') ? prospectsForNeed(lab, 3) : [];
  const fitHtml=fits.length ? `<div class="pb-fits"><b>Top of the board at ${escHtml(lab)}:</b> ${fits.map(p=>`<a class="pb-fit" onclick="openProspectCard('${escAttr(p.id)}')">${escHtml(p.name)}</a> <span>(${escHtml(p.college||'')}, #${p.rank})</span>`).join(' · ')}</div>` : '';
  tcPopShow(ev, 'need:'+txt.slice(0,40), i>0 ? txt.slice(0,i) : 'Team need',
    `${escHtml(i>0 ? txt.slice(i+2) : txt)}${fitHtml}<div class="tc-est-foot">TripleCrown's own projection from this season's play and next year's contracts, not a scouting consensus.</div>`);
}

// ── The prospect board ───────────────────────────────────────────────────────
// Who there is to pick: the draft class's QB / RB / WR / TE ranked on this college season's
// production (src/cfb/prospects.py — the same play-by-play tables the rookie cards use, each
// number a percentile against the final college seasons of players who reached the NFL,
// scaled for the level of competition). A production board, not a scouting one, and it has
// no linemen or defenders: college play-by-play does not attribute a snap to them.
const _PROSPECTS_URL = 'seeds/triplecrown_seed.prospects.json';
var PROSPECTS = (typeof SEED_PROSPECTS!=='undefined' && SEED_PROSPECTS && SEED_PROSPECTS.players) ? SEED_PROSPECTS : null;
var _prospectsPromise = null, _prospectsTried = false;
var _pbPos = 'ALL', _pbAll = false;
function ensureProspectBoard(){
  if(PROSPECTS) return Promise.resolve(true);
  if(_prospectsPromise) return _prospectsPromise;
  _prospectsPromise=(async()=>{
    try{
      const raw=(typeof fetchSeedJson==='function') ? await fetchSeedJson(_PROSPECTS_URL) : null;
      if(raw && Array.isArray(raw.players) && raw.players.length){ PROSPECTS=raw; return true; }
    }catch(e){}
    return false;
  })().then(ok=>{ _prospectsTried=true; return ok; });
  return _prospectsPromise;
}
const PB_STATS = {
  QB:[['comp_pct','CMP%',1],['pass_yds','YDS',0],['pass_td','TD',0],['int','INT',0],['ypa','Y/A',1],['epa_play','EPA/PLAY',2],['rush_yds','RUSH',0]],
  RB:[['rushes','ATT',0],['rush_yds','YDS',0],['rush_td','TD',0],['ypc','Y/C',1],['rec','REC',0],['expl_rate','EXPL%',1],['dominator','DOM%',1]],
  WR:[['rec','REC',0],['rec_yds','YDS',0],['rec_td','TD',0],['ypr','Y/R',1],['tgt_share','TGT%',1],['yptpa','Y/TM ATT',2],['dominator','DOM%',1]],
};
PB_STATS.TE=PB_STATS.WR;
const PB_YEAR = {1:'Fr', 2:'So', 3:'Jr', 4:'Sr', 5:'Sr+', 6:'Sr+'};
// Two boards on one card: ESPN's ranking (every position, when published) and our production
// score (QB/RB/WR/TE). The scouting board leads when it exists; each row shows the other's view.
var _pbView = null;      // 'scout' | 'prod' — null = scout when there is one
const PB_SCOUT_POS = ['ALL','QB','RB','WR','TE','OL','DT','EDGE','LB','CB','S'];
const PB_PROD_POS = ['ALL','QB','RB','WR','TE'];
const PB_OL = ['OT','OG','C','G','T','OL'];
function _pbHasScout(){ return !!(PROSPECTS && PROSPECTS.scout && (PROSPECTS.scout.players||[]).length); }
function _pbViewNow(){ return (_pbView==='prod' || !_pbHasScout()) ? 'prod' : 'scout'; }
function _pbPosMatch(p, pos){ return pos==='ALL' || p.pos===pos || (pos==='OL' && PB_OL.includes(p.pos)) || (pos==='S' && (p.pos==='FS'||p.pos==='SS')) || (pos==='LB' && (p.pos==='ILB'||p.pos==='OLB')); }
function prospectBoardView(v){ _pbView=(v==='prod') ? 'prod' : 'scout'; if(!(_pbViewNow()==='scout' ? PB_SCOUT_POS : PB_PROD_POS).includes(_pbPos)) _pbPos='ALL'; _pbAll=false; _pbRepaint(); }
function prospectBoardPos(p){ _pbPos=(_pbViewNow()==='scout' ? PB_SCOUT_POS : PB_PROD_POS).includes(p) ? p : 'ALL'; _pbAll=false; _pbRepaint(); }
function prospectBoardMore(){ _pbAll=!_pbAll; _pbRepaint(); }
function _pbRepaint(){
  const el=(typeof document!=='undefined') ? document.getElementById('pbBoard') : null;
  if(el && PROSPECTS) el.outerHTML=renderProspectBoard(String(PROSPECTS.class));
  else if(typeof renderSharpLeague==='function') renderSharpLeague();
}
// The best prospects on the scouting board at a need's position (for the need popover).
function prospectsForNeed(label, n){
  if(!_pbHasScout()) return [];
  return PROSPECTS.scout.players.filter(p=>_pbPosMatch(p, label)).slice(0, n||3);
}
function _pbHt(inches){ return inches ? `${Math.floor(inches/12)}'${inches%12}"` : ''; }
function _pbScoreCls(v){ return v>=80 ? 'sr-good' : v>=65 ? 'sr-okhi' : v>=50 ? 'sr-oklo' : 'sr-bad'; }
function renderProspectBoard(draftYear){
  if(!PROSPECTS){
    if(_prospectsTried) return '';
    ensureProspectBoard().then(ok=>{ if(ok && typeof _sosChartTab!=='undefined' && _sosChartTab==='prospects' && typeof renderSharpLeague==='function') renderSharpLeague(); });
    return `<div class="card po-empty pb-wait" id="pbBoard">Loading the prospect board…</div>`;
  }
  const B=PROSPECTS;
  if(String(B.class)!==String(draftYear)) return '';          // a board for another draft is not this page's
  const view=_pbViewNow();
  const toggle=_pbHasScout() ? `<div class="sr-league-tabs pb-views"><button class="sr-tab ${view==='scout'?'active':''}" onclick="prospectBoardView('scout')">${escHtml(B.scout.source)} ranking</button><button class="sr-tab ${view==='prod'?'active':''}" onclick="prospectBoardView('prod')">Production score</button></div>` : '';
  if(view==='scout') return _pbScoutHTML(B, toggle);
  const pos=_pbPos;
  const list=B.players.filter(p=>pos==='ALL' || p.pos===pos);
  const cap=_pbAll ? list.length : Math.min(list.length, 25);
  const cols=pos==='ALL' ? null : PB_STATS[pos];
  const fmt=(v,d)=>v==null ? '—' : (d===0 ? Math.round(v).toLocaleString() : Number(v).toFixed(d));
  const chips=['ALL','QB','RB','WR','TE'].map(k=>`<button class="sr-cat pb-chip ${pos===k?'active':''}" onclick="prospectBoardPos('${k}')">${k}</button>`).join('');
  const rows=list.slice(0,cap).map((p,i)=>{
    const top=Object.keys(p.pct||{}).sort((a,b)=>p.pct[b]-p.pct[a])[0];
    const tip=[`${p.name} · ${p.college}${p.conf?` (${p.conf})`:''}`, `${p.games||'?'} games`,
      Object.keys(p.pct||{}).map(k=>`${(typeof CFB!=='undefined' && CFB && CFB.labels && CFB.labels[k])||k}: ${Math.round(p.pct[k])}th pct`).join(' · '),
      p.level==='FCS' ? 'Below FBS: the score is scaled down for the level of competition' : (p.sched!=null ? `Schedule: ${ordinal(Math.max(1,p.sched))} percentile of FBS slates on this board` : '')].filter(Boolean).join('\n');
    const stats=cols ? cols.map(([k,,d])=>`<td class="do-num">${fmt((p.stats||{})[k], d)}</td>`).join('')
      : `<td class="pb-best">${top ? `${escHtml((typeof CFB!=='undefined' && CFB && CFB.labels && CFB.labels[top])||top)} <b>${Math.round(p.pct[top])}</b>` : ''}</td>`;
    return `<tr class="pb-row" title="${escAttr(tip)}" onclick="openProspectCard('${escAttr(p.id)}')">
      <td class="do-pick">${pos==='ALL' ? p.rank : p.pos_rank}</td>
      <td class="pb-name">${_pbShot(p.id)}<b>${escHtml(p.name)}</b><span class="pb-sub">${escHtml(p.college||'')}${p.level==='FCS'?' · FCS':''}${p.scout_rank?` · <span class="pb-scout">${escHtml((B.scout&&B.scout.source)||'')} #${p.scout_rank}</span>`:''}</span></td>
      <td class="do-num"><span class="pb-pos pb-pos-${p.pos}">${p.pos}</span></td>
      <td class="do-num do-wide">${PB_YEAR[p.year]||'—'}</td><td class="do-num do-wide">${_pbHt(p.ht)}${p.wt?` · ${p.wt}`:''}</td>
      ${stats}<td class="do-num"><span class="sr-badge ${_pbScoreCls(p.score)}">${Math.round(p.score)}</span></td></tr>`;
  }).join('');
  const statTh=cols ? cols.map(([,l])=>`<th>${l}</th>`).join('') : '<th class="do-th-l">BEST TRAIT (PCT)</th>';
  const more=list.length>25 ? `<button class="btn-ghost pb-more" onclick="prospectBoardMore()">${_pbAll?'Show the top 25':`Show all ${list.length}`}</button>` : '';
  return `<div id="pbBoard" class="pb-board">
    <div class="po-head pb-head"><b>${escHtml(String(B.class))} prospect board</b><span>QB · RB · WR · TE on ${escHtml(String(B.season))} college production${B.through_week?` · through week ${B.through_week}`:''}</span></div>
    ${toggle}<div class="pb-chips">${chips}</div>
    <div class="card sr-table-wrap do-wrap" style="padding:0;overflow-x:auto">
    <table class="sr-league-table do-table pb-table"><thead><tr><th>${pos==='ALL'?'RK':'POS RK'}</th><th class="do-th-team">PLAYER</th><th>POS</th><th class="do-wide">YR</th><th class="do-wide">HT · WT</th>${statTh}<th>SCORE</th></tr></thead>
    <tbody>${rows}</tbody></table></div>${more}
    <div class="la-note la-note-min">A <b>production</b> board, built by TripleCrown from this season's college play-by-play: each player's numbers are percentiles against the final college seasons of players who reached the NFL, weighted toward efficiency, then scaled for the level of competition (power conference, rest of FBS, FCS). It does not know size-speed testing, film or scouting grades, so it will miss players the league loves for traits. Draft-eligible players only (three years out of high school), with a starter's workload. Offensive linemen and defenders are not here: college play-by-play does not credit a snap to them. Rebuilt weekly${B.built?`, last on ${escHtml(B.built)}`:''}. Hover a row for every percentile.</div>
  </div>`;
}

// The Prospects tab: the board for the draft that follows `season`.
function renderProspectPage(season){
  const dy=String(Number(season)+1);
  const html=renderProspectBoard(dy);
  if(html) return html;
  // A class that has been drafted is no longer a board of prospects: point at the picks.
  const held=(typeof nflDraftResults==='function' && nflDraftResults(dy)) || (typeof nflDraftIsPast==='function' && nflDraftIsPast(dy));
  return `<div class="card po-empty">${held?`The ${escHtml(dy)} class has been drafted.`:`No prospect board for the ${escHtml(dy)} draft.`} The board follows the coming draft class; switch to the current season to see it.${held?`<div><button class="btn-ghost pb-more pb-jump" onclick="advTab('draft')">See the ${escHtml(dy)} draft, pick by pick →</button></div>`:''}</div>`;
}

function _pbScoutHTML(B, toggle){
  const pos=_pbPos, src=B.scout.source;
  const list=B.scout.players.filter(p=>_pbPosMatch(p, pos));
  const cap=_pbAll ? list.length : Math.min(list.length, 32);
  const chips=PB_SCOUT_POS.map(k=>`<button class="sr-cat pb-chip ${pos===k?'active':''}" onclick="prospectBoardPos('${k}')">${k}</button>`).join('');
  const graded=B.scout.players.some(p=>p.grade!=null);
  const rows=list.slice(0,cap).map(p=>`<tr class="pb-row" onclick="openProspectCard('${escAttr(p.id)}')">
      <td class="do-pick">${p.rank}</td>
      <td class="pb-name">${_pbShot(p.id)}<b>${escHtml(p.name)}</b><span class="pb-sub">${escHtml(p.college||'')}</span></td>
      <td class="do-num"><span class="pb-pos pb-pos-${escAttr(p.pos||'')}">${escHtml(p.pos||'')}</span>${p.pos_rank?`<span class="pb-posrk">${p.pos_rank}</span>`:''}</td>
      <td class="do-num do-wide">${_pbHt(p.ht)}${p.wt?` · ${p.wt}`:''}</td>
      ${graded?`<td class="do-num">${p.grade!=null?`<b>${p.grade}</b>`:'<span class="do-muted">—</span>'}</td>`:''}
      <td class="do-num">${p.score!=null ? `<span class="sr-badge ${_pbScoreCls(p.score)}" title="TripleCrown production score — ${ordinal(p.prod_rank)} at ${escAttr(p.pos)} on our board">${Math.round(p.score)}</span>` : `<span class="do-muted" title="${escAttr(!PB_PROD_POS.includes(p.pos) ? 'Production scores cover QB, RB, WR and TE' : p.low ? `${p.low.n} ${PB_VOL[p.low.key]||p.low.key} this season; ${p.low.floor} needed to rank` : `No ${B.season} snaps on record`)}">—</span>`}</td></tr>`).join('');
  const more=list.length>32 ? `<button class="btn-ghost pb-more" onclick="prospectBoardMore()">${_pbAll?'Show the top 32':`Show all ${list.length}`}</button>` : '';
  return `<div id="pbBoard" class="pb-board">
    <div class="po-head pb-head"><b>${escHtml(String(B.class))} prospect board</b><span>${escHtml(src)}'s top ${B.scout.players.length}, every position${B.built?` · updated ${escHtml(B.built)}`:''}</span></div>
    ${toggle}<div class="pb-chips">${chips}</div>
    <div class="card sr-table-wrap do-wrap" style="padding:0;overflow-x:auto">
    <table class="sr-league-table do-table pb-table"><thead><tr><th>RK</th><th class="do-th-team">PLAYER</th><th>POS · RK</th><th class="do-wide">HT · WT</th>${graded?`<th title="${escAttr(src)}'s scouting grade">GRADE</th>`:''}<th>TC SCORE</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="6" class="do-muted" style="text-align:center;padding:16px">Nobody at this position in the top ${B.scout.players.length} yet.</td></tr>`}</tbody></table></div>${more}
    <div class="la-note la-note-min">The ranking, position rank and measurements are <b>${escHtml(src)}'s</b> board for the ${escHtml(String(B.class))} draft, re-read weekly. <b>TC score</b> is TripleCrown's own production score for the same player (QB, RB, WR and TE only — see the Production score tab for how it is built); a dash means a position we cannot score from college play-by-play, or a season short of a starter's workload.</div>
  </div>`;
}

// ── Prospect player cards ────────────────────────────────────────────────────
// Every row on either board opens the same player card the rest of the app uses. A prospect
// is not in Sleeper's player map, so he is added to it under `cfb<ESPN college id>` — a
// prefix no Sleeper id can collide with — the first time his card is asked for. From there
// the ordinary card does the work: ESPN's college headshot and game logs (the id is ESPN's
// own), and the College panel off the profile prospectProfile() builds in the seed's shape.
const PB_VOL = {dropbacks:'dropbacks', rushes:'carries', tgt:'targets'};
const PB_DEF_POS = ['EDGE','DE','DT','NT','DL','LB','OLB','ILB','CB','S','FS','SS','DB'];
function prospectPid(id){ return 'cfb'+String(id); }
function prospectIdOf(pid){ const m=/^cfb(\d+)$/.exec(String(pid==null?'':pid)); return m ? m[1] : null; }
function isProspectPid(pid){ return !!prospectIdOf(pid); }
function _pbShot(id){ return `<img class="pb-shot" src="${ESPN_HEADSHOT('college-football', id)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`; }
// {prod, scout}: his row on the production board and on the scouting board (either may be absent).
function prospectRec(idOrPid){
  if(!PROSPECTS) return null;
  const id=prospectIdOf(idOrPid) || String(idOrPid);
  if(!PROSPECTS._byId){
    const m={};
    (PROSPECTS.players||[]).forEach(p=>{ (m[String(p.id)]=m[String(p.id)]||{}).prod=p; });
    ((PROSPECTS.scout&&PROSPECTS.scout.players)||[]).forEach(p=>{ (m[String(p.id)]=m[String(p.id)]||{}).scout=p; });
    Object.defineProperty(PROSPECTS, '_byId', {value:m, enumerable:false});
  }
  return PROSPECTS._byId[id] || null;
}
// Make sure the card machinery can find him. Returns his pid, or '' when he is on no board.
function prospectEnsure(idOrPid){
  const r=prospectRec(idOrPid); if(!r) return '';
  const a=r.scout||{}, b=r.prod||{};
  const id=String(a.id||b.id), pid=prospectPid(id);
  if(!/^\d+$/.test(id)) return '';
  if(typeof sleeperPlayers==='undefined' || !sleeperPlayers) return '';
  if(!sleeperPlayers[pid]) sleeperPlayers[pid]={ player_id:pid, name:a.name||b.name, pos:a.pos||b.pos, team:'',
    height:(a.ht||b.ht)||null, weight:(a.wt||b.wt)||null, college:a.college||b.college||'', age:null,
    prospect:true, cfb_id:id, draft_class:PROSPECTS.class, class_year:PB_YEAR[b.year||a.year]||'' };
  return pid;
}
function openProspectCard(id){
  const pid=prospectEnsure(id);
  if(!pid){ if(typeof toast==='function') toast('No card for that prospect yet','err'); return; }
  openPlayerCard(pid, sleeperPlayers[pid].pos, '');
}
// The seed's college-profile shape (see renderCfbProspect), from the board's rows.
function prospectProfile(pid){
  const r=prospectRec(pid); if(!r) return null;
  const a=r.scout||{}, b=r.prod||{}, B=PROSPECTS;
  const yr=String(B.season);
  return { name:a.name||b.name, pos:a.pos||b.pos, athlete_id:prospectIdOf(pid), college:b.college||a.college||'',
    conf:b.conf||a.conf||'', final:(b.seasons||a.seasons)?yr:null, rep:(b.seasons||a.seasons)?yr:null, class:B.class, board:true,
    pct:b.pct||{}, seasons:b.seasons||a.seasons||{}, prospect:b.prospect||null,
    ref_txt:'players who reached the NFL', scout_src:(B.scout&&B.scout.source)||'',
    ol_unit:a.ol_unit||null, def_unit:a.def_unit||null };
}
function prospectHeroLine(pid){
  const r=prospectRec(pid); if(!r) return '';
  const a=r.scout, B=PROSPECTS;
  const bits=[`${escHtml(String(B.class))} draft`];
  if(a) bits.push(`<span class="muted">${escHtml(B.scout.source)}</span> #${a.rank}`);
  return `<span class="pcard-hero-draft-line"><span class="pcard-draft-lbl">PROSPECT</span><span>${bits.join(' · ')}</span></span>`;
}
// The strip at the top of a prospect's card: where each board has him.
function renderProspectPanel(pid){
  const r=prospectRec(pid); if(!r) return '';
  const a=r.scout, b=r.prod, B=PROSPECTS, src=(B.scout&&B.scout.source)||'Scouting';
  const tile=(lab, val, sub)=>`<div class="pbc-tile"><label>${lab}</label><b>${val}</b><small>${sub||''}</small></div>`;
  const pos=escHtml((a||b).pos||'');
  const tiles=[
    a ? tile(`${escHtml(src)} RANK`, `#${a.rank}`, a.pos_rank ? `${pos} ${a.pos_rank}` : 'overall') : tile(`${escHtml(src)} RANK`, '—', `outside the top ${((B.scout&&B.scout.players)||[]).length||100}`),
    (a && a.grade!=null) ? tile(`${escHtml(src)} GRADE`, a.grade, 'scouting grade') : '',
    b ? tile('TC SCORE', `<span class="sr-badge ${_pbScoreCls(b.score)}">${Math.round(b.score)}</span>`, `${pos} ${b.pos_rank} on production`)
      : tile('TC SCORE', '—', !PB_PROD_POS.includes((a||{}).pos) ? 'skill positions only'
          : a.low ? `${a.low.n} ${PB_VOL[a.low.key]||a.low.key} this season · ${a.low.floor} needed to rank` : `no ${escHtml(String(B.season))} snaps on record`),
    (b && b.level) ? tile('LEVEL', b.level==='P4'?'Power 4':b.level==='G5'?'Group of 5':'FCS', b.sched!=null ? `schedule ${ordinal(Math.max(1,b.sched))} pct` : escHtml(b.conf||'')) : '',
  ].join('');
  return `<div class="pbc-strip">${tiles}</div>`;
}
// Unit context for the players play-by-play cannot see: the line a lineman blocked on, the
// defense a defender played on (src/cfb/ol_unit.py, def_unit.py).
const PB_DEF_COLS=[['epa','EPA/play',3],['succ','Success %',1],['ly','Line yds',2],['stuff','Stuff %',1],['sack','Sack %',1],['pass_epa','EPA/dropback',3],['comp','Comp %',1],['expl','20+ pass %',1]];
function renderProspectUnits(pid){
  const prof=prospectProfile(pid); if(!prof) return '';
  let out='';
  if(prof.ol_unit && typeof renderPcardOlCollege==='function') out+=renderPcardOlCollege(pid);
  const du=prof.def_unit;
  if(du && Array.isArray(du.seasons) && du.seasons.length){
    const rows=du.seasons.slice().sort((x,y)=>y.season-x.season);
    const pctCls=(v)=>(typeof _cfbPctClass==='function') ? _cfbPctClass(v) : '';
    const cell=(r,c)=>{
      const v=r[c[0]], pct=(r.pct && r.pct[c[0]]!=null) ? Number(r.pct[c[0]]) : null;
      return `<td class="pcard-cell olc-cc ${pct!=null?pctCls(pct):''}" title="${escAttr(c[1])} allowed${pct!=null?` · ${pct}th percentile of ${escAttr(r.pool||'FBS')} defenses that season`:''}">${v==null?'–':Number(v).toFixed(c[2])}${pct!=null?`<small class="olc-cc-pct">${pct}</small>`:''}</td>`;
    };
    const pools=[...new Set(rows.map(r=>r.pool||'FBS'))].join(' / ');
    out+=`<div class="olc-college pbc-def">
      <div class="olc-team-head">College defense context <span class="olc-college-sub">${escHtml(prof.college||rows[0].team)}</span></div>
      <div class="olc-college-note">College play-by-play names the ball carrier, never the tackler or the man in coverage, so these are his <b>defense's</b> numbers in the seasons he was on the roster (what it allowed on non-garbage-time snaps), with the ${escHtml(pools)} percentile beside each — higher is better for the defense. Context for where he played, not a grade of him; his own tackles, sacks and interceptions are in the game logs below.</div>
      <div class="pcard-table-wrap"><table class="pcard-table olc-college-table"><thead><tr><th>Season</th><th>Team</th><th>Plays</th>${PB_DEF_COLS.map(c=>`<th>${c[1]}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r=>`<tr><td class="pcard-wk">${r.season}</td><td class="olc-cc-team">${escHtml(r.team)}${r.conf?` <small>${escHtml(r.conf)}</small>`:''}</td><td class="pcard-cell">${r.plays!=null?r.plays:'–'}</td>${PB_DEF_COLS.map(c=>cell(r,c)).join('')}</tr>`).join('')}</tbody></table></div>
    </div>`;
  }
  return out;
}
