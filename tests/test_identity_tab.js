// The Playbook's Identity tab: per-week counts summed over whatever weeks the reader picks,
// ranked across the league into percentiles, drawn as a wheel (one wedge a trait, four
// families), with the trait's week-by-week line, the signature, the similar teams and the
// table — for either side of the ball, on the season the counts exist for.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},appendChild(){},insertAdjacentHTML(){},remove(){}};return elStore[id];}
global.document={getElementById:mkEl,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>mkEl('x'+Math.random()),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){}};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};global.localStorage={_s:{},getItem(k){return this._s[k]||null;},setItem(k,v){this._s[k]=String(v);},removeItem(k){delete this._s[k];}};global.fetch=()=>Promise.reject(new Error('offline'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return { render:_schemeRenderIdentity, body:_schemeIdentityBody, has:_schemeHasIdentity, season:_schemeIdentitySeason, norm:_schemeNormTab, tabHas:_schemeTabHasSeason,
  clamp:_identWheelClamp, twoUp:_identWheelTwoUp, resizeReset:_schemeIdentityResizeReset,
  weeks:_identWeeks, card:_schemeWeekCard, drag:_schemeWeekDrag, commit:_schemeWeekCommit, reset:_schemeWeekReset, last:_schemeIdentityLast,
  range:(t,s)=>getSharedWeekRange(t,s), setRange:(t,s,a,b)=>setSharedWeekRange(t,s,a,b), picks:(t,s,w)=>setSharedWeekPicks(t,s,w), open:(v)=>{ schemeOverlayOpen=v; },
  values:_identValues, pcts:_identPercentiles, similar:_identSimilar, fmt:_identFmt, wheel:_identWheelSVG, set:_schemeIdentitySet,
  state:()=>({side:_identSide, pick:_identPick}),
  setNflverse:(n)=>{NFLVERSE=n;}, setTeam:(t)=>{schemeTeam=t;}, setSeason:(s)=>{schemeSeason=s;}, setTab:(t)=>{schemeViewTab=t;}, setYear:(y)=>{TC_SEASON.year=y;},
  adopt:_adoptInseason, nv:()=>NFLVERSE, sections:()=>_INSEASON_NV_SECTIONS };`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};

// Two denominators (plays, runs), eight traits in four families of two. Trait i of team t in a
// week is t's "level" for it out of 100 plays, so the ranks are known by construction.
const meta=(fams)=>({dens:['plays','runs'], traits:[0,1,2,3,4,5,6,7].map(i=>['t'+i, fams[i>>1], 'Trait '+i, i===7?1:0, i===0?'avg':(i===1?'pp':'pct')])});
const TEAMS=['AAA','BBB','CCC','DDD','EEE'];
const row=(lvl, bump)=>[100, 50].concat([0,1,2,3,4,5,6,7].map(i=> i===7 ? lvl*5 : (i===1 ? (lvl-3)*10 : lvl*10+(i===2?bump:0))));
const teams={};
TEAMS.forEach((t,k)=>{ const lvl=k+1; teams[t]={off:{'1':row(lvl,0),'2':row(lvl,0),'4':row(lvl, t==='AAA'?90:0)}, def:{'1':row(6-lvl,0),'2':row(6-lvl,0),'4':row(6-lvl,0)}}; });
delete teams.EEE.off['2']; delete teams.EEE.def['2'];          // a bye
const blk={schema:'identity_v1', weeks:[1,2,4], off:meta(['Personnel','Play selection','Passing','Rushing']), def:meta(['Personnel','Pass rush','Passes faced','Run defense']), teams, n_teams:5, has_ftn:true, has_snaps:true};
app.setNflverse({'2025':{team:{}}, '2026':{identity:blk}});
app.setTeam('AAA'); app.setSeason('2026'); app.setYear(2026);

console.log('=== which season, which weeks ===');
chk(app.has('2026','AAA') && !app.has('2025','AAA') && !app.has('2026','ZZZ') && app.season('AAA')==='2026', 'the tab opens on the newest season that carries the counts');
chk(app.norm('identity')==='identity' && app.norm('ident')==='identity', 'identity is a tab the modal knows');
app.setTab('identity'); chk(app.tabHas('2026') && !app.tabHas('2025'), 'in the season row only the seasons with counts are live for this tab');
chk(app.sections().includes('identity'), 'the in-season sidecar\'s identity block merges into NFLVERSE');
chk(JSON.stringify(app.weeks(blk,'AAA','2026'))==='[1,2,4]', 'no filter: every week the block has');
app.setRange('AAA','2026',2,4); chk(JSON.stringify(app.weeks(blk,'AAA','2026'))==='[2,4]', 'the team\'s shared span is the window');
chk(JSON.stringify(app.weeks(blk,'BBB','2026'))==='[1,2,4]', 'another team keeps its own');
app.picks('AAA','2026',[1,4]); chk(JSON.stringify(app.weeks(blk,'AAA','2026'))==='[1,4]', 'picked games win over the span');
app.picks('AAA','2026',[9]); chk(JSON.stringify(app.weeks(blk,'AAA','2026'))==='[2,4]', 'a pick the block has no week for falls back to the span');
app.picks('AAA','2026',null); app.setRange('AAA','2026',3,3); chk(JSON.stringify(app.weeks(blk,'AAA','2026'))==='[1,2,4]', 'a span with no games in it shows the season, not an empty wheel');
app.setRange('AAA','2026',1,18);

console.log('=== values and percentiles ===');
const v=app.values(blk,'off',[1,2,4]);
chk(Math.abs(v.AAA[0]-0.1)<1e-9 && Math.abs(v.EEE[0]-0.5)<1e-9, 'a value is Σ numerator / Σ denominator over the weeks (the bye week adds nothing)');
chk(Math.abs(v.AAA[2]-(10+10+100)/300)<1e-9, 'a one-week spike moves the season value by its share');
chk(Math.abs(v.CCC[7]-(15*3)/(50*3))<1e-9, 'each trait divides by its own denominator');
const p=app.pcts(v, 8);
chk(p[0].EEE.pct===100 && p[0].AAA.pct===0 && p[0].CCC.pct===50 && p[0].EEE.rank===1 && p[0].AAA.rank===5 && p[0].AAA.n===5, 'percentile 100 and rank 1 are the most of a trait; 0 and last the least');
const g=app.values(blk,'off',[2]);
chk(!('EEE' in g) && app.pcts(g,8)[0].DDD.rank===1 && app.pcts(g,8)[0].DDD.n===4, 'a team on its bye is not ranked that week');
const tie=app.pcts({A:[1],B:[1],C:[2]},1);
chk(tie[0].A.pct===tie[0].B.pct && tie[0].A.rank===2 && tie[0].C.rank===1 && tie[0].A.pct===25, 'ties share a percentile');
chk(app.pcts({A:[null],B:[3]},1)[0].A===undefined, 'a trait with nothing counted has no percentile');
const vd=app.values(blk,'def',[1,2,4]); chk(vd.AAA[0]>vd.EEE[0], 'the defense reads its own rows');
const sim=app.similar(p,'CCC',2);
chk(sim.length===2 && sim.every(s=>s.team==='BBB'||s.team==='DDD') && sim[0].sim>70 && sim[0].sim<100, 'the most similar teams are the nearest in percentile');
chk(app.fmt(0.1234,'pct')==='12.3%' && app.fmt(2.4567,'avg')==='2.46' && app.fmt(0.095,'pp')==='+9.5 pp' && app.fmt(-0.02,'pp')==='−2.0 pp' && app.fmt(null,'pct')==='—', 'values print as a share, a per-snap average or points over expected');

console.log('=== the tab ===');
let h=app.render({team:'AAA', season:'2026'});
chk(/scheme-ident/.test(h) && /Identity · 2026 · live/.test(h) && /3 weeks · 5 teams ranked/.test(h), 'the head names the season, live, and the sample');
chk((h.match(/class="id-track"/g)||[]).length===8 && (h.match(/class="id-hit"/g)||[]).length===8, 'one wedge and one tap target a trait');
chk(/PERSONNEL/.test(h) && /PLAY SELECTION/.test(h) && /PASSING/.test(h) && /RUSHING/.test(h), 'the four families are named on the wheel');
chk(/aria-label="[^"]*offense identity, Weeks 1–4/.test(h) && /role="img"/.test(h), 'the wheel is labelled for a screen reader');
chk(/data-ident-side="off"[^>]*>Offense/.test(h) && /_schemeIdentityLast\(4\)/.test(h), 'offense/defense and the last-four shortcut');
const wc=app.card('AAA','2026');
chk(!/week-range-card/.test(h) && /week-range-card/.test(wc) && (wc.match(/class="dual-range/g)||[]).length===2 && /_schemeWeekDrag\('lo',this.value\)/.test(wc) && /_schemeWeekDrag\('hi',this.value\)/.test(wc) && /onchange="_schemeWeekCommit\(\)"/.test(wc), 'the week filter is the Playbook\'s one shared two-thumb card above the tab, not one of the tab\'s own');
chk(/data-wr-team="AAA"/.test(wc) && /data-wr-season="2026"/.test(wc), 'on the team\'s shared week filter');
chk(/Signature/.test(h) && /Leans on/.test(h) && /Stays away from/.test(h) && /Most similar offenses/.test(h) && /All sixteen/.test(h), 'signature, similar teams and the table sit under the wheel');
chk(!/class="id-ghost"/.test(h), 'the whole season draws no season tick');
chk(/5th of 5/.test(h) && /tn-rank lo/.test(h), 'ranks are stamped, the bottom quarter pink');
chk(/id-trend/.test(h) && /Week 4: /.test(h), 'the trait in focus shows its line across the weeks');

app.open(true);
app.setRange('AAA','2026',4,4);                              // week 4: AAA's trait 2 spikes to the top
let b=app.body('AAA','2026');
chk(/Week 4 ·/.test(b) && /class="id-ghost"/.test(b) && /season to date/.test(b), 'a narrower window marks the season on each wedge');
chk(/Trait 2<\/span><b>100\.0%<\/b><span class="tn-rank hi">1st of 5/.test(b), 'the window\'s own ranks: the spike week puts the trait first');
app.drag('lo','2'); app.drag('hi','2');
chk(app.range('AAA','2026').join()==='4,4', 'dragging a thumb does not move the window');
app.commit();
chk(app.range('AAA','2026').join()==='2,2' && /Week 2 ·/.test(app.body('AAA','2026')), 'letting go commits the span');
app.setTeam('EEE'); app.setRange('EEE','2026',2,2);
chk(/did not play in week 2/.test(app.body('EEE','2026')), 'a bye week says so instead of drawing an empty wheel');
app.setTeam('AAA');
app.last(4); chk(app.range('AAA','2026').join()==='1,18', 'last four of a three-week season is the season');
app.setRange('AAA','2026',2,4); app.reset(); chk(app.range('AAA','2026').join()==='1,18' && !/class="id-ghost"/.test(app.body('AAA','2026')), 'reset is the whole season again');
const long=Object.assign({}, blk, {weeks:[1,2,3,4,5,6,7]});
app.setNflverse({'2025':{team:{}}, '2026':{identity:long}}); app.last(4);
chk(app.range('AAA','2026').join()==='4,7', 'last four: the four latest weeks');
app.setNflverse({'2025':{team:{}}, '2026':{identity:blk}}); app.reset();
app.set('side','def');
b=app.body('AAA','2026');
chk(/Most similar defenses/.test(b) && /PASS RUSH/.test(b) && /RUN DEFENSE/.test(b) && /1st of 5/.test(b), 'the defense has its own families and ranks');
app.set('pick','t5'); chk(app.state().pick==='t5' && /class="id-on"/.test(app.body('AAA','2026')) && /class="id-row on"/.test(app.body('AAA','2026')), 'tapping a wedge puts that trait in focus');
app.set('pick','t5'); chk(app.state().pick===null, 'tapping it again lets go');
app.set('pick','t5'); app.set('side','off'); chk(app.state().pick===null, 'changing sides drops the pick (the traits differ)');

console.log('=== past seasons ===');
app.setNflverse({'2025':{identity:Object.assign({}, blk, {has_ftn:true})}, '2026':{identity:blk}});
app.setTab('identity'); chk(app.tabHas('2025') && app.tabHas('2026'), 'a past season with counts is live in the season row');
app.setSeason('2025'); app.setYear(2026);
h=app.render({team:'AAA', season:'2025'});
chk(/Identity · 2025</.test(h) && !/· live/.test(h) && /data-wr-season="2025"/.test(app.card('AAA','2025')) && /id-wheel/.test(h), 'and draws its own wheel, on its own weeks');
app.setSeason('2026'); app.setNflverse({'2025':{team:{}}, '2026':{identity:blk}});

console.log('=== resizable wheel ===');
let gz=app.body('AAA','2026');
chk(/class="id-resize"[^>]*onpointerdown="_schemeIdentityResizeStart\(event\)"[^>]*ondblclick="_schemeIdentityResizeReset\(\)"/.test(gz) && /class="tn-grid id-grid"/.test(gz), 'the wheel card carries a drag handle and starts at its natural size');
chk(app.clamp(100,1050)===300 && app.clamp(5000,1050)===710 && app.clamp(450,1050)===450, 'a drag is held between a readable wheel and room for the other cards');
chk(!app.twoUp(380,1050) && app.twoUp(450,1050), 'a wide wheel stacks the cards beside it');
localStorage.setItem('tc_ident_wheel_w','420'); gz=app.body('AAA','2026');
chk(/class="tn-grid id-grid id-sized[^"]*" style="--id-wheel-w:420px"/.test(gz), 'a remembered width comes back on the next render');
localStorage.setItem('tc_ident_wheel_w','700'); chk(/id-sized id-two"/.test(app.body('AAA','2026')), 'and a wide one comes back stacked');
app.resizeReset(); chk(/class="tn-grid id-grid"/.test(app.body('AAA','2026')), 'reset forgets it');

console.log('=== honest empties ===');
chk(/No identity counts for AAA in 2025/.test(app.render({team:'AAA', season:'2025'})), 'a season without counts says so');
const pend=Object.assign({}, blk, {has_ftn:false});
app.setNflverse({'2026':{identity:pend}});
chk(/FTN charting pending/.test(app.render({team:'AAA', season:'2026'})), 'charting that has not posted is flagged');
const thin=JSON.parse(JSON.stringify(blk)); Object.values(thin.teams).forEach(t=>Object.values(t.off).forEach(r=>{ r[1]=0; r[9]=0; }));
app.setNflverse({'2026':{identity:thin}});
h=app.render({team:'AAA', season:'2026'});
chk(/Trait 7: not counted yet/.test(h) && (h.match(/class="id-track"/g)||[]).length===8, 'a trait with no denominator leaves its wedge empty rather than drawing a zero');
app.setNflverse({'2026':{}});
app.adopt({season:2026, nflverse:{'2026':{identity:blk}}});
chk(app.has('2026','AAA'), 'adopting the sidecar makes the tab available');

console.log(`\n${pass}/${total} passed`);
process.exit(pass===total?0:1);
