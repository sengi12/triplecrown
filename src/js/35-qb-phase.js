// ─────────────────────────────────────────────────────────────────────────────
// Passing Phase
// ─────────────────────────────────────────────────────────────────────────────
// QB-room drawer state: per-team so switching teams re-collapses to the clean default.
var _qbRoomOpenTeam=null;
let _qbRoomOpen=false;
function toggleQbRoom(team){
  if(_qbRoomOpenTeam!==team){ _qbRoomOpenTeam=team; _qbRoomOpen=true; }
  else _qbRoomOpen=!_qbRoomOpen;
  if(typeof renderContent==='function') renderContent();
}
function renderPassing(team,state){
  const historicalLocked = activeSeason!=='proj';
  const noteTeam=String(team||currentTeam||'').toUpperCase();
  const notePlayerFor=(ply)=>noteTargetFromArgs((ply&&((ply.player_id)||ply.name))||'', 'QB', noteTeam);
  const noteCtx=activeSeason==='proj'
    ? `${PROJ_SEASON} projections · ${(teamDisplayName(noteTeam)||noteTeam||'Team')} passing`
    : historicalTagContext(`${activeSeason} passing`, noteTeam, activeSeason);
  if(!state.qbs||!state.qbs.length){
    return `<div class="card"><div class="card-title">Passing Attack</div>
      <div class="alert alert-warn"><span class="alert-icon">${TC_ICON("warning")}</span>
      <div>No projected QB found for ${team} in this dataset. This can happen with historical
      seasons or sparse projections. Switch seasons or pull live ${PROJ_SEASON} projections.</div></div></div>`;
  }
  // Historical week-window active? Render a filtered QB view (totals + gp) without touching the
  // underlying projection state. This lets hurt/partial-season QB stretches be explored like the
  // WR/RB/TE tabs while keeping the working set intact.
  const qbs = (activeSeason!=='proj' && isWeekFilterActive(state) && state.weekFilterQBData)
    ? state.qbs.map(q=>{
        const f=q.player_id && state.weekFilterQBData[q.player_id];
        // Important: a QB can legitimately have ZERO games in the filtered window (injury / bye /
        // benching). In that case we must show a zeroed filtered slice, not fall back to the full-
        // season line, or the UI falsely claims he played his season-long total during the stretch.
        if(!f) return q;
        return Object.assign({}, q, {
          passing_yards:f.pass_yards, passing_tds:f.pass_td, passing_attempts:f.pass_att,
          passing_completions:f.comp, interceptions_thrown:f.pass_int,
          qb_rush_yards:f.rush_yards, qb_rush_tds:f.rush_td, qb_rush_attempts:f.rush_att,
          games_played:(f.games_played||0), games:(f.games_played||0), base_games:(f.games_played||1),
        });
      })
    : state.qbs;
  const isMulti=qbs.length>1;
  const idx=Math.min(state.activeQB||0, qbs.length-1);
  const qb=qbs[idx];
  const seed=getBase(team,'QB').find(q=>q.name===qb.name)||getBase(team,'QB')[0]||{};
  const compPct=qb.passing_attempts>0?(qb.passing_completions/qb.passing_attempts*100).toFixed(1):'0';
  const ypa=qb.passing_attempts>0?(qb.passing_yards/qb.passing_attempts).toFixed(2):'-';
  const teamGames=qbs.reduce((s,q)=>s+(q.games||0),0);
  const overBudget = teamGames > SEASON_GAMES + 0.5;
  const weekSlider=weekRangeSliderHTML(team,state);
  // Workload card: per-QB Games (0–17) slider. Drives pace extrapolation. A QB at 0
  // games contributes nothing to team totals but keeps his per-game pace for later.
  //
  // SPLIT SQUAD only means something when MULTIPLE QBs have projected starts. Most rooms
  // have one starter penciled in for all 17 — those collapse to a one-line block (tap to
  // open the room and split starts). A real committee shows only the QBs with starts, and
  // the rest of the room stays behind a toggle.
  const starters=qbs.map((q,i)=>({q,i})).filter(x=>Math.round(x.q.games||0)>0);
  const benchQbs=qbs.map((q,i)=>({q,i})).filter(x=>Math.round(x.q.games||0)<=0);
  const isSplit=starters.length>1;
  const roomOpen=(typeof _qbRoomOpen!=='undefined' && _qbRoomOpen && _qbRoomOpenTeam===team) || !starters.length;
  const qbWlRow=(q,i)=>{
        const gms=Math.round(q.games||0);
        const active = i===idx;
        return `<div class="snap-row" style="${active?'border:1px solid var(--qb)':''}">
          <span class="clickable-player" onclick="${pcardOnclick(q.player_id||q.name,'QB',currentTeam||'')}">${imgTag(hsPack(q),'player-headshot')}</span>
          <div class="snap-info" style="flex:1">
            <div style="font-size:12px;font-weight:700"><span class="clickable-player" onclick="${pcardOnclick(q.player_id||q.name,'QB',currentTeam||'')}">${escHtml(q.name)}</span>${typeof tcOwnerPill==='function'?tcOwnerPill(q.player_id,q.name):''}${typeof tcInjuryTagBtn==='function'?tcInjuryTagBtn(q.player_id):''}${weekFilterPaceButton(state,q.player_id,'qb')}${qbFptsTag(q)}
              ${activeSeason!=='proj'&&q.games_played?`<span style="font-size:9px;color:var(--muted);font-weight:500">· started ${Math.round(q.games_played)}</span>`
                : ''}</div>
            <div style="font-size:10px;color:var(--muted)" id="wl-sub-${i}">${gms} games · ${perGame(q,'passing_yards').toFixed(1)} pass yds/gm</div>
          </div>
          ${!active?`<button class="btn btn-ghost btn-sm" onclick="setActiveQB(${i})">edit</button>`:''}
          ${activeSeason!=='proj'&&q.player_id&&tcShowCopyBtn()?`<button class="copy-btn" onclick="copyPlayerToWorking(${pcardArg(q.player_id)},'QB')" title="Copy to ${PROJ_SEASON} working set">⤵</button>`:''}
        </div>
        ${sRow('games_'+i,'Games Played',gms,Math.round(q.games_played||q.games||0),0,SEASON_GAMES,1,'var(--qb)',false,{
          readOnly:historicalLocked,
          noteMeta:{ label:'Games Played', source:'projection_builder_qb', statKey:'games_played', context:noteCtx, player:notePlayerFor(q), team:noteTeam, relevance:'QB' }
        })}
        ${(()=>{ // In-season: flag a projected workload that an active OUT/IR designation contradicts.
          if(typeof tcInjuryInfo!=='function' || !q.player_id) return '';
          const inj=tcInjuryInfo(q.player_id);
          if(!inj || inj.sev!=='o' || !((q.games||0)>0)) return '';
          return `<div class="qb-inj-note">${typeof tcInjuryTagBtn==='function'?tcInjuryTagBtn(q.player_id):inj.code} listed ${inj.code}${inj.body?` (${escHtml(inj.body)})`:''} but projected for ${Math.round(q.games||0)} games — adjust Games Played, or use games-only mode below to shift games without rescaling stats.</div>`;
        })()}`;
      };
  let workloadCard;
  // A real season: however many quarterbacks started (Atlanta has used five), the card opens
  // on the one with the most starts and the rest wait behind "QB room". The projection keeps
  // a real committee open, because there the split is what is being edited.
  const isRealSeason = activeSeason!=='proj';
  if((!isSplit || isRealSeason) && !roomOpen){
    // One starter shown: a minimized line — his name, his starts, and the way in.
    const lead = starters.slice().sort((a,b)=>(b.q.games||0)-(a.q.games||0))[0];
    const st=lead?lead.q:qbs[0];
    const otherStarters=Math.max(0, starters.length-1);
    workloadCard=`<div class="card qb-wl-min">
      <div class="qb-wl-minrow tc-collapse-head" onclick="toggleQbRoom('${team}')" role="button" aria-expanded="false">
        <span class="clickable-player" onclick="event.stopPropagation();${pcardOnclick(st.player_id||st.name,'QB',currentTeam||'')}">${imgTag(hsPack(st),'player-headshot')}</span>
        <div class="qb-wl-mininfo">
          <span class="qb-wl-name"><b>${escHtml(st.name)}</b>${typeof tcInjuryTagBtn==='function'?tcInjuryTagBtn(st.player_id):''}</span>
          <span class="qb-wl-games">${isRealSeason
            ? `${Math.round(st.games||0)} start${Math.round(st.games||0)===1?'':'s'}${otherStarters?` · ${otherStarters} other QB${otherStarters===1?'':'s'} started`:''}`
            : `${Math.round(st.games||0)} games projected`}</span>
        </div>
        <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();toggleQbRoom('${team}')" title="See the full QB room and split starts">QB room${qbs.length>1?` (${qbs.length})`:''} ▸</button>
      </div>
    </div>`;
  } else {
    const shown = roomOpen ? qbs.map((q,i)=>({q,i})) : starters;
    const benchToggle = (!roomOpen && benchQbs.length)
      ? `<button class="qb-room-toggle" onclick="toggleQbRoom('${team}')">▾ Full QB room (${benchQbs.length} more)</button>`
      : (roomOpen ? `<button class="qb-room-toggle" onclick="toggleQbRoom('${team}')">▴ ${(isSplit && !isRealSeason)?'Starters only':'Collapse'}</button>` : '');
    workloadCard=`<div class="card">
      <div class="card-title tc-collapse-head" onclick="toggleQbRoom('${team}')" role="button" aria-expanded="true" title="Collapse">QB Workload ${isSplit?'<span class="split-badge">SPLIT SQUAD</span>':''}<span class="tc-collapse-caret" style="margin-left:auto">▾</span></div>
      ${shown.map(x=>qbWlRow(x.q,x.i)).join('')}
      ${benchToggle}
      <div class="qb-gmode"><label title="Advanced: changing Games Played keeps each QB's season totals fixed and re-derives the per-game rates — for committee or injury situations where the season number is already right.">
        <input type="checkbox" ${state._qbGamesOnly?'checked':''} onchange="toggleQbGamesOnly('${team}')"> games-only mode <span>(shift games without rescaling stats)</span></label></div>
      <div class="derived-note" id="qbWorkloadNote" style="${overBudget?'color:var(--warn)':''}">${qbWorkloadNoteHtml(teamGames, overBudget, team)}</div>
    </div>`;
  }
  const games=Math.round(qb.games||0);
  // League-rank chips live only on the LIVE tab, where the totals are season-to-date actuals.
  const _rankLive=_rankChipsOn();
  const _rk=_rankLive ? (field,val,dir)=>leagueRankChip('QB',field,val,dir) : ()=>'';
  const qbBoxAttrs=(label, value, statKey)=>noteTagAttrs({
    label,
    value,
    source:'projection_builder_qb',
    statKey,
    context:noteCtx,
    player:notePlayerFor(qb),
    team:noteTeam,
    relevance:'QB'
  });
  return `${weekSlider}${workloadCard}<div class="card">
    <div class="card-title">${escHtml(qb.name)} — Passing ${isMulti?`<span style="font-size:9px;color:var(--muted)">(editing QB${idx+1} of ${state.qbs.length})</span>`:''}</div>
    ${isMulti?`<div class="qb-tab-bar">${state.qbs.map((q,i)=>
      `<button class="qb-tab ${i===idx?'active':''}" onclick="setActiveQB(${i})">${escHtml((typeof tcLastName==='function')?tcLastName(q.name):(String(q.name||'').trim().split(/\s+/).slice(-1)[0]||''))}</button>`).join('')}</div>`:''}
    <div class="player-row"><span class="clickable-player" onclick="${pcardOnclick(qb.player_id||qb.name,'QB',currentTeam||'')}">${imgTag(hsPack(qb),'player-headshot')}</span>
      <span class="pos-badge pos-QB">QB${idx+1}</span>
      <div class="player-name-block"><div class="player-name clickable-player" onclick="${pcardOnclick(qb.player_id||qb.name,'QB',currentTeam||'')}">${escHtml(qb.name)}${typeof tcOwnerPill==='function'?tcOwnerPill(qb.player_id,qb.name):''}${typeof tcInjuryTagBtn==='function'?tcInjuryTagBtn(qb.player_id):''}</div>
        ${weekFilterPaceButton(state,qb.player_id,'qb')}${qbFptsTag(qb)}
        <div class="player-sub">${(()=>{const e=ecrEntry({name:qb.name});return e&&e.rank_ecr!=null?`ECR ${e.rank_ecr}`:'';})()}${(()=>{const e=ecrEntry({name:qb.name});return e&&e.rank_ecr!=null?' · ':'';})()}<span id="qb-games-sub">${games}</span> ${activeSeason!=='proj'?'starts':'games projected'}</div></div></div>
    <div class="tc-pool-line">Totals across <b>${games} games</b>
      ${(typeof tcInfoBtn==='function')?tcInfoBtn('qbgames','How games scaling works'):''}</div>
    ${sRow('py','Passing Yards',Math.round(qb.passing_yards),Math.round(seed.passing_yards||4000),0,7500,50,undefined,false,{
      readOnly:historicalLocked,
      rankHtml:_rk('passing_yards',Math.round(qb.passing_yards),'hi'),
      noteMeta:{ label:'Passing Yards', source:'projection_builder_qb', statKey:'passing_yards', context:noteCtx, player:notePlayerFor(qb), team:noteTeam, relevance:'QB' }
    })}
    ${sRow('ptd','Passing TDs',Math.round(qb.passing_tds),Math.round(seed.passing_tds||25),0,65,1,undefined,false,{
      readOnly:historicalLocked,
      rankHtml:_rk('passing_tds',Math.round(qb.passing_tds),'hi'),
      noteMeta:{ label:'Passing TDs', source:'projection_builder_qb', statKey:'passing_tds', context:noteCtx, player:notePlayerFor(qb), team:noteTeam, relevance:'QB' }
    })}
    ${sRow('patt','Pass Attempts',Math.round(qb.passing_attempts),Math.round(seed.passing_attempts||560),0,800,5,undefined,false,{
      readOnly:historicalLocked,
      rankHtml:_rk('passing_attempts',Math.round(qb.passing_attempts),'hi'),
      noteMeta:{ label:'Pass Attempts', source:'projection_builder_qb', statKey:'passing_attempts', context:noteCtx, player:notePlayerFor(qb), team:noteTeam, relevance:'QB' }
    })}
    ${sRow('pcomp','Completions',Math.round(qb.passing_completions),Math.round(seed.passing_completions||360),0,680,5,undefined,false,{
      readOnly:historicalLocked,
      rankHtml:_rk('passing_completions',Math.round(qb.passing_completions),'hi'),
      noteMeta:{ label:'Completions', source:'projection_builder_qb', statKey:'passing_completions', context:noteCtx, player:notePlayerFor(qb), team:noteTeam, relevance:'QB' }
    })}
    ${sRow('int','Interceptions',Math.round(qb.interceptions_thrown),Math.round(seed.interceptions_thrown||10),0,40,1,'var(--danger)',true,{
      readOnly:historicalLocked,
      rankHtml:_rk('interceptions_thrown',Math.round(qb.interceptions_thrown),'lo'),
      noteMeta:{ label:'Interceptions Thrown', source:'projection_builder_qb', statKey:'interceptions_thrown', context:noteCtx, player:notePlayerFor(qb), team:noteTeam, relevance:'QB' }
    })}
    <div class="derived-note" id="qbDerived">${qbDerivedHtml(qb, team)}</div>
    <div style="margin-top:13px;padding-top:11px;border-top:1px solid var(--border)">
      <div class="card-title">QB Rushing</div>
      ${sRow('qbry','Rush Yards',Math.round(qb.qb_rush_yards),Math.round(seed.rushing_yards||0),0,1400,10,'var(--rb)',false,{
        readOnly:historicalLocked,
        rankHtml:_rk('rushing_yards',Math.round(qb.qb_rush_yards),'hi'),
        noteMeta:{ label:'QB Rush Yards', source:'projection_builder_qb', statKey:'qb_rush_yards', context:noteCtx, player:notePlayerFor(qb), team:noteTeam, relevance:'QB' }
      })}
      ${sRow('qbrtd','Rush TDs',Math.round(qb.qb_rush_tds),Math.round(seed.rushing_tds||0),0,22,1,'var(--rb)',false,{
        readOnly:historicalLocked,
        rankHtml:_rk('rushing_tds',Math.round(qb.qb_rush_tds),'hi'),
        noteMeta:{ label:'QB Rush TDs', source:'projection_builder_qb', statKey:'qb_rush_tds', context:noteCtx, player:notePlayerFor(qb), team:noteTeam, relevance:'QB' }
      })}
      ${sRow('qbratt','Rush Attempts',Math.round(qb.qb_rush_attempts),Math.round(seed.rushing_attempts||0),0,200,5,'var(--rb)',false,{
        readOnly:historicalLocked,
        rankHtml:_rk('rushing_attempts',Math.round(qb.qb_rush_attempts),'hi'),
        noteMeta:{ label:'QB Rush Attempts', source:'projection_builder_qb', statKey:'qb_rush_attempts', context:noteCtx, player:notePlayerFor(qb), team:noteTeam, relevance:'QB' }
      })}
    </div>
    ${isMulti?`<div class="derived-note" id="qbTeamTotals" style="margin-top:10px">${qbTotalsText(state,{asHtml:true,team})}</div>`:''}
    <div class="stats-grid">
      <div class="stat-box"><div class="stat-box-label">Pass Yds</div><div class="stat-box-val" style="color:var(--qb)" id="sb-py"${qbBoxAttrs('Passing Yards',`${Math.round(qb.passing_yards).toLocaleString()} yds`,'passing_yards')}>${Math.round(qb.passing_yards).toLocaleString()}</div></div>
      <div class="stat-box"><div class="stat-box-label">Pass TDs</div><div class="stat-box-val" style="color:var(--qb)" id="sb-ptd"${qbBoxAttrs('Passing TDs',`${Math.round(qb.passing_tds)} TD`,'passing_tds')}>${Math.round(qb.passing_tds)}</div></div>
      <div class="stat-box"><div class="stat-box-label">INTs</div><div class="stat-box-val" style="color:var(--danger)" id="sb-int"${qbBoxAttrs('Interceptions Thrown',`${Math.round(qb.interceptions_thrown)} INT`,'interceptions_thrown')}>${Math.round(qb.interceptions_thrown)}</div></div>
      <div class="stat-box"><div class="stat-box-label">Rush Yds</div><div class="stat-box-val" style="color:var(--rb)" id="sb-ry"${qbBoxAttrs('QB Rush Yards',`${Math.round(qb.qb_rush_yards)} yds`,'qb_rush_yards')}>${Math.round(qb.qb_rush_yards)}</div></div>
      <div class="stat-box"><div class="stat-box-label">Rush TDs</div><div class="stat-box-val" style="color:var(--rb)" id="sb-rtd"${qbBoxAttrs('QB Rush TDs',`${Math.round(qb.qb_rush_tds)} TD`,'qb_rush_tds')}>${Math.round(qb.qb_rush_tds)}</div></div>
      <div class="stat-box"><div class="stat-box-label">Attempts</div><div class="stat-box-val" id="sb-att"${qbBoxAttrs('Pass Attempts',`${Math.round(qb.passing_attempts)} att`,'passing_attempts')}>${Math.round(qb.passing_attempts)}</div></div>
    </div></div>`;
}
function qbDerivedHtml(qb, team){
  const cp=qb.passing_attempts>0?(qb.passing_completions/qb.passing_attempts*100).toFixed(1):'0';
  const ypa=qb.passing_attempts>0?(qb.passing_yards/qb.passing_attempts).toFixed(2):'-';
  const ytd=qb.passing_tds>0?Math.round(qb.passing_yards/qb.passing_tds):'-';
  const ypg=perGame(qb,'passing_yards').toFixed(1);
  const noteTeam=String((qb&&qb.team)||team||currentTeam||'').toUpperCase();
  const notePlayer=noteTargetFromArgs((qb&&((qb.player_id)||qb.name))||'', 'QB', noteTeam);
  const ctx=activeSeason==='proj'
    ? `${PROJ_SEASON} projections · ${(teamDisplayName(noteTeam)||noteTeam||'Team')} QB derived`
    : historicalTagContext(`${activeSeason} QB derived`, noteTeam, activeSeason);
  return `Comp%: ${noteWrapHtml(escHtml(cp+'%'), { label:'Completion Percentage', value:cp+'%', source:'projection_builder_qb_derived', statKey:'completion_pct', context:ctx, player:notePlayer, team:noteTeam, relevance:'QB' }, 'note-tag-hit')} · YPA: ${noteWrapHtml(escHtml(String(ypa)), { label:'Yards Per Attempt', value:String(ypa), source:'projection_builder_qb_derived', statKey:'yards_per_attempt', context:ctx, player:notePlayer, team:noteTeam, relevance:'QB' }, 'note-tag-hit')} · Yds/TD: ${noteWrapHtml(escHtml(String(ytd)), { label:'Yards Per Passing TD', value:String(ytd), source:'projection_builder_qb_derived', statKey:'yards_per_td', context:ctx, player:notePlayer, team:noteTeam, relevance:'QB' }, 'note-tag-hit')} · per game: ${noteWrapHtml(escHtml(ypg+' yds'), { label:'Passing Yards Per Game', value:ypg+' yds', source:'projection_builder_qb_derived', statKey:'pass_yds_per_game', context:ctx, player:notePlayer, team:noteTeam, relevance:'QB' }, 'note-tag-hit')}`;
}

function qbWorkloadNoteHtml(teamGames, overBudget, team){
  const noteTeam=String(team||currentTeam||'').toUpperCase();
  const ctx=activeSeason==='proj'
    ? `${PROJ_SEASON} projections · ${(teamDisplayName(noteTeam)||noteTeam||'Team')} QB workload`
    : historicalTagContext(`${activeSeason} QB workload`, noteTeam, activeSeason);
  const shown=`${teamGames.toFixed(0)} of ${SEASON_GAMES}`;
  const tagged=noteWrapHtml(escHtml(shown), { label:'Team QB Games', value:shown, source:'projection_builder_qb_workload', statKey:'team_qb_games', context:ctx, team:noteTeam, relevance:'QB' }, 'note-tag-hit');
  return `Team QB-games: ${tagged}${overBudget?' ⚠️ over a full season — combined QB workload exceeds 17 games':''}`;
}

function qbTotalsText(state, opts){
  const qbs = state.qbs.filter(q=> (q.games||0) > 0);
  const y=qbs.reduce((s,q)=>s+q.passing_yards,0);
  const t=qbs.reduce((s,q)=>s+q.passing_tds,0);
  const a=qbs.reduce((s,q)=>s+q.passing_attempts,0);
  const i=qbs.reduce((s,q)=>s+q.interceptions_thrown,0);
  const base=`All QBs combined: ${Math.round(y).toLocaleString()} yds · ${Math.round(t)} TDs · ${Math.round(a)} att · ${Math.round(i)} INTs`;
  if(!opts || !opts.asHtml) return base;
  const noteTeam=String((opts&&opts.team)||currentTeam||'').toUpperCase();
  const ctx=activeSeason==='proj'
    ? `${PROJ_SEASON} projections · ${(teamDisplayName(noteTeam)||noteTeam||'Team')} QB totals`
    : historicalTagContext(`${activeSeason} QB totals`, noteTeam, activeSeason);
  return `All QBs combined: ${noteWrapHtml(escHtml(Math.round(y).toLocaleString()+' yds'), { label:'Combined Passing Yards', value:Math.round(y).toLocaleString()+' yds', source:'projection_builder_qb_totals', statKey:'combined_pass_yards', context:ctx, team:noteTeam, relevance:'QB' }, 'note-tag-hit')} · ${noteWrapHtml(escHtml(Math.round(t)+' TDs'), { label:'Combined Passing TDs', value:Math.round(t)+' TDs', source:'projection_builder_qb_totals', statKey:'combined_pass_tds', context:ctx, team:noteTeam, relevance:'QB' }, 'note-tag-hit')} · ${noteWrapHtml(escHtml(Math.round(a)+' att'), { label:'Combined Pass Attempts', value:Math.round(a)+' att', source:'projection_builder_qb_totals', statKey:'combined_pass_attempts', context:ctx, team:noteTeam, relevance:'QB' }, 'note-tag-hit')} · ${noteWrapHtml(escHtml(Math.round(i)+' INTs'), { label:'Combined Interceptions', value:Math.round(i)+' INTs', source:'projection_builder_qb_totals', statKey:'combined_interceptions', context:ctx, team:noteTeam, relevance:'QB' }, 'note-tag-hit')}`;
}
function setActiveQB(idx){userProj[currentTeam].activeQB=idx;saveSession();renderContent();}


if(typeof TC_INFO_BOOK!=='undefined'){
  TC_INFO_BOOK.shares={title:'How shares work', body:`
    The team's totals (targets, receiving yards, passing TDs) come from the QB tab; each
    player's projection is <b>his share × the team total</b>. Drag a share and the others
    rebalance to keep the pool at 100%. You can also edit <b>Tgts</b>/<b>Rec</b>/TD counts
    directly — the shares recompute from the numbers.`};
  TC_INFO_BOOK.rushmodel={title:'How the rushing model works', body:`
    Set the team's total RB carries and total rushing yards (QB rushing lives on the QB tab).
    Each back's yards = <b>his carries × his yards-per-carry</b>. Changing a team total scales
    every back proportionally; changing one back's share rebalances the rest of the backfield.`};
  TC_INFO_BOOK.qbgames={title:'Games scaling', body:`
    These are the QB's totals across his projected games. Adjust <b>Games Played</b> to
    extrapolate a stint to a full season — an 8-game sample scaled to 17 — and every stat
    below scales with it. Use games-only mode to shift games without rescaling the totals.`};
}
