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
let followRaf: number | null = null;
let trackedVideo: HTMLVideoElement | null = null;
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
  position: fixed;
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
  pointer-events: auto;
  user-select: none;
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
#${BAR_ID} .mg-speed-readout:hover {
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
  position: fixed;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 2147483646;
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
  if (!(target instanceof Node)) return false;
  const bar = document.getElementById(BAR_ID);
  return Boolean(bar && (target === bar || bar.contains(target)));
}

function resumeIfUiPausedVideo(): void {
  const video = uiVideo;
  if (!video || uiVideoWasPaused) return;
  window.setTimeout(() => {
    if (!video.paused) return;
    void video.play().catch(() => {});
  }, 0);
}

function runSpeedUiAction(target: EventTarget | null): void {
  const now = Date.now();
  if (now - lastUiActionAt < 350) return;
  lastUiActionAt = now;

  const btn = target instanceof Element ? target.closest('button') : null;
  if (!btn) return;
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

/** Keep Instagram from treating overlay clicks as tap-to-pause. */
function swallowSpeedUiEvent(e: Event): void {
  if (!active || !isSpeedUiTarget(e.target)) return;

  if (e.type === 'pointerdown' || e.type === 'mousedown' || e.type === 'touchstart') {
    uiVideo = pickActiveVideo();
    uiVideoWasPaused = uiVideo?.paused ?? true;
  }

  // Do not preventDefault on pointerdown — that can cancel the following click.
  if (e.cancelable && (e.type === 'click' || e.type === 'pointerup' || e.type === 'mouseup')) {
    e.preventDefault();
  }
  e.stopPropagation();
  e.stopImmediatePropagation();

  if (e.type === 'pointerup' || e.type === 'click') {
    runSpeedUiAction(e.target);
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

function visibleVideoRect(video: HTMLVideoElement): {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
} | null {
  const rect = video.getBoundingClientRect();
  const top = Math.max(rect.top, 0);
  const left = Math.max(rect.left, 0);
  const right = Math.min(rect.right, window.innerWidth);
  const bottom = Math.min(rect.bottom, window.innerHeight);
  const width = right - left;
  const height = bottom - top;
  if (width < MIN_VIDEO_PX || height < MIN_VIDEO_PX) return null;
  return { top, left, right, bottom, width, height };
}

function hideOverlay(): void {
  const bar = document.getElementById(BAR_ID);
  if (bar) bar.style.display = 'none';
}

function positionOverlay(video: HTMLVideoElement): void {
  const bar = document.getElementById(BAR_ID);
  if (!bar) return;
  const vis = visibleVideoRect(video);
  if (!vis) {
    hideOverlay();
    return;
  }
  bar.style.display = 'inline-flex';

  const barHeight = bar.offsetHeight || 32;
  const barWidth = bar.offsetWidth || 110;
  // Anchor to the on-screen part of the video so the bar stays glued while scrolling.
  let left = vis.left + 12;
  let top = vis.bottom - barHeight - 16;

  const tagged = taggedControlFor(video);
  if (tagged) {
    const tagRect = tagged.getBoundingClientRect();
    const tagVisible =
      tagRect.bottom > vis.top &&
      tagRect.top < vis.bottom &&
      tagRect.right > vis.left &&
      tagRect.left < vis.right;
    if (tagVisible) {
      const proposed = {
        top,
        left,
        right: left + barWidth,
        bottom: top + barHeight,
      };
      if (rectsOverlap(proposed, tagRect)) {
        const above = tagRect.top - barHeight - 8;
        if (above >= vis.top + 8) {
          top = above;
          left = Math.max(vis.left + 12, tagRect.left);
        } else {
          left = Math.min(vis.right - barWidth - 12, tagRect.right + 8);
        }
      }
    }
  }

  top = Math.min(Math.max(top, vis.top + 8), vis.bottom - barHeight - 8);
  left = Math.min(Math.max(left, vis.left + 8), vis.right - barWidth - 8);

  bar.style.top = `${top}px`;
  bar.style.left = `${left}px`;
  bar.style.bottom = 'auto';

  const bezel = document.getElementById(BEZEL_ID);
  if (bezel) {
    bezel.style.left = `${vis.left + vis.width / 2}px`;
    bezel.style.top = `${vis.top + vis.height / 2}px`;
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
  // Portal onto <html> so clicks never land on Instagram's tap-to-pause layer.
  const host = document.documentElement;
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

function followOverlay(): void {
  followRaf = null;
  if (!active) return;
  const video = pickActiveVideo();
  if (video) {
    trackedVideo = video;
    if (document.getElementById(BAR_ID)) positionOverlay(video);
    else mountOverlay();
  } else {
    hideOverlay();
    trackedVideo = null;
  }
  followRaf = window.requestAnimationFrame(followOverlay);
}

function startFollowLoop(): void {
  if (followRaf !== null) return;
  followRaf = window.requestAnimationFrame(followOverlay);
}

function stopFollowLoop(): void {
  if (followRaf !== null) {
    window.cancelAnimationFrame(followRaf);
    followRaf = null;
  }
  trackedVideo = null;
  cachedTagged = null;
  cachedTaggedVideo = null;
}

function showBezel(speed: number): void {
  ensureStyle();
  const activeVideo = pickActiveVideo();
  if (!activeVideo && !overlayHost) return;
  const host = document.documentElement;
  let bezel = document.getElementById(BEZEL_ID) as HTMLElement | null;
  if (!bezel) {
    bezel = document.createElement('div');
    bezel.id = BEZEL_ID;
    const chip = document.createElement('div');
    chip.className = 'mg-bezel-chip';
    bezel.append(chip);
  }
  if (bezel.parentElement !== host) host.append(bezel);
  if (activeVideo) positionOverlay(activeVideo);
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
  startFollowLoop();
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend']) {
    window.addEventListener(type, swallowSpeedUiEvent, true);
  }
  scanVideos();
}

function stopEngine(): void {
  observer?.disconnect();
  observer = null;
  window.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('resize', scheduleScan);
  window.removeEventListener('scroll', scheduleScan, true);
  stopFollowLoop();
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend']) {
    window.removeEventListener(type, swallowSpeedUiEvent, true);
  }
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
