/**
 * Instagram web exposes feed modes via undocumented query variants:
 *   /?variant=home       — algorithmic Home (default)
 *   /?variant=following  — accounts you follow, newest first
 *   /?variant=favorites  — Favorites list, newest first
 *
 * MuteGram can set a default feed (popup) used only on first Home load when
 * the URL has no ?variant= — then optionally inject three sidebar buttons
 * (Home / Following / Favorites). Instagram’s own Home + logo open
 * /?variant=home.
 */

import { FEED_VARIANTS, type FeedVariant } from './shared';
import { t } from './i18n';

export type { FeedVariant };

type FeedVariantOptions = {
  enabled: boolean;
  defaultFeed: FeedVariant;
  feedSwitch: boolean;
};

/** Marks that the one-time default-feed redirect already ran this tab. */
const APPLIED_KEY = 'mutegram.defaultFeedApplied';
const ROOT_ID = 'mutegram-feed-switch';
const STYLE_ID = 'mutegram-feed-switch-style';

const HOME_ARIA_RE =
  /^(home|in[ií]cio|accueil|startseite|pagina\s*iniziale)$/i;
const LOGO_ARIA_RE = /^(instagram)$/i;

let options: FeedVariantOptions = {
  enabled: false,
  defaultFeed: 'home',
  feedSwitch: false,
};
let navigating = false;
let mountObserver: MutationObserver | null = null;
let clickBound = false;

function isHomePath(): boolean {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  return path === '/';
}

function hasExplicitVariant(): boolean {
  return new URLSearchParams(location.search).has('variant');
}

function readUrlVariant(): FeedVariant {
  const raw = new URLSearchParams(location.search).get('variant');
  if (raw === 'following' || raw === 'favorites' || raw === 'home') return raw;
  // Bare `/` with no variant — treat as unspecified Home until redirected.
  return 'home';
}

function hasAppliedDefault(): boolean {
  try {
    return sessionStorage.getItem(APPLIED_KEY) === '1';
  } catch {
    return false;
  }
}

function markDefaultApplied(): void {
  try {
    sessionStorage.setItem(APPLIED_KEY, '1');
  } catch {
    // ignore
  }
}

function urlForVariant(variant: FeedVariant): string {
  return `/?variant=${variant}`;
}

function navigateToVariant(variant: FeedVariant, mode: 'replace' | 'assign'): void {
  if (navigating) return;
  markDefaultApplied();

  // Bare `/` is not the same as /?variant=home — still navigate.
  if (isHomePath() && hasExplicitVariant() && readUrlVariant() === variant) {
    refreshButtons();
    return;
  }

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
    const v = u.searchParams.get('variant');
    return v === null || v === 'home' || v === 'following' || v === 'favorites' || v === '';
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
    if (el.closest(`#${ROOT_ID}`)) continue;
    if (!isHomeHref(el.getAttribute('href'))) continue;

    const aria = linkAria(el);
    if (HOME_ARIA_RE.test(aria)) return el;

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
    if (svg.closest('article, main[role="main"], #' + ROOT_ID)) continue;
    const link = svg.closest('a[href]') as HTMLAnchorElement | null;
    if (link && isHomeHref(link.getAttribute('href'))) return link;
  }
  return null;
}

function findLogoLink(): HTMLAnchorElement | null {
  const home = findHomeLink();

  for (const el of document.querySelectorAll('a[href]')) {
    if (!(el instanceof HTMLAnchorElement)) continue;
    if (el === home) continue;
    if (el.closest('article, main[role="main"], #' + ROOT_ID)) continue;
    if (!isHomeHref(el.getAttribute('href'))) continue;
    if (LOGO_ARIA_RE.test(linkAria(el))) return el;
  }

  for (const svg of document.querySelectorAll('svg[aria-label]')) {
    const aria = (svg.getAttribute('aria-label') || '').trim();
    if (!LOGO_ARIA_RE.test(aria)) continue;
    if (svg.closest('article, main[role="main"], #' + ROOT_ID)) continue;
    const link = svg.closest('a[href]') as HTMLAnchorElement | null;
    if (!link || link === home) continue;
    if (isHomeHref(link.getAttribute('href'))) return link;
  }

  if (home) {
    const nav = home.closest('nav, [role="navigation"]') || home.parentElement?.parentElement;
    if (nav) {
      for (const el of nav.querySelectorAll('a[href]')) {
        if (!(el instanceof HTMLAnchorElement)) continue;
        if (el === home || el.closest(`#${ROOT_ID}`)) continue;
        if (!isHomeHref(el.getAttribute('href'))) continue;
        if (HOME_ARIA_RE.test(linkAria(el))) continue;
        return el;
      }
    }
  }

  return null;
}

function isFeedEntryLink(link: HTMLAnchorElement): boolean {
  if (!isHomeHref(link.getAttribute('href'))) return false;
  if (link.closest('article, main[role="main"]')) return false;
  if (link.closest(`#${ROOT_ID}`)) return false;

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
  display: flex;
  flex-direction: column;
  gap: 0;
  width: 100%;
  margin: 0;
  padding: 0;
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
#${ROOT_ID} .mg-feed-btn {
  appearance: none;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  box-sizing: border-box;
  margin: 0;
  padding: 12px 12px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 16px;
  font-weight: 400;
  line-height: 1.2;
  text-align: left;
  text-decoration: none;
  cursor: pointer;
}
#${ROOT_ID} .mg-feed-btn:hover {
  background: rgba(0, 0, 0, 0.05);
}
#${ROOT_ID} .mg-feed-btn[aria-current="page"] {
  font-weight: 700;
}
#${ROOT_ID} .mg-feed-icon {
  width: 24px;
  height: 24px;
  flex: 0 0 auto;
  fill: currentColor;
}
#${ROOT_ID} .mg-feed-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
html.dark #${ROOT_ID} .mg-feed-btn:hover,
html[class*="dark"] #${ROOT_ID} .mg-feed-btn:hover,
body._aa4b #${ROOT_ID} .mg-feed-btn:hover {
  background: rgba(255, 255, 255, 0.08);
}
@media (prefers-color-scheme: dark) {
  html:not([class*="light"]) #${ROOT_ID} .mg-feed-btn:hover {
    background: rgba(255, 255, 255, 0.08);
  }
}
/* Narrow / collapsed sidebar: icon-only */
@media (max-width: 1263px) {
  #${ROOT_ID} .mg-feed-btn {
    justify-content: center;
    padding: 12px;
  }
  #${ROOT_ID} .mg-feed-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
}
`.trim();
  (document.head ?? document.documentElement).appendChild(style);
}

function iconSvg(variant: FeedVariant): string {
  if (variant === 'following') {
    return '<svg class="mg-feed-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 12c4.4 0 8 2.2 8 5v1H4v-1c0-2.8 3.6-5 8-5z"/></svg>';
  }
  if (variant === 'favorites') {
    return '<svg class="mg-feed-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 17.3-6.2 3.7 1.7-7L2 9.3l7.1-.6L12 2l2.9 6.7 7.1.6-5.5 4.7 1.7 7z"/></svg>';
  }
  return '<svg class="mg-feed-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.005 16.545a2.997 2.997 0 0 1 2.997-2.997A2.997 2.997 0 0 1 15 16.545V22h7V11.543L12 2 2 11.543V22h7.005Z"/></svg>';
}

function activeVariant(): FeedVariant {
  return isHomePath() ? readUrlVariant() : 'home';
}

function refreshButtons(): void {
  const root = document.getElementById(ROOT_ID);
  if (!root) return;
  const active = activeVariant();
  for (const btn of root.querySelectorAll<HTMLAnchorElement>('.mg-feed-btn')) {
    const variant = btn.dataset.variant as FeedVariant;
    const on = variant === active;
    btn.setAttribute('aria-current', on ? 'page' : 'false');
    btn.href = urlForVariant(variant);
  }
}

function buildButtons(): HTMLElement {
  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.setAttribute('role', 'navigation');
  root.setAttribute('aria-label', t('feedSwitchTitle'));

  const active = activeVariant();
  for (const variant of FEED_VARIANTS) {
    const btn = document.createElement('a');
    btn.className = 'mg-feed-btn';
    btn.dataset.variant = variant;
    btn.href = urlForVariant(variant);
    btn.setAttribute('aria-label', labelFor(variant));
    btn.setAttribute('aria-current', variant === active ? 'page' : 'false');
    btn.innerHTML = `${iconSvg(variant)}<span class="mg-feed-label"></span>`;
    const label = btn.querySelector('.mg-feed-label');
    if (label) label.textContent = labelFor(variant);

    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      navigateToVariant(variant, 'assign');
    });
    root.appendChild(btn);
  }
  return root;
}

/** Instagram Home + logo always point at algorithmic Home. */
function patchFeedEntryHrefs(): void {
  const next = urlForVariant('home');
  for (const link of [findHomeLink(), findLogoLink()]) {
    if (!link) continue;
    if (link.getAttribute('href') !== next) {
      link.setAttribute('href', next);
    }
  }
}

function placeButtons(root: HTMLElement, homeLink: HTMLAnchorElement): void {
  const row = findHomeRow(homeLink);
  const parent = row.parentElement;
  if (parent) {
    parent.insertBefore(root, row.nextSibling);
    return;
  }
  homeLink.parentElement?.appendChild(root);
}

function removeButtons(): void {
  document.getElementById(ROOT_ID)?.remove();
  stopMountObserver();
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
    if (!document.getElementById(ROOT_ID) && findHomeLink()) {
      mountButtons();
    }
  });
  mountObserver.observe(document.documentElement, { childList: true, subtree: true });
}

function mountButtons(): void {
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => mountButtons(), { once: true });
    return;
  }

  ensureStyle();

  const link = findHomeLink();
  if (!link) {
    ensureMountObserver();
    return;
  }

  let root = document.getElementById(ROOT_ID) as HTMLElement | null;
  const row = findHomeRow(link);
  if (!root) {
    root = buildButtons();
    placeButtons(root, link);
  } else if (!row.parentElement?.contains(root)) {
    root.remove();
    root = buildButtons();
    placeButtons(root, link);
  } else {
    // Refresh labels for locale changes and active state.
    for (const btn of root.querySelectorAll<HTMLAnchorElement>('.mg-feed-btn')) {
      const variant = btn.dataset.variant as FeedVariant;
      const label = btn.querySelector('.mg-feed-label');
      if (label) label.textContent = labelFor(variant);
      btn.setAttribute('aria-label', labelFor(variant));
    }
    refreshButtons();
  }

  patchFeedEntryHrefs();
  ensureMountObserver();
}

function onDocumentClick(event: MouseEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (!options.enabled) return;

  // Our three buttons handle themselves.
  if (target.closest(`#${ROOT_ID}`)) return;

  const link = target.closest('a[href]') as HTMLAnchorElement | null;
  if (!link || !isFeedEntryLink(link)) return;

  event.preventDefault();
  event.stopPropagation();
  // Native Home / logo always open /?variant=home.
  navigateToVariant('home', 'assign');
}

function ensureClickInterceptor(): void {
  if (clickBound) return;
  clickBound = true;
  document.addEventListener('click', onDocumentClick, true);
}

function teardown(): void {
  removeButtons();
}

function sync(): void {
  navigating = false;

  if (!options.enabled) {
    teardown();
    return;
  }

  ensureClickInterceptor();

  // Stories-restore embed iframe must stay on ?variant=home.
  if (new URLSearchParams(location.search).get('mutegram_embed') === 'stories') {
    return;
  }

  // One-time only: first Home load with no ?variant= → popup default
  // (including /?variant=home when that is the default).
  if (isHomePath() && !hasExplicitVariant() && !hasAppliedDefault()) {
    markDefaultApplied();
    navigateToVariant(options.defaultFeed, 'replace');
    return;
  }

  patchFeedEntryHrefs();

  if (options.feedSwitch) mountButtons();
  else removeButtons();
}

export function configureFeedVariant(next: FeedVariantOptions): void {
  options = next;
  sync();
}
