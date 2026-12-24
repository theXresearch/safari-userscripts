// ==UserScript==
// @name         YT Page
// @namespace    https://github.com/theXresearch/safari-userscripts
// @version      2026.12.24.1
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
  const VERSION = '2026.12.24.1';

  // ================= 1-2. 광고 미리 빼기 (uBlock·AdGuard의 json-prune 방식) =================
  // YouTube가 영상 정보와 함께 보내는 '광고 일정'(adPlacements·playerAds·adSlots)을 플레이어가 읽기 전에 지움
  // → 광고가 아예 예약되지 않음. (Shorts 사이 광고는 아래 isReelAd) 영상 자체에 붙여 보내는 광고(SSAP)는 못 빼므로 yt-main의 '건너뛰기'가 계속 대비.
  // 끄기: ⚙ 설정 → '광고 일정 미리 빼기' (YouTube가 광고 차단 경고를 띄우면 끄면 됨)
  const AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];
  // 설정(yt-main의 ⚙): localStorage krSet = { prune, origAudio, capLang, ... }
  const settings = () => { try { return JSON.parse(localStorage.getItem('krSet')) || {}; } catch (e) { return {}; } };
  const setting = k => settings()[k] !== false;                 // 켜고 끄는 항목 (기본 켜짐)
  // 작동 상태 (yt-main ⚙ 아래 '작동 상태'에 표시): <html data-kr-stat>
  const st = { prune: 0, pruneAt: 0, ms: false, vid: '', audio: '', skips: 0, cap: '', reelAds: 0 };
  const pruneOn = setting('prune') && (() => { try { return localStorage.getItem('krPrune') !== 'off'; } catch (e) { return true; } })();
  // Shorts 사이에 끼우는 광고: 다음에 볼 Shorts 목록(entries) 안에 '광고' 표시(adClientParams.isAd)를 달고 섞여 옴 → 목록에서 뺌
  const isReelAd = e => { const r = e && e.command && e.command.reelWatchEndpoint; return !!(r && r.adClientParams && r.adClientParams.isAd); };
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
      ('adPlacements' in o) || ('playerAds' in o) || ('adSlots' in o) || o.playerResponse || o.entries || o.reelWatchSequenceResponse || o.endpoint);
    const origParse = JSON.parse;
    JSON.parse = function (...a) { const o = origParse.apply(this, a); return looksLikePlayer(o) ? prune(o) : o; };
    if (typeof Response === 'function') {
      const origJson = Response.prototype.json;
      Response.prototype.json = function () { return origJson.call(this).then(o => (looksLikePlayer(o) ? prune(o) : o)); };
    }
  }

  const player = () =>
    document.querySelector(location.pathname.startsWith('/shorts/') ? '#shorts-player' : '#movie_player') ||
    document.querySelector('.html5-video-player');
  const isAd = p => p && p.classList && p.classList.contains('ad-showing');
  // 재생·정지는 YouTube 자체 기능으로 (영상을 직접 재생하면 YouTube가 '멈춘 상태'로 알고 다시 멈추는 경우가 있음)
  const play = () => { const p = player(), v = document.querySelector('video'); if (p && p.playVideo) p.playVideo(); else if (v) v.play().catch(() => {}); };
  const pause = () => { const p = player(), v = document.querySelector('video'); if (p && p.pauseVideo) p.pauseVideo(); else if (v) v.pause(); };

  // ================= 1-3. 받기 모드 (⬇를 눌러 연 '받기 전용 화면'에서만 동작) =================
  // iPhone YouTube는 영상 주소(M3U8)를 주지 않고, 플레이어가 조각을 받아 Safari에 넘겨 재생함(MediaSource).
  // → 받기 모드에서는 그 조각을 넘기는 순간 사본을 이 폰의 저장 공간(IndexedDB 'kw-save')에 넣음. 합치기·저장은 web-save가 함.
  //   · 빨리 받기: 받아 둔 데까지 재생 위치를 계속 앞으로 옮김 → 플레이어가 다음 조각을 바로 요청
  //   · 빠진 곳: 받은 시간대를 모두 적어 두고, 빈 곳이 없을 때만 끝냄. 중간에 닫혀도 다음에 빈 곳부터 이어받음
  //   · 보호된(DRM) 영상·실시간 방송은 받지 않음
  // 조각 자리: [작업ID + ':y', ['v'|'a', 형식, 시작ms, 끝ms]], 형식 머리(init)는 시작 -1. 진행 상황: <html data-kr-cap>
  const SAVE = (() => {
    try {
      const s = JSON.parse(sessionStorage.getItem('krSave'));
      return s && s.id && location.pathname === '/watch' && new URLSearchParams(location.search).get('v') === s.vid ? s : null;
    } catch (e) { return null; }
  })();
  const capture = S => {
    const state = { id: S.id, st: 'wait', p: 0, bytes: 0, q: 0, dur: 0, tap: false, msg: '' };
    let off = false;                                       // 받기를 마치고 보통 화면으로 돌아감 → 끼어들기를 모두 멈춤
    const over = () => off || /done|err|url/.test(state.st);
    const report = o => { Object.assign(state, o); if (root()) root().dataset.krCap = JSON.stringify(state); };
    const seen = { sb: 0, frag: 0, bad: 0, webm: 0 };      // 안 될 때 원인을 알 수 있게 (오류 글 끝에 붙임)
    const fail = msg => {
      if (over()) return;
      const v = document.querySelector('video'), src = v ? (v.currentSrc || '없음').split(':')[0] : '영상 없음';
      report({ st: 'err', msg: `${msg} [${src} · 묶음 ${seen.sb} · 조각 ${seen.frag}${seen.bad ? ' · 모르는 자료 ' + seen.bad : ''}${seen.webm ? ' · WebM' : ''}]` });
      try { player().pauseVideo(); } catch (e) {}
    };

    // ----- 저장 -----
    const YID = S.id + ':y';
    let db = null, noBlob = false, writing = 0;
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
        if (!noBlob) try { await run('readwrite', s => s.put(new Blob([bytes]), [YID, key])); return; } catch (e) { if (/quota/i.test(e.name)) throw e; noBlob = true; }
        await run('readwrite', s => s.put(bytes.buffer, [YID, key]));
      } catch (e) { fail('폰 저장 공간이 부족하거나 쓸 수 없음 → 공간을 비운 뒤 다시 시도'); } finally { writing -= bytes.length; }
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
    const readInit = (b, tr) => {                          // moov → 시간 단위, 크기, 형식 이름
      const moov = (kids(b, 0, b.length).moov || [])[0], trak = dig(b, moov, ['trak']), mdhd = dig(b, trak, ['mdia', 'mdhd']), stsd = dig(b, trak, ['mdia', 'minf', 'stbl', 'stsd']), trex = dig(b, moov, ['mvex', 'trex']);
      if (!mdhd || !stsd) return null;
      const e = stsd[0] + 8, name = cc(b, e + 4);
      let hash = 2166136261;
      for (let i = 0; i < b.length; i++) hash = Math.imul(hash ^ b[i], 16777619) >>> 0;
      return { ts: u32(b, mdhd[0] + (b[mdhd[0]] === 1 ? 20 : 12)) || 1, def: trex ? u32(b, trex[0] + 12) : 0, enc: /^enc/.test(name),
        size: tr.kind === 'v' ? `${b[e + 32] << 8 | b[e + 33]}x${b[e + 34] << 8 | b[e + 35]}` : '0', hash: hash.toString(36) };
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
    let voice = '', hush = 0, lastFrag = 0;           // voice = 지금 음성 트랙 (더빙과 원래 음성이 섞이지 않게)
    const BOX = /^(ftyp|styp|moov|moof|mdat|sidx|emsg|prft|free|skip|uuid|pssh|meta|udta|mfra)$/;
    const onBox = (tr, name, b) => {
      if (name === 'ftyp') tr.ftyp = b;
      else if (name === 'moov') {
        const init = new Uint8Array((tr.ftyp ? tr.ftyp.length : 0) + b.length);
        if (tr.ftyp) init.set(tr.ftyp);
        init.set(b, init.length - b.length);
        tr.info = readInit(init, tr); tr.init = init; tr.moof = null;
        if (tr.kind === 'a') hush = 0;                     // 음성을 바꾼 뒤 새 머리가 옴 → 여기부터 새 음성
        if (tr.info && tr.info.enc) fail('보호된(DRM) 영상이라 받을 수 없음');
      } else if (name === 'moof') tr.moof = b;
      else if (name === 'mdat' && tr.moof && tr.info) {
        const moof = tr.moof, t = readMoof(moof, tr.info), now = Date.now();
        tr.moof = null; lastFrag = now;
        if (!t || t[1] <= t[0] || (S.audio && tr.kind === 'v') || (tr.kind === 'a' && now < hush) || over()) return;
        const f = fmt(tr.kind, `${tr.info.size}.${tr.info.hash}${tr.kind === 'a' ? '.' + voice : ''}`);
        f.at = now;
        if (!f.init) { f.init = true; put([tr.kind, f.key, -1, -1], tr.init); }
        if (!mark(f, t[0], t[1])) return;
        const all = new Uint8Array(moof.length + b.length);
        all.set(moof); all.set(b, moof.length);
        seen.frag++; state.bytes += all.length;
        put([tr.kind, f.key, t[0], t[1]], all);
      }
    };
    const feed = (tr, u8) => {                             // 조각은 아무 데서나 잘려 올 수 있음 → 상자가 다 모이면 처리
      if (tr.n + u8.length > tr.b.length) { const nb = new Uint8Array(Math.max(tr.b.length * 2, tr.n + u8.length)); nb.set(tr.b.subarray(0, tr.n)); tr.b = nb; }
      tr.b.set(u8, tr.n); tr.n += u8.length;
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
    const watch = (sb, type) => {
      const tr = { kind: '', b: new Uint8Array(1 << 20), n: 0, moof: null, ftyp: null, info: null, init: null };
      const setType = t => { tr.kind = /^video\/mp4/i.test(t) ? 'v' : /^audio\/mp4/i.test(t) ? 'a' : ''; if (!tr.kind) seen.webm++; tr.n = 0; tr.moof = null; };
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

    // ----- Safari에 끼어들기: 조각을 넘기는 곳, 그리고 MP4에 담을 수 있는 형식(H.264·AAC)만 재생할 수 있다고 알림 -----
    const Ms = [window.MediaSource, window.ManagedMediaSource].filter(Boolean), owners = new Set();
    const no = t => !off && /webm|vp0?[89]|opus|av01|ac-3|ec-3|hev1|hvc1|dvh/i.test(String(t || ''));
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
      P.addSourceBuffer = function (type) { const sb = add.call(this, type); try { watch(sb, type); } catch (e) { seen.bad++; } return sb; };
    });
    const can = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (t) { return no(t) ? '' : can.call(this, t); };
    const mc = navigator.mediaCapabilities;
    if (mc && mc.decodingInfo) {
      const di = mc.decodingInfo.bind(mc);
      try { mc.decodingInfo = c => (no(((c && c.video) || {}).contentType) || no(((c && c.audio) || {}).contentType) ? Promise.resolve({ supported: false, smooth: false, powerEfficient: false }) : di(c)); } catch (e) {}
    }

    // ----- 진행 -----
    const born = Date.now();
    let ready = false, D = 0, qSet = false, voiceSet = false, rounds = 0, lastMove = Date.now(), lastNew = Date.now(), lastHop = 0, lastCount = -1, nudged = 0, awayAt = 0, lastSec = 0, tailAt = 0, blockedAt = 0, lastTry = 0;
    const gap = (from, tail = 1300) => {                   // 영상·소리 중 하나라도 비어 있는 첫 자리
      const m = [S.audio ? null : missing(main('v'), from, D, tail), missing(main('a'), from, D, tail)].filter(x => x !== null);
      return m.length ? Math.min(...m) : null;
    };
    const load = sec => {                                  // 플레이어를 그 자리부터 새로 시작 (이미 버린 구간도 다시 받음)
      rounds++; qSet = false; voiceSet = false; nudged = 0; lastMove = Date.now(); lastHop = Date.now() + 1500;
      player().loadVideoById({ videoId: S.vid, startSeconds: Math.max(0, Math.floor(sec)) });
    };
    // 이어받기: 지난번에 받아 둔 조각의 시간대를 읽어 옴
    run('readonly', s => s.getAllKeys(IDBKeyRange.bound([YID, []], [YID, [[]]]))).then(keys => {
      keys.forEach(([, [kind, key, a, b]]) => { const f = fmt(kind, key); if (a < 0) f.init = true; else mark(f, a, b); });
      state.bytes = S.bytes || 0;
    }).catch(() => {}).then(() => { ready = true; });
    const finish = (v, a) => {
      if (writing) return;
      const last = f => { const s = spans(f); return s[s.length - 1][1] / 1000; };
      try { player().pauseVideo(); } catch (e) {}
      report({ st: 'done', p: 1, v: v ? v.key : '', a: a.key, q: v ? v.h : 0, dur: Math.min(...[v, a].filter(Boolean).map(last)) });
    };
    const LEVEL = { 2160: 'hd2160', 1440: 'hd1440', 1080: 'hd1080', 720: 'hd720', 480: 'large', 360: 'medium', 240: 'small', 144: 'tiny' };
    const step = () => {
      if (over() || !root()) return;
      if (!root().dataset.krCap) report({});               // 시작했음을 web-save에 알림
      if (!ready) return;
      const p = document.querySelector('#movie_player'), v = p && p.querySelector('video'), now = Date.now();
      if (!p || !p.getPlayerResponse || !p.getVideoData) { if (now - born > 45000) fail('YouTube 화면이 열리지 않음 → 인터넷을 확인하고 다시 시도'); return; }
      const pr = p.getPlayerResponse() || {}, vd = pr.videoDetails || {}, ps = pr.playabilityStatus || {};
      if (ps.status && ps.status !== 'OK') { if (now - born > 8000) fail('YouTube가 재생을 허락하지 않음: ' + (ps.reason || ps.status)); return; }
      if (vd.videoId !== S.vid) {                          // 다른 영상으로 넘어감
        awayAt = awayAt || now;
        if (D && now - awayAt > 1000 && rounds <= 12) { awayAt = 0; load(gap(0) || 0); }     // 원래 영상으로 되돌림
        else if (now - awayAt > 30000) fail('영상 정보를 받지 못함');
        return;
      }
      awayAt = 0;
      if (vd.isLive || vd.isLiveContent && !(+vd.lengthSeconds > 0)) return fail('실시간 방송은 받을 수 없음 (끝난 뒤 다시 시도)');
      if (isAd(p)) {                                       // 광고 중에는 기다림 (건너뛰기만 누름)
        p.querySelectorAll('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button').forEach(b => b.click());
        lastMove = lastNew = now; report({ ad: true });
        if (v && v.paused) v.play().catch(() => report({ tap: true }));
        return;
      }
      state.ad = false;
      D = +vd.lengthSeconds || p.getDuration() || 0;
      if (v && D && Math.abs(v.duration - D) < 3) D = v.duration;   // 정확한 길이 (영상 정보에는 초 단위로만 적혀 있음)
      if (!v || !D) { if (now - born > 45000) fail('영상이 시작되지 않음'); return; }
      const src = v.currentSrc || '';
      if (/^https?:/.test(src)) { p.pauseVideo(); return report({ st: 'url', u: src, dur: D }); }   // 주소로 재생하는 기기 → web-save가 그 주소로 받음
      if (p.isMuted && !p.isMuted()) p.mute();
      const t = v.currentTime;
      if (t > D - 1.2 && !v.paused) p.pauseVideo();        // 끝까지 재생하면 다음 영상으로 넘어가 버림 → 끝 앞에서 멈춰 둠
      else if (v.paused && t < D - 1.5 && now - lastHop > 300) {
        if (!src && p.playVideo && now - lastTry > 3000) { lastTry = now; p.playVideo(); }   // 아직 불러오지 않은 상태
        if (!src && now - born > 7000 && !state.tap && !seen.sb) report({ tap: true });
        // iPhone이 자동 재생을 막아도(저전력 모드) 플레이어는 멈춘 채로 조각을 받음 → 그대로 진행하고,
        // 8초 동안 새 조각이 하나도 오지 않을 때만 '시작' 버튼을 보여 줌
        if (state.tap === false && now - blockedAt > 8000 && now - lastNew > 8000 && blockedAt) report({ tap: true });
        const r = src && (!blockedAt || now - lastTry > 3000) && v.play();
        if (r) { lastTry = now; r.then(() => { blockedAt = 0; if (state.tap) report({ tap: false }); }, e => { if (e.name === 'NotAllowedError') blockedAt = blockedAt || now; }); }
      }
      // 화질 고정 (한 번), 원래 음성 고르기 (한 번)
      const lv = p.getAvailableQualityLevels ? p.getAvailableQualityLevels().filter(q => q !== 'auto') : [];
      if (!qSet && lv.length) {
        const hs = Object.keys(LEVEL).map(Number).sort((x, y) => y - x), want = S.audio ? 144 : S.q || 1080;
        const q = hs.filter(h => lv.includes(LEVEL[h]));
        const h = q.find(x => x <= want) || q[q.length - 1];
        if (h && p.setPlaybackQualityRange) p.setPlaybackQualityRange(LEVEL[h], LEVEL[h]);
        qSet = true;
      }
      if (!voiceSet && v.readyState > 0) {
        voiceSet = true;
        const ts = (p.getAvailableAudioTracks && p.getAvailableAudioTracks()) || [], cur = p.getAudioTrack && p.getAudioTrack();
        const orig = ts.length > 1 && setting('origAudio') && ts.find(t => t.isOriginalTrack === true);
        const id = t => String((t && t.id) || '').replace(/[^\w.-]/g, '').slice(0, 24);
        if (orig && cur && cur.id !== orig.id) { p.setAudioTrack(orig); hush = now + 6000; voice = id(orig); } else if (ts.length > 1) voice = id(cur);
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
        if (!tailAt) { tailAt = now; if (t < D - 4) p.seekTo(D - 3, true); }
        if (now - Math.max(tailAt, lastFrag) > 3000) finish(V, A);
        return;
      }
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
        rounds++; lastHop = now + 1500; return p.seekTo(hole, true);
      }
      if (next > ahead + 1) { lastHop = now + 700; p.seekTo(next - 0.3, true); }             // 이미 받아 둔 구간은 건너뜀
      else if (ahead - t > 4 && t < D - 4) { lastHop = now + 250; p.seekTo(Math.min(ahead - 1.5, D - 3), true); }
      else if (now - lastMove > 12000) {                   // 새 조각이 오지 않음: 자리를 살짝 옮겨 다시 요청 → 플레이어 새로 시작 → 포기
        if (reallyHidden()) { lastMove = lastNew = now; return; }   // 화면이 꺼져 있거나 다른 앱 → 돌아오면 계속
        nudged++; lastMove = now;
        if (rounds > 12 || now - lastNew > 60000) return fail('YouTube가 조각을 더 보내지 않음 → 잠시 뒤 다시 시도하면 이어받음');
        if (nudged % 2) { lastHop = now + 1000; p.seekTo(Math.max(0, next - 1), true); } else load(next);
      }
    };
    const beat = setInterval(() => { try { step(); } catch (e) { seen.err = e.message; if (Date.now() - lastMove > 60000) fail('받는 중 오류: ' + e.message); } }, 200);
    // 화면을 누른 순간: iPhone이 자동 재생을 막은 경우(저전력 모드 등) 시작시킴 · 멈춤 명령
    document.addEventListener('kr-cap-cmd', () => {
      const c = root().dataset.krCapCmd, v = document.querySelector('#movie_player video');
      if (c === 'play' && v) { v.muted = true; try { player().playVideo(); } catch (e) {} const r = v.play(); if (r) r.then(() => report({ tap: false }), () => {}); }
      if (c === 'stop' && !over()) { report({ st: 'err', msg: '멈춤' }); try { player().pauseVideo(); } catch (e) {} }
    });
    // 보통 화면으로: 보던 자리·평소 화질·소리로 되돌리고 멈춰 둠
    return () => {
      off = true; clearInterval(beat);
      delete root().dataset.krCap;
      try {
        const p = player(), want = localStorage.getItem('krQuality') || 'small', lv = p.getAvailableQualityLevels() || [];
        if (want !== 'auto' && lv.length) { const q = pickQuality(want, lv); p.setPlaybackQualityRange(q, q); }
        p.seekTo(S.at || 0, true); p.pauseVideo();
        if (p.unMute) p.unMute();
      } catch (e) {}
    };
  };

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
  document.addEventListener('kr-cmd', () => {
    const p = player(), v = document.querySelector('video');
    try {
      switch (root().dataset.krCmd) {
        case 'play':   play(); break;
        case 'pause':  pause(); break;
        case 'next':   if (p && p.nextVideo) p.nextVideo(); break;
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
          const desc = d.shortDescription || '', song = songs[d.videoId], cat = (((r.microformat || {}).playerMicroformatRenderer) || {}).category || '';
          root().dataset.krInfo = JSON.stringify({ vid: d.videoId, title: d.title, dur: +d.lengthSeconds || 0, live: !!d.isLive, by, snd, author: d.author || '',
            desc: /Auto-generated by YouTube\.\s*$/.test(desc) ? desc : '', song: song && !song.many ? song : null,
            music: !!song || cat === 'Music' || /( - Topic|VEVO)$/.test(d.author || '') || location.hostname.startsWith('music.') });
          break;
        }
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
    if (!ms || !p || !p.getVideoData) return;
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
  const publishDates = () => {
    if (!datesDirty) return;
    datesDirty = false;
    const keys = Object.keys(dates);
    if (keys.length > 500) keys.slice(0, keys.length - 500).forEach(k => delete dates[k]);   // 최근 500개만
    root().dataset.krDates = JSON.stringify(dates);
  };
  // 처음 페이지 데이터 (m.youtube.com은 글자로 들어 있다가 나중에 해석됨)
  let initTries = 0;
  const readInitial = setInterval(() => {
    try {
      const d = window.ytInitialData;
      if (d) { const o = typeof d === 'string' ? JSON.parse(d) : d; collectDates(o); noteSong(o); publishDates(); clearInterval(readInitial); }
    } catch (e) {}
    if (++initTries > 20) clearInterval(readInitial);
  }, 500);
  // 이후 목록 데이터: YouTube가 받는 응답을 함께 읽기만 함 (응답 자체는 그대로 YouTube에 전달)
  const origFetch = window.fetch;
  window.fetch = function (...args) {
    const p = origFetch.apply(this, args);
    try {
      const url = String(args[0] && args[0].url || args[0] || '');
      if (/\/youtubei\/v1\/(next|browse|search)/.test(url)) {
        p.then(r => r.clone().json()).then(j => { collectDates(j); noteSong(j); publishDates(); }).catch(() => {});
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
      if (vid && vid !== st.vid) { st.vid = vid; st.skips = 0; }
      if (tick % 2 === 0 && !document.hidden) { fixAudio(p, v); fixCaptions(p); }   // 1초마다, 화면이 보일 때만
      const stat = JSON.stringify(st);
      if (root().dataset.krStat !== stat) root().dataset.krStat = stat;
    } catch (e) {}
  }, 500);
  };
  if (SAVE) { const end = capture(SAVE); document.addEventListener('kr-save-end', () => { end(); watching(); }, { once: true }); } else watching();
})();
