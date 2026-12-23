import type { Feature } from './shared';

/**
 * CSS selectors hidden with `display: none !important` for each feature.
 * Prefer aria-labels and href paths — Instagram’s hashed class names change often.
 *
 * Text-labeled modules are stamped by `feedMarkers.ts` with data-mutegram-* attrs.
 *
 * Reels: NEVER match /reel/<id> or /reels/<id> — those are single posts / share URLs
 * in the home feed. Only the sidebar tab + exact /reels doomscroll page.
 */
export const HIDE_SELECTORS: Partial<Record<Feature, string[]>> = {
  reels: [
    // Exact tab URLs only (not /reels/<shortcode>)
    'a[href="/reels/"]',
    'a[href="/reels"]',
    // Nav row stamped by feedMarkers (safe climb from the tab link)
    '[data-mutegram-reels-nav]',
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
  floatingMessages: [
    '[data-mutegram-floating-messages]',
    '[data-pagelet="IGDChatTabsRootContentOffMsys"]',
  ],
  unreadBadges: ['[data-mutegram-unread-badge]'],
  alsoFromMeta: ['[data-mutegram-also-from-meta]'],
  searchNav: [
    '[data-mutegram-search-nav]',
    'a[href="/explore/"]:has(svg[aria-label="Search" i])',
    'a[href="/explore"]:has(svg[aria-label="Search" i])',
    'a[href="/explore/search/"]:has(svg[aria-label="Search" i])',
    'a[href="/explore/search"]:has(svg[aria-label="Search" i])',
    'a[href="/explore/"]:has(svg[aria-label="Pesquisar" i])',
    'a[href="/explore/"]:has(svg[aria-label="Pesquisa" i])',
    'a[href="/explore/"]:has(svg[aria-label="Buscar" i])',
    'a[href="/explore/"]:has(svg[aria-label="Cerca" i])',
    'a[href="/explore/"]:has(svg[aria-label="Rechercher" i])',
    'a[href="/explore/"]:has(svg[aria-label="Suche" i])',
    'a[href="/explore/"]:has(svg[aria-label="Explore" i])',
    'a[href="/explore/"]:has(svg[aria-label="Explorar" i])',
    'a[href="/explore/"]:has(svg[aria-label="Esplora" i])',
    'a[href="/explore/"]:has(svg[aria-label="Explorer" i])',
    '[role="link"]:has(svg[aria-label="Search" i])',
    '[role="link"]:has(svg[aria-label="Pesquisar" i])',
    '[role="link"]:has(svg[aria-label="Buscar" i])',
    '[role="link"]:has(svg[aria-label="Cerca" i])',
    '[role="link"]:has(svg[aria-label="Rechercher" i])',
  ],
  searchSuggestions: [
    '[data-mutegram-search-suggestions]',
    '[data-mutegram-explore-grid]',
  ],
};

/** Extra CSS that is not a simple display:none on feature selectors. */
export const VISUAL_RULES: Partial<Record<Feature, string>> = {
  // Instagram renders nav unread pills as portaled tooltips. The Notifications
  // heart badge is labeled "Relationships"; Messages uses "Messages"/locale.
  unreadBadges: `
[role="tooltip"]:has([aria-label="Relationships" i]),
[role="tooltip"]:has([aria-label="Messages" i]),
[role="tooltip"]:has([aria-label="Mensagens" i]),
[role="tooltip"]:has([aria-label="Mensajes" i]),
[role="tooltip"]:has([aria-label="Messaggi" i]),
[role="tooltip"]:has([aria-label="Nachrichten" i]),
[role="tooltip"]:has([aria-label="Notifications" i]),
[role="tooltip"]:has([aria-label="Notificações" i]),
[role="tooltip"]:has([aria-label="Notificaciones" i]),
[role="tooltip"]:has([aria-label="Notifiche" i]),
[role="tooltip"]:has([aria-label="Benachrichtigungen" i]),
[role="tooltip"]:has([aria-label="Direct" i]),
[role="tooltip"]:has([aria-label="Messenger" i]) {
  display: none !important;
}
`.trim(),
};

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
