// 긴 일반 페이지에서 web-adblock이 쓰는 시간 + 광고를 제대로 숨기는지. 실행: node tests/bench_ad.js [스크립트 폴더]
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const DIR = process.argv[2] || path.join(__dirname, '../src');
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 844 } }); p.on('pageerror', e => console.log('ERR', e.message));
  const px = Buffer.from('R0lGODlhAQABAAAAACw=', 'base64');
  await p.route('**/*', r => (r.request().resourceType() === 'document' ? r.fulfill({ contentType: 'text/html', body: `<meta charset=utf-8><body style="margin:0"><div id=list></div>
   <div id=lab><span style="display:block;height:16px">광고</span><a href="https://shop.example.com/x">사세요</a></div></body>` }) : r.fulfill({ contentType: 'image/gif', body: px })));
  await p.goto('https://news.test/');
  await p.evaluate(() => { const f = document.createDocumentFragment(); for (let i = 0; i < 2500; i++) { const d = document.createElement('div'); d.innerHTML = `<a href="/a/${i}"><img src="/t${i}.jpg" width=120 height=80><h3><span>기사 ${i}</span></h3></a><div><p>본문 <b>내용</b></p><div><span>기자</span><i>·</i><em>3분 전</em></div></div>`; f.append(d); } document.getElementById('list').append(f); });
  await p.evaluate(fs.readFileSync(path.join(DIR, 'web-adblock.user.js'), 'utf8')); await p.waitForTimeout(6000);
  const c = await p.context().newCDPSession(p); await c.send('Performance.enable');
  const met = async () => (await c.send('Performance.getMetrics')).metrics.find(m => m.name === 'TaskDuration').value;
  const a = await met();
  for (let i = 0; i < 10; i++) { await p.evaluate(i => { const d = document.createElement('div'); d.textContent = '새 글 ' + i; document.getElementById('list').append(d); }, i); await p.waitForTimeout(1500); }   // 계속 조금씩 바뀌는 페이지
  console.log(`요소 ${await p.evaluate(() => document.querySelectorAll('*').length)}개 · 1초당 ${((await met() - a) / 15 * 1000).toFixed(1)}ms`);
  await p.evaluate(() => document.body.insertAdjacentHTML('beforeend', `<div id=fx style="position:fixed;bottom:0;left:0;width:320px;height:50px"><a href="https://ad.example.com/"><img src="https://ad.example.com/b.gif" width=320 height=50></a></div>
    <div id=corner style="position:fixed;bottom:60px;right:4px;width:90px;height:90px"><a href="https://go.casino77.example/"><img src="https://ad.example.com/c.gif" width=90 height=90></a></div>
    <div id=ov style="position:fixed;inset:0;background:rgba(0,0,0,.5)"></div><div id=pop style="position:fixed;left:20px;right:20px;top:200px;height:300px;background:#fff">뉴스레터를 구독하세요</div>
    <div id=ban><a href="https://partner.example.com/"><img src="https://img.example.com/banner/1.gif" width=390 height=90></a></div><div id=late style="display:none;position:fixed;left:0;bottom:0;width:390px;height:90px"><a href="https://t.exoclick.com/x">ad</a></div>`));
  await p.waitForTimeout(3500); await p.evaluate(() => { document.getElementById('late').style.display = 'block'; }); await p.waitForTimeout(2000);
  console.log('숨김:', await p.evaluate(() => ['lab', 'fx', 'corner', 'ov', 'pop', 'ban', 'late'].map(i => i + '=' + (document.getElementById(i).offsetHeight ? '보임' : '숨김')).join(' ')), '| 기사:', await p.evaluate(() => (document.querySelector('#list img').offsetHeight ? '보임' : '숨김')));
  await b.close();
})();
