// 시청 화면 위 버튼 줄: 화면이 좁아도(글자 크게 보기) 검색 아이콘과 겹치지 않음
const pw = require('playwright'), fs = require('fs'), path = require('path'), S = n => fs.readFileSync(path.join(__dirname, '../src/', n), 'utf8');
(async () => {
  const b = await pw[process.env.BROWSER || 'chromium'].launch();
  for (const w of [393, 302]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 700 } }), p = await ctx.newPage();
    await ctx.route('**/*', r => (r.request().url().includes('youtube.com') ? r.fulfill({ contentType: 'text/html;charset=utf-8', body: `<body style="margin:0"><ytm-mobile-topbar-renderer style="display:flex;height:48px;align-items:center;background:#111"><ytm-home-logo style="display:block;width:26px;height:20px;margin-left:12px;background:red"></ytm-home-logo><span style="flex:1"></span><button aria-label="검색" style="width:36px;height:36px;margin-right:12px">s</button><button aria-label="더보기" style="width:36px;height:36px">m</button></ytm-mobile-topbar-renderer><div id="movie_player" class="html5-video-player"><video style="width:100%;height:200px"></video></div></body>` }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' })));
    await p.addInitScript(S('yt-main.user.js')); await p.addInitScript(() => localStorage.setItem('krQuality', 'hd1080'));
    await p.goto('https://m.youtube.com/watch?v=abcdefghijk'); await p.waitForTimeout(2500);
    console.log(`폭 ${w}:`, await p.evaluate(() => { const r = document.getElementById('kr-bar').getBoundingClientRect(), s = document.querySelector('[aria-label="검색"]').getBoundingClientRect(), l = document.querySelector('ytm-home-logo').getBoundingClientRect(), last = document.getElementById('kr-set').getBoundingClientRect(); return `겹침 없음 ${last.right <= s.left && r.left >= l.right} · 가운데 ${Math.abs((r.top + r.bottom) / 2 - 24) < 3} · 버튼 높이 ${Math.round(last.height)}`; }));
    if (process.env.DBG) console.log(await p.evaluate(() => { const b = document.getElementById('kr-bar'); return b.style.cssText + ' ow=' + b.offsetWidth + ' ' + [...document.querySelectorAll('ytm-mobile-topbar-renderer button')].map(e => e.getBoundingClientRect().left); }));
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + w + '.png', clip: { x: 0, y: 0, width: w, height: 60 } });
    await ctx.close();
  }
  await b.close();
})();
