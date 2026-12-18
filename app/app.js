{
  const $ = id => document.getElementById(id);
  const v = $('v'), hud = $('hud'), g = hud.getContext('2d');
  let W = 160, H = 120;
  const grab = document.createElement('canvas'); grab.width = W; grab.height = H;
  const gctx = grab.getContext('2d', { willReadFrequently: true });
  const worker = new Worker('worker.js');
  let status = { stage: 'search', quad: null, quality: 0, progress: 0 }, shown = null, quadS = null, lastOpen = { key: '', t: 0 }, cdTimer = 0, running = false, inflight = 0;
  const params = new URLSearchParams(location.search), demo = params.get('demo');
  const native = window.BlinkNative;
  const PLAIN = true; // plain camera view, no brackets or scanning animation
  // ---------- debug log (tap the status pill 5 times) ----------
  const LOG = { build: 'v2.2', ua: navigator.userAgent, scans: [] }; window.__blinkLog = LOG; let scan = null, frameTimes = [];
  const newScan = () => { scan = { start: Date.now(), camMs: null, fps: null, track: null, lockMs: null, decodeMs: null, relayMs: null, openMs: null, frames: 0, workerMs: 0, result: null, error: null }; LOG.scans.push(scan); if (LOG.scans.length > 20) LOG.scans.shift(); };
  function fitDecoder() { // keep the decoder canvas in the camera's orientation
    const pw = v.videoWidth >= v.videoHeight ? 160 : 120, ph = pw === 160 ? 120 : 160;
    if (pw !== W || !fitDecoder.done) { fitDecoder.done = true; W = pw; H = ph; grab.width = W; grab.height = H; worker.postMessage({ init: { w: W, h: H } }); }
  }
  const resetDecoder = () => { worker.postMessage({ reset: true }); status = { stage: 'search', quad: null, quality: 0, progress: 0 }; };
  worker.onmessage = e => {
    inflight = Math.max(0, inflight - 1);
    if (shown) return;
    status = e.data;
    if (scan) { scan.frames++; scan.workerMs = Math.max(scan.workerMs, Math.round(e.data.ms)); if (e.data.stats && e.data.stats.lockAt && scan.lockMs === null) scan.lockMs = Math.round(e.data.stats.lockAt - scan.t0); }
    if (status.result) { if (scan) scan.decodeMs = Math.round(status.t - scan.t0); onResult(status.result); }
  };

  // ---------- camera ----------
  async function start() {
    $('err').textContent = ''; newScan();
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60, min: 24 } } });
      v.srcObject = s; await v.play();
      const tr = s.getVideoTracks()[0];
      try { const caps = tr.getCapabilities ? tr.getCapabilities() : {}; if (caps.focusMode && caps.focusMode.includes('continuous')) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); scan.track = { settings: tr.getSettings(), fpsMax: caps.frameRate && caps.frameRate.max }; } catch (e) { }
      scan.camMs = Date.now() - scan.start;
      $('start').classList.add('hidden'); running = true; frameTimes = [];
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(onFrame); else requestAnimationFrame(onRaf);
    } catch (e) { scan.error = String(e && e.name || e); $('err').textContent = 'Camera blocked. Allow camera access for Blink and try again.'; }
  }
  function stopCam() {
    running = false; clearTimeout(cdTimer); shown = null; $('sheet').classList.remove('in');
    try { (v.srcObject && v.srcObject.getTracks() || []).forEach(t => t.stop()); } catch (e) { }
    v.srcObject = null; resetDecoder(); quadS = null; $('start').classList.remove('hidden');
  }
  function onFrame(now, md) { if (!running) return; process(md && (md.captureTime || md.expectedDisplayTime) || now); v.requestVideoFrameCallback(onFrame); }
  function onRaf(now) { if (!running) return; process(now); requestAnimationFrame(onRaf); }
  function process(t) {
    if (!running || !v.videoWidth || shown) return;
    fitDecoder();
    frameTimes.push(t); if (frameTimes.length > 60) frameTimes.shift();
    if (scan && frameTimes.length > 20 && scan.fps === null) scan.fps = Math.round(1000 * (frameTimes.length - 1) / (frameTimes[frameTimes.length - 1] - frameTimes[0]));
    if (scan && !scan.t0) scan.t0 = t;
    if (inflight > 6) return; // worker is behind: drop rather than queue
    gctx.drawImage(v, 0, 0, W, H);
    const img = gctx.getImageData(0, 0, W, H), msg = { rgba: img.data.buffer, t }, tx = [img.data.buffer];
    if (status.wantZoom) { // far screen: also send the centre of the camera image at 2x
      const vw = v.videoWidth, vh = v.videoHeight; gctx.drawImage(v, vw / 4, vh / 4, vw / 2, vh / 2, 0, 0, W, H);
      const z = gctx.getImageData(0, 0, W, H); msg.zoom = z.data.buffer; tx.push(z.data.buffer); if (scan) scan.zoom = true;
    }
    inflight++; worker.postMessage(msg, tx);
  }

  // ---------- results ----------
  const fmt = s => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  const ICON_YT = '<svg viewBox="0 0 24 24" fill="#fff"><path d="M7 4.5v15l12.5-7.5z"/></svg>';
  const ICON_WEB = '<svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/></svg>';
  const ICON_PLAY = '<path d="M7 4.5v15l12.5-7.5z"/>', ICON_ARROW = '<path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="#000" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>';
  // YouTube's t= takes whole seconds: round (flooring made the phone ~0.5 s late on average)
  function urlFor(r, at) {
    if (r.kind === 'yt') { const t = r.playing ? r.tNow + (performance.now() - at) / 1000 * (r.rate || 1) : r.tNow; return 'https://www.youtube.com/watch?v=' + r.id + '&t=' + Math.max(0, Math.round(t)) + 's'; }
    return r.url;
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // the light gave us a code: pull the encrypted details from the relay (the laptop may still be publishing)
  // one long-poll request: returns at once if the laptop already published, or waits for it (6 s deadline).
  // A network error gets one quick retry. Keeps the phone to 1-2 relay requests per scan (ntfy rate limits).
  async function resolveCode(code) {
    const t0 = performance.now(), deadline = t0 + 6000;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!shown || shown.code !== code) return null;
      try {
        const d = await BlinkRelay.waitFor(code, null, Math.max(500, deadline - performance.now()));
        if (d) { if (scan) scan.relayMs = Math.round(performance.now() - t0); return d; }
        if (scan) scan.error = 'relay: no details for this code'; return null;
      } catch (e) { if (scan) scan.error = 'relay: ' + (e && e.message || e); await sleep(600); }
    }
    return null;
  }
  function fromDetails(d) {
    if (d.yt && d.yt.id) { const lag = d.yt.playing ? Math.max(0, (Date.now() - d.ts) / 1000) * (d.yt.rate || 1) : 0; return { kind: 'yt', id: d.yt.id, tNow: d.yt.t + lag, playing: d.yt.playing, rate: d.yt.rate || 1, title: d.title }; }
    return { kind: 'url', url: d.url, title: d.title };
  }
  function onResult(r) {
    const key = r.kind === 'code' ? 'code:' + r.code : r.kind === 'yt' ? 'yt:' + r.id : r.url;
    // a beam's code is new every time the laptop starts beaming, so one already opened is never auto-opened again (coming back from YouTube with the beam still on)
    if (key === lastOpen.key && (r.kind === 'code' || performance.now() - lastOpen.t < 5000)) { resetDecoder(); return; }
    shown = { r, at: performance.now(), key, code: r.kind === 'code' ? r.code : null };
    try { navigator.vibrate && navigator.vibrate(22); } catch (e) { }
    $('sheet').classList.add('in');
    if (r.kind === 'code') {
      $('t1').textContent = 'Got it'; $('metaRow').innerHTML = '<span>Unlocking…</span>'; $('t2').textContent = ''; $('cdTxt').textContent = ''; $('open').disabled = true;
      resolveCode(r.code).then(d => {
        if (!shown || shown.code !== r.code) return;
        if (!d) { $('metaRow').innerHTML = '<span>Couldn’t reach the relay</span>'; $('t2').textContent = 'Check the phone’s internet and tap ↺ to scan again.'; return; }
        shown.r = fromDetails(d); shown.at = performance.now(); present(shown.r);
      });
      return;
    }
    present(r);
  }
  function present(r) {
    const sep = '<i class="sep"></i>'; $('open').disabled = false;
    if (r.kind === 'yt') {
      $('t1').textContent = r.title || 'Continue watching';
      $('metaRow').innerHTML = '<span>' + ICON_YT + 'YouTube</span>' + sep + '<span><svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>' + fmt(r.tNow) + '</span>';
      $('t2').textContent = 'youtu.be/' + r.id; $('openTxt').textContent = 'Watch'; $('openIco').innerHTML = ICON_PLAY;
    } else {
      let host = r.url; try { host = new URL(r.url).hostname.replace(/^www\./, ''); } catch (e) { }
      $('t1').textContent = r.title || host;
      $('metaRow').innerHTML = '<span>' + ICON_WEB + host + '</span>';
      $('t2').textContent = r.url.replace(/^https?:\/\//, ''); $('openTxt').textContent = 'Open'; $('openIco').innerHTML = ICON_ARROW;
    }
    $('cdTxt').textContent = 'Opening…';
    const cd = $('cd'); cd.style.transition = 'none'; cd.style.transform = 'scaleX(0)'; cd.getBoundingClientRect(); cd.style.transition = 'transform .15s linear'; cd.style.transform = 'scaleX(1)';
    clearTimeout(cdTimer); cdTimer = setTimeout(openNow, 150); // just long enough to see "Got it"
  }
  function openNow() {
    if (!shown) return; clearTimeout(cdTimer);
    if (shown.r.kind === 'code') return;
    const url = urlFor(shown.r, shown.at); lastOpen = { key: shown.key, t: performance.now() }; if (scan) { scan.openMs = Date.now() - scan.start; scan.result = shown.r.kind; }
    $('cdTxt').textContent = 'Opened';
    if (native && native.open) native.open(url); else if (!demo) location.href = url;
    setTimeout(again, native ? 700 : 0);
  }
  function again() { clearTimeout(cdTimer); $('sheet').classList.remove('in'); shown = null; resetDecoder(); quadS = null; newScan(); }
  $('open').onclick = openNow;
  $('again').onclick = () => { lastOpen = { key: '', t: 0 }; again(); };
  $('go').onclick = start;
  $('back').onclick = stopCam; $('x').onclick = stopCam;
  $('rback').onclick = () => { lastOpen = { key: '', t: 0 }; again(); };
  $('copy').onclick = () => {
    if (!shown || shown.r.kind === 'code') return; clearTimeout(cdTimer); const url = urlFor(shown.r, shown.at);
    $('cdTxt').textContent = 'Auto-open paused'; const cd = $('cd'); cd.style.transition = 'none'; cd.style.transform = 'scaleX(0)';
    const ok = () => { const t = $('toast'); t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 1400); };
    if (native && native.copy) { native.copy(url); ok(); return; }
    try { navigator.clipboard.writeText(url).then(ok, () => { fallbackCopy(url); ok(); }); } catch (e) { fallbackCopy(url); ok(); }
  };
  function fallbackCopy(t) { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch (e) { } a.remove(); }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    resetDecoder(); newScan();
    const tr = v.srcObject && v.srcObject.getVideoTracks()[0];
    if (running && (!tr || tr.readyState === 'ended')) { running = false; start(); } else if (running) v.play().catch(() => { });
  });

  // ---------- debug panel ----------
  let taps = [];
  const tapper = () => { const n = performance.now(); taps = taps.filter(t => n - t < 2000); taps.push(n); if (taps.length >= 5) { taps = []; openDbg(); } };
  $('pill').addEventListener('click', tapper); v.addEventListener('click', tapper); $('hud').addEventListener('click', tapper); document.querySelector('.logo').addEventListener('click', tapper);
  // one short line per scan, easy to paste into a chat
  const dbgText = () => {
    const f = (v, u = 'ms') => v === null || v === undefined ? '–' : v + u;
    const lines = LOG.scans.filter(s => s.frames > 3 || s.result || s.error).map((s, i) => {
      const st = s.track && s.track.settings || {};
      return '#' + (i + 1) + ' ' + (s.result || 'none') + ' | cam ' + f(s.camMs) + ' | fps ' + f(s.fps, '') + (st.width ? ' @' + st.width + 'x' + st.height + ' max' + (s.track.fpsMax || '?') : '') +
        ' | lock ' + f(s.lockMs) + ' | decode ' + f(s.decodeMs) + ' | relay ' + f(s.relayMs) + ' | open ' + f(s.openMs) + ' | worker ' + f(s.workerMs) + (s.zoom ? ' | zoom' : '') + (s.error ? ' | err ' + s.error : '');
    });
    return 'Blink ' + LOG.build + ' | ' + (navigator.userAgent.match(/Android [\d.]+; [^)]+/) || [navigator.userAgent.slice(0, 60)])[0] + '\n' + (lines.join('\n') || 'no scans yet');
  };
  function openDbg() { $('dbg').classList.remove('hidden'); $('dbgTxt').textContent = dbgText(); }
  $('dbgClose').onclick = () => $('dbg').classList.add('hidden');
  $('dbgCopy').onclick = () => { const t = dbgText(); try { navigator.clipboard.writeText(t).catch(() => fallbackCopy(t)); } catch (e) { fallbackCopy(t); } $('dbgCopy').textContent = 'Copied'; setTimeout(() => $('dbgCopy').textContent = 'Copy log', 1200); };

  // ---------- HUD ----------
  function mapPt([x, y]) { // decoder coords -> screen coords (video is object-fit: cover)
    const vw = v.videoWidth || 640, vh = v.videoHeight || 480, sw = innerWidth, sh = innerHeight;
    const sc = Math.max(sw / vw, sh / vh), ox = (sw - vw * sc) / 2, oy = (sh - vh * sc) / 2;
    return [ox + x * vw / W * sc, oy + y * vh / H * sc];
  }
  function bracket(x, y, dx, dy, len, col, lw) { g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(x + dx * len, y); g.lineTo(x, y); g.lineTo(x, y + dy * len); g.stroke(); }
  function draw(now) {
    const dpr = devicePixelRatio || 1, sw = innerWidth, sh = innerHeight;
    if (hud.width !== sw * dpr) { hud.width = sw * dpr; hud.height = sh * dpr; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, sw, sh);
    if (PLAIN && !demo) { requestAnimationFrame(draw); return; } // plain camera: no scanning overlay
    const st = demo ? demoStatus : status, done = !!shown || st.stage === 'done';
    // target quad
    let target;
    if (st.quad) target = st.quad.map(mapPt);
    else { const bw = Math.min(sw * 0.84, sh * 0.9 * 1.6), bh = bw / 1.6, cx = sw / 2, cy = sh * 0.47, b = 1 + 0.015 * Math.sin(now / 420); target = [[cx - bw / 2 * b, cy - bh / 2 * b], [cx + bw / 2 * b, cy - bh / 2 * b], [cx + bw / 2 * b, cy + bh / 2 * b], [cx - bw / 2 * b, cy + bh / 2 * b]]; }
    if (!quadS) quadS = target.map(p => p.slice());
    for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) quadS[i][k] += (target[i][k] - quadS[i][k]) * 0.3;
    const q = quadS, locked = !!st.quad, col = '#FFFFFF';
    // dim outside the screen once locked
    if (locked) { g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.rect(0, 0, sw, sh); g.moveTo(q[0][0], q[0][1]); for (let i = 3; i >= 0; i--) g.lineTo(q[i][0], q[i][1]); g.closePath(); g.fill('evenodd'); }
    // edges
    g.strokeStyle = locked ? (done ? 'rgba(79,124,255,.95)' : 'rgba(255,255,255,.35)') : 'rgba(255,255,255,.0)'; g.lineWidth = done ? 2 : 1;
    g.beginPath(); g.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) g.lineTo(q[i][0], q[i][1]); g.closePath(); g.stroke();
    // corner brackets
    const L = locked ? 22 : 34; const lw = locked ? 3 : 2.5;
    const dirs = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    q.forEach(([x, y], i) => bracket(x - dirs[i][0] * 8, y - dirs[i][1] * 8, dirs[i][0], dirs[i][1], L, col, lw));
    // scan line while searching
    if (!locked) { const y0 = q[0][1], y1 = q[3][1], f = (Math.sin(now / 700) + 1) / 2, y = y0 + (y1 - y0) * f; g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(q[0][0] + 14, y); g.lineTo(q[1][0] - 14, y); g.stroke(); }
    // cells
    if (st.cells && locked) {
      const prog = done ? 1 : st.progress || 0;
      st.cells.forEach((c, i) => {
        const [x, y] = mapPt(c); const pilot = BlinkCodec.PILOTS.includes(i); const lit = done || pilot || (i / BlinkCodec.NCELL) < prog;
        g.fillStyle = done ? '#FFFFFF' : pilot ? '#4F7CFF' : lit ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.3)';
        g.beginPath(); g.arc(x, y, pilot ? 4.5 : lit ? 3 : 2, 0, 6.283); g.fill();
      });
    }
    // texts
    const pct = Math.round((done ? 1 : st.progress || 0) * 100);
    $('msg').textContent = done ? 'Got it' : st.stage === 'read' ? 'Reading' : locked ? 'Screen found' : 'Looking for a Blink screen';
    $('pct').classList.toggle('hidden', !locked || done); $('pct').textContent = pct + '%';
    const arc = $('arc'); arc.classList.toggle('spin', !locked || done);
    arc.setAttribute('stroke', '#FFFFFF');
    arc.setAttribute('stroke-dasharray', locked && !done ? `${(pct / 100 * 62.8).toFixed(1)} 63` : done ? '63 0' : '16 63');
    $('sig').textContent = st.quad ? Math.min(100, Math.round(st.quality / 2.2 * 100)) + '%' : '—';
    $('hint').textContent = done ? '' : locked ? 'Keep the screen inside the frame' : 'Hold steady, 30–90 cm away';
    $('bottom').style.opacity = shown ? 0 : 1; $('pill').style.opacity = shown ? 0 : 1;
    requestAnimationFrame(draw);
  }

  // ---------- demo states (for screenshots without a camera) ----------
  let demoStatus = { stage: 'search', quality: 0, progress: 0 };
  if (demo) {
    $('start').classList.add('hidden');
    v.poster = params.get('bg') || '';
    Object.defineProperty(v, 'videoWidth', { get: () => 640 }); Object.defineProperty(v, 'videoHeight', { get: () => 480 });
    const quad = [[30, 26], [128, 22], [131, 86], [28, 92]];
    const H_ = BlinkDecoder.homography([[0, 0], [8, 0], [8, 5], [0, 5]], quad), cells = [];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 8; c++) cells.push(BlinkDecoder.hApply(H_, c + 0.5, r + 0.5));
    if (demo === 'lock') demoStatus = { stage: 'read', quad, cells, quality: 2.0, progress: 0.62 };
    if (demo === 'done') { demoStatus = { stage: 'done', quad, cells, quality: 2.1, progress: 1 }; setTimeout(() => { onResult(params.get('kind') === 'web' ? { kind: 'url', url: 'https://en.wikipedia.org/wiki/Visible_light_communication' } : { kind: 'yt', id: 'dQw4w9WgXcQ', t: 754, tNow: 754.2, playing: true }); clearTimeout(cdTimer); }, 50); }
    if (demo === 'start') $('start').classList.remove('hidden');
  } else if (native) start();
  requestAnimationFrame(draw);
}
