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
