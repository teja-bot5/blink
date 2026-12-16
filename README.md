# Blink

Point your phone at a laptop screen and the page, or the YouTube video at the same second, opens on the phone. Nothing visible: the screen carries the link in a faint blue-channel flicker that a camera can read and eyes can't.

- `extension/` — Chrome extension (sender). Alt+B or the popup starts beaming the current tab.
- `app/` — phone receiver (served from GitHub Pages, loaded by the Android app).
- `android/` — thin Android shell (camera permission + WebView, falls back to a bundled copy offline).
- `shared/` — codec, decoder and relay shared by both sides.
- `sim/` — camera simulator used to tune and test the decoder.

## How it works
1. The extension picks a random 48-bit code and posts the page details to a public ntfy.sh topic, encrypted (AES-GCM) with a key derived from that code.
2. The screen shows an 8×5 grid of cells modulating blue by ±3.5%: four corner pilots blink every 67 ms symbol, 36 cells carry 4-symbol Reed–Solomon codewords of the code (no sync symbol, every cyclic shift is tried).
3. The phone finds the pilots, maps the grid with a homography, reads the code, fetches and decrypts the details from the relay and opens the link.

If the relay can't be reached the extension falls back to sending the full URL in the light (slower, about 1.5 s).

Research this builds on: HiLight (MobiSys '15), InFrame++ (MobiSys '15), ChromaCode (MobiCom '18), DeepLight (IPSN '21).
