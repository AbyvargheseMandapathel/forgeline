//! Methods exposed to hooks and the `forgeline` CLI over the local control server.
use crate::services::workspaces::{self, CreateReq};
use crate::state::AppState;
use fl_agent::server::Handler;
use fl_core::{Error, Project, Result, Workspace};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

pub struct Rpc {
    pub app: AppHandle,
}

fn s<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k).and_then(|x| x.as_str()).filter(|x| !x.is_empty())
}

fn find_project(state: &AppState, q: &str) -> Result<Project> {
    let all = state.store.projects()?;
    all.iter()
        .find(|p| p.id == q)
        .or_else(|| all.iter().find(|p| p.name.eq_ignore_ascii_case(q)))
        .or_else(|| all.iter().find(|p| p.path.eq_ignore_ascii_case(&q.replace('\\', "/"))))
        .cloned()
        .ok_or_else(|| Error::NotFound(format!("project '{q}'")))
}

fn find_workspace(state: &AppState, q: &str) -> Result<Workspace> {
    let all = state.store.workspaces(true)?;
    all.iter()
        .find(|w| w.id == q)
        .or_else(|| all.iter().find(|w| w.name.eq_ignore_ascii_case(q)))
        .or_else(|| all.iter().find(|w| w.branch.eq_ignore_ascii_case(q)))
        .cloned()
        .ok_or_else(|| Error::NotFound(format!("workspace '{q}'")))
}

impl Handler for Rpc {
    fn call(&self, method: &str, p: Value) -> Result<Value> {
        let state = self.app.state::<AppState>();
        match method {
            "hook" => {
                // Pane id comes from the agent's environment; fall back to the only live agent pane.
                let pane = s(&p, "paneId").unwrap_or("");
                if !pane.is_empty() {
                    state.hub.hook(pane, s(&p, "event").unwrap_or(""), s(&p, "message").map(str::to_string));
                    crate::services::tray::refresh_tooltip(&self.app);
                }
                Ok(json!({}))
            }
            "notify" => {
                let title = s(&p, "title").unwrap_or("Forgeline").to_string();
                let message = s(&p, "message").unwrap_or("").to_string();
                let _ = self.app.emit("toast", json!({ "kind": "info", "title": title, "message": message }));
                Ok(json!({}))
            }
            "status" => Ok(json!({
                "version": env!("CARGO_PKG_VERSION"),
                "projects": state.store.projects()?.len(),
                "workspaces": state.store.workspaces(false)?.len(),
                "terminals": state.pty.list().len(),
                "agents": state.hub.snapshot(),
            })),
            "projects.list" => Ok(json!(state.store.projects()?)),
            "projects.add" => {
                let proj = workspaces::add_project(&state, s(&p, "path").ok_or_else(|| Error::Invalid("path required".into()))?)?;
                let _ = self.app.emit("workspaces:changed", json!({}));
                Ok(json!(proj))
            }
            "workspaces.list" => {
                let proj = match s(&p, "project") {
                    Some(q) => Some(find_project(&state, q)?.id),
                    None => None,
                };
                let list: Vec<Workspace> = state.store.workspaces(false)?.into_iter().filter(|w| proj.as_ref().map(|id| &w.project_id == id).unwrap_or(true)).collect();
                Ok(json!(list))
            }
            "workspaces.create" => {
                let project = find_project(&state, s(&p, "project").ok_or_else(|| Error::Invalid("--project required".into()))?)?;
                let created = workspaces::create(
                    &state,
                    CreateReq {
                        project_id: project.id,
                        name: s(&p, "name").map(str::to_string),
                        base_branch: s(&p, "base").map(str::to_string),
                        agent_id: s(&p, "agent").map(str::to_string),
                        prompt: s(&p, "prompt").map(str::to_string),
                        ..Default::default()
                    },
                )?;
                let _ = self.app.emit("workspaces:changed", json!({}));
                let _ = self.app.emit("ui:open-workspace", json!({ "id": created.workspace.id, "terminals": created.terminals }));
                Ok(json!(created))
            }
            "workspaces.open" => {
                let ws = find_workspace(&state, s(&p, "workspace").unwrap_or(""))?;
                let _ = self.app.emit("ui:open-workspace", json!({ "id": ws.id }));
                crate::services::tray::show_main(&self.app);
                Ok(json!(ws))
            }
            "workspaces.archive" => {
                let ws = find_workspace(&state, s(&p, "workspace").unwrap_or(""))?;
                workspaces::archive(&state, &ws.id, true)?;
                let _ = self.app.emit("workspaces:changed", json!({}));
                Ok(json!({}))
            }
            "workspaces.delete" => {
                let ws = find_workspace(&state, s(&p, "workspace").unwrap_or(""))?;
                let w = workspaces::delete(&state, workspaces::DeleteReq { id: ws.id, run_teardown: true, ..Default::default() })?;
                let _ = self.app.emit("workspaces:changed", json!({}));
                Ok(json!({ "warnings": w }))
            }
            other => Err(Error::Invalid(format!("unknown method '{other}'"))),
        }
    }
}
