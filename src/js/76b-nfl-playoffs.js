// ═════════════════════════════════════════════════════════════════════════════
// NFL playoff picture — "if the season ended today"
// ═════════════════════════════════════════════════════════════════════════════
// Standings, seeds and the bracket from the season's own results (the games.csv the week
// rails already read: weekOpponentMap), with ties broken the way the league breaks them.
// Nothing is fetched here beyond that one schedule file.
//
// The NFL procedure, as implemented:
//   division ties     head-to-head · division record · common games · conference record ·
//                     strength of victory · strength of schedule · combined points rank in
//                     the conference · in the league · net points in common games · net
//                     points in all games
//   wild-card ties    only the best club of each division stays in · head-to-head (for three
//                     or more: only a sweep, either way) · conference record · common games
//                     (four at least) · strength of victory · strength of schedule · the two
//                     points ranks · net points in conference games · in all games
//   whenever a step separates SOME clubs but not all, the survivors start again at step one.
//   Division winners are seeds 1–4 by the wild-card procedure; the best of the rest follow.
// Net touchdowns and the coin toss are not in the data: a tie that survives everything above
// is left in alphabetical order and says so.
//
// A FINISHED season is not a picture at all: once the bracket is set the page shows the
// playoffs as they were played (nflPostseason, below) — every game, its score, the champion.
//
// CLINCHED and ELIMINATED are deliberately conservative — decided on records alone, never on
// a tiebreak that could still turn — so the picture never promises what a later week can take
// away. A club can be mathematically in or out a week before this says so.

const NFLPO_STEP_LABEL = {
  h2h:'head-to-head', sweep:'head-to-head sweep', div:'division record', common:'record in common games',
  conf:'conference record', sov:'strength of victory', sos:'strength of schedule',
  confRank:'points rank in the conference', allRank:'points rank in the league',
  netCommon:'net points in common games', netConf:'net points in conference games', netAll:'net points',
  divOrder:'division standing', coin:'unbroken (coin toss)',
};
function nflpoSeedCount(season){ return Number(season)>=2020 ? 7 : 6; }
function nflpoSeasonGames(season){ return Number(season)>=2021 ? 17 : 16; }

// ── Standings ────────────────────────────────────────────────────────────────
function nflpoTeams(season){
  const s=String(season||'');
  if(typeof SIDEBAR_DIVISIONS==='undefined' || typeof weekOpponentMap!=='function') return null;
  const T={}; let any=false;
  SIDEBAR_DIVISIONS.forEach(d=>{
    const conf=String(d.title).split(' ')[0];
    (d.teams||[]).forEach(code=>{
      const byWeek=weekOpponentMap(code, s);
      const t={code, conf, div:d.title, games:[], w:0, l:0, t:0, left:0, pf:0, pa:0};
      if(byWeek){
        any=true;
        Object.keys(byWeek).forEach(wk=>{
          const g=byWeek[wk]; if(!g || !g.opp) return;
          const opp=String(g.opp).toUpperCase();
          if(g.res){
            t.games.push({wk:Number(wk), opp, res:g.res, pf:Number(g.pf)||0, pa:Number(g.pa)||0});
            if(g.res==='W') t.w++; else if(g.res==='L') t.l++; else t.t++;
            t.pf+=Number(g.pf)||0; t.pa+=Number(g.pa)||0;
          } else t.left++;
        });
      }
      T[code]=t;
    });
  });
  if(!any) return null;
  return T;
}
function _nflpoPct(w,l,t){ const g=w+l+t; return g ? (w+0.5*t)/g : 0; }
function _nflpoRec(team, keep){
  let w=0,l=0,t=0,pf=0,pa=0;
  team.games.forEach(g=>{ if(keep && !keep(g)) return; if(g.res==='W') w++; else if(g.res==='L') l++; else t++; pf+=g.pf; pa+=g.pa; });
  return {w,l,t,g:w+l+t,pct:_nflpoPct(w,l,t),net:pf-pa};
}

// ── Tiebreak steps: each returns {code: value} (higher is better) or null when it cannot apply ──
function _nflpoSteps(T){
  const codes=Object.keys(T);
  const rankOf=(pool)=>{       // 1 = best; ties share the better rank
    const byPf=[...pool].sort((a,b)=>T[b].pf-T[a].pf), byPa=[...pool].sort((a,b)=>T[a].pa-T[b].pa);
    const r={}; pool.forEach(c=>{ r[c]=byPf.findIndex(x=>T[x].pf===T[c].pf)+byPa.findIndex(x=>T[x].pa===T[c].pa)+2; });
    return r;
  };
  const confRanks={}, allRanks=rankOf(codes);
  ['AFC','NFC'].forEach(cf=>Object.assign(confRanks, rankOf(codes.filter(c=>T[c].conf===cf))));
  const commonOpps=(grp)=>{
    const sets=grp.map(c=>new Set(T[c].games.map(g=>g.opp)));
    return [...sets[0]].filter(o=>!grp.includes(o) && sets.every(s=>s.has(o)));
  };
  const val=(grp, f)=>{ const o={}; grp.forEach(c=>{ o[c]=f(T[c]); }); return o; };
  return {
    h2h:(grp)=>{            // record in the games among these clubs
      const recs=grp.map(c=>_nflpoRec(T[c], g=>grp.includes(g.opp)));
      if(recs.some(r=>!r.g)) return null;
      const o={}; grp.forEach((c,i)=>{ o[c]=recs[i].pct; }); return o;
    },
    sweep:(grp)=>{          // three or more, wild card: only a clean sweep counts, either way
      const o={}; let hit=false;
      grp.forEach(c=>{
        const others=grp.filter(x=>x!==c);
        const vs=others.map(x=>_nflpoRec(T[c], g=>g.opp===x));
        if(vs.every(r=>r.g>0 && r.l===0 && r.t===0)){ o[c]=1; hit=true; }
        else if(vs.every(r=>r.g>0 && r.w===0 && r.t===0)){ o[c]=-1; hit=true; }
        else o[c]=0;
      });
      return hit ? o : null;
    },
    div:(grp)=>val(grp, t=>_nflpoRec(t, g=>T[g.opp] && T[g.opp].div===t.div).pct),
    conf:(grp)=>val(grp, t=>_nflpoRec(t, g=>T[g.opp] && T[g.opp].conf===t.conf).pct),
    common:(grp, min)=>{
      const opps=commonOpps(grp); if(!opps.length) return null;
      const recs=grp.map(c=>_nflpoRec(T[c], g=>opps.includes(g.opp)));
      if(min && recs.some(r=>r.g<min)) return null;
      const o={}; grp.forEach((c,i)=>{ o[c]=recs[i].pct; }); return o;
    },
    sov:(grp)=>val(grp, t=>{ let w=0,l=0,ti=0; t.games.forEach(g=>{ if(g.res!=='W' || !T[g.opp]) return; w+=T[g.opp].w; l+=T[g.opp].l; ti+=T[g.opp].t; }); return _nflpoPct(w,l,ti); }),
    sos:(grp)=>val(grp, t=>{ let w=0,l=0,ti=0; t.games.forEach(g=>{ if(!T[g.opp]) return; w+=T[g.opp].w; l+=T[g.opp].l; ti+=T[g.opp].t; }); return _nflpoPct(w,l,ti); }),
    confRank:(grp)=>val(grp, t=>-confRanks[t.code]),
    allRank:(grp)=>val(grp, t=>-allRanks[t.code]),
    netCommon:(grp)=>{ const opps=commonOpps(grp); if(!opps.length) return null; return val(grp, t=>_nflpoRec(t, g=>opps.includes(g.opp)).net); },
    netConf:(grp)=>val(grp, t=>_nflpoRec(t, g=>T[g.opp] && T[g.opp].conf===t.conf).net),
    netAll:(grp)=>val(grp, t=>t.pf-t.pa),
  };
}
const NFLPO_DIV_ORDER = ['h2h','div','common','conf','sov','sos','confRank','allRank','netCommon','netAll'];
const NFLPO_WC_ORDER  = ['h2h','conf','common','sov','sos','confRank','allRank','netConf','netAll'];

// The best club of a tied group, and the step that decided it.
function _nflpoBreak(grp, mode, ctx){
  if(grp.length===1) return {winner:grp[0], step:null};
  const {T, steps, divRank}=ctx;
  if(mode==='wc'){
    // Clubs of one division are settled by the division's own order first: only its best stays in.
    const best={};
    grp.forEach(c=>{ const d=T[c].div; if(best[d]==null || divRank[c]<divRank[best[d]]) best[d]=c; });
    const kept=grp.filter(c=>best[T[c].div]===c);
    if(kept.length<grp.length){
      if(kept.length===1) return {winner:kept[0], step:'divOrder'};
      const r=_nflpoBreak(kept, mode, ctx);
      return {winner:r.winner, step:r.step||'divOrder'};
    }
  }
  const order=(mode==='div') ? NFLPO_DIV_ORDER : NFLPO_WC_ORDER;
  for(const name of order){
    let key=name, v;
    if(name==='h2h' && mode==='wc' && grp.length>2){ key='sweep'; v=steps.sweep(grp); }
    else if(name==='common') v=steps.common(grp, mode==='wc' ? 4 : 0);
    else v=steps[name](grp);
    if(!v) continue;
    const mx=Math.max(...grp.map(c=>v[c]));
    const top=grp.filter(c=>Math.abs(v[c]-mx)<1e-9);
    if(top.length===grp.length) continue;             // nobody separated: next step
    if(top.length===1) return {winner:top[0], step:key};
    const r=_nflpoBreak(top, mode, ctx);              // some fell away: the rest start over
    return {winner:r.winner, step:r.step||key};
  }
  return {winner:[...grp].sort()[0], step:'coin'};
}
// A full order: best record first; every tie at the top is broken, the winner placed, and the
// rest start again — the league's "the procedure is repeated" rule.
function _nflpoOrder(list, mode, ctx){
  const T=ctx.T, left=[...list], out=[];
  const pct=(c)=>_nflpoPct(T[c].w, T[c].l, T[c].t);
  while(left.length){
    const mx=Math.max(...left.map(pct));
    const grp=left.filter(c=>Math.abs(pct(c)-mx)<1e-9);
    const r=_nflpoBreak(grp, mode, ctx);
    out.push({code:r.winner, step:grp.length>1 ? r.step : null, over:grp.length>1 ? grp.filter(c=>c!==r.winner) : []});
    left.splice(left.indexOf(r.winner), 1);
  }
  return out;
}

// ── The picture ──────────────────────────────────────────────────────────────
var _nflpoMemo={};
function nflPlayoffPicture(season){
  const s=String(season||'');
  const T=nflpoTeams(s); if(!T) return null;
  const codes=Object.keys(T);
  const played=codes.reduce((a,c)=>a+T[c].games.length, 0)/2;
  const sig=`${s}:${played}`;
  if(_nflpoMemo.sig===sig) return _nflpoMemo.pic;
  const steps=_nflpoSteps(T);
  const ctx={T, steps, divRank:{}};
  const divs={};
  codes.forEach(c=>{ (divs[T[c].div]=divs[T[c].div]||[]).push(c); });
  const divOrder={}, divWhy={};
  Object.keys(divs).forEach(d=>{ divOrder[d]=_nflpoOrder(divs[d], 'div', ctx); divOrder[d].forEach((r,i)=>{ ctx.divRank[r.code]=i; divWhy[r.code]=r; }); });
  const G=nflpoSeasonGames(s), nSeeds=nflpoSeedCount(s);
  const best=(c)=>(T[c].w+T[c].left+0.5*T[c].t)/Math.max(1, T[c].w+T[c].l+T[c].t+T[c].left);
  const worst=(c)=>(T[c].w+0.5*T[c].t)/Math.max(1, T[c].w+T[c].l+T[c].t+T[c].left);
  const conferences=['AFC','NFC'].map(cf=>{
    const cdivs=Object.keys(divs).filter(d=>d.startsWith(cf));
    const winners=cdivs.map(d=>divOrder[d][0].code);
    const top=_nflpoOrder(winners, 'wc', ctx);
    const rest=_nflpoOrder(codes.filter(c=>T[c].conf===cf && !winners.includes(c)), 'wc', ctx);
    const all=top.concat(rest);
    const confCodes=codes.filter(c=>T[c].conf===cf);
    const lastIn=all[nSeeds-1] ? T[all[nSeeds-1].code] : null;
    const rows=all.map((r,i)=>{
      const t=T[r.code], c=r.code;
      const rivals=divs[t.div].filter(x=>x!==c);
      const others=confCodes.filter(x=>x!==c);
      // Clinched the division: no division rival can even match this record.
      const clDiv=rivals.every(x=>best(x) < worst(c)-1e-9);
      // Clinched a berth: count every club that could still finish level or better, plus one
      // champion for each other division none of them comes from. Fewer than the field = in.
      const ahead=others.filter(x=>best(x) >= worst(c)-1e-9);
      const aheadDivs=new Set(ahead.map(x=>T[x].div));
      const extra=cdivs.filter(d=>d!==t.div && !aheadDivs.has(d)).length;
      const clBerth=clDiv || (ahead.length+extra < nSeeds);
      // Out: cannot win the division, and enough clubs that are not division champions are
      // already out of reach for the wild cards.
      const noDiv=rivals.some(x=>worst(x) > best(c)+1e-9);
      const beyond=others.filter(x=>worst(x) > best(c)+1e-9);
      const beyondNonChamps=beyond.length-new Set(beyond.map(x=>T[x].div)).size;
      const out=noDiv && beyondNonChamps >= (nSeeds-4);
      // The top seed: the best record in the conference, beyond anyone's reach.
      const clTop=others.every(x=>best(x) < worst(c)-1e-9);
      const seed=i<nSeeds ? i+1 : null;
      const status = t.left===0 && played>0 ? (seed ? (i<4?'division':'berth') : 'out')
                   : clTop ? 'top' : clDiv ? 'division' : clBerth ? 'berth' : out ? 'out' : (seed ? 'in' : 'hunt');
      const gb = lastIn ? ((lastIn.w-t.w)+(t.l-lastIn.l))/2 : 0;
      return {code:c, seed, pos:i+1, w:t.w, l:t.l, t:t.t, left:t.left, pct:_nflpoPct(t.w,t.l,t.t), div:t.div,
              divWinner:i<4, divPos:ctx.divRank[c]+1, status, gb, step:r.step, over:r.over,
              divStep:divWhy[c].step, divOver:divWhy[c].over,
              divRec:_nflpoRec(t, g=>T[g.opp] && T[g.opp].div===t.div), confRec:_nflpoRec(t, g=>T[g.opp] && T[g.opp].conf===t.conf)};
    });
    return {conf:cf, rows, seeds:rows.slice(0, nSeeds), hunt:rows.slice(nSeeds).filter(r=>r.status!=='out'), out:rows.slice(nSeeds).filter(r=>r.status==='out')};
  });
  const done=codes.every(c=>T[c].left===0) && played>0;
  const pic={season:s, conferences, nSeeds, games:G, played, done,
             week:Math.max(0, ...codes.map(c=>Math.max(0, ...T[c].games.map(g=>g.wk))))};
  _nflpoMemo={sig, pic};
  return pic;
}

// ── View ─────────────────────────────────────────────────────────────────────
const NFLPO_STATUS = {
  top:['Clinched #1 seed','po-clinch'], division:['Clinched division','po-clinch'], berth:['Clinched berth','po-clinch'],
  in:['In, not clinched','po-in'], hunt:['In the hunt','po-hunt'], out:['Eliminated','po-out'],
};
function _nflpoRecTxt(r){ return `${r.w}-${r.l}${r.t?`-${r.t}`:''}`; }
function _nflpoWhy(r){
  const out=[];
  // A division leader's first tiebreak is the one that made it the leader.
  if(r.divWinner && r.divStep && r.divOver && r.divOver.length) out.push(`leads the ${r.div} over ${r.divOver.join(', ')} on ${NFLPO_STEP_LABEL[r.divStep]||r.divStep}`);
  if(r.step && r.over && r.over.length) out.push(`ahead of ${r.over.join(', ')} on ${NFLPO_STEP_LABEL[r.step]||r.step}`);
  return out.join(' · ');
}
function _nflpoTeamHTML(r, opts){
  const o=opts||{};
  const name=(typeof teamDisplayName==='function') ? teamDisplayName(r.code) : r.code;
  const logo=(typeof NFL_LOGO==='function') ? `<img class="po-logo" src="${NFL_LOGO(r.code)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '';
  const [label, cls]=NFLPO_STATUS[r.status]||['',''];
  const why=_nflpoWhy(r);
  const tip=[`${name} · ${_nflpoRecTxt(r)}`, `division ${_nflpoRecTxt(r.divRec)} · conference ${_nflpoRecTxt(r.confRec)}`, r.divWinner?`${r.div} leader`:`${r.div}, ${typeof ordinal==='function'?ordinal(r.divPos):r.divPos}`, why].filter(Boolean).join('\n');
  const jump=(!o.nojump && typeof tcGotoTeamProjections==='function') ? ` onclick="tcGotoTeamProjections('${r.code}')"` : '';
  return `<div class="po-team ${cls}${o.home?' po-home':''}" title="${escAttr(tip)}"${jump}>
    <span class="po-seed">${r.seed||''}</span>${logo}<span class="po-name"><b>${escHtml(r.code)}</b><span class="po-rec">${_nflpoRecTxt(r)}</span></span>
    ${o.pill===false?'':`<span class="po-pill ${cls}">${escHtml(o.short ? label.replace('Clinched ','✓ ').replace('In, not clinched','in') : label)}</span>`}</div>`;
}
function _nflpoConfHTML(cf, pic){
  const S=cf.seeds, by=(n)=>S[n-1];
  const n=pic.nSeeds;
  // Seven seeds: one bye, 2v7 · 3v6 · 4v5. Six (2019 and before): two byes, 3v6 · 4v5. The NFL
  // re-seeds, so everything past the wild-card round is drawn from the reader's picks (76c).
  const cfg={ id:`nfl-${pic.season}-${cf.conf}`, n, byes:n===7?1:2, reseed:true,
    rounds:[{label:'Wild card'},{label:'Divisional'},{label:`${cf.conf} Championship`}] };
  const nameOf=(k)=>by(k) ? by(k).code : `#${k}`;
  const bracket=bkPickedHTML(cfg, (k, ctx)=> by(k) ? _nflpoTeamHTML(by(k), {short:true, pill:ctx.round===0, nojump:true}) : '', {championLabel:`${cf.conf} champion`, nameOf:(k)=> by(k) ? by(k).code : ''});
  const scen=bkScenariosHTML(cfg, nameOf, 'Divisional round');
  const whys=cf.seeds.map(r=>{ const w=_nflpoWhy(r); return w ? `<li><b>${r.seed}. ${escHtml(r.code)}</b> ${escHtml(w)}</li>` : ''; }).join('');
  const lastIn=S[S.length-1];
  // Close enough to matter (two games or fewer) get a row; the rest are alive only on paper.
  const close=cf.hunt.filter(r=>r.gb<=2), longs=cf.hunt.filter(r=>r.gb>2);
  const hunt=close.map(r=>{
    const gb=r.gb<=0 ? 'level' : `${Number.isInteger(r.gb)?r.gb:r.gb.toFixed(1)} back`;
    const why=_nflpoWhy(r);
    return `<div class="po-hunt-row">${_nflpoTeamHTML(r, {pill:false})}<span class="po-gb">${gb}</span><span class="po-left">${r.left} left</span>${r.gb<=0 && lastIn?`<span class="po-note">same record as ${escHtml(lastIn.code)} — loses the tiebreak</span>`:(why?`<span class="po-note">${escHtml(why)}</span>`:'')}</div>`;
  }).join('');
  const outs=cf.out.map(r=>`<span class="po-out-chip" title="${escAttr(_nflpoRecTxt(r))}">${escHtml(r.code)} <small>${_nflpoRecTxt(r)}</small></span>`).join('');
  return `<div class="card po-conf">
    <div class="po-conf-h">${cf.conf}<span>${pic.done?'final seeding':'if the season ended today'}</span></div>
    ${bracket}
    ${scen}
    ${whys?`<ul class="po-whys">${whys}</ul>`:''}
    ${hunt?`<div class="po-sub-h">Sniffin' it <span>outside the field, within two games of ${lastIn?`the #${lastIn.seed} seed`:'the line'}</span></div><div class="po-hunt-list">${hunt}</div>`:(pic.done?'':`<div class="po-sub-h">Sniffin' it <span>nobody is within two games of the field</span></div>`)}
    ${longs.length?`<div class="po-sub-h">Long shots <span>not eliminated yet, more than two games back</span></div><div class="po-outs">${longs.map(r=>`<span class="po-out-chip po-long-chip" title="${escAttr(`${Number.isInteger(r.gb)?r.gb:r.gb.toFixed(1)} back · ${r.left} left`)}">${escHtml(r.code)} <small>${_nflpoRecTxt(r)}</small></span>`).join('')}</div>`:''}
    ${outs?`<div class="po-sub-h">Eliminated</div><div class="po-outs">${outs}</div>`:''}
  </div>`;
}
// ── The playoffs as they were played ─────────────────────────────────────────
// Once the bracket is set the season's own games say who met whom and how it ended, so the
// page stops asking "what if" and shows the results: every round with its score, the two
// conference champions and the Super Bowl. Seeds still come from the standings above — the
// league publishes none in the schedule file — and a club the standings did not seed (a
// tiebreak this page cannot see: net touchdowns, a coin toss) is drawn without a number
// rather than with a wrong one.
//   → {season, rounds:{WC,DIV,CON,SB:[game]}, played, total, done, champion, runnerUp}
//     game: {type, home, away, hs, as, played, winner, loser, conf, date, neutral, ot}
function nflPostseason(season){
  const s=String(season||'');
  const games=(typeof postseasonGames==='function') ? postseasonGames(s) : [];
  if(!games.length) return null;
  const confOf={};
  if(typeof SIDEBAR_DIVISIONS!=='undefined') SIDEBAR_DIVISIONS.forEach(d=>(d.teams||[]).forEach(c=>{ confOf[c]=String(d.title).split(' ')[0]; }));
  const rounds={WC:[], DIV:[], CON:[], SB:[]};
  let played=0;
  games.forEach(g=>{
    if(!rounds[g.type]) return;
    const done=g.played && g.hs!==g.as;
    const winner=done ? (g.hs>g.as ? g.home : g.away) : null;
    if(done) played++;
    rounds[g.type].push(Object.assign({}, g, {played:done, winner, loser:done ? (winner===g.home ? g.away : g.home) : null,
      conf:g.type==='SB' ? null : (confOf[g.home]||confOf[g.away]||null)}));
  });
  const sb=rounds.SB[0]||null;
  const total=games.filter(g=>rounds[g.type]).length;
  return {season:s, rounds, played, total, done:!!(sb && sb.played), champion:sb && sb.played ? sb.winner : null, runnerUp:sb && sb.played ? sb.loser : null};
}
// Every club the playoffs have sent home, by the round it lost in — what the draft order
// reads once the games are real. null until the whole bracket has been played.
function nflPostseasonLosers(season){
  const po=nflPostseason(season);
  if(!po || !po.done) return null;
  const all=['WC','DIV','CON'].every(k=>po.rounds[k].length && po.rounds[k].every(g=>g.played));
  if(!all) return null;
  return {wc:po.rounds.WC.map(g=>g.loser), div:po.rounds.DIV.map(g=>g.loser), conf:po.rounds.CON.map(g=>g.loser), sb:[po.runnerUp, po.champion]};
}
const NFLPO_ROUND_LABEL = {WC:'Wild card', DIV:'Divisional', CON:'Championship', SB:'Super Bowl'};
function _nflpoRoman(n){
  let v=Math.floor(Number(n)||0), out='';
  [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']].forEach(([k,r])=>{ while(v>=k){ out+=r; v-=k; } });
  return out;
}
// Super Bowl I closed the 1966 season.
function nflSuperBowlName(season){ const n=Number(season)-1965; return n>0 ? `Super Bowl ${_nflpoRoman(n)}` : 'Super Bowl'; }
function _nflpoDate(iso){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso||'')); if(!m) return '';
  return `${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(m[2])-1]||''} ${Number(m[3])}, ${m[1]}`;
}
// One club in a played (or scheduled) game: seed, logo, code, record, and the score.
function _nflpoResultSide(code, g, rowOf, opts){
  const o=opts||{};
  const r=rowOf[code]||null;
  const name=(typeof teamDisplayName==='function') ? teamDisplayName(code) : code;
  const logo=(typeof NFL_LOGO==='function') ? `<img class="po-logo" src="${NFL_LOGO(code)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '';
  const pts=g && g.played ? (code===g.home ? g.hs : g.as) : null;
  const won=!!(g && g.played && g.winner===code), lost=!!(g && g.played && g.winner!==code);
  const tip=[`${name}${r?` · ${_nflpoRecTxt(r)}`:''}`, r && r.seed ? `${r.divWinner?`${r.div} champion`:'wild card'} · #${r.seed} seed` : '',
    g && g.played ? `${won?'won':'lost'} ${Math.max(g.hs,g.as)}-${Math.min(g.hs,g.as)}${g.ot?' in overtime':''}${g.date?` · ${_nflpoDate(g.date)}`:''}` : (g && g.date ? `scheduled ${_nflpoDate(g.date)}` : '')].filter(Boolean).join('\n');
  const jump=(typeof advGotoTeam==='function') ? ` onclick="advGotoTeam('${code}')"` : '';
  return `<div class="bk-side ${o.bye||won?'bk-win':''}${won?' po-won':''}${lost?' bk-lose':''}"><div class="po-team po-res" title="${escAttr(tip)}"${jump}>
    <span class="po-seed">${r && r.seed ? r.seed : ''}</span>${logo}<span class="po-name"><b>${escHtml(code)}</b>${o.full?`<span class="po-rec">${escHtml(name)}</span>`:(r?`<span class="po-rec">${_nflpoRecTxt(r)}</span>`:'')}</span>
    ${pts!=null?`<span class="po-pts">${pts}</span>`:''}</div></div>`;
}
function _nflpoGameItem(g, rowOf){
  // The better seed on top, as the bracket above it is drawn; a gold border when it lost.
  const seedOf=(c)=>(rowOf[c] && rowOf[c].seed) || 99;
  const order=[g.home, g.away].sort((a,b)=>seedOf(a)-seedOf(b));
  const upset=g.played && seedOf(g.winner)>seedOf(g.loser);
  return {cls:(upset?'bk-upset':'')+(g.played?'':' bk-open'), sides:order.map(c=>_nflpoResultSide(c, g, rowOf))};
}
function _nflpoOpenItem(label){
  return {cls:'bk-open', sides:[`<div class="bk-side bk-maybe"><div class="bk-maybe-l">${escHtml(label)}</div><div class="bk-maybe-w">to be decided</div></div>`]};
}
function _nflpoConfResultsHTML(cf, pic, po){
  const rowOf={}; cf.rows.forEach(r=>{ rowOf[r.code]=r; });
  const of=(k)=>po.rounds[k].filter(g=>g.conf===cf.conf).sort((a,b)=>((rowOf[a.home]&&rowOf[a.home].seed)||99)-((rowOf[b.home]&&rowOf[b.home].seed)||99));
  const wc=of('WC'), dv=of('DIV'), cn=of('CON');
  // A club with a week off: seeded, and in nobody's wild-card game.
  const inWc=new Set(wc.flatMap(g=>[g.home, g.away]));
  const byes=wc.length ? cf.seeds.filter(r=>!inWc.has(r.code)).slice(0, pic.nSeeds===7?1:2) : [];
  const rounds=[
    {label:'Wild card', items:byes.map(r=>({bye:true, sides:[_nflpoResultSide(r.code, null, rowOf, {bye:true})]})).concat(wc.map(g=>_nflpoGameItem(g, rowOf)))},
    {label:'Divisional', items:dv.length ? dv.map(g=>_nflpoGameItem(g, rowOf)) : [_nflpoOpenItem('Wild card winners')]},
    {label:`${cf.conf} Championship`, items:cn.length ? cn.map(g=>_nflpoGameItem(g, rowOf)) : [_nflpoOpenItem('Divisional winners')]},
  ];
  // No champion column: the title game names him, and three columns fit a card without scrolling.
  const title=cn[0] && cn[0].played ? cn[0].winner : null;
  const bracket=bkDraw(rounds, {reseed:true});
  const whys=cf.seeds.map(r=>{ const w=_nflpoWhy(r); return w ? `<li><b>${r.seed}. ${escHtml(r.code)}</b> ${escHtml(w.replace(/^leads the/, 'won the'))}</li>` : ''; }).join('');
  const missed=cf.rows.slice(pic.nSeeds).map(r=>`<span class="po-out-chip" title="${escAttr(`${(typeof teamDisplayName==='function')?teamDisplayName(r.code):r.code} · ${r.div}, ${typeof ordinal==='function'?ordinal(r.divPos):r.divPos}`)}">${escHtml(r.code)} <small>${_nflpoRecTxt(r)}</small></span>`).join('');
  return `<div class="card po-conf po-conf-final">
    <div class="po-conf-h">${cf.conf}<span>${title?`${escHtml((typeof teamDisplayName==='function')?teamDisplayName(title):title)} won the conference`:'as played so far'}</span></div>
    ${bracket}
    ${whys?`<details class="bk-more po-seedwhy"><summary>How the seeds were decided</summary><ul class="po-whys">${whys}</ul></details>`:''}
    ${missed?`<div class="po-sub-h">Missed the playoffs</div><div class="po-outs">${missed}</div>`:''}
  </div>`;
}
function _nflpoSuperBowlHTML(pic, po){
  const sb=po.rounds.SB[0];
  const rowOf={}; pic.conferences.forEach(cf=>cf.rows.forEach(r=>{ rowOf[r.code]=r; }));
  const title=nflSuperBowlName(pic.season);
  if(!sb){
    return `<div class="card po-sb po-sb-open"><div class="po-conf-h">${escHtml(title)}<span>the two conference champions</span></div><div class="po-empty po-sb-wait">Decided once both conference title games are played.</div></div>`;
  }
  const name=(c)=>(typeof teamDisplayName==='function') ? teamDisplayName(c) : c;
  const order=sb.played ? [sb.winner, sb.loser] : [sb.away, sb.home];
  const line=sb.played
    ? `<div class="po-sb-line"><span class="po-sb-cup">🏆</span><b>${escHtml(name(sb.winner))}</b> are the ${escHtml(pic.season)} champions<span>${sb.hs>sb.as?sb.hs:sb.as}–${sb.hs>sb.as?sb.as:sb.hs} over ${escHtml(name(sb.loser))}${sb.ot?' in overtime':''}</span></div>`
    : `<div class="po-sb-line"><b>${escHtml(name(sb.away))}</b> v <b>${escHtml(name(sb.home))}</b></div>`;
  return `<div class="card po-sb${sb.played?' po-sb-done':''}">
    <div class="po-conf-h">${escHtml(title)}<span>${escHtml(_nflpoDate(sb.date))}</span></div>
    ${line}
    <div class="bk-game po-sb-game${sb.played?' bk-champ-card':' bk-open'}">${order.map(c=>_nflpoResultSide(c, sb, rowOf, {full:true})).join('')}</div>
  </div>`;
}
function renderNflPostseason(pic, po){
  const s=pic.season;
  const name=(c)=>(typeof teamDisplayName==='function') ? teamDisplayName(c) : c;
  const stage=po.done ? `final · ${name(po.champion)} won ${nflSuperBowlName(s)}`
    : po.played ? `in progress · ${po.played} of ${pic.nSeeds===7?13:11} games played` : 'the bracket is set';
  const head=`<div class="po-head"><b>${escHtml(s)} NFL playoffs</b><span>${escHtml(stage)} · ${pic.nSeeds} seeds a conference</span></div>`;
  const note=`<div class="la-note la-note-min">${po.done?'The playoffs as they were played':'The playoffs so far'}: every game and its score from the season's own results. A gold border marks an upset by seed; the NFL re-seeds after each round, so the top seed left always meets the lowest. Seeds are the four division winners by record, then the best ${pic.nSeeds-4} of the rest, ties broken in the league's order. Hover a team for its record and the result; tap it for the team's page.</div>`;
  return `${head}${_nflpoSuperBowlHTML(pic, po)}<div class="po-grid">${pic.conferences.map(cf=>_nflpoConfResultsHTML(cf, pic, po)).join('')}</div>${note}`;
}
function renderNflPlayoffPicture(season){
  const s=String(season||'');
  const pic=nflPlayoffPicture(s);
  if(!pic){
    if(typeof ensureWeeklyOppSchedule==='function'){
      const p=ensureWeeklyOppSchedule(s);
      if(p && p.then) p.then(ok=>{ if(ok && typeof _sosChartTab!=='undefined' && _sosChartTab==='playoffs' && typeof renderSharpLeague==='function') renderSharpLeague(); });
    }
    return `<div class="card po-empty">Loading the ${escHtml(s)} schedule…</div>`;
  }
  if(!pic.played) return `<div class="card po-empty">The ${escHtml(s)} playoff picture starts once games are in the books.</div>`;
  // The regular season is over and the bracket exists: show what happened, not what could.
  const po=pic.done ? nflPostseason(s) : null;
  if(po) return renderNflPostseason(pic, po);
  const head=`<div class="po-head"><b>${escHtml(s)} NFL playoff picture</b><span>${pic.done?`final regular-season standings · ${pic.nSeeds} seeds a conference`:`through week ${pic.week} · seeded by the NFL's tiebreakers · ${pic.nSeeds} seeds a conference`}</span></div>`;
  const note=`<div class="la-note la-note-min">Seeds: the four division winners by record, then the best ${pic.nSeeds-4} of the rest. Ties are broken in the league's order — head-to-head, division or conference record, common games, strength of victory, strength of schedule, points ranks, net points. Hover a team for its records and the step that placed it. Clinched and Eliminated are called on records alone, so a club can be mathematically in or out slightly before it says so here. The bracket names nobody a winner: a faint slot lists who could still land there, and because the NFL re-seeds each round that depends on every game. Tap a team to advance it and the later rounds fill in.</div>`;
  return `${head}<div class="po-grid">${pic.conferences.map(cf=>_nflpoConfHTML(cf, pic)).join('')}</div>${note}`;
}
