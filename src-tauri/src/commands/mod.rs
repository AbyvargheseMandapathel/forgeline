//! Tauri command layer. Commands stay thin: validate, call a service/crate, return data.
//! Anything that may block (git, disk, child processes) runs on the blocking pool.
use crate::state::AppState;
use fl_core::{Error, Result, Workspace};
use tauri::{AppHandle, Manager};

pub mod agents;
pub mod automations;
pub mod files;
pub mod git;
pub mod github;
pub mod projects;
pub mod settings;
pub mod system;
pub mod terminals;
pub mod workspaces;

pub async fn blocking<T, F>(app: AppHandle, f: F) -> Result<T>
where
    T: Send + 'static,
    F: FnOnce(&AppState) -> Result<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        f(&state)
    })
    .await
    .map_err(|e| Error::msg(format!("task failed: {e}")))?
}

pub fn ws(state: &AppState, id: &str) -> Result<Workspace> {
    state.store.workspace(id)
}
