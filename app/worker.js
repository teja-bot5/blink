// Decoder runs off the main thread so the camera preview and HUD stay smooth at 60 fps.
importScripts('codec.js', 'decoder.js');
let dec = null;
onmessage = e => {
  const m = e.data;
  if (m.init) { dec = new BlinkDecoder.Decoder(m.init.w, m.init.h); return; }
  if (m.reset) { if (dec) dec.reset(); return; }
  if (!dec || !m.rgba) return;
  const t0 = performance.now();
  const st = dec.push(new Uint8ClampedArray(m.rgba), m.t);
  postMessage({ stage: st.stage, quad: st.quad, cells: st.cells, quality: st.quality, progress: st.progress, result: st.result, stats: dec.stats, ms: performance.now() - t0, t: m.t });
  if (st.result) { dec.reset(); }
};
