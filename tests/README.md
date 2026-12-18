# Blink tests

| Layer | File | Runs in CI |
|---|---|---|
| Codec, relay crypto, copies in sync, scripts parse, short simulation | `tests/test.js` | yes |
| Code entropy, Reed–Solomon limits, false accepts, URL handling, relay security | `tests/deep.test.js` | yes |
| Decoder robustness matrix (distance, angle, light, moiré, PWM, refresh, fps, shake, beam off) | `tests/matrix.js [seeds]` | no (≈2 min) |
| Relay against a real ntfy server (latency, load, restart, down, slow, hijack, timeouts) | `tests/relay.int.js` | no |
| Real Chrome rendering of `beam.js` → camera model → decoder | `tests/render/capture.py`, `run.js`, `make_cam.sh`, `decode_video.js` | no |
| Extension in Chrome (Alt+B path, spam, tabs, YouTube, offline, CPU) | `tests/e2e/extension_test.py` | no |
| Phone app in Chrome with a fake camera fed by real beam video | `tests/e2e/app_test.py` | no |

`sh tests/run_all.sh` runs everything (Linux, needs node, python3 + playwright, google-chrome, ffmpeg and a local
`ntfy` binary from github.com/binwiederhier/ntfy releases, path in `NTFY=`). It starts ntfy with TLS and maps
`ntfy.sh` and `www.youtube.com` to local servers inside Chrome, so nothing touches the real ntfy.sh.
Results go to `tests/last-*.json`.

Not covered by automation (needs the real phone and screen): see the MANUAL checklist in the latest report.
