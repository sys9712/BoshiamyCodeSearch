use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    image::Image,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_positioner::{Position, WindowExt};

const TRAY_WINDOW_LABEL: &str = "tray";
const STANDALONE_WINDOW_LABEL: &str = "standalone";

#[derive(Debug, Default)]
pub struct AppState {
    pub pinned: AtomicBool,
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

fn show_tray_window(app: &AppHandle) {
    let Some(win) = app.get_webview_window(TRAY_WINDOW_LABEL) else {
        return;
    };
    // Linux Wayland 可能無法取得 Tray 座標，失敗時退回右上角定位
    if win.move_window(Position::TrayCenter).is_err() {
        let _ = win.move_window(Position::TopRight);
    }
    let _ = win.show();
    let _ = win.set_focus();
    let _ = win.emit("boshiamy://shown", ());
}

fn toggle_tray_window(app: &AppHandle) {
    let Some(win) = app.get_webview_window(TRAY_WINDOW_LABEL) else {
        return;
    };
    if win.is_visible().unwrap_or(false) {
        let _ = win.hide();
    } else {
        show_tray_window(app);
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

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show_tray", "顯示查碼視窗", true, None::<&str>)?;
    let standalone_item =
        MenuItem::with_id(app, "open_standalone", "開啟獨立視窗", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "結束", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &standalone_item, &quit_item])?;

    let tray_icon = Image::from_bytes(include_bytes!("../icons/tray.png"))?;

    let builder = TrayIconBuilder::with_id("main-tray")
        .icon(tray_icon)
        .tooltip("嘸蝦米查碼")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show_tray" => show_tray_window(app),
            "open_standalone" => show_standalone_window(app, None),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            tauri_plugin_positioner::on_tray_event(tray.app_handle(), &event);
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_tray_window(tray.app_handle());
            }
        });

    #[cfg(target_os = "macos")]
    let builder = builder.icon_as_template(true);

    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            match StartupMode::from_args(args) {
                StartupMode::TrayOnly => show_tray_window(app),
                StartupMode::Standalone => show_standalone_window(app, None),
            }
        }))
        .plugin(tauri_plugin_positioner::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![
            set_tray_pinned,
            hide_tray_window,
            open_standalone
        ])
        .on_window_event(|window, event| {
            match (window.label(), event) {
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
            }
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
        .expect("error while running BoshiamyAp");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_startup_mode_from_args() {
        assert_eq!(StartupMode::from_args::<[&str; 0], _>([]), StartupMode::Standalone);
        assert_eq!(StartupMode::from_args(["--standalone"]), StartupMode::Standalone);
        assert_eq!(StartupMode::from_args(["--tray"]), StartupMode::TrayOnly);
        assert_eq!(
            StartupMode::from_args(["boshiamy-ap", "--tray"]),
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
}
