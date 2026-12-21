// Ask TripleCrown reads what the MCP server serves. The on-device data browser (app_data)
// carries every section the MCP bake has, under the same name, so a question gets the same
// data whether it is asked in the app (even on a keyless, offline engine) or through the
// connector. A section added to the bake with no root here fails this test.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},dataset:{},classList:{add(){},remove(){},toggle(){}},setAttribute(){},getAttribute(){return '';},appendChild(){},querySelectorAll:()=>[],addEventListener(){}};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){}}),body:{appendChild(){}},addEventListener(){}};
global.window={};global.Chart=function(){return{destroy(){}}};global.confirm=()=>1;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.AbortController=class{constructor(){this.signal={}}abort(){}};global.localStorage={getItem:()=>null,setItem(){},removeItem(){}};global.fetch=()=>Promise.reject(new Error('offline'));
const fs=require('fs'), path=require('path');
const ROOT=path.join(__dirname,'..');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return { roots:_ltRoots, call:tcLocalToolCall, NOT_LOCAL:TC_APP_DATA_NOT_LOCAL, LAZY:TC_APP_DATA_LAZY, defs:tcLocalToolDefs,
  setPack:(season,pack)=>{ NFLVERSE[season]=Object.assign(NFLVERSE[season]||{}, {adv_weekly:pack}); },
  setProspects:(p)=>{ PROSPECTS=p; }, setEnsure:(f)=>{ ensureNflverseSection=f; }, setSos:(s)=>{ SOS=s; }, setEcr:(e)=>{ ECR=e; } };`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};

(async()=>{
  const bs=await import(path.join(ROOT,'tools','mcp_worker','bake_seed.js'));
  const mcp=Object.keys(bs.loadAll(path.join(ROOT,'seeds')));
  const local=Object.keys(app.roots());

  console.log('=== every MCP section has a root on the device ===');
  const missing=mcp.filter(k=>!local.includes(k) && !app.NOT_LOCAL[k]);
  chk(mcp.length>=30, `the MCP serves ${mcp.length} sections`);
  chk(missing.length===0, 'each one is an app_data root of the same name' + (missing.length ? ' — MISSING ON DEVICE: '+missing.join(', ') : ''));
  chk(Object.keys(app.NOT_LOCAL).every(k=>mcp.includes(k) && !local.includes(k) && app.NOT_LOCAL[k].length>20), 'the few left out say why, and none of those is quietly served after all');
  chk(['betrayal','prospects','adv_weekly','seed','ecr','history','contracts','sos','trade_values','dynasty_values','cfb','def_weekly','ol_weekly','coaching'].every(k=>local.includes(k)), 'projections, ranks, history, contracts, values, college, the weekly files, prospects and the Betrayal Index are all there');
  const desc=app.defs().find(t=>t.name==='app_data').description;
  chk(/betrayal/.test(desc) && /prospects/.test(desc) && /every section the TripleCrown MCP server serves/.test(desc), 'the tool tells the model those roots exist');

  console.log('=== and they read ===');
  app.setSos({CIN:{rank:3, win_total:9.5}});
  chk(/"rank":3/.test(await app.call('app_data',{path:'sos.CIN'})), 'a seed table: sos.CIN');
  const G=[]; [1,2,3].forEach(w=>{ G.push([w,'AAA','q1','Ace Alpha',10,11,-9]); G.push([w,'BBB','q2','Bo Bravo',-5,-4,6]); });
  app.setPack('2031',{weeks:[1,2,3],cols:[],teams:{},qb_games:G});
  let r=await app.call('app_data',{path:'betrayal.2031.quarterbacks'});
  chk(/Ace Alpha/.test(r) && /"qb_rank":1/.test(r) && /"dst_rank":2/.test(r) && /"betrayal":1/.test(r) && /"betrayal":-1/.test(r), 'betrayal.<season>.quarterbacks: both ranks and the gap, as the MCP serves them');
  r=await app.call('app_data',{path:'adv_weekly.2031.qb_games'});
  chk(/6 items/.test(r) && /Bo Bravo/.test(r), 'adv_weekly.<season>.qb_games: the starts behind it');
  app.setProspects({class:2027, players:[{name:'Test Passer', pos:'QB', college:'State', score:88}], scout:{players:[{rank:1, name:'Test Passer'}]}});
  r=await app.call('app_data',{path:'prospects.players'});
  chk(/Test Passer/.test(r) && /"score":88/.test(r), 'prospects.players: the draft class');

  console.log('=== a section still in its file is fetched when asked for ===');
  let asked=[]; app.setEnsure((sec,season)=>{ asked.push([sec,season]); return Promise.resolve(true); });
  await app.call('app_data',{path:'betrayal.2030'});
  await app.call('app_data',{path:'def_weekly'});
  chk(asked.length===2 && asked[0][0]==='adv_weekly' && asked[0][1]==='2030' && asked[1][0]==='def_weekly', 'asking for betrayal or a weekly file loads its sidecar first');
  asked=[]; await app.call('app_data',{path:'sos'});
  chk(asked.length===0, 'a table already in memory fetches nothing');
  app.setEnsure(()=>new Promise(()=>{}));
  const t0=Date.now(); const never=app.call('app_data',{path:'ecr'}); await never;
  chk(Date.now()-t0<1000, 'and a slow file never holds up a different question');

  console.log('\nRESULT: '+pass+'/'+total+' '+(pass===total?'ALL PASS':'SOME FAILED'));
  process.exit(pass===total?0:1);
})();
