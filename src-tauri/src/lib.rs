mod commands;
mod notify;
mod services;
mod sink;
mod state;

use parking_lot::Mutex;
use fl_agent::{presets, server, status::StatusHub};
use fl_pty::{procs::Procs, PtyManager};
use fl_store::Store;
use state::{AppState, ControlInfo, Paths};
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{Manager, WindowEvent};

fn home_dir() -> std::path::PathBuf {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(Into::into).unwrap_or_default()
}

/// One-time import of the database from the app's previous name. Existing worktrees stay where they are
/// (their absolute paths are stored in the database), so nothing else is moved.
fn migrate_legacy_data(data_dir: &std::path::Path) {
    let new_db = data_dir.join("forgeline.db");
    if new_db.exists() {
        return;
    }
    if let Some(parent) = data_dir.parent() {
        let old_dir = parent.join("com.paradev.windows");
        // SQLite runs in WAL mode: recent writes live in the -wal/-shm sidecars, so copy all three together.
        if old_dir.join("paradev.db").exists() {
            for (from, to) in [("paradev.db", "forgeline.db"), ("paradev.db-wal", "forgeline.db-wal"), ("paradev.db-shm", "forgeline.db-shm")] {
                let src = old_dir.join(from);
                if src.exists() {
                    let _ = std::fs::copy(&src, data_dir.join(to));
                }
            }
        }
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle().clone();
    let data_dir = handle.path().app_data_dir()?;
    std::fs::create_dir_all(&data_dir)?;
    migrate_legacy_data(&data_dir);
    let hooks_dir = data_dir.join("hooks");

    let store = Arc::new(Store::open(&data_dir.join("forgeline.db"))?);
    store.seed_presets(&presets::builtin())?;

    // Agent status -> UI event + OS notification.
    let (h2, s2) = (handle.clone(), store.clone());
    let hub = StatusHub::new(Arc::new(move |ev| {
        notify::on_agent_event(&h2, &s2, ev);
        services::tray::refresh_tooltip(&h2);
    }));
    hub.start_ticker();

    let sink = sink::TerminalSink::new(handle.clone(), hub.clone());
    let pty = PtyManager::new(sink.clone());
    sink.bind(&pty);

    let exe_dir = std::env::current_exe()?.parent().map(|p| p.to_path_buf()).unwrap_or_default();
    let cli = exe_dir.join(if cfg!(windows) { "forgeline.exe" } else { "forgeline" });

    // Control server (hooks + CLI). Token is random per launch.
    let token = fl_core::new_id() + &fl_core::new_id();
    let ctl = server::start(token.clone(), Arc::new(services::rpc::Rpc { app: handle.clone() }))?;
    let disc = home_dir().join(".forgeline");
    let _ = std::fs::create_dir_all(&disc);
    let _ = std::fs::write(disc.join("server.json"), serde_json::json!({ "port": ctl.port, "token": ctl.token }).to_string());

    app.manage(AppState {
        app: handle.clone(),
        store,
        pty,
        hub,
        sink,
        procs: Mutex::new(Procs::new()),
        paths: Paths { data_dir, hooks_dir, bin_dir: exe_dir, cli },
        control: ControlInfo { port: ctl.port, token: ctl.token },
        watchers: Mutex::new(HashMap::new()),
    });

    services::tray::setup(&handle)?;
    services::monitor::start(handle.clone());
    services::scheduler::start(handle.clone());
    Ok(())
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| services::tray::show_main(app)))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .setup(setup)
        .on_window_event(|w, ev| {
            if let WindowEvent::CloseRequested { api, .. } = ev {
                let state = w.app_handle().state::<AppState>();
                if state.store.settings().map(|s| s.minimize_to_tray).unwrap_or(false) {
                    api.prevent_close();
                    let _ = w.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::projects::project_list,
            commands::projects::project_add,
            commands::projects::project_clone,
            commands::projects::project_init,
            commands::projects::project_update,
            commands::projects::project_remove,
            commands::projects::project_reorder,
            commands::projects::project_config,
            commands::projects::project_sync,
            commands::projects::project_branches,
            commands::projects::repo_inspect,
            commands::workspaces::workspace_list,
            commands::workspaces::workspace_create,
            commands::workspaces::workspace_delete,
            commands::workspaces::workspace_archive,
            commands::workspaces::workspace_rename,
            commands::workspaces::workspace_update,
            commands::workspaces::workspace_touch,
            commands::workspaces::workspace_reorder,
            commands::workspaces::workspace_missing,
            commands::workspaces::workspace_watch,
            commands::terminals::terminal_spawn,
            commands::terminals::terminal_attach,
            commands::terminals::terminal_detach,
            commands::terminals::terminal_write,
            commands::terminals::terminal_resize,
            commands::terminals::terminal_kill,
            commands::terminals::terminal_list,
            commands::terminals::terminal_title,
            commands::terminals::terminal_ack,
            commands::terminals::shell_list,
            commands::git::git_status,
            commands::git::git_branch_changes,
            commands::git::git_diff,
            commands::git::git_stage,
            commands::git::git_unstage,
            commands::git::git_stage_all,
            commands::git::git_unstage_all,
            commands::git::git_discard,
            commands::git::git_apply_hunk,
            commands::git::git_commit,
            commands::git::git_push,
            commands::git::git_pull,
            commands::git::git_fetch,
            commands::git::git_integrate,
            commands::git::git_abort,
            commands::git::git_log,
            commands::git::git_branches,
            commands::git::git_checkout,
            commands::git::git_set_base,
            commands::git::git_stash,
            commands::files::fs_list,
            commands::files::fs_read,
            commands::files::fs_write,
            commands::files::fs_create,
            commands::files::fs_rename,
            commands::files::fs_delete,
            commands::files::fs_search,
            commands::files::fs_grep,
            commands::files::reveal_in_explorer,
            commands::files::open_in_editor,
            commands::agents::preset_list,
            commands::agents::preset_upsert,
            commands::agents::preset_delete,
            commands::agents::agents_installed,
            commands::agents::agent_status_snapshot,
            commands::agents::comment_list,
            commands::agents::comment_add,
            commands::agents::comment_update,
            commands::agents::comment_delete,
            commands::agents::comment_clear,
            commands::automations::automation_list,
            commands::automations::automation_save,
            commands::automations::automation_delete,
            commands::automations::automation_run_now,
            commands::automations::automation_runs,
            commands::automations::cron_preview,
            commands::github::gh_status,
            commands::github::gh_pr_get,
            commands::github::gh_pr_create,
            commands::github::gh_pr_merge,
            commands::github::gh_pr_ready,
            commands::github::gh_pr_close,
            commands::github::gh_pr_comments,
            commands::github::gh_pr_list,
            commands::settings::settings_get,
            commands::settings::settings_set,
            commands::settings::kv_get,
            commands::settings::kv_set,
            commands::settings::kv_delete,
            commands::system::app_info,
            commands::system::ports_now,
            commands::system::kill_port_process,
            commands::system::show_main_window,
            commands::system::update_tray,
            commands::system::quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("failed to build Forgeline");

    app.run(|handle, ev| {
        if let tauri::RunEvent::Exit = ev {
            if let Some(state) = handle.try_state::<AppState>() {
                state.pty.kill_all();
            }
            let _ = std::fs::remove_file(home_dir().join(".forgeline").join("server.json"));
        }
    });
}
