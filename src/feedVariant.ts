/**
 * Instagram web exposes feed modes via undocumented query variants:
 *   /?variant=home       — algorithmic Home (default)
 *   /?variant=following  — accounts you follow, newest first
 *   /?variant=favorites  — Favorites list, newest first
 *
 * MuteGram can set a default feed (popup) used only on first Home load when
 * the URL has no ?variant=. Optionally inject Following + Favorites sidebar
 * rows (cloned from Instagram’s Home item). Native Home + logo open
 * /?variant=home — no duplicate Home button.
 */

import type { FeedVariant } from './shared';
import { t } from './i18n';

export type { FeedVariant };

type FeedVariantOptions = {
  enabled: boolean;
  defaultFeed: FeedVariant;
  feedSwitch: boolean;
};

/** Marks that the one-time default-feed redirect already ran this tab. */
const APPLIED_KEY = 'mutegram.defaultFeedApplied';
const NAV_ATTR = 'data-mutegram-feed-nav';

/** Extra sidebar destinations — Home stays Instagram’s own control. */
const EXTRA_VARIANTS: Array<'following' | 'favorites'> = ['following', 'favorites'];

const HOME_ARIA_RE =
  /^(home|in[ií]cio|accueil|startseite|pagina\s*iniziale)$/i;
const LOGO_ARIA_RE = /^(instagram)$/i;
const HOME_LABEL_RE =
  /^(home|in[ií]cio|accueil|startseite|pagina\s*iniziale)$/i;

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

  if (isHomePath() && hasExplicitVariant() && readUrlVariant() === variant) {
    refreshNavState();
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
    if (el.closest(`[${NAV_ATTR}]`)) continue;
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
    if (svg.closest(`article, main[role="main"], [${NAV_ATTR}]`)) continue;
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
    if (el.closest(`article, main[role="main"], [${NAV_ATTR}]`)) continue;
    if (!isHomeHref(el.getAttribute('href'))) continue;
    if (LOGO_ARIA_RE.test(linkAria(el))) return el;
  }

  for (const svg of document.querySelectorAll('svg[aria-label]')) {
    const aria = (svg.getAttribute('aria-label') || '').trim();
    if (!LOGO_ARIA_RE.test(aria)) continue;
    if (svg.closest(`article, main[role="main"], [${NAV_ATTR}]`)) continue;
    const link = svg.closest('a[href]') as HTMLAnchorElement | null;
    if (!link || link === home) continue;
    if (isHomeHref(link.getAttribute('href'))) return link;
  }

  if (home) {
    const nav = home.closest('nav, [role="navigation"]') || home.parentElement?.parentElement;
    if (nav) {
      for (const el of nav.querySelectorAll('a[href]')) {
        if (!(el instanceof HTMLAnchorElement)) continue;
        if (el === home || el.closest(`[${NAV_ATTR}]`)) continue;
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
  if (link.closest(`[${NAV_ATTR}]`)) return false;

  const aria = linkAria(link);
  if (HOME_ARIA_RE.test(aria) || LOGO_ARIA_RE.test(aria)) return true;

  const home = findHomeLink();
  const logo = findLogoLink();
  return link === home || link === logo;
}

/** Prefer the Home nav row (sibling of Search / Explore), not only the <a>. */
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

function activeVariant(): FeedVariant {
  return isHomePath() ? readUrlVariant() : 'home';
}

function iconPath(variant: 'following' | 'favorites'): string {
  if (variant === 'favorites') {
    return 'm12 17.3-6.2 3.7 1.7-7L2 9.3l7.1-.6L12 2l2.9 6.7 7.1.6-5.5 4.7 1.7 7z';
  }
  // Following — people
  return 'M12 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 12c4.4 0 8 2.2 8 5v1H4v-1c0-2.8 3.6-5 8-5z';
}

function replaceLabelText(root: HTMLElement, text: string): void {
  root.setAttribute('aria-label', text);
  for (const el of root.querySelectorAll('[aria-label]')) {
    const aria = (el.getAttribute('aria-label') || '').trim();
    if (HOME_ARIA_RE.test(aria) || HOME_LABEL_RE.test(aria)) {
      el.setAttribute('aria-label', text);
    }
  }

  for (const el of root.querySelectorAll('span, div')) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.children.length > 0) continue;
    const value = (el.textContent || '').trim();
    if (!value) continue;
    if (HOME_LABEL_RE.test(value)) {
      el.textContent = text;
    }
  }
}

function replaceIcon(root: HTMLElement, variant: 'following' | 'favorites'): void {
  const svg = root.querySelector('svg');
  if (!svg) return;
  svg.setAttribute('aria-label', labelFor(variant));
  svg.setAttribute('viewBox', '0 0 24 24');
  // Keep sizing classes Instagram applied; swap path only.
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', iconPath(variant));
  path.setAttribute('fill', 'currentColor');
  svg.appendChild(path);
}

function cloneNavRow(
  homeRow: HTMLElement,
  homeLink: HTMLAnchorElement,
  variant: 'following' | 'favorites',
): HTMLElement {
  const row = homeRow.cloneNode(true) as HTMLElement;
  row.setAttribute(NAV_ATTR, variant);

  const link =
    (row.querySelector('a[href]') as HTMLAnchorElement | null) ||
    (row instanceof HTMLAnchorElement ? row : null);

  if (link) {
    link.href = urlForVariant(variant);
    link.removeAttribute('id');
    replaceLabelText(link, labelFor(variant));
    replaceIcon(link, variant);
    link.setAttribute('aria-current', activeVariant() === variant ? 'page' : 'false');
    link.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      navigateToVariant(variant, 'assign');
    });
  } else {
    // Fallback: whole row is clickable.
    replaceLabelText(row, labelFor(variant));
    row.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      navigateToVariant(variant, 'assign');
    });
  }

  // Avoid duplicating nested MuteGram nodes if Home was already patched oddly.
  for (const nested of row.querySelectorAll(`[${NAV_ATTR}]`)) {
    if (nested !== row) nested.remove();
  }

  void homeLink;
  return row;
}

function refreshNavState(): void {
  const active = activeVariant();
  const home = findHomeLink();
  if (home) {
    home.setAttribute('aria-current', active === 'home' ? 'page' : 'false');
    home.setAttribute('href', urlForVariant('home'));
  }

  for (const row of document.querySelectorAll(`[${NAV_ATTR}]`)) {
    if (!(row instanceof HTMLElement)) continue;
    const variant = row.getAttribute(NAV_ATTR) as FeedVariant;
    const link = row.matches('a[href]')
      ? (row as HTMLAnchorElement)
      : (row.querySelector('a[href]') as HTMLAnchorElement | null);
    if (link) {
      link.href = urlForVariant(variant);
      link.setAttribute('aria-current', variant === active ? 'page' : 'false');
      replaceLabelText(link, labelFor(variant));
    }
  }
}

function patchFeedEntryHrefs(): void {
  const next = urlForVariant('home');
  for (const link of [findHomeLink(), findLogoLink()]) {
    if (!link) continue;
    if (link.getAttribute('href') !== next) {
      link.setAttribute('href', next);
    }
  }
}

function removeButtons(disconnectObserver = true): void {
  for (const el of document.querySelectorAll(`[${NAV_ATTR}]`)) {
    el.remove();
  }
  if (disconnectObserver) stopMountObserver();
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
    if (!document.querySelector(`[${NAV_ATTR}]`) && findHomeLink()) {
      mountButtons();
    } else {
      refreshNavState();
    }
  });
  mountObserver.observe(document.documentElement, { childList: true, subtree: true });
}

function mountButtons(): void {
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => mountButtons(), { once: true });
    return;
  }

  const homeLink = findHomeLink();
  if (!homeLink) {
    ensureMountObserver();
    return;
  }

  const homeRow = findHomeRow(homeLink);
  const parent = homeRow.parentElement;
  if (!parent) {
    ensureMountObserver();
    return;
  }

  // Replace stale copies, keep observer alive while remounting.
  removeButtons(false);
  let insertAfter: Element = homeRow;
  for (const variant of EXTRA_VARIANTS) {
    const row = cloneNavRow(homeRow, homeLink, variant);
    insertAfter.insertAdjacentElement('afterend', row);
    insertAfter = row;
  }

  patchFeedEntryHrefs();
  refreshNavState();
  ensureMountObserver();
}

function onDocumentClick(event: MouseEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (!options.enabled) return;

  if (target.closest(`[${NAV_ATTR}]`)) return;

  const link = target.closest('a[href]') as HTMLAnchorElement | null;
  if (!link || !isFeedEntryLink(link)) return;

  event.preventDefault();
  event.stopPropagation();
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
