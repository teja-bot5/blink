// Relay integration tests against a REAL ntfy server (same software as ntfy.sh), run locally.
// Usage: RELAY=http://127.0.0.1:8090 node tests/relay.int.js   (start the server first, see tests/README)
const path = require('path'), assert = require('assert'), net = require('net'), { spawnSync } = require('child_process');
const root = path.join(__dirname, '..'), C = require(root + '/shared/codec.js'), R = require(root + '/shared/relay.js');
const BASE = process.env.RELAY || 'http://127.0.0.1:8090';
const via = base => (url, o) => fetch(url.replace(R.BASE, base + '/'), o);
const f = via(BASE);
const now = () => performance.now(), pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };
let fails = 0; const out = [];
const ok = (name, fn) => Promise.resolve().then(fn).then(n => { out.push([name, 'PASS', n || '']); console.log('PASS ', name, n || ''); }, e => { fails++; out.push([name, 'FAIL', e.message]); console.log('FAIL ', name, '-', e.message); });
const data = i => ({ v: 2, url: 'https://example.com/page/' + i, title: 'Page ' + i, ts: Date.now() });

(async () => {
  await ok('R1 publish then fetch returns the same details (decrypted)', async () => {
    const code = C.hexOf(C.randomCode()); await R.publish(code, data(1), f);
    const d = await R.fetchLatest(code, f); assert.strictEqual(d.url, 'https://example.com/page/1');
  });
  await ok('R2 fetch before anything is published returns null (phone retries)', async () => {
    assert.strictEqual(await R.fetchLatest(C.hexOf(C.randomCode()), f), null);
  });
  await ok('R3 newest message wins (YouTube seek updates)', async () => {
    const code = C.hexOf(C.randomCode()); for (let i = 0; i < 5; i++) await R.publish(code, data(i), f);
    assert.strictEqual((await R.fetchLatest(code, f)).url, 'https://example.com/page/4');
  });
  await ok('R4 latency: publish and fetch (50 sequential)', async () => {
    const pub = [], get = [];
    for (let i = 0; i < 50; i++) { const code = C.hexOf(C.randomCode()); let t = now(); await R.publish(code, data(i), f); pub.push(now() - t); t = now(); await R.fetchLatest(code, f); get.push(now() - t); }
    return `(publish p50 ${pct(pub, .5).toFixed(1)} ms p95 ${pct(pub, .95).toFixed(1)}; fetch p50 ${pct(get, .5).toFixed(1)} p95 ${pct(get, .95).toFixed(1)} — local server, add your internet RTT)`;
  });
  await ok('R5 200 beams at once (publish + fetch concurrently), every code gets its own page', async () => {
    const codes = Array.from({ length: 200 }, () => C.hexOf(C.randomCode())); const t = now();
    await Promise.all(codes.map((c, i) => R.publish(c, data(i), f)));
    const got = await Promise.all(codes.map(c => R.fetchLatest(c, f)));
    got.forEach((d, i) => assert.strictEqual(d.url, 'https://example.com/page/' + i)); return `(${(now() - t).toFixed(0)} ms total)`;
  });
  await ok('R6 relay down: fetch fails fast with an error (not a hang)', async () => {
    const t = now(); await assert.rejects(R.fetchLatest(C.hexOf(C.randomCode()), via('http://127.0.0.1:9')));
    return `(failed in ${(now() - t).toFixed(0)} ms)`;
  });
  await ok('R7 slow network (+800 ms each way): still works, latency measured', async () => {
    const srv = net.createServer(c => { const u = new URL(BASE); const s = net.connect(+u.port, u.hostname); c.on('data', d => setTimeout(() => s.write(d), 800)); s.on('data', d => setTimeout(() => c.write(d), 800)); c.on('error', () => { }); s.on('error', () => { }); c.on('close', () => s.destroy()); s.on('close', () => c.destroy()); }).listen(0);
    await new Promise(r => srv.on('listening', r)); const slow = via('http://127.0.0.1:' + srv.address().port);
    const code = C.hexOf(C.randomCode()); let t = now(); await R.publish(code, data(7), slow); const p = now() - t; t = now(); const d = await R.fetchLatest(code, slow); const g = now() - t; srv.close();
    assert.strictEqual(d.url, 'https://example.com/page/7'); return `(publish ${p.toFixed(0)} ms, fetch ${g.toFixed(0)} ms)`;
  });
  await ok('R9 hijack: someone who read the code off the screen posts a fake page (signed and unsigned) -> phone still gets the real one', async () => {
    const code = C.hexOf(C.randomCode()), owner = await R.newSigner();
    await R.publish(code, { url: 'https://real.com/page' }, f, 4000, owner);
    await R.publish(code, { url: 'https://evil.com' }, f, 4000, await R.newSigner()); await R.publish(code, { url: 'https://evil2.com' }, f);
    assert.strictEqual((await R.waitFor(code, f, 3000)).url, 'https://real.com/page');
  });
  await ok('R10 owner updates (YouTube seek) still apply, also after the key is reloaded', async () => {
    const code = C.hexOf(C.randomCode()), owner = await R.newSigner();
    await R.publish(code, { url: 'https://real.com/a' }, f, 4000, owner); await R.publish(code, { url: 'https://evil.com' }, f, 4000, await R.newSigner());
    await R.publish(code, { url: 'https://real.com/b' }, f, 4000, await R.importSigner(await R.exportSigner(owner)));
    assert.strictEqual((await R.waitFor(code, f, 3000)).url, 'https://real.com/b');
  });
  await ok('R11 waitFor: one request when already published; waits for a late publish; null on timeout', async () => {
    const code = C.hexOf(C.randomCode()); const p = R.waitFor(code, f, 5000); setTimeout(() => R.publish(code, { url: 'https://late.com' }, f), 900);
    let t = now(); assert.strictEqual((await p).url, 'https://late.com'); const late = now() - t;
    t = now(); assert.strictEqual(await R.waitFor(C.hexOf(C.randomCode()), f, 1500), null); return `(late publish seen after ${late.toFixed(0)} ms; timeout ${(now() - t).toFixed(0)} ms)`;
  });
  await ok('R12 frozen relay: publish and fetch give up at their deadline', async () => {
    const srv = net.createServer(c => { c.on('error', () => { }); }).listen(0); await new Promise(r => srv.on('listening', r));
    const dead = via('http://127.0.0.1:' + srv.address().port); let t = now();
    await assert.rejects(R.publish('aa', { a: 1 }, dead, 1500)); const a = now() - t; t = now();
    await assert.rejects(R.fetchLatest('aa', dead, 1500)); const b = now() - t; srv.close(); return `(publish ${a.toFixed(0)} ms, fetch ${b.toFixed(0)} ms)`;
  });
  if (process.env.RESTART_CMD) await ok('R8 relay restart: a code published before the restart is still readable after', async () => {
    const code = C.hexOf(C.randomCode()); await R.publish(code, data(8), f);
    spawnSync('sh', ['-c', process.env.RESTART_CMD]); await new Promise(r => setTimeout(r, 1200));
    const d = await R.fetchLatest(code, f); assert(d && d.url === 'https://example.com/page/8', 'lost after restart');
  });
  console.log(fails ? fails + ' failed' : 'all passed');
  require('fs').writeFileSync(path.join(__dirname, 'last-relay.json'), JSON.stringify(out, null, 1));
  process.exit(fails ? 1 : 0);
})();
