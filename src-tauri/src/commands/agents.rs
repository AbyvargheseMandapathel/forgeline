use super::blocking;
use crate::state::AppState;
use fl_core::{AgentEvent, AgentPreset, Result, ReviewComment};
use serde::Serialize;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn preset_list(app: AppHandle) -> Result<Vec<AgentPreset>> {
    blocking(app, |s| s.store.presets()).await
}

#[tauri::command]
pub async fn preset_upsert(app: AppHandle, preset: AgentPreset) -> Result<()> {
    blocking(app, move |s| s.store.upsert_preset(&preset)).await
}

#[tauri::command]
pub async fn preset_delete(app: AppHandle, id: String) -> Result<()> {
    blocking(app, move |s| s.store.delete_preset(&id)).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    pub id: String,
    pub installed: bool,
    pub path: Option<String>,
}

fn find_on_path(cmd: &str) -> Option<String> {
    let exe = cmd.split_whitespace().next()?;
    let exts: Vec<&str> = if cfg!(windows) { vec!["", ".exe", ".cmd", ".bat", ".ps1"] } else { vec![""] };
    for dir in std::env::split_paths(&std::env::var_os("PATH")?) {
        for e in &exts {
            let p = dir.join(format!("{exe}{e}"));
            if p.is_file() {
                return Some(p.to_string_lossy().into_owned());
            }
        }
    }
    None
}

/// Which preset commands resolve on PATH.
#[tauri::command]
pub async fn agents_installed(app: AppHandle) -> Result<Vec<Installed>> {
    blocking(app, |s| {
        Ok(s.store
            .presets()?
            .into_iter()
            .map(|p| {
                let path = find_on_path(&p.command);
                Installed { id: p.id, installed: path.is_some(), path }
            })
            .collect())
    })
    .await
}

#[tauri::command]
pub fn agent_status_snapshot(state: State<'_, AppState>) -> Vec<AgentEvent> {
    state.hub.snapshot()
}

// ---- review comments ----
#[tauri::command]
pub async fn comment_list(app: AppHandle, workspace_id: String) -> Result<Vec<ReviewComment>> {
    blocking(app, move |s| s.store.comments(&workspace_id)).await
}

#[tauri::command]
pub async fn comment_add(app: AppHandle, workspace_id: String, file: String, line: i64, side: String, text: String) -> Result<ReviewComment> {
    blocking(app, move |s| {
        let c = ReviewComment { id: fl_core::new_id(), workspace_id, file, line, side, text, resolved: false, created_at: fl_core::now_ms() };
        s.store.add_comment(&c)?;
        Ok(c)
    })
    .await
}

#[tauri::command]
pub async fn comment_update(app: AppHandle, id: String, text: Option<String>, resolved: Option<bool>) -> Result<()> {
    blocking(app, move |s| s.store.update_comment(&id, text.as_deref(), resolved)).await
}

#[tauri::command]
pub async fn comment_delete(app: AppHandle, id: String) -> Result<()> {
    blocking(app, move |s| s.store.delete_comment(&id)).await
}

#[tauri::command]
pub async fn comment_clear(app: AppHandle, workspace_id: String, resolved_only: bool) -> Result<()> {
    blocking(app, move |s| s.store.clear_comments(&workspace_id, resolved_only)).await
}
