// Decode a camera video (any format ffmpeg reads) the way the phone does: 160x120 RGBA frames -> decoder.
// node decode_video.js file.y4m [fps]
const { execFileSync } = require('child_process'); const { Decoder } = require('../../shared/decoder.js');
const f = process.argv[2], fps = +process.argv[3] || 60, W = 160, H = 120;
const raw = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', f, '-vf', `scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 30 });
const n = raw.length / (W * H * 4), dec = new Decoder(W, H); let res = null, at = 0, lock = null;
for (let i = 0; i < n; i++) { const st = dec.push(new Uint8ClampedArray(raw.buffer, raw.byteOffset + i * W * H * 4, W * H * 4), i * 1000 / fps); if (dec.stats.lockAt !== null && lock === null) lock = dec.stats.lockAt; if (st.result) { res = st.result; at = i * 1000 / fps; break; } }
console.log(JSON.stringify(res), res ? Math.round(at) + ' ms' : 'no decode', 'lock', lock && Math.round(lock), 'frames', n);
