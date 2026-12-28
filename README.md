<div align="center">

# MuteGram

**Take back your Instagram.**  
A lightweight, zero-bloat Manifest V3 Chrome extension that strips away the Reels tab/page, follow suggestions, and muted stories.

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite + CRXJS](https://img.shields.io/badge/Built%20with-Vite%20%2B%20CRXJS-646CFF?style=flat-square&logo=vite&logoColor=white)](https://crxjs.dev/vite-plugin)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=flat-square)](https://opensource.org/licenses/MIT)

</div>

---

## Why MuteGram?

Instagram pushes the Reels doomscroll surface, “Suggested for you” follow carousels, and a trailing **Muted accounts** strip in the Stories tray — even after you muted people on purpose.

**MuteGram** removes that noise with CSS injection at `document_start` plus light DOM markers for text-labeled modules:

- **Hide Reels tab & page** — sidebar Reels button and the `/reels` doomscroll page (home-feed reel posts stay visible)
- **Hide all stories** — remove the entire Stories tray (rings, arrows, empty space)
- **Hide seen stories** — story rings marked as already viewed
- **Hide muted stories** — Muted accounts section / muted rings in the Stories tray
- **Hide floating messages** — floating Messages bubble / chat launcher
- **Hide unread badges** — Messages/Notifications count badges and the (N) tab title count
- **Hide Also from Meta** — the Also from Meta sidebar entry
- **Hide Search button** — Search entry in the sidebar and navigation
- **Hide search suggestions** — suggested posts and accounts when Search opens, until you type; Recent searches stay visible
- **Notes on web** — inbox and profile Notes, Close Friends audience, likes, replies, and mute/hide notes
- **Hide follow suggestions** — sidebar / in-feed “Suggested for you” accounts, including suggestions on private or empty profiles
- **Hide muted stories** — the Muted accounts section at the end of the Stories tray
- **Video speed controls** — − / speed / + overlay on feed videos and Reels; remembers the last speed across videos
- **Lock reel scrolling** — when you open a Reel, stay on that video (hides next/previous arrows; blocks wheel, arrow keys, Page Up/Down)

Preferences sync via `chrome.storage.sync`. English, Português, Español, Italiano, and Français. No analytics, no remote requests, `storage` permission only.

---

## Quick Start

### Prerequisites

- **Node.js 20+**
- Any Chromium-based browser (**Chrome**, **Brave**, **Edge**, **Arc**, **Vivaldi**)

### Build & Load

```bash
git clone https://github.com/mucadoo/mutegram.git
cd mutegram
npm install
npm run build
```

1. Open `chrome://extensions` in your browser.
2. Toggle **Developer mode** on (top right).
3. Click **Load unpacked** and select the generated `dist/` folder.
4. Pin **MuteGram** to your toolbar and toggle features on any Instagram tab.

> After rebuilding with `npm run build`, click the **Reload** icon on the MuteGram card in `chrome://extensions`.

---

## How It Works

```text
  Popup (src/popup.ts)
        │
        │  chrome.storage.sync.set(...)
        ▼
  Chrome Sync Storage
        │
        │  chrome.storage.onChanged
        ▼
  Content Script (src/content.ts)  ──▶  Injects <style id="mutegram-style">
        │                               at document_start
        ▼
  feedMarkers.ts stamps data-mutegram-* on Suggested / Muted blocks
```

---

## Development

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server with CRXJS HMR |
| `npm run build` | Typecheck with `tsc --noEmit` and build `dist/` |
| `npm run typecheck` | Run strict TypeScript checks without emitting |

```text
mutegram/
├── manifest.config.ts
├── vite.config.ts
├── tsconfig.json
├── public/_locales/     # en, pt_BR, es, it, fr
└── src/
    ├── shared.ts        # Feature registry & storage
    ├── i18n.ts
    ├── selectors.ts     # CSS hide selectors
    ├── feedMarkers.ts   # Text-label → data-attribute markers
    ├── content.ts
    ├── speedControl.ts  # Instagram video/Reels playback speed overlay
    ├── searchPanel.ts   # Hide Search-panel Recent / suggested accounts
    ├── notes.ts         # Instagram Notes tray, composer, replies, and mute
    ├── notesApi.ts      # Notes requests on the signed-in Instagram session
    ├── popup.html
    └── popup.ts
```

Instagram updates its DOM often. Prefer editing `src/selectors.ts` and the regexes in `src/feedMarkers.ts`.

---

## License

MIT © [mucadoo](https://github.com/mucadoo)
