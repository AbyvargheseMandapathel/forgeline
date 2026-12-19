use super::{blocking, ws};
use fl_core::{Error, Result};
use fl_git::{branches, commit, diff, status};
use serde::Deserialize;
use tauri::AppHandle;

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Target {
    Unstaged,
    Staged,
    Branch,
}

#[tauri::command]
pub async fn git_status(app: AppHandle, workspace_id: String) -> Result<status::RepoStatus> {
    blocking(app, move |s| status::status(ws(s, &workspace_id)?.path)).await
}

#[tauri::command]
pub async fn git_branch_changes(app: AppHandle, workspace_id: String) -> Result<Vec<status::BranchDiffFile>> {
    blocking(app, move |s| {
        let w = ws(s, &workspace_id)?;
        status::branch_changes(&w.path, &w.base_branch)
    })
    .await
}

#[tauri::command]
pub async fn git_diff(app: AppHandle, workspace_id: String, path: String, target: Target, untracked: bool, context: Option<u32>) -> Result<diff::FileDiff> {
    blocking(app, move |s| {
        let w = ws(s, &workspace_id)?;
        let base = w.base_branch.clone();
        let t = match target {
            Target::Unstaged => diff::DiffTarget::Unstaged,
            Target::Staged => diff::DiffTarget::Staged,
            Target::Branch => diff::DiffTarget::Branch(&base),
        };
        diff::file_diff(&w.path, &path, t, untracked, context.unwrap_or(3))
    })
    .await
}

#[tauri::command]
pub async fn git_stage(app: AppHandle, workspace_id: String, paths: Vec<String>) -> Result<()> {
    blocking(app, move |s| commit::stage(ws(s, &workspace_id)?.path, &paths)).await
}

#[tauri::command]
pub async fn git_unstage(app: AppHandle, workspace_id: String, paths: Vec<String>) -> Result<()> {
    blocking(app, move |s| commit::unstage(ws(s, &workspace_id)?.path, &paths)).await
}

#[tauri::command]
pub async fn git_stage_all(app: AppHandle, workspace_id: String) -> Result<()> {
    blocking(app, move |s| commit::stage_all(ws(s, &workspace_id)?.path)).await
}

#[tauri::command]
pub async fn git_unstage_all(app: AppHandle, workspace_id: String) -> Result<()> {
    blocking(app, move |s| commit::unstage_all(ws(s, &workspace_id)?.path)).await
}

#[tauri::command]
pub async fn git_discard(app: AppHandle, workspace_id: String, tracked: Vec<String>, untracked: Vec<String>) -> Result<()> {
    blocking(app, move |s| commit::discard(ws(s, &workspace_id)?.path, &tracked, &untracked)).await
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum HunkAction {
    Stage,
    Unstage,
    Discard,
}

/// Stage/unstage/discard one hunk, or only some of its lines (`lines` indexes into the hunk).
#[tauri::command]
pub async fn git_apply_hunk(app: AppHandle, workspace_id: String, path: String, hunk: usize, lines: Option<Vec<usize>>, action: HunkAction) -> Result<()> {
    blocking(app, move |s| {
        let w = ws(s, &workspace_id)?;
        // Staged hunks come from the index diff; stage and discard act on the working-tree diff.
        let target = if action == HunkAction::Unstage { diff::DiffTarget::Staged } else { diff::DiffTarget::Unstaged };
        let fd = diff::file_diff(&w.path, &path, target, false, 3)?;
        let reverse_selection = action != HunkAction::Stage;
        let patch = match &lines {
            Some(sel) if !sel.is_empty() => diff::partial_patch(&fd, hunk, sel, reverse_selection)?,
            _ => diff::full_hunk_patch(&fd, hunk)?,
        };
        match action {
            HunkAction::Stage => diff::apply_patch(&w.path, &patch, true, false),
            HunkAction::Unstage => diff::apply_patch(&w.path, &patch, true, true),
            HunkAction::Discard => diff::apply_patch(&w.path, &patch, false, true),
        }
    })
    .await
}

#[tauri::command]
pub async fn git_commit(app: AppHandle, workspace_id: String, message: String, amend: bool, stage_all: bool) -> Result<String> {
    blocking(app, move |s| commit::commit(ws(s, &workspace_id)?.path, &message, amend, stage_all)).await
}

#[tauri::command]
pub async fn git_push(app: AppHandle, workspace_id: String, force: bool) -> Result<String> {
    blocking(app, move |s| commit::push(ws(s, &workspace_id)?.path, force)).await
}

#[tauri::command]
pub async fn git_pull(app: AppHandle, workspace_id: String, rebase: bool) -> Result<String> {
    blocking(app, move |s| commit::pull(ws(s, &workspace_id)?.path, rebase)).await
}

#[tauri::command]
pub async fn git_fetch(app: AppHandle, workspace_id: String) -> Result<()> {
    blocking(app, move |s| commit::fetch(ws(s, &workspace_id)?.path)).await
}

#[tauri::command]
pub async fn git_integrate(app: AppHandle, workspace_id: String, rebase: bool) -> Result<String> {
    blocking(app, move |s| {
        let w = ws(s, &workspace_id)?;
        commit::integrate(&w.path, &w.base_branch, rebase)
    })
    .await
}

#[tauri::command]
pub async fn git_abort(app: AppHandle, workspace_id: String) -> Result<()> {
    blocking(app, move |s| {
        commit::abort_integrate(ws(s, &workspace_id)?.path);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn git_log(app: AppHandle, workspace_id: String, limit: u32, branch_only: bool) -> Result<Vec<commit::LogEntry>> {
    blocking(app, move |s| {
        let w = ws(s, &workspace_id)?;
        let range = format!("{}..HEAD", w.base_branch);
        commit::log(&w.path, limit, if branch_only { Some(range.as_str()) } else { None })
    })
    .await
}

#[tauri::command]
pub async fn git_branches(app: AppHandle, workspace_id: String) -> Result<Vec<branches::Branch>> {
    blocking(app, move |s| branches::list(ws(s, &workspace_id)?.path)).await
}

#[tauri::command]
pub async fn git_checkout(app: AppHandle, workspace_id: String, branch: String) -> Result<()> {
    blocking(app, move |s| {
        let mut w = ws(s, &workspace_id)?;
        branches::checkout(&w.path, &branch)?;
        w.branch = fl_git::repo::current_branch(&w.path)?;
        s.store.update_workspace(&w)
    })
    .await
}

#[tauri::command]
pub async fn git_set_base(app: AppHandle, workspace_id: String, base: String) -> Result<()> {
    blocking(app, move |s| {
        if base.trim().is_empty() {
            return Err(Error::Invalid("base branch required".into()));
        }
        let mut w = ws(s, &workspace_id)?;
        w.base_branch = base;
        s.store.update_workspace(&w)
    })
    .await
}

#[tauri::command]
pub async fn git_stash(app: AppHandle, workspace_id: String, pop: bool) -> Result<()> {
    blocking(app, move |s| {
        let w = ws(s, &workspace_id)?;
        if pop { commit::stash_pop(&w.path) } else { commit::stash_push(&w.path, "forgeline stash") }
    })
    .await
}
