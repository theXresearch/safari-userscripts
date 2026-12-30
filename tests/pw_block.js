// 채널 안 보기(🚫): 목록에서 숨김, YouTube 신호 보내기, 취소, Shorts 넘김, 끄기 + 빨간 진행 막대가 화면 안에 있는지
const pw = require('playwright'), fs = require('fs'), path = require('path'), S = n => fs.readFileSync(path.join(__dirname, '../src/', n), 'utf8');
const id = c => c.repeat(11), CH = { a: ['UCaaaa', '@한글채널', '가나 채널'], b: ['UCbbbb', '@bee', 'Bee'] };
const card = (k, v, link = true) => `<ytm-video-with-context-renderer id=card-${v} style="display:block;height:60px"><a href="/watch?v=${id(v)}">t</a><br>${link ? `<a href="/${encodeURIComponent(CH[k][1]).replace('%40', '@')}">x</a>` : ''}<span>${CH[k][2]}</span><span> • 1년 전</span></ytm-video-with-context-renderer>`;
const item = (ic, tok) => ({ menuServiceItemRenderer: { text: { runs: [{ text: '?' }] }, icon: { iconType: ic }, serviceEndpoint: { feedbackEndpoint: { feedbackToken: tok, actions: [{ x: { icon: { iconType: 'REMOVE' }, undo: { feedbackEndpoint: { feedbackToken: 'TOK_UNDO' } } } }] } } } });
const rend = (k, v) => ({ videoWithContextRenderer: { videoId: id(v), shortBylineText: { runs: [{ text: CH[k][2], navigationEndpoint: { browseEndpoint: { browseId: CH[k][0], canonicalBaseUrl: '/' + CH[k][1] } } }] }, menu: { menuRenderer: { items: [item('NOT_INTERESTED', 'TOK_VID_' + v), item('REMOVE', 'TOK_CHAN_' + k.toUpperCase())] } } } });
const page = u => {
  const shorts = u.pathname.startsWith('/shorts/'), watch = u.pathname === '/watch';
  return `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0;background:#111;color:#fff">
<script>window.ytcfg={get:k=>({INNERTUBE_CONTEXT:{client:{}},SESSION_INDEX:0})[k]};document.cookie='SAPISID=abc/def';window.ytInitialData=${JSON.stringify({ contents: [rend('a', '1'), rend('b', '2')] })};
const WHO={[${JSON.stringify(id('w'))}]:['UCaaaa','가나 채널'],[${JSON.stringify(id('p'))}]:['UCaaaa','가나 채널'],[${JSON.stringify(id('q'))}]:['UCbbbb','Bee'],[${JSON.stringify(id('r'))}]:['UCaaaa','가나 채널'],[${JSON.stringify(id('s'))}]:['UCbbbb','Bee']};</script>
<ytm-mobile-topbar-renderer style="display:block;height:48px"></ytm-mobile-topbar-renderer>
<div id=${shorts ? 'shorts-player' : 'movie_player'} class=html5-video-player style="position:absolute;left:0;right:0;${shorts ? 'top:0;height:100vh' : 'top:48px;height:220px'}"><video style="width:100%;height:100%"></video></div>
${watch ? '<div id=row style="display:flex;margin-top:240px"><yt-subscribe-button-view-model style="display:block"><button>구독</button></yt-subscribe-button-view-model></div>' : ''}
<div id=list>${shorts ? '' : card('a', '1') + card('b', '2') + card('a', '3', false) + card('b', '4')}<ytm-shorts-lockup-view-model id=card-9 style="display:block"><a href="/shorts/${id('z')}">s</a></ytm-shorts-lockup-view-model></div>
<button id=navx aria-label="다음 동영상" style="position:fixed;top:0;right:0"></button>
<script>const v=document.querySelector('video');Object.defineProperty(v,'duration',{get:()=>100});Object.defineProperty(v,'currentTime',{get:()=>25,set(){}});
const P=v.parentElement,cur=()=>new URLSearchParams(location.search).get('v')||location.pathname.split('/')[2];
Object.assign(P,{getCurrentTime:()=>25,getDuration:()=>100,getVideoData:()=>({video_id:cur(),author:(WHO[cur()]||[])[1]}),getPlayerResponse:()=>({videoDetails:{videoId:cur(),channelId:(WHO[cur()]||[])[0],author:(WHO[cur()]||[])[1]}})});
const order=${JSON.stringify(['p', 'q', 'r', 's'].map(id))};document.getElementById('navx').onclick=()=>{const i=order.indexOf(cur());if(order[i+1])history.pushState({},'','/shorts/'+order[i+1]);};</script>`;
};
(async () => {
  const b = await pw[process.env.BROWSER || 'chromium'].launch(), ctx = await b.newContext({ viewport: { width: 390, height: 700 } }), p = await ctx.newPage(), errs = [], sent = [];
  p.on('pageerror', e => errs.push(e.message));
  await ctx.route('**/*', r => {
    const q = r.request(), u = new URL(q.url());
    if (u.pathname === '/youtubei/v1/feedback') { sent.push({ t: JSON.parse(q.postData()).feedbackTokens[0], a: /^SAPISIDHASH \d+_[0-9a-f]{40}$/.test(q.headers().authorization || '') }); return r.fulfill({ json: { feedbackResponses: [{ isProcessed: true }] } }); }
    if (u.hostname === 'm.youtube.com' && q.resourceType() === 'document') return r.fulfill({ contentType: 'text/html;charset=utf-8', body: page(u) });
    return r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });
  await ctx.addInitScript(S('yt-page.user.js')); await ctx.addInitScript(S('yt-main.user.js'));
  const go = async u => { await p.goto('https://m.youtube.com' + u); await p.waitForTimeout(2600); };
  const see = n => p.evaluate(n => { const e = document.getElementById('card-' + n); return e.getClientRects().length ? '보임' : '숨김'; }, n);
  await go('/watch?v=' + id('w'));
  const wbar = await p.evaluate(() => { const e = document.getElementById('kr-prog'); return `${Math.round(e.getBoundingClientRect().bottom)} (${e.dataset.t})`; });
  await p.click('#kr-block2'); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-menu.png' }); await p.click('#kr-menu button >> nth=0'); await p.waitForTimeout(900);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-done.png' });
  console.log(`시청 목록: a${await see(1)} b${await see(2)} c${await see(3)} d${await see(4)} | ${await p.textContent('#kr-block2')} | ${await p.textContent('#kr-toast')}`);
  console.log(`신호: ${sent.length}건 token=${sent[0] && sent[0].t} auth=${sent[0] && sent[0].a}`);
  await p.click('#kr-toast button'); await p.waitForTimeout(700); console.log(`취소: a${await see(1)} c${await see(3)}`);
  await p.click('#kr-block2'); await p.click('#kr-menu button >> nth=0'); await p.waitForTimeout(500);
  await go('/'); console.log(`홈: a${await see(1)} b${await see(2)} · Shorts카드 ${await see(9)}`);
  await go('/' + encodeURIComponent('한글채널').replace(/^/, '@')); console.log(`채널 화면: a${await see(1)}`);
  await go('/shorts/' + id('p')); const first = p.url().endsWith(id('p')), sb = await p.evaluate(() => Math.round(document.getElementById('kr-prog').getBoundingClientRect().bottom) + '/' + innerHeight);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-shorts.png' });
  await p.evaluate(() => { history.pushState({}, '', '/shorts/' + 'q'.repeat(11)); }); await p.waitForTimeout(3200); const second = p.url().slice(-1);
  await p.evaluate(() => document.getElementById('navx').click()); await p.waitForTimeout(1800);
  console.log(`Shorts: 첫 편 그대로 ${first} · 막은 채널 넘김 ${second === 'q' && p.url().endsWith(id('s')) ? 1 : 0} (${p.url().slice(-11)})`);
  await p.evaluate(() => { const s = JSON.parse(localStorage.krSet || '{}'); s.block = false; localStorage.krSet = JSON.stringify(s); });
  await go('/watch?v=' + id('w')); console.log(`끔: a${await see(1)} · 버튼 ${await p.evaluate(() => !!document.getElementById('kr-block2') || document.getElementById('kr-block').getClientRects().length > 0)}`);
  console.log(`막대: 시청 ${wbar} · Shorts 바닥 ${sb}`); console.log('errors:', JSON.stringify(errs)); await b.close();
})();
