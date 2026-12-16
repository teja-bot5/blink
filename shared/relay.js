/* Blink relay: the light carries only a 48-bit code; the page details travel through a public
   ntfy.sh topic, end-to-end encrypted with a key derived from that code.
   topic = "blk" + first 24 hex of SHA-256("blink-topic:" + code)
   key   = SHA-256("blink-key:" + code) as AES-GCM 256, 12-byte random IV
   Anyone watching ntfy sees only the topic and ciphertext; reading it needs the code from the screen. */
(function (root) {
  const BASE = 'https://ntfy.sh/';
  const cryptoObj = root.crypto || (typeof require !== 'undefined' ? require('crypto').webcrypto : null);
  const enc = new TextEncoder(), dec = new TextDecoder();
  const sha = async s => new Uint8Array(await cryptoObj.subtle.digest('SHA-256', enc.encode(s)));
  const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  const b64 = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function topicFor(code) { return 'blk' + hex(await sha('blink-topic:' + code)).slice(0, 24); }
  async function keyFor(code) { return cryptoObj.subtle.importKey('raw', await sha('blink-key:' + code), 'AES-GCM', false, ['encrypt', 'decrypt']); }
  async function seal(code, obj) {
    const iv = cryptoObj.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await cryptoObj.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(code), enc.encode(JSON.stringify(obj))));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return 'b1.' + b64(out);
  }
  async function open(code, text) {
    if (!text || !text.startsWith('b1.')) throw new Error('not blink');
    const raw = unb64(text.slice(3));
    const pt = await cryptoObj.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await keyFor(code), raw.slice(12));
    return JSON.parse(dec.decode(pt));
  }
  async function publish(code, obj, fetchFn) {
    const f = fetchFn || fetch, body = await seal(code, obj);
    const r = await f(BASE + await topicFor(code), { method: 'POST', body, headers: { 'Cache': 'yes', 'Firebase': 'no' } });
    if (!r.ok) throw new Error('relay ' + r.status);
    return true;
  }
  // newest message for this code, or null if none yet
  async function fetchLatest(code, fetchFn) {
    const f = fetchFn || fetch;
    const r = await f(BASE + await topicFor(code) + '/json?poll=1&since=latest', { cache: 'no-store' });
    if (!r.ok) throw new Error('relay ' + r.status);
    const lines = (await r.text()).split('\n').filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i--) {
      try { const m = JSON.parse(lines[i]); if (m.event === 'message' && m.message) return await open(code, m.message); } catch (e) { /* skip */ }
    }
    return null;
  }
  const api = { topicFor, seal, open, publish, fetchLatest, BASE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BlinkRelay = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
