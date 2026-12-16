// In-season Routes Run is an estimate, and the seed says so with `routes_estimated` (and
// `routes_calibrated` = the season the correction was fitted on). That flag has to survive
// every rebuild of the table on the way to the rankings page, or the ≈ button never shows.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},dataset:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},setAttribute(){},getAttribute(){return '';},appendChild(){},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){}};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},classList:{add(){},remove(){}}}),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},addEventListener(){}};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};global.confirm=()=>1;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.AbortController=class{constructor(){this.signal={}}abort(){}};global.localStorage={getItem:()=>null,setItem(){},removeItem(){}};global.fetch=()=>Promise.reject(new Error('offline'));
const fs=require('fs');const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`
  toast=function(){};
  return { data:advSumerData, table:sumerTableFor, view:(typeof sumerViewFor==='function'?sumerViewFor:null), note:sumerRoutesNote, est:_sumerEstCols, mark:tcEstMark,
    setNV:(nv)=>{ NFLVERSE=nv; }, setActive:(s)=>{ activeSeason=s; }, setRef:(r)=>{ sumerRefinement=r; } };
`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const cols=['Routes Run','Targets/Route Run','YPRR','Targets'];
const blk=(extra)=>Object.assign({columns:cols, players:{a:{values:[300,0.2,1.9,60]}}, refinements:{'3rd Down':{columns:cols, players:{a:{values:[60,0.2,1.5,12]}}}}}, extra||{});
app.setNV({
  '2025':{players:{WR:blk(), TE:blk()}},
  '2026':{players:{WR:blk({routes_estimated:true, routes_calibrated:2025}), TE:blk({routes_estimated:true, routes_calibrated:2025})}},
});
const D=app.data();
chk(D['2026'].WR.routes_estimated===true && D['2026'].TE.routes_estimated===true, 'the estimate flag reaches the rankings tables for the season in progress');
chk(D['2026'].WR.routes_calibrated===2025, 'so does the season the correction was fitted on');
chk(!D['2025'].WR.routes_estimated, 'a charted season is not marked');
app.setActive('2026');
chk(app.table('WR').routes_estimated===true, 'the table the page reads carries the flag');
app.setRef('3rd Down');
const r=app.table('WR');
chk(r.players.a.values[0]===60 && r.routes_estimated===true && r.routes_calibrated===2025, 'a situational split keeps it (its routes are the same estimate)');
app.setRef('');
const est=app.est([app.table('WR')]);
chk(est && est.has('Routes Run') && est.has('YPRR') && !est.has('Targets'), 'routes and the per-route rates are the marked columns; charted columns are not');
chk(est && /2025/.test(est.note), 'the note names the season the correction was fitted on');
chk(app.est([D['2025'].WR])===null, 'no marks on a charted season');
chk(/role="button"/.test(app.mark(est.note,'th-est')) && /tcEstPop\(event\)/.test(app.mark(est.note,'th-est')), 'the mark is a button that opens the note');

// the packed seed form: build_seed packs base+refinements into rows, bake_seed unpacks
const {execFileSync}=require('child_process');
const py=`
import json,sys
sys.path.insert(0,'.')
src=open('build_seed.py').read(); bk=open('bake_seed.py').read()
ok = '"routes_estimated", "routes_calibrated"' in src and '"routes_estimated", "routes_calibrated"' in bk
print('1' if ok else '0')
`;
chk(execFileSync('python3',['-c',py],{cwd:require('path').join(__dirname,'..')}).toString().trim()==='1', 'the seed packer and the baker both carry the flags');
chk(/blk\.routes_estimated\) dec\.routes_estimated=true/.test(code), 'the lazy season loader carries the flag when it unpacks a table');
console.log(`\nRESULT: ${pass}/${total} passed`);
process.exit(pass===total?0:1);
