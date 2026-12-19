use crate::state::AppState;
use fl_core::AgentStatus;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Open Forgeline", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &sep, &quit])?;
    let mut b = TrayIconBuilder::with_id("main")
        .tooltip("Forgeline")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| match ev.id.as_ref() {
            "show" => show_main(app),
            "quit" => {
                app.state::<AppState>().pty.kill_all();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    b.build(app)?;
    Ok(())
}

/// Update the tray tooltip with how many workspaces need attention.
pub fn refresh_tooltip(app: &AppHandle) {
    let state = app.state::<AppState>();
    let snap = state.hub.snapshot();
    let attention = snap.iter().filter(|e| e.status == AgentStatus::Attention).count();
    let review = snap.iter().filter(|e| e.status == AgentStatus::Review).count();
    let working = snap.iter().filter(|e| e.status == AgentStatus::Working).count();
    let tip = if attention + review + working == 0 {
        "Forgeline".to_string()
    } else {
        format!("Forgeline — {working} working · {review} ready · {attention} need you")
    };
    if let Some(t) = app.tray_by_id("main") {
        let _ = t.set_tooltip(Some(tip));
    }
}
