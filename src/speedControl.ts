import { t } from './i18n';

const BAR_ID = 'mutegram-speed-bar';
const STYLE_ID = 'mutegram-speed-style';
const BEZEL_ID = 'mutegram-speed-bezel';
const MIN_SPEED = 0.25;
const MAX_SPEED = 4;
const STEP = 0.25;
const MIN_VIDEO_PX = 140;
const TAGGED_LABEL_RE =
  /tag(?:ged|s)?|marca(?:ç|c)(?:ão|ões|oes)|etiqueta|identifi|contrassegn|markierung|pessoas marcadas|personas etiquetadas|persone taggate|personnes identifi/i;

export interface SpeedConfig {
  enabled: boolean;
  defaultSpeed: number; // 0 = remember lastSpeed
  lastSpeed: number;
}

let active = false;
let currentDefaultSpeed = 0;
let preferredSpeed = 1;
let syncedDefaultSpeed = 0;
let syncedLastSpeed = 1;
let overlayHost: HTMLElement | null = null;
let observer: MutationObserver | null = null;
let saveTimer: number | null = null;
let bezelTimer: number | null = null;
let scanTimer: number | null = null;
let lastUiActionAt = 0;
let uiVideo: HTMLVideoElement | null = null;
let uiVideoWasPaused = true;
let uiGuardUntil = 0;
let uiListenersBound = false;
let trackedVideo: HTMLVideoElement | null = null;
const lastPauseAt = new WeakMap<HTMLVideoElement, number>();
const UI_GUARD_MS = 700;
const RECENT_PAUSE_MS = 80;
let cachedTagged: HTMLElement | null = null;
let cachedTaggedVideo: HTMLVideoElement | null = null;
let cachedTaggedAt = 0;
const boundVideos = new WeakSet<HTMLVideoElement>();

function clampSpeed(value: number): number {
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(value * 100) / 100));
}

function currentTargetSpeed(): number {
  return currentDefaultSpeed > 0 ? currentDefaultSpeed : preferredSpeed;
}

function formatBarReadout(speed: number): string {
  const rounded = Math.round(speed * 100) / 100;
  if (rounded === 1) return '1x';
  return Number.isInteger(rounded) ? `${rounded}x` : `${rounded.toFixed(2)}x`;
}

function persistLastSpeed(speed: number): void {
  if (currentDefaultSpeed > 0) return;
  if (saveTimer !== null) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    void chrome.storage.sync.set({ lastSpeed: speed });
  }, 150);
}

function isControllableVideo(video: HTMLVideoElement): boolean {
  if (!video.isConnected) return false;
  const w = video.clientWidth || video.offsetWidth;
  const h = video.clientHeight || video.offsetHeight;
  if (w < MIN_VIDEO_PX || h < MIN_VIDEO_PX) return false;
  return true;
}

function listVideos(): HTMLVideoElement[] {
  return [...document.querySelectorAll('video')].filter(isControllableVideo);
}

function visibleArea(video: HTMLVideoElement): number {
  const r = video.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
  const h = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
  return w * h;
}

function pickActiveVideo(): HTMLVideoElement | null {
  const videos = listVideos();
  if (videos.length === 0) return null;
  let best: HTMLVideoElement | null = null;
  let bestScore = 0;
  for (const video of videos) {
    const area = visibleArea(video);
    if (area < MIN_VIDEO_PX * MIN_VIDEO_PX) continue;
    const score = area + (video.paused ? 0 : 10_000);
    if (score > bestScore) {
      bestScore = score;
      best = video;
    }
  }
  return best;
}

function applyRate(video: HTMLVideoElement, speed: number): void {
  if (Math.abs(video.playbackRate - speed) > 0.001) {
    try {
      video.playbackRate = speed;
    } catch {
      /* some players reject until metadata */
    }
  }
}

function applyTargetToAll(): void {
  const target = currentTargetSpeed();
  for (const video of listVideos()) applyRate(video, target);
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
#${BAR_ID} {
  position: absolute;
  top: auto;
  bottom: 16px;
  left: 12px;
  z-index: 2147483646;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  pointer-events: auto !important;
  user-select: none;
}
#${BAR_ID} * {
  pointer-events: auto !important;
}
#${BAR_ID} button {
  appearance: none;
  border: 0;
  margin: 0;
  padding: 0;
  background: transparent;
  color: #fff;
  cursor: pointer;
  font: inherit;
}
#${BAR_ID} .mg-speed-btn {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  font-size: 16px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
#${BAR_ID} .mg-speed-btn:hover,
#${BAR_ID} .mg-speed-readout:hover,
#${BAR_ID} .mg-speed-btn.mg-hover,
#${BAR_ID} .mg-speed-readout.mg-hover {
  background: rgba(255, 255, 255, 0.16);
}
#${BAR_ID} .mg-speed-readout {
  min-width: 42px;
  height: 26px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
}
#${BEZEL_ID} {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 31;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.15s ease;
}
#${BEZEL_ID}.mg-show { opacity: 1; }
#${BEZEL_ID} .mg-bezel-chip {
  min-width: 72px;
  padding: 10px 16px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.72);
  color: #fff;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 18px;
  font-weight: 600;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
`;
  (document.head ?? document.documentElement).appendChild(style);
}

function updateSpeedBar(): void {
  const readout = document.querySelector<HTMLElement>(`#${BAR_ID} .mg-speed-readout`);
  if (!readout) return;
  // Always show the remembered/target speed — never the load-time 1x reset.
  readout.textContent = formatBarReadout(currentTargetSpeed());
}

function createBar(): HTMLElement {
  const bar = document.createElement('div');
  bar.id = BAR_ID;
  bar.setAttribute('aria-label', t('playbackSpeedAria'));

  const dec = document.createElement('button');
  dec.type = 'button';
  dec.className = 'mg-speed-btn';
  dec.textContent = '−';
  dec.title = t('speedDecreaseAria');
  dec.setAttribute('aria-label', t('speedDecreaseAria'));
  dec.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    stepSpeed(-STEP);
  });

  const readout = document.createElement('button');
  readout.type = 'button';
  readout.className = 'mg-speed-readout';
  readout.title = t('speedResetAria');
  readout.setAttribute('aria-label', t('speedResetAria'));
  readout.textContent = formatBarReadout(currentTargetSpeed());
  readout.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    applySpeed(1);
    showBezel(1);
  });

  const inc = document.createElement('button');
  inc.type = 'button';
  inc.className = 'mg-speed-btn';
  inc.textContent = '+';
  inc.title = t('speedIncreaseAria');
  inc.setAttribute('aria-label', t('speedIncreaseAria'));
  inc.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    stepSpeed(STEP);
  });

  bar.append(dec, readout, inc);
  bar.addEventListener('click', (e) => e.stopPropagation());
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());
  return bar;
}

function isSpeedUiTarget(target: EventTarget | null): boolean {
  const bar = document.getElementById(BAR_ID);
  if (!bar) return false;
  if (target instanceof Node && (target === bar || bar.contains(target))) return true;
  return false;
}

function eventPathHasSpeedUi(e: Event): boolean {
  const bar = document.getElementById(BAR_ID);
  if (!bar) return false;
  return e.composedPath().some((node) => node === bar || (node instanceof Node && bar.contains(node)));
}

function eventClientPoint(e: Event): { x: number; y: number } | null {
  if (e instanceof MouseEvent) return { x: e.clientX, y: e.clientY };
  if (typeof TouchEvent !== 'undefined' && e instanceof TouchEvent) {
    const touch = e.changedTouches[0] ?? e.touches[0];
    if (touch) return { x: touch.clientX, y: touch.clientY };
  }
  return null;
}

function speedBarRect(): DOMRect | null {
  const bar = document.getElementById(BAR_ID);
  if (!bar || bar.style.display === 'none') return null;
  const rect = bar.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return null;
  return rect;
}

function pointInRect(point: { x: number; y: number }, rect: DOMRect): boolean {
  return point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
}

function isSpeedUiEvent(e: Event): boolean {
  if (isSpeedUiTarget(e.target) || eventPathHasSpeedUi(e)) return true;
  const point = eventClientPoint(e);
  const rect = speedBarRect();
  return Boolean(point && rect && pointInRect(point, rect));
}

function speedButtonAtPoint(point: { x: number; y: number } | null): HTMLButtonElement | null {
  const bar = document.getElementById(BAR_ID);
  if (!bar || !point) return null;
  for (const btn of bar.querySelectorAll('button')) {
    if (pointInRect(point, btn.getBoundingClientRect())) return btn;
  }
  return null;
}

let hoverCursorEl: HTMLElement | null = null;
let hoverCursorPrev = '';

function restoreHoverCursor(): void {
  if (!hoverCursorEl) return;
  hoverCursorEl.style.cursor = hoverCursorPrev;
  hoverCursorEl = null;
  hoverCursorPrev = '';
}

function syncSpeedHover(point: { x: number; y: number } | null): void {
  const bar = document.getElementById(BAR_ID);
  const hovered = active && point ? speedButtonAtPoint(point) : null;
  if (bar) {
    for (const btn of bar.querySelectorAll('button')) {
      btn.classList.toggle('mg-hover', btn === hovered);
    }
  }

  if (!hovered || !point) {
    restoreHoverCursor();
    return;
  }

  const top = document.elementFromPoint(point.x, point.y);
  if (!(top instanceof HTMLElement) || isSpeedUiTarget(top)) {
    restoreHoverCursor();
    return;
  }
  if (hoverCursorEl !== top) {
    restoreHoverCursor();
    hoverCursorEl = top;
    hoverCursorPrev = top.style.cursor;
  }
  top.style.cursor = 'pointer';
}

function onSpeedPointerMove(e: Event): void {
  syncSpeedHover(eventClientPoint(e));
}

function clearSpeedHover(): void {
  syncSpeedHover(null);
}

function videoWasPlayingForUi(video: HTMLVideoElement): boolean {
  if (!video.paused) return true;
  // Instagram’s fullscreen player can pause on pointerdown before our snapshot.
  const pausedAt = lastPauseAt.get(video) ?? 0;
  return pausedAt > 0 && Date.now() - pausedAt <= RECENT_PAUSE_MS;
}

function uiTargetVideo(): HTMLVideoElement | null {
  const video =
    trackedVideo?.isConnected && visibleArea(trackedVideo) > 0 ? trackedVideo : pickActiveVideo();
  if (video) bindVideo(video);
  return video;
}

function tryResumeUiVideo(): void {
  const video = uiVideo;
  if (!active || !video || uiVideoWasPaused || Date.now() > uiGuardUntil) return;
  if (!video.paused) return;
  void video.play().catch(() => {});
}

function resumeIfUiPausedVideo(): void {
  tryResumeUiVideo();
  window.setTimeout(tryResumeUiVideo, 0);
  window.setTimeout(tryResumeUiVideo, 50);
  window.setTimeout(tryResumeUiVideo, 160);
  window.setTimeout(tryResumeUiVideo, 320);
}

function onVideoPauseForUi(ev: Event): void {
  const video = ev.currentTarget;
  if (!(video instanceof HTMLVideoElement)) return;
  lastPauseAt.set(video, Date.now());
  if (video === uiVideo) tryResumeUiVideo();
}

function runSpeedUiAction(target: EventTarget | null, point: { x: number; y: number } | null): void {
  // Reels put a full-size tap button over the video. closest('button') on that
  // overlay would steal the action, so only trust buttons that belong to our bar.
  const fromBar =
    target instanceof Element ? target.closest(`#${BAR_ID} button`) : null;
  const btn = speedButtonAtPoint(point) ?? (fromBar as HTMLButtonElement | null);
  if (!btn) return;

  const now = Date.now();
  if (now - lastUiActionAt < 350) return;
  lastUiActionAt = now;

  const label = btn.getAttribute('aria-label') ?? '';
  if (label === t('speedDecreaseAria')) {
    stepSpeed(-STEP);
  } else if (label === t('speedIncreaseAria')) {
    stepSpeed(STEP);
  } else if (label === t('speedResetAria')) {
    applySpeed(1);
    showBezel(1);
  }
  resumeIfUiPausedVideo();
}

function bindSpeedUiListeners(): void {
  if (uiListenersBound) return;
  uiListenersBound = true;
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend']) {
    window.addEventListener(type, swallowSpeedUiEvent, true);
  }
  window.addEventListener('pointermove', onSpeedPointerMove, true);
  window.addEventListener('mousemove', onSpeedPointerMove, true);
  document.documentElement.addEventListener('mouseleave', clearSpeedHover);
}

/** Keep Instagram from treating overlay clicks as tap-to-pause. */
function swallowSpeedUiEvent(e: Event): void {
  if (!active || !isSpeedUiEvent(e)) return;

  if (e.type === 'pointerdown' || e.type === 'mousedown' || e.type === 'touchstart') {
    uiVideo = uiTargetVideo();
    uiVideoWasPaused = uiVideo ? !videoWasPlayingForUi(uiVideo) : true;
    uiGuardUntil = Date.now() + UI_GUARD_MS;
  }

  // Do not preventDefault on pointerdown — that can cancel the following click.
  if (e.cancelable && (e.type === 'click' || e.type === 'pointerup' || e.type === 'mouseup')) {
    e.preventDefault();
  }
  e.stopPropagation();
  e.stopImmediatePropagation();

  if (e.type === 'pointerup' || e.type === 'click' || e.type === 'touchend') {
    runSpeedUiAction(e.target, eventClientPoint(e));
    resumeIfUiPausedVideo();
  }
}

function taggedControlLabel(el: Element): string {
  return (
    el.getAttribute('aria-label') ||
    el.querySelector('svg')?.getAttribute('aria-label') ||
    el.textContent ||
    ''
  ).trim();
}

function findTaggedAccountsControl(video: HTMLVideoElement): HTMLElement | null {
  const root =
    video.closest('article') ??
    video.closest('[role="dialog"]') ??
    video.parentElement ??
    document.body;
  const videoRect = video.getBoundingClientRect();
  const nodes = root.querySelectorAll<HTMLElement>('button, [role="button"], svg[aria-label]');

  for (const node of nodes) {
    if (!TAGGED_LABEL_RE.test(taggedControlLabel(node))) continue;
    const control =
      node instanceof SVGElement
        ? ((node.closest('button, [role="button"]') as HTMLElement | null) ?? node.parentElement)
        : node;
    if (!control) continue;
    const r = control.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) continue;
    const overlapsVideo =
      r.bottom > videoRect.top &&
      r.top < videoRect.bottom &&
      r.right > videoRect.left &&
      r.left < videoRect.right;
    if (!overlapsVideo) continue;
    // Tagged control lives on the media, usually lower-left.
    if (r.top < videoRect.top + videoRect.height * 0.45) continue;
    return control;
  }

  // Fallback: unlabeled tag icon sitting in the video's bottom-left corner.
  for (const node of root.querySelectorAll<HTMLElement>('button, [role="button"]')) {
    if (node.closest(`#${BAR_ID}`)) continue;
    const r = node.getBoundingClientRect();
    if (r.width < 16 || r.height < 16 || r.width > 72 || r.height > 72) continue;
    const inBottomLeft =
      r.left >= videoRect.left - 4 &&
      r.left <= videoRect.left + 80 &&
      r.bottom <= videoRect.bottom + 4 &&
      r.bottom >= videoRect.bottom - 80;
    if (inBottomLeft) return node;
  }
  return null;
}

function rectsOverlap(
  a: { top: number; left: number; right: number; bottom: number },
  b: DOMRect,
  pad = 6,
): boolean {
  return !(
    a.right + pad < b.left ||
    a.left - pad > b.right ||
    a.bottom + pad < b.top ||
    a.top - pad > b.bottom
  );
}

function hideOverlay(): void {
  const bar = document.getElementById(BAR_ID);
  if (bar) bar.style.display = 'none';
  clearSpeedHover();
}

function ensurePositioned(el: HTMLElement): void {
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
}

function findOverlayHost(video: HTMLVideoElement): HTMLElement {
  const tagged = taggedControlFor(video);
  if (tagged) {
    let el: HTMLElement | null = tagged.parentElement;
    while (el && el !== document.body) {
      if (el.contains(video)) {
        ensurePositioned(el);
        return el;
      }
      el = el.parentElement;
    }
  }

  let node: HTMLElement | null = video.parentElement;
  while (node && node !== document.body) {
    const pos = getComputedStyle(node).position;
    if (
      (pos === 'relative' || pos === 'absolute' || pos === 'fixed') &&
      node.clientWidth >= Math.min(video.clientWidth, MIN_VIDEO_PX)
    ) {
      return node;
    }
    node = node.parentElement;
  }

  const parent = video.parentElement ?? video;
  ensurePositioned(parent);
  return parent;
}

function positionOverlay(video: HTMLVideoElement): void {
  const bar = document.getElementById(BAR_ID);
  const host = overlayHost;
  if (!bar || !host) return;
  bar.style.display = 'inline-flex';
  bar.style.top = 'auto';
  bar.style.right = 'auto';
  bar.style.left = '12px';
  bar.style.bottom = '16px';

  const tagged = taggedControlFor(video);
  if (tagged && host.contains(tagged)) {
    const hostRect = host.getBoundingClientRect();
    const tagRect = tagged.getBoundingClientRect();
    const barHeight = bar.offsetHeight || 32;
    const barWidth = bar.offsetWidth || 110;
    const proposed = {
      top: hostRect.bottom - 16 - barHeight,
      left: hostRect.left + 12,
      right: hostRect.left + 12 + barWidth,
      bottom: hostRect.bottom - 16,
    };
    if (rectsOverlap(proposed, tagRect)) {
      bar.style.left = `${Math.max(12, tagRect.left - hostRect.left)}px`;
      bar.style.bottom = `${Math.max(16, hostRect.bottom - tagRect.top + 8)}px`;
    }
  }

  const bezel = document.getElementById(BEZEL_ID);
  if (bezel) {
    bezel.style.left = '50%';
    bezel.style.top = '50%';
  }
}

function mountOverlay(): void {
  if (!active) {
    document.getElementById(BAR_ID)?.remove();
    overlayHost = null;
    return;
  }
  ensureStyle();
  const video = pickActiveVideo();
  if (!video) {
    hideOverlay();
    overlayHost = null;
    trackedVideo = null;
    return;
  }
  const host = findOverlayHost(video);
  let bar = document.getElementById(BAR_ID);
  if (!bar) bar = createBar();
  if (bar.parentElement !== host) host.append(bar);
  overlayHost = host;
  trackedVideo = video;
  positionOverlay(video);
  updateSpeedBar();
}

function taggedControlFor(video: HTMLVideoElement): HTMLElement | null {
  const now = performance.now();
  if (
    cachedTaggedVideo === video &&
    cachedTagged?.isConnected &&
    now - cachedTaggedAt < 250
  ) {
    return cachedTagged;
  }
  cachedTaggedVideo = video;
  cachedTagged = findTaggedAccountsControl(video);
  cachedTaggedAt = now;
  return cachedTagged;
}

function showBezel(speed: number): void {
  ensureStyle();
  const host = overlayHost;
  if (!host) return;
  let bezel = document.getElementById(BEZEL_ID) as HTMLElement | null;
  if (!bezel) {
    bezel = document.createElement('div');
    bezel.id = BEZEL_ID;
    const chip = document.createElement('div');
    chip.className = 'mg-bezel-chip';
    bezel.append(chip);
  }
  if (bezel.parentElement !== host) host.append(bezel);
  const chip = bezel.querySelector<HTMLElement>('.mg-bezel-chip');
  if (chip) chip.textContent = formatBarReadout(speed);
  bezel.classList.add('mg-show');
  if (bezelTimer !== null) window.clearTimeout(bezelTimer);
  bezelTimer = window.setTimeout(() => {
    bezelTimer = null;
    bezel?.classList.remove('mg-show');
  }, 700);
}

function applySpeed(speed: number, save = true): void {
  const clamped = clampSpeed(speed);
  preferredSpeed = clamped;
  applyTargetToAll();
  updateSpeedBar();
  if (save) persistLastSpeed(clamped);
}

function stepSpeed(delta: number): void {
  const next = clampSpeed(currentTargetSpeed() + delta);
  applySpeed(next);
  showBezel(next);
}

function onVideoEvent(ev: Event): void {
  const video = ev.currentTarget;
  if (!(video instanceof HTMLVideoElement) || !active) return;
  applyRate(video, currentTargetSpeed());
  updateSpeedBar();
  scheduleScan();
}

function bindVideo(video: HTMLVideoElement): void {
  if (boundVideos.has(video)) return;
  boundVideos.add(video);
  video.addEventListener('loadedmetadata', onVideoEvent);
  video.addEventListener('loadstart', onVideoEvent);
  video.addEventListener('play', onVideoEvent);
  video.addEventListener('playing', onVideoEvent);
  video.addEventListener('ratechange', onVideoEvent);
  video.addEventListener('pause', onVideoPauseForUi);
}

function scanVideos(): void {
  if (!active) return;
  for (const video of document.querySelectorAll('video')) {
    if (!(video instanceof HTMLVideoElement)) continue;
    bindVideo(video);
    if (isControllableVideo(video)) applyRate(video, currentTargetSpeed());
  }
  mountOverlay();
}

function scheduleScan(): void {
  if (scanTimer !== null) return;
  scanTimer = window.setTimeout(() => {
    scanTimer = null;
    scanVideos();
  }, 50);
}

function onKeyDown(e: KeyboardEvent): void {
  if (!active) return;
  if (e.defaultPrevented) return;
  const target = e.target as HTMLElement | null;
  if (target && (target.closest('input, textarea, [contenteditable="true"]'))) return;

  if (e.shiftKey && (e.key === '.' || e.key === '>')) {
    e.preventDefault();
    stepSpeed(STEP);
    return;
  }
  if (e.shiftKey && (e.key === ',' || e.key === '<')) {
    e.preventDefault();
    stepSpeed(-STEP);
    return;
  }
  if (e.shiftKey && e.key === 'Backspace') {
    e.preventDefault();
    applySpeed(1);
    showBezel(1);
  }
}

function startEngine(target: number): void {
  preferredSpeed = target;
  ensureStyle();
  if (!observer) {
    observer = new MutationObserver(() => scheduleScan());
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', scheduleScan);
  window.addEventListener('scroll', scheduleScan, true);
  bindSpeedUiListeners();
  scanVideos();
}

function stopEngine(): void {
  observer?.disconnect();
  observer = null;
  window.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('resize', scheduleScan);
  window.removeEventListener('scroll', scheduleScan, true);
  trackedVideo = null;
  cachedTagged = null;
  cachedTaggedVideo = null;
  uiGuardUntil = 0;
  uiVideo = null;
  if (scanTimer !== null) {
    window.clearTimeout(scanTimer);
    scanTimer = null;
  }
  if (bezelTimer !== null) {
    window.clearTimeout(bezelTimer);
    bezelTimer = null;
  }
  document.getElementById(BAR_ID)?.remove();
  document.getElementById(BEZEL_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();
  overlayHost = null;
  clearSpeedHover();
  for (const video of listVideos()) applyRate(video, 1);
}

export function configureSpeedControl(config: SpeedConfig): void {
  const wasActive = active;
  active = config.enabled;

  const defaultChanged = config.defaultSpeed !== syncedDefaultSpeed;
  const lastChanged = config.lastSpeed !== syncedLastSpeed;
  syncedDefaultSpeed = config.defaultSpeed;
  syncedLastSpeed = config.lastSpeed;
  currentDefaultSpeed = config.defaultSpeed;

  const storedTarget = clampSpeed(config.defaultSpeed > 0 ? config.defaultSpeed : config.lastSpeed);

  if (active && !wasActive) {
    startEngine(storedTarget);
    return;
  }
  if (active && wasActive) {
    // Keep the in-memory speed across SPA navigations while lastSpeed is still saving.
    if (config.defaultSpeed > 0 && defaultChanged) {
      preferredSpeed = storedTarget;
    } else if (config.defaultSpeed <= 0 && lastChanged) {
      preferredSpeed = storedTarget;
    } else if (defaultChanged && config.defaultSpeed <= 0) {
      preferredSpeed = storedTarget;
    }
    applyTargetToAll();
    mountOverlay();
    return;
  }
  if (!active && wasActive) stopEngine();
}

// Bind at document_start so speed-bar clicks are swallowed before Instagram’s
// fullscreen tap-to-pause handlers register.
bindSpeedUiListeners();
