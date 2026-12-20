//! New-mail watcher: runs entirely inside the app, talking straight to the
//! user's own mailbox server. It only *reads* the stored mailbox
//! (`bridgeBootstrap`), which never wakes the bot — so watching mail costs
//! zero bot turns, scheduled jobs or API tokens. (`bridgeSync`, which does wake the
//! bot, is only ever sent when the user explicitly asks for it.)
//!
//! Delivery is instant two ways: an optional server-sent-events stream at
//! `/api/events` (used when a server provides one) pokes the watcher the moment
//! mail is ingested, and a lightweight poll (default 5 s, unchanged responses
//! are skipped by hash) covers servers without it. Focus/wake also polls now.

use crate::{seroval, session};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, Runtime, UserAttentionType};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::Notify;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    Primary,
    Inbox,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub enabled: bool,
    pub sound: bool,
    pub major: bool,
    pub scope: Scope,
    pub interval_secs: u64,
}

impl Default for Config {
    fn default() -> Self {
        Self { enabled: true, sound: true, major: true, scope: Scope::Inbox, interval_secs: 5 }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    pub thread_id: String,
    pub message_id: String,
    pub from_name: String,
    pub from_email: String,
    pub subject: String,
    pub snippet: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Update<'a> {
    notices: &'a [Notice],
    unread: usize,
    title: Option<String>,
    body: &'a str,
    major: bool,
    sound: bool,
}

pub struct Watcher {
    config: Mutex<Config>,
    poke: Notify,
    generation: AtomicU64,
    in_flight: AtomicBool,
    last_notified: Mutex<Option<(String, Instant)>>,
}

impl Watcher {
    pub fn new() -> Self {
        Self { config: Mutex::new(Config::default()), poke: Notify::new(), generation: AtomicU64::new(0), in_flight: AtomicBool::new(false), last_notified: Mutex::new(None) }
    }

    pub fn config(&self) -> Config {
        self.config.lock().map(|c| c.clone()).unwrap_or_default()
    }

    pub fn poke(&self) {
        self.poke.notify_one();
    }

    pub fn stop(&self) {
        self.generation.fetch_add(1, Ordering::SeqCst);
        self.poke.notify_one();
    }

    /// Thread to open when the user clicks a recent notification (app comes to front).
    pub fn take_recent_thread(&self) -> Option<String> {
        let mut g = self.last_notified.lock().ok()?;
        match g.take() {
            Some((id, at)) if at.elapsed() < Duration::from_secs(120) => Some(id),
            _ => None,
        }
    }
}

// ───────────────────────── pure mailbox logic (unit-tested)

fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

fn mine(data: &Value) -> HashSet<String> {
    let mut m: HashSet<String> = data["aliases"].as_array().into_iter().flatten().map(|a| s(a, "email").to_lowercase()).collect();
    let d = s(&data["settings"], "defaultFrom");
    if !d.is_empty() {
        m.insert(d.to_lowercase());
    }
    m
}

fn is_outbound(m: &Value, mine: &HashSet<String>) -> bool {
    match m.get("direction").and_then(Value::as_str) {
        Some("outbound") => true,
        Some(_) => false,
        None => mine.contains(&s(&m["from"], "email").to_lowercase()),
    }
}

/// UTC timestamp in the exact `Date.toISOString()` shape, so ISO strings compare lexicographically.
pub fn iso_now(ms: u128) -> String {
    let secs = (ms / 1000) as i64;
    let (days, rem) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(mo <= 2);
    format!("{y:04}-{mo:02}-{d:02}T{:02}:{:02}:{:02}.{:03}Z", rem / 3600, rem % 3600 / 60, rem % 60, ms % 1000)
}

fn in_inbox(t: &Value, now_iso: &str) -> bool {
    let snoozed = t.get("snoozeUntil").and_then(Value::as_str).is_some_and(|u| u > now_iso);
    let done = t.get("doneAt").and_then(Value::as_str).is_some_and(|d| !d.is_empty());
    s(t, "location") == "inbox" && !snoozed && !done
}

/// Every inbound message id currently in the mailbox. Seeds the watcher so
/// mail that was already there never notifies.
pub fn inbound_ids(data: &Value) -> HashSet<String> {
    let mine = mine(data);
    data["threads"].as_array().into_iter().flatten()
        .flat_map(|t| t["messages"].as_array().into_iter().flatten())
        .filter(|m| !is_outbound(m, &mine))
        .map(|m| s(m, "id").to_string())
        .collect()
}

/// New inbound mail worth a notification. Every inbound id is recorded in
/// `seen`, notifiable or not, so a thread moved to the inbox later stays quiet.
pub fn detect(data: &Value, seen: &mut HashSet<String>, scope: Scope, now_iso: &str) -> Vec<Notice> {
    let mine = mine(data);
    let mut out = Vec::new();
    for t in data["threads"].as_array().into_iter().flatten() {
        let eligible = in_inbox(t, now_iso)
            && !t.get("muted").and_then(Value::as_bool).unwrap_or(false)
            && (scope == Scope::Inbox || s(t, "category") == "primary");
        for m in t["messages"].as_array().into_iter().flatten() {
            if is_outbound(m, &mine) {
                continue;
            }
            let id = s(m, "id");
            if id.is_empty() || !seen.insert(id.to_string()) || !eligible {
                continue;
            }
            let from = &m["from"];
            out.push(Notice {
                thread_id: s(t, "id").to_string(),
                message_id: id.to_string(),
                from_name: s(from, "name").to_string(),
                from_email: s(from, "email").to_string(),
                subject: { let x = s(m, "subject"); if x.is_empty() { s(t, "subject") } else { x } }.to_string(),
                snippet: snippet(s(m, "body"), 140),
            });
        }
    }
    out
}

pub fn unread_count(data: &Value, now_iso: &str) -> usize {
    data["threads"].as_array().into_iter().flatten()
        .filter(|t| in_inbox(t, now_iso) && t.get("unread").and_then(Value::as_bool).unwrap_or(false) && !t["messages"].as_array().is_none_or(|m| m.is_empty()))
        .count()
}

pub fn snippet(body: &str, max: usize) -> String {
    let text = body.lines().filter(|l| !l.trim_start().starts_with('>')).collect::<Vec<_>>().join(" ");
    let squashed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if squashed.chars().count() > max {
        squashed.chars().take(max - 1).collect::<String>() + "…"
    } else {
        squashed
    }
}

/// One alert per batch: a single message names its sender, several are summarised.
pub fn summarize(n: &[Notice]) -> Option<(String, String)> {
    let who = |x: &Notice| if x.from_name.is_empty() { x.from_email.clone() } else { x.from_name.clone() };
    match n {
        [] => None,
        [one] => Some((who(one), if one.snippet.is_empty() { one.subject.clone() } else { format!("{}\n{}", one.subject, one.snippet) })),
        many => {
            let mut names: Vec<String> = Vec::new();
            for x in many {
                let w = who(x);
                if !names.contains(&w) {
                    names.push(w);
                }
            }
            let body = match names.len() {
                1 => format!("From {}", names[0]),
                2 => format!("From {} and {}", names[0], names[1]),
                k => format!("From {}, {} and {} more", names[0], names[1], k - 2),
            };
            Some((format!("{} new messages", many.len()), body))
        }
    }
}

// ───────────────────────── side effects

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

pub fn set_badge<R: Runtime>(app: &AppHandle<R>, count: usize) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_badge_count(if count == 0 { None } else { Some(count as i64) });
    }
}

/// Native alert: banner + sound, and with "major" on, the Dock icon keeps
/// bouncing until the app is focused.
pub fn alert<R: Runtime>(app: &AppHandle<R>, cfg: &Config, title: &str, body: &str, thread_id: Option<&str>) {
    if !cfg.enabled {
        return;
    }
    let mut b = app.notification().builder().title(title).body(body);
    if cfg.sound {
        b = b.sound("default");
    }
    let _ = b.show();
    if let Some(id) = thread_id {
        if let Ok(mut g) = app.state::<Watcher>().last_notified.lock() {
            *g = Some((id.to_string(), Instant::now()));
        }
    }
    if cfg.major {
        if let Some(w) = app.get_webview_window("main") {
            if !w.is_focused().unwrap_or(false) {
                let _ = w.request_user_attention(Some(UserAttentionType::Critical));
            }
        }
    }
}

/// Fastest allowed background beat (Settings offers 3s to 30s; 5s by default).
pub const MIN_INTERVAL_SECS: u64 = 3;

/// What one changed poll produces: new-mail notices, their summary and the unread count.
pub struct Step {
    pub notices: Vec<Notice>,
    pub summary: Option<(String, String)>,
    pub unread: usize,
}

/// Pure hot path for a changed response; the first call only seeds the seen set.
pub fn process(body: &str, seen: &mut Option<HashSet<String>>, scope: Scope) -> Option<Step> {
    let data = seroval::result_of(body).ok()?;
    let now = iso_now(now_ms());
    let notices = match seen.as_mut() {
        None => {
            *seen = Some(inbound_ids(&data));
            Vec::new()
        }
        Some(s) => detect(&data, s, scope, &now),
    };
    let unread = unread_count(&data, &now);
    let summary = summarize(&notices);
    Some(Step { notices, summary, unread })
}

fn digest(body: &str) -> [u8; 32] {
    Sha256::digest(body.as_bytes()).into()
}

/// Starts (or restarts) the watcher for the current session.
pub fn start<R: Runtime>(app: AppHandle<R>) {
    let w = app.state::<Watcher>();
    let gen = w.generation.fetch_add(1, Ordering::SeqCst) + 1;
    tauri::async_runtime::spawn(poll_loop(app.clone(), gen));
    tauri::async_runtime::spawn(events_loop(app, gen));
}

async fn poll_loop<R: Runtime>(app: AppHandle<R>, gen: u64) {
    let mut seen: Option<HashSet<String>> = None;
    let mut last: Option<[u8; 32]> = None;
    let mut failures = 0u32;
    loop {
        let (live, cfg) = {
            let w = app.state::<Watcher>();
            (w.generation.load(Ordering::SeqCst) == gen, w.config())
        };
        if !live {
            break;
        }
        // Never overlap syncs: a restarted loop waits for the previous request to finish.
        let w = app.state::<Watcher>();
        let result = if w.in_flight.swap(true, Ordering::AcqRel) {
            None
        } else {
            let r = session::call(&app.state::<session::State>(), "bridgeBootstrap", Some(session::NULL_PAYLOAD)).await;
            w.in_flight.store(false, Ordering::Release);
            Some(r)
        };
        match result {
            Some(Ok(body)) => {
                failures = 0;
                // Unchanged mailbox: one hash of the raw bytes, no parse, no IPC, no redraw.
                let h = digest(&body);
                if last != Some(h) {
                    last = Some(h);
                    if let Some(step) = process(&body, &mut seen, cfg.scope) {
                        // Fire everything at once: native banner first, then the UI event and the badge.
                        if let Some((title, text)) = &step.summary {
                            alert(&app, &cfg, title, text, step.notices.last().map(|n| n.thread_id.as_str()));
                        }
                        let update = Update { notices: &step.notices, unread: step.unread, title: step.summary.as_ref().map(|s| s.0.clone()), body: &body, major: cfg.major, sound: cfg.sound };
                        let _ = app.emit(if step.notices.is_empty() { "mail:updated" } else { "mail:new-messages" }, &update);
                        set_badge(&app, step.unread);
                    }
                }
            }
            Some(Err(_)) => failures = failures.saturating_add(1),
            None => {
                // Another sync is mid-flight; check back almost immediately instead of a full beat.
                tokio::time::sleep(Duration::from_millis(200)).await;
                continue;
            }
        }
        // Back off on errors (offline, server down) up to a minute; otherwise the configured beat.
        let base = cfg.interval_secs.clamp(MIN_INTERVAL_SECS, 300);
        let wait = if failures == 0 { base } else { (base << failures.min(4)).min(60) };
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_secs(wait)) => {}
            _ = w.poke.notified() => {}
        }
    }
}

/// Optional push: if the server streams `text/event-stream` at /api/events,
/// any event pokes the poller immediately. Servers without it cost one 404 every 10 minutes.
async fn events_loop<R: Runtime>(app: AppHandle<R>, gen: u64) {
    let mut backoff = 2u64;
    loop {
        if app.state::<Watcher>().generation.load(Ordering::SeqCst) != gen {
            break;
        }
        let wait = match session::open_events(&app.state::<session::State>()).await {
            Some(mut res) => {
                backoff = 2;
                while let Ok(Some(chunk)) = res.chunk().await {
                    if app.state::<Watcher>().generation.load(Ordering::SeqCst) != gen {
                        return;
                    }
                    if chunk.windows(5).any(|w| w == b"data:") {
                        app.state::<Watcher>().poke();
                    }
                }
                2
            }
            None => {
                backoff = (backoff * 2).min(600);
                if backoff < 600 { backoff } else { 600 }
            }
        };
        tokio::time::sleep(Duration::from_secs(wait)).await;
    }
}

// ───────────────────────── commands

#[tauri::command]
pub fn watcher_configure(watcher: tauri::State<'_, Watcher>, config: Config) {
    if let Ok(mut c) = watcher.config.lock() {
        *c = config;
    }
    watcher.poke();
}

#[tauri::command]
pub fn watcher_poke(watcher: tauri::State<'_, Watcher>) {
    watcher.poke();
}

/// Fires a native notification. Used for the Settings test button and for
/// Demo Mode's simulated mail (which has no server to watch).
#[tauri::command]
pub fn notify_local<R: Runtime>(app: AppHandle<R>, title: String, body: String, thread_id: Option<String>, config: Option<Config>) {
    let cfg = config.unwrap_or_else(|| app.state::<Watcher>().config());
    alert(&app, &Config { enabled: true, ..cfg }, &title, &body, thread_id.as_deref());
}

#[tauri::command]
pub fn set_badge_count<R: Runtime>(app: AppHandle<R>, count: usize) {
    set_badge(&app, count);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const NOW: &str = "2026-06-01T12:00:00.000Z";

    fn msg(id: &str, from: &str, dir: Option<&str>) -> Value {
        json!({ "id": id, "from": { "name": from.split('@').next().unwrap(), "email": from }, "subject": format!("About {id}"), "body": "Hello there\n> quoted", "direction": dir })
    }

    fn mailbox(threads: Vec<Value>) -> Value {
        json!({ "threads": threads, "aliases": [{ "email": "you@example.com", "tag": null, "name": "You" }], "settings": { "defaultFrom": "you@example.com" } })
    }

    fn thread(id: &str, msgs: Vec<Value>) -> Value {
        json!({ "id": id, "subject": id, "location": "inbox", "category": "primary", "muted": false, "unread": true, "snoozeUntil": null, "messages": msgs })
    }

    #[test]
    fn bootstrap_seeds_without_notifying() {
        let d = mailbox(vec![thread("t1", vec![msg("m1", "alex@example.com", None)])]);
        let mut seen = inbound_ids(&d);
        assert!(detect(&d, &mut seen, Scope::Inbox, NOW).is_empty());
    }

    #[test]
    fn new_inbound_message_notifies_with_details() {
        let mut seen = inbound_ids(&mailbox(vec![]));
        let d = mailbox(vec![thread("t1", vec![msg("m1", "maya@acme.test", Some("inbound"))])]);
        let n = detect(&d, &mut seen, Scope::Inbox, NOW);
        assert_eq!(n.len(), 1);
        assert_eq!(n[0].thread_id, "t1");
        assert_eq!(n[0].from_email, "maya@acme.test");
        assert_eq!(n[0].subject, "About m1");
        assert_eq!(n[0].snippet, "Hello there");
        assert!(detect(&d, &mut seen, Scope::Inbox, NOW).is_empty(), "deduplicated on the next poll");
    }

    #[test]
    fn quiet_for_sent_muted_snoozed_trash_spam_and_scope() {
        let mut seen = HashSet::new();
        let mut muted = thread("muted", vec![msg("a", "x@example.com", None)]);
        muted["muted"] = json!(true);
        let mut snoozed = thread("snoozed", vec![msg("b", "x@example.com", None)]);
        snoozed["snoozeUntil"] = json!("2026-06-02T08:00:00.000Z");
        let mut trash = thread("trash", vec![msg("c", "x@example.com", None)]);
        trash["location"] = json!("trash");
        let mut spam = thread("spam", vec![msg("d", "x@example.com", None)]);
        spam["location"] = json!("spam");
        let mut promo = thread("promo", vec![msg("e", "x@example.com", None)]);
        promo["category"] = json!("promotions");
        let sent = thread("sent", vec![msg("f", "you@example.com", None), msg("g", "x@example.com", Some("outbound"))]);
        let d = mailbox(vec![muted, snoozed, trash, spam, promo.clone(), sent]);
        assert!(detect(&d, &mut seen, Scope::Primary, NOW).is_empty());
        assert!(seen.contains("e") && !seen.contains("f"), "ineligible inbound is still marked seen");
        let mut fresh = HashSet::new();
        assert_eq!(detect(&mailbox(vec![promo]), &mut fresh, Scope::Inbox, NOW).len(), 1, "All Inbox includes other categories");
    }

    #[test]
    fn expired_snooze_counts_as_inbox() {
        let mut t = thread("t", vec![msg("m", "x@example.com", None)]);
        t["snoozeUntil"] = json!("2026-05-01T00:00:00.000Z");
        assert_eq!(detect(&mailbox(vec![t]), &mut HashSet::new(), Scope::Inbox, NOW).len(), 1);
    }

    #[test]
    fn batches_and_badges() {
        let d = mailbox(vec![
            thread("t1", vec![msg("m1", "alex@example.com", None), msg("m2", "alex@example.com", None)]),
            thread("t2", vec![msg("m3", "maya@acme.test", None)]),
            thread("t3", vec![msg("m4", "sam@northwind.example", None)]),
        ]);
        let n = detect(&d, &mut HashSet::new(), Scope::Inbox, NOW);
        assert_eq!(n.len(), 4);
        let (title, body) = summarize(&n).unwrap();
        assert_eq!(title, "4 new messages");
        assert_eq!(body, "From alex, maya and 1 more");
        assert_eq!(summarize(&n[..1]).unwrap().0, "alex");
        assert_eq!(summarize(&[]), None);
        let mut read = d.clone();
        read["threads"][0]["unread"] = json!(false);
        assert_eq!(unread_count(&d, NOW), 3);
        assert_eq!(unread_count(&read, NOW), 2);
    }

    #[test]
    fn iso_clock_matches_javascript() {
        assert_eq!(iso_now(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(iso_now(1_780_315_200_123), "2026-06-01T12:00:00.123Z");
        assert_eq!(iso_now(951_782_400_000), "2000-02-29T00:00:00.000Z");
    }

    #[test]
    fn config_defaults_are_instant_and_loud() {
        let c: Config = serde_json::from_str("{}").unwrap();
        assert!(c.enabled && c.sound && c.major);
        assert_eq!(c.interval_secs, 5);
        assert_eq!(c.scope, Scope::Inbox);
    }

    #[test]
    fn real_server_payload_feeds_the_watcher() {
        let data = seroval::result_of(include_str!("../fixtures/bootstrap-sample.json")).unwrap();
        let mut seen = inbound_ids(&data);
        assert!(!seen.is_empty());
        assert!(detect(&data, &mut seen, Scope::Inbox, NOW).is_empty());
    }

    #[test]
    fn hot_path_is_fast() {
        let body = include_str!("../fixtures/bootstrap-sample.json");
        // Unchanged poll: hashing the raw bytes is the only work done.
        let n = 2_000;
        let t = Instant::now();
        let mut h = digest(body);
        for _ in 0..n {
            h = digest(std::hint::black_box(body));
        }
        let unchanged = t.elapsed() / n;
        assert_eq!(h, digest(body));
        // Changed poll: decode, diff, summarize and count unread.
        let mut seen = None;
        assert!(process(body, &mut seen, Scope::Inbox).unwrap().notices.is_empty());
        let t = Instant::now();
        for _ in 0..200 {
            let mut fresh = Some(HashSet::new());
            let step = process(std::hint::black_box(body), &mut fresh, Scope::Inbox).unwrap();
            assert!(!step.notices.is_empty());
        }
        let changed = t.elapsed() / 200;
        println!("hot path ({} B body): unchanged poll {:?}, new-mail detection {:?}", body.len(), unchanged, changed);
        // Generous bounds so slow CI machines and debug builds still pass.
        assert!(unchanged < Duration::from_millis(2), "unchanged poll took {unchanged:?}");
        assert!(changed < Duration::from_millis(20), "detection took {changed:?}");
    }
}
