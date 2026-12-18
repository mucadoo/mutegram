/**
 * Instagram web exposes chronological feeds via undocumented query variants:
 *   /?variant=following  — accounts you follow, newest first
 *   /?variant=favorites  — Favorites list, newest first
 *
 * MuteGram can default Home to Following and/or inject a feed-type switch.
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
  position: fixed;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 200;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid #dbdbdb;
  border-radius: 10px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
html.dark #${ROOT_ID},
html[class*="dark"] #${ROOT_ID},
body._aa4b #${ROOT_ID} {
  background: rgba(0, 0, 0, 0.82);
  border-color: #363636;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
}
#${ROOT_ID} button {
  appearance: none;
  border: none;
  background: transparent;
  color: #737373;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  padding: 7px 12px;
  border-radius: 8px;
  cursor: pointer;
  white-space: nowrap;
}
#${ROOT_ID} button:hover {
  color: #262626;
  background: rgba(0, 0, 0, 0.04);
}
html.dark #${ROOT_ID} button:hover,
html[class*="dark"] #${ROOT_ID} button:hover,
body._aa4b #${ROOT_ID} button:hover {
  color: #f5f5f5;
  background: rgba(255, 255, 255, 0.08);
}
#${ROOT_ID} button[aria-pressed="true"] {
  color: #0095f6;
  background: rgba(0, 149, 246, 0.12);
}
@media (prefers-color-scheme: dark) {
  html:not([class*="light"]) #${ROOT_ID} {
    background: rgba(0, 0, 0, 0.82);
    border-color: #363636;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
  }
  html:not([class*="light"]) #${ROOT_ID} button:hover {
    color: #f5f5f5;
    background: rgba(255, 255, 255, 0.08);
  }
}
`.trim();
  (document.head ?? document.documentElement).appendChild(style);
}

function removeSwitch(): void {
  document.getElementById(ROOT_ID)?.remove();
}

function labelFor(variant: FeedVariant): string {
  if (variant === 'following') return t('feedSwitchFollowing');
  if (variant === 'favorites') return t('feedSwitchFavorites');
  return t('feedSwitchHome');
}

function mountSwitch(): void {
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => mountSwitch(), { once: true });
    return;
  }

  ensureStyle();

  let root = document.getElementById(ROOT_ID) as HTMLElement | null;
  if (!root) {
    root = document.createElement('div');
    root.id = ROOT_ID;
    root.setAttribute('role', 'group');
    root.title = t('feedSwitchTitle');
    document.body.appendChild(root);
  } else {
    root.title = t('feedSwitchTitle');
  }

  const active = readUrlVariant();
  root.replaceChildren();

  for (const variant of VARIANTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = labelFor(variant);
    btn.setAttribute('aria-pressed', variant === active ? 'true' : 'false');
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (variant === readUrlVariant()) return;
      navigateToVariant(variant, 'assign');
    });
    root.appendChild(btn);
  }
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
