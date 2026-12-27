// 가로 전체화면이 끝나면 영상이 반드시 플레이어 안으로 돌아옴 (바깥에 남으면 위쪽만 보이고 아래는 검은 화면)
// 되돌릴 자리가 없어진 경우(플레이어를 새로 만듦)와 스크립트가 두 벌 설치된 경우까지
const pw = require('playwright'), fs = require('fs'), path = require('path'), src = fs.readFileSync(path.join(__dirname, '../src/yt-main.user.js'), 'utf8');
const PLAYER = '<div id="movie_player" class="html5-video-player" style="position:absolute;inset:0"><div class="html5-video-container" style="position:relative"></div></div>';
const html = `<meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0;padding-top:268px">
<div id=player-container-id style="position:fixed;top:48px;left:0;width:100%;height:220px;z-index:2;background:#000;overflow:hidden">${PLAYER}</div><p style="height:3000px">list</p>
<script>const v=document.createElement('video');v.className='video-stream html5-main-video';v.style.cssText='position:absolute;top:0;left:0;width:390px;height:220px';v.muted=true;v.loop=true;document.querySelector('.html5-video-container').append(v);
Object.defineProperty(v,'readyState',{get:()=>4});Object.defineProperty(v,'paused',{get:()=>false});</script>`;
(async () => {
  // 예전 판(한 벌만 실행하는 검사도, 되돌리기도 없음)이 함께 남아 있는 경우
  const old = src.replace(/if \(document\.documentElement\.dataset\.krMain\)[^\n]*\n[^\n]*\n/, '').replace(/^    homeVideo\(\);\n/m, '').replace(/^  window\.addEventListener\('resize', \(\) => setTimeout\(homeVideo[^\n]*\n/m, '');
  if (old.length > src.length - 200) throw new Error('예전 판을 못 만듦');
  const b = await pw[process.env.BROWSER || 'chromium'].launch(), errs = [];
  for (const kind of ['normal', 'twice', 'rebuilt', 'newvideo', 'stray', 'old copy']) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 700 } }), p = await ctx.newPage();
    p.on('pageerror', e => errs.push(kind + ': ' + e.message));
    await ctx.route('**/*', r => (r.request().url().includes('youtube.com/watch') ? r.fulfill({ contentType: 'text/html;charset=utf-8', body: html }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' })));
    if (kind === 'old copy') await p.addInitScript(old);
    await p.addInitScript(src); if (kind === 'twice') await p.addInitScript(src);
    await p.goto('https://m.youtube.com/watch?v=abcdefghijk'); await p.waitForTimeout(1500);
    if (kind === 'stray') await p.evaluate(() => document.body.append(document.querySelector('video')));
    else {
      await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(1200);
      const full = await p.evaluate(() => { const v = document.querySelector('video.kr-fs'); return !!v && v.getBoundingClientRect().height === innerHeight; });
      if (!full) console.log(kind, '전체화면 안 됨');
      if (kind === 'rebuilt' || kind === 'newvideo') await p.evaluate(([h, nv]) => { document.getElementById('player-container-id').innerHTML = h; if (nv) { const v = document.createElement('video'); v.className = 'html5-main-video new'; v.style.cssText = 'position:absolute;top:0;width:390px;height:220px'; document.querySelector('.html5-video-container').append(v); } }, [PLAYER, kind === 'newvideo']);
      await p.setViewportSize({ width: 390, height: 700 });
    }
    await p.waitForTimeout(1800);
    console.log(kind + ':', await p.evaluate(() => { const vs = [...document.querySelectorAll('video')], v = vs[0], r = v && v.getBoundingClientRect(); return `영상 ${vs.length}개 · 안에 있음 ${vs.every(v => !!v.closest('#movie_player'))} · ${r ? Math.round(r.top) + '~' + Math.round(r.bottom) : '-'} · 전체화면 표시 ${document.documentElement.classList.contains('kr-fs-on')}`; }));
    await ctx.close();
  }
  console.log('errors:', JSON.stringify(errs)); await b.close();
})();
