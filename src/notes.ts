/**
 * Instagram web already shows Notes, including like and reply.
 * MuteGram adds mute/unmute notes and opening the author profile from a note.
 */

import { t } from './i18n';
import {
  currentUserId,
  fetchFriendship,
  fetchInboxNotes,
  fetchUserIdByUsername,
  fetchUserNote,
  profileUserIdFromPage,
  setNotesMuted,
  type NoteItem,
} from './notesApi';

const STYLE_ID = 'mutegram-notes-style';
const MENU_ID = 'mutegram-notes-mute-menu';
const CONFIRM_ID = 'mutegram-notes-mute-confirm';
const PROFILE_BTN_ID = 'mutegram-notes-profile-mute';
const INJECT_ATTR = 'data-mutegram-notes-mute-row';
const PROFILE_ATTR = 'data-mutegram-notes-profile';
const MUTED_ATTR = 'data-mutegram-muted-note';
const MUTED_STORE_KEY = 'mutegram.mutedNoteUsers';
const HOLD_MS = 500;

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

const FOLLOWING_RE =
  /^(following|seguindo|siguiendo|abonné\(e\)|suivi\(e\)|abonnements|segui già|following)$/i;

const MUTE_LABEL_RE = /^(mute|silenciar|masquer|silenzia|mute accounts)$/i;
const POSTS_LABEL_RE = /^(posts|publicações|publicaciones|publications|post)$/i;
const STORIES_LABEL_RE = /^(stories|story|histórias|historias|histoires|storie)$/i;
const UNFOLLOW_RE = /unfollow|deixar de seguir|dejar de seguir|ne plus suivre|non seguire più/i;

type NotesOptions = { enabled: boolean };
type MutedUser = { id: string; username: string };
type MuteTarget = { id: string; username: string };

let options: NotesOptions = { enabled: false };
let observer: MutationObserver | null = null;
let scheduled = false;
let notes: NoteItem[] = [];
let notesLoadedAt = 0;
let loading: Promise<void> | null = null;
let mutedUsers = new Map<string, MutedUser>();
let checkedMute = new Set<string>();
let eventsBound = false;
let holdTimer = 0;
let holdButton: HTMLElement | null = null;
let suppressClick = false;
let lastNoteButton: HTMLElement | null = null;
let pendingTarget: MuteTarget | null = null;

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

function rememberMuted(target: MuteTarget): void {
  mutedUsers.set(target.id, { id: target.id, username: target.username });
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

function isMutedTarget(target: MuteTarget | null, username = ''): boolean {
  if (target && mutedUsers.has(target.id)) return true;
  return isMutedUsername(username || target?.username || '');
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
[${MUTED_ATTR}] { display: none !important; }
#${MENU_ID}, #${CONFIRM_ID} {
  position: fixed;
  z-index: 2147483000;
  background: Canvas;
  color: CanvasText;
  border-radius: 12px;
  box-shadow: 0 8px 30px rgba(0,0,0,.25);
  min-width: 180px;
  padding: 6px;
}
#${CONFIRM_ID} {
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(360px, calc(100vw - 32px));
  padding: 18px 16px 16px;
}
#${CONFIRM_ID} h2 { margin: 0 0 8px; font-size: 16px; }
#${CONFIRM_ID} p { margin: 0 0 14px; font-size: 13px; opacity: .8; }
#${MENU_ID} button, #${CONFIRM_ID} button, #${PROFILE_BTN_ID} {
  border: 0;
  border-radius: 8px;
  padding: 8px 12px;
  font: inherit;
  cursor: pointer;
  background: rgba(128,128,128,.16);
  color: inherit;
}
#${MENU_ID} button { display: block; width: 100%; text-align: left; background: transparent; }
#${MENU_ID} button:hover { background: rgba(128,128,128,.16); }
[${PROFILE_ATTR}] { cursor: pointer; }
#${CONFIRM_ID} .mg-row { display: flex; gap: 8px; justify-content: flex-end; }
#${CONFIRM_ID} button.primary { background: #ed4956; color: #fff; }
#${CONFIRM_ID} .mg-error { color: #ed4956; font-size: 12px; margin: 0 0 10px; }
#${PROFILE_BTN_ID} { margin-left: 8px; }
[${INJECT_ATTR}] {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 12px 16px;
  box-sizing: border-box;
  font: inherit;
  cursor: pointer;
}
[${INJECT_ATTR}] input { width: 40px; height: 22px; }
`;
  (document.head ?? document.documentElement).appendChild(style);
}

function closeMenus(): void {
  document.getElementById(MENU_ID)?.remove();
  document.getElementById(CONFIRM_ID)?.remove();
  pendingTarget = null;
}

function removeUi(): void {
  closeMenus();
  document.getElementById(STYLE_ID)?.remove();
  document.getElementById(PROFILE_BTN_ID)?.remove();
  for (const el of document.querySelectorAll(`[${MUTED_ATTR}], [${INJECT_ATTR}], [${PROFILE_ATTR}]`)) {
    if (el.hasAttribute(INJECT_ATTR)) el.remove();
    else if (el instanceof HTMLAnchorElement && el.getAttribute(PROFILE_ATTR) && !el.querySelector('img')) {
      el.remove();
    } else {
      el.removeAttribute(MUTED_ATTR);
      el.removeAttribute(PROFILE_ATTR);
    }
  }
}

function openUserProfile(username: string): void {
  const clean = username.replace(/^@/, '').trim();
  if (!clean) return;
  location.assign(`/${clean}/`);
}

async function usernameForButton(button: HTMLElement): Promise<string> {
  const fromAlt = usernameFromButton(button);
  if (fromAlt) return fromAlt;
  const listed = matchNote(button)?.user.username;
  if (listed) return listed;
  await refreshNotes(false);
  return matchNote(button)?.user.username || usernameFromButton(button);
}

function clickedTrayProfile(button: HTMLElement, event: MouseEvent): boolean {
  const target = event.target;
  if (!(target instanceof Element) || !button.contains(target)) return false;
  const img = button.querySelector('img');
  if (!(img instanceof HTMLImageElement)) return false;
  if (target === img || img.contains(target)) return true;
  const avatarLink = img.closest('[role="link"]');
  if (avatarLink instanceof HTMLElement && avatarLink.contains(target)) return true;
  const avatarBox = (avatarLink instanceof HTMLElement ? avatarLink : img).getBoundingClientRect();
  return event.clientY >= avatarBox.top - 2;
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

function noteButtonFromEvent(event: Event): HTMLElement | null {
  const target = event.target;
  if (!(target instanceof Element)) return null;
  if (target.closest(`#${MENU_ID}, #${CONFIRM_ID}, #${PROFILE_BTN_ID}`)) return null;
  const button = target.closest('[role="button"]');
  if (!(button instanceof HTMLElement)) return null;
  return nativeNoteButtons().includes(button) ? button : null;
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
    const muted = (note && mutedUsers.has(note.user.id)) || isMutedUsername(username);
    if (muted) item.setAttribute(MUTED_ATTR, '1');
    else item.removeAttribute(MUTED_ATTR);
  }
}

function hideMutedProfileNote(): void {
  const username = profileUsername();
  if (!username || !isMutedUsername(username)) return;
  const header = document.querySelector('header');
  if (!header) return;
  const note = notes.find((item) => item.user.username.toLowerCase() === username.toLowerCase());
  if (!note?.text) return;
  for (const el of header.querySelectorAll('[role="button"], button, span')) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.id === PROFILE_BTN_ID) continue;
    const text = textOf(el);
    if (text === note.text) {
      const hide = el.closest('[role="button"]') ?? el;
      if (hide instanceof HTMLElement) hide.setAttribute(MUTED_ATTR, '1');
    }
  }
}

async function resolveTarget(button: HTMLElement): Promise<MuteTarget | null> {
  await refreshNotes(false);
  const note = matchNote(button);
  if (note?.user.id) return { id: note.user.id, username: note.user.username || usernameFromButton(button) };
  const username = usernameFromButton(button);
  if (!username) return null;
  const id = await fetchUserIdByUsername(username);
  return id ? { id, username } : null;
}

async function resolveProfileTarget(): Promise<MuteTarget | null> {
  const username = profileUsername();
  if (!username) return null;
  const listed = notes.find((note) => note.user.username.toLowerCase() === username.toLowerCase());
  const id = listed?.user.id || profileUserIdFromPage() || (await fetchUserIdByUsername(username));
  if (!id || id === currentUserId()) return null;
  return { id, username };
}

function openMuteMenu(target: MuteTarget, x: number, y: number): void {
  closeMenus();
  pendingTarget = target;
  const menu = document.createElement('div');
  menu.id = MENU_ID;
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - 200))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - 80))}px`;
  if (target.username) {
    const profile = document.createElement('button');
    profile.type = 'button';
    profile.textContent = t('notesViewProfile');
    profile.addEventListener('click', () => {
      closeMenus();
      openUserProfile(target.username);
    });
    menu.append(profile);
  }
  const mute = document.createElement('button');
  mute.type = 'button';
  mute.textContent = isMutedTarget(target) ? t('notesUnmute') : t('notesMute');
  mute.addEventListener('click', () => {
    if (isMutedTarget(target)) void applyMute(target, false);
    else openConfirm(target);
  });
  menu.append(mute);
  document.body.append(menu);
}

function openConfirm(target: MuteTarget): void {
  closeMenus();
  pendingTarget = target;
  const sheet = document.createElement('div');
  sheet.id = CONFIRM_ID;
  const title = document.createElement('h2');
  title.textContent = target.username ? `${t('notesMute')} · ${target.username}` : t('notesMuteConfirm');
  const body = document.createElement('p');
  body.textContent = t('notesMuteConfirmBody');
  const error = document.createElement('div');
  error.className = 'mg-error';
  const row = document.createElement('div');
  row.className = 'mg-row';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = t('notesCancel');
  cancel.addEventListener('click', () => closeMenus());
  const confirm = document.createElement('button');
  confirm.type = 'button';
  confirm.className = 'primary';
  confirm.textContent = t('notesMute');
  confirm.addEventListener('click', () => {
    confirm.disabled = true;
    void applyMute(target, true).catch((err: unknown) => {
      error.textContent = err instanceof Error ? err.message : t('notesError');
      confirm.disabled = false;
    });
  });
  row.append(cancel, confirm);
  sheet.append(title, body, error, row);
  document.body.append(sheet);
}

async function applyMute(target: MuteTarget, muted: boolean): Promise<void> {
  await setNotesMuted(target.id, muted);
  if (muted) rememberMuted(target);
  else forgetMuted(target.id);
  closeMenus();
  hideMutedNotes();
  hideMutedProfileNote();
  renderProfileMuteButton();
  injectProfileMuteControls();
}

async function muteFromButton(button: HTMLElement, x: number, y: number): Promise<void> {
  const target = await resolveTarget(button);
  if (!target) return;
  openMuteMenu(target, x, y);
}

function clearHold(): void {
  if (holdTimer) window.clearTimeout(holdTimer);
  holdTimer = 0;
  holdButton = null;
}

function onPointerDown(event: PointerEvent): void {
  if (!options.enabled || !isInboxPath() || event.button !== 0) return;
  const button = noteButtonFromEvent(event);
  if (!button || isOwnNoteButton(button)) return;
  lastNoteButton = button;
  holdButton = button;
  holdTimer = window.setTimeout(() => {
    suppressClick = true;
    const held = holdButton;
    clearHold();
    if (!held) return;
    const box = held.getBoundingClientRect();
    void muteFromButton(held, box.left, box.bottom + 6);
  }, HOLD_MS);
}

function onPointerUp(): void {
  clearHold();
}

function onClick(event: MouseEvent): void {
  if (!options.enabled) return;
  if (suppressClick) {
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  const target = event.target;
  if (target instanceof Element && target.closest(`#${MENU_ID}, #${CONFIRM_ID}`)) return;
  if (document.getElementById(MENU_ID) || document.getElementById(CONFIRM_ID)) closeMenus();
  const button = noteButtonFromEvent(event);
  if (button && !isOwnNoteButton(button)) lastNoteButton = button;
  if (button && !isOwnNoteButton(button) && clickedTrayProfile(button, event)) {
    const known = usernameFromButton(button) || matchNote(button)?.user.username || '';
    event.preventDefault();
    event.stopPropagation();
    if (known) openUserProfile(known);
    else {
      void usernameForButton(button).then((username) => {
        if (username) openUserProfile(username);
      });
    }
  }
}

function onContextMenu(event: MouseEvent): void {
  if (!options.enabled || !isInboxPath()) return;
  const button = noteButtonFromEvent(event);
  if (!button || isOwnNoteButton(button)) return;
  event.preventDefault();
  lastNoteButton = button;
  void muteFromButton(button, event.clientX, event.clientY);
}

function bindEvents(): void {
  if (eventsBound) return;
  eventsBound = true;
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('pointerup', onPointerUp, true);
  document.addEventListener('pointercancel', onPointerUp, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('contextmenu', onContextMenu, true);
}

function unbindEvents(): void {
  if (!eventsBound) return;
  eventsBound = false;
  document.removeEventListener('pointerdown', onPointerDown, true);
  document.removeEventListener('pointerup', onPointerUp, true);
  document.removeEventListener('pointercancel', onPointerUp, true);
  document.removeEventListener('click', onClick, true);
  document.removeEventListener('contextmenu', onContextMenu, true);
}

async function refreshFriendshipMute(userId: string, username: string): Promise<void> {
  if (!userId || userId === currentUserId()) return;
  try {
    const body = await fetchFriendship(userId);
    if (body.is_muting_notes === true) rememberMuted({ id: userId, username });
    else if (mutedUsers.has(userId)) forgetMuted(userId);
  } catch {
    // Keep the local mute set if the friendship lookup fails.
  }
}

async function syncTrayMuteState(): Promise<void> {
  const pending = notes.filter(
    (note) => note.user.id && note.user.id !== currentUserId() && !checkedMute.has(note.user.id),
  );
  const queue = [...pending];
  const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
    while (queue.length > 0) {
      const note = queue.shift();
      if (!note) return;
      checkedMute.add(note.user.id);
      await refreshFriendshipMute(note.user.id, note.user.username);
    }
  });
  await Promise.all(workers);
  hideMutedNotes();
}

async function refreshNotes(force = false): Promise<void> {
  if (!options.enabled) return;
  if (!force && Date.now() - notesLoadedAt < 30000 && notes.length > 0) {
    hideMutedNotes();
    hideMutedProfileNote();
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
      const username = profileUsername();
      if (username) {
        const listed = notes.find((note) => note.user.username.toLowerCase() === username.toLowerCase());
        const userId = listed?.user.id || profileUserIdFromPage() || (await fetchUserIdByUsername(username));
        if (userId) {
          await refreshFriendshipMute(userId, username);
          if (!listed) {
            const remote = await fetchUserNote(userId);
            if (remote) notes = [...notes.filter((note) => note.user.id !== remote.user.id), remote];
          }
        }
      }
      if (isInboxPath()) void syncTrayMuteState();
    } catch {
      // Native Notes stay usable even if MuteGram cannot refresh mute state.
    } finally {
      loading = null;
      hideMutedNotes();
      hideMutedProfileNote();
    }
  })();
  await loading;
}

function isOwnProfile(): boolean {
  return Boolean(
    document.querySelector('header a[href*="/accounts/edit"], header a[href="/accounts/edit/"]'),
  );
}

function profileActionHost(): HTMLElement | null {
  const header = document.querySelector('header');
  if (!(header instanceof HTMLElement)) return null;
  const buttons = Array.from(header.querySelectorAll('button, [role="button"]'));
  for (const el of buttons) {
    if (!(el instanceof HTMLElement) || el.id === PROFILE_BTN_ID) continue;
    const label = textOf(el);
    if (
      FOLLOWING_RE.test(label) ||
      /^(follow|seguir|suivre|segui)$/i.test(label) ||
      /^(message|mensagem|mensaje|messaggio)$/i.test(label)
    ) {
      return el.parentElement instanceof HTMLElement ? el.parentElement : header;
    }
  }
  return header;
}

function renderProfileMuteButton(): void {
  const username = profileUsername();
  if (!username || isOwnProfile()) {
    document.getElementById(PROFILE_BTN_ID)?.remove();
    return;
  }
  const existing = document.getElementById(PROFILE_BTN_ID);
  const muted = isMutedUsername(username);
  const label = muted ? t('notesUnmute') : t('notesMute');
  if (existing) {
    existing.textContent = label;
    return;
  }
  const host = profileActionHost();
  if (!host) return;
  const btn = document.createElement('button');
  btn.id = PROFILE_BTN_ID;
  btn.type = 'button';
  btn.textContent = label;
  btn.addEventListener('click', () => {
    btn.disabled = true;
    void resolveProfileTarget()
      .then(async (target) => {
        if (!target) throw new Error(t('notesError'));
        if (isMutedTarget(target, username)) await applyMute(target, false);
        else openConfirm(target);
      })
      .catch(() => {
        btn.disabled = false;
      })
      .finally(() => {
        btn.disabled = false;
      });
  });
  host.append(btn);
}

function dialogLooksLikeMuteSheet(dialog: HTMLElement): boolean {
  const text = textOf(dialog);
  const hasMute = MUTE_LABEL_RE.test(text) || /mute|silenciar|masquer|silenzia/i.test(text);
  const hasPosts = POSTS_LABEL_RE.test(text) || /\b(posts|publicações|publicaciones|publications)\b/i.test(text);
  const hasStories = STORIES_LABEL_RE.test(text) || /\b(stories|story|histórias|historias|histoires|storie)\b/i.test(text);
  return hasMute && (hasPosts || hasStories);
}

function dialogLooksLikeFollowingMenu(dialog: HTMLElement): boolean {
  return UNFOLLOW_RE.test(textOf(dialog));
}

function injectToggleRow(host: HTMLElement, target: MuteTarget): void {
  if (host.querySelector(`[${INJECT_ATTR}]`)) {
    const input = host.querySelector(`[${INJECT_ATTR}] input`);
    if (input instanceof HTMLInputElement) input.checked = isMutedTarget(target);
    return;
  }
  const row = document.createElement('label');
  row.setAttribute(INJECT_ATTR, '1');
  const name = document.createElement('span');
  name.textContent = t('notesNotesLabel');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = isMutedTarget(target);
  input.addEventListener('change', () => {
    input.disabled = true;
    void applyMute(target, input.checked)
      .catch(() => {
        input.checked = !input.checked;
      })
      .finally(() => {
        input.disabled = false;
      });
  });
  row.append(name, input);
  host.append(row);
}

function injectMuteActionRow(host: HTMLElement, target: MuteTarget): void {
  if (host.querySelector(`[${INJECT_ATTR}]`)) return;
  const row = document.createElement('button');
  row.type = 'button';
  row.setAttribute(INJECT_ATTR, '1');
  row.textContent = isMutedTarget(target) ? t('notesUnmute') : t('notesMute');
  row.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (isMutedTarget(target)) void applyMute(target, false);
    else openConfirm(target);
  });
  host.append(row);
}

function bindProfileOpen(el: HTMLElement, username: string): void {
  if (!username || el.getAttribute(PROFILE_ATTR) === username) return;
  el.setAttribute(PROFILE_ATTR, username);
  el.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      openUserProfile(username);
    },
    true,
  );
}

function injectNoteDialogProfile(dialog: HTMLElement, username: string): void {
  if (!username) return;
  for (const img of dialog.querySelectorAll('img')) {
    if (!(img instanceof HTMLImageElement)) continue;
    const altUser = usernameFromAlt(img.alt);
    if (altUser && altUser.toLowerCase() !== username.toLowerCase()) continue;
    if (!altUser && img.getBoundingClientRect().height < 24) continue;
    const host = img.closest('a, [role="link"], [role="button"]');
    bindProfileOpen(host instanceof HTMLElement ? host : img, username);
  }
  for (const el of dialog.querySelectorAll('a, [role="link"], span, h1, h2')) {
    if (!(el instanceof HTMLElement) || el.children.length > 0) continue;
    const text = textOf(el).replace(/^@/, '');
    if (text.toLowerCase() !== username.toLowerCase()) continue;
    bindProfileOpen(el, username);
  }
  if (dialog.querySelector(`a[href="/${username}/"], a[href="/${username}"]`)) return;
  if (dialog.querySelector(`[${PROFILE_ATTR}="${username}"]`)) return;
  const link = document.createElement('a');
  link.href = `/${username}/`;
  link.setAttribute(PROFILE_ATTR, username);
  link.textContent = username;
  link.style.cssText = 'display:inline-block;margin:8px 16px 0;font:inherit;';
  dialog.append(link);
}

function injectNoteDialogMute(): void {
  if (!lastNoteButton || !isInboxPath()) return;
  const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
  for (const dialog of dialogs) {
    if (!(dialog instanceof HTMLElement)) continue;
    if (dialog.id === CONFIRM_ID) continue;
    const text = textOf(dialog);
    if (!text) continue;
    const looksLikeNote =
      Boolean(dialog.querySelector('input, textarea')) ||
      /reply|responder|répondre|rispondi|like|curtir|me gusta|j’aime|mi piace/i.test(text);
    if (!looksLikeNote) continue;
    void resolveTarget(lastNoteButton).then((target) => {
      if (!target) return;
      injectNoteDialogProfile(dialog, target.username);
      if (!dialog.querySelector(`[${INJECT_ATTR}]`)) injectMuteActionRow(dialog, target);
    });
  }
}

function injectProfileMuteControls(): void {
  const username = profileUsername();
  if (!username || isOwnProfile()) return;
  void resolveProfileTarget().then((target) => {
    if (!target) return;
    for (const dialog of document.querySelectorAll('[role="dialog"], [role="menu"]')) {
      if (!(dialog instanceof HTMLElement)) continue;
      if (dialogLooksLikeMuteSheet(dialog)) injectToggleRow(dialog, target);
      else if (dialogLooksLikeFollowingMenu(dialog)) injectMuteActionRow(dialog, target);
    }
  });
}

function scan(): void {
  if (!options.enabled) {
    removeUi();
    return;
  }
  ensureStyle();
  bindEvents();
  if (isInboxPath() || profileUsername()) {
    void refreshNotes(false);
    hideMutedNotes();
    hideMutedProfileNote();
    renderProfileMuteButton();
    injectProfileMuteControls();
    injectNoteDialogMute();
  } else {
    document.getElementById(PROFILE_BTN_ID)?.remove();
    lastNoteButton = null;
    closeMenus();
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
    unbindEvents();
    removeUi();
    return;
  }
  loadMutedUsers();
  scan();
  if (!observer) {
    observer = new MutationObserver((records) => {
      const ours = records.every((record) => {
        const node = record.target;
        return (
          node instanceof Element &&
          Boolean(
            node.closest(
              `#${MENU_ID}, #${CONFIRM_ID}, #${PROFILE_BTN_ID}, [${INJECT_ATTR}], [${PROFILE_ATTR}]`,
            ),
          )
        );
      });
      if (!ours) scheduleScan();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
}
