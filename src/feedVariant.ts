/**
 * Instagram web exposes chronological feeds via undocumented query variants:
 *   /?variant=following  — accounts you follow, newest first
 *   /?variant=favorites  — Favorites list, newest first
 *
 * MuteGram can default Home to Following and/or inject a feed-type switch
 * into the home feed column (above Stories), matching IG’s own tab chrome.
 */

import { t } from './i18n';

export type FeedVariant = 'home' | 'following' | 'favorites';

type FeedVariantOptions = {
  enabled: boolean;
  followingFeedDefault: boolean;
  feedSwitch: boolean;
};

const SESSION_KEY = 'mutegram.feedVariant';
const ROOT_ID = 'mutegram-feed-switch';
const STYLE_ID = 'mutegram-feed-switch-style';

const VARIANTS: FeedVariant[] = ['home', 'following', 'favorites'];

let options: FeedVariantOptions = {
  enabled: false,
  followingFeedDefault: false,
  feedSwitch: false,
};
let navigating = false;
let mountObserver: MutationObserver | null = null;

function isHomePath(): boolean {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  return path === '/';
}

function readUrlVariant(): FeedVariant {
  const raw = new URLSearchParams(location.search).get('variant');
  if (raw === 'following' || raw === 'favorites') return raw;
  return 'home';
}

function readSessionVariant(): FeedVariant | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (raw === 'home' || raw === 'following' || raw === 'favorites') return raw;
  } catch {
    // sessionStorage can throw in locked-down contexts
  }
  return null;
}

function writeSessionVariant(variant: FeedVariant): void {
  try {
    sessionStorage.setItem(SESSION_KEY, variant);
  } catch {
    // ignore
  }
}

function urlForVariant(variant: FeedVariant): string {
  const url = new URL(location.href);
  url.pathname = '/';
  url.hash = '';
  if (variant === 'home') {
    url.searchParams.delete('variant');
  } else {
    url.searchParams.set('variant', variant);
  }
  const search = url.searchParams.toString();
  return search ? `/?${search}` : '/';
}

function navigateToVariant(variant: FeedVariant, mode: 'replace' | 'assign'): void {
  if (navigating) return;
  if (!isHomePath()) return;
  if (readUrlVariant() === variant) return;

  writeSessionVariant(variant);
  navigating = true;
  const target = urlForVariant(variant);
  if (mode === 'replace') location.replace(target);
  else location.assign(target);
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
#${ROOT_ID} {
  display: flex;
  align-items: stretch;
  gap: 0;
  width: 100%;
  margin: 0;
  padding: 0 16px;
  box-sizing: border-box;
  border-bottom: 1px solid #dbdbdb;
  background: transparent;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
html.dark #${ROOT_ID},
html[class*="dark"] #${ROOT_ID},
body._aa4b #${ROOT_ID} {
  border-bottom-color: #262626;
}
#${ROOT_ID} button {
  appearance: none;
  position: relative;
  flex: 0 0 auto;
  margin: 0 20px 0 0;
  padding: 12px 0;
  border: none;
  border-radius: 0;
  background: transparent;
  color: #8e8e8e;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: 0;
  cursor: pointer;
  white-space: nowrap;
}
#${ROOT_ID} button:last-child {
  margin-right: 0;
}
#${ROOT_ID} button:hover {
  color: #262626;
}
#${ROOT_ID} button[aria-pressed="true"] {
  color: #262626;
}
#${ROOT_ID} button[aria-pressed="true"]::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 1px;
  background: #262626;
}
html.dark #${ROOT_ID} button:hover,
html[class*="dark"] #${ROOT_ID} button:hover,
body._aa4b #${ROOT_ID} button:hover,
html.dark #${ROOT_ID} button[aria-pressed="true"],
html[class*="dark"] #${ROOT_ID} button[aria-pressed="true"],
body._aa4b #${ROOT_ID} button[aria-pressed="true"] {
  color: #f5f5f5;
}
html.dark #${ROOT_ID} button[aria-pressed="true"]::after,
html[class*="dark"] #${ROOT_ID} button[aria-pressed="true"]::after,
body._aa4b #${ROOT_ID} button[aria-pressed="true"]::after {
  background: #f5f5f5;
}
@media (prefers-color-scheme: dark) {
  html:not([class*="light"]) #${ROOT_ID} {
    border-bottom-color: #262626;
  }
  html:not([class*="light"]) #${ROOT_ID} button:hover,
  html:not([class*="light"]) #${ROOT_ID} button[aria-pressed="true"] {
    color: #f5f5f5;
  }
  html:not([class*="light"]) #${ROOT_ID} button[aria-pressed="true"]::after {
    background: #f5f5f5;
  }
}
`.trim();
  (document.head ?? document.documentElement).appendChild(style);
}

function removeSwitch(): void {
  document.getElementById(ROOT_ID)?.remove();
  stopMountObserver();
}

function stopMountObserver(): void {
  mountObserver?.disconnect();
  mountObserver = null;
}

function labelFor(variant: FeedVariant): string {
  if (variant === 'following') return t('feedSwitchFollowing');
  if (variant === 'favorites') return t('feedSwitchFavorites');
  return t('feedSwitchHome');
}

/** Prefer the feed column that holds Stories; fall back to main. */
function findFeedHost(): HTMLElement | null {
  const tray =
    document.querySelector('[data-pagelet="story_tray"]') ||
    document.querySelector('[data-pagelet*="StoryTray" i]') ||
    document.querySelector('[data-mutegram-story-tray]');

  if (tray instanceof HTMLElement) {
    let node: HTMLElement = tray;
    for (let i = 0; i < 6; i++) {
      const parent = node.parentElement;
      if (!parent) break;
      if (parent.matches('main, [role="main"], body, html')) break;
      // Prefer a column-width parent (not the full page shell).
      const width = parent.getBoundingClientRect().width;
      if (width >= 400 && width <= 740) return parent;
      node = parent;
    }
    return tray.parentElement;
  }

  const main = document.querySelector('main[role="main"]');
  return main instanceof HTMLElement ? main : null;
}

function buildSwitch(): HTMLElement {
  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.setAttribute('role', 'tablist');
  root.setAttribute('aria-label', t('feedSwitchTitle'));
  root.title = t('feedSwitchTitle');

  const active = readUrlVariant();
  for (const variant of VARIANTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.textContent = labelFor(variant);
    btn.setAttribute('aria-selected', variant === active ? 'true' : 'false');
    btn.setAttribute('aria-pressed', variant === active ? 'true' : 'false');
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (variant === readUrlVariant()) return;
      navigateToVariant(variant, 'assign');
    });
    root.appendChild(btn);
  }
  return root;
}

function placeSwitch(root: HTMLElement, host: HTMLElement): void {
  const tray =
    host.querySelector('[data-pagelet="story_tray"]') ||
    host.querySelector('[data-pagelet*="StoryTray" i]') ||
    host.querySelector('[data-mutegram-story-tray]');

  if (tray && tray.parentElement === host) {
    host.insertBefore(root, tray);
    return;
  }
  if (tray instanceof HTMLElement) {
    tray.parentElement?.insertBefore(root, tray);
    return;
  }
  host.insertBefore(root, host.firstChild);
}

function ensureMountObserver(): void {
  if (mountObserver || !options.feedSwitch || !isHomePath()) return;
  mountObserver = new MutationObserver(() => {
    if (!options.feedSwitch || !isHomePath()) {
      stopMountObserver();
      return;
    }
    if (!document.getElementById(ROOT_ID)) {
      mountSwitch();
    }
  });
  mountObserver.observe(document.documentElement, { childList: true, subtree: true });
}

function mountSwitch(): void {
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => mountSwitch(), { once: true });
    return;
  }

  ensureStyle();

  const host = findFeedHost();
  if (!host) {
    ensureMountObserver();
    return;
  }

  let root = document.getElementById(ROOT_ID) as HTMLElement | null;
  if (!root) {
    root = buildSwitch();
    placeSwitch(root, host);
  } else {
    // Rebuild labels / pressed state; re-home if Instagram re-rendered the column.
    const next = buildSwitch();
    root.replaceWith(next);
    root = next;
    if (!host.contains(root)) {
      placeSwitch(root, host);
    }
  }

  ensureMountObserver();
}

function sync(): void {
  navigating = false;

  if (!options.enabled || (!options.followingFeedDefault && !options.feedSwitch)) {
    removeSwitch();
    return;
  }

  if (!isHomePath()) {
    removeSwitch();
    return;
  }

  const session = readSessionVariant();
  const have = readUrlVariant();

  // Stick to the last in-tab choice from the switch (or a prior default redirect).
  if (session && session !== have) {
    navigateToVariant(session, 'replace');
    return;
  }

  // No session yet: optionally force Following as the landing feed.
  if (!session && options.followingFeedDefault && have !== 'following') {
    navigateToVariant('following', 'replace');
    return;
  }

  if (options.feedSwitch) mountSwitch();
  else removeSwitch();
}

export function configureFeedVariant(next: FeedVariantOptions): void {
  options = next;
  sync();
}
