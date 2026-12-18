import http.server,ssl,os,subprocess
D='/tmp/ytstub'; os.makedirs(D,exist_ok=True)
import shutil; shutil.copy(os.path.join(os.path.dirname(os.path.abspath(__file__)),'ytstub.html'),D+'/index.html')
if not os.path.exists(D+'/v.webm'): subprocess.run(['ffmpeg','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=640x360:rate=30','-t','120','-c:v','libvpx','-b:v','300k',D+'/v.webm'],check=True)
if not os.path.exists(D+'/c.pem'): subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-keyout',D+'/k.pem','-out',D+'/c.pem','-days','30','-subj','/CN=www.youtube.com'],check=True,capture_output=True)
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s,*a,**k): super().__init__(*a,directory=D,**k)
    def log_message(s,*a): pass
    def send_head(s):
        if not s.path.startswith('/v.webm'): s.path='/index.html'
        return super().send_head()
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8444),H)
ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.load_cert_chain(D+'/c.pem',D+'/k.pem');srv.socket=ctx.wrap_socket(srv.socket,server_side=True)
srv.serve_forever()
