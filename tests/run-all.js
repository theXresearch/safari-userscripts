// 모든 시험을 차례로 실행하고, 각 시험의 출력에 '기대하는 결과'가 들어 있는지 확인
// 실행: node tests/run-all.js   (필요: npm i && npx playwright install chromium)
const { execFileSync } = require('child_process');
const path = require('path');

// 시험 파일 → 출력에 반드시 있어야 하는 내용
const EXPECT = {
  // ── YouTube ──
  pw_phase1: [/initial PR keys: videoDetails/, /fetch player pruned: \{"streamingData"/, /SB url uses prefix: true/,
              /player log: audio en-orig \| play \| seek 20/, /marks on progress bar: 1/, /errors: \[\]/],
  pw_settings: [/buttons: PiP,240p,1\.25x,⬇,🚫,⚙/, /chan speeds: \{"강의채널":1\.5\}/, /other channel label: 1\.25x/,
                /back to 강의채널 label: 1\.5x/, /after off: like= inline endcard= block/, /errors: \[\]/],
  pw_phase3: [/gear label: 🌙 영상 끝/, /SB refetch cats: \["selfpromo"/, /sleep end → cmds: 1 pause \| gear after: ⚙/,
              /double-tap cmds: .*seek:90.*seek:110/, /web fs double-tap: left→ 90 \| right x2→ 110 \| middle exits fs: true → false/, /errors: \[\]/],
  pw_phase4: [/✓ 광고 일정 1건 제거/, /✓ 원래 음성으로 바꿈/, /✓ 자막 켬: 한국어/, /✓ 화면 구조 정상/, /버전 2026\.12\.29\.1/,
              /shorts link click → \/watch\?v=SHORTSID001/, /open shorts URL → \/watch\?v=SHORTSID002/,
              /✓ 실드 켜짐 · 막은 광고 창·이동 1번/, /지운 광고 1개/, /dark after off: false/, /open from 🚫 bar event: true/, /errors: \[\]/],
  pw_unstick: [/켬 처음·내림·맨위·댓글창·닫음: 48 -52 48 48 48 \| errors: \[\]/, /끔 처음·내림·맨위·댓글창·닫음: 48 48 48 48 48 \| errors: \[\]/],
  'pw_unstick@webkit': 'pw_unstick',
  pw_block: [/^시청 목록: a숨김 b보임 c숨김 d보임/m, /^신호: 1건 token=TOK_CHAN_A auth=true/m, /^취소: a보임 c보임/m, /^홈: a숨김 b보임 · Shorts카드 보임/m, /^채널 화면: a보임/m, /^Shorts: 첫 편 그대로 true · 막은 채널 넘김 [1-9]/m, /^끔: a보임 · 버튼 false/m, /^막대: 시청 268 .*남음 .*· Shorts 바닥 700\/700/m, /errors: \[\]/],
  'pw_block@webkit': 'pw_block',
  pw_fshome: [/^normal: 영상 1개 · 안에 있음 true · 48~268 /m, /^twice: 영상 1개 · 안에 있음 true · 48~268 /m, /^rebuilt: 영상 1개 · 안에 있음 true · 48~268 /m, /^newvideo: 영상 1개 · 안에 있음 true · 48~268 /m, /^stray: 영상 1개 · 안에 있음 true · 48~268 /m, /^old copy: 영상 1개 · 안에 있음 true · 48~268 /m, /errors: \[\]/],
  'pw_fshome@webkit': 'pw_fshome',
  pw_swipeback: [/short drag 80px: .*after: \/watch \| transform none/, /sideways drag: .*still \/watch/, /long drag 320px: .*after: \/ \| home visible: true/, /errors: \[\]/],
  pw_ytmenu: [/menu: 자동 \| 1080p/, /after pick: quality::hd720/, /speed menu: .*✓ 1\.25x/],
  pw_fetchdates: [/모은 게시일: \{"NEWVIDEO001":"2일 전"\}/],
  pw_avatar: [/목록 로고: 숨김 \| 시청화면 채널 로고: 숨김 \| 영상 썸네일: 보임/],
  pw_chipreal: [/내렸다 다시 올림: 제목 \d+ → 제목 보임/],
  test_fsbar: [/막대 표시: 5:00 \/ 10:00/],
  test_gesture: [/YouTube 이동 → 130초/, /밀기 직후 탭 → 조작 막대 안 뜸/],
  test_fresh: [/1회차.*보임: abce\n/, /2-1.*보임: \(없음\)/, /4회차.*보임: fgz/, /8일 뒤.*보임: abcde/, /errors: \[\]/],
  pw_speed: [/tidy: 옆 상자 none · 다른 화면 block/, /pick caption: 모든 Shorts에 기억 → 0\.75 0\.75x/, /next short other channel: 0\.75 0\.75x/, /third short: 0\.75 \| chan map: null/,
             /own menu 2x kept: 2 2x/, /watch default: 1\.25/, /→ 1\.75 \| map: \{"강의":1\.75\} \| shorts: 0\.75/, /other channel: 1\.25 \| back: 1\.75/,
             /list: 채널 \/ 채널•3일 전 \/ reused: 채널•1년 전 \| app btn: none/, /errors: \[\]/],
  test_media: [/YT\.play, YT\.pause, YT\.next/, /화면 꺼짐 → 즉시 명령: 다음 영상/],
  test_pip: [/다시 누름 → PiP→inline/],
  pw_ytsave: [/^sheet: .*내 영상: 시험 \/ 1편 · 길이 2:00 \| ★ 1080p · 약 59MB \| 720p/m, /시청 기능 꺼짐: true/, /^1080p: done .*1920x1080\[3000\]\+aac\[5169\] dur=120 errors=0 원본과 같음: 화면 true 소리 true \| 남은 조각 0$/m,
              /끝난 화면: .*✓ 저장했습니다 — 파일 앱의 Downloads 폴더/, /저절로 돌아옴: 새로고침 없음 true \| 소리·화질 되돌림: true true medium/, /돌아옴: \/watch\?v=abcdefghijk \| 버튼 줄: true \| 받기 모드 끝: true \| 화질 설정 되돌림: 240/, /^ad\+dub\+resume\+lost 720p: done .*1280x720\[3000\]\+aac\[5169\] .*화면 true 소리 true \| 남은 조각 0$/m,
              /^audio only: done .* aac\[5169\]\+mjpeg720x720\[1\] .*소리 true/m,
              /^music topic: done .*곡=Dynamite 가수=BTS 앨범=BE 연도=2020 표지=720x720 초록 소리 같음=true\n.*\[음악으로 받을까요.*🎵 음악으로 받기 · 약 1\.8MB \| BTS – Dynamite \| ★ 1080p.*\n.*사진 앱 줄: false/m,
              /^music panel: done .*곡=밤편지 가수=아이유 앨범=Palette 연도=- 표지=600x600 노랑/m, /^music title: done .*곡=옛사랑 가수=이문세 .*표지=360x360 파랑/m, /^music\.youtube\.com: done .*곡=Dynamite 가수=BTS .*소리 같음=true\n.*이 곡을 받을까요/m, /음악 화면으로 저절로: https:\/\/music\.youtube\.com\/watch\?v=abcdefghijk&list=PL1&ytm true \| 낮은 화질 안 남음: null auto/, /^music fallback: done .*소리 같음=true/m, /받은 곳: m\.youtube\.com/, /돌아온 곳: https:\/\/music\.youtube\.com\/watch\?v=MUSICBAD001/, /^shorts: done .*1080x1920\[300\]\+aac\[518\] .*화면 true 소리 true/m, /자동으로 이어감: true, 다른 탭에서는: pause/, /^closed midway: done .*화면 true 소리 true/m,
              /^stuck: error .*더 보내지 않음/m, /^stuck → retry: done .*화면 true 소리 true/m, /저전력 모드 → 누를 것 없음: true/, /정말 막혔을 때만 시작 버튼: true/, /^needs tap: done .*화면 true 소리 true/m, /^buffer full \+ tap: done .*화면 true 소리 true/m, /^hls address: done .*errors=0/m,
              /^not allowed: error .*로그인하여/m, /^live: .*실시간 방송은/m, /^save failed: 같은 방법 되풀이: 0 \| 공유: .*\.mp4:video\/mp4:files \| 더 묻지 않음: true \| 돌아간 곳: \/shorts\/SHORTSID001/m, /saved again: 1 \| 지워지지 않음: 1/, /old question gone: true 0/, /sheet has re-save: true \| .*\.mp4:video\/mp4:files/, /^photos: .*\.mp4:video\/mp4:files \| 한 번 누르면 끝: true \| 돌아간 곳: \/shorts\/SHORTSID001 \| 10분 뒤 자동 정리 예약: true/m, /errors: \[\]/],
  'pw_ytsave@webkit': 'pw_ytsave',
  pw_shortsad: [/다음 편 목록: SHORT000001,SHORT000002 \| SHORT000001,SHORT000002 \| SHORT000001,SHORT000002 \| 이어보기 true/, /묶음 응답: videoDetails \| 미리 받기: videoDetails/, /유료 광고 포함: 0 \| 제목에 광고: 0 \| 잠깐 남은 글자: 0/,
                /스폰서 → 넘김: 1/, /상태: ✓ Shorts 사이 광고 .*1개 넘김/, /끄면 그대로: AD000000001,SHORT000001/, /끄면 안 넘김: 0/, /errors: \[\]/],
  'pw_shortsad@webkit': 'pw_shortsad',
  // YouTube가 바뀐 경우를 일부러 만들어 시험 (이름·조종 기능·주소·광고 이름·형식)
  pw_ytchange: [/^names\+api gone: done h264360\[3000\]\+aac\[5169\] .* true true/m, /^api ignored: done h264360\[3000\]\+aac\[5169\] .* true true \(\d\d?초\)/m, /^hidden player: done .* true true/m, /^address moved: done h2641080\[3000\].* true true/m,
                /^ad same shape: done h2641080\[3000\]\+aac\[5169\] .* true true/m, /^ad renamed: done h2641080\[3000\]\+aac\[5169\] .* true true/m, /^only av1: done av1360\[3000\]\+aac\[5169\] .* true true/m, /^only webm: done vp9360\[3000\]\+opus\[\d+\] dur=120 errors=0 원본과 같음: true/m,
                /^drm: error .*보호된\(DRM\)/m, /^rules before: newAdName,videoDetails$/m, /^rules new name: videoDetails$/m, /^rules broken: newAdName,videoDetails \| 화면 정상: true$/m, /errors: \[\]/],
  'pw_ytchange@webkit': 'pw_ytchange',
  pw_topbar: [/폭 393: 겹침 없음 true · 가운데 true/, /폭 302: 겹침 없음 true · 가운데 true/],
  // YouTube Music: 화면을 건드리지 않음 (재생 화면이 밀리거나, 접은 뒤 배경이 남아 누름을 막지 않게)
  pw_music: [/폭 393 재생 화면: 열림 true · 맨 위 0 · 스크롤 420 · 아래 탭 줄이 제자리 true · 접기 단추 보임 true · 앨범 그림 visible \| 고친 요소 0 \/ 0/, /폭 393 노래\/동영상 단추가 있을 때: kr-save,kr-set 겹침 0 · 화면 안 true · 가운데 true/,
             /폭 375 노래\/동영상 단추가 있을 때: kr-save,kr-set 겹침 0 · 화면 안 true · 가운데 true/, /폭 393 접은 뒤: 목록,목록,목록 · 버튼 줄 hidden · 숨은 그림 hidden · 목록 그림 visiblevisible/, /폭 393 3초 뒤: 목록,목록,목록 \| 고친 요소 0 \/ 0/, /폭 393 다른 노래: 1번 · true/,
             /속도 기본: 1 \| 화질 고정 지움: null/, /다음 곡: 1\.5 \| 1\.5 null null/, /잠금 화면 제목: site/, /안 넘어가면: next-button/, /권유 창: ytmusic-mealbar-promo-renderer:닫기 \| 내가 연 창은 그대로 true/, /errors: \[\]/],
  'pw_music@webkit': 'pw_music',
  pw_multi: [/버튼: ⬇ 여러 곡 받기 \| .*가리지 않음: true/, /끝까지 읽음: 내 목록: 7080 .*9곡 · .*⬇ 8곡 받기 \| 제자리로: 0/, /듣던 곡 멈춤: true \| 작은 창: 1/,
             /^zip: .*1개 · 검사 이상 없음 · 7곡 \[AC DC 시험\.m4a, 거리에서\.m4a, 기다려줘\.m4a, 나의 노래\.m4a, 사랑이라는 이유로 \(2\)\.m4a, 사랑이라는 이유로\.m4a, 이등병의 편지\.m4a\] 소리 같음 7 · 이름표 AC\/DC: 시험\?\/김광석\/-\/- ; 이등병의 편지\/김광석\/다시부르기 1\/1993/m,
             /⚠ \| 너에게 — .*재생할 수 없음.*화면이 바뀌지 않음: true \| 창 치움: true/, /따로 저장: true (.*\.m4a true,?){7}/, /다시 열면: 8곡은 받은 곡 .*⬇ 1곡 받기/, /저장 안 함: true/, /다시 열면: ▶ 받던 곡 이어받기 \d\/9/, /먼저 저장: .* 검사 이상 없음 · (\d)곡 .*소리 같음 \1/,
             /임시 파일 정리: 작업 0 조각 0/, /저장이 끊긴 뒤: 📁 받은 1곡 저장하기/, /직접 저장: .* true$/m, /창이 막히면: .*\[\d\/3\].*화면을 옮김: true\nzip: .*3곡 .*소리 같음 3/, /돌아옴: https:\/\/music\.youtube\.com\/playlist\?list=PL1 ⬇ 여러 곡 받기 null/,
             /기능이 없어져도 zip: .*3곡 .*소리 같음 3/, /끄면: 없음/, /목록 버튼 없음: 없음/, /대기열: .*재생 대기열 \| 모두 선택 .*이어지는 추천곡/, /설정: true 여러 곡 받기: /, /끈 뒤 ⬇: true (?!.*여러 곡 고르기)/,
             /nolink: ⬇ 여러 곡 받기\n.*6곡.*사랑이라는 이유로 \| 김광석 · 0:12/, /renamed: ⬇ 여러 곡 받기\n.*6곡.*사랑이라는 이유로 \| 김광석 · 0:12/, /홈: .*빠른 선택 \| 모두 선택.*나만을 위한 인기 급상승 곡 \| 모두 선택/, /묶음 고르기: ⬇ 4곡 받기/, /errors: \[\]/],
  'pw_multi@webkit': 'pw_multi',
  // ── 일반 사이트 ──
  pw_save: [/Q sheet: .*하녀 2026 · 길이 0:20 \| 영상 받기 · 0:20/, /Q2 sheet: .*길이 0:40/, /P photos bar: true true \| shared: .*\.mp4:video\/mp4.* \| asked again: false \| jobs left: 0/, /A one tap → auto saved: true \| codecs=h264\+aac h=360 dur=20 decode=ok/, /A name: 샘플 영화 ABC-123 정식 제목\.mp4 \| saved line: true \| already: true/, /A2 default ★: true/,
            /A2 other quality: true \| .*h=240 dur=20 decode=ok/, /A3 temp files auto-deleted → jobs left: 0/,
            /B enc\/index\.m3u8: true .*dur=20 decode=ok/, /C enc2\/index\.m3u8: true .*dur=20 decode=ok/, /D fm\/index\.m3u8: true .*dur=20 decode=ok/,
            /E big\.mp4: true \| same bytes: true/, /F norange\/big\.mp4: true \| same bytes: true/, /G nocors via GM: true gm calls: 1\d .*decode=ok/,
            /H after reload: [1-8]\d% .*shows 멈춤 \| resumed\+saved: true .*dur=20 decode=ok/, /H2 auto resume\+save: true .*dur=20 decode=ok/,
            /K queue: true \| both saved: 2 \| init\.mp4 hidden: true/, /L low space: 저장 공간 부족.* \| jobs: 0/,
            /M long name bytes<=200: true \| no slash: true/, /M after clean-all jobs: 0/,
            /I iframe media listed: true \| settings shown: true/, /J no converter: true fmt=ts \| .*decode=ok/, /N main only: true \| others folded: true/, /N one tap picks watched: true \| .*h=240 dur=20 decode=ok/, /N others shown on tap: true/, /errors: \[\]/],
  pw_save2: [/^h264: done 10\/10 files=1 .*h264\[500\]\+aac\[939\] dur=20 errors=0$/m, /^hevc: done .*hevc\[500\]\+aac\[939\] dur=20 errors=0$/m, /^mp3: done .*h264\[500\]\+mp3\[835\] dur=20 errors=0$/m,
             /^ac3: done .*h264\[500\]\+ac3\[625\] dur=20 errors=0$/m, /^disc: done .*h264\[500\]\+aac\[939\] dur=20 errors=0 광고-6$/m, /^many: done .*h264\[3000\]\+aac\[5634\] dur=121 errors=0$/m,
             /^sep: done 21\/21 files=1 .*h264\[500\]\+aac\[939\] dur=20 errors=0$/m, /only output left = 1/, /^audio only: done .* aac\[939\] dur=20 errors=0$/m, /expired → same list: done .*errors=0/,
             /expired → waits: 영상 주소가 만료됨/, /replay → resumes: done .*errors=0 \| 다시 받은 조각: 6/, /busy server: done .*errors=0 \| refused some: true/, /reload while merging: done .*다시 받은 조각: 0/,
             /died twice while merging: done .*두 번 꺼짐/, /html instead of video: error/, /after cancel still there: true \| after save asks again: false \| file kept for now: 1/, /errors: \[\]/],
  'pw_save2@webkit': 'pw_save2',
  pw_save3: [/^dash timeline: done h264360\[500\]\+aac\[939\] dur=20 errors=0$/m, /^dash number 180p: done h264180\[500\]\+aac\[93[89]\] dur=20 errors=0$/m, /^dash list ranges: done h264360\[500\]\+aac\[939\] dur=20 errors=0 ranges$/m,
             /^dash single file: done h264360\[500\]\+aac\[939\] dur=20 errors=0 mov_text\/kor\*.* ranges$/m, /^dash two periods: done h264360\[1000\]\+aac\[18\d\d\] dur=40 errors=0$/m, /^dash audio only: done aac\[939\] dur=20/m,
             /^dash drm: 받을 수 없음 \| 보호된 영상/m, /^hls subs: done .*errors=0 mov_text\/kor\*\{1 01,000 --> 03,000 .*안녕하세요 & 반갑습니다.*17,000 --> 19,000.*\} mov_text\/eng\{.*Second line/m,
             /^side track \+ thumbs: done .*mov_text\/kor\*\{[^}]*마지막 자막[^}]*\}$/m, /^mp4 file \+ srt: done .*errors=0 mov_text\/.*Hello/m, /^broken sub keeps video: done h264180\[500\]\+aac\[939\] .*자막오류/m, /errors: \[\]/],
  'pw_save3@webkit': 'pw_save3',
  'pw_save@webkit': 'pw_save',
  'pw_save@webkit-private': 'pw_save',
  pw_nativefs: [/with Safari bars: pseudo=true native=1 seekbar=none hint=영상을 탭하면 전체화면/, /no Safari bars: pseudo=true native=0 seekbar=flex hint=$/m],
  pw_shield: [/shield on → url: https:\/\/missav\.test\/ popups: \[\]/, /real link → https:\/\/news\.example\.org/],
  pw_all: [/cam video removed: true/, /landscape: player kw-fs/],
  pw_cam: [/cams=0 camwrap=none preview=true/],
  pw_hdr: [/quick rotate back: hdr:visible/],
  pw_hdr2: [/hdr:block live:none m3u8:block/],
  pw_m3u8: [/popup opened: \[ 'https:\/\/wiselife\.blog/, /navigated to: https:\/\/wiselife\.blog/],
  pw_q: [/picked → label 480p plyr q=480/, /outside click closes: true/],
  pw_bar: [/mode=flow/, /play handler survived: played/],
  pw_ui: [/enter fs   : seek=none play=none tools=0/, /tap center : .*paused=true/, /portrait   : .*hdr=visible/],
  pw_land: [/player kw-fs \| block/, /ad paused: true/],
  bench_ad: [/숨김: lab=숨김 fx=숨김 corner=숨김 ov=숨김 .*ban=숨김 late=숨김 \| 기사: 보임/],
  pw_pop: [/after play: \[\]/, /after overlay: \[\]/]
};

let failed = 0;
// 두 스크립트에 들어 있는 공통 코드가 원본(tools/shared)과 같은지
try { execFileSync(process.execPath, [path.join(__dirname, '../tools/sync-shared.js'), '--check'], { encoding: 'utf8' }); console.log('✓ 공통 코드 일치'); } catch (e) { failed++; console.log(e.stdout); }
try { execFileSync(process.execPath, [path.join(__dirname, '../tools/make-rules.js'), '--check'], { encoding: 'utf8' }); console.log('✓ rules/youtube.json 일치'); } catch (e) { failed++; console.log(e.stdout); }
// 업데이트용 .meta.js가 .user.js 머리말과 같은지 (버전을 바꾸고 tools/make-meta.js를 안 돌린 경우 잡기)
const fs = require('fs');
for (const f of fs.readdirSync(path.join(__dirname, '../src')).filter(n => n.endsWith('.user.js'))) {
  const head = (fs.readFileSync(path.join(__dirname, '../src', f), 'utf8').match(/\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\n/) || [''])[0];
  const metaPath = path.join(__dirname, '../src', f.replace('.user.js', '.meta.js'));
  const ok = fs.existsSync(metaPath) && fs.readFileSync(metaPath, 'utf8') === head;
  if (!ok) { failed++; console.log(`✗ ${f}: .meta.js가 없거나 머리말과 다름 → node tools/make-meta.js`); } else console.log(`✓ ${f} 머리말 = .meta.js`);
}
// 'pw_save@webkit' = 같은 시험을 WebKit(Safari 엔진)으로, '-private' = 개인정보 보호 탭처럼
for (const [name, spec] of Object.entries(EXPECT)) {
  const [file, br] = name.split('@'), checks = typeof spec === 'string' ? EXPECT[spec] : spec;
  const env = Object.assign({}, process.env, br ? { BROWSER: br.replace('-private', ''), PRIVATE: br.endsWith('-private') ? '1' : '' } : {});
  let out = '';
  try {
    out = execFileSync(process.execPath, [path.join(__dirname, file + '.js')], { encoding: 'utf8', timeout: 480000, env, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) { out = (e.stdout || '') + (e.stderr || '') + '\n' + e.message; }
  const miss = checks.filter(re => !re.test(out));
  if (miss.length) {
    failed++;
    console.log(`✗ ${name}\n   빠진 결과: ${miss.map(String).join(', ')}\n   출력:\n${out.split('\n').map(l => '     ' + l).join('\n')}`);
  } else console.log(`✓ ${name}`);
}
console.log(failed ? `\n${failed}개 실패` : '\n전부 통과');
process.exit(failed ? 1 : 0);
