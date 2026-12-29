/* Spatial navigation shared by the website and Android TV WebViews. */
(() => {
  if (window.FirstSeriesTV) return;
  const selector = 'a[href],button,input,select,textarea,[tabindex],[role="button"],[role="tab"],iframe';
  let active = new URLSearchParams(location.search).get('tv') === '1' || /Android.*TV|GoogleTV|AFT|BRAVIA/i.test(navigator.userAgent);
  try { active ||= sessionStorage.getItem('fs_tv_navigation') === '1'; } catch (_) {}
  let lastFocus = null;
  let pendingRestore = null;
  const tvPlayer = () => document.documentElement.classList.contains('tv-app') && document.body?.classList.contains('watch-page') ? document.querySelector('#player-container') : null;
  let lastDirectionAt = 0;
  let playerControlsTimer;
  function schedulePlayerHide() {
    clearTimeout(playerControlsTimer);
    playerControlsTimer = setTimeout(() => {
      const player = tvPlayer()?.querySelector('.fs-hls-player');
      const video = player?.querySelector('video');
      if (!video || video.paused || player.classList.contains('is-loading') || player.querySelector('.fs-hls-settings:not([hidden]),.fs-hls-error:not([hidden])')) return;
      if (player.contains(document.activeElement)) document.activeElement.blur();
      player.classList.add('controls-hidden');
    }, 3500);
  }
  document.addEventListener('playing', schedulePlayerHide, true);
  document.addEventListener('focusin', () => { if (tvPlayer()) schedulePlayerHide(); });
  const visible = el => {
    if (el.matches(':disabled') || el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const style = getComputedStyle(el), rect = el.getBoundingClientRect();
    return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
  };
  function scope() {
    return [...document.querySelectorAll('[role="dialog"],.auth-modal-overlay,.ad-gate-overlay')].filter(visible).pop() || document.fullscreenElement || tvPlayer() || document;
  }
  function candidates() {
    return [...scope().querySelectorAll(selector)].filter(el => visible(el) && (el.tabIndex >= 0 || el.matches('[role="tab"],[role="button"]')));
  }
  function focus(el) {
    if (!el) return;
    if (el.tabIndex < 0) el.tabIndex = 0;
    el.focus({ preventScroll: true });
    const bounds = el.getBoundingClientRect();
    if (!tvPlayer() && (bounds.top < 20 || bounds.bottom > innerHeight - 20 || bounds.left < 20 || bounds.right > innerWidth - 20))
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    lastFocus = el;
  }
  function restoreFocus() {
    if (!pendingRestore) return false;
    const saved = pendingRestore;
    const target = candidates().find(el => saved.id ? el.id === saved.id : saved.href && el.getAttribute('href') === saved.href);
    if (!target) return false;
    pendingRestore = null;
    focus(target);
    return true;
  }
  function enable() {
    active = true;
    try { sessionStorage.setItem('fs_tv_navigation', '1'); } catch (_) {}
    document.documentElement.classList.add('tv-navigation');
  }
  function back() {
    const modal = scope();
    if (tvPlayer() && modal.matches?.('.ad-gate-overlay')) return false;
    if (modal !== document && modal !== document.fullscreenElement && modal !== tvPlayer()) {
      const close = modal.querySelector('[aria-label*="Fermer"],[data-profile-create-close],[data-guest-close]');
      if (close) close.click();
      else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return true;
    }
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return true; }
    const settings = document.querySelector('.fs-hls-settings:not([hidden])');
    if (settings) { settings.hidden = true; focus(document.querySelector('.fs-hls-settings-btn')); return true; }
    if (document.activeElement?.tagName === 'IFRAME' && !tvPlayer()) { focus(document.querySelector('[data-player="hls"]:not(:disabled)') || document.querySelector('#retour-serie')); return true; }
    const searchOpen = document.querySelector('#header-search.is-open');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    if (searchOpen) return true;
    return false;
  }
  window.FirstSeriesTV = { get active() { return active; }, back };
  if (active) enable();
  document.addEventListener('keydown', event => {
    // Synthetic Escape is delegated to each existing modal/search controller.
    if (event.key === 'Escape' && !event.isTrusted) return;
    const key = ({19:'ArrowUp',20:'ArrowDown',21:'ArrowLeft',22:'ArrowRight',23:'Enter',4:'BrowserBack',10009:'BrowserBack'})[event.keyCode] || event.key;
    if (key.startsWith('Arrow') || key === 'Enter') pendingRestore = null;
    if (['BrowserBack','GoBack','Escape'].includes(key)) {
      if (!active) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (!back() && !document.querySelector('#header-search.is-open')) {
        if (history.length > 1) history.back();
        else if (!location.pathname.endsWith('/app.html')) location.href = '/app.html?tv=1';
      }
      return;
    }
    if (key.startsWith('Arrow')) enable();
    if (!active) return;
    const current = document.activeElement;
    const player = tvPlayer()?.querySelector('.fs-hls-player');
    if (player && (key.startsWith('Arrow') || key === 'Enter')) {
      const wasHidden = player.classList.contains('controls-hidden');
      player.classList.remove('controls-hidden');
      schedulePlayerHide();
      if (wasHidden && key === 'Enter') {
        const video = player.querySelector('video');
        if (video) { if (video.paused) video.play().catch(() => {}); else video.pause(); }
        event.preventDefault(); event.stopImmediatePropagation(); return;
      }
      if (wasHidden && ['ArrowLeft','ArrowRight'].includes(key)) {
        const video = player.querySelector('video');
        if (video && Number.isFinite(video.duration)) video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + (key === 'ArrowLeft' ? -10 : 10)));
        event.preventDefault(); event.stopImmediatePropagation(); return;
      }
      const range = current?.matches('input[type="range"].fs-hls-progress') ? current : null;
      if (range && ['ArrowLeft','ArrowRight'].includes(key)) {
        const video = player.querySelector('video');
        if (video && Number.isFinite(video.duration) && video.duration > 0) {
          video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + (key === 'ArrowLeft' ? -10 : 10)));
          range.value = String(Math.round((video.currentTime / video.duration) * 1000));
          event.preventDefault(); event.stopImmediatePropagation();
        }
        return;
      }
    }
    if (['MediaPlayPause','MediaPlay','MediaPause','MediaFastForward','MediaRewind'].includes(key)) {
      const video = document.querySelector('.fs-brand-intro:not([hidden]) video') || document.querySelector('#player-container video');
      if (video) {
        event.preventDefault();
        if (key === 'MediaFastForward' || key === 'MediaRewind') {
          if (Number.isFinite(video.duration)) video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + (key === 'MediaRewind' ? -10 : 10)));
        } else if (key === 'MediaPause' || (key === 'MediaPlayPause' && !video.paused)) video.pause();
        else video.play().catch(() => {});
      }
      return;
    }
    if (key === 'Enter') {
      if (current?.matches('input,select,textarea,[contenteditable="true"]')) return;
      if (!current || current === document.body) { event.preventDefault(); focus(candidates()[0]); }
      else if (!current.matches('iframe')) { event.preventDefault(); event.stopImmediatePropagation(); current.click(); }
      return;
    }
    if (!key.startsWith('Arrow')) return;
    if (event.repeat && performance.now() - lastDirectionAt < 85) { event.preventDefault(); return; }
    lastDirectionAt = performance.now();
    // Keep horizontal text editing and native range/select operations available.
    if ((current?.matches('select') && ['ArrowUp','ArrowDown'].includes(key)) || (current?.matches('input,textarea,[contenteditable="true"]') && ['ArrowLeft','ArrowRight'].includes(key))) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const items = candidates();
    if (!items.includes(current)) { focus(items[0]); return; }
    const rect = current.getBoundingClientRect(), horizontal = ['ArrowLeft','ArrowRight'].includes(key);
    const sign = ['ArrowLeft','ArrowUp'].includes(key) ? -1 : 1;
    const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2;
    let best = null, score = Infinity;
    for (const item of items) {
      if (item === current) continue;
      const r = item.getBoundingClientRect(), dx = r.x + r.width / 2 - cx, dy = r.y + r.height / 2 - cy;
      const forward = sign * (horizontal ? dx : dy), cross = Math.abs(horizontal ? dy : dx);
      if (forward <= 1) continue;
      const aligned = horizontal ? r.bottom > rect.top && r.top < rect.bottom : r.right > rect.left && r.left < rect.right;
      const value = forward + cross * 3 + (aligned ? 0 : 10000);
      if (value < score) { best = item; score = value; }
    }
    focus(best);
  }, true);
  document.addEventListener('focusin', event => { lastFocus = event.target; });
  let pending = false;
  new MutationObserver(() => {
    if (!active || pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (tvPlayer()?.querySelector('.fs-hls-player.controls-hidden') && scope() === tvPlayer()) return;
      if (restoreFocus()) return;
      if (!lastFocus?.isConnected || !visible(lastFocus) || (scope() !== document && !scope().contains(lastFocus))) focus(candidates()[0]);
    });
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden','inert'] });
  const initialFocus = () => {
    if (!active) return;
    const items = candidates();
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem('fs_tv_focus:' + location.pathname + location.search)); } catch (_) {}
    pendingRestore = saved;
    if (!restoreFocus()) focus(document.querySelector('#filter-all') || items[0]);
  };
  window.addEventListener('pagehide', () => {
    if (!active || !lastFocus) return;
    try {
      sessionStorage.setItem('fs_tv_focus:' + location.pathname + location.search,
        JSON.stringify({ id: lastFocus.id, href: lastFocus.getAttribute('href') }));
    } catch (_) {}
  });
  window.addEventListener('pageshow', event => { if (event.persisted) initialFocus(); });
  // Android injects the bundled navigation after page load on older deployments.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialFocus);
  else initialFocus();
})();
