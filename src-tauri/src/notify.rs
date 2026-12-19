//! Turns agent status transitions into OS notifications and taskbar attention.
use fl_core::{AgentEvent, AgentStatus};
use fl_store::Store;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, UserAttentionType};
use tauri_plugin_notification::NotificationExt;

pub fn on_agent_event(app: &AppHandle, store: &Arc<Store>, ev: AgentEvent) {
    // The UI renders status dots, toasts and plays sounds from this event.
    let _ = app.emit("agent:status", &ev);

    if !matches!(ev.status, AgentStatus::Review | AgentStatus::Attention) {
        return;
    }
    let Ok(settings) = store.settings() else { return };
    let n = &settings.notifications;
    if !n.enabled {
        return;
    }
    let wanted = match ev.status {
        AgentStatus::Review => n.on_done,
        AgentStatus::Attention => n.on_attention,
        _ => false,
    };
    if !wanted {
        return;
    }
    let win = app.get_webview_window("main");
    let focused = win.as_ref().and_then(|w| w.is_focused().ok()).unwrap_or(false);
    if n.only_when_unfocused && focused {
        return;
    }
    let ws_name = store.workspace(&ev.workspace_id).map(|w| w.name).unwrap_or_else(|_| "Workspace".into());
    let agent = ev.agent.clone().unwrap_or_else(|| "Agent".into());
    let (title, body) = match ev.status {
        AgentStatus::Attention => (format!("{ws_name} needs you"), ev.message.clone().unwrap_or_else(|| format!("{agent} is waiting for your input"))),
        _ => (format!("{ws_name} is ready for review"), ev.message.clone().unwrap_or_else(|| format!("{agent} finished"))),
    };
    let _ = app.notification().builder().title(title).body(body).show();
    if n.taskbar_badge {
        if let Some(w) = win {
            let _ = w.request_user_attention(Some(UserAttentionType::Informational));
        }
    }
}
