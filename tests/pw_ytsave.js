// YouTube 받기: ⬇ → 화질 → 받기 전용 화면 → 조각 저장 → MP4 한 개 → 저장. 원본과 조각 내용이 똑같은지(해시) 확인
const pw = require('playwright'), fs = require('fs'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
const S = n => fs.readFileSync(path.join(__dirname, '../src/', n), 'utf8'), LIB = fs.readFileSync(path.join(__dirname, '../lib/mediabunny-1.66.8-kw.min.js'), 'utf8');
const FX = path.join(__dirname, 'fixtures/yt'), OUT = path.join(__dirname, 'fixtures/out'); fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(FX, 'art.jpg'))) execFileSync('sh', [path.join(__dirname, 'make-yt.sh'), FX]);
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
    if (/^\/(watch|shorts)/.test(u.pathname)) return r.fulfill({ contentType: 'text/html;charset=utf-8', body: `<title>${O.title} - YouTube</title><meta property="og:title" content="앞에 본 다른 영상"><body><script>var ytInitialData = ${JSON.stringify(O.data || {})};</script><script>${MOCK}\n__mock(${JSON.stringify(O.badMusic && u.hostname.startsWith('music.') ? Object.assign({}, O, { bad: O.badMusic }) : O)})</script></body>` });
    const img = f => r.fulfill({ contentType: 'image/jpeg', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(FX, f)) });
    if (u.hostname === 'i.ytimg.com' && /maxres/.test(u.pathname) && !O.nomax) return img('max.jpg');
    if (u.hostname === 'i.ytimg.com' && /sddefault/.test(u.pathname)) return img('sd.jpg');
    if (u.hostname === 'lh3.test' && /=w600-h600/.test(u.pathname)) return img('art.jpg');
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: '<body>home</body>' });
    r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });
  const gm = {}; await p.exposeFunction('__gmGet', k => gm[k] || ''); await p.exposeFunction('__gmSet', (k, v) => { gm[k] = v; });   // 모든 사이트가 함께 쓰는 저장소
  await p.addInitScript(() => { window.GM = { getValue: async (k, d) => { if (k === 'ytAsk') return (await window.__gmGet(k)) || d; const v = localStorage.getItem('gm_' + k); return v === null ? (k === 'saveSet' ? '{"saveTo":"files","autoClean":false}' : d) : v; }, setValue: (k, v) => (k === 'ytAsk' ? window.__gmSet(k, v) : localStorage.setItem('gm_' + k, v)) }; });
  await p.addInitScript(S('yt-page.user.js')); await p.addInitScript(S('yt-main.user.js'));
  await p.addInitScript(`document.addEventListener('DOMContentLoaded', () => { ${LIB}\n${S('web-save.user.js')} })`);
  const jobs = () => p.evaluate(() => new Promise(res => { const q = indexedDB.open('kw-save'); q.onerror = () => res([]); q.onsuccess = () => { const d = q.result; if (!d.objectStoreNames.length) { d.close(); return res([]); } const t = d.transaction(['jobs', 'parts']), g = t.objectStore('jobs').getAll(), k = t.objectStore('parts').getAllKeys(); t.oncomplete = () => { d.close(); res(g.result.map(j => ({ s: j.state, e: j.err, w: j.warn, sv: !!j.savedAt, n: j.name, left: k.result.length, y: k.result.filter(x => /:y$/.test(x[0])).length }))); }; }; })).catch(() => []);
  const clear = async () => { await p.goto('https://m.youtube.com/'); await p.waitForTimeout(500); await p.evaluate(() => { sessionStorage.clear(); return new Promise(res => { const q = indexedDB.open('kw-save'); q.onsuccess = () => { const t = q.result.transaction(['jobs', 'parts'], 'readwrite'); t.objectStore('jobs').clear(); t.objectStore('parts').clear(); t.oncomplete = () => { q.result.close(); res(); }; }; }); }); dl = []; };
  const VID = 'abcdefghijk';
  const open = async (o, url) => { O = Object.assign({ vid: VID, title: '내 영상: 시험 / 1편', dur: 120 }, o); await clear(); await p.goto((/ytm$/.test(url) ? 'https://music.youtube.com' : 'https://m.youtube.com') + (url || '/watch?v=' + VID)); await p.waitForTimeout(1500); };
  const pick = async re => {
    await p.evaluate(() => document.getElementById('kr-save').click()); await p.waitForTimeout(400);
    const sheet = await p.evaluate(() => { const w = document.getElementById('kw-savepick'); return w ? w.innerText.replace(/\n+/g, ' | ') : '창 없음: ' + ((document.getElementById('kw-savetoast') || {}).textContent || ''); });
    await p.evaluate(r => { const x = [...document.querySelectorAll('#kw-savepick button')].find(y => new RegExp(r).test(y.textContent)); if (x) x.click(); }, re);
    return sheet;
  };
  const wait = async (max = 90) => { let j; const t = Date.now(); let k = 0; while (Date.now() - t < max * 1000) { await p.waitForTimeout(250); if (process.env.TRACE && ++k % 8 === 0) console.log('  ·', await p.evaluate(() => { const v = document.querySelector('#movie_player video'), r = []; if (v) for (let i = 0; i < v.buffered.length; i++) r.push(v.buffered.start(i).toFixed(1) + '-' + v.buffered.end(i).toFixed(1)); return document.documentElement.dataset.krCap + ' ' + JSON.stringify(window.__log) + ' ' + (v && [v.currentTime.toFixed(2), v.duration, v.paused, v.ended, v.readyState, v.seeking, document.querySelector('#movie_player').className, v.error && v.error.message, r.join()].join(' ')); }).catch(e => e.message)); j = (await jobs())[0]; if (j && (j.s === 'error' || (j.s === 'done' && j.sv))) break; } for (let i = 0; i < 20 && !dl.length && j && j.s === 'done'; i++) await p.waitForTimeout(150); await p.waitForTimeout(700); const scr = await p.evaluate(() => { window.__same = 1; return ((document.getElementById('kw-yt') || {}).innerText || '').replace(/\n+/g, ' | '); }).catch(() => ''); return Object.assign(j || {}, { scr, sec: ((Date.now() - t) / 1000).toFixed(1) }); };
  const done = async (label, j, v, a) => {
    let o = '';
    if (dl[0]) { const f = path.join(OUT, `yt-${name}-${label.replace(/\W/g, '')}${path.extname(dl[0].suggestedFilename())}`); await dl[0].saveAs(f); o = `"${dl[0].suggestedFilename()}" ${probe(f, v, a)}`; }
    const L = await p.evaluate(() => window.__log || {}).catch(() => ({}));
    console.log(`${label}: ${j.s} ${o}${j.w ? ' ⚠' + j.w : ''}${j.e ? ' ' + j.e : ''}${/^blob:/.test(p.url()) ? ' ‼ 저장하지 않고 영상 페이지로 넘어가 버림' : ''} | 남은 조각 ${j.y}\n    (${j.sec}초, 거절 ${L.quota}, 다시 시작 ${L.reloads || 0}, 이동 ${L.seeks}${L.vp9 ? ', VP9 보임' : ''}${L.next ? ', 다음 영상으로 넘어감' : ''}${L.err ? ', ' + L.err : ''})`);
  };
  const only = process.env.ONLY, T = async (n, f) => { if (!only || new RegExp(only).test(n)) await f(n); };

  await T('1080p', async n => {
    await open({});
    console.log('sheet:', await pick('1080p'));
    await p.waitForTimeout(2500);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '1.png' });
    console.log('받기 화면:', (await p.evaluate(() => (document.getElementById('kw-yt') || {}).innerText || '없음')).replace(/\n+/g, ' | '), '| 시청 기능 꺼짐:', await p.evaluate(() => !document.getElementById('kr-bar')));
    const j1 = await wait(); await done(n, j1, '1080.mp4', 'orig.mp4');
    console.log('끝난 화면:', j1.scr); await p.waitForTimeout(3500);      // 아무것도 누르지 않음 → 저절로 보던 화면으로
    console.log('저절로 돌아옴: 새로고침 없음', await p.evaluate(() => !!window.__same && !document.getElementById('kw-yt') && !document.getElementById('kw-savedone')), '| 소리·화질 되돌림:', await p.evaluate(() => { const v = document.querySelector('video'); return !v.muted + ' ' + v.paused + ' ' + window.__log.sets.slice(-1); }));
    console.log('돌아옴:', p.url().replace('https://m.youtube.com', ''), '| 버튼 줄:', await p.evaluate(() => !!document.getElementById('kr-bar')), '| 받기 모드 끝:', await p.evaluate(() => sessionStorage.getItem('krSave') === null), '| 화질 설정 되돌림:', await p.evaluate(() => (JSON.parse((JSON.parse(localStorage.getItem('yt-player-quality')) || { data: '{}' }).data).quality)));
  });
  await T('ad+dub+resume+lost 720p', async n => { await open({ ad: true, dub: true, resume: 70, lose: 1 }); await pick('720p'); await done(n, await wait(), '720.mp4', 'orig.mp4'); });
  await T('audio only', async n => { await open({}); await pick('음악으로'); await done(n, await wait(), '', 'orig.mp4'); });
  // 음악: 곡 정보·표지가 파일 안에 들어가고, 누르지 않아도 저장되는지 (보관 장소가 '사진 앱'이어도)
  const tags = f => { const j = JSON.parse(run('ffprobe', ['-v', 'quiet', '-show_entries', 'format_tags:stream=codec_type,width,height', '-of', 'json', f]).stdout), t = j.format.tags, v = j.streams.find(x => x.codec_type === 'video'); const px = v ? [...spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v', '-vf', 'scale=3:3', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']).stdout] : []; const col = i => { const [r, g, b] = px.slice(i * 3); return r > 150 && g > 150 ? '노랑' : r > 150 ? '빨강' : g > 90 ? '초록' : b > 150 ? '파랑' : '검정'; }; return `곡=${t.title} 가수=${t.artist} 앨범=${t.album || '-'} 연도=${t.date || '-'} 표지=${v ? v.width + 'x' + v.height + ' ' + [...new Set([0, 1, 2, 3, 4, 5, 6, 7, 8].map(col))].join() : '없음'}`; };
  const music = async (label, o, url) => {
    await open(Object.assign({ cat: 'Music' }, o), url); await p.evaluate(() => localStorage.setItem('gm_saveSet', '{"saveTo":"photos"}')); await p.reload(); await p.waitForTimeout(1500);
    const sheet = await pick('음악으로 받기'), j = await wait();
    let t = '저장 안 됨'; if (dl[0]) { const f = path.join(OUT, `yt-${name}-${label.replace(/\W/g, '')}.m4a`); await dl[0].saveAs(f); t = `${path.extname(dl[0].suggestedFilename())} ${tags(f)} 소리 같음=${hash(f, 'a') === hash(path.join(FX, 'orig.mp4'), 'a')}`; }
    await p.waitForTimeout(700); console.log(`${label}: ${j.s} ${t}${j.e || ''}\n    [${sheet}]\n    화면: ${j.scr} | 사진 앱 줄: ${await p.evaluate(() => !!document.getElementById('kw-savedone'))}`);
    await p.evaluate(() => localStorage.removeItem('gm_saveSet'));
  };
  await T('music topic', n => music(n, { title: 'Dynamite', author: 'BTS - Topic', desc: 'Provided to YouTube by HYBE\n\nDynamite · BTS\n\nBE\n\n℗ BIGHIT MUSIC / HYBE\n\nReleased on: 2020-11-20\n\nAuto-generated by YouTube.' }));
  await T('music panel', n => music(n, { title: "IU '밤편지' MV", author: '1theK', data: { currentVideoEndpoint: { watchEndpoint: { videoId: VID } }, engagementPanels: [{ a: { items: [{ cards: [{ videoAttributeViewModel: { title: '밤편지', subtitle: '아이유', secondarySubtitle: { content: 'Palette' }, image: { sources: [{ url: 'https://lh3.test/x=w120-h120-l90-rj' }] } } }] }] } }] } }));
  await T('music title', n => music(n, { title: '이문세 - 옛사랑 [Official Video]', author: '이문세 공식', nomax: true }));
  await T('music.youtube.com', async n => {
    await music(n, { title: 'Dynamite', author: 'BTS' }, '/watch?v=' + VID + '&list=PL1&ytm'); await p.waitForTimeout(3500);   // 같은 화면에서 받고, 아무것도 누르지 않아도 듣던 재생목록으로
    console.log('음악 화면으로 저절로:', p.url(), await p.evaluate(() => !document.getElementById('kw-yt') && sessionStorage.getItem('krSave') === null), '| 낮은 화질 안 남음:', await p.evaluate(() => localStorage.getItem('yt-player-quality') + ' ' + window.__log.sets.slice(-1)));
  });
  await T('music fallback', async n => {        // YouTube Music에서 안 되면 저절로 m.youtube.com에서 받음
    await p.goto('https://music.youtube.com/'); await p.evaluate(() => new Promise(res => { const q = indexedDB.open('kw-save'); q.onsuccess = () => { const t = q.result.transaction(['jobs', 'parts'], 'readwrite'); t.objectStore('jobs').clear(); t.objectStore('parts').clear(); t.oncomplete = () => { q.result.close(); res(); }; }; }));   // 앞 시험에서 받은 곡이 남아 있지 않게
    await music(n, { title: 'Dynamite', author: 'BTS', badMusic: '재생할 수 없음', vid: 'MUSICBAD001' }, '/watch?v=MUSICBAD001&list=PL1&ytm'); console.log('받은 곳:', new URL(p.url()).hostname);
    await p.evaluate(() => [...document.querySelectorAll('#kw-yt button')].pop().click()); await p.waitForTimeout(1500); console.log('돌아온 곳:', p.url());
  });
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
    console.log('저전력 모드 → 누를 것 없음:', !(await p.$('#kw-yt button:has-text("받기 시작")')));
    await done(n, await wait(), '720.mp4', 'orig.mp4');
  });
  await T('needs tap', async n => {
    await open({ block: 'strict' }); await pick('360p'); await p.waitForSelector('#kw-yt button:has-text("받기 시작")', { timeout: 20000 }); console.log('정말 막혔을 때만 시작 버튼: true');
    await p.click('#kw-yt button:has-text("받기 시작")'); await done(n, await wait(), '360.mp4', 'orig.mp4');
  });
  await T('hls address', async n => { await open({ hls: 'https://m.youtube.com/hls/sep/master.m3u8', dur: 20 }); await pick('360p'); await done(n, await wait(), '', 'orig.mp4'); });
  await T('not allowed', async n => { await open({ bad: '로그인하여 봇이 아님을 확인하세요.' }); await pick('720p'); await done(n, await wait(30)); });
  await T('live', async () => { await open({ live: true }); console.log('live:', await pick('x')); });
  // 저장하는 순간 페이지가 넘어가 버린 경우: 받은 영상이 남아 있고, 돌아오면 공유 화면으로 직접 저장할 수 있어야 함
  const edit = o => p.evaluate(o => new Promise(res => { const q = indexedDB.open('kw-save'); q.onsuccess = () => { const t = q.result.transaction('jobs', 'readwrite'), s = t.objectStore('jobs'); s.getAll().onsuccess = e => e.target.result.forEach(j => { s.put(Object.assign(j, o)); if (o.mark) { sessionStorage.setItem('kwSaving', j.id); window.__id = j.id; } }); t.oncomplete = () => { q.result.close(); res(); }; }; }), o);
  await T('save failed', async () => {
    await p.addInitScript(() => { navigator.canShare = () => true; navigator.share = async d => { sessionStorage.setItem('shared', d.files[0].name + ':' + d.files[0].type + ':' + Object.keys(d)); }; });
    await open({ short: true, dur: 12, vid: 'SHORTSID001' }, '/shorts/SHORTSID001'); await pick('1080p'); await wait(); await p.waitForTimeout(500);
    await edit({ mark: 1, savedAt: Date.now() }); await p.evaluate(() => sessionStorage.setItem('krSave', JSON.stringify({ id: window.__id, vid: 'SHORTSID001', q: 1080, back: 'https://m.youtube.com/shorts/SHORTSID001' }))); dl = []; await p.goto('https://m.youtube.com/watch?v=SHORTSID001'); await p.waitForSelector('#kw-yt button:has-text("저장하기")', { timeout: 20000 });
    await p.waitForTimeout(700); await p.click('#kw-yt button:has-text("저장하기")'); await p.waitForTimeout(1200);
    console.log('save failed: 같은 방법 되풀이:', dl.length, '| 공유:', await p.evaluate(() => sessionStorage.getItem('shared')), '| 더 묻지 않음:', !(await p.$('#kw-savedone')) && !(await p.$('#kw-yt')), '| 돌아간 곳:', p.url().slice(21));
    // 예전 버전이 '저장함'으로 적어 놓고 저장하지 못한 영상 → 다시 저장, 답하지 않은 '저장됐나요?' → 더 묻지 않음
    await edit({ saver: 0, byHand: false, savedAt: 1 }); dl = []; await p.goto('https://m.youtube.com/'); await p.waitForTimeout(2500); console.log('old version leftover → saved again:', dl.length, '| 지워지지 않음:', (await jobs()).length);
    await edit({ saver: 2, byHand: true, savedAt: 0, sharedAt: 5 }); dl = []; await p.goto('https://m.youtube.com/watch?v=SHORTSID001'); await p.waitForTimeout(2500); console.log('old question gone:', !(await p.$('#kw-savedone')), dl.length);
    // 파일이 안 보일 때: ⬇를 다시 누르면 '받아 둔 것 다시 저장'
    await p.evaluate(() => sessionStorage.removeItem('shared')); console.log('sheet has re-save:', /받아 둔 1080p 다시 저장/.test(await pick('받아 둔')), '|', await p.waitForTimeout(500).then(() => p.evaluate(() => sessionStorage.getItem('shared'))));
  });
  await T('photos', async () => {
    await open({ short: true, dur: 12, vid: 'SHORTSID001' }, '/shorts/SHORTSID001');
    await p.evaluate(() => localStorage.setItem('gm_saveSet', '{"saveTo":"photos"}')); await p.addInitScript(() => { navigator.canShare = () => true; navigator.share = async d => { sessionStorage.setItem('shared', d.files[0].name + ':' + d.files[0].type + ':' + Object.keys(d)); }; });
    await p.reload(); await p.waitForTimeout(1200); await pick('1080p');
    await p.waitForSelector('#kw-yt button:has-text("사진 앱에 저장")', { timeout: 60000 }); await p.waitForTimeout(700); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '3.png' });
    await p.click('#kw-yt button:has-text("사진 앱에 저장")'); await p.waitForTimeout(1500);
    console.log('photos:', await p.evaluate(() => sessionStorage.getItem('shared')), '| 한 번 누르면 끝:', !(await p.$('#kw-yt')) && !(await p.$('#kw-savedone')), '| 돌아간 곳:', p.url().slice(21), '| 10분 뒤 자동 정리 예약:', (await jobs())[0].sv);
  });
  console.log('errors:', JSON.stringify(errs)); await b.close();
})();
