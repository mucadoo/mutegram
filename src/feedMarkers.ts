/**
 * Instagram labels (“Suggested for you”, “Muted”) are plain text.
 * CSS cannot match them reliably, so we stamp data-mutegram-* attributes
 * and let selectors.ts hide the marked nodes.
 *
 * Safety rules:
 * - Never mark MAIN / BODY / HTML
 * - Never mark a node that contains <article> (that is the posts feed)
 * - Prefer stable anchors ( /explore/people/ , story_tray, /stories/ )
 */

const FOLLOW_HEADING_RE =
  /^(suggested\s+for\s+you|suggestions?\s+for\s+you|suggested\s+accounts?|people\s+you\s+may\s+know|sugest[oõ]es?\s+para\s+voc[eê]|sugerido\s+para\s+ti|cuentas?\s+sugeridas?|suggestions?\s+pour\s+vous|consigliat[oi]\s+per\s+te|vorgeschlagen)$/i;

const MUTED_HEADING_RE =
  /^(muted(\s+accounts?)?|contas?\s+silenciadas?|cuentas?\s+silenciadas?|comptes?\s+en\s+sourdine|account\s+disattivat[ie]?|stummgeschaltet(e\s+konten)?)$/i;

const REELS_SHELF_RE =
  /^(reels(\s+and\s+short\s+videos)?|reels\s+e\s+v[ií]deos?\s+curtos?|reels\s+y\s+v[ií]deos?\s+cortos?|reels\s+et\s+vid[eé]os?\s+courtes?|reel\s+e\s+video\s+brevi)$/i;

const ATTRS = [
  'data-mutegram-follow-suggestions',
  'data-mutegram-muted-stories',
  'data-mutegram-muted-story',
  'data-mutegram-reels-shelf',
] as const;

const MAX_SUGGESTION_PROFILE_LINKS = 40;

type MarkerOptions = {
  followSuggestions: boolean;
  mutedStories: boolean;
  reels: boolean;
};

let observer: MutationObserver | null = null;
let options: MarkerOptions = {
  followSuggestions: false,
  mutedStories: false,
  reels: false,
};
let scheduled = false;

function anyEnabled(): boolean {
  return options.followSuggestions || options.mutedStories || options.reels;
}

function textOf(el: Element): string {
  return (el.textContent || '').replace(/\s+/g, ' ').trim();
}

function isUnsafeContainer(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return true;
  if (el.matches('main, body, html, [role="main"]')) return true;
  if (el.querySelector('article')) return true;
  return false;
}

function clearMarks(root: ParentNode = document): void {
  for (const attr of ATTRS) {
    for (const el of root.querySelectorAll(`[${attr}]`)) {
      el.removeAttribute(attr);
    }
  }
}

function mark(el: HTMLElement, attr: (typeof ATTRS)[number]): void {
  if (isUnsafeContainer(el)) return;
  el.setAttribute(attr, '1');
}

/** Profile links like /username/ — exclude app routes. */
function profileLinkCount(el: Element): number {
  let count = 0;
  for (const a of el.querySelectorAll('a[href^="/"]')) {
    const href = a.getAttribute('href') || '';
    if (
      href === '/' ||
      href.startsWith('/explore') ||
      href.startsWith('/reels') ||
      href.startsWith('/reel/') ||
      href.startsWith('/stories') ||
      href.startsWith('/direct') ||
      href.startsWith('/accounts') ||
      href.startsWith('/p/') ||
      href.includes('?')
    ) {
      continue;
    }
    // /username/ or /username
    if (/^\/[A-Za-z0-9._]+\/?$/.test(href)) count += 1;
  }
  return count;
}

function markFollowSuggestions(root: ParentNode): void {
  if (!options.followSuggestions) return;

  // 1) Stable “See all” → /explore/people/ (sidebar + some carousels)
  for (const link of root.querySelectorAll('a[href="/explore/people/"], a[href^="/explore/people"]')) {
    if (!(link instanceof HTMLElement)) continue;
    let node: HTMLElement | null = link;
    for (let i = 0; i < 10 && node?.parentElement; i++) {
      node = node.parentElement;
      if (isUnsafeContainer(node)) break;
      const profiles = profileLinkCount(node);
      if (profiles >= 2 && profiles <= MAX_SUGGESTION_PROFILE_LINKS) {
        mark(node, 'data-mutegram-follow-suggestions');
        break;
      }
    }
  }

  // 2) Heading text “Suggested for you” (leaf nodes only)
  for (const leaf of root.querySelectorAll('span, h2, h3, div, a')) {
    if (!(leaf instanceof HTMLElement)) continue;
    if (leaf.children.length > 0) continue;
    const t = textOf(leaf);
    if (!t || t.length > 40) continue;
    if (!FOLLOW_HEADING_RE.test(t)) continue;

    let node: HTMLElement | null = leaf;
    for (let i = 0; i < 12 && node?.parentElement; i++) {
      const parentEl: HTMLElement = node.parentElement;
      // Stop at the feed-list child: parent already holds articles (or is main)
      if (parentEl.querySelector('article') || parentEl.matches('main, body, html, [role="main"]')) {
        if (!node.querySelector('article')) {
          mark(node, 'data-mutegram-follow-suggestions');
        }
        break;
      }
      // Sidebar: climb until we have a handful of profile links
      const profiles = profileLinkCount(parentEl);
      if (profiles >= 2 && profiles <= MAX_SUGGESTION_PROFILE_LINKS && !isUnsafeContainer(parentEl)) {
        mark(parentEl, 'data-mutegram-follow-suggestions');
        break;
      }
      node = parentEl;
    }
  }
}

function findStoryTray(root: ParentNode): HTMLElement | null {
  const byPagelet = root.querySelector('[data-pagelet="story_tray"]');
  if (byPagelet instanceof HTMLElement) return byPagelet;

  const storyLink = root.querySelector('a[href^="/stories/"]');
  if (!(storyLink instanceof HTMLElement)) return null;

  let node: HTMLElement | null = storyLink;
  for (let i = 0; i < 10 && node?.parentElement; i++) {
    const parentEl: HTMLElement = node.parentElement;
    if (parentEl.matches('main, body, html, [role="main"]')) break;
    // Tray has several story rings and must not contain feed posts
    if (parentEl.querySelector('article')) break;
    const storyLinks = parentEl.querySelectorAll('a[href^="/stories/"]').length;
    const canvases = parentEl.querySelectorAll('canvas').length;
    if (storyLinks >= 2 || canvases >= 2) {
      node = parentEl;
      // keep climbing a bit to get the whole tray, but stop before articles
      continue;
    }
    break;
  }
  return node && !isUnsafeContainer(node) ? node : null;
}

function markMutedStories(root: ParentNode): void {
  if (!options.mutedStories) return;

  const tray = findStoryTray(root);
  if (!tray) return;

  // Find an exact “Muted” / “Muted accounts” heading inside the tray only
  let mutedLabel: HTMLElement | null = null;
  for (const leaf of tray.querySelectorAll('span, div, h2, h3, button, a')) {
    if (!(leaf instanceof HTMLElement)) continue;
    if (leaf.children.length > 2) continue;
    const t = textOf(leaf);
    if (!t || t.length > 40) continue;
    if (MUTED_HEADING_RE.test(t)) {
      mutedLabel = leaf;
      break;
    }
  }

  if (mutedLabel) {
    // Mark the label’s nearest tray-local section, then every following sibling
    // (muted rings sit after the divider). Never climb outside the tray.
    let section: HTMLElement = mutedLabel;
    for (let i = 0; i < 6 && section.parentElement; i++) {
      const parentEl: HTMLElement = section.parentElement;
      if (parentEl === tray || !tray.contains(parentEl)) break;
      if (isUnsafeContainer(parentEl)) break;
      // Prefer a wrapper that also holds story rings after the label
      section = parentEl;
    }

    mark(section, 'data-mutegram-muted-stories');

    // Hide later siblings in the tray (muted avatars after the divider)
    let sibling: Element | null = section.nextElementSibling;
    while (sibling) {
      if (sibling instanceof HTMLElement && !isUnsafeContainer(sibling)) {
        mark(sibling, 'data-mutegram-muted-story');
      }
      sibling = sibling.nextElementSibling;
    }

    // Also mark following siblings of the mutedLabel’s parent chain within tray
    let cursor: HTMLElement | null = mutedLabel;
    while (cursor && cursor !== tray && tray.contains(cursor)) {
      let sib: Element | null = cursor.nextElementSibling;
      while (sib) {
        if (sib instanceof HTMLElement && !isUnsafeContainer(sib)) {
          mark(sib, 'data-mutegram-muted-story');
        }
        sib = sib.nextElementSibling;
      }
      cursor = cursor.parentElement;
    }
    return;
  }

  // Fallback: aria-labels that explicitly say muted, only inside the tray
  for (const el of tray.querySelectorAll(
    '[aria-label*="muted" i], [aria-label*="silenciad" i], [aria-label*="sourdine" i]',
  )) {
    if (!(el instanceof HTMLElement)) continue;
    const ring = el.closest('li, [role="presentation"], button, a, div');
    if (ring instanceof HTMLElement && tray.contains(ring) && !isUnsafeContainer(ring)) {
      // Prefer the smallest list item / button, not a giant wrapper
      const compact =
        (el.closest('li') as HTMLElement | null) ||
        (el.closest('a[href^="/stories/"]') as HTMLElement | null) ||
        (el.closest('button, [role="button"]') as HTMLElement | null) ||
        el;
      if (!isUnsafeContainer(compact) && tray.contains(compact)) {
        mark(compact, 'data-mutegram-muted-story');
      }
    }
  }
}

function markReelsShelves(root: ParentNode): void {
  if (!options.reels) return;

  for (const leaf of root.querySelectorAll('span, h2, h3, div')) {
    if (!(leaf instanceof HTMLElement)) continue;
    if (leaf.children.length > 0) continue;
    const t = textOf(leaf);
    if (!t || t.length > 48) continue;
    if (!REELS_SHELF_RE.test(t)) continue;

    let node: HTMLElement | null = leaf;
    for (let i = 0; i < 10 && node?.parentElement; i++) {
      const parentEl: HTMLElement = node.parentElement;
      if (parentEl.querySelector('article') && parentEl !== node) {
        // Prefer shelf wrapper that does not also wrap normal posts
        if (!node.querySelector('article') && node.querySelector('a[href*="/reel/"]')) {
          mark(node, 'data-mutegram-reels-shelf');
        }
        break;
      }
      if (isUnsafeContainer(parentEl)) break;
      node = parentEl;
      if (node.querySelector('a[href*="/reel/"], a[href*="/reels/"]')) {
        mark(node, 'data-mutegram-reels-shelf');
        break;
      }
    }
  }
}

function scan(root: ParentNode = document): void {
  if (!anyEnabled()) return;
  clearMarks(root);
  markFollowSuggestions(root);
  markMutedStories(root);
  markReelsShelves(root);
}

function scheduleScan(): void {
  if (!anyEnabled() || scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    scan(document);
  });
}

export function configureFeedMarkers(next: MarkerOptions): void {
  options = next;

  if (!anyEnabled()) {
    observer?.disconnect();
    observer = null;
    clearMarks(document);
    return;
  }

  scan(document);

  if (!observer) {
    observer = new MutationObserver(() => scheduleScan());
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
}
