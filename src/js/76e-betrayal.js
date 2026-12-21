// ─────────────────────────────────────────────────────────────────────────────
// The Betrayal Index (an Advanced page)
//
// For every quarterback with at least three starts: where he ranks on the expected points he
// added himself, and where the REST of his team ranks on what its defense and special teams
// added in the games he started. The gap between the two is the index. A quarterback ranked
// far above his defense and special teams is betrayed by them (red); one ranked far below is
// propped up (blue). The idea is The Athletic's; the numbers here are our own, from the
// play-by-play (adv_weekly.qb_games, one row per start, built in nflverse.betrayal_qb_games).
//
// Both ranks are per start and both are among the same set of quarterbacks, so the two dots
// of a quarterback share one scale. The league-wide week filter narrows the starts counted.
// ─────────────────────────────────────────────────────────────────────────────
const BETRAYAL_MIN_STARTS = 3;
var _betrayFocus = null, _betraySort = 'gap', _betraySortDir = -1, _betrayMemo = {};

// The ranking itself, free of the page: the per-start rows and which weeks count. The MCP
// bake (tools/mcp_worker/bake_seed.js) calls this too, so a chat reads the same index.
function betrayalRank(games, inWin){
  const by={}, weeks={};
  games.forEach(g=>{
    const w=Number(g[0]); if(!inWin(w)) return;
    weeks[w]=1;
    // A quarterback who changed clubs is one entry per club: each defense and special teams
    // is measured with the quarterback it actually played behind, and each stint has to
    // reach the bar on its own starts.
    const qid=String(g[2]||g[3]||''), id=`${qid}|${g[1]}`;
    const r=by[id]||(by[id]={id, qid, name:g[3]||'', team:g[1], lastWk:0, starts:0, qb:0, off:0, dst:0});
    r.starts++; r.qb+=Number(g[4]||0); r.off+=Number(g[5]||0); r.dst+=Number(g[6]||0);
    if(w>=r.lastWk){ r.lastWk=w; if(g[3]) r.name=g[3]; }
  });
  const wkList=Object.keys(weeks).map(Number).sort((a,b)=>a-b);
  // three starts, or every week of a window shorter than that
  const min=Math.max(1, Math.min(BETRAYAL_MIN_STARTS, wkList.length));
  const rows=Object.keys(by).map(k=>by[k]).filter(r=>r.starts>=min);
  const stints={}; rows.forEach(r=>{ stints[r.qid]=(stints[r.qid]||0)+1; });
  rows.forEach(r=>{ r.split=stints[r.qid]>1; r.qbPer=r.qb/r.starts; r.dstPer=r.dst/r.starts; r.offPer=r.off/r.starts; });
  rows.slice().sort((a,b)=>b.qbPer-a.qbPer || a.name.localeCompare(b.name) || a.team.localeCompare(b.team)).forEach((r,i)=>{ r.qbRank=i+1; });
  rows.slice().sort((a,b)=>b.dstPer-a.dstPer || a.name.localeCompare(b.name) || a.team.localeCompare(b.team)).forEach((r,i)=>{ r.dstRank=i+1; });
  rows.forEach(r=>{ r.gap=r.dstRank-r.qbRank; });   // + = his defense and special teams rank below him
  rows.sort((a,b)=>a.qbRank-b.qbRank);
  return {rows, weeks:wkList, min};
}
function betrayalTable(season, lo, hi, picks){
  season=String(season);
  const pack=(typeof NFLVERSE!=='undefined' && NFLVERSE && NFLVERSE[season] && NFLVERSE[season].adv_weekly) || null;
  if(!pack) return null;
  const games=Array.isArray(pack.qb_games) ? pack.qb_games : null;
  if(!games) return {season, missing:true, rows:[], n:0, weeks:[]};
  const pk=(picks && picks.size) ? Array.from(picks).map(Number).sort((a,b)=>a-b) : null;
  const key=`${season}:${lo}-${hi}:${pk?pk.join(','):''}:${games.length}`;
  if(_betrayMemo[key]) return _betrayMemo[key];
  const inWin=(w)=> pk ? pk.indexOf(w)>=0 : (w>=lo && w<=hi);
  const {rows, weeks:wkList, min}=betrayalRank(games, inWin);
  const out={season, rows, n:rows.length, weeks:wkList, min, lo, hi, picked:!!pk};
  _betrayMemo[key]=out;
  return out;
}
function _betraySurname(name){
  const bits=String(name||'').trim().split(/\s+/);
  if(bits.length<2) return bits[0]||'';
  const last=bits[bits.length-1];
  return /^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(last) && bits.length>2 ? bits[bits.length-2] : last;
}
function _betrayPid(r){
  if(r._pid!==undefined) return r._pid;
  let pid=null;
  try{ if(typeof resolvePlayerIdLoose==='function') pid=resolvePlayerIdLoose(r.name,'QB',r.team) || resolvePlayerIdLoose(r.name,'QB') || null; }catch(e){ pid=null; }
  return (r._pid=pid);
}
function _betrayWord(gap){ return gap>0 ? 'betrayed' : gap<0 ? 'propped up' : 'even'; }
function _betraySigned(v, d){ const n=Number(v||0); return (n>0?'+':n<0?'−':'')+Math.abs(n).toFixed(d==null?1:d); }
function betrayalFocus(id){ _betrayFocus = (_betrayFocus===id) ? null : id;
  if(typeof tcPreserveViewScroll==='function') tcPreserveViewScroll(()=>renderSharpLeague(), ['.pw-scroll','.sr-table-wrap']); else renderSharpLeague(); }
function betrayalSort(col){
  if(_betraySort===col) _betraySortDir*=-1; else { _betraySort=col; _betraySortDir=(col==='name'||col==='qbRank'||col==='dstRank')?1:-1; }
  if(typeof tcPreserveViewScroll==='function') tcPreserveViewScroll(()=>renderSharpLeague(), ['.pw-scroll','.sr-table-wrap']); else renderSharpLeague();
}

// The graphic: one column per quarterback in order of his own rank, so the filled dots run
// down the diagonal; the hollow dot is his defense and special teams, and the line between
// them is the betrayal. Fixed size in a scrolling frame on a phone, scaled to the card on a
// desktop (the Power Score chart's frame).
function betrayalChartSVG(T){
  const n=T.n, colW=28, rowH=17, padL=34, padR=30, padT=92, padB=16, R=5.5;
  const W=padL+padR+colW*n, H=padT+padB+rowH*Math.max(1,n-1);
  const x=(i)=>padL+colW*(i+0.5), y=(rank)=>padT+rowH*(rank-1);
  const focus=_betrayFocus && T.rows.some(r=>r.id===_betrayFocus) ? _betrayFocus : null;
  let grid='';
  for(let k=1;k<=n;k++){ if(k===1 || k%5===0 || k===n){
    grid+=`<line x1="${padL-4}" x2="${W-padR+4}" y1="${y(k)}" y2="${y(k)}" class="bt-grid"/><text x="${padL-9}" y="${y(k)+3.5}" class="bt-ylbl" text-anchor="end">${k}</text><text x="${W-padR+9}" y="${y(k)+3.5}" class="bt-ylbl">${k}</text>`; } }
  const cols=T.rows.map((r,i)=>{
    const cx=x(i), y1=y(r.qbRank), y2=y(r.dstRank);
    const cls=r.gap>0?'bt-red':r.gap<0?'bt-blue':'bt-even';
    const tip=`${r.name} (${r.team}) · ${r.starts} start${r.starts===1?'':'s'}\nQB: ${ordinal(r.qbRank)} of ${n}, ${_betraySigned(r.qbPer)} EPA a start\nDefense + special teams: ${ordinal(r.dstRank)} of ${n}, ${_betraySigned(r.dstPer)} EPA a start\n${r.gap?`${_betrayWord(r.gap)} by ${Math.abs(r.gap)} place${Math.abs(r.gap)===1?'':'s'}`:'level with the rest of his team'}`;
    return `<g class="bt-col ${cls} ${focus===r.id?'bt-focus':''} ${focus&&focus!==r.id?'bt-dim':''}" onclick="betrayalFocus('${escAttr(r.id)}')"><title>${escHtml(tip)}</title>
      <rect x="${cx-colW/2}" y="0" width="${colW}" height="${H}" class="bt-hit"/>
      <text transform="translate(${cx+3},${padT-14}) rotate(-58)" class="bt-name">${escHtml(_betraySurname(r.name))}${r.split?` <tspan class="bt-name-tm">${escHtml(r.team)}</tspan>`:''}</text>
      <line x1="${cx}" x2="${cx}" y1="${y1}" y2="${y2}" class="bt-line"/>
      <circle cx="${cx}" cy="${y2}" r="${R}" class="bt-dst"/>
      <circle cx="${cx}" cy="${y1}" r="${R}" class="bt-qb"/></g>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="pw-chart bt-chart" style="--pw-w:${W}px;--pw-h:${H}px" preserveAspectRatio="xMinYMin meet" role="img" aria-label="Betrayal Index: each quarterback's rank against his defense and special teams' rank">
    <text x="3" y="${padT-16}" class="bt-ylbl bt-yhead">rank</text>${grid}${cols}</svg>`;
}

function renderBetrayalIndex(season){
  season=String(season);
  const [lo,hi]=(typeof _advGetWeekRange==='function') ? _advGetWeekRange(ADV_LEAGUE_RANGE_KEY) : [1,18];
  const picks=(typeof _advWeekPicks==='function') ? _advWeekPicks(ADV_LEAGUE_RANGE_KEY) : null;
  const T=betrayalTable(season, lo, hi, picks);
  const head=(sub)=>`<div class="pw-head"><span class="sos-title-h">${escHtml(season)} Betrayal Index</span><span class="pw-sub">${sub}</span></div>`;
  if(!T){
    if(typeof _advPowerKickLoad==='function') _advPowerKickLoad(season);
    return `<div class="card sos-card pw-card">${head('reading the season\'s play-by-play…')}</div>`;
  }
  if(T.missing || !T.n){
    return `<div class="card sos-card pw-card">${head(T.missing ? 'the quarterback starts for this season have not been built yet — they arrive with the next data refresh' : 'no quarterback has a start in the weeks picked above')}</div>`;
  }
  const windowTxt = T.picked ? `weeks ${T.weeks.join(', ')} (picked above)` : `weeks ${T.weeks[0]}–${T.weeks[T.weeks.length-1]}${(lo>1||hi<18)?' (the week range above)':''}`;
  const f=_betrayFocus ? T.rows.find(r=>r.id===_betrayFocus) : null;
  const caption = f ? `${escHtml(f.name)}${f.split?` (${escHtml(f.team)})`:''}: ${ordinal(f.qbRank)} himself, defense and special teams ${ordinal(f.dstRank)} · ${f.gap?`${_betrayWord(f.gap)} by ${Math.abs(f.gap)}`:'level'} · tap again to release`
    : 'tap a column or a row below to follow one quarterback';
  const chip=(r)=>{ const pid=_betrayPid(r);
    return `<span class="bt-chip ${r.gap>0?'bt-red':'bt-blue'}"${pid?` onclick="${pcardOnclick(pid,'QB',r.team)}"`:''}><b>${escHtml(r.name)}${r.split?` <i class="bt-chip-tm">${escHtml(r.team)}</i>`:''}</b><span>${r.gap>0?'+':'−'}${Math.abs(r.gap)}</span></span>`; };
  const byGap=T.rows.slice().sort((a,b)=>b.gap-a.gap || a.qbRank-b.qbRank);
  const most=byGap.filter(r=>r.gap>0).slice(0,3), least=byGap.slice().reverse().filter(r=>r.gap<0).slice(0,3);
  const leaders=`<div class="bt-leaders">
      ${most.length?`<div class="bt-lead"><span class="bt-lead-h bt-red">MOST BETRAYED</span>${most.map(chip).join('')}</div>`:''}
      ${least.length?`<div class="bt-lead"><span class="bt-lead-h bt-blue">MOST PROPPED UP</span>${least.map(chip).join('')}</div>`:''}</div>`;
  const legend=`<div class="bt-legend"><span><i class="bt-k bt-k-qb"></i>quarterback</span><span><i class="bt-k bt-k-dst"></i>his defense + special teams</span><span><i class="bt-k bt-k-red"></i>betrayed</span><span><i class="bt-k bt-k-blue"></i>propped up</span></div>`;
  // the table under it
  const sc=_betraySort, dir=_betraySortDir;
  const val=(r)=> sc==='name'?r.name : sc==='starts'?r.starts : sc==='qbRank'?r.qbRank : sc==='dstRank'?r.dstRank : r.gap;
  const rows=T.rows.slice().sort((a,b)=>{ const av=val(a), bv=val(b); return (typeof av==='string' ? av.localeCompare(bv) : av-bv)*dir || a.qbRank-b.qbRank; });
  const th=(col,label,tip)=>`<th class="sr-th ${sc===col?'active':''}" onclick="betrayalSort('${col}')"${tip?` title="${escAttr(tip)}"`:''}>${label}${sc===col?(dir>0?' ▲':' ▼'):''}</th>`;
  const q=(k)=>Math.max(1, Math.round(k*32/T.n));   // the table's four colour bands, whatever the field size
  const body=rows.map(r=>{ const pid=_betrayPid(r);
    const shot=(typeof imgTag==='function' && typeof hsPack==='function') ? imgTag(hsPack({player_id:pid||'', name:r.name, pos:'QB', team:r.team}), 'bt-shot', '') : '';
    return `<tr class="pw-row ${_betrayFocus===r.id?'pw-row-focus':''}" onclick="betrayalFocus('${escAttr(r.id)}')">
      <td class="sr-td-team"><span class="sr-td-team-inner bt-who"${pid?` onclick="event.stopPropagation();${pcardOnclick(pid,'QB',r.team)}" title="Open ${escAttr(r.name)}'s card"`:''}>${shot}<span class="bt-nm"><b>${escHtml(r.name)}</b><span class="bt-tm">${escHtml(r.team)}${r.split?' · his starts for this club only':''}</span></span></span></td>
      <td class="sr-td"><span class="sr-td-val bt-gap ${r.gap>0?'bt-red':r.gap<0?'bt-blue':''}">${r.gap>0?'+':r.gap<0?'−':''}${Math.abs(r.gap)}</span><span class="sr-td-rank">${_betrayWord(r.gap)}</span></td>
      <td class="sr-td ${sharpRankClass(q(r.qbRank))}"><span class="sr-td-val">${ordinal(r.qbRank)}</span><span class="sr-td-rank">${_betraySigned(r.qbPer)}</span></td>
      <td class="sr-td ${sharpRankClass(q(r.dstRank))}"><span class="sr-td-val">${ordinal(r.dstRank)}</span><span class="sr-td-rank">${_betraySigned(r.dstPer)}</span></td>
      <td class="sr-td"><span class="sr-td-val">${r.starts}</span></td>
    </tr>`; }).join('');
  return `<div class="card sos-card pw-card bt-card">
      ${head(`quarterbacks with ${T.min}+ start${T.min===1?'':'s'} in ${escHtml(windowTxt)} · 1st = best · ${caption}`)}
      ${leaders}${legend}
      <div class="pw-scroll">${betrayalChartSVG(T)}</div>
    </div>
    <div class="card sr-table-wrap" style="padding:0;overflow-x:auto;margin-top:12px">
      <table class="sr-league-table bt-table"><thead><tr>
        ${th('name','QUARTERBACK')}${th('gap','BETRAYAL','Defense and special teams rank minus his own: + is betrayed, − is propped up')}${th('qbRank','QB EPA','His own expected points added a start: every dropback, scramble and run of his')}${th('dstRank','DEF + ST EPA','What his team\'s defense and special teams added a start, in the games he started')}${th('starts','STARTS')}
      </tr></thead><tbody>${body}</tbody></table>
    </div>
    <div class="la-note la-note-min">Betrayal Index: each quarterback's rank on the expected points he added himself (dropbacks, sacks, scrambles and runs) against his team's rank on what its defense and special teams added, both per start and both among these ${T.n} quarterbacks, counting only the games he started. A quarterback who started for two clubs is listed once for each. + (red) means the rest of his team ranks that many places below him; − (blue) that many above. After The Athletic's index of the same name; computed here from nflverse play-by-play.</div>`;
}
if(typeof module!=='undefined') module.exports={betrayalRank, BETRAYAL_MIN_STARTS};
