//! File-system watching so the Changes panel reflects edits made by agents and terminals.
use crate::state::AppState;
use notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, DebouncedEventBatch, Debouncer};
use fl_core::Result;
use serde_json::json;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::Emitter;

pub struct WatchHandle {
    _debouncer: Debouncer<notify::RecommendedWatcher>,
}

fn interesting(p: &Path, root: &Path, git_dir: &Path) -> bool {
    if let Ok(rel) = p.strip_prefix(git_dir) {
        let s = rel.to_string_lossy();
        return s == "index" || s == "HEAD" || s.starts_with("refs");
    }
    let rel = p.strip_prefix(root).unwrap_or(p).to_string_lossy().replace('\\', "/");
    !(rel.starts_with(".git/") || rel.contains("/node_modules/") || rel.starts_with("node_modules/") || rel.contains("/target/") || rel.starts_with("target/") || rel.contains("/.next/") || rel.contains("/dist/"))
}

fn git_dir(root: &Path) -> PathBuf {
    fl_git::git_ok(root, &["rev-parse", "--absolute-git-dir"]).map(|s| PathBuf::from(s.trim())).unwrap_or_else(|_| root.join(".git"))
}

fn start(app: tauri::AppHandle, id: String, root: PathBuf) -> Result<WatchHandle> {
    let gd = git_dir(&root);
    let (r2, g2, id2) = (root.clone(), gd.clone(), id.clone());
    let mut deb = new_debouncer(Duration::from_millis(350), move |res: DebounceEventResult| {
        // `Rescan` means the OS dropped events, so anything may have changed.
        let changed = match res {
            Ok(DebouncedEventBatch::Events(events)) => events.iter().any(|e| interesting(&e.path, &r2, &g2)),
            Ok(DebouncedEventBatch::Rescan) => true,
            Ok(_) | Err(_) => false,
        };
        if changed {
            let _ = app.emit("fs:changed", json!({ "workspaceId": id2 }));
        }
    })
    .map_err(|e| fl_core::Error::msg(e.to_string()))?;
    deb.watcher().watch(&root, RecursiveMode::Recursive).map_err(|e| fl_core::Error::msg(e.to_string()))?;
    if gd.starts_with(&root) {
        // already covered by the recursive watch
    } else if gd.exists() {
        let _ = deb.watcher().watch(&gd, RecursiveMode::Recursive);
    }
    Ok(WatchHandle { _debouncer: deb })
}

/// Replace the watched set with `ids` (watchers for other workspaces are dropped).
pub fn set_watched(state: &AppState, ids: &[String]) {
    let mut w = state.watchers.lock();
    w.retain(|k, _| ids.contains(k));
    for id in ids {
        if w.contains_key(id) {
            continue;
        }
        if let Ok(ws) = state.store.workspace(id) {
            if let Ok(h) = start(state.app.clone(), id.clone(), PathBuf::from(&ws.path)) {
                w.insert(id.clone(), h);
            }
        }
    }
}
