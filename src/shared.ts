import { ensureUiLanguage } from './i18n';

export type Category = 'feed';

export interface FeatureMeta {
  label: string;
  description: string;
  category: Category;
}

export const CATEGORIES: Record<Category, string> = {
  feed: 'Feed',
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
  mutedStories: {
    label: 'Hide muted stories',
    description: 'Hide the Muted accounts section at the end of the Stories tray',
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
  reels: true,
  followSuggestions: true,
  mutedStories: true,
};

export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  const settings = { ...DEFAULT_SETTINGS, ...stored } as Settings;
  settings.uiLanguage = await ensureUiLanguage(settings.uiLanguage);
  return settings;
}
