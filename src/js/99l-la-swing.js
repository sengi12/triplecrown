// ═════════════════════════════════════════════════════════════════════════════
// Matchup swing chart — how the week's win chance moved, play by play.
//
// The hero card's win bar says where the matchup stands NOW. This says how it got there:
// one line, my side's chance to win from the first kickoff to the final whistle, with the
// plays that swung it most pinned to the line by the man who made them. The weekend is
// replayed from ESPN's game summaries (every play carries a wall-clock stamp), each play
// typed and scored the way the Live feed scores it (lfReadPlay → tcSleeperPoints under the
// league's own table), and each side's projected total is live points plus the unplayed
// share of every starter's projection — the card's own laWinProb, point by point.
//
// Two honest limits. A D/ST's points cannot be read off the plays, and a two-point try is
// typed as nothing, so those arrive when the game goes final: the line snaps to Sleeper's
// own totals for everyone whose game is over, which is also what makes the last point of
// the chart equal the scoreboard. And a game whose summary has not landed yet draws as
// "not started" until it does — the chart says so rather than guessing.
// ═════════════════════════════════════════════════════════════════════════════
var _laSwing = { memo:{}, busy:{} };
const LA_SWING_WINDOW_GAP = 2*60*60*1000;   // idle longer than this between plays = a new window (Thursday → Sunday)
const LA_SWING_KEY_MIN = 0.03;              // a play has to move the chance three points to be pinned
const LA_SWING_KEYS = 6;
const LA_SWING_BIG_MIN = 0.015;             // "every big play": anything that moved the chance a point and a half
const LA_SWING_TTL_LIVE = 45*1000, LA_SWING_TTL_FINAL = 6*60*60*1000;

// How much of a game is played at a given quarter and clock (the clock reads what is LEFT
// in the quarter). Overtime counts as the whole game played: the projection has nothing to
// say about it.
function laSwingGameFrac(q, clock){
  q=Number(q||0); if(!q) return 0; if(q>4) return 1;
  const m=/^(\d+):(\d+)$/.exec(String(clock||'').trim());
  const left = m ? Number(m[1])*60+Number(m[2]) : 0;
  return Math.min(1, Math.max(0, ((q-1)*900 + (900-Math.min(900,left)))/3600));
}
// One game summary → the plays as events: when, how far into the game, what the play did
// in fantasy stats (by Sleeper id), and the game's end.
// Read once per summary: the same game is in every matchup of the league, and the card is
// redrawn on each poll and each swipe. A fresh summary is a new object, so it is read anew;
// so is one read before the player names it resolves against changed.
var _laSwingEvMemo=(typeof WeakMap!=='undefined') ? new WeakMap() : null;
function laSwingPlayEvents(sum, eid){
  const idx=(typeof lfNameIndex==='function') ? lfNameIndex() : null;
  const m=(_laSwingEvMemo && sum && typeof sum==='object') ? _laSwingEvMemo.get(sum) : null;
  if(m && m.eid===String(eid) && m.idx===idx) return m.out;
  const out=_laSwingReadPlays(sum, eid);
  if(_laSwingEvMemo && sum && typeof sum==='object') _laSwingEvMemo.set(sum, {eid:String(eid), idx, out});
  return out;
}
function _laSwingReadPlays(sum, eid){
  const plays=(typeof gcPlays==='function') ? gcPlays(sum) : [];
  const roster=(typeof gcAthletes==='function') ? gcAthletes(sum) : null;   // names are read against the men who played in this game
  const out=[];
  plays.forEach(p=>{
    if(p.kind==='final'){ out.push({eid:String(eid), at:p.at||0, q:p.q, clock:p.clock, kind:'final', title:'Final', stats:{}, roles:{}}); return; }
    if(typeof GC_PAUSE_KINDS!=='undefined' && GC_PAUSE_KINDS.has(p.kind)) return;
    const read=(typeof lfReadPlay==='function') ? lfReadPlay({id:p.id, type:p.type, text:p.text, yds:p.yds, team:p.team, athletes:[], roster}) : {kind:'other', title:p.text, stats:{}, roles:{}};
    out.push({eid:String(eid), at:p.at||0, q:p.q, clock:p.clock, kind:read.kind, title:read.title, stats:read.stats||{}, roles:read.roles||{}, team:p.team||'', text:p.text||'', yds:Number(p.yds||0)});
  });
  return out;
}
// The windows the weekend was played in: plays closer together than the gap share one.
// Each window is drawn as wide as it ran (never thinner than half an hour) and the idle
// stretches between them collapse to a fixed sliver, so Thursday night does not push the
// Sunday slate into a corner.
function laSwingWindows(times){
  const ts=(times||[]).filter(t=>t>0).sort((a,b)=>a-b);
  const out=[];
  ts.forEach(t=>{
    const w=out[out.length-1];
    if(w && t-w.t1<=LA_SWING_WINDOW_GAP) w.t1=t; else out.push({t0:t, t1:t});
  });
  const MIN=30*60*1000;
  let span=0; out.forEach(w=>{ w.dur=Math.max(MIN, w.t1-w.t0); span+=w.dur; });
  const gap = out.length>1 ? 0.035 : 0;
  const usable = 1 - gap*(out.length-1);
  let x=0;
  out.forEach(w=>{ w.x0=x; w.w=usable*(w.dur/span); x+=w.w+gap; });
  return out;
}
function laSwingX(windows, t){
  if(!windows.length) return 0;
  for(const w of windows){
    if(t<=w.t1 || w===windows[windows.length-1]){
      const f=Math.min(1, Math.max(0, (t-w.t0)/w.dur));
      return w.x0 + f*w.w;
    }
  }
  return 1;
}
// "Sun 1pm", in the viewer's own clock.
function laSwingTickLabel(t){
  const d=new Date(t);
  const day=d.toLocaleDateString([], {weekday:'short'});
  const h=d.getHours()%12||12, mi=d.getMinutes();
  // the quarter past the hour of a 4:25 or 8:20 kickoff is noise on an axis; 9:30 is not
  const m = (mi>=30) ? ':30' : '';
  return `${day} ${h}${m}${d.getHours()>=12?'pm':'am'}`;
}

// The replay. Pure: everything it needs arrives in `inp`.
//   mine, opp   starter ids (Sleeper), in slot order
//   proj        {pid: projected points for the week, under the league's scoring}
//   teamOf      {pid: NFL team code}        pos  {pid: position}
//   games       {TEAM: {eid, kick(ms), state:'pre'|'in'|'post', loaded:bool}}
//   plays       the events of every loaded game (laSwingPlayEvents), any order
//   scoring     the league's raw Sleeper table, or null for the app's own
//   actualFinal {pid: Sleeper's points for the week} — snapped to when his game ends
// Returns {series:[{t, p, mine, opp, pid, side, dp, delta, title}], keys:[…], windows, decided}.
function laSwingBuild(inp){
  const clean=(a)=>(a||[]).filter(x=>x&&x!=='0').map(String);
  const mine=clean(inp.mine), opp=clean(inp.opp);
  const side={}; mine.forEach(p=>side[p]='mine'); opp.forEach(p=>side[p]='opp');
  const proj=inp.proj||{}, teamOf=inp.teamOf||{}, games=inp.games||{}, scoring=inp.scoring||null, posOf=inp.pos||{}, finals=inp.actualFinal||{};
  const gameOf=(pid)=>{ const g=games[String(teamOf[pid]||'').toUpperCase()]; return (g && g.eid) ? String(g.eid) : null; };
  const pts=(pid, st)=>{
    if(scoring && typeof tcSleeperPoints==='function'){ const v=tcSleeperPoints(st, scoring); return v!=null?v:0; }
    return (typeof ldPoints==='function') ? ldPoints({pos:posOf[pid]||'', stats:st}) : 0;
  };
  // every play in time order; a play without a wall clock rides 20 s after the one before it
  // in its game (the plays arrive in game order, so that is its true neighbour)
  const evs=(inp.plays||[]).map(e=>Object.assign({}, e));
  const kickOf={}; Object.keys(games).forEach(tm=>{ const g=games[tm]; if(g && g.eid && g.kick>0) kickOf[String(g.eid)]=Number(g.kick); });
  const lastAt={};
  evs.forEach(e=>{
    // never before its kickoff, never before the play before it (a stray stamp cannot
    // drag a play back into the previous window)
    if(!(e.at>0)) e.at=(lastAt[e.eid]||kickOf[e.eid]||inp.t0||0)+20000;
    e.at=Math.max(e.at, kickOf[e.eid]||0, lastAt[e.eid]||0);
    lastAt[e.eid]=e.at;
  });
  evs.sort((a,b)=>a.at-b.at);
  const kicks=Object.keys(games).map(k=>Number(games[k].kick||0)).filter(t=>t>0);
  const t0 = inp.t0 || (kicks.length ? Math.min.apply(null, kicks) : (evs.length ? evs[0].at : Date.now()));
  const actual={}, progress={};
  // a game the board already calls final whose plays never came (or never will): all played,
  // and Sleeper's totals stand in for the plays
  Object.keys(games).forEach(tm=>{ const g=games[tm]; if(g && g.eid && g.state==='post' && !g.loaded) progress[String(g.eid)]=1; });
  const snapFinals=(eid)=>{ for(const pid in side){ if(gameOf(pid)===eid && finals[pid]!=null) actual[pid]=Number(finals[pid])||0; } };
  Object.keys(progress).forEach(snapFinals);
  const totals=()=>{
    const T={minePts:0, mineRem:0, oppPts:0, oppRem:0, decided:true};
    for(const pid in side){
      const eid=gameOf(pid);
      const g=games[String(teamOf[pid]||'').toUpperCase()];
      const prog = eid ? (progress[eid]||0) : (g && g.state==='pre' ? 0 : 1);   // no game this week: nothing left to play
      const a=actual[pid]||0, r=Math.max(0, Number(proj[pid]||0))*(1-prog);
      if(prog<1) T.decided=false;
      if(side[pid]==='mine'){ T.minePts+=a; T.mineRem+=r; } else { T.oppPts+=a; T.oppRem+=r; }
    }
    return T;
  };
  const pOf=(T)=>{
    if(T.decided) return T.minePts>T.oppPts?1:T.minePts<T.oppPts?0:.5;
    return (typeof laWinProb==='function') ? laWinProb(T.minePts,T.mineRem,T.oppPts,T.oppRem) : .5;
  };
  const series=[];
  let T=totals(), p=pOf(T);
  series.push({t:t0, p, mine:T.minePts+T.mineRem, opp:T.oppPts+T.oppRem, pts:{mine:T.minePts, opp:T.oppPts}});
  evs.forEach(e=>{
    // the clock first: the projection a player has not cashed burns off as his game runs,
    // and that drift is not the play's doing — a swing is measured from the chance AFTER
    // the clock moved to the chance after the points landed
    if(e.kind==='final'){ progress[e.eid]=1; snapFinals(e.eid); }
    else progress[e.eid]=Math.max(progress[e.eid]||0, laSwingGameFrac(e.q, e.clock));
    const pClock=pOf(totals());
    let pid=null, delta=0; const scored=[];
    for(const id in (e.stats||{})){
      if(!side[id]) continue;
      const d=pts(id, e.stats[id]); actual[id]=(actual[id]||0)+d;
      if(d) scored.push({pid:id, side:side[id], raw:d});
      if(Math.abs(d)>Math.abs(delta)){ delta=d; pid=id; }
    }
    T=totals(); const np=pOf(T);
    const pt={t:e.at, p:np, dp:np-pClock, mine:T.minePts+T.mineRem, opp:T.oppPts+T.oppRem, pts:{mine:T.minePts, opp:T.oppPts}};
    if(pid){
      pt.pid=pid; pt.side=side[pid]; pt.delta=Math.round(delta*100)/100; pt.title=e.title||''; pt.kind=e.kind; pt.yds=Number(e.yds||0);
      // More than one starter scored on the play — a quarterback and the man who caught it on
      // one roster (the stack), or one on each side. The line above already moved by all of
      // them; this is so the row can SAY so: the play is named for its top scorer (pid,
      // delta), parts is everyone, and a stack carries the side's combined points and, on a
      // pass, who threw it to whom.
      if(scored.length>1){
        scored.sort((x,y)=>Math.abs(y.raw)-Math.abs(x.raw));
        pt.parts=scored.map(x=>({pid:x.pid, side:x.side, pts:Math.round(x.raw*100)/100}));
        const same=scored.filter(x=>x.side===pt.side);
        if(same.length>1){
          pt.stack=true; pt.total=Math.round(same.reduce((s,x)=>s+x.raw,0)*100)/100;
          const r=e.roles||{}, inStack=(id)=>!!id && same.some(x=>x.pid===String(id));
          if((e.kind==='recTd' || e.kind==='rec') && inStack(r.primary) && inStack(r.receiver)){ pt.from=String(r.primary); pt.to=String(r.receiver); }
        }
      }
    }
    else if(e.kind==='final'){ pt.final=e.eid; }
    series.push(pt); p=np;
  });
  const decided=T.decided;
  // the swings: the plays that moved the chance most, pinned to the line
  const keys=series.filter(s=>s.pid && Math.abs(s.dp)>=LA_SWING_KEY_MIN)
    .sort((a,b)=>Math.abs(b.dp)-Math.abs(a.dp)).slice(0, LA_SWING_KEYS).sort((a,b)=>a.t-b.t);
  keys.forEach(k=>{ k.i=series.indexOf(k); k.key=true; });   // where each swing sits on the scrubber
  // every big play, in the order it happened — the recap's longer list
  const big=series.filter(s=>s.pid && Math.abs(s.dp)>=LA_SWING_BIG_MIN);
  big.forEach(k=>{ if(k.i==null) k.i=series.indexOf(k); });
  const windows=laSwingWindows(series.map(s=>s.t));
  // the kickoff slates, for the axis: Thu 8pm · Sun 1pm · Sun 4pm · Sun 8pm · Mon 8pm
  const lastT=series[series.length-1].t;
  const slates=Array.from(new Set(kicks)).sort((a,b)=>a-b).filter(t=>t<=lastT);
  return {series, keys, big, windows, slates, decided, t0, final:{mine:T.minePts, opp:T.oppPts, p}};
}

// ── The picture ──────────────────────────────────────────────────────────────
// One line — my chance to win — on a 0–100% field with the half-way mark drawn. Above it
// is tinted my colour, below it the other side's, so the eye reads who was ahead without
// a second line. The swings carry the player's headshot, up for mine, down for theirs.
// The drawing's frame: a phone gets the tall card, a wide screen a flatter, wider one — the
// text and the headshots are drawn in viewBox units, so a 640-wide picture stretched across a
// desktop card scaled everything up with it; 960 wide keeps the labels the size they are.
function laSwingWide(){ return !!(typeof window!=='undefined' && window.innerWidth>=900); }
function laSwingGeom(W){
  W=Number(W)||640;
  // The height belongs to the layout, not to the width: on a wide screen the picture is drawn
  // at its card's own width (below), so a narrower card squeezes the time axis and keeps
  // its height instead of shrinking the whole drawing.
  const H = (laSwingWide() || W>=900) ? 220 : 250;
  const L=34, R=14, T=34, B=28;
  return {W, H, L, R, T, B, pw:W-L-R, ph:H-T-B};
}
const LA_SWING_W_MIN = 380, LA_SWING_W_MAX = 1800, LA_SWING_STACK_BELOW = 760;
// A wide screen: one drawing unit per pixel of the card, so text and headshots stay the size
// they are whatever the card's width (the desktop sidebar is resizable). Before the card is
// on the page there is nothing to measure — 960 is the first guess, corrected on arrival.
function laSwingDrawWidth(){
  if(!laSwingWide()) return 640;
  const st=(typeof document!=='undefined' && document.querySelector) ? document.querySelector('.la-mu-hero:not(.la-mu-ghost) .la-swing-stage, .la-swing-stage') : null;
  const w=st ? Math.round(st.clientWidth||0) : 0;
  return w>0 ? Math.max(LA_SWING_W_MIN, Math.min(LA_SWING_W_MAX, w)) : 960;
}
// Redraw the picture at the card's width as it is now, keeping where the scrubber stands.
function laSwingRedraw(){
  const b=_laSwing.last; if(!b || typeof document==='undefined' || !document.querySelector) return false;
  const stage=document.querySelector('.la-mu-hero:not(.la-mu-ghost) .la-swing-stage, .la-swing-stage'); const svg=stage && stage.querySelector('.la-swing-svg'); if(!svg) return false;
  // too narrow for the chart and the recap side by side: the recap goes under it
  const body=stage.closest ? stage.closest('.la-swing-body') : null;
  if(body && body.classList) body.classList.toggle('la-swing-stack', (body.clientWidth||9999) < LA_SWING_STACK_BELOW);
  const w=laSwingDrawWidth();
  if(Math.abs(w-Number(svg.getAttribute('data-w')||0))<3) return false;
  const label=svg.getAttribute('aria-label')||'';
  svg.outerHTML=laSwingSVG(b, {w, label});
  const scrub=document.querySelector('.la-swing-scrub'); const i=scrub ? Number(scrub.value)||0 : b.series.length-1;
  laSwingCalloutHide();
  laSwingShow(i, i>=b.series.length-1);
  return true;
}
// Watch the card: the sidebar's drag handle, the window, a pane opening beside it.
function laSwingWatch(){
  if(typeof document==='undefined' || !document.querySelector || !laSwingWide()) return;
  const stage=document.querySelector('.la-mu-hero:not(.la-mu-ghost) .la-swing-stage, .la-swing-stage'); if(!stage) return;
  laSwingRedraw();                                                   // the first guess, corrected
  if(typeof ResizeObserver==='undefined' || _laSwing.watched===stage) return;
  if(_laSwing.ro){ try{ _laSwing.ro.disconnect(); }catch(e){} }
  _laSwing.watched=stage;
  _laSwing.ro=new ResizeObserver(()=>{
    if(_laSwing.roRaf) return;
    const raf=(typeof window!=='undefined' && window.requestAnimationFrame) ? window.requestAnimationFrame.bind(window) : (f)=>setTimeout(f,16);
    _laSwing.roRaf=raf(()=>{ _laSwing.roRaf=null; laSwingRedraw(); });
  });
  _laSwing.ro.observe(stage);
}
function laSwingSVG(built, ctx){
  ctx=ctx||{};
  const G=laSwingGeom(ctx.w||640);
  const {W, H, L, R, T, B, pw, ph}=G;
  const x=(t)=>L+laSwingX(built.windows, t)*pw;
  const y=(p)=>T+(1-p)*ph;
  const pts=built.series;
  if(!pts.length) return '';
  // the line; two points under a pixel apart are one point (a full weekend is ~2,000 plays)
  let d='', lastX=-9;
  pts.forEach((s,i)=>{ const px=x(s.t), py=y(s.p); if(i && px-lastX<0.6 && i<pts.length-1 && !s.pid) return; d+=`${d?'L':'M'}${px.toFixed(1)} ${py.toFixed(1)}`; lastX=px; });
  const endX=x(pts[pts.length-1].t), mid=y(.5);
  const area=`${d}L${endX.toFixed(1)} ${mid.toFixed(1)}L${x(pts[0].t).toFixed(1)} ${mid.toFixed(1)}Z`;
  // one label per kickoff slate (the windows when there are none), never two on top of each other
  const slates=(built.slates && built.slates.length) ? built.slates : built.windows.map(w=>w.t0);
  let lastTx=-99; const ticks=slates.map(t=>{ const tx=x(t); if(tx-lastTx<Math.max(pw*0.11, 58)) return ''; lastTx=tx; return `<text class="la-swing-tick" x="${tx.toFixed(1)}" y="${H-8}">${escHtml(laSwingTickLabel(t))}</text>`; }).join('');
  const finalTick = built.decided ? `<text class="la-swing-tick la-swing-tick-end" x="${endX.toFixed(1)}" y="${H-8}">Final</text>` : '';
  const grid=[0,.25,.5,.75,1].map(v=>`<line class="la-swing-grid${v===.5?' la-swing-mid':''}" x1="${L}" x2="${W-R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="la-swing-ylab" x="${L-6}" y="${(y(v)+3.5).toFixed(1)}">${Math.round(v*100)}%</text>`).join('');
  const hs=(pid)=> (typeof SLEEPER_HEADSHOT==='function') ? SLEEPER_HEADSHOT(pid) : '';
  // two swings minutes apart would sit on top of each other: the second steps further out
  const lastMark={up:-99, dn:-99};
  const marks=built.keys.map((k,i)=>{
    const cx=x(k.t), cy=y(k.p), up=k.dp>0, my=k.side==='mine';
    const dir=up?'up':'dn'; const crowd = (cx-lastMark[dir]<40) ? 34 : 0; lastMark[dir]=crowd?-99:cx;
    const ry=up ? Math.max(T-16, cy-44-crowd) : Math.min(H-B-4, cy+44+crowd);
    const sign=(k.dp>0?'+':'−')+Math.round(Math.abs(k.dp)*100)+'%';
    const tip=`${k.title||'Play'} · ${k.delta>0?'+':''}${k.delta} pts · ${sign} to win`;
    const id=`laswc${i}`;
    return `<g class="la-swing-mark ${my?'la-swing-mine':'la-swing-opp'} ${up?'la-swing-up':'la-swing-dn'}" data-x="${cx.toFixed(1)}" data-i="${i}" onclick="laSwingMarkTap(event,${i})">
      <title>${escHtml(tip)}</title>
      <line class="la-swing-stem" x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" y2="${ry.toFixed(1)}"/>
      <circle class="la-swing-dot" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4"/>
      <clipPath id="${id}"><circle cx="${cx.toFixed(1)}" cy="${ry.toFixed(1)}" r="15"/></clipPath>
      <circle class="la-swing-ring" cx="${cx.toFixed(1)}" cy="${ry.toFixed(1)}" r="16"/>
      <image href="${escAttr(hs(k.pid))}" x="${(cx-15).toFixed(1)}" y="${(ry-15).toFixed(1)}" width="30" height="30" clip-path="url(#${id})" preserveAspectRatio="xMidYMid slice"/>
      <text class="la-swing-sign" x="${(cx+19).toFixed(1)}" y="${(ry+4).toFixed(1)}">${sign}</text>
    </g>`;
  }).join('');
  const last=pts[pts.length-1];
  const now=`<circle class="la-swing-now${built.decided?' la-swing-final':''}" cx="${endX.toFixed(1)}" cy="${y(last.p).toFixed(1)}" r="5"/>`;
  // the reveal: a clip the replay widens from the first kickoff; at rest it shows the whole week
  return `<svg class="la-swing-svg" viewBox="0 0 ${W} ${H}" data-w="${W}" role="img" aria-label="${escAttr(ctx.label||'How the chance to win moved')}">
    <defs><clipPath id="laswup"><rect x="0" y="0" width="${W}" height="${mid.toFixed(1)}"/></clipPath><clipPath id="laswdn"><rect x="0" y="${mid.toFixed(1)}" width="${W}" height="${H}"/></clipPath>
      <clipPath id="laswrev"><rect class="la-swing-reveal" x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>
    ${grid}
    <g clip-path="url(#laswrev)">
      <path class="la-swing-area la-swing-area-up" d="${area}" clip-path="url(#laswup)"/>
      <path class="la-swing-area la-swing-area-dn" d="${area}" clip-path="url(#laswdn)"/>
      <path class="la-swing-line" d="${d}"/>
    </g>
    ${marks}${now}
    <circle class="la-swing-now la-swing-cursor" cx="0" cy="0" r="5" style="display:none"/>
    ${ticks}${finalTick}
  </svg>`;
}
// A name the way the rows say it: "J. Chase".
function _laSwingShort(names, pid){
  const n=(names && names[pid]) || '';
  return n ? ((typeof gcShort==='function') ? gcShort(n) : n) : '';
}
// A stacked pass is named for both men — "J. Burrow → J. Chase 6 yd TD 🎉" — since both
// scored on it; every other play keeps the title the feed gave it.
function laSwingTitle(k, names){
  if(!(k && k.stack && k.from && k.to)) return (k && k.title) || '';
  const a=_laSwingShort(names, k.from), b=_laSwingShort(names, k.to);
  if(!a || !b) return k.title||'';
  return k.kind==='recTd' ? `${a} → ${b} ${k.yds} yd TD 🎉` : `${a} → ${b} ${k.yds} yd catch`;
}
// What the play was worth, in words. One scorer: his name and his points, as ever. A stack:
// the side's combined points, then each man's share. A man on the other side who scored on
// the same play (their receiver, my quarterback) is said too, so the swing adds up.
function laSwingPtsText(k, names){
  const sg=(v)=>`${v>0?'+':''}${v}`;
  const nm=(names && names[k.pid]) || '';
  const parts=k.parts||[];
  let txt;
  if(k.stack){
    const same=parts.filter(p=>p.side===k.side);
    txt=`${sg(k.total)} pts · ` + same.map((p,i)=>{
      const who=_laSwingShort(names, p.pid) || 'teammate';
      return i===0 ? `${who} ${p.pts}` : `${p.pts<0?'−':'+'} ${who} ${Math.abs(p.pts)}`;
    }).join(' ');
  } else txt=`${nm?`${nm} · `:''}${sg(k.delta)} pts`;
  const other=parts.filter(p=>p.side!==k.side);
  if(other.length){
    const sum=Math.round(other.reduce((s,p)=>s+p.pts,0)*100)/100;
    const who=other.map(p=>_laSwingShort(names, p.pid)).filter(Boolean).join(', ');
    txt+=` · other side ${sg(sum)}${who?` (${who})`:''}`;
  }
  return txt;
}
// The recap under the picture: the swings in the order they happened.
function laSwingRecapHTML(built, names){
  if(!built.keys.length) return `<div class="la-swing-none">${built.series.length>1?'No single play moved the chance three points — a steady weekend.':'Nothing has happened yet.'}</div>`;
  const all=!!(typeof laState!=='undefined' && laState.swingAll) && (built.big||[]).length>built.keys.length;
  const list=all ? built.big : built.keys;
  const more=(built.big||[]).length-built.keys.length;
  const row=(k)=>{
    const nm=(names && names[k.pid]) || '';
    const when=laSwingTickLabel(k.t);
    const pct=Math.abs(k.dp)*100;
    const sign=(k.dp>0?'+':'−')+(pct<9.95 && all ? pct.toFixed(1) : String(Math.round(pct)));
    const hsOf=(pid, cls)=>`<span class="clickable-player la-swing-hs${cls||''}" onclick="event.stopPropagation();pcardOnclick(${JSON.stringify(pid)},'','')"><img class="la-swing-hsimg" src="${escAttr((typeof SLEEPER_HEADSHOT==='function')?SLEEPER_HEADSHOT(pid):'')}" alt="" onerror="this.style.visibility='hidden'"></span>`;
    // a stack shows the man he shared the play with, tucked behind the top scorer
    const mate=k.stack ? ((k.parts||[]).find(p=>p.side===k.side && p.pid!==k.pid)||{}).pid : null;
    const title=laSwingTitle(k, names)||nm||'Play';
    return `<div class="la-swing-row ${k.side==='mine'?'la-swing-mine':'la-swing-opp'} ${k.dp>0?'la-swing-up':'la-swing-dn'}${all && k.key?' la-swing-keyrow':''}${k.stack?' la-swing-stackrow':''}"${k.i!=null?` onclick="laSwingScrub(${k.i})" title="Show this moment on the chart"`:''}>
      ${mate?`<span class="la-swing-hspair">${hsOf(k.pid)}${hsOf(mate,' la-swing-hsmate')}</span>`:hsOf(k.pid)}
      <div class="la-swing-rtext"><b>${escHtml(title)}</b><span class="la-swing-rsub">${escHtml(when)} · ${k.stack?`<span class="la-swing-stack" title="More than one of this side's starters scored on the play">stack</span>`:''}${escHtml(laSwingPtsText(k, names))}</span></div>
      <span class="la-swing-dp">${sign}%</span>
    </div>`;
  };
  const btn = more>0 ? `<button class="btn btn-ghost btn-sm la-swing-more" onclick="laSwingAllToggle()">${all?`Show the ${built.keys.length} biggest only`:`Show all ${built.big.length} big plays`}</button>` : '';
  return `<div class="la-swing-recap${all?' la-swing-recap-all':''}">${all?`<div class="la-swing-allnote">every play that moved the chance ${(LA_SWING_BIG_MIN*100).toFixed(1)} points or more, in order · the ${built.keys.length} biggest are marked</div>`:''}${list.map(row).join('')}${btn}</div>`;
}
function laSwingAllToggle(){ laState.swingAll=!laState.swingAll; if(typeof laRerenderKeepScroll==='function') laRerenderKeepScroll(); else if(typeof _laInsRerender==='function') _laInsRerender(); }

// ── Feeding it from the analyzer ─────────────────────────────────────────────
// The two line-ups, the week's board (which game each starter is in, and its state), the
// summaries of the games that have started, the card's projections and the league's
// table. Summaries share the Game Center's cache (_gcd.sum) so a game is never read twice.
function laSwingSummary(eid, state){
  eid=String(eid||''); if(!eid) return null;
  const cache=(typeof _gcd!=='undefined' && _gcd && _gcd.sum) ? _gcd.sum : null;
  const c=cache ? cache[eid] : null;
  const ttl = state==='post' ? LA_SWING_TTL_FINAL : LA_SWING_TTL_LIVE;
  if(c && Date.now()-c.at<ttl) return c.data;
  if(!_laSwing.busy[eid] && typeof sleeperFetch==='function' && typeof GC_SUMMARY_URL==='function'){
    _laSwing.busy[eid]=true;
    sleeperFetch(GC_SUMMARY_URL(eid), {fresh: state==='in'}).then(d=>{
      if(d && (d.drives||d.boxscore||d.header)){ if(cache) cache[eid]={data:d, at:Date.now()}; _laSwing.memo={}; if(typeof _laInsRerender==='function') _laInsRerender(); }
    }).catch(()=>{}).finally(()=>{ _laSwing.busy[eid]=false; });
  }
  return c ? c.data : null;
}
// The board the chart replays. This season's comes from the Game Center; an earlier season of
// the league (the season picker) reads that year's scoreboard into its own small cache, since
// the Game Center only ever holds the season in progress.
function laSwingSeason(){
  const h=(typeof laHistoricalSeason==='function') ? laHistoricalSeason() : null;
  return String(h || TC_SEASON.year);
}
function _laSwingPast(){ return laSwingSeason()!==String(TC_SEASON.year); }
function laSwingBoard(wk){
  if(!_laSwingPast()) return (typeof gcBoard==='function') ? gcBoard(wk) : null;
  const season=laSwingSeason(), key=`${season}|${wk}`;
  const st=(_laSwing.past=_laSwing.past||{boards:{}, fail:{}, busy:{}});
  if(st.boards[key]) return st.boards[key];
  if(!st.busy[key] && !st.fail[key] && typeof sleeperFetch==='function' && typeof TC_BOARD_URL==='function' && typeof tcParseBoard==='function'){
    st.busy[key]=true;
    sleeperFetch(TC_BOARD_URL(season, wk)).then(b=>{
      const t=tcParseBoard(b);
      if(Object.keys(t).length || (b && Array.isArray(b.events))) st.boards[key]=t; else throw new Error('no scoreboard');
    }).catch(e=>{ st.fail[key]={at:Date.now(), n:1, msg:String((e&&e.message)||e||'')}; })
      .finally(()=>{ st.busy[key]=false; if(typeof _laInsRerender==='function') _laInsRerender(); });
  }
  return null;
}
function laSwingBoardFail(wk){
  if(_laSwingPast()){ const st=_laSwing.past; return (st && st.fail[`${laSwingSeason()}|${wk}`]) || null; }
  return (typeof gcBoardFail==='function') ? gcBoardFail(wk) : null;
}
// "Try again": forget the failure and read the board now.
function laSwingRetry(wk){
  wk=Number(wk);
  _laSwing.gaveUp={};
  if(_laSwingPast()){ const st=_laSwing.past; if(st) delete st.fail[`${laSwingSeason()}|${wk}`]; }
  else if(typeof _gc!=='undefined' && _gc && _gc.fail && typeof gcBoardKey==='function'){ const f=_gc.fail[gcBoardKey(wk)]; if(f) f.at=0; }
  if(typeof laRerenderKeepScroll==='function') laRerenderKeepScroll(); else if(typeof _laInsRerender==='function') _laInsRerender();
}
function laSwingInputs(wk, a, b, o){
  const board=laSwingBoard(wk);
  if(!board) return {loading:'board'};
  const meta=o.meta, pm=o.pm, dvp=o.dvp;
  const starters=(row)=>(row.starters||[]).filter(x=>x&&x!=='0').map(String);
  const mine=starters(a), opp=starters(b);
  const proj={}, teamOf={}, pos={}, games={}, actualFinal={}, names={}, who={};
  const plays=[]; let pending=0;
  const pidPts=(row)=>{ const m={}; (row.starters||[]).forEach((pid,i)=>{ if(pid&&pid!=='0') m[String(pid)]=Number((row.starters_points||[])[i]||0); }); return m; };
  const ptsA=pidPts(a), ptsB=pidPts(b);
  [[mine,ptsA],[opp,ptsB]].forEach(([ids,pm2])=>ids.forEach(pid=>{
    const p=(typeof _laPidMeta==='function') ? _laPidMeta(meta, pid) : {id:pid};
    const adj=(typeof laAdjWeekProj==='function') ? laAdjWeekProj(p, wk, pm, dvp) : {adj:0};
    proj[pid]=Number(adj.adj||0); teamOf[pid]=String((adj.past ? (adj.team||'') : p.team)||'').toUpperCase();   // an earlier season: the club he played for that week pos[pid]=String(p.pos||'').toUpperCase(); names[pid]=p.name||''; who[pid]={name:p.name||'', pos:pos[pid], team:teamOf[pid]};
    const tm=teamOf[pid]; const g=tm ? board[tm] : null;
    if(g && g.eid && !games[tm]){
      games[tm]={eid:String(g.eid), kick:g.date?Date.parse(g.date)||0:0, state:g.state, loaded:false};
    }
    if(g && g.state==='post') actualFinal[pid]=pm2[pid]||0;
  }));
  const seen={};
  Object.keys(games).forEach(tm=>{
    const g=games[tm]; if(g.state==='pre' || seen[g.eid]) { if(seen[g.eid]) g.loaded=seen[g.eid].loaded; return; }
    const sum=laSwingSummary(g.eid, g.state);
    if(sum){ g.loaded=true; plays.push.apply(plays, laSwingPlayEvents(sum, g.eid)); }
    else pending++;
    seen[g.eid]=g;
  });
  const scoring=(typeof leagueSnapshot!=='undefined' && leagueSnapshot && leagueSnapshot.scoringRaw) || null;
  return {mine, opp, proj, teamOf, pos, games, plays, scoring, actualFinal, names, who, pending};
}
// The block inside the hero card. Memoised on the matchup read and the summaries' stamps,
// so the 45-second poll only rebuilds when a play has landed.
function laSwingSectionHTML(wk, a, b, o){
  if(laState.swingHide) return `<div class="la-swing la-swing-closed"><button class="btn btn-ghost btn-sm" onclick="laSwingToggle()">Show how the win chance moved</button></div>`;
  const inp=laSwingInputs(wk, a, b, o||{});
  const head=(sub)=>`<div class="la-swing-head"><span class="la-ins-lbl">WIN CHANCE · HOW IT MOVED</span>${sub?`<span class="la-ins-sub">${sub}</span>`:''}<button class="la-swing-x" onclick="laSwingToggle()" title="Hide">×</button></div>`;
  if(inp.loading){
    // ESPN did not answer (a VPN or a content blocker is the usual cause), or the wait ran out:
    // say so and offer another go, instead of a "reading…" line that never ends.
    const wkey=`${laSwingSeason()}|${wk}`;
    const fail=laSwingBoardFail(wk);
    if(fail || (_laSwing.gaveUp && _laSwing.gaveUp[wkey])){
      return `<div class="la-swing">${head('')}<div class="la-swing-wait la-swing-fail">Couldn't reach ESPN for this week's play-by-play, so the chart can't be drawn. A VPN or content blocker is the usual cause. The scores above are not affected.
        <button class="btn btn-ghost btn-sm" onclick="laSwingRetry(${Number(wk)})">Try again</button></div></div>`;
    }
    // the board lands on the Game Center's own repaint, not the analyzer's: wait for it here,
    // a look every second and a half for half a minute, and repaint once it is in or has failed
    if(!_laSwing.boardWait && typeof setTimeout==='function'){
      let tries=0;
      const look=()=>{ _laSwing.boardWait=null;
        const b=laSwingBoard(wk);
        if(!b && !laSwingBoardFail(wk) && ++tries<20){ _laSwing.boardWait=setTimeout(look, 1500); if(_laSwing.boardWait && typeof _laSwing.boardWait.unref==='function') _laSwing.boardWait.unref(); return; }
        if(!b && !laSwingBoardFail(wk)) (_laSwing.gaveUp=_laSwing.gaveUp||{})[wkey]=1;
        // repaint only if the waiting line is still what is on screen
        const waiting=(typeof document!=='undefined' && document.querySelector) ? document.querySelector('.la-swing-wait') : null;
        if(waiting && typeof _laInsRerender==='function') _laInsRerender(); };
      _laSwing.boardWait=setTimeout(look, 1500);
      if(_laSwing.boardWait && typeof _laSwing.boardWait.unref==='function') _laSwing.boardWait.unref();   // never keeps a script alive
    }
    return `<div class="la-swing">${head('')}<div class="la-swing-wait">reading the week's board…</div></div>`;
  }
  const stamps=Object.keys(inp.games).map(k=>{ const c=(typeof _gcd!=='undefined'&&_gcd&&_gcd.sum)?_gcd.sum[inp.games[k].eid]:null; return c?c.at:0; }).join(',');
  const sig=`${wk}|${a.roster_id}|${b.roster_id}|${a.points}|${b.points}|${stamps}|${inp.plays.length}|${Object.keys(inp.teamOf).map(k=>inp.teamOf[k]).join('')}|${Object.keys(inp.proj).reduce((s,k)=>s+inp.proj[k],0).toFixed(1)}`;
  let built=_laSwing.memo[sig];
  if(!built){ built=laSwingBuild(inp); _laSwing.memo={}; _laSwing.memo[sig]=built; }
  const last=built.series[built.series.length-1];
  const pct=Math.round(last.p*100);
  const state = built.decided ? (last.p>.5?'<b class="la-swing-won">Won</b>':last.p<.5?'<b class="la-swing-lost">Lost</b>':'<b>Tied</b>')
    : `<b>${Math.min(99,Math.max(1,pct))}%</b> to win`;
  const sub = inp.pending ? `${inp.pending} game${inp.pending>1?'s':''} still loading` : (built.decided ? 'final' : (wk===laLeagueWeek()?'live':''));
  const myName=(o&&o.names&&o.names.mine)||'';
  _laSwing.last=built; _laSwing.names=inp.names; _laSwing.meta=inp.who||{};
  if(typeof setTimeout==='function'){ const tm=setTimeout(laSwingWatch, 0); if(tm && typeof tm.unref==='function') tm.unref(); }   // once this card is on the page
  const n=built.series.length;
  const dots=(n>1) ? built.keys.map((k,j)=>`<span class="la-swing-sdot ${k.side==='mine'?'la-swing-mine':'la-swing-opp'}" style="left:${(k.i/(n-1)*100).toFixed(2)}%" title="${escAttr(`${(inp.names||{})[k.pid]||''} · ${laSwingPhrase(k)}`)}" onclick="laSwingScrub(${k.i});laSwingCalloutKey(${j})"></span>`).join('') : '';
  return `<div class="la-swing">${head(sub)}
    <div class="la-swing-body">
      <div class="la-swing-chart">
        <div class="la-swing-state"><span class="la-swing-rest">${myName?`<span class="la-swing-who">${escHtml(myName)}</span> `:''}${state}</span><span class="la-swing-live"></span></div>
        <div class="la-swing-stage">${laSwingSVG(built, {w:laSwingDrawWidth(), label:`${myName||'My'} chance to win across the week`})}<div class="la-swing-callout" hidden></div></div>
        ${n>1?`<div class="la-swing-ctl"><button class="btn btn-ghost btn-sm la-swing-play" onclick="laSwingReplay(event)" title="Replay the week from the first kickoff">▶ Replay</button><div class="la-swing-scrubwrap"><input type="range" class="la-swing-scrub" min="0" max="${n-1}" value="${n-1}" aria-label="Scrub through the week" oninput="laSwingScrub(this.value)"><div class="la-swing-dots">${dots}</div></div></div>`:''}
      </div>
      ${laSwingRecapHTML(built, inp.names)}
    </div>
  </div>`;
}

// ── The replay ───────────────────────────────────────────────────────────────
// A ten-second sweep from the first kickoff: the reveal clip widens along the axis (evenly
// along the x-axis, not the play count, so Thursday night takes its slice and Sunday its
// own), the swings appear as the line passes them, a cursor rides the line and the readout
// says where things stood. The scrubber stops it and steps to any play.
var _laSwingPlay = { raf:null, t0:0, dur:10000, hold:1300, holdUntil:0, lastNow:0, restore:null, shown:null };
// The highlight's words: the play without the name, the way a broadcast card says it.
function laSwingPhrase(k){
  const y=Number(k.yds||0), yd=y?`${y} yard `:'';
  switch(k.kind){
    case 'recTd': return `${yd}TD catch!`;
    case 'rushTd': return `${yd}TD run!`;
    case 'rec': return `${yd}catch`;
    case 'rush': return `${yd}run`;
    case 'fg': return `${yd}field goal`;
    case 'fgMiss': return `${yd}field goal, no good`;
    case 'int': return 'Intercepted';
    case 'fum': return 'Fumble';
    case 'xp': return 'Extra point';
    default: return k.title||'';
  }
}
// The hero's numbers ride the sweep: the two scores, the projections under them, the win
// bar between them. What was there is put back when the sweep ends or the scrubber returns
// to now.
function laSwingHeroSet(svg, s, atEnd){
  const hero=(svg && svg.closest) ? svg.closest('.la-mu-hero') : null; if(!hero) return;
  const q=(sel)=>hero.querySelector(sel);
  const hp=q('.la-mu-home .la-mu-pts'), ap=q('.la-mu-away .la-mu-pts'), hs=q('.la-mu-home .la-mu-projsm'), as=q('.la-mu-away .la-mu-projsm');
  const fill=q('.la-mc-wp-fill'), pl=q('.la-mc-wp-pct:not(.la-mc-wp-pct-r)'), pr=q('.la-mc-wp-pct-r');
  const R=_laSwingPlay.restore;
  if(atEnd){
    if(R){ if(hp) hp.textContent=R.hp; if(ap) ap.textContent=R.ap; if(hs) hs.textContent=R.hs; if(as) as.textContent=R.as; if(fill) fill.style.width=R.fill; if(pl) pl.textContent=R.pl; if(pr) pr.textContent=R.pr; _laSwingPlay.restore=null; }
    return;
  }
  if(!R) _laSwingPlay.restore={hp:hp?hp.textContent:'', ap:ap?ap.textContent:'', hs:hs?hs.textContent:'', as:as?as.textContent:'', fill:fill?fill.style.width:'', pl:pl?pl.textContent:'', pr:pr?pr.textContent:''};
  if(hp) hp.textContent=s.pts.mine.toFixed(2);
  if(ap) ap.textContent=s.pts.opp.toFixed(2);
  if(hs) hs.textContent=`proj ${s.mine.toFixed(1)}`;
  if(as) as.textContent=`proj ${s.opp.toFixed(1)}`;
  const a=Math.min(99, Math.max(1, Math.round(s.p*100)));
  if(fill) fill.style.width=a+'%';
  if(pl) pl.textContent=a+'%';
  if(pr) pr.textContent=(100-a)+'%';
}
// The highlight: the man and the play, pinned to the swing on the line, in his club's colour.
function laSwingCallout(k){
  const stage=document.querySelector('.la-swing-stage'); const el=stage && stage.querySelector('.la-swing-callout'); if(!el || !k) return;
  const svg=stage.querySelector('.la-swing-svg'); const b=_laSwing.last; if(!svg || !b) return;
  const G=laSwingGeom(svg.getAttribute('data-w'));
  const cx=G.L+laSwingX(b.windows, k.t)*G.pw, cy=G.T+(1-k.p)*G.ph;
  const m=(_laSwing.meta||{})[k.pid]||{};
  const nm=m.name ? ((typeof gcShort==='function') ? gcShort(m.name) : m.name) : '';
  // a stacked pass: both men by name, and what the play was worth to the side
  const both=(k.stack && k.from && k.to) ? [k.from, k.to].map(id=>_laSwingShort(_laSwing.names, id)) : null;
  const stackNm=(both && both[0] && both[1]) ? `${both[0]} → ${both[1]}` : '';
  const stackPts=k.stack ? ` · ${k.total>0?'+':''}${k.total} pts` : '';
  const col=(typeof pwTeamColor==='function' && m.team) ? pwTeamColor(m.team) : '#3b4a6b';
  const hs=(typeof SLEEPER_HEADSHOT==='function' && k.pid) ? SLEEPER_HEADSHOT(k.pid) : '';
  el.innerHTML=`<img class="la-swing-co-hs" src="${escAttr(hs)}" alt="" onerror="this.style.visibility='hidden'"><div class="la-swing-co-txt"><b>${stackNm?escHtml(stackNm):`${escHtml(nm)}${m.pos?` <span class="la-swing-co-pos">${escHtml(m.pos)}</span>`:''}`}</b><span>${escHtml(laSwingPhrase(k)+stackPts)}</span></div>`;
  el.style.background=col;
  el.style.left=Math.min(88, Math.max(12, cx/G.W*100)).toFixed(2)+'%';
  el.style.top=(cy/G.H*100).toFixed(2)+'%';
  el.classList.toggle('la-swing-co-below', !(k.dp>0));
  el.onclick=(ev)=>{ try{ ev.stopPropagation(); }catch(e){} if(k.pid && typeof openPlayerCard==='function') openPlayerCard(k.pid, m.pos||'', m.team||''); };
  el.hidden=false;
  // It never outstays its moment: it belongs to one point on the line (k.i), goes when the
  // chart moves off that point, when anything else is tapped, on Escape, and by itself after
  // a few seconds when a tap — not the replay, which times its own — put it up.
  _laSwing.coI = (k.i!=null) ? k.i : null;
  if(_laSwing.coTimer){ clearTimeout(_laSwing.coTimer); _laSwing.coTimer=null; }
  if(!_laSwingPlay.raf && typeof setTimeout==='function'){
    _laSwing.coTimer=setTimeout(()=>{ _laSwing.coTimer=null; laSwingCalloutHide(); }, LA_SWING_CALLOUT_MS);
    if(_laSwing.coTimer && typeof _laSwing.coTimer.unref==='function') _laSwing.coTimer.unref();
  }
  laSwingCalloutArm();
}
const LA_SWING_CALLOUT_MS = 6000;
function laSwingCalloutHide(){
  if(_laSwing.coTimer){ clearTimeout(_laSwing.coTimer); _laSwing.coTimer=null; }
  _laSwing.coI=null;
  // every one on the page: a prebuilt neighbouring matchup card carries its own
  const all=(typeof document!=='undefined' && document.querySelectorAll) ? document.querySelectorAll('.la-swing-callout') : [];
  for(let i=0;i<all.length;i++) all[i].hidden=true;
}
// One listener for the page, added the first time a callout shows: a tap anywhere that is not
// the callout or one of the things that open it puts it away, and so does Escape.
function laSwingCalloutArm(){
  if(_laSwing.coArmed || typeof document==='undefined' || !document.addEventListener) return;
  _laSwing.coArmed=true;
  document.addEventListener('click', (ev)=>{
    if(_laSwing.coI==null && !_laSwing.coTimer) return;
    const t=ev && ev.target;
    if(t && t.closest && t.closest('.la-swing-callout, .la-swing-mark, .la-swing-sdot, .la-swing-row, .la-swing-play, .la-swing-scrub')) return;
    laSwingCalloutHide();
  }, true);
  document.addEventListener('keydown', (ev)=>{ if(ev && ev.key==='Escape') laSwingCalloutHide(); });
}
function laSwingCalloutKey(j){ const b=_laSwing.last; if(b && b.keys[j]) laSwingCallout(b.keys[j]); }
function laSwingMarkTap(ev, j){ try{ ev.stopPropagation(); }catch(e){} laSwingCalloutKey(j); }
function laSwingShow(i, atEnd){
  const b=_laSwing.last; if(!b || !b.series.length) return;
  const svg=document.querySelector('.la-swing-svg'); if(!svg) return;
  const G=laSwingGeom(svg.getAttribute('data-w'));
  i=Math.max(0, Math.min(b.series.length-1, Number(i)||0));
  const s=b.series[i];
  const px=G.L+laSwingX(b.windows, s.t)*G.pw, py=G.T+(1-s.p)*G.ph;
  const rect=svg.querySelector('.la-swing-reveal'); if(rect) rect.setAttribute('width', atEnd?G.W:px.toFixed(1));
  svg.querySelectorAll('.la-swing-mark').forEach(g=>{ g.style.opacity = (atEnd || Number(g.getAttribute('data-x'))<=px+0.5) ? '1' : '0'; });
  const cur=svg.querySelector('.la-swing-cursor'); const end=svg.querySelector('.la-swing-now:not(.la-swing-cursor)');
  if(cur){ cur.style.display=atEnd?'none':''; cur.setAttribute('cx', px.toFixed(1)); cur.setAttribute('cy', py.toFixed(1)); }
  if(end) end.style.opacity=atEnd?'1':'0';
  const live=document.querySelector('.la-swing-live'), rest=document.querySelector('.la-swing-rest');
  if(live && rest){
    if(atEnd){ live.textContent=''; rest.style.display=''; }
    else { rest.style.display='none'; const pct=Math.min(99, Math.max(1, Math.round(s.p*100))); live.innerHTML=`${escHtml(laSwingTickLabel(s.t))} · <b>${pct}%</b> to win`; }
  }
  laSwingHeroSet(svg, s, atEnd);
  if(!_laSwingPlay.raf && _laSwing.coI!=null && _laSwing.coI!==i) laSwingCalloutHide();   // the chart has moved off the play the callout names
  const scrub=document.querySelector('.la-swing-scrub'); if(scrub) scrub.value=i;
}
function laSwingStop(){
  if(_laSwingPlay.raf && typeof window!=='undefined' && window.cancelAnimationFrame) window.cancelAnimationFrame(_laSwingPlay.raf);
  _laSwingPlay.raf=null; _laSwingPlay.holdUntil=0; _laSwingPlay.shown=null; _laSwingPlay.coUp=false;
  const btn=document.querySelector('.la-swing-play'); if(btn) btn.textContent='▶ Replay';
}
// A ten-second sweep from the first kickoff, evenly along the axis; the clock pauses on each
// swing while its highlight shows, the way a broadcast lingers on the replay.
function laSwingReplay(ev){
  try{ ev.stopPropagation(); }catch(e){}
  const b=_laSwing.last; if(!b || b.series.length<2) return;
  if(_laSwingPlay.raf){ laSwingStop(); laSwingCalloutHide(); laSwingShow(b.series.length-1, true); return; }   // a second tap skips to now
  const btn=document.querySelector('.la-swing-play'); if(btn) btn.textContent='■ Skip to now';
  const reduce = typeof window!=='undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dur = reduce ? 1 : _laSwingPlay.dur, hold = reduce ? 0 : _laSwingPlay.hold;
  _laSwingPlay.t0=performance.now(); _laSwingPlay.lastNow=_laSwingPlay.t0; _laSwingPlay.holdUntil=0; _laSwingPlay.shown=new Set();
  laSwingCalloutHide();
  const frame=(now)=>{
    if(!document.querySelector('.la-swing-svg')){ laSwingStop(); return; }   // the card repainted under us
    if(now<_laSwingPlay.holdUntil){ _laSwingPlay.t0+=now-_laSwingPlay.lastNow; _laSwingPlay.lastNow=now; _laSwingPlay.raf=requestAnimationFrame(frame); return; }
    _laSwingPlay.lastNow=now;
    if(_laSwingPlay.coUp){ _laSwingPlay.coUp=false; laSwingCalloutHide(); }   // its hold is over: the sweep moves on without it
    const f=Math.min(1, (now-_laSwingPlay.t0)/dur);
    let lo=0, hi=b.series.length-1;
    while(lo<hi){ const mid=(lo+hi)>>1; if(laSwingX(b.windows, b.series[mid].t)<f) lo=mid+1; else hi=mid; }
    laSwingShow(lo, f>=1);
    const k=b.keys.find(k=>!_laSwingPlay.shown.has(k) && laSwingX(b.windows, k.t)<=f);
    if(k){ _laSwingPlay.shown.add(k); laSwingCallout(k); _laSwingPlay.holdUntil=now+hold; _laSwingPlay.coUp=true; }
    if(f<1) _laSwingPlay.raf=requestAnimationFrame(frame); else { laSwingStop(); setTimeout(laSwingCalloutHide, 1800); }
  };
  _laSwingPlay.raf=requestAnimationFrame(frame);
}
function laSwingScrub(v){
  laSwingStop();
  const b=_laSwing.last; if(!b) return;
  const i=Number(v)||0; laSwingShow(i, i>=b.series.length-1);
  const k=b.keys.find(k=>k.i===i);
  if(k) laSwingCallout(k); else laSwingCalloutHide();
}
function laSwingToggle(){ laState.swingHide=!laState.swingHide; if(typeof _laInsRerender==='function') _laInsRerender(); }
