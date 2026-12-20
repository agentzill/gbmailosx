<div align="center">

<img src="docs/icon.svg" width="128" height="128" alt="gbMailOSX icon" />

# gbMailOSX

**A tiny, lightning-fast, keyboard-first Mac client for your self-hosted mailbox.**

Native window. Native notifications. Instant new mail. No Electron, no tracking, no middlemen.

[![Build macOS](https://img.shields.io/badge/build-GitHub%20Actions-2088FF?logo=githubactions&logoColor=white)](.github/workflows/build-macos.yml)
[![macOS 11+](https://img.shields.io/badge/macOS-11%2B-000000?logo=apple&logoColor=white)](#installation)
[![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/core-Rust-DEA584?logo=rust&logoColor=white)](src-tauri)
[![TypeScript](https://img.shields.io/badge/UI-TypeScript-3178C6?logo=typescript&logoColor=white)](src)
[![License: MIT](https://img.shields.io/badge/license-MIT-7c8cff)](LICENSE)

<br />

<img src="docs/screenshot-dark.png" alt="gbMailOSX in Dark Mode" width="880" />

<sub>Dark Mode (default) · Demo Mode with invented sample mail</sub>

</div>

---

## Installation

### 1. Download the app (recommended)

1. Open the [**latest release**](../../releases/latest) and download the `.dmg` for your Mac:
   - **Apple Silicon** (M1 and newer): `gbMailOSX-arm64.dmg`
   - **Intel**: `gbMailOSX-x64.dmg`
   - Not sure? `gbMailOSX-universal.dmg` runs on both.
2. Open the `.dmg` and drag **gbMailOSX** into **Applications**.
3. Launch it from Applications or Spotlight.

> **First launch:** gbMailOSX is free, open-source and ad-hoc signed rather than notarized, so macOS asks before opening it. Right-click the app → **Open** → **Open**, or run `xattr -cr /Applications/gbMailOSX.app` once in Terminal.

### 2. Build from source

Prerequisites: macOS 11+, Xcode Command Line Tools (`xcode-select --install`), [Rust](https://rustup.rs) and [Node.js](https://nodejs.org) 20+.

```sh
git clone https://github.com/<owner>/gbmailosx.git && cd gbmailosx
npm install
npm run app:build
```

The app and `.dmg` land in `src-tauri/target/release/bundle/`. Drag `macos/gbMailOSX.app` into Applications.

### 3. First launch

- **Try it instantly:** click **Try Demo Mode** for an inbox of invented sample mail. Nothing is sent or received. Press 🔔 above the list to watch a new message arrive.
- **Use your own mailbox:** click **Set up your server…** and follow the three steps in [Auth setup](#auth-setup). There is no built-in or default server; you always enter your own.
- **Allow notifications** when macOS asks, so new mail can alert you. If nothing appears, enable gbMailOSX in System Settings → Notifications.

## Highlights

- **Instant.** ~20 kB of gzipped app code on first paint, a virtualised message list, optimistic updates and zero network round-trips on the critical path. Opens before you finish the ⌘-Tab.
- **Native.** Tauri 2 + the system WKWebView: a few-megabyte app instead of a bundled Chromium, an overlay title bar, a real menu bar, Keychain storage and Notification Center alerts.
- **New mail, right now.** A Rust background watcher talks directly to your server, so new messages appear in the list the moment they land — with a sound, a banner, a Dock badge and (optionally) a bouncing Dock icon.
- **Keyboard-first.** Everything has a shortcut, and **⌘K** opens a command palette for the rest.
- **Dark by default, light on demand.** Two carefully tuned themes, switchable from the sidebar, the palette, Settings or **⇧⌘L** — or follow the system.
- **Private by design.** Your password lives in the macOS Keychain and never reaches the web layer. Mail is rendered as text, so remote images and trackers never load.
- **Try it in one click.** Demo Mode ships with invented sample mail, so anyone can explore the app without a server.

<table>
  <tr>
    <td><img src="docs/screenshot-light.png" alt="Light Mode" /></td>
    <td><img src="docs/screenshot-notification.png" alt="New-mail banner" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Light Mode</sub></td>
    <td align="center"><sub>New mail arrives with an in-app banner and a native alert</sub></td>
  </tr>
</table>

## Auth setup

gbMailOSX is a client for a self-hosted, password-protected mailbox server: a small web app that stores your incoming mail and queues outgoing mail. It ships with **no server, account or password of its own**. Every user connects their own instance.

**Before you start** you need:

1. A running mailbox server that speaks the protocol in [docs/PROTOCOL.md](docs/PROTOCOL.md), reachable over **HTTPS** (plain `http://` is accepted only for `localhost`).
2. The server's **site password**, the one you type to open its web inbox.

**Then, in the app:**

| Step | What you do | What happens |
| --- | --- | --- |
| **1 · Server** | Click **Set up your server…** and enter the server URL, e.g. `https://mail.example.com`. The field starts empty. | The address is checked (HTTPS, full hostname) and trimmed to its origin. Nothing is sent yet. |
| **2 · Password** | Enter the site password and click **Connect**. | The Rust core signs in, receives a session cookie, and saves the password and cookie in the **macOS Keychain**. The web view never sees either. |
| **3 · Finish** | Review the checklist, keep **Notify me when new mail arrives** on, and click **Allow & send a test notification**. | macOS asks for notification permission once; a sample alert confirms it works. Click **Open Inbox** to start. |

<p align="center">
  <img src="docs/setup-1-server.png" alt="Step 1: enter your server URL" width="32%" />
  <img src="docs/setup-2-password.png" alt="Step 2: enter your password" width="32%" />
  <img src="docs/setup-3-finish.png" alt="Step 3: connected, notifications" width="32%" />
</p>

**Changing or removing an account:** open Settings (⌘,) → **Sign out**. This deletes the Keychain entry and the session; run the setup again to connect a different server. If the server's password changes, the app asks you to sign in again.

**Troubleshooting**

- *"That password didn't work."*: the server rejected the sign-in. Try the same password in the server's web inbox.
- *"Couldn't reach the server."*: check the URL, your network, and that the server is served over HTTPS.
- *No alerts*: System Settings → Notifications → gbMailOSX → Allow Notifications.

## Keyboard shortcuts

| Keys | Action | | Keys | Action |
| --- | --- | --- | --- | --- |
| <kbd>J</kbd> / <kbd>K</kbd> | Next / previous | | <kbd>⌘</kbd><kbd>K</kbd> | Command palette |
| <kbd>C</kbd> | Compose | | <kbd>/</kbd> | Search |
| <kbd>R</kbd> / <kbd>A</kbd> / <kbd>F</kbd> | Reply / all / forward | | <kbd>⇧</kbd><kbd>⌘</kbd><kbd>L</kbd> | Toggle light / dark |
| <kbd>E</kbd> | Archive | | <kbd>⌘</kbd><kbd>,</kbd> | Settings |
| <kbd>#</kbd> | Delete | | <kbd>⌘</kbd><kbd>↵</kbd> | Send |
| <kbd>S</kbd> | Star | | <kbd>G</kbd> then <kbd>I</kbd>/<kbd>S</kbd>/<kbd>T</kbd>/<kbd>D</kbd>/<kbd>A</kbd> | Inbox / starred / sent / drafts / archive |
| <kbd>U</kbd> | Mark unread | | <kbd>?</kbd> | All shortcuts |
| <kbd>B</kbd> / <kbd>L</kbd> | Snooze / label | | <kbd>Esc</kbd> | Close / clear |

Search understands `from:`, `to:`, `subject:`, `is:unread`, `is:starred` and `has:attachment`.

## Notifications

Settings → **Notifications**:

| Option | Default | What it does |
| --- | --- | --- |
| New mail alerts | On | A Notification Center banner for every new message (batched when several arrive together). |
| Sound | On | Plays the system alert sound. |
| Major alert | On | Bounces the Dock icon until you switch to the app. |
| Primary only / All Inbox | All Inbox | Limit alerts to the Primary category. |
| Check every 3s / 5s / 10s / 30s | 5s | How often to look for mail when the server can't push. |
| Send Test Notification | — | Fires a sample alert so you can check macOS permissions. |

The Dock badge always shows your unread Inbox count. Clicking a notification brings gbMailOSX forward and opens that conversation. Closing the window keeps gbMailOSX running in the Dock so alerts keep coming; quit with ⌘Q.

Alerts never fire for mail you sent, muted conversations, snoozed, spam or trash, or anything that was already there when you opened the app.

## How new mail arrives (and why it costs nothing)

```
 mail provider ──webhook──▶ your mailbox server ◀──── gbMailOSX (Rust watcher)
                            (stores the message)      reads the stored mailbox
                                                      ├─ instantly via /api/events (SSE), if offered
                                                      └─ otherwise every few seconds (default 5s)
```

- **Direct, read-only.** The watcher in `src-tauri/src/watcher.rs` reads the mailbox your server already stored. It never asks your mail bot or any agent to do anything, so checking mail has **no per-check cost**: no agent runs, no scheduled jobs, no API tokens.
- **No bottlenecks on the hot path.**
  - One pooled HTTP client (keep-alive, HTTP/2 via ALPN, `TCP_NODELAY`), so every check reuses the warm TLS connection with no new handshake.
  - Unchanged mailbox: Rust hashes the raw response and stops there. Nothing is parsed, nothing crosses into the web view, nothing redraws.
  - New mail: the native notification, the in-app banner, the inbox row and the Dock badge all go out in the same pass, with no debounce.
  - Checks never overlap, run every 5s by default (3s–30s in Settings), run immediately when the window gains focus, and back off to a minute when offline.
- **Push when available.** If your server streams `text/event-stream` at `/api/events`, any event triggers an immediate fetch, with automatic reconnects. Servers without it simply get polled.
- **Waking the bot is explicit.** The one call that asks your bot to fetch from the provider is a separate command — **Ask bot to fetch mail now** in ⌘K — and is never run in the background.

**Self-hosting tip:** have your mail provider deliver straight into the server instead of having an agent poll the provider. Point the provider's inbound webhook at the server's ingest route (`POST /api/ingest` with the server's bearer token, or a provider-specific signed webhook route if your server has one). New mail is then stored the moment it arrives, and gbMailOSX shows it within seconds — with no agent in the loop.

## Architecture

```
┌──────────────────────── gbMailOSX.app ────────────────────────┐
│  WKWebView  ── Vite + TypeScript, no framework (≈20 kB gzip)  │
│   app.ts      3-pane UI, palette, keyboard, optimistic writes │
│   notify.ts   new-mail rules (mirrors the Rust watcher)       │
│   client/     Demo (in-memory) · Remote (seroval over IPC)    │
│        │  invoke("rpc") / events: mail:new-messages …          │
│  Rust core ── Tauri 2                                          │
│   session.rs  login, Keychain, allow-listed server calls      │
│   watcher.rs  SSE + polling, diffing, notifications, badge    │
│   seroval.rs  decoder for the server's wire format            │
└───────────────────────────────────────────────────────────────┘
```

The full wire protocol is documented in [docs/PROTOCOL.md](docs/PROTOCOL.md).

### Security model

- **Secrets stay in Rust.** The site password and session cookie are stored in the macOS Keychain and used only by the Rust core. The web layer sends a function name and a payload; it never sees a credential.
- **Allow-listed calls.** The core will only call the mailbox read/write functions it knows about. Server settings, webhook keys and anything else are refused.
- **HTTPS only** (plain `http://` is allowed for `localhost` development servers). URLs with embedded credentials are rejected. Requests carry a same-origin `Origin` header for the server's CSRF check.
- **Strict CSP.** No inline scripts or styles, no remote content, `frame-src 'none'`, frozen prototypes. Mail HTML is converted to text, so tracking pixels and remote images never load. Links open in your default browser.
- **Minimal capabilities.** The window may drag its title bar, post notifications and open http(s) links. Nothing else.

Found a vulnerability? Please follow [SECURITY.md](SECURITY.md).

## Development

Requirements: macOS 11+, Xcode Command Line Tools, [Node.js](https://nodejs.org) 20+, [Rust](https://rustup.rs) (stable).

```sh
git clone <this repository>
cd gbmailosx
npm install
npm run app:dev      # run the desktop app with hot reload
npm run app:build    # build gbMailOSX.app and a .dmg in src-tauri/target/release/bundle
```

Universal binary: `rustup target add x86_64-apple-darwin aarch64-apple-darwin && npx tauri build --target universal-apple-darwin`.

UI-only work doesn't need Rust at all: `npm run dev` serves the interface at http://127.0.0.1:1420 — open `/?demo` for Demo Mode.

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | TypeScript, strict |
| `npm test` | UI and notification-pipeline unit tests (Vitest) |
| `cd src-tauri && cargo test` | Rust core tests (protocol, decoder, watcher) |
| `npm run rename -- "New Name"` | Rebrand the app in one step |

Every push and pull request is type-checked, tested and bundled for arm64, x64 and Universal by [GitHub Actions](.github/workflows/build-macos.yml); tagging `v*` publishes a release.

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Good first areas: attachment downloads, multiple accounts, and a menu-bar mini inbox.

## License

[MIT](LICENSE)
