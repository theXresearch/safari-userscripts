// 홈: 본 영상·반복 노출 영상 숨김 (실제 브라우저, 시계만 앞으로 돌림)
const { chromium } = require('playwright'); const fs = require('fs');
const SRC = fs.readFileSync(require('path').join(__dirname, '../src/yt-main.user.js'), 'utf8');
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 600 } });
  let ids = [], watched = '', clock = 0; const errs = [];
  await ctx.route('**/*', r => r.fulfill({ contentType: 'text/html', body: `<body style="margin:0">${ids.map(i => `<ytm-rich-item-renderer style="display:block"><div style="height:100px"><a href="/watch?v=${i}">t</a>${i === watched ? '<ytm-thumbnail-overlay-resume-playback-renderer></ytm-thumbnail-overlay-resume-playback-renderer>' : ''}</div></ytm-rich-item-renderer>`).join('')}</body>` }));
  const load = async (list, label, w = '') => {
    ids = list; watched = w;
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(off => { const N = Date.now.bind(Date); Date.now = () => N() + off; }, clock);
    await p.goto('https://m.youtube.com/'); await p.evaluate(SRC); await p.waitForTimeout(700);
    const s = await p.evaluate(() => [...document.querySelectorAll('ytm-rich-item-renderer')].filter(e => e.offsetHeight).map(e => e.querySelector('a').href.slice(-11)[0]).join(''));
    console.log(label.padEnd(24), '보임:', s || '(없음)');
    await p.goto('about:blank'); await p.close();   // 떠날 때 저장
  };
  const A = ['aaaaaaaaaa1', 'bbbbbbbbbb1', 'cccccccccc1', 'dddddddddd1', 'eeeeeeeeee1'];
  await load(A, '1회차 (d=본 영상)', A[3]);
  clock += 11 * 60e3; await load(A, '2회차 (11분 뒤)', A[3]);
  clock += 60e3; await load(A, '2-1 (1분 뒤)', A[3]);
  clock += 11 * 60e3; await load([...A, 'ffffffffff1', 'gggggggggg1', ...Array.from({ length: 9 }, (_, i) => 'zzzzzzzzzz' + i)], '4회차 (+새 영상)', A[3]);
  clock += 8 * 864e5; await load(A, '8일 뒤 (기록 만료)');
  console.log('errors:', JSON.stringify(errs));
  await b.close();
})();
