/**
 * Instagram labels are plain text / aria-labels.
 * We stamp data-mutegram-* attributes; selectors.ts hides them.
 *
 * Safety: never mark MAIN / BODY / HTML / nodes that contain <article>.
 */

const FOLLOW_HEADING_RE =
  /^(suggested\s+for\s+you|suggestions?\s+for\s+you|suggested\s+accounts?|people\s+you\s+may\s+know|sugest[oõ]es?\s+para\s+voc[eê]|sugerido\s+para\s+ti|cuentas?\s+sugeridas?|suggestions?\s+pour\s+vous|consigliat[oi]\s+per\s+te|vorgeschlagen)$/i;

const MUTED_HEADING_RE =
  /^(muted(\s+accounts?)?|contas?\s+silenciadas?|cuentas?\s+silenciadas?|comptes?\s+en\s+sourdine|account\s+disattivat[ie]?|stummgeschaltet(e\s+konten)?)$/i;

const ALSO_FROM_META_RE =
  /^(also\s+from\s+meta|from\s+meta|tamb[eé]m\s+da\s+meta|tambi[eé]n\s+de\s+meta|[eé]galement\s+de\s+meta|anche\s+da\s+meta|auch\s+von\s+meta)$/i;

/** “Story by alice, seen” / PT “visto” / ES “vista” / FR “vue” / DE “gesehen” */
const SEEN_STORY_RE =
  /,\s*(seen|visto|vista|vue|gesehen)\s*$/i;

const STORY_BUTTON_SEL =
  '[aria-label^="Story by"], [aria-label^="story by"], [aria-label^="História de"], [aria-label^="Historia de"], [aria-label^="Histoire de"]';

const ATTRS = [
  'data-mutegram-follow-suggestions',
  'data-mutegram-seen-story',
  'data-mutegram-muted-stories',
  'data-mutegram-muted-story',
  'data-mutegram-also-from-meta',
] as const;

const MAX_SUGGESTION_PROFILE_LINKS = 40;

type MarkerOptions = {
  followSuggestions: boolean;
  seenStories: boolean;
  alsoFromMeta: boolean;
};

let observer: MutationObserver | null = null;
let options: MarkerOptions = {
  followSuggestions: false,
  seenStories: false,
  alsoFromMeta: false,
};
let scheduled = false;

function anyEnabled(): boolean {
  return options.followSuggestions || options.seenStories || options.alsoFromMeta;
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
    if (/^\/[A-Za-z0-9._]+\/?$/.test(href)) count += 1;
  }
  return count;
}

function markFollowSuggestions(root: ParentNode): void {
  if (!options.followSuggestions) return;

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

  for (const leaf of root.querySelectorAll('span, h2, h3, div, a')) {
    if (!(leaf instanceof HTMLElement)) continue;
    if (leaf.children.length > 0) continue;
    const t = textOf(leaf);
    if (!t || t.length > 40) continue;
    if (!FOLLOW_HEADING_RE.test(t)) continue;

    let node: HTMLElement | null = leaf;
    for (let i = 0; i < 12 && node?.parentElement; i++) {
      const parentEl: HTMLElement = node.parentElement;
      if (parentEl.querySelector('article') || parentEl.matches('main, body, html, [role="main"]')) {
        if (!node.querySelector('article')) {
          mark(node, 'data-mutegram-follow-suggestions');
        }
        break;
      }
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
  if (byPagelet instanceof HTMLElement && !isUnsafeContainer(byPagelet)) return byPagelet;

  // Current Instagram web: story rings are role=button with aria-label "Story by …"
  // (often no /stories/ href on the home tray).
  const storyBtn = root.querySelector(STORY_BUTTON_SEL);
  if (!(storyBtn instanceof HTMLElement)) {
    const storyLink = root.querySelector('a[href^="/stories/"]');
    if (!(storyLink instanceof HTMLElement)) return null;
    return climbToTray(storyLink);
  }
  return climbToTray(storyBtn);
}

function climbToTray(start: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = start;
  let best: HTMLElement | null = null;
  for (let i = 0; i < 12 && node?.parentElement; i++) {
    const parentEl: HTMLElement = node.parentElement;
    if (parentEl.matches('main, body, html, [role="main"]')) break;
    if (parentEl.querySelector('article')) break;

    const buttons = parentEl.querySelectorAll(STORY_BUTTON_SEL).length;
    const storyLinks = parentEl.querySelectorAll('a[href^="/stories/"]').length;
    const canvases = parentEl.querySelectorAll('canvas').length;
    if (buttons >= 2 || storyLinks >= 2 || canvases >= 2) {
      best = parentEl;
      node = parentEl;
      continue;
    }
    break;
  }
  return best && !isUnsafeContainer(best) ? best : null;
}

function markSeenAndMutedStories(root: ParentNode): void {
  if (!options.seenStories) return;

  const tray = findStoryTray(root);

  // 1) Hide each already-viewed ring (matches the live DOM: "Story by x, seen")
  const scope: ParentNode = tray ?? root;
  for (const btn of scope.querySelectorAll(STORY_BUTTON_SEL)) {
    if (!(btn instanceof HTMLElement)) continue;
    const label = btn.getAttribute('aria-label') || '';
    const isMutedLabel = /muted|silenciad|sourdine|disattivat|stumm/i.test(label);
    const isSeen = SEEN_STORY_RE.test(label);
    if (!isSeen && !isMutedLabel) continue;

    const item =
      (btn.closest('li') as HTMLElement | null) ||
      (btn.closest('[role="presentation"]') as HTMLElement | null) ||
      btn;
    if (item instanceof HTMLElement && !isUnsafeContainer(item)) {
      // Prefer the <li> so username + ring both disappear
      const li = btn.closest('li');
      mark(li instanceof HTMLElement ? li : item, 'data-mutegram-seen-story');
    }
  }

  if (!tray) return;

  // 2) Explicit “Muted accounts” heading (when Instagram shows one)
  let mutedLabel: HTMLElement | null = null;
  const headingScope: ParentNode = tray.parentElement ?? tray;
  for (const leaf of headingScope.querySelectorAll('span, div, h2, h3, button, a')) {
    if (!(leaf instanceof HTMLElement)) continue;
    if (leaf.children.length > 2) continue;
    const t = textOf(leaf);
    if (!t || t.length > 40) continue;
    if (MUTED_HEADING_RE.test(t)) {
      mutedLabel = leaf;
      break;
    }
  }

  if (!mutedLabel) return;

  let section: HTMLElement = mutedLabel;
  for (let i = 0; i < 6 && section.parentElement; i++) {
    const parentEl: HTMLElement = section.parentElement;
    if (parentEl.matches('main, body, html, [role="main"]')) break;
    if (isUnsafeContainer(parentEl) && parentEl !== tray) break;
    if (!tray.contains(parentEl) && parentEl !== tray.parentElement) break;
    section = parentEl;
  }
  if (!isUnsafeContainer(section)) {
    mark(section, 'data-mutegram-muted-stories');
  }

  let cursor: HTMLElement | null = mutedLabel;
  while (cursor && cursor !== document.body) {
    let sib: Element | null = cursor.nextElementSibling;
    while (sib) {
      if (sib instanceof HTMLElement && !isUnsafeContainer(sib)) {
        mark(sib, 'data-mutegram-muted-story');
      }
      sib = sib.nextElementSibling;
    }
    if (cursor === tray || cursor.parentElement?.matches('main, body, html')) break;
    cursor = cursor.parentElement;
  }
}

function markAlsoFromMeta(root: ParentNode): void {
  if (!options.alsoFromMeta) return;

  const candidates = root.querySelectorAll('a, [role="link"], [role="button"], span, div');
  for (const el of candidates) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.closest('article, main[role="main"] article')) continue;

    const icon = el.querySelector?.('svg[aria-label]') as SVGElement | null;
    const iconLabel = icon?.getAttribute('aria-label')?.trim() || '';
    const own =
      el.childElementCount <= 3
        ? textOf(el)
        : (el.getAttribute('aria-label') || '').trim();

    const hit =
      (own.length > 0 && own.length <= 40 && ALSO_FROM_META_RE.test(own)) ||
      (iconLabel.length > 0 && ALSO_FROM_META_RE.test(iconLabel));
    if (!hit) continue;

    let node: HTMLElement = el;
    for (let i = 0; i < 5; i++) {
      const parentEl = node.parentElement;
      if (!parentEl) break;
      if (parentEl.matches('nav, body, html, main, [role="navigation"], [role="main"]')) break;
      if (parentEl.children.length > 1) break;
      node = parentEl;
    }
    if (!isUnsafeContainer(node)) {
      mark(node, 'data-mutegram-also-from-meta');
    }
  }
}

function scan(root: ParentNode = document): void {
  if (!anyEnabled()) return;
  clearMarks(root);
  markFollowSuggestions(root);
  markSeenAndMutedStories(root);
  markAlsoFromMeta(root);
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
