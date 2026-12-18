/* Blink codec v2: shared by the Chrome extension (sender) and the phone app (receiver).
   Screen is split into a COLS x ROWS grid. 4 corner cells are pilots (toggle every symbol),
   the other 36 cells carry one bit per symbol. A cycle is L symbols (L = 4, 8, 12 ...), with no
   sync symbol: the receiver tries every cyclic shift and Reed-Solomon + CRC pick the right one.
   Odd cycles are inverted (period 2L), so no data cell is ever constant.
   Bytes are laid out in blocks of 4 symbols: byte j uses data cells 2*(j%18) and 2*(j%18)+1 of
   block floor(j/18), 4 bits each. L = 4 or 8 carries a 48-bit relay code; L >= 12 a full payload. */
(function (root) {
  const COLS = 8, ROWS = 5, NCELL = COLS * ROWS;
  const PILOTS = [0, COLS - 1, NCELL - 1, NCELL - COLS]; // TL, TR, BR, BL
  const DATA = [];
  for (let i = 0; i < NCELL; i++) if (!PILOTS.includes(i)) DATA.push(i);
  const ND = DATA.length; // 36
  let SYM_MS = 67;        // symbol duration (overridable for experiments via setTiming)
  let TR_MS = 22;         // raised-cosine transition at the start of each symbol
  function setTiming(sym) { SYM_MS = sym; TR_MS = Math.round(sym / 3); api.SYM_MS = SYM_MS; api.TR_MS = TR_MS; }

  function hash32(x) {
    x = (x ^ 61) ^ (x >>> 16); x = (x + (x << 3)) | 0; x ^= x >>> 4;
    x = Math.imul(x, 0x27d4eb2d); x ^= x >>> 15; return x >>> 0;
  }
  const pn = i => hash32(i * 2654435761 + 12345) & 1;
  // ---------- GF(256) Reed-Solomon (with erasures) ----------
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (() => { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
  const gmul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];
  const gdiv = (a, b) => { if (b === 0) throw new Error('div0'); return a === 0 ? 0 : EXP[(LOG[a] + 255 - LOG[b]) % 255]; };
  const gpow = (a, p) => EXP[((LOG[a] * p) % 255 + 255) % 255];
  const ginv = a => EXP[255 - LOG[a]];
  const pscale = (p, x) => p.map(c => gmul(c, x));
  const padd = (p, q) => { const r = new Array(Math.max(p.length, q.length)).fill(0); for (let i = 0; i < p.length; i++) r[i + r.length - p.length] = p[i]; for (let i = 0; i < q.length; i++) r[i + r.length - q.length] ^= q[i]; return r; };
  const pmul = (p, q) => { const r = new Array(p.length + q.length - 1).fill(0); for (let j = 0; j < q.length; j++) for (let i = 0; i < p.length; i++) r[i + j] ^= gmul(p[i], q[j]); return r; };
  const peval = (p, x) => { let y = p[0]; for (let i = 1; i < p.length; i++) y = gmul(y, x) ^ p[i]; return y; };
  function genPoly(nsym) { let g = [1]; for (let i = 0; i < nsym; i++) g = pmul(g, [1, gpow(2, i)]); return g; }
  function rsEncode(msg, nsym) {
    const gen = genPoly(nsym), out = msg.concat(new Array(nsym).fill(0));
    for (let i = 0; i < msg.length; i++) { const c = out[i]; if (c) for (let j = 1; j < gen.length; j++) out[i + j] ^= gmul(gen[j], c); }
    return msg.concat(out.slice(msg.length));
  }
  function syndromes(msg, nsym) { const s = [0]; for (let i = 0; i < nsym; i++) s.push(peval(msg, gpow(2, i))); return s; }
  function errataLocator(pos) { let e = [1]; for (const p of pos) e = pmul(e, padd([1], [gpow(2, p), 0])); return e; }
  function errorEvaluator(synd, loc, nsym) { const r = pmul(synd, loc); return r.slice(r.length - (nsym + 1)); }
  function correctErrata(msg, synd, errPos) {
    const coefPos = errPos.map(p => msg.length - 1 - p);
    const loc = errataLocator(coefPos);
    const ev = errorEvaluator(synd.slice().reverse(), loc, loc.length - 1).reverse();
    const Xs = coefPos.map(p => gpow(2, p));
    const E = new Array(msg.length).fill(0);
    for (let i = 0; i < Xs.length; i++) {
      const Xi_inv = ginv(Xs[i]);
      let prime = 1;
      for (let j = 0; j < Xs.length; j++) if (j !== i) prime = gmul(prime, 1 ^ gmul(Xi_inv, Xs[j]));
      let y = peval(ev.slice().reverse(), Xi_inv); y = gmul(Xs[i], y);
      if (prime === 0) throw new Error('forney');
      E[errPos[i]] = gdiv(y, prime);
    }
    return msg.map((v, i) => v ^ E[i]);
  }
  function findErrorLocator(synd, nsym, eraseCount) {
    let errLoc = [1], oldLoc = [1];
    const syndShift = synd.length > nsym ? synd.length - nsym : 0;
    for (let i = 0; i < nsym - eraseCount; i++) {
      const K = i + syndShift;
      let delta = synd[K];
      for (let j = 1; j < errLoc.length; j++) delta ^= gmul(errLoc[errLoc.length - 1 - j], synd[K - j]);
      oldLoc = oldLoc.concat([0]);
      if (delta !== 0) {
        if (oldLoc.length > errLoc.length) { const n = pscale(oldLoc, delta); oldLoc = pscale(errLoc, ginv(delta)); errLoc = n; }
        errLoc = padd(errLoc, pscale(oldLoc, delta));
      }
    }
    while (errLoc.length && errLoc[0] === 0) errLoc.shift();
    const errs = errLoc.length - 1;
    if (errs * 2 + eraseCount > nsym) throw new Error('too many errors');
    return errLoc;
  }
  function findErrors(errLoc, nmess) {
    const errs = errLoc.length - 1, pos = [];
    for (let i = 0; i < nmess; i++) if (peval(errLoc, gpow(2, i)) === 0) pos.push(nmess - 1 - i);
    if (pos.length !== errs) throw new Error('could not locate errors');
    return pos;
  }
  function forneySyndromes(synd, pos, nmess) {
    const erasePos = pos.map(p => nmess - 1 - p); const fs = synd.slice(1);
    for (const p of erasePos) { const x = gpow(2, p); for (let j = 0; j < fs.length - 1; j++) fs[j] = gmul(fs[j], x) ^ fs[j + 1]; }
    return fs;
  }
  function rsDecode(msgIn, nsym, erasePos) {
    erasePos = erasePos || [];
    if (msgIn.length > 255) throw new Error('too long');
    let msg = msgIn.slice();
    for (const p of erasePos) msg[p] = 0;
    if (erasePos.length > nsym) throw new Error('too many erasures');
    let synd = syndromes(msg, nsym);
    if (Math.max(...synd) === 0) return msg.slice(0, msg.length - nsym);
    const fsynd = forneySyndromes(synd, erasePos, msg.length);
    const errLoc = findErrorLocator(fsynd, nsym, erasePos.length);
    const errPos = findErrors(errLoc.slice().reverse(), msg.length);
    msg = correctErrata(msg, synd, erasePos.concat(errPos));
    synd = syndromes(msg, nsym);
    if (Math.max(...synd) > 0) throw new Error('could not correct');
    return msg.slice(0, msg.length - nsym);
  }

  function crc16(bytes) { let c = 0xffff; for (const b of bytes) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c; }

  // ---------- payload ----------
  // 6-bit URL alphabet; 63 = "next letter is uppercase"
  const ALPH = "abcdefghijklmnopqrstuvwxyz0123456789-._/?=&%#:+~,!;@$*()'[]";
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  class BitW { constructor() { this.b = []; } put(v, n) { for (let i = n - 1; i >= 0; i--) this.b.push((v >>> i) & 1); } bytes() { const out = []; for (let i = 0; i < this.b.length; i += 8) { let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | (this.b[i + j] || 0); out.push(v); } return out; } }
  class BitR { constructor(bytes) { this.bytes = bytes; this.i = 0; } get(n) { let v = 0; for (let k = 0; k < n; k++) { const bi = this.i++; const byte = this.bytes[bi >> 3]; if (byte === undefined) throw new Error('eof'); v = v * 2 + ((byte >> (7 - (bi & 7))) & 1); } return v; } }

  function cleanUrl(u) {
    try {
      const url = new URL(u);
      ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'si', 'ref', 'ref_src', 'feature'].forEach(k => url.searchParams.delete(k));
      return url.toString();
    } catch (e) { return u; }
  }
  function ytInfo(u) {
    try {
      const url = new URL(u); let id = null;
      if (/(^|\.)youtube\.com$/.test(url.hostname)) { if (url.pathname === '/watch') id = url.searchParams.get('v'); else { const m = url.pathname.match(/^\/(shorts|live|embed)\/([\w-]{11})/); if (m) id = m[2]; } }
      else if (url.hostname === 'youtu.be') id = url.pathname.slice(1, 12);
      return id && /^[\w-]{11}$/.test(id) ? id : null;
    } catch (e) { return null; }
  }
  // kind 1 = youtube {id, t (seconds, float), playing}; kind 0 = url
  function packPayload(p) {
    const w = new BitW();
    if (p.kind === 'yt') {
      w.put(1, 2); w.put(p.playing ? 1 : 0, 1); w.put(0, 5);
      for (const ch of p.id) w.put(B64.indexOf(ch), 6);
      w.put(Math.max(0, Math.min((1 << 22) - 1, Math.round(p.t * 10))), 22); // deciseconds
      return w.bytes();
    }
    let s = cleanUrl(p.url), http = 0, www = 0;
    if (s.startsWith('https://')) s = s.slice(8); else if (s.startsWith('http://')) { s = s.slice(7); http = 1; }
    if (s.startsWith('www.')) { s = s.slice(4); www = 1; }
    if (s.endsWith('/')) s = s.slice(0, -1);
    const syms = [];
    for (const ch of s) {
      let i = ALPH.indexOf(ch);
      if (i >= 0) { syms.push(i); continue; }
      const lo = ch.toLowerCase(); i = ALPH.indexOf(lo);
      if (lo !== ch && i >= 0 && i < 26) { syms.push(63, i); continue; }
      for (const b of new TextEncoder().encode(ch)) { syms.push(ALPH.indexOf('%')); const hx = b.toString(16).toUpperCase().padStart(2, '0'); for (const h of hx) { const k = ALPH.indexOf(h.toLowerCase()); if (/[A-F]/.test(h)) syms.push(63, k); else syms.push(k); } }
    }
    w.put(0, 2); w.put(http, 1); w.put(www, 1); w.put(0, 4);
    w.put(syms.length, 8);
    for (const v of syms) w.put(v, 6);
    return w.bytes();
  }
  function unpackPayload(bytes) {
    const r = new BitR(bytes); const kind = r.get(2);
    if (kind === 1) {
      const playing = r.get(1); r.get(5); let id = '';
      for (let i = 0; i < 11; i++) id += B64[r.get(6)];
      const t = r.get(22) / 10;
      return { kind: 'yt', id, t, playing: !!playing };
    }
    const http = r.get(1), www = r.get(1); r.get(4); const n = r.get(8); let s = '', up = false;
    for (let i = 0; i < n; i++) { const v = r.get(6); if (v === 63) { up = true; continue; } const ch = ALPH[v] || ''; s += up ? ch.toUpperCase() : ch; up = false; }
    return { kind: 'url', url: (http ? 'http://' : 'https://') + (www ? 'www.' : '') + s };
  }
  function payloadFor(href, video) {
    const id = ytInfo(href);
    if (id && video) return { kind: 'yt', id, t: video.currentTime || 0, playing: !video.paused };
    return { kind: 'url', url: href };
  }

  // ---------- framing ----------
  const BLOCK = 4, BYTES_PER_BLOCK = ND * BLOCK / 8; // 18
  const CODE_LEN = 6; // 48-bit relay code
  // L = 4 or 8: [code(6), crc16(2)] + parity. L >= 12: [len, payload..., crc16] + pad + parity
  const isCode = L => L <= 8;
  const nBytes = L => BYTES_PER_BLOCK * L / BLOCK;
  const nsymFor = L => isCode(L) ? nBytes(L) - CODE_LEN - 2 : Math.round(nBytes(L) * 0.4);
  const LONG_LS = [12, 16, 20, 24, 28, 32];
  function buildCodeword(p) {
    if (p.kind === 'code') {
      const L = p.L || 4, body = Array.from(p.code); const c = crc16(body); body.push(c >> 8, c & 255);
      return { L, cw: rsEncode(body, nsymFor(L)) };
    }
    const pl = packPayload(p), body = [pl.length].concat(pl); const c = crc16(body); body.push(c >> 8, c & 255);
    for (const L of LONG_LS) { const k = nBytes(L) - nsymFor(L); if (k >= body.length) { while (body.length < k) body.push(0); return { L, cw: rsEncode(body, nsymFor(L)) }; } }
    throw new Error('payload too long');
  }
  function parseCodeword(cw, L, erasures) {
    const body = rsDecode(cw, nsymFor(L), erasures);
    if (isCode(L)) {
      const code = body.slice(0, CODE_LEN), c = (body[CODE_LEN] << 8) | body[CODE_LEN + 1];
      if (crc16(code) !== c) throw new Error('crc');
      return { kind: 'code', code: hexOf(code) };
    }
    const len = body[0]; if (len + 3 > body.length) throw new Error('bad len');
    const pl = body.slice(1, 1 + len), c = (body[1 + len] << 8) | body[2 + len];
    if (crc16([len].concat(pl)) !== c) throw new Error('crc');
    return unpackPayload(pl);
  }
  const hexOf = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  // slot of bit b (0..7, MSB first) of byte j: [symbol index in cycle, data slot]
  function slotOf(j, b) { const blk = Math.floor(j / BYTES_PER_BLOCK), jj = j % BYTES_PER_BLOCK; return [blk * BLOCK + (b & 3), 2 * jj + (b >> 2)]; }
  // bytes that use data slot `slot` (for erasures)
  function bytesOfSlot(slot, L) { const out = []; for (let blk = 0; blk < L / BLOCK; blk++) out.push(blk * BYTES_PER_BLOCK + (slot >> 1)); return out; }
  // cycle symbols: array of Int8Array(ND), values +1/-1
  function buildCycle(p) {
    const { L, cw } = buildCodeword(p);
    const syms = []; for (let k = 0; k < L; k++) syms.push(new Int8Array(ND));
    for (let j = 0; j < cw.length; j++) for (let b = 0; b < 8; b++) {
      const [k, slot] = slotOf(j, b), bit = (cw[j] >> (7 - b)) & 1;
      syms[k][slot] = (bit ^ pn(k * ND + slot)) ? 1 : -1;
    }
    return { L, syms };
  }
  // soft[k][slot] (cycle-aligned, k = 0..L-1) -> codeword bytes
  function hardBytes(soft, L) {
    const cw = new Array(nBytes(L)).fill(0);
    for (let j = 0; j < cw.length; j++) { let v = 0; for (let b = 0; b < 8; b++) { const [k, slot] = slotOf(j, b); v = (v << 1) | ((soft[k][slot] > 0 ? 1 : 0) ^ pn(k * ND + slot)); } cw[j] = v; }
    return cw;
  }
  function randomCode() { const b = new Uint8Array(CODE_LEN); (globalThis.crypto || require('crypto').webcrypto).getRandomValues(b); return b; }

  // ---------- transmitter: level of every cell at time t ----------
  class Transmitter {
    constructor(getPayload) { this.getPayload = getPayload; this.t0 = null; this.cycle = null; this.cycleStart = 0; this.dead = new Uint8Array(NCELL); this.prev = new Float32Array(NCELL); this.cur = new Float32Array(NCELL); this.lastK = -1; this.payloadInfo = null; }
    deadCount() { let n = 0; for (const c of DATA) n += this.dead[c]; return n; }
    symbolValues(k) {
      const out = new Float32Array(NCELL);
      if (!this.cycle || k >= this.cycleStart + this.cycle.syms.length) {
        const p = Object.assign({}, this.getPayload()); this.payloadInfo = p;
        if (p.kind === 'code' && !p.L) p.L = this.deadCount() > 8 ? 8 : 4;
        this.cycle = buildCycle(p); this.cycleStart = k; this.cycleNo = (this.cycleNo || 0) + 1;
      }
      const s = this.cycle.syms[k - this.cycleStart];
      const pil = (k % 2 === 0) ? 1 : -1;
      for (const c of PILOTS) out[c] = pil;
      // every other cycle is sent inverted: a cell whose bits are all equal would otherwise never change, and an
      // unchanging cell is invisible (the receiver only sees changes, the page underneath sets the baseline)
      const pol = this.cycleNo % 2 ? 1 : -1;
      for (let j = 0; j < ND; j++) { const c = DATA[j]; out[c] = this.dead[c] ? 0 : pol * s[j]; }
      return out;
    }
    levels(tMs) {
      if (this.t0 === null) this.t0 = tMs;
      const dt = tMs - this.t0, k = Math.floor(dt / SYM_MS), f = dt - k * SYM_MS;
      while (this.lastK < k) { this.lastK++; this.prev = this.lastK === 0 ? new Float32Array(NCELL) : this.cur; this.cur = this.symbolValues(this.lastK); }
      if (f >= TR_MS) return this.cur;
      const a = 0.5 - 0.5 * Math.cos(Math.PI * f / TR_MS), out = new Float32Array(NCELL);
      for (let i = 0; i < NCELL; i++) out[i] = this.prev[i] + (this.cur[i] - this.prev[i]) * a;
      return out;
    }
  }

  const api = { COLS, ROWS, NCELL, PILOTS, DATA, ND, SYM_MS, TR_MS, setTiming, pn, rsEncode, rsDecode, crc16, packPayload, unpackPayload, payloadFor, ytInfo, cleanUrl, buildCodeword, parseCodeword, buildCycle, hardBytes, bytesOfSlot, slotOf, nsymFor, nBytes, isCode, LONG_LS, CODE_LEN, randomCode, hexOf, Transmitter };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BlinkCodec = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
