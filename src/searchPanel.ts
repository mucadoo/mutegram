/**
 * Hide Instagram Search-panel suggestions (Recent + suggested accounts)
 * while the query is empty. Typed results stay visible.
 */

const SEARCH_SUGGEST_ATTR = 'data-mutegram-search-suggestions';
const EXPLORE_GRID_ATTR = 'data-mutegram-explore-grid';

const SEARCH_INPUT_SEL = [
  'input[aria-label="Search" i]',
  'input[aria-label="Search input" i]',
  'input[aria-label="Pesquisar" i]',
  'input[aria-label="Pesquisa" i]',
  'input[aria-label="Buscar" i]',
  'input[aria-label="Cerca" i]',
  'input[aria-label="Rechercher" i]',
  'input[placeholder="Search" i]',
  'input[placeholder="Pesquisar" i]',
  'input[placeholder="Buscar" i]',
  'input[placeholder="Cerca" i]',
  'input[placeholder="Rechercher" i]',
  'input[role="searchbox"]',
  'input[type="search"]',
].join(', ');

const RECENT_HEADING_RE =
  /^(recent|recente|recientes|récent|récente|récentes|recentes|zuletzt|recent searches|pesquisas recentes|búsquedas recientes|recherches récentes|ricerche recenti)$/i;
const CLEAR_ALL_RE =
  /^(clear all|limpar tudo|limpar tudo$|borrar todo|eliminar todo|tout effacer|cancella tutto|alle löschen)$/i;
const NO_RECENT_RE =
  /^(no recent searches\.?|nenhuma pesquisa recente\.?|no hay búsquedas recientes\.?|aucune recherche récente\.?|nessuna ricerca recente\.?)$/i;
const SUGGESTED_HEADING_RE =
  /^(suggested|suggested for you|see all|sugest[oõ]es|sugeridos|suggestions|consigliati)$/i;

type SearchPanelOptions = {
  enabled: boolean;
};

let options: SearchPanelOptions = { enabled: false };
let observer: MutationObserver | null = null;
let listenersBound = false;
let scheduled = false;

function isSearchPath(): boolean {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  return path === '/explore' || path === '/explore/search';
}

function isVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function textOf(el: Element): string {
  return (el.textContent || '').replace(/\s+/g, ' ').trim();
}

function findSearchInputs(): HTMLInputElement[] {
  const found: HTMLInputElement[] = [];
  for (const el of document.querySelectorAll(SEARCH_INPUT_SEL)) {
    if (!(el instanceof HTMLInputElement)) continue;
    if (el.closest('[data-mutegram-search-nav]')) continue;
    if (!isVisible(el) && document.activeElement !== el) continue;
    found.push(el);
  }
  return found;
}

function queryIsIdle(inputs: HTMLInputElement[]): boolean {
  if (inputs.length === 0) return isSearchPath();
  return inputs.every((input) => input.value.trim().length === 0);
}

function clearMarks(): void {
  for (const el of document.querySelectorAll(`[${SEARCH_SUGGEST_ATTR}], [${EXPLORE_GRID_ATTR}]`)) {
    el.removeAttribute(SEARCH_SUGGEST_ATTR);
    el.removeAttribute(EXPLORE_GRID_ATTR);
  }
}

function mark(el: HTMLElement, attr: string): void {
  if (el.matches('html, body, main, [role="main"]')) return;
  if (el.querySelector('article')) return;
  el.setAttribute(attr, '1');
}

function climbUntilInput(start: HTMLElement, input: HTMLInputElement | null): HTMLElement {
  let node = start;
  for (let i = 0; i < 10 && node.parentElement; i++) {
    const parent = node.parentElement;
    if (parent.matches('html, body, main, [role="main"]')) break;
    if (input && parent.contains(input)) break;
    if (parent.querySelector('article')) break;
    node = parent;
  }
  return node;
}

function markHeadingBlock(heading: HTMLElement, input: HTMLInputElement | null): void {
  mark(climbUntilInput(heading, input), SEARCH_SUGGEST_ATTR);
}

function findSearchPanel(input: HTMLInputElement): HTMLElement | null {
  let panel: HTMLElement | null = input.parentElement;
  let best: HTMLElement | null = null;
  for (let i = 0; i < 14 && panel; i++) {
    if (panel.matches('html, body')) break;
    const hasRecent = Array.from(panel.querySelectorAll('span, h1, h2, h3, div')).some((el) => {
      if (!(el instanceof HTMLElement) || el.children.length > 2) return false;
      const text = textOf(el);
      return RECENT_HEADING_RE.test(text) || CLEAR_ALL_RE.test(text) || NO_RECENT_RE.test(text);
    });
    const profileLinks = panel.querySelectorAll('a[href^="/"]').length;
    if (panel.contains(input) && (hasRecent || profileLinks >= 2)) {
      best = panel;
      // Keep climbing while the parent still looks like the same search surface,
      // but stop before main/body so the home feed is never included.
      const parent = panel.parentElement;
      if (!parent || parent.matches('html, body, main, [role="main"]')) break;
      if (parent.querySelector('article')) break;
    }
    panel = panel.parentElement;
  }
  return best;
}

function markIdlePanelSuggestions(input: HTMLInputElement): void {
  const panel = findSearchPanel(input);
  if (panel) {
    for (const child of Array.from(panel.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (child.contains(input)) continue;
      mark(child, SEARCH_SUGGEST_ATTR);
    }
  }

  const scope: ParentNode = panel ?? input.parentElement ?? document;
  for (const leaf of scope.querySelectorAll('span, h1, h2, h3, div, a, button')) {
    if (!(leaf instanceof HTMLElement)) continue;
    if (leaf.children.length > 2) continue;
    const text = textOf(leaf);
    if (!text || text.length > 40) continue;
    if (
      RECENT_HEADING_RE.test(text) ||
      CLEAR_ALL_RE.test(text) ||
      NO_RECENT_RE.test(text) ||
      SUGGESTED_HEADING_RE.test(text)
    ) {
      if (leaf.contains(input)) continue;
      markHeadingBlock(leaf, input);
    }
  }
}

function markExploreGrid(input: HTMLInputElement | null): void {
  if (!isSearchPath()) return;
  const main = document.querySelector('main, [role="main"]');
  if (!(main instanceof HTMLElement)) return;

  const posts = main.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]');
  if (posts.length < 2) return;

  let grid: HTMLElement | null = posts[0] instanceof HTMLElement ? posts[0] : null;
  for (let i = 0; i < 12 && grid?.parentElement; i++) {
    const parent = grid.parentElement;
    if (parent.matches('html, body, main, [role="main"]')) break;
    if (input && parent.contains(input)) break;
    const count = parent.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]').length;
    if (count >= 2) {
      grid = parent;
      continue;
    }
    break;
  }
  if (grid && !(input && grid.contains(input))) {
    mark(grid, EXPLORE_GRID_ATTR);
  }
}

function scan(): void {
  if (!options.enabled) {
    clearMarks();
    return;
  }

  const inputs = findSearchInputs();
  const idle = queryIsIdle(inputs);
  clearMarks();
  if (!idle) return;

  for (const input of inputs) {
    markIdlePanelSuggestions(input);
  }
  markExploreGrid(inputs[0] ?? null);
}

function scheduleScan(): void {
  if (!options.enabled || scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    scan();
  });
}

function onSearchActivity(): void {
  scheduleScan();
}

function bindListeners(): void {
  if (listenersBound) return;
  listenersBound = true;
  document.addEventListener('input', onSearchActivity, true);
  document.addEventListener('focusin', onSearchActivity, true);
  document.addEventListener('keydown', onSearchActivity, true);
}

function unbindListeners(): void {
  if (!listenersBound) return;
  listenersBound = false;
  document.removeEventListener('input', onSearchActivity, true);
  document.removeEventListener('focusin', onSearchActivity, true);
  document.removeEventListener('keydown', onSearchActivity, true);
}

export function configureSearchPanel(next: SearchPanelOptions): void {
  options = next;

  if (!options.enabled) {
    observer?.disconnect();
    observer = null;
    unbindListeners();
    clearMarks();
    return;
  }

  bindListeners();
  scan();

  if (!observer) {
    observer = new MutationObserver(() => scheduleScan());
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
}
