# Blink — notes for coding agents

- `shared/` is the source of truth for `codec.js`, `decoder.js`, `relay.js`. Edit there, then run `tools/sync.sh`
  (copies into `app/` and `extension/`). CI fails if the copies drift.
- `app/` is the phone UI. Pushing to `main` deploys it to GitHub Pages; the Android shell loads
  `https://teja-bot5.github.io/blink/app/index.html`, so phone changes ship without a new APK.
- `android/` is only the WebView shell (camera permission, open-link bridge, offline fallback to a bundled copy).
  Change it rarely: every change means reinstalling the APK. Signing key is never committed.
- `extension/` is the Chrome MV3 sender. Alt+B toggles the beam (no Esc, by design). Updates: `Update Blink.cmd` (git pull) + the extension self-reloads on file change. No remote code (MV3 rule).
- Protocol: 8×5 grid, 4 corner pilots, 36 data cells, 67 ms symbols, 4-symbol cycles carrying a 48-bit code,
  every cyclic shift tried at decode. Details go through ntfy.sh, AES-GCM encrypted with a key derived from the code.
  Do not change timing or layout on one side only.
- Before pushing decoder changes: `node tests/test.js` and `node sim/sweep2.js '[{"fps":60},{"fps":30}]' 12`.
- Owner prefers plain UI: black background, white pills, one blue accent (#4F7CFF), no scanning animation.
