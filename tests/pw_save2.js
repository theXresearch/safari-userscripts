// 영상 받기(web-save) 까다로운 경우: 형식·따로 온 소리·중간 광고·되감기는 시각·주소 만료·서버 거부·합치는 중 새로고침·사진 앱 확인
const pw = require('playwright'), fs = require('fs'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
const S = n => fs.readFileSync(path.join(__dirname, '../src/', n), 'utf8'), LIB = fs.readFileSync(path.join(__dirname, '../lib/mediabunny-1.66.8-kw.min.js'), 'utf8');
const FX = path.join(__dirname, 'fixtures/hard'), OUT = path.join(__dirname, 'fixtures/out'); fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(FX, 'many/i.m3u8'))) execFileSync('sh', [path.join(__dirname, 'make-hard.sh'), FX]);
const probe = f => {
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-count_packets', '-show_entries', 'format=duration:stream=codec_name,nb_read_packets', '-of', 'json', f], { encoding: 'utf8' }));
  const e = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'null', '-'], { encoding: 'utf8' }).stderr.trim();
  return `${path.extname(f)} ${j.streams.map(s => `${s.codec_name}[${s.nb_read_packets}]`).join('+')} dur=${Math.round(+j.format.duration)} errors=${e ? e.split('\n').length : 0}`;
};
(async () => {
  const b = await pw[process.env.BROWSER || 'chromium'].launch(), errs = [];
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 390, height: 844 } }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  let gate = () => null, dl = [], hits = 0, token = 1;            // gate(주소) → 막을 응답
  p.on('download', d => dl.push(d));
  await ctx.route('**/*', (r, q) => {
    const u = new URL(q.url()), h = { 'access-control-allow-origin': '*' };
    if (u.hostname === 'site.test') return r.fulfill({ contentType: 'text/html;charset=utf-8', body: `<meta property="og:title" content="시험 영상"><title>시험 영상</title><body><video></video><script>const s=${JSON.stringify(u.searchParams.get('src') || '')};if(s)fetch(s)</script></body>` });
    const g = gate(u); if (g) return r.fulfill(Object.assign({ headers: h }, g));
    let f = path.join(FX, u.pathname.replace(/^\/t\d+/, ''));
    if (!fs.existsSync(f)) return r.fulfill({ status: 404, headers: h, body: '' });
    if (/\.(ts|m4s)$/.test(f)) hits++;
    r.fulfill({ status: 200, headers: h, contentType: f.endsWith('m3u8') ? 'application/vnd.apple.mpegurl' : 'application/octet-stream', body: fs.readFileSync(f) });
  });
  await p.addInitScript(() => { window.GM = { getValue: async (k, d) => { const v = localStorage.getItem('gm:' + k); return v === null ? d : JSON.parse(v); }, setValue: (k, v) => localStorage.setItem('gm:' + k, JSON.stringify(v)) }; if (!localStorage.getItem('gm:saveSet')) localStorage.setItem('gm:saveSet', JSON.stringify('{"saveTo":"files","autoClean":false}')); });
  await p.addInitScript(S('web-page.user.js'));
  const load = async (src, save = S('web-save.user.js')) => { await p.goto('https://site.test/v?src=' + encodeURIComponent(src)); await p.evaluate(LIB); await p.evaluate(save); await p.waitForTimeout(1000); };
  const pick = async (re = /./) => { await p.click('#kw-save'); await p.waitForSelector('#kw-savepick'); await p.evaluate(r => [...document.querySelectorAll('#kw-savepick button')].filter(x => x.textContent !== '닫기').find(x => new RegExp(r).test(x.textContent)).click(), re.source); };
  const idb = (st, op) => p.evaluate(([st, op]) => new Promise(res => { const q = indexedDB.open('kw-save'); q.onsuccess = () => { const g = q.result.transaction(st, op === 'clear' ? 'readwrite' : 'readonly').objectStore(st)[op](); g.onsuccess = () => { res(op === 'getAll' ? g.result.map(j => ({ s: j.state, d: j.done, t: j.total, e: j.err, w: j.warn, c: String(j.codecs || ''), cut: j.cutSec, ph: j.phase, sv: !!j.savedAt })) : op === 'count' ? g.result : 1); q.result.close(); }; }; }), [st, op]);
  const until = async (fn, ms = 25000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await p.waitForTimeout(150); } return null; };
  const finish = async name => { const j = await until(async () => { const a = await idb('jobs', 'getAll'); return a.length && a.every(x => x.s === 'error' || (x.s === 'done' && x.sv)) && a[0]; }); await until(() => dl.length, 3000);
    const o = []; for (const d of dl) { const f = path.join(OUT, name + path.extname(d.suggestedFilename())); await d.saveAs(f); o.push(probe(f)); } return `${j ? j.s : '시간 초과'} ${j ? j.d + '/' + j.t : ''} files=${dl.length} ${o.join(' & ')}${j && j.cut ? ' 광고-' + j.cut : ''}${j && j.w ? ' ⚠' + j.w : ''}${j && j.e ? ' ' + j.e : ''}`; };
  const reset = async () => { await idb('jobs', 'clear'); await idb('parts', 'clear'); dl = []; hits = 0; gate = () => null; };

  for (const n of ['h264', 'hevc', 'mp3', 'ac3', 'disc', 'many']) { await load(`https://cdn.test/${n}/i.m3u8`); await reset(); await pick(); console.log(n + ':', await finish(n)); await reset(); }
  await load('https://cdn.test/sep/master.m3u8'); await reset(); await pick(); console.log('sep:', await finish('sep')); console.log('parts cleaned: only output left =', await idb('parts', 'count')); await reset();
  await pick(/소리만/); console.log('audio only:', await finish('aud')); await reset();

  // 주소 만료 ①: 같은 목록을 다시 읽으면 새 주소 (목록은 token이 든 주소를 돌려줌)
  const list = () => fs.readFileSync(path.join(FX, 'h264/i.m3u8'), 'utf8').replace(/^(?!#)(\S+)$/gm, `/t${token}/h264/$1`);
  const tokenGate = u => { if (u.pathname === '/live.m3u8' || u.pathname === '/other.m3u8') return { status: 200, contentType: 'application/vnd.apple.mpegurl', body: list() };
    const m = /^\/t(\d+)\//.exec(u.pathname); if (m) { if (+m[1] === 1 && hits >= 4) token = 2; if (+m[1] !== token) return { status: 403, body: '' }; } return null; };
  token = 1; hits = 0; gate = tokenGate; await load('https://cdn.test/live.m3u8'); await pick(); console.log('expired → same list:', await finish('exp1')); await reset();
  // ②: 목록 주소까지 만료 → 안내, 영상을 다시 재생해 새 목록이 잡히면 저절로 이어받음
  let dead = false; token = 1; hits = 0; gate = u => (u.pathname === '/live.m3u8' && dead ? { status: 403, body: '' } : (/^\/t/.test(u.pathname) && hits >= 4 && (dead = true), tokenGate(u)));
  await load('https://cdn.test/live.m3u8'); await pick(); const w = await until(async () => { const j = (await idb('jobs', 'getAll'))[0]; return j && j.s === 'error' && j; });
  console.log('expired → waits:', w && w.e); await p.waitForTimeout(3500); hits = 0;
  await p.evaluate(() => fetch('https://cdn.test/other.m3u8')); await until(async () => (await idb('jobs', 'getAll'))[0].s !== 'error');
  console.log('replay → resumes:', await finish('exp2'), '| 다시 받은 조각:', hits); await reset();
  // ③ 서버가 동시에 많이 받으면 429 → 줄여서 끝까지
  let live = 0, refused = 0; await ctx.route('**/busy/*.ts', async (r, q) => { if (live >= 3) { refused++; return r.fulfill({ status: 429, headers: { 'access-control-allow-origin': '*' }, body: '' }); } live++; await new Promise(z => setTimeout(z, 150)); live--; r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(FX, 'h264', path.basename(new URL(q.url()).pathname))) }); });
  gate = u => (u.pathname === '/busy/i.m3u8' ? { status: 200, contentType: 'application/vnd.apple.mpegurl', body: fs.readFileSync(path.join(FX, 'h264/i.m3u8')) } : null);
  await load('https://cdn.test/busy/i.m3u8'); await pick(); console.log('busy server:', await finish('busy'), '| refused some:', refused > 0); await reset();
  // ④ 합치는 중에 새로고침 → 다시 열면 받지 않고 합치기만 다시
  const hang = S('web-save.user.js').replace("onProgress(Math.min(0.99, hi / whole)); await sleep(0);", 'await sleep(1e6);');   // 합치는 도중에 멈춰 둠
  await load('https://cdn.test/h264/i.m3u8', hang); await pick();
  await until(async () => { const j = (await idb('jobs', 'getAll'))[0]; return j && j.d === j.t; }); await p.waitForTimeout(800); hits = 0; await load(''); console.log('reload while merging:', await finish('merge'), '| 다시 받은 조각:', hits); await reset();
  await load('https://cdn.test/h264/i.m3u8', hang); await pick(); await until(async () => { const j = (await idb('jobs', 'getAll'))[0]; return j && j.d === j.t; }); await p.waitForTimeout(800); await load('', hang); await p.waitForTimeout(1500); await load('');
  console.log('died twice while merging:', await finish('twice')); await reset();
  // ⑤ 망가진 조각(안내 페이지·잘린 파일)은 "완료"로 저장하지 않음
  gate = u => (/h264\/i[3-9]\.ts/.test(u.pathname) ? { status: 200, body: '<html>blocked</html>' } : null); await load('https://cdn.test/h264/i.m3u8'); await pick(); console.log('html instead of video:', (await finish('html')).slice(0, 40)); await reset();
  // ⑥ 사진 앱: 공유를 취소하면 그대로 남고, 저장하면 더 묻지 않음 (임시 파일은 10분 뒤 자동 삭제)
  await p.evaluate(() => localStorage.setItem('gm:saveSet', JSON.stringify('{"saveTo":"photos"}'))); await load('https://cdn.test/h264/i.m3u8');
  await p.evaluate(() => { navigator.canShare = () => true; navigator.share = async d => { if (!window.__f) { window.__f = 'x'; throw new DOMException('c', 'AbortError'); } window.__f = d.files[0].type + ' ' + (d.files[0].size > 5e5); }; }); await pick();
  await p.waitForSelector('#kw-savedone', { timeout: 20000 }); const tapBar = t => p.evaluate(t => [...document.querySelectorAll('#kw-savedone button')].find(x => x.textContent.includes(t)).click(), t);
  await tapBar('사진 앱에 저장'); await p.waitForTimeout(500); const kept = !!(await p.$('#kw-savedone')); await tapBar('사진 앱에 저장'); await p.waitForTimeout(700);
  console.log('photos: shared', await p.evaluate(() => window.__f), '| after cancel still there:', kept, '| after save asks again:', !!(await p.$('#kw-savedone')), '| file kept for now:', await idb('jobs', 'count'));
  console.log('errors:', JSON.stringify(errs)); await b.close();
})();
