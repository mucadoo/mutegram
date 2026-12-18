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
let applyingDom = false;
let mountScheduled = false;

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

/** Prefer a real sidebar label node (Explore / Reels / Messages) as a template. */
function findNavLabelTemplate(): HTMLElement | null {
  const hrefs = [
    '/explore/',
    '/explore',
    '/reels/',
    '/reels',
    '/direct/inbox/',
    '/direct/inbox',
  ];
  for (const href of hrefs) {
    const link =
      document.querySelector(`a[href="${href}"]`) ||
      document.querySelector(`a[href^="${href}"]`);
    if (!(link instanceof HTMLElement)) continue;
    for (const el of link.querySelectorAll('span')) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.querySelector('svg, img, canvas')) continue;
      const value = (el.textContent || '').trim();
      if (value.length < 2 || value.length > 28) continue;
      if (el.childElementCount === 0) return el;
      if (el.childElementCount === 1) {
        const inner = el.firstElementChild;
        if (
          inner instanceof HTMLElement &&
          inner.childElementCount === 0 &&
          !inner.querySelector?.('svg, img')
        ) {
          const innerText = (inner.textContent || '').trim();
          if (innerText.length >= 2 && innerText.length <= 28) return inner;
        }
      }
    }
  }
  return null;
}

function setElementLabelText(el: HTMLElement, text: string): void {
  if (el.childElementCount === 0) {
    el.textContent = text;
    return;
  }
  // Replace direct text nodes; clear nested leaf text if needed.
  let replaced = false;
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && (node.textContent || '').trim()) {
      node.textContent = text;
      replaced = true;
    }
  }
  if (!replaced) {
    const leaf = el.querySelector('span, div');
    if (leaf instanceof HTMLElement && leaf.childElementCount === 0) {
      leaf.textContent = text;
      return;
    }
    el.textContent = text;
  }
}

function ensureVisibleLabel(root: HTMLElement, text: string): void {
  // Already stamped — only refresh text (never append again).
  const stamped = root.querySelector('[data-mutegram-feed-label]') as HTMLElement | null;
  if (stamped) {
    if ((stamped.textContent || '').trim() !== text) setElementLabelText(stamped, text);
    return;
  }

  const template = findNavLabelTemplate();
  let existing: HTMLElement | null = null;

  for (const el of root.querySelectorAll('span, div')) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.querySelector('svg, img, canvas')) continue;
    const value = (el.textContent || '').trim();
    if (HOME_LABEL_RE.test(value) || value === text) {
      existing = el.childElementCount === 0 ? el : (el.querySelector('span, div') as HTMLElement) || el;
      break;
    }
  }

  if (!existing) {
    for (const el of root.querySelectorAll('span')) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.querySelector('svg, img, canvas')) continue;
      if (el.childElementCount > 0) continue;
      const value = (el.textContent || '').trim();
      if (value.length >= 1 && value.length <= 28) {
        existing = el;
        break;
      }
    }
  }

  if (existing) {
    if (template && existing !== template) {
      existing.className = template.className;
    }
    setElementLabelText(existing, text);
    existing.setAttribute('data-mutegram-feed-label', '1');
    return;
  }

  const label = template
    ? (template.cloneNode(true) as HTMLElement)
    : document.createElement('span');
  label.className = template?.className || label.className;
  setElementLabelText(label, text);
  label.setAttribute('data-mutegram-feed-label', '1');
  if (!template) {
    label.style.cssText =
      'margin-left:12px;font-size:16px;line-height:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  }

  const svg = root.querySelector('svg');
  const iconBox = svg?.parentElement;
  const row = iconBox?.parentElement;
  if (row) row.appendChild(label);
  else root.appendChild(label);
}

function replaceLabelText(root: HTMLElement, text: string): void {
  root.setAttribute('aria-label', text);
  for (const el of root.querySelectorAll('[aria-label]')) {
    const aria = (el.getAttribute('aria-label') || '').trim();
    if (HOME_ARIA_RE.test(aria) || HOME_LABEL_RE.test(aria) || el.closest('svg')) {
      if (el instanceof SVGElement || el.tagName.toLowerCase() === 'svg') {
        el.setAttribute('aria-label', text);
      } else if (HOME_ARIA_RE.test(aria) || HOME_LABEL_RE.test(aria)) {
        el.setAttribute('aria-label', text);
      }
    }
  }

  ensureVisibleLabel(root, text);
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

/** Prefer cloning a nav row that already shows text (Explore/Reels/Messages). */
function findLabeledTemplateRow(fallbackRow: HTMLElement): HTMLElement {
  const hrefs = ['/explore/', '/explore', '/reels/', '/reels', '/direct/inbox/', '/direct/inbox'];
  for (const href of hrefs) {
    const link =
      (document.querySelector(`a[href="${href}"]`) as HTMLAnchorElement | null) ||
      (document.querySelector(`a[href^="${href}"]`) as HTMLAnchorElement | null);
    if (!link || link.closest(`[${NAV_ATTR}]`)) continue;
    const hasText = Array.from(link.querySelectorAll('span')).some((span) => {
      const value = (span.textContent || '').trim();
      return value.length >= 2 && value.length <= 28 && !span.querySelector('svg, img');
    });
    if (!hasText) continue;
    return findHomeRow(link);
  }
  return fallbackRow;
}

function cloneNavRow(
  homeRow: HTMLElement,
  homeLink: HTMLAnchorElement,
  variant: 'following' | 'favorites',
): HTMLElement {
  const sourceRow = findLabeledTemplateRow(homeRow);
  const row = sourceRow.cloneNode(true) as HTMLElement;
  row.setAttribute(NAV_ATTR, variant);

  const link =
    (row.querySelector('a[href]') as HTMLAnchorElement | null) ||
    (row instanceof HTMLAnchorElement ? row : null);

  if (link) {
    link.href = urlForVariant(variant);
    link.removeAttribute('id');
    // Clear source destination labels (Explore/Reels/…) then apply ours.
    for (const el of link.querySelectorAll('span')) {
      if (!(el instanceof HTMLElement) || el.querySelector('svg, img, canvas')) continue;
      const value = (el.textContent || '').trim();
      if (value.length >= 2 && value.length <= 28 && el.childElementCount === 0) {
        el.textContent = labelFor(variant);
        el.setAttribute('data-mutegram-feed-label', '1');
      }
    }
    replaceLabelText(link, labelFor(variant));
    replaceIcon(link, variant);
    link.setAttribute('aria-current', activeVariant() === variant ? 'page' : 'false');
    link.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      navigateToVariant(variant, 'assign');
    });
  } else {
    replaceLabelText(row, labelFor(variant));
    row.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      navigateToVariant(variant, 'assign');
    });
  }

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
    const homeHref = urlForVariant('home');
    if (home.getAttribute('href') !== homeHref) home.setAttribute('href', homeHref);
    const homeCurrent = active === 'home' ? 'page' : 'false';
    if (home.getAttribute('aria-current') !== homeCurrent) {
      home.setAttribute('aria-current', homeCurrent);
    }
  }

  for (const row of document.querySelectorAll(`[${NAV_ATTR}]`)) {
    if (!(row instanceof HTMLElement)) continue;
    const variant = row.getAttribute(NAV_ATTR) as FeedVariant;
    const link = row.matches('a[href]')
      ? (row as HTMLAnchorElement)
      : (row.querySelector('a[href]') as HTMLAnchorElement | null);
    if (!link) continue;
    const href = urlForVariant(variant);
    if (link.getAttribute('href') !== href) link.href = href;
    const current = variant === active ? 'page' : 'false';
    if (link.getAttribute('aria-current') !== current) {
      link.setAttribute('aria-current', current);
    }
    // Labels are set once at mount — do not rewrite DOM here (observer loop).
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

function scheduleMountCheck(): void {
  if (mountScheduled || applyingDom || !options.feedSwitch) return;
  mountScheduled = true;
  requestAnimationFrame(() => {
    mountScheduled = false;
    if (!options.feedSwitch || applyingDom) return;
    // Only remount when our rows were removed by Instagram — never on every mutation.
    if (!document.querySelector(`[${NAV_ATTR}]`) && findHomeLink()) {
      mountButtons();
      return;
    }
    patchFeedEntryHrefs();
    refreshNavState();
  });
}

function ensureMountObserver(): void {
  if (mountObserver || !options.feedSwitch) return;
  mountObserver = new MutationObserver((records) => {
    if (!options.feedSwitch || applyingDom) return;
    // Ignore mutations we caused inside our own nav rows.
    const relevant = records.some((record) => {
      const target = record.target;
      if (!(target instanceof Node)) return false;
      if (target instanceof Element && target.closest(`[${NAV_ATTR}]`)) return false;
      for (const node of record.addedNodes) {
        if (node instanceof Element && node.closest(`[${NAV_ATTR}]`)) return false;
      }
      for (const node of record.removedNodes) {
        if (node instanceof Element && (node.hasAttribute?.(NAV_ATTR) || node.querySelector?.(`[${NAV_ATTR}]`))) {
          return true; // our rows removed — remount
        }
      }
      // Home link / sidebar structure changed.
      return record.type === 'childList';
    });
    if (!relevant) return;
    scheduleMountCheck();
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

  // Already mounted under this Home row — just sync state.
  const existing = parent.querySelector(`[${NAV_ATTR}="following"]`);
  if (existing && homeRow.nextElementSibling?.hasAttribute?.(NAV_ATTR)) {
    patchFeedEntryHrefs();
    refreshNavState();
    ensureMountObserver();
    return;
  }

  applyingDom = true;
  try {
    removeButtons(false);
    let insertAfter: Element = homeRow;
    for (const variant of EXTRA_VARIANTS) {
      const row = cloneNavRow(homeRow, homeLink, variant);
      insertAfter.insertAdjacentElement('afterend', row);
      insertAfter = row;
    }
    patchFeedEntryHrefs();
    refreshNavState();
  } finally {
    applyingDom = false;
  }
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
