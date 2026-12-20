//! Session core: the only place that ever sees a password or session cookie.
//!
//! The mailbox server is a TanStack Start app behind a site password:
//!   * `POST /login` (form: password, next) answers 303 and sets the HttpOnly
//!     `gb_session` cookie; a wrong password redirects back to `/login?e=…`.
//!   * Mailbox calls are server functions at `/_serverFn/<id>`, where
//!     `id = sha256("src/lib/mail/mail-rpc.ts--<name>_createServerFn_handler")`.
//!     They need `x-tsr-serverFn: true`, a same-origin `Origin` (CSRF), and the
//!     cookie. Bodies are seroval JSON, (de)serialised by the webview.
//!
//! Secrets are stored in the macOS Keychain, are never logged, and never
//! cross the IPC boundary back to the webview.

use reqwest::{header, redirect::Policy, Client, StatusCode};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use crate::watcher;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, Runtime};
use std::time::Duration;
use url::Url;

const SERVICE: &str = "app.gbmailosx.desktop";
const COOKIE: &str = "gb_session";
const RPC_FILE: &str = "src/lib/mail/mail-rpc.ts";
const MAX_BODY: usize = 64 * 1024 * 1024;

/// Server functions the desktop client is allowed to call, and their HTTP method.
const ALLOWED: &[(&str, &str)] = &[
    ("fetchPublicMailConfig", "GET"),
    ("bridgeBootstrap", "POST"),
    ("bridgeSync", "POST"),
    ("bridgeAct", "POST"),
    ("bridgeSnooze", "POST"),
    ("bridgeSetLabels", "POST"),
    ("bridgeSaveDraft", "POST"),
    ("bridgeSend", "POST"),
    ("bridgeReadAttachment", "POST"),
    ("retryOutboxSend", "POST"),
];

#[derive(Clone)]
struct Session {
    origin: Url,
    cookie: String,
}

#[derive(Serialize, Deserialize)]
struct Stored {
    password: String,
    cookie: Option<String>,
}

pub struct State {
    http: Client,
    events: Client,
    session: Mutex<Option<Session>>,
}

impl State {
    pub fn new() -> Self {
        // One pooled client for every call: keep-alive + HTTP/2 (ALPN) means each
        // background sync rides the warm TLS connection with no new handshake.
        let http = Client::builder()
            .redirect(Policy::none())
            .tcp_nodelay(true)
            .tcp_keepalive(Duration::from_secs(30))
            .pool_idle_timeout(Duration::from_secs(300))
            .pool_max_idle_per_host(4)
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(60))
            .user_agent(concat!(env!("CARGO_PKG_NAME"), "/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("http client");
        // Long-lived stream client: no overall timeout, only a connect timeout.
        let events = Client::builder().redirect(Policy::none()).tcp_nodelay(true).tcp_keepalive(Duration::from_secs(30)).connect_timeout(Duration::from_secs(10)).build().expect("events client");
        Self { http, events, session: Mutex::new(None) }
    }

    fn current(&self) -> Option<Session> {
        self.session.lock().ok().and_then(|s| s.clone())
    }

    fn set(&self, s: Option<Session>) {
        if let Ok(mut g) = self.session.lock() {
            *g = s;
        }
    }
}

/// Server-function id, identical across deployments of the same server source.
pub fn function_id(name: &str) -> String {
    let digest = Sha256::digest(format!("{RPC_FILE}--{name}_createServerFn_handler").as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Accepts "mail.example.com" or a full URL; returns the bare origin.
/// Plain http is only allowed for loopback development servers.
pub fn normalize_origin(input: &str) -> Result<Url, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("Enter your server URL.".into());
    }
    let with_scheme = if trimmed.contains("://") { trimmed.to_string() } else { format!("https://{trimmed}") };
    let url = Url::parse(&with_scheme).map_err(|_| "That doesn't look like a valid URL.".to_string())?;
    let host = url.host_str().ok_or("That URL has no host.")?.to_string();
    let loopback = matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]" | "::1");
    match url.scheme() {
        "https" => {}
        "http" if loopback => {}
        "http" => return Err("Use https:// — plain http is only allowed for localhost.".into()),
        _ => return Err("Only https:// servers are supported.".into()),
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Don't put credentials in the URL.".into());
    }
    Url::parse(&url.origin().ascii_serialization()).map_err(|_| "Invalid server URL.".to_string())
}

fn keychain(origin: &Url) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, origin.as_str()).map_err(|_| "Couldn't open the Keychain.".to_string())
}

fn load(origin: &Url) -> Option<Stored> {
    let raw = keychain(origin).ok()?.get_password().ok()?;
    serde_json::from_str(&raw).ok()
}

fn save(origin: &Url, stored: &Stored) -> Result<(), String> {
    let raw = serde_json::to_string(stored).map_err(|_| "Couldn't encode credentials.".to_string())?;
    keychain(origin)?.set_password(&raw).map_err(|_| "Couldn't save to the Keychain.".to_string())
}

/// Extracts `gb_session=<value>` from Set-Cookie headers.
pub fn session_cookie(headers: &header::HeaderMap) -> Option<String> {
    headers.get_all(header::SET_COOKIE).iter().find_map(|v| {
        let s = v.to_str().ok()?;
        let pair = s.split(';').next()?.trim();
        let (k, val) = pair.split_once('=')?;
        (k == COOKIE && !val.is_empty()).then(|| format!("{COOKIE}={val}"))
    })
}

fn login_error(location: &str) -> String {
    let code = Url::parse("http://x").ok()
        .and_then(|b| b.join(location).ok())
        .and_then(|u| u.query_pairs().find(|(k, _)| k == "e").map(|(_, v)| v.into_owned()))
        .unwrap_or_default();
    match code.as_str() {
        "wrong" => "That password didn't work.".into(),
        "rate" => "Too many attempts. Wait a minute and try again.".into(),
        "config" => "Sign-in isn't set up on that server yet.".into(),
        _ => "Sign-in failed.".into(),
    }
}

async fn login(http: &Client, origin: &Url, password: &str) -> Result<String, String> {
    let res = http
        .post(origin.join("/login").map_err(|e| e.to_string())?)
        .header(header::ORIGIN, origin.as_str().trim_end_matches('/'))
        .form(&[("password", password), ("next", "/")])
        .send()
        .await
        .map_err(|e| network_error(&e))?;
    let status = res.status();
    let location = res.headers().get(header::LOCATION).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    if status.is_redirection() && !location.contains("/login") {
        // A server without a site password redirects home without a cookie.
        return Ok(session_cookie(res.headers()).unwrap_or_default());
    }
    if status.is_redirection() && location.contains("/login") {
        return Err(login_error(&location));
    }
    if status == StatusCode::NOT_FOUND {
        return Err("No compatible mailbox server found at that address.".into());
    }
    Err(format!("Sign-in failed (HTTP {}).", status.as_u16()))
}

fn network_error(e: &reqwest::Error) -> String {
    if e.is_timeout() {
        "The server took too long to respond.".into()
    } else if e.is_connect() {
        "Couldn't reach the server. Check the URL and your connection.".into()
    } else {
        "Network error talking to the server.".into()
    }
}

#[tauri::command]
pub async fn session_connect<R: Runtime>(app: AppHandle<R>, state: tauri::State<'_, State>, server: String, password: String) -> Result<String, String> {
    if password.is_empty() {
        return Err("Enter your site password.".into());
    }
    let origin = normalize_origin(&server)?;
    let cookie = login(&state.http, &origin, &password).await?;
    save(&origin, &Stored { password, cookie: Some(cookie.clone()) })?;
    state.set(Some(Session { origin: origin.clone(), cookie }));
    watcher::start(app);
    Ok(origin.as_str().trim_end_matches('/').to_string())
}

#[tauri::command]
pub async fn session_restore<R: Runtime>(app: AppHandle<R>, state: tauri::State<'_, State>, server: String) -> Result<bool, String> {
    let origin = normalize_origin(&server)?;
    let Some(stored) = load(&origin) else { return Ok(false) };
    let cookie = match stored.cookie {
        Some(c) => c,
        None => {
            let c = login(&state.http, &origin, &stored.password).await?;
            save(&origin, &Stored { password: stored.password, cookie: Some(c.clone()) })?;
            c
        }
    };
    state.set(Some(Session { origin, cookie }));
    watcher::start(app);
    Ok(true)
}

#[tauri::command]
pub async fn session_disconnect<R: Runtime>(app: AppHandle<R>, state: tauri::State<'_, State>, server: String) -> Result<(), String> {
    app.state::<watcher::Watcher>().stop();
    watcher::set_badge(&app, 0);
    if let Ok(origin) = normalize_origin(&server) {
        if let Ok(entry) = keychain(&origin) {
            let _ = entry.delete_credential();
        }
    }
    state.set(None);
    Ok(())
}

async fn send(http: &Client, s: &Session, name: &str, method: &str, payload: Option<&str>) -> Result<reqwest::Response, String> {
    let mut url = s.origin.join(&format!("/_serverFn/{}", function_id(name))).map_err(|e| e.to_string())?;
    let req = if method == "GET" {
        if let Some(p) = payload {
            url.query_pairs_mut().append_pair("payload", p);
        }
        http.get(url)
    } else {
        let r = http.post(url);
        match payload {
            Some(p) => r.header(header::CONTENT_TYPE, "application/json").body(p.to_owned()),
            None => r,
        }
    };
    let req = req
        .header("x-tsr-serverFn", "true")
        .header(header::ACCEPT, "application/json")
        .header(header::ORIGIN, s.origin.as_str().trim_end_matches('/'));
    let req = if s.cookie.is_empty() { req } else { req.header(header::COOKIE, &s.cookie) };
    req.send()
        .await
        .map_err(|e| network_error(&e))
}

fn expired(res: &reqwest::Response) -> bool {
    res.status() == StatusCode::UNAUTHORIZED
        || (res.status().is_redirection()
            && res.headers().get(header::LOCATION).and_then(|v| v.to_str().ok()).is_some_and(|l| l.contains("/login")))
}

/// `{ data: null }` serialised by seroval; asks for the stored mailbox as-is.
pub const NULL_PAYLOAD: &str = r#"{"t":{"t":10,"i":0,"p":{"k":["data"],"v":[{"t":2,"s":0}]},"o":0},"f":127,"m":[]}"#;

/// Calls one allow-listed server function and returns its raw seroval JSON.
/// Re-authenticates once from the Keychain if the session cookie expired.
pub async fn call(state: &State, name: &str, payload: Option<&str>) -> Result<String, String> {
    let method = ALLOWED.iter().find(|(n, _)| *n == name).map(|(_, m)| *m).ok_or("That action isn't supported.")?;
    let mut session = state.current().ok_or("Not connected.")?;
    let mut res = send(&state.http, &session, name, method, payload).await?;
    if expired(&res) {
        let stored = load(&session.origin).ok_or("Your session expired. Sign in again.")?;
        let cookie = login(&state.http, &session.origin, &stored.password).await?;
        save(&session.origin, &Stored { password: stored.password, cookie: Some(cookie.clone()) })?;
        session.cookie = cookie;
        state.set(Some(session.clone()));
        res = send(&state.http, &session, name, method, payload).await?;
    }
    let status = res.status();
    if status == StatusCode::FORBIDDEN {
        return Err("The server refused the request (403).".into());
    }
    if !status.is_success() && status != StatusCode::INTERNAL_SERVER_ERROR {
        return Err(format!("Server error (HTTP {}).", status.as_u16()));
    }
    if res.content_length().is_some_and(|n| n as usize > MAX_BODY) {
        return Err("The server response was too large.".into());
    }
    let body = res.text().await.map_err(|e| network_error(&e))?;
    if body.len() > MAX_BODY {
        return Err("The server response was too large.".into());
    }
    if !status.is_success() && !body.starts_with('{') {
        return Err(format!("Server error (HTTP {}).", status.as_u16()));
    }
    Ok(body)
}

#[tauri::command]
pub async fn rpc(state: tauri::State<'_, State>, name: String, payload: Option<String>) -> Result<String, String> {
    call(&state, &name, payload.as_deref()).await
}

/// Opens the optional `/api/events` server-sent-events stream. `None` when the
/// server doesn't offer one (or we're offline).
pub async fn open_events(state: &State) -> Option<reqwest::Response> {
    let s = state.current()?;
    let url = s.origin.join("/api/events").ok()?;
    let mut req = state.events.get(url).header(header::ACCEPT, "text/event-stream").header(header::ORIGIN, s.origin.as_str().trim_end_matches('/'));
    if !s.cookie.is_empty() {
        req = req.header(header::COOKIE, &s.cookie);
    }
    let res = req.send().await.ok()?;
    let is_stream = res.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).is_some_and(|c| c.starts_with("text/event-stream"));
    (res.status().is_success() && is_stream).then_some(res)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn function_ids_match_server_build() {
        // Captured from a production build of the server.
        assert_eq!(function_id("bridgeBootstrap"), "7e474d11c9a72ab5c74e7517d3964e0688598316d57a1c49f68eed04b0a35856");
    }

    #[test]
    fn origin_normalisation() {
        assert_eq!(normalize_origin("mail.example.com").unwrap().as_str(), "https://mail.example.com/");
        assert_eq!(normalize_origin(" https://mail.example.com/inbox?x=1 ").unwrap().as_str(), "https://mail.example.com/");
        assert_eq!(normalize_origin("http://127.0.0.1:8080").unwrap().as_str(), "http://127.0.0.1:8080/");
        assert!(normalize_origin("http://mail.example.com").is_err());
        assert!(normalize_origin("ftp://mail.example.com").is_err());
        assert!(normalize_origin("https://user:pw@mail.example.com").is_err());
        assert!(normalize_origin("").is_err());
    }

    #[test]
    fn extracts_only_the_session_cookie() {
        let mut h = header::HeaderMap::new();
        h.append(header::SET_COOKIE, "other=1; Path=/".parse().unwrap());
        h.append(header::SET_COOKIE, "gb_session=abc.def; Path=/; HttpOnly; Secure".parse().unwrap());
        assert_eq!(session_cookie(&h).as_deref(), Some("gb_session=abc.def"));
        let mut cleared = header::HeaderMap::new();
        cleared.append(header::SET_COOKIE, "gb_session=; Max-Age=0".parse().unwrap());
        assert_eq!(session_cookie(&cleared), None);
    }

    #[test]
    fn maps_login_errors() {
        assert_eq!(login_error("/login?e=wrong"), "That password didn't work.");
        assert_eq!(login_error("/login?e=rate&next=%2F"), "Too many attempts. Wait a minute and try again.");
        assert_eq!(login_error("/login"), "Sign-in failed.");
    }

    /// End-to-end against a running server (opt-in):
    /// LIVE_MAIL_URL=http://127.0.0.1:8091 LIVE_MAIL_PASSWORD=… cargo test live_ -- --nocapture
    #[tokio::test]
    async fn live_login_bootstrap_and_detect() {
        let (Ok(url), Ok(pw)) = (std::env::var("LIVE_MAIL_URL"), std::env::var("LIVE_MAIL_PASSWORD")) else { return };
        let state = State::new();
        let origin = normalize_origin(&url).unwrap();
        assert_eq!(login(&state.http, &origin, "definitely-wrong").await.unwrap_err(), "That password didn't work.");
        let cookie = login(&state.http, &origin, &pw).await.unwrap();
        assert!(cookie.starts_with("gb_session="));
        state.set(Some(Session { origin, cookie }));
        let body = call(&state, "bridgeBootstrap", Some(NULL_PAYLOAD)).await.unwrap();
        let data = crate::seroval::result_of(&body).unwrap();
        let mut seen = crate::watcher::inbound_ids(&data);
        assert!(!seen.is_empty());
        assert!(crate::watcher::detect(&data, &mut seen, crate::watcher::Scope::Inbox, "2026-06-01T12:00:00.000Z").is_empty());
        assert!(open_events(&state).await.is_none(), "server without /api/events falls back to polling");
        assert!(call(&state, "saveBotConnection", None).await.is_err(), "non-allow-listed functions are refused");
    }

    #[test]
    fn allowlist_has_no_settings_writers() {
        assert!(ALLOWED.iter().all(|(n, _)| !n.contains("BotConnection")));
    }
}
