use super::blocking;
use crate::services::{watcher, workspaces as svc};
use fl_core::{Result, Workspace};
use tauri::{AppHandle, Emitter};

fn changed(app: &AppHandle) {
    let _ = app.emit("workspaces:changed", serde_json::json!({}));
}

#[tauri::command]
pub async fn workspace_list(app: AppHandle, include_archived: bool) -> Result<Vec<Workspace>> {
    blocking(app, move |s| s.store.workspaces(include_archived)).await
}

#[tauri::command]
pub async fn workspace_create(app: AppHandle, req: svc::CreateReq) -> Result<svc::Created> {
    let a = app.clone();
    let c = blocking(app, move |s| svc::create(s, req)).await?;
    changed(&a);
    Ok(c)
}

#[tauri::command]
pub async fn workspace_delete(app: AppHandle, req: svc::DeleteReq) -> Result<Vec<String>> {
    let a = app.clone();
    let w = blocking(app, move |s| svc::delete(s, req)).await?;
    changed(&a);
    Ok(w)
}

#[tauri::command]
pub async fn workspace_archive(app: AppHandle, id: String, archived: bool) -> Result<()> {
    let a = app.clone();
    blocking(app, move |s| svc::archive(s, &id, archived)).await?;
    changed(&a);
    Ok(())
}

#[tauri::command]
pub async fn workspace_rename(app: AppHandle, id: String, name: String, branch: Option<String>) -> Result<Workspace> {
    let a = app.clone();
    let w = blocking(app, move |s| svc::rename(s, &id, &name, branch.as_deref())).await?;
    changed(&a);
    Ok(w)
}

#[tauri::command]
pub async fn workspace_update(app: AppHandle, workspace: Workspace) -> Result<()> {
    let a = app.clone();
    blocking(app, move |s| s.store.update_workspace(&workspace)).await?;
    changed(&a);
    Ok(())
}

#[tauri::command]
pub async fn workspace_touch(app: AppHandle, id: String) -> Result<()> {
    blocking(app, move |s| s.store.touch_workspace(&id)).await
}

#[tauri::command]
pub async fn workspace_reorder(app: AppHandle, ids: Vec<String>) -> Result<()> {
    blocking(app, move |s| s.store.reorder_workspaces(&ids)).await
}

#[tauri::command]
pub async fn workspace_missing(app: AppHandle) -> Result<Vec<String>> {
    blocking(app, |s| svc::missing(s)).await
}

#[tauri::command]
pub async fn workspace_watch(app: AppHandle, ids: Vec<String>) -> Result<()> {
    blocking(app, move |s| {
        watcher::set_watched(s, &ids);
        Ok(())
    })
    .await
}
