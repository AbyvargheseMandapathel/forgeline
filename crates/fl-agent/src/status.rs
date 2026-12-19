use parking_lot::Mutex;
use fl_core::{now_ms, AgentEvent, AgentStatus};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

pub type Emit = Arc<dyn Fn(AgentEvent) + Send + Sync>;

#[derive(Debug, Clone)]
struct Pane {
    workspace_id: String,
    agent: Option<String>,
    status: AgentStatus,
    /// Agent speaks hooks, so output heuristics are disabled.
    hooked: bool,
    last_output: i64,
    last_input: i64,
}

/// Tracks the state of every agent pane. Hook events are authoritative; for agents without
/// hooks, terminal activity is used as a heuristic (output flowing = working, silence = done).
pub struct StatusHub {
    panes: Mutex<HashMap<String, Pane>>,
    emit: Emit,
}

const QUIET_MS: i64 = 2800;
const ECHO_GUARD_MS: i64 = 350;

pub fn parse_status(event: &str) -> Option<AgentStatus> {
    Some(match event.to_ascii_lowercase().as_str() {
        // generic
        "start" | "working" | "busy" => AgentStatus::Working,
        "stop" | "done" | "complete" | "review" => AgentStatus::Review,
        "attention" | "permission" | "waiting" | "ask" => AgentStatus::Attention,
        "idle" | "end" | "reset" => AgentStatus::Idle,
        // claude code hook names
        "userpromptsubmit" | "pretooluse" | "posttooluse" | "subagentstart" => AgentStatus::Working,
        "notification" | "permissionrequest" => AgentStatus::Attention,
        "sessionend" => AgentStatus::Idle,
        "subagentstop" => return None,
        // codex notify
        "agent-turn-complete" => AgentStatus::Review,
        "approval-requested" => AgentStatus::Attention,
        _ => return None,
    })
}

impl StatusHub {
    pub fn new(emit: Emit) -> Arc<Self> {
        Arc::new(Self { panes: Mutex::new(HashMap::new()), emit })
    }

    pub fn register(&self, pane: &str, workspace: &str, agent: Option<String>, hooked: bool) {
        self.panes.lock().insert(
            pane.into(),
            Pane { workspace_id: workspace.into(), agent, status: AgentStatus::Idle, hooked, last_output: 0, last_input: 0 },
        );
    }

    pub fn unregister(&self, pane: &str) {
        let removed = self.panes.lock().remove(pane);
        if let Some(p) = removed {
            if p.status != AgentStatus::Idle {
                (self.emit)(AgentEvent { pane_id: pane.into(), workspace_id: p.workspace_id, status: AgentStatus::Idle, agent: p.agent, message: None, at: now_ms() });
            }
        }
    }

    fn set(&self, pane: &str, status: AgentStatus, message: Option<String>) {
        let ev = {
            let mut g = self.panes.lock();
            let Some(p) = g.get_mut(pane) else { return };
            if p.status == status && message.is_none() {
                return;
            }
            p.status = status;
            AgentEvent { pane_id: pane.into(), workspace_id: p.workspace_id.clone(), status, agent: p.agent.clone(), message, at: now_ms() }
        };
        (self.emit)(ev);
    }

    /// Authoritative event from an agent hook.
    pub fn hook(&self, pane: &str, event: &str, message: Option<String>) {
        if let Some(st) = parse_status(event) {
            self.set(pane, st, message);
        }
    }

    pub fn set_status(&self, pane: &str, status: AgentStatus) {
        self.set(pane, status, None);
    }

    pub fn status(&self, pane: &str) -> AgentStatus {
        self.panes.lock().get(pane).map(|p| p.status).unwrap_or_default()
    }

    /// User looked at / interacted with the pane: finished work is acknowledged.
    pub fn acknowledge(&self, pane: &str) {
        if matches!(self.status(pane), AgentStatus::Review | AgentStatus::Attention) {
            self.set(pane, AgentStatus::Idle, None);
        }
    }

    pub fn on_input(&self, pane: &str) {
        let mut g = self.panes.lock();
        if let Some(p) = g.get_mut(pane) {
            p.last_input = now_ms();
        }
    }

    pub fn on_output(&self, pane: &str) {
        let go_working = {
            let mut g = self.panes.lock();
            let Some(p) = g.get_mut(pane) else { return };
            let now = now_ms();
            p.last_output = now;
            // Only agent panes without hooks use the heuristic, and not for local keystroke echo.
            !p.hooked && p.agent.is_some() && p.status != AgentStatus::Working && p.status != AgentStatus::Attention && now - p.last_input > ECHO_GUARD_MS
        };
        if go_working {
            self.set(pane, AgentStatus::Working, None);
        }
    }

    pub fn on_exit(&self, pane: &str) {
        self.set(pane, AgentStatus::Exited, None);
    }

    /// Aggregate workspace status by priority.
    pub fn workspace_status(&self, workspace: &str) -> AgentStatus {
        let g = self.panes.lock();
        let mut best = AgentStatus::Idle;
        let rank = |s: AgentStatus| match s {
            AgentStatus::Attention => 4,
            AgentStatus::Working => 3,
            AgentStatus::Review => 2,
            AgentStatus::Exited => 1,
            AgentStatus::Idle => 0,
        };
        for p in g.values().filter(|p| p.workspace_id == workspace) {
            if rank(p.status) > rank(best) {
                best = p.status;
            }
        }
        best
    }

    pub fn snapshot(&self) -> Vec<AgentEvent> {
        self.panes
            .lock()
            .iter()
            .filter(|(_, p)| p.status != AgentStatus::Idle)
            .map(|(id, p)| AgentEvent { pane_id: id.clone(), workspace_id: p.workspace_id.clone(), status: p.status, agent: p.agent.clone(), message: None, at: now_ms() })
            .collect()
    }

    /// Heuristic transition: working agents that went quiet are "done".
    pub fn tick(&self) {
        let quiet: Vec<String> = {
            let g = self.panes.lock();
            let now = now_ms();
            g.iter()
                .filter(|(_, p)| !p.hooked && p.status == AgentStatus::Working && now - p.last_output > QUIET_MS)
                .map(|(id, _)| id.clone())
                .collect()
        };
        for id in quiet {
            self.set(&id, AgentStatus::Review, None);
        }
    }

    pub fn start_ticker(self: &Arc<Self>) {
        let me = Arc::downgrade(self);
        std::thread::Builder::new()
            .name("status-ticker".into())
            .spawn(move || loop {
                std::thread::sleep(Duration::from_millis(600));
                match me.upgrade() {
                    Some(h) => h.tick(),
                    None => break,
                }
            })
            .ok();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn hub() -> (Arc<StatusHub>, Arc<Mutex<Vec<AgentEvent>>>) {
        let log = Arc::new(Mutex::new(Vec::new()));
        let l2 = log.clone();
        (StatusHub::new(Arc::new(move |e| l2.lock().push(e))), log)
    }

    #[test]
    fn hook_flow() {
        let (h, log) = hub();
        h.register("p1", "w1", Some("claude".into()), true);
        h.hook("p1", "UserPromptSubmit", None);
        h.hook("p1", "Notification", Some("needs permission".into()));
        h.hook("p1", "Stop", None);
        assert_eq!(h.workspace_status("w1"), AgentStatus::Review);
        h.acknowledge("p1");
        assert_eq!(h.status("p1"), AgentStatus::Idle);
        assert_eq!(log.lock().len(), 4);
    }

    #[test]
    fn heuristics_only_for_unhooked() {
        let (h, _) = hub();
        h.register("a", "w", Some("gemini".into()), false);
        h.register("b", "w", Some("claude".into()), true);
        h.register("c", "w", None, false);
        h.on_output("a");
        h.on_output("b");
        h.on_output("c");
        assert_eq!(h.status("a"), AgentStatus::Working);
        assert_eq!(h.status("b"), AgentStatus::Idle);
        assert_eq!(h.status("c"), AgentStatus::Idle);
        // force quiet
        h.panes.lock().get_mut("a").unwrap().last_output = now_ms() - 10_000;
        h.tick();
        assert_eq!(h.status("a"), AgentStatus::Review);
    }

    #[test]
    fn echo_guard_and_priority() {
        let (h, _) = hub();
        h.register("a", "w", Some("amp".into()), false);
        h.on_input("a");
        h.on_output("a");
        assert_eq!(h.status("a"), AgentStatus::Idle, "typing echo is not agent work");
        h.register("b", "w", Some("claude".into()), true);
        h.hook("b", "permission", None);
        assert_eq!(h.workspace_status("w"), AgentStatus::Attention);
    }
}
