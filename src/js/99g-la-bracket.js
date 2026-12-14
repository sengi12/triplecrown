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
// Standard bracket order for a field of `size`: [1,8,4,5,2,7,3,6] — pairs meet left to right.
function _laBracketOrder(size){
  let o=[1,2];
  while(o.length<size){ const n=o.length*2; o=o.flatMap(s=>[s, n+1-s]); }
  return o;
}
// The projected bracket: rounds of games, each side a seeded row or a description of who
// arrives there.
function laBracketProjected(s){
  const fmt=laBracketFormat(s);
  const pic=laPlayoffPicture(s);
  const seeds=pic.rows.slice(0, fmt.spots);
  const by=(k)=>seeds[k-1]||null;
  const rounds=[];
  if(fmt.reseed){
    // Re-seeded: only the first round is knowable. After it, the top seed left hosts the
    // lowest seed left, the next best the next lowest, and so on.
    const playing=[]; for(let k=fmt.byes+1;k<=fmt.spots;k++) playing.push(k);
    const g1=[];
    for(let i=0;i<playing.length/2;i++) g1.push({a:{row:by(playing[i])}, b:{row:by(playing[playing.length-1-i])}});
    rounds.push({ ...fmt.rounds[0], games:g1, byes:Array.from({length:fmt.byes},(_,i)=>by(i+1)) });
    let alive=fmt.spots-g1.length;
    for(let r=1;r<fmt.rounds.length;r++){
      const games=[], m=alive/2;
      for(let i=0;i<m;i++){
        const hi = (r===1 && i<fmt.byes) ? {row:by(i+1), note:'bye'} : {label: m===1 ? 'top seed left' : (i===0?'top seed left':`${_laOrd(i+1)}-best seed left`)};
        const lo = {label: m===1 ? 'other seed left' : (i===0?'lowest seed left':`${_laOrd(i+1)}-lowest seed left`)};
        games.push({a:hi, b:lo});
      }
      rounds.push({ ...fmt.rounds[r], games, byes:[] });
      alive=m;
    }
  } else {
    // Fixed: the standard tree. A seed past the field is a bye for the club across from it.
    const order=_laBracketOrder(fmt.size);
    let sides=order.map(k=> k<=fmt.spots ? {row:by(k), seedNo:k} : {bye:true});
    for(let r=0;r<fmt.rounds.length;r++){
      const games=[], next=[], byes=[];
      for(let i=0;i<sides.length;i+=2){
        const a=sides[i], b=sides[i+1];
        if(a.bye || b.bye){ const t=a.bye?b:a; byes.push(t.row); next.push({...t, note:'bye'}); continue; }
        games.push({a, b});
        const nm=(x)=> x.row ? `${x.row.seed}` : (x.short||'?');
        next.push({label:`winner of ${nm(a)} v ${nm(b)}`, short:`${nm(a)}/${nm(b)}`});
      }
      rounds.push({ ...fmt.rounds[r], games, byes });
      sides=next;
    }
  }
  const sniff=pic.rows.slice(fmt.spots).filter(r=>r.status==='bubble');
  return { fmt, pic, seeds, rounds, sniff, actual:false };
}
function _laOrd(n){ return (typeof ordinal==='function') ? ordinal(n) : String(n); }

// ── Sleeper's own bracket, once the playoffs are on ───────────────────────────
function laBracketEnsure(s){
  if(!s || (s.provider && s.provider!=='sleeper') || !s.leagueId || typeof sleeperFetch!=='function') return;
  const ref=(typeof laSnapshotRef==='function') ? laSnapshotRef(s) : String(s.leagueId);
  if(_laBr.ref!==ref){ _laBr={ ref, rows:null, fetching:false, at:0 }; }
  const fmt=laBracketFormat(s);
  const cur=(typeof laCurrentWeek==='function') ? laCurrentWeek() : 0;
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
  const cur=(typeof laCurrentWeek==='function') ? laCurrentWeek() : 0;
  const maxR=Math.max(...main.map(m=>Number(m.r)||1));
  const rounds=[];
  for(let r=1;r<=maxR;r++){
    const meta=fmt.rounds[r-1] || {n:r, weeks:[fmt.weekStart+r-1], label:`Round ${r}`};
    const games=main.filter(m=>Number(m.r)===r).sort((a,b)=>Number(a.m)-Number(b.m)).map(m=>{
      const side=(tid, from)=>{
        if(tid!=null && typeof tid!=='object' && rowOf[Number(tid)]){
          const row=rowOf[Number(tid)];
          return { row, pts:_laBracketPts(tid, meta.weeks), won:m.w!=null && Number(m.w)===Number(tid), lost:m.l!=null && Number(m.l)===Number(tid) };
        }
        return { label: (from && from.w!=null) ? 'winner to come' : 'to be decided' };
      };
      return { a:side(m.t1, m.t1_from), b:side(m.t2, m.t2_from), done:m.w!=null };
    });
    // A club that first appears in round two without having played round one had the bye.
    const byes = r===1 ? main.filter(m=>Number(m.r)===2).flatMap(m=>[[m.t1,m.t1_from],[m.t2,m.t2_from]])
      .filter(([tid,from])=>tid!=null && typeof tid!=='object' && !from && rowOf[Number(tid)]).map(([tid])=>rowOf[Number(tid)]) : [];
    rounds.push({ ...meta, games, byes, live: meta.weeks.includes(cur) });
    // Ask for the round's scores if they are not in the cache yet (played or in play only).
    if(typeof laFetchMatchups==='function') meta.weeks.forEach(w=>{ if(w<=cur && !(typeof _laMu!=='undefined' && _laMu.byWeek[w])) laFetchMatchups(w, true); });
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
    <span class="po-seed">${r.seed}</span>${av}<span class="po-name"><b>${escHtml(t.teamName||t.owner||'')}</b><span class="po-rec">${x.note==='bye'?'bye · ':''}${rec}</span></span>${right}</div>`;
}
function laBracketCardHTML(s){
  if(!s || !Array.isArray(s.teamList) || s.teamList.length<2) return '';
  if(typeof laIsChopped==='function' && laIsChopped(s)) return '';
  laBracketEnsure(s);
  const br=laBracketActual(s) || laBracketProjected(s);
  const fmt=br.fmt;
  const wkTxt=(ws)=> ws.length>1 ? `wks ${ws[0]}–${ws[ws.length-1]}` : `wk ${ws[0]}`;
  const cols=br.rounds.map(rd=>{
    const byes=(rd.byes||[]).filter(Boolean).map(row=>`<div class="po-game po-bye">${_laBracketSideHTML({row}, s, {actual:false})}<div class="po-at">first-round bye</div></div>`).join('');
    const games=rd.games.map(g=>`<div class="po-game${g.done?' po-done':''}">${_laBracketSideHTML(g.a, s, br)}<div class="po-at">vs</div>${_laBracketSideHTML(g.b, s, br)}</div>`).join('');
    return `<div class="po-round"><div class="po-round-h">${escHtml(rd.label)} <span>${wkTxt(rd.weeks)}${rd.live?' · live':''}</span></div>${byes}${games}</div>`;
  }).join('');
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
    <div class="po-bracket po-bracket-n" style="--po-rounds:${br.rounds.length}">${cols}</div>
    ${sniff}
    <div class="la-std-note">${fmt.spots} of ${s.teamList.length} make it${fmt.byes?` · top ${fmt.byes} seed${fmt.byes>1?'s':''} get a bye`:''} · ${rule}${twoWk}. ${br.actual?'Who advanced and who meets whom comes from Sleeper.':'Seeds follow the standings above — wins, then points for' + (br.pic.byDivision?', division leaders first':'') + '.'}</div>
  </div>`;
}
