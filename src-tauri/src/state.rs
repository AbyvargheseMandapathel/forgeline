use crate::sink::TerminalSink;
use parking_lot::Mutex;
use fl_agent::status::StatusHub;
use fl_pty::{procs::Procs, PtyManager};
use fl_store::Store;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::AppHandle;

pub struct Paths {
    pub data_dir: PathBuf,
    pub hooks_dir: PathBuf,
    /// Directory containing `forgeline.exe` (prepended to terminal PATH).
    pub bin_dir: PathBuf,
    pub cli: PathBuf,
}

pub struct ControlInfo {
    pub port: u16,
    pub token: String,
}

pub struct AppState {
    pub app: AppHandle,
    pub store: Arc<Store>,
    pub pty: Arc<PtyManager>,
    pub hub: Arc<StatusHub>,
    pub sink: Arc<TerminalSink>,
    pub procs: Mutex<Procs>,
    pub paths: Paths,
    pub control: ControlInfo,
    pub watchers: Mutex<HashMap<String, crate::services::watcher::WatchHandle>>,
}

impl AppState {
    pub fn hook_paths(&self) -> fl_agent::hooks::HookPaths {
        fl_agent::hooks::HookPaths { dir: self.paths.hooks_dir.clone(), cli: self.paths.cli.clone() }
    }
}
