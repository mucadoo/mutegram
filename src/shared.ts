import { ensureUiLanguage } from './i18n';

export type Category = 'feed' | 'nav';

export interface FeatureMeta {
  label: string;
  description: string;
  category: Category;
}

export const CATEGORIES: Record<Category, string> = {
  feed: 'Feed',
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
    description: 'Hide “Suggested for you” accounts in the sidebar and feed',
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
  followingFeedDefault: {
    label: 'Default to Following feed',
    description:
      'Open Home as Following (newest posts first) instead of Instagram’s algorithmic feed',
    category: 'feed',
  },
  feedSwitch: {
    label: 'Feed type switch',
    description:
      'Add a Home / Following / Favorites dropdown beside the sidebar Home item; Home and the Instagram logo open the selected feed',
    category: 'feed',
  },
} as const satisfies Record<string, FeatureMeta>;

export type Feature = keyof typeof FEATURES;

export type UiTheme = 'system' | 'light' | 'dark';
export type PopupSize = 'compact' | 'comfortable' | 'roomy';

export type Settings = Record<Feature, boolean> & {
  enabled: boolean;
  /** Empty until first launch; then a concrete locale (en, pt_BR, es, it, fr). */
  uiLanguage: string;
  uiTheme: UiTheme;
  popupSize: PopupSize;
};

export const FEATURE_KEYS = Object.keys(FEATURES) as Feature[];

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  uiLanguage: '',
  uiTheme: 'system',
  popupSize: 'compact',
  reels: false,
  followSuggestions: false,
  allStories: false,
  seenStories: false,
  mutedStories: false,
  floatingMessages: false,
  unreadBadges: false,
  alsoFromMeta: false,
  followingFeedDefault: false,
  feedSwitch: false,
};

export async function loadSettings(): Promise<Settings> {
  const stored = (await chrome.storage.sync.get(DEFAULT_SETTINGS)) as Partial<Settings>;
  const settings: Settings = { ...DEFAULT_SETTINGS, ...stored };
  settings.uiLanguage = await ensureUiLanguage(settings.uiLanguage);
  return settings;
}
