import { loadSettings, type Feature, type Settings } from './shared';
import { HIDE_SELECTORS, VISUAL_RULES } from './selectors';
import { configureFeedMarkers } from './feedMarkers';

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

  // When on /reels, hide the main surface even if nav selectors miss aria-current.
  if (settings.reels) {
    rules.push(`html[data-mutegram-path="reels"] main[role="main"] {
  display: none !important;
}`);
  }

  return rules.join('\n\n');
}

function syncPathAttr(): void {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  // Only the dedicated Reels browse surface — not single /reel/ posts opened from the home feed.
  const mode = path === '/reels' || path.startsWith('/reels/') ? 'reels' : 'other';
  document.documentElement.setAttribute('data-mutegram-path', mode);
}

function applySettings(settings: Settings): void {
  syncPathAttr();
  applyCss(buildCss(settings));
  configureFeedMarkers({
    followSuggestions: settings.enabled && settings.followSuggestions,
    seenStories: settings.enabled && settings.seenStories,
    alsoFromMeta: settings.enabled && settings.alsoFromMeta,
  });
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

  // Instagram is an SPA — re-sync path attribute on client navigations.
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
