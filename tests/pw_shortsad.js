// Shorts 사이 광고: 다음 편 목록에서 빼기(yt-page), 못 뺀 것은 '스폰서' 글자를 보고 넘기기(yt-main)
const pw = require('playwright'), fs = require('fs'), path = require('path'), S = n => fs.readFileSync(path.join(__dirname, '../src/', n), 'utf8');
(async () => {
  const b = await pw[process.env.BROWSER || 'chromium'].launch(), ctx = await b.newContext({ viewport: { width: 390, height: 700 } }), p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  const reel = (id, ad) => ({ command: { reelWatchEndpoint: Object.assign({ videoId: id }, ad ? { adClientParams: { isAd: true } } : {}) } });
  await ctx.route('**/*', r => {
    const u = r.request().url();
    if (u.includes('reel_watch_sequence')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ entries: [reel('AD000000001', 1), reel('SHORT000001'), reel('AD000000002', 1), reel('SHORT000002')], continuationEndpoint: { x: 1 } }) });
    if (u.includes('get_watch')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify([{ playerResponse: { adPlacements: [1], adSlots: [1], videoDetails: { videoId: 'V' } } }, { watchNextResponse: {} }]) });
    if (u.includes('youtube.com')) return r.fulfill({ contentType: 'text/html;charset=utf-8', body: `<title>YouTube</title><body style="margin:0"><shorts-carousel><div id="carousel-player-slot" style="height:700px"><shorts-video><div id="movie_player" class="html5-video-player"><video style="width:390px;height:690px"></video></div></shorts-video><ytm-reel-player-overlay-renderer><span id="lab"></span></ytm-reel-player-overlay-renderer></div></shorts-carousel><button aria-label="다음 동영상">next</button>
      <script>window.n=0;document.querySelector('button').onclick=()=>{n++;history.pushState({},'','/shorts/NEXT'+String(n).padStart(7,'0'))}</script></body>` });
    r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });
  await p.addInitScript(S('yt-page.user.js')); await p.addInitScript(S('yt-main.user.js'));
  await p.goto('https://m.youtube.com/shorts/START000001'); await p.waitForTimeout(500);
  const ids = 'e=>e.map(x=>x.command.reelWatchEndpoint.videoId).join()';
  const feed = () => p.evaluate(`(async()=>{const f=${ids};const a=await(await fetch('/youtubei/v1/reel/reel_watch_sequence?x')).json();const t=await(await fetch('/youtubei/v1/reel/reel_watch_sequence?x')).text();const c=JSON.parse(t);const d=JSON.parse(JSON.stringify({reelWatchSequenceResponse:{entries:c.entries.concat({command:{reelWatchEndpoint:{videoId:'AD3',adClientParams:{isAd:true}}}})}}));return f(a.entries)+' | '+f(c.entries)+' | '+f(d.reelWatchSequenceResponse.entries)+' | 이어보기 '+!!a.continuationEndpoint;})()`);
  console.log('다음 편 목록:', await feed());
  console.log('묶음 응답:', await p.evaluate(async () => Object.keys((await (await fetch('/youtubei/v1/get_watch?x')).json())[0].playerResponse).join()), '| 미리 받기:', await p.evaluate(() => Object.keys(JSON.parse('{"endpoint":{"watchEndpoint":{"unserializedPrefetchData":{"playerResponse":{"adSlots":[1],"videoDetails":{}}}}}}').endpoint.watchEndpoint.unserializedPrefetchData.playerResponse).join()));
  const lab = async (t, ms) => { await p.evaluate(t => { document.getElementById('lab').textContent = t; }, t); await p.waitForTimeout(ms); return p.evaluate(() => n); };
  const go = () => p.evaluate(() => history.pushState({}, '', '/shorts/USER' + String(Math.random()).slice(2, 9)));   // 손으로 넘긴 새 편
  await go(); console.log('유료 광고 포함:', await lab('유료 광고 포함', 3500), '| 제목에 광고:', (await go(), await lab('광고 없는 세상', 3500)), '| 잠깐 남은 글자:', (await go(), await lab('스폰서', 700), await lab('', 3000)));
  await go(); console.log('스폰서 → 넘김:', await lab('스폰서 · example.com', 2600)); await lab('', 200);
  await p.evaluate(() => document.getElementById('kr-set').click()); await p.waitForTimeout(700); console.log('상태:', (await p.innerText('#kr-stat')).split('\n').find(x => /Shorts 사이/.test(x)));
  await p.evaluate(() => localStorage.setItem('krSet', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('krSet') || '{}'), { prune: false })))); await p.reload(); await p.waitForTimeout(500);
  console.log('끄면 그대로:', (await feed()).split(' | ')[0]); await go(); console.log('끄면 안 넘김:', await lab('스폰서', 3000));
  console.log('errors:', JSON.stringify(errs)); await b.close();
})();
