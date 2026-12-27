// 시청 화면: 페이지를 내리면 영상이 따라 올라가고, 설명·댓글 창을 스크롤해서는 영상이 움직이지 않음 (검은 빈 칸 방지)
const pw = require('playwright'), fs = require('fs'), path = require('path'), S = n => fs.readFileSync(path.join(__dirname, '../src/', n), 'utf8');
const html = `<meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0;padding-top:268px;background:#000">
<div id=player-container-id style="position:fixed;top:48px;left:0;width:100%;height:220px;z-index:2"><div id=movie_player class=html5-video-player style="height:220px"><video style="width:100%;height:220px"></video></div></div>
<div id=panel style="position:fixed;top:268px;left:0;right:0;bottom:0;overflow:auto;z-index:3;display:none"><p style="height:3000px">comments</p></div><p style="height:3000px">list</p>`;
(async () => {
  const b = await pw[process.env.BROWSER || 'chromium'].launch();
  for (const off of [false, true]) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 700 } }), p = await ctx.newPage(), errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await ctx.route('**/*', r => (r.request().url().includes('youtube.com/watch') ? r.fulfill({ contentType: 'text/html;charset=utf-8', body: html }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' })));
    if (off) await p.addInitScript(() => localStorage.setItem('krSet', '{"unstick":false}'));
    await p.addInitScript(S('yt-main.user.js'));
    await p.goto('https://m.youtube.com/watch?v=abcdefghijk'); await p.waitForTimeout(2500);
    const top = () => p.evaluate(() => Math.round(document.querySelector('video').getBoundingClientRect().top));
    const got = [await top()];
    await p.evaluate(() => scrollTo(0, 100)); await p.waitForTimeout(600); got.push(await top());
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(600); got.push(await top());
    await p.evaluate(() => { const e = document.getElementById('panel'); e.style.display = 'block'; e.scrollTop = 300; }); await p.waitForTimeout(600); got.push(await top());
    await p.evaluate(() => { document.getElementById('panel').style.display = 'none'; }); await p.waitForTimeout(2500); got.push(await top());
    console.log(off ? '끔' : '켬', '처음·내림·맨위·댓글창·닫음:', got.join(' '), '| errors:', JSON.stringify(errs));
    await ctx.close();
  }
  await b.close();
})();
