export interface MgSelectOption {
  value: string;
  label: string;
}

export interface MgSelectHandle {
  root: HTMLElement;
  setOptions: (options: MgSelectOption[]) => void;
  setValue: (value: string) => void;
  getValue: () => string;
  setDisabled: (disabled: boolean) => void;
}

const OPEN_CLASS = 'is-open';
const CHECK_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z"></path></svg>`;
const CHEVRON_SVG = `<svg class="mg-select__chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5z"></path></svg>`;

type OpenState = { handle: MgSelectHandle; menu: HTMLElement; trigger: HTMLElement };

let openState: OpenState | null = null;
let docBound = false;

function closeOpen(): void {
  if (!openState) return;
  const { handle, menu, trigger } = openState;
  handle.root.classList.remove(OPEN_CLASS);
  trigger.setAttribute('aria-expanded', 'false');
  menu.hidden = true;
  menu.style.cssText = '';
  // Keep menu in body but hidden so next open is cheap.
  openState = null;
}

function ensureDocClose(): void {
  if (docBound) return;
  docBound = true;
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!openState) return;
      const target = e.target as Node;
      if (openState.handle.root.contains(target) || openState.menu.contains(target)) return;
      closeOpen();
    },
    true,
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeOpen();
  });
  window.addEventListener('resize', () => closeOpen());
}

function positionFixedMenu(trigger: HTMLElement, menu: HTMLElement): void {
  const margin = 6;
  const gap = 4;
  const rect = trigger.getBoundingClientRect();
  const minWidth = Math.max(rect.width, 132);
  const maxWidth = Math.min(220, window.innerWidth - margin * 2);
  const width = Math.min(Math.max(minWidth, rect.width), maxWidth);

  menu.hidden = false;
  menu.style.position = 'fixed';
  menu.style.zIndex = '1000';
  menu.style.width = `${width}px`;
  menu.style.maxHeight = 'none';
  menu.style.visibility = 'hidden';
  menu.style.top = '0';
  menu.style.left = '0';

  const fullHeight = menu.scrollHeight;
  const spaceBelow = window.innerHeight - rect.bottom - margin - gap;
  const spaceAbove = rect.top - margin - gap;
  const openUp = spaceBelow < Math.min(fullHeight, 140) && spaceAbove > spaceBelow;
  const available = Math.max(80, openUp ? spaceAbove : spaceBelow);
  const height = Math.min(fullHeight, available, 200);

  let left = rect.right - width;
  left = Math.min(Math.max(margin, left), window.innerWidth - width - margin);

  let top = openUp ? rect.top - gap - height : rect.bottom + gap;
  top = Math.min(Math.max(margin, top), window.innerHeight - height - margin);

  menu.style.top = `${top}px`;
  menu.style.left = `${left}px`;
  menu.style.right = 'auto';
  menu.style.bottom = 'auto';
  menu.style.maxHeight = `${height}px`;
  menu.style.visibility = 'visible';
}

export function createMgSelect(config: {
  id?: string;
  value: string;
  options: MgSelectOption[];
  onChange: (value: string) => void;
  className?: string;
}): MgSelectHandle {
  ensureDocClose();

  let value = config.value;
  let options = [...config.options];

  const root = document.createElement('div');
  root.className = `mg-select${config.className ? ` ${config.className}` : ''}`;
  if (config.id) root.id = config.id;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'mg-select__trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');

  const labelEl = document.createElement('span');
  labelEl.className = 'mg-select__value';
  trigger.append(labelEl);
  trigger.insertAdjacentHTML('beforeend', CHEVRON_SVG);

  const menu = document.createElement('div');
  menu.className = 'mg-select__menu';
  menu.setAttribute('role', 'listbox');
  menu.hidden = true;

  root.append(trigger);
  // Render in document body with fixed positioning so it never grows the popup.
  document.body.append(menu);

  const labelFor = (v: string): string =>
    options.find((o) => o.value === v)?.label ?? v;

  const syncTrigger = (): void => {
    const label = labelFor(value);
    labelEl.textContent = label;
    trigger.title = label;
  };

  const renderMenu = (): void => {
    menu.innerHTML = '';
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mg-select__option${opt.value === value ? ' is-selected' : ''}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', opt.value === value ? 'true' : 'false');
      btn.dataset.value = opt.value;

      const check = document.createElement('span');
      check.className = 'mg-select__check';
      check.innerHTML = CHECK_SVG;

      const text = document.createElement('span');
      text.className = 'mg-select__option-label';
      text.textContent = opt.label;

      btn.append(check, text);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (opt.value === value) {
          closeOpen();
          return;
        }
        value = opt.value;
        syncTrigger();
        renderMenu();
        closeOpen();
        config.onChange(value);
      });
      menu.append(btn);
    }
  };

  const open = (): void => {
    if (root.classList.contains(OPEN_CLASS)) {
      closeOpen();
      return;
    }
    closeOpen();
    renderMenu();
    root.classList.add(OPEN_CLASS);
    trigger.setAttribute('aria-expanded', 'true');
    openState = { handle, menu, trigger };
    positionFixedMenu(trigger, menu);
  };

  trigger.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    open();
  });

  const handle: MgSelectHandle = {
    root,
    setOptions: (next) => {
      options = [...next];
      if (!options.some((o) => o.value === value) && options[0]) value = options[0].value;
      syncTrigger();
      if (root.classList.contains(OPEN_CLASS)) {
        renderMenu();
        positionFixedMenu(trigger, menu);
      }
    },
    setValue: (next) => {
      value = next;
      syncTrigger();
      if (root.classList.contains(OPEN_CLASS)) {
        renderMenu();
        positionFixedMenu(trigger, menu);
      }
    },
    getValue: () => value,
    setDisabled: (disabled) => {
      trigger.disabled = disabled;
      root.classList.toggle('is-disabled', disabled);
      if (disabled) closeOpen();
    },
  };

  syncTrigger();
  return handle;
}
