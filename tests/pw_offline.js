// ⬇ 오프라인 저장: 처음엔 준비 안내, 그 뒤에는 한 번 눌러 Palladium 앱으로 주소 전달
const { chromium } = require('playwright'); const fs = require('fs');
const S = fs.readFileSync(require('path').join(__dirname, '../src/yt-main.user.js'), 'utf8');
(async () => {
  const b = await chromium.launch(), p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const sent = []; const c = await p.context().newCDPSession(p); await c.send('Page.enable'); c.on('Page.frameRequestedNavigation', e => sent.push(e.url));
  await p.route('**/*', r => r.fulfill({ contentType: 'text/html', body: `<body style="margin:0"><ytm-mobile-topbar-renderer style="display:block;height:48px"><ytm-home-logo style="display:block;width:100px;height:24px"></ytm-home-logo></ytm-mobile-topbar-renderer><div id=movie_player style="height:220px"><video></video></div></body>` }));
  await p.goto('https://m.youtube.com/watch?v=abcdefghijK'); await p.evaluate(S); await p.waitForTimeout(1500);
  await p.click('#kr-dl'); await p.waitForTimeout(200);
  console.log('setup shown:', await p.evaluate(() => !!document.getElementById('kr-dlsetup')), '| steps:', await p.evaluate(() => document.querySelectorAll('#kr-dlsetup button').length + 1));
  console.log('bar fits:', await p.evaluate(() => { const r = document.getElementById('kr-bar').getBoundingClientRect(); return r.right < 280 && r.height < 48; }), await p.evaluate(() => Math.round(document.getElementById('kr-bar').getBoundingClientRect().right)));
  await p.evaluate(() => [...document.querySelectorAll('#kr-dlsetup button')].find(x => x.textContent.includes('준비 끝')).click()); await p.waitForTimeout(400);
  console.log('ready →', sent[sent.length - 1]);
  await p.goto('https://m.youtube.com/shorts/SHORTSID001'); await p.evaluate(S); await p.waitForTimeout(1500);
  await p.click('#kr-dl'); await p.waitForTimeout(400); console.log('shorts one tap →', sent[sent.length - 1]);
  console.log('errors:', JSON.stringify(errs)); await b.close();
})();
