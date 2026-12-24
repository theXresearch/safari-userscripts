#!/bin/sh
# YouTube식 조각 영상 만들기 (형식별 파일 하나: 머리 + 5초 조각). 사용: sh make-yt.sh 폴더
set -e; mkdir -p "$1"; cd "$1"
F="-movflags +frag_keyframe+empty_moov+default_base_moof+omit_tfhd_offset"
v() { ffmpeg -v error -y -f lavfi -i "$1=s=$2:r=25:d=$3" -pix_fmt yuv420p -c:v libx264 -profile:v high -g 125 -keyint_min 125 -sc_threshold 0 -preset ultrafast -b:v "$5" $F "$4"; }
a() { ffmpeg -v error -y -f lavfi -i "sine=$1:r=44100:d=$2" -c:a aac -b:a 128k -movflags +empty_moov+default_base_moof -frag_duration 9900000 "$3"; }
v testsrc2 640x360 120 360.mp4 300k; v testsrc2 1280x720 120 720.mp4 1500k; v testsrc2 1920x1080 120 1080.mp4 4000k
a 440 120 orig.mp4; a 880 120 dub.mp4; v testsrc 640x360 6 ad.mp4 300k; a 300 6 ada.mp4
v testsrc2 1080x1920 12 s1080.mp4 3000k; a 500 12 sorig.mp4
# 표지 시험용 그림: 가운데 정사각형만 초록 (16:9), 위아래 검은 띠 (4:3)
ffmpeg -v error -y -f lavfi -i "color=red:s=1280x720,drawbox=280:0:720:720:green:fill" -frames:v 1 max.jpg
ffmpeg -v error -y -f lavfi -i "color=blue:s=640x360,pad=640:480:0:60:black" -frames:v 1 sd.jpg
ffmpeg -v error -y -f lavfi -i "color=yellow:s=600x600" -frames:v 1 art.jpg
