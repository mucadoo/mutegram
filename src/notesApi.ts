/**
 * Instagram Notes over the signed-in web session.
 * Reads and writes use the page cookies; no extra credentials are stored.
 */

export type NoteAudience = 0 | 1;

export interface NoteUser {
  id: string;
  username: string;
  fullName: string;
  profilePicUrl: string;
}

export interface NoteItem {
  id: string;
  text: string;
  audience: NoteAudience;
  createdAt: number;
  expiresAt: number;
  user: NoteUser;
  musicTitle: string;
  liked: boolean;
}

const WEB_APP_ID = '936619743392459';

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function num(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function readCookie(name: string): string {
  const prefix = `${name}=`;
  const part = document.cookie.split('; ').find((item) => item.startsWith(prefix));
  return part ? decodeURIComponent(part.slice(prefix.length)) : '';
}

function pageSource(): string {
  const scripts = Array.from(document.scripts)
    .map((script) => script.textContent || '')
    .join('\n');
  return `${document.documentElement?.innerHTML ?? ''}\n${scripts}`;
}

function pickToken(patterns: RegExp[]): string {
  const source = pageSource();
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match?.[1]) return match[1];
  }
  return '';
}

function csrfToken(): string {
  return readCookie('csrftoken') || pickToken([/"csrf_token":"([^"]+)"/]);
}

function viewerId(): string {
  return (
    readCookie('ds_user_id') ||
    pickToken([/"viewerId":"(\d+)"/, /"actorID":"(\d+)"/, /"user_id":"(\d+)"/])
  );
}

function lsdToken(): string {
  return pickToken([/"LSD",\[\],\{"token":"([^"]+)"\}/, /"lsd":"([^"]+)"/]);
}

function dtsgToken(): string {
  return pickToken([
    /"DTSGInitialData",\[\],\{"token":"([^"]+)"\}/,
    /"fb_dtsg":"([^"]+)"/,
    /(NAf[a-zA-Z0-9:_-]{20,})/,
  ]);
}

function jazoest(dtsg: string): string {
  if (!dtsg) return '';
  let total = 0;
  for (const char of dtsg) total += char.charCodeAt(0);
  return `2${total}`;
}

async function readJson(response: Response): Promise<Json> {
  const text = (await response.text()).replace(/^for \(;;\);?/, '').trim();
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return asRecord(parsed) ?? {};
  } catch {
    return { message: text.slice(0, 180) };
  }
}

function requestOk(response: Response, body: Json): boolean {
  if (!response.ok) return false;
  const status = str(body.status).toLowerCase();
  if (status && status !== 'ok') return false;
  if (body.errors) return false;
  return true;
}

async function apiPost(path: string, fields: Record<string, string>): Promise<Json> {
  const body = new URLSearchParams(fields);
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'include',
    headers: {
      Accept: '*/*',
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-CSRFToken': csrfToken(),
      'X-IG-App-ID': WEB_APP_ID,
      'X-Requested-With': 'XMLHttpRequest',
      'X-ASBD-ID': '359341',
    },
    body,
  });
  const json = await readJson(response);
  if (!requestOk(response, json)) {
    throw new Error(str(json.message) || str(json.error_type) || `Notes request failed (${response.status})`);
  }
  return json;
}

async function apiGet(path: string): Promise<Json> {
  const response = await fetch(path, {
    method: 'GET',
    credentials: 'include',
    headers: {
      Accept: '*/*',
      'X-CSRFToken': csrfToken(),
      'X-IG-App-ID': WEB_APP_ID,
      'X-Requested-With': 'XMLHttpRequest',
      'X-ASBD-ID': '359341',
    },
  });
  const json = await readJson(response);
  if (!requestOk(response, json)) {
    throw new Error(str(json.message) || `Notes request failed (${response.status})`);
  }
  return json;
}

async function graphqlPost(
  friendlyName: string,
  docId: string,
  variables: Json,
  extraHeaders: Record<string, string> = {},
): Promise<Json> {
  const dtsg = dtsgToken();
  const lsd = lsdToken();
  const body = new URLSearchParams({
    client_doc_id: docId,
    doc_id: docId,
    method: 'post',
    pretty: 'false',
    format: 'json',
    server_timestamps: 'true',
    fb_api_caller_class: 'RelayModern',
    fb_api_req_friendly_name: friendlyName,
    variables: JSON.stringify(variables),
    enable_canonical_naming: 'true',
    enable_canonical_variable_overrides: 'true',
    enable_canonical_naming_ambiguous_type_prefixing: 'true',
    locale: navigator.language || 'en_US',
  });
  if (dtsg) body.set('fb_dtsg', dtsg);
  if (lsd) body.set('lsd', lsd);
  const jaz = jazoest(dtsg);
  if (jaz) body.set('jazoest', jaz);

  const response = await fetch('/api/graphql', {
    method: 'POST',
    credentials: 'include',
    headers: {
      Accept: '*/*',
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-CSRFToken': csrfToken(),
      'X-IG-App-ID': WEB_APP_ID,
      'X-FB-Friendly-Name': friendlyName,
      'X-FB-LSD': lsd,
      ...extraHeaders,
    },
    body,
  });
  const json = await readJson(response);
  if (!response.ok || json.errors) {
    throw new Error(str(json.message) || `Notes GraphQL failed (${response.status})`);
  }
  return json;
}

function userFrom(raw: Json | null, fallbackId = ''): NoteUser {
  const author = raw ?? {};
  return {
    id: str(author.pk) || str(author.id) || str(author.author_id) || fallbackId,
    username: str(author.username),
    fullName: str(author.full_name),
    profilePicUrl: str(author.profile_pic_url),
  };
}

function musicTitleFrom(raw: Json): string {
  const responseInfo = asRecord(raw.note_response_info);
  const music = asRecord(responseInfo?.music_note_response_info) ?? asRecord(raw.music_info);
  const asset = asRecord(music?.music_info) ?? music;
  const assetInfo = asRecord(asset?.music_asset_info) ?? asset;
  const title = str(assetInfo?.title);
  const artist = str(assetInfo?.display_artist);
  if (title && artist) return `${title} · ${artist}`;
  return title || artist;
}

function noteFromDict(raw: Json, trayId = ''): NoteItem | null {
  const author = asRecord(raw.author) ?? asRecord(raw.user);
  const user = userFrom(author, str(raw.author_id) || str(raw.user_id));
  const id = str(raw.note_id) || str(raw.id) || trayId;
  if (!id || !user.id) return null;
  const createdAt = num(raw.created_at) || num(raw['1lcreated_at']);
  const expiresAt = num(raw.expires_at) || num(raw['1lexpires_at']) || (createdAt ? createdAt + 86400 : 0);
  return {
    id,
    text: str(raw.text),
    audience: num(raw.audience) === 1 ? 1 : 0,
    createdAt,
    expiresAt,
    user,
    musicTitle: musicTitleFrom(raw),
    liked: Boolean(raw.has_liked || raw.liked || raw.is_liked),
  };
}

function notesFromRest(body: Json): NoteItem[] {
  const nested = asRecord(body.notes_response);
  const items = [...asArray(body.items), ...asArray(nested?.items), ...asArray(body.notes)];
  const notes: NoteItem[] = [];
  for (const item of items) {
    const record = asRecord(item);
    if (!record) continue;
    const note = noteFromDict(record);
    if (note) notes.push(note);
  }
  return notes;
}

function pogUser(item: Json, userId: string): Json | null {
  const pog = asRecord(item.pog_info);
  for (const entry of asArray(pog?.pog_users)) {
    const user = asRecord(entry);
    if (!user) continue;
    if (str(user.id) === userId || str(user.pk) === userId) return user;
  }
  return asRecord(asArray(pog?.pog_users)[0]);
}

function notesFromTray(body: Json): NoteItem[] {
  const data = asRecord(body.data) ?? body;
  let items: unknown[] = [];
  for (const payload of Object.values(data)) {
    const record = asRecord(payload);
    if (record && Array.isArray(record.inbox_tray_items)) {
      items = record.inbox_tray_items;
      break;
    }
  }
  if (items.length === 0) items = asArray(body.inbox_tray_items);

  const notes: NoteItem[] = [];
  for (const entry of items) {
    const item = asRecord(entry);
    if (!item) continue;
    const noteDict = asRecord(item.note_dict);
    if (!noteDict) continue;
    const authorId = str(noteDict.author_id);
    if (!asRecord(noteDict.author)) {
      const user = pogUser(item, authorId);
      if (user) noteDict.author = user;
    }
    const note = noteFromDict(noteDict, str(item.inbox_tray_item_id) || str(item.id));
    if (note) notes.push(note);
  }
  return notes;
}

export function currentUserId(): string {
  return viewerId();
}

export async function fetchInboxNotes(): Promise<NoteItem[]> {
  try {
    const rest = await apiPost('/api/v1/notes/get_notes/', {});
    const notes = notesFromRest(rest);
    if (notes.length > 0) return notes;
  } catch {
    // Fall through to the inbox-tray GraphQL query used by Instagram web.
  }

  const tray = await graphqlPost('InboxTrayRequest', '26838444193647008103482058049', {
    should_fetch_friend_map_user: true,
    should_fetch_friend_map_entrypoint: false,
    should_fetch_comment_info: false,
    request: {
      include_quicksnap_pog: false,
      include_friend_map_pog: false,
      inbox_tray_item_ids_on_client: [],
    },
    is_saved_media_on_map_enabled: false,
    is_location_likes_v2_enabled: true,
  });
  return notesFromTray(tray);
}

export async function fetchUserNote(userId: string): Promise<NoteItem | null> {
  try {
    const body = await apiGet(`/api/v1/notes/get_user_notes/?user_id=${encodeURIComponent(userId)}`);
    return notesFromRest(body)[0] ?? null;
  } catch {
    const notes = await fetchInboxNotes();
    return notes.find((note) => note.user.id === userId) ?? null;
  }
}

async function createNoteGraphql(text: string, audience: NoteAudience): Promise<NoteItem | null> {
  const polaris = await graphqlPost(
    'usePolarisCreateInboxTrayItemSubmitMutation',
    '25155183657506484',
    {
      input: {
        actor_id: viewerId(),
        client_mutation_id: '1',
        additional_params: { note_create_params: { note_style: 0, text } },
        audience,
        inbox_tray_item_type: 'note',
      },
    },
    { 'X-Root-Field-Name': 'xdt_create_inbox_tray_item' },
  ).catch(() => null);

  const fromPolaris = polaris ? noteFromCreate(polaris) : null;
  if (fromPolaris) return fromPolaris;

  const created = await graphqlPost(
    'CreateInboxTrayItemRequest',
    '3510400299951610199199089856',
    {
      should_fetch_content_note_stack_video_info: false,
      request: {
        inbox_tray_item_type: 'note',
        audience,
        additional_params: { note_create_params: { text, note_style: 0 } },
      },
    },
    { 'X-Root-Field-Name': 'xdt_create_inbox_tray_item' },
  );
  return noteFromCreate(created);
}

function noteFromCreate(body: Json): NoteItem | null {
  const data = asRecord(body.data) ?? body;
  for (const payload of Object.values(data)) {
    const record = asRecord(payload);
    const item = asRecord(record?.inbox_tray_item);
    const noteDict = asRecord(item?.note_dict) ?? asRecord(record?.note_dict);
    if (!noteDict) continue;
    const note = noteFromDict(noteDict, str(item?.inbox_tray_item_id));
    if (note) return note;
  }
  return notesFromRest(body)[0] ?? null;
}

export async function createNote(text: string, audience: NoteAudience): Promise<void> {
  try {
    const created = await apiPost('/api/v1/notes/create_note/', {
      text,
      audience: String(audience),
    });
    if (notesFromRest(created).length > 0 || str(created.status).toLowerCase() === 'ok') return;
  } catch {
    // Fall through to the web GraphQL create mutations.
  }
  const created = await createNoteGraphql(text, audience);
  if (!created) throw new Error('Could not share note');
}

export async function deleteNote(noteId: string): Promise<void> {
  await apiPost('/api/v1/notes/delete_note/', { id: noteId });
}

export async function likeNote(noteId: string, liked: boolean): Promise<void> {
  const paths = liked
    ? ['/api/v1/notes/unlike_note/', `/api/v1/notes/${encodeURIComponent(noteId)}/unlike/`]
    : ['/api/v1/notes/like_note/', `/api/v1/notes/${encodeURIComponent(noteId)}/like/`];
  let lastError: unknown;
  for (const path of paths) {
    try {
      await apiPost(path, { note_id: noteId, id: noteId });
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Could not like note');
}

export async function replyToNote(userId: string, noteId: string, text: string): Promise<void> {
  const base = {
    action: 'send_item',
    recipient_users: JSON.stringify([[userId]]),
    text,
    client_context: `${Date.now()}`,
  };
  try {
    await apiPost('/api/v1/direct_v2/threads/broadcast/text/', {
      ...base,
      note_id: noteId,
      replied_to_item_id: noteId,
      replied_to_action_source: 'note',
      send_attribution: 'note',
    });
  } catch {
    await apiPost('/api/v1/direct_v2/threads/broadcast/text/', base);
  }
}

export async function setNotesMuted(userId: string, muted: boolean): Promise<void> {
  const path = muted
    ? '/api/v1/friendships/mute_posts_or_story_from_follow/'
    : '/api/v1/friendships/unmute_posts_or_story_from_follow/';
  try {
    await apiPost(path, {
      target_notes_author_id: userId,
      container_module: 'media_mute_sheet',
    });
  } catch {
    await apiPost(path, {
      target_note_author_id: userId,
      container_module: 'notes_mute_sheet',
    });
  }
}

export async function fetchFriendship(userId: string): Promise<Json> {
  return apiGet(`/api/v1/friendships/show/${encodeURIComponent(userId)}/`);
}

export async function markNotesSeen(): Promise<void> {
  try {
    await apiPost('/api/v1/notes/update_notes_last_seen_timestamp/', {});
  } catch {
    // Seen-state is optional; the tray still works without it.
  }
}

export function profileUserIdFromPage(): string {
  return pickToken([
    /"profilePage_(\d+)"/,
    /"profile_id":"(\d+)"/,
    /"user_id":"(\d+)"/,
    /instagram:\/\/user\?id=(\d+)/,
  ]);
}

export async function fetchUserIdByUsername(username: string): Promise<string> {
  const name = username.trim();
  if (!name) return '';
  try {
    const body = await apiGet(
      `/api/v1/users/web_profile_info/?username=${encodeURIComponent(name)}`,
    );
    const data = asRecord(body.data);
    const user = asRecord(data?.user) ?? asRecord(body.user);
    return str(user?.id) || str(user?.pk);
  } catch {
    return '';
  }
}
