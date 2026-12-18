// Fast checks run on every push: codec round trips, relay crypto, copies in sync, and a short camera simulation.
const fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), C = require(root + '/shared/codec.js'), R = require(root + '/shared/relay.js');
let fails = 0; const ok = (name, fn) => Promise.resolve().then(fn).then(() => console.log('ok   ', name), e => { fails++; console.log('FAIL ', name, '-', e.message); });

(async () => {
  await ok('shared copies in sync (run tools/sync.sh)', () => {
    for (const [f, dirs] of [['codec.js', ['app', 'extension']], ['decoder.js', ['app']], ['relay.js', ['app', 'extension']]])
      for (const d of dirs) assert.strictEqual(fs.readFileSync(`${root}/${d}/${f}`, 'utf8'), fs.readFileSync(`${root}/shared/${f}`, 'utf8'), `${d}/${f} differs`);
  });
  await ok('every shipped script parses (app, extension, shared)', () => {
    const { execFileSync } = require('child_process');
    for (const d of ['app', 'extension', 'shared']) for (const f of fs.readdirSync(`${root}/${d}`)) if (f.endsWith('.js')) execFileSync(process.execPath, ['--check', `${root}/${d}/${f}`]);
  });
  await ok('relay code survives byte errors', () => {
    for (let i = 0; i < 300; i++) for (const L of [4, 8]) {
      const code = C.randomCode(), { cw } = C.buildCodeword({ kind: 'code', code, L });
      const bad = cw.slice(); for (let k = 0; k < C.nsymFor(L) / 2 - 1; k++) bad[(Math.random() * bad.length) | 0] ^= 1 + ((Math.random() * 254) | 0);
      assert.strictEqual(C.parseCodeword(bad, L, []).code, C.hexOf(code));
    }
  });
  await ok('cycle layout round trips', () => {
    const code = C.randomCode(); for (const L of [4, 8]) { const cyc = C.buildCycle({ kind: 'code', code, L }); assert.deepStrictEqual(C.hardBytes(cyc.syms, L), C.buildCodeword({ kind: 'code', code, L }).cw); }
  });
  await ok('offline URL and YouTube payloads', () => {
    const u = { kind: 'url', url: 'https://en.wikipedia.org/wiki/Visible_light_communication' }, a = C.buildCodeword(u);
    assert.strictEqual(C.parseCodeword(a.cw, a.L, []).url, u.url);
    const y = { kind: 'yt', id: 'dQw4w9WgXcQ', t: 83.4, playing: true }, b = C.buildCodeword(y), r = C.parseCodeword(b.cw, b.L, []);
    assert.strictEqual(r.id, y.id); assert(Math.abs(r.t - y.t) < 0.11);
  });
  await ok('relay seals, opens, rejects the wrong code', async () => {
    const s = await R.seal('3a9107c45eb2', { url: 'https://x.com' });
    assert.strictEqual((await R.open('3a9107c45eb2', s)).url, 'https://x.com');
    await assert.rejects(R.open('000000000000', s));
  });
  await ok('relay fetches the newest message', async () => {
    const store = {}; const f = async (url, o) => { const t = url.replace(R.BASE, '').split('/')[0]; if (o && o.method === 'POST') { (store[t] = store[t] || []).push(o.body); return { ok: true }; } return { ok: true, text: async () => (store[t] || []).map(m => JSON.stringify({ event: 'message', message: m })).join('\n') }; };
    await R.publish('aa', { n: 1 }, f); await R.publish('aa', { n: 2 }, f); assert.strictEqual((await R.fetchLatest('aa', f)).n, 2);
  });
  if (process.env.SKIP_SIM !== '1') await ok('camera simulation decodes fast (60 fps and 30 fps)', () => {
    const { run } = require(root + '/sim/sim.js'); const times = [];
    for (const [fps, seed] of [[60, 8], [60, 15], [30, 22]]) { const r = run({ A: 0.035, B: 0.025, secs: 3, seed, fps }); assert(r.result && r.result.code === '3a9107c45eb2', `no decode at ${fps} fps (seed ${seed})`); times.push(Math.round(r.ms)); }
    console.log('      decode ms:', times.join(', ')); assert(Math.max(...times) < 1500, 'too slow');
  });
  await ok('beam off gives no result', () => {
    if (process.env.SKIP_SIM === '1') return;
    const { run } = require(root + '/sim/sim.js'); const r = run({ A: 0, B: 0, secs: 3, seed: 5, fps: 60, noStop: true }); assert(!r.result);
  });
  if (fails) { console.log(fails + ' failed'); process.exit(1); } else console.log('all passed');
})();
