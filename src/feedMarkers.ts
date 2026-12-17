/**
 * Instagram labels (“Suggested for you”, “Muted”, “Reels”) are plain text.
 * CSS cannot match them reliably, so we stamp data-mutegram-* attributes
 * and let selectors.ts hide the marked nodes.
 */

const FOLLOW_SUGGEST_RE =
  /\b(suggested\s+for\s+you|suggestions?\s+for\s+you|suggested\s+accounts?|people\s+you\s+may\s+know|sugestões?\s+para\s+você|sugerido\s+para\s+ti|cuentas?\s+sugeridas?|suggestions?\s+pour\s+vous|consigliat[oi]\s+per\s+te|vorgeschlagen)\b/i;

const MUTED_STORIES_RE =
  /\b(muted(\s+accounts?)?|contas?\s+silenciadas?|cuentas?\s+silenciadas?|comptes?\s+en\s+sourdine|account\s+disattivat|stummgeschaltet)\b/i;

const REELS_SHELF_RE =
  /\b(reels(\s+and\s+short\s+videos)?|reels\s+e\s+vídeos?\s+curtos?|reels\s+y\s+vídeos?\s+cortos?|reels\s+et\s+vidéos?\s+courtes?|reel\s+e\s+video\s+brevi)\b/i;

const ATTRS = [
  'data-mutegram-follow-suggestions',
  'data-mutegram-muted-stories',
  'data-mutegram-muted-story',
  'data-mutegram-reels-shelf',
] as const;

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

function clearMarks(root: ParentNode = document): void {
  for (const attr of ATTRS) {
    for (const el of root.querySelectorAll(`[${attr}]`)) {
      el.removeAttribute(attr);
    }
  }
}

function markFollowSuggestions(root: ParentNode): void {
  if (!options.followSuggestions) return;

  for (const el of root.querySelectorAll('aside, section, div')) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.closest('article')) continue;
    if (el.querySelector('article')) continue;

    const sample = textOf(el).slice(0, 220);
    if (!FOLLOW_SUGGEST_RE.test(sample)) continue;
    if (!el.querySelector('button') || !el.querySelector('img, a[href^="/"]')) continue;

    // Prefer a compact block — avoid marking huge page roots
    if (el.matches('main, body, html')) continue;
    const childCount = el.querySelectorAll('a[href^="/"]').length;
    if (childCount === 0 || childCount > 40) continue;

    el.setAttribute('data-mutegram-follow-suggestions', '1');
  }
}

function markMutedStories(root: ParentNode): void {
  if (!options.mutedStories) return;

  // 1) Explicit “Muted” / “Muted accounts” label in the Stories tray
  for (const el of root.querySelectorAll('span, div, h2, h3, button')) {
    if (!(el instanceof HTMLElement)) continue;
    const t = textOf(el);
    if (!t || t.length > 48) continue;
    if (!MUTED_STORIES_RE.test(t)) continue;

    let block: HTMLElement | null = el;
    for (let i = 0; i < 8 && block; i++) {
      const parentEl: HTMLElement | null = block.parentElement;
      if (!parentEl || parentEl.matches('main, body, html')) break;
      // Expand to the tray segment that holds muted rings
      if (parentEl.querySelectorAll('[aria-label^="Story by"], [aria-label^="story by"], canvas, img').length >= 1) {
        block = parentEl;
      } else {
        break;
      }
    }
    block?.setAttribute('data-mutegram-muted-stories', '1');
  }

  // 2) Individual muted rings: Instagram often keeps them after the unmuted tray
  //    with lower opacity / gray rings. Mark buttons whose aria suggests muted.
  for (const el of root.querySelectorAll(
    '[aria-label*="muted" i], [aria-label*="silenciad" i], [aria-label*="sourdine" i]',
  )) {
    if (!(el instanceof HTMLElement)) continue;
    const ring =
      el.closest('li, [role="button"], button, div') ?? el;
    if (ring instanceof HTMLElement && !ring.matches('main, body, html')) {
      ring.setAttribute('data-mutegram-muted-story', '1');
    }
  }
}

function markReelsShelves(root: ParentNode): void {
  if (!options.reels) return;

  for (const el of root.querySelectorAll('div, section, article')) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.matches('main, body, html')) continue;
    const sample = textOf(el).slice(0, 120);
    if (!REELS_SHELF_RE.test(sample)) continue;
    if (!el.querySelector('a[href*="/reel/"], a[href*="/reels/"]')) continue;
    el.setAttribute('data-mutegram-reels-shelf', '1');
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
