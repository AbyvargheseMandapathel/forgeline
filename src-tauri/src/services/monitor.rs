//! Background sampling: listening ports per workspace and resource usage.
use crate::state::AppState;
use fl_core::DetectedPort;
use serde_json::json;
use std::time::Duration;
use tauri::{Emitter, Manager};

pub fn start(app: tauri::AppHandle) {
    std::thread::Builder::new()
        .name("monitor".into())
        .spawn(move || {
            let mut last_ports = String::new();
            let mut tick = 0u32;
            loop {
                std::thread::sleep(Duration::from_millis(2500));
                let state = app.state::<AppState>();
                let terms = state.pty.pids();
                if terms.is_empty() {
                    if !last_ports.is_empty() {
                        last_ports.clear();
                        let _ = app.emit("ports:update", Vec::<DetectedPort>::new());
                        let _ = app.emit("resources:update", Vec::<()>::new());
                    }
                    continue;
                }
                let listeners = fl_pty::procs::listeners();
                let mut procs = state.procs.lock();
                procs.refresh();
                let mut ports: Vec<DetectedPort> = Vec::new();
                for (pane, ws, root) in &terms {
                    let tree = procs.tree(*root);
                    for l in listeners.iter().filter(|l| tree.contains(&l.pid)) {
                        if ports.iter().any(|p| p.port == l.port && p.workspace_id.as_deref() == Some(ws)) {
                            continue;
                        }
                        ports.push(DetectedPort { port: l.port, pid: l.pid, process: procs.name(l.pid), workspace_id: Some(ws.clone()), pane_id: Some(pane.clone()), address: l.address.clone() });
                    }
                }
                ports.sort_by_key(|p| p.port);
                let key = serde_json::to_string(&ports).unwrap_or_default();
                if key != last_ports {
                    last_ports = key;
                    let _ = app.emit("ports:update", &ports);
                }
                tick += 1;
                if tick % 2 == 0 {
                    let roots: Vec<(String, u32)> = terms.iter().map(|(_, ws, pid)| (ws.clone(), *pid)).collect();
                    let samples = procs.sample(&roots);
                    let _ = app.emit("resources:update", json!(samples));
                }
            }
        })
        .ok();
}
