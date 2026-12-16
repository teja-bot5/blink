#!/bin/sh
# Builds Blink.apk without the Android SDK: apktool (aapt + smali) -> align -> v1/v2/v3 sign
set -e; cd "$(dirname "$0")"
rm -rf app/assets/www && mkdir -p app/assets/www/fonts
cp ../receiver/index.html ../receiver/app.js ../receiver/codec.js ../receiver/decoder.js ../receiver/relay.js ../receiver/worker.js ../receiver/manifest.json ../receiver/icon.png app/assets/www/
cp ../receiver/fonts/*.woff2 app/assets/www/fonts/
java -jar /home/claude/tools/node_modules/apktool-jar/bin/apktool_2.4.1.jar b app -o unsigned.apk -f 2>&1 | grep -v Picked
python3 align.py unsigned.apk aligned.apk
node sign.mjs
