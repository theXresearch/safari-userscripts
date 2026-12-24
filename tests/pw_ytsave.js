// YouTube 받기: ⬇ → 화질 → 받기 전용 화면 → 조각 저장 → MP4 한 개 → 저장. 원본과 조각 내용이 똑같은지(해시) 확인
const pw = require('playwright'), fs = require('fs'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
const S = n => fs.readFileSync(path.join(__dirname, '../src/', n), 'utf8'), LIB = fs.readFileSync(path.join(__dirname, '../lib/mediabunny-1.66.8-kw.min.js'), 'utf8');
const FX = path.join(__dirname, 'fixtures/yt'), OUT = path.join(__dirname, 'fixtures/out'); fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(FX, 'sorig.mp4'))) execFileSync('sh', [path.join(__dirname, 'make-yt.sh'), FX]);
const HARD = path.join(__dirname, 'fixtures/hard'); if (!fs.existsSync(path.join(HARD, 'subs/plain.mp4'))) execFileSync('sh', [path.join(__dirname, 'make-hard.sh'), HARD]);
const run = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
const hash = (f, s) => (/MD5=(\w+)/.exec(run('ffmpeg', ['-v', 'error', '-i', f, '-map', `0:${s}`, '-c', 'copy', '-f', 'md5', '-']).stdout) || [])[1];
const probe = (f, v, a) => {
  const j = JSON.parse(run('ffprobe', ['-v', 'quiet', '-count_packets', '-show_entries', 'format=duration:stream=codec_name,width,height,nb_read_packets', '-of', 'json', f]).stdout), e = run('ffmpeg', ['-v', 'error', '-i', f, '-f', 'null', '-']).stderr.trim();
  return `${j.streams.map(s => `${s.codec_name}${s.height ? s.width + 'x' + s.height : ''}[${s.nb_read_packets}]`).join('+')} dur=${Math.round(+j.format.duration)} errors=${e ? e.split('\n').length + ' ' + e.split('\n')[0] : 0} 원본과 같음: ${v ? '화면 ' + (hash(f, 'v') === hash(path.join(FX, v), 'v')) + ' ' : ''}소리 ${hash(f, 'a') === hash(path.join(FX, a), 'a')}`;
};
(async () => {
  const name = process.env.BROWSER || 'chromium', b = await pw[name].launch(), errs = [];
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 390, height: 844 } }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  let O = {}, dl = []; p.on('download', d => dl.push(d));
  const MOCK = fs.readFileSync(path.join(__dirname, 'yt-mock.js'), 'utf8');
  await ctx.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/fx/')) return r.fulfill({ contentType: 'application/octet-stream', body: fs.readFileSync(path.join(FX, u.pathname.slice(4))) });
    if (u.pathname.startsWith('/hls/')) return r.fulfill({ contentType: /m3u8$/.test(u.pathname) ? 'application/vnd.apple.mpegurl' : 'application/octet-stream', body: fs.readFileSync(path.join(HARD, u.pathname.slice(5))) });
    if (/^\/(watch|shorts)/.test(u.pathname)) return r.fulfill({ contentType: 'text/html;charset=utf-8', body: `<title>${O.title} - YouTube</title><meta property="og:title" content="앞에 본 다른 영상"><body><script>${MOCK}\n__mock(${JSON.stringify(O)})</script></body>` });
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: '<body>home</body>' });
    r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });
  await p.addInitScript(() => { window.GM = { getValue: async (k, d) => { const v = localStorage.getItem('gm_' + k); return v === null ? (k === 'saveSet' ? '{"saveTo":"files","autoClean":false}' : d) : v; }, setValue: (k, v) => localStorage.setItem('gm_' + k, v) }; });
  await p.addInitScript(S('yt-page.user.js')); await p.addInitScript(S('yt-main.user.js'));
  await p.addInitScript(`document.addEventListener('DOMContentLoaded', () => { ${LIB}\n${S('web-save.user.js')} })`);
  const jobs = () => p.evaluate(() => new Promise(res => { const q = indexedDB.open('kw-save'); q.onerror = () => res([]); q.onsuccess = () => { const d = q.result; if (!d.objectStoreNames.length) { d.close(); return res([]); } const t = d.transaction(['jobs', 'parts']), g = t.objectStore('jobs').getAll(), k = t.objectStore('parts').getAllKeys(); t.oncomplete = () => { d.close(); res(g.result.map(j => ({ s: j.state, e: j.err, w: j.warn, sv: !!j.savedAt, n: j.name, left: k.result.length, y: k.result.filter(x => /:y$/.test(x[0])).length }))); }; }; })).catch(() => []);
  const clear = async () => { await p.goto('https://m.youtube.com/'); await p.waitForTimeout(500); await p.evaluate(() => { sessionStorage.clear(); return new Promise(res => { const q = indexedDB.open('kw-save'); q.onsuccess = () => { const t = q.result.transaction(['jobs', 'parts'], 'readwrite'); t.objectStore('jobs').clear(); t.objectStore('parts').clear(); t.oncomplete = () => { q.result.close(); res(); }; }; }); }); dl = []; };
  const VID = 'abcdefghijk';
  const open = async (o, url) => { O = Object.assign({ vid: VID, title: '내 영상: 시험 / 1편', dur: 120 }, o); await clear(); await p.goto('https://m.youtube.com' + (url || '/watch?v=' + VID)); await p.waitForTimeout(1500); };
  const pick = async re => {
    await p.evaluate(() => document.getElementById('kr-save').click()); await p.waitForTimeout(400);
    const sheet = await p.evaluate(() => { const w = document.getElementById('kw-savepick'); return w ? w.innerText.replace(/\n+/g, ' | ') : '창 없음: ' + ((document.getElementById('kw-savetoast') || {}).textContent || ''); });
    await p.evaluate(r => { const x = [...document.querySelectorAll('#kw-savepick button')].find(y => new RegExp(r).test(y.textContent)); if (x) x.click(); }, re);
    return sheet;
  };
  const wait = async (max = 90) => { let j; const t = Date.now(); let k = 0; while (Date.now() - t < max * 1000) { await p.waitForTimeout(250); if (process.env.TRACE && ++k % 8 === 0) console.log('  ·', await p.evaluate(() => { const v = document.querySelector('#movie_player video'), r = []; if (v) for (let i = 0; i < v.buffered.length; i++) r.push(v.buffered.start(i).toFixed(1) + '-' + v.buffered.end(i).toFixed(1)); return document.documentElement.dataset.krCap + ' ' + JSON.stringify(window.__log) + ' ' + (v && [v.currentTime.toFixed(2), v.duration, v.paused, v.ended, v.readyState, v.seeking, document.querySelector('#movie_player').className, v.error && v.error.message, r.join()].join(' ')); }).catch(e => e.message)); j = (await jobs())[0]; if (j && (j.s === 'error' || (j.s === 'done' && j.sv))) break; } for (let i = 0; i < 20 && !dl.length && j && j.s === 'done'; i++) await p.waitForTimeout(150); return Object.assign(j || {}, { sec: ((Date.now() - t) / 1000).toFixed(1) }); };
  const done = async (label, j, v, a) => {
    let o = '';
    if (dl[0]) { const f = path.join(OUT, `yt-${name}-${label.replace(/\W/g, '')}${path.extname(dl[0].suggestedFilename())}`); await dl[0].saveAs(f); o = `"${dl[0].suggestedFilename()}" ${probe(f, v, a)}`; }
    const L = await p.evaluate(() => window.__log || {}).catch(() => ({}));
    console.log(`${label}: ${j.s} ${o}${j.w ? ' ⚠' + j.w : ''}${j.e ? ' ' + j.e : ''} | 남은 조각 ${j.y}\n    (${j.sec}초, 거절 ${L.quota}, 다시 시작 ${L.reloads || 0}, 이동 ${L.seeks}${L.vp9 ? ', VP9 보임' : ''}${L.next ? ', 다음 영상으로 넘어감' : ''}${L.err ? ', ' + L.err : ''})`);
  };
  const only = process.env.ONLY, T = async (n, f) => { if (!only || new RegExp(only).test(n)) await f(n); };

  await T('1080p', async n => {
    await open({});
    console.log('sheet:', await pick('1080p'));
    await p.waitForTimeout(2500);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '1.png' });
    console.log('받기 화면:', (await p.evaluate(() => (document.getElementById('kw-yt') || {}).innerText || '없음')).replace(/\n+/g, ' | '), '| 시청 기능 꺼짐:', await p.evaluate(() => !document.getElementById('kr-bar')));
    await done(n, await wait(), '1080.mp4', 'orig.mp4');
    console.log('끝난 화면:', (await p.evaluate(() => document.getElementById('kw-yt').innerText)).replace(/\n+/g, ' | '));
    await p.evaluate(() => [...document.querySelectorAll('#kw-yt button')].find(x => /돌아가기/.test(x.textContent)).click()); await p.waitForTimeout(1500);
    console.log('돌아옴:', p.url().replace('https://m.youtube.com', ''), '| 버튼 줄:', await p.evaluate(() => !!document.getElementById('kr-bar')), '| 받기 모드 끝:', await p.evaluate(() => sessionStorage.getItem('krSave') === null), '| 화질 설정 되돌림:', await p.evaluate(() => (JSON.parse((JSON.parse(localStorage.getItem('yt-player-quality')) || { data: '{}' }).data).quality)));
  });
  await T('ad+dub+resume+lost 720p', async n => { await open({ ad: true, dub: true, resume: 70, lose: 1 }); await pick('720p'); await done(n, await wait(), '720.mp4', 'orig.mp4'); });
  await T('audio only', async n => { await open({}); await pick('소리만'); await done(n, await wait(), '', 'orig.mp4'); });
  await T('shorts', async n => { await open({ short: true, dur: 12, vid: 'SHORTSID001' }, '/shorts/SHORTSID001'); await pick('1080p'); await done(n, await wait(), 's1080.mp4', 'sorig.mp4'); });
  await T('closed midway', async n => {
    await open({ net: 150 }); await pick('1080p'); await p.waitForTimeout(4500);
    const a = (await jobs())[0]; O.net = 15; await p.goto('https://m.youtube.com/watch?v=' + VID); await p.waitForTimeout(1500);
    const mid = (await jobs())[0];
    await p.evaluate(() => sessionStorage.removeItem('krSave')); await p.goto('https://m.youtube.com/watch?v=' + VID); await p.waitForTimeout(1500);
    console.log(`중간에 닫음: 조각 ${a.y > 2}, 다시 열면 자동으로 이어감: ${mid.s === 'run' && mid.y >= a.y}, 다른 탭에서는: ${(await jobs())[0].s}`);
    console.log('sheet:', await pick('이어받기')); await done(n, await wait(), '1080.mp4', 'orig.mp4');
  });
  await T('stuck', async n => { await open({ dead: 60 }); await pick('360p'); const j = await wait(150); await done(n, j, '360.mp4', 'orig.mp4'); O.dead = 0; await p.waitForTimeout(900); await p.evaluate(() => [...document.querySelectorAll('#kw-yt button')].find(x => /다시 시도/.test(x.textContent)).click()); await p.waitForTimeout(1500); await done(n + ' → retry', await wait(), '360.mp4', 'orig.mp4'); });
  await T('buffer full + tap', async n => {
    await open({ full: true, block: true }); await pick('720p'); await p.waitForTimeout(3500);
    const b0 = await p.$('#kw-yt button:has-text("받기 시작")'); console.log('자동 재생 막힘 → 시작 버튼:', !!b0); if (b0) await b0.click();
    await done(n, await wait(), '720.mp4', 'orig.mp4');
  });
  await T('hls address', async n => { await open({ hls: 'https://m.youtube.com/hls/sep/master.m3u8', dur: 20 }); await pick('360p'); await done(n, await wait(), '', 'orig.mp4'); });
  await T('not allowed', async n => { await open({ bad: '로그인하여 봇이 아님을 확인하세요.' }); await pick('720p'); await done(n, await wait(30)); });
  await T('live', async () => { await open({ live: true }); console.log('live:', await pick('x')); });
  await T('photos', async () => {
    await open({ short: true, dur: 12, vid: 'SHORTSID001' }, '/shorts/SHORTSID001');
    await p.evaluate(() => localStorage.setItem('gm_saveSet', '{"saveTo":"photos"}')); await p.addInitScript(() => { navigator.canShare = () => true; navigator.share = async d => { window.__shared = d.files[0].name + ':' + d.files[0].type; }; });
    await p.reload(); await p.waitForTimeout(1200); await pick('1080p');
    await p.waitForSelector('#kw-savedone', { timeout: 60000 }); await p.waitForTimeout(600); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '3.png' }); console.log('안내:', /비디오 저장/.test(await p.innerText('#kw-savedone'))); await p.click('#kw-savedone button:has-text("사진 앱에 저장")'); await p.waitForTimeout(500);
    const sh = await p.evaluate(() => window.__shared); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '2.png' }); await p.click('#kw-savedone button:has-text("저장됨")'); await p.waitForTimeout(900);
    console.log('photos:', sh, '| 화면:', (await p.evaluate(() => document.getElementById('kw-yt').innerText)).replace(/\n+/g, ' | '), '| 남은 것:', (await jobs()).length);
  });
  console.log('errors:', JSON.stringify(errs)); await b.close();
})();
