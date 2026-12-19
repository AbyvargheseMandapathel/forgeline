use super::{blocking, ws};
use fl_core::{Error, Result};
use fl_git::gh;
use std::path::Path;
use tauri::AppHandle;

#[tauri::command]
pub async fn gh_status(app: AppHandle) -> Result<gh::GhStatus> {
    blocking(app, |_| Ok(gh::status(&std::env::temp_dir()))).await
}

#[tauri::command]
pub async fn gh_pr_get(app: AppHandle, workspace_id: String) -> Result<Option<gh::PrInfo>> {
    blocking(app, move |s| {
        let w = ws(s, &workspace_id)?;
        let pr = gh::pr_for_branch(Path::new(&w.path))?;
        if let Some(p) = &pr {
            if w.pr_number != Some(p.number) {
                let mut w2 = w.clone();
                w2.pr_number = Some(p.number);
                s.store.update_workspace(&w2)?;
            }
        }
        Ok(pr)
    })
    .await
}

#[tauri::command]
pub async fn gh_pr_create(app: AppHandle, workspace_id: String, title: String, body: String, draft: bool) -> Result<String> {
    blocking(app, move |s| {
        let w = ws(s, &workspace_id)?;
        if title.trim().is_empty() {
            return Err(Error::Invalid("PR title is required".into()));
        }
        // The branch must exist on the remote first.
        fl_git::commit::push(&w.path, false)?;
        gh::pr_create(Path::new(&w.path), &title, &body, Some(&w.base_branch), draft)
    })
    .await
}

#[tauri::command]
pub async fn gh_pr_merge(app: AppHandle, workspace_id: String, method: String, delete_branch: bool, auto: bool) -> Result<String> {
    blocking(app, move |s| gh::pr_merge(Path::new(&ws(s, &workspace_id)?.path), &method, delete_branch, auto)).await
}

#[tauri::command]
pub async fn gh_pr_ready(app: AppHandle, workspace_id: String) -> Result<()> {
    blocking(app, move |s| gh::pr_ready(Path::new(&ws(s, &workspace_id)?.path))).await
}

#[tauri::command]
pub async fn gh_pr_close(app: AppHandle, workspace_id: String) -> Result<()> {
    blocking(app, move |s| gh::pr_close(Path::new(&ws(s, &workspace_id)?.path))).await
}

#[tauri::command]
pub async fn gh_pr_comments(app: AppHandle, workspace_id: String) -> Result<Vec<gh::PrComment>> {
    blocking(app, move |s| gh::pr_comments(Path::new(&ws(s, &workspace_id)?.path))).await
}

#[tauri::command]
pub async fn gh_pr_list(app: AppHandle, project_id: String) -> Result<Vec<gh::PrSummary>> {
    blocking(app, move |s| gh::pr_list(Path::new(&s.store.project(&project_id)?.path))).await
}
