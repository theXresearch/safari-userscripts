#!/bin/sh
# 까다로운 영상 만들기: HEVC·MP3·AC3·중간 광고(끊김)·따로 온 소리(fMP4)·되감기는 시각. 사용: sh make-hard.sh 폴더
set -e; mkdir -p "$1"; cd "$1"
V="-f lavfi -i testsrc2=s=320x180:r=25:d=20 -f lavfi -i sine=440:r=48000:d=20"; H="-hls_time 2 -hls_playlist_type vod"
mkdir -p h264 hevc mp3 ac3 ad disc sep many
ffmpeg -v error -y $V -c:v libx264 -g 50 -c:a aac $H h264/i.m3u8
ffmpeg -v error -y $V -c:v libx265 -x265-params log-level=none:keyint=50:min-keyint=50 -c:a aac $H hevc/i.m3u8
ffmpeg -v error -y $V -c:v libx264 -g 50 -c:a libmp3lame $H mp3/i.m3u8
ffmpeg -v error -y $V -c:v libx264 -g 50 -c:a ac3 $H ac3/i.m3u8
ffmpeg -v error -y -f lavfi -i testsrc=s=640x360:r=30:d=6 -f lavfi -i sine=880:r=44100:d=6 -c:v libx264 -g 60 -c:a aac $H ad/i.m3u8
ffmpeg -v error -y $V -map 0:v -map 1:a -c:v libx264 -g 50 -c:a aac $H -hls_segment_type fmp4 -var_stream_map "v:0,agroup:a a:0,agroup:a" -master_pl_name master.m3u8 -hls_fmp4_init_filename 'init_%v.mp4' sep/s%v.m3u8
node -e '
const fs=require("fs"),L=d=>fs.readFileSync(d+"/i.m3u8","utf8").split("\n"),seg=(d,p)=>{const l=L(d),o=[];l.forEach((x,i)=>{if(x.startsWith("#EXTINF"))o.push(x,"../"+d+"/"+l[i+1].trim());});return o;};
const m=seg("h264"),a=seg("ad"),D="#EXT-X-DISCONTINUITY",H=["#EXTM3U","#EXT-X-TARGETDURATION:3"],E=["#EXT-X-ENDLIST"];
fs.writeFileSync("disc/i.m3u8",[...H,...m.slice(0,10),D,...a,D,...m.slice(10),...E].join("\n"));
fs.writeFileSync("many/i.m3u8",[...H,...[].concat(...Array.from({length:6},(_,k)=>m.map(x=>x.startsWith("#")?x:x+"?"+k))),...E].join("\n"));'
