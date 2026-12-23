// 속도 기억: Shorts는 하나로, 일반 영상은 채널별 / 영상마다 한 번만 맞춤 / 앞 영상 채널에 잘못 저장하지 않음 + 목록 재사용·Shorts 정리
const { chromium } = require('playwright'); const fs = require('fs');
const S = n => fs.readFileSync(require('path').join(__dirname, '../src/') + n, 'utf8');
(async () => {
  const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route('**/*', r => (r.request().url().includes('m.youtube.com') ? r.fulfill({ contentType: 'text/html', body: `<title>첫 쇼츠 제목 - YouTube</title><body>
    <div id=reel><div id=wrap><div id=shorts-player class=html5-video-player style="height:600px"><video style="width:390px;height:600px"></video></div></div><div id=ov><h2>첫 쇼츠 제목</h2><button>좋아요</button></div></div><div id=other>다른 화면</div><div id=list></div></body>` }) : r.fulfill({ body: '' })));
  await p.goto('https://m.youtube.com/shorts/SHORTSID001');
  await p.evaluate(() => {
    const v = document.querySelector('video'), pl = document.getElementById('shorts-player'); window.R = 1; window.log = [];
    Object.defineProperty(v, 'paused', { get: () => false }); Object.defineProperty(v, 'playbackRate', { get: () => R, set: x => { R = x; } });
    window.vd = { video_id: 'SHORTSID001', author: '채널A' };
    Object.assign(pl, { getVideoData: () => vd, getCurrentTime: () => 5, getDuration: () => 50, setPlaybackRate: x => { R = x; log.push(x); } });
    window.go = (path, id, author) => { history.pushState({}, '', path); R = 1; vd = { video_id: id, author }; document.title = '새 제목'; v.dispatchEvent(new Event('loadedmetadata')); v.dispatchEvent(new Event('playing')); };
  });
  await p.evaluate(S('yt-page.user.js')); await p.evaluate(S('yt-main.user.js')); await p.waitForTimeout(1500);
  const label = () => p.textContent('#kr-speed'), rate = () => p.evaluate(() => R);
  const pick = async t => { await p.click('#kr-speed'); await p.waitForTimeout(100); const cap = await p.textContent('#kr-menu > div'); await p.evaluate(t => [...document.querySelectorAll('#kr-menu button')].find(x => x.textContent.endsWith(t)).click(), t); return cap; };
  console.log('start:', await rate(), await label(), '| tidy: 옆 상자', await p.evaluate(() => getComputedStyle(document.getElementById('ov')).display), '· 다른 화면', await p.evaluate(() => getComputedStyle(document.getElementById('other')).display));
  console.log('pick caption:', await pick('0.75x'), '→', await rate(), await label());
  await p.evaluate(() => go('/shorts/SHORTSID002', 'SHORTSID002', '채널B')); await p.waitForTimeout(1500);
  console.log('next short other channel:', await rate(), await label());
  await p.evaluate(() => go('/shorts/SHORTSID003', 'SHORTSID003', '채널C')); await p.waitForTimeout(1500);
  console.log('third short:', await rate(), '| chan map:', await p.evaluate(() => localStorage.getItem('krChanSpeed')));
  // YouTube 자체 메뉴로 바꾼 속도는 되돌리지 않음
  await p.evaluate(() => { R = 2; }); await p.waitForTimeout(2500);
  console.log('own menu 2x kept:', await rate(), await label());
  // 일반 영상: 채널이 늦게 와도 앞 채널로 적용·저장하지 않음
  await p.evaluate(() => { document.getElementById('shorts-player').id = 'movie_player'; go('/watch?v=WATCHVID001', 'SHORTSID003', '채널C'); }); await p.waitForTimeout(700);
  await p.evaluate(() => { vd = { video_id: 'WATCHVID001', author: '강의' }; }); await p.waitForTimeout(2500);
  console.log('watch default:', await rate(), await label());
  console.log('watch caption:', await pick('1.75x'), '→', await rate(), '| map:', await p.evaluate(() => localStorage.getItem('krChanSpeed')), '| shorts:', await p.evaluate(() => localStorage.getItem('krShortsSpeed')));
  await p.evaluate(() => go('/watch?v=WATCHVID002', 'WATCHVID002', '음악')); await p.waitForTimeout(2500); const m = await rate();
  await p.evaluate(() => go('/watch?v=WATCHVID003', 'WATCHVID003', '강의')); await p.waitForTimeout(2500);
  console.log('other channel:', m, '| back:', await rate());
  // 목록: 새로 생긴 칸 처리 + 같은 칸이 다른 영상으로 바뀜 + 늦게 온 게시일
  await p.evaluate(() => { document.getElementById('list').innerHTML = `<ytm-video-with-context-renderer style="display:block"><a href="/watch?v=LISTVIDEO01">x</a><ytm-badge-and-byline-renderer><span>채널</span><span>•</span><span id=vw>조회수 12만회</span></ytm-badge-and-byline-renderer><a id=app>앱 열기</a></ytm-video-with-context-renderer>`; }); await p.waitForTimeout(500);
  const by = () => p.evaluate(() => document.querySelector('#list ytm-badge-and-byline-renderer').innerText.replace(/\s+/g, ' '));
  const t1 = await by(); await p.evaluate(() => { document.documentElement.dataset.krDates = JSON.stringify({ LISTVIDEO01: '3일 전', LISTVIDEO02: '1년 전' }); }); await p.waitForTimeout(200); const t2 = await by();
  await p.evaluate(() => { document.querySelector('#list a').href = '/watch?v=LISTVIDEO02'; }); await p.waitForTimeout(500);
  console.log('list:', t1, '/', t2, '/ reused:', await by(), '| app btn:', await p.evaluate(() => getComputedStyle(document.getElementById('app')).display));
  await p.click('#kr-set'); await p.waitForTimeout(300);
  console.log('cost line:', await p.evaluate(() => [...document.querySelectorAll('#kr-stat div')].map(d => d.textContent).find(t => t.includes('쓰는 시간'))));
  console.log('errors:', JSON.stringify(errs)); await b.close();
})();
