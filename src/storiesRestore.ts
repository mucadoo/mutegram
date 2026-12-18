/**
 * Instagram’s Following / Favorites variants omit the Stories tray.
 * Restore it by embedding a clipped Home (?variant=home) iframe that only
 * shows the story tray, placed above the chronological feed.
 */

const HOST_ID = 'mutegram-stories-restore';
const STYLE_ID = 'mutegram-stories-restore-style';
const EMBED_STYLE_ID = 'mutegram-stories-embed-style';
const EMBED_SRC = '/?variant=home&mutegram_embed=stories';

type RestoreOptions = {
  enabled: boolean;
};

let options: RestoreOptions = { enabled: false };
let hostObserver: MutationObserver | null = null;
let trayObserver: MutationObserver | null = null;
let resizeTimer = 0;

function isTopWindow(): boolean {
  try {
    return window === window.top;
  } catch {
    return true;
  }
}

function isHomePath(): boolean {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  return path === '/';
}

function readVariant(): string | null {
  return new URLSearchParams(location.search).get('variant');
}

/** Following / Favorites — the variants that drop Stories. */
function needsStoriesRestore(): boolean {
  if (!options.enabled || !isTopWindow() || !isHomePath()) return false;
  const variant = readVariant();
  return variant === 'following' || variant === 'favorites';
}

function ensureHostStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
#${HOST_ID} {
  display: block;
  width: 100%;
  max-width: 630px;
  margin: 0 auto;
  padding: 0;
  overflow: hidden;
  border: none;
  background: transparent;
}
#${HOST_ID} iframe {
  display: block;
  width: 100%;
  height: 120px;
  border: none;
  background: transparent;
  overflow: hidden;
}
`.trim();
  (document.head ?? document.documentElement).appendChild(style);
}

function findFeedColumn(): HTMLElement | null {
  const trayHint =
    document.querySelector('main[role="main"]') ||
    document.querySelector('main');
  return trayHint instanceof HTMLElement ? trayHint : null;
}

function findStoryTray(doc: Document): HTMLElement | null {
  const byPagelet = doc.querySelector('[data-pagelet="story_tray"]');
  if (byPagelet instanceof HTMLElement) return byPagelet;

  const storyBtn = doc.querySelector(
    '[aria-label^="Story by"], [aria-label^="story by"], [aria-label^="Your story"], [aria-label^="História de"], [aria-label^="Sua história"]',
  );
  if (storyBtn instanceof HTMLElement) {
    let node: HTMLElement = storyBtn;
    for (let i = 0; i < 8; i++) {
      const parent = node.parentElement;
      if (!parent || parent === doc.body || parent === doc.documentElement) break;
      const buttons = parent.querySelectorAll(
        '[aria-label^="Story by"], [aria-label^="story by"], [aria-label^="Your story"], a[href^="/stories/"]',
      ).length;
      if (buttons >= 2) return parent;
      node = parent;
    }
  }
  return null;
}

function injectEmbedChrome(doc: Document): void {
  if (doc.getElementById(EMBED_STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = EMBED_STYLE_ID;
  style.textContent = `
html, body {
  overflow: hidden !important;
  margin: 0 !important;
  padding: 0 !important;
}
header, nav, [role="navigation"], footer,
#mutegram-feed-switch, [data-mutegram-stories-restore] {
  display: none !important;
}
main article,
main [role="article"],
section:has(> article),
[data-pagelet*="Feed"],
[data-pagelet*="feed"] {
  display: none !important;
}
/* Pin the tray to the top of the embed so clipping is reliable. */
[data-pagelet="story_tray"] {
  display: block !important;
  visibility: visible !important;
  position: fixed !important;
  top: 0 !important;
  left: 0 !important;
  right: 0 !important;
  z-index: 2147483646 !important;
  margin: 0 !important;
}
`.trim();
  (doc.head ?? doc.documentElement).appendChild(style);
}

function measureAndSync(iframe: HTMLIFrameElement): void {
  try {
    const doc = iframe.contentDocument;
    if (!doc) return;
    injectEmbedChrome(doc);
    const tray = findStoryTray(doc);
    if (!tray) return;

    // Pull tray to the top of the iframe document flow when possible.
    const main = doc.querySelector('main') || doc.body;
    if (main && tray.parentElement && tray !== main.firstElementChild) {
      // Don't move nodes aggressively (breaks React); just scroll.
    }
    tray.scrollIntoView({ block: 'start' });
    doc.documentElement.scrollTop = 0;
    doc.body.scrollTop = 0;

    const rect = tray.getBoundingClientRect();
    const height = Math.ceil(Math.max(rect.height, tray.scrollHeight, 96) + 8);
    if (height > 40) {
      iframe.style.height = `${height}px`;
      const host = document.getElementById(HOST_ID);
      if (host) host.style.height = `${height}px`;
    }
  } catch {
    // Cross-origin should not happen on instagram.com embeds.
  }
}

function watchTray(iframe: HTMLIFrameElement): void {
  trayObserver?.disconnect();
  trayObserver = null;
  try {
    const doc = iframe.contentDocument;
    if (!doc) return;
    trayObserver = new MutationObserver(() => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => measureAndSync(iframe), 50);
    });
    trayObserver.observe(doc.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
    });
    measureAndSync(iframe);
  } catch {
    // ignore
  }
}

function placeHost(host: HTMLElement): void {
  const main = findFeedColumn();
  if (!main) {
    document.body?.prepend(host);
    return;
  }
  main.insertBefore(host, main.firstChild);
}

function removeRestore(): void {
  document.getElementById(HOST_ID)?.remove();
  hostObserver?.disconnect();
  hostObserver = null;
  trayObserver?.disconnect();
  trayObserver = null;
}

function ensureHostObserver(): void {
  if (hostObserver || !needsStoriesRestore()) return;
  hostObserver = new MutationObserver(() => {
    if (!needsStoriesRestore()) {
      removeRestore();
      return;
    }
    if (!document.getElementById(HOST_ID)) mountRestore();
  });
  hostObserver.observe(document.documentElement, { childList: true, subtree: true });
}

function mountRestore(): void {
  if (!needsStoriesRestore()) {
    removeRestore();
    return;
  }
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => mountRestore(), { once: true });
    return;
  }

  // Native tray already present — nothing to restore.
  if (findStoryTray(document)) {
    removeRestore();
    return;
  }

  ensureHostStyle();

  let host = document.getElementById(HOST_ID) as HTMLElement | null;
  if (!host) {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-mutegram-stories-restore', '1');

    const iframe = document.createElement('iframe');
    iframe.src = EMBED_SRC;
    iframe.title = 'Stories';
    iframe.setAttribute('loading', 'eager');
    iframe.addEventListener('load', () => watchTray(iframe));
    host.appendChild(iframe);
    placeHost(host);
  } else if (!document.body.contains(host) && !findFeedColumn()?.contains(host)) {
    placeHost(host);
  }

  const iframe = host.querySelector('iframe');
  if (iframe instanceof HTMLIFrameElement && iframe.contentDocument?.readyState === 'complete') {
    watchTray(iframe);
  }

  ensureHostObserver();
}

export function configureStoriesRestore(next: RestoreOptions): void {
  options = next;
  if (!options.enabled || !needsStoriesRestore()) {
    removeRestore();
    return;
  }
  mountRestore();
}
