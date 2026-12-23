/**
 * Hide Instagram Search-panel suggestions while the query is empty:
 * suggested accounts and the explore/search post grid.
 * Recent searches stay visible. Typed results stay visible.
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
  /^(suggested|suggested for you|suggested accounts|sugest[oõ]es|sugeridos|suggestions|consigliati)$/i;
const FOLLOW_LABEL_RE = /^(follow|seguir|suivre|segui)$/i;
const DISMISS_RECENT_RE =
  /^(remove|delete|clear|dismiss|remover|excluir|eliminar|borrar|retirer|supprimer|rimuovi|löschen)$/i;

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

function isHeading(el: HTMLElement, re: RegExp): boolean {
  if (el.children.length > 2) return false;
  const text = textOf(el);
  return Boolean(text) && text.length <= 40 && re.test(text);
}

function findPanelHeading(panel: HTMLElement, re: RegExp): HTMLElement | null {
  for (const el of panel.querySelectorAll('span, h1, h2, h3, div, a, button')) {
    if (!(el instanceof HTMLElement)) continue;
    if (isHeading(el, re)) return el;
  }
  return null;
}

function isAfter(anchor: HTMLElement, node: Node): boolean {
  return Boolean(anchor.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING);
}

function isRecentNode(node: HTMLElement, recent: HTMLElement | null, suggested: HTMLElement | null): boolean {
  if (!recent) return false;
  if (node === recent || recent.contains(node) || node.contains(recent)) return true;
  if (!isAfter(recent, node)) return false;
  if (suggested && (node === suggested || suggested.contains(node) || isAfter(suggested, node))) {
    return false;
  }
  return true;
}

function hasDismissControl(el: HTMLElement): boolean {
  for (const btn of el.querySelectorAll('button, [role="button"], svg[aria-label]')) {
    const label = (
      btn.getAttribute('aria-label') ||
      (btn instanceof HTMLElement ? textOf(btn) : '') ||
      ''
    ).trim();
    if (DISMISS_RECENT_RE.test(label)) return true;
  }
  return false;
}

function markSuggestedBlock(start: HTMLElement, input: HTMLInputElement, recent: HTMLElement | null): void {
  let node = start;
  for (let i = 0; i < 10 && node.parentElement; i++) {
    const parent = node.parentElement;
    if (parent.matches('html, body, main, [role="main"]')) break;
    if (parent.contains(input)) break;
    if (recent && parent.contains(recent)) break;
    node = parent;
  }
  if (!node.contains(input) && !(recent && node.contains(recent))) {
    mark(node, SEARCH_SUGGEST_ATTR);
  }
}

function markIdlePanelSuggestions(input: HTMLInputElement): void {
  const panel = findSearchPanel(input);
  const scope: HTMLElement = panel ?? input.parentElement ?? document.body;
  const recent = findPanelHeading(scope, RECENT_HEADING_RE) || findPanelHeading(scope, CLEAR_ALL_RE);
  const suggested = findPanelHeading(scope, SUGGESTED_HEADING_RE);

  if (suggested && !suggested.contains(input)) {
    markSuggestedBlock(suggested, input, recent);
  }

  for (const btn of scope.querySelectorAll('button, [role="button"]')) {
    if (!(btn instanceof HTMLElement)) continue;
    if (!FOLLOW_LABEL_RE.test(textOf(btn))) continue;
    if (isRecentNode(btn, recent, suggested)) continue;
    let row: HTMLElement = btn;
    for (let i = 0; i < 8 && row.parentElement; i++) {
      const parent = row.parentElement;
      if (parent.contains(input)) break;
      if (recent && parent.contains(recent)) break;
      row = parent;
    }
    if (row.contains(input)) continue;
    if (recent && row.contains(recent)) continue;
    if (hasDismissControl(row) && isRecentNode(row, recent, suggested)) continue;
    mark(row, SEARCH_SUGGEST_ATTR);
  }

  for (const leaf of scope.querySelectorAll('span, h1, h2, h3, div')) {
    if (!(leaf instanceof HTMLElement)) continue;
    if (!isHeading(leaf, SUGGESTED_HEADING_RE)) continue;
    if (leaf.contains(input)) continue;
    markSuggestedBlock(leaf, input, recent);
  }
}

function postLinkCount(root: ParentNode): number {
  return root.querySelectorAll('a[href*="/p/"], a[href*="/reel/"]').length;
}

function isPageRoot(el: HTMLElement): boolean {
  return el.matches('html, body, main, [role="main"]');
}

function findExploreGridRoot(input: HTMLInputElement | null): HTMLElement | null {
  if (input) {
    const panel = findSearchPanel(input);
    if (panel) return panel;
    let el: HTMLElement | null = input.parentElement;
    for (let i = 0; i < 12 && el; i++) {
      if (isPageRoot(el) || el.matches('html, body')) return el;
      if (postLinkCount(el) >= 2) return el;
      el = el.parentElement;
    }
    return input.parentElement;
  }
  if (!isSearchPath()) return null;
  const main = document.querySelector('main, [role="main"]');
  return main instanceof HTMLElement ? main : null;
}

function markExploreGrid(input: HTMLInputElement | null): void {
  const root = findExploreGridRoot(input);
  if (!root) return;

  const first = root.querySelector('a[href*="/p/"], a[href*="/reel/"]');
  if (!(first instanceof HTMLElement) || postLinkCount(root) < 2) return;

  let best: HTMLElement | null = null;
  let node: HTMLElement | null = first;
  for (let i = 0; i < 16 && node; i++) {
    if (input && node.contains(input)) break;
    if (node.matches('html, body')) break;
    if (postLinkCount(node) >= 2 && !isPageRoot(node)) best = node;
    if (node === root) break;
    const parentEl: HTMLElement | null = node.parentElement;
    if (!parentEl) break;
    if (input && parentEl.contains(input)) break;
    if (isPageRoot(parentEl) && parentEl !== root) break;
    node = parentEl;
  }

  if (best && !(input && best.contains(input))) {
    mark(best, EXPLORE_GRID_ATTR);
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
    markExploreGrid(input);
  }
  if (inputs.length === 0) markExploreGrid(null);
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
