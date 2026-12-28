/**
 * Instagram Notes on web: inbox tray, profile bubbles, composer, likes,
 * replies, Close Friends audience, and mute/hide notes.
 */

import { t } from './i18n';
import {
  createNote,
  currentUserId,
  deleteNote,
  fetchFriendship,
  fetchInboxNotes,
  fetchUserNote,
  likeNote,
  markNotesSeen,
  profileUserIdFromPage,
  replyToNote,
  setNotesMuted,
  type NoteAudience,
  type NoteItem,
} from './notesApi';

const STYLE_ID = 'mutegram-notes-style';
const TRAY_ID = 'mutegram-notes-tray';
const SHEET_ID = 'mutegram-notes-sheet';
const PROFILE_ID = 'mutegram-notes-profile';
const NATIVE_ATTR = 'data-mutegram-native-notes';
const MAX_NOTE = 60;

const RESERVED_PATHS = new Set([
  'explore',
  'direct',
  'reels',
  'reel',
  'stories',
  'accounts',
  'about',
  'legal',
  'developer',
  'directory',
  'nametag',
  'web',
  'challenge',
  'emails',
  'session',
  'privacy',
  'terms',
  'graphql',
  'api',
  'p',
  'tv',
]);

const NATIVE_NOTE_RE =
  /your note|leave a note|sua nota|deixe uma nota|tu nota|deja una nota|ta note|laisse une note|la tua nota|lascia una nota/i;

type NotesOptions = { enabled: boolean };

let options: NotesOptions = { enabled: false };
let observer: MutationObserver | null = null;
let scheduled = false;
let notes: NoteItem[] = [];
let notesLoadedAt = 0;
let loading = false;
let loadError = '';
let activeNote: NoteItem | null = null;
let composerOpen = false;
let mutedUsers = new Set<string>();
let traySignature = '';

function pathName(): string {
  return location.pathname.replace(/\/+$/, '') || '/';
}

function isInboxPath(): boolean {
  const path = pathName();
  return path === '/direct' || path.startsWith('/direct/');
}

function profileUsername(): string | null {
  const parts = pathName().split('/').filter(Boolean);
  if (parts.length !== 1) return null;
  const name = parts[0] ?? '';
  if (!name || RESERVED_PATHS.has(name.toLowerCase())) return null;
  return name;
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
#${TRAY_ID} {
  display: flex;
  gap: 14px;
  overflow-x: auto;
  padding: 12px 16px 8px;
  border-bottom: 1px solid rgba(128,128,128,.25);
  background: transparent;
}
#${TRAY_ID} .mg-note {
  flex: 0 0 74px;
  width: 74px;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 0;
  text-align: center;
}
#${TRAY_ID} .mg-bubble {
  min-height: 34px;
  margin: 0 auto 6px;
  padding: 6px 8px;
  border-radius: 16px;
  background: rgba(128,128,128,.16);
  font-size: 11px;
  line-height: 1.25;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
#${TRAY_ID} .mg-avatar {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  object-fit: cover;
  display: block;
  margin: 0 auto;
  background: rgba(128,128,128,.2);
}
#${TRAY_ID} .mg-avatar.cf { box-shadow: 0 0 0 2px #fff, 0 0 0 4px #1fd15a; }
#${TRAY_ID} .mg-name {
  display: block;
  margin-top: 6px;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#${TRAY_ID} .mg-empty { font-size: 13px; opacity: .7; padding: 8px 0; }
[${NATIVE_ATTR}] { display: none !important; }
#${SHEET_ID} {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  background: rgba(0,0,0,.45);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
#${SHEET_ID} .mg-card {
  width: min(420px, 100%);
  background: Canvas;
  color: CanvasText;
  border-radius: 16px 16px 0 0;
  padding: 18px 16px 20px;
  box-shadow: 0 -8px 30px rgba(0,0,0,.25);
}
#${SHEET_ID} h2 { margin: 0 0 8px; font-size: 16px; }
#${SHEET_ID} .mg-text { font-size: 18px; line-height: 1.35; margin: 8px 0 12px; }
#${SHEET_ID} .mg-meta { font-size: 12px; opacity: .7; margin-bottom: 12px; }
#${SHEET_ID} textarea, #${SHEET_ID} input[type="text"] {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid rgba(128,128,128,.35);
  border-radius: 10px;
  padding: 10px;
  font: inherit;
  background: transparent;
  color: inherit;
}
#${SHEET_ID} .mg-row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
#${SHEET_ID} button {
  border: 0;
  border-radius: 8px;
  padding: 8px 12px;
  font: inherit;
  cursor: pointer;
  background: rgba(128,128,128,.16);
  color: inherit;
}
#${SHEET_ID} button.primary { background: #0095f6; color: #fff; }
#${SHEET_ID} button.danger { color: #ed4956; }
#${SHEET_ID} .mg-error { color: #ed4956; font-size: 12px; margin-top: 8px; }
#${SHEET_ID} label { display: flex; gap: 8px; align-items: center; margin-top: 8px; font-size: 13px; }
#${PROFILE_ID} {
  position: absolute;
  left: 50%;
  top: -8px;
  transform: translate(-50%, -100%);
  max-width: 180px;
  padding: 6px 10px;
  border-radius: 16px;
  background: Canvas;
  color: CanvasText;
  border: 1px solid rgba(128,128,128,.3);
  font-size: 12px;
  cursor: pointer;
  z-index: 5;
}
`;
  (document.head ?? document.documentElement).appendChild(style);
}

function removeUi(): void {
  document.getElementById(TRAY_ID)?.remove();
  document.getElementById(SHEET_ID)?.remove();
  document.getElementById(PROFILE_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();
  for (const el of document.querySelectorAll(`[${NATIVE_ATTR}]`)) {
    el.removeAttribute(NATIVE_ATTR);
  }
  traySignature = '';
}

function ownNote(): NoteItem | null {
  const me = currentUserId();
  return notes.find((note) => note.user.id === me) ?? null;
}

function visibleNotes(): NoteItem[] {
  const me = currentUserId();
  return notes.filter((note) => note.user.id === me || !mutedUsers.has(note.user.id));
}

function hideNativeTray(): void {
  if (!isInboxPath()) return;
  const root = document.querySelector('main, [role="main"]') ?? document.body;
  for (const el of root.querySelectorAll('span, div, button, a')) {
    if (!(el instanceof HTMLElement) || el.closest(`#${TRAY_ID}`)) continue;
    if (el.children.length > 3) continue;
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 40 || !NATIVE_NOTE_RE.test(text)) continue;
    let node: HTMLElement | null = el;
    for (let i = 0; i < 8 && node?.parentElement; i++) {
      const parent: HTMLElement = node.parentElement;
      if (parent.matches('main, [role="main"], body')) break;
      node = parent;
      if (parent.querySelector('img') && parent.getBoundingClientRect().height < 180) {
        parent.setAttribute(NATIVE_ATTR, '1');
        break;
      }
    }
  }
}

function inboxMount(): HTMLElement | null {
  const main = document.querySelector('main, [role="main"]');
  if (main instanceof HTMLElement) return main;
  return document.body;
}

function renderTray(): void {
  if (!isInboxPath()) {
    document.getElementById(TRAY_ID)?.remove();
    return;
  }
  const mount = inboxMount();
  if (!mount) return;

  let tray = document.getElementById(TRAY_ID);
  if (!tray) {
    tray = document.createElement('div');
    tray.id = TRAY_ID;
    mount.insertBefore(tray, mount.firstChild);
  } else if (tray.parentElement !== mount) {
    mount.insertBefore(tray, mount.firstChild);
  }

  const me = currentUserId();
  const signature = JSON.stringify({
    error: loadError,
    notes: visibleNotes().map((note) => [note.id, note.text, note.audience, note.user.id]),
    me,
  });
  if (signature === traySignature && tray.childElementCount > 0) return;
  traySignature = signature;

  tray.replaceChildren();
  if (loadError) {
    const empty = document.createElement('div');
    empty.className = 'mg-empty';
    empty.textContent = loadError;
    tray.append(empty);
    return;
  }

  const mine = ownNote();
  tray.append(noteButton(mine, true));
  for (const note of visibleNotes()) {
    if (note.user.id === me) continue;
    tray.append(noteButton(note, false));
  }
}

function noteButton(note: NoteItem | null, own: boolean): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mg-note';
  const bubble = document.createElement('div');
  bubble.className = 'mg-bubble';
  bubble.textContent = note?.text || (own ? t('notesLeave') : '');
  const img = document.createElement('img');
  img.className = `mg-avatar${note?.audience === 1 ? ' cf' : ''}`;
  img.alt = '';
  if (note?.user.profilePicUrl) img.src = note.user.profilePicUrl;
  const name = document.createElement('span');
  name.className = 'mg-name';
  name.textContent = own ? t('notesYourNote') : note?.user.username || '';
  btn.append(bubble, img, name);
  btn.addEventListener('click', () => {
    if (own) openComposer(note);
    else if (note) openNote(note);
  });
  return btn;
}

function closeSheet(): void {
  document.getElementById(SHEET_ID)?.remove();
  activeNote = null;
  composerOpen = false;
}

function sheetRoot(): HTMLElement {
  let sheet = document.getElementById(SHEET_ID);
  if (sheet) return sheet;
  sheet = document.createElement('div');
  sheet.id = SHEET_ID;
  sheet.addEventListener('click', (event) => {
    if (event.target === sheet) closeSheet();
  });
  document.body.append(sheet);
  return sheet;
}

function openComposer(existing: NoteItem | null): void {
  composerOpen = true;
  activeNote = existing;
  const sheet = sheetRoot();
  const card = document.createElement('div');
  card.className = 'mg-card';
  const title = document.createElement('h2');
  title.textContent = existing ? t('notesLeaveNew') : t('notesLeave');
  const area = document.createElement('textarea');
  area.rows = 3;
  area.maxLength = MAX_NOTE;
  area.placeholder = t('notesPlaceholder');
  area.value = '';
  const count = document.createElement('div');
  count.className = 'mg-meta';
  const syncCount = (): void => {
    count.textContent = `${Array.from(area.value).length}/${MAX_NOTE}`;
  };
  area.addEventListener('input', syncCount);
  syncCount();

  let audience: NoteAudience = existing?.audience ?? 0;
  const mutual = document.createElement('label');
  const mutualInput = document.createElement('input');
  mutualInput.type = 'radio';
  mutualInput.name = 'mg-note-audience';
  mutualInput.checked = audience === 0;
  mutualInput.addEventListener('change', () => {
    audience = 0;
  });
  mutual.append(mutualInput, document.createTextNode(t('notesAudienceMutual')));

  const close = document.createElement('label');
  const closeInput = document.createElement('input');
  closeInput.type = 'radio';
  closeInput.name = 'mg-note-audience';
  closeInput.checked = audience === 1;
  closeInput.addEventListener('change', () => {
    audience = 1;
  });
  close.append(closeInput, document.createTextNode(t('notesAudienceClose')));

  const error = document.createElement('div');
  error.className = 'mg-error';
  const row = document.createElement('div');
  row.className = 'mg-row';
  const share = document.createElement('button');
  share.type = 'button';
  share.className = 'primary';
  share.textContent = t('notesShare');
  share.addEventListener('click', () => {
    const text = area.value.trim();
    if (!text) return;
    share.disabled = true;
    void createNote(text, audience)
      .then(() => refreshNotes(true))
      .then(() => closeSheet())
      .catch((err: unknown) => {
        error.textContent = err instanceof Error ? err.message : t('notesError');
        share.disabled = false;
      });
  });
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = t('notesCancel');
  cancel.addEventListener('click', closeSheet);
  row.append(share, cancel);
  if (existing) {
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'danger';
    del.textContent = t('notesDelete');
    del.addEventListener('click', () => {
      del.disabled = true;
      void deleteNote(existing.id)
        .then(() => refreshNotes(true))
        .then(() => closeSheet())
        .catch((err: unknown) => {
          error.textContent = err instanceof Error ? err.message : t('notesError');
          del.disabled = false;
        });
    });
    row.append(del);
  }

  card.append(title, area, count, mutual, close, row, error);
  sheet.replaceChildren(card);
  area.focus();
}

function openNote(note: NoteItem): void {
  activeNote = note;
  composerOpen = false;
  const sheet = sheetRoot();
  const card = document.createElement('div');
  card.className = 'mg-card';
  const title = document.createElement('h2');
  title.textContent = note.user.username;
  const text = document.createElement('div');
  text.className = 'mg-text';
  text.textContent = note.text;
  const meta = document.createElement('div');
  meta.className = 'mg-meta';
  meta.textContent = [note.musicTitle, note.audience === 1 ? t('notesAudienceClose') : '']
    .filter(Boolean)
    .join(' · ');
  const reply = document.createElement('input');
  reply.type = 'text';
  reply.placeholder = t('notesReplyPlaceholder');
  const error = document.createElement('div');
  error.className = 'mg-error';
  const row = document.createElement('div');
  row.className = 'mg-row';

  const like = document.createElement('button');
  like.type = 'button';
  like.textContent = note.liked ? t('notesUnlike') : t('notesLike');
  like.addEventListener('click', () => {
    like.disabled = true;
    void likeNote(note.id, note.liked)
      .then(() => {
        note.liked = !note.liked;
        like.textContent = note.liked ? t('notesUnlike') : t('notesLike');
      })
      .catch((err: unknown) => {
        error.textContent = err instanceof Error ? err.message : t('notesError');
      })
      .finally(() => {
        like.disabled = false;
      });
  });

  const send = document.createElement('button');
  send.type = 'button';
  send.className = 'primary';
  send.textContent = t('notesReply');
  send.addEventListener('click', () => {
    const value = reply.value.trim();
    if (!value) return;
    send.disabled = true;
    void replyToNote(note.user.id, note.id, value)
      .then(() => closeSheet())
      .catch((err: unknown) => {
        error.textContent = err instanceof Error ? err.message : t('notesError');
        send.disabled = false;
      });
  });

  const mute = document.createElement('button');
  mute.type = 'button';
  mute.textContent = t('notesMute');
  mute.addEventListener('click', () => {
    mute.disabled = true;
    void setNotesMuted(note.user.id, true)
      .then(() => {
        mutedUsers.add(note.user.id);
        renderTray();
        closeSheet();
      })
      .catch((err: unknown) => {
        error.textContent = err instanceof Error ? err.message : t('notesError');
        mute.disabled = false;
      });
  });

  const profile = document.createElement('button');
  profile.type = 'button';
  profile.textContent = t('notesOpenProfile');
  profile.addEventListener('click', () => {
    location.assign(`/${note.user.username}/`);
  });

  row.append(like, send, mute, profile);
  card.append(title, text, meta, reply, row, error);
  sheet.replaceChildren(card);
  reply.focus();
}

function profileAvatar(): HTMLElement | null {
  const header = document.querySelector('header');
  const img = header?.querySelector('img');
  if (img?.parentElement instanceof HTMLElement) return img.parentElement;
  return null;
}

function isOwnProfile(): boolean {
  return Boolean(
    document.querySelector('header a[href*="/accounts/edit"], header a[href="/accounts/edit/"]'),
  );
}

function renderProfileNote(): void {
  const username = profileUsername();
  const existing = document.getElementById(PROFILE_ID);
  if (!username) {
    existing?.remove();
    return;
  }
  const me = currentUserId();
  const note =
    notes.find((item) => item.user.username.toLowerCase() === username.toLowerCase()) ?? null;
  const host = profileAvatar();
  if (!host) return;
  const ownProfile = isOwnProfile();
  if (!note && !ownProfile) {
    existing?.remove();
    return;
  }
  if (note && mutedUsers.has(note.user.id) && note.user.id !== me) {
    existing?.remove();
    return;
  }

  let chip = existing as HTMLButtonElement | null;
  if (!chip) {
    chip = document.createElement('button');
    chip.id = PROFILE_ID;
    chip.type = 'button';
  }
  chip.textContent = note?.text || t('notesLeave');
  chip.onclick = () => {
    if (note && note.user.id !== me) openNote(note);
    else openComposer(note);
  };
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  if (chip.parentElement !== host) host.append(chip);
}

async function refreshFriendshipMute(userId: string): Promise<void> {
  try {
    const body = await fetchFriendship(userId);
    if (body.is_muting_notes === true) mutedUsers.add(userId);
    else mutedUsers.delete(userId);
  } catch {
    // Keep the local mute set if the friendship lookup fails.
  }
}

async function refreshNotes(force = false): Promise<void> {
  if (!options.enabled) return;
  if (!force && Date.now() - notesLoadedAt < 30000 && notes.length > 0) {
    renderTray();
    renderProfileNote();
    return;
  }
  if (loading) return;
  loading = true;
  loadError = '';
  try {
    notes = await fetchInboxNotes();
    notesLoadedAt = Date.now();
    void markNotesSeen();
    const username = profileUsername();
    if (username) {
      const listed = notes.find((note) => note.user.username.toLowerCase() === username.toLowerCase());
      const userId = listed?.user.id || profileUserIdFromPage();
      if (userId) {
        await refreshFriendshipMute(userId);
        if (!listed) {
          const remote = await fetchUserNote(userId);
          if (remote) notes = [...notes.filter((note) => note.user.id !== remote.user.id), remote];
        }
      }
    }
  } catch (err) {
    loadError = err instanceof Error ? err.message : t('notesError');
  } finally {
    loading = false;
    renderTray();
    hideNativeTray();
    renderProfileNote();
  }
}

function renderProfileMute(): void {
  const username = profileUsername();
  if (!username) return;
  const userId =
    notes.find((note) => note.user.username.toLowerCase() === username.toLowerCase())?.user.id ||
    profileUserIdFromPage();
  if (!userId || userId === currentUserId()) return;
  if (!mutedUsers.has(userId)) return;
  if (document.getElementById('mutegram-notes-unmute')) return;
  const header = document.querySelector('header');
  if (!header) return;
  const btn = document.createElement('button');
  btn.id = 'mutegram-notes-unmute';
  btn.type = 'button';
  btn.textContent = t('notesUnmute');
  btn.style.cssText =
    'margin-left:8px;border:0;border-radius:8px;padding:7px 12px;cursor:pointer;font:inherit;';
  btn.addEventListener('click', () => {
    btn.disabled = true;
    void setNotesMuted(userId, false)
      .then(() => {
        mutedUsers.delete(userId);
        btn.remove();
        void refreshNotes(true);
      })
      .catch(() => {
        btn.disabled = false;
      });
  });
  header.append(btn);
}

function scan(): void {
  if (!options.enabled) {
    removeUi();
    document.getElementById('mutegram-notes-unmute')?.remove();
    return;
  }
  ensureStyle();
  if (isInboxPath() || profileUsername()) {
    void refreshNotes(false);
    renderTray();
    hideNativeTray();
    renderProfileNote();
    renderProfileMute();
  } else {
    document.getElementById(TRAY_ID)?.remove();
    document.getElementById(PROFILE_ID)?.remove();
    document.getElementById('mutegram-notes-unmute')?.remove();
    if (!composerOpen && !activeNote) closeSheet();
  }
}

function scheduleScan(): void {
  if (!options.enabled || scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    scan();
  });
}

export function configureNotes(next: NotesOptions): void {
  options = next;
  if (!options.enabled) {
    observer?.disconnect();
    observer = null;
    removeUi();
    document.getElementById('mutegram-notes-unmute')?.remove();
    return;
  }
  scan();
  if (!observer) {
    observer = new MutationObserver((records) => {
      const ours = records.every((record) => {
        const node = record.target;
        return (
          node instanceof Element &&
          Boolean(node.closest(`#${TRAY_ID}, #${SHEET_ID}, #${PROFILE_ID}, #mutegram-notes-unmute`))
        );
      });
      if (!ours) scheduleScan();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
}
