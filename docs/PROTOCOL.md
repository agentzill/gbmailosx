# Server protocol

gbMailOSX talks to a self-hosted, password-protected mailbox server built on TanStack Start. This is the exact contract the Rust core (`src-tauri/src/session.rs`) implements.

## Sign-in

```http
POST /login
Content-Type: application/x-www-form-urlencoded

password=…&next=/
```

- Success: `303` to `next` with `Set-Cookie: gb_session=…; HttpOnly; Secure`.
- Failure: `303` to `/login?e=wrong` (also `rate` and `config`).
- A server without a password redirects home without a cookie; the client then sends none.

## Server functions

```http
POST /_serverFn/<id>
x-tsr-serverFn: true
Accept: application/json
Content-Type: application/json
Origin: <server origin>          # required by the server's CSRF check
Cookie: gb_session=…
```

`id = sha256("src/lib/mail/mail-rpc.ts--<name>_createServerFn_handler")` in hex, so it's stable across deployments of the same server source.

The request body is `{ data }` serialised with [seroval](https://github.com/lxsmnsyc/seroval) (`toJSONAsync`). The response is a seroval cross-JSON node for `{ result, error, context }`, marked with `x-tss-serialized: true`. Missing or expired sessions get `401`; the client signs in again once from the Keychain and retries.

| Function | Input | Returns |
| --- | --- | --- |
| `bridgeBootstrap` | `MailData \| null` | stored mailbox (read-only, never wakes the bot) |
| `bridgeAct` | `{ data, kind, ids }` | mailbox after archive / trash / star / read … |
| `bridgeSnooze` | `{ data, at, ids }` | mailbox |
| `bridgeSetLabels` | `{ data, labelId, ids }` | `{ data, added }` |
| `bridgeSaveDraft` | `{ data, draft, threadId }` | mailbox |
| `bridgeSend` | `{ data, request }` | `{ data, notice }`; the send waits for approval in the bot |
| `bridgeSync` | `MailData` | `{ data, notice }`; **wakes the bot**, only on explicit request |
| `bridgeReadAttachment` | attachment | `{ filename, mime, text, base64 }` |

Server-settings functions (webhook URL and key) are deliberately not callable from the app.

## Optional push

If `GET /api/events` answers `200 text/event-stream`, every `data:` line triggers an immediate `bridgeBootstrap`. Anything else (404, 406 …) falls back to polling, re-probing every ten minutes.
