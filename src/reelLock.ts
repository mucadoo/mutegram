const LOCK_ATTR = 'data-mutegram-reel-lock';
const STYLE_ID = 'mutegram-reel-lock-style';
const NAV_LABEL_RE =
  /^(next|previous|prev|next reel|previous reel|go to next|go to previous|próximo|proximo|anterior|avançar|avancar|voltar|siguiente|atrás|atras|suivant|précédent|precedent|avanti|indietro)$/i;

const NAV_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'PageUp',
  'PageDown',
]);

let active = false;
let observer: MutationObserver | null = null;
let scanTimer: number | null = null;

function pathLooksLikeReel(): boolean {
  return /^\/reels?\/[^/]+/i.test(location.pathname);
}

function labelOf(el: Element): string {
  return (
    el.getAttribute('aria-label') ||
    el.querySelector('svg')?.getAttribute('aria-label') ||
    ''
  ).trim();
}

function isNavControl(el: Element): boolean {
  const label = labelOf(el);
  if (label && NAV_LABEL_RE.test(label)) return true;
  const parent = el.closest('button, [role="button"]');
  if (parent && parent !== el) return NAV_LABEL_RE.test(labelOf(parent));
  return false;
}

function largestVisibleVideo(): HTMLVideoElement | null {
  let best: HTMLVideoElement | null = null;
  let bestArea = 0;
  for (const video of document.querySelectorAll('video')) {
    if (!(video instanceof HTMLVideoElement)) continue;
    const r = video.getBoundingClientRect();
    const area = Math.max(0, r.width) * Math.max(0, r.height);
    if (area > bestArea && r.width >= 140 && r.height >= 140) {
      bestArea = area;
      best = video;
    }
  }
  return best;
}

function reelNavButtons(video: HTMLVideoElement | null): HTMLElement[] {
  const roots: ParentNode[] = [];
  const dialog = document.querySelector('[role="dialog"]');
  if (dialog) roots.push(dialog);
  roots.push(document);

  const videoRect = video?.getBoundingClientRect();
  const found: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();

  for (const root of roots) {
    for (const node of root.querySelectorAll<HTMLElement>('button, [role="button"]')) {
      if (seen.has(node) || !isNavControl(node)) continue;
      if (videoRect) {
        const r = node.getBoundingClientRect();
        // Carousel chevrons sit on the media; reel arrows sit beside it.
        const besideVideo = r.left >= videoRect.right - 12 || r.right <= videoRect.left + 12;
        if (!besideVideo && !pathLooksLikeReel()) continue;
      }
      seen.add(node);
      found.push(node);
    }
  }
  return found;
}

function isReelViewerOpen(): boolean {
  if (pathLooksLikeReel()) return true;
  const video = largestVisibleVideo();
  if (!video) return false;
  return reelNavButtons(video).length > 0;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('input, textarea, [contenteditable="true"]'));
}

function isInnerScroller(target: EventTarget | null): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = getComputedStyle(el);
    const canScroll =
      (style.overflowY === 'auto' || style.overflowY === 'scroll' || style.overflowY === 'overlay') &&
      el.scrollHeight > el.clientHeight + 8;
    if (canScroll) {
      const hostsReelPager = Boolean(el.querySelector('video')) && el.clientHeight > window.innerHeight * 0.65;
      if (!hostsReelPager) return true;
    }
    el = el.parentElement;
  }
  return false;
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
html[${LOCK_ATTR}] button[aria-label="Next" i],
html[${LOCK_ATTR}] button[aria-label="Previous" i],
html[${LOCK_ATTR}] button[aria-label="Next reel" i],
html[${LOCK_ATTR}] button[aria-label="Previous reel" i],
html[${LOCK_ATTR}] [role="button"][aria-label="Next" i],
html[${LOCK_ATTR}] [role="button"][aria-label="Previous" i],
html[${LOCK_ATTR}] button:has(> svg[aria-label="Next" i]),
html[${LOCK_ATTR}] button:has(> svg[aria-label="Previous" i]),
html[${LOCK_ATTR}] [role="button"]:has(svg[aria-label="Next" i]),
html[${LOCK_ATTR}] [role="button"]:has(svg[aria-label="Previous" i]) {
  display: none !important;
  pointer-events: none !important;
}
`;
  (document.head ?? document.documentElement).appendChild(style);
}

function syncLockAttr(): void {
  const on = active && isReelViewerOpen();
  if (on) {
    ensureStyle();
    document.documentElement.setAttribute(LOCK_ATTR, '1');
  } else {
    document.documentElement.removeAttribute(LOCK_ATTR);
  }
}

function scheduleSync(): void {
  if (scanTimer !== null) return;
  scanTimer = window.setTimeout(() => {
    scanTimer = null;
    syncLockAttr();
  }, 50);
}

function blockEvent(e: Event): void {
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
}

function onWheel(e: WheelEvent): void {
  if (!active || !isReelViewerOpen()) return;
  if (isInnerScroller(e.target)) return;
  blockEvent(e);
}

function onTouchMove(e: TouchEvent): void {
  if (!active || !isReelViewerOpen()) return;
  if (isInnerScroller(e.target)) return;
  blockEvent(e);
}

function onKeyDown(e: KeyboardEvent): void {
  if (!active || !isReelViewerOpen()) return;
  if (isTypingTarget(e.target)) return;
  if (!NAV_KEYS.has(e.key)) return;
  blockEvent(e);
}

function isOverSpeedBar(e: MouseEvent): boolean {
  const bar = document.getElementById('mutegram-speed-bar');
  if (!bar) return false;
  const r = bar.getBoundingClientRect();
  return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
}

function onClick(e: MouseEvent): void {
  if (!active || !isReelViewerOpen()) return;
  if (isOverSpeedBar(e)) return;
  const target = e.target;
  if (!(target instanceof Element)) return;
  const control = target.closest('button, [role="button"]');
  if (!control || !isNavControl(control)) return;
  const video = largestVisibleVideo();
  if (video) {
    const vr = video.getBoundingClientRect();
    const br = control.getBoundingClientRect();
    const besideVideo = br.left >= vr.right - 12 || br.right <= vr.left + 12;
    if (!besideVideo && !pathLooksLikeReel()) return;
  }
  blockEvent(e);
}

function startLock(): void {
  ensureStyle();
  if (!observer) {
    observer = new MutationObserver(() => scheduleSync());
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  window.addEventListener('wheel', onWheel, { capture: true, passive: false });
  window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('click', onClick, true);
  syncLockAttr();
}

function stopLock(): void {
  observer?.disconnect();
  observer = null;
  window.removeEventListener('wheel', onWheel, true);
  window.removeEventListener('touchmove', onTouchMove, true);
  window.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('click', onClick, true);
  if (scanTimer !== null) {
    window.clearTimeout(scanTimer);
    scanTimer = null;
  }
  document.documentElement.removeAttribute(LOCK_ATTR);
  document.getElementById(STYLE_ID)?.remove();
}

export function configureReelLock(enabled: boolean): void {
  const wasActive = active;
  active = enabled;
  if (active && !wasActive) startLock();
  else if (active && wasActive) syncLockAttr();
  else if (!active && wasActive) stopLock();
}
