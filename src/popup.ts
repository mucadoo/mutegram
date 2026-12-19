import {
  DEFAULT_SETTINGS,
  FEED_VARIANTS,
  FEATURE_KEYS,
  FEATURES,
  isFeedVariant,
  loadSettings,
  type Category,
  type FeedVariant,
  type PopupSize,
  type Settings,
  type UiTheme,
} from './shared';
import {
  UI_LOCALES,
  isUiLocale,
  localeNativeName,
  setActiveLocale,
  t,
  type UiLocale,
} from './i18n';
import { createMgSelect, type MgSelectHandle } from './select';

type Mode = 'features' | 'settings';

const UI_THEMES: UiTheme[] = ['system', 'light', 'dark'];
const POPUP_SIZES: PopupSize[] = ['compact', 'comfortable', 'roomy'];

let currentSettings: Settings = { ...DEFAULT_SETTINGS };
let mode: Mode = 'features';
let activeCategory: 'all' | Category = 'all';
let searchQuery = '';

const listEl = document.getElementById('list') as HTMLElement;
const tabsEl = document.getElementById('tabs') as HTMLElement;
const searchEl = document.getElementById('search') as HTMLInputElement;
const masterToggleEl = document.getElementById('master-toggle') as HTMLInputElement;
const masterToggleLabelEl = document.getElementById('master-toggle-label') as HTMLElement;
const resetBtnEl = document.getElementById('reset-btn') as HTMLButtonElement;
const settingsBtnEl = document.getElementById('settings-btn') as HTMLButtonElement;
const featuresToolbarEl = document.getElementById('features-toolbar') as HTMLElement;
const settingsPrefsEl = document.getElementById('settings-prefs') as HTMLElement;
const modeBarEl = document.getElementById('mode-bar') as HTMLElement;
const languageLabelEl = document.getElementById('language-label') as HTMLElement;
const uiLanguageHost = document.getElementById('ui-language') as HTMLElement;
const themeLabelEl = document.getElementById('theme-label') as HTMLElement;
const uiThemeHost = document.getElementById('ui-theme') as HTMLElement;
const popupSizeLabelEl = document.getElementById('popup-size-label') as HTMLElement;
const popupSizeHost = document.getElementById('popup-size') as HTMLElement;

let languageSelect: MgSelectHandle;
let themeSelect: MgSelectHandle;
let sizeSelect: MgSelectHandle;

function isUiTheme(value: string): value is UiTheme {
  return (UI_THEMES as string[]).includes(value);
}

function isPopupSize(value: string): value is PopupSize {
  return (POPUP_SIZES as string[]).includes(value);
}

function applyChromeAppearance(): void {
  const theme = isUiTheme(currentSettings.uiTheme) ? currentSettings.uiTheme : 'system';
  const size = isPopupSize(currentSettings.popupSize) ? currentSettings.popupSize : 'compact';
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.size = size;
}

function categoryLabel(id: 'all' | Category): string {
  if (id === 'all') return t('tabAll');
  if (id === 'nav') return t('categoryNav');
  if (id === 'watch') return t('categoryWatch');
  return t('categoryFeed');
}

function syncSelectOptions(): void {
  languageSelect.setOptions(
    UI_LOCALES.map((locale) => ({ value: locale, label: localeNativeName(locale) })),
  );
  languageSelect.setValue(
    isUiLocale(currentSettings.uiLanguage) ? currentSettings.uiLanguage : 'en',
  );

  themeSelect.setOptions([
    { value: 'system', label: t('themeSystem') },
    { value: 'light', label: t('themeLight') },
    { value: 'dark', label: t('themeDark') },
  ]);
  themeSelect.setValue(isUiTheme(currentSettings.uiTheme) ? currentSettings.uiTheme : 'system');

  sizeSelect.setOptions([
    { value: 'compact', label: t('popupSizeCompact') },
    { value: 'comfortable', label: t('popupSizeComfortable') },
    { value: 'roomy', label: t('popupSizeRoomy') },
  ]);
  sizeSelect.setValue(isPopupSize(currentSettings.popupSize) ? currentSettings.popupSize : 'compact');
}

function applyStaticI18n(): void {
  document.documentElement.lang = currentSettings.uiLanguage.replace('_', '-') || 'en';
  resetBtnEl.textContent = t('reset');
  masterToggleLabelEl.title = t('masterToggleTitle');
  settingsBtnEl.title = t('settingsBtnTitle');
  settingsBtnEl.setAttribute('aria-label', t('settingsBtnTitle'));
  modeBarEl.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((btn) => {
    btn.textContent = t('modeFeatures');
  });
  searchEl.placeholder = t('searchPlaceholder');
  languageLabelEl.textContent = t('languageLabel');
  themeLabelEl.textContent = t('themeLabel');
  popupSizeLabelEl.textContent = t('popupSizeLabel');
  syncSelectOptions();
}

function syncChrome(): void {
  applyChromeAppearance();
  masterToggleEl.checked = currentSettings.enabled;
  listEl.classList.toggle('paused', !currentSettings.enabled && mode === 'features');

  const inSettings = mode === 'settings';
  settingsBtnEl.classList.toggle('active', inSettings);
  modeBarEl.classList.toggle('hidden', inSettings);

  modeBarEl.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((btn) => {
    btn.classList.toggle('active', !inSettings && btn.dataset.mode === mode);
  });

  featuresToolbarEl.classList.toggle('hidden', mode !== 'features');
  settingsPrefsEl.classList.toggle('hidden', mode !== 'settings');
  listEl.classList.toggle('hidden', mode === 'settings');
}

function renderTabs(): void {
  tabsEl.innerHTML = '';
  const tabs: Array<'all' | Category> = ['all', 'feed', 'watch', 'nav'];

  for (const id of tabs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tab${activeCategory === id ? ' active' : ''}`;
    btn.textContent = categoryLabel(id);
    btn.addEventListener('click', () => {
      activeCategory = id;
      render();
    });
    tabsEl.append(btn);
  }
}

function isTruncated(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth + 1;
}

/** Native tooltip only when label/description were ellipsized. */
function syncRowTooltip(
  row: HTMLElement,
  labelEl: HTMLElement,
  descEl: HTMLElement,
  labelText: string,
  descText: string,
): void {
  const parts: string[] = [];
  if (isTruncated(labelEl)) parts.push(labelText);
  if (isTruncated(descEl)) parts.push(descText);
  if (parts.length > 0) row.title = parts.join('\n');
  else row.removeAttribute('title');
}

function feedVariantLabel(variant: FeedVariant): string {
  if (variant === 'following') return t('feedSwitchFollowing');
  if (variant === 'favorites') return t('feedSwitchFavorites');
  return t('feedSwitchHome');
}

function appendFeatureToggle(key: (typeof FEATURE_KEYS)[number]): void {
  const row = document.createElement('label');
  row.className = 'row';

  const text = document.createElement('div');
  text.className = 'row-text';

  const labelText = t(`feature_${key}_label`);
  const descText = t(`feature_${key}_description`);

  const label = document.createElement('span');
  label.className = 'row-label';
  label.textContent = labelText;

  const desc = document.createElement('span');
  desc.className = 'row-desc';
  desc.textContent = descText;

  text.append(label, desc);

  const sw = document.createElement('span');
  sw.className = 'switch';

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = currentSettings[key];
  input.addEventListener('change', () => {
    currentSettings[key] = input.checked;
    void chrome.storage.sync.set({ [key]: input.checked });
  });

  const track = document.createElement('span');
  track.className = 'track';

  sw.append(input, track);
  row.append(text, sw);
  listEl.append(row);

  // Layout must settle before scrollWidth/clientWidth are meaningful.
  requestAnimationFrame(() => {
    syncRowTooltip(row, label, desc, labelText, descText);
  });
}

function appendDefaultFeedRow(): void {
  const row = document.createElement('div');
  row.className = 'row row-select';

  const text = document.createElement('div');
  text.className = 'row-text';

  const labelText = t('defaultFeedLabel');
  const descText = t('defaultFeedDescription');

  const label = document.createElement('span');
  label.className = 'row-label';
  label.textContent = labelText;

  const desc = document.createElement('span');
  desc.className = 'row-desc';
  desc.textContent = descText;

  text.append(label, desc);

  const host = document.createElement('div');
  host.className = 'row-select-host';

  const select = createMgSelect({
    value: isFeedVariant(currentSettings.defaultFeed) ? currentSettings.defaultFeed : 'home',
    options: FEED_VARIANTS.map((variant) => ({
      value: variant,
      label: feedVariantLabel(variant),
    })),
    onChange: (next) => {
      if (!isFeedVariant(next)) return;
      currentSettings.defaultFeed = next;
      void chrome.storage.sync.set({ defaultFeed: next });
    },
  });
  host.append(select.root);

  row.append(text, host);
  listEl.append(row);

  requestAnimationFrame(() => {
    syncRowTooltip(row, label, desc, labelText, descText);
  });
}

function speedOptions() {
  return [
    { value: '0', label: t('rememberLast') },
    { value: '0.5', label: '0.5x' },
    { value: '0.75', label: '0.75x' },
    { value: '1', label: t('normalSpeed') },
    { value: '1.25', label: '1.25x' },
    { value: '1.5', label: '1.5x' },
    { value: '1.75', label: '1.75x' },
    { value: '2', label: '2x' },
    { value: '2.5', label: '2.5x' },
    { value: '3', label: '3x' },
    { value: '3.5', label: '3.5x' },
    { value: '4', label: '4x' },
  ];
}

function appendDefaultSpeedRow(): void {
  const row = document.createElement('div');
  row.className = 'row row-select';

  const text = document.createElement('div');
  text.className = 'row-text';

  const labelText = t('defaultSpeed');
  const descText = t('defaultSpeedDescription');

  const label = document.createElement('span');
  label.className = 'row-label';
  label.textContent = labelText;

  const desc = document.createElement('span');
  desc.className = 'row-desc';
  desc.textContent = descText;

  text.append(label, desc);

  const host = document.createElement('div');
  host.className = 'row-select-host';

  const select = createMgSelect({
    value: String(currentSettings.defaultSpeed ?? 0),
    options: speedOptions(),
    onChange: (next) => {
      currentSettings.defaultSpeed = Number(next);
      void chrome.storage.sync.set({ defaultSpeed: currentSettings.defaultSpeed });
    },
  });
  host.append(select.root);

  row.append(text, host);
  listEl.append(row);

  requestAnimationFrame(() => {
    syncRowTooltip(row, label, desc, labelText, descText);
  });
}

function matchesDefaultSpeedRow(query: string): boolean {
  if (activeCategory !== 'all' && activeCategory !== 'watch') return false;
  if (!query) return true;
  return (
    t('defaultSpeed').toLowerCase().includes(query) ||
    t('defaultSpeedDescription').toLowerCase().includes(query) ||
    speedOptions().some((opt) => opt.label.toLowerCase().includes(query))
  );
}

function matchesDefaultFeedRow(query: string): boolean {
  if (activeCategory !== 'all' && activeCategory !== 'feed') return false;
  if (!query) return true;
  return (
    t('defaultFeedLabel').toLowerCase().includes(query) ||
    t('defaultFeedDescription').toLowerCase().includes(query) ||
    FEED_VARIANTS.some((variant) => feedVariantLabel(variant).toLowerCase().includes(query))
  );
}

function renderFeatures(): void {
  const query = searchQuery.trim().toLowerCase();
  const matching = FEATURE_KEYS.filter((key) => {
    const meta = FEATURES[key];
    if (activeCategory !== 'all' && meta.category !== activeCategory) return false;
    if (!query) return true;
    const label = t(`feature_${key}_label`).toLowerCase();
    const description = t(`feature_${key}_description`).toLowerCase();
    return label.includes(query) || description.includes(query);
  });

  const showDefaultFeed = matchesDefaultFeedRow(query);
  const showDefaultSpeed = matchesDefaultSpeedRow(query);

  if (matching.length === 0 && !showDefaultFeed && !showDefaultSpeed) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = t('noMatchingOptions');
    listEl.append(empty);
    return;
  }

  if (showDefaultFeed) appendDefaultFeedRow();
  for (const key of matching) {
    appendFeatureToggle(key);
  }
  if (showDefaultSpeed) appendDefaultSpeedRow();
}

function render(): void {
  applyStaticI18n();
  syncChrome();
  listEl.innerHTML = '';

  if (mode === 'features') {
    renderTabs();
    renderFeatures();
  }
}

function persistAppearance(patch: Partial<Settings>): void {
  Object.assign(currentSettings, patch);
  void chrome.storage.sync.set(patch);
  render();
}

languageSelect = createMgSelect({
  value: 'en',
  options: [],
  onChange: (next) => {
    if (!isUiLocale(next)) return;
    setActiveLocale(next);
    persistAppearance({ uiLanguage: next });
  },
});
uiLanguageHost.append(languageSelect.root);

themeSelect = createMgSelect({
  value: 'system',
  options: [],
  onChange: (next) => {
    if (!isUiTheme(next)) return;
    persistAppearance({ uiTheme: next });
  },
});
uiThemeHost.append(themeSelect.root);

sizeSelect = createMgSelect({
  value: 'compact',
  options: [],
  onChange: (next) => {
    if (!isPopupSize(next)) return;
    persistAppearance({ popupSize: next });
  },
});
popupSizeHost.append(sizeSelect.root);

masterToggleEl.addEventListener('change', () => {
  currentSettings.enabled = masterToggleEl.checked;
  void chrome.storage.sync.set({ enabled: currentSettings.enabled });
  listEl.classList.toggle('paused', !currentSettings.enabled && mode === 'features');
});

resetBtnEl.addEventListener('click', () => {
  const uiLanguage = currentSettings.uiLanguage;
  currentSettings = {
    ...DEFAULT_SETTINGS,
    uiLanguage,
    uiTheme: currentSettings.uiTheme,
    popupSize: currentSettings.popupSize,
  };
  void chrome.storage.sync.set(currentSettings).then(render);
});

settingsBtnEl.addEventListener('click', () => {
  mode = mode === 'settings' ? 'features' : 'settings';
  render();
});

modeBarEl.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.mode-btn');
  if (!btn?.dataset.mode) return;
  mode = 'features';
  render();
});

searchEl.addEventListener('input', () => {
  searchQuery = searchEl.value;
  render();
});

void loadSettings().then((settings) => {
  currentSettings = settings;
  if (isUiLocale(settings.uiLanguage)) setActiveLocale(settings.uiLanguage as UiLocale);
  render();
});
