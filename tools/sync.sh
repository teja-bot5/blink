#!/bin/sh
# shared/ is the source of truth for the codec, decoder and relay. Copy it into the app and the extension.
set -e; cd "$(dirname "$0")/.."
cp shared/codec.js shared/decoder.js shared/relay.js app/
cp shared/codec.js shared/relay.js extension/
echo "synced shared/ -> app/, extension/"
