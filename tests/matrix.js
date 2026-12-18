// Robustness matrix: success rate and decode time across distance, angle, light, refresh, camera.
// node tests/matrix.js [seeds] [out.json] [filter]   (uses 2 processes)
const { fork } = require('child_process'), path = require('path'), fs = require('fs');
const BASE = { A: 0.035, B: 0.025, secs: 4, fps: 60 };
const CONDS = [
  ['baseline 60fps', {}], ['baseline 30fps', { fps: 30 }], ['24fps camera', { fps: 24 }],
  ['near (fill 0.9)', { fill: 0.9 }], ['mid (fill 0.5)', { fill: 0.5 }], ['far (fill 0.35)', { fill: 0.35 }], ['very far (fill 0.25)', { fill: 0.25 }], ['extreme far (fill 0.18)', { fill: 0.18 }],
  ['tilt 20%', { tilt: 0.2 }], ['tilt 35%', { tilt: 0.35 }], ['rotated 25°', { rot: 25 }], ['rotated 45°', { rot: 45 }], ['sideways 90°', { rot: 90 }], ['upside down', { rot: 180 }], ['portrait phone', { portrait: true, rot: -90 }],
  ['dim screen 30%', { bright: 0.3 }], ['dim screen 15%', { bright: 0.15 }], ['bright room glare', { ambient: 80 }], ['very bright room', { ambient: 160 }], ['dark room noisy camera', { noise: 5 }],
  ['moire 8%', { moire: 0.08 }], ['moire 15%', { moire: 0.15 }], ['PWM flicker 240Hz', { pwm: 240 }], ['PWM flicker 480Hz', { pwm: 480 }],
  ['120Hz screen', { hz: 120 }], ['144Hz screen', { hz: 144 }], ['144Hz + 30fps', { hz: 144, fps: 30 }], ['75Hz screen', { hz: 75 }],
  ['shaky hand (5px)', { shake: 5 }], ['very shaky (8px)', { shake: 8 }], ['10% dropped frames', { drop: 0.1 }],
  ['Max invisibility (amp .025)', { A: 0.025, B: 0.018 }], ['YouTube page + playing video', { page: 'yt', video: 'yt', nodead: true }],
  ['dark page + far + dim', { page: 'yt', fill: 0.35, bright: 0.4 }], ['beam OFF (must be 0)', { A: 0, B: 0, off: true }], ['beam OFF YouTube video (must be 0)', { A: 0, B: 0, off: true, page: 'yt', video: 'yt' }], ['beam OFF shaky far (must be 0)', { A: 0, B: 0, off: true, shake: 6, fill: 0.3 }],
];
const seeds = +process.argv[2] || 12, outFile = process.argv[3] || path.join(__dirname, 'last-matrix.json'), filt = process.argv[4];
if (process.argv[2] === '--child') {
  process.on('message', ({ o }) => { const { run } = require('../sim/sim.js'); if (o.video === 'yt') o.video = [24, 68, 820, 461]; const r = run(o); process.send({ code: r.result && r.result.code, ms: r.ms }); });
} else {
  const jobs = []; for (const [name, c] of CONDS) { if (filt && !name.includes(filt)) continue; for (let s = 0; s < seeds; s++) jobs.push({ name, o: Object.assign({}, BASE, c, { seed: s * 7919 + 13, noStop: !!c.off }) }); }
  const res = {}; let next = 0, done = 0; const t0 = Date.now();
  const kids = [0, 1].map(() => fork(__filename, ['--child']));
  const give = k => { if (next >= jobs.length) return k.kill(); const j = jobs[next++]; k.once('message', m => { (res[j.name] = res[j.name] || []).push(m); done++; give(k); if (done === jobs.length) report(); }); k.send(j); };
  kids.forEach(give);
  function report() {
    const rows = []; for (const [name] of CONDS) { const r = res[name]; if (!r) continue; const okr = r.filter(x => x.code === '3a9107c45eb2'), wrong = r.filter(x => x.code && x.code !== '3a9107c45eb2').length + (name.includes('OFF') ? okr.length : 0); const ms = okr.map(x => x.ms).sort((a, b) => a - b); const p = q => ms.length ? Math.round(ms[Math.min(ms.length - 1, Math.floor(ms.length * q))]) : null;
      rows.push({ name, ok: okr.length, n: r.length, wrong, p50: p(.5), p90: p(.9) }); }
    for (const x of rows) console.log(x.name.padEnd(30), (x.ok + '/' + x.n).padEnd(7), 'p50', String(x.p50).padEnd(5), 'p90', String(x.p90).padEnd(5), x.wrong ? 'WRONG ' + x.wrong : '');
    console.log('took', Math.round((Date.now() - t0) / 1000) + 's'); fs.writeFileSync(outFile, JSON.stringify(rows, null, 1));
  }
}
