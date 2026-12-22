#[cfg(desktop)]
mod desktop {
    use serde::{Deserialize, Serialize};
    use std::{
        sync::{
            atomic::{AtomicBool, Ordering},
            Mutex,
        },
        time::Instant,
    };
    use tauri::{
        image::Image,
        menu::{Menu, MenuItem},
        tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
        AppHandle, Emitter, Manager, PhysicalPosition, State, WindowEvent,
    };
    use tauri_plugin_autostart::{MacosLauncher, ManagerExt as AutostartExt};
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    use tauri_plugin_positioner::{Position, WindowExt};

    const TRAY_WINDOW_LABEL: &str = "tray";
    const STANDALONE_WINDOW_LABEL: &str = "standalone";
    const DOUBLE_CLICK_GUARD_MS: u128 = 450;

    #[derive(Debug, Default)]
    pub struct AppState {
        pub pinned: AtomicBool,
        pub last_tray_show: Mutex<Option<Instant>>,
        pub active_shortcut: Mutex<Option<String>>,
    }

    #[derive(Debug, Clone, Serialize, Deserialize)]
    #[serde(rename_all = "camelCase")]
    pub struct PreferencesSyncPayload {
        #[serde(skip_serializing_if = "Option::is_none")]
        pub theme: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        pub zhuyin_layout: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        pub auto_clipboard: Option<bool>,
        #[serde(skip_serializing_if = "Option::is_none")]
        pub global_shortcut: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        pub favorites: Option<Vec<String>>,
        #[serde(skip_serializing_if = "Option::is_none")]
        pub history: Option<Vec<String>>,
    }

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum StartupMode {
        Standalone,
        TrayOnly,
    }

    impl StartupMode {
        pub fn from_args<I, S>(args: I) -> Self
        where
            I: IntoIterator<Item = S>,
            S: AsRef<str>,
        {
            for arg in args {
                if arg.as_ref() == "--tray" {
                    return Self::TrayOnly;
                }
            }
            Self::Standalone
        }
    }

    /// 防止連點兩下（雙擊）時第一下開啟視窗、第二下立即將視窗隱藏。
    pub fn should_hide_on_toggle(visible: bool, last_show: Option<Instant>, now: Instant) -> bool {
        if !visible {
            return false;
        }
        match last_show {
            Some(prev) => now.saturating_duration_since(prev).as_millis() >= DOUBLE_CLICK_GUARD_MS,
            None => true,
        }
    }

    /// 當 Linux ksni 未提供 rect 但有提供點擊座標時，依螢幕範圍貼齊工具列定位。
    #[allow(clippy::too_many_arguments)]
    pub fn clamp_tray_position(
        click_x: f64,
        click_y: f64,
        win_w: f64,
        win_h: f64,
        mon_x: f64,
        mon_y: f64,
        mon_w: f64,
        mon_h: f64,
    ) -> (i32, i32) {
        let margin = 8.0;
        let x = (click_x - win_w / 2.0).clamp(mon_x, (mon_x + mon_w - win_w).max(mon_x));
        let raw_y = if click_y < mon_y + mon_h / 2.0 {
            click_y + margin
        } else {
            click_y - win_h - margin
        };
        let y = raw_y.clamp(mon_y, (mon_y + mon_h - win_h).max(mon_y));
        (x.round() as i32, y.round() as i32)
    }

    fn rect_has_size(rect: Option<tauri::Rect>) -> bool {
        let Some(r) = rect else { return false };
        let size = r.size.to_physical::<f64>(1.0);
        size.width > 0.0 && size.height > 0.0
    }

    fn set_macos_accessory(app: &AppHandle, accessory: bool) {
        #[cfg(target_os = "macos")]
        {
            let policy = if accessory {
                tauri::ActivationPolicy::Accessory
            } else {
                tauri::ActivationPolicy::Regular
            };
            let _ = app.set_activation_policy(policy);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, accessory);
    }

    fn show_tray_window(
        app: &AppHandle,
        click_pos: Option<PhysicalPosition<f64>>,
        rect: Option<tauri::Rect>,
    ) {
        let Some(win) = app.get_webview_window(TRAY_WINDOW_LABEL) else {
            return;
        };

        if rect_has_size(rect) {
            if win.move_window(Position::TrayCenter).is_err() {
                let _ = win.move_window(Position::TopRight);
            }
        } else if let Some(pos) = click_pos.filter(|p| p.x > 0.0 || p.y > 0.0) {
            let monitor = win
                .current_monitor()
                .ok()
                .flatten()
                .or_else(|| win.primary_monitor().ok().flatten());
            if let (Some(mon), Ok(win_size)) = (monitor, win.outer_size()) {
                let mon_pos = mon.position();
                let mon_size = mon.size();
                let (x, y) = clamp_tray_position(
                    pos.x,
                    pos.y,
                    win_size.width as f64,
                    win_size.height as f64,
                    mon_pos.x as f64,
                    mon_pos.y as f64,
                    mon_size.width as f64,
                    mon_size.height as f64,
                );
                let _ = win.set_position(PhysicalPosition::new(x, y));
            } else {
                let _ = win.move_window(Position::TopRight);
            }
        } else {
            let _ = win.move_window(Position::TopRight);
        }

        let _ = win.show();
        let _ = win.set_focus();
        let _ = win.emit("boshiamy://shown", ());
        if let Ok(mut last) = app.state::<AppState>().last_tray_show.lock() {
            *last = Some(Instant::now());
        }
    }

    fn toggle_tray_window_at(
        app: &AppHandle,
        click_pos: Option<PhysicalPosition<f64>>,
        rect: Option<tauri::Rect>,
    ) {
        let Some(win) = app.get_webview_window(TRAY_WINDOW_LABEL) else {
            return;
        };
        let visible = win.is_visible().unwrap_or(false);
        let last_show = app
            .state::<AppState>()
            .last_tray_show
            .lock()
            .ok()
            .and_then(|g| *g);
        if should_hide_on_toggle(visible, last_show, Instant::now()) {
            let _ = win.hide();
        } else {
            show_tray_window(app, click_pos, rect);
        }
    }

    fn show_standalone_window(app: &AppHandle, query: Option<String>) {
        if let Some(tray) = app.get_webview_window(TRAY_WINDOW_LABEL) {
            let _ = tray.hide();
        }
        set_macos_accessory(app, false);
        if let Some(win) = app.get_webview_window(STANDALONE_WINDOW_LABEL) {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
            if let Some(q) = query.filter(|s| !s.is_empty()) {
                let _ = win.emit("boshiamy://set-query", q);
            }
        }
    }

    #[tauri::command]
    fn set_tray_pinned(state: State<'_, AppState>, pinned: bool) {
        state.pinned.store(pinned, Ordering::Relaxed);
    }

    #[tauri::command]
    fn hide_tray_window(app: AppHandle) {
        if let Some(win) = app.get_webview_window(TRAY_WINDOW_LABEL) {
            let _ = win.hide();
        }
    }

    #[tauri::command]
    fn open_standalone(app: AppHandle, query: Option<String>) {
        show_standalone_window(&app, query);
    }

    #[tauri::command]
    fn sync_preferences(app: AppHandle, payload: PreferencesSyncPayload) {
        let _ = app.emit("boshiamy://prefs-changed", payload);
    }

    #[tauri::command]
    fn set_global_shortcut(
        app: AppHandle,
        state: State<'_, AppState>,
        shortcut: Option<String>,
    ) -> Result<Option<String>, String> {
        let normalized = shortcut
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let mut active = state
            .active_shortcut
            .lock()
            .map_err(|_| "shortcut state lock failed".to_string())?;

        // 避免 tray 與 standalone 雙視窗啟動時重複註冊相同快捷鍵造成衝突
        if *active == normalized {
            return Ok(active.clone());
        }

        let gs = app.global_shortcut();
        let _ = gs.unregister_all();

        match normalized {
            None => {
                *active = None;
                Ok(None)
            }
            Some(code) => {
                gs.on_shortcut(code.as_str(), |app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        toggle_tray_window_at(app, None, None);
                    }
                })
                .map_err(|e| {
                    *active = None;
                    e.to_string()
                })?;
                *active = Some(code.clone());
                Ok(Some(code))
            }
        }
    }

    #[tauri::command]
    fn get_autostart(app: AppHandle) -> Result<bool, String> {
        app.autolaunch().is_enabled().map_err(|e| e.to_string())
    }

    #[tauri::command]
    fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
        let manager = app.autolaunch();
        if enabled {
            manager.enable().map_err(|e| e.to_string())?;
        } else {
            manager.disable().map_err(|e| e.to_string())?;
        }
        manager.is_enabled().map_err(|e| e.to_string())
    }

    fn build_tray(app: &AppHandle) -> tauri::Result<()> {
        let show_item = MenuItem::with_id(app, "show_tray", "顯示查蝦米", true, None::<&str>)?;
        let standalone_item =
            MenuItem::with_id(app, "open_standalone", "開啟獨立視窗", true, None::<&str>)?;
        let quit_item = MenuItem::with_id(app, "quit", "結束", true, None::<&str>)?;
        let menu = Menu::with_items(app, &[&show_item, &standalone_item, &quit_item])?;

        let tray_icon = Image::from_bytes(include_bytes!("../icons/tray.png"))?;

        TrayIconBuilder::with_id("main-tray")
            .icon(tray_icon)
            .tooltip("查蝦米")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| match event.id().as_ref() {
                "show_tray" => show_tray_window(app, None, None),
                "open_standalone" => show_standalone_window(app, None),
                "quit" => app.exit(0),
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                tauri_plugin_positioner::on_tray_event(tray.app_handle(), &event);
                match event {
                    TrayIconEvent::DoubleClick {
                        button: MouseButton::Left,
                        position,
                        rect,
                        ..
                    } => {
                        show_tray_window(tray.app_handle(), Some(position), Some(rect));
                    }
                    TrayIconEvent::Click {
                        button: MouseButton::Left | MouseButton::Middle,
                        button_state: MouseButtonState::Up,
                        position,
                        rect,
                        ..
                    } => {
                        toggle_tray_window_at(tray.app_handle(), Some(position), Some(rect));
                    }
                    _ => {}
                }
            })
            .build(app)?;
        Ok(())
    }

    pub fn run() {
        tauri::Builder::default()
            .manage(AppState::default())
            .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
                match StartupMode::from_args(args) {
                    StartupMode::TrayOnly => show_tray_window(app, None, None),
                    StartupMode::Standalone => show_standalone_window(app, None),
                }
            }))
            .plugin(tauri_plugin_positioner::init())
            .plugin(tauri_plugin_clipboard_manager::init())
            .plugin(tauri_plugin_global_shortcut::Builder::new().build())
            .plugin(tauri_plugin_autostart::init(
                MacosLauncher::LaunchAgent,
                Some(vec!["--tray"]),
            ))
            .invoke_handler(tauri::generate_handler![
                set_tray_pinned,
                hide_tray_window,
                open_standalone,
                sync_preferences,
                set_global_shortcut,
                get_autostart,
                set_autostart
            ])
            .on_window_event(|window, event| match (window.label(), event) {
                (TRAY_WINDOW_LABEL, WindowEvent::Focused(false)) => {
                    let state = window.state::<AppState>();
                    if !state.pinned.load(Ordering::Relaxed) {
                        let _ = window.hide();
                    }
                }
                (TRAY_WINDOW_LABEL, WindowEvent::CloseRequested { api, .. }) => {
                    api.prevent_close();
                    let _ = window.hide();
                }
                (STANDALONE_WINDOW_LABEL, WindowEvent::CloseRequested { api, .. }) => {
                    api.prevent_close();
                    let _ = window.hide();
                    set_macos_accessory(window.app_handle(), true);
                }
                _ => {}
            })
            .setup(|app| {
                build_tray(app.handle())?;
                let mode = StartupMode::from_args(std::env::args().skip(1));
                match mode {
                    StartupMode::TrayOnly => {
                        set_macos_accessory(app.handle(), true);
                    }
                    StartupMode::Standalone => {
                        show_standalone_window(app.handle(), None);
                    }
                }
                Ok(())
            })
            .run(tauri::generate_context!())
            .expect("error while running BCSapp");
    }
}

#[cfg(desktop)]
pub use desktop::{clamp_tray_position, should_hide_on_toggle, AppState, StartupMode};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    desktop::run();

    #[cfg(mobile)]
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .run(tauri::generate_context!())
        .expect("error while running BCSapp on mobile");
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};

    #[test]
    fn parses_startup_mode_from_args() {
        assert_eq!(
            StartupMode::from_args::<[&str; 0], _>([]),
            StartupMode::Standalone
        );
        assert_eq!(
            StartupMode::from_args(["--standalone"]),
            StartupMode::Standalone
        );
        assert_eq!(StartupMode::from_args(["--tray"]), StartupMode::TrayOnly);
        assert_eq!(
            StartupMode::from_args(["bcsapp", "--tray"]),
            StartupMode::TrayOnly
        );
    }

    #[test]
    fn app_state_toggles_pin_flag() {
        let state = AppState::default();
        assert!(!state.pinned.load(Ordering::Relaxed));
        state.pinned.store(true, Ordering::Relaxed);
        assert!(state.pinned.load(Ordering::Relaxed));
        state.pinned.store(false, Ordering::Relaxed);
        assert!(!state.pinned.load(Ordering::Relaxed));
    }

    #[test]
    fn double_click_guard_prevents_immediate_hide() {
        let now = Instant::now();
        assert!(!should_hide_on_toggle(false, None, now));
        assert!(should_hide_on_toggle(true, None, now));
        assert!(!should_hide_on_toggle(
            true,
            Some(now),
            now + Duration::from_millis(200)
        ));
        assert!(should_hide_on_toggle(
            true,
            Some(now),
            now + Duration::from_millis(500)
        ));
    }

    #[test]
    fn clamps_tray_position_for_560x640_window() {
        assert_eq!(
            clamp_tray_position(1900.0, 24.0, 560.0, 640.0, 0.0, 0.0, 1920.0, 1080.0),
            (1360, 32)
        );
        assert_eq!(
            clamp_tray_position(1800.0, 1060.0, 560.0, 640.0, 0.0, 0.0, 1920.0, 1080.0),
            (1360, 412)
        );
        assert_eq!(
            clamp_tray_position(10.0, 20.0, 560.0, 640.0, 0.0, 0.0, 1920.0, 1080.0),
            (0, 28)
        );
    }
}
