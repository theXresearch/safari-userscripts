// 모의 YouTube (m.youtube.com): 진짜 MediaSource(iPhone처럼 ManagedMediaSource 우선)에 조각을 넘기는 플레이어
// 실제처럼: 조각을 아무 데서나 잘라 넘김, 처음엔 낮은 화질, 앞 광고, 가득 차면 거절, 30초 앞까지만 미리 받음, 지난 구간 버림, 자동 더빙, 끝나면 다음 영상
window.__mock = function (O) {
  // 실제 YouTube처럼 페이지 안의 링크 클릭을 모두 가로채 직접 이동시킴 (2026-12-23 실제 사이트에서 확인)
  document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[href]'); if (a) { e.preventDefault(); location.href = a.href; } });
  const pl = document.createElement('div'); pl.id = O.noapi ? 'x9f' : 'movie_player'; pl.className = O.noapi ? 'q1' : 'html5-video-player';
  pl.style.cssText = 'width:390px;height:220px;background:#000'; document.body.prepend(pl);
  const el = document.createElement('video'); el.style.cssText = 'width:390px;height:220px'; el.playsInline = true; el.muted = true; (O.shadow ? pl.attachShadow({ mode: 'closed' }) : pl).append(el); window.__el = el;
  const M = window.ManagedMediaSource || window.MediaSource, log = window.__log = { appends: 0, quota: 0, loads: 0, seeks: 0, sets: [], blocked: 0 };
  const u32 = (b, o) => b[o] * 16777216 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
  const files = {};
  const get = n => files[n] || (files[n] = fetch('/fx/' + n).then(r => r.arrayBuffer()).then(ab => {   // 파일 → 머리 + 조각들
    const b = new Uint8Array(ab), segs = []; let at = 0, head = 0, ts = 1, m = -1;
    if (/webm$/.test(n)) {                                  // WebM: Cluster(1F43B675) 단위
      const pos = []; for (let i = 0; i + 4 < b.length; i++) if (b[i] === 0x1F && b[i + 1] === 0x43 && b[i + 2] === 0xB6 && b[i + 3] === 0x75) pos.push(i);
      pos.forEach((x, i) => { let e = x + 5; while (b[e] !== 0xE7) e++; const l = b[e + 1] & 127; let t = 0; for (let k = 0; k < l; k++) t = t * 256 + b[e + 2 + k]; segs.push({ t: t / 1000, d: b.subarray(x, pos[i + 1] || b.length) }); });
      return { head: b.subarray(0, pos[0]), segs };
    }
    while (at + 8 <= b.length) { const n2 = u32(b, at), t = String.fromCharCode(...b.subarray(at + 4, at + 8));
      if (t === 'moov') { head = at + n2; const s = new TextDecoder('latin1').decode(b.subarray(at, at + n2)).indexOf('mdhd') + at; ts = u32(b, s + 16); }
      if (t === 'moof') m = at;
      if (t === 'mdat') { const s = new TextDecoder('latin1').decode(b.subarray(m, m + 400)).indexOf('tfdt') + m; segs.push({ t: (b[s + 4] === 1 ? u32(b, s + 8) * 4294967296 + u32(b, s + 12) : u32(b, s + 8)) / ts, d: b.subarray(m, at + n2) }); }
      at += n2; }
    return { head: b.subarray(0, head), segs };
  }));
  const LV = { hd1080: '1080', hd720: '720', medium: '360' }, vid = O.vid;
  let cur = vid, q = 'medium', pinned = false, track = O.dub ? { id: 'ko.dub' } : { id: 'en.0', isOriginalTrack: true }, gen = 0, ad = !!O.ad, lost = O.lose || 0, stop = false;
  if (O.full) { const ap = SourceBuffer.prototype.appendBuffer; let n = 0; SourceBuffer.prototype.appendBuffer = function (d) { if (++n % 7 === 0) throw new DOMException('full', 'QuotaExceededError'); return ap.call(this, d); }; }   // 버퍼가 가득 찼다고 거절
  const types = O.fmt === 'webm' ? { v: 'video/webm; codecs="vp9"', a: 'audio/webm; codecs="opus"' } : { v: O.fmt === 'av1' ? 'video/mp4; codecs="av01.0.05M.08"' : 'video/mp4; codecs="avc1.640028"', a: 'audio/mp4; codecs="mp4a.40.2"' };
  if (!Object.values(types).every(t => M.isTypeSupported(t))) { log.unsupported = true; O.bad2 = true; }     // 재생할 수 있는 형식이 없다고 하면 시작하지 않음
  if (M.isTypeSupported('video/webm; codecs="vp9"')) log.vp9 = true;
  const start = async at => {
    const g = ++gen, ms = new M(), isAd = ad; log.loads++;
    pl.classList.toggle(O.adname || 'ad-showing', isAd);
    el.disableRemotePlayback = true;
    const opened = new Promise(r => ms.addEventListener('sourceopen', r, { once: true }));
    el.src = URL.createObjectURL(ms); await opened;
    if (O.durs && O.durs[cur]) O.dur = O.durs[cur];
    const dur = isAd ? 6 : O.dur, sbs = {};
    for (const k of ['v', 'a']) sbs[k] = ms.addSourceBuffer(types[k]);
    ms.duration = dur;
    if (at) el.currentTime = at;
    const lane = async k => {
      const sb = sbs[k]; let last = '', pos = null;
      const upd = () => new Promise(r => { if (!sb.updating) return r(); sb.addEventListener('updateend', r, { once: true }); });
      const push = async bytes => { for (let i = 0; i < bytes.length && g === gen;) { const n = Math.min(bytes.length - i, 20000 + Math.floor(Math.random() * 90000)); await upd(); try { sb.appendBuffer(bytes.slice(i, i + n)); log.appends++; } catch (e) { if (e.name === 'QuotaExceededError') { log.quota++; await new Promise(r => setTimeout(r, 30)); const t = el.currentTime; if (t > 12) { await upd(); sb.remove(0, t - 10); } continue; } if (g === gen) throw e; return; } await upd(); i += n; } };
      while (g === gen && !stop) {
        const name = isAd ? (k === 'v' ? 'ad.mp4' : 'ada.mp4') : O.sounds && k === 'a' && O.sounds[cur] ? O.sounds[cur] : O.short ? (k === 'v' ? 's1080.mp4' : 'sorig.mp4') : O.fmt === 'webm' ? k + '.webm' : O.fmt === 'enc' && k === 'v' ? 'enc.mp4' : O.fmt === 'av1' && k === 'v' ? 'av1.mp4' : k === 'a' ? (/dub/.test(track.id) ? 'dub.mp4' : 'orig.mp4') : LV[q] + '.mp4', f = await get(name), t = el.currentTime;
        if (k === 'a' && last && last !== name) { sb.abort(); await upd(); sb.remove(0, dur); await upd(); pos = null; }
        const inBuf = x => { for (let i = 0; i < sb.buffered.length; i++) if (sb.buffered.start(i) <= x + 0.3 && sb.buffered.end(i) > x) return sb.buffered.end(i); return 0; };
        const end = t > dur - 0.3 ? dur : inBuf(t);
        if (end >= dur - 0.3 && Object.values(sbs).every(x => !x.updating && x.buffered.length && x.buffered.end(x.buffered.length - 1) >= dur - 0.3) && ms.readyState === 'open') ms.endOfStream();
        if (end >= dur - 0.3 || end - t > 30 || (ms.streaming === false && end - t > 10)) { await new Promise(r => setTimeout(r, 25)); continue; }
        const need = end || t, i = f.segs.findIndex((s, n) => s.t <= need + 0.12 && (!f.segs[n + 1] || f.segs[n + 1].t > need + 0.12)), s = f.segs[Math.max(0, i)];
        await new Promise(r => setTimeout(r, O.net || 15));
        if (O.dead && !isAd && s.t >= O.dead) { await new Promise(r => setTimeout(r, 200)); continue; }
        if (last !== name) { await push(f.head); last = name; }
        if (k === 'v' && !isAd && lost && s.t > 50 && LV[q] !== '360') { lost--; window.__skip = s.t; const n = f.segs[i + 1]; if (n) await push(n.d); el.currentTime = n.t + 0.5; continue; }
        await push(s.d); pos = s.t;
        if (g === gen && t > 40 && !sb.updating && Math.random() < 0.2) { sb.remove(0, t - 20); await upd(); }
      }
    };
    lane('v').catch(e => { log.err = 'v ' + e.message; }); lane('a').catch(e => { log.err = 'a ' + e.message; });
  };
  el.addEventListener('ended', () => { if (ad) { ad = false; start(O.resume || 0); el.play().catch(() => {}); } else { log.next = 1; cur = 'NEXTVIDEO99'; } });
  const pr = () => ({ playabilityStatus: O.bad ? { status: 'LOGIN_REQUIRED', reason: O.bad } : { status: 'OK' }, microformat: { playerMicroformatRenderer: { category: O.cat || 'Education' } }, videoDetails: { videoId: cur, title: O.title, author: O.author || '채널', shortDescription: O.desc || '', lengthSeconds: String(Math.floor(O.dur)), isLive: !!O.live },
    streamingData: { adaptiveFormats: [['1080p', 4e6], ['720p60', 1.5e6], ['360p', 3e5]].map(([l, b]) => ({ qualityLabel: l, mimeType: 'video/mp4; codecs="avc1.640028"', contentLength: String(b * O.dur / 8) })).concat({ qualityLabel: '2160p', mimeType: 'video/webm; codecs="vp9"', contentLength: '9' }, { mimeType: 'audio/mp4; codecs="mp4a.40.2"', contentLength: String(16000 * O.dur) }) } });
  Object.assign(pl, { getPlayerResponse: pr, getVideoData: () => ({ video_id: cur, title: O.title, author: O.author || '채널' }), getCurrentTime: () => el.currentTime, getDuration: () => (ad ? 6 : O.dur),
    getAvailableQualityLevels: () => (O.short ? ['hd1080'] : ['hd1080', 'hd720', 'medium', 'auto']), getPlaybackQuality: () => q, isMuted: () => el.muted, mute: () => { el.muted = true; }, unMute: () => { el.muted = false; },
    setPlaybackQualityRange: x => { log.sets.push(x); pinned = true; setTimeout(() => { if (LV[x]) q = x; }, 400); }, seekTo: t => { log.seeks++; el.currentTime = t; }, playVideo: () => { el.play().catch(() => {}); }, pauseVideo: () => el.pause(),
    loadVideoById: o => { log.reloads = (log.reloads || 0) + 1; cur = o.videoId; if (O.titles) { O.title = O.titles[cur] || O.title; O.bad = (O.bads || {})[cur]; O.desc = (O.descs || {})[cur] || ''; } start(o.startSeconds || 0); el.play().catch(() => {}); },
    getAvailableAudioTracks: () => (O.dub ? [{ id: 'ko.dub' }, { id: 'en.orig', isOriginalTrack: true }] : [track]), getAudioTrack: () => track, setAudioTrack: t => { track = t; log.sets.push('audio ' + t.id); } });
  if (O.noapi) Object.keys(pl).forEach(k => { if (typeof pl[k] === 'function') delete pl[k]; });        // YouTube가 조종 기능을 모두 없앤 경우
  if (O.noop) ['seekTo', 'loadVideoById', 'setPlaybackQualityRange'].forEach(k => { pl[k] = () => { log.noop = (log.noop || 0) + 1; }; });   // 있지만 듣지 않는 경우
  if (O.noapi || O.noop) q = localStorage.getItem('mockq') || q;                                        // 지난번 인터넷 속도를 기억해 그 화질로 시작
  setTimeout(() => { if (!pinned && !O.short) { q = 'hd720'; localStorage.setItem('mockq', q); } }, 4000);
  if (O.hls) { pl.play = 0; el.src = O.hls; return; }        // 조각 대신 재생 목록 주소로 재생하는 기기
  if (O.block) { const pv = el.play; let ok = false; document.addEventListener('click', () => { ok = true; if (O.block === 'strict' && !log.loads) start(0); }, true); el.play = function () { return ok ? pv.call(el) : Promise.reject(new DOMException('x', 'NotAllowedError')); }; }   // 저전력 모드: 누르기 전에는 재생 거절
  if (!O.bad && !O.bad2 && !O.live && O.block !== 'strict') { start(ad ? 0 : O.resume || 0); el.play().catch(() => {}); }
};
