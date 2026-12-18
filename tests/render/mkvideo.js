// Camera model over REAL Chrome-rendered frames (no synthetic overlay).
const fs=require('fs'); const {Decoder,homography,hApply}=require('../../shared/decoder.js');
const seed0=+(process.argv[2]||1), shake=+(process.argv[3]||2.5), fill=+(process.argv[4]||0.7), fps=+(process.argv[5]||60);
let seed=seed0; const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
const SW=1280,SH=800,N=fs.readdirSync(__dirname+'/frames').filter(f=>f.endsWith('.rgb')).length, DT=1000/60;
const cache=new Map(); const fr=n=>{n=Math.max(0,Math.min(N-1,n)); if(!cache.has(n)){cache.set(n,fs.readFileSync(__dirname+`/frames/${String(n).padStart(4,'0')}.rgb`)); if(cache.size>8) cache.delete(cache.keys().next().value);} return cache.get(n);};
const CW=320,CH=240,fw=CW*fill,fh=fw*SH/SW,cx0=CW/2,cy0=CH/2,tilt=0.06;
const baseQuad=[[cx0-fw/2,cy0-fh/2+fh*tilt],[cx0+fw/2,cy0-fh/2],[cx0+fw/2*(1-tilt),cy0+fh/2],[cx0-fw/2,cy0+fh/2-fh*tilt*.5]];
const ph=[1,2,3,4,5,6].map(()=>rnd()*6.28);
const dec=new Decoder(160,120); let res=null,at=0; const out=process.env.OUT?fs.openSync(process.env.OUT,'w'):null;
for(let fi=0;;fi++){
  const tf=200+fi*1000/fps+(rnd()-.5)*6; if(tf>N*DT-40) break; const s=tf/1000;
  const sx=shake*(.6*Math.sin(8.2*s+ph[0])+.3*Math.sin(25.8*s+ph[1])+.25*Math.sin(45.9*s+ph[2])), sy=shake*(.6*Math.sin(6.9*s+ph[3])+.3*Math.sin(23.2*s+ph[4])+.25*Math.sin(41.5*s+ph[5]));
  const quad=baseQuad.map(([x,y])=>[x+sx*2,y+sy*2]); const H=homography(quad,[[0,0],[SW,0],[SW,SH],[0,SH]]);
  const img=new Uint8ClampedArray(CW*CH*4);
  for(let y=0;y<CH;y++){ const tr=tf+y/CH*22, a=tr,b=tr+16; const ws=[]; for(let n=Math.floor(a/DT);n<=Math.floor(b/DT);n++){const s0=Math.max(a,n*DT),s1=Math.min(b,(n+1)*DT); if(s1>s0) ws.push([fr(n),(s1-s0)/16]);}
    for(let x=0;x<CW;x++){ const [px,py]=hApply(H,x+.5,y+.5), j=(y*CW+x)*4;
      if(px<0||py<0||px>=SW-1||py>=SH-1){img[j]=img[j+1]=38;img[j+2]=42;img[j+3]=255;continue;}
      for(let c=0;c<3;c++){ let v=0; for(const [f,w] of ws){ const x0=px|0,y0=py|0,fx=px-x0,fy=py-y0,i=(y0*SW+x0)*3+c; v+=w*((f[i]*(1-fx)+f[i+3]*fx)*(1-fy)+(f[i+SW*3]*(1-fx)+f[i+SW*3+3]*fx)*fy);} img[j+c]=v*.82+(rnd()-.5)*7; } img[j+3]=255; } }
  if(out){const rgb=Buffer.alloc(CW*CH*3);for(let i=0;i<CW*CH;i++){rgb[i*3]=img[i*4];rgb[i*3+1]=img[i*4+1];rgb[i*3+2]=img[i*4+2];}fs.writeSync(out,rgb);continue;}
  const sm=new Uint8ClampedArray(160*120*4); for(let y=0;y<120;y++)for(let x=0;x<160;x++)for(let c=0;c<4;c++){const i=((2*y)*CW+2*x)*4+c; sm[(y*160+x)*4+c]=(img[i]+img[i+4]+img[i+CW*4]+img[i+CW*4+4])/4;}
  const st=dec.push(sm,tf); if(st.result){res=st.result;at=tf-200;break;}
}
console.log('seed',seed0,'shake',shake,'fill',fill,'->',JSON.stringify(res),res?Math.round(at)+' ms':'', dec.status.stage);
