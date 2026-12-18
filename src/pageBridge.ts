/**
 * MAIN-world bridge for MuteGram.
 * Instagram CSP blocks inline <script> injection from the content script, so
 * cookie-authenticated fetches run here instead.
 */

const APP_ID = '936619743392459';
const ASBD_ID = '359341';

function cookie(name: string): string {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : '';
}

function wwwClaim(): string {
  try {
    return (
      window.sessionStorage.getItem('www-claim') ||
      window.localStorage.getItem('www-claim') ||
      '0'
    );
  } catch {
    return '0';
  }
}

async function fetchReelsTray(): Promise<unknown> {
  const headers: Record<string, string> = {
    Accept: '*/*',
    'X-IG-App-ID': APP_ID,
    'X-ASBD-ID': ASBD_ID,
    'X-IG-WWW-Claim': wwwClaim(),
  };
  const csrf = cookie('csrftoken');
  if (csrf) headers['X-CSRFToken'] = csrf;

  const urls = [
    '/api/v1/feed/reels_tray/?reason=cold_start_fetch',
    '/api/v1/feed/reels_tray/?reason=pull_to_refresh',
    '/api/v1/feed/reels_tray/',
  ];

  let lastError = 'reels_tray failed';
  for (const url of urls) {
    try {
      const res = await fetch(url, { credentials: 'include', headers });
      if (!res.ok) {
        lastError = `HTTP ${res.status}`;
        continue;
      }
      return await res.json();
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(lastError);
}

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window) return;
  const data = event.data as { type?: string; id?: string };
  if (!data || data.type !== 'mutegram-fetch-reels-tray' || !data.id) return;

  const id = data.id;
  void fetchReelsTray()
    .then((payload) => {
      window.postMessage({ type: 'mutegram-reels-tray', id, ok: true, payload }, '*');
    })
    .catch((err: unknown) => {
      window.postMessage(
        {
          type: 'mutegram-reels-tray',
          id,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        },
        '*',
      );
    });
});
