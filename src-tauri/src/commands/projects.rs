use super::blocking;
use crate::services::workspaces as svc;
use fl_core::{Project, ProjectConfig, Result};
use fl_git::{branches, repo};
use tauri::{AppHandle, Emitter};

fn changed(app: &AppHandle) {
    let _ = app.emit("workspaces:changed", serde_json::json!({}));
}

#[tauri::command]
pub async fn project_list(app: AppHandle) -> Result<Vec<Project>> {
    blocking(app, |s| s.store.projects()).await
}

#[tauri::command]
pub async fn project_add(app: AppHandle, path: String) -> Result<Project> {
    let a = app.clone();
    let p = blocking(app, move |s| svc::add_project(s, &path)).await?;
    changed(&a);
    Ok(p)
}

#[tauri::command]
pub async fn project_clone(app: AppHandle, url: String, parent: String, name: Option<String>) -> Result<Project> {
    let a = app.clone();
    let p = blocking(app, move |s| svc::clone_project(s, &url, &parent, name.as_deref())).await?;
    changed(&a);
    Ok(p)
}

#[tauri::command]
pub async fn project_init(app: AppHandle, path: String) -> Result<Project> {
    let a = app.clone();
    let p = blocking(app, move |s| svc::init_project(s, &path)).await?;
    changed(&a);
    Ok(p)
}

#[tauri::command]
pub async fn project_update(app: AppHandle, project: Project) -> Result<()> {
    let a = app.clone();
    blocking(app, move |s| s.store.update_project(&project)).await?;
    changed(&a);
    Ok(())
}

#[tauri::command]
pub async fn project_remove(app: AppHandle, id: String, delete_worktrees: bool) -> Result<()> {
    let a = app.clone();
    blocking(app, move |s| svc::remove_project(s, &id, delete_worktrees)).await?;
    changed(&a);
    Ok(())
}

#[tauri::command]
pub async fn project_reorder(app: AppHandle, ids: Vec<String>) -> Result<()> {
    blocking(app, move |s| s.store.reorder_projects(&ids)).await
}

#[tauri::command]
pub async fn project_config(app: AppHandle, id: String) -> Result<ProjectConfig> {
    blocking(app, move |s| svc::project_config(s, &id)).await
}

#[tauri::command]
pub async fn project_sync(app: AppHandle, id: String) -> Result<usize> {
    let a = app.clone();
    let n = blocking(app, move |s| svc::sync_worktrees(s, &id)).await?;
    changed(&a);
    Ok(n)
}

#[tauri::command]
pub async fn project_branches(app: AppHandle, id: String) -> Result<Vec<branches::Branch>> {
    blocking(app, move |s| {
        let p = s.store.project(&id)?;
        branches::list(&p.path)
    })
    .await
}

#[tauri::command]
pub async fn repo_inspect(app: AppHandle, path: String) -> Result<repo::RepoInfo> {
    blocking(app, move |_| repo::info(&path)).await
}
