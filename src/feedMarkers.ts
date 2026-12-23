/**
 * Instagram labels are plain text / aria-labels.
 * We stamp data-mutegram-* attributes; selectors.ts hides them.
 *
 * Safety: never mark MAIN / BODY / HTML / nodes that contain <article>.
 */

const FOLLOW_HEADING_RE =
  /^(suggested\s+for\s+you|suggestions?\s+for\s+you|suggested\s+accounts?|similar\s+accounts?|related\s+accounts?|discover\s+people|people\s+you\s+may\s+know|sugest[oõ]es?\s+para\s+voc[eê]|sugerido\s+para\s+ti|contas?\s+semelhantes?|cuentas?\s+sugeridas?|cuentas?\s+similares?|suggestions?\s+pour\s+vous|comptes?\s+similaires?|consigliat[oi]\s+per\s+te|account\s+simili|vorgeschlagen)$/i;

const PRIVATE_ACCOUNT_RE =
  /(this account is private|esta conta [eé] privada|esta cuenta es privada|questo account [eè] privato|ce compte est priv[eé]|dieses konto ist privat)/i;

const NO_POSTS_RE =
  /(no posts yet|nenhuma publica[cç][aã]o|ainda n[aã]o h[aá] publica|a[uú]n no hay publicaciones|nessun post|non ci sono ancora post|aucune publication|pas encore de publication|noch keine beitr)/i;

const PROFILE_RESERVED_PATHS = new Set([
  'explore',
  'reels',
  'reel',
  'direct',
  'accounts',
  'stories',
  'p',
  'tv',
  'about',
  'legal',
  'emails',
  'privacy',
  'nametag',
  'session',
  'challenge',
  'directory',
  'web',
]);

const MUTED_HEADING_RE =
  /^(muted(\s+accounts?)?|contas?\s+silenciadas?|cuentas?\s+silenciadas?|comptes?\s+en\s+sourdine|account\s+disattivat[ie]?|stummgeschaltet(e\s+konten)?)$/i;

const ALSO_FROM_META_RE =
  /^(also\s+from\s+meta|from\s+meta|tamb[eé]m\s+da\s+meta|tambi[eé]n\s+de\s+meta|[eé]galement\s+de\s+meta|anche\s+da\s+meta|auch\s+von\s+meta)$/i;

const SEARCH_NAV_LABEL_RE =
  /^(search|explore|pesquisar|pesquisa|buscar|cerca|rechercher|recherche|suche|explorar|esplora|explorer)$/i;

const SEEN_STORY_RE = /,\s*(seen|visto|vista|vue|gesehen)\s*$/i;
const MUTED_IN_LABEL_RE = /\b(muted|silenciad\w*|sourdine|disattivat\w*|stumm)/i;
const YOUR_STORY_RE =
  /^(your story|sua hist[oó]ria|tu historia|votre story|la tua storia|deine story)/i;
const CHEVRON_LABEL_RE =
  /^(next|previous|prev|go\s+forward|go\s+back|avançar|voltar|siguiente|anterior|suivante?|pr[eé]c[eé]dente?|avanti|indietro|weiter|zurück)$/i;

const STORY_BUTTON_SEL =
  '[aria-label^="Story by"], [aria-label^="story by"], [aria-label^="História de"], [aria-label^="Historia de"], [aria-label^="Histoire de"], [aria-label^="Your story"], [aria-label^="Sua história"], [aria-label^="Tu historia"]';

const HIDDEN_STORY_ATTRS =
  '[data-mutegram-seen-story], [data-mutegram-muted-story], [data-mutegram-muted-stories]';

const ATTRS = [
  'data-mutegram-reels-nav',
  'data-mutegram-follow-suggestions',
  'data-mutegram-seen-story',
  'data-mutegram-muted-stories',
  'data-mutegram-muted-story',
  'data-mutegram-floating-messages',
  'data-mutegram-unread-badge',
  'data-mutegram-also-from-meta',
  'data-mutegram-search-nav',
  'data-mutegram-story-chevron',
  'data-mutegram-story-tray',
] as const;

const MAX_SUGGESTION_PROFILE_LINKS = 40;

type MarkerOptions = {
  reelsNav: boolean;
  followSuggestions: boolean;
  allStories: boolean;
  seenStories: boolean;
  mutedStories: boolean;
  floatingMessages: boolean;
  unreadBadges: boolean;
  alsoFromMeta: boolean;
  searchNav: boolean;
};

let observer: MutationObserver | null = null;
let options: MarkerOptions = {
  reelsNav: false,
  followSuggestions: false,
  allStories: false,
  seenStories: false,
  mutedStories: false,
  floatingMessages: false,
  unreadBadges: false,
  alsoFromMeta: false,
  searchNav: false,
};
let scheduled = false;

function anyEnabled(): boolean {
  return (
    options.reelsNav ||
    options.followSuggestions ||
    options.allStories ||
    options.seenStories ||
    options.mutedStories ||
    options.floatingMessages ||
    options.unreadBadges ||
    options.alsoFromMeta ||
    options.searchNav
  );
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

/** Allow marking tray chrome even when parent heuristics are strict. */
function markLoose(el: HTMLElement, attr: (typeof ATTRS)[number]): void {
  if (el.matches('main, body, html, [role="main"]')) return;
  if (el.querySelector('article')) return;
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


function isExactSearchTabHref(href: string): boolean {
  try {
    const u = new URL(href, location.origin);
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return path === '/explore' || path === '/explore/search';
  } catch {
    return (
      href === '/explore' ||
      href === '/explore/' ||
      href === '/explore/search' ||
      href === '/explore/search/'
    );
  }
}

function searchNavLabelOf(el: Element): string {
  return (
    el.getAttribute('aria-label') ||
    el.querySelector('svg[aria-label]')?.getAttribute('aria-label') ||
    el.querySelector('svg title')?.textContent ||
    ''
  ).trim();
}

function climbSearchNavRow(start: HTMLElement): HTMLElement {
  let node = start;
  for (let i = 0; i < 6; i++) {
    const parentEl = node.parentElement;
    if (!parentEl) break;
    if (parentEl.matches('nav, body, html, main, [role="navigation"], [role="main"]')) break;
    if (parentEl.querySelector('article')) break;
    const siblingTabs = parentEl.querySelectorAll(
      'a[href="/"], a[href^="/?"], a[href="/direct/inbox/"], a[href="/reels/"], a[href="/reels"], a[href="/explore/"], a[href="/explore"]',
    ).length;
    if (siblingTabs > 1) break;
    node = parentEl;
  }
  return node;
}

/** Sidebar / bottom-nav Search button only. */
function markSearchNav(root: ParentNode): void {
  if (!options.searchNav) return;

  for (const link of root.querySelectorAll('a[href], [role="link"]')) {
    if (!(link instanceof HTMLElement)) continue;
    if (link.closest('article, main[role="main"] article')) continue;
    const href = link.getAttribute('href') || '';
    const label = searchNavLabelOf(link);
    const hrefMatch = href ? isExactSearchTabHref(href) : false;
    const labelMatch = SEARCH_NAV_LABEL_RE.test(label);
    if (href && href !== '#' && !hrefMatch) continue;
    if (!hrefMatch && !labelMatch) continue;
    markLoose(climbSearchNavRow(link), 'data-mutegram-search-nav');
  }

  for (const svg of root.querySelectorAll('svg[aria-label]')) {
    if (!(svg instanceof SVGElement)) continue;
    const aria = (svg.getAttribute('aria-label') || '').trim();
    if (!SEARCH_NAV_LABEL_RE.test(aria)) continue;
    if (svg.closest('article, main[role="main"] article')) continue;
    const link =
      (svg.closest('a[href], [role="link"], [role="button"]') as HTMLElement | null) || null;
    if (!link || link.closest('article')) continue;
    const href = link.getAttribute('href');
    if (href && !isExactSearchTabHref(href) && href !== '#') continue;
    markLoose(climbSearchNavRow(link), 'data-mutegram-search-nav');
  }
}

function isExactReelsTabHref(href: string): boolean {
  try {
    const u = new URL(href, location.origin);
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return path === '/reels';
  } catch {
    return href === '/reels' || href === '/reels/';
  }
}

/** Sidebar Reels tab only — never climb into feed articles. */
function markReelsNav(root: ParentNode): void {
  if (!options.reelsNav) return;

  for (const link of root.querySelectorAll('a[href]')) {
    if (!(link instanceof HTMLElement)) continue;
    if (link.closest('article')) continue;
    const href = link.getAttribute('href') || '';
    if (!isExactReelsTabHref(href)) continue;

    // Prefer the icon+label row, but stop before nav/main roots.
    let node: HTMLElement = link;
    for (let i = 0; i < 6; i++) {
      const parentEl = node.parentElement;
      if (!parentEl) break;
      if (parentEl.matches('nav, body, html, main, [role="navigation"], [role="main"]')) break;
      if (parentEl.querySelector('article')) break;
      // Stop if parent also contains other primary nav destinations (Home, etc.)
      const siblingTabs = parentEl.querySelectorAll(
        'a[href="/"], a[href="/direct/inbox/"], a[href="/explore/"], a[href="/reels/"], a[href="/reels"]',
      ).length;
      if (siblingTabs > 1) break;
      node = parentEl;
    }
    markLoose(node, 'data-mutegram-reels-nav');
  }

  // Collapsed sidebar: icon-only with aria-label Reels, still not in feed
  for (const svg of root.querySelectorAll('svg[aria-label="Reels"], svg[aria-label="Reels" i]')) {
    if (!(svg instanceof SVGElement)) continue;
    if (svg.closest('article, main[role="main"] article')) continue;
    const link =
      (svg.closest('a[href]') as HTMLElement | null) ||
      (svg.closest('[role="link"], [role="button"]') as HTMLElement | null);
    if (!link) continue;
    if (link.closest('article')) continue;
    const href = link.getAttribute('href');
    if (href && !isExactReelsTabHref(href) && href !== '#') continue;

    let node: HTMLElement = link;
    for (let i = 0; i < 6; i++) {
      const parentEl = node.parentElement;
      if (!parentEl) break;
      if (parentEl.matches('nav, body, html, main, [role="navigation"], [role="main"]')) break;
      if (parentEl.querySelector('article')) break;
      const siblingTabs = parentEl.querySelectorAll(
        'a[href="/"], a[href="/direct/inbox/"], a[href="/explore/"]',
      ).length;
      if (siblingTabs > 0) break;
      node = parentEl;
    }
    markLoose(node, 'data-mutegram-reels-nav');
  }
}

function isProfilePath(): boolean {
  const parts = location.pathname.split('/').filter(Boolean);
  if (parts.length === 0) return false;
  if (PROFILE_RESERVED_PATHS.has(parts[0].toLowerCase())) return false;
  return /^[A-Za-z0-9._]+$/.test(parts[0]);
}

function containsProfileNotice(el: Element): boolean {
  const text = textOf(el);
  return PRIVATE_ACCOUNT_RE.test(text) || NO_POSTS_RE.test(text);
}

function climbProfileSuggestionBlock(start: HTMLElement): HTMLElement | null {
  let best: HTMLElement | null = null;
  let node: HTMLElement | null = start;
  for (let i = 0; i < 14 && node; i++) {
    if (node.matches('main, body, html, [role="main"]')) break;
    if (node.querySelector('article, header')) break;
    if (containsProfileNotice(node)) break;
    const profiles = profileLinkCount(node);
    if (profiles >= 2 && profiles <= MAX_SUGGESTION_PROFILE_LINKS) best = node;
    node = node.parentElement;
  }
  return best;
}

function markFollowSuggestions(root: ParentNode): void {
  if (!options.followSuggestions) return;

  for (const link of root.querySelectorAll('a[href="/explore/people/"], a[href^="/explore/people"]')) {
    if (!(link instanceof HTMLElement)) continue;
    if (isProfilePath() && link.closest('main, [role="main"]')) {
      const block = climbProfileSuggestionBlock(link);
      if (block) mark(block, 'data-mutegram-follow-suggestions');
      continue;
    }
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
    const t = textOf(leaf);
    if (!t || t.length > 40) continue;
    if (!FOLLOW_HEADING_RE.test(t)) continue;
    // Nested Instagram headings wrap the label in inner spans.
    if (leaf.children.length > 0 && leaf.querySelector('svg, img, a, button')) continue;

    if (isProfilePath() && leaf.closest('main, [role="main"]')) {
      const block = climbProfileSuggestionBlock(leaf);
      if (block) mark(block, 'data-mutegram-follow-suggestions');
      continue;
    }

    if (leaf.children.length > 0) continue;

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

  // Private / empty profiles often show a suggestion carousel under the notice,
  // sometimes without the usual sidebar “See all” link.
  if (!isProfilePath()) return;
  const main = document.querySelector('main, [role="main"]');
  if (!(main instanceof HTMLElement) || !containsProfileNotice(main)) return;

  for (const btn of main.querySelectorAll('button, [role="button"]')) {
    if (!(btn instanceof HTMLElement)) continue;
    const label = textOf(btn);
    if (!/^(follow|seguir|suivre|segui)$/i.test(label)) continue;
    if (btn.closest('header')) continue;
    const block = climbProfileSuggestionBlock(btn);
    if (block) mark(block, 'data-mutegram-follow-suggestions');
  }
}

function findStoryTray(root: ParentNode): HTMLElement | null {
  const byPagelet = root.querySelector('[data-pagelet="story_tray"]');
  if (byPagelet instanceof HTMLElement && !byPagelet.querySelector('article')) {
    return byPagelet;
  }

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
  return best && !best.querySelector('article') ? best : null;
}

function markStoryItem(btn: HTMLElement, attr: 'data-mutegram-seen-story' | 'data-mutegram-muted-story'): void {
  const li = btn.closest('li');
  const target =
    li instanceof HTMLElement
      ? li
      : ((btn.closest('[role="presentation"]') as HTMLElement | null) ?? btn);
  markLoose(target, attr);
}

function orderedStoryButtons(tray: HTMLElement): HTMLElement[] {
  const buttons: HTMLElement[] = [];
  const lists = tray.querySelectorAll('ul');
  const roots: ParentNode[] = lists.length > 0 ? [...lists] : [tray];

  for (const root of roots) {
    const items =
      root instanceof HTMLUListElement
        ? [...root.children]
        : [...root.querySelectorAll(STORY_BUTTON_SEL)];

    for (const item of items) {
      if (!(item instanceof HTMLElement)) continue;
      const btn = item.matches(STORY_BUTTON_SEL)
        ? item
        : item.querySelector(STORY_BUTTON_SEL);
      if (!(btn instanceof HTMLElement)) continue;
      const label = (btn.getAttribute('aria-label') || '').trim();
      if (YOUR_STORY_RE.test(label)) continue;
      if (!buttons.includes(btn)) buttons.push(btn);
    }
  }
  return buttons;
}

/**
 * Instagram web often gives muted rings an extra hashed class that unmuted
 * rings lack (e.g. the group from jefersonpezotti onward in the tray).
 * We detect that class dynamically: it must appear only as a contiguous
 * suffix of the tray, never hard-coded (hashes change).
 */
function markMutedByStyleSuffix(tray: HTMLElement): boolean {
  const buttons = orderedStoryButtons(tray);
  if (buttons.length < 2) return false;

  const classSets = buttons.map((btn) => new Set([...btn.classList]));
  const counts = new Map<string, number>();
  for (const set of classSets) {
    for (const cls of set) {
      counts.set(cls, (counts.get(cls) || 0) + 1);
    }
  }

  const n = buttons.length;
  let bestClass: string | null = null;
  let bestStart = -1;
  let bestCount = 0;

  for (const [cls, count] of counts) {
    if (count < 1 || count >= n) continue;

    const has = classSets.map((set) => set.has(cls));
    const first = has.indexOf(true);
    if (first <= 0) continue; // need at least one unmuted ring before muted

    let isSuffix = true;
    for (let i = 0; i < first; i++) {
      if (has[i]) {
        isSuffix = false;
        break;
      }
    }
    for (let i = first; i < n; i++) {
      if (!has[i]) {
        isSuffix = false;
        break;
      }
    }
    if (!isSuffix) continue;

    // Prefer the longest muted suffix (most rings with that class)
    if (count > bestCount) {
      bestClass = cls;
      bestStart = first;
      bestCount = count;
    }
  }

  if (bestClass === null || bestStart < 0) {
    // Fallback: opacity / filter difference forming a tray suffix
    const styles = buttons.map((btn) => {
      const cs = getComputedStyle(btn);
      const filter = cs.filter || '';
      const mutedLook =
        parseFloat(cs.opacity || '1') < 0.999 ||
        /grayscale|saturate\(0|brightness\(0/i.test(filter);
      return mutedLook;
    });
    const first = styles.indexOf(true);
    if (first <= 0) return false;
    if (styles.slice(0, first).some(Boolean)) return false;
    if (styles.slice(first).some((v) => !v)) return false;
    for (let i = first; i < n; i++) {
      markStoryItem(buttons[i], 'data-mutegram-muted-story');
    }
    return true;
  }

  for (let i = bestStart; i < n; i++) {
    markStoryItem(buttons[i], 'data-mutegram-muted-story');
  }
  return true;
}

function isMutedMarked(btn: HTMLElement): boolean {
  return Boolean(btn.closest('[data-mutegram-muted-story], [data-mutegram-muted-stories]'));
}

function markSeenStories(root: ParentNode, tray: HTMLElement | null): void {
  if (!options.seenStories) return;
  const scope: ParentNode = tray ?? root;
  for (const btn of scope.querySelectorAll(STORY_BUTTON_SEL)) {
    if (!(btn instanceof HTMLElement)) continue;
    const label = btn.getAttribute('aria-label') || '';
    if (YOUR_STORY_RE.test(label.trim())) continue;
    if (!SEEN_STORY_RE.test(label)) continue;
    // Keep muted rings under the muted toggle when that option is on
    if (options.mutedStories && (MUTED_IN_LABEL_RE.test(label) || isMutedMarked(btn))) continue;
    markStoryItem(btn, 'data-mutegram-seen-story');
  }
}

function markMutedStories(root: ParentNode, tray: HTMLElement | null): void {
  if (!options.mutedStories) return;

  const scope: ParentNode = tray ?? root;

  // Explicit muted wording in aria-label
  for (const btn of scope.querySelectorAll(STORY_BUTTON_SEL)) {
    if (!(btn instanceof HTMLElement)) continue;
    const label = btn.getAttribute('aria-label') || '';
    if (MUTED_IN_LABEL_RE.test(label)) {
      markStoryItem(btn, 'data-mutegram-muted-story');
    }
  }

  if (!tray) return;

  // Primary path on current Instagram web: extra style class on the muted suffix
  markMutedByStyleSuffix(tray);

  // “Muted accounts” / “Contas silenciadas” heading (when present)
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

  markLoose(mutedLabel, 'data-mutegram-muted-stories');

  let cursor: HTMLElement | null = mutedLabel;
  while (cursor && cursor !== document.body) {
    let sib: Element | null = cursor.nextElementSibling;
    while (sib) {
      if (sib instanceof HTMLElement && !sib.querySelector('article')) {
        if (
          sib.querySelector(STORY_BUTTON_SEL) ||
          sib.matches(STORY_BUTTON_SEL) ||
          MUTED_HEADING_RE.test(textOf(sib).slice(0, 40))
        ) {
          markLoose(sib, 'data-mutegram-muted-story');
        } else if (sib.querySelector('canvas, img') && !sib.querySelector('article')) {
          markLoose(sib, 'data-mutegram-muted-story');
        }
      }
      sib = sib.nextElementSibling;
    }
    if (cursor === tray || cursor.parentElement?.matches('main, body, html')) break;
    cursor = cursor.parentElement;
  }
}

function isStoryTrayChevron(btn: HTMLElement, tray: HTMLElement): boolean {
  // Never touch post carousel / in-article controls.
  if (btn.closest('article')) return false;
  if (btn.matches(STORY_BUTTON_SEL) || btn.querySelector(STORY_BUTTON_SEL)) return false;

  const label = (btn.getAttribute('aria-label') || '').trim();
  const labeled = Boolean(label && CHEVRON_LABEL_RE.test(label));
  const svgOnly =
    Boolean(btn.querySelector('svg')) &&
    textOf(btn).length === 0 &&
    !btn.querySelector('canvas, img[alt*="profile" i]');

  if (!labeled && !svgOnly) return false;

  // Must live inside the tray, or be an immediate sibling of the tray /
  // its direct child scroller — not somewhere else under a shared ancestor
  // that also wraps the feed (that was hiding post “Next” arrows).
  if (tray.contains(btn)) {
    const inRingList = btn.closest('ul');
    if (inRingList && inRingList.querySelector(STORY_BUTTON_SEL)) return false;
    return true;
  }

  if (btn.parentElement === tray.parentElement) return true;

  const inner = tray.firstElementChild;
  if (inner instanceof HTMLElement && btn.parentElement === inner.parentElement) {
    return true;
  }

  return false;
}

function markTrayChevrons(tray: HTMLElement): void {
  // Limit search to the tray + a thin sibling band (not tray.parent subtree).
  const scopes: ParentNode[] = [tray];
  if (tray.parentElement) {
    for (const sib of tray.parentElement.children) {
      if (sib === tray || !(sib instanceof HTMLElement)) continue;
      // Only immediate sibling branches that do not contain articles
      if (sib.querySelector('article')) continue;
      scopes.push(sib);
    }
  }

  for (const scope of scopes) {
    for (const btn of scope.querySelectorAll('button, [role="button"]')) {
      if (!(btn instanceof HTMLElement)) continue;
      if (!isStoryTrayChevron(btn, tray)) continue;
      markLoose(btn, 'data-mutegram-story-chevron');
    }
  }
}

function remainingVisibleStories(tray: HTMLElement): number {
  let count = 0;
  for (const btn of tray.querySelectorAll(STORY_BUTTON_SEL)) {
    if (!(btn instanceof HTMLElement)) continue;
    if (btn.closest(HIDDEN_STORY_ATTRS)) continue;
    count += 1;
  }
  return count;
}

function collapseTrayShell(tray: HTMLElement): void {
  markLoose(tray, 'data-mutegram-story-tray');
  markTrayChevrons(tray);

  // Climb wrappers that only exist to hold the tray (removes leftover empty gap).
  let node: HTMLElement | null = tray;
  for (let i = 0; i < 3 && node?.parentElement; i++) {
    const parentEl: HTMLElement = node.parentElement;
    if (parentEl.matches('main, body, html, [role="main"]')) break;
    if (parentEl.querySelector('article')) break;
    const onlyTrayChrome =
      parentEl.querySelectorAll(STORY_BUTTON_SEL).length === 0 ||
      remainingVisibleStories(parentEl) === 0 ||
      options.allStories;
    if (!onlyTrayChrome) break;
    markLoose(parentEl, 'data-mutegram-story-tray');
    node = parentEl;
  }
}

function collapseTrayIfEmpty(tray: HTMLElement | null): void {
  if (!tray) return;
  if (!options.allStories && !options.seenStories && !options.mutedStories) return;

  markTrayChevrons(tray);

  if (options.allStories) {
    collapseTrayShell(tray);
    return;
  }

  if (remainingVisibleStories(tray) > 0) return;

  // No story rings left — hide the whole tray shell (space + arrows).
  collapseTrayShell(tray);
}


const MESSAGES_LABEL_RE = /^(messages|mensagens|mensajes|messaggi|nachrichten)$/i;
const NOTIFICATIONS_LABEL_RE =
  /^(notifications|notifica[cç][oõ]es|notificaciones|notifiche|benachrichtigungen)$/i;
const BADGE_HOST_LABEL_RE =
  /^(messages|mensagens|mensajes|messaggi|nachrichten|notifications|notifica[cç][oõ]es|notificaciones|notifiche|benachrichtigungen|relationships|messenger|direct)$/i;

function isInPrimaryNav(el: Element): boolean {
  return Boolean(el.closest('nav, [role="navigation"]'));
}

/** Floating Messages bubble (bottom-right), not the sidebar Messages link. */
function markFloatingMessages(root: ParentNode): void {
  if (!options.floatingMessages) return;

  for (const el of root.querySelectorAll(
    'button[aria-label], div[role="button"], [role="button"]',
  )) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.closest('article')) continue;
    if (isInPrimaryNav(el)) continue;

    const label = (el.getAttribute('aria-label') || '').trim();
    const inner = el.querySelector('[aria-label]') as HTMLElement | null;
    const innerLabel = (inner?.getAttribute('aria-label') || '').trim();
    const hit =
      MESSAGES_LABEL_RE.test(label) ||
      MESSAGES_LABEL_RE.test(innerLabel) ||
      Boolean(el.querySelector('svg[aria-label="Messages" i], svg[aria-label="Mensagens" i]'));
    if (!hit) continue;

    // Sidebar Direct uses /direct/ — skip those.
    const href = (el.closest('a')?.getAttribute('href') || el.getAttribute('href') || '');
    if (href.startsWith('/direct')) continue;

    markLoose(el, 'data-mutegram-floating-messages');
  }

  for (const pagelet of root.querySelectorAll(
    '[data-pagelet="IGDChatTabsRootContentOffMsys"], [data-pagelet*="IGDChat" i]',
  )) {
    if (pagelet instanceof HTMLElement) {
      markLoose(pagelet, 'data-mutegram-floating-messages');
    }
  }
}

const BADGE_ARIA_SEL =
  '[aria-label="Messages" i], [aria-label="Mensagens" i], [aria-label="Mensajes" i], [aria-label="Messaggi" i], [aria-label="Nachrichten" i], [aria-label="Notifications" i], [aria-label="Notificações" i], [aria-label="Notificaciones" i], [aria-label="Notifiche" i], [aria-label="Benachrichtigungen" i], [aria-label="Relationships" i], [aria-label="Direct" i], [aria-label="Messenger" i]';

function rgbChannels(color: string): [number, number, number] | null {
  const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Instagram activity badges use danger red (#FF3040 / #ED4956 family). */
function isBadgeRed(color: string): boolean {
  const rgb = rgbChannels(color);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  return r >= 180 && g <= 90 && b <= 110 && r > g + 60 && r > b + 40;
}

/**
 * Plain red dots have no count text — just a tiny circular/pill overlay.
 * Also matches numbered pills that sit on Messages / Notifications.
 */
function looksLikeUnreadBadge(el: HTMLElement): boolean {
  if (el.matches('svg, img, path, canvas, input, textarea')) return false;
  if (el.querySelector('svg, img, canvas, input')) return false;

  const t = textOf(el);
  const aria = (el.getAttribute('aria-label') || '').trim();
  if (t.length > 4 && !/^\d{1,3}\+?$/.test(t)) return false;
  if (aria && !/^\d{1,3}\+?$/.test(aria) && !/\bunread\b|\bn[aã]o\s*lida|\bsin\s*leer|\bnon\s*lett|\bnotif|\brelationship/i.test(aria)) {
    return false;
  }

  const countLike =
    /^\d{1,3}\+?$/.test(t) ||
    /^\d{1,3}\+?$/.test(aria) ||
    /\bunread\b|\bn[aã]o\s*lida|\bsin\s*leer|\bnon\s*lett|\bnotif/i.test(aria);

  const rect = el.getBoundingClientRect();
  // Badge pills stay tiny; skip anything that looks like a row/label.
  if (rect.width < 4 || rect.height < 4 || rect.width > 36 || rect.height > 28) {
    return false;
  }

  const style = getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
    return false;
  }

  const red =
    isBadgeRed(style.backgroundColor) ||
    isBadgeRed(style.borderColor) ||
    isBadgeRed(style.outlineColor);

  if (countLike) return true;
  if (red) return true;

  // Empty absolute/fixed overlay near the icon (classic red point badge)
  if (!t && !aria && (style.position === 'absolute' || style.position === 'fixed')) {
    const radius = style.borderRadius;
    const round =
      radius.includes('%') ||
      parseFloat(radius) >= Math.min(rect.width, rect.height) / 2 - 0.5;
    if (round && rect.width <= 16 && rect.height <= 16) return true;
  }

  return false;
}

function markUnreadBadges(root: ParentNode): void {
  if (!options.unreadBadges) return;

  // Floating tooltip badges Instagram attaches near nav icons (often
  // aria-label="Relationships" for the Notifications heart).
  for (const tip of root.querySelectorAll('[role="tooltip"]')) {
    if (!(tip instanceof HTMLElement)) continue;
    const sample = `${tip.getAttribute('aria-label') || ''} ${textOf(tip)}`.trim();
    if (BADGE_HOST_LABEL_RE.test(sample) || /unread|n[aã]o\s*lida|sin\s*leer|non\s*lett/i.test(sample)) {
      markLoose(tip, 'data-mutegram-unread-badge');
      continue;
    }
    if (tip.querySelector(BADGE_ARIA_SEL)) {
      markLoose(tip, 'data-mutegram-unread-badge');
    }
  }

  // Count pills + plain red dots on Messages / Notifications hosts
  const hosts = root.querySelectorAll(
    [
      'a[href="/direct/inbox/"]',
      'a[href^="/direct/"]',
      'a[href*="/accounts/activity"]',
      '[aria-label="Notifications" i]',
      '[aria-label="Notificações" i]',
      '[aria-label="Notificaciones" i]',
      '[aria-label="Notifiche" i]',
      '[aria-label="Benachrichtigungen" i]',
      '[aria-label="Messages" i]',
      '[aria-label="Mensagens" i]',
      '[aria-label="Mensajes" i]',
      '[aria-label="Messaggi" i]',
      '[aria-label="Nachrichten" i]',
      'svg[aria-label="Notifications" i]',
      'svg[aria-label="Notificações" i]',
      'svg[aria-label="Messages" i]',
      'svg[aria-label="Mensagens" i]',
    ].join(', '),
  );

  const seen = new Set<HTMLElement>();

  for (const host of hosts) {
    if (!(host instanceof Element)) continue;
    const row =
      (host.closest('a, [role="link"], [role="button"], button') as HTMLElement | null) ||
      (host instanceof HTMLElement ? host : null);
    if (!row) continue;

    let scope: HTMLElement | null = row;
    for (let depth = 0; depth < 5 && scope; depth++) {
      for (const el of scope.querySelectorAll('span, div, abbr, i')) {
        if (!(el instanceof HTMLElement)) continue;
        if (el === row || seen.has(el)) continue;
        if (!looksLikeUnreadBadge(el)) continue;
        seen.add(el);
        markLoose(el, 'data-mutegram-unread-badge');
      }
      scope = scope.parentElement;
      if (scope?.matches('nav, body, html, main, [role="navigation"]')) break;
      // Don't climb into a parent that also holds other primary nav destinations
      if (
        scope &&
        scope.querySelectorAll(
          'a[href="/"], a[href="/direct/inbox/"], a[href="/explore/"], a[href="/reels/"], a[href="/reels"], svg[aria-label="Home" i], svg[aria-label="Notifications" i], svg[aria-label="Messages" i]',
        ).length > 2
      ) {
        break;
      }
    }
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
  markReelsNav(root);
  markSearchNav(root);
  markFollowSuggestions(root);

  const tray = findStoryTray(root);
  if (options.allStories) {
    // Nuclear option: hide the whole tray regardless of seen/muted.
    collapseTrayIfEmpty(tray);
  } else {
    // Muted first so “seen” can leave muted rings to the muted toggle.
    markMutedStories(root, tray);
    markSeenStories(root, tray);
    collapseTrayIfEmpty(tray);
  }

  markFloatingMessages(root);
  markUnreadBadges(root);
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
