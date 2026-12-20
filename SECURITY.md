# Security Policy

## Supported versions

Security fixes land on the latest release.

## Reporting a vulnerability

Please **don't** open a public issue. Use GitHub's private vulnerability reporting (**Security → Report a vulnerability**) on this repository.

Include steps to reproduce, the affected version and the impact you expect. You'll get an acknowledgement within a few days and a fix or mitigation plan as soon as it's understood.

## Design notes

- Passwords and session cookies are stored only in the macOS Keychain and used only by the Rust core.
- The web layer can call only an allow-listed set of mailbox functions.
- A strict Content Security Policy blocks inline and remote scripts, styles, frames and images; mail is rendered as text.
- Only `https://` servers are accepted, except `localhost` for development.
