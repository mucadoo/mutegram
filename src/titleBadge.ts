/**
 * Instagram sets the tab title to "(3) Instagram" (and locale variants).
 * Strip the leading unread count while the unread-badges feature is enabled.
 */

const TITLE_BADGE_RE = /^\(\d{1,4}\+?\)\s+/;

let enabled = false;
let observer: MutationObserver | null = null;
let titleEl: HTMLTitleElement | null = null;

function cleanTitle(): void {
  if (!enabled) return;
  const next = document.title.replace(TITLE_BADGE_RE, '');
  if (next !== document.title) {
    document.title = next;
  }
}

function ensureObserver(): void {
  if (observer) return;

  titleEl = document.querySelector('title');
  if (!titleEl) {
    titleEl = document.createElement('title');
    (document.head ?? document.documentElement).appendChild(titleEl);
  }

  observer = new MutationObserver(() => cleanTitle());
  observer.observe(titleEl, {
    childList: true,
    characterData: true,
    subtree: true,
  });
}

export function configureTitleBadge(options: { enabled: boolean }): void {
  enabled = options.enabled;

  if (!enabled) {
    observer?.disconnect();
    observer = null;
    return;
  }

  ensureObserver();
  cleanTitle();
}
