// YouTube가 바뀌어도 받아지는가: 이름·조종 기능·형식·주소·화면 구조를 일부러 망가뜨린 뒤 받기 → 저장까지
const pw = require('playwright'), fs = require('fs'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
const S = n => fs.readFileSync(path.join(__dirname, '../src/', n), 'utf8'), LIB = fs.readFileSync(path.join(__dirname, '../lib/mediabunny-1.66.8-kw.min.js'), 'utf8');
const FX = path.join(__dirname, 'fixtures/yt'), OUT = path.join(__dirname, 'fixtures/out'); fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(FX, 'enc.mp4'))) execFileSync('sh', [path.join(__dirname, 'make-yt.sh'), FX]);
const run = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
const hash = (f, s) => (/MD5=(\w+)/.exec(run('ffmpeg', ['-v', 'error', '-i', f, '-map', `0:${s}`, '-c', 'copy', '-f', 'md5', '-']).stdout) || [])[1];
const probe = (f, v, a) => {
  const j = JSON.parse(run('ffprobe', ['-v', 'quiet', '-count_packets', '-show_entries', 'format=duration:stream=codec_name,height,nb_read_packets', '-of', 'json', f]).stdout), e = run('ffmpeg', ['-v', 'error', '-i', f, '-f', 'null', '-']).stderr.trim();
  return `${j.streams.map(s => s.codec_name + (s.height || '') + '[' + s.nb_read_packets + ']').join('+')} dur=${Math.round(+j.format.duration)} errors=${e ? e.split('\n')[0] : 0} 원본과 같음: ${hash(f, 'v') === hash(path.join(FX, v), 'v')} ${hash(f, 'a') === hash(path.join(FX, a), 'a')}`;
};
(async () => {
  const name = process.env.BROWSER || 'chromium', b = await pw[name].launch(), errs = [], VID = 'abcdefghijk';
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 390, height: 844 } }), p = await ctx.newPage(); p.on('pageerror', e => { if (!/youtube\.json due to access control/.test(e.message)) errs.push(e.message); });   // (이름표를 받는 중에 페이지를 옮기면 WebKit이 내는 알림)
  let O = {}, dl = [], rules = ''; p.on('download', d => dl.push(d));
  const MOCK = fs.readFileSync(path.join(__dirname, 'yt-mock.js'), 'utf8');
  await ctx.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/fx/')) return r.fulfill({ contentType: 'application/octet-stream', body: fs.readFileSync(path.join(FX, u.pathname.slice(4))) });
    if (/rules\/youtube\.json/.test(u.pathname) && rules) return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: rules });
    if (O.moved && u.pathname === '/watch' && u.searchParams.get('t') === '0') return r.fulfill({ contentType: 'text/html', body: `<script>location.replace('/w/${VID}')</script>` });
    if (/^\/(watch|w\/)/.test(u.pathname)) return r.fulfill({ contentType: 'text/html;charset=utf-8', body: `<title>${O.title} - YouTube</title><body><script>${MOCK}\n__mock(${JSON.stringify(O)})</script></body>` });
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: '<body>home</body>' });
    r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });
  await p.addInitScript(() => { window.__krCapWait = 5000; window.GM = { getValue: async (k, d) => (k === 'saveSet' ? '{"saveTo":"files","autoClean":false}' : d), setValue() {} }; });
  await p.addInitScript(S('yt-page.user.js')); await p.addInitScript(S('yt-main.user.js'));
  await p.addInitScript(`document.addEventListener('DOMContentLoaded', () => { ${LIB}\n${S('web-save.user.js')} })`);
  const job = () => p.evaluate(() => new Promise(res => { const q = indexedDB.open('kw-save'); q.onsuccess = () => { const g = q.result.transaction('jobs').objectStore('jobs').getAll(); g.onsuccess = () => { q.result.close(); const j = g.result[0]; res(j && { s: j.state, e: j.err, w: j.warn, sv: !!j.savedAt }); }; }; q.onerror = () => res(null); })).catch(() => null);
  const go = async (label, o, v, a, re = '★|360p') => {
    if (process.env.ONLY && !new RegExp(process.env.ONLY).test(label)) return;
    await p.goto('https://m.youtube.com/'); await p.waitForTimeout(500); await p.evaluate(() => { sessionStorage.clear(); localStorage.removeItem('mockq'); return new Promise(res => { const q = indexedDB.open('kw-save'); q.onsuccess = () => { const t = q.result.transaction(['jobs', 'parts'], 'readwrite'); t.objectStore('jobs').clear(); t.objectStore('parts').clear(); t.oncomplete = () => { q.result.close(); res(); }; }; }); });
    dl = []; O = Object.assign({ vid: VID, title: '바뀐 유튜브', dur: 120 }, o); await p.goto('https://m.youtube.com/watch?v=' + VID); await p.waitForTimeout(1600);
    await p.evaluate(() => document.getElementById('kr-save').click()); await p.waitForTimeout(500);
    await p.evaluate(r => { const x = [...document.querySelectorAll('#kw-savepick button')].find(y => new RegExp(r).test(y.textContent)); if (x) x.click(); }, re);
    const t0 = Date.now(); let j; while (Date.now() - t0 < 100000) { await p.waitForTimeout(300); j = await job(); if (j && (j.s === 'error' || (j.s === 'done' && j.sv))) break; }
    for (let i = 0; i < 20 && !dl.length && j && j.s === 'done'; i++) await p.waitForTimeout(150);
    let out = ''; if (dl[0]) { const f = path.join(OUT, `ytc-${name}-${label.replace(/\W/g, '') || 'x' + t0 % 1000}.mp4`); await dl[0].saveAs(f); out = probe(f, v, a); }
    console.log(`${label}: ${j ? j.s : '작업 없음'} ${out}${j && j.w ? ' ⚠' + j.w : ''}${j && j.e ? ' ' + j.e : ''} (${((Date.now() - t0) / 1000).toFixed(0)}초)`);
  };
  await go('names+api gone', { noapi: true }, '360.mp4', 'orig.mp4');
  await go('api ignored', { noop: true }, '360.mp4', 'orig.mp4');
  await go('hidden player', { noapi: true, shadow: true }, '360.mp4', 'orig.mp4');
  await go('address moved', { moved: true }, '1080.mp4', 'orig.mp4');
  await go('ad same shape', { ad: true }, '1080.mp4', 'orig.mp4');
  await go('ad renamed', { ad: true, adname: 'zz-promo' }, '1080.mp4', 'orig.mp4');
  await go('only av1', { fmt: 'av1' }, 'av1.mp4', 'orig.mp4');
  await go('only webm', { fmt: 'webm' }, 'v.webm', 'a.webm');
  await go('drm', { fmt: 'enc', dur: 120 });
  // 이름표 자동 받기: 광고 자료 이름이 바뀜 → rules만 고치면 다음에 열 때 적용, 망가진 자료는 무시
  if (!process.env.ONLY || /rules/.test(process.env.ONLY)) {
    O = { vid: VID, title: 'x', dur: 120 }; await p.evaluate(() => sessionStorage.clear());
    const ad = () => p.evaluate(() => Object.keys(JSON.parse('{"playerResponse":{"adPlacements":1,"newAdName":1,"videoDetails":1}}').playerResponse).join());
    const visit = async r => { rules = r; await p.goto('https://m.youtube.com/'); await p.evaluate(() => { localStorage.removeItem('krRulesAt'); }); await p.goto('https://m.youtube.com/watch?v=' + VID); await p.waitForTimeout(6500); await p.reload(); await p.waitForTimeout(500); return ad(); };
    console.log('rules before:', await visit('')); console.log('rules new name:', await visit(JSON.stringify({ v: 9, adKeys: ['adPlacements', 'newAdName'] })));
    console.log('rules broken:', await visit('{"v":10,"adKeys":"x","players":"[[","adSkip":5}'), '| 화면 정상:', await p.waitForSelector('#kr-bar', { state: 'attached', timeout: 8000 }).then(() => true, () => false));
  }
  console.log('errors:', JSON.stringify(errs)); await b.close();
})();
