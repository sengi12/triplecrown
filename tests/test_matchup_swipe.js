// The in-season matchup card pages between the league's matchups on a sideways swipe. It used
// to answer only on the score header, and built the neighbouring card inside the first
// touchmove; a swipe across the rest of the card never moved it.
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},textContent:'',value:'',hidden:false,classList:{add(){},remove:()=>{},toggle(){},contains:()=>false},children:[],appendChild(){},querySelectorAll:()=>[],querySelector:()=>null};return elStore[id];}
global.document={getElementById:(id)=>mkEl(id),querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({click(){},style:{},appendChild(){}}),activeElement:null,body:{appendChild(){},removeChild(){}},addEventListener(){},visibilityState:'visible'};
global.window={getSelection:()=>({removeAllRanges(){},addRange(){}}),addEventListener(){},matchMedia:()=>({matches:true})};
global.Chart=function(){return{destroy(){}}};global.confirm=()=>true;global.btoa=s=>s;global.FileReader=function(){};global.Range=function(){};global.fetch=()=>Promise.reject(new Error('no net'));global.AbortController=class{constructor(){this.signal={}}abort(){}};global.localStorage={getItem:()=>null,setItem(){},removeItem(){}};
let frames=[]; global.requestAnimationFrame=(f)=>{ frames.push(f); return frames.length; }; global.cancelAnimationFrame=()=>{ frames=[]; };
global.getComputedStyle=(n)=>({overflowX:n.ox||'visible'});
const flush=()=>{ const q=frames; frames=[]; q.forEach(f=>f()); };
const fs=require('fs'), path=require('path');
const code=fs.readFileSync(path.join(__dirname,'check.js'),'utf8');
const app=new Function(code+`return { laState, bind:_laBindMuHeroSwipe, GAP:LA_MU_SWIPE_GAP,
  swiping:()=>_laMuSwiping, held:()=>_laInsRerenderHeld, la:()=>renderLeagueAnalyzer(),
  setStep:(f)=>{ laMuFocusStep=f; }, setPhaseVar:(p)=>{currentPhase=p;}, setSnapshot:(s)=>{leagueSnapshot=s;} };`)();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));

function mkHero(n){
  const L={};
  const hero={dataset:{muTotal:String(n)}, style:{}, offsetWidth:360, offsetTop:0, offsetLeft:0, isConnected:true,
    parentNode:{classList:{add(){},remove(){}}, appendChild(){}, removeChild(){}},
    addEventListener:(t,f)=>{ L[t]=f; }};
  const fire=(type,x,y,target)=>{ let stopped=false; const pt={clientX:x,clientY:y};
    L[type]({type, touches:type==='touchend'||type==='touchcancel'?[]:[pt], changedTouches:[pt], target:target||hero, stopPropagation(){ stopped=true; }}); return stopped; };
  return {hero, host:{querySelector:(q)=>q==='.la-mu-hero'?hero:null}, fire, L};
}

(async()=>{
app.setSnapshot(null);
let steps=[]; app.setStep((d,n)=>{ steps.push([d,n]); });

console.log('=== the whole card answers the swipe ===');
let h=mkHero(6); app.bind(h.host);
chk(['touchstart','touchmove','touchend','touchcancel'].every(t=>typeof h.L[t]==='function'), 'the card listens for the touch from start to end');
const rosterRow={parentNode:h.hero, scrollWidth:300, clientWidth:300};   // a starter row, far below the score header
h.fire('touchstart',300,400,rosterRow);
h.fire('touchmove',296,401,rosterRow);
chk(!app.swiping() && frames.length===0, 'a few pixels of wobble is not yet a swipe');
const stopped=h.fire('touchmove',260,402,rosterRow);
chk(app.swiping() && stopped, 'a sideways drag that starts on the roster rows is claimed by the card (it used to change tab instead)');
h.fire('touchmove',240,402,rosterRow); h.fire('touchmove',200,403,rosterRow);
chk(frames.length===1, 'however many touch events arrive, one paint is queued per frame');
flush();
chk(h.hero.style.transform==='translate3d(-100px,0,0)' && h.hero.style.transition==='none', 'and that paint puts the card under the finger, on the compositor');
h.fire('touchend',200,403,rosterRow);
chk(h.hero.style.transform===`translate3d(${-(360+app.GAP)}px,0,0)` && /transform/.test(h.hero.style.transition), 'released past a fifth of the card, it slides the rest of the way');
await wait(260);
chk(steps.length===1 && steps[0][0]===1 && steps[0][1]===6 && !app.swiping(), 'and lands on the next matchup');
chk(h.hero.style.transform==='', 'the card is left with no leftover offset');

console.log('=== flicks, short drags, the other way ===');
steps=[]; h=mkHero(6); app.bind(h.host);
h.fire('touchstart',200,300); h.fire('touchmove',240,300); flush(); h.fire('touchend',240,300);
await wait(260);
chk(steps.length===1 && steps[0][0]===-1, 'a quick 40px flick to the right goes back one matchup');
steps=[]; h=mkHero(6); app.bind(h.host);
h.fire('touchstart',200,300); h.fire('touchmove',160,300); flush(); await wait(300); h.fire('touchend',160,300);
chk(h.hero.style.transform==='translate3d(0px,0,0)', 'the same 40px dragged slowly springs back');
await wait(260);
chk(steps.length===0 && !app.swiping(), 'and stays on the matchup it was on');

console.log('=== what is not a matchup swipe ===');
steps=[]; h=mkHero(6); app.bind(h.host);
h.fire('touchstart',200,300); h.fire('touchmove',204,340); h.fire('touchmove',120,420); h.fire('touchend',120,420);
await wait(260);
chk(steps.length===0 && !app.swiping() && !h.hero.style.transform, 'a scroll down the card that drifts sideways never moves it');
h=mkHero(6); app.bind(h.host);
const scroller={parentNode:h.hero, scrollWidth:900, clientWidth:300, ox:'auto'}, cell={parentNode:scroller, scrollWidth:80, clientWidth:80};
h.fire('touchstart',200,300,cell); const st2=h.fire('touchmove',120,300,cell); h.fire('touchend',120,300,cell);
await wait(260);
chk(steps.length===0 && !st2 && !app.swiping(), 'a table inside the card that scrolls sideways keeps its own gesture');
h=mkHero(6); app.bind(h.host);
h.fire('touchstart',200,300); h.fire('touchmove',80,300); flush(); h.fire('touchcancel',80,300);
await wait(260);
chk(steps.length===0 && !app.swiping(), 'a touch the system cancels puts the card back rather than paging');
h=mkHero(1); app.bind(h.host);
chk(!h.L.touchstart, 'a league week with a single matchup has nothing to page to');

console.log('=== no repaint under the finger ===');
h=mkHero(6); app.bind(h.host);
app.setPhaseVar('League'); mkEl('content').innerHTML='KEPT';
h.fire('touchstart',200,300); h.fire('touchmove',150,300);
app.la();
chk(mkEl('content').innerHTML==='KEPT' && app.held(), 'a League Analyzer repaint that arrives mid-swipe is held, so the card is not swapped out');
h.fire('touchcancel',150,300); await wait(260);
chk(!app.swiping(), 'and the hold ends with the swipe');

console.log('\nRESULT: '+pass+'/'+total+' '+(pass===total?'ALL PASS':'SOME FAILED'));
process.exit(pass===total?0:1);
})();
