// YouTube 화면이 길어졌을 때 yt-main이 쓰는 시간 측정 (10초 동안 가만히 있을 때 + 목록이 더 불러와질 때)
// 실행: node tests/bench_yt.js [스크립트 폴더] → 고치기 전/후 비교: git show <커밋>:src/yt-main.user.js > /tmp/old/yt-main.user.js
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const DIR = process.argv[2] || path.join(__dirname, '../src');
const S = n => fs.readFileSync(path.join(DIR, n), 'utf8');
const PAGE = `<!doctype html><meta charset=utf-8><title>제목입니다 테스트 영상 - YouTube</title><body>
<ytm-mobile-topbar-renderer style="display:block;height:48px"><ytm-home-logo style="display:block;width:100px;height:24px"></ytm-home-logo></ytm-mobile-topbar-renderer>
<div id=root></div></body>`;
const BUILD = () => {
  const id = i => ('vid' + String(i).padStart(8, '0')).slice(0, 11);
  window.item = i => { const w = document.createElement('ytm-video-with-context-renderer'); w.style.cssText = 'display:block;height:300px';
    w.innerHTML = `<div><a href="/watch?v=${id(i)}"><div><div><img style="width:380px;height:200px" src="data:,"></div><div><span>10:0${i % 10}</span></div></div></a>
      <div style="display:flex"><a href="/@ch${i}"><div style="width:36px;height:36px"><img style="width:36px;height:36px" src="https://yt3.ggpht.com/a${i}"></div></a>
      <div><h3><span>영상 제목 ${i} 입니다</span></h3><ytm-badge-and-byline-renderer><span><span>채널 ${i}</span></span><span>•</span><span><span>조회수 ${i}만회</span></span><span>•</span><span><span>3일 전</span></span></ytm-badge-and-byline-renderer></div>
      <button><div><span>메뉴</span></div></button></div></div>`; return w; };
  window.fill = (n, from = 0) => { const f = document.createDocumentFragment(); for (let i = 0; i < n; i++) f.append(item(from + i)); document.getElementById('list').append(f); };
  window.short = (i, cur) => { const r = document.createElement('div'); r.className = 'reel'; r.style.cssText = 'height:844px;position:relative';
    r.innerHTML = (cur ? '<div id="shorts-player" class="html5-video-player" style="height:844px"><video style="width:390px;height:844px"></video></div>' : '<div style="height:844px"></div>') +
      `<div class=ov>${Array.from({ length: 40 }, (_, k) => `<div><button><span>b${k}</span></button></div>`).join('')}<h2><span>${cur ? '제목입니다 테스트 영상' : '다른 ' + i}</span></h2></div>`; return r; };
};
(async () => {
  const b = await chromium.launch(); const out = {};
  for (const [name, url, n] of [['시청 화면 1000개', '/watch?v=abcdefghijk', 1000], ['홈 화면 1000개', '/', 1000], ['Shorts 100편', '/shorts/SHORTSID001', 100]]) {
    const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await p.route('**/*', r => (r.request().url().includes('m.youtube.com') ? r.fulfill({ contentType: 'text/html', body: PAGE }) : r.fulfill({ body: '' })));
    await p.goto('https://m.youtube.com' + url); await p.evaluate(BUILD);
    await p.evaluate(([u, n]) => { const R = document.getElementById('root');
      if (u.startsWith('/shorts')) { for (let i = 0; i < n; i++) R.append(short(i, i === n - 1)); R.lastChild.scrollIntoView(); }
      else { R.innerHTML = (u.startsWith('/watch') ? '<div id=movie_player style="height:220px"><video style="width:390px;height:220px"></video></div><h2>제목</h2>' : '') + '<div id=list></div>'; }
      document.documentElement.dataset.krPage = '1'; }, [url, n]);
    const c = await p.context().newCDPSession(p); await c.send('Performance.enable');
    const met = async () => Object.fromEntries((await c.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
    await p.evaluate(S('yt-main.user.js')); 
    const g0 = await met();
    if (!url.startsWith('/shorts')) await p.evaluate(async n => { for (let i = 0; i < n; i += 40) { fill(40, i); await new Promise(r => setTimeout(r, 400)); } }, n);
    await p.waitForTimeout(6000); const g1 = await met();
    const grow = ((g1.TaskDuration - g0.TaskDuration) * 1000).toFixed(0);
    const a = await met(); await p.waitForTimeout(10000); const z = await met();
    const ms = k => ((z[k] - a[k]) * 100).toFixed(1);   // 10초 동안의 초 → 1초당 ms
    let more = ` | 쌓이는 동안 합계: ${grow}ms`;
    if (!url.startsWith('/shorts')) { const x = await met(); await p.evaluate(n => fill(30, n), n); await p.waitForTimeout(3000); const y = await met(); more += ` | 30개 더 불러옴: ${((y.TaskDuration - x.TaskDuration) * 1000).toFixed(0)}ms`; }
    console.log(`${name}: 1초당 ${ms('TaskDuration')}ms (스크립트 ${ms('ScriptDuration')} · 스타일 ${ms('RecalcStyleDuration')} · 배치 ${ms('LayoutDuration')})${more}`);
    await p.close();
  }
  await b.close();
})();
