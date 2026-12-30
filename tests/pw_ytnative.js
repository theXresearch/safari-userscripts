// YouTube 본래의 ⋮ 메뉴(추천 안함 등)를 화면 정리가 가리지 않음. 화면 구조는 실제 m.youtube.com(2026-12-30 확인)과 같게
const pw = require('playwright'), fs = require('fs'), path = require('path'), src = fs.readFileSync(path.join(__dirname, '../src/yt-main.user.js'), 'utf8');
const MORE = '<div class="reel-player-overlay-top-bar" style="position:absolute;right:0;top:0"><button aria-label="추가 작업" style="width:48px;height:48px" onclick="window.hit=(window.hit||0)+1">⋮</button></div>';
const shorts = late => `<title>시험 쇼츠 제목 - YouTube</title><body style="margin:0;background:#000"><bottom-sheet-container></bottom-sheet-container>
<div id=item style="position:relative;height:100vh"><div id=shorts-player class=html5-video-player style="position:absolute;inset:0"><video style="width:100%;height:100%" onclick="window.vhit=1"></video></div>
<div class="layer touch-controls" style="position:absolute;inset:0"><ytm-reel-player-overlay-renderer style="display:block;height:100%">${late ? '' : MORE}<div id=likes>좋아요 170</div><p>시험 쇼츠 제목입니다</p></ytm-reel-player-overlay-renderer></div></div>`;
// 실제 YouTube처럼: 버튼 크기를 모두 잰 뒤에야 버튼 줄이 보임
const watch = `<title>시험 - YouTube</title><body style="margin:0"><div id=movie_player class=html5-video-player style="height:220px"><video style="width:100%;height:220px"></video></div>
<div id=acts style="display:flex;opacity:0"><like-button-view-model style="display:flex"><button style="width:48px;height:48px">좋</button></like-button-view-model><dislike-button-view-model style="display:flex"><button style="width:48px;height:48px">싫</button></dislike-button-view-model><yt-overflow-menu-button-view-model><button id=more aria-label="추가 작업" style="width:48px;height:48px" onclick="window.hit=1">⋮</button></yt-overflow-menu-button-view-model></div>
<script>setInterval(()=>{if([...document.querySelectorAll('#acts button')].every(b=>b.offsetWidth>0))document.getElementById('acts').style.opacity=1},200)</script>`;
(async () => {
  const b = await pw[process.env.BROWSER || 'chromium'].launch(), ctx = await b.newContext({ viewport: { width: 390, height: 700 } }), p = await ctx.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await ctx.route('**/*', r => { const u = new URL(r.request().url()); return u.hostname === 'm.youtube.com' && r.request().resourceType() === 'document' ? r.fulfill({ contentType: 'text/html;charset=utf-8', body: '<meta name=viewport content="width=device-width,initial-scale=1">' + (u.pathname === '/watch' ? watch : shorts(u.search === '?late')) }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' }); });
  await ctx.addInitScript(src);
  const go = async u => { await p.goto('https://m.youtube.com' + u); await p.waitForTimeout(2600); }, hid = s => p.evaluate(s => { const e = document.querySelector(s); return !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden'; }, s);
  const tapMore = async () => { await p.mouse.click(366, 24); return p.evaluate(() => window.hit > 0); };
  await go('/shorts/abcdefghijk'); const m = await tapMore(); await p.mouse.click(150, 300);
  console.log(`Shorts: ⋮ 보임·눌림 ${m} · 좋아요 숨김 ${await hid('#likes')} · 영상 눌림 ${await p.evaluate(() => window.vhit === 1)}`);
  const bar = () => p.evaluate(() => getComputedStyle(document.getElementById('kr-bar')).visibility);
  await p.evaluate(() => { document.querySelector('bottom-sheet-container').innerHTML = '<div>메뉴</div>'; }); const open = await bar();
  await p.evaluate(() => { document.querySelector('bottom-sheet-container').innerHTML = ''; });
  console.log(`메뉴 열림: 버튼 줄 숨김 ${open === 'hidden'} · 닫힘: 보임 ${await bar() === 'visible'}`);
  await go('/shorts/abcdefghijk?late'); await p.evaluate(h => document.querySelector('ytm-reel-player-overlay-renderer').insertAdjacentHTML('afterbegin', h), MORE); await p.waitForTimeout(1600);
  console.log(`늦게 생긴 ⋮: 보임·눌림 ${await tapMore()}`);
  await go('/watch?v=abcdefghijk'); const op = await p.evaluate(() => getComputedStyle(document.getElementById('acts')).opacity); await p.click('#more');
  console.log(`시청: 버튼 줄 보임 ${op} · 좋아요 숨김 ${await hid('like-button-view-model button')} · ⋮ 눌림 ${await p.evaluate(() => window.hit === 1)}`);
  console.log('errors:', JSON.stringify(errs)); await b.close();
})();
