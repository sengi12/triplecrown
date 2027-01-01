// ══════════════════════════════════════════════════════════════════
// Rankings page: the board fits the screen, the header is one row, and the
// slow taps paint a screenful first.
//
// Three things this file pins, each of which was measurably wrong before:
//   • the board's height was `100dvh - 320px`, a guess. On a phone the page
//     scrolled ~130px before the board did and then showed a dead strip above
//     the tab bar; on a desktop ~90px of nothing sat under the card. It is
//     measured now (rankFitTable), so the page is exactly one screen tall.
//   • the board is ordered by FPTS once the season starts, but FPTS was a
//     hidden column — every quarterback on top and no number saying why.
//   • going back from a position to ALL (or clearing a search) un-hid ~400
//     rows in one frame, ~0.7s on a 4x-throttled phone. Phones reveal a
//     screenful now and the rest over the following frames.
// ══════════════════════════════════════════════════════════════════

const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',dataset:{},classList:{add(){},remove(){},toggle(){},contains(){return false;}},setAttribute(){},getAttribute(){return null;},removeAttribute(){},addEventListener(){},appendChild(){},querySelectorAll(){return [];},querySelector(){return null;},focus(){},children:[]};return elStore[id];}
const qsMap={};
const rafQueue=[];
let narrow=false;
const styleOf=new Map();   // stub element → its computed style
global.document={getElementById:id=>(id in qsMap?qsMap[id]:mkEl(id)),
  querySelector:sel=>qsMap[sel]||null,
  querySelectorAll:sel=>(qsMap[sel]&&qsMap[sel].__list)||[],
  createElement:()=>({style:{},appendChild(){},click(){}}),body:{appendChild(){},removeChild(){}},
  addEventListener(){}, visibilityState:'visible',
  documentElement:{scrollTop:0,scrollHeight:5000}};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){},
  requestAnimationFrame:fn=>{rafQueue.push(fn);}, innerHeight:839, scrollY:0,
  scrollTo(x,y){global.window.scrollY=y;}, matchMedia:()=>({matches:narrow}),
  getComputedStyle:(el)=>styleOf.get(el)||{}};
global.localStorage={getItem:()=>null,setItem(){},removeItem(){},length:0,key:()=>null};
global.Chart=function(){return{destroy(){},update(){}}};
global.confirm=()=>true; global.btoa=s=>s; global.FileReader=function(){}; global.Range=function(){};
global.AbortController=class{constructor(){this.signal={}}abort(){}};
global.fetch=()=>Promise.reject(new Error('offline in test'));

const fs=require('fs');
const path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const app=new Function(code+`return {
  fitHeight:rankFitHeight, fitTable:rankFitTable, fitWatch:rankFitWatch, FIT_MIN:RANK_FIT_MIN,
  fitLast:()=>_rankFitLast,
  FIRST:RANKINGS_STREAM_FIRST, SLICE:RANKINGS_STREAM_SLICE,
  REVEAL_FIRST:RANK_REVEAL_FIRST, REVEAL_SLICE:RANK_REVEAL_SLICE,
  applyInPlace:applyRankingsFiltersInPlace,
  setPos:(v)=>{rankPosFilter=v;}, setSearch:(v)=>{rankingsSearchQuery=v;},
  colHidden:()=>[...rankColHidden()].sort(), colDefaultHidden:()=>rankColDefaultHidden().slice().sort(),
  colCustomized:rankColPrefsCustomized,
  setColPrefs:(v)=>{rankColPrefs=v;},
  setSeasonStarted:(v)=>{hasSeasonStarted=()=>v;},
  defaultSort:rankDefaultSortKey,
  DEFAULT_HIDDEN:RANK_COL_DEFAULT_HIDDEN.slice().sort(),
};`)();

let pass=0,total=0;
const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const drainRaf=(max)=>{let n=0;while(rafQueue.length&&n++<(max||500)){rafQueue.shift()();}};
const rect=(top,bottom,width)=>()=>({top,bottom,left:0,right:width==null?400:width,width:width==null?400:width,height:bottom-top});

console.log('=== the room for the board is arithmetic, with a floor ===');
chk(app.fitHeight(839,231,69)===539, 'screen 839, board starts at 231, 69 still to draw below → 539');
chk(app.fitHeight(839.6,231.2,69.1)===539, 'fractional pixels round down, never up into the tab bar');
chk(app.fitHeight(412,208,40)===app.FIT_MIN, 'a landscape phone never squeezes the board below the floor');
chk(app.FIT_MIN>=150 && app.FIT_MIN<=300, 'the floor is a few rows, not half a screen');

console.log('=== phone: the document ends exactly at the bottom of the screen ===');
{
  narrow=true;
  const wrap={style:{}, getBoundingClientRect:rect(231,770)};
  const card={getBoundingClientRect:rect(140,771), classList:{contains:c=>c==='rank-main-card'}, children:[]};
  const content={lastElementChild:card, children:[card], clientHeight:704, scrollTop:0, getBoundingClientRect:rect(125,829)};
  qsMap['content']=content;
  qsMap['#content .rank-main-card .rank-table-wrap']=wrap;
  styleOf.set(card,{marginBottom:'2px'});
  styleOf.set(content,{paddingBottom:'46px'});
  styleOf.set(document.body,{paddingBottom:'10px'});
  global.window.innerHeight=839; global.window.scrollY=0;
  app.fitTable();
  // below = card edge under the wrap (1) + card margin (2) + page gutter (46) + body padding (10) = 59
  chk(wrap.style.maxHeight==='549px', 'board gets the screen minus its top minus everything under it (549px)');
  chk(231+549+59===839, 'so top + board + what is below adds up to one screen: no page scroll, no dead strip');
  chk(app.fitLast()===549, 'the fitted height is remembered');
  // The page happens to be scrolled: the fit must not depend on where the page is.
  global.window.scrollY=40; wrap.getBoundingClientRect=rect(191,730); card.getBoundingClientRect=rect(100,731);
  app.fitTable();
  chk(wrap.style.maxHeight==='549px', 'same answer with the page scrolled 40px');
  global.window.scrollY=0;
  // Chrome above the board grows (search row opens): the board gives up exactly that much.
  wrap.getBoundingClientRect=rect(311,850); card.getBoundingClientRect=rect(140,851);
  app.fitTable();
  chk(wrap.style.maxHeight==='469px', 'an 80px search row above takes 80px off the board');
}

console.log('=== desktop: the board fills the scrolling pane, not the window ===');
{
  narrow=false;
  const wrap={style:{}, getBoundingClientRect:rect(210,715,904)};
  const card={getBoundingClientRect:rect(150,732), classList:{contains:c=>c==='rank-main-card'}, children:[]};
  const content={lastElementChild:card, children:[card], clientHeight:663, scrollTop:0, getBoundingClientRect:rect(95,758)};
  qsMap['content']=content;
  qsMap['#content .rank-main-card .rank-table-wrap']=wrap;
  styleOf.set(card,{marginBottom:'0px'});
  styleOf.set(content,{paddingBottom:'14px'});
  styleOf.set(document.body,{paddingBottom:'500px'});   // must be ignored on desktop
  app.fitTable();
  // top inside the pane = 210-95 = 115; below = 17 + 0 + 14 = 31; pane = 663
  chk(wrap.style.maxHeight==='517px', 'pane 663 − 115 above − 31 below → 517px');
  chk(115+517+31===663, 'pane is exactly full: nothing left to scroll, nothing left blank');
  const before=wrap.style.maxHeight; let writes=0;
  const st={}; Object.defineProperty(st,'maxHeight',{get(){return before;},set(){writes++;}}); wrap.style=st;
  app.fitTable();
  chk(writes===0, 'an unchanged fit does not touch the style again (no layout for nothing)');
}

console.log('=== the fit never throws on a page that is not the rankings ===');
{
  delete qsMap['#content .rank-main-card .rank-table-wrap'];
  let ok=true; try{ app.fitTable(); app.fitWatch(); }catch(e){ ok=false; }
  chk(ok, 'no board mounted → silent no-op');
  const hidden={style:{}, getBoundingClientRect:rect(0,0,0)};
  qsMap['#content .rank-main-card .rank-table-wrap']=hidden;
  app.fitTable();
  chk(hidden.style.maxHeight===undefined, 'a board that is not laid out (hidden view) is left alone');
  delete qsMap['#content .rank-main-card .rank-table-wrap']; delete qsMap['content'];
}

console.log('=== FPTS shows when the board is ordered by it ===');
{
  app.setColPrefs({order:null,hidden:null,advOrder:null});
  app.setSeasonStarted(false);
  chk(app.defaultSort()==='ecr' && app.colHidden().join()===app.DEFAULT_HIDDEN.join(), 'draft board (sorted by ECR): the usual four stay hidden, FPTS included');
  chk(app.colCustomized()===false, 'and that counts as the default layout');
  app.setSeasonStarted(true);
  chk(app.defaultSort()==='fpts' && !app.colHidden().includes('fpts'), 'in season (sorted by FPTS): FPTS is visible');
  chk(['adp','tc','tcr'].every(k=>app.colHidden().includes(k)), 'the other three stay hidden');
  chk(app.colCustomized()===false, 'still the default layout — no Reset button appears');
  app.setColPrefs({order:null,hidden:['tc','tcr','fpts','adp'],advOrder:null});
  chk(app.colHidden().includes('fpts'), 'a user who explicitly hid FPTS keeps it hidden');
  chk(app.colCustomized()===true, 'and that is now a customization they can reset');
  app.setColPrefs({order:null,hidden:['tc'],advOrder:null});
  chk(app.colHidden().join()==='tc', 'any saved hidden list is exact');
  app.setColPrefs({order:null,hidden:null,advOrder:null});
  app.setSeasonStarted(false);
}

console.log('=== phones reveal a screenful first, the rest over the next frames ===');
const mkRow=(pos)=>({style:{display:'none'}, classList:{contains:()=>false},
  getAttribute(a){ if(a==='data-rank-pos')return pos; if(a==='data-rank-search')return pos.toLowerCase()+' name'; return null; }});
const shownOf=(rows)=>rows.filter(r=>r.style.display==='').length;
{
  narrow=true;
  const rows=[]; for(let i=0;i<400;i++) rows.push(mkRow(i%4===0?'QB':'WR'));
  const tableEl={getAttribute:(a)=>a==='data-rank-rendered-pos'?'ALL':(a==='data-rank-adv'?'0':null)};
  qsMap['.rankings-table']=tableEl; qsMap['#content .rankings-table']=tableEl;
  qsMap['.rankings-table tbody']={isConnected:true, querySelectorAll:()=>rows, insertAdjacentHTML(){}};
  qsMap['#content .rankings-table tbody']=null;      // replacement line: nothing to do
  const countEl=mkEl('rankPlayerCount'); countEl.getAttribute=(a)=>a==='data-default-label'?'400 players':'';
  app.setPos('ALL'); app.setSearch('');
  rafQueue.length=0;
  app.applyInPlace();
  chk(shownOf(rows)===app.REVEAL_FIRST, `back to ALL: ${app.REVEAL_FIRST} rows show in the tap's own frame, not all 400`);
  chk(rows.slice(0,app.REVEAL_FIRST).every(r=>r.style.display===''), 'and they are the TOP rows, the ones on screen');
  chk(countEl.textContent==='400 players', 'the count is already the final one');
  drainRaf(1);
  chk(shownOf(rows)===app.REVEAL_FIRST+app.REVEAL_SLICE, 'one frame later another slice is in');
  drainRaf();
  chk(shownOf(rows)===400 && rows.every(r=>!r._rankPend), 'a few frames later every row is shown and nothing is left queued');

  // A position tap while a reveal is still in flight: the old reveal must not un-hide WRs.
  rows.forEach(r=>{ r.style.display='none'; });
  app.applyInPlace();                 // ALL again: 60 now, 340 queued
  app.setPos('QB'); app.applyInPlace();
  drainRaf();
  chk(rows.every((r,i)=>(r.style.display==='')===(i%4===0)), 'a newer filter cancels the reveal: only QBs end up visible');
  // Hiding is never deferred.
  rows.forEach(r=>{ r.style.display=''; });
  rafQueue.length=0; app.setPos('WR'); app.applyInPlace();
  chk(rafQueue.length===0 && shownOf(rows)===300, 'narrowing the board hides rows at once, nothing queued');
  // The first frame is the TOP of the new board and nothing else: un-hiding rows between
  // ones already on screen would shift every row below them, which is the slow part.
  app.setPos('ALL'); app.applyInPlace();
  chk(shownOf(rows)===app.REVEAL_FIRST && rows.slice(0,app.REVEAL_FIRST).every(r=>r.style.display===''), 'WR → ALL: the first frame is the top screenful of the new board');
  drainRaf();
  chk(shownOf(rows)===400, 'and the board is whole again once the frames run');
  // A small reveal is not worth chunking.
  rows.forEach((r,i)=>{ r.style.display = i<350 ? '' : 'none'; });
  rafQueue.length=0; app.applyInPlace();
  chk(shownOf(rows)===400 && rafQueue.length===0, 'un-hiding only a few dozen rows happens in one pass');
  // Scrolled deep: the first frame covers the scroll position instead of snapping to the top.
  qsMap['#content .rank-table-wrap']={scrollTop:5600, clientHeight:500};
  rows.forEach(r=>{ r.style.display='none'; });
  rafQueue.length=0; app.applyInPlace();
  chk(shownOf(rows)>=Math.ceil(6100/37) && shownOf(rows)<400, 'scrolled 5600px down: the first frame reaches past the rows in view');
  drainRaf(); delete qsMap['#content .rank-table-wrap'];

  console.log('=== desktop reveals everything at once (it is fast enough there) ===');
  narrow=false;
  rows.forEach(r=>{ r.style.display='none'; });
  rafQueue.length=0; app.setPos('ALL'); app.applyInPlace();
  chk(shownOf(rows)===400 && rafQueue.length===0, 'all 400 rows in one pass, no frames queued');
}

console.log('=== first paint on a phone is a screenful, not a third of the board ===');
chk(app.FIRST>=40 && app.FIRST<=90, `first slice is ${app.FIRST} rows (was 180; a phone shows ~15)`);
chk(app.SLICE>=50 && app.SLICE<=120, `later slices are ${app.SLICE} rows, so no single frame blocks for long`);

console.log('=== the header is one row ===');
{
  const tpl=code.slice(code.indexOf('<div class="rankings-scope-bar">'), code.indexOf('<div class="rank-table-wrap">', code.indexOf('<div class="rankings-scope-bar">')));
  chk(tpl.length>500, 'found the rankings page template');
  chk((tpl.match(/id="rankPlayerCount"/g)||[]).length===1, 'the player count is rendered exactly once');
  const bar=tpl.slice(0, tpl.indexOf('scoring-card'));
  chk(bar.includes('id="rankPlayerCount"'), 'and it sits in the title row');
  chk(bar.includes('scope-scoring') && bar.includes('toggleScoringPanel()'), 'the scoring summary is a chip in the title row that opens the panel');
  chk(!/all \$\{all\.length\} players/.test(tpl), 'the second "all N players" label is gone');
  chk(/\.scoring-card:not\(\.open\)\{display:none;?\}/.test(html), 'the scoring panel takes no room while it is closed');
  chk(/setCls\(document\.body, 'tc-rank-view', inRankings\)/.test(code), 'the page flags itself so the layout can adapt');
  chk(/body\.tc-rank-view \.sidebar\.leaders\{display:none;?\}/.test(html) && /max-width:1100px/.test(html), 'tablets trade the Leaders rail for table columns');
  chk(/function toggleScoringPanel\(\)\{[\s\S]{0,900}rankFitTable\(\)/.test(code), 'opening the scoring panel refits the board');
  chk((code.match(/rankFitWatch\(\);/g)||[]).length>=2, 'both render paths (fresh and cached) fit the board before the first paint');
}

console.log(`\n${pass}/${total} checks passed`);
if(pass!==total){ console.log('✗ FAIL'); process.exit(1); }
console.log('✓ ALL PASSED');
