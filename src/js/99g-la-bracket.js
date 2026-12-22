// ═════════════════════════════════════════════════════════════════════════════
// League Analyzer — the playoff bracket
// ═════════════════════════════════════════════════════════════════════════════
// Two brackets behind one card on the Standings pane:
//   projected   before the playoffs: the standings' seeds (laStdOrder — division leaders
//               first where the league seeds that way) dropped into the league's own format:
//               how many make it, who gets a bye, when each round is played, and whether the
//               league RE-SEEDS (the top seed left always plays the lowest seed left, as the
//               NFL does) or plays a fixed bracket.
//   actual      once the playoffs start, Sleeper's own winners bracket — who advanced is
//               Sleeper's call, not ours — with each round's points from the matchup cache.
// The league's settings (the snapshot's `playoffs` block) drive all of it; nothing is assumed
// beyond Sleeper's defaults where a setting is missing.

const LA_BRACKET_URL = (lid)=>`https://api.sleeper.app/v1/league/${lid}/winners_bracket`;
var _laBr = { ref:null, rows:null, fetching:false, at:0 };

function laBracketFormat(s){
  const p=(s&&s.playoffs)||{};
  const n=((s&&s.teamList)||[]).length;
  let spots=Number(p.teams)||0;
  if(!(spots>1) || spots>n) spots=Math.max(2, Math.min(n, spots>1?spots:Math.round(n/2)));
  let size=2; while(size<spots) size*=2;
  const nRounds=Math.round(Math.log2(size));
  const roundType=Number(p.roundType)||0;          // 0 one week a round · 1 two-week final · 2 two weeks a round
  const start=Number(p.weekStart)||15;
  const rounds=[]; let wk=start;
  for(let r=1;r<=nRounds;r++){
    const two = roundType===2 || (roundType===1 && r===nRounds);
    const weeks=two ? [wk, wk+1] : [wk];
    wk+=weeks.length;
    const left=nRounds-r;
    rounds.push({ n:r, weeks, label: left===0 ? 'Championship' : left===1 ? 'Semifinals' : left===2 ? 'Quarterfinals' : `Round ${r}` });
  }
  return { spots, size, byes:size-spots, rounds, reseed:Number(p.seedType)===1, weekStart:start, roundType };
}
// The projected bracket: the standings' seeds in the league's format, handed to the shared
// bracket engine (76c) — which advances the better seed by default and redraws on a pick.
function laBracketCfg(s, fmt){
  const ref=(typeof laSnapshotRef==='function') ? laSnapshotRef(s) : String(s.leagueId||'');
  const wk=(ws)=> ws.length>1 ? `wks ${ws[0]}–${ws[ws.length-1]}` : `wk ${ws[0]}`;
  return { id:`la-${ref}`, n:fmt.spots, byes:fmt.byes, reseed:fmt.reseed, rounds:fmt.rounds.map(r=>({label:r.label, sub:wk(r.weeks)})) };
}
function laBracketProjected(s){
  const fmt=laBracketFormat(s);
  const pic=laPlayoffPicture(s);
  const seeds=pic.rows.slice(0, fmt.spots);
  const cfg=laBracketCfg(s, fmt);
  const sniff=pic.rows.slice(fmt.spots).filter(r=>r.status==='bubble');
  return { fmt, pic, seeds, cfg, model:bkCompute(cfg), sniff, actual:false };
}
function _laOrd(n){ return (typeof ordinal==='function') ? ordinal(n) : String(n); }

// ── Sleeper's own bracket, once the playoffs are on ───────────────────────────
function laBracketEnsure(s){
  if(!s || (s.provider && s.provider!=='sleeper') || !s.leagueId || typeof sleeperFetch!=='function') return;
  const ref=(typeof laSnapshotRef==='function') ? laSnapshotRef(s) : String(s.leagueId);
  if(_laBr.ref!==ref){ _laBr={ ref, rows:null, fetching:false, at:0 }; }
  const fmt=laBracketFormat(s);
  const cur=(typeof laLeagueWeek==='function') ? laLeagueWeek() : 0;
  if(cur < fmt.weekStart) return;                               // nothing to ask for before the playoffs
  if(_laBr.fetching || (_laBr.rows && Date.now()-_laBr.at < 5*60*1000)) return;
  _laBr.fetching=true;
  sleeperFetch(LA_BRACKET_URL(s.leagueId)).then(rows=>{
    if(_laBr.ref!==ref) return;
    const had=JSON.stringify(_laBr.rows||null);
    _laBr.rows=Array.isArray(rows) ? rows : []; _laBr.at=Date.now();
    if(JSON.stringify(_laBr.rows)!==had && typeof _laInsRerender==='function') _laInsRerender();
  }).catch(()=>{ _laBr.at=Date.now(); if(!_laBr.rows) _laBr.rows=[]; })
    .then(()=>{ if(_laBr.ref===ref) _laBr.fetching=false; });
}
// Points a roster scored over a round's weeks, from the matchup cache (null until it is there).
function _laBracketPts(rosterId, weeks){
  if(typeof _laMu==='undefined') return null;
  let sum=0, any=false;
  weeks.forEach(w=>{
    const d=_laMu.byWeek[w]; if(!d || !d.rows) return;
    const r=d.rows.find(x=>Number(x.roster_id)===Number(rosterId));
    if(r && r.points!=null){ sum+=Number(r.points)||0; any=true; }
  });
  return any ? sum : null;
}
function laBracketActual(s){
  const rows=_laBr.rows;
  if(!Array.isArray(rows) || !rows.length) return null;
  // The title path only: a game fed by a LOSER is a place game (3rd, 5th), not the bracket.
  const fromLoser=(x)=>!!(x && typeof x==='object' && x.l!=null);
  const main=rows.filter(m=>!fromLoser(m.t1_from) && !fromLoser(m.t2_from) && (m.p==null || Number(m.p)===1));
  if(!main.some(m=>m.t1!=null && m.t2!=null && typeof m.t1!=='object' && typeof m.t2!=='object')) return null;
  const fmt=laBracketFormat(s);
  const pic=laPlayoffPicture(s);
  const rowOf={}; pic.rows.forEach(r=>{ rowOf[Number(r.t.rosterId)]=r; });
  const cur=(typeof laLeagueWeek==='function') ? laLeagueWeek() : 0;
  const maxR=Math.max(...main.map(m=>Number(m.r)||1));
  // Sleeper names a game's winner a day or so after the week ends. Until it does, a round
  // whose weeks are all behind the NFL week is settled by its points (a dead heat waits for
  // Sleeper), and that winner is carried into the next round's open slot.
  const nflWk=cur>18 ? 19 : ((typeof TC_SEASON!=='undefined') ? Number(TC_SEASON.week||0) : 0);   // an earlier season: every round is over
  const over=(weeks)=> nflWk>Math.max(...weeks);
  const winOf={};                                              // match id -> roster id that advanced
  const rounds=[];
  for(let r=1;r<=maxR;r++){
    const meta=fmt.rounds[r-1] || {n:r, weeks:[fmt.weekStart+r-1], label:`Round ${r}`};
    const finished=over(meta.weeks);
    let pending=false;
    const games=main.filter(m=>Number(m.r)===r).sort((a,b)=>Number(a.m)-Number(b.m)).map(m=>{
      const idOf=(tid, from)=>{
        if(tid!=null && typeof tid!=='object') return Number(tid);
        return (from && from.w!=null && winOf[Number(from.w)]!=null) ? winOf[Number(from.w)] : null;
      };
      const ta=idOf(m.t1, m.t1_from), tb=idOf(m.t2, m.t2_from);
      const pa=(ta!=null) ? _laBracketPts(ta, meta.weeks) : null, pb=(tb!=null) ? _laBracketPts(tb, meta.weeks) : null;
      let w=(m.w!=null) ? Number(m.w) : null, l=(m.l!=null) ? Number(m.l) : null;
      if(w==null && finished && ta!=null && tb!=null && pa!=null && pb!=null && pa!==pb && (pa>0 || pb>0)){
        w=pa>pb?ta:tb; l=pa>pb?tb:ta; pending=true;
      }
      if(w!=null) winOf[Number(m.m)]=w;
      const side=(tid, from, pts)=>{
        if(tid!=null && rowOf[tid]) return { row:rowOf[tid], pts, won:w!=null && w===tid, lost:l!=null && l===tid };
        return { label: (from && from.w!=null) ? 'winner to come' : 'to be decided' };
      };
      const A=side(ta, m.t1_from, pa), B=side(tb, m.t2_from, pb);
      // The better seed on top, as a bracket is read.
      const flip=A.row && B.row && B.row.seed<A.row.seed;
      // What feeds each drawn side: an earlier game, or (a club placed straight into round two) a bye.
      const feed=(tid, from)=> (from && from.w!=null) ? {m:Number(from.w)} : (r===2 && tid!=null && rowOf[tid]) ? {bye:tid} : null;
      const fA=feed(ta, m.t1_from), fB=feed(tb, m.t2_from);
      // A game that has kicked off (or is this week's) opens in the matchup pane on a tap.
      const go=(ta!=null && tb!=null && rowOf[ta] && rowOf[tb] && meta.weeks[0]<=Math.max(cur, nflWk)) ? {week:(meta.weeks.filter(x=>x<=cur).pop()||meta.weeks[0]), roster:ta} : null;
      return { a:flip?B:A, b:flip?A:B, done:w!=null, m:Number(m.m), feed:flip?[fB,fA]:[fA,fB], go };
    });
    // A club that first appears in round two without having played round one had the bye.
    const byes = r===1 ? main.filter(m=>Number(m.r)===2).flatMap(m=>[[m.t1,m.t1_from],[m.t2,m.t2_from]])
      .filter(([tid,from])=>tid!=null && typeof tid!=='object' && !from && rowOf[Number(tid)]).map(([tid])=>rowOf[Number(tid)]) : [];
    rounds.push({ ...meta, games, byes, live: meta.weeks.includes(cur) && !finished, final: finished && games.length>0 && games.every(g=>g.done), pending });
    // Ask for the round's scores if they are not in the cache yet (played or in play only).
    if(typeof laFetchMatchups==='function') meta.weeks.forEach(w=>{ if(w<=cur && !(typeof _laMu!=='undefined' && _laMu.byWeek[w])) laFetchMatchups(w, true); });
  }
  // Draw order. The drawing joins neighbours into the game they feed, so each round is laid
  // out from the final backwards: a game's two feeders sit next to each other, top side first —
  // a bye club beside the game whose winner it meets, never beside the other bye.
  for(let i=rounds.length-1;i>=0;i--){
    const rd=rounds[i], next=rounds[i+1];
    if(!next){ rd.items=rd.games.map(g=>({g})); continue; }
    const byM={}; rd.games.forEach(g=>{ byM[g.m]=g; });
    const used=new Set(), items=[];
    next.items.forEach(it=>{ if(!it.g) return; it.g.feed.forEach(f=>{
      if(f && f.m!=null && byM[f.m] && !used.has(f.m)){ used.add(f.m); items.push({g:byM[f.m]}); }
      else if(f && f.bye!=null && i===0 && rowOf[f.bye]) items.push({bye:rowOf[f.bye]});
    }); });
    rd.games.forEach(g=>{ if(!used.has(g.m)) items.push({g}); });
    rd.items=items;
  }
  const champGame=(rounds[rounds.length-1]||{games:[]}).games[0];
  const champ=champGame && champGame.done ? (champGame.a.won?champGame.a.row:champGame.b.won?champGame.b.row:null) : null;
  return { fmt, pic, seeds:pic.rows.slice(0, fmt.spots), rounds, sniff:[], actual:true, champ };
}

// ── View ─────────────────────────────────────────────────────────────────────
function _laBracketSideHTML(x, s, br){
  if(!x) return '';
  if(!x.row) return `<div class="po-team po-tbd"><span class="po-seed"></span><span class="po-name"><span class="po-rec">${escHtml(x.label||'to be decided')}</span></span></div>`;
  const r=x.row, t=r.t;
  const mine=s.myUserId && (t.ownerId===s.myUserId || (t.coOwners||[]).includes(s.myUserId));
  const av=t.avatar ? `<img class="po-logo po-av" src="${escAttr(t.avatar)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '<span class="po-logo po-av po-av-empty"></span>';
  const rec=`${r.w}-${r.l}${r.ti?`-${r.ti}`:''}`;
  const [label, cls]=(typeof LA_STD_STATUS!=='undefined' && LA_STD_STATUS[r.status]) || ['',''];
  const right = br.actual
    ? (x.pts!=null ? `<span class="po-pts">${x.pts.toFixed(2)}</span>` : '')
    : (label ? `<span class="po-pill ${r.status==='clinched'?'po-clinch':r.status==='in'?'po-in':'po-hunt'}">${r.status==='clinched'?'✓ clinched':escHtml(label.toLowerCase())}</span>` : '');
  return `<div class="po-team${mine?' po-mine':''}${x.won?' po-won':''}${x.lost?' po-lost':''}" title="${escAttr(`${t.teamName||t.owner||''} · ${rec} · ${r.pf.toFixed(1)} PF`)}">
    <span class="po-seed">${r.seed}</span>${av}<span class="po-name"><b>${escHtml(t.teamName||t.owner||'')}</b><span class="po-rec">${rec}</span></span>${right}</div>`;
}
function laBracketCardHTML(s){
  if(!s || !Array.isArray(s.teamList) || s.teamList.length<2) return '';
  if(typeof laIsChopped==='function' && laIsChopped(s)) return '';
  laBracketEnsure(s);
  const br=laBracketActual(s) || laBracketProjected(s);
  const fmt=br.fmt;
  const wkTxt=(ws)=> ws.length>1 ? `wks ${ws[0]}–${ws[ws.length-1]}` : `wk ${ws[0]}`;
  const by=(k)=>br.seeds[k-1]||null;
  const nameOf=(k)=>by(k) ? String(by(k).t.teamName||by(k).t.owner||`#${k}`) : `#${k}`;
  let cols, scen='';
  if(br.actual){
    // Being played: Sleeper's games as they are, nothing to pick.
    const side=(x)=>`<div class="bk-side ${x.won?'bk-win':x.lost?'bk-lose':''}">${_laBracketSideHTML(x, s, br)}</div>`;
    cols=bkDraw(br.rounds.map(rd=>({ label:rd.label, sub:wkTxt(rd.weeks)+(rd.live?' · live':rd.final?' · final':''),
      items:rd.items.map(it=>it.bye ? {bye:true, sides:[side({row:it.bye})]} : {sides:[side(it.g.a), side(it.g.b)], cls:it.g.go?'bk-go':'', attrs:it.g.go?` role="button" tabindex="0" title="Open this matchup" onclick="laBracketGo(${it.g.go.week},${it.g.go.roster})"`:''}) })),
      {reseed:fmt.reseed, champion: br.champ ? side({row:br.champ, won:true}) : ''});
  } else {
    cols=bkPickedHTML(br.cfg, (k, ctx)=>_laBracketSideHTML({row:by(k)}, s, {actual:ctx.round>0}), {nameOf});
    scen=bkScenariosHTML(br.cfg, nameOf, fmt.rounds[1] ? fmt.rounds[1].label : 'next round');
  }
  const rule = fmt.reseed
    ? 're-seeded every round: the top seed left plays the lowest seed left'
    : 'fixed bracket: winners follow the lines, no re-seeding';
  const twoWk = fmt.roundType===2 ? ' · two weeks a round' : fmt.roundType===1 ? ' · two-week championship' : '';
  const sub = br.actual
    ? (br.champ ? `champion: <b>${escHtml(br.champ.t.teamName||br.champ.t.owner||'')}</b>` : 'under way · from Sleeper\'s bracket')
    : 'if the regular season ended today';
  const lastIn=br.seeds[br.seeds.length-1];
  const fmtGb=(g)=>g<=0 ? 'level' : `${Number.isInteger(g)?g:g.toFixed(1)} back`;
  const sniff=(!br.actual && br.sniff.length) ? `<div class="po-sub-h">Sniffin' it <span>outside the line, still able to reach it${lastIn?` · games behind the #${lastIn.seed} seed`:''}</span></div>
    <div class="po-hunt-list">${br.sniff.map(r=>`<div class="po-hunt-row">${_laBracketSideHTML({row:r}, s, {actual:true})}<span class="po-gb">${fmtGb(r.gb)}</span><span class="po-left">${r.remaining} left</span><span class="po-note">${r.pf.toFixed(1)} points for${r.gb<=0?' — behind on points':''}</span></div>`).join('')}</div>` : '';
  return `<div class="card po-conf la-bracket">
    <div class="po-conf-h">PLAYOFF BRACKET<span>${sub}</span></div>
    ${cols}
    ${scen}
    ${sniff}
    <div class="la-std-note">${fmt.spots} of ${s.teamList.length} make it${fmt.byes?` · top ${fmt.byes} seed${fmt.byes>1?'s':''} get a bye`:''} · ${rule}${twoWk}. ${br.actual?(br.rounds.some(rd=>rd.pending)?'Who meets whom comes from Sleeper; the round just played is settled by its points until Sleeper confirms it.':'Who advanced and who meets whom comes from Sleeper.'):'Seeds follow the standings above — wins, then points for' + (br.pic.byDivision?', division leaders first':'') + '.'}</div>
  </div>`;
}
