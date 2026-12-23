// 영상 받기(web-save): DASH(.mpd) 여러 방식 + 자막을 MP4 안에 넣기
const pw = require('playwright'), fs = require('fs'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
const S = n => fs.readFileSync(path.join(__dirname, '../src/', n), 'utf8'), LIB = fs.readFileSync(path.join(__dirname, '../lib/mediabunny-1.66.8-kw.min.js'), 'utf8');
const FX = path.join(__dirname, 'fixtures/hard'), OUT = path.join(__dirname, 'fixtures/out'); fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(FX, 'subs/plain.mp4'))) execFileSync('sh', [path.join(__dirname, 'make-hard.sh'), FX]);
const run = (c, a) => spawnSync(c, a, { encoding: 'utf8' });
const probe = f => {
  const j = JSON.parse(run('ffprobe', ['-v', 'quiet', '-count_packets', '-show_entries', 'format=duration:stream=codec_name,height,nb_read_packets,codec_type:stream_tags=language:stream_disposition=default', '-of', 'json', f]).stdout);
  const e = (run('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v?', '-map', '0:a?', '-f', 'null', '-']).stderr + run('ffprobe', ['-v', 'warning', f]).stderr).trim();
  const subs = j.streams.filter(s => s.codec_type === 'subtitle').map((s, i) => `${s.codec_name}/${s.tags && s.tags.language}${s.disposition.default ? '*' : ''}{${run('ffmpeg', ['-v', 'error', '-i', f, '-map', `0:s:${i}`, '-f', 'srt', '-']).stdout.replace(/\r/g, '').trim().replace(/\n\n/g, ' | ').replace(/\n/g, ' ').replace(/00:00:/g, '')}}`);
  return `${j.streams.filter(s => s.codec_type !== 'subtitle').map(s => `${s.codec_name}${s.height || ''}[${s.nb_read_packets}]`).join('+')} dur=${Math.round(+j.format.duration)} errors=${e ? e.split('\n').length + ' ' + e.split('\n')[0] : 0}${subs.length ? ' ' + subs.join(' ') : ''}`;
};
(async () => {
  const b = await pw[process.env.BROWSER || 'chromium'].launch(), errs = [];
  const ctx = await b.newContext({ acceptDownloads: true, viewport: { width: 390, height: 844 } }), p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  let dl = [], ranges = 0; p.on('download', d => dl.push(d));
  await ctx.route('**/*', (r, q) => {
    const u = new URL(q.url()), h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };
    if (u.hostname === 'site.test') { const src = u.searchParams.getAll('src'), tr = u.searchParams.get('track') || ''; return r.fulfill({ contentType: 'text/html;charset=utf-8', body: `<meta property="og:title" content="시험 영상"><title>시험 영상</title><body><video crossorigin>${tr}</video><script>${JSON.stringify(src)}.forEach(s=>fetch(s))</script></body>` }); }
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
    const f = path.join(FX, u.pathname); if (!fs.existsSync(f)) return r.fulfill({ status: 404, headers: h, body: '' });
    const body = fs.readFileSync(f), m = /bytes=(\d+)-(\d*)/.exec(q.headers().range || ''), ct = f.endsWith('m3u8') ? 'application/vnd.apple.mpegurl' : f.endsWith('mpd') ? 'application/dash+xml' : 'application/octet-stream';
    if (m) { ranges++; const a = +m[1], z = Math.min(m[2] ? +m[2] : body.length - 1, body.length - 1); return r.fulfill({ status: 206, headers: Object.assign({ 'content-range': `bytes ${a}-${z}/${body.length}` }, h), contentType: ct, body: body.subarray(a, z + 1) }); }
    r.fulfill({ status: 200, headers: h, contentType: ct, body });
  });
  await p.addInitScript(() => { window.GM = { getValue: async (k, d) => (k === 'saveSet' ? '{"saveTo":"files","autoClean":false}' : d), setValue() {} }; });
  await p.addInitScript(S('web-page.user.js'));
  const load = async (srcs, track = '') => { await p.goto('https://site.test/v?' + srcs.map(s => 'src=' + encodeURIComponent('https://cdn.test/' + s)).join('&') + '&track=' + encodeURIComponent(track)); await p.evaluate(LIB); await p.evaluate(S('web-save.user.js')); await p.waitForTimeout(1200); };
  const jobs = () => p.evaluate(() => new Promise(res => { const q = indexedDB.open('kw-save'); q.onsuccess = () => { const g = q.result.transaction('jobs').objectStore('jobs').getAll(); g.onsuccess = () => { q.result.close(); res(g.result.map(j => ({ s: j.state, d: j.done, t: j.total, e: j.err, w: j.warn, sub: j.subsIn, se: j.subErr, sv: !!j.savedAt }))); }; }; }));
  const reset = async () => { await p.evaluate(() => new Promise(res => { const q = indexedDB.open('kw-save'); q.onsuccess = () => { const t = q.result.transaction(['jobs', 'parts'], 'readwrite'); t.objectStore('jobs').clear(); t.objectStore('parts').clear(); t.oncomplete = () => { q.result.close(); res(); }; }; })); dl = []; ranges = 0; };
  const go = async (label, srcs, { re = /./, track = '' } = {}) => {
    await load(srcs, track); await reset(); await p.click('#kw-save'); await p.waitForTimeout(700);
    if (!(await p.$('#kw-savepick'))) { const t = await p.evaluate(() => (document.getElementById('kw-savepanel') || {}).innerText || ''); console.log(`${label}: 받을 수 없음 | ${(/읽기 실패: ([^\n]*)/.exec(t) || [])[1] || t.slice(0, 80)}`); return; }
    const sheet = await p.evaluate(() => [...document.querySelectorAll('#kw-savepick button')].map(x => x.textContent).filter(x => x !== '닫기').join(' / ') + ((/💬[^\n]*/.exec(document.getElementById('kw-savepick').innerText) || [''])[0]));
    await p.evaluate(r => [...document.querySelectorAll('#kw-savepick button')].filter(x => x.textContent !== '닫기').find(x => new RegExp(r).test(x.textContent)).click(), re.source);
    let j; for (let i = 0; i < 150; i++) { await p.waitForTimeout(150); j = (await jobs())[0]; if (j && (j.s === 'error' || (j.s === 'done' && j.sv))) break; } for (let i = 0; i < 20 && !dl.length && j && j.s === 'done'; i++) await p.waitForTimeout(150);
    let o = ''; if (dl[0]) { const f = path.join(OUT, 's3-' + label.replace(/\W/g, '') + '.mp4'); await dl[0].saveAs(f); o = probe(f); }
    console.log(`${label}: ${j ? j.s : '작업 없음'} ${o}${j && j.w ? ' ⚠' + j.w : ''}${j && j.e ? ' ' + j.e : ''}${j && j.se ? ' 자막오류:' + j.se : ''}${ranges ? ' ranges' : ''}\n    [${sheet}]`);
  };
  await go('dash timeline', ['dtl/m.mpd', 'dtl/chunk-stream0-00001.m4s']);
  await go('dash number 180p', ['dnum/m.mpd'], { re: /180p/ });
  await go('dash list ranges', ['done/m.mpd']);
  await go('dash single file', ['dbase/m.mpd', 'dbase/m-stream0.mp4']);
  await go('dash two periods', ['dper/m.mpd']);
  await go('dash audio only', ['dtl/m.mpd'], { re: /소리만/ });
  await go('dash drm', ['drm/m.mpd']);
  await go('hls subs', ['subs/master.m3u8']);
  await go('side track + thumbs', ['h264/i.m3u8', 'subs/thumb.vtt'], { track: '<track kind=subtitles srclang=ko label=Korean src="https://cdn.test/subs/ko.vtt" default>' });
  await go('mp4 file + srt', ['subs/plain.mp4', 'subs/en.srt']);
  await go('broken sub keeps video', ['h264/i.m3u8'], { track: '<track kind=subtitles srclang=ko src="https://cdn.test/subs/none.vtt">' });
  console.log('errors:', JSON.stringify(errs)); await b.close();
})();
