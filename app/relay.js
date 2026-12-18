/* Blink relay: the light carries only a 48-bit code; the page details travel through a public
   ntfy.sh topic, end-to-end encrypted with a key derived from that code.
   topic = "blk" + first 24 hex of SHA-256("blink-topic:" + code)
   key   = SHA-256("blink-key:" + code) as AES-GCM 256, 12-byte random IV
   Anyone watching ntfy sees only the topic and ciphertext; reading it needs the code from the screen.
   Authenticity: someone who can see the screen can also read the code, so encryption alone would let them post a
   fake page to the topic. Each beam therefore has its own ECDSA P-256 key: every message carries the public key
   and a signature. The laptop publishes before the code ever appears on screen, so the first message's key is
   the laptop's; the phone trusts only messages signed by that key (trust on first use per beam). */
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
  // every network call has a deadline: a frozen relay must fail fast, never hang the beam or the phone
  async function timed(f, url, opt, ms) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
    try { return await f(url, Object.assign({}, opt, { signal: ac.signal })); } finally { clearTimeout(t); }
  }
  // ---- signing (one key pair per beam) ----
  const EC = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };
  async function newSigner() {
    const kp = await cryptoObj.subtle.generateKey(EC, true, ['sign', 'verify']);
    return { priv: kp.privateKey, pub: await cryptoObj.subtle.exportKey('jwk', kp.publicKey) };
  }
  async function exportSigner(sg) { return { priv: await cryptoObj.subtle.exportKey('jwk', sg.priv), pub: sg.pub }; }
  async function importSigner(j) { return { priv: await cryptoObj.subtle.importKey('jwk', j.priv, EC, true, ['sign']), pub: j.pub }; }
  const keyId = k => k && k.x + '.' + k.y;
  async function signed(obj, sg) {
    const body = JSON.stringify(obj), sig = new Uint8Array(await cryptoObj.subtle.sign(SIG, sg.priv, enc.encode(body)));
    return { b: body, k: { kty: 'EC', crv: 'P-256', x: sg.pub.x, y: sg.pub.y }, s: b64(sig) };
  }
  async function verify(env) {
    try {
      const pk = await cryptoObj.subtle.importKey('jwk', env.k, EC, false, ['verify']);
      return await cryptoObj.subtle.verify(SIG, pk, unb64(env.s), enc.encode(env.b)) ? JSON.parse(env.b) : null;
    } catch (e) { return null; }
  }
  async function publish(code, obj, fetchFn, ms, signer) {
    const f = fetchFn || fetch, body = await seal(code, signer ? await signed(obj, signer) : obj);
    const r = await timed(f, BASE + await topicFor(code), { method: 'POST', body, headers: { 'Cache': 'yes', 'Firebase': 'no' } }, ms || 4000);
    if (!r.ok) throw new Error('relay ' + r.status);
    return true;
  }
  // messages oldest first -> newest message from the beam's owner (the key of the first signed message).
  // Unsigned messages (older extensions) count only when nothing on the topic is signed.
  function decodeLines(code, lines) {
    return (async () => {
      let owner = null, best = null, unsigned = null;
      for (const line of lines) {
        let m; try { m = JSON.parse(line); } catch (e) { continue; }
        if (m.event !== 'message' || !m.message) continue;
        let o; try { o = await open(code, m.message); } catch (e) { continue; }
        if (o && o.b && o.k && o.s) {
          const d = await verify(o); if (!d) continue;
          if (!owner) owner = keyId(o.k);
          if (keyId(o.k) === owner) best = d;
        } else unsigned = o;
      }
      return owner ? best : unsigned;
    })();
  }
  // newest message for this code, or null if none yet (one quick request)
  async function fetchLatest(code, fetchFn, ms) {
    const f = fetchFn || fetch;
    const r = await timed(f, BASE + await topicFor(code) + '/json?poll=1&since=all', { cache: 'no-store' }, ms || 3500);
    if (!r.ok) throw new Error('relay ' + r.status);
    return decodeLines(code, (await r.text()).split('\n').filter(Boolean));
  }
  // returns at once if the laptop already published (one request), otherwise keeps one streaming request open
  // until the laptop publishes or the deadline passes (null)
  async function waitFor(code, fetchFn, ms) {
    const f = fetchFn || fetch, t0 = Date.now(), limit = ms || 5000;
    const now = await fetchLatest(code, f, Math.min(3500, limit)); if (now) return now;
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), Math.max(300, limit - (Date.now() - t0)));
    try {
      const r = await f(BASE + await topicFor(code) + '/json?since=all', { cache: 'no-store', signal: ac.signal });
      if (!r.ok) throw new Error('relay ' + r.status);
      const rd = r.body.getReader(), td = new TextDecoder(); let buf = '', all = [];
      for (;;) {
        const { value, done } = await rd.read(); if (done) return null;
        buf += td.decode(value, { stream: true }); const lines = buf.split('\n'); buf = lines.pop();
        all = all.concat(lines.filter(Boolean)); const d = await decodeLines(code, all); if (d) { ac.abort(); return d; }
      }
    } catch (e) { if (ac.signal.aborted) return null; throw e; } finally { clearTimeout(t); }
  }
  const api = { topicFor, seal, open, publish, fetchLatest, waitFor, newSigner, exportSigner, importSigner, BASE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BlinkRelay = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
