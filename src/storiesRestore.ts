/**
 * Instagram’s Following / Favorites variants omit the Stories tray.
 * Rebuild a tray from /api/v1/feed/reels_tray/ (page-context fetch) and
 * place it above the chronological feed — no iframe.
 */

type RestoreOptions = {
  enabled: boolean;
  hideSeen: boolean;
  hideMuted: boolean;
};

type TrayUser = {
  username: string;
  fullName: string;
  pic: string;
  seen: boolean;
  muted: boolean;
  isOwn: boolean;
};

const HOST_ID = 'mutegram-stories-restore';
const STYLE_ID = 'mutegram-stories-restore-style';
const APP_ID = '936619743392459';
const ASBD_ID = '359341';

let options: RestoreOptions = { enabled: false, hideSeen: false, hideMuted: false };
let hostObserver: MutationObserver | null = null;
let refreshTimer = 0;
let fetching = false;
let lastFetchAt = 0;

function isTopWindow(): boolean {
  try {
    return window === window.top;
  } catch {
    return true;
  }
}

function isHomePath(): boolean {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  return path === '/';
}

function readVariant(): string | null {
  return new URLSearchParams(location.search).get('variant');
}

function needsStoriesRestore(): boolean {
  if (!options.enabled || !isTopWindow() || !isHomePath()) return false;
  const variant = readVariant();
  return variant === 'following' || variant === 'favorites';
}

function cookie(name: string): string {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : '';
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
#${HOST_ID} {
  box-sizing: border-box;
  width: 100%;
  max-width: 630px;
  margin: 0 auto;
  padding: 8px 0 12px;
  border-bottom: 1px solid #dbdbdb;
  background: transparent;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}
html.dark #${HOST_ID},
html[class*="dark"] #${HOST_ID},
body._aa4b #${HOST_ID} {
  border-bottom-color: #262626;
}
#${HOST_ID} .mg-stories-row {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 4px 16px 2px;
  scrollbar-width: none;
}
#${HOST_ID} .mg-stories-row::-webkit-scrollbar { display: none; }
#${HOST_ID} .mg-story {
  flex: 0 0 auto;
  width: 74px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  text-decoration: none;
  color: inherit;
  cursor: pointer;
  background: none;
  border: none;
  padding: 0;
  font: inherit;
}
#${HOST_ID} .mg-story-ring {
  box-sizing: border-box;
  width: 66px;
  height: 66px;
  border-radius: 50%;
  padding: 2px;
  background: linear-gradient(45deg, #f09433 0%, #e6683c 25%, #dc2743 50%, #cc2366 75%, #bc1888 100%);
}
#${HOST_ID} .mg-story.is-seen .mg-story-ring {
  background: #dbdbdb;
}
html.dark #${HOST_ID} .mg-story.is-seen .mg-story-ring,
html[class*="dark"] #${HOST_ID} .mg-story.is-seen .mg-story-ring,
body._aa4b #${HOST_ID} .mg-story.is-seen .mg-story-ring {
  background: #363636;
}
#${HOST_ID} .mg-story-ring-inner {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  padding: 2px;
  background: #ffffff;
}
html.dark #${HOST_ID} .mg-story-ring-inner,
html[class*="dark"] #${HOST_ID} .mg-story-ring-inner,
body._aa4b #${HOST_ID} .mg-story-ring-inner {
  background: #000000;
}
#${HOST_ID} .mg-story-ring-inner img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  background: #efefef;
}
#${HOST_ID} .mg-story-name {
  max-width: 74px;
  font-size: 12px;
  line-height: 1.2;
  color: #262626;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
html.dark #${HOST_ID} .mg-story-name,
html[class*="dark"] #${HOST_ID} .mg-story-name,
body._aa4b #${HOST_ID} .mg-story-name {
  color: #f5f5f5;
}
#${HOST_ID} .mg-stories-empty {
  padding: 12px 16px;
  color: #8e8e8e;
  font-size: 13px;
}
@media (prefers-color-scheme: dark) {
  html:not([class*="light"]) #${HOST_ID} {
    border-bottom-color: #262626;
  }
  html:not([class*="light"]) #${HOST_ID} .mg-story.is-seen .mg-story-ring {
    background: #363636;
  }
  html:not([class*="light"]) #${HOST_ID} .mg-story-ring-inner {
    background: #000000;
  }
  html:not([class*="light"]) #${HOST_ID} .mg-story-name {
    color: #f5f5f5;
  }
}
`.trim();
  (document.head ?? document.documentElement).appendChild(style);
}

function findFeedColumn(): HTMLElement | null {
  const main = document.querySelector('main[role="main"]') || document.querySelector('main');
  return main instanceof HTMLElement ? main : null;
}

function nativeTrayPresent(): boolean {
  return Boolean(
    document.querySelector('[data-pagelet="story_tray"]') ||
      document.querySelector('[aria-label^="Story by"], [aria-label^="Your story" i]'),
  );
}

function parseTray(payload: unknown): TrayUser[] {
  const root = payload as Record<string, unknown>;
  const trayRaw =
    (Array.isArray(root?.tray) && root.tray) ||
    (Array.isArray(root?.reels_tray) && root.reels_tray) ||
    (Array.isArray((root?.data as { tray?: unknown })?.tray) &&
      (root.data as { tray: unknown[] }).tray) ||
    [];

  const out: TrayUser[] = [];
  for (const entry of trayRaw as Array<Record<string, unknown>>) {
    const user = (entry.user || {}) as Record<string, unknown>;
    const username = String(user.username || entry.username || '').trim();
    if (!username) continue;

    const latest = Number(entry.latest_reel_media || entry.latest_besties_reel_media || 0);
    const seenAt = Number(entry.seen || 0);
    const seen = latest > 0 ? seenAt >= latest : Boolean(entry.seen);
    const mutedFlag = Boolean(entry.muted || entry.is_hidden);

    const pic = String(
      user.profile_pic_url ||
        user.profile_pic_url_hd ||
        (Array.isArray(user.hd_profile_pic_versions) &&
          (user.hd_profile_pic_versions[0] as { url?: string })?.url) ||
        '',
    );

    out.push({
      username,
      fullName: String(user.full_name || username),
      pic,
      seen,
      muted: mutedFlag,
      isOwn: Boolean(entry.prefetch_user),
    });
  }

  return out;
}

/** Run fetch in the page world so Instagram session cookies are sent. */
function fetchReelsTray(): Promise<unknown> {
  const requestId = `mg-tray-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== window) return;
      const data = event.data as {
        type?: string;
        id?: string;
        ok?: boolean;
        payload?: unknown;
        error?: string;
      };
      if (!data || data.type !== 'mutegram-reels-tray' || data.id !== requestId) return;
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
      if (data.ok) resolve(data.payload);
      else reject(new Error(data.error || 'reels_tray failed'));
    };

    window.addEventListener('message', onMessage);
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', onMessage);
      reject(new Error('reels_tray timeout'));
    }, 12000);

    const csrf = cookie('csrftoken');
    const script = document.createElement('script');
    script.textContent = `(() => {
      const id = ${JSON.stringify(requestId)};
      const csrf = ${JSON.stringify(csrf)};
      const headers = {
        Accept: '*/*',
        'X-IG-App-ID': ${JSON.stringify(APP_ID)},
        'X-ASBD-ID': ${JSON.stringify(ASBD_ID)},
        'X-IG-WWW-Claim': '0',
      };
      if (csrf) headers['X-CSRFToken'] = csrf;
      fetch('/api/v1/feed/reels_tray/?reason=cold_start_fetch', {
        credentials: 'include',
        headers,
      })
        .then(async (res) => {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then((payload) => {
          window.postMessage({ type: 'mutegram-reels-tray', id, ok: true, payload }, '*');
        })
        .catch((err) => {
          window.postMessage({
            type: 'mutegram-reels-tray',
            id,
            ok: false,
            error: String(err && err.message ? err.message : err),
          }, '*');
        });
    })();`;
    (document.documentElement || document.head).appendChild(script);
    script.remove();
  });
}

function renderTray(users: TrayUser[]): void {
  ensureStyle();

  let host = document.getElementById(HOST_ID) as HTMLElement | null;
  if (!host) {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-mutegram-stories-restore', '1');
  }

  const filtered = users.filter((u) => {
    if (options.hideSeen && u.seen && !u.isOwn) return false;
    if (options.hideMuted && u.muted) return false;
    return true;
  });

  host.replaceChildren();

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'mg-stories-empty';
    empty.textContent = 'No stories right now';
    host.appendChild(empty);
  } else {
    const row = document.createElement('div');
    row.className = 'mg-stories-row';
    row.setAttribute('role', 'list');

    for (const user of filtered) {
      const btn = document.createElement('a');
      btn.className = `mg-story${user.seen ? ' is-seen' : ''}`;
      btn.href = `/stories/${encodeURIComponent(user.username)}/`;
      btn.setAttribute('role', 'listitem');
      btn.title = user.fullName || user.username;

      const ring = document.createElement('div');
      ring.className = 'mg-story-ring';
      const inner = document.createElement('div');
      inner.className = 'mg-story-ring-inner';
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      img.loading = 'lazy';
      if (user.pic) img.src = user.pic;
      inner.appendChild(img);
      ring.appendChild(inner);

      const name = document.createElement('span');
      name.className = 'mg-story-name';
      name.textContent = user.username;

      btn.append(ring, name);
      row.appendChild(btn);
    }
    host.appendChild(row);
  }

  const main = findFeedColumn();
  if (main) {
    if (host.parentElement !== main || host !== main.firstElementChild) {
      main.insertBefore(host, main.firstChild);
    }
  } else if (!host.isConnected) {
    document.body?.prepend(host);
  }
}

function removeRestore(): void {
  document.getElementById(HOST_ID)?.remove();
  hostObserver?.disconnect();
  hostObserver = null;
  window.clearTimeout(refreshTimer);
}

function ensureHostObserver(): void {
  if (hostObserver || !needsStoriesRestore()) return;
  hostObserver = new MutationObserver(() => {
    if (!needsStoriesRestore()) {
      removeRestore();
      return;
    }
    if (nativeTrayPresent()) {
      removeRestore();
      return;
    }
    if (!document.getElementById(HOST_ID)) scheduleRefresh(0);
  });
  hostObserver.observe(document.documentElement, { childList: true, subtree: true });
}

async function refreshTray(force = false): Promise<void> {
  if (!needsStoriesRestore()) {
    removeRestore();
    return;
  }
  if (nativeTrayPresent()) {
    removeRestore();
    return;
  }
  if (fetching) return;
  if (!force && Date.now() - lastFetchAt < 30_000 && document.getElementById(HOST_ID)) {
    return;
  }

  fetching = true;
  try {
    const payload = await fetchReelsTray();
    lastFetchAt = Date.now();
    if (!needsStoriesRestore() || nativeTrayPresent()) {
      removeRestore();
      return;
    }
    renderTray(parseTray(payload));
    ensureHostObserver();
  } catch {
    // Keep a quiet failure — variant feeds still work without the tray.
    removeRestore();
  } finally {
    fetching = false;
  }
}

function scheduleRefresh(delayMs: number): void {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => {
    void refreshTray(true);
  }, delayMs);
}

export function configureStoriesRestore(next: RestoreOptions): void {
  options = next;
  if (!options.enabled || !needsStoriesRestore()) {
    removeRestore();
    return;
  }
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => scheduleRefresh(0), { once: true });
    return;
  }
  scheduleRefresh(0);
}
