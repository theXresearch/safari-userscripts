// ==UserScript==
// @name         Web Save
// @namespace    https://github.com/theXresearch/safari-userscripts
// @version      2026.12.25.1
// @author       theXresearch
// @updateURL    https://raw.githubusercontent.com/theXresearch/safari-userscripts/main/src/web-save.meta.js
// @downloadURL  https://raw.githubusercontent.com/theXresearch/safari-userscripts/main/src/web-save.user.js
// @description  일반 사이트·YouTube 영상 내려받기 (데이터 없이 나중에 보기): ⬇ 한 번 → 기본 화질(1080p)로 받아 영상 제목 그대로 Downloads 폴더(파일 앱)에 저장, 저장 후 임시 파일 자동 삭제 / 🎵 소리만 받기, 다른 화질 선택, M3U8(HLS)·MPD(DASH)·MP4, 자막 함께 저장, 암호화(AES-128) 해독, 영상·소리를 MP4 한 개로 합치고 저장 전 검사, 주소 만료 자동 복구, 이어받기, 차례 받기, YouTube Music 여러 곡 한꺼번에, 공간 확인, 임시 파일·받은 영상 모두 지우기, 받은 기록
// @match        *://*/*
// @run-at       document-end
// @noframes
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @require      https://cdn.jsdelivr.net/gh/theXresearch/safari-userscripts@ad32d4feee723af0def2ea6b9a326ea3c8c80ab6/lib/mediabunny-1.66.8-kw.min.js
// ==/UserScript==
/* global KwMediaLoad */
(function () {
  'use strict';
  if (window.top !== window.self) return;
  // YouTube: ⬇는 yt-main 버튼 줄에 있고, 받기는 '받기 전용 화면'에서 yt-page가 조각을 넘겨줌 (아래 6-5)
  const YT = /(^|\.)youtube\.com$/.test(location.hostname);
  if (YT && !/^(m|www|music)\.youtube\.com$/.test(location.hostname)) return;

  // >>> 공통 코드 yt-rules (tools/shared/yt-rules.js를 고친 뒤 node tools/sync-shared.js)
  // YouTube가 바꿀 수 있는 이름(화면 요소·자료 항목)을 모두 여기 모음. 이름이 바뀌면 GitHub의 rules/youtube.json만 고치면
  // web-save가 하루 한 번 받아 둔 것을 다음에 페이지를 열 때 씀 → 폰에서 다시 설치하지 않아도 됨
  // (이름만 담긴 자료이고 프로그램 코드는 받지 않음. 모양이 이상한 값은 버리고 아래 기본값을 씀)
  const RULES = (() => {
    const base = {
      v: 4,
      player: '#movie_player',
      players: '#movie_player, #shorts-player, .html5-video-player',
      adClass: ['ad-showing', 'ad-interrupting'],
      adSkip: '.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button',
      adKeys: ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'],
      reelAd: 'command.reelWatchEndpoint.adClientParams.isAd',
      adLabel: ['스폰서', '광고', 'Sponsored', 'Ad'],
      shortsBox: '#carousel-player-slot',
      nextShort: 'button[aria-label*="다음 동영상"], button[aria-label*="Next video"], #navigation-button-down button',
      topbar: 'ytm-mobile-topbar-renderer, #header-bar',
      logo: 'ytm-home-logo',
      musicPage: 'ytmusic-player-page',
      musicNext: 'ytmusic-player-page .next-button, ytmusic-player-bar .next-button',
      musicPromo: 'ytmusic-mealbar-promo-renderer',
      musicStill: 'ytmusic-you-there-renderer',
      musicBar: 'ytmusic-player-bar',
      musicQueue: 'ytmusic-player-queue-item',
      musicRow: 'ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer',
      musicArtist: 'a[href*="channel/"], a[href*="browse/UC"]',
      subscribe: 'yt-subscribe-button-view-model, ytm-subscribe-button-renderer',
      noChannel: ['REMOVE', 'BLOCK', 'BLOCK_CHANNEL'],
      noVideo: ['NOT_INTERESTED']
    };
    try {
      const got = JSON.parse(localStorage.getItem('krRules')), text = s => typeof s === 'string' && s.length > 0 && s.length < 600;
      if (got && got.v > base.v) for (const k of Object.keys(base)) {
        const x = got[k];
        if (Array.isArray(base[k])) { if (Array.isArray(x) && x.length && x.length < 40 && x.every(text)) base[k] = x; continue; }
        if (typeof x !== typeof base[k] || (k !== 'v' && !text(x))) continue;
        if (k !== 'v' && k !== 'reelAd') document.createDocumentFragment().querySelector(x);   // 쓸 수 없는 선택자면 여기서 오류 → 그 뒤는 기본값
        base[k] = x;
      }
    } catch (e) {}
    return base;
  })();
  // <<< 공통 코드 yt-rules

  // 영상 주소는 web-page가 찾아 <html data-kw-media>에 적어 둠 (iframe 안 플레이어는 postMessage로 전달)
  // 받은 조각은 이 사이트의 저장 공간(IndexedDB)에 차곡차곡 쌓음 → 메모리를 적게 쓰고, 중간에 끊겨도 이어받기
  // 다 받으면 조각을 한 파일로 묶어 '파일에 저장'(파일 앱 → 다운로드) 또는 '공유'(사진 앱에 저장 등)
  const ROOT = document.documentElement;
  const VERSION = '2026.12.25.1';
  ROOT.dataset.kwVerSave = VERSION;   // web-main ⚙ '업데이트 확인'용
  const MAX_PARALLEL = 8, MIN_PARALLEL = 2;   // 동시에 받는 조각 수 (서버가 버거워하면 줄이고, 잘 되면 다시 늘림)
  const CHUNK = 4 << 20;                 // 일반 영상 파일은 4MB씩
  // MP4 변환기 (Mediabunny). 실제로 쓸 때 한 번만 켬
  let lib = null;
  const hasConv = () => typeof KwMediaLoad === 'function';
  const conv = () => lib || (lib = KwMediaLoad());

  // ================= 1. 저장 공간 (IndexedDB) =================
  // jobs: 받기 작업 정보 / parts: [작업ID, 순번] → 받은 조각 그대로(Blob). 순번 -1, -2 … = 영상 머리(init)
  //                          [작업ID + ':o', 순번] → 합쳐서 만든 완성 MP4
  //                          [작업ID + ':y', [종류, 형식, 시작ms, 끝ms]] → YouTube 조각 (yt-page가 넣음)
  let noBlob = false;
  const DB = (() => {
    let opening = null;
    const open = () => opening || (opening = new Promise((res, rej) => {
      const r = indexedDB.open('kw-save', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('jobs', { keyPath: 'id' }); r.result.createObjectStore('parts'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => { opening = null; rej(r.error); };
    }));
    // iPhone은 가끔 저장 공간과의 연결을 끊음(다른 앱에 다녀온 뒤 등) → 다시 연결해 한 번 더
    const tx = (store, mode, fn) => once(store, mode, fn).catch(e => { if (!/InvalidState|connection|closing|lost/i.test(e.name + e.message)) throw e; opening = null; return sleep(200).then(() => once(store, mode, fn)); });
    const once = (store, mode, fn) => open().then(d => new Promise((res, rej) => {
      const t = d.transaction(store, mode), req = fn(t.objectStore(store));
      let out;
      if (req) req.onsuccess = () => { out = req.result; };
      t.oncomplete = () => res(out);
      t.onerror = t.onabort = () => rej(t.error || new Error('저장 실패'));
    }));
    const span = id => IDBKeyRange.bound([id, -Infinity], [id, Infinity]);
    const spanY = (id, f = []) => IDBKeyRange.bound([id + ':y', f], [id + ':y', f.concat([[]])]);
    return {
      putJob: j => tx('jobs', 'readwrite', s => s.put(j)),
      jobs: () => tx('jobs', 'readonly', s => s.getAll()),
      delJob: id => tx('jobs', 'readwrite', s => s.delete(id)),
      // Safari '개인정보 보호 브라우징'은 저장 공간에 Blob을 못 넣음 → 그때부터 바이트 배열로 저장 (메모리는 더 씀)
      putPart: async (id, i, blob) => {
        if (!noBlob) {
          try { return await tx('parts', 'readwrite', s => s.put(blob, [id, i])); } catch (e) { noBlob = true; }
        }
        const buf = await blob.arrayBuffer();
        return tx('parts', 'readwrite', s => s.put(buf, [id, i]));
      },
      // withKeys: [[순번, 조각]] (비공개 탭에서는 조각이 바이트 배열)
      parts: async (id, withKeys) => {
        const v = await tx('parts', 'readonly', s => s.getAll(span(id)));
        return withKeys ? (await tx('parts', 'readonly', s => s.getAllKeys(span(id)))).map((k, i) => [k[1], v[i]]) : v;
      },
      part: (id, i) => tx('parts', 'readonly', s => s.get([id, i])),
      keys: id => tx('parts', 'readonly', s => s.getAllKeys(span(id))).then(ks => ks.map(k => k[1])),
      // YouTube 조각 (한 형식만, 시작 시각 순): [[시작ms, 끝ms, 조각]]
      ytParts: async (id, kind, key) => {
        const r = spanY(id, [kind, key]), v = await tx('parts', 'readonly', s => s.getAll(r)), k = await tx('parts', 'readonly', s => s.getAllKeys(r));
        return k.map((x, i) => [x[1][2], x[1][3], v[i]]);
      },
      delParts: id => tx('parts', 'readwrite', s => { s.delete(spanY(id)); return s.delete(span(id)); })
    };
  })();

  // ================= 2. 네트워크 =================
  // 먼저 페이지와 같은 방식(fetch)으로 받음 → 사이트 쿠키·출처 정보가 그대로 가서 대부분 통과.
  // 다른 사이트 서버가 막으면(CORS) Userscripts 앱의 GM.xmlHttpRequest로 다시 받음.
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const visible = () => document.visibilityState === 'visible';
  const untilVisible = async () => { while (!visible()) await sleep(1000); };
  const gmGet = (url, headers) => new Promise((res, rej) => {
    if (typeof GM === 'undefined' || !GM.xmlHttpRequest) return rej(new Error('이 사이트 서버가 받기를 막음'));
    GM.xmlHttpRequest({
      url, method: 'GET', headers, responseType: 'arraybuffer', timeout: 90000,
      onload: r => res({ status: r.status, buf: new Uint8Array(r.response || new ArrayBuffer(0)),
        range: ((r.responseHeaders || '').match(/content-range:\s*([^\r\n]+)/i) || [])[1] || '' }),
      onerror: () => rej(new Error('네트워크 오류')), ontimeout: () => rej(new Error('시간 초과'))
    });
  });
  const httpError = status => Object.assign(new Error('서버 응답 ' + status), { status });
  // job.net: 'page' | 'gm' (처음 막힌 뒤로는 바로 GM)
  // onChunk가 있으면 서버가 이어받기를 지원하지 않을 때(200) 4MB씩 나눠 넘김 (큰 파일을 한 번에 메모리에 올리지 않음)
  const getBin = async (job, url, br, onChunk) => {
    const headers = br ? { Range: `bytes=${br[0]}-${br[1] === undefined ? '' : br[1]}` } : {};
    if (job.net !== 'gm') {
      let r;
      try { r = await fetch(url, { headers, cache: 'no-store' }); } catch (e) { r = null; }
      if (r) {
        if (!r.ok) throw httpError(r.status);
        const range = r.headers.get('content-range') || '';
        if (onChunk && r.status === 200 && r.body && r.body.getReader) {
          const rd = r.body.getReader();
          let buf = [], size = 0;
          for (;;) {
            const { done, value } = await rd.read();
            if (value) { buf.push(value); size += value.length; }
            if (size >= CHUNK || (done && size)) { await onChunk(join(buf, size)); buf = []; size = 0; }
            if (done) break;
          }
          return { status: 200, streamed: true, range };
        }
        return { status: r.status, buf: new Uint8Array(await r.arrayBuffer()), range };
      }
      job.net = 'gm';
    }
    const g = await gmGet(url, headers);
    if (g.status >= 400) throw httpError(g.status);
    return g;
  };
  const getText = async (url, job = {}) => new TextDecoder().decode((await getBin(job, url)).buf);
  const join = (arr, size) => { const o = new Uint8Array(size); let p = 0; arr.forEach(a => { o.set(a, p); p += a.length; }); return o; };
  // 실패하면 1·2·4초 뒤 다시 (화면이 꺼져 멈춘 동안의 실패는 횟수에 넣지 않고, 화면이 켜지면 다시)
  const slower = job => { job.par = Math.max(MIN_PARALLEL, Math.floor((job.par || MAX_PARALLEL) / 2)); job.good = 0; };
  const retry = async (job, fn) => {
    for (let i = 0; ; i++) {
      if (job.state !== 'run') throw new Error('멈춤');
      try { return await fn(); } catch (e) {
        if (!visible()) { await untilVisible(); i--; continue; }
        const busy = e.status === 429 || e.status === 503 || !e.status;      // 서버가 버거움·끊김 → 동시에 받는 수를 줄이고 다시
        if (busy) slower(job);
        if (i >= (e.status === 429 ? 6 : 3) || (e.status >= 400 && e.status < 500 && e.status !== 429)) throw e;
        await sleep(1000 << i);
      }
    }
  };

  // ================= 3. 재생 목록(M3U8) 읽기 =================
  const attrs = s => { const o = {}; s.replace(/([A-Z0-9-]+)=("[^"]*"|[^,]*)/g, (_, k, v) => { o[k] = v.replace(/^"|"$/g, ''); }); return o; };
  const parseM3u8 = (text, base) => {
    const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!/^#EXTM3U/.test(lines[0] || '')) throw new Error('재생 목록이 아님');
    const abs = u => new URL(u, base).href;
    if (lines.some(l => l.startsWith('#EXT-X-STREAM-INF'))) {          // 화질 목록 (master)
      const variants = [], audio = {}, subs = [];
      lines.forEach((l, i) => {
        if (l.startsWith('#EXT-X-MEDIA:')) {
          const a = attrs(l.slice(13));
          if (a.TYPE === 'AUDIO' && a.URI) (audio[a['GROUP-ID']] = audio[a['GROUP-ID']] || []).push({ u: abs(a.URI), name: a.NAME || '', def: a.DEFAULT === 'YES' });
          if (a.TYPE === 'SUBTITLES' && a.URI && a.FORCED !== 'YES') subs.push({ u: abs(a.URI), lang: a.LANGUAGE || '', name: a.NAME || '' });
        } else if (l.startsWith('#EXT-X-STREAM-INF:')) {
          const a = attrs(l.slice(18)), uri = lines.slice(i + 1).find(x => !x.startsWith('#'));
          if (!uri) return;
          const [w, h] = (a.RESOLUTION || '').split('x').map(Number);
          const v = { u: abs(uri), bw: +a['AVERAGE-BANDWIDTH'] || +a.BANDWIDTH || 0, w: w || 0, h: h || 0, audio: a.AUDIO || '' };
          if (!variants.some(x => x.u === v.u)) variants.push(v);
        }
      });
      variants.forEach(v => { const g = audio[v.audio]; v.audioUrl = g ? (g.find(x => x.def) || g[0]).u : ''; });
      variants.sort((a, b) => (b.h - a.h) || (b.bw - a.bw));
      return { master: true, variants, subs };
    }
    let key = null, group = 0, seq = 0, nextDur = 0, nextBr = null, lastEnd = 0, dur = 0, live = true;
    const segs = [], maps = [];           // maps = 영상 머리들, 조각의 m = 몇 번째 머리, g = 이어지는 묶음 번호 (중간 광고 등으로 끊기면 +1)
    const byteRange = (s, from) => { const [len, off] = s.split('@'); const o = off !== undefined ? +off : from; return [o, o + +len - 1]; };
    for (const l of lines) {
      if (l.startsWith('#EXT-X-MEDIA-SEQUENCE:')) seq = +l.split(':')[1] || 0;
      else if (l.startsWith('#EXT-X-KEY:')) {
        const a = attrs(l.slice(11));
        key = a.METHOD === 'NONE' ? null : { m: a.METHOD, u: a.URI ? abs(a.URI) : '', iv: a.IV || '' };
      } else if (l.startsWith('#EXT-X-MAP:')) {
        const a = attrs(l.slice(11));
        const map = { u: abs(a.URI) };
        if (a.BYTERANGE) map.br = byteRange(a.BYTERANGE, 0);
        if (key) map.k = key;
        maps.push(map);
      } else if (l.startsWith('#EXTINF:')) nextDur = parseFloat(l.slice(8)) || 0;
      else if (l.startsWith('#EXT-X-BYTERANGE:')) nextBr = l.slice(17);
      else if (l === '#EXT-X-DISCONTINUITY') group++;
      else if (l.startsWith('#EXT-X-ENDLIST')) live = false;
      else if (!l.startsWith('#')) {
        const s = { u: abs(l), d: nextDur, n: seq + segs.length };
        if (key) s.k = key;
        if (group) s.g = group;
        if (maps.length) s.m = maps.length - 1;
        if (nextBr) { s.br = byteRange(nextBr, lastEnd); lastEnd = s.br[1] + 1; nextBr = null; }
        segs.push(s);
        dur += nextDur; nextDur = 0;
      }
    }
    return { master: false, segs, dur, maps, live };
  };

  // ================= 3-2. DASH(.mpd) 읽기 =================
  // DASH는 목록 파일 하나에 모든 화질의 조각 주소가 들어 있음 → 화질마다 '목록주소#dash=종류,번호' 라는 이름을 붙여 HLS와 같은 모양으로 바꿈
  // (그 뒤 받기·이어받기·주소 복구·합치기는 HLS와 같은 코드). 구간(Period)은 끊김 묶음(g)으로
  const isoSec = t => { const m = /^P(?:(\d+)D)?(?:T(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?)?$/.exec(t || ''); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };
  const parseMpd = (text, base) => {
    const url = base.split('#dash=')[0], want = base.split('#dash=')[1];
    const doc = new DOMParser().parseFromString(text, 'application/xml'), root = doc.documentElement;
    if (!root || root.localName !== 'MPD') throw new Error('재생 목록이 아님');
    const kids = (e, n) => [...e.children].filter(x => x.localName === n), kid = (e, n) => kids(e, n)[0];
    const at = (n, ...es) => { for (const e of es) if (e && e.hasAttribute(n)) return e.getAttribute(n); return ''; };
    const into = (e, b) => { const x = kid(e, 'BaseURL'); return x ? new URL(x.textContent.trim(), b).href : b; };
    const range = r => (r ? r.split('-').map(Number) : null);
    const live = root.getAttribute('type') === 'dynamic', total = isoSec(root.getAttribute('mediaPresentationDuration'));
    const base0 = into(root, url), periods = kids(root, 'Period'), subs = [];
    let locked = false, webm = false;
    // 구간마다 { video: [화질들], audio: [소리들] }
    const sets = periods.map((P, pi) => {
      const next = periods[pi + 1], start = isoSec(P.getAttribute('start'));
      const dur = isoSec(P.getAttribute('duration')) || (next && next.hasAttribute('start') ? isoSec(next.getAttribute('start')) - start : Math.max(0, total - (P.hasAttribute('start') ? start : 0)));
      const o = { dur, video: [], audio: [] }, pb = into(P, base0);
      kids(P, 'AdaptationSet').forEach(A => {
        const ab = into(A, pb);
        kids(A, 'Representation').forEach(R => {
          const mt = at('mimeType', R, A) + ' ' + at('contentType', A) + ' ' + at('codecs', R, A), rb = into(R, ab);
          const type = /^video|\bvideo\b/.test(mt) ? 'video' : /^audio|\baudio\b/.test(mt) ? 'audio' : '';
          if (!type) { if (/vtt/.test(mt) && !/mp4/.test(mt) && !pi && rb !== ab) subs.push({ u: rb, lang: at('lang', A), name: '' }); return; }
          if (kid(A, 'ContentProtection') || kid(R, 'ContentProtection')) locked = true;
          if (/webm/.test(mt)) { webm = true; return; }              // iPhone 사진 앱이 재생하지 못하는 형식
          o[type].push({ P, A, R, rb, type, id: at('id', R), h: +at('height', R, A) || 0, w: +at('width', R, A) || 0, bw: +at('bandwidth', R) || 0, lang: at('lang', A) });
        });
      });
      return o;
    });
    if (locked) throw new Error('보호된 영상(DRM)이라 받을 수 없음');
    const first = sets.find(x => x.video.length || x.audio.length);
    if (!first) throw new Error(webm ? 'WebM 형식만 있어 받을 수 없음' : '영상 정보가 없음');
    const segsOf = (r, dur, g, out) => {
      const { P, A, R, rb } = r, find = n => [R, A, P].map(e => kid(e, n)).filter(Boolean);
      const T = find('SegmentTemplate'), L = find('SegmentList');
      const add = x => { if (g) x.g = g; out.segs.push(x); };
      const fill = (t, num, time) => t.replace(/\$(RepresentationID|Number|Time|Bandwidth|)(?:%0(\d+)d)?\$/g, (_, k, w) => (k ? String({ RepresentationID: r.id, Number: num, Time: time, Bandwidth: r.bw }[k]).padStart(+w || 0, '0') : '$'));
      const src = T.length ? T : L;
      if (!src.length) {                                               // 파일 하나로 된 화질: 크기를 알아낸 뒤 4MB씩 나눔 (expand)
        add({ u: rb, d: dur, one: true });
        return;
      }
      const scale = +at('timescale', ...src) || 1, len = +at('duration', ...src) || 0, n0 = at('startNumber', ...src) === '' ? 1 : +at('startNumber', ...src);
      const line = src.map(e => kid(e, 'SegmentTimeline')).find(Boolean), times = [];
      if (line) {
        const ss = kids(line, 'S'), pto = +at('presentationTimeOffset', ...src) || 0;
        let t = 0;
        ss.forEach((S, i) => {
          if (S.hasAttribute('t')) t = +S.getAttribute('t');
          const d = +S.getAttribute('d'), rr = +S.getAttribute('r') || 0, nx = ss[i + 1];
          const stop = nx && nx.hasAttribute('t') ? +nx.getAttribute('t') : pto + dur * scale;
          const count = rr >= 0 ? rr + 1 : Math.max(1, Math.ceil((stop - t) / d - 1e-6));   // r = -1: 다음 줄(또는 구간 끝)까지 되풀이
          for (let k = 0; k < count && times.length < 1e5; k++) { times.push([t, d]); t += d; }
        });
      }
      const addMap = m => { out.maps.push(m); return out.maps.length - 1; };
      let m;
      if (T.length) {
        const init = at('initialization', ...T), media = at('media', ...T);
        if (init) m = addMap({ u: new URL(fill(init, n0, 0), rb).href });
        const list = line ? times : Array.from({ length: Math.ceil(dur * scale / len - 1e-6) }, (_, i) => [i * len, Math.min(len, dur * scale - i * len)]);
        list.forEach(([t, d], i) => add(Object.assign({ u: new URL(fill(media, n0 + i, t), rb).href, d: d / scale }, m === undefined ? {} : { m })));
      } else {
        const I = L.map(e => kid(e, 'Initialization')).find(Boolean);
        if (I) { m = addMap({ u: new URL(at('sourceURL', I) || rb, rb).href }); const br = range(at('range', I)); if (br) out.maps[m].br = br; }
        L.flatMap(e => kids(e, 'SegmentURL')).forEach((S, i) => {
          const x = { u: new URL(at('media', S) || rb, rb).href, d: (times[i] ? times[i][1] : len) / scale }, br = range(at('mediaRange', S));
          if (br) x.br = br;
          if (m !== undefined) x.m = m;
          add(x);
        });
      }
    };
    // 모든 구간에서 같은 화질(번호가 같은 것, 없으면 가장 비슷한 것)을 골라 이어 붙임
    const listOf = (type, i) => {
      const me = first[type][i], out = { master: false, segs: [], maps: [], dur: 0, live };
      if (!me) throw new Error('고른 화질이 목록에 없음');
      sets.forEach((o, g) => {
        const r = o === first ? me : o[type].find(x => x.id === me.id && x.h === me.h) || o[type].filter(x => x.lang === me.lang || type === 'video').sort((a, b) => Math.abs(a.bw - me.bw) - Math.abs(b.bw - me.bw))[0];
        if (r) segsOf(r, o.dur, g, out);
      });
      out.dur = out.segs.reduce((a, x) => a + x.d, 0);
      return out;
    };
    if (want) { const [type, i] = want.split(','); return listOf(type, +i); }
    const name = (type, i) => `${url}#dash=${type},${i}`;
    const mainAudio = first.audio.map((x, i) => ({ x, i })).sort((a, b) => (kid(b.x.A, 'Role') && at('value', kid(b.x.A, 'Role')) === 'main') - (kid(a.x.A, 'Role') && at('value', kid(a.x.A, 'Role')) === 'main'));
    const lang = mainAudio.length ? mainAudio[0].x.lang : '';
    const best = mainAudio.filter(a => a.x.lang === lang).sort((a, b) => b.x.bw - a.x.bw)[0];
    const list = first.video.length ? first.video : first.audio, type = first.video.length ? 'video' : 'audio';
    const variants = list.map((v, i) => ({ u: name(type, i), h: v.h, w: v.w, bw: v.bw + (best && type === 'video' ? best.x.bw : 0), audioUrl: best && type === 'video' ? name('audio', best.i) : '' }))
      .sort((a, b) => (b.h - a.h) || (b.bw - a.bw));
    const urls = new Set();                                 // 이 목록에 든 모든 조각 주소 (따로 잡힌 '영상 파일'로 보이지 않게)
    ['video', 'audio'].forEach(t => first[t].forEach((_, i) => { const l = listOf(t, i); l.segs.concat(l.maps).forEach(x => urls.add(x.u)); }));
    return { master: true, variants, subs, urls, dur: sets.reduce((a, x) => a + x.dur, 0), live };
  };
  // 목록 읽기 (HLS·DASH 공통). full = 받기용: 파일 하나로 된 화질을 4MB 범위들로 나눔
  const readList = async (url, job = {}, full = false) => {
    const text = (await getText(url.split('#dash=')[0], job)).replace(/^\uFEFF/, '').trimStart();
    const p = /^#EXTM3U/.test(text) ? parseM3u8(text, url) : /<MPD[\s>]/.test(text.slice(0, 5000)) ? parseMpd(text, url) : parseM3u8(text, url);
    if (!full || p.master || !p.segs.some(x => x.one)) return p;
    const segs = [];
    for (const x of p.segs) {
      if (!x.one) { segs.push(x); continue; }
      const r = await getBin(job, x.u, [0, 0]), size = +((/\/(\d+)/.exec(r.range || '') || [])[1] || 0);
      const put = o => { const y = Object.assign({ u: x.u }, o); if (x.g) y.g = x.g; segs.push(y); };
      if (!size) { put({ d: x.d }); continue; }             // 범위 받기를 지원하지 않는 서버 → 통째로
      for (let a = 0; a < size; a += CHUNK) { const b = Math.min(size, a + CHUNK); put({ br: [a, b - 1], d: x.d * (b - a) / size }); }
    }
    return Object.assign(p, { segs });
  };

  // ================= 3-3. 자막 =================
  // 자막(WebVTT·SRT)을 읽어 완성된 MP4 안에 '자막 트랙'으로 넣음 → 파일은 하나, 재생하는 앱에서 켜고 끔
  const LANGS = { ko: ['kor', '한국어'], en: ['eng', '영어'], ja: ['jpn', '일본어'], zh: ['zho', '중국어'], es: ['spa', '스페인어'], fr: ['fra', '프랑스어'], de: ['deu', '독일어'], vi: ['vie', '베트남어'], th: ['tha', '태국어'], id: ['ind', '인도네시아어'], pt: ['por', '포르투갈어'], ru: ['rus', '러시아어'], it: ['ita', '이탈리아어'], ar: ['ara', '아랍어'] };
  const lang2 = x => { x = String(x || '').toLowerCase().split(/[-_]/)[0]; return LANGS[x] ? x : Object.keys(LANGS).find(k => LANGS[k][0] === x) || (x === 'chi' ? 'zh' : x === 'fre' ? 'fr' : x === 'ger' ? 'de' : ''); };
  const guessLang = t => { const n = re => (t.match(re) || []).length, all = t.replace(/\s/g, '').length || 1; return n(/[가-힣]/g) > all * 0.2 ? 'ko' : n(/[ぁ-ヿ]/g) > all * 0.1 ? 'ja' : n(/[一-鿿]/g) > all * 0.3 ? 'zh' : n(/\b(the|and|you|is|to)\b/gi) > 5 ? 'en' : ''; };
  const subName = x => (LANGS[lang2(x.lang)] || [])[1] || x.name || '자막';
  const toSec = t => t.replace(',', '.').split(':').reduce((a, x) => a * 60 + parseFloat(x), 0);
  // → { cues: [시작, 끝, 글], shift: 영상 시각 기준으로 옮길 값 (HLS 조각의 X-TIMESTAMP-MAP) | null }
  const parseCues = text => {
    const cues = [], map = /X-TIMESTAMP-MAP=(.*)/.exec(text);
    let shift = null;
    if (map) { const m = /MPEGTS:(\d+)/.exec(map[1]), l = /LOCAL:([\d:.]+)/.exec(map[1]); if (m) shift = +m[1] / 90000 - (l ? toSec(l[1]) : 0); }
    text.replace(/\r\n?/g, '\n').split(/\n{2,}/).forEach(b => {
      const m = /((?:\d+:)?\d+:\d+[.,]\d+)\s*-->\s*((?:\d+:)?\d+:\d+[.,]\d+)[^\n]*\n([\s\S]+)/.exec(b);
      if (!m) return;
      const t = m[3].replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&(lrm|rlm);/g, '').replace(/&amp;/g, '&').trim();
      if (t && !/\.(jpe?g|png|webp)(#|$)/i.test(t)) cues.push([toSec(m[1]), toSec(m[2]), t]);   // 미리보기 그림 목록은 자막이 아님
    });
    return { cues, shift };
  };
  const loadSub = async (j, sub) => {
    const net = { net: j.net, state: 'run' }, text = await getText(sub.u, net);
    let parts = [parseCues(text)];
    if (/^\uFEFF?#EXTM3U/.test(text)) {
      const pl = parseM3u8(text, sub.u), us = [...new Set(pl.segs.map(x => x.u))].slice(0, 5000);
      parts = new Array(us.length);
      let k = 0;
      await Promise.all(Array.from({ length: 6 }, async () => { while (k < us.length) { const i = k++; parts[i] = parseCues(await getText(us[i], net)); } }));
    }
    const seen = new Set(), cues = [];
    parts.forEach(p => p.cues.forEach(([a, b, t]) => { const key = a.toFixed(2) + t; if (!seen.has(key)) { seen.add(key); cues.push([a, b, t, p.shift]); } }));   // 조각 경계에 겹쳐 적힌 자막은 한 번만
    return cues;
  };
  const u8of = (...xs) => { const a = xs.map(x => (typeof x === 'string' ? new TextEncoder().encode(x) : x instanceof Uint8Array ? x : new Uint8Array(x))); return join(a, a.reduce((n, x) => n + x.length, 0)); };
  const be = (n, v) => { const o = new Uint8Array(n); for (let i = n - 1; i >= 0; i--) { o[i] = v % 256; v = Math.floor(v / 256); } return o; };
  const box = (type, ...xs) => { const b = u8of(...xs); return u8of(be(4, b.length + 8), type, b); };
  const full = (type, flags, ...xs) => box(type, be(4, flags), ...xs);
  // tx3g(아이폰·VLC·nPlayer가 읽는 MP4 자막) 트랙 하나 만들기. cues = 겹치지 않게 정리 전 [시작, 끝, 글], pos = 자막 글이 놓일 파일 위치
  const subTrack = (id, cues, lang, first, w, h, movieScale, pos) => {
    const cut = [...new Set(cues.flatMap(c => [Math.round(c[0] * 1000), Math.round(c[1] * 1000)]).concat(0))].sort((a, b) => a - b);
    const sorted = cues.slice().sort((a, b) => a[0] - b[0]), samples = [], times = [];
    let lo = 0;
    for (let i = 0; i + 1 < cut.length; i++) {              // 시간을 잘게 나눠, 그 순간 떠 있는 자막을 모두 한 조각으로 (빈 시간은 빈 조각)
      const a = cut[i], b = cut[i + 1];
      while (lo < sorted.length && sorted[lo][1] * 1000 <= a && sorted[lo][0] * 1000 < a) lo++;
      const on = [];
      for (let k = lo; k < sorted.length && Math.round(sorted[k][0] * 1000) <= a; k++) if (Math.round(sorted[k][1] * 1000) >= b) on.push(sorted[k][2]);
      const t = new TextEncoder().encode(on.join('\n')).slice(0, 2000);
      samples.push(u8of(be(2, t.length), t)); times.push(b - a);
    }
    samples.push(be(2, 0)); times.push(100);                // 끝에 빈 조각 → 마지막 자막이 제때 사라짐
    const data = u8of(...samples), dur = cut[cut.length - 1] + 100, n = samples.length;
    const code = [...((LANGS[lang] || ['und'])[0])].reduce((a, c) => a * 32 + c.charCodeAt(0) - 96, 0);
    const mat = ty => u8of(be(4, 65536), be(12, 0), be(4, 65536), be(8, 0), be(4, ty * 65536), be(4, 0x40000000));
    const sh = Math.round(h * 0.2);
    const entry = box('tx3g', be(6, 0), be(2, 1), be(4, 0), [1, 255], [0, 0, 0, 0], be(4, 0), be(2, sh), be(2, w), be(4, 0), be(2, 1), [0, Math.max(12, Math.round(h * 0.05))], [255, 255, 255, 255], box('ftab', be(2, 1), be(2, 1), [10], 'Sans-Serif'));
    const trak = box('trak',
      full('tkhd', first ? 3 : 2, be(8, 0), be(4, id), be(4, 0), be(4, Math.round(dur * movieScale / 1000)), be(8, 0), be(2, 0), be(2, 3), be(4, 0), mat(h - sh), be(4, w * 65536), be(4, sh * 65536)),
      box('mdia', full('mdhd', 0, be(8, 0), be(4, 1000), be(4, dur), be(2, code), be(2, 0)), full('hdlr', 0, be(4, 0), 'sbtl', be(12, 0), 'Subtitle', [0]),
        box('minf', full('nmhd', 0), box('dinf', full('dref', 0, be(4, 1), full('url ', 1))),
          box('stbl', full('stsd', 0, be(4, 1), entry), full('stts', 0, be(4, n), ...times.map(t => u8of(be(4, 1), be(4, t)))), full('stsc', 0, be(4, 1), be(4, 1), be(4, n), be(4, 1)),
            full('stsz', 0, be(4, 0), be(4, n), ...samples.map(x => be(4, x.length))), full('co64', 0, be(4, 1), be(8, pos))))));
    return { trak, data };
  };
  // 완성된 MP4(저장 공간 key의 조각들) 끝에 자막과 새 목차(moov)를 덧붙이고, 옛 목차는 '빈칸'으로 바꿈 → 영상 부분은 전혀 다시 쓰지 않음
  const embedSubs = async (key, tracks) => {
    const parts = await DB.parts(key, true), file = new Blob(parts.map(x => x[1])), size = file.size;
    const read = async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer());
    const num = (b, p, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[p + i]; return v; };
    let at = -1, len = 0;
    for (let p = 0; p + 8 <= size;) {
      const hd = await read(p, p + 16), t = String.fromCharCode(...hd.subarray(4, 8));
      let n = num(hd, 0, 4);
      if (n === 1) n = num(hd, 8, 8); else if (n === 0) n = size - p;
      if (n < 8) break;
      if (t === 'moof') throw new Error('조각 MP4');
      if (t === 'moov' && num(hd, 0, 4) !== 1) { at = p; len = n; }
      p += n;
    }
    if (at < 0 || len > 64 << 20) throw new Error('MP4 목차를 찾지 못함');
    const moov = await read(at, at + len), kids = [];
    for (let p = 8; p + 8 <= len;) { const n = num(moov, p, 4); if (n < 8) break; kids.push([String.fromCharCode(...moov.subarray(p + 4, p + 8)), p, n]); p += n; }
    const mv = kids.find(k => k[0] === 'mvhd'), v1 = moov[mv[1] + 8] === 1, scale = num(moov, mv[1] + 12 + (v1 ? 16 : 8), 4), idAt = mv[1] + mv[2] - 4;
    let id = num(moov, idAt, 4), w = 0, h = 0;
    kids.filter(k => k[0] === 'trak').forEach(k => {        // 화면 크기 = 영상 트랙의 tkhd 끝에 적힌 가로·세로
      const n = num(moov, k[1] + 8, 4), e = k[1] + 8 + n, a = num(moov, e - 8, 2), b = num(moov, e - 4, 2);
      if (a > w) { w = a; h = b; }
      const v = moov[k[1] + 16] === 1; id = Math.max(id, num(moov, k[1] + 20 + (v ? 16 : 8), 4) + 1);
    });
    if (id > 1e6) id = 100;
    let pos = size + 8;
    const made = tracks.map((t, i) => { const m = subTrack(id + i, t.cues, t.lang, !i, w || 640, h || 360, scale, pos); pos += m.data.length; return m; });
    moov.set(be(4, id + tracks.length), idAt);
    const tail = u8of(box('mdat', ...made.map(m => m.data)), box('moov', moov.subarray(8), ...made.map(m => m.trak)));
    await DB.putPart(key, parts[parts.length - 1][0] + 1, new Blob([tail]));
    let p = 0;
    for (const [i, b] of parts) {                           // 옛 목차의 이름 'moov' → 'free' (조각 경계에 걸쳐 있어도)
      const n = b.size || b.byteLength;
      if (at + 8 > p && at + 4 < p + n) {
        const u = new Uint8Array(b instanceof Blob ? await b.arrayBuffer() : b.slice(0));
        for (let k = 0; k < 4; k++) { const q = at + 4 + k - p; if (q >= 0 && q < n) u[q] = 'free'.charCodeAt(k); }
        await DB.putPart(key, i, new Blob([u]));
      }
      p += n;
    }
    return size + tail.length;
  };
  // 이 작업의 자막을 모두 받아 넣음. line = 영상 묶음이 완성본에 놓인 자리 [{ src, dur, off }], base = 영상의 첫 시각
  // 자막이 실패해도 영상 저장은 그대로 (이유만 알림)
  const addSubs = async (j, key, line, base) => {
    if (!j.subs || !j.subs.length) return 0;
    const tracks = [];
    for (const sub of j.subs) {
      try {
        const cues = [];
        (await loadSub(j, sub)).forEach(([a, b, t, shift]) => {
          const d = shift === null ? 0 : shift - base, x = a + d, y = Math.min(b + d, x + 60);
          const G = line ? line.find(g => x < g.src + g.dur && y > g.src) : { src: 0, off: 0 };       // 빠진 광고 구간의 자막은 버림
          if (G && y > x) cues.push([Math.max(0, x - G.src + G.off), Math.max(0.05, y - G.src + G.off), t]);
        });
        const last = cues.reduce((m, c) => Math.max(m, c[1]), 0);
        if (!cues.length || (sub.side && j.dur && last > j.dur + 60)) continue;        // 빈 자막, 다른 영상의 자막
        tracks.push({ cues: j.dur ? cues.filter(c => c[0] < j.dur) : cues, lang: lang2(sub.lang) || guessLang(cues.slice(0, 200).map(c => c[2]).join(' ')) });
      } catch (e) { j.subErr = e.message; }
    }
    if (!tracks.length) return 0;
    tracks.sort((a, b) => (b.lang === 'ko') - (a.lang === 'ko'));                       // 한국어를 기본 자막으로
    const size = await embedSubs(key, tracks);
    j.subsIn = tracks.map(t => subName({ lang: t.lang }));
    return size;
  };

  // ================= 4. 암호 해독 (AES-128, iPhone 자체 암호 기능) =================
  const keyCache = {};
  const ivOf = s => {
    const iv = new Uint8Array(16);
    if (s.k.iv) { const hex = s.k.iv.replace(/^0x/i, '').padStart(32, '0'); for (let i = 0; i < 16; i++) iv[i] = parseInt(hex.substr(i * 2, 2), 16); }
    else { let n = s.n || 0; for (let i = 15; i >= 12; i--) { iv[i] = n & 255; n = Math.floor(n / 256); } }
    return iv;
  };
  const decrypt = async (job, s, data) => {
    if (!s.k) return data;
    if (s.k.m !== 'AES-128') throw new Error('이 영상은 받을 수 없는 방식으로 보호됨 (' + s.k.m + ')');
    if (!keyCache[s.k.u]) keyCache[s.k.u] = retry(job, () => getBin(job, s.k.u))
      .then(r => crypto.subtle.importKey('raw', r.buf, 'AES-CBC', false, ['decrypt']));
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: ivOf(s) }, await keyCache[s.k.u], data));
  };

  // ================= 5. MP4 한 개로 합치기 + 저장 전 검사 =================
  // 받은 조각을 화질 손실 없이(다시 압축하지 않고) MP4 한 개로 옮겨 담음. 소리가 따로 온 영상도 한 파일로.
  // H.264·HEVC·AV1 영상, AAC·MP3·AC3 소리 등. 끊긴 묶음(중간 광고 등)은 시간을 이어 붙임.
  // 완성본은 4MB씩 저장 공간에 바로 씀 (긴 영상도 메모리에 한꺼번에 올리지 않음)
  const toMp4 = async (j, onProgress) => {
    const M = conv(), outId = j.id + ':o';
    await DB.delParts(outId);
    const byKey = j.kind === 'yt' ? await ytMap(j) : new Map((await DB.parts(j.id, true)).map(([k, b]) => [k, b]));
    // 묶음 나누기: 트랙(0 = 영상, 1 = 따로 온 소리) · 끊김 번호 · 머리가 같은 조각끼리
    const lists = [[], []];
    j.segs.forEach((s, i) => {
      const L = lists[s.t || 0], key = `${s.g || 0}/${s.m}`;
      if (!L.length || L[L.length - 1].key !== key) L.push({ key, map: s.m === undefined ? null : byKey.get(-1 - s.m), blobs: [], dur: 0 });
      L[L.length - 1].blobs.push(byKey.get(i));
      L[L.length - 1].dur += s.d;
    });
    // 묶음마다 안에 든 영상·소리 알아내기
    // 묶음은 쓸 때만 열고 다 쓰면 바로 닫음 (여러 개를 열어 두면 읽기용 메모리가 묶음 수만큼 쌓임)
    const inputs = new Set();
    const openIn = (blob, formats) => { const i = new M.Input({ formats, source: new M.BlobSource(blob, { maxCacheSize: 4 << 20 }) }); inputs.add(i); return i; };
    const closeIn = i => { inputs.delete(i); try { i.dispose(); } catch (e) {} };
    // 조각을 하나씩 차례로 열고 닫음 → 긴 영상도 메모리가 늘지 않고, 시각이 되감기는 자리(조각 경계)도 정확히 앎
    // 시각이 적혀 있지 않은 소리 조각(AAC 그대로)은 따로 열면 시각을 잃으므로 통째로
    const split = async G => {
      const first = G.blobs[0], b0 = new Uint8Array(first instanceof Blob ? await first.slice(0, 1).arrayBuffer() : first.slice(0, 1))[0];
      G.files = G.map ? G.blobs.map(b => [G.map, b]) : b0 === 0x47 ? G.blobs.map(b => [b]) : [G.blobs];
      G.open = [];
    };
    const openG = (G, n) => openIn(new Blob(G.files[n]), [M.MPEG_TS, M.MP4, M.QTFF, M.WEBM, M.MATROSKA, M.ADTS, M.MP3]);
    try {
      for (const L of lists) for (const G of L) {
        await split(G);
        const input = openG(G, 0);
        G.tracks = {}; G.jumps = [];
        for (const t of await input.getTracks()) {
          if ((t.type !== 'video' && t.type !== 'audio') || G.tracks[t.type] || (j.audioOnly && t.type === 'video')) continue;
          const codec = await t.getCodec(), cfg = codec && await t.getDecoderConfig();
          if (!cfg) throw new Error(`모르는 ${t.type === 'video' ? '영상' : '소리'} 형식`);
          const sig = codec + '/' + (t.type === 'video' ? `${cfg.codedWidth}x${cfg.codedHeight}` : `${cfg.sampleRate}/${cfg.numberOfChannels}`);
          G.tracks[t.type] = { codec, cfg, sig, first: await t.getFirstTimestamp() };
        }
        closeIn(input);
      }
      if (lists[1].length) lists[0].forEach(G => { delete G.tracks.audio; });   // 소리가 따로 오면 그쪽 것을 씀
      // 본편과 형식(크기·소리)이 다른 묶음은 중간에 끼운 광고 → 섞으면 그 뒤 화면·소리가 깨지므로 뺌 (전체의 40% 미만일 때만)
      let cutSec = 0;
      lists.forEach(L => { let t = 0; L.forEach(G => { G.src = t; t += G.dur; }); });   // 원래 목록에서의 자리 (자막 시각 맞춤용)
      const main = {};
      lists.forEach((L, n) => ['video', 'audio'].forEach(type => {
        const sum = {};
        L.forEach(G => { const k = G.tracks[type]; if (k) sum[k.sig] = (sum[k.sig] || 0) + G.dur; });
        const top = Object.keys(sum).sort((a, b) => sum[b] - sum[a])[0];
        if (top) main[n + type] = top;
      }));
      const odd = (G, n) => ['video', 'audio'].some(type => main[n + type] && (!G.tracks[type] || G.tracks[type].sig !== main[n + type]));
      const total = lists.map(L => L.reduce((a, G) => a + G.dur, 0));
      lists.forEach((L, n) => {
        const bad = L.filter(G => odd(G, n)), sec = bad.reduce((a, G) => a + G.dur, 0);
        if (!bad.length) return;
        if (sec > total[n] * 0.4) throw new Error('중간에 영상 형식이 바뀜');
        lists[n] = L.filter(G => !bad.includes(G));
        if (!n) cutSec = sec;
      });
      // 완성본 받아쓰기: 4MB 묶음으로 저장. 끝에 앞부분(크기 칸)을 고쳐 쓰는 것도 처리
      const chunks = [];
      let end = 0;
      const sink = new WritableStream({ write: async ({ data, position }) => {
        let at = position, d = data;
        for (const c of chunks) {                          // 이미 쓴 자리를 고침
          if (!d.length || at < c.pos || at >= c.pos + c.len) continue;
          const old = await DB.part(outId, c.i), u8 = new Uint8Array(old instanceof Blob ? await old.arrayBuffer() : old);
          const n = Math.min(d.length, c.pos + c.len - at);
          u8.set(d.subarray(0, n), at - c.pos);
          await DB.putPart(outId, c.i, new Blob([u8]));
          at += n; d = d.subarray(n);
        }
        if (!d.length) return;
        if (at !== end) throw new Error('쓰는 위치 오류');
        chunks.push({ i: chunks.length, pos: at, len: d.length });
        end = at + d.length;
        await DB.putPart(outId, chunks.length - 1, new Blob([d]));
      } });
      const out = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: false }), target: new M.StreamTarget(sink, { chunked: true, chunkSize: 4 << 20 }) });
      const src = {}, need = [];
      for (const L of lists) for (const type of ['video', 'audio']) {
        const G = L.find(x => x.tracks[type]);
        if (!G || src[type]) continue;
        src[type] = type === 'video' ? new M.EncodedVideoPacketSource(G.tracks[type].codec) : new M.EncodedAudioPacketSource(G.tracks[type].codec);
        if (type === 'video') out.addVideoTrack(src[type]); else out.addAudioTrack(src[type]);
        need.push(type);
      }
      if (!need.length || (!j.audioOnly && !src.video)) throw new Error('영상이 들어 있지 않음');
      if (j.tags) try { out.setMetadataTags(await songMeta(j)); } catch (e) {}      // 음악: 곡 정보·표지 (못 넣어도 소리는 저장)
      await out.start();
      // 시간이 가장 이른 것부터 하나씩 담음 (한쪽만 앞서 메모리에 쌓이지 않게)
      // 시간 = 묶음 안 시각 - 묶음 시작(base) + 완성본에서 이 묶음이 놓일 자리(off)
      const sent = {}, whole = lists[0].reduce((a, G) => a + G.dur, 0) || 1;
      let shown = 0, moved = 0;
      const packets = async function* (type, groups) {
        for (const G of groups) {
          const k = G.tracks[type];
          if (!k) continue;
          // 끊김 표시 없이 시각이 되감기거나 크게 건너뛰는 영상 → 바로 앞에 이어지게 옮김 (영상·소리는 같은 만큼 옮겨 어긋나지 않게)
          let shift = 0, n = 0, end = null;
          for (let f = 0; f < G.files.length; f++) {
            const o = G.open[f] || (G.open[f] = { input: openG(G, f), left: Object.keys(G.tracks).length });   // 영상·소리가 같은 조각을 함께 씀
            const track = (await o.input.getTracks()).find(t => t.type === type);
            if (track) for await (const pk of new M.EncodedPacketSink(track).packets()) {
              let ts = pk.timestamp - G.base + G.off + shift;
              if (end !== null && (ts < end - 1.5 || ts > end + 10)) {
                if (G.jumps[n] === undefined) G.jumps[n] = end + 0.1 - (ts - shift);   // 0.1초 여유: 영상·소리가 끝나는 때가 조금 달라도 겹치지 않게
                shift = G.jumps[n++];
                ts = pk.timestamp - G.base + G.off + shift;
              }
              end = Math.max(end || 0, ts + pk.duration);
              yield { pk, ts: Math.max(0, ts), cfg: k.cfg };
            }
            if (!--o.left) { closeIn(o.input); G.open[f] = null; }
          }
        }
      };
      const pour = async lanes => {                        // lanes = [[종류, 묶음들]]
        const flows = [];
        let hi = 0;
        for (const [type, groups] of lanes) { const it = packets(type, groups); flows.push({ type, it, cur: (await it.next()).value }); }
        for (;;) {
          const f = flows.filter(x => x.cur).sort((a, b) => a.cur.ts - b.cur.ts)[0];
          if (!f) return hi;
          if (j.state !== 'run') throw new Error('멈춤');
          const { pk, ts, cfg } = f.cur;
          f.cur = (await f.it.next()).value;
          if (!sent[f.type] && f.type === 'video' && pk.type !== 'key') continue;   // 첫 화면은 온전한 그림부터
          await src[f.type].add(pk.clone({ timestamp: ts }), sent[f.type] ? undefined : { decoderConfig: cfg });
          sent[f.type] = 1;
          moved += pk.byteLength;
          if (moved > 12 << 20) { moved = 0; await sleep(60); }   // 잠깐씩 쉬어 iPhone이 다 쓴 메모리를 치울 틈을 줌
          hi = Math.max(hi, ts + pk.duration);
          if (Date.now() - shown > 400) { shown = Date.now(); onProgress(Math.min(0.99, hi / whole)); await sleep(0); }
        }
      };
      const types = G => Object.keys(G.tracks), startOf = G => Math.min(...types(G).map(t => G.tracks[t].first));
      if (!lists[1].length || lists[0].length === lists[1].length) {
        // 같은 번호의 묶음끼리 맞춤: 앞 묶음이 실제로 끝난 자리에서 이어짐. 영상·소리의 시작 차이는 그대로 살림 (입 모양과 소리)
        let off = 0;
        for (let i = 0; i < lists[0].length; i++) {
          const Gs = [lists[0][i], lists[1][i]].filter(Boolean), lo = Math.min(...Gs.map(startOf));
          Gs.forEach(G => { G.off = off; G.base = Math.abs(startOf(G) - lo) < 10 ? lo : startOf(G); });
          off = Math.max(off, await pour(Gs.flatMap(G => types(G).map(t => [t, [G]]))));
        }
      } else {                                             // 두 목록의 끊김 수가 다름 → 재생 목록에 적힌 시간대로 놓음
        lists.forEach(L => { let off = 0; L.forEach(G => { G.off = off; G.base = startOf(G); off += G.dur; }); });
        await pour(lists.flatMap(L => [...new Set(L.flatMap(types))].map(t => [t, L])));
      }
      await out.finalize();
      // 자막 넣기
      let subSize = 0;
      try { subSize = await addSubs(j, outId, lists[0].map(G => ({ src: G.src, dur: G.dur, off: G.off })), lists[0][0].base); } catch (e) { j.subErr = e.message; }
      // 검사: 완성본을 다시 열어 영상·소리가 모두 있고 길이가 맞는지
      const want = j.dur - cutSec, chk = openIn(new Blob(await DB.parts(outId)), [M.MP4]);
      for (const type of need) {
        const t = (await chk.getTracks()).find(x => x.type === type), d = t ? await t.computeDuration() : 0;
        if (!d) throw new Error(`검사 실패: ${type === 'video' ? '화면' : '소리'}이 없음`);
        if (want && Math.abs(d - want) > Math.max(5, want * 0.03)) throw new Error(`검사 실패: ${type === 'video' ? '화면' : '소리'} 길이 ${fmtT(d)} (원래 ${fmtT(want)})`);
      }
      return { bytes: subSize || end, need, cutSec, codecs: need.map(type => (lists.flat().find(G => G.tracks[type]) || { tracks: { [type]: {} } }).tracks[type].codec) };
    } finally { [...inputs].forEach(closeIn); }
  };

  // ================= 6. 받기 작업 =================
  const running = new Map();          // 작업ID → 진행 정보 (화면 표시용)
  // 파일 이름에 못 쓰는 글자는 빼고, 너무 길면 줄임 (파일 앱 한도 안으로)
  const cleanName = s => {
    let t = (s || '').replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '');
    while (new TextEncoder().encode(t).length > 200) t = t.slice(0, -1);   // 파일 이름 한도 255바이트 (한글 1자 = 3바이트)
    return t.trim();
  };
  const ext = j => (j.fmt === 'zip' ? '.zip' : j.fmt === 'ts' ? '.ts' : j.fmt === 'webm' ? '.webm' : j.audioOnly ? '.m4a' : '.mp4');
  const mime = j => (j.fmt === 'ts' ? 'video/mp2t' : j.fmt === 'webm' ? 'video/webm' : j.audioOnly ? 'audio/mp4' : 'video/mp4');
  const fileName = j => j.name + ext(j);
  const save = j => { if (j.removed) return Promise.resolve(); j.at = Date.now(); return DB.putJob(Object.assign({}, j)).catch(() => {}); };

  let wl = null;                       // 화면 켜짐 유지 (받는 동안 화면이 꺼지면 iPhone이 받기를 멈추므로)
  const wake = async on => {
    try {
      if (on && !wl && navigator.wakeLock && visible()) { wl = await navigator.wakeLock.request('screen'); wl.addEventListener('release', () => { wl = null; }); }
      else if (!on && wl) { await wl.release(); wl = null; }
    } catch (e) {}
  };
  setInterval(() => { if (running.size && !wl) wake(true); }, 3000);   // 화면을 다시 켜면 다시 요청

  // ----- 주소 만료 자동 복구 -----
  // 많은 사이트의 영상 주소는 몇 분~몇 시간 뒤 만료됨(403 등). 같은 영상의 새 재생 목록을 찾아 남은 조각의 주소만 바꿔 이어받음.
  // ① 받기 시작했던 목록을 다시 읽음 → ② 이 페이지의 플레이어가 새로 불러온 목록. 조각 수·길이·화질이 같은 것만 인정 (다른 영상이 섞이지 않게)
  const EXPIRED = /^(401|403|404|410)$/;
  const bareUrl = u => { try { return new URL(u).pathname; } catch (e) { return u; } };
  const samePart = (old, p) => {                          // old = 이 작업의 한 트랙 조각들, p = 새 목록
    if (!p || p.master || p.live || p.segs.length !== old.length) return false;
    return Math.abs(old.reduce((a, s) => a + s.d, 0) - p.dur) < 1;
  };
  const freshLists = async (j, url) => {                  // url에서 이 작업과 같은 영상·소리 목록 [영상, 소리]
    const net = { net: j.net };
    const p = await readList(url, net, true);
    if (!p.master) return [p];
    const v = p.variants.find(x => x.h === j.vh && (!j.bw || Math.abs(x.bw - j.bw) < j.bw * 0.05)) || (j.vh && p.variants.filter(x => x.h === j.vh)[0]);
    if (!v) return [];
    const get = u => readList(u, net, true);
    return j.fromAudio ? [await get(v.audioUrl || v.u)] : v.audioUrl ? [await get(v.u), await get(v.audioUrl)] : [await get(v.u)];
  };
  const adopt = (j, ls) => {
    const tracks = [0, 1].map(t => j.segs.filter(s => (s.t || 0) === t)).filter(L => L.length);
    if (ls.length < tracks.length || !tracks.every((L, i) => samePart(L, ls[i]))) return false;
    if (tracks.every((L, i) => L.every((s, k) => s.u === ls[i].segs[k].u))) return false;   // 주소가 그대로 = 새것이 아님
    let mapBase = 0;
    tracks.forEach((L, i) => {
      L.forEach((s, k) => { const n = ls[i].segs[k]; s.u = n.u; if (n.k) s.k = n.k; else delete s.k; if (n.br) s.br = n.br; });
      ls[i].maps.forEach((m, k) => { if (j.maps[mapBase + k]) j.maps[mapBase + k] = m; });
      mapBase += ls[i].maps.length;
    });
    return true;
  };
  const renew = async j => {
    if (j.kind !== 'hls') return false;
    const tryUrl = async (u, exact) => {
      try {
        const ls = await freshLists(j, u);
        // 화질 목록이 아닌 개별 목록은 화질을 알 수 없음 → 처음부터 개별 목록으로 받은 영상이거나 주소 경로가 같을 때만
        if (!exact && ls.length === 1 && j.vh && bareUrl(u) !== bareUrl(j.url)) return false;
        return adopt(j, ls);
      } catch (e) { return false; }
    };
    const src = j.src.replace(/#audio$/, '');
    if (await tryUrl(src, true) || (j.url !== src && await tryUrl(j.url, true))) return true;
    if (j.page !== location.href) return false;           // 다른 영상 페이지에서는 찾지 않음
    for (const c of candidates().filter(x => x.t === 'hls' && x.u !== src && x.u !== j.url).sort((a, b) => b.at - a.at)) if (await tryUrl(c.u)) return true;
    return false;
  };
  const waitUrl = new Map();                              // 새 주소를 기다리는 작업: 작업ID → 이미 살펴본 주소들

  const checkSeg = (s, u8) => {
    if (!u8.length) throw new Error('빈 조각을 받음');
    if (s.br) return u8;                                  // 큰 파일의 한 부분은 어떤 값으로도 시작할 수 있음
    if (u8[0] === 0x3C) throw httpError(403);             // '<' = 영상 대신 안내 페이지(HTML)를 보냄 → 주소 만료와 같게 처리
    // 소리 조각 앞의 ID3 꼬리표는 떼어 냄 (이어 붙이면 중간에 끼어 변환을 방해)
    if (u8[0] === 0x49 && u8[1] === 0x44 && u8[2] === 0x33 && u8.length > 10) {
      const n = 10 + ((u8[6] & 127) << 21 | (u8[7] & 127) << 14 | (u8[8] & 127) << 7 | (u8[9] & 127));
      if (n < u8.length && u8[n] === 0xFF) return u8.subarray(n);
    }
    return u8;
  };
  const runHls = async j => {
    const N = j.segs.length;
    // 조각은 받는 대로 바로 저장 (순서를 기다리며 메모리에 쌓지 않음). 이미 있는 조각은 건너뜀 = 이어받기
    const have = new Set(await DB.keys(j.id));
    const todo = [];
    j.segs.forEach((s, i) => { if (!have.has(i)) todo.push(i); });
    j.done = N - todo.length;
    j.par = MAX_PARALLEL; j.good = 0;
    let failed = null, renewing = null, renewals = 0, since = 0;
    // 주소 만료: 여러 조각이 함께 실패해도 새 주소 찾기는 한 번만
    const get = async pick => {
      for (;;) {
        const s = pick(), u = s.u;
        try { return await decrypt(j, s, (await retry(j, () => getBin(j, s.u, s.br))).buf); } catch (e) {
          if (!EXPIRED.test(e.status)) throw e;
          if (pick().u !== u) continue;                   // 기다리는 사이 다른 조각이 이미 새 주소를 찾음
          if (!renewing) {
            if (renewals >= 3 && !since) throw e;         // 새 주소로도 하나도 못 받음
            renewals = since ? 1 : renewals + 1; since = 0;
            renewing = renew(j).finally(() => { setTimeout(() => { renewing = null; }, 0); });
          }
          if (!(await renewing)) throw e;
        }
      }
    };
    for (let k = 0; k < j.maps.length; k++) if (!have.has(-1 - k)) await DB.putPart(j.id, -1 - k, new Blob([await get(() => Object.assign({ n: 0 }, j.maps[k]))]));
    const worker = async w => {
      while (j.state === 'run' && !failed && todo.length) {
        if (w >= j.par) { await sleep(200); continue; }   // 지금은 줄여서 받는 중
        const i = todo.shift();
        try {
          const u8 = checkSeg(j.segs[i], await get(() => j.segs[i])), blob = new Blob([u8]);
          if (!j.fmt) j.fmt = u8[0] === 0x47 ? 'ts' : 'mp4';                    // 변환하지 못했을 때 그대로 저장할 형식
          await DB.putPart(j.id, i, blob);
          j.bytes += blob.size; j.done++; since++;
          if (++j.good >= j.par * 3 && j.par < MAX_PARALLEL) { j.par++; j.good = 0; }
          if (j.done % 5 === 0) await save(j);
        } catch (e) { failed = failed || e; todo.unshift(i); }
      }
    };
    await Promise.all(Array.from({ length: MAX_PARALLEL }, (_, w) => worker(w)));
    if (failed) throw failed;
    if (j.state === 'run' && j.done >= N) await finishHls(j);
  };
  // 다 받은 조각 → MP4 한 개로 합치고 검사. 통과한 뒤에만 조각을 지움. 변환할 수 없는 형식이면 받은 그대로 저장하고 그 사실을 알림
  const finishHls = async j => {
    await save(j);
    let why = '변환기를 불러오지 못함';
    // 합치는 중에 페이지가 꺼진 적이 두 번이면(메모리 부족 등) 다시 시도하지 않음 → 꺼짐이 되풀이되지 않게 받은 그대로 저장
    j.tries = (j.tries || 0) + 1;
    await save(j);
    if (j.tries > 2) why = '합치는 중 페이지가 두 번 꺼짐';
    else if (hasConv()) {
      if (!(await roomFor(j.bytes))) { j.tries--; throw new Error('합칠 공간이 부족함 → 공간을 비운 뒤 다시 시도'); }
      j.phase = 0.001; refresh();
      try {
        const r = await toMp4(j, x => { j.phase = x; });
        Object.assign(j, { fmt: 'mp4', out: true, bytes: r.bytes, codecs: r.codecs, cutSec: Math.round(r.cutSec), state: 'done', warn: r.codecs.some(c => /vp8|vp9|opus|vorbis/.test(c)) ? '이 형식은 VLC·nPlayer 같은 앱에서 보세요' : '' });
        delete j.phase;
        await save(j);
        await DB.delParts(j.id);
        return;
      } catch (e) {
        delete j.phase;
        await DB.delParts(j.id + ':o').catch(() => {});
        if (j.state !== 'run') { j.tries--; return; }          // 사용자가 멈춘 것은 세지 않음
        if (/quota|space/i.test(e.name + e.message)) { j.tries--; throw new Error('합칠 공간이 부족함 → 공간을 비운 뒤 다시 시도'); }
        why = e.message || String(e);
      }
    }
    // 소리가 따로인 영상은 그대로 이어 붙일 수 없음
    if (j.kind === 'yt' || j.segs.some(s => s.t) || j.maps.length > 1) throw new Error('MP4로 합치지 못함: ' + why);
    j.warn = `MP4로 바꾸지 못해 받은 그대로 저장 (${why}) — VLC·nPlayer 같은 앱으로 보세요`;
    j.state = 'done';
  };

  const runFile = async j => {
    const onChunk = async u8 => {
      if (!j.done) {                                  // 첫 부분으로 진짜 영상 파일인지 확인
        const tag = String.fromCharCode(...u8.subarray(0, 12));
        if (/^\s*[<{]/.test(tag)) throw new Error('영상 대신 안내 페이지를 받음 → 영상을 다시 재생한 뒤 받기');
        j.fmt = u8[0] === 0x1A && u8[1] === 0x45 ? 'webm' : u8[0] === 0x47 ? 'ts' : 'mp4';
      }
      await DB.putPart(j.id, j.done, new Blob([u8])); j.done++; j.bytes += u8.length; await save(j); };
    while (j.state === 'run') {
      if (j.total && j.bytes >= j.total) break;
      const r = await retry(j, () => getBin(j, j.url, [j.bytes, j.bytes + CHUNK - 1], j.bytes === 0 ? onChunk : null));
      if (r.status === 200) {                       // 서버가 나눠 받기를 지원하지 않음 → 처음부터 통째로
        if (r.streamed) { j.total = j.bytes; break; }
        if (j.bytes > 0) { await DB.delParts(j.id); j.done = 0; j.bytes = 0; }
        for (let p = 0; p < r.buf.length; p += CHUNK) await onChunk(r.buf.subarray(p, p + CHUNK));
        j.total = j.bytes; break;
      }
      const m = /\/(\d+)/.exec(r.range || '');
      if (m) j.total = +m[1];
      if (r.buf.length) await onChunk(r.buf);
      if (r.buf.length < CHUNK) { j.total = j.bytes; break; }
    }
    if (j.state !== 'run') return;
    if (!j.bytes) throw new Error('빈 파일을 받음');
    if (j.fmt === 'mp4' && !j.subsIn) try { const n = await addSubs(j, j.id, null, 0); if (n) j.bytes = n; } catch (e) { j.subErr = e.message; }   // 자막을 넣을 수 없는 MP4면 영상만
    j.state = 'done';
  };

  // ================= 6-2. 설정·기록 (모든 사이트 공통, Userscripts 저장소) =================
  // SS: quality = 기본 화질(세로 픽셀, 0 = 가장 좋은 화질) · oneTap = ⬇ 한 번에 바로 받기 · autoSave = 다 받으면 저장 · autoClean = 저장 후 임시 파일 정리
  // saveTo = 다 받은 영상을 둘 곳: 'photos'(사진 앱 — 바로 보기 가장 쉬움, 기본) | 'files'(파일 앱 Downloads)
  const SS = { quality: 1080, oneTap: true, autoSave: true, autoClean: true, saveTo: 'photos' };
  const CLEAN_MS = window.__kwSaveCleanMs || 10 * 60000;          // 저장 후 임시 파일을 지우기까지 (Safari가 파일 앱으로 옮길 시간)
  const STALE_MS = 3 * 864e5;           // 3일 동안 손대지 않은 받다 만 작업은 자동 정리
  const SHORTCUT = '영상 모두 삭제';     // '받은 영상 모두 삭제'가 실행할 단축어 이름
  const gmGetV = async (k, d) => { try { return typeof GM !== 'undefined' && GM.getValue ? await GM.getValue(k, d) : d; } catch (e) { return d; } };
  const gmSetV = (k, v) => { try { if (typeof GM !== 'undefined' && GM.setValue) GM.setValue(k, v); } catch (e) {} };
  const gmJson = async (k, d) => { try { return JSON.parse(await gmGetV(k, JSON.stringify(d))) || d; } catch (e) { return d; } };
  const ready = (async () => { Object.assign(SS, await gmJson('saveSet', {})); })();
  const saveSet = () => gmSetV('saveSet', JSON.stringify(SS));
  const addHistory = async j => {
    const h = await gmJson('saveHist', []);
    h.unshift({ name: fileName(j), size: j.bytes, at: Date.now(), site: location.hostname });
    gmSetV('saveHist', JSON.stringify(h.slice(0, 200)));
  };
  // 사이트마다 따로인 임시 공간(IndexedDB) 사용량을 한곳에 적어 둠 → 설정 화면에서 '다른 사이트에 남은 임시 파일' 표시
  let siteTimer = 0;
  const noteSite = () => {
    clearTimeout(siteTimer);
    siteTimer = setTimeout(async () => {
      const js = await DB.jobs().catch(() => []);
      const bytes = js.reduce((a, j) => a + (j.kind === 'list' ? 0 : j.bytes || 0), 0);
      const sites = await gmJson('saveSites', {});
      if (bytes) sites[location.origin] = { bytes, at: Date.now() }; else delete sites[location.origin];
      gmSetV('saveSites', JSON.stringify(sites));
    }, 3000);
  };

  // ================= 6-3. 시작·차례·끝 =================
  // 한 번에 하나씩 받음 (메모리·데이터를 나눠 쓰지 않게). 나머지는 '차례 기다림'
  const progress = j => (j.phase ? j.phase : j.kind === 'yt' ? j.prog || 0 : j.kind === 'hls' ? j.done / j.total : j.total ? j.bytes / j.total : 0);
  const start = async j => {
    if (running.has(j.id) || j.removed) return;
    if (j.kind === 'yt' && !(ytSave && ytSave.id === j.id) && !(frame && frame.id === j.id)) return ytOpen(j);   // 받기 전용 화면을 엶
    if (running.size) { j.state = 'queue'; await save(j); refresh(); return; }
    j.state = 'run'; j.err = ''; j.needUrl = false; waitUrl.delete(j.id);
    running.set(j.id, { j, t0: Date.now(), b0: j.bytes });
    wake(true);
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    await save(j);
    try {
      if (j.kind === 'yt') await runYt(j); else if (j.kind === 'hls') await runHls(j); else await runFile(j);
    } catch (e) {
      if (j.state === 'run') {
        j.state = 'error'; j.err = e.message || String(e);
        if (EXPIRED.test(e.status) && j.kind === 'hls') {
          j.err = '영상 주소가 만료됨 → 이 페이지에서 영상을 다시 재생하면 받던 곳부터 자동으로 이어받습니다';
          j.needUrl = true;
          waitUrl.set(j.id, new Set(candidates().map(c => c.u)));
        } else if (e.status) j.err += e.status === 403 ? ' (사이트가 받기를 거부함)' : '';
      }
    }
    running.delete(j.id);
    if (!running.size && !going) wake(false);
    await save(j);
    if (j.batch) return ytSave && ytSave.list ? pageNext(j) : undefined;       // 여러 곡 받기의 한 곡: 저장은 다 모은 뒤 한 번에
    if (j.state === 'done') {
      // 받기 시작할 때 페이지 제목이 아직 준비되지 않았던 경우: 같은 페이지면 지금 제목으로 다시 이름 붙임
      if (j.kind !== 'yt' && j.page === location.href && !j.audioOnly && /무료\s*다시보기|영화,\s*드라마/.test(j.name)) { j.name = videoTitle(); await save(j); }
      addHistory(j); toast(`받기 완료: ${fileName(j)}`); afterDone();
    }
    noteSite();
    refresh();
    startNext();
  };
  const startNext = async () => {
    if (running.size) return;
    const q = (await DB.jobs().catch(() => [])).filter(j => j.state === 'queue' && (j.kind !== 'yt' || (ytSave && ytSave.id === j.id))).sort((a, b) => a.created - b.created)[0];
    if (q) start(q);
  };
  // 주소를 기다리는 작업: 이 페이지에 새 재생 목록이 나타나면 다시 시작 (runHls가 새 주소로 바꿔 이어받음)
  const wakeExpired = async () => {
    if (running.size) return;
    const js = (await DB.jobs().catch(() => [])).filter(j => j.state === 'error' && j.needUrl && j.page === location.href);
    for (const j of js) {
      const seen = waitUrl.get(j.id) || new Set();
      if (candidates().some(c => c.t === 'hls' && !seen.has(c.u))) { start(j); return; }
    }
  };
  const pause = j => { j.state = 'pause'; save(j); refresh(); startNext(); };
  const remove = async j => {
    j.state = 'pause'; j.removed = true;
    if (j.kind === 'list') for (const k of await DB.jobs().catch(() => [])) if (k.batch === j.id) await remove(k);
    running.delete(j.id);
    blobs.delete(j.id);
    await DB.delParts(j.id).catch(() => {});
    await DB.delParts(j.id + ':o').catch(() => {});
    await DB.delJob(j.id).catch(() => {});
    noteSite();
    refresh();
    startNext();
  };
  // 다 받은 영상
  //  · 파일 앱(소리·음악은 항상): 화면이 보일 때 자동으로 저장 → 10분 뒤 임시 파일 자동 삭제
  const saving = new Set();
  const afterDone = async () => {
    const js = (await DB.jobs().catch(() => [])).map(j => (listView && listView.L.id === j.id ? listView.L : j));      // (화면에 보이는 목록은 그 자체를 고쳐야 '저장했습니다'로 바뀜)
    for (const j of js) {
      if (j.state !== 'done' || j.batch || saving.has(j.id) || (listView && listView.L.id === j.id && j.savedAt)) continue;
      if (!j.savedAt && !j.byHand && (SS.saveTo === 'files' || j.audioOnly) && SS.autoSave && visible()) { saving.add(j.id); await saveToFiles(j, true).catch(() => {}); saving.delete(j.id); }
      else if (!j.savedAt && j.sharedAt && Date.now() - j.sharedAt > 864e5) await remove(j);
      else if (j.savedAt && SS.autoClean && Date.now() - j.savedAt > CLEAN_MS) await remove(j);
    }
    doneBar(js.filter(j => j.state === 'done' && !j.batch && j.kind !== 'list' && !j.savedAt && (SS.saveTo === 'photos' || j.audioOnly || j.byHand)));
  };
  // 사진 앱 저장: 웹페이지는 사진 앱에 직접 넣을 수 없어 iPhone 공유 화면의 '비디오 저장'을 씀 (손가락 탭이 있어야 열림)
  //  → 다 받으면 화면 아래에 '📷 사진 앱에 저장' 한 줄. 누르고 '비디오 저장'을 고르면 끝, 임시 파일은 바로 지움
  const hushed = new Set();                               // ✕로 닫은 것은 이 화면에서 다시 띄우지 않음
  const doneBar = all => {
    const pend = all.filter(j => !hushed.has(j.id));
    let bar = document.getElementById('kw-savedone');
    const j = pend[0];
    if (!j || !document.body || ytSave) { if (bar) bar.remove(); return; }   // (받기 전용 화면에는 지금 받는 영상만 보임)
    if (bar && bar.dataset.id === j.id) return;
    if (bar) bar.remove();
    bar = mk('div', 'position:fixed;left:10px;right:10px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:2147483647;' +
      'background:rgba(28,28,30,.97);color:#fff;padding:10px 12px;border-radius:14px;font:14px -apple-system,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.5)');
    bar.id = 'kw-savedone';
    bar.dataset.id = j.id;
    const LABEL = j.byHand ? '📁 저장하기' : '📷 사진 앱에 저장';
    const go = btn(LABEL, async b => {
      if (b.dataset.files) { await saveToFiles(j); bar.remove(); return; }
      b.textContent = '저장 화면 여는 중…';
      if (await share(j)) return bar.remove();
      b.textContent = LABEL;
    }, '#0a84ff');
    go.style.cssText += 'width:100%;margin-top:8px;padding:11px;font-size:15px;';
    prepare(j).catch(() => {});                            // 미리 준비 → 누르는 즉시 공유 화면 (기다리다 iPhone이 막는 일 방지)
    if (!j.byHand && (j.fmt === 'ts' || j.fmt === 'webm' || j.audioOnly)) { go.textContent = '📁 파일 앱에 저장'; go.dataset.files = '1'; }   // 사진 앱이 받지 않는 형식
    bar.append(mk('div', 'display:flex;gap:8px;align-items:center', mk('div', 'flex:1;word-break:break-all', `✓ 다 받았습니다${pend.length > 1 ? ` (${pend.length}개)` : ''}: ${fileName(j)}`),
      btn('✕', () => { hushed.add(j.id); bar.remove(); })), go, j.warn ? mk('div', 'color:#ffd60a;font-size:12px;margin-top:6px', '⚠ ' + j.warn) : mk('div', 'color:#999;font-size:12px;margin-top:6px', (j.cutSec ? `중간 광고 ${j.cutSec}초를 뺐습니다. ` : '') + (j.subsIn ? `💬 자막(${j.subsIn.join(', ')})은 파일 앱·VLC·nPlayer에서 켤 수 있습니다. ` : '') + (j.byHand ? `다음 화면에서 ${j.audioOnly ? '' : '"비디오 저장"(사진 앱) 또는 '}"파일에 저장"(파일 앱)을 누르세요` : j.audioOnly ? '파일 앱의 Downloads 폴더에 저장됩니다' : '다음 화면에서 "비디오 저장"을 누르면 사진 앱에서 바로 볼 수 있습니다')));
    document.body.appendChild(bar);
  };
  // 정리: 오래 방치된 작업, '임시 파일 모두 지우기'를 누른 뒤 남은 이 사이트 작업
  const tidyUp = async () => {
    const cleanAt = +(await gmGetV('saveCleanAt', 0)) || 0;
    const js = await DB.jobs().catch(() => []);
    for (const j of js) {
      if (running.has(j.id)) continue;
      // 예전 버전이 받다 만 작업은 저장 방식이 달라 처음부터 다시 (다 받은 것은 그대로 저장 가능)
      if (j.kind === 'hls' && j.ver !== 2 && j.state !== 'done') { await DB.delParts(j.id); Object.assign(j, { ver: 2, done: 0, bytes: 0, fmt: '', maps: j.map ? [j.map] : [] }); if (j.map) j.segs.forEach(x => { x.m = 0; }); await save(j); }
      if (j.batch && !js.some(k => k.id === j.batch)) { await remove(j); continue; }      // 목록이 지워진 곡
      if (j.created < cleanAt || (j.state !== 'done' && Date.now() - (j.at || j.created) > STALE_MS)) await remove(j);
    }
    noteSite();
  };
  const cleanAll = async () => {
    for (const r of [...running.values()]) r.j.state = 'pause';
    const js = await DB.jobs().catch(() => []);
    for (const j of js) await remove((running.get(j.id) || {}).j || j);
    gmSetV('saveCleanAt', Date.now());          // 다른 사이트의 임시 파일은 그 사이트를 열 때 자동으로 지움
    toast('임시 파일을 지웠습니다');
  };

  // ================= 6-4. 영상 이름 =================
  // 사이트가 알려 주는 영상 제목(og:title·영상 정보) → 큰 제목(h1) → 페이지 제목 순. 끝에 붙은 사이트 이름은 뺌
  const videoTitle = () => {
    const meta = n => { const m = document.querySelector(`meta[property="${n}"], meta[name="${n}"]`); return m ? (m.content || '').trim() : ''; };
    let t = '';
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      const find = o => {
        if (!o || typeof o !== 'object') return '';
        if (Array.isArray(o)) { for (const x of o) { const r = find(x); if (r) return r; } return ''; }
        if (/VideoObject|Movie|Episode|Clip/.test(String(o['@type'])) && typeof o.name === 'string') return o.name;
        for (const k in o) { const r = find(o[k]); if (r) return r; }
        return '';
      };
      try { t = find(JSON.parse(s.textContent)); } catch (e) {}
      if (t) break;
    }
    // 사이트 공통 소개 문구(예: '별별티비 - 영화, 드라마, 예능 … 무료 다시보기')는 영상 제목이 아님 → 건너뜀
    const generic = x => !x || /무료\s*다시보기|다시보기\s*사이트|영화,\s*드라마|watch\s+free|free\s+movies|^home$/i.test(x) ||
      /^(chapters?|captions?|subtitles?|descriptions?|audio\s*track|quality|settings?|playback\s*rate|video\s*player|자막|화질|설정|재생)$/i.test(x.trim());
    const head = () => {
      const h = [...document.querySelectorAll('h1, h2, .title, [class*="title"]')]
        .find(e => !e.closest('.video-js, [class*="vjs"], [class*="player"], [class*="menu"], nav, header, footer') && e.textContent.trim() && !generic(e.textContent.trim()));
      return h ? h.textContent.trim().slice(0, 150) : '';
    };
    t = [t, meta('og:title'), meta('twitter:title'), document.title, head()].find(x => x && !generic(x)) || t || document.title;
    const site = (meta('og:site_name') || location.hostname.replace(/^(www|m)\./, '').split('.')[0]).toLowerCase();
    // '제목 - 사이트' · '제목 | 사이트' 처럼 사이트 이름이 든 끝부분만 뺌 (제목 안의 '-'는 그대로: 예 ABC-123)
    t = t.replace(/\s+[-|–—·:]\s+([^-|–—·:]{1,60})$/, (all, tail) => (tail.toLowerCase().replace(/\s/g, '').includes(site.replace(/\s/g, '')) ||
      site.includes(tail.toLowerCase().replace(/\s/g, '')) ? '' : all));
    // 회차 표시가 있으면 붙임 (같은 프로그램의 다른 회와 구분: 예 '… 2 261215화')
    const ep = /회차\s*[:：]?\s*(?:제\s*)?(\d{1,8})\s*([화회])/.exec((document.body && document.body.innerText || '').slice(0, 20000));
    if (ep && !t.includes(ep[1])) t += ` ${ep[1]}${ep[2]}`;
    return cleanName(t) || location.hostname;
  };

  // 작업 만들기 (c = 찾은 영상, v = 고른 화질)
  // 지금 보는 영상이 아닌 것(같은 페이지에서 함께 잡힌 다른 영상)은 제목 뒤에 길이를 붙여 구분
  const newJob = async (c, v) => {
    if (c.t === 'yt') return ytJob(c, v);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const base = { id, src: c.u, page: location.href, created: Date.now(), done: 0, bytes: 0, state: 'pause', net: 'page', name: videoTitle(), h: v ? v.h : 0 };
    if (c.t === 'file') return Object.assign(base, { kind: 'file', url: c.u });
    const url = v ? v.u : c.u;
    const load = async u => {
      const pl = await readList(u, base, true);
      if (pl.master) throw new Error('재생 목록 구조가 예상과 다름');
      if (pl.live) throw new Error('실시간 방송은 받을 수 없음 (끝이 정해진 영상만)');
      if (!pl.segs.length) throw new Error('영상 조각이 없음');
      const lock = pl.segs.find(s => s.k && s.k.m !== 'AES-128');
      if (lock) throw new Error('보호된 영상이라 받을 수 없음 (' + lock.k.m + ')');
      return pl;
    };
    const pl = await load(url);
    if (c.main === false) base.name += ` (${fmtT(pl.dur)})`;
    const job = Object.assign(base, { ver: 2, kind: 'hls', url, segs: pl.segs, maps: pl.maps, dur: pl.dur, vh: v ? v.h : 0, bw: v ? v.bw : 0 });
    if (v && v.audioUrl) {                              // 소리가 따로 있음 → 같은 작업에 함께 받아 한 파일로 합침
      if (!hasConv()) throw new Error('변환기를 불러오지 못해 소리와 합칠 수 없음 → 페이지를 새로고침');
      const a = await load(v.audioUrl), base0 = job.maps.length;
      a.segs.forEach(s => { s.t = 1; if (s.m !== undefined) s.m += base0; });
      job.segs = job.segs.concat(a.segs);
      job.maps = job.maps.concat(a.maps);
    }
    job.total = job.segs.length;
    return job;
  };
  // 기본 화질 고르기: 설정한 화질 이하에서 가장 좋은 것 (없으면 가장 낮은 것), 0 = 가장 좋은 화질
  const pickBy = (vs, q) => {
    if (!q) return vs[0];
    const under = vs.filter(v => v.h && v.h <= q);
    return under[0] || vs.filter(v => v.h).slice(-1)[0] || vs[0];
  };
  const pickVariant = vs => pickBy(vs, SS.quality);
  const estimate = (p, v) => { const d = (p && (!p.master || p.yt) && p.dur) || mainDuration(); return v && v.bw && d ? v.bw * d / 8 : 0; };
  const roomFor = async bytes => {
    if (!bytes) return true;
    try { const e = await navigator.storage.estimate(); const free = (e.quota || 0) - (e.usage || 0); if (free && free < bytes * 1.1) { toast(`저장 공간 부족: 필요 약 ${MB(bytes)}, 남은 공간 ${MB(free)}`); return false; } } catch (e) {}
    return true;
  };
  // 🎵 소리만 받기: 소리가 따로 있으면 그것만, 아니면 가장 낮은 화질을 받아 소리만 꺼냄 (데이터 절약)
  const beginAudio = async (c, p) => {
    if (c.t === 'file') return toast('이 영상 파일은 소리만 따로 받을 수 없음 — 영상으로 받기');
    const src = c.u + '#audio';
    const old = (await DB.jobs().catch(() => [])).find(j => j.src === src);
    if (old && c.t === 'yt') { return old.state === 'done' ? saveToFiles(old) : start(old); }          // 다 받아 둔 곡은 바로 다시 저장, 받다 만 곡은 이어받기
    if (old) return toast(old.state === 'done' ? '이미 받은 소리입니다' : '이미 받는 중입니다');
    let target = c;
    if (c.t === 'yt') { const j = Object.assign(ytJob(c, null), { src, audioOnly: true, tags: c.tags, art: c.art }); start(j); return; }
    if (p && p.master) {
      const withAudio = p.variants.find(v => v.audioUrl);
      target = withAudio ? { u: withAudio.audioUrl, t: 'hls', main: c.main } : { u: p.variants[p.variants.length - 1].u, t: 'hls', main: c.main };
    }
    const j = await newJob(target);
    if (!hasConv()) throw new Error('변환기를 불러오지 못해 소리만 받을 수 없음 → 페이지를 새로고침');
    const low = p && p.master && (p.variants.find(v => v.audioUrl) || p.variants[p.variants.length - 1]);
    Object.assign(j, { src, audioOnly: true, h: 0, vh: low ? low.h : 0, bw: low ? low.bw : 0, fromAudio: true });
    start(j);
    toast('🎵 소리만 받기 시작');
  };
  // 받기 시작 (같은 영상을 다른 화질로 받던 중이면 그것은 취소하고 새로 시작)
  const begin = async (c, p, v) => {
    if (!(await roomFor(estimate(p, v) * (c.t === 'file' ? 1 : 2)))) return;   // 조각 + 합친 파일이 잠깐 함께 있음
    const old = (await DB.jobs().catch(() => [])).filter(j => j.src === c.u && !j.audioOnly);
    for (const o of old) {
      if (o.state === 'done') { if ((o.h || 0) === (v ? v.h : 0)) return SS.saveTo === 'files' && !o.byHand ? saveToFiles(o) : share(o);   // 이미 받아 둔 영상 → 바로 다시 저장
        continue; }
      if ((o.h || 0) === (v ? v.h : 0)) return toast('이미 받는 중입니다');
      await remove((running.get(o.id) || {}).j || o);
    }
    const j = await newJob(c, v);
    if (c.t !== 'yt') j.subs = subsFor(c, p);
    start(j);
    toast(`${v && v.h ? v.h + 'p로 ' : ''}받기 시작 — 다 받으면 ${SS.saveTo === 'files' ? 'Downloads 폴더에 자동 저장' : '사진 앱에 저장할 수 있습니다'}`);
  };

  // ================= 6-5. YouTube 받기 =================
  // 순서: yt-main ⬇ → 화질 고르기 → 이 탭이 '받기 전용 화면'으로 바뀜 (같은 영상을 새로 엶, 표시는 sessionStorage krSave)
  //       → yt-page가 플레이어의 조각을 저장 공간에 넣음 → 빈 곳 없이 다 모이면 여기서 MP4 한 개로 합치고 검사 → 사진 앱에 저장
  // 받는 동안 다른 기능은 모두 꺼져 있고, 평소 시청 화면에는 아무 영향이 없음
  let ytSave = YT ? (() => {
    try { const s = JSON.parse(sessionStorage.getItem('krSave')); return s && s.vid && location.href.includes(s.vid) ? s : null; } catch (e) { return null; }
  })() : null;
  let frame = null;                    // 여러 곡 받기: 지금 곡을 받는 작은 창 { id, el, dead }
  const capDoc = () => (frame ? frame.el.contentDocument : document);
  const ytCap = () => { try { return JSON.parse(capDoc().documentElement.dataset.krCap) || {}; } catch (e) { return {}; } };
  const ytCmd = c => { try { capDoc().documentElement.dataset.krCapCmd = c; capDoc().dispatchEvent(new Event('kr-cap-cmd', { bubbles: true })); } catch (e) {} };
  const ytJob = (c, v) => ({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), src: c.u, page: location.href, created: Date.now(), done: 0, bytes: 0,
    state: 'pause', kind: 'yt', ver: 2, vid: c.vid, name: cleanName(c.name) || c.vid, h: v ? v.h : 0, vh: v ? v.h : 0, bw: v ? v.bw : 0, dur: c.dur, segs: [], maps: [], total: 0 });
  const YTM = location.hostname.startsWith('music.');
  const away = back => new URL(back).origin !== location.origin;      // 돌아갈 곳이 다른 사이트 (YouTube Music에서 넘어온 경우)
  // YouTube Music 화면에서 받지 못할 때만: 같은 곡을 m.youtube.com에서 받고 돌아옴
  const ytHandOff = async j => {
    await GM.setValue('ytAsk', JSON.stringify({ at: Date.now(), vid: j.vid, name: j.name, dur: j.dur, tags: j.tags, art: j.art, back: ytSave.back }));
    await remove(j);
    sessionStorage.removeItem('krSave');
    location.replace(`https://m.youtube.com/watch?v=${j.vid}&t=0`);
  };
  const ytOpen = async (j, back) => {
    if (!ROOT.dataset.krPage && !ytSave) throw new Error('YT Page 스크립트가 동작하지 않음 → 설치·켜짐 확인');
    j.state = 'run'; j.err = '';
    await save(j);
    const h = j.audioOnly ? 144 : j.h || 1080;
    sessionStorage.setItem('krSave', JSON.stringify({ id: j.id, vid: j.vid, q: h, audio: !!j.audioOnly, bytes: j.bytes || 0, dur: j.dur || 0, at: ytSave ? ytSave.at : +ROOT.dataset.krT || 0, back: back || (ytSave ? ytSave.back : location.href), list: j.batch || '' }));
    // 처음부터 그 화질로 시작하게 (평소 화질은 돌아갔을 때 yt-main이 다시 맞춤)
    try { localStorage.setItem('yt-player-quality', JSON.stringify({ data: JSON.stringify({ quality: h, previousQuality: h }), expiration: Date.now() + 864e5, creation: Date.now() })); } catch (e) {}
    const list = YTM && new URLSearchParams(location.search).get('list');   // 음악: 듣던 재생목록을 그대로 (돌아왔을 때 다음 곡이 이어지게)
    location.replace(`${location.origin}/watch?v=${j.vid}${list ? '&list=' + encodeURIComponent(list) : ''}&t=0`);   // t=0: 보던 자리가 아니라 처음부터. replace: 뒤로 가기에 같은 영상이 두 번 남지 않게
  };
  // YouTube Music에서 넘어온 곡이면 바로 받기 시작
  const ytAsked = async () => {
    if (!YT || ytSave || YTM) return;
    const a = await gmJson('ytAsk', {});
    if (!a.vid || a.vid !== new URLSearchParams(location.search).get('v')) return;
    gmSetV('ytAsk', '');
    if (Date.now() - a.at < 3 * 60000) await ytOpen(Object.assign(ytJob({ u: 'yt:' + a.vid, vid: a.vid, name: a.name, dur: a.dur }, null), { src: 'yt:' + a.vid + '#audio', audioOnly: true, tags: a.tags, art: a.art }), a.back);
  };
  // ----- 음악: 곡 정보와 표지 -----
  // 곡 정보 = 음반사가 올린 곡의 설명(곡 · 가수 / 앨범 / 연도) → 설명란의 '음악' 칸 → 영상 제목 '가수 - 제목' → 채널 이름 순
  const songTags = (i, name) => {
    const m = /(?:^|\n)([^\n·]+) · ([^\n]+)\n+([^\n]+)\n+(?:℗\s*(\d{4}))?/.exec(i.desc || '');
    if (m) return { title: m[1].trim(), artist: m[2].split(' · ').map(x => x.trim()).join(', '), album: m[3].trim(), year: m[4] || (/Released on\s*:\s*(\d{4})/.exec(i.desc) || [])[1] || '' };
    if (i.song && i.song.title) return { title: i.song.title, artist: i.song.artist || '', album: i.song.album || '' };
    const who = (i.author || '').replace(/\s+-\s+Topic$|VEVO$/, '').trim();
    if (!i.music) return { title: name, artist: who };
    const t = name.replace(/\s*[[(【（][^\])】）]*(official|m\/?v|music video|lyrics?|audio|visuali[sz]er|가사|뮤직비디오)[^\])】）]*[\])】）]/gi, '').replace(/\s+(official\s+)?(m\/?v|music video|lyric video|audio)\s*$/i, '').trim() || name;
    const d = /^(.{1,80}?)\s+[-–—]\s+(.+)$/.exec(t);
    return d ? { title: d[2], artist: d[1] } : { title: t, artist: who };
  };
  // 표지: 앨범 그림이 있으면 그것, 없으면 영상 그림의 가운데를 정사각형으로 (음반사 곡은 가운데가 앨범 그림)
  const ytCover = async j => {
    const T = n => `https://i.ytimg.com/vi/${j.vid}/${n}.jpg`;
    for (const u of [(j.art || '').replace(/=w\d+-h\d+[^/]*$/, '=w600-h600-l90-rj'), T('maxresdefault'), T('sddefault'), T('hqdefault')].filter(x => /^https:/.test(x))) {
      try {
        const im = await createImageBitmap(new Blob([(await getBin({}, u)).buf]));
        if (im.width < 200) continue;
        const h = im.width / im.height > 1.3 && im.width / im.height < 1.4 ? im.width * 9 / 16 : im.height, s = Math.min(im.width, h), n = Math.min(720, Math.round(s));   // 4:3 그림은 위아래가 검은 띠
        const c = document.createElement('canvas'); c.width = c.height = n;
        c.getContext('2d').drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, n, n);
        const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
        if (b) return new Uint8Array(await b.arrayBuffer());
      } catch (e) {}
    }
    return null;
  };
  const songMeta = async j => {
    const t = j.tags, o = { title: t.title || j.name }, pic = await ytCover(j);
    if (t.artist) { o.artist = t.artist; o.albumArtist = t.artist; }
    if (t.album) o.album = t.album;
    if (t.year) o.raw = { '©day': t.year };
    if (pic) o.images = [{ data: pic, mimeType: 'image/jpeg', kind: 'coverFront' }];
    j.hasCover = !!pic;
    return o;
  };
  // 끝: 페이지를 옮기지 않고 받기 화면만 걷어 냄 → 보던 영상 화면 그대로 (Safari가 저장 중이어도 끊기지 않음)
  const ytEnd = stay => {
    if (!ytSave) return;
    const back = ytSave.back, box = document.getElementById('kw-yt');
    sessionStorage.removeItem('krSave'); sessionStorage.removeItem(SAVING);
    if (away(back) || (ytSave.list && !stay)) return location.replace(back);
    ytSave = null;
    if (box) box.remove();
    document.dispatchEvent(new Event('kr-save-end'));
    if (new URL(back).pathname.startsWith('/shorts/')) {   // 보던 Shorts로: YouTube가 링크 클릭을 받아 새로고침 없이 옮겨 줌
      const a = mk('a', 'display:none'); a.href = back; document.body.append(a); a.click(); a.remove();
    } else try { history.replaceState(history.state, '', back); } catch (e) {}
    afterDone();
  };
  const runYt = async j => {
    const t0 = Date.now();
    j.kind = 'yt'; delete j.phase;
    let c;
    for (;;) {
      if (j.state !== 'run') { ytCmd('stop'); return; }
      c = ytCap();
      if (c.id !== j.id) { if (frame && Date.now() - t0 > (frame.hop ? 6000 : 25000)) { frame.dead = frame.hop ? 'hop' : true; throw new Error('작은 창이 열리지 않음'); } if (!frame && Date.now() - t0 > 8000) throw new Error('YT Page 스크립트가 없거나 예전 버전 → 두 파일(yt-page, web-save)을 모두 새 버전으로'); }
      else {
        j.bytes = c.bytes || j.bytes; j.prog = c.p;
        if (c.st === 'err') {
          if (YTM && !j.batch && !/멈춤|DRM|저장 공간|실시간/.test(c.msg)) { await ytHandOff(j); await sleep(20000); }
          throw new Error(c.msg);
        }
        if (c.st === 'url') return ytByUrl(j, c);
        if (c.st === 'done') break;
      }
      await sleep(400);
    }
    j.dur = c.dur; j.h = c.q || j.h; j.keys = [c.v, c.a].filter(Boolean);
    if (j.batch && c.info && c.info.vid === j.vid) { const t = songTags(c.info, c.info.title || j.name); j.tags = t.album ? t : { title: j.tags.title || t.title, artist: j.tags.artist || t.artist, album: j.tags.album }; }   // 앨범·연도까지
    await finishHls(j);
  };
  // 받은 조각 → 합치기에 넘길 목록 (영상 먼저, 소리는 따로 온 소리로). 겹치는 조각은 하나만
  const ytMap = async j => {
    const by = new Map();
    j.segs = []; j.maps = [];
    for (const [t, kind] of (j.audioOnly ? ['a'] : ['v', 'a']).entries()) {
      const ps = await DB.ytParts(j.id, kind, j.keys[t]);
      let end = -1;
      for (const [a, b, blob] of ps) {
        if (a < 0) { by.set(-1 - t, blob); continue; }
        if (a < end - 50) continue;
        end = b;
        by.set(j.segs.length, blob);
        j.segs.push({ t, m: t, d: (b - a) / 1000 });
      }
      if (!by.has(-1 - t) || end < 0) throw new Error('받은 조각을 찾을 수 없음');
      j.maps.push({ u: '' });
    }
    return by;
  };
  // 주소로 재생하는 기기: 그 주소를 일반 영상과 같은 방법으로 받음
  const ytByUrl = async (j, c) => {
    if (!/m3u8|\/hls_/i.test(c.u)) { Object.assign(j, { kind: 'file', url: c.u, bytes: 0, done: 0 }); return runFile(j); }
    const p = await readList(c.u), v = p.master ? (j.audioOnly && p.variants.find(x => x.audioUrl)) || pickBy(p.variants, j.h || 1080) : null;
    const n = await newJob(v && j.audioOnly && v.audioUrl ? { u: v.audioUrl, t: 'hls' } : { u: c.u, t: 'hls' }, v && !(j.audioOnly && v.audioUrl) ? v : undefined);
    Object.assign(j, { kind: 'hls', ver: 2, url: n.url, segs: n.segs, maps: n.maps, dur: n.dur, vh: n.vh, h: n.vh || j.h, bw: n.bw, total: n.total, done: 0, bytes: 0 });
    await save(j);
    return runHls(j);
  };
  // ⬇ (yt-main): 지금 보는 영상의 화질 고르기. 받다 만 것이 있으면 이어받기
  const ytPick = async () => {
    ROOT.dataset.krInfo = ''; ROOT.dataset.krCmd = 'info'; document.dispatchEvent(new Event('kr-cmd'));
    let i = {}; try { i = JSON.parse(ROOT.dataset.krInfo) || {}; } catch (e) {}
    const vid = (location.pathname.match(/^\/shorts\/([\w-]{11})/) || [])[1] || (YTM && i.vid) || new URLSearchParams(location.search).get('v') || i.vid;
    if (!vid) return toast('영상을 연 뒤 누르세요');
    if (!ROOT.dataset.krPage) return toast('YT Page 스크립트가 동작하지 않음 → 설치·켜짐 확인');
    if (i.vid && i.vid !== vid) return toast('영상이 바뀌는 중 → 잠시 뒤 다시 누르세요');
    if (i.live) return toast('실시간 방송은 받을 수 없음 (끝난 뒤 가능)');
    if (!hasConv()) return toast('변환기를 불러오지 못함 → 페이지를 새로고침');
    const name = i.title || document.title.replace(/\s*-\s*YouTube\s*$/, ''), dur = i.dur || Math.round(+ROOT.dataset.krD || mainDuration()), by = i.by || {};
    let hs = Object.keys(by).map(Number).filter(h => h >= 144 && h <= 1080).sort((a, b) => b - a);
    // 크기가 적혀 있지 않은 영상: 플레이어가 알려 준 화질 목록으로
    const LV = { hd1080: 1080, hd720: 720, large: 480, medium: 360, small: 240, tiny: 144 };
    if (!hs.length) hs = (ROOT.dataset.krQList || '').split(',').map(q => LV[q]).filter(Boolean).sort((a, b) => b - a);
    if (!hs.length) hs = [1080, 720, 480, 360];
    const c = { t: 'yt', u: 'yt:' + vid, vid, name, dur, snd: i.snd || 0, music: !!i.music, tags: songTags(i, name), art: (i.song && i.song.art) || '' }, bw = n => (n && dur ? (n + (i.snd || 0)) * 8 / dur : 0);
    const p = { yt: true, master: true, dur, variants: YTM ? [] : hs.filter(h => h >= 360 || hs.length < 3).map(h => ({ u: '', h, bw: bw(by[h]) })) };
    const js = (await DB.jobs().catch(() => [])).filter(j => j.kind === 'yt' && j.vid === vid && !j.batch), old = js.filter(j => j.state !== 'done').pop(), got = js.filter(j => j.state === 'done').pop();
    qualitySheet(c, p, false);
    if (got) {                                             // 방금 받은 것: 파일이 안 보이면 저장할 곳을 직접 고름
      prepare(got).catch(() => {});
      const b = btn(`📁 받아 둔 ${got.audioOnly ? '음악' : (got.h || 1080) + 'p'} 다시 저장 (저장할 곳 고르기)`, () => { document.getElementById('kw-savepick').remove(); share(got); });
      b.style.cssText += 'width:100%;padding:13px;font-size:15px;text-align:left;margin-top:10px;';
      document.querySelector('#kw-savepick > div').append(b);
    }
    if (YTM && multiOn()) document.querySelector('#kw-savepick > div').append(Object.assign(wideBtn('🎶 여러 곡 고르기', () => { document.getElementById('kw-savepick').remove(); pickSongs(true).catch(e => toast('곡 목록을 읽지 못함: ' + e.message)); }), { style: BTN + WIDE + 'text-align:left;margin-top:10px' }));
    if (old) {
      const b = btn(`▶ 받던 것 이어받기 · ${old.audioOnly ? '음악' : (old.h || 1080) + 'p'} · ${Math.floor(progress(old) * 100)}%`, () => { document.getElementById('kw-savepick').remove(); start(old); }, '#30d158');
      b.style.cssText += 'width:100%;padding:13px;font-size:16px;text-align:left;margin-top:10px;';
      const sheet = document.querySelector('#kw-savepick > div'); sheet.insertBefore(b, sheet.lastChild);
    }
  };
  // 이름표(rules/youtube.json)를 하루 한 번 받아 둠 → yt-page·yt-main이 다음에 페이지를 열 때 씀. 글자 자료일 뿐 프로그램은 받지 않음
  const RULES_URL = 'https://raw.githubusercontent.com/theXresearch/safari-userscripts/main/rules/youtube.json';
  const freshRules = async () => {
    try {
      if (Date.now() - (+localStorage.getItem('krRulesAt') || 0) < 864e5) return;
      localStorage.setItem('krRulesAt', Date.now());
      const t = await getText(RULES_URL), r = JSON.parse(t);
      if (r && r.v > 0 && t.length < 20000) localStorage.setItem('krRules', t);
    } catch (e) {}
  };
  if (YT) setTimeout(freshRules, 5000);
  if (YT) document.addEventListener('kr-save', () => ytPick().catch(e => toast('받을 수 없음: ' + e.message)));
  // 받기 전용 화면: 진행 상황만 크게. 영상은 위쪽에서 소리 없이 빠르게 넘어감
  const ytScreen = () => {
    const $ = (css, ...k) => mk('div', css, ...k);
    const name = $('font:700 17px/1.4 -apple-system,sans-serif;word-break:break-all'), info = $('margin-top:10px;font:600 15px/1.5 -apple-system,sans-serif'),
      fill = $('height:100%;width:0;background:#0a84ff;transition:width .4s'), bar = $('height:8px;border-radius:4px;background:#444;margin-top:12px;overflow:hidden', fill),
      note = $('color:#aaa;font-size:13px;line-height:1.5;margin-top:10px'), acts = $('display:flex;flex-direction:column;gap:8px;margin-top:16px');
    const box = $('position:fixed;left:0;right:0;top:38vh;bottom:0;z-index:2147483646;overflow:auto;background:#1c1c1e;color:#fff;border-radius:16px 16px 0 0;padding:18px 16px calc(150px + env(safe-area-inset-bottom));font:14px -apple-system,sans-serif;text-align:left',
      $('color:#30d158;font:700 13px -apple-system,sans-serif;margin-bottom:6px', `⬇ YouTube ${ytSave.audio ? '음악' : '영상'} 받기`), name, info, bar, note, acts);
    box.id = 'kw-yt';
    let shape = '', t0 = 0, p0 = 0, leaving = false, nth = '';
    if (ytSave.list) DB.jobs().then(js => { const L = js.find(x => x.id === ytSave.list); if (L) nth = `${L.songs.filter(x => x.st === 'done').length + 1}/${L.songs.length}`; }).catch(() => {});
    const big = (t, fn, bg) => { const b = btn(t, fn, bg); b.style.cssText += 'width:100%;padding:13px;font-size:16px;'; return b; };
    const paint = async () => {
      if (!document.body || !ytSave) return;
      if (!box.isConnected) document.body.append(box);
      const j = (running.get(ytSave.id) || {}).j || (await DB.jobs().catch(() => [])).find(x => x.id === ytSave.id), c = ytCap();
      const st = !j ? 'gone' : j.state === 'run' ? (j.phase ? 'merge' : c.tap ? 'tap' : 'run') : j.state;
      const pr = !j || j.state === 'done' ? 1 : progress(j);
      if (j) name.textContent = (ytSave.list && nth ? `[${nth}] ` : '') + j.name;
      if (st === 'run' && pr > 0 && (!t0 || pr < p0)) { t0 = Date.now(); p0 = pr; }
      const spent = (Date.now() - t0) / 1000, left = t0 && spent > 4 && pr > p0 ? (1 - pr) * spent / (pr - p0) : 0, q = j && (j.audioOnly ? '음악' : (j.h || 1080) + 'p');
      info.textContent = { gone: '저장을 마쳤습니다', done: j && `✓ 다 받았습니다 · ${q} · ${MB(j.bytes)} · ${fmtT(j.dur)}`, error: j && '⚠ ' + j.err, pause: '멈춤', queue: '준비 중…',
        merge: j && `MP4 한 개로 합치고 검사하는 중 ${Math.floor(pr * 100)}%`, tap: 'iPhone이 자동 시작을 막았습니다 → 아래 버튼을 누르세요',
        run: j && (c.ad ? '광고가 끝나기를 기다리는 중…' : pr ? `${q} · ${Math.floor(pr * 100)}% · ${MB(j.bytes)}${left ? ` · 남은 시간 약 ${fmtT(left)}` : ''}` : 'YouTube를 여는 중…') }[st] || '';
      fill.style.width = pr * 100 + '%'; fill.style.background = /done|gone/.test(st) ? '#30d158' : st === 'error' ? '#ff9f0a' : '#0a84ff';
      const files = j && !j.byHand && (j.audioOnly || SS.saveTo === 'files');
      note.textContent = { run: '이 화면을 켜 두세요. 중간에 닫혀도 이어받습니다.', merge: '거의 다 됐습니다. 화면을 켜 두세요.',
        done: files ? '✓ 저장했습니다 — 파일 앱의 Downloads 폴더. (Safari가 물으면 Download)' : '', error: '받아 둔 만큼은 남아 있어, 다시 시도하면 이어받습니다.' }[st] || '';
      if (st === 'done' && !files) prepare(j).catch(() => {});       // 누르는 즉시 공유 화면이 열리게
      // 저장까지 끝났으면 저절로 보던 화면으로 (다른 사이트로 돌아가는 경우만 저장이 끊기지 않게 직접 누름)
      if ((st === 'gone' || (st === 'done' && files && j.savedAt)) && !leaving && !away(ytSave.back)) { leaving = true; setTimeout(ytEnd, 3000); }
      const key = st + !!files;
      if (shape === key) return;
      shape = key;
      acts.replaceChildren(...[
        st === 'tap' ? big('▶ 받기 시작', () => ytCmd('play'), '#0a84ff') : null,
        st === 'done' && !files ? big(j.byHand ? '📁 저장하기' : '📷 사진 앱에 저장', async () => { if (await share(j)) ytEnd(); }, '#0a84ff') : null,
        st === 'error' || st === 'pause' ? big('다시 시도 (이어받기)', async () => { await ytOpen(j); }, '#0a84ff') : null,
        !ytSave.list && (st === 'run' || st === 'tap' || st === 'error' || st === 'pause') ? big('취소하고 지우기', async () => { ytCmd('stop'); await remove(j); ytEnd(); }, '#5a1f1f') : null,
        big('◀ YouTube로 돌아가기', async () => { if (j && j.state === 'run') { j.state = 'pause'; ytCmd('stop'); await save(j); } ytEnd(); })].filter(Boolean));
    };
    const loop = () => paint().catch(() => {}).then(() => { if (ytSave) setTimeout(loop, 400); });
    loop();
  };

  // ================= 6-6. YouTube Music: 여러 곡 한꺼번에 받기 =================
  // 목록 화면의 [⬇ 여러 곡 받기] → 곡 고르기 (재생목록·앨범은 모두 골라져 있음) → 한 곡씩 차례로 받음 → 한 파일(zip)로 저장, 누르면 곡이 든 폴더가 됨
  // YouTube가 바뀌어도 되도록 단계마다 다른 길을 둠:
  //   · 곡 읽기: 화면의 링크 주소(watch?v=…)만 봄. 화면 부품 이름은 쓰지 않음 → 링크가 없어지면 부품이 쥔 자료에서 읽음 (yt-page 'songs')
  //   · 받기: 목록 화면을 둔 채 작은 창(iframe)에서 한 곡씩 — 화면이 바뀌지 않아 iPhone이 화면을 끄지 않음 → 창이 막히면 한 곡씩 화면을 옮겨 가며 받음
  //   · 한 곡이 안 되면 건너뛰고 끝에 한 번 더. 받은 곡은 폰에 남아 있어 언제든 이어받음
  // 끄기: ⚙ '여러 곡 한꺼번에 받기' (localStorage krSet.multi). 끄면 이 부분은 아무 일도 하지 않음
  const multiOn = () => { try { return JSON.parse(localStorage.getItem('krSet')).multi !== false; } catch (e) { return true; } };
  const MAX_SONGS = 300, BYPAGE = 'kwByPage';      // BYPAGE: 작은 창이 듣지 않는 기기로 기억 (3일)
  let going = null, listView = null, lastSongs = { key: '', n: 0 };
  const note = o => { const t = JSON.stringify(o); if (ROOT.dataset.kwSongs !== t) ROOT.dataset.kwSongs = t; };      // ⚙ 작동 상태
  const sec = t => (t || '').split(':').reduce((a, x) => a * 60 + +x, 0);

  // ----- 곡 읽기 -----
  const vidOf = h => (/[?&]v=([\w-]{11})(?![\w-])/.exec(h) || /\/(?:watch|song|track)\/([\w-]{11})(?![\w-])/.exec(h) || [])[1];
  const listOf = h => (/[?&]list=([\w-]+)/.exec(h) || [])[1] || '';
  const songLinks = () => {
    const out = `${RULES.musicPage}, ${RULES.musicBar}`;                    // 재생 화면·아래 작은 재생기 안의 링크는 목록이 아님
    return [...document.querySelectorAll('a[href*="v="], a[href*="/watch/"], a[href*="/song/"], a[href*="/track/"]')].filter(a => vidOf(a.href) && a.getClientRects().length && !a.closest(out));
  };
  const pageCmd = (c, arg) => { ROOT.dataset.krArg = arg || ''; ROOT.dataset.krCmd = c; document.dispatchEvent(new Event('kr-cmd')); };
  const fromData = where => { ROOT.dataset.krSongs = ''; pageCmd('songs', where); try { return JSON.parse(ROOT.dataset.krSongs) || []; } catch (e) { return []; } };
  const shownText = e => (e && e.getClientRects().length ? e.textContent.trim().replace(/\s+/g, ' ') : '');
  // → { name, main: 한 재생목록인지, songs: [{ vid, title, artist, dur(초), g: 묶음 이름 }] }
  const readSongs = player => {
    const links = songLinks(), here = listOf(location.href), ids = new Map();
    links.forEach(a => { const v = vidOf(a.href); if (!ids.has(v)) ids.set(v, { as: [], list: listOf(a.href) }); ids.get(v).as.push(a); });
    // 이 화면의 재생목록: 주소에 적힌 것, 없으면 곡 대부분이 함께 가리키는 것 (앨범 화면)
    const by = {}; ids.forEach(x => { if (x.list) by[x.list] = (by[x.list] || 0) + 1; });
    const top = Object.keys(by).sort((a, b) => by[b] - by[a])[0], main = by[here] ? here : top && by[top] > 2 && by[top] >= ids.size * 0.6 ? top : '';
    if (player && !main) {                                                  // 재생 화면에서 연 경우: 지금 재생 대기열
      const q = fromData('queue');
      if (q.length > 1) return { name: '재생 대기열', main: !!here && !/^RD(?!CLAK)/.test(here), how: '대기열', songs: q.map(s => Object.assign(s, { dur: sec(s.dur), g: s.g ? '이어지는 추천곡' : '재생 대기열' })) };
    }
    // 한 곡의 칸 = 그 곡의 링크만 들어 있는 가장 큰 상자
    const own = new Map();
    links.forEach(a => { const v = vidOf(a.href); for (let e = a; e && e !== document.body; e = e.parentElement) { const o = own.get(e); if (o === undefined) own.set(e, v); else if (o !== v) own.set(e, ''); } });
    const heads = [...document.querySelectorAll('h1, h2, h3, [role="heading"]')].filter(h => shownText(h) && !h.closest(RULES.musicPage)), title = new Map();
    const headOf = box => {                                                 // 묶음 이름 = 그 상자 바로 앞에 있는 제목 글
      if (!title.has(box)) title.set(box, shownText(heads.filter(h => h.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).pop()));
      return title.get(box);
    };
    const songs = [];
    ids.forEach((x, vid) => {
      if (main && x.list !== main) return;
      let row = x.as[0]; while (row.parentElement && own.get(row.parentElement) === vid) row = row.parentElement;
      const bits = (row.innerText || '').split(/\n|\s•\s|•/).map(t => t.trim()).filter(Boolean), dur = bits.find(t => /^\d{1,2}(:\d\d){1,2}$/.test(t)) || '';
      const name = x.as.map(a => a.textContent.trim()).find(Boolean) || bits.find(t => t !== dur && !/^\d+$/.test(t)) || x.as[0].title || x.as[0].getAttribute('aria-label') || '';
      const who = [...row.querySelectorAll(RULES.musicArtist)].map(a => a.textContent.trim()).filter(Boolean).join(', ') ||
        bits.find(t => t !== name && t !== dur && !/^\d+$|^E$|조회수|재생$|좋아요|\bviews?\b|\bplays?\b|^(노래|동영상|song|video)$/i.test(t)) || '';
      songs.push({ vid, title: name.replace(/\s+/g, ' ') || vid, artist: who, dur: sec(dur), g: main ? '' : headOf(row.parentElement) });
    });
    if (songs.length < 2) {                                                 // 링크에서 읽지 못함 → 부품이 쥔 자료에서
      const d = fromData('page').map(s => Object.assign(s, { dur: sec(s.dur), g: '' }));
      if (d.length > songs.length) return { name: shownText(heads[0]) || '여러 곡', main: !!here, how: '자료에서 읽음', songs: d };
    }
    const h1 = heads.find(h => h.localName === 'h1');
    return { name: (main && (shownText(h1) || document.title.replace(/\s*[|–-]\s*YouTube Music\s*$/, ''))) || 'YouTube Music', main: !!main, album: /^OLAK/.test(main), how: '', songs };
  };
  // 긴 재생목록은 아래로 내려야 다음 곡들이 나타남 → 끝까지 내려 모두 읽고 제자리로
  const readAll = async (r, alive, more) => {
    const y = window.scrollY, dy = document.scrollingElement;
    for (let still = 0, n = r.songs.length; still < 3 && alive() && n < MAX_SONGS;) {
      window.scrollTo(0, dy.scrollHeight); await sleep(700);
      const x = readSongs(); if (x.songs.length > n) { n = x.songs.length; still = 0; if (alive()) more(x.songs); } else still++;
    }
    window.scrollTo(0, y);
  };
  const gotIds = async () => new Set(await gmJson('ytGot', []));
  const gotSong = async vids => { const s = await gotIds(); vids.forEach(v => { s.delete(v); s.add(v); }); gmSetV('ytGot', JSON.stringify([...s].slice(-3000))); };

  // ----- 곡 고르기 창 -----
  const WIDE = 'width:100%;padding:13px;font-size:16px;';
  const wideBtn = (t, fn, bg) => { const b = btn(t, fn, bg); b.style.cssText += WIDE; return b; };
  const pickSongs = async player => {
    const r = readSongs(player);
    if (r.songs.length < 1) return toast('이 화면에서 곡을 찾지 못함 → 재생목록이나 앨범을 연 뒤 누르세요');
    const got = await gotIds(), chosen = new Set(), seen = new Set(), marks = new Map(), groups = new Map();
    let reading = false;
    const sum = mk('div', 'color:#aaa;font-size:13px;margin-top:2px'), box = mk('div', 'flex:1;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;margin:8px -16px 0;padding:0 16px');
    const goBtn = wideBtn('', async () => {
      const songs = all.filter(s => chosen.has(s.vid)); if (!songs.length) return;
      wake(true);                                                          // 누른 순간에 부탁해야 iPhone이 화면을 켜 둠
      const secs = songs.reduce((a, s) => a + (s.dur || 240), 0);
      if (!(await roomFor(secs * 16500 * 2))) return;
      wrap.remove();
      const day = new Date(), name = cleanName(r.main ? r.name : `YouTube Music ${day.getMonth() + 1}월 ${day.getDate()}일`) || 'YouTube Music';
      runList({ id: 'list' + Date.now().toString(36), kind: 'list', src: 'list', audioOnly: true, fmt: 'zip', name, page: location.href, created: Date.now(), state: 'run', bytes: 0, album: r.album ? r.name : '',
        songs: songs.map(s => ({ vid: s.vid, title: s.title, artist: s.artist, dur: s.dur, st: 'wait' })) });
    }, '#0a84ff');
    const all = [];
    const ring = on => `flex:none;width:24px;height:24px;border-radius:12px;box-sizing:border-box;text-align:center;font:700 15px/${on ? 24 : 20}px -apple-system,sans-serif;color:#fff;` + (on ? 'background:#0a84ff' : 'border:2px solid #666');
    const paint = () => {
      const n = chosen.size, pick = all.filter(s => chosen.has(s.vid)), secs = pick.reduce((a, s) => a + (s.dur || 240), 0);
      marks.forEach((m, v) => { const on = chosen.has(v); m.style.cssText = ring(on); m.textContent = on ? '✓' : ''; });
      groups.forEach(g => { const on = g.songs.every(s => chosen.has(s.vid)); g.b.textContent = on ? '모두 해제' : '모두 선택'; });
      sum.textContent = `${all.length}곡${reading ? ' (더 읽는 중…)' : ''}${n ? ` · 약 ${MB(secs * 16500)}` : ''}`;
      goBtn.textContent = n ? `⬇ ${n}곡 받기` : '받을 곡을 고르세요'; goBtn.disabled = !n; goBtn.style.opacity = n ? 1 : 0.5;
    };
    const add = songs => {
      songs.filter(s => !seen.has(s.vid)).slice(0, MAX_SONGS - all.length).forEach(s => {
        seen.add(s.vid); all.push(s);
        if (!groups.has(s.g)) {
          const g = { songs: [], b: null }; groups.set(s.g, g);
          g.b = btn('', () => { const on = g.songs.every(x => chosen.has(x.vid)); g.songs.forEach(x => (on ? chosen.delete(x.vid) : chosen.add(x.vid))); paint(); });
          g.el = mk('div', '', mk('div', 'position:sticky;top:0;background:#1c1c1e;display:flex;align-items:center;gap:8px;padding:8px 0', mk('div', 'flex:1;font:700 15px -apple-system,sans-serif', s.g || '곡 목록'), g.b));
          box.append(g.el);
        }
        const g = groups.get(s.g), m = mk('div', ''), have = got.has(s.vid); g.songs.push(s); marks.set(s.vid, m);
        if (r.main && !have) chosen.add(s.vid);                            // 재생목록: 아직 받지 않은 곡은 처음부터 골라 둠
        const line = mk('div', 'display:flex;align-items:center;gap:12px;padding:9px 0;border-top:1px solid #333;cursor:pointer', m, mk('div', 'flex:1;min-width:0',
          mk('div', 'font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis', s.title),
          mk('div', 'color:#999;font-size:12px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis', [have ? '✓ 받은 곡' : '', s.artist, s.dur ? fmtT(s.dur) : ''].filter(Boolean).join(' · '))));
        line.dataset.vid = s.vid;
        line.addEventListener('click', () => { if (chosen.has(s.vid)) chosen.delete(s.vid); else chosen.add(s.vid); paint(); });
        g.el.append(line);
      });
      paint();
    };
    const wrap = mk('div', 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.5)', mk('div', 'position:absolute;left:0;right:0;bottom:0;height:82vh;display:flex;flex-direction:column;background:#1c1c1e;color:#fff;border-radius:16px 16px 0 0;' +
      'padding:16px 16px calc(14px + env(safe-area-inset-bottom));font:14px -apple-system,sans-serif;text-align:left;box-sizing:border-box',
      mk('div', 'display:flex;align-items:center;gap:8px', mk('div', 'flex:1;min-width:0;font:700 17px -apple-system,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis', r.main ? r.name : '받을 곡 고르기'), btn('닫기', () => wrap.remove())),
      sum, box, mk('div', 'padding-top:10px', goBtn)));
    wrap.id = 'kw-songs';
    wrap.addEventListener('click', e => { e.stopPropagation(); if (e.target === wrap) wrap.remove(); });
    document.body.append(wrap);
    add(r.songs);
    if (r.main && !player) { reading = true; paint(); await readAll(r, () => wrap.isConnected && !going, add); reading = false; paint(); }
  };

  // ----- 받기 -----
  const nextSong = L => L.songs.find(s => s.st === 'wait') || L.songs.find(s => s.st === 'err' && !s.no && s.tries < 2);
  const songJob = async (L, s) => {
    const old = s.job && (await DB.jobs().catch(() => [])).find(x => x.id === s.job && x.state !== 'done');
    if (old) return Object.assign(old, { state: 'pause', err: '' });
    const j = Object.assign(ytJob({ u: '', vid: s.vid, name: s.title, dur: s.dur }, null), { src: 'yt:' + s.vid + '#list', audioOnly: true, batch: L.id, tags: { title: s.title, artist: s.artist, album: L.album || '' } });
    s.job = j.id;
    return j;
  };
  const openFrame = j => {
    const S = JSON.stringify({ id: j.id, vid: j.vid, q: 144, audio: true, bytes: j.bytes || 0, dur: j.dur || 0, at: 0 });
    if (frame && !going.noHop && frame.uses++ < 12) try {                                  // 열려 있는 창에 다음 곡을 시킴 (가끔은 새로 열어 메모리를 비움)
      const d = frame.el.contentDocument;
      frame.id = j.id; frame.hop = true; d.documentElement.dataset.krNext = S; d.dispatchEvent(new Event('kr-cap-next', { bubbles: true })); return;
    } catch (e) {}
    closeFrame();
    const el = document.createElement('iframe');
    el.name = 'krSave:' + S;
    el.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:60vh;border:0;z-index:2147483640;pointer-events:none';     // 진행 화면 뒤에 놓임 (화면 밖에 두면 iPhone이 멈춤)
    el.src = `${location.origin}/watch?v=${j.vid}&t=0`;
    frame = { id: j.id, el, dead: false, uses: 1 };
    document.body.append(el);
  };
  const closeFrame = () => { if (frame) frame.el.remove(); frame = null; };
  // 한 곡이 끝난 뒤 정리: 받은 곡은 검사값(CRC)을 적어 두고, 안 된 곡은 이유를 남김
  const settle = async (L, s, j) => {
    if (j.state === 'done') {
      const b = await prepare(j); blobs.delete(j.id);
      s.size = b.size; s.crc = crc32(new Uint8Array(await b.arrayBuffer())); s.st = 'done'; s.err = ''; L.bad = 0;
    } else if (L.state !== 'run' || j.state === 'pause') s.tries--;         // 사용자가 멈춘 것
    else { s.st = 'err'; s.err = (j.err || '알 수 없는 오류').split(' [')[0]; s.no = /DRM|보호된|허락하지|실시간/.test(s.err); L.bad = (L.bad || 0) + (s.no ? 0 : 1); if (s.no || s.tries > 1) { s.no = true; await remove(j); } }
    L.bytes = L.songs.reduce((a, x) => a + (x.size || 0), 0);
    await save(L);
  };
  const toPage = (L, why) => { L.byPage = why; L.bad = 0; try { localStorage.setItem(BYPAGE, Date.now()); } catch (e) {} };
  const runList = async L => {
    if (going) return;
    try { if (Date.now() - localStorage.getItem(BYPAGE) < 3 * 864e5) L.byPage = true; } catch (e) {}
    going = L; L.state = 'run'; L.err = ''; L.bad = 0; L.t0 = Date.now(); L.n0 = L.songs.filter(s => s.st === 'done').length;
    wake(true); pageCmd('pause'); await save(L); showList(L);
    try { localStorage.setItem('yt-player-quality', JSON.stringify({ data: '{"quality":144,"previousQuality":144}', expiration: Date.now() + 864e5, creation: Date.now() })); } catch (e) {}
    try {
      for (let s; L.state === 'run' && (s = nextSong(L));) {
        s.tries = (s.tries || 0) + 1; L.now = s.vid;
        const j = await songJob(L, s); await save(L);
        if (L.byPage) { ytSave = null; return void await ytOpen(j, L.page); }      // 작은 창을 쓸 수 없는 경우: 화면을 옮겨 가며 받음
        openFrame(j); await start(j);
        const dead = frame && frame.dead; if (dead || j.state !== 'done') closeFrame();
        if (dead === 'hop') { s.tries--; L.noHop = true; continue; }           // 같은 창에서 다음 곡으로 넘어가지 않음 → 곡마다 새 창으로
        if (dead) { s.tries--; if ((L.dead = (L.dead || 0) + 1) > 1) toPage(L, '작은 창이 열리지 않음'); continue; }
        await settle(L, s, j);
        if (s.st === 'err' && !s.no && !L.songs.some(x => x.st === 'done')) { toPage(L, s.err); Object.assign(s, { st: 'wait', tries: 0 }); continue; }      // 작은 창에서 한 곡도 못 받음 → 한 곡 받기와 같은 방법으로
        if (L.bad >= 4) { L.state = 'pause'; L.err = 'YouTube가 잠시 막은 것 같음 → 몇 분 뒤 이어받기를 누르세요'; }
        await sleep(500);
      }
    } catch (e) { L.state = 'pause'; L.err = e.message || String(e); }
    closeFrame(); try { localStorage.removeItem('yt-player-quality'); } catch (e) {}
    await endList(L);
    going = null; wake(false); refresh();
  };
  const endList = async L => {
    if (L.state === 'run') {
      const n = L.songs.filter(s => s.st === 'done').length;
      L.state = n ? 'done' : 'pause'; if (n) addHistory(L); else L.err = L.err || '받은 곡이 없음';
    }
    await save(L); if (L.state === 'done') afterDone();
  };
  // 화면을 옮겨 가며 받는 경우: 한 곡이 끝날 때마다 (start의 끝에서 부름)
  const pageNext = async j => {
    const L = (await DB.jobs().catch(() => [])).find(x => x.id === ytSave.list), s = L && L.songs.find(x => x.job === j.id);
    if (!s) return ytEnd();
    if (j.state === 'pause') L.state = 'pause';
    await settle(L, s, j);
    if (L.bad >= 4) { L.state = 'pause'; L.err = 'YouTube가 잠시 막은 것 같음 → 몇 분 뒤 이어받기를 누르세요'; }
    const n = L.state === 'run' && nextSong(L);
    if (n) { n.tries = (n.tries || 0) + 1; const k = await songJob(L, n); await save(L); return ytOpen(k); }
    await endList(L); showList(L); ytEnd(true);
  };
  const stopList = async L => { L.state = 'pause'; ytCmd('stop'); for (const r of running.values()) if (r.j.batch === L.id) r.j.state = 'pause'; await save(L); };

  // ----- 한 파일(zip)로: 곡은 이미 압축된 소리라 그대로 이어 붙이고 이름표만 씀. 파일을 메모리에 올리지 않아 수백 곡도 됨 -----
  let crcT = null;
  const crc32 = u => {
    if (!crcT) crcT = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
    let c = -1; for (let i = 0; i < u.length; i++) c = crcT[(c ^ u[i]) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
  const songFiles = async L => {
    const used = new Set(), out = [];
    for (const s of L.songs.filter(x => x.st === 'done')) {
      const base = cleanName(s.title) || s.vid; let n = base; for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base} (${i})`;
      used.add(n.toLowerCase());
      const ps = await DB.parts(s.job + ':o'); if (ps.length) out.push({ s, name: n + '.m4a', blob: new Blob(ps, { type: 'audio/mp4' }) });
    }
    return out;
  };
  const zipOf = async L => {
    const le = (...f) => { const b = new Uint8Array(f.reduce((a, [n]) => a + n, 0)); let o = 0; f.forEach(([n, v]) => { for (let i = 0; i < n; i++) b[o++] = Math.floor(v / 2 ** (8 * i)) & 255; }); return b; };
    const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), day = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const body = [], dir = []; let at = 0, dirLen = 0;
    for (const { s, name, blob } of await songFiles(L)) {
      const nm = new TextEncoder().encode(name), mid = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, day], [4, s.crc], [4, blob.size], [4, blob.size], [2, nm.length], [2, 0]];   // 0x800 = 이름이 UTF-8 (한글)
      const h = le([4, 0x04034b50], ...mid), c = le([4, 0x02014b50], [2, 20], ...mid, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]);
      body.push(h, nm, blob); dir.push(c, nm); at += h.length + nm.length + blob.size; dirLen += c.length + nm.length;
    }
    return new Blob([...body, ...dir, le([4, 0x06054b50], [2, 0], [2, 0], [2, dir.length / 2], [2, dir.length / 2], [4, dirLen], [4, at], [2, 0])], { type: 'application/zip' });
  };

  // ----- 진행 화면 -----
  const showList = L => {
    if (listView) listView.close();
    const $ = (css, ...k) => mk('div', css, ...k);
    const big = $('font:700 34px -apple-system,sans-serif;margin-top:14px'), fill = $('height:100%;width:0;background:#0a84ff;transition:width .4s'), now = $('margin-top:12px;font:600 15px/1.4 -apple-system,sans-serif'),
      tip = $('color:#aaa;font-size:13px;line-height:1.55;margin-top:8px'), acts = $('display:flex;flex-direction:column;gap:8px;margin-top:16px'), lines = $('margin-top:18px');
    const box = $('position:fixed;inset:0;z-index:2147483645;overflow:auto;overscroll-behavior:contain;background:#1c1c1e;color:#fff;padding:calc(18px + env(safe-area-inset-top)) 16px calc(40px + env(safe-area-inset-bottom));font:14px -apple-system,sans-serif;text-align:left;box-sizing:border-box',
      $('color:#30d158;font:700 13px -apple-system,sans-serif', '⬇ 여러 곡 받기'), $('margin-top:4px;font:700 17px/1.4 -apple-system,sans-serif;word-break:break-all', L.name), big, $('height:8px;border-radius:4px;background:#444;margin-top:8px;overflow:hidden', fill), now, tip, acts, lines);
    box.id = 'kw-list'; box.addEventListener('click', e => e.stopPropagation());
    const row = new Map(L.songs.map(s => { const i = $('flex:none;width:20px;text-align:center'), t = $('flex:1;min-width:0;color:#ccc'); lines.append($('display:flex;gap:8px;padding:6px 0;border-top:1px solid #2c2c2e;font-size:13px', i, t)); return [s, [i, t]]; }));
    let open = true, shape = '', files = null;
    const close = () => { open = false; box.remove(); if (listView === view) listView = null; };
    const leave = async () => {
      close();
      if (L.state === 'done' && L.savedAt) { L.savedAt = Date.now(); await save(L); }     // 이제부터 10분 뒤 임시 파일을 지움
      if (L.byPage && L.state === 'done') location.replace(L.page);
    };
    const each = async () => { try { await navigator.share({ files }); L.savedAt = L.savedAt || Date.now(); L.saver = 2; await save(L); gotSong(L.songs.filter(s => s.st === 'done').map(s => s.vid)); } catch (e) { if (e.name !== 'AbortError') toast('저장 실패: ' + e.message); } };
    const byHand = () => L.byHand || !SS.autoSave;                          // 지난번 자동 저장이 되지 않았음 → 직접 누름
    const paint = () => {
      const N = L.songs.length, ok = L.songs.filter(s => s.st === 'done').length, bad = L.songs.filter(s => s.st === 'err'), s = L.songs.find(x => x.vid === L.now), r = s && running.get(s.job), c = r ? ytCap() : {}, p = r ? (r.j.phase ? 0.95 : 0.9 * (r.j.prog || 0)) : 0;
      const st = L.state === 'run' ? (c.tap ? 'tap' : 'run') : L.state, did = ok - L.n0 + p, spent = (Date.now() - L.t0) / 1000, left = L.state === 'run' && did >= 1 ? spent / did * (N - ok - p) : 0;
      big.textContent = st === 'done' ? `✓ ${ok}곡` : `${ok} / ${N}곡`;
      fill.style.width = (st === 'done' ? 100 : (ok + p) / N * 100) + '%'; fill.style.background = st === 'done' ? '#30d158' : st === 'run' ? '#0a84ff' : '#ff9f0a';
      now.textContent = st === 'run' && s ? `${s.title} · ${c.ad ? '광고가 끝나기를 기다리는 중' : Math.floor(p * 100) + '%'}` : st === 'tap' ? 'iPhone이 자동 시작을 막았습니다 → 아래 버튼을 누르세요' : st === 'pause' ? (L.err ? '⚠ ' + L.err : '멈춤 — 받은 곡은 폰에 남아 있습니다') : st === 'done' ? `${MB(L.bytes)} · ${L.savedAt ? '저장했습니다 (Safari가 물으면 Download)' : byHand() ? '아직 저장하지 않음' : '저장하는 중…'}` : '';
      tip.textContent = st === 'run' ? `${left ? `남은 시간 약 ${fmtT(left)} · ` : ''}화면을 켜 두세요. 중간에 닫혀도 이어받습니다.` :
        st === 'done' ? `파일 앱 → Downloads → "${fileName(L)}"을 한 번 누르면 곡이 든 폴더가 생깁니다.${bad.length ? ` 받지 못한 ${bad.length}곡은 아래에 이유가 있습니다.` : ''}` : '';
      row.forEach(([i, t], x) => { const on = L.state === 'run' && x.vid === L.now && x.st !== 'done', a = x.st === 'done' ? '✓' : x.st === 'err' ? '⚠' : on ? '⬇' : '·', b = x.title + (x.st === 'err' ? ' — ' + x.err : ''); if (i.textContent !== a) { i.textContent = a; i.style.color = { '✓': '#30d158', '⚠': '#ff9f0a', '⬇': '#0a84ff' }[a] || '#666'; } if (t.textContent !== b) t.textContent = b; });
      const key = [st, ok > 0, !!files, bad.length, !!L.savedAt].join();
      if (key === shape) return;
      shape = key;
      acts.replaceChildren(...[
        st === 'tap' ? wideBtn('▶ 계속 받기', () => ytCmd('play'), '#0a84ff') : null,
        st === 'run' || st === 'tap' ? wideBtn('멈춤', () => stopList(L)) : null,
        st === 'pause' ? wideBtn('▶ 이어받기', () => { if (going) return toast('멈추는 중 → 잠시 뒤 다시 누르세요'); L.songs.forEach(x => { if (x.st === 'err') Object.assign(x, { st: 'wait', tries: 0, no: false, err: '' }); }); runList(L); }, '#0a84ff') : null,
        st === 'pause' && ok ? wideBtn(`📁 받은 ${ok}곡 먼저 저장`, () => partList(L)) : null,
        st === 'pause' ? wideBtn('지우고 그만두기', async () => { L.state = 'pause'; await remove(L); leave(); }, '#5a1f1f') : null,
        st === 'done' && !L.savedAt && byHand() ? wideBtn('📁 저장하기', () => saveToFiles(L), '#0a84ff') : null,
        st === 'done' && files ? wideBtn('🎵 폴더 대신 곡마다 따로 저장', each) : null,
        st === 'done' && bad.length ? wideBtn(`받지 못한 ${bad.length}곡 다시 받기`, () => { const o = Object.assign({}, L, { id: 'list' + Date.now().toString(36), state: 'run', savedAt: 0, bytes: 0, dead: 0, created: Date.now(), songs: bad.map(x => ({ vid: x.vid, title: x.title, artist: x.artist, dur: x.dur, st: 'wait' })) }); runList(o); }) : null,
        st === 'done' ? wideBtn('닫기', leave, '#0a84ff') : st === 'pause' ? wideBtn('◀ 나중에', leave) : null].filter(Boolean));
      if (st === 'done' && !files) songFiles(L).then(fs => { const x = fs.map(f => new File([f.blob], f.name, { type: 'audio/mp4' })); if (x.length && navigator.canShare && navigator.canShare({ files: x })) files = x; }).catch(() => {});
    };
    const view = { L, close, box };
    listView = view;
    document.body.append(box);
    const loop = () => { if (!open) return; try { paint(); } catch (e) { note({ err: e.message }); } setTimeout(loop, 400); };
    loop();
  };
  // 멈춘 목록에서 받은 곡만 먼저 저장: 받은 곡을 새 목록으로 떼어 내 저장하고, 나머지는 그대로 남겨 둠
  const partList = async L => {
    if (going) return toast('멈추는 중 → 잠시 뒤 다시 누르세요');
    const has = L.songs.filter(s => s.st === 'done'), o = Object.assign({}, L, { id: 'list' + Date.now().toString(36), songs: has, state: 'done', err: '', savedAt: 0 });
    for (const j of await DB.jobs().catch(() => [])) if (has.some(s => s.job === j.id)) { j.batch = o.id; await save(j); }
    await save(o); L.songs = L.songs.filter(s => s.st !== 'done'); L.bytes = 0;
    if (L.songs.length) await save(L); else await remove(L);
    addHistory(o); showList(o); afterDone();
  };

  // ----- 목록 화면의 버튼: 곡이 둘 이상 보이는 화면에만, 아래 작은 재생기 바로 위 가운데. 화면을 내리는 동안에는 숨음 -----
  let pill = null, held = null, moveT = 0;
  const playerOpen = () => { const e = document.querySelector(RULES.musicPage); if (!e) return false; const r = e.getBoundingClientRect(); return getComputedStyle(e).visibility === 'visible' && r.height > 100 && r.top < innerHeight / 2 && r.bottom > innerHeight / 2; };
  const findHeld = async () => { held = (await DB.jobs().catch(() => [])).filter(j => j.kind === 'list' && (j.state === 'pause' || (j.state === 'done' && !j.savedAt))).sort((a, b) => b.created - a.created)[0] || null; };
  const multiTick = async () => {
    const drop = () => { if (pill) pill.remove(); pill = null; };
    if (!multiOn()) { drop(); if (going && going.state === 'run') await stopList(going); note({}); return; }
    if (going || listView || document.getElementById('kw-songs') || document.getElementById('kw-savepick')) return drop();
    if (tick % 3 === 0) await findHeld();
    const key = location.href + document.links.length;
    if (key !== lastSongs.key || tick % 10 === 0) lastSongs = { key, n: new Set(songLinks().map(a => vidOf(a.href))).size };
    if (!lastSongs.n && tick % 5 === 0) lastSongs.n = fromData('page').length;
    note({ n: lastSongs.n });
    if ((lastSongs.n < 2 && !held) || playerOpen()) return drop();
    if (!pill) {
      pill = btn('', () => { drop(); if (held) showList(held); else pickSongs().catch(e => { note({ err: e.message }); toast('곡 목록을 읽지 못함: ' + e.message); }); });
      pill.id = 'kw-multi';
      pill.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);z-index:90;height:38px;padding:0 16px;border:1px solid rgba(255,255,255,.25);border-radius:19px;background:rgba(40,40,40,.94);color:#fff;font:600 14px -apple-system,sans-serif;white-space:nowrap;box-shadow:0 3px 12px rgba(0,0,0,.5);transition:opacity .15s';
      document.body.append(pill);
    }
    const t = held && held.state === 'done' ? `📁 받은 ${held.songs.length}곡 저장하기` : held ? `▶ 받던 곡 이어받기 ${held.songs.filter(s => s.st === 'done').length}/${held.songs.length}` : '⬇ 여러 곡 받기';
    if (pill.textContent !== t) pill.textContent = t;
    const mini = [...document.querySelectorAll(RULES.musicBar)].map(e => (e.closest(RULES.musicPage) ? null : e.getBoundingClientRect())).find(r => r && r.height > 20 && r.top < innerHeight - 10 && r.top > innerHeight / 2);
    const b = mini ? `${Math.round(innerHeight - mini.top + 10)}px` : 'calc(16px + env(safe-area-inset-bottom))';
    if (pill.dataset.b !== b) { pill.dataset.b = b; pill.style.bottom = b; }
  };
  if (YTM) window.addEventListener('scroll', () => {
    if (!pill) return;
    pill.style.opacity = 0; pill.style.pointerEvents = 'none';
    clearTimeout(moveT); moveT = setTimeout(() => { if (pill) { pill.style.opacity = 1; pill.style.pointerEvents = ''; } }, 450);
  }, { passive: true });

  // ================= 7. 이 페이지의 영상 찾기 =================
  const fromFrames = new Map();        // iframe별 그 안 플레이어가 알려 준 주소 (가장 최근 목록만)
  const frameDurs = new Map();         // iframe별 재생한 영상 길이
  window.addEventListener('message', e => {
    const d = e.data;
    if (d && Array.isArray(d.kwMedia)) fromFrames.set(e.source, d.kwMedia.filter(m => m && typeof m.u === 'string' && /^https?:/.test(m.u)));
    if (d && Array.isArray(d.kwDur)) frameDurs.set(e.source, d.kwDur.filter(x => typeof x === 'number'));
  });
  // 페이지 주소가 바뀌면(다른 영화·다른 회로 이동, 새로고침 없이) 이전 영상의 기록을 모두 버림
  // → 앞에서 본 영상을 다른 제목으로 또 받는 일 방지
  let pageHref = location.href, pageCut = 0;
  setInterval(() => {
    if (location.href === pageHref) return;
    pageHref = location.href; pageCut = Date.now();
    fromFrames.clear(); frameDurs.clear(); parsed.clear();
  }, 500);
  // 사용자가 재생한 영상의 길이 (이 페이지 + iframe 안)
  const watchedDurs = () => {
    const out = [];
    try { out.push(...JSON.parse(ROOT.dataset.kwDur || '[]')); } catch (e) {}
    frameDurs.forEach(a => out.push(...a));
    return out;
  };
  const sameLen = (a, b) => Math.abs(a - b) <= Math.max(3, b * 0.01);
  const parsed = new Map();            // 재생 목록 주소 → 읽은 결과 (Promise)
  const candidates = () => {
    const all = new Map();
    if (YT) return [];
    const add = (u, t, at, v) => {
      if (!u || t === 'sub' || !/^https?:/.test(u)) return;
      if (all.has(u)) { if (v) all.get(u).v = 1; } else all.set(u, { u, t, at: at || 0, v: v ? 1 : 0 });
    };
    try { JSON.parse(ROOT.dataset.kwMedia || '[]').forEach(m => { if (!m.page || m.page === location.href) add(m.u, m.t, m.at, m.v); }); } catch (e) {}
    fromFrames.forEach((ms, src) => { if (src && src.closed) return; ms.forEach(m => { if ((m.at || 0) >= pageCut) add(m.u, m.t, m.at, m.v); }); });
    document.querySelectorAll('video, video source').forEach(v => {
      const s = v.currentSrc || v.src || '';
      if (s && !/^blob:/.test(s)) add(s, /m3u8|\.mpd([?#]|$)/i.test(s) ? 'hls' : 'file', Date.now(), !v.paused || v.currentTime > 1);
    });
    try {
      const t0 = performance.timeOrigin || (Date.now() - performance.now());
      performance.getEntriesByType('resource').forEach(r => { const at = t0 + r.startTime; if (at >= pageCut && /\.(m3u8|mpd)([?#]|$)/i.test(r.name)) add(r.name, 'hls', at); });
    } catch (e) {}
    return [...all.values()];
  };
  // 이 페이지에 따로 있는 자막 파일: <track> 표시, 플레이어가 불러온 .vtt·.srt (그림 목록 등 자막이 아닌 것은 받을 때 걸러짐)
  const sideSubs = () => {
    const m = new Map(), add = (u, lang, name) => { if (/^https?:/.test(u) && (!m.has(u) || lang)) m.set(u, { u, lang: lang || '', name: name || '', side: true }); };
    const bad = /thumb|sprite|preview|storyboard|chapter/i;
    const seen = [];
    try { seen.push(...JSON.parse(ROOT.dataset.kwMedia || '[]').filter(x => !x.page || x.page === location.href)); } catch (e) {}
    fromFrames.forEach(ms => seen.push(...ms.filter(x => (x.at || 0) >= pageCut)));
    const files = seen.filter(x => x.t === 'sub' && !bad.test(x.u));
    if (files.length <= 8) files.forEach(x => add(x.u));     // 더 많으면 잘게 나뉜 자막 조각들 → 하나의 자막으로 볼 수 없음
    document.querySelectorAll('track[src]').forEach(t => { if (!/^(metadata|chapters)$/.test(t.kind) && !bad.test(t.src)) add(t.src, t.srclang, t.label); });
    return [...m.values()];
  };
  // 받을 자막: 목록에 적힌 것 우선, 없으면 페이지에 따로 있는 것 (한국어 먼저, 최대 6개, 지금 보는 영상일 때만)
  const subsFor = (c, p) => {
    const own = (p && p.subs) || [], list = own.length ? own : c.main === false ? [] : sideSubs();
    return list.slice().sort((a, b) => (lang2(b.lang) === 'ko') - (lang2(a.lang) === 'ko') || (lang2(b.lang) === 'en') - (lang2(a.lang) === 'en')).slice(0, 6);
  };
  const inspect = c => {
    if (c.t !== 'hls') return Promise.resolve(null);
    if (!parsed.has(c.u)) parsed.set(c.u, readList(c.u).then(async p => {
      if (p.master && p.variants[0] && !p.urls) {     // 화질 목록이면 한 화질의 목록을 읽어 영상 길이를 알아 둠
        const v = await inspect({ u: p.variants[0].u, t: 'hls' });
        if (v && !v.error) { p.dur = v.dur; p.live = v.live; }
      }
      return p;
    }).catch(e => ({ error: e.message })));
    return parsed.get(c.u);
  };
  // 화면에 보여 줄 목록: 화질 목록(master)에 들어 있는 개별 화질 주소는 따로 보이지 않게
  const listing = async () => {
    const cs = candidates();
    const info = await Promise.all(cs.map(inspect));
    const inMaster = new Set();
    info.forEach(p => p && p.master && p.variants.forEach(v => { inMaster.add(v.u); if (v.audioUrl) inMaster.add(v.audioUrl); }));
    info.forEach(p => { if (p && p.urls) p.urls.forEach(u => inMaster.add(u)); });
    // 재생 목록 안의 조각·머리 파일(init.mp4, 조각 .mp4)은 따로 보이지 않게
    info.forEach(p => { if (p && p.segs) { p.segs.forEach(x => inMaster.add(x.u)); p.maps.forEach(m => inMaster.add(m.u)); } });
    const list = cs.map((c, i) => ({ c, p: info[i] })).filter(x => !inMaster.has(x.c.u))
      .sort((a, b) => (b.p && b.p.master ? 1 : 0) - (a.p && a.p.master ? 1 : 0) || b.c.at - a.c.at);
    // 지금 보는 영상 = 재생 중인 영상이 실제로 쓰는 주소, 또는 재생한 영상과 길이가 같은 재생 목록
    // (같은 페이지에서 함께 잡힌 다른 영상·미리보기·광고·이전 페이지 영상은 '다른 영상'으로 따로)
    const durs = watchedDurs().concat([...document.querySelectorAll('video')].map(v => v.duration).filter(d => isFinite(d) && d > 10));
    list.forEach(x => { x.main = !!x.c.v || (!!x.p && !!x.p.dur && durs.some(d => sameLen(x.p.dur, d))); });
    // 판단할 정보가 없으면: 가장 최근에 불러온 영상 하나를 본 영상으로 (예전에 '가장 긴 것'을 골라 이전 영화를 받던 문제)
    if (!list.some(x => x.main)) {
      // 쓸 수 있는 것(영상 파일, 화질 목록, 조각이 있는 재생 목록) 중 광고 길이(30초 미만)가 아닌 것을 먼저, 그 안에서 가장 최근 것
      const ok = list.filter(x => !x.p || (!x.p.error && !x.p.live && (x.p.master || (x.p.segs && x.p.segs.length))));
      const long = x => !x.p || x.p.master || x.p.dur >= 30;
      const top = (ok.length ? ok : list).slice().sort((a, b) => (long(b) - long(a)) || (b.c.at - a.c.at))[0];
      if (top) top.main = true;
    }
    list.forEach(x => { x.c.main = x.main; });
    return list;
  };
  const mainDuration = () => {
    const v = [...document.querySelectorAll('video')].sort((a, b) => b.videoWidth - a.videoWidth)[0];
    return v && isFinite(v.duration) ? v.duration : 0;
  };
  // ⬇ 한 번 누름 → 본 영상을 골라 기본 화질로 바로 받기
  // 본 영상 = 화질 목록(master)이 있는 것 > 길이가 가장 긴 재생 목록 > 영상 파일 (짧은 광고 영상은 뒤로)
  const bestOf = list => {
    const ok = list.filter(x => x.main && (!x.p || (!x.p.error && !x.p.live)));
    const len = x => (x.p && x.p.master ? mainDuration() || 1e6 : x.p ? x.p.dur : mainDuration());
    return ok.sort((a, b) => ((b.p && b.p.master ? 2 : b.p ? 1 : 0) - (a.p && a.p.master ? 2 : a.p ? 1 : 0)) ||
      ((len(b) >= 30) - (len(a) >= 30)) || (b.c.at - a.c.at) || (len(b) - len(a)))[0];
  };
  let picking = false;                 // ⬇를 누르고 영상을 고르는 중 (버튼에 '⬇ …')
  const oneTap = async () => {
    const js = await DB.jobs().catch(() => []);
    if (!SS.oneTap || js.some(j => j.page === location.href && /run|queue|pause|error/.test(j.state))) return openPanel();
    const b = document.getElementById('kw-save');
    picking = true;
    if (b) b.textContent = '⬇ …';
    const list = await listing();
    const best = bestOf(list);
    picking = false;
    refresh();
    if (!best) { toast('받을 영상을 찾지 못함 → 영상을 먼저 재생한 뒤 다시 누르세요'); return openPanel(); }
    qualitySheet(best.c, best.p, list.length > 1);
  };
  // 화질 고르기 (한 번 누르면 바로 받기 시작). ★ = 설정한 기본 화질
  const qualitySheet = (c, p, more) => {
    const old = document.getElementById('kw-savepick'); if (old) old.remove();
    const go = (label, fn, main) => btn(label, async () => { wrap.remove(); try { await fn(); } catch (e) { toast('받을 수 없음: ' + e.message); } refresh(); }, main ? '#0a84ff' : '');
    const list = mk('div', 'display:flex;flex-direction:column;gap:8px;margin-top:10px');
    const len = (p && p.dur) || mainDuration();   // 받을 영상의 길이 → 지금 보는 영상과 같은지 바로 확인
    if (p && p.master) {
      const def = pickVariant(p.variants);
      if (def) [def, ...p.variants.filter(v => v !== def)].forEach(v => {
        const est = estimate(p, v);
        list.appendChild(go(`${v === def ? '★ ' : ''}${v.h ? v.h + 'p' : '화질 ' + MB(v.bw / 8) + '/초'}${est ? '  ·  약 ' + MB(est) : ''}`, () => begin(c, p, v), v === def && !c.music));
      });
    } else list.appendChild(go(`영상 받기${p && p.dur ? '  ·  ' + fmtT(p.dur) : ''}`, () => begin(c, p, null), true));
    const subs = c.t === 'yt' ? [] : subsFor(c, p);
    if (subs.length) list.appendChild(mk('div', 'color:#aaa;font-size:13px', `💬 자막도 영상 안에 함께 저장: ${[...new Set(subs.map(subName))].join(', ')}`));
    if (c.t === 'yt') {
      const m = go(`🎵 음악으로 받기${c.snd ? '  ·  약 ' + MB(c.snd) : ''}`, () => beginAudio(c, p), c.music);
      m.append(mk('div', 'font-weight:400;font-size:13px;opacity:.8;margin-top:2px', [c.tags.artist, c.tags.title].filter(Boolean).join(' – ')));
      if (c.music) list.prepend(m); else list.append(m);
    } else if (c.t !== 'file') list.appendChild(go('🎵 소리만 받기', () => beginAudio(c, p)));
    if (more) list.appendChild(go('↔ 이 영상이 아니면: 다른 영상 고르기', () => { showMore.others = true; openPanel(); }));
    list.querySelectorAll('button').forEach(b => { b.style.cssText += 'width:100%;padding:13px;font-size:16px;text-align:left;'; });
    const sheet = mk('div', 'position:absolute;left:0;right:0;bottom:0;background:#1c1c1e;color:#fff;border-radius:16px 16px 0 0;' +
      'padding:16px 16px calc(18px + env(safe-area-inset-bottom));font:14px -apple-system,sans-serif',
      mk('div', 'display:flex;align-items:center', mk('div', 'flex:1;font:700 17px -apple-system,sans-serif', c.t === 'yt' && !p.variants.length ? '이 곡을 받을까요?' : c.t === 'yt' && c.music ? '음악으로 받을까요, 영상으로 받을까요?' : '어떤 화질로 받을까요?'), btn('닫기', () => wrap.remove())),
      mk('div', 'color:#ccc;font-size:13px;margin-top:4px;word-break:break-all', (c.name || videoTitle()) + (len ? `  ·  길이 ${fmtT(len)}` : '')), list);
    const wrap = mk('div', 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.5)', sheet);
    wrap.id = 'kw-savepick';
    wrap.addEventListener('click', e => { if (e.target === wrap) wrap.remove(); });
    document.body.appendChild(wrap);
  };

  // ================= 8. 화면 =================
  const MB = b => (b >= 1 << 30 ? (b / (1 << 30)).toFixed(2) + 'GB' : (b / (1 << 20)).toFixed(b < 10 << 20 ? 1 : 0) + 'MB');
  const fmtT = x => { x = Math.max(0, Math.round(x || 0)); const h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60, s = String(x % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`; };
  const mk = (tag, css, ...kids) => { const e = document.createElement(tag); if (css) e.style.cssText = css; e.append(...kids.filter(k => k !== null && k !== undefined && k !== '')); return e; };
  const BTN = 'border:none;border-radius:9px;padding:7px 11px;font:600 13px -apple-system,sans-serif;color:#fff;background:#3a3a3c;';
  const btn = (txt, fn, bg) => { const b = mk('button', BTN + (bg ? 'background:' + bg + ';' : ''), txt); b.addEventListener('click', e => { e.stopPropagation(); fn(b); }); return b; };
  const H = txt => mk('div', 'font:700 15px -apple-system,sans-serif;margin:16px 0 2px', txt);
  const NOTE = 'color:#999;font-size:12px;line-height:1.5;margin-top:4px';
  const toast = msg => {
    let t = document.getElementById('kw-savetoast');
    if (!t) {
      t = mk('div', 'position:fixed;left:50%;top:70px;transform:translateX(-50%);z-index:2147483647;max-width:88vw;' +
        'background:rgba(0,0,0,.88);color:#fff;padding:9px 14px;border-radius:14px;font:14px -apple-system,sans-serif;text-align:center;');
      t.id = 'kw-savetoast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    clearTimeout(t._h); t._h = setTimeout(() => t.remove(), 4000);
  };

  // 저장: 조각을 한 파일로 묶어 Safari 다운로드로 넘김 → 설정한 다운로드 폴더(기본: 파일 앱 → 다운로드)
  const blobs = new Map();
  const prepare = j => {
    if (!blobs.has(j.id)) blobs.set(j.id, j.kind === 'list' ? zipOf(j) : DB.parts(j.out ? j.id + ':o' : j.id).then(ps => new Blob(ps, { type: mime(j) })));
    return blobs.get(j.id);
  };
  // 저장하는 순간 페이지가 다른 곳으로 넘어가 버렸으면(표시 SAVING이 남아 있음) 저장된 것이 아님
  // → 받은 영상을 지우지 않고, 돌아왔을 때 공유 화면으로 직접 저장하게 함 (같은 방법을 되풀이하지 않음)
  const SAVING = 'kwSaving';
  const notSaved = async j => { j.savedAt = 0; j.sharedAt = 0; j.byHand = true; hushed.delete(j.id); await save(j); };
  const checkSaved = async () => {
    let id = null;
    try { id = sessionStorage.getItem(SAVING); sessionStorage.removeItem(SAVING); } catch (e) {}
    for (const j of await DB.jobs().catch(() => [])) {
      if (j.state === 'done' && !j.savedAt && j.byHand && j.sharedAt) { j.savedAt = Date.now(); await save(j); }   // 예전 버전에서 '저장됐나요?'에 답하지 않은 것
      if (j.state !== 'done' || !j.savedAt) continue;
      if (j.id === id) await notSaved(j);
      else if (j.kind === 'yt' && j.saver !== 2) { j.savedAt = 0; await save(j); }     // 예전 버전이 저장하지 못하고 '저장함'으로 적은 YouTube 영상 → 다시 저장
    }
  };
  window.addEventListener('pageshow', e => { if (e.persisted) checkSaved().then(afterDone); });
  const saveToFiles = async (j, auto) => {
    const blob = await prepare(j);
    // 링크를 페이지에 붙이지 않고 누름: YouTube 같은 사이트는 페이지 안의 링크 클릭을 모두 가로채 '저장'을 '영상 페이지 열기'로 바꿔 버림
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName(j);
    try { sessionStorage.setItem(SAVING, j.id); setTimeout(() => { if (sessionStorage.getItem(SAVING) === j.id) sessionStorage.removeItem(SAVING); }, 1200); } catch (e) {}
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), j.kind === 'list' ? 6 * 36e5 : CLEAN_MS);       // (여러 곡: 폰을 두고 간 사이 Safari가 묻고 기다릴 수 있음)
    j.savedAt = Date.now(); j.saver = 2;
    if (YTM) gotSong(j.kind === 'list' ? j.songs.filter(s => s.st === 'done').map(s => s.vid) : [j.vid]);
    await save(j);
    if (!(listView && listView.L.id === j.id)) toast(auto ? `저장 중: ${fileName(j)} — Safari가 물으면 "다운로드"` : '저장했습니다');
    refresh();
  };
  const share = async j => {
    const blob = await prepare(j);
    const f = new File([blob], fileName(j), { type: blob.type });
    if (!navigator.canShare || !navigator.canShare({ files: [f] })) { toast('이 기기에서는 공유로 저장할 수 없음 → 파일 앱에 저장'); return false; }
    // (제목을 함께 넘기면 iPhone이 글자 파일을 하나 더 만들어 '2개 항목'이 됨 → 파일만)
    try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') toast('저장 실패: ' + e.message); return false; }
    j.savedAt = Date.now(); j.saver = 2; await save(j);     // 저장할 곳을 골랐음 → 임시 파일은 10분 뒤 자동 삭제 (다시 묻지 않음)
    toast('저장했습니다'); refresh();
    return true;
  };

  let panel = null, lastSig = '';
  const showMore = { others: false, settings: false, again: false };   // 접힌 부분 (다른 영상, 설정)
  const jobLine = j => {
    const r = running.get(j.id);
    const speed = r && Date.now() - r.t0 > 1500 ? (j.bytes - r.b0) / ((Date.now() - r.t0) / 1000) : 0;
    const left = speed && j.kind === 'hls' && j.done ? (j.total - j.done) * (j.bytes / j.done) / speed : 0;
    if (j.state === 'done') {
      const mins = j.savedAt && SS.autoClean ? Math.max(1, Math.ceil((CLEAN_MS - (Date.now() - j.savedAt)) / 60000)) : 0;
      return `${j.savedAt ? '✓ 저장함' : '완료'} · ${MB(j.bytes)}${j.dur ? ' · ' + fmtT(j.dur) : ''}${j.codecs ? ` · 화면·소리 검사 통과 (${j.codecs.join('+')})` : ''}${j.cutSec ? ` · 중간 광고 ${j.cutSec}초 뺌` : ''}${j.subsIn ? ` · 💬 ${j.subsIn.join(', ')}` : j.subErr ? ' · 자막은 넣지 못함' : ''}${j.warn ? ' · ⚠ ' + j.warn : ''}${mins ? ` · 임시 파일 ${mins}분 뒤 자동 삭제` : ''}`;
    }
    if (j.state === 'error') return '⚠ ' + j.err;
    if (j.state === 'queue') return '차례 기다리는 중';
    if (j.phase) return `MP4 한 개로 합치고 검사하는 중 ${Math.floor(j.phase * 100)}%`;
    return `${Math.floor(progress(j) * 100)}% · ${MB(j.bytes)}${speed ? ' · ' + MB(speed) + '/초' : ''}${left ? ' · 남은 시간 ' + fmtT(left) : ''}${j.state === 'pause' ? ' · 멈춤' : ''}`;
  };
  const jobView = j => {
    const bar = mk('div', 'height:4px;border-radius:2px;background:#444;margin:6px 0;overflow:hidden',
      mk('div', `height:100%;width:${Math.min(100, progress(j) * 100)}%;background:${j.state === 'done' ? '#30d158' : '#0a84ff'}`));
    bar.dataset.bar = j.id;
    const info = mk('div', 'color:#aaa;font-size:12px', jobLine(j));
    info.dataset.info = j.id;
    const acts = mk('div', 'display:flex;gap:6px;flex-wrap:wrap;margin-top:4px');
    if (j.state === 'done') {
      prepare(j);
      acts.append(btn('📷 사진 앱에 저장', () => share(j), SS.saveTo === 'photos' ? '#0a84ff' : ''),
        btn(j.savedAt ? '📁 다시 저장' : '📁 Downloads에 저장', () => saveToFiles(j), SS.saveTo === 'files' ? '#0a84ff' : ''),
        btn('임시 파일 지우기', () => remove(j), '#5a1f1f'));
    } else {
      if (j.state !== 'queue') acts.append(j.state === 'run' ? btn('멈춤', () => pause(j)) : btn(j.state === 'error' ? '다시 시도' : '계속', () => start(j), '#0a84ff'));
      acts.append(btn('취소', () => remove(j), '#5a1f1f'));
    }
    return mk('div', 'padding:10px 0;border-top:1px solid #333', mk('div', 'font-weight:600;word-break:break-all', fileName(j) + (j.h ? ` · ${j.h}p` : '')), bar, info, acts);
  };
  const candView = ({ c, p }, jobs) => {
    const host = (() => { try { return new URL(c.u).hostname; } catch (e) { return ''; } })();
    const box = mk('div', 'padding:10px 0;border-top:1px solid #333');
    const acts = mk('div', 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px');
    const mine = jobs.filter(j => j.src === c.u && !j.audioOnly);
    const go = (v, label) => {
      const has = mine.find(j => (j.h || 0) === (v ? v.h : 0));
      return btn((has ? (has.state === 'done' ? '✓ ' : '⬇ ') : '') + label, async b => {
        b.disabled = true; b.textContent = '준비 중…';
        try { await begin(c, p, v); } catch (e) { toast('받을 수 없음: ' + e.message); }
        refresh(true);
      }, has ? '#1f4f2a' : '#0a84ff');
    };
    let kind;
    if (!p) { kind = '영상 파일'; acts.append(go(null, '받기')); }
    else if (p.error) { kind = '재생 목록 (읽기 실패: ' + p.error + ')'; acts.append(go(null, '그래도 받기')); }
    else if (p.master) {
      const def = pickVariant(p.variants);
      kind = '화질 선택 (★ = 기본 화질)';
      p.variants.forEach(v => {
        const est = estimate(p, v);
        acts.append(go(v, `${v === def ? '★ ' : ''}${v.h ? v.h + 'p' : MB(v.bw / 8) + '/초'}${est ? ' · 약 ' + MB(est) : ''}`));
      });
    } else if (p.live) kind = '실시간 방송 — 받을 수 없음';
    else { kind = `영상 ${fmtT(p.dur)} · 조각 ${p.segs.length}개${p.segs[0] && p.segs[0].k ? ' · 암호화' : ''}`; acts.append(go(null, '받기')); }
    if (p && !p.error && !p.live) {
      const has = jobs.find(j => j.src === c.u + '#audio');
      acts.append(btn((has ? (has.state === 'done' ? '✓ ' : '⬇ ') : '') + '🎵 소리만', async b => {
        b.disabled = true; b.textContent = '준비 중…';
        try { await beginAudio(c, p); } catch (e) { toast('받을 수 없음: ' + e.message); }
        refresh(true);
      }, has ? '#1f4f2a' : '#5e3a8c'));
    }
    box.append(mk('div', 'font-weight:600', kind), mk('div', 'color:#888;font-size:11px;word-break:break-all;margin-top:2px', host + ' · ' + c.u.split('?')[0].split('/').slice(-1)[0]), acts);
    return box;
  };
  // 설정 줄
  const toggle = (k, label, desc) => {
    const sw = mk('button', '');
    const paint = () => { sw.textContent = SS[k] ? '켜짐' : '꺼짐';
      sw.style.cssText = `min-width:58px;padding:6px 10px;border:none;border-radius:14px;font:600 13px -apple-system,sans-serif;color:#fff;background:${SS[k] ? '#30d158' : '#48484a'}`; };
    paint();
    sw.addEventListener('click', e => { e.stopPropagation(); SS[k] = !SS[k]; saveSet(); paint(); });
    return mk('div', 'display:flex;align-items:center;gap:12px;padding:8px 0;border-top:1px solid #333',
      mk('div', 'flex:1', mk('div', '', label), desc ? mk('div', 'color:#999;font-size:12px;margin-top:2px', desc) : null), sw);
  };
  const qualityRow = () => {
    const row = mk('div', 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px');
    [[0, '최고'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']].forEach(([q, t]) => {
      row.appendChild(btn((SS.quality === q ? '✓ ' : '') + t, () => { SS.quality = q; saveSet(); refresh(true); }, SS.quality === q ? '#0a84ff' : ''));
    });
    return mk('div', 'padding:8px 0;border-top:1px solid #333', mk('div', '', '기본 화질'),
      mk('div', 'color:#999;font-size:12px;margin-top:2px', '이 화질 이하에서 가장 좋은 것으로 받음 (없으면 가장 낮은 화질)'), row);
  };
  const guide = (title, lines) => {
    const body = mk('div', NOTE + ';display:none;padding:6px 0 0 4px', ...lines.flatMap(l => [l, mk('br')]));
    const b = btn(title, () => { body.style.display = body.style.display === 'none' ? 'block' : 'none'; });
    return mk('div', 'padding:8px 0;border-top:1px solid #333', b, body);
  };
  const storageLine = async () => {
    try { const e = await navigator.storage.estimate(); return `이 사이트 임시 공간: 사용 ${MB(e.usage || 0)} / 남은 공간 ${MB(Math.max(0, (e.quota || 0) - (e.usage || 0)))}`; } catch (e) { return ''; }
  };
  async function render(force) {
    if (!panel || !panel.isConnected) return;
    const [jobs, list] = await Promise.all([DB.jobs().catch(() => []), listing()]);
    const mine = jobs.map(j => (running.get(j.id) || {}).j || j).sort((a, b) => b.created - a.created);
    const sig = mine.map(j => j.id + j.state + (j.savedAt ? 's' : '')).join() + '|' + list.map(x => x.c.u + (x.p ? 1 : 0) + (x.main ? 'm' : '')).join() + JSON.stringify(showMore);
    if (!force && sig === lastSig) {        // 진행률만 바뀌었으면 글자·막대만 고침 (누르는 중인 버튼이 사라지지 않게)
      mine.forEach(j => {
        const i = panel.querySelector(`[data-info="${j.id}"]`), b = panel.querySelector(`[data-bar="${j.id}"] > div`);
        if (i) i.textContent = jobLine(j);
        if (b) b.style.width = Math.min(100, progress(j) * 100) + '%';
      });
      return;
    }
    lastSig = sig;
    const [sites, hist] = await Promise.all([gmJson('saveSites', {}), gmJson('saveHist', [])]);
    const others = Object.entries(sites).filter(([o]) => o !== location.origin);
    const otherBytes = others.reduce((a, [, v]) => a + (v.bytes || 0), 0);
    const histTotal = hist.reduce((a, h) => a + (h.size || 0), 0);
    const body = panel.querySelector('[data-body]');
    // 보여 줄 것만: 받는 중·손볼 것 / 지금 보는 영상 / (눌러야 보이는) 함께 잡힌 다른 영상 / 저장 끝난 것은 한 줄로
    const active = mine.filter(j => j.state !== 'done' || !j.savedAt);
    const saved = mine.filter(j => j.state === 'done' && j.savedAt);
    const got = new Set(mine.filter(j => j.state === 'done').map(j => j.src));
    const mainList = list.filter(x => x.main && !got.has(x.c.u)), otherList = list.filter(x => !x.main && !got.has(x.c.u));
    const gotMain = list.some(x => x.main && got.has(x.c.u));
    const fold = (key, title, kids) => {
      const b = btn((showMore[key] ? '▾ ' : '▸ ') + title, () => { showMore[key] = !showMore[key]; refresh(true); });
      return mk('div', 'padding:8px 0;border-top:1px solid #333', b, showMore[key] ? mk('div', '', ...kids) : null);
    };
    body.replaceChildren(
      active.length ? H('받는 중') : null,
      ...active.map(jobView),
      H('이 영상 받기 · 화질 고르기'),
      ...(mainList.length ? mainList.map(x => candView(x, mine)) :
        [mk('div', 'color:#999;padding:8px 0', gotMain ? '✓ 이 영상은 이미 받았습니다' : '영상을 찾지 못함 → 영상을 먼저 재생한 뒤 다시 여세요')]),
      gotMain ? fold('again', '다른 화질로 다시 받기', list.filter(x => x.main && got.has(x.c.u)).map(x => candView(x, mine))) : null,
      otherList.length ? fold('others', `이 페이지에서 함께 잡힌 다른 영상 ${otherList.length}개`, otherList.map(x => candView(x, mine))) : null,
      saved.length ? mk('div', 'display:flex;align-items:center;gap:8px;padding:10px 0;border-top:1px solid #333;color:#aaa;font-size:13px',
        mk('div', 'flex:1', `✓ 저장한 영상 ${saved.length}개 · 임시 파일은 곧 자동 삭제`),
        btn('지금 지우기', async () => { for (const j of saved) await remove(j); })) : null,
      fold('settings', '⚙ 받기 설정 · 정리', [
      H('설정 (모든 사이트)'),
      (() => {
        const row = mk('div', 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px');
        [['photos', '📷 사진 앱'], ['files', '📁 파일 앱 (Downloads)']].forEach(([d, t]) =>
          row.appendChild(btn((SS.saveTo === d ? '✓ ' : '') + t, () => { SS.saveTo = d; saveSet(); refresh(true); }, SS.saveTo === d ? '#0a84ff' : '')));
        return mk('div', 'padding:8px 0;border-top:1px solid #333', mk('div', '', '다 받은 영상을 둘 곳'),
          mk('div', 'color:#999;font-size:12px;margin-top:2px', '사진 앱: 바로 보기 가장 쉬움 · 파일 앱: Downloads 폴더'), row);
      })(),
      qualityRow(),
      toggle('oneTap', '⬇ 누르면 화질 고르기 창', '끄면 ⬇를 누를 때 전체 받기 화면이 열림'),
      toggle('autoSave', '파일 앱일 때 자동 저장', 'Safari가 "다운로드할까요?"를 물으면 다운로드'),
      toggle('autoClean', '저장 후 임시 파일 자동 삭제', '저장하고 10분 뒤 Safari 안에 쌓인 조각을 지움 (폰 공간 확보)'),
      guide('📁 저장 폴더 지정하기', [
        'iPhone 설정 → Apps → Safari → Downloads 에서 폴더를 고릅니다.',
        '· On My iPhone 안의 폴더를 권장 (예: On My iPhone → 영상). iCloud Drive를 고르면 영상이 iCloud로 올라가 데이터·용량을 씁니다.',
        '· 같은 화면의 Remove Download List Items → Upon Successful Download 로 두면 Safari 다운로드 목록도 자동으로 비워집니다.',
        '(웹페이지는 폴더를 직접 바꿀 수 없어 iPhone 설정에서 한 번만 지정합니다)']),
      H('정리'),
      mk('div', 'display:flex;gap:6px;flex-wrap:wrap;padding-top:6px',
        btn('🧹 임시 파일 모두 지우기', () => cleanAll(), '#5a1f1f'),
        btn('🗑 받은 영상 모두 삭제', () => { location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(SHORTCUT); }, '#5a1f1f'),
        hist.length ? btn('받은 기록 비우기', () => { gmSetV('saveHist', '[]'); refresh(true); }) : null),
      mk('div', NOTE, await storageLine(),
        others.length ? mk('br') : null,
        others.length ? `다른 사이트 ${others.length}곳에 임시 파일 ${MB(otherBytes)} — '모두 지우기'를 누른 뒤 그 사이트를 열면 자동으로 지워짐. 바로 다 지우려면 iPhone 설정 → Apps → Safari → Advanced → Website Data` : null,
        noBlob ? mk('br') : null,
        noBlob ? '개인정보 보호 브라우징 중: 큰 영상은 메모리가 부족할 수 있음 → 일반 탭에서 받기 권장' : null),
      guide('🗑 "받은 영상 모두 삭제" 처음 한 번 준비하기', [
        '웹페이지는 파일 앱의 파일을 직접 지울 수 없어서 iPhone 단축어(Shortcuts)로 지웁니다. 한 번만 만들면 됩니다:',
        `1. Shortcuts 앱 → + → 이름을 "${SHORTCUT}"로`,
        '2. Get Contents of Folder 추가 → 폴더: 위에서 지정한 저장 폴더',
        '3. Filter Files 추가 → File Extension is mp4 (Any of: mp4, m4a, ts)',
        '4. Delete Files 추가 (Confirm Before Deleting은 켜 두면 안전)',
        '이후 이 버튼을 누르면 단축어가 실행되어 저장 폴더의 영상이 모두 지워집니다.']),
      hist.length ? H(`받은 기록 ${hist.length}개 · ${MB(histTotal)}`) : null,
      ...hist.slice(0, 8).map(h => mk('div', 'color:#aaa;font-size:12px;padding:3px 0;word-break:break-all',
        `${new Date(h.at).toLocaleDateString()} · ${h.name} · ${MB(h.size || 0)} · ${h.site}`))].filter(Boolean)),
      mk('div', NOTE + ';margin-top:12px', '받는 동안 이 페이지를 열어 두세요 (화면은 자동으로 켜져 있음). 중간에 닫혀도 다시 오면 이어받습니다.'));
  }
  const refresh = force => { render(force); updateButton(); };
  const openPanel = () => {
    if (panel && panel.isConnected) return;
    const sheet = mk('div', 'position:absolute;left:0;right:0;bottom:0;max-height:85vh;overflow:auto;background:#1c1c1e;color:#fff;' +
      'border-radius:16px 16px 0 0;padding:14px 16px calc(16px + env(safe-area-inset-bottom));font:14px -apple-system,sans-serif;text-align:left;',
      mk('div', 'display:flex;align-items:center;gap:6px', mk('div', 'flex:1;font:700 18px -apple-system,sans-serif', '⬇ 영상 받기'),
        btn('닫기', () => panel.remove())));
    const body = mk('div', '');
    body.dataset.body = '1';
    sheet.appendChild(body);
    panel = mk('div', 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);', sheet);
    panel.id = 'kw-savepanel';
    parsed.forEach((p, u) => p.then(r => { if (r && r.error) parsed.delete(u); }));   // 읽기 실패했던 목록은 다시 시도
    panel.addEventListener('click', e => { if (e.target === panel) panel.remove(); });
    document.body.appendChild(panel);
    lastSig = '';
    refresh(true);
  };
  document.addEventListener('kw-open-save', openPanel);   // web-main ⚙ 설정의 '영상 받기' 줄

  // ⬇ 버튼: 영상이 있는 페이지에만. web-main이 영상 아래 버튼 줄로 옮김 (없으면 오른쪽 아래)
  // 한 번 누름 = 기본 화질로 바로 받기 · 받는 중에 누름(또는 길게 누름) = 받기 화면
  const updateButton = () => {
    if (!document.body || YT) return;
    let b = document.getElementById('kw-save');
    const busy = [...running.values()].map(r => r.j);
    const show = busy.length || document.querySelector('video') || candidates().length;
    if (!show) { if (b) b.remove(); return; }
    if (!b) {
      b = mk('button', 'position:fixed;right:6px;bottom:calc(120px + env(safe-area-inset-bottom));z-index:2147483647;' +
        'background:rgba(0,0,0,.55);color:#fff;border:none;border-radius:10px;padding:3px 9px;font:600 12px -apple-system,sans-serif;');
      b.id = 'kw-save';
      let pressT = 0, long = false;
      b.addEventListener('touchstart', () => { long = false; pressT = setTimeout(() => { long = true; openPanel(); }, 550); }, { passive: true });
      b.addEventListener('touchend', () => clearTimeout(pressT), { passive: true });
      b.addEventListener('click', e => { e.stopPropagation(); if (long) { long = false; return; } if (running.size) openPanel(); else oneTap(); });
      document.body.appendChild(b);
    }
    if (picking) return;
    const j = busy[0];
    const t = j ? `⬇ ${Math.floor(progress(j) * 100)}%` : '⬇';
    if (b.textContent !== t) b.textContent = t;
  };
  // 1초마다: 버튼·화면 갱신, 다 받은 영상 자동 저장·정리 (10초마다), 작동 상태 (web-main ⚙): <html data-kw-save>
  let tick = 0;
  setInterval(() => {
    updateButton();
    if (panel && panel.isConnected) render();
    if (++tick % 10 === 0) afterDone();
    if (YTM && !ytSave) multiTick().catch(e => note({ err: e.message }));
    if (tick % 3 === 0 && !YT) wakeExpired();
    const st = JSON.stringify({ found: candidates().length, active: running.size, mux: hasConv() });
    if (ROOT.dataset.kwSave !== st) ROOT.dataset.kwSave = st;
  }, 1000);

  if (ytSave) ytScreen();
  // 페이지를 열면: 설정 읽기 → 정리 → 받던 작업(멈추지 않고 끊긴 것) 이어받기 → 저장 안 한 완료 영상 저장
  ready.then(tidyUp).then(checkSaved).then(() => DB.jobs()).then(js => {
    const run = js.filter(j => j.state === 'run');
    run.forEach(j => { if (j.kind === 'list' && !j.byPage && (j.lost = (j.lost || 0) + 1) > 1) j.byPage = true;      // 받는 중에 화면이 두 번 닫힘(메모리 부족 등) → 가벼운 방법으로
      j.state = j.kind === 'list' ? (ytSave && ytSave.list === j.id ? 'run' : 'pause') : j.kind === 'yt' && !(ytSave && ytSave.id === j.id) ? 'pause' : 'queue'; });
    return Promise.all(run.map(save));
  }).then(startNext).then(afterDone).catch(() => {}).then(ytAsked).catch(e => toast('받을 수 없음: ' + e.message));   // (위 정리가 끝난 뒤에 — 새로 만든 작업을 '끊긴 작업'으로 보지 않게)
})();
