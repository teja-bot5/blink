#!/bin/sh
# Builds Blink.apk without the Android SDK: apktool (aapt + smali) -> align -> v1/v2/v3 sign.
# Needs: java, python3, node, and `npm ci` in this folder. Signing key: keys/key.pem + keys/cert.pem,
# or the env vars BLINK_KEY_PEM / BLINK_CERT_PEM (used by CI).
set -e; cd "$(dirname "$0")"
[ -d node_modules ] || npm ci --silent
rm -rf app/assets/www && mkdir -p app/assets/www/fonts
cp ../app/index.html ../app/app.js ../app/codec.js ../app/decoder.js ../app/relay.js ../app/worker.js ../app/manifest.json ../app/icon.png app/assets/www/
cp ../app/fonts/*.woff2 app/assets/www/fonts/
java -jar node_modules/apktool-jar/bin/apktool_2.4.1.jar b app -o unsigned.apk -f 2>&1 | grep -v Picked
python3 align.py unsigned.apk aligned.apk
node sign.mjs
rm -f unsigned.apk aligned.apk
