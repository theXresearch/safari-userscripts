// 실제 YouTube 점검 (직접 실행: node tests/live_check.js — GitHub 서버는 YouTube가 항상 막아서 자동 실행은 두지 않음): 공개 영상 하나를 ⬇ → 화질 → 저장까지 해 봄
//  정상 = 끝코드 0 · YouTube가 이 서버의 접속을 막음(봇 확인) = 판단 불가, 0 · 받기가 안 됨 = 1
const pw = require('playwright'), fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const S = n => fs.readFileSync(path.join(__dirname, '../src/', n), 'utf8'), LIB = fs.readFileSync(path.join(__dirname, '../lib/mediabunny-1.66.8-kw.min.js'), 'utf8');
const VID = process.argv[2] || 'jNQXAC9IVRw';                // 'Me at the zoo' (YouTube 첫 영상, 19초)
(async () => {
  const b = await pw.webkit.launch(), ctx = await b.newContext({ ...pw.devices['iPhone 15'], locale: 'ko-KR', acceptDownloads: true }), p = await ctx.newPage(), dl = [];
  p.on('download', d => dl.push(d));
  await p.addInitScript(() => { window.GM = { getValue: async (k, d) => (k === 'saveSet' ? '{"saveTo":"files"}' : d), setValue() {} }; });
  await p.addInitScript(S('yt-page.user.js')); await p.addInitScript(S('yt-main.user.js')); await p.addInitScript(`if (top === window) document.addEventListener('DOMContentLoaded', () => { ${LIB}\n${S('web-save.user.js')} })`);
  const end = async (code, msg) => { console.log(msg); if (code) await p.screenshot({ path: 'live-check.png' }).catch(() => {}); await b.close(); process.exit(code); };
  const cap = () => p.evaluate(() => document.documentElement.dataset.krCap || '').catch(() => '');
  const blocked = async () => /google\.com\/sorry/.test(p.url()) || await p.evaluate(() => /봇이 아님|not a bot|confirm you/i.test(document.body.innerText)).catch(() => false);
  await p.goto('https://m.youtube.com/', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); await p.waitForTimeout(3000);
  await p.goto('https://m.youtube.com/watch?v=' + VID, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); await p.waitForTimeout(8000);
  if (await blocked()) return end(0, '판단 불가: YouTube가 이 서버의 접속을 막음');
  if (!(await p.$('#kr-save'))) return end(1, '✗ 버튼 줄이 나타나지 않음');
  await p.evaluate(() => document.getElementById('kr-save').click()); await p.waitForTimeout(1200);
  const sheet = await p.evaluate(() => { const w = document.getElementById('kw-savepick'); if (!w) return ''; const t = w.innerText.replace(/\n+/g, ' | '); [...w.querySelectorAll('button')].find(x => /★/.test(x.textContent)).click(); return t; });
  if (!sheet) return end(1, '✗ 화질 창이 열리지 않음');
  console.log('화질 창:', sheet);
  let last = ''; for (let i = 0; i < 60 && !dl.length; i++) { await p.waitForTimeout(2000); last = (await cap()) || last; if (/"st":"err"/.test(last)) break; }
  if (!dl.length) return end(await blocked() || /봇|bot/i.test(last) ? 0 : 1, (await blocked() || /봇|bot/i.test(last) ? '판단 불가: 접속을 막음 ' : '✗ 받지 못함 ') + last);
  await dl[0].saveAs('live-check.mp4');
  const f = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,height:format=duration', '-of', 'compact', 'live-check.mp4'], { encoding: 'utf8' }).stdout.trim().replace(/\n/g, ' ');
  const ok = /codec_name=h264/.test(f) && /codec_name=aac/.test(f) && /duration=1[89]/.test(f);
  await p.waitForTimeout(4000); const back = !(await p.$('#kw-yt')) && !!(await p.$('#kr-bar'));
  return end((ok || process.argv[2]) && back ? 0 : 1, `${ok ? '✓' : '·'} 저장: ${dl[0].suggestedFilename()} ${f} | 저절로 돌아옴: ${back}`);
})();
