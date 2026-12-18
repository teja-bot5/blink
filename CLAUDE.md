# Blink — notes for coding agents

- `shared/` is the source of truth for `codec.js`, `decoder.js`, `relay.js`. Edit there, then run `tools/sync.sh`
  (copies into `app/` and `extension/`). CI fails if the copies drift.
- `app/` is the phone UI. Pushing to `main` deploys it to GitHub Pages; the Android shell loads
  `https://teja-bot5.github.io/blink/app/index.html`, so phone changes ship without a new APK.
- `android/` is only the WebView shell (camera permission, open-link bridge, offline fallback to a bundled copy).
  Change it rarely: every change means reinstalling the APK. Signing key is never committed.
- `extension/` is the Chrome MV3 sender. Alt+B toggles the beam (no Esc, by design). Updates: `Update Blink.cmd` (git pull) + the extension self-reloads on file change. No remote code (MV3 rule).
- Protocol: 8×5 grid, 4 corner pilots, 36 data cells, 67 ms symbols, 4-symbol cycles carrying a 48-bit code,
  every other cycle inverted (no cell is ever constant: the receiver only sees changes), every cyclic shift of the
  double cycle tried at decode. Phone runs a full view + a 2x centre zoom (Scanner) for far screens. Details go through ntfy.sh, AES-GCM encrypted with a key derived from the code and signed with a per-beam
  ECDSA key; the laptop publishes before the code goes on screen and the phone trusts only the first signer.
  ntfy.sh limits ~60 requests then 1 per 5 s per IP (laptop and phone share it on one Wi-Fi): keep publishes coalesced
  and the phone at one long-poll request per scan.
  Do not change timing or layout on one side only.
- Before pushing: `node tests/test.js && node tests/deep.test.js`. Decoder or protocol changes: `node tests/matrix.js 16`.
  Full suite with real Chrome + a real local ntfy: `sh tests/run_all.sh` (see tests/README.md).
- Owner prefers plain UI: black background, white pills, one blue accent (#4F7CFF), no scanning animation.
