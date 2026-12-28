import { loadSettings, type Feature, type Settings } from './shared';
import { HIDE_SELECTORS, TRAY_COLLAPSE_CSS, VISUAL_RULES } from './selectors';
import { configureFeedMarkers } from './feedMarkers';
import { configureTitleBadge } from './titleBadge';
import { configureFeedVariant } from './feedVariant';
import { configureSpeedControl } from './speedControl';
import { configureReelLock } from './reelLock';
import { configureSearchPanel } from './searchPanel';
import { configureNotes } from './notes';

const STYLE_ID = 'mutegram-style';

function buildCss(settings: Settings): string {
  if (!settings.enabled) return '';

  const rules: string[] = [];

  const selectors = (Object.keys(HIDE_SELECTORS) as Feature[])
    .filter((feature) => settings[feature])
    .flatMap((feature) => HIDE_SELECTORS[feature] ?? []);

  if (selectors.length > 0) {
    rules.push(`${selectors.join(',\n')} {\n  display: none !important;\n}`);
  }

  for (const feature of Object.keys(VISUAL_RULES) as Feature[]) {
    if (settings[feature] && VISUAL_RULES[feature]) {
      rules.push(VISUAL_RULES[feature]!);
    }
  }

  if (settings.allStories || settings.seenStories || settings.mutedStories) {
    rules.push(TRAY_COLLAPSE_CSS.trim());
  }

  // Exact /reels doomscroll surface only — never /reel/<id> or /reels/<id>.
  if (settings.reels) {
    rules.push(`html[data-mutegram-path="reels"] main[role="main"] {
  display: none !important;
}`);
  }

  return rules.join('\n\n');
}

function syncPathAttr(): void {
  // Only the Reels tab index (/reels or /reels/), not /reels/<shortcode> or /reel/<id>.
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const mode =
    path === '/reels' ? 'reels' : path === '/explore' || path === '/explore/search' ? 'search' : 'other';
  document.documentElement.setAttribute('data-mutegram-path', mode);
}

function applySettings(settings: Settings): void {
  syncPathAttr();
  applyCss(buildCss(settings));
  configureFeedMarkers({
    reelsNav: settings.enabled && settings.reels,
    followSuggestions: settings.enabled && settings.followSuggestions,
    allStories: settings.enabled && settings.allStories,
    seenStories: settings.enabled && settings.seenStories,
    mutedStories: settings.enabled && settings.mutedStories,
    floatingMessages: settings.enabled && settings.floatingMessages,
    unreadBadges: settings.enabled && settings.unreadBadges,
    alsoFromMeta: settings.enabled && settings.alsoFromMeta,
    searchNav: settings.enabled && settings.searchNav,
  });
  configureSearchPanel({
    enabled: settings.enabled && settings.searchSuggestions,
  });
  configureNotes({
    enabled: settings.enabled && settings.notes,
  });
  configureTitleBadge({
    enabled: settings.enabled && settings.unreadBadges,
  });
  configureFeedVariant({
    enabled: settings.enabled,
    defaultFeed: settings.defaultFeed,
    feedSwitch: settings.feedSwitch,
  });
  configureSpeedControl({
    enabled: settings.enabled && settings.speedControl,
    defaultSpeed: settings.defaultSpeed,
    lastSpeed: settings.lastSpeed,
  });
  configureReelLock(settings.enabled && settings.lockReels);
}

function applyCss(css: string): void {
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    (document.head ?? document.documentElement).appendChild(style);
  }
  style.textContent = css;
}

async function init(): Promise<void> {
  applySettings(await loadSettings());

  chrome.storage.onChanged.addListener((_changes, area) => {
    if (area !== 'sync') return;
    void loadSettings().then(applySettings);
  });

  const notify = (): void => {
    void loadSettings().then(applySettings);
  };
  window.addEventListener('popstate', notify);
  const push = history.pushState.bind(history);
  const replace = history.replaceState.bind(history);
  history.pushState = function (...args) {
    push(...args);
    notify();
  };
  history.replaceState = function (...args) {
    replace(...args);
    notify();
  };
}

void init();
