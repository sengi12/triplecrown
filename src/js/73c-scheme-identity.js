// ═════════════════════════════════════════════════════════════════════════════
// Identity — the Playbook's sixth tab: what a team IS, as a wheel
// ═════════════════════════════════════════════════════════════════════════════
// Sixteen traits in four families, each wedge filled to the team's league percentile, for
// either side of the ball and for any stretch of weeks: the season to date, the last four,
// or one game. The idea is the NFL's Next Gen Stats "team identity" chart. The numbers are
// not theirs: NGS reads run schemes and route breaks off player tracking, which nobody
// publishes, so every trait here is one the public data can count every week (see
// src/nflverse/identity.py: play-by-play, FTN charting, snap counts).
// Data: NFLVERSE[season].identity = {weeks, off:{dens, traits:[[key, family, label, den, kind]]},
//   def:{…}, teams:{TEAM:{off:{wk:[dens…, numerators…]}, def:{…}}}}. Only counts ship; the
// window's values and the 32-team ranks are summed and ranked here, which is what makes the
// week slider free.
let _identSide = 'off';
let _identDrag = null;            // [lo, hi] while a thumb of the week card is down
let _identPick = null;            // the trait whose week-by-week line is open

const _IDENT_FAMILY_COLOR = ['#3f76c4', '#c9552f', '#2f8f6b', '#8a5fb5'];
// the wheel has room for eight characters beside a wedge; the list spells the trait out
const _IDENT_SHORT = {
  off:{wr:'WR SETS', te:'TE SETS', rb:'BACKS', uc:'UNDER C', proe:'PASS +/-', pa:'PLAY ACT', motion:'MOTION', tempo:'TEMPO',
       screen:'SCREENS', mid:'MIDDLE', air10:'10+ AIR', oop:'ON MOVE', inside:'INSIDE', tackle:'OFF TKL', edge:'EDGE', qbrun:'QB RUNS'},
  def:{dl:'LINEMEN', lb:'BACKERS', db:'DBs', box:'BOX', blitz:'BLITZ', heavy:'6+ RUSH', blitz3:'3RD BLTZ', drop8:'3-MAN',
       proe:'PASS +/-', mid:'MIDDLE', air10:'10+ AIR', pa:'PLAY ACT', stack:'STACKED', light:'LIGHT', inside:'INSIDE', edge:'EDGE'},
};
const _IDENT_DEN_WORDS = {
  off:{snaps:'per snap', plays:'of plays', xp:'against the expected pass rate', ch:'of charted plays', chdb:'of dropbacks', att:'of throws', runs:'of designed runs'},
  def:{snaps:'per snap', boxn:'per charted play', rushed:'of pass rushes', rushed3:'of third-down pass rushes', chdb:'of dropbacks faced', att:'of throws faced', runs:'of designed runs faced', chruns:'of runs faced', xp:'against the expected pass rate'},
};

function _schemeIdentityBlock(season){
  const b=(typeof NFLVERSE!=='undefined' && NFLVERSE && season && NFLVERSE[String(season)] && NFLVERSE[String(season)].identity) || null;
  return (b && b.teams && b.off && b.def && Array.isArray(b.weeks) && b.weeks.length) ? b : null;
}
function _schemeHasIdentity(season, team){
  const b=_schemeIdentityBlock(season);
  if(!b) return false;
  return team ? !!b.teams[String(team).toUpperCase()] : true;
}
// the newest season that carries the block (the tab opens there, whatever season was showing)
function _schemeIdentitySeason(team){
  const all=(typeof _schemeAllSeasons==='function') ? _schemeAllSeasons() : [];
  return all.find(s=>_schemeHasIdentity(s, team)) || null;
}

// The weeks on the wheel. The window is the TEAM's shared week filter (05-week-range.js) — the
// one its Passing / Receiving / Rushing tabs and its Adv Metrics card use — so a span set
// here is the span there, and the card is the same card: two thumbs, the opponents on the
// rail, a tap on a game to pick it. Picked games win over the span; either is cut to the
// weeks the block has.
function _identWeeks(blk, team, season){
  const all=blk.weeks.slice().sort((a,b)=>a-b);
  const picks=(typeof weekPicks==='function') ? weekPicks(team, season) : new Set();
  if(picks.size){ const w=all.filter(x=>picks.has(x)); if(w.length) return w; }
  const r=(typeof getSharedWeekRange==='function') ? getSharedWeekRange(team, season) : [1,18];
  const w=all.filter(x=>x>=r[0] && x<=r[1]);
  return w.length ? w : all;
}
// {TEAM: [value per trait | null]} over the weeks: Σ numerator / Σ denominator.
function _identValues(blk, side, weeks){
  const meta=blk[side], nd=meta.dens.length, out={};
  for(const tm in blk.teams){
    const rows=(blk.teams[tm][side])||{};
    const sums=new Array(nd+meta.traits.length).fill(0); let seen=0;
    for(const w of weeks){ const r=rows[String(w)]; if(!r) continue; seen++; for(let i=0;i<sums.length;i++) sums[i]+=(+r[i]||0); }
    if(!seen) continue;
    out[tm]=meta.traits.map((t,i)=>{ const d=sums[t[3]]; return d>0 ? sums[nd+i]/d : null; });
  }
  return out;
}
// Per trait: {TEAM: {pct, rank, n}} — 100 is the most of it in the league, 0 the least; ties share.
function _identPercentiles(vals, nTraits){
  const out=[];
  for(let i=0;i<nTraits;i++){
    const have=Object.keys(vals).filter(tm=>vals[tm][i]!=null).map(tm=>[tm, vals[tm][i]]);
    const n=have.length, m={};
    for(const [tm, v] of have){
      let below=0, same=0, above=0;
      for(const [, o] of have){ if(o<v) below++; else if(o>v) above++; else same++; }
      m[tm]={pct: n>1 ? 100*(below+(same-1)/2)/(n-1) : 50, rank: above+1, n};
    }
    out.push(m);
  }
  return out;
}
function _identMedian(vals, i){
  const v=Object.values(vals).map(x=>x[i]).filter(x=>x!=null).sort((a,b)=>a-b);
  if(!v.length) return null;
  return v.length%2 ? v[(v.length-1)/2] : (v[v.length/2-1]+v[v.length/2])/2;
}
// How alike two teams are: 100 less the average gap between their percentiles.
function _identSimilar(pcts, team, k){
  const mine=pcts.map(m=>m[team] ? m[team].pct : null);
  const teams=new Set(); pcts.forEach(m=>Object.keys(m).forEach(t=>teams.add(t)));
  const out=[];
  for(const tm of teams){
    if(tm===team) continue;
    let gap=0, n=0;
    pcts.forEach((m,i)=>{ if(mine[i]!=null && m[tm]){ gap+=Math.abs(mine[i]-m[tm].pct); n++; } });
    if(n>=Math.ceil(pcts.length/2)) out.push({team:tm, sim:100-gap/n});
  }
  return out.sort((a,b)=>b.sim-a.sim).slice(0, k||3);
}
function _identFmt(v, kind){
  if(v==null || Number.isNaN(+v)) return '—';
  if(kind==='avg') return (+v).toFixed(2);
  if(kind==='pp'){ const x=(+v)*100; return `${x>=0?'+':'−'}${Math.abs(x).toFixed(1)} pp`; }
  return `${((+v)*100).toFixed(1)}%`;
}
function _identOrd(n){ return (typeof _schemeOrdinal==='function') ? _schemeOrdinal(n) : String(n); }
function _identPctLabel(p){ return _identOrd(Math.max(1, Math.min(99, Math.round(p)))); }
function _identWindowLabel(weeks){
  if(!weeks.length) return '';
  return weeks.length===1 ? `Week ${weeks[0]}` : `Weeks ${weeks[0]}–${weeks[weeks.length-1]}`;
}

// The wheel. `cells` = one per trait: {key, family (0–3), short, label, pct|null, ghost|null}.
function _identWheelSVG(cells, opts){
  const o=opts||{}, W=380, H=336, cx=190, cy=168, r0=36, R=120, n=cells.length;
  const step=360/n, pad=1.3, famGap=3.2;
  const pt=(r, deg)=>{ const a=(deg-90)*Math.PI/180; return [cx+r*Math.cos(a), cy+r*Math.sin(a)]; };
  const f=(x)=>x.toFixed(1);
  const wedge=(ra, rb, a0, a1)=>{ const [x0,y0]=pt(rb,a0), [x1,y1]=pt(rb,a1), [x2,y2]=pt(ra,a1), [x3,y3]=pt(ra,a0);
    return `M${f(x0)} ${f(y0)}A${rb} ${rb} 0 0 1 ${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}A${ra} ${ra} 0 0 0 ${f(x3)} ${f(y3)}Z`; };
  const per=n/4;
  let tracks='', fills='', nums='', ticks='', labels='', hits='';
  cells.forEach((c,i)=>{
    const first=(i%per===0), last=(i%per===per-1);
    const a0=i*step+(first?famGap:pad), a1=(i+1)*step-(last?famGap:pad), mid=(a0+a1)/2;
    const col=_IDENT_FAMILY_COLOR[c.family%4];
    tracks+=`<path d="${wedge(r0, R, a0, a1)}" class="id-track"/>`;
    if(c.pct!=null){
      const rf=r0+(R-r0)*Math.max(4, Math.min(100, c.pct))/100;
      fills+=`<path d="${wedge(r0, rf, a0, a1)}" fill="${col}"${o.pick===c.key?' class="id-on"':''}/>`;
      const inside=c.pct>=34, [tx,ty]=pt(inside ? rf-11 : rf+10, mid);
      nums+=`<text x="${f(tx)}" y="${f(ty+3.4)}" class="id-pct${inside?' in':''}">${Math.max(1, Math.min(99, Math.round(c.pct)))}</text>`;
    }
    if(c.ghost!=null){
      const rg=r0+(R-r0)*Math.max(4, Math.min(100, c.ghost))/100, [gx0,gy0]=pt(rg,a0), [gx1,gy1]=pt(rg,a1);
      ticks+=`<path d="M${f(gx0)} ${f(gy0)}A${f(rg)} ${f(rg)} 0 0 1 ${f(gx1)} ${f(gy1)}" class="id-ghost"/>`;
    }
    const [lx,ly]=pt(R+8, mid), side=Math.sin((mid-90+90)*Math.PI/180);   // sin(mid): right half > 0
    const anchor=Math.abs(side)<0.2 ? 'middle' : (side>0 ? 'start' : 'end');
    const dy=(mid>90 && mid<270) ? 8 : 0;
    labels+=`<text x="${f(lx)}" y="${f(ly+dy+1)}" text-anchor="${anchor}" class="id-lbl${o.pick===c.key?' on':''}">${escHtml(c.short)}</text>`;
    const tip=c.pct==null ? `${c.label}: not counted yet` : `${c.label}: ${c.value} · ${_identPctLabel(c.pct)} percentile`;
    hits+=`<path d="${wedge(r0, R+22, i*step, (i+1)*step)}" class="id-hit" data-ident-trait="${escAttr(c.key)}" onclick="_schemeIdentitySet('pick','${escAttr(c.key)}')"><title>${escHtml(tip)}</title></path>`;
  });
  // the 50th-percentile ring, and the family names on the quarter arcs
  const r50=r0+(R-r0)/2;
  const ring=`<circle cx="${cx}" cy="${cy}" r="${r50}" class="id-ring"/>`;
  // the family names sit in the four corners, each beside its quarter, with its ink as a swatch
  const fams=(o.families||[]).map((name,q)=>{
    const right=(q===0 || q===1), top=(q===0 || q===3), x=right ? W-4 : 4, y=top ? 11 : H-5;
    const sx=right ? x-7.2*name.length-13 : x;
    return `<rect x="${f(sx)}" y="${y-8}" width="8" height="8" fill="${_IDENT_FAMILY_COLOR[q]}" stroke="#000" stroke-width="1"/><text x="${right?x:x+13}" y="${y}" text-anchor="${right?'end':'start'}" class="id-fam">${escHtml(name.toUpperCase())}</text>`;
  }).join('');
  const hub=`<circle cx="${cx}" cy="${cy}" r="${r0-5}" class="id-hub"/><text x="${cx}" y="${cy-1}" text-anchor="middle" class="id-hub-a">${escHtml(o.hub||'')}</text><text x="${cx}" y="${cy+11}" text-anchor="middle" class="id-hub-b">${escHtml(o.hubSub||'')}</text>`;
  return `<svg class="id-wheel" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escAttr(o.aria||'Team identity wheel')}">${tracks}${fills}${ring}${ticks}${nums}${fams}${labels}${hub}${hits}</svg>`;
}

// One trait across the weeks: the team's game-by-game value, the league's median as a rule.
function _identTrendSVG(blk, side, team, ti, weeksOn){
  const meta=blk[side], t=meta.traits[ti], kind=t[4], all=blk.weeks.slice().sort((a,b)=>a-b);
  const pts=[], meds=[];
  for(const w of all){
    const vals=_identValues(blk, side, [w]);
    const v=vals[team] ? vals[team][ti] : null;
    pts.push(v); meds.push(_identMedian(vals, ti));
  }
  const have=pts.concat(meds).filter(v=>v!=null);
  if(have.length<2) return '';
  const lo=Math.min(...have), hi=Math.max(...have), span=(hi-lo)||1;
  const W=340, H=92, L=8, Rr=8, T=10, B=18, x=(i)=>L+(W-L-Rr)*(all.length>1 ? i/(all.length-1) : .5), y=(v)=>T+(H-T-B)*(1-(v-lo)/span);
  const line=(arr)=>{ let d='', pen=false; arr.forEach((v,i)=>{ if(v==null){ pen=false; return; } d+=`${pen?'L':'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen=true; }); return d; };
  const on=new Set(weeksOn);
  const band=weeksOn.length ? `<rect x="${(x(all.indexOf(weeksOn[0]))-5).toFixed(1)}" y="${T-6}" width="${(x(all.indexOf(weeksOn[weeksOn.length-1]))-x(all.indexOf(weeksOn[0]))+10).toFixed(1)}" height="${H-T-B+12}" class="id-band"/>` : '';
  const dots=pts.map((v,i)=> v==null ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${on.has(all[i])?4:3}" class="id-dot${on.has(all[i])?' on':''}"><title>Week ${all[i]}: ${escHtml(_identFmt(v, kind))} · league median ${escHtml(_identFmt(meds[i], kind))}</title></circle>`).join('');
  const wk=all.map((w,i)=> (all.length<=10 || i%2===0 || i===all.length-1) ? `<text x="${x(i).toFixed(1)}" y="${H-4}" text-anchor="middle" class="id-wk">${w}</text>` : '').join('');
  return `<svg class="id-trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escAttr(t[2])} by week">${band}<path d="${line(meds)}" class="id-med"/><path d="${line(pts)}" class="id-line"/>${dots}${wk}</svg>`;
}

function _identStamp(rank, n){
  if(rank==null) return '';
  const cls=rank<=Math.ceil(n/4) ? ' hi' : (rank>n-Math.ceil(n/4) ? ' lo' : '');
  return `<span class="tn-rank${cls}">${_identOrd(rank)} of ${n}</span>`;
}

// Everything under the controls, for the state in _ident*.
function _schemeIdentityBody(team, season){
  const blk=_schemeIdentityBlock(season);
  if(!blk) return '';
  const side=_identSide, meta=blk[side], traits=meta.traits;
  const weeks=_identWeeks(blk, team, season);
  const vals=_identValues(blk, side, weeks), pcts=_identPercentiles(vals, traits.length);
  const seasonWeeks=blk.weeks.slice().sort((a,b)=>a-b);
  const whole=(weeks.length===seasonWeeks.length);
  const ghostP=whole ? null : _identPercentiles(_identValues(blk, side, seasonWeeks), traits.length);
  const families=[]; traits.forEach(t=>{ if(!families.includes(t[1])) families.push(t[1]); });
  const tmName=(typeof teamDisplayName==='function') ? teamDisplayName(team) : team;
  const sideWord=side==='off' ? 'offense' : 'defense';
  if(!vals[team]){
    return `<div class="scheme-empty">${escHtml(tmName)} did not play in ${escHtml(_identWindowLabel(weeks).toLowerCase())}.</div>`;
  }
  const rows=traits.map((t,i)=>{ const p=pcts[i][team]||null; return {i, key:t[0], fam:families.indexOf(t[1]), famName:t[1], label:t[2], den:meta.dens[t[3]], kind:t[4],
    v:vals[team][i], pct:p?p.pct:null, rank:p?p.rank:null, n:p?p.n:0, med:_identMedian(vals, i)}; });
  const short=_IDENT_SHORT[side]||{};
  const pick=rows.find(r=>r.key===_identPick) || null;
  const wheel=_identWheelSVG(rows.map(r=>({key:r.key, family:r.fam, short:short[r.key]||r.label, label:r.label, pct:r.pct, value:_identFmt(r.v, r.kind),
    ghost:(ghostP && ghostP[r.i][team]) ? ghostP[r.i][team].pct : null})),
    {families, pick:pick&&pick.key, hub:team, hubSub:side==='off'?'OFFENSE':'DEFENSE', aria:`${tmName} ${sideWord} identity, ${_identWindowLabel(weeks)}: sixteen traits by league percentile`});
  const ghostNote=whole ? '' : '<span class="id-key"><i class="g"></i>season to date</span>';
  const wheelCard=`<div class="tn-card id-wheel-card"><div class="id-resize" title="Drag to resize · double-click to reset" onpointerdown="_schemeIdentityResizeStart(event)" ondblclick="_schemeIdentityResizeReset()"></div><div class="tn-h">${escHtml(tmName)} ${sideWord} <small>${escHtml(_identWindowLabel(weeks))} · wedge = league percentile</small></div>
    ${wheel}<div class="id-keys"><span class="id-key"><i class="r"></i>50th percentile</span>${ghostNote}<span class="id-key">tap a wedge for its weeks</span></div></div>`;

  // the trait in focus: its number, where that ranks, and its line across the weeks
  const words=(_IDENT_DEN_WORDS[side]||{});
  const focus=pick || rows.filter(r=>r.pct!=null).sort((a,b)=>b.pct-a.pct)[0] || null;
  const focusCard=focus ? `<div class="tn-card"><div class="tn-h"><span><i class="id-sw" style="background:${_IDENT_FAMILY_COLOR[focus.fam%4]}"></i>${escHtml(focus.label)}</span><small>${escHtml(focus.famName)} · week by week</small></div>
    <div class="tn-stamp"><b>${escHtml(_identFmt(focus.v, focus.kind))}</b><span class="lbl">${escHtml(words[focus.den]||'')}</span>${_identStamp(focus.rank, focus.n)}</div>
    <div class="tn-line">League median ${escHtml(_identFmt(focus.med, focus.kind))} over the same ${weeks.length===1?'week':'weeks'} · ${_identPctLabel(focus.pct)} percentile</div>
    ${_identTrendSVG(blk, side, team, focus.i, weeks)}
    <div class="id-keys"><span class="id-key"><i class="l"></i>${escHtml(team)}, each game</span><span class="id-key"><i class="m"></i>league median</span><span class="id-key"><i class="b"></i>weeks on the wheel</span></div></div>` : '';

  const ranked=rows.filter(r=>r.pct!=null).sort((a,b)=>b.pct-a.pct);
  const sigRow=(r)=>`<div class="id-row" onclick="_schemeIdentitySet('pick','${escAttr(r.key)}')"><span class="lbl"><i class="id-sw" style="background:${_IDENT_FAMILY_COLOR[r.fam%4]}"></i>${escHtml(r.label)}</span><b>${escHtml(_identFmt(r.v, r.kind))}</b>${_identStamp(r.rank, r.n)}</div>`;
  const sigCard=`<div class="tn-card"><div class="tn-h">Signature <small>what sets this ${sideWord} apart</small></div>
    <div class="id-sub">Leans on</div>${ranked.slice(0,4).map(sigRow).join('')}
    <div class="id-sub">Stays away from</div>${ranked.slice(-3).reverse().map(sigRow).join('')}</div>`;

  const sim=_identSimilar(pcts, team, 4);
  const simCard=sim.length ? `<div class="tn-card id-sim"><div class="tn-h">Most similar ${side==='off'?'offenses':'defenses'} <small>100 less the average percentile gap</small></div>
    ${sim.map(s=>`<div class="id-row" onclick="openTeamCoachingScheme('${escAttr(s.team)}',{tab:'identity',season:'${escAttr(String(season))}',from:'identity'})"><span class="lbl">${escHtml((typeof teamDisplayName==='function')?teamDisplayName(s.team):s.team)}</span><div class="id-simbar"><div style="width:${Math.max(0,Math.min(100,s.sim)).toFixed(0)}%"></div></div><b>${s.sim.toFixed(0)}%</b></div>`).join('')}</div>` : '';

  // the table under the picture: every trait spelled out, with the league beside it
  const listRows=rows.map(r=>`<div class="id-row${pick&&pick.key===r.key?' on':''}" onclick="_schemeIdentitySet('pick','${escAttr(r.key)}')"><span class="lbl"><i class="id-sw" style="background:${_IDENT_FAMILY_COLOR[r.fam%4]}"></i>${escHtml(r.label)}</span><div class="id-simbar"><div style="width:${r.pct==null?0:Math.max(2,r.pct).toFixed(0)}%;background:${_IDENT_FAMILY_COLOR[r.fam%4]}"></div></div><b>${escHtml(_identFmt(r.v, r.kind))}<small>lg ${escHtml(_identFmt(r.med, r.kind))}</small></b>${_identStamp(r.rank, r.n)}</div>`).join('');
  const listCard=`<div class="tn-card id-list"><div class="tn-h">All sixteen <small>value · league median · rank (1st = most of it)</small></div>${listRows}</div>`;
  const ww=_identWheelWidth();
  return `<div class="tn-grid id-grid${ww?' id-sized':''}${ww && _identWheelTwoUp(ww, _identGridWidth())?' id-two':''}"${ww?` style="--id-wheel-w:${ww}px"`:''}>${wheelCard}${focusCard}${sigCard}${simCard}${listCard}</div>`;
}

function _identPlayed(blk){ return Math.max(1, Math.max.apply(null, blk.weeks)); }
function _schemeIdentityWeekCard(blk, team, season){
  if(typeof weekRangeCardHTML!=='function' || typeof getSharedWeekRange!=='function') return '';
  const [lo,hi]=_identDrag || getSharedWeekRange(team, season);
  const maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(season) : 18;
  const played=Math.min(maxWk, _identPlayed(blk));
  const picks=(typeof weekPicks==='function') ? weekPicks(team, season) : new Set();
  // the opponents load once per season; the card redraws itself when they land
  if(typeof weekOpponentMap==='function' && !weekOpponentMap(team, season) && typeof ensureWeeklyOppSchedule==='function'){
    try{ const pr=ensureWeeklyOppSchedule(season); if(pr && pr.then) pr.then(ok=>{ if(ok) _schemeIdentityRefresh(); }, ()=>{}); }catch(e){}
  }
  const rail=(typeof renderWeekOpponentRail==='function') ? renderWeekOpponentRail(team, season, 'wr-opp-adv') : '';
  return weekRangeCardHTML({
    team, season, lo, hi, maxWk, played,
    active:(lo>1 || hi<maxWk && hi<played || picks.size>0),
    idPrefix:'id-wr',
    onDrag:(which)=>`_schemeIdentityWeekDrag('${which}',this.value)`,
    onCommit:'_schemeIdentityWeekCommit()',
    onReset:'_schemeIdentityWeekReset()',
    rail: rail || ((typeof renderWeekNumberRail==='function') ? renderWeekNumberRail('wr-week-adv', {season}) : ''),
  });
}
function _schemeIdentityControls(blk, team, season){
  const chip=(v, label)=>`<button type="button" class="id-chip${_identSide===v?' on':''}" data-ident-side="${v}" onclick="_schemeIdentitySet('side','${v}')">${label}</button>`;
  return `<div class="id-controls">
    <div class="id-seg" role="group" aria-label="Side of the ball">${chip('off','Offense')}${chip('def','Defense')}</div>
    <button type="button" class="id-chip id-last4" onclick="_schemeIdentityLast(4)">Last 4 weeks</button>
  </div>
  <div id="schemeIdentWeeks">${_schemeIdentityWeekCard(blk, team, season)}</div>`;
}
function _identCtx(){
  const season=(typeof schemeSeason!=='undefined' && schemeSeason!=null) ? String(schemeSeason) : '';
  const team=String((typeof schemeTeam!=='undefined' && schemeTeam) || '').toUpperCase();
  const blk=_schemeIdentityBlock(season);
  return (blk && team) ? {blk, team, season} : null;
}
// Redraw the wheel's body and its week card for the state as it stands. Also what the shared
// week card calls after a game is picked or cleared on its rail (05-week-range.js).
function _schemeIdentityRefresh(){
  if(typeof document==='undefined' || typeof schemeOverlayOpen==='undefined' || !schemeOverlayOpen || schemeViewTab!=='identity') return;
  const c=_identCtx(); if(!c) return;
  const body=document.getElementById('schemeIdentBody');
  if(body) body.innerHTML=_schemeIdentityBody(c.team, c.season);
  const wk=document.getElementById('schemeIdentWeeks');
  if(wk) wk.innerHTML=_schemeIdentityWeekCard(c.blk, c.team, c.season);
}
// A thumb moving: only the card's own numbers and fill follow, as on every other week card.
function _schemeIdentityWeekDrag(which, val){
  const c=_identCtx(); if(!c) return;
  const maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(c.season) : 18;
  const played=Math.min(maxWk, _identPlayed(c.blk));
  const cur=_identDrag || getSharedWeekRange(c.team, c.season);
  let lo=Math.min(cur[0], played), hi=Math.min(cur[1], played);
  const n=Math.max(1, Math.min(played, parseInt(val,10)||1));
  if(which==='lo') lo=Math.min(n, hi); else hi=Math.max(n, lo);
  _identDrag=[lo,hi];
  if(typeof document==='undefined') return;
  const loEl=document.getElementById(`id-wr-lo-${c.team}`); if(loEl) loEl.textContent=lo;
  const hiEl=document.getElementById(`id-wr-hi-${c.team}`); if(hiEl) hiEl.textContent=hi;
  const fill=document.getElementById(`id-wr-fill-${c.team}`), span=Math.max(1, maxWk-1);
  if(fill){ fill.style.left=((lo-1)/span*100)+'%'; fill.style.right=((maxWk-hi)/span*100)+'%'; }
}
// Set the team's shared span. Where the team's own tabs are showing this season their
// filtered data follows (applyWeekRange / resetWeekRange), exactly as from the Adv card.
function _identSetRange(lo, hi){
  const c=_identCtx(); if(!c) return;
  _identDrag=null;
  const maxWk=(typeof tcSeasonMaxWeek==='function') ? tcSeasonMaxWeek(c.season) : 18;
  const whole=(lo<=1 && hi>=Math.min(maxWk, _identPlayed(c.blk)));
  setSharedWeekRange(c.team, c.season, whole?1:lo, whole?18:hi);
  if(typeof setSharedWeekPicks==='function') setSharedWeekPicks(c.team, c.season, null);
  const drives=(typeof _weekPickDrivesProj==='function') && _weekPickDrivesProj(c.team, c.season);
  if(drives){
    try{
      userProj[c.team].weekPick=null;
      if(whole){ if(typeof resetWeekRange==='function') resetWeekRange(c.team); }
      else if(typeof applyWeekRange==='function') applyWeekRange(c.team, lo, hi);
    }catch(e){}
  }
  _schemeIdentityRefresh();
}
function _schemeIdentityWeekCommit(){
  const c=_identCtx(); if(!c) return;
  const next=_identDrag || getSharedWeekRange(c.team, c.season);
  _identSetRange(next[0], next[1]);
}
function _schemeIdentityWeekReset(){ _identSetRange(1, 18); }
function _schemeIdentityLast(n){
  const c=_identCtx(); if(!c) return;
  const all=c.blk.weeks.slice().sort((a,b)=>a-b), last=all.slice(-n);
  _identSetRange(last[0], last[last.length-1]);
}

// Offense / defense, or a wedge tapped.
function _schemeIdentitySet(key, value){
  if(key==='side'){ if(value!==_identSide) _identPick=null; _identSide=(value==='def') ? 'def' : 'off'; }
  else if(key==='pick') _identPick=(_identPick===value) ? null : value;
  if(typeof document==='undefined') return;
  const c=_identCtx(); if(!c) return;
  const body=document.getElementById('schemeIdentBody');
  if(body) body.innerHTML=_schemeIdentityBody(c.team, c.season);
  const wrap=body && body.parentNode;
  if(wrap && wrap.querySelectorAll) wrap.querySelectorAll('[data-ident-side]').forEach(b=>b.classList.toggle('on', b.getAttribute('data-ident-side')===_identSide));
}

// The Identity tab for the team in the modal's season (p.season).
function _schemeRenderIdentity(p){
  const team=String((p && p.team) || (typeof schemeTeam!=='undefined' && schemeTeam) || '').toUpperCase();
  const season=String((p && p.season) || '');
  const blk=_schemeIdentityBlock(season);
  const live=(typeof TC_SEASON!=='undefined' && TC_SEASON && String(TC_SEASON.year)===season);
  const about=(typeof _schemeInfoTip==='function') ? _schemeInfoTip('Identity', `Sixteen traits a side of the ball can be known by, each wedge filled to where the team ranks in the league over the weeks chosen: 99 is the most of that trait, 1 the least. More is not better; it is a picture of style, not quality. The idea is the NFL's Next Gen Stats team identity chart. The traits are not the same as theirs: NGS reads run schemes and route breaks from player tracking, which is not published, so these are the ones the public data counts every week. Play-by-play (nightly): pass rate over expected, no-huddle, air yards, the third of the field thrown to, the gap run through, quarterback carries. FTN charting (about 48 hours after a game): motion, play action, screens, under center, out of the pocket, rushers sent, the box. Snap counts: receivers, tight ends and backs per snap; linemen, linebackers and defensive backs per snap (a 3-4 outside linebacker is listed as a linebacker). "Passes faced" and the run-defense gaps are what opponents chose to do against this defense. Similar teams: 100 less the average gap between the two teams' sixteen percentiles.`) : '';
  if(!blk || !blk.teams[team]){
    const why=season ? `No identity counts for ${escHtml(team)} in ${escHtml(season)}.` : 'Identity builds from the season\'s play-by-play once games are in the books.';
    return `<div class="scheme-insights-wrap scheme-tend scheme-ident"><div class="scheme-insights-head"><span class="scheme-insights-pill">Identity${season?` · ${escHtml(season)}`:''}</span>${about}</div><div class="scheme-empty">${why}</div></div>`;
  }
  const pend=[blk.has_ftn===false ? 'FTN charting' : '', blk.has_snaps===false ? 'snap counts' : ''].filter(Boolean);
  const warn=pend.length ? `<span class="scheme-insights-pill warn">${escHtml(pend.join(' + '))} ${live ? 'pending' : 'not available for this season'}</span>` : '';
  const head=`<div class="scheme-insights-head"><span><span class="scheme-insights-pill${live?' neutral':''}">Identity · ${escHtml(season)}${live?' · live':''}</span>${about}${warn}</span><span class="scheme-insights-sample">${blk.weeks.length} weeks · ${Object.keys(blk.teams).length} teams ranked</span></div>`;
  return `<div class="scheme-insights-wrap scheme-tend scheme-ident">${head}${_schemeIdentityControls(blk, team, season)}<div id="schemeIdentBody">${_schemeIdentityBody(team, season)}</div></div>`;
}

// ── Resizable wheel (desktop) ──────────────────────────────────────────────────────────────
// The wheel card's right edge drags; the grid's first column takes the width and the other
// cards reflow into what is left. The width is remembered, and a double-click gives it back.
const IDENT_WHEEL_KEY='tc_ident_wheel_w', IDENT_WHEEL_MIN=300, IDENT_REST_MIN=340, IDENT_THREE_MIN=640;
function _identWheelWidth(){
  try{ const v=parseInt(localStorage.getItem(IDENT_WHEEL_KEY),10); return v>=IDENT_WHEEL_MIN ? v : 0; }catch(e){ return 0; }
}
function _identWheelClamp(w, gridW){
  const max=Math.max(IDENT_WHEEL_MIN, (gridW||0)-IDENT_REST_MIN);
  return Math.round(Math.max(IDENT_WHEEL_MIN, Math.min(max, w)));
}
// Past this the two cards beside the wheel no longer fit side by side: they stack in one column
// and the wheel runs the height of both.
function _identWheelTwoUp(w, gridW){ return (gridW||0)-w < IDENT_THREE_MIN; }
function _identGridWidth(){
  if(typeof document!=='undefined'){
    const g=document.querySelector && document.querySelector('.scheme-ident .id-grid');
    if(g && g.clientWidth) return g.clientWidth;
  }
  const vw=(typeof window!=='undefined' && window.innerWidth) || 1280;
  return Math.min(1120, vw*0.95)-70;
}
function _schemeIdentityResizeStart(e){
  const h=e.currentTarget||e.target, grid=h.closest('.id-grid'), card=h.closest('.id-wheel-card');
  if(!grid || !card) return;
  e.preventDefault();
  const x0=e.clientX, w0=card.getBoundingClientRect().width;
  let w=w0;
  try{ h.setPointerCapture(e.pointerId); }catch(_){}
  grid.classList.add('id-resizing');
  const move=(ev)=>{
    w=_identWheelClamp(w0+(ev.clientX-x0), grid.clientWidth);
    grid.classList.add('id-sized'); grid.classList.toggle('id-two', _identWheelTwoUp(w, grid.clientWidth));
    grid.style.setProperty('--id-wheel-w', w+'px');
  };
  const up=()=>{
    h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
    grid.classList.remove('id-resizing');
    if(w!==w0){ try{ localStorage.setItem(IDENT_WHEEL_KEY, String(w)); }catch(_){} }
  };
  h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
}
function _schemeIdentityResizeReset(){
  try{ localStorage.removeItem(IDENT_WHEEL_KEY); }catch(_){}
  if(typeof document==='undefined') return;
  const grid=document.querySelector('.scheme-ident .id-grid');
  if(grid){ grid.classList.remove('id-sized'); grid.classList.remove('id-two'); grid.style.removeProperty('--id-wheel-w'); }
}
