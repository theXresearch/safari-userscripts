// YouTube Music: 스크립트가 화면을 건드리지 않는지 (재생 화면 위치, 접은 뒤 목록 누르기, 앨범 그림), ⬇ ⚙ 자리, 속도, 권유 창
// 화면 구조는 실제 music.youtube.com 모바일(2026-12-24 확인)과 같게: 재생 화면은 목록 위에 fixed로 겹쳐 있고, 접으면 visibility:hidden
const pw = require('playwright'), fs = require('fs'), path = require('path');
const SRC = process.env.SRC || path.join(__dirname, '../src/'), S = n => fs.readFileSync(path.join(SRC, n), 'utf8');
const ART = 'https://yt3.googleusercontent.com/art';
const PAGE = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>
 body{margin:0;background:#000;color:#fff;font:14px sans-serif} ytmusic-nav-bar{position:fixed;top:0;left:0;right:0;height:64px;z-index:5;background:#111}
 .row{display:flex;align-items:center;height:76px;padding:0 16px} .row img{width:48px;height:48px;margin-right:12px} .row a{flex:1;color:#fff;line-height:76px}
 ytmusic-player-page{position:fixed;inset:0;z-index:6;visibility:hidden;background:none} ytmusic-player-page[player-page-open]{visibility:visible;background:#000}
 .blur{position:absolute;top:0;left:0;width:100%;height:400px;object-fit:cover} .song{position:absolute;top:72px;left:60px;width:270px;height:270px}
 .collapse{position:absolute;left:32px;top:20px;width:24px;height:24px} .menu{position:absolute;right:8px;top:8px;width:36px;height:36px}
 .top-player-bar{position:absolute;top:0;left:0;right:0;height:64px;visibility:hidden} .top-player-bar button{position:absolute;right:20px;top:16px;width:32px;height:32px}
 .toggle{position:absolute;top:16px;left:50%;transform:translateX(-50%);white-space:nowrap} .toggle button{width:66px;height:32px;padding:0}
 .tabs{position:absolute;bottom:0;left:0;right:0;height:60px;display:flex;justify-content:space-around;align-items:center}
 ytmusic-player-bar.mini{position:fixed;left:0;right:0;bottom:0;height:64px;z-index:7;background:#222;display:none} ytmusic-mealbar-promo-renderer,.mine{position:fixed;left:16px;right:16px;bottom:80px;height:180px;z-index:20;background:#333}
</style><ytmusic-app><ytmusic-nav-bar></ytmusic-nav-bar><div id="list" style="padding:64px 0 80px"></div>
<ytmusic-player-page id="player-page"><img class="blur" src="${ART}?blur"><img class="song" src="${ART}?big"><div id="movie_player" class="html5-video-player" style="position:absolute;top:72px;left:0;width:0;height:0"><video></video></div>
 <ytmusic-player-bar class="top-player-bar"><button class="next-button">다음</button></ytmusic-player-bar><button class="collapse" aria-label="플레이어 페이지 최소화">v</button><button class="menu" aria-label="메뉴">:</button>
 <div class="tabs"><span>다음 트랙</span><span>가사</span></div></ytmusic-player-page><ytmusic-player-bar class="mini"><img src="${ART}?mini" style="width:48px;height:48px;margin:8px"></ytmusic-player-bar></ytmusic-app>
<script>
 const pp = document.querySelector('ytmusic-player-page'), mini = document.querySelector('.mini'), mp = document.getElementById('movie_player'), log = window.__log = [];
 let vid = '', rate = 1;
 Object.assign(mp, { getVideoData: () => ({ video_id: vid, title: 'T' + vid, author: 'A' }), getCurrentTime: () => 5, getDuration: () => 200, getAvailableQualityLevels: () => ['hd1080', 'small'], getPlayerResponse: () => ({ videoDetails: { videoId: vid, title: 'T', lengthSeconds: '200' } }), isMuted: () => false,
   setPlaybackRate: r => { rate = r; log.push('rate ' + r); mp.querySelector('video').playbackRate = r; }, playVideo() { log.push('play'); }, pauseVideo() { log.push('pause'); }, nextVideo() { log.push('nextVideo'); } });
 const v = mp.querySelector('video'); Object.defineProperty(v, 'paused', { get: () => !vid }); Object.defineProperty(v, 'ended', { get: () => !!window.__ended });
 window.open_ = id => { vid = id; history.pushState({}, '', '/watch?v=' + id); pp.setAttribute('player-page-open', ''); mini.style.display = 'none'; v.playbackRate = 1; v.dispatchEvent(new Event('playing')); };
 window.close_ = () => { history.pushState({}, '', '/'); pp.removeAttribute('player-page-open'); mini.style.display = 'block'; };
 document.querySelector('.collapse').onclick = close_; document.querySelectorAll('.next-button').forEach(b => b.onclick = () => log.push('next-button'));
 for (let i = 0; i < 30; i++) { const d = document.createElement('ytmusic-responsive-list-item-renderer'); d.className = 'row'; d.innerHTML = '<img src="${ART}?s' + i + '"><a href="#">노래 ' + i + ' • 조회수 12만회</a><button>⋮</button>'; d.querySelector('a').onclick = e => { e.preventDefault(); log.push('tap ' + i); open_('SONG0000' + String(i).padStart(3, '0')); }; document.getElementById('list').append(d); }
 ['play', 'nexttrack', 'previoustrack'].forEach(a => { try { navigator.mediaSession.setActionHandler(a, () => log.push('site ' + a)); } catch (e) {} });
 try { navigator.mediaSession.metadata = new MediaMetadata({ title: 'site', artist: 'site' }); } catch (e) {}
</script>`;
(async () => {
  const b = await pw[process.env.BROWSER || 'chromium'].launch(), errs = [];
  for (const w of [393, 375]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 659 }, hasTouch: true, isMobile: true }), p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    await ctx.route('**/*', r => { const u = r.request().url(); return u.startsWith('https://music.youtube.com/') ? r.fulfill({ contentType: 'text/html;charset=utf-8', body: PAGE }) : u.startsWith(ART) ? r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="544" height="544"><rect width="544" height="544" fill="#a63"/></svg>' }) : r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' }); });
    await p.addInitScript(() => { if (!sessionStorage.getItem('t')) localStorage.setItem('yt-player-quality', '240p로 고정돼 있던 것'); });
    await p.addInitScript(S('yt-page.user.js')); await p.addInitScript(S('yt-main.user.js'));
    await p.goto('https://music.youtube.com/'); await p.waitForTimeout(1500);
    const styles = () => p.evaluate(() => [...document.querySelectorAll('ytmusic-app *')].filter(e => !e.closest('[id^="kr-"]') && (e.getAttribute('style') || '').includes('!important')).length + ' / ' + Object.keys(document.documentElement.dataset).filter(k => /krTidy|krEndcards|krWatch/.test(k)).length);
    const hit = (x, y) => p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e.closest('ytmusic-player-page') ? '재생 화면' : e.closest('.row') ? '목록' : e.localName; }, [x, y]);
    await p.evaluate(() => scrollTo(0, 420)); await p.waitForTimeout(400);
    await p.touchscreen.tap(160, 300); await p.waitForTimeout(3200);
    console.log(`폭 ${w} 재생 화면:`, await p.evaluate(() => { const r = pp.getBoundingClientRect(), t = document.querySelector('.tabs').getBoundingClientRect(), c = document.querySelector('.collapse').getBoundingClientRect(); return `열림 ${pp.hasAttribute('player-page-open')} · 맨 위 ${r.top} · 스크롤 ${scrollY} · 아래 탭 줄이 제자리 ${Math.round(t.bottom) === innerHeight} · 접기 단추 보임 ${c.top > 0} · 앨범 그림 ${getComputedStyle(document.querySelector('.song')).visibility}`; }), '| 고친 요소', await styles());
    const place = () => p.evaluate(() => { const bar = document.getElementById('kr-bar'), r = bar.getBoundingClientRect(), over = [...pp.querySelectorAll('button')].filter(e => !bar.contains(e) && getComputedStyle(e).visibility === 'visible').map(e => e.getBoundingClientRect()).filter(q => q.right > r.left && q.left < r.right && q.bottom > r.top && q.top < r.bottom).length; return `${[...bar.children].map(x => x.id).join()} 겹침 ${over} · 화면 안 ${r.left > 0 && r.right <= innerWidth} · 가운데 ${Math.abs((r.top + r.bottom) / 2 - 26) < 3} · 크기 ${Math.round(bar.firstChild.getBoundingClientRect().height)}`; });
    console.log(`폭 ${w} 버튼:`, await place());
    await p.evaluate(() => { const d = document.createElement('div'); d.className = 'toggle'; d.innerHTML = '<button>노래</button><button>동영상</button>'; pp.append(d); }); await p.waitForTimeout(1200);
    console.log(`폭 ${w} 노래/동영상 단추가 있을 때:`, await place());
    if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}${w}.png` });
    await p.touchscreen.tap(44, 32); await p.waitForTimeout(300);
    console.log(`폭 ${w} 접은 뒤:`, [await hit(150, 200), await hit(150, 350), await hit(200, 450)].join(), '· 버튼 줄', await p.evaluate(() => getComputedStyle(document.getElementById('kr-bar')).visibility), '· 숨은 그림', await p.evaluate(() => getComputedStyle(document.querySelector('.blur')).visibility), '· 목록 그림', await p.evaluate(() => getComputedStyle(document.querySelector('.row img')).visibility + getComputedStyle(document.querySelector('.mini img')).visibility), '· 조회수 글자 그대로', await p.evaluate(() => document.querySelector('.row a').textContent.includes('조회수')));
    await p.waitForTimeout(2500); console.log(`폭 ${w} 3초 뒤:`, [await hit(150, 200), await hit(150, 350), await hit(200, 450)].join(), '| 고친 요소', await styles());
    await p.evaluate(() => { __log.length = 0; }); await p.touchscreen.tap(160, 400); await p.waitForTimeout(600);
    console.log(`폭 ${w} 다른 노래:`, await p.evaluate(() => __log.filter(x => /tap/.test(x)).length + '번 · ' + pp.hasAttribute('player-page-open')));
    if (w === 393) {
      await p.waitForTimeout(1500); console.log('속도 기본:', await p.evaluate(() => document.querySelector('video').playbackRate), '| 화질 고정 지움:', await p.evaluate(() => localStorage.getItem('yt-player-quality')));
      await p.touchscreen.tap(...await p.evaluate(() => { const r = document.getElementById('kr-set').getBoundingClientRect(); return [r.left + 17, r.top + 17]; })); await p.waitForTimeout(400);
      console.log('설정:', await p.evaluate(() => document.getElementById('kr-settings').innerText.replace(/\n+/g, ' | ').slice(0, 420)));
      await p.evaluate(() => [...document.querySelectorAll('#kr-settings button')].find(x => x.textContent === '1.5x').click()); await p.waitForTimeout(300);
      await p.evaluate(() => document.getElementById('kr-settings').remove());
      await p.evaluate(() => open_('SONG0000999')); await p.waitForTimeout(1800); console.log('속도 1.5 고른 뒤 다음 곡:', await p.evaluate(() => document.querySelector('video').playbackRate + ' | ' + localStorage.getItem('krMusicSpeed') + ' ' + localStorage.getItem('krSpeed') + ' ' + localStorage.getItem('krChanSpeed')));
      console.log('잠금 화면 제목:', await p.evaluate(() => navigator.mediaSession && navigator.mediaSession.metadata ? navigator.mediaSession.metadata.title : 'site'));
      await p.evaluate(() => { __log.length = 0; window.__ended = true; document.querySelector('video').dispatchEvent(new Event('ended')); }); await p.waitForTimeout(3600); console.log('끝났는데 안 넘어가면:', await p.evaluate(() => { window.__ended = false; return __log.filter(x => /next/.test(x)).join(); }));
      await p.evaluate(() => { for (const [t, txt] of [['ytmusic-mealbar-promo-renderer', '1개월 무료체험'], ['div', '저장']]) { const d = document.createElement(t); if (t === 'div') d.className = 'mine'; d.innerHTML = 'Premium <button>닫기</button><button>' + txt + '</button>'; d.querySelectorAll('button').forEach(x => { x.onclick = () => { __log.push(t + ':' + x.textContent); d.remove(); }; }); document.body.append(d); } __log.length = 0; }); await p.waitForTimeout(1500);
      console.log('권유 창:', await p.evaluate(() => __log.join() + ' | 내가 연 창은 그대로 ' + !!document.querySelector('.mine')));
    }
    await ctx.close();
  }
  console.log('errors:', JSON.stringify(errs)); await b.close();
})();
