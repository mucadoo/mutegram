import { ensureUiLanguage } from './i18n';

export type Category = 'feed' | 'watch' | 'nav';

export interface FeatureMeta {
  label: string;
  description: string;
  category: Category;
}

export const CATEGORIES: Record<Category, string> = {
  feed: 'Feed',
  watch: 'Watch',
  nav: 'Nav',
};

export const FEATURES = {
  reels: {
    label: 'Hide Reels tab & page',
    description:
      'Remove the Reels sidebar button and block the /reels doomscroll page — does not hide reel posts in your home feed',
    category: 'feed',
  },
  followSuggestions: {
    label: 'Hide follow suggestions',
    description:
      'Hide “Suggested for you” accounts in the sidebar, feed, and on private or empty profiles',
    category: 'feed',
  },
  allStories: {
    label: 'Hide all stories',
    description: 'Remove the entire Stories tray (rings, arrows, and empty space)',
    category: 'feed',
  },
  seenStories: {
    label: 'Hide seen stories',
    description: 'Hide story rings you’ve already viewed (aria-label ends with “seen”)',
    category: 'feed',
  },
  mutedStories: {
    label: 'Hide muted stories',
    description:
      'Hide muted rings at the end of the Stories tray (Instagram’s muted style group), plus any Muted accounts label',
    category: 'feed',
  },
  floatingMessages: {
    label: 'Hide floating messages',
    description: 'Hide the floating Messages bubble / chat launcher (keeps the sidebar Messages link)',
    category: 'nav',
  },
  unreadBadges: {
    label: 'Hide unread badges',
    description:
      'Hide unread count badges on Messages and Notifications, and strip the (N) count from the tab title',
    category: 'nav',
  },
  alsoFromMeta: {
    label: 'Hide Also from Meta',
    description: 'Remove the Also from Meta entry from the left sidebar',
    category: 'nav',
  },
  searchNav: {
    label: 'Hide Search button',
    description: 'Remove the Search button from the sidebar and navigation',
    category: 'nav',
  },
  searchSuggestions: {
    label: 'Hide search suggestions',
    description:
      'When Search opens, hide suggested posts and accounts until you type. Recent searches stay visible',
    category: 'nav',
  },
  notes: {
    label: 'Notes on web',
    description:
      'Show Notes in Messages and profiles, post to mutuals or Close Friends, like, reply, and mute notes',
    category: 'nav',
  },
  feedSwitch: {
    label: 'Feed type buttons',
    description:
      'Add Following and Favorites next to Home in the sidebar (Home opens /?variant=home)',
    category: 'feed',
  },
  speedControl: {
    label: 'Video speed controls',
    description:
      'Add − / speed / + on Instagram videos and Reels, remember the last speed, and keep the readout in sync',
    category: 'watch',
  },
  lockReels: {
    label: 'Lock reel scrolling',
    description:
      'When you open a Reel, stay on that video — hide next/previous arrows and block mouse wheel, arrow keys, and Page Up/Down',
    category: 'watch',
  },
} as const satisfies Record<string, FeatureMeta>;

export type Feature = keyof typeof FEATURES;

export type UiTheme = 'system' | 'light' | 'dark';
export type PopupSize = 'compact' | 'comfortable' | 'roomy';
export type FeedVariant = 'home' | 'following' | 'favorites';

export const FEED_VARIANTS: FeedVariant[] = ['home', 'following', 'favorites'];

export function isFeedVariant(value: string): value is FeedVariant {
  return (FEED_VARIANTS as string[]).includes(value);
}

export type Settings = Record<Feature, boolean> & {
  enabled: boolean;
  /** Empty until first launch; then a concrete locale (en, pt_BR, es, it, fr). */
  uiLanguage: string;
  uiTheme: UiTheme;
  popupSize: PopupSize;
  /** On first Home load with no ?variant=, redirect to this feed (?variant=home|following|favorites). */
  defaultFeed: FeedVariant;
  /** 0 = remember lastSpeed; otherwise a fixed default playback rate. */
  defaultSpeed: number;
  lastSpeed: number;
};

export const FEATURE_KEYS = Object.keys(FEATURES) as Feature[];

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  uiLanguage: '',
  uiTheme: 'system',
  popupSize: 'compact',
  defaultFeed: 'home',
  reels: false,
  followSuggestions: false,
  allStories: false,
  seenStories: false,
  mutedStories: false,
  floatingMessages: false,
  unreadBadges: false,
  alsoFromMeta: false,
  searchNav: false,
  searchSuggestions: false,
  notes: false,
  feedSwitch: false,
  speedControl: false,
  lockReels: false,
  defaultSpeed: 0,
  lastSpeed: 1,
};

export async function loadSettings(): Promise<Settings> {
  const stored = (await chrome.storage.sync.get({
    ...DEFAULT_SETTINGS,
    // Legacy boolean from earlier builds.
    followingFeedDefault: false,
  })) as Partial<Settings> & { followingFeedDefault?: boolean };

  const settings: Settings = { ...DEFAULT_SETTINGS, ...stored };
  if (!isFeedVariant(settings.defaultFeed)) {
    settings.defaultFeed =
      stored.followingFeedDefault === true ? 'following' : DEFAULT_SETTINGS.defaultFeed;
  }
  const defaultSpeed = Number(settings.defaultSpeed);
  settings.defaultSpeed = Number.isFinite(defaultSpeed) ? defaultSpeed : 0;
  const lastSpeed = Number(settings.lastSpeed);
  settings.lastSpeed = Number.isFinite(lastSpeed) ? lastSpeed : 1;
  settings.uiLanguage = await ensureUiLanguage(settings.uiLanguage);
  return settings;
}
