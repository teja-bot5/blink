/* Blink decoder. Feed it small camera frames (e.g. 160x120) as RGBA bytes with a timestamp.
   Pipeline: motion tracking -> pilot map at the pilot frequency -> 4 corner pilots -> homography
   -> per-row symbol timing (handles rolling shutter) -> per-cell symbol values -> sync -> RS decode. */
(function (root) {
  const C = (typeof module !== 'undefined' && module.exports) ? require('./codec.js') : root.BlinkCodec;
  const { COLS, ROWS, NCELL, PILOTS, DATA, ND } = C;
  let T = C.SYM_MS, OMEGA = Math.PI / T; // pilot period = 2T

  function homography(src, dst) { // 4 point pairs -> 3x3
    const A = [], b = [];
    for (let i = 0; i < 4; i++) { const [x, y] = src[i], [u, v] = dst[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
    for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;[A[c], A[p]] = [A[p], A[c]];[b[c], b[p]] = [b[p], b[c]]; for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; } }
    const h = b.map((v, i) => v / A[i][i]); h.push(1); return h;
  }
  const hApply = (h, x, y) => { const w = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };

  class Decoder {
    constructor(w, h) {
      T = C.SYM_MS; OMEGA = Math.PI / T;
      this.w = w; this.h = h; this.frames = []; this.maxMs = 2600; this.count = 0; this.nAnalyze = 0; this.startT = 4; this.startMs = 280; this.needHits = 1; this.showHits = 6; this.stuckMs = 1300; this.stats = { analyses: 0, attempts: 0, lockAt: null };
      this.status = { stage: 'search', quad: null, quality: 0, progress: 0, result: null, cells: null };
      this.lastResultKey = null;
    }
    reset() { T = C.SYM_MS; OMEGA = Math.PI / T; this.stats = { analyses: 0, attempts: 0, lockAt: null }; this.track = null; this.lockStart = null; this.frames = []; this.status = { stage: 'search', quad: null, quality: 0, progress: 0, result: null, cells: null }; }
    // rgba: Uint8ClampedArray w*h*4
    push(rgba, tMs) {
      const n = this.w * this.h, g = new Float32Array(n), q = new Float32Array(n);
      for (let i = 0, j = 0; i < n; i++, j += 4) { g[i] = rgba[j + 1]; q[i] = rgba[j + 2] - 0.5 * (rgba[j] + rgba[j + 1]); }
      const colP = new Float32Array(this.w), rowP = new Float32Array(this.h);
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const v = g[y * this.w + x]; colP[x] += v; rowP[y] += v; }
      const w2 = this.w >> 1, h2 = this.h >> 1, q2 = new Float32Array(w2 * h2);
      for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { const i = 2 * y * this.w + 2 * x; q2[y * w2 + x] = 0.25 * (q[i] + q[i + 1] + q[i + this.w] + q[i + this.w + 1]); }
      const f = { t: tMs, g, q, q2, colP, rowP, ox: 0, oy: 0 };
      const prev = this.frames[this.frames.length - 1];
      if (prev) { f.ox = prev.ox + this.shift(prev.colP, colP); f.oy = prev.oy + this.shift(prev.rowP, rowP); }
      this.frames.push(f);
      while (this.frames.length && tMs - this.frames[0].t > this.maxMs) this.frames.shift();
      this.count++;
      if (this.count % 3 === 0 && this.frames.length >= 8 && tMs - this.frames[0].t > Math.max(this.startT * T, this.startMs)) this.analyze();
      return this.status;
    }
    shift(a, b) { // content shift of b relative to a (b(x) ~ a(x - s))
      const n = a.length, da = new Float32Array(n), db = new Float32Array(n);
      for (let i = 1; i < n - 1; i++) { da[i] = a[i + 1] - a[i - 1]; db[i] = b[i + 1] - b[i - 1]; }
      const R = 8; let best = 0, bs = 0; const sc = [];
      for (let s = -R; s <= R; s++) { let acc = 0, na = 0, nb = 0; for (let i = R + 1; i < n - R - 1; i++) { const x = da[i - s], y = db[i]; acc += x * y; na += x * x; nb += y * y; } const c = acc / Math.sqrt(na * nb + 1e-9); sc.push(c); if (s === -R || c > best) { best = c; bs = s; } }
      const k = bs + R; if (k > 0 && k < sc.length - 1) { const d = sc[k - 1] - 2 * sc[k] + sc[k + 1]; if (d < 0) return bs + 0.5 * (sc[k - 1] - sc[k + 1]) / d; }
      return bs;
    }
    sample(arr, x, y) {
      const w = this.w, h = this.h; if (x < 0 || y < 0 || x > w - 1.001 || y > h - 1.001) return NaN;
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
      return (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fy) + (arr[i + w] * (1 - fx) + arr[i + w + 1] * fx) * fy;
    }
    // detrended series of chroma at reference point (x,y) (reference = last frame coords), averaged over a patch
    series(x, y, r) {
      const F = this.frames, L = F[F.length - 1], out = new Float32Array(F.length);
      for (let i = 0; i < F.length; i++) {
        const f = F[i], dx = f.ox - L.ox, dy = f.oy - L.oy; let s = 0, c = 0;
        for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const v = this.sample(f.q, x + dx + a, y + dy + b); if (!isNaN(v)) { s += v; c++; } }
        out[i] = c ? s / c : NaN;
      }
      return this.detrend(out);
    }
    detrend(s) { // subtract centered moving average (~0.9 s)
      const F = this.frames, n = s.length, out = new Float32Array(n);
      let lo = 0, hi = 0, sum = 0, cnt = 0;
      for (let i = 0; i < n; i++) {
        while (hi < n && F[hi].t - F[i].t <= 3 * T) { if (!isNaN(s[hi])) { sum += s[hi]; cnt++; } hi++; }
        while (F[i].t - F[lo].t > 3 * T) { if (!isNaN(s[lo])) { sum -= s[lo]; cnt--; } lo++; }
        out[i] = isNaN(s[i]) || !cnt ? NaN : s[i] - sum / cnt;
      }
      return out;
    }
    dft(d) { const F = this.frames; let re = 0, im = 0, n = 0; for (let i = 0; i < d.length; i++) { if (isNaN(d[i])) continue; const a = OMEGA * F[i].t; re += d[i] * Math.cos(a); im -= d[i] * Math.sin(a); n++; } return n ? [re / n, im / n] : [0, 0]; }
    analyze() {
      const st = this.status, w = this.w, h = this.h, step = 3; this.stats.analyses++; this.nAnalyze++;
      // 1) pilot map on a coarse grid: Hann-windowed DFT at the pilot frequency over the last ~1.3 s, half resolution
      const pts = this.pilotMap();
      let mmax = 0; for (const p of pts) mmax = Math.max(mmax, p.m);
      st.quality = mmax;
      if (mmax < 0.25) return this.lost();
      // 2) four outermost strong points, refined with the pilots' shared phase
      let cand = pts.filter(p => p.m > 0.45 * mmax);
      // corners by geometry, not by image diagonals (those tie when the phone is turned ~45 degrees):
      // farthest point A, farthest from A = C, then the farthest on each side of line AC = B and D
      const pick = arr => {
        if (arr.length < 4) return [arr[0], arr[0], arr[0], arr[0]];
        let mx = 0, my = 0; for (const p of arr) { mx += p.x; my += p.y; } mx /= arr.length; my /= arr.length;
        const far = (from, f) => { let best = null, bd = -Infinity; for (const p of arr) { const d = f(p); if (d > bd) { bd = d; best = p; } } return best; };
        const A = far(null, p => (p.x - mx) ** 2 + (p.y - my) ** 2), Cc = far(null, p => (p.x - A.x) ** 2 + (p.y - A.y) ** 2);
        const side = p => (Cc.x - A.x) * (p.y - A.y) - (Cc.y - A.y) * (p.x - A.x);
        let B = far(null, side), D = far(null, p => -side(p));
        let q = [A, B, Cc, D];
        // clockwise on screen (y down), starting from the top-left-most corner, like before
        const area = q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + (p.x * n.y - n.x * p.y); }, 0);
        if (area < 0) q = [A, D, Cc, B];
        let k = 0; for (let i = 1; i < 4; i++) if (q[i].x + q[i].y < q[k].x + q[k].y) k = i;
        return [0, 1, 2, 3].map(i => q[(i + k) % 4]);
      };
      let corners = pick(cand), smax = 0;
      for (let iter = 0; iter < 2; iter++) {
        let zr = 0, zi = 0; for (const c of corners) { zr += c.re; zi += c.im; }
        const ph = Math.atan2(zi, zr), cr = Math.cos(ph), ci = Math.sin(ph);
        smax = 0; for (const p of pts) { p.s = p.re * cr + p.im * ci; smax = Math.max(smax, p.s); }
        cand = pts.filter(p => p.s > 0.45 * smax);
        corners = pick(cand);
      }
      // pilots must agree in phase and be similarly strong (noise does neither)
      let zr = 0, zi = 0, zm = 0, cmin = Infinity, cmax = 0;
      for (const c of corners) { zr += c.re; zi += c.im; zm += c.m; cmin = Math.min(cmin, c.m); cmax = Math.max(cmax, c.m); }
      if (Math.hypot(zr, zi) / zm < 0.8 || cmin < cmax / 4) return this.lost();
      const diag = Math.hypot(corners[2].x - corners[0].x, corners[2].y - corners[0].y);
      const cell = Math.max(4, diag / 12);
      const ctr = corners.map(c => { let sx = 0, sy = 0, sw = 0; for (const p of cand) { if (Math.hypot(p.x - c.x, p.y - c.y) < cell * 1.2) { sx += p.x * p.s; sy += p.y * p.s; sw += p.s; } } return [sx / sw, sy / sw]; });
      if (!this.plausible(ctr)) return this.lost();
      // 3) stability: show a lock only after two analyses agree
      const tr = this.track;
      const size = Math.hypot(ctr[2][0] - ctr[0][0], ctr[2][1] - ctr[0][1]) + Math.hypot(ctr[3][0] - ctr[1][0], ctr[3][1] - ctr[1][1]);
      const same = tr && Math.max(...ctr.map((p, i) => Math.hypot(p[0] - tr.ctr[i][0], p[1] - tr.ctr[i][1]))) < 0.14 * size;
      const tNow = this.frames[this.frames.length - 1].t;
      this.track = { ctr, hits: same ? tr.hits + 1 : 1 };
      if (this.track.hits >= this.needHits && this.lockStart == null) this.lockStart = tNow;
      // watchdog: a real beam decodes within ~2 cycles of locking. If it hasn't, old frames are poisoning the
      // buffer (a hiccup on the laptop, a jump of the hand) or the lock is wrong: keep only recent frames and relock
      if (this.lockStart != null && tNow - this.lockStart > this.stuckMs) {
        this.stats.unstuck = (this.stats.unstuck || 0) + 1;
        const keep = tNow - 250; this.frames = this.frames.filter(f => f.t >= keep); return this.lost();
      }
      if (this.track.hits < this.needHits) { if (!st.quad) st.stage = 'search'; return; }
      // decoding starts now; the UI is shown the quad only once the lock has held a little longer
      if (this.track.hits >= this.showHits) { st.quad = ctr.map(p => p.slice()); st.stage = st.stage === 'read' ? 'read' : 'lock'; }
      if (this.stats.lockAt === null) this.stats.lockAt = this.frames[this.frames.length - 1].t;
      // 4) the grid can sit on the quad in 4 rotations (phone held sideways or upside down): try them all
      const orients = [];
      for (let r = 0; r < 2; r++) {
        const order = [0, 1, 2, 3].map(i => ctr[(i + r) % 4]);
        const ev = this.evaluate(order); if (!ev) continue;
        for (const flip of [false, true]) {
          const perm = c => { if (!flip) return c; const row = Math.floor(c / COLS), col = c % COLS; return (ROWS - 1 - row) * COLS + (COLS - 1 - col); };
          const vals = ev.vals.map(v => { const o = new Float32Array(NCELL); for (let c = 0; c < NCELL; c++) o[c] = v[perm(c)]; return o; });
          const raw = new Float32Array(NCELL); for (let c = 0; c < NCELL; c++) raw[c] = ev.raw[perm(c)];
          const centers = ev.centers.map((_, c) => ev.centers[perm(c)]);
          const sideTop = Math.hypot(order[1][0] - order[0][0], order[1][1] - order[0][1]), sideLeft = Math.hypot(order[3][0] - order[0][0], order[3][1] - order[0][1]);
          orients.push({ vals, raw, centers, ev, pref: sideTop >= sideLeft ? 1 : 0 });
        }
      }
      if (!orients.length) return;
      orients.sort((a, b) => b.pref - a.pref);
      if (st.quad) { st.cells = orients[0].centers; st.stage = 'read'; }
      const K = orients[0].vals.length;
      // offline (long) frames are rare and costly to search: try one long length every 2nd analysis, in rotation
      const Ls = [4, 8].concat(this.nAnalyze % 2 === 0 ? [C.LONG_LS[(this.nAnalyze / 2) % C.LONG_LS.length]] : []);
      for (const L of Ls) {
        if (K < L) continue;
        for (const o of orients) {
          const res = this.tryDecode(o, L);
          if (res) return this.found(res.out, o.ev.base + (o.ev.kMin + res.k0) * T);
        }
      }
      st.progress = Math.min(0.92, 0.25 + 0.7 * K / 6);
    }
    // soft-combine the last few cycles at every cyclic shift, then RS + CRC
    tryDecode(o, L) {
      const { vals, raw } = o, K = vals.length; if (K < L) return null; const nc = C.isCode(L) ? Math.min(3, Math.floor(K / L)) : 1, start = K - nc * L;
      const med = Array.from(DATA.map(c => raw[c])).sort((a, b) => a - b)[ND >> 1];
      const dead = []; for (let j = 0; j < ND; j++) { const r = raw[DATA[j]]; if (r < 0.3 * med || r > 2.2 * med) dead.push(j); }
      const nsym = C.nsymFor(L), cap = nsym - (L <= 4 ? 4 : 6);
      for (let p = 0; p < 2 * L; p++) {
        // symbol k sits at position (k - start + p) % 2L of a double cycle whose second half is inverted
        const soft = []; for (let i = 0; i < L; i++) soft.push(new Float32Array(ND));
        for (let k = start; k < K; k++) { const pos = (k - start + p) % (2 * L), ci = pos % L, sg = pos < L ? 1 : -1, v = vals[k]; for (let j = 0; j < ND; j++) soft[ci][j] += sg * v[DATA[j]]; }
        const cw = C.hardBytes(soft, L);
        const rel = []; for (let j = 0; j < ND; j++) { let a = 0; for (let i = 0; i < L; i++) a += Math.abs(soft[i][j]); rel.push(a); }
        const weak = [...Array(ND).keys()].filter(j => !dead.includes(j)).sort((a, b) => rel[a] - rel[b]);
        const sets = [[], dead, dead.concat(weak.slice(0, 3))];
        const tried = new Set();
        for (const slots of sets) {
          const er = [...new Set(slots.flatMap(j => C.bytesOfSlot(j, L)))];
          if (er.length > cap || tried.has(er.join())) continue; tried.add(er.join());
          this.stats.attempts++;
          try { const out = C.parseCodeword(cw, L, er); return { out, k0: start - (p % L) }; } catch (e) { /* next */ }
        }
      }
      return null;
    }
    pilotMap() {
      const F = this.frames, L = F[F.length - 1], w2 = this.w >> 1, h2 = this.h >> 1, st2 = 2;
      let i0 = F.length - 1; while (i0 > 0 && L.t - F[i0 - 1].t < Math.max(1300, 16 * T)) i0--;
      const xs = [], ys = []; for (let y = 1; y < h2 - 1; y += st2) for (let x = 1; x < w2 - 1; x += st2) { xs.push(x); ys.push(y); }
      const P = xs.length, re = new Float64Array(P), im = new Float64Array(P), dc = new Float64Array(P), cnt = new Float64Array(P);
      const n = F.length - i0, tA = F[i0].t, span = Math.max(1, L.t - tA);
      let sc = 0, ss = 0, sh = 0;
      for (let i = i0; i < F.length; i++) {
        const f = F[i], hw = 0.5 - 0.5 * Math.cos(2 * Math.PI * (f.t - tA) / span), a = OMEGA * f.t, wc = hw * Math.cos(a), ws = hw * Math.sin(a);
        sc += wc; ss += ws; sh += hw;
        const ddx = (f.ox - L.ox) / 2, ddy = (f.oy - L.oy) / 2, dx = Math.floor(ddx), dy = Math.floor(ddy), fx = ddx - dx, fy = ddy - dy, q2 = f.q2;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        for (let p = 0; p < P; p++) {
          const x = xs[p] + dx, y = ys[p] + dy; if (x < 0 || y < 0 || x >= w2 - 1 || y >= h2 - 1) continue;
          const j = y * w2 + x, v = q2[j] * w00 + q2[j + 1] * w10 + q2[j + w2] * w01 + q2[j + w2 + 1] * w11;
          re[p] += v * wc; im[p] -= v * ws; dc[p] += v * hw; cnt[p] += hw;
        }
      }
      const pts = new Array(P);
      for (let p = 0; p < P; p++) {
        const m0 = cnt[p] > 0 ? dc[p] / cnt[p] : 0, norm = sh || 1;
        const r = (re[p] - m0 * sc) / norm, ii = (im[p] + m0 * ss) / norm;
        pts[p] = { x: 2 * xs[p] + 0.5, y: 2 * ys[p] + 0.5, re: r, im: ii, m: Math.hypot(r, ii) };
      }
      return pts;
    }
    plausible(q) { // convex, not tiny, no squashed corners
      const w = this.w, h = this.h; let sign = 0;
      for (let i = 0; i < 4; i++) {
        const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
        const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if (sign && Math.sign(cr) !== sign) return false; sign = Math.sign(cr) || sign;
        const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
        const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) + 1e-9);
        if (cos > 0.8 || cos < -0.8) return false; // corner angle between ~37 and ~143 degrees
      }
      const area = Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1]; }, 0) / 2);
      return area > w * h * 0.05;
    }
    // per-cell symbol values for one corner ordering (TL, TR, BR, BL of the 8x5 grid)
    evaluate(order) {
      const w = this.w, h = this.h;
      const H = homography([[0.5, 0.5], [COLS - 0.5, 0.5], [COLS - 0.5, ROWS - 0.5], [0.5, ROWS - 0.5]], order);
      const centers = []; for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) centers.push(hApply(H, c + 0.5, r + 0.5));
      const pr = Math.max(0, Math.min(2, Math.round(Math.hypot(centers[1][0] - centers[0][0], centers[1][1] - centers[0][1]) / 6)));
      const ser = centers.map(([x, y]) => this.series(x, y, pr));
      const tp = PILOTS.map(c => { const [re, im] = this.dft(ser[c]); const t0 = (-Math.atan2(im, re) - Math.PI / 2) / OMEGA; return { y: centers[c][1], t0 }; });
      for (const p of tp) { while (p.t0 - tp[0].t0 > T) p.t0 -= 2 * T; while (p.t0 - tp[0].t0 < -T) p.t0 += 2 * T; }
      const my = tp.reduce((a, p) => a + p.y, 0) / 4, mt = tp.reduce((a, p) => a + p.t0, 0) / 4;
      let sxy = 0, sxx = 0; for (const p of tp) { sxy += (p.y - my) * (p.t0 - mt); sxx += (p.y - my) ** 2; }
      let slope = sxx > 1 ? sxy / sxx : 0; slope = Math.max(-0.6, Math.min(0.6, slope));
      const t0At = y => mt + slope * (y - my);
      const F = this.frames, tA = F[0].t, tB = F[F.length - 1].t;
      const base = t0At(h / 2); const kMin = Math.ceil((tA - base) / T) + 1, kMax = Math.floor((tB - base) / T) - 1;
      const K = kMax - kMin + 1; if (K < 4) return null;
      const vals = [], snrs = []; const rms = new Float32Array(NCELL);
      for (let k = 0; k < K; k++) vals.push(new Float32Array(NCELL));
      for (let c = 0; c < NCELL; c++) {
        const t0 = t0At(centers[c][1]), d = ser[c]; let fi = 0;
        let bs = 0, rs = 0;
        for (let k = 0; k < K; k++) {
          const tc = t0 + T / 2 + (kMin + k) * T; let s = 0, wsum = 0;
          while (fi < F.length && F[fi].t < tc - 0.45 * T) fi++;
          for (let i = fi; i < F.length && F[i].t <= tc + 0.45 * T; i++) { if (isNaN(d[i])) continue; const wt = 1 - Math.abs(F[i].t - tc) / (0.5 * T); s += d[i] * wt; wsum += wt; }
          const mu = wsum ? s / wsum : 0; vals[k][c] = mu;
          // spread inside the symbol's flat middle: small for real symbols, large for motion/noise
          for (let i = fi; i < F.length && F[i].t <= tc + 0.3 * T; i++) { if (isNaN(d[i]) || F[i].t < tc - 0.3 * T) continue; rs += (d[i] - mu) ** 2; bs += mu * mu; }
        }
        snrs.push(bs / (rs + 1e-6));
        let a = 0; for (let k = 0; k < K; k++) a += vals[k][c] ** 2; rms[c] = Math.sqrt(a / K) + 1e-6;
      }
      const raw = rms.slice();
      for (let k = 0; k < K; k++) for (let c = 0; c < NCELL; c++) vals[k][c] /= rms[c];
      snrs.sort((a, b) => a - b);
      // real data cells carry independent scrambled bits; motion and video move neighbours together
      let nc = 0, nn = 0;
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS - 1; c++) {
        const a = r * COLS + c, b = a + 1; if (PILOTS.includes(a) || PILOTS.includes(b)) continue;
        let sab = 0; for (let k = 0; k < K; k++) sab += vals[k][a] * vals[k][b]; nc += sab / K; nn++;
      }
      return { vals, raw, centers, base, kMin, snr: snrs[snrs.length >> 1], ncorr: nc / nn };
    }
    found(res, syncT) {
      const st = this.status; st.stage = 'done'; st.progress = 1;
      if (res.kind === 'yt' && res.playing) { const lastT = this.frames[this.frames.length - 1].t; res.tNow = res.t + (lastT - syncT) / 1000; } else if (res.kind === 'yt') res.tNow = res.t;
      this.stats.doneAt = this.frames[this.frames.length - 1].t;
      st.result = res; return st;
    }
    lost() { this.track = null; this.lockStart = null; this.status.stage = 'search'; this.status.quad = null; this.status.progress = 0; this.status.cells = null; return this.status; }
  }
  // Scanner = the full-view decoder plus a 2x "zoom" decoder on the centre of the camera image.
  // A far-away screen is too small for the full view; when nothing has locked after ~0.6 s the
  // caller starts sending the centre crop too (pass zoom = null otherwise). First result wins.
  class Scanner {
    constructor(w, h) { this.full = new Decoder(w, h); this.zoom = new Decoder(w, h); this.reset(); }
    reset() { this.full.reset(); this.zoom.reset(); this.t0 = null; this.zoomOn = false; this.status = this.full.status; }
    get stats() { return Object.assign({}, this.full.stats, { zoom: this.zoomOn, zoomLock: this.zoom.stats.lockAt }); }
    push(full, zoom, t) {
      if (this.t0 === null) this.t0 = t;
      const st = this.full.push(full, t);
      const want = this.full.lockStart == null && t - this.t0 > this.zoomAfter;
      if (want && !this.zoomOn) { this.zoomOn = true; this.zoom.reset(); }
      if (!want && this.zoomOn) { this.zoomOn = false; this.zoom.reset(); }
      let res = st.result;
      if (this.zoomOn && zoom) { const sz = this.zoom.push(zoom, t); if (sz.result && !res) res = sz.result; }
      this.status = Object.assign({}, st, { result: res, wantZoom: want });
      return this.status;
    }
  }
  Scanner.prototype.zoomAfter = 380;
  const api = { Decoder, Scanner, homography, hApply };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BlinkDecoder = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
