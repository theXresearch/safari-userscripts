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
# DASH: 번호·시간표 방식, 번호·길이 방식, 파일 하나(범위) 방식, 두 구간(Period)
V2="-f lavfi -i testsrc2=s=320x180:r=25:d=20 -f lavfi -i testsrc2=s=640x360:r=25:d=20 -f lavfi -i sine=440:r=48000:d=20 -map 0:v -map 1:v -map 2:a -c:v libx264 -g 50 -keyint_min 50 -sc_threshold 0 -c:a aac -f dash -seg_duration 2 -adaptation_sets"
mkdir -p dtl dnum done dper subs
ffmpeg -v error -y $V2 "id=0,streams=v id=1,streams=a" -use_timeline 1 -use_template 1 dtl/m.mpd
ffmpeg -v error -y $V2 "id=0,streams=v id=1,streams=a" -use_timeline 0 -use_template 1 dnum/m.mpd
ffmpeg -v error -y $V2 "id=0,streams=v id=1,streams=a" -single_file 1 done/m.mpd
node -e '
const fs=require("fs");
// 파일 하나 + BaseURL만 (SegmentBase, 주문형 DASH에서 흔함)
const st=fs.readdirSync("done").filter(x=>/\.(m4s|mp4)$/.test(x)).sort();
fs.mkdirSync("dbase",{recursive:true}); st.forEach(x=>fs.copyFileSync("done/"+x,"dbase/"+x.replace(/\.m4s$/,".mp4"))); const n=st.map(x=>x.replace(/\.m4s$/,".mp4"));
fs.writeFileSync("dbase/m.mpd",`<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT20.0S"><Period><AdaptationSet contentType="video"><Representation id="v0" mimeType="video/mp4" width="320" height="180" bandwidth="200000"><BaseURL>${n[0]}</BaseURL><SegmentBase/></Representation><Representation id="v1" mimeType="video/mp4" width="640" height="360" bandwidth="500000"><BaseURL>${n[1]}</BaseURL><SegmentBase/></Representation></AdaptationSet><AdaptationSet mimeType="audio/mp4" lang="ko"><Representation id="a" bandwidth="69000"><BaseURL>${n[2]}</BaseURL><SegmentBase/></Representation></AdaptationSet><AdaptationSet mimeType="text/vtt" lang="ko"><Representation id="s" bandwidth="100"><BaseURL>../subs/ko.vtt</BaseURL></Representation></AdaptationSet></Period></MPD>`);
const m=fs.readFileSync("dtl/m.mpd","utf8"),per=/<Period[\s\S]*<\/Period>/.exec(m)[0].replace(/<Period[^>]*>/,"<Period>"),P=k=>per.replace(/<Period>/,`<Period id="${k}" duration="PT20S"><BaseURL>../dtl/</BaseURL>`);
fs.writeFileSync("dper/m.mpd",m.replace(/<Period[\s\S]*<\/Period>/,P(0)+P(1)).replace(/mediaPresentationDuration="[^"]*"/,`mediaPresentationDuration="PT40S"`));
fs.mkdirSync("drm",{recursive:true}); fs.writeFileSync("drm/m.mpd",m.replace(/(<Representation )/,`<ContentProtection schemeIdUri="urn:mpeg:dash:mp4protection:2011" value="cenc"/>$1`));
// 자막: 한국어·영어 (HLS 조각, MPEG 시각 표시 포함) + 파일 하나
const t=s=>new Date(s*1000).toISOString().slice(11,23),cue=(a,b,x)=>`${t(a)} --> ${t(b)} line:90%\n${x}\n`,L={ko:["안녕하세요 &amp; 반갑습니다","<i>두 번째</i> 줄\n이어지는 줄","마지막 자막"],en:["Hello","Second line","Last"]},T=[[1,3],[9.5,12],[17,19]];
for(const l of ["ko","en"]){fs.writeFileSync(`subs/${l}.vtt`,"WEBVTT\n\n"+T.map((c,i)=>cue(...c,L[l][i])).join("\n"));
 for(let k=0;k<2;k++)fs.writeFileSync(`subs/${l}${k}.vtt`,"WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:"+Math.round(PTS()*90000)+",LOCAL:00:00:00.000\n\n"+T.map((c,i)=>[c,i]).filter(([c])=>c[1]>k*10&&c[0]<k*10+10).map(([c,i])=>cue(...c,L[l][i])).join("\n"));
 fs.writeFileSync(`subs/${l}.m3u8`,`#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\n${l}0.vtt\n#EXTINF:10,\n${l}1.vtt\n#EXT-X-ENDLIST`);}
fs.writeFileSync("subs/en.srt",T.map((c,i)=>`${i+1}\n${t(c[0]).replace(".",",")} --> ${t(c[1]).replace(".",",")}\n${L.en[i]}\n`).join("\n"));
fs.writeFileSync("subs/thumb.vtt","WEBVTT\n\n"+cue(0,10,"sprite.jpg#xywh=0,0,160,90")+"\n"+cue(10,20,"sprite.jpg#xywh=160,0,160,90"));
fs.writeFileSync("subs/master.m3u8",`#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="English",LANGUAGE="en",URI="en.m3u8"\n#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="한국어",LANGUAGE="ko",URI="ko.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=300000,RESOLUTION=320x180,SUBTITLES="s"\n../h264/i.m3u8\n`);
function PTS(){return +require("child_process").execFileSync("ffprobe",["-v","error","-show_entries","format=start_time","-of","csv=p=0","h264/i0.ts"]).toString();}
'
ffmpeg -v error -y -i h264/i.m3u8 -c copy -movflags +faststart subs/plain.mp4
