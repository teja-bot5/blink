#!/bin/sh
# make_cam.sh <page> <relay|offline> <out.y4m> [seed shake fill fps]: real Chrome beam -> hand-held camera model -> fake-camera video
set -e; D=$(dirname "$0"); rm -rf "$D/frames"
python3 "$D/capture.py" 0.035 "$1" "$2" | grep CODE
OUT=/tmp/cam_$$.rgb node "$D/mkvideo.js" ${4:-2} ${5:-2.0} ${6:-0.7} ${7:-60} >/dev/null
ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s 320x240 -r ${7:-60} -i /tmp/cam_$$.rgb -vf scale=640:480 -pix_fmt yuv420p "$3"; rm -f /tmp/cam_$$.rgb
