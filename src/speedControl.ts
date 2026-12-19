import { t } from './i18n';

const BAR_ID = 'mutegram-speed-bar';
const STYLE_ID = 'mutegram-speed-style';
const BEZEL_ID = 'mutegram-speed-bezel';
const MIN_SPEED = 0.25;
const MAX_SPEED = 4;
const STEP = 0.25;
const MIN_VIDEO_PX = 140;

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
  return best ?? videos[0] ?? null;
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
  top: 12px;
  left: 12px;
  z-index: 40;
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
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 41;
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

function findOverlayHost(video: HTMLVideoElement): HTMLElement {
  let el: HTMLElement | null = video.parentElement;
  while (el && el !== document.body) {
    const pos = getComputedStyle(el).position;
    if (pos === 'relative' || pos === 'absolute' || pos === 'fixed') return el;
    el = el.parentElement;
  }
  const parent = video.parentElement;
  if (parent) {
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    return parent;
  }
  return video;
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

function mountOverlay(): void {
  if (!active) {
    document.getElementById(BAR_ID)?.remove();
    overlayHost = null;
    return;
  }
  ensureStyle();
  const video = pickActiveVideo();
  if (!video) {
    document.getElementById(BAR_ID)?.remove();
    overlayHost = null;
    return;
  }
  const host = findOverlayHost(video);
  let bar = document.getElementById(BAR_ID);
  if (!bar) bar = createBar();
  if (bar.parentElement !== host) host.append(bar);
  overlayHost = host;
  updateSpeedBar();
}

function showBezel(speed: number): void {
  ensureStyle();
  const activeVideo = pickActiveVideo();
  const host = overlayHost ?? (activeVideo ? findOverlayHost(activeVideo) : null);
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
  scanVideos();
}

function stopEngine(): void {
  observer?.disconnect();
  observer = null;
  window.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('resize', scheduleScan);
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
