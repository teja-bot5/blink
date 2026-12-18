# Extension end-to-end in real Chrome with the unpacked extension and a real local ntfy relay.
# Needs: local ntfy on :8443 (TLS, mapped as ntfy.sh) + :8090, local "youtube" on :8444 (see tests/README.md).
import json, os, sys, subprocess, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
EXT = os.environ.get('EXT', os.path.join(ROOT, 'extension'))
RES = []
def rec(name, ok, note=''):
    RES.append([name, 'PASS' if ok else 'FAIL', note]); print(('PASS ' if ok else 'FAIL ') + name, note, flush=True)
def relay_latest(code):
    # decrypt with the same relay.js the phone uses
    out = subprocess.run(['node', '-e', "const R=require('%s/shared/relay.js');R.fetchLatest(process.argv[1],(u,o)=>fetch(u.replace(R.BASE,'http://127.0.0.1:8090/'),o)).then(d=>console.log(JSON.stringify(d)),e=>console.log(JSON.stringify({err:e.message})))" % ROOT, code], capture_output=True, text=True)
    return json.loads(out.stdout.strip() or 'null')
srv = subprocess.Popen(['python3', '-m', 'http.server', '8792', '-d', os.path.join(ROOT, 'sim', 'pages')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(0.8)
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), executable_path='/usr/bin/google-chrome', headless=True, args=[
        '--headless=new', '--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--ignore-certificate-errors', '--no-proxy-server', '--autoplay-policy=no-user-gesture-required',
        '--host-resolver-rules=MAP ntfy.sh 127.0.0.1:8443, MAP www.youtube.com 127.0.0.1:8444'])
    time.sleep(1.5); sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
    ev = lambda js: sw.evaluate(js)
    def tab_of(pg):
        return ev("chrome.tabs.query({}).then(ts=>ts.find(t=>t.url===%s).id)" % json.dumps(pg.url))
    def state(tid): return ev("chrome.scripting.executeScript({target:{tabId:%d},func:()=>window.__blink?window.__blink.state():null}).then(r=>r[0].result)" % tid)
    def code_of(pg): return (state(tab_of(pg)) or {}).get('code')
    errs = []
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); pg.goto('http://localhost:8792/article.html'); pg.wait_for_timeout(300)
    tid = tab_of(pg)
    # E1 + E2: the shortcut path (tab object without url) starts a beam and publishes encrypted details
    r = ev("toggle({id:%d})" % tid); pg.wait_for_timeout(700)
    c1 = code_of(pg); d = relay_latest(c1) if c1 else None
    rec('E1 Alt+B path starts beam (tab without url)', bool(r.get('ok') and r.get('on')), json.dumps(r))
    rec('E2 relay has the page (decrypted with the code from the screen)', bool(d and d.get('url', '').startswith('http://localhost:8792/article.html')), (d or {}).get('url', str(d)))
    st = state(tid); rec('E3 popup state says relay mode (Encrypted)', st and st.get('mode') == 'relay', json.dumps(st))
    ev("toggle({id:%d})" % tid); pg.wait_for_timeout(700)
    rec('E4 Alt+B again stops and removes every layer', pg.evaluate("document.querySelectorAll('blink-layer,blink-hud').length") == 0)
    # E5 Alt+B spam
    t = time.time()
    for i in range(31): ev("toggle({id:%d})" % tid)
    pg.wait_for_timeout(800)
    on = state(tid)['on']; layers = pg.evaluate("document.querySelectorAll('blink-layer').length")
    rec('E5 31x Alt+B spam ends ON with exactly one set of layers', on and layers == 2, 'on=%s layers=%d (%.1fs)' % (on, layers, time.time() - t))
    c_spam = code_of(pg); d = relay_latest(c_spam) if c_spam else None
    rec('E6 after spam the live code is on the relay', bool(d and d.get('url')), str(c_spam))
    ev("toggle({id:%d})" % tid)
    # E18 laptop CPU cost of beaming (main-thread task time per second, CDP metrics)
    cdp = ctx.new_cdp_session(pg); cdp.send('Performance.enable')
    def busy(sec):
        m0 = {m['name']: m['value'] for m in cdp.send('Performance.getMetrics')['metrics']}; pg.wait_for_timeout(int(sec * 1000))
        m1 = {m['name']: m['value'] for m in cdp.send('Performance.getMetrics')['metrics']}; return (m1['TaskDuration'] - m0['TaskDuration']) / sec * 1000
    idle = busy(3); ev("toggle({id:%d})" % tid); pg.wait_for_timeout(500); beam = busy(3); ev("toggle({id:%d})" % tid)
    rec('E18 beaming costs < 50 ms of main-thread time per second', beam - idle < 50, 'idle %.1f ms/s, beaming %.1f ms/s' % (idle, beam))
    # E7 two tabs get different codes
    pg2 = ctx.new_page(); pg2.on('pageerror', lambda e: errs.append(str(e))); pg2.goto('http://localhost:8792/yt.html'); pg2.wait_for_timeout(300); tid2 = tab_of(pg2)
    ev("toggle({id:%d})" % tid); ev("toggle({id:%d})" % tid2); pg.wait_for_timeout(700)
    ca, cb = code_of(pg), code_of(pg2)
    rec('E7 two tabs beaming get different codes, both on relay', ca and cb and ca != cb and relay_latest(ca) and relay_latest(cb), '%s %s' % (ca, cb))
    ev("toggle({id:%d})" % tid); ev("toggle({id:%d})" % tid2)
    # E8 YouTube details, seek republish, SPA navigation
    yt = ctx.new_page(); yt.on('pageerror', lambda e: errs.append(str(e))); yt.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ'); yt.wait_for_timeout(1500)
    ytid = tab_of(yt); ev("toggle({id:%d})" % ytid); yt.wait_for_timeout(900); cy = code_of(yt)
    d = relay_latest(cy); vt = yt.evaluate("document.querySelector('video').currentTime")
    ok = d and d.get('yt') and d['yt']['id'] == 'dQw4w9WgXcQ' and d['yt']['playing']
    rec('E8 YouTube: relay has video id, time, playing', bool(ok), json.dumps(d and d.get('yt')))
    if ok:
        pred = d['yt']['t'] + (time.time() * 1000 - d['ts']) / 1000
        rec('E9 YouTube time predicted from relay vs real video time', abs(pred - vt) < 0.5, 'drift %.2fs' % (pred - vt))
    yt.evaluate("document.querySelector('video').currentTime=73"); yt.wait_for_timeout(1200)
    d2 = relay_latest(cy); vt = yt.evaluate("document.querySelector('video').currentTime")
    pred = d2['yt']['t'] + (time.time() * 1000 - d2['ts']) / 1000 if d2 and d2.get('yt') else -99
    rec('E10 seek to 1:13 republishes within ~1 s', abs(pred - vt) < 0.6, 'relay says %.1fs, video at %.1fs' % (pred, vt))
    def count_msgs(code):
        out = subprocess.run(['node', '-e', "const R=require('%s/shared/relay.js');R.topicFor(process.argv[1]).then(t=>fetch('http://127.0.0.1:8090/'+t+'/json?poll=1&since=all')).then(r=>r.text()).then(x=>console.log(x.split('\\n').filter(l=>l.includes('\"message\"')).length))" % ROOT, code], capture_output=True, text=True)
        return int(out.stdout.strip() or -1)
    n0 = count_msgs(cy)
    for i in range(20): yt.evaluate("document.querySelector('video').currentTime=%d" % (10 + i * 3)); yt.wait_for_timeout(60)
    yt.wait_for_timeout(1500); n1 = count_msgs(cy)
    rec('E17 20 rapid seeks cost at most 3 relay publishes (ntfy.sh rate limit)', 0 < n1 - n0 <= 3, '%d publishes' % (n1 - n0))
    yt.evaluate("document.querySelector('video').pause()"); yt.wait_for_timeout(1300)
    d3 = relay_latest(cy); rec('E11 pause republishes playing=false', d3 and d3['yt']['playing'] is False)
    yt.evaluate("navTo('aaaaaaaaaaa')"); yt.wait_for_timeout(2200)
    d4 = relay_latest(cy); rec('E12 YouTube next video (SPA nav) republishes the new id', d4 and d4.get('yt', {}).get('id') == 'aaaaaaaaaaa', json.dumps(d4 and d4.get('yt')))
    ev("toggle({id:%d})" % ytid)
    # E13 chrome:// page refused cleanly
    r = ev("toggle({id:1,url:'chrome://settings'})"); rec('E13 chrome:// page refused with a message', r.get('ok') is False and 'Chrome' in r.get('reason', ''), r.get('reason'))
    # E14/E15 relay down -> offline mode; long URL offline must not crash
    subprocess.run(['pkill', '-STOP', '-x', 'ntfy'])
    lp = ctx.new_page(); lp.on('pageerror', lambda e: errs.append('long:' + str(e))); lp.goto('http://localhost:8792/article.html?' + 'q=' + 'x' * 180); lp.wait_for_timeout(300)
    ltid = tab_of(lp); ev("toggle({id:%d})" % ltid); lp.wait_for_timeout(6000)
    st = state(ltid); layers = lp.evaluate("document.querySelectorAll('blink-layer').length")
    alive = lp.evaluate("new Promise(r=>{const c=document.querySelector('blink-layer canvas');const a=c&&c.getContext('2d').getImageData(0,0,8,5).data.join();setTimeout(()=>{const b=c&&c.getContext('2d').getImageData(0,0,8,5).data.join();r(a!==b)},400)})")
    rec('E14 relay down -> offline mode', st and st.get('mode') == 'offline', json.dumps(st))
    rec('E15 offline + long URL (>116 chars) keeps beaming without errors', alive and not [e for e in errs if e.startswith('long:')], 'animating=%s errors=%s' % (alive, [e for e in errs if e.startswith('long:')][:1]))
    ev("toggle({id:%d})" % ltid); subprocess.run(['pkill', '-CONT', '-x', 'ntfy'])
    rec('E16 no page errors during all tests', not [e for e in errs if not e.startswith('long:')], str(errs[:2]))
    ctx.close()
srv.terminate()
json.dump(RES, open(os.path.join(ROOT, 'tests', 'last-extension.json'), 'w'), indent=1)
