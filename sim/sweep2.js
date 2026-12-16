const {run}=require('./sim.js');
const cfgs=JSON.parse(process.argv[2]); const N=+process.argv[3]||10;
for(const c0 of cfgs){let ok=0,ms=[],wrong=0;for(let s=1;s<=N;s++){const c=Object.assign({A:0.035,B:0.025,secs:4,seed:s*7+1},c0);if(c.video==='yt')c.video=[24,68,820,461];const r=run(c);if(r.result){if(r.result.code&&r.result.code!=='3a9107c45eb2')wrong++;else{ok++;ms.push(r.ms);}}}
 ms.sort((a,b)=>a-b);const pct=q=>ms.length?Math.round(ms[Math.min(ms.length-1,Math.floor(ms.length*q))]):'-';
 console.log(JSON.stringify(c0).padEnd(60),(ok+'/'+N).padEnd(6),'p50',String(pct(.5)).padEnd(5),'p90',String(pct(.9)).padEnd(5),'wrong',wrong);}
