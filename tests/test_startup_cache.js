// What a launch no longer does twice: the Sleeper player DB and the sum of the completed
// weeks are kept on the device, a seed is asked for by the hash of its own bytes, and the
// first screen starts from the NFL clock of the last launch instead of waiting for a probe.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',value:'',classList:{add(){},remove(){},toggle(){}},children:[],appendChild(){},querySelectorAll:()=>[],setAttribute(){},getAttribute(){return '';}};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}},addEventListener(){}};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){}};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));
global.AbortController=class{constructor(){this.signal={}}abort(){}};
const LS={}; global.localStorage={getItem:(k)=>(k in LS?LS[k]:null),setItem:(k,v)=>{LS[k]=String(v);},removeItem:(k)=>{delete LS[k];}};
// A Cache API, enough of one: named stores of url → {body, headers}.
const STORES={};
global.Response=class{ constructor(body,init){ this._b=String(body); this._h=(init&&init.headers)||{}; this.headers={get:(k)=>this._h[k]||null}; } async json(){ return JSON.parse(this._b); } };
global.caches={ open:async(name)=>{ const s=STORES[name]=STORES[name]||{}; return { match:async(u)=>s[String(u)]||undefined, put:async(u,r)=>{ s[String(u)]=r; }, delete:async(u)=>{ delete s[String(u)]; }, keys:async()=>Object.keys(s).map(url=>({url})) }; } };
const fs=require('fs');
const code=fs.readFileSync(require('path').join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return {
  TC_SEASON, versioned:_seedVersioned, manifest:tcSeedManifest, get:tcLocalGet, put:tcLocalPut,
  setFetch:(f)=>{ sleeperFetch=f; }, players:loadSleeperPlayers, clearPlayers:()=>{ sleeperPlayers=null; sleeperPlayersPromise=null; }, playersAt:()=>_sleeperPlayersAt,
  started:tcQbStarted, sumQ:sumWeeklyRangeQB,
  rows:liveSeasonRowsThroughWeek, records:liveSeasonRecordsFromRows, fold:_foldPlayerStints, season:(s)=>{ activeSeason=s; }, setPlayers:(p)=>{ sleeperPlayers=p; }, weekStats:fetchWeekStats, forget:()=>{ _weekStatsMem={}; _weekStatsAt={}; }, forgetBase:()=>{ _liveAggBase={key:null,agg:null}; },
  keep:tcStateKeep, adopt:tcStateAdoptKept, sig:tcStateSig, settle:tcStateSettle, applyState:_tcApplySleeperState, setBuild:null };`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
(async()=>{
console.log('=== a seed is asked for by the hash of its own bytes ===');
chk(app.versioned('seeds/triplecrown_seed.json', {files:{'triplecrown_seed.json.gz':'aaaaaaaaaaaa'}})==='seeds/triplecrown_seed.json' && app.manifest()===null,
    'an unstamped build (local, file://, the tests) adds nothing and never asks for a manifest');
// the stamped behaviour, with the build id switched on
const stamped=new Function(code.replace("const TC_BUILD_ID = '__TC_BUILD_ID__';","const TC_BUILD_ID = 'app123app123';")+`return { versioned:_seedVersioned, manifest:tcSeedManifest, fetchSeed:fetchSeedJson };`);
const asked=[];
global.DecompressionStream=undefined;
global.fetch=(u,o)=>{ asked.push([String(u),(o&&o.cache)||'']); if(/manifest\.json/.test(u)) return Promise.resolve({ok:true,json:async()=>({v:1,files:{'triplecrown_seed.json.gz':'aaaaaaaaaaaa','x.json':'bbbbbbbbbbbb'}})}); if(/triplecrown_seed\.json\?v=aaaaaaaaaaaa$/.test(u)) return Promise.resolve({ok:true,text:async()=>'{"season":2026}'}); return Promise.reject(new Error('no net')); };
const st=stamped();
const M={files:{'triplecrown_seed.json.gz':'aaaaaaaaaaaa','x.json':'bbbbbbbbbbbb'}};
chk(st.versioned('seeds/triplecrown_seed.json', M)==='seeds/triplecrown_seed.json?v=aaaaaaaaaaaa' && st.versioned('seeds/x.json', M)==='seeds/x.json?v=bbbbbbbbbbbb', 'a stamped build asks for file?v=<that file\'s hash> — the .gz entry speaks for its .json');
chk(st.versioned('seeds/other.json', M)==='seeds/other.json?v=app123app123' && st.versioned('seeds/triplecrown_seed.json', null)==='seeds/triplecrown_seed.json?v=app123app123', 'a file the manifest does not list, or no manifest at all, falls back to the app\'s build id');
chk(st.versioned('seeds/triplecrown_seed.inseason.json?wk=9', {files:{'triplecrown_seed.inseason.json.gz':'cccccccccccc'}})==='seeds/triplecrown_seed.inseason.json?wk=9&v=cccccccccccc', 'an existing query keeps its place');
await new Promise(r=>setTimeout(r,20)); asked.length=0;   // boot's own attempts are done
const got=await st.fetchSeed('seeds/triplecrown_seed.json');
const mf=asked.filter(a=>/manifest\.json/.test(a[0]));
chk(got && got.season===2026 && asked.some(a=>/triplecrown_seed\.json\?v=aaaaaaaaaaaa$/.test(a[0])), 'fetchSeedJson reads the manifest, then asks for the hashed URL');
await st.fetchSeed('seeds/triplecrown_seed.json');
chk(asked.filter(a=>/manifest\.json/.test(a[0])).length<=1 && (!mf.length || mf[0][1]==='no-cache'), 'the manifest is asked for once a page load, and never from the HTTP cache');
global.fetch=()=>Promise.reject(new Error('no net'));

console.log('=== the Sleeper player DB is kept between launches ===');
const DB={}; for(let i=0;i<1200;i++) DB['p'+i]={first_name:'A', last_name:'B'+i, position:i%2?'WR':'RB', team:'CIN'};
DB.DEF1={position:'DEF', team:'CIN'};
let pulls=0; app.setFetch(async(u)=>{ if(/players\/nfl/.test(u)){ pulls++; return DB; } throw new Error('no net'); });
const p1=await app.players(true);
chk(pulls===1 && Object.keys(p1).length===1200 && !p1.DEF1, 'first launch: one download, slimmed');
await new Promise(r=>setTimeout(r,5));
const kept=await app.get('sleeper-players');
chk(kept && kept.at>0 && Object.keys(kept.slim).length===1200, 'the slimmed DB is saved on the device with the time it was read');
app.clearPlayers();
const p2=await app.players(true);
chk(pulls===1 && Object.keys(p2).length===1200 && p2.p7.name==='A B7' && app.playersAt()===kept.at, 'next launch: no download — the saved copy, carrying its real age (so the staleness refresh still knows)');
app.clearPlayers();
await app.players(true, true);
chk(pulls===2, 'a forced refresh always goes to Sleeper');
await app.put('sleeper-players', {at:Date.now()-8*24*60*60*1000, slim:kept.slim}); app.clearPlayers();
await app.players(true);
chk(pulls===3, 'a copy more than a week old is not used');

console.log('=== the completed weeks are summed once ===');
app.TC_SEASON.year=2026; app.TC_SEASON.phase='regular'; app.TC_SEASON.week=4;   // weeks 1-3 done, week 4 in progress
const wkRows=(w)=>[{player_id:'1', team:w===3?'KC':'CIN', position:'WR', stats:{gp:1, rec:w, rec_yd:10*w, rec_ypr:10, pos_rank_ppr:w}},
                   {player_id:'2', team:'CIN', position:'RB', stats:w===2?{}:{gp:w===1?0:1, rush_att:5, rush_yd:20}}];
let wkPulls=[]; app.setFetch(async(u)=>{ const m=/stats\/nfl\/2026\/(\d+)/.exec(u); if(!m) throw new Error('no net'); wkPulls.push(+m[1]); return wkRows(+m[1]); });
const first=await app.rows('2026', 4, {optional:[4]});
const byId=(rows)=>Object.fromEntries(rows.map(r=>[r.player_id, r]));
const f=byId(first);
chk(wkPulls.slice().sort().join()==='1,2,3,4' && f['1'].stats.rec===10 && f['1'].stats.rec_yd===100 && f['1'].stats.gp===4 && f['1'].stats.rec_ypr===10 && f['1'].stats.pos_rank_ppr===undefined && f['2'].stats.gp===2 && f['2'].stats.rush_att===15,
    'the first build pulls every week: counting stats add up, rates are recomputed, ranks are left out, games are weeks played');
await new Promise(r=>setTimeout(r,5));
const base=await app.get('live-agg|2026|3');
chk(base && base.v===3 && base.agg['1|CIN'].stats.rec===3 && base.agg['1|CIN']._weeks===2 && base.agg['1|KC'].stats.rec===3 && base.agg['1|KC']._last===3 && base.at>0, 'the sum of the three completed weeks is saved per player and club (before the week in progress was added)');
wkPulls=[]; app.forget(); app.forgetBase();
const second=await app.rows('2026', 4, {optional:[4]});
chk(wkPulls.join()==='4' && JSON.stringify(byId(second))===JSON.stringify(f), 'next launch: only the week in progress is fetched, and the season comes out identical');
wkPulls=[];
const third=await app.rows('2026', 4, {optional:[4]});
chk(JSON.stringify(byId(third))===JSON.stringify(f) && (await app.get('live-agg|2026|3')).agg['1|KC'].stats.rec===3, 'again in the same session: the kept sum is not disturbed by being used');
await app.put('live-agg|2026|3', Object.assign({}, base, {at:Date.now()-25*60*60*1000})); app.forget(); app.forgetBase(); wkPulls=[];
await app.rows('2026', 4, {optional:[4]}); await new Promise(r=>setTimeout(r,5));
chk(wkPulls.join()==='4' && (Date.now()-(await app.get('live-agg|2026|3')).at)<5000, 'a sum more than a day old is rebuilt from the saved weeks (each of which knows when it must be re-read)');
app.forget(); app.forgetBase(); wkPulls=[];
const past=await app.rows('2025', 3, null);
chk(wkPulls.length===0 && past===null, 'another season never reads this one\'s sum');

console.log('=== a mid-season move: what he did for each club ===');
app.forget(); app.forgetBase();
const stn=await app.rows('2026', 4, {optional:[4], byTeam:true});
const s1=stn.filter(r=>r.player_id==='1').sort((a,b)=>a.team<b.team?-1:1);
chk(s1.length===2 && s1[0].team==='CIN' && s1[0].stats.rec===7 && s1[0].stats.gp===3 && s1[1].team==='KC' && s1[1].stats.rec===3 && s1[1].stats.gp===1 && s1[1].stats.rec_yd===30,
    'asked by club: weeks 1, 2 and 4 for the Bengals (7 catches in 3 games), week 3 for the Chiefs (3 in 1)');
chk(stn.filter(r=>r.player_id==='2').length===1, 'a player who never moved is one row either way');
chk(f['1'].team==='CIN' && first.filter(r=>r.player_id==='1').length===1, 'asked by player (the leaders): one season line, under the club he was last on');
const recs=app.records(stn).filter(r=>r.pid==='1');
chk(recs.length===2 && recs.map(r=>r.team).sort().join()==='CIN,KC', 'both stints become history records, so each club\'s page shows its own share');
console.log('=== a quarterback\'s games are the games he led ===');
chk(app.started({gp:1, off_snp:60, tm_off_snp:64})===true && app.started({gp:1, off_snp:32, tm_off_snp:64})===true, 'half the snaps or more is a start');
chk(app.started({gp:1, off_snp:6, tm_off_snp:75})===false && app.started({gp:1, tm_off_snp:64})===false, 'mop-up duty is not — nor a week he was active with the team\'s snaps logged and none his own');
chk(app.started({gp:1})===true && app.started({off_snp:60, tm_off_snp:64})===false && app.started(null)===false, 'no snap counts that week: it counts if he played; no game, no start');
const qbRows=(w)=>[{player_id:'qb1', team:'CIN', position:'QB', stats:{gp:1, off_snp:60, tm_off_snp:64, pass_att:35, pass_yd:280}},
                   {player_id:'qb2', team:'CIN', position:'QB', stats:(w===2||w===4)?{gp:1, off_snp:4, tm_off_snp:64, pass_att:w===4?1:0}:{tm_off_snp:64}},
                   {player_id:'wr9', team:'CIN', position:'WR', stats:{gp:1, off_snp:10, tm_off_snp:64, rec:1}}];
app.setFetch(async(u)=>{ const m=/stats\/nfl\/2026\/(\d+)/.exec(u); if(!m) throw new Error('no net'); return qbRows(+m[1]); });
for(const k in STORES['tc-sleeper-weeks-v1']||{}) delete STORES['tc-sleeper-weeks-v1'][k];
for(const k in STORES['tc-local-v1']||{}) if(/live-agg/.test(k)) delete STORES['tc-local-v1'][k];
app.forget(); app.forgetBase();
const qr=byId(await app.rows('2026', 4, {optional:[4], byTeam:true}));
chk(qr.qb1.stats.gp===4 && qr.qb1.stats.gp_app===4 && qr.qb1.stats.pass_att===140, 'the starter: four games led, four appearances');
chk(qr.qb2.stats.gp===0 && qr.qb2.stats.gp_app===2 && qr.qb2.stats.pass_att===1, 'the backup who mopped up twice: no games led, two appearances, his one pass still counted');
chk(qr.wr9.stats.gp===4 && qr.wr9.stats.gp_app===undefined, 'everyone else: games are games played, whatever the snap share');
app.forget(); app.forgetBase();
const qr2=byId(await app.rows('2026', 4, {optional:[4], byTeam:true}));
chk(qr2.qb1.stats.gp===4 && qr2.qb2.stats.gp===0 && qr2.qb2.stats.gp_app===2, 'and the same from the kept sum on the next launch');
chk(app.sumQ({1:{team:'CIN',stats:{gp:1,off_snp:60,tm_off_snp:64,pass_yd:200}},2:{team:'CIN',stats:{gp:1,off_snp:3,tm_off_snp:64,pass_yd:9}}},'CIN',1,2).games_played===1 && app.sumQ({1:{team:'CIN',stats:{gp:1,off_snp:60,tm_off_snp:64,pass_yd:200}},2:{team:'CIN',stats:{gp:1,off_snp:3,tm_off_snp:64,pass_yd:9}}},'CIN',1,2).pass_yards===209, 'a week window counts games the same way, and still adds every yard');
app.setFetch(async(u)=>{ const m=/stats\/nfl\/2026\/(\d+)/.exec(u); if(!m) throw new Error('no net'); wkPulls.push(+m[1]); return wkRows(+m[1]); });
for(const k in STORES['tc-local-v1']||{}) if(/live-agg/.test(k)) delete STORES['tc-local-v1'][k];
app.forget(); app.forgetBase();

console.log('=== the league-wide rankings fold the stints back into one line ===');
const mk=(team,games,yds)=>({name:'Mover',player_id:'77',team,pos:'WR',games,receiving_yards:yds,receptions:yds/10,receiving_targets:yds/5,receiving_tds:1,rushing_yards:0,rushing_tds:0,rushing_attempts:0,passing_yards:0,passing_tds:0,passing_attempts:0,passing_completions:0,interceptions_thrown:0,fumbles_lost:0});
const L=[mk('IND',8,350), {name:'Stay',player_id:'78',team:'IND',pos:'WR',games:13,receiving_yards:900}, mk('SF',5,240), {name:'No Id',player_id:null,team:'SF',pos:'WR',games:1,receiving_yards:5}];
app.season('2025'); app.fold(L);
chk(L.length===3 && L.filter(p=>p.player_id==='77').length===1, 'two stints, one row');
const mv=L.find(p=>p.player_id==='77');
chk(mv.team==='IND' && mv.games===13 && mv.receiving_yards===590 && mv.receptions===59 && mv.receiving_tds===2 && mv.stint_teams.join()==='IND,SF', 'a finished season: his totals, under the club he played the most for');
const L2=[mk('IND',8,350), mk('SF',5,240)];
app.season('2026'); app.setPlayers({'77':{team:'SF'}}); app.fold(L2);
chk(L2.length===1 && L2[0].team==='SF' && L2[0].receiving_yards===590 && L2[0].games===13, 'the season in progress: under the club he is on now');
app.setPlayers(null);

console.log('=== a saved week: final once a later week has finished, a day otherwise ===');
app.setFetch(async(u)=>{ const m=/stats\/nfl\/2026\/(\d+)/.exec(u); if(!m) throw new Error('no net'); wkPulls.push(+m[1]); return wkRows(+m[1]); });
for(const k in STORES['tc-sleeper-weeks-v1']) delete STORES['tc-sleeper-weeks-v1'][k];
app.forget(); wkPulls=[]; await app.weekStats('2026', 3); await new Promise(r=>setTimeout(r,5));
const store=STORES['tc-sleeper-weeks-v1'], k3=Object.keys(store).find(u=>/\/2026\/3\b/.test(u));
chk(wkPulls.join()==='3' && store[k3].headers.get('X-TC-Done')==='3', 'week 3 saved while it is the latest completed week');
app.forget(); wkPulls=[]; await app.weekStats('2026', 3);
chk(wkPulls.length===0, 'the same day: served from the device');
store[k3]._h['X-TC-At']=String(Date.now()-25*60*60*1000); app.forget(); wkPulls=[]; await app.weekStats('2026', 3);
chk(wkPulls.join()==='3', 'a day later it is read again from Sleeper');
store[k3]._h['X-TC-At']=String(Date.now()-25*60*60*1000); app.setFetch(async()=>{ throw new Error('offline'); }); app.forget();
const off=await app.weekStats('2026', 3);
chk(Array.isArray(off) && off.length===2, 'offline, yesterday\'s copy still answers');
store[k3]._h['X-TC-Done']='4'; store[k3]._h['X-TC-At']=String(Date.now()-30*24*60*60*1000); app.forget();
app.setFetch(async(u)=>{ wkPulls.push(u); return []; }); wkPulls=[];
chk((await app.weekStats('2026', 3)).length===2 && wkPulls.length===0, 'saved after week 4 had also finished: final, however old');

console.log('=== the first screen starts from the last launch\'s NFL clock ===');
app.TC_SEASON.week=1; app.TC_SEASON.phase='pre'; app.TC_SEASON.source='guess';
chk(app.adopt()===null, 'nothing kept: the launch waits for the probe as before');
app.keep({season:'2026', league_season:'2026', season_type:'regular', week:14, display_week:14});
app.TC_SEASON.week=1; app.TC_SEASON.phase='pre';
const sig=app.adopt();
chk(sig==='2026|regular|14|14' && app.TC_SEASON.week===14 && app.TC_SEASON.phase==='regular', 'a clock kept from a recent launch is adopted at once');
chk(app.settle(sig)===false, 'the probe agrees: nothing happens');
app.applyState({season:'2026', league_season:'2026', season_type:'regular', week:15, display_week:14});
let reloads=0; global.location={protocol:'https:', reload(){ reloads++; }}; const SS={}; global.sessionStorage={getItem:(k)=>SS[k]||null, setItem:(k,v)=>{SS[k]=v;}};
chk(app.settle(sig)===true && reloads===1, 'the probe disagrees (the week rolled): the page starts over once on the right clock');
chk(app.settle(sig)===false && reloads===1, 'and never loops');
LS.tc_nfl_state_v1=JSON.stringify({at:Date.now()-13*60*60*1000, st:{season:'2026', season_type:'regular', week:14}});
chk(app.adopt()===null, 'a clock more than half a day old is not trusted');
app.TC_SEASON.frozen=true; app.keep({season:'2026', season_type:'regular', week:9});
chk(app.adopt()===null, 'a frozen time machine keeps its own clock');
console.log(`\nRESULT: ${pass}/${total} ${pass===total?'ALL PASS':'SOME FAILED'}`);
process.exit(pass===total?0:1);
})();
