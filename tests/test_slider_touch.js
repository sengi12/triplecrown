// The week slider's knobs on a touch screen: a 17px dot is too small to grab, so on a coarse
// pointer each knob gets a 44px invisible grab area lifted above the rail's pickable cells.
// These checks hold the arithmetic that keeps the drawn dot where the rail expects it.
const fs=require('fs'), path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
let pass=0, fail=0;
const chk=(ok,msg)=>{ if(ok){pass++; console.log('  PASS: '+msg);} else {fail++; console.log('  FAIL: '+msg);} };

const i=html.indexOf('.dual-range{height:44px');
chk(i>0, 'a touch-sized slider rule exists');
const open=html.lastIndexOf('@media', i), block=html.slice(open, html.indexOf('\n}', i));
chk(/^@media \(pointer:coarse\)/.test(block), 'it applies to touch screens only, the mouse keeps the small knob');
const num=(re)=>{ const m=block.match(re); return m?parseFloat(m[1]):NaN; };
const T=num(/-webkit-slider-thumb\{width:(\d+)px/), extra=num(/width:calc\(100% \+ ([\d.]+)px\)/);
const loL=num(/\.dual-range-lo\{left:(-?[\d.]+)px/), hiL=num(/\.dual-range-hi\{left:(-?[\d.]+)px/);
const loK=num(/\.dual-range-lo\{[^}]*--knob-x:([\d.]+)px/), hiK=num(/\.dual-range-hi\{[^}]*--knob-x:([\d.]+)px/);
const pad=parseFloat((html.match(/\.dual-slider\{[^}]*--wr-pad:([\d.]+)px/)||[])[1]);
chk(T>=44 && num(/-webkit-slider-thumb\{width:\d+px;height:(\d+)px/)>=44, 'the grab area is at least 44px each way');
chk(num(/-moz-range-thumb\{width:(\d+)px/)===T, 'Firefox gets the same grab area');
// A native thumb's left edge runs from the input's left to its right minus the thumb. The dot
// sits --knob-x into the thumb, so at the two ends it must land on pad and on 100% - pad.
for(const [nm,L,K] of [['low',loL,loK],['high',hiL,hiK]]){
  chk(Math.abs((L+K)-pad)<0.01, `the ${nm} knob's dot starts on the rail's first week`);
  chk(Math.abs((L+extra-T+K)-(-pad))<0.01, `the ${nm} knob's dot ends on the rail's last week`);
}
chk(loK>T/2 && hiK<T/2, 'the grab areas lean apart: low reaches left, high reaches right');
chk(/z-index:\d/.test(block), 'the knobs sit above the rail so a game cell cannot swallow the touch');
chk(/radial-gradient\(circle at var\(--knob-x\) 50%,var\(--accent\) 0 6\.5px,#0b0e13 7px 8\.5px,transparent 9px\)/.test(block), 'the drawn dot is the same 17px dot with its dark ring');
console.log(`\nRESULT: ${pass}/${pass+fail} ${fail?'SOME FAILED':'ALL PASS'}`);
process.exit(fail?1:0);
