// Import — with corrected multi-analyst averaging
// ─────────────────────────────────────────────────────────────────────────────
function triggerImport(){document.getElementById('importFile').click();}
function handleImport(e){
  const f=e.target.files[0]; if(!f) return;
  const r=new FileReader();
  r.onload=ev=>{
    try{
      const p=JSON.parse(ev.target.result);
      if(!p.projections||!Array.isArray(p.projections)) throw new Error('Expected {projections:[...]}');
      loadProjections(p);
    }catch(err){toast('Import failed: '+err.message,'err');}
  };
  r.readAsText(f); e.target.value='';
}

// Average a group of same-player rows across analysts.
// IMPORTANT: receiving_targets can be a string; parse defensively. Average each
// numeric field independently (true per-field mean) to match expectations.
function averageGroup(group){
  if(group.length===1) return {...group[0]};
  const out={...group[0]};
  const NUM=['passing_yards','passing_touchdowns','passing_completions','passing_attempts',
    'rushing_yards','rushing_touchdowns','rushing_attempts','rushing_yards_per_attempt',
    'receptions','receiving_yards','receiving_touchdowns','receiving_yards_per_reception',
    'receiving_targets','interceptions_thrown','fumbles_lost','risk','upside',
    'adp','adp_ppr','adp_half_ppr','adp_2qb'];
  NUM.forEach(k=>{
    let sum=0,cnt=0;
    group.forEach(p=>{
      let v=p[k];
      if(v===null||v===undefined||v==='') return;
      v=parseFloat(v);
      if(!isNaN(v)){sum+=v;cnt++;}
    });
    out[k]= cnt>0 ? sum/cnt : 0;
  });
  out.analyst_name=[...new Set(group.map(p=>p.analyst_name).filter(Boolean))].join('+');
  return out;
}

function loadProjections(data){
  const players=data.projections;
  // Notes travel with a file when it has them, but a file WITHOUT a playerNotes block (an
  // analyst export, an older cloud save) must not wipe the notes you already have — merge.
  if(data.playerNotes && typeof data.playerNotes==='object'){
    playerNotes = Object.assign({}, playerNotes||{}, data.playerNotes);
  }
  // The draft shortlist travels the same way, under the same rule: merge, never
  // wipe on a file that simply doesn't carry one.
  if(typeof draftStars!=='undefined' && data.draftStars && typeof data.draftStars==='object'
     && !Array.isArray(data.draftStars)){
    Object.keys(data.draftStars).forEach(k=>{
      if(k==='__proto__'||k==='constructor'||k==='prototype') return;
      if(data.draftStars[k]) draftStars[k]=1;
    });
    try{ localStorage.setItem('tc_draft_stars', JSON.stringify(draftStars)); }catch(e){}
  }
  // A file always describes the projection season. Leave any reference season we were
  // looking at, and point the roster base back at the projection seed, BEFORE the roster
  // fill below reads getBase() — otherwise 2024's roster is imported as the working set.
  if(activeSeason!=='proj'){
    activeSeason='proj';
    if(typeof projSeed!=='undefined' && projSeed) SEED=projSeed;
    else if(typeof seasonStatsCache!=='undefined' && seasonStatsCache && seasonStatsCache.proj) SEED=seasonStatsCache.proj;
  }
  // Receptions without targets (most analyst exports): derive targets the way the seed does,
  // or every receiver without a targets column lands at a zero baseline.
  (players||[]).forEach(p=>{
    const tg=parseFloat(p.receiving_targets); const rc=parseFloat(p.receptions);
    if(!(tg>0) && rc>0){
      const cr = (String(p.fantasy_position||p.pos||'').toUpperCase()==='TE') ? 0.68 : 0.65;
      p.receiving_targets = Math.round(rc/cr);
    }
  });
  // Group by player_id when present, else name+team. Only treat as "same player"
  // when BOTH id matches AND team matches (avoids merging a traded player's two teams).
  const useIds=players.some(p=>p.player_id!==undefined&&p.player_id!==null);
  const groupsMap={};
  players.forEach(p=>{
    const idPart=useIds?(p.player_id!=null?p.player_id:('name:'+p.name)):('name:'+p.name);
    const key=`${idPart}::${p.team||'FA'}::${p.fantasy_position||'?'}`;
    (groupsMap[key]=groupsMap[key]||[]).push(p);
  });
  const groups=Object.values(groupsMap);
  const multiAnalyst=groups.some(g=>g.length>1);
  const analysts=[...new Set(players.map(p=>p.analyst_name).filter(Boolean))];
  const merged=groups.map(averageGroup);
  const projKey=p=>p.player_id!=null?('id:'+p.player_id):('nm:'+normName(p.name));

  // Store per-analyst data so the Rankings "Switch Analyst" picker can replay any single
  // analyst's rows (or the averaged default) without re-importing.
  if(multiAnalyst){
    importedRawPayload={projections:players, playerNotes:data.playerNotes||{},
      draftStars:data.draftStars||{}};
    importedAnalystData={_avg:merged};
    analysts.forEach(a=>{ importedAnalystData[a]=players.filter(p=>p.analyst_name===a); });
  } else {
    importedAnalystData=null;
    importedRawPayload=null;
  }

  const sn=multiAnalyst?`Avg: ${analysts.join('+')} ${merged[0]?.season||''}`
    :`${merged[0]?.analyst_name||'Imported'} ${merged[0]?.season||''}`;
  document.getElementById('scenarioName').value=sn.trim();

  const byTeam={};
  merged.forEach(p=>{if(p.team)(byTeam[p.team]=byTeam[p.team]||[]).push(p);});
  userProj={};
  workingProj=userProj;
  TEAMS.forEach(team=>{
    const tp=byTeam[team]; if(!tp||!tp.length) return;
    const qbs=tp.filter(p=>p.fantasy_position==='QB'
      && (parseFloat(p.passing_attempts)>0 || parseFloat(p.passing_yards)>0 || parseFloat(p.games_played)>0))
      .sort((a,b)=>b.passing_yards-a.passing_yards);
    const wrs=tp.filter(p=>p.fantasy_position==='WR');
    const tes=tp.filter(p=>p.fantasy_position==='TE');
    const rbs=tp.filter(p=>p.fantasy_position==='RB');
    ensureTeam(team,qbs.length?qbs:null);
    const state=userProj[team];
    state.edited=true;   // an imported projection IS this team's worked-on state
    if(qbs.length){
      state.qbs=qbs.map((qb,i)=>({
        name:qb.name,headshot:qb.headshot||null,slug:qb.slug||null,player_id:qb.player_id||null,
        adp:parseFloat(qb.adp)||999,adp_ppr:parseFloat(qb.adp_ppr)||999,
        adp_half_ppr:parseFloat(qb.adp_half_ppr)||999,adp_2qb:parseFloat(qb.adp_2qb)||999,
        passing_yards:parseFloat(qb.passing_yards)||0,
        passing_tds:parseFloat(qb.passing_touchdowns)||0,
        passing_attempts:parseFloat(qb.passing_attempts)||0,
        passing_completions:parseFloat(qb.passing_completions)||0,
        interceptions_thrown:parseFloat(qb.interceptions_thrown)||0,
        qb_rush_yards:parseFloat(qb.rushing_yards)||0,
        qb_rush_tds:parseFloat(qb.rushing_touchdowns)||0,
        qb_rush_attempts:parseFloat(qb.rushing_attempts)||0,
        games_played:parseFloat(qb.games_played)||0,
        snap_share:1/qbs.length,
      }));
      // Games decide who counts toward team totals: teamPassAtt/teamPassTDs (and therefore
      // the receiving target pool) only include QBs with games>0. Imported files almost never
      // carry games_played, so estimate each QB's games from their share of the team's
      // projected passing yards — the same committee-aware rule the Sleeper import uses
      // (projectQBGames). This keeps a genuine timeshare (e.g. LV Cousins/Mendoza) with BOTH
      // QBs active instead of crowning the top-yardage QB with a full season and zeroing the
      // rest, which otherwise halves that team's receiving projections.
      const hasExplicitGames=state.qbs.some(q=>(q.games_played||0)>0);
      if(hasExplicitGames){
        state.qbs.forEach(q=>{ q.games=(q.games_played||0)>0?q.games_played:0; });
      } else {
        projectQBGames(state.qbs);   // sets q.games (+ q.games_played) from passing-yards share
      }
      // base_games converts each QB's SEASON totals to a per-game pace; anchor it to their
      // projected games so pace×games reproduces the imported line (a 0-game backup keeps a
      // 1-game denominator so its rate survives if dialed up later).
      state.qbs.forEach(q=>{ q.base_games=(q.games||0)>0?q.games:1; });
      // Preserve roster QBs the import omits (no passing line) at a ZERO baseline — the same
      // guarantee as the WR/RB fill below, so a backup/rookie QB on the projected roster stays
      // selectable instead of disappearing. games=0 keeps them out of team totals until dialed
      // up; appended last (gp=0) so the imported starter stays qbs[0] for snap-share assignment.
      const qbSeen=new Set(state.qbs.map(projKey));
      getBase(team,'QB').forEach(qb=>{
        const k=projKey(qb); if(qbSeen.has(k)) return; qbSeen.add(k);
        state.qbs.push({
          name:qb.name,headshot:qb.headshot||null,slug:qb.slug||null,player_id:qb.player_id||null,
          adp:parseFloat(qb.adp)||999,adp_ppr:parseFloat(qb.adp_ppr)||999,
          adp_half_ppr:parseFloat(qb.adp_half_ppr)||999,adp_2qb:parseFloat(qb.adp_2qb)||999,
          passing_yards:0,passing_tds:0,passing_attempts:0,passing_completions:0,interceptions_thrown:0,
          qb_rush_yards:0,qb_rush_tds:0,qb_rush_attempts:0,
          games_played:0,games:0,base_games:1,snap_share:0,
        });
      });
      assignQBSnapShares(state.qbs);
      state.activeQB=0;
    }
    const recv=[...wrs,...tes,...rbs.filter(p=>parseFloat(p.receiving_targets||0)>5)]
      .filter(p=>parseFloat(p.receiving_targets||0)>0)
      .sort((a,b)=>parseFloat(b.receiving_targets||0)-parseFloat(a.receiving_targets||0));
    // Preserve the initial projected roster: any WR/TE (or receiving RB) the import omits stays
    // selectable at a ZERO baseline — the same guarantee as copying a previous season, so a
    // player without an imported line isn't dropped as an option. ensureTeam() (above) already
    // merged the live Sleeper roster into the seed, so getBase carries the full projected corps.
    const rosterRecv=[...getBase(team,'WR'),...getBase(team,'TE'),
      ...getBase(team,'RB').filter(p=>(parseFloat(p.receiving_targets)||0)>5||(parseFloat(p.receptions)||0)>5)];
    const recvRows=[]; const recvSeen=new Set();
    recv.forEach(p=>{ const k=projKey(p); if(recvSeen.has(k)) return; recvSeen.add(k);
      recvRows.push({name:p.name,pos:p.fantasy_position,headshot:p.headshot||null,slug:p.slug||null,player_id:p.player_id||null,
        tgts:parseFloat(p.receiving_targets)||0,yds:parseFloat(p.receiving_yards)||0,rec:parseFloat(p.receptions)||0,tds:parseFloat(p.receiving_touchdowns)||0,
        adp:parseFloat(p.adp)||999,adp_ppr:parseFloat(p.adp_ppr)||999,adp_half_ppr:parseFloat(p.adp_half_ppr)||999,adp_2qb:parseFloat(p.adp_2qb)||999}); });
    rosterRecv.forEach(p=>{ const k=projKey(p); if(recvSeen.has(k)) return; recvSeen.add(k);
      recvRows.push({name:p.name,pos:p.pos,headshot:p.headshot||null,slug:p.slug||null,player_id:p.player_id||null,
        tgts:0,yds:0,rec:0,tds:0,fill:!!p.roster_fill,
        adp:parseFloat(p.adp)||999,adp_ppr:parseFloat(p.adp_ppr)||999,adp_half_ppr:parseFloat(p.adp_half_ppr)||999,adp_2qb:parseFloat(p.adp_2qb)||999}); });
    if(recvRows.length){
      const importedTargetTotal=recvRows.reduce((s,p)=>s+p.tgts,0);
      const tot=importedTargetTotal||1;
      const totTDs=recvRows.reduce((s,p)=>s+p.tds,0)||0;
      const qbPassTDTotal=teamPassTDs(state);
      // Preserve imported receiving TD lines exactly on load by pegging share to the QB
      // passing-TD pool when available. If the file has no QB pass-TD context, fall back
      // to the receivers' own total so ratios still render deterministically.
      const tdPool=(qbPassTDTotal>0?qbPassTDTotal:totTDs);
      state.passing_shares=recvRows.map(p=>{
        return {name:p.name,pos:p.pos,headshot:p.headshot,slug:p.slug,player_id:p.player_id,fill:!!p.fill,
          baseline_targets:p.tgts,baseline_yards:p.yds,baseline_tds:p.tds,baseline_rec:p.rec,
          share:p.tgts/tot, td_share:tdPool>0?p.tds/tdPool:1/recvRows.length,
          ypt:p.tgts>0?p.yds/p.tgts:9, catch_rate:p.tgts>0?p.rec/p.tgts:0.65,
          adp:p.adp,adp_ppr:p.adp_ppr,adp_half_ppr:p.adp_half_ppr,adp_2qb:p.adp_2qb};
      });
      // Anchor target math to imported totals so receiver lines remain exactly as imported;
      // mismatch vs QB attempts is surfaced by the existing discrepancy banner + reconcile.
      state.team_targets=importedTargetTotal;
      state.base_pass_att=teamPassAtt(state);
    }
    const rushers=rbs.filter(p=>parseFloat(p.rushing_attempts||0)>0)
      .sort((a,b)=>parseFloat(b.rushing_attempts||0)-parseFloat(a.rushing_attempts||0));
    // Preserve roster RBs the import omits at a ZERO baseline (still selectable), mirroring the
    // copy-from-season behavior; team totals stay anchored to the imported (real) carries only.
    const rosterRush=getBase(team,'RB').filter(p=>(parseFloat(p.rushing_attempts)||0)>0||(parseFloat(p.adp)||999)<300);
    const rushRows=[]; const rushSeen=new Set();
    rushers.forEach(p=>{ const k=projKey(p); if(rushSeen.has(k)) return; rushSeen.add(k);
      rushRows.push({name:p.name,headshot:p.headshot||null,slug:p.slug||null,player_id:p.player_id||null,
        att:parseFloat(p.rushing_attempts)||0,yds:parseFloat(p.rushing_yards)||0,tds:parseFloat(p.rushing_touchdowns)||0,
        adp:parseFloat(p.adp)||999,adp_ppr:parseFloat(p.adp_ppr)||999,adp_half_ppr:parseFloat(p.adp_half_ppr)||999,adp_2qb:parseFloat(p.adp_2qb)||999}); });
    rosterRush.forEach(p=>{ const k=projKey(p); if(rushSeen.has(k)) return; rushSeen.add(k);
      rushRows.push({name:p.name,headshot:p.headshot||null,slug:p.slug||null,player_id:p.player_id||null,
        att:0,yds:0,tds:0,fill:!!p.roster_fill,
        adp:parseFloat(p.adp)||999,adp_ppr:parseFloat(p.adp_ppr)||999,adp_half_ppr:parseFloat(p.adp_half_ppr)||999,adp_2qb:parseFloat(p.adp_2qb)||999}); });
    if(rushRows.length){
      const tot=rushRows.reduce((s,p)=>s+p.att,0)||1;
      const totYds=rushRows.reduce((s,p)=>s+p.yds,0)||0;
      const totTDs=rushRows.reduce((s,p)=>s+p.tds,0)||0;
      state.rushing.total_attempts=tot;
      state.rushing.total_yards=totYds;
      state.rushing.ypa=tot>0?totYds/tot:4.0;
      state.rushing.total_rush_tds=totTDs;
      state.rushing.shares=rushRows.map(p=>{
        return {name:p.name,pos:'RB',headshot:p.headshot,slug:p.slug,player_id:p.player_id,fill:!!p.fill,
          baseline_att:p.att,baseline_yards:p.yds,baseline_tds:p.tds,
          share:p.att/tot, td_share:totTDs>0?p.tds/totTDs:1/rushRows.length,
          ypc:p.att>0?p.yds/p.att:4.0,
          adp:p.adp,adp_ppr:p.adp_ppr,adp_half_ppr:p.adp_half_ppr,adp_2qb:p.adp_2qb};
      });
    }
  });
  // Snapshot for two-stage reset
  importedSnapshot=deepCopy(userProj);
  dirtySinceImport=false;
  // A fresh import replaces whatever baseline a Manager load set up (tcLoadProjection
  // re-baselines right after this call); every team is flagged edited above.
  projBaseline=null;

  // Imported files define projection-season working data; force projection context and
  // bust all rankings/player caches so repeated imports cannot reuse stale rows/FPTS/VOR.
  activeSeason='proj';
  if(typeof invalidateBuildPlayerCache==='function') invalidateBuildPlayerCache();
  else if(typeof invalidateRankingsRenderCache==='function') invalidateRankingsRenderCache();

  if(typeof syncAppChrome==='function') syncAppChrome();
  if(typeof renderSeasonTabs==='function') renderSeasonTabs();
  if(typeof saveSession==='function') saveSession();   // an import is an edit; persist it
  renderSidebar();
  if(multiAnalyst) toast(`⚠️ ${analysts.length} analysts averaged: ${analysts.join(', ')}`,'ok');
  else toast(`Loaded ${merged.length} players · ${Object.keys(byTeam).length} teams`,'ok');
  if(currentPhase==='Rankings') renderContent();
  else if(currentTeam&&userProj[currentTeam]) renderContent();
  else{currentTeam=null;document.getElementById('content').innerHTML=`<div class="empty">
    <div class="empty-icon">${TC_ICON("check","tc-ico-lg")}</div><div class="empty-title">Projections loaded${multiAnalyst?' (averaged)':''}</div>
    <div class="empty-body">${merged.length} players · ${analysts.length>1?analysts.join(', ')+' averaged':'analyst: '+(analysts[0]||'n/a')}<br>Select any team to review and edit.</div></div>`;}
}

// ─────────────────────────────────────────────────────────────────────────────
// Export
// ─────────────────────────────────────────────────────────────────────────────
function buildOutput(){
  const analyst=document.getElementById('scenarioName').value||'Me';
  const out=[];
  TEAMS.forEach(team=>{
    const state=userProj[team]; if(!state) return;
    const totalTgts=teamTargetPool(state);
    const totalPassTDs=teamPassTDs(state);
    state.qbs.forEach(qb=>{
      const bp=getBase(team,'QB').find(x=>x.name===qb.name)||getBase(team,'QB')[0]||{};
      out.push({season:PROJ_SEASON,analyst_name:analyst,name:qb.name,fantasy_position:'QB',team,
        player_id:qb.player_id||null,
        headshot:qb.headshot||null,slug:qb.slug||null,
        passing_yards:Math.round(qb.passing_yards),passing_touchdowns:Math.round(qb.passing_tds),
        passing_attempts:Math.round(qb.passing_attempts),passing_completions:Math.round(qb.passing_completions),
        interceptions_thrown:Math.round(qb.interceptions_thrown),
        rushing_yards:Math.round(qb.qb_rush_yards),rushing_touchdowns:Math.round(qb.qb_rush_tds),
        rushing_attempts:Math.round(qb.qb_rush_attempts),
        // Games travel with the file so a hand-set timeshare (12/5) survives a round-trip
        // instead of being re-guessed from the yards split on re-import.
        games_played:Math.round(qb.games||0),
        rushing_yards_per_attempt:qb.qb_rush_attempts>0?+(qb.qb_rush_yards/qb.qb_rush_attempts).toFixed(2):0,
        receptions:0,receiving_yards:0,receiving_touchdowns:0,receiving_targets:'0',receiving_yards_per_reception:0,
        fumbles_lost:0,adp:bp.adp||999,adp_ppr:bp.adp_ppr||999,adp_half_ppr:bp.adp_half_ppr||999,adp_2qb:bp.adp_2qb||999,
        bye_week:bp.bye_week||null});
    });
    // Untouched roster fills carry nothing worth a row (a re-import recreates them from the
    // roster anyway); leaving them out keeps the file / cloud save at ~560 rows, not 840.
    const untouchedFill = p => !!p.fill && !(p.share>0) && !(p.td_share>0);
    if(state.passing_shares){
      state.passing_shares.forEach(p=>{
        if(untouchedFill(p)) return;
        const projTgts=Math.round(p.share*totalTgts);
        const projRec=Math.round(projTgts*(p.catch_rate||0.65));
        const projYds=Math.round(projTgts*(p.ypt||9));
        const projTDs=+(p.td_share*totalPassTDs).toFixed(1);
        const bp=[...getBase(team,'WR'),...getBase(team,'TE'),...getBase(team,'RB')].find(x=>x.name===p.name)||{};
        const ex=out.findIndex(x=>x.name===p.name&&x.team===team);
        const rec={receptions:projRec,receiving_yards:projYds,receiving_touchdowns:projTDs,
          receiving_targets:projTgts.toString(),receiving_yards_per_reception:projRec>0?+(projYds/projRec).toFixed(2):0};
        if(ex>=0) Object.assign(out[ex],rec);
        else out.push({season:PROJ_SEASON,analyst_name:analyst,name:p.name,fantasy_position:p.pos,team,
          player_id:p.player_id||null,
          headshot:p.headshot||null,slug:p.slug||null,
          passing_yards:0,passing_touchdowns:0,passing_attempts:0,passing_completions:0,interceptions_thrown:0,
          rushing_yards:bp.rushing_yards||0,rushing_touchdowns:bp.rushing_tds||bp.rushing_touchdowns||0,rushing_attempts:bp.rushing_attempts||0,rushing_yards_per_attempt:0,
          ...rec,fumbles_lost:0,adp:bp.adp||999,adp_ppr:bp.adp_ppr||999,adp_half_ppr:bp.adp_half_ppr||999,adp_2qb:bp.adp_2qb||999,
          bye_week:bp.bye_week||null});
      });
    }
    if(state.rushing.shares){
      const r=state.rushing;
      const totRushTDs=teamRushTDs(state);
      r.shares.forEach(p=>{
        if(untouchedFill(p)) return;
        const att=Math.round(p.share*r.total_attempts);
        const yds=Math.round(att*(p.ypc||r.ypa||4));
        const tds=+(p.td_share*totRushTDs).toFixed(1);
        const bp=getBase(team,'RB').find(x=>x.name===p.name)||{};
        const ex=out.findIndex(x=>x.name===p.name&&x.team===team);
        const rush={rushing_yards:yds,rushing_touchdowns:tds,rushing_attempts:att,
          rushing_yards_per_attempt:att>0?+(yds/att).toFixed(2):0};
        if(ex>=0) Object.assign(out[ex],rush);
        else out.push({season:PROJ_SEASON,analyst_name:analyst,name:p.name,fantasy_position:'RB',team,
          player_id:p.player_id||null,
          headshot:p.headshot||null,slug:p.slug||null,
          passing_yards:0,passing_touchdowns:0,passing_attempts:0,passing_completions:0,interceptions_thrown:0,
          ...rush,receptions:0,receiving_yards:0,receiving_touchdowns:0,receiving_targets:'0',receiving_yards_per_reception:0,
          fumbles_lost:0,adp:bp.adp||999,adp_ppr:bp.adp_ppr||999,adp_half_ppr:bp.adp_half_ppr||999,adp_2qb:bp.adp_2qb||999,
          bye_week:bp.bye_week||null});
      });
    }
  });
  return {projections:out, playerNotes:playerNotes,
          draftStars:(typeof draftStars!=='undefined'?draftStars:{})};
}
function dlFile(content,filename,mime){
  const b64=btoa(unescape(encodeURIComponent(content)));
  const a=document.createElement('a');
  a.href=`data:${mime};charset=utf-8;base64,${b64}`;a.download=filename;
  document.body.appendChild(a);a.click();document.body.removeChild(a);
}
function exportJSON(){
  const d=buildOutput();
  if(!d.projections.length){toast('No projections to export','err');return;}
  const n=(document.getElementById('scenarioName').value||'projections').replace(/[^a-z0-9]/gi,'_');
  dlFile(JSON.stringify(d,null,2),`${n}.json`,'application/json');
  toast(`Exported ${d.projections.length} players ✓`,'ok');
}
function exportCSV(){
  const d=buildOutput();
  if(!d.projections.length){toast('No projections','err');return;}
  const keys=Object.keys(d.projections[0]);
  const csv=[keys.join(','),...d.projections.map(r=>keys.map(k=>{
    const v=r[k];return(v===null||v===undefined)?'':String(v).includes(',')?`"${v}"`:v;}).join(','))].join('\n');
  const n=(document.getElementById('scenarioName').value||'projections').replace(/[^a-z0-9]/gi,'_');
  dlFile(csv,`${n}.csv`,'text/csv');toast('CSV exported ✓','ok');
}

// ─────────────────────────────────────────────────────────────────────────────
// Analyst picker — shown in Rankings when a multi-analyst import is active
// ─────────────────────────────────────────────────────────────────────────────
let _analystPickerOpen = false;

function openAnalystPicker(){
  if(_analystPickerOpen || !importedAnalystData) return;
  _analystPickerOpen = true;
  const currentName = document.getElementById('scenarioName').value || '';
  const analysts = Object.keys(importedAnalystData).filter(k => k !== '_avg');
  const ov = document.createElement('div');
  ov.id = 'analystPickerOverlay';
  ov.className = 'ps-overlay';
  const rows = [
    {key:'_avg', label:'Averaged', desc:`All ${analysts.length} analysts combined`},
    ...analysts.map(a => ({key:a, label:a, desc:'Individual analyst projections'})),
  ];
  const isActive = key => {
    if(key==='_avg') return currentName.startsWith('Avg:');
    return currentName === `${key} ${importedRawPayload.projections.find(p=>p.analyst_name===key)?.season||''}`.trim()
      || currentName === key;
  };
  ov.innerHTML = `
    <div class="ps-modal dl-modal" role="dialog" aria-label="Switch analyst">
      <div class="ps-head dl-head">
        <span class="ps-search-ico">${TC_ICON('trophy')}</span>
        <div class="dl-title-wrap">
          <div class="dl-title">Switch Analyst</div>
          <div class="dl-sub">Select whose projections to load into Rankings</div>
        </div>
        <button class="ps-close" onclick="closeAnalystPicker()" aria-label="Close">${TC_ICON('close')}</button>
      </div>
      <div class="dl-actions">
        ${rows.map(r=>`
        <button class="ps-row dl-row${isActive(r.key)?' dl-row-active':''}" onclick="closeAnalystPicker();switchToAnalyst('${escJsSingle(r.key)}')">
          <span class="dl-fmt">${escHtml(r.label)}</span>
          <span class="dl-desc">${escHtml(r.desc)}</span>
        </button>`).join('')}
      </div>
    </div>`;
  ov.addEventListener('mousedown', e=>{ if(e.target===ov) closeAnalystPicker(); });
  document.body.appendChild(ov);
}

function closeAnalystPicker(){
  _analystPickerOpen = false;
  const el = document.getElementById('analystPickerOverlay');
  if(el) el.remove();
}

function switchToAnalyst(key){
  if(!importedAnalystData || !importedRawPayload) return;
  // Explicitly snapshot draft-follow state before touching projections so a future change
  // to loadProjections can never accidentally orphan an active poll session.
  const savedDraftId     = (typeof draftId!=='undefined')     ? draftId     : null;
  const savedDraftTimer  = (typeof draftTimer!=='undefined')  ? draftTimer  : null;
  const savedDraftedIds  = (typeof draftedIds!=='undefined')  ? draftedIds  : {};
  // Preserve the multi-analyst index across the reload — loadProjections resets it when
  // it sees only one analyst in the payload (the filtered single-analyst rows).
  const savedAnalystData = importedAnalystData;
  const savedRawPayload  = importedRawPayload;
  if(key === '_avg'){
    loadProjections(savedRawPayload);
  } else {
    const rows = savedAnalystData[key];
    if(!rows || !rows.length){ toast('No data for '+escHtml(key),'err'); return; }
    loadProjections({ projections: rows, playerNotes: savedRawPayload.playerNotes,
      draftStars: savedRawPayload.draftStars });
  }
  // Restore draft state and analyst index unconditionally.
  if(typeof draftId!=='undefined')     draftId     = savedDraftId;
  if(typeof draftTimer!=='undefined')  draftTimer  = savedDraftTimer;
  if(typeof draftedIds!=='undefined')  draftedIds  = savedDraftedIds;
  importedAnalystData = savedAnalystData;
  importedRawPayload  = savedRawPayload;
  if(typeof syncAppChrome==='function') syncAppChrome();
}

let _dlOpen = false;

function openDownloadPicker(){
  if(_dlOpen) return;
  _dlOpen = true;
  const ov = document.createElement('div');
  ov.id = 'dlOverlay';
  ov.className = 'ps-overlay';
  ov.innerHTML = `
    <div class="ps-modal dl-modal" role="dialog" aria-label="Download projections">
      <div class="ps-head dl-head">
        <span class="ps-search-ico">${TC_ICON('download')}</span>
        <div class="dl-title-wrap">
          <div class="dl-title">Download Projections</div>
          <div class="dl-sub">Choose a file format</div>
        </div>
        <button class="ps-close" onclick="closeDownloadPicker()" aria-label="Close">${TC_ICON('close')}</button>
      </div>
      <div class="dl-actions">
        <button class="ps-row dl-row" onclick="downloadAsFormat('json')">
          <span class="dl-fmt">JSON</span>
          <span class="dl-desc">Full projections + notes metadata</span>
        </button>
        <button class="ps-row dl-row" onclick="downloadAsFormat('csv')">
          <span class="dl-fmt">CSV</span>
          <span class="dl-desc">Spreadsheet-friendly projections</span>
        </button>
      </div>
    </div>`;
  ov.addEventListener('mousedown', e=>{ if(e.target===ov) closeDownloadPicker(); });
  document.body.appendChild(ov);
}

function closeDownloadPicker(){
  _dlOpen = false;
  const el = document.getElementById('dlOverlay');
  if(el) el.remove();
}

function downloadAsFormat(fmt){
  closeDownloadPicker();
  const f = String(fmt||'').toLowerCase();
  if(f==='json') return exportJSON();
  if(f==='csv') return exportCSV();
  toast('Unknown download format','err');
}

function menuDownloadPrompt(){
  openDownloadPicker();
}

// ─────────────────────────────────────────────────────────────────────────────
// Download format menu (one ⬇ Download button → choose JSON or CSV)
// ─────────────────────────────────────────────────────────────────────────────
// ── App menu (☰) ────────────────────────────────────────────────────────────
// Replaces the old header button row. Same open/close contract as the download menu it
// supersedes: stop the opening click, then keep it open until an actual menu action is
// clicked or the user clicks outside the menu.
let _appMenuDocListenerOn = false;

function onAppMenuDocClick(e){
  const m=document.getElementById('appMenu');
  const btn=document.getElementById('appMenuBtn');
  const t=e&&e.target;
  if(!m || m.hasAttribute('hidden')){ closeAppMenu(); return; }
  if(btn && t && (t===btn || (btn.contains && btn.contains(t)))) return;
  if(t && m.contains && m.contains(t)){
    const action=(t.closest && t.closest('button.hdr-menu-item, .hdr-menu-item button, [data-menu-close="1"]')) || null;
    if(action && m.contains(action)) closeAppMenu();
    return;
  }
  closeAppMenu();
}

function toggleAppMenu(e){
  if(e) e.stopPropagation();
  const m=document.getElementById('appMenu'); if(!m) return;
  const btn=document.getElementById('appMenuBtn');
  if(m.hasAttribute('hidden')){
    m.removeAttribute('hidden');
    if(btn){ btn.classList.add('open'); btn.setAttribute('aria-expanded','true'); }
    if(!_appMenuDocListenerOn){
      document.addEventListener('click', onAppMenuDocClick);
      _appMenuDocListenerOn = true;
    }
  } else {
    closeAppMenu();
  }
}
function closeAppMenu(){
  const m=document.getElementById('appMenu'); if(m) m.setAttribute('hidden','');
  const btn=document.getElementById('appMenuBtn');
  if(btn){ btn.classList.remove('open'); btn.setAttribute('aria-expanded','false'); }
  if(_appMenuDocListenerOn){
    document.removeEventListener('click', onAppMenuDocClick);
    _appMenuDocListenerOn = false;
  }
}
// The app has two top-level VIEWS: Projections (the builder — season tabs, team sidebar) and
// the League Analyzer (snapshot-driven, season-agnostic). This returns to the former.
// Where the user was in the projections builder before they opened the League Analyzer, so
// returning puts them back rather than dumping them on Passing. Stores the phase, the team and
// the scroll offset — being returned to the right tab but the top of a long page is still a
// loss of place.
let _preLeagueView = null;
function rememberProjectionsView(){
  // Only stash a real builder phase. A global view (the analyzer itself, or the Games tracker)
  // must never land in the stash, or restoring it would trap the user back in that view.
  if(currentPhase==='League' || currentPhase==='Games') return;
  _preLeagueView = {
    phase: currentPhase,
    team: currentTeam,
    scope: (typeof rankScope!=='undefined' ? rankScope : null),
    y: window.scrollY || document.documentElement.scrollTop || 0,
  };
}
function showProjectionsView(){
  if(currentPhase==='League'){
    const v=_preLeagueView;
    // Restore the remembered spot. The stash always wins on the team too — requiring
    // currentTeam to still match silently discarded a valid stash whenever something
    // inside the analyzer touched the team, and the fallback then dumped users on the
    // full rankings ("← Projections" must mean the builder, not the rankings page).
    if(v && v.phase && v.phase!=='League' && v.phase!=='Games'){
      if(v.team) currentTeam = v.team;
      currentPhase = v.phase;
      if(v.scope && typeof rankScope!=='undefined') rankScope = v.scope;
    } else {
      // No stash (a reload wiped the in-memory snapshot): land on a team's builder page,
      // never the rankings dump.
      if(!currentTeam && typeof TEAMS!=='undefined' && TEAMS && TEAMS.length){
        currentTeam = TEAMS[0];
        if(typeof ensureTeam==='function'){ try{ ensureTeam(currentTeam); }catch(e){} }
      }
      currentPhase = currentTeam ? 'Passing' : 'Rankings';
    }
    renderContent();
    syncAppChrome();
    // Restore scroll after layout, clamped to the rebuilt page height.
    if(_preLeagueView && _preLeagueView.y){
      const y=_preLeagueView.y;
      requestAnimationFrame(()=>{
        const max=Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        window.scrollTo(0, Math.min(y, max));
      });
    }
    return;
  }
  // From global views (Rankings / league-wide Advanced / Games), jump back into the
  // projection builder phases instead of re-rendering the same global view.
  if(currentPhase==='Rankings' || currentPhase==='AdvancedLeague' || currentPhase==='Games'){
    const stashed = _preLeagueView && _preLeagueView.phase;
    const usableStash = stashed && !['League','Rankings','AdvancedLeague','Games'].includes(stashed);
    currentPhase = usableStash ? stashed : 'Passing';
  }
  renderContent();
  syncAppChrome();
}
// Show/hide chrome that only belongs to one view. The season tabs do nothing in the League
// Analyzer (a snapshot isn't a season), so they'd just be dead controls taking a row of
// screen — hide them there. Also keeps the menu's view items in sync.
function syncAppChrome(){
  const setCls = (el, cls, on)=>{
    if(!el || !el.classList) return;
    if(el.classList.toggle) el.classList.toggle(cls, !!on);
    else if(on) el.classList.add(cls);
    else el.classList.remove(cls);
  };
  const setHidden = (el, hidden)=>{
    if(!el) return;
    if(hidden){
      if(typeof el.setAttribute==='function') el.setAttribute('hidden','');
      else el.hidden = true;
    } else {
      if(typeof el.removeAttribute==='function') el.removeAttribute('hidden');
      else el.hidden = false;
    }
  };
  const phase = String((typeof currentPhase!=='undefined' && currentPhase) || '');
  const inGames = phase==='Games';
  // The Advanced view is full-screen like the analyzer (no team sidebar, no season bar), so it
  // shares `inLeague` for the chrome below — but it is its own destination in the nav.
  const inAdvanced = phase==='AdvancedLeague';
  const inLeague = (phase==='League' || inAdvanced);
  const inRankings = phase==='Rankings';
  const inProjections = !inLeague && !inRankings && !inGames;
  const viewLabel = inProjections ? 'Projections' : (inRankings ? 'Rankings' : (inGames ? 'Games' : (inAdvanced ? 'Advanced' : 'Leagues')));
  // Season tabs AND the NFL team sidebar are both projection-builder chrome: a snapshot
  // isn't a season, and picking the Lions does nothing to your dynasty league. Hiding both
  // in the analyzer removes two dead controls and ~75px of vertical space on a phone.
  const bar=document.getElementById('seasonBar');
  setCls(bar, 'hidden-view', inLeague || inGames);
  const side=document.getElementById('sidebar');
  setCls(side, 'hidden-view', inLeague || inGames);
  // The scenario name ("2026 Projections") is a projection-builder control; it has no meaning
  // in the League Analyzer or the Game Center, so hide it there (kept on Projections + Rankings).
  setCls(document.querySelector('.scenario-bar'), 'hidden-view', inLeague || inGames);
  // Same for the edited-teams progress ("0/32 teams") — it only tracks projection edits.
  setCls(document.querySelector('.progress-wrap'), 'hidden-view', inLeague || inGames);
  // On a phone the bottom bar is the nav, so the whole top header is dead weight in the
  // League Analyzer and the Game Center — drop it there (CSS hides it only on phones).
  setCls(document.body, 'tc-noheader', inLeague || inGames);
  // Rankings is a wide table: at tablet and small-laptop widths its layout trades the side
  // rails for columns (CSS, keyed on this class).
  setCls(document.body, 'tc-rank-view', inRankings);
  // The Game Center is a view now; its legacy slide-up sheet must stay closed everywhere else,
  // or it pops over the projections page / duplicates the leaders panel.
  if(!inGames && typeof _gcm!=='undefined' && _gcm && _gcm.open!=='closed'){
    _gcm.open='closed';
    if(document.body && document.body.classList) document.body.classList.remove('gcm-open');
    try{ document.documentElement.classList.remove('gcm-locked'); }catch(e){}
    if(typeof renderGamesPhone==='function'){ try{ renderGamesPhone(); }catch(e){} }
  }
  const mp=document.getElementById('menuProjView');
  const mr=document.getElementById('menuRankView');
  const ml=document.getElementById('menuLeagueView');
  setCls(mp, 'active', inProjections);
  setCls(mr, 'active', inRankings);
  setCls(ml, 'active', inLeague && !inAdvanced);
  setCls(document.getElementById('menuGamesView'), 'active', inGames);
  { const mg=document.getElementById('menuGamesView'); if(mg) mg.hidden = !!(typeof gcSidebarHasGames==='function' && gcSidebarHasGames()); }   // the sidebar already has it
  setCls(document.getElementById('menuAdvView'), 'active', inAdvanced);

  // Mobile bottom tab bar mirrors the same views (More carries no active state).
  setCls(document.getElementById('tabProj'), 'active', inProjections);
  setCls(document.getElementById('tabRank'), 'active', inRankings);
  setCls(document.getElementById('tabLeague'), 'active', inLeague && !inAdvanced);
  setCls(document.getElementById('tabAdv'), 'active', inAdvanced);
  setCls(document.getElementById('tabGames'), 'active', inGames);

  document.querySelectorAll('.menu-view-proj').forEach(el=>{
    setHidden(el, !inProjections);
  });
  document.querySelectorAll('.menu-view-rank').forEach(el=>{
    setHidden(el, !inRankings);
  });
  document.querySelectorAll('.menu-view-league').forEach(el=>{
    setHidden(el, !inLeague || inAdvanced);
  });

  const viewSpecificSec = document.getElementById('menuViewSpecificSec');
  if(viewSpecificSec) viewSpecificSec.textContent = viewLabel;
  // The Advanced view has no actions of its own: no heading over an empty section.
  setHidden(viewSpecificSec, inAdvanced);

  // "Switch Analyst" appears in any view when imported projections have multiple analysts.
  const menuSA = document.getElementById('menuSwitchAnalyst');
  if(menuSA) setHidden(menuSA, !(importedAnalystData && Object.keys(importedAnalystData).length > 1));

  if(typeof refreshLeagueSyncBtn==='function') refreshLeagueSyncBtn();
  if(typeof syncAuthChrome==='function') syncAuthChrome();
}

// ─────────────────────────────────────────────────────────────────────────────
// Reset — clear all edits and re-pull the latest Sleeper projections
// ─────────────────────────────────────────────────────────────────────────────
async function resetAll(){
  if(!confirm('Reset all projections and pull the latest projections from Sleeper?\n\nThis clears your current edits and imported/loaded data.')) return;
  // Stop any active draft-follow so the poll timer isn't orphaned after a full reset.
  if(typeof stopDraftFollow==='function' && typeof draftId!=='undefined' && draftId) stopDraftFollow();
  userProj={}; workingProj=userProj; importedSnapshot=null; dirtySinceImport=false;
  importedAnalystData=null; importedRawPayload=null;
  projBaseline=null;   // back to counting edits against the Sleeper seed
  playerNotes={};
  currentTeam=null; currentPhase='Passing'; undoStacks={};
  clearSession();   // wipe the saved session so the fresh pull isn't overwritten on next boot
  // Paint the cleared state now: if the Sleeper pull below fails (offline), the bar and dots
  // must not keep showing the edits that were just thrown away.
  renderSidebar();
  // refreshFromSleeper resets the working set to the fresh seed, re-renders, and toasts.
  await refreshFromSleeper();
  syncAppChrome();
}

// ─────────────────────────────────────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────────────────────────────────────
seasonStatsCache['proj'] = SEED;
projSeed = SEED;
renderSeasonTabs();
renderSidebar();
syncAppChrome();

// ── Dev-mode tooling ──────────────────────────────────────────────────────
if(typeof TC_DEV_MODE!=='undefined' && TC_DEV_MODE){
  // Expose a live state inspector at window.tcDebug for console inspection.
  window.tcDebug = {
    get proj()    { return userProj; },
    get working() { return workingProj; },
    get season()  { return activeSeason; },
    get phase()   { return currentPhase; },
    get team()    { return currentTeam; },
    get format()  { return rankFormat; },
    get analysts(){ return importedAnalystData ? Object.keys(importedAnalystData) : null; },
    get draft()   { return { id: (typeof draftId!=='undefined'?draftId:null), picks: Object.keys(typeof draftedIds!=='undefined'?draftedIds:{}).length, active: !!(typeof draftTimer!=='undefined'&&draftTimer) }; },
    get cache()   { return { epoch: (typeof _buildPlayerCacheEpoch!=='undefined'?_buildPlayerCacheEpoch:null), hit: !!(typeof _buildPlayerCache!=='undefined'&&_buildPlayerCache.list) }; },
    buildPlayers(){ return (typeof buildPlayerList==='function') ? buildPlayerList() : null; },
    bust(){        if(typeof invalidateBuildPlayerCache==='function') invalidateBuildPlayerCache(); },
    dump(){
      console.group('[TC] App state');
      console.log('phase:', currentPhase, '| team:', currentTeam, '| season:', activeSeason, '| format:', rankFormat);
      console.log('teams with proj:', Object.keys(userProj).length);
      console.log('analysts:', importedAnalystData ? Object.keys(importedAnalystData).join(', ') : 'none');
      console.log('draft:', window.tcDebug.draft);
      console.log('cache:', window.tcDebug.cache);
      console.groupEnd();
    },
  };
  // Surface unhandled promise rejections and JS errors so they aren't silently swallowed.
  window.addEventListener('unhandledrejection', e=>{
    console.error('[TC] Unhandled rejection:', e.reason);
  });
  window.addEventListener('error', e=>{
    console.error('[TC] Uncaught error:', e.message, '@', e.filename+':'+e.lineno);
  });
  console.info('[TC] Dev mode active. window.tcDebug available — try tcDebug.dump()');
}

// If no seed is embedded (the default now — we pull live from Sleeper), fetch the
// current-season projections automatically on first load. A prebuilt triplecrown_seed.json
// (via the 📦 Seed button) or ↻ Sleeper can refresh/replace it at any time.
//
// On boot we ALSO try to fetch triplecrown_seed.json sitting next to the HTML, so the
// FantasyPros ECR (and any prebuilt projections/history) load automatically without a
// manual 📦 click. This works when the file is served over http(s); on a bare file://
// open the browser blocks it (CORS), and we silently fall back to the live Sleeper pull.
// Close the player card on Escape.
if(document&&document.addEventListener) document.addEventListener('keydown', e=>{ if(e.key==='Escape' && pcardOpen) closePlayerCard(); });
(async function boot(){
  // A baked/offline copy carries the NFL state it was built under — adopt it before anything
  // renders so phase/week gating works with zero network (the live probe still overrides).
  if(typeof SEED_STATE!=='undefined' && SEED_STATE && SEED_STATE.season && typeof _tcApplySeedState==='function') _tcApplySeedState(SEED_STATE);
  // A baked copy in season also carries the weekly sidecar as a const: adopt it now, so the
  // player-card charts and the Advanced tab show the live season with zero network (the
  // fetch path below is a no-op once it is in memory).
  if(typeof hasSeasonStarted==='function' && hasSeasonStarted() && typeof SEED_NFLVERSE_INSEASON!=='undefined'
     && SEED_NFLVERSE_INSEASON && SEED_NFLVERSE_INSEASON.season && typeof ensureInseasonSidecar==='function'){
    try{ ensureInseasonSidecar().catch(()=>{}); }catch(e){}
  }
  const hasEmbeddedProj = SEED && Object.keys(SEED).some(t=>SEED[t] && (SEED[t].QB.length||SEED[t].RB.length||SEED[t].WR.length||SEED[t].TE.length));
  const hasEmbeddedECR  = ECR && Object.keys(ECR).some(f=>ECR[f] && Object.keys(ECR[f]).length);
  // Paint an honest loading state BEFORE the first await. The template ships the "Select a
  // team to begin" empty state, which reads as "loaded and idle" — so a phone user used to
  // stare at a false ready state for the whole Sleeper round-trip, then watch it flip to
  // "Loading…" and back. (No season in the string: PROJ_SEASON may still be corrected by the
  // sync below, and a number that changes under you is worse than no number.)
  let _seedRawP = null;
  if(!hasEmbeddedProj){
    const _c = document.getElementById('content');
    if(_c) _c.innerHTML = `<div class="empty">
    <div class="empty-icon">${TC_ICON("signal","tc-ico-lg")}</div><div class="empty-title">Loading projections…</div>
    <div class="empty-body">Checking for a prebuilt seed, then pulling live from Sleeper if needed.</div></div>`;
    // Start the ~1.5MB seed download NOW rather than after the Sleeper season probe resolves.
    // These two requests hit different hosts and neither depends on the other's RESULT, so
    // running them back-to-back was costing a full extra round-trip on every cold load. The
    // seed is still APPLIED after the season sync below, so ordering semantics are unchanged.
    try{ _seedRawP = Promise.resolve(fetchSeedJson('seeds/triplecrown_seed.json')).catch(()=>null); }
    catch(e){ _seedRawP = null; }
  }
  if(!hasEmbeddedProj && typeof syncProjSeasonFromSleeper==='function'){
    // A clock kept from a recent launch lets the first screen go ahead; the probe is still
    // issued here, in the same tick, and settles up when it lands (tcStateSettle).
    const _keptSig = (typeof tcStateAdoptKept==='function') ? tcStateAdoptKept() : null;
    const _probe = syncProjSeasonFromSleeper(!!_keptSig);
    if(_keptSig) Promise.resolve(_probe).then(()=>{ try{ tcStateSettle(_keptSig); }catch(e){} }).catch(()=>{});
    else await _probe;
  }
  // If a seed was baked into this file (bake_seed.py), everything is already in memory —
  // no fetch, so it works when opened directly from a phone (file://) with no CORS issue.
  // Yield ONCE before the embedded path renders anything. This file sits mid-bundle, and a
  // baked copy (the phone file) used to run this branch synchronously — before the files after
  // this one had executed, so every `const`/`let` they declare (the week board's state, the
  // Game Center's constants, 90-sleeper's flags) was still in its temporal dead zone and the
  // Live tabs died inside boot on every load. The hosted build hid it: fetching the seed
  // awaits, and by then the whole bundle has run. One microtask makes both paths the same.
  // (The seed prefetch and the season probe above stay synchronous — they go out in the
  // same tick as before, see test_boot_parallel.)
  await null;
  if(hasEmbeddedProj){
    const restored = restoreSession();
    _persistReady = true;
    renderSeasonTabs(); renderSidebar(); document.getElementById('content').innerHTML=emptyHTML();
    toast(`Loaded embedded seed${hasEmbeddedECR?' · ECR ready':''}${restored?' · session restored':''} ✓`,'ok');
    // Best-effort: pull the Sleeper player DB in the background so roster-membership checks
    // (used by "copy team to working set") have real data. Harmless if it fails (file://).
    loadSleeperPlayers(true).catch(()=>{});
    // Also refresh projection-season ADP live in the background so VONA/VOR stay current without a rebuild.
    backgroundRefreshADP();
    // In-season: pull current-season actuals + freeze the pace baseline (both no-op pre-season).
    if(typeof refreshLiveSeasonStats==='function') refreshLiveSeasonStats().then(()=>{ if(typeof liveSeasonDefaultView==='function') liveSeasonDefaultView(); }).catch(()=>{});
    if(typeof maybeFreezePaceBaseline==='function'){ try{ maybeFreezePaceBaseline(); }catch(e){} }
    if(typeof hasSeasonStarted==='function' && hasSeasonStarted() && typeof ensureInseasonSidecar==='function') ensureInseasonSidecar().catch(()=>{});
    // A baked copy opened over http can still learn the real week — self-gated, frozen-safe.
    if(typeof tcSeasonRecheck==='function'){ try{ tcSeasonRecheck(); }catch(e){} }
    return;
  }
  // Now that the season is settled, re-stamp the loading state with the real year.
  document.getElementById('content').innerHTML=`<div class="empty">
    <div class="empty-icon">${TC_ICON("signal","tc-ico-lg")}</div><div class="empty-title">Loading ${PROJ_SEASON} data…</div>
    <div class="empty-body">Checking for a prebuilt seed, then pulling live from Sleeper if needed.</div></div>`;
  // No embedded projections. Try a local seed file (works when served over http), which at
  // minimum gives us ECR; then fall back to a live Sleeper pull for projections.
  // The payload is usually already downloaded by now — hand it straight to tryAutoLoadSeed
  // rather than issuing a second request for it.
  const _seedRaw = _seedRawP ? await _seedRawP : null;
  // The prefetch already ran and came back empty — no seed is hosted here (or this is a bare
  // file:// open). Go straight to the live Sleeper pull instead of letting tryAutoLoadSeed
  // issue a second request for a file we already know isn't there.
  if(_seedRawP && !_seedRaw){ refreshFromSleeper(true); _seedRetrySchedule(); return; }
  tryAutoLoadSeed(_seedRaw).then(loaded=>{
    const hasProj = SEED && Object.keys(SEED).some(t=>SEED[t] && (SEED[t].QB.length||SEED[t].RB.length||SEED[t].WR.length||SEED[t].TE.length));
    if(hasProj){
      const restored = restoreSession();
      _persistReady = true;
      renderSeasonTabs(); renderSidebar(); document.getElementById('content').innerHTML=emptyHTML();
      if(restored) toast('Session restored ✓','ok');
      // Same background load so copy-to-working can verify current rosters.
      loadSleeperPlayers(true).catch(()=>{});
      backgroundRefreshADP();
      // In-season: pull current-season actuals + freeze the pace baseline (both no-op pre-season).
      if(typeof refreshLiveSeasonStats==='function') refreshLiveSeasonStats().then(()=>{ if(typeof liveSeasonDefaultView==='function') liveSeasonDefaultView(); }).catch(()=>{});
      if(typeof maybeFreezePaceBaseline==='function'){ try{ maybeFreezePaceBaseline(); }catch(e){} }
      // The live nflverse sidecar feeds the player-card charts and the Advanced tab in-season.
      if(typeof hasSeasonStarted==='function' && hasSeasonStarted() && typeof ensureInseasonSidecar==='function') ensureInseasonSidecar().catch(()=>{});
    }
    else{ refreshFromSleeper(true);   // ECR (if any) already adopted by tryAutoLoadSeed; restore happens there
      if(!loaded) _seedRetrySchedule(); }   // fetch failed outright → keep trying behind the live board
  });
})();

// One failed seed fetch on a cold phone radio used to strand the WHOLE session seedless —
// blank TC, no TC★, no ECR — until a manual reload. The app still falls back to the live
// Sleeper board instantly, but keeps retrying the seed quietly behind it; when it lands,
// tryAutoLoadSeed adopts everything and the board upgrades in place. Gives up after three
// tries, and never adopts over a board the user has started editing (adoption resets the
// working set). Coming back online restarts the ladder.
var _seedRetryN=0;
function _seedRetrySchedule(){
  // window.setTimeout on purpose: only a real browser runtime retries — the node test
  // harnesses stub window as {}, and a live 5s timer there keeps the process alive.
  if(typeof window==='undefined' || typeof window.setTimeout!=='function') return;
  if(_seedRetryN>=3) return;
  const wait=[5000,15000,45000][_seedRetryN++];
  window.setTimeout(async()=>{
    try{
      if(typeof workingProj!=='undefined' && Object.keys(workingProj||{}).length) return;
      const ok=await tryAutoLoadSeed();
      if(ok){
        renderSeasonTabs(); renderSidebar();
        if(typeof currentPhase!=='undefined' && currentPhase==='Rankings' && typeof renderRankings==='function') renderRankings();
        return;
      }
    }catch(e){}
    _seedRetrySchedule();
  }, wait);
}
if(typeof window!=='undefined' && window.addEventListener){
  window.addEventListener('online', ()=>{
    // Radio came back: if any retry ladder ever started, give the seed a fresh chance now.
    if(_seedRetryN>0){ _seedRetryN=Math.min(_seedRetryN,2); _seedRetrySchedule(); }
  });
}

// ── Resume / back-forward-cache recovery ─────────────────────────────────────
// Mobile browsers freeze a backgrounded tab in the bfcache and later restore the frozen DOM
// WITHOUT re-running any scripts. If the page was mid-load (or the OS discarded the renderer
// and repainted a stale frame) when you switched away, coming back showed a blank/half-loaded
// app until a manual refresh forced a fresh execution. boot() is a run-once IIFE, so nothing
// re-rendered on its own. These handlers fix that:
//   • pageshow{persisted:true} — a genuine bfcache restore. The JS heap is intact, so we just
//     re-render the current view rather than reload (instant, keeps your working edits).
//   • visibilitychange — when the tab becomes visible again, verify the content actually
//     rendered; if the seed is in memory but the DOM is empty (a discarded/stale paint),
//     re-render. Only if the seed itself is gone (heap was wiped) do we hard-reload.
(function installResumeRecovery(){
  if(typeof window==='undefined' || !window.addEventListener) return;

  // Is the app's data actually in memory right now?
  function seedInMemory(){
    try{ return typeof SEED!=='undefined' && SEED && Object.keys(SEED).some(t=>SEED[t] &&
      (SEED[t].QB.length||SEED[t].RB.length||SEED[t].WR.length||SEED[t].TE.length)); }
    catch(e){ return false; }
  }
  // Did the current view actually paint something?
  function contentRendered(){
    // childElementCount, not innerHTML: reading innerHTML serializes the entire subtree
    // (megabytes on the rankings board) and this runs on every visibilitychange/pageshow —
    // i.e. every app-switch and screen-off on a phone.
    const c=document.getElementById('content');
    return !!c && c.childElementCount>0;
  }
  // Re-render whatever view we're on, without touching data or re-fetching.
  function rerender(){
    try{
      if(typeof renderSeasonTabs==='function') renderSeasonTabs();
      if(typeof renderSidebar==='function') renderSidebar();
      if(typeof renderContent==='function') renderContent();
      else if(typeof emptyHTML==='function'){ const c=document.getElementById('content'); if(c) c.innerHTML=emptyHTML(); }
      if(typeof syncAppChrome==='function') syncAppChrome();
    }catch(e){ /* if a re-render throws, the reload path below is the safety net */ }
  }

  let _recoverAt=0;
  function recover(reason){
    // Debounce duplicate events (some browsers emit pageshow AND visibilitychange together) —
    // but NEVER swallow a recovery when the view is actually broken. A blank content div must
    // always be repaired, even if we just ran; only skip the redundant re-render of a view
    // that's already fine.
    const now=Date.now();
    const broken=!contentRendered();
    if(!broken && now-_recoverAt < 1200) return;
    _recoverAt=now;
    // A tab coming back after hours may have crossed Sleeper's Tue/Wed week flip — re-probe
    // the NFL state (self-gated to >6h old) so in-season data and gating advance with it.
    if(typeof tcSeasonRecheck==='function'){ try{ tcSeasonRecheck(); }catch(e){} }
    if(seedInMemory()){
      // Heap survived — cheapest correct fix is to re-render the frozen/blank view.
      if(broken || reason==='pageshow') rerender();
      // The dynasty-value table (DYNASTY_VALUES) is a SEPARATE global from SEED and may have
      // been dropped/emptied while SEED survived, which would show the analyzer with every
      // value, rank and persona at 0. If we're in the League view and the values look empty,
      // pull the seed again and re-render once it lands.
      try{
        if(typeof currentPhase!=='undefined' && currentPhase==='League'){
          const valsEmpty = !(typeof DYNASTY_VALUES!=='undefined' && DYNASTY_VALUES &&
                              DYNASTY_VALUES.players && Object.keys(DYNASTY_VALUES.players).length);
          if(valsEmpty && typeof tryAutoLoadSeed==='function'){
            tryAutoLoadSeed().then(()=>{
              if(typeof _laTierVals!=='undefined') _laTierVals=null;         // rebuild against fresh values
              if(typeof _laPosRankCache!=='undefined') _laPosRankCache=null;
              rerender();
            }).catch(()=>{});
          }
        }
      }catch(e){}
    } else if(_persistReady){
      // The renderer was discarded and the heap wiped, but we HAD booted once. A reload will
      // re-run boot() and restore the session from localStorage. This is the rare hard case.
      location.reload();
    }
    // If we never finished booting (!_persistReady, no seed), boot() is still in flight — leave it alone.
  }

  window.addEventListener('pageshow', e=>{ if(e.persisted) recover('pageshow'); });
  document.addEventListener('visibilitychange', ()=>{
    if(document.visibilityState==='visible') recover('visible');
  });
})();

// Attempt to fetch triplecrown_seed.json next to the page. Returns true if it loaded anything
// useful (at minimum ECR). Never throws — a file:// open or missing file just returns false.
// `prefetched` lets boot() hand over a payload it already downloaded in parallel with the
// Sleeper season probe. Omitted (every other caller) → fetch it here as before.
async function tryAutoLoadSeed(prefetched){
  try{
    // gz-first: build_seed ships a pre-compressed .json.gz twin — ~5x smaller on hosts that
    // don't compress, never worse (fetchSeedJson falls back to plain .json automatically).
    let raw = prefetched || await fetchSeedJson('seeds/triplecrown_seed.json');
    if(!raw) return false;
    const j = decodeAnySeed(raw);
    // decodeAnySeed rebuilds `history` and `nflverse` into new objects, so the compact
    // originals are dead the moment it returns — but `raw` kept the whole ~22MB tree
    // reachable for the rest of this function. Drop it so the GC can take it while we're
    // still doing the (allocation-heavy) assignments below.
    raw = null;
    // Adopt the seed's own season + NFL-state block: the projection label follows what the
    // data IS (a 2027 seed must not render under a 2026 label), and the state block gives a
    // phase/week fallback when the live Sleeper probe failed. Live truth still wins inside
    // _tcApplySeedState. Must happen before restoreSession() checks its season guard.
    if(j.season && typeof _tcApplyProjSeason==='function') _tcApplyProjSeason(j.season);
    if(j.state && typeof _tcApplySeedState==='function') _tcApplySeedState(j.state);
    let got=false;
    if(j.ecr){ ECR=j.ecr; got=true; }
    if(j.contracts){ CONTRACTS=j.contracts; got=true; }
    if(j.sharp){ SHARP=j.sharp; got=true; }
    if(j.sos){ SOS=j.sos; got=true; }
    if(j.market_model){ MARKET_MODEL=j.market_model; got=true; }
    if(j.team_names){ TEAM_NAMES=j.team_names; got=true; }
    if(j.coordinators){ COORDINATORS=j.coordinators; got=true; }
    if(j.coach_records){ COACH_RECORDS=j.coach_records; }
    if(j.hc_playcallers){ HC_PLAYCALLERS=j.hc_playcallers; got=true; }
    if(j.hc_history){ HC_HISTORY=j.hc_history; got=true; }
    if(j.additions){ ADDITIONS=j.additions; got=true; }
    if(j.sharp_season){ SHARP_SEASON=j.sharp_season; got=true; }
    if(j.sumer){ SUMER=j.sumer; SUMER_SEASONS=j.sumer_seasons||Object.keys(j.sumer); got=true; }
    if(j.ktc){ KTC=j.ktc; got=true; }   // KeepTradeCut dynasty player-page slugs (player-card links)
    if(j.dynasty_values){ DYNASTY_VALUES=j.dynasty_values; got=true;
      if(typeof laOnValuesLoaded==="function") laOnValuesLoaded(); }   // FP dynasty trade values → refresh analyzer
    if(j.trade_values){ TRADE_VALUES=j.trade_values; got=true;
      if(typeof laOnValuesLoaded==="function") laOnValuesLoaded(); }   // tradesourced dynasty blend → refresh analyzer
    if(j.nflverse){ NFLVERSE=j.nflverse; if(typeof resetNflverseLazy==='function') resetNflverseLazy(); got=true; }   // nflverse advanced metrics payload (heavy sections lazy-load)
    if(j.cfb){ CFB=j.cfb; if(typeof resetCfbLazy==='function') resetCfbLazy(); got=true; }   // college rookie profiles (game logs lazy-load)
    // Only adopt prebuilt projections/history if present and non-trivial.
    if(j.seed && Object.keys(j.seed).length){
      SEED=j.seed; projSeed=SEED; seasonStatsCache={proj:SEED}; rosterMergedTeams.clear();
      HISTORY=j.history||{}; HISTORY_SEASONS=j.history_seasons||[];
      workingProj={}; userProj=workingProj; activeSeason='proj';
      got=true;
    }
    if(got){
      const n=j.seed?Object.values(j.seed).reduce((s,t)=>s+(t.QB||[]).length+(t.RB||[]).length+(t.WR||[]).length+(t.TE||[]).length,0):0;
      const ecrN=j.ecr?Object.keys(ecrTableFor(rankFormat)||{}).length:0;
      toast(`Auto-loaded seed${ecrN?` · ${ecrN} ECR ranks`:''}${n?` · ${n} players`:''} ✓`,'ok');
      if(typeof prewarmRankingsFromSeed==='function') prewarmRankingsFromSeed();
    }
    return got;
  }catch(e){
    // CORS (file://) or network error — expected when opened directly; fall back silently.
    return false;
  }
}


