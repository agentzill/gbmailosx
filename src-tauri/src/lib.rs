mod menu;
mod seroval;
mod session;
mod watcher;

use tauri::{Emitter, Manager, WindowEvent};

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .manage(session::State::new())
        .manage(watcher::Watcher::new())
        .menu(menu::build)
        .on_menu_event(menu::forward)
        .on_window_event(|window, event| match event {
            // Mail apps keep running when the window closes, so new mail still notifies.
            WindowEvent::CloseRequested { api, .. } if cfg!(target_os = "macos") => {
                api.prevent_close();
                let _ = window.hide();
            }
            // Coming to the front (e.g. clicking a notification) checks mail now
            // and opens the thread that was just announced.
            WindowEvent::Focused(true) => {
                let w = window.state::<watcher::Watcher>();
                w.poke();
                if let Some(id) = w.take_recent_thread() {
                    let _ = window.emit("mail:open-thread", id);
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            session::session_connect,
            session::session_restore,
            session::session_disconnect,
            session::rpc,
            watcher::watcher_configure,
            watcher::watcher_poke,
            watcher::notify_local,
            watcher::set_badge_count,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build the application");

    app.run(|_handle, _event| {
        // Clicking the Dock icon brings the hidden window back.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            if let Some(w) = _handle.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }
    });
}
