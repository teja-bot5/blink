import os
ROOT=os.path.abspath(os.path.join(os.path.dirname(__file__),'..','..'))
# Render the real beam in Chrome at fixed times and save each 60 Hz display frame.
import sys, subprocess, time, os
from playwright.sync_api import sync_playwright
from PIL import Image
import io
amp=float(sys.argv[1]) if len(sys.argv)>1 else 0.035
page=sys.argv[2] if len(sys.argv)>2 else 'article'
mode=sys.argv[3] if len(sys.argv)>3 else 'relay'
srv=subprocess.Popen(['python3','-m','http.server','8765','-d',os.path.join(ROOT,'sim/pages')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
FR=os.path.join(os.path.dirname(os.path.abspath(__file__)),'frames')
os.makedirs(FR,exist_ok=True)
N=int(3.2*60)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--force-color-profile=srgb'])
    pg=b.new_page(viewport={'width':1280,'height':800})
    pg.goto('http://localhost:8765/'+page+'.html')
    pg.add_init_script("")
    pg.evaluate("window.chrome=window.chrome||{};chrome.runtime={getURL:p=>'http://localhost:8765/'+p,sendMessage:(m,cb)=>cb&&cb({ok:'%s'!=='offline'}),lastError:null}" % mode)
    pg.add_script_tag(path=os.path.join(ROOT,'extension/codec.js')); pg.add_script_tag(path=os.path.join(ROOT,'extension/beam.js'))
    pg.evaluate("a=>window.__blink.toggle(true,a)",amp)
    pg.wait_for_timeout(1200)  # let HUD settle
    print('CODE', pg.evaluate("window.__blink.state().code"), 'MODE', pg.evaluate("window.__blink.state().mode"), flush=True)
    pg.evaluate("()=>{document.querySelector('blink-hud').remove()}")
    for n in range(N):
        pg.evaluate("t=>window.__blink._step(t)", 1000+n*1000/60)
        png=pg.screenshot()
        Image.open(io.BytesIO(png)).convert('RGB').save(FR+'/%04d.png'%n) if n in (0,30) else None
        open(FR+'/%04d.rgb'%n,'wb').write(Image.open(io.BytesIO(png)).convert('RGB').tobytes())
    b.close()
srv.terminate(); print('captured',N)
