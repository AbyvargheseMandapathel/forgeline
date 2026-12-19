use super::blocking;
use crate::state::AppState;
use fl_core::{Result, Settings};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_autostart::ManagerExt;

#[tauri::command]
pub async fn settings_get(app: AppHandle) -> Result<Settings> {
    blocking(app, |s| s.store.settings()).await
}

#[tauri::command]
pub async fn settings_set(app: AppHandle, settings: Settings) -> Result<Settings> {
    let a = app.clone();
    let st = blocking(app, move |s| {
        s.store.set_settings(&settings)?;
        Ok(settings)
    })
    .await?;
    // Keep the OS login item in sync.
    let auto = a.autolaunch();
    let _ = if st.launch_at_login { auto.enable() } else { auto.disable() };
    let _ = a.emit("settings:changed", &st);
    Ok(st)
}

/// Small persisted JSON blobs owned by the UI (pane layouts, panel sizes, ...).
#[tauri::command]
pub fn kv_get(state: State<'_, AppState>, key: String) -> Result<Option<String>> {
    state.store.kv_get(&key)
}

#[tauri::command]
pub fn kv_set(state: State<'_, AppState>, key: String, value: String) -> Result<()> {
    state.store.kv_set(&key, &value)
}

#[tauri::command]
pub fn kv_delete(state: State<'_, AppState>, key: String) -> Result<()> {
    state.store.kv_delete(&key)
}
