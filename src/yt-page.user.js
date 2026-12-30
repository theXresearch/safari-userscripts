// ==UserScript==
// @name         YT Page
// @namespace    https://github.com/theXresearch/safari-userscripts
// @version      2026.12.29.1
// @author       theXresearch
// @updateURL    https://raw.githubusercontent.com/theXresearch/safari-userscripts/main/src/yt-page.meta.js
// @downloadURL  https://raw.githubusercontent.com/theXresearch/safari-userscripts/main/src/yt-page.user.js
// @description  YouTube 플레이어 자체 기능으로 제어: 광고 일정 미리 빼기, 자동 더빙 끄기(원래 음성), 자막 자동 켜기, 작동 상태 보고, 재생·정지·다음·이동·속도·소리·화질 명령 실행, 재생 시간·화질 목록 보고, 화면 숨김·창 벗어남 감지 차단, 잠금 화면 재생 버튼 연결, '계속 시청' 멈춤 방지
// @match        *://*.youtube.com/*
// @run-at       document-start
// @inject-into  page
// ==/UserScript==
(function () {
  'use strict';
  // 원칙: 플레이어 상태는 'yt-main의 명령이 올 때'만 바꿈.
  //       주기적으로 계속 덮어쓰면 YouTube와 충돌해 재생 버튼이 먹통이 됨.

  // ================= 1. 화면 숨김 감지 차단 =================
  // YouTube는 탭 전환·PiP·앱 전환 시 "화면이 안 보인다"고 판단하면 스스로 멈춤 → 항상 보이는 것으로 위장
  const hiddenGet = (Object.getOwnPropertyDescriptor(Document.prototype, 'hidden') || {}).get;
  const reallyHidden = () => { try { return !!hiddenGet && hiddenGet.call(document); } catch (e) { return false; } };
  try {
    const def = (k, v) => Object.defineProperty(document, k, { get: () => v, configurable: true });
    def('hidden', false);
    def('webkitHidden', false);
    def('visibilityState', 'visible');
    def('webkitVisibilityState', 'visible');
  } catch (e) {}
  ['visibilitychange', 'webkitvisibilitychange'].forEach(ev =>
    window.addEventListener(ev, e => e.stopImmediatePropagation(), true));
  // '창을 벗어났다'는 신호도 차단 (화면을 끄거나 다른 앱으로 갈 때 발생)
  window.addEventListener('blur', e => { if (e.target === window) e.stopImmediatePropagation(); }, true);
  try { document.hasFocus = () => true; } catch (e) {}
  // '계속 시청하시겠습니까?' 방지: YouTube가 기억하는 마지막 활동 시간을 계속 갱신
  // (화면이 꺼져 있으면 창을 자동으로 닫을 수 없어 그대로 멈추므로, 창이 아예 뜨지 않게 함)
  setInterval(() => { try { window._lact = Date.now(); } catch (e) {} }, 30000);

  // (document-start 순간에는 <html>이 아직 없을 수 있어 그때그때 찾음)
  const root = () => document.documentElement;
  const VERSION = '2026.12.29.1';
  const MUSIC = location.hostname === 'music.youtube.com';   // YouTube Music: 잠금 화면 버튼·다음 곡은 자체 기능이 이미 잘 되어 있어 건드리지 않음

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

  // ================= 1-2. 광고 미리 빼기 (uBlock·AdGuard의 json-prune 방식) =================
  // YouTube가 영상 정보와 함께 보내는 '광고 일정'(adPlacements·playerAds·adSlots)을 플레이어가 읽기 전에 지움
  // → 광고가 아예 예약되지 않음. (Shorts 사이 광고는 아래 isReelAd) 영상 자체에 붙여 보내는 광고(SSAP)는 못 빼므로 yt-main의 '건너뛰기'가 계속 대비.
  // 끄기: ⚙ 설정 → '광고 일정 미리 빼기' (YouTube가 광고 차단 경고를 띄우면 끄면 됨)
  const AD_KEYS = RULES.adKeys;
  // 설정(yt-main의 ⚙): localStorage krSet = { prune, origAudio, capLang, ... }
  const settings = () => { try { return JSON.parse(localStorage.getItem('krSet')) || {}; } catch (e) { return {}; } };
  const setting = k => settings()[k] !== false;                 // 켜고 끄는 항목 (기본 켜짐)
  // 작동 상태 (yt-main ⚙ 아래 '작동 상태'에 표시): <html data-kr-stat>
  const st = { prune: 0, pruneAt: 0, ms: false, vid: '', audio: '', skips: 0, cap: '', reelAds: 0 };
  const pruneOn = setting('prune') && (() => { try { return localStorage.getItem('krPrune') !== 'off'; } catch (e) { return true; } })();
  // Shorts 사이에 끼우는 광고: 다음에 볼 Shorts 목록(entries) 안에 '광고' 표시(adClientParams.isAd)를 달고 섞여 옴 → 목록에서 뺌
  const REEL_AD = RULES.reelAd.split('.'), isReelAd = e => !!REEL_AD.reduce((o, k) => o && o[k], e);
  // 미리 받아 두는 영상 정보(손가락을 대는 순간 받음)도 같은 모양
  const prefetched = o => { const w = o.endpoint && o.endpoint.watchEndpoint; return w && w.unserializedPrefetchData && w.unserializedPrefetchData.playerResponse; };
  const prune = o => {
    if (!o || typeof o !== 'object') return o;
    if (Array.isArray(o)) { o.forEach(prune); return o; }   // 여러 응답이 묶여 오는 경우
    [o, o.playerResponse, o.response && o.response.playerResponse, prefetched(o)].forEach(t => {
      if (!t || typeof t !== 'object') return;
      let hit = false;
      AD_KEYS.forEach(k => { if (k in t) { delete t[k]; hit = true; } });
      if (hit) { st.prune++; st.pruneAt = Date.now(); }
    });
    [o, o.reelWatchSequenceResponse].forEach(t => {
      if (!t || !Array.isArray(t.entries)) return;
      const keep = t.entries.filter(e => !isReelAd(e)), n = t.entries.length - keep.length;
      if (n) { t.entries = keep; st.reelAds += n; }
    });
    return o;
  };
  if (pruneOn) {
    // ① 처음 페이지에 들어 있는 영상 정보
    let initialPR;
    try {
      Object.defineProperty(window, 'ytInitialPlayerResponse', { configurable: true, get: () => initialPR, set: v => { initialPR = prune(v); } });
    } catch (e) {}
    // ② 이후 영상 정보: 글자를 해석하는 순간(JSON.parse)과 응답을 읽는 순간(Response.json)에 지움
    const looksLikePlayer = o => o && typeof o === 'object' && (Array.isArray(o) ? o.length < 20 && o.some(x => x && x.playerResponse) :
      AD_KEYS.some(k => k in o) || o.playerResponse || o.entries || o.reelWatchSequenceResponse || o.endpoint);
    const origParse = JSON.parse;
    JSON.parse = function (...a) { const o = origParse.apply(this, a); return looksLikePlayer(o) ? prune(o) : o; };
    if (typeof Response === 'function') {
      const origJson = Response.prototype.json;
      Response.prototype.json = function () { return origJson.call(this).then(o => (looksLikePlayer(o) ? prune(o) : o)); };
    }
  }

  const player = () =>
    document.querySelector(location.pathname.startsWith('/shorts/') ? '#shorts-player' : RULES.player) ||
    document.querySelector(RULES.players);
  const isAd = p => !!(p && p.classList && RULES.adClass.some(c => p.classList.contains(c)));
  // 재생·정지는 YouTube 자체 기능으로 (영상을 직접 재생하면 YouTube가 '멈춘 상태'로 알고 다시 멈추는 경우가 있음)
  const play = () => { const p = player(), v = document.querySelector('video'); if (p && p.playVideo) p.playVideo(); else if (v) v.play().catch(() => {}); };
  const pause = () => { const p = player(), v = document.querySelector('video'); if (p && p.pauseVideo) p.pauseVideo(); else if (v) v.pause(); };

  // ================= 1-3. 받기 모드 (⬇를 눌러 연 '받기 전용 화면'에서만 동작) =================
  // iPhone YouTube는 영상 주소(M3U8)를 주지 않고, 플레이어가 조각을 받아 Safari에 넘겨 재생함(MediaSource).
  // → 받기 모드에서는 그 조각을 넘기는 순간 사본을 이 폰의 저장 공간(IndexedDB 'kw-save')에 넣음. 합치기·저장은 web-save가 함.
  //   · 빨리 받기: 받아 둔 데까지 재생 위치를 계속 앞으로 옮김 → 플레이어가 다음 조각을 바로 요청
  //   · 빠진 곳: 받은 시간대를 모두 적어 두고, 빈 곳이 없을 때만 끝냄. 중간에 닫혀도 다음에 빈 곳부터 이어받음
  //   · 보호된(DRM) 영상·실시간 방송은 받지 않음
  // YouTube가 바뀌어도 되도록:
  //   · 받기(watch·feed…)는 웹 표준(MediaSource)만 씀 — YouTube 내부 이름을 하나도 쓰지 않음. 형식도 MP4·WebM 모두 읽음
  //   · 조종(Y)은 YouTube 기능이 있으면 쓰고, 없어졌거나 듣지 않으면 표준 <video>와 새로고침으로 대신함
  //   · H.264·AAC로 오지 않으면 허용 형식을 한 단계씩 넓혀 다시 시도 (S.level)
  // 조각 자리: [작업ID + ':y', ['v'|'a', 형식, 시작ms, 끝ms]], 형식 머리(init)는 시작 -1. 진행 상황: <html data-kr-cap>
  // 여러 곡 받기: 목록 화면은 그대로 두고, 그 안의 작은 창(iframe)에서 한 곡씩 받음 → 시킬 일은 창 이름(window.name)에 적혀 옴
  const FRAME = window.top !== window.self && /^krSave:/.test(window.name);
  const keepSave = S => { if (FRAME) window.name = 'krSave:' + JSON.stringify(S); else sessionStorage.setItem('krSave', JSON.stringify(S)); };
  const SAVE = (() => {
    try {
      const s = JSON.parse(FRAME ? window.name.slice(7) : sessionStorage.getItem('krSave'));
      return s && s.id && s.vid && (FRAME || location.href.includes(s.vid)) ? s : null;      // 주소 모양이 바뀌어도 영상 ID는 들어 있음
    } catch (e) { return null; }
  })();
  let made = 0;                                            // 플레이어가 만든 묶음(SourceBuffer) 수
  const capture = (S, hop) => {
    const state = { id: S.id, st: 'wait', p: 0, bytes: 0, q: 0, dur: 0, tap: false, msg: '' };
    let off = false;                                       // 받기를 마치고 보통 화면으로 돌아감 → 끼어들기를 모두 멈춤
    const over = () => off || /done|err|url/.test(state.st);
    const report = o => { Object.assign(state, o); if (root()) root().dataset.krCap = JSON.stringify(state); };
    const seen = { sb: 0, frag: 0, bad: 0, webm: 0, other: 0 };      // 안 될 때 원인을 알 수 있게 (오류 글 끝에 붙임)
    const fail = msg => {
      if (over()) return;
      const v = Y.video(), src = v ? (v.currentSrc || '없음').split(':')[0] : '영상 없음';
      report({ st: 'err', msg: `${msg} [${src} · 묶음 ${seen.sb} · 조각 ${seen.frag}${seen.bad ? ' · 모르는 자료 ' + seen.bad : ''}${seen.webm ? ' · WebM' : ''}${S.level ? ' · 단계 ' + S.level : ''}${Y.box() ? '' : ' · 플레이어 이름 바뀜'}]` });
      Y.pause();
    };

    // ----- 조종: YouTube 기능 → 없거나 듣지 않으면 웹 표준 -----
    const played = new Set();                              // 재생된 적이 있는 영상 요소 (숨은 상자(shadow DOM) 안에 있어도 앎)
    ['play', 'load'].forEach(k => { const f = HTMLMediaElement.prototype[k]; HTMLMediaElement.prototype[k] = function () { if (!off && this.tagName === 'VIDEO') played.add(this); return f.apply(this, arguments); }; });
    const has = k => { const p = Y.box(); return !!p && typeof p[k] === 'function'; };
    const call = (k, ...a) => { try { return has(k) ? Y.box()[k](...a) : undefined; } catch (e) { return undefined; } };
    let asked = null, missed = 0;                          // 옮겨 달라고 한 자리로 두 번 이어서 가지 않으면 그 뒤로는 표준 <video>로 직접 옮김
    const Y = {
      box: () => document.querySelector(RULES.player) || document.querySelector(RULES.players),
      video: () => {
        const p = Y.box(), v = p && p.querySelector('video');
        if (v) return v;
        const size = x => { const r = x.getBoundingClientRect(); return (/^blob:/.test(x.currentSrc) ? 1e9 : 0) + r.width * r.height; };
        return [...new Set([...document.querySelectorAll('video'), ...played])].filter(x => x.isConnected).sort((a, b) => size(b) - size(a))[0] || null;
      },
      // 지금 영상: id(모르면 주소로 판단), 길이, 재생 불가 사유, 실시간 여부
      about: v => {
        const r = call('getPlayerResponse') || {}, d = r.videoDetails || {}, s = r.playabilityStatus || {};
        const id = d.videoId || (call('getVideoData') || {}).video_id || (location.href.includes(S.vid) ? S.vid : '');
        return { id, dur: +d.lengthSeconds || S.dur || call('getDuration') || (v && isFinite(v.duration) ? v.duration : 0), no: s.status && s.status !== 'OK' ? s.reason || s.status : '',
          live: !!d.isLive || (!!d.isLiveContent && !(+d.lengthSeconds > 0)) || !!(v && v.duration === Infinity) };
      },
      seek: t => {
        const v = Y.video(), now = Date.now();
        if (!v) return;
        if (asked) missed = missed > 1 ? missed : v.currentTime < asked.t - 2 || v.currentTime > asked.t + (now - asked.at) / 1000 * 2 + 2 ? missed + 1 : 0;
        asked = null;
        if (!has('seekTo') || missed > 1) { v.currentTime = t; return; }
        asked = { t, at: now };
        call('seekTo', t, true);
      },
      pause: () => { call('pauseVideo'); const v = Y.video(); if (v && !v.paused) v.pause(); },
      play: v => { if (!v.currentSrc && has('playVideo')) { call('playVideo'); return null; } return v.play(); },
      mute: v => { if (call('isMuted') === false) call('mute'); if (!v.muted) v.muted = true; }
    };
    // 새로고침해서 이어받기: 받은 조각은 폰에 남아 있으므로 빈 곳부터 계속됨 (어떤 플레이어에서도 되는 마지막 방법)
    let leavingAt = 0;
    const again = level => {
      if (leavingAt) return;
      if ((S.reloads = (S.reloads || 0) + 1) > 6) return fail('여러 번 다시 열어도 받지 못함 → 이 화면을 캡처해 보내 주세요');
      leavingAt = Date.now(); S.level = level || 0; S.bytes = state.bytes;
      const go = () => { if (writing && Date.now() - leavingAt < 8000) return setTimeout(go, 200); keepSave(S); off = true; location.reload(); };
      go();
    };

    // ----- 저장 -----
    const YID = S.id + ':y';
    let db = null, noBlob = false, writing = 0;
    const LOST = /InvalidState|connection|closing|lost/i;
    const open = () => db || (db = new Promise((res, rej) => {
      const r = indexedDB.open('kw-save', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('jobs', { keyPath: 'id' }); r.result.createObjectStore('parts'); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const run = (mode, fn) => open().then(d => new Promise((res, rej) => {
      const t = d.transaction('parts', mode), q = fn(t.objectStore('parts'));
      t.oncomplete = () => res(q.result); t.onerror = t.onabort = () => rej(t.error || new Error('저장 실패'));
    }));
    const put = async (key, bytes) => {
      writing += bytes.length;
      try {
        for (let n = 0; ; n++) try {                       // iPhone은 가끔 저장 공간과의 연결을 끊음 → 다시 연결해 몇 번 더
          if (!noBlob) try { await run('readwrite', s => s.put(new Blob([bytes]), [YID, key])); return; } catch (e) { if (/quota/i.test(e.name) || LOST.test(e.name + e.message)) throw e; noBlob = true; }
          return void await run('readwrite', s => s.put(bytes.buffer, [YID, key]));
        } catch (e) { if (n > 3 || /quota/i.test(e.name)) throw e; seen.db = e.name; db = null; await new Promise(r => setTimeout(r, 200 * (n + 1))); }
      } catch (e) { fail(/quota/i.test(e.name) ? '폰 저장 공간이 부족함 → 공간을 비운 뒤 다시 시도' : `폰 저장 공간을 쓸 수 없음 (${e.name}) → 새로고침한 뒤 다시 시도`); } finally { writing -= bytes.length; }
    };

    // ----- 형식별로 받은 시간대 -----
    const fmts = new Map();                               // '종류|형식' → { kind, key, h, parts: Map(시작ms → 끝ms) }
    const fmt = (kind, key) => {
      const k = kind + '|' + key;
      if (!fmts.has(k)) { const m = /^(\d+)x(\d+)/.exec(key); fmts.set(k, { kind, key, h: m ? Math.min(+m[1], +m[2]) : 0, area: m ? m[1] * m[2] : 0, parts: new Map(), sum: 0, rev: 0, at: 0 }); }
      return fmts.get(k);
    };
    const mark = (f, a, b) => { if (f.parts.has(a)) return false; f.parts.set(a, b); f.sum += b - a; f.rev++; return true; };
    const spans = f => {                                   // 이어진 구간으로 묶음 (0.15초까지는 이어진 것으로 봄)
      if (f.spanRev === f.rev) return f.spans;
      const out = [];
      [...f.parts].sort((x, y) => x[0] - y[0]).forEach(([a, b]) => { const l = out[out.length - 1]; if (l && a <= l[1] + 150) l[1] = Math.max(l[1], b); else out.push([a, b]); });
      f.spanRev = f.rev; f.spans = out;
      return out;
    };
    // 저장할 형식: 영상 = 고른 화질 이하에서 가장 좋은 것 (시작할 때 잠깐 온 낮은 화질은 버림), 소리 = 가장 많이 받은 것
    // 좋은 화질이 1분 넘게 오지 않고 다른 화질만 계속 오면 그쪽을 씀
    const main = kind => {
      let best = null, most = null;
      fmts.forEach(f => {
        if (f.kind !== kind || !f.sum) return;
        if (!most || f.sum > most.sum) most = f;
        if (kind === 'v' && f.h <= (S.q || 1080) && (!best || f.area > best.area)) best = f;
      });
      return best && !(most.sum > best.sum * 3 && most.at - best.at > 60000) ? best : most;
    };
    // t초부터 처음으로 비어 있는 곳 (끝까지 다 있으면 null). 시작 0.5초까지의 빈틈은 원래 영상이 늦게 시작하는 것
    // (tail: 끝에서 이만큼 비는 것은 다 받은 것으로 봄 — 영상과 소리의 끝은 조금씩 다름)
    const missing = (f, t, D, tail) => {
      const T = t * 1000;
      for (const [a, b] of f ? spans(f) : []) if (a <= T + (T < 500 ? 500 : 150) && b > T) return b >= D * 1000 - tail ? null : b / 1000;
      return t;
    };

    // ----- 넘어가는 조각 읽기 (MP4 상자 단위로 자름) -----
    const u32 = (b, o) => (b[o] * 16777216) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
    const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
    const cc = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    const kids = (b, s, e) => {
      const out = {};
      while (s + 8 <= e) {
        let n = u32(b, s), h = 8;
        if (n === 1) { n = u64(b, s + 8); h = 16; }
        if (n < h || s + n > e) break;
        (out[cc(b, s + 4)] = out[cc(b, s + 4)] || []).push([s + h, s + n]);
        s += n;
      }
      return out;
    };
    const dig = (b, r, path) => { for (const k of path) { r = r && (kids(b, r[0], r[1])[k] || [])[0]; } return r; };
    const hashOf = b => { let h = 2166136261; for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619) >>> 0; return h.toString(36); };
    const readInit = (b, tr) => {                          // moov → 시간 단위, 크기, 형식 이름
      const moov = (kids(b, 0, b.length).moov || [])[0], trak = dig(b, moov, ['trak']), mdhd = dig(b, trak, ['mdia', 'mdhd']), stsd = dig(b, trak, ['mdia', 'minf', 'stbl', 'stsd']), trex = dig(b, moov, ['mvex', 'trex']);
      if (!mdhd || !stsd) return null;
      const e = stsd[0] + 8, name = cc(b, e + 4);
      return { ts: u32(b, mdhd[0] + (b[mdhd[0]] === 1 ? 20 : 12)) || 1, def: trex ? u32(b, trex[0] + 12) : 0, enc: /^enc/.test(name),
        size: tr.kind === 'v' ? `${b[e + 32] << 8 | b[e + 33]}x${b[e + 34] << 8 | b[e + 35]}` : '0', hash: hashOf(b) };
    };
    const readMoof = (b, info) => {                        // moof → 시작·끝 (ms)
      const traf = dig(b, [0, b.length], ['moof', 'traf']), k = traf && kids(b, traf[0], traf[1]);
      if (!k || !k.tfdt) return null;
      let def = info.def, dur = 0;
      const h = k.tfhd && k.tfhd[0][0], fl = h ? u32(b, h) & 0xffffff : 0;
      if (fl & 8) def = u32(b, h + 8 + (fl & 1 ? 8 : 0) + (fl & 2 ? 4 : 0));
      const d = k.tfdt[0][0], t0 = b[d] === 1 ? u64(b, d + 4) : u32(b, d + 4);
      (k.trun || []).forEach(([o]) => {
        const f = u32(b, o) & 0xffffff, n = u32(b, o + 4), step = 4 * (!!(f & 256) + !!(f & 512) + !!(f & 1024) + !!(f & 2048));
        if (!(f & 256)) { dur += n * def; return; }
        for (let i = 0, p = o + 8 + (f & 1 ? 4 : 0) + (f & 4 ? 4 : 0); i < n; i++, p += step) dur += u32(b, p);
      });
      return [Math.round(t0 / info.ts * 1000), Math.round((t0 + dur) / info.ts * 1000)];
    };
    let voice = '', hush = 0, lastFrag = 0, expect = S.dur || 0;           // voice = 지금 음성 트랙 (더빙과 원래 음성이 섞이지 않게)
    const BOX = /^(ftyp|styp|moov|moof|mdat|sidx|emsg|prft|free|skip|uuid|pssh|meta|udta|mfra)$/;
    const onBox = (tr, name, b) => {
      if (name === 'ftyp') tr.ftyp = b;
      else if (name === 'moov') {
        const init = new Uint8Array((tr.ftyp ? tr.ftyp.length : 0) + b.length);
        if (tr.ftyp) init.set(tr.ftyp);
        init.set(b, init.length - b.length);
        tr.info = readInit(init, tr); tr.init = init; tr.moof = null;
        if (tr.kind === 'a') hush = 0;                     // 음성을 바꾼 뒤 새 머리가 옴 → 여기부터 새 음성
        if (tr.info && tr.info.enc) locked();
      } else if (name === 'moof') tr.moof = b;
      else if (name === 'mdat' && tr.moof && tr.info) {
        const moof = tr.moof;
        tr.moof = null;
        keep(tr, readMoof(moof, tr.info), [moof, b]);
      }
    };
    const locked = () => fail('보호된(DRM) 영상이라 받을 수 없음');
    const glue = list => { const o = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let p = 0; list.forEach(x => { o.set(x, p); p += x.length; }); return o; };
    // 이 영상의 조각인지: 광고도 같은 형식·같은 시각(0초부터)으로 오므로, 조각이 든 통(MediaSource)의 전체 길이로 가려냄
    // (길이가 아직 정해지지 않았으면 잠깐 들고 있다가 정해진 뒤 판단. 2초 안에 정해지지 않으면 받아들임)
    const keep = (tr, t, bytes) => {
      lastFrag = Date.now();
      if (!t || t[1] <= t[0] || (S.audio && tr.kind === 'v') || (tr.kind === 'a' && lastFrag < hush) || over()) return;
      const one = { tr, info: tr.info, init: tr.init, t, bytes, voice }, settle = last => {
        const len = tr.ms.duration, want = expect;
        if (!(len > 0) && !last) return false;
        if (isAd(Y.box()) || (want && len > 0 && isFinite(len) && Math.abs(len - want) > 5)) seen.other++; else store(one);
        return true;
      };
      if (!settle()) setTimeout(() => { if (!settle()) setTimeout(() => settle(true), 1500); }, 500);
    };
    // 조각 하나 저장. t = [시작ms, 끝ms]
    const store = ({ tr, info, init, t, bytes, voice: say }) => {
      const now = Date.now();
      if (over()) return;
      const f = fmt(tr.kind, `${info.size}.${info.hash}${tr.kind === 'a' ? '.' + say : ''}`);
      f.at = now;
      if (!f.init) { f.init = true; put([tr.kind, f.key, -1, -1], init); }
      if (!mark(f, t[0], t[1])) return;
      const all = glue(bytes);
      seen.frag++; state.bytes += all.length;
      put([tr.kind, f.key, t[0], t[1]], all);
    };
    // WebM (VP9·AV1·Opus): 머리(EBML·Info·Tracks) + 조각(Cluster)
    const SEG = [0x18, 0x53, 0x80, 0x67, 1, 255, 255, 255, 255, 255, 255, 255];                 // 길이를 정하지 않은 Segment 머리
    const vint = (b, o, e, id) => {                        // → [값, 차지한 바이트, 길이 모름] (아직 덜 왔으면 null)
      if (o >= e) return null;
      let n = 1;
      while (n < 9 && !(b[o] & (256 >> n))) n++;
      if (n > 8) return [-1, 1];
      if (o + n > e) return null;
      let v = id ? b[o] : b[o] & ((256 >> n) - 1), full = !id && v === (256 >> n) - 1;
      for (let i = 1; i < n; i++) { v = v * 256 + b[o + i]; full = full && b[o + i] === 255; }
      return [v, n, full];
    };
    const ebml = (b, s, e) => {                            // 안쪽 요소들 → { ID: [[시작, 끝], …] }
      const out = {};
      while (s < e) {
        const i = vint(b, s, e, true), n = i && vint(b, s + i[1], e);
        if (!n || i[0] < 0) break;
        const o = s + i[1] + n[1], z = n[2] ? e : Math.min(e, o + n[0]);
        (out[i[0]] = out[i[0]] || []).push([o, z]);
        s = z;
      }
      return out;
    };
    const uint = (b, r) => { let v = 0; if (r) for (let i = r[0]; i < r[1]; i++) v = v * 256 + b[i]; return v; };
    const feedWebm = tr => {
      const b = tr.b, first = x => (x || [])[0];
      let at = 0;
      for (;;) {
        const i = vint(b, at, tr.n, true), z = i && vint(b, at + i[1], tr.n);
        if (!z) break;
        const id = i[0], o = at + i[1] + z[1], e = o + z[0];
        if (id === 0x18538067) { at = o; continue; }       // Segment: 안으로 들어감
        if (id < 0 || z[2] || z[0] > 1 << 28) { seen.bad++; at = tr.n; break; }
        if (e > tr.n) break;
        if (id === 0x1A45DFA3) { tr.head = [b.slice(at, e), new Uint8Array(SEG)]; tr.info = null; }
        else if (id === 0x1549A966 && tr.head) { tr.scale = uint(b, first(ebml(b, o, e)[0x2AD7B1])) || 1e6; tr.head.push(b.slice(at, e)); }
        else if (id === 0x1654AE6B && tr.head) {
          const t = ebml(b, ...(first(ebml(b, o, e)[0xAE]) || [0, 0])), v = t[0xE0] ? ebml(b, ...t[0xE0][0]) : {};
          const enc = (t[0x6D80] || []).some(r => (ebml(b, ...r)[0x6240] || []).some(q => ebml(b, ...q)[0x5035]));
          tr.init = glue(tr.head.concat(b.slice(at, e))); tr.head = null;
          tr.info = { size: tr.kind === 'v' ? `${uint(b, first(v[0xB0]))}x${uint(b, first(v[0xBA]))}` : '0', hash: 'w' + hashOf(tr.init), one: uint(b, first(t[0x23E383])) / 1e6 };
          if (tr.kind === 'a') hush = 0;
          if (enc) locked();
        } else if (id === 0x1F43B675 && tr.info) {         // Cluster: 묶음 시각 + 안쪽 조각들의 시각
          const c = ebml(b, o, e), t0 = uint(b, first(c[0xE7])), ms = (tr.scale || 1e6) / 1e6;
          const rel = r => { const p = r[0] + vint(b, r[0], r[1])[1]; return ((b[p] << 8 | b[p + 1]) << 16) >> 16; };
          const ts = (c[0xA3] || []).concat((c[0xA0] || []).map(g => first(ebml(b, ...g)[0xA1])).filter(Boolean)).map(rel).sort((x, y) => x - y);
          if (ts.length) {
            const last = ts[ts.length - 1], one = ts.length > 1 ? (last - ts[0]) / (ts.length - 1) * ms : tr.info.one || 20;
            keep(tr, [Math.round((t0 + ts[0]) * ms), Math.round((t0 + last) * ms + one)], [b.slice(at, e)]);
          }
        }
        at = e;
      }
      if (at) { b.copyWithin(0, at, tr.n); tr.n -= at; }
    };
    const feed = (tr, u8) => {                             // 조각은 아무 데서나 잘려 올 수 있음 → 상자가 다 모이면 처리
      if (tr.n + u8.length > tr.b.length) { const nb = new Uint8Array(Math.max(tr.b.length * 2, tr.n + u8.length)); nb.set(tr.b.subarray(0, tr.n)); tr.b = nb; }
      tr.b.set(u8, tr.n); tr.n += u8.length;
      if (tr.webm) return feedWebm(tr);
      let at = 0;
      while (tr.n - at >= 8) {
        let size = u32(tr.b, at);
        const name = cc(tr.b, at + 4);
        if (size === 1) { if (tr.n - at < 16) break; size = u64(tr.b, at + 8); }
        if (!BOX.test(name) || size < 8 || size > 1 << 28) { seen.bad++; at = tr.n; tr.moof = null; break; }
        if (tr.n - at < size) break;
        onBox(tr, name, tr.b.slice(at, at + size));
        at += size;
      }
      if (at) { tr.b.copyWithin(0, at, tr.n); tr.n -= at; }
    };
    const watch = (sb, type, ms) => {
      const tr = { ms, kind: '', b: new Uint8Array(1 << 20), n: 0, moof: null, ftyp: null, info: null, init: null };
      const setType = t => { tr.kind = /^video\//i.test(t) ? 'v' : /^audio\//i.test(t) ? 'a' : ''; tr.webm = /webm/i.test(t); if (tr.webm) seen.webm++; tr.n = 0; tr.moof = null; };
      setType(String(type)); seen.sb++;
      const append = sb.appendBuffer, abort = sb.abort, change = sb.changeType;
      sb.appendBuffer = function (d) {
        const r = append.call(sb, d);                      // 가득 차서 거절되면(예외) 플레이어가 다시 넘기므로 그때 저장
        try { if (tr.kind && !over()) feed(tr, d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength)); } catch (e) { seen.bad++; }
        return r;
      };
      sb.abort = function () { tr.n = 0; tr.moof = null; return abort.call(sb); };
      if (change) sb.changeType = function (t) { setType(String(t)); return change.call(sb, t); };
    };

    // ----- Safari에 끼어들기: 조각을 넘기는 곳, 그리고 어디서나 재생되는 형식(H.264·AAC)만 재생할 수 있다고 알림 -----
    // 그 형식으로 오지 않으면 단계를 넓힘: 0 = H.264·AAC만 → 1 = AV1·HEVC도 (MP4) → 2 = 모두 (WebM까지)
    const Ms = [window.MediaSource, window.ManagedMediaSource].filter(Boolean), owners = new Set();
    const HIDE = [/webm|vp0?[89]|opus|av01|ac-3|ec-3|hev1|hvc1|dvh/i, /webm|vp0?[89]|opus|ac-3|ec-3/i][S.level || 0], no = t => !off && !!HIDE && HIDE.test(String(t || ''));
    Ms.forEach(M => {
      const ok = M.isTypeSupported;
      try { M.isTypeSupported = t => !no(t) && ok.call(M, t); } catch (e) {}
      try { Object.defineProperty(M, 'canConstructInDedicatedWorker', { value: false, configurable: true }); } catch (e) {}
      let P = M.prototype;
      while (P && !Object.prototype.hasOwnProperty.call(P, 'addSourceBuffer')) P = Object.getPrototypeOf(P);
      if (P) owners.add(P);
    });
    owners.forEach(P => {
      const add = P.addSourceBuffer;
      P.addSourceBuffer = function (type) { const sb = add.call(this, type); if (off) return sb; made++; try { watch(sb, type, this); } catch (e) { seen.bad++; } return sb; };
    });
    const can = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (t) { return no(t) ? '' : can.call(this, t); };
    const mc = navigator.mediaCapabilities;
    if (mc && mc.decodingInfo) {
      const di = mc.decodingInfo.bind(mc);
      try { mc.decodingInfo = c => (no(((c && c.video) || {}).contentType) || no(((c && c.audio) || {}).contentType) ? Promise.resolve({ supported: false, smooth: false, powerEfficient: false }) : di(c)); } catch (e) {}
    }

    // ----- 진행 -----
    const from = made, born = Date.now(), WAIT = window.__krCapWait || 20000;
    let ready = false, D = 0, qSet = false, voiceSet = false, rounds = 0, lastMove = Date.now(), lastNew = Date.now(), lastHop = 0, lastCount = -1, nudged = 0, awayAt = 0, lastSec = 0, tailAt = 0, blockedAt = 0, lastTry = 0, begun = Date.now();
    const gap = (from, tail = 1300) => {                   // 영상·소리 중 하나라도 비어 있는 첫 자리
      const m = [S.audio ? null : missing(main('v'), from, D, tail), missing(main('a'), from, D, tail)].filter(x => x !== null);
      return m.length ? Math.min(...m) : null;
    };
    const load = sec => {                                  // 플레이어를 그 자리부터 새로 시작 (이미 버린 구간도 다시 받음)
      rounds++; qSet = false; voiceSet = false; nudged = 0; lastMove = Date.now(); lastHop = Date.now() + 1500;
      if (!has('loadVideoById') || S.noLoad) return again(S.level);
      const n = seen.sb;
      call('loadVideoById', { videoId: S.vid, startSeconds: Math.max(0, Math.floor(sec)) });
      setTimeout(() => { if (!over() && seen.sb === n && Date.now() - lastFrag > 3500) { S.noLoad = true; again(S.level); } }, 4000);      // 듣지 않으면 새로고침
    };
    // 이어받기: 지난번에 받아 둔 조각의 시간대를 읽어 옴
    run('readonly', s => s.getAllKeys(IDBKeyRange.bound([YID, []], [YID, [[]]]))).then(keys => {
      keys.forEach(([, [kind, key, a, b]]) => { const f = fmt(kind, key); if (a < 0) f.init = true; else mark(f, a, b); });
      state.bytes = S.bytes || 0;
    }).catch(() => {}).then(() => { ready = true; });
    const finish = (v, a) => {
      if (writing) return;
      const last = f => { const s = spans(f); return s[s.length - 1][1] / 1000; };
      Y.pause();
      report({ st: 'done', p: 1, v: v ? v.key : '', a: a.key, q: v ? v.h : 0, dur: Math.min(...[v, a].filter(Boolean).map(last)), info: about(call('getPlayerResponse')) });
    };
    const LEVEL = { 2160: 'hd2160', 1440: 'hd1440', 1080: 'hd1080', 720: 'hd720', 480: 'large', 360: 'medium', 240: 'small', 144: 'tiny' };
    const step = () => {
      if (over() || !root()) return;
      if (!root().dataset.krCap) report({});               // 시작했음을 web-save에 알림
      if (!ready) return;
      if (hop && made === from && Date.now() - born < 7500) return;      // 다음 곡으로 막 넘어가는 중 (앞 곡이 아직 남아 있음)
      if (leavingAt) return;
      const p = Y.box(), v = Y.video(), now = Date.now(), I = Y.about(v);
      if (I.dur) expect = I.dur;
      if (I.no) { if (now - born > 8000) fail('YouTube가 재생을 허락하지 않음: ' + I.no); return; }
      if (I.id && I.id !== S.vid) {                        // 다른 영상으로 넘어감
        awayAt = awayAt || now;
        if (D && now - awayAt > 1000 && rounds <= 12) { awayAt = 0; load(gap(0) || 0); }     // 원래 영상으로 되돌림
        else if (now - awayAt > 30000) fail('영상 정보를 받지 못함');
        return;
      }
      awayAt = 0;
      if (I.live) return fail('실시간 방송은 받을 수 없음 (끝난 뒤 다시 시도)');
      if (v && v.mediaKeys) return locked();
      // 광고 중에는 기다림 (건너뛰기만 누름). 광고 표시의 이름이 바뀌어도, 재생 중인 것의 길이가 이 영상보다 뚜렷이 짧으면 광고로 봄
      if (isAd(p) || (v && I.dur && v.duration > 0 && v.duration < I.dur - 5)) {
        (p || document).querySelectorAll(RULES.adSkip).forEach(b => b.click());
        lastMove = lastNew = begun = now; report({ ad: true });
        if (v && v.paused) v.play().catch(() => report({ tap: true }));
        return;
      }
      state.ad = false;
      // 이 형식으로는 영상이나 소리가 오지 않음 → 허용 형식을 한 단계 넓혀 다시 엶
      if (now - begun > WAIT && !state.tap && !reallyHidden() && (!main('a') || (!S.audio && !main('v')))) {
        if ((S.level || 0) < 2) return again((S.level || 0) + 1);
        return fail(v ? '플레이어가 조각을 넘기지 않음 → YouTube 재생 방식이 바뀐 것 같음' : 'YouTube 화면이 열리지 않음 → 인터넷을 확인하고 다시 시도');
      }
      D = I.dur;
      if (v && D && Math.abs(v.duration - D) < 3) D = v.duration;   // 정확한 길이 (영상 정보에는 초 단위로만 적혀 있음)
      if (!v || !D) return;
      const src = v.currentSrc || '';
      if (/^https?:/.test(src)) { Y.pause(); return report({ st: 'url', u: src, dur: D }); }   // 주소로 재생하는 기기 → web-save가 그 주소로 받음
      Y.mute(v);
      const t = v.currentTime;
      if (t > D - 1.2 && !v.paused) Y.pause();        // 끝까지 재생하면 다음 영상으로 넘어가 버림 → 끝 앞에서 멈춰 둠
      else if (v.paused && t < D - 1.5 && now - lastHop > 300) {
        if (!src && now - born > 7000 && !state.tap && !seen.sb) report({ tap: true });
        // iPhone이 자동 재생을 막아도(저전력 모드) 플레이어는 멈춘 채로 조각을 받음 → 그대로 진행하고,
        // 8초 동안 새 조각이 하나도 오지 않을 때만 '시작' 버튼을 보여 줌
        if (state.tap === false && now - blockedAt > 8000 && now - lastNew > 8000 && blockedAt) report({ tap: true });
        const r = ((src && !blockedAt) || now - lastTry > 3000) && Y.play(v);   // (src가 없으면 아직 불러오지 않은 상태)
        if (r !== false) lastTry = now;
        if (r) { r.then(() => { blockedAt = 0; if (state.tap) report({ tap: false }); }, e => { if (e.name === 'NotAllowedError') blockedAt = blockedAt || now; }); }
      }
      // 화질 고정 (한 번), 원래 음성 고르기 (한 번)
      const lv = (call('getAvailableQualityLevels') || []).filter(q => q !== 'auto');
      if (!qSet && lv.length) {
        const hs = Object.keys(LEVEL).map(Number).sort((x, y) => y - x), want = S.audio ? 144 : S.q || 1080;
        const q = hs.filter(h => lv.includes(LEVEL[h]));
        const h = q.find(x => x <= want) || q[q.length - 1];
        if (h) call('setPlaybackQualityRange', LEVEL[h], LEVEL[h]);
        qSet = true;
      }
      if (!voiceSet && v.readyState > 0) {
        voiceSet = true;
        const ts = call('getAvailableAudioTracks') || [], cur = call('getAudioTrack');
        const orig = ts.length > 1 && setting('origAudio') && ts.find(t => t.isOriginalTrack === true);
        const id = t => String((t && t.id) || '').replace(/[^\w.-]/g, '').slice(0, 24);
        if (orig && cur && cur.id !== orig.id) { call('setAudioTrack', orig); hush = now + 6000; voice = id(orig); } else if (ts.length > 1) voice = id(cur);
      }
      // 어디까지 받았나
      const V = S.audio ? null : main('v'), A = main('a');
      const got = f => (f ? Math.min(1, f.sum / 1000 / D) : 0), pr1 = S.audio ? got(A) : Math.min(got(V), got(A));
      const sec = Math.floor(now / 400);
      if (sec !== lastSec) { lastSec = sec; report({ st: 'rec', p: pr1, q: V ? V.h : 0 }); }
      const count = seen.frag;
      if (count !== lastCount) { lastCount = count; lastMove = lastNew = now; nudged = 0; if (state.tap) report({ tap: false }); }
      const hole = gap(0);
      if (hole === null) {                                 // 빈 곳 없음. 맨 끝 1초 남짓만 덜 왔으면 끝 가까이로 가서 잠깐 더 기다려 봄
        if (gap(0, 150) === null) return finish(V, A);
        if (!tailAt) { tailAt = now; if (t < D - 4) Y.seek(D - 3); }
        if (now - Math.max(tailAt, lastFrag) > 3000) finish(V, A);
        return;
      }
      if (S.audio && hole > D - 3.2 && rounds > 0 && now - lastFrag > 3000) return finish(V, A);      // 소리가 화면보다 조금 먼저 끝나는 곡
      if (writing > 48 << 20 || now < lastHop) return;     // 저장이 밀리면 기다림
      let ahead = t;                                       // 플레이어가 이미 받아 둔 끝
      for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= t + 0.3 && v.buffered.end(i) > t) ahead = v.buffered.end(i);
      const next = gap(Math.max(0, t - 0.2));
      // 여기부터 끝까지는 더 올 것이 없음 → 앞쪽의 빈 곳으로 (플레이어가 버린 자리면 옮기기만 해도 다시 받고, 아직 쥐고 있으면 새로 시작)
      if (next === null || v.ended || (ahead > D - 0.5 && next < ahead - 0.3)) {
        if (now - lastFrag < 1500) return;
        if (rounds > 12) return fail(V && V.h ? '화질이 자꾸 바뀌거나 빠지는 곳이 있음 → 더 낮은 화질로 다시 시도' : '빠지는 곳이 있음 → 다시 시도하면 이어받음');
        let held = false;
        for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= hole + 0.2 && v.buffered.end(i) > hole + 0.2) held = true;
        if (held || v.ended) return load(hole > 1 ? hole - 0.5 : 0);
        rounds++; lastHop = now + 1500; return Y.seek(hole);
      }
      if (now - lastMove > 12000) {                   // 새 조각이 오지 않음: 자리를 살짝 옮겨 다시 요청 → 플레이어 새로 시작 → 포기
        if (reallyHidden()) { lastMove = lastNew = now; return; }   // 화면이 꺼져 있거나 다른 앱 → 돌아오면 계속
        nudged++; lastMove = now;
        if (rounds > 12 || now - lastNew > 60000) return fail('YouTube가 조각을 더 보내지 않음 → 잠시 뒤 다시 시도하면 이어받음');
        if (nudged % 2) { lastHop = now + 1000; Y.seek(Math.max(0, next - 1)); } else load(next);
      } else if (next > ahead + 1) { lastHop = now + 700; Y.seek(next - 0.3); }             // 이미 받아 둔 구간은 건너뜀
      else if (ahead - t > 4 && t < D - 4) { lastHop = now + 250; Y.seek(Math.min(ahead - 1.5, D - 3)); }
    };
    const beat = setInterval(() => { try { step(); } catch (e) { seen.err = e.message; if (Date.now() - lastMove > 60000) fail('받는 중 오류: ' + e.message); } }, 200);
    // 여러 곡 받기: 페이지를 다시 열지 않고 같은 플레이어에서 다음 곡으로 (빠르고, 데이터를 덜 쓰고, YouTube에 부담을 덜 줌). 듣지 않으면 그 곡의 페이지를 엶
    if (hop) {
      const page = () => { off = true; clearInterval(beat); location.replace(`/watch?v=${S.vid}&t=0`); };
      if (!has('loadVideoById')) page();
      else { call('loadVideoById', { videoId: S.vid, startSeconds: 0 }); setTimeout(() => { if (!over() && made === from) page(); }, 7000); }
    }
    // 화면을 누른 순간: iPhone이 자동 재생을 막은 경우(저전력 모드 등) 시작시킴 · 멈춤 명령
    window.addEventListener('kr-cap-cmd', () => {
      const c = root().dataset.krCapCmd, v = Y.video();
      if (c === 'play' && v) { v.muted = true; call('playVideo'); const r = v.play(); if (r) r.then(() => report({ tap: false }), () => {}); }
      if (c === 'stop' && !over()) { report({ st: 'err', msg: '멈춤' }); Y.pause(); }
    });
    // 보통 화면으로: 보던 자리·평소 화질·소리로 되돌리고 멈춰 둠
    return light => {
      off = true; clearInterval(beat);
      if (light) return;
      delete root().dataset.krCap;
      const want = MUSIC ? 'auto' : localStorage.getItem('krQuality') || 'small', lv = call('getAvailableQualityLevels') || [];
      if (MUSIC) call('setPlaybackQualityRange', 'auto', 'auto');
      if (want !== 'auto' && lv.length) { const q = pickQuality(want, lv); call('setPlaybackQualityRange', q, q); }
      Y.seek(S.at || 0); Y.pause();
      if (has('unMute')) call('unMute'); else if (Y.video()) Y.video().muted = false;
    };
  };

  // 영상 정보에서 곡 정보로 쓸 것만 (음반사가 올린 곡은 설명에 곡·가수·앨범이 정해진 모양으로 적혀 있음)
  const about = r => { const d = (r && r.videoDetails) || {}, t = d.shortDescription || ''; return { vid: d.videoId || '', title: d.title || '', author: d.author || '', desc: /Auto-generated by YouTube\.\s*$/.test(t) ? t : '' }; };

  // ================= 2. 화질 고르기 =================
  // 원하는 화질이 없으면 바로 위 화질(예: 240p 없으면 360p), 그것도 없으면 바로 아래 화질
  const ORDER = ['tiny', 'small', 'medium', 'large', 'hd720', 'hd1080', 'hd1440', 'hd2160'];
  const pickQuality = (want, levels) => {
    if (levels.includes(want)) return want;
    const wi = ORDER.indexOf(want);
    const known = levels.filter(l => ORDER.indexOf(l) >= 0).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
    return known.find(l => ORDER.indexOf(l) > wi) || known[known.length - 1] || levels[0];
  };

  // ================= 3. 명령 실행 (yt-main → YouTube 플레이어) =================
  // yt-main이 <html data-kr-cmd>에 명령을 적고 'kr-cmd' 신호를 보내면 즉시 실행.
  // 신호는 같은 순간에 전달되므로, 화면을 누른 순간 보낸 명령(소리 켜기·화질 변경)도 iOS가 허락함.
  // 새 영상의 화질은 yt-main이 저장한 YouTube '선호 화질'로 YouTube가 스스로 정함 →
  // 재생 시작 직후 화질을 바꾸지 않으므로 자동재생이 끊기지 않음. (재생 중 바꾸면 iOS가 재생을 멈춤)
  const markReady = () => { if (root()) { root().dataset.krPage = '1'; root().dataset.krVerPage = VERSION; } else setTimeout(markReady, 10); };   // yt-main에게 '이 스크립트 동작 중'임을 알림
  markReady();
  // 받기 전용 화면에서는 아래 시청 기능(watching)을 쓰지 않다가, 받기가 끝나면 새로고침 없이 그 자리에서 보통 화면으로 돌아옴
  // (페이지를 옮기지 않아야 Safari가 아직 저장 중인 파일이 끊기지 않음)
  const watching = () => {
  // YouTube 화면 부품이 쥐고 있는 자료에서 곡을 읽음 (읽기만 함). 자료의 항목 이름은 'videoId' 하나만 씀: 첫 글 = 제목, 둘째 글 = 가수, 0:00 모양 = 길이
  // 부품 이름이 바뀌었으면 자료를 가진 모든 부품을 살펴봄
  const songsIn = (sel, shown) => {
    const hold = e => { const d = e.data || (e.__data && e.__data.data); return d && typeof d === 'object' ? d : null; };
    const read = d => {
      let n = 0; const txt = [], ids = new Set();
      const walk = (o, depth) => {
        if (!o || typeof o !== 'object' || depth > 9 || ++n > 1500) return;
        if (typeof o.videoId === 'string' && /^[\w-]{11}$/.test(o.videoId)) ids.add(o.videoId);
        if (Array.isArray(o.runs)) return void txt.push(o.runs.map(r => r.text || '').join(''));
        if (typeof o.simpleText === 'string') return void txt.push(o.simpleText);
        for (const k in o) if (!/^(menu|thumbnail|trackingParams|accessibility)/.test(k)) walk(o[k], depth + 1);
      };
      walk(d, 0);
      const t = txt.map(x => x.trim()).filter(Boolean), dur = t.find(x => /^\d{1,2}(:\d\d){1,2}$/.test(x)) || '', rest = t.filter(x => x !== dur && !/^\d+$/.test(x));
      return ids.size && ids.size < 4 && rest[0] ? { vid: [...ids][0], title: rest[0], artist: (rest[1] || '').split(' • ')[0], dur } : null;
    };
    const see = e => hold(e) && (!shown || (e.getClientRects().length > 0 && !e.closest(RULES.musicPage)));          // (지난 화면이 숨은 채 남아 있을 수 있음)
    let es = [...document.querySelectorAll(sel)].filter(see);
    if (!es.length) es = [...document.querySelectorAll('*')].filter(e => e.localName.includes('-') && see(e));   // (곡이 여럿 든 상자는 read가 거름)
    const box = new Map(), out = new Map();
    es.forEach(e => { let s = null; try { s = read(hold(e)); } catch (x) {} if (!s || out.has(s.vid)) return; if (!box.has(e.parentElement)) box.set(e.parentElement, box.size); out.set(s.vid, Object.assign(s, { g: box.get(e.parentElement) })); });
    return [...out.values()].slice(0, 500);
  };
  document.addEventListener('kr-cmd', () => {
    const p = player(), v = document.querySelector('video');
    try {
      switch (root().dataset.krCmd) {
        case 'play':   play(); break;
        case 'pause':  pause(); break;
        case 'nope':   { const id = root().dataset.krArg; nope(JSON.parse(id)).catch(() => 'fail').then(x => { root().dataset.krNoped = x; document.dispatchEvent(new Event('kr-noped')); }); break; }
        case 'next':   { const n = MUSIC && document.querySelector(RULES.musicNext); if (n) n.click(); else if (p && p.nextVideo) p.nextVideo(); break; }
        // 위치 이동은 반드시 YouTube 자체 기능으로 (영상에 직접 이동시키면 YouTube가 새 구간을 못 불러와 멈춤)
        case 'seek':   if (p && p.seekTo) p.seekTo(+root().dataset.krArg, true); break;
        case 'speed':  if (p && p.setPlaybackRate) p.setPlaybackRate(+root().dataset.krArg); break;
        case 'unmute':
          if (p && p.isMuted && p.isMuted()) { p.unMute(); if (p.setVolume) p.setVolume(100); }
          else if (v && v.muted) v.muted = false;
          break;
        case 'info': {      // ⬇ 받기 창용: 제목·길이·화질별 크기 (영상 정보에 적힌 값을 읽기만 함)
          const r = (p && p.getPlayerResponse && p.getPlayerResponse()) || {}, d = r.videoDetails || {}, by = {};
          let snd = 0;
          ((r.streamingData || {}).adaptiveFormats || []).forEach(f => {
            const n = +f.contentLength || (+f.averageBitrate || +f.bitrate || 0) * (+d.lengthSeconds || 0) / 8;
            if (/mp4a/.test(f.mimeType)) snd = Math.max(snd, n);
            else if (/avc1/.test(f.mimeType)) { const h = parseInt(f.qualityLabel) || f.height; if (h) by[h] = Math.max(by[h] || 0, n); }
          });
          const song = songs[d.videoId], cat = (((r.microformat || {}).playerMicroformatRenderer) || {}).category || '';
          root().dataset.krInfo = JSON.stringify({ ...about(r), dur: +d.lengthSeconds || 0, live: !!d.isLive, by, snd, song: song && !song.many ? song : null,
            music: !!song || cat === 'Music' || /( - Topic|VEVO)$/.test(d.author || '') || location.hostname.startsWith('music.') });
          break;
        }
        case 'songs':       // 여러 곡 받기: 재생 대기열, 또는 화면의 링크에서 곡을 읽지 못했을 때
          root().dataset.krSongs = JSON.stringify(root().dataset.krArg === 'queue' ? songsIn(RULES.musicQueue) : songsIn(RULES.musicRow, true));
          break;
        case 'quality': {   // 화질 버튼을 누른 순간에만
          const want = localStorage.getItem('krQuality') || 'small';
          const levels = p && p.getAvailableQualityLevels ? p.getAvailableQualityLevels() : [];
          if (want !== 'auto' && levels && levels.length && p.setPlaybackQualityRange) {
            const q = pickQuality(want, levels);
            p.setPlaybackQualityRange(q, q);
          }
          break;
        }
      }
    } catch (e) {}
  });

  // ================= 4. 잠금 화면·제어 센터 버튼 연결 (Media Session) =================
  // iPhone 잠금 화면의 ▶ / ❚❚ / ⏭ / 이동 버튼을 YouTube 자체 기능에 직접 연결.
  // 제목·채널·썸네일도 알려 줘서 잠금 화면에 무엇이 재생 중인지 표시.
  const ms = navigator.mediaSession;
  const seekBy = sec => { const p = player(); if (p && p.seekTo) p.seekTo(Math.max(0, p.getCurrentTime() + sec), true); };
  const ACTIONS = {
    play, pause,
    nexttrack: () => {
      if (location.pathname.startsWith('/shorts/')) document.dispatchEvent(new Event('kr-next-short'));   // Shorts는 yt-main이 넘김
      else { const p = player(); if (p && p.nextVideo) p.nextVideo(); }
    },
    previoustrack: () => seekBy(-1e9),               // 처음으로
    seekbackward: d => seekBy(-((d && d.seekOffset) || 10)),
    seekforward: d => seekBy((d && d.seekOffset) || 10),
    seekto: d => { const p = player(); if (p && p.seekTo && d && d.seekTime >= 0) p.seekTo(d.seekTime, true); }
  };
  let msFor = '', tick = 0;
  const updateSession = (p, v) => {
    if (MUSIC || !ms || !p || !p.getVideoData) return;
    const data = p.getVideoData() || {}, id = data.video_id || '';
    // 영상이 바뀔 때(그리고 30초마다 한 번) 버튼 연결·제목을 다시 설정 → YouTube가 덮어써도 복구
    if (id && (id !== msFor || tick % 60 === 0)) {
      msFor = id;
      Object.entries(ACTIONS).forEach(([a, f]) => { try { ms.setActionHandler(a, f); st.ms = true; } catch (e) {} });
      try {
        ms.metadata = new MediaMetadata({ title: data.title || 'YouTube', artist: data.author || '',
          artwork: [{ src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' }] });
      } catch (e) {}
    }
    if (v) try { ms.playbackState = v.paused ? 'paused' : 'playing'; } catch (e) {}
    // 잠금 화면 진행 막대 (광고 중 제외, 2초마다)
    if (tick % 4 === 0 && ms.setPositionState && !isAd(p)) {
      const d = p.getDuration ? p.getDuration() : 0, t = p.getCurrentTime();
      if (d > 0 && isFinite(d)) try { ms.setPositionState({ duration: d, position: Math.min(Math.max(t, 0), d), playbackRate: (v && v.playbackRate) || 1 }); } catch (e) {}
    }
  };

  // ================= 4-2. 목록 게시일 모으기 =================
  // YouTube는 목록(특히 시청 화면 아래 관련 영상)에 게시일을 화면에 그리지 않지만, 받은 데이터 안에는 들어 있음
  // (publishedTimeText: '3주 전'). 처음 페이지 데이터와, 이후 YouTube가 목록을 더 불러올 때 받는 데이터에서 꺼내
  // <html data-kr-dates>에 { 영상ID: '3주 전' } 형태로 적어 둠 → yt-main이 목록에 표시. 추가 접속은 없음.
  const dates = {};
  let datesDirty = false;
  const collectDates = (o, depth = 0) => {
    if (!o || typeof o !== 'object' || depth > 60) return;
    if (typeof o.videoId === 'string' && o.publishedTimeText) {
      const t = o.publishedTimeText.simpleText || (o.publishedTimeText.runs || []).map(r => r.text).join('');
      if (t && dates[o.videoId] !== t) { dates[o.videoId] = t; datesDirty = true; }
    }
    for (const k in o) if (o[k] && typeof o[k] === 'object') collectDates(o[k], depth + 1);
  };
  // 곡 정보: 음악 영상 설명란의 '음악' 칸(곡·가수·앨범·표지). 한 곡짜리 영상만 (여러 곡을 이은 영상은 어느 곡인지 알 수 없음)
  const songs = {};
  const noteSong = j => {
    if (!j || !j.engagementPanels) return;
    const list = [], walk = (o, n) => {
      if (!o || typeof o !== 'object' || n > 30) return;
      if (o.videoAttributeViewModel) list.push(o.videoAttributeViewModel); else for (const k in o) walk(o[k], n + 1);
    };
    walk(j.engagementPanels, 0);
    const vid = ((j.currentVideoEndpoint || {}).watchEndpoint || {}).videoId || new URLSearchParams(location.search).get('v'), a = list[0];
    if (!vid || !a) return;
    const im = ((a.image || {}).sources || []).slice(-1)[0];
    songs[vid] = list.length > 1 ? { many: true } : { title: a.title, artist: a.subtitle, album: (a.secondarySubtitle || {}).content || '', art: (im && im.url) || '' };
  };
  // ================= 4-3. 채널 안 보기: 채널 주소와 YouTube의 '채널 추천 안함'·'관심 없음' 신호 =================
  // YouTube가 준 목록 자료를 읽어, 영상마다 채널과 ⋮ 메뉴에 들어 있는 신호(feedbackToken)를 짝지어 둠 (로그인했을 때만 들어 있음)
  // 상자 이름은 쓰지 않음: '영상 하나 + 신호'가 처음으로 함께 들어 있는 가장 작은 묶음을 그 영상의 것으로 봄 → 화면 틀이 바뀌어도 읽힘
  const handles = {}, signals = { v: {}, c: {} };   // handles: UC… → @이름, signals: 영상/채널 → { v: 관심 없음, c: 채널 추천 안함 }
  const noteChannels = o => {
    const NONE = { v: [], c: [], t: null, i: [], raw: null };
    const walk = (x, d) => {
      if (!x || typeof x !== 'object' || d > 70) return NONE;
      const r = { v: [], c: [], t: null, i: [], raw: null }, add = (l, y) => { if (!l.includes(y) && l.length < 3) l.push(y); };
      if (typeof x.videoId === 'string') add(r.v, x.videoId);
      if (typeof x.contentId === 'string' && /^[\w-]{11}$/.test(x.contentId)) add(r.v, x.contentId);
      if (typeof x.browseId === 'string' && x.browseId.startsWith('UC')) {
        add(r.c, x.browseId);
        const m = /^\/(@[^/?]+)/.exec(x.canonicalBaseUrl || ''); if (m) handles[x.browseId] = m[1];
      }
      ['iconType', 'imageName'].forEach(k => { if (typeof x[k] === 'string') add(r.i, x[k]); });
      for (const k in x) {
        if (k === 'feedbackEndpoint') { if (x[k] && typeof x[k].feedbackToken === 'string') r.raw = x[k].feedbackToken; continue; }   // (안쪽은 '실행 취소' 등 다른 신호라 보지 않음)
        if (!x[k] || typeof x[k] !== 'object') continue;
        const q = walk(x[k], d + 1);
        q.v.forEach(y => add(r.v, y)); q.c.forEach(y => add(r.c, y)); q.i.forEach(y => add(r.i, y));
        if (q.raw) r.raw = q.raw;
        if (q.t) r.t = Object.assign(r.t || {}, q.t);
      }
      if (r.raw && r.i.length) {                      // 메뉴 한 줄: 그림 이름으로 어느 신호인지 구분 (글자는 언어마다 달라 쓰지 않음)
        const kind = r.i.some(y => RULES.noChannel.includes(y)) ? 'c' : r.i.some(y => RULES.noVideo.includes(y)) ? 'v' : '';
        if (kind) r.t = Object.assign(r.t || {}, { [kind]: r.raw });
        r.raw = null; r.i = [];
      }
      if (r.t && r.v.length) {
        if (r.v.length === 1) signals.v[r.v[0]] = Object.assign(signals.v[r.v[0]] || {}, r.t);
        if (r.c.length === 1 && r.t.c) signals.c[r.c[0]] = { c: r.t.c };
        if (r.v.length > 1 || r.c.length) r.t = null;
      }
      return r;
    };
    try { walk(o, 0); } catch (e) {}
    [signals.v, signals.c, handles].forEach(m => { const k = Object.keys(m); if (k.length > 2000) k.slice(0, k.length - 1500).forEach(x => delete m[x]); });
  };
  // 지금 보는 영상의 채널 → <html data-kr-who> (플레이어가 가진 영상 정보에서)
  const publishWho = p => {
    const r = p.getPlayerResponse && p.getPlayerResponse(), d = r && r.videoDetails;
    if (!d || !d.videoId) return;
    const mf = (r.microformat || {}).playerMicroformatRenderer || {}, m = /\/(@[^/?]+)/.exec(mf.ownerProfileUrl || '');
    const who = JSON.stringify({ vid: d.videoId, c: d.channelId || '', n: d.author || '', h: handles[d.channelId] || (m && m[1]) || '' });
    if (root().dataset.krWho !== who) root().dataset.krWho = who;
  };
  // YouTube의 ⋮ 메뉴를 누른 것과 같은 신호를 보냄. 결과: data-kr-noped = ok(받아들임) | none(이 영상에는 신호가 없음·로그인 안 함) | fail
  const cookie = n => (document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]+)')) || [])[1];
  const nope = async ({ k, vid, c }) => {
    const t = (signals.v[vid] || {})[k] || (k === 'c' && (signals.c[c] || {}).c), cfg = n => { try { return window.ytcfg.get(n); } catch (e) { return undefined; } };
    if (!t || !cfg('INNERTUBE_CONTEXT')) return 'none';
    const H = { 'Content-Type': 'application/json', 'X-Goog-AuthUser': String(cfg('SESSION_INDEX') || 0), 'X-Origin': location.origin };
    const sid = cookie('SAPISID') || cookie('__Secure-3PAPISID');
    if (sid) {
      const ts = Math.floor(Date.now() / 1000), sum = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${ts} ${sid} ${location.origin}`));
      H.Authorization = `SAPISIDHASH ${ts}_${[...new Uint8Array(sum)].map(b => b.toString(16).padStart(2, '0')).join('')}`;
    }
    if (cfg('DELEGATED_SESSION_ID')) H['X-Goog-PageId'] = cfg('DELEGATED_SESSION_ID');
    const r = await origFetch.call(window, '/youtubei/v1/feedback?prettyPrint=false', { method: 'POST', credentials: 'include', headers: H,
      body: JSON.stringify({ context: cfg('INNERTUBE_CONTEXT'), feedbackTokens: [t], isFeedbackTokenUnencrypted: false, shouldMerge: false }) });
    const j = r.ok ? await r.json() : {};
    return (j.feedbackResponses || []).some(x => x.isProcessed) ? 'ok' : 'fail';
  };
  const publishDates = () => {
    if (!datesDirty) return;
    datesDirty = false;
    const keys = Object.keys(dates);
    if (keys.length > 500) keys.slice(0, keys.length - 500).forEach(k => delete dates[k]);   // 최근 500개만
    root().dataset.krDates = JSON.stringify(dates);
  };
  // 처음 페이지 데이터 (m.youtube.com은 글자로 들어 있다가 나중에 해석됨)
  let initTries = 0;
  const readInitial = !MUSIC && setInterval(() => {
    try {
      const d = window.ytInitialData;
      if (d) { const o = typeof d === 'string' ? JSON.parse(d) : d; collectDates(o); noteChannels(o); noteSong(o); publishDates(); clearInterval(readInitial); }
    } catch (e) {}
    if (++initTries > 20) clearInterval(readInitial);
  }, 500);
  // 이후 목록 데이터: YouTube가 받는 응답을 함께 읽기만 함 (응답 자체는 그대로 YouTube에 전달)
  const origFetch = window.fetch;
  if (!MUSIC) window.fetch = function (...args) {
    const p = origFetch.apply(this, args);
    try {
      const url = String(args[0] && args[0].url || args[0] || '');
      if (/\/youtubei\/v1\/(next|browse|search|reel\/)/.test(url)) {
        p.then(r => r.clone().json()).then(j => { collectDates(j); noteChannels(j); noteSong(j); publishDates(); }).catch(() => {});
      }
    } catch (e) {}
    return p;
  };

  // ================= 4-3. 자동 더빙 끄기 → 원래 음성 =================
  // YouTube가 AI 자동 더빙 음성을 기본으로 틀면, 영상마다 한 번 '원래 음성(isOriginalTrack)'으로 바꿈.
  // 바꾸는 순간 iPhone이 재생을 멈추는 경우가 있어, 재생 중이었다면 바로 다시 재생.
  let audioFor = '', audioTries = 0;
  const fixAudio = (p, v) => {
    if (!p.getAvailableAudioTracks || !p.setAudioTrack || !p.getVideoData || !setting('origAudio')) return;
    const id = (p.getVideoData() || {}).video_id || '';
    if (!id || !v || v.paused || isAd(p)) return;
    if (audioFor !== id) { audioFor = id; audioTries = 0; st.audio = ''; }
    if (audioTries > 5) return;                      // 이 영상은 처리 끝(또는 포기)
    audioTries++;
    const tracks = p.getAvailableAudioTracks() || [];
    const name = t => (t && (t.displayName || (t.getName && t.getName()))) || '';
    if (tracks.length < 2) { st.audio = 'single'; return; }   // 음성이 하나뿐 (더빙 없음)
    const orig = tracks.find(t => t.isOriginalTrack === true) || tracks.find(t => /original|원본|원래/i.test(name(t)));
    const cur = p.getAudioTrack && p.getAudioTrack();
    audioTries = 99;
    if (!orig) { st.audio = 'noorig'; return; }
    if (cur && cur.id === orig.id) { st.audio = 'orig'; return; }
    p.setAudioTrack(orig);
    st.audio = 'switched:' + name(cur).slice(0, 24);
    setTimeout(() => { if (v.paused) play(); }, 800);
  };

  // ================= 4-3-2. 자막 자동 켜기 (⚙에서 언어 선택, 기본 끔) =================
  // 고른 언어 자막(사람이 만든 것 우선, 없으면 자동 생성)을 켬. 그 언어가 없으면 첫 자막을 그 언어로 자동 번역.
  let capFor = '', capTries = 0;
  const fixCaptions = p => {
    const lang = settings().capLang || '';
    const id = (p.getVideoData && (p.getVideoData() || {}).video_id) || '';
    if (!id || isAd(p)) return;
    if (capFor !== id) { capFor = id; capTries = 0; st.cap = lang ? '' : 'off'; }
    if (!lang || capTries > 8 || !p.getOption || !p.setOption) return;
    capTries++;
    try { if (p.loadModule) p.loadModule('captions'); } catch (e) {}
    const list = (() => { try { return p.getOption('captions', 'tracklist') || []; } catch (e) { return []; } })();
    if (!list.length) { if (capTries > 8) st.cap = 'none'; return; }   // 자막 정보가 아직 없음 → 다음에 다시 (8초까지)
    const mine = list.filter(t => (t.languageCode || '').startsWith(lang));
    const pick = mine.find(t => t.kind !== 'asr') || mine[0];
    try {
      if (pick) { p.setOption('captions', 'track', { languageCode: pick.languageCode }); st.cap = 'on:' + (pick.displayName || pick.languageCode); }
      else { p.setOption('captions', 'track', { languageCode: list[0].languageCode, translationLanguage: { languageCode: lang } }); st.cap = 'translated:' + (list[0].displayName || list[0].languageCode); }
    } catch (e) { st.cap = 'fail'; }
    capTries = 99;
  };

  // ================= 4-4. 스폰서 구간 건너뛰기 (구간 정보는 yt-main이 받아 <html data-kr-sb>에 넣어 줌) =================
  // 영상 시간이 바뀔 때마다(초당 약 4번) YouTube 자체 시간으로 확인 → 구간에 들어서면 끝으로 이동 (반복 확인 없음)
  let sbSrc = '', sb = null;
  document.addEventListener('timeupdate', e => {
    if (e.target.tagName !== 'VIDEO' || e.target.paused) return;
    const src = root().dataset.krSb || '';
    if (src !== sbSrc) { sbSrc = src; try { sb = JSON.parse(src); } catch (err) { sb = null; } }
    const p = player();
    if (!sb || !sb.segs || !sb.segs.length || !p || !p.getCurrentTime || !p.getVideoData || isAd(p)) return;
    if ((p.getVideoData() || {}).video_id !== sb.id) return;
    const t = p.getCurrentTime();
    if (!(t > 0.5)) return;                            // 재생 시작 순간에는 끼어들지 않음
    const seg = sb.segs.find(([a, b]) => t >= a && t < b - 0.5);
    if (seg) { p.seekTo(seg[1], true); st.skips++; }
  }, true);

  // ================= 5. 상태 보고 (읽기만 함) =================
  // yt-main이 쓸 수 있도록 <html data-kr-*>에 적어 둠: 고를 수 있는 화질, 영상 기준 재생 시간·길이
  // (광고가 영상에 이어 붙어 있으면 <video>의 시간과 실제 영상 시간이 다르므로 YouTube가 알려주는 시간을 씀)
  setInterval(() => {
    const p = player();
    tick++;
    try {
      if (!p || !p.getCurrentTime) return;
      const lv = (p.getAvailableQualityLevels ? p.getAvailableQualityLevels() : []).filter(q => q !== 'auto').join(',');
      if (root().dataset.krQList !== lv) root().dataset.krQList = lv;   // yt-main 화질 메뉴에 이 영상의 화질만 표시
      root().dataset.krT = p.getCurrentTime();
      root().dataset.krD = p.getDuration ? p.getDuration() : 0;
      const v = p.querySelector('video') || document.querySelector('video');
      updateSession(p, v);
      // yt-main 채널별 속도용: 채널 이름과 '어느 영상의 채널인지'를 항상 함께 알림 (영상이 바뀌었는데 앞 채널이 남지 않게)
      const vd = (p.getVideoData && p.getVideoData()) || {}, ch = vd.author || '', vid = vd.video_id || '';
      if (vid && (root().dataset.krVid !== vid || root().dataset.krChan !== ch)) { root().dataset.krChan = ch; root().dataset.krVid = vid; }
      if (!MUSIC) publishWho(p);
      if (vid && vid !== st.vid) { st.vid = vid; st.skips = 0; }
      if (!MUSIC && tick % 2 === 0 && !document.hidden) { fixAudio(p, v); fixCaptions(p); }   // 1초마다, 화면이 보일 때만
      const stat = JSON.stringify(st);
      if (root().dataset.krStat !== stat) root().dataset.krStat = stat;
    } catch (e) {}
  }, 500);
  };
  if (FRAME && SAVE) {
    let end = capture(SAVE);
    window.addEventListener('kr-cap-next', () => {
      let S = null; try { S = JSON.parse(root().dataset.krNext); } catch (e) {}
      if (!S || !S.vid) return;
      end(true); delete root().dataset.krCap; keepSave(S); end = capture(S, true);
    });
  } else if (SAVE) { const end = capture(SAVE); document.addEventListener('kr-save-end', () => { end(); watching(); }, { once: true }); } else watching();
})();
