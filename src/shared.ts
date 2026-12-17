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
  seenStories: {
    label: 'Hide seen & muted stories',
    description:
      'Hide story rings you’ve already viewed (aria “seen”), plus any Muted accounts section in the tray',
    category: 'feed',
  },
  alsoFromMeta: {
    label: 'Hide Also from Meta',
    description: 'Remove the Also from Meta entry from the left sidebar',
    category: 'nav',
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
  reels: true,
  followSuggestions: true,
  seenStories: true,
  alsoFromMeta: true,
};

export async function loadSettings(): Promise<Settings> {
  const stored = (await chrome.storage.sync.get({
    ...DEFAULT_SETTINGS,
    mutedStories: false,
  })) as Partial<Settings> & { mutedStories?: boolean };

  const settings: Settings = { ...DEFAULT_SETTINGS, ...stored };
  // Migrate older builds that used mutedStories
  if (typeof stored.mutedStories === 'boolean' && stored.seenStories === undefined) {
    settings.seenStories = stored.mutedStories;
  }
  settings.uiLanguage = await ensureUiLanguage(settings.uiLanguage);
  return settings;
}
