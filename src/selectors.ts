import type { Feature } from './shared';

/**
 * CSS selectors hidden with `display: none !important` for each feature.
 * Prefer aria-labels and href paths — Instagram’s hashed class names change often.
 *
 * Text-labeled modules (follow suggestions / muted stories) are stamped by
 * `feedMarkers.ts` with data-mutegram-* attributes, then hidden here.
 */
export const HIDE_SELECTORS: Partial<Record<Feature, string[]>> = {
  reels: [
    // Nav
    'a[href="/reels/"]',
    'a[href="/reels"]',
    'a[href^="/reels/"]',
    'a:has(svg[aria-label="Reels"])',
    'svg[aria-label="Reels"]',
    // In-feed reel cards / “Reels and short videos” shelves
    'article:has(a[href*="/reel/"])',
    '[data-mutegram-reels-shelf]',
  ],
  followSuggestions: [
    '[data-mutegram-follow-suggestions]',
    // Narrow CSS assist: “See all” people-explore link itself (markers hide the block)
    'a[href="/explore/people/"]',
  ],
  mutedStories: [
    '[data-mutegram-muted-stories]',
    '[data-mutegram-muted-story]',
  ],
};

export const VISUAL_RULES: Partial<Record<Feature, string>> = {};
