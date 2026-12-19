//! Cron-driven automations: each run creates a fresh workspace and launches an agent in it.
use crate::services::workspaces::{self, CreateReq};
use crate::state::AppState;
use fl_agent::scheduler as cron;
use fl_core::{new_id, now_ms, Automation, AutomationRun, Result};
use serde_json::json;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

/// Missed fires older than this are skipped instead of replayed (e.g. the laptop was asleep).
const CATCH_UP_MS: i64 = 10 * 60 * 1000;

pub fn start(app: AppHandle) {
    std::thread::Builder::new()
        .name("automations".into())
        .spawn(move || loop {
            std::thread::sleep(Duration::from_secs(15));
            let state = app.state::<AppState>();
            if let Ok(list) = state.store.automations() {
                for mut a in list.into_iter().filter(|a| a.enabled) {
                    let now = now_ms();
                    match a.next_run_at {
                        None => {
                            a.next_run_at = cron::next_after(&a.cron, now).ok().flatten();
                            let _ = state.store.upsert_automation(&a);
                        }
                        Some(t) if t <= now => {
                            if now - t <= CATCH_UP_MS {
                                let _ = run_now(&app, &a);
                            }
                            let mut a2 = state.store.automations().ok().and_then(|l| l.into_iter().find(|x| x.id == a.id)).unwrap_or(a);
                            a2.next_run_at = cron::next_after(&a2.cron, now_ms()).ok().flatten();
                            let _ = state.store.upsert_automation(&a2);
                            let _ = app.emit("automations:changed", json!({}));
                        }
                        _ => {}
                    }
                }
            }
        })
        .ok();
}

pub fn run_now(app: &AppHandle, a: &Automation) -> Result<AutomationRun> {
    let state = app.state::<AppState>();
    let started = now_ms();
    let stamp = chrono::Local::now().format("%m-%d %H:%M").to_string();
    let res = workspaces::create(
        &state,
        CreateReq {
            project_id: a.project_id.clone(),
            name: Some(format!("{} {}", a.name, stamp)),
            agent_id: Some(a.agent_id.clone()),
            prompt: Some(a.prompt.clone()),
            run_setup: Some(true),
            note: Some(format!("Automation: {}", a.name)),
            ..Default::default()
        },
    );
    let run = match &res {
        Ok(c) => AutomationRun { id: new_id(), automation_id: a.id.clone(), workspace_id: Some(c.workspace.id.clone()), started_at: started, ok: true, message: format!("Started in workspace {}", c.workspace.name) },
        Err(e) => AutomationRun { id: new_id(), automation_id: a.id.clone(), workspace_id: None, started_at: started, ok: false, message: e.to_string() },
    };
    state.store.add_run(&run)?;
    let mut upd = a.clone();
    upd.last_run_at = Some(started);
    let _ = state.store.upsert_automation(&upd);
    let _ = app.emit("workspaces:changed", json!({}));
    let _ = app.emit("automations:changed", json!({}));
    let _ = app.emit("toast", json!({ "kind": if run.ok { "success" } else { "error" }, "title": a.name, "message": run.message }));
    Ok(run)
}
