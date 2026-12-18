// Camera simulator for Blink: renders what a hand-held phone camera would see of a laptop screen
// running the Blink overlay, then feeds the frames to the real decoder.
const fs = require('fs');
const C = require('../shared/codec.js');
const { Decoder, Scanner, homography, hApply } = require('../shared/decoder.js');

function run(opt) {
  if (opt.sym) C.setTiming(opt.sym);
  const o = Object.assign({ page: 'article', A: 0.06, B: 0.06, secs: 6, shake: 2.5, fill: 0.7, tilt: 0.06, skew: 22, exp: 16, fps: 30, noise: 2.0, seed: 1, video: null, payload: null, dump: false, verbose: false, dropAfter: Infinity, bright: 1, ambient: 0, moire: 0, pwm: 0, drop: 0.03 }, opt);
  let seed = o.seed; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const SW = 1280, SH = 800, page = (() => { const f = __dirname + '/pages/' + o.page + '.rgb'; return fs.existsSync(f) ? fs.readFileSync(f) : require('zlib').gunzipSync(fs.readFileSync(f + '.gz')); })();
  const video = o.video; // [x,y,w,h]
  // transmitter + dead cells over video
  const CODE = Uint8Array.from([0x3a, 0x91, 0x07, 0xc4, 0x5e, 0xb2]);
  const payload = o.payload || (o.L8 ? { kind: 'code', code: CODE, L: 8 } : null) || (o.long ? (video ? null : { kind: 'url', url: 'https://en.wikipedia.org/wiki/Visible_light_communication' }) : { kind: 'code', code: CODE });
  const vstart = 83.2;
  const tx = new C.Transmitter(() => payload || { kind: 'yt', id: 'dQw4w9WgXcQ', t: vstart + (curT / 1000), playing: true });
  let curT = 0;
  if (video && !o.nodead) for (let r = 0; r < C.ROWS; r++) for (let c = 0; c < C.COLS; c++) { const cx = (c + 0.5) * SW / C.COLS, cy = (r + 0.5) * SH / C.ROWS; if (cx > video[0] && cx < video[0] + video[2] && cy > video[1] && cy < video[1] + video[3] && !C.PILOTS.includes(r * C.COLS + c)) tx.dead[r * C.COLS + c] = 1; }
  // display frames at 60 Hz: 32x20 canvas of levels
  const DT = 1000 / (o.hz || 60), ND_ = Math.ceil((o.secs * 1000 + 200) / DT), disp = [];
  for (let n = 0; n < ND_; n++) { curT = n * DT; const L = tx.levels(curT); disp.push(Float32Array.from(L)); }
  const GW = C.COLS, GH = C.ROWS; const field = (cv, sx, sy) => { let u = sx / SW * GW - 0.5, v = sy / SH * GH - 0.5; u = Math.max(0, Math.min(GW - 1, u)); v = Math.max(0, Math.min(GH - 1, v)); const x0 = Math.min(GW - 2, u | 0), y0 = Math.min(GH - 2, v | 0), fx = u - x0, fy = v - y0; return (cv[y0 * GW + x0] * (1 - fx) + cv[y0 * GW + x0 + 1] * fx) * (1 - fy) + (cv[(y0 + 1) * GW + x0] * (1 - fx) + cv[(y0 + 1) * GW + x0 + 1] * fx) * fy; };
  // camera geometry
  const CW = o.portrait ? 240 : 320, CH = o.portrait ? 320 : 240, sideways = (o.rot || 0) % 180 === 90, fw = (sideways ? CH : CW) * o.fill, fh = fw * SH / SW;
  const cx0 = CW / 2 + (rnd() - 0.5) * 20, cy0 = CH / 2 + (rnd() - 0.5) * 16;
  const baseQuad = [[cx0 - fw / 2, cy0 - fh / 2 + fh * o.tilt], [cx0 + fw / 2, cy0 - fh / 2], [cx0 + fw / 2 * (1 - o.tilt), cy0 + fh / 2], [cx0 - fw / 2, cy0 + fh / 2 - fh * o.tilt * 0.5]];
  if (o.rot) { const a = o.rot * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a); for (const p of baseQuad) { const dx = p[0] - cx0, dy = p[1] - cy0; p[0] = CW / 2 + dx * ca - dy * sa; p[1] = CH / 2 + dx * sa + dy * ca; } }
  const ph = [rnd(), rnd(), rnd(), rnd(), rnd(), rnd()].map(v => v * 6.28);
  const shakeAt = t => { const s = t / 1000; return [o.shake * (0.6 * Math.sin(2 * Math.PI * 1.3 * s + ph[0]) + 0.3 * Math.sin(2 * Math.PI * 4.1 * s + ph[1]) + 0.25 * Math.sin(2 * Math.PI * 7.3 * s + ph[2])), o.shake * (0.6 * Math.sin(2 * Math.PI * 1.1 * s + ph[3]) + 0.3 * Math.sin(2 * Math.PI * 3.7 * s + ph[4]) + 0.25 * Math.sin(2 * Math.PI * 6.6 * s + ph[5])), 0.004 * Math.sin(2 * Math.PI * 0.9 * s)]; };
  const DW = CW / 2, DH = CH / 2, dec = o.noZoom ? new Decoder(DW, DH) : new Scanner(DW, DH);
  const pg = (x, y, ch, t) => {
    if (video && x > video[0] && x < video[0] + video[2] && y > video[1] && y < video[1] + video[3]) { // moving video content
      const s = t / 1000, u = (x - video[0]) / video[2], v = (y - video[1]) / video[3];
      const base = 90 + 60 * Math.sin(6 * u + 2.2 * s) * Math.cos(4 * v - 1.3 * s) + 40 * Math.sin(17 * u * v + 3 * s);
      return Math.max(0, Math.min(255, base * [1.1, 0.9, 0.8][ch] + (Math.floor(s / 2.1) % 2) * 30));
    }
    x = Math.max(0, Math.min(SW - 1.01, x)); y = Math.max(0, Math.min(SH - 1.01, y)); const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = (y0 * SW + x0) * 3 + ch;
    return (page[i] * (1 - fx) + page[i + 3] * fx) * (1 - fy) + (page[i + SW * 3] * (1 - fx) + page[i + SW * 3 + 3] * fx) * fy;
  };
  let result = null, firstAt = null, frames = 0, lockFrames = 0; const t0 = 300 + rnd() * 50;
  for (let fi = 0; ; fi++) {
    const tf = t0 + fi * 1000 / o.fps + (rnd() - 0.5) * 6; if (tf > o.secs * 1000) break;
    const [sx, sy, rot] = shakeAt(tf), cosr = Math.cos(rot), sinr = Math.sin(rot);
    const quad = baseQuad.map(([x, y]) => { const dx = x - CW / 2, dy = y - CH / 2; return [CW / 2 + dx * cosr - dy * sinr + sx * 2, CH / 2 + dx * sinr + dy * cosr + sy * 2]; });
    const Hc2s = homography(quad, [[0, 0], [SW, 0], [SW, SH], [0, SH]]);
    const img = new Uint8ClampedArray(CW * CH * 4);
    for (let y = 0; y < CH; y++) {
      const tr = tf + y / CH * o.skew; // rolling shutter
      // exposure-weighted overlay frames
      const a = tr, b = tr + o.exp; const ws = []; for (let n = Math.floor(a / DT); n <= Math.floor(b / DT); n++) { const s0 = Math.max(a, n * DT), s1 = Math.min(b, (n + 1) * DT); if (s1 > s0 && n >= 0 && n < disp.length) ws.push([disp[n], (s1 - s0) / o.exp]); }
      for (let x = 0; x < CW; x++) {
        const [px, py] = hApply(Hc2s, x + 0.5, y + 0.5); const j = (y * CW + x) * 4;
        if (px < 0 || py < 0 || px >= SW || py >= SH) { const bg = 38 + 10 * Math.sin(x * 0.3) * Math.sin(y * 0.2); img[j] = bg; img[j + 1] = bg; img[j + 2] = bg + 4; img[j + 3] = 255; continue; }
        let mneg = 0, mpos = 0; for (const [cv, w] of ws) { const s = field(cv, px, py); if (s < 0) mneg -= s * w; else mpos += s * w; }
        const R = pg(px, py, 0, tr), G = pg(px, py, 1, tr); let Bc = pg(px, py, 2, tr);
        Bc = Bc * (1 - o.A * mneg); Bc = Bc + (255 - Bc) * o.B * mpos;
        // screen brightness, room light reflected off the screen (camera auto-exposure renormalises),
        // colour moire from the LCD subpixel grid, PWM backlight flicker seen as rolling-shutter bands
        let mR = 1, mG = 1, mB = 1;
        if (o.moire) { const a = 2 * Math.PI * (px * 0.37 + py * 0.11) + tf * 0.0007; mR = 1 + o.moire * Math.sin(a); mG = 1 + o.moire * Math.sin(a + 2.094); mB = 1 + o.moire * Math.sin(a + 4.189); }
        // PWM backlight: 25% dips at o.pwm Hz, integrated over the row's exposure window like a real sensor
        let pw = 1; if (o.pwm) { const w = 2 * Math.PI * o.pwm / 1000, ms = Math.sin(w * tr) === Math.sin(w * (tr + o.exp)) ? 0 : (Math.cos(w * tr) - Math.cos(w * (tr + o.exp))) / (w * o.exp); pw = 1 - 0.25 * (0.5 + 0.5 * ms); }
        const nz = o.noise * 1.7 / Math.sqrt(o.bright), norm = 0.82 / (o.bright + o.ambient / 200), lit = v => Math.min(255, (v * o.bright * pw + o.ambient) * norm);
        img[j] = lit(R * mR) + (rnd() - 0.5) * 2 * nz; img[j + 1] = lit(G * mG) + (rnd() - 0.5) * 2 * nz; img[j + 2] = lit(Bc * mB) + (rnd() - 0.5) * 2 * nz; img[j + 3] = 255;
      }
    }
    // downsample 2x to 160x120 (what the phone app does)
    const sm = new Uint8ClampedArray(DW * DH * 4);
    for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) for (let c = 0; c < 4; c++) { const i = ((2 * y) * CW + 2 * x) * 4 + c; sm[(y * DW + x) * 4 + c] = (img[i] + img[i + 4] + img[i + CW * 4] + img[i + CW * 4 + 4]) / 4; }
    if (o.dump && (fi === 10 || fi === 11)) fs.writeFileSync(__dirname + `/out/frame${fi}_${o.page}.raw`, Buffer.from(img.buffer));
    if (rnd() < o.drop) continue; // dropped frame
    let zm = null; // centre crop at full camera resolution = 2x zoom, same size as the full view
    if (!o.noZoom && dec.status.wantZoom) { zm = new Uint8ClampedArray(DW * DH * 4); const x0 = (CW - DW) >> 1, y0 = (CH - DH) >> 1; for (let y = 0; y < DH; y++) zm.set(img.subarray(((y + y0) * CW + x0) * 4, ((y + y0) * CW + x0 + DW) * 4), y * DW * 4); }
    const st = o.noZoom ? dec.push(sm, tf) : dec.push(sm, zm, tf); frames++;
    if (o.verbose && fi % 15 === 0) console.log(fi, st.stage, st.quality.toFixed(2), st.progress.toFixed(2));
    if (st.quad) lockFrames++;
    if (st.result && !result) { result = st.result; firstAt = tf - t0; if (!o.noStop) break; }
  }
  return { result, ms: firstAt, frames, dec, lockFrames };
}
module.exports = { run };
if (require.main === module) {
  fs.mkdirSync(__dirname + '/out', { recursive: true });
  const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.split('='); return [k, isNaN(+v) ? (v === 'true' ? true : v) : +v]; }));
  if (args.video === 'yt') args.video = [24, 68, 820, 461];
  const r = run(args);
  console.log(JSON.stringify(r.result), 'in', r.ms && r.ms.toFixed(0), 'ms', 'frames', r.frames, 'stage', r.dec.status.stage, 'q', r.dec.status.quality.toFixed(2));
}
