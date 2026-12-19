use super::blocking;
use crate::services::terminals::{self as svc, SpawnReq};
use crate::state::AppState;
use fl_core::{Result, ShellInfo, TerminalInfo};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn terminal_spawn(app: AppHandle, req: SpawnReq) -> Result<TerminalInfo> {
    blocking(app, move |s| svc::spawn(s, req)).await
}

/// Subscribe to a terminal's output. The channel first receives the replay buffer.
#[tauri::command]
pub fn terminal_attach(state: State<'_, AppState>, id: String, channel: Channel<InvokeResponseBody>) -> Result<TerminalInfo> {
    state.sink.attach(&state.pty, &id, channel)?;
    state.pty.info(&id)
}

#[tauri::command]
pub fn terminal_detach(state: State<'_, AppState>, id: String) {
    state.sink.detach(&id);
}

#[tauri::command]
pub fn terminal_write(state: State<'_, AppState>, id: String, data: String) -> Result<()> {
    state.hub.on_input(&id);
    state.pty.write(&id, data.as_bytes())
}

#[tauri::command]
pub fn terminal_resize(state: State<'_, AppState>, id: String, cols: u16, rows: u16) -> Result<()> {
    state.pty.resize(&id, cols, rows)
}

#[tauri::command]
pub async fn terminal_kill(app: AppHandle, id: String) -> Result<()> {
    blocking(app, move |s| svc::kill(s, &id)).await
}

#[tauri::command]
pub fn terminal_list(state: State<'_, AppState>) -> Vec<TerminalInfo> {
    state.pty.list()
}

#[tauri::command]
pub fn terminal_title(state: State<'_, AppState>, id: String, title: String) {
    state.pty.set_title(&id, &title);
}

/// The user focused this terminal: finished/attention states are acknowledged.
#[tauri::command]
pub fn terminal_ack(state: State<'_, AppState>, id: String) {
    state.hub.acknowledge(&id);
}

#[tauri::command]
pub fn shell_list() -> Vec<ShellInfo> {
    fl_pty::shells::detect()
}
