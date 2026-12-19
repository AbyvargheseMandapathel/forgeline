use super::{blocking, ws};
use fl_core::{Error, Result};
use fl_git::files;
use std::path::Path;
use tauri::AppHandle;

#[tauri::command]
pub async fn fs_list(app: AppHandle, workspace_id: String, dir: String) -> Result<Vec<files::DirEntry>> {
    blocking(app, move |s| files::list_dir(Path::new(&ws(s, &workspace_id)?.path), &dir)).await
}

#[tauri::command]
pub async fn fs_read(app: AppHandle, workspace_id: String, path: String) -> Result<files::FileContent> {
    blocking(app, move |s| files::read_text(Path::new(&ws(s, &workspace_id)?.path), &path)).await
}

#[tauri::command]
pub async fn fs_write(app: AppHandle, workspace_id: String, path: String, content: String, expected_mtime: Option<i64>) -> Result<i64> {
    blocking(app, move |s| files::write_text(Path::new(&ws(s, &workspace_id)?.path), &path, &content, expected_mtime)).await
}

#[tauri::command]
pub async fn fs_create(app: AppHandle, workspace_id: String, path: String, dir: bool) -> Result<()> {
    blocking(app, move |s| files::create_entry(Path::new(&ws(s, &workspace_id)?.path), &path, dir)).await
}

#[tauri::command]
pub async fn fs_rename(app: AppHandle, workspace_id: String, from: String, to: String) -> Result<()> {
    blocking(app, move |s| files::rename_entry(Path::new(&ws(s, &workspace_id)?.path), &from, &to)).await
}

#[tauri::command]
pub async fn fs_delete(app: AppHandle, workspace_id: String, path: String) -> Result<()> {
    blocking(app, move |s| files::delete_entry(Path::new(&ws(s, &workspace_id)?.path), &path)).await
}

#[tauri::command]
pub async fn fs_search(app: AppHandle, workspace_id: String, query: String, limit: Option<usize>) -> Result<Vec<files::FileMatch>> {
    blocking(app, move |s| Ok(files::search_files(Path::new(&ws(s, &workspace_id)?.path), &query, limit.unwrap_or(40)))).await
}

#[tauri::command]
pub async fn fs_grep(app: AppHandle, workspace_id: String, query: String) -> Result<Vec<files::GrepMatch>> {
    blocking(app, move |s| files::grep(Path::new(&ws(s, &workspace_id)?.path), &query, 200)).await
}

/// Show a path in Windows Explorer (selecting it when it is a file).
#[tauri::command]
pub async fn reveal_in_explorer(app: AppHandle, workspace_id: String, path: Option<String>) -> Result<()> {
    blocking(app, move |s| {
        let w = ws(s, &workspace_id)?;
        let full = match path.as_deref().filter(|p| !p.is_empty()) {
            Some(p) => files::safe_join(Path::new(&w.path), p)?,
            None => Path::new(&w.path).to_path_buf(),
        };
        let full_s = full.to_string_lossy().replace('/', "\\");
        let mut c = std::process::Command::new("explorer");
        if full.is_file() { c.arg(format!("/select,{full_s}")); } else { c.arg(full_s); }
        c.spawn().map_err(|e| Error::msg(e.to_string()))?;
        Ok(())
    })
    .await
}

/// Launch an external editor (`code`, `cursor`, ...) on the workspace or a file in it.
#[tauri::command]
pub async fn open_in_editor(app: AppHandle, workspace_id: String, path: Option<String>, line: Option<u32>) -> Result<()> {
    blocking(app, move |s| {
        let w = ws(s, &workspace_id)?;
        let editor = s.store.settings()?.open_in_editor;
        let editor = if editor.trim().is_empty() { "code".to_string() } else { editor };
        let mut args: Vec<String> = vec![w.path.clone()];
        if let Some(p) = path.filter(|p| !p.is_empty()) {
            let full = files::safe_join(Path::new(&w.path), &p)?;
            let target = match line {
                Some(l) => format!("{}:{l}", full.display()),
                None => full.display().to_string(),
            };
            if matches!(editor.as_str(), "code" | "cursor" | "windsurf" | "code-insiders") {
                args = vec!["-g".into(), target];
                args.insert(0, w.path.clone());
            } else {
                args = vec![target];
            }
        }
        // Editors on Windows are .cmd shims, so go through cmd.
        let mut c = fl_git::runner::command("cmd");
        c.arg("/C").arg(&editor).args(&args).current_dir(&w.path);
        c.spawn().map_err(|e| Error::msg(format!("could not launch '{editor}': {e}")))?;
        Ok(())
    })
    .await
}
