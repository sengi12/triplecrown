// Game tracker, desktop feed layout: the hero, the field and the tabs are pinned and only the
// plays scroll. A wheel turned over the pinned block has to scroll the plays, or the only
// place that scrolls is the small strip under the field.
let wheel=null;
const elStore={};
function mkEl(id){if(!elStore[id])elStore[id]={innerHTML:'',style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},appendChild(){},insertAdjacentHTML(){},remove(){}};return elStore[id];}
global.document={getElementById:mkEl,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>mkEl('x'+Math.random()),body:{appendChild(){},classList:{add(){},remove(){}},style:{}},documentElement:{style:{}},
  addEventListener:(type,fn,opts)=>{ if(type==='wheel') wheel={fn,opts}; }};
global.window={addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}})};global.Chart=function(){return{destroy(){}}};global.localStorage={getItem(){return null;},setItem(){},removeItem(){}};global.fetch=()=>Promise.reject(new Error('offline'));global.AbortController=class{constructor(){this.signal={}}abort(){}};
const fs=require('fs'), path=require('path');
const app=new Function(fs.readFileSync(path.join(__dirname,'check.js'),'utf8')+'return { wheel:gcWheelToFeed };')();
let pass=0,total=0;const chk=(c,l)=>{total++;if(c){pass++;console.log('  PASS:',l);}else console.log('  FAIL:',l);};

const feed={scrollTop:0, clientHeight:300};
const fv={querySelector:(q)=>q==='.gc-feedview-feed'?feed:null};
const head={closest:(q)=>q==='.gc-feedview'?fv:null};
const onField={closest:(q)=>q==='.gc-feedview-head'?head:null};      // the pointer is over the field
const inFeed={closest:()=>null};                                     // over the plays: the browser scrolls them itself

chk(wheel && wheel.fn===app.wheel && wheel.opts && wheel.opts.passive===true, 'a passive wheel listener is on the document (it never blocks the page\'s own scroll)');
chk(app.wheel({target:onField, deltaY:120, deltaX:0, deltaMode:0})===true && feed.scrollTop===120, 'a wheel over the field scrolls the plays');
app.wheel({target:onField, deltaY:-50, deltaX:0, deltaMode:0}); chk(feed.scrollTop===70, 'and back up');
app.wheel({target:onField, deltaY:3, deltaX:0, deltaMode:1}); chk(feed.scrollTop===118, 'a wheel that reports lines moves by lines');
app.wheel({target:onField, deltaY:1, deltaX:0, deltaMode:2}); chk(feed.scrollTop===418, 'one that reports pages moves by the pane');
feed.scrollTop=0;
chk(app.wheel({target:inFeed, deltaY:120, deltaX:0, deltaMode:0})===false && feed.scrollTop===0, 'over the plays themselves it does nothing (no double scroll)');
chk(app.wheel({target:onField, deltaY:10, deltaX:80, deltaMode:0})===false && feed.scrollTop===0, 'a sideways gesture is left to the swipe between games');
chk(app.wheel({target:onField, deltaY:120, deltaX:0, deltaMode:0, ctrlKey:true})===false && feed.scrollTop===0, 'a pinch-zoom is left alone');
chk(app.wheel({target:{closest:(q)=>q==='.gc-feedview-head'?{closest:()=>null}:null}, deltaY:120})===false && app.wheel({})===false, 'no feed to scroll, no error');
console.log(`\n${pass}/${total} passed`);
process.exit(pass===total?0:1);
