# Phone app end-to-end in real Chrome: fake camera fed with real beam video, real local ntfy relay.
# Env: CAM_WEB/CAM_YT/CAM_OFF/CAM_NONE y4m files + CODE_WEB/CODE_YT (made by tests/render/make_cam.sh)
import json, os, subprocess, tempfile, time, threading
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
E = os.environ; RES = []
def rec(name, ok, note=''):
    RES.append([name, 'PASS' if ok else 'FAIL', note]); print(('PASS ' if ok else 'FAIL ') + name, note, flush=True)
def publish(code, data):
    subprocess.run(['node', '-e', "const R=require('%s/shared/relay.js');R.publish(process.argv[1],JSON.parse(process.argv[2]),(u,o)=>fetch(u.replace(R.BASE,'http://127.0.0.1:8090/'),o))" % ROOT, code, json.dumps(data)], check=True)
srv = subprocess.Popen(['python3', '-m', 'http.server', '8781', '-d', os.path.join(ROOT, 'app')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(0.8)
def run_phone(p, cam, secs=12, extra_init=''):
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + cam,
        '--host-resolver-rules=MAP ntfy.sh 127.0.0.1:8443', '--ignore-certificate-errors', '--no-proxy-server'])
    ctx = b.new_context(viewport={'width': 390, 'height': 844}); ctx.grant_permissions(['camera'])
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg._relay_reqs = []; pg.on('request', lambda r: 'ntfy.sh' in r.url and pg._relay_reqs.append(r.url))
    pg.add_init_script("window.__opens=[];window.BlinkNative={open:u=>{window.__opens.push([u,Date.now()])}};" + extra_init)
    t0 = time.time(); pg.goto('http://localhost:8781/index.html')
    opened = None
    while time.time() - t0 < secs:
        o = pg.evaluate('window.__opens'); 
        if o: opened = o[0]; break
        pg.wait_for_timeout(50)
    return b, pg, opened, time.time() - t0, errs
with sync_playwright() as p:
    # A6 code never published (or expired): the phone must give up with a message
    b, pg, op, dt, errs = run_phone(p, E['CAM_MISS'], secs=11)
    msg = pg.evaluate("document.getElementById('metaRow').textContent")
    rec('A6 code not on the relay: phone stops and says so', op is None and ('relay' in msg.lower() or 'reach' in msg.lower()), 'shows "%s"' % msg)
    b.close()
    # A5 laptop publishes late (1.5 s after the phone starts): phone retries and opens
    threading.Timer(1.5, lambda: publish(E['CODE_LATE'], {'v': 2, 'url': 'https://en.wikipedia.org/wiki/Visible_light_communication', 'title': 'Visible light communication', 'ts': int(time.time() * 1000)})).start()
    b, pg, op, dt, errs = run_phone(p, E['CAM_LATE'])
    rec('A5 details published late: phone retries and opens', bool(op), 'in %.2fs' % dt); b.close()
    yt_ts = int(time.time() * 1000)
    publish(E['CODE_WEB'], {'v': 2, 'url': 'https://en.wikipedia.org/wiki/Visible_light_communication', 'title': 'Visible light communication', 'ts': yt_ts})
    publish(E['CODE_YT'], {'v': 2, 'url': 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'title': 'Test video', 'ts': yt_ts, 'yt': {'id': 'dQw4w9WgXcQ', 't': 100.0, 'playing': True, 'rate': 1}})
    b, pg, op, dt, errs = run_phone(p, E['CAM_WEB'])
    log = pg.evaluate('window.__blinkLog.scans[0]')
    rec('A13 one relay request per scan', len(pg._relay_reqs) == 1, '%d requests' % len(pg._relay_reqs))
    rec('A1 website opens from a real beam (app start -> link)', bool(op and op[0].startswith('https://en.wikipedia.org/wiki/Visible')), 'in %.2fs; lock %s, decode %s, relay %s ms (from first camera frame)' % (dt, log.get('lockMs'), log.get('decodeMs'), log.get('relayMs')))
    # A8: coming back to the app with the beam still there must not reopen
    pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); pg.wait_for_timeout(4000)
    rec('A8 back in the app with the beam still on: no second open', len(pg.evaluate('window.__opens')) == 1)
    rec('A0 no page errors', not errs, str(errs[:2])); b.close()
    # A2 YouTube timestamp
    b, pg, op, dt, errs = run_phone(p, E['CAM_YT'])
    if op:
        import urllib.parse as up
        t_url = int(up.parse_qs(up.urlparse(op[0]).query)['t'][0].rstrip('s'))
        truth = 100.0 + (op[1] - yt_ts) / 1000
        rec('A2 YouTube opens at the right second', abs(t_url - truth) <= 1.0, 'URL t=%ds, true position %.2fs, error %.2fs' % (t_url, truth, t_url - truth))
    else: rec('A2 YouTube opens at the right second', False, 'did not open')
    b.close()
    # A3 relay down (process frozen): app must show an error, not hang forever
    subprocess.run(['pkill', '-STOP', '-x', 'ntfy'])
    b, pg, op, dt, errs = run_phone(p, E['CAM_WEB'], secs=14)
    msg = pg.evaluate("document.getElementById('metaRow').textContent")
    rec('A3 relay down: phone says so within 12 s instead of hanging', 'relay' in msg.lower() or 'reach' in msg.lower(), 'shows "%s"' % msg)
    b.close(); subprocess.run(['pkill', '-CONT', '-x', 'ntfy'])
    # A5 code published late (laptop slow): phone retries and still opens
    b, pg, op, dt, errs = run_phone(p, E['CAM_OFF'], secs=10)
    rec('A9 offline beam (full URL in light, no relay) opens', bool(op and op[0].startswith('http://localhost:8765/article.html')), (op or ['none'])[0][:60] + ' in %.2fs' % dt)
    b.close()
    b, pg, op, dt, errs = run_phone(p, E['CAM_NONE'], secs=10)
    rec('A10 screen without a beam: nothing opens in 10 s', op is None)
    b.close()
    # A11 far screen (1/4 of the camera width): the zoom view must kick in
    publish(E['CODE_FAR'], {'v': 2, 'url': 'https://example.com/far', 'title': 'Far', 'ts': int(time.time() * 1000)})
    b, pg, op, dt, errs = run_phone(p, E['CAM_FAR'])
    lg = pg.evaluate('window.__blinkLog.scans[0]')
    rec('A11 far screen (fill 0.25) opens via the 2x zoom view', bool(op and op[0] == 'https://example.com/far'), 'in %.2fs, decode %s ms, zoom=%s' % (dt, lg.get('decodeMs'), lg.get('zoom'))); b.close()
    # A12 30 fps camera, shaky, mid distance, dark page
    publish(E['CODE_30'], {'v': 2, 'url': 'https://example.com/thirty', 'title': '30', 'ts': int(time.time() * 1000)})
    b, pg, op, dt, errs = run_phone(p, E['CAM_30'])
    lg = pg.evaluate('window.__blinkLog.scans[0]')
    rec('A12 30 fps camera, shaky hand, dark page', bool(op and op[0] == 'https://example.com/thirty'), 'in %.2fs, decode %s ms' % (dt, lg.get('decodeMs'))); b.close()
    # A7 two phones at once
    res = {}
    def phone(k):
        with sync_playwright() as q:
            bb, pp, oo, d2, _ = run_phone(q, E['CAM_WEB']); res[k] = (oo, d2); bb.close()
    th = [threading.Thread(target=phone, args=(k,)) for k in (1, 2)]; [t.start() for t in th]; [t.join() for t in th]
    rec('A7 two phones scanning the same screen both open', all(res[k][0] for k in (1, 2)), ', '.join('%.2fs' % res[k][1] for k in (1, 2)))
srv.terminate()
json.dump(RES, open(os.path.join(ROOT, 'tests', 'last-app.json'), 'w'), indent=1)
