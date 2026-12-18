/**
 * Instagram web exposes chronological feeds via undocumented query variants:
 *   /?variant=following  — accounts you follow, newest first
 *   /?variant=favorites  — Favorites list, newest first
 *
 * MuteGram can default Home to Following and/or attach a feed-type dropdown
 * beside the sidebar Home item. Home and the Instagram logo both open the
 * chosen feed variant.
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

const HOME_ARIA_RE =
  /^(home|in[ií]cio|accueil|startseite|pagina\s*iniziale)$/i;
const LOGO_ARIA_RE = /^(instagram)$/i;

let options: FeedVariantOptions = {
  enabled: false,
  followingFeedDefault: false,
  feedSwitch: false,
};
let navigating = false;
let mountObserver: MutationObserver | null = null;
let clickBound = false;
let menuOpen = false;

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
    // ignore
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

function preferredVariant(): FeedVariant {
  return readSessionVariant() ?? (options.followingFeedDefault ? 'following' : 'home');
}

function urlForVariant(variant: FeedVariant): string {
  if (variant === 'home') return '/';
  return `/?variant=${variant}`;
}

function navigateToVariant(variant: FeedVariant, mode: 'replace' | 'assign'): void {
  if (navigating) return;
  writeSessionVariant(variant);
  closeMenu();

  if (isHomePath() && readUrlVariant() === variant) return;

  navigating = true;
  const target = urlForVariant(variant);
  if (mode === 'replace') location.replace(target);
  else location.assign(target);
}

function labelFor(variant: FeedVariant): string {
  if (variant === 'following') return t('feedSwitchFollowing');
  if (variant === 'favorites') return t('feedSwitchFavorites');
  return t('feedSwitchHome');
}

function isHomeHref(href: string | null): boolean {
  if (!href) return false;
  try {
    const u = new URL(href, location.origin);
    const path = u.pathname.replace(/\/+$/, '') || '/';
    if (path !== '/') return false;
    // Allow plain home and our own variant URLs.
    const v = u.searchParams.get('variant');
    return v === null || v === 'following' || v === 'favorites' || v === '';
  } catch {
    return href === '/' || href.startsWith('/?');
  }
}

function linkAria(el: Element): string {
  return (
    el.getAttribute('aria-label') ||
    el.getAttribute('title') ||
    el.querySelector('svg[aria-label]')?.getAttribute('aria-label') ||
    el.querySelector('img[alt]')?.getAttribute('alt') ||
    ''
  ).trim();
}

function findHomeLink(): HTMLAnchorElement | null {
  const candidates = document.querySelectorAll('a[href]');
  for (const el of candidates) {
    if (!(el instanceof HTMLAnchorElement)) continue;
    if (el.closest('article, main[role="main"]')) continue;
    if (!isHomeHref(el.getAttribute('href'))) continue;

    const aria = linkAria(el);
    if (HOME_ARIA_RE.test(aria)) return el;

    // Collapsed / unlabeled: first exact "/" in a nav-like region.
    if (
      (el.getAttribute('href') === '/' || el.getAttribute('href') === '/?') &&
      el.closest('nav, [role="navigation"], [class*="x1iyjqo2"]')
    ) {
      const row = el.parentElement;
      if (row?.querySelector('a[href="/direct"], a[href^="/direct"], a[href="/explore"], a[href="/reels"]')) {
        return el;
      }
    }
  }

  for (const svg of document.querySelectorAll('svg[aria-label]')) {
    const aria = svg.getAttribute('aria-label') || '';
    if (!HOME_ARIA_RE.test(aria.trim())) continue;
    if (svg.closest('article, main[role="main"]')) continue;
    const link = svg.closest('a[href]') as HTMLAnchorElement | null;
    if (link && isHomeHref(link.getAttribute('href'))) return link;
  }
  return null;
}

/** Top-of-sidebar Instagram wordmark / glyph that also links to Home. */
function findLogoLink(): HTMLAnchorElement | null {
  const home = findHomeLink();

  for (const el of document.querySelectorAll('a[href]')) {
    if (!(el instanceof HTMLAnchorElement)) continue;
    if (el === home) continue;
    if (el.closest('article, main[role="main"]')) continue;
    if (!isHomeHref(el.getAttribute('href'))) continue;

    const aria = linkAria(el);
    if (LOGO_ARIA_RE.test(aria)) return el;
  }

  for (const svg of document.querySelectorAll('svg[aria-label]')) {
    const aria = (svg.getAttribute('aria-label') || '').trim();
    if (!LOGO_ARIA_RE.test(aria)) continue;
    if (svg.closest('article, main[role="main"]')) continue;
    const link = svg.closest('a[href]') as HTMLAnchorElement | null;
    if (!link || link === home) continue;
    if (isHomeHref(link.getAttribute('href'))) return link;
  }

  // Fallback: another chrome "/" link above Home in the sidebar.
  if (home) {
    const nav = home.closest('nav, [role="navigation"]') || home.parentElement?.parentElement;
    if (nav) {
      for (const el of nav.querySelectorAll('a[href]')) {
        if (!(el instanceof HTMLAnchorElement)) continue;
        if (el === home) continue;
        if (!isHomeHref(el.getAttribute('href'))) continue;
        if (HOME_ARIA_RE.test(linkAria(el))) continue;
        // Logo is usually the first home-bound link in the sidebar.
        return el;
      }
    }
  }

  return null;
}

function isFeedEntryLink(link: HTMLAnchorElement): boolean {
  if (!isHomeHref(link.getAttribute('href'))) return false;
  if (link.closest('article, main[role="main"]')) return false;
  if (link.id === ROOT_ID || link.closest(`#${ROOT_ID}`)) return false;

  const aria = linkAria(link);
  if (HOME_ARIA_RE.test(aria) || LOGO_ARIA_RE.test(aria)) return true;

  const home = findHomeLink();
  const logo = findLogoLink();
  return link === home || link === logo;
}

function findHomeRow(link: HTMLAnchorElement): HTMLElement {
  let node: HTMLElement = link;
  for (let i = 0; i < 4; i++) {
    const parent = node.parentElement;
    if (!parent) break;
    if (parent.matches('nav, [role="navigation"], body, html')) break;
    // Stop before a parent that holds many primary destinations.
    const tabs = parent.querySelectorAll(
      'a[href="/direct/inbox/"], a[href^="/direct/"], a[href="/explore/"], a[href="/reels/"], a[href="/reels"]',
    ).length;
    if (tabs > 0 && parent !== link.parentElement) break;
    node = parent;
  }
  return node;
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
#${ROOT_ID} {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  margin-left: 2px;
  vertical-align: middle;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
#${ROOT_ID} .mg-feed-chevron {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
#${ROOT_ID} .mg-feed-chevron:hover {
  background: rgba(0, 0, 0, 0.05);
}
html.dark #${ROOT_ID} .mg-feed-chevron:hover,
html[class*="dark"] #${ROOT_ID} .mg-feed-chevron:hover,
body._aa4b #${ROOT_ID} .mg-feed-chevron:hover {
  background: rgba(255, 255, 255, 0.08);
}
#${ROOT_ID} .mg-feed-chevron svg {
  width: 12px;
  height: 12px;
  fill: currentColor;
  opacity: 0.7;
}
#${ROOT_ID} .mg-feed-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 400;
  min-width: 168px;
  padding: 8px 0;
  margin: 0;
  list-style: none;
  background: #ffffff;
  color: #262626;
  border: 1px solid #dbdbdb;
  border-radius: 12px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.15);
}
html.dark #${ROOT_ID} .mg-feed-menu,
html[class*="dark"] #${ROOT_ID} .mg-feed-menu,
body._aa4b #${ROOT_ID} .mg-feed-menu {
  background: #262626;
  color: #f5f5f5;
  border-color: #363636;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.45);
}
#${ROOT_ID} .mg-feed-menu[hidden] {
  display: none !important;
}
#${ROOT_ID} .mg-feed-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 10px 14px;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  text-align: left;
  cursor: pointer;
}
#${ROOT_ID} .mg-feed-option:hover {
  background: rgba(0, 0, 0, 0.04);
}
html.dark #${ROOT_ID} .mg-feed-option:hover,
html[class*="dark"] #${ROOT_ID} .mg-feed-option:hover,
body._aa4b #${ROOT_ID} .mg-feed-option:hover {
  background: rgba(255, 255, 255, 0.08);
}
#${ROOT_ID} .mg-feed-option[aria-checked="true"] {
  font-weight: 600;
}
#${ROOT_ID} .mg-feed-check {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  opacity: 0;
  fill: #0095f6;
}
#${ROOT_ID} .mg-feed-option[aria-checked="true"] .mg-feed-check {
  opacity: 1;
}
@media (prefers-color-scheme: dark) {
  html:not([class*="light"]) #${ROOT_ID} .mg-feed-chevron:hover {
    background: rgba(255, 255, 255, 0.08);
  }
  html:not([class*="light"]) #${ROOT_ID} .mg-feed-menu {
    background: #262626;
    color: #f5f5f5;
    border-color: #363636;
    box-shadow: 0 4px 24px rgba(0, 0, 0, 0.45);
  }
  html:not([class*="light"]) #${ROOT_ID} .mg-feed-option:hover {
    background: rgba(255, 255, 255, 0.08);
  }
}
`.trim();
  (document.head ?? document.documentElement).appendChild(style);
}

function closeMenu(): void {
  menuOpen = false;
  const root = document.getElementById(ROOT_ID);
  if (!root) return;
  const menu = root.querySelector('.mg-feed-menu') as HTMLElement | null;
  const chevron = root.querySelector('.mg-feed-chevron') as HTMLElement | null;
  if (menu) menu.hidden = true;
  chevron?.setAttribute('aria-expanded', 'false');
}

function openMenu(): void {
  const root = document.getElementById(ROOT_ID);
  if (!root) return;
  refreshMenuState(root);
  const menu = root.querySelector('.mg-feed-menu') as HTMLElement | null;
  const chevron = root.querySelector('.mg-feed-chevron') as HTMLElement | null;
  if (menu) menu.hidden = false;
  chevron?.setAttribute('aria-expanded', 'true');
  menuOpen = true;
}

function refreshMenuState(root: HTMLElement): void {
  const active = preferredVariant();
  for (const btn of root.querySelectorAll<HTMLButtonElement>('.mg-feed-option')) {
    const v = btn.dataset.variant as FeedVariant;
    btn.setAttribute('aria-checked', v === active ? 'true' : 'false');
  }
}

function buildDropdown(): HTMLElement {
  const root = document.createElement('span');
  root.id = ROOT_ID;

  const chevron = document.createElement('button');
  chevron.type = 'button';
  chevron.className = 'mg-feed-chevron';
  chevron.setAttribute('aria-label', t('feedSwitchTitle'));
  chevron.setAttribute('aria-haspopup', 'listbox');
  chevron.setAttribute('aria-expanded', 'false');
  chevron.title = t('feedSwitchTitle');
  chevron.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16.5 4.5 9l1.4-1.4 6.1 6.1 6.1-6.1L19.5 9 12 16.5z"/></svg>';
  chevron.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (menuOpen) closeMenu();
    else openMenu();
  });

  const menu = document.createElement('div');
  menu.className = 'mg-feed-menu';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', t('feedSwitchTitle'));
  menu.hidden = true;

  const active = preferredVariant();
  for (const variant of VARIANTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mg-feed-option';
    btn.dataset.variant = variant;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-checked', variant === active ? 'true' : 'false');

    const label = document.createElement('span');
    label.textContent = labelFor(variant);

    const check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    check.setAttribute('class', 'mg-feed-check');
    check.setAttribute('viewBox', '0 0 24 24');
    check.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M9.5 16.5 4.8 11.8l1.4-1.4 3.3 3.3 8.3-8.3 1.4 1.4z');
    check.appendChild(path);

    btn.append(label, check);
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      navigateToVariant(variant, 'assign');
    });
    menu.appendChild(btn);
  }

  root.append(chevron, menu);
  return root;
}

function patchFeedEntryHrefs(): void {
  const next = urlForVariant(preferredVariant());
  for (const link of [findHomeLink(), findLogoLink()]) {
    if (!link) continue;
    if (link.getAttribute('href') !== next) {
      link.setAttribute('href', next);
    }
  }
}

function placeDropdown(root: HTMLElement, link: HTMLAnchorElement): void {
  const row = findHomeRow(link);
  // Prefer sitting immediately after the Home link inside its row.
  if (link.nextSibling) {
    link.parentElement?.insertBefore(root, link.nextSibling);
  } else if (link.parentElement) {
    link.parentElement.appendChild(root);
  } else {
    row.appendChild(root);
  }

  // If the row is a flex column (expanded sidebar), nudge the chevron
  // onto the Home row visually by keeping it inline with the link.
  const parent = root.parentElement;
  if (parent && getComputedStyle(parent).display.includes('flex')) {
    // already fine
  }
}

function removeDropdown(): void {
  document.getElementById(ROOT_ID)?.remove();
  stopMountObserver();
  closeMenu();
}

function stopMountObserver(): void {
  mountObserver?.disconnect();
  mountObserver = null;
}

function ensureMountObserver(): void {
  if (mountObserver || !options.feedSwitch) return;
  mountObserver = new MutationObserver(() => {
    if (!options.feedSwitch) {
      stopMountObserver();
      return;
    }
    patchFeedEntryHrefs();
    const link = findHomeLink();
    if (!document.getElementById(ROOT_ID) && link) {
      mountDropdown();
    }
  });
  mountObserver.observe(document.documentElement, { childList: true, subtree: true });
}

function mountDropdown(): void {
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => mountDropdown(), { once: true });
    return;
  }

  ensureStyle();

  const link = findHomeLink();
  if (!link) {
    ensureMountObserver();
    return;
  }

  let root = document.getElementById(ROOT_ID) as HTMLElement | null;
  if (!root) {
    root = buildDropdown();
    placeDropdown(root, link);
  } else if (!link.parentElement?.contains(root) && !findHomeRow(link).contains(root)) {
    root.remove();
    root = buildDropdown();
    placeDropdown(root, link);
  } else {
    refreshMenuState(root);
  }

  patchFeedEntryHrefs();
  ensureMountObserver();
}

function onDocumentClick(event: MouseEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) return;

  if (menuOpen && !target.closest(`#${ROOT_ID}`)) {
    closeMenu();
  }

  if (!options.enabled) return;
  if (!options.feedSwitch && !options.followingFeedDefault) return;

  // Clicks inside our dropdown are handled by option buttons.
  if (target.closest(`#${ROOT_ID}`)) return;

  const link = target.closest('a[href]') as HTMLAnchorElement | null;
  if (!link || !isFeedEntryLink(link)) return;

  event.preventDefault();
  event.stopPropagation();
  navigateToVariant(preferredVariant(), 'assign');
}

function ensureClickInterceptor(): void {
  if (clickBound) return;
  clickBound = true;
  document.addEventListener('click', onDocumentClick, true);
}

function teardown(): void {
  removeDropdown();
  // Keep click interceptor lightweight; it no-ops when options are off.
}

function sync(): void {
  navigating = false;

  if (!options.enabled || (!options.followingFeedDefault && !options.feedSwitch)) {
    teardown();
    return;
  }

  ensureClickInterceptor();

  if (isHomePath()) {
    const session = readSessionVariant();
    const have = readUrlVariant();

    if (session && session !== have) {
      navigateToVariant(session, 'replace');
      return;
    }

    if (!session && options.followingFeedDefault && have !== 'following') {
      navigateToVariant('following', 'replace');
      return;
    }
  }

  patchFeedEntryHrefs();

  if (options.feedSwitch) mountDropdown();
  else removeDropdown();
}

export function configureFeedVariant(next: FeedVariantOptions): void {
  options = next;
  sync();
}
