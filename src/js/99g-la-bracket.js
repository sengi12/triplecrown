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
// ── The round on the matchup card: bronze, silver, gold ────────────────────────
// Which playoff round is this pairing playing in week wk? Sleeper's bracket answers, not the
// calendar: the same week holds the title game and the 3rd-place game, and only the first
// is the Championship. Null for a regular-season week, a place game, a consolation game, and
// until the bracket has been read (laBracketEnsure repaints when it lands).
//   → {tier:'gold'|'silver'|'bronze', label, round, leg:[i, n] | null}
function laPlayoffRoundOf(s, wk, ridA, ridB){
  if(!s || !s.playoffs || ridA==null || ridB==null) return null;
  const ref=(typeof laSnapshotRef==='function') ? laSnapshotRef(s) : String(s.leagueId||'');
  const rows=(_laBr.ref===ref) ? _laBr.rows : null;
  if(!Array.isArray(rows) || !rows.length) return null;
  const fmt=laBracketFormat(s);
  const round=fmt.rounds.find(r=>r.weeks.indexOf(Number(wk))>=0);
  if(!round) return null;
  const a=Number(ridA), b=Number(ridB);
  const num=(t)=>(t!=null && typeof t!=='object') ? Number(t) : null;
  const m=rows.find(x=>Number(x.r)===round.n && ((num(x.t1)===a && num(x.t2)===b) || (num(x.t1)===b && num(x.t2)===a)));
  if(!m) return null;
  const fromLoser=(x)=>!!(x && typeof x==='object' && x.l!=null);
  if(fromLoser(m.t1_from) || fromLoser(m.t2_from) || !(m.p==null || Number(m.p)===1)) return null;   // 3rd place, 5th place
  const left=fmt.rounds.length-round.n;
  const tier = left<=0 ? 'gold' : left===1 ? 'silver' : 'bronze';
  const label = left<=0 ? 'Championship' : left===1 ? 'Semi-Finals' : `Round ${round.n}`;
  const leg = round.weeks.length>1 ? [round.weeks.indexOf(Number(wk))+1, round.weeks.length] : null;
  return { tier, label, round:round.n, leg };
}
// The banner's art. Two original trophies, drawn to read at 30–60px: a football on a faceted
// stand for the title game, a two-handled cup for the rounds before it. Each is filled from
// its tier's metal (the --po-* colours the banner sets), with a dark outline so it stands
// off a banner of the same metal. The gradient ids carry the tier: a swipe can put two
// rounds' cards on the page at once, and a shared id would paint both in the first one's.
function laPoTrophySVG(kind, tier){
  const g=`laPoG-${tier}`, gd=`laPoD-${tier}`;
  const defs=`<defs>
    <linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--po-hi)"/><stop offset=".45" style="stop-color:var(--po-mid)"/><stop offset="1" style="stop-color:var(--po-lo)"/></linearGradient>
    <linearGradient id="${gd}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" style="stop-color:var(--po-lo)"/><stop offset="1" style="stop-color:var(--po-deep)"/></linearGradient>
    <linearGradient id="laPoB-${tier}" gradientUnits="userSpaceOnUse" x1="0" y1="-13.5" x2="0" y2="13.5"><stop offset="0" style="stop-color:var(--po-shine)"/><stop offset=".3" style="stop-color:var(--po-hi)"/><stop offset=".52" style="stop-color:var(--po-mid)"/><stop offset=".6" style="stop-color:var(--po-lo)"/><stop offset=".8" style="stop-color:var(--po-mid)"/><stop offset="1" style="stop-color:var(--po-lo)"/></linearGradient>
    <linearGradient id="laPoC-${tier}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--po-lo)"/><stop offset=".3" style="stop-color:var(--po-mid)"/><stop offset="1" style="stop-color:var(--po-hi)"/></linearGradient></defs>`;
  const O=`style="stroke:var(--po-deep)" stroke-width="1.3" stroke-linejoin="round"`;
  const base=`<path d="M14.5 53h19l2.5 5h-24z" fill="url(#${g})" ${O}/><path d="M9.5 58h29v5h-29z" fill="url(#${gd})" ${O}/>`;
  if(kind==='football'){
    // The title game's: a plump football lying at a shallow tilt — laces along its top edge,
    // a bright crown, a dark band of reflection across its middle — on a slim tapered column:
    // a bright sliver down the near edge, a broad front face shadowed under the ball, a dark
    // edge, a shaded side.
    return `<svg class="la-po-svg" viewBox="0 0 48 64" aria-hidden="true">${defs}
      <path d="M21.4 27h5.6L33.8 62.5H14.2z" fill="url(#laPoC-${tier})" ${O}/>
      <path d="M25.6 27H27l6.8 35.5h-5.3z" fill="url(#${gd})" opacity=".85"/>
      <path d="M24.7 27h.9l2.9 35.5h-1.8z" style="fill:var(--po-deep)" opacity=".92"/>
      <path d="M21.4 27 14.2 62.5h2.2L22.6 27z" style="fill:var(--po-shine)" opacity=".8"/>
      <g transform="translate(24.3 15.6) rotate(-33)">
        <path d="M-19 0C-14.5-13.5 14.5-13.5 19 0 14.5 13.5-14.5 13.5-19 0Z" fill="url(#laPoB-${tier})" ${O}/>
        <path d="M-18.3 1.5C-9.5 6.7 9.5 6.7 18.3 1.5" style="stroke:var(--po-deep)" stroke-width=".9" stroke-linecap="round" fill="none" opacity=".65"/>
        <path d="M-12.5-5.5C-7-10.3 7-10.3 12.5-5.5" style="stroke:var(--po-shine)" stroke-width="2.4" stroke-linecap="round" fill="none" opacity=".8"/>
        <path d="M-13.8-7.3C-11-9.9-7-11.3-2.5-11.6" style="stroke:var(--po-shine)" stroke-width="2.3" stroke-linecap="round" fill="none"/>
        <path d="M-12.5-9.7l1.2 2.7M-10.1-11.1l1 2.8M-7.5-12l.8 2.8M-4.9-12.5l.5 2.8" style="stroke:var(--po-deep)" stroke-width="1" stroke-linecap="round" fill="none"/>
      </g>
    </svg>`;
  }
  const hl=`fill="none" stroke-linecap="round"`;
  return `<svg class="la-po-svg" viewBox="0 0 48 64" aria-hidden="true">${defs}
    <path d="M12 11.5c-7.5 0-9.8 5-8.8 10.5 1.2 6.5 6.3 9.5 11.3 9.5" ${hl} style="stroke:var(--po-deep)" stroke-width="5.2"/>
    <path d="M36 11.5c7.5 0 9.8 5 8.8 10.5-1.2 6.5-6.3 9.5-11.3 9.5" ${hl} style="stroke:var(--po-deep)" stroke-width="5.2"/>
    <path d="M12 11.5c-7.5 0-9.8 5-8.8 10.5 1.2 6.5 6.3 9.5 11.3 9.5" ${hl} stroke="url(#${g})" stroke-width="2.8"/>
    <path d="M36 11.5c7.5 0 9.8 5 8.8 10.5-1.2 6.5-6.3 9.5-11.3 9.5" ${hl} stroke="url(#${gd})" stroke-width="2.8"/>
    <path d="M10.5 7.5h27c0 15-3 27.5-13.5 30.5C13.5 35 10.5 22.5 10.5 7.5z" fill="url(#${g})" ${O}/>
    <path d="M24 7.5h13.5c0 15-3 27.5-13.5 30.5z" fill="url(#${gd})" opacity=".5"/>
    <path d="M14.8 11c0 9.5 1.7 17 5.4 22" style="stroke:var(--po-hi)" stroke-width="1.9" ${hl} opacity=".9"/>
    <rect x="8.5" y="4.5" width="31" height="4.2" rx="2" fill="url(#${g})" ${O}/>
    <path d="M20.5 38h7l1.8 8.5h-10.6z" fill="url(#${g})" ${O}/><ellipse cx="24" cy="46.8" rx="6.8" ry="2.4" fill="url(#${gd})" ${O}/>
    <path d="M19.5 48.5h9l3.5 4.5H16z" fill="url(#${g})" ${O}/>
    ${base}
  </svg>`;
}
const LA_PO_SPARK=`<svg class="la-po-spark" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 0l1.4 4.6L12 6 7.4 7.4 6 12 4.6 7.4 0 6l4.6-1.4z" fill="currentColor"/></svg>`;
function laPoBannerHTML(po){
  if(!po) return '';
  const t=laPoTrophySVG(po.tier==='gold' ? 'football' : 'cup', po.tier);
  const sp=po.tier==='gold' ? `${LA_PO_SPARK}${LA_PO_SPARK}${LA_PO_SPARK}` : '';
  const txt=po.leg ? `${po.label} · week ${po.leg[0]} of ${po.leg[1]}` : po.label;
  return `<div class="la-po-banner la-po-${po.tier}" role="img" aria-label="${escAttr(txt)}">
    <span class="la-po-trophy la-po-l">${t}${sp}</span>
    <span class="la-po-title"><span class="la-po-rule"></span>${escHtml(txt)}<span class="la-po-rule"></span></span>
    <span class="la-po-trophy la-po-r">${t}${sp}</span>
  </div>`;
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
