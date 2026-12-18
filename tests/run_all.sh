#!/bin/sh
# Full local suite (Linux). Needs: node, python3 + playwright, google-chrome, ffmpeg, a local ntfy binary (NTFY=path).
# Starts a real ntfy relay (TLS, mapped to ntfy.sh inside Chrome) and a stand-in YouTube page, makes fresh
# camera videos from real beams, then runs every suite. Results land in tests/last-*.json.
set -e; cd "$(dirname "$0")/.."; R=/tmp/blinkrelay; mkdir -p $R
NTFY=${NTFY:-/tmp/relay/ntfy}
[ -f $R/cert.pem ] || openssl req -x509 -newkey rsa:2048 -nodes -keyout $R/key.pem -out $R/cert.pem -days 30 -subj "/CN=ntfy.sh" -addext "subjectAltName=DNS:ntfy.sh" 2>/dev/null
cat > $R/start.sh <<EOS
#!/bin/sh
pkill -x ntfy; sleep 0.3
cd $R && nohup $NTFY serve --listen-http :8090 --listen-https :8443 --cert-file cert.pem --key-file key.pem --base-url https://ntfy.sh --cache-file $R/cache.db --cache-duration \${DUR:-12h} --visitor-request-limit-burst 1000 --visitor-message-daily-limit 1000000 --visitor-topic-creation-limit-burst 10000 > $R/ntfy.log 2>&1 &
sleep 1
EOS
chmod +x $R/start.sh; $R/start.sh
pgrep -f "srv.py" >/dev/null || (cd tests/e2e && nohup python3 ytstub.py >/dev/null 2>&1 &); sleep 1
node tests/test.js && node tests/deep.test.js
RESTART_CMD=$R/start.sh node tests/relay.int.js || true
node tests/matrix.js ${SEEDS:-12} tests/last-matrix.json || true
python3 tests/e2e/extension_test.py || true
cam() { sh tests/render/make_cam.sh "$1" "$2" "$3" ${4:-2} ${5:-2.0} ${6:-0.7} ${7:-60} 2>/dev/null | awk '{print $2}'; }
W1=$(cam article relay /tmp/c_web.y4m); W2=$(cam article relay /tmp/c_late.y4m); Y=$(cam yt relay /tmp/c_yt.y4m); M=$(cam yt relay /tmp/c_miss.y4m)
cam article offline /tmp/c_off.y4m >/dev/null
F=$(cam article relay /tmp/c_far.y4m 3 2.0 0.25 60); S=$(cam yt relay /tmp/c_30.y4m 4 3.0 0.5 30)
[ -f /tmp/c_none.y4m ] || cp /tmp/cam_none.y4m /tmp/c_none.y4m
CAM_WEB=/tmp/c_web.y4m CODE_WEB=$W1 CAM_LATE=/tmp/c_late.y4m CODE_LATE=$W2 CAM_YT=/tmp/c_yt.y4m CODE_YT=$Y CAM_MISS=/tmp/c_miss.y4m CAM_FAR=/tmp/c_far.y4m CODE_FAR=$F CAM_30=/tmp/c_30.y4m CODE_30=$S CAM_OFF=/tmp/c_off.y4m CAM_NONE=/tmp/c_none.y4m python3 tests/e2e/app_test.py || true
