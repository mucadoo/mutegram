import en from '../public/_locales/en/messages.json';
import es from '../public/_locales/es/messages.json';
import fr from '../public/_locales/fr/messages.json';
import it from '../public/_locales/it/messages.json';
import pt_BR from '../public/_locales/pt_BR/messages.json';

type MessageEntry = { message: string; description?: string };
type Catalog = Record<string, MessageEntry>;

export const UI_LOCALES = ['en', 'pt_BR', 'es', 'it', 'fr'] as const;
export type UiLocale = (typeof UI_LOCALES)[number];

const catalogs: Record<UiLocale, Catalog> = {
  en: en as Catalog,
  pt_BR: pt_BR as Catalog,
  es: es as Catalog,
  it: it as Catalog,
  fr: fr as Catalog,
};

let activeLocale: UiLocale = 'en';

export function isUiLocale(value: string): value is UiLocale {
  return (UI_LOCALES as readonly string[]).includes(value);
}

/** Map browser UI language (e.g. pt-PT, es-MX) onto a supported MuteGram locale. */
export function detectBrowserLocale(): UiLocale {
  const raw =
    (typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage
      ? chrome.i18n.getUILanguage()
      : typeof navigator !== 'undefined'
        ? navigator.language
        : 'en') || 'en';

  const normalized = raw.toLowerCase().replace(/-/g, '_');
  if (normalized.startsWith('pt')) return 'pt_BR';
  if (normalized.startsWith('es')) return 'es';
  if (normalized.startsWith('it')) return 'it';
  if (normalized.startsWith('fr')) return 'fr';
  if (normalized.startsWith('en')) return 'en';
  return 'en';
}

export function getActiveLocale(): UiLocale {
  return activeLocale;
}

export function setActiveLocale(locale: UiLocale): void {
  activeLocale = locale;
}

/**
 * First launch: detect browser language and persist it.
 * Later: use the stored choice (including manual overrides).
 */
export async function ensureUiLanguage(stored: string): Promise<UiLocale> {
  if (isUiLocale(stored)) {
    activeLocale = stored;
    return stored;
  }

  const detected = detectBrowserLocale();
  activeLocale = detected;
  await chrome.storage.sync.set({ uiLanguage: detected });
  return detected;
}

export function t(key: string): string {
  const entry = catalogs[activeLocale]?.[key] ?? catalogs.en[key];
  return entry?.message ?? key;
}

export function localeNativeName(locale: UiLocale): string {
  return t(`lang_${locale}`);
}
