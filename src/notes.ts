/**
 * Instagram already shows Notes on web. MuteGram adds the mobile-only
 * actions: like, reply, and mute/hide notes.
 */

import { t } from './i18n';
import {
  currentUserId,
  fetchFriendship,
  fetchInboxNotes,
  fetchUserNote,
  likeNote,
  markNotesSeen,
  profileUserIdFromPage,
  replyToNote,
  setNotesMuted,
  type NoteItem,
} from './notesApi';

const STYLE_ID = 'mutegram-notes-style';
const SHEET_ID = 'mutegram-notes-sheet';
const MUTED_ATTR = 'data-mutegram-muted-note';
const BOUND_ATTR = 'data-mutegram-note-bound';
const MUTED_STORE_KEY = 'mutegram.mutedNoteUsers';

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

const YOUR_NOTE_RE =
  /your note|sua nota|tu nota|ta note|la tua nota|votre note|leave a note|deixe uma nota|deja una nota|laisse une note|lascia una nota/i;

const PROFILE_PIC_RE =
  /^(?:(.+?)(?:'s|’s) profile picture|foto do perfil de (.+)|foto de perfil de (.+)|photo de profil de (.+)|immagine del profilo di (.+)|profilbild von (.+))$/i;

type NotesOptions = { enabled: boolean };
type MutedUser = { id: string; username: string };

let options: NotesOptions = { enabled: false };
let observer: MutationObserver | null = null;
let scheduled = false;
let notes: NoteItem[] = [];
let notesLoadedAt = 0;
let loading: Promise<void> | null = null;
let activeNote: NoteItem | null = null;
let mutedUsers = new Map<string, MutedUser>();
let clickBound = false;
let skipNextNoteClick = false;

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

function textOf(el: Element): string {
  return (el.textContent || '').replace(/\s+/g, ' ').trim();
}

function loadMutedUsers(): void {
  try {
    const raw = localStorage.getItem(MUTED_STORE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as MutedUser[];
    if (!Array.isArray(parsed)) return;
    mutedUsers = new Map(
      parsed
        .filter((item) => item && item.id)
        .map((item) => [item.id, { id: item.id, username: item.username || '' }]),
    );
  } catch {
    mutedUsers = new Map();
  }
}

function saveMutedUsers(): void {
  try {
    localStorage.setItem(MUTED_STORE_KEY, JSON.stringify([...mutedUsers.values()]));
  } catch {
    // Ignore quota / private-mode failures; mute still applies for this session.
  }
}

function rememberMuted(note: NoteItem): void {
  mutedUsers.set(note.user.id, { id: note.user.id, username: note.user.username });
  saveMutedUsers();
}

function forgetMuted(userId: string): void {
  mutedUsers.delete(userId);
  saveMutedUsers();
}

function isMutedUsername(username: string): boolean {
  if (!username) return false;
  const needle = username.toLowerCase();
  for (const item of mutedUsers.values()) {
    if (item.username.toLowerCase() === needle) return true;
  }
  return false;
}

function isMutedNote(note: NoteItem | null, username: string): boolean {
  if (note && mutedUsers.has(note.user.id)) return true;
  return isMutedUsername(username);
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
[${MUTED_ATTR}] { display: none !important; }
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
#${SHEET_ID} input[type="text"] {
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
#${SHEET_ID} .mg-error { color: #ed4956; font-size: 12px; margin-top: 8px; }
`;
  (document.head ?? document.documentElement).appendChild(style);
}

function removeUi(): void {
  document.getElementById(SHEET_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();
  document.getElementById('mutegram-notes-unmute')?.remove();
  for (const el of document.querySelectorAll(`[${MUTED_ATTR}], [${BOUND_ATTR}]`)) {
    el.removeAttribute(MUTED_ATTR);
    el.removeAttribute(BOUND_ATTR);
  }
}

function closeSheet(): void {
  document.getElementById(SHEET_ID)?.remove();
  activeNote = null;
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

function openNote(note: NoteItem): void {
  activeNote = note;
  const sheet = sheetRoot();
  const card = document.createElement('div');
  card.className = 'mg-card';
  const title = document.createElement('h2');
  title.textContent = note.user.username || note.user.fullName;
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
        rememberMuted(note);
        hideMutedNotes();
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
    if (note.user.username) location.assign(`/${note.user.username}/`);
  });

  row.append(like, send, mute, profile);
  card.append(title, text, meta, reply, row, error);
  sheet.replaceChildren(card);
  reply.focus();
}

function usernameFromAlt(alt: string): string {
  const match = alt.trim().match(PROFILE_PIC_RE);
  if (!match) return '';
  return (match.slice(1).find(Boolean) || '').trim();
}

function avatarSize(img: HTMLImageElement): number {
  const wrap = img.parentElement;
  const style = wrap instanceof HTMLElement ? wrap.getAttribute('style') || '' : '';
  const styled = style.match(/height:\s*(\d+)px/i);
  if (styled) return Number(styled[1]);
  const box = img.getBoundingClientRect();
  return box.height || img.height || 0;
}

function isOwnNoteButton(button: HTMLElement): boolean {
  return YOUR_NOTE_RE.test(textOf(button));
}

function notesTrayList(): HTMLElement | null {
  const pagelet = document.querySelector('[data-pagelet="IGDInboxThreadListScrollableAreaPagelet"]');
  const scope = pagelet ?? document.querySelector('main, [role="main"]') ?? document.body;
  for (const ul of scope.querySelectorAll('ul')) {
    if (!(ul instanceof HTMLElement)) continue;
    const buttons = Array.from(ul.querySelectorAll('[role="button"]')).filter(
      (el): el is HTMLElement => el instanceof HTMLElement,
    );
    if (buttons.length === 0) continue;
    const hasOwn = buttons.some((button) => isOwnNoteButton(button));
    const hasNoteAvatar = buttons.some((button) => {
      const img = button.querySelector('img');
      return img instanceof HTMLImageElement && avatarSize(img) >= 70 && avatarSize(img) <= 80;
    });
    if (hasOwn || hasNoteAvatar) return ul;
  }
  return null;
}

function nativeNoteButtons(): HTMLElement[] {
  const list = notesTrayList();
  if (!list) return [];
  return Array.from(list.querySelectorAll('[role="button"]')).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && Boolean(el.querySelector('img')),
  );
}

function noteFromButton(button: HTMLElement): HTMLElement | null {
  return nativeNoteButtons().includes(button) ? button : null;
}

function noteBubbleText(button: HTMLElement): string {
  const leaves = Array.from(button.querySelectorAll('span, div'))
    .filter((el) => el instanceof HTMLElement && el.children.length === 0)
    .map((el) => textOf(el))
    .filter((text) => text && !YOUR_NOTE_RE.test(text));
  return leaves[0] ?? '';
}

function usernameFromButton(button: HTMLElement): string {
  const img = button.querySelector('img');
  return img instanceof HTMLImageElement ? usernameFromAlt(img.alt) : '';
}

function matchNote(button: HTMLElement): NoteItem | null {
  const username = usernameFromButton(button);
  if (username) {
    const byUser = notes.find((note) => note.user.username.toLowerCase() === username.toLowerCase());
    if (byUser) return byUser;
  }
  const bubble = noteBubbleText(button);
  if (bubble) {
    const byText = notes.find((note) => note.text === bubble && note.user.id !== currentUserId());
    if (byText) return byText;
  }
  return null;
}

function hideMutedNotes(): void {
  for (const button of nativeNoteButtons()) {
    const item = button.closest('li') ?? button;
    if (!(item instanceof HTMLElement)) continue;
    if (isOwnNoteButton(button)) {
      item.removeAttribute(MUTED_ATTR);
      continue;
    }
    const username = usernameFromButton(button);
    const note = matchNote(button);
    if (isMutedNote(note, username)) item.setAttribute(MUTED_ATTR, '1');
    else item.removeAttribute(MUTED_ATTR);
  }
}

function redispatchNativeClick(button: HTMLElement): void {
  skipNextNoteClick = true;
  button.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, view: window }),
  );
}

async function openNativeNote(button: HTMLElement): Promise<void> {
  await refreshNotes(false);
  const note = matchNote(button);
  if (note && note.user.id && note.id) {
    openNote(note);
    return;
  }
  redispatchNativeClick(button);
}

function noteButtonFromEvent(event: Event): HTMLElement | null {
  const target = event.target;
  if (!(target instanceof Element) || target.closest(`#${SHEET_ID}`)) return null;
  const button = target.closest('[role="button"]');
  if (!(button instanceof HTMLElement)) return null;
  return noteFromButton(button);
}

function onDocumentClick(event: MouseEvent): void {
  if (!options.enabled || !isInboxPath()) return;
  if (skipNextNoteClick) {
    skipNextNoteClick = false;
    return;
  }
  const button = noteButtonFromEvent(event);
  if (!button || isOwnNoteButton(button)) return;
  event.preventDefault();
  event.stopPropagation();
  void openNativeNote(button);
}

function onDocumentContextMenu(event: MouseEvent): void {
  if (!options.enabled || !isInboxPath()) return;
  const button = noteButtonFromEvent(event);
  if (!button || isOwnNoteButton(button)) return;
  event.preventDefault();
  void openNativeNote(button);
}

function bindClicks(): void {
  if (clickBound) return;
  clickBound = true;
  document.addEventListener('click', onDocumentClick, true);
  document.addEventListener('contextmenu', onDocumentContextMenu, true);
}

function unbindClicks(): void {
  if (!clickBound) return;
  clickBound = false;
  document.removeEventListener('click', onDocumentClick, true);
  document.removeEventListener('contextmenu', onDocumentContextMenu, true);
}

async function refreshFriendshipMute(userId: string, username: string): Promise<void> {
  try {
    const body = await fetchFriendship(userId);
    if (body.is_muting_notes === true) {
      mutedUsers.set(userId, { id: userId, username });
      saveMutedUsers();
    } else if (mutedUsers.has(userId)) {
      forgetMuted(userId);
    }
  } catch {
    // Keep the local mute set if the friendship lookup fails.
  }
}

async function refreshNotes(force = false): Promise<void> {
  if (!options.enabled) return;
  if (!force && Date.now() - notesLoadedAt < 30000 && notes.length > 0) {
    hideMutedNotes();
    return;
  }
  if (loading) {
    await loading;
    return;
  }
  loading = (async () => {
    try {
      notes = await fetchInboxNotes();
      notesLoadedAt = Date.now();
      void markNotesSeen();
      const username = profileUsername();
      if (username) {
        const listed = notes.find((note) => note.user.username.toLowerCase() === username.toLowerCase());
        const userId = listed?.user.id || profileUserIdFromPage();
        if (userId) {
          await refreshFriendshipMute(userId, username);
          if (!listed) {
            const remote = await fetchUserNote(userId);
            if (remote) notes = [...notes.filter((note) => note.user.id !== remote.user.id), remote];
          }
        }
      }
    } catch {
      // Native Notes stay usable even if MuteGram cannot refresh the tray data.
    } finally {
      loading = null;
      hideMutedNotes();
    }
  })();
  await loading;
}

function isOwnProfile(): boolean {
  return Boolean(
    document.querySelector('header a[href*="/accounts/edit"], header a[href="/accounts/edit/"]'),
  );
}

function renderProfileMute(): void {
  const username = profileUsername();
  if (!username) return;
  const listed = notes.find((note) => note.user.username.toLowerCase() === username.toLowerCase());
  const userId = listed?.user.id || profileUserIdFromPage();
  if (!userId || userId === currentUserId()) return;
  if (!mutedUsers.has(userId) && !isMutedUsername(username)) return;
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
        forgetMuted(userId);
        btn.remove();
        void refreshNotes(true);
      })
      .catch(() => {
        btn.disabled = false;
      });
  });
  header.append(btn);
}

function bindProfileNote(): void {
  const username = profileUsername();
  if (!username || isOwnProfile()) return;
  const header = document.querySelector('header');
  if (!header) return;
  const note = notes.find((item) => item.user.username.toLowerCase() === username.toLowerCase());
  if (!note || mutedUsers.has(note.user.id)) return;
  const candidates = Array.from(header.querySelectorAll('[role="button"], button'));
  for (const el of candidates) {
    if (!(el instanceof HTMLElement) || el.id === 'mutegram-notes-unmute') continue;
    if (el.getAttribute(BOUND_ATTR) === '1') continue;
    const text = textOf(el);
    if (!note.text || (text !== note.text && !text.includes(note.text))) continue;
    el.setAttribute(BOUND_ATTR, '1');
    el.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        openNote(note);
      },
      true,
    );
  }
}

function scan(): void {
  if (!options.enabled) {
    removeUi();
    return;
  }
  ensureStyle();
  bindClicks();
  if (isInboxPath() || profileUsername()) {
    void refreshNotes(false);
    hideMutedNotes();
    renderProfileMute();
    bindProfileNote();
  } else {
    document.getElementById('mutegram-notes-unmute')?.remove();
    if (!activeNote) closeSheet();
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
    unbindClicks();
    removeUi();
    return;
  }
  loadMutedUsers();
  scan();
  if (!observer) {
    observer = new MutationObserver((records) => {
      const ours = records.every((record) => {
        const node = record.target;
        return node instanceof Element && Boolean(node.closest(`#${SHEET_ID}, #mutegram-notes-unmute`));
      });
      if (!ours) scheduleScan();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
}
