// ═════════════════════════════════════════════════════════════════════════════
// A drawn playoff bracket — shared by the NFL picture (76b) and a fantasy league's (99g)
// ═════════════════════════════════════════════════════════════════════════════
// One engine, two ways a bracket can run:
//   re-seeded   after every round the best seed left meets the worst seed left (the NFL, and a
//               fantasy league that sets it). Who meets whom past the first round depends on
//               who wins, so the later rounds are drawn from PICKS.
//   fixed       the standard tree: winners follow the lines.
// A pick is the reader's: every game starts on the better seed ("chalk") and a tap on the other
// side advances it instead, and everything after redraws — which is how the bracket answers
// "who would they play if…". Picks are kept per bracket for the session, never stored.
//
// bkCompute(cfg) → rounds of games    cfg: {id, n, byes, reseed, rounds:[{label, sub}]}
// bkScenarios(cfg) → for a re-seeded bracket, who each top club would meet next and what has
//                    to happen for it (every first-round outcome is walked; ≤ 5 games)
// bkDraw(rounds, opts) → the columns and connector lines (also used for a bracket that is
//                    already being played, where nothing is a pick)

var _bkPicks = {};
function bkPick(id, key, seed){
  const p=(_bkPicks[id]=_bkPicks[id]||{});
  p[key]=Number(seed);
  bkRerender();
}
function bkReset(id){ delete _bkPicks[id]; bkRerender(); }
function bkHasPicks(id){ return !!(_bkPicks[id] && Object.keys(_bkPicks[id]).length); }
// Whichever surface the bracket is on redraws itself.
function bkRerender(){
  if(typeof currentPhase!=='undefined' && currentPhase==='League'){
    if(typeof laRerenderKeepScroll==='function') return laRerenderKeepScroll();
    if(typeof renderLeagueAnalyzer==='function') return renderLeagueAnalyzer();
  }
  if(typeof tcPreserveViewScroll==='function' && typeof renderSharpLeague==='function') return tcPreserveViewScroll(()=>renderSharpLeague(), ['.bk']);
  if(typeof renderSharpLeague==='function') return renderSharpLeague();
}
function _bkOrder(size){            // [1,8,4,5,2,7,3,6]: neighbours meet
  let o=[1,2];
  while(o.length<size){ const n=o.length*2; o=o.flatMap(s=>[s, n+1-s]); }
  return o;
}
function bkCompute(cfg, picksOverride){
  const picks=picksOverride || _bkPicks[cfg.id] || {};
  const n=cfg.n, nR=cfg.rounds.length;
  const winner=(r, hi, lo)=>{
    const key=`${r}:${hi}-${lo}`, p=picks[key];
    const win=(p===hi || p===lo) ? p : hi;
    return {key, hi, lo, win, lose:win===hi?lo:hi, upset:win!==hi};
  };
  const rounds=[];
  if(cfg.reseed){
    let alive=Array.from({length:n},(_,i)=>i+1);
    for(let r=0;r<nR;r++){
      const sitting = r===0 ? alive.slice(0, cfg.byes||0) : [];
      const playing=alive.filter(s=>!sitting.includes(s));
      const games=[];
      for(let i=0;i<Math.floor(playing.length/2);i++) games.push(winner(r, playing[i], playing[playing.length-1-i]));
      rounds.push({ ...cfg.rounds[r], games, byes:sitting });
      alive=sitting.concat(games.map(g=>g.win)).sort((a,b)=>a-b);
    }
    return { rounds, champion:alive[0]||null, reseed:true };
  }
  let slots=_bkOrder(Math.pow(2, nR)).map(k=>k<=n ? k : null);
  for(let r=0;r<nR;r++){
    const games=[], next=[];
    for(let i=0;i<slots.length;i+=2){
      const a=slots[i], b=slots[i+1];
      if(a==null || b==null){ const s=(a==null)?b:a; games.push({bye:s, win:s}); next.push(s); continue; }
      const g=winner(r, Math.min(a,b), Math.max(a,b)); g.a=a; g.b=b; games.push(g); next.push(g.win);
    }
    rounds.push({ ...cfg.rounds[r], games, byes:[] });
    slots=next;
  }
  return { rounds, champion:slots[0]||null, reseed:false };
}
// Re-seeded only: walk every first-round outcome and say whom each top club would meet next.
function bkScenarios(cfg, nameOf){
  if(!cfg.reseed || cfg.rounds.length<2) return [];
  const base=bkCompute(cfg, {});
  const g0=base.rounds[0].games;
  if(!g0.length || g0.length>5) return [];
  const combos=[];
  for(let m=0;m<(1<<g0.length);m++){
    const picks={}, wins=[];
    g0.forEach((g,i)=>{ const w=(m>>i)&1 ? g.lo : g.hi; picks[g.key]=w; wins.push(w); });
    const next=bkCompute(cfg, picks).rounds[1].games;
    combos.push({wins, next});
  }
  // The clubs worth a line: the byes, then the better seed of each first-round game.
  const subjects=(base.rounds[0].byes||[]).concat(g0.map(g=>g.hi)).slice(0, 4);
  return subjects.map(seed=>{
    const own=g0.findIndex(g=>g.hi===seed || g.lo===seed);
    const live=combos.filter(c=> own<0 || c.wins[own]===seed);
    const byOpp={};
    live.forEach(c=>{
      const g=c.next.find(x=>x.hi===seed || x.lo===seed); if(!g) return;
      const opp=g.hi===seed ? g.lo : g.hi;
      (byOpp[opp]=byOpp[opp]||[]).push(c);
    });
    const cases=Object.keys(byOpp).map(Number).sort((a,b)=>b-a).map(opp=>{
      const set=byOpp[opp];
      // Results every one of these outcomes shares (the club's own game aside).
      const need=[];
      g0.forEach((g,i)=>{ if(i===own) return; const w=set[0].wins[i]; if(set.every(c=>c.wins[i]===w)) need.push({i, w}); });
      const exact=live.filter(c=>need.every(q=>c.wins[q.i]===q.w)).length===set.length;
      // The opponent's own win goes without saying; name the others.
      const say=need.filter(q=>q.w!==opp).map(q=>nameOf(q.w));
      const oppPlays=g0.some(g=>g.hi===opp || g.lo===opp);
      const when = !exact ? `in ${set.length} of ${live.length} outcomes`
        : (oppPlays ? (say.length ? `if ${nameOf(opp)} wins and so ${say.length>1?'do':'does'} ${_bkList(say)}` : `if ${nameOf(opp)} wins`)
                    : (say.length ? `if ${_bkList(say)} win${say.length>1?'':'s'}` : 'whatever happens'));
      return {opp, hosts:seed<opp, when};
    });
    return {seed, needsWin:own>=0, cases};
  }).filter(x=>x.cases.length);
}
function _bkList(a){ return a.length<=1 ? (a[0]||'') : `${a.slice(0,-1).join(', ')} and ${a[a.length-1]}`; }

// ── Drawing ──────────────────────────────────────────────────────────────────
// rounds: [{label, sub, items:[{sides:[html, …], bye:bool, cls}]}]; opts: {reseed, champion:html}
function bkDraw(rounds, opts){
  const o=opts||{};
  const cols=rounds.map((rd, ri)=>{
    const items=rd.items.map(it=>`<div class="bk-game${it.bye?' bk-bye':''}${it.cls?' '+it.cls:''}"${it.attrs||''}>${it.sides.join('')}${it.bye?'<div class="bk-byelbl">bye</div>':''}</div>`);
    let body;
    if(!o.reseed && items.length>1 && items.length%2===0){
      // Fixed: neighbours share an elbow into the game they feed.
      const pairs=[]; for(let i=0;i<items.length;i+=2) pairs.push(`<div class="bk-pair">${items[i]}${items[i+1]}</div>`);
      body=pairs.join('');
    } else {
      // Re-seeded: every game drops into one rail — where a winner lands depends on the rest.
      body=`<div class="bk-rail${items.length>1?' bk-rail-on':''}" style="--bk-n:${Math.max(1, items.length)}">${items.join('')}</div>`;
    }
    return `<div class="bk-round${ri===rounds.length-1 && !o.champion?' bk-last':''}"><div class="bk-h">${escHtml(rd.label)}${rd.sub?` <span>${escHtml(rd.sub)}</span>`:''}</div><div class="bk-games">${body}</div></div>`;
  }).join('');
  const champ=o.champion ? `<div class="bk-round bk-champ bk-last"><div class="bk-h">${escHtml(o.championLabel||'Champion')}</div><div class="bk-games"><div class="bk-rail" style="--bk-n:1"><div class="bk-game ${o.championOpen?'bk-open':'bk-champ-card'}">${o.champion}</div></div></div></div>` : '';
  return `<div class="bk-wrap"><div class="bk ${o.reseed?'bk-reseed':'bk-fixed'}">${cols}${champ}</div></div>`;
}
// ── The open bracket ─────────────────────────────────────────────────────────
// What is actually known. bkCompute answers "what if every unpicked game went to the better
// seed"; drawn as-is that reads like a prediction. bkOpen walks EVERY way the unpicked games
// could go and reports, for each slot of each game, the seeds that could end up in it. One seed
// means the slot is settled (a bye club, or the reader's picks decide it); several mean it is
// still open, and the drawing says who could land there instead of naming a winner.
//   → {rounds:[{label, sub, byes:[seed], games:[{top:[seeds], bot:[seeds], key, win}|{bye}]}], champion:[seeds], reseed}
// `top`/`bot` are the better/worse seed in a re-seeded bracket and the upper/lower feeder in a
// fixed one. key and win are set only when both clubs are known.
const BK_OPEN_CAP = 4096;
function bkOpen(cfg){
  const picks=_bkPicks[cfg.id] || {};
  const base=bkCompute(cfg, picks);
  const fixed=!base.reseed;
  const acc=base.rounds.map(rd=>rd.games.map(g=>g.bye!=null ? null : {top:new Set(), bot:new Set()}));
  const champ=new Set();
  let leaves=0;
  const sides=(g)=> fixed ? [g.a, g.b] : [g.hi, g.lo];
  const walk=(extra)=>{
    const all=Object.assign({}, picks, extra);
    const res=bkCompute(cfg, all);
    // The first game nobody has called: branch on it. Everything before it is settled, so
    // the two clubs in it are real.
    for(let r=0;r<res.rounds.length;r++) for(const g of res.rounds[r].games){
      if(g.bye!=null || all[g.key]===g.hi || all[g.key]===g.lo) continue;
      if(leaves>=BK_OPEN_CAP) return;
      walk(Object.assign({}, extra, {[g.key]:g.hi}));
      walk(Object.assign({}, extra, {[g.key]:g.lo}));
      return;
    }
    leaves++;
    res.rounds.forEach((rd, r)=>rd.games.forEach((g, i)=>{ if(g.bye!=null || !acc[r][i]) return; const [t, b]=sides(g); acc[r][i].top.add(t); acc[r][i].bot.add(b); }));
    if(res.champion!=null) champ.add(res.champion);
  };
  walk({});
  const srt=(set)=>[...set].sort((a,b)=>a-b);
  const rounds=base.rounds.map((rd, r)=>({label:rd.label, sub:rd.sub, byes:rd.byes||[], games:rd.games.map((g, i)=>{
    if(g.bye!=null) return {bye:g.bye};
    const top=srt(acc[r][i].top), bot=srt(acc[r][i].bot);
    if(top.length!==1 || bot.length!==1) return {top, bot, key:null, win:null};
    const hi=Math.min(top[0], bot[0]), lo=Math.max(top[0], bot[0]), key=`${r}:${hi}-${lo}`;
    const w=picks[key];
    return {top, bot, key, win:(w===hi || w===lo) ? w : null, upset:w===lo};
  })}));
  return {rounds, champion:srt(champ), reseed:base.reseed};
}
// The faint words in an open slot. Re-seeded: what the slot IS (the rule decides who fills it).
// Fixed: which game feeds it.
function _bkOpenLabel(open, r, i, which, cfg){
  if(open.reseed) return which==='top' ? (i===0 ? 'Best seed left' : 'Next-best seed left') : (i===0 ? 'Lowest seed left' : 'Next-lowest seed left');
  const prev=open.rounds[r-1], f=prev && prev.games[i*2+(which==='top'?0:1)];
  if(f && f.key) return `Winner of ${f.top[0]} v ${f.bot[0]}`;
  return prev ? `${prev.label} winner` : 'To be decided';
}
// A picked bracket: what is known → drawable rounds. sideHTML(seed, ctx) draws one club;
// opts.nameOf(seed) is the short name used in an open slot's "could be" line.
function bkPickedHTML(cfg, sideHTML, opts){
  const o=opts||{};
  const open=bkOpen(cfg);
  const nameOf=o.nameOf || ((s)=>`#${s}`);
  const maybe=(seeds, label)=>{
    const names=seeds.map(s=>`${s} ${nameOf(s)}`);
    // Named when the names fit on one line; counted when they would not.
    const joined=names.join(' · ');
    const who=(seeds.length<=2 || joined.length<=30) ? joined : `one of ${seeds.length} teams`;
    return `<div class="bk-side bk-maybe" title="${escAttr(`${label}: ${names.join(', ')}`)}"><div class="bk-maybe-l">${escHtml(label)}</div><div class="bk-maybe-w">${escHtml(who)}</div></div>`;
  };
  const rounds=open.rounds.map((rd, ri)=>{
    const items=[];
    rd.byes.forEach(s=>items.push({bye:true, sides:[`<div class="bk-side bk-win">${sideHTML(s, {round:ri, bye:true})}</div>`]}));
    rd.games.forEach((g, gi)=>{
      if(g.bye!=null){ items.push({bye:true, sides:[`<div class="bk-side bk-win">${sideHTML(g.bye, {round:ri, bye:true})}</div>`]}); return; }
      const side=(seeds, which)=>{
        if(seeds.length!==1) return maybe((open.reseed && which==='bot') ? [...seeds].reverse() : seeds, _bkOpenLabel(open, ri, gi, which, cfg));
        const s=seeds[0];
        const state=g.win==null ? 'bk-tbd' : (g.win===s ? 'bk-win' : 'bk-lose');
        return g.key
          ? `<div class="bk-side bk-pickable ${state}" onclick="bkPick('${escAttr(cfg.id)}','${g.key}',${s})" title="Tap to advance">${sideHTML(s, {round:ri, win:g.win===s})}</div>`
          : `<div class="bk-side bk-tbd" title="Waiting on an opponent">${sideHTML(s, {round:ri, win:false})}</div>`;
      };
      items.push({cls:(g.upset?'bk-upset':'')+(g.key?'':' bk-open'), sides:[side(g.top,'top'), side(g.bot,'bot')]});
    });
    return {label:rd.label, sub:rd.sub, items};
  });
  const picked=bkHasPicks(cfg.id);
  const bar=`<div class="bk-bar"><span>${picked?'your picks · ':''}tap a team to advance it · faint slots show who could still land there${open.reseed?' (the bracket re-seeds every round)':''}</span>${picked?`<button class="bk-reset" onclick="bkReset('${escAttr(cfg.id)}')">↺ clear picks</button>`:''}</div>`;
  const last=open.rounds[open.rounds.length-1];
  const champ=open.champion.length===1
    ? `<div class="bk-side bk-win">${sideHTML(open.champion[0], {round:rounds.length, champion:true})}</div>`
    : maybe(open.champion, `${last?last.label:'Final'} winner`);
  return bar + bkDraw(rounds, {reseed:open.reseed, champion:champ, championOpen:open.champion.length!==1, championLabel:o.championLabel});
}
// "Who would they meet": the scenario lines under a re-seeded bracket.
function bkScenariosHTML(cfg, nameOf, nextLabel){
  const sc=bkScenarios(cfg, nameOf);
  if(!sc.length) return '';
  const line=(x)=>{
    const cases=x.cases.map(c=>`<span class="bk-case">${c.hosts?'hosts':'goes to'} <b>#${c.opp} ${escHtml(nameOf(c.opp))}</b> <i>${escHtml(c.when)}</i></span>`).join('');
    return `<div class="bk-sc-row"><span class="bk-sc-who"><b>#${x.seed} ${escHtml(nameOf(x.seed))}</b>${x.needsWin?' <i>with a win</i>':''}</span><span class="bk-sc-cases">${cases}</span></div>`;
  };
  // Kept small: the clubs already through (the byes) are shown; the rest open on request.
  const first=sc.filter(x=>!x.needsWin), rest=sc.filter(x=>x.needsWin);
  const shown=first.length ? first : sc.slice(0,1), more=first.length ? rest : sc.slice(1);
  const lines=shown.map(line).join('') + (more.length ? `<details class="bk-more"><summary>and the clubs that have to win first</summary>${more.map(line).join('')}</details>` : '');
  return `<div class="po-sub-h">Who lands where <span>${escHtml(nextLabel||'next round')} · the best seed left hosts the lowest seed left</span></div><div class="bk-sc">${lines}</div>`;
}
