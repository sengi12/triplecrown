// ═════════════════════════════════════════════════════════════════════════════
// Back and forward
// ═════════════════════════════════════════════════════════════════════════════
// The app is one page that swaps what it shows, so the browser's Back button used to leave it
// altogether and there was no way to return to the page you had just come from. Every change of
// PAGE now becomes a browser history entry: Back, Forward, the Android back gesture and the iOS
// edge swipe all walk the app's own pages, and an in-app back button covers the installed app,
// which has no browser chrome.
//
// A page is: the view, the team (in the per-team builder), the tab inside the Advanced, League
// and Games views. Sorting, filters, week ranges and seasons are settings of a page, not pages —
// they are not entries, or Back would have to be pressed a dozen times to leave a table.
//
// tcNavNote() is called by the renderers (renderContent, renderSharpLeague, renderLeagueAnalyzer,
// renderGamesView). It is cheap: it builds a short key and does nothing unless the key changed.
// An open player card is one more entry, so Back closes the card before it leaves the page.
// The URL never changes — the app also runs from a file, where it cannot.
var _tcNav = { key:null, idx:0, restoring:false };
function _tcNavOk(){
  return typeof window!=='undefined' && typeof history!=='undefined' && history && typeof history.pushState==='function' && typeof history.replaceState==='function';
}
function tcNavSnap(){
  const ph=String((typeof currentPhase!=='undefined' && currentPhase) || '');
  const s={ phase:ph, team:(typeof currentTeam!=='undefined' && currentTeam) || null, scope:(typeof rankScope!=='undefined' ? rankScope : null) };
  if(ph==='AdvancedLeague'){
    s.adv={ table:(typeof sharpTable!=='undefined' ? sharpTable : null), cat:(typeof sharpCategory!=='undefined' ? sharpCategory : null), chart:(typeof _sosChartTab!=='undefined' ? _sosChartTab : null) };
  } else if(ph==='League' && typeof laState!=='undefined' && laState){
    s.la={ step:laState.step||null, tab:laState.laTab||null, pane:laState.seasonPane||null };
  } else if(ph==='Games' && typeof _gcm!=='undefined' && _gcm){
    s.gc={ tab:_gcm.tab||'games' };
  }
  return s;
}
// What makes two snapshots the same page.
function tcNavKey(s){
  if(!s) return '';
  if(s.phase==='AdvancedLeague') return `adv|${s.adv && s.adv.table==='__sos__' ? ((s.adv.chart==='power'||s.adv.chart==='betrayal'||s.adv.chart==='playoffs'||s.adv.chart==='draft'||s.adv.chart==='prospects') ? s.adv.chart : 'sos') : ((s.adv && s.adv.cat)||'offense')}`;
  if(s.phase==='League') return `league|${(s.la&&s.la.step)||''}|${(s.la&&s.la.tab)||''}|${(s.la&&s.la.tab==='season'&&s.la.pane)||''}`;
  if(s.phase==='Games') return `games|${(s.gc&&s.gc.tab)||'games'}`;
  if(s.phase==='Rankings' && s.scope==='all') return 'rankings';
  return `team|${s.team||''}|${s.phase}`;
}
function tcNavNote(){
  if(_tcNav.restoring || !_tcNavOk()) return;
  const snap=tcNavSnap(), key=tcNavKey(snap);
  if(key===_tcNav.key) return;
  try{
    if(_tcNav.key===null){ _tcNav.idx=0; history.replaceState({tcNav:snap, idx:0}, ''); }
    else {
      // Leaving the page with a card up: the card's entry becomes the new page's.
      const onCard=!!(history.state && history.state.tcCard);
      if(onCard) history.replaceState({tcNav:snap, idx:_tcNav.idx}, '');
      else { _tcNav.idx++; history.pushState({tcNav:snap, idx:_tcNav.idx}, ''); }
    }
  }catch(e){ return; }
  _tcNav.key=key;
  tcNavSyncBack();
}
// Put the app on a remembered page.
function tcNavApply(s){
  if(!s) return;
  _tcNav.restoring=true;
  try{
    if(typeof rankScope!=='undefined' && s.scope) rankScope=s.scope;
    if(s.team && typeof currentTeam!=='undefined'){
      currentTeam=s.team;
      if(typeof ensureTeam==='function'){ try{ ensureTeam(s.team); }catch(e){} }
    }
    if(s.adv){
      if(s.adv.cat) sharpCategory=s.adv.cat;
      if(s.adv.table) sharpTable=s.adv.table;
      if(s.adv.chart) _sosChartTab=s.adv.chart;
      if(typeof sharpSortCol!=='undefined') sharpSortCol=null;
    }
    if(s.la && typeof laState!=='undefined' && laState){
      // A league that has since been disconnected has no 'view' to go back to.
      laState.step=(s.la.step==='view' && !(typeof leagueSnapshot!=='undefined' && leagueSnapshot)) ? 'start' : (s.la.step||laState.step);
      if(s.la.tab){ laState.laTab=s.la.tab; laState.tabChosen=true; }
      if(s.la.pane) laState.seasonPane=s.la.pane;
    }
    if(s.gc && typeof _gcm!=='undefined' && _gcm) _gcm.tab=s.gc.tab||'games';
    currentPhase=s.phase;
    if(typeof renderSidebar==='function'){ try{ renderSidebar(); }catch(e){} }
    if(typeof renderContent==='function') renderContent();
    if(typeof syncAppChrome==='function') syncAppChrome();
    if(typeof window!=='undefined' && typeof window.scrollTo==='function'){ try{ window.scrollTo(0,0); }catch(e){} }
  } finally { _tcNav.restoring=false; }
}
function tcNavPop(state){
  const cardUp=(typeof pcardOpen!=='undefined' && pcardOpen);
  // Back from a card's entry: close the card, stay on the page.
  if(cardUp && !(state && state.tcCard) && typeof closePlayerCard==='function') closePlayerCard(true);
  if(!state || !state.tcNav){ tcNavSyncBack(); return; }
  _tcNav.idx=Number(state.idx)||0;
  const key=tcNavKey(state.tcNav);
  if(key!==_tcNav.key){ _tcNav.key=key; tcNavApply(state.tcNav); }
  tcNavSyncBack();
}
function tcNavCanBack(){ return _tcNavOk() && (_tcNav.idx>0 || !!(history.state && history.state.tcCard)); }
function tcNavBack(){ if(tcNavCanBack()) history.back(); }
function tcNavSyncBack(){
  if(typeof document==='undefined' || !document.getElementById) return;
  const on=tcNavCanBack();
  ['tcBackBtn','tcBackFab'].forEach(id=>{ const el=document.getElementById(id); if(el) el.hidden=!on; });
}
// A player card is an entry of its own, so Back closes it.
function tcNavCardOpened(){
  if(!_tcNavOk() || _tcNav.key===null) return;
  if(history.state && history.state.tcCard) return;
  try{ history.pushState({tcNav:tcNavSnap(), idx:_tcNav.idx, tcCard:true}, ''); }catch(e){}
  tcNavSyncBack();
}
// Closed from the card itself (✕, Esc, a tap outside): drop its entry. Deferred a tick, because
// some callers close one card and open another in the same breath — that card keeps the entry.
function tcNavCardClosed(){
  if(!_tcNavOk()) return;
  const drop=()=>{ if((typeof pcardOpen==='undefined' || !pcardOpen) && history.state && history.state.tcCard){ try{ history.back(); }catch(e){} } };
  if(typeof setTimeout==='function') setTimeout(drop, 0); else drop();
}
if(typeof window!=='undefined' && typeof window.addEventListener==='function'){
  window.addEventListener('popstate', (e)=>{ try{ tcNavPop(e.state); }catch(err){} });
}
