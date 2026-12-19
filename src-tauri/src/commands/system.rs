use super::blocking;
use crate::state::AppState;
use fl_core::Result;
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub data_dir: String,
    pub git_version: Option<String>,
    pub gh_installed: bool,
    pub control_port: u16,
    pub cli_path: String,
    pub cli_available: bool,
    pub home_dir: String,
}

#[tauri::command]
pub async fn app_info(app: AppHandle) -> Result<AppInfo> {
    blocking(app, |s| {
        let git_version = fl_git::git(std::env::temp_dir(), &["--version"]).ok().filter(|o| o.code == 0).map(|o| o.stdout.trim().to_string());
        let gh_installed = fl_git::runner::run_tool("gh", &std::env::temp_dir(), &["--version"]).map(|o| o.code == 0).unwrap_or(false);
        Ok(AppInfo {
            version: env!("CARGO_PKG_VERSION").into(),
            data_dir: s.paths.data_dir.to_string_lossy().into_owned(),
            git_version,
            gh_installed,
            control_port: s.control.port,
            cli_path: s.paths.cli.to_string_lossy().into_owned(),
            cli_available: s.paths.cli.is_file(),
            home_dir: std::env::var("USERPROFILE").unwrap_or_default(),
        })
    })
    .await
}

#[tauri::command]
pub fn ports_now(state: State<'_, AppState>) -> Vec<fl_core::DetectedPort> {
    let terms = state.pty.pids();
    let listeners = fl_pty::procs::listeners();
    let mut procs = state.procs.lock();
    procs.refresh();
    let mut out = Vec::new();
    for (pane, ws, root) in &terms {
        let tree = procs.tree(*root);
        for l in listeners.iter().filter(|l| tree.contains(&l.pid)) {
            out.push(fl_core::DetectedPort { port: l.port, pid: l.pid, process: procs.name(l.pid), workspace_id: Some(ws.clone()), pane_id: Some(pane.clone()), address: l.address.clone() });
        }
    }
    out
}

#[tauri::command]
pub fn kill_port_process(state: State<'_, AppState>, pid: u32) -> Result<()> {
    // Only processes inside our own terminals' trees may be killed.
    let mut procs = state.procs.lock();
    procs.refresh();
    let owned = state.pty.pids().iter().any(|(_, _, root)| procs.tree(*root).contains(&pid));
    if !owned {
        return Err(fl_core::Error::Invalid("that process doesn't belong to a Forgeline terminal".into()));
    }
    fl_pty::manager::kill_tree(pid);
    Ok(())
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    crate::services::tray::show_main(&app);
}

#[tauri::command]
pub fn update_tray(app: AppHandle) {
    crate::services::tray::refresh_tooltip(&app);
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.state::<AppState>().pty.kill_all();
    app.exit(0);
}
