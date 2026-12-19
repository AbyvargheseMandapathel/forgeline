use super::blocking;
use crate::services::scheduler;
use fl_agent::scheduler as cron;
use fl_core::{new_id, now_ms, Automation, AutomationRun, Error, Result};
use serde::Serialize;
use tauri::AppHandle;

#[tauri::command]
pub async fn automation_list(app: AppHandle) -> Result<Vec<Automation>> {
    blocking(app, |s| s.store.automations()).await
}

#[tauri::command]
pub async fn automation_save(app: AppHandle, mut automation: Automation) -> Result<Automation> {
    blocking(app, move |s| {
        if automation.name.trim().is_empty() {
            return Err(Error::Invalid("give the automation a name".into()));
        }
        if automation.prompt.trim().is_empty() {
            return Err(Error::Invalid("the prompt can't be empty".into()));
        }
        cron::parse(&automation.cron)?;
        if automation.id.is_empty() {
            automation.id = new_id();
            automation.created_at = now_ms();
        }
        automation.next_run_at = if automation.enabled { cron::next_after(&automation.cron, now_ms())? } else { None };
        s.store.upsert_automation(&automation)?;
        Ok(automation)
    })
    .await
}

#[tauri::command]
pub async fn automation_delete(app: AppHandle, id: String) -> Result<()> {
    blocking(app, move |s| s.store.delete_automation(&id)).await
}

#[tauri::command]
pub async fn automation_run_now(app: AppHandle, id: String) -> Result<AutomationRun> {
    let a = app.clone();
    blocking(app, move |s| {
        let auto = s.store.automations()?.into_iter().find(|x| x.id == id).ok_or_else(|| Error::NotFound("automation".into()))?;
        scheduler::run_now(&a, &auto)
    })
    .await
}

#[tauri::command]
pub async fn automation_runs(app: AppHandle, id: String) -> Result<Vec<AutomationRun>> {
    blocking(app, move |s| s.store.runs(&id, 25)).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CronPreview {
    pub valid: bool,
    pub description: String,
    pub next: Vec<i64>,
    pub error: Option<String>,
}

#[tauri::command]
pub fn cron_preview(expr: String) -> CronPreview {
    match cron::parse(&expr) {
        Err(e) => CronPreview { valid: false, description: String::new(), next: vec![], error: Some(e.to_string()) },
        Ok(sched) => {
            let next = sched.upcoming(chrono::Local).take(3).map(|d| d.timestamp_millis()).collect();
            CronPreview { valid: true, description: cron::describe(&expr), next, error: None }
        }
    }
}
