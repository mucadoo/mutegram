import type { Feature } from './shared';

/**
 * CSS selectors hidden with `display: none !important` for each feature.
 * Prefer aria-labels and href paths — Instagram’s hashed class names change often.
 *
 * Text-labeled modules are stamped by `feedMarkers.ts` with data-mutegram-* attrs.
 */
export const HIDE_SELECTORS: Partial<Record<Feature, string[]>> = {
  reels: [
    'a[href="/reels/"]',
    'a[href="/reels"]',
    'a[href^="/reels/"]',
    'a:has(svg[aria-label="Reels"])',
    'svg[aria-label="Reels"]',
  ],
  followSuggestions: [
    '[data-mutegram-follow-suggestions]',
    'a[href="/explore/people/"]',
  ],
  allStories: [
    '[data-mutegram-story-tray]',
    '[data-mutegram-story-chevron]',
  ],
  seenStories: ['[data-mutegram-seen-story]'],
  mutedStories: [
    '[data-mutegram-muted-stories]',
    '[data-mutegram-muted-story]',
  ],
  alsoFromMeta: ['[data-mutegram-also-from-meta]'],
};

/** Extra CSS that is not a simple display:none on feature selectors. */
export const VISUAL_RULES: Partial<Record<Feature, string>> = {};

/** Always applied while story hides may empty the tray. */
export const TRAY_COLLAPSE_CSS = `
[data-mutegram-story-chevron] {
  display: none !important;
}
[data-mutegram-story-tray] {
  display: none !important;
  height: 0 !important;
  min-height: 0 !important;
  max-height: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  overflow: hidden !important;
  border: none !important;
}
`;
