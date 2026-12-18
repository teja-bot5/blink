// Decoder runs off the main thread so the camera preview stays smooth at 60 fps.
// Scanner = full view + a 2x centre zoom that switches on when nothing locks (far-away screens).
importScripts('codec.js', 'decoder.js');
let dec = null;
onmessage = e => {
  const m = e.data;
  if (m.init) { dec = new BlinkDecoder.Scanner(m.init.w, m.init.h); return; }
  if (m.reset) { if (dec) dec.reset(); return; }
  if (!dec || !m.rgba) return;
  const t0 = performance.now();
  const st = dec.push(new Uint8ClampedArray(m.rgba), m.zoom ? new Uint8ClampedArray(m.zoom) : null, m.t);
  postMessage({ stage: st.stage, quad: st.quad, cells: st.cells, quality: st.quality, progress: st.progress, result: st.result, wantZoom: st.wantZoom, stats: dec.stats, ms: performance.now() - t0, t: m.t });
  if (st.result) { dec.reset(); }
};
