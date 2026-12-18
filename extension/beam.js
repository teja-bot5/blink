// Blink beam: paints an invisible, smoothly varying blue-channel field over the page.
// Two 8x5 canvases are stretched over the viewport (the browser's bilinear scaling makes it smooth):
//   multiply layer  -> lowers blue on bright pixels   (cell level < 0)
//   screen layer    -> raises blue on dark pixels     (cell level > 0)
(() => {
  if (window.__blink) return;
  const C = window.BlinkCodec;
  let ready = false, hk = 0, on = false, amp = 0.035, raf = 0, tx = null, hostM, hostS, hud, cvM, cvS, ctxM, ctxS, stopTimer = 0, lastLabel = '';

  const fmt = s => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  const mainVideo = () => document.querySelector('video.html5-main-video') || [...document.querySelectorAll('video')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] || null;

  // ---- relay: the light carries a 48-bit code, the details go through the encrypted relay ----
  let code = null, codeHex = '', mode = 'relay', pubTimer = 0, lastHref = '', watched = null;
  function details() {
    const v = mainVideo(), id = C.ytInfo(location.href), d = { v: 2, url: C.cleanUrl(location.href), title: document.title.replace(/ - YouTube$/, ''), ts: Date.now() };
    if (id) { d.yt = { id, t: v ? v.currentTime : 0, playing: !!(v && !v.paused && !v.ended), rate: v ? v.playbackRate : 1 }; }
    return d;
  }
  function publish() {
    if (!on || mode !== 'relay') return; lastPub = Date.now();
    try {
      chrome.runtime.sendMessage({ type: 'publish', code: codeHex, data: details() }, r => {
        if (chrome.runtime.lastError || !r || !r.ok) { mode = 'offline'; tx.cycle = null; } // next cycle switches to the full URL in light
        ready = true; // the code goes on screen only after the laptop's signed message is on the relay
      });
    } catch (e) { mode = 'offline'; ready = true; }
  }
  // coalesce bursts (seeking, pause/play spam): at most one publish per second, the newest state wins.
  // ntfy.sh allows ~60 requests then 1 per 5 s per IP, and the phone on the same Wi-Fi shares that budget.
  let lastPub = 0;
  const publishSoon = () => { clearTimeout(pubTimer); pubTimer = setTimeout(() => { lastPub = Date.now(); publish(); }, Math.max(250, 1000 - (Date.now() - lastPub))); };
  function watchVideo() {
    const v = mainVideo(); if (v === watched) return;
    const evs = ['play', 'pause', 'seeked', 'ratechange'];
    if (watched) evs.forEach(e => watched.removeEventListener(e, publishSoon));
    watched = v; if (v) evs.forEach(e => v.addEventListener(e, publishSoon));
  }
  let tick = 0;
  function housekeeping() { // SPA navigation (YouTube next video), new video element, slow keep-alive
    if (!on) return;
    watchVideo();
    if (location.href !== lastHref) { lastHref = location.href; publishSoon(); }
  }
  function payload() {
    if (mode === 'relay') return { kind: 'code', code, L: 4 };
    const p = C.payloadFor(location.href, C.ytInfo(location.href) ? mainVideo() : null);
    if (p.kind !== 'url') return p;
    // offline the URL rides in the light, which holds ~116 characters: drop the #hash, then the ?query, then the path
    const u = new URL(p.url), tries = [p.url, u.origin + u.pathname + u.search, u.origin + u.pathname, u.origin + '/'];
    for (const url of tries) { try { C.buildCodeword({ kind: 'url', url }); return { kind: 'url', url }; } catch (e) { } }
    return { kind: 'url', url: u.origin + '/' };
  }
  function label(p) { const v = mainVideo(); return C.ytInfo(location.href) && v ? 'YouTube · ' + fmt(v.currentTime) : location.hostname.replace(/^www\./, ''); }

  function makeLayer(blend) {
    const host = document.createElement('blink-layer');
    host.style.cssText = `position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647;mix-blend-mode:${blend};display:block;margin:0;padding:0;border:0;transform:none;contain:strict`;
    const cv = document.createElement('canvas'); cv.width = C.COLS; cv.height = C.ROWS;
    cv.style.cssText = 'width:100%;height:100%;display:block;image-rendering:auto';
    host.appendChild(cv); document.documentElement.appendChild(host);
    return [host, cv, cv.getContext('2d')];
  }

  function makeHud() {
    const host = document.createElement('blink-hud');
    host.style.cssText = 'position:fixed;left:0;right:0;bottom:22px;display:flex;justify-content:center;pointer-events:none;z-index:2147483646';
    const sh = host.attachShadow({ mode: 'open' });
    const f = n => chrome.runtime.getURL('fonts/inter' + n + '.woff2');
    sh.innerHTML = `<style>
@font-face{font-family:BI;src:url(${f(600)});font-weight:600}@font-face{font-family:BI;src:url(${f(800)});font-weight:800}
.p{display:flex;align-items:center;gap:12px;height:50px;padding:0 7px 0 16px;border-radius:999px;background:rgba(20,21,24,.72);border:1px solid rgba(255,255,255,.14);backdrop-filter:blur(22px) saturate(140%);-webkit-backdrop-filter:blur(22px) saturate(140%);color:#F2F2F2;font:600 13px BI,Inter,system-ui,sans-serif;box-shadow:0 20px 25px -5px rgba(0,0,0,.25);transform:translateY(90px);opacity:0;transition:transform .55s cubic-bezier(.2,.9,.2,1),opacity .3s}
.p.in{transform:none;opacity:1}
.d{width:9px;height:9px;border-radius:50%;background:#4F7CFF;animation:pu 1.2s ease-in-out infinite;flex:none}
@keyframes pu{50%{box-shadow:0 0 0 6px rgba(79,124,255,.2)}}
b{font-weight:800;letter-spacing:-.01em}
.l{color:rgba(255,255,255,.6);max-width:280px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.k{display:flex;gap:4px;margin-left:6px}
.k span{height:36px;min-width:36px;padding:0 10px;border-radius:999px;background:#F2F2F2;color:#000;display:grid;place-items:center;font:800 11px BI,system-ui}
.sweep{position:fixed;top:0;bottom:0;left:0;width:2px;background:linear-gradient(#4F7CFF,#9DB5FF);opacity:.9;animation:w .75s cubic-bezier(.6,0,.2,1) forwards}
@keyframes w{from{transform:translateX(0)}to{transform:translateX(100vw);opacity:0}}
@media (prefers-reduced-motion:reduce){.d,.sweep{animation:none}.sweep{display:none}}
</style><div class="p"><span class="d"></span><b>Beaming</b><span class="l"></span><span class="k"><span>Alt</span><span>B</span></span></div>`;
    document.documentElement.appendChild(host);
    requestAnimationFrame(() => requestAnimationFrame(() => sh.querySelector('.p').classList.add('in')));
    return { host, sh, lab: sh.querySelector('.l') };
  }

  function frame(now) {
    if (!on) return;
    if (!ready) { raf = requestAnimationFrame(frame); return; } // wait for the signed relay message (or offline)
    const L = tx.levels(now);
    const iM = ctxM.createImageData(C.COLS, C.ROWS), iS = ctxS.createImageData(C.COLS, C.ROWS);
    for (let i = 0; i < C.NCELL; i++) {
      const s = L[i], j = i * 4;
      iM.data[j] = 255; iM.data[j + 1] = 255; iM.data[j + 2] = Math.round(255 * (1 - amp * Math.max(0, -s))); iM.data[j + 3] = 255;
      iS.data[j] = 0; iS.data[j + 1] = 0; iS.data[j + 2] = Math.round(255 * amp * 0.72 * Math.max(0, s)); iS.data[j + 3] = 255; // dark pixels show blue more, so the lift is gentler
    }
    ctxM.putImageData(iM, 0, 0); ctxS.putImageData(iS, 0, 0);
    if (tx.payloadInfo) { const lb = label(tx.payloadInfo); if (lb !== lastLabel) { lastLabel = lb; hud.lab.textContent = lb; } }
    raf = requestAnimationFrame(frame);
  }

  function start(a) {
    if (on) return; on = true; if (a) amp = a;
    code = C.randomCode(); codeHex = C.hexOf(code); mode = 'relay'; ready = false; lastHref = location.href; tick = 0;
    tx = new C.Transmitter(payload);
    publish(); watchVideo(); clearInterval(hk); hk = setInterval(housekeeping, 1000);
    [hostM, cvM, ctxM] = makeLayer('multiply'); [hostS, cvS, ctxS] = makeLayer('screen');
    hud = makeHud();
    raf = requestAnimationFrame(frame);
    clearTimeout(stopTimer); stopTimer = setTimeout(stop, 10 * 60 * 1000);
  }
  function stop() {
    if (!on) return; on = false; cancelAnimationFrame(raf); clearTimeout(stopTimer); clearInterval(hk); clearTimeout(pubTimer);
    hostM.remove(); hostS.remove();
    const p = hud.sh.querySelector('.p'); p.classList.remove('in'); const h = hud.host; setTimeout(() => h.remove(), 500);
  }
  window.__blink = {
    toggle(want, a) { const w = want === null || want === undefined ? !on : want; w ? start(a) : stop(); return on; },
    state() { return { on, mode, code: on ? codeHex : null, info: tx && tx.payloadInfo ? label(tx.payloadInfo) : null }; }, // isolated world: the page can't read this
    setAmp(a) { amp = a; },
    _step(t) { if (!on) return; cancelAnimationFrame(raf); const keep = raf; void keep; frame(t); cancelAnimationFrame(raf); }
  };
})();
