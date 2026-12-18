// Deeper checks (Phase 2): codec edge cases, code entropy, relay security properties.
// Runs in CI. No network.
const path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), C = require(root + '/shared/codec.js'), R = require(root + '/shared/relay.js');
const results = []; let fails = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(n => { results.push([name, 'PASS', n || '']); console.log('PASS ', name, n || ''); }, e => { fails++; results.push([name, 'FAIL', e.message]); console.log('FAIL ', name, '-', e.message); });

(async () => {
  await ok('U1 50k random codes are all distinct and bits are balanced', () => {
    const seen = new Set(); const ones = new Array(48).fill(0); const N = 50000;
    for (let i = 0; i < N; i++) { const c = C.randomCode(), h = C.hexOf(c); assert(!seen.has(h), 'duplicate code'); seen.add(h); for (let b = 0; b < 48; b++) ones[b] += (c[b >> 3] >> (7 - (b & 7))) & 1; }
    const worst = Math.max(...ones.map(o => Math.abs(o / N - 0.5)));
    assert(worst < 0.01, 'bit bias ' + worst); return `(worst bit bias ${worst.toFixed(4)})`;
  });
  await ok('U2 RS corrects up to its limit and rejects beyond it (no wrong code accepted)', () => {
    let wrong = 0, recovered = 0, trials = 0;
    for (let i = 0; i < 2000; i++) for (const L of [4, 8]) {
      const code = C.randomCode(), { cw } = C.buildCodeword({ kind: 'code', code, L }), ns = C.nsymFor(L);
      const nerr = 1 + ((Math.random() * (ns)) | 0), bad = cw.slice(), pos = new Set();
      while (pos.size < nerr) pos.add((Math.random() * bad.length) | 0);
      for (const p of pos) bad[p] ^= 1 + ((Math.random() * 254) | 0);
      trials++;
      try { const r = C.parseCodeword(bad, L, []); if (r.code === C.hexOf(code)) recovered++; else wrong++; } catch (e) { }
    }
    assert.strictEqual(wrong, 0, wrong + ' wrong codes accepted'); return `(${recovered}/${trials} recovered, 0 wrong)`;
  });
  await ok('U3 random noise never decodes as a code (false-accept rate)', () => {
    let acc = 0; const N = 200000;
    for (let i = 0; i < N; i++) { const L = i % 2 ? 4 : 8, bad = Array.from({ length: C.nBytes(L) }, () => (Math.random() * 256) | 0); try { C.parseCodeword(bad, L, []); acc++; } catch (e) { } }
    assert(acc <= 1, acc + ' noise words accepted'); return `(${acc}/${N} accepted)`;
  });
  await ok('U4 URL cleaning strips trackers, keeps meaningful params', () => {
    assert.strictEqual(C.cleanUrl('https://a.com/p?id=7&utm_source=x&fbclid=1'), 'https://a.com/p?id=7');
    assert.strictEqual(C.ytInfo('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30'), 'dQw4w9WgXcQ');
    assert.strictEqual(C.ytInfo('https://youtu.be/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
    assert.strictEqual(C.ytInfo('https://m.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.strictEqual(C.ytInfo('https://notyoutube.com/watch?v=dQw4w9WgXcQ'), null);
  });
  await ok('U5 offline mode: longest URL that fits in light', () => {
    let n = 10; const mk = k => 'https://example.com/' + 'a'.repeat(k);
    while (n < 400) { try { C.buildCodeword({ kind: 'url', url: mk(n) }); n++; } catch (e) { break; } }
    return `(${mk(n - 1).length} chars fit; longer URLs need the relay)`;
  });
  await ok('S1 relay ciphertext leaks nothing readable (URL, host, title, video id)', async () => {
    const d = { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Secret plans', yt: { id: 'dQw4w9WgXcQ', t: 12 } };
    const s = await R.seal('3a9107c45eb2', d), raw = Buffer.from(s.slice(3), 'base64').toString('latin1');
    for (const w of ['youtube', 'dQw4w9WgXcQ', 'Secret', 'http']) assert(!s.includes(w) && !raw.includes(w), 'leaks ' + w);
  });
  await ok('S2 topic does not reveal the code; two seals of the same data differ (random IV)', async () => {
    const code = '3a9107c45eb2', t = await R.topicFor(code);
    assert(!t.includes(code) && !t.includes(code.slice(0, 6)));
    assert.notStrictEqual(await R.seal(code, { a: 1 }), await R.seal(code, { a: 1 }));
  });
  await ok('S3 tampered ciphertext is rejected (AES-GCM auth)', async () => {
    const s = await R.seal('3a9107c45eb2', { url: 'https://good.com' }); const b = Buffer.from(s.slice(3), 'base64'); b[20] ^= 1;
    await assert.rejects(R.open('3a9107c45eb2', 'b1.' + b.toString('base64')));
  });
  await ok('S4 attacker without the code cannot read: 10k wrong codes all fail', async () => {
    const s = await R.seal('3a9107c45eb2', { url: 'https://good.com' }); let opened = 0;
    for (let i = 0; i < 10000; i++) { try { await R.open(C.hexOf(C.randomCode()), s); opened++; } catch (e) { } }
    assert.strictEqual(opened, 0);
  });
  console.log(fails ? fails + ' failed' : 'all passed');
  require('fs').writeFileSync(path.join(__dirname, 'last-deep.json'), JSON.stringify(results, null, 1));
  process.exit(fails ? 1 : 0);
})();
