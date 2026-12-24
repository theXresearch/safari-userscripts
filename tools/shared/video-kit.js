  const fmtT = x => { x = Math.max(0, Math.floor(x || 0)); const h = Math.floor(x / 3600), m = Math.floor(x / 60) % 60, sec = String(x % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`; };
  // 손가락 위치에 있는 영상
  const videoAt = (x, y) => [...document.querySelectorAll('video')].find(v => {
    const r = v.getBoundingClientRect();
    return r.width > 80 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  });
  // ----- PiP 쉽게 켜고 끄기 -----
  // · 영상 위를 두 손가락으로 '톡' → PiP 켜기
  // · PiP 중에는 화면 아무 곳이나 두 손가락으로 '톡' → 원래 화면으로 복귀
  // · PiP 버튼 글자가 상태에 따라 'PiP' ↔ '복귀'로 바뀜
  // (두 손가락 '톡' = 거의 움직이지 않고 0.45초 안에 뗀 것 → 벌려서 확대·스크롤과 구분)
  const makePip = (getVideo, onChange) => {
    // PiP 여부는 영상마다 직접 확인 (Safari는 webkitPresentationMode가 정확함.
    //  document.pictureInPictureElement는 PiP를 끈 뒤에도 남아 있는 경우가 있어 Safari가 아닐 때만 사용.
    //  영상이 바뀌며 비워진 옛 영상 칸(readyState 0)은 PiP 상태가 남아 있어도 무시)
    const inPip = v => !!v && v.isConnected && v.readyState > 0 && (v.webkitPresentationMode !== undefined
      ? v.webkitPresentationMode === 'picture-in-picture' : document.pictureInPictureElement === v);
    const current = () => [...document.querySelectorAll('video')].find(inPip) || null;
    const toggle = v => {
      try {
        const cur = current();
        if (cur) return cur.webkitSetPresentationMode ? cur.webkitSetPresentationMode('inline') : document.exitPictureInPicture();
        v = v || getVideo();
        if (!v) return;
        v.removeAttribute('disablepictureinpicture');
        if (v.webkitSetPresentationMode) v.webkitSetPresentationMode('picture-in-picture');
        else v.requestPictureInPicture().catch(() => {});
      } catch (e) {}
    };
    const pts = t => { const x = (t[0].clientX + t[1].clientX) / 2, y = (t[0].clientY + t[1].clientY) / 2;
      return { x, y, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) }; };
    let two = null;
    document.addEventListener('touchstart', e => {
      if (e.touches.length === 2) { const p = pts(e.touches), v = current() || videoAt(p.x, p.y); two = v ? { v, p, t: Date.now() } : null; }
      else if (e.touches.length > 2) two = null;
    }, { capture: true, passive: true });
    document.addEventListener('touchmove', e => {
      if (!two || e.touches.length !== 2) return;
      const p = pts(e.touches);
      if (Math.hypot(p.x - two.p.x, p.y - two.p.y) > 20 || Math.abs(p.d - two.p.d) > 20) two = null;   // 움직이면 취소
    }, { capture: true, passive: true });
    document.addEventListener('touchend', e => {
      if (!two || e.touches.length) return;   // 두 손가락을 모두 뗀 순간
      const v = two.v, quick = Date.now() - two.t < 450;
      two = null;
      if (!quick) return;
      e.preventDefault();                     // 사이트가 일반 '탭'으로 받아 재생/정지하지 않게
      toggle(v);
    }, { capture: true, passive: false });
    ['webkitpresentationmodechanged', 'enterpictureinpicture', 'leavepictureinpicture'].forEach(ev =>
      document.addEventListener(ev, () => onChange(!!current()), true));
    return { toggle, active: () => !!current() };
  };
  // 가로 화면에서 Safari 주소창·탭 줄이 남아 영상을 가리는 경우 (페이지가 숨길 수 없음):
  // 영상을 한 번 탭하면 iPhone 기본 전체화면으로 (손가락 탭이 있어야만 열 수 있음)
  const chromeShown = () => innerHeight < Math.min(screen.width, screen.height) - 8;
  function nativeFs(v) {
    if (!v || !(innerWidth > innerHeight) || !chromeShown() || !v.webkitEnterFullscreen || v.webkitDisplayingFullscreen) return false;
    try { v.webkitEnterFullscreen(); return true; } catch (e) { return false; }
  }
  // ----- 전체화면 손가락 제스처 -----
  // · 좌우로 길게 밀기: 앞/뒤로 이동 (화면 폭 끝까지 밀면 90초) — 손을 떼는 순간 이동
  // · 왼쪽 절반을 위/아래로 밀기: 영상 밝기 (20%~160%)
  // iPhone Safari는 웹페이지가 '화면 밝기'와 '소리 크기'를 바꾸는 것을 막아 둠 →
  // 밝기는 영상 자체의 밝기로 대신하고, 소리는 iPhone 음량 버튼으로 조절.
  const makeGest = (P, getVideo, getTime, seek, allowed, baseFilter) => {
    let g = null, bright = 1, hudTimer = 0, eatClick = false;
    const hud = msg => {
      let el = document.getElementById(P + '-hud');
      if (!el) {
        el = document.createElement('div');
        el.id = P + '-hud';
        el.style.cssText = 'position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);z-index:2147483647;pointer-events:none;' +
          'background:rgba(0,0,0,.7);color:#fff;padding:10px 18px;border-radius:14px;font:600 18px -apple-system,sans-serif;';
        document.body.appendChild(el);
      }
      el.textContent = msg;
      el.style.display = 'block';
      clearTimeout(hudTimer);
      hudTimer = setTimeout(() => { el.style.display = 'none'; }, 800);
    };
    // 밝기는 전체화면 영상에만 적용되는 규칙으로 → 전체화면을 끄면 자동으로 원래 밝기
    const setBright = b => {
      bright = b;
      let st = document.getElementById(P + '-bright');
      if (!st) { st = document.createElement('style'); st.id = P + '-bright'; document.head.appendChild(st); }
      st.textContent = `video.${P} { filter: ${baseFilter()}brightness(${b}) !important; }`;
    };
    // 밀기 동작이 끝난 직후의 '탭'은 무시 (밀었는데 재생/일시정지·막대가 뜨지 않게)
    window.addEventListener('click', e => { if (eatClick) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    document.addEventListener('touchstart', e => {
      const v = getVideo();
      g = null;
      if (!v || e.touches.length !== 1 || e.target !== v || !allowed()) return;
      const t = e.touches[0];
      g = { v, x: t.clientX, y: t.clientY, mode: '', t0: getTime(), b0: bright, delta: 0 };
    }, { capture: true, passive: true });
    document.addEventListener('touchmove', e => {
      if (!g || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
      if (!g.mode) {
        if (Math.hypot(dx, dy) < 20) return;   // 짧은 움직임은 탭으로 봄
        g.mode = Math.abs(dx) > Math.abs(dy) ? 'seek' : (g.x < innerWidth / 2 ? 'bright' : 'none');
      }
      if (g.mode === 'none') return;
      e.preventDefault();
      if (g.mode === 'seek') {
        g.delta = Math.round(dx / innerWidth * 90);
        hud(`${g.delta >= 0 ? '+' : ''}${g.delta}초  →  ${fmtT(g.t0 + g.delta)}`);
      } else {
        setBright(Math.max(0.2, Math.min(1.6, g.b0 - dy / innerHeight * 1.5)));
        hud(`밝기 ${Math.round(bright * 100)}%`);
      }
    }, { capture: true, passive: false });
    document.addEventListener('touchend', () => {
      if (g && g.mode && g.mode !== 'none') {
        eatClick = true;
        setTimeout(() => { eatClick = false; }, 400);
        if (g.mode === 'seek' && g.delta) seek(g.v, Math.max(0, g.t0 + g.delta));
      }
      g = null;
    }, true);
    return { hud };
  };
  // ----- 영상만 화면 전체에 보이기 -----
  // iPhone 기본 전체화면은 손가락 터치 없이 켤 수 없고, 켜지면 페이지가 터치를 받지 못하므로 이 방식을 씀.
  // 영상을 페이지 맨 바깥(body)으로 잠시 옮겨 화면 전체에 고정 → 사이트 구조와 관계없이 항상 꽉 참.
  // 끄거나 영상이 끝나면 원래 자리로 되돌림. 전체화면에서 영상을 한 번 탭하면 tap(영상) 실행.
  // opt: z = 쌓이는 순서, css = 추가 규칙, dbl = 두 번 탭 할 일, guard = 사이트가 영상을 도로 가져가면 복구 (일반 사이트용)
  const makeFs = (P, play, tap, opt) => {
    const CSS = `
      video.${P} { position: fixed !important; top: 0 !important; left: 0 !important; right: auto !important; bottom: auto !important;
                   width: 100vw !important; height: 100vh !important; height: 100dvh !important;
                   max-width: none !important; max-height: none !important; margin: 0 !important; padding: 0 !important;
                   object-fit: contain !important; background: #000 !important; z-index: ${opt.z} !important;
                   opacity: 1 !important; visibility: visible !important; display: block !important; touch-action: manipulation !important; }
      html.${P}-on, html.${P}-on body { overflow: hidden !important; background: #000 !important;
                   transform: none !important; filter: none !important; contain: none !important; }
      ${opt.css || ''}`;
    let vid = null, home = null, homeParent = null, tapTimer = 0;
    // 광고 차단 등 다른 스크립트가 숨김 표시를 붙였으면 지움 (영상이 검게 보이는 것 방지)
    const unhide = v => { if (!opt.guard) return; if (v.style.display === 'none') v.style.removeProperty('display'); delete v.dataset.kwHidden; };
    // 자리를 옮기면 멈추는 경우가 있어, 재생 중이었다면 다시 재생
    const keepPlaying = (v, was) => {
      window.dispatchEvent(new Event('resize'));
      setTimeout(() => { if (was && v.paused) play(v); }, 400);
    };
    // 한 번 탭 → tap 실행 (두 번 탭과 구분하려고 0.3초 기다림)
    window.addEventListener('click', e => {
      if (!vid || e.target !== vid) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (tapTimer) { clearTimeout(tapTimer); tapTimer = 0; if (opt.dbl) opt.dbl(e, vid); return; }   // 두 번 탭
      tapTimer = setTimeout(() => {
        tapTimer = 0;
        if (vid) tap(vid);
      }, 300);
    }, true);
    const enter = v => {
      if (vid || !document.body) return;
      if (!document.getElementById(P + '-css')) {
        const s = document.createElement('style');
        s.id = P + '-css'; s.textContent = CSS;
        (document.head || document.documentElement).appendChild(s);
      }
      const was = !v.paused;
      vid = v;
      homeParent = v.parentNode;
      home = document.createComment(P);              // 원래 자리 표시
      homeParent.insertBefore(home, v);
      document.body.appendChild(v);                   // 같은 순간에 옮기므로 재생은 끊기지 않음
      unhide(v);
      v.classList.add(P);
      document.documentElement.classList.add(P + '-on');
      keepPlaying(v, was);
    };
    const exit = () => {
      if (!vid) return;
      const v = vid, was = !v.paused;
      v.classList.remove(P);
      unhide(v);
      document.documentElement.classList.remove(P + '-on');
      if (home && home.parentNode) home.parentNode.insertBefore(v, home);
      else if (homeParent && homeParent.isConnected) homeParent.appendChild(v);
      if (home) home.remove();
      vid = home = homeParent = null;
      keepPlaying(v, was);
    };
    // 영상이 끝나거나 다른 영상으로 바뀌면 원래 자리로 되돌림 → 사이트가 다음 영상을 정상적으로 이어서 재생
    // (사이트가 화면 회전 때 영상을 잠깐 다시 불러오는 경우가 있어, 'emptied'는 2초 뒤에도 비어 있을 때만 되돌림)
    document.addEventListener('ended', e => { if (e.target === vid) exit(); }, true);
    document.addEventListener('emptied', e => {
      const v = e.target;
      if (v !== vid) return;
      if (!opt.guard) return exit();
      setTimeout(() => { if (vid === v && (v.readyState === 0 || (v.paused && v.currentTime === 0))) exit(); }, 2000);
    }, true);
    // 사이트가 영상을 원래 자리로 다시 가져가거나 표시를 지우면 즉시 복구 (가로 전환 후 검은 화면 방지)
    if (opt.guard) setInterval(() => {
      if (!vid) return;
      if (!vid.isConnected || vid.parentNode !== document.body) document.body.appendChild(vid);
      if (!vid.classList.contains(P)) vid.classList.add(P);
      unhide(vid);
      if (!document.documentElement.classList.contains(P + '-on')) document.documentElement.classList.add(P + '-on');
    }, 400);
    // 두 번 탭을 따로 처리했을 때, 첫 탭이 예약한 '한 번 탭' 동작(조작 화면 표시) 취소
    const cancelTap = () => { clearTimeout(tapTimer); tapTimer = 0; };
    return { enter, exit, cancelTap, video: () => vid };
  };
  // ----- 고르는 메뉴 (화질·속도): 버튼을 누르면 목록이 뜨고, 고르면 바로 적용 -----
  // items: [[값, 글자]] (값이 null이면 안내 줄), alignRight = 버튼 오른쪽 끝에 맞춤
  const makeMenu = (id, alignRight) => {
    const close = () => {
      const m = document.getElementById(id); if (m) m.remove();
      document.removeEventListener('click', close);
    };
    const open = (btn, items, current, onPick) => {
      if (document.getElementById(id)) return close();   // 열려 있으면 닫기
      const m = document.createElement('div');
      m.id = id;
      m.style.cssText = 'position:fixed;z-index:2147483647;background:rgba(20,20,20,.95);border-radius:12px;padding:4px;' +
        'display:flex;flex-direction:column;min-width:76px;box-shadow:0 4px 16px rgba(0,0,0,.5);';
      items.forEach(([val, text]) => {
        const on = String(val) === String(current), it = document.createElement(val === null ? 'div' : 'button');
        it.textContent = (on ? '✓ ' : '') + text;
        it.style.cssText = val === null ? 'color:#aaa;font:12px -apple-system,sans-serif;padding:6px 14px 2px'
          : 'background:none;border:none;color:' + (on ? '#4da3ff' : '#fff') + ';font:600 15px -apple-system,sans-serif;padding:9px 14px;text-align:left;';
        if (val !== null) it.addEventListener('click', e => { e.stopPropagation(); close(); onPick(val); });
        m.appendChild(it);
      });
      document.body.appendChild(m);
      const r = btn.getBoundingClientRect(), mh = m.offsetHeight, mw = m.offsetWidth;   // 버튼 아래에 공간이 있으면 아래, 없으면 위
      m.style.left = Math.max(6, Math.min(innerWidth - mw - 6, alignRight ? r.right - mw : r.left)) + 'px';
      m.style.top = (r.bottom + 4 + mh < innerHeight ? r.bottom + 4 : Math.max(6, r.top - 4 - mh)) + 'px';
      setTimeout(() => document.addEventListener('click', close), 0);   // 바깥을 누르면 닫힘
    };
    return { open, close };
  };
  // ----- 업데이트 확인 -----
  // Userscripts 앱(1.8.4부터)이 자동 업데이트 확인을 꺼 두어, 새 버전이 저절로 알려지지 않음 →
  // ⚙를 열 때 GitHub의 최신 버전과 이 폰에서 동작 중인 버전을 직접 비교. 다르거나 동작하지 않는 스크립트는 설치 버튼
  const REPO = 'https://raw.githubusercontent.com/theXresearch/safari-userscripts/main/src/';
  const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number), i = x.findIndex((n, k) => n !== (y[k] || 0)); return i >= 0 && x[i] > (y[i] || 0); };   // 자리마다 숫자로 비교 (.10 > .9)
  const updateBox = (el, items) => {   // items: [[이름, 동작 중인 버전 ('' = 동작 안 함)]]
    const BOX = 'margin-top:10px;padding:10px 12px;border-radius:10px;background:#2c2c2e;font:13px/1.55 -apple-system,sans-serif';
    const box = el('div', BOX, el('div', 'font-weight:700', '업데이트 확인 중…'));
    Promise.all(items.map(([n]) => fetch(REPO + n + '.meta.js', { cache: 'no-store' }).then(r => r.text())
      .then(t => (/@version\s+(\S+)/.exec(t) || [])[1] || '').catch(() => ''))).then(latest => {
      const rows = items.map(([n, have], i) => ({ n, have, want: latest[i], old: !!latest[i] && (!have || newer(latest[i], have)) }));
      const old = rows.filter(r => r.old);
      const kids = [el('div', 'font-weight:700;margin-bottom:4px', !latest.some(Boolean) ? '업데이트 확인 실패 (인터넷 연결 확인)'
        : old.length ? `⚠ 업데이트 필요 ${old.length}개 — 아래 버튼을 눌러 설치` : '✓ 모두 최신 버전')];
      rows.forEach(r => kids.push(el('div', `color:${r.old ? '#ffd60a' : '#999'}`,
        `${r.n}: ${r.have || '동작 안 함 (꺼짐·삭제됨)'}${r.old ? ' → ' + r.want : ''}`)));
      old.forEach(r => {
        const b = el('button', 'display:block;width:100%;margin-top:6px;padding:9px;border:none;border-radius:9px;background:#0a84ff;color:#fff;font:600 14px -apple-system,sans-serif', `⬆ ${r.n} 설치·업데이트`);
        b.addEventListener('click', () => window.open(REPO + r.n + '.user.js', '_blank'));
        kids.push(b);
      });
      if (old.length) kids.push(el('div', 'color:#999;font-size:12px;margin-top:6px', '열린 탭에서 주소창 왼쪽 🧩(확장 프로그램) → Userscripts → Install(또는 Update)을 누르고, 이 페이지를 새로고침하세요'));
      box.replaceChildren(...kids);
    });
    return box;
  };
