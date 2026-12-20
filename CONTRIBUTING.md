# Contributing to gbMailOSX

Thanks for helping make gbMailOSX better. Bug reports, ideas and pull requests are all welcome.

## Getting set up

```sh
npm install
npm run dev          # UI only, in the browser: http://127.0.0.1:1420/?demo
npm run app:dev      # full desktop app (needs Rust + Xcode Command Line Tools)
```

Demo Mode needs no server, so most UI work can be done in a browser.

## Before you open a pull request

```sh
npm run typecheck
npm test
npm run build
(cd src-tauri && cargo test && cargo clippy -- -D warnings)
```

CI runs the same checks and builds the app for arm64, x64 and Universal.

## Guidelines

- **Keep it light.** No UI frameworks or large dependencies. Every kilobyte on the startup path counts.
- **Keep it fast.** No work on the critical path that can be deferred; prefer optimistic updates.
- **Keep secrets in Rust.** Credentials never cross into the web layer. New server calls must be added to the allow-list in `src-tauri/src/session.rs`.
- **Keyboard first.** New actions get a shortcut or a command-palette entry.
- **Both themes.** Check every UI change in Dark and Light Mode.
- **Fictional data only.** Demo data, tests and screenshots use invented people at reserved domains (`example.com`, `.test`, `.example`).
- **Commits.** Short, imperative subject lines (`Add snooze presets`), one logical change per commit.

## Renaming

The product name lives in `brand.json`. `npm run rename -- "New Name"` updates every file that spells it out.

## Code of conduct

Be kind and assume good intent. Harassment of any kind isn't tolerated.
